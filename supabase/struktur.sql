-- =====================================================================================================
-- ALL I CAN · Prozesslandkarte & Organigramm (ISO 9001 4.4 Prozesse, 5.3 Rollen/Verantwortung)
-- Supabase / PostgreSQL 15+. Spiegel der App-Typen in src/types.ts, Umwandlung in src/lib/mapDb.ts.
--
-- Die Diagramme werden nie gespeichert – nur die Daten. Landkarte und Organigramm rechnet das Frontend (src/lib/mapLogic.ts).
-- Löschen gibt es nicht: active = false (Historie bleibt). Freigaben sind unveränderlich (nur anhängen, nur per RPC).
--
-- ANNAHME wie in supabase/assets.sql: Tabelle public.memberships (user_id, org_id, level, active) mit den Stufen der App
-- ('host','admin','leitung','bearbeiter','melder','leser'). Hilfsfunktionen sind identisch mit schulungen.sql (create or replace).
-- =====================================================================================================
create extension if not exists pgcrypto;

create or replace function public.org_level(p_org uuid) returns text
language sql stable security definer set search_path = public as $$
  select m.level from public.memberships m where m.user_id = auth.uid() and m.org_id = p_org and m.active limit 1
$$;
create or replace function public.is_member(p_org uuid) returns boolean language sql stable as $$ select public.org_level(p_org) is not null $$;
create or replace function public.can_edit(p_org uuid) returns boolean language sql stable as $$ select coalesce(public.org_level(p_org) in ('host','admin','leitung','bearbeiter'), false) $$;
create or replace function public.can_approve(p_org uuid) returns boolean language sql stable as $$ select coalesce(public.org_level(p_org) in ('host','admin','leitung'), false) $$;

do $$ begin create type public.map_proc_type as enum ('fuehrung', 'kern', 'unterstuetzung'); exception when duplicate_object then null; end $$;

-- ---------- Abteilungen ----------
create table if not exists public.org_units (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  name        text not null check (char_length(btrim(name)) >= 2),
  short       text not null default '' check (char_length(short) <= 6),
  parent_id   uuid references public.org_units(id) on delete restrict,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  created_by  text not null,
  constraint unit_not_own_parent check (parent_id is null or parent_id <> id)
);
create unique index if not exists org_units_name_uq on public.org_units (org_id, lower(name)) where active;

-- ---------- Rollen / Stellen ----------
create table if not exists public.org_roles (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  title       text not null check (char_length(btrim(title)) >= 2),
  unit_id     uuid references public.org_units(id) on delete restrict,
  reports_to  uuid references public.org_roles(id) on delete restrict,
  holder      text not null default '',            -- leer = unbesetzt
  deputy      text not null default '',
  staff       boolean not null default false,      -- Stabsstelle
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  created_by  text not null,
  constraint role_not_own_boss check (reports_to is null or reports_to <> id),
  constraint staff_needs_boss check (not staff or reports_to is not null),
  constraint deputy_differs check (holder = '' or deputy = '' or lower(btrim(holder)) <> lower(btrim(deputy)))
);
create index if not exists org_roles_boss_idx on public.org_roles (reports_to);

-- Kein Kreis im Organigramm (A berichtet an B, B an A …)
create or replace function public.org_roles_no_cycle() returns trigger language plpgsql as $$
begin
  if new.reports_to is null then return new; end if;
  if exists (
    with recursive up as (
      select r.id, r.reports_to, 1 as depth from public.org_roles r where r.id = new.reports_to
      union all
      select r.id, r.reports_to, up.depth + 1 from public.org_roles r join up on r.id = up.reports_to where up.depth < 100
    ) select 1 from up where up.id = new.id
  ) then raise exception 'Organigramm: Die vorgesetzte Rolle ist eine unterstellte Rolle (Kreis)'; end if;
  return new;
end $$;
drop trigger if exists org_roles_no_cycle on public.org_roles;
create trigger org_roles_no_cycle before insert or update of reports_to on public.org_roles for each row execute function public.org_roles_no_cycle();

