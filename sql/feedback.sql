-- Future standalone YouDoYou database only. Apply as the database owner after
-- public.youdoyou_workspaces (unique user_id, id) and Supabase Auth exist.
begin;

create schema if not exists ydy_feedback;
revoke all on schema ydy_feedback from public, anon, authenticated, service_role;

create table if not exists ydy_feedback.limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  day date not null,
  votes smallint not null check (votes between 0 and 60),
  reports smallint not null check (reports between 0 and 12)
);

create table if not exists ydy_feedback.votes (
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id text not null check (workspace_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$'),
  revision text not null check (revision = 'original' or
    revision ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'),
  useful boolean not null,
  day date not null,
  primary key (user_id, workspace_id, revision),
  foreign key (user_id, workspace_id) references public.youdoyou_workspaces (user_id, id) on delete cascade
);
create index if not exists ydy_feedback_by_day on ydy_feedback.votes (day);

-- Aggregate counters only. There is no per-person error history.
create table if not exists ydy_feedback.reports (
  day date not null,
  code text not null check (code in (
    'YDY-PAGE-RENDER', 'YDY-PAGE-TYPE', 'YDY-PAGE-ASSET', 'YDY-PAGE-SERVER',
    'YDY-ROOT-RENDER', 'YDY-ROOT-TYPE', 'YDY-ROOT-ASSET', 'YDY-ROOT-SERVER'
  )),
  total integer not null check (total > 0),
  primary key (day, code)
);
revoke all on all tables in schema ydy_feedback from public, anon, authenticated, service_role;

-- The application supplies the verified account ID. Reserve an attempt first,
-- including for a workspace that has not finished saving yet.
create or replace function public.ydy_submit_feedback(
  p_user uuid, p_workspace text default null, p_useful boolean default null,
  p_revision text default null, p_code text default null
) returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  today date := (clock_timestamp() at time zone 'America/Chicago')::date;
  saved_revision text;
begin
  if p_user is null then return 'invalid'; end if;
  if p_code is not null then
    if p_workspace is not null or p_useful is not null or p_revision is not null then
      return 'invalid';
    end if;
  elsif p_workspace is null or p_useful is null
    or p_workspace !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$' or p_workspace like 'demo-%' then
    return 'invalid';
  end if;

  insert into ydy_feedback.limits as prior (user_id, day, votes, reports)
  values (p_user, today, (p_code is null)::int, (p_code is not null)::int)
  on conflict (user_id) do update set
    day = excluded.day,
    votes = (case when prior.day = excluded.day then prior.votes else 0 end) + excluded.votes,
    reports = (case when prior.day = excluded.day then prior.reports else 0 end) + excluded.reports
  where prior.day < excluded.day or (
    prior.day = excluded.day and prior.votes + excluded.votes <= 60 and prior.reports + excluded.reports <= 12
  );
  if not found then return 'limit'; end if;

  if p_code is not null then
    delete from ydy_feedback.reports where day < today - 29;
    insert into ydy_feedback.reports as r (day, code, total) values (today, p_code, 1)
    on conflict (day, code) do update set total = r.total + 1;
    return 'saved';
  end if;

  -- A rewrite keeps the workspace ID. Use its saved generation marker, never
  -- an edit timestamp or a caller-supplied value, as the key for that version.
  select coalesce(w.payload->>'lastRefreshedAt', 'original') into saved_revision
  from public.youdoyou_workspaces w
  where w.user_id = p_user and w.id = p_workspace
    and w.payload->>'isDemo' is distinct from 'true'
    and w.payload->>'imported' is null
    and jsonb_typeof((w.payload->'tailored')::jsonb) = 'object'
  for share;
  if not found or (p_revision is not null and p_revision <> saved_revision) then
    return 'missing';
  end if;

  delete from ydy_feedback.votes where day < today - 29;
  insert into ydy_feedback.votes (user_id, workspace_id, revision, useful, day)
  values (p_user, p_workspace, saved_revision, p_useful, today)
  on conflict (user_id, workspace_id, revision) do update set useful = excluded.useful, day = excluded.day;
  return 'saved';
end;
$$;

create or replace function public.ydy_feedback_stats() returns jsonb
language sql stable security definer
set search_path = ''
as $$
  with period as (
    select (current_timestamp at time zone 'America/Chicago')::date - 29 as first_day
  ), counts as (
    select code, sum(total) as n from ydy_feedback.reports, period
    where day >= first_day group by code
  )
  select jsonb_build_object(
    'useful', count(*) filter (where useful),
    'notUseful', count(*) filter (where not useful),
    'reports', coalesce((select jsonb_object_agg(code, n) from counts), '{}'::jsonb)
  )
  from ydy_feedback.votes, period where day >= first_day;
$$;

revoke all on function public.ydy_submit_feedback(uuid, text, boolean, text, text) from public, anon, authenticated;
revoke all on function public.ydy_feedback_stats() from public, anon, authenticated;
grant execute on function public.ydy_submit_feedback(uuid, text, boolean, text, text) to service_role;
grant execute on function public.ydy_feedback_stats() to service_role;
commit;
