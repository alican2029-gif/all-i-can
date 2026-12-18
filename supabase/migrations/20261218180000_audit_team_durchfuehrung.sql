-- =====================================================================================================
-- ALL I CAN · QMS-Ausbau Paket 2.4a: Auditteam mit Rollen, Unabhängigkeitsprüfung, Durchführungsart
-- Wiederholbar. VORAUSSETZUNG: Migration 20261128120000_audits_projekte.sql (audits, audit_findings), Struktur (map_processes,
-- org_roles, org_units), Stammdaten (departments), Schulungen (employees).
--
--   · audit_team_members: Rolle je Person im Audit (co_auditor | fachexperte | beobachter | betreuer). Die Leitung bleibt audits.lead.
--       - org_id + RLS wie audits (lesen ab „Qualität sehen“, schreiben ab Bearbeiter), kein anon, kein DELETE.
--       - Entfernen = Soft-Unlink (removed, removed_at, removed_by); eine Person hat je Audit höchstens eine aktive Rolle
--         (partieller Unique-Index), nach dem Entfernen ist sie neu anlegbar.
--       - Gesperrt ab Status „bericht“ (Bericht erst zurückgeben) und nach der Freigabe.
--   · Unabhängigkeit: audit_conflicts(...) ist der wiederverwendbare Kern (Firma, Person, Prozess, Auditierte, optional Audit)
--     und liefert Konfliktquellen: abteilung | prozessverantwortung | auditiert | massnahme. Nicht aufrufbar für Mitglieder;
--     die Trigger prüfen serverseitig (audit_team_members, audits.lead, Feststellungs-Verantwortliche, Einreichen).
--       - Leitung, Co-Auditor, Fachexperte, Beobachter: harte Sperre; Ausnahme nur mit Begründung (mind. 15 Zeichen) und Freigabe-Recht.
--       - Betreuer (Person der auditierten Organisation): nur Hinweis, keine Sperre.
--       - Vier-Augen: Gibt es eine zweite aktive Person mit Freigabe-Recht, darf niemand die Ausnahme für sich selbst setzen.
--         Gibt es nur eine, bleibt die Selbst-Ausnahme möglich und ist als exception_self gekennzeichnet.
--   · audits: Durchführungsart (exec_mode vor_ort | remote | hybrid, exec_location, exec_link nur http/https-Text) mit Pflicht-Haken
--     bei remote/hybrid (exec_conf_*, Server stempelt Person/Zeit; Statuswechsel nach „Durchführung“/„Bericht“ nur mit Haken),
--     Ausnahme für die Leitung (lead_exception_*), team_rules (nur neue Audits: Altbestand bleibt voll kompatibel).
--   · Ab Status „bericht“ sind audits.team (Freitext), audits.lead, Ausnahme und Durchführungsart gesperrt (Rückweg: qaudit_set_status 'back').
-- =====================================================================================================

-- ---------- 1. Spalten in audits ----------
alter table public.audits add column if not exists exec_mode text;
alter table public.audits add column if not exists exec_location text not null default '';
alter table public.audits add column if not exists exec_link text not null default '';
alter table public.audits add column if not exists exec_conf_checked boolean not null default false;
alter table public.audits add column if not exists exec_conf_by text not null default '';
alter table public.audits add column if not exists exec_conf_at timestamptz;
alter table public.audits add column if not exists lead_exception_reason text not null default '';
alter table public.audits add column if not exists lead_exception_by text not null default '';
alter table public.audits add column if not exists lead_exception_at timestamptz;
alter table public.audits add column if not exists lead_exception_self boolean not null default false;
alter table public.audits add column if not exists lead_exception_conflicts text[] not null default '{}';
-- team_rules: bestehende Audits behalten false (Spaltenstandard beim Anlegen), neue Audits bekommen true
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'audits' and column_name = 'team_rules') then
    alter table public.audits add column team_rules boolean not null default false;
    alter table public.audits alter column team_rules set default true;
  end if;
