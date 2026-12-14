-- =====================================================================================================
-- ALL I CAN · LPA-Durchführung (AP B2) · Supabase / PostgreSQL 15+
-- Layered Process Audit auf Basis freigegebener Checklisten (AP B1). Wiederholbar.
--   · lpa_runs: ein Durchgang (LPA-JJJJ-001) zu genau einer Version, Layer 1–4, optional Arbeitsplatz.
--   · lpa_answers: i. O. / n. i. O. / entfällt je Prüfpunkt, Messwert bzw. Text, Notiz, Foto, „sofort behoben“, Maßnahme.
--   · Schreiben nur per RPC (lpa_start, lpa_answer, lpa_finish, lpa_cancel, lpa_measure) ab „Begrenzt bearbeiten“ (Werker am Tablet);
--     nach dem Abschluss unveränderlich und mit SHA-256 versiegelt. Am Tablet zählt die per PIN angemeldete Person.
--   · measures: neuer Bezug „lpa“ (Phase „LPA“) – erscheint im Maßnahmen-Cockpit.
--   · Bereich: lpa. Audit-Trail je Durchgang (Typ 'lpa').
-- VORAUSSETZUNG: Migrationen bis checklisten (AP B1); uebergabe_werker (actor_person_emp), dateien (file_objects).
-- =====================================================================================================

-- ---------- Bereich und Audit-Trail ----------
insert into public.app_areas (key, label, levels, sort_order, ignores_restriction, implied_by) values
  ('lpa', 'LPA-Audits', array['host', 'admin', 'freigabe', 'bearbeiten', 'begrenzt', 'lesen'], 142, false, null)
on conflict (key) do update set label = excluded.label, levels = excluded.levels, sort_order = excluded.sort_order;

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
    else array['verwaltung']
  end
$$;

-- Wer LPA durchführt, braucht die freigegebenen LPA-Stände – ohne Zugriff auf den Editor
drop policy if exists p_select_lpa on public.checklist_versions;
create policy p_select_lpa on public.checklist_versions for select
  using (kind = 'lpa' and public.is_member(org_id) and public.area_allowed(org_id, 'lpa'));

-- ---------- Tabellen ----------
create table if not exists public.lpa_runs (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  nr             text not null,
  checklist_id   uuid not null references public.checklists (id) on delete restrict,
  version_id     uuid not null references public.checklist_versions (id) on delete restrict,
  title          text not null,
  layer          integer not null check (layer between 1 and 4),
  workplace_id   uuid references public.workplaces (id) on delete restrict,
  employee_id    uuid references public.employees (id) on delete restrict,
  device_id      uuid references public.shopfloor_devices (id) on delete restrict,
  by_user        uuid,
  by_name        text not null,
  started_at     timestamptz not null default now(),
  finished_at    timestamptz,
  status         text not null default 'offen' check (status in ('offen', 'abgeschlossen', 'abgebrochen')),
  ok_count       integer not null default 0,
  nok_count      integer not null default 0,
  na_count       integer not null default 0,
  cancel_reason  text not null default '' check (char_length(cancel_reason) <= 500),
  hash           text check (hash is null or hash ~ '^[0-9a-f]{64}$'),
  unique (org_id, nr),
  constraint lpa_runs_sealed check ((status = 'abgeschlossen') = (hash is not null)),
  constraint lpa_runs_finished check ((status = 'offen') = (finished_at is null))
);
create index if not exists lpa_runs_org_idx on public.lpa_runs (org_id, started_at desc);
create index if not exists lpa_runs_checklist_idx on public.lpa_runs (checklist_id);

create table if not exists public.lpa_answers (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  run_id       uuid not null references public.lpa_runs (id) on delete restrict,
  item_id      text not null check (item_id ~ '^[A-Za-z0-9_-]{1,40}$'),
  result       text not null check (result in ('ok', 'nok', 'na')),
  value        text not null default '' check (char_length(value) <= 500),
  note         text not null default '' check (char_length(note) <= 500),
  photo_key    text check (photo_key is null or photo_key ~ '^[A-Za-z0-9:_.-]{1,120}$'),
  fixed_now    boolean not null default false,
  measure_id   uuid references public.measures (id) on delete restrict,
  answered_by  text not null,
  answered_at  timestamptz not null default now(),
  unique (run_id, item_id)
);
create index if not exists lpa_answers_org_idx on public.lpa_answers (org_id, run_id);

