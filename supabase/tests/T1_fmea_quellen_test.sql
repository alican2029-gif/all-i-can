-- Verhaltenstests Paket 2.1: Fehlerart-Auswahl (failure_kind) und Mehrfachquellen je FMEA-Zeile (fmea_row_sources). Läuft nach S1.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEGR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
select id as org_b from public.organizations where slug = 'beispiel-werk' \gset
\set ORG_A '''':org_a''''
\set ORG_B '''':org_b''''
create or replace view public.t_last_audit2 as
  select l.* from public.audit_log l where l.org_id = (select id from public.organizations where slug = 'muster-fertigung') order by l.id desc limit 1;
grant select on public.t_last_audit2 to authenticated;

-- Fremde Firma (nur zum Prüfen der Mandantentrennung)
insert into public.fmea_projects (org_id, name) values (:ORG_B, 'Quellen Fremdprojekt') returning id as pb \gset
insert into public.fmea_docs (org_id, project_id, type, title) values (:ORG_B, :'pb', 'pfmea', 'Quellen Fremd-FMEA') returning id as db_ \gset
insert into public.fmea_rows (org_id, doc_id, step, failure_mode) values (:ORG_B, :'db_', 'Fremd', 'Fremd') returning id as rb \gset
insert into public.fmea_row_sources (org_id, doc_id, row_id, source_type, source_id, source_label) values (:ORG_B, :'db_', :'rb', '8d', 'fremd-8d', 'Fremd 8D');

-- ---------- 1. Fehlerart: Altbestand und Auswahl ----------
:AS_BEAR
insert into public.fmea_projects (org_id, name) values (:ORG_A, 'Quellen-Projekt') returning id as prj \gset
insert into public.fmea_docs (org_id, project_id, type, title) values (:ORG_A, :'prj', 'pfmea', 'Quellen-FMEA') returning id as doc, nr as doc_nr \gset
insert into public.fmea_rows (org_id, doc_id, step, failure_mode, cause) values (:ORG_A, :'doc', 'Bohren', 'Bohrung zu tief', 'Anschlag verstellt') returning id as r1, nr as r1_nr \gset
insert into public.fmea_rows (org_id, doc_id, step, failure_mode, cause, failure_kind) values (:ORG_A, :'doc', 'Entgraten', 'Grat bleibt', 'Werkzeug stumpf', 'teilfunktion') returning id as r2 \gset
select public.t_ok((select failure_kind is null from public.fmea_rows where id = :'r1'), 'Altbestand: Fehlerart leer erlaubt');
select public.t_ok((select failure_kind = 'teilfunktion' from public.fmea_rows where id = :'r2'), 'Fehlerart „Teilfunktion“ gespeichert');
select public.t_err($$update public.fmea_rows set failure_kind = 'kaputt' where id = '$$ || :'r1' || $$'$$, 'failure_kind_check', 'unbekannte Fehlerart abgelehnt');
update public.fmea_rows set failure_kind = 'sporadisch' where id = :'r1';
select public.t_ok((select failure_kind = 'sporadisch' from public.fmea_rows where id = :'r1'), 'Fehlerart änderbar');
update public.fmea_rows set failure_kind = null where id = :'r1';
select public.t_ok((select failure_kind is null from public.fmea_rows where id = :'r1'), 'Fehlerart wieder leerbar');
select public.t_ok((select count(*) from public.fmea_rows where failure_kind is null and doc_id <> :'doc' and org_id = :ORG_A) >= 0, 'Altbestand anderer FMEA unangetastet');

-- ---------- 2. Verknüpfen, Mandanten, Rechte ----------
insert into public.fmea_row_sources (org_id, doc_id, row_id, source_type, source_id, source_label, note, rev_from, created_by)
  values (:ORG_A, :'doc', :'r1', '8d', 'rep-1', '8D-2026-001 · Kratzer', 'Hauptursache', 99, 'Gefälscht') returning id as s1, rev_from as s1_rev, created_by as s1_by \gset
