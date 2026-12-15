-- =====================================================================================================
-- Phase E, E2-1: Nummernkreise je Firma einstellbar (Präfix, Jahr ja/nein, Stellen 3–6, Jahreswechsel-Reset ja/nein, Zählerstand)
--   · org_settings.number_formats (jsonb): nur Abweichungen vom Standard, Prüfung durch number_formats_error (Check-Constraint).
--     Standard = heutiges Format, ohne Einstellung ändert sich keine Nummer.
--   · number_catalog(): die 15 Nummernarten (Schlüssel, Tabelle, ggf. Art, Modul, Standardformat). Quelle der Wahrheit für die
--     Datenbank; src/lib/numberLogic.ts spiegelt sie (Logik-Test vergleicht beide). Dokumente (doc_kinds), MB-<Jahr>, CL-/LPA-/LIVE-Nummern,
--     Fehlerketten P-NNN und Unterzähler bleiben fest.
--   · number_issue(): einzige Rechenlogik für neue Nummern. Läuft im BEFORE-INSERT-Trigger (qual_number / fach_number rufen sie auf), nimmt
--     einen Advisory-Lock je Firma und Art und erhöht den Zähler im selben Schritt: bricht das Speichern ab, nimmt der Rollback den Zähler
--     mit zurück (keine Lücken), gleichzeitige Tablets bekommen verschiedene Nummern. Stellen werden nie abgeschnitten (lpad).
--   · number_formats_save(): einziger Schreibweg (Host/Administrator, nie Tablet; Betreiber); Audit-Eintrag je geänderter Art mit altem UND
--     neuem Stand. Wechselt eine Art zwischen „Jahr (mit Reset)“ und „fortlaufend“, startet der neue Zähler mindestens beim höchsten
--     bisherigen Stand der Art (über alle Jahre und Formate): keine Kollision, kein Rücksprung.
--   · counter_set(): Zähler nur erhöhen (Absenken nur, solange es noch keinen Datensatz der Art gibt). Audit mit altem und neuem Stand.
--   · number_formats_get(): lesen alle Mitglieder (inkl. Tablet), mit Beispiel, Zählerstand und Zahl der Datensätze.
-- VORAUSSETZUNG: Migrationen bis demo_module_ueberspringen (E1-2).
-- =====================================================================================================

-- ---------- 1. Katalog ----------
-- (Schlüssel = counter_key, Tabelle, Art-Spalte/-Wert oder null, Modul aus feature_catalog, Bezeichnung, Standard: Präfix, Jahr, Stellen, Reset)
create or replace function public.number_catalog()
returns table (key text, tbl text, kind text, module text, label text, prefix text, year boolean, digits int, reset boolean)
language sql immutable set search_path = public, pg_temp as $$
  select * from (values
    ('defect',            'defects',          null::text,   'fehler',    'Fehlermeldungen',   'F',    true,  3, true),
    ('analysis',          'analyses',         null,         'analyse',   'Analysen',          'A',    true,  3, true),
    ('report',            'reports_8d',       null,         '8d',        '8D-Reports',        '8D',   true,  3, true),
    ('sfm',               'sfm_points',       null,         'sfm',       'Shopfloor-Punkte',  'OP',   true,  3, true),
    ('sfm_meeting',       'sfm_meetings',     null,         'sfm',       'Shopfloor-Termine', 'SFM',  true,  3, true),
    ('order',             'inspection_orders', null,        'pruef',     'Prüfaufträge',      'PA',   true,  3, true),
    ('protocol',          'protocols',        null,         'pruef',     'Prüfprotokolle',    'MP',   true,  3, true),
    ('qaudit',            'audits',           null,         'audit',     'Audits',            'AU',   true,  3, true),
    ('projekt',           'projects',         null,         'projekte',  'Projekte',          'PJ',   true,  3, true),
    ('fmea_project',      'fmea_projects',    null,         'fmea',      'FMEA-Projekte',     'PRJ',  true,  3, true),
    ('fmea_doc',          'fmea_docs',        null,         'fmea',      'FMEA-Dokumente',    'FMEA', true,  3, true),
    ('asset_maschine',    'assets',           'maschine',   'anlagen',   'Maschinen',         'AN',   false, 3, true),
    ('asset_pruefmittel', 'assets',           'pruefmittel', 'pruefmittel', 'Prüfmittel',      'PM',   false, 3, true),
    ('risk_risiko',       'risks',            'risiko',     'risiken',   'Risiken',           'R',    false, 3, true),
    ('risk_chance',       'risks',            'chance',     'risiken',   'Chancen',           'C',    false, 3, true)
  ) v (key, tbl, kind, module, label, prefix, year, digits, reset)