-- ---------- Siegel ----------
create or replace function public.lpa_hash(p_run public.lpa_runs) returns text
language sql stable set search_path = public, pg_temp as $$
  select encode(sha256(convert_to(jsonb_build_array(p_run.org_id, p_run.nr, p_run.checklist_id, p_run.version_id, p_run.layer, p_run.workplace_id,
    p_run.employee_id, p_run.by_name, floor(extract(epoch from p_run.started_at))::bigint, floor(extract(epoch from p_run.finished_at))::bigint,
    coalesce((select jsonb_agg(jsonb_build_array(a.item_id, a.result, a.value, a.note, a.photo_key, a.fixed_now) order by a.item_id collate "C")
                from public.lpa_answers a where a.run_id = p_run.id), '[]'::jsonb))::text, 'UTF8')), 'hex')
$$;
create or replace function public.lpa_verify(p_run uuid) returns boolean
language sql stable set search_path = public, pg_temp as $$
  select coalesce((select r.hash = public.lpa_hash(r) from public.lpa_runs r where r.id = p_run), false)
$$;

-- Abgeschlossene und abgebrochene Durchgänge bleiben, wie sie sind (auch für den Betreiber); nur die Maßnahme darf nachträglich dazu
create or replace function public.lpa_runs_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if old.status <> 'offen' then raise exception 'Der Durchgang ist abgeschlossen und unveränderlich' using errcode = '42501'; end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.lpa_runs;
create trigger ab_guard before update on public.lpa_runs for each row execute function public.lpa_runs_guard();

create or replace function public.lpa_answers_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.lpa_runs r where r.id = new.run_id and r.status <> 'offen') then
    if tg_op = 'INSERT' or (to_jsonb(new) - 'measure_id') is distinct from (to_jsonb(old) - 'measure_id') or old.measure_id is not null then
      raise exception 'Der Durchgang ist abgeschlossen und unveränderlich' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.lpa_answers;
create trigger ab_guard before insert or update on public.lpa_answers for each row execute function public.lpa_answers_guard();

-- ---------- Maßnahmen: Bezug „lpa“ ----------
alter table public.measures drop constraint if exists measures_ref_type_check;
alter table public.measures add constraint measures_ref_type_check check (ref_type in ('8d', 'analysis', 'sfm', 'fmea', 'pareto', 'audit', 'lieferant', 'lpa', 'workshop'));
alter table public.measures drop constraint if exists measures_phase_check;
alter table public.measures add constraint measures_phase_check check (phase in ('D5', 'D7', 'Analyse', 'Shopfloor', 'FMEA', 'Pareto', 'Audit', 'Lieferant', 'LPA', 'Workshop'));
alter table public.measures drop constraint if exists measures_lpa_phase;
alter table public.measures add constraint measures_lpa_phase check ((ref_type = 'lpa') = (phase = 'LPA'));

create or replace function public.measures_lpa_ref() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.ref_type = 'lpa' and not exists (select 1 from public.lpa_runs r where r.org_id = new.org_id and r.id::text = new.ref_id) then
    raise exception 'Maßnahme: LPA-Durchgang unbekannt' using errcode = '23503';
  end if;
  return new;
end $$;
drop trigger if exists ac_lpa on public.measures;
create trigger ac_lpa before insert on public.measures for each row execute function public.measures_lpa_ref();

-- ---------- Hilfen ----------
-- Gehört der Durchgang der angemeldeten Person? Am geteilten Tablet zählt der per PIN angemeldete Werker.
create or replace function public.lpa_own(p_run public.lpa_runs) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select p_run.by_user = auth.uid() and p_run.employee_id is not distinct from public.actor_person_emp(p_run.org_id)
$$;

-- Offenen, eigenen Durchgang holen und sperren – sonst Fehler
create or replace function public.lpa_open_run(p_run uuid) returns public.lpa_runs
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.lpa_runs;
begin
  select * into r from public.lpa_runs where id = p_run for update;
  if r.id is null or not (public.can_report(r.org_id) and public.area_allowed(r.org_id, 'lpa')) then
    raise exception 'Durchgang nicht gefunden' using errcode = '42501';
  end if;
  if not public.lpa_own(r) then raise exception 'Diesen Durchgang führt eine andere Person' using errcode = '42501'; end if;
  if r.status <> 'offen' then raise exception 'Der Durchgang ist schon abgeschlossen' using errcode = '23514'; end if;
  return r;
