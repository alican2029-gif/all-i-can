-- =====================================================================================================
-- ALL I CAN · Benachrichtigungen & Erinnerung bei offener Übernahme (AP 5j) · Supabase / PostgreSQL 15+
-- Allgemeine Basis für Benachrichtigungen in der App (Glocke) und per Mail über n8n (eigener SMTP) – Phase B (Termin- und
-- Unterweisungs-Erinnerungen) nutzt dieselbe Tabelle und notify_push. Wiederholbar.
--   · org_settings.notify: Erinnerungsfrist für nicht übernommene Schichtübergaben (Standard 120 min, 15–720), Mail ja/nein,
--     Empfänger (Konten-IDs; leer = alle aktiven Personen ab „Bearbeiten & Freigeben“ mit Bereich Schichtübergabe). Ändern ab Administrator.
--   · notifications: eine Zeile je Empfänger und Anlass (dedupe_key) – nie gelöscht. Lesen nur die eigene; „gelesen“ nur per RPC.
--     resolved_at = Anlass erledigt (z. B. Übergabe übernommen) → Mail entfällt, die Glocke zeigt sie grau.
--     mail_status: aus (Mail aus/keine Adresse) · offen (wartet auf n8n) · gesendet · fehler (nach 5 Versuchen) · entfallen.
--   · notify_due_handovers(org): legt fällige Erinnerungen an (ab Mitglied der Firma auslösbar – die Glocke ruft es auf; doppelt
--     ausgeschlossen über dedupe_key) und schreibt je Übergabe einen Eintrag in deren Audit-Trail.
--   · n8n (nur service_role über /api/notify): notify_run() für alle Firmen, notify_mail_due() liefert offene Mails mit Adresse,
--     notify_mail_mark() meldet Erfolg/Fehler zurück.
-- VORAUSSETZUNG: Migrationen bis uebergabe_werker (AP 5i).
-- =====================================================================================================

-- ---------- Einstellungen je Firma ----------
alter table public.org_settings add column if not exists notify jsonb not null default '{"handoverRemindMin": 120, "mail": true, "handoverTo": []}';

