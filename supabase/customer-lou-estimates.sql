create table public.lead_hub_customer_lou_scans (
 file_id uuid primary key references public.lead_hub_inbox_files(id) on delete cascade,
 lead_id uuid not null references public.lead_hub_leads(id) on delete cascade,
 issued_on date check (issued_on between '2000-01-01' and '2100-12-31'),
 issued_time time check (issued_time is null or (issued_on is not null and issued_time<'24:00')),
 scanned_at timestamptz not null default clock_timestamp()
);
create index lead_hub_customer_lou_scans_lead on public.lead_hub_customer_lou_scans(lead_id,issued_on);
alter table public.lead_hub_customer_lou_scans enable row level security;
revoke all on public.lead_hub_customer_lou_scans from public,anon,authenticated;
grant select,insert,update on public.lead_hub_customer_lou_scans to service_role;

-- Only recognizable LOU filenames and documents already linked as LOU are candidates.
create view public.lead_hub_lou_scan_candidates with (security_invoker=true) as
select f.id as file_id,f.customer_id as lead_id,l.assigned_id,f.storage_path,f.mime_type,f.byte_size
from public.lead_hub_inbox_files f
join public.lead_hub_leads l on l.id=f.customer_id
where f.state='assigned' and f.byte_size<=20971520
 and f.original_name~*'\.(pdf|jpe?g|png|webp|heic|heif|docx|xlsx|xls|txt)$'
 and (f.original_name~*'(^|[^a-z])l[ ._-]*o[ ._-]*u([^a-z]|$)|letter[ _-]+of[ _-]+undertaking|surat[ _-]+aku[ _-]*janji'
  or exists(select 1 from public.lead_hub_customer_lou x where x.lead_id=l.id and x.file_id=f.id))
 and not exists(select 1 from public.lead_hub_customer_lou x where x.lead_id=l.id and x.issued_on is not null);
revoke all on public.lead_hub_lou_scan_candidates from public,anon,authenticated;
grant select on public.lead_hub_lou_scan_candidates to service_role;

create function public.lead_hub_lou_scan_queue(_actor uuid)
returns table(file_id uuid,lead_id uuid,can_retry boolean)
language sql stable security invoker set search_path='' as $$
 select q.file_id,q.lead_id,s.file_id is not null as can_retry
 from public.lead_hub_lou_scan_candidates q
 join public.lead_hub_accounts a on a.id=_actor and a.active and (a.role='admin' or a.id=q.assigned_id)
 left join public.lead_hub_customer_lou_scans s on s.file_id=q.file_id and s.lead_id=q.lead_id
 where s.issued_on is null
 order by s.file_id is not null,q.lead_id,q.file_id;
$$;

create function public.lead_hub_save_lou_scan(_actor uuid,_file uuid,_lead uuid,_date date,_time time)
returns void language plpgsql security invoker set search_path='' as $$
begin
 -- Serialize against LOU confirmation and profile reassignment.
 perform l.id from public.lead_hub_leads l
 join public.lead_hub_accounts a on a.id=_actor and a.active and (a.role='admin' or l.assigned_id=a.id)
 where l.id=_lead for update of l;
 if not found then raise exception using errcode='42501',message='Customer access denied'; end if;
 perform id from public.lead_hub_inbox_files where id=_file and customer_id=_lead and state='assigned' for update;
 if not found then raise exception using errcode='42501',message='LOU file access denied'; end if;
 if exists(select 1 from public.lead_hub_customer_lou where lead_id=_lead and issued_on is not null) then return; end if;
 if not exists(select 1 from public.lead_hub_lou_scan_candidates where file_id=_file and lead_id=_lead) then
  raise exception using errcode='42501',message='LOU file access denied';
 end if;
 if _date>(now() at time zone 'Asia/Kuala_Lumpur')::date then _date:=null; _time:=null; end if;
 insert into public.lead_hub_customer_lou_scans as s(file_id,lead_id,issued_on,issued_time)
 values(_file,_lead,_date,_time)
 on conflict(file_id) do update set lead_id=excluded.lead_id,issued_on=excluded.issued_on,
  issued_time=excluded.issued_time,scanned_at=clock_timestamp()
 where s.lead_id<>excluded.lead_id or s.issued_on is null;
end;$$;
revoke all on function public.lead_hub_lou_scan_queue(uuid),public.lead_hub_save_lou_scan(uuid,uuid,uuid,date,time) from public,anon,authenticated;
grant execute on function public.lead_hub_lou_scan_queue(uuid),public.lead_hub_save_lou_scan(uuid,uuid,uuid,date,time) to service_role;

