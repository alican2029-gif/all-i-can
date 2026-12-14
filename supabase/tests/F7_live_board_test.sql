-- Verhaltenstests Phase C 4c-1 (Workshop-Board). Läuft nach F6.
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
select repeat('1', 64) as g1, repeat('2', 64) as g2 \gset

-- ---------- Anlegen ----------
:AS_MELD
select public.t_err($$select public.live_board_create('$$ || :'org_a' || $$', 'Retro', 60, array['A','B'])$$, 'Bearbeiten', '„Begrenzt“ legt kein Board an');
:AS_TAB
select public.t_err($$select public.live_board_create('$$ || :'org_a' || $$', 'Retro', 60, array['A','B'])$$, 'Bearbeiten', 'Tablet legt kein Board an');
:AS_ANON
select public.t_err($$select public.live_board_create('$$ || :'org_a' || $$', 'Retro', 60, array['A','B'])$$, 'permission denied', 'anon legt kein Board an');
:AS_BEAR
select public.t_err($$select public.live_board_create('$$ || :'org_a' || $$', 'Retro', 60, array['A'])$$, '2 bis 5', 'zu wenige Spalten');
select public.t_err($$select public.live_board_create('$$ || :'org_a' || $$', 'Retro', 60, array['A','B','C','D','E','F'])$$, '2 bis 5', 'zu viele Spalten');
select public.t_err($$select public.live_board_create('$$ || :'org_a' || $$', 'Retro', 60, array['A',' '])$$, '1 bis 40', 'leerer Spaltentitel');
select public.t_err($$select public.live_board_create('$$ || :'org_a' || $$', 'Retro', 60, array['Gut','gut'])$$, 'doppelt', 'doppelter Spaltentitel');
select public.t_err($$select public.live_board_create('$$ || :'org_a' || $$', 'Retro', 60, array['A','B'], 11)$$, '1 bis 10', 'zu viele Punkte');
select r->>'id' as s, r->>'code' as code from (select public.live_board_create(:ORG_A, 'Retro Montage', 60, array['Lief gut', ' Ideen ']) as r) x \gset
select public.t_ok((select kind = 'board' from public.live_sessions where id = :'s'), 'Sitzungsart board');
select public.t_ok(public.live_board_view(:'s') @> '{"phase":"sammeln","points":3,"columns":["Lief gut","Ideen"],"counts":[0,0],"cards":[],"votes":0}', 'Start: verdeckt, 3 Punkte');

-- ---------- Kein Direktzugriff ----------
select public.t_err($$select * from public.live_cards$$, 'permission denied', 'Moderation liest Karten nie direkt');
select public.t_err($$select * from public.live_votes$$, 'permission denied', 'Moderation liest Stimmen nie direkt');
select public.t_err($$select * from public.live_boards$$, 'permission denied', 'Boards nur über die Funktion');
select public.t_err($$select public.live_board_json('$$ || :'s' || $$', null)$$, 'permission denied', 'interne Sicht gesperrt');
select public.t_err($$select public.live_card_add(repeat('1', 64), 1, 'x')$$, 'permission denied', 'Angemeldete rufen keine Gast-Funktion');
:AS_ANON
select public.t_err($$select * from public.live_cards$$, 'permission denied', 'anon liest keine Karten');
select public.t_err($$select public.live_card_add(repeat('1', 64), 1, 'x')$$, 'permission denied', 'anon schreibt keine Karte');
select public.t_err($$select public.live_card_withdraw(repeat('1', 64), gen_random_uuid())$$, 'permission denied', 'anon zieht nichts zurück');
select public.t_err($$select public.live_vote(repeat('1', 64), gen_random_uuid(), true)$$, 'permission denied', 'anon stimmt nicht');
select public.t_err($$select public.live_board_view('$$ || :'s' || $$')$$, 'permission denied', 'anon sieht kein Board');
:AS_FREMD
select public.t_err($$select public.live_board_view('$$ || :'s' || $$')$$, 'nicht gefunden', 'fremde Firma sieht kein Board');
select public.t_err($$select public.live_board_advance('$$ || :'s' || $$', 'aufgedeckt')$$, 'nicht gefunden', 'fremde Firma deckt nicht auf');
:AS_MELD
select public.t_err($$select public.live_board_view('$$ || :'s' || $$')$$, 'nicht gefunden', '„Begrenzt“ sieht kein Board');

