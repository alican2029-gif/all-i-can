-- Verhaltenstests AP B10 (Lehrlingsplan). Läuft nach F2.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;
-- current_date wie die Firma rechnen (sonst schlägt „Zukunft“ zwischen 0 Uhr Ortszeit und 0 Uhr UTC fehl)
set timezone = 'Europe/Berlin';

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_AUSB  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_MELD  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_TAB   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000d5b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'
\set AUSB     '''00000000-0000-0000-0000-0000000000a4'''

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
insert into public.employees (org_id, first_name, last_name, team, start_date, created_by) values (:ORG_A, 'Lena', 'Lehrbeispiel', 'T-B10', current_date - 200, 'Test') returning id as emp \gset

:AS_AUSB
select public.t_err($$select public.apprentice_create('$$ || :'org_a' || $$', '$$ || :'emp' || $$', 'Metalltechnik', current_date - 200, current_date + 900, '00000000-0000-0000-0000-0000000000a4')$$, 'Bearbeiten & Freigeben', 'Bearbeiter legt nicht an');
:AS_HOST
select public.t_err($$select public.apprentice_create('$$ || :'org_a' || $$', '$$ || :'emp' || $$', 'Metalltechnik', current_date, current_date - 1, '00000000-0000-0000-0000-0000000000a4')$$, 'Ende', 'Ende vor Beginn');
select public.t_err($$select public.apprentice_create('$$ || :'org_a' || $$', '$$ || :'emp' || $$', 'Metalltechnik', current_date - 200, current_date + 900, '00000000-0000-0000-0000-0000000000a6')$$, 'Schreibrecht', '„Nur lesen“ bildet nicht aus');
select id as a from public.apprentice_create(:ORG_A, :'emp', 'Metalltechnik', current_date - 200, current_date + 900, :AUSB) \gset
select public.t_err($$select public.apprentice_create('$$ || :'org_a' || $$', '$$ || :'emp' || $$', 'Metalltechnik', current_date - 100, current_date + 900, '00000000-0000-0000-0000-0000000000a4')$$, 'läuft schon', 'nur ein laufendes Lehrverhältnis');

-- Erinnerung an die Ausbildungsperson, genau einmal
select public.t_ok(public.notify_due_apprentices(:ORG_A) = 1, 'Gespräch fällig');
select public.t_ok(public.notify_due_apprentices(:ORG_A) = 0, 'kein zweites Mal');

-- Sichtbarkeit: Ausbildungsperson und ab Freigabe
:AS_AUSB
select public.t_ok((select count(*) = 1 from public.apprenticeships where id = :'a'), 'Ausbildungsperson sieht');
select public.t_ok((select count(*) = 1 from public.notifications where ref_type = 'lehrgespraech' and resolved_at is null), 'Glocke bei der Ausbildungsperson');
select id as m from public.apprentice_milestone_add(:'a', 1, 'Werkzeuge sicher einrichten', current_date + 30) \gset
select public.t_err($$select public.apprentice_feedback_add('$$ || :'a' || $$', current_date + 1, 'gut gemacht', 'weiter so')$$, 'heute', 'nicht in der Zukunft');
select public.t_err($$select public.apprentice_feedback_add('$$ || :'a' || $$', current_date, '', 'weiter so')$$, 'ausfüllen', 'leer');
select id as f from public.apprentice_feedback_add(:'a', current_date, 'GEHEIMTEXT arbeitet sorgfältig', 'Zeichnungen lesen') \gset
select public.t_ok((select count(*) = 0 from public.notifications where ref_type = 'lehrgespraech' and resolved_at is null), 'Erinnerung erledigt');
select public.t_ok((public.apprentice_milestone_set(:'m', 'erfuellt')).done_at = current_date, 'erfüllt');
select public.t_err($$select public.apprentice_milestone_set('$$ || :'m' || $$', 'gestrichen', 'doch nicht')$$, 'schon abgeschlossen', 'nur einmal');
select public.t_err($$select public.apprentice_update('$$ || :'a' || $$', null, 'abgeschlossen')$$, 'Bearbeiten & Freigeben', 'Ausbildungsperson beendet nicht');
select public.t_err($$update public.apprentice_feedback set good = 'x'$$, 'permission denied', 'kein direktes Schreiben');
select public.t_ok((select count(*) >= 4 from public.audit_trail_v where entity_type = 'lehrling' and entity_id = :'a'), 'Audit für Ausbildungsperson');
:AS_MELD
select public.t_ok((select count(*) = 0 from public.apprenticeships) and (select count(*) = 0 from public.apprentice_milestones) and (select count(*) = 0 from public.apprentice_feedback), 'andere sehen nichts');
select public.t_ok((select count(*) = 0 from public.audit_trail_v where entity_type = 'lehrling'), 'auch keinen Audit-Trail');
select public.t_err($$select public.apprentice_feedback_add('$$ || :'a' || $$', current_date, 'gut gemacht', 'weiter so')$$, 'Keine Berechtigung', 'andere schreiben nicht');
:AS_TAB
select public.t_ok((select count(*) = 0 from public.apprenticeships) and (select count(*) = 0 from public.audit_trail_v where entity_type = 'lehrling'), 'Tablet sieht nichts');
:AS_FREMD
select public.t_ok((select count(*) = 0 from public.apprenticeships), 'fremde Firma sieht nichts');
select public.t_err($$select public.apprentice_milestone_add('$$ || :'a' || $$', 1, 'Fremd angelegt', current_date)$$, 'Keine Berechtigung', 'fremde Firma');
:AS_HOST
select public.t_ok((select count(*) = 1 from public.apprentice_feedback where apprenticeship_id = :'a'), 'Freigebende sehen');
select public.t_ok((public.apprentice_update(:'a', null, 'abgeschlossen')).status = 'abgeschlossen', 'beendet');
select public.t_err($$select public.apprentice_feedback_add('$$ || :'a' || $$', current_date, 'gut gemacht', 'weiter so')$$, 'beendet', 'danach nichts mehr');
:OP
select public.t_err($$delete from public.apprentice_feedback where id = '$$ || :'f' || $$'$$, '.', 'nie löschen');
select public.t_ok(not exists (select 1 from public.audit_log where entity_type = 'lehrling' and (coalesce(text, '') like '%GEHEIMTEXT%' or coalesce(changes::text, '') like '%GEHEIMTEXT%')), 'Gesprächsinhalt nicht im Audit');
select public.t_ok(not has_table_privilege('anon', 'public.apprenticeships', 'select') and not has_table_privilege('anon', 'public.apprentice_feedback', 'select')
  and not has_function_privilege('anon', 'public.apprentice_feedback_add(uuid, date, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.apprentice_for_write(uuid)', 'execute'), 'anon ohne Zugriff');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (AP B10)';
