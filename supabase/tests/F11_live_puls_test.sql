-- Verhaltenstests Phase C 4e-2 (Stimmungsbild / Puls-Check). Läuft nach F10.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_MELD  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_TAB   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000d5b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'
\set AS_SRV   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
select code as dept, name as dept_name from public.departments where org_id = :ORG_A and active order by code limit 1 \gset
select md5('4e2-1') || md5('a') as g1, md5('4e2-2') || md5('b') as g2, md5('4e2-3') || md5('c') as g3, md5('4e2-4') || md5('d') as g4,
       md5('4e2-5') || md5('e') as g5, md5('4e2-6') || md5('f') as g6 \gset
select '[{"text":"Ich fühle mich an meinem Arbeitsplatz sicher.","low":"trifft gar nicht zu","high":"trifft voll zu","templateKey":"sicherheit"},'
    || '{"text":"Die Pausen sind gut geregelt","low":"nein","high":"ja"},{"text":"GEHEIMFRAGE Werkzeug ist vollständig","low":"nie","high":"immer"}]' as q3 \gset

-- ---------- Anlegen, Rechte, Prüfungen ----------
:AS_MELD
select public.t_err($$select public.live_pulse_create('$$ || :'org_a' || $$', 'Stimmung', 60, '$$ || :'q3' || $$')$$, 'Bearbeiten', '„Begrenzt“ legt keinen Puls-Check an');
:AS_TAB
select public.t_err($$select public.live_pulse_create('$$ || :'org_a' || $$', 'Stimmung', 60, '$$ || :'q3' || $$')$$, 'Bearbeiten', 'Tablet legt keinen an');
:AS_ANON
select public.t_err($$select public.live_pulse_create('$$ || :'org_a' || $$', 'Stimmung', 60, '$$ || :'q3' || $$')$$, 'permission denied', 'anon legt keinen an');
:AS_FREMD
select public.t_err($$select public.live_pulse_create('$$ || :'org_a' || $$', 'Stimmung', 60, '$$ || :'q3' || $$')$$, 'Bearbeiten', 'fremde Firma');
:AS_BEAR
select public.t_err($$select public.live_pulse_create('$$ || :'org_a' || $$', 'Stimmung', 60, '[]')$$, '1 bis 5', 'ohne Frage');
select public.t_err($$select public.live_pulse_create('$$ || :'org_a' || $$', 'Stimmung', 60, (select jsonb_agg(jsonb_build_object('text', 'Frage ' || g, 'low', 'a', 'high', 'b')) from generate_series(1, 6) g))$$, '1 bis 5', 'sechs Fragen');
select public.t_err($$select public.live_pulse_create('$$ || :'org_a' || $$', 'Stimmung', 60, jsonb_build_array(jsonb_build_object('text', repeat('x', 121), 'low', 'a', 'high', 'b')))$$, '120 Zeichen', 'Text zu lang');
select public.t_err($$select public.live_pulse_create('$$ || :'org_a' || $$', 'Stimmung', 60, '[{"text":"Alles gut?","low":"","high":"b"}]')$$, 'Endbeschriftungen', 'Endbeschriftung fehlt');
select public.t_err($$select public.live_pulse_create('$$ || :'org_a' || $$', 'Stimmung', 60, '[{"text":"Alles gut?","low":"trifft gar nicht zu","high":"trifft voll zu","templateKey":"sicherheit"}]')$$, 'Vorlage', 'veränderte Vorlage');
select public.t_err($$select public.live_pulse_create('$$ || :'org_a' || $$', 'Stimmung', 60, '[{"text":"Alles gut?","low":"trifft gar nicht zu","high":"trifft voll zu","templateKey":"erfunden"}]')$$, 'Vorlage', 'unbekannte Vorlage');
select public.t_err($$select public.live_pulse_create('$$ || :'org_a' || $$', 'Stimmung', 60, '[{"text":"Alles gut?","low":"a","high":"b"},{"text":"alles  GUT?","low":"a","high":"b"}]')$$, 'doppelt', 'doppelte Frage');
select public.t_err($$select public.live_pulse_create('$$ || :'org_a' || $$', 'Stimmung', 60, '[{"text":"Alles gut?","low":"a","high":"b"}]', 'ZZZZ')$$, 'Abteilung', 'unbekannte Abteilung');
select r->>'id' as s, r->>'code' as code from (select public.live_pulse_create(:ORG_A, 'Stimmung Juli', 60, :'q3', :'dept') as r) x \gset
select public.t_ok((select kind = 'puls' from public.live_sessions where id = :'s'), 'Sitzungsart puls');
select public.t_ok(public.live_pulse_view(:'s') @> '{"phase":"offen","voted":0,"total":0,"results":[]}' and public.live_pulse_view(:'s')->>'department' = :'dept_name'
  and jsonb_array_length(public.live_pulse_view(:'s')->'questions') = 3, 'offen, mit Abteilung');
