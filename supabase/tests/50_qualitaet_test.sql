-- Verhaltenstests AP 1e (Qualitätskreislauf). Läuft nach 10_core, 20_anbindung, 30_stammdaten und 40_fachdaten in derselben Datenbank
-- (Firma muster-fertigung mit Host, Admin, QM-Leitung „F. Freigabe (QS)“, Bearbeiter, Begrenzt/Melder, Leser; Firma B ist deaktiviert).
-- Bricht beim ersten Fehler ab.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEGR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', ''{"role":"anon"}'', false); set role anon;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
select id as org_b from public.organizations where slug = 'beispiel-werk' \gset
\set ORG_A '''':org_a''''
\set ORG_B '''':org_b''''
select extract(year from public.org_today(:ORG_A))::int as yr \gset
select public.org_today(:ORG_A) as today \gset
-- kleines, gültiges Bild (JPEG-Kopf + Füllung) als data-URL
select 'data:image/jpeg;base64,' || encode('\xffd8ffe000104a46494600'::bytea || convert_to(repeat('Muster-Foto ', 40), 'UTF8'), 'base64') as photo \gset
select encode(sha256('\xffd8ffe000104a46494600'::bytea || convert_to(repeat('Muster-Foto ', 40), 'UTF8')), 'hex') as photo_sha \gset
create or replace view public.t_last_audit as
  select l.* from public.audit_log l where l.org_id = (select id from public.organizations where slug = 'muster-fertigung') order by l.id desc limit 1;
grant select on public.t_last_audit to authenticated;
-- Meeting einer anderen Firma (für „nur eigene Firma“)
insert into public.sfm_meetings (org_id, nr) values (:ORG_B, '') returning id as meet_b \gset

:AS_BEAR
select public.actor_name(:ORG_A) as bear \gset
:AS_FREI
select public.actor_name(:ORG_A) as frei \gset
:AS_BEGR
select public.actor_name(:ORG_A) as begr \gset

-- =====================================================================================================
-- 1. Fehlermeldungen & Fotos
-- =====================================================================================================
:AS_BEGR
insert into public.defects (org_id, nr, reporter, reporter_role, status, error_type, location, description, qty, created_by)
  values (:ORG_A, 'F-1999-999', 'Gefälscht', 'leitung', 'freigegeben', 'Kratzer', 'Montage', 'Gehäuse an der Sichtseite verkratzt', 3, 'Gefälscht') returning id as d1 \gset
select public.t_ok((select nr ~ ('^F-' || :yr || '-\d{3,}$') and reporter = :'begr' and reporter_role = 'melder' and status = 'offen' and created_by = :'begr'
                    and reported_by = '00000000-0000-0000-0000-0000000000a5' from public.defects where id = :'d1'),
  'Meldung durch Melder: Nummer, Name, Rolle und Status vom Server');
insert into public.defect_photos (org_id, defect_id, data_url, sha256, size_bytes) values (:ORG_A, :'d1', :'photo', 'gefälscht', 1) returning id as ph1 \gset
select public.t_ok((select sha256 = :'photo_sha' and size_bytes > 400 and mime = 'image/jpeg' from public.defect_photos where id = :'ph1'), 'Foto: Größe und SHA-256 vom Server');
select public.t_ok((select entity_type = 'defect' and entity_id = :'d1' and text like 'Foto hinzugefügt (SHA-256 ' || left(:'photo_sha', 16) || '%' from public.t_last_audit),
  'Foto im Audit-Trail der Meldung');