end $$;

-- ---------- RPCs ----------
-- Startliste: aktive, freigegebene LPA-Checklisten – auch für Werker, die den Editor nicht sehen
create or replace function public.lpa_templates(p_org uuid)
returns table (checklist_id uuid, nr text, version_id uuid, workplace_id uuid)
language sql stable security definer set search_path = public, pg_temp as $$
  select c.id, c.nr, c.current_version_id, c.workplace_id from public.checklists c
   where c.org_id = p_org and c.kind = 'lpa' and c.active and c.current_version_id is not null
     and public.is_member(p_org) and public.area_allowed(p_org, 'lpa')
   order by c.nr
$$;

create or replace function public.lpa_start(p_checklist uuid, p_workplace uuid, p_layer integer)
returns public.lpa_runs language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.checklists; v public.checklist_versions; r public.lpa_runs; v_emp uuid; v_year int; v_place text := '';
begin
  select * into c from public.checklists where id = p_checklist;
  if c.id is not null and public.actor_device_id(c.org_id) is not null and public.actor_employee_id(c.org_id) is null then
    raise exception 'Bitte zuerst mit Personalnummer und PIN anmelden' using errcode = '42501';
  end if;
  if c.id is null or not (public.can_report(c.org_id) and public.area_allowed(c.org_id, 'lpa')) then
    raise exception 'LPA durchführen ab „Begrenzt bearbeiten“' using errcode = '42501';
  end if;
  if c.kind <> 'lpa' or not c.active or c.current_version_id is null then raise exception 'Keine freigegebene, aktive LPA-Checkliste' using errcode = '23514'; end if;
  if p_layer is null or p_layer not between 1 and 4 then raise exception 'Layer 1 bis 4' using errcode = '22023'; end if;
  if p_workplace is not null then
    select w.name into v_place from public.workplaces w where w.id = p_workplace and w.org_id = c.org_id;
    if v_place is null then raise exception 'Arbeitsplatz gehört nicht zu dieser Firma' using errcode = '23503'; end if;
  end if;
  select * into v from public.checklist_versions where id = c.current_version_id;
  if not exists (select 1 from jsonb_array_elements(v.items) x where x->'layers' @> to_jsonb(p_layer)) then
    raise exception 'Für Layer % gibt es keine Prüfpunkte', p_layer using errcode = '23514';
  end if;
  v_emp := public.actor_person_emp(c.org_id);
  -- derselbe angefangene Durchgang wird fortgesetzt statt doppelt angelegt
  perform pg_advisory_xact_lock(hashtextextended('lpa:' || c.org_id::text || auth.uid()::text, 0));
  select * into r from public.lpa_runs x where x.org_id = c.org_id and x.status = 'offen' and x.version_id = v.id and x.layer = p_layer
     and x.workplace_id is not distinct from p_workplace and x.by_user = auth.uid() and x.employee_id is not distinct from v_emp
   order by x.started_at desc limit 1;
  if r.id is not null then return r; end if;
  v_year := extract(year from now() at time zone public.org_timezone(c.org_id))::int;
  insert into public.lpa_runs (org_id, nr, checklist_id, version_id, title, layer, workplace_id, employee_id, device_id, by_user, by_name, started_at)
  values (c.org_id, 'LPA-' || v_year || '-' || lpad(public.next_number(c.org_id, 'lpa', v_year)::text, 3, '0'), c.id, v.id, v.title, p_layer, p_workplace,
          v_emp, public.actor_device_id(c.org_id), auth.uid(), public.actor_name(c.org_id), date_trunc('second', now()))
  returning * into r;
  perform public.audit_append(r.org_id, null, 'lpa', r.id::text, r.nr, 'insert',
    jsonb_build_object('layer', jsonb_build_object('new', p_layer), 'version', jsonb_build_object('new', v.version)),
    'LPA gestartet: ' || v.title || ' (Version ' || v.version || ', Layer ' || p_layer || case when v_place <> '' then ', ' || v_place else '' end || ')');
  return r;