:AS_SRV
select public.live_join(:'code', :'g1') \gset
select public.live_join(:'code', :'g2') \gset
select public.live_join(:'code', :'g3') \gset
select public.live_join(:'code', :'g4') \gset

-- ---------- Kein Direktzugriff ----------
:AS_BEAR
select public.t_err($$select * from public.live_pulse_values$$, 'permission denied', 'Zähler nie direkt lesbar');
select public.t_err($$select * from public.live_pulse_done$$, 'permission denied', 'Teilnahme nie direkt lesbar');
select public.t_err($$select * from public.live_pulse_results$$, 'permission denied', 'Ergebnisse nur über Funktionen');
select public.t_err($$select * from public.live_pulse_questions$$, 'permission denied', 'Fragen nur über Funktionen');
select public.t_err($$select * from public.live_pulses$$, 'permission denied', 'Runden nur über Funktionen');
select public.t_err($$select public.live_pulse_json('$$ || :'s' || $$', null)$$, 'permission denied', 'interne Sicht gesperrt');
select public.t_err($$select public.live_pulse_submit(repeat('a', 64), '[1]')$$, 'permission denied', 'Angemeldete stimmen nicht über die Gast-Funktion');
:AS_ANON
select public.t_err($$select * from public.live_pulse_values$$, 'permission denied', 'anon liest keine Zähler');
select public.t_err($$select public.live_pulse_submit(repeat('a', 64), '[1]')$$, 'permission denied', 'anon stimmt nicht');
select public.t_err($$select public.live_pulse_view('$$ || :'s' || $$')$$, 'permission denied', 'anon sieht nichts');
select public.t_err($$select public.live_pulse_history('$$ || :'org_a' || $$')$$, 'permission denied', 'anon ohne Verlauf');
:AS_FREMD
select public.t_err($$select public.live_pulse_view('$$ || :'s' || $$')$$, 'nicht gefunden', 'fremde Firma sieht nichts');
select public.t_err($$select public.live_pulse_history('$$ || :'org_a' || $$')$$, 'Keine Berechtigung', 'fremde Firma ohne Verlauf');
:AS_MELD
select public.t_err($$select public.live_pulse_view('$$ || :'s' || $$')$$, 'nicht gefunden', 'niedrigere Stufe');
select public.t_err($$select public.live_pulse_history('$$ || :'org_a' || $$')$$, 'Keine Berechtigung', 'niedrigere Stufe ohne Verlauf');
:AS_TAB
select public.t_err($$select public.live_pulse_view('$$ || :'s' || $$')$$, 'nicht gefunden', 'Tablet gesperrt');

-- ---------- Abstimmen ----------
:AS_SRV
select public.t_ok(public.live_state(:'g1')->>'kind' = 'puls' and public.live_state(:'g1')->'pulse'->>'voted' = 'false'
  and jsonb_array_length(public.live_state(:'g1')->'pulse'->'questions') = 3
  and not (public.live_state(:'g1')->'pulse') ?| array['results', 'total', 'phase'], 'Gast: nur Fragen und eigener Stand');
