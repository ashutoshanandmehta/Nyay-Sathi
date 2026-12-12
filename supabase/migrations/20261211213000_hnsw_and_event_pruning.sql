-- =============================================================================
-- Nyay Agent v3 — Additive Pgvector HNSW Index, Bento Event Kind Support,
-- Lease-Fenced Direct Stream Helpers & 7-Day Ephemeral Turn-Event Pruning
-- =============================================================================

-- 1. Sub-10ms HNSW cosine index on 5,087-row 384-dim legal_knowledge corpus (~12 MB).
-- HNSW_VECTOR_INDEX_START
create index if not exists idx_legal_knowledge_embedding_hnsw
  on public.legal_knowledge
  using hnsw (embedding vector_cosine_ops)
  with (m = 16, ef_construction = 64);
-- HNSW_VECTOR_INDEX_END

-- 2. Expand nyay_turn_events kind check constraint to allow coalesced 'bento_snapshot'
-- checkpoints and index created_at for fast TTL pruning.
do $$
declare
  v_con text;
begin
  for v_con in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'nyay_turn_events'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) like '%kind%'
  loop
    execute format('alter table public.nyay_turn_events drop constraint %I', v_con);
  end loop;

  alter table public.nyay_turn_events
    add constraint nyay_turn_events_kind_check
    check (kind in ('progress', 'safety', 'answer_block', 'bento_snapshot', 'result', 'error'));
end $$;

create index if not exists idx_nyay_turn_events_created_at
  on public.nyay_turn_events (created_at);

-- Contact review dates are updated only from independently verified source records.
-- This migration does not grant blanket freshness to existing emergency contacts.

-- 4. Update nyay_reply_timing so v3 'bento_snapshot' checkpoints count toward first_useful_ms.
create or replace function public.nyay_reply_timing(p_owner uuid, p_chat uuid, p_request text)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'first_useful_ms', round(extract(epoch from (min(e.created_at) filter (
      where e.kind in ('safety', 'answer_block', 'bento_snapshot', 'result')
         or (e.kind = 'progress' and (e.payload ? 'question_form' or e.payload ? 'approved_text'))
    ) - t.created_at)) * 1000),
    'durable_event_count', count(e.seq),
    'first_reviewed_ms', round(extract(epoch from (min(e.created_at) filter (
      where e.kind in ('answer_block', 'bento_snapshot', 'result')
        and coalesce(e.payload->>'provisional', 'false') <> 'true'
        and t.result #>> '{assistant_message,metadata,verification,independent_review_performed}' = 'true'
    ) - t.created_at)) * 1000),
    'completed_ms', round(extract(epoch from (min(e.created_at) filter (where e.kind = 'result') - t.created_at)) * 1000)
  )
  from public.nyay_turn_executions t
  left join public.nyay_turn_events e
    on e.execution_id = t.id
   and e.owner_id = t.owner_id
   and e.publication_status = 'published'
  where t.owner_id = p_owner
    and t.conversation_id = p_chat
    and t.request_id = p_request
  group by t.id
$$;

