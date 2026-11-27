-- Verhaltenstests AP 1c (Stammdaten auf Supabase). Läuft nach 10_core_test.sql und 20_anbindung_test.sql in derselben
-- Datenbank (Firma muster-fertigung mit Host, Admin „A. Admin (IT)“, QM-Leitung „F. Freigabe (QS)“, Bearbeiter, Leser).
-- Bricht beim ersten Fehler ab.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set U_ADMIN '''00000000-0000-0000-0000-0000000000a2'''
\set U_FREI  '''00000000-0000-0000-0000-0000000000a3'''
\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ADMIN 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'
\set AS_B     'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', ''{"role":"anon"}'', false); set role anon;'
\set AS_SVC   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
-- letzter Protokolleintrag der Firma (für die Prüfungen unten)
create or replace view public.t_last_log as
  select l.* from public.master_data_log l where l.org_id = (select id from public.organizations where slug = 'muster-fertigung') order by l.id desc limit 1;
grant select on public.t_last_log to authenticated;

-- ---------- 1. Name der handelnden Person: direkte Schreibzugriffe ----------
:AS_ADMIN
select public.t_ok(public.actor_name(:ORG_A) = 'A. Admin (IT)', 'actor_name des Admins');
insert into public.departments (org_id, code, name, created_by, updated_by) values (:ORG_A, 'MT', 'Montage', 'Gefälscht', 'Gefälscht');
select public.t_ok((select created_by = 'A. Admin (IT)' and updated_by = 'A. Admin (IT)' from public.departments where org_id = :ORG_A and code = 'MT'),
  'Abteilung anlegen: gefälschter Name überschrieben');
select public.t_ok((select by_name = 'A. Admin (IT)' and by_user = :U_ADMIN and entity = 'department' and action = 'insert' from public.t_last_log),
  'Protokoll mit Server-Namen');
insert into public.departments (org_id, code, name) values (:ORG_A, 'LO', 'Logistik');
select public.t_ok((select updated_by = 'A. Admin (IT)' from public.departments where org_id = :ORG_A and code = 'LO'), 'Anlegen ohne Namen aus dem Frontend');
update public.org_settings set erp_name = 'Muster-ERP', updated_by = 'Gefälscht' where org_id = :ORG_A;
select public.t_ok((select erp_name = 'Muster-ERP' and updated_by = 'A. Admin (IT)' from public.org_settings where org_id = :ORG_A), 'Firmen-Einstellungen: Name vom Server');

:AS_FREI
select public.t_ok(public.actor_name(:ORG_A) = 'F. Freigabe (QS)', 'actor_name der QM-Leitung');
update public.departments set name = 'Endmontage', created_by = 'Gefälscht', updated_by = 'Gefälscht' where org_id = :ORG_A and code = 'MT';
select public.t_ok(not exists (select 1 from public.departments where org_id = :ORG_A and code = 'MT' and name = 'Endmontage'), 'QM-Leitung ändert keine Abteilungen (RLS)');
insert into public.storage_locations (org_id, code, name, release_place, block_place, dept_code, created_by, updated_by)
  values (:ORG_A, 'L9', 'Außenlager', 'F9', 'S9', 'QS', 'Gefälscht', 'Gefälscht');
select public.t_ok((select created_by = 'F. Freigabe (QS)' and updated_by = 'F. Freigabe (QS)' from public.storage_locations where org_id = :ORG_A and code = 'L9'), 'Lagerort: Name vom Server');

:AS_ADMIN
update public.departments set name = 'Endmontage', created_by = 'Gefälscht', updated_by = 'Gefälscht' where org_id = :ORG_A and code = 'MT';
select public.t_ok((select name = 'Endmontage' and created_by = 'A. Admin (IT)' and updated_by = 'A. Admin (IT)' from public.departments where org_id = :ORG_A and code = 'MT'),
  'Ändern: created_by bleibt, updated_by vom Server');
select public.t_ok((select by_name = 'A. Admin (IT)' and action = 'update' and old_data->>'name' = 'Montage' from public.t_last_log), 'Änderung protokolliert');
select count(*) as n0 from public.master_data_log where org_id = :ORG_A \gset
update public.departments set updated_by = 'Nur Name geändert' where org_id = :ORG_A and code = 'MT';
select public.t_ok((select count(*) from public.master_data_log where org_id = :ORG_A) = :n0, 'Nur updated_by „geändert“ → kein Protokolleintrag');

