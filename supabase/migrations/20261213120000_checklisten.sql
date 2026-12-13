-- =====================================================================================================
-- ALL I CAN · Checklisten-Editor (AP B1) · Supabase / PostgreSQL 15+
-- Frei anlegbare Checklisten für LPA und allgemeine Zwecke. Die Lieferantenaudit-Checkliste und der Normkatalog bleiben
-- unverändert. Wiederholbar.
--   · checklists: Kopfdaten und Entwurf (draft_items). Anlegen/Ändern ab „Bearbeiten“ (RLS). Nummer CL-001 vom Server.
--   · checklist_versions: freigegebene Stände – unveränderlich, SHA-256. Nur über checklist_release (ab „Bearbeiten & Freigeben“).
--   · checklist_set_active: deaktivieren/aktivieren (ab „Bearbeiten & Freigeben“), nie löschen.
--   · Bereich (Menüpunkt und Bereichs-Einschränkung): checklisten. Audit-Trail je Checkliste (Typ 'checklist').
-- VORAUSSETZUNG: Migrationen bis phase_a_abschluss; struktur (map_processes), pruefen (workplaces).
-- =====================================================================================================

-- ---------- Bereich und Audit-Trail ----------
insert into public.app_areas (key, label, levels, sort_order, ignores_restriction, implied_by) values
  ('checklisten', 'Checklisten', array['host', 'admin', 'freigabe', 'bearbeiten', 'lesen'], 141, false, null)
on conflict (key) do update set label = excluded.label, levels = excluded.levels, sort_order = excluded.sort_order;

create or replace function public.audit_areas(p_entity text) returns text[]
language sql immutable set search_path = public, pg_temp as $$
  select case p_entity
    when 'defect' then array['fehler'] when 'analysis' then array['analyse'] when '8d' then array['8d']
    when 'fmea' then array['fmea'] when 'fmeadoc' then array['fmea'] when 'measure' then array['capa']
    when 'pruef' then array['pruef'] when 'mass' then array['mass'] when 'norm' then array['normen', 'mass'] when 'rule' then array['pruefregeln', 'pruef']
    when 'pareto' then array['pareto'] when 'sfm' then array['sfm'] when 'qaudit' then array['audit'] when 'projekt' then array['projekte']
    when 'dok' then array['dokumente'] when 'asset' then array['anlagen', 'pruefmittel'] when 'schulung' then array['schulungen']
    when 'struktur' then array['struktur'] when 'risiko' then array['risiken'] when 'review' then array['managementbewertung']
    when 'location' then array['pruefregeln'] when 'picklist' then array['auswahllisten'] when 'shift' then array['auswahllisten']
    when 'settings' then array['verwaltung', 'auswahllisten']
    when 'product_group' then array['artikel'] when 'product' then array['artikel'] when 'variant' then array['artikel']
    when 'fehlerbild' then array['fehlerbilder', 'pareto'] when 'arbeitsplatz' then array['dokumente', 'karten'] when 'pk_gauge' then array['dokumente', 'karten']
    when 'lieferant' then array['lieferanten']
    when 'kosten' then array['kosten']
    when 'uebergabe' then array['uebergabe']
    when 'checklist' then array['checklisten']
    else array['verwaltung']
  end
$$;

