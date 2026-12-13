-- Verhaltenstests AP B2 (LPA-Durchführung). Läuft nach E1.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_MELD  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LESE  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'
\set AS_TAB   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000d5b1","role":"authenticated","session_id":"sess-b2"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
insert into public.workplaces (org_id, team, name) values (:ORG_A, 'Montage', 'Test B2 Platz') on conflict do nothing;
select id as wp from public.workplaces where org_id = :ORG_A and name = 'Test B2 Platz' \gset
select id as emp_a from public.employees where org_id = :ORG_A and personal_nr = '5501' \gset
\set ITEMS '''[{"id":"q1","text":"Ist der Arbeitsplatz sauber?","hint":"","type":"ok_nok","unit":"","min":null,"max":null,"layers":[1],"picto":"","critical":false,"photoOnNok":false},{"id":"q2","text":"Drehmoment messen","hint":"","type":"zahl","unit":"Nm","min":10,"max":12,"layers":[1,2],"picto":"","critical":true,"photoOnNok":false},{"id":"q3","text":"Schutzhaube montiert?","hint":"","type":"ok_nok","unit":"","min":null,"max":null,"layers":[2],"picto":"","critical":false,"photoOnNok":true}]'''

-- der Melder ist aus früheren Tests auf einzelne Bereiche eingeschränkt – für diesen Test offen, am Ende zurück
select areas as meld_areas from public.memberships where user_id = '00000000-0000-0000-0000-0000000000a5' \gset
update public.memberships set areas = null where user_id = '00000000-0000-0000-0000-0000000000a5';
:AS_BEAR
insert into public.checklists (org_id, kind, title, draft_items) values (:ORG_A, 'lpa', 'T-B2 LPA Montage', :ITEMS::jsonb) returning id as c \gset
:AS_MELD
select public.t_err($$select public.lpa_start('$$ || :'c' || $$', null, 1)$$, 'freigegebene|nicht gefunden|ab „Begrenzt', 'ohne Freigabe kein Durchgang');
:AS_HOST
select (public.checklist_release(:'c')).id as v \gset