-- ---------- 2. Name der handelnden Person: RPCs (p_by_name ohne Wirkung) ----------
:AS_FREI
select public.picklist_init(:ORG_A, '{"fehlerarten":[{"id":"fehlerarten:kratzer","label":"Kratzer"},{"id":"fehlerarten:delle","label":"Delle"},{"id":"fehlerarten:grat","label":"Grat"},{"id":"fehlerarten:sonst","label":"Sonstiges","flags":["rest"]}]}', null) as pi \gset
select public.t_ok((select count(*) = 4 and bool_and(created_by = 'F. Freigabe (QS)' and updated_by = 'F. Freigabe (QS)') from public.picklist_items where org_id = :ORG_A and list_key = 'fehlerarten'),
  'picklist_init mit p_by_name = null, Name vom Server');
select public.shifts_save(:ORG_A, '[{"code":"frueh","name":"Früh","start":360,"end":840,"active":true},{"code":"spaet","name":"Spät","start":840,"end":1320,"active":true},{"code":"nacht","name":"Nacht","start":1320,"end":360,"active":true},{"code":"wochenende","name":"Wochenende","start":0,"end":720,"active":false}]', 'Gefälscht') as sh \gset
select public.t_ok((select updated_by = 'F. Freigabe (QS)' and created_by = 'F. Freigabe (QS)' from public.shifts where org_id = :ORG_A and code = 'wochenende'), 'shifts_save: gefälschter Name ohne Wirkung');
select public.t_ok((select by_name = 'F. Freigabe (QS)' and entity = 'shift' from public.t_last_log), 'shifts_save protokolliert mit Server-Namen');
select public.doc_kinds_save(:ORG_A, '{"AA":{"label":"Arbeitsanweisung","short":"AA","prefix":"AA-","digits":4}}', 'Gefälscht') as dk \gset
select public.t_ok((select updated_by = 'F. Freigabe (QS)' and doc_kinds->'AA'->>'digits' = '4' from public.org_settings where org_id = :ORG_A), 'doc_kinds_save: Name vom Server');
select public.template_apply(:ORG_A, null, '{"fehlerarten":[{"id":"fehlerarten:kratzer","label":"Kratzer"},{"id":"fehlerarten:delle","label":"Delle"},{"id":"fehlerarten:grat","label":"Grat"},{"id":"fehlerarten:riss","label":"Riss"},{"id":"fehlerarten:sonst","label":"Sonstiges","flags":["rest"]}]}', null, null) as ta \gset
select public.t_ok((select created_by = 'F. Freigabe (QS)' from public.picklist_items where org_id = :ORG_A and item_key = 'fehlerarten:riss'), 'template_apply mit p_by_name = null');
:AS_SVC
update public.departments set name = 'Montage' where org_id = :ORG_A and code = 'MT';
select public.t_ok((select updated_by = 'Betreiber' from public.departments where org_id = :ORG_A and code = 'MT'), 'Server ohne Namen → „Betreiber“');

-- ---------- 3. picklist_reorder ----------
:AS_FREI
select public.picklist_reorder(:ORG_A, 'fehlerarten', array['fehlerarten:sonst', 'fehlerarten:riss', 'fehlerarten:grat', 'fehlerarten:delle', 'fehlerarten:kratzer']) as n_re \gset
select public.t_ok(:n_re = 4, 'Reihenfolge umgedreht: 4 Einträge geändert (der mittlere bleibt)');
select public.t_ok((select string_agg(item_key, ',' order by sort_order) from public.picklist_items where org_id = :ORG_A and list_key = 'fehlerarten')
  = 'fehlerarten:sonst,fehlerarten:riss,fehlerarten:grat,fehlerarten:delle,fehlerarten:kratzer', 'neue Reihenfolge gespeichert');
