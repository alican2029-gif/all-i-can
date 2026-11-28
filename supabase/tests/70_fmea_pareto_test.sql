-- Verhaltenstests AP 1g (FMEA & Produkt-Pareto). Läuft nach 10_core … 60_pruefen in derselben Datenbank.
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
select extract(year from public.org_today(:ORG_A))::int as yr \gset
create or replace view public.t_last_audit as
  select l.* from public.audit_log l where l.org_id = (select id from public.organizations where slug = 'muster-fertigung') order by l.id desc limit 1;
grant select on public.t_last_audit to authenticated;
insert into public.fmea_projects (org_id, name) values (:ORG_B, 'Fremdes Projekt') returning id as prj_b \gset

-- =====================================================================================================
-- 1. Projekte und FMEA anlegen: Nummern, Namen, Rechte
-- =====================================================================================================
:AS_BEGR
select public.t_err($$insert into public.fmea_projects (org_id, name) values ('$$ || :ORG_A || $$', 'Melder-Projekt')$$, 'row-level|policy', 'Melder legt kein FMEA-Projekt an');
select public.t_ok((select count(*) from public.fmea_projects) = 0, 'Melder sieht keine FMEA-Projekte');
:AS_LES
select public.t_err($$insert into public.fmea_projects (org_id, name) values ('$$ || :ORG_A || $$', 'Leser-Projekt')$$, 'row-level|policy', 'Leser legt kein FMEA-Projekt an');
:AS_BEAR
select public.actor_name(:ORG_A) as bear \gset
insert into public.fmea_projects (org_id, name, customer, created_by) values (:ORG_A, 'Halter Baureihe 4', 'Muster Kunde AG', 'Gefälscht') returning id as prj, nr as prj_nr, created_by as prj_by \gset
select public.t_ok(:'prj_nr' = 'PRJ-' || :yr || '-001', 'Projektnummer vom Server (PRJ-Jahr-001)');
select public.t_ok(:'prj_by' = :'bear', 'Name der anlegenden Person vom Server');
select public.t_ok((select count(*) from public.fmea_projects) = 1, 'fremde Firma unsichtbar');
select public.t_err($$insert into public.fmea_docs (org_id, project_id, type, title) values ('$$ || :ORG_A || $$', '$$ || :'prj_b' || $$', 'pfmea', 'Falsch')$$, 'Projekt gibt es nicht', 'Projekt einer fremden Firma abgelehnt');
insert into public.fmea_docs (org_id, project_id, type, kind, title, status, rev, pending_confirms, team)
  values (:ORG_A, :'prj', 'pfmea', 'familie', 'Halter – Familie', 'freigegeben', 7, '[{"memberId":"x"}]',
          '[{"id":"t1","name":"A. Moderator","fn":"QM","role":"moderator"},{"id":"t2","name":"B. Experte","fn":"Fertigung","role":"experte"}]')
  returning id as fam, nr as fam_nr, status as fam_st, rev as fam_rev, pending_confirms::text as fam_pc \gset
select public.t_ok(:'fam_nr' = 'FMEA-' || :yr || '-001' and :'fam_st' = 'in_arbeit' and :fam_rev = 1 and :'fam_pc' = '[]', 'neue FMEA: Nummer vom Server, In Arbeit, Rev. 1, keine Bestätigungen');
select public.t_err($$insert into public.fmea_docs (org_id, project_id, type, kind, title) values ('$$ || :ORG_A || $$', '$$ || :'prj' || $$', 'pfmea', 'variante', 'ohne Familie')$$, 'fmea_docs_parent', 'Variante ohne Familie abgelehnt');
insert into public.fmea_docs (org_id, project_id, type, kind, parent_id, title) values (:ORG_A, :'prj', 'pfmea', 'variante', :'fam', 'Halter – Variante links') returning id as var \gset
select public.t_err($$insert into public.fmea_docs (org_id, type, kind, parent_id, title) values ('$$ || :ORG_A || $$', 'pfmea', 'variante', '$$ || :'var' || $$', 'Variante einer Variante')$$, 'Familien-FMEA', 'Variante braucht Familie');
select public.t_err($$update public.fmea_docs set kind = 'standard', parent_id = null where id = '$$ || :'var' || $$'$$, 'fest', 'Art und Familie fest');

