begin;
set local role service_role;

do $$
declare
 owner_id uuid;
 admin_id uuid;
 customer_id uuid;
 phase text;
 payload jsonb;
 marked jsonb;
 operation uuid;
 event_number integer:=0;
begin
 select id into strict owner_id from public.lead_hub_accounts where active and role='staff' limit 1;
 select id into strict admin_id from public.lead_hub_accounts where active and role='admin' limit 1;
 insert into public.lead_hub_leads(customer_name,phone_e164,assigned_id)
 values('Sales timeline QA','601'||lpad(floor(random()*1000000000)::text,9,'0'),owner_id)
 returning id into customer_id;

 foreach phase in array array['documents_received','documents_received','bank_submitted','bank_submitted','delivered'] loop
  event_number:=event_number+1;
  operation:=gen_random_uuid();
  select to_jsonb(p)||jsonb_build_object('customer_name',l.customer_name,'model',l.model,
   'sales_status',phase,'lou_received',event_number>=4,'expected_revision',p.revision,'expected_lead_updated_at',l.updated_at)
  into payload from public.lead_hub_customer_profiles p join public.lead_hub_leads l on l.id=p.lead_id
  where l.id=customer_id;
  perform public.lead_hub_customer_write(owner_id,customer_id,'save_profile',payload,operation);
  update public.lead_hub_customer_events set created_at='2026-11-27 08:00+08'::timestamptz+make_interval(mins=>event_number)
  where lead_id=customer_id and operation_id=operation;
 end loop;

 marked:=public.lead_hub_customer_sales_timeline(owner_id,customer_id);
 assert jsonb_array_length(marked)=4,'same-status saves should not create a new timer';
 assert marked#>>'{0,sales_status}'='documents_received';
 assert marked#>>'{1,sales_status}'='bank_submitted';
 assert (marked#>>'{1,marked_at}')::timestamptz='2026-11-27 08:03+08'::timestamptz;
 assert marked#>>'{2,sales_status}' is null and (marked#>>'{2,lou_received}')::boolean;
 assert marked#>>'{3,sales_status}'='delivered';
 assert marked=public.lead_hub_customer_sales_timeline(admin_id,customer_id);
 assert not has_function_privilege('authenticated','public.lead_hub_customer_sales_timeline(uuid,uuid)','execute');
 begin
  perform public.lead_hub_customer_sales_timeline(gen_random_uuid(),customer_id);
  raise exception 'non-owner query succeeded';
 exception when insufficient_privilege then null;
 end;
end $$;

rollback;
select 'PASS saved stages, independent LOU marks, timestamps, same-status saves and access controls' as verification;
