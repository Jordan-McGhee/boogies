-- Par levels (2026-12-19). Default pars (a full slot) come from Jordan's slot counts in
-- src/ops/lib/parRules.ts. This table only holds the ones Jordan changes in the app.
-- par = 0 means "not stocked in this machine": the Par page hides it.

create table if not exists public.ops_par_levels (
  machine_id uuid not null references public.machines(id) on delete cascade,
  product_id uuid not null references public.ops_products(id) on delete cascade,
  par integer not null check (par >= 0 and par <= 500),
  updated_by uuid references public.ops_members(id) default public.ops_member_id(),
  updated_at timestamptz not null default now(),
  primary key (machine_id, product_id)
);
comment on table public.ops_par_levels is 'Owner overrides of the full-slot par per machine and product. 0 = not stocked there.';

alter table public.ops_par_levels enable row level security;

drop policy if exists "team reads pars" on public.ops_par_levels;
create policy "team reads pars" on public.ops_par_levels
  for select to authenticated using (public.ops_role() is not null);

drop policy if exists "owner manages pars" on public.ops_par_levels;
create policy "owner manages pars" on public.ops_par_levels
  for all to authenticated using (public.ops_role() = 'owner') with check (public.ops_role() = 'owner');

create or replace function public.ops_par_levels_touch() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := ops_member_id();
  return new;
end $$;
drop trigger if exists ops_par_levels_touch on public.ops_par_levels;
create trigger ops_par_levels_touch before insert or update on public.ops_par_levels
  for each row execute function public.ops_par_levels_touch();

grant select, insert, update, delete on public.ops_par_levels to authenticated;

-- Jordan no longer sells these (2026-12-19): hide them in every mini market.
insert into public.ops_par_levels (machine_id, product_id, par)
select m.id, p.id, 0
from public.machines m cross join public.ops_products p
where m.vertical = 'mini_market' and p.name ~* '^(rice krispy treats|poptarts|rx bar)'
on conflict (machine_id, product_id) do nothing;
