-- Verhaltenstests AP 1d (Fach-Schemas auf Supabase). Läuft nach 10_core, 20_anbindung und 30_stammdaten in derselben Datenbank
-- (Firma muster-fertigung mit Host, Admin, QM-Leitung „F. Freigabe (QS)“, Bearbeiter, Begrenzt/Melder, Leser; Firma B ist deaktiviert).
-- Bricht beim ersten Fehler ab.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_ADMIN 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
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
select id as emp_b from public.employees where org_id = :ORG_B limit 1 \gset
\set EMP_B '''':emp_b''''
-- Fremde Rolle / Qualifikation in Firma B (für die Prüfung „nur eigene Firma“)
insert into public.org_roles (org_id, title, created_by) values (:ORG_B, 'Fremde Rolle', 'x') returning id as role_b \gset
\set ROLE_B '''':role_b''''
select public.org_today(:ORG_A) as today \gset
\set TODAY '''':today''''
create or replace view public.t_last_audit as
  select l.* from public.audit_log l where l.org_id = (select id from public.organizations where slug = 'muster-fertigung') order by l.id desc limit 1;
grant select on public.t_last_audit to authenticated;

:AS_BEAR
select public.actor_name(:ORG_A) as bear \gset
:AS_FREI
select public.actor_name(:ORG_A) as frei \gset
:AS_BEGR
select public.actor_name(:ORG_A) as begr \gset

-- =====================================================================================================
-- 1. Prozesslandkarte & Organigramm
-- =====================================================================================================
:AS_BEAR
insert into public.org_units (org_id, name, short, dept_code, created_by) values (:ORG_A, 'Qualitätssicherung', 'QS', 'QS', 'Gefälscht') returning id as u_qs \gset
select public.t_ok((select created_by = :'bear' and updated_by = :'bear' and dept_code = 'QS' from public.org_units where id = :'u_qs'), 'Abteilung: Name vom Server, Stammdaten-Abteilung verknüpft');
select public.t_ok((select entity_type = 'struktur' and action = 'insert' and by_name = :'bear' from public.t_last_audit), 'Abteilung im Audit-Trail');
select public.t_err($$insert into public.org_units (org_id, name, dept_code, created_by) values ('$$ || :ORG_A || $$', 'QS zwei', 'QS', '')$$, 'duplicate|org_units_dept_uq', 'Stammdaten-Abteilung nur einmal aktiv verknüpft');
select public.t_err($$insert into public.org_units (org_id, name, dept_code, created_by) values ('$$ || :ORG_A || $$', 'Unbekannt', 'XX', '')$$, 'nicht aktiv', 'unbekannte Stammdaten-Abteilung abgelehnt');
insert into public.org_units (org_id, name, short, parent_id, created_by) values (:ORG_A, 'Messraum', 'MR', :'u_qs', '') returning id as u_mr \gset
insert into public.org_roles (org_id, title, unit_id, holder, created_by) values (:ORG_A, 'QM-Leitung', :'u_qs', 'F. Freigabe', '') returning id as r_qm \gset
select public.t_err($$insert into public.org_roles (org_id, title, reports_to, created_by) values ('$$ || :ORG_A || $$', 'Fremd unterstellt', '$$ || :ROLE_B || $$', '')$$, 'nicht zu dieser Firma', 'Rolle einer anderen Firma als Vorgesetzte abgelehnt');
insert into public.map_processes (org_id, name, type, sort_order, owner_role_id, doc_ids, created_by) values
  (:ORG_A, 'Unternehmen führen', 'fuehrung', 0, :'r_qm', array['dok-qh-001'], ''),
  (:ORG_A, 'Fertigen', 'kern', 0, :'r_qm', '{}', ''),
  (:ORG_A, 'Prüfen', 'kern', 1, :'r_qm', '{}', ''),
  (:ORG_A, 'Montieren', 'kern', 2, :'r_qm', '{}', ''),
  (:ORG_A, 'Einkaufen', 'unterstuetzung', 0, :'r_qm', '{}', '');
