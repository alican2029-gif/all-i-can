-- =====================================================================================================
-- ALL I CAN · Anlagen-KI (Phase D, D8a) · Supabase / PostgreSQL 15+ · wiederholbar
--   · org_settings.ai_asset_chat: Firmenschalter „Anlagen-KI am Tablet“ (Standard aus). Ändern nur Host/Administrator
--     (Policy set_update), jedes Umschalten steht im Audit-Trail.
--   · asset_manual_excerpts: Handbuch-Auszug je Anlage in Revisionen (entwurf → gueltig → ersetzt, SHA-256, nie löschen).
--     Entwurf speichern ab „Bearbeiten“ (asset_excerpt_save), auf „gültig“ setzen erst ab „Freigeben“ (asset_excerpt_release,
--     mit Audit-Eintrag). Direkte Schreibzugriffe sind gesperrt. Das Tablet liest die Tabelle nie, nur die RPC unten.
--   · asset_ai_context(Firma, Anlage, mit_Text): einzige Quelle der Server-Routen /api/ai und /api/ollama. Prüft Mitgliedschaft,
--     „Melden“ (am Tablet nur mit angemeldetem Werker), Bereich „Anlagen“ und Firmenschalter; liefert Anlagen-Ampel, den
--     abstrakten Qualifikationsstatus (darf / bald_ablaufend / nicht_freigegeben / keine_vorgabe / unbekannt), den gültigen
--     Auszug und die gültigen Bildanleitungen des Arbeitsplatzes. Die Mitarbeiter-ID bleibt in der Datenbank.
--   · asset_ai_log: Chat-Protokoll rein anlagenbezogen. Bewusst OHNE Werker, Mitarbeiter, Benutzer, Tablet, Sitzung, IP; der
--     Zeitpunkt ist auf die volle Stunde gerundet. Schreiben nur service_role (asset_ai_log_write), Lesen ab „Freigeben“
--     ohne das Warn-Flag, Warn-Flag nur als Monatszähler ab 5 (asset_ai_gaps), Schwärzen ab Administrator bzw. nach Frist.
--   · Chatfragen und -antworten stehen NIE im Audit-Trail (unlöschbar); dort nur Freigaben, Schalter und Schwärzen ohne Text.
-- VORAUSSETZUNG: Migrationen bis ki_einstellung (D5b).
-- =====================================================================================================

-- ---------- 1. Firmenschalter ----------
alter table public.org_settings add column if not exists ai_asset_chat boolean not null default false;

create or replace function public.org_settings_ai_asset_audit() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_old boolean := false;
begin
  if tg_op = 'UPDATE' then v_old := old.ai_asset_chat; end if;
  if new.ai_asset_chat is distinct from v_old then
    perform public.audit_append(new.org_id, null, 'settings', new.org_id::text, '', 'update',
      jsonb_build_object('ai_asset_chat', jsonb_build_object('old', v_old, 'new', new.ai_asset_chat)),
      'Firmenschalter „Anlagen-KI am Tablet“ ' || case when new.ai_asset_chat then 'eingeschaltet' else 'ausgeschaltet' end);
  end if;
  return new;
end $$;
drop trigger if exists org_settings_ai_asset_audit on public.org_settings;
create trigger org_settings_ai_asset_audit after insert or update on public.org_settings for each row execute function public.org_settings_ai_asset_audit();

-- ---------- 2. Handbuch-Auszug ----------
create table if not exists public.asset_manual_excerpts (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations (id) on delete restrict,
  asset_id     uuid not null references public.assets (id) on delete restrict,
  rev          integer not null check (rev between 1 and 9999),
  status       text not null default 'entwurf' check (status in ('entwurf', 'gueltig', 'ersetzt')),
  body         text not null check (char_length(btrim(body)) between 20 and 30000),
  sha256       text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at   timestamptz not null default now(),
  created_by   text not null,
  updated_at   timestamptz not null default now(),
  released_at  timestamptz,
  released_by  text not null default '',
  constraint asset_excerpt_rev_uq unique (asset_id, rev),
  constraint asset_excerpt_release_ok check ((status = 'entwurf') = (released_at is null))
);
create unique index if not exists asset_excerpt_one_valid on public.asset_manual_excerpts (asset_id) where status = 'gueltig';
create unique index if not exists asset_excerpt_one_draft on public.asset_manual_excerpts (asset_id) where status = 'entwurf';
create index if not exists asset_excerpt_org_idx on public.asset_manual_excerpts (org_id, asset_id);