$$;

-- Wirksame Formate (Standard + Abweichungen aus p), eine Zeile je Art
create or replace function public.number_format_eff(p jsonb)
returns table (key text, tbl text, kind text, module text, label text, prefix text, year boolean, digits int, reset boolean, custom boolean)
language sql immutable set search_path = public, pg_temp as $$
  select c.key, c.tbl, c.kind, c.module, c.label,
         coalesce(p -> c.key ->> 'prefix', c.prefix),
         coalesce((p -> c.key ->> 'year')::boolean, c.year),
         coalesce((p -> c.key ->> 'digits')::int, c.digits),
         coalesce((p -> c.key ->> 'reset')::boolean, c.reset),
         (p ? c.key)
    from public.number_catalog() c
$$;

-- Prüft number_formats (null = gültig): nur bekannte Arten, vier Felder je Art, Präfix 1–6 Zeichen A–Z/0–9, Stellen 3–6,
-- „Reset nein“ nur mit Jahr, wirksame Präfixe nie doppelt
create or replace function public.number_formats_error(p jsonb) returns text
language plpgsql immutable set search_path = public, pg_temp as $$
declare r record; v_dup text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return 'Die Nummernkreise müssen ein Objekt sein'; end if;
  for r in select e.key, e.value from jsonb_each(p) e loop
    if not exists (select 1 from public.number_catalog() c where c.key = r.key) then return 'Unbekannte Nummernart „' || r.key || '“'; end if;
    if jsonb_typeof(r.value) <> 'object' then return 'Einstellungen von „' || r.key || '“ müssen ein Objekt sein'; end if;
    if exists (select 1 from jsonb_object_keys(r.value) k where k not in ('prefix', 'year', 'digits', 'reset')) then return 'Unbekanntes Feld bei „' || r.key || '“'; end if;
    if jsonb_typeof(r.value -> 'prefix') is distinct from 'string' or (r.value ->> 'prefix') !~ '^[A-Z0-9]{1,6}$' then
      return 'Präfix von „' || r.key || '“: 1 bis 6 Großbuchstaben oder Ziffern'; end if;
    if jsonb_typeof(r.value -> 'year') is distinct from 'boolean' then return 'Jahr von „' || r.key || '“: ja oder nein'; end if;
    if jsonb_typeof(r.value -> 'reset') is distinct from 'boolean' then return 'Jahreswechsel von „' || r.key || '“: ja oder nein'; end if;
    if jsonb_typeof(r.value -> 'digits') is distinct from 'number' or (r.value ->> 'digits') !~ '^[3-6]$' then
      return 'Stellenanzahl von „' || r.key || '“: 3 bis 6'; end if;
    if not (r.value ->> 'year')::boolean and not (r.value ->> 'reset')::boolean then
      return 'Ohne Jahr gibt es keinen Jahreswechsel („' || r.key || '“)'; end if;
  end loop;
  select min(e.prefix) into v_dup from public.number_format_eff(p) e group by e.prefix having count(*) > 1 limit 1;
  if v_dup is not null then return 'Das Präfix „' || v_dup || '“ ist doppelt vergeben'; end if;
  return null;
end $$;

alter table public.org_settings add column if not exists number_formats jsonb not null default '{}';
alter table public.org_settings drop constraint if exists org_settings_number_formats_check;
alter table public.org_settings add constraint org_settings_number_formats_check check (public.number_formats_error(number_formats) is null);

-- Direkte Änderungen (auch durch Administratoren oder SQL) nur innerhalb von number_formats_save
create or replace function public.org_settings_number_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if (tg_op = 'INSERT' and new.number_formats <> '{}'::jsonb) or (tg_op = 'UPDATE' and new.number_formats is distinct from old.number_formats) then
    if coalesce(current_setting('allican.number_write', true), '') <> 'on' then
      raise exception 'Nummernkreise werden nur über number_formats_save geändert' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists org_settings_number_guard on public.org_settings;
create trigger org_settings_number_guard before insert or update on public.org_settings for each row execute function public.org_settings_number_guard();

