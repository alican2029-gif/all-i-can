-- Verhaltenstests Phase E, E4-1 (Massenbearbeitung: Rechte, Modul-Schalter, Vorschau/Prüfwert, alles oder nichts, Obergrenze, Sammel-Audit,
-- Einzel-Audit-Schalter nur in der eigenen Transaktion, nie löschen). Läuft nach K2.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;
\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ADMIN 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_TAB   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000d8b1","role":"authenticated","session_id":"sess-d8-1"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
\set ORGQ 'quote_literal(:''org_a'')'

-- ---------- Testdaten ----------
insert into public.suppliers (org_id, nr, name, city) values (:ORG_A, 'E4-1', 'Massen Lieferant Eins', 'Ort') returning id as s1 \gset
insert into public.suppliers (org_id, nr, name, city) values (:ORG_A, 'E4-2', 'Massen Lieferant Zwei', 'Ort') returning id as s2 \gset
insert into public.suppliers (org_id, nr, name, city) values (:ORG_A, 'E4-3', 'Massen Lieferant Drei', 'Ort') returning id as s3 \gset
insert into public.workplaces (org_id, team, name) values (:ORG_A, 'Montage', 'Massen-Platz A') returning id as w1 \gset
insert into public.workplaces (org_id, team, name) values (:ORG_A, 'Montage', 'Massen-Platz B') returning id as w2 \gset
insert into public.assets (org_id, nr, kind, name, location, workplace_id, check_kind, owner, created_by) values (:ORG_A, 'AN-E41', 'maschine', 'Massen Presse', 'Halle 1', :'w1', 'Wartung', 'M. Muster', 'T') returning id as a1 \gset
insert into public.assets (org_id, nr, kind, name, location, check_kind, owner, created_by) values (:ORG_A, 'AN-E42', 'maschine', 'Massen Fräse', 'Halle 1', 'Wartung', 'M. Muster', 'T') returning id as a2 \gset
insert into public.assets (org_id, nr, kind, name, location, check_kind, owner, created_by) values (:ORG_A, 'PM-E41', 'pruefmittel', 'Massen Messschieber', 'Messraum', 'Kalibrierung', 'M. Muster', 'T') returning id as a3 \gset
insert into public.skills (org_id, name, category, interval_months, teams, created_by) values (:ORG_A, 'Massen Qualifikation', 'qualiKategorien:maschine', 12, array['Montage'], '') returning id as k1 \gset
insert into public.picklist_items (org_id, list_key, item_key, label, created_by) values (:ORG_A, 'teams', 'teams:e4a', 'Massen-Team A', 'T') returning id as p1 \gset
insert into public.picklist_items (org_id, list_key, item_key, label, created_by) values (:ORG_A, 'teams', 'teams:e4b', 'Massen-Team B', 'T') returning id as p2 \gset
insert into public.product_groups (org_id, code, name, created_by, updated_by) values (:ORG_A, 'E4G', 'Massen-Gruppe', 'T', 'T') on conflict do nothing;
insert into public.products (org_id, product_key, group_code, name, article_no, created_by, updated_by) values (:ORG_A, 'p-e4-1', 'E4G', 'Massen Produkt', 'E4-ART-1', 'T', 'T') returning id as pr1 \gset
insert into public.product_variants (org_id, variant_key, product_key, name, article_no, created_by, updated_by) values (:ORG_A, 'v-e4-1', 'p-e4-1', 'Massen Variante', 'E4-ART-2', 'T', 'T') returning id as v1 \gset
insert into public.inspection_orders (org_id, cat, article, lagerort, supplier_id) values (:ORG_A, 'A', 'E4 Prüfauftrag', 'PL', :'s2');
select count(*) as n_aud0 from public.audit_log where org_id = :ORG_A and entity_type = 'massenbearbeitung' \gset
select count(*) as n_mdl0 from public.master_data_log where org_id = :ORG_A \gset

-- ---------- 1. Struktur ----------
select public.t_ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'bulk\_%'
  and (has_function_privilege('anon', p.oid, 'execute') or coalesce(p.proconfig::text, '') not like '%search_path=public, pg_temp%')), 'feste search_path, anon ohne Ausführungsrecht');
