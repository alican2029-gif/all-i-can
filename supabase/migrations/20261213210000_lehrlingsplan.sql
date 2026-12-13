-- =====================================================================================================
-- ALL I CAN · Lehrlingsplan (AP B10) · Supabase / PostgreSQL 15+ · wiederholbar
--   · apprenticeships (Lehrverhältnis), apprentice_milestones (Meilensteine), apprentice_feedback (Feedbackgespräche).
--   · Sichtbar NUR für die hinterlegte Ausbildungsperson und ab „Bearbeiten & Freigeben“, nie am Tablet; auch der Audit-Trail.
--     Lehrlinge haben keinen eigenen Zugang.
--   · Schreiben nur über Funktionen; Gespräche unveränderlich, nichts wird gelöscht. Keine Noten.
--   · Erinnerung an das Gespräch alle 3 Monate über die Glocke (notify_due_apprentices).
-- VORAUSSETZUNG: schulungen (1d), qualitaet (1c), benachrichtigungen (5j), schulung_erinnerung (B5), team_board (B9).
-- =====================================================================================================

insert into public.app_areas (key, label, levels, sort_order, ignores_restriction, implied_by) values
  ('lehrlinge', 'Lehrlingsplan', array['host', 'admin', 'freigabe', 'bearbeiten', 'begrenzt', 'lesen'], 144, true, null)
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
    else array['verwaltung']
  end
$$;

create table if not exists public.apprenticeships (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  employee_id    uuid not null references public.employees(id) on delete restrict,
  employee_name  text not null,
  occupation     text not null check (char_length(btrim(occupation)) between 2 and 120),
  start_date     date not null,
  end_date       date not null,
  trainer_user   uuid not null,
  trainer_name   text not null,
  status         text not null default 'laufend' check (status in ('laufend', 'abgeschlossen', 'abgebrochen')),
  closed_reason  text not null default '' check (char_length(closed_reason) <= 300),
  created_at     timestamptz not null default now(),
  created_by     text not null,
  updated_at     timestamptz not null default now(),
  updated_by     text not null,
  constraint apprenticeship_dates check (end_date > start_date and end_date <= start_date + 2200)
);
create unique index if not exists apprenticeships_running_uq on public.apprenticeships (employee_id) where status = 'laufend';
create index if not exists apprenticeships_org_idx on public.apprenticeships (org_id, status);

create table if not exists public.apprentice_milestones (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null,
  apprenticeship_id  uuid not null references public.apprenticeships(id) on delete restrict,
  year               int not null check (year between 1 and 5),
  title              text not null check (char_length(btrim(title)) between 3 and 160),
  due_date           date not null,
  skill_id           uuid references public.skills(id) on delete restrict,
  done_at            date,
  done_by            text not null default '',
  note               text not null default '' check (char_length(note) <= 300),
  cancelled          boolean not null default false,
  created_at         timestamptz not null default now(),
  created_by         text not null
);
create index if not exists apprentice_milestones_idx on public.apprentice_milestones (apprenticeship_id, year, due_date);

create table if not exists public.apprentice_feedback (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null,
  apprenticeship_id  uuid not null references public.apprenticeships(id) on delete restrict,
  talk_date          date not null,
  good               text not null check (char_length(btrim(good)) between 3 and 2000),
  goals              text not null check (char_length(btrim(goals)) between 3 and 2000),
  created_at         timestamptz not null default now(),
  created_by         text not null
);
create index if not exists apprentice_feedback_idx on public.apprentice_feedback (apprenticeship_id, talk_date desc);

-- Darf die angemeldete Person dieses Lehrverhältnis sehen? Ab „Bearbeiten & Freigeben“ oder als hinterlegte Ausbildungsperson.
create or replace function public.apprentice_allowed(p_org uuid, p_trainer uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.is_member(p_org) and not public.is_device(p_org) and (public.can_approve(p_org) or p_trainer = auth.uid()), false)
$$;

-- Lehrverhältnis sperren und Schreibrecht prüfen (laufend; Ausbildungsperson nicht mit Stufe „Nur lesen“)
create or replace function public.apprentice_for_write(p_id uuid) returns public.apprenticeships
language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.apprenticeships;
begin
  select * into a from public.apprenticeships where id = p_id for update;
  if a.id is null or not public.apprentice_allowed(a.org_id, a.trainer_user) or public.org_level(a.org_id) = 'lesen' then
    raise exception 'Keine Berechtigung für diesen Lehrlingsplan' using errcode = '42501';
  end if;
  if a.status <> 'laufend' then raise exception 'Das Lehrverhältnis ist beendet' using errcode = '23514'; end if;
  return a;
end $$;

