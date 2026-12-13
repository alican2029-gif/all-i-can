-- Verhaltenstests AP 5h (PIN-Login für Werker am Tablet). Läuft nach C5g.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ADMIN 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEGR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'
\set AS_TAB   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000d5b1","role":"authenticated","session_id":"sess-tab-1"}'', false); set role authenticated;'
\set AS_TAB2  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000d5b1","role":"authenticated","session_id":"sess-tab-2"}'', false); set role authenticated;'
\set AS_TABX  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000d5b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_SRV   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
select id as org_b from public.organizations where slug = 'beispiel-werk' \gset
\set ORG_A '''':org_a''''
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000d5b1', 'geraet-b1@geraete.allican.invalid'),
  ('00000000-0000-0000-0000-00000000d5b2', 'geraet-b2@geraete.allican.invalid') on conflict do nothing;
select id as wp from public.workplaces where org_id = :ORG_A and active order by name limit 1 \gset
-- Mitarbeiter ohne Konto mit Personalnummer
insert into public.employees (org_id, first_name, last_name, personal_nr, team, start_date, created_by)
  values (:ORG_A, 'Tina', 'Test5h', '5501', 'Montage', current_date - 400, 'Test') returning id as emp \gset
insert into public.employees (org_id, first_name, last_name, personal_nr, team, start_date, created_by)
  values (:ORG_A, 'Ohne', 'Nummer5h', '', 'Montage', current_date - 400, 'Test') returning id as emp_nonr \gset
select d.id as doc from public.documents d join public.document_revisions r on r.document_id = d.id and r.status = 'gueltig'
 where d.org_id = :ORG_A and d.active order by d.nr limit 1 \gset

-- ---------- 1. Sicherheitsregeln ----------
select public.t_ok(public.security_error('{"minPw":8,"sessionMin":60,"requireMixed":true,"pinLen":6,"workerIdleMin":10}') is null, 'PIN-Regeln gültig');
select public.t_ok(public.security_error('{"minPw":8,"sessionMin":60,"requireMixed":true,"pinLen":3}') like 'PIN-Länge%', 'PIN-Länge < 4 abgelehnt');
select public.t_ok(public.security_error('{"minPw":8,"sessionMin":60,"requireMixed":true,"pinLen":9}') like 'PIN-Länge%', 'PIN-Länge > 8 abgelehnt');
select public.t_ok(public.security_error('{"minPw":8,"sessionMin":60,"requireMixed":true}') is null, 'alte Regeln ohne PIN-Felder bleiben gültig');
select public.t_ok((public.pin_rules(:ORG_A)->>'pinLen')::int = 6 and (public.pin_rules(:ORG_A)->>'workerIdleMin')::int = 10, 'Standard: 6 Ziffern, 10 Minuten');
select public.t_ok(public.pin_trivial('111111') and public.pin_trivial('123456') and public.pin_trivial('654321') and public.pin_trivial('5501', '5501')
  and not public.pin_trivial('482915') and not public.pin_trivial('135790'), 'einfache PINs erkannt');

