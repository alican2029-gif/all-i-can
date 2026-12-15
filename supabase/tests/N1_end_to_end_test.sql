-- Geschlossener End-to-End-Test vor Phase F (frische Firma, unabhängig von allen anderen Tests; nur lokal, nie in Live-Supabase).
-- Hauptfluss: Meldung → Analyse → Maßnahme → 8D (Freigabe) → Dokument → Unterweisung/Schulung → Übergabe → Benachrichtigung,
-- dazu Phase E: eigener Nummernkreis, Server-Pflichtprüfung beim Abschließen, Vertretung „im Auftrag“, Massenbearbeitung,
-- alle 7 Rechte-Stufen (Host, Administrator, Bearbeiten & Freigeben, Bearbeiten, Begrenzt, Nur lesen, Tablet), Mandantentrennung,
-- Audit-Kette, Löschschutz und Rücksetzen auf den Ausgangszustand. Kein Zugriff auf n8n, KI oder das Netz.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

create or replace function public.t_ok(p boolean, p_label text) returns void language plpgsql as $$
begin if p is distinct from true then raise exception 'TEST FEHLGESCHLAGEN: %', p_label; end if; end $$;
create or replace function public.t_err(p_sql text, p_pattern text, p_label text) returns void language plpgsql as $$
begin
  begin execute p_sql;
  exception when others then
    if sqlerrm !~* p_pattern then raise exception 'TEST FEHLGESCHLAGEN: % – falsche Meldung: %', p_label, sqlerrm; end if;
    return;
  end;
  raise exception 'TEST FEHLGESCHLAGEN: % – kein Fehler', p_label;
end $$;
grant execute on function public.t_ok(boolean, text), public.t_err(text, text, text) to authenticated, anon;

\set N_HOST '''00000000-0000-0000-0000-00000000e201'''
\set N_ADMIN '''00000000-0000-0000-0000-00000000e202'''
\set N_FREI '''00000000-0000-0000-0000-00000000e203'''
\set N_BEAR '''00000000-0000-0000-0000-00000000e204'''
\set N_BEGR '''00000000-0000-0000-0000-00000000e205'''
\set N_LES '''00000000-0000-0000-0000-00000000e206'''
\set N_TAB '''00000000-0000-0000-0000-00000000e2d1'''
\set N_FREMD '''00000000-0000-0000-0000-00000000e2f1'''
\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000e201","role":"authenticated"}'', false); set role authenticated;'
\set AS_ADMIN 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000e202","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000e203","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000e204","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEGR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000e205","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000e206","role":"authenticated"}'', false); set role authenticated;'
\set AS_TAB   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000e2d1","role":"authenticated","session_id":"sess-n1"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000e2f1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', ''{"role":"anon"}'', false); set role anon;'
\set AS_SRV   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'

-- =====================================================================================================
-- 0. Aufbau: frische Firma, sechs Personenkonten, ein Tablet, eine fremde Firma
-- =====================================================================================================
:OP
insert into auth.users (id, email) values (:N_HOST, 'host@n1.muster-fertigung.test'), (:N_ADMIN, 'admin@n1.muster-fertigung.test'), (:N_FREI, 'qm@n1.muster-fertigung.test'),
  (:N_BEAR, 'bearb@n1.muster-fertigung.test'), (:N_BEGR, 'werker@n1.muster-fertigung.test'), (:N_LES, 'auditor@n1.muster-fertigung.test'),
  (:N_TAB, 'geraet-n1@geraete.allican.invalid'), (:N_FREMD, 'host@n1.beispiel-werk.test');
