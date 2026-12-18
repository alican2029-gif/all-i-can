-- Verhaltenstests Paket 2.4b: Audit-Jahresplan (audit_plan_items/-members/-events), audits.end_date, Verschieben/Stornieren mit Grund,
-- frühe Unabhängigkeitsprüfung und Übernahme. Läuft nach V1.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'
\set AS_B     'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
select id as org_b from public.organizations where slug = 'beispiel-werk' \gset
\set ORG_A '''':org_a''''
\set ORG_B '''':org_b''''

create table if not exists public.t_w1 (k text primary key, v text);
delete from public.t_w1;
grant select on public.t_w1 to authenticated;
create or replace function public.t_idw(p text) returns uuid language sql stable as $$ select v::uuid from public.t_w1 where k = p $$;
grant execute on function public.t_idw(text) to authenticated;

-- ---------- 0. Rechte ----------
select public.t_ok((select count(*) = 3 from pg_class where relname in ('audit_plan_items', 'audit_plan_members', 'audit_plan_events') and relrowsecurity), 'RLS an allen drei Plan-Tabellen');
select public.t_ok(not has_table_privilege('anon', 'public.audit_plan_items', 'select') and not has_table_privilege('anon', 'public.audit_plan_members', 'select') and not has_table_privilege('anon', 'public.audit_plan_events', 'select'), 'anon ohne Zugriff auf die Plan-Tabellen');
select public.t_ok(not has_function_privilege('anon', 'public.audit_plan_move(uuid, date, date, text)', 'execute')
  and not has_function_privilege('anon', 'public.audit_plan_start_check(uuid, text, jsonb)', 'execute')
  and has_function_privilege('authenticated', 'public.audit_plan_cancel(uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.audit_plan_items_guard()', 'execute')
  and not has_function_privilege('authenticated', 'public.audit_plan_members_guard()', 'execute')
  and not has_function_privilege('authenticated', 'public.audits_end_guard()', 'execute'), 'Rechte der Funktionen: Trigger nie aufrufbar, anon nie');
