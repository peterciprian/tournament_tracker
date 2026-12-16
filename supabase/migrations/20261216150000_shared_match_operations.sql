-- Data is intentionally outside the exposed API schema.
create schema if not exists match_private;
revoke all on schema match_private from public, anon, authenticated, service_role;

-- Keep this whitespace set in sync with JavaScript String.prototype.trim().
create table match_private.tournaments (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  name text not null check (length(name) between 1 and 200 and
    pg_catalog.translate(name, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF', '') <> '')
);

create table match_private.matches (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  tournament_id uuid not null references match_private.tournaments(id),
  name text not null check (length(name) between 1 and 200 and
    pg_catalog.translate(name, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF', '') <> ''),
  duration_seconds integer not null check (duration_seconds > 0),
  remaining_ms bigint not null,
  started_at timestamptz,
  score_a integer not null default 0 check (score_a >= 0),
  score_b integer not null default 0 check (score_b >= 0),
  version integer not null default 0 check (version >= 0)
);

create table match_private.cards (
  sequence_id bigint generated always as identity primary key,
  id uuid not null unique default pg_catalog.gen_random_uuid(),
  match_id uuid not null references match_private.matches(id),
  fencer text not null check (fencer in ('A', 'B')),
  color text not null check (color in ('Yellow', 'Red', 'Black'))
);

create table match_private.operations (
  operation_id uuid primary key,
  kind text not null,
  request jsonb not null,
  tournament_id uuid references match_private.tournaments(id),
  match_id uuid references match_private.matches(id),
  committed_at timestamptz not null default pg_catalog.clock_timestamp()
);

revoke all on all tables in schema match_private from public, anon, authenticated, service_role;
revoke all on all sequences in schema match_private from public, anon, authenticated, service_role;

-- A single statement gives the match and cards one MVCC snapshot.
create function match_private.match_response(p_match_id uuid, p_status text)
returns jsonb
language sql
volatile
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'status', p_status,
    'match', pg_catalog.jsonb_build_object(
      'id', m.id, 'tournamentId', m.tournament_id,
      'tournamentName', t.name, 'name', m.name,
      'durationSeconds', m.duration_seconds, 'remainingMs', m.remaining_ms,
      'running', m.started_at is not null, 'startedAt', m.started_at,
      'scoreA', m.score_a, 'scoreB', m.score_b, 'version', m.version,
      'cards', coalesce((
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object('id', c.id, 'fencer', c.fencer, 'color', c.color)
          order by c.sequence_id
        )
        from match_private.cards c where c.match_id = m.id
      ), '[]'::jsonb)
    ),
    'serverTime', pg_catalog.clock_timestamp()
  )
  from match_private.matches m
  join match_private.tournaments t on t.id = m.tournament_id
  where m.id = p_match_id
$$;

revoke all on function match_private.match_response(uuid, text) from public, anon, authenticated, service_role;

create function public.read_match(p_match_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_response jsonb;
begin
  if p_match_id is null then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  v_response := match_private.match_response(p_match_id, 'ok');
  return coalesce(v_response, pg_catalog.jsonb_build_object('status', 'not_found'));
end;
$$;

create function public.create_tournament(p_operation_id uuid, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request jsonb := pg_catalog.jsonb_build_object('name', p_name);
  v_existing match_private.operations%rowtype;
  v_id uuid;
begin
  if p_operation_id is null then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  -- The lock serializes the operation ID across all three mutation RPCs.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_operation_id::text, 0));
  select * into v_existing from match_private.operations where operation_id = p_operation_id;
  if found then
    if v_existing.kind <> 'create_tournament' or v_existing.request <> v_request then
      return pg_catalog.jsonb_build_object('status', 'idempotency_conflict');
    end if;
    select id into v_id from match_private.tournaments where id = v_existing.tournament_id;
    return pg_catalog.jsonb_build_object('status', 'ok', 'tournament',
      pg_catalog.jsonb_build_object('id', v_id, 'name', p_name));
  end if;
  if p_name is null or length(p_name) not between 1 and 200 or
     pg_catalog.translate(p_name, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF', '') = '' then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  insert into match_private.tournaments(name) values (p_name) returning id into v_id;
  insert into match_private.operations(operation_id, kind, request, tournament_id)
    values (p_operation_id, 'create_tournament', v_request, v_id);
  return pg_catalog.jsonb_build_object('status', 'ok', 'tournament',
    pg_catalog.jsonb_build_object('id', v_id, 'name', p_name));
end;
$$;

create function public.create_match(
  p_operation_id uuid, p_tournament_id uuid, p_name text, p_duration_seconds integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request jsonb := pg_catalog.jsonb_build_object(
    'tournamentId', p_tournament_id, 'name', p_name, 'durationSeconds', p_duration_seconds);
  v_existing match_private.operations%rowtype;
  v_id uuid;
begin
  if p_operation_id is null then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_operation_id::text, 0));
  select * into v_existing from match_private.operations where operation_id = p_operation_id;
  if found then
    if v_existing.kind <> 'create_match' or v_existing.request <> v_request then
      return pg_catalog.jsonb_build_object('status', 'idempotency_conflict');
    end if;
    return match_private.match_response(v_existing.match_id, 'ok');
  end if;
  if p_tournament_id is null or p_name is null or length(p_name) not between 1 and 200 or
     pg_catalog.translate(p_name, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF', '') = ''
     or p_duration_seconds is null or p_duration_seconds <= 0 then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  if not exists (select 1 from match_private.tournaments where id = p_tournament_id) then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;
  insert into match_private.matches(tournament_id, name, duration_seconds, remaining_ms)
    values (p_tournament_id, p_name, p_duration_seconds, p_duration_seconds::bigint * 1000)
    returning id into v_id;
  insert into match_private.operations(operation_id, kind, request, tournament_id, match_id)
    values (p_operation_id, 'create_match', v_request, p_tournament_id, v_id);
  return match_private.match_response(v_id, 'ok');
end;
$$;

create function public.apply_match_command(
  p_match_id uuid, p_operation_id uuid, p_expected_version integer, p_type text, p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payload jsonb := coalesce(nullif(p_payload, 'null'::jsonb), '{}'::jsonb);
  v_request jsonb;
  v_existing match_private.operations%rowtype;
  v_match match_private.matches%rowtype;
  v_now timestamptz;
  v_delta integer;
begin
  if p_operation_id is null then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  v_request := pg_catalog.jsonb_build_object(
    'matchId', p_match_id, 'expectedVersion', p_expected_version, 'type', p_type, 'payload', v_payload);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_operation_id::text, 0));
  select * into v_existing from match_private.operations where operation_id = p_operation_id;
  if found then
    if v_existing.kind <> 'command' or v_existing.request <> v_request then
      return pg_catalog.jsonb_build_object('status', 'idempotency_conflict');
    end if;
    return match_private.match_response(v_existing.match_id, 'ok');
  end if;

  if p_match_id is null or p_expected_version is null or p_expected_version < 0
     or p_type is null or pg_catalog.jsonb_typeof(v_payload) <> 'object' then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  if p_type in ('start', 'pause', 'reset') then
    if v_payload <> '{}'::jsonb then
      return pg_catalog.jsonb_build_object('status', 'invalid');
    end if;
  elsif p_type = 'score' then
    if v_payload - 'fencer' - 'delta' <> '{}'::jsonb
       or not (coalesce(v_payload->'fencer' in ('"A"'::jsonb, '"B"'::jsonb), false))
       or not (coalesce(v_payload->'delta' in ('1'::jsonb, '-1'::jsonb), false)) then
      return pg_catalog.jsonb_build_object('status', 'invalid');
    end if;
  elsif p_type = 'card' then
    if v_payload - 'fencer' - 'color' <> '{}'::jsonb
       or not (coalesce(v_payload->'fencer' in ('"A"'::jsonb, '"B"'::jsonb), false))
       or not (coalesce(v_payload->'color' in ('"Yellow"'::jsonb, '"Red"'::jsonb, '"Black"'::jsonb), false)) then
      return pg_catalog.jsonb_build_object('status', 'invalid');
    end if;
  else
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;

  select * into v_match from match_private.matches where id = p_match_id for update;
  if not found then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;
  if v_match.version <> p_expected_version then
    return match_private.match_response(p_match_id, 'conflict');
  end if;
  if v_match.version = 2147483647 then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;

  v_now := pg_catalog.date_trunc('milliseconds', pg_catalog.clock_timestamp());
  if p_type = 'start' then
    if v_match.started_at is not null then
      return pg_catalog.jsonb_build_object('status', 'invalid');
    end if;
    v_match.started_at := v_now;
  elsif p_type = 'pause' then
    if v_match.started_at is null then
      return pg_catalog.jsonb_build_object('status', 'invalid');
    end if;
    v_match.remaining_ms := v_match.remaining_ms
      - (extract(epoch from (v_now - v_match.started_at)) * 1000)::bigint;
    v_match.started_at := null;
  elsif p_type = 'reset' then
    v_match.remaining_ms := v_match.duration_seconds::bigint * 1000;
    v_match.started_at := null;
  elsif p_type = 'score' then
    v_delta := case when v_payload->'delta' = '1'::jsonb then 1 else -1 end;
    if v_payload->>'fencer' = 'A' then
      if v_match.score_a::bigint + v_delta not between 0 and 2147483647 then
        return pg_catalog.jsonb_build_object('status', 'invalid');
      end if;
      v_match.score_a := v_match.score_a + v_delta;
    else
      if v_match.score_b::bigint + v_delta not between 0 and 2147483647 then
        return pg_catalog.jsonb_build_object('status', 'invalid');
      end if;
      v_match.score_b := v_match.score_b + v_delta;
    end if;
  else
    insert into match_private.cards(match_id, fencer, color)
      values (p_match_id, v_payload->>'fencer', v_payload->>'color');
  end if;

  update match_private.matches
    set remaining_ms = v_match.remaining_ms, started_at = v_match.started_at,
        score_a = v_match.score_a, score_b = v_match.score_b, version = version + 1
    where id = p_match_id;
  insert into match_private.operations(operation_id, kind, request, tournament_id, match_id)
    values (p_operation_id, 'command', v_request, v_match.tournament_id, p_match_id);
  return match_private.match_response(p_match_id, 'ok');
end;
$$;

revoke all on function public.read_match(uuid) from public, anon, authenticated, service_role;
revoke all on function public.create_tournament(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.create_match(uuid, uuid, text, integer) from public, anon, authenticated, service_role;
revoke all on function public.apply_match_command(uuid, uuid, integer, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.read_match(uuid) to anon, authenticated, service_role;
grant execute on function public.create_tournament(uuid, text) to anon, authenticated, service_role;
grant execute on function public.create_match(uuid, uuid, text, integer) to anon, authenticated, service_role;
grant execute on function public.apply_match_command(uuid, uuid, integer, text, jsonb) to anon, authenticated, service_role;
