-- =====================================================================================================
-- ALL I CAN · Quiz-Herkunft aus freigegebenen Bildanleitungen (Phase D, D4) · Wiederholbar.
--   · live_quizzes bekommt source_guide_id / source_guide_revision (beide leer = freies Quiz).
--   · Gesetzt wird die Herkunft nur beim Anlegen (live_quiz_create_from_guide) und nur auf eine freigegebene Fassung
--     einer Bildanleitung derselben Firma. Die Moderation kann sie lösen, solange das Quiz nicht abgeschlossen ist.
--   · Das Schulungsprotokoll (training_quiz_overview) nennt je Versuch Nummer, Titel und Revision.
-- VORAUSSETZUNG: Migrationen bis quiz_wirksamkeit (4d-2), bildanleitung (5c).
-- =====================================================================================================

alter table public.live_quizzes add column if not exists source_guide_id uuid references public.documents (id) on delete restrict;
alter table public.live_quizzes add column if not exists source_guide_revision integer;
alter table public.live_quizzes drop constraint if exists live_quizzes_source_check;
alter table public.live_quizzes add constraint live_quizzes_source_check
  check ((source_guide_id is null) = (source_guide_revision is null) and (source_guide_revision is null or source_guide_revision >= 1));

-- Nachträglich nie umhängen, nur lösen
create or replace function public.live_quiz_source_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if (new.source_guide_id, new.source_guide_revision) is distinct from (old.source_guide_id, old.source_guide_revision)
     and new.source_guide_id is not null
     and (old.source_guide_id is not null or coalesce(current_setting('allican.quiz_source', true), '') <> 'on') then
    raise exception 'Die Herkunft eines Quiz wird nur beim Anlegen gesetzt' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists live_quiz_source_guard on public.live_quizzes;
create trigger live_quiz_source_guard before update on public.live_quizzes for each row execute function public.live_quiz_source_guard();

create or replace function public.live_quiz_create_from_guide(p_org uuid, p_title text, p_minutes integer, p_questions jsonb, p_threshold integer, p_training uuid,
                                                              p_document uuid, p_revision integer)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_r jsonb; v_nr text;
begin
  if not public.live_can_moderate(p_org) then raise exception 'Live-Sitzungen starten ab „Bearbeiten“, nicht am Tablet' using errcode = '42501'; end if;
  select d.nr into v_nr from public.documents d join public.document_revisions r on r.document_id = d.id and r.org_id = d.org_id
   where d.id = p_document and d.org_id = p_org and d.mode = 'anleitung' and d.active and d.withdrawn_at is null
     and r.rev = p_revision and r.status = 'gueltig' and public.area_allowed(p_org, 'dokumente');
  if v_nr is null then raise exception 'Nur freigegebene Bildanleitungen dieser Firma sind als Grundlage möglich' using errcode = '23514'; end if;
  v_r := public.live_quiz_create(p_org, p_title, p_minutes, p_questions, p_threshold, p_training);
  perform set_config('allican.live_op', 'on', true);
  perform set_config('allican.quiz_source', 'on', true);
  update public.live_quizzes set source_guide_id = p_document, source_guide_revision = p_revision where session_id = (v_r->>'id')::uuid;
  perform set_config('allican.quiz_source', 'off', true);
  perform public.audit_append(p_org, null, 'live', v_r->>'id', v_r->>'nr', 'update',
    jsonb_build_object('sourceDocument', p_document, 'sourceRevision', p_revision),
    'Quiz auf Basis von Anleitung ' || v_nr || ' (Rev. ' || p_revision || ')');
  return v_r;
end $$;

-- { documentId, nr, title, revision } oder null
create or replace function public.live_quiz_source_json(p_session uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('documentId', d.id, 'nr', d.nr, 'title', d.title, 'revision', q.source_guide_revision)
    from public.live_quizzes q join public.documents d on d.id = q.source_guide_id and d.org_id = q.org_id
   where q.session_id = p_session
$$;

create or replace function public.live_quiz_source(p_session uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s public.live_sessions;
begin
  select * into s from public.live_sessions where id = p_session;
  if s.id is null or not public.live_can_moderate(s.org_id) then raise exception 'Live-Sitzung nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  return public.live_quiz_source_json(s.id);
end $$;

create or replace function public.live_quiz_unlink_source(p_session uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.live_sessions; q public.live_quizzes; v_src jsonb;
begin
  select * into s from public.live_sessions where id = p_session;
  if s.id is null or not public.live_can_moderate(s.org_id) then raise exception 'Live-Sitzung nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  select * into q from public.live_quizzes where session_id = s.id for update;
  if q.session_id is null or q.source_guide_id is null then return; end if;
  if q.phase in ('ergebnis', 'abgebrochen') then raise exception 'Ein abgeschlossenes Quiz ist unveränderlich' using errcode = '42501'; end if;
  v_src := public.live_quiz_source_json(s.id);
  perform set_config('allican.live_op', 'on', true);
  update public.live_quizzes set source_guide_id = null, source_guide_revision = null where session_id = s.id;
  perform public.audit_append(s.org_id, null, 'live', s.id::text, s.nr, 'update', jsonb_build_object('source', v_src),
    'Verknüpfung zur Anleitung ' || (v_src->>'nr') || ' (Rev. ' || (v_src->>'revision') || ') gelöst');
end $$;

-- Schulungsprotokoll: wie 4d-2, je Versuch zusätzlich 'source'
create or replace function public.training_quiz_overview(p_session uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s public.training_sessions;
begin
  select * into s from public.training_sessions where id = p_session;
  if s.id is null or not public.can_view_skills(s.org_id) or public.is_device(s.org_id) then
    raise exception 'Termin nicht gefunden oder keine Berechtigung' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'attempts', coalesce((select jsonb_agg(jsonb_build_object('sessionId', q.session_id, 'nr', ls.nr, 'attempt', q.attempt, 'phase', q.phase,
          'threshold', q.threshold_pct, 'participants', q.participants, 'result', q.result, 'resultHash', q.result_hash,
          'intact', q.result is null or q.result_hash = encode(sha256(convert_to(q.result::text, 'UTF8')), 'hex'),
          'source', public.live_quiz_source_json(q.session_id)) order by q.attempt, ls.nr)
        from public.live_quizzes q join public.live_sessions ls on ls.id = q.session_id where q.training_session_id = s.id), '[]'::jsonb),
    'confirmation', (select jsonb_build_object('quizSessionId', e.quiz_session_id, 'attended', e.attended, 'participants', e.participants, 'passed', e.passed,
          'reason', e.reason, 'by', e.confirmed_by, 'at', e.confirmed_at) from public.training_effectiveness e where e.session_id = s.id));
end $$;

do $$
declare f text;
begin
  foreach f in array array['public.live_quiz_create_from_guide(uuid, text, integer, jsonb, integer, uuid, uuid, integer)',
                           'public.live_quiz_source(uuid)', 'public.live_quiz_unlink_source(uuid)', 'public.training_quiz_overview(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- intern: nur aus den Funktionen oben
  foreach f in array array['public.live_quiz_source_json(uuid)', 'public.live_quiz_source_guard()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;
