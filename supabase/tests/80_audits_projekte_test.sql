-- Verhaltenstests AP 1h (Audits & Projekte). Läuft nach 10_core … 70_fmea_pareto in derselben Datenbank.
-- Bricht beim ersten Fehler ab.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEGR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
select id as org_b from public.organizations where slug = 'beispiel-werk' \gset
\set ORG_A '''':org_a''''
\set ORG_B '''':org_b''''
select extract(year from public.org_today(:ORG_A))::int as yr \gset
select id as proc_a from public.map_processes where org_id = :ORG_A order by sort_order limit 1 \gset
insert into public.map_processes (org_id, name, type, created_by) values (:ORG_B, 'Fremder Prozess', 'kern', '') returning id as proc_b \gset
create or replace view public.t_last_audit as
  select l.* from public.audit_log l where l.org_id = (select id from public.organizations where slug = 'muster-fertigung') order by l.id desc limit 1;
grant select on public.t_last_audit to authenticated;

-- =====================================================================================================
-- 1. Audit anlegen: Nummer, Status, Verweise, Rechte
-- =====================================================================================================
:AS_BEGR
select public.t_err($$insert into public.audits (org_id, kind, title, audit_date) values ('$$ || :ORG_A || $$', 'system', 'Melder-Audit', current_date)$$, 'row-level|policy', 'Melder legt kein Audit an');
:AS_LES
select public.t_err($$insert into public.audits (org_id, kind, title, audit_date) values ('$$ || :ORG_A || $$', 'system', 'Leser-Audit', current_date)$$, 'row-level|policy', 'Leser legt kein Audit an');
:AS_BEAR
select public.t_err($$insert into public.audits (org_id, kind, title, audit_date, process_id) values ('$$ || :ORG_A || $$', 'prozess', 'Fremd', current_date, '$$ || :'proc_b' || $$')$$, 'Landkarte', 'Prozess einer fremden Firma abgelehnt');
insert into public.audits (org_id, kind, title, audit_date, lead, process_id, process, status, released_by, hash, questions, created_by)
  values (:ORG_A, 'prozess', 'Prozessaudit Montage', current_date + 7, 'A. Auditor', :'proc_a', 'Montage', 'abgeschlossen', 'Gefälscht', 'x',
          '[{"id":"q1","ref":"P1","text":"Ist die Arbeitsanweisung aktuell?"},{"id":"q2","ref":"P2","text":"Werden Prüfmittel überwacht?"}]', 'Gefälscht')
  returning id as au, nr as au_nr, status as au_st, released_by as au_rb \gset
select public.t_ok(:'au_nr' = 'AU-' || :yr || '-001' and :'au_st' = 'geplant' and :'au_rb' = '', 'neues Audit: Nummer vom Server, Geplant, keine Freigabe');
update public.audits set status = 'bericht', summary = 'Erster Eindruck gut' where id = :'au';
select public.t_ok((select status from public.audits where id = :'au') = 'geplant', 'Status nur über RPC (direktes Setzen wirkungslos)');
select public.t_err($$update public.audits set kind = 'system' where id = '$$ || :'au' || $$'$$, 'fest', 'Art eines Audits fest');
select public.t_err($$delete from public.audits where id = '$$ || :'au' || $$'$$, 'permission|lösch|nicht gelöscht', 'Audits nicht löschbar');

-- =====================================================================================================
-- 2. Bewertungen und Feststellungen
-- =====================================================================================================
select public.t_err($$insert into public.audit_answers (org_id, audit_id, qid, rating) values ('$$ || :ORG_A || $$', '$$ || :'au' || $$', 'q9', 'ok')$$, 'Frage gibt es', 'Bewertung nur zu vorhandener Frage');
insert into public.audit_answers (org_id, audit_id, qid, rating, evidence) values (:ORG_A, :'au', 'q1', 'ok', 'AA-12 Rev. 3 am Platz');
select public.t_ok((select status from public.audits where id = :'au') = 'durchfuehrung', 'erste Bewertung startet das Audit');
select public.t_ok((select entity_id from public.t_last_audit) = :'au' and (select ref from public.t_last_audit) = :'au_nr' and (select changes->>'_label' from public.t_last_audit) = 'q1',
                   'Bewertung im Audit-Trail am Audit (mit Frage)');
