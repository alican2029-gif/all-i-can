-- Verhaltenstests Phase C 4d-1 (Live-Quiz). Läuft nach F8.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_MELD  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_TAB   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000d5b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'
\set AS_SRV   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
select md5('4d1-1') || md5('a') as g1, md5('4d1-2') || md5('b') as g2, md5('4d1-3') || md5('c') as g3, md5('4d1-4') || md5('d') as g4, md5('4d1-5') || md5('e') as g5 \gset
insert into public.employees (org_id, first_name, last_name, team, start_date, created_by) values (:'org_a', 'Test', 'Quiz-Person', 'Q', current_date - 100, 'Test');
select id as emp from public.employees where org_id = :'org_a' and last_name = 'Quiz-Person' \gset
insert into public.skills (org_id, name, category, interval_months, teams) values (:'org_a', 'Test Quiz Unterweisung', (select item_key from public.picklist_items where org_id = :'org_a' and list_key = 'qualiKategorien' and active limit 1), 12, '{}');
select id as sk from public.skills where org_id = :'org_a' and name = 'Test Quiz Unterweisung' \gset
insert into public.training_sessions (org_id, skill_id, date, time, duration_min, location, trainer, participants, created_by)
  values (:'org_a', :'sk', current_date, '08:00', 60, 'Raum 1', 'T. Trainer', array[:'emp']::uuid[], 'Test');
select id as t1 from public.training_sessions where org_id = :'org_a' and skill_id = :'sk' \gset
select '[{"text":"Wo ist der Sammelplatz?","options":["Hof","Kantine","Lager"],"correct":1},{"text":"Wer darf den Kran bedienen?","options":["Alle","Unterwiesene"],"correct":2}]' as q \gset

-- ---------- Anlegen ----------
:AS_MELD
select public.t_err($$select public.live_quiz_create('$$ || :'org_a' || $$', 'Quiz', 60, '$$ || :'q' || $$')$$, 'Bearbeiten', '„Begrenzt“ legt kein Quiz an');
:AS_TAB
select public.t_err($$select public.live_quiz_create('$$ || :'org_a' || $$', 'Quiz', 60, '$$ || :'q' || $$')$$, 'Bearbeiten', 'Tablet legt kein Quiz an');
:AS_ANON
select public.t_err($$select public.live_quiz_create('$$ || :'org_a' || $$', 'Quiz', 60, '$$ || :'q' || $$')$$, 'permission denied', 'anon legt kein Quiz an');
:AS_FREMD
select public.t_err($$select public.live_quiz_create('$$ || :'org_a' || $$', 'Quiz', 60, '$$ || :'q' || $$')$$, 'Bearbeiten', 'fremde Firma');
:AS_BEAR
select public.t_err($$select public.live_quiz_create('$$ || :'org_a' || $$', 'Quiz', 60, '[]')$$, '1 bis 20', 'ohne Frage');
select public.t_err($$select public.live_quiz_create('$$ || :'org_a' || $$', 'Quiz', 60, '$$ || :'q' || $$', 49)$$, '50 bis 100', 'Zielquote zu klein');
select public.t_err($$select public.live_quiz_create('$$ || :'org_a' || $$', 'Quiz', 60, '$$ || :'q' || $$', 101)$$, '50 bis 100', 'Zielquote zu groß');
select public.t_err($$select public.live_quiz_create('$$ || :'org_a' || $$', 'Quiz', 60, '[{"text":"Frage eins?","options":["A"],"correct":1}]')$$, '2 bis 4', 'eine Antwort');
select public.t_err($$select public.live_quiz_create('$$ || :'org_a' || $$', 'Quiz', 60, '[{"text":"Frage eins?","options":["A","a"],"correct":1}]')$$, 'doppelt', 'Antwort doppelt');
select public.t_err($$select public.live_quiz_create('$$ || :'org_a' || $$', 'Quiz', 60, '[{"text":"Frage eins?","options":["A","B"],"correct":3}]')$$, 'richtige', 'richtige Antwort fehlt');
select public.t_err($$select public.live_quiz_create('$$ || :'org_a' || $$', 'Quiz', 60, '[{"text":"Frage eins?","options":["A","B"]}]')$$, 'richtige', 'ohne richtige Antwort');
select public.t_err($$select public.live_quiz_create('$$ || :'org_a' || $$', 'Quiz', 60, '$$ || :'q' || $$', 80, gen_random_uuid())$$, 'Schulungstermin', 'fremder Termin');
select r->>'id' as s, r->>'code' as code from (select public.live_quiz_create(:ORG_A, 'Sicherheit', 60, :'q', 80, :'t1') as r) x \gset
select public.t_ok((select kind = 'quiz' from public.live_sessions where id = :'s'), 'Sitzungsart quiz');
select public.t_ok(public.live_quiz_view(:'s') @> '{"phase":"bereit","threshold":80,"total":2,"attempt":1,"current":null,"result":null}', 'bereit');
select public.t_ok(position('Sammelplatz' in public.live_quiz_view(:'s')::text) = 0, 'Moderation (Beamer) sieht keine Frage vor dem Öffnen');

