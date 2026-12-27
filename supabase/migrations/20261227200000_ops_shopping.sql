-- Shopping list: how each stock item is bought (store, receipt line to price from, units per pack)
-- and which items are ticked off in the store. Owner only.
create table if not exists public.ops_shopping_items (
  vertical text not null check (vertical in ('mini_market', 'nicotine_tobacco')),
  item text not null,              -- ops_products.id for mini markets, the VTM product name for nicotine
  store text,                      -- null = pick the cheapest store from receipts
  buy_name text,                   -- receipt line name to take the last price from
  pack_units integer check (pack_units is null or pack_units > 0),
  skip boolean not null default false,   -- never put this item on the list
  ticked_on date,                  -- ticked off in the store (counts for 7 days)
  updated_at timestamptz not null default now(),
  primary key (vertical, item)
);

alter table public.ops_shopping_items enable row level security;

drop policy if exists "owner manages shopping items" on public.ops_shopping_items;
create policy "owner manages shopping items" on public.ops_shopping_items
  for all to authenticated using (public.ops_role() = 'owner') with check (public.ops_role() = 'owner');
