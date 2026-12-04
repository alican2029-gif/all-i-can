-- Verhaltenstests AP 3e (Lieferantenaudits, Audit-Checkliste, Audit-Ergebnis in der Scorecard). Läuft nach B3d in derselben Datenbank.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
select id as org_b from public.organizations where slug = 'beispiel-werk' \gset
\set ORG_A '''':org_a''''
select id as s1 from public.suppliers where org_id = :ORG_A and nr = '70001' \gset
select id as s_off from public.suppliers where org_id = :ORG_A and not active limit 1 \gset
select id as sb1 from public.suppliers where org_id = :'org_b' limit 1 \gset
select extract(year from public.org_today(:ORG_A))::int as yr \gset
\set QS '''[{"id":"l-qm1","ref":"L1.1","chapter":"QM-System","text":"Zertifikat gültig?","hint":"","evidence":"","areas":[]},{"id":"l-qm2","ref":"L1.2","chapter":"QM-System","text":"Ziele festgelegt?","hint":"","evidence":"","areas":[]},{"id":"l-pr1","ref":"L2.1","chapter":"Produktion","text":"Prüfplan vorhanden?","hint":"","evidence":"","areas":[]},{"id":"l-pr2","ref":"L2.2","chapter":"Produktion","text":"Sperrlager getrennt?","hint":"","evidence":"","areas":[]},{"id":"l-lo1","ref":"L3.1","chapter":"Logistik","text":"Etiketten richtig?","hint":"","evidence":"","areas":[]}]'''

-- ---------- 1. Verweis am Audit ----------
:AS_BEAR
select public.t_err($$insert into public.audits (org_id, kind, title, audit_date, supplier_id) values ('$$ || :'org_a' || $$', 'system', 'System mit Lieferant', current_date, '$$ || :'s1' || $$')$$, 'audits_supplier_kind', 'Lieferant nur am Lieferantenaudit');
select public.t_err($$insert into public.audits (org_id, kind, extern_type, title, audit_date, supplier_id) values ('$$ || :'org_a' || $$', 'extern', 'kunde', 'Kunde mit Lieferant', current_date, '$$ || :'s1' || $$')$$, 'audits_supplier_kind', 'nicht am Kundenaudit');
select public.t_err($$insert into public.audits (org_id, kind, extern_type, title, audit_date, supplier_id) values ('$$ || :'org_a' || $$', 'extern', 'lieferant', 'Fremd', current_date, '$$ || :'sb1' || $$')$$, 'Firma', 'Lieferant einer anderen Firma abgelehnt');
select public.t_err($$insert into public.audits (org_id, kind, extern_type, title, audit_date, supplier_id) values ('$$ || :'org_a' || $$', 'extern', 'lieferant', 'Deaktiviert', current_date, '$$ || :'s_off' || $$')$$, 'deaktiviert', 'deaktivierter Lieferant abgelehnt');
:OP
select id as s2 from public.suppliers where org_id = :ORG_A and active and id <> :'s1' order by nr limit 1 \gset
:AS_BEAR
insert into public.audits (org_id, kind, extern_type, title, body, audit_date, lead, supplier_id, questions)
  values (:ORG_A, 'extern', 'lieferant', 'Lieferantenaudit Test 3e', 'Gusswerk Ost AG', current_date, 'M. Muster', :'s2', :QS) returning id as au, nr as au_nr \gset
update public.audits set supplier_id = :'s1' where id = :'au';
select public.t_ok((select supplier_id = :'s1' from public.audits where id = :'au'), 'Lieferant änderbar, solange geplant');
insert into public.audit_answers (org_id, audit_id, qid, rating, evidence) values
  (:ORG_A, :'au', 'l-qm1', 'ok', 'Zertifikat bis 2028'), (:ORG_A, :'au', 'l-qm2', 'vp', ''), (:ORG_A, :'au', 'l-pr1', 'neben', 'Prüfplan Stand 2019'),
  (:ORG_A, :'au', 'l-pr2', 'haupt', 'Sperrware im Freilager'), (:ORG_A, :'au', 'l-lo1', 'na', '');
