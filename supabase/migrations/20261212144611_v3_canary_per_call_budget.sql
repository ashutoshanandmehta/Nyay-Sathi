-- Project-wide daily cap kept at production's live value ($100, set directly in production before v3).
-- Private evaluation runs reserve each provider submission under the existing
-- owner and project budget lock. Every other runtime retains its turn reservation.
alter table public.nyay_runtime_runs add column eval_turn_limit_usd numeric(18,9)
  check (eval_turn_limit_usd>0);

create function public.nyay_resume_admit_core(p_owner uuid, p_chat uuid, p_request text, p_payload jsonb, p_reserve numeric, p_per_call boolean)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  turn public.nyay_turn_executions;
  message_id uuid;
  signature text := encode(sha256(convert_to(p_payload::text, 'UTF8')), 'hex');
  reserved integer;
begin
  perform 1 from public.nyay_conversations where id=p_chat and owner_id=p_owner for update;
  if not found then return '{"error":"not_found"}'; end if;
  select * into turn from public.nyay_turn_executions where conversation_id=p_chat and request_id=p_request;
  if found then
    if turn.payload_hash<>signature then return '{"error":"request_conflict"}'; end if;
    return jsonb_build_object('execution_id',turn.id,'status',turn.status);
  end if;
  if exists(select 1 from public.nyay_turn_executions where conversation_id=p_chat and status in ('queued','running','reviewed')) then
    return '{"error":"active_turn"}';
  end if;
  if p_reserve is null or p_reserve < 0 or (p_reserve = 0 and not coalesce(p_per_call,false)) then return '{"error":"budget"}'; end if;
  -- Serialized project cap plus the existing owner budget reservation.
  perform pg_advisory_xact_lock(81923514);
  if p_reserve > 0 and (select coalesce(sum(estimated_spend_usd),0) from public.nyay_usage_budgets where window_date=current_date) + p_reserve > 100 then
    return '{"error":"budget"}';
  end if;
  insert into public.nyay_usage_budgets(owner_id,window_date,requests_count,estimated_spend_usd)
  values(p_owner,current_date,1,p_reserve)
  on conflict(owner_id,window_date) do update
  set requests_count=nyay_usage_budgets.requests_count+1,
      estimated_spend_usd=nyay_usage_budgets.estimated_spend_usd+p_reserve
  where nyay_usage_budgets.requests_count < nyay_usage_budgets.max_daily_requests
    and (p_reserve = 0 or nyay_usage_budgets.estimated_spend_usd+p_reserve <= nyay_usage_budgets.max_daily_spend_usd)
  returning requests_count into reserved;
  if reserved is null then return '{"error":"budget"}'; end if;
  insert into public.nyay_messages(conversation_id,owner_id,request_id,role,content)
  values(p_chat,p_owner,p_request,'user',p_payload->>'content') returning id into message_id;
  insert into public.nyay_turn_executions(conversation_id,owner_id,request_id,payload_hash,status,user_message_id)
  values(p_chat,p_owner,p_request,signature,'queued',message_id) returning * into turn;
  insert into public.nyay_turn_work(execution_id,owner_id,checkpoint)
  values(turn.id,p_owner,jsonb_build_object('input',p_payload));
  insert into public.nyay_turn_events(execution_id,owner_id,request_id,seq,kind,payload)
  values(turn.id,p_owner,p_request,1,'progress','{"stage":"accepted","status":"queued"}');
  return jsonb_build_object('execution_id',turn.id,'status',turn.status);
end $$;

-- Existing service callers retain the original positive-reserve contract.
create or replace function public.nyay_resume_admit_core(p_owner uuid,p_chat uuid,p_request text,p_payload jsonb,p_reserve numeric)
returns jsonb language sql security invoker set search_path='' as $$
  select public.nyay_resume_admit_core(p_owner,p_chat,p_request,p_payload,p_reserve,false)
$$;
revoke all on function public.nyay_resume_admit_core(uuid,uuid,text,jsonb,numeric,boolean) from public,anon,authenticated;
grant execute on function public.nyay_resume_admit_core(uuid,uuid,text,jsonb,numeric,boolean) to service_role;

