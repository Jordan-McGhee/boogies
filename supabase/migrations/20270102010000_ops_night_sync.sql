-- One more sales sync at 11:55 PM Eastern, which sends the day's summary to phones with alerts on.
-- Cron runs on UTC, so it fires at both 03:55 (summer) and 04:55 (winter). The other one is only an
-- extra sync: money-sync sends the summary when it's 11:55 PM in Atlanta, once a day.
-- Safe to run more than once: a schedule with the same name is replaced.
select cron.schedule('money-sync-night', '55 3,4 * * *', $$select private.call_money_sync('sync')$$);
