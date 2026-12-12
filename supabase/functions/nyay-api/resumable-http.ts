import type { BackgroundProvider } from './background-provider.ts'
import { verifyCompletionWebhook } from './provider-webhook.ts'
import { readBoundedJson } from './bounded-body.ts'
import { runOneTurnStep, type TurnInput, type TurnWork, type TurnWorkStore, type PreparedContext } from './resumable-turn.ts'
import type { RetrieveEvidence } from './retrieval-port.ts'
import { DEFAULT_RUNTIME, runReserve, runtimeConfig, v3RunReserve, type RuntimeConfig } from './runtime-config.ts'
import { operationalLog } from './observability.ts'
import type { ReplyForm } from './adaptive-contract.ts'
import type { DynamicReplyForm } from './bento-contract.ts'
import type { AgentV3Invocation } from './agent-v3-turn.ts'
import { readReplySubmission, validateReply, type SubmittedIntake } from './reply-forms.ts'

type Rpc = <T>(name:string,args?:Record<string,unknown>)=>Promise<T>
interface VisibleTurn {execution_id:string; status:string; result?:unknown; error_detail?:unknown}
interface EventRow {seq:number; kind:string; payload:Record<string,unknown>; execution_id:string; request_id:string; block_id?:string}
interface Dependencies {
  rpc:Rpc
  authenticate:(token:string|null)=>Promise<{id:string}|null>
  read:(owner:string,chat:string,requestId?:string)=>Promise<VisibleTurn|null>
  readForm?:(owner:string,chat:string,id:string)=>Promise<{form:ReplyForm | DynamicReplyForm;topic:string;previous?:SubmittedIntake['answers']}|null>
  events:(owner:string,executionId:string,after:number)=>Promise<EventRow[]>
  prepare:(job:TurnWork)=>Promise<PreparedContext>
  retrieve:RetrieveEvidence
  provider:BackgroundProvider
  key:string
  admissionsPaused?:boolean
  scheduleSecret:string
  webhookSecret:string
  runtime?:RuntimeConfig
  authenticateWorker?:(token:string)=>Promise<boolean>
  autoTitle?:(owner:string, chat:string, content:string)=>Promise<void>
  agentV3?:(invocation:AgentV3Invocation)=>Promise<Response>
  agentV3Enabled?:boolean
  canaryPerCallBudget?:boolean
}
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const requestId=/^[A-Za-z0-9_-]{1,100}$/
const terminalStatuses = new Set(['completed','failed','interrupted'])
const eventTransport = 'ndjson-v1'
const encoder = new TextEncoder()

export function turnWorkStore(rpc:Rpc):TurnWorkStore {
  return {
    claim:()=>rpc<TurnWork|null>('nyay_resume_claim'),
    advance:(job,stage,state,options)=>rpc<boolean>('nyay_resume_advance',{
      p_id:job.execution_id,p_token:job.lease_token,p_stage:stage,p_state:state,
      p_delay:options?.delay || 0,p_event:options?.event || null,p_keep_lease:options?.keepLease || false,
    }),
    recordResponse:async(job,response)=>{
      await rpc('nyay_record_model_response',{p_id:job.execution_id,p_intent:job.checkpoint.intent,
        p_response:response.id,p_status:response.status,p_usage:response.usage || null})
    },
    observe:async(job,event)=>{
      operationalLog(job.execution_id,event)
      try {
        await rpc('nyay_record_step',{p_id:job.execution_id,p_lease:job.lease_token,p_stage:event.stage,
          p_attempt:event.attempt,p_duration:Math.round(event.durationMs),p_outcome:event.outcome,
          p_evidence:event.evidenceCount || 0,p_blocked:event.blockedClaims || 0})
      } catch {
        console.warn(JSON.stringify({type:'nyay.agent.telemetry_unavailable',execution_id:job.execution_id}))
      }
    },
  }
}

