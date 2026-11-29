-- Machine notices: lasting notes about a machine ("muffins don't fit front to back in B5")
-- that show on the Pack screen until someone clears them. Items they name get a dot there.

create table if not exists public.ops_machine_notices (
  id uuid primary key default gen_random_uuid(),
  machine_id uuid not null references public.machines (id) on delete cascade,
  body text not null check (length(trim(body)) between 1 and 500),
  product_ids uuid[] not null default '{}',
  trip_id uuid references public.ops_trips (id) on delete set null,
  created_by uuid references public.ops_members (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cleared_at timestamptz,
  cleared_by uuid references public.ops_members (id)
);
create index if not exists ops_machine_notices_active_idx on public.ops_machine_notices (machine_id) where cleared_at is null;

alter table public.ops_machine_notices enable row level security;
create policy "team reads notices" on public.ops_machine_notices for select to authenticated using (public.ops_role() is not null);
create policy "team adds notices" on public.ops_machine_notices for insert to authenticated with check (public.ops_role() is not null);
create policy "team edits notices" on public.ops_machine_notices for update to authenticated using (public.ops_role() is not null) with check (public.ops_role() is not null);
create policy "owner deletes notices" on public.ops_machine_notices for delete to authenticated using (public.ops_role() = 'owner');
revoke all on public.ops_machine_notices from anon;

-- Stamps who added or cleared a notice, and tells Jordan (in the app only) when a restocker does.
alter table public.ops_notifications drop constraint if exists ops_notifications_kind_check;
alter table public.ops_notifications add constraint ops_notifications_kind_check
  check (kind in ('edit', 'trip', 'expiry', 'low', 'request', 'notice'));

create or replace function public.ops_notices_stamp()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.ops_member_id();
  who text;
  venue text;
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(me, new.created_by);
    new.cleared_at := null; new.cleared_by := null;
  else
    new.created_by := old.created_by; new.created_at := old.created_at; new.machine_id := old.machine_id;
    new.updated_at := now();
    if new.cleared_at is not null and old.cleared_at is null then new.cleared_by := me; end if;
    if new.cleared_at is null then new.cleared_by := null; end if;
  end if;

  if coalesce(public.ops_role(), 'owner') <> 'owner'
     and (tg_op = 'INSERT' or (new.cleared_at is not null and old.cleared_at is null)) then
    select display_name into who from public.ops_members where id = me;
    select m.venue into venue from public.machines m where m.id = new.machine_id;
    insert into public.ops_notifications (kind, title, body, link)
    values ('notice',
            case when tg_op = 'INSERT' then coalesce(who, 'A restocker') || ' added a notice for ' || coalesce(venue, 'a machine')
                 else coalesce(who, 'A restocker') || ' cleared a notice for ' || coalesce(venue, 'a machine') end,
            new.body, '/ops/pack');
  end if;
  return new;
end $$;
revoke all on function public.ops_notices_stamp() from public, anon, authenticated;

drop trigger if exists ops_notices_stamp on public.ops_machine_notices;
create trigger ops_notices_stamp before insert or update on public.ops_machine_notices
  for each row execute function public.ops_notices_stamp();
