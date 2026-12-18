-- =====================================================================================================
-- ALL I CAN · QMS-Ausbau Paket 2.4b: Audit-Jahresplan, Belastungskalender, risikobasierte Auditdichte
-- Wiederholbar. VORAUSSETZUNG: Migration 20261218180000_audit_team_durchfuehrung.sql (audit_conflicts, audit_exception_gate,
-- audit_person_key, audits) und 20261128120000_audits_projekte.sql (audits, map_processes über Struktur).
--
--   · audits.end_date: letzter Tag eines mehrtägigen Audits (leer = eintägig, Altbestand unverändert). Ab Status „bericht“ gesperrt;
--     im Siegel (release_body) nur, wenn gesetzt – bestehende Siegel bleiben gültig (Logik in der App, kein Eingriff in qaudit_release).
--   · audit_plan_items: Jahresplan-Eintrag (auch grob, ohne Team). Mehrere Einträge je Prozess und Planjahr sind erlaubt (z. B. 2×/Jahr).
--       - planned_status: geplant | storniert | uebernommen. „Verschoben“ ist KEIN Status: audit_plan_move ändert start_date/end_date,
--         speichert das alte Datum in moved_from_date und in audit_plan_events; der Eintrag bleibt „geplant“ (zählt weiter im Kalender, startbar).
--       - Die Leitung (lead) steht nur hier; audit_plan_members enthält nur co_auditor, fachexperte, beobachter, betreuer.
--       - Auditdichte: recommended_interval + density_basis (Berechnung der App als Snapshot), override_interval nur mit Pflichtgrund.
--       - kein „active“: stillgelegt wird über planned_status = 'storniert' (mit Grund), nie gelöscht.
--   · Termin (start_date/end_date), Status, Verschiebe-Zähler, Stornogrund und Audit-Verweis sind für die App-Rollen nicht direkt
--     schreibbar (Spaltenrechte): nur audit_plan_move / audit_plan_cancel / audit_plan_link ändern sie.
--   · audit_plan_events: unveränderliche Historie (angelegt, verschoben, storniert, uebernommen) mit Grund, Person und Zeit.
--   · Übergang zum echten Audit: audit_plan_start_check prüft Unabhängigkeit (audit_conflicts, Ausnahme mit Vier-Augen) VOR dem Anlegen;
--     die App legt das Audit mit Fragen-Snapshot an (Katalog liegt in der App) und verknüpft mit audit_plan_link.
-- =====================================================================================================

-- ---------- 1. audits.end_date ----------
alter table public.audits add column if not exists end_date date;
alter table public.audits drop constraint if exists audits_end_date_check;
alter table public.audits add constraint audits_end_date_check check (end_date is null or end_date >= audit_date);

create or replace function public.audits_end_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.end_date is not null and new.end_date < new.audit_date then
    raise exception 'Das Ende des Audits liegt vor dem Beginn' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and old.status in ('bericht', 'abgeschlossen') and new.end_date is distinct from old.end_date then
    raise exception 'Der Bericht ist eingereicht – das Ende des Audits ist gesperrt (Bericht zuerst zurückgeben)' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists ac_end_guard on public.audits;
create trigger ac_end_guard before insert or update on public.audits for each row execute function public.audits_end_guard();

