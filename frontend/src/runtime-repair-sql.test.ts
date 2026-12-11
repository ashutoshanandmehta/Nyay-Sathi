// @vitest-environment node
import { PGlite } from '@electric-sql/pglite'
import { afterAll,beforeAll,expect,it } from 'vitest'
import repair from '../../supabase/operations/agent-runtime-repair.sql?raw'
import createConversationOnce from '../../supabase/migrations/20261210053331_create_conversation_once.sql?raw'
import adaptiveReplyIntake from '../../supabase/migrations/20261211133823_adaptive_reply_intake.sql?raw'
import { defaultCaseMemory } from '../../supabase/functions/nyay-api/contracts.ts'
import { DEFAULT_RUNTIME,callReserve,runReserve } from '../../supabase/functions/nyay-api/runtime-config.ts'

const migrations=import.meta.glob('../../supabase/migrations/20261119*.sql',{query:'?raw',import:'default',eager:true}) as Record<string,string>
const owner='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222'
let db:PGlite,chat:string,caseId:string,file:string
const sql=async<T=any>(q:string,args:unknown[]=[]) => (await db.query<T>(q,args)).rows
const rpc=async<T=any>(name:string,args:Record<string,unknown>={})=>(await sql<{v:T}>(`select public.${name}(${Object.keys(args).map((k,i)=>`${k}=>$${i+1}`).join(',')}) v`,Object.values(args)))[0].v
const reserve=callReserve({...DEFAULT_RUNTIME,maxOutputTokens:8192})
const preparation={pages:[{page:1,text:'Invoice INR 1200',method:'plain_text'}],page_count:1,limitations:[]}
const admit=()=>rpc('nyay_document_admit',{p_owner:owner,p_chat:chat,p_file:file,p_sha256:'a'.repeat(64),p_preparation:preparation,p_runtime:DEFAULT_RUNTIME,p_reserve:reserve,p_text:preparation.pages[0].text,p_pages:[{page:1,start:0,end:16,method:'plain_text'}]})

