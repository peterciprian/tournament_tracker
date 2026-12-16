begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

create temporary table results (key text primary key, value jsonb not null);
insert into results values ('tournament',
  public.create_tournament('00000000-0000-0000-0000-000000000001', 'Tournament'));
select is((select value->>'status' from results where key = 'tournament'), 'ok', 'create tournament');
select is(
  public.create_tournament('00000000-0000-0000-0000-000000000001', 'Tournament'),
  (select value from results where key = 'tournament'), 'tournament retry returns same id');
select is(
  public.create_tournament('00000000-0000-0000-0000-000000000001', 'Different')->>'status',
  'idempotency_conflict', 'changed tournament request conflicts');
select is(public.create_tournament(null, 'Tournament')->>'status', 'invalid', 'null operation rejected');
select is(public.create_tournament('00000000-0000-0000-0000-000000000002', '  ')->>'status',
  'invalid', 'empty tournament name rejected');
select is(public.create_tournament('00000000-0000-0000-0000-000000000002', E'\n\t')->>'status',
  'invalid', 'whitespace-only tournament name rejected');
select is(public.create_tournament('00000000-0000-0000-0000-000000000002', E' \r\n\t\v\f')->>'status',
  'invalid', 'mixed ASCII whitespace-only tournament name rejected');
select is(public.create_tournament('00000000-0000-0000-0000-000000000002',
  U&'\00A0\1680\2007\202F\FEFF')->>'status', 'invalid', 'Unicode whitespace-only tournament name rejected');
select is((select count(*)::integer from unnest(array[
  9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,
  8200,8201,8202,8232,8233,8239,8287,12288,65279
]) as whitespace(code)
where public.create_tournament('00000000-0000-0000-0000-000000000002', chr(code))->>'status' <> 'invalid'),
  0, 'every JavaScript trim whitespace character is rejected by tournament RPC');
select is(public.create_match('00000000-0000-0000-0000-000000000002',
  'ffffffff-ffff-ffff-ffff-ffffffffffff', 'Match', 1)->>'status',
  'not_found', 'unknown tournament rejected');
