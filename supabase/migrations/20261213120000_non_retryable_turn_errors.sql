-- Permanent conditions (lost lease, case version conflict, fenced worker) were raised as
-- serialization_failure (40001), which the API gateway treats as retryable: the request hung for
-- over 20 s while the same call was retried, the 4 s client timeout fired first, and the engine
-- never saw the real error. They now use P0001 so the caller gets the message at once.
-- Generated from the live definitions with only the error code changed.
CREATE OR REPLACE FUNCTION public.nyay_append_turn_event(p_execution_id uuid, p_owner_id uuid, p_lease_token uuid, p_kind text, p_payload jsonb, p_block_id text DEFAULT NULL::text, p_block_revision integer DEFAULT 1, p_publication_status text DEFAULT 'published'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_exec public.nyay_turn_executions;
  v_next_seq integer;
  v_inserted public.nyay_turn_events;
begin
  select * into v_exec
  from public.nyay_turn_executions
  where id = p_execution_id and owner_id = p_owner_id
  for update;

  if not found then
    raise exception 'Turn execution not found' using errcode = 'P0002';
  end if;

  if v_exec.lease_token is distinct from p_lease_token or v_exec.status not in ('running', 'reviewed') then
    raise exception 'STALE_WORKER_FENCED: Turn lease token is no longer active' using errcode = 'P0001';
  end if;

  select coalesce(max(seq), 0) + 1 into v_next_seq
  from public.nyay_turn_events
  where execution_id = p_execution_id;

  insert into public.nyay_turn_events (
    execution_id, owner_id, seq, request_id, kind, block_id, block_revision, publication_status, payload
  ) values (
    p_execution_id, p_owner_id, v_next_seq, v_exec.request_id, p_kind,
    p_block_id, coalesce(p_block_revision, 1), coalesce(p_publication_status, 'published'), p_payload
  )
  returning * into v_inserted;

  return to_jsonb(v_inserted);
end $function$;

CREATE OR REPLACE FUNCTION public.nyay_commit_turn(p_execution_id uuid, p_owner_id uuid, p_lease_token uuid, p_expected_case_version integer, p_new_case_version integer, p_memory jsonb, p_summary text, p_staged_patches jsonb, p_case_proposals jsonb, p_assistant_content text, p_assistant_metadata jsonb, p_drafts jsonb DEFAULT '[]'::jsonb, p_result jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_exec public.nyay_turn_executions;
  v_conv public.nyay_conversations;
  v_mem public.nyay_case_memory;
  v_assistant_msg public.nyay_messages;
  v_draft jsonb;
  v_created_draft_ids jsonb := '[]'::jsonb;
  v_draft_id uuid;
  v_next_seq integer;
  v_final_result jsonb;
begin
  select * into v_exec
  from public.nyay_turn_executions
  where id = p_execution_id and owner_id = p_owner_id
  for update;

  if not found then
    raise exception 'Turn execution not found' using errcode = 'P0002';
  end if;

  if v_exec.lease_token is distinct from p_lease_token or v_exec.status not in ('running', 'reviewed') then
    raise exception 'STALE_WORKER_FENCED: Turn lease token is no longer active' using errcode = 'P0001';
  end if;

  select * into v_conv
  from public.nyay_conversations
  where id = v_exec.conversation_id and owner_id = p_owner_id
  for update;

  insert into public.nyay_case_memory (case_id, owner_id, version, memory, summary)
  values (v_conv.case_id, p_owner_id, 0, '{}'::jsonb, '')
  on conflict (case_id) do nothing;

  select * into v_mem
  from public.nyay_case_memory
  where case_id = v_conv.case_id and owner_id = p_owner_id
  for update;

  if v_mem.version <> p_expected_case_version then
    raise exception 'CASE_VERSION_CONFLICT: Expected case version %, found %',
      p_expected_case_version, v_mem.version
      using errcode = 'P0001';
  end if;

  if p_new_case_version < p_expected_case_version then
    raise exception 'Invalid target case version' using errcode = '22023';
  end if;

  update public.nyay_case_memory
  set version = p_new_case_version,
      memory = coalesce(p_memory, v_mem.memory),
      summary = coalesce(p_summary, v_mem.summary),
      staged_patches = coalesce(p_staged_patches, v_mem.staged_patches),
      case_proposals = coalesce(p_case_proposals, v_mem.case_proposals),
      updated_at = now()
  where case_id = v_conv.case_id and owner_id = p_owner_id;

  if p_new_case_version > p_expected_case_version then
    update public.nyay_drafts
    set status = 'stale',
        updated_at = now()
    where case_id = v_conv.case_id
      and owner_id = p_owner_id
      and case_version < p_new_case_version
      and status <> 'stale';
  end if;

  if jsonb_typeof(p_drafts) = 'array' then
    for v_draft in select * from jsonb_array_elements(p_drafts) loop
      insert into public.nyay_drafts (
        case_id, owner_id, title, content, version, case_version, status
      ) values (
        v_conv.case_id,
        p_owner_id,
        coalesce(nullif(trim(v_draft->>'title'), ''), 'Prepared Draft'),
        coalesce(v_draft->>'content', ''),
        1,
        p_new_case_version,
        coalesce(v_draft->>'status', 'preliminary')
      )
      returning id into v_draft_id;
      v_created_draft_ids := v_created_draft_ids || to_jsonb(v_draft_id::text);
    end loop;
  end if;

  insert into public.nyay_messages (
    conversation_id, owner_id, request_id, role, content, status, metadata
  ) values (
    v_exec.conversation_id,
    p_owner_id,
    v_exec.request_id,
    'assistant',
    p_assistant_content,
    'complete',
    coalesce(p_assistant_metadata, '{}'::jsonb)
  )
  on conflict (conversation_id, request_id, role) do update
    set content = excluded.content,
        status = excluded.status,
        metadata = excluded.metadata
  returning * into v_assistant_msg;

  update public.nyay_conversations
  set updated_at = now()
  where id = v_exec.conversation_id and owner_id = p_owner_id;

  update public.nyay_cases
  set updated_at = now()
  where id = v_conv.case_id and owner_id = p_owner_id;

  v_final_result := coalesce(p_result, '{}'::jsonb) || jsonb_build_object(
    'assistant_message', to_jsonb(v_assistant_msg),
    'case_version', p_new_case_version,
    'created_draft_ids', v_created_draft_ids
  );

  select coalesce(max(seq), 0) + 1 into v_next_seq
  from public.nyay_turn_events
  where execution_id = p_execution_id;

  insert into public.nyay_turn_events (
    execution_id, owner_id, seq, request_id, kind, publication_status, payload
  ) values (
    p_execution_id, p_owner_id, v_next_seq, v_exec.request_id, 'result', 'published', v_final_result
  );

  update public.nyay_turn_executions
  set status = 'completed',
      assistant_message_id = v_assistant_msg.id,
      case_version = p_new_case_version,
      reviewed_result = v_final_result,
      result = v_final_result,
      lease_token = null,
      updated_at = now()
  where id = p_execution_id and owner_id = p_owner_id;

  return v_final_result;
end $function$;

CREATE OR REPLACE FUNCTION public.nyay_resume_advance_core(p_id uuid, p_token uuid, p_stage text, p_state jsonb, p_delay integer, p_event jsonb DEFAULT NULL::jsonb, p_keep_lease boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  work public.nyay_turn_work;
  turn public.nyay_turn_executions;
  next_seq integer;
  case_row public.nyay_cases;
begin
  select * into work from public.nyay_turn_work where execution_id=p_id for update;
  if not found or work.lease_token is distinct from p_token or work.lease_until<=clock_timestamp() or p_token is null then return false; end if;
  select * into turn from public.nyay_turn_executions where id=p_id for update;
  if work.stage='cancel_provider' and p_stage not in ('cancel_provider','discard') then return false; end if;
  if p_stage='publish' then
    if work.stage<>'ready' or turn.status<>'running' then return false; end if;
    select c.* into case_row from public.nyay_cases c
    join public.nyay_conversations v on v.case_id=c.id and v.owner_id=c.owner_id
    where v.id=turn.conversation_id and v.owner_id=turn.owner_id for update of v, c;
    if nullif(case_row.jurisdiction,'India') is distinct from p_state->>'expected_region'
       or case_row.incident_date::text is distinct from p_state->>'expected_incident_date' then
      raise exception 'Case applicability changed during review' using errcode = 'P0001';
    end if;
    perform 1 from public.nyay_case_documents
    where case_id=case_row.id and owner_id=turn.owner_id
      and consent_status='consented'
      and id::text in (select jsonb_array_elements_text(p_state->'used_attachment_ids'))
    for update;
    if (select count(*) from public.nyay_case_documents
      where case_id=case_row.id and owner_id=turn.owner_id and consent_status='consented'
        and id::text in (select jsonb_array_elements_text(p_state->'used_attachment_ids')))
        <> jsonb_array_length(p_state->'used_attachment_ids') then
      raise exception 'Attachment consent changed during review' using errcode = 'P0001';
    end if;
    -- Only server-generated verified blocks enter the same transaction as the final result.
    for p_event in select jsonb_build_object('block',value) from jsonb_array_elements(p_state->'metadata'->'resolution_blocks') loop
      perform public.nyay_append_turn_event(p_id,turn.owner_id,p_token,'answer_block',p_event,p_event->'block'->>'block_id',1,'published');
    end loop;
    perform public.nyay_commit_turn(p_id,turn.owner_id,p_token,
      (p_state->>'expected_version')::integer,(p_state->'memory'->>'version')::integer,
      p_state->'memory',null,p_state->'staged',p_state->'proposals',p_state->>'content',
      p_state->'metadata',p_state->'drafts',p_state->'result');
    delete from public.nyay_turn_work where execution_id=p_id;
    return true;
  end if;
  if p_stage='failed' then
    update public.nyay_turn_executions set status='failed',lease_token=null,lease_expires_at=null,error_detail=p_event where id=p_id;
    delete from public.nyay_turn_work where execution_id=p_id;
  elsif p_stage='discard' then
    delete from public.nyay_turn_work where execution_id=p_id;
  else
    update public.nyay_turn_work set stage=p_stage, checkpoint=p_state, due_at=clock_timestamp()+make_interval(secs=>p_delay),
      attempts=case when stage=p_stage then attempts else 0 end,
      lease_token=case when p_keep_lease then lease_token end, lease_until=case when p_keep_lease then lease_until end
    where execution_id=p_id;
    if not p_keep_lease then update public.nyay_turn_executions set lease_token=null,lease_expires_at=null where id=p_id; end if;
  end if;
  if p_event is not null then
    select coalesce(max(seq),0)+1 into next_seq from public.nyay_turn_events where execution_id=p_id;
    insert into public.nyay_turn_events(execution_id,owner_id,request_id,seq,kind,payload)
    values(p_id,turn.owner_id,turn.request_id,next_seq,case when p_stage='failed' then 'error' when p_event->>'type'='safety' then 'safety' else 'progress' end,p_event);
  end if;
  return true;
end $function$;

CREATE OR REPLACE FUNCTION public.nyay_v3_publish(p_owner uuid, p_execution uuid, p_token uuid, p_expected_version integer, p_expected_region text, p_expected_date date, p_expected_documents jsonb, p_content text, p_metadata jsonb, p_drafts jsonb, p_result jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_case public.nyay_cases; v_result jsonb; v_conversation uuid; v_user_message jsonb;
begin
  perform 1 from public.nyay_turn_work where execution_id=p_execution and owner_id=p_owner
    and stage='v3_streaming' and lease_token=p_token and lease_until>clock_timestamp() for update;
  if not found then raise exception 'Direct-stream lease is no longer active' using errcode = 'P0001'; end if;

  select conversation_id into v_conversation from public.nyay_turn_executions
    where id=p_execution and owner_id=p_owner and status='running' and lease_token=p_token for update;
  if not found then raise exception 'Direct-stream execution is no longer active' using errcode = 'P0001'; end if;

  select c.* into v_case from public.nyay_cases c
  join public.nyay_conversations v on v.case_id=c.id and v.owner_id=c.owner_id
  where v.id=v_conversation and v.owner_id=p_owner for update of c,v;
  if not found or nullif(v_case.jurisdiction,'India') is distinct from p_expected_region
    or v_case.incident_date is distinct from p_expected_date then
    raise exception 'Case applicability changed during review' using errcode = 'P0001';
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
    raise exception 'Attachment consent or version changed during review' using errcode = 'P0001';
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
end $function$;
