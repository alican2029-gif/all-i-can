-- Verhaltenstests Paket 3.2: Zeugnisprüfung Stufe 1 (material_specs, cert_checks, cert_check_rows, Siegel, Korrekturpfad, Zeugnispflicht im Prüfauftrag,
-- Server-Rechnung statt Client-Werten, Vier-Augen/Selbstfreigabe, Mandantentrennung; Migration 20261219140000). Läuft nach X1.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ADMIN 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEGR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'
\set AS_B     'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'

:OP
\o /dev/null
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
select id as org_b from public.organizations where slug = 'beispiel-werk' \gset
\set ORG_A '''':org_a''''
\set ORG_B '''':org_b''''
\set SHA1 '''1111111111111111111111111111111111111111111111111111111111111111'''
\set SHA2 '''2222222222222222222222222222222222222222222222222222222222222222'''
\set SHA3 '''3333333333333333333333333333333333333333333333333333333333333333'''
\set ITEMS '''[{"id":"i1","name":"Zugfestigkeit","unit":"MPa","kind":"range","min":"520","max":"540"},{"id":"i2","name":"Kohlenstoff","unit":"%","kind":"max","max":"0.10"},{"id":"i3","name":"Wärmebehandlung","unit":"","kind":"text","expect":"vergütet"}]'''

-- ---------- 0. Rechte und Aufbau ----------
select public.t_ok((select count(*) = 3 from pg_class where relname in ('material_specs', 'cert_checks', 'cert_check_rows') and relrowsecurity), 'RLS an allen drei Tabellen');
select public.t_ok(not has_table_privilege('anon', 'public.material_specs', 'select') and not has_table_privilege('anon', 'public.cert_checks', 'select') and not has_table_privilege('anon', 'public.cert_check_rows', 'select'), 'anon ohne Zugriff auf die Tabellen');
select public.t_ok(not has_table_privilege('authenticated', 'public.cert_checks', 'delete') and not has_table_privilege('authenticated', 'public.cert_check_rows', 'delete') and not has_table_privilege('authenticated', 'public.material_specs', 'delete'), 'kein DELETE für App-Rollen');
select public.t_ok(not has_column_privilege('authenticated', 'public.cert_checks', 'status', 'update') and not has_column_privilege('authenticated', 'public.cert_checks', 'verdict', 'update')
  and not has_column_privilege('authenticated', 'public.cert_checks', 'hash', 'update') and not has_column_privilege('authenticated', 'public.cert_checks', 'status', 'insert')
  and not has_column_privilege('authenticated', 'public.cert_checks', 'source', 'insert') and not has_column_privilege('authenticated', 'public.cert_checks', 'defect_id', 'update')
  and not has_column_privilege('authenticated', 'public.cert_check_rows', 'verdict', 'insert') and not has_column_privilege('authenticated', 'public.cert_check_rows', 'verdict', 'update')
  and not has_column_privilege('authenticated', 'public.cert_check_rows', 'lo_norm', 'update') and not has_column_privilege('authenticated', 'public.cert_check_rows', 'source', 'insert')
  and not has_column_privilege('authenticated', 'public.material_specs', 'status', 'update') and not has_column_privilege('authenticated', 'public.material_specs', 'hash', 'insert')
  and has_column_privilege('authenticated', 'public.cert_check_rows', 'raw_text', 'update'), 'Spaltenrechte: Status, Urteil, Siegel, Herkunft und Berechnetes nur über Server');
select public.t_ok(not has_function_privilege('anon', 'public.cert_check_release(uuid, boolean, text)', 'execute') and not has_function_privilege('anon', 'public.cert_spec_release(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.cert_row_eval(text, text, numeric, numeric, text, text, text, boolean)', 'execute') and not has_function_privilege('anon', 'public.cert_parse_value(text)', 'execute')
  and has_function_privilege('authenticated', 'public.cert_check_submit(uuid)', 'execute') and has_function_privilege('authenticated', 'public.cert_check_verify(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.cert_checks_guard()', 'execute') and not has_function_privilege('authenticated', 'public.cert_check_rows_guard()', 'execute')
  and not has_function_privilege('authenticated', 'public.material_specs_guard()', 'execute') and not has_function_privilege('authenticated', 'public.cert_check_body(uuid, text, text, timestamptz, text, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.cert_order_gate(public.inspection_orders, jsonb)', 'execute') and not has_function_privilege('authenticated', 'public.cert_second_person(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.inspection_orders_cert_guard()', 'execute'), 'Funktionsrechte: anon nie, Wächter/Siegel/Gate nie aufrufbar');
select public.t_ok((select count(*) = 26 from pg_proc p where p.pronamespace = 'public'::regnamespace
  and p.proname in ('cert_parse_number', 'cert_parse_value', 'cert_unit_key', 'cert_unit_table', 'cert_unit_exp', 'cert_row_eval', 'cert_items_error', 'cert_second_person', 'cert_number', 'material_specs_guard',
                    'cert_checks_guard', 'cert_check_rows_guard', 'cert_spec_body', 'cert_spec_release', 'cert_spec_revise', 'cert_spec_withdraw', 'cert_check_body', 'cert_check_calc', 'cert_file_ok',
                    'cert_check_submit', 'cert_check_return', 'cert_check_release', 'cert_check_void', 'cert_check_verify', 'cert_order_gate', 'inspection_orders_cert_guard')
  and exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')), 'search_path gesetzt (alle 26 Funktionen)');
select public.t_ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'cert\_%' and p.proconfig is null), 'keine cert_-Funktion ohne search_path');
select public.t_ok((select count(*) = 3 from pg_trigger where tgname in ('material_specs_no_delete', 'cert_checks_no_delete', 'cert_check_rows_no_delete')), 'no_delete-Trigger an allen drei Tabellen');
select public.t_err($$set role anon; select * from public.cert_checks$$, 'permission denied', 'anon liest keine Zeugnisse');
select public.t_ok((select def and not never_off and requires = array['pruef', 'lieferanten'] from public.feature_catalog() where key = 'zeugnis'), 'Schalter „zeugnis“ im Katalog (an, braucht pruef + lieferanten)');
select public.t_ok(public.audit_areas('zeugnis') = array['pruef', 'lieferanten'] and public.audit_areas('zeugnis_vorgabe') = array['pruef', 'lieferanten'] and public.audit_areas('zeugnis_zeile') = array['pruef', 'lieferanten'], 'Audit-Bereiche der Zeugnis-Einträge');

-- ---------- 1. Rechenvektoren (gleiche wie in certLogic.test.ts) ----------
select public.t_ok(public.cert_parse_number('12,5') = 12.5 and public.cert_parse_number('12.5') = 12.5 and public.cert_parse_number('0,104') = 0.104 and public.cert_parse_number('1.234,5') = 1234.5
  and public.cert_parse_number('1,234.5') = 1234.5 and public.cert_parse_number('1.234.567') = 1234567 and public.cert_parse_number('1,234,567') = 1234567 and public.cert_parse_number('1.234') = 1.234
  and public.cert_parse_number('1 234,5') = 1234.5 and public.cert_parse_number('1,2E-3') = 0.0012 and public.cert_parse_number('2e3') = 2000 and public.cert_parse_number('-0,5') = -0.5
  and public.cert_parse_number(chr(8722) || '0,5') = -0.5 and public.cert_parse_number('+7') = 7, 'cert_parse_number: gültige Schreibweisen');
select public.t_ok(public.cert_parse_number('1.23.4') is null and public.cert_parse_number('1,2,3,4') is null and public.cert_parse_number('12a') is null and public.cert_parse_number('') is null
  and public.cert_parse_number('1.234,56,7') is null and public.cert_parse_number('1,23.456.7') is null and public.cert_parse_number('12 3') is null and public.cert_parse_number('abc') is null
  and public.cert_parse_number(null) is null, 'cert_parse_number: ungültige Schreibweisen');
