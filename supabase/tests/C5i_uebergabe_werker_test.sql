-- Verhaltenstests AP 5i (Übergabe und Meldungen mit mehreren Werkern am selben Tablet). Läuft nach C5h.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_TAB   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000d5b1","role":"authenticated","session_id":"sess-5i"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
select id as dev from public.shopfloor_devices where user_id = '00000000-0000-0000-0000-00000000d5b1' \gset
insert into public.workplaces (org_id, team, name) values (:ORG_A, 'Montage', 'Test 5i Platz'), (:ORG_A, 'Montage', 'Test 5i Platz 2') on conflict do nothing;
select id as wp2 from public.workplaces where org_id = :ORG_A and name = 'Test 5i Platz 2' \gset
select id as wp from public.workplaces where org_id = :ORG_A and name = 'Test 5i Platz' \gset
insert into public.employees (org_id, first_name, last_name, personal_nr, team, start_date, created_by)
  values (:ORG_A, 'Udo', 'Test5i', '5502', 'Montage', current_date - 400, 'Test') returning id as emp_b \gset
select id as emp_a from public.employees where org_id = :ORG_A and personal_nr = '5501' \gset
:AS_FREI
select public.pin_issue(:'emp_a') as pin_a \gset
select public.pin_issue(:'emp_b') as pin_b \gset

-- ---------- 1. Übergabe durch Werker A, Übernahme durch Werker B am selben Tablet ----------
:AS_TAB
select (public.worker_login(:ORG_A, '5501', :'pin_a'))->>'ok' = 'true' as ok \gset
select public.t_ok(:'ok'::boolean, 'Werker A angemeldet');
select (public.handover_open(:ORG_A, 'arbeitsplatz', :'wp')).id as h \gset
insert into public.shift_handover_items (org_id, handover_id, kind, text, open) values (:ORG_A, :'h', 'stoerung', 'Test 5i Spanner klemmt', true);
select (public.handover_submit(:'h', 'gelb', 'Spanner klemmt, Instandhaltung informiert')).status as st \gset
select public.t_ok((select handed_by_employee_id = :'emp_a' and handed_device_id = :'dev' and handed_by like 'T. Test5h (Montage) · Tablet%' from public.shift_handovers where id = :'h'), 'übergeben mit Werker A und Tablet');
select public.t_err($$select public.handover_take('$$ || :'h' || $$', '')$$, 'andere Person', 'Werker A übernimmt nicht selbst');
select public.worker_logout(:ORG_A) as x \gset
select public.t_err($$select public.handover_take('$$ || :'h' || $$', '')$$, 'Übergabe nicht gefunden', 'ohne Werker keine Übernahme');
select (public.worker_login(:ORG_A, '5502', :'pin_b'))->>'ok' = 'true' as ok \gset
select public.t_ok(:'ok'::boolean, 'Werker B angemeldet');
select (public.handover_take(:'h', 'übernommen')).status as st2 \gset
select public.t_ok((select status = 'uebernommen' and not alone and taken_by_employee_id = :'emp_b' and taken_device_id = :'dev'
                         and taken_by like 'U. Test5i (Montage) · Tablet%' and handed_by_user_id = taken_by_user_id from public.shift_handovers where id = :'h'),
  'Werker B übernimmt am selben Tablet (gleiches Gerätekonto, andere Person)');
-- dieselbe Person allein: nur mit Begründung
select (public.handover_open(:ORG_A, 'arbeitsplatz', :'wp2')).id as h2 \gset
select (public.handover_submit(:'h2', 'gruen', '')).status as st3 \gset
select public.t_err($$select public.handover_take('$$ || :'h2' || $$', '')$$, 'andere Person', 'Werker B übernimmt eigene Übergabe nicht');
select public.t_ok((public.handover_take(:'h2', '', true, 'Spätschicht allein besetzt')).alone, 'allein mit Begründung');

-- ---------- 2. Meldungen: jeder Werker sieht am Tablet nur die eigenen ----------
insert into public.defects (org_id, error_type, location, description) values (:ORG_A, 'Kratzer', 'Montage', 'Test 5i Meldung Werker B') returning id as df_b \gset
select public.t_ok((select count(*) = 1 from public.defects where id = :'df_b'), 'Werker B sieht eigene Meldung');
select public.worker_logout(:ORG_A) as x \gset
select (public.worker_login(:ORG_A, '5501', :'pin_a'))->>'ok' = 'true' as ok \gset
select public.t_ok((select count(*) = 0 from public.defects where id = :'df_b'), 'Werker A sieht die Meldung von B nicht');
update public.defects set description = 'fremd geändert' where id = :'df_b';
insert into public.defects (org_id, error_type, location, description) values (:ORG_A, 'Kratzer', 'Montage', 'Test 5i Meldung Werker A') returning id as df_a \gset
select public.t_ok((select count(*) = 1 from public.defects where description like 'Test 5i Meldung Werker%'), 'Werker A sieht nur seine eigene');
select public.worker_logout(:ORG_A) as x \gset
select public.t_ok((select count(*) = 0 from public.defects where description like 'Test 5i%'), 'ohne Werker keine Meldungen');
:OP
select public.t_ok((select description = 'Test 5i Meldung Werker B' and reported_by_employee_id = :'emp_b' from public.defects where id = :'df_b'), 'fremde Meldung unverändert, Werker gespeichert');
update public.defects set reported_by_employee_id = :'emp_a' where id = :'df_b';
select public.t_ok((select reported_by_employee_id = :'emp_b' from public.defects where id = :'df_b'), 'Werker der Meldung bleibt fest');
:AS_BEAR
select public.t_ok((select count(*) = 2 from public.defects where description like 'Test 5i Meldung Werker%'), 'Bearbeiter sieht beide');
:OP
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (5i)';
