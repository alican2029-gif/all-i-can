-- Verhaltenstests AP 1a (core + Härtung der Fach-Migrationen). Bricht beim ersten Fehler ab.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

-- ---------- Test-Hilfen (laufen mit den Rechten der aufrufenden Rolle) ----------
create or replace function public.t_ok(p boolean, p_label text) returns void language plpgsql as $$
begin if p is distinct from true then raise exception 'TEST FEHLGESCHLAGEN: %', p_label; end if; end $$;
create or replace function public.t_err(p_sql text, p_pattern text, p_label text) returns void language plpgsql as $$
begin
  begin execute p_sql;
  exception when others then
    if sqlerrm !~* p_pattern then raise exception 'TEST FEHLGESCHLAGEN: % – falsche Meldung: %', p_label, sqlerrm; end if;
    return;
  end;
  raise exception 'TEST FEHLGESCHLAGEN: % – kein Fehler', p_label;
end $$;
grant execute on function public.t_ok(boolean, text), public.t_err(text, text, text) to authenticated, anon;
create table if not exists public.t_count (n int); insert into public.t_count values (0);

\set U_HOST  '''00000000-0000-0000-0000-0000000000a1'''
\set U_ADMIN '''00000000-0000-0000-0000-0000000000a2'''
\set U_FREI  '''00000000-0000-0000-0000-0000000000a3'''
\set U_BEAR  '''00000000-0000-0000-0000-0000000000a4'''
\set U_BEGR  '''00000000-0000-0000-0000-0000000000a5'''
\set U_LES   '''00000000-0000-0000-0000-0000000000a6'''
\set U_B     '''00000000-0000-0000-0000-0000000000b1'''
\set OP      'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ADMIN 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEGR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'
\set AS_B     'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', ''{"role":"anon"}'', false); set role anon;'
\set AS_SVC   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'

-- ---------- 1. Betreiber legt Firmen an ----------
:OP
insert into auth.users (id, email) values (:U_HOST, 'host@muster-fertigung.test'), (:U_ADMIN, 'admin@muster-fertigung.test'),
  (:U_FREI, 'qm@muster-fertigung.test'), (:U_BEAR, 'bearb@muster-fertigung.test'), (:U_BEGR, 'werker@muster-fertigung.test'),
  (:U_LES, 'auditor@muster-fertigung.test'), (:U_B, 'host@beispiel-werk.test');
select public.org_create('Muster Fertigung GmbH', 'muster-fertigung', :U_HOST, 'Hanna', 'Host') as org_a \gset
:AS_SVC
select public.org_create('Beispiel Werk GmbH', 'beispiel-werk', :U_B, 'Bernd', 'Beispiel') as org_b \gset
\set ORG_A '''':org_a''''
\set ORG_B '''':org_b''''
:AS_HOST
select public.t_err($$select public.org_create('X', 'x', '00000000-0000-0000-0000-0000000000a1', 'A', 'B')$$, 'permission denied|Betreiber', 'org_create nur Betreiber');
select public.t_err($$insert into public.organizations (name, slug) values ('X', 'x')$$, 'permission denied|row-level|Betreiber', 'Firma direkt anlegen gesperrt');
select public.t_ok((select count(*) from public.organizations) = 1, 'Host sieht nur die eigene Firma');
select public.t_ok(public.is_host(:ORG_A) and not public.is_member(:ORG_B), 'Host A ist Host von A, nicht Mitglied von B');
select public.t_ok((select is_main from public.sites where org_id = :ORG_A and code = 'HQ'), 'Hauptstandort angelegt');