create or replace function public.lead_hub_customer_get(_actor uuid,_lead uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare l public.lead_hub_leads%rowtype; result jsonb;
begin
 select * into l from public.lead_hub_leads where id=_lead;
 if not found or not exists(select 1 from public.lead_hub_accounts a where a.id=_actor and a.active and (a.role='admin' or l.assigned_id=_actor)) then raise exception using errcode='42501',message='Customer access denied'; end if;
 select jsonb_build_object('lead',to_jsonb(l)-'created_by','profile',to_jsonb(p),
 'additional_phones',public.lead_hub_customer_additional_phones(l.id,l.phone_e164),
 'tracking',jsonb_build_object(
  'updated_at',greatest(l.updated_at,p.updated_at,last_event.created_at),
  'updated_by',case when last_event.created_at>=greatest(l.updated_at,p.updated_at) then last_event.actor_name end),
 'staff',(select jsonb_build_object('id',id,'display_name',display_name,'staff_code',staff_code) from public.lead_hub_accounts where id=l.assigned_id),
 'lou_letters',coalesce((select jsonb_agg(to_jsonb(c) order by c.issued_on nulls last,c.issued_time nulls last,c.created_at,c.id) from (
  select x.id,case when f.customer_id=l.id then f.id end as file_id,
   case when f.customer_id=l.id then f.original_name end as file_name,x.bank_name,x.issued_on,x.issued_time,x.uploaded_at,x.created_at,x.updated_at
  from public.lead_hub_customer_lou x left join public.lead_hub_inbox_files f on f.id=x.file_id where x.lead_id=l.id
 ) c),'[]'::jsonb),
 'lou_estimates',coalesce((select jsonb_agg(jsonb_build_object('file_id',s.file_id,'file_name',f.original_name,
  'issued_on',s.issued_on,'issued_time',s.issued_time) order by s.issued_on,s.issued_time nulls last,s.file_id)
  from public.lead_hub_customer_lou_scans s join public.lead_hub_inbox_files f
  on f.id=s.file_id and f.customer_id=_lead and f.state='assigned'
  where s.lead_id=_lead and s.issued_on is not null),'[]'::jsonb),
 'files',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (select id,customer_id,original_name,mime_type,byte_size,party,category,created_at from public.lead_hub_inbox_files where customer_id=_lead and state<>'uploading') x),'[]'::jsonb),
 'banks',coalesce((select jsonb_agg(to_jsonb(b) order by b.updated_at desc) from public.lead_hub_customer_banks b where b.lead_id=_lead),'[]'::jsonb),
 'checklist',coalesce((select jsonb_agg(to_jsonb(c)) from public.lead_hub_customer_checklist c where c.lead_id=_lead),'[]'::jsonb),
 'notes',coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at desc) from (select id,actor_name,actor_code,details,created_at from public.lead_hub_customer_events where lead_id=_lead and event_type='note_added' order by created_at desc,id desc limit 100) n),'[]'::jsonb)) into result
 from public.lead_hub_customer_profiles p
 left join lateral (
  select e.created_at,e.actor_name from public.lead_hub_customer_events e where e.lead_id=l.id
  order by e.created_at desc,e.id desc limit 1
 ) last_event on true where p.lead_id=_lead;
 return result;
end;$$;

