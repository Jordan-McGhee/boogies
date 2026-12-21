-- Schedules for the Money section (see supabase/functions/money-sync).
-- Run this after the money-sync function is deployed.
--   * Every hour at :10: Mercury balances + transactions and HaHa sales.
--   * 8 AM Eastern (13:00 UTC; 9 AM in daylight saving time): bill reminder emails.

create or replace function private.call_money_sync(p_mode text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform net.http_post(
    url := 'https://snykguveftohcgsuhimt.supabase.co/functions/v1/money-sync',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object('mode', p_mode),
    timeout_milliseconds := 60000
  );
exception when others then
  raise warning 'money sync call failed: %', sqlerrm;
end;
$$;
revoke all on function private.call_money_sync(text) from public, anon, authenticated;

select cron.unschedule('money-sync-hourly') where exists (select 1 from cron.job where jobname = 'money-sync-hourly');
select cron.unschedule('money-reminders') where exists (select 1 from cron.job where jobname = 'money-reminders');
select cron.schedule('money-sync-hourly', '10 * * * *', $$select private.call_money_sync('sync')$$);
select cron.schedule('money-reminders', '0 13 * * *', $$select private.call_money_sync('reminders')$$);
