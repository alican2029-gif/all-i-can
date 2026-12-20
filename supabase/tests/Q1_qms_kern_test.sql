-- Verhaltenstests: Startprofil „QMS-Kern“ und Teil-Flag pruef_lager (Migration 20261217100000). Läuft nach P1.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_SVC   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'
\set AS_AUTH  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}'', false); set role authenticated;'
\set AS_HOSTQ 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000e3","role":"authenticated"}'', false); set role authenticated;'
\set U_Q '''00000000-0000-0000-0000-0000000000e3'''

\set DEPTS '''[{"code":"WE","name":"Wareneingang","system":true},{"code":"QS","name":"Qualitätssicherung","system":true},{"code":"PR","name":"Produktion"}]'''
\set LOCS '''[{"code":"L1","name":"Hauptlager","kind":"lager","testPrefix":"P","releasePlace":"F1","blockPlace":"S1","dept":"QS"}]'''
\set LISTS '''{"fehlerarten":[{"id":"fehlerarten:kratzer","label":"Kratzer"},{"id":"fehlerarten:sonst","label":"Sonstiges","flags":["rest"]}]}'''
\set TPL '''{"fehlerarten":[{"id":"fehlerarten:kratzer","label":"Kratzer"},{"id":"fehlerarten:grat","label":"Grat"},{"id":"fehlerarten:sonst","label":"Sonstiges","flags":["rest"]}]}'''

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''

-- ---------- 1. Katalog: pruef_lager ----------
select public.t_ok((select def and not never_off and requires = array['pruef'] from public.feature_catalog() where key = 'pruef_lager'), 'pruef_lager: Katalogstandard an, braucht pruef, ausschaltbar');
select public.t_ok(public.feature_value(:ORG_A, 'pruef_lager') and public.feature_value(:ORG_A, 'lehrlinge'), 'bestehende Firma bleibt unverändert (kein Backfill)');

-- ---------- 2. Neue Firma mit Startprofil ----------
insert into auth.users (id, email) values (:U_Q, 'host@qms-kern.test');
:AS_SVC
select public.org_create('QMS-Kern Test GmbH', 'qms-kern-test', :U_Q, 'Klara', 'Kern') as org_q \gset
\set ORG_Q '''':org_q''''
select public.org_apply_profile(:ORG_Q) as p1 \gset
:OP
select public.t_ok(not public.feature_value(:ORG_Q, 'lehrlinge') and not public.feature_value(:ORG_Q, 'team') and not public.feature_value(:ORG_Q, 'live')
  and not public.feature_value(:ORG_Q, 'anlagen') and not public.feature_value(:ORG_Q, 'uebergabe') and not public.feature_value(:ORG_Q, 'pruef_lager'), 'Profil: 6 Bereiche geparkt');
select public.t_ok((select bool_and(public.feature_value(:ORG_Q, c.key)) from public.feature_catalog() c
  where c.key not like 'ai\_%' and c.key not in ('lehrlinge', 'team', 'live', 'anlagen', 'uebergabe', 'pruef_lager', 'erstpruefung')), 'Profil: alle übrigen Module an (Wareneingangsprüfung, Regeln, Maßprotokoll, Projekte, FMEA, Kosten …)');
select public.t_ok(not public.feature_value(:ORG_Q, 'erstpruefung'), 'Profil: Abteilungs-Erstprüfung bleibt aus (Standard AUS)');
select public.t_ok(not public.feature_value(:ORG_Q, 'ai_live_content') and not public.feature_value(:ORG_Q, 'ai_asset_chat'), 'Profil: KI-Schalter bleiben aus');
select public.t_ok((select count(*) = 1 from public.audit_log where org_id = :ORG_Q and entity_type = 'settings' and text like 'Startprofil „QMS-Kern“ angewendet%'), 'Audit-Eintrag zum Profil');
-- idempotent: zweiter Aufruf ändert nichts und schreibt keinen weiteren Eintrag
:AS_SVC
select public.org_apply_profile(:ORG_Q) as p2 \gset
:OP
select public.t_ok(:'p1'::jsonb = :'p2'::jsonb and (select count(*) = 1 from public.audit_log where org_id = :ORG_Q and entity_type = 'settings' and text like 'Startprofil%'), 'zweiter Aufruf ändert nichts, kein weiterer Audit-Eintrag');

-- ---------- 3. Geparktes lässt sich wieder einschalten, Abhängigkeit pruef_lager → pruef ----------
:AS_SVC
select public.t_err($$select public.org_apply_profile('$$ || :'org_q' || $$', 'gibtsnicht')$$, 'Unbekanntes Profil', 'unbekanntes Profil abgelehnt');
select public.feature_flag_set(:ORG_Q, 'zeugnis', false) as x \gset
select public.feature_flag_set(:ORG_Q, 'pruef', false) as x \gset
select public.t_err($$select public.feature_flag_set('$$ || :'org_q' || $$', 'pruef_lager', true)$$, 'braucht zuerst: Prüf-Routing', 'pruef_lager braucht die Wareneingangsprüfung');
select public.feature_flag_set(:ORG_Q, 'pruef', true) as x \gset
select public.feature_flag_set(:ORG_Q, 'zeugnis', true) as x \gset
select public.feature_flag_set(:ORG_Q, 'pruef_lager', true) as x \gset
select public.t_err($$select public.feature_flag_set('$$ || :'org_q' || $$', 'pruef', false)$$, 'abhängige Module aktiv sind: Prüflager', 'pruef lässt sich nicht ausschalten, solange pruef_lager an ist');
select public.feature_flag_set(:ORG_Q, 'pruef_lager', false) as x \gset
:OP
select public.t_ok(not public.feature_value(:ORG_Q, 'pruef_lager') and (select count(*) = 1 from public.audit_log where org_id = :ORG_Q and entity_type = 'settings' and text = 'Modul „Prüflager & Lagerplätze“ eingeschaltet'), 'pruef_lager: Bezeichnung im Audit-Trail');