-- ---------- 2. Tablet anlegen (nur Host/Administrator) ----------
:AS_FREI
select public.t_err($$select public.device_register('$$ || :'org_a' || $$', '00000000-0000-0000-0000-00000000d5b1', 'Test 5h Tablet', 'frei')$$, 'Host und Administrator', 'QM-Leitung legt keine Tablets an');
:AS_ADMIN
select public.t_err($$select public.device_register('$$ || :'org_a' || $$', '00000000-0000-0000-0000-0000000000a5', 'Test 5h Tablet', 'frei')$$, 'schon vergeben', 'vorhandenes Personenkonto nicht als Tablet');
select public.t_err($$select public.device_register('$$ || :'org_a' || $$', '00000000-0000-0000-0000-00000000d5b1', 'Test 5h Tablet', 'arbeitsplatz', gen_random_uuid())$$, 'Arbeitsplatz nicht gefunden', 'fremder Arbeitsplatz abgelehnt');
select public.device_register(:ORG_A, '00000000-0000-0000-0000-00000000d5b1', 'Test 5h Tablet', 'arbeitsplatz', :'wp') as reg \gset
select (:'reg'::jsonb)->>'id' as dev, (:'reg'::jsonb)->>'code' as code \gset
select public.t_ok(:'code' ~ '^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$', 'Koppel-Code 8 Zeichen ohne verwechselbare Zeichen');
select public.t_ok((select place_name <> '' and pair_code_hash is not null and pair_expires_at > now() from public.shopfloor_devices where id = :'dev'), 'Tablet mit Einsatzort, Code nur als Hash');
select public.t_err($$select public.device_register('$$ || :'org_a' || $$', '00000000-0000-0000-0000-00000000d5b2', 'test 5h tablet', 'frei')$$, 'gibt es schon', 'Name je Firma eindeutig');
select public.t_err($$insert into public.shopfloor_devices (org_id, user_id, name) values ('$$ || :'org_a' || $$', '00000000-0000-0000-0000-00000000d5b2', 'Direkt')$$, 'vorgesehenen Funktionen|row-level security|permission', 'kein direktes Anlegen');
select public.t_err($$update public.memberships set level = 'bearbeiten' where user_id = '00000000-0000-0000-0000-00000000d5b1'$$, 'Tablets & PIN', 'Geräte-Mitgliedschaft nicht über die Benutzerverwaltung änderbar');
select public.t_ok((select kind = 'device' and level = 'begrenzt' and 'karten' = any (areas) from public.memberships where user_id = '00000000-0000-0000-0000-00000000d5b1'), 'Mitgliedschaft zeigt die Art „device“');
:AS_BEAR
select public.t_ok((select count(*) = 0 from public.shopfloor_devices), 'Bearbeiter sieht keine Tablets');

-- ---------- 3. Koppeln (nur Server) ----------
:AS_ADMIN
select public.t_err($$select public.device_pair_claim('$$ || :'code' || $$')$$, 'permission denied|Nur für den Server', 'Koppeln nicht im Browser');
:AS_SRV
select public.t_ok(public.device_pair_claim('ZZZZ-ZZZZ') is null, 'falscher Code liefert nichts');
select public.device_pair_claim(lower(replace(:'code', '-', ' '))) as claim \gset
select public.t_ok((:'claim'::jsonb)->>'user_id' = '00000000-0000-0000-0000-00000000d5b1', 'Code eingelöst (Groß/Klein, Leerzeichen egal)');
select public.t_ok(public.device_pair_claim(:'code') is null, 'Code nur einmal einlösbar');
:OP
select public.t_ok((select paired_at is not null and pair_code_hash is null from public.shopfloor_devices where id = :'dev'), 'gekoppelt, Code gelöscht');

-- ---------- 4. Tablet ohne Werker: nur lesen ----------
:AS_TAB
select public.t_ok(public.is_device(:ORG_A) and not public.can_report(:ORG_A) and public.is_member(:ORG_A), 'Tablet ohne Werker: Mitglied, aber kein Schreiben');
select public.t_ok(public.actor_name(:ORG_A) = 'Tablet Test 5h Tablet', 'handelnde Person = Tablet');
select public.t_ok((select count(*) > 0 from public.workplaces), 'Prüfkarten-Arbeitsplätze lesbar');
select public.t_ok(not public.can_view_quality(:ORG_A), 'keine Qualitätsdaten wie ein Leser');
select public.t_err($$insert into public.defects (org_id, error_type, location, description) values ('$$ || :'org_a' || $$', 'Kratzer', 'Montage', 'ohne Werker')$$, 'row-level security', 'Melden ohne Werker abgelehnt');
select public.t_err($$select public.dok_confirm_read('$$ || :'doc' || $$')$$, 'PIN anmelden', 'Lesebestätigung ohne Werker abgelehnt');
select public.t_ok((public.worker_current(:ORG_A))->'worker' = 'null'::jsonb and (public.worker_current(:ORG_A))->'device'->>'name' = 'Test 5h Tablet', 'worker_current ohne Werker');
:AS_TABX
select public.t_err($$select public.worker_login('$$ || :'org_a' || $$', '5501', '000000')$$, 'neu koppeln', 'ohne Sitzungs-Kennung keine PIN-Anmeldung');
:AS_BEGR
select public.t_err($$select public.worker_login('$$ || :'org_a' || $$', '5501', '000000')$$, 'gekoppelten Tablet', 'PIN-Anmeldung nur am Tablet');

