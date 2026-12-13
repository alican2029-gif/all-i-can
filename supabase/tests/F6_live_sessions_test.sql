-- Verhaltenstests Phase C 4b (Live-Sitzungen, Beitritt ohne Konto). Läuft nach F5.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_MELD  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_TAB   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000d5b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'
\set AS_SRV   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
select repeat('a', 64) as t1, repeat('b', 64) as t2, repeat('c', 64) as t3 \gset

-- ---------- Anlegen: ab „Bearbeiten“, nie Tablet, nie Gast ----------
:AS_MELD
select public.t_err($$select public.live_session_create('$$ || :'org_a' || $$', 'Testrunde')$$, 'Bearbeiten', '„Begrenzt“ startet nicht');
:AS_TAB
select public.t_err($$select public.live_session_create('$$ || :'org_a' || $$', 'Testrunde')$$, 'Bearbeiten', 'Tablet startet nicht');
:AS_FREMD
select public.t_err($$select public.live_session_create('$$ || :'org_a' || $$', 'Testrunde')$$, 'Bearbeiten', 'fremde Firma startet nicht');
:AS_ANON
select public.t_err($$select public.live_session_create('$$ || :'org_a' || $$', 'Testrunde')$$, 'permission denied', 'anon startet nicht');
:AS_BEAR
select public.t_err($$select public.live_session_create('$$ || :'org_a' || $$', 'ab')$$, '3 bis 120', 'Titel zu kurz');
select public.t_err($$select public.live_session_create('$$ || :'org_a' || $$', 'Testrunde', 600)$$, '8 Stunden', 'Dauer zu lang');
select r->>'id' as s, r->>'code' as code, r->>'nr' as nr from (select public.live_session_create(:ORG_A, 'Testrunde Montage', 60) as r) x \gset
select public.t_ok(:'code' ~ '^[A-Z2-9]{4}-[A-Z2-9]{4}$' and :'nr' ~ '^LIVE-\d{4}-\d{3}$', 'Code und Nummer vom Server');
select public.t_ok((select count(*) = 1 from public.live_sessions where id = :'s'), 'Bearbeiter sieht die Sitzung');
select public.t_err($$select code_hash from public.live_sessions$$, 'permission denied', 'Code-Hash nicht lesbar');
select public.t_err($$select token_hash from public.live_participants$$, 'permission denied', 'Token-Hash nicht lesbar');
select public.t_err($$update public.live_sessions set title = 'x' where id = '$$ || :'s' || $$'$$, 'permission denied', 'kein direktes Schreiben');
select public.t_err($$select public.live_join('$$ || :'code' || $$', repeat('d', 64))$$, 'permission denied', 'auch Angemeldete rufen live_join nicht');
:AS_MELD
select public.t_ok((select count(*) = 0 from public.live_sessions), '„Begrenzt“ sieht keine Sitzungen');
:AS_TAB
select public.t_ok((select count(*) = 0 from public.live_sessions), 'Tablet sieht keine Sitzungen');
:AS_FREMD
select public.t_ok((select count(*) = 0 from public.live_sessions), 'fremde Firma sieht nichts');
select public.t_err($$select public.live_session_end('$$ || :'s' || $$')$$, 'nicht gefunden', 'fremde Firma beendet nicht');

-- ---------- anon bleibt gesperrt ----------
:AS_ANON
select public.t_err($$select * from public.live_sessions$$, 'permission denied', 'anon liest keine Sitzungen');
select public.t_err($$select * from public.live_participants$$, 'permission denied', 'anon liest keine Teilnehmenden');
select public.t_err($$select public.live_join('$$ || :'code' || $$', repeat('d', 64))$$, 'permission denied', 'anon ruft live_join nicht');
select public.t_err($$select public.live_state(repeat('a', 64))$$, 'permission denied', 'anon ruft live_state nicht');
select public.t_err($$select public.live_leave(repeat('a', 64))$$, 'permission denied', 'anon ruft live_leave nicht');
:OP
select public.t_ok(not exists (select 1 from pg_policies where tablename like 'live\_%' and (roles && array['anon', 'public']::name[])), 'keine Policy für anon');

