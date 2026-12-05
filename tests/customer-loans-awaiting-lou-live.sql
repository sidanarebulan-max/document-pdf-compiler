begin;
set local role service_role;

do $$
declare
 admin_id uuid;
 staff_id uuid;
 lead_ids uuid[] := '{}';
 lead_id uuid;
 n integer;
 expected_mark timestamptz := '2000-01-03 08:30+08';
 result jsonb;
 entry jsonb;
begin
 select id into strict admin_id from public.lead_hub_accounts where active and role='admin' limit 1;
 select id into strict staff_id from public.lead_hub_accounts where active and role='staff' limit 1;
 for n in 1..8 loop
  insert into public.lead_hub_leads(customer_name,phone_e164,assigned_id)
  values('Loan queue QA','601'||lpad(floor(random()*1000000000)::text,9,'0'),case when n=8 then admin_id else staff_id end)
  returning id into lead_id;
  lead_ids:=array_append(lead_ids,lead_id);
  update public.lead_hub_customer_profiles set sales_status='bank_submitted' where lead_hub_customer_profiles.lead_id=lead_ids[n];
  insert into public.lead_hub_customer_events(lead_id,actor_id,actor_name,actor_code,event_type,details,created_at)
  values(lead_id,staff_id,'QA','QA','profile_updated',
   '{"before":{"sales_status":"documents"},"after":{"sales_status":"bank_submitted"}}',expected_mark+make_interval(days=>n-1));
 end loop;

 insert into public.lead_hub_customer_events(lead_id,actor_id,actor_name,actor_code,event_type,details,created_at)
 values(lead_ids[1],staff_id,'QA','QA','profile_updated',
  '{"before":{"sales_status":"bank_submitted"},"after":{"sales_status":"bank_submitted"}}',now());
 update public.lead_hub_customer_profiles p set sales_status='approved' where p.lead_id=lead_ids[1];
 result:=public.lead_hub_customer_loans_awaiting_lou(staff_id,0);
 entry:=result#>'{records,0}';
 assert entry->>'id'=lead_ids[1]::text, 'Longest wait should be first';
 assert (entry->>'marked_at')::timestamptz=expected_mark, 'Editing unrelated profile fields reset the loan timestamp';
 assert result->>'next_offset'='5', 'More than five cases should have a next page';
 result:=public.lead_hub_customer_loans_awaiting_lou(staff_id,5);
 assert exists(select 1 from jsonb_array_elements(result->'records') r where r->>'id'=lead_ids[7]::text);
 assert not exists(select 1 from jsonb_array_elements(result->'records') r where r->>'id'=lead_ids[8]::text);
 result:=public.lead_hub_customer_loans_awaiting_lou(admin_id,5);
 assert exists(select 1 from jsonb_array_elements(result->'records') r where r->>'id'=lead_ids[8]::text);

 perform public.lead_hub_customer_save_lou(staff_id,lead_ids[1],'{}',gen_random_uuid());
 update public.lead_hub_customer_profiles p set sales_status='cancelled' where p.lead_id=lead_ids[2];
 update public.lead_hub_customer_profiles p set sales_status='delivered' where p.lead_id=lead_ids[3];
 result:=public.lead_hub_customer_loans_awaiting_lou(staff_id,0);
 assert not exists(select 1 from jsonb_array_elements(result->'records') r
  where r->>'id'=any(array[lead_ids[1]::text,lead_ids[2]::text,lead_ids[3]::text]));
 assert result#>>'{records,0,id}'=lead_ids[4]::text;
 assert not has_function_privilege('authenticated','public.lead_hub_customer_loans_awaiting_lou(uuid,integer)','execute');
end $$;

rollback;
select 'PASS loan queue mark timestamp, oldest-first paging, access scope and removal after LOU' as verification;
