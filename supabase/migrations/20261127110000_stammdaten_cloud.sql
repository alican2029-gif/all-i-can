-- =====================================================================================================
-- ALL I CAN · Stammdaten auf Supabase (AP 1, Teilschritt 1c) · Supabase / PostgreSQL 15+
-- Läuft nach allen Migrationen aus 1a und 1b. Wiederholbar.
--
--   · created_by / updated_by setzt der Server: Die Schutz-Trigger der Stammdaten (Abteilungen, Lagerorte, Schichten,
--     Firmen-Einstellungen, Auswahllisten, Produktgruppen, Produkte, Varianten) schreiben den Namen der handelnden
--     Person aus actor_name(org_id) – Werte aus dem Frontend werden überschrieben. Damit enthält auch die SHA-256-Kette
--     in master_data_log (master_data_audit liest new.updated_by) immer den vom Server ermittelten Namen.
--     Betreiber: Name aus allican.actor („Betreiber (Einrichtung)“, „Demo-Daten“), sonst „Betreiber“.
--   · RPCs master_data_init, picklist_init, shifts_save, doc_kinds_save, template_apply: Parameter p_by_name bleibt in
--     der Signatur (Aufrufe aus 1b funktionieren weiter; ein Standardwert würde den erneuten Lauf der älteren Migrationen
--     brechen), ist aber ohne Wirkung und darf null sein. Das Frontend übergibt ab 1c null.
--   · Neu: picklist_reorder (Reihenfolge einer Liste in einem Schritt), articles_import (CSV-Import in einer Transaktion).
--   · master_data_log: Prüfsumme Format 2 (UTC, alle Felder) und Prüffunktion master_data_verify (Abschnitt am Ende).
-- VORAUSSETZUNG: Migrationen core, stammdaten, auswahllisten, artikelstamm, anbindung.
-- =====================================================================================================

-- =====================================================================================================
-- Schutz-Trigger: Name der handelnden Person serverseitig (sonst unverändert aus den Migrationen stammdaten,
-- auswahllisten und artikelstamm übernommen)
-- =====================================================================================================
create or replace function public.master_data_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    if new.org_id <> old.org_id or new.code <> old.code then raise exception 'Kürzel und Organisation sind nach dem Anlegen fest'; end if;
    new.created_at := old.created_at; new.created_by := old.created_by;
  end if;
  -- AP 1c: Name der handelnden Person setzt der Server (actor_name), nie das Frontend
  new.updated_by := public.actor_name(new.org_id);
  if tg_op = 'INSERT' then new.created_by := new.updated_by; end if;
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
  -- AP 1c: Name der handelnden Person setzt der Server (actor_name), nie das Frontend
  new.updated_by := public.actor_name(new.org_id);
  if tg_op = 'INSERT' then new.created_by := new.updated_by; end if;
  new.updated_at := now();
  return new;
end $$;

