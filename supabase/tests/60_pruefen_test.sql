-- Verhaltenstests AP 1f (Prüfen & Messen). Läuft nach 10_core … 50_qualitaet in derselben Datenbank
-- (Firma muster-fertigung mit Host, Admin, QM-Leitung „F. Freigabe (QS)“, Bearbeiter, Begrenzt/Melder, Leser; Firma B ist deaktiviert).
-- Bricht beim ersten Fehler ab.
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
select extract(year from public.org_today(:ORG_A))::int as yr \gset
select public.org_today(:ORG_A) as today \gset
create or replace view public.t_last_audit as
  select l.* from public.audit_log l where l.org_id = (select id from public.organizations where slug = 'muster-fertigung') order by l.id desc limit 1;
grant select on public.t_last_audit to authenticated;
insert into public.defects (org_id, error_type, location, description) values (:ORG_B, 'Kratzer', 'Montage', 'Fremde Firma') returning id as d_b \gset

:AS_BEAR
select public.actor_name(:ORG_A) as bear \gset
:AS_FREI
select public.actor_name(:ORG_A) as frei \gset
insert into public.storage_locations (org_id, code, name, test_prefix, release_place, block_place, dept_code, created_by, updated_by)
  values (:ORG_A, 'PL', 'Prüflager', 'PRUEF-', 'F-PL', 'S-PL', 'QS', '', '');
:AS_BEGR
select public.actor_name(:ORG_A) as begr \gset

-- =====================================================================================================
-- 1. Startwerte: Prüfregeln und Normtabellen
-- =====================================================================================================
\set RULES '''[{"cat":"A","phase":"muster","scenario":"Neues Bauteil","dept":"TE","suffix":"MP","flow":"standard","keepHook":false,"dueDays":5,"note":""},{"cat":"X","phase":"serie","scenario":"Serie freigegeben","dept":null,"suffix":null,"flow":"keine","keepHook":false,"dueDays":0,"note":"Keine Prüfung"},{"cat":"H","phase":"hochregal","scenario":"Fortlaufend HRL","dept":"LO","suffix":"LP","flow":"hochregal","keepHook":true,"dueDays":2,"note":""},{"cat":"L","phase":"laufend","scenario":"Fortlaufend","dept":"QS","suffix":"LP","flow":"qs_bestellt","keepHook":true,"dueDays":3,"note":""},{"cat":"S","phase":"sonder","scenario":"Sonderprüfung nach 8D","dept":"QS","suffix":"SO","flow":"qs_bestellt","keepHook":false,"dueDays":2,"note":""}]'''
\set NORMS '''[{"seedKey":"iso2768-m-lin","code":"ISO 2768","cls":"m","title":"ISO 2768-1 · Klasse m – Längenmaße","kind":"linear","lookup":"nennmass","crit2Label":"","rows":[{"id":"r1","from":0.5,"to":3,"plus":0.1,"minus":-0.1},{"id":"r2","from":3,"to":6,"plus":0.1,"minus":-0.1}],"note":"","source":"ISO 2768-1","active":true},{"seedKey":"iso2768-m-ang","code":"ISO 2768","cls":"m","title":"ISO 2768-1 · Klasse m – Winkelmaße","kind":"winkel","lookup":"schenkel","crit2Label":"","rows":[],"note":"","source":"ISO 2768-1","active":true}]'''
:AS_LES
select public.t_err($$select public.pruef_init('$$ || :ORG_A || $$', '[]', '[]')$$, 'Bearbeiter', 'Leser legt keine Startwerte an');
:AS_BEAR
select public.t_ok(public.pruef_init(:ORG_A, :RULES, :NORMS) = '{"rules": 5, "norms": 2}', 'pruef_init: 5 Prüfregeln, 2 Normtabellen');
select public.t_ok(public.pruef_init(:ORG_A, :RULES, :NORMS) = '{"rules": 0, "norms": 0}', 'pruef_init wiederholt: ändert nichts');
select public.t_ok((select created_by = :'bear' and flow = 'standard' and due_days = 5 from public.routing_rules where org_id = :ORG_A and cat = 'A'), 'Prüfregel: Name vom Server');
select public.t_err($$insert into public.routing_rules (org_id, cat, phase, flow) values ('$$ || :ORG_A || $$', 'B', 'muster', 'standard')$$, 'permission|pruef_init', 'Prüfregel nicht direkt anlegen');
update public.routing_rules set due_days = 4, note = '  Toleranzen laut Zeichnung  ' where org_id = :ORG_A and cat = 'A';
select public.t_ok((select entity_type = 'rule' and ref = 'A' and changes ? 'due_days' from public.t_last_audit), 'Prüfregel geändert: im Audit-Trail');
select public.t_ok((select note = 'Toleranzen laut Zeichnung' from public.routing_rules where org_id = :ORG_A and cat = 'A'), 'Prüfregel: Text getrimmt');
select public.t_err($$update public.routing_rules set phase = 'serie' where org_id = '$$ || :ORG_A || $$' and cat = 'A'$$, 'fest', 'Kategorie und Phase fest');
select public.t_err($$update public.routing_rules set due_days = 99 where org_id = '$$ || :ORG_A || $$' and cat = 'A'$$, 'check', 'Frist höchstens 60 Tage');
select id as norm1 from public.norm_tables where org_id = :ORG_A and seed_key = 'iso2768-m-lin' \gset
select public.t_err($$update public.norm_tables set rows = '[{"id":"x","from":5,"to":3,"plus":0.1,"minus":-0.1}]' where id = '$$ || :'norm1' || $$'$$, 'kleiner', 'Normbereich von < bis');
select public.t_err($$update public.norm_tables set rows = '[{"id":"x","from":1,"to":3,"plus":-0.2,"minus":0.1}]' where id = '$$ || :'norm1' || $$'$$, 'mindestens', 'Tol [+] ≥ Tol [−]');
select public.t_err($$update public.norm_tables set rows = '[{"id":"x","from":1,"to":3}]' where id = '$$ || :'norm1' || $$'$$, 'als Zahl', 'Bereich ohne Toleranz abgelehnt');
select public.t_err($$update public.norm_tables set seed_key = 'anders' where id = '$$ || :'norm1' || $$'$$, 'fest', 'Startwert-Schlüssel fest');
insert into public.norm_tables (org_id, code, title, kind, lookup, rows) values (:ORG_A, 'WN 01', 'Werknorm Biegeteile', 'winkel', 'schenkel', '[{"id":"w1","from":0,"to":50,"plus":1,"minus":-1}]') returning id as norm2 \gset
update public.norm_tables set active = true where id = :'norm2';
select public.t_ok((select entity_type = 'norm' and action = 'status' and text = 'Wieder aktiviert' from public.t_last_audit), 'Normtabelle aktiviert: im Audit-Trail');
select public.t_err($$delete from public.norm_tables where id = '$$ || :'norm2' || $$'$$, 'permission|Löschen', 'Normtabelle nicht löschbar');
:AS_BEGR
update public.norm_tables set active = false where id = :'norm2';
select public.t_ok((select active from public.norm_tables where id = :'norm2'), 'Melder ändert keine Normtabelle');