-- ---------- Kein Direktzugriff ----------
select public.t_err($$select * from public.live_quizzes$$, 'permission denied', 'Quiz nur über Funktionen');
select public.t_err($$select * from public.live_quiz_questions$$, 'permission denied', 'richtige Antworten nie direkt lesbar');
select public.t_err($$select * from public.live_quiz_answers$$, 'permission denied', 'Antworten nie direkt lesbar');
select public.t_err($$select public.live_quiz_json('$$ || :'s' || $$', null)$$, 'permission denied', 'interne Sicht gesperrt');
select public.t_err($$select public.live_quiz_answer(repeat('a', 64), gen_random_uuid(), 1)$$, 'permission denied', 'Angemeldete rufen keine Gast-Funktion');
select public.t_err($$select public.live_quiz_template('$$ || :'s' || $$')$$, 'nach dem Ende', 'keine Vorlage aus offener Sitzung');
:AS_ANON
select public.t_err($$select * from public.live_quiz_questions$$, 'permission denied', 'anon liest keine Fragen');
select public.t_err($$select public.live_quiz_answer(repeat('a', 64), gen_random_uuid(), 1)$$, 'permission denied', 'anon antwortet nicht');
select public.t_err($$select public.live_quiz_view('$$ || :'s' || $$')$$, 'permission denied', 'anon sieht kein Quiz');
select public.t_err($$select public.live_quiz_start('$$ || :'s' || $$')$$, 'permission denied', 'anon startet nicht');
:AS_FREMD
select public.t_err($$select public.live_quiz_view('$$ || :'s' || $$')$$, 'nicht gefunden', 'fremde Firma sieht nichts');
select public.t_err($$select public.live_quiz_start('$$ || :'s' || $$')$$, 'nicht gefunden', 'fremde Firma startet nicht');

-- ---------- Start ----------
:AS_SRV
select public.live_join(:'code', :'g1') \gset
select public.live_join(:'code', :'g2') \gset
:AS_BEAR
select public.t_err($$select public.live_quiz_start('$$ || :'s' || $$')$$, 'ab 3', 'zwei reichen nicht');
select public.t_err($$select public.live_quiz_open('$$ || :'s' || $$', 1)$$, 'starten', 'vor dem Start keine Frage');
:AS_SRV
select public.live_join(:'code', :'g3') \gset
select public.live_join(:'code', :'g4') \gset
select public.live_join(:'code', :'g5') \gset
select public.live_leave(:'g4');   -- vor dem Start ausgetreten
:OP
select id as p5 from public.live_participants where token_hash = :'g5' \gset
:AS_BEAR
select public.live_participant_remove(:'p5');   -- vor dem Start entfernt
select public.t_ok(public.live_quiz_start(:'s') = 3, 'Nenner: nur wer beim Start dabei ist');
select public.t_ok(public.live_quiz_start(:'s') = 3, 'doppelter Start ändert nichts');
select public.t_ok((select join_locked from public.live_sessions where id = :'s'), 'Beitritt gesperrt');
select public.t_err($$select public.live_session_set_join_lock('$$ || :'s' || $$', false)$$, 'bleibt der Beitritt gesperrt', 'Sperre nicht lösbar');
:OP
select id as p3 from public.live_participants where token_hash = :'g3' \gset
:AS_BEAR
select public.t_err($$select public.live_participant_remove('$$ || :'p3' || $$')$$, 'niemand mehr entfernt', 'nach dem Start niemand entfernen');
:AS_SRV
select public.t_ok((public.live_join(:'code', md5('4d1-6') || md5('f')))->>'result' = 'gesperrt', 'kein Beitritt nach dem Start');
select public.t_ok(public.live_state(:'g1')->>'state' = 'offen' and public.live_state(:'g1')->'quiz'->>'phase' = 'laeuft', 'Neuladen mit Token: weiter dabei');

