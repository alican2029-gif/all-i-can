-- =====================================================================================================
-- ALL I CAN · Anbindung & Login (AP 1, Teilschritt 1b) · Supabase / PostgreSQL 15+
-- Läuft nach allen Migrationen aus 1a (core … risiken). Wiederholbar.
--
--   · memberships.initials  – Kürzel der Person (leer = aus Vor- und Nachname)
--   · profile_update        – eigenes Profil: Vorname, Nachname, Kürzel, Farbe (in allen Firmen der Person)
--   · my_logins             – eigene An-/Abmeldungen für „Mein Profil“ (der Audit-Trail „auth“ ist sonst nur für die Verwaltung)
--   · Einrichtung           – setup_mode, org_setup (master_data_init + picklist_init + template_apply), demo_seed
--   · Server-Hilfen         – user_id_by_email (Einladen), auth_failed (Fehlversuche protokollieren) – nur service_role
-- Rechte-Hilfen can_admin / can_approve und actor_name werden um den Einrichtungs-Modus des Betreibers erweitert;
-- memberships_guard erlaubt zusätzlich die eigene Profiländerung über profile_update.
-- =====================================================================================================

-- ---------- Kürzel, Einrichtungsstand ----------
alter table public.memberships add column if not exists initials text not null default '';
alter table public.memberships drop constraint if exists memberships_initials_check;
alter table public.memberships add constraint memberships_initials_check check (initials ~ '^[A-ZÄÖÜ0-9]{0,4}$');

-- members_v neu anlegen, damit m.* die neue Spalte enthält (gleiche Rechte wie in core)
drop view if exists public.members_v;
create view public.members_v with (security_invoker = false) as
select m.*, u.email, u.last_sign_in_at
from public.memberships m join auth.users u on u.id = m.user_id
where public.can_admin(m.org_id);
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.members_v from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on public.members_v from authenticated; grant select on public.members_v to authenticated;
  end if;
end $$;

alter table public.org_settings add column if not exists setup_at timestamptz;
alter table public.org_settings add column if not exists demo_data boolean not null default false;

-- =====================================================================================================
-- Einrichtungs-Modus: Der Betreiber (service_role) richtet eine neue Firma ein. Die vorhandenen Start-RPCs prüfen
-- can_admin / can_approve – im Einrichtungs-Modus gelten diese für genau die eine Firma, die org_setup / demo_seed
-- in derselben Transaktion bearbeiten. Außerhalb dieser RPCs ist der Modus nie gesetzt.
-- =====================================================================================================
create or replace function public.setup_mode(p_org uuid) returns boolean
language sql stable as $$
  select public.is_operator() and p_org is not null and coalesce(current_setting('allican.setup_org', true), '') = p_org::text
$$;

create or replace function public.can_approve(p_org uuid) returns boolean language sql stable as $$
  select coalesce(public.org_level(p_org) in ('host','admin','freigabe'), false) or public.setup_mode(p_org) $$;
create or replace function public.can_admin(p_org uuid) returns boolean language sql stable as $$
  select coalesce(public.org_level(p_org) in ('host','admin'), false) or public.setup_mode(p_org) $$;

-- Anzeigename der handelnden Person; der Betreiber kann für eine Transaktion einen Namen setzen (z. B. „Betreiber (Einrichtung)“)
create or replace function public.actor_name(p_org uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select upper(left(btrim(m.first_name), 1)) || '. ' || btrim(m.last_name)
            || case when coalesce(nullif(btrim(m.position), ''), m.dept_code) is not null
                    then ' (' || coalesce(nullif(btrim(m.position), ''), m.dept_code) || ')' else '' end
       from public.memberships m where m.org_id = p_org and m.user_id = auth.uid() limit 1),
    case when public.is_operator() then coalesce(nullif(current_setting('allican.actor', true), ''), 'Betreiber') else 'Unbekannt' end)
$$;

-- =====================================================================================================
-- Mitgliedschaften: Regeln aus 1a + eigene Profiländerung (nur über profile_update, nur Name, Kürzel, Farbe)
-- =====================================================================================================
create or replace function public.memberships_guard() returns trigger language plpgsql as $$
declare v_actor text := public.org_level(new.org_id); v_op boolean := public.is_operator();
        v_transfer boolean := coalesce(current_setting('allican.host_transfer', true), '') = 'on';
        v_self boolean := coalesce(current_setting('allican.self_profile', true), '') = 'on'; v_bad text;
begin
  if tg_op = 'UPDATE' then
    if new.id <> old.id or new.org_id <> old.org_id or new.user_id <> old.user_id then raise exception 'Firma und Benutzer einer Mitgliedschaft sind fest'; end if;
    new.created_at := old.created_at; new.created_by := old.created_by;
  else
    new.created_by := auth.uid();
  end if;
  if v_self then
    -- eigenes Profil: nur die eigene, aktive Mitgliedschaft und nur Vorname, Nachname, Kürzel, Farbe
    if tg_op <> 'UPDATE' or new.user_id is distinct from auth.uid() or not old.active then raise exception 'Nur das eigene Profil ist so änderbar'; end if;
    if (to_jsonb(new) - array['first_name', 'last_name', 'initials', 'color', 'updated_at', 'updated_by'])
       is distinct from (to_jsonb(old) - array['first_name', 'last_name', 'initials', 'color', 'updated_at', 'updated_by']) then
      raise exception 'Im eigenen Profil sind nur Vorname, Nachname, Kürzel und Farbe änderbar';
    end if;
  elsif not v_op and not v_transfer then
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
  new.initials := upper(btrim(new.initials));
  new.updated_at := now(); new.updated_by := auth.uid();
  return new;
