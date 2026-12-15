-- Verhaltenstests Phase E, E3-5 (Kopie der Benachrichtigungen an die Vertretung). Läuft nach K1 (dort bestehen Vertretungen: A3 wird heute von A6 vertreten).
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
\set A3 '''00000000-0000-0000-0000-0000000000a3'''
\set A4 '''00000000-0000-0000-0000-0000000000a4'''
\set A6 '''00000000-0000-0000-0000-0000000000a6'''
select public.t_ok(public.deputy_of(:ORG_A, :A3) = :A6::uuid, 'Voraussetzung: A3 wird heute von A6 vertreten');
select count(*) as n_aud0 from public.audit_log where org_id = :ORG_A and entity_type = 'vertretung' and text like 'Benachrichtigung für%' \gset

-- ---------- 1. Kopie entsteht ----------
select public.t_ok(public.notify_push(:ORG_A, :A3, 'uebergabe_offen', 'K2 Übergabe offen', 'Bitte übernehmen', '/uebergabe', 'uebergabe', 'k2-1', 'k2-dk-1'), 'Benachrichtigung für die abwesende Person entsteht');
select public.t_ok((select count(*) from public.notifications where org_id = :ORG_A and user_id = :A3::uuid and dedupe_key = 'k2-dk-1') = 1, 'abwesende Person bekommt weiter alles');
select public.t_ok((select count(*) from public.notifications where org_id = :ORG_A and user_id = :A6::uuid and dedupe_key like 'vertretung:%k2-dk-1') = 1, 'Vertretung bekommt genau eine Kopie');
select public.t_ok((select title like 'In Vertretung für %: K2 Übergabe offen' and link = '/uebergabe' and ref_type = 'uebergabe' and ref_id = 'k2-1' and kind = 'uebergabe_offen'
                     from public.notifications where org_id = :ORG_A and user_id = :A6::uuid and dedupe_key like 'vertretung:%k2-dk-1'), 'Kopie: Titel mit Hinweis, gleicher Link und Anlass');
-- doppelt ausgeschlossen
select public.t_ok(not public.notify_push(:ORG_A, :A3, 'uebergabe_offen', 'K2 Übergabe offen', 'Bitte übernehmen', '/uebergabe', 'uebergabe', 'k2-1', 'k2-dk-1'), 'zweiter Aufruf: keine neue Benachrichtigung');
select public.t_ok((select count(*) from public.notifications where org_id = :ORG_A and dedupe_key like '%k2-dk-1') = 2, 'weiterhin genau zwei Zeilen (Original + Kopie)');
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'vertretung' and text like 'Benachrichtigung für%') = :n_aud0 + 1, 'Audit: genau ein Eintrag für die Weiterleitung');

-- ---------- 2. Nie kopiert ----------
select public.t_ok(public.notify_push(:ORG_A, :A3, 'unterweisung', 'K2 Nachschulung', 'b', '/schulungen', 'unterweisung', 'k2-2', 'k2-dk-2'), 'Unterweisung für die abwesende Person entsteht');
select public.t_ok((select count(*) from public.notifications where org_id = :ORG_A and dedupe_key like '%k2-dk-2') = 1, 'Unterweisung: keine Kopie');
select public.t_ok(public.notify_push(:ORG_A, :A3, 'termin', 'K2 Schulung', 'b', '/schulungen', 'schulung_termin', 'k2-3', 'k2-dk-3'), 'Schulungstermin entsteht');
select public.t_ok((select count(*) from public.notifications where org_id = :ORG_A and dedupe_key like '%k2-dk-3') = 1, 'Schulungsteilnahme: keine Kopie');
select public.t_ok(public.notify_push(:ORG_A, :A3, 'info', 'K2 Hinweis', 'b', '/start', '', '', 'k2-dk-4'), 'Hinweis entsteht');
select public.t_ok((select count(*) from public.notifications where org_id = :ORG_A and dedupe_key like '%k2-dk-4') = 1, 'Hinweis: keine Kopie');

-- ---------- 3. Keine Vertretung: keine Kopie; Ketten werden nicht verfolgt ----------
select public.t_ok(public.notify_push(:ORG_A, :A4, 'uebergabe_offen', 'K2 Ohne Vertretung', 'b', '/uebergabe', 'uebergabe', 'k2-5', 'k2-dk-5'), 'Benachrichtigung für Person ohne Vertretung');
select public.t_ok((select count(*) from public.notifications where org_id = :ORG_A and dedupe_key like '%k2-dk-5') = 1, 'ohne Vertretung: keine Kopie');
select public.t_ok(public.notify_push(:ORG_A, :A6, 'uebergabe_offen', 'K2 Für die Vertretung', 'b', '/uebergabe', 'uebergabe', 'k2-6', 'k2-dk-6'), 'Benachrichtigung für die Vertretung selbst');
select public.t_ok((select count(*) from public.notifications where org_id = :ORG_A and dedupe_key like '%k2-dk-6') = 1, 'Vertretung hat selbst keine Vertretung: keine weitere Kopie');

-- ---------- 4. Erledigen betrifft Original und Kopie ----------
select public.t_ok(public.notify_resolve(:ORG_A, 'uebergabe', 'k2-1') = 2, 'notify_resolve erledigt Original und Kopie');

-- ---------- 5. Nach dem Beenden keine Kopie mehr ----------
select dep.id as k2dep from public.deputies dep where dep.org_id = :ORG_A and dep.absent_user = :A3::uuid and dep.deputy_user = :A6::uuid and dep.revoked_at is null limit 1 \gset
:AS_FREI
select public.deputy_revoke(:ORG_A, :'k2dep');
:OP
select public.t_ok(public.notify_push(:ORG_A, :A3, 'uebergabe_offen', 'K2 Nach dem Beenden', 'b', '/uebergabe', 'uebergabe', 'k2-7', 'k2-dk-7'), 'Benachrichtigung nach dem Beenden');
select public.t_ok((select count(*) from public.notifications where org_id = :ORG_A and dedupe_key like '%k2-dk-7') = 1, 'beendete Vertretung: keine Kopie');

-- ---------- 6. Rechte und Modul ----------
select public.t_ok(not has_function_privilege('anon', 'public.notify_push(uuid, uuid, text, text, text, text, text, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.notify_push(uuid, uuid, text, text, text, text, text, text, text)', 'execute'), 'notify_push weiterhin nicht für Anwender oder anon');
select public.t_ok(coalesce((select proconfig::text from pg_proc where oid = 'public.notify_push(uuid, uuid, text, text, text, text, text, text, text)'::regprocedure), '') like '%search_path=public%', 'search_path fest');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (K2 Vertretung Benachrichtigung)';