-- ---------- Prozesse der Landkarte ----------
create table if not exists public.map_processes (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  name           text not null check (char_length(btrim(name)) >= 3),
  type           public.map_proc_type not null,
  sort_order     integer not null default 0,           -- links → rechts innerhalb der Art; Nummer F1/K1/U1 rechnet das Frontend
  owner_role_id  uuid references public.org_roles(id) on delete restrict,
  purpose        text not null default '',
  input          text not null default '',
  output         text not null default '',
  kpi            text not null default '',
  doc_ids        uuid[] not null default '{}',         -- gelenkte Dokumente (Drill-down)
  locations      text[] not null default '{}',         -- Fehlerorte der Fehleraufnahme
  teams          text[] not null default '{}',         -- Produktionsteams (Prüfkarten, Anlagen, Mitarbeitende)
  audit_areas    text[] not null default '{}',         -- Fragen-Bereiche des Systemaudit-Katalogs (Paket 3c, feste Liste)
  active         boolean not null default true,
  created_at     timestamptz not null default now(),
  created_by     text not null
);
-- Paket 3c: Jeder Prozess ist selbst Auditprozess (Audits verweisen per process_id). Das alte Textfeld audit_process
-- (feste Liste im Katalog) wird einmalig in Fragen-Bereiche übernommen und entfällt. Wiederholbar.
alter table public.map_processes add column if not exists audit_areas text[] not null default '{}';
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'map_processes' and column_name = 'audit_process') then
    update public.map_processes set audit_areas = case
      when audit_process in ('Geschäftsleitung', 'Qualitätsmanagement', 'Vertrieb / Auftragsabwicklung', 'Entwicklung / Konstruktion', 'Einkauf', 'Wareneingang', 'Produktion', 'Instandhaltung', 'Logistik / Versand', 'Personal') then array[audit_process]
      when audit_process = 'Reklamationsmanagement' then array['Qualitätsmanagement']
      when audit_process in ('Zuschnitt / Sägen', 'Stanzerei', 'Beschichtung / Lackierung', 'Montage', 'Endkontrolle') then array['Produktion']
      else '{}'::text[] end
    where audit_areas = '{}';
    alter table public.map_processes drop column audit_process;
  end if;
end $$;
alter table public.map_processes drop constraint if exists map_processes_audit_areas_check;
alter table public.map_processes add constraint map_processes_audit_areas_check check (audit_areas <@ array['Geschäftsleitung', 'Qualitätsmanagement', 'Vertrieb / Auftragsabwicklung', 'Entwicklung / Konstruktion', 'Einkauf', 'Wareneingang', 'Produktion', 'Instandhaltung', 'Logistik / Versand', 'Personal']::text[]);
create unique index if not exists map_processes_name_uq on public.map_processes (org_id, lower(name)) where active;
create index if not exists map_processes_lane_idx on public.map_processes (org_id, type, sort_order) where active;

-- ---------- Freigaben (nur anhängen) ----------
create table if not exists public.map_releases (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null,
  version    integer not null check (version > 0),
  at         timestamptz not null default now(),
  by_name    text not null,
  by_user    uuid,
  hash       text not null check (hash ~ '^[0-9a-f]{64}$'),
  note       text not null check (char_length(btrim(note)) >= 10),
  processes  integer not null,
  roles      integer not null,
  snapshot   jsonb not null,                           -- eingefrorener Stand (für Nachweis und spätere Anzeige)
  unique (org_id, version)
);
create or replace function public.map_releases_immutable() returns trigger language plpgsql as $$
begin raise exception 'Freigaben sind unveränderlich'; end $$;
drop trigger if exists map_releases_immutable on public.map_releases;
create trigger map_releases_immutable before update or delete on public.map_releases for each row execute function public.map_releases_immutable();

-- =====================================================================================================
-- Kanonischer Stand (sortiert, ohne Zeitstempel) → Prüfsumme. Ändert sich bei jeder fachlichen Änderung.
-- =====================================================================================================
create or replace function public.map_structure_json(p_org uuid) returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'processes', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'type', p.type, 'order', p.sort_order, 'owner', p.owner_role_id, 'purpose', p.purpose, 'input', p.input, 'output', p.output, 'kpi', p.kpi) order by p.type, p.sort_order, p.id) from public.map_processes p where p.org_id = p_org and p.active), '[]'::jsonb),
    'roles', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'unit', r.unit_id, 'reportsTo', r.reports_to, 'holder', r.holder, 'deputy', r.deputy, 'staff', r.staff) order by r.id) from public.org_roles r where r.org_id = p_org and r.active), '[]'::jsonb),
    'units', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name, 'short', u.short, 'parent', u.parent_id) order by u.id) from public.org_units u where u.org_id = p_org and u.active), '[]'::jsonb)
  )
$$;
create or replace function public.map_structure_hash(p_org uuid) returns text
language sql stable security invoker set search_path = public, extensions as $$ select encode(digest(public.map_structure_json(p_org)::text, 'sha256'), 'hex') $$;

-- Zustand: keine Freigabe / geändert / aktuell (für Kopf-Ampel und Ausdruck „ENTWURF“)
create or replace view public.map_state with (security_invoker = true) as
select o.org_id, r.version, r.at, r.by_name, r.hash as released_hash, public.map_structure_hash(o.org_id) as current_hash,
  case when r.id is null then 'keine' when r.hash = public.map_structure_hash(o.org_id) then 'aktuell' else 'geaendert' end as state
