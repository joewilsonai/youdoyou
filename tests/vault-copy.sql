-- Called by career-rls.sh inside its disposable local cluster only.
begin;
do $$ begin
  if inet_server_addr() is not null or current_setting('listen_addresses') <> ''
     or current_setting('unix_socket_directories') <> '.' or current_setting('plpgsql.check_asserts') <> 'on'
  then raise exception 'Requires an isolated test cluster and enabled assertions'; end if;
end $$;
create temporary table source_profile (
  user_id uuid primary key, created_at timestamptz, onboarding_completed boolean, master_resume jsonb, board_cards jsonb, updated_at timestamptz
);
create temporary table source_rows (
  user_id uuid, id text, payload jsonb, updated_at timestamptz, primary key(user_id,id)
);
create temporary table mapping (old_id uuid primary key, new_id uuid unique);
insert into mapping values (gen_random_uuid(),gen_random_uuid());
insert into auth.users select new_id from mapping;
insert into source_profile
select old_id,'2025-03-20T08:45:00Z',true,jsonb_build_object(
  'fullName','Lake Sparrow','email','lake@example.test','phone','','location','Montréal',
  'headline','Repair Supervisor','summary','Repair and parts inventory.','targetRoles','[]'::jsonb,
  'education','[]'::jsonb,'certifications','[]'::jsonb,'projects','[]'::jsonb,'coreCompetencies','["Repair"]'::jsonb,
  'experience',(select jsonb_agg(jsonb_build_object('id','exp-'||n,'role','Repair Supervisor',
    'company','Workshop '||n,'location','Montréal','dates','',
    'bullets',(select jsonb_agg(format('Repaired %s instruments at bench %s.',i,n) order by i)
               from generate_series(1,case when n<=5 then 7 else 6 end) i)) order by n)
    from generate_series(1,12) n)),
  '[{"id":"board-1","tag":"win","text":"Saved time on the second shift.","folded":false,"x":34,"y":12}]',
  '2025-11-18T02:30:00Z' from mapping;
-- Force more than one read page, including tied timestamps, numeric strings
-- and nested values that would not survive a lossy flat export.
insert into source_rows
select old_id,'ws-'||n,jsonb_build_object('id','ws-'||n,'isDemo',false,
  'job',jsonb_build_object('id','job-'||n,'company','West & East','title','Repair Lead',
    'rawText',repeat('Use the drawing to check clearances. ',1500)),
  'trackerStatus',case when n=1 then 'applied' else 'evaluated' end,
  'notes',E'line one\nline two','fromAlert',n=8,
  'statusHistory',jsonb_build_array(jsonb_build_object('detail',null,'label','Saved '||n))),
  '2025-11-18T02:30:00Z' from mapping cross join generate_series(1,48) n;
insert into source_rows
select old_id,'__liz_memory__','{"entries":[{"id":"m1","source":"user","timestamp":"2025-11-18T02:30:00Z","text":"Ask about equipment training."}]}',
  '2025-11-18T02:30:00Z' from mapping;
insert into source_rows
select old_id,'__linkedin__:li%3A'||n,jsonb_build_object('linkedinJobId',n::text,'id','li-'||n,
  'savedAt','2025-11-18T02:30:00Z','evaluatedWorkspaceId',case when n=1001 then 'ws-1' end,
  'title','Service technician','company','Oriole','notes','Preserve / 東京 / café'),'2025-11-18T02:30:00Z'
from mapping cross join generate_series(1001,1042) n;
insert into source_rows values (gen_random_uuid(),'ws-1','{"id":"ws-1","notes":"belongs elsewhere"}',now());
grant select on source_profile, source_rows, mapping to service_role;
set local role service_role;
do $$
declare
  old_owner uuid := (select old_id from mapping);
  new_owner uuid := (select new_id from mapping);
  src source_profile%rowtype;
  revision uuid;
  page jsonb;
  page_number integer := 0;
  off integer := 0;
  seen jsonb := '[]';
  src_jobs jsonb;
  before_rows jsonb;
begin
  select * into strict src from source_profile where user_id=old_owner;
  select jsonb_agg(to_jsonb(r) order by r.id) into before_rows from source_rows r where user_id=old_owner;
  assert not has_table_privilege('source_profile','update,delete,insert,truncate');
  assert not has_table_privilege('source_rows','update,delete,insert,truncate');
  assert not exists(select from public.youdoyou_vaults where user_id=new_owner);
  insert into public.youdoyou_vaults(user_id,created_at,onboarding_completed,master_resume,board_cards,updated_at,recent_alerts)
    values(new_owner,src.created_at,src.onboarding_completed,src.master_resume,src.board_cards,src.updated_at,
      array(select id from source_rows where user_id=old_owner and payload->'fromAlert'='true'
            order by updated_at desc,id limit 25))
    returning version into revision;
  insert into public.youdoyou_workspaces(user_id,id,payload,updated_at)
    select new_owner,id,payload,updated_at from source_rows where user_id=old_owner;
  perform public.youdoyou_check_storage(new_owner);
  assert (select created_at=src.created_at from public.youdoyou_vaults where user_id=new_owner);
  assert (select count(*)=12 from jsonb_array_elements(src.master_resume->'experience'));
  assert (select sum(jsonb_array_length(r->'bullets'))=77 from jsonb_array_elements(src.master_resume->'experience') r);
  -- Compare the entire source manifest, including both reserved row types,
  -- independent of the app's intentionally filtered view of regular jobs.
  assert (select jsonb_agg(jsonb_build_object('user_id',old_owner,'id',id,'payload',payload,'updated_at',updated_at) order by id)
    from public.youdoyou_workspaces where user_id=new_owner) = before_rows, 'row manifest changed';
  loop
    page := public.youdoyou_read_vault(new_owner,revision,off);
    page_number := page_number+1;
    assert (page->>'version')::uuid = revision and jsonb_array_length(page->'workspaces')>0;
    if off=0 then
      assert (page->>'vaultCreatedAt')::timestamptz = src.created_at;
      assert page->'vault'=jsonb_build_object('masterResume',src.master_resume,'boardCards',src.board_cards,
        'onboardingCompleted',src.onboarding_completed,'updatedAt',src.updated_at);
      assert page->'lizMemory'=(select payload->'entries' from source_rows where user_id=old_owner and id='__liz_memory__');
      assert page->'recentAlerts'='["ws-8"]'::jsonb;
    else
      assert not page ? 'vault' and not page ? 'vaultCreatedAt' and not page ? 'lizMemory';
    end if;
    seen := seen || (page->'workspaces');
    exit when page->>'nextOffset' is null;
    assert (page->>'nextOffset')::integer>off;
    off := (page->>'nextOffset')::integer;
  end loop;
  select jsonb_agg(payload order by updated_at desc,id) into src_jobs from source_rows
    where user_id=old_owner and id like 'ws-%';
  assert page_number=2 and jsonb_array_length(seen)=48 and seen=src_jobs, 'paged read changed';
  assert (select count(*)=42 from public.youdoyou_workspaces where user_id=new_owner and starts_with(id,'__linkedin__:'));
  assert before_rows=(select jsonb_agg(to_jsonb(r) order by r.id) from source_rows r where user_id=old_owner);
  assert src=(select r from source_profile r where user_id=old_owner);
  begin
    insert into public.youdoyou_vaults(user_id) values(new_owner);
    raise exception 'duplicate copy unexpectedly passed';
  exception when unique_violation then null;
  end;
end $$;
rollback;
\echo PASS copy and exact readback across owner IDs, 12 jobs, 77 duties, board, 48 workspaces on 2 pages, 42 saved jobs and memory
