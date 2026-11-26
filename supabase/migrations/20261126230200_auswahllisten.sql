-- =====================================================================================================
-- ALL I CAN · Auswahllisten je Firma (Fehlerarten, Fehlerorte, Bereiche, Teams, Ursachen, Einheiten …)
-- Supabase / PostgreSQL 15+. Spiegel von PickItem / picklists in src/types.ts, Umwandlung in src/lib/picklistDb.ts,
-- Definition der Listen und neutrale Startwerte in src/lib/picklistDefs.ts.
--
-- VORAUSSETZUNG: Migration 20261126230000_core (Firmen, Mitgliedschaften, Rechte-Hilfen, audit_log, core_harden).
-- VORAUSSETZUNG: Migration stammdaten (Änderungsprotokoll master_data_log).
--
-- Grundsätze (wie im Prototyp, hier serverseitig erzwungen):
--   · Jeder Eintrag hat eine feste item_key (= PickItem.id). Datensätze speichern den damals gewählten Text als
--     Snapshot und – wo vorhanden – die item_key; Auswertungen gruppieren über die item_key.
--   · Umbenennen hängt den alten Namen automatisch an former_labels an (Trigger) – alte Datensätze bleiben zugeordnet.
--   · Löschen gibt es nicht (active = false). Mindestens ein aktiver Eintrag je Liste.
--   · Ein Name ist je Liste nur einmal vergeben – auch nicht als früherer Name eines anderen Eintrags.
--   · Merkmal 'rest' (Sammelposten) hat genau ein aktiver Eintrag; die Eskalationsstufen haben fest drei Einträge.
--   · Risiko- und Qualifikations-Kategorien (Paket 3a): Datensätze (risks.category, skills.category) speichern nur die item_key;
--     neu gewählt werden dürfen nur aktive Einträge (Trigger category_guard in Migrationen risiken / schulungen).
--   · Pflegen: Host, Administrator, QM-Leitung (can_approve). Lesen: alle Mitglieder. Jede Änderung → master_data_log.
-- =====================================================================================================

create table if not exists public.picklist_items (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  list_key       text not null check (list_key in ('fehlerarten', 'fehlerorte', 'sfmBereiche', 'teams', 'ursachen', 'abschluss', 'pruefling', 'einheiten', 'anforderungen', 'eskalation', 'risikoKategorien', 'qualiKategorien')),
  item_key       text not null check (item_key ~ '^[A-Za-z]+:[A-Za-z0-9-]{1,60}$'),
  label          text not null check (char_length(btrim(label)) between 1 and 80 and label = btrim(label)),
  sort_order     integer not null default 0,
  active         boolean not null default true,
  flags          text[] not null default '{}',
  former_labels  text[] not null default '{}',
  created_at     timestamptz not null default now(),
  created_by     text not null,
  updated_at     timestamptz not null default now(),
  updated_by     text not null,
  unique (org_id, list_key, item_key),
  constraint item_key_matches_list check (split_part(item_key, ':', 1) = list_key),
  constraint flags_known check (flags <@ array['rest', 'late', 'customer', 'production', 'process', 'asset', 'supplier', 'staff', 'workplace']::text[])
);
-- Bestehende Installation (vor Paket 3a): neue Listen „risikoKategorien“, „qualiKategorien“ und ihre Merkmale zulassen
alter table public.picklist_items drop constraint if exists picklist_items_list_key_check;
alter table public.picklist_items add constraint picklist_items_list_key_check check (list_key in ('fehlerarten', 'fehlerorte', 'sfmBereiche', 'teams', 'ursachen', 'abschluss', 'pruefling', 'einheiten', 'anforderungen', 'eskalation', 'risikoKategorien', 'qualiKategorien'));
alter table public.picklist_items drop constraint if exists flags_known;
alter table public.picklist_items add constraint flags_known check (flags <@ array['rest', 'late', 'customer', 'production', 'process', 'asset', 'supplier', 'staff', 'workplace']::text[]);
create unique index if not exists picklist_items_label_uq on public.picklist_items (org_id, list_key, lower(label));
create unique index if not exists picklist_items_rest_uq on public.picklist_items (org_id, list_key) where active and 'rest' = any(flags);
create index if not exists picklist_items_order_idx on public.picklist_items (org_id, list_key, sort_order);

