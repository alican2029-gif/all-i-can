-- Verhaltenstests Paket 5.1b: Lieferanten-8D einfordern (supplier_8d_requests/-events; Migration 20261219180000): Rechte, Statuskette, Runden,
-- Antworten von Hand erfassen (Originaltext, Datei), Vier-Augen/Selbstfreigabe, Storno mit Pflichtgrund, Unveränderlichkeit, kunde+Lieferant, Mandanten. Läuft nach Z1.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'
\set AS_B     'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'


:OP
\o /dev/null
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
select id as org_b from public.organizations where slug = 'beispiel-werk' \gset
\set ORG_A '''':org_a''''
\set ORG_B '''':org_b''''
insert into public.suppliers (org_id, nr, name, created_by) values (:ORG_A, 'Z2-S1', 'Muster Guss Z2', 'T') returning id as s1 \gset
insert into public.suppliers (org_id, nr, name, created_by) values (:ORG_A, 'Z2-S2', 'Zweiter Z2', 'T') returning id as s2 \gset
insert into public.suppliers (org_id, nr, name, created_by) values (:ORG_B, 'Z2-SB', 'Fremd Z2', 'T') returning id as sb \gset
do $$ begin perform public.qual_begin();
  insert into public.file_objects (org_id, file_key, sha256, size, mime, created_by) select o.id, 'sup8d:z2-a', repeat('a', 64), 1000, 'application/pdf', 'T' from public.organizations o where o.slug = 'muster-fertigung';
end $$;

-- ---------- 0. Rechte und Aufbau ----------
select public.t_ok((select count(*) = 2 from pg_class where relname in ('supplier_8d_requests', 'supplier_8d_events') and relrowsecurity), 'RLS an beiden Tabellen');
select public.t_ok(not has_table_privilege('anon', 'public.supplier_8d_requests', 'select') and not has_table_privilege('anon', 'public.supplier_8d_events', 'select')
  and not has_table_privilege('authenticated', 'public.supplier_8d_requests', 'insert') and not has_table_privilege('authenticated', 'public.supplier_8d_requests', 'update')
  and not has_table_privilege('authenticated', 'public.supplier_8d_requests', 'delete') and not has_table_privilege('authenticated', 'public.supplier_8d_events', 'insert')
  and not has_table_privilege('authenticated', 'public.supplier_8d_events', 'update') and not has_table_privilege('authenticated', 'public.supplier_8d_events', 'delete')
  and has_table_privilege('authenticated', 'public.supplier_8d_requests', 'select'), 'Rechte: kein anon, Schreiben nur über Funktionen, kein DELETE');
select public.t_ok(not has_function_privilege('anon', 'public.s8d_request_create(uuid, date, text)', 'execute') and not has_function_privilege('anon', 'public.s8d_request_accept(uuid, text)', 'execute')
  and has_function_privilege('authenticated', 'public.s8d_request_receive(uuid, text, date, text, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.s8d_log(public.supplier_8d_requests, text, text, text, date, text, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.supplier_8d_requests_guard()', 'execute') and not has_function_privilege('authenticated', 'public.supplier_8d_events_guard()', 'execute'),
  'Funktionsrechte: anon nie, Wächter und Protokollhilfe nicht aufrufbar');
select public.t_ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('supplier_8d_requests_guard', 'supplier_8d_events_guard', 's8d_log', 's8d_request_create',
  's8d_request_receive', 's8d_request_note', 's8d_request_set_due', 's8d_request_rework', 's8d_request_accept', 's8d_request_cancel')
  and not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')), 'search_path gesetzt an allen neuen Funktionen');
select public.t_ok((select count(*) = 2 from pg_trigger where tgname in ('supplier_8d_requests_no_delete', 'supplier_8d_events_no_delete')), 'no_delete-Trigger an beiden Tabellen');
select public.t_ok(exists (select 1 from pg_constraint where conrelid = 'public.supplier_8d_events'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%lieferant_erfasst%'
  and pg_get_constraintdef(oid) not like '%extern%'), 'Kanäle: nur intern | lieferant_erfasst (kein externer Kanal)');
select public.t_ok(public.audit_areas('lieferant_8d') = array['8d', 'lieferanten'] and public.audit_areas('kundenfassung') = array['8d'] and public.audit_areas('zeugnis') = array['pruef', 'lieferanten'],
  'audit_areas: neuer Eintrag, frühere unverändert');
select public.t_err($$set role anon; select * from public.supplier_8d_requests$$, 'permission denied', 'anon liest keine Anforderungen');