select public.t_ok(not exists (select 1 from public.audit_log where org_id = :ORG_A and (changes::text like '%base64%' or text like '%base64%')), 'Bilddaten stehen nicht im Audit-Trail');
insert into public.defect_photos (org_id, defect_id, data_url) select :ORG_A, :'d1', :'photo' from generate_series(1, 4);
select public.t_err($$insert into public.defect_photos (org_id, defect_id, data_url) values ('$$ || :ORG_A || $$', '$$ || :'d1' || $$', '$$ || :'photo' || $$')$$, 'Höchstens 5', 'sechstes Foto abgelehnt');
select public.t_err($$insert into public.defect_photos (org_id, defect_id, data_url) values ('$$ || :ORG_A || $$', '$$ || :'d1' || $$', 'data:image/jpeg;base64,***')$$, 'kein gültiges Bild|check', 'kaputtes Bild abgelehnt');
select public.t_err($$update public.defect_photos set data_url = '$$ || :'photo' || $$x' where id = '$$ || :'ph1' || $$'$$, 'unveränderlich', 'Foto nicht austauschbar');
update public.defect_photos set active = false where id = :'ph1';
select public.t_ok((select text like 'Foto entfernt%' from public.t_last_audit), 'Foto entfernen statt löschen');
select public.t_err($$update public.defect_photos set active = true where id = '$$ || :'ph1' || $$'$$, 'unveränderlich', 'entferntes Foto bleibt entfernt');
select public.t_err($$delete from public.defect_photos where id = '$$ || :'ph1' || $$'$$, 'permission|Löschen', 'Foto nicht löschbar');
update public.defects set description = 'Gehäuse an der Sichtseite verkratzt, 3 Stück' where id = :'d1';
select public.t_err($$update public.defects set status = 'freigegeben' where id = '$$ || :'d1' || $$'$$, 'Status und Abschluss', 'Melder setzt keinen Status');

:AS_BEAR
insert into public.defects (org_id, error_type, location, description, origin, delivery_date) values (:ORG_A, 'Maßabweichung', 'Endkontrolle', 'Bohrung außerhalb Toleranz', 'reklamation', '2026-10-01') returning id as d2 \gset
insert into public.defects (org_id, error_type, location, description) values (:ORG_A, 'Gratbildung', 'Stanzerei', 'Grat an der Schnittkante') returning id as d3 \gset
select public.t_ok((select substring(nr from '-(\d+)$')::int from public.defects where id = :'d2') = (select substring(nr from '-(\d+)$')::int + 1 from public.defects where id = :'d1')
  and (select reporter_role = 'bearbeiter' from public.defects where id = :'d2'), 'Meldung durch Bearbeiter: nächste Nummer, Rolle bearbeiter');
select public.t_err($$update public.defects set status = 'in_arbeit' where id = '$$ || :'d2' || $$'$$, 'Status und Abschluss', 'Bearbeiter setzt Status nicht direkt');
select public.t_err($$update public.defects set nr = 'F-2000-001' where id = '$$ || :'d2' || $$'$$, 'fest', 'Nummer ist fest');
update public.defects set error_type = 'Maßabweichung (Bohrung)' where id = :'d1';
select public.t_ok((select updated_by = :'bear' and reporter = :'begr' from public.defects where id = :'d1'), 'Bearbeiter ergänzt fremde Meldung, Melder bleibt');

:AS_BEGR
select public.t_ok((select count(*) from public.defects where org_id = :ORG_A) = 1, 'Melder sieht nur die eigene Meldung');
select public.t_ok((select count(*) from public.defect_photos) = 5 and (select count(*) from public.defect_photos where active) = 4, 'Melder sieht die Fotos der eigenen Meldung (inkl. entferntem)');
select public.t_ok(not exists (select 1 from public.audit_log where entity_type = 'defect' and entity_id in (:'d2', :'d3')), 'Melder sieht keinen Audit-Trail fremder Meldungen');
select public.t_ok(exists (select 1 from public.audit_log where entity_type = 'defect' and entity_id = :'d1'), 'Melder sieht den Audit-Trail der eigenen Meldung');
select public.t_ok((select count(*) from public.analyses) = 0, 'Melder sieht keine Analysen');

:AS_LES
select public.t_ok((select count(*) from public.defects where org_id = :ORG_A) >= 3 and (select count(*) from public.defect_photos where defect_id = :'d1') = 5, 'Leser sieht alle Meldungen und Fotos');
select public.t_err($$insert into public.defects (org_id, error_type, description) values ('$$ || :ORG_A || $$', 'Kratzer', 'Leser meldet')$$, 'row-level', 'Leser meldet nichts');
:AS_ANON
select public.t_err($$select count(*) from public.defects$$, 'permission', 'anon sieht nichts');