-- ---------- Schutzregeln ----------
create or replace function public.picklist_items_guard() returns trigger language plpgsql as $$
declare v_taken text;
begin
  if tg_op = 'UPDATE' then
    if new.org_id <> old.org_id or new.list_key <> old.list_key or new.item_key <> old.item_key then
      raise exception 'Liste und Eintragsschlüssel sind nach dem Anlegen fest';
    end if;
    new.created_at := old.created_at; new.created_by := old.created_by;
    -- Umbenennen: alter Name wandert automatisch in former_labels (alte Datensätze bleiben zugeordnet)
    if lower(new.label) <> lower(old.label) then
      new.former_labels := array(select distinct x from unnest(old.former_labels || old.label) x where lower(x) <> lower(new.label));
    else
      new.former_labels := array(select distinct x from unnest(new.former_labels || old.former_labels) x where lower(x) <> lower(new.label));
    end if;
    if old.list_key = 'eskalation' and not new.active then raise exception 'Eskalationsstufen bleiben aktiv – nur umbenennen'; end if;
    if old.active and not new.active and not exists (
      select 1 from public.picklist_items x where x.org_id = new.org_id and x.list_key = new.list_key and x.active and x.id <> new.id) then
      raise exception 'Mindestens ein Eintrag der Liste muss aktiv bleiben';
    end if;
    if old.active and not new.active and 'rest' = any(old.flags) then
      raise exception '„%“ ist der Sammelposten – zuerst einem anderen Eintrag zuweisen', old.label;
    end if;
  else
    if new.list_key = 'eskalation' and (select count(*) from public.picklist_items where org_id = new.org_id and list_key = 'eskalation') >= 3 then
      raise exception 'Es gibt genau drei Eskalationsstufen';
    end if;
  end if;
  -- Name nicht als früherer Name eines anderen Eintrags vergeben
  select x.label into v_taken from public.picklist_items x
   where x.org_id = new.org_id and x.list_key = new.list_key and x.id <> new.id and lower(new.label) = any(select lower(f) from unnest(x.former_labels) f) limit 1;
  if v_taken is not null then raise exception '„%“ ist ein früherer Name von „%“ – bitte diesen Eintrag verwenden', new.label, v_taken; end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists picklist_items_guard on public.picklist_items;
create trigger picklist_items_guard before insert or update on public.picklist_items for each row execute function public.picklist_items_guard();

drop trigger if exists picklist_items_audit on public.picklist_items;
create trigger picklist_items_audit after insert or update on public.picklist_items for each row execute function public.master_data_audit();