end $$;

alter table public.audits drop constraint if exists audits_exec_mode_check;
alter table public.audits add constraint audits_exec_mode_check check (exec_mode is null or exec_mode in ('vor_ort', 'remote', 'hybrid'));
alter table public.audits drop constraint if exists audits_exec_text_check;
alter table public.audits add constraint audits_exec_text_check check (
  char_length(exec_location) <= 200 and char_length(exec_link) <= 300
  and (exec_link = '' or exec_link ~ '^https?://[^\s<>"]+$')
  and char_length(lead_exception_reason) <= 500);
alter table public.audits drop constraint if exists audits_exec_conf_check;
alter table public.audits add constraint audits_exec_conf_check check (not exec_conf_checked or exec_mode in ('remote', 'hybrid'));

-- ---------- 2. Tabelle Auditteam ----------
create table if not exists public.audit_team_members (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null,
  audit_id            uuid not null references public.audits (id) on delete restrict,
  person_name         text not null check (char_length(btrim(person_name)) between 1 and 200),
  person_key          text not null default '',
  role                text not null check (role in ('co_auditor', 'fachexperte', 'beobachter', 'betreuer')),
  exception_reason    text not null default '' check (char_length(exception_reason) <= 500),
  exception_by        text not null default '',
  exception_at        timestamptz,
  exception_self      boolean not null default false,
  exception_conflicts text[] not null default '{}',
  removed             boolean not null default false,
  removed_at          timestamptz,
  removed_by          text not null default '',
  created_at          timestamptz not null default now(),
  created_by          text not null default '',
  updated_at          timestamptz not null default now(),
  updated_by          text not null default '',
  constraint audit_team_members_removed_ck check (removed = (removed_at is not null))
);
create index if not exists audit_team_members_audit_idx on public.audit_team_members (org_id, audit_id);
create unique index if not exists audit_team_members_active_uq on public.audit_team_members (audit_id, person_key) where not removed;

