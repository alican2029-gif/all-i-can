-- Verhaltenstests AP 5c (Bildanleitung: Inhaltsart 'anleitung', Prüfung, Siegel). Läuft nach C5b.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
select id as org_b from public.organizations where slug = 'beispiel-werk' \gset
\set ORG_A '''':org_a''''
select id as wp from public.workplaces where org_id = :ORG_A order by name limit 1 \gset
select id as wp_b from public.workplaces where org_id <> :ORG_A limit 1 \gset
\set SHA '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''

-- ---------- 1. Prüfregeln ----------
select public.t_ok(public.dok_guide_error(('{"steps":[]}')::jsonb) is null, 'leere Anleitung formal in Ordnung');
select public.t_ok(public.dok_guide_error(('{"steps":[{"id":"s1","title":"' || repeat('x', 61) || '","level":"info"}]}')::jsonb) like '%Titel höchstens 60%', 'Titel > 60 abgelehnt');
select public.t_ok(public.dok_guide_error(('{"steps":[{"id":"s1","title":"A","level":"info","pictos":["achtung","strom","heiss","quetsch"]}]}')::jsonb) like '%3 verschiedene%', 'mehr als 3 Piktogramme abgelehnt');
select public.t_ok(public.dok_guide_error(('{"steps":[{"id":"s1","title":"A","level":"info","pictos":["achtung","achtung"]}]}')::jsonb) like '%3 verschiedene%', 'doppeltes Piktogramm abgelehnt');
select public.t_ok(public.dok_guide_error(('{"steps":[{"id":"s1","title":"A","level":"info"},{"id":"s1","title":"B","level":"info"}]}')::jsonb) like '%doppelt%', 'doppelte Schritt-ID abgelehnt');
select public.t_ok(public.dok_guide_error(('{"steps":[{"id":"s1","title":"A","level":"info","photo":{"sha256":"x"}}]}')::jsonb) like '%Prüfsumme%', 'Foto ohne SHA-256 abgelehnt');
select public.t_ok(public.dok_guide_error(('{"steps":[{"id":"s1","title":"A","level":"info","marks":[{"typ":"pfeil","farbe":"gelb","x1":0,"y1":0,"x2":1,"y2":1}]}]}')::jsonb) like '%ohne Foto%', 'Markierung ohne Foto abgelehnt');
select public.t_ok(public.dok_guide_error(('{"steps":[{"id":"s1","title":"A","level":"info","photo":{"sha256":' || to_json(:SHA::text) || '},"marks":[{"typ":"pfeil","farbe":"gelb","x1":0,"y1":0,"x2":1.2,"y2":1}]}]}')::jsonb) like '%außerhalb%', 'Markierung außerhalb abgelehnt');
select public.t_ok(public.dok_guide_error(('{"steps":[],"psa":["taucherbrille"]}')::jsonb) like '%Schutzausrüstung%', 'unbekannte PSA abgelehnt');
select public.t_ok(public.dok_guide_error(('{"steps":[],"minutes":0}')::jsonb) like '%Dauer%', 'Dauer 0 abgelehnt');
select public.t_ok(public.dok_guide_error(('{"steps":[' || (select string_agg('{"id":"s' || g || '","title":"S","level":"info"}', ',') from generate_series(1, 41) g) || ']}')::jsonb) like '%40%', 'mehr als 40 Schritte abgelehnt');

