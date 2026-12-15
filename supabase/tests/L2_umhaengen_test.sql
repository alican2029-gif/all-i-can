-- Verhaltenstests Phase E, E4-5 (Massenbearbeitung: Umhängen – Verantwortlicher/Arbeitsplatz bei Anlagen, Artikelgruppe bei Artikeln). Läuft nach L1.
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
select public.member_label(:ORG_A, '00000000-0000-0000-0000-0000000000a1') as host_name \gset
select public.member_label(:ORG_A, '00000000-0000-0000-0000-0000000000a2') as admin_name \gset

-- ---------- Testdaten ----------
insert into public.workplaces (org_id, team, name) values (:ORG_A, 'Montage', 'Umhäng-Platz A') returning id as w1 \gset
insert into public.workplaces (org_id, team, name, active) values (:ORG_A, 'Montage', 'Umhäng-Platz B', true) returning id as w2 \gset
insert into public.workplaces (org_id, team, name, active) values (:ORG_A, 'Montage', 'Umhäng-Platz Inaktiv', false) returning id as w3 \gset
insert into public.assets (org_id, nr, kind, name, location, workplace_id, check_kind, owner, created_by) values (:ORG_A, 'AN-U1', 'maschine', 'Umhäng Presse', 'Halle 1', :'w1', 'Wartung', 'M. Muster', 'T') returning id as a1 \gset
insert into public.assets (org_id, nr, kind, name, location, check_kind, owner, created_by) values (:ORG_A, 'AN-U2', 'maschine', 'Umhäng Fräse', 'Halle 1', 'Wartung', 'M. Muster', 'T') returning id as a2 \gset
insert into public.assets (org_id, nr, kind, name, location, check_kind, owner, created_by) values (:ORG_A, 'AN-U3', 'maschine', 'Umhäng Drehbank', 'Halle 1', 'Wartung', :'host_name', 'T') returning id as a3 \gset
insert into public.assets (org_id, nr, kind, name, location, check_kind, owner, created_by, active, retired_at) values (:ORG_A, 'AN-U4', 'maschine', 'Umhäng Alt', 'Halle 1', 'Wartung', 'M. Muster', 'T', false, now()) returning id as a4 \gset
insert into public.assets (org_id, nr, kind, name, location, check_kind, owner, created_by) values (:ORG_A, 'PM-U1', 'pruefmittel', 'Umhäng Messschieber', 'Messraum', 'Kalibrierung', 'M. Muster', 'T') returning id as a5 \gset
insert into public.product_groups (org_id, code, name, created_by, updated_by) values (:ORG_A, 'UMA', 'Umhäng-Gruppe A', 'T', 'T') on conflict do nothing;
insert into public.product_groups (org_id, code, name, created_by, updated_by) values (:ORG_A, 'UMB', 'Umhäng-Gruppe B', 'T', 'T') on conflict do nothing;
insert into public.product_groups (org_id, code, name, active, created_by, updated_by) values (:ORG_A, 'UMX', 'Umhäng-Gruppe Inaktiv', false, 'T', 'T') on conflict do nothing;
insert into public.products (org_id, product_key, group_code, name, article_no, created_by, updated_by) values (:ORG_A, 'p-um-1', 'UMA', 'Umhäng Produkt 1', 'UM-ART-1', 'T', 'T') returning id as pr1 \gset
insert into public.products (org_id, product_key, group_code, name, article_no, created_by, updated_by) values (:ORG_A, 'p-um-2', 'UMA', 'Umhäng Produkt 2', 'UM-ART-2', 'T', 'T') returning id as pr2 \gset
select count(*) as n_aud0 from public.audit_log where org_id = :ORG_A and entity_type = 'massenbearbeitung' \gset

-- ---------- 1. Struktur ----------
select public.t_ok((select count(*) from public.bulk_move_catalog()) = 3, 'drei Felder');
select public.t_ok(not exists (select 1 from public.bulk_move_catalog() c where not exists (select 1 from public.bulk_catalog() b where b.area = c.area and b.module = c.module)), 'jedes Feld gehört zu einem Bereich mit gleichem Modul');
select public.t_ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'bulk\_move\_%'
  and (has_function_privilege('anon', p.oid, 'execute') or coalesce(p.proconfig::text, '') not like '%search_path=public, pg_temp%')), 'feste search_path, anon ohne Ausführungsrecht');
