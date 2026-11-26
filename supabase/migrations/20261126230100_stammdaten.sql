-- =====================================================================================================
-- ALL I CAN · Stammdaten je Firma: Abteilungen, Lagerorte, Firmen-Einstellungen (ERP-Name, Dokumentarten), Schichten
-- Supabase / PostgreSQL 15+. Spiegel der App-Typen in src/types.ts (Department, StorageLocation, Settings.erpName),
-- Umwandlung Zeile ⇄ App in src/lib/masterDataDb.ts. Fachlogik im Prototyp: src/lib/masterData.ts.
--
-- Grundsätze:
--   · Nichts firmenspezifisch im Code: jede Organisation pflegt ihre eigenen Kürzel und Namen.
--   · Löschen gibt es nicht: active = false. Kürzel sind nach dem Anlegen fest (Verknüpfungen bleiben gültig).
--   · Systemabteilungen (WE, QS) des Prüf-Routings bleiben immer aktiv.
--   · Jede Änderung landet unveränderlich in master_data_log (Zeit, Benutzer, Rechte-Stufe, alt/neu, SHA-256-Kette).
--   · Startwerte kommen aus dem Frontend (DEFAULT_DEPARTMENTS / DEFAULT_LOCATIONS in src/types.ts) über
--     die RPC master_data_init – so gibt es nur eine Quelle für die Standardwerte.
--
-- VORAUSSETZUNG: Migration 20261126230000_core (Firmen, Mitgliedschaften, Rechte-Hilfen, audit_log, core_harden).
-- Rechte: Abteilungen + ERP-Name = Host/Administrator (Verwaltung), Lagerorte = Host/Administrator/QM-Leitung (Prüf-Routing-Matrix),
-- Schichten = Host/Administrator/QM-Leitung, nur über die RPC shifts_save (Paket 3d); Dokumentarten = Host/Administrator/QM-Leitung
-- über die RPC doc_kinds_save (Paket 3e).
-- =====================================================================================================
create extension if not exists pgcrypto;


do $$ begin create type public.storage_kind as enum ('lager', 'hochregal'); exception when duplicate_object then null; end $$;

-- ---------- Abteilungen ----------
create table if not exists public.departments (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  code        text not null check (code ~ '^[A-Z0-9]{1,6}$'),
  name        text not null check (char_length(btrim(name)) between 2 and 80),
  active      boolean not null default true,
  system      boolean not null default false,
  created_at  timestamptz not null default now(),
  created_by  text not null,
  updated_at  timestamptz not null default now(),
  updated_by  text not null,
  unique (org_id, code),
  constraint system_dept_active check (not system or active)
);

-- ---------- Lagerorte ----------
create table if not exists public.storage_locations (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  code           text not null check (code ~ '^[A-Z0-9]{1,6}$'),
  name           text not null check (char_length(btrim(name)) between 2 and 80),
  kind           public.storage_kind not null default 'lager',
  test_prefix    text not null default '' check (char_length(test_prefix) <= 20),   -- + Kategorie-Suffix = Prüflagerplatz
  release_place  text not null check (char_length(btrim(release_place)) between 1 and 40),
  block_place    text not null check (char_length(btrim(block_place)) between 1 and 40),
  dept_code      text not null,                                                      -- bucht um / lagert aus
  active         boolean not null default true,
  created_at     timestamptz not null default now(),
  created_by     text not null,
  updated_at     timestamptz not null default now(),
  updated_by     text not null,
  unique (org_id, code),
  foreign key (org_id, dept_code) references public.departments (org_id, code) on update restrict on delete restrict
);
create index if not exists storage_locations_dept_idx on public.storage_locations (org_id, dept_code);

-- ---------- Firmen-Einstellungen (eine Zeile je Organisation) ----------
create table if not exists public.org_settings (
  org_id      uuid primary key,
  erp_name    text not null default '' check (char_length(erp_name) <= 40),          -- leer = Anzeige „ERP“
  doc_kinds   jsonb not null default '{}',                                           -- Paket 3e, Prüfung unten (doc_kinds_error)
  industry    text check (industry in ('metall', 'kunststoff', 'lebensmittel')),     -- Paket 4a: zuletzt angewendete Branchen-Vorlage
  updated_at  timestamptz not null default now(),
  updated_by  text not null
);

