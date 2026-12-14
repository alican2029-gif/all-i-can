-- =====================================================================================================
-- ALL I CAN · Stimmungsbild / Puls-Check (Phase C, 4e-2) · Wiederholbar.
--   · Neue Sitzungsart „puls“: 1–5 Fragen, Skala 1–5, alle auf einer Seite, „Keine Angabe“ je Frage möglich.
--   · Anonym, nicht nur pseudonym: live_pulse_done hält nur fest, WER teilgenommen hat (kein Wert, kein Zeitpunkt);
--     live_pulse_values hat je Frage genau eine Zeile mit fünf Zählern – keine Zeile je Antwort.
--   · Offen sieht die Moderation nur „x von y haben abgestimmt“. Ausgewertet wird beim Beenden; Verteilung und
--     Mittelwert je Frage nur bei n ≥ 3. Darunter werden die Zähler beim Abschluss geleert.
--   · Unveränderliche Auswertung live_pulse_results mit SHA-256 je Frage, Verlauf der Runden (live_pulse_history).
--   · Audit (Typ 'live') ohne Einzelwerte. Kein Direktzugriff auf die Tabellen; Gäste nur über den eigenen Server
--     (service_role); anon hat keine Rechte.
-- VORAUSSETZUNG: Migrationen bis live_qa (4e-1).
-- =====================================================================================================

alter table public.live_sessions drop constraint if exists live_sessions_kind_check;
alter table public.live_sessions add constraint live_sessions_kind_check check (kind in ('warteraum', 'board', 'quiz', 'qa', 'puls'));

-- ---------- Tabellen ----------
create table if not exists public.live_pulses (
  session_id   uuid primary key references public.live_sessions (id) on delete restrict,
  org_id       uuid not null references public.organizations (id) on delete restrict,
  dept_code    text not null default '',
  dept_name    text not null default '',
  participants integer,
  closed_at    timestamptz,
  closed_by    text not null default '',
  check ((closed_at is null) = (participants is null))
);

create table if not exists public.live_pulse_questions (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations (id) on delete restrict,
  session_id   uuid not null references public.live_pulses (session_id) on delete restrict,
  no           integer not null check (no between 1 and 5),
  text         text not null check (char_length(text) between 5 and 120),
  low_label    text not null check (char_length(low_label) between 1 and 30),
  high_label   text not null check (char_length(high_label) between 1 and 30),
  template_key text not null default '' check (template_key ~ '^[a-z]{0,30}$'),
  unique (session_id, no)
);

-- Teilnahmenachweis: bewusst ohne Wert, ohne Zeitstempel, ohne laufende Nummer
create table if not exists public.live_pulse_done (
  session_id     uuid not null references public.live_pulses (session_id) on delete restrict,
  participant_id uuid not null references public.live_participants (id) on delete restrict,
  org_id         uuid not null references public.organizations (id) on delete restrict,
  primary key (session_id, participant_id)
);

-- Ergebnisse: eine Zeile je Frage, nur Zähler
create table if not exists public.live_pulse_values (
  question_id uuid primary key references public.live_pulse_questions (id) on delete restrict,
  org_id      uuid not null references public.organizations (id) on delete restrict,
  session_id  uuid not null references public.live_pulses (session_id) on delete restrict,
  count_1     integer not null default 0 check (count_1 >= 0),
  count_2     integer not null default 0 check (count_2 >= 0),
  count_3     integer not null default 0 check (count_3 >= 0),
  count_4     integer not null default 0 check (count_4 >= 0),
  count_5     integer not null default 0 check (count_5 >= 0),
  sealed      boolean not null default false
);
create index if not exists live_pulse_values_session_idx on public.live_pulse_values (session_id);

