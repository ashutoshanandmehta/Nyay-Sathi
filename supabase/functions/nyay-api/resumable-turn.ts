import { defaultCaseMemory, type AgentAnswer, type AgentReview, type CaseMemoryModel, type Language, type RepairPatch, type ResearchRequest } from './contracts.ts'
import type { ReplyForm } from './adaptive-contract.ts'
import type { DatabasePort } from './handler.ts'
import type { EvidencePassage } from './knowledge.ts'
import { applicablePassages, retrievalDateBasis, type RetrievedPassage, type RetrieveEvidence } from './retrieval-port.ts'
import { AGENT_REPAIR_SCHEMA, AGENT_REVIEW_SCHEMA, parsePrimary } from './openai-provider.ts'
import { LegalEmbeddingUnavailable } from './semantic-retrieval.ts'
import { structured } from './responses-wire.ts'
import type { BackgroundProvider, ModelInput } from './background-provider.ts'
import { extractWebPassagesFromResponse, ProviderHttpError } from './background-provider.ts'
import { DEFAULT_RUNTIME, MAX_SUBMISSIONS, runtimeConfig, type RuntimeConfig } from './runtime-config.ts'
import type { WireResponse } from './responses-wire.ts'
import type { StepObservation } from './observability.ts'
import { buildSafetyEvent, classifyUrgentContext, detectIndiaContext, type VerifiedContactRecord } from './safety.ts'
import { boundedCaseContext, publicIssueQuery, questionSlot, updateQuestionLedger, type DialogueItem } from './case-context.ts'
import { isStandalonePublicQuery, routineReply } from './fast-route.ts'
import { buildReplyForm, type SubmittedIntake } from './reply-forms.ts'
import { applyReviewVerdicts, assembleResolutionBlocks, authorizeCasePatches, EvidenceRegistry, mechanicalChecks, propagateDependencies } from './verification.ts'

export interface UserLocationHint {
  city?: string
  district?: string
  state?: string
  source?: 'browser_geolocation' | 'manual' | 'inferred_from_text'
}
export interface TurnInput {
  content: string
  language: Language
  attachment_ids: string[]
  user_location?: UserLocationHint
  submitted_intake?: SubmittedIntake
}
export type TurnMemory = Awaited<ReturnType<DatabasePort['loadCaseMemory']>>
export interface PreparedContext {
  memory: TurnMemory
  requestId: string
  /** Matches nullif(nyay_cases.jurisdiction, 'India') for DB optimistic-lock check at publish time. */
  region: string | null
  applicabilityRegion?: string | null
  /** Location-enriched state hint (from case jurisdiction, query text, or opt-in geolocation) for retrieval and guidance. */
  retrievalRegion?: string | null
  incidentDate: string | null
  intakeIncidentDate?: string | null
  asOfDate: string
  priorMessages: Array<{id:string;content:string}>
  recentDialogue?: DialogueItem[]
  documentStatuses?:Array<{filename:string;status:string;extraction_status:string}>
  attachments: Array<{id:string;filename:string;extracted_text:string;consent_status:string;evidence_id?:string;page?:number;span?:string}>
  urgent: boolean
  safety?: Record<string, unknown>
  currentLocation?: UserLocationHint | null
  verifiedAuthorities?: RetrievedPassage[]
}
export interface TurnCheckpoint {
  input: TurnInput
  route?: 'fast' | 'verified' | 'research'
  standalonePublic?: boolean
  form?: ReplyForm
  runtime?:RuntimeConfig
  submissionCount?:number
  context?: PreparedContext
  evidence?: RetrievedPassage[]
  candidateEvidence?: RetrievedPassage[]
  limitations?: string[]
  model?: ModelInput
  intent?: string
  responseId?: string
  submittedAt?: number
  answer?: AgentAnswer
  pending?: string[]
  blocked?: Record<string,string>
  repairable?: string[]
  repaired?: boolean
  withheldRequired?: boolean
  collectionErrors?: number
  toolRounds?: number
  toolOutput?: Extract<ReturnType<typeof parsePrimary>,{kind:'tool_calls'}>
  publication?: Record<string,unknown>
  providerResponse?: WireResponse
}
export interface TurnWork {
  execution_id:string; owner_id:string; stage:string; lease_token:string; attempts:number
  checkpoint:TurnCheckpoint
}
interface AdvanceOptions {delay?:number; event?:Record<string,unknown>; keepLease?:boolean}
export interface TurnWorkStore {
  claim():Promise<TurnWork|null>
  advance(job:TurnWork, stage:string, checkpoint:Record<string,unknown> | TurnCheckpoint, options?:AdvanceOptions):Promise<boolean>
  recordResponse?(job:TurnWork,response:WireResponse):Promise<void>
  observe?(job:TurnWork,event:StepObservation):Promise<void>
}
interface WorkerDependencies {
  store: TurnWorkStore
  provider: BackgroundProvider
  retrieve: RetrieveEvidence
  prepare: (job:TurnWork)=>Promise<PreparedContext>
  key: string
  now?: ()=>number
}