create or replace function public.apprentice_trainer_name(p_org uuid, p_user uuid) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v text;
begin
  select btrim(m.first_name || ' ' || m.last_name) into v from public.memberships m
   where m.org_id = p_org and m.user_id = p_user and m.active and coalesce(m.kind, 'person') = 'person' and m.level <> 'lesen';
  if v is null then raise exception 'Ausbildungsperson: ein aktives Personen-Konto mit Schreibrecht wählen' using errcode = '23514'; end if;
  return v;
end $$;

create or replace function public.apprentice_create(p_org uuid, p_employee uuid, p_occupation text, p_start date, p_end date, p_trainer uuid)
returns public.apprenticeships language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.apprenticeships; e record; v_by text; v_trainer text;
begin
  if p_org is null or not public.can_approve(p_org) or public.is_device(p_org) then raise exception 'Anlegen ab „Bearbeiten & Freigeben“' using errcode = '42501'; end if;
  select * into e from public.employees where id = p_employee and org_id = p_org and active;
  if e.id is null then raise exception 'Person aus dem Mitarbeiterstamm wählen' using errcode = '23503'; end if;
  if char_length(btrim(coalesce(p_occupation, ''))) not between 2 and 120 then raise exception 'Lehrberuf angeben' using errcode = '23514'; end if;
  if p_start is null or p_end is null or p_end <= p_start or p_end > p_start + 2200 then raise exception 'Beginn und geplantes Ende prüfen' using errcode = '23514'; end if;
  if exists (select 1 from public.apprenticeships x where x.employee_id = e.id and x.status = 'laufend') then raise exception 'Für diese Person läuft schon ein Lehrverhältnis' using errcode = '23505'; end if;
  v_trainer := public.apprentice_trainer_name(p_org, p_trainer);
  v_by := public.actor_name(p_org);
  insert into public.apprenticeships (org_id, employee_id, employee_name, occupation, start_date, end_date, trainer_user, trainer_name, created_by, updated_by)
  values (p_org, e.id, e.first_name || ' ' || e.last_name, btrim(p_occupation), p_start, p_end, p_trainer, v_trainer, v_by, v_by) returning * into a;
  perform public.audit_append(p_org, null, 'lehrling', a.id::text, a.employee_name, 'insert', null, 'Lehrverhältnis angelegt: ' || a.occupation || ', Ausbildung durch ' || v_trainer);
  return a;
end $$;

-- Ausbildungsperson wechseln oder Lehrverhältnis beenden (ab „Bearbeiten & Freigeben“)
create or replace function public.apprentice_update(p_id uuid, p_trainer uuid default null, p_status text default null, p_reason text default '')
returns public.apprenticeships language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.apprenticeships; v_name text;
begin
  select * into a from public.apprenticeships where id = p_id for update;
  if a.id is null or not public.can_approve(a.org_id) or public.is_device(a.org_id) then raise exception 'Ändern ab „Bearbeiten & Freigeben“' using errcode = '42501'; end if;
  if a.status <> 'laufend' then raise exception 'Das Lehrverhältnis ist beendet' using errcode = '23514'; end if;
  if p_trainer is not null and p_trainer <> a.trainer_user then
    v_name := public.apprentice_trainer_name(a.org_id, p_trainer);
    perform public.notify_resolve(a.org_id, 'lehrgespraech', a.id::text);
    update public.apprenticeships set trainer_user = p_trainer, trainer_name = v_name, updated_at = now(), updated_by = public.actor_name(a.org_id) where id = a.id returning * into a;
    perform public.audit_append(a.org_id, null, 'lehrling', a.id::text, a.employee_name, 'update', null, 'Ausbildungsperson gewechselt: ' || v_name);
  end if;
  if p_status is not null then
    if p_status not in ('abgeschlossen', 'abgebrochen') then raise exception 'Status: abgeschlossen oder abgebrochen' using errcode = '22023'; end if;
    if p_status = 'abgebrochen' and char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Bitte einen Grund angeben' using errcode = '23514'; end if;
    perform public.notify_resolve(a.org_id, 'lehrgespraech', a.id::text);
    update public.apprenticeships set status = p_status, closed_reason = left(btrim(coalesce(p_reason, '')), 300), updated_at = now(), updated_by = public.actor_name(a.org_id) where id = a.id returning * into a;
    perform public.audit_append(a.org_id, null, 'lehrling', a.id::text, a.employee_name, 'status', null, 'Lehrverhältnis ' || p_status);
  end if;
  return a;
end $$;

