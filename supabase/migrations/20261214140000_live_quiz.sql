-- =====================================================================================================
-- ALL I CAN · Live-Quiz (Phase C, 4d-1) · Wiederholbar.
--   · Neue Sitzungsart „quiz“ auf den Live-Sitzungen aus 4b: live_quizzes, live_quiz_questions, live_quiz_answers.
--   · Optional mit einem Schulungstermin verknüpft, mehrere Versuche je Termin (kein UNIQUE auf der Termin-ID).
--   · Ablauf nur vorwärts: bereit → laeuft → ergebnis; wird die Sitzung vorher beendet: abgebrochen (bleibt sichtbar).
--   · Start ab 3 Teilnehmenden, sperrt den Beitritt endgültig. Nenner = beim Start dabei; danach wird niemand entfernt.
--   · Richtige Antworten und spätere Fragen verlassen die Datenbank erst, wenn die Frage geschlossen ist – auch nicht
--     zur Moderation (Beamer).
--   · Gesamtauswertung anonym, unveränderlich, SHA-256. Keine Einzelantworten, keine Spitznamen.
--   · Kein Direktzugriff auf die Tabellen; Gäste nur über den eigenen Server (service_role); anon hat keine Rechte.
-- VORAUSSETZUNG: Migrationen bis live_board_gruppen (4c-2), schulungen.
-- =====================================================================================================

alter table public.live_sessions drop constraint if exists live_sessions_kind_check;
alter table public.live_sessions add constraint live_sessions_kind_check check (kind in ('warteraum', 'board', 'quiz', 'qa', 'puls'));   -- 'qa' seit 4e-1, 'puls' seit 4e-2, nötig für den erneuten Lauf auf befüllter DB

-- ---------- Tabellen ----------
create table if not exists public.live_quizzes (
  session_id          uuid primary key references public.live_sessions (id) on delete restrict,
  org_id              uuid not null references public.organizations (id) on delete restrict,
  training_session_id uuid references public.training_sessions (id) on delete restrict,   -- bewusst nicht eindeutig
  attempt             integer not null default 1 check (attempt >= 1),
  threshold_pct       integer not null default 80 check (threshold_pct between 50 and 100),
  question_count      integer not null check (question_count between 1 and 20),
  phase               text not null default 'bereit' check (phase in ('bereit', 'laeuft', 'ergebnis', 'abgebrochen')),
  participants        integer check (participants >= 3),   -- Nenner, beim Start festgeschrieben
  started_at          timestamptz,
  finished_at         timestamptz,
  result              jsonb,
  result_hash         text check (result_hash ~ '^[0-9a-f]{64}$'),
  check ((phase = 'ergebnis') = (result is not null)),
  check ((result is null) = (result_hash is null))
);
create index if not exists live_quizzes_training_idx on public.live_quizzes (training_session_id) where training_session_id is not null;

create table if not exists public.live_quiz_questions (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations (id) on delete restrict,
  session_id uuid not null references public.live_quizzes (session_id) on delete restrict,
  no         integer not null check (no between 1 and 20),
  text       text not null check (char_length(text) between 5 and 300),
  options    jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 4),
  correct    integer not null check (correct between 1 and 4),
  opened_at  timestamptz,
  closed_at  timestamptz,
  unique (session_id, no),
  check (closed_at is null or opened_at is not null)
);

create table if not exists public.live_quiz_answers (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations (id) on delete restrict,
  session_id     uuid not null references public.live_quizzes (session_id) on delete restrict,
  question_id    uuid not null references public.live_quiz_questions (id) on delete restrict,
  participant_id uuid not null references public.live_participants (id) on delete restrict,
  option_no      integer not null check (option_no between 1 and 4),
  created_at     timestamptz not null default now(),
  unique (question_id, participant_id)
);
create index if not exists live_quiz_answers_session_idx on public.live_quiz_answers (session_id);

-- ---------- Unveränderlichkeit ----------
create or replace function public.live_quiz_immutable() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if old.phase in ('ergebnis', 'abgebrochen') then raise exception 'Ein abgeschlossenes Quiz ist unveränderlich' using errcode = '42501'; end if;
  if (new.session_id, new.org_id, new.training_session_id, new.attempt, new.threshold_pct, new.question_count)
     is distinct from (old.session_id, old.org_id, old.training_session_id, old.attempt, old.threshold_pct, old.question_count)
     or (old.participants is not null and (new.participants, new.started_at) is distinct from (old.participants, old.started_at)) then
    raise exception 'Termin, Zielquote und Teilnehmerzahl eines Quiz sind unveränderlich' using errcode = '42501';
  end if;
  return new;
