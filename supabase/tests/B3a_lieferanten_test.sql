-- Verhaltenstests AP 3a (Lieferantenstamm). Läuft nach A3 in derselben Datenbank. Bricht beim ersten Fehler ab.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEGR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
select id as org_b from public.organizations where slug = 'beispiel-werk' \gset
\set ORG_A '''':org_a''''
\set ORG_B '''':org_b''''
create or replace view public.t_last_audit as
  select l.* from public.audit_log l where l.org_id = (select id from public.organizations where slug = 'muster-fertigung') order by l.id desc limit 1;
grant select on public.t_last_audit to authenticated;

select public.t_ok(public.supplier_norm('Gusswerk Ost GmbH') = public.supplier_norm('gusswerk-ost  Ges.m.b.H.'), 'Name ohne Rechtsform und Satzzeichen verglichen');
select public.t_ok(public.supplier_norm('Gusswerk Ost AG') = 'gusswerkost', 'AG fällt weg');

-- ---------- Anlegen, Rechte ----------
:AS_LES
select public.t_err($$insert into public.suppliers (org_id, nr, name) values ('$$ || :'org_a' || $$', 'L-1', 'Test')$$, 'row-level|policy|permission', 'Leser legt keinen Lieferanten an');
:AS_BEAR
select public.t_err($$insert into public.suppliers (org_id, nr, name) values ('$$ || :'org_a' || $$', 'L-1', 'Test')$$, 'row-level|policy|permission', 'Bearbeiter pflegt den Stamm nicht');
:AS_FREI
insert into public.suppliers (org_id, nr, name, aliases, city, created_by) values (:ORG_A, '70001', '  Gusswerk   Ost AG ', array['Gusswerk Ost', ' GW Ost ', 'gusswerk ost ag', ''], 'Musterstadt', 'Gefälscht') returning id as s1 \gset
select public.actor_name(:ORG_A) as frei \gset
select public.t_ok((select name = 'Gusswerk Ost AG' and aliases = array['GW Ost'] and created_by = :'frei' from public.suppliers where id = :'s1'),
  'Name getrimmt, Aliase bereinigt (gleich dem Namen fällt weg), Name vom Server');
select public.t_ok((select entity_type = 'lieferant' and action = 'insert' from public.t_last_audit), 'Anlegen im Audit-Trail');
insert into public.suppliers (org_id, nr, name) values (:ORG_A, '70002', 'Präzisionsrohr Nord GmbH') returning id as s2 \gset
select public.t_err($$insert into public.suppliers (org_id, nr, name) values ('$$ || :'org_a' || $$', '70001', 'Anderer Name')$$, 'gibt es schon', 'Lieferantennummer eindeutig');
select public.t_err($$insert into public.suppliers (org_id, nr, name) values ('$$ || :'org_a' || $$', '70003', 'Gusswerk Ost GmbH')$$, 'gehört schon', 'gleicher Name trotz anderer Rechtsform abgelehnt');
select public.t_err($$insert into public.suppliers (org_id, nr, name, aliases) values ('$$ || :'org_a' || $$', '70003', 'Neu', array['GW-Ost'])$$, 'gehört schon', 'Alias eines anderen Lieferanten abgelehnt');
select public.t_err($$insert into public.suppliers (org_id, nr, name) values ('$$ || :'org_a' || $$', 'a b', 'Leerzeichen')$$, 'check', 'Nummer ohne Leerzeichen');
select public.t_err($$delete from public.suppliers where id = '$$ || :'s1' || $$'$$, 'permission|Löschen', 'Lieferant nicht löschbar');
:AS_BEGR
select public.t_ok((select count(*) >= 2 from public.suppliers where org_id = :ORG_A), 'Melder liest den Stamm (Wareneingang)');

-- ---------- Verweise ----------
:AS_BEGR
insert into public.inspection_orders (org_id, cat, article, supplier, qty, lagerort) values (:ORG_A, 'A', 'Motorhalter MH-1', 'Gusswerk-Ost', 40, 'PL') returning id as o1 \gset
insert into public.inspection_orders (org_id, cat, article, supplier, qty, lagerort, supplier_id) values (:ORG_A, 'A', 'Rohr', 'Präzisionsrohr Nord GmbH', 10, 'PL', :'s2') returning id as o2 \gset
select public.t_err($$insert into public.inspection_orders (org_id, cat, article, lagerort, supplier_id) values ('$$ || :'org_a' || $$', 'A', 'X', 'PL', gen_random_uuid())$$, 'foreign key|nicht zu dieser Firma', 'unbekannter Lieferant abgelehnt');
:OP
insert into public.suppliers (org_id, name, created_by) values (:ORG_B, 'Fremdfirma Lieferant', '') returning id as sb1 \gset
:AS_BEGR
select public.t_err($$insert into public.inspection_orders (org_id, cat, article, lagerort, supplier_id) values ('$$ || :'org_a' || $$', 'A', 'X', 'PL', '$$ || :'sb1' || $$')$$, 'nicht zu dieser Firma', 'Lieferant einer anderen Firma abgelehnt');
:AS_BEAR
insert into public.risks (org_id, nr, kind, title, category, impact, likelihood, strategy, owner, review_date, supplier, created_by)
  values (:ORG_A, '', 'risiko', 'Test 3a Lieferausfall Guss', 'risikoKategorien:lieferant', 3, 3, 'vermindern', 'M. Muster', current_date + 90, 'GW Ost', '') returning id as rk \gset