select public.t_err($$insert into public.audit_answers (org_id, audit_id, qid, rating) values ('$$ || :ORG_A || $$', '$$ || :'au' || $$', 'q1', 'vp')$$, 'duplicate|unique', 'je Frage eine Bewertung');
insert into public.audit_answers (org_id, audit_id, qid, rating) values (:ORG_A, :'au', 'q2', 'neben');
insert into public.audit_findings (org_id, audit_id, nr, qid, ref, kind, text, closed_at, effective) values (:ORG_A, :'au', 'X-99', 'q2', 'P2', 'neben', 'Messschieber ohne Kalibriermarke', now(), 'egal')
  returning id as f1, nr as f1_nr, coalesce(closed_at::text, '') as f1_closed \gset
select public.t_ok(:'f1_nr' = :'au_nr' || '-F01' and :'f1_closed' = '', 'Feststellung: Nummer vom Server, offen');
insert into public.audit_findings (org_id, audit_id, ref, kind, text) values (:ORG_A, :'au', '–', 'vp', 'Beschriftung der Behälter verbessern') returning id as f2, nr as f2_nr \gset
select public.t_ok(:'f2_nr' = :'au_nr' || '-F02', 'fortlaufende Feststellungs-Nummer');
update public.audit_findings set removed = true where id = :'f2';
insert into public.audit_findings (org_id, audit_id, ref, kind, text) values (:ORG_A, :'au', '–', 'positiv', 'Sehr saubere Arbeitsplätze') returning nr as f3_nr \gset
select public.t_ok(:'f3_nr' = :'au_nr' || '-F03', 'entfernte Feststellung behält ihre Nummer (keine doppelte Nummer)');
select public.t_err($$update public.audit_findings set removed = false where id = '$$ || :'f2' || $$'$$, 'bleiben entfernt', 'entfernte Feststellung bleibt entfernt');
select public.t_err($$update public.audit_findings set measure_id = 'gibt-es-nicht' where id = '$$ || :'f1' || $$'$$, 'Maßnahme gibt es nicht', 'nur vorhandene Maßnahme verknüpfbar');
insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due) values (:ORG_A, 'audit', :'au', 'Audit', :'f1_nr' || ': Messschieber kalibrieren', 'B. Muster', current_date + 14) returning id as m1 \gset
update public.audit_findings set measure = 'Messschieber kalibrieren', owner = 'B. Muster', due = current_date + 14, measure_id = :'m1' where id = :'f1';
select public.t_err($$update public.audit_findings set removed = true where id = '$$ || :'f1' || $$'$$, 'nicht entfernt', 'Feststellung mit Maßnahme nicht entfernbar');
select public.t_err($$update public.audit_findings set closed_at = now(), effective = 'Kalibriert' where id = '$$ || :'f1' || $$'$$, 'Maßnahme im Cockpit erledigen', 'Abweichung erst nach erledigter Maßnahme schließen');

-- =====================================================================================================
-- 3. Bericht einreichen, zurückgeben, freigeben (Siegel)
-- =====================================================================================================
select public.qaudit_set_status(:'au', 'submit') is not null as ok \gset
select public.t_ok((select status from public.audits where id = :'au') = 'bericht' and (select text from public.t_last_audit) like 'Status: In Durchführung → Bericht in Prüfung%', 'Einreichen per RPC mit Eintrag');
select public.t_err($$update public.audit_answers set note = 'nachträglich' where qid = 'q1'$$, 'gesperrt', 'Bewertungen nach dem Einreichen gesperrt');
select public.t_err($$select public.qaudit_set_status('$$ || :'au' || $$', 'back', '')$$, 'Grund', 'Zurückgeben nur mit Grund');
select public.t_err($$select public.qaudit_release('$$ || :'au' || $$', '{"nr":"x","answers":{},"findings":[]}')$$, 'Freigabe-Recht', 'Bearbeiter gibt nicht frei');
select public.qaudit_set_status(:'au', 'back', 'Nachweis zu P2 fehlt') is not null as ok \gset
select public.t_ok((select text from public.t_last_audit) = 'Bericht zurück an Auditor – „Nachweis zu P2 fehlt“', 'Zurückgeben mit Grund im Audit-Trail');
select public.qaudit_set_status(:'au', 'submit') is not null as ok \gset
:AS_FREI
select public.t_err($$select public.qaudit_release('$$ || :'au' || $$', '{"nr":"AU-0000-999","answers":{},"findings":[]}')$$, 'Ungültiger Freigabe-Stand', 'Freigabe-Stand muss zum Audit passen');
select public.qaudit_release(:'au', '{"nr":"' || :'au_nr' || '","kind":"prozess","answers":{"q1":{"rating":"ok"}},"findings":[["' || :'f1_nr' || '","neben"]],"summary":"Gut"}',
                             'Erfüllungsgrad 50 %, 0 Haupt-, 1 Nebenabweichungen') is not null as ok \gset
