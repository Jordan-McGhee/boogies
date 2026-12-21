-- Money section for /ops (2026-12-21). Owner only: every table and the ops-money bucket
-- are readable and writable by the owner login alone. Restockers and investors see nothing.
--
-- This is Boogie's books: bank and card lines (Mercury live, other cards from statements),
-- receipts, bills, machine sales per day (HaHa, VTM) and closed months.
-- A closed month is locked: its ledger lines can't be added, changed or removed until the
-- owner reopens it, and every change to the books is kept in ops_money_edit_log.
--
-- Safe to run more than once. Opening balances, bills and venue terms are seeded
-- separately (not in this public repo).

-- ───────────────────────── Accounts ─────────────────────────
create table if not exists public.ops_money_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  kind text not null check (kind in ('bank', 'card', 'loan', 'processor')),
  feed text not null default 'statement' check (feed in ('mercury', 'statement', 'manual')),
  mercury_id text unique,
  last4 text check (last4 ~ '^[0-9]{4}$'),
  credit_limit numeric(12,2),
  original_amount numeric(12,2),
  rate_note text,
  payoff_note text,
  ends_on date,
  is_personal boolean not null default false,
  statement_day integer check (statement_day between 1 and 31),
  active boolean not null default true,
  sort integer not null default 100,
  created_at timestamptz not null default now()
);
comment on column public.ops_money_accounts.kind is 'bank = cash; card/loan = money owed; processor = payouts on the way (HaHa, Nayax).';
comment on column public.ops_money_accounts.is_personal is 'A personal card that carries business spending. Only lines marked business count in the books.';

-- Balance on a day, from Mercury, a statement or typed in. Latest row per account is "now".
create table if not exists public.ops_money_balances (
  account_id uuid not null references public.ops_money_accounts (id) on delete cascade,
  as_of date not null,
  balance numeric(12,2) not null,
  available numeric(12,2),
  source text not null default 'manual' check (source in ('mercury', 'statement', 'manual')),
  updated_at timestamptz not null default now(),
  primary key (account_id, as_of)
);
comment on column public.ops_money_balances.balance is 'Cash for bank/processor accounts; amount owed (positive) for cards and loans.';

-- ───────────────────────── Categories ─────────────────────────
create table if not exists public.ops_money_categories (
  id text primary key,
  label text not null,
  kind text not null check (kind in ('income', 'cogs', 'expense', 'transfer', 'loan', 'owner', 'tax', 'commission', 'investor', 'equipment')),
  sort integer not null default 100
);
insert into public.ops_money_categories (id, label, kind, sort) values
  ('payout_mini', 'Sales payout: mini market', 'income', 10),
  ('payout_nicotine', 'Sales payout: nicotine & tobacco', 'income', 11),
  ('income_other', 'Other income', 'income', 19),
  ('stock_mini', 'Inventory: mini market', 'cogs', 20),
  ('stock_nicotine', 'Inventory: nicotine & tobacco', 'cogs', 21),
  ('labor', 'Labor: restock', 'expense', 30),
  ('fuel', 'Vehicle fuel', 'expense', 31),
  ('storage', 'Storage unit', 'expense', 32),
  ('platform', 'Machine platform fees', 'expense', 33),
  ('software', 'Software', 'expense', 34),
  ('insurance', 'Insurance', 'expense', 35),
  ('licenses', 'Licenses & permits', 'expense', 36),
  ('supplies', 'Supplies', 'expense', 37),
  ('bank_fees', 'Interest & bank fees', 'expense', 38),
  ('marketing', 'Marketing & signage', 'expense', 39),
  ('expense_other', 'Other expense', 'expense', 49),
  ('commission', 'Venue commission', 'commission', 50),
  ('investor', 'Investor payout', 'investor', 51),
  ('sales_tax', 'Sales tax paid', 'tax', 52),
  ('loan_payment', 'Loan payment', 'loan', 60),
  ('card_payment', 'Card payment (transfer)', 'transfer', 61),
  ('transfer', 'Transfer between accounts', 'transfer', 62),
  ('equipment', 'Equipment', 'equipment', 63),
  ('owner_in', 'Owner money in', 'owner', 70),
  ('owner_draw', 'Owner draw / personal', 'owner', 71),
  ('investor_in', 'Investor money in', 'owner', 72)
on conflict (id) do nothing;

-- ───────────────────────── Months (close + lock) ─────────────────────────
create table if not exists public.ops_money_months (
  month date primary key check (extract(day from month) = 1),
  closed_at timestamptz not null default now(),
  closed_by uuid default public.ops_member_id() references public.ops_members (id),
  notes text,
  snapshot jsonb
);
alter table public.ops_money_months add column if not exists snapshot jsonb;
comment on column public.ops_money_months.snapshot is 'P&L per machine as it stood when the month was closed.';