select public.t_ok((select count(*) = 10 from pg_proc p where p.pronamespace = 'public'::regnamespace
  and p.proname in ('audit_plan_move', 'audit_plan_cancel', 'audit_plan_start_check', 'audit_plan_link', 'audit_plan_items_guard', 'audit_plan_members_guard',
                    'audit_plan_lead_guard', 'audit_plan_items_event', 'audits_end_guard', 'audit_plan_events_immutable')
  and exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')), 'search_path gesetzt (alle 10 Funktionen)');
select public.t_ok(not has_table_privilege('authenticated', 'public.audit_plan_items', 'delete') and not has_table_privilege('authenticated', 'public.audit_plan_events', 'insert')
  and not has_column_privilege('authenticated', 'public.audit_plan_items', 'start_date', 'update') and not has_column_privilege('authenticated', 'public.audit_plan_items', 'planned_status', 'update')
  and not has_column_privilege('authenticated', 'public.audit_plan_items', 'audit_id', 'update') and not has_column_privilege('authenticated', 'public.audit_plan_items', 'planned_status', 'insert'),
  'Spaltenrechte: Termin, Status, Audit-Verweis nur über Funktionen; Historie nur lesbar');
select public.t_err($$set role anon; select * from public.audit_plan_items$$, 'permission denied', 'anon liest den Plan nicht');
:OP

-- ---------- Fixtures ----------
insert into public.org_roles (org_id, title, holder, deputy, created_by) values (:ORG_A, 'Leitung Plan 2.4b', 'W. Wächter (Plan)', '', 'Test') returning id as role_w \gset
insert into public.map_processes (org_id, name, type, teams, owner_role_id, created_by) values (:ORG_A, 'Plan-Montage 2.4b', 'kern', array['Plan'], :'role_w', 'Test') returning id as proc_w \gset
insert into public.map_processes (org_id, name, type, created_by) values (:ORG_A, 'Plan-Versand 2.4b', 'unterstuetzung', 'Test') returning id as proc_x \gset
insert into public.employees (org_id, first_name, last_name, personal_nr, team, start_date, created_by) values (:ORG_A, 'Karl', 'Planteam', '2421', 'Plan', current_date, 'Test');
insert into public.map_processes (org_id, name, type, created_by) values (:ORG_B, 'Fremdprozess 2.4b', 'kern', 'Test') returning id as proc_b \gset

-- ---------- 1. Plan-Eintrag anlegen ----------
:AS_BEAR
insert into public.audit_plan_items (org_id, kind, title, process_id, start_date, end_date, lead, auditee)
  values (:ORG_A, 'prozess', 'Prozessaudit Montage Plan', :'proc_w', '2027-03-01', '2027-03-02', 'A. Auditor', 'A. Ansprechpartner') returning id as p1 \gset
insert into public.t_w1 values ('p1', :'p1');
select public.t_ok((select planned_status = 'geplant' and plan_year = 2027 and moved_from_date is null and move_count = 0 and created_by <> '' and audit_id is null from public.audit_plan_items where id = :'p1'), 'Neuer Eintrag: geplant, Planjahr vom Server, Person vom Server');
select public.t_ok((select count(*) = 1 and bool_and(kind = 'angelegt' and by_name <> '' and new_start = date '2027-03-01') from public.audit_plan_events where plan_id = :'p1'), 'Historie: „angelegt“ mit Person');
select public.t_err($$insert into public.audit_plan_items (org_id, kind, title, start_date, end_date, planned_status) values ('$$ || :ORG_A || $$', 'system', 'X', '2027-03-01', '2027-03-01', 'storniert')$$, 'permission denied', 'Status beim Anlegen nicht setzbar');
select public.t_err($$insert into public.audit_plan_items (org_id, kind, title, start_date, end_date) values ('$$ || :ORG_A || $$', 'system', 'X', '2027-03-05', '2027-03-01')$$, 'dates_ck|check', 'Ende vor Beginn abgelehnt');
select public.t_err($$insert into public.audit_plan_items (org_id, kind, title, start_date, end_date, process_id) values ('$$ || :ORG_A || $$', 'prozess', 'X', '2027-03-01', '2027-03-01', '$$ || :'proc_b' || $$')$$, 'Landkarte', 'Prozess einer fremden Firma abgelehnt');
select public.t_err($$update public.audit_plan_items set start_date = '2027-04-01' where id = public.t_idw('p1')$$, 'permission denied', 'Termin nicht direkt änderbar');
select public.t_err($$update public.audit_plan_items set planned_status = 'storniert', cancel_reason = 'Direkt ohne Funktion gesetzt' where id = public.t_idw('p1')$$, 'permission denied', 'Status nicht direkt änderbar');
select public.t_err($$update public.audit_plan_items set audit_id = (select id from public.audits limit 1) where id = public.t_idw('p1')$$, 'permission denied', 'Audit-Verweis nicht direkt änderbar');
update public.audit_plan_items set title = 'Prozessaudit Montage (Plan)', lead = 'A. Auditor (QS)' where id = :'p1';
select public.t_ok((select title like '%(Plan)' and updated_by <> '' from public.audit_plan_items where id = :'p1'), 'Titel/Leitung bleiben änderbar');
-- Mehrere Einträge je Prozess und Planjahr (2× pro Jahr)
insert into public.audit_plan_items (org_id, kind, title, process_id, start_date, end_date, lead) values (:ORG_A, 'prozess', 'Prozessaudit Montage Plan (2. Halbjahr)', :'proc_w', '2027-09-06', '2027-09-06', 'A. Auditor') returning id as p2 \gset
insert into public.t_w1 values ('p2', :'p2');
select public.t_ok((select count(*) = 2 from public.audit_plan_items where process_id = :'proc_w' and plan_year = 2027), 'Zwei Einträge je Prozess und Planjahr erlaubt');
-- Systemaudit ohne Prozess und Produktgruppe
insert into public.audit_plan_items (org_id, kind, title, start_date, end_date) values (:ORG_A, 'system', 'Systemaudit 2027', '2027-10-04', '2027-10-05') returning id as p_sys \gset
select public.t_ok((select process_id is null and product_group = '' and lead = '' from public.audit_plan_items where id = :'p_sys'), 'Systemaudit ohne Prozess/Produktgruppe und ohne Leitung planbar');
:AS_LES
select public.t_err($$insert into public.audit_plan_items (org_id, kind, title, start_date, end_date) values ('$$ || :ORG_A || $$', 'system', 'Leser', '2027-03-01', '2027-03-01')$$, 'row-level security', 'Leser darf nicht planen');
select public.t_ok((select count(*) >= 3 from public.audit_plan_items where org_id = :ORG_A), 'Leser (Qualität sehen) sieht den Plan');
:AS_B
select public.t_ok((select count(*) = 0 from public.audit_plan_items), 'Firma B sieht keine Pläne von Firma A');
select public.t_ok((select count(*) = 0 from public.audit_plan_events), 'Firma B sieht keine Plan-Historie von Firma A');
select public.t_err($$insert into public.audit_plan_items (org_id, kind, title, start_date, end_date) values ('$$ || :ORG_A || $$', 'system', 'Fremd', '2027-03-01', '2027-03-01')$$, 'row-level security', 'Firma B kann nicht in Firma A planen');
select public.t_err($$select public.audit_plan_move(public.t_idw('p1'), date '2027-04-01', date '2027-04-01', 'Fremde Firma verschiebt den Plan')$$, 'bearbeiten darf', 'Firma B kann nicht verschieben');
:OP

-- ---------- 2. Dichte-Felder ----------
:AS_BEAR
update public.audit_plan_items set recommended_interval = 'halbjaehrlich', density_basis = '{"score":8,"thin":false,"lines":["2 offene Hauptabweichungen"],"text":"Basis: 2 offene Hauptabweichungen → 2× pro Jahr"}' where id = :'p1';
select public.t_ok((select recommended_interval = 'halbjaehrlich' and density_basis->>'score' = '8' from public.audit_plan_items where id = :'p1'), 'Empfehlung mit Begründung gespeichert');
select public.t_err($$update public.audit_plan_items set override_interval = 'jaehrlich' where id = public.t_idw('p1')$$, '15 Zeichen|override_ck', 'Eigene Häufigkeit ohne Grund abgelehnt');
select public.t_err($$update public.audit_plan_items set override_interval = 'jaehrlich', override_reason = 'zu kurz' where id = public.t_idw('p1')$$, '15 Zeichen', 'Eigene Häufigkeit mit kurzem Grund abgelehnt');
select public.t_err($$update public.audit_plan_items set recommended_interval = 'taeglich' where id = public.t_idw('p1')$$, 'check', 'Nur bekannte Stufen');
update public.audit_plan_items set override_interval = 'jaehrlich', override_reason = 'Kundenvorgabe: einmal jährlich genügt' where id = :'p1';
select public.t_ok((select override_interval = 'jaehrlich' and recommended_interval = 'halbjaehrlich' from public.audit_plan_items where id = :'p1'), 'Übersteuerung mit Grund, Empfehlung bleibt sichtbar');
update public.audit_plan_items set override_interval = null, override_reason = 'bleibt nicht stehen' where id = :'p1';
select public.t_ok((select override_interval is null and override_reason = '' from public.audit_plan_items where id = :'p1'), 'Ohne eigene Häufigkeit wird der Grund geleert');

-- ---------- 3. Geplante Personen ----------
insert into public.audit_plan_members (org_id, plan_id, person_name, role) values (:ORG_A, :'p1', 'M. Mustermann', 'co_auditor') returning id as m1 \gset
insert into public.t_w1 values ('m1', :'m1');
select public.t_ok((select person_key = 'm. mustermann' and created_by <> '' from public.audit_plan_members where id = :'m1'), 'Co-Auditor geplant, Schlüssel vom Server');
select public.t_err($$insert into public.audit_plan_members (org_id, plan_id, person_name, role) values ('$$ || :ORG_A || $$', public.t_idw('p1'), 'm.  MUSTERMANN (QS)', 'beobachter')$$, 'duplicate|unique', 'Person nur einmal aktiv');
select public.t_err($$insert into public.audit_plan_members (org_id, plan_id, person_name, role) values ('$$ || :ORG_A || $$', public.t_idw('p1'), 'A. Auditor', 'beobachter')$$, 'schon Leitender', 'Leitung nicht zusätzlich Mitglied');
select public.t_err($$update public.audit_plan_items set lead = 'M. Mustermann' where id = public.t_idw('p1')$$, 'schon als Mitglied', 'Mitglied nicht zugleich Leitung');
select public.t_err($$insert into public.audit_plan_members (org_id, plan_id, person_name, role) values ('$$ || :ORG_A || $$', public.t_idw('p1'), 'X. Y', 'leiter')$$, 'check', 'Nur die vier Rollen (Leitung steht nur im Plan-Eintrag)');
select public.t_err($$update public.audit_plan_members set person_name = 'Anderer' where id = public.t_idw('m1')$$, 'permission denied|fest', 'Person einer Rolle ist fest');
insert into public.audit_plan_members (org_id, plan_id, person_name, role) values (:ORG_A, :'p1', 'F. Fach', 'fachexperte');
insert into public.audit_plan_members (org_id, plan_id, person_name, role) values (:ORG_A, :'p1', 'T. Betreuer', 'betreuer') returning id as m_bet \gset
update public.audit_plan_members set removed = true where id = :'m_bet';
select public.t_ok((select removed and removed_at is not null and removed_by <> '' from public.audit_plan_members where id = :'m_bet'), 'Entfernen = Soft-Unlink mit Person und Zeit');
insert into public.audit_plan_members (org_id, plan_id, person_name, role) values (:ORG_A, :'p1', 'T. Betreuer', 'beobachter');
select public.t_ok((select count(*) = 4 from public.audit_plan_members where plan_id = :'p1'), 'Nach dem Entfernen neu anlegbar (Historie bleibt)');
select public.t_err($$update public.audit_plan_members set removed = false where id = '$$ || :'m_bet' || $$'$$, 'gesperrt', 'Entfernte Rolle bleibt gesperrt');
select public.t_err($$delete from public.audit_plan_members$$, 'permission denied|nicht erlaubt', 'kein DELETE bei Mitgliedern');
select public.t_err($$delete from public.audit_plan_items$$, 'permission denied|nicht erlaubt', 'kein DELETE bei Plan-Einträgen');
select public.t_err($$delete from public.audit_plan_events$$, 'permission denied|nicht erlaubt', 'kein DELETE bei der Historie');

-- ---------- 4. Verschieben ----------
select public.t_err($$select public.audit_plan_move(public.t_idw('p1'), date '2027-04-12', date '2027-04-13', 'kurz')$$, '15 Zeichen', 'Verschieben ohne ausreichenden Grund abgelehnt');
select public.t_err($$select public.audit_plan_move(public.t_idw('p1'), date '2027-04-13', date '2027-04-12', 'Ende liegt vor dem Beginn hier')$$, 'Ende vor Beginn', 'Verschieben: Ende vor Beginn abgelehnt');
select public.t_err($$select public.audit_plan_move(public.t_idw('p1'), date '2027-03-01', date '2027-03-02', 'Gleicher Termin wie vorher')$$, 'unverändert', 'Verschieben auf denselben Termin abgelehnt');
:AS_LES
select public.t_err($$select public.audit_plan_move(public.t_idw('p1'), date '2027-04-12', date '2027-04-13', 'Leser versucht zu verschieben')$$, 'bearbeiten darf', 'Leser kann nicht verschieben');
:AS_BEAR
select public.t_ok((select planned_status = 'geplant' and start_date = '2027-04-12' and end_date = '2027-04-13' and moved_from_date = '2027-03-01' and move_count = 1 and plan_year = 2027
  from public.audit_plan_move(public.t_idw('p1'), date '2027-04-12', date '2027-04-13', 'Kunde bittet um späteren Termin nach der Inventur')), 'Verschieben: Status bleibt „geplant“, altes Datum und Zähler gespeichert');
select public.t_ok((select count(*) = 1 and bool_and(old_start = '2027-03-01' and new_start = '2027-04-12' and reason like 'Kunde bittet%' and by_name <> '') from public.audit_plan_events where plan_id = :'p1' and kind = 'verschoben'), 'Historie: altes und neues Datum mit Grund und Person');
select public.t_ok((select planned_status = 'geplant' and moved_from_date = '2027-04-12' and move_count = 2 and plan_year = 2027 from public.audit_plan_move(public.t_idw('p1'), date '2027-12-27', date '2028-01-03', 'Zweite Verschiebung über den Jahreswechsel')), 'Zweite Verschiebung zählt mit; Planjahr folgt dem Beginn');
select public.t_ok((select count(*) = 2 from public.audit_plan_events where plan_id = :'p1' and kind = 'verschoben'), 'Beide Verschiebungen bleiben in der Historie');
select public.t_ok((select plan_year = 2027 and end_date = '2028-01-03' from public.audit_plan_items where id = :'p1'), 'Mehrtägig über den Jahreswechsel möglich');
select public.t_err($$update public.audit_plan_events set reason = 'manipuliert' where plan_id = public.t_idw('p1')$$, 'permission denied', 'Historie nicht änderbar (Rechte)');
:OP
select public.t_err($$update public.audit_plan_events set reason = 'manipuliert' where plan_id = '$$ || :'p1' || $$'$$, 'unveränderlich', 'Historie nicht änderbar (Trigger, auch für den Betreiber)');
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and entity_type = 'qaudit_plan' and entity_id = :'p1' and text like 'Plan verschoben:%'), 'Audit-Trail: Verschiebung mit Grund');
:AS_BEAR