-- ---------- Beitreten (Server) ----------
select coalesce(max(id), 0) as m0 from realtime.messages \gset
:AS_SRV
select public.t_ok((public.live_join('ZZZZ-ZZZZ', :'t1'))->>'result' = 'ungueltig', 'falscher Code');
select public.t_ok((public.live_join('kurz', :'t1'))->>'result' = 'ungueltig', 'zu kurzer Code');
select public.t_ok((public.live_join(lower(replace(:'code', '-', ' ')), :'t1', E'  Alex\n\tM.  '))->>'result' = 'ok', 'Code auch klein und ohne Strich');
select public.t_ok((public.live_join(:'code', :'t2'))->>'no' = '2', 'fortlaufende Nummer, ohne Spitzname');
select public.t_ok(public.live_state(:'t1') @> '{"state":"offen","no":1,"nickname":"Alex M.","count":2,"title":"Testrunde Montage"}', 'Stand für den Gast');
select public.t_ok(not (public.live_state(:'t1') ?| array['org_id', 'id', 'participants', 'code']), 'Stand ohne interne Daten');
select public.t_ok(public.live_state(:'t3')->>'state' = 'unbekannt', 'unbekanntes Token');
:OP
select public.t_ok(exists (select 1 from realtime.messages where id > :m0 and payload->>'area' = 'sitzungen' and topic = 'org:' || :ORG_A), 'Beitritt signalisiert an die Moderation');
select public.t_ok((select count(*) = 1 from public.audit_log where entity_type = 'live' and entity_id = :'s'), 'kein Audit je Beitritt');

-- ---------- Entfernen, Verlassen ----------
select id as p1 from public.live_participants where token_hash = :'t1' \gset
:AS_BEAR
select public.live_participant_remove(:'p1');
select public.live_participant_remove(:'p1');
:AS_SRV
select public.t_ok(public.live_state(:'t1')->>'state' = 'entfernt', 'Entfernte sehen nur „entfernt“');
select public.live_leave(:'t2');
select public.t_ok(public.live_state(:'t2')->>'state' = 'unbekannt', 'abgemeldetes Token ist ungültig');
:OP
select public.t_ok((select count(*) = 1 from public.audit_log where entity_id = :'s' and text = 'Teilnehmer 1 entfernt'), 'Audit ohne Spitznamen, nur einmal');
select public.t_err($$delete from public.live_participants$$, '.', 'nie löschen');
select public.t_err($$update public.live_participants set nickname = 'x'$$, 'vorgesehenen Funktionen', 'auch der Betreiber nicht direkt');

-- ---------- Neuer Code, Verlängern, Obergrenze, Ablauf ----------
:AS_BEAR
select (public.live_session_new_code(:'s'))->>'code' as code2 \gset
select public.t_ok((public.live_session_extend(:'s', 60)) > now() + interval '110 minutes', 'verlängert');
:AS_SRV
select public.t_ok((public.live_join(:'code', :'t3'))->>'result' = 'ungueltig', 'alter Code ungültig');
:OP
select set_config('allican.live_op', 'on', false) \gset
update public.live_sessions set max_participants = 1 where id = :'s';
:AS_SRV
select public.t_ok((public.live_join(:'code2', :'t3'))->>'result' = 'ok', 'neuer Code gilt');
select public.t_ok((public.live_join(:'code2', repeat('e', 64)))->>'result' = 'voll', 'Höchstzahl erreicht');
:OP
select set_config('allican.live_op', 'on', false) \gset
update public.live_sessions set max_participants = 50, expires_at = now() - interval '1 minute' where id = :'s';
:AS_SRV
select public.t_ok((public.live_join(:'code2', repeat('f', 64)))->>'result' = 'ungueltig', 'abgelaufen: kein Beitritt');
select public.t_ok(public.live_state(:'t3')->>'state' = 'abgelaufen', 'abgelaufen für Gäste');
:OP
select set_config('allican.live_op', 'on', false) \gset
update public.live_sessions set created_at = now() - interval '12 hours' where id = :'s';
:AS_BEAR
select public.t_err($$select public.live_session_extend('$$ || :'s' || $$', 60)$$, '12 Stunden', 'Höchstdauer');

-- ---------- Beenden ----------
:AS_HOST
select public.live_session_end(:'s');
select public.t_err($$select public.live_session_end('$$ || :'s' || $$')$$, 'beendet', 'nur einmal');
select public.t_err($$select public.live_session_new_code('$$ || :'s' || $$')$$, 'beendet', 'kein Code nach Ende');
:AS_SRV
select public.t_ok(public.live_state(:'t3')->>'state' = 'beendet', 'beendet für Gäste');
select public.t_ok((public.live_join(:'code2', repeat('f', 64)))->>'result' = 'ungueltig', 'beendet: kein Beitritt');
:OP
select public.t_ok((select count(*) = 5 from public.audit_log where entity_type = 'live' and entity_id = :'s'), 'Audit: gestartet, entfernt, neuer Code, verlängert, beendet');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (4b Live-Sitzungen)';
