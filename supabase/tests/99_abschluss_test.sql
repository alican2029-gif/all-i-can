-- Verhaltenstests AP 1k (Abschluss): Fotos der Fehlermeldungen im Datei-Speicher, Demo-Daten aller Fachbereiche,
-- RLS-/Löschschutz-Gesamttest über alle Tabellen. Läuft nach 10–95 in derselben Datenbank
-- (Firmen muster-fertigung, beispiel-werk – deaktiviert –, neue-firma aus 20_anbindung). Bricht beim ersten Fehler ab.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_ADMIN 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEGR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'
\set AS_NEU   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', ''{"role":"anon"}'', false); set role anon;'
\set AS_SVC   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
select id as org_n from public.organizations where slug = 'neue-firma' \gset
\set ORG_A '''':org_a''''
\set ORG_N '''':org_n''''
select '\xffd8ffe000104a46494600'::bytea || convert_to(repeat('Foto 1k ', 40), 'UTF8') as img1 \gset
select 'data:image/jpeg;base64,' || encode(:'img1'::bytea, 'base64') as photo1, encode(sha256(:'img1'::bytea), 'hex') as sha1, octet_length(:'img1'::bytea) as len1 \gset
select '\xffd8ffe000104a46494600'::bytea || convert_to(repeat('Neues Foto 1k ', 30), 'UTF8') as img2 \gset
select encode(sha256(:'img2'::bytea), 'hex') as sha2, octet_length(:'img2'::bytea) as len2 \gset

-- =====================================================================================================
-- 1. Fotos der Fehlermeldungen im Datei-Speicher
-- =====================================================================================================
:AS_BEGR
insert into public.defects (org_id, error_type, location, description) values (:ORG_A, 'Kratzer', 'Montage', 'Test 1k Foto-Umzug') returning id as d1 \gset
insert into public.defect_photos (org_id, defect_id, data_url) values (:ORG_A, :'d1', :'photo1') returning id as ph1 \gset
select 'defect-photo:' || :'ph1' as key1 \gset
-- Altbestand: Inhalt hochladen, Schlüssel eintragen, Foto umziehen
insert into storage.objects (bucket_id, name) values ('files', :'org_a' || '/' || :'sha1');
select (public.file_register(:ORG_A, :'key1', :'sha1', :len1, 'image/jpeg')).sha256 = :'sha1' as ok \gset
:AS_LES
select public.t_err($$select public.defect_photo_move('$$ || :'ph1' || $$', '$$ || :'key1' || $$')$$, 'Berechtigung', 'Leser zieht kein Foto um');
:AS_BEGR
select public.t_err($$update public.defect_photos set data_url = null, file_key = '$$ || :'key1' || $$' where id = '$$ || :'ph1' || $$'$$, 'unveränderlich', 'Speicherort nicht direkt änderbar');
select public.t_ok((public.defect_photo_move(:'ph1', :'key1')).file_key = :'key1', 'defect_photo_move: Foto im Datei-Speicher');
:OP
select public.t_ok((select data_url is null and file_key = :'key1' and sha256 = :'sha1' and size_bytes = :len1 and active from public.defect_photos where id = :'ph1'),
  'Umzug: Bilddaten aus der Tabelle entfernt, Prüfsumme und Größe unverändert');
select public.t_ok((select text like 'Foto in den Datei-Speicher übernommen (SHA-256 ' || left(:'sha1', 16) || '%' from public.audit_log
                     where org_id = :ORG_A and entity_id = :'d1' order by id desc limit 1), 'Umzug im Audit-Trail der Meldung');
