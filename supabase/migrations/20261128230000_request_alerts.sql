-- Email alerts for customer requests (see supabase/functions/request-alerts).
--   * Refunds, overcharges and machine problems: emailed right after insert.
--   * Product requests: one digest each evening at 9 PM Eastern (02:00 UTC,
--     which is 10 PM during daylight saving time).
--
-- The function URL is public anyway (see .env). The function itself only sends
-- alerts that are due, so the call needs no secret.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

alter table public.customer_requests add column if not exists notified_at timestamptz;
create index if not exists customer_requests_unnotified_idx
  on public.customer_requests (kind, created_at) where notified_at is null;

create or replace function private.call_request_alerts(p_mode text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform net.http_post(
    url := 'https://snykguveftohcgsuhimt.supabase.co/functions/v1/request-alerts',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object('mode', p_mode),
    timeout_milliseconds := 10000
  );
exception when others then
  -- An alert problem must never block a customer's submission.
  raise warning 'request alert call failed: %', sqlerrm;
end;
$$;
revoke all on function private.call_request_alerts(text) from public, anon, authenticated;

create or replace function private.on_customer_request_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind <> 'product' then
    perform private.call_request_alerts('urgent');
  end if;
  return null;
end;
$$;
revoke all on function private.on_customer_request_insert() from public, anon, authenticated;

drop trigger if exists customer_requests_alert on public.customer_requests;
create trigger customer_requests_alert
  after insert on public.customer_requests
  for each row execute function private.on_customer_request_insert();

-- Evening digest. Also re-sends any urgent alert a failed call left unsent.
select cron.schedule('request-alerts-digest', '0 2 * * *', $$select private.call_request_alerts('digest')$$);
