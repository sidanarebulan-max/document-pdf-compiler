create function public.lead_hub_customer_record_whatsapp_consent(
 _actor uuid,_lead uuid,_expected_phone text
) returns void language plpgsql security invoker set search_path='' as $$
declare
 actor public.lead_hub_accounts%rowtype;
 lead public.lead_hub_leads%rowtype;
begin
 select * into actor from public.lead_hub_accounts where id=_actor and active for share;
 if not found then raise exception using errcode='42501',message='Account unavailable'; end if;
 select * into lead from public.lead_hub_leads
 where id=_lead and (actor.role='admin' or assigned_id=_actor) for update;
 if not found then raise exception using errcode='42501',message='Customer access denied'; end if;
 if lead.phone_e164 is distinct from _expected_phone then
  raise exception using errcode='P0001',message='PHONE_CONFLICT';
 end if;
 if lead.consent_confirmed then return; end if;
 update public.lead_hub_leads set consent_confirmed=true,updated_at=clock_timestamp() where id=_lead;
 insert into public.lead_hub_customer_events(lead_id,actor_id,actor_name,actor_code,event_type,created_at)
 values(_lead,_actor,actor.display_name,actor.staff_code,'whatsapp_consent_confirmed',clock_timestamp());
end;
$$;
revoke all on function public.lead_hub_customer_record_whatsapp_consent(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.lead_hub_customer_record_whatsapp_consent(uuid,uuid,text) to service_role;
