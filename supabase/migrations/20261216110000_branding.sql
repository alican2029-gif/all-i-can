-- =====================================================================================================
-- 7b-1: Erscheinungsbild je Firma (Logo und Akzentfarbe), schlankes White-Labeling
--   · Tabelle org_branding (eine Zeile je Firma, nie löschen): Akzentfarbe (#rrggbb) und Logo als Base64 (PNG oder JPEG, höchstens 200 KB).
--     Bewusst eine eigene Tabelle statt org_settings: org_settings wird mit select('*') und vom generischen Stammdaten-Protokoll
--     (master_data_audit schreibt alt/neu je Spalte) gelesen – der Base64-Text würde jede Ladung und jedes Protokoll aufblähen.
--   · Kein Zugriff für anon und authenticated auf die Tabelle; Lesen nur über branding_get (aktive Mitglieder der Firma, auch Tablet,
--     nie anon: kein Branding vor der Anmeldung), Schreiben nur über branding_save (Host/Administrator, nie Tablet; Betreiber).
--   · Server prüft das Logo selbst: Obergrenze 200 KB, gültiges Base64, Datei-Signatur (echtes PNG oder JPEG, Typ passt zur Signatur,
--     PNG-Kopf IHDR mit sinnvoller Größe, JPEG endet mit FFD9). Der Browser verkleinert zusätzlich vor dem Senden.
--   · Audit-Trail: nur Akzentfarbe alt → neu und beim Logo die Statusänderung (gesetzt/geändert/entfernt, Typ, Größe, SHA-256-Anfang);
--     nie der Base64-Text.
-- VORAUSSETZUNG: Migrationen bis massenbearbeitung_umhaengen.
-- =====================================================================================================

create table if not exists public.org_branding (
  org_id       uuid primary key references public.organizations (id),
  accent       text check (accent is null or accent ~ '^#[0-9a-f]{6}$'),
  logo         text check (logo is null or (char_length(logo) <= 280000 and logo ~ '^[A-Za-z0-9+/]+={0,2}$')),
  logo_mime    text check (logo_mime is null or logo_mime in ('image/png', 'image/jpeg')),
  logo_bytes   integer check (logo_bytes is null or logo_bytes between 1 and 204800),
  logo_sha256  text check (logo_sha256 is null or logo_sha256 ~ '^[0-9a-f]{64}$'),
  updated_at   timestamptz not null default now(),
  updated_by   text not null default '',
  constraint org_branding_logo_all check ((logo is null) = (logo_mime is null) and (logo is null) = (logo_bytes is null) and (logo is null) = (logo_sha256 is null))
);
alter table public.org_branding enable row level security;
drop trigger if exists org_branding_no_delete on public.org_branding;
create trigger org_branding_no_delete before delete on public.org_branding for each row execute function public.no_delete();
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on public.org_branding from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on public.org_branding from authenticated'; end if;
end $$;

-- ---------- Prüfung des Logos (null = gültig) ----------
create or replace function public.branding_logo_error(p_mime text, p_data text) returns text
language plpgsql immutable set search_path = public, pg_temp as $$
declare b bytea; n int; w int; h int;
begin
  if p_mime is null or p_mime not in ('image/png', 'image/jpeg') then return 'Nur PNG oder JPEG erlaubt'; end if;
  if p_data is null or p_data = '' then return 'Das Logo ist leer'; end if;
  if char_length(p_data) > 280000 then return 'Das Logo ist größer als 200 KB'; end if;
  if p_data !~ '^[A-Za-z0-9+/]+={0,2}$' or char_length(p_data) % 4 <> 0 then return 'Das Logo ist kein gültiges Base64'; end if;
  begin b := decode(p_data, 'base64'); exception when others then return 'Das Logo ist kein gültiges Base64'; end;
  n := length(b);
  if n > 204800 then return 'Das Logo ist größer als 200 KB'; end if;
  if n < 24 then return 'Die Datei ist zu klein für ein Bild'; end if;
  if p_mime = 'image/png' then
    if substring(b from 1 for 8) <> '\x89504e470d0a1a0a'::bytea then return 'Die Datei ist kein echtes PNG (Signatur fehlt)'; end if;
    if substring(b from 13 for 4) <> '\x49484452'::bytea then return 'Das PNG hat keinen gültigen Kopf (IHDR)'; end if;
    w := (get_byte(b, 16) << 24) | (get_byte(b, 17) << 16) | (get_byte(b, 18) << 8) | get_byte(b, 19);
    h := (get_byte(b, 20) << 24) | (get_byte(b, 21) << 16) | (get_byte(b, 22) << 8) | get_byte(b, 23);
    if w < 1 or h < 1 or w > 4096 or h > 4096 then return 'Das PNG ist größer als 4096 Bildpunkte oder leer'; end if;
  else
    if substring(b from 1 for 3) <> '\xffd8ff'::bytea then return 'Die Datei ist kein echtes JPEG (Signatur fehlt)'; end if;
    if substring(b from n - 1 for 2) <> '\xffd9'::bytea then return 'Das JPEG ist unvollständig (Endmarke fehlt)'; end if;
  end if;
  return null;
end $$;

-- ---------- Lesen (alle aktiven Mitglieder, auch Tablet; Betreiber) ----------
create or replace function public.branding_get(p_org uuid, p_with_logo boolean default true) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r public.org_branding;
begin
  if not (public.is_member(p_org) or public.is_operator()) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  select * into r from public.org_branding where org_id = p_org;
  return jsonb_build_object(
    'accent', r.accent,
    'logo', case when p_with_logo then r.logo end,
    'logo_mime', r.logo_mime, 'logo_bytes', r.logo_bytes, 'logo_sha256', r.logo_sha256,
    'updated_at', r.updated_at, 'updated_by', nullif(r.updated_by, ''));
end $$;

-- ---------- Schreiben ----------
-- p_changes: nur übergebene Schlüssel ändern etwas. accent: '#rrggbb' oder null (Standard); logo: {"mime": …, "data": base64} oder null (entfernen).
create or replace function public.branding_save(p_org uuid, p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.org_branding; v_by text; v_acc text; v_mime text; v_data text; v_err text; v_bytes bytea; v_sha text; v_kb numeric;
        v_new_accent text; v_exists boolean; v_label text;
begin
  if not (public.is_operator() or (public.can_admin(p_org) and not public.is_device(p_org))) then
    raise exception 'Das Erscheinungsbild ändern nur Host und Administratoren' using errcode = '42501';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' then raise exception 'Änderungen als Objekt angeben' using errcode = '23514'; end if;
  if exists (select 1 from jsonb_object_keys(p_changes) k where k not in ('accent', 'logo')) then raise exception 'Unbekanntes Feld' using errcode = '23514'; end if;
  if not exists (select 1 from public.organizations where id = p_org) then raise exception 'Firma nicht gefunden' using errcode = '23503'; end if;
  v_by := public.actor_name(p_org);
  insert into public.org_branding (org_id, updated_by) values (p_org, v_by) on conflict (org_id) do nothing;
  select * into r from public.org_branding where org_id = p_org for update;

  if p_changes ? 'accent' then
    if jsonb_typeof(p_changes -> 'accent') = 'null' then v_new_accent := null;
    elsif jsonb_typeof(p_changes -> 'accent') = 'string' and lower(p_changes ->> 'accent') ~ '^#[0-9a-f]{6}$' then v_new_accent := lower(p_changes ->> 'accent');
    else raise exception 'Akzentfarbe ungültig: sechsstelliger Farbwert wie #00616d' using errcode = '23514'; end if;
    if v_new_accent is distinct from r.accent then
      perform public.audit_append(p_org, null, 'settings', p_org::text, '', 'update',
        jsonb_build_object('accent', jsonb_build_object('old', r.accent, 'new', v_new_accent)),
        'Erscheinungsbild: Akzentfarbe ' || coalesce(r.accent, 'Standard') || ' → ' || coalesce(v_new_accent, 'Standard'));
      update public.org_branding set accent = v_new_accent, updated_at = now(), updated_by = v_by where org_id = p_org;
    end if;
  end if;

  if p_changes ? 'logo' then
    if jsonb_typeof(p_changes -> 'logo') = 'null' then
      if r.logo is not null then
        perform public.audit_append(p_org, null, 'settings', p_org::text, '', 'update',
          jsonb_build_object('logo', jsonb_build_object('old', jsonb_build_object('mime', r.logo_mime, 'bytes', r.logo_bytes, 'sha256', r.logo_sha256), 'new', null)),
          'Erscheinungsbild: Logo entfernt');
        update public.org_branding set logo = null, logo_mime = null, logo_bytes = null, logo_sha256 = null, updated_at = now(), updated_by = v_by where org_id = p_org;
      end if;
    elsif jsonb_typeof(p_changes -> 'logo') = 'object' then
      v_mime := p_changes -> 'logo' ->> 'mime'; v_data := p_changes -> 'logo' ->> 'data';
      v_err := public.branding_logo_error(v_mime, v_data);
      if v_err is not null then raise exception 'Logo abgelehnt: %', v_err using errcode = '23514'; end if;
      v_bytes := decode(v_data, 'base64');
      v_sha := encode(sha256(v_bytes), 'hex');
      if r.logo_sha256 is distinct from v_sha then
        v_kb := round(length(v_bytes) / 1024.0, 1);
        v_label := case when v_mime = 'image/png' then 'PNG' else 'JPEG' end;
        perform public.audit_append(p_org, null, 'settings', p_org::text, '', 'update',
          jsonb_build_object('logo', jsonb_build_object(
            'old', case when r.logo is null then null else jsonb_build_object('mime', r.logo_mime, 'bytes', r.logo_bytes, 'sha256', r.logo_sha256) end,
            'new', jsonb_build_object('mime', v_mime, 'bytes', length(v_bytes), 'sha256', v_sha))),
          'Erscheinungsbild: Logo ' || case when r.logo is null then 'gesetzt' else 'geändert' end || ' (' || v_label || ', ' || v_kb || ' KB, SHA-256 ' || left(v_sha, 12) || '…)');
        update public.org_branding set logo = v_data, logo_mime = v_mime, logo_bytes = length(v_bytes), logo_sha256 = v_sha, updated_at = now(), updated_by = v_by where org_id = p_org;
      end if;
    else
      raise exception 'Logo ungültig: Objekt mit mime und data oder null' using errcode = '23514';
    end if;
  end if;
  return public.branding_get(p_org, false);
end $$;

-- ---------- Rechte ----------
do $$
declare f text;
begin
  foreach f in array array['public.branding_logo_error(text, text)', 'public.branding_get(uuid, boolean)', 'public.branding_save(uuid, jsonb)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('revoke all on function %s from service_role', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
