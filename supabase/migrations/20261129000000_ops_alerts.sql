-- Email alerts for the restock tracker (see supabase/functions/ops-alerts).
--   * New trips: one email each to Jordan, a minute or so after they're saved.
--   * Expiring stock: a morning digest of anything due in the next 14 days.
-- Trip edits never email; they show up as in-app notices only.
--
-- Run this after the ops-alerts function is deployed.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

alter table public.ops_trips add column if not exists emailed_at timestamptz;
-- Trips that exist before alerts are switched on (including the backfill) are not emailed.
update public.ops_trips set emailed_at = coalesce(emailed_at, now());
create index if not exists ops_trips_unemailed_idx on public.ops_trips (created_at) where emailed_at is null;

create table if not exists public.ops_alert_log (
  kind text not null,
  day date not null,
  sent_at timestamptz not null default now(),
  primary key (kind, day)
);
alter table public.ops_alert_log enable row level security;  -- no policies: service role only

create or replace function private.call_ops_alerts(p_mode text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform net.http_post(
    url := 'https://snykguveftohcgsuhimt.supabase.co/functions/v1/ops-alerts',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object('mode', p_mode),
    timeout_milliseconds := 15000
  );
exception when others then
  raise warning 'ops alert call failed: %', sqlerrm;
end;
$$;
revoke all on function private.call_ops_alerts(text) from public, anon, authenticated;

select cron.schedule('ops-alerts-trips', '*/5 * * * *', $$select private.call_ops_alerts('trips')$$);
-- 13:00 UTC is 8 AM Eastern (9 AM during daylight saving time).
select cron.schedule('ops-alerts-digest', '0 13 * * *', $$select private.call_ops_alerts('digest')$$);
