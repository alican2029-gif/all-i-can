-- =====================================================================================================
-- ALL I CAN · PIN-Login für Werker am Tablet (AP 5h) · Supabase / PostgreSQL 15+
-- Ein Tablet am Arbeitsplatz/Shopfloor-Bereich hat ein eigenes, verstecktes Konto (Mitgliedschaft der Art „device“,
-- Stufe „Begrenzt bearbeiten“, nur Shopfloor-Bereiche). Werker melden sich daran mit Personalnummer + PIN an
-- (Mitarbeitende aus „Schulungen“, auch ohne eigenes Konto). Wiederholbar.
--   · Ohne angemeldeten Werker darf das Tablet nur lesen (can_report = false). Mit Werker-Sitzung gelten die Rechte eines
--     Melders, und actor_name liefert „V. Nachname (Team) · Tablet <Name>“ – alle vorhandenen RPCs, Trigger und der
--     Audit-Trail schreiben damit automatisch den Werker und das Gerät.
--   · Die Werker-Sitzung hängt an der Sitzung des Tablet-Kontos (JWT-Claim session_id) – kein Geheimnis im Browser.
--     Sie endet durch Abmelden, nach Inaktivität (workerIdleMin) oder nach der Höchstdauer (workerMaxH).
--   · PIN nur als bcrypt-Hash (employee_pins, für niemanden lesbar). Start-PIN und Entsperren ab „Bearbeiten & Freigeben“
--     (pin_issue, pin_unlock); bei der ersten Anmeldung muss der Werker die PIN ändern (worker_pin_change).
--   · Sperre: nach pinMaxFailed Fehlversuchen für pinLockMin Minuten; je Tablet nach 10 Fehlversuchen in 10 Minuten 5 Minuten Pause.
--   · Regeln je Firma in org_settings.security: pinLen (4–8, Standard 6), pinMaxFailed (3–10, 5), pinLockMin (5–120, 15),
--     workerIdleMin (2–60, 10), workerMaxH (1–16, 12). Ändern weiterhin nur der Host.
--   · Lesebestätigung am Tablet: dok_confirm_read speichert sie für den Werker (method 'tablet', employee_id).
--   · Tablets anlegen, koppeln, deaktivieren: Host/Administrator (device_register, device_new_code, device_update,
--     device_set_active); Koppel-Code nur als SHA-256, 15 Minuten gültig, einlösen nur über den Server (device_pair_claim).
--   · Nichts wird gelöscht. Audit-Typ 'geraet' (Verwaltung) bzw. 'schulung' (PIN eines Mitarbeitenden).
-- VORAUSSETZUNG: Migrationen bis ap5_abschluss (AP 5g).
-- =====================================================================================================

-- ---------- 1. Mitgliedschaften: Art Person/Gerät ----------
alter table public.memberships add column if not exists kind text not null default 'person';
alter table public.memberships drop constraint if exists memberships_kind_ok;
alter table public.memberships add constraint memberships_kind_ok check (
  kind in ('person', 'device') and (kind = 'person' or (level = 'begrenzt' and btrim(personnel_no) = '' and employee_id is null)));

-- Geräte-Mitgliedschaften entstehen und ändern sich nur über die Geräte-RPCs; die Art ist fest
create or replace function public.memberships_kind_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.kind <> old.kind then raise exception 'Die Art einer Mitgliedschaft (Person/Tablet) ist fest'; end if;
  if new.kind = 'device' and coalesce(current_setting('allican.device_op', true), '') <> 'on' and not public.is_operator() then
    raise exception 'Tablets werden unter „Verwaltung → Tablets & PIN“ verwaltet';
  end if;
  return new;
end $$;
drop trigger if exists memberships_kind_guard on public.memberships;
create trigger memberships_kind_guard before insert or update on public.memberships for each row execute function public.memberships_kind_guard();

-- members_v zeigt die Art mit (m.* wird beim Anlegen der Sicht festgelegt)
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

-- ---------- 2. Sicherheitsregeln um PIN und Werker-Sitzung erweitert ----------
create or replace function public.security_error(p jsonb) returns text
language plpgsql immutable as $$
declare v_k text; lim jsonb := '{"pinLen":[4,8],"pinMaxFailed":[3,10],"pinLockMin":[5,120],"workerIdleMin":[2,60],"workerMaxH":[1,16]}';
        lbl jsonb := '{"pinLen":"PIN-Länge","pinMaxFailed":"Sperre nach Fehlversuchen","pinLockMin":"Sperrdauer (Minuten)","workerIdleMin":"Werker abmelden nach Inaktivität (Minuten)","workerMaxH":"Höchstdauer Werker-Sitzung (Stunden)"}';
begin
  if p is null or jsonb_typeof(p) <> 'object' then return 'Sicherheitsregeln als Objekt angeben'; end if;
  if exists (select 1 from jsonb_object_keys(p) k where k not in ('minPw', 'sessionMin', 'requireMixed', 'pinLen', 'pinMaxFailed', 'pinLockMin', 'workerIdleMin', 'workerMaxH')) then
    return 'Unbekanntes Feld in den Sicherheitsregeln';
  end if;
  if jsonb_typeof(p->'minPw') <> 'number' or (p->>'minPw')::numeric not between 8 and 64 or (p->>'minPw')::numeric % 1 <> 0 then return 'Mindestlänge Passwort: ganze Zahl 8–64'; end if;
  if jsonb_typeof(p->'sessionMin') <> 'number' or (p->>'sessionMin')::numeric not between 5 and 720 or (p->>'sessionMin')::numeric % 1 <> 0 then return 'Abmelden nach Inaktivität: ganze Zahl 5–720 Minuten'; end if;
  if jsonb_typeof(p->'requireMixed') <> 'boolean' then return 'Groß-/Kleinbuchstaben und Ziffer: ja oder nein'; end if;
  for v_k in select jsonb_object_keys(lim) loop
    if p ? v_k and (jsonb_typeof(p->v_k) <> 'number' or (p->>v_k)::numeric % 1 <> 0
                  or (p->>v_k)::numeric not between (lim->v_k->>0)::int and (lim->v_k->>1)::int) then
      return (lbl->>v_k) || ': ganze Zahl ' || (lim->v_k->>0) || '–' || (lim->v_k->>1);
    end if;
  end loop;
  return null;