select public.actor_name(:ORG_A) as frei \gset
select status, released_by, released_at, hash, release_body from public.audits where id = :'au' \gset
select public.t_ok(:'status' = 'abgeschlossen' and :'released_by' = :'frei', 'Freigabe: abgeschlossen, Name vom Server');
select public.t_ok(:'release_body' = '{"nr":"' || :'au_nr' || '","kind":"prozess","answers":{"q1":{"rating":"ok"}},"findings":[["' || :'f1_nr' || '","neben"]],"summary":"Gut","releasedAt":"' || :'released_at' || '","releasedBy":"' || :'frei' || '"}'
                   and :'hash' = encode(sha256(convert_to(:'release_body', 'UTF8')), 'hex'), 'Siegel = SHA-256 des Inhalts mit angehängter Zeit und Name (Formel der App)');
select public.t_ok((select text from public.t_last_audit) like 'FREIGEGEBEN durch ' || :'frei' || ' – Erfüllungsgrad 50 %%' , 'Freigabe im Audit-Trail');
select public.t_err($$update public.audits set summary = 'geändert' where id = '$$ || :'au' || $$'$$, 'nicht mehr änderbar', 'freigegebenes Audit unveränderlich');
select public.t_err($$update public.audit_findings set text = 'umformuliert' where id = '$$ || :'f1' || $$'$$, 'nur noch Ursache', 'Feststellungstext nach Freigabe fest');
select public.t_err($$insert into public.audit_findings (org_id, audit_id, kind, text) values ('$$ || :ORG_A || $$', '$$ || :'au' || $$', 'vp', 'neu')$$, 'keine neuen', 'keine neuen Feststellungen nach Freigabe');
-- Maßnahme erledigen → Feststellung schließen (Zeitpunkt vom Server)
update public.measures set done_at = now() where id = :'m1';
update public.audit_findings set cause = 'Kalibrierplan fehlte', closed_at = '2000-01-01', effective = 'Kalibriermarke vorhanden, Plan im Cockpit' where id = :'f1';
select public.t_ok((select closed_at > now() - interval '1 minute' from public.audit_findings where id = :'f1'), 'Feststellung geschlossen, Zeitpunkt vom Server');
select public.t_err($$update public.audit_findings set cause = 'anders' where id = '$$ || :'f1' || $$'$$, 'geschlossen', 'geschlossene Feststellung unveränderlich');
select public.t_ok((select bool_and(ok) from public.audits_projekte_verify(:ORG_A) where kind = 'audit'), 'Server-Prüfung des Audit-Siegels ok');
:AS_LES
select public.t_ok((select count(*) from public.audits) = 1 and (select count(*) from public.audit_findings) = 3, 'Leser sieht Audits und Feststellungen');
:AS_BEGR
select public.t_ok((select count(*) from public.audits) + (select count(*) from public.audit_findings) + (select count(*) from public.audit_answers) = 0, 'Melder sieht keine Audits');