-- =====================================================================================================
-- 2. Prüfaufträge
-- =====================================================================================================
:AS_BEGR
insert into public.inspection_orders (org_id, nr, cat, order_no, article_no, article, supplier, qty, lagerort, requester, stage, result, report_id)
  values (:ORG_A, 'PA-1999-999', 'A', '4500123', '200512', 'Motorhalter MH-1', 'Gusswerk Ost AG', 50, 'PL', 'Gefälscht', 'umgebucht', 'io', 'r-x') returning id as o1 \gset
select public.t_ok((select nr ~ ('^PA-' || :yr || '-\d{3,}$') and stage = 'bestellt' and requester = :'begr' and result = '' and report_id is null and created_by = :'begr'
                    from public.inspection_orders where id = :'o1'), 'Prüfauftrag durch Melder: Nummer, Anforderer und Ablauf vom Server');
insert into public.inspection_orders (org_id, cat, article, lagerort) values (:ORG_A, 'X', 'Präzisionsstahlrohr (Serie)', 'PL') returning id as ox \gset
select public.t_ok((select stage = 'keine_pruefung' from public.inspection_orders where id = :'ox'), 'Kategorie ohne Prüfung: „Keine Prüfung nötig“');
insert into public.inspection_orders (org_id, cat, article, lagerort, report_id) values (:ORG_A, 'S', 'Halteklammer K-4', 'PL', 'r-8d') returning id as os \gset
select public.t_ok((select report_id = 'r-8d' from public.inspection_orders where id = :'os'), 'Kategorie S behält den 8D-Verweis');
update public.inspection_orders set note = 'Neues Werkzeug beim Lieferanten', qty = 60 where id = :'o1';
select public.t_err($$update public.inspection_orders set stage = 'eingegangen' where id = '$$ || :'o1' || $$'$$, 'order_advance', 'Ablauf nicht direkt änderbar');
select public.t_err($$update public.inspection_orders set requester = 'Jemand' where id = '$$ || :'o1' || $$'$$, 'fest', 'Anforderer fest');
select public.order_misbook(:'o1', 'lager-a');
select public.t_ok((select entity_type = 'pruef' and action = 'system' and text = 'Fehlbuchung verhindert: gescannt „lager-a“, Soll-Platz PRUEF-MP' from public.t_last_audit), 'verhinderte Fehlbuchung im Audit-Trail');
select public.t_err($$select public.order_advance('$$ || :'o1' || $$', 'buchen', '{"place":"LAGER-A"}')$$, 'Falscher Lagerplatz – Soll-Platz PRUEF-MP', 'falscher Prüfplatz abgelehnt');
insert into public.inspection_orders (org_id, cat, article, lagerort) values (:ORG_A, 'A', 'Ohne Lagerort am Server', 'ZZ') returning id as oz \gset
select public.order_misbook(:'oz', 'irgendwo', 'PRUEF-MP');
select public.t_ok((select text = 'Fehlbuchung verhindert: gescannt „irgendwo“, Soll-Platz PRUEF-MP' from public.t_last_audit), 'Fehlbuchung: Soll-Platz der App, wenn der Lagerort am Server fehlt');
select public.t_ok((select booked_place = 'PRUEF-MP' from public.order_advance(:'oz', 'buchen', '{"place":"PRUEF-MP"}')), 'ohne Lagerort am Server: Platz aus der App');
select public.t_ok((select stage = 'eingegangen' and booked_place = 'PRUEF-MP' and due = :'today'::date + 4 from public.order_advance(:'o1', 'buchen', '{"place":" pruef_mp "}')),
  'Buchen: Soll-Platz, Frist aus Prüfregel in Firmen-Zeitzone');
