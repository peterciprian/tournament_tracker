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

create temporary table category_pool_test_ids (id uuid);
grant select on category_pool_test_ids to anon;

do $$
declare
  t uuid;
  other_t uuid;
  c uuid;
  other_c uuid;
  empty_c uuid;
  p1 uuid;
  p2 uuid;
  p3 uuid;
  other_category_p uuid;
  foreign_p uuid;
  r jsonb;
  h jsonb;
  op uuid;
begin
  t := (public.create_tournament('20000000-0000-0000-0000-000000000001', 'Pools')#>>'{tournament,id}')::uuid;
  other_t := (public.create_tournament('20000000-0000-0000-0000-000000000002', 'Other')#>>'{tournament,id}')::uuid;
  insert into category_pool_test_ids values (t);
  r := public.apply_tournament_workspace_command(t, '20000000-0000-0000-0000-000000000003', 0,
    'create_category', '{"name":"Open"}');
  c := (r#>>'{workspace,categories,0,id}')::uuid;
  r := public.apply_tournament_workspace_command(other_t, '20000000-0000-0000-0000-000000000004', 0,
    'create_category', '{"name":"Other"}');
  other_c := (r#>>'{workspace,categories,0,id}')::uuid;
  r := public.apply_tournament_workspace_command(t, '20000000-0000-0000-0000-000000000005', 1,
    'create_participant', jsonb_build_object('name', 'One', 'club', 'Club', 'categoryId', c));
  p1 := (r#>>'{operation,subjectId}')::uuid;
  r := public.apply_tournament_workspace_command(t, '20000000-0000-0000-0000-000000000006', 2,
    'create_participant', jsonb_build_object('name', 'Two', 'club', 'Club', 'categoryId', c));
  p2 := (r#>>'{operation,subjectId}')::uuid;
  r := public.apply_tournament_workspace_command(t, '20000000-0000-0000-0000-000000000007', 3,
    'create_participant', jsonb_build_object('name', 'Three', 'club', 'Club', 'categoryId', c));
  p3 := (r#>>'{operation,subjectId}')::uuid;
  r := public.apply_tournament_workspace_command(t, '20000000-0000-0000-0000-000000000025', 4,
    'create_category', '{"name":"Empty"}');
  empty_c := (r#>>'{operation,subjectId}')::uuid;
  r := public.apply_tournament_workspace_command(other_t, '20000000-0000-0000-0000-000000000008', 1,
    'create_participant', jsonb_build_object('name', 'Foreign', 'club', 'Club', 'categoryId', other_c));
  foreign_p := (r#>>'{operation,subjectId}')::uuid;

  perform pg_temp.check_result(public.read_category_pools(null, c)->>'status' = 'invalid',
    'null read arguments');
  perform pg_temp.check_result(public.read_category_pools(t, other_c)->>'status' = 'not_found',
    'category outside tournament');
  perform pg_temp.check_result(public.read_category_pools(t, c)->'revision' = 'null'::jsonb
    and public.read_category_pools(t, c)->'history' = '[]'::jsonb,
    'empty initial state');
  perform pg_temp.check_result(public.save_category_pools(t, empty_c,
    '20000000-0000-0000-0000-000000000026', 0, true, 'maximum', 1,
    '[["00000000-0000-0000-0000-000000000001"]]'::jsonb, false)->>'status' = 'invalid',
    'fewer than two entrants rejected');

  perform pg_temp.check_result(public.save_category_pools(t, c, '20000000-0000-0000-0000-000000000009',
    0, true, 'maximum', 2, jsonb_build_array(jsonb_build_array(p1::text, p2::text),
      jsonb_build_array(p3::text)), false)->>'status' = 'ok', 'maximum capacity save');
  r := public.read_category_pools(t, c);
  perform pg_temp.check_result(r#>>'{revision,version}' = '1'
    and r#>>'{revision,operationId}' = '20000000-0000-0000-0000-000000000009'
    and r#>>'{revision,mode}' = 'maximum' and r#>>'{revision,value}' = '2'
    and r#>>'{revision,rematches}' = 'true' and r#>>'{revision,finalized}' = 'false'
    and jsonb_array_length(r#>'{revision,pools}') = 2,
    'revision response fields');
  op := '20000000-0000-0000-0000-000000000009';
  perform pg_temp.check_result(public.save_category_pools(t, c, op, 0, true, 'maximum', 2,
    jsonb_build_array(jsonb_build_array(p1::text, p2::text), jsonb_build_array(p3::text)), false)
      ->>'status' = 'ok', 'exact retry succeeds before version check');
  perform pg_temp.check_result(public.save_category_pools(t, c, op, 0, true, 'maximum', 2,
    jsonb_build_array(jsonb_build_array(p1::text), jsonb_build_array(p2::text, p3::text)), false)
      ->>'status' = 'idempotency_conflict', 'changed request conflicts');
  perform pg_temp.check_result(public.save_category_pools(t, c, '20000000-0000-0000-0000-000000000010',
    0, true, 'maximum', 2, jsonb_build_array(jsonb_build_array(p1::text, p2::text),
      jsonb_build_array(p3::text)), false)->>'status' = 'conflict',
    'stale version returns conflict');
  perform pg_temp.check_result(public.create_tournament(op, 'Different')->>'status' = 'idempotency_conflict',
    'operation IDs are global across RPCs');

  -- Count mode accepts an explicit pool count with complete non-singleton membership.
  r := public.save_category_pools(t, c, '20000000-0000-0000-0000-000000000011', 1,
    false, 'count', 1, jsonb_build_array(jsonb_build_array(p1::text, p2::text, p3::text)), true);
  perform pg_temp.check_result(r->>'status' = 'ok' and r#>>'{revision,version}' = '2'
    and r#>>'{revision,finalized}' = 'true', 'count-mode pool count');
  r := public.save_category_pools(t, c, '20000000-0000-0000-0000-000000000012', 2,
    false, 'maximum', 3, jsonb_build_array(jsonb_build_array(p1::text, p2::text, p3::text)), false);
  perform pg_temp.check_result(r->>'status' = 'ok' and r#>>'{revision,version}' = '3'
    and r#>>'{revision,finalized}' = 'false', 'maximum can exceed entrant count and finalized is editable');

  perform pg_temp.check_result(public.save_category_pools(t, c, '20000000-0000-0000-0000-000000000013',
    3, true, 'maximum', 2, jsonb_build_array(jsonb_build_array(p1::text, p2::text, p3::text)), false)
      ->>'status' = 'invalid', 'maximum capacity enforced');
  perform pg_temp.check_result(public.save_category_pools(t, c, '20000000-0000-0000-0000-000000000014',
    3, true, 'count', 1, jsonb_build_array(jsonb_build_array(p1::text, p2::text),
      jsonb_build_array(p3::text)), false)->>'status' = 'invalid', 'count must match number of pools');
  perform pg_temp.check_result(public.save_category_pools(t, c, '20000000-0000-0000-0000-000000000015',
    3, true, 'maximum', 2, jsonb_build_array(jsonb_build_array(p1::text, p1::text),
      jsonb_build_array(p2::text, p3::text)), false)->>'status' = 'invalid', 'duplicate entrant rejected');
  perform pg_temp.check_result(public.save_category_pools(t, c, '20000000-0000-0000-0000-000000000016',
    3, true, 'maximum', 2, jsonb_build_array(jsonb_build_array(p1::text, p2::text)), false)
      ->>'status' = 'invalid', 'missing entrant rejected');
  perform pg_temp.check_result(public.save_category_pools(t, c, '20000000-0000-0000-0000-000000000017',
    3, true, 'maximum', 2, jsonb_build_array(jsonb_build_array(p1::text, p2::text),
      jsonb_build_array(foreign_p::text)), false)->>'status' = 'invalid', 'foreign entrant rejected');
  perform pg_temp.check_result(public.save_category_pools(t, c, '20000000-0000-0000-0000-000000000018',
    3, true, 'maximum', 2, '[["not-a-uuid"],["also-not-a-uuid"]]'::jsonb, false)->>'status' = 'invalid',
    'malformed UUIDs safely rejected');
  perform pg_temp.check_result(public.save_category_pools(t, c, '20000000-0000-0000-0000-000000000019',
    3, true, 'maximum', 2, '[["00000000-0000-0000-0000-000000000001",4]]'::jsonb, false)->>'status' = 'invalid',
    'non-string members safely rejected');
  perform pg_temp.check_result(public.save_category_pools(t, c, '20000000-0000-0000-0000-000000000027',
    3, true, 'maximum', 2, '[{"not":"a pool"}]'::jsonb, false)->>'status' = 'invalid',
    'non-array pool safely rejected');
  perform pg_temp.check_result(public.save_category_pools(t, c, '20000000-0000-0000-0000-000000000028',
    3, true, 'maximum', 2, '{}'::jsonb, false)->>'status' = 'invalid',
    'non-array pools safely rejected');
  perform pg_temp.check_result(public.save_category_pools(t, c, '20000000-0000-0000-0000-000000000020',
    3, true, 'other', 2, jsonb_build_array(jsonb_build_array(p1::text, p2::text),
      jsonb_build_array(p3::text)), false)->>'status' = 'invalid', 'unknown mode rejected');
  perform pg_temp.check_result(public.save_category_pools(t, c, '20000000-0000-0000-0000-000000000021',
    3, true, 'maximum', 0, jsonb_build_array(jsonb_build_array(p1::text, p2::text),
      jsonb_build_array(p3::text)), false)->>'status' = 'invalid', 'nonpositive value rejected');
  perform pg_temp.check_result(public.save_category_pools(t, c, '20000000-0000-0000-0000-000000000029',
    3, null, 'maximum', 2, jsonb_build_array(jsonb_build_array(p1::text, p2::text),
      jsonb_build_array(p3::text)), false)->>'status' = 'invalid', 'rematches must be explicit');
  perform pg_temp.check_result(public.save_category_pools(t, c, '20000000-0000-0000-0000-000000000022',
    3, true, 'maximum', 2, '[[],["00000000-0000-0000-0000-000000000001"]]'::jsonb, false)->>'status' = 'invalid',
    'empty pool rejected');
  perform pg_temp.check_result(public.save_category_pools(t, other_c,
    '20000000-0000-0000-0000-000000000023', 0, true, 'maximum', 2,
    jsonb_build_array(jsonb_build_array(p1::text, p2::text)), false)->>'status' = 'not_found',
    'cross-tournament category rejected');
  perform pg_temp.check_result(public.save_category_pools('ffffffff-ffff-ffff-ffff-ffffffffffff',
    c, '20000000-0000-0000-0000-000000000024', 0, true, 'maximum', 2,
    jsonb_build_array(jsonb_build_array(p1::text, p2::text)), false)->>'status' = 'not_found',
    'missing tournament rejected');

  h := public.read_category_pools(t, c)->'history';
  perform pg_temp.check_result(jsonb_array_length(h) = 3 and h#>>'{0,version}' = '1'
    and h#>>'{1,version}' = '2' and h#>>'{2,version}' = '3'
    and public.read_category_pools(t, c)#>>'{revision,version}' = '3',
    'history is ordered and failed attempts do not create revisions');
  r := public.apply_tournament_workspace_command(t, '20000000-0000-0000-0000-000000000030', 5,
    'create_participant', jsonb_build_object('name', 'Category only', 'club', 'Club', 'categoryId', empty_c));
  other_category_p := (r#>>'{operation,subjectId}')::uuid;
  perform pg_temp.check_result(public.save_category_pools(t, c, '20000000-0000-0000-0000-000000000031',
    3, false, 'count', 1, jsonb_build_array(jsonb_build_array(p1::text, p2::text, other_category_p::text)), false)
      ->>'status' = 'invalid', 'same tournament different category entrant rejected');
  r := public.apply_tournament_workspace_command(t, '20000000-0000-0000-0000-000000000032', 6,
    'register_participant', jsonb_build_object('categoryId', c, 'participantId', other_category_p));
  perform pg_temp.check_result(r->>'status' = 'ok', 'new registration succeeds');
  perform pg_temp.check_result(public.save_category_pools(t, c, '20000000-0000-0000-0000-000000000033',
    3, false, 'count', 1, jsonb_build_array(jsonb_build_array(p1::text, p2::text, p3::text)), false)
      ->>'status' = 'invalid', 'stale roster rejected after registration');
  perform pg_temp.check_result(public.read_category_pools(t, c)#>>'{revision,version}' = '3',
    'registration does not erase historical revision');
  r := public.save_category_pools(t, c, '20000000-0000-0000-0000-000000000035',
    3, false, 'count', 1,
    jsonb_build_array(jsonb_build_array(p1::text, p2::text, p3::text, other_category_p::text)), false);
  perform pg_temp.check_result(r->>'status' = 'ok'
    and r#>>'{revision,version}' = '4' and r#>>'{revision,finalized}' = 'false',
    'unfinalized draw remains editable');
  perform pg_temp.check_result(not has_schema_privilege('anon', 'match_private', 'USAGE'),
    'private schema unavailable');
  perform pg_temp.check_result(not has_table_privilege('anon', 'match_private.category_pool_revisions', 'INSERT')
    and not has_table_privilege('anon', 'match_private.category_pool_revisions', 'UPDATE')
    and not has_table_privilege('anon', 'match_private.category_pool_revisions', 'DELETE'),
    'no direct revision writes');
  perform pg_temp.check_result(not has_function_privilege('anon',
    'match_private.category_pools_response(uuid,uuid,text)', 'EXECUTE'),
    'private response helper unavailable');
  perform pg_temp.check_result(has_function_privilege('anon',
    'public.save_category_pools(uuid,uuid,uuid,integer,boolean,text,integer,jsonb,boolean)', 'EXECUTE')
    and has_function_privilege('anon', 'public.read_category_pools(uuid,uuid)', 'EXECUTE'),
    'public RPCs granted');
end;
$$;

set local role anon;
select pg_temp.check_result(public.read_category_pools(
  (select id from category_pool_test_ids), 'ffffffff-ffff-ffff-ffff-ffffffffffff')->>'status' = 'not_found',
  'anonymous read RPC');
reset role;

select '1..1';
select 'ok 1 - category pool database assertions';
rollback;
