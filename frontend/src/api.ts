import type { AgentWorkflow, AnyReplySubmission, CaseRecord, Conversation, Detail, DevspaceData, DevspaceSaveResult, DevspaceValue, DocumentAnalysis, DriveFolderInfo, DriveManifestRecord, EscalationBundle, GmailApproval, GmailDispatch, GmailEvidenceMessage, GoogleProviderConnection, KnowledgeBase, Language, Message, PracticeScenario, PracticeSession, PracticeTurn, RoleplayChatResponse, RoleplaySetup, RoleplayStartResponse, Source, StreamEvent, SubmissionAuditStep, UserActionItem, VerifiedContact } from './types'
import { apiFetch } from './byok'
import { backendConfig } from './backend'
import { SafeAppError, mapHttpStatusToErrorCode } from './errors'

export interface UserKeyStatus { stored: boolean; unlocked: boolean; hint: string | null; server_key: boolean }

export interface NativeFilesBridge {
  saveAndShareBase64File(filename: string, mimeType: string, base64Data: string): boolean | Promise<boolean>
}

declare global {
  interface Window {
    NyayNativeFiles?: NativeFilesBridge
    __nyayHandleBackPress?: () => boolean
    __nyayPendingOAuthCallback?: {
      url?: string
      provider?: string
      code?: string
      state?: string
      error?: string
    }
  }
}

async function blobToBase64(blob: Blob): Promise<string> {
  if (typeof blob.arrayBuffer === 'function') {
    const buf = await blob.arrayBuffer()
    const bytes = new Uint8Array(buf)
    let binary = ''
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i])
    }
    return btoa(binary)
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : ''
      const comma = res.indexOf(',')
      resolve(comma >= 0 ? res.slice(comma + 1) : res)
    }
    reader.onerror = () => reject(reader.error || new Error('Could not read file blob'))
    reader.readAsDataURL(blob)
  })
}

async function saveOrDownloadBlob(blob: Blob, filename: string, mimeType: string): Promise<string> {
  if (typeof window !== 'undefined' && window.NyayNativeFiles?.saveAndShareBase64File) {
    const b64 = await blobToBase64(blob)
    const handled = await window.NyayNativeFiles.saveAndShareBase64File(filename, mimeType, b64)
    if (handled) return filename
  }
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    typeof File === 'function'
  ) {
    try {
      const file = new File([blob], filename, { type: mimeType })
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename })
        return filename
      }
    } catch {
      // Fall through to browser download link if user cancels or Web Share fails
    }
  }
  const url = URL.createObjectURL(blob)
  const link = Object.assign(document.createElement('a'), { href: url, download: filename })
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return filename
}

const csrf = () => document.cookie.split('; ').find(x => x.startsWith('nyay_csrf='))?.split('=').slice(1).join('=') ?? ''

async function call<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (!(init.body instanceof FormData)) headers.set('Content-Type', 'application/json')
  if (init.method && init.method !== 'GET') headers.set('X-CSRF-Token', decodeURIComponent(csrf()))
  let response: Response
  try {
    response = await apiFetch(url, { ...init, headers, credentials: 'include' })
  } catch (error) {
    if (error instanceof SafeAppError) throw error
    throw new SafeAppError('network_error')
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}))
    const serverCode = typeof payload?.code === 'string'
      ? payload.code
      : typeof payload?.detail === 'object' && payload?.detail !== null
        ? payload.detail.code
        : undefined
    throw new SafeAppError(mapHttpStatusToErrorCode(response.status, serverCode))
  }
  return response.json() as Promise<T>
}

async function followDocument(cid:string,initial:AttachmentUpload):Promise<AttachmentUpload> {
  let result=initial
  const until=Date.now()+90_000
  while(['queued','processing'].includes(result.analysis_status||'')&&Date.now()<until) {
    await new Promise(resolve=>setTimeout(resolve,1500))
    result=await call<AttachmentUpload>(`/api/conversations/${cid}/attachments/${result.id}/status`)
  }
  if(['queued','processing'].includes(result.analysis_status||''))throw new Error('Document processing is still running. Reopen Your case to see its saved result.')
  return result
}

const APPROVED_PROGRESS_STAGES = new Set(['understanding', 'researching', 'verifying', 'preparing', 'complete'])

function sanitizeProgressPayload(raw: Partial<StreamEvent>): Partial<StreamEvent> {
  const rawStage = String(raw.stage || '').toLowerCase()
  let stage = 'researching'
  if (APPROVED_PROGRESS_STAGES.has(rawStage)) {
    stage = rawStage
  } else if (['accepted', 'saving', 'routing', 'context', 'intake', 'triage', 'checks'].includes(rawStage)) {
    stage = 'understanding'
  } else if (['review', 'assess_information', 'repair', 'revision', 'revise', 'applicability'].includes(rawStage)) {
    stage = 'verifying'
  } else if (['verify', 'compose', 'structuring', 'publishing', 'result', 'complete'].includes(rawStage)) {
    stage = 'preparing'
  }
  const status = raw.status === 'complete' || raw.status === 'failed' || raw.status === 'fallback'
    ? (raw.status === 'complete' ? 'complete' : 'limited')
    : 'running'
  return {
    stage,
    status,
    // Strip internal agent, tool, action, warning, error, result, route, and passages_count fields
    detail: typeof raw.detail === 'string' && raw.detail.length <= 120 ? raw.detail : undefined,
  }
}

