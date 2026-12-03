-- Verhaltenstests AP 1j (Dateien im Storage). Läuft nach 10_core … 90_dokumente in derselben Datenbank.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEGR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'

:OP
-- In Supabase haben die App-Rollen diese Rechte am Storage schon; die Nachbildung braucht sie ausdrücklich
grant select, insert, update, delete on storage.objects to authenticated;
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
select id as org_b from public.organizations where slug = 'beispiel-werk' \gset
\set ORG_A '''':org_a''''
\set ORG_B '''':org_b''''
select encode(extensions.digest('Testinhalt 1j', 'sha256'), 'hex') as sha1 \gset
select encode(extensions.digest('Zweiter Inhalt', 'sha256'), 'hex') as sha2 \gset
select public.t_ok((select not public and file_size_limit = 26214400 from storage.buckets where id = 'files'), 'Bucket files privat, 25 MB');

-- =====================================================================================================
-- 1. Hochladen: Pfad <org>/<sha256>, Rechte
-- =====================================================================================================
:AS_LES
select public.t_err($$insert into storage.objects (bucket_id, name) values ('files', '$$ || :'org_a' || '/' || :'sha1' || $$')$$, 'row-level|policy', 'Leser lädt nichts hoch');
:AS_BEGR
insert into storage.objects (bucket_id, name) values ('files', :'org_a' || '/' || :'sha1');
select public.t_ok(true, 'Melder lädt hoch (Prüfkarten-Fotos, Prüfergebnisse)');
select public.t_err($$insert into storage.objects (bucket_id, name) values ('files', '$$ || :'org_a' || $$/bild.jpg')$$, 'row-level|policy', 'nur SHA-256 als Dateiname');
select public.t_err($$insert into storage.objects (bucket_id, name) values ('files', '$$ || :'org_b' || '/' || :'sha2' || $$')$$, 'row-level|policy', 'kein Upload in fremde Firma');
update storage.objects set name = '' where bucket_id = 'files';
delete from storage.objects where bucket_id = 'files';
:OP
select public.t_ok((select count(*) from storage.objects where bucket_id = 'files' and name = :'org_a' || '/' || :'sha1') = 1, 'Objekt weder geändert noch gelöscht (keine Policy)');

-- =====================================================================================================
-- 2. Zuordnung über file_register
-- =====================================================================================================
:AS_BEGR
select public.t_err($$select public.file_register('$$ || :'org_a' || $$', 'dok:x1', '$$ || :'sha2' || $$', 10, 'image/jpeg')$$, 'nicht im Speicher', 'ohne Objekt keine Zuordnung');
select public.t_err($$select public.file_register('$$ || :'org_a' || $$', 'dok:x1', 'abc', 10, '')$$, 'Prüfsumme', 'ungültige Prüfsumme abgelehnt');
select public.t_err($$select public.file_register('$$ || :'org_a' || $$', 'dok/../x', '$$ || :'sha1' || $$', 10, '')$$, 'Schlüssel', 'ungültiger Schlüssel abgelehnt');
select (public.file_register(:ORG_A, 'dok:x1', :'sha1', 13, 'image/jpeg')).created_by as fby \gset
select public.t_ok(:'fby' <> '', 'Zuordnung mit Namen vom Server');
select public.t_ok((public.file_register(:ORG_A, 'dok:x1', :'sha1', 13, 'image/jpeg')).file_key = 'dok:x1', 'wiederholter Upload derselben Datei ok');
select public.t_ok((public.file_register(:ORG_A, 'dok:x2', :'sha1', 13, 'image/jpeg')).sha256 = :'sha1', 'gleicher Inhalt unter zweitem Schlüssel (liegt nur einmal)');
select public.t_err($$select public.file_register('$$ || :'org_a' || $$', 'dok:x1', '$$ || :'sha2' || $$', 14, '')$$, 'anderen Inhalt|nicht im Speicher', 'Schlüssel zeigt für immer auf denselben Inhalt');
select public.t_err($$insert into public.file_objects (org_id, file_key, sha256, size) values ('$$ || :'org_a' || $$', 'dok:y', '$$ || :'sha1' || $$', 1)$$, 'permission|vorgesehene|policy', 'Zuordnung nur über RPC');
select public.t_err($$select public.file_register('$$ || :'org_b' || $$', 'dok:x1', '$$ || :'sha1' || $$', 13, '')$$, 'Berechtigung', 'fremde Firma abgelehnt');
:AS_LES
select public.t_ok((select count(*) from public.file_objects) = 2, 'Leser sieht die Zuordnungen seiner Firma');
select public.t_err($$select public.file_register('$$ || :'org_a' || $$', 'dok:z', '$$ || :'sha1' || $$', 13, '')$$, 'Berechtigung', 'Leser trägt nichts ein');
:OP
select public.t_err($$delete from public.file_objects$$, '.', 'Zuordnungen nicht löschbar');
select 'Alle Tests bestanden (1j)';