-- ---------- Schichten (Paket 3d) ----------
-- Zeiten in Minuten ab Mitternacht, Raster 15 Minuten; end_min < start_min = über Mitternacht (Zeit danach zählt zum
-- Tag des Schichtbeginns). Die aktiven Schichten einer Organisation decken 24 h lückenlos und ohne Überschneidung ab –
-- das prüft shifts_save für den ganzen Satz (eine Prüfung je Zeile kann die Gesamtabdeckung nicht sehen). Keine Zeilen
-- für eine Organisation = Standardschichten Früh 6–14, Spät 14–22, Nacht 22–6 (DEFAULT_SHIFTS in src/lib/shifts.ts).
-- Die Schicht einer Meldung wird immer aus der Erfassungszeit berechnet (fsk_counts), nicht gespeichert.
create table if not exists public.shifts (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  code        text not null check (code ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(code) <= 30),
  name        text not null check (char_length(btrim(name)) between 1 and 30),
  start_min   integer not null check (start_min between 0 and 1425 and start_min % 15 = 0),
  end_min     integer not null check (end_min between 0 and 1425 and end_min % 15 = 0),
  sort_order  integer not null default 0,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  created_by  text not null,
  updated_at  timestamptz not null default now(),
  updated_by  text not null,
  constraint shifts_not_empty check (start_min <> end_min),
  unique (org_id, code)
);
create unique index if not exists shifts_name_uq on public.shifts (org_id, lower(btrim(name)));

-- ---------- Dokumentarten (Paket 3e) ----------
-- Die 6 Arten (QH, VA, AA, PA, FB, EXT) und ihr Verhalten sind fest. doc_kinds enthält nur Abweichungen vom Standard:
-- {"AA": {"label": "…", "short": "AA", "prefix": "AA-", "digits": 3}, …}. Standard = Bezeichnung wie unten, Kürzel = Schlüssel,
-- Präfix = Schlüssel + „-“, 3 Stellen (DOK_KIND_LABEL / defaultCfg im Frontend – bei Änderung dort auch hier anpassen).
-- Ein neues Nummernformat gilt nur für neue Nummern; der Zähler je Art läuft weiter. Das Kürzel ist fest, sobald ein
-- Dokument der Art existiert – das prüft vorerst das Frontend (src/lib/dokKinds.ts), in der Datenbank erst mit der
-- Dokumententabelle (AP 1).
alter table public.org_settings add column if not exists doc_kinds jsonb not null default '{}';
-- Paket 4a: zuletzt angewendete Branchen-Vorlage (gesetzt von template_apply in Migration auswahllisten)
alter table public.org_settings add column if not exists industry text;
alter table public.org_settings drop constraint if exists org_settings_industry_check;
alter table public.org_settings add constraint org_settings_industry_check check (industry in ('metall', 'kunststoff', 'lebensmittel'));

-- Wirksame Werte je Art (Standard + Abweichung)
create or replace function public.doc_kinds_effective(p jsonb) returns table (kind text, label text, short text, prefix text, digits int)
language sql immutable set search_path = public as $$
  select d.kind,
         coalesce(p->d.kind->>'label', d.label),
         coalesce(p->d.kind->>'short', d.kind),
         coalesce(p->d.kind->>'prefix', d.kind || '-'),
         coalesce((p->d.kind->>'digits')::int, 3)
  from (values ('QH', 'QM-Handbuch / Politik', 1), ('VA', 'Verfahrensanweisung', 2), ('AA', 'Arbeitsanweisung', 3),
               ('PA', 'Prüfanweisung', 4), ('FB', 'Formblatt / Vorlage', 5), ('EXT', 'Externes Dokument', 6)) d(kind, label, ord)
  order by d.ord
$$;