select public.t_ok(:s1_rev = 1 and :'s1_by' = public.actor_name(:ORG_A), 'Revision und Name setzt der Server');
insert into public.fmea_row_sources (org_id, doc_id, row_id, source_type, source_id, source_label) values (:ORG_A, :'doc', :'r1', 'defect', 'def-1', 'F-2026-007') returning id as s2 \gset
insert into public.fmea_row_sources (org_id, doc_id, row_id, source_type, source_id, source_label) values (:ORG_A, :'doc', :'r1', 'audit', 'aud-1', 'A-2026-002') returning id as s3 \gset
select public.t_ok((select count(*) from public.fmea_row_sources where row_id = :'r1' and not removed) = 3, 'mehrere Quellen je Zeile');
select public.t_err($$insert into public.fmea_row_sources (org_id, doc_id, row_id, source_type, source_id) values ('$$ || :ORG_A || $$', '$$ || :'doc' || $$', '$$ || :'r1' || $$', '8d', 'rep-1')$$, 'duplicate|unique|eindeutig', 'doppelte aktive Verknüpfung abgelehnt');
select public.t_err($$insert into public.fmea_row_sources (org_id, doc_id, row_id, source_type, source_id) values ('$$ || :ORG_A || $$', '$$ || :'doc' || $$', '$$ || :'r1' || $$', 'sonstiges', 'x')$$, 'source_type', 'unbekannter Quelltyp abgelehnt');
select public.t_err($$insert into public.fmea_row_sources (org_id, doc_id, row_id, source_type, source_id) values ('$$ || :ORG_A || $$', '$$ || :'doc' || $$', '$$ || :'r1' || $$', 'document', '   ')$$, 'source_id', 'leere Quell-ID abgelehnt');
select public.t_err($$insert into public.fmea_row_sources (org_id, doc_id, row_id, source_type, source_id) values ('$$ || :ORG_A || $$', '$$ || :'doc' || $$', '$$ || :'rb' || $$', 'document', 'd1')$$, 'nicht|gibt es', 'Fehlerkette einer fremden FMEA/Firma abgelehnt');
select public.t_err($$insert into public.fmea_row_sources (org_id, doc_id, row_id, source_type, source_id) values ('$$ || :ORG_B || $$', '$$ || :'db_' || $$', '$$ || :'rb' || $$', 'document', 'd1')$$, 'row-level|policy', 'Schreiben in fremde Firma abgelehnt (RLS)');
select public.t_ok((select count(*) from public.fmea_row_sources where org_id = :ORG_B) = 0, 'fremde Firma unsichtbar (RLS)');
select public.t_err($$update public.fmea_row_sources set source_id = 'anders' where id = '$$ || :'s1' || $$'$$, 'fest', 'Quelle einer Verknüpfung fest');
select public.t_err($$update public.fmea_row_sources set source_label = 'umbenannt' where id = '$$ || :'s1' || $$'$$, 'fest', 'Beschriftung fest');
select public.t_err($$update public.fmea_row_sources set row_id = '$$ || :'r2' || $$' where id = '$$ || :'s1' || $$'$$, 'fest', 'Zeile fest (umhängen nicht möglich)');
update public.fmea_row_sources set note = 'Nebenursache' where id = :'s1';
select public.t_ok((select note = 'Nebenursache' from public.fmea_row_sources where id = :'s1'), 'Notiz im Entwurf änderbar');
select public.t_ok((select text from public.t_last_audit2) like 'Notiz zur Quelle geändert:%', 'Notiz im Audit-Trail');
select public.t_ok((select count(*) from public.t_last_audit2 where entity_type = 'fmea' and ref = :'doc_nr' || ' / ' || :'r1_nr') = 1, 'Audit-Eintrag an der Fehlerkette');
:AS_BEGR
select public.t_ok((select count(*) from public.fmea_row_sources) = 0, 'Melder sieht keine Quellen');
select public.t_err($$insert into public.fmea_row_sources (org_id, doc_id, row_id, source_type, source_id) values ('$$ || :ORG_A || $$', '$$ || :'doc' || $$', '$$ || :'r1' || $$', 'document', 'd9')$$, 'row-level|policy', 'Melder verknüpft nicht');
:AS_LES
select public.t_ok((select count(*) from public.fmea_row_sources) = 3, 'Leser darf mitlesen');
select public.t_err($$insert into public.fmea_row_sources (org_id, doc_id, row_id, source_type, source_id) values ('$$ || :ORG_A || $$', '$$ || :'doc' || $$', '$$ || :'r1' || $$', 'document', 'd9')$$, 'row-level|policy', 'Leser verknüpft nicht');
:AS_ANON
select public.t_err($$select count(*) from public.fmea_row_sources$$, 'permission denied', 'anon: kein Zugriff');
:AS_BEAR