-- =====================================================================================================
-- 4. Termine
-- =====================================================================================================
:AS_BEAR
insert into public.audit_events (org_id, type, title, event_date, owner, audit_id) values (:ORG_A, 'ueberwachung', 'Überwachungsaudit Zertifizierer', current_date + 60, 'Q. Leitung', :'au') returning id as ev \gset
select public.t_ok((select entity_id from public.t_last_audit) = 'termine' and (select ref from public.t_last_audit) = 'Termine', 'Termin im Audit-Trail unter „Termine“');
update public.audit_events set done = true where id = :'ev';
select public.t_ok((select done from public.audit_events where id = :'ev'), 'Termin erledigt');
:OP
insert into public.audits (org_id, kind, title, audit_date) values (:ORG_B, 'system', 'Fremdes Audit', current_date) returning id as au_b \gset
:AS_BEAR
select public.t_err($$insert into public.audit_events (org_id, type, title, event_date, audit_id) values ('$$ || :ORG_A || $$', 'sonstiges', 'X', current_date, '$$ || :'au_b' || $$')$$, 'Audit gibt es nicht', 'Termin zu fremdem Audit abgelehnt');

-- =====================================================================================================
-- 5. Projekte: Nummer, Phase/Gates/Hefte nur per RPC, Anforderungen, Plan
-- =====================================================================================================
insert into public.projects (org_id, cls, type, title, lead, start_date, end_date, phase, gates, lh, status)
  values (:ORG_A, 'A', 'produkt', 'Neuer Halter Baureihe 5', 'P. Leiter', current_date, current_date + 180, 4, '[{"phase":0}]', '{"by":"x"}', 'abgeschlossen')
  returning id as pj, nr as pj_nr, phase as pj_ph, status as pj_st \gset
