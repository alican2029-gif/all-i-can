-- Verhaltenstests „KI-Vorschlag übernommen“ im Server-Audit-Trail. Läuft nach E3.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_MELD  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LESE  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''

:AS_BEAR
select public.audit_ai(:ORG_A, 'checklist', 'ki-test', 'CL-001', '  Vorschlag – Prüfpunkt  ') as a \gset
select public.t_ok((select text = 'KI-Vorschlag geprüft und übernommen: Vorschlag – Prüfpunkt' and action = 'system' and ref = 'CL-001' and by_name <> '' and changes is null
  from public.audit_log where id = :a), 'Eintrag mit festem Anfang, Name vom Server');
select public.t_ok((select count(*) = 1 from public.audit_trail_v where entity_type = 'checklist' and entity_id = 'ki-test'), 'im Audit-Trail sichtbar');
select public.t_err($$select public.audit_ai('$$ || :'org_a' || $$', 'checklist', 'ki-test', '', '   ')$$, '1–500', 'ohne Text');
select public.t_err($$select public.audit_ai('$$ || :'org_a' || $$', 'checklist', 'ki-test', '', repeat('x', 501))$$, '1–500', 'zu lang');
select public.t_err($$select public.audit_ai('$$ || :'org_a' || $$', 'checklist', '', '', 'x')$$, 'Bezug', 'ohne Bezug');
select public.t_err($$select public.audit_ai('$$ || :'org_a' || $$', 'system', 'x', '', 'x')$$, 'Kein Zugriff', 'keine System-Einträge');
select public.t_err($$select public.audit_ai('$$ || :'org_a' || $$', 'erfunden', 'x', '', 'x')$$, 'Kein Zugriff', 'keine unbekannte Art');
select public.t_err($$select public.audit_ai(gen_random_uuid(), 'checklist', 'x', '', 'x')$$, 'Berechtigung', 'fremde Firma');
:AS_LESE
select public.t_err($$select public.audit_ai('$$ || :'org_a' || $$', 'checklist', 'ki-test', '', 'x')$$, 'Berechtigung', 'Nur lesen übernimmt nichts');
:AS_MELD
select public.t_err($$select public.audit_ai('$$ || :'org_a' || $$', 'risiko', 'x', '', 'x')$$, 'Kein Zugriff', 'Bereich nicht freigegeben');
:OP
select public.t_ok(not has_function_privilege('anon', 'public.audit_ai(uuid, text, text, text, text)', 'execute'), 'anon ohne Zugriff');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (KI-Audit)';