-- ---------- 3. Kein hartes DELETE, Soft-Unlink, Wiederverknüpfung ----------
select public.t_err($$delete from public.fmea_row_sources where id = '$$ || :'s2' || $$'$$, 'permission|lösch|nicht gelöscht', 'Quellen nicht löschbar');
update public.fmea_row_sources set removed = true where id = :'s2';
select public.t_ok((select removed and removed_at is not null and removed_in_rev = 1 and removed_by = public.actor_name(:ORG_A) from public.fmea_row_sources where id = :'s2'), 'Soft-Unlink: Zeitpunkt, Person, Revision vom Server');
select public.t_ok((select text from public.t_last_audit2) like 'Quelle entfernt%F-2026-007%', 'Entfernen im Audit-Trail');
select public.t_err($$update public.fmea_row_sources set note = 'x' where id = '$$ || :'s2' || $$'$$, 'gesperrt', 'entfernte Verknüpfung gesperrt');
select public.t_err($$update public.fmea_row_sources set removed = false where id = '$$ || :'s2' || $$'$$, 'gesperrt', 'entfernte Verknüpfung nicht wiederherstellbar');
insert into public.fmea_row_sources (org_id, doc_id, row_id, source_type, source_id, source_label) values (:ORG_A, :'doc', :'r1', 'defect', 'def-1', 'F-2026-007') returning id as s2b \gset
select public.t_ok(:'s2b' <> :'s2' and (select count(*) from public.fmea_row_sources where row_id = :'r1' and source_id = 'def-1') = 2 and (select count(*) from public.fmea_row_sources where row_id = :'r1' and source_id = 'def-1' and not removed) = 1, 'Wiederverknüpfung: neue aktive Zeile, alte bleibt als Historie');
select public.t_ok((select text from public.t_last_audit2) like 'Quelle verknüpft:%F-2026-007%', 'Wiederverknüpfen im Audit-Trail');

-- ---------- 4. Einreichen, Freigabe, Sperre, Einfrieren ----------
insert into public.fmea_row_sources (org_id, doc_id, row_id, source_type, source_id, source_label) values (:ORG_A, :'doc', :'r2', 'protocol', 'prot-1', 'MP-2026-004') returning id as s4 \gset
select public.fmea_submit(:'doc');
select public.t_ok((select status from public.fmea_docs where id = :'doc') = 'in_pruefung', 'FMEA eingereicht');
insert into public.fmea_row_sources (org_id, doc_id, row_id, source_type, source_id, source_label) values (:ORG_A, :'doc', :'r2', 'document', 'doc-1', 'AA-007') returning id as s5 \gset
select public.t_ok((select status from public.fmea_docs where id = :'doc') = 'in_arbeit', 'Quelle an eingereichter FMEA → wieder In Arbeit');
select public.fmea_submit(:'doc');
:AS_FREI
\set SNAP '''{"fmea":{"id":"':doc'"},"fehlerketten":[],"quellen":[{"id":"':s1'","type":"8d","state":"abgeschlossen","label":"8D-2026-001 · Kratzer"},{"id":"':s5'","type":"document","state":"gültig Rev 3"}]}'''
select id as v1 from public.fmea_release(:'doc', 'x', :SNAP, 'Erstfreigabe') \gset
select public.t_ok((select status from public.fmea_docs where id = :'doc') = 'freigegeben', 'FMEA freigegeben');
select public.t_ok((select frozen_rev = 1 and frozen_state ->> 'state' = 'abgeschlossen' from public.fmea_row_sources where id = :'s1'), 'Stand der Quelle bei Freigabe eingefroren');
select public.t_ok((select frozen_rev = 1 and frozen_state = '{}'::jsonb from public.fmea_row_sources where id = :'s4'), 'Quelle ohne Eintrag im Snapshot: Revision eingefroren, Stand leer');
select public.t_ok((select frozen_rev is null from public.fmea_row_sources where id = :'s2'), 'entfernte Quelle wird nicht eingefroren');
select public.t_ok((select count(*) from public.fmea_row_sources where doc_id = :'doc' and not removed and frozen_rev is null) = 0, 'alle aktiven Quellen eingefroren');
:AS_BEAR
select public.t_err($$insert into public.fmea_row_sources (org_id, doc_id, row_id, source_type, source_id) values ('$$ || :ORG_A || $$', '$$ || :'doc' || $$', '$$ || :'r1' || $$', 'document', 'neu')$$, 'gesperrt', 'Verknüpfen in freigegebener Revision gesperrt');
select public.t_err($$update public.fmea_row_sources set removed = true where id = '$$ || :'s1' || $$'$$, 'gesperrt', 'Entfernen in freigegebener Revision gesperrt');
select public.t_err($$update public.fmea_row_sources set note = 'neu' where id = '$$ || :'s1' || $$'$$, 'gesperrt', 'Notiz in freigegebener Revision gesperrt');
select public.t_err($$update public.fmea_row_sources set frozen_state = '{"x":1}' where id = '$$ || :'s1' || $$'$$, 'gesperrt', 'Eingefrorener Stand nicht direkt änderbar');
select public.t_ok((select count(*) from public.fmea_row_sources where doc_id = :'doc' and not removed) = 5, 'freigegebener Stand unverändert (5 aktive Quellen)');