-- Schreiben nur über die RPCs dieser Migration; Freigegebenes ist unveränderlich, außer gültig → ersetzt
create or replace function public.asset_excerpt_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('allican.excerpt_op', true), '') <> 'on' then
    raise exception 'Handbuch-Auszüge nur über die vorgesehenen Funktionen ändern' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and old.status <> 'entwurf' then
    if not (old.status = 'gueltig' and new.status = 'ersetzt' and new.body = old.body and new.sha256 = old.sha256 and new.rev = old.rev) then
      raise exception 'Freigegebene Handbuch-Auszüge sind unveränderlich' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists asset_excerpt_guard on public.asset_manual_excerpts;
create trigger asset_excerpt_guard before insert or update on public.asset_manual_excerpts for each row execute function public.asset_excerpt_guard();
drop trigger if exists asset_excerpt_no_delete on public.asset_manual_excerpts;
create trigger asset_excerpt_no_delete before delete on public.asset_manual_excerpts for each row execute function public.no_delete();
drop trigger if exists asset_excerpt_no_truncate on public.asset_manual_excerpts;
create trigger asset_excerpt_no_truncate before truncate on public.asset_manual_excerpts for each statement execute function public.no_truncate();

alter table public.asset_manual_excerpts enable row level security;
drop policy if exists asset_excerpt_select on public.asset_manual_excerpts;
create policy asset_excerpt_select on public.asset_manual_excerpts for select
  using (public.can_edit(org_id) and public.area_allowed(org_id, 'anlagen') and not public.is_device(org_id));

