-- =====================================================================================================
-- ALL I CAN · Fundament (AP 1, Teilschritt 1a) · Supabase / PostgreSQL 15+
-- Läuft als ERSTE Migration. Alle weiteren Migrationen bauen auf diesen Tabellen und Hilfsfunktionen auf.
--
--   · organizations   – eine Zeile je Firma (Mandant). Anlegen nur durch den Betreiber (service_role) per org_create.
--   · sites           – Standorte innerhalb einer Firma, genau ein Hauptstandort. In AP 1 nur Filter, keine Rechtegrenze.
--   · memberships     – Benutzer (auth.users) ⇄ Firma mit Rechte-Stufe und Bereichs-Einschränkung (ersetzt den lokalen User).
--   · app_areas       – feste Liste der Bereiche (Menüpunkte) mit den Stufen, die sie öffnen dürfen (wie ACCESS in src/lib/perm.ts).
--   · Rechte-Hilfen   – org_level, is_member, can_read, can_report, can_edit, can_approve, can_admin, is_host, area_allowed.
--                       Einzige Stelle; die Fach-Migrationen definieren sie nicht mehr selbst.
--   · audit_log       – zentraler, unveränderlicher Audit-Trail mit SHA-256-Kette je Firma (Trigger audit_row, RPC audit_event).
--   · org_counters    – Nummernkreise je Firma (RPC next_number, atomar auch bei gleichzeitigen Benutzern).
--   · Bausteine       – no_delete, no_truncate, touch_updated, freeze_when, core_harden.
--
-- Rechte-Stufen (gleiche Schlüssel wie AccessLevel in src/types.ts):
--   host (Inhaber) · admin (Administrator) · freigabe (Bearbeiten & Freigeben) · bearbeiten · begrenzt (Begrenzt bearbeiten) · lesen
-- Löschen gibt es nicht: deaktivieren (active = false). DELETE und TRUNCATE sind für anon/authenticated entzogen.
-- Hashes mit der eingebauten Funktion sha256() – keine Erweiterung nötig.
-- =====================================================================================================

-- ---------- Stufen ----------
create or replace function public.level_valid(p text) returns boolean
language sql immutable as $$ select p in ('host', 'admin', 'freigabe', 'bearbeiten', 'begrenzt', 'lesen') $$;

-- Betreiber: service_role (Server-Route) oder Wartung ohne Anmeldung direkt als postgres (SQL-Editor, Migration)
create or replace function public.is_operator() returns boolean
language sql stable as $$
  select coalesce(auth.role() = 'service_role', false)
      or (auth.uid() is null and coalesce(auth.role(), '') = '' and session_user in ('postgres', 'supabase_admin'))
$$;

-- ---------- Bausteine für alle Tabellen ----------
create or replace function public.no_delete() returns trigger language plpgsql as $$
begin raise exception 'Löschen ist nicht erlaubt – bitte deaktivieren (%)', tg_table_name; end $$;

create or replace function public.no_truncate() returns trigger language plpgsql as $$
begin raise exception 'Leeren ist nicht erlaubt (%)', tg_table_name; end $$;

create or replace function public.touch_updated() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then new.created_at := old.created_at; end if;
  return new;
end $$;

-- Sperrt jede Änderung, sobald die Spalte tg_argv[0] einen der Werte tg_argv[1..] hat (z. B. status = 'freigegeben').
-- Erlaubt bleibt nur das Setzen dieser Spalte selbst beim Übergang in den gesperrten Zustand.
-- Verwendung: create trigger x_freeze before update on t for each row execute function public.freeze_when('status', 'freigegeben');
create or replace function public.freeze_when() returns trigger language plpgsql as $$
declare v_col text := tg_argv[0]; v_vals text[] := tg_argv[1:]; v_old text := to_jsonb(old)->>tg_argv[0];
begin
  if v_old = any (v_vals) and to_jsonb(new) is distinct from to_jsonb(old) then
    raise exception '% ist % und kann nicht mehr geändert werden', tg_table_name, v_old;
  end if;
  return new;
end $$;

-- Härtet eine Tabelle: DELETE/TRUNCATE für anon und authenticated entziehen, TRUNCATE per Trigger sperren und – falls die
-- Tabelle eine Spalte org_id hat – den Fremdschlüssel auf organizations ergänzen. Wiederholbar.
create or replace function public.core_harden(p_table regclass) returns void language plpgsql as $$
declare v_name text := (select c.relname from pg_class c where c.oid = p_table);
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke delete, truncate on %s from anon', p_table); end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke delete, truncate on %s from authenticated', p_table); end if;
  if not exists (select 1 from pg_trigger where tgrelid = p_table and tgname = v_name || '_no_truncate') then
    execute format('create trigger %I before truncate on %s for each statement execute function public.no_truncate()', v_name || '_no_truncate', p_table);
  end if;
  if v_name <> 'organizations'
     and exists (select 1 from pg_attribute where attrelid = p_table and attname = 'org_id' and not attisdropped)
     and not exists (select 1 from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'org_id'
                     where c.conrelid = p_table and c.contype = 'f' and c.confrelid = 'public.organizations'::regclass and c.conkey = array[a.attnum]) then
    execute format('alter table %s add constraint %I foreign key (org_id) references public.organizations (id) on delete restrict', p_table, v_name || '_org_fk');
  end if;
