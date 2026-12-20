-- Paket 5.3a: Abteilungs-Erstprüfung für interne Fehlermeldungen (echte RLS, keine Parallelwelt).
--   Firmenschalter `erstpruefung` (Standard AUS) plus je Abteilung `departments.first_review` (+ Frist 10–14 Tage, Standard 14).
--   Greift nur bei direkter Neuanlage durch eine angemeldete Person (nicht bei Server-Funktionen wie order_advance/cert_checks/Demo-Daten) für
--   Meldungen mit Richtung „intern“ und ohne Sofort-Sperre. Kunde/Lieferant gehen nie in die Erstprüfung; eine Umstellung auf Kunde/Lieferant
--   (oder eine neu gesetzte Sofort-Sperre) beendet die Erstprüfung sofort.
--   Sichtbarkeit UND Schreibschutz über eine zentrale Funktion `first_review_access`: Melder (own_report/Tablet), zugewiesene Abteilung
--   (Hauptabteilung `memberships.dept_code` + Mehrfachzuordnung `person_departments`), E3-Vertretung, QM/Admin (host/admin/freigabe).
--   Erzwingung: restriktive Policies (SELECT/INSERT/UPDATE) auf defects und allen abhängigen Tabellen + BEFORE-Trigger gegen Schreibzugriffe
--   über definer-Funktionen (analysis_start, s8d_request_create, …). Nie löschen; Entziehen einer Abteilung über active/valid_to.
-- Bereits eingespielte Migrationen bleiben unangetastet (nur feature_catalog, audit_entry_visible und notify_run werden vollständig neu gesetzt).

-- ---------- 1. Feature-Schalter (Standard aus) ----------
create or replace function public.feature_catalog() returns table (key text, def boolean, never_off boolean, requires text[])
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
    ('pruef_lager', true, false, '{pruef}'::text[]),
    ('zeugnis', true, false, '{pruef,lieferanten}'::text[]),
    ('erstpruefung', false, false, '{fehler}'::text[])
  ) v (key, def, never_off, requires)
$$;

-- ---------- 2. Abteilungen: Erstprüfung je Abteilung ----------
alter table public.departments add column if not exists first_review boolean not null default false;
alter table public.departments add column if not exists first_review_days smallint not null default 14;
alter table public.departments drop constraint if exists departments_first_review_days_check;
alter table public.departments add constraint departments_first_review_days_check check (first_review_days between 10 and 14);

create or replace function public.departments_first_review_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if not public.qual_rpc() and not public.is_operator() then new.first_review := false; new.first_review_days := 14; end if;
    return new;
  end if;
  if not public.qual_rpc() and not public.is_operator()
     and (new.first_review, new.first_review_days) is distinct from (old.first_review, old.first_review_days) then
    raise exception 'Die Erstprüfung einer Abteilung ändert sich nur über „Erstprüfung einstellen“' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists ab_first_review on public.departments;
create trigger ab_first_review before insert or update on public.departments for each row execute function public.departments_first_review_guard();

create or replace function public.dept_first_review_set(p_org uuid, p_dept text, p_on boolean, p_days integer default 14) returns public.departments
language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.departments; v_prev text;
begin
  if not (public.can_admin(p_org) or public.is_operator()) then raise exception 'Nur Host und Administratoren stellen die Erstprüfung ein' using errcode = '42501'; end if;
  if p_days is null or p_days < 10 or p_days > 14 then raise exception 'Die Frist liegt zwischen 10 und 14 Tagen' using errcode = '23514'; end if;
  select * into d from public.departments where org_id = p_org and code = p_dept for update;
  if d.id is null then raise exception 'Abteilung nicht gefunden' using errcode = '42501'; end if;
  if coalesce(p_on, false) and not d.active then raise exception 'Eine deaktivierte Abteilung hat keine Erstprüfung' using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  update public.departments set first_review = coalesce(p_on, false), first_review_days = p_days where id = d.id returning * into d;
  perform public.qual_end(v_prev);
  perform public.audit_append(p_org, null, 'department', d.id::text, d.code, 'update',
    jsonb_build_object('first_review', d.first_review, 'first_review_days', d.first_review_days),
    'Erstprüfung Abteilung ' || d.code || ': ' || case when d.first_review then 'an (Frist ' || d.first_review_days || ' Tage)' else 'aus' end);
  return d;
end $$;

