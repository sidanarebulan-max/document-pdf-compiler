begin;
set local role service_role;
do $$
declare
 admin_id uuid;
 staff_id uuid;
 unassigned uuid;
 approved uuid;
 detected uuid;
 undated uuid;
 staff_dated uuid;
 file_id uuid;
 record_id uuid;
 revision timestamptz;
 marker text:='lou-registry-qa-'||gen_random_uuid();
 data jsonb;
begin
 select id into admin_id from public.lead_hub_accounts where active and role='admin' limit 1;
 select id into staff_id from public.lead_hub_accounts where active and role='staff' limit 1;
 insert into public.lead_hub_leads(customer_name,phone_e164,assigned_id)
 values(marker||' approved','601'||lpad(floor(random()*1000000000)::text,9,'0'),staff_id) returning id into approved;
 insert into public.lead_hub_leads(customer_name,phone_e164,assigned_id)
 values(marker||' detected','601'||lpad(floor(random()*1000000000)::text,9,'0'),staff_id) returning id into detected;
 insert into public.lead_hub_leads(customer_name,phone_e164,assigned_id)
 values(marker||' undated','601'||lpad(floor(random()*1000000000)::text,9,'0'),staff_id) returning id into undated;
 insert into public.lead_hub_leads(customer_name,phone_e164,assigned_id)
 values(marker||' by staff','601'||lpad(floor(random()*1000000000)::text,9,'0'),staff_id) returning id into staff_dated;
 insert into public.lead_hub_leads(customer_name,phone_e164,assigned_id)
 values(marker||' private','601'||lpad(floor(random()*1000000000)::text,9,'0'),admin_id) returning id into unassigned;
 perform public.lead_hub_customer_save_lou(admin_id,approved,'{"issued_on":"2026-11-24"}',gen_random_uuid());
 perform public.lead_hub_customer_save_lou(staff_id,staff_dated,'{"issued_on":"2026-11-23"}',gen_random_uuid());
 update public.lead_hub_customer_profiles set lou_received=true where lead_id=unassigned;
 insert into public.lead_hub_inbox_files(owner_id,uploaded_by,storage_path,original_name,mime_type,byte_size,sha256,source,state,customer_id)
 values(staff_id,staff_id,'qa/'||gen_random_uuid(),'LOU registry.pdf','application/pdf',30,repeat('c',64),'web_upload','assigned',detected)
 returning id into file_id;
 perform public.lead_hub_save_lou_scan(admin_id,file_id,detected,'2026-11-25',null);
 insert into public.lead_hub_inbox_files(owner_id,uploaded_by,storage_path,original_name,mime_type,byte_size,sha256,source,state,customer_id)
 values(staff_id,staff_id,'qa/'||gen_random_uuid(),'LOU undated.png','image/png',30,repeat('d',64),'web_upload','assigned',undated);
 data:=public.lead_hub_lou_registry(admin_id,'all',marker,0);
 assert data->'counts'='{"all":5,"confirmed":1,"detected":2,"undated":2}'::jsonb;
 assert jsonb_array_length(data->'records')=5;
 data:=public.lead_hub_lou_registry(staff_id,'detected',marker,0);
 assert data->'counts'='{"all":4,"confirmed":1,"detected":2,"undated":1}'::jsonb;
 assert data#>>'{records,0,date_source}'='system' and data#>>'{records,1,date_source}'='staff';
 assert data#>>'{records,1,letter_id}' is not null;
 select l.id,l.updated_at into record_id,revision from public.lead_hub_customer_lou l where l.lead_id=staff_dated;
 -- Separate the staff and admin saves when both are recorded in this test transaction.
 update public.lead_hub_customer_events set created_at=now()-interval '1 second'
 where lead_id=staff_dated and event_type='lou_recorded';
 perform public.lead_hub_customer_save_lou(admin_id,staff_dated,
  jsonb_build_object('id',record_id,'expected_updated_at',revision,'issued_on','2026-11-23'),gen_random_uuid());
 data:=public.lead_hub_lou_registry(admin_id,'confirmed',marker,0);
 assert data->'counts'='{"all":5,"confirmed":2,"detected":1,"undated":2}'::jsonb;
 assert jsonb_array_length(data->'records')=2;
 data:=public.lead_hub_lou_registry(admin_id,'all',marker,0,'2026-11-24','2026-11-25');
 assert data->'counts'='{"all":2,"confirmed":1,"detected":1,"undated":0}'::jsonb;
 assert data#>>'{records,0,id}'=detected::text and data#>>'{records,1,id}'=approved::text;
 data:=public.lead_hub_lou_registry(staff_id,'confirmed',marker,0,'2026-11-23','2026-11-23');
 assert data->'counts'='{"all":1,"confirmed":1,"detected":0,"undated":0}'::jsonb;
 assert data#>>'{records,0,id}'=staff_dated::text;
 data:=public.lead_hub_lou_registry(admin_id,'undated',marker,0,'2026-11-01','2026-11-30');
 assert jsonb_array_length(data->'records')=0;
 data:=public.lead_hub_lou_registry(admin_id,'undated',marker,0,null,null);
 assert jsonb_array_length(data->'records')=2;
 assert not has_function_privilege('authenticated','public.lead_hub_lou_registry(uuid,text,text,integer,date,date)','execute');
 assert not has_function_privilege('authenticated','public.lead_hub_lou_registry(uuid,text,text,integer)','execute');
end $$;
rollback;
select 'PASS LOU registry groups system estimates, staff dates, admin confirmations and missing dates with scoped access and inclusive issue-date filters' as verification;
