-- Shopping runs: trips to the store (Costco, Regal, Cali...) to buy stock. Tracked by date,
-- hours and miles like other trips, with no machines. Receipts link to the run they were bought on.

alter table public.ops_trips drop constraint if exists ops_trips_kind_check;
alter table public.ops_trips add constraint ops_trips_kind_check check (kind in ('mini_market', 'nicotine_tobacco', 'shopping'));

alter table public.ops_money_receipts add column if not exists trip_id uuid references public.ops_trips (id) on delete set null;
create index if not exists ops_money_receipts_trip_idx on public.ops_money_receipts (trip_id);