-- ---------- 3. Mehrfach-Abteilungszuordnung (Person <-> Abteilung) ----------
create table if not exists public.person_departments (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  user_id     uuid not null,
  dept_code   text not null,
  active      boolean not null default true,
  valid_from  date not null default current_date,
  valid_to    date,
  created_at  timestamptz not null default now(),
  created_by  text not null default '',
  updated_at  timestamptz not null default now(),
  updated_by  text not null default '',
  unique (org_id, user_id, dept_code),
  foreign key (org_id, user_id) references public.memberships (org_id, user_id) on delete restrict,
  foreign key (org_id, dept_code) references public.departments (org_id, code) on update restrict on delete restrict,
  check (valid_to is null or valid_to >= valid_from)
);
create index if not exists person_departments_dept_idx on public.person_departments (org_id, dept_code) where active;
create index if not exists person_departments_user_idx on public.person_departments (org_id, user_id) where active;
alter table public.person_departments enable row level security;
drop policy if exists pd_select on public.person_departments;
create policy pd_select on public.person_departments for select using (public.is_member(org_id));
drop trigger if exists person_departments_no_delete on public.person_departments;
create trigger person_departments_no_delete before delete on public.person_departments for each row execute function public.no_delete();
select public.core_harden('public.person_departments'::regclass);

create or replace function public.person_dept_set(p_org uuid, p_user uuid, p_dept text, p_active boolean) returns public.person_departments
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.person_departments; v_prev text; v_today date; v_name text := public.actor_name(p_org); v_exists boolean;
begin
  if not (public.can_admin(p_org) or public.is_operator()) then raise exception 'Nur Host und Administratoren ordnen Abteilungen zu' using errcode = '42501'; end if;
  if not exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = p_user and m.active) then raise exception 'Person nicht gefunden oder deaktiviert' using errcode = '23514'; end if;
  if not exists (select 1 from public.departments d where d.org_id = p_org and d.code = p_dept and d.active) then raise exception 'Abteilung nicht gefunden oder deaktiviert' using errcode = '23514'; end if;
  v_today := public.org_today(p_org);
  v_prev := public.qual_begin();
  select * into r from public.person_departments where org_id = p_org and user_id = p_user and dept_code = p_dept for update;
  v_exists := r.id is not null;
  if not v_exists then
    if not coalesce(p_active, true) then perform public.qual_end(v_prev); return null; end if;
    insert into public.person_departments (org_id, user_id, dept_code, active, valid_from, created_by, updated_by) values (p_org, p_user, p_dept, true, v_today, v_name, v_name) returning * into r;
  elsif coalesce(p_active, true) then
    update public.person_departments set active = true, valid_from = v_today, valid_to = null, updated_at = now(), updated_by = v_name where id = r.id returning * into r;
  else
    update public.person_departments set active = false, valid_to = greatest(valid_from, v_today), updated_at = now(), updated_by = v_name where id = r.id returning * into r;
  end if;
  perform public.qual_end(v_prev);
  perform public.audit_append(p_org, null, 'person_dept', r.id::text, public.member_label(p_org, p_user), case when v_exists then 'status' else 'insert' end,
    jsonb_build_object('abteilung', p_dept, 'aktiv', r.active),
    'Abteilung ' || p_dept || case when r.active then ' zugeordnet: ' else ' entzogen: ' end || public.member_label(p_org, p_user));
  return r;
end $$;

-- ---------- 4. Spalten an defects ----------
alter table public.defects add column if not exists review_state text;
alter table public.defects add column if not exists review_dept text;
alter table public.defects add column if not exists review_due date;
alter table public.defects add column if not exists review_by text not null default '';
alter table public.defects add column if not exists review_at timestamptz;
alter table public.defects add column if not exists review_reason text not null default '';
alter table public.defects drop constraint if exists defects_review_state_check;
alter table public.defects add constraint defects_review_state_check check (review_state is null or review_state in ('erstpruefung', 'freigegeben', 'geschlossen'));
alter table public.defects drop constraint if exists defects_review_reason_check;
alter table public.defects add constraint defects_review_reason_check check (char_length(review_reason) <= 500);
alter table public.defects drop constraint if exists defects_review_dept_fk;
alter table public.defects add constraint defects_review_dept_fk foreign key (org_id, review_dept) references public.departments (org_id, code) on update restrict on delete restrict;
create index if not exists defects_review_open_idx on public.defects (org_id, review_dept, review_due) where review_state = 'erstpruefung';

