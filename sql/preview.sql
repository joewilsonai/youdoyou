-- For the standalone YouDoYou database. Apply as the database owner.
-- Only a trusted server may supply the verified account ID, owner flag and
-- maximum cost of one operation. Timeouts keep their full reservation.
begin;

create schema if not exists ydy_preview;
revoke all on schema ydy_preview from public, anon, authenticated, service_role;

create table if not exists ydy_preview.control (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false
);
-- The database owner sets the hosted cap in millionths of a US dollar.
-- Enabling AI never sets or raises the cap. Reapplying preserves the chosen amount.
alter table ydy_preview.control add column if not exists
  budget_micros integer not null default 0 check (budget_micros >= 0);
-- An operator may opt into six calls for checked writing and checked notes.
-- Existing and fresh installations retain the three-call limit by default.
alter table ydy_preview.control add column if not exists
  member_calls integer not null default 3 check (member_calls in (3,6));
insert into ydy_preview.control (singleton) values (true) on conflict do nothing;

create table if not exists ydy_preview.members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  position bigint generated always as identity unique,
  admitted_at timestamptz
);
create index if not exists ydy_preview_queue on ydy_preview.members (position) where admitted_at is null;

-- Only the latest active day needs to be associated with an individual.
create table if not exists ydy_preview.usage (
  user_id uuid primary key references auth.users(id) on delete cascade,
  day date not null,
  hosted integer not null default 0,
  byok integer not null default 0 check (byok between 0 and 30),
  searches integer not null default 0 check (searches between 0 and 12),
  external_reads integer not null default 0 check (external_reads between 0 and 60),
  spent_micros integer not null default 0
);

-- Members default to three hosted calls and can receive six. The owner
-- can use thirty. All of them consume the same shared budget.
alter table ydy_preview.usage
  drop constraint if exists usage_hosted_check,
  add constraint usage_hosted_check check (hosted between 0 and 30);

-- Private, single-use receipts contain no prompts or provider identifiers.
-- Expiration discards the ability to release money, never the booked cost.
create table if not exists ydy_preview.reservations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  reserved_micros integer not null check (reserved_micros > 0),
  expires_at timestamptz not null default (clock_timestamp() + interval '90 seconds')
);

-- Site totals intentionally have no reference to an account.
create table if not exists ydy_preview.daily (
  day date primary key,
  spent_micros integer not null default 0,
  runs integer not null default 0 check (runs >= 0)
);
-- Replace earlier fixed ceilings. A lower cap must never erase prior spend.
alter table ydy_preview.usage
  drop constraint if exists usage_spent_micros_check,
  add constraint usage_spent_micros_check check (spent_micros >= 0);
alter table ydy_preview.daily
  drop constraint if exists daily_spent_micros_check,
  add constraint daily_spent_micros_check check (spent_micros >= 0);
revoke all on all tables in schema ydy_preview from public, anon, authenticated, service_role;
revoke all on all sequences in schema ydy_preview from public, anon, authenticated, service_role;

create or replace function public.ydy_access(
  p_user uuid, p_owner boolean, p_action text, p_micros integer default 0
) returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  today date;
  is_enabled boolean;
  daily_budget integer;
  member_limit integer;
  requested_limit integer := case when p_action in ('status6','hosted6') then 6 else 3 end;
  state text := 'active';
  people_count integer;
  wait_count integer;
  used integer := 0;
  allowance integer := case p_action when 'search' then 12 when 'byok' then 30 when 'external' then 60
    else case when p_owner then 30 else 3 end end;
  reservation_id uuid;
  site ydy_preview.daily%rowtype;
  account ydy_preview.usage%rowtype;
  result jsonb;
  closed constant jsonb := '{"status":"closed","enabled":false,"owner":false,"people":0,"waiting":0,"used":0,"limit":0,"spentMicros":0,"budgetMicros":0,"runs":0}';
