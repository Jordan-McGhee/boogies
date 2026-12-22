-- Stock page (2026-12-22): what's in the storage unit.
-- In storage = last shelf count + bought since (Log stock / receipts) - loaded into machines since
-- (estimated from sales). Counts and manual purchases live in ops_storage_moves.
-- item is the product's id for mini markets, or the VTM product name for nicotine.

create table if not exists public.ops_storage_moves (
  id uuid primary key default gen_random_uuid(),
  vertical text not null check (vertical in ('mini_market', 'nicotine_tobacco')),
  item text not null,
  name text not null,
  kind text not null check (kind in ('count', 'bought')),
  qty integer not null check (qty >= 0 and qty <= 100000),
  on_date date not null default (now() at time zone 'America/New_York')::date,
  created_by uuid references public.ops_members(id) default public.ops_member_id(),
  created_at timestamptz not null default now()
);
create index if not exists ops_storage_moves_item on public.ops_storage_moves (vertical, item, on_date desc);
comment on table public.ops_storage_moves is 'Storage unit shelf counts (reset the estimate) and purchases not logged as stock items. qty is single units.';

alter table public.ops_storage_moves enable row level security;
drop policy if exists "team reads storage" on public.ops_storage_moves;
create policy "team reads storage" on public.ops_storage_moves
  for select to authenticated using (public.ops_role() is not null);
drop policy if exists "owner manages storage" on public.ops_storage_moves;
create policy "owner manages storage" on public.ops_storage_moves
  for all to authenticated using (public.ops_role() = 'owner') with check (public.ops_role() = 'owner');
grant select, insert, update, delete on public.ops_storage_moves to authenticated;

-- Units in one case as bought (a 24 ct Coke case = 24). Log stock quantities are cases.
alter table public.ops_products add column if not exists case_units integer check (case_units is null or (case_units > 0 and case_units <= 1000));
comment on column public.ops_products.case_units is 'Single units per case as bought. Null = quantities are already single units.';

-- Nicotine units sold per product per day, from VTM orders (money-sync), so the page can
-- estimate how many packs left storage for the machines.
create table if not exists public.ops_vtm_units_daily (
  machine_no text not null,
  day date not null,
  product_name text not null,
  units integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (machine_no, day, product_name)
);
alter table public.ops_vtm_units_daily enable row level security;
drop policy if exists "team reads vtm units" on public.ops_vtm_units_daily;
create policy "team reads vtm units" on public.ops_vtm_units_daily
  for select to authenticated using (public.ops_role() is not null);
grant select on public.ops_vtm_units_daily to authenticated;
