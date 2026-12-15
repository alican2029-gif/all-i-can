-- Verhaltenstests Phase E, E3-1 (Vertreterregelung: Rechte, Zeitraum, keine Ketten, keine Überschneidung, Beenden statt Löschen, Protokoll
-- „im Auftrag“, Vier-Augen, nicht vertretbare Arten, anon/Tablet, Audit). Läuft nach J2.
\set ON_ERROR_STOP 1
\set QUIET 1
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
select public.org_today(:ORG_A) as today \gset
select (:'today'::date + 3)::text as d3, (:'today'::date + 6)::text as d6, (:'today'::date + 7)::text as d7, (:'today'::date + 9)::text as d9,
       (:'today'::date + 2)::text as d2, (:'today'::date + 1)::text as d1, (:'today'::date + 8)::text as d8, (:'today'::date + 5)::text as d5,
       (:'today'::date + 12)::text as d12, (:'today'::date + 30)::text as d30, (:'today'::date + 40)::text as d40, (:'today'::date + 84)::text as d84,
       (:'today'::date - 1)::text as dm1, (:'today'::date - 2)::text as dm2, (:'today'::date - 3)::text as dm3, (:'today'::date - 5)::text as dm5 \gset
\set A1 '''00000000-0000-0000-0000-0000000000a1'''
\set A2 '''00000000-0000-0000-0000-0000000000a2'''
\set A3 '''00000000-0000-0000-0000-0000000000a3'''
\set A4 '''00000000-0000-0000-0000-0000000000a4'''
\set A5 '''00000000-0000-0000-0000-0000000000a5'''
\set A6 '''00000000-0000-0000-0000-0000000000a6'''
\set B1 '''00000000-0000-0000-0000-0000000000b1'''
\set TAB '''00000000-0000-0000-0000-00000000d8b1'''
\set ORGQ 'quote_literal(:''org_a'')'

-- ---------- 1. Struktur ----------
select public.t_ok((select relrowsecurity from pg_class where oid = 'public.deputies'::regclass) and (select relrowsecurity from pg_class where oid = 'public.deputy_acts'::regclass), 'RLS an beiden Tabellen');
select public.t_ok(not exists (select 1 from pg_policies where tablename in ('deputies', 'deputy_acts') and (roles::text like '%anon%')), 'keine Policy für anon');
select public.t_ok(not has_table_privilege('anon', 'public.deputies', 'select') and not has_table_privilege('anon', 'public.deputy_acts', 'select'), 'anon ohne Tabellenrechte');
select public.t_ok(not has_table_privilege('authenticated', 'public.deputies', 'insert') and not has_table_privilege('authenticated', 'public.deputy_acts', 'insert'), 'authenticated nur Lesen');
select public.t_ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'deputy%' or p.proname in ('deputies_guard', 'deputies_list', 'member_label', 'is_uuid_text'))
  and (has_function_privilege('anon', p.oid, 'execute') or coalesce(p.proconfig::text, '') not like '%search_path=public, pg_temp%' and p.proname <> 'is_uuid_text')), 'feste search_path, anon ohne Ausführungsrecht');
select public.t_ok(not has_function_privilege('authenticated', 'public.deputy_of(uuid, uuid, date)', 'execute') and not has_function_privilege('authenticated', 'public.deputies_guard()', 'execute')
  and has_function_privilege('service_role', 'public.deputy_of(uuid, uuid, date)', 'execute'), 'Hilfen und Trigger nicht direkt aufrufbar');

