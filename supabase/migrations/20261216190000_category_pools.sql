create table match_private.category_pool_revisions (
  tournament_id uuid not null,
  category_id uuid not null,
  version integer not null check (version > 0),
  operation_id uuid not null unique references match_private.operations(operation_id),
  rematches boolean not null,
  mode text not null check (mode in ('maximum', 'count')),
  value integer not null check (value > 0),
  pools jsonb not null check (pg_catalog.jsonb_typeof(pools) = 'array'),
  finalized boolean not null,
  committed_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (category_id, version),
  foreign key (tournament_id, category_id)
    references match_private.categories(tournament_id, id)
);

revoke all on match_private.category_pool_revisions from public, anon, authenticated, service_role;

-- A single statement returns the current revision and immutable history together.
create function match_private.category_pools_response(
  p_tournament_id uuid, p_category_id uuid, p_status text
)
returns jsonb language sql volatile set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'status', p_status,
    'revision', (
      select pg_catalog.jsonb_build_object(
        'version', r.version,
        'operationId', r.operation_id,
        'rematches', r.rematches,
        'mode', r.mode,
        'value', r.value,
        'pools', r.pools,
        'finalized', r.finalized,
        'committedAt', r.committed_at
      )
      from match_private.category_pool_revisions r
      where r.tournament_id = p_tournament_id and r.category_id = p_category_id
      order by r.version desc
      limit 1
    ),
    'history', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'version', r.version,
        'operationId', r.operation_id,
        'rematches', r.rematches,
        'mode', r.mode,
        'value', r.value,
        'pools', r.pools,
        'finalized', r.finalized,
        'committedAt', r.committed_at
      ) order by r.version)
      from match_private.category_pool_revisions r
      where r.tournament_id = p_tournament_id and r.category_id = p_category_id
    ), '[]'::jsonb)
  )
  from match_private.categories c
  where c.tournament_id = p_tournament_id and c.id = p_category_id
$$;
revoke all on function match_private.category_pools_response(uuid, uuid, text)
  from public, anon, authenticated, service_role;