-- NULL = gültig, sonst der erste Fehler (wie kindProblems im Frontend)
create or replace function public.doc_kinds_error(p jsonb) returns text
language plpgsql immutable set search_path = public as $$
declare k text; v jsonb; r record; dup text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return 'Dokumentarten als Objekt je Art angeben'; end if;
  for k, v in select * from jsonb_each(p) loop
    if k not in ('QH', 'VA', 'AA', 'PA', 'FB', 'EXT') then return 'Unbekannte Dokumentart ' || k; end if;
    if jsonb_typeof(v) <> 'object' then return k || ': Einstellungen als Objekt angeben'; end if;
    if exists (select 1 from jsonb_object_keys(v) x where x not in ('label', 'short', 'prefix', 'digits')) then return k || ': unbekanntes Feld'; end if;
    if v ? 'digits' and jsonb_typeof(v->'digits') <> 'number' then return k || ': Stellen als Zahl angeben'; end if;
  end loop;
  for r in select * from public.doc_kinds_effective(p) loop
    if char_length(btrim(coalesce(r.label, ''))) not between 1 and 40 then return r.kind || ': Bezeichnung 1–40 Zeichen'; end if;
    if r.short !~ '^[A-Z0-9]{1,6}$' then return r.kind || ': Kürzel nur 1–6 Großbuchstaben oder Ziffern'; end if;
    if r.prefix !~ '^[A-Z0-9][A-Z0-9./-]{0,11}$' then return r.kind || ': Präfix 1–12 Zeichen (A–Z, 0–9, - / .)'; end if;
    if r.digits not between 2 and 6 then return r.kind || ': Stellen 2–6'; end if;
  end loop;
  select string_agg(x, ', ') into dup from (
    select 'Bezeichnung „' || min(label) || '“' as x from public.doc_kinds_effective(p) group by lower(btrim(label)) having count(*) > 1
    union all select 'Kürzel „' || min(short) || '“' from public.doc_kinds_effective(p) group by short having count(*) > 1
    union all select 'Präfix „' || min(prefix) || '“' from public.doc_kinds_effective(p) group by prefix having count(*) > 1
    union all select 'Präfix „' || b.prefix || '“ beginnt wie eine Nummer von „' || a.prefix || '“'
      from public.doc_kinds_effective(p) a join public.doc_kinds_effective(p) b on a.kind <> b.kind and a.prefix <> b.prefix
      where b.prefix like a.prefix || '%' and substr(b.prefix, char_length(a.prefix) + 1, 1) ~ '[0-9]'
  ) q;
  if dup is not null then return 'Doppelt bzw. verwechselbar: ' || dup; end if;
  return null;
end $$;
alter table public.org_settings drop constraint if exists org_settings_doc_kinds_check;
alter table public.org_settings add constraint org_settings_doc_kinds_check check (public.doc_kinds_error(doc_kinds) is null);

-- ---------- Änderungsprotokoll (nur anhängen, SHA-256-Kette je Organisation) ----------
create table if not exists public.master_data_log (
  id          bigint generated always as identity primary key,
  org_id      uuid not null,
  at          timestamptz not null default now(),
  by_name     text not null,
  by_user     uuid,
  by_level    text,
  entity      text not null,                     -- 'department' | 'location' | 'settings' | 'picklist' | 'product_group' | 'product' | 'variant' | 'shift' (Prüfung unten)
  entity_key  text not null,                     -- Kürzel, 'settings' bzw. '<liste>/<eintrag>'
  action      text not null check (action in ('insert', 'update')),
  old_data    jsonb,
  new_data    jsonb not null,
  prev_hash   text,
  hash        text not null check (hash ~ '^[0-9a-f]{64}$')
);
create index if not exists master_data_log_org_idx on public.master_data_log (org_id, id);
alter table public.master_data_log drop constraint if exists master_data_log_entity_check;
alter table public.master_data_log add constraint master_data_log_entity_check check (entity in ('department', 'location', 'settings', 'picklist', 'product_group', 'product', 'variant', 'shift'));

create or replace function public.master_data_log_immutable() returns trigger language plpgsql as $$
begin raise exception 'Das Änderungsprotokoll der Stammdaten ist unveränderlich'; end $$;
drop trigger if exists master_data_log_immutable on public.master_data_log;
create trigger master_data_log_immutable before update or delete on public.master_data_log for each row execute function public.master_data_log_immutable();

-- =====================================================================================================
-- Trigger: Kürzel fest, Systemabteilungen aktiv, mindestens ein aktiver Lagerort, Zeitstempel, Protokoll
-- =====================================================================================================
create or replace function public.master_data_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    if new.org_id <> old.org_id or new.code <> old.code then raise exception 'Kürzel und Organisation sind nach dem Anlegen fest'; end if;
    new.created_at := old.created_at; new.created_by := old.created_by;
  end if;
  new.updated_at := now();
  -- Feldzugriff über jsonb, weil die Funktion für zwei Tabellen mit unterschiedlichen Spalten dient
  if tg_table_name = 'departments' and tg_op = 'UPDATE' and coalesce((to_jsonb(old)->>'system')::boolean, false) and not coalesce((to_jsonb(new)->>'system')::boolean, false) then
    raise exception 'Systemabteilung % bleibt Systemabteilung', old.code;
  end if;
  if tg_table_name = 'departments' and coalesce((to_jsonb(new)->>'system')::boolean, false) and not coalesce((to_jsonb(new)->>'active')::boolean, true) then
    raise exception '% ist eine Systemabteilung des Prüf-Routings und bleibt aktiv', new.code;
  end if;
  return new;