-- =====================================================================================================
-- RPC: Startwerte einer Organisation (je Liste nur, wenn sie noch leer ist). Werte aus dem Frontend (eine Quelle):
-- p_lists = { "<list_key>": [{ "id": "<item_key>", "label": "…", "flags": ["…"] }, …], … }
-- =====================================================================================================
create or replace function public.picklist_init(p_org uuid, p_lists jsonb, p_by_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_key text; v_items jsonb; i jsonb; v_n int; v_out jsonb := '{}'; v_pos int;
begin
  if not public.can_approve(p_org) then raise exception 'Auswahllisten anlegen dürfen Host, Administrator und QM-Leitung'; end if;
  if char_length(btrim(coalesce(p_by_name, ''))) < 2 then raise exception 'Name der handelnden Person fehlt'; end if;
  for v_key, v_items in select * from jsonb_each(p_lists) loop
    if exists (select 1 from public.picklist_items where org_id = p_org and list_key = v_key) then
      v_out := v_out || jsonb_build_object(v_key, 0); continue;
    end if;
    v_n := 0; v_pos := 0;
    for i in select * from jsonb_array_elements(v_items) loop
      insert into public.picklist_items (org_id, list_key, item_key, label, sort_order, flags, created_by, updated_by)
      values (p_org, v_key, i->>'id', btrim(i->>'label'), v_pos,
              coalesce(array(select jsonb_array_elements_text(coalesce(i->'flags', '[]'))), '{}'), p_by_name, p_by_name);
      v_n := v_n + 1; v_pos := v_pos + 10;
    end loop;
    if v_n = 0 then raise exception 'Liste % ohne Einträge', v_key; end if;
    v_out := v_out || jsonb_build_object(v_key, v_n);
  end loop;
  return v_out;
end $$;
revoke all on function public.picklist_init(uuid, jsonb, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.picklist_init(uuid, jsonb, text) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function public.picklist_init(uuid, jsonb, text) to authenticated; end if;
end $$;

-- =====================================================================================================
-- RPC: Branchen-Vorlage übernehmen (Paket 4a) – alles in einem Schritt, bei einem Fehler wird alles zurückgerollt.
-- Auch für angehakte KI-Vorschläge (Paket 4b, p_industry = null, p_shifts = null).
-- Die Vorlagen und die Vorschau rechnet das Frontend (src/lib/industryTemplates.ts, eine Quelle); hier wird der
-- daraus entstandene Stand je Liste geschrieben und geprüft:
--   p_lists  = { "<list_key>": [{ "id": "<item_key>", "label": "…", "active": true, "flags": ["…"] }, …], … } – ganze Liste in Reihenfolge
--   p_shifts = Schichten wie bei shifts_save oder null (Schichtmodell nicht übernehmen)
-- Nichts wird gelöscht: jeder bisherige Eintrag einer übergebenen Liste muss enthalten sein (ggf. deaktiviert).
-- Reihenfolge der Schritte hält die Schutzregeln ein: erst Sammelposten-Merkmal abgeben, dann anlegen/aktivieren,
-- zuletzt deaktivieren. Mindestens ein aktiver Eintrag und genau ein Sammelposten prüfen Trigger und Index.
-- VORAUSSETZUNG: Migration stammdaten (shifts_save, org_settings.industry).
-- =====================================================================================================
create or replace function public.template_apply(p_org uuid, p_industry text, p_lists jsonb, p_shifts jsonb, p_by_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_key text; v_items jsonb; v_missing text; v_n int := 0; v_out jsonb := '{}';
begin
  if not public.can_approve(p_org) then raise exception 'Branchen-Vorlagen übernehmen dürfen Host, Administrator und QM-Leitung'; end if;
  if char_length(btrim(coalesce(p_by_name, ''))) < 2 then raise exception 'Name der handelnden Person fehlt'; end if;
  -- p_industry null = Branche unverändert lassen (KI-Vorschlag aus Paket 4b: nur neue Einträge)
  if p_industry is not null and p_industry not in ('metall', 'kunststoff', 'lebensmittel') then raise exception 'Unbekannte Branche %', p_industry; end if;
  if p_lists is null or jsonb_typeof(p_lists) <> 'object' then raise exception 'Listen als Objekt je Liste angeben'; end if;
  perform pg_advisory_xact_lock(hashtext('template_apply:' || p_org::text));
  create temp table if not exists tpl_new (list_key text, item_key text, label text, active boolean, flags text[], pos int) on commit drop;
  delete from tpl_new;
  for v_key, v_items in select * from jsonb_each(p_lists) loop
    if v_key in ('eskalation', 'anforderungen') then raise exception 'Liste % gehört nicht zu den Branchen-Vorlagen', v_key; end if;
    if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then raise exception 'Liste % ohne Einträge', v_key; end if;
    insert into tpl_new select v_key, e.value->>'id', btrim(e.value->>'label'), coalesce((e.value->>'active')::boolean, true),
           coalesce(array(select jsonb_array_elements_text(coalesce(e.value->'flags', '[]'))), '{}'), (e.ordinality::int - 1) * 10
      from jsonb_array_elements(v_items) with ordinality e;
    select string_agg(x.label, ', ') into v_missing from public.picklist_items x
     where x.org_id = p_org and x.list_key = v_key and not exists (select 1 from tpl_new n where n.list_key = v_key and n.item_key = x.item_key);
    if v_missing is not null then raise exception 'Liste %: Einträge werden nicht gelöscht, nur deaktiviert (fehlt: %)', v_key, v_missing; end if;
    v_out := v_out || jsonb_build_object(v_key, jsonb_array_length(v_items));
  end loop;
  -- 1) Sammelposten abgeben, wo er wandert
  update public.picklist_items x set flags = array_remove(x.flags, 'rest'), updated_by = p_by_name
    from tpl_new n where x.org_id = p_org and x.list_key = n.list_key and x.item_key = n.item_key and 'rest' = any(x.flags) and not ('rest' = any(n.flags));
  -- 2) anlegen bzw. aktiv halten / aktivieren
  insert into public.picklist_items as x (org_id, list_key, item_key, label, sort_order, active, flags, created_by, updated_by)
  select p_org, n.list_key, n.item_key, n.label, n.pos, true, n.flags, p_by_name, p_by_name from tpl_new n where n.active
  on conflict (org_id, list_key, item_key) do update set label = excluded.label, sort_order = excluded.sort_order, active = true, flags = excluded.flags, updated_by = excluded.updated_by
    where (x.label, x.sort_order, x.active, x.flags) is distinct from (excluded.label, excluded.sort_order, true, excluded.flags);
  -- 3) deaktivieren (bestehende) bzw. inaktiv anlegen
  insert into public.picklist_items as x (org_id, list_key, item_key, label, sort_order, active, flags, created_by, updated_by)
  select p_org, n.list_key, n.item_key, n.label, n.pos, false, n.flags, p_by_name, p_by_name from tpl_new n where not n.active
  on conflict (org_id, list_key, item_key) do update set label = excluded.label, sort_order = excluded.sort_order, active = false, flags = excluded.flags, updated_by = excluded.updated_by
    where (x.label, x.sort_order, x.active, x.flags) is distinct from (excluded.label, excluded.sort_order, false, excluded.flags);
  if exists (select 1 from tpl_new where list_key = 'fehlerarten')
     and (select count(*) from public.picklist_items where org_id = p_org and list_key = 'fehlerarten' and active and 'rest' = any(flags)) <> 1 then
    raise exception 'Fehlerarten: genau ein aktiver Eintrag muss der Sammelposten sein';
  end if;
  if p_shifts is not null then v_n := public.shifts_save(p_org, p_shifts, p_by_name); end if;
  if p_industry is not null then
    insert into public.org_settings as o (org_id, erp_name, industry, updated_by) values (p_org, '', p_industry, p_by_name)
    on conflict (org_id) do update set industry = excluded.industry, updated_by = excluded.updated_by where o.industry is distinct from excluded.industry;
  end if;
  return jsonb_build_object('lists', v_out, 'shifts', v_n, 'industry', p_industry);