const messageInput = (content:unknown): ModelInput['input'] => [{role:'user',content:JSON.stringify(content)}]
const PUBLIC_STAGE_MAP: Record<string, { stage: string; detail: string }> = {
  understanding: { stage: 'understanding', detail: 'Understanding your question' },
  generate: { stage: 'researching', detail: 'Checking applicable Indian laws and procedures' },
  primary: { stage: 'researching', detail: 'Checking applicable Indian laws and procedures' },
  waiting_for_model: { stage: 'researching', detail: 'Analyzing relevant legal provisions' },
  research: { stage: 'researching', detail: 'Checking applicable Indian laws and procedures' },
  review: { stage: 'verifying', detail: 'Reviewing legal accuracy and citations' },
  repair: { stage: 'verifying', detail: 'Double-checking citations and guidance' },
  verifying: { stage: 'verifying', detail: 'Reviewing legal accuracy and citations' },
  publishing: { stage: 'preparing', detail: 'Preparing your legal guidance' },
}
const stageEvent = (stage:string) => {
  const pub = PUBLIC_STAGE_MAP[stage] || { stage: 'researching', detail: 'Preparing your legal guidance' }
  return { stage: pub.stage, status: 'running', detail: pub.detail }
}
const unique = (ids:string[]) => new Set(ids).size===ids.length
function covers(seen:string[], expected:string[]) {
  return unique(seen) && seen.length===expected.length && seen.every(id=>expected.includes(id))
}
function assertAnswer(answer:AgentAnswer) {
  const tasks=answer.tasks.map(t=>t.task_id)
  const ids=[...tasks,...answer.claims.map(c=>c.claim_id),...(answer.case_patches || []).map(p=>p.patch_id)]
  if (!unique(tasks) || !unique(answer.claims.map(c=>c.claim_id)) ||
      !unique((answer.case_patches || []).map(p=>p.patch_id)) ||
      ids.some(id=>!/^[-a-zA-Z0-9_]{1,100}$/.test(id) || id in Object.prototype) ||
      [...answer.claims,...(answer.case_patches || [])].some(x=>!tasks.includes(x.task_id))) {
    throw new Error('Invalid answer identities')
  }
}

function evidenceRegistry(state:TurnCheckpoint) {
  const context=state.context!
  const passages=(state.evidence || []).map((p):EvidencePassage=>({
    passage_id:p.passageId, source_id:p.documentId, title:p.title, locator:p.locator,
    text:p.text, canonical_url:p.officialUrl, retrieved_at:p.acquiredAt,
    limitations:p.limitations.join(' '), origin:'official_pack', jurisdiction:p.region,
    effective_date:p.validFrom, effective_until:p.validUntil, origin_verified:true,
    verification_status:'official_origin_pending_answer_review',
  }))
  return new EvidenceRegistry({
    current_message:state.input.content, prior_user_messages:context.priorMessages,
    memory:state.standalonePublic || state.input.submitted_intake ? defaultCaseMemory() : context.memory.memory,
    attachments:context.attachments, passages,
  })
}

