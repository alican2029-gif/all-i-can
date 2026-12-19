-- Paket 5.1b: Lieferanten-8D einfordern und nachverfolgen (aufbauend auf 5.1a, Migration 20261219160000).
--   supplier_8d_requests  eine Anforderung je Fall und Lieferant (Verursacher = defects.supplier_id; geht auch bei Richtung „Kunde“), Runde, Termin,
--                         Status angefordert → eingegangen → nachbesserung → akzeptiert (oder storniert mit Pflichtgrund ab 15 Zeichen).
--   supplier_8d_events    append-only Verlauf: Antworten werden von der QS HAND-erfasst (Originaltext, Datei über file_objects) – kein externer Zugang,
--                         keine externen Funktionen, kein Außenfeld (channel nur „intern“ oder „lieferant_erfasst“).
-- Statuswechsel nur über die Funktionen s8d_request_*; Akzeptieren nur mit Freigabe-Recht (Vier-Augen wie bei Kundenfassung/Zeugnis, Selbstfreigabe
-- nur wenn keine zweite Person existiert). Nie löschen. Die Lieferantennote (Scorecard) bleibt unverändert.
-- Bereits eingespielte Migrationen bleiben unangetastet; audit_areas() wird (wie in jeder Migration) vollständig neu gesetzt.

-- ---------- 1. Audit-Bereiche ----------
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
    when 'kundenfassung' then array['8d']
    when 'lieferant_8d' then array['8d', 'lieferanten']
    when 'zeugnis' then array['pruef', 'lieferanten'] when 'zeugnis_zeile' then array['pruef', 'lieferanten'] when 'zeugnis_vorgabe' then array['pruef', 'lieferanten']
    else array['verwaltung']
  end
$$;

-- ---------- 2. Tabellen ----------
create table if not exists public.supplier_8d_requests (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  defect_id     uuid not null references public.defects (id) on delete restrict,
  defect_nr     text not null default '',
  report_id     uuid references public.reports_8d (id) on delete restrict,
  supplier_id   uuid not null references public.suppliers (id) on delete restrict,
  round         integer not null default 1 check (round >= 1),
  status        text not null default 'angefordert' check (status in ('angefordert', 'eingegangen', 'nachbesserung', 'akzeptiert', 'storniert')),
  requested_at  timestamptz not null default now(),
  response_due  date not null,
  received_at   timestamptz,
  accepted_by   text not null default '',
  accepted_at   timestamptz,
  self_released boolean not null default false,
  cancel_reason text not null default '' check (char_length(cancel_reason) <= 500),
  note          text not null default '' check (char_length(note) <= 1000),
  requested_by  text not null default '',
  created_at    timestamptz not null default now(),
  created_by    text not null default '',
  updated_at    timestamptz not null default now(),
  updated_by    text not null default '',
  constraint s8d_accept_ck check ((status = 'akzeptiert') = (accepted_at is not null)),
  constraint s8d_cancel_ck check (status <> 'storniert' or char_length(btrim(cancel_reason)) >= 15)
);
create unique index if not exists s8d_req_active_uq on public.supplier_8d_requests (defect_id, supplier_id) where status <> 'storniert';
create index if not exists s8d_req_org_idx on public.supplier_8d_requests (org_id, supplier_id, status);
create index if not exists s8d_req_due_idx on public.supplier_8d_requests (org_id, response_due) where status in ('angefordert', 'nachbesserung');

create table if not exists public.supplier_8d_events (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  request_id  uuid not null references public.supplier_8d_requests (id) on delete restrict,
  defect_id   uuid not null,
  defect_nr   text not null default '',
  supplier_id uuid not null,
  round       integer not null default 1,
  kind        text not null check (kind in ('angefordert', 'antwort', 'nachbesserung', 'akzeptiert', 'storniert', 'termin', 'notiz')),
  channel     text not null check (channel in ('intern', 'lieferant_erfasst')),
  body        text not null default '' check (char_length(body) <= 4000),
  event_date  date,
  file_key    text not null default '' check (file_key = '' or file_key ~ '^[A-Za-z0-9:_.-]{1,120}$'),
  file_sha256 text not null default '' check (file_sha256 = '' or file_sha256 ~ '^[0-9a-f]{64}$'),
  file_name   text not null default '' check (char_length(file_name) <= 200),
  by_name     text not null default '',
  created_at  timestamptz not null default now()
);
create index if not exists s8d_ev_req_idx on public.supplier_8d_events (request_id, created_at);
create index if not exists s8d_ev_org_idx on public.supplier_8d_events (org_id, supplier_id);

