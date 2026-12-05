-- =====================================================================================================
-- ALL I CAN · Digitale Schichtübergabe / Logbuch („Rotes Buch“, AP 5e) · Supabase / PostgreSQL 15+
-- Übergabe je Arbeitsplatz (workplaces) oder je Shopfloor-Bereich (Auswahlliste „Shopfloor-Bereiche“) und Schicht. Wiederholbar.
--   · shift_handovers: eine Übergabe je Firma, Bereich, Schichttag und Schicht. Schichttag und Schicht rechnet der Server aus der Uhrzeit
--     in der Firmen-Zeitzone und den aktiven Schichten (org_shift_at – gleiche Regel wie dayShiftOf in src/lib/shifts.ts: Zeit nach
--     Mitternacht einer Schicht über Mitternacht zählt zum Tag des Schichtbeginns). Ablauf offen → übergeben → übernommen, nur per RPC:
--       handover_open    legt die Übergabe der laufenden Schicht an oder liefert die vorhandene (ab Melder)
--       handover_submit  Ampel + Zusammenfassung, danach ist die Übergabe gesperrt (Ampel gelb/rot nur mit Zusammenfassung)
--       handover_take    Übernahme durch eine ANDERE Person – Ausnahme nur, wenn jemand allein in der Schicht arbeitet, mit Pflichtbegründung
--   · shift_handover_items: Punkte (Störung, Qualität, Sicherheit, Material, Info, Aufgabe) mit optionalem Foto (Datei-Speicher) und
--     Verweis als Text (Fehlermeldung, Shopfloor-Punkt, Anlage). „offen“ = geht an die nächsten Schichten, bis jemand ihn schließt
--     (handover_item_close mit Notiz, auch nach der Übergabe). Anlegen, Ändern und Entfernen (markiert) nur, solange die Übergabe offen ist.
--   · Lesen: alle Mitglieder mit Bereich „uebergabe“ (auch Melder und Leser); Schreiben ab Melder. Nichts wird gelöscht.
--   · Bereich (Menüpunkt und Bereichs-Einschränkung): uebergabe. Audit-Trail je Übergabe (Typ 'uebergabe').
-- VORAUSSETZUNG: Migrationen bis bildanleitung (AP 5c); stammdaten (shifts, org_timezone), auswahllisten, pruefen (workplaces), dateien.
-- =====================================================================================================

-- ---------- Bereich und Audit-Trail ----------
insert into public.app_areas (key, label, levels, sort_order, ignores_restriction, implied_by) values
  ('uebergabe', 'Schichtübergabe', array['host', 'admin', 'freigabe', 'bearbeiten', 'begrenzt', 'lesen'], 61, false, null)
on conflict (key) do update set label = excluded.label, levels = excluded.levels, sort_order = excluded.sort_order;

create or replace function public.audit_areas(p_entity text) returns text[]
language sql immutable as $$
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
    else array['verwaltung']
  end
$$;

-- ---------- Schicht zu einem Zeitpunkt (Firmen-Zeitzone, aktive Schichten, sonst Standardschichten) ----------
create or replace function public.org_shift_at(p_org uuid, p_ts timestamptz default now())
returns table (shift_day date, code text, name text)
language plpgsql stable security definer set search_path = public as $$
declare v_lt timestamp := p_ts at time zone coalesce(public.org_timezone(p_org), 'Europe/Vienna'); v_m int; r record;
begin
  v_m := extract(hour from v_lt)::int * 60 + extract(minute from v_lt)::int;
  for r in
    select x.code, x.name, x.start_min, x.end_min, x.sort_order from public.shifts x where x.org_id = p_org and x.active
    union all
    select v.code, v.name, v.start_min, v.end_min, v.o from (values ('frueh', 'Früh', 360, 840, 0), ('spaet', 'Spät', 840, 1320, 1), ('nacht', 'Nacht', 1320, 360, 2)) v(code, name, start_min, end_min, o)
     where not exists (select 1 from public.shifts x where x.org_id = p_org and x.active)
    order by 5, 3
  loop
    if (r.start_min < r.end_min and v_m >= r.start_min and v_m < r.end_min) or (r.start_min > r.end_min and (v_m >= r.start_min or v_m < r.end_min)) then
      shift_day := case when r.start_min > r.end_min and v_m < r.end_min then v_lt::date - 1 else v_lt::date end;
      code := r.code; name := r.name;
      return next; return;
    end if;
  end loop;
  -- Lücke (sollte durch die 24-h-Prüfung nicht vorkommen): erste Schicht
  select x.code, x.name into code, name from public.shifts x where x.org_id = p_org and x.active order by x.sort_order limit 1;
  shift_day := v_lt::date; code := coalesce(code, 'frueh'); name := coalesce(name, 'Früh');
  return next;