-- ---------- 1. Anlegen ----------
\o
:AS_BEAR
\o /dev/null
insert into public.defects (org_id, article, error_type, location, description, direction, supplier_id, customer) values (:ORG_A, 'Z2 Guss', 'Kratzer', 'Montage', 'Kunde und Verursacher-Lieferant', 'kunde', :'s1', 'Muster Kunde AG') returning id as dk \gset
insert into public.defects (org_id, article, error_type, location, description, direction, supplier_id) values (:ORG_A, 'Z2 Lief', 'Kratzer', 'Montage', 'Lieferantenfall', 'lieferant', :'s1') returning id as dl \gset
insert into public.defects (org_id, article, error_type, location, description, direction) values (:ORG_A, 'Z2 intern', 'Kratzer', 'Montage', 'intern', 'intern') returning id as di \gset
\o
select public.t_err($$select public.s8d_request_create('$$ || :'di' || $$', current_date + 7, '')$$, 'Verursacher', 'Ohne Verursacher am Fall keine Anforderung');
select public.t_err($$select public.s8d_request_create('$$ || :'dk' || $$', current_date - 1, '')$$, 'Termin', 'Antworttermin in der Vergangenheit abgelehnt');
:AS_LES
select public.t_err($$select public.s8d_request_create('$$ || :'dk' || $$', current_date + 7, '')$$, 'Berechtigung', 'Leser darf nicht anfordern');
:AS_BEAR
\o /dev/null
select (public.s8d_request_create(:'dk', current_date + 14, 'Bitte 8D mit Ursache liefern')).id as rq1 \gset
\o
select public.t_ok((select status = 'angefordert' and round = 1 and supplier_id = :'s1' and defect_nr <> '' and requested_by <> '' and report_id is null from public.supplier_8d_requests where id = :'rq1'),
  'Anforderung bei Richtung „Kunde“ + Verursacher-Lieferant: angefordert, Runde 1, ohne pruef/zeugnis');
select public.t_ok((select count(*) = 1 and bool_and(channel = 'intern' and kind = 'angefordert') from public.supplier_8d_events where request_id = :'rq1'), 'Verlauf: „angefordert“ (intern) steht drin');
select public.t_err($$select public.s8d_request_create('$$ || :'dk' || $$', current_date + 7, '')$$, 'läuft bereits', 'Zweite aktive Anforderung für Fall+Lieferant abgelehnt');
\o /dev/null
select (public.s8d_request_create(:'dl', current_date - 0, '')).id as rq2 \gset
\o
select public.t_ok((select status = 'angefordert' from public.supplier_8d_requests where id = :'rq2'), 'Richtung „Lieferant“ ebenfalls möglich (Termin heute erlaubt)');
-- direkter Zugriff gesperrt
select public.t_err($$update public.supplier_8d_requests set status = 'akzeptiert' where id = '$$ || :'rq1' || $$'$$, 'permission denied', 'Direkter Status-Update gesperrt');
select public.t_err($$insert into public.supplier_8d_requests (org_id, defect_id, supplier_id, response_due) values ('$$ || :ORG_A || $$', '$$ || :'di' || $$', '$$ || :'s1' || $$', current_date)$$, 'permission denied', 'Direktes Insert gesperrt');
:AS_B
select public.t_ok((select count(*) = 0 from public.supplier_8d_requests), 'Firma B sieht keine Anforderungen von Firma A');
select public.t_err($$select public.s8d_request_receive('$$ || :'rq1' || $$', 'Fremde Antwort in Firma B', null, '', '', '')$$, 'Berechtigung', 'Firma B kann nicht in Firma A schreiben');

-- ---------- 2. Antwort erfassen ----------
:AS_BEAR
select public.t_err($$select public.s8d_request_receive('$$ || :'rq1' || $$', '', null, '', '', '')$$, 'Originaltext', 'Antwort ohne Text und Datei abgelehnt');
select public.t_err($$select public.s8d_request_receive('$$ || :'rq1' || $$', 'Antwort mit Datei', null, 'sup8d:fehlt', '$$ || repeat('b', 64) || $$', 'x.pdf')$$, 'Speicher', 'Datei ohne Eintrag im Speicher abgelehnt');
select public.t_err($$select public.s8d_request_receive('$$ || :'rq1' || $$', 'Antwort aus der Zukunft', current_date + 3, '', '', '')$$, 'Zukunft', 'Eingangsdatum in der Zukunft abgelehnt');
\o /dev/null
select (public.s8d_request_receive(:'rq1', 'Originaltext des Lieferanten: Ursache Werkzeugverschleiß, Sofortmaßnahme 100% Prüfung.', current_date, 'sup8d:z2-a', repeat('a', 64), 'antwort-lieferant.pdf')).id as rr \gset
\o
select public.t_ok((select status = 'eingegangen' and received_at is not null from public.supplier_8d_requests where id = :'rq1'), 'Status „eingegangen“, Eingang erfasst');
select public.t_ok((select channel = 'lieferant_erfasst' and kind = 'antwort' and body like 'Originaltext des Lieferanten%' and file_key = 'sup8d:z2-a' and file_name = 'antwort-lieferant.pdf' and by_name <> ''
  from public.supplier_8d_events where request_id = :'rq1' and kind = 'antwort'), 'Antwort im Originaltext mit Datei und erfassender Person (Kanal lieferant_erfasst)');
