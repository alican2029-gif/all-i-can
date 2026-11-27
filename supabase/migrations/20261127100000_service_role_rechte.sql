-- =====================================================================================================
-- ALL I CAN · Tabellenrechte für service_role (AP 1b, Nachtrag). Wiederholbar.
--
-- Die Server-Routen (/api/operator/orgs, /api/members, /api/profile/password) lesen und schreiben mit service_role.
-- Die Migrationen aus 1a vergeben Tabellenrechte nur ausdrücklich an authenticated und verlassen sich für service_role
-- auf die Standardrechte von Supabase – die sind in diesem Projekt nicht gesetzt („permission denied for table
-- organizations“). Hier deshalb ausdrücklich: lesen, anlegen, ändern. Kein DELETE und kein TRUNCATE (nichts wird
-- gelöscht; die Lösch-Trigger bleiben zusätzlich aktiv). Funktionen sind bereits einzeln freigegeben.
-- =====================================================================================================
do $$
declare t record;
begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then return; end if;
  grant usage on schema public to service_role;
  for t in select c.oid::regclass as rel, c.relkind from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm') loop
    if t.relkind in ('r', 'p') then
      execute format('grant select, insert, update on %s to service_role', t.rel);
      execute format('revoke delete, truncate on %s from service_role', t.rel);
    else
      execute format('grant select on %s to service_role', t.rel);
    end if;
  end loop;
  grant usage, select on all sequences in schema public to service_role;
  -- künftige Tabellen (Migrationen ab 1c) bekommen dieselben Rechte automatisch
  alter default privileges in schema public grant select, insert, update on tables to service_role;
  alter default privileges in schema public revoke delete, truncate on tables from service_role;
  alter default privileges in schema public grant usage, select on sequences to service_role;
end $$;
