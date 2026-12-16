-- Verhaltenstests 7d-1 (Firma deaktivieren: nur Betreiber, Status-CHECK, ein Audit-Eintrag je Wechsel, Sperre für Mitglieder/Tablets/Gäste, Reaktivieren).
-- Läuft nach O1. Legt eine eigene Firma an (die Test-Firmen bleiben unberührt) und macht alles am Ende wieder aktiv.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'
\set AS_SRV   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
select md5('7d-1') || md5('a') as g1, md5('7d-2') || md5('b') as g2, md5('7d-3') || md5('c') as g3, md5('7d-4') || md5('d') as g4,
       md5('7d-5') || md5('e') as g5, md5('7d-6') || md5('f') as g6, md5('7d-7') || md5('g') as q1, md5('7d-8') || md5('h') as q2,
       md5('7d-9') || md5('i') as p1, md5('7d-10') || md5('j') as p2, md5('7d-11') || md5('k') as z1, md5('7d-12') || md5('l') as z2,
       md5('7d-13') || md5('m') as z3, md5('7d-14') || md5('n') as z4, md5('7d-15') || md5('o') as u1, md5('7d-16') || md5('p') as u2 \gset

-- ---------- 1. Nur der Betreiber ----------
:AS_HOST
select public.t_err($$select public.org_deactivate('$$ || :'org_a' || $$', 'Host darf das nicht tun')$$, 'permission denied', 'Host (authenticated) ruft org_deactivate nicht auf');
select public.t_err($$select public.org_reactivate('$$ || :'org_a' || $$', 'Host darf das nicht tun')$$, 'permission denied', 'Host ruft org_reactivate nicht auf');
select public.t_err($$update public.organizations set active = false where id = '$$ || :'org_a' || $$'$$, 'nur der Betreiber', 'Host ändert active nicht direkt');
:AS_ANON
select public.t_err($$select public.org_deactivate('$$ || :'org_a' || $$', 'anon darf das nicht tun')$$, 'permission denied', 'anon ruft org_deactivate nicht auf');
select public.t_err($$select * from public.my_blocked_orgs()$$, 'permission denied', 'anon sieht keine blockierten Firmen');
:AS_SRV
select public.t_err($$select public.org_deactivate('$$ || :'org_a' || $$', 'kurz')$$, 'Grund', 'Grund unter 10 Zeichen abgelehnt');
select public.t_err($$select public.org_deactivate(gen_random_uuid(), 'Firma gibt es nicht wirklich')$$, 'nicht gefunden', 'unbekannte Firma');
select public.t_err($$select public.org_reactivate('$$ || :'org_a' || $$', 'Firma ist doch schon aktiv')$$, 'bereits aktiv', 'aktive Firma lässt sich nicht „reaktivieren“');

-- ---------- 2. Eigene Firma mit Host, Bearbeiter und Gästen vorbereiten ----------
:OP
select public.org_create('Test 7d GmbH', 'test-7d', '00000000-0000-0000-0000-0000000000a1', 'Host', 'Sieben', 'HQ', 'Hauptstandort') as org_d \gset
\set ORG_D '''':org_d''''
-- Bearbeiter in der Test-Firma, damit Live-Sitzungen entstehen können
insert into public.memberships (org_id, user_id, level, first_name, last_name, active) values (:'org_d', '00000000-0000-0000-0000-0000000000a4', 'bearbeiten', 'Bea', 'Arbeiter', true);
select public.t_ok((select active and deactivated_at is null and deactivated_reason is null from public.organizations where id = :'org_d'), 'neue Firma: aktiv, Felder leer');

:AS_BEAR
select r->>'id' as s_board, r->>'code' as c_board from (select public.live_board_create(:ORG_D, 'Board 7d', 60, array['A','B'], 3) as r) x \gset
select r->>'id' as s_board2, r->>'code' as c_board2 from (select public.live_board_create(:ORG_D, 'Board 7d Punkte', 60, array['A','B'], 3) as r) x \gset
select r->>'id' as s_qa, r->>'code' as c_qa from (select public.live_qa_create(:ORG_D, 'Fragen 7d') as r) x \gset
select r->>'id' as s_qa2, r->>'code' as c_qa2 from (select public.live_qa_create(:ORG_D, 'Fragen 7d ohne Freigabe', 60, false) as r) x \gset
select r->>'id' as s_pulse, r->>'code' as c_pulse from (select public.live_pulse_create(:ORG_D, 'Puls 7d', 60,
  '[{"text":"Die Pausen sind gut geregelt","low":"nein","high":"ja"}]') as r) x \gset
