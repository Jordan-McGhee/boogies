-- Contracts and venue commission statements (2026-12-29). Owner only. Safe to run twice.
--
-- One contract can cover several accounts (one agreement, one statement, one check). Its files sit in
-- the private ops-money bucket. A statement is worked out from VTM orders, then locked: locking keeps
-- a full copy of the numbers in "snapshot", so later refunds or new terms never change it.
--
-- This repo is public. Real terms, contacts and files are seeded separately, never from here.
-- Run this before merging the page that uses it.

create table if not exists public.ops_contracts (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) between 1 and 120),   -- as printed on the statement
  code text not null unique check (code ~ '^[A-Z0-9]{2,8}$'),               -- starts each statement number
  pay_to text check (length(pay_to) <= 120),
  deal_note text check (length(deal_note) <= 2000),
  key_terms jsonb not null default '[]'::jsonb check (jsonb_typeof(key_terms) = 'array'),   -- [{"k","v"}]
  flags jsonb not null default '[]'::jsonb check (jsonb_typeof(flags) = 'array'),           -- [{"t","b"}]
  sites jsonb not null default '{}'::jsonb check (jsonb_typeof(sites) = 'object'),          -- machine id -> {"label","address"}
  list_required boolean not null default false,   -- the contract asks for every sale with each check
  layout jsonb,                                   -- the statement sections picked, in order
  bill_id uuid references public.ops_money_bills (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ops_contract_accounts (
  account_id uuid primary key references public.ops_accounts (id) on delete cascade,
  contract_id uuid not null references public.ops_contracts (id) on delete cascade
);
create index if not exists ops_contract_accounts_contract_idx on public.ops_contract_accounts (contract_id);

create table if not exists public.ops_contract_files (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null references public.ops_contracts (id) on delete cascade,
  kind text not null default 'contract' check (kind in ('contract', 'statement', 'report')),
  name text not null check (length(trim(name)) between 1 and 160),
  note text check (length(note) <= 300),
  sha256 text unique check (sha256 ~ '^[0-9a-f]{64}$'),   -- finds the right row when the file is added
  storage_path text,                                      -- null = still waiting for the file
  created_at timestamptz not null default now()
);
create index if not exists ops_contract_files_contract_idx on public.ops_contract_files (contract_id);

-- A new deal starts on the 1st of a month. Months before it keep the terms they had
-- (the oldest terms are the ones in ops_money_machine_terms).
create table if not exists public.ops_commission_changes (
  id uuid primary key default gen_random_uuid(),
  machine_id uuid not null references public.machines (id) on delete cascade,
  starts_on date not null check (extract(day from starts_on) = 1),
  commission text not null check (commission in ('none', 'pct_net_sales', 'pct_profit', 'pct_profit_min')),
  pct numeric(6,4) not null default 0 check (pct >= 0 and pct <= 1),
  monthly_min numeric(10,2) not null default 0 check (monthly_min >= 0),
  note text check (length(note) <= 300),
  created_at timestamptz not null default now(),
  unique (machine_id, starts_on)
);

create table if not exists public.ops_venue_statements (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null references public.ops_contracts (id) on delete cascade,
  number text not null unique,
  period_start date not null,
  period_end date not null check (period_end >= period_start),
  status text not null default 'draft' check (status in ('draft', 'locked')),
  source text not null default 'ops' check (source in ('ops', 'imported')),   -- imported = sent before ops made these
  amount numeric(12,2),
  check_number text check (length(check_number) <= 20),
  message text check (length(message) <= 1000),
  snapshot jsonb,
  file_id uuid references public.ops_contract_files (id) on delete set null,
  locked_at timestamptz,
  created_at timestamptz not null default now(),
  check (status = 'draft' or (amount is not null and (source = 'imported' or snapshot is not null)))
);
create index if not exists ops_venue_statements_contract_idx on public.ops_venue_statements (contract_id, period_start desc);

-- Every VTM order, filled by money-sync. Needed for categories, the sale-by-sale list and late refunds.
create table if not exists public.ops_vtm_orders (
  order_number text primary key,
  machine_id uuid not null references public.machines (id) on delete cascade,
  bought_at timestamptz not null,
  day date not null,                 -- in Atlanta
  product_name text,
  quantity integer not null default 1,
  price numeric(10,2) not null default 0,   -- shelf price each, before tax
  paid numeric(10,2) not null default 0,    -- what the customer paid, tax included
  cogs numeric(10,2) not null default 0,
  status text not null,
  updated_at timestamptz not null default now()
);
create index if not exists ops_vtm_orders_day_idx on public.ops_vtm_orders (day, machine_id);

do $$
declare t text;
begin
  foreach t in array array['ops_contracts', 'ops_contract_accounts', 'ops_contract_files', 'ops_commission_changes',
                           'ops_venue_statements', 'ops_vtm_orders'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "owner only" on public.%I', t);
    execute format('create policy "owner only" on public.%I for all to authenticated using (public.ops_role() = ''owner'') with check (public.ops_role() = ''owner'')', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
  -- Keep every change to the deal and to statements in the books' edit log.
  foreach t in array array['ops_contracts', 'ops_commission_changes', 'ops_venue_statements'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.ops_money_audit()', t || '_audit', t);
  end loop;
end $$;

drop trigger if exists ops_contracts_touch on public.ops_contracts;
create trigger ops_contracts_touch before update on public.ops_contracts
  for each row execute function public.ops_set_updated_at();