select public.t_ok((public.live_pulse_submit(:'g1', '[5,4]'))->>'result' = 'ungueltig', 'zu wenige Werte');
select public.t_ok((public.live_pulse_submit(:'g1', '[5,4,6]'))->>'result' = 'ungueltig', 'über 5');
select public.t_ok((public.live_pulse_submit(:'g1', '[0,4,3]'))->>'result' = 'ungueltig', 'unter 1');
select public.t_ok((public.live_pulse_submit(:'g1', '[2.5,4,3]'))->>'result' = 'ungueltig', 'keine Kommazahl');
select public.t_ok((public.live_pulse_submit(:'g1', '["5",4,3]'))->>'result' = 'ungueltig', 'kein Text');
select public.t_ok((public.live_pulse_submit(:'g1', '{"a":1}'))->>'result' = 'ungueltig', 'keine Liste');
select public.t_ok((public.live_pulse_submit(:'g1', '[5,4,3]'))->>'result' = 'ok', 'Abgabe 1');
select public.t_ok((public.live_pulse_submit(:'g1', '[1,1,1]'))->>'result' = 'schon', 'Antworten sind endgültig');
select public.t_ok((public.live_pulse_submit(:'g2', '[4,4,null]'))->>'result' = 'ok', 'Abgabe 2, eine übersprungen');
select public.t_ok((public.live_pulse_submit(:'g3', '[3,null,null]'))->>'result' = 'ok', 'Abgabe 3');
select public.t_ok((public.live_pulse_submit(repeat('9', 64), '[1,1,1]'))->>'result' = 'beendet', 'unbekanntes Token');
select public.t_ok(public.live_state(:'g1')->'pulse'->>'voted' = 'true', 'Gast: abgestimmt');
:AS_BEAR
select public.live_pulse_view(:'s') as m \gset
select public.t_ok(:'m'::jsonb @> '{"phase":"offen","voted":3,"total":4,"results":[]}' and position('count' in :'m') = 0 and position('mean' in :'m') = 0, 'offen: nur „x von y“');
select public.t_ok(public.live_pulse_history(:ORG_A) = '[]'::jsonb, 'Verlauf erst nach dem Beenden');
:AS_SRV
select public.t_ok((public.live_pulse_submit(:'g4', '[5,2,4]'))->>'result' = 'ok', 'Abgabe 4');

-- ---------- Anonymität im Aufbau, Zähler nur +1 ----------
:OP
select public.t_ok((select array_agg(column_name::text order by column_name) = array['org_id', 'participant_id', 'session_id'] from information_schema.columns
  where table_schema = 'public' and table_name = 'live_pulse_done'), 'Teilnahme: kein Wert, kein Zeitpunkt, keine Nummer');
select public.t_ok(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'live_pulse_values'
  and (column_name ~ 'participant|created|updated|_at$' or data_type like 'timestamp%')), 'Zähler: keine Person, keine Zeit');
select public.t_ok((select count(*) = 3 from public.live_pulse_values where session_id = :'s'), 'eine Zeile je Frage, nicht je Antwort');
select set_config('allican.live_op', 'on', false) \gset
select public.t_err($$update public.live_pulse_values set count_1 = count_1 + 2 where session_id = '$$ || :'s' || $$'$$, 'nur um eine Antwort', 'nicht um 2');
select public.t_err($$update public.live_pulse_values set count_5 = count_5 - 1, count_1 = count_1 + 2 where session_id = '$$ || :'s' || $$' and count_5 > 0$$, 'nur um eine Antwort', 'nicht verschieben');
select public.t_err($$update public.live_pulse_values set count_1 = 0, count_2 = 0, count_3 = 0, count_4 = 0, count_5 = 0, sealed = true where session_id = '$$ || :'s' || $$'$$, 'nur um eine Antwort', 'ab 3 nicht leeren');
select public.t_err($$update public.live_pulse_done set org_id = org_id$$, 'unveränderlich', 'Teilnahme fest');
select public.t_err($$update public.live_pulse_questions set text = 'anders gefragt'$$, 'unveränderlich', 'Fragen fest');
select set_config('allican.live_op', '', false) \gset
select public.t_err($$update public.live_pulse_values set count_1 = count_1 + 1$$, 'nur über die vorgesehenen', 'kein direktes Schreiben');

