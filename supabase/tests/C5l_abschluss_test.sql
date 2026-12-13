-- Verhaltenstests AP 5l (Abschluss Phase A: Demo-Daten Erinnerung bei offener Übernahme). Läuft nach C5k; Firma „neue-firma“ hat die Demo-Daten aus 99/B3g/C5g.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_NEU   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}'', false); set role authenticated;'
\set AS_SVC   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'

:OP
select id as org_n from public.organizations where slug = 'neue-firma' \gset
\set ORG_N '''':org_n''''
select count(*) as n_vor from public.shift_handovers where org_id = :ORG_N \gset

:AS_NEU
select public.t_err($$select public.demo_seed_phase_a('$$ || :'org_n' || $$')$$, 'permission denied|Betreiber', 'Demo-Daten Phase A nicht für den Host');
:AS_SVC
select public.demo_seed_phase_a(:ORG_N) as demo \gset
select public.t_ok(not (:'demo'::jsonb->>'skipped')::boolean and :'demo'::jsonb ? 'uebergabe_wartet' and (:'demo'::jsonb->>'erinnerungen')::int >= 1 and :'demo'::jsonb ? 'info',
  'Demo-Daten Phase A eingespielt (' || :'demo' || ')');
select public.t_ok(auth.uid() is null and auth.role() = 'service_role' and coalesce(current_setting('allican.setup_org', true), '') = '', 'Anmeldung und Einrichtungs-Modus danach wie vorher');
select public.t_ok((public.demo_seed_phase_a(:ORG_N)->>'skipped')::boolean, 'zweiter Lauf ändert nichts');
:OP
select public.t_ok((select count(*) from public.shift_handovers where org_id = :ORG_N) = :n_vor + 1, 'eine Übergabe mehr');
select public.t_ok((select count(*) from public.shift_handovers where org_id = :ORG_N and status = 'uebergeben') = 2, 'zwei Übergaben warten auf Übernahme');
select public.t_ok((select x.handed_at < now() - interval '2 hours' and x.scope_name = 'Montage Linie 2' and x.created_by = 'Demo-Daten'
                    from public.shift_handovers x where x.org_id = :ORG_N and x.status = 'uebergeben' order by x.handed_at limit 1), 'die ältere wartet länger als die Frist, Name „Demo-Daten“');
select public.t_ok((select count(*) from public.notifications where org_id = :ORG_N and kind = 'uebergabe_offen' and resolved_at is null) >= 1
               and (select count(*) from public.notifications where org_id = :ORG_N and kind = 'info' and dedupe_key = 'demo:phase_a:glocke') >= 1, 'Erinnerung und Info in der Glocke');
select public.t_ok(not exists (select 1 from public.notifications where org_id = :ORG_N and (kind = 'info' or ref_type = 'uebergabe') and mail_status = 'offen'), 'Demo-Benachrichtigungen gehen nie per Mail raus');
select public.t_ok(exists (select 1 from public.audit_log a where a.org_id = :ORG_N and a.entity_type = 'uebergabe' and a.text like 'Erinnerung: seit mehr als%'), 'Erinnerung im Audit-Trail der Übergabe');
select public.t_ok((select ok from public.audit_verify(:ORG_N)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (5l)';