select public.t_ok((select entity_type = 'pruef' and changes->'stage'->>'old' = 'bestellt' and changes->'stage'->>'new' = 'eingegangen' and changes ? 'due' from public.t_last_audit), 'Schritt im Audit-Trail');
select public.t_err($$update public.inspection_orders set note = 'Nachträglich' where id = '$$ || :'o1' || $$'$$, 'Kopfdaten sind fest', 'nach Eingang Kopfdaten fest');
select public.t_err($$select public.order_advance('$$ || :'o1' || $$', 'anfordern', '{"count":"3"}')$$, 'Bearbeiter', 'Melder fordert keinen Prüfling an');
select public.t_ok((select stage = 'an_pruefstelle' and handover_qty = '5 Stk.' from public.order_advance(:'o1', 'liefern', '{"qty":"5 Stk."}')), 'Melder übergibt an die Prüfstelle');
select public.t_err($$select public.order_advance('$$ || :'o1' || $$', 'starten')$$, 'Bearbeiter', 'Melder startet keine Prüfung');
select public.t_err($$select public.order_advance('$$ || :'o1' || $$', 'fliegen')$$, 'Unbekannter Schritt', 'unbekannter Schritt');
:AS_BEAR
select public.t_ok((select stage = 'in_pruefung' from public.order_advance(:'o1', 'starten')), 'Bearbeiter startet die Prüfung');
select public.t_err($$select public.order_advance('$$ || :'o1' || $$', 'buchen', '{"place":"PRUEF-MP"}')$$, 'Bestellt', 'Schritt nicht wiederholbar');
select public.t_err($$select public.order_advance('$$ || :'o1' || $$', 'abschliessen', '{"result":"sonder","note":"Optik"}')$$, 'Freigabe-Recht', 'Sonderfreigabe nur mit Freigabe-Recht');
select public.t_err($$select public.order_advance('$$ || :'o1' || $$', 'abschliessen', '{"result":"nio","note":""}')$$, 'Begründung', 'n.i.O. braucht Befund');
select public.t_err($$select public.order_advance('$$ || :'o1' || $$', 'abschliessen', '{"result":"nio","note":"Maß falsch"}')$$, 'Fehlermeldung', 'n.i.O. braucht Fehlermeldung');

-- ---------- Maßprotokoll zum Auftrag ----------
insert into public.protocols (org_id, nr, order_id, status, ersteller, art_bez, art_nr, datum, general_tol, hash, signed_by, signed_at)
  values (:ORG_A, '', :'o1', 'offen', 'Gefälscht', 'Motorhalter MH-1', '200512', :'today', 'ISO 2768-m', null, null, null) returning id as p1 \gset