-- ---------- 5. Zentrale Hilfsfunktionen (security definer, fester search_path, kein anon) ----------
-- Gehört die Person (jetzt) zur Abteilung? Hauptabteilung (dept_code) oder gültige Zuordnung.
create or replace function public.first_review_user_dept(p_org uuid, p_user uuid, p_dept text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select p_dept is not null and (
    exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = p_user and m.active and m.dept_code = p_dept)
    or exists (select 1 from public.person_departments pd join public.memberships m on m.org_id = pd.org_id and m.user_id = pd.user_id and m.active
                where pd.org_id = p_org and pd.user_id = p_user and pd.dept_code = p_dept and pd.active
                  and pd.valid_from <= public.org_today(p_org) and (pd.valid_to is null or pd.valid_to >= public.org_today(p_org))))
$$;

-- Prüfer: QM/Admin, Abteilungsmitglied oder E3-Vertretung eines Abteilungsmitglieds (ohne Melder-Sicht)
create or replace function public.first_review_reviewer(p_org uuid, p_dept text) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null or public.is_operator() then return true; end if;
  if coalesce(public.org_level(p_org) in ('host', 'admin', 'freigabe'), false) then return true; end if;
  if public.first_review_user_dept(p_org, v_me, p_dept) then return true; end if;
  return exists (select 1 from public.memberships m
                  where m.org_id = p_org and m.active and m.user_id <> v_me and public.first_review_user_dept(p_org, m.user_id, p_dept)
                    and public.deputy_of(p_org, m.user_id) = v_me);
end $$;

create or replace function public.first_review_access(p_org uuid, p_dept text, p_by uuid, p_emp uuid) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or public.is_operator() then return true; end if;
  -- Schalter AUS = wie vorher: laufende Erstprüfungen sind dann für alle wieder sichtbar und bearbeitbar
  if not public.feature_value(p_org, 'erstpruefung') then return true; end if;
  if public.own_report(p_org, p_by, p_emp) then return true; end if;
  return public.first_review_reviewer(p_org, p_dept);
end $$;

create or replace function public.first_review_row_ok(p_org uuid, p_state text, p_dept text, p_by uuid, p_emp uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select p_state is distinct from 'erstpruefung' or public.first_review_access(p_org, p_dept, p_by, p_emp)
$$;

create or replace function public.first_review_defect_ok(p_defect text) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare d record;
begin
  if p_defect is null or p_defect !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return true; end if;
  select org_id, review_state, review_dept, reported_by, reported_by_employee_id into d from public.defects where id = p_defect::uuid;
  if not found then return true; end if;
  return public.first_review_row_ok(d.org_id, d.review_state, d.review_dept, d.reported_by, d.reported_by_employee_id);
end $$;

-- Bezug (Maßnahme/Kosten/Rückmeldung) → Fehlermeldung auflösen (defect direkt, analysis und 8d über ihren Fall)
create or replace function public.first_review_ref_ok(p_type text, p_id text) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v text;
begin
  if p_type = 'defect' then return public.first_review_defect_ok(p_id); end if;
  if p_id is null or p_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return true; end if;
  if p_type = 'analysis' then select a.defect_id::text into v from public.analyses a where a.id = p_id::uuid;
  elsif p_type = '8d' then select r.defect_id::text into v from public.reports_8d r where r.id = p_id::uuid;
  else return true; end if;
  return public.first_review_defect_ok(v);
end $$;

-- Eintritt: Abteilung und Frist für eine neue Meldung (null = keine Erstprüfung)
create or replace function public.first_review_entry(p_org uuid, p_user uuid, p_direction text, p_blocked boolean) returns table (dept text, days integer)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_direction is distinct from 'intern' or coalesce(p_blocked, false) then return; end if;
  if p_user is distinct from auth.uid() and not public.is_operator() then return; end if;   -- keine Abfrage fremder Zuordnungen
  if p_user is null or not public.feature_value(p_org, 'erstpruefung') then return; end if;
  return query
    select d.code, d.first_review_days::integer
      from public.departments d
     where d.org_id = p_org and d.active and d.first_review and public.first_review_user_dept(p_org, p_user, d.code)
     order by (d.code = (select m.dept_code from public.memberships m where m.org_id = p_org and m.user_id = p_user limit 1)) desc, d.code
     limit 1;
  if found then return; end if;
  -- Klärfall (kein stilles Durchrutschen): Melder ohne jede Abteilung (weder Hauptabteilung noch gültige Zuordnung), obwohl mindestens eine Abteilung die
  -- Erstprüfung hat. Die Meldung geht ohne Abteilung in die Erstprüfung; sehen und entscheiden darf nur das QM (plus Melder selbst).
  if not exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = p_user and m.active and nullif(btrim(m.dept_code), '') is not null)
     and not exists (select 1 from public.person_departments pd where pd.org_id = p_org and pd.user_id = p_user and pd.active
                        and pd.valid_from <= public.org_today(p_org) and (pd.valid_to is null or pd.valid_to >= public.org_today(p_org)))
     and exists (select 1 from public.departments d where d.org_id = p_org and d.active and d.first_review) then
    return query select null::text, 14;
  end if;
