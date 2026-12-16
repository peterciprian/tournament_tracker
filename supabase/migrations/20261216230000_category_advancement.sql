create table match_private.category_qualifier_revisions (
  tournament_id uuid not null,
  category_id uuid not null,
  version integer not null check (version > 0),
  operation_id uuid not null unique references match_private.operations(operation_id),
  pool_revision_version integer not null,
  schedule_version integer not null,
  result_fingerprint text not null,
  result_versions jsonb not null check (pg_catalog.jsonb_typeof(result_versions) = 'array'),
  selections jsonb not null check (pg_catalog.jsonb_typeof(selections) = 'array'),
  committed_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (category_id, version),
  foreign key (tournament_id, category_id)
    references match_private.categories(tournament_id, id),
  foreign key (category_id, pool_revision_version)
    references match_private.category_pool_revisions(category_id, version)
);

create table match_private.category_bracket_draft_revisions (
  tournament_id uuid not null,
  category_id uuid not null,
  version integer not null check (version > 0),
  operation_id uuid not null unique references match_private.operations(operation_id),
  selection_version integer not null,
  slots jsonb not null check (pg_catalog.jsonb_typeof(slots) = 'array'),
  third_place boolean not null,
  complete boolean not null,
  committed_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (category_id, version),
  foreign key (tournament_id, category_id)
    references match_private.categories(tournament_id, id),
  foreign key (category_id, selection_version)
    references match_private.category_qualifier_revisions(category_id, version)
);

revoke all on match_private.category_qualifier_revisions,
  match_private.category_bracket_draft_revisions
  from public, anon, authenticated, service_role;

create function match_private.category_pool_result_versions(p_schedule_id uuid)
returns jsonb language sql volatile set search_path = '' as $$
  select coalesce(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'scheduledMatchId', sm.id,
      'version', (select pg_catalog.max(r.version)
        from match_private.scheduled_pool_match_results r
        where r.scheduled_match_id = sm.id)
    ) order by sm.ordinal
  ), '[]'::jsonb)
  from match_private.scheduled_pool_matches sm
  where sm.schedule_id = p_schedule_id
$$;
revoke all on function match_private.category_pool_result_versions(uuid)
  from public, anon, authenticated, service_role;

create function match_private.category_pool_result_fingerprint(p_schedule_id uuid)
returns text language sql volatile set search_path = '' as $$
  select pg_catalog.md5(coalesce(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_array(
      sm.id,
      r.version,
      r.operation_id,
      r.score_a,
      r.score_b,
      r.outcome
    ) order by sm.ordinal
  ), '[]'::jsonb)::text)
  from match_private.scheduled_pool_matches sm
  left join lateral (
    select result.version, result.operation_id, result.score_a, result.score_b, result.outcome
    from match_private.scheduled_pool_match_results result
    where result.scheduled_match_id = sm.id
    order by result.version desc
    limit 1
  ) r on true
  where sm.schedule_id = p_schedule_id
$$;
revoke all on function match_private.category_pool_result_fingerprint(uuid)
  from public, anon, authenticated, service_role;

create function match_private.category_pool_schedule_is_valid(
  p_tournament_id uuid, p_category_id uuid
)
returns boolean language plpgsql volatile set search_path = '' as $$
declare
  v_pool match_private.category_pool_revisions%rowtype;
  v_schedule match_private.category_pool_schedules%rowtype;
  v_entry_count bigint;
  v_pool_entry_count bigint;
  v_distinct_pool_entry_count bigint;
  v_expected_match_count bigint;
  v_actual_match_count bigint;
