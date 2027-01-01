-- Verhaltenstests: interne Hilfsfunktionen und Protokoll-Sequenzen ohne direkten Zugriff (Migration 20270101120000). Läuft nach AA1.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

create temp view interne_funktionen as
  select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in (
     'audit_append', 'inspection_orders_backfill_received', 'supplier_used', 'supplier_audit_matches', 'pin_rules', 'notify_settings', 'org_shift_at',
     'dok_kind_cfg', 'dok_fmt_nr', 'dok_nr_seq', 'deputy_of', 'dok_account_read', 'dok_reader_accounts');

-- ---------- 1. Funktionen ----------
select public.t_ok((select count(*) = 13 and count(distinct proname) = 13 from interne_funktionen), 'alle 13 internen Funktionen vorhanden, keine Überladung');
select public.t_ok(not exists (select 1 from interne_funktionen where has_function_privilege('anon', oid, 'execute')), 'interne Funktionen: anon ohne Ausführungsrecht');
select public.t_ok(not exists (select 1 from interne_funktionen where has_function_privilege('authenticated', oid, 'execute')), 'interne Funktionen: authenticated ohne Ausführungsrecht');
select public.t_ok(has_function_privilege('authenticated', 'public.org_today(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.org_timezone(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.actor_name(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.can_report(uuid)', 'execute'), 'org_today, org_timezone, actor_name, can_report bleiben für authenticated offen');

-- ---------- 2. Sequenzen (has_sequence_privilege mit Liste: wahr, sobald eines der Rechte besteht) ----------
select public.t_ok(pg_get_serial_sequence('public.audit_log', 'id') is not null and pg_get_serial_sequence('public.master_data_log', 'id') is not null, 'beide Protokoll-Sequenzen vorhanden');
select public.t_ok(not has_sequence_privilege('anon', pg_get_serial_sequence('public.audit_log', 'id'), 'USAGE, SELECT, UPDATE')
  and not has_sequence_privilege('authenticated', pg_get_serial_sequence('public.audit_log', 'id'), 'USAGE, SELECT, UPDATE'), 'audit_log-Sequenz: anon und authenticated ohne USAGE, SELECT, UPDATE');
select public.t_ok(not has_sequence_privilege('anon', pg_get_serial_sequence('public.master_data_log', 'id'), 'USAGE, SELECT, UPDATE')
  and not has_sequence_privilege('authenticated', pg_get_serial_sequence('public.master_data_log', 'id'), 'USAGE, SELECT, UPDATE'), 'master_data_log-Sequenz: anon und authenticated ohne USAGE, SELECT, UPDATE');
select 'Alle Tests bestanden (Z1 Interne Funktionen)';
