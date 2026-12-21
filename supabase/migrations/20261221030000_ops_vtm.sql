-- VTM (nicotine & tobacco machines): live aisle stock for the Par page, and the link
-- between a VTM machine number and our machines row. Filled by the money-sync function
-- (service role) every hour. Safe to run more than once.

alter table public.machines add column if not exists vtm_machine_no text unique;
comment on column public.machines.vtm_machine_no is '15-digit VTM machine number. money-sync fills it by venue name if empty.';

create table if not exists public.ops_vtm_machines (
  machine_no text primary key,
  machine_id uuid references public.machines (id) on delete set null,
  name text not null,
  status text,
  last_seen timestamptz,
  expires_on timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.ops_vtm_aisles (
  machine_no text not null references public.ops_vtm_machines (machine_no) on delete cascade,
  aisle_no int not null,
  product_name text,
  image_url text,
  current_stock int not null default 0,
  max_stock int not null default 0,
  alert_threshold int not null default 0,
  price numeric(10,2),
  faulted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (machine_no, aisle_no)
);

alter table public.ops_vtm_machines enable row level security;
alter table public.ops_vtm_aisles enable row level security;
revoke all on public.ops_vtm_machines, public.ops_vtm_aisles from anon;
grant select on public.ops_vtm_machines, public.ops_vtm_aisles to authenticated;

-- Everyone on the team can read stock (restockers see Par read-only). Cost prices are not stored here.
drop policy if exists "team reads" on public.ops_vtm_machines;
create policy "team reads" on public.ops_vtm_machines for select to authenticated using (public.ops_role() is not null);
drop policy if exists "team reads" on public.ops_vtm_aisles;
create policy "team reads" on public.ops_vtm_aisles for select to authenticated using (public.ops_role() is not null);