-- ---------- 3. Kern der Unabhängigkeitsprüfung (ohne Audit-Bezug wiederverwendbar) ----------
create or replace function public.audit_norm(p text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select lower(btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g')))
$$;

-- Person ohne Klammerzusatz: „V. Nachname (Abteilung)“ → „v. nachname“
create or replace function public.audit_person_key(p text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select public.audit_norm(split_part(coalesce(p, ''), '(', 1))
$$;

-- Konfliktquellen einer Person für einen Auditumfang. p_audit nur für die Quelle „massnahme“ (Feststellungen dieses Audits).
--   abteilung            Abteilung/Team der Person (Konto: dept_code bzw. Abteilungsname, Mitarbeitende: Team, Klammerzusatz im Namen)
--                        stimmt mit dem Umfang überein (Teams des Prozesses, Prozessname, Einheit/Abteilung der Prozessverantwortung)
--   prozessverantwortung Person ist Inhaber oder Vertretung der Rolle, die den Prozess verantwortet (org_roles.holder / deputy)
--   auditiert            Person steht bei den Auditierten/Ansprechpartnern
--   massnahme            Person ist Verantwortliche/r der Behebung/Maßnahme einer Feststellung dieses Audits
create or replace function public.audit_conflicts(p_org uuid, p_person text, p_process_id uuid, p_auditee text, p_audit_id uuid default null)
returns text[] language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_key text := public.audit_person_key(p_person);
  v_res text[] := '{}';
  v_scope text[] := '{}';
  v_mine text[] := '{}';
  p public.map_processes;
  r public.org_roles;
  v_part text;
begin
  if v_key = '' or p_org is null then return v_res; end if;
  -- Umfang des Audits (Abteilungen/Teams)
  if p_process_id is not null then
    select * into p from public.map_processes where id = p_process_id and org_id = p_org;
    if p.id is not null then
      v_scope := v_scope || array(select public.audit_norm(t) from unnest(p.teams) t);
      v_scope := v_scope || array(select public.audit_norm(t) from unnest(string_to_array(p.name, '/')) t);
      if p.owner_role_id is not null then
        select * into r from public.org_roles where id = p.owner_role_id and org_id = p_org;
        if r.id is not null then
          if (r.holder <> '' and public.audit_person_key(r.holder) = v_key) or (r.deputy <> '' and public.audit_person_key(r.deputy) = v_key) then
            v_res := v_res || 'prozessverantwortung'::text;
          end if;
          v_scope := v_scope || array(
            select public.audit_norm(x) from public.org_units u
              left join public.departments d on d.org_id = u.org_id and d.code = u.dept_code,
              lateral unnest(array[u.name, u.short, u.dept_code, d.name]) x
             where u.id = r.unit_id and u.org_id = p_org);
        end if;
      end if;
    end if;
  end if;
  v_scope := array(select distinct s from unnest(v_scope) s where s <> '');
  -- Abteilung/Team der Person
  v_mine := v_mine || array(
    select public.audit_norm(x) from public.memberships m
      left join public.departments d on d.org_id = m.org_id and d.code = m.dept_code,
      lateral unnest(array[m.dept_code, d.name]) x
     where m.org_id = p_org and m.active
       and public.audit_person_key(upper(left(btrim(m.first_name), 1)) || '. ' || btrim(m.last_name)) = v_key);
  v_mine := v_mine || array(
    select public.audit_norm(e.team) from public.employees e
     where e.org_id = p_org and e.active
       and public.audit_person_key(upper(left(btrim(e.first_name), 1)) || '. ' || btrim(e.last_name)) = v_key);
  if position('(' in coalesce(p_person, '')) > 0 then
    v_mine := v_mine || public.audit_norm(substring(p_person from '\(([^)]*)\)'));
  end if;
  v_mine := array(select distinct s from unnest(v_mine) s where s <> '');
  if cardinality(v_scope) > 0 and v_mine && v_scope then v_res := v_res || 'abteilung'::text; end if;
  -- Auditierte / Ansprechpartner (Trennzeichen Komma, Semikolon, Schrägstrich, Zeilenumbruch, „und“)
  for v_part in select btrim(x) from unnest(regexp_split_to_array(coalesce(p_auditee, ''), '\s*([,;/\n]|\sund\s)\s*')) x loop
    if v_part <> '' and public.audit_person_key(v_part) = v_key then v_res := v_res || 'auditiert'::text; exit; end if;
  end loop;
  -- Verantwortung für Behebung/Maßnahme einer Feststellung im eigenen Audit
  if p_audit_id is not null and exists (
    select 1 from public.audit_findings f
     where f.audit_id = p_audit_id and f.org_id = p_org and not f.removed and f.kind in ('haupt', 'neben', 'vp')
       and f.owner <> '' and public.audit_person_key(f.owner) = v_key) then
    v_res := v_res || 'massnahme'::text;
  end if;
  return v_res;
end $$;

-- Vier-Augen-Prinzip für Ausnahmen: Freigabe-Recht nötig, Begründung ≥ 15 Zeichen. Gibt zurück, ob es eine Selbst-Ausnahme ist.
create or replace function public.audit_exception_gate(p_org uuid, p_person text, p_reason text) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_self boolean;
begin
  if char_length(btrim(coalesce(p_reason, ''))) < 15 then
    raise exception 'Ausnahme: Begründung mit mindestens 15 Zeichen nötig' using errcode = '23514';
  end if;
  if not public.can_approve(p_org) then
    raise exception 'Eine Ausnahme von der Unabhängigkeit setzt nur, wer das Freigabe-Recht hat' using errcode = '42501';
  end if;
  v_self := public.audit_person_key(p_person) <> '' and public.audit_person_key(p_person) = public.audit_person_key(public.actor_name(p_org));
  -- zweite Person: aktives Personen-Konto (kein Geräte-Konto) einer aktiven Firma, Freigabe-Recht und Zugriff auf den Bereich Audits
  if v_self and exists (
       select 1 from public.memberships m
       join public.organizations o on o.id = m.org_id and o.active
       join public.app_areas ar on ar.key = 'audit'
       where m.org_id = p_org and m.active and m.kind = 'person' and m.level in ('host', 'admin', 'freigabe')
         and m.level = any (ar.levels)
         and (m.areas is null or ar.ignores_restriction or ar.key = any (m.areas) or (ar.implied_by is not null and ar.implied_by = any (m.areas)))
         and m.user_id is distinct from auth.uid()) then
    raise exception 'Vier-Augen-Prinzip: Die Ausnahme für die eigene Person setzt eine zweite Person mit Freigabe-Recht' using errcode = '42501';
  end if;
  return v_self;
end $$;

-- Stimmt die Unabhängigkeit aller aktiven Mitglieder (außer Betreuer) für den (neuen) Umfang noch? Sonst Fehler mit Namen.
create or replace function public.audit_team_verify(p_audit uuid, p_process uuid, p_auditee text) returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a public.audits; m record; v_c text[];
begin
  select * into a from public.audits where id = p_audit;
  if a.id is null then return; end if;
  for m in select * from public.audit_team_members t where t.audit_id = a.id and not t.removed and t.role <> 'betreuer' loop
    v_c := public.audit_conflicts(a.org_id, m.person_name, p_process, p_auditee, a.id);
    if cardinality(v_c) > 0 and char_length(btrim(m.exception_reason)) < 15 then
      raise exception 'Interessenkonflikt im Auditteam: % (%) – Person entfernen oder Ausnahme mit Begründung eintragen', m.person_name, array_to_string(v_c, ', ') using errcode = '23514';
    end if;
  end loop;
end $$;

-- ---------- 4. audits_guard (erweitert) ----------
create or replace function public.audits_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_c text[]; v_reason text; v_self boolean;
  v_lead_changed boolean; v_scope_changed boolean; v_submit boolean; v_remote boolean;
begin
  new.title := btrim(new.title);
  new.lead := btrim(new.lead);
  if new.process_id is not null and (tg_op = 'INSERT' or new.process_id is distinct from old.process_id)
     and not exists (select 1 from public.map_processes p where p.id = new.process_id and p.org_id = new.org_id) then
    raise exception 'Prozess gibt es in der Landkarte nicht' using errcode = '23503';
  end if;
  new.exec_location := btrim(coalesce(new.exec_location, ''));
  new.exec_link := btrim(coalesce(new.exec_link, ''));
  new.lead_exception_reason := btrim(coalesce(new.lead_exception_reason, ''));
  if tg_op = 'INSERT' then
    if not public.qual_rpc() then
      new.status := 'geplant'; new.released_by := ''; new.released_at := ''; new.hash := ''; new.release_body := '';
    end if;
    new.team_rules := true;
  else
    if (new.org_id, new.nr, new.kind) is distinct from (old.org_id, old.nr, old.kind) then
      raise exception 'Firma, Nummer und Art eines Audits sind fest' using errcode = '42501';
    end if;
    if old.status = 'abgeschlossen' and (to_jsonb(new) - array['updated_at', 'updated_by', 'active']) is distinct from (to_jsonb(old) - array['updated_at', 'updated_by', 'active']) then
      raise exception 'Audit ist abgeschlossen und freigegeben – nicht mehr änderbar' using errcode = '42501';
    end if;
    if not public.qual_rpc() then
      new.status := old.status; new.released_by := old.released_by; new.released_at := old.released_at; new.hash := old.hash; new.release_body := old.release_body;
    end if;
    new.team_rules := old.team_rules;
    if old.status = 'abgeschlossen' then return new; end if;
    -- ab „Bericht“ sind Team (Freitext), Leitung, Ausnahme und Durchführungsart gesperrt (Rückweg: Bericht zurückgeben)
    if old.status = 'bericht' and new.status = 'bericht' and
       (new.team, new.lead, new.lead_exception_reason, new.exec_mode, new.exec_location, new.exec_link, new.exec_conf_checked)
       is distinct from (old.team, old.lead, old.lead_exception_reason, old.exec_mode, old.exec_location, old.exec_link, old.exec_conf_checked) then
      raise exception 'Der Bericht ist eingereicht – Auditteam, Leitung und Durchführungsart sind gesperrt (Bericht zuerst zurückgeben)' using errcode = '23514';
    end if;
  end if;

  -- ---- Durchführungsart und Vertraulichkeits-Haken ----
  if tg_op = 'INSERT' then
    if new.exec_conf_checked then new.exec_conf_by := public.actor_name(new.org_id); new.exec_conf_at := now();
    else new.exec_conf_by := ''; new.exec_conf_at := null; end if;
  else
    if new.exec_mode is distinct from old.exec_mode and new.exec_conf_checked = old.exec_conf_checked then
      new.exec_conf_checked := false;            -- Wechsel der Durchführungsart: Haken neu setzen
    end if;
    if new.exec_conf_checked and not (old.exec_conf_checked and new.exec_mode is not distinct from old.exec_mode) then
      new.exec_conf_by := public.actor_name(new.org_id); new.exec_conf_at := now();
    elsif new.exec_conf_checked then
      new.exec_conf_by := old.exec_conf_by; new.exec_conf_at := old.exec_conf_at;
    end if;
  end if;
  if not new.exec_conf_checked then new.exec_conf_by := ''; new.exec_conf_at := null; end if;
  v_remote := new.exec_mode in ('remote', 'hybrid');
  if v_remote is not true then new.exec_conf_checked := false; new.exec_conf_by := ''; new.exec_conf_at := null; end if;
  if tg_op = 'UPDATE' and new.status is distinct from old.status and new.status in ('durchfuehrung', 'bericht') and v_remote and not new.exec_conf_checked then
    raise exception 'Remote/Hybrid: erst den Vertraulichkeits-Hinweis bestätigen' using errcode = '23514';
  end if;

  -- ---- Unabhängigkeit der Leitung ----
  if tg_op = 'UPDATE' then
    new.lead_exception_by := old.lead_exception_by; new.lead_exception_at := old.lead_exception_at;
    new.lead_exception_self := old.lead_exception_self; new.lead_exception_conflicts := old.lead_exception_conflicts;
  else
    new.lead_exception_by := ''; new.lead_exception_at := null; new.lead_exception_self := false; new.lead_exception_conflicts := '{}';
  end if;
  v_lead_changed := tg_op = 'INSERT' or new.lead is distinct from old.lead;
  v_scope_changed := tg_op = 'INSERT' or new.process_id is distinct from old.process_id or new.auditee is distinct from old.auditee;
  v_submit := tg_op = 'UPDATE' and old.status is distinct from 'bericht' and new.status = 'bericht' and new.team_rules;
  if tg_op = 'UPDATE' and v_lead_changed and new.lead_exception_reason = old.lead_exception_reason then
    new.lead_exception_reason := '';             -- andere Person: alte Begründung gilt nicht
  end if;
  if new.lead_exception_reason <> '' and (tg_op = 'INSERT' or new.lead_exception_reason is distinct from old.lead_exception_reason or v_lead_changed) then
    v_self := public.audit_exception_gate(new.org_id, new.lead, new.lead_exception_reason);
    v_c := public.audit_conflicts(new.org_id, new.lead, new.process_id, new.auditee, case when tg_op = 'INSERT' then null else new.id end);
    new.lead_exception_by := public.actor_name(new.org_id); new.lead_exception_at := now();
    new.lead_exception_self := v_self; new.lead_exception_conflicts := v_c;
  elsif new.lead_exception_reason = '' and tg_op = 'UPDATE' and old.lead_exception_reason <> '' then
    if not v_lead_changed and not public.can_approve(new.org_id) then raise exception 'Eine Ausnahme von der Unabhängigkeit ändert nur, wer das Freigabe-Recht hat' using errcode = '42501'; end if;
    new.lead_exception_by := ''; new.lead_exception_at := null; new.lead_exception_self := false; new.lead_exception_conflicts := '{}';
  end if;
  if new.lead <> '' and (v_lead_changed or (v_scope_changed and new.team_rules) or v_submit) and char_length(new.lead_exception_reason) < 15 then
    v_c := public.audit_conflicts(new.org_id, new.lead, new.process_id, new.auditee, case when tg_op = 'INSERT' then null else new.id end);
    if cardinality(v_c) > 0 then
      raise exception 'Interessenkonflikt der Leitung (%) – andere Person wählen oder Ausnahme mit Begründung durch eine Person mit Freigabe-Recht', array_to_string(v_c, ', ') using errcode = '23514';
    end if;
  end if;
  -- Änderung von Prozess/Auditierten oder Einreichen: Team neu prüfen
  if tg_op = 'UPDATE' and ((v_scope_changed and new.team_rules) or v_submit) then
    perform public.audit_team_verify(new.id, new.process_id, new.auditee);
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.audits;
create trigger ab_guard before insert or update on public.audits for each row execute function public.audits_guard();

-- ---------- 4b. Freigabe: Unabhängigkeit und Haken serverseitig erneut prüfen ----------
create or replace function public.qaudit_release(p_audit uuid, p_body text, p_score text default '')
returns public.audits language plpgsql security definer set search_path = public as $$
declare a public.audits; v_at text := public.js_iso(now()); v_by text; v_full text; v_hash text; v_prev text; v_quiet text; j jsonb; v_c text[];
begin
  select * into a from public.audits where id = p_audit for update;
  if a.id is null or not public.can_approve(a.org_id) then raise exception 'Freigeben darf nur, wer das Freigabe-Recht hat' using errcode = '42501'; end if;
  if a.status <> 'bericht' then raise exception 'Nur ein eingereichter Bericht kann freigegeben werden' using errcode = '23514'; end if;
  -- 2.4a: Unabhängigkeit und Vertraulichkeits-Haken beim Freigeben noch einmal hart prüfen (auch wenn sich Stammdaten nach dem Einreichen geändert haben)
  if a.team_rules then
    if btrim(a.lead) <> '' and char_length(btrim(a.lead_exception_reason)) < 15 then
      v_c := public.audit_conflicts(a.org_id, a.lead, a.process_id, a.auditee, a.id);
      if cardinality(v_c) > 0 then
        raise exception 'Interessenkonflikt der Leitung (%) – Bericht zurückgeben und Leitung ändern oder Ausnahme begründen', array_to_string(v_c, ', ') using errcode = '23514';
      end if;
    end if;
    perform public.audit_team_verify(a.id, a.process_id, a.auditee);
  end if;
  if a.exec_mode in ('remote', 'hybrid') and not a.exec_conf_checked then
    raise exception 'Remote/Hybrid: Vertraulichkeits-Hinweis ist nicht bestätigt' using errcode = '23514';
  end if;
  begin
    j := p_body::jsonb;
    if jsonb_typeof(j) <> 'object' or j->>'nr' <> a.nr or not (j ? 'answers') or not (j ? 'findings') or (j ? 'releasedAt') or right(btrim(p_body), 1) <> '}' then raise exception 'x'; end if;
  exception when others then raise exception 'Ungültiger Freigabe-Stand' using errcode = '22023';
  end;
  v_by := public.actor_name(a.org_id);
  v_full := left(btrim(p_body), -1) || ',"releasedAt":' || to_json(v_at)::text || ',"releasedBy":' || to_json(v_by)::text || '}';
  v_hash := public.sha256_hex(v_full);
  v_prev := public.qual_begin();
  v_quiet := coalesce(current_setting('allican.audit_quiet', true), '');
  perform set_config('allican.audit_quiet', 'on', true);
  update public.audits set status = 'abgeschlossen', released_at = v_at, released_by = v_by, hash = v_hash, release_body = v_full where id = a.id returning * into a;
  perform set_config('allican.audit_quiet', v_quiet, true);
  perform public.qual_end(v_prev);
  perform public.audit_append(a.org_id, null, 'qaudit', a.id::text, a.nr, 'status',
    jsonb_build_object('status', jsonb_build_object('new', 'abgeschlossen'), 'hash', jsonb_build_object('new', v_hash)),
    'FREIGEGEBEN durch ' || v_by || case when btrim(coalesce(p_score, '')) <> '' then ' – ' || left(btrim(p_score), 300) else '' end || ' · SHA-256 ' || left(v_hash, 16) || '…');
  return a;
end $$;

-- ---------- 5. Regeln Auditteam ----------
create or replace function public.audit_team_members_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.audits; v_c text[]; v_self boolean;
begin
  select * into a from public.audits where id = new.audit_id;
  if a.id is null or a.org_id <> new.org_id then raise exception 'Audit gibt es nicht' using errcode = '23503'; end if;
  new.person_name := btrim(new.person_name);
  new.person_key := public.audit_person_key(new.person_name);
  new.exception_reason := btrim(coalesce(new.exception_reason, ''));
  if new.person_key = '' then raise exception 'Name der Person fehlt' using errcode = '23514'; end if;
  if tg_op = 'UPDATE' then
    if (new.org_id, new.audit_id, new.person_name, new.person_key) is distinct from (old.org_id, old.audit_id, old.person_name, old.person_key) then
      raise exception 'Audit und Person einer Rolle sind fest – entfernen und neu anlegen' using errcode = '42501';
    end if;
    if old.removed then
      if (to_jsonb(new) - array['updated_at', 'updated_by']) is distinct from (to_jsonb(old) - array['updated_at', 'updated_by']) then
        raise exception 'Entfernte Rollen sind gesperrt (Person neu anlegen)' using errcode = '42501';
      end if;
      return new;
    end if;
  end if;
  if a.status in ('bericht', 'abgeschlossen') then
    raise exception 'Das Auditteam ist ab dem eingereichten Bericht gesperrt (Bericht zuerst zurückgeben)' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' then
    new.removed := false; new.removed_at := null; new.removed_by := '';
    new.exception_by := ''; new.exception_at := null; new.exception_self := false; new.exception_conflicts := '{}';
  else
    new.exception_by := old.exception_by; new.exception_at := old.exception_at; new.exception_self := old.exception_self; new.exception_conflicts := old.exception_conflicts;
    if new.removed then
      new.removed_at := now(); new.removed_by := public.actor_name(new.org_id);
      new.role := old.role; new.exception_reason := old.exception_reason;
      return new;
    end if;
    new.removed_at := null; new.removed_by := '';
  end if;
  if new.person_key = public.audit_person_key(a.lead) then
    raise exception 'Diese Person ist schon Leitender Auditor' using errcode = '23514';
  end if;
  -- Ausnahme setzen/ändern/löschen: nur mit Freigabe-Recht, Vier-Augen
  if tg_op = 'INSERT' and new.exception_reason <> '' or tg_op = 'UPDATE' and new.exception_reason is distinct from old.exception_reason then
    if new.exception_reason = '' then
      if not public.can_approve(new.org_id) then raise exception 'Eine Ausnahme von der Unabhängigkeit ändert nur, wer das Freigabe-Recht hat' using errcode = '42501'; end if;
      new.exception_by := ''; new.exception_at := null; new.exception_self := false; new.exception_conflicts := '{}';
    else
      v_self := public.audit_exception_gate(new.org_id, new.person_name, new.exception_reason);
      new.exception_by := public.actor_name(new.org_id); new.exception_at := now(); new.exception_self := v_self;
      new.exception_conflicts := public.audit_conflicts(new.org_id, new.person_name, a.process_id, a.auditee, a.id);
    end if;
  end if;
  -- Prüfung bei jedem Speichern (auch bei Rollenwechsel, z. B. Betreuer → Co-Auditor)
  if new.role <> 'betreuer' then
    v_c := public.audit_conflicts(new.org_id, new.person_name, a.process_id, a.auditee, a.id);
    if cardinality(v_c) > 0 and char_length(new.exception_reason) < 15 then
      raise exception 'Interessenkonflikt (%): % darf in dieser Rolle nicht prüfen – andere Person wählen oder Ausnahme mit Begründung durch eine Person mit Freigabe-Recht', array_to_string(v_c, ', '), new.person_name using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.audit_team_members;
create trigger ab_guard before insert or update on public.audit_team_members for each row execute function public.audit_team_members_guard();
drop trigger if exists aa_actor on public.audit_team_members;
create trigger aa_actor before insert or update on public.audit_team_members for each row execute function public.fach_actor();
drop trigger if exists zz_audit on public.audit_team_members;
create trigger zz_audit after insert or update on public.audit_team_members for each row execute function public.audit_child_row('qaudit', 'audit_id', 'audits', 'person_name');

-- Verantwortliche/r einer Feststellung darf nicht zum Auditteam gehören (Leitung, Co-Auditor, Fachexperte, Beobachter) – außer mit Ausnahme
create or replace function public.audit_findings_owner_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.audits; v_key text;
begin
  if btrim(coalesce(new.owner, '')) = '' then return new; end if;
  if tg_op = 'UPDATE' and new.owner is not distinct from old.owner then return new; end if;
  select * into a from public.audits where id = new.audit_id;
  if a.id is null or not a.team_rules then return new; end if;
  v_key := public.audit_person_key(new.owner);
  if v_key = public.audit_person_key(a.lead) and char_length(a.lead_exception_reason) < 15 then
    raise exception 'Der leitende Auditor kann nicht selbst für die Behebung seiner Feststellung verantwortlich sein – Ausnahme mit Begründung durch eine Person mit Freigabe-Recht nötig' using errcode = '23514';
  end if;
  if exists (select 1 from public.audit_team_members t where t.audit_id = a.id and not t.removed and t.role <> 'betreuer' and t.person_key = v_key and char_length(t.exception_reason) < 15) then
    raise exception 'Verantwortliche/r gehört zum Auditteam – andere Person wählen oder Ausnahme mit Begründung durch eine Person mit Freigabe-Recht' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists ac_owner_guard on public.audit_findings;
create trigger ac_owner_guard before insert or update of owner on public.audit_findings for each row execute function public.audit_findings_owner_guard();

-- ---------- 6. Row Level Security, Löschsperre, Rechte ----------
alter table public.audit_team_members enable row level security;
drop policy if exists p_select on public.audit_team_members;
create policy p_select on public.audit_team_members for select using (public.can_view_quality(org_id));
drop policy if exists p_insert on public.audit_team_members;
create policy p_insert on public.audit_team_members for insert with check (public.can_edit(org_id));
drop policy if exists p_update on public.audit_team_members;
create policy p_update on public.audit_team_members for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));

drop trigger if exists audit_team_members_no_delete on public.audit_team_members;
create trigger audit_team_members_no_delete before delete on public.audit_team_members for each row execute function public.no_delete();
select public.core_harden('public.audit_team_members'::regclass);

do $$
declare f text;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.audit_team_members from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant select, insert, update on public.audit_team_members to authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant select on public.audit_team_members to service_role; end if;
  foreach f in array array['public.audit_norm(text)', 'public.audit_person_key(text)', 'public.audit_conflicts(uuid, text, uuid, text, uuid)',
                           'public.audit_exception_gate(uuid, text, text)', 'public.audit_team_verify(uuid, uuid, text)', 'public.audits_guard()',
                           'public.audit_team_members_guard()', 'public.audit_findings_owner_guard()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('revoke all on function %s from service_role', f); end if;
  end loop;
end $$;