select public.t_ok((select ok and cmp = '=' and lo = 540 and hi is null from public.cert_parse_value('540'))
  and (select ok and cmp = '<' and lo = 0.05 from public.cert_parse_value('< 0,05')) and (select ok and cmp = '<' and lo = 0.05 from public.cert_parse_value('<0,05'))
  and (select ok and cmp = '<=' and lo = 12 from public.cert_parse_value(chr(8804) || ' 12')) and (select ok and cmp = '>=' and lo = 520 from public.cert_parse_value('>= 520'))
  and (select ok and cmp = '=' and lo = 520 and hi = 540 from public.cert_parse_value('520' || chr(8211) || '540')) and (select ok and lo = 520 and hi = 540 from public.cert_parse_value('520 bis 540'))
  and (select ok and lo = 520 and hi = 540 from public.cert_parse_value('520 - 540')) and (select ok and lo = 0.2 and hi = 0.3 from public.cert_parse_value('0,2 ' || chr(8211) || ' 0,3')), 'cert_parse_value: Vergleichszeichen und Spannen');
select public.t_ok(not (select ok from public.cert_parse_value('')) and not (select ok from public.cert_parse_value('n.n.')) and not (select ok from public.cert_parse_value('ca. 5')) and not (select ok from public.cert_parse_value('520-540'))
  and not (select ok from public.cert_parse_value('540 bis 520')) and not (select ok from public.cert_parse_value('< 5' || chr(8211) || '10')) and not (select ok from public.cert_parse_value('1 2 3'))
  and not (select ok from public.cert_parse_value('5 ' || chr(8211) || ' ' || chr(8211) || ' 7')), 'cert_parse_value: nicht lesbar bleibt unklar');
select public.t_ok(public.cert_unit_exp('N/mm²', 'MPa') = 0 and public.cert_unit_exp('n/mm2', 'MPa') = 0 and public.cert_unit_exp('GPa', 'MPa') = 3 and public.cert_unit_exp('MPa', 'GPa') = -3
  and public.cert_unit_exp('kPa', 'MPa') = -3 and public.cert_unit_exp('µm', 'mm') = -3 and public.cert_unit_exp(chr(956) || 'm', 'mm') = -3 and public.cert_unit_exp('ppm', '%') = -4
  and public.cert_unit_exp('kg', 'g') = 3 and public.cert_unit_exp('MPa', 'mm') is null and public.cert_unit_exp('HB', 'HV') is null and public.cert_unit_exp('HB', 'hb') = 0
  and public.cert_unit_exp('', 'MPa') is null and public.cert_unit_exp('', '') = 0 and public.cert_unit_exp('Stk', 'Stk') = 0 and public.cert_unit_exp('Stk', 'pcs') is null, 'cert_unit_exp: nur echte Umrechnung');
select public.t_ok((select verdict from public.cert_row_eval('max', '%', null, 0.10, '0,104', '%', '', null)) = 'nio'
  and (select verdict from public.cert_row_eval('max', '%', null, 0.10, '0,10', '%', '', null)) = 'io'
  and (select verdict from public.cert_row_eval('max', '%', null, 0.10, '0,1000001', '%', '', null)) = 'nio'
  and (select verdict from public.cert_row_eval('max', '%', null, 0.10, '0,0999', '%', '', null)) = 'io', 'Runden nie vor dem Vergleich: 0,104 gegen Max 0,10 ist n.i.O.');
select public.t_ok((select verdict from public.cert_row_eval('range', 'MPa', 520, 540, '520', 'MPa', '', null)) = 'io' and (select verdict from public.cert_row_eval('range', 'MPa', 520, 540, '540', 'N/mm²', '', null)) = 'io'
  and (select verdict from public.cert_row_eval('range', 'MPa', 520, 540, '540,0001', 'MPa', '', null)) = 'nio' and (select verdict from public.cert_row_eval('range', 'MPa', 520, 540, '519,99', 'MPa', '', null)) = 'nio'
  and (select verdict = 'io' and shift = 3 and lo_norm = 530 from public.cert_row_eval('range', 'MPa', 520, 540, '0,53', 'GPa', '', null)) and (select verdict from public.cert_row_eval('range', 'MPa', 520, 540, '0,5', 'GPa', '', null)) = 'nio'
  and (select verdict from public.cert_row_eval('range', 'MPa', 520, 540, '530', 'HB', '', null)) = 'unklar' and (select verdict from public.cert_row_eval('range', 'MPa', 520, 540, '530', '', '', null)) = 'unklar'
  and (select verdict from public.cert_row_eval('range', 'MPa', 520, 540, 'n.n.', 'MPa', '', null)) = 'unklar' and (select verdict from public.cert_row_eval('range', 'MPa', 520, 540, '', 'MPa', '', null)) = 'unklar', 'Bereich, Grenzen inklusive, Einheiten exakt');
select public.t_ok((select verdict from public.cert_row_eval('range', 'MPa', 520, 540, '525' || chr(8211) || '535', 'MPa', '', null)) = 'io' and (select verdict from public.cert_row_eval('range', 'MPa', 520, 540, '515' || chr(8211) || '535', 'MPa', '', null)) = 'nio'
  and (select verdict from public.cert_row_eval('range', 'MPa', 520, 540, '525' || chr(8211) || '545', 'MPa', '', null)) = 'nio' and (select verdict from public.cert_row_eval('range', 'MPa', 520, 540, '0,52 bis 0,53', 'GPa', '', null)) = 'io'
  and (select verdict from public.cert_row_eval('max', 'MPa', null, 600, '100 bis 590', 'MPa', '', null)) = 'io' and (select verdict from public.cert_row_eval('max', 'MPa', null, 600, '100 bis 610', 'MPa', '', null)) = 'nio', 'Spanne = Messspanne');
select public.t_ok((select verdict from public.cert_row_eval('max', '%', null, 0.05, '< 0,05', '%', '', null)) = 'io' and (select verdict from public.cert_row_eval('max', '%', null, 0.05, '< 0,03', '%', '', null)) = 'io'
  and (select verdict from public.cert_row_eval('max', '%', null, 0.05, '< 0,10', '%', '', null)) = 'unklar' and (select verdict from public.cert_row_eval('max', '%', null, 0.05, '<= 0,05', '%', '', null)) = 'io'
  and (select verdict from public.cert_row_eval('max', '%', null, 0.05, '> 0,05', '%', '', null)) = 'nio' and (select verdict from public.cert_row_eval('max', '%', null, 0.05, '>= 0,05', '%', '', null)) = 'unklar'
  and (select verdict from public.cert_row_eval('max', '%', null, 0.05, '>= 0,06', '%', '', null)) = 'nio' and (select verdict from public.cert_row_eval('max', '%', null, 0.05, '> 0,01', '%', '', null)) = 'unklar'
  and (select verdict from public.cert_row_eval('min', 'MPa', 500, null, '> 500', 'MPa', '', null)) = 'io' and (select verdict from public.cert_row_eval('min', 'MPa', 500, null, '>= 500', 'MPa', '', null)) = 'io'
  and (select verdict from public.cert_row_eval('min', 'MPa', 500, null, '>= 499', 'MPa', '', null)) = 'unklar' and (select verdict from public.cert_row_eval('min', 'MPa', 500, null, '< 500', 'MPa', '', null)) = 'nio'
  and (select verdict from public.cert_row_eval('min', 'MPa', 500, null, '<= 499', 'MPa', '', null)) = 'nio' and (select verdict from public.cert_row_eval('min', 'MPa', 500, null, '<= 500', 'MPa', '', null)) = 'unklar'
  and (select verdict from public.cert_row_eval('range', 'mm', 10, 20, '< 25', 'mm', '', null)) = 'unklar' and (select verdict from public.cert_row_eval('range', 'mm', 10, 20, '< 5', 'mm', '', null)) = 'nio', '„<“/„>“-Werte beweisen nur, was sie beweisen');
select public.t_ok((select verdict from public.cert_row_eval('text', '', null, null, '', '', 'vergütet', null)) = 'unklar' and (select verdict from public.cert_row_eval('text', '', null, null, '', '', '', true)) = 'unklar'
  and (select verdict from public.cert_row_eval('text', '', null, null, '', '', 'vergütet', true)) = 'io' and (select verdict from public.cert_row_eval('text', '', null, null, '', '', 'normalisiert', false)) = 'nio', 'Text-Merkmale nie still i.O.');