end $$;

create or replace function public.lpa_answer(p_run uuid, p_item text, p_result text, p_value text default '', p_note text default '',
                                             p_photo text default null, p_fixed boolean default false)
returns public.lpa_answers language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.lpa_runs; a public.lpa_answers; i jsonb; v_result text := p_result; v_value text := left(btrim(coalesce(p_value, '')), 500);
        v_note text := btrim(coalesce(p_note, '')); v_num numeric;
begin
  r := public.lpa_open_run(p_run);
  select x into i from public.checklist_versions v, jsonb_array_elements(v.items) x
   where v.id = r.version_id and x->>'id' = p_item and x->'layers' @> to_jsonb(r.layer);
  if i is null then raise exception 'Prüfpunkt gehört nicht zu diesem Durchgang' using errcode = '23503'; end if;
  if v_result is null or v_result not in ('ok', 'nok', 'na') then raise exception 'Antwort i. O., n. i. O. oder entfällt' using errcode = '22023'; end if;
  if char_length(v_note) > 500 then raise exception 'Notiz höchstens 500 Zeichen' using errcode = '23514'; end if;
  if v_result = 'na' then v_value := '';
  elsif i->>'type' = 'zahl' then
    if v_value !~ '^-?[0-9]{1,12}([.,][0-9]{1,6})?$' then raise exception 'Bitte den Messwert als Zahl eingeben' using errcode = '22023'; end if;
    v_num := replace(v_value, ',', '.')::numeric;
    -- mit Grenzen entscheidet der Messwert, ohne Grenzen die Person
    if jsonb_typeof(i->'min') = 'number' or jsonb_typeof(i->'max') = 'number' then
      v_result := case when (jsonb_typeof(i->'min') = 'number' and v_num < (i->>'min')::numeric)
                         or (jsonb_typeof(i->'max') = 'number' and v_num > (i->>'max')::numeric) then 'nok' else 'ok' end;
    end if;
  elsif i->>'type' = 'text' and v_value = '' then raise exception 'Bitte den Text eingeben' using errcode = '23514';
  elsif i->>'type' = 'ok_nok' then v_value := '';
  end if;
  if p_photo is not null and not exists (select 1 from public.file_objects f where f.org_id = r.org_id and f.file_key = p_photo) then
    raise exception 'Foto wurde nicht hochgeladen' using errcode = '23503';
  end if;
  insert into public.lpa_answers as t (org_id, run_id, item_id, result, value, note, photo_key, fixed_now, answered_by, answered_at)
  values (r.org_id, r.id, p_item, v_result, v_value, v_note, p_photo, coalesce(p_fixed, false) and v_result = 'nok', public.actor_name(r.org_id), now())
  on conflict (run_id, item_id) do update set result = excluded.result, value = excluded.value, note = excluded.note, photo_key = excluded.photo_key,
    fixed_now = excluded.fixed_now, answered_by = excluded.answered_by, answered_at = excluded.answered_at
  returning * into a;
  perform public.audit_append(r.org_id, null, 'lpa', r.id::text, r.nr, 'update',
    jsonb_build_object('item', jsonb_build_object('new', p_item), 'result', jsonb_build_object('new', v_result), 'value', jsonb_build_object('new', v_value),
                       'note', jsonb_build_object('new', v_note), 'photo', jsonb_build_object('new', p_photo), 'fixed', jsonb_build_object('new', a.fixed_now)),
    '„' || left(i->>'text', 120) || '“: ' || case v_result when 'ok' then 'i. O.' when 'nok' then 'n. i. O.' else 'entfällt' end
      || case when v_value <> '' then ' – ' || left(v_value, 80) else '' end || case when v_note <> '' then ' – ' || left(v_note, 120) else '' end
      || case when a.fixed_now then ' (sofort behoben)' else '' end);
  return a;
end $$;