-- Entwurf speichern (neue Revision oder bestehenden Entwurf überschreiben) – ab „Bearbeiten“
create or replace function public.asset_excerpt_save(p_org uuid, p_asset uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare a public.assets; v_body text; x public.asset_manual_excerpts; v_rev int;
begin
  if not (public.is_member(p_org) and public.can_edit(p_org) and public.area_allowed(p_org, 'anlagen') and not public.is_device(p_org)) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  select * into a from public.assets where id = p_asset and org_id = p_org and kind = 'maschine' and active;
  if a.id is null then raise exception 'Anlage nicht gefunden' using errcode = '23503'; end if;
  v_body := btrim(regexp_replace(replace(coalesce(p_body, ''), E'\r\n', E'\n'), '[\x00]', '', 'g'));
  if char_length(v_body) not between 20 and 30000 then raise exception 'Der Auszug muss 20 bis 30.000 Zeichen haben' using errcode = '23514'; end if;
  perform set_config('allican.excerpt_op', 'on', true);
  select * into x from public.asset_manual_excerpts where asset_id = a.id and status = 'entwurf' for update;
  if x.id is not null then
    update public.asset_manual_excerpts set body = v_body, sha256 = encode(digest(convert_to(v_body, 'UTF8'), 'sha256'), 'hex'),
           updated_at = now(), created_by = public.actor_name(p_org) where id = x.id;
    v_rev := x.rev;
  else
    select coalesce(max(rev), 0) + 1 into v_rev from public.asset_manual_excerpts where asset_id = a.id;
    insert into public.asset_manual_excerpts (org_id, asset_id, rev, body, sha256, created_by)
    values (p_org, a.id, v_rev, v_body, encode(digest(convert_to(v_body, 'UTF8'), 'sha256'), 'hex'), public.actor_name(p_org))
    returning id into x.id;
  end if;
  perform set_config('allican.excerpt_op', '', true);
  perform public.audit_append(p_org, null, 'asset', a.id::text, a.nr, 'update', null, 'Handbuch-Auszug als Entwurf gespeichert (Revision ' || v_rev || ')');
  return x.id;
end $$;

-- Freigeben: Entwurf → gültig, bisheriger gültiger Auszug → ersetzt – erst ab „Freigeben“
create or replace function public.asset_excerpt_release(p_org uuid, p_excerpt uuid) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare x public.asset_manual_excerpts; a public.assets;
begin
  if not (public.is_member(p_org) and public.can_approve(p_org) and public.area_allowed(p_org, 'anlagen') and not public.is_device(p_org)) then
    raise exception 'Das Freigeben braucht die Stufe „Freigeben“' using errcode = '42501';
  end if;
  select * into x from public.asset_manual_excerpts where id = p_excerpt and org_id = p_org for update;
  if x.id is null then raise exception 'Auszug nicht gefunden' using errcode = '23503'; end if;
  if x.status <> 'entwurf' then raise exception 'Nur ein Entwurf kann freigegeben werden' using errcode = '23514'; end if;
  if x.sha256 <> encode(digest(convert_to(x.body, 'UTF8'), 'sha256'), 'hex') then raise exception 'Prüfsumme stimmt nicht' using errcode = '23514'; end if;
  select * into a from public.assets where id = x.asset_id;
  perform set_config('allican.excerpt_op', 'on', true);
  update public.asset_manual_excerpts set status = 'ersetzt' where asset_id = x.asset_id and status = 'gueltig';
  update public.asset_manual_excerpts set status = 'gueltig', released_at = now(), released_by = public.actor_name(p_org) where id = x.id;
  perform set_config('allican.excerpt_op', '', true);
  perform public.audit_append(p_org, null, 'asset', a.id::text, a.nr, 'update', null,
    'Handbuch-Auszug freigegeben (Revision ' || x.rev || ', SHA-256 ' || left(x.sha256, 12) || ')');
end $$;

-- ---------- 3. Qualifikationsstatus (abstrakt) ----------
-- Gleiche Regeln wie skillLogic.cellOf/isRequired: Pflicht-Qualifikationen am Arbeitsplatz der Anlage, letzte Schulung zählt.
create or replace function public.asset_ai_qual(p_org uuid, p_asset uuid, p_emp uuid) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a public.assets; e public.employees; k record; v_last record; v_today date; v_req int := 0; v_warn boolean := false;
begin
  if p_emp is null then return 'unbekannt'; end if;
  select * into a from public.assets where id = p_asset and org_id = p_org;
  select * into e from public.employees where id = p_emp and org_id = p_org;
  if a.id is null or e.id is null then return 'unbekannt'; end if;
  if a.workplace_id is null then return 'keine_vorgabe'; end if;
  v_today := (now() at time zone public.org_timezone(p_org))::date;
  for k in select s.* from public.skills s
            where s.org_id = p_org and s.active and s.workplace_id = a.workplace_id
              and not (s.id = any (e.exempt_skills))
              and (s.id = any (e.extra_skills) or '*' = any (s.teams) or e.team = any (s.teams)) loop
    v_req := v_req + 1;
    select r.trained_at, r.valid_until into v_last from public.training_records r
     where r.employee_id = e.id and r.skill_id = k.id and r.status = 'geschult' and r.trained_at is not null
     order by r.trained_at desc, r.created_at desc limit 1;
    if v_last.trained_at is null then return 'nicht_freigegeben'; end if;
    if v_last.valid_until is not null and v_last.valid_until < v_today then return 'nicht_freigegeben'; end if;
    if v_last.valid_until is not null and v_last.valid_until - v_today <= 30 then v_warn := true; end if;
  end loop;
  if v_req = 0 then return 'keine_vorgabe'; end if;
  return case when v_warn then 'bald_ablaufend' else 'darf' end;
end $$;

-- ---------- 4. Kontext für die Server-Routen ----------
create or replace function public.asset_ai_context(p_org uuid, p_asset uuid, p_with_text boolean default true) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a public.assets; v_amp public.asset_ampel; v_qual text; v_block text; x public.asset_manual_excerpts; v_guides jsonb; v_has boolean;
begin
  if not (public.is_member(p_org) and public.can_report(p_org) and public.area_allowed(p_org, 'anlagen')) then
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

-- ---------- 5. Chat-Protokoll (anlagenbezogen, ohne Personenbezug) ----------
create table if not exists public.asset_ai_log (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations (id) on delete restrict,
  asset_id      uuid not null references public.assets (id) on delete restrict,
  asset_nr      text not null,
  asked_at      timestamptz not null,                                      -- auf die volle Stunde gerundet
  question      text not null check (char_length(question) <= 500),
  answer        text not null check (char_length(answer) <= 4000),
  lang          text not null check (lang ~ '^[a-z]{2}$'),
  outcome       text not null check (outcome in ('answered', 'not_in_manual', 'safety_unclear', 'rejected_by_check', 'unavailable', 'blocked', 'no_excerpt')),
  qual_warning  boolean not null default false,
  excerpt_rev   integer,
  excerpt_sha   text check (excerpt_sha is null or excerpt_sha ~ '^[0-9a-f]{64}$'),
  truncated     boolean not null default false,
  provider      text not null check (provider in ('n8n', 'ollama')),
  redacted_at   timestamptz
);
create index if not exists asset_ai_log_org_idx on public.asset_ai_log (org_id, asset_id, asked_at desc);

create or replace function public.asset_ai_log_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('allican.ailog_op', true), '') <> 'on' then
    raise exception 'Das KI-Protokoll wird nur vom Server geschrieben' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (new.id, new.org_id, new.asset_id, new.asked_at, new.lang, new.outcome, new.qual_warning, new.provider)
        is distinct from (old.id, old.org_id, old.asset_id, old.asked_at, old.lang, old.outcome, old.qual_warning, old.provider) then
    raise exception 'KI-Protokoll: nur Schwärzen ist erlaubt' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists asset_ai_log_guard on public.asset_ai_log;