select public.org_create('Muster Fertigung GmbH (E2E)', 'n1-e2e', :N_HOST, 'Hanna', 'Host') as org \gset
select public.org_create('Beispiel Werk GmbH (E2E)', 'n1-fremd', :N_FREMD, 'Fritz', 'Fremd') as org_f \gset
\set ORG '''':org''''
select public.org_today(:ORG) as today \gset
select extract(year from :'today'::date)::int as yr \gset
:AS_HOST
insert into public.memberships (org_id, user_id, level, first_name, last_name, personnel_no) values (:ORG, :N_ADMIN, 'admin', 'Anton', 'Admin', '9002');
insert into public.memberships (org_id, user_id, level, first_name, last_name, personnel_no) values (:ORG, :N_FREI, 'freigabe', 'Frieda', 'Freigabe', '9003');
insert into public.memberships (org_id, user_id, level, first_name, last_name, personnel_no, position) values (:ORG, :N_BEAR, 'bearbeiten', 'Bert', 'Bearbeiter', '9004', 'QS');
insert into public.memberships (org_id, user_id, level, first_name, last_name, areas, personnel_no) values (:ORG, :N_BEGR, 'begrenzt', 'Wera', 'Werker', array['fehler', 'dokumente', 'uebergabe'], '9005');
insert into public.memberships (org_id, user_id, level, first_name, last_name, personnel_no) values (:ORG, :N_LES, 'lesen', 'Ludwig', 'Leser', '9006');
:AS_ADMIN
select public.device_register(:ORG, :N_TAB, 'N1 Tablet', 'frei') as reg \gset
select (:'reg'::jsonb)->>'code' as code \gset
:AS_SRV
select public.device_pair_claim(:'code') is not null as paired \gset
:AS_ADMIN
select public.picklist_init(:ORG, '{"qualiKategorien":[{"id":"qualiKategorien:sicherheit","label":"Sicherheit"}],"risikoKategorien":[{"id":"risikoKategorien:prozess","label":"Prozess"}],"sfmBereiche":[{"id":"sfmBereiche:montage","label":"Montage"}]}', 'Anton Admin') is not null as ok \gset
select public.t_ok(:'paired' = 't' and :'ok' = 't', 'Aufbau: Tablet gekoppelt, Auswahllisten angelegt');
:OP
insert into public.workplaces (org_id, team, name) values (:ORG, 'Montage', 'N1 Montageplatz');
select id as wp from public.workplaces where org_id = :ORG and name = 'N1 Montageplatz' \gset
select count(*) as n_aud_start from public.audit_log where org_id = :ORG \gset
select public.t_ok((select count(*) = 7 from public.memberships where org_id = :ORG and active), 'Aufbau: Host, Administrator, Freigabe, Bearbeiten, Begrenzt, Lesen und Tablet aktiv');
select coalesce((select number_formats::text from public.org_settings where org_id = :ORG), '{}') as nf, coalesce((select required_fields::text from public.org_settings where org_id = :ORG), '{}') as rf \gset
select public.t_ok(:'nf' = '{}' and :'rf' = '{}', 'Ausgangszustand: keine eigenen Nummernkreise, keine Pflichtprüfung');

-- =====================================================================================================
-- 1. Rechte-Stufen quer: Verwaltung nur Host/Administrator, Freigabe nur ab Stufe 3, Lesen nur lesen
-- =====================================================================================================
create temp table n1_admin_calls (k text, sql_text text);
insert into n1_admin_calls values
  ('number',   format('select public.number_formats_save(%L, ''{}''::jsonb)', :'org')),
  ('counter',  format('select public.counter_set(%L, ''defect'', 100)', :'org')),
  ('required', format('select public.required_fields_save(%L, ''defect'', null)', :'org')),
  ('bulk',     format('select public.bulk_preview(%L, ''lieferanten'', array[gen_random_uuid()], ''deactivate'')', :'org'));
grant select on n1_admin_calls to authenticated, anon;
select count(*) as n_calls from n1_admin_calls \gset
create or replace function pg_temp.n1_rights_denied() returns int language plpgsql as $$
declare r record; n int := 0;
begin
  for r in select * from n1_admin_calls loop
    begin execute r.sql_text; exception when others then if sqlerrm ~* 'Host und Administrator|nicht berechtigt|Berechtigung|permission denied' then n := n + 1; end if; end;
  end loop;
  return n;
end $$;
grant execute on function pg_temp.n1_rights_denied() to authenticated, anon;
:AS_FREI
select pg_temp.n1_rights_denied() as dn_frei \gset
:AS_BEAR
select pg_temp.n1_rights_denied() as dn_bear \gset
:AS_BEGR
select pg_temp.n1_rights_denied() as dn_begr \gset
:AS_LES
select pg_temp.n1_rights_denied() as dn_les \gset
:AS_TAB
select pg_temp.n1_rights_denied() as dn_tab \gset
:AS_FREMD
select pg_temp.n1_rights_denied() as dn_fremd \gset
:AS_ANON
select pg_temp.n1_rights_denied() as dn_anon \gset
:OP
select public.t_ok(:dn_frei = :n_calls and :dn_bear = :n_calls and :dn_begr = :n_calls and :dn_les = :n_calls and :dn_tab = :n_calls and :dn_fremd = :n_calls and :dn_anon = :n_calls,
  'Verwaltungsfunktionen (Nummernkreise, Zähler, Pflichtfelder, Massenbearbeitung): Stufen 3 bis 6, Tablet, fremde Firma und anon abgelehnt (' || :dn_frei || '/' || :dn_bear || '/' || :dn_begr || '/' || :dn_les || '/' || :dn_tab || '/' || :dn_fremd || '/' || :dn_anon || ' von ' || :n_calls || ')');

