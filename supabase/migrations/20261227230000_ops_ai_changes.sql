-- Ask Boogie: every change the in-app AI makes, after the owner taps APPLY.
-- One row per APPLY: the owner's words, what Boogie said, and each field's before and after,
-- so any change can be undone from the app and a later Claude session can read what changed.
-- Owner only. Rows are never deleted by the app; UNDO sets undone_at.
create table if not exists public.ops_ai_changes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  page text,                       -- where the owner was, e.g. /money/bills
  asked text not null,             -- the owner's words
  reply text,                      -- what Boogie answered
  changes jsonb not null,          -- [{ op, table, id, field, label, before, after }]
  by_email text default lower(coalesce(auth.jwt() ->> 'email', '')),
  undone_at timestamptz,
  undo_note text                   -- what couldn't be undone, if anything
);
create index if not exists ops_ai_changes_created_idx on public.ops_ai_changes (created_at desc);

alter table public.ops_ai_changes enable row level security;

drop policy if exists "owner reads and writes ai changes" on public.ops_ai_changes;
create policy "owner reads and writes ai changes" on public.ops_ai_changes
  for all to authenticated using (public.ops_role() = 'owner') with check (public.ops_role() = 'owner');

comment on table public.ops_ai_changes is 'Ask Boogie change log (owner only). Read this to see what was changed from inside the app.';
