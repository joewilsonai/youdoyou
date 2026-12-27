#!/bin/sh
# Run from the repository with a PostgreSQL server bin directory on PATH:
#   env -i PATH="$PATH" HOME="$HOME" sh tests/career-rls.sh
# Optional positional arguments are the preview.sql and vault.sql file paths.
# No connection parameters are accepted. Only a fresh local cluster is used.
set -eu
cd "$(dirname "$0")/.."
command -v postgres >/dev/null || { echo 'Add the PostgreSQL server bin directory to PATH.' >&2; exit 1; }
bindir=$(dirname "$(command -v postgres)")
umask 077
# Keep the Unix socket under macOS's path limit even in nested worktrees.
root=$(mktemp -d /tmp/ydy-career-pg.XXXXXXXX)
pg() { env -i PATH="$bindir:$PATH" HOME="$root" LC_ALL=C "$@"; }
cleanup() {
  if [ -f "$root/db/postmaster.pid" ]; then
    pg pg_ctl -D "$root/db" -w -m immediate stop >/dev/null || return 1
  fi
  rm -r "$root"
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP

pg initdb -D "$root/db" -U postgres -E UTF8 --no-locale --no-sync \
  --auth-local=trust --auth-host=reject >/dev/null
pg pg_ctl -D "$root/db" -w -l "$root/log" \
  -o "-c listen_addresses='' -c unix_socket_directories=. -c unix_socket_permissions=0700" start >/dev/null ||
  { cat "$root/log" >&2; exit 1; }
pg psql -X -qAtw -h "$root/db" -p 5432 -U postgres -d postgres -v ON_ERROR_STOP=1 \
  -v preview="${1:-sql/preview.sql}" -v vault="${2:-sql/vault.sql}" <<'SQL'
\o /dev/null
set plpgsql.check_asserts = on;
do $$ begin
  assert inet_server_addr() is null and current_setting('listen_addresses') = ''
    and current_setting('unix_socket_directories') = '.', 'expected a private socket only';
end $$;
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid stable language sql as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;
-- Exercise both revoking broad client defaults and granting the service explicit access.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
\i :preview
\i :vault
\i sql/feedback.sql

do $$
declare
  t regclass;
  f regprocedure;
  client name;
begin
  foreach client in array array['anon','authenticated'] loop
    assert not has_schema_privilege(client, 'ydy_preview', 'usage'), 'preview schema exposed';
    for t in select oid from pg_class where relnamespace = 'public'::regnamespace
      and starts_with(relname, 'youdoyou_') and relkind = 'r'
    loop
      assert (select relrowsecurity from pg_class where oid = t), format('RLS disabled on %s', t);
      assert not has_table_privilege(client, t, 'insert,update,delete,truncate,references,trigger')
        and not has_any_column_privilege(client, t, 'insert,update,references'),
        format('%s can write %s', client, t);
      if client = 'anon' or t <> 'public.youdoyou_workspaces'::regclass
         or not has_table_privilege(client, t, 'select') then
        assert not has_any_column_privilege(client, t, 'select'), format('%s can read %s', client, t);
      end if;
    end loop;
    for f in select oid from pg_proc where pronamespace = 'public'::regnamespace
      and (starts_with(proname, 'youdoyou_') or starts_with(proname, 'ydy_'))
    loop
      assert not has_function_privilege(client, f, 'execute'), format('%s can call %s', client, f);
      assert has_function_privilege('service_role', f, 'execute'), format('service cannot call %s', f);
    end loop;
  end loop;
end $$;
\echo PASS combined installation and client privileges
\i tests/vault-copy.sql

\set a '00000000-0000-4000-8000-000000000001'
\set b '00000000-0000-4000-8000-000000000002'
insert into auth.users values (:'a'), (:'b');
do $$ begin
  assert (select budget_micros = 0 from ydy_preview.control), 'hosted budget must start at zero';
end $$;
update ydy_preview.control set enabled = true, budget_micros = 10000000;
-- Keep the settlement fixtures independent of the account deletion cases.
begin;
set local role service_role;
do $$
declare
  a uuid := '00000000-0000-4000-8000-000000000001';
  b uuid := '00000000-0000-4000-8000-000000000002';
  hold jsonb;
  first_id uuid;
  second_id uuid;
  settled jsonb;
begin
  hold := public.ydy_access(a, false, 'hosted', 180000);
  first_id := (hold->>'reservationId')::uuid;
  assert first_id is not null and hold->>'limit' = '3';
  second_id := (public.ydy_access(a, false, 'hosted', 180000)->>'reservationId')::uuid;
  assert second_id <> first_id;
  assert public.ydy_settle_hosted(b, first_id, 1) is null;
  assert public.ydy_settle_hosted(a, first_id, 0) is null;
  assert public.ydy_settle_hosted(a, first_id, -1) is null;
  assert public.ydy_settle_hosted(a, first_id, 180001) is null;
  settled := public.ydy_settle_hosted(a, second_id, 12345);
  assert settled->>'spentMicros' = '192345' and settled->>'used' = '2';
  assert public.ydy_settle_hosted(a, second_id, 1) is null, 'replayed settlement';
  assert public.ydy_settle_hosted(a, first_id, 10000)->>'spentMicros' = '22345';
  assert public.ydy_access(a, false, 'hosted', 180000)->>'status' = 'active';
  assert public.ydy_access(a, false, 'hosted', 180000)->>'status' = 'limit';
  for i in 1..30 loop
    hold := public.ydy_access(b, true, 'hosted', 180000);
    assert hold->>'status' = 'active' and hold->>'limit' = '30';
  end loop;
  assert public.ydy_access(b, true, 'hosted', 180000)->>'status' = 'limit';
end $$;
reset role;
do $$
declare
  held ydy_preview.reservations%rowtype;
begin
  select * into strict held from ydy_preview.reservations where user_id = '00000000-0000-4000-8000-000000000001';
  update ydy_preview.reservations set expires_at = clock_timestamp() where id = held.id;
  assert public.ydy_settle_hosted(held.user_id, held.id, 1) is null, 'expired receipt';
  update ydy_preview.reservations set day = day - 1, expires_at = clock_timestamp() + interval '1 minute' where id = held.id;
  assert public.ydy_settle_hosted(held.user_id, held.id, 1) is null, 'receipt for previous day';
  assert (select spent_micros = 202345 and hosted = 3 from ydy_preview.usage where user_id = held.user_id);
  assert (select spent_micros = 5602345 and runs = 33 from ydy_preview.daily);
end $$;
rollback;
\echo PASS one-time, account-bound settlement and independent owner allowance


-- All fixture helpers are invoker functions, so the actual API role is tested.
create function pg_temp.seed(u uuid) returns void language plpgsql as $$
declare
  fresh jsonb := public.youdoyou_read_vault(u, null, 0);
  saved jsonb;
  job jsonb := jsonb_build_object('id', 'same-id', 'notes', u);
begin
  assert fresh->'workspaces' = '[]' and fresh->'lizMemory' = '[]'
    and fresh #> '{vault,masterResume}' = 'null' and fresh #> '{vault,boardCards}' = '[]'
    and (fresh->>'version')::uuid is not null, 'new account must start empty';
  saved := public.youdoyou_save_vault(u, (fresh->>'version')::uuid, gen_random_uuid(), 0, true,
    jsonb_build_object('masterResume', jsonb_build_object('fullName', u),
      'boardCards', jsonb_build_array(job), 'workspaces', jsonb_build_array(job),
      'lizMemory', jsonb_build_array(jsonb_build_object('text', u))));
  saved := public.youdoyou_save_vault(u, (saved->>'version')::uuid, null, 0, true,
    '{"workspaces":[{"id":"morning-job","fromAlert":true}]}'::jsonb);
  saved := public.youdoyou_save_vault(u, (saved->>'version')::uuid, null, 0, true,
    '{"workspaces":[],"deletedIds":["morning-job"]}'::jsonb);
  assert public.youdoyou_read_vault(u,null,0)->'recentAlerts' = '["morning-job"]'::jsonb,
    'removing a job must not forget delivery';
  perform public.youdoyou_update_queue(u, jsonb_build_array(
    jsonb_build_object('id', '__linkedin__:same', 'payload', job)), '{}');
  perform public.youdoyou_save_vault(u, (saved->>'version')::uuid, gen_random_uuid(), 0, false,
    jsonb_build_object('workspaces', jsonb_build_array(job)));
end $$;

create function pg_temp.check_data(u uuid) returns void language plpgsql as $$
declare
  data jsonb := public.youdoyou_read_vault(u, null, 0);
  job jsonb := jsonb_build_object('id', 'same-id', 'notes', u);
begin
  assert data #> '{vault,masterResume}' = jsonb_build_object('fullName', u), 'resume mismatch';
  assert data #> '{vault,boardCards}' = jsonb_build_array(job), 'board mismatch';
  assert data->'lizMemory' = jsonb_build_array(jsonb_build_object('text', u)), 'memory mismatch';
  assert data->'workspaces' = jsonb_build_array(job), 'workspace mismatch';
  assert (select payload = job from public.youdoyou_workspaces
          where user_id = u and id = '__linkedin__:same'), 'queue mismatch';
  assert (select jobs = jsonb_build_array(job) from public.youdoyou_vault_parts
          where user_id = u), 'pending jobs mismatch';
end $$;

create function pg_temp.check_access(response jsonb, owner boolean) returns void language plpgsql as $$
begin
  assert response->>'status' = 'active' and (response->>'owner')::boolean = owner, 'unexpected admission';
end $$;
set role service_role;
select pg_temp.check_access(public.ydy_access(:'a', false, 'hosted', 10), false);
select pg_temp.check_access(public.ydy_access(:'b', false, 'hosted', 20), false);
select pg_temp.seed(:'a'), pg_temp.seed(:'b');
select pg_temp.check_data(:'a'), pg_temp.check_data(:'b');
reset role;
\echo PASS new accounts and isolated resumes, shared job IDs, memory, queues and staged saves

create function pg_temp.vote(u uuid) returns void language plpgsql as $$
begin
  assert public.ydy_submit_feedback(u, 'other-job', true, null, null) = 'missing';
  assert public.ydy_submit_feedback(u, 'same-id', false, null, null) = 'saved';
  assert public.ydy_submit_feedback(u, 'same-id', true, null, null) = 'saved';
  assert public.ydy_submit_feedback(u, 'same-id', true, 'future', null) = 'missing';
  assert public.ydy_feedback_stats()->>'useful' = '1';
  assert public.ydy_feedback_stats()->>'notUseful' = '0';
end $$;
update public.youdoyou_workspaces set payload = payload || '{"tailored":{}}'::jsonb where id='same-id' and user_id=:'a';
set role service_role;
select pg_temp.vote(:'a');
reset role;
update public.youdoyou_workspaces set payload = payload - 'tailored' where id='same-id' and user_id=:'a';
\echo PASS per-resume feedback and revision checks

create function pg_temp.denied(statement text) returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'Expected insufficient privilege for %', statement;
exception when insufficient_privilege then null;
end $$;

create function pg_temp.check_direct_reads(admitted boolean) returns void language plpgsql as $$
begin
  perform pg_temp.denied('select * from public.youdoyou_vaults');
  perform pg_temp.denied('delete from public.youdoyou_workspaces');
  perform pg_temp.denied('select * from ydy_preview.members');
  perform pg_temp.denied('update ydy_preview.control set budget_micros = 10000000');
  perform pg_temp.denied('select public.ydy_access(null, true, ''metrics'')');
  perform pg_temp.denied('select public.youdoyou_read_vault(null, null, 0)');
  if not has_table_privilege(current_user, 'public.youdoyou_workspaces', 'select') then
    perform pg_temp.denied('select * from public.youdoyou_workspaces');
  elsif admitted then
    assert (select count(*) = 1 and bool_and(user_id = auth.uid()
      and id = '__linkedin__:same' and payload->>'notes' = auth.uid()::text)
      from public.youdoyou_workspaces), 'expected only the current user queue';
  else
    assert not exists (select from public.youdoyou_workspaces), 'queue visible without admission';
  end if;
end $$;
set role anon;
select pg_temp.check_direct_reads(false);
reset role;
set role authenticated;
select pg_temp.check_direct_reads(false);
set request.jwt.claim.sub = :'a';
select pg_temp.check_direct_reads(true);
set request.jwt.claim.sub = :'b';
select pg_temp.check_direct_reads(true);
reset role;
reset request.jwt.claim.sub;
\echo PASS anonymous and signed-in access boundaries

begin;
set local role service_role;
select public.youdoyou_update_queue(:'a', '[]', array['__linkedin__:same']);
select pg_temp.check_data(:'b');
do $$ begin
  assert (select count(*) = 1 from public.youdoyou_workspaces where id = '__linkedin__:same');
end $$;
rollback;
\echo PASS removing one saved job leaves the other account intact

-- Temporarily move A to the waiting list while retaining A's data.
begin;
update ydy_preview.members set admitted_at = null where user_id = :'a';
set local role authenticated;
set local request.jwt.claim.sub = :'a';
select pg_temp.check_direct_reads(false);
rollback;
\echo PASS waiting account

create function pg_temp.check_empty(u uuid) returns void language plpgsql as $$
begin
  assert not exists (select from public.youdoyou_vaults where user_id = u);
  assert not exists (select from public.youdoyou_workspaces where user_id = u);
  assert not exists (select from public.youdoyou_vault_parts where user_id = u);
end $$;
create function pg_temp.check_revision(u uuid, other_id uuid) returns void language plpgsql as $$
begin
  perform public.youdoyou_clear_career_data(u,
    (select version from public.youdoyou_vaults where user_id = other_id));
  raise exception 'wipe accepted the other account revision';
exception when sqlstate 'PT409' then null;
end $$;
set role service_role;
select pg_temp.check_revision(:'a', :'b');
select pg_temp.check_data(:'a');
select public.youdoyou_clear_career_data(:'a',
  (select version from public.youdoyou_vaults where user_id = :'a'));
select pg_temp.check_empty(:'a'), pg_temp.check_data(:'b');
reset role;
do $$ begin
  assert (select count(*) = 2 from auth.users);
  assert (select count(admitted_at) = 2 from ydy_preview.members);
  assert (select count(*) = 2 and sum(spent_micros) = 30 from ydy_preview.usage);
end $$;
\echo PASS wipe keeps login and accounting, removes all career rows for one person

set role service_role;
select pg_temp.seed(:'a');
reset role;
delete from auth.users where id = :'a';
select pg_temp.check_empty(:'a');
do $$ begin
  assert (select count(*) = 1 from ydy_preview.members);
  assert (select count(*) = 1 and sum(spent_micros) = 20 from ydy_preview.usage);
end $$;
set role service_role;
select pg_temp.check_data(:'b');
select pg_temp.check_access(public.ydy_access(:'b', true, 'status'), true);
select pg_temp.check_data(:'b');
reset role;
do $$ begin
  assert not exists (select from ydy_preview.members);
end $$;
set role authenticated;
set request.jwt.claim.sub = :'b';
select pg_temp.check_direct_reads(false);
reset role;
reset request.jwt.claim.sub;
\echo PASS auth cascade and owner reads without a preview seat

set role service_role;
select public.youdoyou_clear_career_data(:'b', null);
select pg_temp.check_empty(:'b');
reset role;
delete from auth.users where id = :'b';
do $$ begin
  assert not exists (select from ydy_preview.usage);
  assert (select sum(spent_micros) = 30 and sum(runs) = 2 from ydy_preview.daily);
end $$;
\echo PASS account deletion retains only anonymous site totals
SQL