from (select distinct org_id from public.map_processes) o
left join lateral (select * from public.map_releases x where x.org_id = o.org_id order by x.version desc limit 1) r on true;

-- =====================================================================================================
-- RPC: Freigabe durch die QM-Leitung – sperrt bei Prozessen ohne Verantwortung oder leerer Bahn
-- =====================================================================================================
create or replace function public.map_release(p_org uuid, p_note text, p_by_name text)
returns public.map_releases language plpgsql security definer set search_path = public, extensions as $$
declare v_rel public.map_releases; v_json jsonb; v_missing text;
begin
  if not public.can_approve(p_org) then raise exception 'Freigeben darf nur die QM-Leitung'; end if;
  if char_length(btrim(coalesce(p_note, ''))) < 10 then raise exception 'Bitte beschreiben, was sich geändert hat (mind. 10 Zeichen)'; end if;
  select string_agg(p.name, ', ') into v_missing from public.map_processes p
   where p.org_id = p_org and p.active and not exists (select 1 from public.org_roles r where r.id = p.owner_role_id and r.active);
  if v_missing is not null then raise exception 'Freigabe gesperrt – ohne Prozessverantwortung: %', v_missing; end if;
  if (select count(distinct type) from public.map_processes where org_id = p_org and active) < 3 then
    raise exception 'Freigabe gesperrt – Führungs-, Kern- und Unterstützungsprozesse müssen vorhanden sein';
  end if;
  v_json := public.map_structure_json(p_org);
  insert into public.map_releases (org_id, version, by_name, by_user, hash, note, processes, roles, snapshot)
  values (p_org, coalesce((select max(version) from public.map_releases where org_id = p_org), 0) + 1, p_by_name, auth.uid(),
          encode(digest(v_json::text, 'sha256'), 'hex'), btrim(p_note), jsonb_array_length(v_json->'processes'), jsonb_array_length(v_json->'roles'), v_json)
  returning * into v_rel;
  return v_rel;
end $$;

-- =====================================================================================================
-- RPC: KI-Vorlage übernehmen (eine Transaktion). p_mode 'ersetzen' legt Bisheriges still, 'ergaenzen' fügt nur Neues hinzu.
-- p_tpl = { units:[{key,name,short,parent}], roles:[{key,title,unit,reportsTo,staff}], processes:[{name,type,owner,purpose,input,output,kpi}] }
-- (genau das JSON aus checkTemplate in src/lib/mapLogic.ts)
-- =====================================================================================================
create or replace function public.map_apply_template(p_org uuid, p_tpl jsonb, p_mode text, p_by_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  u jsonb; r jsonb; p jsonb; v_id uuid; v_type public.map_proc_type;
  umap jsonb := '{}'; rmap jsonb := '{}'; n_u int := 0; n_r int := 0; n_p int := 0; v_order int;
begin
  if not public.can_edit(p_org) then raise exception 'Das dürfen Bearbeiter und QM-Leitung'; end if;
  if p_mode not in ('ersetzen', 'ergaenzen') then raise exception 'Modus ersetzen oder ergaenzen'; end if;
  if jsonb_typeof(p_tpl->'processes') <> 'array' or not exists (select 1 from jsonb_array_elements(p_tpl->'processes') x where x->>'type' = 'kern') then
    raise exception 'Vorlage ohne Kernprozess';
  end if;
  if p_mode = 'ersetzen' then
    update public.map_processes set active = false where org_id = p_org and active;
    update public.org_roles set active = false where org_id = p_org and active;
    update public.org_units set active = false where org_id = p_org and active;
  end if;
  -- Abteilungen (gleicher Name → vorhandene nutzen)
  for u in select * from jsonb_array_elements(coalesce(p_tpl->'units', '[]')) loop
    select id into v_id from public.org_units where org_id = p_org and active and lower(name) = lower(btrim(u->>'name'));
    if v_id is null then
      insert into public.org_units (org_id, name, short, created_by) values (p_org, btrim(u->>'name'), upper(left(coalesce(u->>'short', ''), 6)), p_by_name) returning id into v_id;
      n_u := n_u + 1;
    end if;
    umap := umap || jsonb_build_object(u->>'key', v_id);
  end loop;
  for u in select * from jsonb_array_elements(coalesce(p_tpl->'units', '[]')) loop
    if u->>'parent' is not null and umap ? (u->>'parent') then
      update public.org_units set parent_id = (umap->>(u->>'parent'))::uuid where id = (umap->>(u->>'key'))::uuid and parent_id is null and id <> (umap->>(u->>'parent'))::uuid;
    end if;
  end loop;
  -- Rollen (unbesetzt; Inhaber trägt der Mensch ein)
  for r in select * from jsonb_array_elements(coalesce(p_tpl->'roles', '[]')) loop
    select id into v_id from public.org_roles where org_id = p_org and active and lower(title) = lower(btrim(r->>'title'));
    if v_id is null then
      insert into public.org_roles (org_id, title, unit_id, created_by) values (p_org, btrim(r->>'title'), (umap->>(r->>'unit'))::uuid, p_by_name) returning id into v_id;
      n_r := n_r + 1;
    end if;
    rmap := rmap || jsonb_build_object(r->>'key', v_id);
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_tpl->'roles', '[]')) loop
    if r->>'reportsTo' is not null and rmap ? (r->>'reportsTo') and (r->>'reportsTo') <> (r->>'key') then
      update public.org_roles set reports_to = (rmap->>(r->>'reportsTo'))::uuid, staff = coalesce((r->>'staff')::boolean, false)
       where id = (rmap->>(r->>'key'))::uuid and reports_to is null;
    end if;
  end loop;
  -- Prozesse (gleicher Name → überspringen)
  for p in select * from jsonb_array_elements(p_tpl->'processes') loop
    v_type := (p->>'type')::public.map_proc_type;
    continue when exists (select 1 from public.map_processes where org_id = p_org and active and lower(name) = lower(btrim(p->>'name')));
    select coalesce(max(sort_order), -1) + 1 into v_order from public.map_processes where org_id = p_org and active and type = v_type;
    insert into public.map_processes (org_id, name, type, sort_order, owner_role_id, purpose, input, output, kpi, created_by)
    values (p_org, btrim(p->>'name'), v_type, v_order, (rmap->>(p->>'owner'))::uuid, coalesce(p->>'purpose', ''), coalesce(p->>'input', ''), coalesce(p->>'output', ''), coalesce(p->>'kpi', ''), p_by_name);
    n_p := n_p + 1;
  end loop;
  return jsonb_build_object('processes', n_p, 'roles', n_r, 'units', n_u);
