begin;
set local role service_role;
do $$
declare
 owner uuid;
 other_staff uuid;
 admin uuid;
 target uuid;
 other_lead uuid;
 primary_phone text:='601'||lpad(floor(random()*1000000000)::text,9,'0');
 other_phone text:='601'||lpad(floor(random()*1000000000)::text,9,'0');
 sent_at timestamptz:=clock_timestamp()-interval '1 day';
begin
 select id into owner from public.lead_hub_accounts where active and role='staff' order by id limit 1;
 insert into public.lead_hub_accounts(staff_code,display_name,role,pass_salt,pass_hash)
 values('QA'||upper(substr(gen_random_uuid()::text,1,8)),'QA ujian akses','staff','fixture','fixture') returning id into other_staff;
 select id into admin from public.lead_hub_accounts where active and role='admin' order by id limit 1;
 assert owner is not null and other_staff is not null and admin is not null;
 insert into public.lead_hub_leads(customer_name,phone_e164,assigned_id,consent_confirmed,stage)
 values('QA izin WhatsApp',primary_phone,owner,false,'new') returning id into target;
 insert into public.lead_hub_leads(customer_name,phone_e164,assigned_id,consent_confirmed,stage,pm_confirmed_at)
 values('QA PM sedia ada',other_phone,owner,true,'contacted',sent_at) returning id into other_lead;
 begin
  perform public.lead_hub_customer_record_whatsapp_consent(other_staff,target,primary_phone);
  raise exception 'Another staff member could grant access';
 exception when insufficient_privilege then null;
 end;
 begin
  perform public.lead_hub_customer_record_whatsapp_consent(owner,target,other_phone);
  raise exception 'A stale phone number was accepted';
 exception when raise_exception then
  if sqlerrm<>'PHONE_CONFLICT' then raise; end if;
 end;
 assert (select not consent_confirmed from public.lead_hub_leads where id=target);
 perform public.lead_hub_customer_record_whatsapp_consent(owner,target,primary_phone);
 perform public.lead_hub_customer_record_whatsapp_consent(admin,target,primary_phone);
 assert (select consent_confirmed and stage='new' and pm_confirmed_at is null
  from public.lead_hub_leads where id=target);
 assert (select count(*)=1 and bool_and(actor_id=owner)
  from public.lead_hub_customer_events where lead_id=target and event_type='whatsapp_consent_confirmed');
 assert (select pm_confirmed_at=sent_at from public.lead_hub_leads where id=other_lead);
 assert not has_function_privilege('authenticated','public.lead_hub_customer_record_whatsapp_consent(uuid,uuid,text)','execute');
end $$;
rollback;
select 'PASS WhatsApp consent scoped, phone-matched, audited once and independent of PM' as verification;