create table if not exists public.live_pulse_results (
  question_id  uuid primary key references public.live_pulse_questions (id) on delete restrict,
  org_id       uuid not null references public.organizations (id) on delete restrict,
  session_id   uuid not null references public.live_pulses (session_id) on delete restrict,
  no           integer not null,
  text         text not null,
  low_label    text not null,
  high_label   text not null,
  template_key text not null,
  dept_code    text not null,
  dept_name    text not null,
  participants integer not null,
  n            integer not null,
  shown        boolean not null,
  counts       integer[],
  mean         numeric(4,2),
  closed_at    timestamptz not null,
  closed_by    text not null,
  sha256       text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  check (shown = (n >= 3)),
  check (shown = (counts is not null) and shown = (mean is not null))
);
create index if not exists live_pulse_results_session_idx on public.live_pulse_results (session_id);
create index if not exists live_pulse_results_org_idx on public.live_pulse_results (org_id, closed_at desc);

-- ---------- Unveränderlichkeit ----------
create or replace function public.live_pulse_immutable() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'Puls-Check: dieser Eintrag ist unveränderlich' using errcode = '42501';
end $$;

-- Die Runde selbst: nur der einmalige Abschluss
create or replace function public.live_pulse_round_immutable() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if old.closed_at is not null or (new.session_id, new.org_id, new.dept_code, new.dept_name)
     is distinct from (old.session_id, old.org_id, old.dept_code, old.dept_name) then
    raise exception 'Puls-Check: dieser Eintrag ist unveränderlich' using errcode = '42501';
  end if;
  return new;
end $$;

-- Zähler: je Antwort genau ein Zähler um 1 höher; beim Abschluss versiegeln (unter 3 Antworten dabei leeren)
create or replace function public.live_pulse_count_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare v_old int[]; v_new int[] := array[new.count_1, new.count_2, new.count_3, new.count_4, new.count_5]; v_sum int; v_diff int;
begin
  if tg_op = 'INSERT' then
    if v_new <> array[0, 0, 0, 0, 0] or new.sealed then raise exception 'Zähler beginnen bei null' using errcode = '42501'; end if;
    return new;
  end if;
  v_old := array[old.count_1, old.count_2, old.count_3, old.count_4, old.count_5];
  if old.sealed or (new.question_id, new.org_id, new.session_id) is distinct from (old.question_id, old.org_id, old.session_id) then
    raise exception 'Puls-Check: dieser Eintrag ist unveränderlich' using errcode = '42501';
  end if;
  select sum(a), sum(b - a) into v_sum, v_diff from unnest(v_old, v_new) as t(a, b);
  if new.sealed then
    if v_new = v_old and v_sum >= 3 then return new; end if;
    if v_sum < 3 and v_new = array[0, 0, 0, 0, 0] then return new; end if;
  elsif v_diff = 1 and not exists (select 1 from unnest(v_old, v_new) as t(a, b) where b < a) then
    return new;
  end if;
  raise exception 'Puls-Check: Zähler lassen sich nur um eine Antwort erhöhen' using errcode = '42501';
end $$;

do $$
declare t text;
begin
  foreach t in array array['public.live_pulses', 'public.live_pulse_questions', 'public.live_pulse_done', 'public.live_pulse_values', 'public.live_pulse_results'] loop
    execute format('drop trigger if exists ab_guard on %s', t);
    execute format('create trigger ab_guard before insert or update on %s for each row execute function public.live_rpc_guard()', t);
  end loop;
end $$;
drop trigger if exists ac_immutable on public.live_pulses;
create trigger ac_immutable before update on public.live_pulses for each row execute function public.live_pulse_round_immutable();
drop trigger if exists ac_immutable on public.live_pulse_questions;
create trigger ac_immutable before update on public.live_pulse_questions for each row execute function public.live_pulse_immutable();
drop trigger if exists ac_immutable on public.live_pulse_done;
create trigger ac_immutable before update on public.live_pulse_done for each row execute function public.live_pulse_immutable();
drop trigger if exists ac_immutable on public.live_pulse_values;
create trigger ac_immutable before insert or update on public.live_pulse_values for each row execute function public.live_pulse_count_guard();
drop trigger if exists ac_immutable on public.live_pulse_results;
create trigger ac_immutable before update on public.live_pulse_results for each row execute function public.live_pulse_immutable();

