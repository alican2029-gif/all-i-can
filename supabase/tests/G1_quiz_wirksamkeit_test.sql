-- Verhaltenstests Phase C 4d-2 (Quiz als Wirksamkeitsnachweis). Läuft nach F9.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_MELD  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'
\set AS_SRV   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
insert into public.employees (org_id, first_name, last_name, team, start_date, created_by)
  select :'org_a', 'Test', 'WK-' || g, 'WK', current_date - 100, 'Test' from generate_series(1, 5) g;
select array_agg(id order by last_name)::text as emps from public.employees where org_id = :'org_a' and last_name like 'WK-%' \gset
insert into public.skills (org_id, name, category, interval_months, teams) values (:'org_a', 'Test WK Unterweisung', (select item_key from public.picklist_items where org_id = :'org_a' and list_key = 'qualiKategorien' and active limit 1), 12, '{}');
select id as sk from public.skills where org_id = :'org_a' and name = 'Test WK Unterweisung' \gset
-- vier Termine: verfehlt, bestanden mit Ausreißer, zwei Personen, ohne Quiz
insert into public.training_sessions (org_id, skill_id, date, time, duration_min, location, trainer, participants, created_by)
  select :'org_a', :'sk', current_date, '08:00', 60, 'Raum ' || g, 'T. Trainer', case when g = 3 then (:'emps'::uuid[])[1:2] else :'emps'::uuid[] end, 'Test' from generate_series(1, 4) g;
insert into public.training_records (org_id, employee_id, skill_id, status, trainer, session_id, created_by)
  select :'org_a', x, :'sk', 'geplant', 'T. Trainer', t.id, 'Test' from public.training_sessions t, unnest(t.participants) x where t.skill_id = :'sk';
select id as t1 from public.training_sessions where skill_id = :'sk' and location = 'Raum 1' \gset
select id as t2 from public.training_sessions where skill_id = :'sk' and location = 'Raum 2' \gset
select id as t3 from public.training_sessions where skill_id = :'sk' and location = 'Raum 3' \gset
select id as t4 from public.training_sessions where skill_id = :'sk' and location = 'Raum 4' \gset

-- Hilfe: Quiz mit n Gästen durchspielen, die ersten p_right antworten richtig
create or replace function public.t_quiz(p_org uuid, p_training uuid, p_tag text, p_guests int, p_right int, p_finish boolean default true, p_threshold int default 80)
returns uuid language plpgsql as $$
declare r jsonb; v_s uuid; v_q uuid; i int; h text;
begin
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}', true);
  r := public.live_quiz_create(p_org, 'WK ' || p_tag, 60, '[{"text":"Frage eins?","options":["richtig","falsch"],"correct":1}]', p_threshold, p_training);
  v_s := (r->>'id')::uuid;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  for i in 1..p_guests loop perform public.live_join(r->>'code', md5(p_tag || i) || md5('x' || p_tag || i)); end loop;
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}', true);
  perform public.live_quiz_start(v_s);
  perform public.live_quiz_open(v_s, 1);
  if not p_finish then return v_s; end if;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  v_q := ((public.live_state(md5(p_tag || 1) || md5('x' || p_tag || 1)))->'quiz'->'current'->>'id')::uuid;
  for i in 1..p_guests loop h := md5(p_tag || i) || md5('x' || p_tag || i); perform public.live_quiz_answer(h, v_q, case when i <= p_right then 1 else 2 end); end loop;
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}', true);
  perform public.live_quiz_close(v_s, 1);
  perform public.live_quiz_finish(v_s);
  return v_s;
end $$;

