-- Verhaltenstests Phase E, E1-2 (Demo-Befüllung überspringt ausgeschaltete Module, ohne Abbruch und ohne die Sperre zu umgehen). Läuft nach I1.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_SVC   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}'', false); set role authenticated;'
\set U_MOD '''00000000-0000-0000-0000-0000000000e2'''

\set DEPTS '''[{"code":"WE","name":"Wareneingang","system":true},{"code":"QS","name":"Qualitätssicherung","system":true},{"code":"PR","name":"Produktion"}]'''
\set LOCS '''[{"code":"L1","name":"Hauptlager","kind":"lager","testPrefix":"P","releasePlace":"F1","blockPlace":"S1","dept":"QS"}]'''
\set LISTS '''{"fehlerarten":[{"id":"fehlerarten:kratzer","label":"Kratzer"},{"id":"fehlerarten:sonst","label":"Sonstiges","flags":["rest"]}],"qualiKategorien":[{"id":"qualiKategorien:sicherheit","label":"Sicherheit"}],"risikoKategorien":[{"id":"risikoKategorien:prozess","label":"Prozess"}]}'''
\set TPL '''{"fehlerarten":[{"id":"fehlerarten:kratzer","label":"Kratzer"},{"id":"fehlerarten:grat","label":"Grat"},{"id":"fehlerarten:sonst","label":"Sonstiges","flags":["rest"]}]}'''
\set RULES '''[{"cat":"A","phase":"muster","scenario":"Neues Bauteil","dept":"QS","suffix":"MP","flow":"standard","keepHook":false,"dueDays":5,"note":""},{"cat":"X","phase":"serie","scenario":"Serie","dept":null,"suffix":null,"flow":"keine","keepHook":false,"dueDays":0,"note":"Keine Prüfung"}]'''
\set NORMS '''[{"seedKey":"iso2768-m-lin","code":"ISO 2768","cls":"m","title":"ISO 2768-1 · Klasse m – Längenmaße","kind":"linear","lookup":"nennmass","crit2Label":"","rows":[{"id":"r1","from":0.5,"to":3,"plus":0.1,"minus":-0.1}],"note":"","source":"ISO 2768-1","active":true}]'''

-- ---------- 1. Neue Firma, danach Module ausschalten (Abhängige zuerst) ----------
:OP
insert into auth.users (id, email) values (:U_MOD, 'host@modul-aus.test');
:AS_SVC
select public.org_create('Modul-aus Demo GmbH', 'modul-aus-demo', :U_MOD, 'Mona', 'Modul') as org_m \gset
\set ORG_M '''':org_m''''
select public.org_setup(:ORG_M, :DEPTS, :LOCS, :LISTS, 'metall', :TPL, null, 'Europe/Vienna') as r1 \gset
select count(public.feature_flag_set(:ORG_M, k, false)) as x from unnest(array['kosten', 'uebergabe', 'team', 'lehrlinge', 'live', 'lpa', 'checklisten']) k \gset
:OP
select public.t_ok(not public.feature_value(:ORG_M, 'kosten') and not public.feature_value(:ORG_M, 'uebergabe') and not public.feature_value(:ORG_M, 'team') and not public.feature_value(:ORG_M, 'lehrlinge')
  and not public.feature_value(:ORG_M, 'live') and not public.feature_value(:ORG_M, 'lpa') and not public.feature_value(:ORG_M, 'checklisten') and public.feature_value(:ORG_M, 'schulungen'), 'sieben Module ausgeschaltet, Schulungen an');
:AS_SVC

-- ---------- 2. Befüllung läuft durch, überspringt, kein AF001 ----------
select public.demo_seed(:ORG_M, '[{"code":"GG","name":"Getriebegehäuse"}]',
  '[{"id":"p-gh300","groupCode":"GG","name":"Getriebegehäuse GH-300","drawingNo":"ZN-GG-300","drawingRev":"C"}]',
  '[{"id":"v-gh300-a","productId":"p-gh300","name":"Ausführung A","articleNo":"300100"}]') as d0 \gset
select public.demo_seed_content(:ORG_M, jsonb_build_object('rules', :RULES::jsonb, 'norms', :NORMS::jsonb)) as d1 \gset
select public.demo_seed_suppliers(:ORG_M) as d2 \gset
select public.demo_seed_ap5(:ORG_M) as d3 \gset
select public.demo_seed_phase_a(:ORG_M) as d4 \gset
select public.demo_seed_phase_b(:ORG_M) as d5 \gset
select public.demo_seed_phase_c(:ORG_M) as d6 \gset
:OP
select public.t_ok((:'d2'::jsonb->'skipped_modules') = '["kosten"]'::jsonb and not (:'d2'::jsonb ? 'kosten') and :'d2'::jsonb ? 'lieferanten', 'Lieferanten: Fehlerkosten übersprungen, Rest läuft (' || :'d2' || ')');
select public.t_ok((:'d3'::jsonb->'skipped_modules') = '["uebergabe"]'::jsonb and not (:'d3'::jsonb ? 'uebergaben') and :'d3'::jsonb ? 'unterweisung', 'AP 5: Übergaben übersprungen, Unterweisung läuft (' || :'d3' || ')');
select public.t_ok((:'d4'::jsonb->'skipped_modules') = '["uebergabe"]'::jsonb and not (:'d4'::jsonb ? 'uebergabe_wartet'), 'Phase A: wartende Übergabe übersprungen (' || :'d4' || ')');
select public.t_ok((:'d5'::jsonb->'skipped_modules') @> '["checklisten", "lpa", "team", "lehrlinge"]'::jsonb and not (:'d5'::jsonb ?| array['lpa', 'teamboard', 'lehrling']) and :'d5'::jsonb ? 'feedback', 'Phase B: LPA, Team-Board, Lehrling übersprungen, Feedback läuft (' || :'d5' || ')');
select public.t_ok((:'d6'::jsonb->'skipped_modules') = '["live"]'::jsonb and (:'d6'::jsonb->>'skipped')::boolean and not (:'d6'::jsonb ?| array['board', 'quiz', 'qa', 'puls']), 'Phase C: Live übersprungen (' || :'d6' || ')');
select public.t_ok((:'d1'::jsonb->'skipped_modules') is null and (:'d0'::jsonb->>'variants')::int = 1, 'Artikelstamm und Fachbereiche ohne Sperrtabellen unverändert');
select public.t_ok(not exists (select 1 from public.quality_costs where org_id = :ORG_M) and not exists (select 1 from public.shift_handovers where org_id = :ORG_M)
  and not exists (select 1 from public.checklists where org_id = :ORG_M) and not exists (select 1 from public.team_posts where org_id = :ORG_M)
  and not exists (select 1 from public.apprenticeships where org_id = :ORG_M) and not exists (select 1 from public.live_sessions where org_id = :ORG_M), 'keine Daten in den gesperrten Tabellen');