-- ---------- 5. Stornieren ----------
select public.t_err($$select public.audit_plan_cancel(public.t_idw('p2'), 'kurz')$$, '15 Zeichen', 'Storno ohne ausreichenden Grund abgelehnt');
select public.t_ok((select planned_status = 'storniert' and cancel_reason like 'Prozess wird%' from public.audit_plan_cancel(public.t_idw('p2'), 'Prozess wird im Herbst stillgelegt, Audit entfällt')), 'Storno mit Grund');
select public.t_ok((select count(*) = 1 and bool_and(by_name <> '' and reason like 'Prozess wird%') from public.audit_plan_events where plan_id = :'p2' and kind = 'storniert'), 'Historie: Storno mit Grund und Person');
select public.t_ok((select count(*) = 1 from public.audit_plan_items where id = :'p2'), 'Stornierter Eintrag bleibt erhalten');
select public.t_err($$select public.audit_plan_move(public.t_idw('p2'), date '2027-10-01', date '2027-10-01', 'Storniertes verschieben geht nicht')$$, 'offener Plan-Eintrag', 'Stornierter Eintrag nicht verschiebbar');
select public.t_err($$select public.audit_plan_cancel(public.t_idw('p2'), 'Zweites Storno mit langem Grund')$$, 'offener Plan-Eintrag', 'Stornierter Eintrag nicht erneut stornierbar');
select public.t_err($$update public.audit_plan_items set title = 'Umbenannt nach Storno' where id = public.t_idw('p2')$$, 'storniert', 'Stornierter Eintrag nicht änderbar');
select public.t_err($$insert into public.audit_plan_members (org_id, plan_id, person_name, role) values ('$$ || :ORG_A || $$', public.t_idw('p2'), 'Z. Zusatz', 'beobachter')$$, 'nicht mehr offen', 'Stornierter Eintrag: Personen gesperrt');
select public.t_err($$update public.audit_plan_items set planned_status = 'geplant' where id = public.t_idw('p2')$$, 'permission denied', 'Storno nicht rückgängig über die Tabelle');