-- =====================================================================================================
-- 2. Ursachenanalyse, Maßnahmen, kurzer Weg
-- =====================================================================================================
:AS_BEAR
select public.t_err($$insert into public.analyses (org_id, defect_id) values ('$$ || :ORG_A || $$', '$$ || :'d1' || $$')$$, 'permission|analysis_start', 'Analyse nicht direkt anlegen');
select (public.analysis_start(:'d1')).id as a1 \gset
select public.t_ok((select nr ~ ('^A-' || :yr || '-\d{3,}$') and problem like 'Gehäuse%' and created_by = :'bear' from public.analyses where id = :'a1')
                   and (select status = 'in_arbeit' from public.defects where id = :'d1'), 'analysis_start: Nummer, Problem übernommen, Meldung in Arbeit');
select public.t_ok((public.analysis_start(:'d1')).id = :'a1', 'analysis_start: vorhandene Analyse wird geliefert');
:AS_BEGR
select public.t_err($$update public.defects set description = 'Nachtrag' where id = '$$ || :'d1' || $$'$$, 'nur eigene, noch offene', 'Melder ergänzt nach Analysestart nicht mehr');
select public.t_err($$select public.analysis_start('$$ || :'d1' || $$')$$, 'Berechtigung', 'Melder startet keine Analyse');
:AS_BEAR
update public.analyses set whys = '["Werkzeug verschlissen", "Wechselintervall zu lang", "", "", ""]',
  ishikawa = jsonb_set(ishikawa, '{Maschine}', '[{"id":"c1","text":"Werkzeug verschlissen","likely":true,"side":"auftreten","eval":"wahrscheinlich"},{"id":"c2","text":"Spannvorrichtung lose","likely":false}]')
  where id = :'a1';
select public.t_ok((select status = 'in_arbeit' and jsonb_array_length(ishikawa->'Maschine') = 2 from public.analyses where id = :'a1'), 'Analyse bearbeitet (5 Warum, Ishikawa)');
select public.t_err($$update public.analyses set ishikawa = jsonb_set(ishikawa, '{Maschine}', '[{"id":"c1","text":"Werkzeug verschlissen"}]') where id = '$$ || :'a1' || $$'$$,
  'nicht gelöscht', 'Ishikawa-Ursache nicht löschbar');
update public.analyses set ishikawa = jsonb_set(ishikawa, '{Maschine,1,removed}', 'true') where id = :'a1';
select public.t_err($$update public.analyses set ishikawa = ishikawa || '{"Geld":[]}' where id = '$$ || :'a1' || $$'$$, 'Unbekannte Ishikawa-Kategorie', 'unbekannte Kategorie abgelehnt');
select public.t_err($$update public.analyses set whys = '["nur eins"]' where id = '$$ || :'a1' || $$'$$, 'check', 'genau fünf Warum');
select public.t_err($$update public.analyses set status = 'freigegeben' where id = '$$ || :'a1' || $$'$$, 'Abläufe der App', 'Analyse-Status nicht direkt');
select public.t_err($$select public.analysis_close_short('$$ || :'a1' || $$')$$, 'Grundursache', 'kurzer Weg ohne Grundursache abgelehnt');
update public.analyses set root_cause = 'Wechselintervall des Werkzeugs nicht festgelegt' where id = :'a1';
select public.t_err($$select public.analysis_close_short('$$ || :'a1' || $$')$$, 'Mindestens eine Maßnahme', 'kurzer Weg ohne Maßnahme abgelehnt');
insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due, done_at, created_by)
  values (:ORG_A, 'analysis', :'a1', 'Analyse', 'Wechselintervall in den Wartungsplan aufnehmen', 'A. Beispiel', :'today'::date + 14, null, 'Gefälscht') returning id as m1 \gset
select public.t_ok((select created_by = :'bear' and done_at is null from public.measures where id = :'m1'), 'Maßnahme: Name vom Server');
select public.t_ok((select entity_type = 'measure' and action = 'insert' from public.t_last_audit), 'Maßnahme im Audit-Trail');
select (public.analysis_close_short(:'a1')).short_closed_by as scb \gset
select public.t_ok(:'scb' = :'bear' and (select status = 'in_pruefung' from public.defects where id = :'d1'), 'kurzer Weg: Name vom Server, Meldung in Prüfung');
select public.t_err($$update public.analyses set root_cause = 'Nachträglich' where id = '$$ || :'a1' || $$'$$, 'gesperrt', 'Analyse nach kurzem Weg gesperrt');
update public.measures set done_at = '2000-01-01' where id = :'m1';
select public.t_ok((select done_at > now() - interval '1 minute' from public.measures where id = :'m1'), 'Erledigt-Zeitpunkt vom Server');
select public.t_ok((select status = 'freigegeben' and closure->>'kind' = 'kurz' and closure->>'by' = :'bear' from public.defects where id = :'d1'),
  'alle Maßnahmen erledigt → Meldung abgeschlossen (kurzer Weg)');