create or replace function public.apprentice_milestone_add(p_apprenticeship uuid, p_year int, p_title text, p_due date, p_skill uuid default null)
returns public.apprentice_milestones language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.apprenticeships; m public.apprentice_milestones;
begin
  a := public.apprentice_for_write(p_apprenticeship);
  if p_year is null or p_year not between 1 and 5 then raise exception 'Lehrjahr 1 bis 5' using errcode = '23514'; end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 3 and 160 then raise exception 'Meilenstein 3 bis 160 Zeichen' using errcode = '23514'; end if;
  if p_due is null or p_due < a.start_date or p_due > a.end_date + 366 then raise exception 'Termin innerhalb der Lehrzeit wählen' using errcode = '23514'; end if;
  if p_skill is not null and not exists (select 1 from public.skills k where k.id = p_skill and k.org_id = a.org_id and k.active) then
    raise exception 'Unbekannte Qualifikation' using errcode = '23503';
  end if;
  insert into public.apprentice_milestones (org_id, apprenticeship_id, year, title, due_date, skill_id, created_by)
  values (a.org_id, a.id, p_year, btrim(p_title), p_due, p_skill, public.actor_name(a.org_id)) returning * into m;
  perform public.audit_append(a.org_id, null, 'lehrling', a.id::text, a.employee_name, 'update', null, 'Meilenstein angelegt (Lehrjahr ' || p_year || '): ' || m.title);
  return m;
end $$;

-- erfüllt (mit Datum heute) oder gestrichen (mit Grund); nur einmal
create or replace function public.apprentice_milestone_set(p_id uuid, p_action text, p_note text default '')
returns public.apprentice_milestones language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.apprenticeships; m public.apprentice_milestones; v_note text := left(btrim(coalesce(p_note, '')), 300);
begin
  select * into m from public.apprentice_milestones where id = p_id;
  a := public.apprentice_for_write(m.apprenticeship_id);
  select * into m from public.apprentice_milestones where id = p_id for update;
  if m.done_at is not null or m.cancelled then raise exception 'Der Meilenstein ist schon abgeschlossen' using errcode = '23514'; end if;
  if p_action = 'erfuellt' then
    update public.apprentice_milestones set done_at = public.org_today(a.org_id), done_by = public.actor_name(a.org_id), note = v_note where id = m.id returning * into m;
  elsif p_action = 'gestrichen' then
    if char_length(v_note) < 3 then raise exception 'Bitte einen Grund angeben' using errcode = '23514'; end if;
    update public.apprentice_milestones set cancelled = true, done_by = public.actor_name(a.org_id), note = v_note where id = m.id returning * into m;
  else raise exception 'erfuellt oder gestrichen' using errcode = '22023';
  end if;
  perform public.audit_append(a.org_id, null, 'lehrling', a.id::text, a.employee_name, 'status', null, 'Meilenstein ' || case when m.cancelled then 'gestrichen' else 'erfüllt' end || ': ' || m.title);
  return m;
end $$;

create or replace function public.apprentice_feedback_add(p_apprenticeship uuid, p_date date, p_good text, p_goals text)
returns public.apprentice_feedback language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.apprenticeships; f public.apprentice_feedback;
begin
  a := public.apprentice_for_write(p_apprenticeship);
  if p_date is null or p_date < a.start_date or p_date > public.org_today(a.org_id) then raise exception 'Gesprächsdatum zwischen Lehrbeginn und heute' using errcode = '23514'; end if;
  if char_length(btrim(coalesce(p_good, ''))) not between 3 and 2000 or char_length(btrim(coalesce(p_goals, ''))) not between 3 and 2000 then
    raise exception '„Was läuft gut“ und „Nächste Ziele“ ausfüllen' using errcode = '23514';
  end if;
  insert into public.apprentice_feedback (org_id, apprenticeship_id, talk_date, good, goals, created_by)
  values (a.org_id, a.id, p_date, btrim(p_good), btrim(p_goals), public.actor_name(a.org_id)) returning * into f;
  perform public.notify_resolve(a.org_id, 'lehrgespraech', a.id::text);
  -- bewusst ohne Inhalt im Audit-Trail
  perform public.audit_append(a.org_id, null, 'lehrling', a.id::text, a.employee_name, 'update', null, 'Feedbackgespräch vom ' || to_char(p_date, 'DD.MM.YYYY') || ' festgehalten');
  return f;
end $$;

-- Meilensteine mit gekoppelter Qualifikation: erfüllt durch den Schulungsnachweis (auch ohne Zugriff auf die Schulungen)
create or replace function public.apprentice_skill_done(p_org uuid) returns table (milestone_id uuid, trained_at date)
language sql stable security definer set search_path = public, pg_temp as $$
  select m.id, max(r.trained_at)
    from public.apprentice_milestones m
    join public.apprenticeships a on a.id = m.apprenticeship_id
    join public.training_records r on r.employee_id = a.employee_id and r.skill_id = m.skill_id and r.status = 'geschult'
   where a.org_id = p_org and public.apprentice_allowed(a.org_id, a.trainer_user)
   group by m.id
