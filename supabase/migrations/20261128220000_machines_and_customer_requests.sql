-- Shared machine registry + customer request form.
-- Machine rows (codes, venues) are NOT seeded here because this repo is public:
-- the codes are what proves a customer is standing at a machine.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------------------------------------------------------------- machines
create table public.machines (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[0-9]{4}$'),
  venue text not null,
  machine_type text,
  vertical text not null check (vertical in ('mini_market', 'nicotine_tobacco', 'pickleball')),
  city text,
  placed_on date,
  status text not null default 'active' check (status in ('active', 'inactive')),
  notes text,
  haha_market_id text unique,
  created_at timestamptz not null default now()
);
alter table public.machines enable row level security;
comment on table public.machines is 'Machine registry. code = the 4 digits under the QR sticker. Only active machines accept customer requests.';

-- ------------------------------------------------------- customer requests
create table public.customer_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  machine_id uuid not null references public.machines (id),
  kind text not null check (kind in ('product', 'issue', 'refund', 'overcharge')),
  category text,
  product text,
  issue text,
  reason text,
  details text,
  order_date date,
  order_time time,
  amount_cents integer check (amount_cents between 1 and 50000),
  card_last4 text check (card_last4 ~ '^[0-9]{4}$'),
  email text,
  status text not null default 'new' check (status in ('new', 'in_progress', 'resolved', 'spam')),
  client_hash text
);
alter table public.customer_requests enable row level security;
create index customer_requests_created_idx on public.customer_requests (created_at desc);
create index customer_requests_machine_kind_idx on public.customer_requests (machine_id, kind);
comment on table public.customer_requests is 'Submissions from /request. Written only through submit_customer_request().';

-- ---------------------------------------------------- rate limit bookkeeping
create table private.request_attempts (
  id bigint generated always as identity primary key,
  client_hash text not null,
  action text not null check (action in ('lookup', 'submit')),
  success boolean not null,
  created_at timestamptz not null default now()
);
create index request_attempts_lookup_idx on private.request_attempts (client_hash, action, created_at desc);

-- Hash of the caller's IP (never stored raw).
create or replace function private.client_hash()
returns text
language sql
stable
set search_path = ''
as $$
  select encode(
    extensions.digest(
      coalesce(
        split_part(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ',', 1),
        'unknown'
      ) || ':boogies',
      'sha256'
    ),
    'hex'
  );
$$;