select public.t_ok(:'pj_nr' = 'PJ-' || :yr || '-001' and :pj_ph = 0 and :'pj_st' = 'aktiv' and (select lh is null and gates = '[]' from public.projects where id = :'pj'), 'neues Projekt: Nummer vom Server, Phase 0, keine Gates/Freigaben');
update public.projects set phase = 3, goal = 'Gewicht -15 %' where id = :'pj';
select public.t_ok((select phase = 0 and goal = 'Gewicht -15 %' from public.projects where id = :'pj'), 'Phase nur per Gate, Inhalt änderbar');
select public.t_err($$update public.projects set status = 'abgeschlossen' where id = '$$ || :'pj' || $$'$$, 'Abschluss-Gate', 'Abschließen nur über das Gate');
update public.projects set status = 'pausiert' where id = :'pj';
update public.projects set status = 'aktiv' where id = :'pj';
select public.t_err($$update public.projects set cls = 'B' where id = '$$ || :'pj' || $$'$$, 'fest', 'Klasse fest');
insert into public.project_reqs (org_id, project_id, nr, cat, kind, text, value) values (:ORG_A, :'pj', 'LH-777', 'Funktion', 'muss', 'Halter trägt 50 kg', '≥ 50 kg') returning id as r1, nr as r1_nr \gset
insert into public.project_reqs (org_id, project_id, cat, kind, text) values (:ORG_A, :'pj', 'Umwelt', 'soll', 'Recyclingfähig') returning id as r2, nr as r2_nr \gset
select public.t_ok(:'r1_nr' = 'LH-001' and :'r2_nr' = 'LH-002', 'Anforderungs-Nummern vom Server je Projekt');
select public.t_ok((select entity_type from public.t_last_audit) = 'projekt' and (select entity_id from public.t_last_audit) = :'pj', 'Anforderung im Audit-Trail am Projekt');
insert into public.project_milestones (org_id, project_id, name, due, gate) values (:ORG_A, :'pj', 'Lastenheft freigegeben', current_date + 30, 2) returning id as ms \gset
insert into public.project_tasks (org_id, project_id, title, owner, start_date, end_date, milestone_id) values (:ORG_A, :'pj', 'Anforderungen sammeln', 'P. Leiter', current_date, current_date + 20, :'ms') returning id as t1, nr as t1_nr \gset
insert into public.project_tasks (org_id, project_id, title, start_date, end_date, depends_on, done_at) values (:ORG_A, :'pj', 'Bewerten', current_date + 20, current_date + 25, jsonb_build_array(:'t1'), now() + interval '9 days') returning id as t2, nr as t2_nr \gset
select public.t_ok(:'t1_nr' = 'AP-001' and :'t2_nr' = 'AP-002' and (select done_at <= now() from public.project_tasks where id = :'t2'), 'Arbeitspakete: Nummern vom Server, Erledigt-Zeitpunkt nie in der Zukunft');
select public.t_err($$insert into public.project_tasks (org_id, project_id, title, start_date, end_date) values ('$$ || :ORG_A || $$', '$$ || :'pj' || $$', 'Rückwärts', current_date + 5, current_date)$$, 'vor dem Start', 'Ende vor Start abgelehnt');
:OP
insert into public.projects (org_id, cls, type, title) values (:ORG_B, 'B', 'prozess', 'Fremdes Projekt') returning id as pj_b \gset
insert into public.project_milestones (org_id, project_id, name) values (:ORG_B, :'pj_b', 'Fremd') returning id as ms_b \gset
insert into public.project_tasks (org_id, project_id, title) values (:ORG_B, :'pj_b', 'Fremdes Paket') returning id as t_b \gset
select id as fp_b from public.fmea_projects where org_id = :ORG_B limit 1 \gset
:AS_BEAR
select public.t_err($$update public.project_tasks set milestone_id = '$$ || :'ms_b' || $$' where id = '$$ || :'t1' || $$'$$, 'nicht zu diesem Projekt', 'Meilenstein eines fremden Projekts abgelehnt');
select public.t_err($$update public.project_tasks set depends_on = '["$$ || :'t_b' || $$"]' where id = '$$ || :'t1' || $$'$$, 'nicht zu diesem Projekt', 'Vorgänger eines fremden Projekts abgelehnt');
select public.t_err($$select public.project_release('$$ || :'pj' || $$', 'lh', '[["LH-001"]]')$$, 'Freigabe-Recht', 'Bearbeiter gibt Lastenheft nicht frei');
select public.t_err($$select public.project_pass_gate('$$ || :'pj' || $$', '')$$, 'Freigabe-Recht', 'Gate eines A-Projekts nur mit Freigabe-Recht');
:AS_FREI
select public.t_err($$select public.project_release('$$ || :'pj' || $$', 'ph', '[["LH-001"]]')$$, 'Erst das Lastenheft', 'Pflichtenheft erst nach Lastenheft');
select public.t_err($$select public.project_release('$$ || :'pj' || $$', 'lh', '[["LH-001"]]')$$, 'passt nicht', 'Freigabe-Stand muss alle Anforderungen enthalten');
select public.project_release(:'pj', 'lh', '[["LH-001","muss","Funktion","Halter trägt 50 kg","≥ 50 kg",""],["LH-002","soll","Umwelt","Recyclingfähig","",""]]') is not null as ok \gset
select lh->>'at' as lh_at, lh->>'hash' as lh_hash, (lh->>'rev')::int as lh_rev from public.projects where id = :'pj' \gset
select public.t_ok(:lh_rev = 1 and :'lh_hash' = encode(sha256(convert_to('{"nr":"' || :'pj_nr' || '","which":"lh","reqs":[["LH-001","muss","Funktion","Halter trägt 50 kg","≥ 50 kg",""],["LH-002","soll","Umwelt","Recyclingfähig","",""]],"at":"' || :'lh_at' || '","by":"' || :'frei' || '"}', 'UTF8')), 'hex'),
                   'Lastenheft-Siegel nach der Formel der App (Rev. 1)');
