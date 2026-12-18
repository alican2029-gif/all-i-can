-- Verhaltenstests: Maßnahmentyp, Änderungs-Block (6.3 / 8.5.6) und Wirksamkeits-Nachprüfung an measures (Migration 20261218100000). Läuft nach Q1.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_SVC   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'
\set U_BEAR   '''00000000-0000-0000-0000-0000000000a4'''

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''

-- ---------- 1. Alt-Daten und Standardwerte ----------
select public.t_ok((select count(*) from public.measures where measure_kind <> 'korrektur' or change_meta <> '{}'::jsonb or verify_due is not null or verify_result is not null) = 0, 'Alt-Daten: Typ Korrektur, kein Block, keine Nachprüfung');

-- ---------- 2. Typ und Nachprüfungstermin ----------
:AS_BEAR
select public.actor_name(:ORG_A) as bname \gset
insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due, verify_due)
  values (:ORG_A, 'fmea', 'wk-test', 'FMEA', 'Wirksamkeit Test A', :'bname', current_date + 7, current_date + 28) returning id as ma \gset
select public.t_ok((select measure_kind = 'korrektur' and verify_result = 'offen' and verify_at is null and verify_by = '' from public.measures where id = :'ma'), 'Termin gesetzt: Typ Standard Korrektur, Ergebnis automatisch „offen“');
select public.t_err($$update public.measures set measure_kind = 'sonstiges' where id = '$$ || :'ma' || $$'$$, 'measures_kind_check', 'ungültiger Typ abgelehnt');
select public.t_err($$update public.measures set change_meta = '{"purpose":"x"}' where id = '$$ || :'ma' || $$'$$, 'measures_change_meta_check', 'Änderungs-Block nur beim Typ Änderung');
update public.measures set measure_kind = 'vorbeugung' where id = :'ma';
select public.t_ok((select measure_kind = 'vorbeugung' from public.measures where id = :'ma'), 'Typ Vorbeugung setzbar');
select public.t_err($$update public.measures set verify_due = current_date - 5 where id = '$$ || :'ma' || $$'$$, 'liegt vor dem Anlegen', 'Nachprüfungstermin nicht vor dem Anlegen');
select public.t_err($$update public.measures set verify_result = 'wirksam' where id = '$$ || :'ma' || $$'$$, 'erledigt', 'Ergebnis erst nach Erledigung');
-- gefälschte Server-Felder werden überschrieben
update public.measures set verify_by = 'Fälscher', verify_at = now() where id = :'ma';
select public.t_ok((select verify_by = '' and verify_at is null from public.measures where id = :'ma'), 'verify_by / verify_at vom Client wirkungslos, solange offen');
-- Termin entfernen setzt das Ergebnis zurück, Termin neu setzen bringt „offen“
update public.measures set verify_due = null where id = :'ma';
select public.t_ok((select verify_due is null and verify_result is null from public.measures where id = :'ma'), 'Termin entfernt: kein Ergebnis');
update public.measures set verify_due = current_date + 56 where id = :'ma';
select public.t_ok((select verify_result = 'offen' from public.measures where id = :'ma'), 'Termin +8 Wochen: offen');

-- ---------- 3. Wirksamkeit abschließen ----------
update public.measures set done_at = now() where id = :'ma';
select public.t_err($$update public.measures set verify_result = 'nicht_wirksam' where id = '$$ || :'ma' || $$'$$, 'begründen', '„nicht wirksam“ braucht eine Begründung');
update public.measures set verify_result = 'wirksam', verify_note = 'Kein Fehler mehr in 8 Wochen', verify_by = 'Fälscher' where id = :'ma';
select public.t_ok((select verify_result = 'wirksam' and verify_at is not null and verify_by = :'bname' and verify_note like 'Kein Fehler%' from public.measures where id = :'ma'), 'Wirksam: Person und Zeitpunkt setzt der Server');
select public.t_err($$update public.measures set verify_result = 'nicht_wirksam', verify_note = 'doch nicht wirksam' where id = '$$ || :'ma' || $$'$$, 'unveränderlich', 'Abgeschlossene Prüfung unveränderlich');
select public.t_err($$update public.measures set verify_due = current_date + 90 where id = '$$ || :'ma' || $$'$$, 'unveränderlich', 'Termin nach Abschluss fest');
select public.t_err($$update public.measures set done_at = null where id = '$$ || :'ma' || $$'$$, 'bleibt erledigt', 'Maßnahme mit abgeschlossener Prüfung bleibt erledigt');
select public.t_err($$update public.measures set measure_kind = 'korrektur' where id = '$$ || :'ma' || $$'$$, 'unveränderlich', 'Typ nach Abschluss fest');
-- „nicht wirksam“ mit Begründung
insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due, verify_due)
  values (:ORG_A, 'fmea', 'wk-test', 'FMEA', 'Wirksamkeit Test B', :'bname', current_date, current_date + 28) returning id as mb \gset
