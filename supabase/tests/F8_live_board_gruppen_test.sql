-- Verhaltenstests Phase C 4c-2 (Gruppen, Matrix, Übernahme, Beitrittssperre). Läuft nach F7.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_MELD  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'
\set AS_SRV   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
select repeat('5', 64) as g1, repeat('6', 64) as g2 \gset

:AS_BEAR
select r->>'id' as s, r->>'code' as code, r->>'nr' as nr from (select public.live_board_create(:ORG_A, 'Gruppen', 60, array['A','B'], 3) as r) x \gset
:AS_SRV
select public.live_join(:'code', :'g1') \gset
select public.live_join(:'code', :'g2') \gset
select count(*) from (select public.live_card_add(:'g1', 1, t) from unnest(array['Material fehlt', 'Teile nicht da', 'Licht schlecht']) t) x \gset
select public.live_card_add(:'g2', 2, 'Nachschub zu spät') \gset

-- ---------- Beitritt sperren ----------
:AS_MELD
select public.t_err($$select public.live_session_set_join_lock('$$ || :'s' || $$', true)$$, 'nicht gefunden', '„Begrenzt“ sperrt nicht');
:AS_ANON
select public.t_err($$select public.live_session_set_join_lock('$$ || :'s' || $$', true)$$, 'permission denied', 'anon sperrt nicht');
:AS_BEAR
select public.live_session_set_join_lock(:'s', true);
select public.t_ok((select join_locked from public.live_sessions where id = :'s'), 'Sperre lesbar');
:AS_SRV
select public.t_ok((public.live_join(:'code', repeat('7', 64)))->>'result' = 'gesperrt', 'gesperrt: kein Beitritt');
select public.t_ok(public.live_state(:'g1')->>'state' = 'offen', 'Dabeigewesene bleiben');
:AS_BEAR
select public.live_session_set_join_lock(:'s', false);
:AS_SRV
select public.t_ok((public.live_join(:'code', repeat('7', 64)))->>'result' = 'ok', 'wieder frei');

:OP
select id as c1 from public.live_cards where session_id = :'s' and text = 'Material fehlt' \gset
select id as c2 from public.live_cards where session_id = :'s' and text = 'Teile nicht da' \gset
select id as c3 from public.live_cards where session_id = :'s' and text = 'Licht schlecht' \gset
select id as c4 from public.live_cards where session_id = :'s' and text = 'Nachschub zu spät' \gset

-- ---------- Gruppen ----------
:AS_BEAR
select public.t_err($$select public.live_card_group('$$ || :'s' || $$', array['$$ || :'c1' || $$','$$ || :'c2' || $$']::uuid[])$$, 'nach dem Aufdecken', 'verdeckt nicht gruppieren');
select public.live_board_advance(:'s', 'aufgedeckt') \gset
select public.t_err($$select public.live_card_group('$$ || :'s' || $$', array['$$ || :'c1' || $$']::uuid[])$$, 'mindestens zwei', 'eine Karte ist keine Gruppe');
select public.t_err($$select public.live_card_group('$$ || :'s' || $$', array['$$ || :'c1' || $$','$$ || :'c2' || $$']::uuid[], 'fremd')$$, 'Herkunft', 'unbekannte Herkunft');
select public.t_err($$select public.live_card_group('$$ || :'s' || $$', array['$$ || :'c1' || $$', gen_random_uuid()]::uuid[])$$, 'nicht gefunden', 'fremde Karte');
:AS_FREMD
select public.t_err($$select public.live_card_group('$$ || :'s' || $$', array['$$ || :'c1' || $$','$$ || :'c2' || $$']::uuid[])$$, 'nicht gefunden', 'fremde Firma');
:AS_ANON
select public.t_err($$select public.live_card_group('$$ || :'s' || $$', array['$$ || :'c1' || $$','$$ || :'c2' || $$']::uuid[])$$, 'permission denied', 'anon gruppiert nicht');
:AS_BEAR
select public.t_ok(public.live_card_group(:'s', array[:'c1', :'c2']::uuid[], 'regel') = :'c1', 'erste Karte führt');
select public.t_ok(jsonb_array_length(public.live_board_view(:'s')->'cards') = 3 and public.live_board_view(:'s')->'counts' = '[3,1]', 'eine Gruppe, Anzahl bleibt');
select public.t_ok(public.live_board_view(:'s')->'cards' @> ('[{"id":"' || :'c1' || '","source":"regel","members":[{"text":"Teile nicht da"}]}]')::jsonb, 'Mitglieder und Herkunft');
select public.t_err($$select public.live_card_set_hidden('$$ || :'c1' || $$', true)$$, 'Gruppe lösen', 'Gruppierte nicht ausblenden');
select public.live_card_group(:'s', array[:'c4', :'c2']::uuid[]) \gset
select public.t_ok(public.live_board_view(:'s')->'cards' @> ('[{"id":"' || :'c4' || '","source":"manuell"}]')::jsonb
  and jsonb_array_length(public.live_board_view(:'s')->'cards') = 2, 'ganze Gruppe zieht mit um');
