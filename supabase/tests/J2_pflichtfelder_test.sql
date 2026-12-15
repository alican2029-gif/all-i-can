-- Verhaltenstests Phase E, E2-4 (Pflichtfelder: Katalog, Rechte, Aktivierung, Stufe anlegen/abschliessen, Bestandsschutz, Zielstatus beim
-- INSERT, Fotos nur beim Abschließen, Betreiber ausgenommen, Dokument, Audit). Läuft nach J1.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ADMIN 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_MELD  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_TAB   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000d8b1","role":"authenticated","session_id":"sess-d8-1"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
select extract(year from public.org_today(:ORG_A))::int as yr \gset


-- ---------- 1. Katalog ----------
select public.t_ok((select count(*) = 18 from public.required_catalog()), '18 Katalogzeilen (Fehler 11, Dokument 7)');
select public.t_ok(not exists (select 1 from public.required_catalog() c where not exists (select 1 from public.feature_catalog() f where f.key = c.module and not f.never_off)), 'jedes Modul steht im Feature-Katalog und ist schaltbar');
select public.t_ok(not exists (select 1 from public.required_catalog() c where not exists (select 1 from information_schema.columns k where k.table_schema = 'public' and k.table_name = c.tbl and k.column_name = c.col)
  or (c.alt_col is not null and not exists (select 1 from information_schema.columns k where k.table_schema = 'public' and k.table_name = c.tbl and k.column_name = c.alt_col))), 'jede Spalte existiert');
select public.t_ok(not exists (select 1 from public.required_catalog() c where c.core and c.allowed <> '{anlegen}'::text[]) and not exists (select 1 from public.required_catalog() c where not (c.def = any (c.allowed))), 'Kern fest, Standard immer erlaubt');
select public.t_ok(not exists (select 1 from public.required_catalog() c where c.vtype = 'photos' and c.tbl <> 'defects'), 'Fotos nur an Fehlermeldungen');
select public.t_ok(public.required_fields_error('{}') is null, 'leer ist gültig');
select public.t_ok(public.required_fields_error('{"defect":{"since":"2026-12-15T10:00:00Z","fields":{"batch":"aus"}}}') is null, 'gültiger Eintrag');
select public.t_ok(public.required_fields_error('{"defect":{"since":"2026-12-15T10:00:00Z","fields":{"error_type":"aus"}}}') like 'Kernfeld%', 'Kernfeld nicht einstellbar');
select public.t_ok(public.required_fields_error('{"document":{"since":"2026-12-15T10:00:00Z","fields":{"owner":"abschliessen"}}}') like 'Stufe%', 'Stufe nicht erlaubt (Dokument anlegen/aus)');
select public.t_ok(public.required_fields_error('{"nix":{"since":"2026-12-15T10:00:00Z","fields":{}}}') like 'Unbekanntes Formular%', 'unbekanntes Formular');
select public.t_ok(public.required_fields_error('{"defect":{"fields":{}}}') like 'Aktivierungszeitpunkt%', 'since fehlt');

-- ---------- 2. Ohne Aktivierung: keine Server-Prüfung ----------
:AS_MELD
insert into public.defects (org_id, error_type) values (:ORG_A, 'Kratzer') returning id as d0 \gset
select public.t_ok(:'d0' is not null, 'nicht aktiviert: minimale Meldung wird angenommen');
:AS_LES
select public.t_ok((select bool_and(not (e ->> 'active')::boolean) from jsonb_array_elements(public.required_fields_get(:ORG_A)) e), 'Lesen: kein Formular aktiviert');
:AS_TAB
select public.t_ok(jsonb_array_length(public.required_fields_get(:ORG_A)) = 2, 'Lesen: auch das Tablet');
:AS_FREMD
select public.t_err('select public.required_fields_get(' || quote_literal(:'org_a') || ')', 'Keine Berechtigung', 'Lesen: Nicht-Mitglied abgelehnt');
:AS_ANON
select public.t_err('select public.required_fields_get(' || quote_literal(:'org_a') || ')', 'permission denied', 'Lesen: anon abgelehnt');