update public.measures set done_at = null where id = :'m1';
select public.t_ok((select status = 'in_pruefung' and closure is null from public.defects where id = :'d1'), 'Maßnahme wieder offen → Meldung wieder in Prüfung');
select public.t_err($$select public.analysis_reopen_short('$$ || :'a1' || $$', 'x')$$, 'Grund', 'kurzen Weg nur mit Grund aufheben');
select public.analysis_reopen_short(:'a1', 'Maßnahme reicht nicht aus, 8D nötig');
select public.t_ok((select status = 'in_arbeit' and short_closed_at is null and status_note like 'Maßnahme reicht%' from public.analyses where id = :'a1')
                   and (select status = 'in_arbeit' from public.defects where id = :'d1'), 'kurzer Weg aufgehoben, Grund im Datensatz');
-- Maßnahmen allgemein
insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due) values (:ORG_A, 'fmea', 'fmea-row-local-1', 'FMEA', 'Prüfplan um Bohrungsmaß ergänzen', 'B. Muster', :'today'::date + 30) returning id as m2 \gset
select public.t_ok((select ref_id = 'fmea-row-local-1' from public.measures where id = :'m2'), 'Verweis auf noch lokale Daten als Text');
update public.measures set removed = true where id = :'m2';
select public.t_err($$update public.measures set title = 'Wieder da' where id = '$$ || :'m2' || $$'$$, 'unveränderlich', 'entfernte Maßnahme unveränderlich');
select public.t_err($$update public.measures set ref_id = 'anders' where id = '$$ || :'m1' || $$'$$, 'fest', 'Bezug einer Maßnahme fest');
select public.t_err($$delete from public.measures where id = '$$ || :'m1' || $$'$$, 'permission|Löschen', 'Maßnahme nicht löschbar');
select public.t_err($$insert into public.measures (org_id, ref_type, ref_id, phase, title) values ('$$ || :ORG_A || $$', 'risiko', 'x', 'Risiko', 'Falsche Art')$$, 'check', 'Risiko-Maßnahmen nicht in measures');
:AS_BEGR
select public.t_ok((select count(*) from public.measures where org_id = :ORG_A) >= 2, 'Melder liest Maßnahmen („Meine Aufgaben“)');
select public.t_err($$insert into public.measures (org_id, ref_type, ref_id, phase, title) values ('$$ || :ORG_A || $$', '8d', 'x', 'D5', 'Melder-Maßnahme')$$, 'row-level', 'Melder legt keine Maßnahme an');
:AS_LES
select public.t_ok((select count(*) from public.capa_all where org_id = :ORG_A and source = 'measures') = 1
                   and (select count(*) from public.capa_all where org_id = :ORG_A and source = 'risk_measures') >= 1, 'capa_all: Maßnahmen und Risiko-Maßnahmen zusammen, entfernte nicht');

-- =====================================================================================================
-- 3. 8D-Report
-- =====================================================================================================
:AS_BEAR
select (public.analysis_start(:'d2')).id as a2 \gset
select public.t_err($$insert into public.reports_8d (org_id, defect_id, analysis_id) values ('$$ || :ORG_A || $$', '$$ || :'d2' || $$', '$$ || :'a2' || $$')$$, 'permission|report_create', '8D nicht direkt anlegen');
select (public.report_create(:'a2', ('{"id":"22222222-2222-4222-8222-000000000001","nr":"8D-1999-001","status":"freigegeben","approved_by":"Gefälscht","title":"Maßabweichung",'
  || '"d1_leader":"A. Beispiel","d2_problem":"Bohrung außerhalb Toleranz","start_date":"' || :'today' || '","d6_date":"","d8_date":"",'
  || '"is_not":{"was":{"is":"Bohrung an Gehäuse","not":"","diff":"","change":""}},"effort":[],"decision":{"goal":""},"d7_checks":{}}')::jsonb)).id as r1 \gset
