-- Verhaltenstests Paket 3.1: Textschicht von PDFs je Dokument-Revision (document_texts), Volltextsuche mit Fundstelle, Rechte, Entwurf-Tausch,
-- Sperre ab Freigabe, Zeichenlimit, Mandantentrennung (Migration 20261219100000). Läuft nach W1.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEGR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'
\set AS_B     'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
select id as org_b from public.organizations where slug = 'beispiel-werk' \gset
\set ORG_A '''':org_a''''
\set ORG_B '''':org_b''''
\set SHA1 '''1111111111111111111111111111111111111111111111111111111111111111'''
\set SHA2 '''2222222222222222222222222222222222222222222222222222222222222222'''
\set SHA3 '''3333333333333333333333333333333333333333333333333333333333333333'''
\set SHA4 '''4444444444444444444444444444444444444444444444444444444444444444'''

-- ---------- 0. Rechte und Aufbau ----------
select public.t_ok((select relrowsecurity from pg_class where relname = 'document_texts'), 'RLS an document_texts');
select public.t_ok(not has_table_privilege('anon', 'public.document_texts', 'select') and not has_table_privilege('authenticated', 'public.document_texts', 'insert')
  and not has_table_privilege('authenticated', 'public.document_texts', 'update') and not has_table_privilege('authenticated', 'public.document_texts', 'delete'),
  'anon ohne Zugriff, App-Rollen schreiben und löschen nie direkt');
select public.t_ok(not has_column_privilege('authenticated', 'public.document_texts', 'pages', 'select') and not has_column_privilege('authenticated', 'public.document_texts', 'fts', 'select')
  and has_column_privilege('authenticated', 'public.document_texts', 'status', 'select') and has_column_privilege('authenticated', 'public.document_texts', 'chars', 'select'),
  'Seitentexte und Suchvektor nicht lesbar, Metadaten schon');
select public.t_ok(not has_function_privilege('anon', 'public.document_text_save(uuid, integer, text, text, integer, jsonb, integer)', 'execute')
  and not has_function_privilege('anon', 'public.document_search(uuid, text, boolean, integer)', 'execute')
  and not has_function_privilege('anon', 'public.document_text_pages(uuid, integer)', 'execute')
  and has_function_privilege('authenticated', 'public.document_search(uuid, text, boolean, integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.document_texts_guard()', 'execute'), 'Funktionsrechte: anon nie, Wächter nie aufrufbar');
