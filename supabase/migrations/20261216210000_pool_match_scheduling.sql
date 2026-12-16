alter table match_private.matches
  add column completed_at timestamptz;

alter table match_private.matches
  add constraint matches_tournament_id_id_unique unique (tournament_id, id);

create table match_private.category_pool_schedules (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  tournament_id uuid not null,
  category_id uuid not null,
  pool_revision_version integer not null,
  schedule_version integer not null check (schedule_version > 0),
  operation_id uuid not null unique references match_private.operations(operation_id),
  rematches boolean not null,
  committed_at timestamptz not null default pg_catalog.clock_timestamp(),
  unique (category_id, schedule_version),
  unique (category_id, pool_revision_version),
  unique (id, tournament_id),
  foreign key (tournament_id, category_id)
    references match_private.categories(tournament_id, id),
  foreign key (category_id, pool_revision_version)
    references match_private.category_pool_revisions(category_id, version)
);

create table match_private.scheduled_pool_matches (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  schedule_id uuid not null,
  tournament_id uuid not null,
  category_id uuid not null,
  match_id uuid not null unique,
  ordinal integer not null check (ordinal > 0),
  pool_ordinal integer not null check (pool_ordinal > 0),
  bout_ordinal integer not null check (bout_ordinal > 0),
  meeting integer not null check (meeting in (1, 2)),
  participant_a uuid not null,
  participant_b uuid not null,
  check (participant_a <> participant_b),
  unique (schedule_id, ordinal),
  unique (schedule_id, pool_ordinal, bout_ordinal, meeting),
  foreign key (schedule_id, tournament_id)
    references match_private.category_pool_schedules(id, tournament_id),
  foreign key (tournament_id, match_id)
    references match_private.matches(tournament_id, id),
  foreign key (tournament_id, category_id)
    references match_private.categories(tournament_id, id),
  foreign key (category_id, participant_a)
    references match_private.category_entries(category_id, participant_id),
  foreign key (category_id, participant_b)
    references match_private.category_entries(category_id, participant_id)
);

create table match_private.scheduled_pool_match_results (
  scheduled_match_id uuid not null
    references match_private.scheduled_pool_matches(id),
  version integer not null check (version > 0),
  operation_id uuid not null unique references match_private.operations(operation_id),
  score_a integer not null check (score_a between 0 and 2147483647),
  score_b integer not null check (score_b between 0 and 2147483647),
  outcome text not null check (outcome in ('A', 'B', 'none')),
  correction_reason text,
  committed_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (scheduled_match_id, version),
  check (version <> 1 or correction_reason is null),
  check (correction_reason is null or pg_catalog.length(correction_reason) <= 2000)
);

create index scheduled_pool_matches_tournament_idx
  on match_private.scheduled_pool_matches(tournament_id, schedule_id, ordinal);
create index scheduled_pool_matches_match_idx
  on match_private.scheduled_pool_matches(match_id);

revoke all on match_private.category_pool_schedules,
  match_private.scheduled_pool_matches, match_private.scheduled_pool_match_results
  from public, anon, authenticated, service_role;

create function match_private.reject_immutable_row_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception using errcode = '55000',
    message = 'scheduled pool history is append-only';
end;
$$;
revoke all on function match_private.reject_immutable_row_change()
  from public, anon, authenticated, service_role;

create trigger category_pool_schedules_immutable
before update or delete on match_private.category_pool_schedules
for each row execute function match_private.reject_immutable_row_change();
create trigger scheduled_pool_matches_immutable
before update or delete on match_private.scheduled_pool_matches
for each row execute function match_private.reject_immutable_row_change();
create trigger scheduled_pool_match_results_immutable
before update or delete on match_private.scheduled_pool_match_results
for each row execute function match_private.reject_immutable_row_change();

create function match_private.reject_completed_match_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.completed_at is not null then
    raise exception using errcode = '55000', message = 'completed matches cannot be changed';
  end if;
  return new;
end;
$$;
revoke all on function match_private.reject_completed_match_update()
  from public, anon, authenticated, service_role;
create trigger completed_match_immutable
before update on match_private.matches
for each row execute function match_private.reject_completed_match_update();