-- ------------------------------------------------------------- lookup_machine
create or replace function public.lookup_machine(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text := private.client_hash();
  v_fails int;
  v_machine public.machines%rowtype;
begin
  -- tidy old attempts
  delete from private.request_attempts where created_at < now() - interval '1 day';

  select count(*) into v_fails
  from private.request_attempts
  where client_hash = v_hash and action = 'lookup' and not success
    and created_at > now() - interval '10 minutes';

  if v_fails >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited');
  end if;

  select * into v_machine
  from public.machines
  where code = p_code and status = 'active';

  insert into private.request_attempts (client_hash, action, success)
  values (v_hash, 'lookup', found);

  if v_machine.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  return jsonb_build_object('ok', true, 'venue', v_machine.venue, 'vertical', v_machine.vertical);
end;
$$;

-- --------------------------------------------------- submit_customer_request
create or replace function public.submit_customer_request(
  p_code text,
  p_kind text,
  p_payload jsonb,
  p_honeypot text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text := private.client_hash();
  v_recent int;
  v_machine_id uuid;
  v_vertical text;
  v_category text := nullif(btrim(p_payload ->> 'category'), '');
  v_product text := nullif(btrim(p_payload ->> 'product'), '');
  v_issue text := nullif(btrim(p_payload ->> 'issue'), '');
  v_reason text := nullif(btrim(p_payload ->> 'reason'), '');
  v_details text := nullif(btrim(p_payload ->> 'details'), '');
  v_email text := lower(nullif(btrim(p_payload ->> 'email'), ''));
  v_last4 text := nullif(btrim(p_payload ->> 'card_last4'), '');
  v_amount int;
  v_date date;
  v_time time;
begin
  -- Bots fill the hidden field: pretend it worked, store nothing.
  if coalesce(p_honeypot, '') <> '' then
    return jsonb_build_object('ok', true);
  end if;

  select count(*) into v_recent
  from private.request_attempts
  where client_hash = v_hash and action = 'submit'
    and created_at > now() - interval '1 hour';
  if v_recent >= 10 then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited');
  end if;

  select id, vertical into v_machine_id, v_vertical
  from public.machines
  where code = p_code and status = 'active';
  if v_machine_id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  if p_kind not in ('product', 'issue', 'refund', 'overcharge') then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;

  -- Length caps on every free-text field.
  if length(coalesce(v_category, '')) > 40 or length(coalesce(v_product, '')) > 120
     or length(coalesce(v_issue, '')) > 40 or length(coalesce(v_reason, '')) > 60
     or length(coalesce(v_details, '')) > 500 or length(coalesce(v_email, '')) > 200 then
    return jsonb_build_object('ok', false, 'reason', 'invalid', 'message', 'Some answers are too long.');
  end if;

  if p_kind = 'product' then
    if v_category is null or v_product is null or length(v_product) < 2 then
      return jsonb_build_object('ok', false, 'reason', 'invalid', 'message', 'Tell us the category and product.');
    end if;
  elsif p_kind = 'issue' then
    if v_issue is null or v_details is null or length(v_details) < 3 then
      return jsonb_build_object('ok', false, 'reason', 'invalid', 'message', 'Tell us what is wrong.');
    end if;
  else
    -- refund (nicotine & tobacco machines) / overcharge (mini markets)
    if (p_kind = 'overcharge') <> (v_vertical = 'mini_market') then
      return jsonb_build_object('ok', false, 'reason', 'invalid');
    end if;
    begin
      v_amount := (p_payload ->> 'amount_cents')::int;
      v_date := (p_payload ->> 'order_date')::date;
      v_time := nullif(p_payload ->> 'order_time', '')::time;
    exception when others then
      return jsonb_build_object('ok', false, 'reason', 'invalid', 'message', 'Check the date, time and amount.');
    end;
    if v_reason is null or v_amount is null or v_amount < 1 or v_amount > 50000
       or v_last4 is null or v_last4 !~ '^[0-9]{4}$'
       or v_email is null or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
       or v_date is null then
      return jsonb_build_object('ok', false, 'reason', 'invalid', 'message', 'Check the form and try again.');
    end if;
    -- current_date is UTC; allow a day of slack for evenings in Atlanta.
    if v_date > current_date + 1 then
      return jsonb_build_object('ok', false, 'reason', 'invalid', 'message', 'That date is in the future.');
    end if;
    if p_kind = 'overcharge' and v_date < current_date - 15 then
      return jsonb_build_object('ok', false, 'reason', 'invalid', 'message', 'Orders older than 14 days can''t be reviewed.');
    end if;
  end if;

  insert into public.customer_requests (
    machine_id, kind, category, product, issue, reason, details,
    order_date, order_time, amount_cents, card_last4, email, client_hash
  ) values (
    v_machine_id, p_kind,
    case when p_kind = 'product' then v_category end,
    case when p_kind = 'product' then v_product end,
    case when p_kind = 'issue' then v_issue end,
    case when p_kind in ('refund', 'overcharge') then v_reason end,
    v_details,
    case when p_kind in ('refund', 'overcharge') then v_date end,
    case when p_kind in ('refund', 'overcharge') then v_time end,
    case when p_kind in ('refund', 'overcharge') then v_amount end,
    case when p_kind in ('refund', 'overcharge') then v_last4 end,
    case when p_kind in ('refund', 'overcharge') then v_email end,
    v_hash
  );

  insert into private.request_attempts (client_hash, action, success)
  values (v_hash, 'submit', true);

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.lookup_machine(text) from public;
revoke all on function public.submit_customer_request(text, text, jsonb, text) from public;
grant execute on function public.lookup_machine(text) to anon, authenticated;
grant execute on function public.submit_customer_request(text, text, jsonb, text) to anon, authenticated;