-- ---------- 6. audits.end_date ----------
insert into public.audits (org_id, kind, title, audit_date, end_date, lead, process_id, process, created_by)
  values (:ORG_A, 'prozess', 'Mehrtägig', current_date + 30, current_date + 32, 'A. Auditor', :'proc_x', 'Plan-Versand 2.4b', 'x') returning id as au_m, nr as au_m_nr \gset
insert into public.t_w1 values ('au_m', :'au_m');
select public.t_ok((select end_date = current_date + 32 from public.audits where id = :'au_m'), 'Mehrtägiges Audit gespeichert');
select public.t_err($$insert into public.audits (org_id, kind, title, audit_date, end_date, lead) values ('$$ || :ORG_A || $$', 'system', 'Falsch', current_date + 30, current_date + 29, 'A. Auditor')$$, 'Ende des Audits|end_date', 'Ende vor Beginn abgelehnt');
select public.t_err($$update public.audits set audit_date = current_date + 40 where id = public.t_idw('au_m')$$, 'Ende des Audits|end_date', 'Beginn hinter dem Ende abgelehnt');
update public.audits set end_date = null where id = :'au_m';
select public.t_ok((select end_date is null from public.audits where id = :'au_m'), 'Ende wieder leerbar (eintägig)');
update public.audits set end_date = current_date + 31, summary = 'Gesamtbewertung für den Test' where id = :'au_m';
select public.t_ok((select status = 'durchfuehrung' from public.qaudit_set_status(:'au_m', 'start')), 'Mehrtägiges Audit startet');
select public.t_ok((select status = 'bericht' from public.qaudit_set_status(:'au_m', 'submit')), 'Mehrtägiges Audit eingereicht');
select public.t_err($$update public.audits set end_date = current_date + 35 where id = public.t_idw('au_m')$$, 'gesperrt', 'Ende ab Bericht gesperrt');
select public.t_ok((select status = 'durchfuehrung' from public.qaudit_set_status(:'au_m', 'back', 'Termin korrigieren')), 'Rückweg bericht → durchfuehrung');
update public.audits set end_date = current_date + 35 where id = :'au_m';
select public.t_ok((select end_date = current_date + 35 from public.audits where id = :'au_m'), 'Nach dem Rückweg ist das Ende wieder änderbar');
select public.t_ok((select count(*) > 0 and bool_and(end_date is null) from public.audits where team_rules = false), 'Alt-Audits ohne Ende (eintägig) bleiben unverändert');
select public.t_ok((select count(*) = 0 from public.audits where end_date is not null and end_date < audit_date), 'Kein Audit mit Ende vor Beginn');

