-- Verhaltenstests Phase C 4f (abgelaufene Sitzungen schließen, Demo-Daten Phase C). Läuft nach G2.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_MELD  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_NEU   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'
\set AS_SRV   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
select id as org_n from public.organizations where slug = 'neue-firma' \gset
\set ORG_N '''':org_n''''
select md5('4f-1') || md5('a') as g1, md5('4f-2') || md5('b') as g2, md5('4f-3') || md5('c') as g3, md5('4f-4') || md5('d') as g4,
       md5('4f-5') || md5('e') as g5, md5('4f-6') || md5('f') as g6 \gset

-- ---------- Sitzungen anlegen: Puls (2 Abgaben), Quiz (gestartet, nicht ausgewertet), Q&A, Board, eine noch laufende ----------
:AS_BEAR
select r->>'id' as sp, r->>'code' as cp from (select public.live_pulse_create(:ORG_A, 'T4F Puls abgelaufen', 60,
  '[{"text":"Ich arbeite gern in meinem Team.","low":"trifft gar nicht zu","high":"trifft voll zu","templateKey":"teamklima"}]') as r) x \gset
select r->>'id' as sq, r->>'code' as cq from (select public.live_quiz_create(:ORG_A, 'T4F Quiz abgelaufen', 60,
  '[{"text":"Wo ist der Sammelplatz?","options":["Hof","Kantine"],"correct":1}]') as r) x \gset
select r->>'id' as sa, r->>'code' as ca from (select public.live_qa_create(:ORG_A, 'T4F Q&A abgelaufen', 60, true) as r) x \gset
select r->>'id' as sb from (select public.live_board_create(:ORG_A, 'T4F Board abgelaufen', 60, array['A', 'B'], 3) as r) x \gset
select r->>'id' as sl from (select public.live_session_create(:ORG_A, 'T4F laufend', 60) as r) x \gset
:AS_SRV
select public.live_join(:'cp', :'g1', 'Eins') \gset
select public.live_join(:'cp', :'g2', 'Zwei') \gset
select public.live_join(:'cq', :'g3', 'Eins') \gset
select public.live_join(:'cq', :'g4', 'Zwei') \gset
select public.live_join(:'cq', :'g5', 'Drei') \gset
select public.t_ok((public.live_pulse_submit(:'g1', '[4]'))->>'result' = 'ok' and (public.live_pulse_submit(:'g2', '[2]'))->>'result' = 'ok', 'zwei Puls-Abgaben');
:AS_BEAR
select public.t_ok(public.live_quiz_start(:'sq') = 3, 'Quiz gestartet');

-- ---------- Ablaufzeit in die Vergangenheit (nur die Test-Sitzungen, ohne die laufende) ----------
:OP
select set_config('allican.live_op', 'on', false) \gset
update public.live_sessions set expires_at = now() - interval '1 minute' where id in (:'sp', :'sq', :'sa', :'sb');
select set_config('allican.live_op', '', false) \gset

-- ---------- Rechte ----------
:AS_MELD
select public.t_ok(public.live_sessions_close_expired(:ORG_A) = 0, '„Begrenzt“ schließt nichts (kein Fehler)');
:AS_FREMD
select public.t_ok(public.live_sessions_close_expired(:ORG_A) = 0, 'fremde Firma schließt nichts');
select public.t_err($$select public.live_sessions_close_expired()$$, 'Nur für den Server', 'ohne Firma nur der Server');
:AS_ANON
select public.t_err($$select public.live_sessions_close_expired('$$ || :'org_a' || $$')$$, 'permission denied', 'anon schließt nichts');
:OP
select public.t_ok((select count(*) = 4 from public.live_sessions where id in (:'sp', :'sq', :'sa', :'sb') and status = 'offen'), 'bis hierher noch alle offen');

-- ---------- Schließen ----------
:AS_BEAR
select public.live_sessions_close_expired(:ORG_A) as n \gset
select public.t_ok(:n >= 4, 'mindestens die vier abgelaufenen geschlossen (' || :n || ')');
select public.t_ok(public.live_sessions_close_expired(:ORG_A) = 0, 'zweiter Aufruf ändert nichts');
:OP
select public.t_ok((select count(*) = 4 from public.live_sessions where id in (:'sp', :'sq', :'sa', :'sb') and status = 'beendet' and ended_by = 'System (abgelaufen)'), 'beendet von „System (abgelaufen)“');
select public.t_ok((select status = 'offen' from public.live_sessions where id = :'sl'), 'noch nicht abgelaufene Sitzung bleibt offen');
select public.t_ok(exists (select 1 from public.audit_log where entity_id = :'sp' and text like 'Live-Sitzung abgelaufen und automatisch beendet%'), 'Audit: automatisch beendet');
-- Puls: zu wenig Beteiligung, Zähler genullt, keine Einzelwerte in der Auswertung
select public.t_ok((select participants = 2 and closed_at is not null from public.live_pulses where session_id = :'sp'), 'Puls-Runde geschlossen, 2 Abgaben');
select public.t_ok((select bool_and(not shown) and bool_and(counts is null) and bool_and(mean is null) from public.live_pulse_results where session_id = :'sp'), 'Puls: zu wenig Beteiligung, keine Werte');
select public.t_ok((select bool_and(count_1 + count_2 + count_3 + count_4 + count_5 = 0 and sealed) from public.live_pulse_values where session_id = :'sp'), 'Puls: Zähler 0 und versiegelt');
select public.t_ok(exists (select 1 from public.audit_log where entity_id = :'sp' and text like '%zu wenig Beteiligung%'), 'Audit: zu wenig Beteiligung');
-- Quiz: abgebrochen, nie ausgewertet
select public.t_ok((select phase = 'abgebrochen' and result is null from public.live_quizzes where session_id = :'sq'), 'Quiz abgebrochen, ohne Auswertung');
select public.t_ok(not exists (select 1 from public.training_effectiveness where quiz_session_id = :'sq'), 'kein Wirksamkeitsnachweis');
select public.t_ok(exists (select 1 from public.audit_log where entity_id = :'sq' and text = 'Quiz abgebrochen (ohne Auswertung)'), 'Audit: Quiz abgebrochen');
select public.t_ok(exists (select 1 from public.audit_log where entity_id = :'sa' and text like 'Q&A beendet:%'), 'Audit: Q&A-Zähler');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
-- danach keine Verlängerung und kein Beitritt mehr
:AS_BEAR
select public.t_err($$select public.live_session_extend('$$ || :'sp' || $$', 30)$$, 'beendet', 'beendete Sitzung nicht verlängern');
:AS_SRV
select public.t_ok((public.live_join(:'cp', :'g6', 'Drei'))->>'result' = 'ungueltig', 'kein Beitritt nach dem Schließen');

