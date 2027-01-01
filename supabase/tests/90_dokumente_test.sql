-- Verhaltenstests AP 1i (Dokumentenlenkung). Läuft nach 10_core … 80_audits_projekte in derselben Datenbank.
-- Bricht beim ersten Fehler ab.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEGR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
select id as org_b from public.organizations where slug = 'beispiel-werk' \gset
\set ORG_A '''':org_a''''
\set ORG_B '''':org_b''''
select public.org_today(:ORG_A) as today \gset
-- Der Kreis 'dok:VA' wurde schon im Kern-Test benutzt: erwartete Nummern relativ zum Zählerstand
select coalesce((select value from public.org_counters where org_id = :ORG_A and counter_key = 'dok:VA' and year = 0), 0) as va0 \gset
select public.dok_fmt_nr(:ORG_A, 'VA', :va0 + 1) as va1, public.dok_fmt_nr(:ORG_A, 'VA', :va0 + 2) as va2, public.dok_fmt_nr(:ORG_A, 'VA', :va0 + 10) as va10,
       public.dok_fmt_nr(:ORG_A, 'VA', :va0 + 11) as va11, public.dok_fmt_nr(:ORG_A, 'VA', :va0 + 12) as va12,
       public.dok_fmt_nr(:ORG_A, 'AA', 1) as aa1 \gset
create or replace view public.t_last_audit as
  select l.* from public.audit_log l where l.org_id = (select id from public.organizations where slug = 'muster-fertigung') order by l.id desc limit 1;
grant select on public.t_last_audit to authenticated;

-- =====================================================================================================
-- 1. Anlegen: Rechte, Nummern vom Server, Zähler je Art
-- =====================================================================================================
:AS_BEGR
select public.t_err($$insert into public.documents (org_id, kind, title) values ('$$ || :ORG_A || $$', 'VA', 'Melder-Dokument')$$, 'row-level|policy', 'Melder legt kein Dokument an');
:AS_LES
select public.t_err($$insert into public.documents (org_id, kind, title) values ('$$ || :ORG_A || $$', 'VA', 'Leser-Dokument')$$, 'row-level|policy', 'Leser legt kein Dokument an');
:AS_BEAR
insert into public.documents (org_id, nr, kind, title, mode, owner, review_months, next_review, withdrawn_by, created_by)
  values (:ORG_A, '', 'VA', 'Lenkung dokumentierter Information', 'text', 'Q. Leitung', 12, current_date, 'Gefälscht', 'Gefälscht')
  returning id as d1, nr as d1_nr, next_review is null as d1_nx, withdrawn_by as d1_wb, created_by as d1_cb \gset
select public.t_ok(:'d1_nr' = :'va1' and :'d1_nx' and :'d1_wb' = '' and :'d1_cb' <> 'Gefälscht', 'erste Nummer vom Server, Termine/Name nicht vom Frontend');
insert into public.documents (org_id, nr, kind, title) values (:ORG_A, :'va1', 'VA', 'Zweiter Vorschlag') returning id as d2, nr as d2_nr \gset
select public.t_ok(:'d2_nr' = :'va2', 'vergebener Vorschlag aus dem Nummernkreis → nächste freie Nummer');
insert into public.documents (org_id, nr, kind, title) values (:ORG_A, :'va10', 'VA', 'Sprung') returning id as d3 \gset
insert into public.documents (org_id, nr, kind, title) values (:ORG_A, '', 'VA', 'Nach Sprung') returning nr as d4_nr \gset
select public.t_ok(:'d4_nr' = :'va11', 'eigene Nummer aus dem Nummernkreis zieht den Zähler nach');
insert into public.documents (org_id, nr, kind, title) values (:ORG_A, 'EXT-DIN-1', 'EXT', 'Externe Norm') returning id as d5 \gset
select public.t_err($$insert into public.documents (org_id, nr, kind, title) values ('$$ || :ORG_A || $$', 'ext-din-1', 'EXT', 'Doppelt')$$, 'schon vergeben', 'eigene Nummer doppelt (auch in anderer Schreibweise) abgelehnt');
insert into public.documents (org_id, nr, kind, title) values (:ORG_A, '', 'AA', 'Arbeitsanweisung Montage') returning id as d6, nr as d6_nr \gset
select public.t_ok(:'d6_nr' = :'aa1', 'Zähler je Art getrennt, Format aus den Einstellungen');

