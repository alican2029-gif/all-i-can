-- Verhaltenstests Phase D, D4 (Quiz-Herkunft aus Bildanleitungen). Läuft nach G4.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_MELD  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
select d.id as doc, d.nr as doc_nr, r.rev as rev from public.documents d join public.document_revisions r on r.document_id = d.id
 where d.org_id = :'org_a' and d.mode = 'anleitung' and d.active and d.withdrawn_at is null and r.status = 'gueltig' order by d.nr limit 1 \gset
select id as textdoc from public.documents where org_id = :'org_a' and mode = 'text' limit 1 \gset
select '[{"text":"Wo ist der Sammelplatz?","options":["Hof","Kantine"],"correct":1}]' as q \gset

:AS_ANON
select public.t_err($$select public.live_quiz_create_from_guide('$$ || :'org_a' || $$', 'Quiz', 60, '$$ || :'q' || $$', 80, null, '$$ || :'doc' || $$', $$ || :'rev' || $$)$$, 'permission denied', 'anon legt kein Quiz an');
:AS_MELD
select public.t_err($$select public.live_quiz_create_from_guide('$$ || :'org_a' || $$', 'Quiz', 60, '$$ || :'q' || $$', 80, null, '$$ || :'doc' || $$', $$ || :'rev' || $$)$$, 'Bearbeiten', '„Begrenzt“ legt kein Quiz an');
:AS_FREMD
select public.t_err($$select public.live_quiz_create_from_guide('$$ || :'org_a' || $$', 'Quiz', 60, '$$ || :'q' || $$', 80, null, '$$ || :'doc' || $$', $$ || :'rev' || $$)$$, 'Bearbeiten', 'fremde Firma');
:AS_BEAR
select public.t_err($$select public.live_quiz_create_from_guide('$$ || :'org_a' || $$', 'Quiz', 60, '$$ || :'q' || $$', 80, null, '$$ || :'doc' || $$', 999)$$, 'freigegebene Bildanleitungen', 'nicht freigegebene Revision');
select public.t_err($$select public.live_quiz_create_from_guide('$$ || :'org_a' || $$', 'Quiz', 60, '$$ || :'q' || $$', 80, null, '$$ || :'textdoc' || $$', 1)$$, 'freigegebene Bildanleitungen', 'keine Bildanleitung');
select (public.live_quiz_create_from_guide(:'org_a', 'Quiz aus Anleitung', 60, :'q', 80, null, :'doc', :'rev'))->>'id' as s \gset
select public.t_ok(public.live_quiz_source(:'s')->>'nr' = :'doc_nr' and (public.live_quiz_source(:'s')->>'revision')::int = :'rev'::int, 'Herkunft gespeichert');
:OP
select public.t_ok((select count(*) from public.audit_log where entity_type = 'live' and entity_id = :'s' and text like 'Quiz auf Basis von Anleitung %') = 1, 'Herkunft im Audit');
select public.t_err($$update public.live_quizzes set source_guide_revision = 999 where session_id = '$$ || :'s' || $$'$$, 'nur beim Anlegen|ändern|Funktion', 'nicht umhängen');
:AS_MELD
select public.t_err($$select public.live_quiz_unlink_source('$$ || :'s' || $$')$$, 'keine Berechtigung', '„Begrenzt“ löst nicht');
:AS_BEAR
select public.live_quiz_unlink_source(:'s');
select public.live_quiz_unlink_source(:'s');   -- zweiter Aufruf ohne Wirkung
select public.t_ok(public.live_quiz_source(:'s') is null, 'Verknüpfung gelöst');
:OP
select public.t_ok((select count(*) from public.audit_log where entity_type = 'live' and entity_id = :'s' and text like 'Verknüpfung zur Anleitung %gelöst') = 1, 'Lösen einmal im Audit');
select public.t_err($$update public.live_quizzes set source_guide_id = '$$ || :'doc' || $$', source_guide_revision = 1 where session_id = '$$ || :'s' || $$'$$, 'nur beim Anlegen|ändern|Funktion', 'gelöste Verknüpfung bleibt gelöst');

-- abgeschlossen (abgebrochen) = unveränderlich; Protokoll nennt die Herkunft
insert into public.skills (org_id, name, category, interval_months, teams) values (:'org_a', 'Test D4 Unterweisung', (select item_key from public.picklist_items where org_id = :'org_a' and list_key = 'qualiKategorien' and active limit 1), 12, '{}');
select id as sk from public.skills where org_id = :'org_a' and name = 'Test D4 Unterweisung' \gset
insert into public.training_sessions (org_id, skill_id, date, time, duration_min, location, trainer, participants, created_by)
  select :'org_a', :'sk', current_date, '08:00', 60, 'Raum D4', 'T. Trainer', array[e.id], 'Test' from public.employees e where e.org_id = :'org_a' limit 1;
select id as t from public.training_sessions where skill_id = :'sk' \gset
:AS_BEAR
select (public.live_quiz_create_from_guide(:'org_a', 'Quiz mit Termin', 60, :'q', 80, :'t', :'doc', :'rev'))->>'id' as s2 \gset
select public.live_session_end(:'s2');
select public.t_err($$select public.live_quiz_unlink_source('$$ || :'s2' || $$')$$, 'unveränderlich', 'abgeschlossenes Quiz behält die Herkunft');
select public.t_ok(public.training_quiz_overview(:'t')->'attempts'->0->'source'->>'nr' = :'doc_nr', 'Protokoll nennt die Anleitung');
:OP
select public.t_ok((select ok from public.audit_verify(:'org_a')), 'Kette gültig');
select 'Alle Tests bestanden (D4 Quiz-Herkunft)';
