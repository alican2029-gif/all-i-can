-- Verhaltenstests AP 5j (Benachrichtigungen, Erinnerung bei offener Übernahme). Läuft nach C5i.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_SRV   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ADMIN 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_LESE  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'
-- Übergabe um p_min Minuten zurückdatieren (nur Testaufbau)
\set BACKDATE 'reset role; select set_config(''request.jwt.claims'', '''', false); select set_config(''allican.qual'', ''on'', false);'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
select id as org_b from public.organizations where slug = 'beispiel-werk' \gset
insert into public.workplaces (org_id, team, name) values (:ORG_A, 'Montage', 'Test 5j Platz 1'), (:ORG_A, 'Montage', 'Test 5j Platz 2'), (:ORG_A, 'Montage', 'Test 5j Platz 3'), (:ORG_A, 'Montage', 'Test 5j Platz 4') on conflict do nothing;
select id as wp1 from public.workplaces where org_id = :ORG_A and name = 'Test 5j Platz 1' \gset
select id as wp2 from public.workplaces where org_id = :ORG_A and name = 'Test 5j Platz 2' \gset
select id as wp3 from public.workplaces where org_id = :ORG_A and name = 'Test 5j Platz 3' \gset
select id as wp4 from public.workplaces where org_id = :ORG_A and name = 'Test 5j Platz 4' \gset
-- frühere Tests: bisherige offene Übergaben nicht mitzählen
select set_config('allican.qual', 'on', false);
update public.shift_handovers set handed_at = now() - interval '30 days' where org_id = :ORG_A and status = 'uebergeben';
select set_config('allican.qual', '', false);

-- ---------- 1. Einstellungen ----------
select public.t_ok(public.notify_error('{"handoverRemindMin": 120, "mail": true, "handoverTo": []}') is null, 'Standard gültig');
select public.t_ok(public.notify_error('{"handoverRemindMin": 5, "mail": true, "handoverTo": []}') like 'Erinnerung nach%', 'Frist unter 15 min abgelehnt');
select public.t_ok(public.notify_error('{"handoverRemindMin": 60, "mail": "ja", "handoverTo": []}') like 'Mail%', 'Mail nur ja/nein');
select public.t_ok(public.notify_error('{"handoverRemindMin": 60, "mail": true, "handoverTo": ["x"]}') like 'Empfänger%', 'Empfänger nur Konten-IDs');
select public.t_ok(public.notify_error('{"handoverRemindMin": 60, "mail": true, "handoverTo": [], "sms": true}') like 'Unbekannt%', 'kein SMS-Feld');
select public.t_ok((public.notify_settings(:ORG_A)->>'handoverRemindMin')::int = 120, 'Standard 120 min');
:AS_BEAR
update public.org_settings set notify = '{"handoverRemindMin": 30, "mail": true, "handoverTo": []}' where org_id = :ORG_A;
:OP
select public.t_ok((public.notify_settings(:ORG_A)->>'handoverRemindMin')::int = 120, 'Bearbeiter ändert die Frist nicht');
:AS_ADMIN
select public.t_err($$update public.org_settings set notify = '{"handoverRemindMin": 1000, "mail": true, "handoverTo": []}' where org_id = '$$ || :'org_a' || $$'$$, 'org_settings_notify_check', 'ungültige Frist abgelehnt');
update public.org_settings set notify = '{"handoverRemindMin": 60, "mail": true, "handoverTo": []}' where org_id = :ORG_A;
:OP
select public.t_ok((public.notify_settings(:ORG_A)->>'handoverRemindMin')::int = 60, 'Administrator stellt 60 min ein');

-- ---------- 2. Erinnerung nach Ablauf der Frist ----------
:AS_BEAR
select (public.handover_open(:ORG_A, 'arbeitsplatz', :'wp1')).id as h1 \gset
select (public.handover_submit(:'h1', 'gelb', 'Test 5j Vorrichtung wackelt')).status as s \gset
select public.t_ok(public.notify_due_handovers(:ORG_A) = 0, 'vor Ablauf der Frist keine Erinnerung');
:BACKDATE
update public.shift_handovers set handed_at = now() - interval '61 minutes' where id = :'h1';
select set_config('allican.qual', '', false);
:AS_BEAR
select public.t_ok(public.notify_due_handovers(:ORG_A) = 3, 'nach Ablauf: Host, Administrator, Freigabe benachrichtigt');
select public.t_ok(public.notify_due_handovers(:ORG_A) = 0, 'kein zweites Mal');
select public.t_ok((select count(*) = 0 from public.notifications), 'Bearbeiter (nicht Empfänger) sieht keine');
select public.t_err($$insert into public.notifications (org_id, user_id, kind, title, dedupe_key) values ('$$ || :'org_a' || $$', auth.uid(), 'info', 'x', 'x')$$, 'permission denied', 'kein direktes Anlegen');
select public.t_err($$select public.notify_push('$$ || :'org_a' || $$', auth.uid(), 'info', 'x', '', '', '', '', 'y')$$, 'permission denied', 'notify_push nicht für die App');
select public.t_err('select public.notify_run()', 'permission denied', 'Server-Lauf nicht für die App');
:AS_LESE
select public.t_ok(public.notify_due_handovers(:ORG_A) = 0, 'Leser darf auslösen (nichts mehr fällig)');
:OP
select public.t_ok((select count(*) = 1 from public.audit_log where org_id = :ORG_A and entity_type = 'uebergabe' and entity_id = :'h1' and text like 'Erinnerung: seit mehr als 60 min%'), 'Erinnerung im Audit-Trail der Übergabe');
select public.t_ok((select count(*) = 3 and bool_and(mail_status = 'offen') and bool_and(link = '/uebergabe/a/' || :'wp1') from public.notifications where ref_id = :'h1'), 'Mail wartet, Link zur Übergabe');

-- ---------- 3. Glocke: lesen ----------
:AS_FREI
select public.t_ok((select count(*) = 1 and bool_and(title like 'Übergabe nicht übernommen: Test 5j Platz 1') from public.notifications), 'Freigabe sieht nur die eigene');
select id as n_frei from public.notifications limit 1 \gset
select public.t_err($$update public.notifications set read_at = now() where id = '$$ || :'n_frei' || $$'$$, 'permission denied', 'kein direktes Ändern');
select public.t_ok(public.notification_read(array[:'n_frei']::uuid[]) = 1, 'als gelesen markiert');
select public.t_ok(public.notification_read(array[:'n_frei']::uuid[]) = 0, 'gelesen bleibt gelesen');
:AS_ADMIN
select public.t_ok(public.notification_read(array[:'n_frei']::uuid[]) = 0, 'fremde Benachrichtigung nicht markierbar');
select public.t_ok(public.notification_read_all(:ORG_A) = 1, 'alle eigenen gelesen');
select public.t_err($$select public.notification_read_all('$$ || :'org_b' || $$')$$, 'Keine Berechtigung', 'fremde Firma');
:OP
select public.t_ok((select read_at is null from public.notifications where ref_id = :'h1' and user_id = '00000000-0000-0000-0000-0000000000a1'), 'Host weiter ungelesen');

-- ---------- 4. Empfänger einstellen, Mail aus, Tablet nie Empfänger ----------
:AS_ADMIN
update public.org_settings set notify = '{"handoverRemindMin": 60, "mail": false, "handoverTo": ["00000000-0000-0000-0000-0000000000a4", "00000000-0000-0000-0000-00000000d5b1", "00000000-0000-0000-0000-0000000000a5"]}' where org_id = :ORG_A;
:AS_BEAR
select (public.handover_open(:ORG_A, 'arbeitsplatz', :'wp2')).id as h2 \gset
select (public.handover_submit(:'h2', 'gruen', '')).status as s \gset
:BACKDATE
update public.shift_handovers set handed_at = now() - interval '2 hours' where id = :'h2';
select set_config('allican.qual', '', false);
:AS_BEAR
select public.t_ok(public.notify_due_handovers(:ORG_A) = 2, 'nur der eingestellte Bearbeiter – für beide offenen Übergaben (Tablet und Melder ohne Bereich nicht)');
select public.t_ok((select count(*) = 2 and bool_and(user_id = auth.uid()) from public.notifications), 'Bearbeiter sieht seine zwei');
select public.t_ok((select count(*) = 1 and bool_and(mail_status = 'aus') from public.notifications where ref_id = :'h2'), 'Mail aus → Status aus');

-- ---------- 5. Übernahme erledigt die Erinnerung ----------
:AS_FREI
select (public.handover_take(:'h1', 'übernommen')).status as s \gset
:OP
select public.t_ok((select count(*) = 4 and bool_and(resolved_at is not null) and count(*) filter (where mail_status = 'entfallen') = 3 from public.notifications where ref_id = :'h1'), 'Übernahme: erledigt, offene Mails entfallen');

-- ---------- 6. Ältere Übergaben (> 7 Tage) und andere Firmen bleiben still ----------
:AS_BEAR
select (public.handover_open(:ORG_A, 'arbeitsplatz', :'wp3')).id as h3 \gset
select (public.handover_submit(:'h3', 'gruen', '')).status as s \gset
:BACKDATE
update public.shift_handovers set handed_at = now() - interval '8 days' where id = :'h3';
select set_config('allican.qual', '', false);
:AS_BEAR
select public.t_ok(public.notify_due_handovers(:ORG_A) = 0, 'älter als 7 Tage: keine Erinnerung');
select public.t_err($$select public.notify_due_handovers('$$ || :'org_b' || $$')$$, 'Keine Berechtigung', 'fremde Firma nicht auslösbar');

-- ---------- 7. Server-Lauf und Mail-Rückmeldung (n8n über service_role) ----------
:AS_ADMIN
update public.org_settings set notify = '{"handoverRemindMin": 60, "mail": true, "handoverTo": []}' where org_id = :ORG_A;
:AS_BEAR
select (public.handover_open(:ORG_A, 'arbeitsplatz', :'wp4')).id as h4 \gset
select (public.handover_submit(:'h4', 'rot', 'Test 5j Not-Aus defekt')).status as s \gset
:BACKDATE
update public.shift_handovers set handed_at = now() - interval '90 minutes' where id = :'h4';
select set_config('allican.qual', '', false);
:AS_SRV
-- Der Server-Lauf legt seit Paket 1.1 auch Glocken zu neuen Dokument-Fassungen an (eigener Test S1): hier nur die Übergaben zählen
:OP
select count(*) as dok0 from public.notifications where ref_type = 'dokument' \gset
:AS_SRV
select (public.notify_run()->>'neu')::int as neu_run \gset
:OP
select count(*) as dok1 from public.notifications where ref_type = 'dokument' \gset
select public.t_ok(:neu_run - (:dok1 - :dok0) = 6, 'Server-Lauf: je 3 Empfänger für Platz 4 und den noch offenen Platz 2');
:AS_SRV
select public.t_ok((select count(*) = 3 and bool_and(subject like '[ALL I CAN] Übergabe nicht übernommen: Test 5j Platz 4') and bool_and(to_email like '%@muster-fertigung.test')
                      and bool_and(text like '%Not-Aus defekt%') from public.notify_mail_due(100) where link = '/uebergabe/a/' || :'wp4'), 'offene Mails mit Adresse und Text');
select id as m1 from public.notifications where ref_id = :'h4' and user_id = '00000000-0000-0000-0000-0000000000a1' \gset
select id as m2 from public.notifications where ref_id = :'h4' and user_id = '00000000-0000-0000-0000-0000000000a2' \gset
select public.t_ok(public.notify_mail_mark(:'m1', true) = 'gesendet', 'Mail gesendet');
select public.t_ok(public.notify_mail_mark(:'m1', true) = 'unverändert', 'nur einmal');
select public.notify_mail_mark(:'m2', false, 'SMTP 550') from generate_series(1, 4);
select public.t_ok((select mail_status = 'offen' and mail_tries = 4 from public.notifications where id = :'m2'), 'nach 4 Fehlern weiter offen');
select public.t_ok(public.notify_mail_mark(:'m2', false, 'SMTP 550') = 'fehler', 'nach 5 Fehlern: Fehler');
select public.t_ok((select count(*) = 1 from public.notify_mail_due(100) where link = '/uebergabe/a/' || :'wp4'), 'eine Mail bleibt offen');
:OP
-- Person deaktiviert → offene Mail entfällt
update public.memberships set active = false where user_id = '00000000-0000-0000-0000-0000000000a3' and org_id = :ORG_A;
:AS_SRV
select public.t_ok((select count(*) = 0 from public.notify_mail_due(100) where link = '/uebergabe/a/' || :'wp4'), 'deaktivierte Person: Mail entfällt');
:OP
update public.memberships set active = true where user_id = '00000000-0000-0000-0000-0000000000a3' and org_id = :ORG_A;
select public.t_ok((select mail_status = 'entfallen' from public.notifications where ref_id = :'h4' and user_id = '00000000-0000-0000-0000-0000000000a3'), 'Status entfallen');
:AS_HOST
select public.t_err('select * from public.notify_mail_due(10)', 'permission denied', 'Mail-Liste nicht für die App');

-- ---------- 8. Nichts wird gelöscht, Inhalt fest ----------
:OP
select public.t_err($$delete from public.notifications where id = '$$ || :'m1' || $$'$$, 'Löschen ist nicht erlaubt', 'kein Löschen');
select set_config('allican.qual', 'on', false);
select public.t_err($$update public.notifications set title = 'geändert' where id = '$$ || :'m1' || $$'$$, 'Inhalt einer Benachrichtigung ist fest', 'Inhalt fest');
select set_config('allican.qual', '', false);
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (5j)';
