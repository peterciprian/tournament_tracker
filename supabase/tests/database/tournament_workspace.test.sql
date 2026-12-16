-- Run after both migrations against a disposable database; all changes roll back.
begin;

create function pg_temp.check_result(p_ok boolean, p_message text)
returns void language plpgsql as $$
begin
  if p_ok is distinct from true then
    raise exception 'FAILED: %', p_message;
  end if;
end;
$$;

create temporary table workspace_test_ids (id uuid);
grant select on workspace_test_ids to anon;

do $$
declare
  t uuid;
  other_t uuid;
  c uuid;
  c2 uuid;
  other_c uuid;
  p uuid;
  p2 uuid;
  r jsonb;
  h jsonb;
  op uuid;
begin
  t := (public.create_tournament('10000000-0000-0000-0000-000000000001', 'Event')#>>'{tournament,id}')::uuid;
  other_t := (public.create_tournament('10000000-0000-0000-0000-000000000002', 'Other')#>>'{tournament,id}')::uuid;
  insert into workspace_test_ids values (other_t);
  perform pg_temp.check_result(public.read_tournament_workspace(null)->>'status' = 'invalid', 'null read');
  perform pg_temp.check_result(public.read_tournament_workspace('ffffffff-ffff-ffff-ffff-ffffffffffff')->>'status' = 'not_found', 'missing read');
  perform pg_temp.check_result(public.read_tournament_workspace(t)#>>'{workspace,version}' = '0', 'initial version');
  perform pg_temp.check_result(public.read_tournament_workspace(t)#>'{workspace,matches}' = '[]'::jsonb, 'initial matches empty');
  r := public.create_match('10000000-0000-0000-0000-000000000011', t, 'Clock', 180);
  perform pg_temp.check_result(public.read_tournament_workspace(t)#>>'{workspace,matches,0,id}' = r#>>'{match,id}'
    and public.read_tournament_workspace(t)#>>'{workspace,matches,0,name}' = 'Clock'
    and public.read_tournament_workspace(other_t)#>'{workspace,matches}' = '[]'::jsonb,
    'existing match listed only in its tournament');
  perform pg_temp.check_result(public.read_tournament_workspace_history(t)->'history' = '[]'::jsonb, 'initial history');

  r := public.apply_tournament_workspace_command(t, '10000000-0000-0000-0000-000000000003', 0,
    'create_category', '{"name":"Open"}');
  c := (r#>>'{workspace,categories,0,id}')::uuid;
  perform pg_temp.check_result(r->>'status' = 'ok' and r#>>'{workspace,version}' = '1', 'create category');
  r := public.apply_tournament_workspace_command(t, '10000000-0000-0000-0000-000000000004', 1,
    'create_category', '{"name":"Open"}');
  select id into c2 from match_private.categories where tournament_id = t and id <> c;
  perform pg_temp.check_result(c2 is not null and jsonb_array_length(r#>'{workspace,categories}') = 2,
    'duplicate category names allowed');
  r := public.apply_tournament_workspace_command(other_t, '10000000-0000-0000-0000-000000000005', 0,
    'create_category', '{"name":"Other"}');
  other_c := (r#>>'{workspace,categories,0,id}')::uuid;

  op := '10000000-0000-0000-0000-000000000006';
  r := public.apply_tournament_workspace_command(t, op, 2, 'create_participant',
    jsonb_build_object('name', 'Alex', 'club', 'Club', 'categoryId', c));
  select id into p from match_private.participants where tournament_id = t;
  perform pg_temp.check_result(r->>'status' = 'ok' and r#>>'{workspace,version}' = '3'
    and (r#>>'{operation,subjectId}')::uuid = p
    and jsonb_array_length(r#>'{workspace,registrations}') = 1, 'atomic participant and registration');
  perform pg_temp.check_result(public.apply_tournament_workspace_command(t, op, 2, 'create_participant',
    jsonb_build_object('name', 'Alex', 'club', 'Club', 'categoryId', c))->>'status' = 'ok', 'retry before version check');
  perform pg_temp.check_result(public.apply_tournament_workspace_command(t, op, 2, 'create_participant',
    jsonb_build_object('name', 'Changed', 'club', 'Club', 'categoryId', c))->>'status' = 'idempotency_conflict',
    'changed request rejected');
  perform pg_temp.check_result(public.create_tournament(op, 'X')->>'status' = 'idempotency_conflict',
    'workspace operation id conflicts with old RPC');
  perform pg_temp.check_result(public.apply_tournament_workspace_command(t,
    '10000000-0000-0000-0000-000000000001', 3, 'create_category', '{"name":"X"}')->>'status' = 'idempotency_conflict',
    'old RPC operation id conflicts with workspace');
  perform pg_temp.check_result((select count(*) = 1 from match_private.participants where tournament_id = t)
    and (select count(*) = 1 from match_private.category_entries where tournament_id = t), 'retry does not duplicate');

  r := public.apply_tournament_workspace_command(t, '10000000-0000-0000-0000-000000000007', 3,
    'create_participant', '{"name":"Alex","club":"Club"}');
  select id into p2 from match_private.participants where tournament_id = t and id <> p;
  perform pg_temp.check_result(r->>'status' = 'ok' and p2 is not null, 'duplicate participant names allowed');
  r := public.apply_tournament_workspace_command(t, '10000000-0000-0000-0000-000000000008', 4,
    'register_participant', jsonb_build_object('categoryId', c2, 'participantId', p));
  perform pg_temp.check_result(r->>'status' = 'ok' and jsonb_array_length(r#>'{workspace,registrations}') = 2,
    'participant can register in multiple categories');
  perform pg_temp.check_result(public.apply_tournament_workspace_command(t, op, 2, 'create_participant',
    jsonb_build_object('name', 'Alex', 'club', 'Club', 'categoryId', c))#>>'{workspace,version}' = '5',
    'retry returns current workspace');
  perform pg_temp.check_result((public.apply_tournament_workspace_command(t, op, 2, 'create_participant',
    jsonb_build_object('name', 'Alex', 'club', 'Club', 'categoryId', c))#>>'{operation,subjectId}')::uuid = p,
    'retry identifies the original subject');
  r := public.apply_tournament_workspace_command(t, '10000000-0000-0000-0000-000000000009', 4,
    'edit_participant', jsonb_build_object('participantId', p, 'name', 'Stale', 'club', 'Club'));
  perform pg_temp.check_result(r->>'status' = 'conflict' and r#>>'{workspace,version}' = '5',
    'stale edit returns current version');
  perform pg_temp.check_result(public.apply_tournament_workspace_command(t, '10000000-0000-0000-0000-000000000009', 5,
    'register_participant', jsonb_build_object('categoryId', c, 'participantId', p))->>'status' = 'invalid',
    'duplicate registration rejected');
  perform pg_temp.check_result(public.apply_tournament_workspace_command(t, '10000000-0000-0000-0000-000000000009', 5,
    'register_participant', jsonb_build_object('categoryId', other_c, 'participantId', p))->>'status' = 'not_found',
    'cross-tournament category rejected');
  perform pg_temp.check_result(public.apply_tournament_workspace_command(other_t, '10000000-0000-0000-0000-000000000009', 1,
    'register_participant', jsonb_build_object('categoryId', other_c, 'participantId', p))->>'status' = 'not_found',
    'cross-tournament participant rejected');
  perform pg_temp.check_result(public.apply_tournament_workspace_command(t, '10000000-0000-0000-0000-000000000009', 5,
    'create_participant', jsonb_build_object('name', 'No partial', 'club', 'Club', 'categoryId', other_c))->>'status' = 'not_found',
    'atomic creation rejects foreign category');
  perform pg_temp.check_result((select count(*) = 2 from match_private.participants where tournament_id = t)
    and not exists(select 1 from match_private.operations where operation_id = '10000000-0000-0000-0000-000000000009'),
    'failed operations leave no partial writes or idempotency record');

  perform pg_temp.check_result(public.apply_tournament_workspace_command(t, '10000000-0000-0000-0000-000000000009', 5,
    'edit_category', '{"categoryId":"bad","name":"X"}')->>'status' = 'invalid', 'malformed UUID');
  perform pg_temp.check_result(public.apply_tournament_workspace_command(t, '10000000-0000-0000-0000-000000000009', 5,
    'create_category', '{"name":" ","extra":true}')->>'status' = 'invalid', 'extra payload keys');
  perform pg_temp.check_result(public.apply_tournament_workspace_command(t, '10000000-0000-0000-0000-000000000009', 5,
    'create_category', jsonb_build_object('name', U&'\00A0\FEFF'))->>'status' = 'invalid', 'Unicode whitespace rejected');
  perform pg_temp.check_result(public.apply_tournament_workspace_command(t, '10000000-0000-0000-0000-000000000009', 5,
    'delete_participant', jsonb_build_object('participantId', p))->>'status' = 'invalid', 'deletion unsupported');
  r := public.apply_tournament_workspace_command(t, '10000000-0000-0000-0000-000000000009', 5,
    'edit_participant', jsonb_build_object('participantId', p, 'name', 'Alex New', 'club', 'New Club'));
  perform pg_temp.check_result(r->>'status' = 'ok' and r#>>'{workspace,version}' = '6', 'edit participant');
  r := public.apply_tournament_workspace_command(t, '10000000-0000-0000-0000-000000000010', 6,
    'edit_category', jsonb_build_object('categoryId', c, 'name', 'Changed'));
  perform pg_temp.check_result(r->>'status' = 'ok' and r#>>'{workspace,version}' = '7', 'edit category');
  h := public.read_tournament_workspace_history(t)->'history';
  perform pg_temp.check_result(jsonb_array_length(h) = 7 and h#>>'{5,before,name}' = 'Alex'
    and h#>>'{5,after,name}' = 'Alex New' and h#>>'{6,before,name}' = 'Open'
    and h#>>'{6,after,name}' = 'Changed' and h#>>'{0,version}' = '1'
    and h#>>'{6,version}' = '7', 'ordered history retains before and after');

  begin
    insert into match_private.category_entries values (t, other_c, p2);
    raise exception 'FAILED: cross-tournament foreign key accepted';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into match_private.category_entries values (t, c, p);
    raise exception 'FAILED: duplicate registration accepted';
  exception when unique_violation then null;
  end;
  perform pg_temp.check_result(not has_schema_privilege('anon', 'match_private', 'USAGE'), 'private schema');
  perform pg_temp.check_result(not has_table_privilege('anon', 'match_private.categories', 'INSERT')
    and not has_table_privilege('anon', 'match_private.participants', 'UPDATE')
    and not has_table_privilege('anon', 'match_private.category_entries', 'DELETE')
    and not has_table_privilege('anon', 'match_private.workspace_history', 'INSERT'), 'no anonymous direct writes');
  perform pg_temp.check_result(not has_function_privilege('anon', 'match_private.workspace_response(uuid,text)', 'EXECUTE'),
    'private helper unavailable');
  perform pg_temp.check_result(has_function_privilege('anon',
    'public.apply_tournament_workspace_command(uuid,uuid,integer,text,jsonb)', 'EXECUTE'), 'public command granted');
end;
$$;

set local role anon;
select pg_temp.check_result(public.read_tournament_workspace('ffffffff-ffff-ffff-ffff-ffffffffffff')->>'status' = 'not_found',
  'anonymous read RPC');
select pg_temp.check_result(public.apply_tournament_workspace_command('ffffffff-ffff-ffff-ffff-ffffffffffff',
  '10000000-0000-0000-0000-000000000099', 0, 'create_category', '{"name":"Test"}')->>'status' = 'not_found',
  'anonymous command RPC');
select pg_temp.check_result(public.apply_tournament_workspace_command((select id from workspace_test_ids),
  '10000000-0000-0000-0000-000000000099', 1, 'create_category', '{"name":"Public edit"}')->>'status' = 'ok',
  'anonymous command can commit');
reset role;
select pg_temp.check_result((select count(*) = 1 from match_private.workspace_history
  where operation_id = '10000000-0000-0000-0000-000000000099'), 'anonymous command retains history');

-- A single TAP result also lets pg_prove run this script without pgTAP.
select '1..1';
select 'ok 1 - tournament workspace assertions';
rollback;
