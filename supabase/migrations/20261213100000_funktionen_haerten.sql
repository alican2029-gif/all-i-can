-- Härtung nach dem Supabase Security Advisor (13.12.2026), drei Warnungsarten:
-- 1. „Function Search Path Mutable“: jede eigene Funktion in public bekommt einen festen Suchpfad
--    (public, extensions, pg_temp = bisheriges Verhalten, aber nicht mehr über die Sitzung änderbar).
-- 2. „Security definer function executable by anon“: anon braucht keine einzige Funktion (Anmeldung über Supabase Auth,
--    Koppeln/Fehlversuche über Server-Routen mit service_role). Bestehende Rechte für authenticated und service_role werden
--    ausdrücklich vergeben, danach PUBLIC und anon entzogen – auch für künftige Funktionen (Standardrechte).
-- 3. „… executable by authenticated“: Trigger-Funktionen sind nicht mehr direkt aufrufbar (sie feuern weiter als Trigger).
--    Die übrigen Funktionen sind gewollt: RPCs der App, Rechte-Hilfen der RLS-Regeln und Bausteine, die von
--    Funktionen mit den Rechten der aufrufenden Person verwendet werden (z. B. next_number, audit_append).
-- Die Schleife ist wiederholbar; ältere Migrationen, die Funktionen per create or replace neu anlegen, laufen davor.

do $$
declare
  f record;
  sig text;
  has_anon boolean := exists (select 1 from pg_roles where rolname = 'anon');
  has_auth boolean := exists (select 1 from pg_roles where rolname = 'authenticated');
  has_svc  boolean := exists (select 1 from pg_roles where rolname = 'service_role');
begin
  for f in
    select p.oid, p.proname, p.prorettype = 'trigger'::regtype as trg,
           coalesce(array_to_string(p.proconfig, ','), '') like '%search_path=%' as has_sp
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind in ('f', 'p')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    sig := f.oid::regprocedure::text;
    if not f.has_sp then
      execute format('alter function %s set search_path = public, extensions, pg_temp', sig);
    end if;
    if has_auth then
      if f.trg then
        execute format('revoke all on function %s from authenticated', sig);
      elsif has_function_privilege('authenticated', f.oid, 'EXECUTE') then
        execute format('grant execute on function %s to authenticated', sig);
      end if;
    end if;
    if has_svc and not f.trg and has_function_privilege('service_role', f.oid, 'EXECUTE') then
      execute format('grant execute on function %s to service_role', sig);
    end if;
    execute format('revoke all on function %s from public', sig);
    if has_anon then execute format('revoke all on function %s from anon', sig); end if;
  end loop;

  -- künftige Funktionen: kein Ausführungsrecht für PUBLIC und anon ohne ausdrückliches grant
  execute 'alter default privileges revoke execute on functions from public';
  if has_anon then execute 'alter default privileges in schema public revoke execute on functions from anon'; end if;
end $$;
