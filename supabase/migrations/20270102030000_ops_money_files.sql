-- Simpler Money pages (2027-01-02): drop any file any day, and a list of what each one changed
-- to check off. Owner only, like the rest of ops_money_*. Safe to run more than once.
-- Run this BEFORE the code is merged.

-- ───────────── Files: an account is found after the upload, not picked before it ─────────────
alter table public.ops_money_statements alter column account_id drop not null;
alter table public.ops_money_statements add column if not exists file_name text;
alter table public.ops_money_statements add column if not exists kind text check (kind in ('screen', 'statement', 'other'));
alter table public.ops_money_statements add column if not exists as_of date;
alter table public.ops_money_statements add column if not exists statement_balance numeric(12,2);
comment on column public.ops_money_statements.as_of is 'The day the numbers on the file are from: date in the image, then the file name, then the day it was added.';
comment on column public.ops_money_statements.closing_balance is 'Balance shown on the file, owed (positive) for cards.';

alter table public.ops_money_receipts add column if not exists file_name text;
alter table public.ops_money_receipts add column if not exists account_id uuid references public.ops_money_accounts (id) on delete set null;
comment on column public.ops_money_receipts.account_id is 'Account the owner picked when no ledger line says which one paid.';

-- ───────────── What each file changed, until the owner checks it off ─────────────
create table if not exists public.ops_money_updates (
  id uuid primary key default gen_random_uuid(),
  account_id uuid references public.ops_money_accounts (id) on delete cascade,
  statement_id uuid references public.ops_money_statements (id) on delete cascade,
  txn_id uuid references public.ops_money_txns (id) on delete cascade,
  bill_id uuid references public.ops_money_bills (id) on delete cascade,
  kind text not null check (kind in ('line', 'balance', 'bill', 'ask')),
  title text not null,
  note text,
  before text,
  after text,
  amount numeric(12,2),
  needs boolean not null default false,
  checked_at timestamptz,
  created_at timestamptz not null default now()
);
comment on table public.ops_money_updates is 'Changes already in the books, listed for the owner to check off. Unchecked ones show as To check in the ledger.';
create index if not exists ops_money_updates_open_idx on public.ops_money_updates (created_at desc) where checked_at is null;
create index if not exists ops_money_updates_txn_idx on public.ops_money_updates (txn_id);

alter table public.ops_money_updates enable row level security;
drop policy if exists "owner only" on public.ops_money_updates;
create policy "owner only" on public.ops_money_updates for all to authenticated using (public.ops_role() = 'owner') with check (public.ops_role() = 'owner');
revoke all on public.ops_money_updates from anon;
grant select, insert, update, delete on public.ops_money_updates to authenticated;

-- ───────────── Sales tax is due the 20th ─────────────
-- It had slid to the 21st after a 20th that fell on a Sunday.
update public.ops_money_bills set next_due = date_trunc('month', next_due)::date + 19
where kind = 'tax' and repeat = 'monthly' and active and extract(day from next_due) between 21 and 23;
