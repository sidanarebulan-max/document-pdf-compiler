create or replace function public.lead_hub_customer_directory_sales_timing(_actor uuid,_leads uuid[])
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_object_agg(l.id,jsonb_build_object(
  'created_at',l.created_at,
  'lead_received_at',p.lead_received_at,
  'delivered_at',p.delivered_at,
  'sales_status',p.sales_status,
  'lou_received',p.lou_received,
  'first_lou_saved_at',(
   select min(letter.created_at) from public.lead_hub_customer_lou letter where letter.lead_id=l.id
  ),
  'events',public.lead_hub_customer_sales_timeline(_actor,l.id)
 )),'{}'::jsonb)
 from public.lead_hub_leads l
 join public.lead_hub_customer_profiles p on p.lead_id=l.id
 join public.lead_hub_accounts a on a.id=_actor and a.active and (a.role='admin' or l.assigned_id=a.id)
 where l.id=any(_leads) and cardinality(_leads)<=50;
$$;

revoke all on function public.lead_hub_customer_directory_sales_timing(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.lead_hub_customer_directory_sales_timing(uuid,uuid[]) to service_role;
