-- Verhaltenstests Härtung (Supabase Advisor 13.12.2026). Läuft nach C5k.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;
reset role; select set_config('request.jwt.claims', '', false);

with f as (
  select p.oid, p.proname, p.prosecdef, p.prorettype = 'trigger'::regtype as trg
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname !~ '^t_' and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e'))
select public.t_ok((select count(*) from f join pg_proc p on p.oid = f.oid
                    where coalesce(array_to_string(p.proconfig, ','), '') not like '%search_path=%') = 0, 'jede Funktion mit festem Suchpfad');
select public.t_ok((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public' and p.proname !~ '^t_' and has_function_privilege('anon', p.oid, 'EXECUTE')
                      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')) = 0, 'anon führt keine Funktion aus');
select public.t_ok((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public' and p.prorettype = 'trigger'::regtype and has_function_privilege('authenticated', p.oid, 'EXECUTE')) = 0, 'Trigger-Funktionen nicht direkt aufrufbar');
select public.t_ok(has_function_privilege('authenticated', 'public.can_admin(uuid)', 'EXECUTE') and has_function_privilege('authenticated', 'public.member_contacts(uuid)', 'EXECUTE'), 'Rechte-Hilfen und RPCs bleiben aufrufbar');
select public.t_ok(exists (select 1 from pg_proc where proname = 'org_setup' and has_function_privilege('service_role', oid, 'EXECUTE')), 'service_role behält org_setup');

-- neue Funktion ohne grant: weder PUBLIC noch anon
create or replace function public.t_d1_probe() returns int language sql as $$ select 1 $$;
select public.t_ok(not has_function_privilege('anon', 'public.t_d1_probe()', 'EXECUTE'), 'Standardrechte: neue Funktion nicht für anon');
drop function public.t_d1_probe();
select 'Alle Tests bestanden (D1)';
