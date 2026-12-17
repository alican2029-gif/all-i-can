-- =====================================================================================================
-- ALL I CAN · Feature-Flags je Firma (Phase E, 7a) · Supabase / PostgreSQL 15+ · wiederholbar
--   · EIN Schalter-Weg auf org_settings: org_settings.feature_flags (jsonb, Objekt Schlüssel → boolean, Standard '{}').
--     Fehlender Schlüssel = Standardwert: alle Module AN (neue UND bestehende Firmen, kein Backfill), KI-Schalter AUS.
--     Die bestehenden Firmenschalter ai_live_content (D5) und ai_asset_chat (D8a) bleiben Spalten; feature_on() / feature_flags_get()
--     lesen sie, feature_flag_set() schreibt sie (der vorhandene Audit-Trigger protokolliert dann genau einmal).
--   · feature_catalog(): Schlüssel, Standard, „nie ausschaltbar“ (Aussperr-Schutz) und Voraussetzungen. Quelle der Wahrheit für die Datenbank;
--     src/lib/featureLogic.ts spiegelt sie (ein Logik-Test vergleicht beide).
--   · feature_flag_set(Firma, Schlüssel, Wert): einziger Schreibweg – nur Host/Administrator (nie Tablet) und Betreiber; lehnt Abschalten
--     mit aktiven abhängigen Modulen und Einschalten ohne Voraussetzung ab; Audit-Trail mit altem UND neuem Zustand (audit_append).
--   · Direkte UPDATEs an org_settings.feature_flags am Weg vorbei: Trigger org_settings_feature_guard lehnt sie ab.
--   · area_open(Firma, Bereich) = area_allowed UND Modul an. Harte Sperre für NEUE Daten: Trigger feature_table_guard (Anlegen/Ausführen) auf den
--     Fachtabellen von Live, Anlagen-KI, Checklisten, LPA, Schichtübergabe, Team-Board, Lehrlingsplan und Fehlerkosten; live_can_moderate,
--     asset_ai_context und notify_push prüfen das Modul ebenfalls. Es werden NIE Daten gelöscht oder verändert; Lesen alter Daten und
--     der Audit-Trail (audit_visible) bleiben unberührt.
-- VORAUSSETZUNG: Migrationen bis anlagen_ki (D8a).
-- =====================================================================================================

-- ---------- 1. Katalog ----------
-- (Schlüssel, Standard, nie ausschaltbar, Voraussetzungen). Nie aus: start, profil, verwaltung, einstellungen, auswahllisten
-- (ohne sie ließe sich die Firma nicht mehr konfigurieren oder bedienen). Voraussetzung „A braucht B“: A darf nur an sein, wenn B an ist.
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
    ('ai_asset_chat', false, false, '{anlagen}'::text[])
  ) v (key, def, never_off, requires)
$$;

-- Prüft den Inhalt von org_settings.feature_flags (null = gültig). KI-Schalter liegen als Spalten, nie im JSON.
create or replace function public.feature_flags_error(p jsonb) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case
    when p is null or jsonb_typeof(p) <> 'object' then 'Die Schalter müssen ein Objekt sein'
    when exists (select 1 from jsonb_each(p) e where not exists (select 1 from public.feature_catalog() c where c.key = e.key and c.key not like 'ai\_%')) then 'Unbekannter Schalter'
    when exists (select 1 from jsonb_each(p) e where jsonb_typeof(e.value) <> 'boolean') then 'Schalter sind nur wahr oder falsch'
    when exists (select 1 from jsonb_each(p) e join public.feature_catalog() c on c.key = e.key where c.never_off and e.value = 'false'::jsonb) then 'Dieser Bereich lässt sich nicht ausschalten'
  end
$$;

alter table public.org_settings add column if not exists feature_flags jsonb not null default '{}';
alter table public.org_settings drop constraint if exists org_settings_feature_flags_check;
-- NOT VALID: bei einem erneuten Lauf auf befüllter Datenbank kennt der Katalog dieser Migration spätere Schlüssel (z. B. pruef_lager) noch nicht; neue Schreibvorgänge werden trotzdem geprüft, die Migration qms_kern_profil validiert wieder vollständig.
alter table public.org_settings add constraint org_settings_feature_flags_check check (public.feature_flags_error(feature_flags) is null) not valid;