select public.t_ok((select nr ~ ('^MP-' || :yr || '-\d{3,}$') and status = 'offen' and ersteller = :'bear' from public.protocols where id = :'p1'), 'Maßprotokoll: Nummer und Ersteller vom Server');
insert into public.protocols (org_id, status, hash, signed_by, signed_at, art_bez) values (:ORG_A, 'freigegeben', repeat('b', 64), 'Gefälscht', now(), 'Test 1f Fälschung') returning id as pf \gset
select public.t_ok((select status = 'offen' and hash is null and signed_by is null from public.protocols where id = :'pf'), 'nicht schon unterschrieben anlegen');
update public.inspection_orders set protocol_id = :'p1' where id = :'o1';
select public.t_ok((select protocol_id = :'p1' from public.inspection_orders where id = :'o1'), 'Maßprotokoll mit Auftrag verknüpft (auch in Prüfung)');
insert into public.protocol_rows (org_id, protocol_id, nr, feature, nominal, plus, minus, tol_source, ai, confirmed) values (:ORG_A, :'p1', 1, 'Gesamtlänge', 80, 0.3, -0.3, 'norm', true, false) returning id as r1 \gset
insert into public.protocol_rows (org_id, protocol_id, nr, feature, nominal) values (:ORG_A, :'p1', 2, 'Lochabstand', 60) returning id as r2 \gset
insert into public.protocol_rows (org_id, protocol_id, nr, feature, nominal, plus, minus) values (:ORG_A, :'p1', 3, 'Doppelt erfasst', 5, 0.1, -0.1) returning id as r3 \gset
select public.t_err($$select public.protocol_generate('$$ || :'p1' || $$')$$, 'KI-Vorschläge', 'Vorgabe: KI-Entwürfe erst prüfen');
update public.protocol_rows set confirmed = true where id = :'r1';
select public.t_err($$select public.protocol_generate('$$ || :'p1' || $$')$$, 'ohne SOLL oder Toleranz', 'Vorgabe: Maß ohne Toleranz');
update public.protocol_rows set plus = 0.1, minus = -0.1, tol_source = 'zeichnung' where id = :'r2';
select public.t_err($$update public.protocol_rows set plus = -0.5, minus = 0.1 where id = '$$ || :'r2' || $$'$$, 'tol_order|check', 'Tol [+] < Tol [−] abgelehnt');
update public.protocol_rows set removed = true where id = :'r3';
select public.t_ok((select entity_type = 'mass' and entity_id = :'r3' and changes ? 'removed' from public.t_last_audit), 'Maßzeile entfernt (nicht gelöscht) – im Audit-Trail');
select public.t_err($$update public.protocol_rows set ist = 5 where id = '$$ || :'r3' || $$'$$, 'Entfernte', 'entfernte Maßzeile unveränderlich');
select public.t_err($$delete from public.protocol_rows where id = '$$ || :'r3' || $$'$$, 'permission|Löschen', 'Maßzeile nicht löschbar');
select public.t_ok((select status = 'in_arbeit' from public.protocol_generate(:'p1')), 'Vorgabe freigegeben: Protokoll in Arbeit');
select public.t_err($$update public.protocols set status = 'freigegeben' where id = '$$ || :'p1' || $$'$$, 'protocol_generate', 'Status nicht direkt');
-- zwei Prüfer messen gleichzeitig verschiedene Zeilen (je Zeile gespeichert)
update public.protocol_rows set ist = 80.45, gauge = 'Messschieber MS-07', release = 'io' where id = :'r1';
:AS_FREI
update public.protocol_rows set ist = 60.05, gauge = 'Messschieber MS-08', release = 'io' where id = :'r2';
select public.t_ok((select count(*) = 2 and bool_and(ist is not null) from public.protocol_rows where protocol_id = :'p1' and not removed)
  and (select updated_by from public.protocol_rows where id = :'r1') = :'bear' and (select updated_by from public.protocol_rows where id = :'r2') = :'frei',
  'zwei Prüfer: beide IST-Werte erhalten, je Zeile mit eigenem Namen');
select public.t_err($$select public.protocol_sign('$$ || :'p1' || $$')$$, 'NON-CONFORM', 'abweichendes Maß nicht als i.O. unterschreiben');
:AS_BEAR
select public.t_err($$select public.order_advance('$$ || :'o1' || $$', 'abschliessen', '{"result":"io","note":""}')$$, 'NON-CONFORM', 'Auftrag i.O. trotz abweichendem Maß abgelehnt');
update public.protocol_rows set release = '' where id = :'r1';
select public.t_err($$select public.protocol_sign('$$ || :'p1' || $$')$$, 'Freigabe', 'Freigabe je Maß nötig');
update public.protocol_rows set release = 'sonder', remark = 'Sonderfreigabe QM' where id = :'r1';
select (public.protocol_sign(:'p1')).hash as h1 \gset
select public.t_ok((select status = 'freigegeben' and hash = :'h1' and signed_by = :'bear' and signed_at is not null and :'h1' ~ '^[0-9a-f]{64}$' from public.protocols where id = :'p1'),
  'Unterschrift: Name, Zeit und SHA-256 vom Server');
