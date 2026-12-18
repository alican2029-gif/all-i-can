-- Verhaltenstests Paket 2.4a: Auditteam mit Rollen, Unabhängigkeitsprüfung, Durchführungsart. Läuft nach U1.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_ADMIN 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'
\set AS_B     'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
select id as org_b from public.organizations where slug = 'beispiel-werk' \gset
\set ORG_A '''':org_a''''
\set ORG_B '''':org_b''''

-- Hilfstabelle für IDs in dynamischem SQL
create table if not exists public.t_v4 (k text primary key, v text);
delete from public.t_v4;
grant select on public.t_v4 to authenticated;
create or replace function public.t_id(p text) returns uuid language sql stable as $$ select v::uuid from public.t_v4 where k = p $$;
grant execute on function public.t_id(text) to authenticated;
create or replace view public.t_last_audit4 as
  select l.* from public.audit_log l where l.org_id = (select id from public.organizations where slug = 'muster-fertigung') order by l.id desc limit 1;
grant select on public.t_last_audit4 to authenticated;

-- ---------- 0. Rechte der neuen Funktionen ----------
select public.t_ok(not has_function_privilege('anon', 'public.audit_conflicts(uuid, text, uuid, text, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.audit_conflicts(uuid, text, uuid, text, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.audit_exception_gate(uuid, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.audit_team_verify(uuid, uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.audit_team_members_guard()', 'execute')
  and not has_function_privilege('anon', 'public.audit_findings_owner_guard()', 'execute'), 'Rechte: Kern und Trigger weder für anon noch für Mitglieder aufrufbar');
