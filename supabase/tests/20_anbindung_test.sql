-- Verhaltenstests AP 1b (Anbindung & Login). Läuft nach 10_core_test.sql in derselben Datenbank. Bricht beim ersten Fehler ab.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set U_HOST  '''00000000-0000-0000-0000-0000000000a1'''
\set U_BEAR  '''00000000-0000-0000-0000-0000000000a4'''
\set U_NEU   '''00000000-0000-0000-0000-0000000000c1'''
\set OP      'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ADMIN 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_NEU   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', ''{"role":"anon"}'', false); set role anon;'
\set AS_SVC   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'

-- ---------- 1. Neue Firma: Host einladen (Benutzer existiert), org_create, org_setup, demo_seed ----------
:OP
insert into auth.users (id, email) values (:U_NEU, 'host@neue-firma.test');
:AS_SVC
select public.t_ok(public.user_id_by_email(' HOST@neue-firma.test ') = :U_NEU, 'user_id_by_email ohne Groß/Klein und Leerzeichen');
select public.t_ok(public.user_id_by_email('unbekannt@x.test') is null, 'unbekannte E-Mail → null');
select public.org_create('Neue Firma GmbH', 'neue-firma', :U_NEU, 'Nina', 'Neu') as org_n \gset
\set ORG_N '''':org_n''''
\set DEPTS '''[{"code":"WE","name":"Wareneingang","system":true},{"code":"QS","name":"Qualitätssicherung","system":true},{"code":"PR","name":"Produktion"}]'''
\set LOCS '''[{"code":"L1","name":"Hauptlager","kind":"lager","testPrefix":"P","releasePlace":"F1","blockPlace":"S1","dept":"QS"}]'''
\set LISTS '''{"fehlerarten":[{"id":"fehlerarten:kratzer","label":"Kratzer"},{"id":"fehlerarten:sonst","label":"Sonstiges","flags":["rest"]}]}'''
\set TPL '''{"fehlerarten":[{"id":"fehlerarten:kratzer","label":"Kratzer"},{"id":"fehlerarten:grat","label":"Grat"},{"id":"fehlerarten:sonst","label":"Sonstiges","flags":["rest"]}]}'''
select public.t_err($$select public.demo_seed('$$ || :ORG_N || $$', '[]', '[]', '[]')$$, 'zuerst einrichten', 'demo_seed erst nach org_setup');
select public.t_err($$select public.org_setup('$$ || :ORG_N || $$', '[]', '[]', '{}', 'metall', '{}', null, 'Mars/Olympus')$$, 'Zeitzone', 'unbekannte Zeitzone abgelehnt');
select public.org_setup(:ORG_N, :DEPTS, :LOCS, :LISTS, 'metall', :TPL, null, 'Europe/Vienna') as r1 \gset
select public.t_ok((select count(*) from public.departments where org_id = :ORG_N) = 3, 'Abteilungen angelegt');
select public.t_ok((select count(*) from public.picklist_items where org_id = :ORG_N and list_key = 'fehlerarten' and active) = 3, 'Liste + Vorlage angewendet');
select public.t_ok((select industry = 'metall' and timezone = 'Europe/Vienna' and setup_at is not null from public.org_settings where org_id = :ORG_N), 'Branche, Zeitzone, Einrichtung vermerkt');
select public.t_ok(exists (select 1 from public.master_data_log where org_id = :ORG_N and by_name = 'Betreiber (Einrichtung)'), 'Protokoll mit Betreiber-Namen');
select count(*) as n_log from public.master_data_log where org_id = :ORG_N \gset
select public.org_setup(:ORG_N, :DEPTS, :LOCS, :LISTS, 'metall', :TPL, null, 'Europe/Vienna') as r2 \gset
select public.t_ok((select count(*) from public.master_data_log where org_id = :ORG_N) = :n_log, 'org_setup zweiter Lauf ändert nichts');
select public.t_ok(current_setting('allican.setup_org', true) is null or current_setting('allican.setup_org', true) = '', 'Einrichtungs-Modus nach dem Aufruf aus');
select public.demo_seed(:ORG_N, '[{"code":"GG","name":"Getriebegehäuse"}]',
  '[{"id":"p-gh300","groupCode":"GG","name":"Getriebegehäuse GH-300","drawingNo":"ZN-GG-300","drawingRev":"C"}]',
  '[{"id":"v-gh300-a","productId":"p-gh300","name":"Ausführung A","articleNo":"300100"}]')->>'variants' as n_var \gset
select public.t_ok(:n_var = 1 and (select demo_data from public.org_settings where org_id = :ORG_N), 'Demo-Artikelstamm eingespielt');
select public.t_ok((public.demo_seed(:ORG_N, '[]', '[]', '[]')->>'skipped')::boolean, 'demo_seed zweiter Lauf übersprungen');

-- ---------- 2. Nur der Betreiber ----------
:AS_NEU
select public.t_ok(public.is_host(:ORG_N), 'eingeladene Person ist Host');
select public.t_err($$select public.org_setup('$$ || :ORG_N || $$', '[]', '[]', '{}', 'metall', '{}', null, 'Europe/Vienna')$$, 'permission denied|Betreiber', 'org_setup nicht für Host');
select public.t_err($$select public.demo_seed('$$ || :ORG_N || $$', '[]', '[]', '[]')$$, 'permission denied|Betreiber', 'demo_seed nicht für Host');
select public.t_err($$select public.user_id_by_email('x@y.test')$$, 'permission denied|Server', 'user_id_by_email nicht für Benutzer');
select public.t_err($$select public.auth_failed('x@y.test')$$, 'permission denied|Server', 'auth_failed nicht für Benutzer');
select set_config('allican.setup_org', :ORG_N, false);
select public.t_ok(not public.setup_mode(:ORG_N), 'Einrichtungs-Modus nicht von Benutzern einschaltbar');
select set_config('allican.setup_org', '', false);
:AS_ANON
select public.t_err($$select public.profile_update('A', 'B', '', '#123456')$$, 'permission denied|angemeldet', 'profile_update nicht anonym');