-- ---------- 7. Siegel: Freigabe mit und ohne end_date ----------
:AS_BEAR
select public.t_ok((select status = 'bericht' from public.qaudit_set_status(:'au_m', 'submit')), 'Erneut eingereicht');
:AS_FREI
select public.t_ok((select status = 'abgeschlossen' from public.qaudit_release(:'au_m', '{"nr":"' || :'au_m_nr' || '","answers":{},"findings":[],"enddatum":"x"}', 'Test')), 'Freigabe mit end_date im Siegel');
select public.t_err($$update public.audits set end_date = current_date + 40 where id = public.t_idw('au_m')$$, 'abgeschlossen', 'Freigegeben: Ende unveränderlich');
:OP

-- ---------- 8. Übernahme: frühe Unabhängigkeitsprüfung ----------
:AS_BEAR
insert into public.audit_plan_items (org_id, kind, title, process_id, start_date, end_date, lead, auditee)
  values (:ORG_A, 'prozess', 'Plan mit Konflikt', :'proc_w', '2027-05-03', '2027-05-04', 'K. Planteam (Plan)', 'A. Ansprechpartner') returning id as p3 \gset
insert into public.t_w1 values ('p3', :'p3');
select public.t_err($$select public.audit_plan_start_check(public.t_idw('p3'))$$, 'Interessenkonflikt der Leitung', 'Start: Leitung aus dem auditierten Bereich gesperrt (noch vor dem Anlegen)');
select public.t_err($$select public.audit_plan_start_check(public.t_idw('p3'), 'Einzige Person mit Anlagenkenntnis, Gegenlesen')$$, 'Freigabe-Recht', 'Start: Ausnahme nur mit Freigabe-Recht');
select public.t_err($$select public.audit_plan_start_check(public.t_idw('p3'), 'kurz')$$, 'Interessenkonflikt der Leitung', 'Start: zu kurzer Grund löst die Sperre nicht');
:AS_FREI
select public.t_err($$select public.audit_plan_start_check(public.t_idw('p3'), 'kurz')$$, 'Interessenkonflikt|15 Zeichen', 'Start: zu kurzer Grund auch mit Freigabe-Recht abgelehnt');
select public.t_ok((select (x->>'exception')::boolean and x->'conflicts' = '["abteilung"]'::jsonb and not (x->>'self')::boolean
  from jsonb_array_elements(public.audit_plan_start_check(public.t_idw('p3'), 'Einzige Person mit Anlagenkenntnis, Gegenlesen durch QM')) x where x->>'role' = 'lead'), 'Start: Ausnahme der Leitung mit Freigabe-Recht, Konflikt benannt');
