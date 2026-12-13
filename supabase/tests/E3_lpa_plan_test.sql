-- Verhaltenstests AP B3 (LPA-Plan & Auswertung). Läuft nach E2.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_MELD  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LESE  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
select id as wp from public.workplaces where org_id = :ORG_A and name = 'Test B2 Platz' \gset
select id as c from public.checklists where org_id = :ORG_A and title = 'T-B2 LPA Montage' \gset
select areas as meld_areas from public.memberships where user_id = '00000000-0000-0000-0000-0000000000a5' \gset
update public.memberships set areas = null where user_id = '00000000-0000-0000-0000-0000000000a5';

-- ---------- Anlegen und Rechte ----------
:AS_BEAR
select public.t_err($$select public.lpa_plan_create('$$ || :'c' || $$', null, 1, 'woche', 1)$$, 'Bearbeiten & Freigeben', 'Bearbeiter pflegt keinen Plan');
:AS_HOST
select public.t_err($$select public.lpa_plan_create('$$ || :'c' || $$', null, 3, 'woche', 1)$$, 'keine Prüfpunkte', 'Layer ohne Punkte');
select public.t_err($$select public.lpa_plan_create('$$ || :'c' || $$', null, 1, 'stunde', 1)$$, 'Rhythmus', 'unbekannter Rhythmus');
select public.t_err($$select public.lpa_plan_create('$$ || :'c' || $$', null, 1, 'woche', 0)$$, '1 bis 31', 'Soll mindestens 1');
select public.t_err($$select public.lpa_plan_create('$$ || :'c' || $$', null, 1, 'woche', 1, '', current_date - 400)$$, 'höchstens ein Jahr', 'gültig ab begrenzt');
select id as p from public.lpa_plan_create(:'c', :'wp', 1, 'woche', 2, 'M. Muster') \gset
select public.t_err($$select public.lpa_plan_create('$$ || :'c' || $$', '$$ || :'wp' || $$', 1, 'monat', 1)$$, 'schon einen aktiven Plan', 'kein zweiter aktiver Plan');
select id as p2 from public.lpa_plan_create(:'c', null, 1, 'monat', 4) \gset
select public.t_err($$update public.lpa_plans set target = 1 where id = '$$ || :'p' || $$'$$, 'permission denied', 'kein direktes Schreiben');
:OP
select public.t_err($$update public.lpa_plans set target = 1 where id = '$$ || :'p' || $$'$$, 'nur Verantwortliche', 'Soll ist auch für den Betreiber fest');
select public.t_err($$delete from public.lpa_plans where id = '$$ || :'p' || $$'$$, '.', 'nie löschen');

-- ---------- Ändern, Deaktivieren ----------
:AS_HOST
select public.t_ok((public.lpa_plan_update(:'p', 'B. Beispiel', true)).owner = 'B. Beispiel', 'Verantwortliche geändert');
select public.t_ok(not (public.lpa_plan_update(:'p', 'B. Beispiel', false)).active, 'deaktiviert');
select id as p3 from public.lpa_plan_create(:'c', :'wp', 1, 'tag', 1) \gset
select public.t_err($$select public.lpa_plan_update('$$ || :'p' || $$', '', true)$$, 'schon einen aktiven Plan', 'Aktivieren prüft Doppelte');
:AS_BEAR
select public.t_err($$select public.lpa_plan_update('$$ || :'p3' || $$', 'x', false)$$, 'Bearbeiten & Freigeben', 'Bearbeiter ändert keinen Plan');

-- ---------- Lesen und Auswertung ----------
:AS_MELD
select public.t_ok((select count(*) = 3 from public.lpa_plans where checklist_id = :'c'), '„Begrenzt“ sieht den Plan');
select public.lpa_report(:ORG_A) as rep \gset
select public.t_ok(jsonb_array_length((:'rep')::jsonb->'runs') >= 1, 'Auswertung enthält abgeschlossene Audits – auch fremde');
select public.t_ok(exists (select 1 from jsonb_array_elements((:'rep')::jsonb->'findings') f where f->>'text' = 'Drehmoment messen'), 'Abweichungen mit Fragetext');
select public.t_ok((:'rep')::jsonb->'runs'->0 ? 'day' and not ((:'rep')::jsonb->'runs'->0 ? 'by_name'), 'Kalendertag, keine Namen');
:AS_LESE
select public.t_ok((select count(*) = 3 from public.lpa_plans where checklist_id = :'c'), 'Leser sieht den Plan');
:OP
update public.memberships set areas = array['aufgaben'] where user_id = '00000000-0000-0000-0000-0000000000a5';
:AS_MELD
select public.t_ok((select count(*) = 0 from public.lpa_plans), 'ohne Bereich kein Plan');
select public.t_err($$select public.lpa_report('$$ || :'org_a' || $$')$$, 'Kein Zugriff', 'ohne Bereich keine Auswertung');
:OP
update public.memberships set areas = :'meld_areas' where user_id = '00000000-0000-0000-0000-0000000000a5';
select public.t_ok(not has_table_privilege('anon', 'public.lpa_plans', 'select')
  and not has_function_privilege('anon', 'public.lpa_plan_create(uuid, uuid, integer, text, integer, text, date)', 'execute')
  and not has_function_privilege('anon', 'public.lpa_report(uuid, date)', 'execute'), 'anon ohne Zugriff');
select public.t_ok((select count(*) >= 3 from public.audit_log where entity_type = 'lpa' and entity_id = :'p'), 'Audit je Änderung');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (AP B3)';