begin
  select * into v_pool
    from match_private.category_pool_revisions r
    where r.tournament_id = p_tournament_id and r.category_id = p_category_id
    order by r.version desc limit 1;
  if not found or not v_pool.finalized then
    return false;
  end if;

  select * into v_schedule
    from match_private.category_pool_schedules s
    where s.tournament_id = p_tournament_id and s.category_id = p_category_id
    order by s.schedule_version desc limit 1;
  if not found or v_schedule.pool_revision_version <> v_pool.version then
    return false;
  end if;

  select pg_catalog.count(*) into v_entry_count
    from match_private.category_entries e
    where e.tournament_id = p_tournament_id and e.category_id = p_category_id;
  select pg_catalog.count(*), pg_catalog.count(distinct x.participant_id)
    into v_pool_entry_count, v_distinct_pool_entry_count
    from pg_catalog.jsonb_array_elements(v_pool.pools) p(pool)
    cross join lateral pg_catalog.jsonb_array_elements_text(p.pool) x(participant_id);
  if v_entry_count < 2 or v_pool_entry_count <> v_entry_count
     or v_distinct_pool_entry_count <> v_entry_count
     or exists (
       select 1
       from pg_catalog.jsonb_array_elements(v_pool.pools) p(pool)
       where pg_catalog.jsonb_array_length(p.pool) < 2
     )
     or exists (
       select 1
       from pg_catalog.jsonb_array_elements(v_pool.pools) p(pool)
       cross join lateral pg_catalog.jsonb_array_elements_text(p.pool) x(participant_id)
       where not exists (
         select 1 from match_private.category_entries e
         where e.tournament_id = p_tournament_id and e.category_id = p_category_id
           and e.participant_id = x.participant_id::uuid
       )
     ) then
    return false;
  end if;

  with expected_pairs as (
    select p.ordinality::integer as pool_ordinal,
      least(a.value::uuid, b.value::uuid) as participant_low,
      greatest(a.value::uuid, b.value::uuid) as participant_high
    from pg_catalog.jsonb_array_elements(v_pool.pools)
      with ordinality as p(pool, ordinality)
    cross join lateral pg_catalog.jsonb_array_elements_text(p.pool)
      with ordinality as a(value, ordinality)
    cross join lateral pg_catalog.jsonb_array_elements_text(p.pool)
      with ordinality as b(value, ordinality)
    where a.ordinality < b.ordinality
  )
  select coalesce(sum(case when v_pool.rematches then 2 else 1 end), 0)
    into v_expected_match_count from expected_pairs;

  select pg_catalog.count(*) into v_actual_match_count
    from match_private.scheduled_pool_matches sm
    where sm.schedule_id = v_schedule.id;
  if v_actual_match_count <> v_expected_match_count then
    return false;
  end if;

  return not exists (
    with expected_pairs as (
      select p.ordinality::integer as pool_ordinal,
        least(a.value::uuid, b.value::uuid) as participant_low,
        greatest(a.value::uuid, b.value::uuid) as participant_high
      from pg_catalog.jsonb_array_elements(v_pool.pools)
        with ordinality as p(pool, ordinality)
      cross join lateral pg_catalog.jsonb_array_elements_text(p.pool)
        with ordinality as a(value, ordinality)
      cross join lateral pg_catalog.jsonb_array_elements_text(p.pool)
        with ordinality as b(value, ordinality)
      where a.ordinality < b.ordinality
    ),
    pair_meetings as (
      select sm.pool_ordinal,
        least(sm.participant_a, sm.participant_b) as participant_low,
        greatest(sm.participant_a, sm.participant_b) as participant_high,
        pg_catalog.count(*) as meeting_count,
        pg_catalog.count(distinct sm.meeting) as distinct_meetings,
        pg_catalog.min(sm.meeting) as first_meeting,
        pg_catalog.max(sm.meeting) as last_meeting
      from match_private.scheduled_pool_matches sm
      where sm.schedule_id = v_schedule.id
      group by sm.pool_ordinal, least(sm.participant_a, sm.participant_b),
        greatest(sm.participant_a, sm.participant_b)
    )
    select 1 from expected_pairs e
    left join pair_meetings m using (pool_ordinal, participant_low, participant_high)
    where m.meeting_count is null
      or m.meeting_count <> case when v_pool.rematches then 2 else 1 end
      or m.distinct_meetings <> case when v_pool.rematches then 2 else 1 end
      or m.first_meeting <> 1
      or m.last_meeting <> case when v_pool.rematches then 2 else 1 end
  );