-- =====================================================================================================
-- 2. Phase E zuerst einstellen: eigener Nummernkreis (E2), Server-Pflichtprüfung beim Abschließen (E2), Vertretung (E3)
-- =====================================================================================================
:AS_HOST
select public.number_formats_save(:ORG, '{"defect":{"prefix":"FM","year":false,"digits":5,"reset":true}}'::jsonb) is not null as ok \gset
:AS_ADMIN
select public.required_fields_save(:ORG, 'defect', '{"article":"aus","blocked":"aus","delivery_date":"aus","description":"aus","fehlerbild":"aus","photos":"aus","location":"aus","product_group":"aus","qty":"aus","batch":"abschliessen"}'::jsonb) is not null as ok2 \gset
:AS_HOST
select public.deputy_save(:ORG, :N_FREI, :N_ADMIN, :'today'::date, :'today'::date + 3, 'Urlaub Frieda') as dep \gset
:OP
select public.t_ok((select number_formats->'defect'->>'prefix' = 'FM' from public.org_settings where org_id = :ORG)
  and (select required_fields->'defect'->'fields'->>'batch' = 'abschliessen' from public.org_settings where org_id = :ORG)
  and public.deputy_of(:ORG, :N_FREI::uuid) = :N_ADMIN::uuid, 'Phase E eingestellt: Nummernkreis FM, Pflichtfeld „Charge“ beim Abschließen, Admin vertritt Freigabe');
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG and entity_type = 'settings' and text like 'Nummernkreis%')
  and exists (select 1 from public.audit_log where org_id = :ORG and entity_type = 'settings' and text like 'Pflichtfelder%')
  and exists (select 1 from public.audit_log where org_id = :ORG and entity_type = 'vertretung'), 'Audit: Nummernkreis, Pflichtfelder und Vertretung protokolliert');

-- =====================================================================================================
-- 3. Hauptfluss: Meldung → Analyse → Maßnahme → 8D (Freigabe)
-- =====================================================================================================
-- 3a Meldung durch den Werker (Stufe 5): Nummer im eigenen Format
:AS_BEGR
insert into public.defects (org_id, error_type, location, description, qty) values (:ORG, 'Kratzer', 'Montage', 'N1 Gehäuse verkratzt', 3) returning id as d1, nr as d1_nr \gset
select public.t_ok(:'d1_nr' = 'FM-00001', 'Meldung: eigener Nummernkreis ' || :'d1_nr');
insert into public.defects (org_id, error_type) values (:ORG, 'Grat') returning id as d2, nr as d2_nr \gset
select public.t_ok(:'d2_nr' = 'FM-00002', 'zweite Meldung: nächste Nummer ' || :'d2_nr' || ' (Pflichtfeld „Charge“ greift erst beim Abschließen)');
-- 3b Analyse und Maßnahme durch Bearbeiten (Stufe 4)
:AS_BEAR
select (public.analysis_start(:'d1')).id as a1 \gset
update public.analyses set root_cause = 'N1 Werkzeug verschlissen' where id = :'a1';
insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due) values (:ORG, 'analysis', :'a1', 'Analyse', 'N1 Werkzeug tauschen', 'B. Bearbeiter', (:'today'::date + 7)) returning id as m1 \gset
select (public.report_create(:'a1', ('{"title":"N1 Kratzer","d1_leader":"B. Bearbeiter","d2_problem":"Gehäuse verkratzt","start_date":"' || :'today' || '","is_not":{},"effort":[],"decision":{"goal":""},"d7_checks":{}}')::jsonb)).id as r1 \gset
select public.t_ok((select nr ~ ('^8D-' || :yr || '-\d{3,}$') and status = 'in_arbeit' from public.reports_8d where id = :'r1'), '8D aus der Analyse angelegt');
select public.report_set_status(:'r1', 'in_pruefung') is not null as x1 \gset
-- Stufe 4 gibt nicht frei
select public.t_err($$select public.report_set_status('$$ || :'r1' || $$', 'freigegeben')$$, 'Freigeben darf nur', 'Bearbeiten gibt den 8D nicht frei');
-- 3c Vertretung: Administrator gibt im Auftrag der abwesenden Frieda frei; erst die Pflichtprüfung (Charge leer), dann ausfüllen
:AS_ADMIN
select public.deputy_act_log(:ORG, :N_FREI, '8d', :'r1', '8D N1 Kratzer', 'freigegeben') is not null as x2 \gset
select public.t_err($$select public.report_set_status('$$ || :'r1' || $$', 'freigegeben')$$, 'Pflichtfeld fehlt', 'Freigabe abgelehnt, solange das Pflichtfeld „Charge“ leer ist');
:AS_BEAR
update public.defects set batch = 'CH-N1-001' where id = :'d1';
:AS_ADMIN
select (public.report_set_status(:'r1', 'freigegeben')).approved_by as apb \gset
select public.t_ok((select status = 'freigegeben' from public.defects where id = :'d1') and :'apb' like 'A. Admin%', '8D freigegeben, Meldung abgeschlossen, Name der handelnden Person: ' || :'apb');
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG and entity_type = 'vertretung' and text = 'A. Admin im Auftrag von F. Freigabe: freigegeben – 8D N1 Kratzer')
  and (select count(*) = 1 from public.deputy_acts where org_id = :ORG and absent_user = :N_FREI::uuid and ref_type = '8d'), 'Audit-Eintrag „A. Admin im Auftrag von F. Freigabe“, Rückkehr-Protokoll');
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG and entity_type = '8d' and entity_id = :'r1' and action = 'status' and changes->'status'->>'new' = 'freigegeben'), '8D-Freigabe im Audit-Trail (Name, Rolle, Zeit)');
:AS_BEAR
update public.measures set done_at = now() where id = :'m1';
select public.t_ok((select done_at is not null from public.measures where id = :'m1'), 'Maßnahme erledigt (Zeitpunkt vom Server)');

