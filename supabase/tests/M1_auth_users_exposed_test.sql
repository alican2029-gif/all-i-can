-- Sicherheitstest „auth_users_exposed“ (Supabase-Advisor, kritisch): keine Sicht im API-Schema darf auth.users preisgeben.
-- Prüft Struktur (Abhängigkeiten, security_invoker, Rechte) und Verhalten (anon, fremde Person, angemeldete Person).
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;
\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_MELD  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'

:OP
-- Alle Sichten und materialisierten Sichten außerhalb der Systemschemas (Schema, Name, Art, security_invoker)
create temp table m1_views as
select n.nspname as s, c.relname as v, c.relkind as k, coalesce('security_invoker=true' = any(c.reloptions), false) as invoker, c.oid as oid
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('v', 'm') and n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast', 'extensions', 'auth', 'storage', 'vault', 'realtime', 'graphql', 'graphql_public', 'pgsodium', 'supabase_migrations', 'net', 'cron', 'pgbouncer');
select count(*) as n_views from m1_views \gset
select public.t_ok(:n_views > 0, 'Voraussetzung: es gibt Sichten im API-Schema (' || :n_views || ')');

-- 1. Struktur
select public.t_ok(not exists (select 1 from m1_views where s <> 'public'), 'Sichten nur im Schema public (keine weiteren API-Schemas mit Sichten)');
select public.t_ok(not exists (
  select 1 from m1_views mv join pg_rewrite r on r.ev_class = mv.oid join pg_depend d on d.objid = r.oid and d.classid = 'pg_rewrite'::regclass
  where d.refclassid = 'pg_class'::regclass and d.refobjid = 'auth.users'::regclass), 'keine Sicht hängt (auch mittelbar über Spalten) von auth.users ab');
select public.t_ok(not exists (select 1 from m1_views where pg_get_viewdef(oid) ~* '\mauth\.'), 'keine Sicht-Definition nennt das Schema auth');
select public.t_ok(not exists (select 1 from m1_views where not invoker), 'jede Sicht läuft mit den Rechten der aufrufenden Person (security_invoker = true)');
select public.t_ok(to_regclass('public.members_v') is null, 'members_v existiert nicht mehr (Ersatz: member_contacts)');
select public.t_ok(not exists (select 1 from m1_views where k = 'm'), 'keine materialisierte Sicht im API-Schema (RLS gilt dort nicht)');
select public.t_ok(not exists (select 1 from m1_views where has_table_privilege('anon', oid, 'select')), 'anon hat auf keine Sicht Zugriff');
select public.t_ok(not exists (select 1 from m1_views where has_table_privilege('public', oid, 'select')), 'PUBLIC hat auf keine Sicht Zugriff');
select public.t_ok(not exists (select 1 from m1_views where pg_get_userbyid((select relowner from pg_class where oid = m1_views.oid)) in ('anon', 'authenticated')), 'keine Sicht gehört anon/authenticated');
select public.t_ok(not has_table_privilege('anon', 'auth.users', 'select') and not has_table_privilege('authenticated', 'auth.users', 'select'), 'anon und authenticated lesen auth.users nicht direkt');
select public.t_ok(not has_schema_privilege('anon', 'auth', 'create') and not has_schema_privilege('authenticated', 'auth', 'create'), 'anon und authenticated legen im Schema auth nichts an');

-- 2. Verhalten: je anrufender Person liegen die Suchbegriffe bereit, die sie nie sehen darf:
--    jede E-Mail-Adresse (auch die eigene stünde nie in einer Sicht) und die Kennung jedes Kontos, das keine Firma mit ihr teilt.
create temp table m1_needles as
select c.id::text as caller, u.email as n from auth.users c cross join auth.users u where u.email is not null
union
select c.id::text, u.id::text from auth.users c cross join auth.users u
where not exists (select 1 from public.memberships mc join public.memberships mu on mu.org_id = mc.org_id where mc.user_id = c.id and mu.user_id = u.id) and u.id <> c.id;
grant select on m1_needles, m1_views to anon, authenticated;
select count(*) as n_needles from m1_needles \gset
select public.t_ok(:n_needles >= 4, 'Voraussetzung: Testdaten in auth.users vorhanden (' || :n_needles || ' Suchbegriffe)');