end $$;

-- ---------- 6. Trigger auf defects: Eintritt, Schutz der Spalten, automatischer Austritt ----------
-- SECURITY INVOKER absichtlich: current_user = 'authenticated' nur bei direkter Anlage durch eine angemeldete Person;
-- Server-Funktionen (definer: order_advance, cert_checks, Demo-Daten) und Betreiber laufen ohne Erstprüfung.
create or replace function public.defects_first_review() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare e record;
begin
  if tg_op = 'INSERT' then
    new.review_state := null; new.review_dept := null; new.review_due := null; new.review_by := ''; new.review_at := null; new.review_reason := '';
    if current_user = 'authenticated' then
      select * into e from public.first_review_entry(new.org_id, new.reported_by, new.direction, new.blocked);
      if found then
        new.review_state := 'erstpruefung'; new.review_dept := e.dept; new.review_due := public.org_today(new.org_id) + e.days;
      end if;
    end if;
    return new;
  end if;
  if not public.qual_rpc() then
    new.review_state := old.review_state; new.review_dept := old.review_dept; new.review_due := old.review_due;
    new.review_by := old.review_by; new.review_at := old.review_at; new.review_reason := old.review_reason;
  end if;
  if old.review_state = 'erstpruefung' then
    if not public.first_review_access(old.org_id, old.review_dept, old.reported_by, old.reported_by_employee_id) then
      raise exception 'Fehlermeldung nicht gefunden oder keine Berechtigung' using errcode = '42501';
    end if;
    -- der Melder selbst (ohne Abteilung/QM) kann die Erstprüfung nicht durch einen Richtungswechsel verlassen; eine Sofort-Sperre bleibt ihm aus Sicherheitsgründen erlaubt
    if public.feature_on(old.org_id, 'erstpruefung') and not public.first_review_reviewer(old.org_id, old.review_dept) then
      if new.direction is distinct from old.direction then
        raise exception 'Die Richtung ändert während der Erstprüfung nur die Abteilung oder das QM' using errcode = '42501';
      end if;
      -- Abschluss nur über die Entscheidung der Abteilung/des QM (sonst umgeht der Melder per defect_close_direct, analysis_close_short usw. die Erstprüfung)
      if new.status is distinct from old.status or new.closure is distinct from old.closure then
        raise exception 'Die Meldung ist in der Erstprüfung: Abschluss nur durch die Abteilung oder das QM' using errcode = '42501';
      end if;
    end if;
    if new.review_state = 'erstpruefung' and new.direction is distinct from old.direction and new.direction in ('kunde', 'lieferant') then
      new.review_state := 'freigegeben'; new.review_by := 'System'; new.review_at := now();
      new.review_reason := 'Richtung auf ' || case new.direction when 'kunde' then 'Kunde' else 'Lieferant' end || ' umgestellt – verlässt die Erstprüfung';
    elsif new.review_state = 'erstpruefung' and coalesce(new.blocked, false) and not coalesce(old.blocked, false) then
      new.review_state := 'freigegeben'; new.review_by := 'System'; new.review_at := now(); new.review_reason := 'Sofort-Sperre gesetzt – verlässt die Erstprüfung';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ae_review on public.defects;
create trigger ae_review before insert or update on public.defects for each row execute function public.defects_first_review();