end $$;

-- ---------- Tabellen ----------
create table if not exists public.shift_handovers (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null,
  site_id            uuid references public.sites (id) on delete restrict,
  scope              text not null check (scope in ('arbeitsplatz', 'bereich')),
  workplace_id       uuid references public.workplaces (id) on delete restrict,
  area_key           text check (area_key is null or area_key ~ '^sfmBereiche:'),
  scope_name         text not null check (char_length(btrim(scope_name)) between 1 and 80),
  shift_day          date not null,
  shift_code         text not null check (char_length(shift_code) between 1 and 30),
  shift_name         text not null default '' check (char_length(shift_name) <= 30),
  status             text not null default 'offen' check (status in ('offen', 'uebergeben', 'uebernommen')),
  traffic            text not null default 'gruen' check (traffic in ('gruen', 'gelb', 'rot')),
  summary            text not null default '' check (char_length(summary) <= 1000),
  handed_by          text not null default '',
  handed_by_user_id  uuid,
  handed_at          timestamptz,
  taken_by           text not null default '',
  taken_by_user_id   uuid,
  taken_at           timestamptz,
  take_note          text not null default '' check (char_length(take_note) <= 500),
  alone              boolean not null default false,
  alone_reason       text not null default '' check (char_length(alone_reason) <= 300),
  created_at         timestamptz not null default now(),
  created_by         text not null default '',
  updated_at         timestamptz not null default now(),
  updated_by         text not null default '',
  constraint shift_handovers_scope_ref check ((scope = 'arbeitsplatz' and workplace_id is not null and area_key is null) or (scope = 'bereich' and area_key is not null and workplace_id is null)),
  constraint shift_handovers_alone check (not alone or char_length(btrim(alone_reason)) >= 10)
);
create unique index if not exists shift_handovers_uq on public.shift_handovers (org_id, scope, coalesce(workplace_id::text, area_key), shift_day, shift_code);
create index if not exists shift_handovers_org_idx on public.shift_handovers (org_id, shift_day desc);

create table if not exists public.shift_handover_items (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  handover_id   uuid not null references public.shift_handovers (id) on delete restrict,
  kind          text not null check (kind in ('stoerung', 'qualitaet', 'sicherheit', 'material', 'info', 'aufgabe')),
  text          text not null check (char_length(btrim(text)) between 2 and 500),
  photo_key     text check (photo_key is null or photo_key ~ '^[A-Za-z0-9:_.-]{1,120}$'),
  open          boolean not null default false,
  link_type     text not null default '' check (link_type in ('', 'defect', 'sfm', 'asset')),
  link_id       text not null default '' check (char_length(link_id) <= 60),
  link_label    text not null default '' check (char_length(link_label) <= 120),
  closed_at     timestamptz,
  closed_by     text not null default '',
  close_note    text not null default '' check (char_length(close_note) <= 500),
  removed       boolean not null default false,
  created_at    timestamptz not null default now(),
  created_by    text not null default '',
  updated_at    timestamptz not null default now(),
  updated_by    text not null default '',
  constraint shift_handover_items_link check ((link_type = '') = (link_id = ''))
);
create index if not exists shift_handover_items_ho_idx on public.shift_handover_items (handover_id);
create index if not exists shift_handover_items_open_idx on public.shift_handover_items (org_id) where open and closed_at is null and not removed;

-- ---------- Regeln ----------
create or replace function public.shift_handovers_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.qual_rpc() then raise exception 'Schichtübergaben nur über die vorgesehenen Funktionen' using errcode = '42501'; end if;
  if tg_op = 'UPDATE' then
    if (new.org_id, new.scope, new.workplace_id, new.area_key, new.shift_day, new.shift_code) is distinct from (old.org_id, old.scope, old.workplace_id, old.area_key, old.shift_day, old.shift_code) then
      raise exception 'Bereich und Schicht einer Übergabe sind fest' using errcode = '42501';
    end if;
    if old.status = 'uebernommen' then raise exception 'Übernommene Übergabe ist unveränderlich' using errcode = '42501'; end if;
  end if;
  return new;