-- NULL = gültig, sonst der erste Fehler (gleiche Regeln wie notifyError in src/lib/notifyLogic.ts)
create or replace function public.notify_error(p jsonb) returns text
language plpgsql immutable as $$
begin
  if p is null or jsonb_typeof(p) <> 'object' then return 'Benachrichtigungen als Objekt angeben'; end if;
  if exists (select 1 from jsonb_object_keys(p) k where k not in ('handoverRemindMin', 'mail', 'handoverTo')) then return 'Unbekanntes Feld in den Benachrichtigungen'; end if;
  if jsonb_typeof(p->'handoverRemindMin') <> 'number' or (p->>'handoverRemindMin')::numeric not between 15 and 720 or (p->>'handoverRemindMin')::numeric % 1 <> 0 then
    return 'Erinnerung nach: ganze Zahl 15–720 Minuten';
  end if;
  if jsonb_typeof(p->'mail') <> 'boolean' then return 'Mail: ja oder nein'; end if;
  if jsonb_typeof(p->'handoverTo') <> 'array' or jsonb_array_length(p->'handoverTo') > 30 then return 'Empfänger als Liste (höchstens 30)'; end if;
  if exists (select 1 from jsonb_array_elements(p->'handoverTo') e
             where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    return 'Empfänger: Konten-IDs';
  end if;
  return null;
end $$;
alter table public.org_settings drop constraint if exists org_settings_notify_check;
alter table public.org_settings add constraint org_settings_notify_check check (public.notify_error(notify) is null);

-- Einstellungen der Firma (ohne Zeile: Standard)
create or replace function public.notify_settings(p_org uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select '{"handoverRemindMin": 120, "mail": true, "handoverTo": []}'::jsonb || coalesce((select s.notify from public.org_settings s where s.org_id = p_org), '{}')
$$;

-- ---------- Tabelle ----------
create table if not exists public.notifications (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  user_id      uuid not null references auth.users (id) on delete restrict,
  kind         text not null check (kind in ('uebergabe_offen', 'termin', 'unterweisung', 'info')),
  title        text not null check (char_length(btrim(title)) between 1 and 120),
  body         text not null default '' check (char_length(body) <= 500),
  link         text not null default '' check (link = '' or (link ~ '^/[A-Za-z0-9/_.:%-]*$' and char_length(link) <= 200)),
  ref_type     text not null default '' check (char_length(ref_type) <= 30),
  ref_id       text not null default '' check (char_length(ref_id) <= 60),
  dedupe_key   text not null check (char_length(dedupe_key) between 1 and 160),
  created_at   timestamptz not null default now(),
  read_at      timestamptz,
  resolved_at  timestamptz,
  mail_status  text not null default 'aus' check (mail_status in ('aus', 'offen', 'gesendet', 'fehler', 'entfallen')),
  mail_tries   int not null default 0 check (mail_tries between 0 and 20),
  mail_at      timestamptz,
  mail_error   text not null default '' check (char_length(mail_error) <= 300),
  unique (org_id, user_id, dedupe_key)
);
create index if not exists notifications_user_idx on public.notifications (user_id, org_id, created_at desc);
create index if not exists notifications_ref_idx on public.notifications (org_id, ref_type, ref_id) where resolved_at is null;
create index if not exists notifications_mail_idx on public.notifications (created_at) where mail_status = 'offen';

-- Nur die vorgesehenen Funktionen schreiben; Inhalt und Empfänger bleiben fest
create or replace function public.notifications_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not (public.qual_rpc() or public.is_operator()) then raise exception 'Benachrichtigungen nur über die vorgesehenen Funktionen' using errcode = '42501'; end if;
  if tg_op = 'UPDATE' then
    if (new.org_id, new.user_id, new.kind, new.title, new.body, new.link, new.ref_type, new.ref_id, new.dedupe_key, new.created_at)
       is distinct from (old.org_id, old.user_id, old.kind, old.title, old.body, old.link, old.ref_type, old.ref_id, old.dedupe_key, old.created_at) then
      raise exception 'Inhalt einer Benachrichtigung ist fest' using errcode = '42501';
    end if;
    if old.read_at is not null and new.read_at is distinct from old.read_at then raise exception 'Schon gelesen' using errcode = '42501'; end if;
    if old.resolved_at is not null and new.resolved_at is distinct from old.resolved_at then raise exception 'Schon erledigt' using errcode = '42501'; end if;
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.notifications;
create trigger ab_guard before insert or update on public.notifications for each row execute function public.notifications_guard();

-- ---------- Bausteine ----------
-- Legt eine Benachrichtigung an (nur aktive Personen-Konten der Firma; doppelt ausgeschlossen). true = neu angelegt.
-- Nur für andere Funktionen (security definer) und service_role – nicht für die App.
create or replace function public.notify_push(p_org uuid, p_user uuid, p_kind text, p_title text, p_body text, p_link text,
  p_ref_type text, p_ref_id text, p_dedupe text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_p text; v_id uuid; v_mail boolean;
begin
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

-- Erledigt alle offenen Benachrichtigungen zu einem Anlass (Mail entfällt)
create or replace function public.notify_resolve(p_org uuid, p_ref_type text, p_ref_id text) returns int
language plpgsql security definer set search_path = public as $$
declare v_p text; n int;
begin
  v_p := public.qual_begin();
  update public.notifications set resolved_at = now(), mail_status = case when mail_status = 'offen' then 'entfallen' else mail_status end
   where org_id = p_org and ref_type = p_ref_type and ref_id = p_ref_id and resolved_at is null;
  get diagnostics n = row_count;
  perform public.qual_end(v_p);
  return n;
end $$;

-- Empfänger einer Übergabe-Erinnerung: eingestellte Konten bzw. alle Personen ab „Bearbeiten & Freigeben“; immer nur aktive
-- Personen-Konten, die den Bereich Schichtübergabe öffnen dürfen (Stufe und persönliche Bereichs-Einschränkung)
create or replace function public.notify_handover_recipients(p_org uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  with cfg as (select coalesce(public.notify_settings(p_org)->'handoverTo', '[]'::jsonb) t)
  select m.user_id
    from public.memberships m
    join public.organizations o on o.id = m.org_id and o.active
    join public.app_areas a on a.key = 'uebergabe'
    cross join cfg
   where m.org_id = p_org and m.active and coalesce(m.kind, 'person') = 'person'
     and m.level = any (a.levels)
     and (m.areas is null or a.ignores_restriction or a.key = any (m.areas) or (a.implied_by is not null and a.implied_by = any (m.areas)))
     and case when jsonb_array_length(cfg.t) > 0 then cfg.t ? m.user_id::text else m.level in ('host', 'admin', 'freigabe') end
$$;

-- ---------- Erinnerung bei offener Übernahme ----------
-- Übergaben im Status „übergeben“, deren Übergabe länger als die Frist zurückliegt (nur die letzten 7 Tage, damit beim ersten Einschalten
-- keine Flut alter Erinnerungen entsteht). Liefert die Zahl neu angelegter Benachrichtigungen.
create or replace function public.notify_due_handovers(p_org uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v_min int; h record; u uuid; v_n int := 0; v_new int; v_names text[]; v_title text; v_body text; v_link text;
begin
  if not (public.is_member(p_org) or public.is_operator()) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  v_min := (public.notify_settings(p_org)->>'handoverRemindMin')::int;
  for h in
    select x.* from public.shift_handovers x
     where x.org_id = p_org and x.status = 'uebergeben' and x.handed_at <= now() - make_interval(mins => v_min) and x.handed_at > now() - interval '7 days'
     order by x.handed_at
  loop
    v_new := 0; v_names := array[]::text[];
    v_title := 'Übergabe nicht übernommen: ' || left(h.scope_name, 70);
    v_body := h.shift_name || ' ' || to_char(h.shift_day, 'DD.MM.YYYY') || ' · übergeben ' || to_char(h.handed_at at time zone public.org_timezone(p_org), 'DD.MM. HH24:MI')
              || coalesce(' von ' || nullif(h.handed_by, ''), '') || ' · Ampel ' || h.traffic || case when h.summary <> '' then ' – ' || left(h.summary, 200) else '' end;
    v_link := '/uebergabe/' || case when h.scope = 'arbeitsplatz' then 'a/' || h.workplace_id::text else 'b/' || h.area_key end;
    for u in select public.notify_handover_recipients(p_org) loop
      if public.notify_push(p_org, u, 'uebergabe_offen', v_title, v_body, v_link, 'uebergabe', h.id::text, 'uebergabe_offen:' || h.id::text) then
        v_new := v_new + 1;
        v_names := v_names || coalesce((select m.first_name || ' ' || m.last_name from public.memberships m where m.org_id = p_org and m.user_id = u), '?');
      end if;
    end loop;
    if v_new > 0 then
      perform public.audit_append(p_org, h.site_id, 'uebergabe', h.id::text, h.scope_name || ' · ' || h.shift_day || ' ' || h.shift_name, 'update',
        jsonb_build_object('_t', 'notifications', 'empfaenger', to_jsonb(v_names), 'frist_min', v_min),
        'Erinnerung: seit mehr als ' || v_min || ' min nicht übernommen – benachrichtigt: ' || array_to_string(v_names, ', '));
    end if;
    v_n := v_n + v_new;
  end loop;
  return v_n;
end $$;

-- Übernahme erledigt die Erinnerungen der Übergabe
create or replace function public.shift_handovers_notify_resolve() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'uebernommen' and old.status is distinct from 'uebernommen' then perform public.notify_resolve(new.org_id, 'uebergabe', new.id::text); end if;
  return new;
end $$;
drop trigger if exists zy_notify on public.shift_handovers;
create trigger zy_notify after update on public.shift_handovers for each row execute function public.shift_handovers_notify_resolve();

-- ---------- Glocke: eigene Benachrichtigungen als gelesen markieren ----------
create or replace function public.notification_read(p_ids uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare v_p text; n int;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet' using errcode = '42501'; end if;
  v_p := public.qual_begin();
  update public.notifications set read_at = now() where id = any (p_ids) and user_id = auth.uid() and read_at is null and public.is_member(org_id);
  get diagnostics n = row_count;
  perform public.qual_end(v_p);
  return n;
end $$;
create or replace function public.notification_read_all(p_org uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v_p text; n int;
begin
  if not public.is_member(p_org) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  v_p := public.qual_begin();
  update public.notifications set read_at = now() where org_id = p_org and user_id = auth.uid() and read_at is null;
  get diagnostics n = row_count;
  perform public.qual_end(v_p);
  return n;
end $$;

-- ---------- n8n (nur service_role über /api/notify) ----------
create or replace function public.notify_run() returns jsonb
language plpgsql security definer set search_path = public as $$
declare o record; v_n int := 0;
begin
  if not public.is_operator() then raise exception 'Nur für den Server-Lauf' using errcode = '42501'; end if;
  for o in select id from public.organizations where active loop v_n := v_n + public.notify_due_handovers(o.id); end loop;
  return jsonb_build_object('neu', v_n);
end $$;

-- Offene Mails (älteste zuerst) mit Empfänger-Adresse; Anlass schon erledigt oder Person nicht mehr aktiv → entfällt
create or replace function public.notify_mail_due(p_limit int default 100)
returns table (id uuid, org_name text, to_email text, to_name text, subject text, text text, link text)
language plpgsql security definer set search_path = public as $$
declare v_p text;
begin
  if not public.is_operator() then raise exception 'Nur für den Server-Lauf' using errcode = '42501'; end if;
  v_p := public.qual_begin();
  update public.notifications n set mail_status = 'entfallen'
   where n.mail_status = 'offen' and (n.resolved_at is not null or not exists (
     select 1 from public.memberships m join public.organizations o on o.id = m.org_id and o.active where m.org_id = n.org_id and m.user_id = n.user_id and m.active));
  perform public.qual_end(v_p);
  return query
    select n.id, o.name::text, u.email::text, (m.first_name || ' ' || m.last_name)::text, ('[ALL I CAN] ' || n.title)::text,
           ('Hallo ' || m.first_name || ',' || chr(10) || chr(10) || n.title || chr(10) || n.body || chr(10) || chr(10) || 'Firma: ' || o.name)::text, n.link
      from public.notifications n
      join public.organizations o on o.id = n.org_id
      join public.memberships m on m.org_id = n.org_id and m.user_id = n.user_id
      join auth.users u on u.id = n.user_id
     where n.mail_status = 'offen'
     order by n.created_at
     limit greatest(1, least(coalesce(p_limit, 100), 500));
end $$;

create or replace function public.notify_mail_mark(p_id uuid, p_ok boolean, p_error text default '') returns text
language plpgsql security definer set search_path = public as $$
declare v_p text; v_st text;
begin
  if not public.is_operator() then raise exception 'Nur für den Server-Lauf' using errcode = '42501'; end if;
  v_p := public.qual_begin();
  update public.notifications set mail_tries = mail_tries + 1, mail_at = now(),
         mail_status = case when p_ok then 'gesendet' when mail_tries + 1 >= 5 then 'fehler' else 'offen' end,
         mail_error = case when p_ok then '' else left(coalesce(p_error, 'Fehler'), 300) end
   where id = p_id and mail_status = 'offen'
  returning mail_status into v_st;
  perform public.qual_end(v_p);
  return coalesce(v_st, 'unverändert');
end $$;

-- ---------- Row Level Security, Löschsperre, Härtung, Rechte ----------
alter table public.notifications enable row level security;
drop policy if exists p_select on public.notifications;
create policy p_select on public.notifications for select using (user_id = auth.uid() and public.is_member(org_id));
drop trigger if exists notifications_no_delete on public.notifications;
create trigger notifications_no_delete before delete on public.notifications for each row execute function public.no_delete();
select public.core_harden('public.notifications'::regclass);
do $$
declare f text;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.notifications from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on public.notifications from authenticated;
    grant select on public.notifications to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update on public.notifications to service_role;
    revoke delete, truncate on public.notifications from service_role;
  end if;
  -- für die App (angemeldete Personen)
  foreach f in array array['public.notify_due_handovers(uuid)', 'public.notification_read(uuid[])', 'public.notification_read_all(uuid)', 'public.notify_settings(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- nur Server-Lauf und andere Funktionen
  foreach f in array array['public.notify_push(uuid, uuid, text, text, text, text, text, text, text)', 'public.notify_resolve(uuid, text, text)',
                           'public.notify_handover_recipients(uuid)', 'public.notify_run()', 'public.notify_mail_due(int)', 'public.notify_mail_mark(uuid, boolean, text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  foreach f in array array['public.notifications_guard()', 'public.shift_handovers_notify_resolve()'] loop
    execute format('revoke all on function %s from public', f);
  end loop;
end $$;