-- ---------- 2. Anlegen: Rechte ----------
:AS_LES
select public.t_err('select public.deputy_save(' || :ORGQ || ', ' || quote_literal(:A3) || ', ' || quote_literal(:A4) || ', ' || quote_literal(:'today') || ', ' || quote_literal(:'d3') || ')', 'Vertretungen legen', 'Lesen: für andere abgelehnt');
:AS_BEAR
select public.t_err('select public.deputy_save(' || :ORGQ || ', ' || quote_literal(:A3) || ', ' || quote_literal(:A4) || ', ' || quote_literal(:'today') || ', ' || quote_literal(:'d3') || ')', 'Vertretungen legen', 'Bearbeiten: für andere abgelehnt');
:AS_TAB
select public.t_err('select public.deputy_save(' || :ORGQ || ', ' || quote_literal(:TAB) || ', ' || quote_literal(:A4) || ', ' || quote_literal(:'today') || ', ' || quote_literal(:'d3') || ')', 'Vertretungen legen', 'Tablet abgelehnt (auch für das eigene Konto)');
:AS_FREMD
select public.t_err('select public.deputy_save(' || :ORGQ || ', ' || quote_literal(:A3) || ', ' || quote_literal(:A4) || ', ' || quote_literal(:'today') || ', ' || quote_literal(:'d3') || ')', 'Vertretungen legen', 'Nicht-Mitglied abgelehnt');
:AS_ANON
select public.t_err('select public.deputy_save(' || :ORGQ || ', ' || quote_literal(:A3) || ', ' || quote_literal(:A4) || ', ' || quote_literal(:'today') || ', ' || quote_literal(:'d3') || ')', 'permission denied', 'anon abgelehnt');
select public.t_err('select public.deputies_list(' || :ORGQ || ')', 'permission denied', 'anon: Liste abgelehnt');

-- ---------- 3. Anlegen: Prüfungen ----------
:AS_FREI
select public.t_err('select public.deputy_save(' || :ORGQ || ', ' || quote_literal(:A3) || ', ' || quote_literal(:A3) || ', ' || quote_literal(:'today') || ', ' || quote_literal(:'d3') || ')', 'nicht selbst vertreten', 'Selbstvertretung abgelehnt');
select public.t_err('select public.deputy_save(' || :ORGQ || ', ' || quote_literal(:A3) || ', ' || quote_literal(:A4) || ', ' || quote_literal(:'d5') || ', ' || quote_literal(:'d3') || ')', 'Ende liegt vor', 'Ende vor Beginn abgelehnt');
select public.t_err('select public.deputy_save(' || :ORGQ || ', ' || quote_literal(:A3) || ', ' || quote_literal(:A4) || ', ' || quote_literal(:'today') || ', ' || quote_literal(:'d84') || ')', 'höchstens 12 Wochen', 'mehr als 12 Wochen abgelehnt');
select public.t_err('select public.deputy_save(' || :ORGQ || ', ' || quote_literal(:A3) || ', ' || quote_literal(:A4) || ', ' || quote_literal(:'dm1') || ', ' || quote_literal(:'d2') || ')', 'Vergangenheit', 'Beginn in der Vergangenheit: Person abgelehnt');
select public.t_err('select public.deputy_save(' || :ORGQ || ', ' || quote_literal(:A3) || ', ' || quote_literal(:B1) || ', ' || quote_literal(:'today') || ', ' || quote_literal(:'d3') || ')', 'kein aktives Personenkonto', 'Vertretung außerhalb der Firma abgelehnt');
select public.t_err('select public.deputy_save(' || :ORGQ || ', ' || quote_literal(:A3) || ', ' || quote_literal(:TAB) || ', ' || quote_literal(:'today') || ', ' || quote_literal(:'d3') || ')', 'kein aktives Personenkonto', 'Gerätekonto als Vertretung abgelehnt');
select public.t_err('select public.deputy_save(' || :ORGQ || ', ' || quote_literal(:A3) || ', ' || quote_literal(:A4) || ', ' || quote_literal(:'today') || ', ' || quote_literal(:'d3') || ', repeat(''x'', 201))', 'Notiz zu lang', 'Notiz zu lang abgelehnt');