-- ---------- 3. Rechte zum Ändern ----------
:OP
select count(*) as n_aud0 from public.audit_log where org_id = :ORG_A and entity_type = 'settings' and text like 'Pflichtfelder%' \gset
:AS_FREI
select public.t_err('select public.required_fields_save(' || quote_literal(:'org_a') || ', ''defect'', ''{"batch":"aus"}''::jsonb)', 'Host und Administratoren', 'QM-Leitung abgelehnt');
:AS_BEAR
select public.t_err('select public.required_fields_save(' || quote_literal(:'org_a') || ', ''defect'', ''{"batch":"aus"}''::jsonb)', 'Host und Administratoren', 'Bearbeiten abgelehnt');
:AS_MELD
select public.t_err('select public.required_fields_save(' || quote_literal(:'org_a') || ', ''defect'', ''{"batch":"aus"}''::jsonb)', 'Host und Administratoren', 'Melden abgelehnt');
:AS_LES
select public.t_err('select public.required_fields_save(' || quote_literal(:'org_a') || ', ''defect'', ''{"batch":"aus"}''::jsonb)', 'Host und Administratoren', 'Lesen abgelehnt');
:AS_TAB
select public.t_err('select public.required_fields_save(' || quote_literal(:'org_a') || ', ''defect'', ''{"batch":"aus"}''::jsonb)', 'Host und Administratoren', 'Tablet abgelehnt');
:AS_FREMD
select public.t_err('select public.required_fields_save(' || quote_literal(:'org_a') || ', ''defect'', ''{"batch":"aus"}''::jsonb)', 'Host und Administratoren', 'Nicht-Mitglied abgelehnt');
:AS_ANON
select public.t_err('select public.required_fields_save(' || quote_literal(:'org_a') || ', ''defect'', ''{"batch":"aus"}''::jsonb)', 'permission denied', 'anon abgelehnt');
:AS_HOST
select public.t_err('select public.required_missing(' || quote_literal(:'org_a') || ', ''defect'', ''defects'', ''{}''::jsonb, ''anlegen'')', 'permission denied', 'required_missing nicht direkt aufrufbar');
select public.t_err('update public.org_settings set required_fields = ''{"defect":{"since":"2026-12-15T10:00:00Z","fields":{}}}'' where org_id = ' || quote_literal(:'org_a'), 'nur über required_fields_save|permission denied|row-level', 'direktes Schreiben abgelehnt');
:OP
select public.t_err('update public.org_settings set required_fields = ''{"defect":{"since":"2026-12-15T10:00:00Z","fields":{}}}'' where org_id = ' || quote_literal(:'org_a'), 'nur über required_fields_save', 'direktes Schreiben abgelehnt (auch Superuser)');
select public.t_ok((select count(*) = :n_aud0 from public.audit_log where org_id = :ORG_A and entity_type = 'settings' and text like 'Pflichtfelder%'), 'abgelehnte Versuche schreiben nichts ins Audit');

-- ---------- 4. Ungültige Eingaben (Administrator) ----------
:AS_ADMIN
select public.t_err('select public.required_fields_save(' || quote_literal(:'org_a') || ', ''gibtsnicht'', ''{}''::jsonb)', 'Unbekanntes Formular', 'unbekanntes Formular');
select public.t_err('select public.required_fields_save(' || quote_literal(:'org_a') || ', ''defect'', ''{"error_type":"aus"}''::jsonb)', 'Unbekanntes oder festes', 'Kernfeld abgelehnt');
select public.t_err('select public.required_fields_save(' || quote_literal(:'org_a') || ', ''defect'', ''{"nix":"aus"}''::jsonb)', 'Unbekanntes oder festes', 'unbekanntes Feld abgelehnt');
select public.t_err('select public.required_fields_save(' || quote_literal(:'org_a') || ', ''document'', ''{"owner":"abschliessen"}''::jsonb)', 'nicht erlaubt', 'unerlaubte Stufe abgelehnt');
select public.t_err('select public.required_fields_save(' || quote_literal(:'org_a') || ', ''defect'', ''[]''::jsonb)', 'Objekt', 'kein Objekt');
select public.t_err('select public.required_fields_save(' || quote_literal(:'org_a') || ', ''defect'', ''{"batch":"bald"}''::jsonb)', 'nicht erlaubt', 'unbekannte Stufe abgelehnt');