-- =====================================================================================================
-- 2. Fehlerketten: Nummern, Status nur per RPC, Entfernen statt Löschen
-- =====================================================================================================
insert into public.fmea_rows (org_id, doc_id, nr, step, failure_mode, cause, b, a, e, status) values (:ORG_A, :'fam', 'P-900', 'Bohren', 'Bohrung zu tief', 'Anschlag verstellt', 7, 4, 5, 'freigegeben') returning id as r1, nr as r1_nr, status as r1_st \gset
select public.t_ok(:'r1_nr' = 'P-001' and :'r1_st' = 'in_arbeit', 'Fehlerkette: Nummer vom Server, Status In Arbeit');
insert into public.fmea_rows (org_id, doc_id, step, failure_mode, b, a, e) values (:ORG_A, :'fam', 'Entgraten', 'Grat bleibt', 4, 3, 6) returning id as r2, nr as r2_nr \gset
select public.t_ok(:'r2_nr' = 'P-002', 'fortlaufende Nummer P-002');
insert into public.fmea_rows (org_id, doc_id, step, failure_mode, base_row_id, base_rev) values (:ORG_A, :'var', 'Bohren', 'Bohrung zu tief', :'r1', 1) returning id as rv \gset
select public.t_err($$insert into public.fmea_rows (org_id, doc_id, b) values ('$$ || :ORG_A || $$', '$$ || :'fam' || $$', 11)$$, 'check', 'Bewertung 1–10');
select public.t_err($$update public.fmea_rows set doc_id = '$$ || :'var' || $$' where id = '$$ || :'r1' || $$'$$, 'fest', 'FMEA einer Fehlerkette fest');
select public.t_err($$delete from public.fmea_rows where id = '$$ || :'r1' || $$'$$, 'permission|lösch|nicht gelöscht', 'Fehlerketten nicht löschbar');
update public.fmea_rows set status = 'freigegeben' where id = :'r2';
select public.t_ok((select status from public.fmea_rows where id = :'r2') = 'in_arbeit', 'Status einer Fehlerkette nicht direkt änderbar');
update public.fmea_rows set removed = true where id = :'r2';
select public.t_err($$update public.fmea_rows set cause = 'x' where id = '$$ || :'r2' || $$'$$, 'gesperrt', 'entfernte Fehlerkette gesperrt');
update public.fmea_rows set removed = false where id = :'r2';
select public.t_ok(not (select removed from public.fmea_rows where id = :'r2'), 'entfernte Fehlerkette wiederherstellbar');
select public.t_ok((select count(*) from public.t_last_audit where entity_type = 'fmea' and ref = 'P-002') = 1, 'Änderung an Fehlerkette im Audit-Trail');

-- =====================================================================================================
-- 3. Team-Bestätigung, Einreichen, Freigabe mit Siegel, neue Revision
-- =====================================================================================================
select public.t_err($$select public.fmea_confirm('$$ || :'fam' || $$', 'zz', 'abcdef12')$$, 'Teammitglied', 'Bestätigung nur für Teammitglieder');
select public.fmea_confirm(:'fam', 't1', 'abcdef12');
select public.fmea_confirm(:'fam', 't2', '00000000');
select public.fmea_confirm(:'fam', 't2', 'abcdef12');
select public.t_ok((select jsonb_array_length(pending_confirms) from public.fmea_docs where id = :'fam') = 2, 'zweite Bestätigung desselben Mitglieds ersetzt die erste');
select public.t_ok((select bool_and(c->>'hash' = public.sha256_hex((c->>'ch') || '|' || (c->>'name') || '|' || (c->>'ts'))) from public.fmea_docs d, jsonb_array_elements(d.pending_confirms) c where d.id = :'fam'),
                   'Bestätigungs-Siegel = SHA-256(ch|Name|Zeit)');