end $$;

-- wirksame PIN-/Werker-Regeln einer Firma (fehlende Felder = Standard)
create or replace function public.pin_rules(p_org uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select '{"pinLen":6,"pinMaxFailed":5,"pinLockMin":15,"workerIdleMin":10,"workerMaxH":12}'::jsonb
         || coalesce((select jsonb_strip_nulls(jsonb_build_object(
                'pinLen', s.security->'pinLen', 'pinMaxFailed', s.security->'pinMaxFailed', 'pinLockMin', s.security->'pinLockMin',
                'workerIdleMin', s.security->'workerIdleMin', 'workerMaxH', s.security->'workerMaxH'))
              from public.org_settings s where s.org_id = p_org), '{}'::jsonb)
$$;

-- ---------- 3. Tabellen ----------
create table if not exists public.shopfloor_devices (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations (id) on delete restrict,
  user_id         uuid not null unique references auth.users (id) on delete restrict,
  name            text not null check (char_length(btrim(name)) between 2 and 60),
  scope           text not null default 'frei' check (scope in ('arbeitsplatz', 'bereich', 'frei')),
  workplace_id    uuid references public.workplaces (id) on delete restrict,
  area_key        text,
  place_name      text not null default '',
  active          boolean not null default true,
  pair_code_hash  text check (pair_code_hash is null or pair_code_hash ~ '^[0-9a-f]{64}$'),
  pair_expires_at timestamptz,
  paired_at       timestamptz,
  last_seen_at    timestamptz,
  fail_count      integer not null default 0,
  fail_window_at  timestamptz,
  paused_until    timestamptz,
  created_at      timestamptz not null default now(),
  created_by      text not null default '',
  updated_at      timestamptz not null default now(),
  updated_by      text not null default '',
  constraint shopfloor_devices_scope_ok check (
    (scope = 'arbeitsplatz' and workplace_id is not null and area_key is null)
    or (scope = 'bereich' and area_key is not null and workplace_id is null)
    or (scope = 'frei' and workplace_id is null and area_key is null))
);
create unique index if not exists shopfloor_devices_name_uq on public.shopfloor_devices (org_id, lower(btrim(name))) where active;
create index if not exists shopfloor_devices_org_idx on public.shopfloor_devices (org_id);

create table if not exists public.employee_pins (
  employee_id  uuid primary key references public.employees (id) on delete restrict,
  org_id       uuid not null references public.organizations (id) on delete restrict,
  pin_hash     text not null,
  must_change  boolean not null default true,
  failed       integer not null default 0,
  locked_until timestamptz,
  set_at       timestamptz not null default now(),
  set_by       text not null default '',
  changed_at   timestamptz
);

create table if not exists public.worker_sessions (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations (id) on delete restrict,
  device_id     uuid not null references public.shopfloor_devices (id) on delete restrict,
  device_user   uuid not null,
  auth_session  text not null check (char_length(auth_session) between 1 and 100),
  employee_id   uuid not null references public.employees (id) on delete restrict,
  employee_name text not null,
  started_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  ended_at      timestamptz,
  end_reason    text check (end_reason in ('abgemeldet', 'inaktiv', 'wechsel', 'gesperrt', 'pin_neu', 'geraet_deaktiviert')),
  check ((ended_at is null) = (end_reason is null))
);
create index if not exists worker_sessions_live_idx on public.worker_sessions (device_user, auth_session) where ended_at is null;
create index if not exists worker_sessions_org_idx on public.worker_sessions (org_id, started_at desc);

-- Schreiben nur über die RPCs dieser Migration (Schalter allican.device_op)
create or replace function public.device_rpc_guard() returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('allican.device_op', true), '') <> 'on' then
    raise exception 'Änderungen an % nur über die vorgesehenen Funktionen', tg_argv[0] using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and tg_table_name = 'worker_sessions' then
    if old.ended_at is not null then raise exception 'Beendete Werker-Sitzungen sind unveränderlich'; end if;
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.shopfloor_devices;
create trigger ab_guard before insert or update on public.shopfloor_devices for each row execute function public.device_rpc_guard('Tablets');
drop trigger if exists ab_guard on public.employee_pins;
create trigger ab_guard before insert or update on public.employee_pins for each row execute function public.device_rpc_guard('PINs');
drop trigger if exists ab_guard on public.worker_sessions;
create trigger ab_guard before insert or update on public.worker_sessions for each row execute function public.device_rpc_guard('Werker-Sitzungen');

-- ---------- 4. Hilfen: Gerät, Werker-Sitzung, Rechte, handelnde Person ----------
create or replace function public.jwt_session_id() returns text language sql stable as $$
  select nullif(coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'session_id',
                         current_setting('request.jwt.claim.session_id', true)), '')
$$;

create or replace function public.is_device(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = auth.uid() and m.kind = 'device' and m.active)
$$;

-- laufende Werker-Sitzung dieses Tablets (diese Konto-Sitzung, nicht abgelaufen); sonst eine leere Zeile
create or replace function public.worker_session_now(p_org uuid) returns public.worker_sessions
language sql stable security definer set search_path = public as $$
  select w.* from public.worker_sessions w
    join public.shopfloor_devices d on d.id = w.device_id and d.active
    cross join lateral (select public.pin_rules(p_org) r) x
   where w.org_id = p_org and w.device_user = auth.uid() and w.auth_session = public.jwt_session_id() and w.ended_at is null
     and w.last_seen_at > now() - make_interval(mins => (x.r->>'workerIdleMin')::int)
     and w.started_at > now() - make_interval(hours => (x.r->>'workerMaxH')::int)
   order by w.started_at desc limit 1
$$;