select public.t_err($$select public.s8d_request_receive('$$ || :'rq1' || $$', 'Noch eine Antwort', null, '', '', '')$$, 'angefordert', 'Zweite Antwort ohne Nachbesserung abgelehnt');
select public.t_ok((select (public.s8d_request_note(:'rq1', 'Rückruf beim Lieferanten: Termin bestätigt')).status = 'eingegangen'), 'Interne Notiz ändert den Status nicht');
select public.t_ok((select count(*) = 1 from public.supplier_8d_events where request_id = :'rq1' and kind = 'notiz' and channel = 'intern'), 'Notiz im Verlauf (intern)');

-- ---------- 3. Nachbesserung, Runden ----------
select public.t_err($$select public.s8d_request_rework('$$ || :'rq1' || $$', current_date + 5, 'kurz')$$, '10 Zeichen', 'Nachbesserung braucht Beschreibung');
select public.t_err($$select public.s8d_request_rework('$$ || :'rq2' || $$', current_date + 5, 'Bitte Ursache genauer belegen')$$, 'eingegangene', 'Nachbesserung nur zu eingegangener Antwort');
\o /dev/null
select (public.s8d_request_rework(:'rq1', current_date + 5, 'Bitte Ursache mit 5-Why belegen')).id as rw \gset
\o
select public.t_ok((select status = 'nachbesserung' and round = 2 and received_at is null and response_due = current_date + 5 from public.supplier_8d_requests where id = :'rq1'), 'Runde 2, neuer Termin, Eingang zurückgesetzt');
select public.t_ok((select (public.s8d_request_set_due(:'rq1', current_date + 9)).response_due = current_date + 9), 'Termin änderbar solange Antwort aussteht');
select public.t_ok((select count(*) = 1 from public.supplier_8d_events where request_id = :'rq1' and kind = 'termin'), 'Terminänderung steht im Verlauf');
\o /dev/null
select (public.s8d_request_receive(:'rq1', 'Nachgebesserte Antwort mit 5-Why, Runde 2.', current_date, '', '', '')).id as rr2 \gset
\o
select public.t_ok((select status = 'eingegangen' and round = 2 from public.supplier_8d_requests where id = :'rq1'), 'Zweite Antwort (Runde 2) eingegangen');
select public.t_ok((select count(*) = 2 from public.supplier_8d_events where request_id = :'rq1' and kind = 'antwort'), 'Beide Antworten bleiben im Verlauf');

-- ---------- 4. Akzeptieren: Rechte, Vier-Augen, Selbstfreigabe ----------
select public.t_err($$select public.s8d_request_accept('$$ || :'rq1' || $$', '')$$, 'Freigabe-Recht', 'Bearbeitung darf nicht akzeptieren');
:AS_FREI
select public.t_err($$select public.s8d_request_accept('$$ || :'rq2' || $$', '')$$, 'eingegangene', 'Nicht eingegangene Antwort nicht akzeptierbar');
-- Freigabe-Person erfasst und akzeptiert selbst: bei zweiter Person Vier-Augen
:AS_BEAR
\o /dev/null
insert into public.defects (org_id, article, error_type, location, description, direction, supplier_id) values (:ORG_A, 'Z2 Vier-Augen', 'Kratzer', 'Montage', 'Fall für Vier-Augen', 'lieferant', :'s2') returning id as dv \gset
\o
:AS_FREI
\o /dev/null
select (public.s8d_request_create(:'dv', current_date + 7, '')).id as rq3 \gset
select (public.s8d_request_receive(:'rq3', 'Antwort für Vier-Augen-Test des zweiten Lieferanten.', null, '', '', '')).id as rr3 \gset
\o
select public.t_err($$select public.s8d_request_accept('$$ || :'rq3' || $$', '')$$, 'Vier-Augen', 'Gleiche Person erfasst und akzeptiert: Vier-Augen bei vorhandener zweiter Person');
:AS_HOST
select public.t_ok((select status = 'akzeptiert' and not self_released and accepted_by <> '' and accepted_at is not null from public.s8d_request_accept(:'rq3', 'Inhaltlich geprüft')), 'Zweite Person akzeptiert: keine Selbstfreigabe');
select public.t_ok((select count(*) = 1 from public.supplier_8d_events where request_id = :'rq3' and kind = 'akzeptiert'), '„akzeptiert“ im Verlauf');
select public.t_err($$select public.s8d_request_note('$$ || :'rq3' || $$', 'Nachträgliche Notiz')$$, 'abgeschlossen', 'Nach Akzeptieren keine Notiz mehr');
select public.t_err($$select public.s8d_request_set_due('$$ || :'rq3' || $$', current_date + 30)$$, 'Antwort aussteht', 'Nach Akzeptieren kein Termin mehr');
select public.t_err($$select public.s8d_request_cancel('$$ || :'rq3' || $$', 'Wir möchten das stornieren und neu anlegen')$$, 'bereits abgeschlossen', 'Akzeptiertes lässt sich nicht stornieren');
:OP
select public.t_err($$update public.supplier_8d_requests set note = 'Manipulation' where id = '$$ || :'rq3' || $$'$$, 'unveränderlich', 'Akzeptierte Anforderung ist dauerhaft gesperrt (auch für Betreiber ohne Funktion)');
-- Firma B: nur eine Person -> Selbstfreigabe erlaubt und markiert
\o /dev/null
insert into public.defects (org_id, article, error_type, location, description, direction, supplier_id) values (:ORG_B, 'Z2 B', 'Kratzer', 'Montage', 'B-Fall', 'lieferant', :'sb') returning id as bd \gset
\o
:AS_B
\o /dev/null
select (public.s8d_request_create(:'bd', current_date + 7, '')).id as brq \gset
select (public.s8d_request_receive(:'brq', 'Antwort Firma B, einzige Person.', null, '', '', '')).id as brr \gset
\o
select public.t_ok((select status = 'akzeptiert' and self_released from public.s8d_request_accept(:'brq', '')), 'Firma B (eine Person): Selbstfreigabe erlaubt und dauerhaft markiert');

