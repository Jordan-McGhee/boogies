-- Archive trips (owner only). Archived trips drop out of the default trip lists,
-- the money owed totals and the "last restocked" dates, and can be unarchived.

alter table public.ops_trips add column if not exists archived_at timestamptz;

-- Restockers can't archive or unarchive, and can't edit an archived trip.
create or replace function public.ops_trips_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare r text := public.ops_role();
begin
  if auth.uid() is null or r = 'owner' then return new; end if;
  if r is null then raise exception 'not a team member'; end if;
  if tg_op = 'INSERT' then
    new.member_id := public.ops_member_id();
    new.paid_at := null; new.rate_hour := 20.00; new.rate_mile := 0.700; new.archived_at := null;
    if new.source = 'backfill' then new.source := 'form'; end if;
  else
    if old.paid_at is not null then raise exception 'this trip is already paid'; end if;
    if old.archived_at is not null then raise exception 'this trip is archived'; end if;
    if new.member_id <> old.member_id or new.paid_at is distinct from old.paid_at
       or new.rate_hour <> old.rate_hour or new.rate_mile <> old.rate_mile
       or new.archived_at is distinct from old.archived_at then
      raise exception 'only the owner can change pay or archive trips';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.ops_trips_guard() from public, anon, authenticated;

-- Record archive changes in the edit history too.
create or replace function public.ops_trips_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  diff jsonb := '{}'::jsonb;
  who text;
begin
  select display_name into who from public.ops_members where id = new.member_id;
  if tg_op = 'INSERT' then
    if new.source <> 'backfill' then
      insert into public.ops_notifications (kind, title, body, link, trip_id)
      values ('trip', 'New trip: ' || to_char(new.trip_date, 'Dy, Mon FMDD'),
              coalesce(who, 'Restocker') || ' · ' || new.hours || ' h · ' || new.miles || ' mi · $' || new.owed || ' owed',
              '/ops/trips/' || new.id, new.id);
    end if;
    return new;
  end if;
  if new.trip_date is distinct from old.trip_date then diff := diff || jsonb_build_object('trip_date', jsonb_build_array(old.trip_date, new.trip_date)); end if;
  if new.hours is distinct from old.hours then diff := diff || jsonb_build_object('hours', jsonb_build_array(old.hours, new.hours)); end if;
  if new.miles is distinct from old.miles then diff := diff || jsonb_build_object('miles', jsonb_build_array(old.miles, new.miles)); end if;
  if new.notes is distinct from old.notes then diff := diff || jsonb_build_object('notes', jsonb_build_array(old.notes, new.notes)); end if;
  if new.paid_at is distinct from old.paid_at then diff := diff || jsonb_build_object('paid_at', jsonb_build_array(old.paid_at, new.paid_at)); end if;
  if new.archived_at is distinct from old.archived_at then diff := diff || jsonb_build_object('archived_at', jsonb_build_array(old.archived_at, new.archived_at)); end if;
  if diff = '{}'::jsonb then return new; end if;
  insert into public.ops_edit_log (trip_id, editor_id, changes) values (new.id, auth.uid(), diff);
  if coalesce(public.ops_role(), 'owner') <> 'owner' then
    insert into public.ops_notifications (kind, title, body, link, trip_id)
    values ('edit', to_char(new.trip_date, 'Mon FMDD') || ' trip was edited',
            'Changed by ' || coalesce(who, 'a restocker') || ': ' || array_to_string(array(select jsonb_object_keys(diff)), ', '),
            '/ops/trips/' || new.id, new.id);
  end if;
  return new;
end $$;
revoke all on function public.ops_trips_audit() from public, anon, authenticated;

-- Archived trips don't count as the last restock.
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
  where m.vertical = 'mini_market' and public.ops_role() is not null
  group by m.id, b.last_restock_on
$$;