-- =====================================================================================================
-- 4. Dokument (Vier-Augen-Freigabe mit Siegel), Unterweisung und Schulung
-- =====================================================================================================
:AS_BEAR
insert into public.documents (org_id, nr, kind, title, mode, owner, review_months) values (:ORG, '', 'VA', 'N1 Lenkung dokumentierter Information', 'text', 'Q. Leitung', 12) returning id as dk, nr as dk_nr \gset
insert into public.document_revisions (org_id, document_id, rev, purpose) values (:ORG, :'dk', 1, 'N1 Regelt Erstellung, Prüfung und Freigabe') returning id as rv, created_by as rv_by \gset
update public.document_revisions set scope = 'Alle Standorte' where id = :'rv';
select public.t_ok(:'dk_nr' <> '', 'Dokument angelegt, Nummer vom Server: ' || :'dk_nr');
select public.dok_submit(:'dk') is not null as xs \gset
select '{"nr":' || to_json(:'dk_nr'::text)::text || ',"kind":"VA","title":"N1 Lenkung dokumentierter Information","rev":1,"purpose":"N1 Regelt Erstellung, Prüfung und Freigabe","scope":"Alle Standorte","steps":[],"body":"","related":"","flow":null,"extVersion":"","file":null,"changeReason":"","createdBy":' || to_json(:'rv_by'::text)::text || '}' as body1 \gset
select public.t_err($$select public.dok_approve('$$ || :'dk' || $$', '$$ || :'body1' || $$')$$, 'Freigabe|Berechtigung|dürfen', 'Bearbeiten gibt das Dokument nicht frei');
:AS_LES
select public.t_err($$select public.dok_approve('$$ || :'dk' || $$', '$$ || :'body1' || $$')$$, 'Freigabe|Berechtigung|dürfen', 'Lesen gibt das Dokument nicht frei');
:AS_TAB
select public.t_err($$select public.dok_approve('$$ || :'dk' || $$', '$$ || :'body1' || $$')$$, 'Freigabe|Berechtigung|dürfen', 'Tablet gibt das Dokument nicht frei');
:AS_FREI
select public.dok_approve(:'dk', :'body1') is not null as xa \gset
select public.t_ok((select status = 'gueltig' and valid_from = :'today'::date and not self_approved and hash ~ '^[0-9a-f]{64}$' from public.document_revisions where id = :'rv'), 'Dokument freigegeben: gültig ab heute, Vier-Augen, SHA-256-Siegel');
:AS_HOST
select public.t_ok((select count(*) = 1 and bool_and(ok) from public.dokumente_verify(:ORG)), 'Siegel des Dokuments gültig (dokumente_verify)');
:AS_FREI
select public.t_err($$update public.document_revisions set purpose = 'manipuliert' where id = '$$ || :'rv' || $$'$$, 'nicht mehr änderbar', 'freigegebenes Dokument unveränderlich');
-- Mitarbeitende, Unterweisung (Lesebestätigung) und Schulung
:AS_BEAR
select public.employee_save(:ORG, ('{"id":"11111111-1111-4111-8111-0000000000e1","firstName":"Max","lastName":"Muster","personalNr":"9101","team":"Montage","position":"Monteur","startDate":"2026-01-05","extraSkills":[],"exemptSkills":[]}')::jsonb, '{}') is not null as xe \gset
select '11111111-1111-4111-8111-0000000000e1' as e1 \gset
select public.dok_confirm_read_for(:'dk', array[:'e1'::uuid], 'N1 Unterweisung Frühschicht') as n_read \gset
select public.t_ok(:'n_read' = '1' and (select method = 'unterwiesen' and confirmed_by <> '' from public.document_reads where document_id = :'dk' and employee_id = :'e1'), 'Unterweisung zum Dokument erfasst, bestätigt durch die handelnde Person');
insert into public.skills (org_id, name, category, interval_months, teams) values (:ORG, 'N1 Unterweisung Arbeitssicherheit', 'qualiKategorien:sicherheit', 12, array['*']) returning id as sk \gset
select public.training_session_plan(:ORG, ('{"skillId":"' || :'sk' || '","date":"' || :'today' || '","time":"07:30","durationMin":60,"location":"Schulungsraum","trainer":"Sicherheitsfachkraft","participants":["' || :'e1' || '"],"note":""}')::jsonb) as ts \gset
select public.t_err($$select public.training_session_complete('$$ || :'ts' || $$', array['$$ || :'e1' || $$']::uuid[], false, '')$$, 'Wirksamkeit', 'Schulung: Abschluss ohne Wirksamkeitsprüfung abgelehnt');
select public.training_session_complete(:'ts', array[:'e1'::uuid], true, 'N1 Fragen geprüft') is not null as xc \gset
select public.t_ok((select status = 'geschult' and valid_until = (:'today'::date + interval '12 months')::date from public.training_records where session_id = :'ts' and employee_id = :'e1'), 'Schulung: geschult, gültig 12 Monate');
:AS_LES
select public.t_err($$select public.dok_confirm_read_for('$$ || :'dk' || $$', array['$$ || :'e1' || $$']::uuid[], '')$$, 'dürfen', 'Lesen erfasst keine Unterweisung');

