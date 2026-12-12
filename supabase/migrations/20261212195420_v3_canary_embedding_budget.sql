-- Project-wide daily cap kept at production's live value ($100, set directly in production before v3).
-- Standard text-embedding-3-small USD 0.02 per million input tokens,
-- checked 2026-12-12 at https://developers.openai.com/api/docs/models/text-embedding-3-small .
-- Each intent records only token counts and pricing, never the retrieval query.
create table public.nyay_runtime_embedding_calls (
  intent uuid primary key,
  execution_id uuid not null references public.nyay_runtime_runs(execution_id) on delete cascade,
  max_tokens integer not null check (max_tokens between 1 and 4816),
  input_tokens integer check (input_tokens between 0 and max_tokens),
  reserved_usd numeric(18,9) generated always as (max_tokens * 0.00000002) stored,
  actual_usd numeric(18,9) generated always as (input_tokens * 0.00000002) stored,
  created_at timestamptz not null default clock_timestamp()
);
create index nyay_runtime_embedding_calls_run on public.nyay_runtime_embedding_calls(execution_id);
alter table public.nyay_runtime_embedding_calls enable row level security;
revoke all on public.nyay_runtime_embedding_calls from public,anon,authenticated;
grant select,insert,update,delete on public.nyay_runtime_embedding_calls to service_role;

create function public.nyay_v3_begin_paid_call(
  p_owner uuid, p_execution uuid, p_token uuid, p_stage text, p_web_limit integer, p_embedding_tokens integer
)
returns uuid language plpgsql security invoker set search_path='' as $$
declare v_intent uuid := gen_random_uuid(); r public.nyay_runtime_runs; next_hold numeric;
  lease_end timestamptz; v_reserved integer; v_calls integer;
begin
  if p_stage is null or p_stage not in ('primary','review','repair','embedding') then return null; end if;
  if p_stage='embedding' then
    if p_web_limit is distinct from 0 or p_embedding_tokens is null or p_embedding_tokens not between 1 and 4816 then return null; end if;
  elsif p_embedding_tokens is not null then return null;
  end if;
  select lease_until into lease_end from public.nyay_turn_work where execution_id=p_execution and owner_id=p_owner
    and stage='v3_streaming' and lease_token=p_token and lease_until>clock_timestamp() for update;
  if not found then return null; end if;
  perform pg_advisory_xact_lock(81923514);
  select * into r from public.nyay_runtime_runs
    where execution_id=p_execution and owner_id=p_owner and not terminal for update;
  if not found or lease_end<=clock_timestamp() or r.web_search_limit<>6 or p_web_limit is null or p_web_limit not between 0 and 2
    or (p_web_limit>0 and p_stage is distinct from 'primary') then return null; end if;
  if p_stage='embedding' then
    if r.pricing_version<>'2026-12-12-standard-web-v3-per-call' then return null; end if;
  else
    select count(*),coalesce(sum(web_search_limit),0) into v_calls,v_reserved
      from public.nyay_runtime_calls where execution_id=p_execution;
    if v_calls>=6 or v_reserved+p_web_limit>r.web_search_limit then return null; end if;
  end if;
  if r.pricing_version='2026-12-12-standard-web-v3-per-call' then
    -- A turn is admitted on its accounting date. A fresh intent may not use yesterday's budget.
    if r.budget_date<>current_date then return null; end if;
    if exists(select 1 from public.nyay_runtime_calls where execution_id=p_execution and
      (actual_usd is null or (web_search_limit>0 and not web_search_receipt_complete))) then return null; end if;
    if exists(select 1 from public.nyay_runtime_embedding_calls where execution_id=p_execution and input_tokens is null) then return null; end if;
    next_hold=case when p_stage='embedding' then p_embedding_tokens * 0.00000002
      else r.call_reserve_usd+p_web_limit*(r.web_search_fee_usd+r.web_search_input_reserve_usd) end;
    if r.eval_turn_limit_usd is not null and r.accounted_usd+next_hold>r.eval_turn_limit_usd then return null; end if;
    if (select coalesce(sum(estimated_spend_usd),0) from public.nyay_usage_budgets
      where window_date=r.budget_date)+next_hold>100 then return null; end if;
    update public.nyay_usage_budgets set estimated_spend_usd=estimated_spend_usd+next_hold,updated_at=clock_timestamp()
      where owner_id=p_owner and window_date=r.budget_date and estimated_spend_usd+next_hold<=max_daily_spend_usd;
    if not found then return null; end if;
    update public.nyay_runtime_runs set reserved_usd=reserved_usd+next_hold,accounted_usd=accounted_usd+next_hold
      where execution_id=p_execution;
  end if;
  if p_stage='embedding' then
    insert into public.nyay_runtime_embedding_calls(intent,execution_id,max_tokens) values(v_intent,p_execution,p_embedding_tokens);
  else
    insert into public.nyay_runtime_calls(intent,execution_id,stage,web_search_limit)
      values(v_intent,p_execution,p_stage,p_web_limit);
  end if;
  return v_intent;