create or replace function public.article_guard() returns trigger language plpgsql as $$
declare v_no text := public.article_no_norm(to_jsonb(new)->>'article_no'); v_owner text; v_grp_active boolean;
begin
  if tg_op = 'UPDATE' then
    if new.org_id <> old.org_id then raise exception 'Organisation ist nach dem Anlegen fest'; end if;
    if tg_table_name = 'products' and (to_jsonb(new)->>'product_key') <> (to_jsonb(old)->>'product_key') then raise exception 'Produktschlüssel ist nach dem Anlegen fest'; end if;
    if tg_table_name = 'product_variants' and ((to_jsonb(new)->>'variant_key') <> (to_jsonb(old)->>'variant_key') or (to_jsonb(new)->>'product_key') <> (to_jsonb(old)->>'product_key')) then
      raise exception 'Variante: Schlüssel und Produkt sind nach dem Anlegen fest';
    end if;
    new.created_at := old.created_at; new.created_by := old.created_by;
  end if;
  -- Neue Produkte nur in aktiven Gruppen
  if tg_table_name = 'products' and (tg_op = 'INSERT' or (to_jsonb(new)->>'group_code') <> (to_jsonb(old)->>'group_code')) then
    select g.active into v_grp_active from public.product_groups g where g.org_id = new.org_id and g.code = to_jsonb(new)->>'group_code';
    if not coalesce(v_grp_active, false) then raise exception 'Produktgruppe % ist nicht aktiv', to_jsonb(new)->>'group_code'; end if;
  end if;
  -- Artikelnummer unter allen aktiven Produkten und Varianten der Organisation nur einmal
  if new.active and v_no <> '' then
    perform pg_advisory_xact_lock(hashtext('article_no:' || new.org_id::text || ':' || v_no));
    select p.name into v_owner from public.products p
     where p.org_id = new.org_id and p.active and public.article_no_norm(p.article_no) = v_no and p.id <> new.id limit 1;
    if v_owner is null then
      select p.name || ' ' || v.name into v_owner from public.product_variants v join public.products p on p.org_id = v.org_id and p.product_key = v.product_key
       where v.org_id = new.org_id and v.active and public.article_no_norm(v.article_no) = v_no and v.id <> new.id limit 1;
    end if;
    if v_owner is not null then raise exception 'Artikelnummer % ist schon vergeben (%)', to_jsonb(new)->>'article_no', v_owner; end if;
  end if;
  -- AP 1c: Name der handelnden Person setzt der Server (actor_name), nie das Frontend
  new.updated_by := public.actor_name(new.org_id);
  if tg_op = 'INSERT' then new.created_by := new.updated_by; end if;
  new.updated_at := now();
  return new;
end $$;

create or replace function public.org_settings_touch() returns trigger language plpgsql as $$
begin
  -- AP 1c: Name der handelnden Person setzt der Server (actor_name), nie das Frontend
  new.updated_by := public.actor_name(new.org_id);
  new.updated_at := now();
  return new;
end $$;

