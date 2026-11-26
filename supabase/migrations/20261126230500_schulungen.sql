-- =====================================================================================================
-- ALL I CAN · Schulungen & Qualifikationen (Kompetenzmatrix, 90-Tage-Onboarding, Schulungs-Planer, Erinnerungen)
-- Supabase / PostgreSQL 15+. Spiegel der App-Typen in src/types.ts, Umwandlung in src/lib/skillDb.ts.
--
-- Datensparsamkeit: Telefon und E-Mail liegen getrennt in employee_contacts – lesen dürfen nur Bearbeiter/QM-Leitung.
-- Leser (z. B. Auditor) sehen Matrix und Nachweise, aber keine privaten Kontaktdaten.
-- Nachweise (training_records) werden nie gelöscht; Status nur geplant → geschult / abgesagt.
--
-- VORAUSSETZUNG: Migration 20261126230000_core (Firmen, Mitgliedschaften, Rechte-Hilfen, audit_log, core_harden).
-- =====================================================================================================
create extension if not exists pgcrypto;

-- Matrix sehen: Bearbeiter, QM-Leitung, Leser (Auswertung) – nicht Melder
create or replace function public.can_view_skills(p_org uuid) returns boolean language sql stable as $$ select coalesce(public.org_level(p_org) in ('host','admin','freigabe','bearbeiten','lesen'), false) $$;

do $$ begin create type public.training_status as enum ('geplant', 'geschult', 'abgesagt'); exception when duplicate_object then null; end $$;
do $$ begin create type public.session_status as enum ('geplant', 'durchgefuehrt', 'abgesagt'); exception when duplicate_object then null; end $$;

-- ---------- Mitarbeitende (auch ohne App-Konto) ----------
create table if not exists public.employees (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  first_name    text not null check (char_length(btrim(first_name)) > 0),
  last_name     text not null check (char_length(btrim(last_name)) > 0),
  personal_nr   text not null default '',
  team          text not null check (char_length(btrim(team)) > 0),
  position      text not null default '',
  start_date    date not null,                                  -- Start des 90-Tage-Onboardings
  extra_skills  uuid[] not null default '{}',                   -- zusätzlich Pflicht
  exempt_skills uuid[] not null default '{}',                   -- ausdrücklich nicht relevant
  active        boolean not null default true,
  left_at       date,
  created_at    timestamptz not null default now(),
  created_by    text not null
);
create unique index if not exists employees_persnr_uq on public.employees (org_id, personal_nr) where personal_nr <> '';

-- Kontaktdaten getrennt (nur Bearbeiter lesen/schreiben) – SMS nur mit dokumentierter Einwilligung
create table if not exists public.employee_contacts (
  employee_id   uuid primary key references public.employees(id) on delete restrict,
  org_id        uuid not null,
  phone         text not null default '',
  email         text not null default '' check (email = '' or email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  sms_consent   boolean not null default false,
  consent_at    timestamptz,
  constraint sms_needs_phone check (not sms_consent or length(regexp_replace(phone, '\D', '', 'g')) >= 6)
);

-- ---------- Qualifikationen ----------
create table if not exists public.skills (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null,
  name            text not null check (char_length(btrim(name)) >= 3),
  category        text not null,                                                        -- item_key der Auswahlliste 'qualiKategorien' (Migration auswahllisten)
  interval_months integer not null default 0 check (interval_months between 0 and 120),  -- 0 = einmalig
  teams           text[] not null default '{}',                                         -- '*' = alle
  onboarding_day  integer check (onboarding_day in (30, 60, 90)),
  workplace_id    uuid,
  min_qualified   integer not null default 0 check (min_qualified between 0 and 50),
  description     text not null default '',
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  created_by      text not null,
  constraint onboarding_needs_teams check (onboarding_day is null or cardinality(teams) > 0)
);

-- ---------- Kategorie = Eintrag der Auswahlliste (Migration auswahllisten, Paket 3a) ----------
-- Gespeichert wird die feste item_key (z. B. 'risikoKategorien:maschine'). Neu gewählt werden dürfen nur aktive Einträge;
-- bestehende Datensätze behalten ihre Kategorie auch dann, wenn sie später deaktiviert wird. Argument: Listenschlüssel.
-- Identisch in den Migrationen risiken und schulungen (create or replace).
create or replace function public.category_guard() returns trigger language plpgsql as $$
begin
  if split_part(new.category, ':', 1) <> tg_argv[0] then
    raise exception 'Kategorie muss ein Eintrag der Auswahlliste „%“ sein', tg_argv[0] using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and new.category = old.category then return new; end if;
  if to_regclass('public.picklist_items') is null then return new; end if;   -- Auswahllisten noch nicht eingespielt: nur Formatprüfung
  if not exists (select 1 from public.picklist_items p
                  where p.org_id = new.org_id and p.list_key = tg_argv[0] and p.item_key = new.category and p.active) then
    raise exception 'Kategorie „%“ ist nicht wählbar (unbekannt oder deaktiviert) – siehe System → Auswahllisten', new.category using errcode = '23503';
  end if;
  return new;
end $$;

-- Bestehende Installation (vor Paket 3a): Aufzählungstyp skill_category → Eintrag der Auswahlliste ('maschine' → 'qualiKategorien:maschine')
drop trigger if exists skills_category_guard on public.skills;
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'skills' and column_name = 'category' and udt_name = 'skill_category') then
    alter table public.skills alter column category type text using 'qualiKategorien:' || category::text;
  end if;
