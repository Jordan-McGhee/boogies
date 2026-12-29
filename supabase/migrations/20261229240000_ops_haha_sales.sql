-- Mini market sales, one row per sale (2026-12-29). Owner only. Safe to run twice.
--
-- 1. ops_haha_sales: when each HaHa sale happened and what was in it, for the Sales page. The hourly
--    money-sync fills it: full history on its first run after this, then the last few days each hour.
--    No customer ids or card details are kept.
-- 2. Facet's opening day becomes its first December sale. Two test sales on install day don't count.

create table if not exists public.ops_haha_sales (
  sale_id text primary key,
  machine_id uuid not null references public.machines (id) on delete cascade,
  sold_at timestamptz not null,
  day date not null,                       -- Atlanta day
  total numeric(10,2) not null default 0,  -- what the customer paid, tax included
  tax numeric(10,2) not null default 0,
  status text not null,                    -- paid, partially_paid, unpaid, not_consumed, refunded
  -- [{"id","name","qty","paid","cost"}]: paid includes tax. cost is for one unit, as HaHa had it at the last read.
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  updated_at timestamptz not null default now()
);
create index if not exists ops_haha_sales_day_idx on public.ops_haha_sales (day, machine_id);

alter table public.ops_haha_sales enable row level security;
drop policy if exists "owner only" on public.ops_haha_sales;
create policy "owner only" on public.ops_haha_sales for all to authenticated
  using ((select public.ops_role()) = 'owner') with check ((select public.ops_role()) = 'owner');
revoke all on public.ops_haha_sales from anon;
grant select, insert, update, delete on public.ops_haha_sales to authenticated;
grant all on public.ops_haha_sales to service_role;

-- Opening days live in ops_money_settings.checks.live_from (machine id -> day). The others are left alone.
update public.ops_money_settings
set checks = coalesce(checks, '{}'::jsonb) || jsonb_build_object('live_from',
      coalesce(checks -> 'live_from', '{}'::jsonb) || '{"d65bce92-a44f-43fc-9d99-8b7400134dbb": "2026-12-09"}'::jsonb),
    updated_at = now()
where id;

-- Check: should show Facet with 2026-12-09, plus the opening days that were already set.
select checks -> 'live_from' as opening_days from public.ops_money_settings where id;