end $$;

create or replace function public.shift_handover_items_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare h public.shift_handovers;
begin
  select * into h from public.shift_handovers where id = new.handover_id;
  if h.id is null or h.org_id <> new.org_id then raise exception 'Übergabe nicht gefunden' using errcode = '23503'; end if;
  if tg_op = 'INSERT' then
    if h.status <> 'offen' then raise exception 'Die Übergabe ist schon übergeben – neue Punkte gehören in die Übergabe der laufenden Schicht' using errcode = '42501'; end if;
    new.closed_at := null; new.closed_by := ''; new.close_note := ''; new.removed := false;
  else
    if (new.org_id, new.handover_id) is distinct from (old.org_id, old.handover_id) then raise exception 'Übergabe eines Punkts ist fest' using errcode = '42501'; end if;
    if old.removed then raise exception 'Punkt ist entfernt' using errcode = '42501'; end if;
    if not public.qual_rpc() then
      if (new.closed_at, new.closed_by, new.close_note) is distinct from (old.closed_at, old.closed_by, old.close_note) then
        raise exception 'Punkte schließen nur über die vorgesehene Funktion' using errcode = '42501';
      end if;
      if h.status <> 'offen' and (to_jsonb(new) - array['updated_at', 'updated_by']) is distinct from (to_jsonb(old) - array['updated_at', 'updated_by']) then
        raise exception 'Die Übergabe ist schon übergeben – Punkte sind gesperrt' using errcode = '42501';
      end if;
    end if;
  end if;
  if new.photo_key is not null and (tg_op = 'INSERT' or new.photo_key is distinct from old.photo_key)
     and not exists (select 1 from public.file_objects f where f.org_id = new.org_id and f.file_key = new.photo_key) then
    raise exception 'Foto nicht im Datei-Speicher' using errcode = '23503';
  end if;
  return new;
end $$;

drop trigger if exists aa_actor on public.shift_handovers;
create trigger aa_actor before insert or update on public.shift_handovers for each row execute function public.fach_actor();
drop trigger if exists ab_guard on public.shift_handovers;
create trigger ab_guard before insert or update on public.shift_handovers for each row execute function public.shift_handovers_guard();
drop trigger if exists zz_audit on public.shift_handovers;
create trigger zz_audit after insert or update on public.shift_handovers for each row execute function public.audit_row('uebergabe', 'scope_name');
drop trigger if exists aa_actor on public.shift_handover_items;
create trigger aa_actor before insert or update on public.shift_handover_items for each row execute function public.fach_actor();
drop trigger if exists ab_guard on public.shift_handover_items;
create trigger ab_guard before insert or update on public.shift_handover_items for each row execute function public.shift_handover_items_guard();

-- Audit-Trail der Punkte an der Übergabe (Typ 'uebergabe', ID = Übergabe)
create or replace function public.shift_handover_items_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_ref text; v_text text; v_ch jsonb := '{}';
begin
  select scope_name || ' · ' || shift_day || ' ' || shift_name into v_ref from public.shift_handovers where id = new.handover_id;
  if tg_op = 'INSERT' then
    v_text := 'Punkt (' || new.kind || case when new.open then ', offen für die nächste Schicht' else '' end || '): ' || left(new.text, 200);
    v_ch := jsonb_build_object('text', jsonb_build_object('new', new.text), 'kind', jsonb_build_object('new', new.kind), 'open', jsonb_build_object('new', new.open));
  elsif new.removed and not old.removed then v_text := 'Punkt entfernt: ' || left(old.text, 200);
  elsif new.closed_at is not null and old.closed_at is null then v_text := 'Punkt geschlossen: ' || left(new.text, 120) || ' – „' || left(new.close_note, 200) || '“';
  elsif (to_jsonb(new) - array['updated_at', 'updated_by']) is distinct from (to_jsonb(old) - array['updated_at', 'updated_by']) then
    v_text := 'Punkt geändert: ' || left(new.text, 200);
    select coalesce(jsonb_object_agg(k, jsonb_build_object('old', to_jsonb(old)->k, 'new', to_jsonb(new)->k)), '{}') into v_ch
      from unnest(array['kind', 'text', 'open', 'photo_key', 'link_type', 'link_id']) k where (to_jsonb(old)->k) is distinct from (to_jsonb(new)->k);
  else return new;
  end if;
  perform public.audit_append(new.org_id, null, 'uebergabe', new.handover_id::text, coalesce(v_ref, ''), case when tg_op = 'INSERT' then 'insert' else 'update' end,
    v_ch || jsonb_build_object('_t', 'shift_handover_items', '_id', new.id), v_text);
  return new;