end $$;
drop type if exists public.skill_category;
update public.skills set category = 'qualiKategorien:' || category where position(':' in category) = 0;
alter table public.skills drop constraint if exists skills_category_list;
alter table public.skills add constraint skills_category_list check (category ~ '^qualiKategorien:[A-Za-z0-9-]{1,60}$');
create trigger skills_category_guard before insert or update of category on public.skills for each row execute function public.category_guard('qualiKategorien');

create unique index if not exists skills_name_uq on public.skills (org_id, lower(name)) where active;

-- ---------- Termine ----------
create table if not exists public.training_sessions (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  skill_id      uuid not null references public.skills(id) on delete restrict,
  date          date not null,
  time          time not null,
  duration_min  integer not null check (duration_min between 15 and 600),
  location      text not null check (char_length(btrim(location)) > 0),
  trainer       text not null check (char_length(btrim(trainer)) >= 2),
  participants  uuid[] not null check (cardinality(participants) > 0),
  status        public.session_status not null default 'geplant',
  note          text not null default '',
  created_at    timestamptz not null default now(),
  created_by    text not null,
  done_at       timestamptz
);
create index if not exists sessions_org_date_idx on public.training_sessions (org_id, status, date);

-- ---------- Nachweise (die Verknüpfung Person × Qualifikation) ----------
create table if not exists public.training_records (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  employee_id   uuid not null references public.employees(id) on delete restrict,
  skill_id      uuid not null references public.skills(id) on delete restrict,
  status        public.training_status not null,
  trained_at    date,
  trainer       text not null,
  valid_until   date,
  session_id    uuid references public.training_sessions(id) on delete restrict,
  effective     boolean not null default false,          -- Wirksamkeit bestätigt (ISO 9001, 7.2 d)
  note          text not null default '',
  created_at    timestamptz not null default now(),
  created_by    text not null,
  constraint trained_complete check (status <> 'geschult' or (trained_at is not null and effective))
);
create index if not exists records_emp_skill_idx on public.training_records (employee_id, skill_id, status, trained_at desc);

-- Nachweise: nur geplant → geschult/abgesagt; ein geschulter Nachweis bleibt unverändert
create or replace function public.training_records_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Schulungsnachweise werden nicht gelöscht'; end if;
  if old.status <> 'geplant' then raise exception 'Abgeschlossene Nachweise sind unveränderlich – neuen Eintrag anlegen'; end if;
  if new.employee_id <> old.employee_id or new.skill_id <> old.skill_id then raise exception 'Person/Qualifikation nicht änderbar'; end if;
  return new;
end $$;
drop trigger if exists training_records_guard on public.training_records;
create trigger training_records_guard before update or delete on public.training_records for each row execute function public.training_records_guard();

-- ---------- Versand-Protokoll (verhindert Doppel-Erinnerungen) ----------
create table if not exists public.training_notifications (
  key        text primary key,                 -- z. B. ablauf:<record>:<employee>:sms
  org_id     uuid not null,
  channel    text not null check (channel in ('sms', 'email')),
  sent_at    timestamptz not null default now()
);

