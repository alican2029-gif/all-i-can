-- Verhaltenstests: Puls-Verlauf in der Managementbewertung. Läuft nach F11 (nutzt dessen Runden „Stimmung Juli“ und „Kleine Runde“).
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_MELD  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'
\set AS_TAB   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000d5b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''

-- ---------- Rechte wie die Managementbewertung ----------
:AS_ANON
select public.t_err($$select public.review_pulse_history('$$ || :'org_a' || $$')$$, 'permission denied', 'anon ohne Puls-Verlauf');
:AS_FREMD
select public.t_err($$select public.review_pulse_history('$$ || :'org_a' || $$')$$, 'Keine Berechtigung', 'fremde Firma ohne Puls-Verlauf');
:AS_MELD
select public.t_err($$select public.review_pulse_history('$$ || :'org_a' || $$')$$, 'Keine Berechtigung', '„Begrenzt“ sieht die Managementbewertung nicht');
:AS_TAB
select public.t_err($$select public.review_pulse_history('$$ || :'org_a' || $$')$$, 'Keine Berechtigung', 'Tablet nie');
:AS_LES
select public.t_ok(jsonb_array_length(public.review_pulse_history(:ORG_A)) >= 2, '„Lesen“ darf den Verlauf ansehen (wie die Managementbewertung)');
select public.t_err($$select public.live_pulse_history('$$ || :'org_a' || $$')$$, 'Keine Berechtigung', '…aber nicht die Live-Moderation');
:AS_BEAR
select public.review_pulse_history(:ORG_A) as h \gset
select public.t_ok(jsonb_array_length(:'h'::jsonb) >= 2, 'Bearbeiten sieht den Verlauf');

-- Persönliche Bereichs-Einschränkung gilt
:OP
update public.memberships set areas = array['capa'] where user_id = '00000000-0000-0000-0000-0000000000a4';
:AS_BEAR
select public.t_err($$select public.review_pulse_history('$$ || :'org_a' || $$')$$, 'Keine Berechtigung', 'ohne den Bereich Managementbewertung kein Verlauf');
:OP
update public.memberships set areas = array['managementbewertung'] where user_id = '00000000-0000-0000-0000-0000000000a4';
:AS_BEAR
select public.t_ok(jsonb_array_length(public.review_pulse_history(:ORG_A)) >= 2, 'mit dem Bereich Managementbewertung, aber ohne „Live“, sieht man den Verlauf');
select public.t_err($$select public.live_pulse_history('$$ || :'org_a' || $$')$$, 'Keine Berechtigung', 'Live-Moderation bleibt gesperrt');
:OP
update public.memberships set areas = null where user_id = '00000000-0000-0000-0000-0000000000a4';

-- ---------- Inhalt: nur Aggregate ----------
:AS_BEAR
select public.review_pulse_history(:ORG_A) as h \gset
select public.t_ok(exists (select 1 from jsonb_array_elements(:'h'::jsonb) x where x->>'title' = 'Stimmung Juli' and (x->>'comparable')::boolean and (x->>'participants')::int = 4 and x->>'deptCode' <> ''), 'Runde mit Abteilung und n');
select public.t_ok(exists (select 1 from jsonb_array_elements(:'h'::jsonb) x where x->>'title' = 'Kleine Runde' and not (x->>'comparable')::boolean
  and not exists (select 1 from jsonb_array_elements(x->'results') r where (r->>'shown')::boolean or r->'mean' <> 'null'::jsonb or r->'counts' <> 'null'::jsonb)), 'kleine Runde: markiert, ohne Zahlenwerte');
select public.t_ok(not exists (select 1 from jsonb_array_elements(:'h'::jsonb) x, jsonb_object_keys(x) k where k in ('closedBy', 'token', 'participantId', 'nickname')), 'keine Personen im Verlauf');
select public.t_ok(not exists (select 1 from jsonb_array_elements(:'h'::jsonb) x, jsonb_array_elements(x->'results') r where (r->>'shown')::boolean is not distinct from false and r->'mean' <> 'null'::jsonb), 'Mittelwert nur bei n >= 3');
select public.t_ok(not exists (select 1 from jsonb_array_elements(:'h'::jsonb) x, jsonb_array_elements(x->'results') r where (r->>'shown')::boolean and (r->>'n')::int < 3), 'jede gezeigte Frage hat n >= 3');
select public.t_ok(not exists (select 1 from jsonb_array_elements(:'h'::jsonb) x, jsonb_array_elements(x->'results') r where (r->>'intact')::boolean is not true), 'Prüfsummen stimmen');

-- ---------- Härtung ----------
:OP
select public.t_ok(not has_function_privilege('anon', 'public.review_pulse_history(uuid)', 'execute'), 'anon ohne Ausführungsrecht');
select public.t_ok((select proconfig::text like '%search_path=public, pg_temp%' from pg_proc where proname = 'review_pulse_history'), 'fester search_path');
select public.t_ok((select count(*) = 0 from public.live_pulse_results r where r.n < 3 and r.shown), 'Grundlage: unter 3 nie „gezeigt“');
select 'Alle Tests bestanden (Puls-Verlauf Managementbewertung)';