create function public.read_category_pools(p_tournament_id uuid, p_category_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_response jsonb;
begin
  if p_tournament_id is null or p_category_id is null then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  v_response := match_private.category_pools_response(p_tournament_id, p_category_id, 'ok');
  return coalesce(v_response, pg_catalog.jsonb_build_object('status', 'not_found'));
end;
$$;

create function public.save_category_pools(
  p_tournament_id uuid,
  p_category_id uuid,
  p_operation_id uuid,
  p_expected_version integer,
  p_rematches boolean,
  p_mode text,
  p_value integer,
  p_pools jsonb,
  p_finalized boolean
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_request jsonb := pg_catalog.jsonb_build_object(
    'tournamentId', p_tournament_id,
    'categoryId', p_category_id,
    'expectedVersion', p_expected_version,
    'rematches', p_rematches,
    'mode', p_mode,
    'value', p_value,
    'pools', p_pools,
    'finalized', p_finalized
  );
  v_existing match_private.operations%rowtype;
  v_version integer;
  v_entrant_count integer;
  v_total integer := 0;
  v_all_ids uuid[] := array[]::uuid[];
  v_pool_json jsonb;
  v_pools_json jsonb := '[]'::jsonb;
  v_pool jsonb;
  v_item jsonb;
  v_participant_id uuid;
begin
  if p_operation_id is null then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;

  -- Use the same operation-ID advisory lock as the other public mutation RPCs.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_operation_id::text, 0));
  select * into v_existing
    from match_private.operations
    where operation_id = p_operation_id;
  if found then
    if v_existing.kind <> 'save_category_pools' or v_existing.request <> v_request then
      return pg_catalog.jsonb_build_object('status', 'idempotency_conflict');
    end if;
    return match_private.category_pools_response(p_tournament_id, p_category_id, 'ok');
  end if;

  if p_tournament_id is null or p_category_id is null
     or p_expected_version is null or p_expected_version < 0
     or p_rematches is null or p_finalized is null
     or p_mode is null or p_mode not in ('maximum', 'count')
     or p_value is null or p_value <= 0
     or p_pools is null or pg_catalog.jsonb_typeof(p_pools) is distinct from 'array' then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;

  -- Reject malformed JSON values before any casts or array expansion.
  for v_pool in select e.value from pg_catalog.jsonb_array_elements(p_pools) as e(value)
  loop
    if pg_catalog.jsonb_typeof(v_pool) is distinct from 'array' then
      return pg_catalog.jsonb_build_object('status', 'invalid');
    end if;
    if pg_catalog.jsonb_array_length(v_pool) = 0 then
      return pg_catalog.jsonb_build_object('status', 'invalid');
    end if;
    v_pool_json := '[]'::jsonb;
    for v_item in select e.value from pg_catalog.jsonb_array_elements(v_pool) as e(value)
    loop
      if pg_catalog.jsonb_typeof(v_item) is distinct from 'string' then
        return pg_catalog.jsonb_build_object('status', 'invalid');
      end if;
      begin
        v_participant_id := (v_item #>> '{}')::uuid;
      exception when invalid_text_representation then
        return pg_catalog.jsonb_build_object('status', 'invalid');
      end;
      if v_participant_id = any(v_all_ids) then
        return pg_catalog.jsonb_build_object('status', 'invalid');
      end if;
      v_all_ids := pg_catalog.array_append(v_all_ids, v_participant_id);
      v_pool_json := v_pool_json || pg_catalog.jsonb_build_array(v_participant_id::text);
      v_total := v_total + 1;
    end loop;
    v_pools_json := v_pools_json || pg_catalog.jsonb_build_array(v_pool_json);
  end loop;

  -- Locking the tournament row serializes this save with registration mutations.
  select t.workspace_version into v_version
    from match_private.tournaments t
    where t.id = p_tournament_id
    for update;
  if not found then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;
  if not exists (
    select 1 from match_private.categories c
    where c.tournament_id = p_tournament_id and c.id = p_category_id
  ) then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;

  select coalesce(pg_catalog.max(r.version), 0) into v_version
    from match_private.category_pool_revisions r
    where r.tournament_id = p_tournament_id and r.category_id = p_category_id;
  if v_version <> p_expected_version then
    return match_private.category_pools_response(p_tournament_id, p_category_id, 'conflict');
  end if;
  if v_version = 2147483647 then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;

  select pg_catalog.count(*) into v_entrant_count
    from match_private.category_entries e
    where e.tournament_id = p_tournament_id and e.category_id = p_category_id;
  if v_entrant_count < 2 or v_total <> v_entrant_count then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  if exists (
    select 1
    from pg_catalog.unnest(v_all_ids) as ids(participant_id)
    where not exists (
      select 1 from match_private.category_entries e
      where e.tournament_id = p_tournament_id
        and e.category_id = p_category_id
        and e.participant_id = ids.participant_id
    )
  ) then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  if p_mode = 'count' then
    if pg_catalog.jsonb_array_length(v_pools_json) <> p_value then
      return pg_catalog.jsonb_build_object('status', 'invalid');
    end if;
  else
    if pg_catalog.jsonb_array_length(v_pools_json)
         <> pg_catalog.ceil(v_entrant_count::numeric / p_value)::integer
       or exists (
         select 1
         from pg_catalog.jsonb_array_elements(v_pools_json) as pools(pool)
         where pg_catalog.jsonb_array_length(pools.pool) > p_value
       ) then
      return pg_catalog.jsonb_build_object('status', 'invalid');
    end if;
  end if;

  insert into match_private.operations(operation_id, kind, request, tournament_id)
    values (p_operation_id, 'save_category_pools', v_request, p_tournament_id);
  insert into match_private.category_pool_revisions(
    tournament_id, category_id, version, operation_id, rematches, mode, value, pools, finalized
  ) values (
    p_tournament_id, p_category_id, p_expected_version + 1, p_operation_id,
    p_rematches, p_mode, p_value, v_pools_json, p_finalized
  );
  return match_private.category_pools_response(p_tournament_id, p_category_id, 'ok');
end;
$$;

revoke all on function public.read_category_pools(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.save_category_pools(uuid, uuid, uuid, integer, boolean, text, integer, jsonb, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.read_category_pools(uuid, uuid) to anon, authenticated, service_role;
grant execute on function public.save_category_pools(uuid, uuid, uuid, integer, boolean, text, integer, jsonb, boolean)
  to anon, authenticated, service_role;
