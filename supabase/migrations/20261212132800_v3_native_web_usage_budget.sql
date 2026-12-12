-- Meter native web search separately from model-token usage on opted-in v3 turns.
-- Pricing: https://developers.openai.com/api/docs/pricing#tools
-- Built-in action types: https://developers.openai.com/api/docs/guides/tools-web-search
alter table public.nyay_runtime_runs
  add column web_search_limit integer not null default 0 check(web_search_limit between 0 and 6),
  add column web_search_fee_usd numeric(18,9) not null default 0 check(web_search_fee_usd>=0),
  add column web_search_input_reserve_usd numeric(18,9) not null default 0 check(web_search_input_reserve_usd>=0);
alter table public.nyay_runtime_calls
  add column web_search_limit integer not null default 0 check(web_search_limit between 0 and 2),
  add column web_searches_observed integer not null default 0 check(web_searches_observed>=0),
  add column web_search_receipt_complete boolean not null default false;

-- The existing SQL implementation still locks and enforces project and owner
-- budgets. Only trusted code opting into direct v3 pays the extra reservation.
create or replace function public.nyay_resume_admit(p_owner uuid,p_chat uuid,p_request text,p_payload jsonb,p_reserve numeric,p_runtime jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb; per_call numeric; in_rate numeric; out_rate numeric; config jsonb;
  v3_limit integer := case when p_runtime->'v3NativeWebBudget'='true'::jsonb then 6 else 0 end;
  v3_rate numeric := 0.01; v3_input_reserve numeric;
begin
  if coalesce(p_runtime->>'model','') not in ('gpt-6.2-sol','gpt-6.2-astra')
    or coalesce(p_runtime->>'reasoning','') not in ('low','medium','high')
    or coalesce(p_runtime->>'maxOutputTokens','') !~ '^[0-9]{4}$'
    or (p_runtime->>'maxOutputTokens')::integer not between 1024 and 8192 then
    return '{"error":"configuration"}';
  end if;
  in_rate=case when p_runtime->>'model'='gpt-6.2-sol' then 2 else 8 end;
  out_rate=case when p_runtime->>'model'='gpt-6.2-sol' then 10 else 40 end;
  per_call=ceil((72192*in_rate*1.25+(p_runtime->>'maxOutputTokens')::integer*out_rate)*1000)/1000000000;
  -- The documented hosted web-search context is limited to 128,000 tokens.
  -- Reserve a full additional context per allowed action until usage settles.
  v3_input_reserve=case when v3_limit>0 then 128000*in_rate*1.25/1000000 else 0 end;
  if p_reserve is distinct from per_call*6+v3_limit*(v3_rate+v3_input_reserve) then return '{"error":"configuration"}'; end if;
  config=jsonb_build_object('model',p_runtime->>'model','reasoning',p_runtime->>'reasoning',
    'maxOutputTokens',(p_runtime->>'maxOutputTokens')::integer);
  result=public.nyay_resume_admit_core(p_owner,p_chat,p_request,p_payload,p_reserve);
  if result ? 'error' then return result; end if;
  insert into public.nyay_runtime_runs(execution_id,owner_id,runtime,input_rate,cached_rate,output_rate,reserved_usd,call_reserve_usd,accounted_usd,web_search_limit,web_search_fee_usd,web_search_input_reserve_usd,pricing_version)
  values((result->>'execution_id')::uuid,p_owner,config,in_rate,in_rate/20,out_rate,p_reserve,per_call,p_reserve,
    v3_limit,case when v3_limit>0 then v3_rate else 0 end,v3_input_reserve,
    case when v3_limit>0 then '2026-12-12-standard-web-v3' else '2026-11-20-standard-30m' end)
  on conflict do nothing;
  update public.nyay_turn_work w set checkpoint=jsonb_set(w.checkpoint,'{runtime}',r.runtime)
  from public.nyay_runtime_runs r where w.execution_id=(result->>'execution_id')::uuid
    and r.execution_id=w.execution_id and not w.checkpoint ? 'runtime';
  if v3_limit=0 then return result; end if;

  -- Tag a new direct-stream job in the same transaction as admission, before
  -- the baseline worker can claim it. An idempotent retry cannot reclassify
  -- already queued or running legacy work.
  update public.nyay_turn_work w
  set stage='v3_prepare',due_at=clock_timestamp()+interval '120 seconds'
  from public.nyay_runtime_runs r where w.execution_id=(result->>'execution_id')::uuid
    and r.execution_id=w.execution_id and r.web_search_limit>0 and w.stage='prepare' and w.lease_token is null;

  return result || jsonb_build_object('v3_web_reserved',coalesce((
    select web_search_limit>0 from public.nyay_runtime_runs where execution_id=(result->>'execution_id')::uuid
      and owner_id=p_owner),false));
end $$;

-- Unknown tool counts retain their upper bound at terminal settlement. Token
-- settlement remains unchanged for legacy calls and uses the provider receipt.
create or replace function public.nyay_settle_run(p_id uuid,p_terminal boolean default false)
returns void language plpgsql security invoker set search_path='' as $$
declare r public.nyay_runtime_runs; charge numeric;
begin
  perform pg_advisory_xact_lock(81923514);
  select * into r from public.nyay_runtime_runs where execution_id=p_id for update;
  if not found then return; end if;
  if r.terminal or p_terminal then
    select coalesce(sum(coalesce(actual_usd,r.call_reserve_usd+web_search_limit*r.web_search_input_reserve_usd) + r.web_search_fee_usd *
      case when web_search_receipt_complete then web_searches_observed else greatest(web_search_limit,web_searches_observed) end),0) into charge
    from public.nyay_runtime_calls where execution_id=p_id;
  else
    select greatest(r.reserved_usd,coalesce(sum(coalesce(actual_usd,0)+r.web_search_fee_usd*web_searches_observed),0)) into charge
    from public.nyay_runtime_calls where execution_id=p_id;
  end if;
  update public.nyay_usage_budgets set estimated_spend_usd=greatest(0,estimated_spend_usd+charge-r.accounted_usd),
    updated_at=clock_timestamp() where owner_id=r.owner_id and window_date=r.budget_date;
  update public.nyay_runtime_runs set accounted_usd=charge,terminal=terminal or p_terminal,
    finished_at=case when terminal or p_terminal then coalesce(finished_at,clock_timestamp()) end where execution_id=p_id;
end $$;

drop function public.nyay_v3_begin_call(uuid,uuid,uuid,text);
create function public.nyay_v3_begin_call(
  p_owner uuid, p_execution uuid, p_token uuid, p_stage text, p_web_limit integer
)
returns uuid language plpgsql security invoker set search_path='' as $$
declare v_intent uuid := gen_random_uuid(); v_limit integer; v_reserved integer; v_calls integer;
begin
  perform 1 from public.nyay_turn_work where execution_id=p_execution and owner_id=p_owner
    and stage='v3_streaming' and lease_token=p_token and lease_until>clock_timestamp() for update;
  if not found then return null; end if;
  select web_search_limit into v_limit from public.nyay_runtime_runs
    where execution_id=p_execution and owner_id=p_owner and not terminal;
  if not found or v_limit<>6 or p_web_limit is null or p_web_limit not between 0 and 2
    or (p_web_limit>0 and p_stage is distinct from 'primary') then return null; end if;
  select count(*),coalesce(sum(web_search_limit),0) into v_calls,v_reserved
    from public.nyay_runtime_calls where execution_id=p_execution;
  if v_calls>=6 or v_reserved+p_web_limit>v_limit then return null; end if;
  insert into public.nyay_runtime_calls(intent,execution_id,stage,web_search_limit)
    values(v_intent,p_execution,p_stage,p_web_limit);
  return v_intent;
end $$;

create function public.nyay_v3_record_model_response(
  p_owner uuid, p_execution uuid, p_intent uuid, p_response text, p_status text, p_usage jsonb,
  p_searches_observed integer, p_receipt_complete boolean
)
returns void language plpgsql security invoker set search_path='' as $$
declare v_call public.nyay_runtime_calls;
begin
  if p_searches_observed is null or p_searches_observed not between 0 and 1024
    or p_receipt_complete is null or (p_receipt_complete and p_status is distinct from 'completed') then
    raise exception 'Invalid native search receipt';
  end if;
  perform pg_advisory_xact_lock(81923514);
  select c.* into v_call from public.nyay_runtime_calls c
    join public.nyay_runtime_runs r on r.execution_id=c.execution_id
    where c.intent=p_intent and c.execution_id=p_execution and r.owner_id=p_owner and r.web_search_limit>0 for update of c;
  if not found then raise exception 'Native search receipt does not belong to this turn'; end if;
  if v_call.response_id is not null and v_call.response_id is distinct from p_response then
    raise exception 'Provider receipt mismatch';
  end if;
  if v_call.web_search_receipt_complete and p_receipt_complete and v_call.web_searches_observed<>p_searches_observed then
    raise exception 'Native search receipt changed';
  end if;
  if p_receipt_complete and p_searches_observed<v_call.web_searches_observed then
    raise exception 'Native search receipt omitted an observed search';
  end if;
  update public.nyay_runtime_calls
  set web_searches_observed=greatest(web_searches_observed,p_searches_observed),
      web_search_receipt_complete=case
        when p_searches_observed>web_searches_observed and not p_receipt_complete then false
        else web_search_receipt_complete or p_receipt_complete end
  where intent=p_intent;
  if v_call.status='completed' and p_status is distinct from 'completed' then
    perform public.nyay_settle_run(p_execution,false);
    return;
  end if;
  -- Existing response/token checks still apply. Its settlement also reads the
  -- new receipt fields inside this same transaction, including after cancel.
  perform public.nyay_record_model_response(p_execution,p_intent,p_response,p_status,p_usage);
end $$;

revoke all on function public.nyay_v3_begin_call(uuid,uuid,uuid,text,integer),
  public.nyay_v3_record_model_response(uuid,uuid,uuid,text,text,jsonb,integer,boolean)
from public,anon,authenticated;
grant execute on function public.nyay_v3_begin_call(uuid,uuid,uuid,text,integer),
  public.nyay_v3_record_model_response(uuid,uuid,uuid,text,text,jsonb,integer,boolean)
to service_role;

create or replace function public.nyay_run_observability(p_owner uuid,p_chat uuid,p_request text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare run_id uuid; result jsonb;
begin
  select id into run_id from public.nyay_turn_executions where owner_id=p_owner and conversation_id=p_chat and request_id=p_request;
  if not found then return null; end if;
  select jsonb_build_object('status',t.status,'runtime',r.runtime,'reserved_usd',r.reserved_usd,
    'accounted_usd',r.accounted_usd,'terminal',r.terminal,'budget_date',r.budget_date,'pricing_version',r.pricing_version,
    'elapsed_ms',round(extract(epoch from(coalesce(r.finished_at,clock_timestamp())-r.created_at))*1000),
    'error_code',t.error_detail->>'code',
    'web_search_limit',r.web_search_limit,'web_search_fee_usd',r.web_search_fee_usd,
    'web_search_input_reserve_usd',r.web_search_input_reserve_usd,
    'calls',coalesce((select jsonb_agg(jsonb_build_object('stage',c.stage,'status',c.status,
      'input_tokens',c.input_tokens,'cached_tokens',c.cached_tokens,'output_tokens',c.output_tokens,
      'cache_write_tokens',c.cache_write_tokens,'cache_write_30m_tokens',c.cache_write_30m_tokens,'cache_write_12h_tokens',c.cache_write_12h_tokens,
      'cache_write_breakdown_known',c.cache_write_tokens is not null,
      'reasoning_tokens',c.reasoning_tokens,'estimated_actual_usd',c.actual_usd,
      'web_search_limit',c.web_search_limit,'web_searches_observed',c.web_searches_observed,
      'web_search_receipt_complete',c.web_search_receipt_complete,
      'web_search_charge_usd',r.web_search_fee_usd * case when c.web_search_receipt_complete
        then c.web_searches_observed else greatest(c.web_search_limit,c.web_searches_observed) end,
      'unknown_search_input_reserve_usd',case when c.actual_usd is null then c.web_search_limit*r.web_search_input_reserve_usd else 0 end,
      'observed_duration_ms',case when c.observed_at is not null then round(extract(epoch from(c.observed_at-c.created_at))*1000) end,
      'usage_confirmed',c.actual_usd is not null) order by c.created_at)
      from public.nyay_runtime_calls c where c.execution_id=run_id),'[]'::jsonb),
    'steps',coalesce((select jsonb_agg(jsonb_build_object('stage',s.stage,'attempt',s.attempt,
      'duration_ms',s.duration_ms,'outcome',s.outcome,'evidence_count',s.evidence_count,
      'blocked_claims',s.blocked_claims) order by s.id) from public.nyay_runtime_steps s where s.execution_id=run_id),'[]'::jsonb))
    into result from public.nyay_runtime_runs r join public.nyay_turn_executions t on t.id=r.execution_id
    where r.execution_id=run_id;
  return result;
end $$;

-- During coexistence the v34 worker sees only its own queue. Expired direct
-- streams settle through SQL so no recovery path can re-submit an uncertain
-- provider call made by a different Edge worker.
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

  if v_turn.status <> 'queued' or v_work.stage is distinct from 'v3_prepare' then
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

create or replace function public.nyay_resume_claim()
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  work public.nyay_turn_work;
begin
  select * into work from public.nyay_turn_work
  where stage not in ('v3_prepare','v3_streaming')
    and due_at<=clock_timestamp() and (lease_until is null or lease_until<=clock_timestamp())
  order by due_at, execution_id limit 1 for update skip locked;
  if not found then return null; end if;
  update public.nyay_turn_work set lease_token=gen_random_uuid(), lease_until=clock_timestamp()+interval '35 seconds',
    generation=generation+1, attempts=attempts+1 where execution_id=work.execution_id returning * into work;
  if work.stage<>'cancel_provider' then
    update public.nyay_turn_executions set status='running', lease_token=work.lease_token, lease_expires_at=work.lease_until,
      generation=work.generation where id=work.execution_id;
  end if;
  return to_jsonb(work);
end $$;


create or replace function public.nyay_resume_next_delay()
returns integer language sql stable security invoker set search_path='' as $$
  select case when min(due_at) is null then null
    else greatest(0,ceil(extract(epoch from (min(due_at)-clock_timestamp()))*1000))::integer end
  from public.nyay_turn_work
  where stage not in ('v3_prepare','v3_streaming') and (lease_until is null or lease_until<=clock_timestamp())
$$;

create function public.nyay_v3_expire_turns(p_limit integer default 12)
returns integer language plpgsql security invoker set search_path='' as $$
declare v_work public.nyay_turn_work; v_turn public.nyay_turn_executions; v_next_seq integer;
  v_count integer:=0; v_error jsonb:='{"code":"direct_stream_expired","detail":"This live answer could not resume after an interruption. Your message is saved."}';
begin
  for v_work in
    select * from public.nyay_turn_work
      where stage in ('v3_prepare','v3_streaming') and due_at<=clock_timestamp()
        and (lease_until is null or lease_until<=clock_timestamp())
      order by due_at,execution_id limit greatest(1,least(50,coalesce(p_limit,12)))
      for update skip locked
  loop
    update public.nyay_turn_executions set status='failed',error_detail=v_error,
      lease_token=null,lease_expires_at=null,updated_at=clock_timestamp()
      where id=v_work.execution_id and owner_id=v_work.owner_id and status in ('queued','running')
      returning * into v_turn;
    if found then
      select coalesce(max(seq),0)+1 into v_next_seq from public.nyay_turn_events where execution_id=v_turn.id;
      insert into public.nyay_turn_events(execution_id,owner_id,request_id,seq,kind,payload)
        values(v_turn.id,v_turn.owner_id,v_turn.request_id,v_next_seq,'error',v_error);
      perform public.nyay_settle_run(v_turn.id,true);
      v_count:=v_count+1;
    end if;
    delete from public.nyay_turn_work where execution_id=v_work.execution_id and owner_id=v_work.owner_id;
  end loop;
  return v_count;
end $$;

revoke all on function public.nyay_v3_expire_turns(integer) from public,anon,authenticated;
grant execute on function public.nyay_v3_expire_turns(integer) to service_role;

-- Also scope installations that applied the first v3 migration separately.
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
    and r.web_search_limit>0
    and t.status in ('completed', 'failed', 'interrupted')
    and e.created_at < clock_timestamp() - p_retention;

  get diagnostics v_deleted = row_count;
  return v_deleted;
end $$;

revoke all on function public.nyay_prune_old_turn_events(interval) from public, anon, authenticated;
grant execute on function public.nyay_prune_old_turn_events(interval) to service_role;

-- HOSTED SCHEDULER: local embedded Postgres has no pg_cron.
select cron.schedule('nyay-v3-expire-turns','* * * * *','select public.nyay_v3_expire_turns()');