-- ---------- Sammeln ----------
:AS_SRV
select public.live_join(:'code', :'g1') \gset
select public.live_join(:'code', :'g2') \gset
select public.t_ok((public.live_card_add(:'g1', 1, E'  Gute\n\tÜbergabe  '))->>'result' = 'ok', 'Karte angelegt');
select public.t_ok((public.live_card_add(:'g1', 2, 'Tipfehler'))->>'result' = 'ok', 'zweite Karte');
select public.t_ok((public.live_card_add(:'g2', 2, repeat('x', 300)))->>'result' = 'ok', '300 Zeichen erlaubt');
select public.t_ok((public.live_card_add(:'g2', 2, repeat('x', 301)))->>'result' = 'ungueltig', '301 Zeichen abgelehnt');
select public.t_ok((public.live_card_add(:'g2', 2, '   '))->>'result' = 'ungueltig', 'leere Karte');
select public.t_ok((public.live_card_add(:'g2', 3, 'x'))->>'result' = 'ungueltig', 'Spalte gibt es nicht');
select public.t_ok((public.live_card_add(repeat('9', 64), 1, 'x'))->>'result' = 'beendet', 'unbekanntes Token');
select public.t_ok((public.live_vote(:'g1', gen_random_uuid(), true))->>'result' = 'phase', 'noch keine Punkte');
select public.live_state(:'g1')->'board' as b1 \gset
select public.t_ok(jsonb_array_length(:'b1'::jsonb->'cards') = 2 and :'b1'::jsonb->'counts' = '[1,2]', 'verdeckt: nur eigene Karten, Anzahl aller');
select public.t_ok((select bool_and((c->>'is_mine')::boolean and not c ?| array['participant_id', 'points', 'voted', 'created_at']) from jsonb_array_elements(:'b1'::jsonb->'cards') c), 'is_mine, keine Kennung');
select public.t_ok(position('participant' in public.live_state(:'g1')::text) = 0, 'Antwort ohne participant_id');
select public.t_ok(position('Gute Übergabe' in public.live_state(:'g2')::text) = 0, 'fremde Karte bleibt verdeckt');
:OP
select id as c1 from public.live_cards where session_id = :'s' and text = 'Gute Übergabe' \gset
select id as c2 from public.live_cards where session_id = :'s' and text = 'Tipfehler' \gset
select id as c3 from public.live_cards where session_id = :'s' and text like 'xxx%' \gset
:AS_SRV
select public.t_ok((public.live_card_withdraw(:'g2', :'c2'))->>'result' = 'ungueltig', 'fremde Karte nicht zurückziehbar');
select public.t_ok((public.live_card_withdraw(:'g1', :'c2'))->>'result' = 'ok', 'eigene Karte zurückgezogen');
select public.t_ok(jsonb_array_length(public.live_state(:'g1')->'board'->'cards') = 1, 'zurückgezogen ist weg');
:AS_BEAR
select public.t_ok(public.live_board_view(:'s') @> '{"cards":[],"counts":[1,1]}', 'Moderation verdeckt: nur Anzahl');
select public.t_ok(position('Übergabe' in public.live_board_view(:'s')::text) = 0, 'kein Kartentext vor dem Aufdecken');
select public.t_err($$select public.live_card_set_hidden('$$ || :'c1' || $$', true)$$, 'nach dem Aufdecken', 'verdeckt nicht ausblenden');
select public.t_err($$select public.live_board_advance('$$ || :'s' || $$', 'punkte')$$, 'der Reihe nach', 'keine Phase überspringen');