-- Schreibschutz für abhängige Tabellen (auch gegen definer-Funktionen): argv = Spalte der Fehlermeldung [, Typ-Spalte, Typ]
create or replace function public.first_review_child_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare j jsonb := to_jsonb(new);
begin
  if tg_nargs = 1 then
    if not public.first_review_defect_ok(j ->> tg_argv[0]) then raise exception 'Fehlermeldung nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  else
    if not public.first_review_ref_ok(j ->> tg_argv[1], j ->> tg_argv[0]) then raise exception 'Fehlermeldung nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  end if;
  return new;
end $$;

do $$
declare t record;
begin
  -- direkte Spalte defect_id (uuid)
  for t in select unnest(array['defect_photos', 'analyses', 'reports_8d', 'supplier_8d_requests', 'supplier_8d_events']) as tbl loop
    execute format('drop trigger if exists a0_first_review on public.%I', t.tbl);
    execute format('create trigger a0_first_review before insert or update on public.%I for each row execute function public.first_review_child_guard(%L)', t.tbl, 'defect_id');
    execute format('drop policy if exists first_review_sel on public.%I', t.tbl);
    execute format('create policy first_review_sel on public.%I as restrictive for select using (public.first_review_defect_ok(defect_id::text))', t.tbl);
    execute format('drop policy if exists first_review_ins on public.%I', t.tbl);
    execute format('create policy first_review_ins on public.%I as restrictive for insert with check (public.first_review_defect_ok(defect_id::text))', t.tbl);
    execute format('drop policy if exists first_review_upd on public.%I', t.tbl);
    execute format('create policy first_review_upd on public.%I as restrictive for update using (public.first_review_defect_ok(defect_id::text)) with check (public.first_review_defect_ok(defect_id::text))', t.tbl);
  end loop;
  -- Bezug über ref_type/ref_id (Maßnahmen, Kosten, Rückmeldung zum Abschluss)
  for t in select unnest(array['measures', 'quality_costs', 'closure_feedback']) as tbl loop
    execute format('drop trigger if exists a0_first_review on public.%I', t.tbl);
    execute format('create trigger a0_first_review before insert or update on public.%I for each row execute function public.first_review_child_guard(%L, %L)', t.tbl, 'ref_id', 'ref_type');
    execute format('drop policy if exists first_review_sel on public.%I', t.tbl);
    execute format('create policy first_review_sel on public.%I as restrictive for select using (public.first_review_ref_ok(ref_type, ref_id::text))', t.tbl);
    execute format('drop policy if exists first_review_ins on public.%I', t.tbl);
    execute format('create policy first_review_ins on public.%I as restrictive for insert with check (public.first_review_ref_ok(ref_type, ref_id::text))', t.tbl);
    execute format('drop policy if exists first_review_upd on public.%I', t.tbl);
    execute format('create policy first_review_upd on public.%I as restrictive for update using (public.first_review_ref_ok(ref_type, ref_id::text)) with check (public.first_review_ref_ok(ref_type, ref_id::text))', t.tbl);
  end loop;
end $$;

drop policy if exists first_review_sel on public.defects;
create policy first_review_sel on public.defects as restrictive for select using (public.first_review_row_ok(org_id, review_state, review_dept, reported_by, reported_by_employee_id));
drop policy if exists first_review_upd on public.defects;
create policy first_review_upd on public.defects as restrictive for update using (public.first_review_row_ok(org_id, review_state, review_dept, reported_by, reported_by_employee_id));