select public.t_ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('bulk_move_catalog', 'bulk_move_target', 'bulk_move_old_label', 'bulk_move_check', 'bulk_move_probe')
  and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute'))), 'Hilfen nicht direkt aufrufbar');
select public.t_ok(has_function_privilege('authenticated', 'public.bulk_move_apply(uuid, text, uuid[], text, text)', 'execute')
  and has_function_privilege('authenticated', 'public.bulk_move_preview(uuid, text, uuid[], text)', 'execute')
  and has_function_privilege('authenticated', 'public.bulk_move_options(uuid, text)', 'execute'), 'RPC für authenticated');

-- ---------- 2. Rechte ----------
select 'select public.bulk_move_preview(' || quote_literal(:'org_a') || ', ''owner'', array[' || quote_literal(:'a1') || '::uuid], ' || quote_literal(:'admin_name') || ')' as pv_owner \gset
:AS_LES
select public.t_err(:'pv_owner', 'Host und Administratoren', 'Leser: abgelehnt');
:AS_BEAR
select public.t_err(:'pv_owner', 'Host und Administratoren', 'Bearbeiten: abgelehnt');
:AS_FREI
select public.t_err(:'pv_owner', 'Host und Administratoren', 'QM-Leitung: abgelehnt');
select public.t_err('select public.bulk_move_options(' || :ORGQ || ', ''owner'')', 'Host und Administratoren', 'QM-Leitung: Optionen abgelehnt');
:AS_TAB
select public.t_err(:'pv_owner', 'Host und Administratoren|Berechtigung', 'Tablet: abgelehnt');
:AS_FREMD
select public.t_err(:'pv_owner', 'Host und Administratoren', 'fremde Firma: abgelehnt');
:AS_ANON
select public.t_err(:'pv_owner', 'permission denied', 'anon: abgelehnt');
:OP
select public.t_err(:'pv_owner', 'Host und Administratoren', 'Betreiber ohne Konto: abgelehnt');