function publication(state:TurnCheckpoint, candidate:AgentAnswer, review?:AgentReview) {
  const context=state.context!
  const registry=evidenceRegistry(state)
  const hasReview=Boolean(review)
  const verified=hasReview && review!.cross_block_coherent===true && review!.primary_question_answered && review!.next_action_useful
  const mechanical=verified ? {} : mechanicalChecks(candidate,registry).approved
  // Without a coherent review, publish only mechanically accepted intake,
  // practical precautions and facts reported by the user.
  const accepted: Record<string, string> = verified
    ? propagateDependencies(candidate,applyReviewVerdicts(review!,state.pending || [],candidate,registry))
    : propagateDependencies(candidate, Object.fromEntries(
        candidate.claims
          .filter(c => c.kind!=='legal' && c.kind!=='procedure' && c.grounding!=='verified_legal_source' && (c.kind === 'question' || c.kind === 'practical' || c.grounding === 'reported_by_user') && (!state.blocked || !state.blocked[c.claim_id]))
          .filter(c => state.route === 'fast' || Object.hasOwn(mechanical,c.claim_id) && (!state.standalonePublic || c.kind === 'question'))
          .map(c => [c.claim_id, c.grounding || 'procedural_approved'])
      ))
  let questionKept=false
  for(const claim of candidate.claims.filter(c=>c.kind==='question' && c.claim_id in accepted)) {
    const previous=updateQuestionLedger(context.memory.memory,context.recentDialogue||[],state.input.content,context.requestId).find(q=>q.slot===questionSlot(claim.text) && ['answered','declined','response_received'].includes(String(q.status)))
    if(questionKept || previous) delete accepted[claim.claim_id]
    else questionKept=true
  }
  if (state.form) candidate = { ...candidate, claims: candidate.claims.filter(claim => claim.kind !== 'question') }
  const authorization=authorizeCasePatches({
    answer:verified && !state.standalonePublic && !state.input.submitted_intake ? candidate : {...candidate,case_patches:[]},
    review:review || {claims:[],patch_verdicts:[],primary_question_answered:true,next_action_useful:true,cross_block_coherent:true,repair_instructions:[]},
    registry,
    currentMemory:context.memory.memory, requestId:context.requestId,
  })
  const assembled=assembleResolutionBlocks({
    answer:candidate, accepted, registry, language:state.input.language,
    safetyMessages:context.safety ? [context.safety] : [], urgentContinuation:context.urgent,
    reviewedLayout:verified,
  })
  authorization.updatedMemory.pending_questions=state.route==='fast' || state.standalonePublic || state.input.submitted_intake || state.form
    ? context.memory.memory.pending_questions
    : updateQuestionLedger(context.memory.memory,context.recentDialogue||[],state.input.content,context.requestId,{...candidate,claims:candidate.claims.filter(c=>c.claim_id in accepted)})
  // Truthful status: only 'supported' if independently verified and no required claims withheld.
  // When unreviewed or partial, truthfully report 'partial'.
  const hasUnreviewedLegalClaims = candidate.claims.some(
    c => (c.kind === 'legal' || c.grounding === 'verified_legal_source') && !(c.claim_id in accepted)
  )
  const deterministic=state.route==='fast' && Boolean(routineReply(state.input.content,state.input.language,state.input.attachment_ids))
  const status = (deterministic || assembled.publicationStatus === 'supported' && verified && !state.withheldRequired && !hasUnreviewedLegalClaims)
    ? 'supported'
    : 'partial'
  const verification={
    passed: status === 'supported',
    independent_review_performed: verified,
    deterministic_response:deterministic,
    approved_claim_count: Object.keys(accepted).length,
  }
  const intakeOnly = Boolean(state.form && assembled.publicationStatus === 'fallback' && !candidate.claims.length)
  const blocks = intakeOnly ? [] : assembled.blocks
  return {
    expected_version:context.memory.version, memory:authorization.updatedMemory,
    expected_region:context.region, expected_incident_date:context.incidentDate,
    used_attachment_ids:[...new Set(context.attachments.map(item=>item.id))],
    staged:[...context.memory.staged_patches,...authorization.stagedPatches],
    proposals:[...context.memory.case_proposals,...authorization.caseProposals],
    content:intakeOnly ? state.form!.questions.map(question => question.label).join('\n') : assembled.content,
    metadata:{publication_status:intakeOnly ? 'awaiting_input' : status,sources:assembled.sources,resolution_blocks:blocks,
      ...(state.form ? { question_form: state.form } : {}),
      ...(deterministic ? { public_share: true } : {}),
      safety_messages:context.safety ? [context.safety] : [],verification,retrieval_limitations:state.limitations,
      evidence_versions:(state.evidence || []).filter(p=>assembled.sources.some(source=>source.passage_id===p.passageId))
        .map(p=>({passage_id:p.passageId,version:p.version,authority:p.authority,acquired_at:p.acquiredAt}))},
    drafts:verified ? assembled.approvedDocuments.filter(d=>candidate.tasks.some(t=>
      t.task_id===d.task_id && t.intent==='draft' && ['new','existing'].includes(t.case_link)))
      .map(d=>({title:d.title,content:d.content,status:'preliminary'})) : [],
    result:{sources:assembled.sources,verification,ai_configured:true},
  }
}