end $$;
create or replace function public.live_quiz_question_immutable() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if (new.org_id, new.session_id, new.no, new.text, new.options, new.correct) is distinct from (old.org_id, old.session_id, old.no, old.text, old.options, old.correct)
     or (old.opened_at is not null and new.opened_at is distinct from old.opened_at)
     or (old.closed_at is not null and new.closed_at is distinct from old.closed_at) then
    raise exception 'Fragen sind unveränderlich – nur einmal öffnen und schließen' using errcode = '42501';
  end if;
  return new;
end $$;
create or replace function public.live_quiz_answer_immutable() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'Antworten sind unveränderlich' using errcode = '42501';
end $$;

drop trigger if exists ab_guard on public.live_quizzes;
create trigger ab_guard before insert or update on public.live_quizzes for each row execute function public.live_rpc_guard();
drop trigger if exists ab_guard on public.live_quiz_questions;
create trigger ab_guard before insert or update on public.live_quiz_questions for each row execute function public.live_rpc_guard();
drop trigger if exists ab_guard on public.live_quiz_answers;
create trigger ab_guard before insert or update on public.live_quiz_answers for each row execute function public.live_rpc_guard();
drop trigger if exists ac_immutable on public.live_quizzes;
create trigger ac_immutable before update on public.live_quizzes for each row execute function public.live_quiz_immutable();
drop trigger if exists ac_immutable on public.live_quiz_questions;
create trigger ac_immutable before update on public.live_quiz_questions for each row execute function public.live_quiz_question_immutable();
drop trigger if exists ac_immutable on public.live_quiz_answers;
create trigger ac_immutable before update on public.live_quiz_answers for each row execute function public.live_quiz_answer_immutable();

-- Nach dem Start: Beitritt bleibt gesperrt, niemand wird mehr entfernt (sonst ließe sich der Nenner schönen)
create or replace function public.live_quiz_session_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if old.join_locked and not new.join_locked
     and exists (select 1 from public.live_quizzes q where q.session_id = new.id and q.phase <> 'bereit') then
    raise exception 'Nach dem Start eines Quiz bleibt der Beitritt gesperrt' using errcode = '23514';
  end if;
  return new;
end $$;
create or replace function public.live_quiz_participant_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if old.removed_at is null and new.removed_at is not null
     and exists (select 1 from public.live_quizzes q where q.session_id = new.session_id and q.phase <> 'bereit') then
    raise exception 'Nach dem Start eines Quiz wird niemand mehr entfernt' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists ac_quiz on public.live_sessions;
create trigger ac_quiz before update on public.live_sessions for each row execute function public.live_quiz_session_guard();
drop trigger if exists ac_quiz on public.live_participants;
create trigger ac_quiz before update on public.live_participants for each row execute function public.live_quiz_participant_guard();

-- Sitzung beendet, bevor das Quiz ausgewertet ist: der Versuch bleibt als „abgebrochen“ im Verlauf
create or replace function public.live_quiz_on_end() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare q public.live_quizzes; v_skill text;
begin
  select * into q from public.live_quizzes where session_id = new.id and phase in ('bereit', 'laeuft') for update;
  if q.session_id is null then return new; end if;
  perform set_config('allican.live_op', 'on', true);
  update public.live_quizzes set phase = 'abgebrochen', finished_at = now() where session_id = q.session_id;
  perform public.audit_append(new.org_id, null, 'live', new.id::text, new.nr, 'status', jsonb_build_object('phase', 'abgebrochen'), 'Quiz abgebrochen (ohne Auswertung)');
  if q.training_session_id is not null and q.started_at is not null then
    select k.name into v_skill from public.training_sessions t join public.skills k on k.id = t.skill_id where t.id = q.training_session_id;
    perform public.audit_append(new.org_id, null, 'schulung', q.training_session_id::text, v_skill, 'update', jsonb_build_object('quiz', new.id, 'attempt', q.attempt),
      'Quiz ' || new.nr || ' (Versuch ' || q.attempt || ') abgebrochen, ohne Auswertung');
  end if;
  return new;