-- ---------- 2. Dokument anlegen und bearbeiten ----------
:AS_BEAR
insert into public.documents (org_id, kind, title, mode, owner) values (:ORG_A, 'AA', 'Test 5c Biegeteil einlegen', 'anleitung', 'B. Muster') returning id as d1, nr as d1_nr \gset
\set G1 '''{"workplaceId":null,"machine":"Biegestation 1","article":"","psa":["handschuhe"],"tools":["Drehmomentschlüssel"],"minutes":5,"steps":[{"id":"s1","title":"Teil einlegen","hint":"","level":"info","pictos":[],"photo":{"id":"p1","name":"a.jpg","type":"image/jpeg","size":10,"sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},"photoW":800,"photoH":600,"marks":[{"id":"m1","typ":"pfeil","farbe":"gelb","x1":0.1,"y1":0.2,"x2":0.5,"y2":0.55}],"confirm":false},{"id":"s2","title":"Spannen","hint":"Quetschgefahr an der Spannbacke","level":"gefahr","pictos":["quetsch","handschuhe"],"photo":null,"photoW":0,"photoH":0,"marks":[],"confirm":true}]}'''
insert into public.document_revisions (org_id, document_id, rev, guide) values (:ORG_A, :'d1', 1, :G1) returning id as r1 \gset
select public.t_ok((select jsonb_array_length(guide->'steps') = 2 from public.document_revisions where id = :'r1'), 'Anleitung im Entwurf gespeichert');
select public.t_err($$update public.document_revisions set guide = '{"steps":[{"id":"s1","title":"A","level":"falsch"}]}' where id = '$$ || :'r1' || $$'$$, 'check', 'ungültige Anleitung abgelehnt');
select public.t_err($$update public.document_revisions set guide = jsonb_set(guide, '{workplaceId}', to_jsonb('$$ || :'wp_b' || $$'::text)) where id = '$$ || :'r1' || $$'$$, 'Arbeitsplatz', 'Arbeitsplatz einer anderen Firma abgelehnt');
update public.document_revisions set guide = jsonb_set(guide, '{workplaceId}', to_jsonb(:'wp'::text)) where id = :'r1';
select public.t_ok((select guide->>'workplaceId' = :'wp' from public.document_revisions where id = :'r1'), 'Arbeitsplatz der Firma gesetzt');
insert into public.documents (org_id, kind, title, mode, owner) values (:ORG_A, 'AA', 'Test 5c Textdokument', 'text', 'B. Muster') returning id as d2 \gset
select public.t_err($$insert into public.document_revisions (org_id, document_id, rev, guide) values ('$$ || :'org_a' || $$', '$$ || :'d2' || $$', 1, '{"steps":[]}')$$, 'nur bei der Inhaltsart', 'Anleitung bei anderer Inhaltsart abgelehnt');
select public.t_err($$update public.documents set mode = 'anleitung' where id = '$$ || :'d2' || $$'$$, 'fest', 'Inhaltsart fest');

-- ---------- 3. Einreichen, Freigabe mit Siegel ----------
select public.dok_submit(:'d1') \gset
select public.t_err($$update public.document_revisions set guide = jsonb_set(guide, '{minutes}', '7') where id = '$$ || :'r1' || $$'$$, 'nicht mehr änderbar', 'in Prüfung gesperrt');
:AS_FREI
select created_by as r1_by, public.dok_guide_part(guide)::text as part from public.document_revisions where id = :'r1' \gset
select '{"nr":' || to_json(:'d1_nr'::text)::text || ',"kind":"AA","title":"Test 5c Biegeteil einlegen","rev":1,"purpose":"","scope":"","steps":[],"body":"","related":"","flow":null,"guide":' || :'part' || ',"extVersion":"","file":null,"changeReason":"","createdBy":' || to_json(:'r1_by'::text)::text || '}' as body1 \gset
select replace(:'body1', '"Spannen"', '"Spannen!"') as bad1 \gset
select replace(:'body1', ',"guide":' || :'part', '') as bad2 \gset
select public.t_err($$select public.dok_approve('$$ || :'d1' || $$', '$$ || :'bad1' || $$')$$, 'Bildanleitung', 'Freigabe mit abweichender Anleitung abgelehnt');
select public.t_err($$select public.dok_approve('$$ || :'d1' || $$', '$$ || :'bad2' || $$')$$, 'Bildanleitung', 'Freigabe ohne Anleitung im Stand abgelehnt');
select public.dok_approve(:'d1', :'body1') \gset
select status as st, hash as h, release_body as rb from public.document_revisions where id = :'r1' \gset
select public.t_ok(:'st' = 'gueltig' and :'h' = public.sha256_hex(:'rb') and (:'rb'::jsonb -> 'guide') = public.dok_guide_part((select guide from public.document_revisions where id = :'r1')), 'freigegeben, Siegel enthält die Anleitung');
select public.t_ok((select ok from public.dokumente_verify(:ORG_A) where id = :'r1'), 'Siegel der Anleitung prüft gültig');
:OP
select public.t_err($$update public.document_revisions set guide = jsonb_set(guide, '{minutes}', '9') where id = '$$ || :'r1' || $$'$$, 'nicht mehr änderbar', 'freigegebene Anleitung unveränderlich');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (5c)';
