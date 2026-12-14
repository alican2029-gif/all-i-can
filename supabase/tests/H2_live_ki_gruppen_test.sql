-- Verhaltenstests Phase D, D5 (Firmenschalter und Karten für KI-Gruppenvorschläge). Läuft nach F8.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_ADMIN 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_MELD  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'
\set AS_SRV   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
select repeat('8', 64) as g1 \gset

:AS_BEAR
select r->>'id' as s, r->>'code' as code from (select public.live_board_create(:ORG_A, 'KI-Gruppen', 60, array['Links','Rechts'], 3) as r) x \gset
:AS_SRV
select public.live_join(:'code', :'g1') \gset
select count(*) from (select public.live_card_add(:'g1', 1, t) from unnest(array['Material fehlt', 'Teile nicht da', 'Licht schlecht', 'Wird zurückgezogen', 'Wird ausgeblendet']) t) x \gset
select public.live_card_add(:'g1', 2, 'Nachschub zu spät') \gset
:OP
select id as c1 from public.live_cards where session_id = :'s' and text = 'Material fehlt' \gset
select id as c2 from public.live_cards where session_id = :'s' and text = 'Teile nicht da' \gset
select id as c4 from public.live_cards where session_id = :'s' and text = 'Wird zurückgezogen' \gset
select id as c5 from public.live_cards where session_id = :'s' and text = 'Wird ausgeblendet' \gset
:AS_SRV
select public.live_card_withdraw(:'g1', :'c4') \gset

-- ---------- Schalter: Standard aus, ändern ab Administrator ----------
:OP
select public.t_ok(not coalesce((select ai_live_content from public.org_settings where org_id = :ORG_A), false), 'Standard: aus');
:AS_BEAR
select public.live_board_advance(:'s', 'aufgedeckt') \gset
select public.live_card_set_hidden(:'c5', true);
select public.t_ok(public.live_group_input(:ORG_A, :'s') = '{"result":"aus"}', 'ausgeschaltet: keine Karten');
update public.org_settings set ai_live_content = true where org_id = :ORG_A;
:OP
select public.t_ok(not (select ai_live_content from public.org_settings where org_id = :ORG_A), '„Bearbeiten“ schaltet nicht ein');
:AS_FREMD
update public.org_settings set ai_live_content = true where org_id = :ORG_A;
:OP
select public.t_ok(not (select ai_live_content from public.org_settings where org_id = :ORG_A), 'fremde Firma schaltet nicht ein');
:AS_ANON
select public.t_err($$update public.org_settings set ai_live_content = true$$, 'permission denied', 'anon schaltet nicht ein');
:AS_ADMIN
update public.org_settings set ai_live_content = true where org_id = :ORG_A;
:OP
select public.t_ok((select ai_live_content from public.org_settings where org_id = :ORG_A), 'Administrator schaltet ein');
select public.t_ok((select count(*) = 1 from public.audit_log where org_id = :ORG_A and entity_type = 'settings' and text = 'Firmenschalter „KI darf Live-Inhalte auswerten“ eingeschaltet' and by_name <> ''), 'Einschalten im Audit-Trail');

-- ---------- Wer bekommt die Karten ----------
:AS_MELD
select public.t_ok(public.live_group_input(:ORG_A, :'s') = '{"result":"recht"}', '„Begrenzt“ bekommt keine Karten');
:AS_FREMD
select public.t_ok(public.live_group_input(:ORG_A, :'s') = '{"result":"recht"}', 'fremde Firma bekommt keine Karten');
:AS_ANON
select public.t_err($$select public.live_group_input('$$ || :'org_a' || $$', '$$ || :'s' || $$')$$, 'permission denied', 'anon ruft nicht auf');
:AS_BEAR
select public.t_ok(public.live_group_input(:ORG_A, gen_random_uuid()) = '{"result":"recht"}', 'unbekannte Sitzung');
select public.t_ok((public.live_group_input(:ORG_A, :'s'))->>'result' = 'ok' and jsonb_array_length(public.live_group_input(:ORG_A, :'s')->'cards') = 4, 'nur sichtbare Karten');
select public.t_ok(position('zurückgezogen' in public.live_group_input(:ORG_A, :'s')::text) = 0 and position('ausgeblendet' in public.live_group_input(:ORG_A, :'s')::text) = 0, 'nie ausgeblendet oder zurückgezogen');
select public.t_ok((select array_agg(distinct k order by k) = array['column','id','text'] from jsonb_array_elements(public.live_group_input(:ORG_A, :'s')->'cards') c, jsonb_object_keys(c) k), 'nur ID, Spalte, Text');
select public.t_ok(public.live_group_input(:ORG_A, :'s')->'cards' @> '[{"column":"Rechts","text":"Nachschub zu spät"}]', 'Spaltenname statt Nummer');
select public.live_card_group(:'s', array[:'c1', :'c2']::uuid[], 'ki') \gset
select public.t_ok(jsonb_array_length(public.live_group_input(:ORG_A, :'s')->'cards') = 2, 'Gruppierte (Leitkarte und Mitglieder) fallen weg');
select public.live_session_end(:'s');
select public.t_ok(public.live_group_input(:ORG_A, :'s') = '{"result":"beendet"}', 'nach dem Ende keine Karten');

-- verdecktes Sammeln
select r->>'id' as s2 from (select public.live_board_create(:ORG_A, 'KI verdeckt', 60, array['A','B'], 3) as r) x \gset
select public.t_ok(public.live_group_input(:ORG_A, :'s2') = '{"result":"phase"}', 'verdeckt: keine Karten');
select public.live_session_end(:'s2');

:AS_ADMIN
update public.org_settings set ai_live_content = false where org_id = :ORG_A;
:OP
select public.t_ok((select count(*) = 1 from public.audit_log where org_id = :ORG_A and entity_type = 'settings' and text like '%KI darf Live-Inhalte auswerten“ ausgeschaltet'), 'Ausschalten im Audit-Trail');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select public.t_ok(not exists (select 1 from pg_proc where proname in ('live_group_input', 'org_settings_ai_live_audit')
  and (has_function_privilege('anon', oid, 'execute') or not coalesce(proconfig::text, '') like '%search_path=public, pg_temp%')), 'fester search_path, kein anon');
select 'Alle Tests bestanden (D5 KI-Gruppen)';