-- ---------- 2. Tabellen ----------
create table if not exists public.audit_plan_items (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null,
  plan_year            integer not null check (plan_year between 2000 and 2200),
  kind                 text not null check (kind in ('system', 'prozess', 'produkt', 'extern')),
  title                text not null check (char_length(btrim(title)) between 1 and 200),
  scope                text not null default '' check (char_length(scope) <= 300),
  process_id           uuid references public.map_processes (id) on delete restrict,
  product_group        text not null default '' check (char_length(product_group) <= 100),
  start_date           date not null,
  end_date             date not null,
  lead                 text not null default '' check (char_length(lead) <= 200),
  auditee              text not null default '' check (char_length(auditee) <= 500),
  planned_status       text not null default 'geplant' check (planned_status in ('geplant', 'storniert', 'uebernommen')),
  moved_from_date      date,
  move_count           integer not null default 0 check (move_count >= 0),
  cancel_reason        text not null default '' check (char_length(cancel_reason) <= 500),
  audit_id             uuid references public.audits (id) on delete restrict,
  recommended_interval text check (recommended_interval is null or recommended_interval in ('halbjaehrlich', 'jaehrlich', '18_monate', '3_jahre')),
  override_interval    text check (override_interval is null or override_interval in ('halbjaehrlich', 'jaehrlich', '18_monate', '3_jahre')),
  override_reason      text not null default '' check (char_length(override_reason) <= 500),
  density_basis        jsonb not null default '{}' check (jsonb_typeof(density_basis) = 'object' and pg_column_size(density_basis) < 20000),
  created_at           timestamptz not null default now(),
  created_by           text not null default '',
  updated_at           timestamptz not null default now(),
  updated_by           text not null default '',
  constraint audit_plan_items_dates_ck check (end_date >= start_date),
  constraint audit_plan_items_cancel_ck check (planned_status <> 'storniert' or char_length(btrim(cancel_reason)) >= 15),
  constraint audit_plan_items_link_ck check ((planned_status = 'uebernommen') = (audit_id is not null)),
  constraint audit_plan_items_override_ck check ((override_interval is null and override_reason = '') or (override_interval is not null and char_length(btrim(override_reason)) >= 15))
);
create index if not exists audit_plan_items_org_idx on public.audit_plan_items (org_id, plan_year, start_date);
create unique index if not exists audit_plan_items_audit_uq on public.audit_plan_items (audit_id) where audit_id is not null;

create table if not exists public.audit_plan_members (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  plan_id      uuid not null references public.audit_plan_items (id) on delete restrict,
  person_name  text not null check (char_length(btrim(person_name)) between 1 and 200),
  person_key   text not null default '',
  role         text not null check (role in ('co_auditor', 'fachexperte', 'beobachter', 'betreuer')),
  removed      boolean not null default false,
  removed_at   timestamptz,
  removed_by   text not null default '',
  created_at   timestamptz not null default now(),
  created_by   text not null default '',
  updated_at   timestamptz not null default now(),
  updated_by   text not null default '',
  constraint audit_plan_members_removed_ck check (removed = (removed_at is not null))
);
create index if not exists audit_plan_members_plan_idx on public.audit_plan_members (org_id, plan_id);
create unique index if not exists audit_plan_members_active_uq on public.audit_plan_members (plan_id, person_key) where not removed;

create table if not exists public.audit_plan_events (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null,
  plan_id    uuid not null references public.audit_plan_items (id) on delete restrict,
  kind       text not null check (kind in ('angelegt', 'verschoben', 'storniert', 'uebernommen')),
  old_start  date,
  old_end    date,
  new_start  date,
  new_end    date,
  reason     text not null default '' check (char_length(reason) <= 500),
  audit_id   uuid,
  by_name    text not null default '',
  at         timestamptz not null default now()
);
create index if not exists audit_plan_events_plan_idx on public.audit_plan_events (org_id, plan_id, at);

-- Historie ist unveränderlich
create or replace function public.audit_plan_events_immutable() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin raise exception 'Die Plan-Historie ist unveränderlich' using errcode = '42501'; end $$;
drop trigger if exists audit_plan_events_immutable on public.audit_plan_events;
create trigger audit_plan_events_immutable before update on public.audit_plan_events for each row execute function public.audit_plan_events_immutable();

-- ---------- 3. Regeln Plan-Eintrag ----------
create or replace function public.audit_plan_items_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.title := btrim(new.title);
  new.lead := btrim(coalesce(new.lead, ''));
  new.override_reason := btrim(coalesce(new.override_reason, ''));
  if new.process_id is not null and (tg_op = 'INSERT' or new.process_id is distinct from old.process_id)
     and not exists (select 1 from public.map_processes p where p.id = new.process_id and p.org_id = new.org_id) then
    raise exception 'Prozess gibt es in der Landkarte nicht' using errcode = '23503';
  end if;
  if tg_op = 'INSERT' then
    -- Status, Verschiebung, Storno und Audit-Verweis setzen nur die Funktionen (nicht die App)
    new.planned_status := 'geplant'; new.moved_from_date := null; new.move_count := 0; new.cancel_reason := ''; new.audit_id := null;
  else
    if (new.org_id, new.kind) is distinct from (old.org_id, old.kind) then
      raise exception 'Firma und Art eines Plan-Eintrags sind fest' using errcode = '42501';
    end if;
    if old.planned_status <> 'geplant' and (to_jsonb(new) - array['updated_at', 'updated_by']) is distinct from (to_jsonb(old) - array['updated_at', 'updated_by']) then
      raise exception 'Der Plan-Eintrag ist % – nicht mehr änderbar', case old.planned_status when 'storniert' then 'storniert' else 'als Audit übernommen' end using errcode = '42501';
    end if;
  end if;
  if new.override_interval is null then new.override_reason := ''; end if;
  if new.override_interval is not null and char_length(new.override_reason) < 15 then
    raise exception 'Eigene Häufigkeit: Begründung mit mindestens 15 Zeichen nötig (z. B. Kunden- oder Managementvorgabe)' using errcode = '23514';
  end if;
  new.plan_year := extract(year from new.start_date)::int;
  return new;
