-- Phone alerts for ops. Safe to run more than once.
-- One row per phone or browser that turned alerts on, with the kinds that are switched off there.
create table if not exists public.ops_push_devices (
  endpoint text primary key check (endpoint like 'https://%' and length(endpoint) < 1000),
  member_id uuid not null default public.ops_member_id() references public.ops_members (id) on delete cascade,
  p256dh text not null check (length(p256dh) < 200),
  auth text not null check (length(auth) < 100),
  off_kinds text[] not null default '{edit,prod}',
  created_at timestamptz not null default now()
);
alter table public.ops_push_devices enable row level security;
drop policy if exists "owner manages own devices" on public.ops_push_devices;
create policy "owner manages own devices" on public.ops_push_devices
  for all to authenticated
  using (public.ops_role() = 'owner' and member_id = public.ops_member_id())
  with check (public.ops_role() = 'owner' and member_id = public.ops_member_id());
revoke all on public.ops_push_devices from anon;
grant select, insert, update, delete on public.ops_push_devices to authenticated;
grant all on public.ops_push_devices to service_role;

-- The key pair that signs the alerts. The push function makes it the first time it's needed.
create table if not exists public.ops_push_keys (
  id boolean primary key default true check (id),
  public_key text not null,
  private_key text not null
);
alter table public.ops_push_keys enable row level security;  -- no policies: service role only
revoke all on public.ops_push_keys from anon, authenticated;
grant all on public.ops_push_keys to service_role;

-- Trip edits and machine notes reach the phone from the in-app notices. Older notices are never sent.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ops_notifications' and column_name = 'pushed_at') then
    alter table public.ops_notifications add column pushed_at timestamptz;
    update public.ops_notifications set pushed_at = now();
  end if;
end $$;