beforeAll(async()=>{
 db=new PGlite()
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema public,auth to anon,authenticated,service_role;insert into auth.users values('${owner}'),('${other}');`)
 for(const path of Object.keys(migrations).sort())await db.exec(migrations[path])
 await db.exec(`create table public.nyay_private_files(id uuid primary key default gen_random_uuid(),owner_id uuid not null,case_id uuid,bucket_id text,storage_path text,purpose text,filename text,mime_type text,byte_length integer,sha256 text,metadata jsonb,created_at timestamptz default now());alter table public.nyay_case_documents add column storage_bucket text,add column storage_path text,add column storage_uploaded_at timestamptz;`)
 await db.exec(repair.split('-- HOSTED SCHEDULER:')[0])
 await db.exec(createConversationOnce)
 await db.exec(adaptiveReplyIntake)
 caseId=(await sql('insert into nyay_cases(owner_id) values($1) returning id',[owner]))[0].id
 chat=(await sql('insert into nyay_conversations(owner_id,case_id) values($1,$2) returning id',[owner,caseId]))[0].id
 file=(await sql("insert into nyay_private_files(owner_id,case_id,bucket_id,storage_path,purpose,filename,mime_type,byte_length,metadata) values($1::uuid,$2,'nyay-case-evidence',$1::text||'/invoice.txt','case_evidence','invoice.txt','text/plain',16,'{\"kind\":\"agent_document_original\"}') returning id",[owner,caseId]))[0].id
},60_000)
afterAll(async()=>{await db?.close()})

it('admits one private form receipt per published source and records replay timing', async () => {
 const source = '33333333-3333-4333-8333-333333333333'
 const formOwner = '44444444-4444-4444-8444-444444444444'
 await sql('insert into auth.users values ($1)',[formOwner])
 const [caseRow] = await sql('insert into nyay_cases(owner_id) values($1) returning id',[formOwner])
 const [conversation] = await sql('insert into nyay_conversations(owner_id,case_id) values($1,$2) returning id',[formOwner,caseRow.id])
 const result = {assistant_message:{metadata:{question_form:{id:source,topic_id:source,revision:1}}}}
 await sql("insert into nyay_turn_executions(id,owner_id,conversation_id,request_id,status,payload_hash,result,created_at) values($1,$2,$3,'form-source','completed','fixture',$4,now()- interval '2 seconds')",[source,formOwner,conversation.id,result])
 await sql("insert into nyay_turn_events(execution_id,owner_id,request_id,seq,kind,payload) values($1,$2,'form-source',1,'progress',$3),($1,$2,'form-source',2,'result','{}')",[source,formOwner,{question_form:{id:source}}])
 const answers = [{question_id:'refund_started', status:'answered', value:'no', attempt:1}]
 const args = {p_owner:formOwner,p_chat:conversation.id,p_request:'reply_'+source,
  p_payload:{content:'No',language:'en',attachment_ids:[],submitted_intake:{form_id:source,topic_id:source,answers}},
  p_reserve:runReserve(DEFAULT_RUNTIME),p_runtime:DEFAULT_RUNTIME}
 expect(await rpc('nyay_resume_admit_form',{...args,p_owner:other})).toEqual({error:'not_found'})
 expect(await rpc('nyay_resume_admit_form',{...args,p_request:'new-attempt'})).toEqual({error:'invalid_form'})
 const first = await rpc('nyay_resume_admit_form',args)
 expect(first.status).toBe('queued')
 expect(await rpc('nyay_resume_admit_form',args)).toEqual(first)
 expect(await rpc('nyay_resume_admit_form',{...args,p_payload:{...args.p_payload,content:'New answer'}})).toEqual({error:'request_conflict'})
 const messages = await sql("select metadata from nyay_messages where owner_id=$1 and role='user'",[formOwner])
 expect(messages).toEqual([{metadata:{reply_form_id:source,reply_answers:answers}}])
 const [budget] = await sql('select estimated_spend_usd,requests_count from nyay_usage_budgets where owner_id=$1',[formOwner])
 expect(budget.requests_count).toBe(1)
 expect(Number(budget.estimated_spend_usd)).toBeCloseTo(runReserve(DEFAULT_RUNTIME))
 const timingArgs = {p_owner:formOwner,p_chat:conversation.id,p_request:'form-source'}
 expect(await rpc('nyay_reply_timing',timingArgs)).toMatchObject({first_useful_ms:expect.any(Number),completed_ms:expect.any(Number),first_reviewed_ms:null})
 expect(await rpc('nyay_reply_timing',{...timingArgs,p_owner:other})).toBeNull()
 await db.exec('set role authenticated')
 try {
  await expect(rpc('nyay_resume_admit_form',args)).rejects.toThrow('permission denied')
 } finally {
  await db.exec('reset role')
 }
 await sql("select nyay_resume_cancel($1,$2,$3)",[formOwner,conversation.id,args.p_request])
})

it('admits idempotently, rejects another owner and reserves shared spend exactly once',async()=>{
 expect(await rpc('nyay_resume_next_delay')).toBeNull()
 const first=await admit();expect(first.document.id).toBeTruthy()
 const second=await admit();expect(second.document.id).toBe(first.document.id)
 expect((await sql('select * from nyay_document_jobs')).length).toBe(1)
 expect(Number((await sql('select estimated_spend_usd from nyay_usage_budgets where owner_id=$1',[owner]))[0].estimated_spend_usd)).toBeCloseTo(reserve)
 expect(await rpc('nyay_document_admit',{p_owner:other,p_chat:chat,p_file:file,p_sha256:'a'.repeat(64),p_preparation:preparation,p_runtime:DEFAULT_RUNTIME,p_reserve:reserve,p_text:'x',p_pages:[]})).toEqual({error:'not_found'})
})

it('fences stale workers, commits an analysis once and settles actual usage without rewriting allegations',async()=>{
 const job=await rpc('nyay_document_claim');expect(job.document_id).toBeTruthy()
 expect(await rpc('nyay_document_claim')).toBeNull()
 const args={p_id:job.id,p_token:job.lease_token,p_status:'ready',p_text:'Invoice INR 1200',p_analysis:{summary:'Invoice states INR 1200',document_type:'invoice_receipt',extracted_fields:[],may_support:['payment']},p_pages:[],p_actual:0.01,p_response:'resp_fixture',p_error:null}
 expect(await rpc('nyay_document_finish',{...args,p_token:other})).toBe(false)
 expect(await rpc('nyay_document_submitting',{p_id:job.id,p_token:job.lease_token})).toBe(true)
 expect(await rpc('nyay_document_finish',args)).toBe(true)
 expect(await rpc('nyay_document_finish',args)).toBe(false)
 expect(Number((await sql('select estimated_spend_usd from nyay_usage_budgets where owner_id=$1',[owner]))[0].estimated_spend_usd)).toBeCloseTo(0.01)
 const memory=(await sql('select memory from nyay_case_memory where case_id=$1',[caseId]))[0].memory
 expect(memory.evidence[0].status).toBe('private_document_unassessed')
 expect(memory.facts||{}).toEqual({})
})

it('revoking queued analysis releases its reserve and prevents any worker claim',async()=>{
 const document=(await admit()).document
 const next=await rpc('nyay_document_reanalyze',{p_owner:owner,p_case:caseId,p_document:document.id,p_expected_version:1,p_preparation:preparation,p_runtime:DEFAULT_RUNTIME,p_reserve:reserve,p_corrected:true})
 expect(next.document.version).toBe(2)
 await rpc('nyay_document_consent',{p_owner:owner,p_case:caseId,p_document:document.id,p_consent:false})
 expect(await rpc('nyay_document_claim')).toBeNull()
 expect(Number((await sql('select estimated_spend_usd from nyay_usage_budgets where owner_id=$1',[owner]))[0].estimated_spend_usd)).toBeCloseTo(0.01)
})

it('restricts worker authentication, jobs and economic RPCs to the service role',async()=>{
 await db.exec('set role authenticated')
 await expect(sql('select * from nyay_document_jobs')).rejects.toThrow('permission denied')
 await expect(rpc('nyay_worker_authorized',{p_token:'x'.repeat(64)})).rejects.toThrow('permission denied')
 await expect(rpc('nyay_document_claim')).rejects.toThrow('permission denied')
 await db.exec('reset role')
})

it('does not resubmit or refund an ambiguously submitted document after lease expiry',async()=>{
 file=(await sql("insert into nyay_private_files(owner_id,case_id,bucket_id,storage_path,purpose,filename,mime_type,byte_length,metadata) values($1::uuid,$2,'nyay-case-evidence',$1::text||'/second.txt','case_evidence','second.txt','text/plain',16,'{\"kind\":\"agent_document_original\"}') returning id",[owner,caseId]))[0].id
 const admitted=await admit();const work=await rpc('nyay_document_claim')
 expect(work.document_id).toBe(admitted.document.id)
 expect(await rpc('nyay_document_submitting',{p_id:work.id,p_token:work.lease_token})).toBe(true)
 const before=Number((await sql('select estimated_spend_usd from nyay_usage_budgets where owner_id=$1',[owner]))[0].estimated_spend_usd)
 await sql("update nyay_document_jobs set lease_until=clock_timestamp()-interval '1 second' where id=$1",[work.id])
 expect(await rpc('nyay_document_claim')).toBeNull()
 expect(await rpc('nyay_document_claim')).toBeNull()
 expect((await sql('select status,error_code,actual_usd from nyay_document_jobs where id=$1',[work.id]))[0]).toEqual({status:'failed',error_code:'analysis_not_confirmed',actual_usd:null})
 expect(Number((await sql('select estimated_spend_usd from nyay_usage_budgets where owner_id=$1',[owner]))[0].estimated_spend_usd)).toBeCloseTo(before)
})

it('projects a literal user date only under the active prepare lease and version',async()=>{
 const admitted=await rpc('nyay_resume_admit',{p_owner:owner,p_chat:chat,p_request:'date-fixture',p_payload:{content:'My payment was on 1 December 2026',language:'en',attachment_ids:[]},p_reserve:runReserve(DEFAULT_RUNTIME),p_runtime:DEFAULT_RUNTIME})
 expect(admitted.error).toBeUndefined()
 const work=await rpc('nyay_resume_claim')
 const version=(await sql('select version from nyay_case_memory where case_id=$1',[caseId]))[0].version
 expect(await rpc('nyay_confirm_turn_context',{p_id:work.execution_id,p_token:other,p_version:version,p_date:'2026-12-01'})).toBeNull()
 const result=await rpc('nyay_confirm_turn_context',{p_id:work.execution_id,p_token:work.lease_token,p_version:version,p_date:'2026-12-01'})
 expect(result.incident_date).toBe('2026-12-01')
 expect(result.memory.facts.incident_date.status).toBe('user_allegation')
 expect(result.version).toBe(version+1)
 const located=await rpc('nyay_confirm_turn_context',{p_id:work.execution_id,p_token:work.lease_token,p_version:result.version,p_region:'Bihar'})
 expect(located.jurisdiction).toBe('Bihar')
 expect(located.memory.facts.incident_state.status).toBe('user_allegation')
 expect(located.version).toBe(version+2)
 expect(await rpc('nyay_confirm_turn_context',{p_id:work.execution_id,p_token:work.lease_token,p_version:located.version,p_region:'Delhi'})).toBeNull()
})

it('accepts today in India after local midnight while retaining the future-date guard',async()=>{
 const today=(await sql("select (clock_timestamp() at time zone 'Asia/Kolkata')::date::text today"))[0].today
 const c=(await sql('insert into nyay_cases(owner_id) values($1) returning id',[owner]))[0].id
 const v=(await sql('insert into nyay_conversations(owner_id,case_id) values($1,$2) returning id',[owner,c]))[0].id
 const admitted=await rpc('nyay_resume_admit',{p_owner:owner,p_chat:v,p_request:'india-clock',p_payload:{content:'The incident happened on '+today,language:'en',attachment_ids:[]},p_reserve:runReserve(DEFAULT_RUNTIME),p_runtime:DEFAULT_RUNTIME})
 const work=await rpc('nyay_resume_claim');expect(work.execution_id).toBe(admitted.execution_id)
 const result=await rpc('nyay_confirm_turn_context',{p_id:work.execution_id,p_token:work.lease_token,p_version:0,p_date:today})
 expect(result.incident_date).toBe(today)
 const tomorrow=(await sql("select ((clock_timestamp() at time zone 'Asia/Kolkata')::date+1)::text tomorrow"))[0].tomorrow
 expect(await rpc('nyay_confirm_turn_context',{p_id:work.execution_id,p_token:work.lease_token,p_version:result.version,p_date:tomorrow})).toBeNull()
})


it('reuses a draft ID, creates one case, and keeps existing chats and cases owner-scoped', async () => {
 const draft='33333333-3333-4333-8333-333333333333'
 const args={p_owner:owner,p_chat:draft,p_language:'hi',p_case:null}
 const [{count:before}]=await sql<{count:number}>('select count(*)::int count from nyay_cases where owner_id=$1',[owner])
 const first=await rpc('nyay_create_conversation_once',args)
 const retry=await rpc('nyay_create_conversation_once',args)
 expect(retry).toEqual(first)
 expect(first.id).toBe(draft)
 expect(first.case_id).not.toBe(caseId)
 expect(await sql('select count(*)::int count from nyay_cases where owner_id=$1',[owner])).toEqual([{count:before+1}])
 await expect(rpc('nyay_create_conversation_once',{...args,p_owner:other})).rejects.toThrow('Case not found')
 await expect(rpc('nyay_create_conversation_once',{...args,p_owner:other,p_chat:'44444444-4444-4444-8444-444444444444',p_case:caseId})).rejects.toThrow('Case not found')
 expect(await sql('select count(*)::int count from nyay_cases where owner_id=$1',[other])).toEqual([{count:0}])
 const grants=await sql<{client_access:boolean;anonymous_access:boolean;edge_access:boolean}>(
   'select has_function_privilege($1, $4, $5) client_access, has_function_privilege($2, $4, $5) anonymous_access, has_function_privilege($3, $4, $5) edge_access',
   ['authenticated','anon','service_role','public.nyay_create_conversation_once(uuid,uuid,text,uuid)','execute'],
 )
 expect(grants).toEqual([{client_access:false,anonymous_access:false,edge_access:true}])
})