end $$;
drop trigger if exists ab_guard on public.audit_plan_items;
create trigger ab_guard before insert or update on public.audit_plan_items for each row execute function public.audit_plan_items_guard();
drop trigger if exists aa_actor on public.audit_plan_items;
create trigger aa_actor before insert or update on public.audit_plan_items for each row execute function public.fach_actor();
drop trigger if exists zz_audit on public.audit_plan_items;
create trigger zz_audit after insert or update on public.audit_plan_items for each row execute function public.audit_row('qaudit_plan', 'title');

create or replace function public.audit_plan_items_event() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.audit_plan_events (org_id, plan_id, kind, new_start, new_end, by_name) values (new.org_id, new.id, 'angelegt', new.start_date, new.end_date, public.actor_name(new.org_id));
  return new;
end $$;
drop trigger if exists zy_event on public.audit_plan_items;
create trigger zy_event after insert on public.audit_plan_items for each row execute function public.audit_plan_items_event();

-- ---------- 4. Regeln geplante Personen ----------
create or replace function public.audit_plan_members_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.audit_plan_items;
begin
  select * into p from public.audit_plan_items where id = new.plan_id;
  if p.id is null or p.org_id <> new.org_id then raise exception 'Plan-Eintrag gibt es nicht' using errcode = '23503'; end if;
  new.person_name := btrim(new.person_name);
  new.person_key := public.audit_person_key(new.person_name);
  if new.person_key = '' then raise exception 'Name der Person fehlt' using errcode = '23514'; end if;
  if tg_op = 'UPDATE' then
    if (new.org_id, new.plan_id, new.person_name, new.person_key) is distinct from (old.org_id, old.plan_id, old.person_name, old.person_key) then
      raise exception 'Plan-Eintrag und Person einer Rolle sind fest – entfernen und neu anlegen' using errcode = '42501';
    end if;
    if old.removed then
      if (to_jsonb(new) - array['updated_at', 'updated_by']) is distinct from (to_jsonb(old) - array['updated_at', 'updated_by']) then
        raise exception 'Entfernte Rollen sind gesperrt (Person neu anlegen)' using errcode = '42501';
      end if;
      return new;
    end if;
  end if;
  if p.planned_status <> 'geplant' then
    raise exception 'Der Plan-Eintrag ist nicht mehr offen – die geplanten Personen sind gesperrt' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' then
    new.removed := false; new.removed_at := null; new.removed_by := '';
  elsif new.removed then
    new.removed_at := now(); new.removed_by := public.actor_name(new.org_id);
    new.role := old.role;
    return new;
  else
    new.removed_at := null; new.removed_by := '';
  end if;
  if new.person_key = public.audit_person_key(p.lead) then
    raise exception 'Diese Person ist schon Leitender Auditor' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.audit_plan_members;
create trigger ab_guard before insert or update on public.audit_plan_members for each row execute function public.audit_plan_members_guard();
drop trigger if exists aa_actor on public.audit_plan_members;
create trigger aa_actor before insert or update on public.audit_plan_members for each row execute function public.fach_actor();
drop trigger if exists zz_audit on public.audit_plan_members;
create trigger zz_audit after insert or update on public.audit_plan_members for each row execute function public.audit_row('qaudit_plan', 'person_name');