select public.t_ok((select updated_by = 'F. Freigabe (QS)' from public.picklist_items where org_id = :ORG_A and item_key = 'fehlerarten:kratzer'), 'Reihenfolge: Name vom Server');
select count(*) as n1 from public.master_data_log where org_id = :ORG_A \gset
select public.picklist_reorder(:ORG_A, 'fehlerarten', array['fehlerarten:sonst', 'fehlerarten:riss', 'fehlerarten:grat', 'fehlerarten:kratzer', 'fehlerarten:delle']) as n_re2 \gset
select public.t_ok(:n_re2 = 2 and (select count(*) from public.master_data_log where org_id = :ORG_A) = :n1 + 2, 'Verschieben: nur die zwei betroffenen Einträge geschrieben');
select public.picklist_reorder(:ORG_A, 'fehlerarten', array['fehlerarten:sonst', 'fehlerarten:riss', 'fehlerarten:grat', 'fehlerarten:kratzer', 'fehlerarten:delle']) as n_re3 \gset
select public.t_ok(:n_re3 = 0 and (select count(*) from public.master_data_log where org_id = :ORG_A) = :n1 + 2, 'gleiche Reihenfolge: nichts geschrieben');
select public.t_err($$select public.picklist_reorder('$$ || :ORG_A || $$', 'fehlerarten', array['fehlerarten:sonst', 'fehlerarten:riss'])$$, 'unvollständig.*Kratzer', 'fehlender Eintrag abgelehnt');
select public.t_err($$select public.picklist_reorder('$$ || :ORG_A || $$', 'fehlerarten', array['fehlerarten:sonst', 'fehlerarten:riss', 'fehlerarten:grat', 'fehlerarten:kratzer', 'fehlerarten:delle', 'fehlerarten:neu'])$$, 'unbekannter Eintrag', 'unbekannter Eintrag abgelehnt');
select public.t_err($$select public.picklist_reorder('$$ || :ORG_A || $$', 'fehlerarten', array['fehlerarten:sonst', 'fehlerarten:sonst', 'fehlerarten:grat', 'fehlerarten:kratzer', 'fehlerarten:delle'])$$, 'doppelt', 'doppelter Eintrag abgelehnt');
select public.t_err($$select public.picklist_reorder('$$ || :ORG_A || $$', 'teams', array['teams:a'])$$, 'gibt es nicht', 'leere Liste abgelehnt');
select public.t_ok((select string_agg(item_key, ',' order by sort_order) from public.picklist_items where org_id = :ORG_A and list_key = 'fehlerarten')
  = 'fehlerarten:sonst,fehlerarten:riss,fehlerarten:grat,fehlerarten:kratzer,fehlerarten:delle', 'abgelehnte Aufrufe ändern nichts');
:AS_BEAR
select public.t_err($$select public.picklist_reorder('$$ || :ORG_A || $$', 'fehlerarten', array['fehlerarten:delle', 'fehlerarten:kratzer', 'fehlerarten:grat', 'fehlerarten:riss', 'fehlerarten:sonst'])$$, 'QM-Leitung', 'Bearbeiter darf nicht sortieren');
:AS_B
select public.t_err($$select public.picklist_reorder('$$ || :ORG_A || $$', 'fehlerarten', array['fehlerarten:delle', 'fehlerarten:kratzer', 'fehlerarten:grat', 'fehlerarten:riss', 'fehlerarten:sonst'])$$, 'QM-Leitung', 'Host einer anderen Firma darf nicht sortieren');
:AS_ANON
select public.t_err($$select public.picklist_reorder('$$ || :ORG_A || $$', 'fehlerarten', array['fehlerarten:sonst'])$$, 'permission denied', 'anonym gesperrt');

-- ---------- 4. articles_import ----------
:AS_FREI
insert into public.product_groups (org_id, code, name, created_by, updated_by) values (:ORG_A, 'GG', 'Getriebegehäuse', 'Gefälscht', 'Gefälscht');
select public.t_ok((select created_by = 'F. Freigabe (QS)' from public.product_groups where org_id = :ORG_A and code = 'GG'), 'Produktgruppe: Name vom Server');
insert into public.products (org_id, product_key, group_code, name, article_no, drawing_no, drawing_rev, updated_by)
  values (:ORG_A, 'p-gh300', 'GG', 'Getriebegehäuse GH-300', '', 'ZN-GG-300', 'C', 'Gefälscht');
insert into public.product_variants (org_id, variant_key, product_key, name, article_no, updated_by) values (:ORG_A, 'v-gh300-a', 'p-gh300', 'Ausführung A', '300100', 'Gefälscht');
select public.t_ok((select created_by = 'F. Freigabe (QS)' and updated_by = 'F. Freigabe (QS)' from public.product_variants where org_id = :ORG_A and variant_key = 'v-gh300-a'), 'Variante: Name vom Server');

