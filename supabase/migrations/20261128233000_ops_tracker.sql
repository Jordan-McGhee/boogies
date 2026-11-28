-- Mini market restock tracker (/ops). Tables use the ops_ prefix and reference public.machines.
-- Access: only invited team members (rows in ops_members, matched by sign-in email).
-- Owner sees and edits everything. Restockers see and edit only their own unpaid trips.

-- ───────────────────────── Team ─────────────────────────
create table public.ops_members (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  display_name text not null,
  role text not null check (role in ('owner', 'restocker')),
  is_paid boolean not null default true,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
comment on table public.ops_members is 'Who can sign in to /ops. Matched to Supabase Auth users by email.';

-- Role and member id of the signed-in user (null when not a team member).
create function public.ops_role() returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.ops_members m
  where m.active and m.email = lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

create function public.ops_member_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select m.id from public.ops_members m
  where m.active and m.email = lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

create function public.ops_set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

-- ───────────────────────── Trips ─────────────────────────
create table public.ops_trips (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.ops_members (id),
  trip_date date not null,
  hours numeric(5,2) not null default 0 check (hours >= 0 and hours <= 24),
  miles numeric(7,1) not null default 0 check (miles >= 0 and miles <= 2000),
  rate_hour numeric(6,2) not null default 20.00,
  rate_mile numeric(5,3) not null default 0.700,
  owed numeric(10,2) generated always as (round(hours * rate_hour + miles * rate_mile, 2)) stored,
  notes text,
  raw_note text,
  source text not null default 'form' check (source in ('form', 'note', 'backfill')),
  paid_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on column public.ops_trips.trip_date is 'Pack planner counts sales from 12 AM ET on this date.';
create index ops_trips_member_date_idx on public.ops_trips (member_id, trip_date desc);
create trigger ops_trips_updated_at before update on public.ops_trips
  for each row execute function public.ops_set_updated_at();

create table public.ops_trip_machines (
  trip_id uuid not null references public.ops_trips (id) on delete cascade,
  machine_id uuid not null references public.machines (id),
  primary key (trip_id, machine_id)
);
create index ops_trip_machines_machine_idx on public.ops_trip_machines (machine_id);

create table public.ops_photos (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.ops_trips (id) on delete cascade,
  storage_path text not null unique,
  kind text check (kind in ('machine', 'odometer', 'other')),
  machine_id uuid references public.machines (id),
  uploaded_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index ops_photos_trip_idx on public.ops_photos (trip_id);

create table public.ops_trip_flags (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.ops_trips (id) on delete cascade,
  kind text not null check (kind in ('expiring', 'low')),
  item text not null,
  product_id uuid,
  machine_id uuid references public.machines (id),
  expires_on date,
  created_at timestamptz not null default now()
);
create index ops_trip_flags_trip_idx on public.ops_trip_flags (trip_id);

-- ───────────────────────── Products and stock ─────────────────────────
create table public.ops_products (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  category text check (category in ('drink', 'snack')),
  haha_product_id text unique,
  shelf_life_days integer check (shelf_life_days > 0),
  created_at timestamptz not null default now()
);
alter table public.ops_trip_flags
  add constraint ops_trip_flags_product_fk foreign key (product_id) references public.ops_products (id);

create table public.ops_stock_items (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.ops_products (id),
  qty integer not null check (qty > 0),
  expires_on date,
  expiry_is_estimate boolean not null default false,
  purchased_on date not null default current_date,
  location text not null default 'storage' check (location in ('storage', 'machine')),
  machine_id uuid references public.machines (id),
  receipt_path text,
  removed_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index ops_stock_expiry_idx on public.ops_stock_items (expires_on) where removed_at is null;

-- Starting "last restock" per machine, used until the app has logged a newer trip.
create table public.ops_machine_baselines (
  machine_id uuid primary key references public.machines (id),
  last_restock_on date not null
);

-- ───────────────────────── Edit history and notifications ─────────────────────────
create table public.ops_edit_log (
  id bigint generated always as identity primary key,
  trip_id uuid not null references public.ops_trips (id) on delete cascade,
  editor_id uuid,
  changes jsonb not null,
  changed_at timestamptz not null default now()
);
create index ops_edit_log_trip_idx on public.ops_edit_log (trip_id, changed_at desc);

create table public.ops_notifications (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('edit', 'trip', 'expiry', 'low', 'request')),
  title text not null,
  body text,
  link text,
  trip_id uuid references public.ops_trips (id) on delete cascade,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  dismissed_at timestamptz
);
create index ops_notifications_open_idx on public.ops_notifications (created_at desc) where dismissed_at is null;

-- ───────────────────────── Rules the client can't bypass ─────────────────────────
-- Restockers: trips are always their own, can't set pay or rates, can't change paid trips.
create function public.ops_trips_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r text := public.ops_role();
begin
  if auth.uid() is null or r = 'owner' then return new; end if;  -- SQL editor / service role / owner
  if r is null then raise exception 'not a team member'; end if;
  if tg_op = 'INSERT' then
    new.member_id := public.ops_member_id();
    new.paid_at := null; new.rate_hour := 20.00; new.rate_mile := 0.700;
    if new.source = 'backfill' then new.source := 'form'; end if;
  else
    if old.paid_at is not null then raise exception 'this trip is already paid'; end if;
    if new.member_id <> old.member_id or new.paid_at is distinct from old.paid_at
       or new.rate_hour <> old.rate_hour or new.rate_mile <> old.rate_mile then
      raise exception 'only the owner can change pay';
    end if;
  end if;
  return new;
end $$;
create trigger ops_trips_guard before insert or update on public.ops_trips
  for each row execute function public.ops_trips_guard();

-- Every edit is logged; edits by a restocker and new trips raise an in-app notice for the owner.
create function public.ops_trips_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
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
create trigger ops_trips_audit after insert or update on public.ops_trips
  for each row execute function public.ops_trips_audit();

-- Last restock per mini market machine, across everyone's trips (restockers can't see each other's trips).
create function public.ops_last_restocks()
returns table (machine_id uuid, last_restock_on date)
language sql stable security definer set search_path = '' as $$
  select m.id, nullif(greatest(coalesce(max(t.trip_date), '-infinity'::date), coalesce(b.last_restock_on, '-infinity'::date)), '-infinity'::date)
  from public.machines m
  left join public.ops_trip_machines tm on tm.machine_id = m.id
  left join public.ops_trips t on t.id = tm.trip_id
  left join public.ops_machine_baselines b on b.machine_id = m.id
  where m.vertical = 'mini_market' and public.ops_role() is not null
  group by m.id, b.last_restock_on
$$;

-- ───────────────────────── Row level security ─────────────────────────
alter table public.ops_members enable row level security;
alter table public.ops_trips enable row level security;
alter table public.ops_trip_machines enable row level security;
alter table public.ops_photos enable row level security;
alter table public.ops_trip_flags enable row level security;
alter table public.ops_products enable row level security;
alter table public.ops_stock_items enable row level security;
alter table public.ops_machine_baselines enable row level security;
alter table public.ops_edit_log enable row level security;
alter table public.ops_notifications enable row level security;

create policy "members see themselves, owner sees all" on public.ops_members for select to authenticated
  using (email = lower(coalesce(auth.jwt() ->> 'email', '')) or public.ops_role() = 'owner');
create policy "owner manages members" on public.ops_members for all to authenticated
  using (public.ops_role() = 'owner') with check (public.ops_role() = 'owner');

create policy "see own trips, owner sees all" on public.ops_trips for select to authenticated
  using (public.ops_role() = 'owner' or member_id = public.ops_member_id());
create policy "team members log trips" on public.ops_trips for insert to authenticated
  with check (public.ops_role() = 'owner' or member_id = public.ops_member_id());
create policy "edit own trips, owner edits all" on public.ops_trips for update to authenticated
  using (public.ops_role() = 'owner' or member_id = public.ops_member_id())
  with check (public.ops_role() = 'owner' or member_id = public.ops_member_id());
create policy "owner deletes trips" on public.ops_trips for delete to authenticated
  using (public.ops_role() = 'owner');

-- Child rows follow their trip: visible if the trip is visible, editable while it's yours and unpaid.
create policy "read with trip" on public.ops_trip_machines for select to authenticated
  using (exists (select 1 from public.ops_trips t where t.id = trip_id));
create policy "write with own unpaid trip" on public.ops_trip_machines for all to authenticated
  using (exists (select 1 from public.ops_trips t where t.id = trip_id and (public.ops_role() = 'owner' or t.paid_at is null)))
  with check (exists (select 1 from public.ops_trips t where t.id = trip_id and (public.ops_role() = 'owner' or t.paid_at is null)));
create policy "read with trip" on public.ops_photos for select to authenticated
  using (exists (select 1 from public.ops_trips t where t.id = trip_id));
create policy "write with own unpaid trip" on public.ops_photos for all to authenticated
  using (exists (select 1 from public.ops_trips t where t.id = trip_id and (public.ops_role() = 'owner' or t.paid_at is null)))
  with check (exists (select 1 from public.ops_trips t where t.id = trip_id and (public.ops_role() = 'owner' or t.paid_at is null)));
create policy "read with trip" on public.ops_trip_flags for select to authenticated
  using (exists (select 1 from public.ops_trips t where t.id = trip_id));
create policy "write with own unpaid trip" on public.ops_trip_flags for all to authenticated
  using (exists (select 1 from public.ops_trips t where t.id = trip_id and (public.ops_role() = 'owner' or t.paid_at is null)))
  with check (exists (select 1 from public.ops_trips t where t.id = trip_id and (public.ops_role() = 'owner' or t.paid_at is null)));
create policy "read with trip" on public.ops_edit_log for select to authenticated
  using (exists (select 1 from public.ops_trips t where t.id = trip_id));

create policy "team reads products" on public.ops_products for select to authenticated using (public.ops_role() is not null);
create policy "owner manages products" on public.ops_products for all to authenticated
  using (public.ops_role() = 'owner') with check (public.ops_role() = 'owner');
create policy "team reads stock" on public.ops_stock_items for select to authenticated using (public.ops_role() is not null);
create policy "owner manages stock" on public.ops_stock_items for all to authenticated
  using (public.ops_role() = 'owner') with check (public.ops_role() = 'owner');
create policy "team reads baselines" on public.ops_machine_baselines for select to authenticated using (public.ops_role() is not null);
create policy "owner manages baselines" on public.ops_machine_baselines for all to authenticated
  using (public.ops_role() = 'owner') with check (public.ops_role() = 'owner');
create policy "owner handles notifications" on public.ops_notifications for all to authenticated
  using (public.ops_role() = 'owner') with check (public.ops_role() = 'owner');

-- Team members can read the machine list (names, types) for the tracker screens.
create policy "ops team reads machines" on public.machines for select to authenticated
  using (public.ops_role() is not null);

-- No anonymous access to anything ops.
revoke all on public.ops_members, public.ops_trips, public.ops_trip_machines, public.ops_photos, public.ops_trip_flags,
  public.ops_products, public.ops_stock_items, public.ops_machine_baselines, public.ops_edit_log, public.ops_notifications from anon;
revoke execute on function public.ops_role(), public.ops_member_id(), public.ops_last_restocks(),
  public.ops_trips_guard(), public.ops_trips_audit(), public.ops_set_updated_at() from public, anon;
grant execute on function public.ops_role(), public.ops_member_id(), public.ops_last_restocks() to authenticated;

-- ───────────────────────── Photo and receipt storage ─────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ops-photos', 'ops-photos', false, 15728640,
        array['image/jpeg', 'image/png', 'image/heic', 'image/heif', 'image/webp', 'application/pdf']);

create policy "ops team uploads to own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'ops-photos' and public.ops_role() is not null
              and (storage.foldername(name))[1] = auth.uid()::text);
create policy "ops owner sees all, others see own" on storage.objects for select to authenticated
  using (bucket_id = 'ops-photos' and (public.ops_role() = 'owner' or (public.ops_role() is not null and owner_id = auth.uid()::text)));
create policy "ops owner deletes any, others own" on storage.objects for delete to authenticated
  using (bucket_id = 'ops-photos' and (public.ops_role() = 'owner' or (public.ops_role() is not null and owner_id = auth.uid()::text)));

-- Trigger functions are never called directly.
revoke execute on function public.ops_trips_guard(), public.ops_trips_audit(), public.ops_set_updated_at() from authenticated;
