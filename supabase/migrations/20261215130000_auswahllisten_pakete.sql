-- =====================================================================================================
-- ALL I CAN · Phase E, E1-1: Auswahllisten-Vorlagenpakete (Allgemein, Fertigung, Qualitätssicherung)
-- Supabase / PostgreSQL 15+. Wiederholbar.
--
-- Ein Paket fügt einer Firma fehlende Einträge hinzu – nie mehr. Es ändert, deaktiviert und löscht nichts.
--   · norm_label(text)            – Vergleichsform eines Namens (klein, Leerraum zusammengefasst); eine Quelle für SQL und App
--                                   (src/lib/picklistPacks.ts, normLabel, wird gegen diese Datei getestet).
--   · picklist_list_module(text)  – zu welchem Modul (feature_catalog) eine Liste gehört. Ist das Modul aus, wird die Liste
--                                   übersprungen (kein Abbruch). Die Zuordnung steht auch in der App (LIST_MODULE, gleicher Test).
--   · picklist_pack_apply(...)    – Paket anwenden: nur Host/Administrator (can_admin; im Einrichtungsmodus des Betreibers
--                                   ebenfalls), je Firma serialisiert, ein Audit-Eintrag (Paketname, Zahlen).
--   · template_apply              – (Branchen-Vorlage, KI-Vorschlag) jetzt ebenfalls nur Host/Administrator. Ausnahme: ohne Branche
--                                   und ohne Schichten für genau EINE Liste (Sammelposten wandert, „Liste speichern“) darf weiter
--                                   die QM-Leitung – das kann sie eintragsweise ohnehin (RLS auf picklist_items).
--   · Eindeutiger Index auf (org_id, list_key, norm_label(label)) – nur, wenn die bestehenden Daten nicht kollidieren.
-- VORAUSSETZUNG: Migrationen bis feature_flags (7a).
-- =====================================================================================================

