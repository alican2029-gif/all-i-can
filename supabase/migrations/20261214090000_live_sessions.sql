-- =====================================================================================================
-- ALL I CAN · Live-Sitzungen mit QR-Beitritt ohne Konto (Phase C, 4b) · Wiederholbar.
--   · live_sessions / live_participants: Moderation ab „Bearbeiten“ (Bereich „live“), nie am Tablet; Schreiben nur per Funktion.
--   · Beitrittscode (8 Zeichen) und Teilnehmer-Token liegen nur als SHA-256 in der Datenbank.
--   · Gäste haben keinen Datenbankzugriff: live_join / live_state / live_leave ruft ausschließlich der eigene Server
--     (service_role). anon hat keine Rechte und keine Policy; anonyme Supabase-Anmeldungen werden nicht benutzt.
--   · Ablauf: 15 min bis 8 h, verlängerbar bis höchstens 12 h ab Anlage; „Beenden“ sperrt sofort.
--   · Datensparsam: Spitzname freiwillig, keine IP, keine Gerätedaten, kein „zuletzt gesehen“.
--   · Audit (Typ 'live'): Anlegen, neuer Code, Verlängern, Entfernen, Beenden – nicht je Beitritt.
-- VORAUSSETZUNG: Migrationen bis live_alle_bereiche (4a-2).
-- =====================================================================================================

insert into public.app_areas (key, label, levels, sort_order, ignores_restriction, implied_by) values
  ('live', 'Live-Sitzungen', array['host', 'admin', 'freigabe', 'bearbeiten'], 146, false, null)
on conflict (key) do update set label = excluded.label, levels = excluded.levels, sort_order = excluded.sort_order, ignores_restriction = excluded.ignores_restriction;

create or replace function public.audit_areas(p_entity text) returns text[]
language sql immutable set search_path = public, pg_temp as $$
  select case p_entity
    when 'defect' then array['fehler'] when 'analysis' then array['analyse'] when '8d' then array['8d']
    when 'fmea' then array['fmea'] when 'fmeadoc' then array['fmea'] when 'measure' then array['capa']
    when 'pruef' then array['pruef'] when 'mass' then array['mass'] when 'norm' then array['normen', 'mass'] when 'rule' then array['pruefregeln', 'pruef']
    when 'pareto' then array['pareto'] when 'sfm' then array['sfm'] when 'qaudit' then array['audit'] when 'projekt' then array['projekte']
    when 'dok' then array['dokumente'] when 'asset' then array['anlagen', 'pruefmittel'] when 'schulung' then array['schulungen']
    when 'struktur' then array['struktur'] when 'risiko' then array['risiken'] when 'review' then array['managementbewertung']
    when 'location' then array['pruefregeln'] when 'picklist' then array['auswahllisten'] when 'shift' then array['auswahllisten']
    when 'settings' then array['verwaltung', 'auswahllisten']
    when 'product_group' then array['artikel'] when 'product' then array['artikel'] when 'variant' then array['artikel']
    when 'fehlerbild' then array['fehlerbilder', 'pareto'] when 'arbeitsplatz' then array['dokumente', 'karten'] when 'pk_gauge' then array['dokumente', 'karten']
    when 'lieferant' then array['lieferanten']
    when 'kosten' then array['kosten']
    when 'uebergabe' then array['uebergabe']
    when 'checklist' then array['checklisten']
    when 'lpa' then array['lpa']
    when 'teampost' then array['team']
    when 'lehrling' then array['lehrlinge']
    when 'live' then array['live']
    else array['verwaltung']
  end
$$;

-- ---------- Tabellen ----------
create table if not exists public.live_sessions (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organizations (id) on delete restrict,
  nr               text not null,
  kind             text not null default 'warteraum' check (kind in ('warteraum')),
  title            text not null check (char_length(btrim(title)) between 3 and 120),
  status           text not null default 'offen' check (status in ('offen', 'beendet')),
  code_hash        text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  expires_at       timestamptz not null,
  max_participants integer not null default 50 check (max_participants between 1 and 200),
  created_at       timestamptz not null default now(),
  created_by       text not null,
  updated_at       timestamptz not null default now(),
  ended_at         timestamptz,
  ended_by         text not null default '',
  check ((status = 'beendet') = (ended_at is not null))
);
create index if not exists live_sessions_org_idx on public.live_sessions (org_id, created_at desc);
create unique index if not exists live_sessions_code_uq on public.live_sessions (code_hash) where status = 'offen';