select r->>'id' as s_quiz, r->>'code' as c_quiz from (select public.live_quiz_create(:ORG_D, 'Quiz 7d', 60,
  '[{"text":"Wo ist der Sammelplatz?","options":["Hof","Kantine","Lager"],"correct":1},{"text":"Wer darf den Kran bedienen?","options":["Alle","Unterwiesene"],"correct":2}]') as r) x \gset
:AS_SRV
select public.live_join(:'c_board', :'g1') \gset
select public.live_join(:'c_board', :'g2') \gset
select public.live_join(:'c_board2', :'g3') \gset
select public.live_join(:'c_board2', :'g4') \gset
select public.live_join(:'c_qa2', :'u1') \gset
select public.live_join(:'c_qa2', :'u2') \gset
select public.live_join(:'c_qa', :'q1') \gset
select public.live_join(:'c_qa', :'q2') \gset
select public.live_join(:'c_pulse', :'p1') \gset
select public.live_join(:'c_quiz', :'z1') \gset
select public.live_join(:'c_quiz', :'z2') \gset
select public.live_join(:'c_quiz', :'z3') \gset
select public.live_join(:'c_quiz', :'z4') \gset
select public.live_join(:'c_pulse', :'p2') \gset
-- Vorher funktioniert alles („ok“): Basis für den Vergleich nach der Sperre
select (public.live_card_add(:'g1', 1, 'Karte vor der Sperre'))->>'result' as r_card \gset
select public.t_ok(:'r_card' = 'ok', 'vorher: Karte anlegen ok');
:OP
select id as card1 from public.live_cards where session_id = :'s_board' limit 1 \gset
:AS_SRV
select public.t_ok((public.live_card_add(:'g3', 1, 'Karte für die Punkte'))->>'result' = 'ok', 'vorher: Karte im zweiten Board ok');
:OP
select id as card2 from public.live_cards where session_id = :'s_board2' limit 1 \gset
:AS_BEAR
select public.live_board_advance(:'s_board2', 'aufgedeckt') as ph1 \gset
select public.live_board_advance(:'s_board2', 'punkte') as ph2 \gset
:AS_SRV
select public.t_ok((public.live_vote(:'g4', :'card2', true))->>'result' = 'ok', 'vorher: Punkt auf fremde Karte ok');
select public.t_ok((public.live_question_add(:'q1', 'Frage vor der Sperre eins'))->>'result' = 'ok', 'vorher: Frage ok');
select public.t_ok((public.live_question_add(:'u1', 'Offene Frage ohne Freigabe'))->>'result' = 'ok', 'vorher: Frage ohne Freigabe ok');
:OP
select id as qq2 from public.live_questions where session_id = :'s_qa2' limit 1 \gset
:AS_SRV
select public.t_ok((public.live_question_vote(:'u2', :'qq2', true))->>'result' = 'ok', 'vorher: Stimme auf Frage ok');
select public.t_ok((public.live_pulse_submit(:'p1', '[4]'))->>'result' = 'ok', 'vorher: Puls-Abgabe ok');
:AS_BEAR
select public.live_quiz_start(:'s_quiz') is not null as started \gset
select public.live_quiz_open(:'s_quiz', 1) is not null as opened \gset
:OP
select id as qq1 from public.live_quiz_questions where session_id = :'s_quiz' order by no limit 1 \gset
:AS_SRV
select public.t_ok((public.live_state(:'g1'))->>'state' = 'offen', 'vorher: Gast-Zustand offen');

-- ---------- 3. Deaktivieren ----------
:OP
select count(*) as n_audit0 from public.audit_log where org_id = :'org_d' \gset
:AS_SRV
select public.org_deactivate(:'org_d', '  Test der Stilllegung 7d-1  ');
:OP
select public.t_ok((select not active and deactivated_at is not null and deactivated_reason = 'Test der Stilllegung 7d-1' from public.organizations where id = :'org_d'), 'Status: inaktiv, Zeitstempel, Grund getrimmt');
select public.t_ok((select count(*) = 1 from public.audit_log where org_id = :'org_d' and entity_type = 'org' and action = 'status'), 'genau ein Audit-Eintrag „status“');
select public.t_ok((select count(*) from public.audit_log where org_id = :'org_d') = :n_audit0 + 1, 'sonst kein weiterer Eintrag (kein Doppel durch audit_row)');
select public.t_ok((select text = 'Firma deaktiviert: Test der Stilllegung 7d-1' and changes->'active' = '{"old": true, "new": false}'::jsonb
                      and changes->'reason'->>'given' = 'Test der Stilllegung 7d-1' from public.audit_log where org_id = :'org_d' and entity_type = 'org' and action = 'status'), 'Eintrag mit Grund und Zustand alt/neu');