-- =====================================================================================================
-- 5. Schichtübergabe (Werker übergibt, Bearbeiten übernimmt)
-- =====================================================================================================
:AS_BEGR
select (public.handover_open(:ORG, 'arbeitsplatz', :'wp')).id as h1 \gset
insert into public.shift_handover_items (org_id, handover_id, kind, text, open) values (:ORG, :'h1', 'stoerung', 'N1 Spanner klemmt, Instandhaltung informiert', true);
select (public.handover_submit(:'h1', 'gelb', 'N1 Spanner klemmt, sonst normal')).status as st1 \gset
select public.t_ok(:'st1' = 'uebergeben', 'Übergabe durch Begrenzt (Bereich Schichtübergabe) mit Ampel gelb');
:AS_LES
select public.t_err($$select public.handover_open('$$ || :'org' || $$', 'arbeitsplatz', '$$ || :'wp' || $$')$$, 'Berechtigung', 'Lesen öffnet keine Übergabe');
:AS_BEAR
select (public.handover_take(:'h1', 'N1 übernommen, Spanner wird getauscht')).status as st2 \gset
select public.t_ok(:'st2' = 'uebernommen', 'Übernahme durch eine andere Person (Bearbeiten)');
-- zweite, nicht übernommene Übergabe für die Erinnerung
:AS_BEGR
select (public.handover_open(:ORG, 'bereich', null, 'sfmBereiche:montage')).id as h2 \gset
select (public.handover_submit(:'h2', 'gelb', 'N1 Bereich Montage: Vorrichtung wackelt')).status as st3 \gset

