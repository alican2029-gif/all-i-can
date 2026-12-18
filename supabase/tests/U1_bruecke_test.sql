-- Verhaltenstests Paket 2.2: Brücke FMEA ↔ Prüfkarte ↔ Maßprotokoll (Verweise in der Karten-Revision, Kartenbezug am Maßprotokoll). Läuft nach T1.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
select id as org_b from public.organizations where slug = 'beispiel-werk' \gset
\set ORG_A '''':org_a''''
\set ORG_B '''':org_b''''
create or replace view public.t_last_audit3 as
  select l.* from public.audit_log l where l.org_id = (select id from public.organizations where slug = 'muster-fertigung') order by l.id desc limit 1;
grant select on public.t_last_audit3 to authenticated;
create or replace view public.t_audit_all3 as
  select l.* from public.audit_log l where l.org_id = (select id from public.organizations where slug = 'muster-fertigung');
grant select on public.t_audit_all3 to authenticated;

-- ---------- 0. Rechte der neuen Funktionen ----------
select public.t_ok(not has_function_privilege('anon', 'public.pk_fmea_links(jsonb)', 'execute') and not has_function_privilege('authenticated', 'public.pk_fmea_links(jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.protocols_card_guard()', 'execute') and not has_function_privilege('authenticated', 'public.document_revisions_fmea_guard()', 'execute')
  and not has_function_privilege('anon', 'public.protocol_digest(uuid, text, timestamptz)', 'execute'), 'Rechte: neue Funktionen weder für anon noch für Mitglieder aufrufbar');