type ResumableStatus = {request_id:string; execution_id:string; status:string; event_transport?:string; error_detail?:{detail?:string}}
type ReplayEvent = {seq:number; kind:string; request_id:string; execution_id:string; payload:Partial<StreamEvent> & Record<string, unknown>}
type ReplayPage = {turn:ResumableStatus;events:ReplayEvent[];sources?:Source[]}
const turnPath = (chat:string, request:string) => `/api/conversations/${chat}/turns/${encodeURIComponent(request)}`

function createReplayApplier(
  request: string,
  progress: (event: StreamEvent) => void,
  getCursor: () => number,
  setCursor: (seq: number) => void,
  onTransport?: (transport?: string) => void,
) {
  return (page: ReplayPage): boolean => {
    if (!page.turn || page.turn.request_id !== request || !Array.isArray(page.events)) {
      throw new Error('Unexpected turn stream')
    }
    if (page.turn.event_transport) onTransport?.(page.turn.event_transport)
    if (page.sources?.length) {
      progress({ stage: 'sources', type: 'sources', rich_sources: page.sources, request_id: request })
    }
    for (const event of page.events) {
      if (event.request_id !== request || event.execution_id !== page.turn.execution_id ||
          !Number.isSafeInteger(event.seq) || event.seq <= getCursor()) continue
      setCursor(event.seq)
      const p = (event.payload || {}) as Partial<StreamEvent> & Record<string, unknown>
      const reqId = event.request_id || request
      if (event.kind === 'progress') {
        const clean = sanitizeProgressPayload(p)
        progress({
          stage: clean.stage || 'researching',
          ...clean,
          type: 'progress',
          question_form: p.question_form,
          approved_text: p.approved_text,
          request_id: reqId,
          execution_id: event.execution_id,
          seq: event.seq,
        })
      } else if (event.kind === 'safety' || event.kind === 'answer_block') {
        progress({
          stage: event.kind,
          ...p,
          type: event.kind,
          request_id: reqId,
          execution_id: event.execution_id,
          seq: event.seq,
        })
      } else if (event.kind === 'bento_delta' || event.kind === 'bento_snapshot') {
        if (Array.isArray(p.sources) && p.sources.length && typeof (p.sources[0] as unknown as Source)?.title === 'string') {
          progress({
            stage: 'sources',
            type: 'sources',
            rich_sources: p.sources as unknown as Source[],
            request_id: reqId,
            execution_id: event.execution_id,
            seq: event.seq,
          })
        }
        progress({
          stage: event.kind,
          type: event.kind,
          bento: p.bento,
          used_web_search: typeof p.used_web_search === 'boolean' ? p.used_web_search : undefined,
          thinking_summary: typeof p.thinking_summary === 'string' ? p.thinking_summary : undefined,
          request_id: reqId,
          execution_id: event.execution_id,
          seq: event.seq,
        })
      } else if (event.kind === 'result') {
        const assistantMsg = p.assistant_message as Message | undefined
        const meta = assistantMsg?.metadata
        const finalSources = (Array.isArray(p.sources) && (p.sources.length === 0 || typeof (p.sources[0] as unknown as Source)?.title === 'string')
          ? (p.sources as unknown as Source[])
          : meta?.sources) as Source[] | undefined
        if (finalSources?.length) {
          progress({
            stage: 'sources',
            type: 'sources',
            rich_sources: finalSources,
            request_id: reqId,
            execution_id: event.execution_id,
            seq: event.seq,
          })
        }
        progress({
          stage: 'result',
          type: 'result',
          bento: (meta?.bento ?? p.bento ?? p.final_bento) as StreamEvent['bento'],
          rich_sources: finalSources,
          question_form: (meta?.question_form ?? p.question_form) as StreamEvent['question_form'],
          used_web_search: typeof meta?.used_web_search === 'boolean'
            ? meta.used_web_search
            : typeof p.used_web_search === 'boolean' ? p.used_web_search : undefined,
          thinking_summary: typeof meta?.thinking_summary === 'string'
            ? meta.thinking_summary
            : typeof p.thinking_summary === 'string' ? p.thinking_summary : undefined,
          assistant_message: assistantMsg,
          user_message: p.user_message as Message | undefined,
          case_memory: p.case_memory as StreamEvent['case_memory'],
          verification: (p.verification ?? meta?.verification) as StreamEvent['verification'],
          request_id: reqId,
          execution_id: event.execution_id,
          seq: event.seq,
        })
      } else if (event.kind === 'thinking_delta' || event.kind === 'thinking') {
        const thinking = typeof p.thinking_summary === 'string'
          ? { thinking_summary: p.thinking_summary }
          : typeof p.delta === 'string' && p.delta ? { delta: p.delta } : undefined
        if (thinking) {
          progress({ stage: 'thinking', type: 'thinking', ...thinking, request_id: reqId, execution_id: event.execution_id, seq: event.seq })
        }
      } else if (event.kind === 'sources') {
        const list = Array.isArray(p.sources) ? (p.sources as unknown as Source[]) : p.rich_sources
        if (Array.isArray(list)) {
          progress({ stage: 'sources', type: 'sources', rich_sources: list, request_id: reqId, execution_id: event.execution_id, seq: event.seq })
        }
      }
    }
    if (page.events?.length === 100) return false
    if (page.turn?.status === 'completed') return true
    if (['interrupted', 'failed'].includes(page.turn?.status)) {
      throw new SafeAppError('turn_failed')
    }
    return false
  }
}