select public.t_ok(public.cert_items_error(:ITEMS::jsonb) is null and public.cert_items_error('[]') is not null and public.cert_items_error('[{"id":"a","name":"x","unit":"","kind":"min"}]') like '%Mindestwert fehlt%'
  and public.cert_items_error('[{"id":"a","name":"x","unit":"","kind":"range","min":"3","max":"2"}]') like '%größer%' and public.cert_items_error('[{"id":"a","name":"x","unit":"","kind":"max","min":"1","max":"2"}]') like '%nur ein Höchstwert%'
  and public.cert_items_error('[{"id":"a","name":"x","unit":"","kind":"max","max":"1"},{"id":"a","name":"y","unit":"","kind":"max","max":"1"}]') like '%eindeutige%' and public.cert_items_error('[{"id":"a","name":"x","unit":"","kind":"max","max":"abc"}]') like '%keine Zahl%', 'Vorgabe prüfen');

-- ---------- Fixtures ----------
:OP
insert into public.suppliers (org_id, nr, name, created_by) values (:ORG_A, 'Y1-S1', 'Muster Stahl Y1', 'T') returning id as s1 \gset
insert into public.suppliers (org_id, nr, name, created_by) values (:ORG_A, 'Y1-S2', 'Zweiter Lieferant Y1', 'T') returning id as s2 \gset
insert into public.suppliers (org_id, nr, name, created_by) values (:ORG_B, 'Y1-SB', 'Fremd Stahl Y1', 'T') returning id as sb \gset
insert into public.product_groups (org_id, code, name, created_by, updated_by) values (:ORG_A, 'Y1G', 'Y1-Gruppe', 'T', 'T') on conflict do nothing;
insert into public.products (org_id, product_key, group_code, name, article_no, cert_required, created_by, updated_by) values (:ORG_A, 'p-y1-pflicht', 'Y1G', 'Y1 Pflichtartikel', 'Y1-ART-1', true, 'T', 'T');
insert into public.products (org_id, product_key, group_code, name, article_no, cert_required, created_by, updated_by) values (:ORG_A, 'p-y1-frei', 'Y1G', 'Y1 Freier Artikel', 'Y1-ART-2', false, 'T', 'T');
do $$ begin perform public.qual_begin();
  insert into public.file_objects (org_id, file_key, sha256, size, mime, created_by)
    select o.id, k.key, k.sha, 100, 'application/pdf', 'T' from public.organizations o cross join (values ('cert:y1-a', repeat('1', 64)), ('cert:y1-b', repeat('2', 64)), ('cert:y1-c', repeat('3', 64))) k (key, sha) where o.slug = 'muster-fertigung';
  insert into public.file_objects (org_id, file_key, sha256, size, mime, created_by) select o.id, 'cert:y1-b2', repeat('4', 64), 100, 'application/pdf', 'T' from public.organizations o where o.slug = 'beispiel-werk';
end $$;
create table if not exists public.t_y1 (k text primary key, v text);
delete from public.t_y1;
grant select on public.t_y1 to authenticated;

-- ---------- 2. Vorgabe: Entwurf, Freigabe, Unveränderlichkeit, Revision ----------
:AS_LES
select public.t_err($$insert into public.material_specs (org_id, title, items) values ('$$ || :ORG_A || $$', 'Leser', '[]')$$, 'row-level|policy|permission', 'Leser legt keine Vorgabe an');
:AS_BEAR
select public.t_err($$insert into public.material_specs (org_id, title, items) values ('$$ || :ORG_A || $$', 'Ungültig', '[{"id":"a","name":"x","unit":"","kind":"min"}]')$$, 'Mindestwert fehlt', 'ungültige Vorgabe wird abgelehnt');
select public.t_err($$insert into public.material_specs (org_id, title, items, status) values ('$$ || :ORG_A || $$', 'Direkt freigegeben', '[]', 'freigegeben')$$, 'permission denied', 'Status nicht direkt setzbar');
insert into public.material_specs (org_id, title, material, supplier_id, items) values (:ORG_A, 'Y1 Baustahl', 'S355', :'s1', :ITEMS::jsonb) returning id as sp1 \gset
select public.t_ok((select status = 'entwurf' and rev = 1 and hash is null and created_by <> '' and spec_key is not null from public.material_specs where id = :'sp1'), 'Entwurf: Revision 1, ohne Siegel, Person vom Server');
select public.t_err($$select public.cert_spec_release('$$ || :'sp1' || $$')$$, 'Freigabe-Recht', 'Bearbeiter gibt keine Vorgabe frei');
update public.material_specs set title = 'Y1 Baustahl S355' where id = :'sp1';
:AS_FREI
select public.t_ok((select status = 'freigegeben' and approved_by <> '' and self_approved = false and hash ~ '^[0-9a-f]{64}$' from public.cert_spec_release(:'sp1')), 'Freigabe durch andere Person: Siegel gesetzt, keine Selbstfreigabe');
select public.t_ok((select hash = public.sha256_hex(release_body) and release_body::jsonb -> 'items' = items and (release_body::jsonb ->> 'rev')::int = 1 from public.material_specs where id = :'sp1'), 'Siegel: SHA-256 über den eingefrorenen Inhalt');
select public.t_err($$update public.material_specs set title = 'Geändert' where id = '$$ || :'sp1' || $$'$$, 'unveränderlich', 'freigegebene Vorgabe ist unveränderlich');
select public.t_err($$update public.material_specs set items = '[]' where id = '$$ || :'sp1' || $$'$$, 'unveränderlich', 'Kennwerte einer freigegebenen Vorgabe nicht änderbar');
select public.t_err($$select public.cert_spec_release('$$ || :'sp1' || $$')$$, 'Nur ein Entwurf', 'nicht doppelt freigeben');
:OP
select public.t_err($$update public.material_specs set hash = repeat('a', 64) where id = '$$ || :'sp1' || $$'$$, 'unveränderlich', 'Siegel auch für den Betreiber nicht nachträglich änderbar');
:AS_BEAR
select public.t_ok((select rev = 2 and status = 'entwurf' and spec_key = (select spec_key from public.material_specs where id = :'sp1') from public.cert_spec_revise(:'sp1')), 'Revision 2 als Entwurf mit gleichem Schlüssel');
select public.t_err($$select public.cert_spec_revise('$$ || :'sp1' || $$')$$, 'schon einen Entwurf', 'nur ein Entwurf je Vorgabe');
:OP
select id as sp1r2 from public.material_specs where spec_key = (select spec_key from public.material_specs where id = :'sp1') and rev = 2 \gset
update public.material_specs set items = '[{"id":"i1","name":"Zugfestigkeit","unit":"MPa","kind":"range","min":"500","max":"560"}]' where id = :'sp1r2';
:AS_FREI
select public.cert_spec_release(:'sp1r2');
select public.t_ok((select status = 'ersetzt' and hash is not null from public.material_specs where id = :'sp1') and (select status = 'freigegeben' from public.material_specs where id = :'sp1r2'), 'Revision 2 freigegeben: Revision 1 „ersetzt“, Siegel bleibt');
select public.t_err($$select public.cert_spec_revise('$$ || :'sp1' || $$')$$, 'neuesten Fassung', 'Revision nur von der neuesten Fassung');

