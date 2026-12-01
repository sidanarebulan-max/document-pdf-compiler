begin;
set local role service_role;
do $$
declare
 actor uuid;
 fixture uuid;
 file_a uuid;
 file_b uuid;
 undated uuid;
 outsider uuid;
 marker text:='lou-estimate-qa-'||gen_random_uuid();
 result jsonb;
begin
 select id into actor from public.lead_hub_accounts where active order by (role='staff') desc limit 1;
 insert into public.lead_hub_leads(customer_name,phone_e164,assigned_id,created_at)
 values(marker,'601'||lpad(floor(random()*1000000000)::text,9,'0'),actor,'2026-10-15T00:00:00Z') returning id into fixture;
 insert into public.lead_hub_inbox_files(owner_id,uploaded_by,storage_path,original_name,mime_type,byte_size,sha256,source,state,customer_id,created_at)
 values(actor,actor,'qa/'||gen_random_uuid(),'LOU A.pdf','application/pdf',30,repeat('a',64),'web_upload','assigned',fixture,'2026-12-01 09:10+08')
 returning id into file_a;
 insert into public.lead_hub_inbox_files(owner_id,uploaded_by,storage_path,original_name,mime_type,byte_size,sha256,source,state,customer_id,created_at)
 values(actor,actor,'qa/'||gen_random_uuid(),'LOU B.txt','text/plain',30,repeat('b',64),'web_upload','assigned',fixture,'2026-12-03 09:10+08')
 returning id into file_b;
 assert (select count(*) from public.lead_hub_lou_scan_queue(actor) where lead_id=fixture)=2;
 assert not exists(select 1 from public.lead_hub_lou_scan_queue(gen_random_uuid()) where lead_id=fixture);
 perform public.lead_hub_save_lou_scan(actor,file_a,fixture,null,null);
 assert exists(select 1 from public.lead_hub_lou_scan_queue(actor) where file_id=file_a and can_retry);
 perform public.lead_hub_save_lou_scan(actor,file_a,fixture,'2026-11-30','15:42');
 perform public.lead_hub_save_lou_scan(actor,file_b,fixture,(now() at time zone 'Asia/Kuala_Lumpur')::date+1,'15:42');
 assert exists(select 1 from public.lead_hub_lou_scan_queue(actor) where file_id=file_b and can_retry);
 perform public.lead_hub_save_lou_scan(actor,file_b,fixture,'2026-11-29',null);
 perform public.lead_hub_save_lou_scan(actor,file_a,fixture,null,null);
 assert jsonb_array_length(public.lead_hub_customer_get(actor,fixture)->'lou_estimates')=2;
 assert not exists(select 1 from public.lead_hub_customer_lou where lead_id=fixture);
 result:=public.lead_hub_customer_tracking(actor,_search=>marker,_basis=>'activity',_from=>'2026-11-01',_to=>'2026-11-30',_bucket=>'lou_estimated');
 assert result->>'total'='1' and result#>>'{insights,stats,lou}'='1' and result#>>'{insights,stats,lou_estimated}'='1';
 assert result#>>'{insights,stats,lou_confirmed}'='0' and result#>>'{customers,0,lou_estimated}'='true';
 assert result#>>'{customers,0,lou_issued_on}'='2026-11-29';
 begin
  perform public.lead_hub_save_lou_scan(gen_random_uuid(),file_a,fixture,'2026-11-30',null);
  raise exception 'Unknown actor accepted';
 exception when insufficient_privilege then null; end;
 perform public.lead_hub_customer_save_lou(actor,fixture,jsonb_build_object('file_id',file_a,'issued_on','2026-12-01'),gen_random_uuid());
 result:=public.lead_hub_customer_tracking(actor,_search=>marker,_basis=>'activity',_from=>'2026-11-01',_to=>'2026-11-30',_bucket=>'lou');
 assert result->>'total'='0';
 result:=public.lead_hub_customer_tracking(actor,_search=>marker,_basis=>'activity',_from=>'2026-12-01',_to=>'2026-12-31',_bucket=>'lou');
 assert result->>'total'='1' and result#>>'{insights,stats,lou_confirmed}'='1' and result#>>'{insights,stats,lou_estimated}'='0';
 assert result#>>'{customers,0,lou_issued_on}'='2026-12-01';
 assert not exists(select 1 from public.lead_hub_lou_scan_queue(actor) where lead_id=fixture);
 insert into public.lead_hub_leads(customer_name,phone_e164,assigned_id,created_at)
 values(marker||' no date','601'||lpad(floor(random()*1000000000)::text,9,'0'),actor,'2026-10-15T00:00:00Z') returning id into undated;
 update public.lead_hub_customer_profiles set lou_received=true where lead_id=undated;
 result:=public.lead_hub_customer_tracking(actor,_search=>marker,_basis=>'delivered',_from=>'2026-12-01',_to=>'2026-12-01',_bucket=>'lou_review');
 assert result->>'total'='1' and result#>>'{insights,stats,lou_review}'='1';
 assert result#>>'{customers,0,id}'=undated::text;
 update public.lead_hub_customer_lou set issued_on=null where lead_id=fixture;
 result:=public.lead_hub_customer_tracking(actor,_search=>marker,_basis=>'delivered',_from=>'2026-12-01',_to=>'2026-12-01',_bucket=>'lou_review');
 assert result->>'total'='2' and result#>>'{insights,stats,lou_review}'='2';
 assert jsonb_path_exists(result,'$.customers[*] ? (@.lou_estimated == true)');
 select id into outsider from public.lead_hub_accounts where active and role='staff' and id<>actor limit 1;
 if outsider is not null then
  result:=public.lead_hub_customer_tracking(outsider,_search=>marker,_bucket=>'lou_review');
  assert result->>'total'='0' and result#>>'{insights,stats,lou_review}'='0';
 end if;
 assert not has_table_privilege('authenticated','public.lead_hub_lou_scan_candidates','select');
end $$;
rollback;
select 'PASS estimate counted once, month from document, access scoped, confirmation overrides, pending review includes both kinds across all dates, and no stale downgrade' as verification;