-- ---------- 5. Start-PIN (ab Bearbeiten & Freigeben) ----------
:AS_BEAR
select public.t_err($$select public.pin_issue('$$ || :'emp' || $$')$$, 'QM-Leitung', 'Bearbeiter vergibt keine PIN');
select public.t_ok((select count(*) = 0 from public.pin_status(:ORG_A) where employee_id = :'emp'), 'Status ab Bearbeiter lesbar (noch keine PIN)');
:AS_LES
select public.t_err($$select * from public.pin_status('$$ || :'org_a' || $$')$$, 'Berechtigung', 'Leser sieht keinen PIN-Status');
:AS_TAB
select public.t_err($$select public.pin_issue('$$ || :'emp' || $$')$$, 'QM-Leitung', 'Tablet vergibt keine PIN');
:AS_FREI
select public.t_err($$select public.pin_issue('$$ || :'emp_nonr' || $$')$$, 'Personalnummer', 'ohne Personalnummer keine PIN');
select public.pin_issue(:'emp') as pin1 \gset
select public.t_ok(:'pin1' ~ '^\d{6}$' and not public.pin_trivial(:'pin1'), 'Start-PIN mit 6 Ziffern, nicht trivial');
select public.t_ok((select must_change and failed = 0 from public.pin_status(:ORG_A) where employee_id = :'emp'), 'Status: Änderung Pflicht');
select public.t_err($$select pin_hash from public.employee_pins$$, 'permission denied', 'PIN-Hash für niemanden lesbar');
:OP
select public.t_ok((select pin_hash <> :'pin1' and pin_hash like '$2%' from public.employee_pins where employee_id = :'emp'), 'PIN als bcrypt-Hash gespeichert');
select public.t_ok((select count(*) = 1 from public.audit_log where org_id = :ORG_A and entity_type = 'schulung' and entity_id = :'emp' and text like 'Start-PIN vergeben%' and text not like '%' || :'pin1' || '%'), 'Start-PIN im Audit-Trail ohne PIN');

-- ---------- 6. Anmelden, Fehlversuche, Sperre ----------
:AS_TAB
select public.t_ok((public.worker_login(:ORG_A, '5501', '000001'))->>'msg' = 'Personalnummer oder PIN falsch.', 'falsche PIN');
select public.t_ok((public.worker_login(:ORG_A, '9999', :'pin1'))->>'msg' = 'Personalnummer oder PIN falsch.', 'unbekannte Personalnummer: gleiche Meldung');
:OP
select public.t_ok((select failed = 1 from public.employee_pins where employee_id = :'emp'), 'Fehlversuch gespeichert');
select public.t_ok((select fail_count = 2 from public.shopfloor_devices where id = :'dev'), 'Fehlversuche je Tablet gezählt');
:AS_TAB
select public.worker_login(:ORG_A, ' 5501 ', :'pin1') as li \gset
select public.t_ok((:'li'::jsonb->>'ok')::boolean and (:'li'::jsonb->>'must_change')::boolean and :'li'::jsonb->>'name' = 'T. Test5h (Montage)', 'Anmeldung mit Start-PIN, Änderung Pflicht');
select public.t_ok(public.can_report(:ORG_A) and public.actor_name(:ORG_A) = 'T. Test5h (Montage) · Tablet Test 5h Tablet', 'mit Werker: Schreiben, Name Werker · Tablet');
select public.t_ok(public.actor_employee_id(:ORG_A) = :'emp', 'actor_employee_id');
-- PIN ändern
select public.t_ok((public.worker_pin_change(:ORG_A, :'pin1', '123456'))->>'msg' like '%zu einfach%', 'einfache neue PIN abgelehnt');
select public.t_ok((public.worker_pin_change(:ORG_A, :'pin1', '48291'))->>'msg' like '%genau 6 Ziffern%', 'falsche Länge abgelehnt');
select public.t_ok((public.worker_pin_change(:ORG_A, :'pin1', :'pin1'))->>'msg' like '%unterscheiden%', 'gleiche PIN abgelehnt');
select public.t_ok((public.worker_pin_change(:ORG_A, :'pin1', '482915'))->>'ok' = 'true', 'PIN geändert');
select public.t_ok(((public.worker_current(:ORG_A))->'worker'->>'must_change')::boolean = false, 'Änderung nicht mehr Pflicht');
-- Schreiben mit Werker
insert into public.defects (org_id, error_type, location, description) values (:ORG_A, 'Kratzer', 'Montage', 'Test 5h am Tablet gemeldet') returning id as df \gset
:OP
select public.t_ok((select count(*) = 1 from public.audit_log where entity_id = :'df' and by_name = 'T. Test5h (Montage) · Tablet Test 5h Tablet'), 'Meldung im Audit-Trail mit Werker und Tablet');
-- Lesebestätigung für den Werker
:AS_TAB
select (public.dok_confirm_read(:'doc')).id as rd \gset
:OP
select public.t_ok((select method = 'tablet' and employee_id = :'emp' and user_id is null and confirmed_by_user_id = '00000000-0000-0000-0000-00000000d5b1'
                         and user_name = 'T. Test5h (Montage)' from public.document_reads where id = :'rd'), 'Lesebestätigung für den Werker (Art tablet)');