end $$;

-- =====================================================================================================
-- Eigenes Profil (alle aktiven Mitgliedschaften der angemeldeten Person; Audit-Trail je Firma über audit_row)
-- Rückgabe: Anzahl geänderter Mitgliedschaften (0 = nichts geändert)
-- =====================================================================================================
create or replace function public.profile_update(p_first_name text, p_last_name text, p_initials text, p_color text)
returns integer language plpgsql security definer set search_path = public as $$
declare v_n integer;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  if char_length(btrim(coalesce(p_first_name, ''))) not between 1 and 60 then raise exception 'Vorname: 1–60 Zeichen'; end if;
  if char_length(btrim(coalesce(p_last_name, ''))) not between 1 and 60 then raise exception 'Nachname: 1–60 Zeichen'; end if;
  if upper(btrim(coalesce(p_initials, ''))) !~ '^[A-ZÄÖÜ0-9]{0,4}$' then raise exception 'Kürzel: höchstens 4 Buchstaben oder Ziffern'; end if;
  if coalesce(p_color, '') !~ '^#[0-9a-fA-F]{6}$' then raise exception 'Farbe im Format #RRGGBB'; end if;
  perform set_config('allican.self_profile', 'on', true);
  update public.memberships m set first_name = btrim(p_first_name), last_name = btrim(p_last_name), initials = upper(btrim(coalesce(p_initials, ''))), color = lower(p_color)
   where m.user_id = auth.uid() and m.active
     and (m.first_name, m.last_name, m.initials, lower(m.color)) is distinct from (btrim(p_first_name), btrim(p_last_name), upper(btrim(coalesce(p_initials, ''))), lower(p_color));
  get diagnostics v_n = row_count;
  perform set_config('allican.self_profile', '', true);
  return v_n;
end $$;

-- Eigene An- und Abmeldungen (inkl. Fehlversuche) einer Firma, neueste zuerst
create or replace function public.my_logins(p_org uuid, p_limit integer default 10)
returns table (at timestamptz, action text, text text)
language sql stable security definer set search_path = public as $$
  select l.at, l.action, l.text from public.audit_log l
  where public.is_member(p_org) and l.org_id = p_org and l.entity_type = 'auth' and l.entity_id = auth.uid()::text
  order by l.id desc limit least(greatest(coalesce(p_limit, 10), 1), 50)
$$;

-- =====================================================================================================
-- Server-Hilfen (nur service_role, aufgerufen aus den Server-Routen)
-- =====================================================================================================
-- Benutzer-ID zu einer E-Mail (Einladen einer Person, die schon ein Konto hat)
create or replace function public.user_id_by_email(p_email text) returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_operator() then raise exception 'Nur für den Server'; end if;
  return (select u.id from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1);
end $$;

-- Fehlgeschlagene Anmeldung in allen Firmen der Person protokollieren (unbekannte E-Mail: nichts, gleiche Antwort)
create or replace function public.auth_failed(p_email text) returns integer
language plpgsql security definer set search_path = public as $$
declare r record; v_n integer := 0; v_uid uuid;
begin
  if not public.is_operator() then raise exception 'Nur für den Server'; end if;
  select u.id into v_uid from auth.users u where lower(u.email) = lower(btrim(coalesce(p_email, ''))) limit 1;
  if v_uid is null then return 0; end if;
  perform set_config('allican.actor', 'System (Anmeldung)', true);
  for r in select m.org_id, m.first_name, m.last_name from public.memberships m join public.organizations o on o.id = m.org_id and o.active
           where m.user_id = v_uid and m.active loop
    perform public.audit_append(r.org_id, null, 'auth', v_uid::text, 'Anmeldung', 'login', null,
      'Fehlgeschlagene Anmeldung für ' || upper(left(r.first_name, 1)) || '. ' || r.last_name);
    v_n := v_n + 1;
  end loop;
  perform set_config('allican.actor', '', true);
  return v_n;
end $$;

-- =====================================================================================================
-- Einrichtung einer neuen Firma (nur Betreiber, nach org_create): Startwerte der Stammdaten und Auswahllisten,
-- danach die gewählte Branchen-Vorlage, Zeitzone. Alle Werte kommen aus dem Frontend (eine Quelle:
-- initPayload, picklistInitPayload, templateApplyArgs). Wiederholbar: schon Vorhandenes bleibt unverändert.
-- =====================================================================================================
create or replace function public.org_setup(p_org uuid, p_departments jsonb, p_locations jsonb, p_lists jsonb,
  p_industry text, p_tpl_lists jsonb, p_tpl_shifts jsonb, p_timezone text default 'Europe/Vienna')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_by constant text := 'Betreiber (Einrichtung)'; v_md jsonb; v_pl jsonb; v_tpl jsonb;