select public.t_ok((select doc_ids = array['dok-qh-001'] from public.map_processes where org_id = :ORG_A and name = 'Unternehmen führen'), 'Dokument-Verweis als Text (Dokumente noch lokal)');
select public.t_err($$insert into public.map_processes (org_id, name, type, owner_role_id, created_by) values ('$$ || :ORG_A || $$', 'Fremd geführt', 'kern', '$$ || :ROLE_B || $$', '')$$, 'nicht zu dieser Firma', 'Prozessverantwortung einer anderen Firma abgelehnt');
select array_agg(id order by name desc) as kern_ids from public.map_processes where org_id = :ORG_A and type = 'kern' \gset
select public.map_reorder(:ORG_A, 'kern', :'kern_ids') as n_mr \gset
select public.t_ok((select string_agg(name, ',' order by sort_order) from public.map_processes where org_id = :ORG_A and type = 'kern' and active) = 'Prüfen,Montieren,Fertigen', 'map_reorder: neue Reihenfolge');
select public.t_ok((select updated_by = :'bear' from public.map_processes where org_id = :ORG_A and name = 'Fertigen'), 'map_reorder: Name vom Server');
select public.t_err($$select public.map_reorder('$$ || :ORG_A || $$', 'kern', (select array_agg(id) from public.map_processes where org_id = '$$ || :ORG_A || $$' and type = 'kern' and name <> 'Prüfen'))$$, 'neu laden', 'map_reorder: unvollständige Reihenfolge abgelehnt');
update public.map_processes set active = false, retire_reason = 'Zusammengelegt mit Fertigen' where org_id = :ORG_A and name = 'Montieren';
select public.t_ok((select text = 'Wieder aktiviert' or text = 'Deaktiviert' or text like 'Geändert%' from public.t_last_audit) and (select changes ? 'retire_reason' from public.t_last_audit), 'Stilllegen mit Grund im Audit-Trail');
select public.t_err($$select public.map_release('$$ || :ORG_A || $$', 'Erste Freigabe der Landkarte', 'Gefälscht')$$, 'nur die QM-Leitung', 'Bearbeiter gibt nicht frei');
:AS_LES
select public.t_ok((select count(*) from public.map_processes where org_id = :ORG_A) >= 5, 'Leser sieht die Landkarte');
select public.t_err($$insert into public.org_units (org_id, name, created_by) values ('$$ || :ORG_A || $$', 'Leser-Abteilung', '')$$, 'row-level', 'Leser legt nichts an');
:AS_FREI
select (public.map_release(:ORG_A, 'Erste Freigabe der Landkarte', 'Gefälscht')).id as rel \gset
select public.t_ok((select by_name = :'frei' and version = 1 from public.map_releases where id = :'rel'), 'Freigabe: Name vom Server');
select public.t_ok((select action = 'release' and entity_type = 'struktur' and text like 'Prozesslandkarte & Organigramm freigegeben – Stand 1:%' from public.t_last_audit), 'Freigabe im Audit-Trail');
select public.t_ok((select state = 'aktuell' from public.map_state where org_id = :ORG_A), 'Landkarte nach Freigabe aktuell');
select public.map_apply_template(:ORG_A, '{"units":[{"key":"u1","name":"Vertrieb","short":"VT"}],"roles":[{"key":"r1","title":"Vertriebsleitung","unit":"u1"}],"processes":[{"name":"Verkaufen","type":"kern","owner":"r1"}]}', 'ergaenzen', 'Gefälscht') as tpl \gset
select public.t_ok((select created_by = :'frei' from public.map_processes where org_id = :ORG_A and name = 'Verkaufen'), 'KI-Vorlage: Name vom Server');
select public.t_ok((select state = 'geaendert' from public.map_state where org_id = :ORG_A), 'Landkarte nach Änderung „geändert“');