-- ---------- 4. Anlegen: erlaubte Wege, Ketten, Überschneidung ----------
:OP
select count(*) as n_aud0 from public.audit_log where org_id = :ORG_A and entity_type = 'vertretung' \gset
:AS_FREI
select public.deputy_save(:ORG_A, :A3, :A4, :'today', :'d6', 'Urlaub') as dep1 \gset
select public.t_ok(:'dep1' is not null, 'Person legt eigene Abwesenheit an (QM-Leitung)');
select public.t_err('select public.deputy_save(' || :ORGQ || ', ' || quote_literal(:A3) || ', ' || quote_literal(:A5) || ', ' || quote_literal(:'d2') || ', ' || quote_literal(:'d8') || ')', 'bereits eine Vertretung', 'Überschneidung bei derselben abwesenden Person abgelehnt');
select public.t_ok(public.deputy_save(:ORG_A, :A3, :A5, :'d7', :'d9') is not null, 'direkt anschließender Zeitraum erlaubt');
:AS_BEAR
select public.t_err('select public.deputy_save(' || :ORGQ || ', ' || quote_literal(:A4) || ', ' || quote_literal(:A5) || ', ' || quote_literal(:'d1') || ', ' || quote_literal(:'d2') || ')', 'vertritt im Zeitraum jemand anderen', 'Kette: A4 ist Vertretung von A3 und kann nicht selbst eine Vertretung einsetzen');
:AS_ADMIN
select public.t_err('select public.deputy_save(' || :ORGQ || ', ' || quote_literal(:A6) || ', ' || quote_literal(:A3) || ', ' || quote_literal(:'d1') || ', ' || quote_literal(:'d2') || ')', 'selbst abwesend', 'Kette: Vertretung ist im Zeitraum selbst abwesend abgelehnt');
select public.t_ok(public.deputy_save(:ORG_A, :A6, :A5, :'d30', :'d40') is not null, 'Administrator legt für andere an (spätere Zeit)');
:AS_HOST
select public.deputy_save(:ORG_A, :A2, :A1, :'dm5', :'dm2', 'Nachtrag') as dep_past \gset
select public.t_ok(:'dep_past' is not null, 'Host darf rückwirkend nachtragen');

-- ---------- 5. Auflösung (eine Stufe) ----------
:OP
select public.t_ok(public.deputy_of(:ORG_A, :A3) = :A4::uuid, 'deputy_of: heute A4 für A3');
select public.t_ok(public.deputy_of(:ORG_A, :A3, :'d7') = :A5::uuid, 'deputy_of: nächste Woche A5');
select public.t_ok(public.deputy_of(:ORG_A, :A3, :'d12') is null, 'deputy_of: danach keine');
select public.t_ok(public.deputy_of(:ORG_A, :A4) is null, 'deputy_of: A4 (selbst Vertretung) hat keine eigene Vertretung');
select public.t_ok(public.deputy_of(:ORG_A, :A2, :'dm3') = :A1::uuid, 'deputy_of: rückwirkender Nachtrag');

-- ---------- 6. Lesen ----------
:AS_FREI
select public.t_ok(jsonb_array_length(public.deputies_list(:ORG_A) -> 'rows') = 2, 'Person sieht nur die eigenen Vertretungen (2)');
:AS_BEAR
select public.t_ok(jsonb_array_length(public.deputies_list(:ORG_A) -> 'rows') = 1, 'Vertretung sieht nur ihre eigene (1)');
select public.t_ok((select count(*) from public.deputies) = 1, 'RLS: direkte Abfrage ebenso (1)');
:AS_LES
select public.t_ok(jsonb_array_length(public.deputies_list(:ORG_A) -> 'rows') = 1, 'A6 sieht nur die eigene künftige Abwesenheit (1)');
:AS_ADMIN
select public.t_ok(jsonb_array_length(public.deputies_list(:ORG_A) -> 'rows') = 4 and (public.deputies_list(:ORG_A) ->> 'canAdmin')::boolean, 'Administrator sieht alle (4)');
select public.t_ok(jsonb_array_length(public.deputies_list(:ORG_A) -> 'people') >= 6, 'Personenliste für die Auswahl');
:AS_TAB
select public.t_ok((public.deputies_list(:ORG_A) ->> 'device')::boolean and not (public.deputies_list(:ORG_A) ->> 'canAdmin')::boolean, 'Tablet: nur lesen, kein Verwalten');
:AS_FREMD
select public.t_err('select public.deputies_list(' || :ORGQ || ')', 'Keine Berechtigung', 'Nicht-Mitglied abgelehnt');