-- ---------- 3. Wächter ----------
create or replace function public.supplier_8d_requests_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.defects; ok boolean;
begin
  if not public.qual_rpc() and not public.is_operator() then
    raise exception 'Lieferanten-8D nur über die Funktionen s8d_request_* ändern' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' then
    if (new.org_id, new.defect_id, new.supplier_id, new.requested_at, new.requested_by) is distinct from (old.org_id, old.defect_id, old.supplier_id, old.requested_at, old.requested_by) then
      raise exception 'Firma, Fall und Lieferant einer Anforderung sind fest' using errcode = '42501';
    end if;
    if old.status in ('akzeptiert', 'storniert') then raise exception 'Eine akzeptierte oder stornierte Anforderung ist unveränderlich' using errcode = '42501'; end if;
    ok := new.status = old.status
       or (old.status in ('angefordert', 'nachbesserung') and new.status = 'eingegangen')
       or (old.status = 'eingegangen' and new.status in ('nachbesserung', 'akzeptiert'))
       or (new.status = 'storniert');
    if not ok then raise exception 'Statuswechsel % → % ist nicht vorgesehen', old.status, new.status using errcode = '23514'; end if;
    if new.round < old.round or new.round > old.round + 1 then raise exception 'Die Runde zählt nur um 1 weiter' using errcode = '23514'; end if;
  end if;
  select * into d from public.defects where id = new.defect_id;
  if d.id is null or d.org_id <> new.org_id then raise exception 'Der Fall gehört nicht zu dieser Firma' using errcode = '23503'; end if;
  if tg_op = 'INSERT' and d.supplier_id is distinct from new.supplier_id then
    raise exception 'Die Anforderung geht an den Verursacher des Falls – bitte zuerst den Lieferanten am Fall wählen' using errcode = '23514';
  end if;
  new.defect_nr := d.nr;
  new.report_id := (select r.id from public.reports_8d r where r.defect_id = d.id order by r.created_at desc limit 1);
  new.note := btrim(coalesce(new.note, ''));
  return new;
end $$;
drop trigger if exists ab_guard on public.supplier_8d_requests;
create trigger ab_guard before insert or update on public.supplier_8d_requests for each row execute function public.supplier_8d_requests_guard();
drop trigger if exists ac_supplier on public.supplier_8d_requests;
create trigger ac_supplier before insert or update on public.supplier_8d_requests for each row execute function public.supplier_ref_guard();
drop trigger if exists aa_actor on public.supplier_8d_requests;
create trigger aa_actor before insert or update on public.supplier_8d_requests for each row execute function public.fach_actor();
drop trigger if exists zz_audit on public.supplier_8d_requests;
create trigger zz_audit after insert or update on public.supplier_8d_requests for each row execute function public.audit_row('lieferant_8d', 'defect_nr');

create or replace function public.supplier_8d_events_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' then raise exception 'Der Verlauf ist unveränderlich (nur anhängen)' using errcode = '42501'; end if;
  if not public.qual_rpc() and not public.is_operator() then raise exception 'Verlauf nur über die Funktionen s8d_request_* ergänzen' using errcode = '42501'; end if;
  if new.file_key <> '' and not exists (select 1 from public.file_objects f where f.org_id = new.org_id and f.file_key = new.file_key and f.sha256 = new.file_sha256) then
    raise exception 'Die Datei liegt nicht im Speicher – bitte erneut hochladen' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.supplier_8d_events;
create trigger ab_guard before insert or update on public.supplier_8d_events for each row execute function public.supplier_8d_events_guard();
drop trigger if exists aa_by_name on public.supplier_8d_events;
create trigger aa_by_name before insert on public.supplier_8d_events for each row execute function public.fach_by_name();
drop trigger if exists zz_audit on public.supplier_8d_events;
create trigger zz_audit after insert on public.supplier_8d_events for each row execute function public.audit_row('lieferant_8d', 'defect_nr');