-- =====================================================================================================
-- 2. Schulungen & Qualifikationen
-- =====================================================================================================
:AS_FREI
select public.picklist_init(:ORG_A, '{"qualiKategorien":[{"id":"qualiKategorien:maschine","label":"Maschine"},{"id":"qualiKategorien:sicherheit","label":"Sicherheit"}],"risikoKategorien":[{"id":"risikoKategorien:prozess","label":"Prozess"},{"id":"risikoKategorien:lieferant","label":"Lieferant"}]}', null) as pi \gset
:AS_BEAR
insert into public.skills (org_id, name, category, interval_months, teams, workplace_id, created_by) values (:ORG_A, 'Messschieber bedienen', 'qualiKategorien:maschine', 1, array['Montage'], 'ap-mess-01', 'Gefälscht') returning id as sk1 \gset
insert into public.skills (org_id, name, category, interval_months, teams, created_by) values (:ORG_A, 'Unterweisung Arbeitssicherheit', 'qualiKategorien:sicherheit', 12, array['*'], '') returning id as sk2 \gset
select public.t_ok((select created_by = :'bear' and workplace_id = 'ap-mess-01' from public.skills where id = :'sk1'), 'Qualifikation: Name vom Server, Arbeitsplatz als Text');
select public.employee_save(:ORG_A, ('{"id":"11111111-1111-4111-8111-000000000001","firstName":"Max","lastName":"Muster","personalNr":"2101","team":"Montage","position":"Monteur","startDate":"2026-01-05","extraSkills":["' || :'sk2' || '"],"exemptSkills":[]}')::jsonb,
  '{"phone":"+43 660 1234567","email":"max.muster@example.com","smsConsent":true}') as e1 \gset
select public.employee_save(:ORG_A, '{"id":"11111111-1111-4111-8111-000000000002","firstName":"Anna","lastName":"Beispiel","personalNr":"2102","team":"Montage","position":"Prüferin","startDate":"2026-02-01"}', null) as e2 \gset
select public.t_ok((select created_by = :'bear' and extra_skills = array[:'sk2'::uuid] from public.employees where id = :'e1'), 'Mitarbeiter angelegt, Name vom Server');
select public.t_ok((select sms_consent and consent_at is not null from public.employee_contacts where employee_id = :'e1'), 'Kontaktdaten mit Einwilligungszeitpunkt');
select public.t_ok(not exists (select 1 from public.audit_log where org_id = :ORG_A and entity_type = 'schulung' and (changes::text like '%1234567%' or changes::text like '%max.muster%' or text like '%1234567%')),
  'Kontaktdaten stehen nicht im Audit-Trail');
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and entity_type = 'schulung' and entity_id = :'e1' and text = 'Kontaktdaten geändert: E-Mail, Telefon, SMS-Einwilligung'),
  'Kontaktdaten: nur Feldnamen protokolliert');
select public.employee_save(:ORG_A, '{"id":"11111111-1111-4111-8111-000000000001","position":"Vorarbeiter"}', null) as e1b \gset
select public.t_ok((select position = 'Vorarbeiter' and extra_skills = array[:'sk2'::uuid] and first_name = 'Max' from public.employees where id = :'e1'), 'employee_save: nicht genannte Felder bleiben');
select public.t_err($$select public.employee_save('$$ || :ORG_A || $$', '{"id":"11111111-1111-4111-8111-000000000003","firstName":"X","lastName":"Y","team":"Montage","startDate":"2026-01-01","extraSkills":["$$ || :EMP_B || $$"]}', null)$$,
  'nicht zu dieser Firma', 'Qualifikation einer anderen Firma abgelehnt');
select public.t_err($$select public.employee_save('$$ || :ORG_A || $$', '{"id":"$$ || :EMP_B || $$","firstName":"Übernahme"}', null)$$, 'nicht zu dieser Firma', 'Mitarbeiter einer anderen Firma nicht änderbar');
:AS_LES
select public.t_ok((select count(*) from public.employees where id in (:'e1', :'e2')) = 2 and (select count(*) from public.employee_contacts where org_id = :ORG_A) = 0, 'Leser: Matrix ja, Kontaktdaten nein');
:AS_BEGR
select public.t_ok((select count(*) from public.employees where org_id = :ORG_A) = 0 and (select count(*) from public.skills where org_id = :ORG_A) = 0, 'Melder sieht keine Kompetenzmatrix');
:AS_BEAR
-- Nachweis direkt eintragen: Gültigkeit rechnet der Server (31.01. + 1 Monat → 28.02.)
insert into public.training_records (org_id, employee_id, skill_id, status, trained_at, trainer, valid_until, effective, created_by)
  values (:ORG_A, :'e1', :'sk1', 'geschult', '2026-01-31', 'A. Beispiel', '2099-12-31', true, 'Gefälscht') returning id as tr1 \gset
