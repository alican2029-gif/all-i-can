-- Verhaltenstests AP B1 (Checklisten-Editor). Läuft nach D1.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_MELD  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LESE  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
\set I1 '''[{"id":"p1","text":"Ist der Arbeitsplatz sauber?","hint":"","type":"ok_nok","unit":"","min":null,"max":null,"layers":[1,2],"picto":"","critical":false,"photoOnNok":false}]'''
\set I2 '''[{"id":"p1","text":"Ist der Arbeitsplatz sauber?","hint":"Boden und Tisch","type":"ok_nok","unit":"","min":null,"max":null,"layers":[1,2],"picto":"","critical":true,"photoOnNok":true}]'''

select public.t_ok(public.checklist_items_error(:I1::jsonb, 'lpa') is null, 'gültige Punkte');
select public.t_ok(public.checklist_items_error(jsonb_set(:I1::jsonb, '{0,layers}', '[]'), 'lpa') like '%Layer%', 'LPA braucht einen Layer');
select public.t_ok(public.checklist_items_error(jsonb_set(:I1::jsonb, '{0,min}', '1'), 'lpa') like '%Messwerten%', 'Grenzen nur bei Messwerten');
select public.t_ok(public.checklist_items_error(:I1::jsonb || :I1::jsonb, 'lpa') like '%doppelt%', 'Kennung doppelt');

-- ---------- Entwurf ----------
:AS_MELD
select public.t_err($$insert into public.checklists (org_id, kind, title) values ('$$ || :'org_a' || $$', 'lpa', 'Melder-Liste')$$, 'row-level|policy', 'Melder legt keine Checkliste an');
:AS_LESE
select public.t_err($$insert into public.checklists (org_id, kind, title) values ('$$ || :'org_a' || $$', 'lpa', 'Leser-Liste')$$, 'row-level|policy|Keine Berechtigung', 'Leser legt keine Checkliste an');
:AS_BEAR
insert into public.checklists (org_id, kind, title, draft_items, nr, current_version) values (:ORG_A, 'lpa', 'T-B1 LPA Montage', :I1::jsonb, 'X-9', 7) returning id as c1 \gset
select public.t_ok((select nr ~ '^CL-[0-9]{3}$' and current_version = 0 and active and created_by <> '' from public.checklists where id = :'c1'), 'Nummer und Stand kommen vom Server');
select public.t_err($$update public.checklists set active = false where id = '$$ || :'c1' || $$'$$, 'vorgesehenen Funktionen', 'Deaktivieren nicht direkt');
select public.t_err($$update public.checklists set kind = 'allgemein' where id = '$$ || :'c1' || $$'$$, 'sind fest', 'Art bleibt fest');
select public.t_err($$update public.checklists set draft_items = '[{"id":"p1"}]' where id = '$$ || :'c1' || $$'$$, 'checklists_items_ok', 'ungültiger Entwurf abgelehnt');
select public.t_err($$select public.checklist_release('$$ || :'c1' || $$')$$, 'Freigeben erst ab', 'Bearbeiter gibt nicht frei');
select public.t_err($$insert into public.checklist_versions (org_id, checklist_id, version, title, kind, items, released_by, hash) values ('$$ || :'org_a' || $$', '$$ || :'c1' || $$', 1, 'x', 'lpa', '[]', 'x', repeat('a', 64))$$, 'permission denied', 'Version nicht direkt anlegbar');
select public.t_err($$delete from public.checklists where id = '$$ || :'c1' || $$'$$, 'permission denied', 'nie löschen');

-- ---------- Freigabe ----------
:AS_HOST
select (public.checklist_release(:'c1')).id as v1 \gset
select public.t_ok((select current_version = 1 and current_version_id = :'v1' from public.checklists where id = :'c1'), 'Version 1 freigegeben');
select public.t_ok(public.checklist_verify(:'v1'), 'Prüfsumme stimmt');
set timezone = 'Asia/Tokyo';
select public.t_ok(public.checklist_verify(:'v1'), 'Prüfsumme unabhängig von der Zeitzone');
reset timezone;
select public.t_err($$select public.checklist_release('$$ || :'c1' || $$', 'nochmal')$$, 'Keine Änderung', 'ohne Änderung keine neue Version');
:AS_BEAR
update public.checklists set draft_items = :I2::jsonb where id = :'c1';
:AS_HOST
select public.t_err($$select public.checklist_release('$$ || :'c1' || $$', '')$$, 'was sich geändert', 'Änderungshinweis Pflicht ab Version 2');
select (public.checklist_release(:'c1', 'Frage als kritisch markiert')).version as ver \gset
select public.t_ok(:ver = 2 and (select items->0->>'critical' = 'false' from public.checklist_versions where id = :'v1'), 'alte Version bleibt unverändert');
:OP
select public.t_err($$update public.checklist_versions set title = 'x' where id = '$$ || :'v1' || $$'$$, '.', 'Version unveränderlich, auch für den Betreiber ohne RPC');

-- ---------- Sichtbarkeit, Deaktivieren, Audit ----------
:AS_LESE
select public.t_ok((select count(*) = 2 from public.checklist_versions where checklist_id = :'c1'), 'Leser sieht Versionen');
:AS_MELD
select public.t_ok((select count(*) = 0 from public.checklists where id = :'c1'), 'Melder sieht den Editor nicht');
:AS_HOST
select public.t_err($$select public.checklist_set_active('$$ || :'c1' || $$', false, '')$$, 'Begründung', 'Deaktivieren nur mit Begründung');
select public.t_ok(not (public.checklist_set_active(:'c1', false, 'Ersetzt')).active, 'deaktiviert');
:AS_BEAR
select public.t_err($$update public.checklists set title = 'Neu' where id = '$$ || :'c1' || $$'$$, 'deaktiviert', 'deaktivierte Liste ist gesperrt');
select public.t_ok((select count(*) = 5 from public.audit_log where entity_type = 'checklist' and entity_id = :'c1'), 'Audit: angelegt, v1, Entwurf, v2, deaktiviert');
:OP
select public.t_ok(not has_table_privilege('anon', 'public.checklists', 'select') and not has_table_privilege('anon', 'public.checklist_versions', 'select'), 'anon ohne Zugriff auf Tabellen');
select public.t_ok(not has_function_privilege('anon', 'public.checklist_release(uuid, text)', 'execute') and not has_function_privilege('anon', 'public.checklist_set_active(uuid, boolean, text)', 'execute'), 'anon ohne EXECUTE');
\echo 'Alle Tests bestanden (AP B1)'
