-- Verhaltenstests AP 5b (Lesebestätigung: Unterweisung für Mitarbeitende ohne Konto, Teams als Zielgruppe). Läuft nach B3g.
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
:AS_FREI
select public.picklist_init(:ORG_A, '{"teams":[{"id":"teams:montage","label":"Montage"},{"id":"teams:stanzerei","label":"Stanzerei"}]}', 'Test') is not null as ok \gset
:OP
-- gültiges Dokument mit leerer Zielgruppe (aus 1i) und die Mitarbeitenden aus 1d
select d.id as doc, r.rev as vrev from public.documents d join public.document_revisions r on r.document_id = d.id and r.status = 'gueltig' where d.org_id = :ORG_A order by d.nr limit 1 \gset
select id as e_max from public.employees where org_id = :ORG_A and last_name = 'Muster' and active limit 1 \gset
select id as e_anna from public.employees where org_id = :ORG_A and last_name = 'Beispiel' and not active limit 1 \gset
select id as e_wera from public.employees where org_id = :ORG_A and last_name = 'Werker' limit 1 \gset
select id as e_fremd from public.employees where org_id = :'org_b' limit 1 \gset
insert into public.employees (org_id, first_name, last_name, personal_nr, team, position, start_date, created_by)
  values (:ORG_A, 'Stefan', 'Stanz', '3301', 'Stanzerei', 'Maschinenbediener', current_date, 'Test') returning id as e_stanz \gset

-- ---------- 1. Rechte ----------
:AS_BEGR
select public.t_err($$select public.dok_confirm_read_for('$$ || :'doc' || $$', array['$$ || :'e_max' || $$']::uuid[], '')$$, 'dürfen', 'Melder erfasst keine Unterweisung');
:AS_LES
select public.t_err($$select public.dok_confirm_read_for('$$ || :'doc' || $$', array['$$ || :'e_max' || $$']::uuid[], '')$$, 'dürfen', 'Leser erfasst keine Unterweisung');
:AS_BEAR
select public.t_err($$insert into public.document_reads (org_id, document_id, rev, employee_id, method, confirmed_by_user_id) values ('$$ || :'org_a' || $$', '$$ || :'doc' || $$', 1, '$$ || :'e_max' || $$', 'unterwiesen', auth.uid())$$, 'permission denied|vorgesehen|Funktion', 'kein direktes Schreiben');

-- ---------- 2. Unterweisung ----------
select public.t_err($$select public.dok_confirm_read_for('$$ || :'doc' || $$', array[]::uuid[], '')$$, 'mindestens eine', 'leere Auswahl abgelehnt');
select public.t_err($$select public.dok_confirm_read_for('$$ || :'doc' || $$', array['$$ || :'e_anna' || $$']::uuid[], '')$$, 'ausgeschieden', 'ausgeschiedene Person abgelehnt');
select public.t_err($$select public.dok_confirm_read_for('$$ || :'doc' || $$', array['$$ || :'e_fremd' || $$']::uuid[], '')$$, 'nicht gefunden', 'Person einer anderen Firma abgelehnt');
select public.dok_confirm_read_for(:'doc', array[:'e_max', :'e_wera', :'e_max']::uuid[], 'Unterweisung Frühschicht') as n1 \gset
select public.t_ok(:'n1' = '1', 'Max unterwiesen; Wera übersprungen (verknüpftes Konto hat selbst bestätigt), doppelte Auswahl zählt einmal');
select public.t_ok((select method = 'unterwiesen' and user_id is null and confirmed_by <> '' and confirmed_by_user_id = '00000000-0000-0000-0000-0000000000a4' and note = 'Unterweisung Frühschicht' and rev = :vrev and user_name like 'M. Muster%'
                      from public.document_reads where document_id = :'doc' and employee_id = :'e_max'), 'Name, Fassung, „bestätigt durch“ und Notiz vom Server');