select public.t_ok((select valid_until = '2026-02-28' and created_by = :'bear' from public.training_records where id = :'tr1'), 'Nachweis: Gültigkeit vom Server (Monatsende)');
select public.t_err($$insert into public.training_records (org_id, employee_id, skill_id, status, trained_at, trainer, effective, created_by) values ('$$ || :ORG_A || $$', '$$ || :'e1' || $$', '$$ || :'sk1' || $$', 'geschult', current_date + 30, 'X. Y', true, '')$$,
  'Zukunft', 'Nachweis mit Datum in der Zukunft abgelehnt');
select public.t_err($$update public.training_records set trainer = 'Geändert' where id = '$$ || :'tr1' || $$'$$, 'unveränderlich', 'geschulter Nachweis unveränderlich');
-- Schulung planen, durchführen
select public.t_err($$select public.training_session_plan('$$ || :ORG_A || $$', '{"skillId":"$$ || :'sk2' || $$","date":"2020-01-01","time":"08:00","durationMin":60,"location":"Halle 1","trainer":"Sicherheitsfachkraft","participants":["$$ || :'e1' || $$"]}')$$,
  'Vergangenheit', 'Termin in der Vergangenheit abgelehnt');
select public.training_session_plan(:ORG_A, ('{"id":"22222222-2222-4222-8222-000000000001","skillId":"' || :'sk2' || '","date":"' || :'today' || '","time":"07:30","durationMin":60,"location":"Schulungsraum","trainer":"Sicherheitsfachkraft","participants":["' || :'e1' || '","' || :'e2' || '"],"note":""}')::jsonb) as s1 \gset
select public.t_ok((select count(*) = 2 and bool_and(status = 'geplant' and created_by = :'bear') from public.training_records where session_id = :'s1'), 'Planen: je Teilnehmer ein geplanter Nachweis');
select public.t_err($$select public.training_session_complete('$$ || :'s1' || $$', array['$$ || :'e1' || $$']::uuid[], false, '')$$, 'Wirksamkeit', 'Abschluss ohne Wirksamkeit abgelehnt');
select public.training_session_complete(:'s1', array[:'e1'::uuid], true, 'Fragen geprüft') as sc \gset
select public.t_ok((select status = 'geschult' and trained_at = :'today'::date and valid_until = (:'today'::date + interval '12 months')::date from public.training_records where session_id = :'s1' and employee_id = :'e1'), 'anwesend → geschult, gültig 12 Monate');
select public.t_ok((select status = 'abgesagt' and note = 'nicht teilgenommen' from public.training_records where session_id = :'s1' and employee_id = :'e2'), 'abwesend → abgesagt');
select public.t_ok((select status = 'durchgefuehrt' and done_at is not null from public.training_sessions where id = :'s1'), 'Termin durchgeführt');
select public.t_err($$select public.training_session_cancel('$$ || :'s1' || $$', 'Zu spät abgesagt')$$, 'bereits abgeschlossen', 'durchgeführter Termin nicht absagbar');
-- Absagen und Austritt
select public.training_session_plan(:ORG_A, ('{"skillId":"' || :'sk1' || '","date":"' || (:'today'::date + 7) || '","time":"13:00","durationMin":90,"location":"Messraum","trainer":"A. Beispiel","participants":["' || :'e1' || '","' || :'e2' || '"]}')::jsonb) as s2 \gset
select public.training_session_plan(:ORG_A, ('{"skillId":"' || :'sk1' || '","date":"' || (:'today'::date + 14) || '","time":"13:00","durationMin":90,"location":"Messraum","trainer":"A. Beispiel","participants":["' || :'e2' || '"]}')::jsonb) as s3 \gset
select public.training_session_plan(:ORG_A, ('{"skillId":"' || :'sk2' || '","date":"' || (:'today'::date + 3) || '","time":"09:00","durationMin":30,"location":"Halle 2","trainer":"Sicherheitsfachkraft","participants":["' || :'e1' || '"]}')::jsonb) as s4 \gset
select public.training_session_cancel(:'s4', 'Trainer krank');
select public.t_ok((select status = 'abgesagt' and note like '%Abgesagt: Trainer krank' from public.training_sessions where id = :'s4')
  and (select bool_and(status = 'abgesagt' and note = 'Termin abgesagt') from public.training_records where session_id = :'s4'), 'Absagen: Termin und Nachweise abgesagt');