end $$;

create or replace function public.nyay_v3_begin_call(p_owner uuid,p_execution uuid,p_token uuid,p_stage text,p_web_limit integer)
returns uuid language sql security invoker set search_path='' as $$
  select public.nyay_v3_begin_paid_call(p_owner,p_execution,p_token,p_stage,p_web_limit,null)
$$;

create function public.nyay_v3_begin_embedding_call(p_owner uuid,p_execution uuid,p_token uuid,p_max_tokens integer)
returns uuid language sql security invoker set search_path='' as $$
  select public.nyay_v3_begin_paid_call(p_owner,p_execution,p_token,'embedding',0,p_max_tokens)
$$;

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
  if r.pricing_version='2026-12-12-standard-web-v3-per-call' then
    select charge+coalesce(sum(coalesce(actual_usd,reserved_usd)),0) into charge
      from public.nyay_runtime_embedding_calls where execution_id=p_id;
  end if;
  update public.nyay_usage_budgets set estimated_spend_usd=greatest(0,estimated_spend_usd+charge-r.accounted_usd),
    updated_at=clock_timestamp() where owner_id=r.owner_id and window_date=r.budget_date;
  update public.nyay_runtime_runs set accounted_usd=charge,terminal=terminal or p_terminal,
    finished_at=case when terminal or p_terminal then coalesce(finished_at,clock_timestamp()) end where execution_id=p_id;
end $$;

create function public.nyay_v3_record_embedding_usage(p_owner uuid,p_execution uuid,p_intent uuid,p_input_tokens integer)
returns void language plpgsql security invoker set search_path='' as $$
declare c public.nyay_runtime_embedding_calls;
begin
  perform pg_advisory_xact_lock(81923514);
  select e.* into c from public.nyay_runtime_embedding_calls e
    join public.nyay_runtime_runs r on r.execution_id=e.execution_id
    where e.intent=p_intent and e.execution_id=p_execution and r.owner_id=p_owner for update of e;
  if not found then raise exception 'Embedding intent does not belong to this turn'; end if;
  if p_input_tokens is null or p_input_tokens not between 0 and c.max_tokens then
    raise exception 'Embedding usage outside the reserved token bound';
  end if;
  if c.input_tokens is not null then
    if c.input_tokens<>p_input_tokens then raise exception 'Embedding usage changed'; end if;
    return;
  end if;
  update public.nyay_runtime_embedding_calls set input_tokens=p_input_tokens where intent=p_intent;
  perform public.nyay_settle_run(p_execution,false);
end $$;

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
    'embedding_calls',coalesce((select jsonb_agg(jsonb_build_object(
      'usage_confirmed',e.input_tokens is not null,'input_tokens',e.input_tokens,
      'reserved_usd',e.reserved_usd,'actual_usd',e.actual_usd) order by e.created_at,e.intent)
      from public.nyay_runtime_embedding_calls e where e.execution_id=run_id),'[]'::jsonb),
    'steps',coalesce((select jsonb_agg(jsonb_build_object('stage',s.stage,'attempt',s.attempt,
      'duration_ms',s.duration_ms,'outcome',s.outcome,'evidence_count',s.evidence_count,
      'blocked_claims',s.blocked_claims) order by s.id) from public.nyay_runtime_steps s where s.execution_id=run_id),'[]'::jsonb))
    into result from public.nyay_runtime_runs r join public.nyay_turn_executions t on t.id=r.execution_id
    where r.execution_id=run_id;
  return result;
end $$;

revoke all on function public.nyay_v3_begin_paid_call(uuid,uuid,uuid,text,integer,integer),
  public.nyay_v3_begin_embedding_call(uuid,uuid,uuid,integer),
  public.nyay_v3_record_embedding_usage(uuid,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.nyay_v3_begin_paid_call(uuid,uuid,uuid,text,integer,integer),
  public.nyay_v3_begin_embedding_call(uuid,uuid,uuid,integer),
  public.nyay_v3_record_embedding_usage(uuid,uuid,uuid,integer) to service_role;