select public.t_ok((select count(*) = 3 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('pk_fmea_links', 'protocols_card_guard', 'document_revisions_fmea_guard')
  and exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')), 'search_path gesetzt');

-- Fremde Firma: FMEA-Zeile und Prüfkarte (nur zum Prüfen der Mandantentrennung)
insert into public.fmea_projects (org_id, name) values (:ORG_B, 'Brücke Fremd') returning id as pb \gset
insert into public.fmea_docs (org_id, project_id, type, title) values (:ORG_B, :'pb', 'pfmea', 'Brücke Fremd-FMEA') returning id as db_ \gset
insert into public.fmea_rows (org_id, doc_id, step, failure_mode) values (:ORG_B, :'db_', 'Fremd', 'Fremd') returning id as rb \gset
insert into public.documents (org_id, kind, title, mode, owner) values (:ORG_B, 'PA', 'Fremde Prüfkarte', 'pruefkarte', 'X') returning id as kb \gset
insert into public.document_revisions (org_id, document_id, rev, card) values (:ORG_B, :'kb', 1, '{"merkmale":[]}');
begin; select public.qual_begin() as qb \gset
update public.document_revisions set status = 'gueltig', valid_from = current_date where document_id = :'kb';
commit;

-- ---------- 1. FMEA und Prüfkarte der Firma A ----------
:AS_BEAR
insert into public.fmea_projects (org_id, name) values (:ORG_A, 'Brücke-Projekt') returning id as prj \gset
insert into public.fmea_docs (org_id, project_id, type, title) values (:ORG_A, :'prj', 'pfmea', 'Brücke-FMEA') returning id as fdoc, nr as fdoc_nr \gset
insert into public.fmea_rows (org_id, doc_id, step, failure_mode, cause, b, a, e) values (:ORG_A, :'fdoc', 'Bohren', 'Bohrung zu tief', 'Anschlag verstellt', 9, 6, 6) returning id as r1, nr as r1_nr \gset
insert into public.fmea_rows (org_id, doc_id, step, failure_mode, cause, b, a, e) values (:ORG_A, :'fdoc', 'Entgraten', 'Grat bleibt', 'Werkzeug stumpf', 4, 4, 4) returning id as r2, nr as r2_nr \gset
insert into public.documents (org_id, kind, title, mode, owner) values (:ORG_A, 'PA', 'Prüfkarte Bohrung', 'pruefkarte', 'B. Muster') returning id as dk, nr as dk_nr \gset
insert into public.documents (org_id, kind, title, mode, owner) values (:ORG_A, 'AA', 'Textdokument', 'text', 'B. Muster') returning id as dt \gset

\set CARD1 '{"team":"T","merkmale":[{"id":"m1","merkmal":"Bohrtiefe","fmea":[{"docId":"':fdoc'","rowId":"':r1'","rev":1,"label":"':fdoc_nr' / ':r1_nr'"}]},{"id":"m2","merkmal":"Grat"}]}'
select public.t_ok(true, 'Vorbereitung');
insert into public.document_revisions (org_id, document_id, rev, card) values (:ORG_A, :'dk', 1, :'CARD1'::jsonb) returning id as k1 \gset
select public.t_ok((select card -> 'merkmale' -> 0 -> 'fmea' -> 0 ->> 'rev' = '1' from public.document_revisions where id = :'k1'), 'Verweis mit FMEA-Revision (Planstand) gespeichert');
select public.t_ok(exists (select 1 from public.t_audit_all3 where entity_type = 'dok' and entity_id = :'dk' and text like '%FMEA-Verweis gesetzt: Merkmal „Bohrtiefe“%'), 'Setzen steht im Audit-Trail des Dokuments');

-- ---------- 2. Mandanten und Plausibilität ----------
select public.t_err($$insert into public.document_revisions (org_id, document_id, rev, card) values ('$$ || :ORG_A || $$', '$$ || :'dt' || $$', 1, '{"merkmale":[{"id":"m1","fmea":[{"docId":"$$ || :'fdoc' || $$","rowId":"$$ || :'r1' || $$","rev":1,"label":"x"}]}]}')$$,
  'nur an Prüfkarten', 'Verweise nur an Prüfkarten');
select public.t_err($$update public.document_revisions set card = '{"merkmale":[{"id":"m1","merkmal":"x","fmea":[{"docId":"$$ || :'db_' || $$","rowId":"$$ || :'rb' || $$","rev":1,"label":"fremd"}]}]}'::jsonb where id = '$$ || :'k1' || $$'$$,
  'gibt es nicht in dieser Firma', 'Verweis auf FMEA-Zeile einer fremden Firma abgelehnt');
select public.t_err($$update public.document_revisions set card = '{"merkmale":[{"id":"m1","merkmal":"x","fmea":[{"docId":"$$ || :'fdoc' || $$","rowId":"00000000-0000-4000-8000-0000000000ff","rev":1,"label":"x"}]}]}'::jsonb where id = '$$ || :'k1' || $$'$$,
  'gibt es nicht in dieser Firma', 'Verweis auf unbekannte Zeile abgelehnt');
select public.t_err($$update public.document_revisions set card = '{"merkmale":[{"id":"m1","merkmal":"x","fmea":[{"docId":"$$ || :'fdoc' || $$","rowId":"$$ || :'r2' || $$","rev":5,"label":"x"}]}]}'::jsonb where id = '$$ || :'k1' || $$'$$,
  'noch nicht', 'FMEA-Revision aus der Zukunft abgelehnt');
select public.t_err($$update public.document_revisions set card = '{"merkmale":[{"id":"m1","merkmal":"x","fmea":[{"docId":"$$ || :'fdoc' || $$","rowId":"$$ || :'r2' || $$","rev":"eins","label":"x"}]}]}'::jsonb where id = '$$ || :'k1' || $$'$$,
  'ungültig', 'unlesbarer Verweis abgelehnt');
select public.t_err($$update public.document_revisions set card = '{"merkmale":[{"id":"m1","merkmal":"x","fmea":"nein"}]}'::jsonb where id = '$$ || :'k1' || $$'$$, 'ungültig', 'Verweisliste muss eine Liste sein');
select public.t_ok((select count(*) = 0 from public.fmea_rows where org_id = :ORG_B), 'fremde FMEA-Zeilen unsichtbar (RLS)');
-- zweiter Verweis im Entwurf
update public.document_revisions set card = ('{"team":"T","merkmale":[{"id":"m1","merkmal":"Bohrtiefe","fmea":[{"docId":"' || :'fdoc' || '","rowId":"' || :'r1' || '","rev":1,"label":"x"},{"docId":"' || :'fdoc' || '","rowId":"' || :'r2' || '","rev":1,"label":"' || :'fdoc_nr' || ' / ' || :'r2_nr' || '"}]},{"id":"m2","merkmal":"Grat"}]}')::jsonb where id = :'k1';
select public.t_ok((select jsonb_array_length(card -> 'merkmale' -> 0 -> 'fmea') = 2 from public.document_revisions where id = :'k1'), 'mehrere FMEA-Zeilen je Merkmal');
select public.t_ok(exists (select 1 from public.t_audit_all3 where entity_id = :'dk' and text like '%FMEA-Verweis gesetzt:%' and text like '%' || :'r2_nr' || '%'), 'zweiter Verweis im Audit-Trail');

-- ---------- 3. Freigegebene Revision ist unveränderlich, Soft-Unlink über neue Revision ----------
:OP
begin; select public.qual_begin() as q1 \gset
update public.document_revisions set status = 'gueltig', valid_from = current_date where id = :'k1';
commit;
:AS_BEAR
select public.t_err($$update public.document_revisions set card = '{"merkmale":[{"id":"m1","merkmal":"Bohrtiefe"}]}'::jsonb where id = '$$ || :'k1' || $$'$$, 'nicht mehr änderbar', 'Verweise einer gültigen Revision nicht änderbar');
select public.t_err($$delete from public.document_revisions where id = '$$ || :'k1' || $$'$$, 'permission|lösch|nicht gelöscht', 'Revision nicht löschbar (kein hartes DELETE)');
insert into public.document_revisions (org_id, document_id, rev, change_reason, card) select org_id, document_id, 2, 'Prüfmerkmal angepasst', card from public.document_revisions where id = :'k1' returning id as k2 \gset
select public.t_ok((select jsonb_array_length(card -> 'merkmale' -> 0 -> 'fmea') = 2 from public.document_revisions where id = :'k2'), 'neue Revision übernimmt die Verweise samt Planstand');
update public.document_revisions set card = ('{"team":"T","merkmale":[{"id":"m1","merkmal":"Bohrtiefe","fmea":[{"docId":"' || :'fdoc' || '","rowId":"' || :'r1' || '","rev":1,"label":"x"}]},{"id":"m2","merkmal":"Grat"}]}')::jsonb where id = :'k2';
select public.t_ok(exists (select 1 from public.t_audit_all3 where entity_id = :'dk' and text like '%FMEA-Verweis gelöst:%' and text like '%bleibt in früheren Revisionen%'), 'Lösen (Soft-Unlink) im Audit-Trail');
select public.t_ok((select jsonb_array_length(card -> 'merkmale' -> 0 -> 'fmea') = 1 from public.document_revisions where id = :'k2')
  and (select jsonb_array_length(card -> 'merkmale' -> 0 -> 'fmea') = 2 from public.document_revisions where id = :'k1'), 'neue Revision ohne Verweis; die gültige Revision behält ihn');
-- FMEA-Zeile später entfernt: bestehender Verweis blockiert das Speichern des Entwurfs nicht
update public.fmea_rows set removed = true where id = :'r1';
update public.document_revisions set purpose = 'Bohrtiefe prüfen' where id = :'k2';
select public.t_ok((select purpose = 'Bohrtiefe prüfen' from public.document_revisions where id = :'k2'), 'Entwurf mit Verweis auf inzwischen entfernte Zeile bleibt speicherbar');

-- ---------- 4. Kartenbezug am Maßprotokoll ----------
:AS_BEAR
insert into public.protocols (org_id, art_bez, art_nr, datum, card_doc_id, card_rev) values (:ORG_A, 'Brücke 1', '1', current_date, :'dk', 1) returning id as p1 \gset
select public.t_ok((select card_doc_id = :'dk' and card_rev = 1 and status = 'offen' from public.protocols where id = :'p1'), 'Maßprotokoll mit Kartenbezug (gültige Revision) angelegt');
select public.t_err($$insert into public.protocols (org_id, art_bez, card_doc_id, card_rev) values ('$$ || :ORG_A || $$', 'x', '$$ || :'dk' || $$', 2)$$, 'gültige Revision', 'Revision 2 (Entwurf) nicht als Kartenbezug');
select public.t_err($$insert into public.protocols (org_id, art_bez, card_doc_id, card_rev) values ('$$ || :ORG_A || $$', 'x', '$$ || :'dk' || $$', 9)$$, 'gültige Revision', 'unbekannte Revision abgelehnt');
select public.t_err($$insert into public.protocols (org_id, art_bez, card_doc_id, card_rev) values ('$$ || :ORG_A || $$', 'x', '$$ || :'dt' || $$', 1)$$, 'gibt es nicht', 'Textdokument ist keine Prüfkarte');
select public.t_err($$insert into public.protocols (org_id, art_bez, card_doc_id, card_rev) values ('$$ || :ORG_A || $$', 'x', '$$ || :'kb' || $$', 1)$$, 'gibt es nicht|row-level|foreign|violates', 'Prüfkarte einer fremden Firma abgelehnt');
select public.t_err($$insert into public.protocols (org_id, art_bez, card_doc_id) values ('$$ || :ORG_A || $$', 'x', '$$ || :'dk' || $$')$$, 'braucht Karte und Revision', 'Karte ohne Revision abgelehnt');
select public.t_err($$insert into public.protocols (org_id, art_bez, card_rev) values ('$$ || :ORG_A || $$', 'x', 1)$$, 'protocols_card_ck', 'Revision ohne Karte abgelehnt');
select public.t_err($$delete from public.protocols where id = '$$ || :'p1' || $$'$$, 'permission|lösch|nicht gelöscht', 'Maßprotokoll nicht löschbar');
-- Vorgabe: Kartenbezug noch änderbar / lösbar
update public.protocols set card_doc_id = null, card_rev = null where id = :'p1';
select public.t_ok((select card_doc_id is null and card_rev is null from public.protocols where id = :'p1'), 'in der Vorgabe lösbar');
update public.protocols set card_doc_id = :'dk', card_rev = 1 where id = :'p1';
-- messen, abschließen
insert into public.protocol_rows (org_id, protocol_id, nr, feature, nominal, plus, minus, tol_source) values (:ORG_A, :'p1', 1, 'Bohrtiefe', 12, 0.1, -0.1, 'zeichnung') returning id as pr1 \gset
select public.t_ok((select status = 'in_arbeit' from public.protocol_generate(:'p1')), 'Vorgabe abgeschlossen');
select public.t_err($$update public.protocols set card_rev = 1, card_doc_id = null where id = '$$ || :'p1' || $$'$$, 'protocols_card_ck|fest', 'nach der Vorgabe: Kartenbezug fest');
select public.t_err($$update public.protocols set card_doc_id = null, card_rev = null where id = '$$ || :'p1' || $$'$$, 'fest', 'nach der Vorgabe: Kartenbezug nicht lösbar');
update public.protocol_rows set ist = 12.4, gauge = 'MS-1', release = 'nio' where id = :'pr1';
select (public.protocol_sign(:'p1')).hash as hs \gset
select public.t_ok((select status = 'freigegeben' and card_doc_id = :'dk' and card_rev = 1 from public.protocols where id = :'p1'), 'n.i.O.-Protokoll mit Kartenbezug abgeschlossen');
:OP
select public.t_ok((select hash = public.protocol_digest(p.id, p.signed_by, p.signed_at) from public.protocols p where p.id = :'p1'), 'Siegel (mit Kartenbezug) nachprüfbar');
select public.t_ok(public.protocol_digest(:'p1', 'X', now()) <> (select encode(sha256(convert_to('leer', 'UTF8')), 'hex')), 'Prüfsumme berechenbar');
:AS_BEAR
select public.t_err($$update public.protocols set card_rev = 2 where id = '$$ || :'p1' || $$'$$, 'unveränderlich|fest|protocols_card_ck', 'Kartenbezug nach der Unterschrift unveränderlich');
select public.t_err($$update public.protocols set art_bez = 'neu' where id = '$$ || :'p1' || $$'$$, 'unveränderlich', 'Protokoll nach der Unterschrift gesperrt');
-- Protokoll ohne Kartenbezug: Siegel unverändert
insert into public.protocols (org_id, art_bez, art_nr, datum) values (:ORG_A, 'Brücke 2', '2', current_date) returning id as p2 \gset
insert into public.protocol_rows (org_id, protocol_id, nr, feature, nominal, plus, minus, tol_source) values (:ORG_A, :'p2', 1, 'Maß', 5, 0.1, -0.1, 'zeichnung') returning id as pr2 \gset
select public.protocol_generate(:'p2');
update public.protocol_rows set ist = 5.0, gauge = 'MS-1', release = 'io' where id = :'pr2';
select (public.protocol_sign(:'p2')).hash as h2 \gset
:OP
select public.t_ok((select hash = public.protocol_digest(p.id, p.signed_by, p.signed_at) and card_doc_id is null from public.protocols p where p.id = :'p2'), 'Protokoll ohne Kartenbezug: Siegel wie bisher nachprüfbar');
-- Mandantentrennung: Kartenbezug über Firmengrenzen (als Betreiber versucht)
select public.t_err($$insert into public.protocols (org_id, art_bez, card_doc_id, card_rev) values ('$$ || :ORG_B || $$', 'x', '$$ || :'dk' || $$', 1)$$, 'gibt es nicht', 'Kartenbezug zu Prüfkarte einer anderen Firma abgelehnt');
:AS_BEAR
select public.t_ok((select count(*) = 0 from public.protocols where org_id = :ORG_B), 'Maßprotokolle der anderen Firma unsichtbar (RLS)');
:AS_LES
select public.t_ok((select count(*) >= 1 from public.protocols where id = :'p1'), 'Leser sieht das abgeschlossene Protokoll');
update public.protocols set art_bez = 'x' where id = :'p1';
:OP
select public.t_ok((select art_bez = 'Brücke 1' from public.protocols where id = :'p1'), 'Leser ändert nichts (RLS)');
:AS_ANON
select public.t_err($$select card_doc_id from public.protocols$$, 'permission denied', 'anon: kein Zugriff');

-- ---------- 5. Feldbeleg über die bestehende Quellen-Tabelle (Paket 2.1) ----------
:AS_BEAR
select public.t_ok((select count(*) from public.fmea_rows where id = :'r2') = 1, 'Zeile für Feldbeleg vorhanden');
insert into public.fmea_row_sources (org_id, doc_id, row_id, source_type, source_id, source_label) values (:ORG_A, :'fdoc', :'r2', 'protocol', :'p1', 'MP n.i.O.') returning id as s1 \gset
select public.t_ok((select rev_from = 1 and source_type = 'protocol' from public.fmea_row_sources where id = :'s1'), 'n.i.O.-Beleg als Quelle (Typ Maßprotokoll) im FMEA-Entwurf');
:OP
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette nach der Brücke gültig');
select 'Alle Tests bestanden (U1 Brücke FMEA Prüfkarte Maßprotokoll)';