end $$;
drop trigger if exists departments_guard on public.departments;
create trigger departments_guard before insert or update on public.departments for each row execute function public.master_data_guard();
drop trigger if exists storage_locations_guard on public.storage_locations;
create trigger storage_locations_guard before insert or update on public.storage_locations for each row execute function public.master_data_guard();

-- Abteilung deaktivieren nur, wenn kein aktiver Lagerort sie zum Umbuchen nutzt
create or replace function public.departments_in_use() returns trigger language plpgsql as $$
begin
  if old.active and not new.active and exists (select 1 from public.storage_locations l where l.org_id = new.org_id and l.dept_code = new.code and l.active) then
    raise exception 'Abteilung % bucht noch an einem aktiven Lagerort um – dort zuerst eine andere Abteilung wählen', new.code;
  end if;
  return new;
end $$;
drop trigger if exists departments_in_use on public.departments;
create trigger departments_in_use before update of active on public.departments for each row execute function public.departments_in_use();

-- Mindestens ein aktiver Lagerort; umbuchende Abteilung muss aktiv sein
create or replace function public.storage_locations_check() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from public.departments d where d.org_id = new.org_id and d.code = new.dept_code and d.active) then
    raise exception 'Abteilung % ist nicht aktiv', new.dept_code;
  end if;
  if tg_op = 'UPDATE' and old.active and not new.active
     and not exists (select 1 from public.storage_locations l where l.org_id = new.org_id and l.active and l.id <> new.id) then
    raise exception 'Mindestens ein Lagerort muss aktiv bleiben';
  end if;
  return new;
end $$;
drop trigger if exists storage_locations_check on public.storage_locations;
create trigger storage_locations_check before insert or update on public.storage_locations for each row execute function public.storage_locations_check();

create or replace function public.org_settings_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists org_settings_touch on public.org_settings;
create trigger org_settings_touch before insert or update on public.org_settings for each row execute function public.org_settings_touch();

-- Protokoll: schreibt jede fachliche Änderung mit Benutzer, Rechte-Stufe und Prüfsumme (verkettet je Organisation)
create or replace function public.master_data_audit() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_entity text := case tg_table_name when 'departments' then 'department' when 'storage_locations' then 'location' when 'picklist_items' then 'picklist'
                       when 'product_groups' then 'product_group' when 'products' then 'product' when 'product_variants' then 'variant' when 'shifts' then 'shift' else 'settings' end;
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) - array['updated_at','updated_by','created_at','created_by'] end;
  v_new jsonb := to_jsonb(new) - array['updated_at','updated_by','created_at','created_by'];
  v_prev text; v_at timestamptz := now();
begin
  if tg_op = 'UPDATE' and v_old = v_new then return new; end if;            -- nichts Fachliches geändert
  perform pg_advisory_xact_lock(hashtext('master_data_log:' || new.org_id::text));
  select l.hash into v_prev from public.master_data_log l where l.org_id = new.org_id order by l.id desc limit 1;
  insert into public.master_data_log (org_id, at, by_name, by_user, by_level, entity, entity_key, action, old_data, new_data, prev_hash, hash)
  values (new.org_id, v_at, new.updated_by, auth.uid(), public.org_level(new.org_id), v_entity,
          coalesce(to_jsonb(new)->>'code', (to_jsonb(new)->>'list_key') || '/' || (to_jsonb(new)->>'item_key'), to_jsonb(new)->>'variant_key', to_jsonb(new)->>'product_key', 'settings'), lower(tg_op), v_old, v_new, v_prev,
          encode(digest(concat_ws('|', coalesce(v_prev, ''), new.org_id::text, v_at::text, new.updated_by, v_entity, coalesce(v_old::text, ''), v_new::text), 'sha256'), 'hex'));
  return new;
