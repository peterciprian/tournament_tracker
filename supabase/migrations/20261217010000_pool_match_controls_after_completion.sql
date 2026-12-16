drop trigger completed_match_immutable on match_private.matches;
drop function match_private.reject_completed_match_update();

create or replace function public.complete_scheduled_match(
  p_scheduled_match_id uuid,
  p_operation_id uuid,
  p_expected_match_version integer,
  p_result jsonb
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_request jsonb := pg_catalog.jsonb_build_object(
    'scheduledMatchId', p_scheduled_match_id,
    'expectedMatchVersion', p_expected_match_version,
    'result', p_result
  );
  v_existing match_private.operations%rowtype;
  v_match match_private.matches%rowtype;
  v_match_id uuid;
  v_now timestamptz;
  v_score_a integer;
  v_score_b integer;
begin
  if p_operation_id is null then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_operation_id::text, 0));
  select * into v_existing from match_private.operations where operation_id = p_operation_id;
  if found then
    if v_existing.kind <> 'complete_scheduled_match' or v_existing.request <> v_request then
      return pg_catalog.jsonb_build_object('status', 'idempotency_conflict');
    end if;
    return match_private.pool_match_result_response(p_scheduled_match_id, 'ok');
  end if;
  if p_scheduled_match_id is null or p_expected_match_version is null
     or p_expected_match_version < 0
     or not match_private.valid_pool_result(p_result) then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;

  select sm.match_id into v_match_id from match_private.scheduled_pool_matches sm
    where sm.id = p_scheduled_match_id for update;
  if not found then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;
  select * into v_match from match_private.matches m
    where m.id = v_match_id for update;
  if not found then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;
  if v_match.version <> p_expected_match_version then
    return match_private.pool_match_result_response(p_scheduled_match_id, 'conflict');
  end if;
  if v_match.completed_at is not null then
    return match_private.pool_match_result_response(p_scheduled_match_id, 'conflict');
  end if;
  if v_match.score_a <> (p_result->>'scoreA')::integer
     or v_match.score_b <> (p_result->>'scoreB')::integer then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  if v_match.version = 2147483647 then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;

  v_now := pg_catalog.date_trunc('milliseconds', pg_catalog.clock_timestamp());
  v_score_a := (p_result->>'scoreA')::integer;
  v_score_b := (p_result->>'scoreB')::integer;
  insert into match_private.operations(operation_id, kind, request, tournament_id, match_id)
    select p_operation_id, 'complete_scheduled_match', v_request, sm.tournament_id, v_match_id
    from match_private.scheduled_pool_matches sm where sm.id = p_scheduled_match_id;
  update match_private.matches
    set completed_at = v_now, version = version + 1
    where id = v_match_id;
  insert into match_private.scheduled_pool_match_results(
    scheduled_match_id, version, operation_id, score_a, score_b, outcome
  ) values (
    p_scheduled_match_id, 1, p_operation_id, v_score_a, v_score_b, p_result->>'outcome'
  );
  return match_private.pool_match_result_response(p_scheduled_match_id, 'ok');
end;
$$;

create or replace function public.apply_match_command(
  p_match_id uuid, p_operation_id uuid, p_expected_version integer, p_type text, p_payload jsonb
)
returns jsonb language plpgsql security definer set search_path = '' as $$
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
