import { afterEach,expect,it,vi } from 'vitest'
import { routineReply } from '../../supabase/functions/nyay-api/fast-route.ts'
import { runOneTurnStep,type TurnWork,type PreparedContext } from '../../supabase/functions/nyay-api/resumable-turn.ts'
import { createResumableHandler } from '../../supabase/functions/nyay-api/resumable-http.ts'
import { defaultCaseMemory } from '../../supabase/functions/nyay-api/contracts.ts'
import { DEFAULT_RUNTIME } from '../../supabase/functions/nyay-api/runtime-config.ts'
import type { BackgroundProvider } from '../../supabase/functions/nyay-api/background-provider.ts'
import type { RetrievedPassage } from '../../supabase/functions/nyay-api/retrieval-port.ts'
import {hasOriginalLegalText} from '../../supabase/functions/nyay-api/legal-retrieval.ts'

afterEach(()=>vi.restoreAllMocks())
const memory=()=>({version:4,memory:defaultCaseMemory(),summary:'Seller refused replacement',staged_patches:[],case_proposals:[],quality_review_consent:false})
const context=():PreparedContext=>({memory:memory(),requestId:'fixture',region:null,incidentDate:null,asOfDate:'2026-12-07',priorMessages:[],attachments:[],urgent:false})
const job=(content:string):TurnWork=>({execution_id:'execution',owner_id:'owner',lease_token:'lease',stage:'prepare',attempts:1,checkpoint:{input:{content,language:'en',attachment_ids:[]},runtime:DEFAULT_RUNTIME}})
const provider:BackgroundProvider={submit:vi.fn(async()=>{throw new Error('Unexpected provider call')}),collect:vi.fn(async()=>{throw new Error('Unexpected collection')}),cancel:vi.fn(async()=>undefined)}

it('uses the approved no-model route for standalone greetings, definitions and suggestions',()=>{
 for(const text of ['hi','Hello!','नमस्ते 🙏','धन्यवाद','thanks','What’s a refund reference?','What should I do first if my refund hasn’t arrived?'])expect(routineReply(text,'en',[])).not.toBeNull()
 for(const text of ['hi my account was hacked','thanks, can I sue?','What is a refund reference and what deadline applies?','yes','ok','₹5,000','last month','not sure','help'])expect(routineReply(text,'en',[])).toBeNull()
 expect(routineReply('hi','en',['document-id'])).toBeNull()
})

it('does not treat generated summaries, playbooks or unreviewed precedents as original legal authority',()=>{
 expect(hasOriginalLegalText({knowledge_type:'rule',review_status:'source_verified_unreviewed'})).toBe(true)
 for(const kind of ['playbook','proposition','complaint_template','judgment'])expect(hasOriginalLegalText({knowledge_type:kind,review_status:'source_verified_unreviewed'})).toBe(false)
 expect(hasOriginalLegalText({knowledge_type:'statute',review_status:'ai_structured_unreviewed'})).toBe(false)
 expect(hasOriginalLegalText({knowledge_type:'judgment',review_status:'human_reviewed'})).toBe(true)
})

it('a greeting publishes with zero retrieval/model calls and preserves the active intake question',async()=>{
 const work=job('hi'),ctx=context();ctx.memory.memory.pending_questions=[{id:'q',text:'When was it delivered?',status:'asked'}]
 const retrieve=vi.fn(async()=>{throw new Error('Unexpected retrieval')})
 const store={claim:async()=>work,advance:vi.fn(async(_job:TurnWork,_stage:string)=>true)}
 await runOneTurnStep({store,provider,retrieve,key:'fixture',prepare:async()=>ctx})
 expect(store.advance.mock.calls[0][1]).toBe('ready')
 const publication=work.checkpoint.publication as any
 expect(publication.content).toContain('Hello')
 expect(publication.memory.pending_questions[0].status).toBe('asked')
 expect(publication.metadata.publication_status).toBe('supported')
 expect(publication.metadata.verification.independent_review_performed).toBe(false)
 expect(retrieve).not.toHaveBeenCalled();expect(provider.submit).not.toHaveBeenCalled()
})

it('events reads return without claiming work or waiting for any provider request',async()=>{
 const rpc=vi.fn(async()=>{throw new Error('GET attempted a mutation')})
 const handler=createResumableHandler({rpc:rpc as any,provider,key:'fixture',scheduleSecret:'',webhookSecret:'',
 authenticate:async()=>({id:'owner'}),read:async()=>({execution_id:'execution',status:'running'}),events:async()=>[],
 retrieve:async()=>({passages:[],limitations:[]}),prepare:async()=>context()},async()=>new Response(null,{status:204}))
 const response=await handler(new Request('http://localhost/api/conversations/11111111-1111-4111-8111-111111111111/turns/slow/events',{headers:{Authorization:'Bearer owner'}}))
 expect(response.status).toBe(200);expect((await response.json()).turn.status).toBe('running')
 expect(rpc).not.toHaveBeenCalled()
})