-- Die Leitung darf nicht zugleich geplantes Mitglied sein
create or replace function public.audit_plan_lead_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.lead is distinct from old.lead and btrim(new.lead) <> '' and exists (
       select 1 from public.audit_plan_members m where m.plan_id = new.id and not m.removed and m.person_key = public.audit_person_key(new.lead)) then
    raise exception 'Diese Person ist schon als Mitglied eingeplant – zuerst die Rolle entfernen' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists ac_lead_guard on public.audit_plan_items;
create trigger ac_lead_guard before update on public.audit_plan_items for each row execute function public.audit_plan_lead_guard();

-- ---------- 5. Verschieben, Stornieren ----------
create or replace function public.audit_plan_move(p_item uuid, p_start date, p_end date, p_reason text)
returns public.audit_plan_items language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.audit_plan_items; v_old_s date; v_old_e date; v_reason text := btrim(coalesce(p_reason, ''));
begin
  select * into a from public.audit_plan_items where id = p_item for update;
  if a.id is null or not public.can_edit(a.org_id) then raise exception 'Verschieben darf nur, wer Audits bearbeiten darf' using errcode = '42501'; end if;
  if a.planned_status <> 'geplant' then raise exception 'Nur ein offener Plan-Eintrag kann verschoben werden' using errcode = '23514'; end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception 'Termin: Ende vor Beginn' using errcode = '23514'; end if;
  if (p_start, p_end) is not distinct from (a.start_date, a.end_date) then raise exception 'Der Termin ist unverändert' using errcode = '23514'; end if;
  if char_length(v_reason) < 15 then raise exception 'Verschieben: Begründung mit mindestens 15 Zeichen nötig' using errcode = '23514'; end if;
  v_old_s := a.start_date; v_old_e := a.end_date;
  update public.audit_plan_items set start_date = p_start, end_date = p_end, moved_from_date = v_old_s, move_count = move_count + 1 where id = a.id returning * into a;
  insert into public.audit_plan_events (org_id, plan_id, kind, old_start, old_end, new_start, new_end, reason, by_name)
    values (a.org_id, a.id, 'verschoben', v_old_s, v_old_e, p_start, p_end, v_reason, public.actor_name(a.org_id));
  perform public.audit_append(a.org_id, null, 'qaudit_plan', a.id::text, a.title, 'update',
    jsonb_build_object('start_date', jsonb_build_object('old', v_old_s, 'new', p_start), 'end_date', jsonb_build_object('old', v_old_e, 'new', p_end), 'reason', jsonb_build_object('new', v_reason)),
    'Plan verschoben: ' || v_old_s || ' → ' || p_start || ' – ' || left(v_reason, 200));
  return a;
end $$;

create or replace function public.audit_plan_cancel(p_item uuid, p_reason text)
returns public.audit_plan_items language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.audit_plan_items; v_reason text := btrim(coalesce(p_reason, ''));
begin
  select * into a from public.audit_plan_items where id = p_item for update;
  if a.id is null or not public.can_edit(a.org_id) then raise exception 'Stornieren darf nur, wer Audits bearbeiten darf' using errcode = '42501'; end if;
  if a.planned_status <> 'geplant' then raise exception 'Nur ein offener Plan-Eintrag kann storniert werden' using errcode = '23514'; end if;
  if char_length(v_reason) < 15 then raise exception 'Stornieren: Begründung mit mindestens 15 Zeichen nötig' using errcode = '23514'; end if;
  update public.audit_plan_items set planned_status = 'storniert', cancel_reason = v_reason where id = a.id returning * into a;
  insert into public.audit_plan_events (org_id, plan_id, kind, old_start, old_end, reason, by_name)
    values (a.org_id, a.id, 'storniert', a.start_date, a.end_date, v_reason, public.actor_name(a.org_id));
  perform public.audit_append(a.org_id, null, 'qaudit_plan', a.id::text, a.title, 'status',
    jsonb_build_object('planned_status', jsonb_build_object('old', 'geplant', 'new', 'storniert'), 'cancel_reason', jsonb_build_object('new', v_reason)),
    'Plan storniert: ' || left(v_reason, 300));
  return a;
end $$;