end $$;
drop trigger if exists departments_audit on public.departments;
create trigger departments_audit after insert or update on public.departments for each row execute function public.master_data_audit();
drop trigger if exists storage_locations_audit on public.storage_locations;
create trigger storage_locations_audit after insert or update on public.storage_locations for each row execute function public.master_data_audit();
drop trigger if exists org_settings_audit on public.org_settings;
create trigger org_settings_audit after insert or update on public.org_settings for each row execute function public.master_data_audit();
drop trigger if exists shifts_guard on public.shifts;
create trigger shifts_guard before insert or update on public.shifts for each row execute function public.master_data_guard();
drop trigger if exists shifts_audit on public.shifts;
create trigger shifts_audit after insert or update on public.shifts for each row execute function public.master_data_audit();

-- =====================================================================================================
-- RPC: Startwerte für eine neue Organisation (nur wenn noch leer). Werte kommen aus dem Frontend (eine Quelle).
-- p_departments = [{code,name,system}], p_locations = [{code,name,kind,testPrefix,releasePlace,blockPlace,dept}]
-- =====================================================================================================
create or replace function public.master_data_init(p_org uuid, p_departments jsonb, p_locations jsonb, p_by_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d jsonb; l jsonb; n_d int := 0; n_l int := 0;
begin
  if not public.can_admin(p_org) then raise exception 'Stammdaten anlegen darf nur Host oder Administrator'; end if;
  if char_length(btrim(coalesce(p_by_name, ''))) < 2 then raise exception 'Name der handelnden Person fehlt'; end if;
  if exists (select 1 from public.departments where org_id = p_org) then
    return jsonb_build_object('departments', 0, 'locations', 0, 'skipped', true);
  end if;
  if not exists (select 1 from jsonb_array_elements(p_departments) x where x->>'code' = 'WE')
     or not exists (select 1 from jsonb_array_elements(p_departments) x where x->>'code' = 'QS') then
    raise exception 'Startwerte ohne Systemabteilungen WE und QS';
  end if;
  for d in select * from jsonb_array_elements(p_departments) loop
    insert into public.departments (org_id, code, name, system, created_by, updated_by)
    values (p_org, upper(btrim(d->>'code')), btrim(d->>'name'), coalesce((d->>'system')::boolean, false) or upper(d->>'code') in ('WE', 'QS'), p_by_name, p_by_name);
    n_d := n_d + 1;
  end loop;
  for l in select * from jsonb_array_elements(coalesce(p_locations, '[]')) loop
    insert into public.storage_locations (org_id, code, name, kind, test_prefix, release_place, block_place, dept_code, created_by, updated_by)
    values (p_org, upper(btrim(l->>'code')), btrim(l->>'name'), coalesce(l->>'kind', 'lager')::public.storage_kind, coalesce(l->>'testPrefix', ''),
            btrim(l->>'releasePlace'), btrim(l->>'blockPlace'), upper(btrim(l->>'dept')), p_by_name, p_by_name);
    n_l := n_l + 1;
  end loop;
  if n_l = 0 then raise exception 'Mindestens ein Lagerort ist nötig'; end if;
  insert into public.org_settings (org_id, erp_name, updated_by) values (p_org, '', p_by_name) on conflict (org_id) do nothing;
  return jsonb_build_object('departments', n_d, 'locations', n_l, 'skipped', false);
end $$;

revoke all on function public.master_data_init(uuid, jsonb, jsonb, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.master_data_init(uuid, jsonb, jsonb, text) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function public.master_data_init(uuid, jsonb, jsonb, text) to authenticated; end if;
end $$;

-- =====================================================================================================
-- Schichten: Prüfung der 24-h-Abdeckung und Speichern des ganzen Satzes (Paket 3d)
-- =====================================================================================================
-- Liefert NULL, wenn die aktiven Schichten 24 h genau einmal abdecken – sonst den ersten Fehler (wie shiftProblems im Frontend)
create or replace function public.shifts_coverage_error(p_org uuid) returns text
language sql stable set search_path = public as $$
  with a as (select * from public.shifts where org_id = p_org and active),
  slots as (
    select g.m, count(a.id) as n, string_agg(a.name, ', ' order by a.sort_order) as names
    from generate_series(0, 1425, 15) g(m)
    left join a on (case when a.start_min < a.end_min then g.m >= a.start_min and g.m < a.end_min else g.m >= a.start_min or g.m < a.end_min end)
    group by g.m
  )
  select case
    when (select count(*) from a) = 0 then 'Mindestens eine Schicht muss aktiv sein'
    when (select count(*) from a) > 4 then 'Höchstens 4 aktive Schichten'
    else (select case when s.n = 0 then 'Lücke ab ' || to_char(make_time(s.m / 60, s.m % 60, 0), 'HH24:MI') || ' – keine Schicht'
                      else 'Überschneidung ab ' || to_char(make_time(s.m / 60, s.m % 60, 0), 'HH24:MI') || ' (' || s.names || ')' end
          from slots s where s.n <> 1 order by s.m limit 1)
  end
$$;

-- Speichert den ganzen Satz in einem Schritt: p_shifts = [{code,name,start,end,active}] in Anzeigereihenfolge.
-- Nichts wird gelöscht: bisherige Codes müssen enthalten sein (sonst Fehler), neue Codes werden angelegt.
-- Ist die Abdeckung danach nicht genau 24 h, wird alles zurückgerollt.
create or replace function public.shifts_save(p_org uuid, p_shifts jsonb, p_by_name text)
returns integer language plpgsql security definer set search_path = public as $$
declare x jsonb; i int := 0; v_err text; v_missing text;
begin
  if not public.can_approve(p_org) then raise exception 'Schichten pflegen dürfen Host, Administrator und QM-Leitung'; end if;
  if char_length(btrim(coalesce(p_by_name, ''))) < 2 then raise exception 'Name der handelnden Person fehlt'; end if;
  if jsonb_typeof(p_shifts) <> 'array' then raise exception 'Schichten als Liste übergeben'; end if;
  perform pg_advisory_xact_lock(hashtext('shifts:' || p_org::text));
  select string_agg(s.code, ', ') into v_missing from public.shifts s
  where s.org_id = p_org and not exists (select 1 from jsonb_array_elements(p_shifts) e where e->>'code' = s.code);
  if v_missing is not null then raise exception 'Schichten werden nicht gelöscht, nur deaktiviert (fehlt: %)', v_missing; end if;
  for x in select * from jsonb_array_elements(p_shifts) loop
    insert into public.shifts as s (org_id, code, name, start_min, end_min, sort_order, active, created_by, updated_by)
    values (p_org, x->>'code', btrim(x->>'name'), (x->>'start')::int, (x->>'end')::int, i, coalesce((x->>'active')::boolean, true), p_by_name, p_by_name)
    on conflict (org_id, code) do update set name = excluded.name, start_min = excluded.start_min, end_min = excluded.end_min,
      sort_order = excluded.sort_order, active = excluded.active, updated_by = excluded.updated_by
      where (s.name, s.start_min, s.end_min, s.sort_order, s.active) is distinct from (excluded.name, excluded.start_min, excluded.end_min, excluded.sort_order, excluded.active);
    i := i + 1;
  end loop;
  v_err := public.shifts_coverage_error(p_org);
  if v_err is not null then raise exception 'Schichten ungültig: %', v_err; end if;
  return i;
end $$;

revoke all on function public.shifts_save(uuid, jsonb, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.shifts_save(uuid, jsonb, text) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function public.shifts_save(uuid, jsonb, text) to authenticated; end if;
end $$;

-- =====================================================================================================
-- Dokumentarten speichern (Paket 3e): Host, Administrator, QM-Leitung. Protokoll über master_data_audit ('settings').
-- p_kinds = alle Abweichungen vom Standard (ersetzt den bisherigen Stand). Kürzel/Präfix werden großgeschrieben.
-- =====================================================================================================
create or replace function public.doc_kinds_save(p_org uuid, p_kinds jsonb, p_by_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb; v_err text;
begin
  if not public.can_approve(p_org) then raise exception 'Dokumentarten pflegen dürfen Host, Administrator und QM-Leitung'; end if;
  if char_length(btrim(coalesce(p_by_name, ''))) < 2 then raise exception 'Name der handelnden Person fehlt'; end if;
  if p_kinds is null or jsonb_typeof(p_kinds) <> 'object' then raise exception 'Dokumentarten als Objekt je Art angeben'; end if;
  select coalesce(jsonb_object_agg(e.key,
           e.value || jsonb_strip_nulls(jsonb_build_object('label', btrim(e.value->>'label'), 'short', upper(btrim(e.value->>'short')), 'prefix', upper(btrim(e.value->>'prefix'))))), '{}')
    into v from jsonb_each(p_kinds) e where jsonb_typeof(e.value) = 'object';
  if (select count(*) from jsonb_each(p_kinds)) <> (select count(*) from jsonb_each(v)) then raise exception 'Dokumentarten ungültig: Einstellungen als Objekt angeben'; end if;
  v_err := public.doc_kinds_error(v);
  if v_err is not null then raise exception 'Dokumentarten ungültig: %', v_err; end if;
  insert into public.org_settings (org_id, erp_name, doc_kinds, updated_by) values (p_org, '', v, p_by_name)
  on conflict (org_id) do update set doc_kinds = excluded.doc_kinds, updated_by = excluded.updated_by
  where public.org_settings.doc_kinds is distinct from excluded.doc_kinds;
  return v;
end $$;

revoke all on function public.doc_kinds_save(uuid, jsonb, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.doc_kinds_save(uuid, jsonb, text) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function public.doc_kinds_save(uuid, jsonb, text) to authenticated; end if;
end $$;

-- =====================================================================================================
-- Row Level Security: alle Mitglieder lesen, Verwaltung schreibt Abteilungen/ERP-Name, QM-Leitung+ die Lagerorte, niemand löscht.
-- =====================================================================================================
alter table public.departments enable row level security;
alter table public.storage_locations enable row level security;
alter table public.org_settings enable row level security;
alter table public.master_data_log enable row level security;
alter table public.shifts enable row level security;

drop policy if exists dep_select on public.departments;        create policy dep_select on public.departments for select using (public.is_member(org_id));
drop policy if exists dep_insert on public.departments;        create policy dep_insert on public.departments for insert with check (public.can_admin(org_id) and not system);
drop policy if exists dep_update on public.departments;        create policy dep_update on public.departments for update using (public.can_admin(org_id)) with check (public.can_admin(org_id));
drop policy if exists loc_select on public.storage_locations;  create policy loc_select on public.storage_locations for select using (public.is_member(org_id));
drop policy if exists loc_insert on public.storage_locations;  create policy loc_insert on public.storage_locations for insert with check (public.can_approve(org_id));
drop policy if exists loc_update on public.storage_locations;  create policy loc_update on public.storage_locations for update using (public.can_approve(org_id)) with check (public.can_approve(org_id));
drop policy if exists set_select on public.org_settings;       create policy set_select on public.org_settings for select using (public.is_member(org_id));
drop policy if exists set_insert on public.org_settings;       create policy set_insert on public.org_settings for insert with check (public.can_admin(org_id));
drop policy if exists set_update on public.org_settings;       create policy set_update on public.org_settings for update using (public.can_admin(org_id)) with check (public.can_admin(org_id));
drop policy if exists mdl_select on public.master_data_log;    create policy mdl_select on public.master_data_log for select using (public.can_approve(org_id));
-- master_data_log: keine INSERT-Policy → nur über den Trigger master_data_audit (security definer)
drop policy if exists sh_select on public.shifts;             create policy sh_select on public.shifts for select using (public.is_member(org_id));
-- shifts: keine INSERT-/UPDATE-Policy → nur über shifts_save (security definer, prüft die 24-h-Abdeckung)

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.departments, public.storage_locations, public.org_settings, public.master_data_log, public.shifts from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select, insert, update on public.departments, public.storage_locations, public.org_settings to authenticated;
    grant select on public.master_data_log to authenticated;
    revoke delete on public.departments, public.storage_locations, public.org_settings, public.master_data_log from authenticated;
    revoke insert, update on public.master_data_log from authenticated;
    grant select on public.shifts to authenticated;
    revoke insert, update, delete on public.shifts from authenticated;
  end if;
end $$;

-- =====================================================================================================
-- AP 1a: Firmen-Einstellungen um Zeitzone, Firmendaten und Sicherheitsregeln erweitert
-- Firmenname = organizations.name (eine Quelle), Standort-Anschrift = sites.address; hier nur Anschrift der Firma und Claim.
-- security: Firmen-Regeln für neue Passwörter und Abmelden bei Inaktivität (SecurityPolicy in src/types.ts ohne
-- maxFailed/lockMin – Sperre nach Fehlversuchen übernimmt Supabase Auth). Ändern nur durch den Host.
-- =====================================================================================================
alter table public.org_settings add column if not exists timezone text not null default 'Europe/Vienna';
alter table public.org_settings add column if not exists company_address text not null default '';
alter table public.org_settings add column if not exists claim text not null default 'Alles im Blick. Alles geprüft. Alles verbessert.';
alter table public.org_settings add column if not exists security jsonb not null default '{"minPw": 8, "sessionMin": 60, "requireMixed": true}';
alter table public.org_settings drop constraint if exists org_settings_company_check;
alter table public.org_settings add constraint org_settings_company_check check (char_length(company_address) <= 300 and char_length(claim) <= 120);

-- NULL = gültig, sonst der erste Fehler
create or replace function public.security_error(p jsonb) returns text
language plpgsql immutable as $$
begin
  if p is null or jsonb_typeof(p) <> 'object' then return 'Sicherheitsregeln als Objekt angeben'; end if;
  if exists (select 1 from jsonb_object_keys(p) k where k not in ('minPw', 'sessionMin', 'requireMixed')) then return 'Unbekanntes Feld in den Sicherheitsregeln'; end if;
  if jsonb_typeof(p->'minPw') <> 'number' or (p->>'minPw')::numeric not between 8 and 64 or (p->>'minPw')::numeric % 1 <> 0 then return 'Mindestlänge Passwort: ganze Zahl 8–64'; end if;
  if jsonb_typeof(p->'sessionMin') <> 'number' or (p->>'sessionMin')::numeric not between 5 and 720 or (p->>'sessionMin')::numeric % 1 <> 0 then return 'Abmelden nach Inaktivität: ganze Zahl 5–720 Minuten'; end if;
  if jsonb_typeof(p->'requireMixed') <> 'boolean' then return 'Groß-/Kleinbuchstaben und Ziffer: ja oder nein'; end if;
  return null;
end $$;
alter table public.org_settings drop constraint if exists org_settings_security_check;
alter table public.org_settings add constraint org_settings_security_check check (public.security_error(security) is null);

-- Zeitzone muss PostgreSQL bekannt sein (Prüfung per Trigger, weil der Katalog sich ändern kann); Sicherheitsregeln nur Host
create or replace function public.org_settings_check() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from pg_timezone_names where name = new.timezone) then raise exception 'Unbekannte Zeitzone %', new.timezone; end if;
  if tg_op = 'UPDATE' and new.security is distinct from old.security and not (public.is_host(new.org_id) or public.is_operator()) then
    raise exception 'Sicherheitsregeln ändert nur der Host';
  end if;
  return new;
end $$;
drop trigger if exists org_settings_check on public.org_settings;
create trigger org_settings_check before insert or update on public.org_settings for each row execute function public.org_settings_check();

-- Zeitzone der Firma (ohne Einstellung Europe/Vienna) – für Tages- und Schichtgrenzen in Auswertungen
create or replace function public.org_timezone(p_org uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select s.timezone from public.org_settings s where s.org_id = p_org), 'Europe/Vienna')
$$;
revoke all on function public.org_timezone(uuid) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function public.org_timezone(uuid) to authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function public.org_timezone(uuid) to service_role; end if;
end $$;

-- Abteilung einer Mitgliedschaft muss es geben (Kürzel aus departments)
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'memberships_dept_fk') then
    alter table public.memberships add constraint memberships_dept_fk foreign key (org_id, dept_code)
      references public.departments (org_id, code) on update restrict on delete restrict;
  end if;
end $$;

-- Gemeinsame Anzeige: zentraler Audit-Trail + Änderungsprotokoll der Stammdaten (beide unverändert gespeichert).
-- security_invoker: es gelten die Policies beider Tabellen; zusätzlich nur Einträge zu Bereichen, die man öffnen darf.
create or replace view public.audit_trail_v with (security_invoker = true) as
select 'audit'::text as source, l.id, l.org_id, l.site_id, l.at, l.by_user, l.by_name, l.by_level, l.entity_type, l.entity_id, l.ref,
       l.action, l.changes, l.text, l.hash
from public.audit_log l
union all
select 'stammdaten'::text, m.id, m.org_id, null::uuid, m.at, m.by_user, m.by_name, m.by_level, m.entity, m.entity_key, m.entity_key,
       m.action, jsonb_build_object('old', m.old_data, 'new', m.new_data),
       case m.action when 'insert' then 'Stammdaten angelegt' else 'Stammdaten geändert' end, m.hash
from public.master_data_log m
where public.audit_visible(m.org_id, m.entity);
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.audit_trail_v from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant select on public.audit_trail_v to authenticated; end if;
end $$;

-- ---------- Härtung (AP 1a): kein DELETE/TRUNCATE für App-Rollen, Fremdschlüssel org_id → organizations ----------
select public.core_harden(t) from unnest(array['public.departments', 'public.storage_locations', 'public.org_settings', 'public.shifts', 'public.master_data_log']::regclass[]) t;