:AS_BEGR
select public.t_ok((public.defect_photo_move(:'ph1', :'key1')).file_key = :'key1', 'zweiter Umzug (anderes Gerät) ändert nichts');
-- anderer Inhalt unter demselben Muster → abgelehnt
insert into public.defect_photos (org_id, defect_id, data_url) values (:ORG_A, :'d1', 'data:image/jpeg;base64,' || encode(:'img2'::bytea, 'base64')) returning id as ph2 \gset
select public.t_err($$select public.defect_photo_move('$$ || :'ph2' || $$', '$$ || :'key1' || $$')$$, 'weicht ab', 'Umzug nur bei gleicher Prüfsumme');
select public.t_err($$select public.defect_photo_move('$$ || :'ph2' || $$', 'defect-photo:00000000-0000-4000-8000-000000000000')$$, 'nicht im Datei-Speicher', 'Umzug ohne hochgeladene Datei abgelehnt');
-- neues Foto direkt aus dem Datei-Speicher
select gen_random_uuid() as ph3 \gset
select 'defect-photo:' || :'ph3' as key3 \gset
select public.t_err($$insert into public.defect_photos (id, org_id, defect_id, file_key) values ('$$ || :'ph3' || $$', '$$ || :'org_a' || $$', '$$ || :'d1' || $$', '$$ || :'key3' || $$')$$,
  'nicht im Datei-Speicher', 'Foto-Verweis ohne Datei abgelehnt');
insert into storage.objects (bucket_id, name) values ('files', :'org_a' || '/' || :'sha2');
select (public.file_register(:ORG_A, :'key3', :'sha2', :len2, 'image/jpeg')).id is not null as ok \gset
insert into public.defect_photos (id, org_id, defect_id, file_key, sha256, size_bytes) values (:'ph3', :ORG_A, :'d1', :'key3', 'gefälscht', 1);
:OP
select public.t_ok((select data_url is null and sha256 = :'sha2' and size_bytes = :len2 and mime = 'image/jpeg' from public.defect_photos where id = :'ph3'),
  'neues Foto: Prüfsumme, Größe und Typ vom Server (aus file_objects)');
select public.t_err($$insert into public.defect_photos (org_id, defect_id, data_url, file_key) values ('$$ || :'org_a' || $$', '$$ || :'d1' || $$', '$$ || :'photo1' || $$', '$$ || :'key1' || $$')$$,
  'defect_photos_source|unique|duplicate', 'Foto entweder Bilddaten oder Datei-Verweis');
:AS_BEGR
select public.t_ok((select count(*) from public.defect_photos where defect_id = :'d1' and active) = 3, 'Melder sieht seine drei Fotos');
update public.defect_photos set active = false where id = :'ph3';
select public.t_ok((select count(*) from public.defect_photos where defect_id = :'d1' and active) = 2, 'Foto aus dem Speicher entfernen = nur deaktivieren');

-- =====================================================================================================
-- 2. Demo-Daten aller Fachbereiche (Firma „neue-firma“ aus 20_anbindung, Artikelstamm schon eingespielt)
-- =====================================================================================================
\set RULES '''[{"cat":"A","phase":"muster","scenario":"Neues Bauteil","dept":"QS","suffix":"MP","flow":"standard","keepHook":false,"dueDays":5,"note":""},{"cat":"X","phase":"serie","scenario":"Serie","dept":null,"suffix":null,"flow":"keine","keepHook":false,"dueDays":0,"note":"Keine Prüfung"}]'''
\set NORMS '''[{"seedKey":"iso2768-m-lin","code":"ISO 2768","cls":"m","title":"ISO 2768-1 · Klasse m – Längenmaße","kind":"linear","lookup":"nennmass","crit2Label":"","rows":[{"id":"r1","from":0.5,"to":3,"plus":0.1,"minus":-0.1}],"note":"","source":"ISO 2768-1","active":true}]'''
:AS_NEU
select public.t_err($$select public.demo_seed_content('$$ || :'org_n' || $$')$$, 'permission denied|Betreiber', 'Demo-Daten nicht für den Host');
select public.picklist_init(:ORG_N, '{"qualiKategorien":[{"id":"qualiKategorien:sicherheit","label":"Sicherheit"}],"risikoKategorien":[{"id":"risikoKategorien:prozess","label":"Prozess"}]}', 'N. Neu') is not null as ok \gset
:AS_SVC
select public.demo_seed_content(:ORG_N, jsonb_build_object('rules', :RULES::jsonb, 'norms', :NORMS::jsonb)) as demo \gset
select public.t_ok((select count(*) from jsonb_object_keys(:'demo'::jsonb) k where k <> 'skipped') = 15 and not (:'demo'::jsonb->>'skipped')::boolean,
  'Demo-Daten: alle 15 Fachbereiche befüllt (' || :'demo' || ')');