end $$;
revoke all on function public.core_harden(regclass) from public;

-- Neue Tabellen im Schema public: kein DELETE/TRUNCATE für die App-Rollen (zusätzlich zu core_harden je Tabelle)
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') and exists (select 1 from pg_roles where rolname = 'authenticated') then
    alter default privileges in schema public revoke delete, truncate on tables from anon, authenticated;
  end if;
end $$;

-- =====================================================================================================
-- Firmen und Standorte
-- =====================================================================================================
create table if not exists public.organizations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  slug        text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  created_by  uuid,
  updated_at  timestamptz not null default now()
);

create table if not exists public.sites (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete restrict,
  code        text not null check (code ~ '^[A-Z0-9]{1,6}$'),
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  address     text not null default '' check (char_length(address) <= 300),
  is_main     boolean not null default false,
  active      boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  created_by  uuid,
  updated_at  timestamptz not null default now(),
  updated_by  uuid,
  unique (org_id, code),
  unique (org_id, id),
  constraint sites_main_active check (not is_main or active)
);
create unique index if not exists sites_one_main on public.sites (org_id) where is_main;
create unique index if not exists sites_name_uq on public.sites (org_id, lower(btrim(name)));

-- =====================================================================================================
-- Bereiche (fest, wie ACCESS / AREA_LABEL in src/lib/perm.ts – bei Änderung dort auch hier anpassen)
-- levels = Stufen, die den Bereich grundsätzlich öffnen; ignores_restriction = gilt trotz Bereichs-Einschränkung
-- (Start, Profil, Meine Aufgaben, Verwaltung); implied_by = mitfreigegeben durch einen anderen Bereich (Prüfkarten ← Dokumente).
-- =====================================================================================================
create table if not exists public.app_areas (
  key                  text primary key check (key ~ '^[a-z0-9]+$'),
  label                text not null,
  levels               text[] not null,
  sort_order           integer not null,
  ignores_restriction  boolean not null default false,
  implied_by           text references public.app_areas (key),
  constraint app_areas_levels_valid check (levels <@ array['host', 'admin', 'freigabe', 'bearbeiten', 'begrenzt', 'lesen'])
);
insert into public.app_areas (key, label, levels, sort_order, ignores_restriction, implied_by) values
  ('start', 'Start', array['host', 'admin', 'freigabe', 'bearbeiten', 'begrenzt', 'lesen'], 10, true, null),
  ('dashboard', 'Kennzahlen', array['host', 'admin', 'freigabe', 'bearbeiten', 'lesen'], 20, false, null),
  ('aufgaben', 'Meine Aufgaben', array['host', 'admin', 'freigabe', 'bearbeiten', 'begrenzt'], 30, true, null),
  ('pareto', 'Produkt-Pareto', array['host', 'admin', 'freigabe', 'bearbeiten', 'lesen'], 40, false, null),
  ('fehler', 'Fehleraufnahme', array['host', 'admin', 'freigabe', 'bearbeiten', 'begrenzt'], 50, false, null),
  ('sfm', 'Shopfloor-Meeting', array['host', 'admin', 'freigabe', 'bearbeiten', 'begrenzt', 'lesen'], 60, false, null),
  ('pruef', 'Prüf-Routing', array['host', 'admin', 'freigabe', 'bearbeiten', 'begrenzt', 'lesen'], 70, false, null),
  ('mass', 'Maßprotokoll & Normen', array['host', 'admin', 'freigabe', 'bearbeiten', 'lesen'], 80, false, null),
  ('analyse', '5W & Ishikawa', array['host', 'admin', 'freigabe', 'bearbeiten'], 90, false, null),
  ('8d', '8D-Reports', array['host', 'admin', 'freigabe', 'bearbeiten', 'lesen'], 100, false, null),
  ('capa', 'Maßnahmen-Cockpit', array['host', 'admin', 'freigabe', 'bearbeiten'], 110, false, null),
  ('fmea', 'FMEA-Ordner', array['host', 'admin', 'freigabe', 'bearbeiten', 'lesen'], 120, false, null),
  ('projekte', 'Projekte', array['host', 'admin', 'freigabe', 'bearbeiten', 'lesen'], 130, false, null),
  ('audit', 'Audits', array['host', 'admin', 'freigabe', 'bearbeiten', 'lesen'], 140, false, null),
  ('termine', 'Termine & Fristen', array['host', 'admin', 'freigabe', 'bearbeiten', 'lesen'], 150, false, null),
  ('dokumente', 'Dokumente', array['host', 'admin', 'freigabe', 'bearbeiten', 'begrenzt', 'lesen'], 160, false, null),
  ('karten', 'Prüfkarten an der Maschine', array['host', 'admin', 'freigabe', 'bearbeiten', 'begrenzt', 'lesen'], 170, false, null),
  ('anlagen', 'Anlagen', array['host', 'admin', 'freigabe', 'bearbeiten', 'begrenzt', 'lesen'], 180, false, null),
  ('pruefmittel', 'Prüfmittel', array['host', 'admin', 'freigabe', 'bearbeiten', 'begrenzt', 'lesen'], 190, false, null),
  ('normen', 'Normen-Cockpit', array['host', 'admin', 'freigabe', 'bearbeiten', 'lesen'], 200, false, null),
  ('fehlerbilder', 'Fehlerbild-Katalog', array['host', 'admin', 'freigabe', 'bearbeiten', 'lesen'], 210, false, null),
  ('pruefregeln', 'Prüfregeln & Lagerplätze', array['host', 'admin', 'freigabe', 'bearbeiten', 'lesen'], 220, false, null),
  ('fsk', 'Fehlersammelkarte', array['host', 'admin', 'freigabe', 'bearbeiten', 'lesen'], 230, false, null),
  ('schulungen', 'Schulungen & Qualifikationen', array['host', 'admin', 'freigabe', 'bearbeiten', 'lesen'], 240, false, null),
  ('struktur', 'Prozesslandkarte & Organigramm', array['host', 'admin', 'freigabe', 'bearbeiten', 'begrenzt', 'lesen'], 250, false, null),
  ('risiken', 'Risiken & Chancen', array['host', 'admin', 'freigabe', 'bearbeiten', 'lesen'], 260, false, null),
  ('managementbewertung', 'Managementbewertung', array['host', 'admin', 'freigabe', 'bearbeiten', 'lesen'], 270, false, null),
  ('einstellungen', 'Einstellungen', array['host', 'admin', 'freigabe', 'bearbeiten'], 280, false, null),
  ('verwaltung', 'Verwaltung', array['host', 'admin'], 290, true, null),
  ('profil', 'Mein Profil', array['host', 'admin', 'freigabe', 'bearbeiten', 'begrenzt', 'lesen'], 300, true, null),
  ('auswahllisten', 'Auswahllisten', array['host', 'admin', 'freigabe', 'bearbeiten'], 310, false, null),
  ('artikel', 'Artikelstamm', array['host', 'admin', 'freigabe', 'bearbeiten', 'lesen'], 320, false, null)