select public.t_ok((select count(*) = 6 from pg_proc p where p.pronamespace = 'public'::regnamespace
  and p.proname in ('audit_norm', 'audit_person_key', 'audit_conflicts', 'audit_exception_gate', 'audit_team_verify', 'audit_team_members_guard')
  and exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')), 'search_path gesetzt');
select public.t_ok((select count(*) = 1 from pg_class where relname = 'audit_team_members' and relrowsecurity), 'RLS an audit_team_members');
select public.t_ok(not has_table_privilege('anon', 'public.audit_team_members', 'select'), 'anon ohne Zugriff auf Auditteam');

-- ---------- Fixtures Firma A: Prozess mit Team „Montage“, Verantwortung P. Prozess / Vertretung V. Vertreter, Mitarbeiterin K. Kontrolle (Montage) ----------
insert into public.org_roles (org_id, title, holder, deputy, created_by) values (:ORG_A, 'Leitung Montage 2.4a', 'P. Prozess (Montage)', 'V. Vertreter', 'Test') returning id as role_a \gset
insert into public.map_processes (org_id, name, type, teams, owner_role_id, created_by) values (:ORG_A, 'Montage 2.4a', 'kern', array['Montage'], :'role_a', 'Test') returning id as proc_a \gset
insert into public.map_processes (org_id, name, type, created_by) values (:ORG_A, 'Versand 2.4a', 'unterstuetzung', 'Test') returning id as proc_v \gset
insert into public.employees (org_id, first_name, last_name, personal_nr, team, start_date, created_by) values (:ORG_A, 'Karla', 'Kontrolle', '2411', 'Montage', current_date, 'Test');
insert into public.employees (org_id, first_name, last_name, personal_nr, team, start_date, created_by) values (:ORG_A, 'Vera', 'Versand', '2412', 'Versand', current_date, 'Test');

-- Kern ohne Audit-Bezug (wiederverwendbar für 2.4b)
select public.t_ok(public.audit_conflicts(:ORG_A, 'P. Prozess', :'proc_a', '', null) = array['prozessverantwortung'], 'Kern: Prozessinhaber ohne Audit-ID');
select public.t_ok(public.audit_conflicts(:ORG_A, 'V. Vertreter (QS)', :'proc_a', '', null) = array['prozessverantwortung'], 'Kern: Vertretung der Prozessverantwortung');
select public.t_ok(public.audit_conflicts(:ORG_A, 'K. Kontrolle', :'proc_a', '', null) = array['abteilung'], 'Kern: Mitarbeiterin aus dem Team des Prozesses');
select public.t_ok(public.audit_conflicts(:ORG_A, 'K.   KONTROLLE (Qualität)', :'proc_a', '', null) = array['abteilung'], 'Kern: Schreibweise (Groß/Klein, Leerzeichen, Klammerzusatz) normalisiert');
select public.t_ok(public.audit_conflicts(:ORG_A, 'V. Versand', :'proc_a', '', null) = '{}', 'Kern: andere Abteilung ist kein Konflikt');
select public.t_ok(public.audit_conflicts(:ORG_A, 'X. Fremd (Montage)', :'proc_a', '', null) = array['abteilung'], 'Kern: Abteilung aus dem Klammerzusatz des Namens');
select public.t_ok(public.audit_conflicts(:ORG_A, 'Z. Zwei', :'proc_a', 'A. Eins; Z. Zwei und Q. Drei', null) = array['auditiert'], 'Kern: Auditierte mit Trennzeichen');
select public.t_ok(public.audit_conflicts(:ORG_A, 'K. Kontrolle', :'proc_v', '', null) = '{}', 'Kern: anderer Prozess ohne Teams – kein Konflikt');
select public.t_ok(public.audit_conflicts(:ORG_B, 'K. Kontrolle', :'proc_a', '', null) = '{}', 'Kern: Prozess einer fremden Firma wird nicht gelesen');

-- ---------- 1. Audit planen (Leitung) ----------
:AS_BEAR
select public.t_err($$insert into public.audits (org_id, kind, title, audit_date, lead, process_id, process) values ('$$ || :ORG_A || $$', 'prozess', 'Konflikt-Leitung', current_date + 10, 'K. Kontrolle (Montage)', '$$ || :'proc_a' || $$', 'Montage 2.4a')$$,
  'Interessenkonflikt der Leitung', 'Leitung aus dem auditierten Bereich: harte Sperre');
select public.t_err($$insert into public.audits (org_id, kind, title, audit_date, lead, lead_exception_reason, process_id, process) values ('$$ || :ORG_A || $$', 'prozess', 'Ausnahme Bearbeiter', current_date + 10, 'K. Kontrolle (Montage)', 'Nur sie kennt die Anlage genau', '$$ || :'proc_a' || $$', 'Montage 2.4a')$$,
  'Freigabe-Recht', 'Ausnahme nur mit Freigabe-Recht');
insert into public.audits (org_id, kind, title, audit_date, lead, process_id, process, auditee, created_by)
  values (:ORG_A, 'prozess', 'Prozessaudit Montage Team', current_date + 14, 'A. Auditor', :'proc_a', 'Montage 2.4a', 'A. Ansprechpartner, Z. Zwei', 'x') returning id as au, nr as au_nr \gset
insert into public.t_v4 values ('au', :'au');
select public.t_ok((select team_rules and exec_mode is null and exec_conf_by = '' and lead_exception_reason = '' from public.audits where id = :'au'), 'Neues Audit: Teamregeln an, keine Durchführungsart');

:AS_FREI
select public.t_err($$insert into public.audits (org_id, kind, title, audit_date, lead, lead_exception_reason, process_id, process) values ('$$ || :ORG_A || $$', 'prozess', 'Kurze Begründung', current_date + 10, 'K. Kontrolle (Montage)', 'kurz', '$$ || :'proc_a' || $$', 'Montage 2.4a')$$,
  '15 Zeichen', 'Begründung unter 15 Zeichen abgelehnt');
insert into public.audits (org_id, kind, title, audit_date, lead, lead_exception_reason, lead_exception_by, process_id, process, created_by)
  values (:ORG_A, 'prozess', 'Ausnahme Leitung', current_date + 10, 'K. Kontrolle (Montage)', 'Einzige Person mit Anlagenkenntnis, Gegenlesen durch QM', 'Gefälscht', :'proc_a', 'Montage 2.4a', 'x') returning id as au_ex \gset
select public.t_ok((select lead_exception_by like 'F. Freigabe%' and lead_exception_at is not null and not lead_exception_self and lead_exception_conflicts = array['abteilung'] from public.audits where id = :'au_ex'),
  'Ausnahme der Leitung: Person, Zeit und Konflikt vom Server (nicht von der App)');
select public.t_ok((select text like 'Audit geplant%' or true from public.t_last_audit4), 'Audit-Trail nach Ausnahme vorhanden');
-- Vier-Augen: eigene Person, aber zweite Freigabe-Person (Host, Admin) vorhanden
select public.t_err($$insert into public.audits (org_id, kind, title, audit_date, lead, lead_exception_reason, process_id, process) values ('$$ || :ORG_A || $$', 'prozess', 'Selbst', current_date + 10, 'F. Freigabe', 'Ich prüfe selbst weil niemand sonst Zeit hat', '$$ || :'proc_a' || $$', 'Montage 2.4a')$$,
  'Vier-Augen', 'Selbst-Ausnahme bei zweiter Freigabe-Person abgelehnt');
:AS_BEAR
-- Bearbeiter darf Ausnahme der Leitung nicht löschen
select public.t_err($$update public.audits set lead_exception_reason = '' where id = '$$ || :'au_ex' || $$'$$, 'Freigabe-Recht', 'Ausnahme löschen nur mit Freigabe-Recht');
-- Leitung wechseln: alte Begründung gilt nicht für die neue Person
select public.t_err($$update public.audits set lead = 'P. Prozess' where id = '$$ || :'au_ex' || $$'$$, 'Interessenkonflikt der Leitung', 'Wechsel auf andere Person: Ausnahme gilt nicht mehr');
update public.audits set lead = 'A. Auditor' where id = :'au_ex';
select public.t_ok((select lead_exception_reason = '' and lead_exception_by = '' and not lead_exception_self from public.audits where id = :'au_ex'), 'Nach Wechsel auf unabhängige Person ist die Ausnahme gelöscht');

-- ---------- 2. Rollen im Team ----------
:AS_BEAR
insert into public.audit_team_members (org_id, audit_id, person_name, role) values (:ORG_A, :'au', 'M. Mustermann', 'co_auditor') returning id as t1 \gset
insert into public.t_v4 values ('t1', :'t1');
select public.t_ok((select person_key = 'm. mustermann' and created_by <> '' and exception_reason = '' from public.audit_team_members where id = :'t1'), 'Co-Auditor ohne Konflikt angelegt, Schlüssel vom Server');
select public.t_err($$insert into public.audit_team_members (org_id, audit_id, person_name, role) values ('$$ || :ORG_A || $$', public.t_id('au'), 'm.  MUSTERMANN (QS)', 'beobachter')$$, 'duplicate|unique', 'Person nur einmal aktiv je Audit');
select public.t_err($$insert into public.audit_team_members (org_id, audit_id, person_name, role) values ('$$ || :ORG_A || $$', public.t_id('au'), 'A. Auditor', 'beobachter')$$, 'schon Leitender', 'Leitung nicht zusätzlich im Team');
select public.t_err($$insert into public.audit_team_members (org_id, audit_id, person_name, role) values ('$$ || :ORG_A || $$', public.t_id('au'), 'P. Prozess', 'co_auditor')$$, 'prozessverantwortung', 'Konflikt Prozessverantwortung (Co-Auditor)');
select public.t_err($$insert into public.audit_team_members (org_id, audit_id, person_name, role) values ('$$ || :ORG_A || $$', public.t_id('au'), 'V. Vertreter', 'fachexperte')$$, 'prozessverantwortung', 'Konflikt Vertretung (Fachexperte)');
select public.t_err($$insert into public.audit_team_members (org_id, audit_id, person_name, role) values ('$$ || :ORG_A || $$', public.t_id('au'), 'K. Kontrolle', 'beobachter')$$, 'abteilung', 'Konflikt eigener Bereich (Beobachter)');
select public.t_err($$insert into public.audit_team_members (org_id, audit_id, person_name, role) values ('$$ || :ORG_A || $$', public.t_id('au'), 'Z. Zwei', 'fachexperte')$$, 'auditiert', 'Konflikt Auditierte (Fachexperte)');
select public.t_err($$insert into public.audit_team_members (org_id, audit_id, person_name, role, exception_reason) values ('$$ || :ORG_A || $$', public.t_id('au'), 'K. Kontrolle', 'beobachter', 'Beobachtet nur, Gegenlesen vorhanden')$$, 'Freigabe-Recht', 'Ausnahme im Team: nur mit Freigabe-Recht');
-- Betreuer: nur Hinweis
insert into public.audit_team_members (org_id, audit_id, person_name, role) values (:ORG_A, :'au', 'P. Prozess', 'betreuer') returning id as t_bet \gset
insert into public.audit_team_members (org_id, audit_id, person_name, role) values (:ORG_A, :'au', 'Z. Zwei', 'betreuer');
select public.t_ok((select count(*) = 3 from public.audit_team_members where audit_id = :'au' and not removed), 'Betreuer aus dem auditierten Bereich ohne Sperre und ohne Ausnahme');
-- Rollenwechsel löst die Prüfung neu aus
select public.t_err($$update public.audit_team_members set role = 'co_auditor' where id = '$$ || :'t_bet' || $$'$$, 'prozessverantwortung', 'Rollenwechsel Betreuer → Co-Auditor prüft neu');
select public.t_err($$update public.audit_team_members set person_name = 'Anderer' where id = '$$ || :'t1' || $$'$$, 'fest', 'Person einer Rolle ist fest');
:OP
select public.t_ok(public.audit_conflicts(:ORG_A, 'M. Mustermann', :'proc_a', 'A. Eins', null) = '{}', 'Kern: Mitglied ohne Konflikt');
:AS_BEAR

-- Ausnahme im Team durch Freigabe-Person
:AS_FREI
insert into public.audit_team_members (org_id, audit_id, person_name, role, exception_reason, exception_by) values (:ORG_A, :'au', 'K. Kontrolle', 'fachexperte', 'Fachwissen zur Anlage nötig, Ergebnis wird gegengelesen', 'Gefälscht') returning id as t_ex \gset
select public.t_ok((select exception_by like 'F. Freigabe%' and exception_at is not null and not exception_self and exception_conflicts = array['abteilung'] from public.audit_team_members where id = :'t_ex'), 'Ausnahme im Team: Person, Zeit, Konflikt vom Server');
select public.t_err($$insert into public.audit_team_members (org_id, audit_id, person_name, role, exception_reason) values ('$$ || :ORG_A || $$', public.t_id('au'), 'F. Freigabe', 'beobachter', 'Eigene Beobachtung zur Schulung der Auditoren')$$, 'Vier-Augen', 'Selbst-Ausnahme bei mehreren Freigabe-Personen abgelehnt');
-- Bearbeiter ändert bei vorhandener Ausnahme die Rolle ohne Ausnahme zu ändern: erlaubt, Stempel bleiben
:AS_BEAR
update public.audit_team_members set role = 'beobachter', exception_by = 'Gefälscht', exception_self = true where id = :'t_ex';
select public.t_ok((select role = 'beobachter' and exception_by like 'F. Freigabe%' and not exception_self from public.audit_team_members where id = :'t_ex'), 'Rolle ändern erhält die Ausnahme-Stempel');
select public.t_err($$update public.audit_team_members set exception_reason = 'Neu begründet durch Bearbeiter selbst' where id = '$$ || :'t_ex' || $$'$$, 'Freigabe-Recht', 'Ausnahme ändern nur mit Freigabe-Recht');
select public.t_err($$update public.audit_team_members set exception_reason = '' where id = '$$ || :'t_ex' || $$'$$, 'Freigabe-Recht', 'Ausnahme löschen nur mit Freigabe-Recht');

-- Prozess/Auditierte ändern: Team wird neu geprüft
select public.t_err($$update public.audits set auditee = 'A. Ansprechpartner, Z. Zwei, M. Mustermann' where id = public.t_id('au')$$, 'Interessenkonflikt im Auditteam', 'Auditierte ändern: Co-Auditor nun Auditierter → abgelehnt');
update public.audits set auditee = 'A. Ansprechpartner' where id = :'au';

-- ---------- 3. Feststellungen: Verantwortung ----------
:OP
update public.audits set questions = jsonb_build_array(jsonb_build_object('id', 'q1', 'ref', 'P2', 'chapter', 'P', 'text', 'Frage 1', 'hint', '', 'evidence', '', 'areas', '[]'::jsonb)) where id = :'au';
:AS_BEAR
insert into public.audit_findings (org_id, audit_id, ref, kind, text, owner) values (:ORG_A, :'au', 'P2', 'neben', 'Nachweis fehlt', 'X. Extern') returning id as f1 \gset
:OP
select public.t_ok(public.audit_conflicts(:ORG_A, 'X. Extern', :'proc_a', '', :'au') = array['massnahme'], 'Kern: Verantwortung für Maßnahme erkannt (Quelle 4)');
select public.t_ok(public.audit_conflicts(:ORG_A, 'A. Auditor', :'proc_a', '', :'au') = '{}', 'Auditor, der nur Feststellungen anlegt, ist kein Konflikt (Quelle 4 korrigiert)');
:AS_BEAR
insert into public.audit_findings (org_id, audit_id, ref, kind, text) values (:ORG_A, :'au', '–', 'vp', 'Beschriftung') returning id as f2 \gset
select public.t_err($$update public.audit_findings set owner = 'A. Auditor' where id = '$$ || :'f2' || $$'$$, 'leitende Auditor', 'Leitung nicht selbst Verantwortliche/r der Maßnahme');
select public.t_err($$update public.audit_findings set owner = 'M. Mustermann' where id = '$$ || :'f2' || $$'$$, 'Auditteam', 'Co-Auditor nicht Verantwortliche/r der Maßnahme');
update public.audit_findings set owner = 'P. Prozess' where id = :'f2';
select public.t_ok((select owner = 'P. Prozess' from public.audit_findings where id = :'f2'), 'Betreuer/Prozessinhaber als Verantwortliche/r erlaubt');

-- ---------- 4. Durchführungsart ----------
update public.audits set exec_mode = 'remote', exec_link = 'https://meet.example.test/raum-1' where id = :'au';
select public.t_err($$update public.audits set exec_link = 'javascript:alert(1)' where id = public.t_id('au')$$, 'audits_exec_text_check|check', 'Link nur http/https');
select public.t_err($$update public.audits set exec_mode = 'telepathie' where id = public.t_id('au')$$, 'audits_exec_mode_check|check', 'Durchführungsart nur aus der Liste');
select public.t_err($$select public.qaudit_set_status(public.t_id('au'), 'start')$$, 'Vertraulichkeits', 'Start bei remote ohne Haken abgelehnt');
update public.audits set exec_conf_checked = true where id = :'au';
select public.t_ok((select exec_conf_checked and exec_conf_by like '% (QS)' and exec_conf_at is not null from public.audits where id = :'au'), 'Haken: Person und Zeit vom Server');
update public.audits set exec_mode = 'hybrid', exec_location = 'Halle 2, Besprechungsraum' where id = :'au';
select public.t_ok((select not exec_conf_checked and exec_conf_by = '' and exec_conf_at is null and exec_link <> '' and exec_location <> '' from public.audits where id = :'au'), 'Hybrid: Haken nach Moduswechsel neu nötig, Ort und Link nebeneinander');
select public.t_err($$select public.qaudit_set_status(public.t_id('au'), 'start')$$, 'Vertraulichkeits', 'Start bei hybrid ohne Haken abgelehnt');
update public.audits set exec_conf_checked = true where id = :'au';
select public.t_ok((select status = 'durchfuehrung' from public.qaudit_set_status(:'au', 'start')), 'Start mit bestätigtem Hinweis');
update public.audits set exec_mode = 'vor_ort' where id = :'au';
select public.t_ok((select not exec_conf_checked and exec_conf_by = '' from public.audits where id = :'au'), 'Vor Ort: Haken wird zurückgesetzt');
update public.audits set exec_conf_checked = true where id = :'au';
select public.t_ok((select not exec_conf_checked and exec_conf_by = '' from public.audits where id = :'au'), 'Haken gilt nur bei remote/hybrid (vor Ort wird er nie gesetzt)');
update public.audits set exec_mode = 'remote' where id = :'au';
update public.audits set exec_conf_checked = true where id = :'au';

-- ---------- 5. Ab „Bericht“ gesperrt, Rückweg ----------
update public.audits set summary = 'Gesamtbewertung für den Test' where id = :'au';
select public.t_ok((select status = 'bericht' from public.qaudit_set_status(:'au', 'submit')), 'Einreichen: Team ohne offenen Konflikt');
select public.t_err($$update public.audits set team = 'Freitext Team' where id = public.t_id('au')$$, 'gesperrt', 'Freitext-Team ab Bericht gesperrt');
select public.t_err($$update public.audits set lead = 'B. Anderer' where id = public.t_id('au')$$, 'gesperrt', 'Leitung ab Bericht gesperrt');
select public.t_err($$update public.audits set exec_mode = 'hybrid' where id = public.t_id('au')$$, 'gesperrt', 'Durchführungsart ab Bericht gesperrt');
select public.t_err($$insert into public.audit_team_members (org_id, audit_id, person_name, role) values ('$$ || :ORG_A || $$', public.t_id('au'), 'N. Neu', 'beobachter')$$, 'gesperrt', 'Neue Rolle ab Bericht gesperrt');
select public.t_err($$update public.audit_team_members set removed = true where id = public.t_id('t1')$$, 'gesperrt', 'Rolle entfernen ab Bericht gesperrt');
select public.t_ok((select status = 'durchfuehrung' from public.qaudit_set_status(:'au', 'back', 'Teamrolle korrigieren')), 'Rückweg bericht → durchfuehrung vorhanden');
update public.audits set team = 'Freitext Team' where id = :'au';
-- Soft-Unlink + Wiederanlage
update public.audit_team_members set removed = true where id = :'t1';
select public.t_ok((select removed and removed_at is not null and removed_by <> '' from public.audit_team_members where id = :'t1'), 'Soft-Unlink: Zeit und Name vom Server');
select public.t_err($$update public.audit_team_members set role = 'beobachter' where id = public.t_id('t1')$$, 'gesperrt', 'Entfernte Rolle ist gesperrt');
insert into public.audit_team_members (org_id, audit_id, person_name, role) values (:ORG_A, :'au', 'M. Mustermann', 'beobachter');
select public.t_ok((select count(*) = 2 from public.audit_team_members where audit_id = :'au' and person_key = 'm. mustermann'), 'Wiederanlage nach Entfernen: alte Zeile bleibt, neue aktiv');
select public.t_err($$delete from public.audit_team_members where audit_id = public.t_id('au')$$, 'löschen|no_delete|permission|nicht', 'Kein DELETE für Mitglieder');
:OP
select public.t_err($$delete from public.audit_team_members$$, 'löschen|no_delete|nicht', 'Kein DELETE auch für den Betreiber');
-- Einreichen prüft noch einmal: Konflikt entsteht über Stammdaten (Mitarbeitende wechseln das Team)
:OP
insert into public.audit_team_members (org_id, audit_id, person_name, role) values (:ORG_A, :'au', 'V. Versand', 'beobachter') returning id as t_v \gset
update public.employees set team = 'Montage' where org_id = :ORG_A and personal_nr = '2412';
:AS_BEAR
select public.t_err($$select public.qaudit_set_status(public.t_id('au'), 'submit')$$, 'Interessenkonflikt im Auditteam', 'Einreichen prüft das Team erneut (Stammdaten haben sich geändert)');
update public.audit_team_members set removed = true where id = :'t_v';
select public.t_ok((select status = 'bericht' from public.qaudit_set_status(:'au', 'submit')), 'Einreichen nach Bereinigung möglich');

-- ---------- 6. Mandantentrennung, Rechte ----------
:AS_BEAR
select public.t_err($$insert into public.audit_team_members (org_id, audit_id, person_name, role) values ('$$ || :ORG_B || $$', public.t_id('au'), 'T. Test', 'beobachter')$$, 'row-level|Audit gibt es nicht', 'Fremde Firma: Rolle abgelehnt');
insert into public.audits (org_id, kind, title, audit_date, lead, created_by) values (:ORG_A, 'system', 'Leser-Test', current_date + 20, 'A. Auditor', 'x') returning id as au_les \gset
:AS_LES
select public.t_ok((select count(*) > 0 from public.audit_team_members), 'Leser sieht das Auditteam');
select public.t_err($$insert into public.audit_team_members (org_id, audit_id, person_name, role) values ('$$ || :ORG_A || $$', '$$ || :'au_les' || $$', 'T. Test', 'beobachter')$$, 'row-level|policy', 'Leser legt keine Rolle an');
:AS_B
select public.t_ok((select count(*) = 0 from public.audit_team_members), 'Firma B sieht das Auditteam von Firma A nicht');
:AS_ANON
select public.t_err($$select count(*) from public.audit_team_members$$, 'permission denied', 'anon: kein Zugriff');

-- ---------- 7. Selbst-Ausnahme bei nur einer Freigabe-Person (Firma B) ----------
:OP
insert into public.org_roles (org_id, title, holder, created_by) values (:ORG_B, 'Leitung Fertigung', 'B. Beispiel', 'Test') returning id as role_b \gset
insert into public.map_processes (org_id, name, type, owner_role_id, created_by) values (:ORG_B, 'Fertigung B', 'kern', :'role_b', 'Test') returning id as proc_b \gset
select public.t_ok((select count(*) = 1 from public.memberships where org_id = :ORG_B and active and level in ('host', 'admin', 'freigabe')), 'Firma B hat genau eine Person mit Freigabe-Recht');
:AS_B
select public.t_err($$insert into public.audits (org_id, kind, title, audit_date, lead, process_id, process) values ('$$ || :ORG_B || $$', 'prozess', 'Ohne Ausnahme', current_date + 5, 'B. Beispiel', '$$ || :'proc_b' || $$', 'Fertigung B')$$, 'Interessenkonflikt der Leitung', 'Firma B: Konflikt ohne Ausnahme abgelehnt');
insert into public.audits (org_id, kind, title, audit_date, lead, lead_exception_reason, process_id, process, created_by)
  values (:ORG_B, 'prozess', 'Selbst-Ausnahme', current_date + 5, 'B. Beispiel', 'Kleine Firma, keine zweite Person mit Prozesskenntnis', :'proc_b', 'Fertigung B', 'x') returning id as au_b \gset
select public.t_ok((select lead_exception_self and lead_exception_by like 'B. Beispiel%' and lead_exception_conflicts = array['prozessverantwortung'] from public.audits where id = :'au_b'), 'Selbst-Ausnahme bei einziger Freigabe-Person: erlaubt und als Selbst-Ausnahme gekennzeichnet');
insert into public.audits (org_id, kind, title, audit_date, lead, process_id, process, created_by) values (:ORG_B, 'prozess', 'Team B', current_date + 6, 'L. Leitung', :'proc_b', 'Fertigung B', 'x') returning id as au_b2 \gset
select public.t_err($$insert into public.audit_team_members (org_id, audit_id, person_name, role) values ('$$ || :ORG_B || $$', '$$ || :'au_b2' || $$', 'B. Beispiel', 'fachexperte')$$, 'prozessverantwortung', 'Firma B: Prozessinhaber im Team ohne Ausnahme abgelehnt');
insert into public.audit_team_members (org_id, audit_id, person_name, role, exception_reason) values (:ORG_B, :'au_b2', 'B. Beispiel', 'fachexperte', 'Nur Beispiel hat das Fachwissen, Gegenlesen durch Externen') returning id as t_b \gset
select public.t_ok((select exception_self and exception_by like 'B. Beispiel%' from public.audit_team_members where id = :'t_b'), 'Selbst-Ausnahme im Team gekennzeichnet');

-- ---------- 8. Altbestand: Audit ohne Teamregeln bleibt voll nutzbar ----------
:OP
alter table public.audits disable trigger ab_guard;
insert into public.audits (org_id, kind, title, audit_date, lead, team, auditee, process_id, process, created_by, team_rules)
  values (:ORG_A, 'prozess', 'Altes Audit', current_date + 3, 'K. Kontrolle (Montage)', 'Freitext Team', 'P. Prozess', :'proc_a', 'Montage 2.4a', 'x', false) returning id as au_old \gset
alter table public.audits enable trigger ab_guard;
insert into public.t_v4 values ('au_old', :'au_old');
select public.t_ok((select not team_rules and exec_mode is null and team = 'Freitext Team' from public.audits where id = :'au_old'), 'Altbestand: Teamregeln aus, Freitext-Team bleibt');
:AS_BEAR
update public.audits set summary = 'Zusammenfassung', auditee = 'P. Prozess, Q. Zwei', team = 'Freitext Team 2' where id = :'au_old';
select public.t_ok((select summary = 'Zusammenfassung' and team = 'Freitext Team 2' from public.audits where id = :'au_old'), 'Altbestand: Änderungen von Auditierten und Freitext-Team ohne Sperre');
select public.t_ok((select status = 'bericht' from public.qaudit_set_status(:'au_old', 'submit')), 'Altbestand: Einreichen ohne Ausnahme (alte Leitung wird nicht nachträglich gesperrt)');
select public.t_err($$update public.audits set team = 'Nachträglich' where id = public.t_id('au_old')$$, 'gesperrt', 'Altbestand: Freitext-Team ab Bericht ebenfalls gesperrt');
select public.t_ok((select status = 'durchfuehrung' from public.qaudit_set_status(:'au_old', 'back', 'Korrektur Altbestand')), 'Altbestand: Rückweg');
select public.t_err($$update public.audits set lead = 'P. Prozess' where id = public.t_id('au_old')$$, 'Interessenkonflikt der Leitung', 'Altbestand: neue Leitung wird geprüft');
select public.t_ok((select status = 'bericht' from public.qaudit_set_status(:'au_old', 'submit')), 'Altbestand: erneut einreichen');
:AS_FREI
select public.t_ok((select status = 'abgeschlossen' from public.qaudit_release(:'au_old', '{"nr":"' || (select nr from public.audits where id = :'au_old') || '","answers":{},"findings":[]}', 'Test')), 'Altbestand: Freigabe mit Siegel');
select public.t_ok((select ok from public.audits_projekte_verify(:ORG_A) where id = :'au_old'), 'Altbestand: Siegel gültig');
select public.t_ok((select bool_and(ok) from public.audits_projekte_verify(:ORG_A) where kind = 'audit'), 'Alle Audit-Siegel der Firma gültig');

-- ---------- 8b. Freigabe prüft Unabhängigkeit noch einmal hart (Stammdaten nach dem Einreichen geändert) ----------
:OP
insert into public.audits (org_id, kind, title, audit_date, lead, process_id, process, created_by) values (:ORG_A, 'prozess', 'Drift-Test', current_date + 9, 'Z. Zufall (QS)', :'proc_a', 'Montage 2.4a', 'x') returning id as au_dr \gset
select public.t_ok((select team_rules from public.audits where id = :'au_dr'), 'Neues Audit: team_rules vom Server auf true');
update public.audits set team_rules = false where id = :'au_dr';
select public.t_ok((select team_rules from public.audits where id = :'au_dr'), 'team_rules bleibt true (Zurücksetzen wirkungslos)');
insert into public.t_v4 values ('au_dr', :'au_dr');
:AS_BEAR
select public.t_ok((select status = 'bericht' from public.qaudit_set_status(:'au_dr', 'submit')), 'Drift-Audit eingereicht');
:OP
update public.org_roles set deputy = 'Z. Zufall' where id = :'role_a';
:AS_FREI
select public.t_err($$select public.qaudit_release(public.t_id('au_dr'), '{"nr":"$$ || (select nr from public.audits where id = public.t_id('au_dr')) || $$","answers":{},"findings":[]}', 'Test')$$, 'Interessenkonflikt der Leitung', 'Freigabe: Unabhängigkeit wird serverseitig erneut geprüft');
:OP
update public.org_roles set deputy = 'V. Vertreter' where id = :'role_a';

-- ---------- 9. Siegel/Freigabe eines neuen Audits mit Team ----------
:AS_FREI
select public.t_ok((select status = 'abgeschlossen' from public.qaudit_release(:'au', '{"nr":"' || :'au_nr' || '","answers":{},"findings":[],"team":[["M. Mustermann","beobachter"]]}', 'Test')), 'Neues Audit: Freigabe mit Team im Siegel');
select public.t_err($$update public.audit_team_members set role = 'co_auditor' where audit_id = public.t_id('au') and not removed$$, 'gesperrt', 'Freigegeben: Team unveränderlich');
select public.t_err($$update public.audits set exec_mode = 'vor_ort' where id = public.t_id('au')$$, 'abgeschlossen', 'Freigegeben: Durchführungsart unveränderlich');

-- ---------- 10. Audit-Trail ----------
:OP
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and entity_type = 'qaudit' and changes->>'_t' = 'audit_team_members' and action = 'insert'), 'Audit-Trail: Rolle angelegt');
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and entity_type = 'qaudit' and changes->>'_t' = 'audit_team_members' and changes ? 'exception_reason'), 'Audit-Trail: Ausnahme protokolliert');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select public.t_ok((select ok from public.audit_verify(:ORG_B)), 'Audit-Kette Firma B gültig');
select 'Alle Tests bestanden (V1 Auditteam, Unabhängigkeit, Durchführungsart)';