-- ---------- Aufdecken ----------
select public.t_ok(public.live_board_advance(:'s', 'aufgedeckt') = 'aufgedeckt', 'aufgedeckt');
select public.t_ok(public.live_board_advance(:'s', 'aufgedeckt') = 'aufgedeckt', 'doppelter Klick ändert nichts');
select public.t_ok(jsonb_array_length(public.live_board_view(:'s')->'cards') = 2, 'Moderation sieht Karten ohne die zurückgezogene');
select public.t_ok((select bool_and(not c ?| array['is_mine', 'participant_id']) from jsonb_array_elements(public.live_board_view(:'s')->'cards') c), 'auch für die Moderation anonym');
select public.live_card_set_hidden(:'c3', true);
select public.t_ok(public.live_board_view(:'s')->'cards' @> ('[{"id":"' || :'c3' || '","hidden":true}]')::jsonb, 'ausgeblendet, für die Moderation markiert');
select public.live_card_set_hidden(:'c3', false);
select public.live_card_set_hidden(:'c3', true);
select public.t_err($$select public.live_card_set_hidden('$$ || :'c2' || $$', false)$$, 'zurückgezogen', 'Zurückgezogenes bleibt weg');
:AS_SRV
select public.t_ok((public.live_card_add(:'g1', 1, 'zu spät'))->>'result' = 'phase', 'nach dem Aufdecken keine Karte');
select public.t_ok((public.live_card_withdraw(:'g1', :'c1'))->>'result' = 'phase', 'nach dem Aufdecken kein Zurückziehen');
select public.t_ok(jsonb_array_length(public.live_state(:'g2')->'board'->'cards') = 1, 'Gast sieht alle sichtbaren Karten');
select public.t_ok(public.live_state(:'g2')->'board'->'cards' @> ('[{"id":"' || :'c1' || '","is_mine":false}]')::jsonb, 'fremde Karte: is_mine falsch');

-- ---------- Punkte ----------
:AS_BEAR
select public.live_board_advance(:'s', 'punkte') \gset
select public.t_err($$select public.live_card_set_hidden('$$ || :'c1' || $$', true)$$, 'vor der Punktevergabe', 'während der Punkte nicht ausblenden');
:AS_SRV
select public.t_ok((public.live_vote(:'g1', :'c3', true))->>'result' = 'ungueltig', 'keine Punkte für Ausgeblendetes');
select public.t_ok((public.live_vote(:'g1', :'c1', true))->>'result' = 'ok', 'Punkt vergeben');
select public.t_ok((public.live_vote(:'g1', :'c1', true))->>'result' = 'ok', 'zweiter Klick zählt nicht doppelt');
select public.t_ok(public.live_state(:'g1')->'board'->>'left' = '2', 'noch 2 Punkte');
select public.t_ok((public.live_vote(:'g1', :'c1', false))->>'result' = 'ok', 'zurückgenommen');
select public.t_ok(public.live_state(:'g1')->'board'->>'left' = '3', 'wieder 3 Punkte');
select public.t_ok((public.live_vote(:'g1', :'c1', true))->>'result' = 'ok', 'erneut für dieselbe Karte');
select public.t_ok((public.live_vote(:'g2', :'c1', true))->>'result' = 'ok', 'zweite Person');
select public.t_ok(position('"points":' in (public.live_state(:'g1')->'board'->'cards')::text) = 0, 'Punktestand bis zum Ergebnis verdeckt');
:OP
select public.t_ok((select count(*) = 3 and count(*) filter (where revoked_at is null) = 2 from public.live_votes where session_id = :'s'), 'Rücknahme statt Löschen');
select set_config('allican.live_op', 'on', false) \gset
select public.t_err($$insert into public.live_votes (org_id, session_id, card_id, participant_id) select org_id, session_id, card_id, participant_id from public.live_votes where revoked_at is null limit 1$$, 'live_votes_active_uq', 'Unique-Index auf aktive Stimmen');
update public.live_boards set points = 1 where session_id = :'s';
:AS_SRV
select public.t_ok((public.live_vote(:'g2', :'c1', true))->>'result' = 'ok', 'vorhandene Stimme bleibt');
:OP
select set_config('allican.live_op', 'on', false) \gset
insert into public.live_cards (org_id, session_id, participant_id, column_no, text)
  select org_id, session_id, participant_id, 1, 'Zweite' from public.live_cards where id = :'c1' returning id as c4 \gset
:AS_SRV
select public.t_ok((public.live_vote(:'g2', :'c4', true))->>'result' = 'punkte', 'Punkte aufgebraucht');