-- ---------- Fragen ----------
:AS_BEAR
select public.t_err($$select public.live_quiz_open('$$ || :'s' || $$', 2)$$, 'Reihe nach', 'nicht überspringen');
select public.t_err($$select public.live_quiz_close('$$ || :'s' || $$', 1)$$, 'nicht geöffnet', 'erst öffnen');
select public.live_quiz_open(:'s', 1);
select public.live_quiz_open(:'s', 1);
select public.t_err($$select public.live_quiz_open('$$ || :'s' || $$', 2)$$, 'Reihe nach', 'erst schließen');
:AS_SRV
select public.live_state(:'g1')->'quiz' as v \gset
select public.t_ok(:'v'::jsonb->'current' ? 'text' and not :'v'::jsonb->'current' ?| array['correct', 'counts', 'answered'] and position('Kran' in :'v') = 0 and position('"correct"' in :'v') = 0, 'offen: ohne Lösung, ohne spätere Fragen');
select :'v'::jsonb->'current'->>'id' as f1 \gset
select public.t_ok((public.live_quiz_answer(:'g1', :'f1', 1))->>'result' = 'ok', 'Antwort angenommen');
select public.t_ok((public.live_quiz_answer(:'g1', :'f1', 1))->>'result' = 'ok', 'gleiche Antwort erneut: ok');
select public.t_ok((public.live_quiz_answer(:'g1', :'f1', 2))->>'result' = 'schon', 'nicht änderbar');
select public.t_ok((public.live_quiz_answer(:'g2', :'f1', 4))->>'result' = 'ungueltig', 'Antwort gibt es nicht');
select public.t_ok((public.live_quiz_answer(:'g2', :'f1', 2))->>'result' = 'ok', 'zweite Antwort');
select public.t_ok((public.live_quiz_answer(repeat('9', 64), :'f1', 1))->>'result' = 'beendet', 'unbekanntes Token');
select public.t_ok((public.live_quiz_answer(:'g4', :'f1', 1))->>'result' = 'beendet', 'Ausgetretene antworten nicht');
select public.t_ok((public.live_quiz_answer(:'g1', gen_random_uuid(), 1))->>'result' = 'phase', 'fremde Frage');
select public.t_ok(public.live_state(:'g1')->'quiz'->'current'->>'mine' = '1', 'eigene Antwort sichtbar');
:AS_BEAR
select public.live_quiz_view(:'s') as m \gset
select public.t_ok(:'m'::jsonb->'current'->>'answered' = '2' and :'m'::jsonb->>'participants' = '3', '2 von 3 haben geantwortet');
select public.t_ok(not :'m'::jsonb->'current' ?| array['correct', 'counts'] and position('"correct"' in :'m') = 0, 'Beamer: ohne Lösung und Verteilung');
select public.t_err($$select public.live_quiz_finish('$$ || :'s' || $$')$$, 'alle Fragen', 'nicht vorzeitig auswerten');
select public.live_quiz_close(:'s', 1);
select public.t_ok(public.live_quiz_view(:'s')->'current' @> '{"open":false,"correct":1,"counts":[1,1,0]}', 'geschlossen: Lösung und Verteilung');
:AS_SRV
select public.t_ok((public.live_quiz_answer(:'g3', :'f1', 1))->>'result' = 'phase', 'nach dem Schließen keine Antwort');
select public.t_ok(public.live_state(:'g3')->'quiz'->'current'->>'correct' = '1', 'Gast sieht Lösung erst jetzt');
:AS_BEAR
select public.live_quiz_open(:'s', 2);
:AS_SRV
select public.live_state(:'g1')->'quiz'->'current'->>'id' as f2 \gset
select public.live_quiz_answer(:'g1', :'f2', 2) \gset
select public.live_quiz_answer(:'g2', :'f2', 2) \gset
select public.live_quiz_answer(:'g3', :'f2', 2) \gset
select public.live_leave(:'g3');   -- nach dem Start gegangen: bleibt im Nenner
:AS_BEAR
select public.live_quiz_close(:'s', 2);
select public.live_quiz_finish(:'s') as r \gset
-- richtig: g1 2/2, g2 1/2, g3 1/2 → 4 von 6 = 66,6 %; einzeln ≥ 80 %: 1
select public.t_ok(:'r'::jsonb @> '{"participants":3,"correct":4,"possible":6,"rate":66.6,"passed":false,"personsPassed":1,"attempt":1,"threshold":80}', 'Gesamtauswertung');
select public.t_ok(:'r'::jsonb->'questions'->0 @> '{"counts":[1,1,0],"unanswered":1,"correct":1}', 'Verteilung je Frage');
select public.t_ok(position('participant_id' in :'r') = 0 and position(:'g1' in :'r') = 0, 'ohne Kennungen');
select public.t_ok(public.live_quiz_finish(:'s') = :'r'::jsonb, 'doppelt auswerten ändert nichts');
:OP
select public.t_ok((select result_hash = encode(sha256(convert_to(result::text, 'UTF8')), 'hex') from public.live_quizzes where session_id = :'s'), 'Prüfsumme stimmt');
select set_config('allican.live_op', 'on', false) \gset
select public.t_err($$update public.live_quizzes set result = '{}' where session_id = '$$ || :'s' || $$'$$, 'unveränderlich', 'Ergebnis fest');
select public.t_err($$update public.live_quiz_questions set correct = 2 where session_id = '$$ || :'s' || $$' and no = 1$$, 'unveränderlich', 'Frage fest');
select public.t_err($$update public.live_quiz_answers set option_no = 1 where session_id = '$$ || :'s' || $$'$$, 'unveränderlich', 'Antwort fest');
select set_config('allican.live_op', '', false) \gset
select public.t_err($$update public.live_quizzes set phase = 'bereit' where session_id = '$$ || :'s' || $$'$$, 'nur über die vorgesehenen', 'kein direktes Schreiben');
select public.t_err($$delete from public.live_quiz_answers$$, 'Löschen ist nicht erlaubt', 'Antworten nie löschen');
:AS_SRV
select public.t_ok(public.live_state(:'g1')->'quiz'->>'own' = '2' and public.live_state(:'g2')->'quiz'->>'own' = '1', 'jede Person nur ihr Ergebnis');
select public.t_ok(position('"result"' in public.live_state(:'g1')::text) = 0 and position('"rate"' in public.live_state(:'g1')::text) = 0, 'Gast ohne Gesamtauswertung');