-- ---------- Beenden und Auswertung ----------
:AS_BEAR
select public.live_session_end(:'s');
select public.live_pulse_view(:'s') as m \gset
select public.t_ok(:'m'::jsonb @> '{"phase":"ausgewertet","voted":4,"total":4}', 'ausgewertet');
select public.t_ok(:'m'::jsonb->'results'->0 @> '{"no":1,"n":4,"shown":true,"counts":[0,0,1,1,2],"mean":4.25,"templateKey":"sicherheit","intact":true}', 'Frage 1: Verteilung und Mittelwert');
select public.t_ok(:'m'::jsonb->'results'->1 @> '{"no":2,"n":3,"shown":true,"counts":[0,1,0,2,0],"mean":3.33}', 'Frage 2: genau 3 zählt, „Keine Angabe“ nicht in n');
select public.t_ok(:'m'::jsonb->'results'->2 @> '{"no":3,"shown":false,"n":null,"counts":null,"mean":null,"intact":true}', 'Frage 3: unter 3 keine Zahlenwerte');
select public.t_ok(public.live_pulse_history(:ORG_A)->0 @> jsonb_build_object('sessionId', :'s', 'comparable', true, 'participants', 4, 'deptCode', :'dept', 'title', 'Stimmung Juli'), 'Verlauf');
:AS_SRV
select public.t_ok((public.live_pulse_submit(:'g1', '[1,1,1]'))->>'result' = 'beendet', 'nach dem Ende keine Abgabe');
select public.t_ok(public.live_state(:'g1')->>'state' = 'beendet' and not public.live_state(:'g1') ? 'pulse', 'Gast: beendet, ohne Inhalte');
:OP
select public.t_ok((select bool_and(sealed) from public.live_pulse_values where session_id = :'s'), 'versiegelt');
select public.t_ok((select count_1 + count_2 + count_3 + count_4 + count_5 = 0 from public.live_pulse_values v join public.live_pulse_questions q on q.id = v.question_id where v.session_id = :'s' and q.no = 3), 'unter 3: Zähler geleert');
select public.t_ok((select bool_and(sha256 = public.live_pulse_hash(r) and length(sha256) = 64) and count(*) = 3 from public.live_pulse_results r where session_id = :'s'), 'SHA-256 je Frage');
select set_config('timezone', 'Asia/Tokyo', false) \gset
select public.t_ok((select bool_and(sha256 = public.live_pulse_hash(r)) from public.live_pulse_results r where session_id = :'s'), 'Prüfsumme unabhängig von der Zeitzone');
reset timezone;
select set_config('allican.live_op', 'on', false) \gset
select public.t_err($$update public.live_pulse_results set mean = 5 where session_id = '$$ || :'s' || $$'$$, 'unveränderlich', 'Ergebnis fest');
select public.t_err($$update public.live_pulse_values set count_1 = count_1 + 1 where session_id = '$$ || :'s' || $$'$$, 'unveränderlich', 'versiegelte Zähler fest');
select public.t_err($$update public.live_pulses set participants = 99 where session_id = '$$ || :'s' || $$'$$, 'unveränderlich', 'Runde fest');
select set_config('allican.live_op', '', false) \gset
select public.t_err($$delete from public.live_pulse_results$$, 'Löschen ist nicht erlaubt', 'Ergebnisse nie löschen');
select public.t_err($$delete from public.live_pulse_values$$, 'Löschen ist nicht erlaubt', 'Zähler nie löschen');
select public.t_err($$delete from public.live_pulse_done$$, 'Löschen ist nicht erlaubt', 'Teilnahme nie löschen');