-- ---------- 2. Mitglieder anlegen (Regeln der Verwaltung) ----------
insert into public.memberships (org_id, user_id, level, first_name, last_name, personnel_no) values (:ORG_A, :U_ADMIN, 'admin', 'Anton', 'Admin', '1002');
insert into public.memberships (org_id, user_id, level, first_name, last_name, personnel_no) values (:ORG_A, :U_FREI, 'freigabe', 'Frieda', 'Freigabe', '1003');
insert into public.memberships (org_id, user_id, level, first_name, last_name, personnel_no, position) values (:ORG_A, :U_BEAR, 'bearbeiten', 'Bert', 'Bearbeiter', '1004', 'QS');
insert into public.memberships (org_id, user_id, level, first_name, last_name, areas, personnel_no) values (:ORG_A, :U_BEGR, 'begrenzt', 'Wera', 'Werker', array['fehler', 'dokumente'], '1005');
select public.t_err($$insert into public.memberships (org_id, user_id, level, first_name, last_name) values ('$$ || :ORG_A || $$', '00000000-0000-0000-0000-0000000000a6', 'host', 'L', 'L')$$, 'übertragen', 'zweiter Host nicht anlegbar');
select public.t_err($$insert into public.memberships (org_id, user_id, level, first_name, last_name, personnel_no) values ('$$ || :ORG_A || $$', '00000000-0000-0000-0000-0000000000a6', 'lesen', 'L', 'L', '1004')$$, 'duplicate key|memberships_personnel_uq', 'Personalnummer eindeutig');
select public.t_err($$update public.memberships set areas = array['capa'] where user_id = '00000000-0000-0000-0000-0000000000a5'$$, 'passen nicht zur Stufe', 'Bereich muss zur Stufe passen');
select public.t_err($$update public.memberships set areas = array['gibtsnicht'] where user_id = '00000000-0000-0000-0000-0000000000a5'$$, 'passen nicht zur Stufe', 'unbekannter Bereich');
select public.t_err($$update public.memberships set level = 'admin' where user_id = '00000000-0000-0000-0000-0000000000a1'$$, 'Host bleibt aktiv', 'Host nicht herabstufbar');
select public.t_err($$update public.memberships set user_id = '00000000-0000-0000-0000-0000000000a6' where user_id = '00000000-0000-0000-0000-0000000000a4'$$, 'fest', 'Benutzer der Mitgliedschaft fest');
select public.t_err($$insert into public.memberships (org_id, user_id, level, first_name, last_name, dept_code) values ('$$ || :ORG_A || $$', '00000000-0000-0000-0000-0000000000a6', 'lesen', 'L', 'L', 'XX')$$, 'foreign key|memberships_dept_fk', 'Abteilung muss existieren');
select public.t_err($$insert into public.memberships (org_id, user_id, level, first_name, last_name) values ('$$ || :ORG_B || $$', '00000000-0000-0000-0000-0000000000a6', 'lesen', 'L', 'L')$$, 'row-level|Host und Administrator', 'Host A kann nicht in Firma B schreiben');

:AS_ADMIN
insert into public.memberships (org_id, user_id, level, first_name, last_name, personnel_no) values (:ORG_A, :U_LES, 'lesen', 'Ludwig', 'Leser', '1006');
select public.t_err($$insert into public.memberships (org_id, user_id, level, first_name, last_name) values ('$$ || :ORG_A || $$', '00000000-0000-0000-0000-0000000000b1', 'admin', 'X', 'Y')$$, 'nur der Host', 'Admin legt keine Admins an');
select public.t_err($$update public.memberships set first_name = 'Hanne' where user_id = '00000000-0000-0000-0000-0000000000a1'$$, 'nur der Host', 'Admin ändert den Host nicht');
select public.t_err($$update public.memberships set level = 'freigabe' where user_id = '00000000-0000-0000-0000-0000000000a2'$$, 'Eigene Stufe', 'eigene Stufe nicht änderbar');
update public.memberships set position = 'IT' where user_id = :U_ADMIN;
update public.memberships set level = 'bearbeiten' where user_id = :U_LES;
update public.memberships set level = 'lesen' where user_id = :U_LES;
select public.t_ok((select count(*) from public.member_contacts(:ORG_A)) = 6, 'Admin sieht alle 6 Mitglieder mit E-Mail');
select public.t_ok((select email from public.member_contacts(:ORG_A) where user_id = :U_BEGR) = 'werker@muster-fertigung.test', 'E-Mail für Admin sichtbar');
select public.t_ok(to_regclass('public.members_v') is null, 'keine Sicht auf auth.users im API-Schema');
select public.t_ok(not has_function_privilege('anon', 'public.member_contacts(uuid)', 'EXECUTE'), 'anon darf member_contacts nicht aufrufen');