select public.t_ok((select text from public.t_last_audit) like 'Lastenheft freigegeben (Rev. 1) durch ' || :'frei' || ' – 2 Anforderungen · SHA-256%', 'Heft-Freigabe im Audit-Trail');
select public.t_err($$update public.project_reqs set text = 'trägt 40 kg' where id = '$$ || :'r1' || $$'$$, 'Lastenheft ist freigegeben', 'Lastenheft-Felder nach Freigabe gesperrt');
select public.t_err($$update public.project_reqs set removed = true where id = '$$ || :'r1' || $$'$$, 'Lastenheft ist freigegeben', 'Anforderung nach Freigabe nicht entfernbar');
update public.project_reqs set solution = 'Rippe 4 mm', verification = 'Zugversuch' where id = :'r1';
select public.t_err($$update public.project_releases set hash = repeat('0', 64)$$, 'permission|unveränderlich|nur über', 'Heft-Freigabe unveränderlich');
select public.t_err($$select public.project_revise('$$ || :'pj' || $$', 'lh', 'kurz')$$, 'Grund', 'Revision nur mit Grund');
select public.project_revise(:'pj', 'lh', 'Kunde fordert 60 kg') is not null as ok \gset
update public.project_reqs set text = 'Halter trägt 60 kg' where id = :'r1';
select public.project_release(:'pj', 'lh', '[["LH-001","muss","Funktion","Halter trägt 60 kg","≥ 50 kg",""],["LH-002","soll","Umwelt","Recyclingfähig","",""]]') is not null as ok \gset
select public.t_ok((select (lh->>'rev')::int from public.projects where id = :'pj') = 2 and (select count(*) from public.project_releases where project_id = :'pj') = 2, 'zweite Freigabe = Rev. 2, erste bleibt archiviert');
-- Gates: A-Projekt durchlaufen bis Abschluss
select public.project_pass_gate(:'pj', 'Sponsor einverstanden') is not null as ok \gset
select public.t_ok((select phase from public.projects where id = :'pj') = 1 and (select text from public.t_last_audit) = 'Gate 1 bestanden: Projektauftrag → Analyse (Entscheidung ' || :'frei' || ': Sponsor einverstanden)', 'Gate per RPC mit Eintrag');
select public.project_pass_gate(:'pj') from generate_series(1, 4) \g /dev/null
select public.t_ok((select phase from public.projects where id = :'pj') = 5 and (select status from public.projects where id = :'pj') = 'aktiv', 'Phase 5 erreicht, noch aktiv');
select public.project_pass_gate(:'pj', 'Übergabe an Serie') is not null as ok \gset
select public.t_ok((select status from public.projects where id = :'pj') = 'abgeschlossen' and (select jsonb_array_length(gates) from public.projects where id = :'pj') = 6
                   and (select text from public.t_last_audit) = 'Projekt abgeschlossen – Abschluss-Gate durch ' || :'frei' || ': „Übergabe an Serie“', 'Abschluss-Gate schließt das Projekt');
select public.t_err($$select public.project_pass_gate('$$ || :'pj' || $$')$$, 'kein Gate mehr', 'nach Abschluss kein Gate');
select public.t_ok((select bool_and(ok) from public.audits_projekte_verify(:ORG_A)), 'Server-Prüfung aller Siegel ok');
-- B-Projekt: Gate darf ein Bearbeiter
:AS_BEAR
insert into public.projects (org_id, cls, type, title, fmea_project_id) values (:ORG_A, 'B', 'prozess', 'Rüstzeit senken', (select id from public.fmea_projects where org_id = :ORG_A limit 1)) returning id as pjb \gset
select public.project_pass_gate(:'pjb') is not null as ok \gset
select public.t_ok((select phase from public.projects where id = :'pjb') = 1, 'Bearbeiter entscheidet Gate eines B-Projekts');
select public.t_err($$update public.projects set fmea_project_id = '$$ || :'fp_b' || $$' where id = '$$ || :'pjb' || $$'$$, 'FMEA-Projekt gibt es nicht', 'FMEA-Projekt einer fremden Firma abgelehnt');
:AS_BEGR
select public.t_ok((select count(*) from public.projects) + (select count(*) from public.project_reqs) + (select count(*) from public.project_tasks) = 0, 'Melder sieht keine Projekte');
:AS_LES
select public.t_ok((select count(*) from public.projects) = 2, 'Leser sieht Projekte, fremde Firma unsichtbar');

-- =====================================================================================================
-- 6. Abschluss
-- =====================================================================================================
:OP
select public.t_ok(not exists (select 1 from (select created_by, updated_by from public.audits union all select created_by, updated_by from public.projects) t where 'Gefälscht' in (created_by, updated_by)), 'kein gefälschter Name');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette nach allen Audit-/Projekt-Änderungen gültig');
drop view public.t_last_audit;
select 'Alle Tests bestanden (1h)';