on conflict (key) do update set label = excluded.label, levels = excluded.levels, sort_order = excluded.sort_order,
  ignores_restriction = excluded.ignores_restriction;
update public.app_areas set implied_by = 'dokumente' where key = 'karten' and implied_by is distinct from 'dokumente';

-- =====================================================================================================
-- Mitgliedschaften (Benutzer ⇄ Firma)
-- E-Mail, Passwort und letzter Login liegen in auth.users (Supabase Auth). employee_id → employees (Fremdschlüssel in der
-- Schulungen-Migration), dept_code → departments (Fremdschlüssel in der Stammdaten-Migration).
-- =====================================================================================================
create table if not exists public.memberships (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations (id) on delete restrict,
  user_id         uuid not null references auth.users (id) on delete restrict,
  level           text not null check (public.level_valid(level)),
  areas           text[],                                                   -- null = alle Bereiche der Stufe
  personnel_no    text not null default '' check (char_length(personnel_no) <= 30),
  employee_id     uuid,
  first_name      text not null check (char_length(btrim(first_name)) between 1 and 60),
  last_name       text not null check (char_length(btrim(last_name)) between 1 and 60),
  position        text not null default '' check (char_length(position) <= 40),
  dept_code       text,
  home_site_id    uuid,
  color           text not null default '#0e7490' check (color ~ '^#[0-9a-fA-F]{6}$'),
  must_change_pw  boolean not null default false,
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  created_by      uuid,
  updated_at      timestamptz not null default now(),
  updated_by      uuid,
  unique (org_id, user_id),
  foreign key (org_id, home_site_id) references public.sites (org_id, id) on delete restrict
);
create unique index if not exists memberships_one_host on public.memberships (org_id) where level = 'host' and active;
create unique index if not exists memberships_personnel_uq on public.memberships (org_id, lower(btrim(personnel_no)))
  where active and btrim(personnel_no) <> '';
create index if not exists memberships_user_idx on public.memberships (user_id) where active;

-- =====================================================================================================
-- Rechte-Hilfen (lesen die Mitgliedschaft der angemeldeten Person; deaktivierte Firma = kein Zugriff)
-- =====================================================================================================
create or replace function public.org_level(p_org uuid) returns text
language sql stable security definer set search_path = public as $$
  select m.level from public.memberships m join public.organizations o on o.id = m.org_id and o.active
  where m.user_id = auth.uid() and m.org_id = p_org and m.active
  limit 1
$$;
create or replace function public.is_member(p_org uuid) returns boolean language sql stable as $$ select public.org_level(p_org) is not null $$;
create or replace function public.can_read(p_org uuid) returns boolean language sql stable as $$ select public.org_level(p_org) is not null $$;
-- alle außer „Nur lesen“ (Fehler melden, Shopfloor-Punkte, eigene Aufgaben)
create or replace function public.can_report(p_org uuid) returns boolean language sql stable as $$ select coalesce(public.org_level(p_org) in ('host','admin','freigabe','bearbeiten','begrenzt'), false) $$;
create or replace function public.can_edit(p_org uuid) returns boolean language sql stable as $$ select coalesce(public.org_level(p_org) in ('host','admin','freigabe','bearbeiten'), false) $$;
create or replace function public.can_approve(p_org uuid) returns boolean language sql stable as $$ select coalesce(public.org_level(p_org) in ('host','admin','freigabe'), false) $$;
create or replace function public.can_admin(p_org uuid) returns boolean language sql stable as $$ select coalesce(public.org_level(p_org) in ('host','admin'), false) $$;
create or replace function public.is_host(p_org uuid) returns boolean language sql stable as $$ select coalesce(public.org_level(p_org) = 'host', false) $$;