-- Audit-Trail: Einträge einer verborgenen Erstprüfung bleiben ebenfalls verborgen
create or replace function public.audit_entry_visible(p_org uuid, p_entity text, p_id text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select public.audit_visible(p_org, p_entity)
     and (p_entity <> 'defect' or coalesce(public.org_level(p_org) <> 'begrenzt', false)
          or exists (select 1 from public.defects d where d.org_id = p_org and d.id::text = p_id and d.reported_by = auth.uid()))
     and (p_entity <> 'defect' or public.first_review_defect_ok(p_id))
     and (p_entity <> 'lehrling' or exists (select 1 from public.apprenticeships a where a.org_id = p_org and a.id::text = p_id and public.apprentice_allowed(p_org, a.trainer_user)))
$$;

-- ---------- 7. Entscheidung: freigeben oder begründet schließen ----------
create or replace function public.defect_review_decide(p_defect uuid, p_action text, p_reason text default '') returns public.defects
language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.defects; v_prev text; v_reason text := btrim(coalesce(p_reason, '')); v_name text;
begin
  select * into d from public.defects where id = p_defect for update;
  if d.id is null or not (public.can_edit(d.org_id) or public.is_operator()) or not public.first_review_reviewer(d.org_id, d.review_dept) then
    raise exception 'Fehlermeldung nicht gefunden oder keine Berechtigung' using errcode = '42501';
  end if;
  if d.review_state is distinct from 'erstpruefung' then raise exception 'Diese Meldung ist nicht in der Erstprüfung' using errcode = '23514'; end if;
  if p_action not in ('freigeben', 'schliessen') then raise exception 'Unbekannte Entscheidung' using errcode = '22023'; end if;
  if p_action = 'schliessen' and char_length(v_reason) < 15 then raise exception 'Bitte begründen (mindestens 15 Zeichen)' using errcode = '23514'; end if;
  if char_length(v_reason) > 500 then raise exception 'Begründung zu lang (höchstens 500 Zeichen)' using errcode = '23514'; end if;
  v_name := public.actor_name(d.org_id);
  v_prev := public.qual_begin();
  if p_action = 'freigeben' then
    update public.defects set review_state = 'freigegeben', review_by = v_name, review_at = now(), review_reason = v_reason where id = d.id returning * into d;
  else
    update public.defects set review_state = 'geschlossen', review_by = v_name, review_at = now(), review_reason = v_reason,
           status = 'freigegeben',
           closure = jsonb_build_object('kind', 'sofort', 'action', 'Erstprüfung: begründet geschlossen', 'reason', v_reason, 'by', v_name, 'at', now())
     where id = d.id returning * into d;
  end if;
  perform public.qual_end(v_prev);
  perform public.audit_append(d.org_id, null, 'defect', d.id::text, d.nr, 'status', jsonb_build_object('erstpruefung', p_action, 'abteilung', coalesce(d.review_dept, '')),
    'Erstprüfung ' || coalesce(d.review_dept, 'QM-Klärung') || ': ' || case p_action when 'freigeben' then 'freigegeben' else 'begründet geschlossen' end || case when v_reason <> '' then ' – ' || left(v_reason, 200) else '' end);
  return d;
end $$;

-- ---------- 8. Erinnerung und Eskalation (notify_run) ----------
create or replace function public.notify_due_first_reviews(p_org uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_today date; v_p text; r record; u record; v_n int := 0; v_late int; v_title text; v_body text; v_link text;
begin
  if not (public.is_member(p_org) or public.is_operator()) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  if not public.feature_value(p_org, 'erstpruefung') then return 0; end if;
  v_today := public.org_today(p_org);
  -- erledigte Anlässe schließen (entschieden, Richtung gewechselt, gesperrt)
  v_p := public.qual_begin();
  update public.notifications n set resolved_at = now(), mail_status = case when n.mail_status = 'offen' then 'entfallen' else n.mail_status end
   where n.org_id = p_org and n.resolved_at is null and n.ref_type = 'erstpruefung'
     and not exists (select 1 from public.defects d where d.org_id = p_org and d.id::text = n.ref_id and d.review_state = 'erstpruefung');
  perform public.qual_end(v_p);
  -- Klärfälle ohne Abteilung: das QM bekommt sie sofort (einmal je Meldung)
  for r in select d.id, d.nr, d.article from public.defects d where d.org_id = p_org and d.review_state = 'erstpruefung' and d.review_dept is null loop
    for u in select m.user_id from public.memberships m
              where m.org_id = p_org and m.active and coalesce(m.kind, 'person') = 'person' and m.level in ('host', 'admin', 'freigabe') loop
      if public.notify_push(p_org, u.user_id, 'info', left('Erstprüfung ohne Abteilung: ' || r.nr, 120),
           left('Interne Meldung „' || coalesce(nullif(btrim(r.article), ''), r.nr) || '“ kommt von einer Person ohne Abteilung. Bitte Abteilung klären, freigeben oder begründet schließen.', 500),
           '/fehler/' || r.id, 'erstpruefung', r.id::text, 'erstpr-clar:' || r.id) then v_n := v_n + 1; end if;
    end loop;
  end loop;
  for r in select d.id, d.nr, d.review_dept, d.review_due, d.article from public.defects d
            where d.org_id = p_org and d.review_state = 'erstpruefung' and d.review_due <= v_today + 2 order by d.review_due, d.nr loop
    v_link := '/fehler/' || r.id; v_late := v_today - r.review_due;
    for u in select m.user_id from public.memberships m
              where m.org_id = p_org and m.active and coalesce(m.kind, 'person') = 'person' and public.first_review_user_dept(p_org, m.user_id, r.review_dept)
                and m.level in ('host', 'admin', 'freigabe', 'bearbeiten') loop
      if v_late < 0 then
        v_title := left('Erstprüfung bald fällig: ' || r.nr, 120);
        v_body := left('Interne Meldung „' || coalesce(nullif(btrim(r.article), ''), r.nr) || '“ wartet in Abteilung ' || coalesce(r.review_dept, 'QM-Klärung') || ' bis ' || to_char(r.review_due, 'DD.MM.YYYY') || ' auf Freigabe oder begründetes Schließen.', 500);
        if public.notify_push(p_org, u.user_id, 'info', v_title, v_body, v_link, 'erstpruefung', r.id::text, 'erstpr-soon:' || r.id) then v_n := v_n + 1; end if;
      elsif v_late >= 1 then
        v_title := left('Erstprüfung überfällig: ' || r.nr, 120);
        v_body := left('Seit ' || to_char(r.review_due, 'DD.MM.YYYY') || ' (' || v_late || ' Tage) offen in Abteilung ' || coalesce(r.review_dept, 'QM-Klärung') || '. Bitte freigeben oder begründet schließen.', 500);
        if public.notify_push(p_org, u.user_id, 'info', v_title, v_body, v_link, 'erstpruefung', r.id::text, 'erstpr-late:' || r.id) then v_n := v_n + 1; end if;
      end if;
    end loop;
    if v_late >= 1 then
      -- Eskalation an QM/Administration (einmal je Meldung)
      for u in select m.user_id from public.memberships m
                where m.org_id = p_org and m.active and coalesce(m.kind, 'person') = 'person' and m.level in ('host', 'admin', 'freigabe') loop
        v_title := left('Eskalation Erstprüfung: ' || r.nr, 120);
        v_body := left('Abteilung ' || coalesce(r.review_dept, 'QM-Klärung') || ' hat die Erstprüfung seit ' || v_late || ' Tagen nicht entschieden (Frist ' || to_char(r.review_due, 'DD.MM.YYYY') || ').', 500);
        if public.notify_push(p_org, u.user_id, 'info', v_title, v_body, v_link, 'erstpruefung', r.id::text, 'erstpr-qm:' || r.id) then v_n := v_n + 1; end if;
      end loop;
    end if;
  end loop;
  return v_n;
end $$;

create or replace function public.notify_run() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare o record; v_n int := 0;
begin
  if not public.is_operator() then raise exception 'Nur für den Server-Lauf' using errcode = '42501'; end if;
  for o in select id from public.organizations where active loop
    v_n := v_n + public.notify_due_handovers(o.id) + public.notify_due_trainings(o.id) + public.notify_due_apprentices(o.id) + public.notify_due_verifications(o.id)
           + public.notify_due_doc_revisions(o.id) + public.notify_due_first_reviews(o.id);
  end loop;
  return jsonb_build_object('neu', v_n);
end $$;

-- ---------- 9. Rechte ----------
do $$
declare f text;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on public.person_departments from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on public.person_departments from authenticated'; execute 'grant select on public.person_departments to authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'revoke all on public.person_departments from service_role'; execute 'grant select on public.person_departments to service_role'; end if;
  foreach f in array array['public.departments_first_review_guard()', 'public.defects_first_review()', 'public.first_review_child_guard()', 'public.notify_due_first_reviews(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  -- in Policies/Oberfläche genutzt: für angemeldete Personen ausführbar, nie für anon
  foreach f in array array['public.first_review_user_dept(uuid, uuid, text)', 'public.first_review_reviewer(uuid, text)', 'public.first_review_access(uuid, text, uuid, uuid)',
                           'public.first_review_row_ok(uuid, text, text, uuid, uuid)', 'public.first_review_defect_ok(text)', 'public.first_review_ref_ok(text, text)', 'public.first_review_entry(uuid, uuid, text, boolean)',
                           'public.defect_review_decide(uuid, text, text)', 'public.dept_first_review_set(uuid, text, boolean, integer)', 'public.person_dept_set(uuid, uuid, text, boolean)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