select public.employee_retire(:'e2', 'Ausgeschieden zum Monatsende') as ret \gset
select public.t_ok((select not active and left_at = :'today'::date and left_reason = 'Ausgeschieden zum Monatsende' from public.employees where id = :'e2'), 'Austritt mit Datum und Grund');
select public.t_ok((select participants = array[:'e1'::uuid] and status = 'geplant' from public.training_sessions where id = :'s2'), 'Austritt: aus geplantem Termin genommen');
select public.t_ok((select status = 'abgesagt' and note like '%einziger Teilnehmer ausgetreten' from public.training_sessions where id = :'s3'), 'Austritt: Termin ohne Teilnehmer abgesagt');
select public.t_ok((select bool_and(status = 'abgesagt' and note = 'ausgetreten') from public.training_records where employee_id = :'e2' and session_id in (:'s2', :'s3')), 'Austritt: geplante Nachweise abgesagt');
select public.t_ok((select status = 'abgesagt' and note = 'nicht teilgenommen' from public.training_records where session_id = :'s1' and employee_id = :'e2'), 'Austritt: frühere Nachweise bleiben unverändert');
select public.t_err($$select public.employee_save('$$ || :ORG_A || $$', '{"id":"$$ || :'e2' || $$","position":"X"}', null)$$, 'Ausgetretene', 'Ausgetretene nicht mehr änderbar');
select public.t_err($$select public.training_session_plan('$$ || :ORG_A || $$', '{"skillId":"$$ || :'sk1' || $$","date":"$$ || (:'today'::date + 7) || $$","time":"13:00","durationMin":90,"location":"Messraum","trainer":"A. Beispiel","participants":["$$ || :'e2' || $$"]}')$$,
  'ausgetreten', 'Ausgetretene nicht einplanbar');
:AS_LES
select public.t_err($$select public.training_session_cancel('$$ || :'s2' || $$', 'Leser sagt ab')$$, 'keine Berechtigung', 'Leser sagt nicht ab');