async function consumeNdjsonBody(
  body: ReadableStream<Uint8Array>,
  apply: (page: ReplayPage) => boolean,
  signal?: AbortSignal,
): Promise<'complete' | 'resume' | 'fallback'> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let received = false
  let buffer = ''
  const onAbort = () => { void reader.cancel().catch(() => undefined) }
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    for (;;) {
      if (signal?.aborted) throw new SafeAppError('request_failed')
      const { done, value } = await reader.read()
      if (signal?.aborted) throw new SafeAppError('request_failed')
      if (done) {
        buffer += decoder.decode()
        const tail = buffer.trim()
        if (tail) {
          received = true
          if (apply(JSON.parse(tail))) return 'complete'
        }
        return received ? 'resume' : 'fallback'
      }
      buffer += decoder.decode(value, { stream: true })
      if (buffer.length > 2_000_000) return 'fallback'
      for (let newline = buffer.indexOf('\n'); newline >= 0; newline = buffer.indexOf('\n')) {
        const frame = buffer.slice(0, newline)
        buffer = buffer.slice(newline + 1)
        if (!frame.trim()) continue
        received = true
        if (apply(JSON.parse(frame))) return 'complete'
      }
    }
  } catch (error) {
    if (error instanceof SafeAppError) throw error
    if (signal?.aborted) throw new SafeAppError('request_failed')
    return received ? 'resume' : 'fallback'
  } finally {
    signal?.removeEventListener('abort', onAbort)
    await reader.cancel().catch(() => undefined)
  }
}

async function readTurnStream(path: string, apply: (page: ReplayPage) => boolean, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(19_000)
  const readSignal = signal && typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : signal ?? timeout
  const response = await apiFetch(path, {credentials:'include',signal:readSignal})
  if ([401, 403, 404].includes(response.status)) throw new SafeAppError(mapHttpStatusToErrorCode(response.status))
  if (!response.ok || !response.headers.get('content-type')?.includes('application/x-ndjson') || !response.body) {
    await response.body?.cancel()
    return 'fallback'
  }
  return consumeNdjsonBody(response.body, apply, readSignal)
}

async function followTurn(chat:string, request:string, progress:(event:StreamEvent)=>void, cursor=0,fastStart=false,signal?:AbortSignal,transport?:string) {
  const eventsPath = () => `${turnPath(chat,request)}/events?after_seq=${cursor}`
  const apply = createReplayApplier(request, progress, () => cursor, next => { cursor = next })
  // The event cursor belongs to the saved turn. Neither reconnects nor
  // fallback reads submit a model request again.
  while (transport === 'ndjson-v1' && !signal?.aborted) {
    try {
      const before = cursor
      const result = await readTurnStream(eventsPath() + '&transport=ndjson-v1', apply, signal)
      if (result === 'complete') return
      if (result === 'fallback' || cursor === before) break
    } catch (error) {
      if (error instanceof SafeAppError && ['auth_required','forbidden','not_found','turn_failed'].includes(error.code)) throw error
      break
    }
  }
  let failures=0
  let reads=0
  for (;;) {
    if (signal?.aborted) throw new SafeAppError('request_failed')
    const timeout = AbortSignal.timeout(10_000)
    const readSignal = signal && typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : signal ?? timeout
    let page: ReplayPage
    try {
      page=await call(eventsPath(), {signal:readSignal})
      failures=0
    } catch (error) {
      if(signal?.aborted || ++failures>=5 || (error instanceof SafeAppError && ['auth_required','forbidden','not_found'].includes(error.code))) throw error
      await new Promise(resolve=>setTimeout(resolve,1000*failures))
      continue
    }
    if (apply(page)) return
    if (page.events.length === 100) continue
    reads++
    await new Promise(resolve=>setTimeout(resolve,fastStart&&reads<4?300:reads<4?650:1500))
  }
}