select public.t_ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('bulk_catalog', 'bulk_def', 'bulk_can', 'bulk_refs', 'bulk_step', 'bulk_probe', 'bulk_digest', 'bulk_check')
  and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute'))), 'Hilfen nicht direkt aufrufbar');
select public.t_ok(has_function_privilege('authenticated', 'public.bulk_apply(uuid, text, uuid[], text, text, text, boolean)', 'execute')
  and has_function_privilege('authenticated', 'public.bulk_preview(uuid, text, uuid[], text, text)', 'execute'), 'RPC für authenticated');
select public.t_ok((select count(*) from public.bulk_catalog()) = 8, 'acht Bereiche');
select public.t_ok(not exists (select 1 from public.bulk_catalog() c where not exists (select 1 from public.feature_catalog() f where f.key = c.module)), 'jedes Modul steht im Katalog der Funktionsschalter');
select public.t_ok(not exists (select 1 from public.bulk_catalog() c where not exists (select 1 from public.bulk_def(c.area))), 'jeder Bereich hat eine Definition');

-- ---------- 2. Rechte ----------
:AS_LES
select public.t_err('select public.bulk_preview(' || :ORGQ || ', ''lieferanten'', array[' || quote_literal(:'s1') || '::uuid], ''deactivate'')', 'Host und Administratoren', 'Leser: abgelehnt');
:AS_BEAR
select public.t_err('select public.bulk_preview(' || :ORGQ || ', ''lieferanten'', array[' || quote_literal(:'s1') || '::uuid], ''deactivate'')', 'Host und Administratoren', 'Bearbeiten: abgelehnt');
:AS_FREI
select public.t_err('select public.bulk_preview(' || :ORGQ || ', ''lieferanten'', array[' || quote_literal(:'s1') || '::uuid], ''deactivate'')', 'Host und Administratoren', 'QM-Leitung: abgelehnt');
select public.t_err('select public.bulk_overview(' || :ORGQ || ')', 'Host und Administratoren', 'QM-Leitung: Übersicht abgelehnt');
:AS_TAB
select public.t_err('select public.bulk_preview(' || :ORGQ || ', ''lieferanten'', array[' || quote_literal(:'s1') || '::uuid], ''deactivate'')', 'Host und Administratoren|Berechtigung', 'Tablet: abgelehnt');
:AS_FREMD
select public.t_err('select public.bulk_preview(' || :ORGQ || ', ''lieferanten'', array[' || quote_literal(:'s1') || '::uuid], ''deactivate'')', 'Host und Administratoren', 'fremde Firma: abgelehnt');
:AS_ANON
select public.t_err('select public.bulk_preview(' || :ORGQ || ', ''lieferanten'', array[' || quote_literal(:'s1') || '::uuid], ''deactivate'')', 'permission denied', 'anon: abgelehnt');
select public.t_err('select public.bulk_apply(' || :ORGQ || ', ''lieferanten'', array[' || quote_literal(:'s1') || '::uuid], ''deactivate'', '''', ''x'')', 'permission denied', 'anon: Ausführen abgelehnt');
:OP
select public.t_err('select public.bulk_preview(' || :ORGQ || ', ''lieferanten'', array[' || quote_literal(:'s1') || '::uuid], ''deactivate'')', 'Host und Administratoren', 'Betreiber ohne Konto: abgelehnt');

-- ---------- 3. Eingaben ----------
:AS_ADMIN
select public.t_err('select public.bulk_preview(' || :ORGQ || ', ''gibtsnicht'', array[' || quote_literal(:'s1') || '::uuid], ''deactivate'')', 'Unbekannter Bereich', 'unbekannter Bereich');
select public.t_err('select public.bulk_preview(' || :ORGQ || ', ''lieferanten'', array[' || quote_literal(:'s1') || '::uuid], ''loeschen'')', 'Unbekannte Aktion', 'es gibt kein Löschen');
select public.t_err('select public.bulk_preview(' || :ORGQ || ', ''lieferanten'', ''{}''::uuid[], ''deactivate'')', 'Keine Datensätze', 'leere Auswahl');
select public.t_err('select public.bulk_preview(' || :ORGQ || ', ''lieferanten'', (select array_agg(gen_random_uuid()) from generate_series(1, 201)), ''deactivate'')', 'Höchstens 200', 'mehr als 200 abgelehnt');
select public.t_ok((select (public.bulk_preview(:ORG_A, 'lieferanten', (select array_agg(gen_random_uuid()) from generate_series(1, 200)), 'deactivate')->>'blocked')::int) = 200, '200 erlaubt (unbekannte IDs blockiert)');
select public.t_err('select public.bulk_preview(' || :ORGQ || ', ''anlagen'', array[' || quote_literal(:'a1') || '::uuid], ''deactivate'')', 'Grund', 'Anlagen: Grund Pflicht');
select public.t_err('select public.bulk_preview(' || :ORGQ || ', ''anlagen'', array[' || quote_literal(:'a1') || '::uuid], ''activate'', ''Grund lang genug hier'')', 'bleiben ausgeschieden', 'Anlagen: kein Reaktivieren');
select public.t_err('select public.bulk_preview(' || :ORGQ || ', ''lieferanten'', array[' || quote_literal(:'s1') || '::uuid], ''deactivate'', repeat(''x'', 301))', 'Grund zu lang', 'Grund zu lang');

-- ---------- 4. Vorschau ändert nichts, Urteile, Verweise ----------
:AS_HOST
select public.bulk_preview(:ORG_A, 'lieferanten', array[:'s1', :'s2', :'s3']::uuid[], 'deactivate') as pv \gset
select public.t_ok((:'pv'::jsonb->>'total')::int = 3 and (:'pv'::jsonb->>'ok')::int = 2 and (:'pv'::jsonb->>'warn')::int = 1 and (:'pv'::jsonb->>'blocked')::int = 0, 'Vorschau: 2 ok, 1 Warnung (offener Prüfauftrag)');
select public.t_ok((select i->'refs' ? 'offene Prüfaufträge' from jsonb_array_elements(:'pv'::jsonb->'items') i where i->>'id' = :'s2'), 'Warnung nennt den offenen Prüfauftrag');
select public.t_ok(not (:'pv'::jsonb->'items'->0 ? 'rowHash'), 'interner Zeilenwert nicht in der Vorschau');
:OP
select public.t_ok((select count(*) from public.suppliers where id in (:'s1', :'s2', :'s3') and active) = 3, 'Vorschau hat nichts verändert');
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'massenbearbeitung') = :n_aud0, 'Vorschau schreibt kein Audit');
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'lieferant' and entity_id::text in (:'s1', :'s2', :'s3') and action = 'status') = 0, 'Probelauf hinterlässt keinen Einzel-Eintrag');

-- ---------- 5. Ausführen: Prüfwert, Warnung, alles oder nichts ----------
:AS_HOST
select public.t_err('select public.bulk_apply(' || :ORGQ || ', ''lieferanten'', array[' || quote_literal(:'s1') || ', ' || quote_literal(:'s2') || ', ' || quote_literal(:'s3') || ']::uuid[], ''deactivate'', '''', ' || quote_literal(:'pv'::jsonb->>'check') || ', false)', 'Warnungen', 'Warnung ohne Bestätigung abgelehnt');
select public.t_err('select public.bulk_apply(' || :ORGQ || ', ''lieferanten'', array[' || quote_literal(:'s1') || ', ' || quote_literal(:'s2') || ', ' || quote_literal(:'s3') || ']::uuid[], ''deactivate'', '''', ''falsch'', true)', 'seit der Vorschau', 'falscher Prüfwert abgelehnt');
:OP
select public.t_ok((select count(*) from public.suppliers where id in (:'s1', :'s2', :'s3') and active) = 3, 'nach Ablehnungen nichts verändert');
-- Zwischenänderung am Datensatz zwischen Vorschau und Ausführen
update public.suppliers set city = 'Anderswo' where id = :'s1';
:AS_HOST
select public.t_err('select public.bulk_apply(' || :ORGQ || ', ''lieferanten'', array[' || quote_literal(:'s1') || ', ' || quote_literal(:'s2') || ', ' || quote_literal(:'s3') || ']::uuid[], ''deactivate'', '''', ' || quote_literal(:'pv'::jsonb->>'check') || ', true)', 'seit der Vorschau', 'Zwischenänderung am Datensatz erkannt');
select public.bulk_preview(:ORG_A, 'lieferanten', array[:'s1', :'s2', :'s3']::uuid[], 'deactivate') as pv2 \gset
:OP
-- Zwischenänderung an den Verweisen (weiterer offener Prüfauftrag bei Lieferant 3)
insert into public.inspection_orders (org_id, cat, article, lagerort, supplier_id) values (:ORG_A, 'A', 'E4 Prüfauftrag 2', 'PL', :'s3');
:AS_HOST
select public.t_err('select public.bulk_apply(' || :ORGQ || ', ''lieferanten'', array[' || quote_literal(:'s1') || ', ' || quote_literal(:'s2') || ', ' || quote_literal(:'s3') || ']::uuid[], ''deactivate'', '''', ' || quote_literal(:'pv2'::jsonb->>'check') || ', true)', 'seit der Vorschau', 'Zwischenänderung an den Verweisen erkannt');
select public.bulk_preview(:ORG_A, 'lieferanten', array[:'s1', :'s2', :'s3']::uuid[], 'deactivate') as pv3 \gset
select public.t_ok((:'pv3'::jsonb->>'warn')::int = 2, 'neue Vorschau: zwei Warnungen');
select public.bulk_apply(:ORG_A, 'lieferanten', array[:'s1', :'s2', :'s3']::uuid[], 'deactivate', '', :'pv3'::jsonb->>'check', true) as ap \gset
select public.t_ok((:'ap'::jsonb->>'changed')::int = 3 and (:'ap'::jsonb->>'unchanged')::int = 0, 'Ausführen: 3 geändert');
:OP
select public.t_ok((select count(*) from public.suppliers where id in (:'s1', :'s2', :'s3') and not active) = 3, 'Lieferanten inaktiv');
select public.t_ok((select count(*) from public.suppliers where id in (:'s1', :'s2', :'s3')) = 3, 'nichts gelöscht');
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'massenbearbeitung') = :n_aud0 + 1, 'genau ein Sammel-Eintrag');
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'lieferant' and entity_id::text in (:'s1', :'s2', :'s3') and action = 'status') = 0, 'keine Einzel-Einträge der Lieferanten');
select public.t_ok((select jsonb_array_length(changes->'items') = 3 and changes->>'area' = 'lieferanten' and (changes->>'count')::int = 3
  and (changes->'items'->0->>'old') = 'aktiv' and (changes->'items'->0->>'new') = 'inaktiv' from public.audit_log where org_id = :ORG_A and entity_type = 'massenbearbeitung' order by id desc limit 1), 'Sammel-Eintrag: Bereich, Anzahl, Liste alt → neu');
select public.t_ok((select text like 'Massenbearbeitung Lieferanten: 3 deaktiviert%' from public.audit_log where org_id = :ORG_A and entity_type = 'massenbearbeitung' order by id desc limit 1), 'Sammel-Eintrag: Text');
select public.t_ok(current_setting('allican.bulk_run', true) is distinct from txid_current()::text, 'Schalter gehört nicht mehr zu einer laufenden Transaktion');

-- danach wirkt das Einzel-Audit wieder
update public.suppliers set city = 'Wieder normal' where id = :'s1';
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'lieferant' and entity_id::text = :'s1' and action = 'update') >= 1, 'Einzel-Audit nach dem Lauf wieder aktiv');
-- ein hängengebliebener Schalter einer anderen Transaktion unterdrückt nichts
select set_config('allican.bulk_run', '12345', false);
update public.suppliers set city = 'Noch einmal' where id = :'s1';
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'lieferant' and entity_id::text = :'s1' and action = 'update') >= 2, 'fremder Schalterwert unterdrückt kein Audit');
select set_config('allican.bulk_run', '', false);

-- ---------- 6. Wieder aktivieren, unverändert, Nummer-Konflikt blockiert ----------
:AS_HOST
select public.bulk_preview(:ORG_A, 'lieferanten', array[:'s1', :'s2']::uuid[], 'activate') as pv4 \gset
select public.t_ok((:'pv4'::jsonb->>'ok')::int + (:'pv4'::jsonb->>'warn')::int = 2, 'Reaktivieren möglich');
select public.bulk_apply(:ORG_A, 'lieferanten', array[:'s1', :'s2']::uuid[], 'activate', '', :'pv4'::jsonb->>'check', true) as ap2 \gset
select public.bulk_preview(:ORG_A, 'lieferanten', array[:'s1', :'s3']::uuid[], 'activate') as pv5 \gset
select public.t_ok((:'pv5'::jsonb->>'unchanged')::int = 1 and (:'pv5'::jsonb->>'total')::int = 2, 'bereits aktive Datensätze: unverändert');
:OP
-- Blockade durch bestehende Sperre: Lieferant 3 bekommt denselben Namen wie ein aktiver
update public.suppliers set name = 'Massen Lieferant Eins' where id = :'s3';
:AS_HOST
select public.bulk_preview(:ORG_A, 'lieferanten', array[:'s3']::uuid[], 'activate') as pv6 \gset
select public.t_ok((:'pv6'::jsonb->>'blocked')::int = 1 and (:'pv6'::jsonb->'items'->0->>'reason') like '%gehört schon zu%', 'Namensdublette: blockiert mit Grund der bestehenden Sperre');
select public.t_err('select public.bulk_apply(' || :ORGQ || ', ''lieferanten'', array[' || quote_literal(:'s3') || ']::uuid[], ''activate'', '''', ' || quote_literal(:'pv6'::jsonb->>'check') || ', true)', 'Blockierte', 'Blockierte Datensätze verhindern den Lauf');
-- gemischte Auswahl: ein blockierter Datensatz verhindert ALLES (s1 ist aktiv und trägt den Namen, s2 wäre frei)
:OP
update public.suppliers set active = false where id = :'s2';
:AS_HOST
select public.bulk_preview(:ORG_A, 'lieferanten', array[:'s2', :'s3']::uuid[], 'activate') as pv7 \gset
select public.t_ok((:'pv7'::jsonb->>'blocked')::int = 1 and (:'pv7'::jsonb->>'ok')::int = 1, 'gemischte Auswahl: ein Datensatz blockiert, einer ok');
select public.t_err('select public.bulk_apply(' || :ORGQ || ', ''lieferanten'', array[' || quote_literal(:'s2') || ', ' || quote_literal(:'s3') || ']::uuid[], ''activate'', '''', ' || quote_literal(:'pv7'::jsonb->>'check') || ', true)', 'Blockierte', 'alles oder nichts');
:OP
select public.t_ok((select not active from public.suppliers where id = :'s2'), 'nichts teilweise ausgeführt');
update public.suppliers set name = 'Massen Lieferant Drei' where id = :'s3';

-- ---------- 7. Andere Bereiche ----------
:AS_ADMIN
-- Arbeitsplätze: Verweis auf aktive Anlage
select public.bulk_preview(:ORG_A, 'arbeitsplaetze', array[:'w1', :'w2']::uuid[], 'deactivate') as pw \gset
select public.t_ok((:'pw'::jsonb->>'warn')::int = 1 and (:'pw'::jsonb->>'ok')::int = 1, 'Arbeitsplätze: Warnung bei aktiver Anlage');
-- Anlagen und Prüfmittel: ausscheiden mit Grund
select public.bulk_preview(:ORG_A, 'anlagen', array[:'a1', :'a2']::uuid[], 'deactivate', 'Außer Betrieb genommen (Test E4)') as pa \gset
select public.t_ok((:'pa'::jsonb->>'total')::int = 2 and (:'pa'::jsonb->>'blocked')::int = 0, 'Anlagen: Vorschau');
select public.t_ok((select (i->>'verdict') = 'blocked' from jsonb_array_elements(public.bulk_preview(:ORG_A, 'anlagen', array[:'a3']::uuid[], 'deactivate', 'Außer Betrieb genommen (Test E4)')->'items') i), 'Prüfmittel gehört nicht zum Bereich Anlagen');
select public.bulk_apply(:ORG_A, 'anlagen', array[:'a1', :'a2']::uuid[], 'deactivate', 'Außer Betrieb genommen (Test E4)', :'pa'::jsonb->>'check', true) as paa \gset
select public.bulk_preview(:ORG_A, 'pruefmittel', array[:'a3']::uuid[], 'deactivate', 'Ausgemustert nach Test E4') as pp \gset
select public.bulk_apply(:ORG_A, 'pruefmittel', array[:'a3']::uuid[], 'deactivate', 'Ausgemustert nach Test E4', :'pp'::jsonb->>'check', false) as ppa \gset
:OP
select public.t_ok((select count(*) from public.assets where id in (:'a1', :'a2', :'a3') and not active and retired_at is not null) = 3, 'Anlagen und Prüfmittel ausgeschieden, nie gelöscht');
select public.t_ok((select count(*) from public.asset_events where asset_id in (:'a1', :'a2', :'a3') and kind = 'ausgeschieden' and text like '%Test E4%') = 3, 'Verlauf je Anlage: Ereignis „ausgeschieden“ mit Grund');
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'asset' and entity_id::text in (:'a1', :'a2', :'a3') and action = 'status') = 0, 'Anlagen: keine Einzel-Einträge im Haupt-Trail');
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'massenbearbeitung') = :n_aud0 + 4, 'Sammel-Einträge: Lieferanten, Reaktivieren, Anlagen, Prüfmittel');
-- Qualifikationen, Auswahllisten, Artikel, Varianten
:AS_ADMIN
select public.bulk_preview(:ORG_A, 'qualifikationen', array[:'k1']::uuid[], 'deactivate') as pk \gset
select public.bulk_apply(:ORG_A, 'qualifikationen', array[:'k1']::uuid[], 'deactivate', '', :'pk'::jsonb->>'check', false) as pka \gset
select public.bulk_preview(:ORG_A, 'auswahllisten', array[:'p1']::uuid[], 'deactivate') as pl \gset
select public.bulk_apply(:ORG_A, 'auswahllisten', array[:'p1']::uuid[], 'deactivate', '', :'pl'::jsonb->>'check', false) as pla \gset
select public.bulk_preview(:ORG_A, 'varianten', array[:'v1']::uuid[], 'deactivate') as pv8 \gset
select public.bulk_apply(:ORG_A, 'varianten', array[:'v1']::uuid[], 'deactivate', '', :'pv8'::jsonb->>'check', false) as pv8a \gset
select public.bulk_preview(:ORG_A, 'artikel', array[:'pr1']::uuid[], 'deactivate') as pr \gset
select public.t_ok((:'pr'::jsonb->>'ok')::int = 1, 'Artikel: Variante schon inaktiv, keine Warnung');
select public.bulk_apply(:ORG_A, 'artikel', array[:'pr1']::uuid[], 'deactivate', '', :'pr'::jsonb->>'check', false) as pra \gset
:OP
select public.t_ok((select not active from public.skills where id = :'k1') and (select not active from public.picklist_items where id = :'p1')
  and (select not active from public.product_variants where id = :'v1') and (select not active from public.products where id = :'pr1'), 'Qualifikation, Listeneintrag, Variante, Artikel inaktiv');
select public.t_ok((select count(*) from public.master_data_log where org_id = :ORG_A) >= :n_mdl0 + 3, 'Artikel, Variante und Listeneintrag bleiben im Stammdaten-Protokoll (je Datensatz)');
-- Mindestens ein Eintrag bleibt aktiv (bestehende Sperre der Liste blockiert)
:AS_ADMIN
select public.bulk_preview(:ORG_A, 'auswahllisten', array[:'p2']::uuid[], 'deactivate') as pl2 \gset
select public.t_ok((select count(*) from public.picklist_items where org_id = :ORG_A and list_key = 'teams' and active) >= 1, 'Liste hat weiterhin aktive Einträge');
-- Alle aktiven Einträge einer Liste: die Vorschau urteilt je Datensatz einzeln (ok), der Lauf scheitert am letzten – alles oder nichts, nichts bleibt geändert
select (select array_agg(id) from public.picklist_items where org_id = :ORG_A and list_key = 'teams' and active) as teams_ids \gset
select (select count(*) from public.picklist_items where org_id = :ORG_A and list_key = 'teams' and active) as teams_n \gset
select public.bulk_preview(:ORG_A, 'auswahllisten', :'teams_ids'::uuid[], 'deactivate') as pt \gset
select public.t_ok((:'pt'::jsonb->>'total')::int = :teams_n, 'Vorschau über die ganze Liste erstellt');
select public.t_err('select public.bulk_apply(' || :ORGQ || ', ''auswahllisten'', ' || quote_literal(:'teams_ids') || '::uuid[], ''deactivate'', '''', ' || quote_literal(:'pt'::jsonb->>'check') || ', true)', 'Mindestens ein Eintrag', 'Ganze Liste deaktivieren: Lauf scheitert, alles oder nichts');
:OP
select public.t_ok((select count(*) from public.picklist_items where org_id = :ORG_A and list_key = 'teams' and active) = :teams_n, 'nach dem Scheitern ist kein Eintrag der Liste geändert');