export async function runOneTurnStep(deps:WorkerDependencies):Promise<boolean> {
  const job=await deps.store.claim()
  if (!job) return false
  const state=job.checkpoint
  const started=performance.now()
  let outcome:StepObservation['outcome']='advanced'
  const now=deps.now || Date.now
  const advance=async(stage:string,options?:AdvanceOptions)=>{
    const changed=await deps.store.advance(job,stage,state,options)
    if(!changed) outcome='fenced'
    else if(stage==='failed') outcome='failed'
    else if(stage===job.stage) outcome=outcome==='failed'?'retry':'waiting'
    return changed
  }
  let failureCode='step_failed'
  const submitNext=(model:ModelInput,event?:Record<string,unknown>)=> {
    state.model={...model,runtime:runtimeConfig(state.runtime || DEFAULT_RUNTIME)}
    delete state.responseId
    delete state.intent
    delete state.submittedAt
    delete state.collectionErrors
    return advance('submit',{event:event || stageEvent(model.stage==='primary' ? state.standalonePublic ? 'publishing' : 'generate' : model.stage)})
  }
  const topic=() => state.input.submitted_intake?.topic || state.input.content
  const region=() => {
    const context = state.context!
    if (state.standalonePublic) return null
    return context.applicabilityRegion === undefined ? context.region : context.applicabilityRegion
  }
  const incidentDate=() => state.context!.intakeIncidentDate === undefined
    ? state.context!.incidentDate : state.context!.intakeIncidentDate
  const dateBasis=() => retrievalDateBasis(topic(),incidentDate())
  const retrieve=async (query:string, limit=6) => {
    const context=state.context!
    const basis=dateBasis()
    const effectiveBasis = basis==='incident_date_required' ? 'general_current_law' : basis
    if (basis==='incident_date_required') {
      state.limitations=[...new Set([...(state.limitations || []),
        'Incident date is unconfirmed. Current-law candidates are for discovery only and cannot support incident-specific legal claims until the date is established.'])]
    }
    const request={dateBasis:effectiveBasis,query:query.slice(0,6000),region:context.retrievalRegion ?? region(),incidentDate:incidentDate(),
      asOfDate:context.asOfDate,limit,signal:AbortSignal.timeout(6_000)}
    const result=await deps.retrieve(request)
    state.limitations=[...new Set([...(state.limitations || []),...result.limitations])].slice(0,12)
    const found=applicablePassages(result,request)
    if(basis==='incident_date_required') { state.candidateEvidence=found; return [] }
    const publishable=found.filter(p=>p.sourceTier!=='editorial' && (p.region==='India'||p.region===region()))
    state.candidateEvidence=found.filter(p=>!publishable.includes(p))
    return publishable
  }
  try {
    if (job.stage==='v3_streaming') {
      // A full Edge worker restart cannot reconnect the original provider SSE.
      // Do not issue a new model request for a potentially charged submission.
      await advance('failed',{event:{code:'direct_stream_expired',
        detail:'This live answer could not resume after an interruption. Your message is saved.'}})
    } else if (job.stage==='prepare') {
      state.standalonePublic=!state.input.submitted_intake && isStandalonePublicQuery(state.input.content,state.input.attachment_ids)
      state.context=await deps.prepare(job)
      const routine=!state.context.urgent && !state.input.submitted_intake && routineReply(state.input.content,state.input.language,state.input.attachment_ids)
      if(routine) {
        state.route='fast'
        state.evidence=[]
        state.answer=routine
        state.publication=publication(state,routine)
        await advance('ready',{event:{...stageEvent('publishing'),approved_text:state.publication.content}})
      } else {
        state.route='verified'
        await advance('retrieve',{event:state.context.safety || {stage:'understanding',status:'complete',detail:'Understanding your question'}})
      }
    } else if(job.stage==='retrieve') {
      const domain=state.input.submitted_intake ? 'unknown' : state.context!.memory.memory.domain
      const query=state.standalonePublic ? '' : publicIssueQuery(topic(),state.context!.priorMessages,domain,false)
      state.evidence=query ? await retrieve(query) : []
      const authorityEvidence=(state.context!.verifiedAuthorities||[]).filter(a=>(a.region==='India'||a.region===region())&&!state.evidence!.some(p=>p.passageId===a.passageId))
      state.evidence=[...state.evidence,...authorityEvidence].slice(0,10)
      const loc = state.context!.currentLocation || null
      const locationGuidanceRule = 'Current location is a hint, not confirmed incident jurisdiction. Ask for the incident city/state only when it materially affects the next step. Do not assume jurisdiction from location permission. Use only supplied, applicable evidence for laws, deadlines and official contact details; never invent local phone numbers or addresses.'
      await submitNext({stage:'primary',input:messageInput({
        user_message:state.input.content, language:state.input.language, region:region(),
        ...(state.standalonePublic ? { standalone_public_knowledge: true } : {}),
        ...(state.input.submitted_intake ? { submitted_intake: state.input.submitted_intake } : {}),
        current_user_location:loc,
        location_guidance_rule:locationGuidanceRule,
        incident_date:state.standalonePublic ? null : incidentDate(), date_basis:dateBasis(),
        law_as_of_date:dateBasis()==='general_current_law' ? state.context!.asOfDate : null, evidence:evidenceRegistry(state).entries,
        limitations:state.limitations,
        case_context:state.standalonePublic || state.input.submitted_intake ? null : boundedCaseContext(state.context!,state.input.content),
        candidate_sources_not_applicable_yet:(state.candidateEvidence||[]).map(p=>({title:p.title,text:p.text,valid_from:p.validFrom,valid_until:p.validUntil,restriction:'Discovery only. Provenance or applicability is unverified. These entries are not citable legal authority.'})),
      })})
    } else if(job.stage==='submit') {
      if (new TextEncoder().encode(JSON.stringify(state.model)).length>48_000) throw new Error('Provider input too large')
      if((state.submissionCount || 0)>=MAX_SUBMISSIONS) throw new Error('Submission budget exhausted')
      state.submissionCount=(state.submissionCount || 0)+1
      state.intent=crypto.randomUUID()
      state.submittedAt=now()
      // Once claimed, the intent is never resubmitted. A crash after the POST is ambiguous.
      if (!await advance('submitting',{keepLease:true})) return true
      failureCode='submission_unconfirmed'
      const submitRes = await deps.provider.submit(deps.key,state.model!,state.intent)
      if (typeof submitRes === 'object' && submitRes && 'id' in submitRes) {
        state.responseId = submitRes.id
        if (submitRes.status === 'completed' || (submitRes as WireResponse).output?.length) {
          state.providerResponse = submitRes as WireResponse
        }
      } else {
        state.responseId = String(submitRes)
      }
      if (!await advance('collect',{event:stageEvent(state.model?.stage === 'review' ? 'review' : state.standalonePublic ? 'publishing' : 'waiting_for_model')})) {
        if(state.responseId) await deps.provider.cancel(deps.key,state.responseId).catch(()=>undefined)
      }
    } else if(job.stage==='submitting') {
      await advance('failed',{event:{code:'submission_unconfirmed',detail:'The provider submission could not be confirmed. Your message is saved.'}})
    } else if(job.stage==='cancel_provider') {
      if (state.responseId) {
        const cancelled=await deps.provider.cancel(deps.key,state.responseId)
        if(cancelled && deps.store.recordResponse) await deps.store.recordResponse(job,cancelled)
      } else if (state.intent && now()-(state.submittedAt || 0)<90_000 && job.attempts<10) {
        await advance('cancel_provider',{delay:10})
        return true
      }
      await advance('discard')
    } else if(job.stage==='collect') {
      if (job.attempts>64 || now()-state.submittedAt!>30*60_000) {
        await deps.provider.cancel(deps.key,state.responseId!).catch(()=>undefined)
        throw new Error('Collection deadline exceeded')
      }
      const response = state.providerResponse || await deps.provider.collect(deps.key,state.responseId!)
      delete state.providerResponse
      if(response.status!=='queued' && response.status!=='in_progress' && deps.store.recordResponse) {
        await deps.store.recordResponse(job,response)
      }
      state.collectionErrors=0
      if (response.status==='queued' || response.status==='in_progress') {
        await advance('collect',{delay:Math.min(5,2+Math.floor(job.attempts/4))})
      } else if (state.model!.stage==='primary') {
        const output=parsePrimary(response)
        if(output.kind==='tool_calls') {
          state.toolOutput=output
          state.route='research'
          await advance('tools',{event:stageEvent('research')})
        } else {
          const webPassages = extractWebPassagesFromResponse(response, state.context!.asOfDate, (state.evidence || []).length)
            .filter(p => !(state.evidence || []).some(e => e.officialUrl === p.officialUrl))
          if (webPassages.length) {
            state.evidence = [...(state.evidence || []), ...webPassages].slice(0, 12)
            state.limitations = [...new Set([...(state.limitations || []), ...webPassages.flatMap(p => p.limitations)])].slice(0, 12)
            const byUrl = new Map(webPassages.map(p => [p.officialUrl.replace(/\/$/, ''), p.passageId]))
            const byHost = new Map<string, string>()
            for (const p of webPassages) {
              try {
                const host = new URL(p.officialUrl).hostname
                if (!byHost.has(host)) byHost.set(host, p.passageId)
              } catch { /* ignore */ }
            }
            const fallbackWebId = webPassages[0].passageId
            for (const claim of output.answer.claims) {
              const mapped = (claim.evidence_ids || []).map(id => {
                if (typeof id !== 'string') return id
                const trimmed = id.trim().replace(/\/$/, '')
                if (byUrl.has(trimmed)) return byUrl.get(trimmed)!
                if (/^https?:\/\//i.test(trimmed)) {
                  try {
                    const host = new URL(trimmed).hostname
                    if (byHost.has(host)) return byHost.get(host)!
                  } catch { /* ignore */ }
                }
                return id
              })
              claim.evidence_ids = [...new Set(mapped)]
              if (!claim.evidence_ids.length && (claim.kind === 'legal' || claim.kind === 'procedure')) {
                claim.evidence_ids = [fallbackWebId]
              }
            }
          }
          state.answer=output.answer
          if(state.context!.urgent) state.answer.risk='urgent'
          // Only server-authored routine replies bypass generation/review.
          // Older in-flight checkpoints may have a broad 'fast' label.
          if(state.route==='fast')state.route='verified'
          await advance('check',{event:stageEvent('verifying')})
        }
      } else if(state.model!.stage==='review') {
        let review: AgentReview | undefined
        try {
          review = structured<AgentReview>(response, AGENT_REVIEW_SCHEMA.schema)
        } catch {
          console.warn(JSON.stringify({type:'nyay.review_invalid'}))
        }
        const answer = state.answer!
        if (review) {
          const coveredClaimIds = new Set((review.claims || []).map(c => c.claim_id))
          const missingClaimIds = (state.pending || []).filter(id => !coveredClaimIds.has(id))
          for (const missingId of missingClaimIds) {
            state.blocked = { ...(state.blocked || {}), [missingId]: 'unreviewed_coverage_gap' }
          }
        }
        // Failure handling: Avoid automatic repair-review loop! Retain approved content, withhold unsupported claims.
        state.publication = publication(state, answer, review)
        await advance('ready', { event: stageEvent('publishing') })
      } else {
        // Retained for backwards-compatibility if an older repair job settles
        const repair=structured<RepairPatch>(response,AGENT_REPAIR_SCHEMA.schema)
        const removals=new Set(repair.removals)
        const replacements=new Map((repair.replacements || []).map(c=>[c.claim_id,c]))
        const touched=[...(repair.removals || []),...(repair.replacements || []).map(c=>c.claim_id)]
        if (repair.additions?.length || !unique(touched) || touched.some(id=>!state.repairable!.includes(id))) {
          throw new Error('Repair changes exceed rejected claim scope')
        }
        state.withheldRequired=state.answer!.claims.some(c=>removals.has(c.claim_id) && !c.optional)
        state.answer!.claims=state.answer!.claims.filter(c=>!removals.has(c.claim_id)).map(c=>replacements.get(c.claim_id) || c)
        state.repaired=true
        state.publication=publication(state,state.answer!,undefined)
        await advance('ready',{event:stageEvent('publishing')})
      }
    } else if(job.stage==='tools') {
      const output=state.toolOutput!
      if ((state.toolRounds || 0)>=2 || output.calls.length!==1) throw new Error('Tool round limit exceeded')
      const call=output.calls[0]
      let result:unknown={status:state.context!.safety ? 'delivered' : 'not_eligible'}
      if(call.name==='research_legal_issue') {
        const request=JSON.parse(call.arguments) as ResearchRequest
        const existing=state.evidence || []
        const room=Math.max(0,8-existing.length)
        // Give the retriever the remaining capacity so it returns whole companion sets.
        const rawQueries=request.questions.map(q=>q.query).join(' ')
        const publicQuery=state.standalonePublic ? '' : publicIssueQuery(rawQueries,state.context!.priorMessages,state.input.submitted_intake ? 'unknown' : state.context!.memory.memory.domain,false)
        const found=room && publicQuery && !state.toolRounds ? await retrieve(publicQuery,room) : []
        let additions=found.filter(p=>!existing.some(e=>e.passageId===p.passageId))
        if (!additions.length && room && !state.standalonePublic && dateBasis() !== 'incident_date_required' && deps.provider.webSearch) {
          const webQuery = (publicQuery || rawQueries.replace(/\S+@\S+/g, '').replace(/\b\d{6,}\b/g, '').trim()).slice(0, 300)
          if (webQuery) {
            const webFound = await deps.provider.webSearch(deps.key, webQuery, state.context!.asOfDate, state.runtime)
            additions = webFound.filter(p => !existing.some(e => e.passageId === p.passageId || e.officialUrl === p.officialUrl)).slice(0, room)
          }
        }
        state.evidence=[...existing,...additions]
        result={status:additions.length ? 'ok' : 'no_additional_support',evidence:additions,limitations:state.limitations}
      }
      state.toolRounds=(state.toolRounds || 0)+1
      const input=[...state.model!.input,...output.rawOutput,
        {type:'function_call_output',call_id:call.call_id,output:JSON.stringify(result)}]
      delete state.toolOutput
      await submitNext({stage:'primary',input})
    } else if(job.stage==='check') {
      const answer=state.answer!
      assertAnswer(answer)
      const {blocked}=mechanicalChecks(answer,evidenceRegistry(state),state.standalonePublic)
      state.blocked=blocked
      state.pending=answer.claims.filter(c=>!Object.hasOwn(blocked,c.claim_id)).map(c=>c.claim_id)
      if (!state.context!.urgent && !state.standalonePublic && answer.tasks.some(task =>
        task.domain !== 'general' && task.case_link !== 'unrelated')) {
        state.form=buildReplyForm(job.execution_id,answer.questions ?? [],state.input.language,state.input.submitted_intake)
      }
      // The same server-authored form goes in the durable progress event and the
      // final message. The browser can fill it while review runs.
      const intakeEvent = state.form ? { question_form: state.form } : {}

      // Determine if focused semantic review is required:
      // Triggered for newly generated substantive legal rights, limitation deadlines,
      // or consequential legal advice asserted in pending claims.
      const needsSemanticReview = state.pending.some(id => {
        const claim = answer.claims.find(c => c.claim_id === id)
        return claim && (claim.kind !== 'question' || claim.grounding === 'verified_legal_source')
      })

      if ((needsSemanticReview || answer.case_patches?.length) && state.pending.length > 0) {
        await submitNext({stage:'review',input:messageInput({
          answer,pending_claim_ids:state.pending,evidence:evidenceRegistry(state).entries,
          incident_date:state.standalonePublic ? null : incidentDate(),date_basis:dateBasis(),
          ...(state.standalonePublic ? { standalone_public_knowledge: true } : {}),
          law_as_of_date:dateBasis()==='general_current_law' ? state.context!.asOfDate : null,region:region(),
        })},{ ...stageEvent('review'), ...intakeEvent })
      } else {
        // Routine procedural assistance (NCH guidance, questions, practical steps)
        // publishes directly after mechanical checks without an extra model call.
        state.publication = publication(state, answer, undefined)
        await advance('ready', { event: { ...stageEvent('publishing'), ...intakeEvent } })
      }
    } else if(job.stage==='ready') {
      if(!await deps.store.advance(job,'publish',state.publication!)) outcome='fenced'
    } else {
      throw new Error('Unknown turn stage')
    }
  } catch (error) {
    outcome='failed'
    const retryable=!(error instanceof ProviderHttpError) || error.status===429 || error.status>=500
    if(job.stage==='cancel_provider') {
      await advance(job.attempts<4 && retryable ? 'cancel_provider' : 'discard',{delay:10})
    } else if (job.stage==='collect' && retryable && (state.collectionErrors || 0)<3 &&
        (error instanceof ProviderHttpError || error instanceof DOMException || error instanceof TypeError)) {
      state.collectionErrors=(state.collectionErrors || 0)+1
      await advance('collect',{delay:4*state.collectionErrors})
    } else if (['prepare','retrieve','tools'].includes(job.stage) && retryable && job.attempts<4) {
      await advance(job.stage,{delay:4*job.attempts})
    } else if (job.stage==='submit' && failureCode==='submission_unconfirmed') {
      // Leave the intent available briefly for a signed webhook to reconcile it.
      await advance('submitting',{delay:60})
    } else {
      const event=error instanceof LegalEmbeddingUnavailable
        ? {code:'semantic_retrieval_unavailable',detail:'Legal source search is temporarily unavailable. Your message is saved.'}
        : {code:failureCode,detail:'The answer could not be verified. Your message is saved.'}
      await advance('failed',{event})
    }
  } finally {
    if(deps.store.observe) {
      await deps.store.observe(job,{stage:job.stage,attempt:job.attempts,
        durationMs:performance.now()-started,outcome,evidenceCount:state.evidence?.length,
        blockedClaims:state.blocked?Object.keys(state.blocked).length:undefined,
      }).catch(()=>undefined)
    }
  }
  return true
}

export async function prepareSafety(content:string,language:Language,memory:CaseMemoryModel,
  previous:Array<Record<string,unknown>>, options?:{today?:string; lookupContacts?:()=>Promise<Record<string,VerifiedContactRecord>>}) {
  const data=memory as unknown as Record<string,unknown>
  const urgent=classifyUrgentContext(content,data,previous)
  return {
    urgent:urgent.direct_urgent || urgent.urgent_continuation,
    safety:urgent.emit_immediate_safety ? {...await buildSafetyEvent({
      language, category:urgent.category, india:detectIndiaContext(content,data), today:options?.today,
      contacts:await options?.lookupContacts?.().catch(()=>undefined),
    })} : undefined,
  }
}