-- ---------- 5. Fehlermeldung aktivieren: Charge aus, Menge beim Anlegen, Foto beim Abschließen ----------
:AS_ADMIN
select public.required_fields_save(:ORG_A, 'defect', '{"batch":"aus","qty":"anlegen","photos":"abschliessen","location":"abschliessen"}') as x \gset
:OP
select public.t_ok((select required_fields -> 'defect' -> 'fields' ->> 'photos' = 'abschliessen' and required_fields -> 'defect' ->> 'since' is not null from public.org_settings where org_id = :ORG_A), 'gespeichert mit Aktivierungszeitpunkt');
select public.t_ok((select count(*) = :n_aud0 + 1 from public.audit_log where org_id = :ORG_A and entity_type = 'settings' and text like 'Pflichtfelder%'), 'ein Audit-Eintrag');
select public.t_ok((select changes -> 'required:defect' -> 'fields' -> 'batch' = '{"old":"anlegen","new":"aus"}'::jsonb and changes -> 'required:defect' -> 'active' = '{"old":false,"new":true}'::jsonb
  and text like '%Server-Prüfung aktiviert%' from public.audit_log where org_id = :ORG_A and entity_type = 'settings' and text like 'Pflichtfelder%' order by id desc limit 1), 'Audit: alter UND neuer Stand');
select required_fields -> 'defect' ->> 'since' as since0 from public.org_settings where org_id = :ORG_A \gset
:AS_HOST
select public.required_fields_save(:ORG_A, 'defect', '{"batch":"aus","qty":"anlegen","photos":"abschliessen","location":"abschliessen"}') as x \gset
:OP
select public.t_ok((select count(*) = :n_aud0 + 1 from public.audit_log where org_id = :ORG_A and entity_type = 'settings' and text like 'Pflichtfelder%'), 'ohne Änderung kein weiterer Audit-Eintrag');