export const api = {
  bootstrap: () => call<{ai_configured:boolean;devspace_enabled?:boolean;privacy_notice:string;disclaimer:string}>('/api/bootstrap'),
  devspace: () => call<DevspaceData>('/api/system/devspace'),
  userKey: () => call<UserKeyStatus>('/api/me/openai-key'),
  saveUserKey: (apiKey: string) => call<UserKeyStatus>('/api/me/openai-key', {method:'PUT', body:JSON.stringify({api_key:apiKey})}),
  removeUserKey: () => call<UserKeyStatus>('/api/me/openai-key', {method:'DELETE'}),
  // Field errors come back as {detail:{errors:{NAME:message}}}; they ride on the thrown error.
  saveDevspace: async (updates:Record<string,DevspaceValue>, clearApiKey=false):Promise<DevspaceSaveResult> => {
    const response = await apiFetch('/api/system/devspace',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','X-CSRF-Token':decodeURIComponent(csrf())},body:JSON.stringify({updates,clear_api_key:clearApiKey})})
    const payload = await response.json().catch(()=>({}))
    if(!response.ok){const errors=payload.detail?.errors||{};throw Object.assign(new SafeAppError('settings_save_failed'),{errors})}
    return payload
  },
  knowledgeBase: () => call<KnowledgeBase>('/api/system/knowledge-base'),
  agentWorkflow: () => call<AgentWorkflow>('/api/system/agent-workflow'),
  list: () => call<Conversation[]>('/api/conversations'),
  create: (language: Language, caseId?: string, draftId?: string) => call<Conversation>('/api/conversations', {
    method: 'POST',
    body: JSON.stringify({
      language,
      ...(caseId ? { case_id: caseId } : {}),
      ...(draftId && backendConfig().mode === 'supabase' ? { draft_id: draftId } : {}),
    }),
  }),
  detail: (id: string) => call<Detail>(`/api/conversations/${id}`),
  rename: (id: string, title: string) => call(`/api/conversations/${id}`, {method:'PATCH', body:JSON.stringify({title})}),
  remove: async (id: string) => {
    const result = await call<{ deleted?: boolean } | null>('/api/conversations/' + encodeURIComponent(id), { method: 'DELETE' })
    if (result?.deleted !== true) throw new SafeAppError('request_failed')
    return result
  },
  turn: async (id: string, content: string, language: Language, requestId: string, attachmentIds: string[]) => {
    if (backendConfig().mode==='supabase') {
      let directResult: { assistant_message: Detail['messages'][number] } | null = null
      await api.streamTurn(id,content,language,requestId,attachmentIds,event => {
        if (event.type === 'result' && event.assistant_message) {
          directResult = { assistant_message: event.assistant_message }
        }
      })
      if (directResult) return directResult
      const {turn}=await call<{turn:ResumableStatus & {result:{assistant_message:Detail['messages'][number]}}}>(turnPath(id,requestId))
      return turn.result
    }
    return call<{assistant_message: Detail['messages'][number]}>(`/api/conversations/${id}/turns`, {method:'POST', body:JSON.stringify({content,language,request_id:requestId,attachment_ids:attachmentIds})})
  },
  activeTurn: async (id:string) => backendConfig().mode==='supabase'
    ? (await call<{turn:ResumableStatus|null}>(turnPath(id,'active'))).turn : null,
  resumeTurn: followTurn,
  cancelTurn: (id:string,request:string) => call(`${turnPath(id,request)}/cancel`,{method:'POST'}),
  streamTurn: async (
    id:string,
    content:string,
    language:Language,
    requestId:string,
    attachmentIds:string[],
    progress:(event:StreamEvent)=>void,
    afterSeq=0,
    userLocation?: { city?: string; district?: string; state?: string; source?: 'browser_geolocation' | 'manual' } | null,
    signal?: AbortSignal,
    reply?: AnyReplySubmission,
  ) => {
    const turnBody = {
      content,
      language,
      request_id: requestId,
      attachment_ids: attachmentIds,
      ...(userLocation && (userLocation.city || userLocation.district || userLocation.state)
        ? { user_location: userLocation }
        : {}),
      ...(reply ? { reply_submission: reply } : {}),
    }
    const query = afterSeq > 0 ? `?after_seq=${afterSeq}` : ''
    const response = await apiFetch(`/api/conversations/${id}/turns/stream${query}`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        Accept: 'application/x-ndjson, application/json',
        'Content-Type': 'application/json',
        'X-CSRF-Token': decodeURIComponent(csrf()),
        ...(afterSeq > 0 ? { 'Last-Event-ID': String(afterSeq) } : {}),
      },
      body: JSON.stringify(turnBody),
      signal,
    })
    const contentType = response.headers.get('content-type') || ''
    const fastStart = content.trim().length <= 80 && attachmentIds.length === 0
    if (contentType.includes('application/x-ndjson')) {
      if (!response.ok) throw new SafeAppError(mapHttpStatusToErrorCode(response.status))
      if (!response.body) {
        return followTurn(id, requestId, progress, afterSeq, fastStart, signal, 'ndjson-v1')
      }
      let cursor = afterSeq
      let lastTransport = 'ndjson-v1'
      const apply = createReplayApplier(
        requestId,
        progress,
        () => cursor,
        next => { cursor = next },
        transport => { if (transport) lastTransport = transport },
      )
      const outcome = await consumeNdjsonBody(response.body, apply, signal)
      if (outcome === 'complete') return
      if (signal?.aborted) throw new SafeAppError('request_failed')
      return followTurn(id, requestId, progress, cursor, fastStart, signal, lastTransport)
    }
    if (response.status === 202 || contentType.includes('application/json')) {
      if (!response.ok) throw new SafeAppError(mapHttpStatusToErrorCode(response.status))
      const admitted = await response.json().catch(() => null)
      return followTurn(id, requestId, progress, afterSeq, fastStart, signal, admitted?.event_transport)
    }
    if(!response.ok) throw new SafeAppError(mapHttpStatusToErrorCode(response.status))
    if(!response.body) throw new SafeAppError('turn_failed')
    const reader=response.body.getReader(), decoder=new TextDecoder();let buffer='',completed=false,lastSeq=afterSeq,activeExecId:string|null=null;const seenRevisions=new Set<string>()
    while(true){const {done,value}=await reader.read();buffer+=decoder.decode(value,{stream:!done});let index:number
      while((index=buffer.indexOf('\n\n'))>=0){const frame=buffer.slice(0,index);buffer=buffer.slice(index+2);const event=frame.split('\n').find(l=>l.startsWith('event: '))?.slice(7);const idLine=frame.split('\n').find(l=>l.startsWith('id: '))?.slice(4);const data=frame.split('\n').filter(l=>l.startsWith('data: ')).map(l=>l.slice(6)).join('\n');if(!data)continue;const payload=JSON.parse(data);if(payload.publication_status==='superseded'||payload.publication_status==='withheld')continue;if(typeof payload.execution_id==='string'&&payload.execution_id){if(activeExecId&&activeExecId!==payload.execution_id){seenRevisions.clear()}activeExecId=payload.execution_id}const seq=typeof payload.seq==='number'?payload.seq:(idLine?Number(idLine):undefined);if(typeof seq==='number'&&!Number.isNaN(seq)){if(seq<=lastSeq)continue;lastSeq=seq}if(event==='delta'&&typeof payload.delta==='string'){progress({stage:'delta',type:'delta',delta:payload.delta,request_id:requestId})}if(event==='thinking'&&typeof payload.delta==='string'){progress({stage:'thinking',type:'thinking',delta:payload.delta,request_id:requestId})}if(event==='status'){progress({stage:'status',type:'status',phase:typeof payload.phase==='string'?payload.phase:undefined,detail:typeof payload.detail==='string'?payload.detail:undefined,request_id:requestId})}if(event==='sources'&&Array.isArray(payload.sources)){progress({stage:'sources',type:'sources',rich_sources:payload.sources,request_id:requestId})}if(event==='progress'){const clean=sanitizeProgressPayload(payload);progress({stage:clean.stage||'researching',...clean,request_id:requestId})}if(event==='safety'&&payload.type==='safety'&&typeof payload.content_id==='string'&&typeof payload.text==='string'&&payload.text.length<=5000)progress({...payload,stage:'safety',request_id:requestId});if(event==='answer_block'&&payload.block&&typeof payload.block.block_id==='string'&&typeof payload.block.content==='string'){const revKey=`${payload.execution_id||requestId}:${payload.block.block_id}:${payload.block_revision||1}`;if(!seenRevisions.has(revKey)){seenRevisions.add(revKey);progress({...payload,type:'answer_block',stage:'answer_block',request_id:requestId})}}if(event==='result')completed=true;if(event==='error')throw new SafeAppError('turn_failed')}
      if(done)break
    }
    if(!completed)throw new Error('Connection interrupted. Your message may still be processing; retry safely.')
  },
  correctAttachment:async(cid:string,id:string,extracted_text:string)=>{
    if(backendConfig().mode!=='supabase')return call<{updated:boolean;analysis?:DocumentAnalysis}>(`/api/conversations/${cid}/attachments/${id}`,{method:'PATCH',body:JSON.stringify({extracted_text})})
    const document=await call<AttachmentUpload>(`/api/conversations/${cid}/attachments/${id}`,{method:'PATCH',body:JSON.stringify({extracted_text})})
    const result=await followDocument(cid,document).catch(error=>{throw Object.assign(error instanceof Error?error:new Error('Analysis not confirmed'),{textSaved:true})})
    if(result.analysis_status==='failed')throw Object.assign(new Error('Correction saved; analysis was not confirmed.'),{textSaved:true})
    return {updated:true,analysis:result.analysis,analysis_status:result.analysis_status}
  },
  reanalyzeAttachment:async(cid:string,id:string)=>{
    if(backendConfig().mode!=='supabase')return call<{analysis:DocumentAnalysis}>(`/api/conversations/${cid}/attachments/${id}/reanalyze`,{method:'POST',body:'{}'})
    const document=await call<AttachmentUpload>(`/api/conversations/${cid}/attachments/${id}/reanalyze`,{method:'POST',body:'{}'})
    const result=await followDocument(cid,document)
    if(result.analysis_status==='failed')throw new Error('Analysis was not confirmed. Your saved text remains available.')
    return {analysis:result.analysis,analysis_status:result.analysis_status}
  },
  attachmentPreviewUrl:(cid:string,id:string)=>`/api/conversations/${cid}/attachments/${id}/preview`,
  attachmentPreview:async(cid:string,id:string)=>backendConfig().mode==='supabase'?call<{url:string;mime_type:string}>(`/api/conversations/${cid}/attachments/${id}/preview`):{url:`/api/conversations/${cid}/attachments/${id}/preview`,mime_type:''},
  setAttachmentConsent:(cid:string,id:string,consented:boolean)=>call<{attachment_id:string;consent_status:'consented'|'withheld'}>(`/api/conversations/${cid}/attachments/${id}/consent`,{method:'POST',body:JSON.stringify({consented})}),
  upload: async (id: string, file: File, onStage?:(stage:string)=>void) => {
    if (backendConfig().mode !== 'supabase') {
      const body=new FormData();body.append('file',file)
      return call<AttachmentUpload>(`/api/conversations/${id}/attachments`,{method:'POST',body})
    }
    const [{prepareDocument},{uploadPrivateFile}]=await Promise.all([import('./document-preparation'),import('./storage')])
    const prepared=await prepareDocument(file,onStage)
    const context=await call<{case_id:string}>(`/api/conversations/${id}/attachments/context`)
    onStage?.('Uploading private original for temporary processing')
    const original=await uploadPrivateFile({bucket:'nyay-case-evidence',purpose:'case_evidence',file,caseId:context.case_id,metadata:{kind:'agent_document_original',temporary_processing:true}})
    for(const page of prepared.pages) {
      if(!page.image)continue
      const imageFile=new File([page.image],`page-${page.page}.jpg`,{type:'image/jpeg'})
      const image=await uploadPrivateFile({bucket:'nyay-case-evidence',purpose:'case_evidence',file:imageFile,caseId:context.case_id,metadata:{kind:'agent_document_page',source_sha256:original.sha256,page:page.page,temporary_processing:true}})
      page.image_file_id=image.id
      delete page.image
    }
    onStage?.('Analyzing document')
    let result=await call<AttachmentUpload>(`/api/conversations/${id}/attachments/import`,{method:'POST',body:JSON.stringify({private_file_id:original.id,preparation:prepared})})
    return followDocument(id,result)

  },
  transcribe: async (file: File) => { const body=new FormData(); body.append('file',file); return call<{transcript:string}>('/api/audio/transcribe',{method:'POST',body}) },
  saveDraft: (cid:string, title:string, content:string) => call(`/api/conversations/${cid}/drafts`,{method:'POST',body:JSON.stringify({title,content})}),
  updateDraft:(cid:string,id:string,title:string,content:string,expected_version:number)=>call<{version:number}>(`/api/conversations/${cid}/drafts/${id}`,{method:'PATCH',body:JSON.stringify({title,content,expected_version})}),
  escalationBundle:(cid:string)=>call<EscalationBundle>(`/api/conversations/${cid}/escalation-bundle`),
  // Fetched in the page and saved from a blob, so it behaves the same in every browser and
  // failures are reported instead of silently opening nothing.
  downloadEscalationBundle: async (cid:string, format:'pdf'|'docx') => {
    const response = await apiFetch(`/api/conversations/${cid}/escalation-bundle/export/${format}`,{credentials:'include'})
    if(!response.ok)throw new Error(response.status===503?'Busy right now. Please try again shortly.':'The file could not be prepared. Please try again.')
    const filename = /filename="([^"]+)"/.exec(response.headers.get('content-disposition')||'')?.[1] || `nyay-saathi-lawyer-bundle.${format}`
    const mimeType = format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    return saveOrDownloadBlob(await response.blob(), filename, mimeType)
  },
  downloadCaseFollowUp: async (caseId: string, date: string, language: Language) => {
    const day = new Date(date + 'T00:00:00Z')
    if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date) || !Number.isFinite(day.getTime()) ||
        day.toISOString().slice(0, 10) !== date) {
      throw new SafeAppError('invalid_input', language)
    }

    // Keep the event identifier stable for repeat downloads of the same day.
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(caseId + ':' + date))
    const id = Array.from(new Uint8Array(digest, 0, 16), byte => byte.toString(16).padStart(2, '0')).join('')
    const stamp = new Date().toISOString().replace(/[-:]|\.[0-9]{3}/g, '')
    const summary = language === 'hi' ? 'केस पर अगला कदम' : language === 'hinglish' ? 'Case ka agla kadam' : 'Case follow-up'
    const calendar = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Nyay Saathi//Case follow-up//EN',
      'BEGIN:VEVENT',
      'UID:' + id + '@nyay-saathi',
      'DTSTAMP:' + stamp,
      'DTSTART;VALUE=DATE:' + date.replaceAll('-', ''),
      'DURATION:P1D',
      'SUMMARY:' + summary,
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
      'END:VCALENDAR',
      '',
    ].join('\r\n')
    return saveOrDownloadBlob(new Blob([calendar], { type: 'text/calendar;charset=utf-8' }), 'nyay-saathi-follow-up-' + date + '.ics', 'text/calendar')
  },
  downloadCaseExport: async (cid:string, format:'json'|'docx'|'pdf') => {
    const response = await apiFetch(`/api/conversations/${cid}/export/${format}`,{credentials:'include'})
    if(!response.ok)throw new Error(response.status===503?'Busy right now. Please try again shortly.':'The export could not be prepared. Please try again.')
    const filename = /filename="([^"]+)"/.exec(response.headers.get('content-disposition')||'')?.[1] || `nyay-saathi-case-pack.${format}`
    const mimeType = format === 'json' ? 'application/json' : format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    return saveOrDownloadBlob(await response.blob(), filename, mimeType)
  },
  downloadDraftExport: async (cid:string, draftId:string, format:'pdf'|'docx') => {
    const response = await apiFetch(`/api/conversations/${cid}/drafts/${draftId}/export/${format}`,{credentials:'include'})
    if(!response.ok)throw new Error(response.status===503?'Busy right now. Please try again shortly.':'The draft could not be prepared. Please try again.')
    const filename = /filename="([^"]+)"/.exec(response.headers.get('content-disposition')||'')?.[1] || `prepared-correspondence.${format}`
    const mimeType = format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    return saveOrDownloadBlob(await response.blob(), filename, mimeType)
  },
  addUserAction:(cid:string,title:string,status:'pending'|'completed'|'skipped'='completed',notes='')=>call<UserActionItem>(`/api/conversations/${cid}/actions`,{method:'POST',body:JSON.stringify({title,status,notes})}),
  updateUserAction:(cid:string,actionId:string,status:'pending'|'completed'|'skipped',notes?:string)=>call<UserActionItem>(`/api/conversations/${cid}/actions/${actionId}`,{method:'PATCH',body:JSON.stringify({status,notes})}),
  recordSubmissionStep:(cid:string,target_channel:string,step:'previewed'|'consented'|'submitted_by_user'|'receipt_captured',draft_id?:string,receipt_reference='',notes='')=>call<SubmissionAuditStep>(`/api/conversations/${cid}/submissions`,{method:'POST',body:JSON.stringify({target_channel,step,draft_id,receipt_reference,notes})}),
  setQualityConsent:(cid:string,opted_in:boolean)=>call<{opted_in:boolean}>(`/api/conversations/${cid}/quality-consent`,{method:'POST',body:JSON.stringify({opted_in})}),
  exportTransfer:(cid:string,passphrase:string)=>call<Record<string,unknown>>(`/api/conversations/${cid}/transfer/export`,{method:'POST',body:JSON.stringify({passphrase})}),
  importTransfer:(bundle:Record<string,unknown>,passphrase:string)=>call<{imported:boolean;conversation:Conversation}>('/api/conversations/transfer/import',{method:'POST',body:JSON.stringify({bundle,passphrase})}),
  rotateCredential:()=>call<{rotated:boolean;csrf_token:string}>('/api/privacy/rotate-credential',{method:'POST',body:'{}'}),
  // Package 4: Independent Cases, Lifecycle State & Verified Contact Registry
  listCases:()=>call<CaseRecord[]>('/api/cases'),
  getCase:(caseId:string)=>call<{case:CaseRecord;conversations:Conversation[]}>(`/api/cases/${caseId}`),
  updateLifecycle:(cid:string,payload:{event_kind:'submission'|'promise'|'processed_refund'|'remedy_receipt'|'closure';entry?:Record<string,unknown>;closure_status?:string;domain?:string})=>call<Record<string,unknown>>(`/api/conversations/${cid}/lifecycle`,{method:'POST',body:JSON.stringify(payload)}),
  verifiedContacts:()=>call<{as_of:string;contacts:VerifiedContact[];suppressed_expired_count:number}>('/api/contacts/verified'),
  // Packages 5 & 6: Google Drive & Gmail Integrations
  googleStatus:()=>call<{owner_id:string;google_drive:GoogleProviderConnection|null;google_gmail:GoogleProviderConnection|null;storage_policy:string}>('/api/integrations/google/status'),
  connectGoogle:(payload:{provider:'google_drive'|'google_gmail';provider_account_email:string;granted_scopes:string[];access_token:string;refresh_token?:string;reply_monitoring_opted_in?:boolean})=>call<{connected:boolean;connection:GoogleProviderConnection;oauth_secrets_isolated:boolean}>('/api/integrations/google/connect',{method:'POST',body:JSON.stringify(payload)}),
  disconnectGoogle:(provider:'google_drive'|'google_gmail')=>call<{revoked:boolean;provider:string;secrets_purged:boolean}>('/api/integrations/google/disconnect',{method:'POST',body:JSON.stringify({provider})}),
  setGmailReplyMonitoring:(opted_in:boolean)=>call<{reply_monitoring_opted_in:boolean;auto_send_enabled:boolean;auto_escalation_enabled:boolean;note:string}>('/api/integrations/google/gmail-monitoring',{method:'PATCH',body:JSON.stringify({opted_in})}),
  driveManifest:(cid:string)=>call<{case_id:string;connection:GoogleProviderConnection|null;folder:DriveFolderInfo|null;items:DriveManifestRecord[];local_v2_migration_policy:string}>(`/api/conversations/${cid}/drive/manifest`),
  createDriveFolder:(cid:string)=>call<DriveFolderInfo>(`/api/conversations/${cid}/drive/folder`,{method:'POST',body:'{}'}),
  uploadToDrive:(cid:string,payload:{filename:string;mime_type?:string;text?:string;content_base64?:string;evidence_type?:string;provenance?:'user_uploaded_original'|'user_selected_drive_file'|'local_v2_disclosed_explicit'})=>call<{item:DriveManifestRecord;duplicate_reused:boolean}>(`/api/conversations/${cid}/drive/upload`,{method:'POST',body:JSON.stringify(payload)}),
  reconcileDrive:(cid:string,provider_file_states:Record<string,'present'|'moved'|'trashed'|'missing'>={})=>call<{case_id:string;connection_status:string;summary:Record<string,number>;items:DriveManifestRecord[]}>(`/api/conversations/${cid}/drive/reconcile`,{method:'POST',body:JSON.stringify({provider_file_states})}),
  cleanupTemporaryDriveData:(cid:string)=>call<{case_id:string;temporary_artifacts_cleaned:number;status:string}>(`/api/conversations/${cid}/drive/cleanup-temporary`,{method:'POST',body:'{}'}),
  gmailState:(cid:string)=>call<{case_id:string;connection:GoogleProviderConnection|null;evidence_messages:GmailEvidenceMessage[];approvals:GmailApproval[];dispatches:GmailDispatch[]}>(`/api/conversations/${cid}/gmail/state`),
  importGmailEvidence:(cid:string,payload:{gmail_message_id:string;gmail_thread_id?:string;sender:string;recipient?:string;subject:string;snippet?:string;body_text?:string})=>call<{imported:GmailEvidenceMessage;untrusted_data_isolation:{passive_evidence_only:boolean;can_modify_recipients_or_tools:boolean;flags_detected:string[]}}>(`/api/conversations/${cid}/gmail/import`,{method:'POST',body:JSON.stringify(payload)}),
  createGmailApproval:(cid:string,payload:{to_recipients:string[];cc_recipients?:string[];bcc_recipients?:string[];subject:string;body:string;selected_attachment_ids:string[];reply_thread_id?:string|null})=>call<GmailApproval>(`/api/conversations/${cid}/gmail/approvals`,{method:'POST',body:JSON.stringify(payload)}),
  sendApprovedGmail:(cid:string,payload:{approval_id:string;to_recipients:string[];cc_recipients?:string[];bcc_recipients?:string[];subject:string;body:string;selected_attachment_ids:string[];reply_thread_id?:string|null;simulate_ambiguous_timeout?:boolean})=>call<{sent:boolean;dispatch:GmailDispatch;event_classification:string;notice:string}>(`/api/conversations/${cid}/gmail/send`,{method:'POST',body:JSON.stringify(payload)}),
  reconcileGmailSend:(cid:string,payload:{approval_id:string;provider_sent_found:boolean;gmail_message_id?:string})=>call<{reconciled:boolean;outcome:string;dispatch:GmailDispatch}>(`/api/conversations/${cid}/gmail/reconcile`,{method:'POST',body:JSON.stringify(payload)}),
  practiceScenarios:(cid:string)=>call<PracticeScenario[]>(`/api/conversations/${cid}/practice/scenarios`),
  startPracticeSession:(cid:string,payload:{scenario_id:string;custom_scenario?:string;language?:Language})=>call<PracticeSession>(`/api/conversations/${cid}/practice/sessions`,{method:'POST',body:JSON.stringify(payload)}),
  listPracticeSessions:(cid:string)=>call<PracticeSession[]>(`/api/conversations/${cid}/practice/sessions`),
  getPracticeSession:(cid:string,sid:string)=>call<PracticeSession>(`/api/conversations/${cid}/practice/sessions/${sid}`),
  practiceTurn:(cid:string,sid:string,user_argument:string,language:Language)=>call<PracticeTurn>(`/api/conversations/${cid}/practice/sessions/${sid}/turns`,{method:'POST',body:JSON.stringify({user_argument,language})}),
  exportPracticeActions:(cid:string,sid:string,action_titles:string[])=>call<{exported_count:number;status:string}>(`/api/conversations/${cid}/practice/sessions/${sid}/export-actions`,{method:'POST',body:JSON.stringify({action_titles})}),
  roleplaySetup:(cid:string,language:Language='en')=>call<RoleplaySetup>(`/api/conversations/${cid}/roleplay/setup?language=${language}`),
  roleplayStart:(cid:string,stakeholder:string,customStakeholder?:string,language?:Language,setup?:RoleplaySetup|null)=>call<RoleplayStartResponse>(`/api/conversations/${cid}/roleplay/start`,{method:'POST',body:JSON.stringify({stakeholder,custom_stakeholder:customStakeholder,language,case_title:setup?.case_title,case_synopsis:setup?.case_synopsis})}),
  roleplayChat:(cid:string,sessionId:string,message:string,language?:Language)=>call<RoleplayChatResponse>(`/api/conversations/${cid}/roleplay/chat?session_id=${sessionId}`,{method:'POST',body:JSON.stringify({message,language})}),
  // Streams the character's reply: onDelta gets text as it is written, the promise the final result.
  roleplayChatStream: async (cid:string,sessionId:string,message:string,language:Language,onDelta:(text:string)=>void):Promise<RoleplayChatResponse> => {
    const response = await apiFetch(`/api/conversations/${cid}/roleplay/chat/stream?session_id=${sessionId}`,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','X-CSRF-Token':decodeURIComponent(csrf())},body:JSON.stringify({message,language})})
    if(!response.ok || !response.body) throw new Error(response.status===503?'Practice is busy right now. Please try again shortly.':'Could not get a reply. Please retry.')
    const reader=response.body.getReader(), decoder=new TextDecoder();let buffer='',result:RoleplayChatResponse|null=null
    while(true){const {done,value}=await reader.read();buffer+=decoder.decode(value,{stream:!done});let index:number
      while((index=buffer.indexOf('\n\n'))>=0){const frame=buffer.slice(0,index);buffer=buffer.slice(index+2);const event=frame.split('\n').find(l=>l.startsWith('event: '))?.slice(7);const data=frame.split('\n').filter(l=>l.startsWith('data: ')).map(l=>l.slice(6)).join('\n');if(!data)continue;const payload=JSON.parse(data);if(event==='delta'&&typeof payload.text==='string')onDelta(payload.text);if(event==='result')result=payload;if(event==='error')throw new Error('This practice session has ended. Start a new one.')}
      if(done)break
    }
    if(!result)throw new Error('Connection interrupted. Please retry.')
    return result
  },
}

interface AttachmentUpload {
  analysis_status?:string
  analysis_error?:string|null
  id: string
  case_id?: string
  filename: string
  extraction_status: string
  storage_bucket?: string
  storage_path?: string
  analysis?: DocumentAnalysis | null
  contradictions_detected?: unknown[]
  proposed_fact_keys?: string[]
}