-- =====================================================================================================
-- 6. Benachrichtigung: Erinnerung nach Ablauf der Frist, Kopie an die Vertretung, lesen
-- =====================================================================================================
:AS_ADMIN
update public.org_settings set notify = '{"handoverRemindMin": 60, "mail": true, "handoverTo": []}' where org_id = :ORG;
:OP
select set_config('allican.qual', 'on', false);
update public.shift_handovers set handed_at = now() - interval '61 minutes' where id = :'h2';
select set_config('allican.qual', '', false);
:AS_BEAR
select public.notify_due_handovers(:ORG) as n_due \gset
select public.t_ok(:n_due >= 3, 'Erinnerung: Host, Administrator und Freigabe benachrichtigt (' || :n_due || ')');
:OP
select public.t_ok((select count(*) = 1 from public.notifications where org_id = :ORG and user_id = :N_FREI::uuid and ref_id = :'h2' and title not like 'In Vertretung%')
  and (select count(*) = 1 from public.notifications where org_id = :ORG and user_id = :N_ADMIN::uuid and ref_id = :'h2' and title not like 'In Vertretung%')
  and (select count(*) = 1 from public.notifications where org_id = :ORG and user_id = :N_ADMIN::uuid and title like 'In Vertretung für F. Freigabe:%'), 'Benachrichtigungen: Original je Person, dazu eine Kopie an die Vertretung („In Vertretung für F. Freigabe“)');
select public.t_ok((select count(*) = 0 from public.notifications where org_id = :ORG and user_id in (:N_BEGR::uuid, :N_LES::uuid, :N_TAB::uuid, :N_BEAR::uuid)), 'keine Benachrichtigung für Begrenzt, Lesen, Tablet und Bearbeiten (nicht Empfänger)');
select public.t_ok(not exists (select 1 from public.notifications where org_id = :ORG and mail_status not in ('offen', 'nicht_noetig', 'ohne_adresse')) , 'Mails warten nur in der Warteschlange (kein Versand ohne n8n)');
:AS_ADMIN
select public.t_ok(public.notification_read_all(:ORG) >= 2, 'Administrator liest seine Benachrichtigungen (Original und Kopie)');
:AS_FREI
select public.t_ok(public.notification_read_all(:ORG) = 1, 'Freigabe liest die eigene Benachrichtigung');
:AS_BEGR
select public.t_ok((select count(*) = 0 from public.notifications), 'Begrenzt sieht keine fremden Benachrichtigungen');

-- =====================================================================================================
-- 7. Rechte-Stufen im Hauptfluss: melden, lesen, Tablet
-- =====================================================================================================
create temp table n1_matrix (who text, can_report boolean, defects_seen int, reports_seen int, docs_seen int, employees_seen int, others_seen int);
grant insert, select on n1_matrix to authenticated;
create or replace function pg_temp.n1_probe(p_who text) returns void language plpgsql as $$
declare v_ok boolean := true;
begin
  begin insert into public.defects (org_id, error_type) values ((select id from public.organizations where slug = 'n1-e2e'), 'N1 Probe ' || p_who);
  exception when insufficient_privilege or others then v_ok := false; end;
  insert into n1_matrix values (p_who, v_ok, (select count(*) from public.defects), (select count(*) from public.reports_8d), (select count(*) from public.documents), (select count(*) from public.employees), (select count(*) from public.defects where error_type like 'N1 Probe%' and error_type <> 'N1 Probe ' || p_who));
end $$;
grant execute on function pg_temp.n1_probe(text) to authenticated;
:AS_HOST
select pg_temp.n1_probe('host');
:AS_ADMIN
select pg_temp.n1_probe('admin');
:AS_FREI
select pg_temp.n1_probe('freigabe');
:AS_BEAR
select pg_temp.n1_probe('bearbeiten');
:AS_BEGR
select pg_temp.n1_probe('begrenzt');
:AS_LES
select pg_temp.n1_probe('lesen');
:AS_TAB
select pg_temp.n1_probe('tablet');
:OP
select public.t_ok((select bool_and(can_report) from n1_matrix where who in ('host', 'admin', 'freigabe', 'bearbeiten', 'begrenzt'))
  and not (select can_report from n1_matrix where who = 'lesen') and not (select can_report from n1_matrix where who = 'tablet'), 'Melden: Stufen 1 bis 5 ja, Nur lesen und Tablet nein');