end;
$$;
revoke all on function match_private.category_pool_schedule_is_valid(uuid, uuid)
  from public, anon, authenticated, service_role;

create function match_private.category_advancement_response(
  p_tournament_id uuid, p_category_id uuid, p_status text
)
returns jsonb language plpgsql volatile set search_path = '' as $$
declare
  v_pool_version integer := 0;
  v_schedule_version integer := 0;
  v_schedule_id uuid;
  v_selection match_private.category_qualifier_revisions%rowtype;
  v_draft match_private.category_bracket_draft_revisions%rowtype;
  v_selection_found boolean := false;
  v_draft_found boolean := false;
  v_pool_finalized boolean := false;
  v_schedule_valid boolean := false;
  v_results_complete boolean := false;
  v_selection_stale boolean := false;
  v_draft_stale boolean := false;
  v_live_fingerprint text;
  v_status text := p_status;
  v_selection_json jsonb;
  v_selection_history jsonb;
  v_draft_json jsonb;
  v_draft_history jsonb;
begin
  select coalesce(pg_catalog.max(r.version), 0) into v_pool_version
    from match_private.category_pool_revisions r
    where r.tournament_id = p_tournament_id and r.category_id = p_category_id;
  select coalesce(pg_catalog.max(s.schedule_version), 0) into v_schedule_version
    from match_private.category_pool_schedules s
    where s.tournament_id = p_tournament_id and s.category_id = p_category_id;
  select s.id into v_schedule_id
    from match_private.category_pool_schedules s
    where s.tournament_id = p_tournament_id and s.category_id = p_category_id
    order by s.schedule_version desc limit 1;
  select r.finalized into v_pool_finalized
    from match_private.category_pool_revisions r
    where r.tournament_id = p_tournament_id and r.category_id = p_category_id
    order by r.version desc limit 1;
  v_pool_finalized := coalesce(v_pool_finalized, false);
  v_schedule_valid := match_private.category_pool_schedule_is_valid(
    p_tournament_id, p_category_id);

  if v_schedule_id is not null then
    v_live_fingerprint := match_private.category_pool_result_fingerprint(v_schedule_id);
    select not exists (
      select 1
      from match_private.scheduled_pool_matches sm
      join match_private.matches m on m.id = sm.match_id
      left join lateral (
        select r.version
        from match_private.scheduled_pool_match_results r
        where r.scheduled_match_id = sm.id
        order by r.version desc limit 1
      ) result on true
      where sm.schedule_id = v_schedule_id
        and (m.completed_at is null or result.version is null)
    ) and exists (
      select 1 from match_private.scheduled_pool_matches sm
      where sm.schedule_id = v_schedule_id
    ) into v_results_complete;
  end if;

  select * into v_selection
    from match_private.category_qualifier_revisions q
    where q.tournament_id = p_tournament_id and q.category_id = p_category_id
    order by q.version desc limit 1;
  v_selection_found := found;
  select * into v_draft
    from match_private.category_bracket_draft_revisions d
    where d.tournament_id = p_tournament_id and d.category_id = p_category_id
    order by d.version desc limit 1;
  v_draft_found := found;

  if v_selection_found then
    v_selection_stale := v_selection.pool_revision_version <> v_pool_version
      or v_selection.schedule_version <> v_schedule_version
      or not v_schedule_valid
      or not v_results_complete
      or v_selection.result_fingerprint is distinct from v_live_fingerprint;
  end if;
  if v_draft_found then
    v_draft_stale := not v_selection_found
      or v_draft.selection_version <> v_selection.version
      or v_selection_stale;
  end if;

  if p_status = 'read' then
    v_status := case when v_selection_stale or v_draft_stale
      then 'needs_review' else 'ok' end;
  end if;

  if v_selection_found then
    v_selection_json := pg_catalog.jsonb_build_object(
      'version', v_selection.version,
      'operationId', v_selection.operation_id,
      'poolVersion', v_selection.pool_revision_version,
      'scheduleVersion', v_selection.schedule_version,
      'resultFingerprint', v_selection.result_fingerprint,
      'resultVersions', v_selection.result_versions,
      'selections', v_selection.selections,
      'committedAt', v_selection.committed_at,
      'stale', v_selection_stale
    );
  end if;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'version', q.version,
    'operationId', q.operation_id,
    'poolVersion', q.pool_revision_version,
    'scheduleVersion', q.schedule_version,
    'resultFingerprint', q.result_fingerprint,
    'resultVersions', q.result_versions,
    'selections', q.selections,
    'committedAt', q.committed_at
  ) order by q.version), '[]'::jsonb)
    into v_selection_history
    from match_private.category_qualifier_revisions q
    where q.tournament_id = p_tournament_id and q.category_id = p_category_id;

  if v_draft_found then
    v_draft_json := pg_catalog.jsonb_build_object(
      'version', v_draft.version,
      'operationId', v_draft.operation_id,
      'selectionVersion', v_draft.selection_version,
      'slots', v_draft.slots,
      'thirdPlace', v_draft.third_place,
      'complete', v_draft.complete,
      'committedAt', v_draft.committed_at,
      'stale', v_draft_stale
    );
  end if;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'version', d.version,
    'operationId', d.operation_id,
    'selectionVersion', d.selection_version,
    'slots', d.slots,
    'thirdPlace', d.third_place,
    'complete', d.complete,
    'committedAt', d.committed_at
  ) order by d.version), '[]'::jsonb)
    into v_draft_history
    from match_private.category_bracket_draft_revisions d
    where d.tournament_id = p_tournament_id and d.category_id = p_category_id;

  return pg_catalog.jsonb_build_object(
    'status', v_status,
    'selection', v_selection_json,
    'selectionHistory', v_selection_history,
    'bracketDraft', v_draft_json,
    'bracketDraftHistory', v_draft_history,
    'live', pg_catalog.jsonb_build_object(
      'poolVersion', v_pool_version,
      'scheduleVersion', v_schedule_version,
      'poolFinalized', v_pool_finalized,
      'scheduleValid', v_schedule_valid,
      'resultsComplete', coalesce(v_results_complete, false),
      'selectionStale', v_selection_stale,
      'draftStale', v_draft_stale,
      'needsReview', v_selection_stale or v_draft_stale,
      'resultFingerprint', v_live_fingerprint
    )
  );
