-- Verhaltenstests Phase C 4a-1 (Live-Basis). Läuft nach F4.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_MELD  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_TAB   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000d5b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
select 'org:' || :ORG_A as topic_a \gset

select public.t_ok((select count(*) = 102 and bool_and(n = 2) from (select t.tgrelid, count(*) as n from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where p.proname = 'live_signal' and not t.tgisinternal group by t.tgrelid) x), 'alle Tabellen, je Anlegen und Ändern');
select public.t_ok(not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where p.proname = 'live_signal' and t.tgrelid in ('public.audit_log'::regclass, 'public.employee_pins'::regclass, 'public.worker_sessions'::regclass, 'public.org_counters'::regclass)),
  'Audit-Trail, PINs, Sitzungen und Zähler bleiben außen vor');

-- ---------- Signale ----------
select coalesce(max(id), 0) as m0 from realtime.messages \gset
insert into public.measures (org_id, ref_type, ref_id, phase, title) values (:ORG_A, 'fmea', 'live-test', 'FMEA', 'Live-Signal prüfen') returning id as m \gset
select public.t_ok((select count(*) = 1 and bool_and(topic = :'topic_a' and private and event = 'changed' and payload = '{"area":"massnahmen"}'::jsonb) from realtime.messages where id > :m0),
  'Anlegen: genau ein privates Signal an die Firma, nur der Bereichsname');
select coalesce(max(id), 0) as m1 from realtime.messages \gset
update public.measures set title = 'Live-Signal geprüft' where id = :'m';
select public.t_ok((select count(*) = 1 from realtime.messages where id > :m1 and payload->>'area' = 'massnahmen'), 'Ändern: ein Signal');
select coalesce(max(id), 0) as m2 from realtime.messages \gset
update public.measures set title = title where id = '00000000-0000-0000-0000-000000000000';
select public.t_ok((select count(*) = 0 from realtime.messages where id > :m2), 'Änderung ohne Treffer sendet nichts');
:OP
select coalesce(max(id), 0) as m3 from realtime.messages \gset
:AS_HOST
select (public.handover_open(:ORG_A, 'bereich', null, 'sfmBereiche:montage')).id as h \gset
:OP
select public.t_ok(not exists (select 1 from realtime.messages where id > :m3 and (topic <> :'topic_a' or payload - 'area' <> '{}'::jsonb)), 'Übergabe: nie Datensätze im Signal');
select public.t_ok(exists (select 1 from realtime.messages where payload->>'area' = 'uebergabe' and topic = :'topic_a'), 'Übergabe signalisiert');
select public.t_ok(exists (select 1 from realtime.messages where payload->>'area' = 'benachrichtigungen'), 'Benachrichtigungen aus früheren Tests signalisiert');

-- ---------- Ein Signal je Vorgang ----------
select coalesce(max(id), 0) as m4 from realtime.messages \gset
begin;
update public.measures set title = 'Sammel 1' where id = :'m';
update public.measures set title = 'Sammel 2' where id = :'m';
commit;
select public.t_ok((select count(*) = 1 from realtime.messages where id > :m4), 'zwei Änderungen in einem Vorgang: ein Signal');
select coalesce(max(id), 0) as m5 from realtime.messages \gset
update public.measures set title = 'danach' where id = :'m';
select public.t_ok((select count(*) = 1 from realtime.messages where id > :m5), 'nächster Vorgang: wieder ein Signal');
select coalesce(max(id), 0) as m6 from realtime.messages \gset
update public.organizations set name = name where id = :ORG_A;
select public.t_ok((select count(*) = 1 from realtime.messages where id > :m6 and topic = :'topic_a' and payload->>'area' = 'konto'), 'Firmendaten signalisieren an die eigene Firma');
select coalesce(max(id), 0) as m7 from realtime.messages \gset
update public.org_settings set updated_at = updated_at where org_id = :ORG_A;
select public.t_ok((select count(distinct payload->>'area') = 5 and count(*) = 5 from realtime.messages where id > :m7), 'Einstellungen: fünf Bereiche');

-- ---------- Empfangen: nur die eigene Firma ----------
select set_config('realtime.topic', :'topic_a', false) \gset
:AS_HOST
select public.t_ok((select count(*) > 0 from realtime.messages), 'Host hört die eigene Firma');
:AS_MELD
select public.t_ok((select count(*) > 0 from realtime.messages), '„Begrenzt“ hört die eigene Firma');
:AS_TAB
select public.t_ok((select count(*) > 0 from realtime.messages), 'Tablet hört die eigene Firma');
:AS_FREMD
select public.t_ok((select count(*) = 0 from realtime.messages), 'fremde Firma hört nichts');
:AS_ANON
select public.t_ok((select count(*) = 0 from realtime.messages), 'anon hört nichts');
:AS_HOST
select public.t_err($$insert into realtime.messages (topic, event, payload) values ('$$ || :'topic_a' || $$', 'changed', '{"area":"massnahmen"}')$$, 'row-level security', 'Browser kann nicht senden');
select set_config('realtime.topic', 'org:kaputt', false) \gset
select public.t_ok((select count(*) = 0 from realtime.messages), 'unbekanntes Kanalformat: nichts');
:OP
update public.memberships set active = false where org_id = :ORG_A and user_id = '00000000-0000-0000-0000-0000000000a5';
select set_config('realtime.topic', :'topic_a', false) \gset
:AS_MELD
select public.t_ok((select count(*) = 0 from realtime.messages), 'deaktivierte Person hört nichts');
:OP
update public.memberships set active = true where org_id = :ORG_A and user_id = '00000000-0000-0000-0000-0000000000a5';

-- ---------- Härtung ----------
select public.t_ok(not has_function_privilege('anon', 'public.live_topic_allowed(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.live_watch(regclass, text[])', 'execute')
  and not has_function_privilege('authenticated', 'public.live_signal()', 'execute')
  and not has_function_privilege('anon', 'public.live_signal()', 'execute'), 'Funktionen nicht direkt aufrufbar, anon ohne Zugriff');

-- ---------- Senden fällt aus: Speichern geht trotzdem ----------
begin;
create or replace function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language plpgsql as $f$ begin raise exception 'Realtime gestört'; end $f$;
set local client_min_messages = error;
update public.measures set title = 'trotz Störung gespeichert' where id = :'m';
select public.t_ok((select title = 'trotz Störung gespeichert' from public.measures where id = :'m'), 'Störung beim Senden verhindert das Speichern nicht');
rollback;
select 'Alle Tests bestanden (4a Live)';
