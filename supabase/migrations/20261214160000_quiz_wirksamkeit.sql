-- =====================================================================================================
-- ALL I CAN · Quiz als Wirksamkeitsnachweis am Schulungstermin (Phase C, 4d-2) · Wiederholbar.
--   · Der Haken „Wirksamkeit bestätigt“ verweist auf genau einen ausgewerteten Quiz-Versuch (training_effectiveness),
--     nach dem Abschluss unveränderlich. Abgebrochene Versuche zählen nie als Nachweis.
--   · Pflichtauswahl ab 3 Anwesenden, sobald es einen ausgewerteten Versuch gibt. Bei 1–2 Personen oder ohne Quiz
--     bleibt der Abschluss wie bisher. Zielquote verfehlt: nur mit Begründung.
--   · Ein laufendes Quiz sperrt den Abschluss; nach dem Abschluss lässt sich zum Termin keines mehr starten.
--   · Abschluss nur noch über training_session_complete(_quiz), ein durchgeführter Termin bleibt durchgeführt.
--   · Protokoll: nur Gesamtwerte, keine Spitznamen, keine Einzelantworten. anon ohne Zugriff.
-- VORAUSSETZUNG: Migrationen fachdaten_cloud, live_quiz (4d-1).
-- =====================================================================================================

create table if not exists public.training_effectiveness (
  session_id      uuid primary key references public.training_sessions (id) on delete restrict,
  org_id          uuid not null references public.organizations (id) on delete restrict,
  quiz_session_id uuid not null references public.live_quizzes (session_id) on delete restrict,
  attended        integer not null check (attended >= 1),
  participants    integer not null,
  rate            numeric not null,
  threshold_pct   integer not null,
  persons_passed  integer not null,
  passed          boolean not null,
  reason          text not null default '' check (char_length(reason) <= 500),
  result_hash     text not null check (result_hash ~ '^[0-9a-f]{64}$'),
  confirmed_by    text not null,
  confirmed_at    timestamptz not null default now(),
  check (passed or char_length(btrim(reason)) >= 10)
);

create or replace function public.training_effectiveness_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op <> 'INSERT' then raise exception 'Der Wirksamkeitsnachweis ist unveränderlich' using errcode = '42501'; end if;
  if coalesce(current_setting('allican.training_op', true), '') <> 'on' then
    raise exception 'Nur über den Abschluss des Termins' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.training_effectiveness;
create trigger ab_guard before insert or update on public.training_effectiveness for each row execute function public.training_effectiveness_guard();
drop trigger if exists training_effectiveness_no_delete on public.training_effectiveness;
create trigger training_effectiveness_no_delete before delete on public.training_effectiveness for each row execute function public.no_delete();

-- ---------- Abschluss nur über die Funktionen ----------
create or replace function public.training_done_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if old.status = 'durchgefuehrt' and new.status is distinct from old.status then
    raise exception 'Ein durchgeführter Termin bleibt durchgeführt' using errcode = '42501';
  end if;
  if new.status = 'durchgefuehrt' and old.status is distinct from new.status and coalesce(current_setting('allican.training_op', true), '') <> 'on' then
    raise exception 'Termine werden nur über „Durchgeführt“ abgeschlossen' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists ab_done_guard on public.training_sessions;
create trigger ab_done_guard before update on public.training_sessions for each row execute function public.training_done_guard();

create or replace function public.training_record_done_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if old.session_id is not null and old.status = 'geplant' and new.status = 'geschult' and coalesce(current_setting('allican.training_op', true), '') <> 'on' then
    raise exception 'Nachweise eines Termins entstehen nur beim Abschluss des Termins' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists zz_done_guard on public.training_records;
create trigger zz_done_guard before update on public.training_records for each row execute function public.training_record_done_guard();

-- Quiz zum Termin nur, solange der Termin offen ist (gesperrt gegen gleichzeitigen Abschluss)
create or replace function public.live_quiz_training_open() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_status text;
begin
  if new.training_session_id is not null and new.phase is distinct from old.phase and new.phase in ('laeuft', 'ergebnis') then
    select status::text into v_status from public.training_sessions where id = new.training_session_id for share;
    if v_status is distinct from 'geplant' then raise exception 'Der Schulungstermin ist bereits abgeschlossen oder abgesagt' using errcode = '23514'; end if;
  end if;
  return new;
