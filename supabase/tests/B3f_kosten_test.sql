-- Verhaltenstests AP 3f (Kostenarten je Firma, Fehlerkosten, Weiterbelastung, Einsparungen). Läuft nach B3e in derselben Datenbank.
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
select id as sup, name as sup_name from public.suppliers where org_id = :ORG_A and active order by nr limit 1 \gset

-- ---------- 1. Kostenarten ----------
:AS_BEAR
select public.t_ok((select jsonb_array_length(public.cost_types_effective(:ORG_A)) = 5), 'Startwerte: 5 Kostenarten');
select public.t_err($$select public.cost_rules_save('$$ || :'org_a' || $$', public.cost_rules_default()->'types')$$, 'dürfen', 'Bearbeiter ändert keine Kostenarten');
:AS_FREI
\set TYPES '''[{"code":"ausschuss","label":"Ausschuss (Material)","basis":"stueck","rate":0,"active":true},{"code":"nacharbeit","label":"Nacharbeit","basis":"stunden","rate":60,"active":true},{"code":"sortieren","label":"Sortieraufwand","basis":"stunden","rate":45,"active":true},{"code":"stillstand","label":"Stillstand","basis":"stunden","rate":120,"active":false},{"code":"pauschale","label":"Pauschale","basis":"betrag","rate":1,"active":true},{"code":"pruefung","label":"Zusatzprüfung Labor","basis":"stunden","rate":80.5,"active":true}]'''
select public.cost_rules_save(:ORG_A, :TYPES, 'Kostenarten: Nacharbeit 60 €/h, Stillstand aus, Zusatzprüfung neu') is not null as ok \gset
select public.t_ok((select jsonb_array_length(cost_rules->'types') = 6 from public.org_settings where org_id = :ORG_A), 'Kostenarten gespeichert');
select public.t_err($$select public.cost_rules_save('$$ || :'org_a' || $$', '[{"code":"nacharbeit","label":"Nacharbeit","basis":"stunden","rate":60,"active":true}]')$$, 'nicht gelöscht', 'Kostenart löschen abgelehnt');
select public.t_err($$select public.cost_rules_save('$$ || :'org_a' || $$', jsonb_set($$ || quote_literal(:TYPES) || $$::jsonb, '{1,basis}', '"stueck"'))$$, 'fest', 'Grundlage fest');
select public.t_err($$select public.cost_rules_save('$$ || :'org_a' || $$', jsonb_set($$ || quote_literal(:TYPES) || $$::jsonb, '{1,rate}', '60.123'))$$, 'ungültig', 'Satz höchstens 2 Nachkommastellen');
select public.t_err($$select public.cost_rules_save('$$ || :'org_a' || $$', jsonb_set($$ || quote_literal(:TYPES) || $$::jsonb, '{4,rate}', '5'))$$, 'ungültig', 'Pauschale: Satz 1');
select public.t_err($$select public.cost_rules_save('$$ || :'org_a' || $$', jsonb_set($$ || quote_literal(:TYPES) || $$::jsonb, '{2,label}', '"nacharbeit"'))$$, 'doppelt', 'Bezeichnung doppelt');
:OP
select public.t_err($$update public.org_settings set cost_rules = '{"types":[]}' where org_id = '$$ || :'org_a' || $$'$$, 'check', 'Prüfung auch bei direktem Schreiben');

-- ---------- 2. Fehlerkosten ----------
:AS_BEAR
insert into public.defects (org_id, error_type, location, description, supplier, supplier_id) values (:ORG_A, 'Kratzer', 'Wareneingang', 'Test 3f Kosten', :'sup_name', :'sup') returning id as d1 \gset
insert into public.defects (org_id, error_type, location, description) values (:ORG_A, 'Kratzer', 'Montage', 'Test 3f ohne Lieferant') returning id as d2 \gset
insert into public.quality_costs (org_id, kind, ref_type, ref_id, cost_type, basis, qty, rate, cost_date, chargeable)
  values (:ORG_A, 'fehler', 'defect', :'d1', 'nacharbeit', 'stueck', 2.5, 999, current_date, true) returning id as c1, rate, amount, basis, claim, supplier_id as c_sup \gset
select public.t_ok(:'rate' = '60.00' and :'amount' = '150.00' and :'basis' = 'stunden' and :'claim' = 'offen' and :'c_sup' = :'sup', 'Stundensatz und Grundlage aus der Firma, Betrag vom Server, Lieferant aus der Meldung');
insert into public.quality_costs (org_id, kind, ref_type, ref_id, cost_type, basis, qty, rate, cost_date)
  values (:ORG_A, 'fehler', 'defect', :'d1', 'ausschuss', 'stueck', 40, 12.35, current_date) returning amount as a2 \gset
select public.t_ok(:'a2' = '494.00', 'Ausschuss: Stück × Stückwert der Buchung');
insert into public.quality_costs (org_id, kind, ref_type, ref_id, cost_type, basis, qty, rate, cost_date)
  values (:ORG_A, 'fehler', 'defect', :'d1', 'pauschale', 'betrag', 250, 7, current_date) returning amount as a3 \gset