-- ---------- Vorlagen (gleicher Wortlaut wie src/lib/livePulseLogic.ts) ----------
create or replace function public.live_pulse_template(p_key text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case p_key
    when 'teamklima' then 'Ich arbeite gern in meinem Team.'
    when 'information' then 'Ich bekomme die Informationen, die ich für meine Arbeit brauche.'
    when 'material' then 'Material und Werkzeug stehen rechtzeitig bereit.'
    when 'sicherheit' then 'Ich fühle mich an meinem Arbeitsplatz sicher.'
    when 'arbeitsmenge' then 'Die Arbeitsmenge ist gut zu schaffen.'
    when 'fehlerkultur' then 'Probleme und Fehler kann ich offen ansprechen.'
  end
$$;

-- ---------- Auswertung: Prüfsumme und Sicht ----------
create or replace function public.live_pulse_hash(r public.live_pulse_results) returns text
language sql immutable set search_path = public, pg_temp as $$
  select encode(sha256(convert_to(jsonb_build_object(
    'session', r.session_id, 'question', r.question_id, 'no', r.no, 'text', r.text, 'low', r.low_label, 'high', r.high_label,
    'template', r.template_key, 'department', r.dept_code, 'departmentName', r.dept_name, 'participants', r.participants,
    'n', r.n, 'shown', r.shown, 'counts', to_jsonb(r.counts), 'mean', r.mean,
    'closedAt', to_char(r.closed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), 'closedBy', r.closed_by)::text, 'UTF8')), 'hex')
$$;

-- Unter 3 Antworten gehen keine Zahlenwerte nach außen
create or replace function public.live_pulse_results_json(p_session uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('no', r.no, 'text', r.text, 'low', r.low_label, 'high', r.high_label,
           'templateKey', r.template_key, 'shown', r.shown, 'n', case when r.shown then r.n end, 'counts', to_jsonb(r.counts),
           'mean', r.mean, 'hash', r.sha256, 'intact', r.sha256 = public.live_pulse_hash(r)) order by r.no), '[]'::jsonb)
    from public.live_pulse_results r where r.session_id = p_session
$$;

-- p_participant null = Moderation. Vor dem Abschluss nie Zählerstände.
create or replace function public.live_pulse_json(p_session uuid, p_participant uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a public.live_pulses; v_questions jsonb;
begin
  select * into a from public.live_pulses where session_id = p_session;
  if a.session_id is null then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'no', no, 'text', text, 'low', low_label, 'high', high_label) order by no), '[]'::jsonb)
    into v_questions from public.live_pulse_questions where session_id = p_session;
  if p_participant is not null then
    return jsonb_build_object('questions', v_questions,
      'voted', exists (select 1 from public.live_pulse_done where session_id = p_session and participant_id = p_participant));
  end if;
  return jsonb_build_object('questions', v_questions, 'phase', case when a.closed_at is null then 'offen' else 'ausgewertet' end,
    'department', a.dept_name,
    'voted', (select count(*) from public.live_pulse_done where session_id = p_session),
    'total', (select count(*) from public.live_participants x where x.session_id = p_session
                and ((x.removed_at is null and x.left_at is null)
                     or exists (select 1 from public.live_pulse_done d where d.session_id = p_session and d.participant_id = x.id))),
    'results', public.live_pulse_results_json(p_session));
end $$;