-- ---------- 3. Eingaben und Ziele ----------
:AS_ADMIN
select public.t_err('select public.bulk_move_preview(' || :ORGQ || ', ''gibtsnicht'', array[' || quote_literal(:'a1') || '::uuid], ''x'')', 'Unbekanntes Feld', 'unbekanntes Feld');
select public.t_err('select public.bulk_move_preview(' || :ORGQ || ', ''owner'', array[' || quote_literal(:'a1') || '::uuid], '''')', 'Bitte ein Ziel', 'leeres Ziel');
select public.t_err('select public.bulk_move_preview(' || :ORGQ || ', ''owner'', array[' || quote_literal(:'a1') || '::uuid], ''Jemand Fremdes'')', 'keine aktive Person', 'Verantwortlicher muss eine aktive Person sein');
select public.t_err('select public.bulk_move_preview(' || :ORGQ || ', ''workplace'', array[' || quote_literal(:'a1') || '::uuid], ' || quote_literal(:'w3') || ')', 'nicht aktiv', 'inaktiver Arbeitsplatz als Ziel abgelehnt');
select public.t_err('select public.bulk_move_preview(' || :ORGQ || ', ''workplace'', array[' || quote_literal(:'a1') || '::uuid], ''kein-uuid'')', 'Unbekannter Arbeitsplatz', 'Arbeitsplatz-Kennung geprüft');
select public.t_err('select public.bulk_move_preview(' || :ORGQ || ', ''group'', array[' || quote_literal(:'pr1') || '::uuid], ''UMX'')', 'nicht aktiv', 'inaktive Artikelgruppe als Ziel abgelehnt');
select public.t_err('select public.bulk_move_preview(' || :ORGQ || ', ''group'', array[' || quote_literal(:'pr1') || '::uuid], ''GIBTSNICHT'')', 'nicht aktiv', 'unbekannte Artikelgruppe abgelehnt');
select public.t_err('select public.bulk_move_preview(' || :ORGQ || ', ''owner'', ''{}''::uuid[], ' || quote_literal(:'admin_name') || ')', 'Keine Datensätze', 'leere Auswahl');
select public.t_err('select public.bulk_move_preview(' || :ORGQ || ', ''owner'', (select array_agg(gen_random_uuid()) from generate_series(1, 201)), ' || quote_literal(:'admin_name') || ')', 'Höchstens 200', 'mehr als 200 abgelehnt');
select public.t_ok((select (public.bulk_move_preview(:ORG_A, 'owner', (select array_agg(gen_random_uuid()) from generate_series(1, 200)), :'admin_name')->>'blocked')::int) = 200, '200 erlaubt (unbekannte IDs blockiert)');
select public.t_ok(jsonb_array_length(public.bulk_move_options(:ORG_A, 'owner')) >= 2 and (select bool_and(o->>'label' = o->>'value') from jsonb_array_elements(public.bulk_move_options(:ORG_A, 'owner')) o), 'Optionen Verantwortlicher: aktive Personen');
select public.t_ok((select count(*) from jsonb_array_elements(public.bulk_move_options(:ORG_A, 'workplace')) o where o->>'value' = :'w3') = 0
  and (select count(*) from jsonb_array_elements(public.bulk_move_options(:ORG_A, 'workplace')) o where o->>'value' in (:'w1', :'w2')) = 2, 'Optionen Arbeitsplatz: nur aktive');
select public.t_ok((select count(*) from jsonb_array_elements(public.bulk_move_options(:ORG_A, 'group')) o where o->>'value' = 'UMX') = 0
  and (select count(*) from jsonb_array_elements(public.bulk_move_options(:ORG_A, 'group')) o where o->>'value' in ('UMA', 'UMB')) = 2, 'Optionen Artikelgruppe: nur aktive');

-- ---------- 4. Vorschau: ok, unverändert, blockiert; ändert nichts ----------
:AS_HOST
select public.bulk_move_preview(:ORG_A, 'owner', array[:'a1', :'a2', :'a3', :'a4']::uuid[], :'host_name') as pv \gset
select public.t_ok((:'pv'::jsonb->>'ok')::int = 2 and (:'pv'::jsonb->>'unchanged')::int = 1 and (:'pv'::jsonb->>'blocked')::int = 1 and (:'pv'::jsonb->>'total')::int = 4, 'Vorschau: 2 ok, 1 unverändert (hat das Ziel schon), 1 blockiert (ausgeschieden)');
select public.t_ok((select i->>'verdict' = 'blocked' and i->>'reason' like '%nicht umhängbar%' from jsonb_array_elements(:'pv'::jsonb->'items') i where i->>'id' = :'a4'), 'ausgeschiedene Anlage: blockiert mit Grund');
select public.t_ok((select i->>'old' = 'M. Muster' from jsonb_array_elements(:'pv'::jsonb->'items') i where i->>'id' = :'a1'), 'Vorschau nennt den alten Wert');
select public.t_ok(not (:'pv'::jsonb->'items'->0 ? 'rowHash') and :'pv'::jsonb->>'targetLabel' = :'host_name', 'interner Zeilenwert nicht in der Vorschau, Ziel benannt');
:OP
select public.t_ok((select count(*) from public.assets where id in (:'a1', :'a2') and owner = 'M. Muster') = 2, 'Vorschau hat nichts verändert');
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'massenbearbeitung') = :n_aud0, 'Vorschau schreibt kein Audit');

-- ---------- 5. Ausführen: Blockierte, Prüfwert, Zwischenänderung ----------
:AS_HOST
select public.t_err('select public.bulk_move_apply(' || :ORGQ || ', ''owner'', array[' || quote_literal(:'a1') || ', ' || quote_literal(:'a2') || ', ' || quote_literal(:'a4') || ']::uuid[], ' || quote_literal(:'host_name') || ', ' || quote_literal(:'pv'::jsonb->>'check') || ')', 'seit der Vorschau|Blockierte', 'falsche Auswahl zum Prüfwert abgelehnt');
select public.bulk_move_preview(:ORG_A, 'owner', array[:'a1', :'a2', :'a4']::uuid[], :'host_name') as pv2 \gset
select public.t_err('select public.bulk_move_apply(' || :ORGQ || ', ''owner'', array[' || quote_literal(:'a1') || ', ' || quote_literal(:'a2') || ', ' || quote_literal(:'a4') || ']::uuid[], ' || quote_literal(:'host_name') || ', ' || quote_literal(:'pv2'::jsonb->>'check') || ')', 'Blockierte', 'ausgeschiedene Anlage verhindert den Lauf (alles oder nichts)');
:OP
select public.t_ok((select count(*) from public.assets where id in (:'a1', :'a2') and owner = 'M. Muster') = 2, 'nach Ablehnung nichts verändert');
:AS_HOST
select public.bulk_move_preview(:ORG_A, 'owner', array[:'a1', :'a2']::uuid[], :'host_name') as pv3 \gset
:AS_ADMIN
update public.assets set location = 'Halle 2' where id = :'a1';
:AS_HOST
select public.t_err('select public.bulk_move_apply(' || :ORGQ || ', ''owner'', array[' || quote_literal(:'a1') || ', ' || quote_literal(:'a2') || ']::uuid[], ' || quote_literal(:'host_name') || ', ' || quote_literal(:'pv3'::jsonb->>'check') || ')', 'seit der Vorschau', 'Zwischenänderung am Datensatz erkannt');
select public.bulk_move_preview(:ORG_A, 'owner', array[:'a1', :'a2']::uuid[], :'host_name') as pv4 \gset
select public.t_err('select public.bulk_move_apply(' || :ORGQ || ', ''owner'', array[' || quote_literal(:'a1') || ', ' || quote_literal(:'a2') || ']::uuid[], ' || quote_literal(:'admin_name') || ', ' || quote_literal(:'pv4'::jsonb->>'check') || ')', 'seit der Vorschau', 'anderes Ziel zum Prüfwert abgelehnt');
select public.bulk_move_apply(:ORG_A, 'owner', array[:'a1', :'a2']::uuid[], :'host_name', :'pv4'::jsonb->>'check') as ap \gset
select public.t_ok((:'ap'::jsonb->>'changed')::int = 2 and (:'ap'::jsonb->>'unchanged')::int = 0, 'Ausführen: 2 geändert');
:OP
select public.t_ok((select count(*) from public.assets where id in (:'a1', :'a2') and owner = :'host_name') = 2, 'Verantwortlicher gesetzt');
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'massenbearbeitung') = :n_aud0 + 1, 'genau ein Sammel-Eintrag');
select public.t_ok((select action = 'update' and changes->>'field' = 'owner' and changes->>'action' = 'move' and (changes->>'count')::int = 2 and jsonb_array_length(changes->'items') = 2
  and changes->'items'->0->>'old' = 'M. Muster' and changes->'items'->0->>'new' = :'host_name' and text like 'Massenbearbeitung Anlagen: Verantwortlicher → %' from public.audit_log
  where org_id = :ORG_A and entity_type = 'massenbearbeitung' order by id desc limit 1), 'Sammel-Eintrag: Feld, Ziel, Liste alt → neu, Text');
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'asset' and entity_id in (:'a1', :'a2') and action = 'update' and changes ? 'owner') = 0, 'keine Einzel-Einträge zum Verantwortlichen im Lauf');
select public.t_ok(current_setting('allican.bulk_run', true) is distinct from txid_current()::text, 'Schalter gehört nicht mehr zu einer laufenden Transaktion');
-- danach wirkt das Einzel-Audit wieder
:AS_ADMIN
update public.assets set location = 'Halle 3' where id = :'a1';
:OP
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'asset' and entity_id = :'a1' and action = 'update') >= 1, 'Einzel-Audit nach dem Lauf wieder aktiv');

-- ---------- 6. Nichts zu ändern ----------
:AS_HOST
select public.bulk_move_preview(:ORG_A, 'owner', array[:'a1', :'a3']::uuid[], :'host_name') as pv5 \gset
select public.t_ok((:'pv5'::jsonb->>'ok')::int = 0 and (:'pv5'::jsonb->>'unchanged')::int = 2, 'alles unverändert');
select public.t_err('select public.bulk_move_apply(' || :ORGQ || ', ''owner'', array[' || quote_literal(:'a1') || ', ' || quote_literal(:'a3') || ']::uuid[], ' || quote_literal(:'host_name') || ', ' || quote_literal(:'pv5'::jsonb->>'check') || ')', 'Nichts zu ändern', 'nur Unveränderte: Lauf abgelehnt');

-- ---------- 7. Arbeitsplatz ----------
select public.bulk_move_preview(:ORG_A, 'workplace', array[:'a1', :'a2']::uuid[], :'w2') as pw \gset
select public.t_ok((select i->>'old' = 'Montage · Umhäng-Platz A' from jsonb_array_elements(:'pw'::jsonb->'items') i where i->>'id' = :'a1')
  and (select i->>'old' = '–' from jsonb_array_elements(:'pw'::jsonb->'items') i where i->>'id' = :'a2'), 'Arbeitsplatz: alter Name bzw. „–“ (keiner)');
select public.bulk_move_apply(:ORG_A, 'workplace', array[:'a1', :'a2']::uuid[], :'w2', :'pw'::jsonb->>'check') as pwa \gset
:OP
select public.t_ok((select count(*) from public.assets where id in (:'a1', :'a2') and workplace_id = :'w2') = 2, 'Arbeitsplatz gesetzt');
select public.t_ok((select changes->'items'->0->>'new' = 'Montage · Umhäng-Platz B' and changes->>'field' = 'workplace' from public.audit_log where org_id = :ORG_A and entity_type = 'massenbearbeitung' order by id desc limit 1), 'Sammel-Eintrag nennt den neuen Arbeitsplatz');
-- Ziel wird inaktiv zwischen Vorschau und Lauf
:AS_HOST
select public.bulk_move_preview(:ORG_A, 'workplace', array[:'a3']::uuid[], :'w1') as pw2 \gset
:OP
update public.workplaces set active = false where id = :'w1';
:AS_HOST
select public.t_err('select public.bulk_move_apply(' || :ORGQ || ', ''workplace'', array[' || quote_literal(:'a3') || ']::uuid[], ' || quote_literal(:'w1') || ', ' || quote_literal(:'pw2'::jsonb->>'check') || ')', 'nicht aktiv', 'Ziel inzwischen inaktiv: Lauf abgelehnt');
:OP
update public.workplaces set active = true where id = :'w1';

-- ---------- 8. Artikelgruppe ----------
:AS_HOST
select public.bulk_move_preview(:ORG_A, 'group', array[:'pr1', :'pr2']::uuid[], 'UMB') as pg \gset
select public.t_ok((:'pg'::jsonb->>'ok')::int = 2 and (select i->>'old' = 'UMA · Umhäng-Gruppe A' from jsonb_array_elements(:'pg'::jsonb->'items') i where i->>'id' = :'pr1'), 'Artikelgruppe: Vorschau mit altem Namen');
select public.bulk_move_apply(:ORG_A, 'group', array[:'pr1', :'pr2']::uuid[], 'UMB', :'pg'::jsonb->>'check') as pga \gset
:OP
select public.t_ok((select count(*) from public.products where id in (:'pr1', :'pr2') and group_code = 'UMB') = 2, 'Artikelgruppe gesetzt, nichts gelöscht');
select public.t_ok((select count(*) from public.master_data_log where org_id = :ORG_A and entity = 'product' and entity_key in ('p-um-1', 'p-um-2') and action = 'update') >= 2, 'Artikel bleiben im Stammdaten-Protokoll (je Datensatz)');

-- ---------- 9. Nur Anlagen (nicht Prüfmittel), Modul aus ----------
:AS_HOST
select public.t_ok((select (i->>'verdict') = 'blocked' from jsonb_array_elements(public.bulk_move_preview(:ORG_A, 'owner', array[:'a5']::uuid[], :'host_name')->'items') i), 'Prüfmittel gehört nicht zum Feld „Verantwortlicher“ (Bereich Anlagen)');
:OP
select public.feature_flag_set(:ORG_A, 'anlagen', false) \gset
:AS_HOST
select public.t_err('select public.bulk_move_preview(' || :ORGQ || ', ''owner'', array[' || quote_literal(:'a1') || '::uuid], ' || quote_literal(:'host_name') || ')', 'ausgeschaltet', 'Modul aus: Vorschau abgelehnt');
select public.t_err('select public.bulk_move_options(' || :ORGQ || ', ''workplace'')', 'ausgeschaltet', 'Modul aus: Optionen abgelehnt');
select public.t_ok((select jsonb_array_length(a->'moves') = 2 from jsonb_array_elements(public.bulk_overview(:ORG_A)->'areas') a where a->>'area' = 'anlagen'), 'Übersicht nennt die Umhängen-Felder je Bereich');
:OP
select public.feature_flag_set(:ORG_A, 'anlagen', true) \gset

-- ---------- 10. Zurücksetzen (nie löschen) und Ketten ----------
update public.workplaces set active = false where id in (:'w1', :'w2');
update public.product_groups set active = false where org_id = :ORG_A and code in ('UMA', 'UMB');
select public.t_ok((select ok from public.audit_verify(:ORG_A)) and (select ok from public.master_data_verify(:ORG_A)), 'Audit-Ketten gültig');
select 'Alle Tests bestanden (L2 Umhängen)';