-- ---------- 4. Funktionen ----------
create or replace function public.s8d_log(p_req public.supplier_8d_requests, p_kind text, p_channel text, p_body text, p_date date default null,
                                          p_key text default '', p_sha text default '', p_name text default '') returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.supplier_8d_events (org_id, request_id, defect_id, defect_nr, supplier_id, round, kind, channel, body, event_date, file_key, file_sha256, file_name)
  values (p_req.org_id, p_req.id, p_req.defect_id, p_req.defect_nr, p_req.supplier_id, p_req.round, p_kind, p_channel, left(coalesce(p_body, ''), 4000), p_date,
          coalesce(p_key, ''), coalesce(p_sha, ''), left(coalesce(p_name, ''), 200));
end $$;

create or replace function public.s8d_request_create(p_defect uuid, p_due date, p_note text default '') returns public.supplier_8d_requests
language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.defects; r public.supplier_8d_requests; v_prev text;
begin
  select * into d from public.defects where id = p_defect;
  if d.id is null or not public.can_edit(d.org_id) then raise exception 'Fall nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if d.supplier_id is null then raise exception 'Bitte zuerst den Verursacher (Lieferant) am Fall wählen' using errcode = '23514'; end if;
  if p_due is null or p_due < current_date then raise exception 'Bitte einen Antworttermin in der Zukunft (oder heute) setzen' using errcode = '23514'; end if;
  if exists (select 1 from public.supplier_8d_requests where defect_id = d.id and supplier_id = d.supplier_id and status <> 'storniert') then
    raise exception 'Für diesen Fall und Lieferanten läuft bereits eine 8D-Anforderung' using errcode = '23505';
  end if;
  v_prev := public.qual_begin();
  insert into public.supplier_8d_requests (org_id, defect_id, supplier_id, response_due, note, requested_by)
    values (d.org_id, d.id, d.supplier_id, p_due, coalesce(p_note, ''), public.actor_name(d.org_id)) returning * into r;
  perform public.s8d_log(r, 'angefordert', 'intern', 'Lieferanten-8D angefordert, Antwort bis ' || to_char(p_due, 'DD.MM.YYYY') || case when btrim(coalesce(p_note, '')) <> '' then ' – ' || btrim(p_note) else '' end, p_due);
  perform public.qual_end(v_prev);
  return r;
end $$;

-- Antwort des Lieferanten erfassen (von Hand, im Originaltext; optional mit Datei). Danach Status „eingegangen“.
create or replace function public.s8d_request_receive(p_request uuid, p_text text, p_received date default null, p_file_key text default '', p_file_sha text default '', p_file_name text default '')
returns public.supplier_8d_requests
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.supplier_8d_requests; v_prev text; v_date date := coalesce(p_received, current_date);
begin
  select * into r from public.supplier_8d_requests where id = p_request for update;
  if r.id is null or not public.can_edit(r.org_id) then raise exception 'Anforderung nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if r.status not in ('angefordert', 'nachbesserung') then raise exception 'Eine Antwort erfassen geht nur bei „angefordert“ oder „nachbesserung“' using errcode = '23514'; end if;
  if char_length(btrim(coalesce(p_text, ''))) < 5 and coalesce(p_file_key, '') = '' then raise exception 'Bitte den Originaltext der Antwort einfügen oder die Datei anhängen' using errcode = '23514'; end if;
  if v_date > current_date then raise exception 'Das Eingangsdatum liegt in der Zukunft' using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  update public.supplier_8d_requests set status = 'eingegangen', received_at = v_date::timestamptz where id = r.id returning * into r;
  perform public.s8d_log(r, 'antwort', 'lieferant_erfasst', btrim(coalesce(p_text, '')), v_date, p_file_key, p_file_sha, p_file_name);
  perform public.qual_end(v_prev);
  return r;
end $$;

