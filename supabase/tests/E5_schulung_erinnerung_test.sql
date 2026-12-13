-- Verhaltenstests B5 (Termin- und Unterweisungs-Erinnerungen). Läuft nach E4.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_SRV   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
select id as org_b from public.organizations where slug = 'beispiel-werk' \gset
-- Testaufbau: zwei Personen, eine Qualifikation, ein ablaufender Nachweis, ein Termin morgen
insert into public.employees (org_id, first_name, last_name, team, start_date) values (:ORG_A, 'Test', 'B5-Ablauf', 'B5', current_date - 400), (:ORG_A, 'Test', 'B5-Termin', 'B5', current_date - 400);
select id as e1 from public.employees where org_id = :ORG_A and last_name = 'B5-Ablauf' \gset
select id as e2 from public.employees where org_id = :ORG_A and last_name = 'B5-Termin' \gset
insert into public.skills (org_id, name, category, interval_months, teams) values (:ORG_A, 'Test B5 Kran', 'qualiKategorien:maschine', 12, '{B5}');
select id as sk from public.skills where org_id = :ORG_A and name = 'Test B5 Kran' \gset
insert into public.training_records (org_id, employee_id, skill_id, trainer, trained_at, valid_until, status, effective)
  values (:ORG_A, :'e1', :'sk', 'T. Trainer', current_date - 355, current_date + 10, 'geschult', true);
select count(*) as n_resp from public.notify_training_recipients(:ORG_A) \gset
select public.t_ok(:n_resp >= 1, 'es gibt Verantwortliche');

-- ---------- 1. Ablaufende Qualifikation ----------
:AS_BEAR
select public.notify_due_trainings(:ORG_A) >= :n_resp as ok1 \gset
select public.t_ok(:'ok1', 'Verantwortliche benachrichtigt');
select public.t_ok(public.notify_due_trainings(:ORG_A) = 0, 'kein zweites Mal');
:OP
select public.t_ok((select count(*) = :n_resp and bool_and(link = '/schulungen') and bool_and(title like 'Nachschulung fällig: Test B5-Ablauf%')
  from public.notifications n join public.training_records r on r.id::text = n.ref_id where r.employee_id = :'e1' and n.ref_type = 'unterweisung'), 'eine je Verantwortlichem mit Name und Link');
select public.t_ok((select count(*) = 1 from public.audit_log where org_id = :ORG_A and entity_type = 'schulung' and entity_id = :'e1' and text like 'Erinnerung: „Test B5 Kran“%'), 'Audit-Eintrag');

-- ---------- 2. Termin in den nächsten 24 Stunden; erledigt die Unterweisungs-Erinnerung der eingeplanten Person ----------
insert into public.training_sessions (org_id, skill_id, date, time, duration_min, location, trainer, participants)
  values (:ORG_A, :'sk', (now() at time zone public.org_timezone(:ORG_A) + interval '2 hours')::date, (now() at time zone public.org_timezone(:ORG_A) + interval '2 hours')::time(0), 60, 'Raum 1', 'T. Trainer', array[:'e1', :'e2']::uuid[]);
select id as s1 from public.training_sessions where org_id = :ORG_A and skill_id = :'sk' \gset
:AS_HOST
select public.t_ok(public.notify_due_trainings(:ORG_A) = :n_resp, 'Termin: Verantwortliche');
:OP
select public.t_ok((select bool_and(resolved_at is not null) and bool_and(mail_status <> 'offen') from public.notifications n join public.training_records r on r.id::text = n.ref_id
  where r.employee_id = :'e1' and n.ref_type = 'unterweisung'), 'Termin geplant → Unterweisungs-Erinnerung erledigt, Mail entfällt');
select public.t_ok((select count(*) = :n_resp and bool_and(body like '%Teilnehmende: Test B5-Ablauf, Test B5-Termin') from public.notifications where ref_id = :'s1'), 'Teilnehmende genannt');
update public.training_sessions set status = 'abgesagt' where id = :'s1';
:AS_HOST
select public.notify_due_trainings(:ORG_A) as dummy \gset
:OP
select public.t_ok((select bool_and(resolved_at is not null) from public.notifications where ref_id = :'s1'), 'Absage erledigt die Termin-Erinnerung');

-- ---------- 3. Rechte ----------
:AS_BEAR
select public.t_err('select public.notify_due_trainings(''' || :'org_b' || ''')', 'Keine Berechtigung', 'fremde Firma');
select public.t_err('select public.notify_training_recipients(''' || :'org_a' || ''')', 'permission denied', 'Empfängerliste nicht für die App');
select public.t_err('select public.notify_run()', 'permission denied', 'Server-Lauf nicht für die App');
:OP
select public.t_ok(not has_function_privilege('anon', 'public.notify_due_trainings(uuid)', 'execute'), 'anon ohne Zugriff');
select public.t_ok(to_regprocedure('public.training_due_notifications()') is null and to_regprocedure('public.training_mark_notified(text,text)') is null, 'alter Versandweg entfernt');
:AS_SRV
select public.t_ok((public.notify_run() ->> 'neu') is not null, 'Server-Lauf läuft mit Schulungen');
:OP
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (B5)';