-- =====================================================================================================
-- 3. Anlagen & Prüfmittel
-- =====================================================================================================
:AS_BEAR
select (public.asset_create(:ORG_A, '{"id":"33333333-3333-4333-8333-000000000001","kind":"maschine","name":"Drehmaschine DM-1","location":"Halle 1","workplaceId":"ap-dreh-01","checkKind":"Wartung","intervalMonths":12,"warnDays":30,"owner":"M. Muster","lastCheck":"2026-01-31"}')).nr as nr1 \gset
select public.t_ok(:'nr1' = 'AN-001', 'erste Maschine AN-001');
select public.t_ok((select next_due = '2027-01-31' and workplace_id = 'ap-dreh-01' and created_by = :'bear' from public.assets where nr = 'AN-001' and org_id = :ORG_A), 'Fälligkeit aus letzter Prüfung, Arbeitsplatz als Text');
select public.t_ok((select kind = 'anlage' and by_name = :'bear' and text like 'Maschine AN-001 angelegt%' from public.asset_events where asset_id = '33333333-3333-4333-8333-000000000001'), 'Historie: angelegt mit Server-Namen');
insert into public.assets (org_id, nr, kind, name, location, check_kind, owner, created_by) values (:ORG_A, 'AN-010', 'maschine', 'Fräse alt', 'Halle 2', 'Wartung', 'M. Muster', 'Gefälscht');
select (public.asset_create(:ORG_A, '{"kind":"maschine","name":"Presse P-2","location":"Halle 2","checkKind":"UVV-Prüfung","intervalMonths":12,"owner":"M. Muster"}')).nr as nr2 \gset
select (public.asset_create(:ORG_A, '{"id":"33333333-3333-4333-8333-000000000002","kind":"pruefmittel","name":"Messschieber 150 mm","location":"Messraum","checkKind":"Kalibrierung","intervalMonths":12,"blockOnExpiry":true,"owner":"A. Beispiel"}')).nr as nr3 \gset
select public.t_ok(:'nr2' = 'AN-011' and :'nr3' = 'PM-001', 'Nummern: nach eigener Nummer weitergezählt, Prüfmittel getrennt');
select public.t_ok((select created_by = :'bear' from public.assets where nr = 'AN-010' and org_id = :ORG_A), 'direktes Anlegen: Name vom Server');
select (public.asset_update('33333333-3333-4333-8333-000000000001', '{"intervalMonths":6,"location":"Halle 1 / Bucht 3"}', 'Intervall (Monate): „12“ → „6“ · Standort geändert')).next_due as nd \gset
select public.t_ok(:'nd' = '2026-07-31', 'Intervall geändert → Fälligkeit neu aus letzter Prüfung');
select public.t_ok((select text = 'Intervall (Monate): „12“ → „6“ · Standort geändert' and by_name = :'bear' from public.asset_events where asset_id = '33333333-3333-4333-8333-000000000001' and kind = 'aenderung'), 'Änderung in der Historie');
select public.t_err($$select public.asset_update('33333333-3333-4333-8333-000000000001', '{"locked":false}', 'x')$$, 'nicht änderbar', 'Sperre nicht über asset_update');
select public.asset_doc_add('33333333-3333-4333-8333-000000000001', ('{"title":"Bedienungsanleitung DM-1","kind":"anleitung","file":{"path":"local/f-1","name":"dm1.pdf","type":"application/pdf","size":2048,"sha256":"' || repeat('a', 64) || '"}}')::jsonb) as doc1 \gset
select public.t_ok((select by_name = :'bear' and file_path = 'local/f-1' from public.asset_documents where id = :'doc1'), 'Dokument mit lokalem Pfad und Server-Namen');
select public.asset_doc_retire(:'doc1');
select public.t_ok((select not active from public.asset_documents where id = :'doc1') and (select count(*) = 2 from public.asset_events where asset_id = '33333333-3333-4333-8333-000000000001' and kind = 'dokument'), 'Dokument ungültig + Historie');
:AS_BEGR
select (public.asset_report_defect('33333333-3333-4333-8333-000000000002', 'Messschnabel verbogen', 'Gefälscht')).locked as lk \gset
select public.t_ok((select locked and locked_by = :'begr' from public.assets where id = '33333333-3333-4333-8333-000000000002'), 'Melder meldet Defekt: Name vom Server');
select public.t_ok((select by_name = :'begr' from public.asset_events where asset_id = '33333333-3333-4333-8333-000000000002' and kind = 'defekt'), 'Defekt in der Historie mit Server-Namen');
select public.t_err($$select public.asset_update('33333333-3333-4333-8333-000000000002', '{"name":"Melder ändert"}', 'x')$$, 'keine Berechtigung', 'Melder ändert keine Stammdaten');
:AS_BEAR
select (public.asset_repaired('33333333-3333-4333-8333-000000000002', 'Messschnabel gerichtet und geprüft', 'Gefälscht')).needs_check as nc \gset
select public.t_ok(:'nc'::boolean, 'Prüfmittel nach Reparatur gesperrt bis Prüfung');
select (public.asset_record_check('33333333-3333-4333-8333-000000000002', :'today'::date, 'io', '', 'Gefälscht', 'local/f-2', 'kal.pdf', repeat('b', 64))).locked as lk2 \gset
select public.t_ok(not :'lk2'::boolean and (select ampel = 'gruen' from public.assets_with_status where id = '33333333-3333-4333-8333-000000000002'), 'Prüfung i.O. → frei, Ampel grün');
select public.t_ok((select bool_and(by_name = :'bear') from public.asset_events where asset_id = '33333333-3333-4333-8333-000000000002' and kind in ('reparatur', 'pruefung')), 'Reparatur und Prüfung mit Server-Namen');
select public.t_err($$select public.asset_retire('33333333-3333-4333-8333-000000000001', 'kurz')$$, 'mind. 10', 'Ausscheiden ohne Grund abgelehnt');
select (public.asset_retire('33333333-3333-4333-8333-000000000001', 'Durch Neuanschaffung ersetzt')).active as act \gset
select public.t_ok(not :'act'::boolean and (select text = 'Durch Neuanschaffung ersetzt' from public.asset_events where asset_id = '33333333-3333-4333-8333-000000000001' and kind = 'ausgeschieden'), 'Ausscheiden mit Grund in der Historie');
select public.t_err($$select public.asset_update('33333333-3333-4333-8333-000000000001', '{"name":"Neu"}', 'x')$$, 'Ausgeschiedene', 'Ausgeschiedene Anlage unveränderlich');
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'asset') >= 6, 'Anlagen im Audit-Trail');
:AS_LES
select public.t_err($$select public.asset_create('$$ || :ORG_A || $$', '{"kind":"maschine","name":"Leser-Maschine","location":"X","checkKind":"Wartung","owner":"X"}')$$, 'nur Bearbeiter', 'Leser legt keine Anlage an');
:AS_ANON
select public.t_err($$select public.asset_create('$$ || :ORG_A || $$', '{}')$$, 'permission denied', 'Anonym: keine Anlagen-RPC');