-- ---------- 3. Zeugnis: Entwurf, Server rechnet, Sperren ----------
:OP
insert into public.material_specs (org_id, title, supplier_id, items) values (:ORG_A, 'Y1 Fremdlieferant', :'s2', :ITEMS::jsonb) returning id as spx \gset
insert into public.material_specs (org_id, title, items) values (:ORG_A, 'Y1 Entwurfsvorgabe', :ITEMS::jsonb) returning id as spd \gset
insert into public.material_specs (org_id, title, article_ref, items) values (:ORG_A, 'Y1 Artikelvorgabe', '{"productId":"p-y1-frei"}', :ITEMS::jsonb) returning id as spa \gset
:AS_FREI
select public.cert_spec_release(:'spx');
select public.cert_spec_release(:'spa');
-- Vorgabe für die Prüfungen: Revision 1 mit drei Kennwerten (Zugfestigkeit, Kohlenstoff, Text) als eigene, gültige Vorgabe
:AS_BEAR
insert into public.material_specs (org_id, title, items) values (:ORG_A, 'Y1 Werkstoff', :ITEMS::jsonb) returning id as sp3 \gset
:AS_FREI
select public.cert_spec_release(:'sp3');
insert into public.t_y1 values ('sp3', :'sp3');
:AS_BEGR
select public.t_err($$insert into public.cert_checks (org_id, supplier_id, batch, cert_no, cert_date, spec_id) values ('$$ || :ORG_A || $$', '$$ || :'s1' || $$', 'C-1', 'Z-1', current_date, '$$ || :'spd' || $$')$$, 'freigegebene Vorgabe', 'Entwurfsvorgabe nicht wählbar');
select public.t_err($$insert into public.cert_checks (org_id, supplier_id, batch, cert_no, cert_date, spec_id) values ('$$ || :ORG_A || $$', '$$ || :'s1' || $$', 'C-1', 'Z-1', current_date, '$$ || :'spx' || $$')$$, 'anderen Lieferanten', 'Vorgabe eines anderen Lieferanten abgelehnt');
select public.t_err($$insert into public.cert_checks (org_id, supplier_id, batch, cert_no, cert_date, spec_id) values ('$$ || :ORG_A || $$', '$$ || :'s1' || $$', 'C-1', 'Z-1', current_date, '$$ || :'spa' || $$')$$, 'anderen Artikel', 'Artikelvorgabe passt nur zum Artikel');
select public.t_err($$insert into public.cert_checks (org_id, supplier_id, batch, cert_no, cert_date, spec_id) values ('$$ || :ORG_A || $$', '$$ || :'sb' || $$', 'C-1', 'Z-1', current_date, '$$ || :'sp3' || $$')$$, 'nicht zu dieser Firma', 'Lieferant einer anderen Firma abgelehnt');
select public.t_err($$insert into public.cert_checks (org_id, supplier_id, batch, cert_no, cert_date, spec_id) values ('$$ || :ORG_A || $$', '$$ || :'s1' || $$', 'C-1', 'Z-1', current_date + 30, '$$ || :'sp3' || $$')$$, 'Zukunft', 'Zeugnisdatum nicht in der Zukunft');
select public.t_err($$insert into public.cert_checks (org_id, supplier_id, batch, cert_no, cert_date, spec_id, status) values ('$$ || :ORG_A || $$', '$$ || :'s1' || $$', 'C-1', 'Z-1', current_date, '$$ || :'sp3' || $$', 'freigegeben')$$, 'permission denied', 'Status beim Anlegen nicht setzbar');
select public.t_err($$insert into public.cert_checks (org_id, supplier_id, batch, cert_no, cert_date, spec_id, source) values ('$$ || :ORG_A || $$', '$$ || :'s1' || $$', 'C-1', 'Z-1', current_date, '$$ || :'sp3' || $$', 'ki')$$, 'permission denied', 'Herkunft „ki“ ist in diesem Paket nicht setzbar');
insert into public.cert_checks (org_id, supplier_id, batch, cert_no, cert_kind, cert_date, spec_id, file_key, file_sha256, file_name)
  values (:ORG_A, :'s1', 'C-100', 'Z-100', 'Werkszeugnis', current_date, :'sp3', 'cert:y1-a', :SHA1, 'zeugnis-1.pdf') returning id as c1 \gset
insert into public.t_y1 values ('c1', :'c1');
select public.t_ok((select nr ~ ('^ZP-' || extract(year from current_date)::int || '-\d{3}$') and status = 'entwurf' and verdict = '' and supplier_name = 'Muster Stahl Y1' and created_by <> '' and hash is null and source = 'manuell' from public.cert_checks where id = :'c1'),
  'Zeugnis-Entwurf: Nummer, Lieferantenname und Person vom Server');
select public.t_err($$insert into public.cert_checks (org_id, supplier_id, batch, cert_no, cert_date, spec_id) values ('$$ || :ORG_A || $$', '$$ || :'s1' || $$', ' c-100 ', 'z-100', current_date, '$$ || :'sp3' || $$')$$, 'duplicate key|cert_checks_dup_uq', 'dasselbe Zeugnis (Nummer + Charge) nicht doppelt');
-- Zeilen: nur die Eingabe zählt, Urteil rechnet der Server
select public.t_err($$insert into public.cert_check_rows (org_id, check_id, spec_item_id, raw_text, verdict) values ('$$ || :ORG_A || $$', '$$ || :'c1' || $$', 'i1', '530', 'io')$$, 'permission denied', 'Zeilenurteil nicht vom Client setzbar');
select public.t_err($$insert into public.cert_check_rows (org_id, check_id, spec_item_id, raw_text, lo_norm) values ('$$ || :ORG_A || $$', '$$ || :'c1' || $$', 'i1', '999', 530)$$, 'permission denied', 'umgerechneter Wert nicht vom Client setzbar');
select public.t_err($$insert into public.cert_check_rows (org_id, check_id, spec_item_id, raw_text, unit_cert) values ('$$ || :ORG_A || $$', '$$ || :'c1' || $$', 'i99', '530', 'MPa')$$, 'gehört nicht zur Vorgabe', 'unbekannter Kennwert abgelehnt');
insert into public.cert_check_rows (org_id, check_id, spec_item_id, raw_text, unit_cert) values (:ORG_A, :'c1', 'i1', '0,53', 'GPa') returning id as r1 \gset
insert into public.cert_check_rows (org_id, check_id, spec_item_id, raw_text, unit_cert) values (:ORG_A, :'c1', 'i2', '< 0,10', '%') returning id as r2 \gset
select public.t_ok((select verdict = 'io' and shift = 3 and lo_norm = 530 and cmp = '=' and name = 'Zugfestigkeit' and unit_spec = 'MPa' and spec_min = 520 and spec_max = 540 and nr = 1 from public.cert_check_rows where id = :'r1'), 'Server rechnet: GPa → MPa exakt, Sollwerte aus der eingefrorenen Vorgabe');
select public.t_ok((select verdict = 'io' and cmp = '<' from public.cert_check_rows where id = :'r2'), '„< 0,10“ gegen Max 0,10: Wert liegt höchstens bei 0,10 → i.O.');