create or replace function public.lpa_finish(p_run uuid)
returns public.lpa_runs language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.lpa_runs; v_open int; v_ok int; v_nok int; v_na int;
begin
  r := public.lpa_open_run(p_run);
  select count(*) into v_open from public.checklist_versions v, jsonb_array_elements(v.items) x
   where v.id = r.version_id and x->'layers' @> to_jsonb(r.layer)
     and not exists (select 1 from public.lpa_answers a where a.run_id = r.id and a.item_id = x->>'id');
  if v_open > 0 then raise exception 'Noch % Prüfpunkt(e) offen', v_open using errcode = '23514'; end if;
  if exists (select 1 from public.lpa_answers a where a.run_id = r.id and a.result = 'nok' and char_length(a.note) < 3) then
    raise exception 'Bei „n. i. O.“ fehlt eine kurze Notiz' using errcode = '23514';
  end if;
  if exists (select 1 from public.lpa_answers a
               join public.checklist_versions v on v.id = r.version_id
               join lateral jsonb_array_elements(v.items) x on x->>'id' = a.item_id
              where a.run_id = r.id and a.result = 'nok' and a.photo_key is null and (x->>'photoOnNok')::boolean) then
    raise exception 'Zu einer Abweichung fehlt das verlangte Foto' using errcode = '23514';
  end if;
  select count(*) filter (where result = 'ok'), count(*) filter (where result = 'nok'), count(*) filter (where result = 'na')
    into v_ok, v_nok, v_na from public.lpa_answers where run_id = r.id;
  r.status := 'abgeschlossen'; r.finished_at := date_trunc('second', now()); r.ok_count := v_ok; r.nok_count := v_nok; r.na_count := v_na;
  r.hash := public.lpa_hash(r);
  update public.lpa_runs set status = r.status, finished_at = r.finished_at, ok_count = v_ok, nok_count = v_nok, na_count = v_na, hash = r.hash
   where id = r.id returning * into r;
  perform public.audit_append(r.org_id, null, 'lpa', r.id::text, r.nr, 'status',
    jsonb_build_object('status', jsonb_build_object('old', 'offen', 'new', r.status), 'hash', jsonb_build_object('new', r.hash)),
    'LPA abgeschlossen: ' || v_ok || ' i. O., ' || v_nok || ' n. i. O., ' || v_na || ' entfällt');
  return r;
end $$;

-- Abbrechen: die durchführende Person selbst, sonst ab „Bearbeiten & Freigeben“ (liegen gebliebene Durchgänge)
create or replace function public.lpa_cancel(p_run uuid, p_reason text)
returns public.lpa_runs language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.lpa_runs; v_reason text := left(btrim(coalesce(p_reason, '')), 500);
begin
  select * into r from public.lpa_runs where id = p_run for update;
  if r.id is null or not (public.can_report(r.org_id) and public.area_allowed(r.org_id, 'lpa') and (public.lpa_own(r) or public.can_approve(r.org_id))) then
    raise exception 'Durchgang nicht gefunden' using errcode = '42501';
  end if;
  if r.status <> 'offen' then raise exception 'Der Durchgang ist schon abgeschlossen' using errcode = '23514'; end if;
  if char_length(v_reason) < 3 then raise exception 'Begründung fehlt' using errcode = '23514'; end if;
  update public.lpa_runs set status = 'abgebrochen', finished_at = date_trunc('second', now()), cancel_reason = v_reason where id = r.id returning * into r;
  perform public.audit_append(r.org_id, null, 'lpa', r.id::text, r.nr, 'status',
    jsonb_build_object('status', jsonb_build_object('old', 'offen', 'new', 'abgebrochen')), 'LPA abgebrochen: ' || v_reason);
  return r;
end $$;

-- Maßnahme zu einer Abweichung (auch Werker ohne Schreibrecht im Cockpit)
create or replace function public.lpa_measure(p_run uuid, p_item text, p_title text, p_owner text default '', p_due date default null)
returns public.lpa_answers language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.lpa_runs; a public.lpa_answers; v_id uuid; v_title text := left(btrim(coalesce(p_title, '')), 300);
begin
  select * into r from public.lpa_runs where id = p_run for update;
  if r.id is null or not (public.can_report(r.org_id) and public.area_allowed(r.org_id, 'lpa') and (public.lpa_own(r) or public.can_edit(r.org_id))) then
    raise exception 'Durchgang nicht gefunden' using errcode = '42501';
  end if;
  if r.status = 'abgebrochen' then raise exception 'Der Durchgang wurde abgebrochen' using errcode = '23514'; end if;
  select * into a from public.lpa_answers where run_id = r.id and item_id = p_item for update;
  if a.id is null or a.result <> 'nok' then raise exception 'Maßnahmen gibt es nur zu Abweichungen' using errcode = '23514'; end if;
  if a.measure_id is not null then raise exception 'Zu diesem Punkt gibt es schon eine Maßnahme' using errcode = '23505'; end if;
  if char_length(v_title) < 3 then raise exception 'Bitte die Maßnahme beschreiben' using errcode = '23514'; end if;
  insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due)
  values (r.org_id, 'lpa', r.id::text, 'LPA', v_title, left(btrim(coalesce(p_owner, '')), 80), p_due) returning id into v_id;
  update public.lpa_answers set measure_id = v_id where id = a.id returning * into a;
  perform public.audit_append(r.org_id, null, 'lpa', r.id::text, r.nr, 'update',
    jsonb_build_object('item', jsonb_build_object('new', p_item), 'measure', jsonb_build_object('new', v_id)), 'Maßnahme angelegt: ' || v_title);
  return a;