create or replace function public.nyay_resume_admit(p_owner uuid,p_chat uuid,p_request text,p_payload jsonb,p_reserve numeric,p_runtime jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb; per_call numeric; in_rate numeric; out_rate numeric; config jsonb;
  v3_limit integer := case when p_runtime->'v3NativeWebBudget'='true'::jsonb then 6 else 0 end;
  per_call_mode boolean := coalesce(p_runtime->'v3PerCallBudget'='true'::jsonb,false);
  cap numeric;
  prior_execution uuid;
  prior_run public.nyay_runtime_runs;
  v3_rate numeric := 0.01; v3_input_reserve numeric;
begin
  if coalesce(p_runtime->>'model','') not in ('gpt-6.2-sol','gpt-6.2-astra')
    or coalesce(p_runtime->>'reasoning','') not in ('low','medium','high')
    or coalesce(p_runtime->>'maxOutputTokens','') !~ '^[0-9]{4}$'
    or (p_runtime->>'maxOutputTokens')::integer not between 1024 and 8192 then
    return '{"error":"configuration"}';
  end if;
  if per_call_mode and v3_limit<>6 then return '{"error":"configuration"}'; end if;
  if p_runtime ? 'v3MaxTurnUsd' then
    if not per_call_mode or coalesce(p_runtime->>'v3MaxTurnUsd','') !~ '^[0-9]{1,9}([.][0-9]{1,9})?$' then
      return '{"error":"configuration"}';
    end if;
    cap=(p_runtime->>'v3MaxTurnUsd')::numeric;
    if cap<=0 then return '{"error":"configuration"}'; end if;
  end if;
  in_rate=case when p_runtime->>'model'='gpt-6.2-sol' then 2 else 8 end;
  out_rate=case when p_runtime->>'model'='gpt-6.2-sol' then 10 else 40 end;
  per_call=ceil((72192*in_rate*1.25+(p_runtime->>'maxOutputTokens')::integer*out_rate)*1000)/1000000000;
  -- The documented hosted web-search context is limited to 128,000 tokens.
  -- Reserve a full additional context per allowed action until usage settles.
  v3_input_reserve=case when v3_limit>0 then 128000*in_rate*1.25/1000000 else 0 end;
  if p_reserve is distinct from (case when per_call_mode then 0 else per_call*6+v3_limit*(v3_rate+v3_input_reserve) end) then return '{"error":"configuration"}'; end if;
  config=jsonb_build_object('model',p_runtime->>'model','reasoning',p_runtime->>'reasoning',
    'maxOutputTokens',(p_runtime->>'maxOutputTokens')::integer);
  -- Serialize retries on the same conversation before inspecting the original mode.
  perform 1 from public.nyay_conversations where id=p_chat and owner_id=p_owner for update;
  if not found then return '{"error":"not_found"}'; end if;
  select id into prior_execution from public.nyay_turn_executions
    where conversation_id=p_chat and owner_id=p_owner and request_id=p_request;
  if found then
    select * into prior_run from public.nyay_runtime_runs where execution_id=prior_execution and owner_id=p_owner;
    if per_call_mode or prior_run.pricing_version='2026-12-12-standard-web-v3-per-call' then
      if not per_call_mode or prior_run.pricing_version is distinct from '2026-12-12-standard-web-v3-per-call'
        or config is distinct from prior_run.runtime or cap is distinct from prior_run.eval_turn_limit_usd then
        return '{"error":"request_conflict"}';
      end if;
    end if;
  end if;
  result=public.nyay_resume_admit_core(p_owner,p_chat,p_request,p_payload,p_reserve,per_call_mode);
  if result ? 'error' then return result; end if;
  if per_call_mode and prior_execution is not null then
    return result || jsonb_build_object('v3_per_call_budget',true,'v3_web_reserved',true);
  end if;
  insert into public.nyay_runtime_runs(execution_id,owner_id,runtime,input_rate,cached_rate,output_rate,reserved_usd,call_reserve_usd,accounted_usd,web_search_limit,web_search_fee_usd,web_search_input_reserve_usd,eval_turn_limit_usd,pricing_version)
  values((result->>'execution_id')::uuid,p_owner,config,in_rate,in_rate/20,out_rate,p_reserve,per_call,p_reserve,
    v3_limit,case when v3_limit>0 then v3_rate else 0 end,v3_input_reserve,
    cap,case when per_call_mode then '2026-12-12-standard-web-v3-per-call' when v3_limit>0 then '2026-12-12-standard-web-v3' else '2026-11-20-standard-30m' end)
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

  return result || jsonb_build_object('v3_per_call_budget',per_call_mode,'v3_web_reserved',coalesce((
    select web_search_limit>0 from public.nyay_runtime_runs where execution_id=(result->>'execution_id')::uuid
      and owner_id=p_owner),false));
end $$;

create or replace function public.nyay_v3_begin_call(
  p_owner uuid, p_execution uuid, p_token uuid, p_stage text, p_web_limit integer
)
returns uuid language plpgsql security invoker set search_path='' as $$
declare v_intent uuid := gen_random_uuid(); r public.nyay_runtime_runs; next_hold numeric;
  lease_end timestamptz; v_reserved integer; v_calls integer;
begin
  select lease_until into lease_end from public.nyay_turn_work where execution_id=p_execution and owner_id=p_owner
    and stage='v3_streaming' and lease_token=p_token and lease_until>clock_timestamp() for update;
  if not found then return null; end if;
  perform pg_advisory_xact_lock(81923514);
  select * into r from public.nyay_runtime_runs
    where execution_id=p_execution and owner_id=p_owner and not terminal for update;
  if not found or lease_end<=clock_timestamp() or r.web_search_limit<>6 or p_web_limit is null or p_web_limit not between 0 and 2
    or (p_web_limit>0 and p_stage is distinct from 'primary') then return null; end if;
  select count(*),coalesce(sum(web_search_limit),0) into v_calls,v_reserved
    from public.nyay_runtime_calls where execution_id=p_execution;
  if v_calls>=6 or v_reserved+p_web_limit>r.web_search_limit then return null; end if;
  if r.pricing_version='2026-12-12-standard-web-v3-per-call' then
    -- A turn is admitted on its accounting date. A fresh intent may not use yesterday's budget.
    if r.budget_date<>current_date then return null; end if;
    if exists(select 1 from public.nyay_runtime_calls where execution_id=p_execution and
      (actual_usd is null or (web_search_limit>0 and not web_search_receipt_complete))) then return null; end if;
    next_hold=r.call_reserve_usd+p_web_limit*(r.web_search_fee_usd+r.web_search_input_reserve_usd);
    if r.eval_turn_limit_usd is not null and r.accounted_usd+next_hold>r.eval_turn_limit_usd then return null; end if;
    if (select coalesce(sum(estimated_spend_usd),0) from public.nyay_usage_budgets
      where window_date=r.budget_date)+next_hold>100 then return null; end if;
    update public.nyay_usage_budgets set estimated_spend_usd=estimated_spend_usd+next_hold,updated_at=clock_timestamp()
      where owner_id=p_owner and window_date=r.budget_date and estimated_spend_usd+next_hold<=max_daily_spend_usd;
    if not found then return null; end if;
    update public.nyay_runtime_runs set reserved_usd=reserved_usd+next_hold,accounted_usd=accounted_usd+next_hold
      where execution_id=p_execution;
  end if;
  insert into public.nyay_runtime_calls(intent,execution_id,stage,web_search_limit)
    values(v_intent,p_execution,p_stage,p_web_limit);
  return v_intent;
end $$;

create or replace function public.nyay_settle_run(p_id uuid,p_terminal boolean default false)
returns void language plpgsql security invoker set search_path='' as $$
declare r public.nyay_runtime_runs; charge numeric;
begin
  perform pg_advisory_xact_lock(81923514);
  select * into r from public.nyay_runtime_runs where execution_id=p_id for update;
  if not found then return; end if;
  if r.terminal or p_terminal or r.pricing_version='2026-12-12-standard-web-v3-per-call' then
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
