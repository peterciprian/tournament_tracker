-- Workspace edits are serialized separately from match commands.
alter table match_private.tournaments
  add column workspace_version integer not null default 0 check (workspace_version >= 0);

create table match_private.categories (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  tournament_id uuid not null references match_private.tournaments(id),
  name text not null check (length(name) between 1 and 200 and
    pg_catalog.translate(name, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF', '') <> ''),
  unique (tournament_id, id)
);

create table match_private.participants (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  tournament_id uuid not null references match_private.tournaments(id),
  name text not null check (length(name) between 1 and 200 and
    pg_catalog.translate(name, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF', '') <> ''),
  club text not null check (length(club) between 1 and 200 and
    pg_catalog.translate(club, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF', '') <> ''),
  unique (tournament_id, id)
);

create table match_private.category_entries (
  tournament_id uuid not null,
  category_id uuid not null,
  participant_id uuid not null,
  primary key (category_id, participant_id),
  foreign key (tournament_id, category_id) references match_private.categories(tournament_id, id),
  foreign key (tournament_id, participant_id) references match_private.participants(tournament_id, id)
);
create index category_entries_tournament_idx on match_private.category_entries(tournament_id);

create table match_private.workspace_history (
  tournament_id uuid not null references match_private.tournaments(id),
  version integer not null check (version > 0),
  operation_id uuid not null unique references match_private.operations(operation_id),
  action text not null,
  subject_id uuid not null,
  before_state jsonb,
  after_state jsonb not null,
  committed_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (tournament_id, version)
);

revoke all on match_private.categories, match_private.participants,
  match_private.category_entries, match_private.workspace_history
  from public, anon, authenticated, service_role;

-- One statement ensures all arrays and the version share the same MVCC snapshot.
create function match_private.workspace_response(p_tournament_id uuid, p_status text)
returns jsonb language sql volatile set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'status', p_status,
    'workspace', pg_catalog.jsonb_build_object(
      'id', t.id, 'name', t.name, 'version', t.workspace_version,
      'categories', coalesce((select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object('id', c.id, 'name', c.name) order by c.id)
        from match_private.categories c where c.tournament_id = t.id), '[]'::jsonb),
      'participants', coalesce((select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object('id', p.id, 'name', p.name, 'club', p.club) order by p.id)
        from match_private.participants p where p.tournament_id = t.id), '[]'::jsonb),
      'registrations', coalesce((select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object('categoryId', e.category_id, 'participantId', e.participant_id)
        order by e.category_id, e.participant_id)
        from match_private.category_entries e where e.tournament_id = t.id), '[]'::jsonb),
      'matches', coalesce((select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object('id', m.id, 'name', m.name) order by m.id)
        from match_private.matches m where m.tournament_id = t.id), '[]'::jsonb)
    )
  ) from match_private.tournaments t where t.id = p_tournament_id
$$;
revoke all on function match_private.workspace_response(uuid, text) from public, anon, authenticated, service_role;

create function public.read_tournament_workspace(p_tournament_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_tournament_id is null then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  return coalesce(match_private.workspace_response(p_tournament_id, 'ok'),
    pg_catalog.jsonb_build_object('status', 'not_found'));
end;
$$;

create function public.read_tournament_workspace_history(p_tournament_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_result jsonb;
begin
  if p_tournament_id is null then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  select pg_catalog.jsonb_build_object('status', 'ok', 'history',
    coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'version', h.version, 'operationId', h.operation_id, 'action', h.action,
      'subjectId', h.subject_id, 'before', h.before_state, 'after', h.after_state,
      'committedAt', h.committed_at) order by h.version)
      from match_private.workspace_history h where h.tournament_id = t.id), '[]'::jsonb))
    into v_result from match_private.tournaments t where t.id = p_tournament_id;
  return coalesce(v_result, pg_catalog.jsonb_build_object('status', 'not_found'));
end;
$$;