-- Darf die angemeldete Person den Bereich öffnen? Stufe UND persönliche Bereichs-Einschränkung (wie canAccess in perm.ts)
create or replace function public.area_allowed(p_org uuid, p_area text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.memberships m
    join public.organizations o on o.id = m.org_id and o.active
    join public.app_areas a on a.key = p_area
    where m.user_id = auth.uid() and m.org_id = p_org and m.active
      and m.level = any (a.levels)
      and (m.areas is null or a.ignores_restriction or a.key = any (m.areas) or (a.implied_by is not null and a.implied_by = any (m.areas)))
  )
$$;

-- Firmen, in denen die angemeldete Person aktives Mitglied ist (für die Firmenauswahl beim Login)
create or replace function public.my_orgs() returns table (org_id uuid, name text, level text)
language sql stable security definer set search_path = public as $$
  select o.id, o.name, m.level from public.memberships m join public.organizations o on o.id = m.org_id and o.active
  where m.user_id = auth.uid() and m.active order by o.name
$$;

-- Anzeigename der handelnden Person wie displayName in auth.ts („V. Nachname (Funktion/Abteilung)“)
create or replace function public.actor_name(p_org uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select upper(left(btrim(m.first_name), 1)) || '. ' || btrim(m.last_name)
            || case when coalesce(nullif(btrim(m.position), ''), m.dept_code) is not null
                    then ' (' || coalesce(nullif(btrim(m.position), ''), m.dept_code) || ')' else '' end
       from public.memberships m where m.org_id = p_org and m.user_id = auth.uid() limit 1),
    case when public.is_operator() then 'Betreiber' else 'Unbekannt' end)
$$;

-- =====================================================================================================
-- Zentraler Audit-Trail (unveränderlich, SHA-256-Kette je Firma)
-- =====================================================================================================
create table if not exists public.audit_log (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references public.organizations (id) on delete restrict,
  site_id      uuid,
  at           timestamptz not null default now(),
  by_user      uuid,
  by_name      text not null,
  by_level     text,
  entity_type  text not null check (entity_type ~ '^[a-z0-9_]+$'),
  entity_id    text not null,
  ref          text not null default '',
  action       text not null check (action in ('insert', 'update', 'status', 'release', 'login', 'logout', 'export', 'system')),
  changes      jsonb,
  text         text not null default '' check (char_length(text) <= 2000),
  prev_hash    text check (prev_hash is null or prev_hash ~ '^[0-9a-f]{64}$'),
  hash         text not null check (hash ~ '^[0-9a-f]{64}$')
);
create index if not exists audit_log_org_idx on public.audit_log (org_id, id);
create index if not exists audit_log_entity_idx on public.audit_log (org_id, entity_type, entity_id);

-- Welche Bereiche zeigen Einträge dieses Typs? (AuditEntry.entityType der App + Stammdaten + Verwaltung)
create or replace function public.audit_areas(p_entity text) returns text[]
language sql immutable as $$
  select case p_entity
    when 'defect' then array['fehler'] when 'analysis' then array['analyse'] when '8d' then array['8d']
    when 'fmea' then array['fmea'] when 'fmeadoc' then array['fmea'] when 'measure' then array['capa']
    when 'pruef' then array['pruef'] when 'mass' then array['mass'] when 'norm' then array['normen'] when 'rule' then array['pruefregeln']
    when 'pareto' then array['pareto'] when 'sfm' then array['sfm'] when 'qaudit' then array['audit'] when 'projekt' then array['projekte']
    when 'dok' then array['dokumente'] when 'asset' then array['anlagen', 'pruefmittel'] when 'schulung' then array['schulungen']
    when 'struktur' then array['struktur'] when 'risiko' then array['risiken'] when 'review' then array['managementbewertung']
    when 'location' then array['pruefregeln'] when 'picklist' then array['auswahllisten'] when 'shift' then array['auswahllisten']
    when 'settings' then array['verwaltung', 'auswahllisten']
    when 'product_group' then array['artikel'] when 'product' then array['artikel'] when 'variant' then array['artikel']
    else array['verwaltung']                                  -- system, auth, member, site, org, department, unbekannt
  end
$$;
create or replace function public.audit_visible(p_org uuid, p_entity text) returns boolean
language sql stable as $$ select exists (select 1 from unnest(public.audit_areas(p_entity)) a where public.area_allowed(p_org, a)) $$;

-- Prüfsummen-Text eines Eintrags (Zeit immer in UTC mit Mikrosekunden – unabhängig von Zeitzone und Datumsformat der Sitzung)
create or replace function public.audit_payload(p_prev text, p_org uuid, p_at timestamptz, p_user uuid, p_name text, p_level text,
  p_entity text, p_id text, p_ref text, p_action text, p_changes jsonb, p_text text) returns text
language sql immutable as $$
  select concat_ws('|', coalesce(p_prev, 'GENESIS'), p_org::text, to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
                   coalesce(p_user::text, ''), p_name, coalesce(p_level, ''), p_entity, p_id, coalesce(p_ref, ''), p_action,
                   coalesce(p_changes::text, ''), coalesce(p_text, ''))
$$;

