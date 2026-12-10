-- Incremental repair for the existing hosted schema. Existing data is preserved.
create schema if not exists nyay_internal;
revoke all on schema nyay_internal from public,anon,authenticated;
grant usage on schema nyay_internal to service_role;

alter table public.nyay_case_documents add column if not exists version integer not null default 1;
alter table public.nyay_case_documents add column if not exists analysis jsonb;
alter table public.nyay_case_documents add column if not exists analysis_status text not null default 'not_started';
alter table public.nyay_case_documents add column if not exists analysis_error text;
alter table public.nyay_case_documents add column if not exists processing_expires_at timestamptz;

create table if not exists public.nyay_document_jobs (
  id uuid primary key default gen_random_uuid(),document_id uuid not null,owner_id uuid not null,case_id uuid not null,
  version integer not null,status text not null default 'queued' check(status in ('queued','processing','submitting','ready','partial','needs_review','failed','cancelled')),
  preparation jsonb not null,runtime jsonb not null,reserved_usd numeric(18,9) not null check(reserved_usd>0),actual_usd numeric(18,9),
  budget_date date not null default current_date,lease_token uuid,lease_until timestamptz,response_id text,error_code text,
  created_at timestamptz not null default clock_timestamp(),finished_at timestamptz,
  unique(document_id,version),foreign key(document_id,owner_id) references public.nyay_case_documents(id,owner_id) on delete cascade
);
create index if not exists nyay_document_jobs_due on public.nyay_document_jobs(status,lease_until,created_at) where status in ('queued','processing','submitting');
alter table public.nyay_document_jobs enable row level security;
revoke all on public.nyay_document_jobs from public,anon,authenticated;
grant select,insert,update,delete on public.nyay_document_jobs to service_role;

create table if not exists nyay_internal.worker_settings (
  singleton boolean primary key default true check(singleton),url text not null,secret text not null,last_wake timestamptz
);
revoke all on nyay_internal.worker_settings from public,anon,authenticated;
insert into nyay_internal.worker_settings(singleton,url,secret)
values(true,'https://daojcrxjjkqoirqbvhjn.supabase.co',encode(sha256(convert_to(gen_random_uuid()::text||gen_random_uuid()::text,'UTF8')),'hex'))
on conflict(singleton) do nothing;

create or replace function public.nyay_worker_authorized(p_token text) returns boolean
language sql security definer set search_path='' as $$
  select length(p_token)=64 and exists(select 1 from nyay_internal.worker_settings where secret=p_token)
$$;