update public.fmea_docs set pending_confirms = '[]', status = 'freigegeben', rev = 5 where id = :'fam';
select public.t_ok((select jsonb_array_length(pending_confirms) = 2 and status = 'in_arbeit' and rev = 1 from public.fmea_docs where id = :'fam'), 'Status, Revision und Bestätigungen nicht direkt änderbar');
select public.fmea_submit(:'fam');
select public.t_ok((select status from public.fmea_docs where id = :'fam') = 'in_pruefung' and (select bool_and(status = 'in_pruefung') from public.fmea_rows where doc_id = :'fam'), 'eingereicht: Dokument und Fehlerketten In Prüfung');
select public.t_ok((select text from public.t_last_audit) like 'Status:%', 'Einreichen: ein Eintrag am Dokument, keine Einzel-Einträge der Fehlerketten');
select public.t_err($$select public.fmea_release('$$ || :'fam' || $$', 'abcdef12', '{"fmea":{"id":"$$ || :'fam' || $$"}}', '')$$, 'Freigabe-Recht', 'Bearbeiter gibt nicht frei');
-- Inhalt geändert, während eingereicht → wieder In Arbeit
update public.fmea_docs set summary = 'Zusammenfassung' where id = :'fam';
select public.t_ok((select status from public.fmea_docs where id = :'fam') = 'in_arbeit', 'Änderung am eingereichten Dokument → In Arbeit');
select public.fmea_submit(:'fam');
:AS_FREI
select public.actor_name(:ORG_A) as frei \gset
select public.t_err($$select public.fmea_release('$$ || :'fam' || $$', 'abcdef12', 'kein json', '')$$, 'Ungültiger Freigabe-Stand', 'Snapshot muss JSON zur FMEA sein');
select public.t_err($$select public.fmea_release('$$ || :'fam' || $$', 'abcdef12', '{"fmea":{"id":"$$ || :'var' || $$"}}', '')$$, 'Ungültiger Freigabe-Stand', 'Snapshot einer anderen FMEA abgelehnt');
\set SNAP '''{"projekt":{"name":"Halter"},"fmea":{"id":"':fam'","title":"Halter – Familie"},"fehlerketten":[]}'''
select id as v1, hash as v1_hash, ts as v1_ts, label as v1_label, by_name as v1_by, jsonb_array_length(confirms) as v1_n from public.fmea_release(:'fam', 'abcdef12', :SNAP, 'Erstfreigabe') \gset
select public.t_ok(:'v1_label' = 'V1.0' and :'v1_by' = :'frei' and :v1_n = 2, 'Version V1.0, Name vom Server, 2 gültige Bestätigungen');
select public.t_ok(:'v1_hash' = public.sha256_hex(:SNAP || '|' || (select string_agg(c->>'hash', ',' order by o) from public.fmea_versions v, jsonb_array_elements(v.confirms) with ordinality e(c, o) where v.id = :'v1') || '|' || :'v1_ts'),
                   'Siegel = SHA-256(snapshot|Bestätigungen|Zeit) wie in der App');
select public.t_ok((select status = 'freigegeben' and pending_confirms = '[]' from public.fmea_docs where id = :'fam') and (select bool_and(status = 'freigegeben') from public.fmea_rows where doc_id = :'fam'), 'freigegeben: Dokument und Fehlerketten');
select public.t_ok((select text from public.t_last_audit) like 'FREIGEGEBEN als V1.0%2/2 Team-Bestätigungen%', 'Freigabe im Audit-Trail');
select public.t_err($$update public.fmea_versions set note = 'x' where id = '$$ || :'v1' || $$'$$, 'permission|unveränderlich|nur über', 'Version nicht änderbar');
select public.t_err($$insert into public.fmea_versions (org_id, doc_id, label, rev, ts, snapshot, hash) values ('$$ || :ORG_A || $$', '$$ || :'fam' || $$', 'V9.0', 9, '2026-01-01T00:00:00.000Z', '{}', repeat('a', 64))$$, 'permission|nur über', 'Version nicht direkt anlegbar');
:AS_BEAR
-- Fehlerkette einer freigegebenen FMEA geändert → FMEA wieder In Arbeit (neue Freigabe nötig)
update public.fmea_rows set controls = 'Sichtprüfung 100 %' where id = :'r1';
select public.t_ok((select status from public.fmea_docs where id = :'fam') = 'in_arbeit' and (select status from public.fmea_rows where id = :'r1') = 'in_arbeit', 'Änderung nach Freigabe → In Arbeit');
:AS_FREI
select public.fmea_release(:'fam', 'zzzzzzzz', '{"fmea":{"id":"' || :'fam' || '"}}', '') \gset
select public.t_ok((select count(*) from public.fmea_versions where doc_id = :'fam') = 2 and (select jsonb_array_length(confirms) from public.fmea_versions where doc_id = :'fam' order by created_at desc, ts desc limit 1) = 0, 'zweite Freigabe ohne passende Bestätigungen');
:AS_BEAR
select public.t_err($$select public.fmea_new_revision('$$ || :'fam' || $$', '')$$, 'Grund', 'neue Revision nur mit Grund');
select public.fmea_new_revision(:'fam', 'Kundenänderung Bohrbild');
select public.t_ok((select status = 'in_arbeit' and rev = 2 from public.fmea_docs where id = :'fam'), 'neue Revision: Rev. 2, In Arbeit');
select public.t_ok((select text from public.t_last_audit) like 'Neue Revision V2.0 gestartet – Grund: „Kundenänderung Bohrbild“%', 'neue Revision im Audit-Trail');
select public.t_err($$select public.fmea_new_revision('$$ || :'fam' || $$', 'nochmal')$$, 'Nur eine freigegebene', 'neue Revision nur nach Freigabe');
:AS_LES
select public.t_ok((select count(*) from public.fmea_versions) = 2, 'Leser sieht die Versionen');
select public.t_err($$select public.fmea_confirm('$$ || :'fam' || $$', 't1', 'abcdef12')$$, 'Berechtigung', 'Leser bestätigt nicht');
select public.t_ok((select bool_and(ok) from public.fmea_pareto_verify(:ORG_A) where kind = 'fmea'), 'Server-Prüfung der FMEA-Siegel ok');