\set OPS '''[{"row":2,"t":"newProduct","p":{"id":"p-mh80","groupCode":"GG","name":"Motorhalter MH-80","articleNo":"300130","drawingNo":"ZN-MH-80","drawingRev":"B","active":true,"source":"manuell"}},{"row":3,"t":"newProduct","p":{"id":"p-gh400","groupCode":"GG","name":"Getriebegehäuse GH-400","articleNo":"","drawingNo":"ZN-GG-400","drawingRev":"A","active":true}},{"row":3,"t":"newVariant","v":{"id":"v-gh400-a","productId":"p-gh400","name":"Ausführung A","articleNo":"300140","drawingNo":"","drawingRev":"","active":true}},{"row":4,"t":"updProduct","id":"p-gh300","patch":{"drawingRev":"D"}},{"row":5,"t":"updVariant","id":"v-gh300-a","patch":{"name":"Ausführung A (Handschaltung)"}}]'''
select public.articles_import(:ORG_A, :OPS, 'CSV-Import (artikel.csv): 2 neu, 2 geändert, 0 unverändert') as imp \gset
select public.t_ok((:'imp')::jsonb = '{"newProducts":2,"newVariants":1,"updProducts":1,"updVariants":1}', 'Import: Zähler');
select public.t_ok((select source = 'csv' and created_by = 'F. Freigabe (QS)' from public.products where org_id = :ORG_A and product_key = 'p-mh80'), 'neue Artikel: Quelle csv, Name vom Server');
select public.t_ok((select drawing_rev = 'D' and drawing_no = 'ZN-GG-300' and name = 'Getriebegehäuse GH-300' from public.products where org_id = :ORG_A and product_key = 'p-gh300'), 'Produkt: nur gepatchtes Feld geändert');
select public.t_ok((select name = 'Ausführung A (Handschaltung)' and article_no = '300100' and updated_by = 'F. Freigabe (QS)' from public.product_variants where org_id = :ORG_A and variant_key = 'v-gh300-a'), 'Variante geändert');
:AS_ADMIN
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and entity_id = 'csv-import' and text like 'CSV-Import (artikel.csv)%' and by_name = 'F. Freigabe (QS)'),
  'Zusammenfassung im Audit-Trail');

:AS_FREI
select count(*) as np0 from public.products where org_id = :ORG_A \gset
select count(*) as nl0 from public.master_data_log where org_id = :ORG_A \gset
-- Zeile 7 kollidiert mit der eben importierten Artikelnummer 300130 → alles zurückrollen (auch die gültige Zeile 6)
\set BAD '''[{"row":6,"t":"newProduct","p":{"id":"p-ok1","groupCode":"GG","name":"Querlenker QL-10","articleNo":"300150","drawingNo":"","drawingRev":"","active":true}},{"row":7,"t":"newProduct","p":{"id":"p-dup","groupCode":"GG","name":"Doppelt","articleNo":" 300 130 ","drawingNo":"","drawingRev":"","active":true}}]'''
select public.t_err($$select public.articles_import('$$ || :ORG_A || $$', '$$ || :BAD || $$', 'x')$$, 'Zeile 7.*300 130.*schon vergeben', 'Kollision: Meldung mit Zeile und Artikelnummer');
select public.t_ok((select count(*) from public.products where org_id = :ORG_A) = :np0 and (select count(*) from public.master_data_log where org_id = :ORG_A) = :nl0
  and not exists (select 1 from public.audit_log where org_id = :ORG_A and text = 'x'), 'Kollision: nichts übernommen, nichts protokolliert');