:OP
select public.t_ok((select hash = public.protocol_digest(p.id, p.signed_by, p.signed_at) from public.protocols p where p.id = :'p1'), 'Siegel nachprüfbar');
set timezone = 'Asia/Tokyo'; set datestyle = 'German, DMY';
select public.t_ok((select hash = public.protocol_digest(p.id, p.signed_by, p.signed_at) from public.protocols p where p.id = :'p1'), 'Siegel unabhängig von Zeitzone und Datumsformat');
reset timezone; reset datestyle;
:AS_BEAR
select public.t_err($$select public.protocol_digest('$$ || :'p1' || $$', 'x', now())$$, 'permission', 'Prüfsumme nicht direkt aufrufbar');
select public.t_ok(public.protocol_verify(:'p1'), 'protocol_verify: Siegel gültig');
:AS_BEGR
select public.t_err($$select public.protocol_verify('$$ || :'p1' || $$')$$, 'Berechtigung', 'Melder prüft kein Maßprotokoll');
:OP
alter table public.protocols disable trigger ab_guard;
update public.protocols set lieferant = 'manipuliert' where id = :'p1';
:AS_LES
select public.t_ok(public.protocol_verify(:'p1') = false, 'protocol_verify erkennt Manipulation');
:OP
update public.protocols set lieferant = '' where id = :'p1';
alter table public.protocols enable trigger ab_guard;
:AS_BEAR
select public.t_err($$update public.protocol_rows set remark = 'Nachträglich' where id = '$$ || :'r2' || $$'$$, 'unveränderlich', 'unterschrieben: Maßzeile gesperrt');
select public.t_err($$insert into public.protocol_rows (org_id, protocol_id, nr) values ('$$ || :ORG_A || $$', '$$ || :'p1' || $$', 9)$$, 'unveränderlich', 'unterschrieben: keine neue Maßzeile');
select public.t_err($$update public.protocols set detail = 'Nachträglich' where id = '$$ || :'p1' || $$'$$, 'unveränderlich', 'unterschrieben: Kopf gesperrt');
select public.t_err($$select public.protocol_reopen('$$ || :'p1' || $$', 'kurz')$$, 'Grund', 'Wiederöffnen braucht Grund');
select public.t_ok((select status = 'in_arbeit' and hash is null and signed_by is null and status_note = 'Wieder geöffnet: Messmittel nicht kalibriert' from public.protocol_reopen(:'p1', 'Messmittel nicht kalibriert')),
  'wieder geöffnet: Siegel entfällt');
select public.t_ok((select changes->'hash'->>'old' = :'h1' from public.t_last_audit), 'altes Siegel bleibt im Audit-Trail');
update public.protocol_rows set gauge = 'Messschieber MS-09 (kalibriert)' where id = :'r2';
select public.t_ok((select hash <> :'h1' from public.protocol_sign(:'p1')), 'erneut unterschrieben: neues Siegel');
select public.t_ok((select stage = 'abgeschlossen' and result = 'io' and final_place = 'F-PL (Prüflager)' from public.order_advance(:'o1', 'abschliessen', '{"result":"io","note":""}')),
  'Auftrag i.O. (Abweichung mit Sonderfreigabe): Zielplatz vom Server');
:AS_BEGR
select public.t_ok((select stage = 'umgebucht' from public.order_advance(:'o1', 'umbuchen')), 'Melder bucht um');
select public.t_ok((select count(*) = 0 from public.protocols), 'Melder sieht keine Maßprotokolle');

-- ---------- erster IST-Wert setzt das Protokoll in Arbeit ----------
:AS_BEAR
insert into public.protocols (org_id, art_bez) values (:ORG_A, 'Ohne Auftrag') returning id as p2 \gset
insert into public.protocol_rows (org_id, protocol_id, nr, feature, nominal, plus, minus, ist) values (:ORG_A, :'p2', 1, 'Breite', 40, 0.3, -0.3, 40.1);
select public.t_ok((select status = 'in_arbeit' from public.protocols where id = :'p2'), 'erster IST-Wert: Protokoll in Arbeit');
select public.t_err($$insert into public.protocol_rows (org_id, protocol_id, nr) values ('$$ || :ORG_B || $$', '$$ || :'p2' || $$', 2)$$, 'Firma|row-level', 'Maßzeile nur in der eigenen Firma');

-- ---------- Skip-Lot, Hochregal, n.i.O. ----------
:AS_BEGR
insert into public.inspection_orders (org_id, cat, article, lagerort) values (:ORG_A, 'L', 'O-Ring OR-20', 'PL') returning id as ol \gset
select public.order_advance(:'ol', 'buchen', '{"place":"PRUEF-LP"}');
select public.t_err($$select public.order_advance('$$ || :'ol' || $$', 'skiplot', '{"reason":"11 × i.O."}')$$, 'Bearbeiter', 'Melder entscheidet kein Skip-Lot');
:AS_BEAR
select public.t_err($$select public.order_advance('$$ || :'ol' || $$', 'skiplot', '{"reason":" "}')$$, 'Grund', 'Skip-Lot braucht Grund');
select public.t_ok((select stage = 'abgeschlossen' and result = 'io' and skip_lot and result_note = 'Skip-Lot (reduzierte Prüfung): 11 Lieferungen in Folge i.O.'
                    from public.order_advance(:'ol', 'skiplot', '{"reason":"11 Lieferungen in Folge i.O."}')), 'Skip-Lot ohne Prüfung freigegeben');