-- ---------- 3b. Profil überschreibt keine anderen Schalter und verletzt keine Abhängigkeit ----------
:AS_SVC
select public.feature_flag_set(:ORG_Q, 'kosten', false) as x \gset
select public.feature_flag_set(:ORG_Q, 'live', true) as x \gset
select public.feature_flag_set(:ORG_Q, 'ai_live_content', true) as x \gset
select public.feature_flag_set(:ORG_Q, 'lehrlinge', true) as x \gset
select public.org_apply_profile(:ORG_Q) as p3 \gset
:OP
select public.t_ok(not public.feature_value(:ORG_Q, 'kosten') and public.feature_value(:ORG_Q, 'ai_live_content') and public.feature_value(:ORG_Q, 'live'), 'Profil: andere Schalter und KI-Flag unverändert, Live bleibt wegen aktivem KI-Schalter an');
select public.t_ok(not public.feature_value(:ORG_Q, 'lehrlinge') and (select feature_flags ->> 'schulungen' is null from public.org_settings where org_id = :ORG_Q), 'Profil: Lehrlinge wieder geparkt, Schulungen nicht angefasst');
:AS_SVC
select public.feature_flag_set(:ORG_Q, 'ai_live_content', false) as x \gset
select public.feature_flag_set(:ORG_Q, 'live', false) as x \gset
select public.feature_flag_set(:ORG_Q, 'kosten', true) as x \gset
:OP

-- ---------- 4. Demo-Befüllung läuft im Profil ohne Abbruch durch ----------
:AS_SVC
select public.org_setup(:ORG_Q, :DEPTS, :LOCS, :LISTS, 'metall', :TPL, null, 'Europe/Vienna') as r1 \gset
select public.demo_seed(:ORG_Q, '[{"code":"GG","name":"Getriebegehäuse"}]',
  '[{"id":"p-gh300","groupCode":"GG","name":"Getriebegehäuse GH-300","drawingNo":"ZN-GG-300","drawingRev":"C"}]',
  '[{"id":"v-gh300-a","productId":"p-gh300","name":"Ausführung A","articleNo":"300100"}]') as d0 \gset
select public.demo_seed_suppliers(:ORG_Q) as d2 \gset
select public.demo_seed_ap5(:ORG_Q) as d3 \gset
select public.demo_seed_phase_a(:ORG_Q) as d4 \gset
select public.demo_seed_phase_b(:ORG_Q) as d5 \gset
select public.demo_seed_phase_c(:ORG_Q) as d6 \gset
:OP
select public.t_ok((:'d3'::jsonb->'skipped_modules') = '["uebergabe"]'::jsonb and (:'d6'::jsonb->'skipped_modules') = '["live"]'::jsonb and (:'d5'::jsonb->'skipped_modules') @> '["team", "lehrlinge"]'::jsonb, 'Demo-Befüllung überspringt die geparkten Module');
select public.t_ok(not exists (select 1 from public.shift_handovers where org_id = :ORG_Q) and not exists (select 1 from public.live_sessions where org_id = :ORG_Q)
  and not exists (select 1 from public.team_posts where org_id = :ORG_Q) and not exists (select 1 from public.apprenticeships where org_id = :ORG_Q), 'keine Daten in geparkten Modulen');
select public.t_ok((:'d0'::jsonb->>'variants')::int = 1 and (:'d2'::jsonb ? 'lieferanten') and (:'d2'::jsonb ? 'kosten'), 'Kernmodule werden weiter befüllt (Artikel, Lieferanten, Fehlerkosten)');

-- ---------- 5. Rechte ----------
:AS_AUTH
select public.t_err($$select public.org_apply_profile('$$ || :'org_a' || $$')$$, 'permission denied', 'authenticated darf das Profil nicht setzen');
:AS_ANON
select public.t_err($$select public.org_apply_profile('$$ || :'org_a' || $$')$$, 'permission denied', 'anon darf das Profil nicht setzen');
:OP
select public.t_ok(exists (select 1 from pg_proc where proname = 'org_apply_profile' and pronamespace = 'public'::regnamespace and proconfig::text like '%search_path=public%' and prosecdef), 'org_apply_profile: security definer mit festem search_path');
select public.t_ok((select ok from public.audit_verify(:ORG_Q)) and (select ok from public.master_data_verify(:ORG_Q)), 'Audit-Ketten gültig');
select 'Alle Tests bestanden (Q1 Startprofil QMS-Kern)';