select public.t_err($$select public.articles_import('$$ || :ORG_A || $$', '[{"row":8,"t":"updProduct","id":"p-gh300","patch":{"groupCode":"XX"}}]')$$, 'Feld groupCode', 'Gruppe ändert der Import nie');
select public.t_err($$select public.articles_import('$$ || :ORG_A || $$', '[{"row":9,"t":"updVariant","id":"v-gibtsnicht","patch":{"name":"X"}}]')$$, 'Zeile 9.*nicht gefunden', 'unbekannte Variante');
select public.t_err($$select public.articles_import('$$ || :ORG_A || $$', '[{"row":10,"t":"loeschen","id":"p-gh300"}]')$$, 'Unbekannter Schritt|ohne Daten', 'unbekannter Schritt');
select public.t_err($$select public.articles_import('$$ || :ORG_A || $$', '[]')$$, 'Nichts zu übernehmen', 'leerer Import');
select public.t_err($$select public.articles_import('$$ || :ORG_A || $$', '[{"row":11,"t":"newVariant","v":{"id":"v-x","productId":"p-gibtsnicht","name":"X","articleNo":"300199"}}]')$$, 'Zeile 11.*foreign key|Zeile 11.*violates', 'Variante ohne Produkt');
select public.t_err($$select public.articles_import('$$ || :ORG_A || $$', '[{"row":12,"t":"updProduct","id":"p-gh300","patch":{"active":false}},{"row":13,"t":"newProduct","p":{"id":"p-ql","groupCode":"GG","name":"Querlenker QL-20","articleNo":"300160"}},{"row":14,"t":"newProduct","p":{"id":"p-ql","groupCode":"GG","name":"Querlenker QL-21","articleNo":"300161"}}]')$$, 'Zeile 14', 'doppelter Schlüssel: Zeile 14');
select public.t_ok((select active from public.products where org_id = :ORG_A and product_key = 'p-gh300'), 'Rücksprung auch für frühere Schritte (Deaktivieren zurückgenommen)');
:AS_BEAR
select public.t_err($$select public.articles_import('$$ || :ORG_A || $$', '[{"row":2,"t":"updProduct","id":"p-gh300","patch":{"drawingRev":"E"}}]')$$, 'QM-Leitung', 'Bearbeiter darf nicht importieren');
:AS_LES
select public.t_err($$select public.articles_import('$$ || :ORG_A || $$', '[{"row":2,"t":"updProduct","id":"p-gh300","patch":{"drawingRev":"E"}}]')$$, 'QM-Leitung', 'Leser darf nicht importieren');
:AS_B
select public.t_err($$select public.articles_import('$$ || :ORG_A || $$', '[{"row":2,"t":"updProduct","id":"p-gh300","patch":{"drawingRev":"E"}}]')$$, 'QM-Leitung', 'andere Firma darf nicht importieren');
:AS_ANON
select public.t_err($$select public.articles_import('$$ || :ORG_A || $$', '[]')$$, 'permission denied', 'anonym gesperrt');

-- ---------- 5. Protokoll-Kette: Format 2, Prüfung unabhängig von Zeitzone und Datumsformat ----------
:AS_ADMIN
select public.t_ok((select ok and broken_at is null and entries > 20 from public.master_data_verify(:ORG_A)), 'master_data_verify: Kette intakt (Admin)');
set timezone = 'America/New_York'; set datestyle = 'SQL, DMY';
select public.t_ok((select ok from public.master_data_verify(:ORG_A)), 'master_data_verify unter anderer Zeitzone und Datumsformat');
select public.t_ok(current_setting('timezone') = 'America/New_York' and current_setting('datestyle') = 'SQL, DMY', 'Zeitzone und Datumsformat der Sitzung nach der Prüfung unverändert');
reset timezone; reset datestyle;
select public.t_ok((select hash_v = 2 from public.master_data_log where org_id = :ORG_A order by id desc limit 1), 'neue Einträge im Format 2');
select public.t_ok((select by_level = 'admin' from public.master_data_log where org_id = :ORG_A and by_user = :U_ADMIN order by id desc limit 1), 'Rechte-Stufe protokolliert');
:AS_FREI
select public.t_err($$select * from public.master_data_verify('$$ || :ORG_A || $$')$$, 'Host und Administrator', 'QM-Leitung prüft die Kette nicht');
:AS_B
select public.t_err($$select * from public.master_data_verify('$$ || :ORG_A || $$')$$, 'Host und Administrator', 'andere Firma prüft die Kette nicht');
:AS_ANON
select public.t_err($$select * from public.master_data_verify('$$ || :ORG_A || $$')$$, 'permission denied', 'anonym gesperrt');
:AS_SVC
select public.t_ok((select ok from public.master_data_verify(:ORG_A)), 'Betreiber darf prüfen');

