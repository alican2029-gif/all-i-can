-- Verhaltenstests Phase D, D5b (KI-Einstellung je Firma). Läuft nach C5h (Tablet) und H2.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_ADMIN 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_TAB   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000d5b1","role":"authenticated","session_id":"sess-h3"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
update public.org_settings set ai_provider = 'sim', ai_model = 'qwen2.5:7b' where org_id = :ORG_A;

select public.t_ok((select ai_provider = 'sim' and ai_model = 'qwen2.5:7b' from public.org_settings where org_id = :ORG_A), 'Standard: Simulation');
select public.t_ok(exists (select 1 from public.memberships where org_id = :ORG_A and user_id = '00000000-0000-0000-0000-00000000d5b1' and kind = 'device'), 'Tablet-Konto vorhanden');

-- ---------- Wer ändert ----------
:AS_BEAR
update public.org_settings set ai_provider = 'n8n' where org_id = :ORG_A;
:AS_TAB
update public.org_settings set ai_provider = 'n8n' where org_id = :ORG_A;
:AS_FREMD
update public.org_settings set ai_provider = 'n8n' where org_id = :ORG_A;
:AS_ANON
select public.t_err($$update public.org_settings set ai_provider = 'n8n'$$, 'permission denied', 'anon ändert nicht');
:OP
select public.t_ok((select ai_provider = 'sim' from public.org_settings where org_id = :ORG_A), '„Bearbeiten“, Tablet und fremde Firma ändern nicht');
:AS_ADMIN
update public.org_settings set ai_provider = 'ollama', ai_model = 'llama3.2-vision:11b' where org_id = :ORG_A;
:OP
select public.t_ok((select ai_provider = 'ollama' and ai_model = 'llama3.2-vision:11b' from public.org_settings where org_id = :ORG_A), 'Administrator ändert');
:AS_BEAR
select public.t_ok((select ai_provider = 'ollama' from public.org_settings where org_id = :ORG_A), 'Mitglieder lesen die Einstellung');

-- ---------- Ungültige Werte ----------
:AS_ADMIN
select public.t_err($$update public.org_settings set ai_provider = 'cloud' where org_id = '$$ || :'org_a' || $$'$$, 'org_settings_ai_check', 'unbekannter Anbieter');
select public.t_err($$update public.org_settings set ai_model = 'http://fremd/modell' where org_id = '$$ || :'org_a' || $$'$$, 'org_settings_ai_check', 'keine Adresse als Modell');
select public.t_err($$update public.org_settings set ai_model = 'a b' where org_id = '$$ || :'org_a' || $$'$$, 'org_settings_ai_check', 'keine Leerzeichen');
select public.t_err($$update public.org_settings set ai_model = '' where org_id = '$$ || :'org_a' || $$'$$, 'org_settings_ai_check', 'nicht leer');
select public.t_err($$update public.org_settings set ai_model = repeat('a', 81) where org_id = '$$ || :'org_a' || $$'$$, 'org_settings_ai_check', 'höchstens 80 Zeichen');

-- ---------- Protokoll ----------
:OP
select public.t_ok((select count(*) >= 1 from public.master_data_log where org_id = :ORG_A and entity = 'settings' and old_data->>'ai_provider' = 'sim' and new_data->>'ai_provider' = 'ollama' and new_data->>'ai_model' = 'llama3.2-vision:11b' and by_name <> ''), 'Änderung mit Name im Protokoll (alt/neu)');
:AS_ADMIN
select public.t_ok((select ok from public.master_data_verify(:ORG_A)), 'Kette intakt');
update public.org_settings set ai_provider = 'sim', ai_model = 'qwen2.5:7b' where org_id = :ORG_A;

:OP
select 'Alle Tests bestanden (D5b KI-Einstellung)' as ergebnis;
