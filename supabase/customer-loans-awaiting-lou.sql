create or replace function public.lead_hub_customer_loans_awaiting_lou(_actor uuid,_offset integer)
returns jsonb language sql stable security invoker set search_path='' as $$
 with waiting as materialized (
  select l.id,l.customer_name,l.model,p.sales_status,mark.created_at as marked_at
  from public.lead_hub_accounts a
  join public.lead_hub_leads l on a.role='admin' or l.assigned_id=a.id
  join public.lead_hub_customer_profiles p on p.lead_id=l.id
  left join lateral (
   select e.created_at
   from public.lead_hub_customer_events e
   where e.lead_id=l.id and e.event_type='profile_updated'
    and e.details#>>'{after,sales_status}'='bank_submitted'
    and e.details#>>'{before,sales_status}' is distinct from 'bank_submitted'
   order by e.created_at desc,e.id desc
   limit 1
  ) mark on true
  where a.id=_actor and a.active
   and p.sales_status in ('bank_submitted','approved','delivery','on_hold')
   and (p.sales_status='bank_submitted' or mark.created_at is not null)
   and p.delivered_at is null
   and not p.lou_received
   and not exists(select 1 from public.lead_hub_customer_lou x where x.lead_id=l.id)
   and not exists(select 1 from public.lead_hub_lou_scan_candidates q where q.lead_id=l.id)
   and not exists(
    select 1 from public.lead_hub_customer_lou_scans s
    join public.lead_hub_inbox_files f on f.id=s.file_id and f.customer_id=l.id and f.state='assigned'
    where s.lead_id=l.id and s.issued_on is not null
   )
 ), page as (
  select * from waiting order by marked_at nulls last,id offset _offset limit 5
 ), totals as (
  select count(*) as total from waiting
 )
 select jsonb_build_object(
  'total',total,
  'records',coalesce((select jsonb_agg(to_jsonb(p) order by p.marked_at nulls last,p.id) from page p),'[]'::jsonb),
  'next_offset',case when _offset+5<total then _offset+5 end
 ) from totals;
$$;

revoke all on function public.lead_hub_customer_loans_awaiting_lou(uuid,integer) from public,anon,authenticated;
grant execute on function public.lead_hub_customer_loans_awaiting_lou(uuid,integer) to service_role;