create or replace function public.lead_hub_customer_tracking(
 _actor uuid,_from date default null,_to date default null,_group text default 'day',
 _search text default '',_status text default '',_model text default null,_staff uuid default null,
 _variant text default null,_colour text default null,_bucket text default '',_offset integer default 0,
 _basis text default 'received',_bank text default '',_bank_status text default '',
 _bank_from date default null,_bank_to date default null,_follow text default ''
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb;
begin
 if not exists(select 1 from public.lead_hub_accounts where id=_actor and active) then raise exception using errcode='42501',message='Account unavailable'; end if;
 if _group not in ('day','week','month') or _bucket not in ('','lou','lou_review','lou_estimated','lou_undated','delivered','pending','trade_in')
  or _basis not in ('activity','received','created','updated','delivered') or _offset<0 or _offset>1000000000 or (_from is not null and _to is not null and _from>_to)
 then raise exception 'Invalid dashboard filters'; end if;
 with actor as materialized (
  select id,role from public.lead_hub_accounts where id=_actor and active
 ), scoped as materialized (
  select l.id,l.customer_name,l.phone_e164,coalesce(trim(l.model),'') as model,l.source,l.assigned_id,l.follow_up_at,l.created_at,
   greatest(l.updated_at,p.updated_at,last_event.created_at) as updated_at,
   p.lead_received_at,p.delivered_at,case when last_event.created_at>=greatest(l.updated_at,p.updated_at) then last_event.actor_name end as updated_by,
   case when (p.follow_up_due_at at time zone 'Asia/Kuala_Lumpur')::date=l.follow_up_at then p.follow_up_due_at end as follow_up_due_at,p.sales_status,p.variant,p.colour,p.next_action,(p.lou_received or lou.id is not null or estimate.issued_on is not null) as lou_received,p.trade_in,
   coalesce(lou.issued_on,estimate.issued_on) as lou_issued_on,
   case when lou.issued_on is not null then lou.issued_time else estimate.issued_time end as lou_issued_time,
   lou.bank_name as lou_bank_name,(lou.issued_on is null and estimate.issued_on is not null) as lou_estimated,
   coalesce(lower(regexp_replace(trim(p.variant),'\s+',' ','g')),'') as variant_key,
   coalesce(lower(regexp_replace(trim(p.colour),'\s+',' ','g')),'') as colour_key,
   s.display_name as staff_name,s.staff_code,
   case when p.sales_status in ('on_hold','cancelled') then 'inactive'
    when p.sales_status='delivered' then 'delivered'
    when p.lou_received or lou.id is not null or estimate.issued_on is not null then 'lou' else 'pending' end as outcome
  from public.lead_hub_leads l join public.lead_hub_customer_profiles p on p.lead_id=l.id
   left join public.lead_hub_accounts s on s.id=l.assigned_id
   join actor a on a.role='admin' or l.assigned_id=a.id
   left join lateral (
    select x.id,x.issued_on,x.issued_time,x.bank_name from public.lead_hub_customer_lou x where x.lead_id=l.id
    order by x.issued_on nulls last,x.issued_time nulls last,x.created_at,x.id limit 1
   ) lou on true
   left join lateral (
    select x.issued_on,x.issued_time from public.lead_hub_customer_lou_scans x
    join public.lead_hub_inbox_files f on f.id=x.file_id and f.customer_id=l.id and f.state='assigned'
    where x.lead_id=l.id and x.issued_on is not null and lou.issued_on is null
    order by x.issued_on,x.issued_time nulls last,x.file_id limit 1
   ) estimate on true
   left join lateral (
    select e.actor_name,e.created_at from public.lead_hub_customer_events e where e.lead_id=l.id
    order by e.created_at desc,e.id desc limit 1
   ) last_event on true
 ), dated as (
  select *,case _basis when 'created' then created_at when 'updated' then updated_at
    when 'delivered' then delivered_at else coalesce(lead_received_at,created_at) end as filter_at
  from scoped
 ), banks as materialized (
  select b.* from public.lead_hub_customer_banks b join scoped s on s.id=b.lead_id
 ), reminders as materialized (
  select s.id,s.customer_name,s.staff_name,null::uuid as bank_id,null::text as bank_name,s.next_action,
   s.follow_up_at as due_date,s.follow_up_due_at as due_at,
   coalesce(s.follow_up_due_at,((s.follow_up_at+1)::timestamp at time zone 'Asia/Kuala_Lumpur')) as sort_at
  from scoped s where s.follow_up_at is not null
  union all
  select s.id,s.customer_name,s.staff_name,b.id,b.bank_name,b.next_action,(b.follow_up_due_at at time zone 'Asia/Kuala_Lumpur')::date,
   b.follow_up_due_at,b.follow_up_due_at
  from banks b join scoped s on s.id=b.lead_id where b.follow_up_due_at is not null
 ), due as materialized (
  select *,case when sort_at<=now() then 'overdue' when due_date=(now() at time zone 'Asia/Kuala_Lumpur')::date then 'today' else 'upcoming' end as urgency
  from reminders
 ), matched_all_dates as materialized (
  select d.*,(_basis<>'delivered' or (d.delivered_at is not null and d.sales_status='delivered')) as basis_matches,
   public.lead_hub_lou_in_period((filter_at at time zone 'Asia/Kuala_Lumpur')::date,_from,_to) as lead_in_period,
   lou_received and (_basis='activity' or public.lead_hub_lou_in_period((filter_at at time zone 'Asia/Kuala_Lumpur')::date,_from,_to))
    and (case when lou_issued_on is null then _from is null and _to is null
     when _basis='activity' then public.lead_hub_lou_in_period(lou_issued_on,_from,_to) else true end) as lou_in_period,
   sales_status='delivered' and public.lead_hub_lou_in_period(
    ((case when _basis='activity' then delivered_at else filter_at end) at time zone 'Asia/Kuala_Lumpur')::date,_from,_to) as delivery_in_period
  from dated d where
   (_status='' or sales_status=_status) and (_model is null or model=_model) and (_staff is null or assigned_id=_staff)
   and (_variant is null or variant_key=_variant) and (_colour is null or colour_key=_colour)
   and (case when _bank_status='not_submitted' then not exists(select 1 from banks b where b.lead_id=d.id and (b.submitted_at is not null or b.status in ('submitted','review','documents','approved','rejected')) and (_bank='' or lower(trim(b.bank_name))=_bank))
    when _bank<>'' or _bank_status<>'' or _bank_from is not null or _bank_to is not null then exists(
      select 1 from banks b where b.lead_id=d.id and (_bank='' or lower(trim(b.bank_name))=_bank)
       and (_bank_status='' or b.status=_bank_status) and (_bank_from is null or b.submitted_at>=_bank_from) and (_bank_to is null or b.submitted_at<=_bank_to))
    else true end)
   and (case _follow
    when 'today' then exists(select 1 from due r where r.id=d.id and r.due_date=(now() at time zone 'Asia/Kuala_Lumpur')::date)
    when 'overdue' then exists(select 1 from due r where r.id=d.id and r.urgency='overdue')
    when 'no_action' then trim(d.next_action)=''
    when 'missing_vehicle' then d.model='' or d.variant_key='' or d.colour_key=''
    when 'mine' then d.assigned_id=_actor
    else true end)
   and (_search='' or strpos(lower(customer_name),lower(_search))>0 or public.lead_hub_customer_phone_matches(d.id,_search))
 ), matched as materialized (
  select * from matched_all_dates where basis_matches
 ), base as materialized (
  select * from matched where lead_in_period or lou_in_period or delivery_in_period
 ), filtered as materialized (
  select * from matched_all_dates where (_bucket='lou_review' or basis_matches) and case _bucket
   when 'lou_review' then lou_received and (lou_estimated or lou_issued_on is null)
   when 'lou' then lou_in_period
   when 'lou_estimated' then lou_in_period and lou_estimated
   when 'lou_undated' then lou_received and lou_issued_on is null
   when 'delivered' then delivery_in_period
   when 'pending' then lead_in_period and outcome='pending'
   when 'trade_in' then lead_in_period and trade_in
   else lead_in_period or lou_in_period or delivery_in_period end
 ), page as (
  select f.id,f.customer_name,f.phone_e164,f.model,f.source,f.assigned_id,f.staff_name,f.staff_code,f.sales_status,f.variant,f.colour,f.next_action,f.follow_up_at,f.follow_up_due_at,f.created_at,f.updated_at,f.updated_by,
   (select count(*) from banks b where b.lead_id=f.id) as bank_count,
   (select count(*) from banks b where b.lead_id=f.id and b.status in ('submitted','review','documents')) as bank_processing,
   (select count(*) from banks b where b.lead_id=f.id and b.status='approved') as bank_approved,
   f.lou_received,f.lou_issued_on,f.lou_issued_time,f.lou_bank_name,f.lou_estimated,f.trade_in,f.outcome,
   (select count(*) from public.lead_hub_inbox_files d where d.customer_id=f.id and d.state<>'uploading') as doc_count
  from filtered f order by case when _bucket in ('lou','lou_estimated') then f.lou_issued_on end desc nulls last,
   case when _bucket in ('lou','lou_estimated') then f.lou_issued_time end desc nulls last,f.updated_at desc,f.id offset _offset limit 50
 ), vehicle_groups as (
  select model,variant_key as variant,coalesce(nullif(model,''),'Model belum dipilih')||' · '||coalesce(nullif(initcap(variant_key),''),'Varian belum diisi') as label,count(*) as value from filtered group by model,variant_key
 ), colour_groups as (
  select colour_key as key,coalesce(nullif(initcap(colour_key),''),'Belum diisi') as label,count(*) as value from filtered group by colour_key
 ), status_groups as (
  select sales_status as label,count(*) as value from filtered group by sales_status
 ), trend_events as (
  select id,(filter_at at time zone 'Asia/Kuala_Lumpur')::date as event_on,false as lou,false as delivered,
   outcome='pending' as pending,trade_in from filtered where lead_in_period
  union all
  select id,case when _basis='activity' then lou_issued_on else (filter_at at time zone 'Asia/Kuala_Lumpur')::date end,
   true,false,false,false from filtered where lou_in_period
  union all
  select id,((case when _basis='activity' then delivered_at else filter_at end) at time zone 'Asia/Kuala_Lumpur')::date,
   false,true,false,false from filtered where delivery_in_period
 ), trend_groups as (
  select date_trunc(_group,event_on::timestamp)::date as bucket,count(distinct id) as total,
   count(*) filter(where lou) as lou,count(*) filter(where delivered) as delivered,
   count(*) filter(where pending) as pending,count(*) filter(where trade_in) as trade_in
  from trend_events where event_on is not null group by 1
 ), counts as (
  select count(*) as total,count(*) filter(where lou_in_period) as lou,
   count(*) filter(where lou_in_period and lou_issued_on is not null and not lou_estimated) as lou_confirmed,
   count(*) filter(where lou_in_period and lou_estimated) as lou_estimated,
   count(*) filter(where lou_in_period and sales_status not in ('delivered','on_hold','cancelled')) as lou_open,
   (select count(*) from matched where lou_received and lou_issued_on is null) as lou_undated,
   (select count(*) from matched_all_dates where lou_received and (lou_estimated or lou_issued_on is null)) as lou_review,
   count(*) filter(where delivery_in_period) as delivered,
   count(*) filter(where lead_in_period and outcome='pending') as pending,
   count(*) filter(where lead_in_period and trade_in) as trade_in,
   count(*) filter(where sales_status='on_hold') as on_hold,count(*) filter(where sales_status='cancelled') as cancelled from base
 )
 select jsonb_build_object(
  'total',(select count(*) from filtered),
  'customers',coalesce((select jsonb_agg(to_jsonb(p) order by case when _bucket in ('lou','lou_estimated') then p.lou_issued_on end desc nulls last,
    case when _bucket in ('lou','lou_estimated') then p.lou_issued_time end desc nulls last,p.updated_at desc,p.id) from page p),'[]'::jsonb),
  'next_offset',case when _offset+50<(select count(*) from filtered) then _offset+50 else null end,
  'insights',jsonb_build_object(
   'stats',(select to_jsonb(c) from counts c),'total',(select count(*) from filtered),
   'vehicles',coalesce((select jsonb_agg(to_jsonb(v) order by v.value desc,v.label) from vehicle_groups v),'[]'::jsonb),
   'colours',coalesce((select jsonb_agg(to_jsonb(c) order by c.value desc,c.label) from colour_groups c),'[]'::jsonb),
   'statuses',coalesce((select jsonb_agg(to_jsonb(s) order by s.value desc,s.label) from status_groups s),'[]'::jsonb),
   'trend',coalesce((select jsonb_agg(to_jsonb(t) order by t.bucket) from trend_groups t),'[]'::jsonb),
   'generated_at',now(),'basis',_basis,'timezone','Asia/Kuala_Lumpur'),
  'reminders',jsonb_build_object(
   'overdue',(select count(*) from due where urgency='overdue'),
   'today',(select count(*) from due where due_date=(now() at time zone 'Asia/Kuala_Lumpur')::date),
   'items',coalesce((select jsonb_agg(to_jsonb(r) order by r.sort_at,r.id,r.bank_id) from
    (select * from due where urgency in ('overdue','today') order by sort_at,id,bank_id limit 50) r),'[]'::jsonb)),
  'options',jsonb_build_object(
   'banks',coalesce((select jsonb_agg(jsonb_build_object('value',k,'label',label) order by k)
    from (select lower(trim(bank_name)) k,min(bank_name) label from banks group by 1) names),'[]'::jsonb),
   'models',coalesce((select jsonb_agg(jsonb_build_object('model',m.model) order by m.model) from (select distinct model from scoped) m),'[]'::jsonb),
   'variants',coalesce((select jsonb_agg(jsonb_build_object('value',v.variant_key,'label',coalesce(nullif(initcap(v.variant_key),''),'Varian belum diisi')) order by v.variant_key) from (select distinct variant_key from scoped where _model is null or model=_model) v),'[]'::jsonb),
   'colours',coalesce((select jsonb_agg(jsonb_build_object('value',c.colour_key,'label',coalesce(nullif(initcap(c.colour_key),''),'Belum diisi')) order by c.colour_key) from (select distinct colour_key from scoped) c),'[]'::jsonb),
   'staff',case when exists(select 1 from public.lead_hub_accounts where id=_actor and active and role='admin')
    then coalesce((select jsonb_agg(jsonb_build_object('id',id,'display_name',display_name,'staff_code',staff_code) order by display_name) from public.lead_hub_accounts where active),'[]'::jsonb) else '[]'::jsonb end
  )
 ) into result;
 return result;
end;$$;
