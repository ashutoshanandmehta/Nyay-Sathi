-- Edge Auth supplies the owner. Creating a default case and its first chat
-- is one transaction, and a retry can look up the same chat by its draft ID.
create function public.nyay_create_conversation_once(
  p_owner uuid, p_chat uuid, p_language text, p_case uuid
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  chat public.nyay_conversations;
  target_case_id uuid := p_case;
begin
  if p_owner is null or p_chat is null or p_language is null or p_language not in ('en', 'hi', 'hinglish') then
    raise exception 'Invalid conversation request' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_chat::text, 0));
  select * into chat from public.nyay_conversations where id = p_chat;
  if found then
    if chat.owner_id <> p_owner or (p_case is not null and chat.case_id <> p_case) then
      raise exception 'Case not found' using errcode = 'P0002';
    end if;
    return to_jsonb(chat);
  end if;

  if target_case_id is null then
    insert into public.nyay_cases(owner_id) values (p_owner) returning id into target_case_id;
  else
    perform 1 from public.nyay_cases where id = target_case_id and owner_id = p_owner for key share;
    if not found then raise exception 'Case not found' using errcode = 'P0002'; end if;
  end if;

  insert into public.nyay_conversations(id, case_id, owner_id, language)
    values (p_chat, target_case_id, p_owner, p_language)
    returning * into chat;
  return to_jsonb(chat);
end;
$$;

revoke all on function public.nyay_create_conversation_once(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.nyay_create_conversation_once(uuid, uuid, text, uuid) to service_role;