-- ---------- Server ohne Firma: alle Firmen ----------
:OP
select set_config('allican.live_op', 'on', false) \gset
update public.live_sessions set expires_at = now() - interval '1 minute' where id = :'sl';
select set_config('allican.live_op', '', false) \gset
:AS_SRV
select public.t_ok(public.live_sessions_close_expired() >= 1, 'service_role schließt für alle Firmen');
:OP
select public.t_ok((select status = 'beendet' from public.live_sessions where id = :'sl'), 'auch die zuletzt abgelaufene geschlossen');

-- ---------- Demo-Daten Phase C ----------
:AS_NEU
select public.t_err($$select public.demo_seed_phase_c('$$ || :'org_n' || $$')$$, 'permission denied|Betreiber', 'Demo-Daten Phase C nicht für den Host');
:AS_ANON
select public.t_err($$select public.demo_seed_phase_c('$$ || :'org_n' || $$')$$, 'permission denied', 'nicht für anon');
:AS_SRV
select public.demo_seed_phase_c(:ORG_N) as demo \gset
select public.t_ok((:'demo'::jsonb ?& array['board', 'quiz', 'qa', 'puls', 'puls_klein']), 'alle Teile eingespielt (' || :'demo' || ')');
select public.t_ok(auth.uid() is null and coalesce(current_setting('allican.setup_org', true), '') = '', 'Anmeldung danach wie vorher');
select public.t_ok((public.demo_seed_phase_c(:ORG_N)->>'skipped')::boolean, 'zweiter Lauf ändert nichts');
:OP
select public.t_ok((select count(*) = 5 and bool_and(status = 'beendet') from public.live_sessions where org_id = :ORG_N and title like 'Demo: %'), 'fünf Demo-Sitzungen, alle beendet');
select public.t_ok((select count(*) = 7 from public.live_cards c join public.live_sessions s on s.id = c.session_id where s.org_id = :ORG_N and s.title = 'Demo: Workshop Linie 2')
  and (select count(*) filter (where group_source = 'manuell') >= 1 from public.live_cards c join public.live_sessions s on s.id = c.session_id where s.org_id = :ORG_N and s.title = 'Demo: Workshop Linie 2'), 'Board: 7 Karten, eine Gruppe');
select public.t_ok((select phase = 'ergebnis' and participants = 4 and result is not null from public.live_quizzes q join public.live_sessions s on s.id = q.session_id where s.org_id = :ORG_N and s.title = 'Demo: Quiz Arbeitssicherheit'), 'Quiz ausgewertet');
select public.t_ok((select count(*) = 3 and count(*) filter (where q.status = 'beantwortet') = 1 from public.live_questions q join public.live_sessions s on s.id = q.session_id where s.org_id = :ORG_N and s.title = 'Demo: Fragerunde Schichtleitung'), 'Q&A: drei Fragen, eine beantwortet');
select public.t_ok((select bool_and(shown) and count(*) = 2 from public.live_pulse_results r join public.live_sessions s on s.id = r.session_id where s.org_id = :ORG_N and s.title = 'Demo: Puls Team Montage'), 'Puls: beide Fragen mit Ergebnis (n = 5)');
select public.t_ok((select bool_and(not shown) and count(*) = 1 from public.live_pulse_results r join public.live_sessions s on s.id = r.session_id where s.org_id = :ORG_N and s.title = 'Demo: Puls kleine Runde'), 'Puls kleine Runde: zu wenig Beteiligung');
select public.t_ok(not exists (select 1 from public.live_participants p join public.live_sessions s on s.id = p.session_id where s.org_id = :ORG_N and s.title like 'Demo: %' and p.nickname !~ '^(Eule|Fuchs|Igel|Hase|Marder|Dachs)$'), 'nur erfundene Spitznamen');
select public.t_ok((select ok from public.audit_verify(:ORG_N)), 'Audit-Kette gültig (Demo-Firma)');
select public.t_ok(not has_function_privilege('authenticated', 'public.demo_seed_phase_c(uuid)', 'execute') and not has_function_privilege('anon', 'public.demo_seed_phase_c(uuid)', 'execute'), 'Demo nur Betreiber');
select public.t_ok(has_function_privilege('authenticated', 'public.live_sessions_close_expired(uuid)', 'execute') and not has_function_privilege('anon', 'public.live_sessions_close_expired(uuid)', 'execute'), 'Aufräumen: authenticated ja, anon nein');
select public.t_ok(not exists (select 1 from pg_proc where proname in ('live_sessions_close_expired', 'demo_seed_phase_c')
  and not coalesce(proconfig::text, '') like '%search_path=public, pg_temp%'), 'fester search_path');
select 'Alle Tests bestanden (4f Abschluss Phase C)';