begin
  -- Both controls must opt in. Normalize before any checks or accounting.
  if p_action = 'hosted6' then p_action := 'hosted';
  elsif p_action = 'status6' then p_action := 'status';
  end if;
  if p_user is null or p_owner is null or p_action is null or p_micros is null
    or p_action not in ('status','hosted','byok','search','external','metrics','enable','disable')
    or (not p_owner and p_action in ('metrics','enable','disable'))
    or (p_action = 'hosted' and p_micros <= 0)
    or (p_action <> 'hosted' and p_micros <> 0) then
    return closed;
  end if;

  perform 1 from auth.users where id = p_user for key share;
  if not found then return closed; end if;

  -- All admission and reservation decisions serialize on this one row.
  -- Writing it also prevents a stale repeatable-read snapshot from succeeding.
  update ydy_preview.control
    set enabled = case p_action when 'enable' then true when 'disable' then false else enabled end
    where singleton returning enabled, budget_micros, member_calls into strict is_enabled, daily_budget, member_limit;
  if not p_owner and p_action in ('status','hosted') then allowance := least(member_limit, requested_limit); end if;
  today := (clock_timestamp() at time zone 'America/Chicago')::date;

  if p_owner then
    delete from ydy_preview.members where user_id = p_user;
  else
    insert into ydy_preview.members(user_id) values (p_user) on conflict do nothing;
  end if;
  -- Fill any released seats in arrival order, even when someone new calls first.
  update ydy_preview.members set admitted_at = clock_timestamp()
  where user_id in (
    select user_id from ydy_preview.members where admitted_at is null order by position
    limit (select greatest(0, 50 - count(*)) from ydy_preview.members where admitted_at is not null)
  );
  select count(admitted_at), count(*) - count(admitted_at)
    into people_count, wait_count from ydy_preview.members;
  if not p_owner and not exists (
    select from ydy_preview.members where user_id = p_user and admitted_at is not null
  ) then state := 'waiting'; end if;

  insert into ydy_preview.daily(day) values (today) on conflict do nothing;
  select * into strict site from ydy_preview.daily where day = today;

  if state = 'active' then
    insert into ydy_preview.usage(user_id, day) values (p_user, today)
      on conflict (user_id) do update set
        day = today, hosted = 0, byok = 0, searches = 0, external_reads = 0, spent_micros = 0
      where ydy_preview.usage.day <> today;
    select * into strict account from ydy_preview.usage where user_id = p_user;
    used := case p_action when 'byok' then account.byok when 'search' then account.searches
      when 'external' then account.external_reads else account.hosted end;

    if p_action in ('hosted','byok','search','external') then
      if p_action in ('hosted','byok') and not is_enabled then
        state := 'paused';
      elsif used >= allowance then
        state := 'limit';
      elsif p_action = 'hosted' and p_micros > daily_budget - site.spent_micros then
        state := 'budget';
      else
        if p_action = 'hosted' then
          delete from ydy_preview.reservations where expires_at <= clock_timestamp() or day <> today;
          insert into ydy_preview.reservations(user_id, day, reserved_micros)
            values (p_user, today, p_micros) returning id into strict reservation_id;
          update ydy_preview.daily set runs = runs + 1, spent_micros = spent_micros + p_micros
            where day = today returning * into strict site;
        end if;
        update ydy_preview.usage set
          hosted = hosted + (p_action = 'hosted')::integer,
          byok = byok + (p_action = 'byok')::integer,
          searches = searches + (p_action = 'search')::integer,
          external_reads = external_reads + (p_action = 'external')::integer,
          spent_micros = spent_micros + p_micros
        where user_id = p_user;
        used := used + 1;
      end if;
    end if;
  end if;

  result := jsonb_build_object(
    'status', state, 'owner', p_owner, 'enabled', is_enabled,
    'people', people_count, 'waiting', wait_count, 'budgetMicros', daily_budget,
    'used', used, 'limit', allowance, 'runs', site.runs, 'spentMicros', site.spent_micros
  );
  if reservation_id is not null then
    result := result || jsonb_build_object('reservationId', reservation_id);
  end if;
  if p_action = 'metrics' and p_owner then
    result := result || jsonb_build_object('members', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', m.user_id, 'admittedAt', m.admitted_at,
        'runs', coalesce(u.hosted, 0), 'spentMicros', coalesce(u.spent_micros, 0)
      ) order by m.position), '[]'::jsonb)
      from ydy_preview.members m
      left join ydy_preview.usage u on u.user_id = m.user_id and u.day = today
      where m.admitted_at is not null
    ));
  end if;
  return result;
end;
$$;

revoke all on function public.ydy_access(uuid, boolean, text, integer) from public, anon, authenticated;
grant execute on function public.ydy_access(uuid, boolean, text, integer) to service_role;
-- Settle on the same lock as admission. Removing a receipt and updating
-- both totals is one transaction. A replay, wrong account, expired receipt
-- or missing account can never release funds from a different run or day.
create or replace function public.ydy_settle_hosted(
  p_user uuid, p_reservation uuid, p_micros integer
) returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  today date;
  unused integer;
  used integer;
  total integer;
  is_enabled boolean;
  daily_budget integer;
begin
  if p_user is null or p_reservation is null or p_micros is null or p_micros <= 0 then
    return null;
  end if;
  perform 1 from auth.users where id = p_user for key share;
  if not found then return null; end if;
  update ydy_preview.control set enabled = enabled where singleton
    returning enabled, budget_micros into strict is_enabled, daily_budget;
  today := (clock_timestamp() at time zone 'America/Chicago')::date;
  delete from ydy_preview.reservations
    where id = p_reservation and user_id = p_user and day = today
      and expires_at > clock_timestamp() and p_micros <= reserved_micros
    returning reserved_micros - p_micros into unused;
  if not found then return null; end if;

  update ydy_preview.usage set spent_micros = spent_micros - unused
    where user_id = p_user and day = today returning hosted into strict used;
  update ydy_preview.daily set spent_micros = spent_micros - unused
    where day = today returning spent_micros into strict total;
  return jsonb_build_object('spentMicros', total, 'used', used,
    'enabled', is_enabled, 'budgetMicros', daily_budget);
end;
$$;
revoke all on function public.ydy_settle_hosted(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.ydy_settle_hosted(uuid, uuid, integer) to service_role;
commit;