-- ---------- Verfehlt, abgebrochen, laufend ----------
select public.t_quiz(:ORG_A, :'t1', 'a', 4, 1) as fail \gset
select public.t_quiz(:ORG_A, :'t1', 'b', 3, 0, false) as aborted \gset
:AS_BEAR
select public.t_err($$select public.training_session_complete('$$ || :'t1' || $$', '$$ || :'emps' || $$'::uuid[], true, '')$$, 'läuft noch', 'laufendes Quiz sperrt');
select public.live_session_end(:'aborted');
select public.t_err($$select public.training_session_complete('$$ || :'t1' || $$', '$$ || :'emps' || $$'::uuid[], true, '')$$, 'maßgeblichen Versuch', 'mit Quiz nie ohne Auswahl');
select public.t_err($$select public.training_session_complete_quiz('$$ || :'t1' || $$', '$$ || :'emps' || $$'::uuid[], true, '', '$$ || :'aborted' || $$', 'Vorführung an der Anlage')$$, 'abgebrochene', 'abgebrochen ist kein Nachweis');
select public.t_err($$select public.training_session_complete_quiz('$$ || :'t1' || $$', '$$ || :'emps' || $$'::uuid[], true, '', '$$ || :'fail' || $$')$$, 'Begründung', 'verfehlt ohne Begründung');
select public.t_err($$select public.training_session_complete_quiz('$$ || :'t1' || $$', '$$ || :'emps' || $$'::uuid[], true, '', '$$ || :'fail' || $$', '   kurz   ')$$, 'Begründung', 'zu kurz');
select public.t_err($$select public.training_session_complete_quiz('$$ || :'t2' || $$', '$$ || :'emps' || $$'::uuid[], true, '', '$$ || :'fail' || $$', 'Vorführung an der Anlage')$$, 'nicht zu diesem Termin', 'fremder Versuch');
select public.t_err($$update public.training_sessions set status = 'durchgefuehrt' where id = '$$ || :'t1' || $$'$$, 'nur über', 'kein direkter Abschluss');
select public.t_err($$update public.training_records set status = 'geschult', trained_at = current_date, effective = true where session_id = '$$ || :'t1' || $$'$$, 'nur beim Abschluss', 'keine direkten Nachweise');
select public.t_err($$select * from public.training_effectiveness$$, 'permission denied', 'kein Direktzugriff');
:AS_MELD
select public.t_err($$select public.training_session_complete_quiz('$$ || :'t1' || $$', '$$ || :'emps' || $$'::uuid[], true, '', '$$ || :'fail' || $$', 'Vorführung an der Anlage')$$, 'keine Berechtigung', '„Begrenzt“ schließt nicht ab');
:AS_FREMD
select public.t_err($$select public.training_quiz_overview('$$ || :'t1' || $$')$$, 'keine Berechtigung', 'fremde Firma liest nichts');
:AS_ANON
select public.t_err($$select public.training_quiz_overview('$$ || :'t1' || $$')$$, 'permission denied', 'anon liest nichts');
select public.t_err($$select public.training_session_complete_quiz('$$ || :'t1' || $$', '{}', true, '', gen_random_uuid())$$, 'permission denied', 'anon schließt nicht ab');
:AS_BEAR
select public.t_ok((public.training_session_complete_quiz(:'t1', :'emps'::uuid[], true, '', :'fail', 'Praktische Vorführung nachgeholt')->>'trained')::int = 5, 'verfehlt mit Begründung');
select public.training_quiz_overview(:'t1') as o \gset
select public.t_ok(jsonb_array_length(:'o'::jsonb->'attempts') = 2 and :'o'::jsonb->'attempts' @> '[{"phase":"abgebrochen","result":null},{"phase":"ergebnis","intact":true}]', 'alle Versuche im Verlauf');
select public.t_ok(:'o'::jsonb->'confirmation' @> ('{"quizSessionId":"' || :'fail' || '","attended":5,"participants":4,"passed":false,"reason":"Praktische Vorführung nachgeholt"}')::jsonb, 'Nachweis verweist auf den Versuch');
select public.t_ok(position('nickname' in :'o') = 0 and position('participant_id' in :'o') = 0, 'ohne Personenbezug');
select public.t_err($$update public.training_sessions set status = 'geplant' where id = '$$ || :'t1' || $$'$$, 'bleibt durchgeführt', 'Abschluss fest');
:OP
select public.t_err($$update public.training_effectiveness set reason = 'nachträglich geändert' where session_id = '$$ || :'t1' || $$'$$, 'unveränderlich', 'Verknüpfung eingefroren');
select public.t_err($$delete from public.training_effectiveness$$, 'Löschen ist nicht erlaubt', 'nie löschen');

-- ---------- Bestanden mit Ausreißer und geringer Beteiligung ----------
select public.t_quiz(:ORG_A, :'t2', 'c', 3, 2, true, 60) as pass \gset
:AS_BEAR
select public.t_ok((public.training_session_complete_quiz(:'t2', :'emps'::uuid[], true, '', :'pass')->>'trained')::int = 5, 'bestanden ohne Begründung');
:OP
select public.t_ok(exists (select 1 from public.audit_log where entity_id = :'t2' and text like 'Wirksamkeit bestätigt mit Quiz%erreicht, 1 einzeln unter Ziel, geringe Beteiligung (3 von 5 Anwesenden)'), 'Hinweise im Audit');
select public.t_ok(exists (select 1 from public.audit_log where entity_id = :'t1' and text like '%verfehlt%Begründung: Praktische Vorführung nachgeholt'), 'Begründung im Audit');

-- ---------- Zwei Personen, ohne Quiz, Quiz nach Abschluss ----------
select public.t_quiz(:ORG_A, :'t3', 'd', 3, 0) as small \gset
:AS_BEAR
select public.t_ok((public.training_session_complete(:'t3', (:'emps'::uuid[])[1:2], true, 'Vorführung')->>'trained')::int = 2, '1–2 Personen: wie bisher');
select r->>'id' as late, r->>'code' as late_code from (select public.live_quiz_create(:ORG_A, 'WK spät', 60, '[{"text":"Frage eins?","options":["a","b"],"correct":1}]', 80, :'t4') as r) x \gset
:AS_SRV
select public.live_join(:'late_code', md5('late' || g) || md5('y' || g)) from generate_series(1, 3) g;
:AS_BEAR
select public.t_ok((public.training_session_complete(:'t4', :'emps'::uuid[], true, '')->>'trained')::int = 5, 'ohne ausgewertetes Quiz: wie bisher');
select public.t_err($$select public.live_quiz_start('$$ || :'late' || $$')$$, 'bereits abgeschlossen', 'kein Quiz nach Abschluss');
select public.live_session_end(:'late');
:OP
drop function public.t_quiz(uuid, uuid, text, int, int, boolean, int);
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select public.t_ok(not exists (select 1 from pg_proc where proname in ('training_session_complete', 'training_session_complete_quiz', 'training_quiz_overview', 'training_effectiveness_guard', 'training_done_guard', 'training_record_done_guard', 'live_quiz_training_open')
  and (has_function_privilege('anon', oid, 'execute') or not coalesce(proconfig::text, '') like '%search_path=public, pg_temp%')), 'fester search_path, kein anon');
select 'Alle Tests bestanden (4d-2 Wirksamkeit)';