-- ---------- 7. Direkte Änderungen ----------
:AS_HOST
select public.t_err('insert into public.deputies (org_id, absent_user, deputy_user, valid_from, valid_to) values (' || :ORGQ || ', ' || quote_literal(:A1) || ', ' || quote_literal(:A2) || ', ' || quote_literal(:'today') || ', ' || quote_literal(:'d1') || ')', 'permission denied', 'Direktes Anlegen abgelehnt');
:OP
select public.t_err('update public.deputies set deputy_user = ' || quote_literal(:A6) || ' where id = ' || quote_literal(:'dep1'), 'nur über die vorgesehene Funktion', 'Direkt ändern abgelehnt (auch Betreiber)');
select public.t_err('delete from public.deputies where id = ' || quote_literal(:'dep1'), 'Löschen ist nicht erlaubt', 'Löschen abgelehnt');

-- ---------- 8. „Im Auftrag“ protokollieren ----------
:AS_BEAR
select public.deputy_act_log(:ORG_A, :A3, 'massnahme', 'M-1', 'Maßnahme M-1', 'erledigt');
select public.t_ok((select count(*) from public.deputy_acts where absent_user = :A3::uuid) = 1, 'Vertretung protokolliert (im Auftrag von A3)');
select public.t_err('select public.deputy_act_log(' || :ORGQ || ', ' || quote_literal(:A3) || ', ''unterweisung'', ''U-1'', ''Unterweisung'', ''erledigt'')', 'nicht vertretbar', 'Unterweisung nicht vertretbar');
select public.t_err('select public.deputy_act_log(' || :ORGQ || ', ' || quote_literal(:A3) || ', ''lesebestaetigung'', ''D-1'', ''Dokument lesen'', ''erledigt'')', 'nicht vertretbar', 'Lesebestätigung nicht vertretbar');
select public.t_err('select public.deputy_act_log(' || :ORGQ || ', ' || quote_literal(:A3) || ', ''massnahme'', ''M-2'', ''x'', ''loeschen'')', 'Unbekannte Aktion', 'unbekannte Aktion abgelehnt');
select public.t_err('select public.deputy_act_log(' || :ORGQ || ', ' || quote_literal(:A6) || ', ''massnahme'', ''M-3'', ''x'', ''erledigt'')', 'Keine gültige Vertretung', 'andere abwesende Person abgelehnt');
:AS_ADMIN
select public.t_err('select public.deputy_act_log(' || :ORGQ || ', ' || quote_literal(:A3) || ', ''massnahme'', ''M-4'', ''x'', ''erledigt'')', 'Keine gültige Vertretung', 'Administrator ist nicht die Vertretung');
:AS_TAB
select public.t_err('select public.deputy_act_log(' || :ORGQ || ', ' || quote_literal(:A3) || ', ''massnahme'', ''M-5'', ''x'', ''erledigt'')', 'Keine Berechtigung', 'Tablet abgelehnt');
:AS_ANON
select public.t_err('select public.deputy_act_log(' || :ORGQ || ', ' || quote_literal(:A3) || ', ''massnahme'', ''M-5'', ''x'', ''erledigt'')', 'permission denied', 'anon abgelehnt');
:OP
select public.t_err('update public.deputy_acts set action = ''bearbeitet''', 'nur über die vorgesehene Funktion', 'Protokoll direkt ändern abgelehnt');
select public.t_err('delete from public.deputy_acts', 'Löschen ist nicht erlaubt', 'Protokoll: Löschen abgelehnt');
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'vertretung' and text like '%im Auftrag von%') = 1, 'Audit: „im Auftrag von“ genau einmal');

-- ---------- 9. Vier-Augen bei Dokumentfreigabe ----------
:AS_BEAR
insert into public.documents (org_id, nr, kind, title) values (:ORG_A, '', 'VA', 'Vertretungs-Test') returning id as kdoc \gset
insert into public.document_revisions (org_id, document_id, rev, purpose) values (:ORG_A, :'kdoc', 1, 'Regelt den Test der Vertretung vollständig') returning id as krev \gset
:OP
select set_config('allican.qual', 'on', false);
update public.document_revisions set status = 'in_pruefung' where id = :'krev';
select set_config('allican.qual', '', false);
:AS_BEAR
select public.t_err('select public.deputy_act_log(' || :ORGQ || ', ' || quote_literal(:A3) || ', ''dokument'', ' || quote_literal(:'kdoc') || ', ''Vertretungs-Test'', ''freigegeben'')', 'Vier-Augen', 'Vier-Augen: selbst erstellte Fassung nicht in Vertretung freigeben');
select public.t_ok((select count(*) from public.deputy_acts) = 1, 'nichts zusätzlich protokolliert');
select public.deputy_act_log(:ORG_A, :A3, 'dokument', :'kdoc', 'Vertretungs-Test', 'zurueckgewiesen');
select public.t_ok((select count(*) from public.deputy_acts) = 2, 'Zurückweisen in Vertretung ist erlaubt');

