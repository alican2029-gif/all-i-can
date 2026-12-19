-- =====================================================================================================
-- ALL I CAN · Startprofil „QMS-Kern“ und Teil-Flag pruef_lager · Supabase / PostgreSQL 15+. Wiederholbar.
-- Zweck: Die App startet bei neuen Firmen auf den QMS-Kern. Geparkt (aus) sind Lehrlingsplan, Team-Board, Live-Sitzungen, Anlagen,
-- Schichtübergabe und der Lagerplatz-/Prüflager-Teil des Prüf-Routings (neu: pruef_lager). Nichts wird gelöscht; Host/Admin schalten
-- die Bereiche unter Verwaltung → Module & Funktionen einzeln wieder ein (feature_flag_set, mit Audit).
--   · feature_catalog(): neu pruef_lager (Katalogstandard an = bisheriges Verhalten, braucht pruef). KEIN Menü-/Bereichs-Eintrag
--     (app_areas), daher nur Schalter; feature_flag_set nennt ihn „Prüflager & Lagerplätze“.
--   · org_apply_profile(org, profil): schaltet ein Startprofil (nur 'qms_kern') für eine Firma – nur Betreiber (service_role), ruft die
--     Server-Route beim Anlegen einer neuen Firma auf. Bestehende Firmen bleiben unverändert (kein Backfill); schreibt nur fehlende/abweichende
--     Schlüssel, Audit-Eintrag, idempotent.
--   · Lagerort bleibt in inspection_orders NOT NULL (Prüfauftrag): die Oberfläche setzt bei pruef_lager = aus den ersten aktiven Lagerort.
-- VORAUSSETZUNG: Migration feature_flags (7a).
-- =====================================================================================================

-- ---------- Katalog ----------
create or replace function public.feature_catalog()
returns table (key text, def boolean, never_off boolean, requires text[])
language sql immutable set search_path = public, pg_temp as $$
  select * from (values
    ('start', true, true, '{}'::text[]),
    ('profil', true, true, '{}'::text[]),
    ('verwaltung', true, true, '{}'::text[]),
    ('einstellungen', true, true, '{}'::text[]),
    ('auswahllisten', true, true, '{}'::text[]),
    ('dashboard', true, false, '{}'::text[]),
    ('aufgaben', true, false, '{}'::text[]),
    ('team', true, false, '{schulungen}'::text[]),
    ('live', true, false, '{}'::text[]),
    ('fsk', true, false, '{}'::text[]),
    ('pareto', true, false, '{fehler,fehlerbilder}'::text[]),
    ('fehler', true, false, '{capa}'::text[]),
    ('sfm', true, false, '{fehler,capa}'::text[]),
    ('pruef', true, false, '{fehler}'::text[]),
    ('lpa', true, false, '{checklisten,capa}'::text[]),
    ('lehrlinge', true, false, '{schulungen}'::text[]),
    ('uebergabe', true, false, '{}'::text[]),
    ('karten', true, false, '{dokumente}'::text[]),
    ('anlagen', true, false, '{}'::text[]),
    ('pruefmittel', true, false, '{}'::text[]),
    ('mass', true, false, '{}'::text[]),
    ('analyse', true, false, '{fehler}'::text[]),
    ('8d', true, false, '{fehler}'::text[]),
    ('capa', true, false, '{}'::text[]),
    ('kosten', true, false, '{fehler,capa}'::text[]),
    ('fmea', true, false, '{fehler,capa}'::text[]),
    ('projekte', true, false, '{fmea}'::text[]),
    ('struktur', true, false, '{}'::text[]),
    ('risiken', true, false, '{}'::text[]),
    ('managementbewertung', true, false, '{}'::text[]),
    ('audit', true, false, '{capa,struktur}'::text[]),
    ('checklisten', true, false, '{}'::text[]),
    ('termine', true, false, '{}'::text[]),
    ('schulungen', true, false, '{}'::text[]),
    ('dokumente', true, false, '{}'::text[]),
    ('normen', true, false, '{}'::text[]),
    ('fehlerbilder', true, false, '{artikel}'::text[]),
    ('pruefregeln', true, false, '{}'::text[]),
    ('artikel', true, false, '{}'::text[]),
    ('lieferanten', true, false, '{}'::text[]),
    ('ai_live_content', false, false, '{live}'::text[]),
    ('ai_asset_chat', false, false, '{anlagen}'::text[]),
    ('pruef_lager', true, false, '{pruef}'::text[])
  ) v (key, def, never_off, requires)
$$;

-- Prüfregel wieder vollständig validieren (gegen den erweiterten Katalog)
alter table public.org_settings drop constraint if exists org_settings_feature_flags_check;
alter table public.org_settings add constraint org_settings_feature_flags_check check (public.feature_flags_error(feature_flags) is null) not valid;  -- NOT VALID wie in 20261215120000: bei erneutem Lauf auf befüllter DB kennt dieser Katalog spätere Schlüssel (z. B. zeugnis) noch nicht

