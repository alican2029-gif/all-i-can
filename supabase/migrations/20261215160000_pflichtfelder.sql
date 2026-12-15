-- =====================================================================================================
-- Phase E, E2-4: Pflichtfelder je Firma einstellbar (erster Umfang: Fehlermeldung und Dokument)
--   · required_catalog(): Formular, Feld, Tabelle/Spalte, Art der Prüfung, erlaubte Stufen, Standard (= heutiges Browser-Verhalten),
--     Kern (fest, nicht abschaltbar). Quelle der Wahrheit für die Datenbank; src/lib/requiredLogic.ts spiegelt sie (Test vergleicht beide).
--   · org_settings.required_fields (jsonb): { <Formular>: { since, fields: { <Feld>: 'aus' | 'anlegen' | 'abschliessen' } } }.
--     Ein Formular ohne Eintrag wird am Server NICHT geprüft (nur im Browser, mit den Standardwerten); gespeichert wird erst beim
--     „Aktivieren“ durch Host/Administrator (required_fields_save), nie durch Datenbankänderungen von außen (Guard-Trigger).
--   · Stufe „anlegen“: beim INSERT, nur direkte Spalten der Haupttabelle (nie Kind-Tabellen/Fotos: Fotos kommen erst nach dem INSERT).
--     Stufe „abschliessen“: beim Statuswechsel in den Zielstatus (Fehler: freigegeben, Dokumentfassung: gueltig) – gilt für jeden Abschluss ab
--     Aktivierung, auch bei früher angelegten Datensätzen. Wird ein Datensatz direkt im Zielstatus angelegt, greifen beide Stufen.
--     Updates, die den Zielstatus nicht berühren, werden nie blockiert (Bestandsschutz). Fotos zählen nur bei „abschliessen“.
--   · Betreiber (is_operator: Demo-Befüllung, Einrichtung) sind ausgenommen. Feste Kernregeln (z. B. Fehlerart nicht leer) bleiben unverändert.
--   · required_fields_get(): alle Mitglieder; required_fields_save(): nur Host/Administrator (nie Tablet), Audit mit altem und neuem Stand.
-- VORAUSSETZUNG: Migrationen bis nummernkreise (E2-1).
-- =====================================================================================================