export function createResumableHandler(deps:Dependencies, fallback:(req:Request)=>Promise<Response>) {
  const runtime=runtimeConfig(deps.runtime || DEFAULT_RUNTIME)
  async function replayPage(turn: VisibleTurn, owner: string, chat: string, id: string, after: number) {
    let events = await deps.events(owner,turn.execution_id,after)
    if (!events.length && turn.status === 'completed' && turn.result && typeof turn.result === 'object' &&
        (after === 0 || !(await deps.events(owner,turn.execution_id,0)).length)) {
      // Terminal event history has a retention window; the authoritative
      // assistant message remains replayable from the durable execution.
      events = [{seq:after + 1,kind:'result',payload:turn.result as Record<string,unknown>,
        execution_id:turn.execution_id,request_id:id}]
    }
    const hasBlocks = events.some(
      event => event.kind === 'answer_block' || event.kind === 'bento_snapshot' || event.kind === 'result',
    )
    // A completion between the initial status query and the event query still
    // returns the citations with the blocks from that same transaction.
    const committed = hasBlocks
      ? turn.result || events.find(event => event.kind === 'result')?.payload || (await deps.read(owner,chat,id))?.result
      : undefined
    const sources =
      (committed as {sources?:unknown}|undefined)?.sources ||
      (committed as {assistant_message?:{metadata?:{sources?:unknown}}}|undefined)?.assistant_message?.metadata?.sources
    const {result: _result, ...status} = turn
    return {
      turn: { request_id: id, ...status, event_transport: eventTransport },
      events,
      ...(Array.isArray(sources) && sources.length ? {sources} : {}),
    }
  }

  function streamReplay(request: Request, owner: string, chat: string, id: string, initial: VisibleTurn, after: number, headers: Headers) {
    let cursor = after
    let first: VisibleTurn | undefined = initial
    let delay = 0
    let reads = 0
    let cancelled = false
    const until = performance.now() + 15_000
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (delay) await new Promise(resolve => setTimeout(resolve, delay))
        if (cancelled) return
        if (request.signal.aborted || performance.now() >= until) {
          controller.close()
          return
        }
        try {
          const turn = first ?? await deps.read(owner,chat,id)
          first = undefined
          if (!turn || request.signal.aborted) {
            if (!cancelled) controller.close()
            return
          }
          const page = await replayPage(turn,owner,chat,id,cursor)
          if (cancelled) return
          controller.enqueue(encoder.encode(JSON.stringify(page) + '\n'))
          cursor = page.events.at(-1)?.seq ?? cursor
          if (page.events.length < 100 && terminalStatuses.has(page.turn.status)) controller.close()
          delay = page.events.length === 100 ? 0 : ++reads < 4 ? 500 : 1500
        } catch {
          // The client can resume from the last fully parsed page.
          if (!cancelled) controller.close()
        }
      },
      cancel() { cancelled = true },
    })
    headers.set('Content-Type', 'application/x-ndjson; charset=utf-8')
    headers.set('Cache-Control', 'no-store, no-transform')
    headers.set('X-Accel-Buffering', 'no')
    return new Response(body, {headers})
  }
  const startWorker = () => {
    const work = async () => {
      const store = turnWorkStore(deps.rpc)
      const until = performance.now() + 60_000
      for (let count=0; count<24 && performance.now()<until; count++) {
        if (!await runOneTurnStep({...deps,store})) {
          const delay=await deps.rpc<number|null>('nyay_resume_next_delay').catch(()=>null)
          if(delay===null||delay>5000||performance.now()+delay>=until)break
          await new Promise(resolve=>setTimeout(resolve,Math.max(50,delay)))
        }
      }
      await deps.rpc('nyay_request_recovery').catch(()=>undefined)
    }
    const promise=work().catch(() => console.error(JSON.stringify({type:'nyay.worker_interrupted'})))
    const edge=(globalThis as unknown as {EdgeRuntime?:{waitUntil:(promise:Promise<unknown>)=>void}}).EdgeRuntime
    edge?.waitUntil(promise)
  }
  return async (request:Request):Promise<Response> => {
    const url=new URL(request.url)
    let path=url.pathname
    if (path.startsWith('/functions/v1/nyay-api')) {
      path = path.slice('/functions/v1/nyay-api'.length) || '/'
    }
    if (path.startsWith('/nyay-api/')) {
      path = path.slice('/nyay-api'.length)
    } else if (path === '/nyay-api') {
      path = '/'
    }
    if (!path.startsWith('/api') && !path.startsWith('/internal')) {
      path = `/api${path.startsWith('/') ? '' : '/'}${path}`
    }
    const route=path.match(/^\/api\/conversations\/([^/]+)\/turns(?:\/(active|stream|([A-Za-z0-9_-]+)(?:\/(events|cancel|metrics))?))?$/)
    if(path==='/api/bootstrap' && request.method==='GET') {
      const response=await fallback(request)
      if(!response.ok) return response
      const current=await response.json()
      return Response.json({...current,ai_configured:Boolean(deps.key && !deps.admissionsPaused)},{
        status:response.status,headers:response.headers,
      })
    }
    if(!route && path!=='/internal/resumable/sweep' && path!=='/internal/resumable/openai') return fallback(request)
    if(request.method==='OPTIONS') return fallback(request)
    const cors=await fallback(new Request(request.url,{method:'OPTIONS',headers:request.headers}))
    const headers=new Headers(cors.headers)
    headers.set('Content-Type','application/json')
    headers.set('Cache-Control','no-store')
    const json=(body:unknown,status=200)=>Response.json(body,{status,headers})
    try {
      if(path==='/internal/resumable/sweep') {
        const token=request.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1] || ''
        const authorized=Boolean(token && (deps.scheduleSecret && token===deps.scheduleSecret || await deps.authenticateWorker?.(token)))
        if(request.method!=='POST' || !authorized) return json({detail:'Not found'},404)
        if(!deps.key) return json({detail:'Worker unavailable'},503)
        startWorker()
        return json({accepted:true},202)
      }
      if(path==='/internal/resumable/openai') {
        if(request.method!=='POST' || !deps.webhookSecret) return json({detail:'Not found'},404)
        let event:Awaited<ReturnType<typeof verifyCompletionWebhook>>
        try { event=await verifyCompletionWebhook(request,deps.webhookSecret) }
        catch { return json({detail:'Invalid webhook'},400) }
        if(!event) return json({received:true})
        // Wake known references even when the response could not be retrieved.
        const known=await deps.rpc<string>('nyay_resume_wake',{p_delivery:event.delivery,p_response:event.responseId})
        if(known!=='unknown') return json({received:true})
        // Unknown reference, including a POST that succeeded before its receipt was saved.
        // Only provider-returned metadata can establish the association.
        const response=await deps.provider.collect(deps.key,event.responseId)
        const intent=response.metadata?.nyay_intent || ''
        if(uuid.test(intent)) await deps.rpc('nyay_record_model_response',{
          p_id:null,p_intent:intent,p_response:response.id,p_status:response.status,p_usage:response.usage || null,
        })
        if(uuid.test(intent) && !await deps.rpc<boolean>('nyay_resume_reconcile',{p_intent:intent,p_response:event.responseId})) {
          return json({detail:'Retry webhook'},503)
        }
        await deps.rpc('nyay_resume_record_delivery',{p_delivery:event.delivery})
        return json({received:true})
      }

      const owner=await deps.authenticate(request.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1] || null)
      if(!owner) return json({detail:'Authentication required'},401)
      const [,chat, action, id, operation]=route!
      if(!uuid.test(chat)) return json({detail:'Conversation not found'},404)
      if(request.method==='POST' && (!action || action==='stream')) {
        if(!deps.key || deps.admissionsPaused) return json({detail:'Resumable AI is unavailable'},503)
        const size=Number(request.headers.get('Content-Length') || 0)
        if(size>24_000) return json({detail:'Turn too large'},413)
        const body=await readBoundedJson(request,24_000).catch(()=>null)
        if(!body || typeof body.content!=='string' || !body.content.trim() || body.content.length>6000 ||
            !['en','hi','hinglish'].includes(body.language) || typeof body.request_id!=='string' ||
            !requestId.test(body.request_id) || !Array.isArray(body.attachment_ids) || body.attachment_ids.length>4 ||
            body.attachment_ids.some((x:unknown)=>typeof x!=='string' || !uuid.test(x))) {
          return json({detail:'Invalid turn input'},422)
        }
        const rawLoc = body.user_location && typeof body.user_location === 'object' ? body.user_location as Record<string, unknown> : null
        const cleanLocField = (v: unknown) => typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, 80) : undefined
        const userLocation:TurnInput['user_location'] = rawLoc ? {
          city: cleanLocField(rawLoc.city),
          district: cleanLocField(rawLoc.district),
          state: cleanLocField(rawLoc.state),
          source: rawLoc.source === 'browser_geolocation' || rawLoc.source === 'manual' ? rawLoc.source : undefined,
        } : undefined
        const hasValidLoc = Boolean(userLocation && (userLocation.city || userLocation.district || userLocation.state))
        const payload:TurnInput={
          content:body.content.trim(),
          language:body.language,
          attachment_ids:[...new Set<string>(body.attachment_ids)].sort(),
          ...(hasValidLoc ? { user_location: userLocation } : {}),
        }
        const isForm = Object.hasOwn(body, 'reply_submission')
        if (isForm) {
          const submission = readReplySubmission(body.reply_submission)
          if (!submission || body.request_id !== `reply_${submission.form_id}` || payload.attachment_ids.length || hasValidLoc) {
            return json({detail:'Invalid form submission'},422)
          }
          const saved = await deps.readForm?.(owner.id, chat, submission.form_id)
          if (!saved) return json({detail:'Form not found'},404)
          const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
          const reply = validateReply(saved.form, submission, saved.topic, today, saved.previous)
          if (!reply) return json({detail:'Check the answers and try again'},422)
          payload.content = reply.content
          payload.language = saved.form.language
          payload.submitted_intake = reply.intake
        } else if (body.request_id.startsWith('reply_')) {
          return json({detail:'Invalid turn identifier'},422)
        }
        const acceptHeader = (request.headers.get('Accept') || '').toLowerCase()
        const wantsDirectNdjson =
          action === 'stream' &&
          deps.agentV3Enabled === true &&
          Boolean(deps.agentV3) &&
          (acceptHeader.includes('application/x-ndjson') || url.searchParams.get('direct_stream') === '1')
        if (deps.canaryPerCallBudget && !wantsDirectNdjson) return json({detail:'The private evaluation requires a direct v3 stream'},406)
        const canaryLimit = deps.canaryPerCallBudget ? request.headers.get('X-Nyay-Eval-Remaining-Usd') : null
        if (canaryLimit !== null && (!/^(0|[1-9]\d*)(?:\.\d{1,9})?$/.test(canaryLimit) || !/[1-9]/.test(canaryLimit))) {
          return json({detail:'Invalid evaluation budget'},422)
        }
        const budgetedRuntime = wantsDirectNdjson ? {
          ...runtime, v3NativeWebBudget:true,
          ...(deps.canaryPerCallBudget && {v3PerCallBudget:true}),
          ...(canaryLimit !== null && {v3MaxTurnUsd:canaryLimit}),
        } : runtime
        const result=await deps.rpc<VisibleTurn & {error?:string; v3_web_reserved?:boolean; v3_per_call_budget?:boolean}>(isForm ? 'nyay_resume_admit_form' : 'nyay_resume_admit',{
          p_owner:owner.id,p_chat:chat,p_request:body.request_id,p_payload:payload,
          p_reserve:deps.canaryPerCallBudget ? 0 : wantsDirectNdjson ? v3RunReserve(runtime) : runReserve(runtime),
          p_runtime:budgetedRuntime,
        })
        if(result.error) return json({detail:result.error},
          result.error==='not_found'?404:result.error==='budget'?429:409)
        if (deps.canaryPerCallBudget && (result.v3_per_call_budget !== true || result.v3_web_reserved !== true)) {
          return json({detail:'The database did not confirm per-call v3 accounting'},503)
        }
        if(deps.autoTitle && !isForm) {
          const title=deps.autoTitle(owner.id,chat,payload.content).catch(()=>undefined)
          ;(globalThis as unknown as {EdgeRuntime?:{waitUntil:(p:Promise<unknown>)=>void}}).EdgeRuntime?.waitUntil(title)
        }
        if (wantsDirectNdjson && result.v3_web_reserved !== false) {
          const afterSeq = Math.max(0, Number(url.searchParams.get('after_seq') || 0) || 0)
          return await deps.agentV3!({
            request,
            ownerId: owner.id,
            chatId: chat,
            requestId: body.request_id,
            executionId: result.execution_id,
            turnStatus: result.status,
            turnResult: result.result,
            input: payload,
            isForm,
            runtime,
            corsHeaders: headers,
            onInProgressReplay: () =>
              streamReplay(
                request,
                owner.id,
                chat,
                body.request_id,
                result,
                afterSeq,
                headers,
              ),
          })
        }
        if (['queued', 'running', 'reviewed'].includes(result.status)) startWorker()
        return json({...result,event_transport:eventTransport},202)
      }
      if(request.method==='POST' && operation==='cancel' && requestId.test(id)) {
        return await deps.rpc<boolean>('nyay_resume_cancel',{p_owner:owner.id,p_chat:chat,p_request:id})
          ? json({status:'interrupted'}) : json({detail:'Active turn not found'},404)
      }
      if(request.method==='GET' && (action==='active' || id && requestId.test(id))) {
        const turn=await deps.read(owner.id,chat,action==='active'?undefined:id)
        if(!turn) return action==='active'?json({turn:null}):json({detail:'Turn not found'},404)
        if(operation==='metrics') {
          const args = {p_owner:owner.id,p_chat:chat,p_request:id}
          const [run, reply_timing] = await Promise.all([
            deps.rpc<Record<string, unknown>>('nyay_run_observability',args),
            deps.rpc('nyay_reply_timing',args),
          ])
          return json({...run,reply_timing})
        }
        if(operation==='events') {
          const after=Number(url.searchParams.get('after_seq') || 0)
          if(!Number.isSafeInteger(after) || after<0) return json({detail:'Invalid event cursor'},422)
          // Reads never claim jobs or wait for a model. Durable admission and the
          // recovery scheduler own execution, including after the browser closes.
          if (url.searchParams.get('transport') === eventTransport) return streamReplay(request,owner.id,chat,id,turn,after,headers)
          return json(await replayPage(turn,owner.id,chat,id,after))
        }
        return json({turn:action==='active' ? {...turn,event_transport:eventTransport} : turn})
      }
      return json({detail:'Unsupported turn operation'},405)
    } catch {
      return json({detail:'Turn service temporarily unavailable'},503)
    }
  }
}