select public.dok_confirm_read_for(:'doc', array[:'e_max']::uuid[], '') as n2 \gset
select public.t_ok(:'n2' = '0', 'zweite Unterweisung derselben Person ändert nichts');
select public.t_ok((select count(*) = 1 from public.audit_log where org_id = :ORG_A and entity_id = :'doc' and text like 'Unterweisung Rev. %1 Person bestätigt durch%Frühschicht%'), 'ein Audit-Eintrag je Unterweisung');
:OP
select public.t_err($$update public.document_reads set note = 'x' where employee_id = '$$ || :'e_max' || $$'$$, 'unveränderlich|frozen|vorgesehen|Funktion', 'Bestätigung unveränderlich');
select public.t_err($$delete from public.document_reads where employee_id = '$$ || :'e_max' || $$'$$, 'permission denied|nicht gelöscht|löschen', 'Bestätigung nicht löschbar');

-- ---------- 3. Zielgruppe mit Teams und Funktionen ----------
:AS_BEAR
insert into public.documents (org_id, kind, title, mode, owner, audience) values (:ORG_A, 'AA', 'Test 5b Stanzen rüsten', 'text', 'B. Muster', '["teams:stanzerei"]') returning id as doc2 \gset
:OP
insert into public.document_revisions (org_id, document_id, rev, purpose) values (:ORG_A, :'doc2', 1, 'Test 5b') ;
begin;
select public.qual_begin() as qp \gset
update public.document_revisions set status = 'gueltig', valid_from = current_date where document_id = :'doc2';
commit;
:AS_BEAR
select public.t_ok(public.dok_employee_in_audience(:'doc2', :'e_stanz') and not public.dok_employee_in_audience(:'doc2', :'e_max'), 'Team-Zielgruppe: Stanzerei ja, Montage nein');
select public.t_err($$select public.dok_confirm_read_for('$$ || :'doc2' || $$', array['$$ || :'e_max' || $$']::uuid[], '')$$, 'Zielgruppe', 'Person außerhalb der Zielgruppe abgelehnt');
select public.t_ok(public.dok_confirm_read_for(:'doc2', array[:'e_stanz']::uuid[], '') = 1, 'Team-Mitglied unterwiesen');
:OP
update public.picklist_items set label = 'Stanzen & Biegen', former_labels = array['Stanzerei'] where org_id = :ORG_A and list_key = 'teams' and item_key = 'teams:stanzerei';
update public.documents set audience = '["Vorarbeiter"]' where id = :'doc2';
:AS_BEAR
select public.t_ok(public.dok_employee_in_audience(:'doc2', :'e_max') and not public.dok_employee_in_audience(:'doc2', :'e_stanz'), 'Funktions-Zielgruppe (Vorarbeiter)');
:OP
update public.documents set audience = '["teams:stanzerei"]' where id = :'doc2';
:AS_BEAR
select public.t_ok(public.dok_employee_in_audience(:'doc2', :'e_stanz'), 'Team über früheren Namen erkannt');

-- ---------- 4. Lesen (RLS) ----------
:AS_BEGR
select public.t_ok((select count(*) from public.document_reads where employee_id = :'e_max') = 0, 'Melder sieht fremde Unterweisungen nicht');
:OP
:AS_BEAR
select public.t_err($$select public.dok_confirm_read_for('$$ || :'doc2' || $$', array['$$ || :'e_wera' || $$']::uuid[], '')$$, 'Zielgruppe', 'Wera (Montage) nicht in Stanzerei');
:OP
update public.documents set audience = '[]' where id = :'doc2';
:AS_BEAR
select public.t_ok(public.dok_confirm_read_for(:'doc2', array[:'e_wera']::uuid[], '') = 1, 'Wera unterwiesen');
:AS_BEGR
select public.t_ok((select count(*) from public.document_reads where employee_id = :'e_wera') = 1, 'Melder sieht die Unterweisung seines verknüpften Profils');
select public.t_ok((public.dok_confirm_read(:'doc2')).employee_id = :'e_wera', 'eigene Bestätigung danach liefert die Unterweisung (keine doppelte)');
select public.t_ok((select count(*) from public.document_reads where document_id = :'doc2' and user_id = auth.uid()) = 0, 'keine zweite Zeile für das Konto');
:AS_LES
select public.t_ok((select count(*) > 0 from public.document_reads where method = 'unterwiesen'), 'Leser sieht Unterweisungen (Nachweis)');
:OP
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (5b)';