-- Sitzung beendet: auswerten, Zähler versiegeln, Protokoll
create or replace function public.live_pulse_on_end() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.live_pulses; v_done int; v_total int; q record; r public.live_pulse_results; v_hashes jsonb := '[]'::jsonb; v_shown int := 0; v_count int := 0;
begin
  select * into a from public.live_pulses where session_id = new.id for update;
  if a.session_id is null or a.closed_at is not null then return new; end if;
  select count(*) into v_done from public.live_pulse_done where session_id = new.id;
  select count(*) into v_total from public.live_participants x where x.session_id = new.id
     and ((x.removed_at is null and x.left_at is null)
          or exists (select 1 from public.live_pulse_done d where d.session_id = new.id and d.participant_id = x.id));
  perform set_config('allican.live_op', 'on', true);
  update public.live_pulses set participants = v_done, closed_at = now(), closed_by = new.ended_by where session_id = new.id;

  for q in select p.*, v.count_1, v.count_2, v.count_3, v.count_4, v.count_5
             from public.live_pulse_questions p join public.live_pulse_values v on v.question_id = p.id
            where p.session_id = new.id order by p.no loop
    r.question_id := q.id; r.org_id := q.org_id; r.session_id := q.session_id; r.no := q.no; r.text := q.text;
    r.low_label := q.low_label; r.high_label := q.high_label; r.template_key := q.template_key;
    r.dept_code := a.dept_code; r.dept_name := a.dept_name; r.participants := v_done;
    r.n := q.count_1 + q.count_2 + q.count_3 + q.count_4 + q.count_5;
    r.shown := r.n >= 3;
    r.counts := case when r.shown then array[q.count_1, q.count_2, q.count_3, q.count_4, q.count_5] end;
    r.mean := case when r.shown then round((q.count_1 + 2 * q.count_2 + 3 * q.count_3 + 4 * q.count_4 + 5 * q.count_5)::numeric / r.n, 2) end;
    r.closed_at := now(); r.closed_by := new.ended_by;
    r.sha256 := public.live_pulse_hash(r);
    insert into public.live_pulse_results values (r.*);
    v_hashes := v_hashes || jsonb_build_object('no', q.no, 'sha256', r.sha256);
    v_count := v_count + 1; v_shown := v_shown + r.shown::int;
  end loop;

  -- alle Zählerzeilen in diesem Vorgang neu schreiben
  update public.live_pulse_values set sealed = true,
         count_1 = case when count_1 + count_2 + count_3 + count_4 + count_5 >= 3 then count_1 else 0 end,
         count_2 = case when count_1 + count_2 + count_3 + count_4 + count_5 >= 3 then count_2 else 0 end,
         count_3 = case when count_1 + count_2 + count_3 + count_4 + count_5 >= 3 then count_3 else 0 end,
         count_4 = case when count_1 + count_2 + count_3 + count_4 + count_5 >= 3 then count_4 else 0 end,
         count_5 = case when count_1 + count_2 + count_3 + count_4 + count_5 >= 3 then count_5 else 0 end
   where session_id = new.id;

  perform public.audit_append(new.org_id, null, 'live', new.id::text, new.nr, 'status',
    jsonb_build_object('voted', v_done, 'total', v_total, 'comparable', v_done >= 3, 'results', v_hashes),
    'Puls-Check ausgewertet: ' || v_done || ' von ' || v_total || ' haben abgestimmt, ' || v_shown || ' von ' || v_count || ' Fragen mit Ergebnis'
    || case when v_done < 3 then ' (zu wenig Beteiligung für Trendvergleiche)' else '' end);
  return new;
end $$;
drop trigger if exists zz_pulse_end on public.live_sessions;
create trigger zz_pulse_end after update of status on public.live_sessions for each row
  when (old.status = 'offen' and new.status = 'beendet') execute function public.live_pulse_on_end();

-- ---------- Moderation ----------
create or replace function public.live_pulse_create(p_org uuid, p_title text, p_minutes integer, p_questions jsonb, p_dept text default '')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_r jsonb; v_id uuid; v_q jsonb; v_no int := 0; v_text text; v_low text; v_high text; v_key text; v_seen text[] := '{}';
        v_dept text := btrim(coalesce(p_dept, '')); v_dept_name text := ''; v_qid uuid;