select public.t_ok(auth.uid() is null and coalesce(current_setting('allican.setup_org', true), '') = '', 'Einrichtungsmodus nach den Aufrufen aus');
-- die Sperre selbst bleibt: direkter Schreibversuch wird weiter abgelehnt
select public.t_err($$insert into public.quality_costs (org_id, kind, ref_type, ref_id, cost_type, basis, qty, rate, cost_date) select '$$ || :'org_m' || $$', 'fehler', 'defect', id, 'pauschale', 'betrag', 10, 1, current_date from public.defects where org_id = '$$ || :'org_m' || $$' limit 1$$, 'nicht aktiviert', 'Sperre bleibt (keine Umgehung)');

-- ---------- 3. Zweiter Lauf mit ausgeschalteten Modulen ändert nichts ----------
:AS_SVC
select public.t_ok((public.demo_seed_phase_c(:ORG_M)->>'skipped')::boolean and (public.demo_seed_ap5(:ORG_M)->>'skipped')::boolean and (public.demo_seed_phase_a(:ORG_M)->>'skipped')::boolean, 'zweiter Lauf: nichts zu tun');

-- ---------- 4. Module wieder an: die Bausteine werden nachgeholt (alle Module an = vollständiges Ergebnis) ----------
select count(public.feature_flag_set(:ORG_M, k, true)) as x from unnest(array['checklisten', 'lpa', 'lehrlinge', 'team', 'uebergabe', 'kosten', 'live']) k \gset
select public.demo_seed_suppliers(:ORG_M) as e2 \gset
select public.demo_seed_ap5(:ORG_M) as e3 \gset
select public.demo_seed_phase_a(:ORG_M) as e4 \gset
select public.demo_seed_phase_b(:ORG_M) as e5 \gset
select public.demo_seed_phase_c(:ORG_M) as e6 \gset
:OP
select public.t_ok(:'e2'::jsonb ? 'kosten' and (:'e2'::jsonb->'skipped_modules') = '[]'::jsonb, 'Module an: Fehlerkosten nachgeholt (' || :'e2' || ')');
select public.t_ok(:'e3'::jsonb ? 'uebergaben' and (:'e3'::jsonb->'skipped_modules') = '[]'::jsonb, 'Module an: Übergaben nachgeholt');
select public.t_ok(:'e4'::jsonb ? 'uebergabe_wartet', 'Module an: wartende Übergabe nachgeholt');
select public.t_ok((:'e5'::jsonb ?& array['lpa', 'teamboard', 'lehrling']) and (:'e5'::jsonb->'skipped_modules') = '[]'::jsonb, 'Module an: LPA, Team-Board, Lehrling nachgeholt (' || :'e5' || ')');
select public.t_ok((:'e6'::jsonb ?& array['board', 'quiz', 'qa', 'puls', 'puls_klein']) and (:'e6'::jsonb->'skipped_modules') = '[]'::jsonb, 'Module an: Live-Demo nachgeholt');
select public.t_ok((select count(*) from public.team_posts where org_id = :ORG_M) = 3 and (select count(*) from public.live_sessions where org_id = :ORG_M) = 5, 'Zähler wie bei der vollständigen Befüllung');
select public.t_ok((select ok from public.audit_verify(:ORG_M)) and (select ok from public.master_data_verify(:ORG_M)), 'Audit-Ketten gültig');

-- ---------- 5. Härtung ----------
select public.t_ok(not exists (select 1 from pg_proc where proname in ('demo_seed_suppliers', 'demo_seed_ap5', 'demo_seed_phase_a', 'demo_seed_phase_b', 'demo_seed_phase_c')
  and pronamespace = 'public'::regnamespace and (has_function_privilege('anon', oid, 'execute') or has_function_privilege('authenticated', oid, 'execute') or not has_function_privilege('service_role', oid, 'execute')
       or not coalesce(proconfig::text, '') like '%search_path=public, pg_temp%')), 'nur Betreiber, fester search_path, kein anon');
select 'Alle Tests bestanden (I2 Demo-Befüllung und Module)';