end $$;
drop trigger if exists ad_training_open on public.live_quizzes;
create trigger ad_training_open before update on public.live_quizzes for each row execute function public.live_quiz_training_open();

-- wie in fachdaten_cloud, ergänzt um die Quiz-Regeln
create or replace function public.training_session_complete(p_session uuid, p_attended uuid[], p_effective boolean, p_note text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.training_sessions; v_bad text; n_ok int; n_no int; v_n int; v_running text;
begin
  select * into s from public.training_sessions where id = p_session for update;
  if s.id is null or not public.can_edit(s.org_id) then raise exception 'Termin nicht gefunden oder keine Berechtigung'; end if;
  if s.status <> 'geplant' then raise exception 'Termin ist bereits abgeschlossen oder abgesagt'; end if;
  if s.date > public.org_today(s.org_id) then raise exception 'Der Termin liegt noch in der Zukunft'; end if;
  select string_agg(x::text, ', ') into v_bad from unnest(coalesce(p_attended, '{}')) x where not (x = any(s.participants));
  if v_bad is not null then raise exception 'Anwesend ist nur, wer eingeplant war'; end if;
  if cardinality(coalesce(p_attended, '{}')) > 0 and not coalesce(p_effective, false) then raise exception 'Bitte die Wirksamkeit bestätigen'; end if;
  select ls.nr into v_running from public.live_quizzes q join public.live_sessions ls on ls.id = q.session_id
   where q.training_session_id = s.id and q.phase = 'laeuft' limit 1;
  if v_running is not null then raise exception 'Das Quiz % läuft noch – erst auswerten oder beenden', v_running using errcode = '23514'; end if;
  select count(distinct x) into v_n from unnest(coalesce(p_attended, '{}')) x;
  if v_n >= 3 and exists (select 1 from public.live_quizzes where training_session_id = s.id and phase = 'ergebnis')
     and not exists (select 1 from public.training_effectiveness where session_id = s.id) then
    raise exception 'Zu diesem Termin gibt es ein ausgewertetes Quiz – bitte den maßgeblichen Versuch wählen' using errcode = '23514';
  end if;
  perform set_config('allican.training_op', 'on', true);
  update public.training_sessions set status = 'durchgefuehrt', done_at = now(),
         note = case when btrim(coalesce(p_note, '')) <> '' then concat_ws(' · ', nullif(note, ''), btrim(p_note)) else note end
   where id = s.id;
  update public.training_records set status = 'geschult', trained_at = s.date, effective = true
   where session_id = s.id and status = 'geplant' and employee_id = any(coalesce(p_attended, '{}'));
  get diagnostics n_ok = row_count;
  update public.training_records set status = 'abgesagt', note = 'nicht teilgenommen' where session_id = s.id and status = 'geplant';
  get diagnostics n_no = row_count;
  perform set_config('allican.training_op', '', true);
  return jsonb_build_object('trained', n_ok, 'absent', n_no);
end $$;

create or replace function public.training_session_complete_quiz(p_session uuid, p_attended uuid[], p_effective boolean, p_note text, p_quiz uuid, p_reason text default '')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.training_sessions; q public.live_quizzes; v_nr text; v_skill text; v_n int; v_passed boolean; v_persons int; v_rate numeric;
        v_reason text := btrim(regexp_replace(coalesce(p_reason, ''), '[[:cntrl:][:space:]]+', ' ', 'g')); v_r jsonb; v_hints text := '';
begin
  select * into s from public.training_sessions where id = p_session for update;
  if s.id is null or not public.can_edit(s.org_id) then raise exception 'Termin nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if s.status <> 'geplant' then raise exception 'Termin ist bereits abgeschlossen oder abgesagt' using errcode = '23514'; end if;
  select count(distinct x) into v_n from unnest(coalesce(p_attended, '{}')) x;
  if v_n = 0 or not coalesce(p_effective, false) then raise exception 'Bitte die Wirksamkeit bestätigen' using errcode = '23514'; end if;
  select * into q from public.live_quizzes where session_id = p_quiz and training_session_id = s.id;
  if q.session_id is null then raise exception 'Dieses Quiz gehört nicht zu diesem Termin' using errcode = '23514'; end if;
  if q.phase <> 'ergebnis' then raise exception 'Nur ein ausgewertetes Quiz ist ein Nachweis – abgebrochene Versuche zählen nicht' using errcode = '23514'; end if;
  v_passed := (q.result->>'passed')::boolean;
  v_persons := (q.result->>'personsPassed')::int;
  v_rate := (q.result->>'rate')::numeric;
  if not v_passed and char_length(v_reason) < 10 then
    raise exception 'Zielquote verfehlt – Begründung mit mindestens 10 Zeichen nötig (z. B. praktische Vorführung)' using errcode = '23514';
  end if;
  if char_length(v_reason) > 500 then raise exception 'Begründung: höchstens 500 Zeichen' using errcode = '23514'; end if;
  select nr into v_nr from public.live_sessions where id = q.session_id;
  select name into v_skill from public.skills where id = s.skill_id;

  perform set_config('allican.training_op', 'on', true);
  insert into public.training_effectiveness (session_id, org_id, quiz_session_id, attended, participants, rate, threshold_pct, persons_passed, passed, reason, result_hash, confirmed_by)
  values (s.id, s.org_id, q.session_id, v_n, q.participants, v_rate, q.threshold_pct, v_persons, v_passed, v_reason, q.result_hash, public.actor_name(s.org_id));
  v_r := public.training_session_complete(p_session, p_attended, p_effective, p_note);

  if v_passed and v_persons < q.participants then v_hints := v_hints || ', ' || (q.participants - v_persons) || ' einzeln unter Ziel'; end if;
  if q.participants * 100 < v_n * 70 then v_hints := v_hints || ', geringe Beteiligung (' || q.participants || ' von ' || v_n || ' Anwesenden)'; end if;
  perform public.audit_append(s.org_id, null, 'schulung', s.id::text, v_skill, 'update',
    jsonb_build_object('quiz', q.session_id, 'attempt', q.attempt, 'passed', v_passed, 'attended', v_n, 'participants', q.participants, 'sha256', q.result_hash),
    'Wirksamkeit bestätigt mit Quiz ' || v_nr || ' (Versuch ' || q.attempt || '): ' || replace(v_rate::text, '.', ',') || ' % bei Ziel ' || q.threshold_pct || ' % '
    || case when v_passed then 'erreicht' else 'verfehlt' end || v_hints || case when v_reason <> '' then ' – Begründung: ' || v_reason else '' end);
  return v_r;
end $$;

-- Gesamtwerte aller Versuche eines Termins (Abschluss und Protokoll), für alle mit Sicht auf Schulungen, nie Tablet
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
          'intact', q.result is null or q.result_hash = encode(sha256(convert_to(q.result::text, 'UTF8')), 'hex')) order by q.attempt, ls.nr)
        from public.live_quizzes q join public.live_sessions ls on ls.id = q.session_id where q.training_session_id = s.id), '[]'::jsonb),
    'confirmation', (select jsonb_build_object('quizSessionId', e.quiz_session_id, 'attended', e.attended, 'participants', e.participants, 'passed', e.passed,
          'reason', e.reason, 'by', e.confirmed_by, 'at', e.confirmed_at) from public.training_effectiveness e where e.session_id = s.id));
end $$;

-- ---------- Rechte ----------
alter table public.training_effectiveness enable row level security;   -- keine Policy: nur über die Funktionen
select public.core_harden('public.training_effectiveness'::regclass);
do $$
declare f text;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.training_effectiveness from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on public.training_effectiveness from authenticated; end if;
  foreach f in array array['public.training_session_complete(uuid, uuid[], boolean, text)',
                           'public.training_session_complete_quiz(uuid, uuid[], boolean, text, uuid, text)', 'public.training_quiz_overview(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  foreach f in array array['public.training_effectiveness_guard()', 'public.training_done_guard()', 'public.training_record_done_guard()', 'public.live_quiz_training_open()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;

select public.live_watch('public.training_effectiveness', 'schulungen');