end;
$$;
revoke all on function match_private.category_advancement_response(uuid, uuid, text)
  from public, anon, authenticated, service_role;

create function public.read_category_advancement(p_tournament_id uuid, p_category_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_schedule_id uuid;
begin
  if p_tournament_id is null or p_category_id is null then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  -- Match result writers lock these scheduled rows; this gives the snapshot one stable source set.
  perform 1 from match_private.tournaments t
    where t.id = p_tournament_id for share;
  if not found then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;
  if not exists (
    select 1 from match_private.categories c
    where c.tournament_id = p_tournament_id and c.id = p_category_id
  ) then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;
  select s.id into v_schedule_id
    from match_private.category_pool_schedules s
    where s.tournament_id = p_tournament_id and s.category_id = p_category_id
    order by s.schedule_version desc limit 1;
  perform sm.id from match_private.scheduled_pool_matches sm
    where sm.schedule_id = v_schedule_id
    order by sm.id for share of sm;
  return match_private.category_advancement_response(p_tournament_id, p_category_id, 'read');
end;
$$;

create function public.save_category_qualifiers(
  p_tournament_id uuid,
  p_category_id uuid,
  p_operation_id uuid,
  p_expected_version integer,
  p_expected_pool_version integer,
  p_expected_schedule_version integer,
  p_expected_result_fingerprint text,
  p_selections jsonb
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_request jsonb := pg_catalog.jsonb_build_object(
    'tournamentId', p_tournament_id,
    'categoryId', p_category_id,
    'expectedVersion', p_expected_version,
    'expectedPoolVersion', p_expected_pool_version,
    'expectedScheduleVersion', p_expected_schedule_version,
    'expectedResultFingerprint', p_expected_result_fingerprint,
    'selections', p_selections
  );
  v_existing match_private.operations%rowtype;
  v_pool match_private.category_pool_revisions%rowtype;
  v_schedule match_private.category_pool_schedules%rowtype;
  v_selection_version integer;
  v_selection jsonb := '[]'::jsonb;
  v_result_versions jsonb;
  v_result_fingerprint text;
  v_item jsonb;
  v_participant_id uuid;
  v_pool_index integer;
  v_selected_ids uuid[] := array[]::uuid[];
  v_entry_count integer;
begin
  if p_operation_id is null then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_operation_id::text, 0));
  select * into v_existing from match_private.operations
    where operation_id = p_operation_id;
  if found then
    if v_existing.kind <> 'save_category_qualifiers' or v_existing.request <> v_request then
      return pg_catalog.jsonb_build_object('status', 'idempotency_conflict');
    end if;
    return match_private.category_advancement_response(
      p_tournament_id, p_category_id, 'ok');
  end if;

  if p_tournament_id is null or p_category_id is null
     or p_expected_version is null or p_expected_version < 0
     or p_expected_pool_version is null or p_expected_pool_version < 1
     or p_expected_schedule_version is null or p_expected_schedule_version < 1
     or p_expected_result_fingerprint is null
     or p_expected_result_fingerprint !~ '^[0-9a-f]{32}$'
     or p_selections is null
     or pg_catalog.jsonb_typeof(p_selections) is distinct from 'array' then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  if pg_catalog.jsonb_array_length(p_selections) > 500
     or pg_catalog.octet_length(p_selections::text) > 262144 then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  for v_item in select e.value from pg_catalog.jsonb_array_elements(p_selections) e(value)
  loop
    if pg_catalog.jsonb_typeof(v_item) is distinct from 'object'
       or v_item - 'participantId' - 'poolIndex' <> '{}'::jsonb
       or pg_catalog.jsonb_typeof(v_item->'participantId') is distinct from 'string'
       or pg_catalog.jsonb_typeof(v_item->'poolIndex') is distinct from 'number'
       or (v_item->>'poolIndex') !~ '^(0|[1-9][0-9]{0,8})$' then
      return pg_catalog.jsonb_build_object('status', 'invalid');
    end if;
    begin
      v_participant_id := (v_item->>'participantId')::uuid;
      v_pool_index := (v_item->>'poolIndex')::integer;
    exception when invalid_text_representation or numeric_value_out_of_range then
      return pg_catalog.jsonb_build_object('status', 'invalid');
    end;
    if v_participant_id = any(v_selected_ids) then
      return pg_catalog.jsonb_build_object('status', 'invalid');
    end if;
    v_selected_ids := pg_catalog.array_append(v_selected_ids, v_participant_id);
    v_selection := v_selection || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('participantId', v_participant_id, 'poolIndex', v_pool_index));
  end loop;

  -- The tournament lock is shared with pool, schedule, and registration writers.
  perform 1 from match_private.tournaments t
    where t.id = p_tournament_id for update;
  if not found then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;
  if not exists (select 1 from match_private.categories c
      where c.tournament_id = p_tournament_id and c.id = p_category_id) then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;

  select coalesce(pg_catalog.max(q.version), 0) into v_selection_version
    from match_private.category_qualifier_revisions q
    where q.tournament_id = p_tournament_id and q.category_id = p_category_id;
  if v_selection_version <> p_expected_version then
    return match_private.category_advancement_response(
      p_tournament_id, p_category_id, 'conflict');
  end if;
  if v_selection_version = 2147483647 then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;

  select * into v_pool from match_private.category_pool_revisions r
    where r.tournament_id = p_tournament_id and r.category_id = p_category_id
    order by r.version desc limit 1;
  if not found or not v_pool.finalized then
    return match_private.category_advancement_response(
      p_tournament_id, p_category_id, 'needs_review');
  end if;
  select * into v_schedule from match_private.category_pool_schedules s
    where s.tournament_id = p_tournament_id and s.category_id = p_category_id
    order by s.schedule_version desc limit 1;
  if not found then
    return match_private.category_advancement_response(
      p_tournament_id, p_category_id, 'needs_review');
  end if;
  if v_pool.version <> p_expected_pool_version
     or v_schedule.schedule_version <> p_expected_schedule_version then
    return match_private.category_advancement_response(
      p_tournament_id, p_category_id, 'conflict');
  end if;
  if v_schedule.pool_revision_version <> v_pool.version then
    return match_private.category_advancement_response(
      p_tournament_id, p_category_id, 'needs_review');
  end if;

  select pg_catalog.count(*) into v_entry_count
    from match_private.category_entries e
    where e.tournament_id = p_tournament_id and e.category_id = p_category_id;
  if v_entry_count > 500 then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;

  -- Result RPCs lock scheduled rows before match rows; lock the same rows in stable order.
  perform sm.id from match_private.scheduled_pool_matches sm
    where sm.schedule_id = v_schedule.id
    order by sm.id for update of sm;
  if not match_private.category_pool_schedule_is_valid(p_tournament_id, p_category_id) then
    return match_private.category_advancement_response(
      p_tournament_id, p_category_id, 'needs_review');
  end if;

  for v_item in select e.value from pg_catalog.jsonb_array_elements(v_selection) e(value)
  loop
    v_participant_id := (v_item->>'participantId')::uuid;
    v_pool_index := (v_item->>'poolIndex')::integer;
    if v_pool_index < 0
       or v_pool_index >= pg_catalog.jsonb_array_length(v_pool.pools)
       or not exists (
         select 1
         from pg_catalog.jsonb_array_elements(v_pool.pools->v_pool_index) entrant(value)
         where (entrant.value #>> '{}')::uuid = v_participant_id
       ) then
      return pg_catalog.jsonb_build_object('status', 'invalid');
    end if;
  end loop;

  if exists (
    select 1
    from match_private.scheduled_pool_matches sm
    join match_private.matches m on m.id = sm.match_id
    left join lateral (
      select r.version
      from match_private.scheduled_pool_match_results r
      where r.scheduled_match_id = sm.id
      order by r.version desc limit 1
    ) result on true
    where sm.schedule_id = v_schedule.id
      and (m.completed_at is null or result.version is null)
  ) or not exists (
    select 1 from match_private.scheduled_pool_matches sm
    where sm.schedule_id = v_schedule.id
  ) then
    return match_private.category_advancement_response(
      p_tournament_id, p_category_id, 'needs_review');
  end if;

  v_result_versions := match_private.category_pool_result_versions(v_schedule.id);
  v_result_fingerprint := match_private.category_pool_result_fingerprint(v_schedule.id);
  if v_result_fingerprint <> p_expected_result_fingerprint then
    return match_private.category_advancement_response(
      p_tournament_id, p_category_id, 'conflict');
  end if;
  insert into match_private.operations(operation_id, kind, request, tournament_id)
    values (p_operation_id, 'save_category_qualifiers', v_request, p_tournament_id);
  insert into match_private.category_qualifier_revisions(
    tournament_id, category_id, version, operation_id, pool_revision_version,
    schedule_version, result_fingerprint, result_versions, selections
  ) values (
    p_tournament_id, p_category_id, v_selection_version + 1, p_operation_id,
    v_pool.version, v_schedule.schedule_version, v_result_fingerprint,
    v_result_versions, v_selection
  );
  return pg_catalog.jsonb_set(
    public.read_category_advancement(p_tournament_id, p_category_id),
    '{status}', '"ok"'::jsonb);
end;
$$;

create function public.save_category_bracket_draft(
  p_tournament_id uuid,
  p_category_id uuid,
  p_operation_id uuid,
  p_expected_version integer,
  p_expected_selection_version integer,
  p_slots jsonb,
  p_third_place boolean
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_request jsonb := pg_catalog.jsonb_build_object(
    'tournamentId', p_tournament_id,
    'categoryId', p_category_id,
    'expectedVersion', p_expected_version,
    'expectedSelectionVersion', p_expected_selection_version,
    'slots', p_slots,
    'thirdPlace', p_third_place
  );
  v_existing match_private.operations%rowtype;
  v_selection match_private.category_qualifier_revisions%rowtype;
  v_draft_version integer;
  v_schedule_id uuid;
  v_item jsonb;
  v_participant_id uuid;
  v_slot_ids uuid[] := array[]::uuid[];
  v_selected_ids uuid[] := array[]::uuid[];
  v_slot_count integer;
  v_selected_count integer;
  v_resolved_count integer := 0;
  v_complete boolean;
begin
  if p_operation_id is null then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_operation_id::text, 0));
  select * into v_existing from match_private.operations
    where operation_id = p_operation_id;
  if found then
    if v_existing.kind <> 'save_category_bracket_draft' or v_existing.request <> v_request then
      return pg_catalog.jsonb_build_object('status', 'idempotency_conflict');
    end if;
    return pg_catalog.jsonb_set(
      public.read_category_advancement(p_tournament_id, p_category_id),
      '{status}', '"ok"'::jsonb);
  end if;
  if p_tournament_id is null or p_category_id is null
     or p_expected_version is null or p_expected_version < 0
     or p_expected_selection_version is null or p_expected_selection_version < 1
     or p_slots is null or pg_catalog.jsonb_typeof(p_slots) is distinct from 'array'
     or p_third_place is null then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  if pg_catalog.jsonb_array_length(p_slots) > 512
     or pg_catalog.octet_length(p_slots::text) > 262144 then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;

  v_slot_count := pg_catalog.jsonb_array_length(p_slots);
  for v_item in select e.value from pg_catalog.jsonb_array_elements(p_slots) e(value)
  loop
    if pg_catalog.jsonb_typeof(v_item) is distinct from 'object'
       or v_item - 'participantId' - 'bye' <> '{}'::jsonb
       or not (v_item ? 'participantId')
       or pg_catalog.jsonb_typeof(v_item->'bye') is distinct from 'boolean'
       or (v_item->'participantId' <> 'null'::jsonb
           and pg_catalog.jsonb_typeof(v_item->'participantId') is distinct from 'string')
       or (v_item->'participantId' <> 'null'::jsonb and (v_item->>'bye') = 'true') then
      return pg_catalog.jsonb_build_object('status', 'invalid');
    end if;
    if v_item->'participantId' <> 'null'::jsonb then
      begin
        v_participant_id := (v_item->>'participantId')::uuid;
      exception when invalid_text_representation then
        return pg_catalog.jsonb_build_object('status', 'invalid');
      end;
      if v_participant_id = any(v_slot_ids) then
        return pg_catalog.jsonb_build_object('status', 'invalid');
      end if;
      v_slot_ids := pg_catalog.array_append(v_slot_ids, v_participant_id);
      v_resolved_count := v_resolved_count + 1;
    elsif (v_item->>'bye') = 'true' then
      v_resolved_count := v_resolved_count + 1;
    end if;
  end loop;

  perform 1 from match_private.tournaments t
    where t.id = p_tournament_id for update;
  if not found then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;
  if not exists (select 1 from match_private.categories c
      where c.tournament_id = p_tournament_id and c.id = p_category_id) then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;
  -- Keep the selected result snapshot stable through the draft commit.
  select s.id into v_schedule_id
    from match_private.category_pool_schedules s
    where s.tournament_id = p_tournament_id and s.category_id = p_category_id
    order by s.schedule_version desc limit 1;
  perform sm.id from match_private.scheduled_pool_matches sm
    where sm.schedule_id = v_schedule_id
    order by sm.id for update of sm;
  select coalesce(pg_catalog.max(d.version), 0) into v_draft_version
    from match_private.category_bracket_draft_revisions d
    where d.tournament_id = p_tournament_id and d.category_id = p_category_id;
  if v_draft_version <> p_expected_version then
    return match_private.category_advancement_response(
      p_tournament_id, p_category_id, 'conflict');
  end if;
  if v_draft_version = 2147483647 then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;

  select * into v_selection
    from match_private.category_qualifier_revisions q
    where q.tournament_id = p_tournament_id
      and q.category_id = p_category_id
      and q.version = p_expected_selection_version;
  if not found then
    return match_private.category_advancement_response(
      p_tournament_id, p_category_id, 'conflict');
  end if;
  if p_expected_selection_version <> (
    select pg_catalog.max(q.version)
    from match_private.category_qualifier_revisions q
    where q.tournament_id = p_tournament_id and q.category_id = p_category_id
  ) then
    return match_private.category_advancement_response(
      p_tournament_id, p_category_id, 'conflict');
  end if;
  if v_selection.pool_revision_version <> (
       select pg_catalog.max(r.version) from match_private.category_pool_revisions r
       where r.tournament_id = p_tournament_id and r.category_id = p_category_id
     )
     or v_selection.schedule_version <> (
       select pg_catalog.max(s.schedule_version) from match_private.category_pool_schedules s
       where s.tournament_id = p_tournament_id and s.category_id = p_category_id
     )
     or v_selection.result_fingerprint is distinct from
       match_private.category_pool_result_fingerprint(v_schedule_id)
     or not match_private.category_pool_schedule_is_valid(p_tournament_id, p_category_id) then
    return match_private.category_advancement_response(
      p_tournament_id, p_category_id, 'needs_review');
  end if;

  select pg_catalog.count(*) into v_selected_count
    from pg_catalog.jsonb_array_elements(v_selection.selections) e(value);
  select coalesce(pg_catalog.array_agg((e.value->>'participantId')::uuid), array[]::uuid[])
    into v_selected_ids
    from pg_catalog.jsonb_array_elements(v_selection.selections) e(value);
  if pg_catalog.cardinality(v_slot_ids) <> v_selected_count
     or exists (
       select 1 from pg_catalog.unnest(v_slot_ids) slot(participant_id)
       where not (slot.participant_id = any(v_selected_ids))
     )
     or exists (
       select 1 from pg_catalog.unnest(v_selected_ids) entrant(participant_id)
       where not (entrant.participant_id = any(v_slot_ids))
     ) then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;

  v_complete := v_slot_count > 0 and v_resolved_count = v_slot_count;
  insert into match_private.operations(operation_id, kind, request, tournament_id)
    values (p_operation_id, 'save_category_bracket_draft', v_request, p_tournament_id);
  insert into match_private.category_bracket_draft_revisions(
    tournament_id, category_id, version, operation_id, selection_version,
    slots, third_place, complete
  ) values (
    p_tournament_id, p_category_id, v_draft_version + 1, p_operation_id,
    p_expected_selection_version, p_slots, p_third_place, v_complete
  );
  return match_private.category_advancement_response(
    p_tournament_id, p_category_id, 'ok');
end;
$$;

create function match_private.reject_advancement_revision_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception using errcode = '55000',
    message = 'category advancement history is append-only';
end;
$$;
revoke all on function match_private.reject_advancement_revision_change()
  from public, anon, authenticated, service_role;
create trigger category_qualifier_revisions_immutable
before update or delete on match_private.category_qualifier_revisions
for each row execute function match_private.reject_advancement_revision_change();
create trigger category_bracket_draft_revisions_immutable
before update or delete on match_private.category_bracket_draft_revisions
for each row execute function match_private.reject_advancement_revision_change();

revoke all on function public.read_category_advancement(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.save_category_qualifiers(uuid, uuid, uuid, integer, integer, integer, text, jsonb)
  from public, anon, authenticated, service_role;
revoke all on function public.save_category_bracket_draft(uuid, uuid, uuid, integer, integer, jsonb, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.read_category_advancement(uuid, uuid)
  to anon, authenticated, service_role;
grant execute on function public.save_category_qualifiers(uuid, uuid, uuid, integer, integer, integer, text, jsonb)
  to anon, authenticated, service_role;
grant execute on function public.save_category_bracket_draft(uuid, uuid, uuid, integer, integer, jsonb, boolean)
  to anon, authenticated, service_role;