-- =====================================================================================================
-- Ampel je Person × Qualifikation (berechnet, nie gespeichert): gruen / gelb (≤ 30 Tage) / rot / grau
-- =====================================================================================================
create or replace view public.training_matrix with (security_invoker = true) as
with last as (
  select distinct on (r.employee_id, r.skill_id) r.employee_id, r.skill_id, r.trained_at, r.valid_until, r.trainer, r.id as record_id
  from public.training_records r where r.status = 'geschult'
  order by r.employee_id, r.skill_id, r.trained_at desc
)
select e.org_id, e.id as employee_id, k.id as skill_id, e.team,
  (not k.id = any(e.exempt_skills) and (k.id = any(e.extra_skills) or '*' = any(k.teams) or e.team = any(k.teams))) as required,
  l.trained_at, l.valid_until, l.trainer, l.record_id,
  case
    when l.record_id is null or (l.valid_until is not null and l.valid_until < current_date) then
      case when (not k.id = any(e.exempt_skills) and (k.id = any(e.extra_skills) or '*' = any(k.teams) or e.team = any(k.teams))) then 'rot' else 'grau' end
    when l.valid_until is not null and l.valid_until <= current_date + 30 then 'gelb'
    else 'gruen'
  end as ampel
from public.employees e
join public.skills k on k.org_id = e.org_id and k.active
left join last l on l.employee_id = e.id and l.skill_id = k.id
where e.active;

-- =====================================================================================================
-- Erinnerungen für den täglichen Server-Lauf (/api/notify-training, GET mit CRON_SECRET, service_role)
-- (a) Pflicht läuft in ≤ 30 Tagen ab und es gibt keinen geplanten Termin  (b) Termin beginnt in den nächsten 24 h
-- SMS nur mit Einwilligung, sonst E-Mail, sonst nichts. Bereits versendete Schlüssel werden ausgelassen.
-- =====================================================================================================
create or replace function public.training_due_notifications()
returns table (key text, kind text, channel text, "to" text, name text, subject text, text text)
language sql stable security definer set search_path = public as $$
  with base as (
    select m.org_id, m.employee_id, m.skill_id, m.valid_until, m.record_id, e.first_name, e.last_name, k.name as skill, c.phone, c.email, coalesce(c.sms_consent, false) as sms
    from public.training_matrix m
    join public.employees e on e.id = m.employee_id
    join public.skills k on k.id = m.skill_id
    left join public.employee_contacts c on c.employee_id = e.id
    where m.required and m.ampel = 'gelb'
      and not exists (select 1 from public.training_sessions s where s.status = 'geplant' and s.skill_id = m.skill_id and m.employee_id = any(s.participants) and s.date >= current_date)
  ), ablauf as (
    select 'ablauf:' || record_id || ':' || employee_id as k0, 'ablauf' as kind, first_name, last_name, phone, email, sms,
           'Nachschulung: ' || skill as subject,
           'Hallo ' || first_name || ', deine Qualifikation „' || skill || '“ läuft am ' || to_char(valid_until, 'DD.MM.YYYY') || ' ab. Bitte Termin für die Nachschulung vereinbaren. – ALL I CAN' as body
    from base
  ), termin as (
    select 'termin:' || s.id || ':' || e.id as k0, 'termin' as kind, e.first_name, e.last_name, c.phone, c.email, coalesce(c.sms_consent, false) as sms,
           'Erinnerung Schulung: ' || k.name as subject,
           'Hallo ' || e.first_name || ', Erinnerung: Schulung „' || k.name || '“ am ' || to_char(s.date, 'DD.MM.YYYY') || ' um ' || to_char(s.time, 'HH24:MI') || ' Uhr, ' || s.location || '. Trainer: ' || s.trainer || '. – ALL I CAN' as body
    from public.training_sessions s
    join public.skills k on k.id = s.skill_id
    join public.employees e on e.id = any(s.participants) and e.active
    left join public.employee_contacts c on c.employee_id = e.id
    where s.status = 'geplant'
      and ((s.date + s.time) at time zone 'Europe/Vienna') between now() and now() + interval '24 hours'
  ), alle as (select * from ablauf union all select * from termin), mit_kanal as (
    select a.*, case when a.sms and length(regexp_replace(coalesce(a.phone, ''), '\D', '', 'g')) >= 6 then 'sms'
                     when coalesce(a.email, '') ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then 'email' end as ch
    from alle a
  )
  select k0 || ':' || ch, kind, ch, case when ch = 'sms' then phone else email end, first_name || ' ' || last_name, subject,
         case when ch = 'sms' and length(body) > 300 then left(body, 297) || '…' else body end
  from mit_kanal
  where ch is not null and not exists (select 1 from public.training_notifications n where n.key = mit_kanal.k0 || ':' || mit_kanal.ch)
$$;

