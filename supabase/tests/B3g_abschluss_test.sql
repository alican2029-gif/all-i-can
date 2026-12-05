-- Verhaltenstests AP 3g (Demo-Daten Lieferantenmanagement & Kostenrechnung). Läuft nach B3f; Firma „neue-firma“ hat die Demo-Daten aus 99.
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
select public.t_err($$select public.demo_seed_suppliers('$$ || :'org_n' || $$')$$, 'permission denied|Betreiber', 'Demo-Daten AP 3 nicht für den Host');
:AS_SVC
select public.demo_seed_suppliers(:ORG_N) as demo \gset
select public.t_ok(not (:'demo'::jsonb->>'skipped')::boolean and :'demo'::jsonb ? 'lieferanten' and :'demo'::jsonb ? 'lieferantenaudit' and :'demo'::jsonb ? 'kosten',
  'Demo-Daten AP 3 eingespielt (' || :'demo' || ')');
select public.t_ok(auth.uid() is null and auth.role() = 'service_role' and coalesce(current_setting('allican.setup_org', true), '') = '', 'Anmeldung und Einrichtungs-Modus danach wie vorher');
select public.t_ok((public.demo_seed_suppliers(:ORG_N)->>'skipped')::boolean, 'zweiter Lauf ändert nichts');
:OP
select public.t_ok((select count(*) from public.suppliers where org_id = :ORG_N) = 5, '5 Lieferanten');
select public.t_ok((select count(*) from public.inspection_orders where org_id = :ORG_N and supplier_id is not null) = 2, 'Demo-Prüfaufträge zugeordnet');
select public.t_ok((select count(*) from public.inspection_orders where org_id = :ORG_N and on_time) >= 1, 'Liefertreue erfasst');
select public.t_ok((select count(*) from public.defects where org_id = :ORG_N and supplier_id is not null) = 1, 'Lieferanten-Reklamation');
select public.t_ok((select status = 'abgeschlossen' and hash <> '' from public.audits where org_id = :ORG_N and extern_type = 'lieferant'), 'Lieferantenaudit freigegeben');
select public.t_ok((select pct = 87 from public.supplier_audit_results where org_id = :ORG_N), 'Erfüllungsgrad 87 % (52 von 60 Punkten)');
select public.t_ok((select count(*) = 1 from public.capa_all c join public.audits a on a.id::text = c.ref_id where a.org_id = :ORG_N and a.extern_type = 'lieferant'), 'Maßnahme aus der Abweichung im Cockpit');
select public.t_ok((select bool_and(ok) from public.audits_projekte_verify(:ORG_N)) is not false, 'Siegel der Audits gültig');
select public.t_ok((select count(*) from public.quality_costs where org_id = :ORG_N and kind = 'fehler') = 3
               and (select sum(amount) from public.quality_costs where org_id = :ORG_N and kind = 'fehler' and chargeable) = 380.00
               and (select claim from public.quality_costs where org_id = :ORG_N and cost_type = 'sortieren') = 'belastet'
               and (select amount from public.quality_costs where org_id = :ORG_N and cost_type = 'ausschuss') = 460.00, 'Fehlerkosten: 6 h × 45 + 2 h × 55 weiterbelastbar, Ausschuss 25 × 18,40');
select public.t_ok((select count(*) = 1 from public.quality_costs where org_id = :ORG_N and kind = 'einsparung'), 'Einsparung an einer Maßnahme');
select public.t_ok((select created_by from public.suppliers where org_id = :ORG_N limit 1) = 'Demo-Daten', 'Name „Demo-Daten“');
select public.t_ok((select ok from public.audit_verify(:ORG_N)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (3g)';
