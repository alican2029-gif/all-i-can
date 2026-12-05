-- Verhaltenstests AP 5k (Videos an Anleitungsschritten und Anlagen). Läuft nach C5j.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_MELD  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LESE  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
select id as org_b from public.organizations where slug = 'beispiel-werk' \gset
\set ORG_A '''':org_a''''
\set V1 '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''
\set V2 '''cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc'''
grant select, insert on storage.objects to authenticated;
select public.t_ok((select not public and file_size_limit = 52428800 and 'video/mp4' = any (allowed_mime_types) from storage.buckets where id = 'videos'), 'privater Bucket „videos“ mit 50 MB');

-- ---------- 1. Hochladen und eintragen ----------
:AS_MELD
select public.t_err($$insert into storage.objects (bucket_id, name) values ('videos', '$$ || :'org_a' || '/' || :V1 || $$')$$, 'row-level|policy', 'Melder lädt kein Video hoch');
:AS_BEAR
select public.t_err($$insert into storage.objects (bucket_id, name) values ('videos', '$$ || :'org_b' || '/' || :V1 || $$')$$, 'row-level|policy', 'kein Upload in fremde Firma');
select public.t_err($$insert into storage.objects (bucket_id, name) values ('videos', '$$ || :'org_a' || $$/clip.mp4')$$, 'row-level|policy', 'nur SHA-256 als Dateiname');
select public.t_err($$select public.video_register('$$ || :'org_a' || $$', 'vid:t5k1', $$ || quote_literal(:V1) || $$, 1000, 'video/mp4', 20, 'Rüsten')$$, 'nicht im Speicher', 'ohne Objekt kein Eintrag');
insert into storage.objects (bucket_id, name) values ('videos', :'org_a' || '/' || :V1), ('videos', :'org_a' || '/' || :V2);
select public.t_err($$select public.video_register('$$ || :'org_a' || $$', 'vid:t5k1', $$ || quote_literal(:V1) || $$, 1000, 'video/avi', 20, '')$$, 'MP4, WebM oder MOV', 'nur MP4/WebM/MOV');
select public.t_err($$select public.video_register('$$ || :'org_a' || $$', 'vid:t5k1', $$ || quote_literal(:V1) || $$, 60000000, 'video/mp4', 20, '')$$, '50 MB', 'höchstens 50 MB');
select public.t_err($$select public.video_register('$$ || :'org_a' || $$', 'vid:t5k1', $$ || quote_literal(:V1) || $$, 1000, 'video/mp4', 95, '')$$, '90 Sekunden', 'höchstens 90 s');
select public.t_err($$select public.video_register('$$ || :'org_a' || $$', 'dok:x', $$ || quote_literal(:V1) || $$, 1000, 'video/mp4', 20, '')$$, 'Video-Schlüssel', 'Schlüssel vid:…');
select public.t_ok((public.video_register(:ORG_A, 'vid:t5k1', :V1, 1000, 'video/mp4', 42.37, 'Werkzeug wechseln')).duration_s = 42.4, 'Video eingetragen (Dauer auf 0,1 s)');
select public.t_ok((public.video_register(:ORG_A, 'vid:t5k1', :V1, 1000, 'video/mp4', 42.4, '')).title = 'Werkzeug wechseln', 'gleicher Inhalt erneut: ok');
select public.t_err($$select public.video_register('$$ || :'org_a' || $$', 'vid:t5k1', $$ || quote_literal(:V2) || $$, 1000, 'video/mp4', 20, '')$$, 'anderen Inhalt', 'Schlüssel zeigt immer auf denselben Inhalt');
select public.video_register(:ORG_A, 'vid:t5k2', :V2, 2000, 'video/webm', 12, 'Kurz') as x \gset
select public.t_err($$insert into public.video_objects (org_id, video_key, sha256, size, mime, duration_s) values ('$$ || :'org_a' || $$', 'vid:x', $$ || quote_literal(:V1) || $$, 1, 'video/mp4', 1)$$, 'permission denied', 'kein direktes Eintragen');
:AS_MELD
select public.t_err($$select public.video_register('$$ || :'org_a' || $$', 'vid:t5k9', $$ || quote_literal(:V1) || $$, 1000, 'video/mp4', 20, '')$$, 'Bearbeiter', 'Melder trägt kein Video ein');
select public.t_ok((select count(*) = 2 from public.video_objects where video_key like 'vid:t5k%'), 'Mitglieder sehen die Zuordnung');