select public.t_ok((select reports_seen = 1 and employees_seen = 1 from n1_matrix where who in ('host') ) and (select reports_seen = 1 and docs_seen = 1 from n1_matrix where who = 'lesen')
  and (select reports_seen = 1 from n1_matrix where who = 'freigabe') and (select reports_seen = 1 from n1_matrix where who = 'bearbeiten'), 'Lesen: Stufen 1 bis 4 und Nur lesen sehen den 8D, das Dokument und die Mitarbeitenden');
select public.t_ok((select reports_seen = 0 and employees_seen = 0 and others_seen = 0 from n1_matrix where who = 'begrenzt'), 'Begrenzt: sieht nur eigene Meldungen, keine 8D, keine Mitarbeitenden');
select public.t_ok((select others_seen = 1 from n1_matrix where who = 'admin') and (select others_seen = 5 from n1_matrix where who = 'lesen') and (select others_seen = 0 from n1_matrix where who = 'tablet'),
  'Administrator und Nur lesen sehen alle fremden Meldungen, das Tablet keine');
select public.t_ok((select defects_seen = 0 and reports_seen = 0 and employees_seen = 0 and docs_seen = 1 from n1_matrix where who = 'tablet'), 'Tablet: keine Meldungen, 8D und Mitarbeitenden, nur das gültige Dokument');
:AS_ADMIN
select count(*) as n_def_all from public.defects \gset
:AS_LES
select count(*) as n_def_les from public.defects \gset
:AS_TAB
select count(*) as n_aud_tab from public.audit_log where entity_type in ('defect', '8d') \gset
:OP
select public.t_ok(:n_def_les >= 3 and :n_def_all >= :n_def_les - 1, 'Nur lesen sieht alle Meldungen, ändern darf sie nicht');
select public.t_ok(:n_aud_tab = 0, 'Tablet sieht keinen Audit-Trail der Meldungen und 8D');
:AS_LES
update public.defects set location = 'Lesen ändert' where id = :'d1';
select public.t_ok((select location = 'Montage' from public.defects where id = :'d1'), 'Nur lesen ändert keine Meldung');
:AS_TAB
select public.t_err($$insert into public.documents (org_id, kind, title) values ('$$ || :'org' || $$', 'VA', 'Tablet-Dokument')$$, 'row-level|permission|policy', 'Tablet legt kein Dokument an');
:AS_ANON
select public.t_err($$select count(*) from public.defects$$, 'permission', 'anon sieht keine Meldungen');
select public.t_err($$select public.handover_open('$$ || :'org' || $$', 'arbeitsplatz', '$$ || :'wp' || $$')$$, 'permission', 'anon öffnet keine Übergabe');

-- =====================================================================================================
-- 8. Massenbearbeitung (E4): Vorschau, Ausführen, Sammel-Eintrag, wieder aktivieren
-- =====================================================================================================

:OP
select count(*) as n_aud_b0 from public.audit_log where org_id = :ORG and entity_type = 'massenbearbeitung' \gset
:AS_ADMIN
select public.bulk_preview(:ORG, 'qualifikationen', array[:'sk']::uuid[], 'deactivate') as pv \gset
select public.t_ok((:'pv'::jsonb->>'blocked')::int = 0 and :'pv'::jsonb->>'check' is not null, 'Vorschau ändert nichts und liefert einen Prüfwert');
select public.t_ok((select active from public.skills where id = :'sk'), 'nach der Vorschau ist die Qualifikation unverändert aktiv');
select public.bulk_apply(:ORG, 'qualifikationen', array[:'sk']::uuid[], 'deactivate', '', :'pv'::jsonb->>'check', true) is not null as xb \gset
select public.t_ok(not (select active from public.skills where id = :'sk'), 'Massenbearbeitung: Qualifikation deaktiviert (nie gelöscht)');
select public.bulk_preview(:ORG, 'qualifikationen', array[:'sk']::uuid[], 'activate') as pv2 \gset
select public.bulk_apply(:ORG, 'qualifikationen', array[:'sk']::uuid[], 'activate', '', :'pv2'::jsonb->>'check', true) is not null as xb2 \gset
select public.t_ok((select active from public.skills where id = :'sk'), 'Massenbearbeitung: wieder aktiviert (Rücksetzen)');
:OP
select public.t_ok((select count(*) = :n_aud_b0 + 2 from public.audit_log where org_id = :ORG and entity_type = 'massenbearbeitung'), 'Audit: genau ein Sammel-Eintrag je Lauf');