create trigger asset_ai_log_guard before insert or update on public.asset_ai_log for each row execute function public.asset_ai_log_guard();
drop trigger if exists asset_ai_log_no_delete on public.asset_ai_log;
create trigger asset_ai_log_no_delete before delete on public.asset_ai_log for each row execute function public.no_delete();
drop trigger if exists asset_ai_log_no_truncate on public.asset_ai_log;
create trigger asset_ai_log_no_truncate before truncate on public.asset_ai_log for each statement execute function public.no_truncate();

-- Keine Policy: gelesen wird nur über asset_ai_log_list / asset_ai_gaps
alter table public.asset_ai_log enable row level security;

create or replace function public.asset_ai_log_write(p_org uuid, p_asset uuid, p_question text, p_answer text, p_lang text, p_outcome text,
  p_qual_warning boolean, p_excerpt_rev integer, p_excerpt_sha text, p_truncated boolean, p_provider text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.assets;
begin
  if not public.is_operator() then raise exception 'Nur der Server darf das KI-Protokoll schreiben' using errcode = '42501'; end if;
  select * into a from public.assets where id = p_asset and org_id = p_org;
  if a.id is null then raise exception 'Anlage nicht gefunden' using errcode = '23503'; end if;
  perform set_config('allican.ailog_op', 'on', true);
  insert into public.asset_ai_log (org_id, asset_id, asset_nr, asked_at, question, answer, lang, outcome, qual_warning, excerpt_rev, excerpt_sha, truncated, provider)
  values (p_org, a.id, a.nr, date_trunc('hour', now()), left(coalesce(p_question, ''), 500), left(coalesce(p_answer, ''), 4000), p_lang, p_outcome,
          coalesce(p_qual_warning, false), p_excerpt_rev, nullif(p_excerpt_sha, ''), coalesce(p_truncated, false), p_provider);
  perform set_config('allican.ailog_op', '', true);
end $$;

-- Protokoll lesen: ab „Freigeben“, nie am Tablet; ohne Warn-Flag; Reihenfolge innerhalb einer Stunde zufällig
create or replace function public.asset_ai_log_list(p_org uuid, p_asset uuid default null, p_limit integer default 200)
returns table (id uuid, asset_id uuid, asset_nr text, asked_at timestamptz, question text, answer text, lang text, outcome text,
               excerpt_rev integer, truncated boolean, provider text, redacted_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (public.is_member(p_org) and public.can_approve(p_org) and public.area_allowed(p_org, 'anlagen') and not public.is_device(p_org)) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  return query
    select l.id, l.asset_id, l.asset_nr, l.asked_at, l.question, l.answer, l.lang, l.outcome, l.excerpt_rev, l.truncated, l.provider, l.redacted_at
      from public.asset_ai_log l where l.org_id = p_org and (p_asset is null or l.asset_id = p_asset)
     order by l.asked_at desc, md5(l.id::text) limit greatest(1, least(coalesce(p_limit, 200), 500));
end $$;

-- Lückenbericht je Anlage und Monat: Zähler; Warn-Zähler nur ab 5, sonst null
create or replace function public.asset_ai_gaps(p_org uuid, p_since date default null)
returns table (asset_id uuid, asset_nr text, period date, total bigint, not_in_manual bigint, safety_unclear bigint, rejected bigint, unavailable bigint, blocked bigint, qual_warnings bigint)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (public.is_member(p_org) and public.can_approve(p_org) and public.area_allowed(p_org, 'anlagen') and not public.is_device(p_org)) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  return query
    select l.asset_id, l.asset_nr, date_trunc('month', l.asked_at at time zone public.org_timezone(p_org))::date as m, count(*),
           count(*) filter (where l.outcome = 'not_in_manual'), count(*) filter (where l.outcome = 'safety_unclear'),
           count(*) filter (where l.outcome = 'rejected_by_check'), count(*) filter (where l.outcome = 'unavailable'),
           count(*) filter (where l.outcome = 'blocked' or l.outcome = 'no_excerpt'),
           case when count(*) filter (where l.qual_warning) >= 5 then count(*) filter (where l.qual_warning) end
      from public.asset_ai_log l
     where l.org_id = p_org and (p_since is null or l.asked_at >= p_since)
     group by l.asset_id, l.asset_nr, m order by m desc, l.asset_nr;
end $$;

-- Schwärzen: einzelne Frage ab Administrator (Namen in Freitext), Fristlauf nur Server
create or replace function public.asset_ai_log_redact(p_org uuid, p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare l public.asset_ai_log;
begin
  if not (public.is_member(p_org) and public.can_admin(p_org) and not public.is_device(p_org)) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  select * into l from public.asset_ai_log where id = p_id and org_id = p_org for update;
  if l.id is null then raise exception 'Eintrag nicht gefunden' using errcode = '23503'; end if;
  if l.redacted_at is not null then return; end if;
  perform set_config('allican.ailog_op', 'on', true);
  update public.asset_ai_log set question = '[geschwärzt]', answer = '[geschwärzt]', redacted_at = now() where id = l.id;
  perform set_config('allican.ailog_op', '', true);
  perform public.audit_append(p_org, null, 'asset', l.asset_id::text, l.asset_nr, 'update', null, 'Eintrag im KI-Protokoll der Anlage geschwärzt');
end $$;

create or replace function public.asset_ai_log_expire(p_org uuid, p_before timestamptz) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer;
begin
  if not public.is_operator() then raise exception 'Nur der Server darf das KI-Protokoll aufräumen' using errcode = '42501'; end if;
  if p_before is null or p_before > now() - interval '30 days' then raise exception 'Frist mindestens 30 Tage' using errcode = '23514'; end if;
  perform set_config('allican.ailog_op', 'on', true);
  update public.asset_ai_log set question = '[geschwärzt]', answer = '[geschwärzt]', redacted_at = now()
   where org_id = p_org and asked_at < p_before and redacted_at is null;
  get diagnostics n = row_count;
  perform set_config('allican.ailog_op', '', true);
  if n > 0 then
    perform set_config('allican.actor', 'System (Aufbewahrungsfrist)', true);
    perform public.audit_append(p_org, null, 'settings', p_org::text, '', 'update', null, 'KI-Protokoll der Anlagen: ' || n || ' Einträge nach Ablauf der Frist geschwärzt');
  end if;
  return n;
end $$;

-- ---------- 6. Rechte ----------
do $$
declare f text;
begin
  foreach f in array array['public.org_settings_ai_asset_audit()', 'public.asset_excerpt_guard()', 'public.asset_ai_log_guard()',
    'public.asset_excerpt_save(uuid, uuid, text)', 'public.asset_excerpt_release(uuid, uuid)', 'public.asset_ai_qual(uuid, uuid, uuid)',
    'public.asset_ai_context(uuid, uuid, boolean)', 'public.asset_ai_log_write(uuid, uuid, text, text, text, text, boolean, integer, text, boolean, text)',
    'public.asset_ai_log_list(uuid, uuid, integer)', 'public.asset_ai_gaps(uuid, date)', 'public.asset_ai_log_redact(uuid, uuid)',
    'public.asset_ai_log_expire(uuid, timestamptz)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function public.asset_excerpt_save(uuid, uuid, text), public.asset_excerpt_release(uuid, uuid),
      public.asset_ai_context(uuid, uuid, boolean), public.asset_ai_log_list(uuid, uuid, integer), public.asset_ai_gaps(uuid, date),
      public.asset_ai_log_redact(uuid, uuid) to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.asset_ai_context(uuid, uuid, boolean),
      public.asset_ai_log_write(uuid, uuid, text, text, text, text, boolean, integer, text, boolean, text),
      public.asset_ai_log_expire(uuid, timestamptz) to service_role;
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.asset_manual_excerpts, public.asset_ai_log from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on public.asset_manual_excerpts, public.asset_ai_log from authenticated;
    grant select on public.asset_manual_excerpts to authenticated;
  end if;
end $$;
