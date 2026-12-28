-- New isolated Supabase project only. Run once as the project owner.
-- Server routes pass the ID verified by auth.getUser(). Only service_role may
-- call the functions or mutate tables. The server checks admission and scopes queue reads to the verified user.
begin;

create table public.youdoyou_vaults (
  user_id uuid primary key references auth.users(id) on delete cascade,
  version uuid not null default gen_random_uuid(),
  onboarding_completed boolean not null default false,
  master_resume jsonb,
  board_cards jsonb not null default '[]',
  recent_alerts text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

create table public.youdoyou_workspaces (
  user_id uuid not null references public.youdoyou_vaults(user_id) on delete cascade,
  id text not null check (octet_length(id) between 1 and 1800),
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  bytes integer generated always as (octet_length(id) + octet_length(payload::text)) stored,
  primary key (user_id, id)
);

-- At most one pending batch per user. A fresh save replaces an abandoned batch.
create table public.youdoyou_vault_parts (
  user_id uuid not null references public.youdoyou_vaults(user_id) on delete cascade,
  batch uuid not null,
  part integer not null check (part between 0 and 7),
  jobs jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, part)
);

alter table public.youdoyou_vaults enable row level security;
alter table public.youdoyou_workspaces enable row level security;
alter table public.youdoyou_vault_parts enable row level security;
revoke all on public.youdoyou_vaults, public.youdoyou_workspaces, public.youdoyou_vault_parts
  from public, anon, authenticated;
grant select, insert, update, delete on public.youdoyou_vaults, public.youdoyou_workspaces,
  public.youdoyou_vault_parts to service_role;


-- Every writer holds the same account row lock. Checking after the proposed
-- changes counts replacements once and rolls the transaction back on overflow.
create function public.youdoyou_check_storage(p_user_id uuid)
returns void language plpgsql set search_path = '' as $$
declare
  profile_bytes bigint;
  used_bytes bigint;
  queue_bytes bigint;
  staged_bytes bigint;
  job_count integer;
  queue_count integer;
  largest integer;
begin
  select octet_length(coalesce(master_resume::text, 'null')) + octet_length(board_cards::text)
    into strict profile_bytes from public.youdoyou_vaults where user_id = p_user_id;
  select coalesce(sum(bytes) filter (where id <> '__liz_memory__'), 0),
         coalesce(sum(bytes) filter (where queued), 0),
         count(*) filter (where not queued and id <> '__liz_memory__'),
         count(*) filter (where queued), coalesce(max(bytes), 0),
         profile_bytes + coalesce(sum(bytes) filter (where id = '__liz_memory__'), 0)
    into used_bytes, queue_bytes, job_count, queue_count, largest, profile_bytes
    from (select id, bytes, starts_with(id, '__linkedin__:') as queued
          from public.youdoyou_workspaces where user_id = p_user_id) as items;
  select coalesce(sum(octet_length(jobs::text)), 0) into staged_bytes
    from public.youdoyou_vault_parts where user_id = p_user_id;
  if job_count > 500 or queue_count > 300 or largest > 524288 or
     profile_bytes > 1048576 or queue_bytes > 2097152 or
     used_bytes + profile_bytes + staged_bytes > 8388608 then
    raise sqlstate 'PT413' using message = 'Storage limit reached';
  end if;
end;
$$;

create function public.youdoyou_read_vault(p_user_id uuid, p_version uuid, p_offset integer)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v public.youdoyou_vaults%rowtype;
  page jsonb;
  more boolean;
  result jsonb;
