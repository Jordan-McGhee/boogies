-- Per-order processing fee per machine (Nayax charges a flat amount per sale on top of its %).
alter table public.ops_money_machine_terms add column if not exists per_order_fee numeric(10,4) not null default 0;
comment on column public.ops_money_machine_terms.per_order_fee is 'Flat fee per order, on top of processing_pct (charged on the full amount paid).';