create or replace function public.actor_employee_id(p_org uuid) returns uuid language sql stable as $$
  select (public.worker_session_now(p_org)).employee_id
$$;

-- Melden/Schreiben: Tablets nur mit angemeldetem Werker
create or replace function public.can_report(p_org uuid) returns boolean language sql stable as $$
  select coalesce(public.org_level(p_org) in ('host','admin','freigabe','bearbeiten','begrenzt'), false)
     and (not public.is_device(p_org) or (public.worker_session_now(p_org)).id is not null)
$$;

-- Handelnde Person: am Tablet „Werker · Tablet <Name>“ bzw. nur das Tablet
create or replace function public.actor_name(p_org uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    case when public.setup_mode(p_org) then nullif(current_setting('allican.actor', true), '') end,
    (select coalesce((select w.employee_name || ' · ' from public.worker_session_now(p_org) w where w.id is not null), '') || 'Tablet ' || d.name
       from public.shopfloor_devices d join public.memberships m on m.user_id = d.user_id and m.org_id = d.org_id and m.kind = 'device'
      where d.org_id = p_org and d.user_id = auth.uid() limit 1),
    (select upper(left(btrim(m.first_name), 1)) || '. ' || btrim(m.last_name)
            || case when coalesce(nullif(btrim(m.position), ''), m.dept_code) is not null
                    then ' (' || coalesce(nullif(btrim(m.position), ''), m.dept_code) || ')' else '' end
       from public.memberships m where m.org_id = p_org and m.user_id = auth.uid() limit 1),
    case when public.is_operator() then coalesce(nullif(current_setting('allican.actor', true), ''), 'Betreiber') else 'Unbekannt' end)
$$;

-- Anzeigename eines Mitarbeitenden wie bei der Unterweisung („V. Nachname (Team)“)
create or replace function public.employee_label(e public.employees) returns text language sql immutable as $$
  select upper(left(btrim(e.first_name), 1)) || '. ' || btrim(e.last_name) || ' (' || btrim(e.team) || ')'
$$;

-- PIN zu einfach? (gleiche Ziffern, auf-/absteigende Folge, Personalnummer) – gleiche Regel wie pinProblems in src/lib/pinLogic.ts
create or replace function public.pin_trivial(p_pin text, p_persnr text default '') returns boolean language plpgsql immutable as $$
declare i int; up boolean := true; down boolean := true;
begin
  if p_pin ~ '^(\d)\1*$' then return true; end if;
  for i in 2 .. char_length(p_pin) loop
    if substr(p_pin, i, 1)::int <> substr(p_pin, i - 1, 1)::int + 1 then up := false; end if;
    if substr(p_pin, i, 1)::int <> substr(p_pin, i - 1, 1)::int - 1 then down := false; end if;
  end loop;
  return up or down or (btrim(coalesce(p_persnr, '')) <> '' and p_pin = regexp_replace(p_persnr, '\D', '', 'g'));
end $$;

create or replace function public.pin_random(p_len int) returns text language plpgsql volatile as $$
declare v text; b bytea; i int;
begin
  loop
    b := extensions.gen_random_bytes(p_len); v := '';
    for i in 0 .. p_len - 1 loop v := v || (get_byte(b, i) % 10)::text; end loop;
    exit when not public.pin_trivial(v);
  end loop;
  return v;
end $$;

-- Koppel-Code: 8 Zeichen ohne verwechselbare Zeichen (ohne I, O, 0, 1); gespeichert nur als SHA-256 ohne Bindestrich
create or replace function public.device_code_new() returns text language plpgsql volatile as $$
declare a constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; b bytea := extensions.gen_random_bytes(8); v text := ''; i int;
begin
  for i in 0 .. 7 loop v := v || substr(a, get_byte(b, i) % 32 + 1, 1); end loop;
  return left(v, 4) || '-' || right(v, 4);