-- ---------- Prüfung der Punkte (gleiche Regeln wie itemsError in src/lib/checklistLogic.ts) ----------
-- NULL = gültig, sonst der erste Fehler
create or replace function public.checklist_items_error(p_items jsonb, p_kind text) returns text
language plpgsql immutable set search_path = public, pg_temp as $$
declare i jsonb; n int := 0; v_ids text[] := '{}'; v_texts text[] := '{}'; v_id text; v_text text; v_type text; l jsonb; v_layers text[];
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then return 'Prüfpunkte als Liste angeben'; end if;
  if jsonb_array_length(p_items) > 100 then return 'Höchstens 100 Prüfpunkte'; end if;
  for i in select x from jsonb_array_elements(p_items) x loop
    n := n + 1;
    if jsonb_typeof(i) <> 'object' then return 'Punkt ' || n || ': ungültig'; end if;
    if exists (select 1 from jsonb_object_keys(i) k where k not in ('id', 'text', 'hint', 'type', 'unit', 'min', 'max', 'layers', 'picto', 'critical', 'photoOnNok')) then
      return 'Punkt ' || n || ': unbekanntes Feld';
    end if;
    v_id := coalesce(i->>'id', '');
    if v_id !~ '^[A-Za-z0-9_-]{1,40}$' or v_id = any (v_ids) then return 'Punkt ' || n || ': Kennung fehlt oder ist doppelt'; end if;
    v_ids := v_ids || v_id;
    v_text := btrim(coalesce(i->>'text', ''));
    if char_length(v_text) not between 3 and 300 then return 'Punkt ' || n || ': Frage mit 3 bis 300 Zeichen'; end if;
    if lower(v_text) = any (v_texts) then return 'Punkt ' || n || ': Frage doppelt'; end if;
    v_texts := v_texts || lower(v_text);
    if jsonb_typeof(i->'hint') is distinct from 'string' or char_length(i->>'hint') > 500 then return 'Punkt ' || n || ': Hinweis höchstens 500 Zeichen'; end if;
    v_type := coalesce(i->>'type', '');
    if v_type not in ('ok_nok', 'zahl', 'text') then return 'Punkt ' || n || ': unbekannte Antwortart'; end if;
    if jsonb_typeof(i->'unit') is distinct from 'string' or char_length(i->>'unit') > 20 then return 'Punkt ' || n || ': Einheit höchstens 20 Zeichen'; end if;
    if coalesce(jsonb_typeof(i->'min'), '') not in ('number', 'null') or coalesce(jsonb_typeof(i->'max'), '') not in ('number', 'null') then return 'Punkt ' || n || ': Grenzen als Zahl'; end if;
    if v_type <> 'zahl' and (jsonb_typeof(i->'min') = 'number' or jsonb_typeof(i->'max') = 'number' or i->>'unit' <> '') then return 'Punkt ' || n || ': Grenzen und Einheit nur bei Messwerten'; end if;
    if jsonb_typeof(i->'min') = 'number' and jsonb_typeof(i->'max') = 'number' and (i->>'min')::numeric > (i->>'max')::numeric then return 'Punkt ' || n || ': Untergrenze liegt über der Obergrenze'; end if;
    if jsonb_typeof(i->'layers') is distinct from 'array' then return 'Punkt ' || n || ': Layer als Liste'; end if;
    v_layers := '{}';
    for l in select x from jsonb_array_elements(i->'layers') x loop
      if jsonb_typeof(l) <> 'number' or (l #>> '{}') not in ('1', '2', '3', '4') or (l #>> '{}') = any (v_layers) then return 'Punkt ' || n || ': Layer 1 bis 4, ohne Doppelte'; end if;
      v_layers := v_layers || (l #>> '{}');
    end loop;
    if p_kind = 'lpa' and cardinality(v_layers) = 0 then return 'Punkt ' || n || ': mindestens ein Layer'; end if;
    if jsonb_typeof(i->'picto') is distinct from 'string' or char_length(i->>'picto') > 30 then return 'Punkt ' || n || ': Piktogramm ungültig'; end if;
    if jsonb_typeof(i->'critical') is distinct from 'boolean' or jsonb_typeof(i->'photoOnNok') is distinct from 'boolean' then return 'Punkt ' || n || ': kritisch / Foto als ja oder nein'; end if;
  end loop;
  return null;
end $$;

-- ---------- Tabellen ----------
create table if not exists public.checklists (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null,
  nr                  text not null default '',
  kind                text not null check (kind in ('lpa', 'allgemein')),
  title               text not null check (char_length(btrim(title)) between 3 and 120),
  description         text not null default '' check (char_length(description) <= 1000),
  process_id          uuid references public.map_processes (id) on delete restrict,
  workplace_id        uuid references public.workplaces (id) on delete restrict,
  est_minutes         integer check (est_minutes is null or est_minutes between 1 and 240),
  draft_items         jsonb not null default '[]',
  current_version_id  uuid,
  current_version     integer not null default 0,
  active              boolean not null default true,
  created_at          timestamptz not null default now(),
  created_by          text not null default '',
  updated_at          timestamptz not null default now(),
  updated_by          text not null default '',
  constraint checklists_size check (pg_column_size(draft_items) < 500000),
  constraint checklists_items_ok check (public.checklist_items_error(draft_items, kind) is null)
);
create unique index if not exists checklists_nr_uq on public.checklists (org_id, nr);

create table if not exists public.checklist_versions (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  checklist_id  uuid not null references public.checklists (id) on delete restrict,
  version       integer not null check (version >= 1),
  title         text not null,
  kind          text not null check (kind in ('lpa', 'allgemein')),
  description   text not null default '',
  est_minutes   integer,
  items         jsonb not null,
  note          text not null default '' check (char_length(note) <= 500),
  released_by   text not null,
  released_at   timestamptz not null default now(),
  hash          text not null check (hash ~ '^[0-9a-f]{64}$'),
  unique (checklist_id, version)
);
create index if not exists checklist_versions_org_idx on public.checklist_versions (org_id, checklist_id);

-- Siegel einer Version (unabhängig von Zeitzone und Datumsformat)
create or replace function public.checklist_hash(p_org uuid, v public.checklist_versions) returns text
language sql immutable set search_path = public, pg_temp as $$
  select encode(sha256(convert_to(jsonb_build_array(p_org, v.checklist_id, v.version, v.title, v.kind, v.description, v.est_minutes, v.items, v.note,
    v.released_by, floor(extract(epoch from v.released_at))::bigint)::text, 'UTF8')), 'hex')
$$;

create or replace function public.checklist_verify(p_version uuid) returns boolean
language sql stable set search_path = public, pg_temp as $$
  select coalesce((select v.hash = public.checklist_hash(v.org_id, v) from public.checklist_versions v where v.id = p_version), false)
$$;

-- Nummer, Versionsstand und „aktiv“ setzen nur Server und RPCs; Verweise bleiben in der Firma
create or replace function public.checklists_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.process_id is not null and not exists (select 1 from public.map_processes p where p.id = new.process_id and p.org_id = new.org_id) then
    raise exception 'Prozess gehört nicht zu dieser Firma' using errcode = '23503';
  end if;
  if new.workplace_id is not null and not exists (select 1 from public.workplaces w where w.id = new.workplace_id and w.org_id = new.org_id) then
    raise exception 'Arbeitsplatz gehört nicht zu dieser Firma' using errcode = '23503';
  end if;
  if tg_op = 'INSERT' then
    if not (public.qual_rpc() or public.is_operator()) then
      new.current_version_id := null; new.current_version := 0; new.active := true;
      new.nr := 'CL-' || lpad(public.next_number(new.org_id, 'checklist', 0)::text, 3, '0');
    end if;
  else
    if new.org_id <> old.org_id or new.nr <> old.nr or new.kind <> old.kind then raise exception 'Firma, Nummer und Art sind fest' using errcode = '42501'; end if;
    if not (public.qual_rpc() or public.is_operator()) then
      if (new.current_version_id, new.current_version, new.active) is distinct from (old.current_version_id, old.current_version, old.active) then
        raise exception 'Freigabe und Deaktivieren nur über die vorgesehenen Funktionen' using errcode = '42501';
      end if;
      if not old.active then raise exception 'Die Checkliste ist deaktiviert' using errcode = '23514'; end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists aa_actor on public.checklists;
create trigger aa_actor before insert or update on public.checklists for each row execute function public.fach_actor();
drop trigger if exists ab_guard on public.checklists;
create trigger ab_guard before insert or update on public.checklists for each row execute function public.checklists_guard();

drop trigger if exists ab_guard on public.checklist_versions;
create trigger ab_guard before insert or update on public.checklist_versions for each row execute function public.rpc_only_guard('Checklisten-Version', 'frozen');

-- Audit-Trail: sprechende Einträge, ohne die ganze Punkteliste zu wiederholen
create or replace function public.checklists_audit() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_ch jsonb := '{}'; v_keys text[]; v_text text; v_action text := 'update';
begin
  if tg_op = 'INSERT' then
    perform public.audit_append(new.org_id, null, 'checklist', new.id::text, new.nr, 'insert',
      jsonb_build_object('title', jsonb_build_object('new', new.title), 'kind', jsonb_build_object('new', new.kind), 'items', jsonb_build_object('new', jsonb_array_length(new.draft_items))),
      'Checkliste angelegt: ' || new.title);
    return new;
  end if;
  if public.qual_rpc() then return new; end if;                                        -- Freigabe/Deaktivieren schreiben eigene Einträge
  select array_agg(k order by k) into v_keys from jsonb_object_keys(to_jsonb(new) - array['updated_at', 'updated_by']) k
   where (to_jsonb(old)->k) is distinct from (to_jsonb(new)->k);
  if v_keys is null then return new; end if;
  select coalesce(jsonb_object_agg(k, jsonb_build_object('old', to_jsonb(old)->k, 'new', to_jsonb(new)->k)), '{}') into v_ch
    from unnest(v_keys) k where k <> 'draft_items';
  if 'draft_items' = any (v_keys) then
    v_ch := v_ch || jsonb_build_object('items', jsonb_build_object('old', jsonb_array_length(old.draft_items), 'new', jsonb_array_length(new.draft_items)));
  end if;
  v_text := 'Entwurf geändert: ' || new.title || ' (' || jsonb_array_length(new.draft_items) || ' Punkte)';
  perform public.audit_append(new.org_id, null, 'checklist', new.id::text, new.nr, v_action, v_ch, v_text);
  return new;
end $$;
drop trigger if exists zz_audit on public.checklists;
create trigger zz_audit after insert or update on public.checklists for each row execute function public.checklists_audit();

-- ---------- RPCs ----------
create or replace function public.checklist_release(p_checklist uuid, p_note text default '')
returns public.checklist_versions language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.checklists; v public.checklist_versions; o public.checklist_versions; v_prev text; v_err text; v_note text := btrim(coalesce(p_note, ''));
begin
  select * into c from public.checklists where id = p_checklist for update;
  if c.id is null or not (public.can_approve(c.org_id) and public.area_allowed(c.org_id, 'checklisten')) then
    raise exception 'Freigeben erst ab „Bearbeiten & Freigeben“' using errcode = '42501';
  end if;
  if not c.active then raise exception 'Die Checkliste ist deaktiviert' using errcode = '23514'; end if;
  if jsonb_array_length(c.draft_items) = 0 then raise exception 'Mindestens ein Prüfpunkt fehlt' using errcode = '23514'; end if;
  v_err := public.checklist_items_error(c.draft_items, c.kind);
  if v_err is not null then raise exception '%', v_err using errcode = '23514'; end if;
  select * into o from public.checklist_versions where id = c.current_version_id;
  if o.id is not null then
    if (o.title, o.description, o.est_minutes, o.items) is not distinct from (c.title, c.description, c.est_minutes, c.draft_items) then
      raise exception 'Keine Änderung seit der letzten Freigabe' using errcode = '23514';
    end if;
    if char_length(v_note) < 3 then raise exception 'Kurz angeben, was sich geändert hat' using errcode = '23514'; end if;
  end if;
  if char_length(v_note) > 500 then raise exception 'Änderungshinweis höchstens 500 Zeichen' using errcode = '23514'; end if;
  v.id := gen_random_uuid(); v.org_id := c.org_id; v.checklist_id := c.id; v.version := c.current_version + 1;
  v.title := c.title; v.kind := c.kind; v.description := c.description; v.est_minutes := c.est_minutes; v.items := c.draft_items;
  v.note := v_note; v.released_by := public.actor_name(c.org_id); v.released_at := date_trunc('second', now());
  v.hash := public.checklist_hash(c.org_id, v);
  v_prev := public.qual_begin();
  insert into public.checklist_versions values (v.*) returning * into v;
  update public.checklists set current_version_id = v.id, current_version = v.version where id = c.id;
  perform public.qual_end(v_prev);
  perform public.audit_append(c.org_id, null, 'checklist', c.id::text, c.nr, 'status',
    jsonb_build_object('version', jsonb_build_object('old', c.current_version, 'new', v.version), 'hash', jsonb_build_object('new', v.hash)),
    'Version ' || v.version || ' freigegeben (' || jsonb_array_length(v.items) || ' Punkte)' || case when v_note <> '' then ': ' || v_note else '' end);
  return v;
end $$;

create or replace function public.checklist_set_active(p_checklist uuid, p_active boolean, p_reason text default '')
returns public.checklists language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.checklists; v_prev text; v_reason text := left(btrim(coalesce(p_reason, '')), 500);
begin
  select * into c from public.checklists where id = p_checklist for update;
  if c.id is null or not (public.can_approve(c.org_id) and public.area_allowed(c.org_id, 'checklisten')) then
    raise exception 'Deaktivieren erst ab „Bearbeiten & Freigeben“' using errcode = '42501';
  end if;
  if p_active is null or c.active = p_active then return c; end if;
  if not p_active and char_length(v_reason) < 3 then raise exception 'Begründung fehlt' using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  update public.checklists set active = p_active where id = c.id returning * into c;
  perform public.qual_end(v_prev);
  perform public.audit_append(c.org_id, null, 'checklist', c.id::text, c.nr, 'status',
    jsonb_build_object('active', jsonb_build_object('old', not p_active, 'new', p_active)),
    case when p_active then 'Checkliste wieder aktiviert' else 'Checkliste deaktiviert: ' || v_reason end);
  return c;
end $$;

-- ---------- Row Level Security, Löschsperre, Härtung, Rechte ----------
alter table public.checklists enable row level security;
alter table public.checklist_versions enable row level security;
drop policy if exists p_select on public.checklists;
create policy p_select on public.checklists for select using (public.is_member(org_id) and public.area_allowed(org_id, 'checklisten'));
drop policy if exists p_insert on public.checklists;
create policy p_insert on public.checklists for insert with check (public.can_edit(org_id) and public.area_allowed(org_id, 'checklisten'));
drop policy if exists p_update on public.checklists;
create policy p_update on public.checklists for update using (public.can_edit(org_id) and public.area_allowed(org_id, 'checklisten'))
  with check (public.can_edit(org_id) and public.area_allowed(org_id, 'checklisten'));
drop policy if exists p_select on public.checklist_versions;
create policy p_select on public.checklist_versions for select using (public.is_member(org_id) and public.area_allowed(org_id, 'checklisten'));
do $$
declare t text; f text;
begin
  foreach t in array array['checklists', 'checklist_versions'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_no_delete', t);
    execute format('create trigger %I before delete on public.%I for each row execute function public.no_delete()', t || '_no_delete', t);
    perform public.core_harden(('public.' || t)::regclass);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on public.%I from anon', t); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on public.%I from authenticated', t);
      execute format('grant select%s on public.%I to authenticated', case when t = 'checklists' then ', insert, update' else '' end, t);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant select on public.%I to service_role', t); end if;
  end loop;
  -- checklist_items_error und checklist_hash braucht die Anmeldung (Check-Bedingung bzw. Prüfung der Siegel)
  foreach f in array array['public.checklist_release(uuid, text)', 'public.checklist_set_active(uuid, boolean, text)', 'public.checklist_verify(uuid)',
                           'public.checklist_items_error(jsonb, text)', 'public.checklist_hash(uuid, public.checklist_versions)', 'public.audit_areas(text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  foreach f in array array['public.checklists_guard()', 'public.checklists_audit()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;