revoke all on function public.nyay_reply_timing(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.nyay_reply_timing(uuid, uuid, text) to service_role;

-- 5. Lease-fenced v3 direct-streaming helpers (claim specific execution, write coalesced
-- monotonic-seq checkpoints, and finalize/settle single-invocation runs).
create or replace function public.nyay_v3_claim_turn(
  p_owner uuid,
  p_execution uuid,
  p_lease_seconds integer default 120
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_turn public.nyay_turn_executions;
  v_conv public.nyay_conversations;
  v_work public.nyay_turn_work;
  v_token uuid := gen_random_uuid();
  v_until timestamptz := clock_timestamp() + make_interval(secs => greatest(coalesce(p_lease_seconds, 120), 30));
begin
  select * into v_work from public.nyay_turn_work
    where execution_id = p_execution and owner_id = p_owner for update;
  select * into v_turn
  from public.nyay_turn_executions
  where id = p_execution and owner_id = p_owner
  for update;

  if not found then
    return jsonb_build_object('action','terminal','execution_id',p_execution,'status','failed');
  end if;

  select * into v_conv
  from public.nyay_conversations
  where id = v_turn.conversation_id and owner_id = p_owner;

  if v_turn.status = 'completed' then
    return jsonb_build_object(
      'action', 'replay_completed',
      'execution_id', v_turn.id,
      'case_id', v_conv.case_id,
      'status', v_turn.status,
      'result', v_turn.result
    );
  end if;

  if v_turn.status in ('failed', 'interrupted') then
    return jsonb_build_object(
      'action', 'terminal',
      'execution_id', v_turn.id,
      'status', v_turn.status,
      'error_detail', v_turn.error_detail
    );
  end if;

  if v_turn.status <> 'queued' or v_work.stage is distinct from 'prepare' then
    return jsonb_build_object(
      'action', 'in_progress',
      'execution_id', v_turn.id,
      'case_id', v_conv.case_id,
      'status', v_turn.status
    );
  end if;

  update public.nyay_turn_work
  set stage = 'v3_streaming',
      lease_token = v_token,
      lease_until = v_until,
      due_at = v_until,
      generation = generation + 1,
      attempts = attempts + 1
  where execution_id = v_turn.id and owner_id = p_owner;

  update public.nyay_turn_executions
  set status = 'running',
      lease_token = v_token,
      lease_expires_at = v_until,
      generation = generation + 1,
      updated_at = clock_timestamp()
  where id = v_turn.id and owner_id = p_owner
  returning * into v_turn;

  return jsonb_build_object(
    'action', 'execute',
    'execution_id', v_turn.id,
    'case_id', v_conv.case_id,
    'conversation_id', v_turn.conversation_id,
    'user_message_id', v_turn.user_message_id,
    'lease_token', v_token,
    'generation', v_turn.generation,
    'runtime', (select runtime from public.nyay_runtime_runs where execution_id=p_execution and owner_id=p_owner)
  );
end $$;

create or replace function public.nyay_v3_append_event(
  p_execution_id uuid,
  p_owner_id uuid,
  p_lease_token uuid,
  p_seq integer,
  p_kind text,
  p_payload jsonb
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_exec public.nyay_turn_executions;
  v_next_seq integer;
begin
  select * into v_exec
  from public.nyay_turn_executions
  where id = p_execution_id and owner_id = p_owner_id
  for update;

  if not found or p_lease_token is null or v_exec.lease_token is distinct from p_lease_token
     or v_exec.status <> 'running' or v_exec.lease_expires_at <= clock_timestamp() then
    return null;
  end if;

  select greatest(coalesce(p_seq, 0), coalesce(max(seq), 0) + 1)
  into v_next_seq
  from public.nyay_turn_events
  where execution_id = p_execution_id;

  insert into public.nyay_turn_events (
    execution_id, owner_id, seq, request_id, kind, publication_status, payload
  ) values (
    p_execution_id, p_owner_id, v_next_seq, v_exec.request_id, p_kind, 'published', coalesce(p_payload, '{}'::jsonb)
  );

  return v_next_seq;
end $$;

-- Reserve one durable intent per attempted model submission before issuing a
-- provider request. Cancellation and interrupted network requests keep the
-- existing conservative per-call reserve until provider usage is known.
create function public.nyay_v3_begin_call(
  p_owner uuid, p_execution uuid, p_token uuid, p_stage text
)
returns uuid language plpgsql security invoker set search_path='' as $$
declare v_intent uuid := gen_random_uuid();
begin
  perform 1 from public.nyay_turn_work where execution_id=p_execution and owner_id=p_owner
    and stage='v3_streaming' and lease_token=p_token and lease_until>clock_timestamp() for update;
  if not found then return null; end if;
  perform 1 from public.nyay_runtime_runs where execution_id=p_execution and owner_id=p_owner and not terminal;
  if not found or (select count(*) from public.nyay_runtime_calls where execution_id=p_execution)>=6 then
    return null;
  end if;
  insert into public.nyay_runtime_calls(intent,execution_id,stage) values(v_intent,p_execution,p_stage);
  return v_intent;
end $$;

create function public.nyay_v3_publish(
  p_owner uuid, p_execution uuid, p_token uuid, p_expected_version integer,
  p_expected_region text, p_expected_date date, p_expected_documents jsonb,
  p_content text, p_metadata jsonb, p_drafts jsonb, p_result jsonb
)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_case public.nyay_cases; v_result jsonb; v_conversation uuid; v_user_message jsonb;
begin
  perform 1 from public.nyay_turn_work where execution_id=p_execution and owner_id=p_owner
    and stage='v3_streaming' and lease_token=p_token and lease_until>clock_timestamp() for update;
  if not found then raise exception 'Direct-stream lease is no longer active' using errcode='40001'; end if;

  select conversation_id into v_conversation from public.nyay_turn_executions
    where id=p_execution and owner_id=p_owner and status='running' and lease_token=p_token for update;
  if not found then raise exception 'Direct-stream execution is no longer active' using errcode='40001'; end if;

  select c.* into v_case from public.nyay_cases c
  join public.nyay_conversations v on v.case_id=c.id and v.owner_id=c.owner_id
  where v.id=v_conversation and v.owner_id=p_owner for update of c,v;
  if not found or nullif(v_case.jurisdiction,'India') is distinct from p_expected_region
    or v_case.incident_date is distinct from p_expected_date then
    raise exception 'Case applicability changed during review' using errcode='40001';
  end if;

  perform 1 from public.nyay_case_documents d
    join jsonb_to_recordset(p_expected_documents) as expected(id uuid,version integer)
      on d.id=expected.id and d.version=expected.version
    where d.case_id=v_case.id and d.owner_id=p_owner and d.consent_status='consented' for update of d;
  if (select count(*) from public.nyay_case_documents d
      where d.case_id=v_case.id and d.owner_id=p_owner and d.consent_status='consented'
        and exists (select 1 from jsonb_to_recordset(p_expected_documents) as expected(id uuid,version integer)
          where expected.id=d.id and expected.version=d.version))
      <> jsonb_array_length(p_expected_documents) then
    raise exception 'Attachment consent or version changed during review' using errcode='40001';
  end if;

  select to_jsonb(m) into v_user_message
  from public.nyay_messages m where m.conversation_id=v_conversation and m.owner_id=p_owner and m.role='user'
    and m.id=(select user_message_id from public.nyay_turn_executions where id=p_execution and owner_id=p_owner);
  v_result := public.nyay_commit_turn(p_execution,p_owner,p_token,p_expected_version,p_expected_version,
    null,null,null,null,p_content,p_metadata,p_drafts,
    coalesce(p_result,'{}'::jsonb) || case when v_user_message is null then '{}'::jsonb
      else jsonb_build_object('user_message',v_user_message) end);
  delete from public.nyay_turn_work where execution_id=p_execution and owner_id=p_owner;
  perform public.nyay_settle_run(p_execution,true);
  return v_result;
end $$;

create function public.nyay_v3_fail_turn(
  p_owner uuid, p_execution uuid, p_token uuid, p_error jsonb, p_error_seq integer
)
returns boolean language plpgsql security invoker set search_path='' as $$
declare v_exec public.nyay_turn_executions; v_next_seq integer;
begin
  perform 1 from public.nyay_turn_work where execution_id=p_execution and owner_id=p_owner
    and stage='v3_streaming' and lease_token=p_token and lease_until>clock_timestamp() for update;
  if not found then return false; end if;

  update public.nyay_turn_executions set status='failed',lease_token=null,
    lease_expires_at=null,error_detail=p_error,updated_at=clock_timestamp()
    where id=p_execution and owner_id=p_owner and status='running' and lease_token=p_token
    returning * into v_exec;
  if not found then return false; end if;

  delete from public.nyay_turn_work where execution_id=p_execution and owner_id=p_owner;
  select greatest(coalesce(p_error_seq,0),coalesce(max(seq),0)+1)
    into v_next_seq from public.nyay_turn_events where execution_id=p_execution;
  insert into public.nyay_turn_events(execution_id,owner_id,request_id,seq,kind,publication_status,payload)
    values(p_execution,p_owner,v_exec.request_id,v_next_seq,'error','published',p_error);
  perform public.nyay_settle_run(p_execution,true);
  return true;
end $$;

-- Apply source-derived memory and any explicit user-stated applicability facts
-- in a single owner-scoped, version-fenced transaction after publishing.
create function public.nyay_v3_save_case_memory(
  p_owner uuid,p_case uuid,p_version integer,p_memory jsonb,p_summary text,
  p_date date,p_region text
)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from public.nyay_cases where id=p_case and owner_id=p_owner for update;
  if not found then return false; end if;
  update public.nyay_case_memory set version=p_version+1,memory=p_memory,summary=p_summary,updated_at=now()
    where case_id=p_case and owner_id=p_owner and version=p_version;
  if not found then return false; end if;
  update public.nyay_cases set incident_date=coalesce(incident_date,p_date),
    jurisdiction=coalesce(nullif(jurisdiction,'India'),p_region,jurisdiction),updated_at=now()
    where id=p_case and owner_id=p_owner;
  return true;
end $$;

revoke all on function
  public.nyay_v3_claim_turn(uuid,uuid,integer),
  public.nyay_v3_append_event(uuid,uuid,uuid,integer,text,jsonb),
  public.nyay_v3_begin_call(uuid,uuid,uuid,text),
  public.nyay_v3_publish(uuid,uuid,uuid,integer,text,date,jsonb,text,jsonb,jsonb,jsonb),
  public.nyay_v3_fail_turn(uuid,uuid,uuid,jsonb,integer),
  public.nyay_v3_save_case_memory(uuid,uuid,integer,jsonb,text,date,text)
from public, anon, authenticated;

grant execute on function
  public.nyay_v3_claim_turn(uuid,uuid,integer),
  public.nyay_v3_append_event(uuid,uuid,uuid,integer,text,jsonb),
  public.nyay_v3_begin_call(uuid,uuid,uuid,text),
  public.nyay_v3_publish(uuid,uuid,uuid,integer,text,date,jsonb,text,jsonb,jsonb,jsonb),
  public.nyay_v3_fail_turn(uuid,uuid,uuid,jsonb,integer),
  public.nyay_v3_save_case_memory(uuid,uuid,integer,jsonb,text,date,text)
to service_role;

-- 6. Automatic 7-day ephemeral nyay_turn_events pruning for terminal turns
-- (permanent BentoReply, citations & dynamic form remain on nyay_messages.metadata).
create or replace function public.nyay_prune_old_turn_events(p_retention interval default '7 days')
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_deleted integer := 0;
begin
  if p_retention is null or p_retention < interval '1 hour' then
    raise exception 'Retention interval must be at least 1 hour' using errcode = '22023';
  end if;

  delete from public.nyay_turn_events e
  using public.nyay_turn_executions t, public.nyay_runtime_runs r
  where e.execution_id = t.id and r.execution_id=t.id
    and e.owner_id = t.owner_id and r.owner_id=t.owner_id
    and r.pricing_version='2026-12-12-standard-web-v3'
    and t.status in ('completed', 'failed', 'interrupted')
    and e.created_at < clock_timestamp() - p_retention;

  get diagnostics v_deleted = row_count;
  return v_deleted;
end $$;

revoke all on function public.nyay_prune_old_turn_events(interval) from public, anon, authenticated;
grant execute on function public.nyay_prune_old_turn_events(interval) to service_role;

-- HOSTED SCHEDULER: production migrations already install pg_cron for resumable recovery.
select cron.schedule('nyay-v3-prune-turn-events','17 3 * * *','select public.nyay_prune_old_turn_events()');
