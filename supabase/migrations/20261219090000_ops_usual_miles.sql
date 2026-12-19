-- Usual miles from home (2026-12-19). People who leave from the same place share a
-- home_group; anyone without one is on their own. For each exact set of machines, the
-- "usual" mileage is the miles on the first trip that group logged for that set.
-- The Log form prefills miles from it; the person can still change the number.

alter table public.ops_members add column if not exists home_group text;
comment on column public.ops_members.home_group is
  'Members who start trips from the same place share this value (usual miles are shared).';

-- Jordan and Abbey leave from the same apartment. Jacob leaves from his own house.
update public.ops_members set home_group = 'apartment'
where display_name in ('Jordan', 'Abbey') and home_group is null;

create or replace function public.ops_usual_miles()
returns table (machine_ids uuid[], miles numeric, trip_date date)
language sql stable security definer set search_path = public as $$
  with grp as (
    select coalesce(home_group, id::text) as g from ops_members where id = ops_member_id()
  ), trips as (
    select t.id, t.trip_date, t.created_at, t.miles,
           array_agg(tm.machine_id order by tm.machine_id) as ms
    from ops_trips t
    join ops_members m on m.id = t.member_id
    join ops_trip_machines tm on tm.trip_id = t.id
    where t.archived_at is null and t.miles > 0
      and coalesce(m.home_group, m.id::text) = (select g from grp)
    group by t.id
  )
  select distinct on (ms) ms, miles, trip_date from trips order by ms, trip_date, created_at
$$;
revoke all on function public.ops_usual_miles() from public, anon;
grant execute on function public.ops_usual_miles() to authenticated;