-- ---------- 5. Storno ----------
:AS_BEAR
select public.t_err($$select public.s8d_request_cancel('$$ || :'rq2' || $$', 'zu kurz')$$, '15 Zeichen', 'Storno braucht Pflichtgrund ab 15 Zeichen');
\o /dev/null
select (public.s8d_request_cancel(:'rq2', 'Fall wurde dem falschen Lieferanten zugeordnet')).id as c2 \gset
\o
select public.t_ok((select status = 'storniert' and cancel_reason like 'Fall wurde%' from public.supplier_8d_requests where id = :'rq2'), 'Storniert mit Grund');
select public.t_err($$select public.s8d_request_note('$$ || :'rq2' || $$', 'Notiz nach Storno')$$, 'abgeschlossen', 'Nach Storno keine Änderung');
\o /dev/null
select (public.s8d_request_create(:'dl', current_date + 10, 'Neu beantragt')).id as rq4 \gset
\o
select public.t_ok((select status = 'angefordert' and id <> :'rq2' from public.supplier_8d_requests where id = :'rq4'), 'Nach Storno ist eine neue Anforderung für Fall+Lieferant möglich');
-- Verlauf unveränderlich, nichts löschbar
:OP
select public.t_err($$update public.supplier_8d_events set body = 'verfälscht' where request_id = '$$ || :'rq1' || $$'$$, 'unveränderlich', 'Verlauf lässt sich nicht ändern');
select public.t_err($$delete from public.supplier_8d_events where request_id = '$$ || :'rq1' || $$'$$, 'Löschen ist nicht erlaubt', 'Verlauf lässt sich nicht löschen');
select public.t_err($$delete from public.supplier_8d_requests where id = '$$ || :'rq1' || $$'$$, 'Löschen ist nicht erlaubt', 'Anforderung lässt sich nicht löschen');
:AS_BEAR
select public.t_err($$insert into public.supplier_8d_events (org_id, request_id, defect_id, supplier_id, kind, channel) values ('$$ || :ORG_A || $$', '$$ || :'rq1' || $$', '$$ || :'dk' || $$', '$$ || :'s1' || $$', 'notiz', 'intern')$$, 'permission denied', 'Verlauf nur über Funktionen ergänzbar (kein direktes Insert)');
:OP
-- Lieferantennummer, Verursacher am Fall
select public.t_ok(public.supplier_used(:'s1') and public.supplier_used(:'s2'), 'supplier_used kennt die Anforderungen');
-- Audit
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and entity_type = 'lieferant_8d' and ref = (select defect_nr from public.supplier_8d_requests where id = :'rq1')), 'Audit-Trail kennt die Anforderung (Entität lieferant_8d)');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette Firma A gültig');
select public.t_ok((select ok from public.audit_verify(:ORG_B)), 'Audit-Kette Firma B gültig');
\o
select 'Alle Tests bestanden (Z2 Lieferanten-8D)';