-- ---------- Durchführung (Melder = „Begrenzt bearbeiten“) ----------
:AS_LESE
select public.t_err($$select public.lpa_start('$$ || :'c' || $$', null, 1)$$, 'Begrenzt bearbeiten', 'Nur lesen führt kein LPA durch');
:AS_MELD
select public.t_ok((select count(*) = 1 from public.checklist_versions where id = :'v'), 'Melder sieht den freigegebenen Stand');
select public.t_ok((select count(*) = 0 from public.checklists where id = :'c'), 'aber weiterhin nicht den Editor');
select public.t_ok((select count(*) = 1 from public.lpa_templates(:ORG_A) t where t.checklist_id = :'c' and t.version_id = :'v'), 'Startliste enthält die freigegebene Checkliste');
select public.t_err($$select public.lpa_start('$$ || :'c' || $$', null, 3)$$, 'keine Prüfpunkte', 'Layer ohne Punkte');
select id as r, nr as rnr from public.lpa_start(:'c', :'wp', 1) \gset
select public.t_ok(:'rnr' ~ '^LPA-[0-9]{4}-[0-9]{3}$', 'Nummer LPA-JJJJ-001');
select public.t_ok((public.lpa_start(:'c', :'wp', 1)).id = :'r', 'angefangener Durchgang wird fortgesetzt');
select public.t_err($$select public.lpa_finish('$$ || :'r' || $$')$$, 'Noch 2', 'offene Punkte');
select public.t_err($$select public.lpa_answer('$$ || :'r' || $$', 'q3', 'ok')$$, 'gehört nicht', 'Punkt eines anderen Layers');
select public.t_err($$select public.lpa_answer('$$ || :'r' || $$', 'q2', 'ok', 'zwölf')$$, 'als Zahl', 'Messwert muss Zahl sein');
select public.t_ok((public.lpa_answer(:'r', 'q2', 'ok', '12,5')).result = 'nok', 'Messwert außerhalb der Grenzen ist n. i. O.');
select public.t_ok((public.lpa_answer(:'r', 'q1', 'ok')).result = 'ok', 'i. O.');
select public.t_err($$select public.lpa_finish('$$ || :'r' || $$')$$, 'kurze Notiz', 'n. i. O. braucht Notiz');
select public.t_err($$select public.lpa_answer('$$ || :'r' || $$', 'q2', 'nok', '12,5', '', 'gibt-es-nicht')$$, 'nicht hochgeladen', 'Foto muss vorhanden sein');
select public.t_ok((public.lpa_answer(:'r', 'q2', 'nok', '12,5', 'Schrauber nachgestellt', null, true)).fixed_now, 'sofort behoben');
select public.t_err($$update public.lpa_runs set status = 'abgeschlossen' where id = '$$ || :'r' || $$'$$, 'permission denied', 'kein direktes Schreiben');
select public.t_err($$insert into public.lpa_answers (org_id, run_id, item_id, result, answered_by) values ('$$ || :'org_a' || $$', '$$ || :'r' || $$', 'q9', 'ok', 'x')$$, 'permission denied', 'Antworten nur per RPC');
:AS_BEAR
select public.t_err($$select public.lpa_answer('$$ || :'r' || $$', 'q1', 'nok')$$, 'andere Person', 'fremden Durchgang nicht ändern');
:AS_MELD
select public.t_ok((public.lpa_finish(:'r')).status = 'abgeschlossen', 'abgeschlossen');
select public.t_ok((select ok_count = 1 and nok_count = 1 and na_count = 0 and hash is not null from public.lpa_runs where id = :'r'), 'Zählung und Siegel');
select public.t_ok(public.lpa_verify(:'r'), 'Prüfsumme stimmt');
set timezone = 'Asia/Tokyo';
select public.t_ok(public.lpa_verify(:'r'), 'Prüfsumme unabhängig von der Zeitzone');
reset timezone;
select public.t_err($$select public.lpa_answer('$$ || :'r' || $$', 'q1', 'nok')$$, 'schon abgeschlossen', 'nach Abschluss unveränderlich');

-- ---------- Maßnahme ----------
select public.t_err($$select public.lpa_measure('$$ || :'r' || $$', 'q1', 'Aufräumen')$$, 'nur zu Abweichungen', 'keine Maßnahme zu i. O.');
select (public.lpa_measure(:'r', 'q2', 'Schrauber kalibrieren', 'M. Muster', current_date + 7)).measure_id as m \gset
select public.t_err($$select public.lpa_measure('$$ || :'r' || $$', 'q2', 'Nochmal')$$, 'schon eine Maßnahme', 'nur eine Maßnahme je Punkt');
select public.t_ok(public.lpa_verify(:'r'), 'Maßnahme ändert das Siegel nicht');
:OP
select public.t_ok((select ref_type = 'lpa' and phase = 'LPA' and ref_id = :'r' and owner = 'M. Muster' from public.measures where id = :'m'), 'Maßnahme im Bestand');
select public.t_ok((select count(*) = 1 from public.capa_all where id = :'m'), 'Maßnahme im Cockpit');
select public.t_err($$insert into public.measures (org_id, ref_type, ref_id, phase, title) values ('$$ || :'org_a' || $$', 'lpa', gen_random_uuid()::text, 'LPA', 'ohne Durchgang')$$, 'unbekannt', 'LPA-Bezug muss existieren');
select public.t_err($$update public.lpa_runs set layer = 2 where id = '$$ || :'r' || $$'$$, 'unveränderlich', 'auch für den Betreiber fest');
select public.t_err($$update public.lpa_answers set note = 'x' where run_id = '$$ || :'r' || $$'$$, 'unveränderlich', 'Antworten fest');
select public.t_err($$delete from public.lpa_runs where id = '$$ || :'r' || $$'$$, '.', 'nie löschen');