create or replace function public.nyay_confirm_turn_context(p_id uuid,p_token uuid,p_version integer,p_date date default null,p_region text default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare w public.nyay_turn_work;t public.nyay_turn_executions;c public.nyay_cases;m public.nyay_case_memory;fact jsonb;changed boolean:=false;
begin
 select * into w from public.nyay_turn_work where execution_id=p_id for update;
 if not found or p_token is null or w.stage<>'prepare' or w.lease_token is distinct from p_token or w.lease_until is null or w.lease_until<=clock_timestamp() then return null;end if;
 select * into t from public.nyay_turn_executions where id=p_id and owner_id=w.owner_id;
 select cc.* into c from public.nyay_cases cc join public.nyay_conversations cv on cv.case_id=cc.id where cv.id=t.conversation_id and cc.owner_id=w.owner_id for update of cc;
 if not found or p_date<'1900-01-01' or p_date>(clock_timestamp() at time zone 'Asia/Kolkata')::date or (p_date is not null and c.incident_date is not null and c.incident_date<>p_date) or length(p_region)>80 or (p_region is not null and nullif(c.jurisdiction,'India') is not null and c.jurisdiction<>p_region) then return null;end if;
 insert into public.nyay_case_memory(case_id,owner_id,memory,version) values(c.id,w.owner_id,'{}',0) on conflict(case_id) do nothing;
 select * into m from public.nyay_case_memory where case_id=c.id and owner_id=w.owner_id for update;
 if m.version<>p_version then return null;end if;
 if c.incident_date is null and p_date is not null then
   fact=jsonb_build_object('key','incident_date','value',p_date::text,'status','user_allegation','provenance',jsonb_build_array(jsonb_build_object('source_type','message','source_id',t.user_message_id)),'updated_at',clock_timestamp());
   m.memory=jsonb_set(m.memory,'{facts}',coalesce(m.memory->'facts','{}')||jsonb_build_object('incident_date',fact),true);
   update public.nyay_cases set incident_date=p_date,updated_at=clock_timestamp() where id=c.id;
   c.incident_date=p_date;changed=true;
 end if;
 if p_region is not null and nullif(c.jurisdiction,'India') is null then
   fact=jsonb_build_object('key','incident_state','value',p_region,'status','user_allegation','provenance',jsonb_build_array(jsonb_build_object('source_type','message','source_id',t.user_message_id)),'updated_at',clock_timestamp());
   m.memory=jsonb_set(m.memory,'{facts}',coalesce(m.memory->'facts','{}')||jsonb_build_object('incident_state',fact),true);
   update public.nyay_cases set jurisdiction=p_region,updated_at=clock_timestamp() where id=c.id;
   c.jurisdiction=p_region;changed=true;
 end if;
 if changed then
  m.version=m.version+1;m.memory=jsonb_set(m.memory,'{version}',to_jsonb(m.version));
  update public.nyay_case_memory set memory=m.memory,version=m.version where case_id=c.id;
 end if;
 return jsonb_build_object('incident_date',c.incident_date,'jurisdiction',c.jurisdiction,'memory',m.memory,'version',m.version);
end $$;

create or replace function nyay_internal.reserve_document_budget(p_owner uuid,p_reserve numeric) returns boolean
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if p_reserve is null or p_reserve<=0 or p_reserve>1 then return false;end if;
 perform pg_advisory_xact_lock(81923514);
 if (select coalesce(sum(estimated_spend_usd),0) from public.nyay_usage_budgets where window_date=current_date)+p_reserve>5 then return false;end if;
 insert into public.nyay_usage_budgets(owner_id,window_date,requests_count,estimated_spend_usd)
 values(p_owner,current_date,1,p_reserve)
 on conflict(owner_id,window_date) do update set requests_count=nyay_usage_budgets.requests_count+1,estimated_spend_usd=nyay_usage_budgets.estimated_spend_usd+p_reserve
 where nyay_usage_budgets.requests_count<nyay_usage_budgets.max_daily_requests and nyay_usage_budgets.estimated_spend_usd+p_reserve<=nyay_usage_budgets.max_daily_spend_usd
 returning requests_count into n;
 return n is not null;
end $$;

create or replace function public.nyay_document_admit(p_owner uuid,p_chat uuid,p_file uuid,p_sha256 text,p_preparation jsonb,p_runtime jsonb,p_reserve numeric,p_text text,p_pages jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.nyay_conversations;f public.nyay_private_files;d public.nyay_case_documents;
begin
 select * into c from public.nyay_conversations where id=p_chat and owner_id=p_owner for update;
 if not found then return '{"error":"not_found"}';end if;
 select * into f from public.nyay_private_files where id=p_file and owner_id=p_owner and case_id=c.case_id and bucket_id='nyay-case-evidence' and purpose='case_evidence';
 if not found or f.metadata->>'kind'<>'agent_document_original' or f.created_at<clock_timestamp()-interval '24 hours' then return '{"error":"original_unavailable"}';end if;
 select * into d from public.nyay_case_documents where owner_id=p_owner and case_id=c.case_id
   and (metadata->>'original_file_id'=p_file::text or (sha256=p_sha256 and analysis_status in ('ready','partial','needs_review'))) order by created_at desc limit 1;
 if found then return jsonb_build_object('document',to_jsonb(d));end if;
 if length(p_text)>200000 or jsonb_array_length(p_preparation->'pages')>50 then return '{"error":"document_limit"}';end if;
 if not nyay_internal.reserve_document_budget(p_owner,p_reserve) then return '{"error":"budget"}';end if;
 insert into public.nyay_case_documents(case_id,conversation_id,owner_id,filename,mime_type,byte_length,sha256,extracted_text,extraction_status,consent_status,storage_bucket,storage_path,storage_uploaded_at,processing_expires_at,analysis_status,metadata)
 values(c.case_id,c.id,p_owner,f.filename,f.mime_type,f.byte_length,p_sha256,p_text,case when length(p_text)>0 then 'partial' else 'ocr_required' end,'consented',f.bucket_id,f.storage_path,clock_timestamp(),f.created_at+interval '24 hours','queued',jsonb_build_object('original_file_id',f.id,'pages',p_pages,'page_count',p_preparation->'page_count','preparation_limitations',p_preparation->'limitations','extraction_origin','client_extracted_untrusted','retention','Original and rendered pages expire after 24 hours; case text and provenance remain until case deletion.')) returning * into d;
 insert into public.nyay_document_jobs(document_id,owner_id,case_id,version,preparation,runtime,reserved_usd) values(d.id,p_owner,c.case_id,1,p_preparation,p_runtime,p_reserve);
 return jsonb_build_object('document',to_jsonb(d));
end $$;

create or replace function public.nyay_document_reanalyze(p_owner uuid,p_case uuid,p_document uuid,p_expected_version integer,p_preparation jsonb,p_runtime jsonb,p_reserve numeric,p_corrected boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare d public.nyay_case_documents;
begin
 select * into d from public.nyay_case_documents where id=p_document and case_id=p_case and owner_id=p_owner for update;
 if not found then return '{"error":"not_found"}';end if;
 if d.version<>p_expected_version or d.consent_status<>'consented' or exists(select 1 from public.nyay_document_jobs where document_id=d.id and status in ('queued','processing','submitting')) then return '{"error":"document_busy_or_changed"}';end if;
 if length(p_preparation->'pages'->0->>'text')>180000 then return '{"error":"document_limit"}';end if;
 if not nyay_internal.reserve_document_budget(p_owner,p_reserve) then return '{"error":"budget"}';end if;
 update public.nyay_case_documents set version=version+1,analysis=null,analysis_status='queued',analysis_error=null,
  correction_history=case when p_corrected then correction_history||jsonb_build_array(jsonb_build_object('version',d.version,'previous_text',d.extracted_text,'corrected_at',clock_timestamp())) else correction_history end,
  extracted_text=case when p_corrected then p_preparation->'pages'->0->>'text' else extracted_text end,
  extraction_status=case when p_corrected then 'user_corrected' else extraction_status end,updated_at=clock_timestamp()
 where id=d.id returning * into d;
 insert into public.nyay_document_jobs(document_id,owner_id,case_id,version,preparation,runtime,reserved_usd) values(d.id,p_owner,p_case,d.version,p_preparation,p_runtime,p_reserve);
 return jsonb_build_object('document',to_jsonb(d));
end $$;

create or replace function public.nyay_document_claim() returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.nyay_document_jobs;d public.nyay_case_documents;
begin
 for j in select * from public.nyay_document_jobs where status in ('processing','submitting') and lease_until<clock_timestamp() for update skip locked loop
   update public.nyay_document_jobs set status='failed',error_code='analysis_not_confirmed',finished_at=clock_timestamp(),actual_usd=case when j.status='processing' then 0 else null end where id=j.id;
   if j.status='processing' then update public.nyay_usage_budgets set estimated_spend_usd=greatest(0,estimated_spend_usd-j.reserved_usd) where owner_id=j.owner_id and window_date=j.budget_date;end if;
   update public.nyay_case_documents set analysis_status='failed',analysis_error='analysis_not_confirmed' where id=j.document_id and version=j.version;
 end loop;
 select jj.* into j from public.nyay_document_jobs jj join public.nyay_case_documents dd on dd.id=jj.document_id and dd.owner_id=jj.owner_id
 where jj.status='queued' and dd.consent_status='consented' and dd.version=jj.version order by jj.created_at limit 1 for update of jj skip locked;
 if not found then return null;end if;
 update public.nyay_document_jobs set status='processing',lease_token=gen_random_uuid(),lease_until=clock_timestamp()+interval '45 seconds' where id=j.id returning * into j;
 select * into d from public.nyay_case_documents where id=j.document_id;
 update public.nyay_case_documents set analysis_status='processing' where id=d.id and version=j.version;
 return to_jsonb(j)||jsonb_build_object('filename',d.filename,'source_sha256',d.sha256);
end $$;

create or replace function public.nyay_document_submitting(p_id uuid,p_token uuid) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 update public.nyay_document_jobs j set status='submitting' where j.id=p_id and j.lease_token=p_token and j.lease_until>clock_timestamp() and j.status='processing'
 and exists(select 1 from public.nyay_case_documents d where d.id=j.document_id and d.owner_id=j.owner_id and d.version=j.version and d.consent_status='consented');
 return found;
end $$;

create or replace function public.nyay_document_finish(p_id uuid,p_token uuid,p_status text,p_text text,p_analysis jsonb,p_pages jsonb,p_actual numeric,p_response text,p_error text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare j public.nyay_document_jobs;d public.nyay_case_documents;cost numeric;evidence jsonb;m public.nyay_case_memory;field jsonb;existing text;conflicts jsonb;
begin
 select * into j from public.nyay_document_jobs where id=p_id for update;
 if not found or j.lease_token is distinct from p_token or j.lease_until<=clock_timestamp() or j.status not in ('processing','submitting') then return false;end if;
 if p_status not in ('ready','partial','needs_review','failed') or p_actual<0 then raise exception 'Invalid document result';end if;
 cost=coalesce(p_actual,j.reserved_usd);
 select * into d from public.nyay_case_documents where id=j.document_id and owner_id=j.owner_id for update;
 if d.version<>j.version or d.consent_status<>'consented' then p_status='failed';p_error='document_changed';end if;
 if p_status<>'failed' then
  if p_analysis is null or p_text is null or length(p_text)>240000 then raise exception 'Missing document result';end if;
  update public.nyay_case_documents set extracted_text=p_text,analysis=p_analysis,analysis_status=p_status,analysis_error=null,extraction_status=case when p_status='ready' then 'extracted' else 'partial' end,
   metadata=metadata||jsonb_build_object('pages',p_pages,'analysis_version',j.version,'extraction_origin','untrusted_private_document'),updated_at=clock_timestamp() where id=d.id;
  insert into public.nyay_case_memory(case_id,owner_id,memory,version) values(j.case_id,j.owner_id,'{}',0) on conflict(case_id) do nothing;
  select * into m from public.nyay_case_memory where case_id=j.case_id and owner_id=j.owner_id for update;
  evidence=jsonb_build_object('document_id',d.id,'document_name',d.filename,'status','private_document_unassessed','analysis_status',p_status,'summary',p_analysis->>'summary','document_type',p_analysis->>'document_type','extracted_fields',p_analysis->'extracted_fields','may_support',p_analysis->'may_support','version',j.version);
  m.memory=jsonb_set(m.memory,'{evidence}',coalesce((select jsonb_agg(value) from jsonb_array_elements(coalesce(m.memory->'evidence','[]')) where value->>'document_id'<>d.id::text),'[]')||jsonb_build_array(evidence),true);
  -- Exact-key differences are review prompts, never replacements for user facts.
  -- More subtle semantic conflicts remain for the reviewed conversational turn.
  conflicts=coalesce((select jsonb_agg(value) from jsonb_array_elements(coalesce(m.memory->'contradictions','[]')) where coalesce(value->>'document_id','')<>d.id::text),'[]');
  for field in select value from jsonb_array_elements(coalesce(p_analysis->'extracted_fields','[]')) loop
   existing=m.memory->'facts'->(field->>'key')->>'value';
   if field->>'confidence'='high' and existing is not null and lower(trim(existing))<>lower(trim(field->>'value')) then
    conflicts=conflicts||jsonb_build_array(jsonb_build_object('description','Document '||d.filename||' states '||(field->>'label')||' as '||(field->>'value')||'; saved case details say '||existing||'. Please review both sources.','resolved',false,'document_id',d.id,'document_version',j.version,'field_key',field->>'key'));
   end if;
  end loop;
  m.memory=jsonb_set(m.memory,'{contradictions}',conflicts,true);
  m.memory=jsonb_set(m.memory,'{stale_draft_ids}',coalesce((select jsonb_agg(id::text) from public.nyay_drafts where case_id=j.case_id and owner_id=j.owner_id),'[]'),true);
  m.version=m.version+1;m.memory=jsonb_set(m.memory,'{version}',to_jsonb(m.version));
  update public.nyay_case_memory set memory=m.memory,version=m.version where case_id=j.case_id;
 else
  update public.nyay_case_documents set analysis_status='failed',analysis_error=p_error where id=d.id and version=j.version;
 end if;
 update public.nyay_document_jobs set status=p_status,actual_usd=p_actual,response_id=p_response,error_code=p_error,finished_at=clock_timestamp() where id=j.id;
 update public.nyay_usage_budgets set estimated_spend_usd=greatest(0,estimated_spend_usd-j.reserved_usd+cost) where owner_id=j.owner_id and window_date=j.budget_date;
 return true;
end $$;

create or replace function public.nyay_document_consent(p_owner uuid,p_case uuid,p_document uuid,p_consent boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.nyay_document_jobs;
begin
 perform 1 from public.nyay_case_documents where id=p_document and owner_id=p_owner and case_id=p_case for update;
 if not found then raise exception 'Document not found';end if;
 update public.nyay_case_documents set consent_status=case when p_consent then 'consented' else 'withheld' end,updated_at=clock_timestamp() where id=p_document;
 if not p_consent then
  for j in select * from public.nyay_document_jobs where document_id=p_document and status='queued' for update loop
   update public.nyay_document_jobs set status='cancelled',actual_usd=0,finished_at=clock_timestamp() where id=j.id;
   update public.nyay_usage_budgets set estimated_spend_usd=greatest(0,estimated_spend_usd-j.reserved_usd) where owner_id=p_owner and window_date=j.budget_date;
  end loop;
 end if;
 return jsonb_build_object('attachment_id',p_document,'consent_status',case when p_consent then 'consented' else 'withheld' end);
end $$;

-- Only the service adapter may call privileged worker/budget/context routines.
create or replace function public.nyay_resume_next_delay() returns integer language sql stable security invoker set search_path='' as $$
 select case when min(due_at) is null then null else greatest(0,ceil(extract(epoch from (min(due_at)-clock_timestamp()))*1000))::integer end
 from public.nyay_turn_work where lease_until is null or lease_until<=clock_timestamp()
$$;
do $$declare r record;begin
 for r in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where (n.nspname='public' and p.proname in ('nyay_worker_authorized','nyay_resume_next_delay','nyay_confirm_turn_context','nyay_document_admit','nyay_document_reanalyze','nyay_document_claim','nyay_document_submitting','nyay_document_finish','nyay_document_consent')) or (n.nspname='nyay_internal' and p.proname='reserve_document_budget') loop
  execute format('revoke all on function %s from public,anon,authenticated',r.signature);
  execute format('grant execute on function %s to service_role',r.signature);
 end loop;
end $$;

-- HOSTED SCHEDULER: omitted only in local PGlite (extensions are unavailable).
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

create or replace function public.nyay_request_recovery() returns void language plpgsql security definer set search_path='' as $$
declare settings nyay_internal.worker_settings;
begin
 if not pg_try_advisory_xact_lock(81923515) then return;end if;
 select * into settings from nyay_internal.worker_settings where singleton for update;
 if settings.last_wake>clock_timestamp()-interval '2 seconds' then return;end if;
 if exists(select 1 from public.nyay_turn_work where due_at<=clock_timestamp()+interval '5 seconds' and (lease_until is null or lease_until<=clock_timestamp())) then
  perform net.http_post(url:=settings.url||'/functions/v1/nyay-api/internal/resumable/sweep',headers:=jsonb_build_object('Authorization','Bearer '||settings.secret,'Content-Type','application/json'),body:='{}'::jsonb,timeout_milliseconds:=10000);
 end if;
 if exists(select 1 from public.nyay_document_jobs where status='queued' or (status in ('processing','submitting') and lease_until<=clock_timestamp())) or exists(select 1 from public.nyay_private_files where metadata->>'kind' in ('agent_document_original','agent_document_page') and created_at<clock_timestamp()-interval '24 hours') then
  perform net.http_post(url:=settings.url||'/functions/v1/nyay-api/internal/documents/sweep',headers:=jsonb_build_object('Authorization','Bearer '||settings.secret,'Content-Type','application/json'),body:='{}'::jsonb,timeout_milliseconds:=10000);
 end if;
 update nyay_internal.worker_settings set last_wake=clock_timestamp() where singleton;
end $$;
revoke all on function public.nyay_request_recovery() from public,anon,authenticated;
grant execute on function public.nyay_request_recovery() to service_role;
select cron.schedule('nyay-runtime-recovery','* * * * *','select public.nyay_request_recovery()');