select is(public.create_match('00000000-0000-0000-0000-000000000002',
  (select (value#>>'{tournament,id}')::uuid from results where key = 'tournament'),
  E' \r\n\t\v\f', 1)->>'status', 'invalid', 'whitespace-only match name rejected');
select is(public.create_match('00000000-0000-0000-0000-000000000002',
  (select (value#>>'{tournament,id}')::uuid from results where key = 'tournament'),
  U&'\00A0\1680\2007\202F\FEFF', 1)->>'status', 'invalid', 'Unicode whitespace-only match name rejected');
select is(public.create_match('00000000-0000-0000-0000-000000000002',
  (select (value#>>'{tournament,id}')::uuid from results where key = 'tournament'),
  '', 1)->>'status', 'invalid', 'empty match name rejected');
select is(public.create_match('00000000-0000-0000-0000-000000000002',
  (select (value#>>'{tournament,id}')::uuid from results where key = 'tournament'),
  'Match', 0)->>'status', 'invalid', 'zero duration rejected');
insert into results
select 'created', public.create_match('00000000-0000-0000-0000-000000000002',
  (value#>>'{tournament,id}')::uuid, 'Match', 1)
from results where key = 'tournament';
select is((select value->>'status' from results where key = 'created'), 'ok', 'create match');
select is((select value#>>'{match,remainingMs}' from results where key = 'created'), '1000',
  'duration converted to milliseconds');
select is((select value#>'{match,cards}' from results where key = 'created'), '[]'::jsonb,
  'initial cards empty');
select is((select value#>>'{match,tournamentName}' from results where key = 'created'), 'Tournament',
  'tournament name included');
select ok((select value ? 'serverTime' from results where key = 'created'), 'server clock included');
select is(public.create_tournament('00000000-0000-0000-0000-000000000002', 'X')->>'status',
  'idempotency_conflict', 'operation ids are global across RPCs');
select is(public.read_match('ffffffff-ffff-ffff-ffff-ffffffffffff')->>'status', 'not_found', 'unknown match');
select is(public.read_match(null)->>'status', 'invalid', 'null match id');

insert into results
select 'start', public.apply_match_command((value#>>'{match,id}')::uuid,
  '00000000-0000-0000-0000-000000000003', 0, 'start', '{}'::jsonb)
from results where key = 'created';
select is((select value#>>'{match,running}' from results where key = 'start'), 'true', 'start runs');
select ok((select value#>>'{match,startedAt}' is not null from results where key = 'start'), 'start timestamp');
select is((select value#>>'{match,version}' from results where key = 'start'), '1', 'start increments version');
select is(public.apply_match_command(
  (select (value#>>'{match,id}')::uuid from results where key = 'created'),
  '00000000-0000-0000-0000-000000000003', 0, 'start', '{}'::jsonb)->>'status',
  'ok', 'retry precedes version conflict');
select is(public.apply_match_command(
  (select (value#>>'{match,id}')::uuid from results where key = 'created'),
  '00000000-0000-0000-0000-000000000003', 1, 'pause', '{}'::jsonb)->>'status',
  'idempotency_conflict', 'changed command and version conflict before version check');
select is(public.apply_match_command(
  (select (value#>>'{match,id}')::uuid from results where key = 'created'),
  '00000000-0000-0000-0000-000000000004', 0, 'reset', '{}'::jsonb)->>'status',
  'conflict', 'stale version rejected');
select is(public.apply_match_command(
  (select (value#>>'{match,id}')::uuid from results where key = 'created'),
  '00000000-0000-0000-0000-000000000004', 1, 'start', '{}'::jsonb)->>'status',
  'invalid', 'cannot start a running timer');
select is(public.apply_match_command(
  (select (value#>>'{match,id}')::uuid from results where key = 'created'),
  '00000000-0000-0000-0000-000000000004', 1, 'score', '{"fencer":"A","delta":"1"}')->>'status',
  'invalid', 'score delta must be a number');
select is(public.apply_match_command(
  (select (value#>>'{match,id}')::uuid from results where key = 'created'),
  '00000000-0000-0000-0000-000000000004', 1, 'score', '{"fencer":"A","delta":-1}')->>'status',
  'invalid', 'score cannot go below zero');
insert into results
select 'score', public.apply_match_command((value#>>'{match,id}')::uuid,
  '00000000-0000-0000-0000-000000000004', 1, 'score', '{"fencer":"A","delta":1.0}')
from results where key = 'created';
select is((select value#>>'{match,scoreA}' from results where key = 'score'), '1', 'score applied');
select is((select value#>>'{match,version}' from results where key = 'score'), '2',
  'score increments version');
select is(public.apply_match_command(
  (select (value#>>'{match,id}')::uuid from results where key = 'created'),
  '00000000-0000-0000-0000-000000000005', 2, 'card', '{"fencer":"B","color":"Blue"}')->>'status',
  'invalid', 'invalid card color');
insert into results
select 'card', public.apply_match_command((value#>>'{match,id}')::uuid,
  '00000000-0000-0000-0000-000000000005', 2, 'card', '{"fencer":"B","color":"Red"}')
from results where key = 'created';
select is((select value#>>'{match,cards,0,color}' from results where key = 'card'), 'Red', 'card recorded');
select is((select value#>>'{match,scoreB}' from results where key = 'card'), '0', 'card has no score effect');
select is((select value#>>'{match,version}' from results where key = 'card'), '3', 'card increments version');
select is(public.apply_match_command(
  (select (value#>>'{match,id}')::uuid from results where key = 'created'),
  '00000000-0000-0000-0000-000000000003', 0, 'start', '{}'::jsonb)#>>'{match,version}',
  '3', 'retry returns current match, not a stale snapshot');
select is(public.apply_match_command(
  (select (value#>>'{match,id}')::uuid from results where key = 'created'),
  '00000000-0000-0000-0000-000000000005', 2, 'card', '{"fencer":"B","color":"Red"}')->>'status',
  'ok', 'card retry succeeds');
select is(jsonb_array_length(public.read_match(
  (select (value#>>'{match,id}')::uuid from results where key = 'created'))#>'{match,cards}'),
  1, 'card retry does not duplicate');

-- Move the anchor back deterministically rather than sleeping.
update match_private.matches set started_at = date_trunc('milliseconds', clock_timestamp()) - interval '5 seconds'
where id = (select (value#>>'{match,id}')::uuid from results where key = 'created');
insert into results
select 'paused', public.apply_match_command((value#>>'{match,id}')::uuid,
  '00000000-0000-0000-0000-000000000006', 3, 'pause', null)
from results where key = 'created';
select ok((select (value#>>'{match,remainingMs}')::bigint < 0 from results where key = 'paused'),
  'timer continues below zero');
select is((select value#>>'{match,running}' from results where key = 'paused'), 'false', 'pause stops');
select is((select value#>'{match,startedAt}' from results where key = 'paused'), 'null'::jsonb,
  'paused start timestamp is null');
insert into results
select 'reset', public.apply_match_command((value#>>'{match,id}')::uuid,
  '00000000-0000-0000-0000-000000000007', 4, 'reset', '{}'::jsonb)
from results where key = 'created';
select is((select value#>>'{match,remainingMs}' from results where key = 'reset'), '1000', 'reset duration');
select is((select value#>>'{match,running}' from results where key = 'reset'), 'false', 'reset pauses');
select is((select value#>>'{match,scoreA}' from results where key = 'reset'), '1', 'reset preserves score');
select is((select count(*)::integer from match_private.operations), 7, 'only committed operations audited');
select is(public.create_tournament('00000000-0000-0000-0000-000000000008',
  U&'\00A0Open\FEFF')#>>'{tournament,name}', U&'\00A0Open\FEFF', 'tournament name preserves surrounding whitespace');
select is(public.create_match('00000000-0000-0000-0000-000000000009',
  (select (value#>>'{tournament,id}')::uuid from results where key = 'tournament'),
  U&'\00A0Match\FEFF', 1)#>>'{match,name}', U&'\00A0Match\FEFF', 'match name preserves surrounding whitespace');
select ok(not has_schema_privilege('anon', 'match_private', 'USAGE'), 'anon cannot access private schema');
select ok(not has_table_privilege('authenticated', 'match_private.matches', 'INSERT,UPDATE,DELETE,SELECT'),
  'authenticated cannot directly access matches');
select ok(not has_function_privilege('anon', 'match_private.match_response(uuid,text)', 'EXECUTE'),
  'anon cannot call helper');
select ok(has_function_privilege('anon', 'public.apply_match_command(uuid,uuid,integer,text,jsonb)', 'EXECUTE'),
  'anon can execute command RPC');
grant insert on results to anon;
set local role anon;
insert into results values ('anon_read', public.read_match('ffffffff-ffff-ffff-ffff-ffffffffffff'));
reset role;
select is((select value->>'status' from results where key = 'anon_read'), 'not_found',
  'anonymous role can invoke read RPC');

select * from finish();
rollback;