-- =====================================================================================================
-- 4. Risiken & Managementbewertung
-- =====================================================================================================
:AS_BEAR
insert into public.risks (org_id, nr, kind, title, category, process_id, asset_id, impact, likelihood, strategy, owner, review_date, created_by)
  values (:ORG_A, '', 'risiko', 'Lieferverzug Rohmaterial', 'risikoKategorien:lieferant', 'p-lokal-1', '33333333-3333-4333-8333-000000000002', 4, 3, 'vermindern', 'M. Muster', :'today'::date + 180, 'Gefälscht') returning id as rk1, nr as rk1nr \gset
insert into public.risks (org_id, nr, kind, title, category, impact, likelihood, strategy, owner, review_date, created_by)
  values (:ORG_A, '', 'chance', 'Neuer Kunde Medizintechnik', 'risikoKategorien:prozess', 3, 3, 'nutzen', 'M. Muster', :'today'::date + 180, '') returning nr as ch1nr \gset
select public.t_ok(:'rk1nr' = 'R-001' and :'ch1nr' = 'C-001', 'Risiko R-001, Chance C-001 vom Server');
select public.t_ok((select created_by = :'bear' and process_id = 'p-lokal-1' from public.risks where id = :'rk1'), 'Risiko: Name vom Server, Prozess-Verweis als Text');
select public.t_err($$update public.risks set accepted_at = now(), accepted_reason = 'Bearbeiter versucht zu akzeptieren, geht nicht' where id = '$$ || :'rk1' || $$'$$, 'nur die QM-Leitung', 'Bearbeiter akzeptiert nicht');
select public.t_err($$update public.risks set eff_at = now(), eff_impact = 2, eff_likelihood = 2, eff_note = 'Wirksam ohne Maßnahme' where id = '$$ || :'rk1' || $$'$$, 'alle Maßnahmen erledigt', 'Wirksamkeit ohne Maßnahme abgelehnt');
:AS_FREI
update public.risks set accepted_at = '2000-01-01', accepted_by = 'Gefälscht', accepted_reason = 'Restrisiko bewusst getragen bis zur Lieferantenentwicklung' where id = :'rk1';
select public.t_ok((select accepted_by = :'frei' and accepted_at > now() - interval '1 minute' from public.risks where id = :'rk1'), 'Akzeptanz: Name und Zeit vom Server');
:AS_BEAR
insert into public.risk_measures (org_id, risk_id, title, owner, due, created_by) values (:ORG_A, :'rk1', 'Zweiten Lieferanten freigeben', 'A. Beispiel', :'today'::date - 1, 'Gefälscht') returning id as rm1 \gset
select public.t_ok((select accepted_at is null from public.risks where id = :'rk1'), 'neue Maßnahme setzt Akzeptanz zurück');
select public.t_ok((select measures_overdue = 1 and status = 'in_behandlung' from public.risks_with_status where id = :'rk1'), 'überfällig nach Firmen-Zeitzone');
update public.risk_measures set done_at = '2000-01-01' where id = :'rm1';
select public.t_ok((select done_at > now() - interval '1 minute' and updated_by = :'bear' from public.risk_measures where id = :'rm1'), 'Erledigt: Zeit vom Server');
update public.risks set eff_at = '2000-01-01', eff_by = 'Gefälscht', eff_impact = 2, eff_likelihood = 2, eff_note = 'Zweitlieferant liefert seit drei Monaten termingerecht' where id = :'rk1';
select public.t_ok((select eff_by = :'bear' and eff_at > now() - interval '1 minute' and status = 'gemindert' from public.risks_with_status where id = :'rk1'), 'Wirksamkeit: Name vom Server, Status gemindert');
update public.risks set active = false, close_reason = 'Risiko dauerhaft beseitigt' where id = :'rk1';
select public.t_ok((select closed_at is not null and status = 'geschlossen' from public.risks_with_status where id = :'rk1'), 'Geschlossen mit Zeit vom Server');
select public.t_err($$update public.risks set title = 'Nachträglich geändert' where id = '$$ || :'rk1' || $$'$$, 'unveränderlich', 'geschlossenes Risiko unveränderlich');
:AS_BEGR
select public.t_ok((select count(*) from public.risks where org_id = :ORG_A) = 0, 'Melder sieht keine Risiken');
:AS_BEAR
insert into public.management_reviews (org_id, nr, year, period_from, period_to, created_by) values (:ORG_A, '', 2026, '2026-01-01', '2026-12-31', 'Gefälscht') returning id as mb \gset
select public.t_ok((select nr = 'MB-2026' and created_by = :'bear' from public.management_reviews where id = :'mb'), 'Managementbewertung MB-2026 vom Server');
update public.management_reviews set ai_summary = repeat('Die Bewertung des QM-Systems zeigt stabile Prozesse. ', 3), ai_accepted_by = 'Gefälscht' where id = :'mb';
select public.t_ok((select ai_accepted_by = :'bear' and ai_accepted_at is not null from public.management_reviews where id = :'mb'), 'Bewertung übernommen: Name vom Server');
select public.t_err($$update public.management_reviews set feedback = 'Bearbeiter schreibt Stellungnahme' where id = '$$ || :'mb' || $$'$$, 'Geschäftsführung', 'Stellungnahme nicht durch Bearbeiter');
insert into public.review_decisions (org_id, review_id, kind, text, owner, due, created_by) values (:ORG_A, :'mb', 'verbesserung', 'Zweitlieferanten für alle A-Teile aufbauen', 'Einkauf', :'today'::date + 90, '');
:AS_FREI
update public.management_reviews set feedback = 'Die Geschäftsführung trägt die Bewertung mit.' where id = :'mb';
select (public.review_sign(:'mb', '{"risiken":1}', 'Gefälscht')).signed_by as sb \gset
select public.t_ok(:'sb' = :'frei', 'Freigabe: Name vom Server');
select public.t_ok((select action = 'release' and entity_type = 'review' and text like 'Gelesen & freigegeben durch ' || :'frei' || '%' from public.t_last_audit), 'Freigabe im Audit-Trail');
select public.t_err($$update public.management_reviews set context = 'Nachträglich' where id = '$$ || :'mb' || $$'$$, 'unveränderlich', 'freigegebene Bewertung unveränderlich');

-- =====================================================================================================
-- 5. Gesamt: kein gefälschter Name, Kette gültig
-- =====================================================================================================
:OP
select public.t_ok(not exists (
  select 1 from (
    select created_by, updated_by from public.org_units union all select created_by, updated_by from public.org_roles union all select created_by, updated_by from public.map_processes
    union all select created_by, updated_by from public.employees union all select created_by, updated_by from public.skills union all select created_by, updated_by from public.training_sessions
    union all select created_by, updated_by from public.training_records union all select created_by, updated_by from public.assets union all select created_by, updated_by from public.risks
    union all select created_by, updated_by from public.risk_measures union all select created_by, updated_by from public.management_reviews union all select created_by, updated_by from public.review_decisions
    union all select by_name, by_name from public.asset_events union all select by_name, by_name from public.asset_documents union all select by_name, by_name from public.map_releases
    union all select accepted_by, eff_by from public.risks union all select signed_by, ai_accepted_by from public.management_reviews union all select locked_by, locked_by from public.assets) t
  where 'Gefälscht' in (created_by, updated_by)), 'kein gefälschter Name in den Fachdaten');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette nach allen Fachdaten-Änderungen gültig');

drop view public.t_last_audit;
select 'Alle Tests bestanden (1d)';
