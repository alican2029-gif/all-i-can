-- Verhaltenstests AP 3b (Liefertreue, Eingangsdatum, Lieferanten-Regeln). Läuft nach B3a in derselben Datenbank.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEGR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
-- Altdaten simulieren: Eingang fehlt, Migration nachtragen lassen
alter table public.inspection_orders disable trigger user;
update public.inspection_orders set received_at = null where stage <> 'bestellt';
alter table public.inspection_orders enable trigger user;
select public.inspection_orders_backfill_received() > 0 as nachgetragen \gset
select public.t_ok(:'nachgetragen'::boolean, 'Nachtrag hat Altdaten gefunden');
select public.t_ok((select count(*) = 0 from public.inspection_orders where stage <> 'bestellt' and received_at is null), 'Altdaten: Eingang aus dem Anlagedatum');
select id as s1 from public.suppliers where org_id = :ORG_A and nr = '70001' \gset
select coalesce((select l.test_prefix || r.suffix from public.storage_locations l join public.routing_rules r on r.org_id = l.org_id and r.cat = 'A'
                 where l.org_id = :ORG_A and l.code = 'PL'), '') as soll \gset

-- ---------- Eingang und Liefertreue ----------
:AS_BEGR
insert into public.inspection_orders (org_id, cat, article, supplier, supplier_id, qty, unit, lagerort, on_time, received_at)
  values (:ORG_A, 'A', 'Test 3b Gussteil', 'Gusswerk Ost AG', :'s1', 500, 'Stk', 'PL', true, now() - interval '30 days') returning id as o1 \gset
select public.t_ok((select on_time is null and received_at is null and stage = 'bestellt' from public.inspection_orders where id = :'o1'), 'Beim Anlegen kein Eingang und keine Liefertreue');
select public.t_err($$update public.inspection_orders set on_time = true where id = '$$ || :'o1' || $$'$$, 'nur über den Wareneingang', 'Liefertreue nicht direkt setzbar');
select public.t_err($$select public.order_set_on_time('$$ || :'o1' || $$', true)$$, 'beim Eingang', 'Termingerecht erst beim Eingang');
select (public.order_advance(:'o1', 'buchen', jsonb_build_object('place', :'soll'))).id is not null as gebucht \gset
select public.t_ok((select received_at is not null and received_at > now() - interval '1 minute' from public.inspection_orders where id = :'o1'), 'Eingang beim Buchen gesetzt');
select (public.order_set_on_time(:'o1', true)).on_time as ot \gset
select public.t_ok(:'ot'::boolean, 'Melder erfasst termingerecht beim Eingang');
:OP
select public.t_ok((select entity_type = 'pruef' and changes ? 'on_time' from public.audit_log where org_id = :ORG_A order by id desc limit 1), 'Liefertreue im Audit-Trail');
:AS_BEGR
select public.t_err($$select public.order_set_on_time('$$ || :'o1' || $$', false)$$, 'ab Bearbeiter', 'Melder korrigiert nicht');
:AS_BEAR
select (public.order_set_on_time(:'o1', false)).on_time as ot2 \gset
select public.t_ok(not :'ot2'::boolean, 'Bearbeiter korrigiert Liefertreue');
select public.t_err($$update public.inspection_orders set received_at = now() - interval '1 year' where id = '$$ || :'o1' || $$'$$, 'Wareneingang|fest', 'Eingangsdatum nicht änderbar');

-- ---------- Regeln je Firma ----------
:AS_BEAR
select public.t_err($$select public.supplier_rules_save('$$ || :'org_a' || $$', 'repeat', '{"days":90,"count":3,"critical_count":2}')$$, 'dürfen', 'Bearbeiter ändert keine Regeln');
:AS_FREI
select public.supplier_rules_save(:ORG_A, 'repeat', '{"days":90,"count":3,"critical_count":2,"critical_types":["Maßabweichung"],"blocked_critical":true}', 'Wiederholfehler-Regel: 3× in 90 Tagen') as r1 \gset
select public.t_ok((select supplier_rules->'repeat'->>'count' = '3' from public.org_settings where org_id = :ORG_A), 'Regel gespeichert');
:OP
select public.t_ok((select entity_type = 'lieferant' and entity_id = 'regeln' from public.audit_log where org_id = :ORG_A order by id desc limit 1), 'Regeländerung im Lieferanten-Audit');
:AS_FREI
select public.t_err($$select public.supplier_rules_save('$$ || :'org_a' || $$', 'repeat', '{"days":3,"count":3,"critical_count":2}')$$, 'Zeitraum', 'Zeitraum geprüft');
select public.t_err($$select public.supplier_rules_save('$$ || :'org_a' || $$', 'repeat', '{"days":90,"count":3,"critical_count":4}')$$, 'kritischen', 'kritische Anzahl höchstens normale Anzahl');
select public.t_err($$select public.supplier_rules_save('$$ || :'org_a' || $$', 'repeat', '{"days":90,"count":3,"critical_count":2,"critical_types":[""]}')$$, 'Fehlerart', 'leere Fehlerart abgelehnt');
select public.t_err($$select public.supplier_rules_save('$$ || :'org_a' || $$', 'kosten', '{}')$$, 'Unbekannte', 'unbekannter Regelbereich');
:OP
select public.t_err($$update public.org_settings set supplier_rules = '{"repeat":{"days":1,"count":3,"critical_count":2}}' where org_id = '$$ || :'org_a' || $$'$$, 'check', 'Prüfung greift auch für den Betreiber');

select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (3b)';