-- Hängt einen Eintrag an die Kette der Firma an (serialisiert je Firma, damit gleichzeitige Einträge die Kette nicht verzweigen)
create or replace function public.audit_append(p_org uuid, p_site uuid, p_entity text, p_id text, p_ref text, p_action text,
  p_changes jsonb, p_text text) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_prev text; v_at timestamptz := now(); v_user uuid := auth.uid();
        v_name text := public.actor_name(p_org); v_level text := coalesce(public.org_level(p_org), case when public.is_operator() then 'operator' end);
        v_id bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('audit_log:' || p_org::text, 0));
  select l.hash into v_prev from public.audit_log l where l.org_id = p_org order by l.id desc limit 1;
  insert into public.audit_log (org_id, site_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, prev_hash, hash)
  values (p_org, p_site, v_at, v_user, v_name, v_level, p_entity, p_id, coalesce(p_ref, ''), p_action, p_changes, left(coalesce(p_text, ''), 2000), v_prev,
          encode(sha256(convert_to(public.audit_payload(v_prev, p_org, v_at, v_user, v_name, v_level, p_entity, p_id, coalesce(p_ref, ''),
                                                        p_action, p_changes, left(coalesce(p_text, ''), 2000)), 'UTF8')), 'hex'))
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.audit_append(uuid, uuid, text, text, text, text, jsonb, text) from public;

-- Allgemeiner Trigger für Fachtabellen: after insert or update … execute function public.audit_row('<entity_type>' [, '<ref-Spalte>'])
-- Schreibt die geänderten Felder ({feld: {old, new}}) – Zeitstempel und Bearbeiter-Spalten zählen nicht als Änderung.
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_skip text[] := array['created_at', 'created_by', 'updated_at', 'updated_by'];
  v_new jsonb := to_jsonb(new) - v_skip;
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) - v_skip end;
  v_org uuid := coalesce((to_jsonb(new)->>'org_id')::uuid, case when tg_table_name = 'organizations' then (to_jsonb(new)->>'id')::uuid end);
  v_site uuid := case when tg_table_name = 'sites' then (to_jsonb(new)->>'id')::uuid else (to_jsonb(new)->>'site_id')::uuid end;
  v_entity text := tg_argv[0];
  v_ref text := case when tg_nargs > 1 then coalesce(to_jsonb(new)->>tg_argv[1], '') else '' end;
  v_changes jsonb; v_action text; v_text text; v_keys text[];
begin
  if tg_op = 'INSERT' then
    select jsonb_object_agg(k, jsonb_build_object('new', v)) into v_changes from jsonb_each(v_new) e(k, v) where v <> 'null'::jsonb and k <> 'id';
    v_action := 'insert'; v_text := 'Angelegt';
  else
    select jsonb_object_agg(k, jsonb_build_object('old', v_old->k, 'new', v_new->k)), array_agg(k order by k) into v_changes, v_keys
    from jsonb_object_keys(v_new) k where (v_old->k) is distinct from (v_new->k);
    if v_changes is null then return new; end if;                               -- nichts Fachliches geändert
    if v_keys <@ array['active'] then
      v_action := 'status'; v_text := case when (v_new->>'active')::boolean then 'Wieder aktiviert' else 'Deaktiviert' end;
    elsif 'status' = any (v_keys) then
      v_action := 'status'; v_text := 'Status: ' || coalesce(v_old->>'status', '–') || ' → ' || coalesce(v_new->>'status', '–');
    else
      v_action := 'update'; v_text := 'Geändert: ' || array_to_string(v_keys, ', ');
    end if;
  end if;
  perform public.audit_append(v_org, v_site, v_entity, coalesce(v_new->>'id', ''), v_ref, v_action, v_changes, v_text);
  return new;
end $$;

-- Ereignisse ohne Datensatz (An-/Abmeldung, Export, Systemhinweis) – nur für die angemeldete Person selbst
create or replace function public.audit_event(p_org uuid, p_action text, p_entity text, p_entity_id text, p_ref text, p_text text)
returns bigint language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(p_org) then raise exception 'Kein Mitglied dieser Firma'; end if;
  if p_action not in ('login', 'logout', 'export', 'system') then raise exception 'Ereignis % ist hier nicht erlaubt', p_action; end if;
  if coalesce(p_entity, '') !~ '^[a-z0-9_]+$' then raise exception 'Ungültiger Eintragstyp'; end if;
  if char_length(coalesce(p_text, '')) not between 1 and 500 then raise exception 'Text 1–500 Zeichen'; end if;
  return public.audit_append(p_org, null, p_entity, left(coalesce(p_entity_id, ''), 100), left(coalesce(p_ref, ''), 100), p_action, null, p_text);
end $$;

-- Prüft die Kette einer Firma; broken_at = id des ersten fehlerhaften Eintrags
create or replace function public.audit_verify(p_org uuid) returns table (ok boolean, entries bigint, broken_at bigint)
language plpgsql stable security definer set search_path = public as $$
declare r record; v_prev text; n bigint := 0;
begin
  if not (public.can_admin(p_org) or public.is_operator()) then raise exception 'Prüfen dürfen Host und Administrator'; end if;
  for r in select * from public.audit_log l where l.org_id = p_org order by l.id loop
    n := n + 1;
    if r.prev_hash is distinct from v_prev
       or r.hash <> encode(sha256(convert_to(public.audit_payload(r.prev_hash, r.org_id, r.at, r.by_user, r.by_name, r.by_level, r.entity_type,
                                                                 r.entity_id, r.ref, r.action, r.changes, r.text), 'UTF8')), 'hex') then
      ok := false; entries := n; broken_at := r.id; return next; return;
    end if;
    v_prev := r.hash;
  end loop;
  ok := true; entries := n; broken_at := null; return next;