-- ---------- 3. Stufen und Bereiche ----------
:AS_BEGR
select public.t_err($$insert into public.memberships (org_id, user_id, level, first_name, last_name) values ('$$ || :ORG_A || $$', '00000000-0000-0000-0000-0000000000b1', 'lesen', 'X', 'Y')$$, 'row-level|Host und Administrator', 'Begrenzt darf keine Benutzer anlegen');
select public.t_ok((select count(*) from public.memberships) = 6, 'Mitglieder der eigenen Firma lesbar');
select public.t_ok((select count(*) from public.member_contacts(:ORG_A)) = 0, 'Begrenzt sieht keine E-Mails');
select public.t_ok(public.area_allowed(:ORG_A, 'fehler'), 'begrenzt: fehler erlaubt');
select public.t_ok(public.area_allowed(:ORG_A, 'karten'), 'begrenzt: karten über dokumente mitfreigegeben');
select public.t_ok(public.area_allowed(:ORG_A, 'aufgaben'), 'begrenzt: aufgaben trotz Einschränkung');
select public.t_ok(not public.area_allowed(:ORG_A, 'sfm'), 'begrenzt: sfm durch Einschränkung gesperrt');
select public.t_ok(not public.area_allowed(:ORG_A, 'dashboard'), 'begrenzt: dashboard durch Stufe gesperrt');
select public.t_ok(not public.area_allowed(:ORG_A, 'verwaltung'), 'begrenzt: keine Verwaltung');
select public.t_ok(public.can_report(:ORG_A) and not public.can_edit(:ORG_A), 'begrenzt: melden ja, bearbeiten nein');
select public.t_ok(not public.can_read_risks(:ORG_A) and not public.can_view_skills(:ORG_A), 'begrenzt: Risiken/Matrix gesperrt (Fach-Hilfen mit neuen Stufen)');
:AS_LES
select public.t_ok(public.area_allowed(:ORG_A, 'dashboard') and not public.area_allowed(:ORG_A, 'fehler') and not public.area_allowed(:ORG_A, 'aufgaben'), 'lesen: Stufenmatrix');
select public.t_ok(public.can_read_risks(:ORG_A) and public.can_view_skills(:ORG_A) and not public.can_report(:ORG_A), 'lesen: Risiken/Matrix lesen, nicht melden');
:AS_FREI
select public.t_ok(public.can_approve(:ORG_A) and not public.can_admin(:ORG_A) and not public.area_allowed(:ORG_A, 'verwaltung'), 'freigabe: freigeben, keine Verwaltung');
:AS_ADMIN
select public.t_ok(public.area_allowed(:ORG_A, 'verwaltung') and public.can_admin(:ORG_A) and not public.is_host(:ORG_A), 'admin: Verwaltung');
select public.t_ok((select count(*) from public.my_orgs()) = 1, 'my_orgs');

-- ---------- 4. Standorte ----------
insert into public.sites (org_id, code, name) values (:ORG_A, 'W2', 'Werk 2');
select public.t_ok(not (select is_main from public.sites where code = 'W2'), 'weiterer Standort nicht Hauptstandort');
select public.t_err($$update public.sites set is_main = true where code = 'W2'$$, 'Hauptstandort', 'Hauptstandort nicht direkt wechseln');
select public.t_err($$update public.sites set code = 'W3' where code = 'W2'$$, 'fest', 'Standort-Kürzel fest');
select public.site_set_main(:ORG_A, (select id from public.sites where org_id = :ORG_A and code = 'W2'));
select public.t_ok((select code from public.sites where org_id = :ORG_A and is_main) = 'W2', 'Hauptstandort gewechselt');
select public.t_err($$update public.sites set active = false where code = 'W2'$$, 'bleibt aktiv', 'Hauptstandort bleibt aktiv');
update public.sites set active = false where org_id = :ORG_A and code = 'HQ';
update public.memberships set home_site_id = (select id from public.sites where org_id = :ORG_A and code = 'W2') where user_id = :U_BEAR;
:OP
select id as site_a from public.sites where org_id = :ORG_A and code = 'W2' \gset
\set SITE_A '''':site_a''''
:AS_B
select public.t_err($$update public.memberships set home_site_id = '$$ || :SITE_A || $$' where user_id = '00000000-0000-0000-0000-0000000000b1'$$, 'foreign key|memberships_org_id_home_site_id_fkey|Eigene', 'fremder Standort nicht zuweisbar');
select public.t_ok((select count(*) from public.sites) = 1, 'Firma B sieht nur eigenen Standort');

-- ---------- 5. Host übertragen ----------
:AS_ADMIN
select public.t_err($$select public.host_transfer('$$ || :ORG_A || $$', '00000000-0000-0000-0000-0000000000a2')$$, 'nur der Host', 'Admin überträgt Host nicht');
:AS_HOST
select public.host_transfer(:ORG_A, :U_ADMIN);
select public.t_ok(public.org_level(:ORG_A) = 'admin', 'bisheriger Host ist Administrator');
:AS_ADMIN
select public.t_ok(public.is_host(:ORG_A), 'neuer Host');
select public.host_transfer(:ORG_A, :U_HOST);
:OP
select public.t_ok((select count(*) from public.memberships where org_id = :ORG_A and level = 'host' and active) = 1, 'genau ein Host');