it('passes the previous assistant question and remedy but never promotes unknown-date discovery into citable evidence',async()=>{
 const work=job('My phone is defective. I want a replacement.');work.stage='retrieve'
 const ctx=context();ctx.memory.memory.requested_remedy='replacement';ctx.recentDialogue=[{id:'a',role:'assistant',content:'When was it delivered?'}];work.checkpoint.context=ctx
 const passage:RetrievedPassage={passageId:'current_source',documentId:'official',title:'Consumer remedy',text:'An applicable remedy depends on the facts.',locator:'Section fixture',officialUrl:'https://consumeraffairs.nic.in/',authority:'Official',region:'India',validFrom:'2020-01-01',validUntil:null,version:'1',acquiredAt:'2026-12-07',reviewState:'approved',limitations:[],relatedPassageIds:[]}
 const store={claim:async()=>work,advance:vi.fn(async()=>true)}
 await runOneTurnStep({store,provider,retrieve:async()=>({passages:[passage],limitations:[]}),key:'fixture',prepare:async()=>ctx})
 const input=JSON.parse(String(work.checkpoint.model!.input[0].content))
 expect(input.case_context.requested_remedy).toBe('replacement')
 expect(input.case_context.recent_dialogue[0].content).toContain('When was it delivered')
 expect(input.candidate_sources_not_applicable_yet).toHaveLength(1)
 expect(input.evidence.current_source).toBeUndefined()
 expect(work.checkpoint.evidence).toEqual([])
})


it('routes the streaming endpoint through the metered durable admission contract', async () => {
 const rpc=vi.fn(async()=>({execution_id:'execution',status:'queued'}))
 const handle=createResumableHandler({rpc:rpc as any,provider,key:'fixture',scheduleSecret:'',webhookSecret:'',
  authenticate:async()=>({id:'owner'}),read:async()=>null,events:async()=>[],
  retrieve:async()=>({passages:[],limitations:[]}),prepare:async()=>context()},
  async()=>new Response(null,{status:204}))
 const response=await handle(new Request('http://localhost/api/conversations/11111111-1111-4111-8111-111111111111/turns/stream',{
  method:'POST',headers:{Authorization:'Bearer fixture','Content-Type':'application/json'},
  body:JSON.stringify({content:'Could this refund procedure apply?',language:'en',request_id:'request-fixture',attachment_ids:[]}),
 }))
 expect(response.status).toBe(202)
 expect(rpc).toHaveBeenCalledWith('nyay_resume_admit',expect.objectContaining({p_owner:'owner',p_reserve:expect.any(Number)}))
 expect(provider.submit).not.toHaveBeenCalled()
})

it('starts the private v3 stream only after the database confirms per-call budgeting', async () => {
  const agentV3 = vi.fn(async () => new Response(null, {status:200}))
  const admission = {execution_id:'execution', status:'queued', v3_web_reserved:true, v3_per_call_budget:true}
  const rpc = vi.fn(async () => admission)
  const dependencies = {
    rpc:rpc as Parameters<typeof createResumableHandler>[0]['rpc'], provider, key:'fixture',
    agentV3, agentV3Enabled:true, canaryPerCallBudget:true, scheduleSecret:'', webhookSecret:'',
    authenticate:async () => ({id:'owner'}), read:async () => null, events:async () => [],
    retrieve:async () => ({passages:[],limitations:[]}), prepare:async () => context(),
  }
  const fallback = async () => new Response(null, {status:204})
  const handle = createResumableHandler(dependencies, fallback)
  const request = (limit?: string, accept = 'application/x-ndjson') => new Request(
    'http://localhost/api/conversations/11111111-1111-4111-8111-111111111111/turns/stream', {
      method:'POST', headers:{Accept:accept, ...(limit !== undefined && {'X-Nyay-Eval-Remaining-Usd':limit})},
      body:JSON.stringify({content:'hello',language:'en',request_id:'req_budget',attachment_ids:[],
        v3PerCallBudget:false, v3MaxTurnUsd:100}),
    },
  )
  for (const invalid of ['0','0.000','-1','1e2','0.1234567891']) expect((await handle(request(invalid))).status).toBe(422)
  expect((await handle(request(undefined,'application/json'))).status).toBe(406)
  expect(rpc).not.toHaveBeenCalled()
  expect((await handle(request('0.011000001'))).status).toBe(200)
  expect(rpc).toHaveBeenLastCalledWith('nyay_resume_admit',expect.objectContaining({
    p_reserve:0, p_runtime:{...DEFAULT_RUNTIME,v3NativeWebBudget:true,v3PerCallBudget:true,v3MaxTurnUsd:'0.011000001'},
  }))
  expect((await handle(request())).status).toBe(200)
  expect(rpc).toHaveBeenLastCalledWith('nyay_resume_admit',expect.objectContaining({
    p_reserve:0, p_runtime:{...DEFAULT_RUNTIME,v3NativeWebBudget:true,v3PerCallBudget:true},
  }))
  rpc.mockResolvedValueOnce({...admission,v3_per_call_budget:false})
  expect((await handle(request('1'))).status).toBe(503)
  rpc.mockResolvedValueOnce({...admission,v3_web_reserved:false})
  expect((await handle(request('1'))).status).toBe(503)
  expect(agentV3).toHaveBeenCalledTimes(2)
  const ordinary = createResumableHandler({...dependencies,canaryPerCallBudget:false}, fallback)
  expect((await ordinary(request('0.000000001'))).status).toBe(200)
  expect(rpc).toHaveBeenLastCalledWith('nyay_resume_admit',expect.objectContaining({
    p_reserve:expect.any(Number), p_runtime:{...DEFAULT_RUNTIME,v3NativeWebBudget:true},
  }))
})