-- ---------- 1. Katalog ----------
-- (Formular, Feld, Bezeichnung, Modul, Tabelle, Spalte, Prüfart, Mindestlänge, Bedingung Schlüssel/Wert, Ersatzspalte, erlaubte Stufen, Standard, Kern, Reihenfolge)
create or replace function public.required_catalog()
returns table (form text, field text, label text, module text, tbl text, col text, vtype text, min_len int, cond_key text, cond_val text, alt_col text, allowed text[], def text, core boolean, ord int)
language sql immutable set search_path = public, pg_temp as $$
  select * from (values
    ('defect', 'article',       'Artikel / Bauteil',            'fehler', 'defects', 'article',       'text',   2,  null::text, null::text, null::text, '{aus,anlegen,abschliessen}'::text[], 'anlegen', false, 10),
    ('defect', 'batch',         'Charge oder Auftragsnummer',   'fehler', 'defects', 'batch',         'text',   3,  null, null, null, '{aus,anlegen,abschliessen}', 'anlegen', false, 20),
    ('defect', 'error_type',    'Fehlerart',                    'fehler', 'defects', 'error_type',    'text',   1,  null, null, null, '{anlegen}',                  'anlegen', true,  30),
    ('defect', 'location',      'Fehlerort',                    'fehler', 'defects', 'location',      'text',   1,  null, null, null, '{aus,anlegen,abschliessen}', 'anlegen', false, 40),
    ('defect', 'blocked',       'Sperre ja/nein',               'fehler', 'defects', 'blocked',       'bool',   0,  null, null, null, '{aus,anlegen,abschliessen}', 'anlegen', false, 50),
    ('defect', 'description',   'Fehlerbeschreibung (mind. 15 Zeichen)', 'fehler', 'defects', 'description', 'text', 15, null, null, null, '{aus,anlegen,abschliessen}', 'anlegen', false, 60),
    ('defect', 'qty',           'Menge',                        'fehler', 'defects', 'qty',           'num',    0,  null, null, null, '{aus,anlegen,abschliessen}', 'aus',     false, 70),
    ('defect', 'photos',        'Foto (mind. eines)',           'fehler', 'defects', 'id',            'photos', 0,  null, null, null, '{aus,anlegen,abschliessen}', 'anlegen', false, 80),
    ('defect', 'product_group', 'Produktgruppe (Reklamation)',  'fehler', 'defects', 'product_group', 'text',   1,  'origin', 'reklamation', null, '{aus,anlegen,abschliessen}', 'anlegen', false, 90),
    ('defect', 'fehlerbild',    'Fehlerbild (Reklamation)',     'fehler', 'defects', 'fehlerbild',    'text',   1,  'origin', 'reklamation', 'fehlerbild_proposal', '{aus,anlegen,abschliessen}', 'anlegen', false, 100),
    ('defect', 'delivery_date', 'Lieferdatum (Reklamation)',    'fehler', 'defects', 'delivery_date', 'date',   0,  'origin', 'reklamation', null, '{aus,anlegen,abschliessen}', 'anlegen', false, 110),
    ('document', 'title',         'Titel',                      'dokumente', 'documents', 'title',      'text', 1,  null, null, null, '{anlegen}',          'anlegen', true,  10),
    ('document', 'kind',          'Dokumentart',                'dokumente', 'documents', 'kind',       'text', 1,  null, null, null, '{anlegen}',          'anlegen', true,  20),
    ('document', 'owner',         'Verantwortlich für den Inhalt', 'dokumente', 'documents', 'owner',   'text', 1,  null, null, null, '{aus,anlegen}',      'anlegen', false, 30),
    ('document', 'issuer',        'Herausgeber (externe Dokumente)', 'dokumente', 'documents', 'issuer', 'text', 1, 'kind', 'EXT', null, '{aus,anlegen}', 'anlegen', false, 40),
    ('document', 'process',       'Prozess',                    'dokumente', 'documents', 'process',    'text', 1,  null, null, null, '{aus,anlegen}',      'aus',     false, 50),
    ('document', 'purpose',       'Zweck der Fassung',          'dokumente', 'document_revisions', 'purpose', 'text', 3, 'doc_mode', 'text', null, '{aus,abschliessen}', 'aus', false, 60),
    ('document', 'scope',         'Geltungsbereich der Fassung', 'dokumente', 'document_revisions', 'scope', 'text', 3, 'doc_mode', 'text', null, '{aus,abschliessen}', 'aus', false, 70)
  ) v (form, field, label, module, tbl, col, vtype, min_len, cond_key, cond_val, alt_col, allowed, def, core, ord)
$$;

-- Formulare: Bezeichnung, Modul
create or replace function public.required_forms()
returns table (form text, label text, module text, target_label text)
language sql immutable set search_path = public, pg_temp as $$
  select * from (values
    ('defect',   'Fehlermeldung', 'fehler',    'Abschluss (Status „freigegeben“)'),
    ('document', 'Dokument',      'dokumente', 'Freigabe einer Fassung (Status „gültig“)')
  ) v (form, label, module, target_label)
$$;