begin
  if p_version is null and p_offset = 0 then
    insert into public.youdoyou_vaults (user_id) values (p_user_id)
      on conflict (user_id) do nothing;
  end if;
  select * into v from public.youdoyou_vaults where user_id = p_user_id for share;
  if not found or (p_version is not null and p_version <> v.version) then
    raise sqlstate 'PT409' using message = 'Revision changed';
  end if;

  delete from public.youdoyou_vault_parts where user_id = p_user_id and exists (
    select 1 from public.youdoyou_vault_parts
      where user_id = p_user_id and created_at <= now() - interval '15 minutes'
  );

  -- Stable ordering under one revision. Leave space for the profile on page one.
  with remaining as (
    select id, updated_at, payload, bytes from public.youdoyou_workspaces
      where user_id = p_user_id and id <> '__liz_memory__' and not starts_with(id, '__linkedin__:')
      order by updated_at desc, id offset p_offset
  ), sized as (
    select *, sum(bytes) over (order by updated_at desc, id) as total from remaining
  )
  select coalesce(jsonb_agg(payload order by updated_at desc, id) filter (where total <= 2097152), '[]'),
         bool_or(total > 2097152)
    into page, more from sized;
  result := jsonb_build_object(
    'version', v.version, 'workspaces', page,
    'recentAlerts', v.recent_alerts,
    'nextOffset', case when more then p_offset + jsonb_array_length(page) end
  );
  if p_offset = 0 then
    result := result || jsonb_build_object(
      -- Distinguish a normal revision from a wipe followed by a new, empty vault.
      'vaultCreatedAt', v.created_at,
      'vault', jsonb_build_object(
        'onboardingCompleted', v.onboarding_completed, 'masterResume', v.master_resume,
        'boardCards', v.board_cards, 'updatedAt', v.updated_at
      ),
      'lizMemory', coalesce((select payload->'entries' from public.youdoyou_workspaces
        where user_id = p_user_id and id = '__liz_memory__'), '[]')
    );
  end if;
  return result;
end;
$$;

create function public.youdoyou_save_vault(
  p_user_id uuid, p_version uuid, p_batch uuid, p_part integer, p_last boolean, p_patch jsonb
) returns jsonb language plpgsql set search_path = '' as $$
declare
  saved_at timestamptz := clock_timestamp();
  new_version uuid := gen_random_uuid();
  v_jobs jsonb := p_patch->'workspaces';
begin
  perform 1 from public.youdoyou_vaults
    where user_id = p_user_id and version = p_version for update;
  if not found then
    raise sqlstate 'PT409' using message = 'Revision changed';
  end if;
  if p_part = 0 then
    delete from public.youdoyou_vault_parts where user_id = p_user_id;
  elsif (select count(*) from public.youdoyou_vault_parts
         where user_id = p_user_id and batch = p_batch and part < p_part
           and created_at > now() - interval '15 minutes') <> p_part
     or exists (select 1 from public.youdoyou_vault_parts
                where user_id = p_user_id and part >= p_part) then
    raise sqlstate 'PT409' using message = 'Upload changed or expired';
  end if;

  if not p_last then
    insert into public.youdoyou_vault_parts (user_id, batch, part, jobs)
      values (p_user_id, p_batch, p_part, v_jobs);
    perform public.youdoyou_check_storage(p_user_id);
    return jsonb_build_object('staged', true);
  end if;

  if p_part > 0 then
    select jsonb_agg(job) || v_jobs into v_jobs
      from public.youdoyou_vault_parts as part
      cross join lateral jsonb_array_elements(part.jobs) as j(job)
      where part.user_id = p_user_id and part.batch = p_batch;
    delete from public.youdoyou_vault_parts where user_id = p_user_id;
  end if;

  update public.youdoyou_vaults set
    onboarding_completed = coalesce((p_patch->>'onboardingCompleted')::boolean, onboarding_completed),
    master_resume = case when p_patch ? 'masterResume' then nullif(p_patch->'masterResume', 'null'::jsonb)
                         else master_resume end,
    board_cards = coalesce(p_patch->'boardCards', board_cards),
    -- Keep a short receipt even when the person later removes the job.
    recent_alerts = (array(
      select job->>'id' from jsonb_array_elements(v_jobs) as j(job)
      where job->'fromAlert' = 'true'::jsonb and job->>'id' <> ''
        and not ((job->>'id') = any(recent_alerts))
      limit 5
    ) || recent_alerts)[1:25],
    updated_at = saved_at, version = new_version
    where user_id = p_user_id;

  delete from public.youdoyou_workspaces
    where user_id = p_user_id and id <> '__liz_memory__' and not starts_with(id, '__linkedin__:')
      and id in (select jsonb_array_elements_text(p_patch->'deletedIds'));
  insert into public.youdoyou_workspaces (user_id, id, payload, updated_at)
    select p_user_id, job->>'id', job, coalesce((job->>'updatedAt')::timestamptz, saved_at)
      from jsonb_array_elements(v_jobs) as j(job)
      where job->>'id' <> '__liz_memory__' and not starts_with(job->>'id', '__linkedin__:')
    on conflict (user_id, id) do update set payload = excluded.payload, updated_at = excluded.updated_at;

  if p_patch ? 'lizMemory' then
    if jsonb_array_length(p_patch->'lizMemory') = 0 then
      delete from public.youdoyou_workspaces where user_id = p_user_id and id = '__liz_memory__';
    else
      insert into public.youdoyou_workspaces (user_id, id, payload, updated_at)
        values (p_user_id, '__liz_memory__', jsonb_build_object('entries', p_patch->'lizMemory'), saved_at)
        on conflict (user_id, id) do update set payload = excluded.payload, updated_at = excluded.updated_at;
    end if;
  end if;

  perform public.youdoyou_check_storage(p_user_id);
  return jsonb_build_object('version', new_version, 'savedAt', saved_at);