:AS_BEGR
insert into public.inspection_orders (org_id, cat, article, lagerort) values (:ORG_A, 'H', 'Hitzeschutzblech HB-80', 'PL') returning id as oh \gset
select public.order_advance(:'oh', 'buchen', '{"place":"PRUEF-LP"}');
select public.t_ok((select stage = 'in_pruefung' from public.order_advance(:'oh', 'starten')), 'Hochregal: Lager-Team (Melder) startet die Prüfung selbst');
:AS_BEAR
insert into public.inspection_orders (org_id, cat, article, lagerort) values (:ORG_A, 'A', 'Biegeteil KB-35', 'PL') returning id as on1 \gset
select public.order_advance(:'on1', 'buchen', '{"place":"PRUEF-MP"}');
select public.order_advance(:'on1', 'liefern', '{"qty":"3"}');
select public.order_advance(:'on1', 'starten');
insert into public.defects (org_id, error_type, location, description, blocked) values (:ORG_A, 'Maßabweichung', 'Wareneingang', 'Wareneingangsprüfung n.i.O.', true) returning id as dn \gset
select public.t_ok((select stage = 'abgeschlossen' and result = 'nio' and defect_id = :'dn' and final_place = 'S-PL (Sperrlager)'
                    from public.order_advance(:'on1', 'abschliessen', json_build_object('result', 'nio', 'note', 'Biegewinkel außerhalb', 'defectId', :'dn')::jsonb)),
  'n.i.O.: Sperrplatz vom Server, Fehlermeldung verknüpft');
:AS_FREI
insert into public.inspection_orders (org_id, cat, article, lagerort) values (:ORG_A, 'A', 'Gehäuse GH-300', 'PL') returning id as of1 \gset
select public.order_advance(:'of1', 'buchen', '{"place":"PRUEF-MP"}');
select public.order_advance(:'of1', 'liefern', '{"qty":"2"}');
select public.order_advance(:'of1', 'starten');
select public.t_ok((select result = 'sonder' from public.order_advance(:'of1', 'abschliessen', '{"result":"sonder","note":"Optik nach Rücksprache mit Kunde frei"}')), 'QM-Leitung erteilt Sonderfreigabe');
:AS_LES
select public.t_ok((select count(*) >= 6 from public.inspection_orders) and (select count(*) = 3 from public.protocols), 'Leser sieht Prüfaufträge und Maßprotokolle');
select public.t_err($$insert into public.inspection_orders (org_id, cat, lagerort) values ('$$ || :ORG_A || $$', 'A', 'PL')$$, 'row-level', 'Leser legt keinen Prüfauftrag an');
select public.t_err($$select public.order_advance('$$ || :'os' || $$', 'buchen', '{"place":"PRUEF-SO"}')$$, 'Berechtigung', 'Leser bucht nicht');

-- =====================================================================================================
-- 3. Fehlerbild-Katalog
-- =====================================================================================================
:AS_BEAR
insert into public.fault_catalog (org_id, product_group, name, aliases, error_type)
  values (:ORG_A, '*', '  Kratzer an der Sichtseite ', array['Kratzer Sichtseite', ' ', 'kratzer an der sichtseite', 'Kratzer Sichtseite'], 'Oberflächenfehler (Kratzer)') returning id as fc1 \gset
select public.t_ok((select name = 'Kratzer an der Sichtseite' and aliases = array['Kratzer Sichtseite'] and created_by = :'bear' from public.fault_catalog where id = :'fc1'),
  'Fehlerbild: Name getrimmt, Varianten ohne Dubletten');
select public.t_err($$insert into public.fault_catalog (org_id, product_group, name) values ('$$ || :ORG_A || $$', 'GG', 'Kratzer Sichtseite')$$, 'gibt es schon', 'Dublette gegenüber „alle Gruppen“');
select public.t_err($$insert into public.fault_catalog (org_id, product_group, name) values ('$$ || :ORG_A || $$', 'ZZ', 'Lackläufer')$$, 'gibt es nicht', 'unbekannte Produktgruppe');
select public.t_err($$insert into public.fault_catalog (org_id, product_group, name, product_key, variant_key) values ('$$ || :ORG_A || $$', 'GG', 'Lackläufer', 'p-gh300', 'v-xyz')$$, 'Variante', 'Variante muss zum Produkt passen');
insert into public.fault_catalog (org_id, product_group, name, product_key) values (:ORG_A, 'GG', 'Lackläufer', 'p-gh300') returning id as fc2 \gset
update public.fault_catalog set name = 'Lacknase am Flansch' where id = :'fc2';
select public.t_ok((select aliases = array['Lackläufer'] from public.fault_catalog where id = :'fc2'), 'Umbenennen: alter Name wird Schreibvariante');
select public.t_ok((select entity_type = 'fehlerbild' and ref = 'Lacknase am Flansch' from public.t_last_audit), 'Fehlerbild im Audit-Trail');
select public.t_err($$update public.fault_catalog set product_group = '*', product_key = null where id = '$$ || :'fc2' || $$'$$, 'fest', 'Gruppe und Produkt fest');
select public.t_err($$update public.fault_catalog set aliases = array['Kratzer Sichtseite'] where id = '$$ || :'fc2' || $$'$$, 'gibt es schon', 'Variante darf nicht doppelt vergeben werden');
update public.fault_catalog set active = false where id = :'fc2';
select public.t_ok((select action = 'status' and text = 'Deaktiviert' from public.t_last_audit), 'Fehlerbild deaktiviert statt gelöscht');
:AS_BEGR
select public.t_ok((select count(*) = 2 from public.fault_catalog), 'Melder sieht den Katalog (Erfassung)');
select public.t_err($$insert into public.fault_catalog (org_id, product_group, name) values ('$$ || :ORG_A || $$', '*', 'Delle im Blech')$$, 'row-level', 'Melder pflegt keinen Katalog');
select public.t_ok(exists (select 1 from public.audit_log where entity_type = 'fehlerbild') = false, 'Melder sieht den Katalog-Audit-Trail nicht (Bereich Fehlerbilder)');
:AS_LES
select public.t_ok(exists (select 1 from public.audit_log where entity_type = 'fehlerbild'), 'Leser sieht den Katalog-Audit-Trail');

