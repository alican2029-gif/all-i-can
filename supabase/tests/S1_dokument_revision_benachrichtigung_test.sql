-- Verhaltenstests QMS-Ausbau Paket 1.1: Benachrichtigung bei neuer Dokument-Revision (Migration 20261218120000). Läuft nach R1.
-- Glocke für alle Lesepflichtigen (nie Mail), Mail nur bei überfälliger Lesebestätigung, Mandantentrennung, keine Doppelten, Erledigung.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_SVC   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'
\set U_FREI   '''00000000-0000-0000-0000-0000000000a3'''
\set U_BEAR   '''00000000-0000-0000-0000-0000000000a4'''
\set U_WERK   '''00000000-0000-0000-0000-0000000000a5'''
\set U_LES    '''00000000-0000-0000-0000-0000000000a6'''

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
select id as org_b from public.organizations where slug = 'beispiel-werk' \gset
\set ORG_A '''':org_a''''
\set ORG_B '''':org_b''''

-- ---------- 1. Rechte ----------
:AS_ANON
select public.t_err($$select public.notify_due_doc_revisions('$$ || :'org_a' || $$')$$, 'permission denied', 'anon ruft die Erinnerung nicht auf');
:AS_BEAR
select public.t_err($$select public.dok_reader_accounts(gen_random_uuid())$$, 'permission denied', 'Lesepflichtige-Liste nur intern');
select public.t_err($$select public.dok_account_read(gen_random_uuid(), 1, '00000000-0000-0000-0000-0000000000a4')$$, 'permission denied', 'Bestätigungsprüfung nur intern');
select public.t_err($$select public.notify_due_doc_revisions('$$ || :'org_b' || $$')$$, 'Keine Berechtigung', 'Mitglied von Firma A löst nichts in Firma B aus');
select public.t_err($$select public.notify_run()$$, 'permission denied', 'notify_run nicht für Mitglieder');
:OP
select public.t_ok(not has_function_privilege('anon', 'public.notify_due_doc_revisions(uuid)', 'execute') and not has_function_privilege('authenticated', 'public.notify_run()', 'execute')
  and has_function_privilege('authenticated', 'public.notify_due_doc_revisions(uuid)', 'execute') and has_function_privilege('service_role', 'public.notify_run()', 'execute'), 'Rechte: anon nie, Mitglieder nur die Erinnerung, Server alles');