begin
  if not public.live_can_moderate(p_org) then raise exception 'Live-Sitzungen starten ab „Bearbeiten“, nicht am Tablet' using errcode = '42501'; end if;
  if p_questions is null or jsonb_typeof(p_questions) <> 'array' or jsonb_array_length(p_questions) not between 1 and 5 then
    raise exception 'Puls-Check: 1 bis 5 Fragen' using errcode = '23514';
  end if;
  if v_dept <> '' then
    select name into v_dept_name from public.departments where org_id = p_org and code = v_dept and active;
    if v_dept_name is null then raise exception 'Unbekannte oder inaktive Abteilung' using errcode = '23514'; end if;
  end if;

  v_r := public.live_session_create(p_org, p_title, p_minutes);
  v_id := (v_r->>'id')::uuid;
  perform set_config('allican.live_op', 'on', true);
  update public.live_sessions set kind = 'puls' where id = v_id;
  insert into public.live_pulses (session_id, org_id, dept_code, dept_name) values (v_id, p_org, v_dept, v_dept_name);

  for v_q in select value from jsonb_array_elements(p_questions) loop
    v_no := v_no + 1;
    v_text := btrim(regexp_replace(coalesce(v_q->>'text', ''), '[[:cntrl:][:space:]]+', ' ', 'g'));
    v_low := btrim(regexp_replace(coalesce(v_q->>'low', ''), '[[:cntrl:][:space:]]+', ' ', 'g'));
    v_high := btrim(regexp_replace(coalesce(v_q->>'high', ''), '[[:cntrl:][:space:]]+', ' ', 'g'));
    v_key := coalesce(v_q->>'templateKey', '');
    if char_length(v_text) not between 5 and 120 then raise exception 'Frage %: 5 bis 120 Zeichen', v_no using errcode = '23514'; end if;
    if char_length(v_low) not between 1 and 30 or char_length(v_high) not between 1 and 30 then
      raise exception 'Frage %: beide Endbeschriftungen (höchstens 30 Zeichen)', v_no using errcode = '23514';
    end if;
    if v_key <> '' and (v_text, v_low, v_high) is distinct from (public.live_pulse_template(v_key), 'trifft gar nicht zu', 'trifft voll zu') then
      raise exception 'Frage %: Vorlage unbekannt oder verändert', v_no using errcode = '23514';
    end if;
    if lower(v_text) = any (v_seen) then raise exception 'Eine Frage kommt doppelt vor' using errcode = '23514'; end if;
    v_seen := v_seen || lower(v_text);
    insert into public.live_pulse_questions (org_id, session_id, no, text, low_label, high_label, template_key)
    values (p_org, v_id, v_no, v_text, v_low, v_high, v_key) returning id into v_qid;
    insert into public.live_pulse_values (question_id, org_id, session_id) values (v_qid, p_org, v_id);
  end loop;

  perform public.audit_append(p_org, null, 'live', v_id::text, v_r->>'nr', 'update', jsonb_build_object('questions', v_no, 'department', v_dept),
    'Puls-Check angelegt: ' || v_no || ' Fragen' || case when v_dept <> '' then ', Abteilung ' || v_dept_name else '' end);
  return v_r;
end $$;

create or replace function public.live_pulse_view(p_session uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.live_sessions;
begin
  select * into s from public.live_sessions where id = p_session;
  if s.id is null or not public.live_can_moderate(s.org_id) or not exists (select 1 from public.live_pulses where session_id = s.id) then
    raise exception 'Live-Sitzung nicht gefunden oder keine Berechtigung' using errcode = '42501';
  end if;
  return public.live_pulse_json(s.id, null);
end $$;

-- Verlauf der ausgewerteten Runden (Grundlage für die Managementbewertung)
create or replace function public.live_pulse_history(p_org uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.live_can_moderate(p_org) then raise exception 'Keine Berechtigung für Live-Sitzungen' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('sessionId', s.id, 'nr', s.nr, 'title', s.title, 'closedAt', p.closed_at, 'closedBy', p.closed_by,
             'deptCode', p.dept_code, 'department', p.dept_name, 'participants', p.participants, 'comparable', p.participants >= 3,
             'results', public.live_pulse_results_json(s.id)) order by p.closed_at desc, s.nr desc)
      from (select * from public.live_pulses where org_id = p_org and closed_at is not null order by closed_at desc limit 100) p
      join public.live_sessions s on s.id = p.session_id), '[]'::jsonb);
end $$;

