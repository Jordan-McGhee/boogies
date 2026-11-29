-- Nicotine & Tobacco runs: trips to the bar machines, tracked by date, machines and miles.
-- Same pay as mini market trips for restockers. Trips Jordan logs are counted up but never owed.

alter table public.ops_trips add column if not exists kind text not null default 'mini_market';
alter table public.ops_trips drop constraint if exists ops_trips_kind_check;
alter table public.ops_trips add constraint ops_trips_kind_check check (kind in ('mini_market', 'nicotine_tobacco'));

-- Last restock date for every machine the team restocks, bar machines included.
-- Each machine only ever appears on trips of its own kind, so one date per machine is enough.
create or replace function public.ops_last_restocks()
returns table(machine_id uuid, last_restock_on date)
language sql
stable security definer
set search_path = ''
as $$
  select m.id, nullif(greatest(coalesce(max(t.trip_date), '-infinity'::date), coalesce(b.last_restock_on, '-infinity'::date)), '-infinity'::date)
  from public.machines m
  left join public.ops_trip_machines tm on tm.machine_id = m.id
  left join public.ops_trips t on t.id = tm.trip_id and t.archived_at is null
  left join public.ops_machine_baselines b on b.machine_id = m.id
  where m.vertical in ('mini_market', 'nicotine_tobacco') and public.ops_role() is not null
  group by m.id, b.last_restock_on
$$;