create or replace function public.s8d_request_note(p_request uuid, p_text text) returns public.supplier_8d_requests
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.supplier_8d_requests; v_prev text;
begin
  select * into r from public.supplier_8d_requests where id = p_request;
  if r.id is null or not public.can_edit(r.org_id) then raise exception 'Anforderung nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if r.status in ('akzeptiert', 'storniert') then raise exception 'Die Anforderung ist abgeschlossen' using errcode = '23514'; end if;
  if char_length(btrim(coalesce(p_text, ''))) < 3 then raise exception 'Bitte eine Notiz eingeben' using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  perform public.s8d_log(r, 'notiz', 'intern', btrim(p_text));
  perform public.qual_end(v_prev);
  return r;
end $$;

create or replace function public.s8d_request_set_due(p_request uuid, p_due date) returns public.supplier_8d_requests
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.supplier_8d_requests; v_prev text; v_old date;
begin
  select * into r from public.supplier_8d_requests where id = p_request for update;
  if r.id is null or not public.can_edit(r.org_id) then raise exception 'Anforderung nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if r.status not in ('angefordert', 'nachbesserung') then raise exception 'Der Termin lässt sich nur ändern, solange eine Antwort aussteht' using errcode = '23514'; end if;
  if p_due is null then raise exception 'Bitte einen Termin angeben' using errcode = '23514'; end if;
  v_old := r.response_due;
  v_prev := public.qual_begin();
  update public.supplier_8d_requests set response_due = p_due where id = r.id returning * into r;
  perform public.s8d_log(r, 'termin', 'intern', 'Antworttermin von ' || to_char(v_old, 'DD.MM.YYYY') || ' auf ' || to_char(p_due, 'DD.MM.YYYY') || ' geändert', p_due);
  perform public.qual_end(v_prev);
  return r;
end $$;

-- Nachbesserung verlangen: nächste Runde mit neuem Termin
create or replace function public.s8d_request_rework(p_request uuid, p_due date, p_text text) returns public.supplier_8d_requests
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.supplier_8d_requests; v_prev text;
begin
  select * into r from public.supplier_8d_requests where id = p_request for update;
  if r.id is null or not public.can_edit(r.org_id) then raise exception 'Anforderung nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if r.status <> 'eingegangen' then raise exception 'Nachbesserung gibt es nur zu einer eingegangenen Antwort' using errcode = '23514'; end if;
  if char_length(btrim(coalesce(p_text, ''))) < 10 then raise exception 'Bitte beschreiben, was nachzubessern ist (mindestens 10 Zeichen)' using errcode = '23514'; end if;
  if p_due is null or p_due < current_date then raise exception 'Bitte einen neuen Antworttermin setzen' using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  update public.supplier_8d_requests set status = 'nachbesserung', round = r.round + 1, response_due = p_due, received_at = null where id = r.id returning * into r;
  perform public.s8d_log(r, 'nachbesserung', 'intern', btrim(p_text), p_due);
  perform public.qual_end(v_prev);
  return r;
end $$;

-- Akzeptieren: nur mit Freigabe-Recht; wer die Antwort erfasst hat, nimmt sie nur ohne zweite Person selbst ab (Selbstfreigabe wird dauerhaft markiert)
create or replace function public.s8d_request_accept(p_request uuid, p_text text default '') returns public.supplier_8d_requests
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.supplier_8d_requests; v_prev text; v_by text; v_self boolean; v_rec text;
begin
  select * into r from public.supplier_8d_requests where id = p_request for update;
  if r.id is null or not public.can_approve(r.org_id) then raise exception 'Akzeptieren darf nur, wer das Freigabe-Recht hat' using errcode = '42501'; end if;
  if r.status <> 'eingegangen' then raise exception 'Akzeptiert werden kann nur eine eingegangene Antwort' using errcode = '23514'; end if;
  v_by := public.actor_name(r.org_id);
  select e.by_name into v_rec from public.supplier_8d_events e where e.request_id = r.id and e.kind = 'antwort' order by e.created_at desc, e.id desc limit 1;
  v_self := public.audit_person_key(v_by) <> '' and public.audit_person_key(v_by) in (public.audit_person_key(v_rec), public.audit_person_key(r.requested_by));
  if v_self and public.cv_second_person(r.org_id) then
    raise exception 'Vier-Augen-Prinzip: Die Antwort hat eine andere Person mit Freigabe-Recht zu akzeptieren' using errcode = '42501';
  end if;
  v_prev := public.qual_begin();
  update public.supplier_8d_requests set status = 'akzeptiert', accepted_by = v_by, accepted_at = now(), self_released = v_self where id = r.id returning * into r;
  perform public.s8d_log(r, 'akzeptiert', 'intern', 'Antwort akzeptiert' || case when v_self then ' (Selbstfreigabe: keine zweite Person mit Freigabe-Recht)' else '' end
                                                  || case when btrim(coalesce(p_text, '')) <> '' then ' – ' || btrim(p_text) else '' end);
  perform public.qual_end(v_prev);
  return r;
