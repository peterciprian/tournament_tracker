-- Run after all migrations against a disposable database; all changes roll back.
begin;

create function pg_temp.check_result(p_ok boolean, p_message text)
returns void language plpgsql as $$
begin
  if p_ok is distinct from true then
    raise exception 'FAILED: %', p_message;
  end if;
end;
$$;

create temporary table pool_schedule_test_ids (tournament_id uuid, match_id uuid);
grant select on pool_schedule_test_ids to anon;

do $$
declare
  t uuid;
  c uuid;
  p1 uuid;
  p2 uuid;
  p3 uuid;
  r jsonb;
  schedule jsonb;
  scheduled_match_id uuid;
  match_id uuid;
  later_match_id uuid;
  operation_id uuid;
  pair_count integer;
begin
  t := (public.create_tournament('30000000-0000-0000-0000-000000000001', 'Schedule')#>>'{tournament,id}')::uuid;
  insert into pool_schedule_test_ids values (t, null);
  r := public.apply_tournament_workspace_command(t, '30000000-0000-0000-0000-000000000002', 0,
    'create_category', '{"name":"Open"}');
  c := (r#>>'{operation,subjectId}')::uuid;
  r := public.apply_tournament_workspace_command(t, '30000000-0000-0000-0000-000000000003', 1,
    'create_participant', jsonb_build_object('name', 'One', 'club', 'A', 'categoryId', c));
  p1 := (r#>>'{operation,subjectId}')::uuid;
  r := public.apply_tournament_workspace_command(t, '30000000-0000-0000-0000-000000000004', 2,
    'create_participant', jsonb_build_object('name', 'Two', 'club', 'B', 'categoryId', c));
  p2 := (r#>>'{operation,subjectId}')::uuid;
  r := public.apply_tournament_workspace_command(t, '30000000-0000-0000-0000-000000000005', 3,
    'create_participant', jsonb_build_object('name', 'Three', 'club', 'C', 'categoryId', c));
  p3 := (r#>>'{operation,subjectId}')::uuid;

  perform pg_temp.check_result(public.read_category_pool_schedule(t, c)->'schedule' = 'null'::jsonb
    and public.read_category_pool_schedule(t, c)->'history' = '[]'::jsonb,
    'initial schedule is empty');
  r := public.save_category_pools(t, c, '30000000-0000-0000-0000-000000000006',
    0, true, 'count', 1, jsonb_build_array(jsonb_build_array(p1::text, p2::text, p3::text)), true);
  perform pg_temp.check_result(r->>'status' = 'ok' and r#>>'{revision,finalized}' = 'true',
    'finalized pool revision saved');

  r := public.schedule_category_pool_matches(t, c, '30000000-0000-0000-0000-000000000007',
    1, 0, 60);
  perform pg_temp.check_result(r->>'status' = 'ok'
    and r#>>'{schedule,version}' = '1'
    and r#>>'{schedule,poolRevisionVersion}' = '1'
    and r#>>'{schedule,rematches}' = 'true'
    and jsonb_array_length(r#>'{schedule,matches}') = 6,
    'schedule generated atomically from finalized revision');
  schedule := r#>'{schedule,matches}';
  select count(*)::integer into pair_count
  from (
    select least(value->>'participantA', value->>'participantB') as low_id,
           greatest(value->>'participantA', value->>'participantB') as high_id,
           count(*) as meetings
    from jsonb_array_elements(schedule)
    group by 1, 2
  ) pairs
  where meetings = 2;
  perform pg_temp.check_result(pair_count = 3, 'each unique pair has two distinct meetings');
  perform pg_temp.check_result(
    (select count(distinct value->>'matchId') = 6 from jsonb_array_elements(schedule)),
    'every meeting has its own persistent match');
  perform pg_temp.check_result(
    (select count(*) = 3
      from jsonb_array_elements(schedule) as second_meeting(value)
      where (second_meeting.value->>'meeting')::integer = 2
        and exists (
          select 1 from jsonb_array_elements(schedule) as first_meeting(value)
          where first_meeting.value->>'participantA' = second_meeting.value->>'participantB'
            and first_meeting.value->>'participantB' = second_meeting.value->>'participantA'
            and first_meeting.value->>'bout' = second_meeting.value->>'bout'
        )),
    'rematches reverse the A/B sides');

  perform pg_temp.check_result(public.schedule_category_pool_matches(t, c,
    '30000000-0000-0000-0000-000000000007', 1, 0, 60)->>'status' = 'ok',
    'schedule retry succeeds');
  perform pg_temp.check_result(public.schedule_category_pool_matches(t, c,
    '30000000-0000-0000-0000-000000000007', 1, 0, 61)->>'status' = 'idempotency_conflict',
    'changed schedule retry conflicts');
  perform pg_temp.check_result(public.schedule_category_pool_matches(t, c,
    '30000000-0000-0000-0000-000000000008', 1, 0, 60)->>'status' = 'already_scheduled',
    'same finalized revision cannot be scheduled twice');
  perform pg_temp.check_result(public.schedule_category_pool_matches(t, c,
    '30000000-0000-0000-0000-000000000009', 1, 1, 0)->>'status' = 'invalid',
    'invalid duration rejected');
  scheduled_match_id := (schedule->0->>'id')::uuid;
  match_id := (schedule->0->>'matchId')::uuid;
  update pool_schedule_test_ids set match_id = (schedule->0->>'matchId')::uuid;
  perform pg_temp.check_result(public.complete_scheduled_match(scheduled_match_id,
    '30000000-0000-0000-0000-000000000011', 0,
    '{"scoreA":1,"scoreB":0,"outcome":"A"}'::jsonb)->>'status' = 'invalid',
    'completion cannot diverge from persisted match score');
  perform pg_temp.check_result(public.complete_scheduled_match(scheduled_match_id,
    '30000000-0000-0000-0000-000000000018', 0,
    '{"scoreA":0,"scoreB":0,"outcome":"draw"}'::jsonb)->>'status' = 'invalid',
    'only A, B, or generic none outcomes are accepted');
  perform pg_temp.check_result(public.apply_match_command(match_id,
    '30000000-0000-0000-0000-000000000017', 0, 'start', '{}'::jsonb)->>'status' = 'ok',
    'scheduled match timer can start');
  r := public.complete_scheduled_match(scheduled_match_id,
    '30000000-0000-0000-0000-000000000012', 1,
    '{"scoreA":0,"scoreB":0,"outcome":"A"}'::jsonb);
  perform pg_temp.check_result(r->>'status' = 'ok'
    and r#>>'{result,version}' = '1'
    and r#>>'{result,scoreA}' = '0'
    and r#>>'{result,outcome}' = 'A'
    and r#>>'{completedAt}' is not null
    and public.read_match(match_id)#>>'{match,running}' = 'false',
    'match completion persists initial result and stops timer');
  perform pg_temp.check_result(public.apply_match_command(match_id,
    '30000000-0000-0000-0000-000000000019', 2, 'score',
    '{"fencer":"A","delta":1}'::jsonb)->>'status' = 'invalid',
    'commands reject completed matches without leaking trigger exceptions');
  perform pg_temp.check_result(public.complete_scheduled_match(scheduled_match_id,
    '30000000-0000-0000-0000-000000000012', 1,
    '{"scoreA":0,"scoreB":0,"outcome":"A"}'::jsonb)->>'status' = 'ok',
    'completion retry is idempotent');
  perform pg_temp.check_result(public.complete_scheduled_match(scheduled_match_id,
    '30000000-0000-0000-0000-000000000012', 1,
    '{"scoreA":0,"scoreB":0,"outcome":"B"}'::jsonb)->>'status' =
      'idempotency_conflict',
    'changed completion retry conflicts');
  perform pg_temp.check_result(public.complete_scheduled_match(scheduled_match_id,
    '30000000-0000-0000-0000-000000000013', 1,
    '{"scoreA":0.5,"scoreB":0,"outcome":"none"}'::jsonb)->>'status' = 'invalid',
    'fractional result rejected');

  r := public.correct_scheduled_match_result(scheduled_match_id,
    '30000000-0000-0000-0000-000000000014', 1,
    '{"scoreA":0,"scoreB":1,"outcome":"none"}'::jsonb, 'Verified correction');
  perform pg_temp.check_result(r->>'status' = 'ok'
    and r#>>'{result,version}' = '2'
    and r#>>'{result,outcome}' = 'none'
    and r#>>'{result,reason}' = 'Verified correction'
    and jsonb_array_length(r->'resultHistory') = 2,
    'correction appends an immutable result revision');
  perform pg_temp.check_result(public.correct_scheduled_match_result(scheduled_match_id,
    '30000000-0000-0000-0000-000000000014', 1,
    '{"scoreA":0,"scoreB":1,"outcome":"none"}'::jsonb, 'Verified correction')->>'status' = 'ok',
    'correction retry is idempotent');
  perform pg_temp.check_result(public.correct_scheduled_match_result(scheduled_match_id,
    '30000000-0000-0000-0000-000000000014', 1,
    '{"scoreA":0,"scoreB":1,"outcome":"none"}'::jsonb, 'Changed reason')->>'status' = 'idempotency_conflict',
    'changed correction retry conflicts');
  perform pg_temp.check_result(public.correct_scheduled_match_result(scheduled_match_id,
    '30000000-0000-0000-0000-000000000015', 1,
    '{"scoreA":1,"scoreB":0,"outcome":"B"}'::jsonb, 'New correction')->>'status' = 'conflict',
    'stale result revision conflicts');
  r := public.correct_scheduled_match_result(scheduled_match_id,
    '30000000-0000-0000-0000-000000000020', 2,
    '{"scoreA":1,"scoreB":0,"outcome":"B"}'::jsonb, null);
  perform pg_temp.check_result(r->>'status' = 'ok'
    and r#>>'{result,version}' = '3'
    and r#>>'{result,outcome}' = 'B'
    and r#>>'{resultHistory,0,scoreA}' = '0'
    and r#>>'{resultHistory,0,scoreB}' = '0'
    and r#>>'{resultHistory,0,outcome}' = 'A'
    and r#>>'{resultHistory,1,scoreA}' = '0'
    and r#>>'{resultHistory,1,scoreB}' = '1'
    and r#>>'{resultHistory,1,outcome}' = 'none'
    and r#>>'{resultHistory,2,scoreA}' = '1'
    and r#>>'{resultHistory,2,scoreB}' = '0'
    and r#>>'{resultHistory,2,outcome}' = 'B'
    and jsonb_array_length(r->'resultHistory') = 3,
    'score and explicit outcome are appended together without inferring one from the other');
  perform pg_temp.check_result(public.read_category_pool_schedule(t, c)#>>'{schedule,matches,0,result,version}' = '3'
    and public.read_category_pool_schedule(t, c)#>>'{schedule,matches,0,result,outcome}' = 'B'
    and jsonb_array_length(public.read_category_pool_schedule(t, c)#>'{schedule,matches,0,resultHistory}') = 3,
    'schedule query returns current result and correction history');

  perform pg_temp.check_result(public.read_scheduled_pool_match(match_id)#>>'{scheduledMatch,matchId}' = match_id::text
    and public.read_scheduled_pool_match(match_id)#>>'{scheduledMatch,category,name}' = 'Open'
    and public.read_scheduled_pool_match(match_id)#>>'{scheduledMatch,tournament,id}' = t::text
    and public.read_scheduled_pool_match(match_id)#>>'{scheduledMatch,participantA,name}' = 'One'
    and public.read_scheduled_pool_match(match_id)#>>'{scheduledMatch,result,outcome}' = 'B',
    'direct match-ID read returns linked names and current result');
  perform pg_temp.check_result(public.read_scheduled_pool_match(match_id)#>>'{context,match,id}' = scheduled_match_id::text
    and public.read_scheduled_pool_match(match_id)#>>'{context,match,matchVersion}' = '2'
    and public.read_scheduled_pool_match(match_id)#>>'{context,match,completedAt}' is not null
    and public.read_scheduled_pool_match(match_id)#>>'{context,match,result,outcome}' = 'B'
    and public.read_scheduled_pool_match(match_id)#>>'{context,nameA}' = 'One',
    'timer context matches the client contract');
  r := public.save_category_pools(t, c, '30000000-0000-0000-0000-000000000021',
    1, true, 'count', 1, jsonb_build_array(jsonb_build_array(p1::text, p2::text, p3::text)), true);
  perform pg_temp.check_result(r->>'status' = 'ok' and r#>>'{revision,version}' = '2',
    'second finalized pool revision saved');
  perform pg_temp.check_result(public.schedule_category_pool_matches(t, c,
    '30000000-0000-0000-0000-000000000023', 2, 0, 2147483647)->>'status' = 'conflict',
    'stale schedule version conflicts for a newly schedulable revision');
  r := public.schedule_category_pool_matches(t, c, '30000000-0000-0000-0000-000000000022',
    2, 1, 2147483647);
  perform pg_temp.check_result(r->>'status' = 'ok' and r#>>'{schedule,version}' = '2',
    'later revision creates a new schedule while preserving the previous one');
  schedule := r#>'{schedule,matches}';
  later_match_id := (schedule->0->>'matchId')::uuid;
  perform pg_temp.check_result(public.read_scheduled_pool_match(later_match_id)#>>'{match,durationSeconds}' = '2147483647'
    and public.read_scheduled_pool_match(later_match_id)#>>'{match,remainingMs}' = '2147483647000',
    'positive integer duration boundary converts safely to milliseconds');
  perform pg_temp.check_result(public.read_scheduled_pool_match(match_id)#>>'{scheduledMatch,schedule,version}' = '1'
    and public.read_scheduled_pool_match(match_id)#>>'{scheduledMatch,result,outcome}' = 'B'
    and jsonb_array_length(public.read_scheduled_pool_match(match_id)#>'{scheduledMatch,resultHistory}') = 3,
    'match-ID read resolves historical schedule independently of current schedule');
  perform pg_temp.check_result(public.read_scheduled_pool_match(match_id)#>>'{context,needsReview}' = 'true',
    'historical match is marked for review after a pool edit');

  r := public.save_category_pools(t, c, '30000000-0000-0000-0000-000000000024',
    2, false, 'count', 2, jsonb_build_array(
      jsonb_build_array(p1::text), jsonb_build_array(p2::text, p3::text)), true);
  perform pg_temp.check_result(r->>'status' = 'ok', 'singleton-containing revision saved');
  r := public.schedule_category_pool_matches(t, c, '30000000-0000-0000-0000-000000000025', 3, 2, 60);
  perform pg_temp.check_result(r->>'status' = 'ok'
    and jsonb_array_length(r#>'{schedule,matches}') = 1,
    'singleton generates no bout and the other pair meets once');
  r := public.save_category_pools(t, c, '30000000-0000-0000-0000-000000000026',
    3, false, 'count', 3, jsonb_build_array(
      jsonb_build_array(p1::text), jsonb_build_array(p2::text), jsonb_build_array(p3::text)), true);
  perform pg_temp.check_result(r->>'status' = 'ok', 'all-singleton revision saved');
  r := public.apply_tournament_workspace_command(t, '30000000-0000-0000-0000-000000000027', 4,
    'create_participant', jsonb_build_object('name', 'Four', 'club', 'D', 'categoryId', c));
  perform pg_temp.check_result(r->>'status' = 'ok', 'new category registration saved');
  perform pg_temp.check_result(public.schedule_category_pool_matches(t, c,
    '30000000-0000-0000-0000-000000000028', 4, 3, 60)->>'status' = 'conflict',
    'scheduling rejects a revision stale against registrations');
  r := public.save_category_pools(t, c, '30000000-0000-0000-0000-000000000029',
    4, false, 'count', 4, jsonb_build_array(jsonb_build_array(p1::text),
      jsonb_build_array(p2::text), jsonb_build_array(p3::text),
      jsonb_build_array(r#>>'{operation,subjectId}')), true);
  perform pg_temp.check_result(r->>'status' = 'ok', 'updated singleton revision saved');
  r := public.schedule_category_pool_matches(t, c, '30000000-0000-0000-0000-000000000030', 5, 3, 60);
  perform pg_temp.check_result(r->>'status' = 'ok'
    and jsonb_array_length(r#>'{schedule,matches}') = 0,
    'all-singleton schedule has no matches and asserts no outcome');

  begin
    update match_private.matches set score_a = 1 where id = match_id;
    perform pg_temp.check_result(false, 'completed match should be immutable');
  exception when sqlstate '55000' then
    null;
  end;
  perform pg_temp.check_result(not has_schema_privilege('anon', 'match_private', 'USAGE'),
    'private schema unavailable');
  perform pg_temp.check_result(not has_table_privilege('anon',
    'match_private.scheduled_pool_matches', 'INSERT,UPDATE,DELETE'),
    'no direct schedule writes');
  perform pg_temp.check_result(has_function_privilege('anon',
    'public.schedule_category_pool_matches(uuid,uuid,uuid,integer,integer,integer)', 'EXECUTE')
    and has_function_privilege('anon',
    'public.complete_scheduled_match(uuid,uuid,integer,jsonb)', 'EXECUTE')
    and has_function_privilege('anon',
    'public.correct_scheduled_match_result(uuid,uuid,integer,jsonb,text)', 'EXECUTE')
    and has_function_privilege('anon',
    'public.read_category_pool_schedule(uuid,uuid)', 'EXECUTE')
    and has_function_privilege('anon',
    'public.read_scheduled_pool_match(uuid)', 'EXECUTE'),
    'public schedule and result RPCs granted');
end;
$$;

set local role anon;
select pg_temp.check_result(public.read_category_pool_schedule(
  (select tournament_id from pool_schedule_test_ids),
  'ffffffff-ffff-ffff-ffff-ffffffffffff')->>'status' = 'not_found',
  'anonymous schedule read');
select pg_temp.check_result(public.read_scheduled_pool_match(
  'ffffffff-ffff-ffff-ffff-ffffffffffff')->>'status' = 'not_found',
  'anonymous direct scheduled-match read');
select pg_temp.check_result(public.read_scheduled_pool_match(
  (select match_id from pool_schedule_test_ids))->>'status' = 'ok',
  'anonymous direct scheduled-match read by match ID');
reset role;

select '1..1';
select 'ok 1 - pool match scheduling assertions';
rollback;