-- ---------- 6. Löschen / Leeren gesperrt ----------
:AS_HOST
select public.t_err($$delete from public.memberships where user_id = '00000000-0000-0000-0000-0000000000a6'$$, 'permission denied', 'DELETE memberships verweigert');
select public.t_err($$truncate public.audit_log$$, 'permission denied', 'TRUNCATE audit_log verweigert');
select public.t_err($$delete from public.departments$$, 'permission denied', 'DELETE departments (Fach-Migration) verweigert');
select public.t_err($$delete from public.risks$$, 'permission denied', 'DELETE risks (Fach-Migration) verweigert');
:OP
select public.t_err($$delete from public.memberships$$, 'Löschen ist nicht erlaubt', 'DELETE auch als postgres per Trigger gesperrt');
select public.t_err($$truncate public.memberships cascade$$, 'Leeren ist nicht erlaubt', 'TRUNCATE als postgres gesperrt');
select public.t_err($$truncate public.employees cascade$$, 'Leeren ist nicht erlaubt', 'TRUNCATE Fach-Tabelle gesperrt');
select public.t_ok((select count(*) from pg_constraint c join pg_class t on t.oid = c.conrelid join pg_namespace n on n.oid = t.relnamespace
  where n.nspname = 'public' and c.contype = 'f' and c.confrelid = 'public.organizations'::regclass) >= 30, 'org_id-Fremdschlüssel in allen Tabellen');
select public.t_ok(not exists (
  select 1 from information_schema.columns col join information_schema.tables tb using (table_schema, table_name)
  where col.table_schema = 'public' and col.column_name = 'org_id' and tb.table_type = 'BASE TABLE' and col.table_name not like 't\_%'
    and not exists (select 1 from pg_constraint c where c.conrelid = ('public.' || col.table_name)::regclass and c.contype = 'f' and c.confrelid = 'public.organizations'::regclass)),
  'keine Tabelle mit org_id ohne Fremdschlüssel');
select public.t_ok(not exists (
  select 1 from pg_class t join pg_namespace n on n.oid = t.relnamespace where n.nspname = 'public' and t.relkind = 'r' and t.relname not like 't\_%'
    and (has_table_privilege('authenticated', t.oid, 'DELETE') or has_table_privilege('authenticated', t.oid, 'TRUNCATE')
         or has_table_privilege('anon', t.oid, 'DELETE') or has_table_privilege('anon', t.oid, 'TRUNCATE'))), 'keine Tabelle mit DELETE/TRUNCATE für App-Rollen');
select public.t_ok(not exists (select 1 from pg_class t join pg_namespace n on n.oid = t.relnamespace where n.nspname = 'public' and t.relkind = 'r' and t.relname not like 't\_%' and not t.relrowsecurity), 'RLS auf allen Tabellen');

-- ---------- 7. Anon ----------
:AS_ANON
select public.t_err($$select * from public.organizations$$, 'permission denied', 'anon liest keine Firmen');
select public.t_err($$select * from public.memberships$$, 'permission denied', 'anon liest keine Mitglieder');
select public.t_err($$select public.next_number('$$ || :ORG_A || $$', 'defect')$$, 'permission denied', 'anon keine Nummern');

-- ---------- 8. Nummernkreise ----------
:AS_LES
select public.t_err($$select public.next_number('$$ || :ORG_A || $$', 'defect', 2026)$$, 'Keine Berechtigung', 'lesen vergibt keine Nummer');
:AS_BEGR
select public.t_ok(public.next_number(:ORG_A, 'defect', 2026) = 1 and public.next_number(:ORG_A, 'defect', 2026) = 2, 'Nummern fortlaufend');
select public.t_ok(public.next_number(:ORG_A, 'dok:VA') = 1, 'eigener Kreis je Schlüssel');
select public.t_err($$select public.next_number('$$ || :ORG_A || $$', 'Böse Taste')$$, 'counter_key_check|check constraint', 'Schlüssel-Format geprüft');
select public.t_err($$select public.counter_raise('$$ || :ORG_A || $$', 'defect', 2026, 50)$$, 'Keine Berechtigung', 'begrenzt stellt Zähler nicht');
:AS_BEAR
select public.t_ok(public.counter_raise(:ORG_A, 'defect', 2026, 40) = 40 and public.counter_raise(:ORG_A, 'defect', 2026, 10) = 40, 'Zähler nur nach oben');
select public.t_ok(public.next_number(:ORG_A, 'defect', 2026) = 41, 'nach counter_raise weiter');
:AS_B
select public.t_err($$select public.next_number('$$ || :ORG_A || $$', 'defect', 2026)$$, 'Keine Berechtigung', 'fremde Firma keine Nummern');
select public.t_ok(public.next_number(:ORG_B, 'defect', 2026) = 1, 'Zähler je Firma getrennt');