-- ---------- 6. Stufe „anlegen“ (nur direkte Spalten) ----------
:AS_MELD
select public.t_err($$insert into public.defects (org_id, error_type, article, blocked, description, qty) values ('$$ || :ORG_A || $$', 'Kratzer', '', false, 'Kratzer an der Oberseite sichtbar', 3)$$, 'Pflichtfeld fehlt: Artikel', 'Artikel fehlt');
select public.t_err($$insert into public.defects (org_id, error_type, article, description, qty) values ('$$ || :ORG_A || $$', 'Kratzer', 'Welle 12', 'Kratzer an der Oberseite sichtbar', 3)$$, 'Pflichtfeld fehlt: Sperre', 'Sperre nicht entschieden');
select public.t_err($$insert into public.defects (org_id, error_type, article, blocked, description, qty) values ('$$ || :ORG_A || $$', 'Kratzer', 'Welle 12', false, 'zu kurz', 3)$$, 'Pflichtfeld fehlt: Fehlerbeschreibung', 'Beschreibung zu kurz');
select public.t_err($$insert into public.defects (org_id, error_type, article, blocked, description) values ('$$ || :ORG_A || $$', 'Kratzer', 'Welle 12', false, 'Kratzer an der Oberseite sichtbar')$$, 'Pflichtfeld fehlt: Menge', 'Menge fehlt (Stufe anlegen)');
select public.t_err($$insert into public.defects (org_id, error_type, article, blocked, description, qty, origin) values ('$$ || :ORG_A || $$', 'Kratzer', 'Welle 12', false, 'Kratzer an der Oberseite sichtbar', 3, 'reklamation')$$, 'Pflichtfeld fehlt: Produktgruppe', 'Reklamation ohne Produktgruppe');
select public.t_err($$insert into public.defects (org_id, error_type, article, blocked, description, qty, origin, product_group) values ('$$ || :ORG_A || $$', 'Kratzer', 'Welle 12', false, 'Kratzer an der Oberseite sichtbar', 3, 'reklamation', 'PG1')$$, 'Pflichtfeld fehlt: Fehlerbild', 'Reklamation ohne Fehlerbild');
select public.t_err($$insert into public.defects (org_id, error_type, article, blocked, description, qty, origin, product_group, fehlerbild_proposal) values ('$$ || :ORG_A || $$', 'Kratzer', 'Welle 12', false, 'Kratzer an der Oberseite sichtbar', 3, 'reklamation', 'PG1', 'Riefen')$$, 'Pflichtfeld fehlt: Lieferdatum', 'Reklamation ohne Lieferdatum (Fehlerbild-Vorschlag zählt)');
-- Charge ist ausgeschaltet, Ort erst beim Abschließen, Foto erst beim Abschließen: Anlegen ohne Foto und ohne Kind-Tabellen klappt
insert into public.defects (org_id, error_type, article, blocked, description, qty) values (:ORG_A, 'Kratzer', 'Welle 12', false, 'Kratzer an der Oberseite sichtbar', 3) returning id as d1 \gset
select public.t_ok(:'d1' is not null, 'Anlegen ohne Charge, Ort und Foto (Foto-Pflicht nie beim INSERT)');
insert into public.defects (org_id, error_type, article, blocked, description, qty, origin, product_group, fehlerbild, delivery_date) values (:ORG_A, 'Kratzer', 'Welle 12', true, 'Kratzer an der Oberseite sichtbar', 1, 'reklamation', 'PG1', 'Riefen', current_date) returning id as d2 \gset
select public.t_ok(:'d2' is not null, 'vollständige Reklamation wird angenommen');
-- Bestandsschutz: die Meldung d0 (vor der Aktivierung angelegt, unvollständig) lässt sich weiter ändern
select public.t_ok((select count(*) = 1 from public.defects where id = :'d0'), 'Bestandsmeldung vorhanden');
update public.defects set description = 'Nachträglich ergänzt' where id = :'d0';
select public.t_ok((select description = 'Nachträglich ergänzt' from public.defects where id = :'d0'), 'Updates ohne Abschluss blockieren nie (Bestandsschutz)');

-- ---------- 7. Stufe „abschliessen“: gilt für jeden Abschluss ab Aktivierung, auch bei früher angelegten Meldungen ----------
:AS_BEAR
select public.t_err('select public.defect_close_direct(' || quote_literal(:'d0') || ', ''Nachgearbeitet'', ''Sofort behoben'')', 'Pflichtfeld fehlt: Fehlerort', 'Abschluss einer Bestandsmeldung ohne Ort abgelehnt (Statuswechsel zählt, nicht created_at)');
select public.t_err('select public.defect_close_direct(' || quote_literal(:'d1') || ', ''Nachgearbeitet'', ''Sofort behoben'')', 'Pflichtfeld fehlt: Fehlerort', 'Abschluss ohne Ort abgelehnt');
update public.defects set location = 'Montage' where id = :'d1';
select public.t_err('select public.defect_close_direct(' || quote_literal(:'d1') || ', ''Nachgearbeitet'', ''Sofort behoben'')', 'Pflichtfeld fehlt: Foto', 'Abschluss ohne Foto abgelehnt');
select public.t_ok((select status = 'offen' from public.defects where id = :'d1'), 'Meldung bleibt offen');
select 'data:image/jpeg;base64,' || encode('\xffd8ffe000104a46494600'::bytea || convert_to(repeat('Muster-Foto ', 40), 'UTF8'), 'base64') as photo \gset
insert into public.defect_photos (org_id, defect_id, data_url) values (:ORG_A, :'d1', :'photo');
select public.defect_close_direct(:'d1', 'Nachgearbeitet', 'Sofort behoben') as x \gset
select public.t_ok((select status = 'freigegeben' from public.defects where id = :'d1'), 'Abschluss mit Ort und Foto klappt');
-- Wiedereröffnen und erneut abschließen: Regel gilt wieder, bei erfülltem Stand klappt es
select public.defect_reopen(:'d1', 'Nochmal prüfen nötig') as x \gset
select public.defect_close_direct(:'d1', 'Nachgearbeitet', 'Wieder behoben') as x \gset
select public.t_ok((select status = 'freigegeben' from public.defects where id = :'d1'), 'erneuter Abschluss mit erfülltem Stand');
-- Stufe „aus“ blockiert nie: Charge war aus
select public.t_ok((select batch = '' from public.defects where id = :'d1'), 'Charge blieb leer (Stufe aus)');