select public.t_ok((select ok from public.audit_verify(:'org_d')), 'Kette gültig');
:AS_SRV
select public.t_err($$select public.org_deactivate('$$ || :'org_d' || $$', 'Zweites Mal geht nicht')$$, 'bereits deaktiviert', 'zweites Deaktivieren abgelehnt');
:OP
select public.t_err($$update public.organizations set active = true where id = '$$ || :'org_d' || $$'$$, 'org_deactivate/org_reactivate', 'direktes Reaktivieren (auch als Betreiber) gesperrt');
select public.t_err($$update public.organizations set deactivated_reason = 'nachträglich umgeschrieben' where id = '$$ || :'org_d' || $$'$$, 'org_deactivate/org_reactivate', 'Grund nachträglich nicht änderbar');
select public.t_err($$update public.organizations set active = false, deactivated_at = null, deactivated_reason = null where slug = 'muster-fertigung'$$, 'org_deactivate/org_reactivate', 'kein Umgehen über direkte Updates');
select public.t_ok((select active from public.organizations where slug = 'muster-fertigung'), 'andere Firmen unberührt');
select public.t_err($$delete from public.organizations where slug = 'test-7d'$$, 'Löschen ist nicht erlaubt', 'Firma nie löschbar');

-- ---------- 4. Sperre für Personen ----------
:AS_HOST
select public.t_ok(not public.is_member(:ORG_D) and not public.can_admin(:ORG_D) and not public.can_read(:ORG_D), 'Host: kein Zugriff mehr (is_member/can_admin/can_read)');
select public.t_ok(not exists (select 1 from public.my_orgs() where org_id = :'org_d'), 'Firma nicht mehr in my_orgs');
select public.t_ok(exists (select 1 from public.my_blocked_orgs() where org_id = :'org_d' and name = 'Test 7d GmbH' and deactivated_at is not null), 'Firma in my_blocked_orgs (Name + Datum)');
select public.t_ok(not exists (select 1 from public.organizations where id = :'org_d') and not exists (select 1 from public.audit_log where org_id = :'org_d'), 'Host sieht Firma und Audit-Trail nicht mehr (RLS)');
select public.t_err($$select public.live_qa_create('$$ || :'org_d' || $$', 'Nach der Sperre')$$, 'Bearbeiten|nicht gefunden|Berechtigung|Zugriff', 'Host legt nichts mehr an');
:AS_BEAR
select public.t_ok(not public.can_edit(:ORG_D) and not public.area_allowed(:ORG_D, 'fehler'), 'Bearbeiter: kein Zugriff mehr');
:AS_FREMD
select public.t_ok(not exists (select 1 from public.my_blocked_orgs()), 'Fremde sehen keine blockierten Firmen');

-- ---------- 5. Gäste: jede Gast-Funktion ----------
:AS_SRV
select public.t_ok((public.live_join(:'c_board', md5('neu1')))->>'result' = 'ungueltig', 'Beitritt Board nach Sperre: ungültig');
select public.t_ok((public.live_join(:'c_qa', md5('neu2')))->>'result' = 'ungueltig', 'Beitritt Q&A nach Sperre: ungültig');
select public.t_ok((public.live_join(:'c_pulse', md5('neu3')))->>'result' = 'ungueltig', 'Beitritt Puls nach Sperre: ungültig');
select public.t_ok((public.live_join(:'c_quiz', md5('neu4')))->>'result' = 'ungueltig', 'Beitritt Quiz nach Sperre: ungültig');
select public.t_ok((public.live_state(:'g1'))->>'state' <> 'offen', 'Gast-Zustand (live_state) nicht mehr offen');
select public.t_ok((public.live_card_add(:'g1', 1, 'Karte nach der Sperre'))->>'result' <> 'ok', 'Karte anlegen gesperrt');
select public.t_ok((public.live_card_withdraw(:'g1', :'card1'))->>'result' <> 'ok', 'Karte zurückziehen gesperrt (Sammelphase)');
select public.t_ok((public.live_vote(:'g4', :'card2', false))->>'result' <> 'ok', 'Punkt zurücknehmen gesperrt');
select public.t_ok((public.live_question_add(:'q1', 'Frage nach der Sperre'))->>'result' <> 'ok', 'Frage stellen gesperrt');
select public.t_ok((public.live_question_withdraw(:'u1', :'qq2'))->>'result' <> 'ok', 'Frage zurückziehen gesperrt');
select public.t_ok((public.live_question_vote(:'u2', :'qq2', false))->>'result' <> 'ok', 'Frage bewerten gesperrt');
select public.t_ok((public.live_pulse_submit(:'p2', '[3]'))->>'result' <> 'ok', 'Puls-Abgabe gesperrt');
select public.t_ok((public.live_quiz_answer(:'z1', :'qq1', 1))->>'result' <> 'ok', 'Quiz-Antwort gesperrt');
:OP
select public.t_ok((select count(*) = 0 from public.live_cards where session_id = :'s_board' and text like '%nach der Sperre%')
               and (select count(*) = 0 from public.live_questions where session_id = :'s_qa' and text like '%nach der Sperre%'), 'nach der Sperre ist nichts Neues gespeichert');