select public.t_ok((select nr ~ ('^8D-' || :yr || '-\d{3,}$') and nr <> '8D-1999-001' and status = 'in_arbeit' and approved_by is null and d6_date is null and start_date = :'today'::date
                    and created_by = :'bear' and is_not->'was'->>'is' = 'Bohrung an Gehäuse' from public.reports_8d where id = :'r1'), 'report_create: Nummer vom Server, Entwurf übernommen, Freigabe nicht vorgetäuscht');
select public.t_ok((select report_id = :'r1' and status = 'freigegeben' from public.analyses where id = :'a2'), 'Analyse mit 8D verknüpft');
select public.t_ok((public.report_create(:'a2', '{}')).id = :'r1', 'report_create: vorhandener 8D wird geliefert');
update public.analyses set root_cause = 'Bohrvorrichtung verschlissen' where id = :'a2';
select public.t_ok((select root_cause = 'Bohrvorrichtung verschlissen' from public.analyses where id = :'a2'), 'Analyse bleibt bis zur Freigabe des 8D bearbeitbar');
update public.reports_8d set d3_containment = 'Ware gesperrt', effort = '[{"id":"e1","who":"QS","what":"Sortierung","hours":3}]' where id = :'r1';
select public.t_err($$update public.reports_8d set status = 'freigegeben' where id = '$$ || :'r1' || $$'$$, 'Einreichen', 'Status nicht direkt');
select public.report_set_status(:'r1', 'in_pruefung');
select public.t_err($$update public.reports_8d set d8_text = 'Bearbeiter in Prüfung' where id = '$$ || :'r1' || $$'$$, 'Prüfung', 'Bearbeiter ändert während der Prüfung nicht');
select public.t_err($$select public.report_set_status('$$ || :'r1' || $$', 'freigegeben')$$, 'Freigeben darf nur', 'Bearbeiter gibt nicht frei');
:AS_FREI
update public.reports_8d set d8_text = 'Team gewürdigt' where id = :'r1';
select (public.report_set_status(:'r1', 'freigegeben')).approved_by as apb \gset
select public.t_ok(:'apb' = :'frei' and (select status = 'freigegeben' from public.defects where id = :'d2'), '8D freigegeben: Name vom Server, Meldung abgeschlossen');
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and entity_type = '8d' and entity_id = :'r1' and action = 'status' and changes->'status'->>'new' = 'freigegeben'), '8D-Freigabe im Audit-Trail');
select public.t_err($$update public.reports_8d set d8_text = 'Nachträglich' where id = '$$ || :'r1' || $$'$$, 'unveränderlich', 'freigegebener 8D unveränderlich');
select public.t_err($$update public.analyses set root_cause = 'Nachträglich' where id = '$$ || :'a2' || $$'$$, 'gesperrt', 'Analyse nach 8D-Freigabe gesperrt');
:AS_BEAR
select public.t_err($$select public.report_set_status('$$ || :'r1' || $$', 'in_arbeit', 'Bearbeiter hebt auf')$$, 'freigeben darf', 'Bearbeiter hebt Freigabe nicht auf');
:AS_FREI
select public.t_err($$select public.report_set_status('$$ || :'r1' || $$', 'in_arbeit', '')$$, 'Grund', 'Freigabe nur mit Grund aufheben');
select public.report_set_status(:'r1', 'in_arbeit', 'Kunde meldet erneut Abweichung');
select public.t_ok((select status = 'in_arbeit' and approved_at is null and status_note = 'Kunde meldet erneut Abweichung' from public.reports_8d where id = :'r1')
                   and (select status = 'in_arbeit' from public.defects where id = :'d2'), 'Freigabe aufgehoben: Grund im Datensatz, Meldung wieder in Arbeit');