-- ---------- feature_flag_set (nur Bezeichnung des neuen Schalters ergänzt) ----------
create or replace function public.feature_flag_set(p_org uuid, p_key text, p_value boolean) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare c record; v_old boolean; v_label text; v_list text; v_by text;
begin
  if not (public.is_operator() or (public.can_admin(p_org) and not public.is_device(p_org))) then
    raise exception 'Module und Funktionen ändern nur Host und Administratoren' using errcode = '42501';
  end if;
  if p_value is null then raise exception 'Wert fehlt' using errcode = '23514'; end if;
  if not exists (select 1 from public.organizations where id = p_org) then raise exception 'Firma nicht gefunden' using errcode = '23503'; end if;
  select * into c from public.feature_catalog() f where f.key = p_key;
  if not found then raise exception 'Unbekannter Schalter' using errcode = '23514'; end if;
  v_label := coalesce((select a.label from public.app_areas a where a.key = p_key),
                      case p_key when 'ai_live_content' then 'KI darf Live-Inhalte auswerten' when 'ai_asset_chat' then 'Anlagen-KI am Tablet' when 'pruef_lager' then 'Prüflager & Lagerplätze' end, p_key);
  if c.never_off and not p_value then
    raise exception 'Der Bereich „%“ lässt sich nicht ausschalten (sonst wäre die Firma nicht mehr zu verwalten).', v_label using errcode = '23514';
  end if;
  v_old := public.feature_value(p_org, p_key);
  if v_old = p_value then return public.feature_flags_merged(p_org); end if;      -- nichts zu ändern, kein Audit-Eintrag
  if p_value then
    select string_agg(coalesce(a.label, case r.key when 'pruef_lager' then 'Prüflager & Lagerplätze' end, r.key), ', ' order by r.key) into v_list
      from unnest(c.requires) r(key) left join public.app_areas a on a.key = r.key where not public.feature_value(p_org, r.key);
    if v_list is not null then
      raise exception '„%“ braucht zuerst: %. Bitte diese Module einschalten.', v_label, v_list using errcode = '23514';
    end if;
  else
    select string_agg(coalesce(a.label, case d.key when 'ai_live_content' then 'KI darf Live-Inhalte auswerten' when 'ai_asset_chat' then 'Anlagen-KI am Tablet' when 'pruef_lager' then 'Prüflager & Lagerplätze' end, d.key), ', ' order by d.key) into v_list
      from public.feature_catalog() d left join public.app_areas a on a.key = d.key
     where p_key = any (d.requires) and public.feature_value(p_org, d.key);
    if v_list is not null then
      raise exception '„%“ lässt sich nicht ausschalten, solange davon abhängige Module aktiv sind: %. Bitte zuerst diese ausschalten.', v_label, v_list using errcode = '23514';
    end if;
  end if;
  v_by := public.actor_name(p_org);
  insert into public.org_settings (org_id, erp_name, updated_by) values (p_org, '', v_by) on conflict (org_id) do nothing;
  if p_key = 'ai_live_content' then
    update public.org_settings set ai_live_content = p_value where org_id = p_org;        -- Audit-Eintrag schreibt der vorhandene Trigger
  elsif p_key = 'ai_asset_chat' then
    update public.org_settings set ai_asset_chat = p_value where org_id = p_org;          -- dito
  else
    perform set_config('allican.feature_write', 'on', true);
    update public.org_settings set feature_flags = feature_flags || jsonb_build_object(p_key, p_value) where org_id = p_org;
    perform set_config('allican.feature_write', '', true);
    perform public.audit_append(p_org, null, 'settings', p_org::text, '', 'update',
      jsonb_build_object(p_key, jsonb_build_object('old', v_old, 'new', p_value)),
      'Modul „' || v_label || '“ ' || case when p_value then 'eingeschaltet' else 'ausgeschaltet' end);
  end if;
  return public.feature_flags_merged(p_org);
end $$;

-- ---------- Startprofil ----------
create or replace function public.org_apply_profile(p_org uuid, p_profile text default 'qms_kern') returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_off text[] := array['lehrlinge', 'team', 'live', 'anlagen', 'uebergabe', 'pruef_lager']; v_new jsonb := '{}'::jsonb; k text; v_changed text[] := '{}';
begin
  if not public.is_operator() then raise exception 'Startprofile setzt nur der Betreiber' using errcode = '42501'; end if;
  if p_profile is distinct from 'qms_kern' then raise exception 'Unbekanntes Profil' using errcode = '23514'; end if;
  if not exists (select 1 from public.organizations where id = p_org) then raise exception 'Firma nicht gefunden' using errcode = '23503'; end if;
  insert into public.org_settings (org_id, erp_name, updated_by) values (p_org, '', public.actor_name(p_org)) on conflict (org_id) do nothing;
  foreach k in array v_off loop
    -- nur die 6 Bereiche, nie andere Schalter; ein Bereich mit aktivem Abhängigen (z. B. KI-Schalter) bleibt an, damit nichts verletzt wird
    if public.feature_value(p_org, k) and not exists (select 1 from public.feature_catalog() d where k = any (d.requires) and public.feature_value(p_org, d.key)) then v_new := v_new || jsonb_build_object(k, false); v_changed := v_changed || k; end if;
  end loop;
  if v_changed = '{}' then return public.feature_flags_merged(p_org); end if;   -- schon im Profil: nichts zu tun, kein Audit
  perform set_config('allican.feature_write', 'on', true);
  update public.org_settings set feature_flags = feature_flags || v_new where org_id = p_org;
  perform set_config('allican.feature_write', '', true);
  perform public.audit_append(p_org, null, 'settings', p_org::text, '', 'update', jsonb_build_object('profil', jsonb_build_object('old', null, 'new', 'qms_kern'), 'geparkt', to_jsonb(v_changed)),
    'Startprofil „QMS-Kern“ angewendet (aus: ' || array_to_string(v_changed, ', ') || ')');
  return public.feature_flags_merged(p_org);
end $$;
revoke all on function public.org_apply_profile(uuid, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.org_apply_profile(uuid, text) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on function public.org_apply_profile(uuid, text) from authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function public.org_apply_profile(uuid, text) to service_role; end if;
end $$;
