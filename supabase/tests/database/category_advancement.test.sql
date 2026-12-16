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

create temporary table category_advancement_test_ids (
  tournament_id uuid,
  category_id uuid,
  participant_a uuid,
  participant_b uuid,
  scheduled_match_id uuid
);
grant select on category_advancement_test_ids to anon;

do $$
declare
  t uuid;
  c uuid;
  p1 uuid;
  p2 uuid;
  p3 uuid;
  other_category uuid;
  outsider uuid;
  r jsonb;
  schedule jsonb;
  match_row jsonb;
  first_scheduled_match uuid;
  first_match uuid;
  other_match uuid;
  other_snapshot jsonb;
  selection_snapshot jsonb;
  draft_snapshot jsonb;
  n integer := 0;
  selections jsonb;
  incomplete_slots jsonb;
  complete_slots jsonb;
  fingerprint text := repeat('0', 32);
begin
  t := (public.create_tournament(
    '40000000-0000-0000-0000-000000000001', 'Advancement')#>>'{tournament,id}')::uuid;
  r := public.apply_tournament_workspace_command(t,
    '40000000-0000-0000-0000-000000000002', 0,
    'create_category', '{"name":"Open"}');
  c := (r#>>'{operation,subjectId}')::uuid;
  r := public.apply_tournament_workspace_command(t,
    '40000000-0000-0000-0000-000000000003', 1,
    'create_participant', jsonb_build_object('name','One','club','A','categoryId',c));
  p1 := (r#>>'{operation,subjectId}')::uuid;
  r := public.apply_tournament_workspace_command(t,
    '40000000-0000-0000-0000-000000000004', 2,
    'create_participant', jsonb_build_object('name','Two','club','B','categoryId',c));
  p2 := (r#>>'{operation,subjectId}')::uuid;
  r := public.apply_tournament_workspace_command(t,
    '40000000-0000-0000-0000-000000000005', 3,
    'create_participant', jsonb_build_object('name','Three','club','C','categoryId',c));
  p3 := (r#>>'{operation,subjectId}')::uuid;
  r := public.apply_tournament_workspace_command(t,
    '40000000-0000-0000-0000-000000000021', 4,
    'create_category', '{"name":"Other"}');
  other_category := (r#>>'{operation,subjectId}')::uuid;
  r := public.apply_tournament_workspace_command(t,
    '40000000-0000-0000-0000-000000000022', 5,
    'create_participant', jsonb_build_object('name','Outside','club','X','categoryId',other_category));
  outsider := (r#>>'{operation,subjectId}')::uuid;

  insert into category_advancement_test_ids(tournament_id, category_id, participant_a, participant_b)
    values (t, c, p1, p2);
  perform pg_temp.check_result(public.read_category_advancement(t,c)->>'status' = 'ok'
    and public.read_category_advancement(t,c)->'selection' = 'null'::jsonb
    and public.read_category_advancement(t,c)->'bracketDraft' = 'null'::jsonb,
    'initial advancement state is empty');
  selections := jsonb_build_array(
    jsonb_build_object('participantId',p1::text,'poolIndex',0),
    jsonb_build_object('participantId',p2::text,'poolIndex',0));
  perform pg_temp.check_result(public.save_category_qualifiers(t,c,
    '40000000-0000-0000-0000-000000000006',0,1,1,fingerprint,selections)->>'status' = 'needs_review',
    'qualifier save requires a finalized schedule and completed results');

  r := public.save_category_pools(t,c,'40000000-0000-0000-0000-000000000007',
    0,true,'count',1,jsonb_build_array(jsonb_build_array(p1::text,p2::text,p3::text)),true);
  perform pg_temp.check_result(r->>'status' = 'ok', 'finalized pool saved');
  r := public.schedule_category_pool_matches(t,c,'40000000-0000-0000-0000-000000000008',
    1,0,60);
  perform pg_temp.check_result(r->>'status' = 'ok'
    and jsonb_array_length(r#>'{schedule,matches}') = 6,
    'two scheduled meetings exist for every pool pair when rematches are enabled');
  schedule := r#>'{schedule,matches}';

  begin
    alter table match_private.scheduled_pool_matches disable trigger scheduled_pool_matches_immutable;
    delete from match_private.scheduled_pool_matches
      where id = (schedule#>>'{0,id}')::uuid;
    alter table match_private.scheduled_pool_matches enable trigger scheduled_pool_matches_immutable;
    perform pg_temp.check_result(public.save_category_qualifiers(t,c,
      '40000000-0000-0000-0000-000000000023',0,1,1,fingerprint,selections)->>'status' = 'needs_review',
      'missing scheduled meeting blocks selection');
    raise exception using errcode = 'P0002', message = 'restore test schedule';
  exception when sqlstate 'P0002' then
    null;
  end;

  for match_row in select e.value from jsonb_array_elements(schedule) e(value) loop
    if n = 0 then
      first_scheduled_match := (match_row->>'id')::uuid;
    end if;
    n := n + 1;
    r := public.complete_scheduled_match((match_row->>'id')::uuid,
      ('41000000-0000-0000-0000-' ||
       lpad((10+n)::text,12,'0'))::uuid, 0,
      '{"scoreA":0,"scoreB":0,"outcome":"none"}'::jsonb);
    if n = 1 then
      perform pg_temp.check_result(r->>'status' = 'ok', 'first pool result completed');
      perform pg_temp.check_result(public.save_category_qualifiers(t,c,
        '40000000-0000-0000-0000-000000000006',0,1,1,fingerprint,selections)->>'status' = 'needs_review',
        'selection is gated until every scheduled pool match has an explicit result');
    else
      perform pg_temp.check_result(r->>'status' = 'ok', 'remaining pool result completed');
    end if;
  end loop;

  fingerprint := public.read_category_advancement(t,c)#>>'{live,resultFingerprint}';
  r := public.save_category_qualifiers(t,c,
    '40000000-0000-0000-0000-000000000006',0,1,1,fingerprint,selections);
  perform pg_temp.check_result(r->>'status' = 'ok'
    and r#>>'{selection,version}' = '1'
    and r#>>'{selection,poolVersion}' = '1'
    and r#>>'{selection,scheduleVersion}' = '1'
    and jsonb_array_length(r#>'{selection,resultVersions}') = 6
    and r#>>'{live,resultsComplete}' = 'true'
    and r#>>'{live,needsReview}' = 'false',
    'selection saves with a complete current result-version snapshot');
  perform pg_temp.check_result(public.save_category_qualifiers(t,c,
    '40000000-0000-0000-0000-000000000006',0,1,1,fingerprint,selections)->>'status' = 'ok',
    'qualifier retry is idempotent');
  perform pg_temp.check_result(public.save_category_qualifiers(t,c,
    '40000000-0000-0000-0000-000000000006',0,1,1,fingerprint,
    jsonb_build_array(jsonb_build_object('participantId',p1::text,'poolIndex',0)))->>'status'
      = 'idempotency_conflict',
    'changed qualifier retry conflicts');
  perform pg_temp.check_result(public.save_category_qualifiers(t,c,
    '40000000-0000-0000-0000-000000000009',1,1,1,fingerprint,
    jsonb_build_array(jsonb_build_object('participantId',p1::text,'poolIndex',1)))->>'status'
      = 'invalid',
    'pool index must identify the participant current pool');
  perform pg_temp.check_result(public.save_category_qualifiers(t,c,
    '40000000-0000-0000-0000-000000000010',1,1,1,fingerprint,
    jsonb_build_array(
      jsonb_build_object('participantId',p1::text,'poolIndex',0),
      jsonb_build_object('participantId',p1::text,'poolIndex',0)))->>'status' = 'invalid',
    'duplicate qualifier is rejected');
  perform pg_temp.check_result(public.save_category_qualifiers(t,c,
    '40000000-0000-0000-0000-000000000024',1,1,1,fingerprint,
    jsonb_build_array(jsonb_build_object('participantId',outsider::text,'poolIndex',0)))->>'status' = 'invalid',
    'participant from another category is rejected');
  perform pg_temp.check_result(public.save_category_qualifiers(t,c,
    '40000000-0000-0000-0000-000000000011',0,1,1,fingerprint,selections)->>'status' = 'conflict',
    'stale qualifier version conflicts');

  incomplete_slots := jsonb_build_array(
    jsonb_build_object('participantId',p1::text,'bye',false),
    jsonb_build_object('participantId',p2::text,'bye',false),
    jsonb_build_object('participantId',null,'bye',false));
  r := public.save_category_bracket_draft(t,c,
    '40000000-0000-0000-0000-000000000012',0,1,incomplete_slots,false);
  perform pg_temp.check_result(r->>'status' = 'ok'
    and r#>>'{bracketDraft,complete}' = 'false'
    and r#>>'{bracketDraft,slots,2,participantId}' is null
    and r#>>'{bracketDraft,slots,2,bye}' = 'false',
    'unresolved draft slot is preserved and marked incomplete');
  perform pg_temp.check_result(public.save_category_bracket_draft(t,c,
    '40000000-0000-0000-0000-000000000013',1,1,
    jsonb_build_array(jsonb_build_object('participantId',p1::text,'bye',false)),false)
    ->>'status' = 'invalid',
    'draft must explicitly cover every selected entrant');

  complete_slots := jsonb_build_array(
    jsonb_build_object('participantId',p1::text,'bye',false),
    jsonb_build_object('participantId',p2::text,'bye',false),
    jsonb_build_object('participantId',null,'bye',true));
  r := public.save_category_bracket_draft(t,c,
    '40000000-0000-0000-0000-000000000014',1,1,complete_slots,true);
  perform pg_temp.check_result(r->>'status' = 'ok'
    and r#>>'{bracketDraft,version}' = '2'
    and r#>>'{bracketDraft,complete}' = 'true'
    and r#>>'{bracketDraft,thirdPlace}' = 'true',
    'explicit confirmed bye and optional third-place setting are persisted');
  perform pg_temp.check_result(public.save_category_bracket_draft(t,c,
    '40000000-0000-0000-0000-000000000015',1,1,complete_slots,true)->>'status' = 'conflict',
    'stale draft version conflicts');

  first_match := (schedule#>>'{0,matchId}')::uuid;
  other_match := (schedule#>>'{1,matchId}')::uuid;
  other_snapshot := public.read_match(other_match)->'match';
  r := public.read_category_advancement(t,c);
  selection_snapshot := r->'selection';
  draft_snapshot := r->'bracketDraft';
  perform pg_temp.check_result(public.apply_match_command(first_match,
    '40000000-0000-0000-0000-000000000030',1,'score',
    '{"fencer":"A","delta":1}')->>'status' = 'ok', 'completed match live score can change');
  perform pg_temp.check_result(public.apply_match_command(first_match,
    '40000000-0000-0000-0000-000000000031',2,'card',
    '{"fencer":"B","color":"Red"}')->>'status' = 'ok', 'completed match live cards can change');
  perform pg_temp.check_result(public.apply_match_command(first_match,
    '40000000-0000-0000-0000-000000000032',3,'start',
    '{}'::jsonb)->>'status' = 'ok', 'completed match timer can run');
  r := public.read_category_advancement(t,c);
  perform pg_temp.check_result(r#>>'{live,resultFingerprint}' = fingerprint
    and r->'selection' = selection_snapshot and r->'bracketDraft' = draft_snapshot
    and r#>>'{live,needsReview}' = 'false'
    and public.read_match(other_match)->'match' = other_snapshot,
    'unconfirmed live edits leave qualifier snapshot, draft, and other completed match unchanged');

  r := public.correct_scheduled_match_result(first_scheduled_match,
    '40000000-0000-0000-0000-000000000016',1,
    '{"scoreA":0,"scoreB":1,"outcome":"B"}'::jsonb,'Verified correction');
  perform pg_temp.check_result(r->>'status' = 'ok', 'pool result correction appends a revision');
  perform pg_temp.check_result(public.save_category_qualifiers(t,c,
    '40000000-0000-0000-0000-000000000020',1,1,1,fingerprint,selections)->>'status' = 'conflict',
    'a result correction since the organizer read conflicts');
  perform pg_temp.check_result(public.save_category_bracket_draft(t,c,
    '40000000-0000-0000-0000-000000000028',2,1,complete_slots,true)->>'status' = 'needs_review',
    'a result correction blocks saving a draft based on the old selection');
  r := public.read_category_advancement(t,c);
  perform pg_temp.check_result(r->>'status' = 'needs_review'
    and r#>>'{selection,stale}' = 'true'
    and r#>>'{bracketDraft,stale}' = 'true'
    and r#>>'{live,needsReview}' = 'true'
    and jsonb_array_length(r->'selectionHistory') = 1
    and jsonb_array_length(r->'bracketDraftHistory') = 2
    and public.read_match(other_match)->'match' = other_snapshot,
    'corrected latest result marks selection and its draft stale without rewriting them');

  fingerprint := r#>>'{live,resultFingerprint}';
  r := public.save_category_qualifiers(t,c,
    '40000000-0000-0000-0000-000000000025',1,1,1,fingerprint,
    jsonb_build_array(jsonb_build_object('participantId',p1::text,'poolIndex',0)));
  perform pg_temp.check_result(r->>'status' = 'ok'
    and r#>>'{selection,version}' = '2'
    and r#>>'{bracketDraft,version}' = '2'
    and r#>>'{bracketDraft,stale}' = 'true'
    and jsonb_array_length(r#>'{bracketDraft,slots}') = 3,
    'new selection makes existing draft stale without rewriting it');
  perform pg_temp.check_result(public.save_category_bracket_draft(t,c,
    '40000000-0000-0000-0000-000000000026',2,1,complete_slots,true)->>'status' = 'conflict',
    'draft based on an old selection conflicts');

  r := public.save_category_pools(t,c,'40000000-0000-0000-0000-000000000017',
    1,false,'count',3,jsonb_build_array(
      jsonb_build_array(p1::text),jsonb_build_array(p2::text),jsonb_build_array(p3::text)),true);
  perform pg_temp.check_result(r->>'status' = 'ok' and r#>>'{revision,version}' = '2',
    'singleton groups can be finalized');
  r := public.read_category_advancement(t,c);
  perform pg_temp.check_result(r#>>'{selection,stale}' = 'true'
    and r#>>'{bracketDraft,stale}' = 'true',
    'a new draw marks the selection and bracket draft stale');
  perform pg_temp.check_result(public.save_category_bracket_draft(t,c,
    '40000000-0000-0000-0000-000000000029',2,2,complete_slots,true)->>'status' = 'needs_review',
    'a new draw blocks a bracket draft based on the previous draw');
  r := public.schedule_category_pool_matches(t,c,'40000000-0000-0000-0000-000000000018',
    2,1,60);
  perform pg_temp.check_result(r->>'status' = 'ok' and jsonb_array_length(r#>'{schedule,matches}') = 0,
    'all-singleton draw creates no matches');
  perform pg_temp.check_result(public.save_category_qualifiers(t,c,
    '40000000-0000-0000-0000-000000000019',2,2,2,fingerprint,selections)->>'status' = 'needs_review',
    'advancement rejects empty/singleton pool schedules');

  begin
    update match_private.category_qualifier_revisions
      set selections = '[]'::jsonb where category_id = c;
    perform pg_temp.check_result(false, 'qualifier history must be immutable');
  exception when sqlstate '55000' then
    null;
  end;
  perform pg_temp.check_result(not has_schema_privilege('anon','match_private','USAGE')
    and not has_table_privilege('anon',
      'match_private.category_qualifier_revisions','INSERT,UPDATE,DELETE')
    and not has_table_privilege('anon',
      'match_private.category_bracket_draft_revisions','INSERT,UPDATE,DELETE'),
    'private advancement tables are not directly accessible');
  perform pg_temp.check_result(has_function_privilege('anon',
    'public.read_category_advancement(uuid,uuid)','EXECUTE')
    and has_function_privilege('anon',
      'public.save_category_qualifiers(uuid,uuid,uuid,integer,integer,integer,text,jsonb)','EXECUTE')
    and has_function_privilege('anon',
      'public.save_category_bracket_draft(uuid,uuid,uuid,integer,integer,jsonb,boolean)','EXECUTE'),
    'public advancement RPCs are granted');
end;
$$;

set local role anon;
select pg_temp.check_result(public.read_category_advancement(
  (select tournament_id from category_advancement_test_ids),
  (select category_id from category_advancement_test_ids))->>'status' = 'needs_review',
  'anonymous advancement read returns live stale state');
select pg_temp.check_result(public.read_category_advancement(
  (select tournament_id from category_advancement_test_ids),
  'ffffffff-ffff-ffff-ffff-ffffffffffff')->>'status' = 'not_found',
  'anonymous advancement read hides unknown category');
reset role;

select '1..1';
select 'ok 1 - category advancement assertions';
rollback;