-- ---------- 2. Lesen ----------
-- Wirksamer Wert (intern, ohne Rechteprüfung – nur für Trigger und andere Funktionen): fehlender Schlüssel = Standard, unbekannter Schlüssel = offen
create or replace function public.feature_value(p_org uuid, p_key text) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare c record; s public.org_settings;
begin
  select * into c from public.feature_catalog() f where f.key = p_key;
  if not found or c.never_off then return true; end if;
  select * into s from public.org_settings where org_id = p_org;
  if s.org_id is null then return c.def; end if;
  if p_key = 'ai_live_content' then return coalesce(s.ai_live_content, false); end if;
  if p_key = 'ai_asset_chat' then return coalesce(s.ai_asset_chat, false); end if;
  return coalesce((s.feature_flags ->> p_key)::boolean, c.def);
end $$;

-- Alle Schalter einer Firma mit wirksamen Werten (intern)
create or replace function public.feature_flags_merged(p_org uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_object_agg(c.key, public.feature_value(p_org, c.key)), '{}'::jsonb) from public.feature_catalog() c
$$;

-- Für die App und die Server-Routen: nur Mitglieder der Firma (auch Tablet-Konten) und der Betreiber; fremde Firma = „aus“
create or replace function public.feature_on(p_org uuid, p_key text) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is not null and not public.is_member(p_org) then return false; end if;
  return public.feature_value(p_org, p_key);
end $$;