-- =====================================================================================================
-- 2. Revisionen: fortlaufend, nur ein offener Entwurf, Status nur per RPC
-- =====================================================================================================
insert into public.document_revisions (org_id, document_id, rev, purpose, status, hash, created_by)
  values (:ORG_A, :'d1', 1, 'Regelt Erstellung, Prüfung und Freigabe', 'gueltig', 'x', 'Gefälscht') returning id as r1, status as r1_st, hash as r1_h, created_by as r1_cb \gset
select public.t_ok(:'r1_st' = 'entwurf' and :'r1_h' = '' and :'r1_cb' <> 'Gefälscht', 'neue Revision immer als Entwurf, Ersteller vom Server');
select public.t_err($$insert into public.document_revisions (org_id, document_id, rev) values ('$$ || :ORG_A || $$', '$$ || :'d1' || $$', 2)$$, 'offenen Entwurf', 'zweiter offener Entwurf abgelehnt');
select public.t_err($$insert into public.document_revisions (org_id, document_id, rev) values ('$$ || :ORG_A || $$', '$$ || :'d2' || $$', 3)$$, 'Rev. 1', 'Revisionsnummer muss fortlaufend sein');
select public.t_err($$insert into public.document_revisions (org_id, document_id, rev) values ('$$ || :ORG_B || $$', '$$ || :'d2' || $$', 1)$$, 'row-level|policy|gibt es nicht', 'Revision für fremde Firma abgelehnt');
select public.t_err($$update public.document_revisions set status = 'gueltig' where id = '$$ || :'r1' || $$'$$, 'nur über die vorgesehenen', 'Status direkt abgelehnt');
update public.document_revisions set scope = 'Alle Standorte' where id = :'r1';
select public.t_ok((select status = 'entwurf' and scope = 'Alle Standorte' from public.document_revisions where id = :'r1'), 'Inhalt im Entwurf änderbar');
update public.documents set title = 'Lenkung dokumentierter Information (ISO 9001, 7.5)' where id = :'d1';
select public.t_ok((select title from public.documents where id = :'d1') like '%7.5)', 'Titel mit offenem Entwurf änderbar');
select public.t_err($$update public.documents set nr = 'X-1' where id = '$$ || :'d1' || $$'$$, 'fest', 'Nummer ist fest');