end $$;

create or replace function public.s8d_request_cancel(p_request uuid, p_reason text) returns public.supplier_8d_requests
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.supplier_8d_requests; v_prev text;
begin
  select * into r from public.supplier_8d_requests where id = p_request for update;
  if r.id is null or not public.can_edit(r.org_id) then raise exception 'Anforderung nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if r.status in ('akzeptiert', 'storniert') then raise exception 'Die Anforderung ist bereits abgeschlossen' using errcode = '23514'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 15 then raise exception 'Bitte die Stornierung begründen (mindestens 15 Zeichen)' using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  update public.supplier_8d_requests set status = 'storniert', cancel_reason = btrim(p_reason) where id = r.id returning * into r;
  perform public.s8d_log(r, 'storniert', 'intern', btrim(p_reason));
  perform public.qual_end(v_prev);
  return r;
end $$;

-- Lieferantennummer fest, sobald auch eine 8D-Anforderung auf den Lieferanten zeigt
create or replace function public.supplier_used(p_id uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.inspection_orders where supplier_id = p_id) or exists (select 1 from public.protocols where supplier_id = p_id)
      or exists (select 1 from public.reports_8d where supplier_id = p_id) or exists (select 1 from public.risks where supplier_id = p_id)
      or exists (select 1 from public.defects where supplier_id = p_id) or exists (select 1 from public.audits where supplier_id = p_id)
      or exists (select 1 from public.supplier_8d_requests where supplier_id = p_id)
$$;

-- ---------- 5. Sicherheit ----------
alter table public.supplier_8d_requests enable row level security;
drop policy if exists s8d_req_select on public.supplier_8d_requests;
create policy s8d_req_select on public.supplier_8d_requests for select using (public.can_view_quality(org_id));
alter table public.supplier_8d_events enable row level security;
drop policy if exists s8d_ev_select on public.supplier_8d_events;
create policy s8d_ev_select on public.supplier_8d_events for select using (public.can_view_quality(org_id));
drop trigger if exists supplier_8d_requests_no_delete on public.supplier_8d_requests;
create trigger supplier_8d_requests_no_delete before delete on public.supplier_8d_requests for each row execute function public.no_delete();
drop trigger if exists supplier_8d_events_no_delete on public.supplier_8d_events;
create trigger supplier_8d_events_no_delete before delete on public.supplier_8d_events for each row execute function public.no_delete();
select public.core_harden('public.supplier_8d_requests'::regclass);
select public.core_harden('public.supplier_8d_events'::regclass);

do $$
declare f text; t text;
begin
  foreach t in array array['public.supplier_8d_requests', 'public.supplier_8d_events'] loop
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on %s from anon', t); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on %s from authenticated', t); execute format('grant select on %s to authenticated', t); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('revoke all on %s from service_role', t); execute format('grant select on %s to service_role', t); end if;
  end loop;
  foreach f in array array['public.supplier_8d_requests_guard()', 'public.supplier_8d_events_guard()',
                           'public.s8d_log(public.supplier_8d_requests, text, text, text, date, text, text, text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  foreach f in array array['public.s8d_request_create(uuid, date, text)', 'public.s8d_request_receive(uuid, text, date, text, text, text)', 'public.s8d_request_note(uuid, text)',
                           'public.s8d_request_set_due(uuid, date)', 'public.s8d_request_rework(uuid, date, text)', 'public.s8d_request_accept(uuid, text)',
                           'public.s8d_request_cancel(uuid, text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
  execute 'revoke all on function public.supplier_used(uuid) from public';
end $$;