-- ---------- 8. Betreiber (Demo-Befüllung, Einrichtung) sind ausgenommen ----------
:OP
insert into public.defects (org_id, error_type) values (:ORG_A, 'Demo') returning id as d3 \gset
select public.t_ok(:'d3' is not null, 'Betreiber: Anlegen ohne Pflichtfelder');
-- direkt im Zielstatus anlegen: als Anwender wird der Status zu „offen“ zurückgesetzt (defects_guard); beide Stufen greifen bei Betreiber nicht, bei Dokumentfassungen siehe Test 10
-- ---------- 9. Dokument: Anlegen (owner, EXT-Herausgeber) ----------
:AS_ADMIN
select public.required_fields_save(:ORG_A, 'document', '{"process":"anlegen","purpose":"abschliessen"}') as x \gset
:AS_BEAR
select public.t_err($$insert into public.documents (org_id, kind, title, owner) values ('$$ || :ORG_A || $$', 'VA', 'Wareneingang J2', 'M. Muster')$$, 'Pflichtfeld fehlt: Prozess', 'Prozess als Pflicht (Stufe anlegen)');
select public.t_err($$insert into public.documents (org_id, kind, title, owner, process) values ('$$ || :ORG_A || $$', 'VA', 'Wareneingang J2', '', 'Wareneingang')$$, 'Pflichtfeld fehlt: Verantwortlich', 'Verantwortlich fehlt');
select public.t_err($$insert into public.documents (org_id, kind, title, owner, process) values ('$$ || :ORG_A || $$', 'EXT', 'Norm J2', 'M. Muster', 'Wareneingang')$$, 'Pflichtfeld fehlt: Herausgeber', 'Herausgeber fehlt bei EXT');
insert into public.documents (org_id, kind, title, owner, process) values (:ORG_A, 'VA', 'Wareneingang J2', 'M. Muster', 'Wareneingang') returning id as dk1, nr as dk1_nr \gset
insert into public.documents (org_id, kind, title, owner, process, issuer) values (:ORG_A, 'EXT', 'Norm J2', 'M. Muster', 'Wareneingang', 'Normungsinstitut') returning id as dk2 \gset
select public.t_ok(:'dk1' is not null and :'dk2' is not null, 'Dokumente mit allen Pflichtfeldern angelegt');

-- ---------- 10. Dokumentfassung: Zweck beim Freigeben ----------
insert into public.document_revisions (org_id, document_id, rev, purpose, scope) values (:ORG_A, :'dk1', 1, '', 'Alle') returning id as rk1 \gset
select public.dok_submit(:'dk1') as x \gset
:AS_FREI
select created_by as rk1_by from public.document_revisions where id = :'rk1' \gset
select '{"nr":' || to_json(:'dk1_nr'::text)::text || ',"kind":"VA","title":"Wareneingang J2","rev":1,"purpose":"","scope":"Alle","steps":[],"body":"","related":"","flow":null,"extVersion":"","file":null,"changeReason":"","createdBy":' || to_json(:'rk1_by'::text)::text || '}' as body_a \gset
select public.t_err('select public.dok_approve(' || quote_literal(:'dk1') || ', ' || quote_literal(:'body_a') || ')', 'Pflichtfeld fehlt: Zweck', 'Freigabe ohne Zweck abgelehnt');
select public.t_ok((select status = 'in_pruefung' from public.document_revisions where id = :'rk1'), 'Fassung bleibt in Prüfung');
:AS_FREI
select public.dok_reject(:'dk1', 'Zweck ergänzen') as x \gset
:AS_BEAR
update public.document_revisions set purpose = 'Regelt den Wareneingang' where id = :'rk1';
select public.dok_submit(:'dk1') as x \gset
:AS_FREI
select '{"nr":' || to_json(:'dk1_nr'::text)::text || ',"kind":"VA","title":"Wareneingang J2","rev":1,"purpose":"Regelt den Wareneingang","scope":"Alle","steps":[],"body":"","related":"","flow":null,"extVersion":"","file":null,"changeReason":"","createdBy":' || to_json(:'rk1_by'::text)::text || '}' as body_b \gset
select public.dok_approve(:'dk1', :'body_b') as x \gset
select public.t_ok((select status = 'gueltig' from public.document_revisions where id = :'rk1'), 'Freigabe mit Zweck klappt');