select public.t_ok(auth.uid() is null and auth.role() = 'service_role' and coalesce(current_setting('allican.setup_org', true), '') = '', 'Anmeldung und Einrichtungs-Modus nach dem Aufruf wie vorher');
select public.t_ok((public.demo_seed_content(:ORG_N, '{}')->>'skipped')::boolean, 'zweiter Lauf ändert nichts');
:OP
select public.t_ok((select count(*) from public.defects where org_id = :ORG_N) = 4 and (select count(*) from public.analyses where org_id = :ORG_N) = 2
               and (select count(*) from public.reports_8d where org_id = :ORG_N) = 1 and (select count(*) from public.measures where org_id = :ORG_N) = 5,
  'Fehlermeldungen, Analysen, 8D und Maßnahmen');
select public.t_ok((select status from public.defects where org_id = :ORG_N and description like 'Grat%') = 'freigegeben'
               and (select status from public.defects where org_id = :ORG_N and description like 'Lochabstand%') = 'in_arbeit', 'Abläufe der Meldungen über die RPCs');
select public.t_ok((select count(*) from public.employees where org_id = :ORG_N) = 4 and (select count(*) from public.training_sessions where org_id = :ORG_N) = 2
               and (select count(*) from public.assets where org_id = :ORG_N) = 4 and (select count(*) from public.risks where org_id = :ORG_N) = 3,
  'Schulungen, Anlagen, Risiken');
select public.t_ok((select count(*) from public.routing_rules where org_id = :ORG_N) = 2 and (select count(*) from public.inspection_orders where org_id = :ORG_N) = 2
               and (select stage from public.inspection_orders where org_id = :ORG_N and article like 'Hitzeschutz%') = 'eingegangen'
               and (select count(*) from public.protocol_rows where org_id = :ORG_N) = 3, 'Prüfregeln aus der App, Prüfaufträge, Maßprotokoll');
select public.t_ok((select count(*) from public.documents where org_id = :ORG_N) = 3
               and (select count(*) from public.document_revisions where org_id = :ORG_N and status = 'gueltig' and self_approved) = 2, 'Dokumente: zwei gültige Fassungen, ein Entwurf');
:AS_NEU
select public.t_ok((select count(*) = 2 and bool_and(ok) from public.dokumente_verify(:ORG_N)), 'Siegel der Demo-Dokumente gültig (Formel der App)');
:OP
select public.t_ok((select status from public.audits where org_id = :ORG_N and kind = 'prozess') = 'durchfuehrung'
               and (select count(*) from public.audit_findings where org_id = :ORG_N and measure_id is not null) = 1, 'Audit in Durchführung mit Feststellung und Maßnahme');
select public.t_ok((select count(*) from public.projects where org_id = :ORG_N) = 2 and (select count(*) from public.fmea_rows where org_id = :ORG_N) = 3
               and (select count(*) from public.deliveries where org_id = :ORG_N) = 3, 'Projekte, FMEA, Liefermengen');
select public.t_ok(not exists (select 1 from public.defects where org_id = :ORG_N and created_by <> 'Demo-Daten')
               and not exists (select 1 from public.documents where org_id = :ORG_N and created_by <> 'Demo-Daten')
               and exists (select 1 from public.audit_log where org_id = :ORG_N and by_name = 'Demo-Daten'), 'Name „Demo-Daten“ in Datensätzen und Audit-Trail');
select public.t_ok((select ok from public.audit_verify(:ORG_N)), 'Audit-Kette der Demo-Firma intakt');
:AS_NEU
select public.t_ok((select count(*) from public.defects) = 4 and (select count(*) from public.documents) = 3, 'Host der Demo-Firma sieht die Demo-Daten');

-- =====================================================================================================
-- 3. RLS-/Löschschutz-Gesamttest über alle Tabellen
-- =====================================================================================================
:OP
create temp table t_tables as
  select c.relname::text as rel, exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped) as has_org
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and c.relname not like 't\_%';
grant select on t_tables to authenticated, anon;
select public.t_ok(not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                               where n.nspname = 'public' and c.relkind = 'r' and c.relname not like 't\_%' and not c.relrowsecurity),
  'RLS auf allen Tabellen aktiv (' || (select count(*) from t_tables) || ' Tabellen)');