-- ---------- 10. Beenden statt Löschen ----------
:AS_LES
select public.t_err('select public.deputy_revoke(' || :ORGQ || ', ' || quote_literal(:'dep1') || ')', 'Vertretungen beenden', 'Unbeteiligte Person kann nicht beenden');
:AS_TAB
select public.t_err('select public.deputy_revoke(' || :ORGQ || ', ' || quote_literal(:'dep1') || ')', 'Vertretungen beenden', 'Tablet kann nicht beenden');
:AS_FREI
select public.deputy_revoke(:ORG_A, :'dep1');
select public.t_ok((select revoked_at is not null from public.deputies where id = :'dep1'), 'Abwesende Person beendet die Vertretung');
select public.t_err('select public.deputy_revoke(' || :ORGQ || ', ' || quote_literal(:'dep1') || ')', 'bereits beendet', 'zweimal beenden abgelehnt');
:AS_BEAR
select public.t_err('select public.deputy_act_log(' || :ORGQ || ', ' || quote_literal(:A3) || ', ''massnahme'', ''M-6'', ''x'', ''erledigt'')', 'Keine gültige Vertretung', 'nach dem Beenden kein Protokoll mehr');
:OP
select public.t_ok(public.deputy_of(:ORG_A, :A3) is null, 'deputy_of nach Beenden: keine Vertretung heute');
select public.t_ok(exists (select 1 from public.deputy_acts where deputy_id = :'dep1'::uuid), 'Protokoll bleibt erhalten');
select public.deputy_save(:ORG_A, :A3, :A6, :'today', :'d3') as dep2 \gset
select public.t_ok(:'dep2' is not null, 'nach dem Beenden darf neu angelegt werden');
:AS_FREI
select public.t_ok(jsonb_array_length(public.deputy_returns(:ORG_A)) = 2, 'Rückkehr-Übersicht: eigene Zeiträume (beendet und neu aktiv; Künftiges noch nicht)');
select public.t_ok((select count(*) from jsonb_array_elements(public.deputy_returns(:ORG_A)) e where jsonb_array_length(e -> 'acts') = 2) = 1, 'Rückkehr-Übersicht: zwei Handlungen im Auftrag bei der beendeten Vertretung');
select public.deputy_return_seen(:ORG_A, :'dep1');
select public.t_ok((select return_seen_at is not null from public.deputies where id = :'dep1'), 'gesehen markiert');
:AS_BEAR
select public.t_err('select public.deputy_return_seen(' || :ORGQ || ', ' || quote_literal(:'dep1') || ')', 'Keine Berechtigung', 'nur die vertretene Person markiert „gesehen“');
:AS_ANON
select public.t_err('select public.deputy_returns(' || :ORGQ || ')', 'permission denied', 'anon: Rückkehr-Übersicht abgelehnt');
:AS_TAB
select public.t_err('select public.deputy_returns(' || :ORGQ || ')', 'Keine Berechtigung', 'Tablet: Rückkehr-Übersicht abgelehnt');

-- ---------- 11. Audit ----------
:OP
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'vertretung') >= :n_aud0 + 8, 'Audit-Einträge für Anlegen, Beenden und im Auftrag');
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'vertretung' and action = 'status') = 1, 'Audit: Beenden');
select public.t_ok(public.audit_areas('vertretung') = array['verwaltung'], 'Audit-Bereich Verwaltung');
select public.t_ok((select ok from public.audit_verify(:ORG_A)) and (select ok from public.master_data_verify(:ORG_A)), 'Audit-Ketten gültig');
select 'Alle Tests bestanden (K1 Vertretung)';
