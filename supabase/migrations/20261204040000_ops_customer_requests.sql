-- Customer requests in the ops app (owner only).
--   * Statuses per kind:
--       product:            new, ordered, stocked, declined
--       refund/overcharge:  new, refunded, denied
--       issue:              new, fixing, fixed
--       any kind:           spam
--   * Only the owner can read requests or change their status. Restockers and strangers get
--     nothing, whatever the app shows. Customers still write only through submit_customer_request().

-- Move any rows on the old statuses to the new ones.
alter table public.customer_requests drop constraint if exists customer_requests_status_check;
update public.customer_requests set status = case
    when kind = 'product' then 'ordered'
    when kind = 'issue' then 'fixing'
    else 'new' end
  where status = 'in_progress';
update public.customer_requests set status = case
    when kind = 'product' then 'stocked'
    when kind = 'issue' then 'fixed'
    else 'refunded' end
  where status = 'resolved';

alter table public.customer_requests add constraint customer_requests_status_check check (
  status in ('new', 'spam')
  or (kind = 'product' and status in ('ordered', 'stocked', 'declined'))
  or (kind in ('refund', 'overcharge') and status in ('refunded', 'denied'))
  or (kind = 'issue' and status in ('fixing', 'fixed'))
);

alter table public.customer_requests add column if not exists status_changed_at timestamptz;

-- Owner only. (RLS was already on with no policies, so nobody could read rows until now.)
drop policy if exists "owner reads requests" on public.customer_requests;
create policy "owner reads requests" on public.customer_requests
  for select to authenticated using (public.ops_role() = 'owner');
drop policy if exists "owner updates requests" on public.customer_requests;
create policy "owner updates requests" on public.customer_requests
  for update to authenticated using (public.ops_role() = 'owner') with check (public.ops_role() = 'owner');

-- Belt and braces: the app may change the status and nothing else, and never insert or delete.
revoke all on public.customer_requests from anon, authenticated;
grant select on public.customer_requests to authenticated;
grant update (status) on public.customer_requests to authenticated;

-- Stamp when the status last changed.
create or replace function public.customer_requests_status_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    new.status_changed_at := now();
  end if;
  return new;
end $$;
revoke all on function public.customer_requests_status_stamp() from public, anon, authenticated;

drop trigger if exists customer_requests_status_stamp on public.customer_requests;
create trigger customer_requests_status_stamp before update on public.customer_requests
  for each row execute function public.customer_requests_status_stamp();
