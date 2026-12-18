-- Expiry emails in steps instead of a daily digest (see supabase/functions/ops-alerts).
-- Each dated stock item is emailed when it reaches 30, 14, 7 and 0 days before its date,
-- once per step. Changing an item's date starts its steps over, because each stamp
-- records the date it warned about. The Home card still lists everything 30 days out.
-- The morning cron job (ops-alerts-digest, 8 AM Eastern) is unchanged.

create table if not exists public.ops_expiry_alerts (
  stock_item_id uuid not null references public.ops_stock_items (id) on delete cascade,
  step smallint not null check (step in (30, 14, 7, 0)),
  expires_on date not null,
  sent_at timestamptz not null default now(),
  primary key (stock_item_id, step, expires_on)
);
alter table public.ops_expiry_alerts enable row level security;  -- no policies: service role only

-- Items already inside 14 days were covered by the old daily email, so mark the step they
-- are in today as sent. Items 15 to 30 days out were never emailed and get one 30-day email.
insert into public.ops_expiry_alerts (stock_item_id, step, expires_on)
select s.id,
       case when d = 0 then 0 when d <= 7 then 7 else 14 end,
       s.expires_on
from public.ops_stock_items s
cross join lateral (select s.expires_on - (now() at time zone 'America/New_York')::date as d) x
where s.removed_at is null and s.expires_on is not null and d between 0 and 14
on conflict do nothing;

-- FACET went live 2026-12-09 (first stock). Pack counts FACET sales from here until its
-- first logged trip.
insert into public.ops_machine_baselines (machine_id, last_restock_on)
select id, date '2026-12-09' from public.machines where haha_market_id = 'B133220'
on conflict (machine_id) do update set last_restock_on = excluded.last_restock_on;