-- =====================================================================================================
-- Bestehende RPCs: p_by_name ohne Wirkung (darf null sein) (Name setzen die Trigger); sonst unverändert
-- =====================================================================================================
create or replace function public.master_data_init(p_org uuid, p_departments jsonb, p_locations jsonb, p_by_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d jsonb; l jsonb; n_d int := 0; n_l int := 0;
begin
  if not public.can_admin(p_org) then raise exception 'Stammdaten anlegen darf nur Host oder Administrator'; end if;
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

create or replace function public.picklist_init(p_org uuid, p_lists jsonb, p_by_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_key text; v_items jsonb; i jsonb; v_n int; v_out jsonb := '{}'; v_pos int;
begin
  if not public.can_approve(p_org) then raise exception 'Auswahllisten anlegen dürfen Host, Administrator und QM-Leitung'; end if;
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

create or replace function public.shifts_save(p_org uuid, p_shifts jsonb, p_by_name text)
returns integer language plpgsql security definer set search_path = public as $$
declare x jsonb; i int := 0; v_err text; v_missing text;
begin
  if not public.can_approve(p_org) then raise exception 'Schichten pflegen dürfen Host, Administrator und QM-Leitung'; end if;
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

create or replace function public.doc_kinds_save(p_org uuid, p_kinds jsonb, p_by_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb; v_err text;
begin
  if not public.can_approve(p_org) then raise exception 'Dokumentarten pflegen dürfen Host, Administrator und QM-Leitung'; end if;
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

create or replace function public.template_apply(p_org uuid, p_industry text, p_lists jsonb, p_shifts jsonb, p_by_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_key text; v_items jsonb; v_missing text; v_n int := 0; v_out jsonb := '{}';
begin
  if not public.can_approve(p_org) then raise exception 'Branchen-Vorlagen übernehmen dürfen Host, Administrator und QM-Leitung'; end if;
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

-- =====================================================================================================
-- RPC: Reihenfolge einer Auswahlliste in einem Schritt speichern (Pfeil hoch/runter verschiebt zwei Einträge –
-- ohne Transaktion könnte die Reihenfolge halb gespeichert bleiben). p_keys = alle item_key der Liste in neuer
-- Reihenfolge, jeder genau einmal (auch deaktivierte). Nur geänderte Zeilen werden geschrieben und protokolliert.
-- Pflegen: Host, Administrator, QM-Leitung (wie pl_update).
-- =====================================================================================================
create or replace function public.picklist_reorder(p_org uuid, p_list text, p_keys text[])
returns integer language plpgsql security definer set search_path = public as $$
declare v_missing text; v_extra text; v_n int;
begin
  if not public.can_approve(p_org) then raise exception 'Auswahllisten pflegen dürfen Host, Administrator und QM-Leitung'; end if;
  if p_keys is null or cardinality(p_keys) = 0 then raise exception 'Reihenfolge ohne Einträge'; end if;
  if (select count(distinct k) from unnest(p_keys) k) <> cardinality(p_keys) then raise exception 'Reihenfolge: Eintrag doppelt angegeben'; end if;
  perform pg_advisory_xact_lock(hashtext('picklist:' || p_org::text || ':' || coalesce(p_list, '')));
  if not exists (select 1 from public.picklist_items where org_id = p_org and list_key = p_list) then raise exception 'Liste % gibt es nicht', p_list; end if;
  select string_agg(x.label, ', ' order by x.sort_order) into v_missing from public.picklist_items x
   where x.org_id = p_org and x.list_key = p_list and not (x.item_key = any(p_keys));
  if v_missing is not null then raise exception 'Reihenfolge unvollständig (fehlt: %) – bitte neu laden', v_missing; end if;
  select string_agg(k, ', ') into v_extra from unnest(p_keys) k
   where not exists (select 1 from public.picklist_items x where x.org_id = p_org and x.list_key = p_list and x.item_key = k);
  if v_extra is not null then raise exception 'Reihenfolge: unbekannter Eintrag % – bitte neu laden', v_extra; end if;
  update public.picklist_items x set sort_order = (o.pos - 1) * 10
    from unnest(p_keys) with ordinality o(k, pos)
   where x.org_id = p_org and x.list_key = p_list and x.item_key = o.k and x.sort_order <> (o.pos - 1) * 10;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- =====================================================================================================
-- RPC: CSV-Import des Artikelstamms in einer Transaktion. Die Vorschau rechnet das Frontend (planArticleImport in
-- src/lib/articles.ts, eine Quelle); hier werden die geplanten Schritte der Zeilen „Neu“ und „Geändert“ geschrieben.
-- Scheitert ein Schritt (z. B. Artikelnummer inzwischen vergeben), wird der ganze Import zurückgerollt; die Meldung
-- nennt Zeile und Artikelnummer. Es gelten alle Regeln der Tabellen (Trigger article_guard, eindeutige Namen …).
--   p_ops = [{ "row": 12, "t": "newProduct", "p": {id, groupCode, name, articleNo, drawingNo, drawingRev, active} },
--            { "row": 13, "t": "newVariant", "v": {id, productId, name, articleNo, drawingNo, drawingRev, active} },
--            { "row": 14, "t": "updProduct", "id": "p-…", "patch": {name?, drawingNo?, drawingRev?, active?} },
--            { "row": 15, "t": "updVariant", "id": "v-…", "patch": {name?, drawingNo?, drawingRev?, active?} }, …]
--   Neue Artikel bekommen immer source = 'csv'. Gruppe und Produkt-Zuordnung ändert der Import nie.
--   p_summary = Text für den Audit-Trail (z. B. „CSV-Import (artikel.csv): 3 neu, 2 geändert, 1 fehlerhafte Zeile übersprungen“)
-- Pflegen: Host, Administrator, QM-Leitung (wie pr_insert / pv_insert).
-- =====================================================================================================
create or replace function public.articles_import(p_org uuid, p_ops jsonb, p_summary text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare x jsonb; d jsonb; v_t text; v_row text; v_no text; v_bad text; v_n int;
        n_np int := 0; n_nv int := 0; n_up int := 0; n_uv int := 0;
begin
  if not public.can_approve(p_org) then raise exception 'Den Artikelstamm pflegen dürfen Host, Administrator und QM-Leitung'; end if;
  if p_ops is null or jsonb_typeof(p_ops) <> 'array' or jsonb_array_length(p_ops) = 0 then raise exception 'Nichts zu übernehmen'; end if;
  if jsonb_array_length(p_ops) > 20000 then raise exception 'Höchstens 20 000 Schritte je Import – Datei bitte aufteilen'; end if;
  perform pg_advisory_xact_lock(hashtext('articles_import:' || p_org::text));
  for x in select * from jsonb_array_elements(p_ops) loop
    v_t := x->>'t'; v_row := coalesce(x->>'row', '?');
    d := case v_t when 'newProduct' then x->'p' when 'newVariant' then x->'v' else x->'patch' end;
    v_no := coalesce(d->>'articleNo', x->>'id', '');
    begin
      if d is null or jsonb_typeof(d) <> 'object' then raise exception 'Schritt ohne Daten'; end if;
      if v_t in ('updProduct', 'updVariant') then
        select string_agg(k, ', ') into v_bad from jsonb_object_keys(d) k where k not in ('name', 'drawingNo', 'drawingRev', 'active');
        if v_bad is not null then raise exception 'Feld % wird beim Import nicht geändert', v_bad; end if;
      end if;
      case v_t
        when 'newProduct' then
          insert into public.products (org_id, product_key, group_code, name, article_no, drawing_no, drawing_rev, active, source)
          values (p_org, d->>'id', d->>'groupCode', btrim(d->>'name'), btrim(coalesce(d->>'articleNo', '')), btrim(coalesce(d->>'drawingNo', '')),
                  btrim(coalesce(d->>'drawingRev', '')), coalesce((d->>'active')::boolean, true), 'csv');
          n_np := n_np + 1;
        when 'newVariant' then
          insert into public.product_variants (org_id, variant_key, product_key, name, article_no, drawing_no, drawing_rev, active, source)
          values (p_org, d->>'id', d->>'productId', btrim(d->>'name'), btrim(coalesce(d->>'articleNo', '')), btrim(coalesce(d->>'drawingNo', '')),
                  btrim(coalesce(d->>'drawingRev', '')), coalesce((d->>'active')::boolean, true), 'csv');
          n_nv := n_nv + 1;
        when 'updProduct' then
          update public.products set name = coalesce(btrim(d->>'name'), name), drawing_no = coalesce(btrim(d->>'drawingNo'), drawing_no),
                 drawing_rev = coalesce(btrim(d->>'drawingRev'), drawing_rev), active = coalesce((d->>'active')::boolean, active)
           where org_id = p_org and product_key = x->>'id';
          get diagnostics v_n = row_count;
          if v_n = 0 then raise exception 'Produkt % nicht gefunden – bitte Vorschau neu laden', x->>'id'; end if;
          n_up := n_up + 1;
        when 'updVariant' then
          update public.product_variants set name = coalesce(btrim(d->>'name'), name), drawing_no = coalesce(btrim(d->>'drawingNo'), drawing_no),
                 drawing_rev = coalesce(btrim(d->>'drawingRev'), drawing_rev), active = coalesce((d->>'active')::boolean, active)
           where org_id = p_org and variant_key = x->>'id';
          get diagnostics v_n = row_count;
          if v_n = 0 then raise exception 'Variante % nicht gefunden – bitte Vorschau neu laden', x->>'id'; end if;
          n_uv := n_uv + 1;
        else raise exception 'Unbekannter Schritt %', coalesce(v_t, '(leer)');
      end case;
    exception when others then
      raise exception 'Import abgebrochen, nichts übernommen – Zeile % (%): %', v_row, coalesce(nullif(v_no, ''), '–'), sqlerrm;
    end;
  end loop;
  if char_length(btrim(coalesce(p_summary, ''))) > 0 then
    perform public.audit_append(p_org, null, 'product', 'csv-import', 'Artikelstamm', 'system', null, left(btrim(p_summary), 2000));
  end if;
  return jsonb_build_object('newProducts', n_np, 'newVariants', n_nv, 'updProducts', n_up, 'updVariants', n_uv);
end $$;


-- =====================================================================================================
-- Rechte auf die neuen Funktionen (bestehende Funktionen behalten ihre Rechte)
-- =====================================================================================================
do $$
declare f text;
begin
  foreach f in array array['public.picklist_reorder(uuid, text, text[])', 'public.articles_import(uuid, jsonb, text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;

-- =====================================================================================================
-- Änderungsprotokoll der Stammdaten: Prüfsumme unabhängig von Zeitzone und Datumsformat (AP 1c, Zusatz)
--
-- Bisher (Format 1) enthielt die Prüfsumme den Zeitstempel als at::text – das hängt von Zeitzone und Datumsformat der
-- schreibenden Sitzung ab; eine Prüfung in einer anderen Sitzung meldete dann fälschlich „manipuliert“. Außerdem waren
-- by_user, by_level, entity_key und action nicht abgedeckt. Neue Einträge (Format 2) rechnen wie audit_log: Zeit immer
-- in UTC mit Mikrosekunden, alle Felder in der Prüfsumme. Bestehende Einträge bleiben unverändert (unveränderliches
-- Protokoll) und werden von master_data_verify nach ihrem Format geprüft. Die Kette läuft über beide Formate weiter.
-- =====================================================================================================
alter table public.master_data_log add column if not exists hash_v smallint not null default 1;
alter table public.master_data_log drop constraint if exists master_data_log_hash_v_check;
alter table public.master_data_log add constraint master_data_log_hash_v_check check (hash_v in (1, 2));

-- Prüfsummen-Text Format 2 (wie audit_payload in core)
create or replace function public.master_data_payload(p_prev text, p_org uuid, p_at timestamptz, p_user uuid, p_name text, p_level text,
  p_entity text, p_key text, p_action text, p_old jsonb, p_new jsonb) returns text
language sql immutable as $$
  select concat_ws('|', coalesce(p_prev, 'GENESIS'), p_org::text, to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
                   coalesce(p_user::text, ''), p_name, coalesce(p_level, ''), p_entity, p_key, p_action,
                   coalesce(p_old::text, ''), p_new::text)
$$;

-- Prüfsummen-Text Format 1 (nur zum Prüfen alter Einträge; p_at_text = at::text der damals schreibenden Sitzung)
create or replace function public.master_data_payload_v1(p_prev text, p_org uuid, p_at_text text, p_name text, p_entity text, p_old jsonb, p_new jsonb) returns text
language sql immutable as $$
  select concat_ws('|', coalesce(p_prev, ''), p_org::text, p_at_text, p_name, p_entity, coalesce(p_old::text, ''), p_new::text)
$$;

create or replace function public.master_data_audit() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_entity text := case tg_table_name when 'departments' then 'department' when 'storage_locations' then 'location' when 'picklist_items' then 'picklist'
                       when 'product_groups' then 'product_group' when 'products' then 'product' when 'product_variants' then 'variant' when 'shifts' then 'shift' else 'settings' end;
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) - array['updated_at','updated_by','created_at','created_by'] end;
  v_new jsonb := to_jsonb(new) - array['updated_at','updated_by','created_at','created_by'];
  v_key text := coalesce(to_jsonb(new)->>'code', (to_jsonb(new)->>'list_key') || '/' || (to_jsonb(new)->>'item_key'), to_jsonb(new)->>'variant_key', to_jsonb(new)->>'product_key', 'settings');
  v_user uuid := auth.uid(); v_level text := coalesce(public.org_level(new.org_id), case when public.is_operator() then 'operator' end);
  v_prev text; v_at timestamptz := now();
begin
  if tg_op = 'UPDATE' and v_old = v_new then return new; end if;            -- nichts Fachliches geändert
  perform pg_advisory_xact_lock(hashtext('master_data_log:' || new.org_id::text));
  select l.hash into v_prev from public.master_data_log l where l.org_id = new.org_id order by l.id desc limit 1;
  insert into public.master_data_log (org_id, at, by_name, by_user, by_level, entity, entity_key, action, old_data, new_data, prev_hash, hash, hash_v)
  values (new.org_id, v_at, new.updated_by, v_user, v_level, v_entity, v_key, lower(tg_op), v_old, v_new, v_prev,
          encode(sha256(convert_to(public.master_data_payload(v_prev, new.org_id, v_at, v_user, new.updated_by, v_level, v_entity, v_key, lower(tg_op), v_old, v_new), 'UTF8')), 'hex'),
          2);
  return new;
end $$;

-- Prüft die Kette einer Firma: Verkettung (prev_hash = Prüfsumme des Vorgängers) und Prüfsumme je Eintrag.
-- Format 1: at::text wird in den Zeitzonen UTC und Firmen-Zeitzone (Datumsformat ISO) nachgerechnet –
-- passt eine davon, gilt der Eintrag als unverändert. legacy = Anzahl geprüfter Einträge im Format 1.
-- Prüfen dürfen Host und Administrator (wie audit_verify) sowie der Betreiber.
create or replace function public.master_data_verify(p_org uuid) returns table (ok boolean, entries bigint, broken_at bigint, legacy bigint)
language plpgsql security definer set search_path = public, extensions set timezone = 'UTC' set datestyle = 'ISO, MDY' as $$
declare r record; v_prev text; n bigint := 0; n1 bigint := 0; v_ok boolean; v_tz text;
        v_zones text[] := array['UTC', coalesce(public.org_timezone(p_org), 'UTC')];
begin
  if not (public.can_admin(p_org) or public.is_operator()) then raise exception 'Prüfen dürfen Host und Administrator'; end if;
  -- Die Zeitzone der aufrufenden Sitzung ist durch das SET der Funktion nicht mehr sichtbar. Geprüft werden UTC
  -- (Standard aller Supabase-Sitzungen, auch SQL-Editor und CLI) und die Firmen-Zeitzone.
  for r in select * from public.master_data_log l where l.org_id = p_org order by l.id loop
    n := n + 1;
    if r.prev_hash is distinct from v_prev then v_ok := false;
    elsif r.hash_v = 2 then
      v_ok := r.hash = encode(sha256(convert_to(public.master_data_payload(r.prev_hash, r.org_id, r.at, r.by_user, r.by_name, r.by_level,
                                                                          r.entity, r.entity_key, r.action, r.old_data, r.new_data), 'UTF8')), 'hex');
    else
      n1 := n1 + 1; v_ok := false;
      foreach v_tz in array v_zones loop
        perform set_config('timezone', v_tz, true);
        if r.hash = encode(digest(public.master_data_payload_v1(r.prev_hash, r.org_id, r.at::text, r.by_name, r.entity, r.old_data, r.new_data), 'sha256'), 'hex') then
          v_ok := true; exit;
        end if;
      end loop;
      perform set_config('timezone', 'UTC', true);
    end if;
    if not v_ok then ok := false; entries := n; broken_at := r.id; legacy := n1; return next; return; end if;
    v_prev := r.hash;
  end loop;
  ok := true; entries := n; broken_at := null; legacy := n1; return next;
end $$;

do $$
declare f text;
begin
  foreach f in array array['public.master_data_verify(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
