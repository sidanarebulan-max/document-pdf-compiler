begin;
set local role service_role;
do $$
declare
 actor uuid;
 fixture uuid;
 unknown_fixture uuid;
 file_a uuid;
 file_b uuid;
 marker text:='lou-qa-'||gen_random_uuid();
 result jsonb;
 letters jsonb;
 op uuid:=gen_random_uuid();
 row_a jsonb;
begin
 select id into actor from public.lead_hub_accounts where active order by (role='staff') desc limit 1;
 insert into public.lead_hub_leads(customer_name,phone_e164,assigned_id,created_at)
 values(marker,'601'||lpad(floor(random()*1000000000)::text,9,'0'),actor,'2026-10-15T00:00:00Z') returning id into fixture;
 insert into public.lead_hub_leads(customer_name,phone_e164,assigned_id,created_at)
 values(marker||' legacy','601'||lpad(floor(random()*1000000000)::text,9,'0'),actor,'2026-12-01T00:00:00Z') returning id into unknown_fixture;
 update public.lead_hub_customer_profiles set lou_received=true where lead_id=unknown_fixture;
 insert into public.lead_hub_inbox_files(owner_id,uploaded_by,storage_path,original_name,mime_type,byte_size,sha256,source,state,customer_id,created_at)
 values(actor,actor,'qa/'||gen_random_uuid(),'LOU A.pdf','application/pdf',30,repeat('a',64),'web_upload','assigned',fixture,'2026-12-01 09:10+08')
 returning id into file_a;
 insert into public.lead_hub_inbox_files(owner_id,uploaded_by,storage_path,original_name,mime_type,byte_size,sha256,source,state,customer_id,created_at)
 values(actor,actor,'qa/'||gen_random_uuid(),'LOU B.pdf','application/pdf',30,repeat('b',64),'web_upload','assigned',fixture,'2026-12-03 09:10+08')
 returning id into file_b;
 row_a:=jsonb_build_object('file_id',file_a,'bank_name','Bank A','issued_on','2026-11-30','issued_time','15:42');
 perform public.lead_hub_customer_save_lou(actor,fixture,row_a,op);
 perform public.lead_hub_customer_save_lou(actor,fixture,row_a,op);
 perform public.lead_hub_customer_save_lou(actor,fixture,jsonb_build_object('file_id',file_b,'bank_name','Bank B','issued_on','2026-12-02'),gen_random_uuid());
 letters:=public.lead_hub_customer_get(actor,fixture)->'lou_letters';
 assert jsonb_array_length(letters)=2 and letters->0->>'issued_on'='2026-11-30' and letters->0->>'issued_time'='15:42:00';
 assert (letters->0->>'uploaded_at')::timestamptz='2026-12-01 09:10+08';
 assert letters->1->>'issued_time' is null;
 result:=public.lead_hub_customer_tracking(actor,_search=>marker,_basis=>'activity',_from=>'2026-11-01',_to=>'2026-11-30',_bucket=>'lou');
 assert result->>'total'='1' and result#>>'{insights,stats,lou}'='1' and result#>>'{insights,stats,lou_open}'='1';
 update public.lead_hub_customer_profiles set sales_status='delivered',delivered_at='2026-12-03 00:01+08',lou_received=false where lead_id=fixture;
 result:=public.lead_hub_customer_tracking(actor,_search=>marker,_basis=>'activity',_from=>'2026-11-01',_to=>'2026-11-30',_bucket=>'lou');
 assert result->>'total'='1' and result#>>'{insights,stats,lou}'='1' and result#>>'{insights,stats,lou_open}'='0';
 assert result#>>'{customers,0,sales_status}'='delivered' and result#>>'{customers,0,lou_bank_name}'='Bank A';
 result:=public.lead_hub_customer_tracking(actor,_search=>marker,_basis=>'activity',_from=>'2026-12-03',_to=>'2026-12-03',_bucket=>'delivered');
 assert result->>'total'='1' and result#>>'{insights,stats,lou}'='0' and result#>>'{insights,stats,delivered}'='1';
 result:=public.lead_hub_customer_tracking(actor,_search=>marker,_basis=>'activity',_from=>'2026-11-01',_to=>'2026-12-03');
 assert result#>>'{insights,stats,total}'='2' and result#>>'{insights,stats,lou}'='1' and result#>>'{insights,stats,delivered}'='1';
 result:=public.lead_hub_customer_tracking(actor,_search=>marker,_basis=>'activity',_from=>'2026-11-01',_to=>'2026-11-30',_bucket=>'lou_undated');
 assert result->>'total'='1' and result#>>'{insights,stats,lou_undated}'='1';
 result:=public.lead_hub_customer_tracking(actor,_search=>marker,_basis=>'activity',_bucket=>'lou');
 assert result->>'total'='2';
 perform public.lead_hub_customer_save_lou(actor,unknown_fixture,'{}'::jsonb,gen_random_uuid());
 begin
  perform public.lead_hub_customer_save_lou(actor,unknown_fixture,row_a,gen_random_uuid());
  raise exception 'File accepted for wrong customer';
 exception when insufficient_privilege then null; end;
 begin
  perform public.lead_hub_customer_save_lou(gen_random_uuid(),fixture,row_a,gen_random_uuid());
  raise exception 'Unknown actor accepted';
 exception when insufficient_privilege then null; end;
 assert not has_table_privilege('authenticated','public.lead_hub_customer_lou','select');
end $$;
rollback;
select 'PASS LOU single count, actual issue dates, delivery overlap, undated, original files and access' as verification;