end $$;

create or replace function public.audit_log_immutable() returns trigger language plpgsql as $$
begin raise exception 'Der Audit-Trail ist unveränderlich'; end $$;
drop trigger if exists audit_log_immutable on public.audit_log;
create trigger audit_log_immutable before update or delete on public.audit_log for each row execute function public.audit_log_immutable();

-- =====================================================================================================
-- Nummernkreise je Firma (Zahl atomar vergeben; Format bleibt im Frontend, z. B. fmtNr in dokKinds.ts)
-- counter_key: 'defect', 'report', 'dok:VA', 'asset:maschine' …; year = 0 für fortlaufende Nummern ohne Jahr
-- =====================================================================================================
create table if not exists public.org_counters (
  org_id       uuid not null references public.organizations (id) on delete restrict,
  counter_key  text not null check (counter_key ~ '^[a-z0-9_]+(:[A-Za-z0-9_]+)?$'),
  year         integer not null default 0 check (year = 0 or year between 2000 and 2999),
  value        integer not null default 0 check (value >= 0),
  updated_at   timestamptz not null default now(),
  primary key (org_id, counter_key, year)
);

create or replace function public.next_number(p_org uuid, p_key text, p_year integer default 0) returns integer
language plpgsql security definer set search_path = public as $$
declare v integer;
begin
  if not (public.can_report(p_org) or public.is_operator()) then raise exception 'Keine Berechtigung für neue Nummern'; end if;
  insert into public.org_counters as c (org_id, counter_key, year, value) values (p_org, p_key, coalesce(p_year, 0), 1)
  on conflict (org_id, counter_key, year) do update set value = c.value + 1, updated_at = now()
  returning c.value into v;
  return v;
end $$;

-- Zähler mindestens auf p_value stellen (z. B. wenn eine eigene Nummer im aktuellen Format vergeben wurde, Demo-Seed). Nie zurück.
create or replace function public.counter_raise(p_org uuid, p_key text, p_year integer, p_value integer) returns integer
language plpgsql security definer set search_path = public as $$
declare v integer;
begin
  if not (public.can_edit(p_org) or public.is_operator()) then raise exception 'Keine Berechtigung für Nummernkreise'; end if;
  insert into public.org_counters as c (org_id, counter_key, year, value) values (p_org, p_key, coalesce(p_year, 0), greatest(p_value, 0))
  on conflict (org_id, counter_key, year) do update set value = greatest(c.value, excluded.value), updated_at = now()
  returning c.value into v;
  return v;
end $$;

-- =====================================================================================================
-- Regeln für Firmen, Standorte und Mitgliedschaften (zusätzlich zu RLS; gelten auch für direktes Schreiben)
-- =====================================================================================================
create or replace function public.organizations_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if not public.is_operator() then raise exception 'Neue Firmen legt nur der Betreiber an'; end if;
  else
    if new.id <> old.id or new.created_at <> old.created_at or new.created_by is distinct from old.created_by then
      raise exception 'Kennung und Anlage einer Firma sind fest';
    end if;
    if not public.is_operator() and (new.slug <> old.slug or new.active <> old.active) then
      raise exception 'Kurzname und Aktiv-Status einer Firma ändert nur der Betreiber';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists organizations_guard on public.organizations;
create trigger organizations_guard before insert or update on public.organizations for each row execute function public.organizations_guard();

create or replace function public.sites_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    -- erster Standort einer Firma wird Hauptstandort, weitere nie direkt (Wechsel nur über site_set_main)
    new.is_main := not exists (select 1 from public.sites s where s.org_id = new.org_id);
  else
    if new.org_id <> old.org_id or new.code <> old.code then raise exception 'Kürzel und Firma eines Standorts sind nach dem Anlegen fest'; end if;
    if new.is_main <> old.is_main and coalesce(current_setting('allican.site_set_main', true), '') <> 'on' then
      raise exception 'Hauptstandort nur über „Hauptstandort festlegen“ wechseln';
    end if;
    if old.is_main and not new.active then raise exception 'Der Hauptstandort bleibt aktiv – zuerst einen anderen Hauptstandort festlegen'; end if;
    new.created_at := old.created_at; new.created_by := old.created_by;
  end if;
  new.updated_at := now(); new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists sites_guard on public.sites;
create trigger sites_guard before insert or update on public.sites for each row execute function public.sites_guard();

create or replace function public.site_set_main(p_org uuid, p_site uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.can_admin(p_org) or public.is_operator()) then raise exception 'Hauptstandort festlegen dürfen Host und Administrator'; end if;
  if not exists (select 1 from public.sites where org_id = p_org and id = p_site and active) then raise exception 'Standort nicht gefunden oder nicht aktiv'; end if;
  perform set_config('allican.site_set_main', 'on', true);
  update public.sites set is_main = false where org_id = p_org and is_main and id <> p_site;
  update public.sites set is_main = true where org_id = p_org and id = p_site and not is_main;
  perform set_config('allican.site_set_main', '', true);