-- ---------- 3. Eigenes Profil ----------
:AS_BEAR
select public.t_ok(public.profile_update('Bert', 'Bauer', 'bb', '#2A7FFF') = 1, 'eigenes Profil geändert');
select public.t_ok((select first_name = 'Bert' and last_name = 'Bauer' and initials = 'BB' and color = '#2a7fff' from public.memberships where user_id = :U_BEAR), 'Werte gespeichert, Kürzel groß');
select public.t_ok(public.profile_update('Bert', 'Bauer', 'BB', '#2a7fff') = 0, 'unveränderter Stand: nichts geändert');
:AS_HOST
select public.t_ok((select changes->'last_name' from public.audit_log where entity_type = 'member' and action = 'update' and changes ? 'last_name' order by id desc limit 1)
  = '{"old": "Bearbeiter", "new": "Bauer"}'::jsonb, 'Namensänderung im Audit-Trail');
:AS_BEAR
select public.t_err($$select public.profile_update('Bert', 'Bauer', 'TOOLONG', '#2a7fff')$$, 'Kürzel', 'Kürzel zu lang');
select public.t_err($$select public.profile_update('Bert', 'Bauer', 'B', 'rot')$$, 'Farbe', 'Farbe ungültig');
update public.memberships set last_name = 'X' where user_id = :U_BEAR;
select public.t_ok((select last_name from public.memberships where user_id = :U_BEAR) = 'Bauer', 'direktes Ändern weiter gesperrt (RLS)');
update public.memberships set level = 'admin' where user_id = :U_BEAR;
:AS_ADMIN
select set_config('allican.self_profile', 'on', false);
select public.t_err($$update public.memberships set level = 'lesen' where user_id = '00000000-0000-0000-0000-0000000000a2'$$, 'nur Vorname', 'Schalter erlaubt keine eigene Stufe');
select public.t_err($$update public.memberships set last_name = 'X' where user_id = '00000000-0000-0000-0000-0000000000a4'$$, 'eigene Profil', 'Schalter erlaubt keine fremden Profile');
select set_config('allican.self_profile', '', false);
:AS_HOST
select public.t_ok((select level from public.memberships where user_id = :U_BEAR) = 'bearbeiten', 'Stufe unverändert');
update public.memberships set initials = 'BBA' where user_id = :U_BEAR;
select public.t_ok((select initials from public.memberships where user_id = :U_BEAR) = 'BBA', 'Host pflegt Kürzel');

-- ---------- 4. Anmeldungen ----------
:AS_SVC
select public.t_ok(public.auth_failed('bearb@muster-fertigung.test') = 1, 'Fehlversuch protokolliert');
select public.t_ok(public.auth_failed('niemand@x.test') = 0, 'unbekannte E-Mail: nichts');
:AS_BEAR
select public.audit_event((select org_id from public.memberships where user_id = '00000000-0000-0000-0000-0000000000a4'), 'login', 'auth', '00000000-0000-0000-0000-0000000000a4', 'Anmeldung', 'Angemeldet');
select public.t_ok((select count(*) from public.my_logins((select org_id from public.memberships where user_id = '00000000-0000-0000-0000-0000000000a4'))) = 2, 'eigene Anmeldungen inkl. Fehlversuch sichtbar');
select public.t_ok((select text from public.my_logins((select org_id from public.memberships where user_id = '00000000-0000-0000-0000-0000000000a4')) order by at limit 1) like 'Fehlgeschlagene Anmeldung für B. Bauer', 'Fehlversuch mit Namen');
:AS_ADMIN
select public.t_ok((select by_name from public.audit_log where text like 'Fehlgeschlagene%' order by id desc limit 1) = 'System (Anmeldung)', 'Fehlversuch: handelnd System');
select public.t_ok((select count(*) from public.my_logins((select org_id from public.memberships where user_id = '00000000-0000-0000-0000-0000000000a4'))) = 0, 'fremde Anmeldungen nicht über my_logins');
select public.t_ok((select ok from public.audit_verify((select org_id from public.memberships where user_id = '00000000-0000-0000-0000-0000000000a4'))), 'Kette nach 1b weiter gültig');
:OP
select public.t_ok((select ok from public.audit_verify(:ORG_N)), 'Kette der neuen Firma gültig');

-- ---------- 5. Tabellenrechte service_role (Server-Routen) ----------
:OP
select public.t_ok(has_table_privilege('service_role', 'public.organizations', 'SELECT') and has_table_privilege('service_role', 'public.memberships', 'UPDATE')
  and has_table_privilege('service_role', 'public.org_settings', 'SELECT') and has_function_privilege('service_role', 'public.member_contacts(uuid)', 'EXECUTE'), 'service_role liest/schreibt');
select public.t_ok(not has_table_privilege('service_role', 'public.organizations', 'DELETE') and not has_table_privilege('service_role', 'public.audit_log', 'TRUNCATE'), 'service_role löscht nicht');
:AS_SVC
select public.t_ok((select count(*) from public.organizations) >= 3, 'service_role sieht alle Firmen');

select 'Alle Tests bestanden (1b)' as ergebnis;
