-- Photo changes made in Edit trip go in the trip's edit history, and a restocker's change
-- tells Jordan in the app, like other edits. The app calls this after adding or removing
-- photos; it checks that the caller may edit the trip.

create or replace function public.ops_log_photo_changes(p_trip uuid, p_added integer, p_removed integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t record;
  who text;
begin
  if coalesce(p_added, 0) <= 0 and coalesce(p_removed, 0) <= 0 then return; end if;
  select tr.id, tr.trip_date, tr.member_id, tr.paid_at into t from public.ops_trips tr where tr.id = p_trip;
  if t.id is null then raise exception 'no such trip'; end if;
  if public.ops_role() is null then raise exception 'not a team member'; end if;
  if public.ops_role() <> 'owner' and (t.member_id <> public.ops_member_id() or t.paid_at is not null) then
    raise exception 'not your trip';
  end if;
  insert into public.ops_edit_log (trip_id, editor_id, changes)
  values (p_trip, auth.uid(), jsonb_build_object('photos', jsonb_build_array(greatest(p_added, 0), greatest(p_removed, 0))));
  if public.ops_role() <> 'owner' then
    select display_name into who from public.ops_members where id = t.member_id;
    insert into public.ops_notifications (kind, title, body, link, trip_id)
    values ('edit', to_char(t.trip_date, 'Mon FMDD') || ' trip was edited',
            'Changed by ' || coalesce(who, 'a restocker') || ': photos', '/ops/trips/' || p_trip, p_trip);
  end if;
end;
$$;
revoke all on function public.ops_log_photo_changes(uuid, integer, integer) from public, anon;
grant execute on function public.ops_log_photo_changes(uuid, integer, integer) to authenticated;