-- Hilfsfunktion (nur in dieser Sitzung): zählt Zeilen einer Sicht, die für die anrufende Person verbotene Konto-Daten enthalten
create function pg_temp.m1_leaks(p_view text) returns bigint language plpgsql as $$
declare n bigint; v_sub text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '');
begin
  execute format('select count(*) from public.%I t where exists (select 1 from m1_needles w where w.caller = %L and position(w.n in to_jsonb(t)::text) > 0)', p_view, v_sub) into n;
  return n;
end $$;
grant execute on function pg_temp.m1_leaks(text) to anon, authenticated;
select count(*) as n_pub from m1_views where s = 'public' \gset

-- 2a. anon: jede Sicht verweigert den Zugriff
:AS_ANON
do $$
declare r record; n int := 0; denied int := 0;
begin
  for r in select v from m1_views where s = 'public' loop
    n := n + 1;
    begin
      perform pg_temp.m1_leaks(r.v);
      raise exception 'anon durfte Sicht % lesen', r.v;
    exception when insufficient_privilege then denied := denied + 1;
    end;
  end loop;
  if denied <> n then raise exception 'anon: % von % Sichten verweigert', denied, n; end if;
end $$;
:OP
select public.t_ok(true, 'anon: alle ' || :n_pub || ' Sichten verweigern den Zugriff (permission denied)');

-- 2b. fremde Person (andere Firma) und angemeldete Person: nie E-Mail oder Kennung eines Kontos in den Zeilen
:AS_FREMD
do $$
declare r record; n bigint;
begin
  for r in select v from m1_views where s = 'public' loop
    n := pg_temp.m1_leaks(r.v);
    if n > 0 then raise exception 'fremde Person liest Konto-Daten über Sicht % (% Zeilen)', r.v, n; end if;
  end loop;
end $$;
:OP
select public.t_ok(true, 'fremde Person: keine Sicht liefert E-Mail-Adressen oder Kennungen fremder Konten');
:AS_MELD
do $$
declare r record; n bigint;
begin
  for r in select v from m1_views where s = 'public' loop
    n := pg_temp.m1_leaks(r.v);
    if n > 0 then raise exception 'Meldende Person liest Konto-Daten über Sicht % (% Zeilen)', r.v, n; end if;
  end loop;
end $$;
:OP
select public.t_ok(true, 'angemeldete Person: keine Sicht liefert E-Mail-Adressen oder Kennungen fremder Konten');
:AS_FREMD
select count(*) as n_aud from public.audit_trail_v where org_id in (select id from public.organizations where slug = 'muster-fertigung') \gset
:OP
select public.t_ok(:n_aud = 0, 'fremde Person sieht kein Audit-Protokoll einer anderen Firma');
-- E-Mail-Adressen nur über die Funktion member_contacts, nur Host/Administrator der eigenen Firma
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
:AS_MELD
select count(*) as n_meld from public.member_contacts(:'org_a') \gset
:AS_FREMD
select count(*) as n_fremd from public.member_contacts(:'org_a') \gset
:OP
select public.t_ok(:n_meld = 0, 'member_contacts: Meldende Person bekommt keine Zeile');
select public.t_ok(:n_fremd = 0, 'member_contacts: fremde Person bekommt keine Zeile');
select public.t_ok(not has_function_privilege('anon', 'public.member_contacts(uuid)', 'execute'), 'member_contacts: anon ohne Ausführungsrecht');
select 'M1 Sicherheitstest auth_users_exposed bestanden';