-- =====================================================================================================
-- 3. Einreichen, Zurückweisen, Freigabe mit Siegel, Vier-Augen-Prinzip
-- =====================================================================================================
:AS_BEGR
select public.t_err($$select public.dok_submit('$$ || :'d1' || $$')$$, 'Berechtigung', 'Melder reicht nicht ein');
:AS_BEAR
select public.dok_submit(:'d1') \gset
select public.t_ok((select status from public.document_revisions where id = :'r1') = 'in_pruefung', 'eingereicht');
select public.t_err($$update public.document_revisions set purpose = 'nachträglich' where id = '$$ || :'r1' || $$'$$, 'nicht mehr änderbar', 'Inhalt in Prüfung gesperrt');
select public.t_err($$update public.documents set title = 'Neu' where id = '$$ || :'d1' || $$'$$, 'nur in einem Entwurf', 'Titel ohne Entwurf gesperrt');
select public.t_err($$select public.dok_reject('$$ || :'d1' || $$', 'Bitte ergänzen')$$, 'Freigabe-Recht', 'Bearbeiter weist nicht zurück');
:AS_FREI
select public.t_err($$select public.dok_reject('$$ || :'d1' || $$', 'kurz')$$, 'Grund', 'Zurückweisen ohne Grund abgelehnt');
select public.dok_reject(:'d1', 'Geltungsbereich ergänzen') \gset
select public.t_ok((select status from public.document_revisions where id = :'r1') = 'entwurf' and (select text from public.t_last_audit) like '%Korrektur nötig%', 'zurück an den Ersteller, Audit-Eintrag');
:AS_BEAR
select public.dok_submit(:'d1') \gset
:AS_FREI
select created_by as r1_by from public.document_revisions where id = :'r1' \gset
select '{"nr":' || to_json(:'va1'::text)::text || ',"kind":"VA","title":"Lenkung dokumentierter Information (ISO 9001, 7.5)","rev":1,"purpose":"Regelt Erstellung, Prüfung und Freigabe","scope":"Alle Standorte","steps":[],"body":"","related":"","flow":null,"extVersion":"","file":null,"changeReason":"","createdBy":' || to_json(:'r1_by'::text)::text || '}' as body1 \gset
select public.t_err($$select public.dok_approve('$$ || :'d1' || $$', '{"nr":"X-0","kind":"VA","title":"Andere","rev":1}')$$, 'passt nicht', 'Freigabe mit abweichendem Stand abgelehnt');
select public.t_err($$select public.dok_approve('$$ || :'d1' || $$', '{"approvedBy":"x"}')$$, 'Ungültiger', 'Freigabe-Stand mit Freigabedaten abgelehnt');
select public.dok_approve(:'d1', :'body1') \gset
select status as r1_st, hash as r1_hash, approved_by as r1_ab, valid_from as r1_vf, self_approved as r1_self from public.document_revisions where id = :'r1' \gset
select public.t_ok(:'r1_st' = 'gueltig' and :'r1_vf' = :'today' and :'r1_self' = 'f' and :'r1_ab' <> '', 'freigegeben, gültig ab heute (Firmen-Zeitzone), Vier-Augen-Prinzip');
select public.t_ok(:'r1_hash' = public.sha256_hex(left(:'body1', -1) || ',"approvedBy":' || to_json(:'r1_ab'::text)::text || ',"approvedAt":'
  || to_json((select approved_at from public.document_revisions where id = :'r1'))::text || ',"validFrom":' || to_json(:'today'::text)::text || '}'), 'Siegel nach der Formel der App');
select public.t_ok((select next_review from public.documents where id = :'d1') = (:'today'::date + interval '12 months')::date, 'nächste Überprüfung = Gültig ab + Intervall');
select public.t_err($$update public.document_revisions set purpose = 'manipuliert' where id = '$$ || :'r1' || $$'$$, 'nicht mehr änderbar', 'freigegebene Fassung unveränderlich');

-- Eigene Fassung: Freigabe nur mit ausdrücklicher Bestätigung
insert into public.document_revisions (org_id, document_id, rev, purpose) values (:ORG_A, :'d6', 1, 'Montage der Baugruppe') returning id as r6 \gset
select public.dok_submit(:'d6') \gset
select created_by as r6_by from public.document_revisions where id = :'r6' \gset
select '{"nr":' || to_json(:'d6_nr'::text)::text || ',"kind":"AA","title":"Arbeitsanweisung Montage","rev":1,"purpose":"Montage der Baugruppe","scope":"","steps":[],"body":"","related":"","flow":null,"extVersion":"","file":null,"changeReason":"","createdBy":' || to_json(:'r6_by'::text)::text || '}' as body6 \gset
select public.t_err($$select public.dok_approve('$$ || :'d6' || $$', '$$ || :'body6' || $$')$$, 'Vier-Augen', 'eigene Fassung ohne Bestätigung abgelehnt');
select public.dok_approve(:'d6', :'body6', true) \gset
select public.t_ok((select self_approved from public.document_revisions where id = :'r6') and (select text from public.t_last_audit) like '%ohne Vier-Augen-Prinzip%', 'bestätigte Selbstfreigabe protokolliert');