select public.t_ok((select status = 'durchfuehrung' from public.audits where id = :'au'), 'erste Bewertung startet das Audit');
select public.t_err($$update public.audits set supplier_id = '$$ || :'s2' || $$' where id = '$$ || :'au' || $$'$$, 'nach dem Start fest', 'Lieferant nach dem Start fest');
select public.t_err($$update public.audits set extern_type = 'kunde', supplier_id = null where id = '$$ || :'au' || $$'$$, 'nach dem Start fest', 'Art nach dem Start fest');
select public.qaudit_set_status(:'au', 'submit');
:AS_FREI
select public.qaudit_release(:'au', '{"nr":"' || :'au_nr' || '","kind":"extern","answers":{},"findings":[],"summary":"Test"}', 'Erfüllungsgrad 55 %');
select public.t_ok((select pct = 55 from public.supplier_audit_results where id = :'au'), 'Erfüllungsgrad 55 % (10+8+4+0 von 40, n.a. zählt nicht)');
select public.t_ok(public.supplier_audit_matches(:'au', :'s1') and not public.supplier_audit_matches(:'au', :'s2'), 'Audit gehört zum Lieferanten');
select public.t_err($$update public.audits set supplier_id = '$$ || :'s2' || $$' where id = '$$ || :'au' || $$'$$, 'abgeschlossen|fest', 'freigegebenes Audit fest');
:OP
select public.t_ok(public.supplier_used(:'s1'), 'Audit zählt als Verwendung (Nummer fest)');
select public.t_ok((select count(*) = 0 from public.supplier_audit_results where id <> :'au' and nr like 'AU-%' and supplier_id = :'s1'), 'nur freigegebene Lieferantenaudits in der Sicht');

-- ---------- 2. Audit-Checkliste ----------
\set CL1 '''[{"code":"qm1","group":"QM-System","text":"Ist das Zertifikat gültig?","hint":"","evidence":"Zertifikat","active":true},{"code":"pr1","group":"Produktion","text":"Gibt es einen Prüfplan?","hint":"","evidence":"","active":true}]'''
:AS_BEAR
select public.t_err($$select public.supplier_rules_save('$$ || :'org_a' || $$', 'checklist', $$ || quote_literal(:CL1) || $$)$$, 'dürfen', 'Bearbeiter ändert die Checkliste nicht');
:AS_FREI
select public.supplier_rules_save(:ORG_A, 'checklist', :CL1, 'Audit-Checkliste: 2 aktive Fragen') is not null as ok \gset
select public.t_ok((select jsonb_array_length(supplier_rules->'checklist') = 2 and supplier_rules ? 'rating' from public.org_settings where org_id = :ORG_A), 'Checkliste gespeichert, Bewertungsregel bleibt');
select public.t_err($$select public.supplier_rules_save('$$ || :'org_a' || $$', 'checklist', '[{"code":"qm1","group":"QM-System","text":"Ist das Zertifikat gültig?","hint":"","evidence":"","active":true}]')$$, 'nicht gelöscht', 'Frage löschen abgelehnt');
select public.supplier_rules_save(:ORG_A, 'checklist', '[{"code":"qm1","group":"QM-System","text":"Ist das Zertifikat gültig?","hint":"","evidence":"","active":true},{"code":"pr1","group":"Produktion","text":"Gibt es einen Prüfplan?","hint":"","evidence":"","active":false}]') is not null as ok2 \gset
select public.t_ok((select not (supplier_rules->'checklist'->1->>'active')::boolean from public.org_settings where org_id = :ORG_A), 'Frage deaktivieren erlaubt');
select public.t_err($$select public.supplier_rules_save('$$ || :'org_a' || $$', 'checklist', '[{"code":"qm1","group":"QM","text":"Frage A?","hint":"","evidence":"","active":true},{"code":"qm1","group":"QM","text":"Frage B?","hint":"","evidence":"","active":true},{"code":"pr1","group":"P","text":"Frage C?","hint":"","evidence":"","active":false}]')$$, 'Code doppelt', 'Code doppelt abgelehnt');
select public.t_err($$select public.supplier_rules_save('$$ || :'org_a' || $$', 'checklist', '[{"code":"qm1","group":"QM","text":"Frage A?","hint":"","evidence":"","active":true},{"code":"pr1","group":"P","text":"frage a?","hint":"","evidence":"","active":true}]')$$, 'Frage doppelt', 'gleiche aktive Frage abgelehnt');
select public.t_err($$select public.supplier_rules_save('$$ || :'org_a' || $$', 'checklist', '[{"code":"qm1","group":"QM","text":"Frage A?","hint":"","evidence":"","active":false},{"code":"pr1","group":"P","text":"Frage B?","hint":"","evidence":"","active":false}]')$$, 'mindestens eine', 'mindestens eine aktive Frage');
select public.t_err($$select public.supplier_rules_save('$$ || :'org_a' || $$', 'checklist', '[{"code":"QM 1","group":"QM","text":"Frage A?","hint":"","evidence":"","active":true},{"code":"pr1","group":"P","text":"Frage B?","hint":"","evidence":"","active":true}]')$$, 'ungültig', 'Code nur a–z/0–9');
select public.t_err($$select public.supplier_rules_save('$$ || :'org_a' || $$', 'checklist', '[{"code":"qm1","group":"QM","text":"?","hint":"","evidence":"","active":true},{"code":"pr1","group":"P","text":"Frage B?","hint":"","evidence":"","active":true}]')$$, 'ungültig', 'Frage mindestens 5 Zeichen');
:OP
select public.t_err($$update public.org_settings set supplier_rules = supplier_rules || '{"checklist":[]}' where org_id = '$$ || :'org_a' || $$'$$, 'check', 'Prüfung auch bei direktem Schreiben');