select public.t_ok(:'a3' = '250.00', 'Pauschale: Betrag');
select public.t_err($$insert into public.quality_costs (org_id, kind, ref_type, ref_id, cost_type, basis, qty, rate, cost_date) values ('$$ || :'org_a' || $$', 'fehler', 'defect', '$$ || :'d1' || $$', 'stillstand', 'stunden', 1, 0, current_date)$$, 'deaktiviert', 'deaktivierte Kostenart abgelehnt');
select public.t_err($$insert into public.quality_costs (org_id, kind, ref_type, ref_id, cost_type, basis, qty, rate, cost_date, chargeable) values ('$$ || :'org_a' || $$', 'fehler', 'defect', '$$ || :'d2' || $$', 'nacharbeit', 'stunden', 1, 0, current_date, true)$$, 'nur mit Lieferant', 'Weiterbelasten nur mit Lieferant');
select public.t_err($$insert into public.quality_costs (org_id, kind, ref_type, ref_id, cost_type, basis, qty, rate, cost_date) values ('$$ || :'org_a' || $$', 'fehler', 'defect', gen_random_uuid(), 'nacharbeit', 'stunden', 1, 0, current_date)$$, 'nicht gefunden', 'unbekannte Meldung');
select public.t_err($$insert into public.quality_costs (org_id, kind, ref_type, ref_id, cost_type, basis, qty, rate, cost_date) values ('$$ || :'org_a' || $$', 'fehler', 'defect', '$$ || :'d1' || $$', 'nacharbeit', 'stunden', 0, 0, current_date)$$, 'check', 'Menge > 0');
select public.t_err($$update public.quality_costs set qty = 1 where id = '$$ || :'c1' || $$'$$, 'fest', 'Menge fest');
select public.t_err($$update public.quality_costs set claim = 'erstattet' where id = '$$ || :'c1' || $$'$$, 'nicht möglich', 'Forderung nur Schritt für Schritt');
update public.quality_costs set claim = 'belastet', note = 'Belastungsanzeige BA-17' where id = :'c1';
update public.quality_costs set claim = 'erstattet' where id = :'c1';
select public.t_ok((select claim = 'erstattet' from public.quality_costs where id = :'c1'), 'Forderung offen → belastet → erstattet');
select public.t_err($$update public.quality_costs set claim = 'offen' where id = (select id from public.quality_costs where ref_id = '$$ || :'d1' || $$' and cost_type = 'ausschuss')$$, 'Nicht weiterbelastbar', 'Forderung nur bei weiterbelastbar');
select public.t_err($$update public.quality_costs set removed = true where id = '$$ || :'c1' || $$'$$, 'check', 'Storno nur mit Grund');
update public.quality_costs set removed = true, removed_reason = 'Doppelt gebucht' where ref_id = :'d1' and cost_type = 'pauschale';
select public.t_err($$update public.quality_costs set removed = false where ref_id = '$$ || :'d1' || $$' and cost_type = 'pauschale'$$, 'bleibt storniert', 'Storno endgültig');
select public.t_err($$delete from public.quality_costs where id = '$$ || :'c1' || $$'$$, 'permission denied|nicht gelöscht|löschen', 'Löschen gesperrt');
:AS_BEGR
select public.t_err($$insert into public.quality_costs (org_id, kind, ref_type, ref_id, cost_type, basis, qty, rate, cost_date) values ('$$ || :'org_a' || $$', 'fehler', 'defect', '$$ || :'d1' || $$', 'nacharbeit', 'stunden', 1, 0, current_date)$$, 'row-level|policy', 'Melder bucht keine Kosten');
select public.t_ok((select count(*) = 0 from public.quality_costs), 'Melder sieht keine Kosten');
:AS_LES
select public.t_ok((select count(*) >= 3 from public.quality_costs where ref_id = :'d1'), 'Leser sieht Kosten');
update public.quality_costs set note = 'Leser war hier' where id = :'c1';
:OP
select public.t_ok((select note <> 'Leser war hier' from public.quality_costs where id = :'c1'), 'Leser ändert nichts');

-- ---------- 3. Einsparungen ----------
:AS_BEAR
insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due) values (:ORG_A, 'lieferant', :'sup', 'Lieferant', 'Test 3f Sortierprüfung abschaffen', 'M. Muster', current_date + 30) returning id as m1 \gset
insert into public.quality_costs (org_id, kind, ref_type, ref_id, cost_type, basis, qty, rate, cost_date, invest, chargeable)
  values (:ORG_A, 'einsparung', 'measure', :'m1', 'einsparung', 'stunden', 12000, 50, current_date, 3500, true) returning amount as s_amt, basis as s_basis, chargeable as s_ch \gset
select public.t_ok(:'s_amt' = '12000.00' and :'s_basis' = 'betrag' and :'s_ch' = 'f', 'Einsparung: Betrag pro Jahr, nicht weiterbelastbar');
select public.t_err($$insert into public.quality_costs (org_id, kind, ref_type, ref_id, cost_type, basis, qty, rate, cost_date) values ('$$ || :'org_a' || $$', 'einsparung', 'measure', gen_random_uuid(), 'einsparung', 'betrag', 1, 1, current_date)$$, 'Maßnahme nicht gefunden', 'unbekannte Maßnahme');
select public.t_err($$insert into public.quality_costs (org_id, kind, ref_type, ref_id, cost_type, basis, qty, rate, cost_date) values ('$$ || :'org_a' || $$', 'einsparung', 'defect', '$$ || :'d1' || $$', 'einsparung', 'betrag', 1, 1, current_date)$$, 'check|nicht gefunden', 'Einsparung nur an Maßnahmen');
select public.t_err($$insert into public.quality_costs (org_id, kind, ref_type, ref_id, cost_type, basis, qty, rate, cost_date) values ('$$ || :'org_b' || $$', 'fehler', 'defect', '$$ || :'d1' || $$', 'nacharbeit', 'stunden', 1, 1, current_date)$$, 'row-level|policy|nicht gefunden', 'andere Firma');

:OP
select public.t_ok((select count(*) >= 5 from public.audit_log where org_id = :ORG_A and entity_type = 'kosten'), 'Buchungen und Regeln im Audit-Trail');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (3f)';