end $$;
create or replace function public.device_code_hash(p_code text) returns text language sql immutable as $$
  select encode(sha256(convert_to(regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g'), 'UTF8')), 'hex')
$$;

-- Einsatzort prüfen und Namen als Schnappschuss liefern
create or replace function public.device_place(p_org uuid, p_scope text, p_workplace uuid, p_area text) returns text
language plpgsql stable security definer set search_path = public as $$
declare v text;
begin
  if p_scope = 'arbeitsplatz' then
    select w.name into v from public.workplaces w where w.id = p_workplace and w.org_id = p_org and w.active;
    if v is null then raise exception 'Arbeitsplatz nicht gefunden' using errcode = '23503'; end if;
  elsif p_scope = 'bereich' then
    select p.label into v from public.picklist_items p where p.org_id = p_org and p.list_key = 'sfmBereiche' and p.item_key = p_area and p.active;
    if v is null then raise exception 'Shopfloor-Bereich nicht gefunden' using errcode = '23503'; end if;
  elsif p_scope = 'frei' then v := '';
  else raise exception 'Unbekannter Einsatzort' using errcode = '22023';
  end if;
  return v;
end $$;

-- ---------- 5. Tablets verwalten (Host/Administrator) ----------
create or replace function public.device_register(p_org uuid, p_user uuid, p_name text, p_scope text default 'frei',
  p_workplace uuid default null, p_area text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_name text := btrim(coalesce(p_name, '')); v_place text; v_code text; d public.shopfloor_devices; v_by text;
begin
  if not public.can_admin(p_org) or public.is_device(p_org) then raise exception 'Tablets verwalten Host und Administrator' using errcode = '42501'; end if;
  if not exists (select 1 from auth.users where id = p_user) then raise exception 'Gerätekonto nicht gefunden' using errcode = '23503'; end if;
  if exists (select 1 from public.memberships where user_id = p_user) then raise exception 'Das Gerätekonto ist schon vergeben' using errcode = '23505'; end if;
  if char_length(v_name) not between 2 and 60 then raise exception 'Name des Tablets: 2–60 Zeichen' using errcode = '23514'; end if;
  if exists (select 1 from public.shopfloor_devices where org_id = p_org and active and lower(btrim(name)) = lower(v_name)) then
    raise exception 'Ein aktives Tablet mit diesem Namen gibt es schon' using errcode = '23505';
  end if;
  v_place := public.device_place(p_org, p_scope, case when p_scope = 'arbeitsplatz' then p_workplace end, case when p_scope = 'bereich' then p_area end);
  v_by := public.actor_name(p_org);
  v_code := public.device_code_new();
  perform set_config('allican.device_op', 'on', true);
  insert into public.memberships (org_id, user_id, level, areas, first_name, last_name, kind, color)
  values (p_org, p_user, 'begrenzt', array['anlagen', 'dokumente', 'fehler', 'karten', 'pruefmittel', 'sfm', 'uebergabe'], 'Tablet', left(v_name, 60), 'device', '#64748b');
  insert into public.shopfloor_devices (org_id, user_id, name, scope, workplace_id, area_key, place_name, pair_code_hash, pair_expires_at, created_by, updated_by)
  values (p_org, p_user, v_name, p_scope, case when p_scope = 'arbeitsplatz' then p_workplace end, case when p_scope = 'bereich' then p_area end,
          v_place, public.device_code_hash(v_code), now() + interval '15 minutes', v_by, v_by)
  returning * into d;
  perform set_config('allican.device_op', '', true);
  perform public.audit_append(p_org, null, 'geraet', d.id::text, d.name, 'insert', null,
    'Tablet angelegt: ' || d.name || case when v_place <> '' then ' (' || v_place || ')' else '' end);
  return jsonb_build_object('id', d.id, 'code', v_code, 'expires_at', d.pair_expires_at);
end $$;

create or replace function public.device_new_code(p_device uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d public.shopfloor_devices; v_code text;
begin
  select * into d from public.shopfloor_devices where id = p_device;
  if d.id is null or not public.can_admin(d.org_id) or public.is_device(d.org_id) then raise exception 'Tablet nicht gefunden' using errcode = '42501'; end if;
  if not d.active then raise exception 'Das Tablet ist deaktiviert' using errcode = '23514'; end if;
  v_code := public.device_code_new();
  perform set_config('allican.device_op', 'on', true);
  update public.shopfloor_devices set pair_code_hash = public.device_code_hash(v_code), pair_expires_at = now() + interval '15 minutes',
         updated_at = now(), updated_by = public.actor_name(d.org_id) where id = d.id returning * into d;
  perform set_config('allican.device_op', '', true);
  perform public.audit_append(d.org_id, null, 'geraet', d.id::text, d.name, 'update', null, 'Neuer Koppel-Code für Tablet ' || d.name || ' (15 Minuten gültig)');
  return jsonb_build_object('id', d.id, 'code', v_code, 'expires_at', d.pair_expires_at);
end $$;

create or replace function public.device_update(p_device uuid, p_name text, p_scope text, p_workplace uuid default null, p_area text default null)
returns public.shopfloor_devices
language plpgsql security definer set search_path = public as $$
declare d public.shopfloor_devices; n public.shopfloor_devices; v_name text := btrim(coalesce(p_name, '')); v_place text;
begin
  select * into d from public.shopfloor_devices where id = p_device;
  if d.id is null or not public.can_admin(d.org_id) or public.is_device(d.org_id) then raise exception 'Tablet nicht gefunden' using errcode = '42501'; end if;
  if char_length(v_name) not between 2 and 60 then raise exception 'Name des Tablets: 2–60 Zeichen' using errcode = '23514'; end if;
  if d.active and exists (select 1 from public.shopfloor_devices where org_id = d.org_id and active and id <> d.id and lower(btrim(name)) = lower(v_name)) then
    raise exception 'Ein aktives Tablet mit diesem Namen gibt es schon' using errcode = '23505';
  end if;
  v_place := public.device_place(d.org_id, p_scope, case when p_scope = 'arbeitsplatz' then p_workplace end, case when p_scope = 'bereich' then p_area end);
  perform set_config('allican.device_op', 'on', true);
  update public.shopfloor_devices set name = v_name, scope = p_scope,
         workplace_id = case when p_scope = 'arbeitsplatz' then p_workplace end, area_key = case when p_scope = 'bereich' then p_area end,
         place_name = v_place, updated_at = now(), updated_by = public.actor_name(d.org_id)
   where id = d.id returning * into n;
  update public.memberships set last_name = left(v_name, 60) where user_id = d.user_id and org_id = d.org_id and last_name <> left(v_name, 60);
  perform set_config('allican.device_op', '', true);
  if (n.name, n.scope, n.place_name) is distinct from (d.name, d.scope, d.place_name) then
    perform public.audit_append(d.org_id, null, 'geraet', d.id::text, n.name, 'update',
      jsonb_build_object('name', jsonb_build_object('old', d.name, 'new', n.name), 'place', jsonb_build_object('old', d.place_name, 'new', n.place_name)),
      'Tablet geändert: ' || n.name || case when n.place_name <> '' then ' (' || n.place_name || ')' else ' (frei)' end);
  end if;
  return n;
end $$;

create or replace function public.device_set_active(p_device uuid, p_active boolean, p_reason text default '') returns public.shopfloor_devices
language plpgsql security definer set search_path = public as $$
declare d public.shopfloor_devices; v_reason text := btrim(coalesce(p_reason, '')); v_n int;
begin
  select * into d from public.shopfloor_devices where id = p_device;
  if d.id is null or not public.can_admin(d.org_id) or public.is_device(d.org_id) then raise exception 'Tablet nicht gefunden' using errcode = '42501'; end if;
  if d.active = p_active then return d; end if;
  if not p_active and char_length(v_reason) < 5 then raise exception 'Bitte einen Grund angeben (mindestens 5 Zeichen)' using errcode = '23514'; end if;
  if p_active and exists (select 1 from public.shopfloor_devices where org_id = d.org_id and active and id <> d.id and lower(btrim(name)) = lower(btrim(d.name))) then
    raise exception 'Ein aktives Tablet mit diesem Namen gibt es schon' using errcode = '23505';
  end if;
  perform set_config('allican.device_op', 'on', true);
  update public.memberships set active = p_active where user_id = d.user_id and org_id = d.org_id;
  if not p_active then
    update public.worker_sessions set ended_at = now(), end_reason = 'geraet_deaktiviert' where device_id = d.id and ended_at is null;
    get diagnostics v_n = row_count;
  end if;
  update public.shopfloor_devices set active = p_active, pair_code_hash = null, pair_expires_at = null,
         updated_at = now(), updated_by = public.actor_name(d.org_id) where id = d.id returning * into d;
  perform set_config('allican.device_op', '', true);
  perform public.audit_append(d.org_id, null, 'geraet', d.id::text, d.name, 'update', jsonb_build_object('active', jsonb_build_object('old', not p_active, 'new', p_active)),
    case when p_active then 'Tablet wieder aktiviert: ' || d.name
         else 'Tablet deaktiviert: ' || d.name || ' – „' || v_reason || '“' || case when coalesce(v_n, 0) > 0 then ' (Werker-Sitzung beendet)' else '' end end);
  return d;
end $$;

-- Koppel-Code einlösen (nur der Server mit service_role; liefert das Gerätekonto, damit der Server die Sitzung erzeugt)
create or replace function public.device_pair_claim(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d public.shopfloor_devices;
begin
  if not public.is_operator() then raise exception 'Nur für den Server' using errcode = '42501'; end if;
  if char_length(regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g')) <> 8 then return null; end if;
  select * into d from public.shopfloor_devices
   where pair_code_hash = public.device_code_hash(p_code) and pair_expires_at > now() and active for update;
  if d.id is null then return null; end if;
  perform set_config('allican.device_op', 'on', true);
  perform set_config('allican.actor', 'System (Kopplung)', true);
  update public.shopfloor_devices set pair_code_hash = null, pair_expires_at = null, paired_at = now(), last_seen_at = now(), updated_at = now(),
         updated_by = 'System (Kopplung)' where id = d.id;
  perform set_config('allican.device_op', '', true);
  perform public.audit_append(d.org_id, null, 'geraet', d.id::text, d.name, 'update', null, 'Tablet gekoppelt: ' || d.name);
  perform set_config('allican.actor', '', true);
  return jsonb_build_object('id', d.id, 'org_id', d.org_id, 'user_id', d.user_id, 'name', d.name);
end $$;

-- ---------- 6. PIN vergeben, entsperren, Status (ab „Bearbeiten & Freigeben“ bzw. Status ab Bearbeiten) ----------
create or replace function public.pin_issue(p_employee uuid) returns text
language plpgsql security definer set search_path = public as $$
declare e public.employees; v_pin text; v_by text; v_new boolean;
begin
  select * into e from public.employees where id = p_employee;
  if e.id is null or not public.is_member(e.org_id) then raise exception 'Mitarbeiter/in nicht gefunden' using errcode = '42501'; end if;
  if not public.can_approve(e.org_id) or public.is_device(e.org_id) then
    raise exception 'PINs vergeben QM-Leitung (Bearbeiten & Freigeben), Administration und Host' using errcode = '42501';
  end if;
  if not e.active then raise exception '% % ist ausgeschieden', e.first_name, e.last_name using errcode = '23514'; end if;
  if btrim(e.personal_nr) = '' then raise exception 'Für die PIN-Anmeldung braucht % % eine Personalnummer', e.first_name, e.last_name using errcode = '23514'; end if;
  v_pin := public.pin_random((public.pin_rules(e.org_id)->>'pinLen')::int);
  v_by := public.actor_name(e.org_id);
  v_new := not exists (select 1 from public.employee_pins where employee_id = e.id);
  perform set_config('allican.device_op', 'on', true);
  insert into public.employee_pins (employee_id, org_id, pin_hash, must_change, failed, locked_until, set_at, set_by, changed_at)
  values (e.id, e.org_id, extensions.crypt(v_pin, extensions.gen_salt('bf', 8)), true, 0, null, now(), v_by, null)
  on conflict (employee_id) do update set pin_hash = excluded.pin_hash, must_change = true, failed = 0, locked_until = null,
     set_at = now(), set_by = excluded.set_by, changed_at = null;
  update public.worker_sessions set ended_at = now(), end_reason = 'pin_neu' where employee_id = e.id and ended_at is null;
  perform set_config('allican.device_op', '', true);
  perform public.audit_append(e.org_id, null, 'schulung', e.id::text, e.first_name || ' ' || e.last_name, 'update', null,
    case when v_new then 'Start-PIN vergeben' else 'PIN zurückgesetzt (neue Start-PIN)' end || ' für ' || public.employee_label(e)
      || ' – Änderung bei der ersten Anmeldung am Tablet Pflicht');
  return v_pin;
end $$;

create or replace function public.pin_unlock(p_employee uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare e public.employees; p public.employee_pins;
begin
  select * into e from public.employees where id = p_employee;
  if e.id is null or not public.is_member(e.org_id) then raise exception 'Mitarbeiter/in nicht gefunden' using errcode = '42501'; end if;
  if not public.can_approve(e.org_id) or public.is_device(e.org_id) then
    raise exception 'PINs entsperren QM-Leitung (Bearbeiten & Freigeben), Administration und Host' using errcode = '42501';
  end if;
  select * into p from public.employee_pins where employee_id = e.id;
  if p.employee_id is null then raise exception 'Für % % ist keine PIN vergeben', e.first_name, e.last_name using errcode = '23514'; end if;
  if p.failed = 0 and (p.locked_until is null or p.locked_until <= now()) then return false; end if;
  perform set_config('allican.device_op', 'on', true);
  update public.employee_pins set failed = 0, locked_until = null where employee_id = e.id;
  perform set_config('allican.device_op', '', true);
  perform public.audit_append(e.org_id, null, 'schulung', e.id::text, e.first_name || ' ' || e.last_name, 'update', null, 'PIN entsperrt für ' || public.employee_label(e));
  return true;
end $$;

create or replace function public.pin_status(p_org uuid)
returns table (employee_id uuid, must_change boolean, failed integer, locked_until timestamptz, set_at timestamptz, set_by text, changed_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_edit(p_org) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  return query select p.employee_id, p.must_change, p.failed, case when p.locked_until > now() then p.locked_until end, p.set_at, p.set_by, p.changed_at
                 from public.employee_pins p where p.org_id = p_org;
end $$;

-- ---------- 7. Werker an- und abmelden (nur am Tablet) ----------
-- Fehlversuche werden gespeichert – deshalb Antwort als Objekt statt Fehler: {ok, msg} bzw. {ok, employee_id, name, must_change, …}
create or replace function public.worker_login(p_org uuid, p_personnel text, p_pin text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d public.shopfloor_devices; e public.employees; p public.employee_pins; r jsonb := public.pin_rules(p_org);
        v_sess text := public.jwt_session_id(); v_ok boolean; v_locked boolean := false; w public.worker_sessions; v_label text;
begin
  select * into d from public.shopfloor_devices where org_id = p_org and user_id = auth.uid() and active;
  if d.id is null or not public.is_device(p_org) then raise exception 'PIN-Anmeldung nur an einem gekoppelten Tablet' using errcode = '42501'; end if;
  if v_sess is null then raise exception 'Sitzung des Tablets ohne Kennung – bitte das Tablet neu koppeln' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('worker_login:' || d.id::text));
  select * into d from public.shopfloor_devices where id = d.id;
  if d.paused_until > now() then
    return jsonb_build_object('ok', false, 'msg', 'Zu viele Fehlversuche an diesem Tablet – bitte in '
      || greatest(1, ceil(extract(epoch from d.paused_until - now()) / 60))::int || ' Minuten erneut versuchen.');
  end if;
  select * into e from public.employees x where x.org_id = p_org and x.active and btrim(x.personal_nr) <> ''
     and lower(btrim(x.personal_nr)) = lower(btrim(coalesce(p_personnel, ''))) limit 1;
  if e.id is not null then select * into p from public.employee_pins where employee_id = e.id for update; end if;
  if p.employee_id is not null and p.locked_until > now() then
    return jsonb_build_object('ok', false, 'msg', 'PIN gesperrt bis ' || to_char(p.locked_until at time zone public.org_timezone(p_org), 'HH24:MI')
      || ' Uhr – bitte an die Schichtführung oder QM-Leitung wenden.');
  end if;
  v_ok := coalesce(p.employee_id is not null and coalesce(p_pin, '') ~ '^\d{4,8}$' and p.pin_hash = extensions.crypt(p_pin, p.pin_hash), false);
  perform set_config('allican.device_op', 'on', true);
  if not v_ok then
    update public.shopfloor_devices
       set fail_count = case when fail_window_at is null or fail_window_at < now() - interval '10 minutes' then 1 else fail_count + 1 end,
           fail_window_at = case when fail_window_at is null or fail_window_at < now() - interval '10 minutes' then now() else fail_window_at end
     where id = d.id returning * into d;
    if d.fail_count >= 10 then
      update public.shopfloor_devices set paused_until = now() + interval '5 minutes', fail_count = 0, fail_window_at = null where id = d.id;
    end if;
    if p.employee_id is not null then
      update public.employee_pins set failed = failed + 1 where employee_id = e.id returning * into p;
      if p.failed >= (r->>'pinMaxFailed')::int then
        update public.employee_pins set locked_until = now() + make_interval(mins => (r->>'pinLockMin')::int), failed = 0 where employee_id = e.id;
        v_locked := true;
      end if;
    end if;
    perform set_config('allican.device_op', '', true);
    perform public.audit_append(p_org, null, 'geraet', d.id::text, d.name, 'login', null,
      'Fehlgeschlagene PIN-Anmeldung' || case when e.id is not null then ' für ' || public.employee_label(e) else ' (unbekannte Personalnummer oder keine PIN)' end
        || case when v_locked then ' – PIN für ' || (r->>'pinLockMin') || ' Minuten gesperrt' else '' end);
    return jsonb_build_object('ok', false, 'msg', case when v_locked
      then 'Zu viele Fehlversuche – PIN für ' || (r->>'pinLockMin') || ' Minuten gesperrt.' else 'Personalnummer oder PIN falsch.' end);
  end if;
  v_label := public.employee_label(e);
  update public.employee_pins set failed = 0 where employee_id = e.id and failed <> 0;
  update public.shopfloor_devices set fail_count = 0, fail_window_at = null, last_seen_at = now() where id = d.id;
  update public.worker_sessions set ended_at = now(), end_reason = 'wechsel'
   where device_user = auth.uid() and auth_session = v_sess and ended_at is null;
  insert into public.worker_sessions (org_id, device_id, device_user, auth_session, employee_id, employee_name)
  values (p_org, d.id, auth.uid(), v_sess, e.id, v_label) returning * into w;
  perform set_config('allican.device_op', '', true);
  perform public.audit_append(p_org, null, 'geraet', d.id::text, d.name, 'login', null, 'Werker angemeldet: ' || v_label);
  return jsonb_build_object('ok', true, 'session_id', w.id, 'employee_id', e.id, 'name', v_label, 'must_change', p.must_change,
    'started_at', w.started_at, 'idle_min', (r->>'workerIdleMin')::int, 'max_h', (r->>'workerMaxH')::int);
end $$;

create or replace function public.worker_pin_change(p_org uuid, p_old text, p_new text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare w public.worker_sessions := public.worker_session_now(p_org); p public.employee_pins; e public.employees; r jsonb := public.pin_rules(p_org);
        v_len int := (r->>'pinLen')::int; v_locked boolean := false;
begin
  if w.id is null then raise exception 'Bitte zuerst mit Personalnummer und PIN anmelden' using errcode = '42501'; end if;
  select * into p from public.employee_pins where employee_id = w.employee_id for update;
  select * into e from public.employees where id = w.employee_id;
  if p.employee_id is null or not coalesce(coalesce(p_old, '') ~ '^\d{4,8}$' and p.pin_hash = extensions.crypt(p_old, p.pin_hash), false) then
    perform set_config('allican.device_op', 'on', true);
    update public.employee_pins set failed = failed + 1 where employee_id = w.employee_id returning * into p;
    if p.failed >= (r->>'pinMaxFailed')::int then
      update public.employee_pins set locked_until = now() + make_interval(mins => (r->>'pinLockMin')::int), failed = 0 where employee_id = w.employee_id;
      update public.worker_sessions set ended_at = now(), end_reason = 'gesperrt' where id = w.id;
      v_locked := true;
    end if;
    perform set_config('allican.device_op', '', true);
    return jsonb_build_object('ok', false, 'locked', v_locked, 'msg', case when v_locked
      then 'Zu viele Fehlversuche – PIN gesperrt, Sie wurden abgemeldet.' else 'Die bisherige PIN stimmt nicht.' end);
  end if;
  if coalesce(p_new, '') !~ ('^\d{' || v_len || '}$') then
    return jsonb_build_object('ok', false, 'msg', 'Die neue PIN muss genau ' || v_len || ' Ziffern haben.');
  end if;
  if p_new = p_old then return jsonb_build_object('ok', false, 'msg', 'Die neue PIN muss sich von der bisherigen unterscheiden.'); end if;
  if public.pin_trivial(p_new, e.personal_nr) then
    return jsonb_build_object('ok', false, 'msg', 'Die PIN ist zu einfach (gleiche Ziffern, Zahlenfolge oder Personalnummer).');
  end if;
  perform set_config('allican.device_op', 'on', true);
  update public.employee_pins set pin_hash = extensions.crypt(p_new, extensions.gen_salt('bf', 8)), must_change = false, failed = 0,
         locked_until = null, changed_at = now() where employee_id = w.employee_id;
  update public.worker_sessions set last_seen_at = now() where id = w.id;
  perform set_config('allican.device_op', '', true);
  perform public.audit_append(p_org, null, 'schulung', e.id::text, e.first_name || ' ' || e.last_name, 'update', null,
    'PIN selbst geändert am ' || (select 'Tablet ' || name from public.shopfloor_devices where id = w.device_id));
  return jsonb_build_object('ok', true);
end $$;

-- Aktivität melden (hält die Werker-Sitzung offen); false = keine gültige Sitzung mehr
create or replace function public.worker_ping(p_org uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare w public.worker_sessions := public.worker_session_now(p_org);
begin
  if not public.is_device(p_org) then return false; end if;
  perform set_config('allican.device_op', 'on', true);
  update public.shopfloor_devices set last_seen_at = now() where org_id = p_org and user_id = auth.uid() and (last_seen_at is null or last_seen_at < now() - interval '1 minute');
  if w.id is not null then update public.worker_sessions set last_seen_at = now() where id = w.id; end if;
  perform set_config('allican.device_op', '', true);
  return w.id is not null;
end $$;

-- Abmelden (auch eine wegen Inaktivität schon abgelaufene Sitzung wird sauber beendet)
create or replace function public.worker_logout(p_org uuid, p_reason text default 'abgemeldet') returns boolean
language plpgsql security definer set search_path = public as $$
declare w public.worker_sessions; v_reason text := case when p_reason = 'inaktiv' then 'inaktiv' else 'abgemeldet' end; d public.shopfloor_devices;
begin
  if not public.is_device(p_org) then return false; end if;
  select * into w from public.worker_sessions where device_user = auth.uid() and auth_session = public.jwt_session_id() and ended_at is null and org_id = p_org
   order by started_at desc limit 1;
  if w.id is null then return false; end if;
  select * into d from public.shopfloor_devices where id = w.device_id;
  perform public.audit_append(p_org, null, 'geraet', d.id::text, d.name, 'logout', null,
    case when v_reason = 'inaktiv' then 'Werker automatisch abgemeldet (Inaktivität): ' else 'Werker abgemeldet: ' end || w.employee_name);
  perform set_config('allican.device_op', 'on', true);
  update public.worker_sessions set ended_at = now(), end_reason = v_reason
   where device_user = auth.uid() and auth_session = public.jwt_session_id() and ended_at is null;
  perform set_config('allican.device_op', '', true);
  return true;
end $$;

-- Zustand für die App: null = kein Tablet; sonst Gerät, Regeln und ggf. angemeldeter Werker
create or replace function public.worker_current(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d public.shopfloor_devices; w public.worker_sessions; p public.employee_pins; e public.employees; r jsonb := public.pin_rules(p_org);
begin
  if not public.is_device(p_org) then return null; end if;
  select * into d from public.shopfloor_devices where org_id = p_org and user_id = auth.uid();
  w := public.worker_session_now(p_org);
  if w.id is not null then
    select * into p from public.employee_pins where employee_id = w.employee_id;
    select * into e from public.employees where id = w.employee_id;
  end if;
  return jsonb_build_object(
    'device', jsonb_build_object('id', d.id, 'name', d.name, 'scope', d.scope, 'workplace_id', d.workplace_id, 'area_key', d.area_key, 'place_name', d.place_name),
    'rules', r,
    'worker', case when w.id is null then null else jsonb_build_object('session_id', w.id, 'employee_id', w.employee_id, 'name', w.employee_name,
                'must_change', coalesce(p.must_change, false), 'started_at', w.started_at, 'last_seen_at', w.last_seen_at,
                'first_name', btrim(e.first_name), 'last_name', btrim(e.last_name), 'team', btrim(e.team)) end);
end $$;

-- ---------- 8. Lesebestätigung am Tablet: für den angemeldeten Werker ----------
alter table public.document_reads drop constraint if exists document_reads_method_ok;
alter table public.document_reads add constraint document_reads_method_ok check (
  (method = 'selbst' and user_id is not null and employee_id is null)
  or (method = 'unterwiesen' and employee_id is not null and user_id is null and confirmed_by_user_id is not null)
  or (method = 'tablet' and employee_id is not null and user_id is null and confirmed_by_user_id is not null));

create or replace function public.dok_confirm_read(p_doc uuid) returns public.document_reads
language plpgsql security definer set search_path = public as $$
declare d public.documents; v_rev int; x public.document_reads; v_p text; v_emp uuid; w public.worker_sessions;
begin
  select * into d from public.documents where id = p_doc;
  if d.id is null or not d.active or not public.is_member(d.org_id) or auth.uid() is null then raise exception 'Dokument nicht gefunden' using errcode = '42501'; end if;
  select rev into v_rev from public.document_revisions where document_id = d.id and status = 'gueltig';
  if v_rev is null then raise exception 'Keine gültige Fassung' using errcode = '23514'; end if;
  if public.is_device(d.org_id) then
    w := public.worker_session_now(d.org_id);
    if w.id is null then raise exception 'Bitte zuerst mit Personalnummer und PIN anmelden' using errcode = '42501'; end if;
    select * into x from public.document_reads where document_id = d.id and rev = v_rev and employee_id = w.employee_id;
    if x.id is not null then return x; end if;
    select r.* into x from public.document_reads r join public.memberships m on m.user_id = r.user_id and m.org_id = d.org_id
     where r.document_id = d.id and r.rev = v_rev and m.employee_id = w.employee_id limit 1;
    if x.id is not null then return x; end if;
    perform pg_advisory_xact_lock(hashtext('dok_read:' || d.id::text));
    v_p := public.qual_begin();
    insert into public.document_reads (org_id, document_id, rev, user_id, user_name, employee_id, method, confirmed_by, confirmed_by_user_id)
    values (d.org_id, d.id, v_rev, null, w.employee_name, w.employee_id, 'tablet', public.actor_name(d.org_id), auth.uid()) returning * into x;
    perform public.qual_end(v_p);
    perform public.audit_append(d.org_id, null, 'dok', d.id::text, d.nr, 'insert', jsonb_build_object('_t', 'document_reads', '_rev', v_rev, 'method', 'tablet'),
      'Gelesen und verstanden am Tablet: Rev. ' || v_rev);
    return x;
  end if;
  select * into x from public.document_reads where document_id = d.id and rev = v_rev and user_id = auth.uid();
  if x.id is not null then return x; end if;
  select employee_id into v_emp from public.memberships where org_id = d.org_id and user_id = auth.uid();
  if v_emp is not null then
    select * into x from public.document_reads where document_id = d.id and rev = v_rev and employee_id = v_emp;
    if x.id is not null then return x; end if;
  end if;
  v_p := public.qual_begin();
  insert into public.document_reads (org_id, document_id, rev, user_id, user_name) values (d.org_id, d.id, v_rev, auth.uid(), public.actor_name(d.org_id)) returning * into x;
  perform public.qual_end(v_p);
  perform public.audit_append(d.org_id, null, 'dok', d.id::text, d.nr, 'insert', jsonb_build_object('_t', 'document_reads', '_rev', v_rev), 'Gelesen und verstanden: Rev. ' || v_rev);
  return x;
end $$;

-- Melder sehen eigene Bestätigungen; am Tablet die des angemeldeten Werkers
drop policy if exists p_select on public.document_reads;
create policy p_select on public.document_reads for select using (public.can_view_quality(org_id) or (public.is_member(org_id) and (user_id = auth.uid()
  or employee_id = (select m.employee_id from public.memberships m where m.org_id = document_reads.org_id and m.user_id = auth.uid())
  or employee_id = public.actor_employee_id(org_id))));

-- ---------- 9. Row Level Security, Löschsperre, Härtung, Rechte ----------
alter table public.shopfloor_devices enable row level security;
alter table public.employee_pins enable row level security;
alter table public.worker_sessions enable row level security;
drop policy if exists p_select on public.shopfloor_devices;
create policy p_select on public.shopfloor_devices for select using (public.can_admin(org_id) or user_id = auth.uid());
drop policy if exists p_select on public.worker_sessions;
create policy p_select on public.worker_sessions for select using (public.can_admin(org_id) or device_user = auth.uid());
-- employee_pins: keine Lese-Policy – der PIN-Hash ist für niemanden lesbar (Status über pin_status)

do $$
declare t text; f text;
begin
  foreach t in array array['shopfloor_devices', 'employee_pins', 'worker_sessions'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_no_delete', t);
    execute format('create trigger %I before delete on public.%I for each row execute function public.no_delete()', t || '_no_delete', t);
    perform public.core_harden(('public.' || t)::regclass);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on public.%I from anon', t); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on public.%I from authenticated', t);
      if t <> 'employee_pins' then execute format('grant select on public.%I to authenticated', t); end if;
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant select, insert, update on public.%I to service_role', t);
      execute format('revoke delete, truncate on public.%I from service_role', t);
    end if;
  end loop;
  foreach f in array array[
      'public.device_register(uuid, uuid, text, text, uuid, text)', 'public.device_new_code(uuid)', 'public.device_update(uuid, text, text, uuid, text)',
      'public.device_set_active(uuid, boolean, text)', 'public.pin_issue(uuid)', 'public.pin_unlock(uuid)', 'public.pin_status(uuid)',
      'public.worker_login(uuid, text, text)', 'public.worker_pin_change(uuid, text, text)', 'public.worker_ping(uuid)',
      'public.worker_logout(uuid, text)', 'public.worker_current(uuid)', 'public.pin_rules(uuid)', 'public.is_device(uuid)',
      'public.worker_session_now(uuid)', 'public.actor_employee_id(uuid)', 'public.jwt_session_id()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- nur für den Server
  execute 'revoke all on function public.device_pair_claim(text) from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function public.device_pair_claim(text) from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on function public.device_pair_claim(text) from authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function public.device_pair_claim(text) to service_role'; end if;
  foreach f in array array['public.pin_random(integer)', 'public.device_code_new()', 'public.device_place(uuid, text, uuid, text)',
                           'public.device_rpc_guard()', 'public.memberships_kind_guard()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;