-- ---------- 6. Übergang zum echten Audit ----------
-- Frühe Unabhängigkeitsprüfung VOR dem Anlegen des Audits. p_members: [{"person": "...", "reason": "..."}] mit Ausnahme-Begründungen
-- (Leitung über p_lead_reason). Gibt je Person die Konflikte zurück; unaufgelöste Konflikte brechen mit Namen ab. Betreuer: nur Hinweis.
create or replace function public.audit_plan_start_check(p_item uuid, p_lead_reason text default '', p_members jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.audit_plan_items; m record; v_c text[]; v_reason text; v_out jsonb := '[]'; v_self boolean; v_ex jsonb;
begin
  select * into a from public.audit_plan_items where id = p_item;
  if a.id is null or not public.can_edit(a.org_id) then raise exception 'Starten darf nur, wer Audits bearbeiten darf' using errcode = '42501'; end if;
  if a.planned_status <> 'geplant' then raise exception 'Nur ein offener Plan-Eintrag kann als Audit gestartet werden' using errcode = '23514'; end if;
  if jsonb_typeof(coalesce(p_members, '[]')) <> 'array' then raise exception 'Ausnahmen ungültig' using errcode = '22023'; end if;
  if a.lead = '' then raise exception 'Für den Start fehlt der Leitende Auditor' using errcode = '23514'; end if;
  v_c := public.audit_conflicts(a.org_id, a.lead, a.process_id, a.auditee, null);
  v_reason := btrim(coalesce(p_lead_reason, ''));
  v_self := false;
  if cardinality(v_c) > 0 then
    if char_length(v_reason) < 15 then
      raise exception 'Interessenkonflikt der Leitung (%) – andere Person wählen oder Ausnahme mit Begründung durch eine Person mit Freigabe-Recht', array_to_string(v_c, ', ') using errcode = '23514';
    end if;
    v_self := public.audit_exception_gate(a.org_id, a.lead, v_reason);
  end if;
  v_out := v_out || jsonb_build_object('person', a.lead, 'role', 'lead', 'conflicts', to_jsonb(v_c), 'exception', cardinality(v_c) > 0, 'self', v_self);
  for m in select * from public.audit_plan_members t where t.plan_id = a.id and not t.removed loop
    v_c := public.audit_conflicts(a.org_id, m.person_name, a.process_id, a.auditee, null);
    v_reason := '';
    select btrim(coalesce(x->>'reason', '')) into v_reason from jsonb_array_elements(p_members) x where public.audit_person_key(x->>'person') = m.person_key limit 1;
    v_reason := coalesce(v_reason, '');
    v_self := false;
    if m.role <> 'betreuer' and cardinality(v_c) > 0 then
      if char_length(v_reason) < 15 then
        raise exception 'Interessenkonflikt im Auditteam: % (%) – Person entfernen oder Ausnahme mit Begründung eintragen', m.person_name, array_to_string(v_c, ', ') using errcode = '23514';
      end if;
      v_self := public.audit_exception_gate(a.org_id, m.person_name, v_reason);
    end if;
    v_out := v_out || jsonb_build_object('person', m.person_name, 'role', m.role, 'conflicts', to_jsonb(v_c), 'exception', m.role <> 'betreuer' and cardinality(v_c) > 0, 'self', v_self);
  end loop;
  return v_out;
end $$;

-- Nach dem Anlegen des Audits: Plan-Eintrag mit dem Audit verknüpfen (einmalig)
create or replace function public.audit_plan_link(p_item uuid, p_audit uuid)
returns public.audit_plan_items language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.audit_plan_items; u public.audits;
begin
  select * into a from public.audit_plan_items where id = p_item for update;
  if a.id is null or not public.can_edit(a.org_id) then raise exception 'Verknüpfen darf nur, wer Audits bearbeiten darf' using errcode = '42501'; end if;
  if a.planned_status <> 'geplant' then raise exception 'Der Plan-Eintrag ist nicht mehr offen' using errcode = '23514'; end if;
  select * into u from public.audits where id = p_audit;
  if u.id is null or u.org_id <> a.org_id then raise exception 'Audit gibt es nicht' using errcode = '23503'; end if;
  if u.kind <> a.kind or u.process_id is distinct from a.process_id then raise exception 'Das Audit passt nicht zum Plan-Eintrag (Art/Prozess)' using errcode = '23514'; end if;
  update public.audit_plan_items set planned_status = 'uebernommen', audit_id = u.id where id = a.id returning * into a;
  insert into public.audit_plan_events (org_id, plan_id, kind, new_start, new_end, audit_id, reason, by_name)
    values (a.org_id, a.id, 'uebernommen', a.start_date, a.end_date, u.id, u.nr, public.actor_name(a.org_id));
  perform public.audit_append(a.org_id, null, 'qaudit_plan', a.id::text, a.title, 'status',
    jsonb_build_object('planned_status', jsonb_build_object('old', 'geplant', 'new', 'uebernommen'), 'audit_id', jsonb_build_object('new', u.id)),
    'Plan als Audit ' || u.nr || ' übernommen');
  return a;
end $$;

-- ---------- 7. Row Level Security, Löschsperre, Rechte ----------
alter table public.audit_plan_items enable row level security;
alter table public.audit_plan_members enable row level security;
alter table public.audit_plan_events enable row level security;
drop policy if exists p_select on public.audit_plan_items;
create policy p_select on public.audit_plan_items for select using (public.can_view_quality(org_id));
drop policy if exists p_insert on public.audit_plan_items;
create policy p_insert on public.audit_plan_items for insert with check (public.can_edit(org_id));
drop policy if exists p_update on public.audit_plan_items;
create policy p_update on public.audit_plan_items for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));
drop policy if exists p_select on public.audit_plan_members;
create policy p_select on public.audit_plan_members for select using (public.can_view_quality(org_id));
drop policy if exists p_insert on public.audit_plan_members;
create policy p_insert on public.audit_plan_members for insert with check (public.can_edit(org_id));
drop policy if exists p_update on public.audit_plan_members;
create policy p_update on public.audit_plan_members for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));
drop policy if exists p_select on public.audit_plan_events;
create policy p_select on public.audit_plan_events for select using (public.can_view_quality(org_id));

