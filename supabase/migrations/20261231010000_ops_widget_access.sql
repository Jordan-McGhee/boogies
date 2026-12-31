-- Sign-in for the iPhone widget's private connection (2026-12-31). Safe to run twice.
--
-- 1. ops_widget_access: who Claude may show the widget's numbers to. Holds only hashes, never a working key.
--    Row level security is on with no policies, so only the widget Edge Function can read or write it.
-- 2. ops_widget_first_sales: each machine's first sale over a dollar, for places with no opening day set.

create table if not exists public.ops_widget_access (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.ops_members (id) on delete cascade,
  family uuid not null,                    -- one connection: its code and every token that came from it
  kind text not null check (kind in ('code', 'access', 'refresh')),
  hash text not null unique,
  challenge text,                          -- code only: the PKCE check
  redirect_uri text,                       -- code only
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists ops_widget_access_family_idx on public.ops_widget_access (family);
create index if not exists ops_widget_access_member_idx on public.ops_widget_access (member_id);
alter table public.ops_widget_access enable row level security;
revoke all on public.ops_widget_access from anon, authenticated;
grant all on public.ops_widget_access to service_role;

create or replace function public.ops_widget_first_sales() returns table (machine_id uuid, day date)
language sql stable security invoker set search_path = '' as $$
  select s.machine_id, min(s.day) from (
    select o.machine_id, o.day from public.ops_vtm_orders o where o.status = 'shipped' and o.paid > 1
    union all
    select h.machine_id, h.day from public.ops_haha_sales h where h.status = 'paid' and h.total > 1
  ) s group by s.machine_id
$$;
revoke execute on function public.ops_widget_first_sales() from public, anon, authenticated;
grant execute on function public.ops_widget_first_sales() to service_role;

-- Check: should show one row per machine that has sold something.
select * from public.ops_widget_first_sales();