end $$;
drop trigger if exists zz_audit on public.shift_handover_items;
create trigger zz_audit after insert or update on public.shift_handover_items for each row execute function public.shift_handover_items_audit();

-- ---------- RPCs ----------
create or replace function public.handover_open(p_org uuid, p_scope text, p_workplace uuid default null, p_area text default null)
returns public.shift_handovers language plpgsql security definer set search_path = public as $$
declare h public.shift_handovers; v_name text; s record; v_p text;
begin
  if not (public.can_report(p_org) and public.area_allowed(p_org, 'uebergabe')) then raise exception 'Schichtübergabe: keine Berechtigung' using errcode = '42501'; end if;
  if p_scope = 'arbeitsplatz' then
    select name into v_name from public.workplaces where id = p_workplace and org_id = p_org and active;
    if v_name is null then raise exception 'Arbeitsplatz nicht gefunden' using errcode = '23503'; end if;
    p_area := null;
  elsif p_scope = 'bereich' then
    select label into v_name from public.picklist_items where org_id = p_org and list_key = 'sfmBereiche' and item_key = p_area and active;
    if v_name is null then raise exception 'Shopfloor-Bereich nicht gefunden' using errcode = '23503'; end if;
    p_workplace := null;
  else raise exception 'Übergabe je Arbeitsplatz oder je Bereich' using errcode = '22023';
  end if;
  select * into s from public.org_shift_at(p_org, now());
  perform pg_advisory_xact_lock(hashtext('handover:' || p_org::text));
  select * into h from public.shift_handovers where org_id = p_org and scope = p_scope and coalesce(workplace_id::text, area_key) = coalesce(p_workplace::text, p_area)
     and shift_day = s.shift_day and shift_code = s.code;
  if h.id is not null then return h; end if;
  v_p := public.qual_begin();
  insert into public.shift_handovers (org_id, scope, workplace_id, area_key, scope_name, shift_day, shift_code, shift_name)
  values (p_org, p_scope, p_workplace, p_area, v_name, s.shift_day, s.code, s.name) returning * into h;
  perform public.qual_end(v_p);
  return h;
end $$;

create or replace function public.handover_submit(p_id uuid, p_traffic text, p_summary text default '')
returns public.shift_handovers language plpgsql security definer set search_path = public as $$
declare h public.shift_handovers; v_p text; v_sum text := left(btrim(coalesce(p_summary, '')), 1000);
begin
  select * into h from public.shift_handovers where id = p_id for update;
  if h.id is null or not (public.can_report(h.org_id) and public.area_allowed(h.org_id, 'uebergabe')) then raise exception 'Übergabe nicht gefunden' using errcode = '42501'; end if;
  if h.status <> 'offen' then raise exception 'Die Übergabe ist schon übergeben' using errcode = '23514'; end if;
  if p_traffic not in ('gruen', 'gelb', 'rot') then raise exception 'Ampel grün, gelb oder rot' using errcode = '22023'; end if;
  if p_traffic <> 'gruen' and char_length(v_sum) < 5 then raise exception 'Bei gelb oder rot bitte kurz zusammenfassen, was los ist' using errcode = '23514'; end if;
  v_p := public.qual_begin();
  update public.shift_handovers set status = 'uebergeben', traffic = p_traffic, summary = v_sum,
         handed_by = public.actor_name(h.org_id), handed_by_user_id = auth.uid(), handed_at = now() where id = h.id returning * into h;
  perform public.qual_end(v_p);
  return h;
end $$;

