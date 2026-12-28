-- Accounts: one per venue (MTI's three machines share one), each with contact details, key dates,
-- notes and reminders. Owner only. Safe to run twice.
--
-- Run this before merging the accounts page. Reminder emails go out with the existing 8 AM job
-- (ops-alerts, mode "digest"), so there is no new schedule to add.

create table if not exists public.ops_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) between 1 and 80),
  contact_name text check (length(contact_name) <= 120),
  contact_info text check (length(contact_info) <= 200),
  pinned_note text check (length(pinned_note) <= 1000),
  created_at timestamptz not null default now()
);

create table if not exists public.ops_account_machines (
  machine_id uuid primary key references public.machines (id) on delete cascade,
  account_id uuid not null references public.ops_accounts (id) on delete cascade
);
create index if not exists ops_account_machines_account_idx on public.ops_account_machines (account_id);

create table if not exists public.ops_account_entries (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.ops_accounts (id) on delete cascade,
  kind text not null check (kind in ('key_date', 'note', 'reminder')),
  body text not null check (length(trim(body)) between 1 and 500),
  entry_on date not null,                -- the day it happened (for a reminder, the day it was written)
  trip_id uuid references public.ops_trips (id) on delete set null,
  photo_paths text[] not null default '{}',   -- files in the ops-photos bucket
  remind_on date,
  reminded_at timestamptz,               -- the email went out
  done_at timestamptz,                   -- Jordan ticked the reminder off
  created_at timestamptz not null default now(),
  check (kind <> 'reminder' or remind_on is not null)
);
create index if not exists ops_account_entries_account_idx on public.ops_account_entries (account_id, entry_on desc);
create index if not exists ops_account_entries_trip_idx on public.ops_account_entries (trip_id) where trip_id is not null;
create index if not exists ops_account_entries_remind_idx on public.ops_account_entries (remind_on) where remind_on is not null and done_at is null;

alter table public.ops_accounts enable row level security;
alter table public.ops_account_machines enable row level security;
alter table public.ops_account_entries enable row level security;
drop policy if exists "owner manages accounts" on public.ops_accounts;
create policy "owner manages accounts" on public.ops_accounts
  for all to authenticated using (public.ops_role() = 'owner') with check (public.ops_role() = 'owner');
drop policy if exists "owner manages account machines" on public.ops_account_machines;
create policy "owner manages account machines" on public.ops_account_machines
  for all to authenticated using (public.ops_role() = 'owner') with check (public.ops_role() = 'owner');
drop policy if exists "owner manages account entries" on public.ops_account_entries;
create policy "owner manages account entries" on public.ops_account_entries
  for all to authenticated using (public.ops_role() = 'owner') with check (public.ops_role() = 'owner');
revoke all on public.ops_accounts, public.ops_account_machines, public.ops_account_entries from anon;

-- "Show to restockers" copies an entry into a machine notice. Deleting the entry takes the notice with it.
alter table public.ops_machine_notices add column if not exists entry_id uuid references public.ops_account_entries (id) on delete cascade;
create index if not exists ops_machine_notices_entry_idx on public.ops_machine_notices (entry_id) where entry_id is not null;

alter table public.ops_notifications drop constraint if exists ops_notifications_kind_check;
alter table public.ops_notifications add constraint ops_notifications_kind_check
  check (kind in ('edit', 'trip', 'expiry', 'low', 'request', 'notice', 'reminder'));

-- A new machine gets an account named after its venue. "MTI ..." machines join the MTI account.
create or replace function public.ops_machine_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  acc text := case when new.venue ilike 'MTI %' then 'MTI' else new.venue end;
begin
  if new.vertical in ('mini_market', 'nicotine_tobacco') then
    insert into public.ops_accounts (name) values (acc) on conflict (name) do nothing;
    insert into public.ops_account_machines (machine_id, account_id)
      select new.id, a.id from public.ops_accounts a where a.name = acc
      on conflict (machine_id) do nothing;
  end if;
  return new;
end $$;
revoke all on function public.ops_machine_account() from public, anon, authenticated;
drop trigger if exists ops_machine_account on public.machines;
create trigger ops_machine_account after insert on public.machines
  for each row execute function public.ops_machine_account();

-- The machines already out there.
insert into public.ops_accounts (name)
  select distinct case when venue ilike 'MTI %' then 'MTI' else venue end
  from public.machines where vertical in ('mini_market', 'nicotine_tobacco')
  on conflict (name) do nothing;
insert into public.ops_account_machines (machine_id, account_id)
  select m.id, a.id from public.machines m
  join public.ops_accounts a on a.name = case when m.venue ilike 'MTI %' then 'MTI' else m.venue end
  where m.vertical in ('mini_market', 'nicotine_tobacco')
  on conflict (machine_id) do nothing;