create function match_private.valid_pool_result(p_result jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(
    pg_catalog.jsonb_typeof(p_result) = 'object'
    and p_result - 'scoreA' - 'scoreB' - 'outcome' = '{}'::jsonb
    and pg_catalog.jsonb_typeof(p_result->'scoreA') = 'number'
    and pg_catalog.jsonb_typeof(p_result->'scoreB') = 'number'
    and pg_catalog.jsonb_typeof(p_result->'outcome') = 'string'
    and p_result->>'outcome' in ('A', 'B', 'none')
    and (p_result->>'scoreA') ~ '^(0|[1-9][0-9]*)$'
    and (p_result->>'scoreB') ~ '^(0|[1-9][0-9]*)$'
    and pg_catalog.length(p_result->>'scoreA') <= 10
    and pg_catalog.length(p_result->>'scoreB') <= 10
    and case when (p_result->>'scoreA') ~ '^(0|[1-9][0-9]{0,9})$'
      then (p_result->>'scoreA')::bigint <= 2147483647 else false end
    and case when (p_result->>'scoreB') ~ '^(0|[1-9][0-9]{0,9})$'
      then (p_result->>'scoreB')::bigint <= 2147483647 else false end,
    false
  )
$$;
revoke all on function match_private.valid_pool_result(jsonb)
  from public, anon, authenticated, service_role;

create function match_private.pool_match_result_response(p_scheduled_match_id uuid, p_status text)
returns jsonb language sql volatile set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'status', p_status,
    'scheduledMatchId', sm.id,
    'matchId', sm.match_id,
    'matchVersion', m.version,
    'completedAt', m.completed_at,
    'result', (
      select pg_catalog.jsonb_build_object(
        'version', r.version,
        'operationId', r.operation_id,
        'scoreA', r.score_a,
        'scoreB', r.score_b,
        'outcome', r.outcome,
        'reason', r.correction_reason,
        'committedAt', r.committed_at
      )
      from match_private.scheduled_pool_match_results r
      where r.scheduled_match_id = sm.id
      order by r.version desc limit 1
    ),
    'resultHistory', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'version', r.version,
        'operationId', r.operation_id,
        'scoreA', r.score_a,
        'scoreB', r.score_b,
        'outcome', r.outcome,
        'reason', r.correction_reason,
        'committedAt', r.committed_at
      ) order by r.version)
      from match_private.scheduled_pool_match_results r
      where r.scheduled_match_id = sm.id
    ), '[]'::jsonb)
  )
  from match_private.scheduled_pool_matches sm
  join match_private.matches m on m.id = sm.match_id
  where sm.id = p_scheduled_match_id
$$;
revoke all on function match_private.pool_match_result_response(uuid, text)
  from public, anon, authenticated, service_role;

create function match_private.pool_schedule_response(p_tournament_id uuid, p_category_id uuid, p_status text)
returns jsonb language sql volatile set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'status', p_status,
    'schedule', (
      select pg_catalog.jsonb_build_object(
        'version', s.schedule_version,
        'poolRevisionVersion', s.pool_revision_version,
        'operationId', s.operation_id,
        'rematches', s.rematches,
        'committedAt', s.committed_at,
        'matches', coalesce((
          select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'id', sm.id,
            'matchId', sm.match_id,
            'ordinal', sm.ordinal,
            'pool', sm.pool_ordinal,
            'bout', sm.bout_ordinal,
            'meeting', sm.meeting,
            'participantA', sm.participant_a,
            'participantB', sm.participant_b,
            'matchVersion', m.version,
            'completedAt', m.completed_at,
            'result', (
              select pg_catalog.jsonb_build_object(
                'version', r.version, 'operationId', r.operation_id,
                'scoreA', r.score_a, 'scoreB', r.score_b,
                'outcome', r.outcome,
                'reason', r.correction_reason, 'committedAt', r.committed_at
              )
              from match_private.scheduled_pool_match_results r
              where r.scheduled_match_id = sm.id
              order by r.version desc limit 1
            ),
            'resultHistory', coalesce((
              select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                'version', r.version, 'operationId', r.operation_id,
                'scoreA', r.score_a, 'scoreB', r.score_b,
                'outcome', r.outcome,
                'reason', r.correction_reason, 'committedAt', r.committed_at
              ) order by r.version)
              from match_private.scheduled_pool_match_results r
              where r.scheduled_match_id = sm.id
            ), '[]'::jsonb)
          ) order by sm.ordinal)
          from match_private.scheduled_pool_matches sm
          join match_private.matches m on m.id = sm.match_id
          where sm.schedule_id = s.id
        ), '[]'::jsonb)
      )
      from match_private.category_pool_schedules s
      where s.tournament_id = p_tournament_id and s.category_id = p_category_id
      order by s.schedule_version desc limit 1
    ),
    'history', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'version', s.schedule_version,
        'poolRevisionVersion', s.pool_revision_version,
        'operationId', s.operation_id,
        'rematches', s.rematches,
        'committedAt', s.committed_at,
        'matchCount', (select pg_catalog.count(*) from match_private.scheduled_pool_matches sm
          where sm.schedule_id = s.id)
      ) order by s.schedule_version)
      from match_private.category_pool_schedules s
      where s.tournament_id = p_tournament_id and s.category_id = p_category_id
    ), '[]'::jsonb)
  )
  from match_private.categories c
  where c.tournament_id = p_tournament_id and c.id = p_category_id