-- text-Merkmal und Sperren bis zum Einreichen
insert into public.cert_check_rows (org_id, check_id, spec_item_id, text_value) values (:ORG_A, :'c1', 'i3', 'vergütet') returning id as r3 \gset
select public.t_ok((select verdict = 'unklar' and nr = 3 and kind = 'text' from public.cert_check_rows where id = :'r3'), 'Text-Merkmal ohne Prüferentscheidung: unklar, nie still i.O.');
select public.t_err($$insert into public.cert_check_rows (org_id, check_id, spec_item_id, raw_text) values ('$$ || :ORG_A || $$', '$$ || :'c1' || $$', 'i1', '531')$$, 'duplicate key|cert_check_rows_item_uq', 'ein Kennwert nur einmal je Zeugnis');
select public.t_err($$update public.cert_checks set status = 'geprueft' where id = '$$ || :'c1' || $$'$$, 'permission denied', 'Status nicht direkt setzbar');
select public.t_err($$update public.cert_checks set verdict = 'io' where id = '$$ || :'c1' || $$'$$, 'permission denied', 'Urteil nicht direkt setzbar');
select public.t_err($$update public.cert_checks set hash = repeat('a', 64) where id = '$$ || :'c1' || $$'$$, 'permission denied', 'Siegel nicht direkt setzbar');
select public.t_err($$update public.cert_checks set spec_id = '$$ || :'spa' || $$' where id = '$$ || :'c1' || $$'$$, 'nicht mehr wechseln|anderen Artikel', 'Vorgabe nach Erfassung nicht wechselbar');
:AS_BEAR
select public.t_err($$select public.cert_check_submit('$$ || :'c1' || $$')$$, 'Noch unklar', 'Einreichen mit unklarer Zeile abgelehnt');
update public.cert_check_rows set text_ok = true where id = :'r3';
select public.t_ok((select verdict = 'io' from public.cert_check_rows where id = :'r3'), 'Text-Merkmal: Prüfer bestätigt → i.O.');
-- Server-Rechnung: der Betreiber/Client kann Urteil und Umrechnung nicht fälschen (Guard rechnet bei jedem Schreiben neu)
:OP
update public.cert_check_rows set verdict = 'nio', lo_norm = 1 where id = :'r1';
select public.t_ok((select verdict = 'io' and lo_norm = 530 from public.cert_check_rows where id = :'r1'), 'Manipuliertes Zeilenurteil wird beim Schreiben vom Server neu berechnet');
-- Manipulation am Guard vorbei (Wartung): Einreichen und Freigabe erkennen die Abweichung
alter table public.cert_check_rows disable trigger ab_guard;
update public.cert_check_rows set verdict = 'nio' where id = :'r1';
alter table public.cert_check_rows enable trigger ab_guard;
:AS_BEAR
select public.t_err($$select public.cert_check_submit('$$ || :'c1' || $$')$$, 'Server-Rechnung', 'Einreichen erkennt manipuliertes Zeilenurteil');
:OP
alter table public.cert_check_rows disable trigger ab_guard;
update public.cert_check_rows set verdict = 'io' where id = :'r1';
alter table public.cert_check_rows enable trigger ab_guard;
:AS_BEAR
select public.t_ok((select status = 'geprueft' and verdict = 'io' and checked_by <> '' and checked_at is not null from public.cert_check_submit(:'c1')), 'Einreichen: Server rechnet Gesamturteil i.O.');
:AS_BEGR
select public.t_err($$update public.cert_check_rows set raw_text = '600' where id = '$$ || :'r1' || $$'$$, 'nicht im Entwurf', 'geprüftes Zeugnis: Werte gesperrt');
select public.t_err($$update public.cert_checks set batch = 'X' where id = '$$ || :'c1' || $$'$$, 'nicht mehr im Entwurf|permission', 'geprüftes Zeugnis: Kopf gesperrt');
:AS_BEAR
select public.t_err($$select public.cert_check_return('$$ || :'c1' || $$', '')$$, 'Grund', 'Zurückgeben braucht Grund');
select public.t_ok((select status = 'entwurf' and verdict = '' and checked_by = '' from public.cert_check_return(:'c1', 'Wert gegenprüfen')), 'Zurück in den Entwurf');
select public.cert_check_submit(:'c1');
select public.t_err($$select public.cert_check_release('$$ || :'c1' || $$')$$, 'Freigabe-Recht', 'Bearbeiter gibt kein Zeugnis frei');
:AS_FREI
select public.t_ok((select status = 'freigegeben' and verdict = 'io' and special = false and self_released = false and released_by <> '' and hash ~ '^[0-9a-f]{64}$' and defect_id is null from public.cert_check_release(:'c1')), 'Freigabe i.O.: Siegel, keine Selbstfreigabe, keine Fehlermeldung');
select public.t_ok((select hash = public.sha256_hex(release_body) from public.cert_checks where id = :'c1')
  and (select (r ->> 'shift')::int = 3 and (r ->> 'loNorm')::numeric = 530 and r ->> 'unitCert' = 'GPa' and r ->> 'raw' = '0,53' from public.cert_checks c, jsonb_array_elements(c.release_body::jsonb -> 'rows') r where c.id = :'c1' and r ->> 'item' = 'i1'),
  'Siegel zeigt Originalwert, Einheit und Umrechnung');
select public.t_ok((select count(*) > 0 and bool_and(ok) from public.cert_check_verify(:ORG_A)), 'Siegel-Prüfung: alle Zeugnisse stimmen');
select public.t_err($$update public.cert_checks set note = 'Nachträglich' where id = '$$ || :'c1' || $$'$$, 'unveränderlich', 'freigegebenes Zeugnis unveränderlich');
select public.t_err($$update public.cert_check_rows set raw_text = '600' where id = '$$ || :'r1' || $$'$$, 'nicht im Entwurf', 'freigegebenes Zeugnis: Zeilen gesperrt');
select public.t_err($$select public.cert_check_release('$$ || :'c1' || $$')$$, 'geprüftes Zeugnis', 'nicht doppelt freigeben');
:OP
select public.t_err($$update public.cert_checks set hash = repeat('a', 64) where id = '$$ || :'c1' || $$'$$, 'unveränderlich', 'Siegel auch für den Betreiber nicht änderbar');
select public.t_err($$update public.cert_checks set verdict = 'nio' where id = '$$ || :'c1' || $$'$$, 'nur über die Funktionen', 'Urteil nur über Funktionen, auch für den Betreiber');
select public.t_ok(not has_function_privilege('authenticated', 'public.cert_check_calc(uuid)', 'execute'), 'Server-Rechnung nicht direkt aufrufbar');

-- ---------- 4. n.i.O., Ersatzzeugnis, Sonderfreigabe, Ungültig ----------
:AS_BEGR
insert into public.cert_checks (org_id, supplier_id, batch, cert_no, cert_date, spec_id, file_key, file_sha256, file_name, article_text)
  values (:ORG_A, :'s1', 'C-200', 'Z-200', current_date, :'sp3', 'cert:y1-b', :SHA2, 'zeugnis-2.pdf', 'Y1 Stangenmaterial') returning id as c2 \gset
insert into public.cert_check_rows (org_id, check_id, spec_item_id, raw_text, unit_cert) values (:ORG_A, :'c2', 'i1', '510', 'MPa'), (:ORG_A, :'c2', 'i2', '0,05', '%');
insert into public.cert_check_rows (org_id, check_id, spec_item_id, text_value, text_ok) values (:ORG_A, :'c2', 'i3', 'normalisiert', false);
select public.t_ok((select count(*) = 3 and count(*) filter (where verdict = 'nio') = 2 from public.cert_check_rows where check_id = :'c2'), 'Zeugnis 2: zwei Abweichungen (Zugfestigkeit, Text)');
:AS_BEAR
select public.t_ok((select verdict = 'nio' and status = 'geprueft' from public.cert_check_submit(:'c2')), 'Einreichen: n.i.O. geprüft');
:AS_FREI
select public.t_err($$select public.cert_check_release('$$ || :'c2' || $$', true, 'kurz')$$, '15 Zeichen', 'Sonderfreigabe braucht Begründung ab 15 Zeichen');
select count(*) as d0 from public.defects where org_id = :ORG_A \gset
select public.t_ok((select status = 'freigegeben' and verdict = 'nio' and special = false and defect_id is not null from public.cert_check_release(:'c2')), 'n.i.O.-Zeugnis freigegeben: Fehlermeldung verknüpft');
select public.t_ok((select count(*) = :d0 + 1 from public.defects where org_id = :ORG_A) and (select d.blocked and d.supplier_id = :'s1' and d.batch = 'C-200' and d.error_type = 'Zeugnis n.i.O.' from public.defects d join public.cert_checks c on c.defect_id = d.id where c.id = :'c2'), 'genau eine gesperrte Fehlermeldung zum Lieferanten');
select c2h from (select hash as c2h from public.cert_checks where id = :'c2') x \gset
-- Ersatzzeugnis: Vorgänger bleibt bis zur Freigabe des Ersatzes unverändert
:AS_BEGR
select public.t_err($$insert into public.cert_checks (org_id, supplier_id, batch, cert_no, cert_date, spec_id, replaces_id) values ('$$ || :ORG_A || $$', '$$ || :'s2' || $$', 'C-200', 'Z-200b', current_date, '$$ || :'spx' || $$', '$$ || :'c2' || $$')$$, 'selben Lieferanten', 'Ersatz nur zum selben Lieferanten');
insert into public.cert_checks (org_id, supplier_id, batch, cert_no, cert_date, spec_id, file_key, file_sha256, file_name, replaces_id, article_text)
  values (:ORG_A, :'s1', 'C-200', 'Z-200', current_date, :'sp3', 'cert:y1-c', :SHA3, 'zeugnis-2-neu.pdf', :'c2', 'Y1 Stangenmaterial') returning id as c3 \gset