select public.live_card_ungroup(:'c2');
select public.t_ok(jsonb_array_length(public.live_board_view(:'s')->'cards') = 3, 'einzelne Karte gelöst');
select public.live_card_ungroup(:'c4');
select public.t_ok(jsonb_array_length(public.live_board_view(:'s')->'cards') = 4, 'Gruppe aufgelöst');
select public.live_card_ungroup(:'c4');   -- ohne Gruppe: nichts
select public.live_card_group(:'s', array[:'c1', :'c2']::uuid[]) \gset

-- ---------- Punkte: eine Gruppe, ein Punkt ----------
select public.live_board_advance(:'s', 'punkte') \gset
:AS_SRV
select public.t_ok((public.live_vote(:'g1', :'c2', true))->>'result' = 'ok', 'Punkt über ein Mitglied');
select public.t_ok((public.live_vote(:'g1', :'c1', true))->>'result' = 'ok' and public.live_state(:'g1')->'board'->>'left' = '2', 'zählt nur einmal');
select public.live_vote(:'g1', :'c3', true) \gset
select public.live_vote(:'g1', :'c4', true) \gset
select public.live_vote(:'g2', :'c3', true) \gset
select public.t_ok(public.live_state(:'g1')->'board'->'cards' @> ('[{"id":"' || :'c1' || '","is_mine":true,"voted":true}]')::jsonb, 'Gruppe als eine Karte beim Gast');
select public.t_ok(position('"points":' in (public.live_state(:'g1')->'board'->'cards')::text) = 0, 'Punktestände verdeckt');
:AS_BEAR
select public.t_ok(public.live_board_view(:'s') @> '{"votes":4}' and position('"points":' in (public.live_board_view(:'s')->'cards')::text) = 0, 'Moderation sieht nur die Summe');
-- Zusammenlegen während der Punktevergabe: doppelte Stimme derselben Person wird zurückgenommen
select public.live_card_group(:'s', array[:'c3', :'c4']::uuid[]) \gset
select public.t_ok(public.live_board_view(:'s') @> '{"votes":3}', 'je Person und Gruppe ein Punkt');
:AS_SRV
select public.t_ok(public.live_state(:'g1')->'board'->>'left' = '1', 'freier Punkt zurück');
:AS_BEAR
select public.live_card_ungroup(:'c3');
:AS_SRV
select public.t_ok(public.live_state(:'g1')->'board'->>'left' = '1', 'Trennen überzieht das Budget nicht');
select public.t_ok((public.live_vote(:'g1', :'c2', false))->>'result' = 'ok', 'Rücknahme');
select public.t_ok(public.live_state(:'g1')->'board'->>'left' = '2', 'Rücknahme gilt für die Gruppe');
select public.live_vote(:'g1', :'c2', true) \gset

-- ---------- Matrix ----------
:AS_BEAR
select public.t_err($$select public.live_card_set_quadrant('$$ || :'c1' || $$', 'schnell')$$, 'nach der Punktevergabe', 'Matrix erst im Ergebnis');
select public.t_err($$select public.live_card_takeover('$$ || :'c1' || $$', 'massnahme', 'Test')$$, 'im Ergebnis', 'Übernahme erst im Ergebnis');
select public.live_board_advance(:'s', 'ergebnis') \gset
select public.t_ok(public.live_board_view(:'s')->'cards' @> ('[{"id":"' || :'c3' || '","points":2}]')::jsonb
  and public.live_board_view(:'s')->'cards' @> ('[{"id":"' || :'c1' || '","points":1}]')::jsonb, 'Ergebnis je Gruppe');