drop trigger if exists audit_plan_items_no_delete on public.audit_plan_items;
create trigger audit_plan_items_no_delete before delete on public.audit_plan_items for each row execute function public.no_delete();
drop trigger if exists audit_plan_members_no_delete on public.audit_plan_members;
create trigger audit_plan_members_no_delete before delete on public.audit_plan_members for each row execute function public.no_delete();
drop trigger if exists audit_plan_events_no_delete on public.audit_plan_events;
create trigger audit_plan_events_no_delete before delete on public.audit_plan_events for each row execute function public.no_delete();
select public.core_harden('public.audit_plan_items'::regclass);
select public.core_harden('public.audit_plan_members'::regclass);
select public.core_harden('public.audit_plan_events'::regclass);

do $$
declare f text;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.audit_plan_items, public.audit_plan_members, public.audit_plan_events from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on public.audit_plan_items, public.audit_plan_members, public.audit_plan_events from authenticated;
    grant select on public.audit_plan_items, public.audit_plan_members, public.audit_plan_events to authenticated;
    -- Termin, Status, Verschiebung, Storno und Audit-Verweis nur über die Funktionen (Spaltenrechte)
    grant insert (id, org_id, kind, title, scope, process_id, product_group, start_date, end_date, lead, auditee,
                  recommended_interval, override_interval, override_reason, density_basis) on public.audit_plan_items to authenticated;
    grant update (title, scope, process_id, product_group, lead, auditee, recommended_interval, override_interval, override_reason, density_basis) on public.audit_plan_items to authenticated;
    grant insert (id, org_id, plan_id, person_name, role, removed) on public.audit_plan_members to authenticated;
    grant update (role, removed) on public.audit_plan_members to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke all on public.audit_plan_items, public.audit_plan_members, public.audit_plan_events from service_role;
    grant select on public.audit_plan_items, public.audit_plan_members, public.audit_plan_events to service_role;
  end if;
  -- Trigger- und Kernfunktionen: nicht aufrufbar
  foreach f in array array['public.audits_end_guard()', 'public.audit_plan_events_immutable()', 'public.audit_plan_items_guard()', 'public.audit_plan_items_event()',
                           'public.audit_plan_members_guard()', 'public.audit_plan_lead_guard()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('revoke all on function %s from service_role', f); end if;
  end loop;
  -- Funktionen für Mitglieder (Recht prüft die Funktion selbst), nie für anon
  foreach f in array array['public.audit_plan_move(uuid, date, date, text)', 'public.audit_plan_cancel(uuid, text)',
                           'public.audit_plan_start_check(uuid, text, jsonb)', 'public.audit_plan_link(uuid, uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