end $$;

revoke all on function public.template_apply(uuid, text, jsonb, jsonb, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.template_apply(uuid, text, jsonb, jsonb, text) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function public.template_apply(uuid, text, jsonb, jsonb, text) to authenticated; end if;
end $$;

-- =====================================================================================================
-- Row Level Security: alle Mitglieder lesen, Host/Administrator/QM-Leitung pflegen, niemand löscht.
-- =====================================================================================================
alter table public.picklist_items enable row level security;
drop policy if exists pl_select on public.picklist_items;  create policy pl_select on public.picklist_items for select using (public.is_member(org_id));
drop policy if exists pl_insert on public.picklist_items;  create policy pl_insert on public.picklist_items for insert with check (public.can_approve(org_id));
drop policy if exists pl_update on public.picklist_items;  create policy pl_update on public.picklist_items for update using (public.can_approve(org_id)) with check (public.can_approve(org_id));
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.picklist_items from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select, insert, update on public.picklist_items to authenticated;
    revoke delete on public.picklist_items from authenticated;
  end if;
end $$;

-- ---------- Härtung (AP 1a): kein DELETE/TRUNCATE für App-Rollen, Fremdschlüssel org_id → organizations ----------
select public.core_harden(t) from unnest(array['public.picklist_items']::regclass[]) t;