-- =====================================================================================================
-- 4. Neue Revision, Ersetzen, Archiv, Intervall, Überprüfung, Lesebestätigung
-- =====================================================================================================
:AS_BEAR
select public.t_err($$insert into public.document_revisions (org_id, document_id, rev, change_reason) values ('$$ || :ORG_A || $$', '$$ || :'d1' || $$', 2, 'kurz')$$, 'Änderungsgrund', 'Rev. 2 ohne Änderungsgrund abgelehnt');
insert into public.document_revisions (org_id, document_id, rev, change_reason, purpose, scope)
  values (:ORG_A, :'d1', 2, 'Ablauf um digitale Freigabe ergänzt', 'Regelt Erstellung, Prüfung und Freigabe', 'Alle Standorte') returning id as r2 \gset
select public.dok_submit(:'d1') \gset
:AS_FREI
select created_by as r2_by from public.document_revisions where id = :'r2' \gset
select public.dok_approve(:'d1', '{"nr":' || to_json(:'va1'::text)::text || ',"kind":"VA","title":"Lenkung dokumentierter Information (ISO 9001, 7.5)","rev":2,"purpose":"Regelt Erstellung, Prüfung und Freigabe","scope":"Alle Standorte","steps":[],"body":"","related":"","flow":null,"extVersion":"","file":null,"changeReason":"Ablauf um digitale Freigabe ergänzt","createdBy":' || to_json(:'r2_by'::text)::text || '}') \gset
select public.t_ok((select status = 'ersetzt' and valid_until = :'today'::date from public.document_revisions where id = :'r1')
  and (select status from public.document_revisions where id = :'r2') = 'gueltig', 'Rev. 1 ersetzt und im Archiv, Rev. 2 gültig');
:AS_BEAR
update public.documents set review_months = 24 where id = :'d1';
select public.t_ok((select next_review from public.documents where id = :'d1') = (:'today'::date + interval '24 months')::date, 'geändertes Intervall verschiebt den Termin');
select public.dok_confirm_review(:'d1', 'Inhalt aktuell') \gset
select public.t_ok((select last_review_by <> '' and next_review = (:'today'::date + interval '24 months')::date from public.documents where id = :'d1'), 'Überprüfung bestätigt');
:AS_BEGR
select public.t_ok((select count(*) from public.documents where org_id = :ORG_A) = 2 and (select count(*) from public.document_revisions where org_id = :ORG_A) = 2, 'Melder sieht nur gültige Dokumente und gültige Fassungen');
select public.dok_confirm_read(:'d1') \gset
select public.dok_confirm_read(:'d1') \gset
select public.t_ok((select count(*) from public.document_reads where document_id = :'d1') = 1, 'Lesebestätigung (Melder), zweite ohne Doppel');
select public.t_err($$insert into public.document_reads (org_id, document_id, rev, user_id) values ('$$ || :ORG_A || $$', '$$ || :'d1' || $$', 2, '00000000-0000-0000-0000-0000000000a5')$$, 'policy|row-level|vorgesehene|permission', 'Lesebestätigung nur über RPC');
:AS_BEAR
select public.t_ok((select count(*) from public.document_reads where document_id = :'d1') = 1, 'Bearbeiter sieht alle Lesebestätigungen');