:AS_LES
select public.t_ok((select count(*) from public.reports_8d where id = :'r1') = 1, 'Leser sieht den 8D');
update public.reports_8d set d8_text = 'Leser' where id = :'r1';
select public.t_ok((select count(*) from (select 1 from public.reports_8d where id = :'r1' and d8_text = 'Leser') x) = 0, 'Leser ändert keinen 8D');
-- Sofort erledigt / wieder öffnen
:AS_BEAR
select public.t_err($$select public.defect_close_direct('$$ || :'d3' || $$', 'Nachgearbeitet', 'kurz')$$, 'begründen', '„Sofort erledigt“ nur mit Begründung');
select public.defect_close_direct(:'d3', 'Nachgearbeitet', 'Einzelfall, Grat entfernt');
select public.t_ok((select status = 'freigegeben' and closure->>'kind' = 'sofort' and closure->>'by' = :'bear' from public.defects where id = :'d3'), '„Sofort erledigt“: Abschluss mit Name vom Server');
select public.defect_reopen(:'d3', 'Grat tritt wieder auf');
select public.t_ok((select status = 'offen' and closure is null and status_note = 'Grat tritt wieder auf' from public.defects where id = :'d3'), 'Meldung wieder geöffnet, Grund im Datensatz');
select public.t_err($$select public.defect_close_direct('$$ || :'d1' || $$', 'Nachgearbeitet', 'Einzelfall ohne Folgen')$$, 'Ursachenanalyse', 'mit laufender Analyse kein „Sofort erledigt“');

-- =====================================================================================================
-- 4. Shopfloor
-- =====================================================================================================
:AS_BEAR
insert into public.sfm_meetings (org_id, nr, moderator, closed_at, hash) values (:ORG_A, '', 'Gefälscht', now(), 'x') returning id as mt \gset
select public.t_ok((select nr ~ ('^SFM-' || :yr || '-\d{3,}$') and moderator = :'bear' and closed_at is null and hash is null from public.sfm_meetings where id = :'mt'),
  'Meeting: Nummer und Moderation vom Server, nicht vorab abgeschlossen');
:AS_BEGR
insert into public.sfm_points (org_id, cat, prio, area, title, measure_id, sofort_done) values (:ORG_A, 'Q', 'A', 'Montage', 'Schrauben fehlen am Band 2', 'gefälscht', true) returning id as p1 \gset
select public.t_ok((select nr ~ ('^OP-' || :yr || '-\d{3,}$') and raised_by = :'begr' and measure_id is null and not sofort_done from public.sfm_points where id = :'p1'),
  'Melder bringt Punkt ein: Nummer und Name vom Server, keine Maßnahme');
:AS_BEAR
insert into public.sfm_points (org_id, cat, title, meetings) values (:ORG_A, 'S', 'Stolperstelle am Durchgang', array[:'mt'::uuid]) returning id as p2 \gset
select public.t_ok((select meetings = array[:'mt'::uuid] from public.sfm_points where id = :'p2'), 'Punkt im Meeting eingebracht');
select public.t_err($$insert into public.sfm_points (org_id, cat, title, meetings) values ('$$ || :ORG_A || $$', 'S', 'Fremdes Meeting', array['$$ || :'meet_b' || $$'::uuid])$$,
  'nicht zu dieser Firma', 'Meeting einer anderen Firma abgelehnt');
update public.sfm_points set sofort = 'Schrauben aus Lager nachfüllen', sofort_owner = :'begr', sofort_due = :'today' where id = :'p1';
:AS_BEGR
update public.sfm_points set sofort_done = true where id = :'p1';
select public.t_ok((select sofort_done from public.sfm_points where id = :'p1'), 'Melder hakt eigene Sofortmaßnahme ab');
select public.t_err($$update public.sfm_points set title = 'Melder ändert Titel' where id = '$$ || :'p1' || $$'$$, 'eigene Sofortmaßnahme', 'Melder ändert sonst nichts');
select public.t_err($$update public.sfm_points set sofort_done = true where id = '$$ || :'p2' || $$'$$, 'eigene Sofortmaßnahme', 'Melder hakt keine fremde Sofortmaßnahme ab');
:AS_BEAR
select public.t_err($$update public.sfm_points set meetings = '{}' where id = '$$ || :'p2' || $$'$$, 'sfm_discuss', 'Besprechungen nicht direkt');
select public.sfm_discuss(:'mt', :'p1', 'Nachschub klären');
select public.sfm_discuss(:'mt', :'p1', 'Nachschub über Kanban');
select public.t_ok((select jsonb_array_length(discussed) = 1 and discussed->0->>'decision' = 'Nachschub über Kanban' from public.sfm_meetings where id = :'mt')
                   and (select :'mt'::uuid = any (meetings) from public.sfm_points where id = :'p1'), 'erneut besprochen: Beschluss ersetzt, Meeting beim Punkt');