-- Prüft required_fields (null = gültig)
create or replace function public.required_fields_error(p jsonb) returns text
language plpgsql immutable set search_path = public, pg_temp as $$
declare r record; f record; c record;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return 'Die Pflichtfelder müssen ein Objekt sein'; end if;
  for r in select e.key, e.value from jsonb_each(p) e loop
    if not exists (select 1 from public.required_forms() x where x.form = r.key) then return 'Unbekanntes Formular „' || r.key || '“'; end if;
    if jsonb_typeof(r.value) <> 'object' or jsonb_typeof(r.value -> 'fields') is distinct from 'object' then return 'Einstellungen von „' || r.key || '“ ungültig'; end if;
    if exists (select 1 from jsonb_object_keys(r.value) k where k not in ('since', 'fields')) then return 'Unbekanntes Feld bei „' || r.key || '“'; end if;
    if jsonb_typeof(r.value -> 'since') is distinct from 'string' or (r.value ->> 'since') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}' then return 'Aktivierungszeitpunkt von „' || r.key || '“ fehlt'; end if;
    for f in select e.key, e.value from jsonb_each(r.value -> 'fields') e loop
      select * into c from public.required_catalog() k where k.form = r.key and k.field = f.key;
      if c.field is null then return 'Unbekanntes Pflichtfeld „' || r.key || '.' || f.key || '“'; end if;
      if c.core then return 'Kernfeld „' || c.label || '“ ist fest und nicht einstellbar'; end if;
      if jsonb_typeof(f.value) <> 'string' or not ((f.value #>> '{}') = any (c.allowed)) then return 'Stufe von „' || c.label || '“ nicht erlaubt'; end if;
    end loop;
  end loop;
  return null;
end $$;

alter table public.org_settings add column if not exists required_fields jsonb not null default '{}';
alter table public.org_settings drop constraint if exists org_settings_required_fields_check;
alter table public.org_settings add constraint org_settings_required_fields_check check (public.required_fields_error(required_fields) is null);

create or replace function public.org_settings_required_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if (tg_op = 'INSERT' and new.required_fields <> '{}'::jsonb) or (tg_op = 'UPDATE' and new.required_fields is distinct from old.required_fields) then
    if coalesce(current_setting('allican.required_write', true), '') <> 'on' then
      raise exception 'Pflichtfelder werden nur über required_fields_save geändert' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists org_settings_required_guard on public.org_settings;
create trigger org_settings_required_guard before insert or update on public.org_settings for each row execute function public.org_settings_required_guard();

-- ---------- 2. Prüfung (intern) ----------
-- Erstes fehlendes Pflichtfeld der Stufe (Bezeichnung) oder null. p_stage: 'anlegen' | 'abschliessen' | 'beide'.
-- Prüft nur direkte Spalten der Zeile (p_row = to_jsonb(Zeile), ggf. mit Zusatzschlüsseln); Fotos nur in der Stufe „abschliessen“.
create or replace function public.required_missing(p_org uuid, p_form text, p_tbl text, p_row jsonb, p_stage text) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare cfg jsonb; f record; lvl text; v jsonb; ok boolean;
begin
  select required_fields -> p_form into cfg from public.org_settings where org_id = p_org;
  if cfg is null then return null; end if;
  for f in select * from public.required_catalog() k where k.form = p_form and k.tbl = p_tbl and not k.core order by k.ord loop
    lvl := coalesce(cfg -> 'fields' ->> f.field, f.def);
    if not ((p_stage in ('anlegen', 'beide') and lvl = 'anlegen' and f.vtype <> 'photos') or (p_stage in ('abschliessen', 'beide') and lvl = 'abschliessen')) then continue; end if;
    if f.cond_key is not null and (p_row ->> f.cond_key) is distinct from f.cond_val then continue; end if;
    v := p_row -> f.col;
    ok := case f.vtype
      when 'text' then char_length(btrim(coalesce(p_row ->> f.col, ''))) >= f.min_len
                       or (f.alt_col is not null and char_length(btrim(coalesce(p_row ->> f.alt_col, ''))) >= 1)
      when 'bool' then jsonb_typeof(v) = 'boolean'
      when 'num' then jsonb_typeof(v) = 'number'
      when 'date' then jsonb_typeof(v) = 'string'
      when 'photos' then exists (select 1 from public.defect_photos ph where ph.defect_id = (p_row ->> 'id')::uuid and ph.active)
      else true end;
    if not coalesce(ok, false) then return f.label; end if;
  end loop;
  return null;
end $$;

-- Trigger: Fehlermeldungen (Ziel „freigegeben“), Dokumente (nur Anlegen) und Dokumentfassungen (Ziel „gueltig“)
create or replace function public.required_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_form text := tg_argv[0]; v_target text := tg_argv[1]; v_row jsonb := to_jsonb(new); v_stage text; v_miss text; v_org uuid := (to_jsonb(new) ->> 'org_id')::uuid;
begin
  if public.is_operator() then return new; end if;                              -- Demo-Befüllung und Einrichtung
  if tg_table_name = 'document_revisions' then
    v_row := v_row || jsonb_build_object('doc_mode', (select d.mode from public.documents d where d.id = new.document_id));
  end if;
  if tg_op = 'INSERT' then
    v_stage := case when v_target <> '' and (v_row ->> 'status') = v_target then 'beide' else 'anlegen' end;
  elsif v_target <> '' and (v_row ->> 'status') = v_target and (to_jsonb(old) ->> 'status') is distinct from v_target then
    v_stage := 'abschliessen';
  else
    return new;                                                                  -- Änderungen ohne Statuswechsel in den Zielstatus: nie blockieren
  end if;
  v_miss := public.required_missing(v_org, v_form, tg_table_name, v_row, v_stage);
  if v_miss is not null then
    raise exception 'Pflichtfeld fehlt: %', v_miss using errcode = '23514', detail = v_form || '.' || tg_table_name || ':' || v_stage;
  end if;
  return new;
end $$;
drop trigger if exists ad_required on public.defects;
create trigger ad_required before insert or update on public.defects for each row execute function public.required_guard('defect', 'freigegeben');
drop trigger if exists ad_required on public.documents;
create trigger ad_required before insert on public.documents for each row execute function public.required_guard('document', '');
drop trigger if exists ad_required on public.document_revisions;
create trigger ad_required before insert or update on public.document_revisions for each row execute function public.required_guard('document', 'gueltig');

-- ---------- 3. Lesen ----------
create or replace function public.required_fields_get(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s jsonb;
begin
  if not (public.is_member(p_org) or public.is_operator()) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  select required_fields into s from public.org_settings where org_id = p_org;
  s := coalesce(s, '{}'::jsonb);
  return coalesce((select jsonb_agg(jsonb_build_object(
      'form', x.form, 'label', x.label, 'module', x.module, 'target', x.target_label,
      'active', s ? x.form, 'since', s -> x.form -> 'since',
      'fields', (select coalesce(jsonb_agg(jsonb_build_object(
          'field', k.field, 'label', k.label, 'core', k.core, 'allowed', to_jsonb(k.allowed), 'def', k.def,
          'level', case when k.core then 'anlegen' else coalesce(s -> x.form -> 'fields' ->> k.field, k.def) end,
          'cond', case when k.cond_key is null then null else k.cond_key || '=' || k.cond_val end) order by k.ord), '[]'::jsonb)
        from public.required_catalog() k where k.form = x.form)) order by x.form)
    from public.required_forms() x), '[]'::jsonb);
end $$;

-- ---------- 4. Speichern (einziger Schreibweg) ----------
-- p_fields = Stufe je Feld (nur nicht-Kernfelder; fehlende Felder behalten Standard bzw. bisherigen Wert) oder null = Server-Prüfung ausschalten.
create or replace function public.required_fields_save(p_org uuid, p_form text, p_fields jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_old jsonb; v_cfg jsonb; v_fields jsonb; v_new jsonb; v_active boolean; v_label text; v_changes jsonb := '{}'::jsonb; f record; v_o text; v_n text; v_n_changed int := 0; v_since text;
begin
  if not (public.is_operator() or (public.can_admin(p_org) and not public.is_device(p_org))) then
    raise exception 'Pflichtfelder ändern nur Host und Administratoren' using errcode = '42501';
  end if;
  select x.label into v_label from public.required_forms() x where x.form = p_form;
  if v_label is null then raise exception 'Unbekanntes Formular' using errcode = '23514'; end if;
  if p_fields is not null and jsonb_typeof(p_fields) <> 'object' then raise exception 'Pflichtfelder als Objekt je Feld angeben' using errcode = '23514'; end if;
  if not exists (select 1 from public.organizations where id = p_org) then raise exception 'Firma nicht gefunden' using errcode = '23503'; end if;
  insert into public.org_settings (org_id, erp_name, updated_by) values (p_org, '', public.actor_name(p_org)) on conflict (org_id) do nothing;
  select required_fields into v_old from public.org_settings where org_id = p_org for update;
  v_active := v_old ? p_form;
  if p_fields is null then                                                       -- Server-Prüfung ausschalten
    if not v_active then return public.required_fields_get(p_org); end if;
    v_new := v_old - p_form;
    perform public.audit_append(p_org, null, 'settings', p_org::text, '', 'update',
      jsonb_build_object('required:' || p_form, jsonb_build_object('old', 'aktiv', 'new', 'aus')), 'Pflichtfelder „' || v_label || '“: Server-Prüfung ausgeschaltet');
  else
    -- Stufen übernehmen: bisherige Werte, dann die übergebenen; Standardwerte werden mitgespeichert (Aktivierung = ausdrücklicher Stand)
    select coalesce(jsonb_object_agg(k.field, to_jsonb(coalesce(p_fields ->> k.field, v_old -> p_form -> 'fields' ->> k.field, k.def))), '{}'::jsonb) into v_fields
      from public.required_catalog() k where k.form = p_form and not k.core;
    if exists (select 1 from jsonb_object_keys(p_fields) pk where not exists (select 1 from public.required_catalog() k where k.form = p_form and k.field = pk and not k.core)) then
      raise exception 'Pflichtfelder ungültig: Unbekanntes oder festes Feld' using errcode = '23514';
    end if;
    v_since := coalesce(v_old -> p_form ->> 'since', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'));
    v_cfg := jsonb_build_object('since', v_since, 'fields', v_fields);
    v_new := v_old || jsonb_build_object(p_form, v_cfg);
    if public.required_fields_error(v_new) is not null then
      raise exception 'Pflichtfelder ungültig: %', public.required_fields_error(v_new) using errcode = '23514';
    end if;
    if v_active and v_new = v_old then return public.required_fields_get(p_org); end if;
    for f in select * from public.required_catalog() k where k.form = p_form and not k.core order by k.ord loop
      v_o := coalesce(v_old -> p_form -> 'fields' ->> f.field, f.def); v_n := v_fields ->> f.field;
      if v_o is distinct from v_n then v_changes := v_changes || jsonb_build_object(f.field, jsonb_build_object('old', v_o, 'new', v_n)); v_n_changed := v_n_changed + 1; end if;
    end loop;
    perform public.audit_append(p_org, null, 'settings', p_org::text, '', 'update',
      jsonb_build_object('required:' || p_form, jsonb_build_object('active', jsonb_build_object('old', v_active, 'new', true), 'fields', v_changes)),
      'Pflichtfelder „' || v_label || '“: ' || case when v_active then 'geändert' else 'Server-Prüfung aktiviert' end || ' (' || v_n_changed || ' Stufe' || case when v_n_changed = 1 then '' else 'n' end || ' anders als zuvor)');
  end if;
  perform set_config('allican.required_write', 'on', true);
  update public.org_settings set required_fields = v_new where org_id = p_org;
  perform set_config('allican.required_write', '', true);
  return public.required_fields_get(p_org);
end $$;

-- ---------- 5. Rechte ----------
do $$
declare f text;
begin
  foreach f in array array['public.required_catalog()', 'public.required_forms()', 'public.required_fields_error(jsonb)', 'public.org_settings_required_guard()',
      'public.required_missing(uuid, text, text, jsonb, text)', 'public.required_guard()', 'public.required_fields_get(uuid)', 'public.required_fields_save(uuid, text, jsonb)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('revoke all on function %s from service_role', f); end if;
  end loop;
  foreach f in array array['public.required_catalog()', 'public.required_forms()', 'public.required_fields_error(jsonb)',
      'public.required_fields_get(uuid)', 'public.required_fields_save(uuid, text, jsonb)'] loop
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