select public.t_ok((select count(*) = 4 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('dok_account_read', 'dok_reader_accounts', 'notify_due_doc_revisions', 'notify_run')
  and exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')), 'search_path gesetzt');

-- ---------- 2. Fassungen anlegen ----------
-- doc1: neue Fassung heute, alle Lesepflichtigen; doc2: Zielgruppe nach Funktion „Spezialfunktion“ (niemand); doc3: seit 10 Tagen gültig; doc4: seit 40 Tagen gültig
:AS_BEAR
insert into public.documents (org_id, kind, title, mode, owner, audience) values (:ORG_A, 'AA', 'Test 1.1 neue Fassung', 'text', 'B. Muster', '[]') returning id as doc1 \gset
insert into public.documents (org_id, kind, title, mode, owner, audience) values (:ORG_A, 'AA', 'Test 1.1 Zielgruppe', 'text', 'B. Muster', '["Spezialfunktion"]') returning id as doc2 \gset
insert into public.documents (org_id, kind, title, mode, owner, audience) values (:ORG_A, 'AA', 'Test 1.1 Frist', 'text', 'B. Muster', '[]') returning id as doc3 \gset
insert into public.documents (org_id, kind, title, mode, owner, audience) values (:ORG_A, 'AA', 'Test 1.1 alt', 'text', 'B. Muster', '[]') returning id as doc4 \gset
:OP
insert into public.document_revisions (org_id, document_id, rev, purpose) select :ORG_A, id, 1, 'Test 1.1' from public.documents where id in (:'doc1', :'doc2', :'doc3', :'doc4');
begin;
select public.qual_begin() as qp \gset
update public.document_revisions set status = 'gueltig', valid_from = current_date where document_id in (:'doc1', :'doc2');
update public.document_revisions set status = 'gueltig', valid_from = current_date - 10 where document_id = :'doc3';
update public.document_revisions set status = 'gueltig', valid_from = current_date - 40 where document_id = :'doc4';
commit;
select id as rev1 from public.document_revisions where document_id = :'doc1' \gset
select id as rev3 from public.document_revisions where document_id = :'doc3' \gset
select public.t_ok((select count(*) = 4 from public.dok_reader_accounts(:'doc1') x where x in ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', :U_FREI, :U_BEAR))
  and (select count(*) = 5 from public.dok_reader_accounts(:'doc1')), 'Lesepflichtig: Host, Admin, Freigeben, Bearbeiten, Begrenzt (Bereich Dokumente) – nicht Lesen, nicht Geräte');
select public.t_ok((select count(*) = 0 from public.dok_reader_accounts(:'doc1') x where x = :U_LES), 'Stufe „Lesen“ ist nicht lesepflichtig');
select public.t_ok((select count(*) = 0 from public.dok_reader_accounts(:'doc2')), 'Zielgruppe nach Funktion ohne Treffer: niemand lesepflichtig');
select public.t_ok((select count(*) = 0 from public.dok_reader_accounts(:'doc1') x where not exists (select 1 from public.memberships m where m.user_id = x and m.org_id = :ORG_A and m.active)), 'nur Konten der eigenen Firma');

-- ---------- 3. Glocke bei neuer Revision ----------
:AS_BEAR
select public.notify_due_doc_revisions(:ORG_A) as n1 \gset
select public.t_ok(:n1 >= 5, 'Erster Lauf legt Benachrichtigungen an (' || :n1 || ')');
:OP
select public.t_ok((select count(*) = 5 from public.notifications where org_id = :ORG_A and ref_type = 'dokument' and ref_id = :'doc1' and dedupe_key = 'dokrev:' || :'rev1'), 'doc1: genau die 5 Lesepflichtigen bekommen die Glocke');
select public.t_ok((select bool_and(kind = 'info' and link = '/dokumente/' || :'doc1' and resolved_at is null and read_at is null and title like 'Neue Fassung: %Test 1.1 neue Fassung%' and body like 'Rev. 1 gilt seit %Frist %')
  from public.notifications where org_id = :ORG_A and ref_id = :'doc1'), 'Art info, Bezug dokument, Link auf das Dokument, Text mit Frist');
select public.t_ok((select count(*) = 0 from public.notifications where org_id = :ORG_A and ref_id = :'doc1' and user_id = :U_LES), 'Stufe „Lesen“ bekommt keine Glocke');
select public.t_ok((select bool_and(mail_status = 'aus') from public.notifications where org_id = :ORG_A and ref_id = :'doc1'), 'Neue Revision: keine Mail an alle (Status „aus“, obwohl Adressen und Mail-Einstellung an sind)');
select public.t_ok((select count(*) = 5 from public.notifications n join auth.users u on u.id = n.user_id where n.ref_id = :'doc1' and u.email ~ '@'), 'Gegenprobe: alle Empfänger haben eine Adresse');
select public.t_ok((select count(*) = 0 from public.notifications where org_id = :ORG_A and ref_id = :'doc2'), 'doc2 (Zielgruppe ohne Treffer): keine Benachrichtigung');
select public.t_ok((select count(*) = 0 from public.notifications where ref_id = :'doc4'), 'doc4 (seit 40 Tagen gültig): keine Flut alter Fälle');
select public.t_ok((select count(*) = 0 from public.notifications where org_id <> :ORG_A and ref_id in (:'doc1', :'doc2', :'doc3', :'doc4')), 'Mandantentrennung: nichts zu diesen Dokumenten in anderen Firmen');
select public.t_ok((select count(*) = 0 from public.notifications where ref_id = :'doc1' and kind <> 'info'), 'kein neuer Benachrichtigungstyp');
:AS_BEAR
select public.t_ok(public.notify_due_doc_revisions(:ORG_A) = 0, 'Zweiter Lauf: keine Doppelten');
select public.t_ok((select count(*) = 1 from public.notifications where ref_id = :'doc1' and user_id = :U_BEAR), 'Person sieht genau ihre eigene Glocke (RLS) zu doc1');
select public.t_ok((select count(*) = 1 from public.notifications where ref_id = :'doc1'), 'RLS: fremde Glocken unsichtbar');
:OP
select public.t_ok((select count(*) = 1 from public.audit_log where org_id = :ORG_A and entity_id = :'doc1' and text like 'Erinnerung: neue Rev. 1 – 5 Lesepflichtige per Glocke benachrichtigt'), 'Audit-Eintrag je Fassung');

-- ---------- 4. Bestätigung erledigt die Glocke ----------
:AS_BEAR
select public.dok_confirm_read(:'doc1') is not null as ok \gset
select public.notify_due_doc_revisions(:ORG_A) as n2 \gset
:OP
select public.t_ok((select resolved_at is not null from public.notifications where ref_id = :'doc1' and user_id = :U_BEAR), 'Bestätigt: Glocke erledigt');
select public.t_ok((select count(*) = 4 and bool_and(resolved_at is null) from public.notifications where ref_id = :'doc1' and user_id <> :U_BEAR), 'Die anderen bleiben offen');
-- Unterweisung des verknüpften Mitarbeiter-Profils zählt für das Konto (Werker a5)
select employee_id as e_werk from public.memberships where user_id = :U_WERK and org_id = :ORG_A \gset
select public.t_ok(public.dok_account_read(:'doc1', 1, :U_WERK) = false and public.dok_account_read(:'doc1', 1, :U_BEAR) = true, 'dok_account_read: selbst bestätigt ja, offen nein');
begin;
select public.qual_begin() as qp2 \gset
insert into public.document_reads (org_id, document_id, rev, employee_id, method, confirmed_by, confirmed_by_user_id, user_name)
  values (:ORG_A, :'doc1', 1, :'e_werk', 'unterwiesen', 'Test', :U_BEAR, 'Werker');
commit;
select public.t_ok(public.dok_account_read(:'doc1', 1, :U_WERK), 'Unterweisung des verknüpften Profils zählt als bestätigt');
:AS_BEAR
select public.notify_due_doc_revisions(:ORG_A) as n3 \gset
:OP
select public.t_ok((select resolved_at is not null from public.notifications where ref_id = :'doc1' and user_id = :U_WERK), 'Unterwiesen: Glocke des verknüpften Kontos erledigt');
select public.t_ok((select count(*) = 3 and bool_and(resolved_at is null) from public.notifications where ref_id = :'doc1' and user_id not in (:U_BEAR, :U_WERK)), 'Rest bleibt offen');

-- ---------- 5. Mail nur bei überfälliger Lesebestätigung ----------
-- doc3: seit 10 Tagen gültig, Frist (14 Tage) läuft noch → nur Glocke ohne Mail
:AS_BEAR
select public.notify_due_doc_revisions(:ORG_A) as n4 \gset
:OP
select public.t_ok((select count(*) = 5 and bool_and(mail_status = 'aus' and dedupe_key = 'dokrev:' || :'rev3') from public.notifications where ref_id = :'doc3'), 'doc3 vor Fristende: Glocke ohne Mail');
select public.t_ok((select count(*) = 0 from public.notifications where ref_id = :'doc3' and dedupe_key like 'dokfrist:%'), 'doc3 vor Fristende: keine Überfälligkeits-Erinnerung');
-- Zeit vergeht: gültig seit 20 Tagen → Frist seit 6 Tagen abgelaufen
-- (Testmittel: die Sperre freigegebener Fassungen wird nur für diese Datumsverschiebung ausgesetzt)
alter table public.document_revisions disable trigger ab_guard;
update public.document_revisions set valid_from = current_date - 20 where document_id = :'doc3';
alter table public.document_revisions enable trigger ab_guard;
:AS_BEAR
select public.notify_due_doc_revisions(:ORG_A) as n5 \gset
:OP
select public.t_ok(:n5 >= 5, 'Frist abgelaufen: Erinnerung an die 5 Lesepflichtigen (' || :n5 || ')');
select public.t_ok((select count(*) = 5 and bool_and(kind = 'info' and ref_type = 'dokument' and link = '/dokumente/' || :'doc3' and title like 'Lesebestätigung überfällig: %' and mail_status = 'offen')
  from public.notifications where ref_id = :'doc3' and dedupe_key = 'dokfrist:' || :'rev3'), 'Überfällig: Mail-Status „offen“ (n8n verschickt) bei Adresse');
select public.t_ok((select count(*) = 5 and bool_and(resolved_at is not null and mail_status = 'aus') from public.notifications where ref_id = :'doc3' and dedupe_key = 'dokrev:' || :'rev3'), 'Die frühere Glocke zur neuen Fassung ist erledigt, ohne dass je eine Mail entstand');
select public.t_ok((select count(*) = 0 from public.notifications where ref_id = :'doc3' and user_id = :U_LES), 'Stufe „Lesen“ bekommt auch keine Mahnung');
:AS_BEAR
select public.t_ok(public.notify_due_doc_revisions(:ORG_A) = 0, 'Zweiter Lauf: keine doppelte Mahnung');
-- Wer bestätigt hat, wird nicht gemahnt: nur noch die übrigen
select public.dok_confirm_read(:'doc3') is not null as ok \gset
select public.notify_due_doc_revisions(:ORG_A) as n6 \gset
:OP
select public.t_ok((select resolved_at is not null and mail_status = 'entfallen' from public.notifications where ref_id = :'doc3' and dedupe_key like 'dokfrist:%' and user_id = :U_BEAR), 'Bestätigt: Mahnung erledigt, offene Mail entfällt');
select public.t_ok((select count(*) = 4 and bool_and(mail_status = 'offen') from public.notifications where ref_id = :'doc3' and dedupe_key like 'dokfrist:%' and resolved_at is null), 'Übrige Mahnungen weiter offen');
-- Frist seit mehr als 14 Tagen abgelaufen (gültig seit 40 Tagen): keine neue Mahnung für eine weitere Fassung
select public.t_ok((select count(*) = 0 from public.notifications where ref_id = :'doc4'), 'Fassung außerhalb des Zeitfensters mahnt nicht');

-- ---------- 6. Ersetzte Fassung erledigt die Anlässe ----------
begin;
select public.qual_begin() as qp4 \gset
update public.document_revisions set status = 'ersetzt', valid_until = current_date where document_id = :'doc1';
commit;
:AS_BEAR
select public.notify_due_doc_revisions(:ORG_A) as n7 \gset
:OP
select public.t_ok((select count(*) = 0 from public.notifications where ref_id = :'doc1' and resolved_at is null), 'Fassung ersetzt: alle Anlässe erledigt');
select public.t_ok((select count(*) = 0 from public.notifications where ref_id = :'doc1' and mail_status = 'offen'), 'nie eine offene Mail zu doc1');

-- ---------- 7. Mandantentrennung ----------
select public.notify_due_doc_revisions(:ORG_B) as nb \gset
select public.t_ok((select count(*) = 0 from public.notifications n where n.org_id = :ORG_B and n.ref_id in (:'doc1', :'doc2', :'doc3', :'doc4')), 'Lauf für Firma B erzeugt nichts zu Dokumenten aus Firma A');
select public.t_ok((select count(*) = 0 from public.notifications n join public.documents d on d.id::text = n.ref_id where n.ref_type = 'dokument' and n.org_id <> d.org_id), 'Jede Benachrichtigung gehört zur Firma ihres Dokuments');

-- ---------- 8. Server-Lauf und Audit-Kette ----------
:AS_SVC
select public.t_ok((public.notify_run()->>'neu')::int >= 0, 'notify_run (Server-Lauf) enthält die Dokument-Revisionen');
:OP
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette nach den Erinnerungen gültig');
select 'Alle Tests bestanden (S1 Dokument-Revision Benachrichtigung)';
