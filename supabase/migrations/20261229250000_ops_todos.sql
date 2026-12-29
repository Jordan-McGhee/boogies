-- Boogie's To Do: the tasks Jordan types in. Safe to run more than once.
create table if not exists public.ops_todos (
  id uuid primary key default gen_random_uuid(),
  body text not null check (length(trim(body)) between 1 and 300),
  due_on date,
  done_at timestamptz,
  reminded_at timestamptz,   -- when the morning email included it
  created_at timestamptz not null default now()
);
create index if not exists ops_todos_open_idx on public.ops_todos (due_on) where done_at is null;
create index if not exists ops_todos_done_idx on public.ops_todos (done_at desc) where done_at is not null;

alter table public.ops_todos enable row level security;
drop policy if exists "owner manages todos" on public.ops_todos;
create policy "owner manages todos" on public.ops_todos
  for all to authenticated using (public.ops_role() = 'owner') with check (public.ops_role() = 'owner');
grant select, insert, update, delete on public.ops_todos to authenticated;
grant all on public.ops_todos to service_role;
revoke all on public.ops_todos from anon;