create or replace function public.feature_flags_get(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (public.is_member(p_org) or public.is_operator()) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  return public.feature_flags_merged(p_org);
end $$;

-- Darf die angemeldete Person den Bereich jetzt öffnen? Stufe, persönliche Einschränkung UND Modul der Firma
create or replace function public.area_open(p_org uuid, p_area text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select public.area_allowed(p_org, p_area) and public.feature_value(p_org, p_area)
$$;

-- ---------- 3. Schreiben (einziger Weg) ----------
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
                      case p_key when 'ai_live_content' then 'KI darf Live-Inhalte auswerten' when 'ai_asset_chat' then 'Anlagen-KI am Tablet' end, p_key);
  if c.never_off and not p_value then
    raise exception 'Der Bereich „%“ lässt sich nicht ausschalten (sonst wäre die Firma nicht mehr zu verwalten).', v_label using errcode = '23514';
  end if;
  v_old := public.feature_value(p_org, p_key);
  if v_old = p_value then return public.feature_flags_merged(p_org); end if;      -- nichts zu ändern, kein Audit-Eintrag
  if p_value then
    select string_agg(coalesce(a.label, r.key), ', ' order by r.key) into v_list
      from unnest(c.requires) r(key) left join public.app_areas a on a.key = r.key where not public.feature_value(p_org, r.key);
    if v_list is not null then
      raise exception '„%“ braucht zuerst: %. Bitte diese Module einschalten.', v_label, v_list using errcode = '23514';
    end if;
  else
    select string_agg(coalesce(a.label, case d.key when 'ai_live_content' then 'KI darf Live-Inhalte auswerten' when 'ai_asset_chat' then 'Anlagen-KI am Tablet' end, d.key), ', ' order by d.key) into v_list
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

-- Direkte Änderungen an feature_flags (auch durch Administratoren oder SQL) nur innerhalb von feature_flag_set
create or replace function public.org_settings_feature_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if (tg_op = 'INSERT' and new.feature_flags <> '{}'::jsonb) or (tg_op = 'UPDATE' and new.feature_flags is distinct from old.feature_flags) then
    if coalesce(current_setting('allican.feature_write', true), '') <> 'on' then
      raise exception 'Module und Funktionen werden nur über feature_flag_set geändert' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists org_settings_feature_guard on public.org_settings;
create trigger org_settings_feature_guard before insert or update on public.org_settings for each row execute function public.org_settings_feature_guard();

-- ---------- 4. Harte Sperre für neue Daten ----------
-- Trigger auf Fachtabellen (Argument 1 = Modul; Argument 2 = 'upd': auch Änderungen sperren). Sonderfehlercode AF001, damit Server-Routen
-- (z. B. Gäste von Live-Sitzungen) die Meldung verständlich weitergeben. Gilt auch für service_role: Gäste kommen so nie an ein ausgeschaltetes Modul.
create or replace function public.feature_table_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid := (to_jsonb(new) ->> 'org_id')::uuid;
begin
  if tg_op = 'UPDATE' and coalesce(tg_argv[1], '') <> 'upd' then return new; end if;
  if v_org is not null and not public.feature_value(v_org, tg_argv[0]) then
    raise exception 'Dieses Modul ist für Ihre Firma nicht aktiviert.' using errcode = 'AF001';
  end if;
  return new;
end $$;

do $$
declare r record;
begin
  for r in select * from (values
    ('live_sessions', 'live', ''), ('live_participants', 'live', ''), ('live_cards', 'live', ''), ('live_votes', 'live', ''),
    ('live_quiz_answers', 'live', ''), ('live_questions', 'live', ''), ('live_question_votes', 'live', ''),
    ('live_pulse_values', 'live', ''), ('live_pulse_done', 'live', ''),
    ('asset_manual_excerpts', 'anlagen', 'upd'), ('asset_ai_log', 'anlagen', ''),
    ('checklists', 'checklisten', ''), ('checklist_versions', 'checklisten', ''),
    ('lpa_runs', 'lpa', ''), ('lpa_answers', 'lpa', ''), ('lpa_plans', 'lpa', ''),
    ('shift_handovers', 'uebergabe', ''), ('shift_handover_items', 'uebergabe', ''),
    ('team_posts', 'team', ''),
    ('apprenticeships', 'lehrlinge', ''), ('apprentice_milestones', 'lehrlinge', ''), ('apprentice_feedback', 'lehrlinge', ''),
    ('quality_costs', 'kosten', '')
  ) v (t, k, m) loop
    execute format('drop trigger if exists aa_feature_guard on public.%I', r.t);
    execute format('create trigger aa_feature_guard before insert or update on public.%I for each row execute function public.feature_table_guard(%L, %L)', r.t, r.k, r.m);
  end loop;
end $$;

-- Lesen alter Sitzungen (Tabellen-Policies) bleibt bei ausgeschaltetem Modul erhalten: eigene Prüfung ohne Modul-Schalter
create or replace function public.live_can_read(p_org uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.can_edit(p_org) and public.area_allowed(p_org, 'live') and not public.is_device(p_org), false)
$$;
drop policy if exists p_select on public.live_sessions;
create policy p_select on public.live_sessions for select to authenticated using (public.live_can_read(org_id));
drop policy if exists p_select on public.live_participants;
create policy p_select on public.live_participants for select to authenticated using (public.live_can_read(org_id));

-- Moderation von Live-Sitzungen (alle Moderations-Funktionen) nur bei eingeschaltetem Modul
create or replace function public.live_can_moderate(p_org uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.can_edit(p_org) and public.area_open(p_org, 'live') and not public.is_device(p_org), false)
$$;

-- Anlagen-KI: Kontext nur bei eingeschaltetem Modul „Anlagen“ (area_open statt area_allowed; sonst unverändert zu D8a)
create or replace function public.asset_ai_context(p_org uuid, p_asset uuid, p_with_text boolean default true) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a public.assets; v_amp public.asset_ampel; v_qual text; v_block text; x public.asset_manual_excerpts; v_guides jsonb; v_has boolean;
begin
  if not (public.is_member(p_org) and public.can_report(p_org) and public.area_open(p_org, 'anlagen')) then
    return jsonb_build_object('result', 'recht');
  end if;
  if not coalesce((select o.ai_asset_chat from public.org_settings o where o.org_id = p_org), false) then
    return jsonb_build_object('result', 'aus');
  end if;
  select * into a from public.assets where id = p_asset and org_id = p_org and kind = 'maschine';
  if a.id is null then return jsonb_build_object('result', 'keine_anlage'); end if;
  select s.ampel into v_amp from public.assets_with_status s where s.id = a.id;
  v_qual := public.asset_ai_qual(p_org, a.id, public.actor_employee_id(p_org));
  select * into x from public.asset_manual_excerpts where asset_id = a.id and status = 'gueltig';
  select coalesce(jsonb_agg(g order by g->>'title'), '[]'::jsonb) into v_guides from (
    select jsonb_build_object('title', d.title, 'article', coalesce(r.guide->>'article', ''),
             'psa', coalesce(r.guide->'psa', '[]'::jsonb), 'tools', coalesce(r.guide->'tools', '[]'::jsonb),
             'steps', (select coalesce(jsonb_agg(jsonb_build_object('title', st->>'title', 'hint', coalesce(st->>'hint', ''), 'level', coalesce(st->>'level', 'info'))
                                                 order by o), '[]'::jsonb) from jsonb_array_elements(r.guide->'steps') with ordinality as t(st, o))) as g
      from public.documents d
      join public.document_revisions r on r.document_id = d.id and r.status = 'gueltig' and r.guide is not null
     where d.org_id = p_org and d.mode = 'anleitung' and d.active and d.withdrawn_at is null and a.workplace_id is not null
       and (r.guide->>'workplaceId' = a.workplace_id::text)
     order by d.nr limit 3) q;
  v_has := x.id is not null or jsonb_array_length(v_guides) > 0;
  v_block := case when v_amp = 'rot' then 'gesperrt' when v_qual = 'nicht_freigegeben' then 'nicht_freigegeben' when not v_has then 'kein_auszug' end;
  return jsonb_build_object('result', 'ok', 'asset', jsonb_build_object('nr', a.nr, 'name', a.name), 'ampel', v_amp::text,
    'qual', v_qual, 'block', v_block, 'has_source', v_has,
    'excerpt', case when p_with_text and x.id is not null then jsonb_build_object('rev', x.rev, 'sha256', x.sha256, 'text', x.body) end,
    'guides', case when p_with_text then v_guides else '[]'::jsonb end);
end $$;

-- Erinnerungen (Glocke und Mail) entstehen nicht für ausgeschaltete Module (Übergabe, Schulung/Nachschulung, Lehrlingsgespräch)
create or replace function public.notify_push(p_org uuid, p_user uuid, p_kind text, p_title text, p_body text, p_link text,
  p_ref_type text, p_ref_id text, p_dedupe text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_p text; v_id uuid; v_mail boolean; v_mod text;
begin
  -- Feature-Flags (7a): für ausgeschaltete Module entstehen keine neuen Erinnerungen (kein Fehler, damit der Server-Lauf aller Firmen weiterläuft)
  v_mod := case p_ref_type when 'uebergabe' then 'uebergabe' when 'schulung_termin' then 'schulungen' when 'unterweisung' then 'schulungen' when 'lehrgespraech' then 'lehrlinge' end;
  if v_mod is not null and not public.feature_value(p_org, v_mod) then return false; end if;
  if not exists (select 1 from public.memberships m join public.organizations o on o.id = m.org_id and o.active
                 where m.org_id = p_org and m.user_id = p_user and m.active and coalesce(m.kind, 'person') = 'person') then
    return false;
  end if;
  v_mail := coalesce((public.notify_settings(p_org)->>'mail')::boolean, true)
            and exists (select 1 from auth.users u where u.id = p_user and coalesce(u.email, '') ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' and u.email !~ '\.invalid$');
  v_p := public.qual_begin();
  insert into public.notifications (org_id, user_id, kind, title, body, link, ref_type, ref_id, dedupe_key, mail_status)
  values (p_org, p_user, p_kind, left(btrim(p_title), 120), left(coalesce(p_body, ''), 500), coalesce(p_link, ''), coalesce(p_ref_type, ''), coalesce(p_ref_id, ''),
          left(p_dedupe, 160), case when v_mail then 'offen' else 'aus' end)
  on conflict (org_id, user_id, dedupe_key) do nothing
  returning id into v_id;
  perform public.qual_end(v_p);
  return v_id is not null;
end $$;

-- ---------- 5. Rechte ----------
do $$
declare f text;
begin
  foreach f in array array['public.feature_catalog()', 'public.feature_flags_error(jsonb)', 'public.feature_value(uuid, text)', 'public.feature_flags_merged(uuid)',
                           'public.feature_on(uuid, text)', 'public.feature_flags_get(uuid)', 'public.area_open(uuid, text)', 'public.feature_flag_set(uuid, text, boolean)',
                           'public.org_settings_feature_guard()', 'public.feature_table_guard()', 'public.live_can_moderate(uuid)', 'public.live_can_read(uuid)',
                           'public.asset_ai_context(uuid, uuid, boolean)', 'public.notify_push(uuid, uuid, text, text, text, text, text, text, text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('revoke all on function %s from service_role', f); end if;
  end loop;
  -- App und Server-Routen (im Namen der anrufenden Person). feature_catalog/feature_flags_error: öffentliche Festdaten, nötig für die Prüfregel (CHECK läuft mit den Rechten des Schreibenden)
  foreach f in array array['public.feature_catalog()', 'public.feature_flags_error(jsonb)', 'public.feature_on(uuid, text)', 'public.feature_flags_get(uuid)', 'public.area_open(uuid, text)', 'public.feature_flag_set(uuid, text, boolean)',
                           'public.live_can_moderate(uuid)', 'public.live_can_read(uuid)', 'public.asset_ai_context(uuid, uuid, boolean)'] loop
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- notify_push: nur andere Funktionen und service_role (wie in der Benachrichtigungen-Migration)
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.notify_push(uuid, uuid, text, text, text, text, text, text, text) to service_role;
  end if;
end $$;