create or replace function public.handover_take(p_id uuid, p_note text default '', p_alone boolean default false, p_alone_reason text default '')
returns public.shift_handovers language plpgsql security definer set search_path = public as $$
declare h public.shift_handovers; v_p text; v_reason text := left(btrim(coalesce(p_alone_reason, '')), 300);
begin
  select * into h from public.shift_handovers where id = p_id for update;
  if h.id is null or not (public.can_report(h.org_id) and public.area_allowed(h.org_id, 'uebergabe')) then raise exception 'Übergabe nicht gefunden' using errcode = '42501'; end if;
  if h.status <> 'uebergeben' then raise exception 'Übernehmen geht erst nach der Übergabe (und nur einmal)' using errcode = '23514'; end if;
  if h.handed_by_user_id = auth.uid() then
    if not coalesce(p_alone, false) then raise exception 'Übernehmen muss eine andere Person – allein in der Schicht? Dann mit Begründung' using errcode = '23514'; end if;
    if char_length(v_reason) < 10 then raise exception 'Begründung, warum allein gearbeitet wird (mindestens 10 Zeichen)' using errcode = '23514'; end if;
  else
    p_alone := false; v_reason := '';
  end if;
  v_p := public.qual_begin();
  update public.shift_handovers set status = 'uebernommen', taken_by = public.actor_name(h.org_id), taken_by_user_id = auth.uid(), taken_at = now(),
         take_note = left(btrim(coalesce(p_note, '')), 500), alone = coalesce(p_alone, false), alone_reason = v_reason where id = h.id returning * into h;
  perform public.qual_end(v_p);
  return h;
end $$;

create or replace function public.handover_item_close(p_item uuid, p_note text)
returns public.shift_handover_items language plpgsql security definer set search_path = public as $$
declare x public.shift_handover_items; v_p text; v_note text := left(btrim(coalesce(p_note, '')), 500);
begin
  select * into x from public.shift_handover_items where id = p_item for update;
  if x.id is null or not (public.can_report(x.org_id) and public.area_allowed(x.org_id, 'uebergabe')) then raise exception 'Punkt nicht gefunden' using errcode = '42501'; end if;
  if x.removed or not x.open then raise exception 'Nur offene Punkte lassen sich schließen' using errcode = '23514'; end if;
  if x.closed_at is not null then raise exception 'Punkt ist schon geschlossen' using errcode = '23514'; end if;
  if char_length(v_note) < 3 then raise exception 'Kurz notieren, was erledigt wurde' using errcode = '23514'; end if;
  v_p := public.qual_begin();
  update public.shift_handover_items set closed_at = now(), closed_by = public.actor_name(x.org_id), close_note = v_note where id = x.id returning * into x;
  perform public.qual_end(v_p);
  return x;
end $$;

-- ---------- Row Level Security, Löschsperre, Härtung, Rechte ----------
alter table public.shift_handovers enable row level security;
alter table public.shift_handover_items enable row level security;
do $$
declare t text; f text;
begin
  foreach t in array array['shift_handovers', 'shift_handover_items'] loop
    execute format('drop policy if exists p_select on public.%I', t);
    execute format('create policy p_select on public.%I for select using (public.is_member(org_id) and public.area_allowed(org_id, ''uebergabe''))', t);
    execute format('drop policy if exists p_insert on public.%I', t);
    execute format('create policy p_insert on public.%I for insert with check (public.can_report(org_id) and public.area_allowed(org_id, ''uebergabe''))', t);
    execute format('drop policy if exists p_update on public.%I', t);
    execute format('create policy p_update on public.%I for update using (public.can_report(org_id) and public.area_allowed(org_id, ''uebergabe'')) with check (public.can_report(org_id) and public.area_allowed(org_id, ''uebergabe''))', t);
    execute format('drop trigger if exists %I on public.%I', t || '_no_delete', t);
    execute format('create trigger %I before delete on public.%I for each row execute function public.no_delete()', t || '_no_delete', t);
    perform public.core_harden(('public.' || t)::regclass);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on public.%I from anon', t); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('grant select, insert, update on public.%I to authenticated', t);
      execute format('revoke delete, truncate on public.%I from authenticated', t);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant select, insert, update on public.%I to service_role', t);
      execute format('revoke delete, truncate on public.%I from service_role', t);
    end if;
  end loop;
  foreach f in array array['public.handover_open(uuid, text, uuid, text)', 'public.handover_submit(uuid, text, text)', 'public.handover_take(uuid, text, boolean, text)',
                           'public.handover_item_close(uuid, text)', 'public.org_shift_at(uuid, timestamptz)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  foreach f in array array['public.shift_handovers_guard()', 'public.shift_handover_items_guard()', 'public.shift_handover_items_audit()'] loop
    execute format('revoke all on function %s from public', f);
  end loop;
end $$;