-- ---------- 1. Vergleichsform ----------
create or replace function public.norm_label(p text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select lower(btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g')))
$$;

-- ---------- 2. Liste → Modul ----------
-- Basismodul statt Nebenmodul: Fehlerorte/Abschluss/Fehlerarten gehören zur Fehleraufnahme, Ursachen zum Pareto,
-- Einheiten zu den Prüfkarten, Prüfling zum Maßprotokoll. „eskalation“ ist eine feste Liste (kein Paket) und hat kein Modul.
create or replace function public.picklist_list_module(p_list text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case p_list
    when 'fehlerarten' then 'fehler' when 'fehlerorte' then 'fehler' when 'abschluss' then 'fehler'
    when 'ursachen' then 'pareto'
    when 'sfmBereiche' then 'sfm' when 'teams' then 'sfm'
    when 'pruefling' then 'mass'
    when 'einheiten' then 'karten'
    when 'anforderungen' then 'projekte'
    when 'eskalation' then 'capa'
    when 'risikoKategorien' then 'risiken'
    when 'qualiKategorien' then 'schulungen'
  end
$$;

-- ---------- 3. Eindeutigkeit der Vergleichsform (nur ohne Kollision in den vorhandenen Daten) ----------
do $$
begin
  if exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'picklist_items_norm_uq') then
    null;
  elsif exists (select 1 from public.picklist_items group by org_id, list_key, public.norm_label(label) having count(*) > 1) then
    raise notice 'picklist_items_norm_uq nicht angelegt: vorhandene Einträge kollidieren in der Vergleichsform – picklist_pack_apply schützt trotzdem';
  else
    create unique index picklist_items_norm_uq on public.picklist_items (org_id, list_key, public.norm_label(label));
  end if;
end $$;

-- ---------- 4. Paket anwenden ----------
-- p_lists = { "<list_key>": [{ "id": "<item_key>", "label": "…", "flags": ["…"] }, …], … } – aus src/lib/picklistPacks.ts.
-- Je Eintrag gilt: schon vorhanden (gleiche Vergleichsform wie ein Name oder früherer Name der Liste) → übersprungen.
-- Gleicher Schlüssel, aber anderer Name → neuer Eintrag mit Schlüssel „…-2“, „…-3“. Sammelposten nie doppelt.
create or replace function public.picklist_pack_apply(p_org uuid, p_pack text, p_lists jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_pack_name text; v_by text := public.actor_name(p_org);
  v_key text; v_items jsonb; v_mod text; v_off boolean; v_pos int;
  e jsonb; v_id text; v_label text; v_norm text; v_flags text[]; v_new_key text; v_n int;
  v_c int; v_x int; v_listres jsonb; v_det jsonb; v_all jsonb := '{}'::jsonb;
  t_new int := 0; t_ex int := 0; t_mod int := 0; v_count int;
begin
  if not public.can_admin(p_org) then raise exception 'Vorlagenpakete übernehmen dürfen nur Host und Administrator'; end if;
  v_pack_name := case p_pack when 'allgemein' then 'Allgemein' when 'fertigung' then 'Fertigung' when 'qualitaet' then 'Qualitätssicherung' end;
  if v_pack_name is null then raise exception 'Unbekanntes Vorlagenpaket %', p_pack; end if;
  if p_lists is null or jsonb_typeof(p_lists) <> 'object' then raise exception 'Listen als Objekt je Liste angeben'; end if;
  perform pg_advisory_xact_lock(hashtext('picklist_pack:' || p_org::text));
  for v_key, v_items in select * from jsonb_each(p_lists) loop
    if v_key = 'eskalation' then raise exception 'Eskalationsstufen sind eine feste Liste und kein Teil von Vorlagenpaketen'; end if;
    v_mod := public.picklist_list_module(v_key);
    if v_mod is null then raise exception 'Unbekannte Liste %', v_key; end if;
    if jsonb_typeof(v_items) <> 'array' then raise exception 'Liste %: Einträge als Liste angeben', v_key; end if;
    v_off := not public.feature_value(p_org, v_mod);
    v_c := 0; v_x := 0; v_det := '[]'::jsonb; v_count := jsonb_array_length(v_items);
    if v_off then
      t_mod := t_mod + v_count;
      v_all := v_all || jsonb_build_object(v_key, jsonb_build_object('module', v_mod, 'module_off', true, 'created', 0, 'existing', 0, 'skipped_module', v_count));
      continue;
    end if;
    select coalesce(max(sort_order) + 10, 0) into v_pos from public.picklist_items where org_id = p_org and list_key = v_key;
    for e in select * from jsonb_array_elements(v_items) loop
      v_id := e->>'id'; v_label := btrim(coalesce(e->>'label', ''));
      if v_id is null or v_id !~ '^[A-Za-z]+:[A-Za-z0-9-]{1,60}$' or split_part(v_id, ':', 1) <> v_key then raise exception 'Liste %: ungültiger Eintragsschlüssel %', v_key, coalesce(v_id, '(leer)'); end if;
      if char_length(v_label) not between 1 and 80 then raise exception 'Liste %: Name muss 1 bis 80 Zeichen haben (%)', v_key, v_id; end if;
      v_norm := public.norm_label(v_label);
      v_flags := coalesce(array(select jsonb_array_elements_text(coalesce(e->'flags', '[]'))), '{}');
      if exists (select 1 from public.picklist_items x where x.org_id = p_org and x.list_key = v_key
                  and (public.norm_label(x.label) = v_norm or exists (select 1 from unnest(x.former_labels) f where public.norm_label(f) = v_norm))) then
        v_x := v_x + 1; v_det := v_det || jsonb_build_array(jsonb_build_object('id', v_id, 'label', v_label, 'status', 'existing'));
        continue;
      end if;
      -- Sammelposten nie doppelt vergeben
      if 'rest' = any(v_flags) and exists (select 1 from public.picklist_items x where x.org_id = p_org and x.list_key = v_key and x.active and 'rest' = any(x.flags)) then
        v_flags := array_remove(v_flags, 'rest');
      end if;
      -- Schlüssel schon vergeben (anderer Name): -2, -3 …
      v_new_key := v_id; v_n := 1;
      while exists (select 1 from public.picklist_items x where x.org_id = p_org and x.list_key = v_key and x.item_key = v_new_key) loop
        v_n := v_n + 1; v_new_key := v_id || '-' || v_n;
      end loop;
      insert into public.picklist_items (org_id, list_key, item_key, label, sort_order, active, flags, created_by, updated_by)
      values (p_org, v_key, v_new_key, v_label, v_pos, true, v_flags, v_by, v_by);
      v_pos := v_pos + 10; v_c := v_c + 1;
      v_det := v_det || jsonb_build_array(jsonb_build_object('id', v_new_key, 'label', v_label, 'status', 'created'));
    end loop;
    t_new := t_new + v_c; t_ex := t_ex + v_x;
    v_all := v_all || jsonb_build_object(v_key, jsonb_build_object('module', v_mod, 'module_off', false, 'created', v_c, 'existing', v_x, 'skipped_module', 0, 'items', v_det));
  end loop;
  v_listres := jsonb_build_object('pack', p_pack, 'created', t_new, 'skipped_existing', t_ex, 'skipped_module', t_mod, 'lists', v_all);
  -- Ein Eintrag für den ganzen Lauf (die Einzelzeilen stehen zusätzlich im Stammdaten-Protokoll)
  perform public.audit_append(p_org, null, 'picklist_pack', p_pack, 'Auswahllisten-Paket ' || v_pack_name, 'insert',
    jsonb_build_object('pack', p_pack, 'created', t_new, 'skipped_existing', t_ex, 'skipped_module', t_mod,
      'lists', (select coalesce(jsonb_object_agg(k, jsonb_build_object('created', v->'created', 'existing', v->'existing', 'module_off', v->'module_off')), '{}'::jsonb) from jsonb_each(v_all) x(k, v))),
    format('Vorlagenpaket %s: %s neu, %s vorhanden, %s Modul aus', v_pack_name, t_new, t_ex, t_mod));
  return v_listres;
end $$;

-- ---------- 5. Branchen-Vorlage / KI-Vorschlag: Host und Administrator ----------
-- Sonst unverändert gegenüber 20261203110000_abschluss.sql (Hilfstabelle mit „where true“ leeren). Der Einrichtungsmodus des
-- Betreibers (org_setup) gilt über can_admin; eine einzelne Liste ohne Branche/Schichten bleibt der QM-Leitung (siehe Kopf).
create or replace function public.template_apply(p_org uuid, p_industry text, p_lists jsonb, p_shifts jsonb, p_by_name text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_key text; v_items jsonb; v_missing text; v_n int := 0; v_out jsonb := '{}'; v_single boolean;
begin
  v_single := p_industry is null and p_shifts is null and case when p_lists is not null and jsonb_typeof(p_lists) = 'object' then (select count(*) from jsonb_object_keys(p_lists)) = 1 else false end;
  if not (public.can_admin(p_org) or (v_single and public.can_approve(p_org))) then raise exception 'Branchen-Vorlagen übernehmen dürfen Host und Administrator'; end if;
  -- p_industry null = Branche unverändert lassen (KI-Vorschlag aus Paket 4b: nur neue Einträge)
  if p_industry is not null and p_industry not in ('metall', 'kunststoff', 'lebensmittel') then raise exception 'Unbekannte Branche %', p_industry; end if;
  if p_lists is null or jsonb_typeof(p_lists) <> 'object' then raise exception 'Listen als Objekt je Liste angeben'; end if;
  perform pg_advisory_xact_lock(hashtext('template_apply:' || p_org::text));
  create temp table if not exists tpl_new (list_key text, item_key text, label text, active boolean, flags text[], pos int) on commit drop;
  delete from tpl_new where true;   -- Supabase (pg_safeupdate) lehnt DELETE ohne WHERE über die API ab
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

-- ---------- 6. Rechte: kein anon, nur angemeldete Konten / Betreiber ----------
do $$
declare f text;
begin
  foreach f in array array['public.norm_label(text)', 'public.picklist_list_module(text)', 'public.picklist_pack_apply(uuid, text, jsonb)', 'public.template_apply(uuid, text, jsonb, jsonb, text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