select public.t_ok((select status = 'freigegeben' and replaced_by is null from public.cert_checks where id = :'c2'), 'Ersatz im Entwurf: Vorgänger bleibt freigegeben');
select public.t_err($$insert into public.cert_checks (org_id, supplier_id, batch, cert_no, cert_date, spec_id, replaces_id) values ('$$ || :ORG_A || $$', '$$ || :'s1' || $$', 'C-200', 'Z-200c', current_date, '$$ || :'sp3' || $$', '$$ || :'c2' || $$')$$, 'duplicate key|cert_checks_replacement_uq', 'nur ein offenes Ersatzzeugnis je Vorgänger');
insert into public.cert_check_rows (org_id, check_id, spec_item_id, raw_text, unit_cert) values (:ORG_A, :'c3', 'i1', '530', 'N/mm²'), (:ORG_A, :'c3', 'i2', '0,05', '%');
insert into public.cert_check_rows (org_id, check_id, spec_item_id, text_value, text_ok) values (:ORG_A, :'c3', 'i3', 'vergütet', true);
select public.t_ok((select bool_and(verdict = 'io') and count(*) = 3 from public.cert_check_rows where check_id = :'c3'), 'Ersatzzeugnis: alle Werte i.O. (N/mm² = MPa)');
:AS_BEAR
select public.cert_check_submit(:'c3');
:AS_FREI
select public.t_ok((select status = 'freigegeben' and verdict = 'io' and (release_body::jsonb -> 'replaces' ->> 'nr') = (select nr from public.cert_checks where id = :'c2') from public.cert_check_release(:'c3')), 'Ersatz freigegeben, Siegel nennt den Vorgänger');
select public.t_ok((select status = 'ersetzt' and replaced_by = :'c3' and hash = :'c2h' and defect_id is not null and verdict = 'nio' from public.cert_checks where id = :'c2'), 'Vorgänger „ersetzt“: Siegel unverändert, Verweis auf die Fehlermeldung bleibt');
select public.t_ok((select count(*) = :d0 + 1 from public.defects where org_id = :ORG_A) and (select blocked from public.defects d join public.cert_checks c on c.defect_id = d.id where c.id = :'c2'), 'Fehlermeldung wird nicht doppelt angelegt und nicht still geschlossen');
select public.t_ok((select count(*) > 0 and bool_and(ok) from public.cert_check_verify(:ORG_A)), 'Siegel-Prüfung nach Ersatz: alle stimmen');
select public.t_err($$update public.cert_checks set note = 'x' where id = '$$ || :'c2' || $$'$$, 'ersetzt', 'ersetztes Zeugnis nicht mehr änderbar');
:AS_BEGR
select public.t_err($$insert into public.cert_checks (org_id, supplier_id, batch, cert_no, cert_date, spec_id, replaces_id) values ('$$ || :ORG_A || $$', '$$ || :'s1' || $$', 'C-200', 'Z-200d', current_date, '$$ || :'sp3' || $$', '$$ || :'c2' || $$')$$, 'nur ein freigegebenes', 'ein ersetztes Zeugnis lässt sich nicht erneut ersetzen');
-- Sonderfreigabe
insert into public.cert_checks (org_id, supplier_id, batch, cert_no, cert_date, spec_id, file_key, file_sha256, file_name)
  values (:ORG_A, :'s1', 'C-300', 'Z-300', current_date, :'sp3', 'cert:y1-a', :SHA1, 'zeugnis-3.pdf') returning id as c6 \gset
insert into public.cert_check_rows (org_id, check_id, spec_item_id, raw_text, unit_cert) values (:ORG_A, :'c6', 'i1', '515', 'MPa'), (:ORG_A, :'c6', 'i2', '0,05', '%');
insert into public.cert_check_rows (org_id, check_id, spec_item_id, text_value, text_ok) values (:ORG_A, :'c6', 'i3', 'vergütet', true);
:AS_BEAR
select public.cert_check_submit(:'c6');
select public.t_err($$select public.cert_check_release('$$ || :'c6' || $$', true, 'Rücksprache mit Kunde erfolgt')$$, 'Freigabe-Recht', 'Bearbeiter erteilt keine Sonderfreigabe');
:AS_FREI
select count(*) as d1 from public.defects where org_id = :ORG_A \gset
select public.t_ok((select status = 'freigegeben' and verdict = 'sonder' and special and verdict_reason like 'Rücksprache%' and defect_id is null from public.cert_check_release(:'c6', true, 'Rücksprache mit Kunde erfolgt')), 'Sonderfreigabe: bewusst, mit Begründung, ohne neue Fehlermeldung');
select public.t_ok((select count(*) = :d1 from public.defects where org_id = :ORG_A), 'Sonderfreigabe legt keine Fehlermeldung an');
-- unklar bleibt blockiert (Einheit nicht umrechenbar)
:AS_BEGR
insert into public.cert_checks (org_id, supplier_id, batch, cert_no, cert_date, spec_id, file_key, file_sha256, file_name)
  values (:ORG_A, :'s1', 'C-400', 'Z-400', current_date, :'sp3', 'cert:y1-b', :SHA2, 'zeugnis-4.pdf') returning id as c7 \gset
insert into public.cert_check_rows (org_id, check_id, spec_item_id, raw_text, unit_cert) values (:ORG_A, :'c7', 'i1', '530', 'HB'), (:ORG_A, :'c7', 'i2', '0,05', '%');
insert into public.cert_check_rows (org_id, check_id, spec_item_id, text_value, text_ok) values (:ORG_A, :'c7', 'i3', 'vergütet', true);
select public.t_ok((select verdict = 'unklar' and verdict_note like '%nicht in%' from public.cert_check_rows where check_id = :'c7' and spec_item_id = 'i1'), 'Einheiten-Mismatch: unklar mit Hinweis');
:AS_BEAR
select public.t_err($$select public.cert_check_submit('$$ || :'c7' || $$')$$, 'Zugfestigkeit', 'unklar kann nicht eingereicht werden');
:AS_FREI
select public.t_err($$select public.cert_check_release('$$ || :'c7' || $$', true, 'Wir geben das trotzdem frei')$$, 'geprüftes Zeugnis', 'unklar auch nicht per Sonderfreigabe');
-- Ungültig setzen
:AS_BEAR
select public.t_err($$select public.cert_check_void('$$ || :'c7' || $$', 'x')$$, 'Grund', 'Verwerfen braucht Grund');
select public.t_ok((select status = 'ungueltig' and void_reason like 'Falsche%' from public.cert_check_void(:'c7', 'Falsche Datei hochgeladen')), 'Entwurf verwerfen (ungültig), Verlauf bleibt');
select public.t_err($$update public.cert_checks set note = 'x' where id = '$$ || :'c7' || $$'$$, 'ungültig', 'ungültiges Zeugnis nicht mehr änderbar');
select public.t_err($$select public.cert_check_void('$$ || :'c6' || $$', 'Falsch freigegeben, bitte prüfen')$$, 'Freigabe-Recht', 'Bearbeiter setzt kein freigegebenes Zeugnis ungültig');
:AS_FREI
select public.t_err($$select public.cert_check_void('$$ || :'c6' || $$', 'zu kurz')$$, '15 Zeichen', 'Ungültig setzen: mindestens 15 Zeichen');
select public.t_ok((select status = 'ungueltig' and hash is not null from public.cert_check_void(:'c6', 'Zeugnis gehört zu einer anderen Charge')), 'Freigegebenes Zeugnis ungültig gesetzt: Siegel bleibt');
select public.t_ok((select count(*) > 0 and bool_and(ok) from public.cert_check_verify(:ORG_A)), 'Siegel-Prüfung nach Ungültig: alle stimmen');
-- Doppelte (Nummer, Charge) nach Ungültig wieder erlaubt
:AS_BEGR
insert into public.cert_checks (org_id, supplier_id, batch, cert_no, cert_date, spec_id) values (:ORG_A, :'s1', 'C-300', 'Z-300', current_date, :'sp3');