select public.t_err($$select public.sfm_push_lang('$$ || :'p1' || $$')$$, 'Langfristmaßnahme, Verantwortliche', 'Langfristmaßnahme nur vollständig');
update public.sfm_points set lang = 'Kanban-Regal am Band 2 einrichten', lang_owner = 'A. Beispiel', lang_due = :'today'::date + 21 where id = :'p1';
select (public.sfm_push_lang(:'p1')).id as m3 \gset
select public.t_ok((select measure_id = :'m3' from public.sfm_points where id = :'p1') and (select ref_type = 'sfm' and ref_id = :'p1' and phase = 'Shopfloor' from public.measures where id = :'m3'),
  'Langfristmaßnahme ins Cockpit übergeben');
select public.t_err($$select public.sfm_close('$$ || :'p1' || $$', 'erledigt')$$, 'noch offen', 'Schließen mit offener Langfristmaßnahme abgelehnt');
update public.measures set done_at = now() where id = :'m3';
select public.sfm_close(:'p1', 'Kanban läuft');
select public.t_ok((select closed_at is not null from public.sfm_points where id = :'p1'), 'Punkt geschlossen');
select public.t_err($$update public.sfm_points set title = 'Nachträglich' where id = '$$ || :'p1' || $$'$$, 'unveränderlich', 'geschlossener Punkt unveränderlich');
select public.sfm_reopen(:'p1', 'Regal wieder leer');
select public.t_ok((select closed_at is null and close_note like 'Wieder geöffnet: Regal%' from public.sfm_points where id = :'p1'), 'Punkt wieder geöffnet mit Grund');
select (public.sfm_escalate(:'p2', '{"error_type":"Arbeitssicherheit","location":"Durchgang Halle 1","description":"Stolperstelle"}')).id as a3 \gset
select public.t_ok((select defect_id is not null and analysis_id = :'a3' from public.sfm_points where id = :'p2')
                   and (select d.status = 'in_arbeit' and d.reporter = :'bear' from public.defects d join public.analyses a on a.defect_id = d.id where a.id = :'a3'),
  'Eskalation: Meldung und Analyse angelegt, Punkt verknüpft');
select public.t_err($$select public.sfm_escalate('$$ || :'p2' || $$', null)$$, 'bereits eskaliert', 'nicht zweimal eskalieren');
select public.t_err($$select public.sfm_meeting_close('$$ || :'mt' || $$', null)$$, 'Kennzahlen', 'Abschluss nur mit Kennzahlen');
select (public.sfm_meeting_close(:'mt', '{"open":2,"overdue":0,"newPoints":2,"closed":0}')).hash as mh \gset
select public.t_ok(:'mh' ~ '^[0-9a-f]{64}$', 'Meeting abgeschlossen mit SHA-256 vom Server');
select public.t_err($$select public.sfm_discuss('$$ || :'mt' || $$', '$$ || :'p2' || $$', 'zu spät')$$, 'abgeschlossen', 'nach Abschluss nichts mehr besprechen');
select public.t_err($$update public.sfm_meetings set notes = 'Nachträglich' where id = '$$ || :'mt' || $$'$$, 'unveränderlich', 'abgeschlossenes Meeting unveränderlich');
:AS_LES
select public.t_ok((select count(*) from public.sfm_points where org_id = :ORG_A) = 2, 'Leser sieht die OPL');
select public.t_err($$insert into public.sfm_points (org_id, cat, title) values ('$$ || :ORG_A || $$', 'Q', 'Leser-Punkt')$$, 'row-level', 'Leser bringt keinen Punkt ein');

-- =====================================================================================================
-- 5. Gesamt: kein gefälschter Name, Kette gültig
-- =====================================================================================================
:OP
select public.t_ok(not exists (
  select 1 from (
    select created_by, updated_by from public.defects union all select reporter, reporter from public.defects
    union all select created_by, updated_by from public.defect_photos union all select created_by, updated_by from public.analyses
    union all select created_by, updated_by from public.reports_8d union all select approved_by, approved_by from public.reports_8d
    union all select created_by, updated_by from public.measures union all select created_by, updated_by from public.sfm_points
    union all select moderator, created_by from public.sfm_meetings) t
  where 'Gefälscht' in (created_by, updated_by)), 'kein gefälschter Name in den Qualitätsdaten');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette nach allen Qualitäts-Änderungen gültig');

drop view public.t_last_audit;
select 'Alle Tests bestanden (1e)';