-- ---------- Zweiter Versuch: abgebrochen, bleibt sichtbar ----------
:AS_BEAR
select public.live_session_end(:'s');
select public.t_ok(public.live_quiz_view(:'s')->>'phase' = 'ergebnis', 'Ergebnis bleibt nach dem Ende');
select public.t_ok(jsonb_array_length(public.live_quiz_template(:'s')) = 2, 'Fragen übernehmbar');
select r->>'id' as s2, r->>'code' as code2 from (select public.live_quiz_create(:ORG_A, 'Sicherheit Wiederholung', 60, public.live_quiz_template(:'s'), 70, :'t1') as r) x \gset
select public.t_ok(public.live_quiz_view(:'s2') @> '{"attempt":2,"threshold":70}', 'zweiter Versuch am selben Termin');
:AS_SRV
select public.live_join(:'code2', md5('4d1-7') || md5('g')) \gset
select public.live_join(:'code2', md5('4d1-8') || md5('h')) \gset
select public.live_join(:'code2', md5('4d1-9') || md5('i')) \gset
:AS_BEAR
select public.live_quiz_start(:'s2') \gset
select public.live_session_end(:'s2');
select public.t_ok(public.live_quiz_view(:'s2') @> '{"phase":"abgebrochen","result":null}', 'abgebrochen');
:OP
select public.t_ok((select count(*) = 2 from public.live_quizzes where training_session_id = :'t1'), 'beide Versuche im Verlauf');
select public.t_ok((select count(*) = 2 from public.audit_log where entity_type = 'schulung' and entity_id = :'t1' and text like 'Quiz LIVE-%'), 'Audit am Termin: Ergebnis und Abbruch');
select public.t_ok(exists (select 1 from public.audit_log where entity_id = :'s' and text like 'Quiz beendet: 66,6 %% (Ziel 80 %% verfehlt), 3 Teilnehmende, 1 von 3 einzeln%'), 'Audit mit Quote');
select public.t_ok(not exists (select 1 from public.audit_log where entity_id in (:'s', :'s2', :'t1') and (text like '%Sammelplatz%' or text like '%Kran%')), 'Audit ohne Fragetext');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select public.t_ok(not exists (select 1 from pg_proc where (proname like 'live\_quiz\_%' or proname = 'live_state')
  and (has_function_privilege('anon', oid, 'execute') or not coalesce(proconfig::text, '') like '%search_path=public, pg_temp%')), 'fester search_path, kein anon');
select 'Alle Tests bestanden (4d-1 Live-Quiz)';