-- ---------- 8. Modul aus ----------
:OP
select public.feature_flag_set(:ORG_A, 'zeugnis', false) \gset
select public.feature_flag_set(:ORG_A, 'lieferanten', false) \gset
:AS_HOST
select public.t_err('select public.bulk_preview(' || :ORGQ || ', ''lieferanten'', array[' || quote_literal(:'s1') || '::uuid], ''activate'')', 'ausgeschaltet', 'Modul aus: Vorschau abgelehnt');
select public.t_err('select public.bulk_list(' || :ORGQ || ', ''lieferanten'')', 'ausgeschaltet', 'Modul aus: Liste abgelehnt');
select public.t_ok((select (a->>'on')::boolean = false from jsonb_array_elements(public.bulk_overview(:ORG_A)->'areas') a where a->>'area' = 'lieferanten'), 'Modul aus: Übersicht zeigt „aus“');
select public.t_ok((select (a->>'on')::boolean = true from jsonb_array_elements(public.bulk_overview(:ORG_A)->'areas') a where a->>'area' = 'artikel'), 'andere Module bleiben an');
:OP
select public.feature_flag_set(:ORG_A, 'lieferanten', true) \gset
select public.feature_flag_set(:ORG_A, 'zeugnis', true) \gset

-- ---------- 9. Liste ----------
:AS_HOST
select public.bulk_list(:ORG_A, 'lieferanten', 'massen', 'alle', 300) as bl \gset
select public.t_ok((:'bl'::jsonb->>'total')::int >= 3 and jsonb_array_length(:'bl'::jsonb->'rows') = (:'bl'::jsonb->>'total')::int, 'Liste: Suche und Gesamtzahl');
select public.t_ok((select count(*) from jsonb_array_elements(public.bulk_list(:ORG_A, 'lieferanten', 'massen', 'inaktiv', 300)->'rows') r where (r->>'active')::boolean) = 0, 'Liste: Filter „inaktiv“');
select public.t_err('select public.bulk_list(' || :ORGQ || ', ''lieferanten'', '''', ''kaputt'')', 'Unbekannter Zustand', 'Liste: Zustand geprüft');

-- ---------- 10. Zurücksetzen (nie löschen) und Ketten ----------
:OP
update public.suppliers set active = false where id in (:'s1', :'s2', :'s3');
update public.workplaces set active = false where id in (:'w1', :'w2');
update public.picklist_items set active = false where id = :'p2';
select public.t_ok((select ok from public.audit_verify(:ORG_A)) and (select ok from public.master_data_verify(:ORG_A)), 'Audit-Ketten gültig');
select 'Alle Tests bestanden (L1 Massenbearbeitung)';