-- =====================================================================================================
-- 9. Gesamtprüfungen: Audit-Kette, Stammdaten-Protokoll, Löschschutz, Mandantentrennung
-- =====================================================================================================
select public.t_ok((select ok from public.audit_verify(:ORG)), 'Audit-Kette der frischen Firma intakt (audit_verify)');
select public.t_ok((select ok from public.master_data_verify(:ORG)), 'Stammdaten-Protokoll intakt (master_data_verify)');
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG) > :n_aud_start + 25, 'Audit-Trail wächst mit jedem Schritt (' || (select count(*) from public.audit_log where org_id = :ORG) || ' Einträge)');
select public.t_ok(not exists (select 1 from public.audit_log where org_id = :ORG and (by_name is null or by_name = '') and entity_type not in ('geraet')), 'jeder Eintrag mit Name und Rolle der handelnden Person');
select public.t_err($$delete from public.defects where org_id = '$$ || :'org' || $$'$$, 'permission|Löschen|löschen', 'Meldungen nicht löschbar (auch nicht als Betreiber)');
select public.t_err($$delete from public.audit_log where org_id = '$$ || :'org' || $$'$$, 'permission|Löschen|löschen|unveränderlich', 'Audit-Trail nicht löschbar');
-- fremde Firma sieht keine Zeile der frischen Firma (alle Tabellen mit org_id)
create or replace function pg_temp.n1_foreign(p_org uuid) returns text language plpgsql as $$
declare t record; n bigint; v_bad text := '';
begin
  for t in select c.relname::text rel from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
            where ns.nspname = 'public' and c.relkind = 'r' and c.relname not like 't\_%' and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped) loop
    begin execute format('select count(*) from public.%I where org_id = $1', t.rel) into n using p_org;
    exception when insufficient_privilege then n := 0; end;
    if n > 0 then v_bad := v_bad || t.rel || '=' || n || ' '; end if;
  end loop;
  return v_bad;
end $$;
grant execute on function pg_temp.n1_foreign(uuid) to authenticated, anon;
:AS_FREMD
select pg_temp.n1_foreign(:ORG) as bad_f \gset
:AS_ANON
select pg_temp.n1_foreign(:ORG) as bad_a \gset
:OP
select public.t_ok(:'bad_f' = '' and :'bad_a' = '', 'fremde Firma und anon sehen keine Zeile der frischen Firma (' || :'bad_f' || :'bad_a' || ')');
select public.t_ok(not exists (select 1 from public.notifications n where n.org_id = :ORG and n.user_id = :N_FREMD::uuid), 'keine Benachrichtigung an die fremde Firma');

-- =====================================================================================================
-- 10. Zurücksetzen auf den Ausgangszustand (deaktivieren/beenden, nie löschen)
-- =====================================================================================================
:AS_ADMIN
select public.required_fields_save(:ORG, 'defect', null) is not null as r1 \gset
:AS_HOST
select public.number_formats_save(:ORG, '{"defect":{"prefix":"F","year":true,"digits":3,"reset":true}}'::jsonb) is not null as r2 \gset
select public.deputy_revoke(:ORG, :'dep') is not null as r3 \gset
:OP
select number_formats::text as nf2, required_fields::text as rf2 from public.org_settings where org_id = :ORG \gset
select public.t_ok(:'nf2' = '{}' and :'rf2' = '{}', 'Rücksetzen: Nummernkreis und Pflichtprüfung wieder aus');
select public.t_ok(public.deputy_of(:ORG, :N_FREI::uuid) is null and (select revoked_at is not null from public.deputies where id = :'dep'), 'Rücksetzen: Vertretung beendet (Eintrag bleibt, nie gelöscht)');
:AS_BEGR
insert into public.defects (org_id, error_type) values (:ORG, 'Kratzer') returning nr as d_after \gset
select public.t_ok(:'d_after' ~ ('^F-' || :yr || '-\d{3,}$'), 'nach dem Rücksetzen: Standardformat ' || :'d_after' || ' (Zähler läuft weiter, nie zurück)');
:OP
select public.t_ok((select ok from public.audit_verify(:ORG)) and (select ok from public.master_data_verify(:ORG)), 'nach dem Rücksetzen: Audit-Kette und Stammdaten-Protokoll weiterhin intakt');
select 'N1 End-to-End-Test bestanden';