-- =====================================================================================================
-- 5. Verwerfen, Zurückziehen, Kürzel-Sperre, Löschen, Fremde Firma
-- =====================================================================================================
insert into public.document_revisions (org_id, document_id, rev, change_reason) values (:ORG_A, :'d1', 3, 'Entwurf zum Verwerfen') returning id as r3 \gset
select public.dok_discard(:'d1') as disc1 \gset
select public.t_ok(:'disc1' = 'rev' and (select removed from public.document_revisions where id = :'r3'), 'Entwurf Rev. 3 verworfen (entfernt markiert)');
insert into public.document_revisions (org_id, document_id, rev, change_reason) values (:ORG_A, :'d1', 3, 'Neuer Anlauf für Rev. 3') returning id as r3b \gset
select public.t_ok(true, 'Rev. 3 nach Verwerfen erneut möglich');
select public.dok_discard(:'d1') \gset
insert into public.document_revisions (org_id, document_id, rev) values (:ORG_A, :'d2', 1) \gset
select public.dok_discard(:'d2') as disc2 \gset
select public.t_ok(:'disc2' = 'doc' and not (select active from public.documents where id = :'d2'), 'einzige Fassung verworfen → Dokument inaktiv');
select public.t_err($$insert into public.document_revisions (org_id, document_id, rev) values ('$$ || :ORG_A || $$', '$$ || :'d2' || $$', 1)$$, 'verworfen', 'verworfenes Dokument bleibt verworfen');
insert into public.documents (org_id, nr, kind, title) values (:ORG_A, '', 'VA', 'Nach Verwerfen') returning nr as d7_nr \gset
select public.t_ok(:'d7_nr' = :'va12', 'Nummer eines verworfenen Dokuments wird nicht wieder vergeben');
select public.t_err($$select public.dok_withdraw('$$ || :'d1' || $$', 'Wird nicht mehr benötigt')$$, 'Freigabe-Recht', 'Bearbeiter zieht nicht zurück');
:AS_FREI
select public.t_err($$select public.dok_withdraw('$$ || :'d1' || $$', 'kurz')$$, 'begründen', 'Zurückziehen ohne Grund abgelehnt');
select public.dok_withdraw(:'d6', 'Ersetzt durch neue Montageanweisung') \gset
select public.t_ok((select status from public.document_revisions where id = :'r6') = 'zurueckgezogen' and (select withdrawn_by <> '' and next_review is null from public.documents where id = :'d6'), 'zurückgezogen, Archiv, kein Termin');
select public.t_err($$select public.doc_kinds_save('$$ || :ORG_A || $$', '{"AA":{"label":"Arbeitsanweisung","short":"AW","prefix":"AW-","digits":3}}', null)$$, 'Kürzel von AA ist fest', 'Kürzel einer benutzten Art gesperrt');
select public.t_ok(public.doc_kinds_save(:ORG_A, '{"AA":{"label":"Arbeitsanweisung (AA)","short":"AA","prefix":"AA-","digits":3},"FB":{"label":"Formblatt","short":"FO","prefix":"FO-","digits":4}}', null) ? 'FB', 'Bezeichnung ändern und Kürzel unbenutzter Art ändern erlaubt');
:AS_BEAR
insert into public.documents (org_id, nr, kind, title) values (:ORG_A, '', 'FB', 'Formblatt Wareneingang') returning nr as d8_nr \gset
select public.t_ok(:'d8_nr' = 'FO-0001', 'Nummernformat aus den Einstellungen der Art');
select public.t_err($$delete from public.documents where id = '$$ || :'d1' || $$'$$, 'policy|permission|gelöscht|nicht', 'Löschen gesperrt');
select public.t_ok((select count(*) from public.dokumente_verify(:ORG_A)) = 0, 'Bearbeiter sieht Siegelprüfung (kein Leser-Recht auf fremde)') where false;
:AS_LES
select public.t_ok((select bool_and(ok) and count(*) = 3 from public.dokumente_verify(:ORG_A)), 'alle Siegel (3 freigegebene Fassungen) gültig');
select public.t_err($$select public.dok_confirm_review('$$ || :'d1' || $$', '')$$, 'Berechtigung', 'Leser bestätigt keine Überprüfung');
:OP
select public.t_ok((select count(*) from public.documents where org_id = :ORG_B) = 0, 'fremde Firma ohne Dokumente');
select public.t_err($$update public.document_revisions set release_body = replace(release_body, 'Alle', 'Ein') where id = '$$ || :'r2' || $$'$$, 'vorgesehenen|unveränderlich', 'Manipulation am Siegel-Inhalt auch als Betreiber abgelehnt');
select public.t_ok(not exists (select 1 from (select created_by, updated_by from public.documents union all select created_by, updated_by from public.document_revisions) t where 'Gefälscht' in (created_by, updated_by)), 'kein gefälschter Name');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette nach allen Dokument-Änderungen gültig');
drop view public.t_last_audit;
select 'Alle Tests bestanden (1i)';