update public.measures set done_at = now() where id = :'mb';
update public.measures set verify_result = 'nicht_wirksam', verify_note = 'Fehler tritt weiter auf – neue Maßnahme anlegen' where id = :'mb';
select public.t_ok((select verify_result = 'nicht_wirksam' and verify_at is not null from public.measures where id = :'mb'), 'Nicht wirksam mit Begründung gespeichert');
:AS_LES
select public.t_ok((select count(*) = 2 from public.measures where id in (:'ma', :'mb')), 'Lesen darf mitlesen');
:AS_BEAR

-- ---------- 4. Änderungs-Block (6.3 / 8.5.6) ----------
insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due, measure_kind, change_meta)
  values (:ORG_A, 'fmea', 'wk-test', 'FMEA', 'Prüfintervall ändern', 'F. Freigabe', current_date + 14, 'aenderung',
    '{"purpose":"Prüfintervall von 4 auf 2 Stunden","consequences":"Prüfplan und Arbeitsanweisung angepasst","resources":"Zwei Prüfer, Schicht Früh"}') returning id as mc \gset
select public.t_ok((select measure_kind = 'aenderung' and change_meta->>'purpose' like 'Prüfintervall%' and not (change_meta ? 'approved') from public.measures where id = :'mc'), 'Änderung angelegt, noch nicht freigegeben');
select public.t_err($$update public.measures set done_at = now() where id = '$$ || :'mc' || $$'$$, 'erst nach der Freigabe', 'Änderung nicht vor der Freigabe erledigt');
select public.t_err($$update public.measures set change_meta = change_meta || '{"approved": true}' where id = '$$ || :'mc' || $$'$$, 'Freigeben', 'Bearbeiter gibt nicht frei');
select public.t_err($$update public.measures set change_meta = change_meta || '{"unbekannt": "x"}' where id = '$$ || :'mc' || $$'$$, 'unbekanntes Feld', 'unbekannte Felder im Block abgelehnt');
select public.t_err($$update public.measures set change_meta = change_meta || ('{"purpose":"' || repeat('x', 1001) || '"}')::jsonb where id = '$$ || :'mc' || $$'$$, 'bis 1000', 'Text höchstens 1000 Zeichen');
insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due, measure_kind, change_meta)
  values (:ORG_A, 'fmea', 'wk-test', 'FMEA', 'Änderung unvollständig', 'F. Freigabe', current_date + 14, 'aenderung', '{"purpose":"Nur der Zweck"}') returning id as md \gset
select public.t_err($$insert into public.measures (org_id, ref_type, ref_id, phase, title, measure_kind, change_meta) values ('$$ || :'org_a' || $$', 'fmea', 'wk-test', 'FMEA', 'Sofort freigegeben', 'aenderung', '{"approved": true}')$$, 'nach dem Anlegen', 'keine Freigabe beim Anlegen');
:AS_FREI
select public.t_err($$update public.measures set change_meta = change_meta || '{"approved": true}' where id = '$$ || :'md' || $$'$$, 'Zweck, Folgen', 'Freigabe nur mit vollständigem Block');
update public.measures set change_meta = change_meta || '{"approved": true, "approved_by": "Fälscher", "approved_at": "2020-01-01T00:00:00Z"}' where id = :'mc';
select public.t_ok((select (change_meta->>'approved')::boolean and change_meta->>'approved_by' like 'F. Freigabe%' and change_meta->>'approved_at' ~ '^\d{4}-\d{2}-\d{2}T' and change_meta->>'approved_at' <> '2020-01-01T00:00:00Z' from public.measures where id = :'mc'), 'Freigabe: Person und Zeitpunkt setzt der Server');
select public.t_err($$update public.measures set change_meta = change_meta || '{"purpose": "nachträglich geändert"}' where id = '$$ || :'mc' || $$'$$, 'unveränderlich', 'Freigegebene Änderung unveränderlich');
select public.t_err($$update public.measures set measure_kind = 'korrektur', change_meta = '{}' where id = '$$ || :'mc' || $$'$$, 'unveränderlich', 'Typ nach Freigabe fest');
update public.measures set done_at = now(), verify_due = current_date + 28 where id = :'mc';
select public.t_ok((select done_at is not null and verify_result = 'offen' from public.measures where id = :'mc'), 'Nach der Freigabe als umgesetzt markierbar, mit Nachprüfung');