-- ---------- Sichtbarkeit, Foto-Pflicht, Abbrechen ----------
:AS_LESE
select public.t_ok((select count(*) = 1 from public.lpa_runs where id = :'r'), 'Leser sieht Durchgänge');
select public.t_ok((select count(*) = 2 from public.lpa_answers where run_id = :'r'), 'Leser sieht Antworten');
:AS_BEAR
select (public.lpa_start(:'c', null, 2)).id as r2 \gset
select (public.lpa_answer(:'r2', 'q2', 'ok', '11')).result as x \gset
select (public.lpa_answer(:'r2', 'q3', 'nok', '', 'Haube fehlt')).result as y \gset
select public.t_err($$select public.lpa_finish('$$ || :'r2' || $$')$$, 'verlangte Foto', 'Foto bei Abweichung Pflicht');
:AS_MELD
select public.t_ok((select count(*) = 0 from public.lpa_runs where id = :'r2'), '„Begrenzt“ sieht fremde Durchgänge nicht');
select public.t_ok((select count(*) = 0 from public.lpa_answers where run_id = :'r2'), 'auch nicht deren Antworten');
select public.t_err($$select public.lpa_cancel('$$ || :'r2' || $$', 'Test abbrechen')$$, 'nicht gefunden', 'fremden Durchgang nicht abbrechen');
:AS_BEAR
select public.t_err($$select public.lpa_cancel('$$ || :'r2' || $$', '')$$, 'Begründung', 'Abbruch nur mit Begründung');
select public.t_ok((public.lpa_cancel(:'r2', 'Linie steht')).status = 'abgebrochen', 'abgebrochen');

-- ---------- Tablet: nur mit PIN, je Werker ----------
:AS_HOST
select public.pin_issue(:'emp_a') as pin_a \gset
:AS_TAB
select public.t_err($$select public.lpa_start('$$ || :'c' || $$', null, 1)$$, 'PIN', 'Tablet ohne Werker');
select (public.worker_login(:ORG_A, '5501', :'pin_a'))->>'ok' = 'true' as ok \gset
select public.t_ok(:'ok'::boolean, 'Werker angemeldet');
select id as r3 from public.lpa_start(:'c', :'wp', 1) \gset
select public.t_ok((select employee_id = :'emp_a' and device_id is not null and by_name like '%Tablet%' from public.lpa_runs where id = :'r3'), 'Durchgang mit Werker und Tablet');
select public.worker_logout(:ORG_A) as x \gset
select public.t_ok((select count(*) = 0 from public.lpa_runs where id = :'r3'), 'ohne Werker unsichtbar');
select public.t_err($$select public.lpa_answer('$$ || :'r3' || $$', 'q1', 'ok')$$, 'nicht gefunden', 'ohne Werker keine Antwort');

-- ---------- Bereich, anon, Audit ----------
:OP
update public.memberships set areas = array['aufgaben'] where user_id = '00000000-0000-0000-0000-0000000000a5';
:AS_MELD
select public.t_err($$select public.lpa_start('$$ || :'c' || $$', null, 1)$$, 'Begrenzt bearbeiten', 'Bereich abgewählt');
:OP
update public.memberships set areas = :'meld_areas' where user_id = '00000000-0000-0000-0000-0000000000a5';
select public.t_ok(not has_table_privilege('anon', 'public.lpa_runs', 'select') and not has_table_privilege('anon', 'public.lpa_answers', 'select')
  and not has_function_privilege('anon', 'public.lpa_start(uuid, uuid, integer)', 'execute') and not has_function_privilege('anon', 'public.lpa_measure(uuid, text, text, text, date)', 'execute'), 'anon ohne Zugriff');
select public.t_ok((select count(*) >= 6 from public.audit_log where entity_type = 'lpa' and entity_id = :'r'), 'Audit je Schritt');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (AP B2)';
