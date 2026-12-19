-- Trip drafts and per-machine notes.
--
-- Drafts: one per person, saved while they work and turned into a trip on submit. They
-- live in their own table, so a draft never counts toward owed totals, last restock dates,
-- trip emails or notifications. The person edits their own; Jordan can see everyone's.
-- Photos added to a draft upload to <uid>/drafts/ in ops-photos and are linked to the
-- trip on submit.
--
-- Machine notes: each machine on a trip can carry its own note. The note from a machine's
-- latest trip shows on Pack and Log until the next trip there. Note edits go in the trip's
-- edit history, and a restocker's edit tells Jordan in the app.

create table if not exists public.ops_trip_drafts (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null unique references public.ops_members (id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  photo_paths text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger ops_trip_drafts_updated_at before update on public.ops_trip_drafts
  for each row execute function public.ops_set_updated_at();

alter table public.ops_trip_drafts enable row level security;
create policy "own draft, owner sees all" on public.ops_trip_drafts for select to authenticated
  using (member_id = public.ops_member_id() or public.ops_role() = 'owner');
create policy "start own draft" on public.ops_trip_drafts for insert to authenticated
  with check (member_id = public.ops_member_id());
create policy "edit own draft" on public.ops_trip_drafts for update to authenticated
  using (member_id = public.ops_member_id()) with check (member_id = public.ops_member_id());
create policy "discard own draft" on public.ops_trip_drafts for delete to authenticated
  using (member_id = public.ops_member_id());
revoke all on public.ops_trip_drafts from anon;

alter table public.ops_trip_machines add column if not exists note text
  check (note is null or length(note) <= 1000);

-- Each machine's latest (non-archived) trip and that trip's note for it. Everyone on the
-- team sees every machine's note, including from trips they can't open.
create or replace function public.ops_last_machine_notes()
returns table (machine_id uuid, trip_id uuid, trip_date date, note text, author text)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct on (tm.machine_id) tm.machine_id, t.id, t.trip_date, tm.note, m.display_name
  from public.ops_trip_machines tm
  join public.ops_trips t on t.id = tm.trip_id and t.archived_at is null
  left join public.ops_members m on m.id = t.member_id
  where public.ops_role() is not null
  order by tm.machine_id, t.trip_date desc, t.created_at desc
$$;
revoke all on function public.ops_last_machine_notes() from public, anon;
grant execute on function public.ops_last_machine_notes() to authenticated;

create or replace function public.ops_trip_machine_note_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  venue text;
  who text;
  day date;
begin
  if new.note is not distinct from old.note then return new; end if;
  select m.venue into venue from public.machines m where m.id = new.machine_id;
  insert into public.ops_edit_log (trip_id, editor_id, changes)
  values (new.trip_id, auth.uid(), jsonb_build_object('machine_note:' || coalesce(venue, 'machine'), jsonb_build_array(old.note, new.note)));
  if coalesce(public.ops_role(), 'owner') <> 'owner' then
    select t.trip_date, mm.display_name into day, who
    from public.ops_trips t left join public.ops_members mm on mm.id = t.member_id where t.id = new.trip_id;
    insert into public.ops_notifications (kind, title, body, link, trip_id)
    values ('edit', to_char(day, 'Mon FMDD') || ' trip was edited',
            'Changed by ' || coalesce(who, 'a restocker') || ': ' || coalesce(venue, 'machine') || ' note',
            '/ops/trips/' || new.trip_id, new.trip_id);
  end if;
  return new;
end;
$$;
revoke all on function public.ops_trip_machine_note_audit() from public, anon;
create trigger ops_trip_machines_note_audit after update of note on public.ops_trip_machines
  for each row execute function public.ops_trip_machine_note_audit();