create or replace function public.training_mark_notified(p_key text, p_channel text)
returns void language sql security definer set search_path = public as $$
  insert into public.training_notifications (key, org_id, channel)
  select p_key, coalesce((select e.org_id from public.employees e where e.id::text = split_part(p_key, ':', 3)), '00000000-0000-0000-0000-000000000000'::uuid), p_channel
  on conflict (key) do nothing
$$;
-- Nur der Server (service_role) darf diese beiden Funktionen aufrufen
revoke all on function public.training_due_notifications() from public;
revoke all on function public.training_mark_notified(text, text) from public;
do $$ begin
  -- Supabase vergibt EXECUTE an anon/authenticated per Default-Privileg → ausdrücklich entziehen
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.training_due_notifications() from anon;
    revoke all on function public.training_mark_notified(text, text) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on function public.training_due_notifications() from authenticated;
    revoke all on function public.training_mark_notified(text, text) from authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.training_due_notifications() to service_role;
    grant execute on function public.training_mark_notified(text, text) to service_role;
  end if;
end $$;

-- =====================================================================================================
-- Row Level Security
-- =====================================================================================================
alter table public.employees enable row level security;
alter table public.employee_contacts enable row level security;
alter table public.skills enable row level security;
alter table public.training_sessions enable row level security;
alter table public.training_records enable row level security;
alter table public.training_notifications enable row level security;   -- keine Policy = nur service_role

drop policy if exists emp_select on public.employees;      create policy emp_select on public.employees for select using (public.can_view_skills(org_id));
drop policy if exists emp_write on public.employees;       create policy emp_write on public.employees for insert with check (public.can_edit(org_id));
drop policy if exists emp_update on public.employees;      create policy emp_update on public.employees for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));
drop policy if exists con_all on public.employee_contacts; create policy con_all on public.employee_contacts for all using (public.can_edit(org_id)) with check (public.can_edit(org_id));
drop policy if exists sk_select on public.skills;          create policy sk_select on public.skills for select using (public.can_view_skills(org_id));
drop policy if exists sk_insert on public.skills;          create policy sk_insert on public.skills for insert with check (public.can_edit(org_id));
drop policy if exists sk_update on public.skills;          create policy sk_update on public.skills for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));
drop policy if exists ts_select on public.training_sessions; create policy ts_select on public.training_sessions for select using (public.can_view_skills(org_id));
drop policy if exists ts_insert on public.training_sessions; create policy ts_insert on public.training_sessions for insert with check (public.can_edit(org_id));
drop policy if exists ts_update on public.training_sessions; create policy ts_update on public.training_sessions for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));
drop policy if exists tr_select on public.training_records;  create policy tr_select on public.training_records for select using (public.can_view_skills(org_id));
drop policy if exists tr_insert on public.training_records;  create policy tr_insert on public.training_records for insert with check (public.can_edit(org_id));
drop policy if exists tr_update on public.training_records;  create policy tr_update on public.training_records for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));
-- Kein DELETE auf irgendeiner Tabelle: Austritt = active false, Nachweise bleiben (Aufbewahrung)

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.employees, public.employee_contacts, public.skills, public.training_sessions, public.training_records, public.training_notifications, public.training_matrix from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select, insert, update on public.employees, public.employee_contacts, public.skills, public.training_sessions, public.training_records to authenticated;
    grant select on public.training_matrix to authenticated;
    revoke delete on public.employees, public.employee_contacts, public.skills, public.training_sessions, public.training_records from authenticated;
    revoke all on public.training_notifications from authenticated;
  end if;
end $$;

-- ---------- AP 1a: Mitgliedschaft ⇄ Mitarbeitende (Benutzer und Mitarbeitende über die Personalnummer verknüpft) ----------
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'employees_org_id_uq') then
    alter table public.employees add constraint employees_org_id_uq unique (org_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'memberships_employee_fk') then
    alter table public.memberships add constraint memberships_employee_fk foreign key (org_id, employee_id)
      references public.employees (org_id, id) on delete restrict;
  end if;
end $$;
create unique index if not exists memberships_employee_uq on public.memberships (org_id, employee_id) where employee_id is not null and active;

-- ---------- Härtung (AP 1a): kein DELETE/TRUNCATE für App-Rollen, Fremdschlüssel org_id → organizations ----------
select public.core_harden(t) from unnest(array['public.employees', 'public.employee_contacts', 'public.skills', 'public.training_sessions', 'public.training_records', 'public.training_notifications']::regclass[]) t;