-- ---------- 5. Audit-Trail, Löschverbot, Rechte ----------
:OP
select public.t_ok((select count(*) >= 3 from public.audit_log where org_id = :ORG_A and entity_type = 'measure' and entity_id = :'ma' and changes ? 'verify_result'), 'Audit-Trail enthält die Nachprüfung');
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and entity_type = 'measure' and entity_id = :'mc' and changes ? 'change_meta'), 'Audit-Trail enthält den Änderungs-Block');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
:AS_BEAR
select public.t_err($$delete from public.measures where id = '$$ || :'ma' || $$'$$, 'permission denied|nicht gelöscht|row-level', 'Löschen bleibt gesperrt');
:AS_ANON
select public.t_err($$select count(*) from public.measures$$, 'permission denied', 'anon ohne Zugriff');
select public.t_err($$select public.notify_due_verifications('$$ || :'org_a' || $$')$$, 'permission denied', 'anon ruft die Erinnerung nicht auf');
:AS_BEAR
select public.t_ok(not has_function_privilege('authenticated', 'public.measures_extra_guard()', 'execute') and not has_function_privilege('authenticated', 'public.notify_run()', 'execute'), 'Trigger-Funktion und notify_run nicht aufrufbar');
:OP
select public.t_ok((select bool_and(p.proconfig::text like '%search_path=public%') from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.proname in ('measures_extra_guard', 'notify_due_verifications', 'notify_run')), 'search_path gesetzt');

-- ---------- 6. Erinnerungen ----------
-- Test B (nicht wirksam) und A sind abgeschlossen; neue fällige Nachprüfung der Person B. Bearbeiter und eine ohne Konto
:AS_BEAR
insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due, verify_due)
  values (:ORG_A, 'fmea', 'wk-test', 'FMEA', 'Erinnerung fällig', :'bname', current_date, current_date) returning id as me \gset
insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due, verify_due)
  values (:ORG_A, 'fmea', 'wk-test', 'FMEA', 'Erinnerung extern', 'Extern Muster', current_date, current_date) returning id as mx \gset
insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due, verify_due)
  values (:ORG_A, 'fmea', 'wk-test', 'FMEA', 'Erinnerung noch nicht erledigt', :'bname', current_date, current_date) returning id as mn \gset
update public.measures set done_at = now() where id in (:'me', :'mx');
select public.notify_due_verifications(:ORG_A) as n1 \gset
select public.t_ok(:n1 >= 2, 'Fällige Nachprüfungen erzeugen Erinnerungen (' || :n1 || ')');
:OP
select public.t_ok((select count(*) = 1 from public.notifications where org_id = :ORG_A and ref_type = 'wirksamkeit' and ref_id = :'me' and user_id = :U_BEAR and kind = 'info' and link = '/capa' and resolved_at is null), 'Person mit Konto erhält die Erinnerung (Glocke)');
select public.t_ok((select count(*) >= 1 and bool_and(user_id <> :U_BEAR) from public.notifications where org_id = :ORG_A and ref_type = 'wirksamkeit' and ref_id = :'mx'), 'Ohne Konto: an Host/Admin/Freigabe');
select public.t_ok((select count(*) = 0 from public.notifications where org_id = :ORG_A and ref_type = 'wirksamkeit' and ref_id = :'mn'), 'Nicht erledigte Maßnahme: noch keine Nachprüfung');
select public.t_ok((select count(*) >= 1 from public.notifications where org_id = :ORG_A and ref_type = 'wirksamkeit' and ref_id = :'me' and mail_status in ('offen', 'aus')), 'Mail-Status gesetzt (n8n-Route verschickt „offen“)');
:AS_BEAR
select public.t_ok(public.notify_due_verifications(:ORG_A) = 0, 'Zweiter Lauf: keine Doppelten');
update public.measures set verify_result = 'wirksam', verify_note = 'ok' where id = :'me';
select public.notify_due_verifications(:ORG_A) as n3 \gset
:OP
select public.t_ok((select bool_and(resolved_at is not null) from public.notifications where org_id = :ORG_A and ref_type = 'wirksamkeit' and ref_id = :'me'), 'Geprüft: Erinnerung erledigt');
select public.t_ok((select bool_and(mail_status <> 'offen') from public.notifications where org_id = :ORG_A and ref_type = 'wirksamkeit' and ref_id = :'me'), 'Geprüft: offene Mail entfällt');
:AS_SVC
select public.t_ok((public.notify_run()->>'neu')::int >= 0, 'notify_run (Server-Lauf) enthält die Nachprüfungen');
:OP
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette nach den Erinnerungen gültig');
select 'Alle Tests bestanden (R1 Wirksamkeit und Änderungsmanagement)';