$$;
revoke all on function match_private.pool_schedule_response(uuid, uuid, text)
  from public, anon, authenticated, service_role;

create function public.read_category_pool_schedule(p_tournament_id uuid, p_category_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_tournament_id is null or p_category_id is null then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  return coalesce(
    match_private.pool_schedule_response(p_tournament_id, p_category_id, 'ok'),
    pg_catalog.jsonb_build_object('status', 'not_found')
  );
end;
$$;

create function match_private.scheduled_pool_match_response(p_match_id uuid, p_status text)
returns jsonb language sql volatile set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'status', p_status,
    'match', match_private.match_response(sm.match_id, 'ok')->'match',
    'context', pg_catalog.jsonb_build_object(
      'categoryName', c.name,
      'nameA', pa.name,
      'nameB', pb.name,
      'poolRevisionVersion', s.pool_revision_version,
      'needsReview', s.pool_revision_version <> (
        select pg_catalog.max(r.version) from match_private.category_pool_revisions r
        where r.category_id = sm.category_id and r.tournament_id = sm.tournament_id
      ) or (select pg_catalog.count(*) from match_private.category_entries e
        where e.category_id = sm.category_id and e.tournament_id = sm.tournament_id)
        <> (select pg_catalog.count(*)
          from match_private.category_pool_revisions r
          cross join lateral pg_catalog.jsonb_array_elements(r.pools) p(pool)
          cross join lateral pg_catalog.jsonb_array_elements(p.pool) x(participant)
          where r.category_id = sm.category_id and r.version = s.pool_revision_version),
      'match', pg_catalog.jsonb_build_object(
        'id', sm.id, 'matchId', sm.match_id, 'categoryId', sm.category_id,
        'pool', sm.pool_ordinal, 'bout', sm.bout_ordinal, 'meeting', sm.meeting,
        'participantA', sm.participant_a, 'participantB', sm.participant_b,
        'matchVersion', m.version, 'completedAt', m.completed_at,
        'result', (select pg_catalog.jsonb_build_object(
          'version', r.version, 'scoreA', r.score_a, 'scoreB', r.score_b,
          'outcome', r.outcome, 'reason', r.correction_reason, 'committedAt', r.committed_at
        ) from match_private.scheduled_pool_match_results r
          where r.scheduled_match_id = sm.id order by r.version desc limit 1),
        'resultHistory', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'version', r.version, 'scoreA', r.score_a, 'scoreB', r.score_b,
          'outcome', r.outcome, 'reason', r.correction_reason, 'committedAt', r.committed_at
        ) order by r.version) from match_private.scheduled_pool_match_results r
          where r.scheduled_match_id = sm.id), '[]'::jsonb)
      )
    ),
    'scheduledMatch', pg_catalog.jsonb_build_object(
      'id', sm.id,
      'matchId', sm.match_id,
      'ordinal', sm.ordinal,
      'pool', sm.pool_ordinal,
      'bout', sm.bout_ordinal,
      'meeting', sm.meeting,
      'participantA', pg_catalog.jsonb_build_object(
        'id', pa.id, 'name', pa.name, 'club', pa.club
      ),
      'participantB', pg_catalog.jsonb_build_object(
        'id', pb.id, 'name', pb.name, 'club', pb.club
      ),
      'schedule', pg_catalog.jsonb_build_object(
        'id', s.id,
        'version', s.schedule_version,
        'poolRevisionVersion', s.pool_revision_version,
        'operationId', s.operation_id,
        'rematches', s.rematches,
        'committedAt', s.committed_at
      ),
      'category', pg_catalog.jsonb_build_object('id', c.id, 'name', c.name),
      'tournament', pg_catalog.jsonb_build_object('id', t.id, 'name', t.name),
      'result', (
        select pg_catalog.jsonb_build_object(
          'version', r.version, 'operationId', r.operation_id,
          'scoreA', r.score_a, 'scoreB', r.score_b, 'outcome', r.outcome,
          'reason', r.correction_reason, 'committedAt', r.committed_at
        )
        from match_private.scheduled_pool_match_results r
        where r.scheduled_match_id = sm.id
        order by r.version desc limit 1
      ),
      'resultHistory', coalesce((
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'version', r.version, 'operationId', r.operation_id,
          'scoreA', r.score_a, 'scoreB', r.score_b, 'outcome', r.outcome,
          'reason', r.correction_reason, 'committedAt', r.committed_at
        ) order by r.version)
        from match_private.scheduled_pool_match_results r
        where r.scheduled_match_id = sm.id
      ), '[]'::jsonb)
    )
  )
  from match_private.scheduled_pool_matches sm
  join match_private.matches m on m.id = sm.match_id
  join match_private.category_pool_schedules s on s.id = sm.schedule_id
  join match_private.categories c on c.id = sm.category_id
  join match_private.tournaments t on t.id = sm.tournament_id
  join match_private.participants pa on pa.id = sm.participant_a
  join match_private.participants pb on pb.id = sm.participant_b
  where sm.match_id = p_match_id
