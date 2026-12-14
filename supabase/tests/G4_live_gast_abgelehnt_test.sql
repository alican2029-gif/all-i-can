-- Phase D, D1: Die sechs Gast-Funktionen laufen nur über den App-Server (service_role). Angemeldete Konten
-- jeder Stufe, Tablets, fremde Firmen und anon bekommen „permission denied“. Läuft nach G3.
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

-- alle sechs Aufrufe unter der gerade gesetzten Rolle; :who benennt sie in der Meldung
create or replace function public.t_guest_denied(who text) returns void language plpgsql as $$
declare c text;
begin
  foreach c in array array[
    'select public.live_state(repeat(''a'', 64))',
    'select public.live_leave(repeat(''a'', 64))',
    'select public.live_card_withdraw(repeat(''a'', 64), gen_random_uuid())',
    'select public.live_vote(repeat(''a'', 64), gen_random_uuid(), true)',
    'select public.live_question_vote(repeat(''a'', 64), gen_random_uuid(), true)',
    'select public.live_question_withdraw(repeat(''a'', 64), gen_random_uuid())'
  ] loop
    perform public.t_err(c, 'permission denied', who || ': ' || substring(c from 'public\.(\w+)'));
  end loop;
end $$;
grant execute on function public.t_guest_denied(text) to anon, authenticated;

:AS_HOST
select public.t_guest_denied('Host abgelehnt');
:AS_BEAR
select public.t_guest_denied('Bearbeiter abgelehnt');
:AS_MELD
select public.t_guest_denied('„Begrenzt“ abgelehnt');
:AS_TAB
select public.t_guest_denied('Tablet abgelehnt');
:AS_FREMD
select public.t_guest_denied('fremde Firma abgelehnt');
:AS_ANON
select public.t_guest_denied('anon abgelehnt');

-- Rechte am Katalog, auch für künftige Überladungen
:OP
select public.t_ok((select count(*) = 6
    and bool_and(not has_function_privilege('authenticated', oid, 'execute'))
    and bool_and(not has_function_privilege('anon', oid, 'execute'))
    and bool_and(has_function_privilege('service_role', oid, 'execute'))
  from pg_proc where pronamespace = 'public'::regnamespace
    and proname in ('live_state', 'live_leave', 'live_card_withdraw', 'live_vote', 'live_question_vote', 'live_question_withdraw')),
  'sechs Gast-Funktionen: nur service_role');

-- Gegenprobe: der Server-Weg funktioniert (sonst wäre die Ablehnung oben wertlos)
:AS_SRV
select public.t_ok(public.live_state(repeat('f', 64))->>'state' = 'unbekannt', 'service_role ruft live_state');

:OP
drop function public.t_guest_denied(text);
select 'Alle Tests bestanden (D1 Gast-Funktionen)';