select public.t_ok((select count(*) = 4 from public.live_participants where session_id = :'s_quiz'), 'keine neuen Teilnehmer nach der Sperre');
:AS_SRV
select public.live_leave(:'g1');   -- Austreten darf nie scheitern

-- ---------- 6. Tablet-Kopplung ----------
:OP
select public.t_ok(public.device_pair_claim(repeat('Z', 8)) is null, 'Kopplung: unbekannter Code → null');   -- als Betreiber (postgres) aufrufbar

-- ---------- 7. Reaktivieren ----------
select public.org_reactivate(:'org_d', 'Versehentlich stillgelegt, Test');
select public.t_ok((select active and deactivated_at is null and deactivated_reason is null from public.organizations where id = :'org_d'), 'reaktiviert: aktiv, beide Felder wieder NULL');
select public.t_ok((select count(*) = 2 from public.audit_log where org_id = :'org_d' and entity_type = 'org' and action = 'status'), 'jetzt zwei Status-Einträge, einer je Wechsel');
select public.t_ok((select text = 'Firma wieder aktiviert: Versehentlich stillgelegt, Test' and changes->'active' = '{"old": false, "new": true}'::jsonb
                      and changes->'reason'->>'old' = 'Test der Stilllegung 7d-1' from public.audit_log where org_id = :'org_d' and entity_type = 'org' and action = 'status' order by id desc limit 1), 'Reaktivierung mit Grund, alter Grund bleibt im Eintrag');
select public.t_ok((select ok from public.audit_verify(:'org_d')), 'Kette weiter gültig');
select public.t_err($$select public.org_reactivate('$$ || :'org_d' || $$', 'Nochmals aktivieren')$$, 'bereits aktiv', 'zweites Reaktivieren abgelehnt');
:AS_HOST
select public.t_ok(public.is_member(:ORG_D) and public.can_admin(:ORG_D), 'Host hat wieder Zugriff');
select public.t_ok(exists (select 1 from public.my_orgs() where org_id = :'org_d') and not exists (select 1 from public.my_blocked_orgs()), 'wieder in my_orgs, keine blockierten Firmen');
:AS_SRV
select public.t_ok((public.live_state(:'g2'))->>'state' = 'offen', 'Gast-Zustand nach Reaktivierung wieder offen (nichts verloren)');

-- ---------- 8. Rechte-Katalog ----------
:OP
select public.t_ok((select count(*) = 0 from information_schema.routine_privileges where routine_schema = 'public' and routine_name in ('org_deactivate', 'org_reactivate', 'organizations_status_guard', 'organizations_status_audit') and grantee in ('anon', 'authenticated', 'PUBLIC')),
                   'org_deactivate/org_reactivate/Trigger: kein Zugriff für anon, authenticated, PUBLIC');
select public.t_ok((select bool_and(p.prosecdef and exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')) from pg_proc p where p.proname in ('org_deactivate', 'org_reactivate', 'my_blocked_orgs', 'organizations_status_audit', 'device_pair_claim') and p.pronamespace = 'public'::regnamespace), 'security definer mit festem search_path');
select public.t_ok((select count(*) = 1 from pg_constraint where conname = 'organizations_status_check' and conrelid = 'public.organizations'::regclass), 'CHECK organizations_status_check vorhanden');
select 'Alle Tests bestanden (7d-1)';