-- ---------- Runde mit 2 Teilnehmenden und Runde ohne Abgabe ----------
:AS_BEAR
select r->>'id' as s2, r->>'code' as code2 from (select public.live_pulse_create(:ORG_A, 'Kleine Runde', 60, :'q3') as r) x \gset
:AS_SRV
select public.live_join(:'code2', :'g5') \gset
select public.live_join(:'code2', :'g6') \gset
select public.live_pulse_submit(:'g5', '[1,1,1]') \gset
select public.live_pulse_submit(:'g6', '[2,2,2]') \gset
select public.live_leave(:'g6');
:AS_BEAR
select public.t_ok(public.live_pulse_view(:'s2') @> '{"voted":2,"total":2}', 'wer abgestimmt hat und geht, zählt weiter');
select public.live_session_end(:'s2');
select public.t_ok((select bool_and(x->>'shown' = 'false' and x->'mean' = 'null'::jsonb and x->'counts' = 'null'::jsonb) from jsonb_array_elements(public.live_pulse_view(:'s2')->'results') x), 'keine Zahlen');
select public.t_ok(exists (select 1 from jsonb_array_elements(public.live_pulse_history(:ORG_A)) x where x->>'sessionId' = :'s2' and x->>'comparable' = 'false' and x->>'department' = ''), 'für Trends markiert');
select r->>'id' as s3 from (select public.live_pulse_create(:ORG_A, 'Ohne Abgabe', 60, '[{"text":"Alles gut?","low":"a","high":"b"}]') as r) x \gset
select public.live_session_end(:'s3');
select public.t_ok(public.live_pulse_view(:'s3') @> '{"phase":"ausgewertet","voted":0,"total":0,"results":[{"shown":false}]}', 'ohne Abgabe auswertbar');

-- ---------- Audit und Härtung ----------
:OP
select public.t_ok((select sum((count_1 + count_2 + count_3 + count_4 + count_5)) = 0 from public.live_pulse_values where session_id = :'s2'), 'kleine Runde: nichts Zuordenbares');
select public.t_ok(exists (select 1 from public.audit_log where entity_id = :'s' and text = 'Puls-Check angelegt: 3 Fragen, Abteilung ' || :'dept_name'), 'Audit: angelegt');
select public.t_ok(exists (select 1 from public.audit_log where entity_id = :'s' and text = 'Puls-Check ausgewertet: 4 von 4 haben abgestimmt, 2 von 3 Fragen mit Ergebnis'), 'Audit: ausgewertet');
select public.t_ok(exists (select 1 from public.audit_log where entity_id = :'s2' and text like '%(zu wenig Beteiligung für Trendvergleiche)'), 'Audit: kleine Runde');
select public.t_ok(not exists (select 1 from public.audit_log a where entity_id in (:'s', :'s2') and to_jsonb(a)::text ~ 'GEHEIMFRAGE|count_|"counts"|"mean"|participant_id'), 'Audit ohne Einzelwerte');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select public.t_ok(not exists (select 1 from pg_proc where (proname ~ '^live_pulse' or proname = 'live_state')
  and (has_function_privilege('anon', oid, 'execute') or not coalesce(proconfig::text, '') like '%search_path=public, pg_temp%')), 'fester search_path, kein anon');
select public.t_ok((select count(*) = 5 and bool_and(relrowsecurity) from pg_class where relname like 'live\_pulse%' and relkind = 'r')
  and not exists (select 1 from pg_policies where tablename like 'live\_pulse%'), 'RLS an, keine Policy');
select 'Alle Tests bestanden (4e-2 Puls-Check)';
