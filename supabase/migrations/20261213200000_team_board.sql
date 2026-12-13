-- =====================================================================================================
-- ALL I CAN · Team-Board (AP B9) · Supabase / PostgreSQL 15+ · wiederholbar
--   · team_posts: Erfolg, umgesetzte KVP-Idee oder Dank an ein TEAM – bewusst nie an Einzelpersonen: das Team muss aus
--     Arbeitsplätzen oder Mitarbeiterstamm stammen, Titel und Text dürfen keinen vollständigen Personennamen enthalten.
--   · Veröffentlichen und Ausblenden ab „Bearbeiten & Freigeben“, nie vom Tablet. Inhalt unveränderlich, nichts löschen.
--   · Lesen: alle Mitglieder der Firma (auch Tablets); Ausgeblendetes sehen nur die Freigebenden.
--   · Audit-Trail je Beitrag (Typ 'teampost').
-- VORAUSSETZUNG: Migrationen schulungen (1d), pruefen (1f), werker_pin (5h), lpa (B2).
-- =====================================================================================================

insert into public.app_areas (key, label, levels, sort_order, ignores_restriction, implied_by) values
  ('team', 'Team-Board', array['host', 'admin', 'freigabe', 'bearbeiten', 'begrenzt', 'lesen'], 143, true, null)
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
    else array['verwaltung']
  end
$$;

create table if not exists public.team_posts (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  kind           text not null check (kind in ('erfolg', 'kvp', 'dank')),
  title          text not null check (char_length(btrim(title)) between 3 and 120),
  body           text not null default '' check (char_length(body) <= 2000),
  team           text not null check (char_length(btrim(team)) between 1 and 80),
  event_date     date not null,
  hidden         boolean not null default false,
  hidden_reason  text not null default '' check (char_length(hidden_reason) <= 300),
  created_at     timestamptz not null default now(),
  created_by     text not null,
  updated_at     timestamptz not null default now(),
  updated_by     text not null
);
create index if not exists team_posts_org_idx on public.team_posts (org_id, event_date desc);

create or replace function public.team_post_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if (to_jsonb(new) - array['hidden', 'hidden_reason', 'updated_at', 'updated_by']) is distinct from (to_jsonb(old) - array['hidden', 'hidden_reason', 'updated_at', 'updated_by']) then
    raise exception 'Ein veröffentlichter Beitrag ist unveränderlich – bitte ausblenden und neu veröffentlichen' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.team_posts;
create trigger ab_guard before update on public.team_posts for each row execute function public.team_post_guard();

