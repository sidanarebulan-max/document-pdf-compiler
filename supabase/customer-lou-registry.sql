create function public.lead_hub_lou_registry(_actor uuid,_status text,_search text,_offset integer,_from date,_to date)
returns jsonb language sql stable security invoker set search_path='' as $$
 with actor as (
  select id,role from public.lead_hub_accounts where id=_actor and active
 ), scoped as materialized (
  select l.id,l.customer_name,l.model,owner.display_name as staff_name,
   coalesce(letter.issued_on,estimate.issued_on) as issued_on,
   case when letter.issued_on is not null then letter.issued_time else estimate.issued_time end as issued_time,
   letter.bank_name,
   case when estimate.issued_on is null or estimate.file_id=letter.file_id or letter.issued_on is not null then letter.id end as letter_id,
   case when letter.issued_on is not null then 'staff' when estimate.issued_on is not null then 'system' end as date_source,
   case when letter.approved then 'confirmed' when coalesce(letter.issued_on,estimate.issued_on) is not null then 'detected' else 'undated' end as status
  from public.lead_hub_leads l
  join actor a on a.role='admin' or a.id=l.assigned_id
  join public.lead_hub_customer_profiles p on p.lead_id=l.id
  left join public.lead_hub_accounts owner on owner.id=l.assigned_id
  left join lateral (
   select x.id,x.file_id,x.issued_on,x.issued_time,x.bank_name,
    (x.issued_on is not null and coalesce(last_save.role='admin',false)) as approved
   from public.lead_hub_customer_lou x
   left join lateral (
    select coalesce(e.details->>'actor_role',saved_by.role) as role
    from public.lead_hub_customer_events e
    left join public.lead_hub_accounts saved_by on saved_by.id=e.actor_id
    where e.lead_id=l.id and e.event_type='lou_recorded' and e.details->>'lou_id'=x.id::text
    order by e.created_at desc,e.id desc limit 1
   ) last_save on true
   where x.lead_id=l.id
   order by approved desc,x.issued_on nulls last,x.issued_time nulls last,x.created_at,x.id
   limit 1
  ) letter on true
  left join lateral (
   select s.file_id,s.issued_on,s.issued_time
   from public.lead_hub_customer_lou_scans s
   join public.lead_hub_inbox_files f on f.id=s.file_id and f.customer_id=l.id and f.state='assigned'
   where s.lead_id=l.id and s.issued_on is not null and letter.issued_on is null
   order by s.issued_on,s.issued_time nulls last,s.file_id
   limit 1
  ) estimate on true
  where (p.lou_received or letter.id is not null or estimate.issued_on is not null
    or exists(select 1 from public.lead_hub_lou_scan_candidates q where q.lead_id=l.id))
   and (_search='' or strpos(lower(l.customer_name),lower(_search))>0 or public.lead_hub_customer_phone_matches(l.id,_search))
 ), period as materialized (
  select * from scoped where public.lead_hub_lou_in_period(issued_on,_from,_to)
 ), matching as materialized (
  select * from period where _status='all' or status=_status
 ), page as (
  select * from matching order by issued_on desc nulls last,issued_time desc nulls last,customer_name,id
  offset _offset limit 50
 )
 select jsonb_build_object(
  'counts',(select jsonb_build_object('all',count(*),'confirmed',count(*) filter(where status='confirmed'),
   'detected',count(*) filter(where status='detected'),'undated',count(*) filter(where status='undated')) from period),
  'records',coalesce((select jsonb_agg(to_jsonb(p) order by issued_on desc nulls last,issued_time desc nulls last,customer_name,id) from page p),'[]'::jsonb),
  'next_offset',case when _offset+50<(select count(*) from matching) then _offset+50 end
 );
$$;
revoke all on function public.lead_hub_lou_registry(uuid,text,text,integer,date,date) from public,anon,authenticated;
grant execute on function public.lead_hub_lou_registry(uuid,text,text,integer,date,date) to service_role;

create or replace function public.lead_hub_lou_registry(_actor uuid,_status text,_search text,_offset integer)
returns jsonb language sql stable security invoker set search_path='' as $$
 select public.lead_hub_lou_registry(_actor,_status,_search,_offset,null::date,null::date);
$$;
revoke all on function public.lead_hub_lou_registry(uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.lead_hub_lou_registry(uuid,text,text,integer) to service_role;