-- ---------- 10b. Direkt im Zielstatus angelegt: beide Stufen greifen (Prüffunktion; Anwender können den Status beim INSERT nicht setzen) ----------
:OP
select jsonb_build_object('id', :'d3'::text, 'article', 'Welle', 'blocked', false, 'description', 'Kratzer an der Oberseite', 'qty', 1, 'origin', 'intern', 'error_type', 'K') as row1 \gset
select public.t_ok(public.required_missing(:ORG_A, 'defect', 'defects', :'row1'::jsonb, 'anlegen') is null, 'Stufe anlegen: Ort ist erst beim Abschließen Pflicht, Foto nie beim Anlegen');
select public.t_ok(public.required_missing(:ORG_A, 'defect', 'defects', :'row1'::jsonb, 'abschliessen') = 'Fehlerort', 'Stufe abschließen: Ort fehlt');
select public.t_ok(public.required_missing(:ORG_A, 'defect', 'defects', (:'row1'::jsonb || '{"location":"Montage"}'), 'beide') = 'Foto (mind. eines)', 'beide Stufen: Foto fehlt');
select public.t_ok(public.required_missing(:ORG_A, 'defect', 'defects', (:'row1'::jsonb - 'article' || '{"location":"Montage"}'), 'beide') = 'Artikel / Bauteil', 'beide Stufen: auch die Anlegen-Pflichten');

-- ---------- 11. Server-Prüfung ausschalten, Härtung ----------
:AS_ADMIN
select public.required_fields_save(:ORG_A, 'document', null) as x \gset
select public.required_fields_save(:ORG_A, 'defect', null) as x \gset
:OP
select public.t_ok((select required_fields = '{}'::jsonb from public.org_settings where org_id = :ORG_A), 'beide ausgeschaltet: required_fields leer');
select public.t_ok((select count(*) = 2 from public.audit_log where org_id = :ORG_A and entity_type = 'settings' and text like 'Pflichtfelder%Server-Prüfung ausgeschaltet'), 'Ausschalten steht im Audit');
:AS_MELD
insert into public.defects (org_id, error_type) values (:ORG_A, 'Kratzer') returning id as d9 \gset
select public.t_ok(:'d9' is not null, 'ohne Aktivierung wieder keine Server-Prüfung');
:OP
select public.t_ok(not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname in ('required_catalog', 'required_forms', 'required_fields_error', 'org_settings_required_guard', 'required_missing',
  'required_guard', 'required_fields_get', 'required_fields_save') and (has_function_privilege('anon', oid, 'execute') or coalesce(proconfig::text, '') not like '%search_path=public, pg_temp%')), 'fester search_path, kein anon');
select public.t_ok(not has_function_privilege('authenticated', 'public.required_missing(uuid, text, text, jsonb, text)', 'execute') and not has_function_privilege('authenticated', 'public.required_guard()', 'execute')
  and has_function_privilege('authenticated', 'public.required_fields_save(uuid, text, jsonb)', 'execute'), 'interne Funktionen nicht für Anwender');
select public.t_ok((select ok from public.audit_verify(:ORG_A)) and (select ok from public.master_data_verify(:ORG_A)), 'Audit-Ketten gültig');
select 'Alle Tests bestanden (J2 Pflichtfelder)';