:AS_BEAR
update public.audit_plan_items set lead = 'A. Auditor' where id = :'p3';
insert into public.audit_plan_members (org_id, plan_id, person_name, role) values (:ORG_A, :'p3', 'K. Planteam', 'co_auditor');
insert into public.audit_plan_members (org_id, plan_id, person_name, role) values (:ORG_A, :'p3', 'W. Wächter', 'betreuer');
select public.t_err($$select public.audit_plan_start_check(public.t_idw('p3'))$$, 'Interessenkonflikt im Auditteam: K. Planteam', 'Start: Co-Auditor aus dem Bereich gesperrt');
:AS_FREI
select public.t_err($$select public.audit_plan_start_check(public.t_idw('p3'), '', '[{"person":"K. Planteam","reason":"zu kurz"}]')$$, 'Interessenkonflikt im Auditteam', 'Start: Team-Ausnahme mit kurzem Grund abgelehnt');
select public.t_ok((select jsonb_array_length(r) = 3 and (r->1->>'exception')::boolean and not (r->2->>'exception')::boolean
  from (select public.audit_plan_start_check(public.t_idw('p3'), '', '[{"person":"k.  PLANTEAM (Plan)","reason":"Fachwissen zur Anlage nötig, wird gegengelesen"}]') r) q), 'Start: Ausnahme im Team (Schreibweise normalisiert), Betreuer nur Hinweis');