select public.t_ok((select count(*) = 1 from public.audit_log where entity_type = 'dok' and entity_id = :'doc' and text like 'Gelesen und verstanden am Tablet%' and by_name like 'T. Test5h%'), 'Lesebestätigung im Audit-Trail');
:AS_TAB
select public.t_ok((public.dok_confirm_read(:'doc')).id = :'rd', 'zweite Bestätigung liefert dieselbe');
select public.t_ok((select count(*) = 1 from public.document_reads where id = :'rd'), 'Werker sieht eigene Bestätigung am Tablet');
:AS_FREI
select public.t_ok(public.dok_confirm_read_for(:'doc', array[:'emp']::uuid[], 'Test') = 0, 'Unterweisung überspringt am Tablet bestätigte Person');

-- andere Sitzung desselben Tablets: kein Werker
:AS_TAB2
select public.t_ok(not public.can_report(:ORG_A), 'Werker-Sitzung gilt nur für diese Konto-Sitzung');
-- Inaktivität
:OP
select set_config('allican.device_op', 'on', false);
update public.worker_sessions set last_seen_at = now() - interval '11 minutes' where device_user = '00000000-0000-0000-0000-00000000d5b1' and ended_at is null;
select set_config('allican.device_op', '', false);
:AS_TAB
select public.t_ok(not public.can_report(:ORG_A) and not public.worker_ping(:ORG_A), 'nach Inaktivität kein Schreiben mehr');
select public.t_ok(public.worker_logout(:ORG_A, 'inaktiv'), 'abgelaufene Sitzung sauber beendet');
:OP
select public.t_ok((select end_reason = 'inaktiv' from public.worker_sessions where device_user = '00000000-0000-0000-0000-00000000d5b1' order by started_at desc limit 1), 'Ende: inaktiv');
select public.t_err($$update public.worker_sessions set end_reason = 'abgemeldet' where device_user = '00000000-0000-0000-0000-00000000d5b1'$$, 'vorgesehenen Funktionen', 'Sitzungen nicht direkt änderbar');
-- Sperre nach 5 Fehlversuchen
:AS_TAB
select public.worker_login(:ORG_A, '5501', '000002') is not null as x1 \gset
select public.worker_login(:ORG_A, '5501', '000003') is not null as x2 \gset
select public.worker_login(:ORG_A, '5501', '000004') is not null as x3 \gset
select public.worker_login(:ORG_A, '5501', '000005') is not null as x4 \gset
select public.t_ok((public.worker_login(:ORG_A, '5501', '000006'))->>'msg' like '%gesperrt%', 'fünfter Fehlversuch sperrt');
select public.t_ok((public.worker_login(:ORG_A, '5501', '482915'))->>'msg' like 'PIN gesperrt bis%', 'gesperrt auch mit richtiger PIN');
:OP
select public.t_ok((select count(*) = 1 from public.audit_log where entity_type = 'geraet' and entity_id = :'dev' and text like '%PIN für 15 Minuten gesperrt'), 'Sperre im Audit-Trail');
:AS_FREI
select public.t_ok(public.pin_unlock(:'emp'), 'QM-Leitung entsperrt');
:AS_TAB
select public.t_ok((public.worker_login(:ORG_A, '5501', '482915'))->>'ok' = 'true', 'nach Entsperren wieder anmelden');
select public.t_ok(public.worker_ping(:ORG_A), 'Ping hält die Sitzung');
select public.t_ok(public.worker_logout(:ORG_A), 'abmelden');
select public.t_ok(not public.can_report(:ORG_A) and public.actor_name(:ORG_A) = 'Tablet Test 5h Tablet', 'nach Abmelden wieder nur lesen');
-- Pause je Tablet nach 10 Fehlversuchen in 10 Minuten
:OP
select set_config('allican.device_op', 'on', false);
update public.shopfloor_devices set fail_count = 9, fail_window_at = now() where id = :'dev';
select set_config('allican.device_op', '', false);
:AS_TAB
select public.worker_login(:ORG_A, '7777', '123123') is not null as x5 \gset
select public.t_ok((public.worker_login(:ORG_A, '5501', '482915'))->>'msg' like 'Zu viele Fehlversuche an diesem Tablet%', 'Tablet pausiert nach 10 Fehlversuchen');
:OP
select set_config('allican.device_op', 'on', false);
update public.shopfloor_devices set paused_until = null where id = :'dev';
select set_config('allican.device_op', '', false);