-- Payloads are exact objects. IDs for new records are generated by the database.
create function public.apply_tournament_workspace_command(
  p_tournament_id uuid, p_operation_id uuid, p_expected_version integer, p_type text, p_payload jsonb
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_request jsonb := pg_catalog.jsonb_build_object('tournamentId', p_tournament_id,
    'expectedVersion', p_expected_version, 'type', p_type, 'payload', p_payload);
  v_existing match_private.operations%rowtype;
  v_version integer;
  v_category uuid;
  v_participant uuid;
  v_subject uuid;
  v_before jsonb;
  v_after jsonb;
  v_name text;
  v_club text;
begin
  if p_operation_id is null then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_operation_id::text, 0));
  select * into v_existing from match_private.operations where operation_id = p_operation_id;
  if found then
    if v_existing.kind <> 'workspace_command' or v_existing.request <> v_request then
      return pg_catalog.jsonb_build_object('status', 'idempotency_conflict');
    end if;
    select h.subject_id into v_subject from match_private.workspace_history h
      where h.operation_id = p_operation_id;
    return match_private.workspace_response(v_existing.tournament_id, 'ok')
      || pg_catalog.jsonb_build_object('operation', pg_catalog.jsonb_build_object(
        'id', p_operation_id, 'subjectId', v_subject));
  end if;
  if p_tournament_id is null or p_expected_version is null or p_expected_version < 0
     or p_type is null or p_payload is null or pg_catalog.jsonb_typeof(p_payload) <> 'object' then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;

  if p_type = 'create_category' then
    if p_payload - 'name' <> '{}'::jsonb or pg_catalog.jsonb_typeof(p_payload->'name') is distinct from 'string' then
      return pg_catalog.jsonb_build_object('status', 'invalid');
    end if;
  elsif p_type = 'edit_category' then
    if p_payload - 'categoryId' - 'name' <> '{}'::jsonb
       or pg_catalog.jsonb_typeof(p_payload->'categoryId') is distinct from 'string'
       or pg_catalog.jsonb_typeof(p_payload->'name') is distinct from 'string' then
      return pg_catalog.jsonb_build_object('status', 'invalid');
    end if;
  elsif p_type = 'create_participant' then
    if p_payload - 'name' - 'club' - 'categoryId' <> '{}'::jsonb
       or pg_catalog.jsonb_typeof(p_payload->'name') is distinct from 'string'
       or pg_catalog.jsonb_typeof(p_payload->'club') is distinct from 'string'
       or (p_payload ? 'categoryId' and pg_catalog.jsonb_typeof(p_payload->'categoryId') is distinct from 'string') then
      return pg_catalog.jsonb_build_object('status', 'invalid');
    end if;
  elsif p_type = 'edit_participant' then
    if p_payload - 'participantId' - 'name' - 'club' <> '{}'::jsonb
       or pg_catalog.jsonb_typeof(p_payload->'participantId') is distinct from 'string'
       or pg_catalog.jsonb_typeof(p_payload->'name') is distinct from 'string'
       or pg_catalog.jsonb_typeof(p_payload->'club') is distinct from 'string' then
      return pg_catalog.jsonb_build_object('status', 'invalid');
    end if;
  elsif p_type = 'register_participant' then
    if p_payload - 'categoryId' - 'participantId' <> '{}'::jsonb
       or pg_catalog.jsonb_typeof(p_payload->'categoryId') is distinct from 'string'
       or pg_catalog.jsonb_typeof(p_payload->'participantId') is distinct from 'string' then
      return pg_catalog.jsonb_build_object('status', 'invalid');
    end if;
  else
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;

  v_name := p_payload->>'name';
  v_club := p_payload->>'club';
  if (p_type <> 'register_participant' and
      (length(v_name) not between 1 and 200 or pg_catalog.translate(v_name,
       U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF', '') = ''))
     or (p_type in ('create_participant', 'edit_participant') and
      (length(v_club) not between 1 and 200 or pg_catalog.translate(v_club,
       U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF', '') = '')) then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  begin
    v_category := (p_payload->>'categoryId')::uuid;
    v_participant := (p_payload->>'participantId')::uuid;
  exception when invalid_text_representation then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end;
  select workspace_version into v_version from match_private.tournaments
    where id = p_tournament_id for update;
  if not found then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;
  if v_version <> p_expected_version then
    return match_private.workspace_response(p_tournament_id, 'conflict');
  end if;
  if v_version = 2147483647 then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  if v_category is not null and not exists (select 1 from match_private.categories
      where id = v_category and tournament_id = p_tournament_id) then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;
  if v_participant is not null and not exists (select 1 from match_private.participants
      where id = v_participant and tournament_id = p_tournament_id) then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;

  if p_type = 'create_category' then
    insert into match_private.categories(tournament_id, name) values (p_tournament_id, v_name) returning id into v_subject;
    v_after := pg_catalog.jsonb_build_object('id', v_subject, 'name', v_name);
  elsif p_type = 'edit_category' then
    v_subject := v_category;
    select pg_catalog.jsonb_build_object('id', id, 'name', name) into v_before
      from match_private.categories where id = v_subject;
    update match_private.categories set name = v_name where id = v_subject;
    v_after := pg_catalog.jsonb_build_object('id', v_subject, 'name', v_name);
  elsif p_type = 'create_participant' then
    insert into match_private.participants(tournament_id, name, club)
      values (p_tournament_id, v_name, v_club) returning id into v_subject;
    if v_category is not null then
      insert into match_private.category_entries values (p_tournament_id, v_category, v_subject);
    end if;
    v_after := pg_catalog.jsonb_build_object('id', v_subject, 'name', v_name, 'club', v_club, 'categoryId', v_category);
  elsif p_type = 'edit_participant' then
    v_subject := v_participant;
    select pg_catalog.jsonb_build_object('id', id, 'name', name, 'club', club) into v_before
      from match_private.participants where id = v_subject;
    update match_private.participants set name = v_name, club = v_club where id = v_subject;
    v_after := pg_catalog.jsonb_build_object('id', v_subject, 'name', v_name, 'club', v_club);
  else
    if exists (select 1 from match_private.category_entries
      where category_id = v_category and participant_id = v_participant) then
      return pg_catalog.jsonb_build_object('status', 'invalid');
    end if;
    insert into match_private.category_entries values (p_tournament_id, v_category, v_participant);
    v_subject := v_participant;
    v_after := pg_catalog.jsonb_build_object('categoryId', v_category, 'participantId', v_participant);
  end if;
  update match_private.tournaments set workspace_version = workspace_version + 1 where id = p_tournament_id;
  insert into match_private.operations(operation_id, kind, request, tournament_id)
    values (p_operation_id, 'workspace_command', v_request, p_tournament_id);
  insert into match_private.workspace_history(tournament_id, version, operation_id, action, subject_id, before_state, after_state)
    values (p_tournament_id, v_version + 1, p_operation_id, p_type, v_subject, v_before, v_after);
  return match_private.workspace_response(p_tournament_id, 'ok')
    || pg_catalog.jsonb_build_object('operation', pg_catalog.jsonb_build_object(
      'id', p_operation_id, 'subjectId', v_subject));
end;
$$;

revoke all on function public.read_tournament_workspace(uuid) from public, anon, authenticated, service_role;
revoke all on function public.read_tournament_workspace_history(uuid) from public, anon, authenticated, service_role;
revoke all on function public.apply_tournament_workspace_command(uuid, uuid, integer, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.read_tournament_workspace(uuid) to anon, authenticated, service_role;
grant execute on function public.read_tournament_workspace_history(uuid) to anon, authenticated, service_role;
grant execute on function public.apply_tournament_workspace_command(uuid, uuid, integer, text, jsonb) to anon, authenticated, service_role;