-- ---------- 2. Video am Anleitungsschritt, Siegel ----------
:OP
select public.t_ok(public.dok_guide_video_error('{"steps":[{"id":"s1","title":"A","level":"info","video":{"key":"vid:x","sha256":"x","durationS":5}}]}') like '%Prüfsumme%', 'Video ohne SHA-256 abgelehnt');
select public.t_ok(public.dok_guide_video_error(('{"steps":[{"id":"s1","title":"A","level":"info","video":{"key":"vid:x","sha256":' || to_json(:V1::text) || ',"durationS":120}}]}')::jsonb) like '%90 Sekunden%', 'Video über 90 s abgelehnt');
-- Siegel ohne Video unverändert (8 Elemente je Schritt), mit Video zusätzlich nur die Prüfsumme
select public.t_ok(jsonb_array_length(public.dok_guide_part('{"steps":[{"id":"s1","title":"A","level":"info"}]}')->'steps'->0) = 8, 'Schritt ohne Video: Siegel wie bisher');
select public.t_ok(public.dok_guide_part(('{"steps":[{"id":"s1","title":"A","level":"info","video":{"key":"vid:t5k1","sha256":' || to_json(:V1::text) || ',"durationS":42.4,"title":"Werkzeug wechseln","name":"clip.mp4","size":1000}}]}')::jsonb)->'steps'->0->>8 = :V1
                   and jsonb_array_length(public.dok_guide_part(('{"steps":[{"id":"s1","title":"A","level":"info","video":{"key":"vid:t5k1","sha256":' || to_json(:V1::text) || ',"durationS":42.4}}]}')::jsonb)->'steps'->0) = 9,
  'Schritt mit Video: nur die Prüfsumme kommt ins Siegel');
:AS_BEAR
insert into public.documents (org_id, kind, title, mode, owner) values (:ORG_A, 'AA', 'Test 5k Werkzeug wechseln', 'anleitung', 'B. Muster') returning id as d1 \gset
insert into public.document_revisions (org_id, document_id, rev, guide) values (:ORG_A, :'d1', 1, '{"workplaceId":null,"machine":"","article":"","psa":[],"tools":[],"minutes":null,"steps":[{"id":"s1","title":"Werkzeug lösen","hint":"","level":"info","pictos":[],"photo":null,"photoW":0,"photoH":0,"marks":[],"confirm":false}]}') returning id as r1 \gset
select public.t_err($$update public.document_revisions set guide = jsonb_set(guide, '{steps,0,video}', '{"key":"vid:fremd","sha256":"$$ || :V1 || $$","durationS":42.4}') where id = '$$ || :'r1' || $$'$$, 'nicht im Video-Speicher', 'unbekanntes Video abgelehnt');
select public.t_err($$update public.document_revisions set guide = jsonb_set(guide, '{steps,0,video}', '{"key":"vid:t5k1","sha256":"$$ || :V2 || $$","durationS":42.4}') where id = '$$ || :'r1' || $$'$$, 'nicht im Video-Speicher', 'falsche Prüfsumme abgelehnt');
update public.document_revisions set guide = jsonb_set(guide, '{steps,0,video}', ('{"key":"vid:t5k1","sha256":"' || :V1 || '","durationS":42.4,"title":"Werkzeug wechseln","name":"clip.mp4","type":"video/mp4","size":1000}')::jsonb) where id = :'r1';
select public.t_ok((select guide->'steps'->0->'video'->>'sha256' = :V1 from public.document_revisions where id = :'r1'), 'Video am Schritt gespeichert');
:OP

-- ---------- 3. Videos an Anlagen ----------
select id as an from public.assets where org_id = :ORG_A and active order by nr limit 1 \gset
:AS_MELD
select public.t_err($$select public.asset_video_add('$$ || :'an' || $$', 'vid:t5k1', 'Rüsten')$$, 'keine Berechtigung', 'Melder hängt kein Video an');
:AS_BEAR
select public.t_err($$select public.asset_video_add('$$ || :'an' || $$', 'vid:fehlt', 'Rüsten')$$, 'nicht im Video-Speicher', 'unbekanntes Video abgelehnt');
select public.t_err($$select public.asset_video_add('$$ || :'an' || $$', 'vid:t5k1', ' ')$$, 'Titel fehlt', 'Titel Pflicht');
select (public.asset_video_add(:'an', 'vid:t5k1', 'Werkzeug wechseln')).id as av \gset
select public.t_ok((select duration_s = 42.4 and sha256 = :V1 and by_name <> '' and active from public.asset_videos where id = :'av'), 'Video an der Anlage (Dauer, Prüfsumme, Name vom Server)');
select public.t_ok((select count(*) = 1 from public.asset_events where asset_id = :'an' and text like 'Video hinzugefügt: Werkzeug wechseln (42.4 s)%'), 'Eintrag in der Anlagen-Historie');
select public.t_err($$update public.asset_videos set title = 'x' where id = '$$ || :'av' || $$'$$, 'permission denied', 'kein direktes Ändern');
select public.t_ok(not (public.asset_video_retire(:'av')).active, 'ungültig gesetzt');
select public.t_err($$select public.asset_video_retire('$$ || :'av' || $$')$$, 'bereits ungültig', 'nur einmal');
:AS_LESE
select public.t_ok((select count(*) = 1 from public.asset_videos where id = :'av'), 'Leser sieht Videos der Anlagen');
:OP
select public.t_ok((select count(*) >= 2 from public.audit_log where org_id = :ORG_A and entity_type = 'asset' and entity_id = :'av'), 'Audit-Trail: hinzugefügt und ungültig gesetzt');
select public.t_err($$delete from public.asset_videos where id = '$$ || :'av' || $$'$$, 'Löschen ist nicht erlaubt', 'kein Löschen (Anlagen-Video)');
select public.t_err($$delete from public.video_objects where video_key = 'vid:t5k1'$$, 'Löschen ist nicht erlaubt', 'kein Löschen (Video-Zuordnung)');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (5k)';