-- ---------- 6. Alte Einträge (Format 1) neben neuen: Kette läuft weiter, Manipulation wird erkannt ----------
:OP
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000c9', 'host@alt-werk.test');
select public.org_create('Alt Werk GmbH', 'alt-werk', '00000000-0000-0000-0000-0000000000c9', 'Alma', 'Alt') as org_l \gset
\set ORG_L '''':org_l''''
update public.org_settings set timezone = 'Europe/Vienna' where org_id = :ORG_L;
-- zwei Einträge so schreiben, wie es die Migration stammdaten bisher tat (at::text der Sitzung, hier Europe/Vienna)
set timezone = 'Europe/Vienna';
do $$
declare v_org uuid := (select id from public.organizations where slug = 'alt-werk'); v_prev text; v_at timestamptz; i int; v_new jsonb;
begin
  for i in 1..2 loop
    select hash into v_prev from public.master_data_log where org_id = v_org order by id desc limit 1;
    v_at := now() - interval '2 hours' + i * interval '1 minute';
    v_new := jsonb_build_object('code', 'X' || i, 'name', 'Alt ' || i);
    insert into public.master_data_log (org_id, at, by_name, by_user, by_level, entity, entity_key, action, old_data, new_data, prev_hash, hash, hash_v)
    values (v_org, v_at, 'A. Alt', null, 'host', 'department', 'X' || i, 'insert', null, v_new, v_prev,
            encode(extensions.digest(concat_ws('|', coalesce(v_prev, ''), v_org::text, v_at::text, 'A. Alt', 'department', '', v_new::text), 'sha256'), 'hex'), 1);
  end loop;
end $$;
reset timezone;
insert into public.departments (org_id, code, name) values (:ORG_L, 'NEU', 'Neue Abteilung');   -- Format 2, hängt an den alten Einträgen
select public.t_ok((select prev_hash = (select hash from public.master_data_log where org_id = :ORG_L and hash_v = 1 order by id desc limit 1)
  from public.master_data_log where org_id = :ORG_L and hash_v = 2 order by id limit 1), 'Format 2 setzt die Kette der alten Einträge fort');
set timezone = 'America/New_York';
select public.t_ok((select ok and legacy = 2 and entries = 3 from public.master_data_verify(:ORG_L)), 'alte Einträge unter fremder Zeitzone gültig');
reset timezone;
select id as l1 from public.master_data_log where org_id = :ORG_L and hash_v = 1 order by id limit 1 \gset
alter table public.master_data_log disable trigger master_data_log_immutable;
update public.master_data_log set by_name = 'Manipuliert' where id = :l1;
alter table public.master_data_log enable trigger master_data_log_immutable;
select public.t_ok((select not ok and broken_at = :l1 from public.master_data_verify(:ORG_L)), 'Manipulation an altem Eintrag erkannt');
alter table public.master_data_log disable trigger master_data_log_immutable;
update public.master_data_log set by_name = 'A. Alt' where id = :l1;
select id as l2 from public.master_data_log where org_id = :ORG_L and hash_v = 2 order by id limit 1 \gset
update public.master_data_log set by_user = '00000000-0000-0000-0000-0000000000a1' where id = :l2;
alter table public.master_data_log enable trigger master_data_log_immutable;
select public.t_ok((select not ok and broken_at = :l2 from public.master_data_verify(:ORG_L)), 'Format 2: auch by_user ist geschützt');
alter table public.master_data_log disable trigger master_data_log_immutable;
update public.master_data_log set by_user = null where id = :l2;
alter table public.master_data_log enable trigger master_data_log_immutable;
select public.t_ok((select ok from public.master_data_verify(:ORG_L)), 'nach Rücknahme wieder gültig');

select public.t_ok(not exists (select 1 from public.master_data_log where by_name = 'Gefälscht'), 'kein gefälschter Name im Protokoll');
select public.t_ok(not exists (
  select 1 from (select created_by, updated_by from public.departments union all select created_by, updated_by from public.storage_locations
                 union all select created_by, updated_by from public.shifts union all select '', updated_by from public.org_settings
                 union all select created_by, updated_by from public.picklist_items union all select created_by, updated_by from public.product_groups
                 union all select created_by, updated_by from public.products union all select created_by, updated_by from public.product_variants) t
  where 'Gefälscht' in (created_by, updated_by)), 'kein gefälschter Name in den Stammdaten');

drop view public.t_last_log;
select 'Alle Tests bestanden (1c)';