select public.t_ok((select count(*) = 4 from pg_proc p where p.pronamespace = 'public'::regnamespace
  and p.proname in ('document_text_save', 'document_text_pages', 'document_search', 'document_texts_guard')
  and exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')), 'search_path gesetzt (4 Funktionen)');
select public.t_ok(exists (select 1 from pg_indexes where tablename = 'document_texts' and indexdef ilike '%using gin (fts)%'), 'GIN-Index auf dem Suchvektor');
select public.t_err($$set role anon; select * from public.document_texts$$, 'permission denied', 'anon liest keine Texte');

-- ---------- Fixtures ----------
-- d1: Entwurf Rev. 1 (Datei SHA1); d2: gültig Rev. 1 (SHA2); d3: Rev. 1 ersetzt (SHA3) + Rev. 2 gültig (SHA4); dB: Firma B gültig
:AS_BEAR
insert into public.documents (org_id, kind, title, mode, owner, audience) values (:ORG_A, 'AA', 'Test 3.1 Entwurf', 'datei', 'B. Muster', '[]') returning id as d1 \gset
insert into public.documents (org_id, kind, title, mode, owner, audience) values (:ORG_A, 'AA', 'Test 3.1 Gültig', 'datei', 'B. Muster', '[]') returning id as d2 \gset
insert into public.documents (org_id, kind, title, mode, owner, audience) values (:ORG_A, 'AA', 'Test 3.1 Archiv', 'datei', 'B. Muster', '[]') returning id as d3 \gset
:AS_B
insert into public.documents (org_id, kind, title, mode, owner, audience) values (:ORG_B, 'AA', 'Test 3.1 Firma B', 'datei', 'F. Beispiel', '[]') returning id as dfb \gset
:OP
insert into public.document_revisions (org_id, document_id, rev, purpose, file) values
  (:ORG_A, :'d1', 1, 'T', jsonb_build_object('id', 'f1', 'name', 'a.pdf', 'type', 'application/pdf', 'size', 10, 'sha256', :SHA1)),
  (:ORG_A, :'d2', 1, 'T', jsonb_build_object('id', 'f2', 'name', 'b.pdf', 'type', 'application/pdf', 'size', 10, 'sha256', :SHA2)),
  (:ORG_A, :'d3', 1, 'T', jsonb_build_object('id', 'f3', 'name', 'c.pdf', 'type', 'application/pdf', 'size', 10, 'sha256', :SHA3)),
  (:ORG_B, :'dfb', 1, 'T', jsonb_build_object('id', 'f9', 'name', 'z.pdf', 'type', 'application/pdf', 'size', 10, 'sha256', :SHA1));
begin;
select public.qual_begin() as qp \gset
update public.document_revisions set status = 'gueltig', valid_from = current_date, hash = 'h', release_body = '{"x":1}' where document_id in (:'d2', :'d3', :'dfb');
update public.document_revisions set status = 'ersetzt', valid_until = current_date where document_id = :'d3' and rev = 1;
commit;
insert into public.document_revisions (org_id, document_id, rev, purpose, file, change_reason) values
  (:ORG_A, :'d3', 2, 'T', jsonb_build_object('id', 'f4', 'name', 'c2.pdf', 'type', 'application/pdf', 'size', 10, 'sha256', :SHA4), 'Neue Fassung wegen Test');
begin;
select public.qual_begin() as qp \gset
update public.document_revisions set status = 'gueltig', valid_from = current_date, hash = 'h2', release_body = '{"x":2}' where document_id = :'d3' and rev = 2;
commit;
select release_body as body2_before from public.document_revisions where document_id = :'d2' \gset

-- ---------- 1. Speichern: Rechte, Prüfsumme, Form ----------
:AS_ANON
select public.t_err($$select public.document_text_save('$$ || :'d1' || $$', 1, '$$ || :SHA1 || $$', 'leer', 1)$$, 'permission denied', 'anon speichert nichts');
:AS_LES
select public.t_err($$select public.document_text_save('$$ || :'d1' || $$', 1, repeat('1', 64), 'leer', 1, '[]', 1)$$, 'nur, wer Dokumente bearbeiten', 'Stufe „Lesen“ speichert keinen Text');
:AS_BEGR
select public.t_err($$select public.document_text_save('$$ || :'d1' || $$', 1, repeat('1', 64), 'leer', 1, '[]', 1)$$, 'nur, wer Dokumente bearbeiten', 'Melder (begrenzt) schreibt keinen Text fest');
:AS_B
select public.t_err($$select public.document_text_save('$$ || :'d1' || $$', 1, repeat('1', 64), 'leer', 1, '[]', 1)$$, 'nur, wer Dokumente bearbeiten', 'Firma B speichert nichts an Dokumenten von Firma A');
:AS_BEAR
select public.t_err($$select public.document_text_save('$$ || :'d1' || $$', 1, repeat('9', 64), 'leer', 1, '[]', 1)$$, 'andere Prüfsumme', 'falsche Prüfsumme wird abgelehnt');
select public.t_err($$select public.document_text_save('$$ || :'d1' || $$', 5, repeat('1', 64), 'leer', 1, '[]', 1)$$, 'Revision gibt es nicht', 'unbekannte Revision');
select public.t_err($$select public.document_text_save('$$ || :'d1' || $$', 1, repeat('1', 64), 'ok', 2, '[]')$$, 'shape_ck', 'Status ok ohne Text widerspricht der Form');
select public.t_err($$select public.document_text_save('$$ || :'d1' || $$', 1, repeat('1', 64), 'komisch', 2, '[]')$$, 'Unbekannter Status', 'unbekannter Status');
select public.t_err($$select public.document_text_save('$$ || :'d1' || $$', 1, repeat('1', 64), 'ok', 1, '[1, 2]')$$, 'müssen Text sein', 'Seitentext muss Text sein');
select public.t_err($$select public.document_text_save('$$ || :'d1' || $$', 1, repeat('1', 64), 'ok', 1, jsonb_build_array(repeat('x', 200001)), 0)$$, 'zu lang|chars_check', 'Zeichenlimit 200000 hart');
select public.t_err($$select public.document_text_save('$$ || :'d1' || $$', 1, repeat('1', 64), 'teilweise', 5, '[]')$$, 'check constraint', 'teilweise ohne gelesene Seiten widerspricht der Form');
select public.t_ok((select count(*) = 0 from public.document_texts), 'nach allen Fehlversuchen steht nichts in der Tabelle');

-- ---------- 2. Entwurf: speichern, wiederholen, ersetzen ----------
:AS_BEAR
select public.t_ok((public.document_text_save(:'d1', 1, :SHA1, 'ok', 2, '["Seite eins mit Dichtungen und Schrauben", "Seite zwei: Prüfung der Passung"]', 0)->>'status') = 'ok', 'Entwurf: Text gespeichert');
select public.t_ok((select chars = 70 or chars = char_length('Seite eins mit Dichtungen und Schrauben') + char_length('Seite zwei: Prüfung der Passung') from public.document_texts where document_id = :'d1'),
  'Zeichen vom Server nachgerechnet');
select public.t_ok((public.document_text_save(:'d1', 1, :SHA1, 'ok', 2, '["Seite eins mit Dichtungen und Schrauben", "Seite zwei: Prüfung der Passung"]', 0)->>'status') = 'ok',
  'erneuter Leseversuch derselben Datei im Entwurf erlaubt');
select public.t_ok((select count(*) = 1 from public.document_texts where document_id = :'d1'), 'weiterhin genau ein Text je Revision');
-- PDF im Entwurf ersetzt: neue Prüfsumme in der Revision, neuer Text überschreibt (Unique-Schlüssel bleibt Dokument+Revision)
:OP
update public.document_revisions set file = jsonb_build_object('id', 'f1b', 'name', 'a2.pdf', 'type', 'application/pdf', 'size', 11, 'sha256', :SHA4) where document_id = :'d1';
:AS_BEAR
select public.t_ok((select count(*) = 0 from public.document_search(:ORG_A, 'Dichtung', true)), 'veralteter Text (Prüfsumme passt nicht mehr) wird nicht gefunden');
select public.t_ok(public.document_text_pages(:'d1', 1) is null, 'veralteter Text wird nicht ausgeliefert');
select public.t_err($$select public.document_text_save('$$ || :'d1' || $$', 1, repeat('1', 64), 'leer', 1, '[]', 1)$$, 'andere Prüfsumme', 'alte Prüfsumme wird nicht mehr akzeptiert');
select public.t_ok((public.document_text_save(:'d1', 1, :SHA4, 'teilweise', 6, '["Neue Seite eins mit Dichtungen"]', 0)->>'truncated_from')::int = 2, 'Entwurf: ersetzt, gekürzt ab Seite 2');
select public.t_ok((select status = 'teilweise' and file_sha256 = :SHA4 and pages_read = 1 and truncated and truncated_from = 2 and pages_total = 6 from public.document_texts where document_id = :'d1'),
  'Ersetzung vollständig übernommen');
select public.t_ok((public.document_text_save(:'d1', 1, :SHA4, 'leer', 3, '[]', 3)->>'status') = 'leer', 'Entwurf: auch „leer“ lässt sich speichern und später noch überschreiben');
select public.t_ok((public.document_text_save(:'d1', 1, :SHA4, 'ok', 2, '["Prüfvorrichtung für Dichtungen", "Zweite Seite"]', 0)->>'status') = 'ok', 'Entwurf: „leer“ durch „ok“ ersetzt');
-- ab „in Prüfung“ gesperrt
:OP
begin;
select public.qual_begin() as qp \gset
update public.document_revisions set status = 'in_pruefung', submitted_at = now() where document_id = :'d1';
commit;
:AS_BEAR
select public.t_err($$select public.document_text_save('$$ || :'d1' || $$', 1, '$$ || :SHA4 || $$', 'ok', 1, '["Anders"]', 0)$$, 'unveränderlich', 'in Prüfung: Text nicht mehr ersetzbar');
:OP
select public.t_err($$update public.document_texts set status = 'leer' where document_id = '$$ || :'d1' || $$'$$, 'nur über die vorgesehene|unveränderlich', 'direkter Eingriff gesperrt');
begin;
select public.qual_begin() as qp \gset
select public.t_err($$update public.document_texts set pages_total = 9 where document_id = '$$ || :'d1' || $$'$$, 'unveränderlich', 'auch mit Funktionsrechten: ab Prüfung eingefroren (Wächter)');
rollback;
select public.t_err($$delete from public.document_texts where document_id = '$$ || :'d1' || $$'$$, 'Löschen ist nicht erlaubt', 'kein DELETE');

-- ---------- 3. Freigegebene Fassungen: nur einmaliges Nachtragen ----------
:AS_BEAR
select public.t_ok((public.document_text_save(:'d2', 1, :SHA2, 'ok', 2, '["Gültige Anweisung zur Montage der Dichtung", "Zweite Seite mit Werten 12,5 mm"]', 0)->>'status') = 'ok', 'Altbestand: erster Text einer gültigen Revision darf nachgetragen werden');
select public.t_err($$select public.document_text_save('$$ || :'d2' || $$', 1, '$$ || :SHA2 || $$', 'ok', 1, '["Anders"]', 0)$$, 'unveränderlich', 'gültige Revision: Text danach unveränderlich');
select public.t_ok((public.document_text_save(:'d3', 1, :SHA3, 'ok', 1, '["Alte Fassung: Dichtung aus Gummi"]', 0)->>'status') = 'ok', 'Archiv-Revision: Text nachgetragen');
select public.t_ok((public.document_text_save(:'d3', 2, :SHA4, 'ok', 1, '["Neue Fassung: Dichtung aus Silikon, Härte 70 Shore"]', 0)->>'status') = 'ok', 'gültige Revision 2: Text nachgetragen');
:OP
select public.t_ok((select release_body = :'body2_before' from public.document_revisions where document_id = :'d2'), 'release_body der freigegebenen Revision bleibt unberührt');
select public.t_ok((select hash = 'h2' and release_body = '{"x":2}' from public.document_revisions where document_id = :'d3' and rev = 2), 'Siegel von Rev. 2 unberührt');

-- ---------- 4. Suche ----------
:AS_BEAR
select public.t_ok((select count(*) = 2 from public.document_search(:ORG_A, 'Dichtung')), 'Standard: nur gültige Revisionen (d2 Seite 1 und d3 Rev. 2), Entwurf und Archiv nicht');
select public.t_ok((select rev_status = 'gueltig' and page = 1 and snippet like '%«Dichtung%' from public.document_search(:ORG_A, 'Dichtung') where nr = (select nr from public.documents where id = :'d2')),
  'Treffer mit Seite, Status und markiertem Ausschnitt (Wortform „Dichtung“ im Text)');
select public.t_ok((select count(*) = 1 from public.document_search(:ORG_A, 'Silikon Shore') where rev = 2 and rev_status = 'gueltig'), 'mehrere Wörter (UND): Rev. 2 gefunden');
select public.t_ok((select count(*) = 0 from public.document_search(:ORG_A, 'Gummi')), 'Standard: alte Revision nicht gefunden');
select public.t_ok((select count(*) = 1 from public.document_search(:ORG_A, 'Gummi', true) where rev = 1 and rev_status = 'ersetzt'), 'mit „auch ältere“: Archiv-Revision, klar mit Status ersetzt');
select public.t_ok((select count(*) >= 1 from public.document_search(:ORG_A, 'Dichtungen', true) where rev_status in ('gueltig', 'ersetzt', 'in_pruefung')), 'mit „auch ältere“: Entwurf/Prüfung/Archiv dabei');
select public.t_ok((select count(*) = 1 from public.document_search(:ORG_A, 'Prüfvorrichtung', true) where rev_status = 'in_pruefung'), 'Revision in Prüfung nur mit „auch ältere“ (Status sichtbar)');
select public.t_ok((select count(*) = 0 from public.document_search(:ORG_A, 'Prüfvorrichtung')), 'Revision in Prüfung nicht im Standard');
select public.t_ok((select count(*) = 1 from public.document_search(:ORG_A, 'Dichtung -Silikon') where rev_status = 'gueltig' and nr = (select nr from public.documents where id = :'d2')), 'Ausschluss mit Minuszeichen');
select public.t_ok((select count(*) = 1 from public.document_search(:ORG_A, '"Montage der Dichtung"')), 'Satz in Anführungszeichen');
select public.t_ok((select count(*) = 0 from public.document_search(:ORG_A, 'x')), 'zu kurze Suche: nichts');
select public.t_ok((select count(*) >= 0 from (select * from public.document_search(:ORG_A, 'HB-80') union all select * from public.document_search(:ORG_A, 'a &') union all select * from public.document_search(:ORG_A, '"')
  union all select * from public.document_search(:ORG_A, '((') union all select * from public.document_search(:ORG_A, '!! | <->') union all select * from public.document_search(:ORG_A, E'a\\b:*') union all select * from public.document_search(:ORG_A, '''')) x),
  'Sonderzeichen (HB-80, a &, Anführungszeichen, Klammern, Operatoren) werfen keinen Fehler');
select public.t_ok((select count(*) = 0 from public.document_search(:ORG_A, repeat('a', 201))), 'zu lange Suche: nichts');
select public.t_ok((select count(*) <= 1 from (select distinct nr, rev from public.document_search(:ORG_A, 'Dichtung', false, 1)) x), 'p_limit zählt Treffer (Dokument+Revision)');
select public.t_ok((select count(*) >= 1 from public.document_search(:ORG_A, 'Werten') where page = 2), 'Seitenzahl immer gesetzt');
-- Melder: nur gültige, auch mit „auch ältere“ nichts zusätzlich
:AS_BEGR
select public.t_ok((select count(*) = 2 from public.document_search(:ORG_A, 'Dichtung')), 'Melder sucht in gültigen Revisionen');
select public.t_ok((select count(*) = 0 from public.document_search(:ORG_A, 'Gummi', true)), 'Melder sieht auch mit „auch ältere“ kein Archiv');
select public.t_ok((select count(*) = 0 from public.document_search(:ORG_A, 'Prüfvorrichtung', true)), 'Melder sieht keine Entwürfe');
select public.t_ok((select count(*) = 2 from public.document_texts where status = 'ok'), 'Melder sieht Metadaten nur der gültigen Revisionen (d2, d3 Rev. 2)');
select public.t_err($$select pages from public.document_texts$$, 'permission denied', 'Seitentexte nicht direkt lesbar');
select public.t_err($$select fts from public.document_texts$$, 'permission denied', 'Suchvektor nicht direkt lesbar');
select public.t_ok(public.document_text_pages(:'d2', 1) is not null, 'Seitentext einer gültigen Revision lesbar');
select public.t_err($$select public.document_text_pages('$$ || :'d3' || $$', 1)$$, 'Keine Berechtigung', 'Seitentext einer Archiv-Revision für Melder gesperrt');
:AS_LES
select public.t_ok((select count(*) = 1 from public.document_search(:ORG_A, 'Gummi', true)), 'Stufe „Lesen“ (Auditor) sieht das Archiv');
select public.t_ok((public.document_text_pages(:'d3', 1)->>'status') = 'ok' and jsonb_array_length(public.document_text_pages(:'d3', 1)->'pages') = 1, 'Seitentext einer Archiv-Revision für Auditor');
-- Mandantentrennung
:AS_B
select public.t_err($$select * from public.document_search('$$ || :ORG_A || $$', 'Dichtung')$$, 'Keine Berechtigung', 'Firma B sucht nicht in Firma A');
select public.t_ok((select count(*) = 0 from public.document_search(:ORG_B, 'Dichtung', true)), 'Firma B findet keine Texte von Firma A');
select public.t_ok((select count(*) = 0 from public.document_texts), 'Firma B sieht keine Text-Metadaten von Firma A');
select public.t_err($$select public.document_text_pages('$$ || :'d2' || $$', 1)$$, 'Keine Berechtigung', 'Seitentext von Firma A nicht für Firma B');
:OP
-- Firma B hat selbst einen Text, der nicht nach A leckt
:AS_B
select public.t_ok((public.document_text_save(:'dfb', 1, :SHA1, 'ok', 1, '["Beispiel Werk: Dichtung Spezial"]', 0)->>'status') = 'ok', 'Firma B speichert für das eigene Dokument');
select public.t_ok((select count(*) = 1 from public.document_search(:ORG_B, 'Spezial')), 'Firma B findet den eigenen Text');
:AS_BEAR
select public.t_ok((select count(*) = 0 from public.document_search(:ORG_A, 'Spezial', true)), 'Firma A findet den Text von Firma B nicht');

-- ---------- 5. Audit und Bestand ----------
:OP
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and entity_type = 'dok' and text like 'Rev. 1 · Textschicht der Datei ausgelesen%'), 'Audit-Trail: erster Text');
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and entity_type = 'dok' and text like 'Rev. 1 · Textschicht der Datei neu ausgelesen%'), 'Audit-Trail: erneuter Leseversuch/Ersetzung im Entwurf');
select public.t_ok(not exists (select 1 from public.audit_log where entity_type = 'dok' and (text like '%Dichtungen und Schrauben%' or text like '%Silikon%')), 'Audit-Trail enthält nie den Dokumenttext');
select public.t_ok((select count(*) = 4 from public.document_texts where org_id = :ORG_A) and (select count(*) = 1 from public.document_texts where org_id = :ORG_B), 'je Revision genau ein Text');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette Firma A gültig');
select public.t_ok((select ok from public.audit_verify(:ORG_B)), 'Audit-Kette Firma B gültig');
select 'Alle Tests bestanden (X1 Dokument-Texte)';