create table if not exists public.live_participants (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete restrict,
  session_id  uuid not null references public.live_sessions (id) on delete restrict,
  no          integer not null,
  nickname    text not null default '' check (char_length(nickname) <= 30),
  token_hash  text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  joined_at   timestamptz not null default now(),
  left_at     timestamptz,
  removed_at  timestamptz,
  removed_by  text not null default '',
  unique (session_id, no)
);
create index if not exists live_participants_session_idx on public.live_participants (session_id, no);

-- Schreiben nur über die Funktionen dieser Migration (Schalter allican.live_op)
create or replace function public.live_rpc_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('allican.live_op', true), '') <> 'on' then
    raise exception 'Änderungen an Live-Sitzungen nur über die vorgesehenen Funktionen' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and tg_table_name = 'live_sessions' then
    if old.status = 'beendet' then raise exception 'Eine beendete Sitzung ist unveränderlich' using errcode = '42501'; end if;
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.live_sessions;
create trigger ab_guard before insert or update on public.live_sessions for each row execute function public.live_rpc_guard();
drop trigger if exists ab_guard on public.live_participants;
create trigger ab_guard before insert or update on public.live_participants for each row execute function public.live_rpc_guard();

-- ---------- Hilfen ----------
create or replace function public.live_can_moderate(p_org uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.can_edit(p_org) and public.area_allowed(p_org, 'live') and not public.is_device(p_org), false)
$$;

-- Sitzung für die Moderation holen (gesperrt); fremde oder fehlende: gleiche Meldung
create or replace function public.live_session_for_edit(p_session uuid) returns public.live_sessions
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.live_sessions;
begin
  select * into s from public.live_sessions where id = p_session for update;
  if s.id is null or not public.live_can_moderate(s.org_id) then raise exception 'Live-Sitzung nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if s.status <> 'offen' then raise exception 'Die Sitzung ist beendet' using errcode = '23514'; end if;
  return s;
end $$;

-- ---------- Moderation (angemeldet) ----------
create or replace function public.live_session_create(p_org uuid, p_title text, p_minutes integer default 120)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_title text := btrim(coalesce(p_title, '')); v_code text; v_year int; s public.live_sessions;
begin
  if not public.live_can_moderate(p_org) then raise exception 'Live-Sitzungen starten ab „Bearbeiten“, nicht am Tablet' using errcode = '42501'; end if;
  if char_length(v_title) not between 3 and 120 then raise exception 'Titel: 3 bis 120 Zeichen' using errcode = '23514'; end if;
  if p_minutes is null or p_minutes not between 15 and 480 then raise exception 'Dauer: 15 Minuten bis 8 Stunden' using errcode = '23514'; end if;
  v_year := extract(year from now() at time zone public.org_timezone(p_org))::int;
  v_code := public.device_code_new();
  perform set_config('allican.live_op', 'on', true);
  insert into public.live_sessions (org_id, nr, title, code_hash, expires_at, created_by)
  values (p_org, 'LIVE-' || v_year || '-' || lpad(public.next_number(p_org, 'live', v_year)::text, 3, '0'), v_title,
          public.device_code_hash(v_code), now() + make_interval(mins => p_minutes), public.actor_name(p_org))
  returning * into s;
  perform public.audit_append(p_org, null, 'live', s.id::text, s.nr, 'insert', jsonb_build_object('title', s.title, 'minutes', p_minutes),
    'Live-Sitzung gestartet: ' || s.title || ' (' || p_minutes || ' min)');
  return jsonb_build_object('id', s.id, 'nr', s.nr, 'code', v_code, 'expires_at', s.expires_at);