end $$;

-- Mitgliedschaften: Regeln wie in der Verwaltung der App (CLAUDE.md Abschnitt 4)
--   · genau ein aktiver Host je Firma; Host-Rolle nur per host_transfer
--   · Administratoren und Host legt nur der Host an bzw. ändert sie; Administratoren verwalten alle übrigen Stufen
--   · eigene Stufe, eigener Aktiv-Status und eigene Bereiche sind nicht selbst änderbar
--   · Bereiche nur aus app_areas und nur solche, die die Stufe überhaupt öffnen darf
create or replace function public.memberships_guard() returns trigger language plpgsql as $$
declare v_actor text := public.org_level(new.org_id); v_op boolean := public.is_operator();
        v_transfer boolean := coalesce(current_setting('allican.host_transfer', true), '') = 'on'; v_bad text;
begin
  if tg_op = 'UPDATE' then
    if new.id <> old.id or new.org_id <> old.org_id or new.user_id <> old.user_id then raise exception 'Firma und Benutzer einer Mitgliedschaft sind fest'; end if;
    new.created_at := old.created_at; new.created_by := old.created_by;
  else
    new.created_by := auth.uid();
  end if;
  if not v_op and not v_transfer then
    if v_actor is null or v_actor not in ('host', 'admin') then raise exception 'Benutzer verwalten dürfen Host und Administrator'; end if;
    if new.level = 'host' and (tg_op = 'INSERT' or old.level <> 'host') then raise exception 'Die Host-Rolle wird nur übertragen (host_transfer)'; end if;
    if tg_op = 'UPDATE' and old.level = 'host' and (new.level <> 'host' or not new.active) then raise exception 'Der Host bleibt aktiv – Host-Rolle zuerst übertragen'; end if;
    if v_actor = 'admin' and (
         (tg_op = 'INSERT' and new.level in ('host', 'admin'))
         or (tg_op = 'UPDATE' and new.user_id <> auth.uid() and (old.level in ('host', 'admin') or new.level in ('host', 'admin')))) then
      raise exception 'Administratoren und den Host verwaltet nur der Host';
    end if;
    if tg_op = 'UPDATE' and new.user_id = auth.uid()
       and (new.level <> old.level or new.active <> old.active or new.areas is distinct from old.areas) then
      raise exception 'Eigene Stufe, Bereiche und Aktiv-Status ändert eine andere berechtigte Person';
    end if;
  end if;
  if new.areas is not null then
    select string_agg(x, ', ') into v_bad from unnest(new.areas) x
    where not exists (select 1 from public.app_areas a where a.key = x and new.level = any (a.levels));
    if v_bad is not null then raise exception 'Bereiche passen nicht zur Stufe %: %', new.level, v_bad; end if;
    new.areas := array(select distinct x from unnest(new.areas) x order by x);
  end if;
  new.first_name := btrim(new.first_name); new.last_name := btrim(new.last_name); new.personnel_no := btrim(new.personnel_no);
  new.updated_at := now(); new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists memberships_guard on public.memberships;
create trigger memberships_guard before insert or update on public.memberships for each row execute function public.memberships_guard();