-- ---------- 9. Stammdaten, Firmen-Einstellungen, Zeitzone ----------
:AS_HOST
select public.master_data_init(:ORG_A, '[{"code":"WE","name":"Wareneingang","system":true},{"code":"QS","name":"Qualitätssicherung","system":true},{"code":"PR","name":"Produktion"}]',
  '[{"code":"HL","name":"Hauptlager","releasePlace":"HL-FREI","blockPlace":"HL-SPERR","dept":"WE"}]', 'H. Host');
update public.memberships set dept_code = 'QS' where user_id = :U_FREI;
select public.t_ok(public.org_timezone(:ORG_A) = 'Europe/Vienna', 'Standard-Zeitzone');
update public.org_settings set timezone = 'Europe/Berlin', company_address = 'Musterstraße 1, 1010 Musterstadt', updated_by = 'H. Host' where org_id = :ORG_A;
select public.t_ok(public.org_timezone(:ORG_A) = 'Europe/Berlin', 'Zeitzone je Firma');
select public.t_err($$update public.org_settings set timezone = 'Mond/Basis' where org_id = '$$ || :ORG_A || $$'$$, 'Unbekannte Zeitzone', 'Zeitzone geprüft');
select public.t_err($$update public.org_settings set security = '{"minPw": 4, "sessionMin": 60, "requireMixed": true}' where org_id = '$$ || :ORG_A || $$'$$, 'security_check|check constraint', 'Sicherheitsregeln geprüft');
update public.org_settings set security = '{"minPw": 10, "sessionMin": 30, "requireMixed": true}', updated_by = 'H. Host' where org_id = :ORG_A;
:AS_ADMIN
select public.t_err($$update public.org_settings set security = '{"minPw": 12, "sessionMin": 30, "requireMixed": true}' where org_id = '$$ || :ORG_A || $$'$$, 'nur der Host', 'Sicherheitsregeln nur Host');
update public.org_settings set erp_name = 'ERP-X', updated_by = 'A. Admin' where org_id = :ORG_A;
update public.organizations set name = 'Muster Fertigung GmbH & Co KG' where id = :ORG_A;
select public.t_err($$update public.organizations set slug = 'neu' where id = '$$ || :ORG_A || $$'$$, 'nur der Betreiber', 'Kurzname nur Betreiber');
select public.t_ok((select count(*) from public.audit_trail_v where source = 'stammdaten') >= 4, 'Stammdaten-Protokoll in gemeinsamer Anzeige');

-- Fach-RPCs aus Paket 3d/3e mit den neuen Stufen-Namen
:AS_FREI
select public.t_ok(public.shifts_save(:ORG_A, '[{"code":"frueh","name":"Früh","start":360,"end":840},{"code":"spaet","name":"Spät","start":840,"end":1320},{"code":"nacht","name":"Nacht","start":1320,"end":360}]', 'F. Freigabe') = 3, 'freigabe speichert Schichten');
select public.t_ok(public.doc_kinds_save(:ORG_A, '{"VA": {"label": "Verfahren", "short": "VA", "prefix": "VA-", "digits": 3}}', 'F. Freigabe') ? 'VA', 'freigabe speichert Dokumentarten');
:AS_BEAR
select public.t_err($$select public.shifts_save('$$ || :ORG_A || $$', '[]', 'B. Bearbeiter')$$, 'QM-Leitung', 'bearbeiten speichert keine Schichten');

-- ---------- 10. Mitarbeitende verknüpfen ----------
:AS_BEAR
insert into public.employees (org_id, personal_nr, first_name, last_name, team, start_date, created_by) select :ORG_A, '1005', 'Wera', 'Werker', 'Montage', current_date, 'B. Bearbeiter'
  where exists (select 1 from information_schema.columns where table_name = 'employees' and column_name = 'first_name');