-- ---------- Ergebnis ----------
:AS_BEAR
select public.t_ok(public.live_board_view(:'s') @> '{"votes":2}' and position('"points":2' in (public.live_board_view(:'s')->'cards')::text) = 0, 'Moderation: nur Anzahl der Punkte');
select public.live_board_advance(:'s', 'ergebnis') \gset
select public.t_ok(public.live_board_view(:'s')->'cards'->0 @> ('{"id":"' || :'c1' || '","points":2}')::jsonb, 'Ergebnis nach Punkten sortiert');
:AS_SRV
select public.t_ok(public.live_state(:'g1')->'board'->'cards' @> ('[{"id":"' || :'c1' || '","points":2,"voted":true,"is_mine":true}]')::jsonb, 'Gast sieht das Ergebnis');
select public.t_ok((public.live_vote(:'g1', :'c1', false))->>'result' = 'phase', 'nach dem Ergebnis keine Änderung');

-- ---------- Unveränderlich, nie löschen ----------
:OP
select set_config('allican.live_op', '', false) \gset
select public.t_err($$delete from public.live_cards$$, 'Löschen ist nicht erlaubt', 'Karten nie löschen');
select public.t_err($$delete from public.live_votes$$, 'Löschen ist nicht erlaubt', 'Stimmen nie löschen');
select public.t_err($$update public.live_cards set text = 'x'$$, 'vorgesehenen Funktionen', 'kein direktes Ändern');
select set_config('allican.live_op', 'on', false) \gset
select public.t_err($$update public.live_cards set text = 'x'$$, 'unveränderlich', 'Text bleibt, auch mit Schalter');
select public.t_err($$update public.live_votes set revoked_at = null where revoked_at is not null$$, 'unveränderlich', 'Rücknahme nicht umkehrbar');
select set_config('allican.live_op', '', false) \gset

-- ---------- Grenzen ----------
:AS_BEAR
select r->>'id' as s2, r->>'code' as code2 from (select public.live_board_create(:ORG_A, 'Grenzen', 60, array['A','B']) as r) x \gset
:AS_SRV
select public.live_join(:'code2', repeat('3', 64)) \gset
select public.t_ok((select count(*) filter (where public.live_card_add(repeat('3', 64), 1, 'Karte ' || i)->>'result' = 'ok') = 20 from generate_series(1, 21) i), 'höchstens 20 Karten je Person');
:OP
select set_config('allican.live_op', 'on', false) \gset
insert into public.live_cards (org_id, session_id, participant_id, column_no, text)
  select p.org_id, p.session_id, p.id, 1, 'Fuell ' || i from public.live_participants p, generate_series(1, 280) i where p.token_hash = repeat('3', 64);
:AS_SRV
select public.live_join(:'code2', repeat('4', 64)) \gset
select public.t_ok((public.live_card_add(repeat('4', 64), 1, 'x'))->>'result' = 'voll', 'höchstens 300 Karten je Board');

-- ---------- Ende, Signale, Audit ----------
:AS_BEAR
select public.live_session_end(:'s2');
select public.t_ok(public.live_board_view(:'s2') @> '{"phase":"sammeln","cards":[]}', 'beendet: Verdecktes bleibt verdeckt');
:AS_SRV
select public.t_ok((public.live_card_add(repeat('4', 64), 1, 'x'))->>'result' = 'beendet', 'nach dem Ende keine Karte');
:OP
select public.t_ok(exists (select 1 from realtime.messages where topic = 'org:' || :ORG_A and payload = '{"area":"sitzungen"}'::jsonb), 'Signal nur mit Bereichsnamen');
select public.t_ok((select count(*) = 8 from public.audit_log where entity_type = 'live' and entity_id = :'s'),
  'Audit: gestartet, Board, 3 Phasen, 3 × aus-/eingeblendet');
select public.t_ok(not exists (select 1 from public.audit_log where entity_id = :'s' and (text like '%Übergabe%' or text like '%xxx%' or changes::text like '%participant%')), 'Audit ohne Kartentext und Verfasser');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select public.t_ok(not exists (select 1 from pg_proc where proname in ('live_board_json', 'live_board_create', 'live_board_view', 'live_board_advance', 'live_card_set_hidden', 'live_guest_lock', 'live_card_add', 'live_card_withdraw', 'live_vote', 'live_card_immutable', 'live_vote_immutable', 'live_state')
  and (has_function_privilege('anon', oid, 'execute') or not coalesce(proconfig::text, '') like '%search_path=public, pg_temp%')), 'fester search_path, kein anon');
select 'Alle Tests bestanden (4c-1 Workshop-Board)';