-- ---------- Gäste: nur der eigene Server (service_role) ----------
-- p_answers: je Frage in Reihenfolge 1–5 oder null („Keine Angabe“). Antworten sind endgültig.
create or replace function public.live_pulse_submit(p_token_hash text, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.live_participants; q record; v text;
begin
  if not public.is_operator() then raise exception 'Nur für den Server' using errcode = '42501'; end if;
  p := public.live_guest_lock(p_token_hash);   -- sperrt die Sitzung: nie zwei Abgaben derselben Person, nie nach dem Ende
  if p.id is null then return jsonb_build_object('result', 'beendet'); end if;
  if not exists (select 1 from public.live_pulses where session_id = p.session_id) then return jsonb_build_object('result', 'phase'); end if;
  if exists (select 1 from public.live_pulse_done where session_id = p.session_id and participant_id = p.id) then
    return jsonb_build_object('result', 'schon');
  end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'array'
     or jsonb_array_length(p_answers) <> (select count(*) from public.live_pulse_questions where session_id = p.session_id)
     or exists (select 1 from jsonb_array_elements(p_answers) e where e::text not in ('null', '1', '2', '3', '4', '5')) then
    return jsonb_build_object('result', 'ungueltig');
  end if;
  perform set_config('allican.live_op', 'on', true);
  insert into public.live_pulse_done (session_id, participant_id, org_id) values (p.session_id, p.id, p.org_id);
  for q in select id, no from public.live_pulse_questions where session_id = p.session_id order by no loop
    v := p_answers->>(q.no - 1);
    if v is null then continue; end if;
    update public.live_pulse_values set count_1 = count_1 + (v = '1')::int, count_2 = count_2 + (v = '2')::int,
           count_3 = count_3 + (v = '3')::int, count_4 = count_4 + (v = '4')::int, count_5 = count_5 + (v = '5')::int
     where question_id = q.id;
  end loop;
  return jsonb_build_object('result', 'ok');
end $$;

-- Stand für den Gast (4b), je nach Art mit Board, Quiz, Q&A oder Puls-Check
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
                   when 'qa' then jsonb_build_object('qa', public.live_qa_json(s.id, p.id))
                   when 'puls' then jsonb_build_object('pulse', public.live_pulse_json(s.id, p.id))
                   else '{}'::jsonb end;
end $$;

-- ---------- Row Level Security, Löschsperre, Rechte ----------
do $$
declare f text; t text;
begin
  -- Kein Direktzugriff: RLS ohne Policy und keine Tabellenrechte
  foreach t in array array['public.live_pulses', 'public.live_pulse_questions', 'public.live_pulse_done', 'public.live_pulse_values', 'public.live_pulse_results'] loop
    execute format('alter table %s enable row level security', t);
    execute format('drop trigger if exists %I on %s', split_part(t, '.', 2) || '_no_delete', t);
    execute format('create trigger %I before delete on %s for each row execute function public.no_delete()', split_part(t, '.', 2) || '_no_delete', t);
    perform public.core_harden(t::regclass);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on %s from anon', t); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on %s from authenticated', t); end if;
  end loop;
  -- Moderation: angemeldete Personen
  foreach f in array array['public.live_pulse_create(uuid, text, integer, jsonb, text)', 'public.live_pulse_view(uuid)', 'public.live_pulse_history(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- Gäste: nur service_role
  foreach f in array array['public.live_pulse_submit(text, jsonb)', 'public.live_state(text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- interne Bausteine
  foreach f in array array['public.live_pulse_immutable()', 'public.live_pulse_round_immutable()', 'public.live_pulse_count_guard()',
                           'public.live_pulse_template(text)', 'public.live_pulse_hash(public.live_pulse_results)',
                           'public.live_pulse_results_json(uuid)', 'public.live_pulse_json(uuid, uuid)', 'public.live_pulse_on_end()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;

-- ---------- Live für die Moderation (Kanal aus 4a) ----------
select public.live_watch('public.live_pulses', 'sitzungen');
select public.live_watch('public.live_pulse_questions', 'sitzungen');
select public.live_watch('public.live_pulse_done', 'sitzungen');
select public.live_watch('public.live_pulse_values', 'sitzungen');
select public.live_watch('public.live_pulse_results', 'sitzungen');