$$;

-- Gespräch fällig (3 Monate nach dem letzten bzw. nach Lehrbeginn) → Glocke der Ausbildungsperson
create or replace function public.notify_due_apprentices(p_org uuid) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare s record; v_today date; v_n int := 0;
begin
  if not (public.is_member(p_org) or public.is_operator()) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  v_today := public.org_today(p_org);
  for s in
    select a.*, (coalesce((select max(f.talk_date) from public.apprentice_feedback f where f.apprenticeship_id = a.id), a.start_date) + interval '3 months')::date as due
      from public.apprenticeships a where a.org_id = p_org and a.status = 'laufend'
  loop
    if s.due > v_today then continue; end if;
    if public.notify_push(p_org, s.trainer_user, 'termin', left('Lehrlingsgespräch fällig: ' || s.employee_name, 120),
         'Seit ' || to_char(s.due, 'DD.MM.YYYY') || ' fällig.', '/lehrlinge/' || s.id, 'lehrgespraech', s.id::text, 'lehrgespraech:' || s.id || ':' || s.due) then
      v_n := v_n + 1;
      perform public.audit_append(p_org, null, 'lehrling', s.id::text, s.employee_name, 'update', null, 'Erinnerung: Feedbackgespräch fällig seit ' || to_char(s.due, 'DD.MM.YYYY'));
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
    v_n := v_n + public.notify_due_handovers(o.id) + public.notify_due_trainings(o.id) + public.notify_due_apprentices(o.id);
  end loop;
  return jsonb_build_object('neu', v_n);
end $$;

-- Audit-Trail eines Lehrverhältnisses: nur für dieselben Personen wie das Lehrverhältnis selbst
create or replace function public.audit_entry_visible(p_org uuid, p_entity text, p_id text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select public.audit_visible(p_org, p_entity)
     and (p_entity <> 'defect' or coalesce(public.org_level(p_org) <> 'begrenzt', false)
          or exists (select 1 from public.defects d where d.org_id = p_org and d.id::text = p_id and d.reported_by = auth.uid()))
     and (p_entity <> 'lehrling' or exists (select 1 from public.apprenticeships a where a.org_id = p_org and a.id::text = p_id and public.apprentice_allowed(p_org, a.trainer_user)))
$$;

-- ---------- Row Level Security, Löschsperre, Härtung, Rechte ----------
do $$
declare t text; f text;
begin
  foreach t in array array['apprenticeships', 'apprentice_milestones', 'apprentice_feedback'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop trigger if exists %I on public.%I', t || '_no_delete', t);
    execute format('create trigger %I before delete on public.%I for each row execute function public.no_delete()', t || '_no_delete', t);
    perform public.core_harden(('public.' || t)::regclass);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on public.%I from anon', t); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on public.%I from authenticated', t);
      execute format('grant select on public.%I to authenticated', t);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant select on public.%I to service_role', t); end if;
  end loop;

  foreach f in array array['public.apprentice_create(uuid, uuid, text, date, date, uuid)', 'public.apprentice_update(uuid, uuid, text, text)',
    'public.apprentice_milestone_add(uuid, int, text, date, uuid)', 'public.apprentice_milestone_set(uuid, text, text)', 'public.apprentice_feedback_add(uuid, date, text, text)',
    'public.apprentice_skill_done(uuid)', 'public.notify_due_apprentices(uuid)', 'public.apprentice_allowed(uuid, uuid)', 'public.audit_entry_visible(uuid, text, text)',
    'public.apprentice_for_write(uuid)', 'public.apprentice_trainer_name(uuid, uuid)', 'public.notify_run()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      if f in ('public.apprentice_for_write(uuid)', 'public.apprentice_trainer_name(uuid, uuid)', 'public.notify_run()') then
        execute format('revoke all on function %s from authenticated', f);
      else execute format('grant execute on function %s to authenticated', f);
      end if;
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;

drop policy if exists p_select on public.apprenticeships;
create policy p_select on public.apprenticeships for select using (public.apprentice_allowed(org_id, trainer_user));
do $$
declare t text;
begin
  foreach t in array array['apprentice_milestones', 'apprentice_feedback'] loop
    execute format('drop policy if exists p_select on public.%I', t);
    execute format('create policy p_select on public.%I for select using (exists (select 1 from public.apprenticeships a where a.id = apprenticeship_id and public.apprentice_allowed(a.org_id, a.trainer_user)))', t);
  end loop;
end $$;