-- ---------- Zuordnungshilfe ----------
:AS_BEAR
select public.t_err($$select public.supplier_assign('$$ || :'org_a' || $$', 'Gusswerk-Ost', '$$ || :'s1' || $$')$$, 'dürfen', 'Bearbeiter ordnet nicht zu');
:AS_FREI
select public.supplier_assign(:ORG_A, 'Gusswerk-Ost', :'s1') as r1 \gset
select public.t_ok((:'r1'::jsonb->>'orders')::int >= 1, 'Freitext am Prüfauftrag zugeordnet');
select public.t_ok((select supplier_id = :'s1'::uuid and supplier = 'Gusswerk-Ost' from public.inspection_orders where id = :'o1'), 'Verweis gesetzt, Text bleibt');
select public.t_ok((select aliases @> array['GW Ost'] from public.suppliers where id = :'s1'), 'Alias bleibt erhalten');
select public.supplier_assign(:ORG_A, 'GW Ost', :'s1') as r2 \gset
select public.t_ok((select supplier_id = :'s1'::uuid from public.risks where id = :'rk'), 'Risiko über Alias zugeordnet');
select public.t_ok((select entity_type = 'lieferant' and text like 'Freitext „GW Ost“ zugeordnet%' from public.t_last_audit), 'Zuordnung im Audit-Trail');
select public.supplier_assign(:ORG_A, 'Gusswerk Ost KG', :'s1') as r3 \gset
select public.t_ok((select cardinality(aliases) = 1 from public.suppliers where id = :'s1'), 'gleicher Name (andere Rechtsform) wird kein zusätzlicher Alias');

-- Versiegelter Datensatz bekommt nachträglich keinen Verweis
:OP
select id as sealed from public.protocols where org_id = :ORG_A and status = 'freigegeben' limit 1 \gset
alter table public.protocols disable trigger ab_guard;
update public.protocols set lieferant = 'Gusswerk Ost' where id = :'sealed';
alter table public.protocols enable trigger ab_guard;
:AS_FREI
select public.supplier_assign(:ORG_A, 'Gusswerk Ost', :'s1') as r4 \gset
select public.t_ok((select supplier_id is null from public.protocols where id = :'sealed'), 'unterschriebenes Maßprotokoll bleibt ohne Verweis');

-- ---------- Nummer fest, deaktivieren, zusammenführen ----------
select public.t_err($$update public.suppliers set nr = '79999' where id = '$$ || :'s1' || $$'$$, 'fest', 'verwendete Nummer bleibt fest');
:OP
select public.supplier_used(:'s2') as s2_used \gset
:AS_FREI
update public.suppliers set nr = '70022' where id = :'s2' and not :'s2_used'::boolean;
insert into public.suppliers (org_id, nr, name) values (:ORG_A, '70009', 'Gusswerk Ost Werk 2') returning id as s3 \gset
:AS_BEGR
update public.inspection_orders set supplier_id = :'s3' where id = :'o2';
:AS_FREI
update public.suppliers set active = false where id = :'s3';
:AS_BEGR
select public.t_err($$insert into public.inspection_orders (org_id, cat, article, lagerort, supplier_id) values ('$$ || :'org_a' || $$', 'A', 'X', 'PL', '$$ || :'s3' || $$')$$, 'deaktiviert', 'deaktivierter Lieferant nicht wählbar');
:AS_FREI
update public.suppliers set active = true where id = :'s3';
select public.supplier_merge(:ORG_A, :'s3', :'s1') as m1 \gset
select public.t_ok((select not active and note like 'Zusammengeführt in Gusswerk Ost AG%' from public.suppliers where id = :'s3'), 'Doppelter deaktiviert mit Hinweis');
select public.t_ok((select supplier_id = :'s1'::uuid from public.inspection_orders where id = :'o2'), 'Verweise umgehängt');
select public.t_ok((select aliases @> array['Gusswerk Ost Werk 2'] from public.suppliers where id = :'s1'), 'Name des Doppelten als Alias übernommen');
select public.t_err($$select public.supplier_merge('$$ || :'org_a' || $$', '$$ || :'s1' || $$', '$$ || :'s1' || $$')$$, 'verschiedene', 'nicht mit sich selbst');

-- ---------- CSV-Import ----------
select public.suppliers_import(:ORG_A, ('[{"op":"new","id":"5a000000-0000-4000-8000-0000000003a1","nr":"70100","name":"Kunststofftechnik Süd GmbH","city":"Südstadt"},'
  || '{"op":"update","id":"' || :'s2' || '","city":"Nordhafen","contact_email":"qs@example.invalid"}]')::jsonb, 'Test-Import') as imp \gset
select public.t_ok((:'imp'::jsonb->>'new')::int = 1 and (:'imp'::jsonb->>'updated')::int = 1, 'Import: 1 neu, 1 geändert');
select public.t_ok((select source = 'csv' from public.suppliers where id = '5a000000-0000-4000-8000-0000000003a1'), 'neue Zeile als CSV markiert');
select public.t_ok((select city = 'Nordhafen' and name = 'Präzisionsrohr Nord GmbH' from public.suppliers where id = :'s2'), 'Update ändert nur gelieferte Felder');
select public.t_err($$select public.suppliers_import('$$ || :'org_a' || $$', '[{"op":"new","id":"5a000000-0000-4000-8000-0000000003a2","nr":"70100","name":"Doppelt"}]')$$, 'gibt es schon', 'Import scheitert ganz bei doppelter Nummer');
select public.t_ok((select count(*) = 0 from public.suppliers where id = '5a000000-0000-4000-8000-0000000003a2'), 'nichts übernommen');
:AS_BEAR
select public.t_err($$select public.suppliers_import('$$ || :'org_a' || $$', '[]')$$, 'dürfen', 'Bearbeiter importiert nicht');

:OP
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
drop view public.t_last_audit;
select 'Alle Tests bestanden (3a)';