-- Steht im Text der volle Name einer Person der Firma („Vorname Nachname“, „Nachname Vorname“, „V. Nachname“)?
create or replace function public.team_names_person(p_org uuid, p_text text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  with t as (select ' ' || regexp_replace(lower(coalesce(p_text, '')), '[[:space:],;:!?()"„“]+', ' ', 'g') || ' ' as x),
       n as (select lower(btrim(first_name)) as f, lower(btrim(last_name)) as l from public.employees where org_id = p_org
             union select lower(btrim(first_name)), lower(btrim(last_name)) from public.memberships where org_id = p_org and kind = 'person')
  select exists (select 1 from n, t where n.f <> '' and n.l <> ''
    and (position(n.f || ' ' || n.l in t.x) > 0 or position(n.l || ' ' || n.f in t.x) > 0 or position(' ' || left(n.f, 1) || '. ' || n.l in t.x) > 0))
$$;

create or replace function public.team_post_publish(p_org uuid, p_kind text, p_title text, p_body text, p_team text, p_date date default null)
returns public.team_posts language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.team_posts; v_title text := btrim(coalesce(p_title, '')); v_body text := btrim(coalesce(p_body, '')); v_team text; v_today date; v_date date; v_by text;
begin
  if p_org is null or not public.can_approve(p_org) or public.is_device(p_org) then raise exception 'Veröffentlichen ab „Bearbeiten & Freigeben“' using errcode = '42501'; end if;
  if p_kind is null or p_kind not in ('erfolg', 'kvp', 'dank') then raise exception 'Art: Erfolg, KVP-Idee oder Dank' using errcode = '22023'; end if;
  if char_length(v_title) not between 3 and 120 then raise exception 'Titel 3 bis 120 Zeichen' using errcode = '23514'; end if;
  if char_length(v_body) > 2000 then raise exception 'Text höchstens 2000 Zeichen' using errcode = '23514'; end if;
  select x.team into v_team from (select w.team from public.workplaces w where w.org_id = p_org and w.active
                                   union select e.team from public.employees e where e.org_id = p_org and e.active) x
   where lower(btrim(x.team)) = lower(btrim(coalesce(p_team, ''))) limit 1;
  if v_team is null then raise exception 'Nur Teams aus Arbeitsplätzen oder Mitarbeiterstamm – keine Einzelpersonen' using errcode = '23514'; end if;
  if public.team_names_person(p_org, v_title || ' ' || v_body) or public.team_names_person(p_org, v_team) then
    raise exception 'Bitte keine Personennamen – geehrt werden nur Teams' using errcode = '23514';
  end if;
  v_today := (now() at time zone public.org_timezone(p_org))::date;
  v_date := coalesce(p_date, v_today);
  if v_date not between v_today - 366 and v_today then raise exception 'Datum höchstens ein Jahr zurück, nicht in der Zukunft' using errcode = '22023'; end if;
  v_by := public.actor_name(p_org);
  insert into public.team_posts (org_id, kind, title, body, team, event_date, created_by, updated_by)
  values (p_org, p_kind, v_title, v_body, v_team, v_date, v_by, v_by) returning * into p;
  perform public.audit_append(p_org, null, 'teampost', p.id::text, 'Team-Board', 'insert', to_jsonb(p) - array['org_id', 'created_at', 'updated_at'],
    'Team-Board veröffentlicht (' || case p_kind when 'erfolg' then 'Erfolg' when 'kvp' then 'KVP-Idee' else 'Dank' end || ', Team ' || v_team || '): ' || v_title);
  return p;
end $$;

create or replace function public.team_post_set_hidden(p_post uuid, p_hidden boolean, p_reason text default '')
returns public.team_posts language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.team_posts; v_reason text := btrim(coalesce(p_reason, ''));
begin
  select * into p from public.team_posts where id = p_post for update;
  if p.id is null or not public.can_approve(p.org_id) or public.is_device(p.org_id) then raise exception 'Ausblenden ab „Bearbeiten & Freigeben“' using errcode = '42501'; end if;
  if p_hidden is null then raise exception 'ausgeblendet fehlt' using errcode = '22023'; end if;
  if p_hidden = p.hidden then return p; end if;
  if p_hidden and char_length(v_reason) not between 3 and 300 then raise exception 'Bitte einen Grund angeben (3 bis 300 Zeichen)' using errcode = '23514'; end if;
  update public.team_posts set hidden = p_hidden, hidden_reason = case when p_hidden then v_reason else '' end, updated_at = now(), updated_by = public.actor_name(p.org_id)
   where id = p.id returning * into p;
  perform public.audit_append(p.org_id, null, 'teampost', p.id::text, 'Team-Board', 'status', jsonb_build_object('hidden', p.hidden, 'reason', p.hidden_reason),
    'Team-Board ' || case when p.hidden then 'ausgeblendet: ' || p.title || ' – ' || v_reason else 'wieder eingeblendet: ' || p.title end);
  return p;
end $$;

-- ---------- Row Level Security, Löschsperre, Härtung, Rechte ----------
alter table public.team_posts enable row level security;
drop policy if exists p_select on public.team_posts;
create policy p_select on public.team_posts for select
  using (public.is_member(org_id) and (not hidden or (public.can_approve(org_id) and not public.is_device(org_id))));

do $$
declare f text;
begin
  drop trigger if exists team_posts_no_delete on public.team_posts;
  create trigger team_posts_no_delete before delete on public.team_posts for each row execute function public.no_delete();
  perform public.core_harden('public.team_posts'::regclass);
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.team_posts from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on public.team_posts from authenticated;
    grant select on public.team_posts to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant select on public.team_posts to service_role; end if;
  foreach f in array array['public.team_post_publish(uuid, text, text, text, text, date)', 'public.team_post_set_hidden(uuid, boolean, text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  foreach f in array array['public.team_post_guard()', 'public.team_names_person(uuid, text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;