select public.live_card_set_quadrant(:'c1', 'schnell');
select public.t_err($$select public.live_card_set_quadrant('$$ || :'c2' || $$', 'gross')$$, 'Karten oder Gruppen', 'Mitglied nicht einzeln');
select public.t_err($$select public.live_card_set_quadrant('$$ || :'c1' || $$', 'oben')$$, 'quadrant', 'unbekanntes Feld');
:AS_SRV
select public.t_ok(public.live_state(:'g2')->'board'->'cards' @> ('[{"id":"' || :'c1' || '","quadrant":"schnell"}]')::jsonb, 'Gast sieht die Einordnung');
select public.t_ok(position('"links"' in public.live_state(:'g2')::text) = 0, 'Gast sieht keine Verknüpfungen');

-- ---------- Übernahme ----------
:AS_MELD
select public.t_err($$select public.live_card_takeover('$$ || :'c1' || $$', 'massnahme', 'Test')$$, 'keine Berechtigung', '„Begrenzt“ übernimmt nicht');
:AS_FREMD
select public.t_err($$select public.live_card_takeover('$$ || :'c1' || $$', 'massnahme', 'Test')$$, 'keine Berechtigung', 'fremde Firma übernimmt nicht');
:AS_ANON
select public.t_err($$select public.live_card_takeover('$$ || :'c1' || $$', 'massnahme', 'Test')$$, 'permission denied', 'anon übernimmt nicht');
:AS_BEAR
select public.t_err($$select public.live_card_takeover('$$ || :'c1' || $$', 'team', 'Test')$$, 'Unbekanntes Ziel', 'nicht ins Team-Board');
select public.t_err($$select public.live_card_takeover('$$ || :'c1' || $$', '8d', 'Test', '', null, gen_random_uuid())$$, 'offenen 8D', '8D muss offen sein');
select (public.live_card_takeover(:'c1', 'massnahme', 'Nachschub absichern', 'M. Muster', current_date + 14))->>'ref' as m \gset
select public.t_ok((select ref_type = 'workshop' and phase = 'Workshop' and ref_id = :'s' and owner = 'M. Muster' from public.measures where id = :'m'), 'Maßnahme mit Bezug zum Workshop');
select public.t_ok(public.live_board_view(:'s')->'cards' @> ('[{"id":"' || :'c1' || '","links":[{"target":"massnahme","label":"Nachschub absichern"}]}]')::jsonb, 'Verknüpfung sichtbar');
select public.t_err($$select public.live_card_takeover('$$ || :'c1' || $$', 'massnahme', 'Noch einmal')$$, 'Schon übernommen', 'nie doppelt');
select public.t_err($$select public.live_card_takeover('$$ || :'c2' || $$', 'massnahme', 'Mitglied')$$, 'Karten oder Gruppen', 'Mitglied nicht einzeln');
select public.live_session_end(:'s');
select public.t_err($$select public.live_card_set_quadrant('$$ || :'c3' || $$', 'gross')$$, 'beendet', 'nach dem Ende keine Matrix');
select public.t_ok((public.live_card_takeover(:'c3', 'massnahme', 'Licht prüfen'))->>'target' = 'massnahme', 'Übernahme auch nach dem Ende');
:OP
select set_config('allican.live_op', '', false) \gset
select public.t_err($$delete from public.live_takeovers$$, 'Löschen ist nicht erlaubt', 'Verknüpfung nie löschen');
:AS_BEAR
select public.t_err($$select * from public.live_takeovers$$, 'permission denied', 'kein Direktzugriff');
:OP
select public.t_ok(not exists (select 1 from public.audit_log where entity_id = :'s' and (text like '%Material%' or text like '%Licht%')), 'Audit ohne Kartentext');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select public.t_ok(not exists (select 1 from pg_proc where proname in ('live_board_votes', 'live_board_json', 'live_board_advance', 'live_card_set_hidden', 'live_card_group', 'live_card_ungroup', 'live_card_set_quadrant', 'live_card_takeover', 'live_session_set_join_lock', 'live_join', 'live_vote', 'measures_workshop_ref')
  and (has_function_privilege('anon', oid, 'execute') or not coalesce(proconfig::text, '') like '%search_path=public, pg_temp%')), 'fester search_path, kein anon');
select 'Alle Tests bestanden (4c-2 Gruppen)';