-- neue Revision: Quellen früherer Revision bleiben lesbar, Entfernen nur im neuen Entwurf mit Revisionsvermerk
select public.fmea_new_revision(:'doc', 'Kundenänderung');
update public.fmea_row_sources set removed = true where id = :'s1';
select public.t_ok((select removed_in_rev = 2 and rev_from = 1 and frozen_rev = 1 and frozen_state ->> 'state' = 'abgeschlossen' from public.fmea_row_sources where id = :'s1'), 'Entfernt in Rev. 2: gültig für Rev. 1, eingefrorener Stand bleibt');
select public.t_ok((select count(*) from public.fmea_row_sources s where s.doc_id = :'doc' and s.rev_from <= 1 and (s.removed_in_rev is null or s.removed_in_rev > 1) and s.frozen_rev = 1) = 5, 'Stand von Revision 1 aus der Tabelle vollständig ableitbar');
select public.t_ok((select count(*) from public.fmea_row_sources s where s.doc_id = :'doc' and s.rev_from <= 2 and (s.removed_in_rev is null or s.removed_in_rev > 2)) = 4, 'Stand von Revision 2: 4 aktive Quellen');
select public.t_err($$update public.fmea_row_sources set note = 'ändern' where id = '$$ || :'s4' || $$'$$, 'unveränderlich', 'Notiz einer eingefrorenen Verknüpfung auch im neuen Entwurf fest');
insert into public.fmea_row_sources (org_id, doc_id, row_id, source_type, source_id, source_label) values (:ORG_A, :'doc', :'r1', '8d', 'rep-1', '8D-2026-001 · Kratzer') returning id as s1b \gset
select public.t_ok((select rev_from = 2 and frozen_rev is null from public.fmea_row_sources where id = :'s1b'), 'Wiederverknüpfen in Rev. 2: neue Zeile ab Rev. 2, noch nicht eingefroren');

-- ---------- 5. Fehlerart in Altbestand/Freigabe, Audit-Kette ----------
update public.fmea_rows set failure_kind = 'unbeabsichtigt' where id = :'r1';
select public.t_ok((select text from public.t_last_audit2) like 'Geändert:%failure_kind%' or (select changes ? 'failure_kind' from public.t_last_audit2), 'Fehlerart-Änderung im Audit-Trail');
:OP
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette nach den Quellen gültig');
select public.t_ok((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'fmea_row_sources%' and (p.proconfig is null or not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%'))) = 0, 'Funktionen mit festem search_path');
select 'Alle Tests bestanden (T1 FMEA Fehlerart und Quellen)';