-- ---------- Bausteine ----------
:AS_BEAR
insert into public.fmea_blocks (org_id, name, type, functions, chains) values (:ORG_A, 'Bohren', 'pfmea', '[{"text":"Bohrung herstellen","requirement":"Ø 6 H7"}]', '[]') returning id as blk \gset
update public.fmea_blocks set uses = uses + 1 where id = :'blk';
update public.fmea_blocks set uses = 0 where id = :'blk';
select public.t_ok((select uses from public.fmea_blocks where id = :'blk') = 1, 'Nutzungszähler nur aufwärts');
select public.t_err($$delete from public.fmea_blocks where id = '$$ || :'blk' || $$'$$, 'permission|lösch|nicht gelöscht', 'Bausteine nicht löschbar');

-- =====================================================================================================
-- 4. Pareto: Liefermengen, Bewertung, Abschluss mit Siegel
-- =====================================================================================================
\set DL '''[{"year":2026,"q":1,"aufnr":"K-1001","qty":120,"artnr":"HB-100","group":"HB"},{"year":2026,"q":1,"aufnr":"K-1002","qty":80,"artnr":"HB-100","group":"HB"},{"year":2026,"q":1,"aufnr":"K-1002","qty":80,"artnr":"HB-100","group":"HB"},{"year":2026,"q":2,"aufnr":"K-2001","qty":50,"artnr":"HB-200","group":"HB"}]'''
:AS_LES
select public.t_err($$select public.deliveries_import('$$ || :ORG_A || $$', $$ || quote_literal(:DL) || $$, false)$$, 'Bearbeiter', 'Leser importiert keine Liefermengen');
:AS_BEAR
select public.t_ok(public.deliveries_import(:ORG_A, :DL, false) = 3, 'Import: 3 neue Zeilen (Dublette übersprungen)');
select public.t_ok(public.deliveries_import(:ORG_A, :DL, false) = 0, 'zweiter Import ergänzt nichts Doppeltes');
select public.t_ok(public.deliveries_import(:ORG_A, '[{"year":2026,"q":1,"aufnr":"K-1009","qty":10,"artnr":"HB-100","group":"HB"}]', true) = 1, 'Ersetzen-Import');
select public.t_ok((select count(*) from public.deliveries where not removed) = 2 and (select count(*) from public.deliveries where removed) = 2, 'Ersetzen markiert das Quartal als entfernt (nicht gelöscht)');
select public.t_err($$insert into public.deliveries (org_id, year, q, qty, product_group) values ('$$ || :ORG_A || $$', 2026, 1, 5, 'HB')$$, 'permission|nur über', 'Liefermengen nicht direkt anlegbar');
select public.t_err($$select public.deliveries_import('$$ || :ORG_A || $$', '[{"year":2026,"q":5,"qty":1,"group":"HB"}]', false)$$, 'Ungültige|check', 'Quartal 1–4');
select public.t_ok(public.deliveries_clear(:ORG_A, 2026, 'alle') = 2, 'Liefermengen eines Jahres entfernt');
select public.t_ok((select text from public.t_last_audit) = '2 Liefermengen-Zeilen entfernt (alle 2026)', 'Entfernen im Audit-Trail');
select public.deliveries_import(:ORG_A, :DL, false) \gset