-- ---------- 5. Zeugnispflicht im Prüfauftrag ----------
:AS_BEGR
insert into public.inspection_orders (org_id, cat, article, lagerort, article_ref, cert_required, cert_exception) values (:ORG_A, 'A', 'Y1 Pflicht 1', 'PL', '{"productId":"p-y1-pflicht"}', false, 'gefälscht') returning id as op1 \gset
insert into public.inspection_orders (org_id, cat, article, lagerort, article_ref) values (:ORG_A, 'A', 'Y1 Pflicht 2', 'PL', '{"productId":"p-y1-pflicht"}') returning id as op2 \gset
insert into public.inspection_orders (org_id, cat, article, lagerort, article_ref) values (:ORG_A, 'A', 'Y1 Frei', 'PL', '{"productId":"p-y1-frei"}') returning id as of1 \gset
insert into public.inspection_orders (org_id, cat, article, lagerort) values (:ORG_A, 'A', 'Y1 Ohne Artikelbezug', 'PL') returning id as on0 \gset
select public.t_ok((select cert_required and cert_exception = '' from public.inspection_orders where id = :'op1') and (select cert_required from public.inspection_orders where id = :'op2')
  and (select not cert_required from public.inspection_orders where id = :'of1') and (select not cert_required from public.inspection_orders where id = :'on0'), 'Zeugnispflicht kommt vom Server aus dem Artikel; Client-Werte werden überschrieben');
select public.t_err($$update public.inspection_orders set cert_required = false where id = '$$ || :'op1' || $$'$$, 'nur über die Funktionen', 'Zeugnispflicht nicht direkt änderbar');
select public.t_err($$update public.inspection_orders set cert_exception = 'Ausnahme einfach so gesetzt' where id = '$$ || :'op1' || $$'$$, 'nur über die Funktionen', 'Ausnahme nicht direkt setzbar');
:OP
update public.products set cert_required = false where org_id = :ORG_A and product_key = 'p-y1-pflicht';
select public.t_ok((select cert_required from public.inspection_orders where id = :'op1'), 'späteres Umstellen des Artikels ändert bestehende Aufträge nicht');
update public.products set cert_required = true where org_id = :ORG_A and product_key = 'p-y1-pflicht';
-- Alt-Auftrag (vor der Migration angelegt, cert_required false): wird nie nachträglich blockiert
alter table public.inspection_orders disable trigger ac_cert_guard;
insert into public.inspection_orders (org_id, cat, article, lagerort, article_ref) values (:ORG_A, 'A', 'Y1 Altauftrag', 'PL', '{"productId":"p-y1-pflicht"}') returning id as oalt \gset
alter table public.inspection_orders enable trigger ac_cert_guard;
update public.inspection_orders set supplier_id = :'s1' where id in (:'op1', :'op2', :'oalt');
:AS_BEGR
select public.order_advance(x, 'buchen', '{"place":"PRUEF-MP"}') from unnest(array[:'op1', :'op2', :'oalt', :'of1']::uuid[]) x;
select public.order_advance(x, 'liefern', '{"qty":"1"}') from unnest(array[:'op1', :'op2', :'oalt', :'of1']::uuid[]) x;
:AS_BEAR
select public.order_advance(x, 'starten') from unnest(array[:'op1', :'op2', :'oalt', :'of1']::uuid[]) x;
select public.t_err($$select public.order_advance('$$ || :'op1' || $$', 'abschliessen', '{"result":"io","note":""}')$$, 'freigegebenes Zeugnis', 'Pflichtauftrag: Abschluss i.O. ohne Zeugnis gesperrt');
select public.t_err($$select public.order_advance('$$ || :'op1' || $$', 'abschliessen', '{"result":"io","note":"","certException":"Ausnahme wegen Eilauftrag Kunde"}')$$, 'Freigabe-Recht', 'Ausnahme nur mit Freigabe-Recht');
select public.t_ok((select stage = 'abgeschlossen' and result = 'io' from public.order_advance(:'oalt', 'abschliessen', '{"result":"io","note":""}')), 'Alt-Auftrag ohne Zeugnispflicht: Abschluss wie bisher');
select public.t_ok((select stage = 'abgeschlossen' from public.order_advance(:'of1', 'abschliessen', '{"result":"io","note":""}')), 'Artikel ohne Zeugnispflicht: Abschluss wie bisher');
:AS_FREI
select public.t_err($$select public.order_advance('$$ || :'op1' || $$', 'abschliessen', '{"result":"io","note":"","certException":"kurz"}')$$, '15 Zeichen', 'Ausnahme: Begründung mind. 15 Zeichen');
select public.t_ok((select stage = 'abgeschlossen' and result = 'io' and cert_exception like 'Ausnahme wegen Eilauftrag%' from public.order_advance(:'op1', 'abschliessen', '{"result":"io","note":"","certException":"Ausnahme wegen Eilauftrag Kunde"}')), 'QM-Leitung erteilt Ausnahme mit Begründung: gespeichert am Auftrag');
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and text like 'Ausnahme von der Zeugnispflicht: Ausnahme wegen Eilauftrag%'), 'Ausnahme steht im Audit-Trail');
-- Zeugnis zum Auftrag
:AS_BEGR
insert into public.cert_checks (org_id, supplier_id, order_id, batch, cert_no, cert_date, spec_id, file_key, file_sha256, file_name)
  values (:ORG_A, :'s1', :'op2', 'C-500', 'Z-500', current_date, :'sp3', 'cert:y1-a', :SHA1, 'zeugnis-5.pdf') returning id as c8 \gset
select public.t_err($$insert into public.cert_checks (org_id, supplier_id, order_id, batch, cert_no, cert_date, spec_id) values ('$$ || :ORG_A || $$', '$$ || :'s2' || $$', '$$ || :'op2' || $$', 'C-501', 'Z-501', current_date, '$$ || :'spx' || $$')$$, 'anderen Lieferanten', 'Zeugnis eines anderen Lieferanten als der Prüfauftrag abgelehnt');
insert into public.cert_check_rows (org_id, check_id, spec_item_id, raw_text, unit_cert) values (:ORG_A, :'c8', 'i1', '530', 'MPa'), (:ORG_A, :'c8', 'i2', '0,05', '%');
insert into public.cert_check_rows (org_id, check_id, spec_item_id, text_value, text_ok) values (:ORG_A, :'c8', 'i3', 'vergütet', true);
:AS_BEAR
select public.t_err($$select public.order_advance('$$ || :'op2' || $$', 'abschliessen', '{"result":"io","note":""}')$$, 'freigegebenes Zeugnis', 'Zeugnis nur im Entwurf: Abschluss weiter gesperrt');
select public.cert_check_submit(:'c8');
select public.t_err($$select public.order_advance('$$ || :'op2' || $$', 'abschliessen', '{"result":"io","note":""}')$$, 'freigegebenes Zeugnis', 'Zeugnis nur geprüft: Abschluss weiter gesperrt');
:AS_FREI
select public.cert_check_release(:'c8');
:AS_BEAR
select public.t_ok((select stage = 'abgeschlossen' and result = 'io' and cert_exception = '' from public.order_advance(:'op2', 'abschliessen', '{"result":"io","note":""}')), 'Freigegebenes Zeugnis i.O.: Abschluss möglich, keine Ausnahme nötig');
-- Skip-Lot
:AS_BEGR
insert into public.inspection_orders (org_id, cat, article, lagerort, article_ref) values (:ORG_A, 'A', 'Y1 Skip', 'PL', '{"productId":"p-y1-pflicht"}') returning id as osk \gset
select public.order_advance(:'osk', 'buchen', '{"place":"PRUEF-MP"}');
:AS_BEAR
select public.t_err($$select public.order_advance('$$ || :'osk' || $$', 'skiplot', '{"reason":"11 Lieferungen i.O."}')$$, 'freigegebenes Zeugnis', 'Skip-Lot umgeht die Zeugnispflicht nicht');
-- n.i.O. am Prüfauftrag: schon vorhandene Fehlermeldung wird verknüpft, nicht verdoppelt
:AS_BEGR
insert into public.inspection_orders (org_id, cat, article, lagerort) values (:ORG_A, 'A', 'Y1 NIO', 'PL') returning id as onn \gset
:OP
update public.inspection_orders set supplier_id = :'s1' where id = :'onn';
:AS_BEGR
select public.order_advance(:'onn', 'buchen', '{"place":"PRUEF-MP"}');
select public.order_advance(:'onn', 'liefern', '{"qty":"2"}');
:OP
insert into public.defects (org_id, article, batch, error_type, location, blocked, description) values (:ORG_A, 'Y1 NIO', 'C-600', 'Maß', 'Wareneingang', true, 'Y1 vorhandene Meldung') returning id as dn \gset
:AS_BEAR
select public.order_advance(:'onn', 'starten');
select public.t_ok((select defect_id = :'dn' from public.order_advance(:'onn', 'abschliessen', json_build_object('result', 'nio', 'note', 'Maß falsch', 'defectId', :'dn')::jsonb)), 'Auftrag n.i.O. mit vorhandener Fehlermeldung (braucht kein Zeugnis)');
:AS_BEGR
insert into public.cert_checks (org_id, supplier_id, order_id, batch, cert_no, cert_date, spec_id, file_key, file_sha256, file_name)
  values (:ORG_A, :'s1', :'onn', 'C-600', 'Z-600', current_date, :'sp3', 'cert:y1-b', :SHA2, 'zeugnis-6.pdf') returning id as c9 \gset
