-- Attach one durable, owner-scoped form receipt to the existing metered
-- turn admission. The stable request key serializes retries across tabs.
create function public.nyay_resume_admit_form(
  p_owner uuid, p_chat uuid, p_request text, p_payload jsonb, p_reserve numeric, p_runtime jsonb
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  source_id text := p_payload #>> '{submitted_intake,form_id}';
  origin_id text := p_payload #>> '{submitted_intake,topic_id}';
  admitted jsonb;
begin
  if source_id is null or source_id !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
     or p_request is distinct from 'reply_' || source_id then
    return '{"error":"invalid_form"}';
  end if;
  if not exists (
    select 1 from public.nyay_turn_executions
    where id = source_id::uuid and owner_id = p_owner and conversation_id = p_chat and status = 'completed'
      and result #>> '{assistant_message,metadata,question_form,id}' = source_id
      and result #>> '{assistant_message,metadata,question_form,topic_id}' = origin_id
      and result #>> '{assistant_message,metadata,question_form,revision}' = '1'
  ) then
    return '{"error":"not_found"}';
  end if;

  admitted := public.nyay_resume_admit(p_owner, p_chat, p_request, p_payload, p_reserve, p_runtime);
  if not admitted ? 'error' then
    update public.nyay_messages
    set metadata = metadata || jsonb_build_object(
      'reply_form_id', source_id, 'reply_answers', p_payload #> '{submitted_intake,answers}'
    )
    where conversation_id = p_chat and owner_id = p_owner and request_id = p_request and role = 'user'
      and metadata->>'reply_form_id' is distinct from source_id;
  end if;
  return admitted;
end $$;

-- Publication timing uses the same owner-scoped event log as replay.
create function public.nyay_reply_timing(p_owner uuid, p_chat uuid, p_request text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'first_useful_ms', round(extract(epoch from (min(e.created_at) filter (
      where e.kind in ('safety', 'answer_block') or e.kind = 'progress' and (e.payload ? 'question_form' or e.payload ? 'approved_text')
    ) - t.created_at)) * 1000),
    'first_reviewed_ms', round(extract(epoch from (min(e.created_at) filter (
      where e.kind = 'answer_block'
        and t.result #>> '{assistant_message,metadata,verification,independent_review_performed}' = 'true'
    ) - t.created_at)) * 1000),
    'completed_ms', round(extract(epoch from (min(e.created_at) filter (where e.kind = 'result') - t.created_at)) * 1000)
  )
  from public.nyay_turn_executions t
  left join public.nyay_turn_events e on e.execution_id = t.id and e.owner_id = t.owner_id and e.publication_status = 'published'
  where t.owner_id = p_owner and t.conversation_id = p_chat and t.request_id = p_request
  group by t.id
$$;

revoke all on function public.nyay_resume_admit_form(uuid, uuid, text, jsonb, numeric, jsonb),
  public.nyay_reply_timing(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.nyay_resume_admit_form(uuid, uuid, text, jsonb, numeric, jsonb),
  public.nyay_reply_timing(uuid, uuid, text) to service_role;