-- ---------- 3. Audit-Ergebnis in der Scorecard ----------
\set SNAP_OK '''{"supplier":{"id":"':s1'","nr":"70001","name":"Gusswerk Ost AG"},"year":':yr',"kpi":{"ppm":1200},"rating":{"class":"B","total":70,"audit":55},"audit":{"id":"':au'","nr":"':au_nr'","date":"2026-01-01","pct":55}}'''
\set SNAP_BAD '''{"supplier":{"id":"':s1'","nr":"70001","name":"Gusswerk Ost AG"},"year":':yr',"kpi":{"ppm":1200},"rating":{"class":"A","total":90,"audit":95},"audit":{"id":"':au'","nr":"':au_nr'","date":"2026-01-01","pct":95}}'''
\set SNAP_NOAUD '''{"supplier":{"id":"':s1'","nr":"70001","name":"Gusswerk Ost AG"},"year":':yr',"kpi":{"ppm":1200},"rating":{"class":"A","total":90,"audit":80},"audit":null}'''
\set SNAP_OTHER '''{"supplier":{"id":"':s2'","nr":"x","name":"x"},"year":':yr',"kpi":{"ppm":1200},"rating":{"class":"B","total":70,"audit":55},"audit":{"id":"':au'","nr":"':au_nr'","date":"2026-01-01","pct":55}}'''
:AS_FREI
select public.t_err($$select public.supplier_scorecard_release('$$ || :'org_a' || $$', '$$ || :'s1' || $$', $$ || :yr || $$, 'Test', $$ || quote_literal(:SNAP_BAD) || $$)$$, 'passt nicht', 'falsches Audit-Ergebnis abgelehnt');
select public.t_err($$select public.supplier_scorecard_release('$$ || :'org_a' || $$', '$$ || :'s1' || $$', $$ || :yr || $$, 'Test', $$ || quote_literal(:SNAP_NOAUD) || $$)$$, 'ohne freigegebenes', 'Audit-Punkte ohne Audit abgelehnt');
select public.t_err($$select public.supplier_scorecard_release('$$ || :'org_a' || $$', '$$ || :'s2' || $$', $$ || :yr || $$, 'Test', $$ || quote_literal(:SNAP_OTHER) || $$)$$, 'passt nicht', 'Audit eines anderen Lieferanten abgelehnt');
select * from public.supplier_scorecard_release(:ORG_A, :'s1', :yr, 'Mit Lieferantenaudit', :SNAP_OK) \gset c_
select public.t_ok(:'c_class' = 'B' and :'c_hash' = public.supplier_scorecard_digest(:'s1', :yr, :c_version, :SNAP_OK, :'c_by_name', :'c_released_at', 'Mit Lieferantenaudit'), 'Scorecard mit Audit-Ergebnis freigegeben und versiegelt');
:OP
select public.t_ok((select text like '%Audit ' || :'au_nr' || ' 55 \%%' from public.audit_log where org_id = :ORG_A and entity_type = 'lieferant' order by id desc limit 1), 'Audit-Trail nennt das Audit-Ergebnis');

-- ---------- 4. Zuordnen und Zusammenführen ----------
:AS_BEAR
insert into public.audits (org_id, kind, extern_type, title, body, audit_date, lead, questions)
  values (:ORG_A, 'extern', 'lieferant', 'Lieferantenaudit Freitext', 'Spritzguss Nord GmbH', current_date + 30, 'M. Muster', :QS) returning id as au_free \gset
:AS_FREI
insert into public.suppliers (org_id, nr, name) values (:ORG_A, '79001', 'Spritzguss Nord') returning id as s_new \gset
select (public.supplier_assign(:ORG_A, 'Spritzguss Nord GmbH', :'s_new'))->>'audits' as n_assign \gset
select public.t_ok(:'n_assign' = '1' and (select supplier_id = :'s_new' from public.audits where id = :'au_free'), 'Zuordnungshilfe hängt das offene Audit an');
insert into public.suppliers (org_id, nr, name) values (:ORG_A, '79002', 'Gusswerk Ost Neu') returning id as s_into \gset
select (public.supplier_merge(:ORG_A, :'s_new', :'s_into'))->>'audits' as n_merge \gset
select public.t_ok(:'n_merge' = '1' and (select supplier_id = :'s_into' from public.audits where id = :'au_free'), 'Zusammenführen hängt offene Audits um');
select (public.supplier_merge(:ORG_A, :'s1', :'s_into'))->>'audits' as n_merge2 \gset
select public.t_ok(:'n_merge2' = '0' and (select supplier_id = :'s1' from public.audits where id = :'au'), 'freigegebenes Audit bleibt beim alten Verweis');
select public.t_ok(public.supplier_audit_matches(:'au', :'s_into'), 'zählt über den Alias für den Ziel-Lieferanten');
:OP
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (3e)';