insert into public.cert_check_rows (org_id, check_id, spec_item_id, raw_text, unit_cert) values (:ORG_A, :'c9', 'i1', '500', 'MPa'), (:ORG_A, :'c9', 'i2', '0,05', '%');
insert into public.cert_check_rows (org_id, check_id, spec_item_id, text_value, text_ok) values (:ORG_A, :'c9', 'i3', 'vergütet', true);
:AS_BEAR
select public.cert_check_submit(:'c9');
:AS_FREI
select count(*) as d2 from public.defects where org_id = :ORG_A \gset
select public.t_ok((select verdict = 'nio' and defect_id = :'dn' from public.cert_check_release(:'c9')), 'Zeugnis n.i.O. am Auftrag mit Fehlermeldung: bestehende Meldung verknüpft');
select public.t_ok((select count(*) = :d2 from public.defects where org_id = :ORG_A), 'keine doppelte Fehlermeldung');

-- ---------- 6. Schalter „zeugnis“ aus: keine Sperre ----------
:AS_HOST
select public.feature_flag_set(:ORG_A, 'zeugnis', false);
:AS_BEGR
insert into public.inspection_orders (org_id, cat, article, lagerort, article_ref) values (:ORG_A, 'A', 'Y1 Schalter aus', 'PL', '{"productId":"p-y1-pflicht"}') returning id as ooff \gset
select public.t_ok((select not cert_required from public.inspection_orders where id = :'ooff'), 'Schalter aus: neuer Auftrag verlangt kein Zeugnis');
:AS_HOST
select public.feature_flag_set(:ORG_A, 'zeugnis', true);

-- ---------- 7. Vier-Augen und Selbstfreigabe ----------
:AS_FREI
insert into public.cert_checks (org_id, supplier_id, batch, cert_no, cert_date, spec_id, file_key, file_sha256, file_name)
  values (:ORG_A, :'s1', 'C-700', 'Z-700', current_date, :'sp3', 'cert:y1-a', :SHA1, 'zeugnis-7.pdf') returning id as c10 \gset
insert into public.cert_check_rows (org_id, check_id, spec_item_id, raw_text, unit_cert) values (:ORG_A, :'c10', 'i1', '530', 'MPa'), (:ORG_A, :'c10', 'i2', '0,05', '%');
insert into public.cert_check_rows (org_id, check_id, spec_item_id, text_value, text_ok) values (:ORG_A, :'c10', 'i3', 'vergütet', true);
select public.cert_check_submit(:'c10');
select public.t_err($$select public.cert_check_release('$$ || :'c10' || $$')$$, 'Vier-Augen', 'Firma mit mehreren Personen: keine Selbstfreigabe');
:AS_ADMIN
select public.t_ok((select status = 'freigegeben' and self_released = false from public.cert_check_release(:'c10')), 'zweite Person gibt frei: keine Selbstfreigabe');
-- Firma B: nur eine Person → Selbstfreigabe erlaubt und dauerhaft markiert
:AS_B
select public.t_ok((select count(*) = 0 from public.cert_checks) and (select count(*) = 0 from public.material_specs where org_id = :ORG_A), 'Firma B sieht keine Zeugnisse und Vorgaben von Firma A');
insert into public.material_specs (org_id, title, items) values (:ORG_B, 'Y1 B Vorgabe', '[{"id":"b1","name":"Härte","unit":"HB","kind":"min","min":"150"}]') returning id as spb \gset
select public.t_ok((select self_approved and status = 'freigegeben' from public.cert_spec_release(:'spb')), 'Firma B: Vorgabe per Selbstfreigabe, dauerhaft markiert');
select public.t_err($$insert into public.cert_checks (org_id, supplier_id, batch, cert_no, cert_date, spec_id) values ('$$ || :ORG_B || $$', '$$ || :'s1' || $$', 'B-1', 'ZB-1', current_date, '$$ || :'spb' || $$')$$, 'nicht zu dieser Firma', 'Firma B kann keinen Lieferanten von Firma A verwenden');
select public.t_err($$insert into public.cert_checks (org_id, supplier_id, batch, cert_no, cert_date, spec_id) values ('$$ || :ORG_B || $$', '$$ || :'sb' || $$', 'B-1', 'ZB-1', current_date, '$$ || :'sp3' || $$')$$, 'nicht zu dieser Firma', 'Firma B kann keine Vorgabe von Firma A verwenden');
insert into public.cert_checks (org_id, supplier_id, batch, cert_no, cert_date, spec_id, file_key, file_sha256, file_name)
  values (:ORG_B, :'sb', 'B-1', 'ZB-1', current_date, :'spb', 'cert:y1-b2', repeat('4', 64), 'b.pdf') returning id as cb \gset
insert into public.cert_check_rows (org_id, check_id, spec_item_id, raw_text, unit_cert) values (:ORG_B, :'cb', 'b1', '160', 'HB');
select public.cert_check_submit(:'cb');
select public.t_ok((select status = 'freigegeben' and self_released and verdict = 'io' and nr like 'ZP-%-001' from public.cert_check_release(:'cb')), 'Firma B: Selbstfreigabe erlaubt, dauerhaft als self_released markiert, eigene Nummernfolge');
select public.t_ok((select self_released and release_body::jsonb ->> 'selfReleased' = 'true' from public.cert_checks where id = :'cb'), 'Markierung steckt im Siegel');
select public.t_err($$select public.cert_check_verify('$$ || :ORG_A || $$')$$, 'Keine Berechtigung', 'Siegel-Prüfung nur für Mitglieder der Firma');
:AS_ANON
select public.t_err($$select public.cert_check_release('00000000-0000-0000-0000-000000000000')$$, 'permission denied', 'anon ruft keine Freigabe auf');
:AS_LES
select public.t_ok((select count(*) > 0 from public.cert_checks), 'Leser sieht Zeugnisse');
select public.t_err($$insert into public.cert_checks (org_id, supplier_id, batch, cert_no, cert_date, spec_id) values ('$$ || :ORG_A || $$', '$$ || :'s1' || $$', 'L-1', 'ZL-1', current_date, '$$ || :'sp3' || $$')$$, 'row-level|policy|permission', 'Leser legt kein Zeugnis an');
select public.t_err($$delete from public.cert_checks$$, 'permission denied', 'DELETE verweigert');

-- ---------- 8. Audit und Abschluss ----------
:OP
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and entity_type = 'zeugnis' and text like 'Zeugnis ZP-%freigegeben: i.O.%SHA-256%'), 'Audit-Trail: Freigabe mit Siegel');
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and entity_type = 'zeugnis' and text like '%ersetzt durch ZP-%'), 'Audit-Trail: Ersatz');
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and entity_type = 'zeugnis' and text like '%ungültig gesetzt%'), 'Audit-Trail: ungültig');
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and entity_type = 'zeugnis_vorgabe' and text like 'Vorgabe „%freigegeben%'), 'Audit-Trail: Vorgabe');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette Firma A gültig');
select public.t_ok((select ok from public.audit_verify(:ORG_B)), 'Audit-Kette Firma B gültig');
\o
select 'Alle Tests bestanden (Y1 Zeugnisprüfung)';
