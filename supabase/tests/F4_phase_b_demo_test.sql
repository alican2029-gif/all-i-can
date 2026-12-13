-- Verhaltenstests B12 (Demo-Daten Phase B). Läuft nach F3; Firma „neue-firma“ hat die Demo-Daten aus 99/B3g/C5g/C5l.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_NEU   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}'', false); set role authenticated;'
\set AS_SVC   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'

:OP
select id as org_n from public.organizations where slug = 'neue-firma' \gset
\set ORG_N '''':org_n''''

:AS_NEU
select public.t_err($$select public.demo_seed_phase_b('$$ || :'org_n' || $$')$$, 'permission denied|Betreiber', 'Demo-Daten Phase B nicht für den Host');
:AS_SVC
select public.demo_seed_phase_b(:ORG_N) as demo \gset
select public.t_ok((:'demo'::jsonb ?& array['lpa', 'schulungstermin', 'feedback', 'teamboard', 'lehrling']), 'alle Teile eingespielt (' || :'demo' || ')');
select public.t_ok(auth.uid() is null and coalesce(current_setting('allican.setup_org', true), '') = '', 'Anmeldung danach wie vorher');
select public.t_ok((public.demo_seed_phase_b(:ORG_N)->>'skipped')::boolean, 'zweiter Lauf ändert nichts');
:OP
select public.t_ok((select count(*) from public.lpa_runs where org_id = :ORG_N and status = 'abgeschlossen') >= 1 and (select count(*) from public.lpa_plans where org_id = :ORG_N) = 2, 'LPA mit Plan und Durchgang');
select public.t_ok((select count(*) from public.team_posts where org_id = :ORG_N) = 3 and (select count(*) from public.apprentice_feedback where org_id = :ORG_N) = 1, 'Team-Board und Gespräch');
select public.t_ok(exists (select 1 from public.notifications where org_id = :ORG_N and ref_type = 'schulung_termin')
  and not exists (select 1 from public.notifications where org_id = :ORG_N and ref_type in ('schulung_termin', 'unterweisung') and mail_status = 'offen'), 'Erinnerung ohne Mail');
select public.t_ok(not has_function_privilege('authenticated', 'public.demo_seed_phase_b(uuid)', 'execute') and not has_function_privilege('anon', 'public.demo_seed_phase_b(uuid)', 'execute'), 'nur Betreiber');
select public.t_ok((select ok from public.audit_verify(:ORG_N)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (AP B12)';