-- Host-Rolle übertragen: nur der Host selbst (oder der Betreiber). Bisheriger Host wird Administrator.
create or replace function public.host_transfer(p_org uuid, p_to_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_from uuid;
begin
  if not (public.is_host(p_org) or public.is_operator()) then raise exception 'Die Host-Rolle überträgt nur der Host'; end if;
  if not exists (select 1 from public.memberships where org_id = p_org and user_id = p_to_user and active and level <> 'host') then
    raise exception 'Ziel ist kein aktives Mitglied dieser Firma';
  end if;
  select user_id into v_from from public.memberships where org_id = p_org and level = 'host' and active;
  perform set_config('allican.host_transfer', 'on', true);
  update public.memberships set level = 'admin' where org_id = p_org and user_id = v_from;
  update public.memberships set level = 'host', areas = null where org_id = p_org and user_id = p_to_user;
  perform set_config('allican.host_transfer', '', true);
end $$;

-- Neue Firma mit Hauptstandort und Host anlegen – nur der Betreiber (Server-Route mit service_role)
create or replace function public.org_create(p_name text, p_slug text, p_host_user uuid, p_first_name text, p_last_name text,
  p_site_code text default 'HQ', p_site_name text default 'Hauptstandort') returns uuid
language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  if not public.is_operator() then raise exception 'Neue Firmen legt nur der Betreiber an'; end if;
  insert into public.organizations (name, slug, created_by) values (btrim(p_name), lower(btrim(p_slug)), auth.uid()) returning id into v_org;
  insert into public.sites (org_id, code, name) values (v_org, upper(btrim(p_site_code)), btrim(p_site_name));
  insert into public.memberships (org_id, user_id, level, first_name, last_name, must_change_pw)
  values (v_org, p_host_user, 'host', p_first_name, p_last_name, false);
  return v_org;
end $$;

-- ---------- Protokoll, Löschsperre ----------
drop trigger if exists organizations_audit on public.organizations;
create trigger organizations_audit after insert or update on public.organizations for each row execute function public.audit_row('org', 'name');
drop trigger if exists sites_audit on public.sites;
create trigger sites_audit after insert or update on public.sites for each row execute function public.audit_row('site', 'code');
drop trigger if exists memberships_audit on public.memberships;
create trigger memberships_audit after insert or update on public.memberships for each row execute function public.audit_row('member', 'last_name');
drop trigger if exists organizations_no_delete on public.organizations;
create trigger organizations_no_delete before delete on public.organizations for each row execute function public.no_delete();
drop trigger if exists sites_no_delete on public.sites;
create trigger sites_no_delete before delete on public.sites for each row execute function public.no_delete();
drop trigger if exists memberships_no_delete on public.memberships;
create trigger memberships_no_delete before delete on public.memberships for each row execute function public.no_delete();
drop trigger if exists app_areas_no_delete on public.app_areas;
create trigger app_areas_no_delete before delete on public.app_areas for each row execute function public.no_delete();
drop trigger if exists org_counters_no_delete on public.org_counters;
create trigger org_counters_no_delete before delete on public.org_counters for each row execute function public.no_delete();

-- =====================================================================================================
-- Row Level Security
-- =====================================================================================================
alter table public.organizations enable row level security;
alter table public.sites enable row level security;
alter table public.app_areas enable row level security;
alter table public.memberships enable row level security;
alter table public.audit_log enable row level security;
alter table public.org_counters enable row level security;

drop policy if exists org_select on public.organizations;   create policy org_select on public.organizations for select using (public.is_member(id));
drop policy if exists org_update on public.organizations;   create policy org_update on public.organizations for update using (public.can_admin(id)) with check (public.can_admin(id));
drop policy if exists site_select on public.sites;          create policy site_select on public.sites for select using (public.is_member(org_id));
drop policy if exists site_insert on public.sites;          create policy site_insert on public.sites for insert with check (public.can_admin(org_id));
drop policy if exists site_update on public.sites;          create policy site_update on public.sites for update using (public.can_admin(org_id)) with check (public.can_admin(org_id));
drop policy if exists area_select on public.app_areas;      create policy area_select on public.app_areas for select using (true);
-- Mitglieder sehen die Mitglieder ihrer Firma (Personenfelder, Verantwortliche); E-Mail liegt nicht hier, sondern in members_v
drop policy if exists mem_select on public.memberships;     create policy mem_select on public.memberships for select using (public.is_member(org_id));
drop policy if exists mem_insert on public.memberships;     create policy mem_insert on public.memberships for insert with check (public.can_admin(org_id));
drop policy if exists mem_update on public.memberships;     create policy mem_update on public.memberships for update using (public.can_admin(org_id)) with check (public.can_admin(org_id));
-- Audit-Trail: nur Einträge zu Bereichen, die man öffnen darf; geschrieben wird nur über audit_append (Trigger/RPC)
drop policy if exists aud_select on public.audit_log;       create policy aud_select on public.audit_log for select using (public.is_member(org_id) and public.audit_visible(org_id, entity_type));
drop policy if exists cnt_select on public.org_counters;    create policy cnt_select on public.org_counters for select using (public.is_member(org_id));

-- Mitglieder mit E-Mail und letzter Anmeldung – nur für Host und Administrator
-- drop + create: m.* wächst mit neuen Spalten (z. B. initials aus 1b) – sonst bricht ein erneuter Lauf ab
drop view if exists public.members_v;
create view public.members_v with (security_invoker = false) as
select m.*, u.email, u.last_sign_in_at
from public.memberships m join auth.users u on u.id = m.user_id
where public.can_admin(m.org_id);

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.organizations, public.sites, public.app_areas, public.memberships, public.audit_log, public.org_counters, public.members_v from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select, update on public.organizations to authenticated;
    revoke insert on public.organizations from authenticated;
    grant select, insert, update on public.sites, public.memberships to authenticated;
    grant select on public.app_areas, public.audit_log, public.org_counters, public.members_v to authenticated;
    revoke insert, update on public.app_areas, public.audit_log, public.org_counters from authenticated;
  end if;
end $$;

-- Funktionen: nur für angemeldete Personen; org_create nur für den Betreiber
do $$
declare f text;
begin
  foreach f in array array[
    'public.org_level(uuid)', 'public.is_member(uuid)', 'public.can_read(uuid)', 'public.can_report(uuid)', 'public.can_edit(uuid)',
    'public.can_approve(uuid)', 'public.can_admin(uuid)', 'public.is_host(uuid)', 'public.area_allowed(uuid, text)', 'public.my_orgs()',
    'public.actor_name(uuid)', 'public.audit_visible(uuid, text)', 'public.audit_event(uuid, text, text, text, text, text)',
    'public.audit_verify(uuid)', 'public.next_number(uuid, text, integer)', 'public.counter_raise(uuid, text, integer, integer)',
    'public.site_set_main(uuid, uuid)', 'public.host_transfer(uuid, uuid)', 'public.org_create(text, text, uuid, text, text, text, text)']
  loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if f like 'public.org_create%' then
      if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
      if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
    else
      if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
      if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
    end if;
  end loop;
end $$;

select public.core_harden(t) from unnest(array['public.organizations', 'public.sites', 'public.app_areas', 'public.memberships',
  'public.audit_log', 'public.org_counters']::regclass[]) t;