end $$;

create or replace function public.live_session_new_code(p_session uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.live_sessions := public.live_session_for_edit(p_session); v_code text := public.device_code_new();
begin
  perform set_config('allican.live_op', 'on', true);
  update public.live_sessions set code_hash = public.device_code_hash(v_code), updated_at = now() where id = s.id;
  perform public.audit_append(s.org_id, null, 'live', s.id::text, s.nr, 'update', '{}'::jsonb, 'Neuer Beitrittscode erzeugt (alter ungültig)');
  return jsonb_build_object('id', s.id, 'code', v_code);
end $$;

create or replace function public.live_session_extend(p_session uuid, p_minutes integer)
returns timestamptz language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.live_sessions := public.live_session_for_edit(p_session); v_until timestamptz;
begin
  if p_minutes is null or p_minutes not between 15 and 240 then raise exception 'Verlängern um 15 bis 240 Minuten' using errcode = '23514'; end if;
  v_until := least(greatest(s.expires_at, now()) + make_interval(mins => p_minutes), s.created_at + interval '12 hours');
  if v_until <= greatest(s.expires_at, now()) then raise exception 'Höchstdauer von 12 Stunden erreicht – bitte eine neue Sitzung starten' using errcode = '23514'; end if;
  perform set_config('allican.live_op', 'on', true);
  update public.live_sessions set expires_at = v_until, updated_at = now() where id = s.id;
  perform public.audit_append(s.org_id, null, 'live', s.id::text, s.nr, 'update', jsonb_build_object('expires_at', v_until), 'Live-Sitzung verlängert');
  return v_until;
end $$;

create or replace function public.live_session_end(p_session uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.live_sessions := public.live_session_for_edit(p_session); v_n int;
begin
  select count(*) into v_n from public.live_participants where session_id = s.id and removed_at is null;
  perform set_config('allican.live_op', 'on', true);
  update public.live_sessions set status = 'beendet', ended_at = now(), ended_by = public.actor_name(s.org_id), updated_at = now() where id = s.id;
  perform public.audit_append(s.org_id, null, 'live', s.id::text, s.nr, 'status', jsonb_build_object('participants', v_n),
    'Live-Sitzung beendet (' || v_n || ' Teilnehmende)');
end $$;

create or replace function public.live_participant_remove(p_participant uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.live_participants; s public.live_sessions;
begin
  select * into p from public.live_participants where id = p_participant;
  s := public.live_session_for_edit(p.session_id);
  if p.removed_at is not null then return; end if;
  perform set_config('allican.live_op', 'on', true);
  update public.live_participants set removed_at = now(), removed_by = public.actor_name(s.org_id) where id = p.id;
  perform public.audit_append(s.org_id, null, 'live', s.id::text, s.nr, 'update', jsonb_build_object('participant', p.no),
    'Teilnehmer ' || p.no || ' entfernt');   -- bewusst ohne Spitznamen
end $$;

-- ---------- Gäste: nur der eigene Server (service_role) ----------
create or replace function public.live_join(p_code text, p_token_hash text, p_nickname text default '')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.live_sessions; v_nick text := btrim(regexp_replace(coalesce(p_nickname, ''), '[[:cntrl:][:space:]]+', ' ', 'g')); v_active int; v_total int; v_no int;
begin
  if not public.is_operator() then raise exception 'Nur für den Server' using errcode = '42501'; end if;
  if char_length(regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g')) <> 8 then return jsonb_build_object('result', 'ungueltig'); end if;
  select ls.* into s from public.live_sessions ls join public.organizations o on o.id = ls.org_id and o.active
   where ls.code_hash = public.device_code_hash(p_code) and ls.status = 'offen' and ls.expires_at > now() for update of ls;
  if s.id is null then return jsonb_build_object('result', 'ungueltig'); end if;
  select count(*) filter (where removed_at is null and left_at is null), count(*), coalesce(max(no), 0) + 1
    into v_active, v_total, v_no from public.live_participants where session_id = s.id;
  if v_active >= s.max_participants or v_total >= s.max_participants * 4 then return jsonb_build_object('result', 'voll'); end if;
  perform set_config('allican.live_op', 'on', true);
  insert into public.live_participants (org_id, session_id, no, nickname, token_hash) values (s.org_id, s.id, v_no, left(v_nick, 30), p_token_hash);
  return jsonb_build_object('result', 'ok', 'title', s.title, 'kind', s.kind, 'no', v_no);
end $$;

create or replace function public.live_state(p_token_hash text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare p public.live_participants; s public.live_sessions;
begin
  if not public.is_operator() then raise exception 'Nur für den Server' using errcode = '42501'; end if;
  select * into p from public.live_participants where token_hash = p_token_hash;
  if p.id is null or p.left_at is not null then return jsonb_build_object('state', 'unbekannt'); end if;
  if p.removed_at is not null then return jsonb_build_object('state', 'entfernt'); end if;
  select ls.* into s from public.live_sessions ls join public.organizations o on o.id = ls.org_id and o.active where ls.id = p.session_id;
  if s.id is null or s.status = 'beendet' then return jsonb_build_object('state', 'beendet'); end if;
  if s.expires_at <= now() then return jsonb_build_object('state', 'abgelaufen'); end if;
  return jsonb_build_object('state', 'offen', 'title', s.title, 'kind', s.kind, 'no', p.no, 'nickname', p.nickname,
    'count', (select count(*) from public.live_participants x where x.session_id = s.id and x.removed_at is null and x.left_at is null));
end $$;

create or replace function public.live_leave(p_token_hash text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.is_operator() then raise exception 'Nur für den Server' using errcode = '42501'; end if;
  perform set_config('allican.live_op', 'on', true);
  update public.live_participants p set left_at = now()
   where p.token_hash = p_token_hash and p.left_at is null and p.removed_at is null
     and exists (select 1 from public.live_sessions s where s.id = p.session_id and s.status = 'offen');
end $$;

-- ---------- Row Level Security, Löschsperre, Rechte ----------
alter table public.live_sessions enable row level security;
alter table public.live_participants enable row level security;
drop policy if exists p_select on public.live_sessions;
create policy p_select on public.live_sessions for select to authenticated using (public.live_can_moderate(org_id));
drop policy if exists p_select on public.live_participants;
create policy p_select on public.live_participants for select to authenticated using (public.live_can_moderate(org_id));

do $$
declare f text; t text;
begin
  foreach t in array array['public.live_sessions', 'public.live_participants'] loop
    execute format('drop trigger if exists %I on %s', split_part(t, '.', 2) || '_no_delete', t);
    execute format('create trigger %I before delete on %s for each row execute function public.no_delete()', split_part(t, '.', 2) || '_no_delete', t);
    perform public.core_harden(t::regclass);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on %s from anon', t); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on %s from authenticated', t); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant select on %s to service_role', t); end if;
  end loop;
  -- Spaltenrechte: die Hashes liest niemand aus dem Browser
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select (id, org_id, nr, kind, title, status, expires_at, max_participants, created_at, created_by, updated_at, ended_at, ended_by) on public.live_sessions to authenticated;
    grant select (id, org_id, session_id, no, nickname, joined_at, left_at, removed_at, removed_by) on public.live_participants to authenticated;
  end if;
  -- Moderation: angemeldete Personen
  foreach f in array array['public.live_session_create(uuid, text, integer)', 'public.live_session_new_code(uuid)',
                           'public.live_session_extend(uuid, integer)', 'public.live_session_end(uuid)',
                           'public.live_participant_remove(uuid)', 'public.live_can_moderate(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- Gäste: nur service_role
  foreach f in array array['public.live_join(text, text, text)', 'public.live_state(text)', 'public.live_leave(text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- interne Bausteine
  foreach f in array array['public.live_rpc_guard()', 'public.live_session_for_edit(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;

-- ---------- Live für die Moderation (Kanal aus 4a) ----------
select public.live_watch('public.live_sessions', 'sitzungen');
select public.live_watch('public.live_participants', 'sitzungen');
