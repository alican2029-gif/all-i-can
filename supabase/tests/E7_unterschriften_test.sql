-- Verhaltenstests B4 (Unterschrift am Tablet). Läuft nach E6.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEGR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
insert into public.employees (org_id, first_name, last_name, personal_nr, team, start_date, created_by) values
  (:'org_a', 'Test', 'B4-Pin', '7701', 'B4', current_date - 100, 'Test'), (:'org_a', 'Test', 'B4-Ohne', '', 'B4', current_date - 100, 'Test'),
  (:'org_a', 'Test', 'B4-Fremd', '', 'B4', current_date - 100, 'Test');
select id as e_pin from public.employees where org_id = :'org_a' and last_name = 'B4-Pin' \gset
select id as e_no from public.employees where org_id = :'org_a' and last_name = 'B4-Ohne' \gset
select id as e_x from public.employees where org_id = :'org_a' and last_name = 'B4-Fremd' \gset
insert into public.skills (org_id, name, category, interval_months, teams) values (:'org_a', 'Test B4 Stapler', (select item_key from public.picklist_items where org_id = :'org_a' and list_key = 'qualiKategorien' and active limit 1), 12, '{}');
select id as sk from public.skills where org_id = :'org_a' and name = 'Test B4 Stapler' \gset
insert into public.training_sessions (org_id, skill_id, date, time, duration_min, location, trainer, participants, created_by)
  values (:'org_a', :'sk', current_date - 1, '08:00', 60, 'Raum 1', 'T. Trainer', array[:'e_pin', :'e_no']::uuid[], 'Test');
select id as s1 from public.training_sessions where org_id = :'org_a' and skill_id = :'sk' \gset
insert into public.training_records (org_id, employee_id, skill_id, status, trainer, session_id, created_by)
  select :'org_a', x, :'sk', 'geplant', 'T. Trainer', :'s1', 'Test' from unnest(array[:'e_pin', :'e_no']::uuid[]) x;
-- eigene PIN (nur Testaufbau)
select set_config('allican.device_op', 'on', false);
insert into public.employee_pins (employee_id, org_id, pin_hash, must_change, set_by) values (:'e_pin', :'org_a', extensions.crypt('482915', extensions.gen_salt('bf', 8)), false, 'Test');
select set_config('allican.device_op', '', false);
select 'data:image/png;base64,' || repeat('iVBORw0KGgo', 30) as img \gset

-- ---------- 1. Rechte ----------
:AS_BEGR
select public.t_err('select public.training_sign_list(''' || :'s1' || ''')', 'keine Berechtigung', 'unter „Bearbeiten“ keine Unterschriftsliste');
:AS_BEAR
select public.t_ok((select count(*) = 2 and count(*) filter (where has_pin) = 1 and count(signed_at) = 0 from public.training_sign_list(:'s1')), 'Liste: zwei Personen, eine mit eigener PIN');
select public.t_err('insert into public.training_signatures (org_id, session_id, employee_id, employee_name, method, image, witness_name, hash) values (''' || :'org_a' || ''', ''' || :'s1' || ''', ''' || :'e_no' || ''', ''X Y'', ''bezeugt'', ''' || :'img' || ''', ''x'', ''y'')', 'permission denied', 'kein direktes Schreiben');

-- ---------- 2. PIN ----------
select public.t_ok((public.training_sign(:'s1', :'e_pin', :'img') ->> 'ok')::boolean = false, 'mit eigener PIN ist Bezeugen nicht möglich');
select public.t_ok((public.training_sign(:'s1', :'e_pin', :'img', '111222') ->> 'msg') = 'PIN falsch.', 'falsche PIN abgelehnt');
:OP
select public.t_ok((select failed = 1 from public.employee_pins where employee_id = :'e_pin'), 'Fehlversuch gezählt');
:AS_BEAR
select public.t_ok(public.training_sign(:'s1', :'e_pin', :'img', '482915') ->> 'method' = 'pin', 'richtige PIN: unterschrieben');
select public.t_err('select public.training_sign(''' || :'s1' || ''', ''' || :'e_pin' || ''', ''' || :'img' || ''', ''482915'')', 'Schon unterschrieben', 'Zeile ist gesperrt');
select public.t_ok(public.training_sign(:'s1', :'e_no', :'img') ->> 'method' = 'bezeugt', 'ohne PIN: bezeugt');
select public.t_err('select public.training_sign(''' || :'s1' || ''', ''' || :'e_x' || ''', ''' || :'img' || ''')', 'eingeplant', 'nicht eingeplant');
select public.t_ok((select count(*) = 2 and bool_and(intact) and bool_and(witness_name <> '') from public.training_signatures_of(:'s1')), 'Protokoll: zwei Unterschriften, Prüfsumme stimmt');

-- ---------- 3. Unveränderlich, Anwesenheit ----------
:OP
select public.t_err('update public.training_signatures set method = ''bezeugt'' where session_id = ''' || :'s1' || '''', 'unveränderlich', 'kein Ändern');
select public.t_err('delete from public.training_signatures where session_id = ''' || :'s1' || '''', 'unveränderlich|gelöscht', 'kein Löschen');
:AS_HOST
select public.t_err('select public.training_session_complete(''' || :'s1' || ''', array[''' || :'e_no' || ''']::uuid[], true, '''')', 'unterschrieben', 'Unterschriebene nicht als abwesend');
select public.t_err('select public.training_session_cancel(''' || :'s1' || ''', ''Testgrund lang'')', 'unterschrieben', 'Termin mit Unterschriften nicht absagbar');
select public.t_ok((public.training_session_complete(:'s1', array[:'e_pin', :'e_no']::uuid[], true, '') ->> 'trained')::int = 2, 'Abschluss mit beiden');
:OP
select public.t_ok((select count(*) = 3 from public.audit_log where org_id = :'org_a' and entity_type = 'schulung' and entity_id = :'s1' and text like 'Unterschrift%'), 'zwei Unterschriften und ein Fehlversuch im Audit-Trail');
select public.t_ok(not has_function_privilege('anon', 'public.training_sign(uuid, uuid, text, text)', 'execute') and not has_table_privilege('anon', 'public.training_signatures', 'select'), 'anon ohne Zugriff');
select public.t_ok((select ok from public.audit_verify(:'org_a')), 'Audit-Kette gültig');
select 'Alle Tests bestanden (B4)';