end $$;
drop trigger if exists zz_quiz_end on public.live_sessions;
create trigger zz_quiz_end after update of status on public.live_sessions for each row
  when (old.status = 'offen' and new.status = 'beendet') execute function public.live_quiz_on_end();

-- ---------- Hilfen ----------
create or replace function public.live_quiz_can_training(p_org uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.can_edit(p_org) and public.area_allowed(p_org, 'schulungen'), false)
$$;

-- Offene Quiz-Sitzung für die Moderation (gesperrt)
create or replace function public.live_quiz_for_edit(p_session uuid) returns public.live_quizzes
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.live_sessions := public.live_session_for_edit(p_session); q public.live_quizzes;
begin
  select * into q from public.live_quizzes where session_id = s.id for update;
  if q.session_id is null then raise exception 'Diese Sitzung hat kein Quiz' using errcode = '23514'; end if;
  if q.training_session_id is not null and not public.live_quiz_can_training(q.org_id) then
    raise exception 'Ein Quiz zu einem Schulungstermin braucht den Bereich Schulungen' using errcode = '42501';
  end if;
  return q;
end $$;

-- Verteilung je Antwort einer Frage, in der Reihenfolge der Antworten
create or replace function public.live_quiz_counts(p_question uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_agg((select count(*) from public.live_quiz_answers a where a.question_id = q.id and a.option_no = i) order by i)
    from public.live_quiz_questions q cross join lateral generate_series(1, jsonb_array_length(q.options)) i
   where q.id = p_question
$$;

-- ---------- Die eine Sicht auf das Quiz ----------
-- p_participant null = Moderation (hängt am Beamer). Richtige Antwort und Verteilung nur bei geschlossenen Fragen,
-- noch nicht geöffnete Fragen gar nicht.
create or replace function public.live_quiz_json(p_session uuid, p_participant uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare q public.live_quizzes; x public.live_quiz_questions; v_mod boolean := p_participant is null; v_cur jsonb; v_out jsonb;
begin
  select * into q from public.live_quizzes where session_id = p_session;
  if q.session_id is null then return null; end if;
  select * into x from public.live_quiz_questions where session_id = p_session and opened_at is not null order by no desc limit 1;

  v_out := jsonb_build_object('phase', q.phase, 'threshold', q.threshold_pct, 'total', q.question_count, 'participants', q.participants);
  if x.id is not null then
    v_cur := jsonb_build_object('id', x.id, 'no', x.no, 'text', x.text, 'options', x.options, 'open', x.closed_at is null and q.phase = 'laeuft')
      || case when x.closed_at is not null then jsonb_build_object('correct', x.correct) else '{}'::jsonb end
      || case when v_mod then
              jsonb_build_object('answered', (select count(*) from public.live_quiz_answers a where a.question_id = x.id))
              || case when x.closed_at is not null then jsonb_build_object('counts', public.live_quiz_counts(x.id)) else '{}'::jsonb end
            else jsonb_build_object('mine', (select a.option_no from public.live_quiz_answers a where a.question_id = x.id and a.participant_id = p_participant))
         end;
  end if;
  v_out := v_out || jsonb_build_object('current', v_cur);

  if v_mod then
    v_out := v_out || jsonb_build_object('trainingSessionId', q.training_session_id, 'attempt', q.attempt,
      'result', q.result, 'resultHash', q.result_hash);
  elsif q.phase = 'ergebnis' then   -- jede Person sieht nur ihr eigenes Ergebnis
    v_out := v_out || jsonb_build_object('own', (select count(*) from public.live_quiz_answers a join public.live_quiz_questions k on k.id = a.question_id
      where a.session_id = p_session and a.participant_id = p_participant and a.option_no = k.correct));
  end if;
  return v_out;
end $$;

-- ---------- Moderation ----------
create or replace function public.live_quiz_create(p_org uuid, p_title text, p_minutes integer, p_questions jsonb, p_threshold integer default 80, p_training uuid default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_r jsonb; v_id uuid; t public.training_sessions; v_skill text; v_attempt int := 1; v_n int; e jsonb; v_text text; v_opts text[]; v_i int := 0;
begin
  if not public.live_can_moderate(p_org) then raise exception 'Live-Sitzungen starten ab „Bearbeiten“, nicht am Tablet' using errcode = '42501'; end if;
  if p_threshold is null or p_threshold not between 50 and 100 then raise exception 'Zielquote: 50 bis 100 Prozent' using errcode = '23514'; end if;
  if jsonb_typeof(p_questions) is distinct from 'array' then raise exception 'Ein Quiz hat 1 bis 20 Fragen' using errcode = '23514'; end if;
  v_n := jsonb_array_length(p_questions);
  if v_n not between 1 and 20 then raise exception 'Ein Quiz hat 1 bis 20 Fragen' using errcode = '23514'; end if;
  if p_training is not null then
    select * into t from public.training_sessions where id = p_training and org_id = p_org for update;
    if t.id is null or not public.live_quiz_can_training(p_org) then raise exception 'Schulungstermin nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
    if t.status <> 'geplant' then raise exception 'Der Termin ist bereits abgeschlossen oder abgesagt' using errcode = '23514'; end if;
    select name into v_skill from public.skills where id = t.skill_id;
    select count(*) + 1 into v_attempt from public.live_quizzes where training_session_id = t.id;
  end if;

  v_r := public.live_session_create(p_org, p_title, p_minutes);
  v_id := (v_r->>'id')::uuid;
  perform set_config('allican.live_op', 'on', true);
  update public.live_sessions set kind = 'quiz' where id = v_id;
  insert into public.live_quizzes (session_id, org_id, training_session_id, attempt, threshold_pct, question_count)
  values (v_id, p_org, p_training, v_attempt, p_threshold, v_n);

  for e in select value from jsonb_array_elements(p_questions) loop
    v_i := v_i + 1;
    if jsonb_typeof(e->'options') is distinct from 'array' or jsonb_typeof(e->'correct') is distinct from 'number' then
      raise exception 'Frage %: Antworten und richtige Antwort fehlen', v_i using errcode = '23514';
    end if;
    v_text := btrim(regexp_replace(coalesce(e->>'text', ''), '[[:cntrl:][:space:]]+', ' ', 'g'));
    select array_agg(btrim(regexp_replace(coalesce(o, ''), '[[:cntrl:][:space:]]+', ' ', 'g')) order by i)
      into v_opts from jsonb_array_elements_text(e->'options') with ordinality u(o, i);
    if char_length(v_text) not between 5 and 300 then raise exception 'Frage %: 5 bis 300 Zeichen', v_i using errcode = '23514'; end if;
    if coalesce(cardinality(v_opts), 0) not between 2 and 4 or exists (select 1 from unnest(v_opts) o where char_length(o) not between 1 and 120) then
      raise exception 'Frage %: 2 bis 4 Antworten mit 1 bis 120 Zeichen', v_i using errcode = '23514';
    end if;
    if (select count(distinct lower(o)) from unnest(v_opts) o) <> cardinality(v_opts) then raise exception 'Frage %: Antwort doppelt', v_i using errcode = '23514'; end if;
    if (e->>'correct')::numeric not in (1, 2, 3, 4) or (e->>'correct')::numeric > cardinality(v_opts) then
      raise exception 'Frage %: genau eine richtige Antwort wählen', v_i using errcode = '23514';
    end if;
    insert into public.live_quiz_questions (org_id, session_id, no, text, options, correct)
    values (p_org, v_id, v_i, v_text, to_jsonb(v_opts), (e->>'correct')::numeric::int);
  end loop;

  perform public.audit_append(p_org, null, 'live', v_id::text, v_r->>'nr', 'update',
    jsonb_build_object('questions', v_n, 'threshold', p_threshold, 'training', p_training, 'attempt', v_attempt),
    'Quiz angelegt: ' || v_n || ' Fragen, Zielquote ' || p_threshold || ' %'
    || coalesce(', Schulung „' || v_skill || '“ Versuch ' || v_attempt, ''));
  return v_r;
end $$;

create or replace function public.live_quiz_view(p_session uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s public.live_sessions;
begin
  select * into s from public.live_sessions where id = p_session;
  if s.id is null or not public.live_can_moderate(s.org_id) then raise exception 'Live-Sitzung nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  return public.live_quiz_json(s.id, null);
end $$;

-- Fragen eines beendeten Quiz als Vorlage für das nächste (nie aus einer offenen Sitzung)
create or replace function public.live_quiz_template(p_session uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s public.live_sessions;
begin
  select * into s from public.live_sessions where id = p_session;
  if s.id is null or not public.live_can_moderate(s.org_id) then raise exception 'Live-Sitzung nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if s.status <> 'beendet' then raise exception 'Fragen lassen sich erst nach dem Ende übernehmen' using errcode = '23514'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('text', text, 'options', options, 'correct', correct) order by no)
                     from public.live_quiz_questions where session_id = s.id), '[]'::jsonb);
end $$;

create or replace function public.live_quiz_start(p_session uuid)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare q public.live_quizzes := public.live_quiz_for_edit(p_session); s public.live_sessions; v_n int;
begin
  if q.phase = 'laeuft' then return q.participants; end if;
  if q.phase <> 'bereit' then raise exception 'Das Quiz ist schon abgeschlossen' using errcode = '23514'; end if;
  select * into s from public.live_sessions where id = p_session;
  select count(*) into v_n from public.live_participants where session_id = s.id and removed_at is null and left_at is null;
  if v_n < 3 then raise exception 'Ein Quiz startet ab 3 Teilnehmenden (jetzt %) – darunter wäre die Auswertung nicht anonym', v_n using errcode = '23514'; end if;
  perform set_config('allican.live_op', 'on', true);
  update public.live_sessions set join_locked = true, updated_at = now() where id = s.id;
  update public.live_quizzes set phase = 'laeuft', participants = v_n, started_at = now() where session_id = s.id;
  perform public.audit_append(s.org_id, null, 'live', s.id::text, s.nr, 'status', jsonb_build_object('phase', 'laeuft', 'participants', v_n),
    'Quiz gestartet (' || v_n || ' Teilnehmende, Beitritt gesperrt)');
  return v_n;
end $$;

-- p_no ist die gewünschte Frage: ein doppelter Klick überspringt nichts
create or replace function public.live_quiz_open(p_session uuid, p_no integer)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare q public.live_quizzes := public.live_quiz_for_edit(p_session); x public.live_quiz_questions; v_last int; v_open boolean; s public.live_sessions;
begin
  if q.phase <> 'laeuft' then raise exception 'Zuerst das Quiz starten' using errcode = '23514'; end if;
  select * into x from public.live_quiz_questions where session_id = p_session and no = p_no;
  if x.id is null then raise exception 'Diese Frage gibt es nicht' using errcode = '23514'; end if;
  if x.opened_at is not null and x.closed_at is null then return; end if;
  select coalesce(max(no) filter (where opened_at is not null), 0), coalesce(bool_or(opened_at is not null and closed_at is null), false)
    into v_last, v_open from public.live_quiz_questions where session_id = p_session;
  if v_open or p_no <> v_last + 1 then raise exception 'Die Fragen laufen nur der Reihe nach' using errcode = '23514'; end if;
  select * into s from public.live_sessions where id = p_session;
  perform set_config('allican.live_op', 'on', true);
  update public.live_quiz_questions set opened_at = now() where id = x.id;
  perform public.audit_append(s.org_id, null, 'live', s.id::text, s.nr, 'status', jsonb_build_object('question', p_no), 'Frage ' || p_no || ' geöffnet');
end $$;

create or replace function public.live_quiz_close(p_session uuid, p_no integer)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare q public.live_quizzes := public.live_quiz_for_edit(p_session); x public.live_quiz_questions; s public.live_sessions; v_n int;
begin
  select * into x from public.live_quiz_questions where session_id = p_session and no = p_no;
  if x.id is null or x.opened_at is null then raise exception 'Diese Frage ist nicht geöffnet' using errcode = '23514'; end if;
  if x.closed_at is not null then return; end if;
  select * into s from public.live_sessions where id = p_session;
  select count(*) into v_n from public.live_quiz_answers where question_id = x.id;
  perform set_config('allican.live_op', 'on', true);
  update public.live_quiz_questions set closed_at = now() where id = x.id;
  perform public.audit_append(s.org_id, null, 'live', s.id::text, s.nr, 'status', jsonb_build_object('question', p_no, 'answered', v_n),
    'Frage ' || p_no || ' geschlossen (' || v_n || ' von ' || q.participants || ' beantwortet)');
end $$;

-- Gesamtauswertung: Trefferquote über alle (unbeantwortet = falsch), dazu anonym, wie viele die Zielquote einzeln erreichten
create or replace function public.live_quiz_finish(p_session uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare q public.live_quizzes := public.live_quiz_for_edit(p_session); s public.live_sessions; v_correct int; v_persons int; v_possible int;
        v_rate numeric; v_passed boolean; v_questions jsonb; v_result jsonb; v_hash text; v_skill text; v_text text;
begin
  if q.phase = 'ergebnis' then return q.result; end if;
  if q.phase <> 'laeuft' then raise exception 'Zuerst das Quiz starten' using errcode = '23514'; end if;
  if exists (select 1 from public.live_quiz_questions where session_id = p_session and closed_at is null) then
    raise exception 'Erst alle Fragen öffnen und schließen' using errcode = '23514';
  end if;
  select * into s from public.live_sessions where id = p_session;
  v_possible := q.participants * q.question_count;

  select count(*) into v_correct from public.live_quiz_answers a join public.live_quiz_questions k on k.id = a.question_id
   where a.session_id = p_session and a.option_no = k.correct;
  select count(*) into v_persons from (
    select a.participant_id from public.live_quiz_answers a join public.live_quiz_questions k on k.id = a.question_id
     where a.session_id = p_session and a.option_no = k.correct
     group by a.participant_id having count(*) * 100 >= q.threshold_pct * q.question_count) p;
  v_rate := trunc(v_correct * 100.0 / v_possible, 1);
  v_passed := v_correct * 100 >= q.threshold_pct * v_possible;   -- ganzzahlig, ohne Rundung

  select jsonb_agg(jsonb_build_object('no', k.no, 'text', k.text, 'options', k.options, 'correct', k.correct,
           'counts', public.live_quiz_counts(k.id),
           'unanswered', q.participants - (select count(*) from public.live_quiz_answers a where a.question_id = k.id)) order by k.no)
    into v_questions from public.live_quiz_questions k where k.session_id = p_session;

  v_result := jsonb_build_object('nr', s.nr, 'title', s.title, 'trainingSessionId', q.training_session_id, 'attempt', q.attempt,
    'threshold', q.threshold_pct, 'participants', q.participants, 'correct', v_correct, 'possible', v_possible, 'rate', v_rate,
    'passed', v_passed, 'personsPassed', v_persons, 'questions', v_questions,
    'finishedAt', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'finishedBy', public.actor_name(s.org_id));
  v_hash := encode(sha256(convert_to(v_result::text, 'UTF8')), 'hex');

  perform set_config('allican.live_op', 'on', true);
  update public.live_quizzes set phase = 'ergebnis', finished_at = now(), result = v_result, result_hash = v_hash where session_id = p_session;

  v_text := replace(v_rate::text, '.', ',') || ' % (Ziel ' || q.threshold_pct || ' % ' || case when v_passed then 'erreicht' else 'verfehlt' end || '), '
    || q.participants || ' Teilnehmende, ' || v_persons || ' von ' || q.participants || ' einzeln ≥ ' || q.threshold_pct || ' %';
  perform public.audit_append(s.org_id, null, 'live', s.id::text, s.nr, 'status',
    jsonb_build_object('phase', 'ergebnis', 'rate', v_rate, 'passed', v_passed, 'participants', q.participants, 'sha256', v_hash), 'Quiz beendet: ' || v_text);
  if q.training_session_id is not null then
    select k.name into v_skill from public.training_sessions t join public.skills k on k.id = t.skill_id where t.id = q.training_session_id;
    perform public.audit_append(s.org_id, null, 'schulung', q.training_session_id::text, v_skill, 'update',
      jsonb_build_object('quiz', s.id, 'attempt', q.attempt, 'rate', v_rate, 'passed', v_passed, 'sha256', v_hash),
      'Quiz ' || s.nr || ' (Versuch ' || q.attempt || '): ' || v_text);
  end if;
  return v_result;
end $$;

-- ---------- Gäste: nur der eigene Server (service_role) ----------
create or replace function public.live_quiz_answer(p_token_hash text, p_question uuid, p_option integer)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.live_participants; x public.live_quiz_questions; v_mine int;
begin
  if not public.is_operator() then raise exception 'Nur für den Server' using errcode = '42501'; end if;
  p := public.live_guest_lock(p_token_hash);
  if p.id is null then return jsonb_build_object('result', 'beendet'); end if;
  select * into x from public.live_quiz_questions where id = p_question and session_id = p.session_id;
  if x.id is null or x.opened_at is null or x.closed_at is not null
     or not exists (select 1 from public.live_quizzes where session_id = p.session_id and phase = 'laeuft') then
    return jsonb_build_object('result', 'phase');
  end if;
  if p_option is null or p_option not between 1 and jsonb_array_length(x.options) then return jsonb_build_object('result', 'ungueltig'); end if;
  select option_no into v_mine from public.live_quiz_answers where question_id = x.id and participant_id = p.id;
  if v_mine is not null then return jsonb_build_object('result', case when v_mine = p_option then 'ok' else 'schon' end); end if;
  perform set_config('allican.live_op', 'on', true);
  insert into public.live_quiz_answers (org_id, session_id, question_id, participant_id, option_no) values (p.org_id, p.session_id, x.id, p.id, p_option);
  return jsonb_build_object('result', 'ok');
end $$;

-- Stand für den Gast (4b), je nach Art mit Board oder Quiz
create or replace function public.live_state(p_token_hash text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare p public.live_participants; s public.live_sessions;
begin
  if not public.is_operator() then raise exception 'Nur für den Server' using errcode = '42501'; end if;
  select * into p from public.live_participants where token_hash = p_token_hash;
  if p.id is null or p.left_at is not null then return jsonb_build_object('state', 'unbekannt'); end if;
  if p.removed_at is not null then return jsonb_build_object('state', 'entfernt'); end if;
  select ls.* into s from public.live_sessions ls join public.organizations o on o.id = ls.org_id and o.active where ls.id = p.session_id;
  if s.id is null or s.status = 'beendet' then return jsonb_build_object('state', 'beendet'); end if;
  if s.expires_at <= now() then return jsonb_build_object('state', 'abgelaufen'); end if;
  return jsonb_build_object('state', 'offen', 'title', s.title, 'kind', s.kind, 'no', p.no, 'nickname', p.nickname,
    'count', (select count(*) from public.live_participants x where x.session_id = s.id and x.removed_at is null and x.left_at is null))
    || case s.kind when 'board' then jsonb_build_object('board', public.live_board_json(s.id, p.id))
                   when 'quiz' then jsonb_build_object('quiz', public.live_quiz_json(s.id, p.id))
                   else '{}'::jsonb end;
end $$;

-- ---------- Row Level Security, Löschsperre, Rechte ----------
do $$
declare f text; t text;
begin
  -- Kein Direktzugriff: RLS ohne Policy und keine Tabellenrechte
  foreach t in array array['public.live_quizzes', 'public.live_quiz_questions', 'public.live_quiz_answers'] loop
    execute format('alter table %s enable row level security', t);
    execute format('drop trigger if exists %I on %s', split_part(t, '.', 2) || '_no_delete', t);
    execute format('create trigger %I before delete on %s for each row execute function public.no_delete()', split_part(t, '.', 2) || '_no_delete', t);
    perform public.core_harden(t::regclass);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on %s from anon', t); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on %s from authenticated', t); end if;
  end loop;
  -- Moderation: angemeldete Personen
  foreach f in array array['public.live_quiz_create(uuid, text, integer, jsonb, integer, uuid)', 'public.live_quiz_view(uuid)',
                           'public.live_quiz_template(uuid)', 'public.live_quiz_start(uuid)', 'public.live_quiz_open(uuid, integer)',
                           'public.live_quiz_close(uuid, integer)', 'public.live_quiz_finish(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- Gäste: nur service_role
  foreach f in array array['public.live_quiz_answer(text, uuid, integer)', 'public.live_state(text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- interne Bausteine
  foreach f in array array['public.live_quiz_json(uuid, uuid)', 'public.live_quiz_counts(uuid)', 'public.live_quiz_for_edit(uuid)',
                           'public.live_quiz_can_training(uuid)', 'public.live_quiz_immutable()', 'public.live_quiz_question_immutable()',
                           'public.live_quiz_answer_immutable()', 'public.live_quiz_session_guard()', 'public.live_quiz_participant_guard()',
                           'public.live_quiz_on_end()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;

-- ---------- Live für die Moderation (Kanal aus 4a) ----------
select public.live_watch('public.live_quizzes', 'sitzungen');
select public.live_watch('public.live_quiz_questions', 'sitzungen');
select public.live_watch('public.live_quiz_answers', 'sitzungen');