create or replace function public.ops_money_month_closed(d date) returns boolean
language sql stable security definer set search_path = '' as $$
  select d is not null and exists (select 1 from public.ops_money_months m where m.month = date_trunc('month', d)::date)
$$;

-- ───────────────────────── Ledger ─────────────────────────
create table if not exists public.ops_money_statements (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.ops_money_accounts (id),
  storage_path text not null,
  period_start date,
  period_end date,
  closing_balance numeric(12,2),
  status text not null default 'reading' check (status in ('reading', 'review', 'done', 'error')),
  lines jsonb,
  added integer not null default 0,
  skipped integer not null default 0,
  error text,
  created_at timestamptz not null default now()
);

create table if not exists public.ops_money_receipts (
  id uuid primary key default gen_random_uuid(),
  storage_path text,
  media_type text,
  via text not null default 'upload' check (via in ('photo', 'upload', 'email')),
  vendor text,
  receipt_date date,
  total numeric(12,2),
  tax numeric(12,2),
  card_last4 text,
  category_id text references public.ops_money_categories (id),
  personal_amount numeric(12,2) not null default 0,
  lines jsonb,
  status text not null default 'reading' check (status in ('reading', 'review', 'done', 'personal', 'error')),
  txn_id uuid,
  stock_added_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ops_money_receipts_date_idx on public.ops_money_receipts (receipt_date desc);

create table if not exists public.ops_money_txns (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.ops_money_accounts (id),
  posted_on date not null,
  description text not null,
  counterparty text,
  amount numeric(12,2) not null check (amount <> 0),
  category_id text references public.ops_money_categories (id),
  machine_id uuid references public.machines (id),
  personal boolean not null default false,
  pending boolean not null default false,
  source text not null default 'manual' check (source in ('mercury', 'statement', 'manual', 'trips')),
  external_id text,
  statement_id uuid references public.ops_money_statements (id) on delete set null,
  receipt_id uuid references public.ops_money_receipts (id) on delete set null,
  trip_id uuid references public.ops_trips (id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (account_id, external_id)
);
comment on column public.ops_money_txns.amount is 'Money in is positive, money out is negative, from the account''s side.';
create index if not exists ops_money_txns_posted_idx on public.ops_money_txns (posted_on desc);
create index if not exists ops_money_txns_receipt_idx on public.ops_money_txns (receipt_id);

do $$ begin
  alter table public.ops_money_receipts add constraint ops_money_receipts_txn_fk
    foreign key (txn_id) references public.ops_money_txns (id) on delete set null;
exception when duplicate_object then null; end $$;

-- ───────────────────────── Bills ─────────────────────────
create table if not exists public.ops_money_bills (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null default 'other' check (kind in ('tax', 'license', 'loan', 'card', 'commission', 'investor', 'rent', 'software', 'insurance', 'other')),
  amount numeric(12,2),
  amount_is_estimate boolean not null default false,
  next_due date not null,
  repeat text not null default 'monthly' check (repeat in ('none', 'weekly', 'monthly', 'quarterly', 'yearly')),
  account_id uuid references public.ops_money_accounts (id),
  autopay boolean not null default false,
  remind_days integer[] not null default '{3,0}',
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists ops_money_bills_due_idx on public.ops_money_bills (next_due) where active;

create table if not exists public.ops_money_bill_payments (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.ops_money_bills (id) on delete cascade,
  due_on date not null,
  paid_on date not null default current_date,
  amount numeric(12,2),
  txn_id uuid references public.ops_money_txns (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (bill_id, due_on)
);

-- One email per bill, due date and reminder step.
create table if not exists public.ops_money_reminders_sent (
  bill_id uuid not null references public.ops_money_bills (id) on delete cascade,
  due_on date not null,
  days_before integer not null,
  sent_at timestamptz not null default now(),
  primary key (bill_id, due_on, days_before)
);

-- ───────────────────────── Sales + machine terms ─────────────────────────
create table if not exists public.ops_money_sales_daily (
  machine_id uuid not null references public.machines (id) on delete cascade,
  day date not null,
  source text not null check (source in ('haha', 'vtm')),
  gross numeric(12,2) not null default 0,
  tax numeric(12,2) not null default 0,
  refunds numeric(12,2) not null default 0,
  orders integer not null default 0,
  units integer not null default 0,
  cogs numeric(12,2) not null default 0,
  cogs_missing_units integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (machine_id, day)
);
comment on column public.ops_money_sales_daily.gross is 'What customers paid, sales tax included, refunds taken out.';
comment on column public.ops_money_sales_daily.cogs_missing_units is 'Units sold with no known cost price; cogs leaves them out.';

create table if not exists public.ops_money_machine_terms (
  machine_id uuid primary key references public.machines (id) on delete cascade,
  commission text not null default 'none' check (commission in ('none', 'pct_net_sales', 'pct_profit', 'pct_profit_min')),
  pct numeric(6,4) not null default 0 check (pct >= 0 and pct <= 1),
  monthly_min numeric(10,2) not null default 0,
  processing_pct numeric(6,4) not null default 0 check (processing_pct >= 0 and processing_pct < 1),
  monthly_fee numeric(10,2) not null default 0,
  equipment_cost numeric(12,2),
  notes text,
  updated_at timestamptz not null default now()
);
comment on column public.ops_money_machine_terms.commission is 'none; pct_net_sales = pct of sales less tax; pct_profit = pct of profit; pct_profit_min = greater of pct of profit or monthly_min.';

-- ───────────────────────── Settings ─────────────────────────
create table if not exists public.ops_money_settings (
  id boolean primary key default true check (id),
  free_cash_floor numeric(12,2) not null default 1500,
  sales_tax_rate numeric(6,4) not null default 0.089,
  remind_to text not null default 'jordan@boogies-atl.com',
  checks jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
insert into public.ops_money_settings (id) values (true) on conflict (id) do nothing;
comment on column public.ops_money_settings.checks is 'Books checklist answers the app can''t work out itself, e.g. {"autopay": true, "inventory_counted_on": "2026-12-20"}.';

-- ───────────────────────── Edit log + locks ─────────────────────────
create table if not exists public.ops_money_edit_log (
  id bigserial primary key,
  table_name text not null,
  row_id text,
  action text not null,
  old_row jsonb,
  new_row jsonb,
  changed_by uuid default auth.uid(),
  changed_at timestamptz not null default now()
);
create index if not exists ops_money_edit_log_row_idx on public.ops_money_edit_log (table_name, row_id);

create or replace function public.ops_money_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(coalesce(new, old));
begin
  insert into public.ops_money_edit_log (table_name, row_id, action, old_row, new_row)
  values (tg_table_name, coalesce(r ->> 'id', r ->> 'month', r ->> 'bill_id'), lower(tg_op),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

create or replace function public.ops_money_txn_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and public.ops_money_month_closed(old.posted_on) then
    raise exception 'That month is closed. Reopen it on Money → P&L to change it.';
  end if;
  if tg_op in ('INSERT', 'UPDATE') and public.ops_money_month_closed(new.posted_on) then
    raise exception 'That month is closed. Reopen it on Money → P&L to change it.';
  end if;
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return coalesce(new, old);
end $$;

drop trigger if exists ops_money_txns_guard on public.ops_money_txns;
create trigger ops_money_txns_guard before insert or update or delete on public.ops_money_txns
  for each row execute function public.ops_money_txn_guard();

drop trigger if exists ops_money_receipts_touch on public.ops_money_receipts;
create trigger ops_money_receipts_touch before update on public.ops_money_receipts
  for each row execute function public.ops_set_updated_at();

do $$
declare t text;
begin
  foreach t in array array['ops_money_txns', 'ops_money_receipts', 'ops_money_bills', 'ops_money_bill_payments',
                           'ops_money_months', 'ops_money_machine_terms', 'ops_money_accounts', 'ops_money_balances'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.ops_money_audit()', t || '_audit', t);
  end loop;
end $$;

-- ───────────────────────── Access: owner only ─────────────────────────
do $$
declare t text;
begin
  foreach t in array array['ops_money_accounts', 'ops_money_balances', 'ops_money_categories', 'ops_money_months',
                           'ops_money_statements', 'ops_money_receipts', 'ops_money_txns', 'ops_money_bills',
                           'ops_money_bill_payments', 'ops_money_reminders_sent', 'ops_money_sales_daily',
                           'ops_money_machine_terms', 'ops_money_settings', 'ops_money_edit_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "owner only" on public.%I', t);
    execute format('create policy "owner only" on public.%I for all to authenticated using (public.ops_role() = ''owner'') with check (public.ops_role() = ''owner'')', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
-- The edit log is append-only, even for the owner.
revoke update, delete on public.ops_money_edit_log from authenticated;
grant usage on sequence public.ops_money_edit_log_id_seq to authenticated;
grant execute on function public.ops_money_month_closed(date) to authenticated;

-- Private bucket for receipts and statements. Owner only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ops-money', 'ops-money', false, 20971520,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf', 'text/csv', 'text/plain'])
on conflict (id) do nothing;

drop policy if exists "ops money owner only" on storage.objects;
create policy "ops money owner only" on storage.objects for all to authenticated
  using (bucket_id = 'ops-money' and public.ops_role() = 'owner')
  with check (bucket_id = 'ops-money' and public.ops_role() = 'owner');