:AS_BEAR
select public.t_ok((select jsonb_array_length(r) = 4 and not bool_or((x->>'exception')::boolean) from (select public.audit_plan_start_check(public.t_idw('p1')) r) q, jsonb_array_elements(q.r) x group by q.r), 'Start: verschobener, aber offener Eintrag ist startbar (keine Konflikte)');
:OP

-- Übernahme: Audit anlegen (App) und verknüpfen
:AS_BEAR
insert into public.audits (org_id, kind, title, audit_date, end_date, lead, process_id, process, auditee, created_by)
  values (:ORG_A, 'prozess', 'Aus Plan', '2027-05-03', '2027-05-04', 'A. Auditor', :'proc_w', 'Plan-Montage 2.4b', 'A. Ansprechpartner', 'x') returning id as au_p \gset
insert into public.audits (org_id, kind, title, audit_date, lead, process_id, process, created_by)
  values (:ORG_A, 'prozess', 'Falscher Prozess', '2027-05-03', 'A. Auditor', :'proc_x', 'Plan-Versand 2.4b', 'x') returning id as au_x \gset
select public.t_err($$select public.audit_plan_link(public.t_idw('p3'), '$$ || :'au_x' || $$')$$, 'passt nicht', 'Verknüpfen: anderer Prozess abgelehnt');
select public.t_err($$select public.audit_plan_link(public.t_idw('p3'), gen_random_uuid())$$, 'gibt es nicht', 'Verknüpfen: unbekanntes Audit abgelehnt');
select public.t_ok((select planned_status = 'uebernommen' and audit_id = :'au_p' from public.audit_plan_link(:'p3', :'au_p')), 'Übernahme: Plan-Eintrag „als Audit übernommen“ mit Verweis');
select public.t_ok((select count(*) = 1 and bool_and(audit_id = :'au_p') from public.audit_plan_events where plan_id = :'p3' and kind = 'uebernommen'), 'Historie: Übernahme mit Audit');
select public.t_err($$select public.audit_plan_link(public.t_idw('p3'), '$$ || :'au_p' || $$')$$, 'nicht mehr offen', 'Zweite Verknüpfung abgelehnt');
select public.t_err($$select public.audit_plan_move(public.t_idw('p3'), date '2027-06-01', date '2027-06-01', 'Übernommener Eintrag bleibt stehen')$$, 'offener Plan-Eintrag', 'Übernommener Eintrag nicht verschiebbar');
select public.t_err($$update public.audit_plan_items set title = 'Neu' where id = public.t_idw('p3')$$, 'übernommen', 'Übernommener Eintrag nicht änderbar');
:OP
select public.t_ok((select count(*) = 1 from public.audit_plan_items where audit_id = :'au_p'), 'Ein Audit gehört zu höchstens einem Plan-Eintrag');

-- ---------- 9. Audit-Trail, Ketten ----------
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and entity_type = 'qaudit_plan' and action = 'insert'), 'Audit-Trail: Plan angelegt');
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and entity_type = 'qaudit_plan' and text like 'Plan storniert:%'), 'Audit-Trail: Storno mit Grund');
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and entity_type = 'qaudit_plan' and text like 'Plan als Audit%übernommen'), 'Audit-Trail: Übernahme');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette Firma A gültig');
select public.t_ok((select ok from public.audit_verify(:ORG_B)), 'Audit-Kette Firma B gültig');
select 'Alle Tests bestanden (W1 Audit-Jahresplan)';