end $$;

revoke all on function public.map_release(uuid, text, text) from public;
revoke all on function public.map_apply_template(uuid, jsonb, text, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.map_release(uuid, text, text) from anon;
    revoke all on function public.map_apply_template(uuid, jsonb, text, text) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function public.map_release(uuid, text, text) to authenticated;          -- Rechteprüfung in der Funktion
    grant execute on function public.map_apply_template(uuid, jsonb, text, text) to authenticated;
  end if;
end $$;

-- =====================================================================================================
-- Row Level Security: alle Mitglieder lesen (die Landkarte ist für alle gedacht), Bearbeiter schreiben, niemand löscht.
-- =====================================================================================================
alter table public.org_units enable row level security;
alter table public.org_roles enable row level security;
alter table public.map_processes enable row level security;
alter table public.map_releases enable row level security;

drop policy if exists ou_select on public.org_units;      create policy ou_select on public.org_units for select using (public.is_member(org_id));
drop policy if exists ou_insert on public.org_units;      create policy ou_insert on public.org_units for insert with check (public.can_edit(org_id));
drop policy if exists ou_update on public.org_units;      create policy ou_update on public.org_units for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));
drop policy if exists or_select on public.org_roles;      create policy or_select on public.org_roles for select using (public.is_member(org_id));
drop policy if exists or_insert on public.org_roles;      create policy or_insert on public.org_roles for insert with check (public.can_edit(org_id));
drop policy if exists or_update on public.org_roles;      create policy or_update on public.org_roles for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));
drop policy if exists mp_select on public.map_processes;  create policy mp_select on public.map_processes for select using (public.is_member(org_id));
drop policy if exists mp_insert on public.map_processes;  create policy mp_insert on public.map_processes for insert with check (public.can_edit(org_id));
drop policy if exists mp_update on public.map_processes;  create policy mp_update on public.map_processes for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));
drop policy if exists mr_select on public.map_releases;   create policy mr_select on public.map_releases for select using (public.is_member(org_id));
-- map_releases: kein INSERT-Policy → nur über map_release() (security definer)

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.org_units, public.org_roles, public.map_processes, public.map_releases, public.map_state from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select, insert, update on public.org_units, public.org_roles, public.map_processes to authenticated;
    grant select on public.map_releases, public.map_state to authenticated;
    revoke delete on public.org_units, public.org_roles, public.map_processes, public.map_releases from authenticated;
  end if;
end $$;