-- =====================================================================================================
-- 4. Arbeitsplätze und eigene Prüfmittel
-- =====================================================================================================
:AS_BEAR
insert into public.workplaces (org_id, team, name) values (:ORG_A, ' Montage ', ' Biegestation   1 ') returning id as wp1 \gset
select public.t_ok((select team = 'Montage' and name = 'Biegestation 1' from public.workplaces where id = :'wp1'), 'Arbeitsplatz: Leerzeichen bereinigt');
select public.t_err($$insert into public.workplaces (org_id, team, name) values ('$$ || :ORG_A || $$', 'Stanzerei', 'biegestation 1')$$, 'workplaces_name_uq|duplicate', 'Arbeitsplatz-Bezeichnung eindeutig');
update public.workplaces set active = false where id = :'wp1';
select public.t_ok((select entity_type = 'arbeitsplatz' and text = 'Deaktiviert' from public.t_last_audit), 'Arbeitsplatz deaktiviert: im Audit-Trail');
insert into public.pk_gauges (org_id, gauge_key, name, icon, resolution_mm, art) values (:ORG_A, 'pm-0b1c', 'Bügelmessschraube 0–25', 'ruler', 0.01, 'mess') returning id as g1 \gset
select public.t_err($$update public.pk_gauges set image = '{"id":"f1","name":"bild.jpg","path":"cloud/f1"}' where id = '$$ || :'g1' || $$'$$, 'check|local_file', 'Bild nur mit Pfad local/<id>');
update public.pk_gauges set image = json_build_object('id', 'f1', 'name', 'bild.jpg', 'type', 'image/jpeg', 'size', 1200, 'sha256', repeat('a', 64), 'path', 'local/f1')::jsonb where id = :'g1';
select public.t_err($$update public.pk_gauges set gauge_key = 'pm-neu' where id = '$$ || :'g1' || $$'$$, 'fest', 'Prüfmittel-Schlüssel fest');
select public.t_err($$insert into public.pk_gauges (org_id, gauge_key, name) values ('$$ || :ORG_A || $$', 'pm-0b1d', 'bügelmessschraube 0–25')$$, 'pk_gauges_name_uq|duplicate', 'Prüfmittel-Name eindeutig');
:AS_BEGR
select public.t_ok((select count(*) = 1 from public.workplaces) and (select count(*) = 1 from public.pk_gauges), 'Werker sieht Arbeitsplätze und Prüfmittel');
select public.t_err($$insert into public.workplaces (org_id, team, name) values ('$$ || :ORG_A || $$', 'Montage', 'Montageplatz 2')$$, 'row-level', 'Melder pflegt keine Arbeitsplätze');

-- =====================================================================================================
-- 5. Prüfergebnisse an der Maschine
-- =====================================================================================================
\set CARD '''{"nr":"PK-001","rev":2,"team":"Montage","machine":"Biegestation 1","article":"200990"}'''
:AS_BEGR
select public.t_err($$insert into public.pk_records (org_id, dok_id, rev, merkmal_id, merkmal_nr, art, ok) values ('$$ || :ORG_A || $$', 'd1', 1, 'm1', 1, 'attr', true)$$, 'permission|pk_records_save', 'Prüfergebnis nicht direkt anlegen');
select public.t_ok(public.pk_records_save(:ORG_A, 'dok-pk1', :CARD, 'Auftrag 4711',
  '[{"merkmalId":"m1","merkmalNr":1,"merkmal":"Biegewinkel","art":"mess","value":90.2,"usg":89.5,"osg":90.5,"einheit":"°","ok":true},{"merkmalId":"m2","merkmalNr":2,"merkmal":"Oberfläche","art":"attr","ok":true}]') = 2,
  'Prüfung mit 2 Merkmalen gespeichert');