-- ---------- 2. Hilfen (intern) ----------
-- Zahlenteil als Suchmuster: bei „Jahr mit Reset“ und gegebenem Jahr nur dieses Jahr, sonst beliebige vier Ziffern
create or replace function public.number_regex(p_prefix text, p_year boolean, p_reset boolean, p_in_year int default null) returns text
language sql immutable set search_path = public, pg_temp as $$
  select '^' || p_prefix || '-' || case when p_year then case when p_reset and p_in_year is not null then p_in_year::text else '\d{4}' end || '-' else '' end || '(\d{1,9})$'
$$;

create or replace function public.number_text(p_prefix text, p_year boolean, p_digits int, p_in_year int, p_n int) returns text
language sql immutable set search_path = public, pg_temp as $$
  select p_prefix || '-' || case when p_year then p_in_year::text || '-' else '' end || lpad(p_n::text, greatest(p_digits, char_length(p_n::text)), '0')
$$;

create or replace function public.number_kind_filter(p_kind text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case when p_kind is null then '' else format(' and kind::text = %L', p_kind) end
$$;

-- Beschreibung des Formats für Anzeige und Audit: F-JJJJ-001
create or replace function public.number_pattern(p_prefix text, p_year boolean, p_digits int) returns text
language sql immutable set search_path = public, pg_temp as $$
  select p_prefix || '-' || case when p_year then 'JJJJ-' else '' end || lpad('1', p_digits, '0')
$$;

-- Aktueller Zustand einer Art: Zähler (Zeile des aktuellen Zählerbereichs), höchste Laufnummer in den Datensätzen dieses Bereichs, Datensätze
create or replace function public.number_state(p_org uuid, p_key text, out bucket int, out counter int, out rows_max int, out rows_n bigint, out hi_all int)
language plpgsql security definer set search_path = public, pg_temp as $$
declare c record; s jsonb; v_year int := extract(year from public.org_today(p_org))::int;
begin
  select number_formats into s from public.org_settings where org_id = p_org;
  select * into c from public.number_format_eff(coalesce(s, '{}'::jsonb)) e where e.key = p_key;
  if c.key is null then raise exception 'Unbekannte Nummernart' using errcode = '23514'; end if;
  bucket := case when c.year and c.reset then v_year else 0 end;
  select coalesce(max(o.value), 0) into counter from public.org_counters o where o.org_id = p_org and o.counter_key = p_key and o.year = bucket;
  execute format('select coalesce(max((substring(nr from %L))::int), 0), count(*) from public.%I where org_id = $1 %s',
                 public.number_regex(c.prefix, c.year, c.reset, case when c.year and c.reset then v_year end), c.tbl, public.number_kind_filter(c.kind))
    into rows_max, rows_n using p_org;
  -- Alle Datensätze der Art (jedes Format, jedes Jahr), für den Formatwechsel
  execute format('select coalesce(max((substring(nr from ''-(\d{1,9})$''))::int), 0), count(*) from public.%I where org_id = $1 %s', c.tbl, public.number_kind_filter(c.kind))
    into hi_all, rows_n using p_org;
  hi_all := greatest(hi_all, coalesce((select max(o.value) from public.org_counters o where o.org_id = p_org and o.counter_key = p_key), 0));
end $$;

-- ---------- 3. Nummer vergeben (intern; nur aus den Trigger-Funktionen) ----------
-- p_mode 'overwrite' (Qualitätsdaten): nur eigene Nummer im Format von Bearbeiter+/Betreiber bleibt, alles andere wird vom Server vergeben.
--        'keep' (Anlagen, Risiken): jede nicht leere Nummer bleibt; passt sie ins Format, zieht sie den Zähler mit (sonst Fehler ohne Recht).
create or replace function public.number_issue(p_org uuid, p_key text, p_nr text, p_mode text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare c record; s jsonb; v_year int := extract(year from public.org_today(p_org))::int; v_bucket int; v_max int; v_n int; v_nr text;
        v_pat text; v_given_year int; v_given int; v_loop int := 0; v_taken boolean;
begin
  select number_formats into s from public.org_settings where org_id = p_org;
  select * into c from public.number_format_eff(coalesce(s, '{}'::jsonb)) e where e.key = p_key;
  if c.key is null then raise exception 'Unbekannte Nummernart %', p_key using errcode = '23514'; end if;
  perform pg_advisory_xact_lock(hashtext('number_issue:' || p_org::text || ':' || p_key));
  p_nr := coalesce(btrim(p_nr), '');
  -- Eigene Nummer im aktuellen Format: Zähler mitziehen (Demo-Daten, Übernahme)
  v_pat := '^' || c.prefix || '-' || case when c.year then '(\d{4})-' else '' end || '(\d{1,9})$';
  if p_nr ~ v_pat then
    if public.can_edit(p_org) or public.is_operator() then
      v_given_year := case when c.year then (substring(p_nr from v_pat))::int end;
      v_given := (substring(p_nr from '-(\d{1,9})$'))::int;
      v_bucket := case when c.year and c.reset then v_given_year else 0 end;
      if v_bucket <> 0 and v_bucket not between 2000 and 2999 then return p_nr; end if;
      insert into public.org_counters as o (org_id, counter_key, year, value) values (p_org, p_key, v_bucket, v_given)
      on conflict (org_id, counter_key, year) do update set value = greatest(o.value, excluded.value), updated_at = now();
      return p_nr;
    elsif p_mode = 'keep' then
      raise exception 'Keine Berechtigung für Nummernkreise';
    end if;
  elsif p_mode = 'keep' and p_nr <> '' then
    return p_nr;
  end if;
  -- Nummer vom Server
  v_bucket := case when c.year and c.reset then v_year else 0 end;
  execute format('select coalesce(max((substring(nr from %L))::int), 0) from public.%I where org_id = $1 %s',
                 public.number_regex(c.prefix, c.year, c.reset, case when c.year and c.reset then v_year end), c.tbl, public.number_kind_filter(c.kind))
    into v_max using p_org;
  insert into public.org_counters as o (org_id, counter_key, year, value) values (p_org, p_key, v_bucket, v_max + 1)
  on conflict (org_id, counter_key, year) do update set value = greatest(o.value + 1, v_max + 1), updated_at = now()
  returning o.value into v_n;
  loop
    v_nr := public.number_text(c.prefix, c.year, c.digits, v_year, v_n);
    execute format('select exists (select 1 from public.%I where org_id = $1 and nr = $2)', c.tbl) into v_taken using p_org, v_nr;
    exit when not v_taken;
    v_loop := v_loop + 1;
    if v_loop > 10000 then raise exception 'Keine freie Nummer gefunden' using errcode = '23505'; end if;
    update public.org_counters o set value = o.value + 1, updated_at = now() where o.org_id = p_org and o.counter_key = p_key and o.year = v_bucket returning o.value into v_n;
  end loop;
  return v_nr;
end $$;

-- Trigger der Qualitätsdaten (Fehler, Analyse, 8D, Shopfloor, Prüfen, Audits, Projekte, FMEA): Argument 2 = Zähler-Schlüssel
create or replace function public.qual_number() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.nr := public.number_issue(new.org_id, tg_argv[1], new.nr, 'overwrite');
  return new;
end $$;

-- Trigger von Anlagen, Risiken/Chancen und Managementbewertung (MB-<Jahr> bleibt fest)
create or replace function public.fach_number() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_table_name = 'management_reviews' then
    if coalesce(btrim(new.nr), '') = '' then new.nr := 'MB-' || new.year; end if;
    return new;
  end if;
  new.nr := public.number_issue(new.org_id, case when tg_table_name = 'assets' then 'asset_' else 'risk_' end || new.kind::text, new.nr, 'keep');
  return new;
end $$;

-- ---------- 4. Lesen ----------
create or replace function public.number_formats_get(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s jsonb; v jsonb; v_year int;
begin
  if not (public.is_member(p_org) or public.is_operator()) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  select number_formats into s from public.org_settings where org_id = p_org;
  v_year := extract(year from public.org_today(p_org))::int;
  select coalesce(jsonb_agg(jsonb_build_object(
      'key', e.key, 'label', e.label, 'module', e.module, 'prefix', e.prefix, 'year', e.year, 'digits', e.digits, 'reset', e.reset, 'custom', e.custom,
      'counter', greatest(st.counter, st.rows_max), 'next', greatest(st.counter, st.rows_max) + 1, 'records', st.rows_n,
      'example', public.number_text(e.prefix, e.year, e.digits, v_year, greatest(st.counter, st.rows_max) + 1)) order by cat.ord), '[]'::jsonb)
    into v
    from public.number_format_eff(coalesce(s, '{}'::jsonb)) e
    join (select c.key, row_number() over () as ord from public.number_catalog() c) cat on cat.key = e.key
    cross join lateral public.number_state(p_org, e.key) st;
  return v;
end $$;

-- ---------- 5. Speichern (einziger Schreibweg) ----------
create or replace function public.number_formats_save(p_org uuid, p_formats jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_old jsonb; v_new jsonb; r record; o record; n record; v_changed int := 0; v_by text; v_year int := extract(year from public.org_today(p_org))::int;
        v_hi int; v_bucket_new int; v_bucket_old int; v_item jsonb;
begin
  if not (public.is_operator() or (public.can_admin(p_org) and not public.is_device(p_org))) then
    raise exception 'Nummernkreise ändern nur Host und Administratoren' using errcode = '42501';
  end if;
  if p_formats is null or jsonb_typeof(p_formats) <> 'object' then raise exception 'Nummernkreise als Objekt je Art angeben' using errcode = '23514'; end if;
  if not exists (select 1 from public.organizations where id = p_org) then raise exception 'Firma nicht gefunden' using errcode = '23503'; end if;
  insert into public.org_settings (org_id, erp_name, updated_by) values (p_org, '', public.actor_name(p_org)) on conflict (org_id) do nothing;
  select number_formats into v_old from public.org_settings where org_id = p_org for update;
  -- Neuer Stand = alter Stand mit den übergebenen Arten (Präfix großgeschrieben; ohne Jahr ist der Reset neutral „ja“), zuerst prüfen,
  -- danach Standardwerte entfernen (gespeichert werden nur Abweichungen)
  select coalesce(jsonb_object_agg(k, val), '{}'::jsonb) into v_item from (
    select e.key as k, e.value as val from jsonb_each(v_old) e where not p_formats ? e.key
    union all
    select e.key, case when jsonb_typeof(e.value) = 'object' then jsonb_strip_nulls(jsonb_build_object(
        'prefix', case when jsonb_typeof(e.value -> 'prefix') = 'string' then to_jsonb(upper(btrim(e.value ->> 'prefix'))) end,
        'year', e.value -> 'year', 'digits', e.value -> 'digits',
        'reset', case when e.value -> 'year' = 'false'::jsonb then 'true'::jsonb else e.value -> 'reset' end)) else e.value end
      from jsonb_each(p_formats) e
  ) x;
  if public.number_formats_error(v_item) is not null then
    raise exception 'Nummernkreise ungültig: %', public.number_formats_error(v_item) using errcode = '23514';
  end if;
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) into v_new from jsonb_each(v_item) e
   where not exists (select 1 from public.number_catalog() c where c.key = e.key
     and (e.value ->> 'prefix') = c.prefix and (e.value ->> 'year')::boolean = c.year and (e.value ->> 'digits')::int = c.digits and (e.value ->> 'reset')::boolean = c.reset);
  if v_new = v_old then return public.number_formats_get(p_org); end if;
  v_by := public.actor_name(p_org);
  for o in select * from public.number_format_eff(v_old) loop
    select * into n from public.number_format_eff(v_new) e where e.key = o.key;
    continue when (o.prefix, o.year, o.digits, o.reset) is not distinct from (n.prefix, n.year, n.digits, n.reset);
    v_changed := v_changed + 1;
    perform pg_advisory_xact_lock(hashtext('number_issue:' || p_org::text || ':' || o.key));
    v_bucket_old := case when o.year and o.reset then v_year else 0 end;
    v_bucket_new := case when n.year and n.reset then v_year else 0 end;
    v_hi := null;
    if v_bucket_old <> v_bucket_new then
      -- Wechsel Jahr ↔ fortlaufend: neuer Zähler startet mindestens beim höchsten bisherigen Stand der Art (alle Jahre, alle Formate)
      select st.hi_all into v_hi from public.number_state(p_org, o.key) st;
      insert into public.org_counters as c (org_id, counter_key, year, value) values (p_org, o.key, v_bucket_new, v_hi)
      on conflict (org_id, counter_key, year) do update set value = greatest(c.value, excluded.value), updated_at = now();
    end if;
    perform public.audit_append(p_org, null, 'settings', p_org::text, '', 'update',
      jsonb_build_object(o.key, jsonb_build_object(
        'old', jsonb_build_object('prefix', o.prefix, 'year', o.year, 'digits', o.digits, 'reset', o.reset),
        'new', jsonb_build_object('prefix', n.prefix, 'year', n.year, 'digits', n.digits, 'reset', n.reset))
        || case when v_hi is not null then jsonb_build_object('counter_min', v_hi) else '{}'::jsonb end),
      'Nummernkreis „' || o.label || '“: ' || public.number_pattern(o.prefix, o.year, o.digits) || ' → ' || public.number_pattern(n.prefix, n.year, n.digits)
        || case when v_hi is not null then ' (Zähler startet mindestens bei ' || v_hi || ')' else '' end);
  end loop;
  perform set_config('allican.number_write', 'on', true);
  update public.org_settings set number_formats = v_new, updated_by = v_by where org_id = p_org;
  perform set_config('allican.number_write', '', true);
  return public.number_formats_get(p_org);
end $$;

-- ---------- 6. Zähler setzen (nur erhöhen) ----------
-- p_next = nächste zu vergebende Laufnummer. Erhöhen immer; Absenken nur, solange kein Datensatz der Art existiert.
create or replace function public.counter_set(p_org uuid, p_key text, p_next integer) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare st record; c record; s jsonb; v_cur int; v_new int; v_label text;
begin
  if not (public.is_operator() or (public.can_admin(p_org) and not public.is_device(p_org))) then
    raise exception 'Zählerstände ändern nur Host und Administratoren' using errcode = '42501';
  end if;
  select number_formats into s from public.org_settings where org_id = p_org;
  select * into c from public.number_format_eff(coalesce(s, '{}'::jsonb)) e where e.key = p_key;
  if c.key is null then raise exception 'Unbekannte Nummernart' using errcode = '23514'; end if;
  if p_next is null or p_next < 1 or p_next > 99999999 then raise exception 'Die nächste Nummer muss zwischen 1 und 99999999 liegen' using errcode = '23514'; end if;
  perform pg_advisory_xact_lock(hashtext('number_issue:' || p_org::text || ':' || p_key));
  select * into st from public.number_state(p_org, p_key);
  v_cur := greatest(st.counter, st.rows_max);
  v_new := p_next - 1;
  if v_new = v_cur and st.counter = v_cur then return jsonb_build_object('key', p_key, 'counter', v_cur, 'next', v_cur + 1, 'changed', false); end if;
  if v_new < v_cur and st.rows_n > 0 then
    raise exception 'Der Zähler lässt sich nur erhöhen: Für „%“ gibt es schon Datensätze, höchste Nummer %. Nächste Nummer mindestens %.', c.label, v_cur, v_cur + 1 using errcode = '23514';
  end if;
  insert into public.org_counters as o (org_id, counter_key, year, value) values (p_org, p_key, st.bucket, v_new)
  on conflict (org_id, counter_key, year) do update set value = case when st.rows_n = 0 then excluded.value else greatest(o.value, excluded.value) end, updated_at = now();
  perform public.audit_append(p_org, null, 'settings', p_org::text, '', 'update',
    jsonb_build_object('counter:' || p_key, jsonb_build_object('old', v_cur, 'new', v_new)),
    'Nummernkreis „' || c.label || '“: nächste Nummer ' || (v_cur + 1) || ' → ' || p_next);
  return jsonb_build_object('key', p_key, 'counter', v_new, 'next', p_next, 'changed', true);
end $$;

-- ---------- 7. Rechte ----------
do $$
declare f text;
begin
  foreach f in array array[
    'public.number_catalog()', 'public.number_format_eff(jsonb)', 'public.number_formats_error(jsonb)', 'public.number_regex(text, boolean, boolean, integer)',
    'public.number_text(text, boolean, integer, integer, integer)', 'public.number_pattern(text, boolean, integer)', 'public.number_kind_filter(text)', 'public.number_state(uuid, text)', 'public.number_issue(uuid, text, text, text)',
    'public.qual_number()', 'public.fach_number()', 'public.org_settings_number_guard()',
    'public.number_formats_get(uuid)', 'public.number_formats_save(uuid, jsonb)', 'public.counter_set(uuid, text, integer)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('revoke all on function %s from service_role', f); end if;
  end loop;
  -- Katalog und Prüffunktion (reine Funktionen) für Anwender, Lesen/Schreiben nur über die RPCs
  foreach f in array array['public.number_catalog()', 'public.number_format_eff(jsonb)', 'public.number_formats_error(jsonb)',
                           'public.number_formats_get(uuid)', 'public.number_formats_save(uuid, jsonb)', 'public.counter_set(uuid, text, integer)'] loop
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