$$;
revoke all on function match_private.scheduled_pool_match_response(uuid, text)
  from public, anon, authenticated, service_role;

create function public.read_scheduled_pool_match(p_match_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_match_id is null then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  return coalesce(
    match_private.scheduled_pool_match_response(p_match_id, 'ok'),
    pg_catalog.jsonb_build_object('status', 'not_found')
  );
end;
$$;

create function public.schedule_category_pool_matches(
  p_tournament_id uuid,
  p_category_id uuid,
  p_operation_id uuid,
  p_expected_pool_version integer,
  p_expected_schedule_version integer,
  p_duration_seconds integer
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_request jsonb := pg_catalog.jsonb_build_object(
    'tournamentId', p_tournament_id,
    'categoryId', p_category_id,
    'expectedPoolVersion', p_expected_pool_version,
    'expectedScheduleVersion', p_expected_schedule_version,
    'durationSeconds', p_duration_seconds
  );
  v_existing match_private.operations%rowtype;
  v_schedule_id uuid;
  v_revision match_private.category_pool_revisions%rowtype;
  v_schedule_version integer;
  v_prior_pool_version integer;
  v_pool record;
  v_participants uuid[];
  v_first uuid;
  v_second uuid;
  v_match_id uuid;
  v_match_name text;
  v_pool_ordinal integer;
  v_bout_ordinal integer;
  v_meeting integer;
  v_ordinal integer := 0;
  v_meetings integer;
  v_index integer;
  v_other_index integer;
begin
  if p_operation_id is null then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_operation_id::text, 0));
  select * into v_existing from match_private.operations where operation_id = p_operation_id;
  if found then
    if v_existing.kind <> 'schedule_category_pool_matches' or v_existing.request <> v_request then
      return pg_catalog.jsonb_build_object('status', 'idempotency_conflict');
    end if;
    return match_private.pool_schedule_response(p_tournament_id, p_category_id, 'ok');
  end if;
  if p_tournament_id is null or p_category_id is null
     or p_expected_pool_version is null or p_expected_pool_version < 1
     or p_expected_schedule_version is null or p_expected_schedule_version < 0
     or p_duration_seconds is null or p_duration_seconds < 1 then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;

  perform 1 from match_private.tournaments t
    where t.id = p_tournament_id for update;
  if not found then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;
  if not exists (select 1 from match_private.categories c
    where c.tournament_id = p_tournament_id and c.id = p_category_id) then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;

  select * into v_revision from match_private.category_pool_revisions r
    where r.tournament_id = p_tournament_id and r.category_id = p_category_id
    order by r.version desc limit 1;
  if not found then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  if v_revision.version <> p_expected_pool_version then
    return match_private.pool_schedule_response(p_tournament_id, p_category_id, 'conflict');
  end if;
  if not v_revision.finalized then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  if (select pg_catalog.count(*) from match_private.category_entries e
      where e.tournament_id = p_tournament_id and e.category_id = p_category_id)
     <> (select pg_catalog.count(*) from pg_catalog.jsonb_array_elements(v_revision.pools) p(pool)
         cross join lateral pg_catalog.jsonb_array_elements_text(p.pool) x(participant_id))
     or exists (
       select 1 from pg_catalog.jsonb_array_elements(v_revision.pools) p(pool)
       cross join lateral pg_catalog.jsonb_array_elements_text(p.pool) x(participant_id)
       where not exists (select 1 from match_private.category_entries e
         where e.tournament_id = p_tournament_id and e.category_id = p_category_id
           and e.participant_id = x.participant_id::uuid)
     ) then
    return pg_catalog.jsonb_build_object('status', 'conflict');
  end if;

  select coalesce(pg_catalog.max(s.schedule_version), 0),
         coalesce(pg_catalog.max(s.pool_revision_version), 0)
    into v_schedule_version, v_prior_pool_version
    from match_private.category_pool_schedules s
    where s.tournament_id = p_tournament_id and s.category_id = p_category_id;
  if v_prior_pool_version >= v_revision.version then
    return match_private.pool_schedule_response(p_tournament_id, p_category_id, 'already_scheduled');
  end if;
  if v_schedule_version <> p_expected_schedule_version then
    return match_private.pool_schedule_response(p_tournament_id, p_category_id, 'conflict');
  end if;
  if v_schedule_version = 2147483647 then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;

  insert into match_private.operations(operation_id, kind, request, tournament_id)
    values (p_operation_id, 'schedule_category_pool_matches', v_request, p_tournament_id);
  insert into match_private.category_pool_schedules(
    tournament_id, category_id, pool_revision_version, schedule_version, operation_id, rematches
  ) values (
    p_tournament_id, p_category_id, v_revision.version, v_schedule_version + 1,
    p_operation_id, v_revision.rematches
  ) returning id into v_schedule_id;

  v_meetings := case when v_revision.rematches then 2 else 1 end;
  for v_pool in
    select e.value as pool, e.ordinality::integer as pool_ordinal
    from pg_catalog.jsonb_array_elements(v_revision.pools) with ordinality as e(value, ordinality)
    order by e.ordinality
  loop
    select pg_catalog.array_agg((e.value #>> '{}')::uuid order by e.ordinality)
      into v_participants
      from pg_catalog.jsonb_array_elements(v_pool.pool) with ordinality as e(value, ordinality);
    v_pool_ordinal := v_pool.pool_ordinal;
    v_bout_ordinal := 0;
    for v_index in 1..(pg_catalog.cardinality(v_participants) - 1) loop
      for v_other_index in (v_index + 1)..pg_catalog.cardinality(v_participants) loop
        v_bout_ordinal := v_bout_ordinal + 1;
        for v_meeting in 1..v_meetings loop
          v_ordinal := v_ordinal + 1;
          if v_meeting = 1 then
            v_first := v_participants[v_index];
            v_second := v_participants[v_other_index];
          else
            v_first := v_participants[v_other_index];
            v_second := v_participants[v_index];
          end if;
          v_match_name := 'Pool ' || v_pool_ordinal::text || ' Bout ' ||
            v_bout_ordinal::text || case when v_meeting = 2 then ' Rematch' else '' end;
          insert into match_private.matches(
            tournament_id, name, duration_seconds, remaining_ms
          ) values (
            p_tournament_id, v_match_name, p_duration_seconds,
            p_duration_seconds::bigint * 1000
          ) returning id into v_match_id;
          insert into match_private.scheduled_pool_matches(
            schedule_id, tournament_id, category_id, match_id, ordinal,
            pool_ordinal, bout_ordinal, meeting, participant_a, participant_b
          ) values (
            v_schedule_id, p_tournament_id, p_category_id, v_match_id, v_ordinal,
            v_pool_ordinal, v_bout_ordinal, v_meeting, v_first, v_second
          );
        end loop;
      end loop;
    end loop;
  end loop;
  return match_private.pool_schedule_response(p_tournament_id, p_category_id, 'ok');
end;
$$;

create function public.complete_scheduled_match(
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
  v_score_a integer;
  v_score_b integer;
  v_now timestamptz;
  v_remaining_ms bigint;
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
  v_remaining_ms := v_match.remaining_ms;
  if v_match.started_at is not null then
    v_remaining_ms := v_remaining_ms -
      (extract(epoch from (v_now - v_match.started_at)) * 1000)::bigint;
  end if;
  insert into match_private.operations(operation_id, kind, request, tournament_id, match_id)
    select p_operation_id, 'complete_scheduled_match', v_request, sm.tournament_id, v_match_id
    from match_private.scheduled_pool_matches sm where sm.id = p_scheduled_match_id;
  update match_private.matches
    set completed_at = v_now, started_at = null, remaining_ms = v_remaining_ms,
        version = version + 1
    where id = v_match_id;
  v_score_a := (p_result->>'scoreA')::integer;
  v_score_b := (p_result->>'scoreB')::integer;
  insert into match_private.scheduled_pool_match_results(
    scheduled_match_id, version, operation_id, score_a, score_b, outcome
  ) values (
    p_scheduled_match_id, 1, p_operation_id, v_score_a, v_score_b, p_result->>'outcome'
  );
  return match_private.pool_match_result_response(p_scheduled_match_id, 'ok');
end;
$$;

create function public.correct_scheduled_match_result(
  p_scheduled_match_id uuid,
  p_operation_id uuid,
  p_expected_result_version integer,
  p_result jsonb,
  p_reason text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_request jsonb := pg_catalog.jsonb_build_object(
    'scheduledMatchId', p_scheduled_match_id,
    'expectedResultVersion', p_expected_result_version,
    'result', p_result,
    'reason', p_reason
  );
  v_existing match_private.operations%rowtype;
  v_match_id uuid;
  v_match_completed_at timestamptz;
  v_latest_version integer;
  v_next_version integer;
begin
  if p_operation_id is null then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_operation_id::text, 0));
  select * into v_existing from match_private.operations where operation_id = p_operation_id;
  if found then
    if v_existing.kind <> 'correct_scheduled_match_result' or v_existing.request <> v_request then
      return pg_catalog.jsonb_build_object('status', 'idempotency_conflict');
    end if;
    return match_private.pool_match_result_response(p_scheduled_match_id, 'ok');
  end if;
  if p_scheduled_match_id is null or p_expected_result_version is null
     or p_expected_result_version < 1 or not match_private.valid_pool_result(p_result)
     or pg_catalog.length(p_reason) > 2000 then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;

  select sm.match_id, m.completed_at
    into v_match_id, v_match_completed_at
    from match_private.scheduled_pool_matches sm
    join match_private.matches m on m.id = sm.match_id
    where sm.id = p_scheduled_match_id
    for update of sm;
  if not found then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;
  if v_match_completed_at is null then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  select coalesce(pg_catalog.max(r.version), 0) into v_latest_version
    from match_private.scheduled_pool_match_results r
    where r.scheduled_match_id = p_scheduled_match_id;
  if v_latest_version <> p_expected_result_version then
    return match_private.pool_match_result_response(p_scheduled_match_id, 'conflict');
  end if;
  if v_latest_version = 2147483647 then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  v_next_version := v_latest_version + 1;

  insert into match_private.operations(operation_id, kind, request, tournament_id, match_id)
    select p_operation_id, 'correct_scheduled_match_result', v_request, sm.tournament_id, v_match_id
    from match_private.scheduled_pool_matches sm where sm.id = p_scheduled_match_id;
  insert into match_private.scheduled_pool_match_results(
    scheduled_match_id, version, operation_id, score_a, score_b, outcome, correction_reason
  ) values (
    p_scheduled_match_id, v_next_version, p_operation_id,
    (p_result->>'scoreA')::integer, (p_result->>'scoreB')::integer,
    p_result->>'outcome', p_reason
  );
  return match_private.pool_match_result_response(p_scheduled_match_id, 'ok');
end;
$$;

-- Surface completed-match rejection as a stable RPC status rather than a trigger exception.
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
  if v_match.completed_at is not null or v_match.version = 2147483647 then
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

revoke all on function public.read_category_pool_schedule(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.read_scheduled_pool_match(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.schedule_category_pool_matches(uuid, uuid, uuid, integer, integer, integer)
  from public, anon, authenticated, service_role;
revoke all on function public.complete_scheduled_match(uuid, uuid, integer, jsonb)
  from public, anon, authenticated, service_role;
revoke all on function public.correct_scheduled_match_result(uuid, uuid, integer, jsonb, text)
  from public, anon, authenticated, service_role;
grant execute on function public.read_category_pool_schedule(uuid, uuid)
  to anon, authenticated, service_role;
grant execute on function public.read_scheduled_pool_match(uuid)
  to anon, authenticated, service_role;
grant execute on function public.schedule_category_pool_matches(uuid, uuid, uuid, integer, integer, integer)
  to anon, authenticated, service_role;
grant execute on function public.complete_scheduled_match(uuid, uuid, integer, jsonb)
  to anon, authenticated, service_role;
grant execute on function public.correct_scheduled_match_result(uuid, uuid, integer, jsonb, text)
  to anon, authenticated, service_role;