end;
$$;

create function public.youdoyou_update_queue(p_user_id uuid, p_jobs jsonb, p_remove text[])
returns boolean language plpgsql set search_path = '' as $$
begin
  insert into public.youdoyou_vaults (user_id) values (p_user_id)
    on conflict (user_id) do nothing;
  perform 1 from public.youdoyou_vaults where user_id = p_user_id for update;
  delete from public.youdoyou_workspaces
    where user_id = p_user_id and starts_with(id, '__linkedin__:') and id = any(p_remove);
  insert into public.youdoyou_workspaces (user_id, id, payload)
    select p_user_id, job->>'id', job->'payload' from jsonb_array_elements(p_jobs) as j(job)
      where starts_with(job->>'id', '__linkedin__:')
    on conflict (user_id, id) do update set payload = excluded.payload, updated_at = now();
  perform public.youdoyou_check_storage(p_user_id);
  return true;
end;
$$;

create function public.youdoyou_clear_career_data(p_user_id uuid, p_version uuid)
returns boolean language plpgsql set search_path = '' as $$
begin
  -- Workspaces, saved jobs and pending parts cascade in this same transaction.
  delete from public.youdoyou_vaults
    where user_id = p_user_id and (p_version is null or version = p_version);
  if not found and p_version is not null then
    raise sqlstate 'PT409' using message = 'Revision changed';
  end if;
  if p_version is null and to_regclass('public.youdoyou_usage') is not null then
    delete from public.youdoyou_usage where user_id = p_user_id;
  end if;
  return true;
end;
$$;

revoke all on function public.youdoyou_check_storage(uuid),
  public.youdoyou_read_vault(uuid, uuid, integer),
  public.youdoyou_save_vault(uuid, uuid, uuid, integer, boolean, jsonb),
  public.youdoyou_update_queue(uuid, jsonb, text[]),
  public.youdoyou_clear_career_data(uuid, uuid) from public, anon, authenticated;
grant execute on function public.youdoyou_check_storage(uuid),
  public.youdoyou_read_vault(uuid, uuid, integer),
  public.youdoyou_save_vault(uuid, uuid, uuid, integer, boolean, jsonb),
  public.youdoyou_update_queue(uuid, jsonb, text[]),
  public.youdoyou_clear_career_data(uuid, uuid) to service_role;

commit;
