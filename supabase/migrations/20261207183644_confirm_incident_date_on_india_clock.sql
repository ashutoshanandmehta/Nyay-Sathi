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

revoke all on function public.nyay_confirm_turn_context(uuid,uuid,integer,date,text) from public,anon,authenticated;
grant execute on function public.nyay_confirm_turn_context(uuid,uuid,integer,date,text) to service_role;