select public.t_ok(not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                                 cross join (values ('anon'), ('authenticated'), ('service_role')) r(rol) cross join (values ('DELETE'), ('TRUNCATE')) x(p)
                               where n.nspname = 'public' and c.relkind in ('r', 'v', 'm') and has_table_privilege(r.rol, c.oid, x.p)),
  'keine App-Rolle darf löschen oder leeren (Tabellen und Sichten)');
select public.t_ok(not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                               where n.nspname = 'public' and c.relkind in ('r', 'v', 'm') and c.relname not like 't\_%' and has_table_privilege('anon', c.oid, 'SELECT')),
  'nicht angemeldet: kein Lesezugriff auf irgendeine Tabelle oder Sicht');
select public.t_ok(not exists (select 1 from t_tables t join pg_class c on c.relname = t.rel and c.relnamespace = 'public'::regnamespace
                               where t.has_org and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal and (g.tgtype & 9) = 9)),
  'Lösch-Schutz (Trigger) auf allen Firmen-Tabellen');
select public.t_ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                               where n.nspname = 'public' and p.prosecdef and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) s where s like 'search_path=%')),
  'alle SECURITY-DEFINER-Funktionen mit festem search_path');
-- Löschen als Betreiber (Wartung) wird ebenfalls abgewiesen – Stichprobe je Firmen-Tabelle mit Inhalt
do $$
declare t record; n int := 0;
begin
  for t in select rel from t_tables where has_org loop
    begin
      execute format('delete from public.%I where ctid = (select ctid from public.%I limit 1)', t.rel, t.rel);
      get diagnostics n = row_count;
      if n > 0 then raise exception 'Löschen in % war möglich', t.rel; end if;
    exception when raise_exception then
      if sqlerrm like 'Löschen in % war möglich' then raise; end if;
    end;
  end loop;
end $$;
select public.t_ok(true, 'Löschen als Betreiber auf keiner Firmen-Tabelle möglich');
-- Mandantentrennung: jede Firmen-Tabelle zeigt nur Zeilen der eigenen Firma (Admin muster-fertigung, Host neue-firma)
create or replace function public.t_foreign_rows(p_own uuid) returns text language plpgsql as $$
declare t record; n bigint; v_bad text := '';
begin
  for t in select rel from t_tables where has_org loop
    begin
      execute format('select count(*) from public.%I where org_id is distinct from $1', t.rel) into n using p_own;
    exception when insufficient_privilege then n := 0;
    end;
    if n > 0 then v_bad := v_bad || t.rel || '=' || n || ' '; end if;
  end loop;
  return v_bad;
end $$;
grant execute on function public.t_foreign_rows(uuid) to authenticated, anon;
select public.t_ok((select count(distinct org_id) from public.defects) >= 2 and (select count(distinct org_id) from public.documents) >= 2, 'Testdaten in mehreren Firmen vorhanden');
:AS_ADMIN
select public.t_foreign_rows(:ORG_A) as bad_a \gset
select public.t_ok(:'bad_a' = '', 'Admin muster-fertigung sieht keine fremden Zeilen (' || :'bad_a' || ')');
:AS_NEU
select public.t_foreign_rows(:ORG_N) as bad_n \gset
select public.t_ok(:'bad_n' = '', 'Host neue-firma sieht keine fremden Zeilen (' || :'bad_n' || ')');
:AS_LES
select public.t_foreign_rows(:ORG_A) as bad_l \gset
select public.t_ok(:'bad_l' = '', 'Leser sieht keine fremden Zeilen');
:AS_ANON
select public.t_foreign_rows('00000000-0000-0000-0000-000000000000') as bad_x \gset
select public.t_ok(:'bad_x' = '', 'nicht angemeldet: keine Zeilen');

:OP
drop function public.t_foreign_rows(uuid);
select 'Alle Tests bestanden (1k)';
