alter table public.lead_hub_customer_profiles
 drop constraint lead_hub_customer_profiles_sales_status_check,
 add constraint lead_hub_customer_profiles_sales_status_check check (
  sales_status in ('new','contacted','interested','documents','documents_received','bank_submitted',
   'approved','delivery','delivered','on_hold','cancelled')
 );

create or replace function public.lead_hub_customer_sales_timeline(_actor uuid,_lead uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
 if not exists(
  select 1 from public.lead_hub_leads l
  join public.lead_hub_accounts a on a.id=_actor and a.active
  where l.id=_lead and (a.role='admin' or l.assigned_id=a.id)
 ) then raise exception using errcode='42501',message='Customer access denied'; end if;

 return (
  with changes as (
   select e.id,e.created_at as marked_at,
    case when e.event_type='profile_updated'
     and (e.details#>>'{before,sales_status}') is distinct from (e.details#>>'{after,sales_status}')
     then e.details#>>'{after,sales_status}' end as sales_status,
    case when e.event_type='lou_recorded' then true
     when (e.details#>'{before,lou_received}') is distinct from (e.details#>'{after,lou_received}')
     then (e.details#>>'{after,lou_received}')::boolean end as lou_received
   from public.lead_hub_customer_events e
   where e.lead_id=_lead and e.event_type in ('profile_updated','lou_recorded')
  )
  select coalesce(jsonb_agg(jsonb_build_object('marked_at',marked_at,'sales_status',sales_status,'lou_received',lou_received)
   order by marked_at,id),'[]'::jsonb)
  from changes where sales_status is not null or lou_received is not null
 );
end;$$;

revoke all on function public.lead_hub_customer_sales_timeline(uuid,uuid) from public,anon,authenticated;
grant execute on function public.lead_hub_customer_sales_timeline(uuid,uuid) to service_role;
