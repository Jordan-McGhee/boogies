-- Pack for nicotine + AI lists (2026-12-29).
-- 1. ops_vtm_stock_log: every change in a nicotine machine's stock that VTM shows between hourly
--    reads. net = the part sales don't explain: above 0 was loaded from storage, below 0 was taken
--    out of the machine. Storage math on Stock and Pack uses it instead of guessing from sales.
-- 2. ops_ai_lists: the latest AI packing and shopping list, so the team sees the same one.
-- Safe to run more than once.

create table if not exists public.ops_vtm_stock_log (
  machine_no text not null,
  product_key text not null,
  product_name text not null,
  prev_at timestamptz not null,
  at timestamptz not null default now(),
  stock integer not null,
  sold integer not null default 0,
  net integer not null default 0,
  returned boolean not null default true,
  primary key (machine_no, product_key, prev_at)
);
comment on column public.ops_vtm_stock_log.prev_at is 'Time of the row before this one (1970 for a product''s first row). Part of the key, so two syncs at once cannot log the same change twice.';
comment on column public.ops_vtm_stock_log.returned is 'For net below 0: true = the units went back to storage, false = thrown away or given away.';
create index if not exists ops_vtm_stock_log_at on public.ops_vtm_stock_log (at desc) where net <> 0;

alter table public.ops_vtm_stock_log enable row level security;
drop policy if exists "team reads vtm stock log" on public.ops_vtm_stock_log;
create policy "team reads vtm stock log" on public.ops_vtm_stock_log
  for select to authenticated using (public.ops_role() is not null);
drop policy if exists "owner marks returns" on public.ops_vtm_stock_log;
create policy "owner marks returns" on public.ops_vtm_stock_log
  for update to authenticated using (public.ops_role() = 'owner') with check (public.ops_role() = 'owner');
revoke all on public.ops_vtm_stock_log from anon, authenticated;
grant select, update (returned) on public.ops_vtm_stock_log to authenticated;
grant select, insert, update, delete on public.ops_vtm_stock_log to service_role;

create or replace view public.ops_vtm_stock_last with (security_invoker = true) as
  select distinct on (machine_no, product_key) machine_no, product_key, product_name, at, stock
  from public.ops_vtm_stock_log order by machine_no, product_key, at desc, prev_at desc;
revoke all on public.ops_vtm_stock_last from anon, authenticated;
grant select on public.ops_vtm_stock_last to service_role;

create table if not exists public.ops_ai_lists (
  kind text primary key check (kind in ('pack:mini', 'pack:nicotine', 'shopping')),
  for_day date not null,
  made_at timestamptz not null default now(),
  body jsonb not null,
  undone text[] not null default '{}'
);
alter table public.ops_ai_lists enable row level security;
drop policy if exists "owner manages ai lists" on public.ops_ai_lists;
create policy "owner manages ai lists" on public.ops_ai_lists
  for all to authenticated using (public.ops_role() = 'owner') with check (public.ops_role() = 'owner');
-- The shopping list has prices and free cash in it, so only packing lists are shared.
drop policy if exists "team reads packing lists" on public.ops_ai_lists;
create policy "team reads packing lists" on public.ops_ai_lists
  for select to authenticated using (public.ops_role() is not null and kind <> 'shopping');
revoke all on public.ops_ai_lists from anon;
grant select, insert, update, delete on public.ops_ai_lists to authenticated;