end $$;

-- ---------- Tablets: LPA gehört zu den Bereichen eines Gerätekontos ----------
create or replace function public.device_register(p_org uuid, p_user uuid, p_name text, p_scope text default 'frei',
  p_workplace uuid default null, p_area text default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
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
  values (p_org, p_user, 'begrenzt', array['anlagen', 'dokumente', 'fehler', 'karten', 'lpa', 'pruefmittel', 'sfm', 'uebergabe'], 'Tablet', left(v_name, 60), 'device', '#64748b');
  insert into public.shopfloor_devices (org_id, user_id, name, scope, workplace_id, area_key, place_name, pair_code_hash, pair_expires_at, created_by, updated_by)
  values (p_org, p_user, v_name, p_scope, case when p_scope = 'arbeitsplatz' then p_workplace end, case when p_scope = 'bereich' then p_area end,
          v_place, public.device_code_hash(v_code), now() + interval '15 minutes', v_by, v_by)
  returning * into d;
  perform set_config('allican.device_op', '', true);
  perform public.audit_append(p_org, null, 'geraet', d.id::text, d.name, 'insert', null,
    'Tablet angelegt: ' || d.name || case when v_place <> '' then ' (' || v_place || ')' else '' end);
  return jsonb_build_object('id', d.id, 'code', v_code, 'expires_at', d.pair_expires_at);
end $$;
do $$
begin
  perform set_config('allican.device_op', 'on', true);
  update public.memberships set areas = areas || array['lpa'] where kind = 'device' and areas is not null and not ('lpa' = any (areas));
  perform set_config('allican.device_op', '', true);
end $$;

-- ---------- Row Level Security, Löschsperre, Härtung, Rechte ----------
alter table public.lpa_runs enable row level security;
alter table public.lpa_answers enable row level security;
-- ab „Bearbeiten“ und „Nur lesen“ alle Durchgänge; „Begrenzt bearbeiten“ nur die eigenen (am Tablet: des angemeldeten Werkers)
drop policy if exists p_select on public.lpa_runs;
create policy p_select on public.lpa_runs for select using (
  public.is_member(org_id) and public.area_allowed(org_id, 'lpa')
  and (public.can_edit(org_id) or public.org_level(org_id) = 'lesen' or (by_user = auth.uid() and employee_id is not distinct from public.actor_person_emp(org_id))));
drop policy if exists p_select on public.lpa_answers;
create policy p_select on public.lpa_answers for select using (exists (select 1 from public.lpa_runs r where r.id = run_id));

do $$
declare t text; f text;
begin
  foreach t in array array['lpa_runs', 'lpa_answers'] loop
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
  foreach f in array array['public.lpa_start(uuid, uuid, integer)', 'public.lpa_answer(uuid, text, text, text, text, text, boolean)', 'public.lpa_finish(uuid)',
                           'public.lpa_cancel(uuid, text)', 'public.lpa_measure(uuid, text, text, text, date)', 'public.lpa_verify(uuid)',
                           'public.lpa_hash(public.lpa_runs)', 'public.lpa_templates(uuid)', 'public.audit_areas(text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  foreach f in array array['public.lpa_runs_guard()', 'public.lpa_answers_guard()', 'public.measures_lpa_ref()', 'public.lpa_own(public.lpa_runs)', 'public.lpa_open_run(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;