insert into public.pareto_sheets (org_id, sheet_key, year, product_group, items) values (:ORG_A, '2026-HB', 2026, 'HB', '{"Grat an Kante":{"measure":"Entgratwerkzeug tauschen","status":"offen"}}') returning id as sh \gset
select public.t_err($$insert into public.pareto_sheets (org_id, sheet_key, year, product_group) values ('$$ || :ORG_A || $$', '2026-XX', 2026, 'HB')$$, 'pareto_sheets_key', 'Schlüssel passt zu Jahr und Gruppe');
select public.t_err($$insert into public.pareto_sheets (org_id, sheet_key, year, product_group) values ('$$ || :ORG_A || $$', '2026-HB', 2026, 'HB')$$, 'duplicate|unique', 'eine Bewertung je Jahr und Gruppe');
update public.pareto_sheets set comment = 'Q1 auffällig' where id = :'sh';
select public.t_ok((select entity_type = 'pareto' and ref = '2026-HB' from public.t_last_audit), 'Bewertung im Audit-Trail');
\set PSNAP '''{"rows":[{"key":"Grat an Kante","n":3,"cases":3,"cum":3,"pct":100,"cumPct":100,"top":true,"ids":["d1"]}],"rest":null,"total":3,"defectIds":["d1","d2","d3"],"note":"Ä / ok ü"}'''
select public.t_err($$select public.pareto_release('$$ || :ORG_A || $$', 2026, 'Q1', 'HB', 'reklamation', 'stk', '', '{}')$$, 'QM-Leitung', 'Bearbeiter schließt nicht ab');
:AS_FREI
select public.t_err($$select public.pareto_release('$$ || :ORG_A || $$', 2026, 'Q1', 'HB', 'reklamation', 'stk', '', '{"x":1}')$$, 'Ungültiger Abschluss', 'Abschluss-Stand geprüft');
select release_key as rk, version as rv, hash as rh, released_at as rat, by_name as rby from public.pareto_release(:ORG_A, 2026, 'Q1', 'HB', 'reklamation', 'stk', '', :PSNAP) \gset
select public.t_ok(:'rk' = '2026-HB-Q1' and :rv = 1 and :'rby' = :'frei', 'Abschluss Version 1, Schlüssel wie in der App, Name vom Server');
select public.t_ok(:'rh' = public.sha256_hex('{"id":"2026-HB-Q1","v":1,"snap":' || :PSNAP || ',"by":' || to_json(:'frei'::text)::text || ',"at":"' || :'rat' || '","reason":""}'), 'Siegel nach der Formel von releaseHash()');
select public.t_err($$select public.pareto_release('$$ || :ORG_A || $$', 2026, 'Q1', 'HB', 'reklamation', 'stk', '', '$$ || :PSNAP || $$')$$, 'Begründung', 'neue Version nur mit Begründung');
select public.t_ok((select version from public.pareto_release(:ORG_A, 2026, 'Q1', 'HB', 'reklamation', 'stk', 'Nachgemeldete Reklamation', :PSNAP)) = 2, 'Version 2 mit Begründung');
select public.t_err($$update public.pareto_releases set reason = 'x'$$, 'permission|unveränderlich|nur über', 'Abschluss nicht änderbar');
select public.t_ok((select text from public.t_last_audit) like 'Q1 abgeschlossen und freigegeben – Version 2 (Grund: „Nachgemeldete Reklamation“), 3 Meldungen, SHA-256%', 'Abschluss im Audit-Trail');
select public.t_ok((select bool_and(ok) from public.fmea_pareto_verify(:ORG_A)), 'Server-Prüfung aller Siegel ok');
:AS_BEGR
select public.t_ok((select count(*) from public.pareto_releases) + (select count(*) from public.deliveries) + (select count(*) from public.pareto_sheets) = 0, 'Melder sieht keine Pareto-Daten');

-- =====================================================================================================
-- 5. Abschluss
-- =====================================================================================================
:OP
select public.t_ok(not exists (select 1 from (select created_by, updated_by from public.fmea_projects union all select created_by, updated_by from public.fmea_docs
  union all select created_by, updated_by from public.fmea_rows) t where 'Gefälscht' in (created_by, updated_by)), 'kein gefälschter Name in den FMEA-Daten');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette nach allen FMEA-/Pareto-Änderungen gültig');
drop view public.t_last_audit;
select 'Alle Tests bestanden (1g)';