begin
  if not public.is_operator() then raise exception 'Firmen richtet nur der Betreiber ein'; end if;
  if not exists (select 1 from public.organizations where id = p_org) then raise exception 'Firma nicht gefunden'; end if;
  if not exists (select 1 from pg_timezone_names where name = coalesce(p_timezone, '')) then raise exception 'Unbekannte Zeitzone %', p_timezone; end if;
  perform pg_advisory_xact_lock(hashtext('org_setup:' || p_org::text));
  perform set_config('allican.setup_org', p_org::text, true);
  perform set_config('allican.actor', v_by, true);
  v_md := public.master_data_init(p_org, coalesce(p_departments, '[]'), coalesce(p_locations, '[]'), v_by);
  v_pl := public.picklist_init(p_org, coalesce(p_lists, '{}'), v_by);
  v_tpl := public.template_apply(p_org, p_industry, coalesce(p_tpl_lists, '{}'), case when jsonb_typeof(p_tpl_shifts) = 'array' then p_tpl_shifts end, v_by);
  update public.org_settings set timezone = p_timezone, setup_at = coalesce(setup_at, now()), updated_by = v_by
   where org_id = p_org and (timezone <> p_timezone or setup_at is null);
  perform set_config('allican.setup_org', '', true);
  perform set_config('allican.actor', '', true);
  return jsonb_build_object('master_data', v_md, 'picklists', v_pl, 'template', v_tpl);
end $$;

-- Demo-Daten (fiktive Muster Fertigung GmbH) für die Tabellen, die es in Supabase schon gibt: Artikelstamm.
-- Läuft nur, solange die Firma noch keine Produktgruppen hat. Werte aus src/lib/seed.ts / articleSeed.ts (eine Quelle).
-- p_groups = [{code,name}], p_products = [{id,groupCode,name,articleNo,drawingNo,drawingRev}], p_variants = [{id,productId,name,articleNo,drawingNo,drawingRev}]
create or replace function public.demo_seed(p_org uuid, p_groups jsonb, p_products jsonb, p_variants jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_by constant text := 'Demo-Daten'; x jsonb; n_g int := 0; n_p int := 0; n_v int := 0;
begin
  if not public.is_operator() then raise exception 'Demo-Daten spielt nur der Betreiber ein'; end if;
  if not exists (select 1 from public.org_settings where org_id = p_org and setup_at is not null) then raise exception 'Firma zuerst einrichten (org_setup)'; end if;
  perform pg_advisory_xact_lock(hashtext('demo_seed:' || p_org::text));
  if exists (select 1 from public.product_groups where org_id = p_org) then
    return jsonb_build_object('groups', 0, 'products', 0, 'variants', 0, 'skipped', true);
  end if;
  perform set_config('allican.setup_org', p_org::text, true);
  perform set_config('allican.actor', v_by, true);
  for x in select * from jsonb_array_elements(coalesce(p_groups, '[]')) loop
    insert into public.product_groups (org_id, code, name, created_by, updated_by) values (p_org, x->>'code', btrim(x->>'name'), v_by, v_by);
    n_g := n_g + 1;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_products, '[]')) loop
    insert into public.products (org_id, product_key, group_code, name, article_no, drawing_no, drawing_rev, created_by, updated_by)
    values (p_org, x->>'id', x->>'groupCode', btrim(x->>'name'), coalesce(x->>'articleNo', ''), coalesce(x->>'drawingNo', ''), coalesce(x->>'drawingRev', ''), v_by, v_by);
    n_p := n_p + 1;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_variants, '[]')) loop
    insert into public.product_variants (org_id, variant_key, product_key, name, article_no, drawing_no, drawing_rev, created_by, updated_by)
    values (p_org, x->>'id', x->>'productId', btrim(x->>'name'), x->>'articleNo', coalesce(x->>'drawingNo', ''), coalesce(x->>'drawingRev', ''), v_by, v_by);
    n_v := n_v + 1;
  end loop;
  update public.org_settings set demo_data = true, updated_by = v_by where org_id = p_org and not demo_data;
  perform set_config('allican.setup_org', '', true);
  perform set_config('allican.actor', '', true);
  return jsonb_build_object('groups', n_g, 'products', n_p, 'variants', n_v, 'skipped', false);
end $$;

-- =====================================================================================================
-- Rechte auf die neuen Funktionen
-- =====================================================================================================
do $$
declare f text;
begin
  foreach f in array array['public.setup_mode(uuid)', 'public.profile_update(text, text, text, text)', 'public.my_logins(uuid, integer)',
    'public.user_id_by_email(text)', 'public.auth_failed(text)', 'public.org_setup(uuid, jsonb, jsonb, jsonb, text, jsonb, jsonb, text)',
    'public.demo_seed(uuid, jsonb, jsonb, jsonb)']
  loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if f in ('public.setup_mode(uuid)', 'public.profile_update(text, text, text, text)', 'public.my_logins(uuid, integer)') then
      if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    elsif exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on function %s from authenticated', f);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