:AS_B
insert into public.employees (org_id, personal_nr, first_name, last_name, team, start_date, created_by) select :ORG_B, '9001', 'Fremd', 'Person', 'Montage', current_date, 'B. Beispiel'
  where exists (select 1 from information_schema.columns where table_name = 'employees' and column_name = 'first_name');
:AS_ADMIN
update public.memberships set employee_id = (select id from public.employees where org_id = :ORG_A and personal_nr = '1005') where user_id = :U_BEGR;
:OP
select public.t_ok((select employee_id is not null from public.memberships where user_id = :U_BEGR), 'Mitgliedschaft mit Mitarbeitenden verknüpft');
select public.t_err($$update public.memberships set employee_id = (select id from public.employees where personal_nr = '9001') where user_id = '00000000-0000-0000-0000-0000000000a6'$$, 'foreign key|memberships_employee_fk', 'Mitarbeitende fremder Firma nicht verknüpfbar');

-- ---------- 11. Audit-Trail ----------
:AS_BEGR
select public.t_ok(public.audit_event(:ORG_A, 'login', 'auth', :U_BEGR, '', 'Anmeldung') > 0, 'Anmeldung protokolliert');
select public.t_err($$select public.audit_event('$$ || :ORG_A || $$', 'insert', 'defect', 'x', '', 'gefälscht')$$, 'nicht erlaubt', 'kein gefälschter Fach-Eintrag per RPC');
select public.t_err($$insert into public.audit_log (org_id, by_name, entity_type, entity_id, action, hash) values ('$$ || :ORG_A || $$', 'x', 'x', 'x', 'system', repeat('0', 64))$$, 'permission denied', 'kein direktes Insert');
select public.t_ok((select count(*) from public.audit_log) = 0, 'begrenzt sieht keine Verwaltungs-Einträge');
select public.t_ok((select count(*) from public.audit_trail_v) = 0, 'begrenzt sieht kein Stammdaten-Protokoll');
:AS_ADMIN
select public.t_ok((select count(*) from public.audit_log where entity_type = 'member') >= 6, 'Mitglieder-Änderungen protokolliert');
select public.t_ok((select by_name from public.audit_log where entity_type = 'member' and action = 'insert' and entity_id = (select id::text from public.memberships where user_id = '00000000-0000-0000-0000-0000000000a6')) = 'A. Admin (IT)'
   or (select by_name from public.audit_log where entity_type = 'member' and action = 'insert' and entity_id = (select id::text from public.memberships where user_id = '00000000-0000-0000-0000-0000000000a6')) = 'A. Admin', 'Name der handelnden Person serverseitig');
select public.t_ok(exists (select 1 from public.audit_log where entity_type = 'site' and action = 'status' and text = 'Deaktiviert'), 'Deaktivieren als Status protokolliert');
select public.t_ok(exists (select 1 from public.audit_log where entity_type = 'org' and by_name = 'Betreiber'), 'Anlage durch Betreiber protokolliert');
select public.t_ok((select changes->'level' from public.audit_log where entity_type = 'member' and action = 'update' and changes ? 'level' order by id limit 1) = '{"old": "lesen", "new": "bearbeiten"}'::jsonb, 'Feldänderung alt/neu');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Kette Firma A gültig');
select public.t_err($$select * from public.audit_verify('$$ || :ORG_B || $$')$$, 'Host und Administrator', 'fremde Kette nicht prüfbar');
select public.t_err($$update public.audit_log set text = 'x'$$, 'permission denied|unveränderlich', 'Audit-Trail nicht änderbar');
:OP
select public.t_err($$update public.audit_log set text = 'x' where id = 1$$, 'unveränderlich', 'auch postgres ändert nicht');
select public.t_ok((select ok from public.audit_verify(:ORG_B)), 'Kette Firma B gültig');

-- ---------- 12. Firma deaktiviert ----------
select public.org_deactivate(:ORG_B, 'Test: Zugriff gesperrt (10_core)');
:AS_B
select public.t_ok(public.org_level(:ORG_B) is null and (select count(*) from public.sites) = 0, 'deaktivierte Firma: kein Zugriff');
:OP
select public.org_reactivate(:ORG_B, 'Test: Zugriff wieder frei (10_core)');

select 'Alle Tests bestanden' as ergebnis;