-- ---------- 7. PIN neu, Tablet deaktivieren ----------
:AS_TAB
select public.t_ok((public.worker_login(:ORG_A, '5501', '482915'))->>'ok' = 'true', 'angemeldet');
:AS_FREI
select public.pin_issue(:'emp') as pin2 \gset
:AS_TAB
select public.t_ok(not public.can_report(:ORG_A), 'neue Start-PIN beendet laufende Sitzung');
select public.t_ok((public.worker_login(:ORG_A, '5501', :'pin2'))->>'ok' = 'true', 'mit neuer Start-PIN angemeldet');
:AS_ADMIN
select public.t_err($$select public.device_set_active('$$ || :'dev' || $$', false, '')$$, 'Grund', 'Deaktivieren nur mit Grund');
select public.t_ok(not (public.device_set_active(:'dev', false, 'Tablet defekt')).active, 'Tablet deaktiviert');
:AS_TAB
select public.t_ok(not public.is_member(:ORG_A) and not public.can_report(:ORG_A), 'deaktiviertes Tablet ohne Zugriff');
:OP
select public.t_ok((select end_reason = 'geraet_deaktiviert' from public.worker_sessions where device_id = :'dev' order by started_at desc limit 1), 'Sitzung beendet');
:AS_ADMIN
select public.t_ok((public.device_set_active(:'dev', true)).active, 'wieder aktiviert');
select (public.device_new_code(:'dev'))->>'code' as code2 \gset
select public.t_ok((public.device_update(:'dev', 'Test 5h Tablet Montage', 'frei')).place_name = '', 'Tablet umbenannt, frei');
:AS_TAB
select public.t_ok(public.actor_name(:ORG_A) = 'Tablet Test 5h Tablet Montage', 'neuer Name');

-- ---------- 8. Mandantentrennung, Löschen, Audit ----------
:OP
:AS_TAB
select public.t_err($$select public.worker_login('$$ || :'org_b' || $$', '5501', '482915')$$, 'gekoppelten Tablet', 'Tablet nur in seiner Firma');
:OP
select public.t_err($$delete from public.shopfloor_devices where id = '$$ || :'dev' || $$'$$, 'nicht erlaubt|permission', 'Tablets nicht löschbar');
select public.t_err($$delete from public.employee_pins where employee_id = '$$ || :'emp' || $$'$$, 'nicht erlaubt|permission', 'PINs nicht löschbar');
select public.t_err($$delete from public.worker_sessions$$, 'nicht erlaubt|permission', 'Sitzungen nicht löschbar');
select public.t_ok((select count(*) >= 8 from public.audit_log where org_id = :ORG_A and entity_type = 'geraet' and entity_id = :'dev'), 'Audit-Trail am Tablet');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (5h)';