select public.t_ok((select bool_and(by_name = :'begr' and rev = 2 and dok_nr = 'PK-001' and machine = 'Biegestation 1' and defect_id is null) and count(*) = 2 from public.pk_records where dok_id = 'dok-pk1'),
  'Prüfer, Karte und Fassung vom Server bzw. als Stand der Prüfung');
select public.t_ok((select entity_type = 'dok' and entity_id = 'dok-pk1' and action = 'insert' and text = 'Prüfung erfasst an Biegestation 1 (Auftrag 4711): M1 Biegewinkel 90,2 ° i.O. · M2 Oberfläche i.O.' from public.t_last_audit),
  'ein Audit-Eintrag je Prüfung an der Prüfkarte');
select public.t_err($$select public.pk_records_save('$$ || :ORG_A || $$', 'dok-pk1', '$$ || :CARD || $$', '', '[{"merkmalId":"m1","merkmalNr":1,"merkmal":"Biegewinkel","art":"mess","value":91,"usg":89.5,"osg":90.5,"einheit":"°","ok":true}]')$$,
  'passt nicht', 'i.O. außerhalb der Grenzen abgelehnt');
select public.t_err($$select public.pk_records_save('$$ || :ORG_A || $$', 'dok-pk1', '$$ || :CARD || $$', '', '[{"merkmalId":"m1","merkmalNr":1,"art":"mess","value":91,"usg":89.5,"osg":90.5,"ok":false}]', '$$ || :'d_b' || $$')$$,
  'Firma', 'Fehlermeldung einer fremden Firma abgelehnt');
insert into public.defects (org_id, error_type, location, description, blocked) values (:ORG_A, 'Maßabweichung', 'Montage', 'Biegewinkel n.i.O.', true) returning id as dm \gset
select public.pk_records_save(:ORG_A, 'dok-pk1', :CARD, '',
  '[{"merkmalId":"m1","merkmalNr":1,"merkmal":"Biegewinkel","art":"mess","value":91,"usg":89.5,"osg":90.5,"einheit":"°"},{"merkmalId":"m2","merkmalNr":2,"merkmal":"Oberfläche","art":"attr","ok":true}]', :'dm');
select public.t_ok((select count(*) filter (where not ok and defect_id = :'dm') = 1 and count(*) filter (where ok and defect_id is null) = 1 from public.pk_records where dok_id = 'dok-pk1' and batch = ''),
  'n.i.O.: Fehlermeldung nur am abweichenden Merkmal, i.O./n.i.O. aus den Grenzen');
select public.t_ok((select text like '%M1 Biegewinkel 91 ° n.i.O.%→ gesperrte Fehlermeldung angelegt' from public.t_last_audit), 'n.i.O. im Audit-Trail der Prüfkarte');
:OP
select public.t_err($$update public.pk_records set value = 90 where dok_id = 'dok-pk1'$$, 'unveränderlich', 'Prüfergebnisse unveränderlich (auch für den Betreiber)');
select public.t_err($$delete from public.pk_records where dok_id = 'dok-pk1'$$, 'Löschen|gelöscht|permission', 'Prüfergebnisse nicht löschbar');
:AS_LES
select public.t_ok((select count(*) = 4 from public.pk_records), 'Leser sieht die Prüfergebnisse (Verlauf, Cpk)');
select public.t_err($$select public.pk_records_save('$$ || :ORG_A || $$', 'dok-pk1', '$$ || :CARD || $$', '', '[{"merkmalId":"m2","merkmalNr":2,"art":"attr","ok":true}]')$$, 'Nur lesen', 'Leser erfasst keine Prüfung');

-- =====================================================================================================
-- 6. Gesamt: kein gefälschter Name, Kette gültig
-- =====================================================================================================
:OP
select public.t_ok(not exists (
  select 1 from (
    select created_by, updated_by from public.fault_catalog union all select created_by, updated_by from public.routing_rules
    union all select created_by, updated_by from public.norm_tables union all select created_by, updated_by from public.inspection_orders
    union all select requester, requester from public.inspection_orders union all select created_by, updated_by from public.protocols
    union all select ersteller, coalesce(signed_by, '') from public.protocols union all select created_by, updated_by from public.protocol_rows
    union all select created_by, updated_by from public.workplaces union all select created_by, updated_by from public.pk_gauges
    union all select by_name, by_name from public.pk_records) t
  where 'Gefälscht' in (created_by, updated_by)), 'kein gefälschter Name in den Prüfdaten');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette nach allen Prüf-Änderungen gültig');

drop view public.t_last_audit;
select 'Alle Tests bestanden (1f)';
