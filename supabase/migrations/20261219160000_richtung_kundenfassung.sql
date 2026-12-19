-- AP 5.1a: 8D-Richtungen (kunde | lieferant | intern) und versionierte Kundenfassung.
--   direction  = wem wir ein 8D schulden / wer betroffen ist. supplier_id = Verursacher (bleibt davon unabhängig, beide können gesetzt sein).
--   origin     = Spiegel für Pareto, FSK, Dashboard, Review, triage() (direction = 'kunde' <=> origin = 'reklamation'), nie getrennt änderbar.
--   NULL       = „nicht eingestuft“ (Altbestand). Automatisch nur: origin = 'reklamation' UND supplier_id IS NULL => kunde (Herkunft „altbestand“).
--   Kundenfassung: eigene Tabelle report_customer_views – ein Entwurf je 8D plus nummerierte, unveränderliche Freigaben (SHA-256). Das Kunden-PDF
--   liest nur diese Freigabe (feste Whitelist-Spalten + feste Kopfdaten), nie die internen D3–D8-Felder.
--   Freigegebene 8D bleiben in ihren Kernfeldern unangetastet (kein Trigger schreibt in sie).

-- ---------- 1. Fehlermeldungen: Richtung, Herkunft, Kunde ----------
alter table public.defects add column if not exists direction text check (direction is null or direction in ('kunde', 'lieferant', 'intern'));
alter table public.defects add column if not exists direction_source text not null default '' check (direction_source in ('', 'altbestand', 'erfasst', 'umgestuft'));
alter table public.defects add column if not exists direction_reason text not null default '' check (char_length(direction_reason) <= 500);
alter table public.defects add column if not exists customer text not null default '' check (char_length(customer) <= 200);
create index if not exists defects_direction_idx on public.defects (org_id, direction);
alter table public.analyses add column if not exists short_reason text not null default '' check (char_length(short_reason) <= 500);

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
    when 'zeugnis' then array['pruef', 'lieferanten'] when 'zeugnis_zeile' then array['pruef', 'lieferanten'] when 'zeugnis_vorgabe' then array['pruef', 'lieferanten']
    else array['verwaltung']
  end
$$;

create or replace function public.defects_direction_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.customer := btrim(coalesce(new.customer, ''));
  if tg_op = 'INSERT' then
    new.direction_source := 'erfasst'; new.direction_reason := '';
    if new.direction is null then      -- Server-Vorbelegung bei Neuanlage ohne Angabe (z. B. Prüfaufträge, Zeugnisse, Eskalation)
      new.direction := case when new.origin = 'reklamation' then 'kunde' when new.supplier_id is not null then 'lieferant' else 'intern' end;
    end if;
    new.origin := case when new.direction = 'kunde' then 'reklamation' else 'intern' end;
    if new.direction = 'lieferant' and new.supplier_id is null then raise exception 'Bei Richtung „Lieferant“ ist der Lieferant Pflicht' using errcode = '23514'; end if;
    return new;
  end if;
  if not public.qual_rpc() then new.direction_source := old.direction_source; new.direction_reason := old.direction_reason; end if;
  if new.direction is not distinct from old.direction then
    if new.origin is distinct from old.origin and not public.qual_rpc() then
      raise exception 'Die Herkunft folgt der Richtung – bitte die Richtung ändern' using errcode = '42501';
    end if;
    if new.direction = 'lieferant' and new.supplier_id is null and old.supplier_id is not null then
      raise exception 'Bei Richtung „Lieferant“ bleibt der Lieferant gesetzt' using errcode = '23514';
    end if;
  else
    if not public.qual_rpc() then
      if old.status = 'freigegeben' then
        raise exception 'Die Richtung eines abgeschlossenen Falls ändert sich nur über „Richtung nachträglich ändern“ mit Begründung' using errcode = '42501';
      end if;
      if new.direction is null then raise exception 'Die Richtung lässt sich nicht auf „nicht eingestuft“ zurücksetzen' using errcode = '23514'; end if;
      new.direction_source := case when old.direction is null then 'erfasst' else 'umgestuft' end;
    end if;
    if new.direction = 'lieferant' and new.supplier_id is null then raise exception 'Bei Richtung „Lieferant“ ist der Lieferant Pflicht' using errcode = '23514'; end if;
  end if;
  if new.direction is not null then new.origin := case when new.direction = 'kunde' then 'reklamation' else 'intern' end; end if;
  return new;
end $$;
drop trigger if exists ac_direction on public.defects;
create trigger ac_direction before insert or update on public.defects for each row execute function public.defects_direction_guard();

-- defects.supplier_id ist die Wahrheit; der Verweis am 8D folgt nur, solange der 8D nicht freigegeben ist (freigegebene 8D werden nie verändert)
create or replace function public.defects_supplier_sync() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_prev text;
begin
  if new.supplier_id is distinct from old.supplier_id then
    v_prev := public.qual_begin();
    update public.reports_8d set supplier_id = new.supplier_id where defect_id = new.id and status <> 'freigegeben' and supplier_id is distinct from new.supplier_id;
    perform public.qual_end(v_prev);
  end if;
  return new;
end $$;
drop trigger if exists zx_supplier_sync on public.defects;
create trigger zx_supplier_sync after update of supplier_id on public.defects for each row execute function public.defects_supplier_sync();

create or replace function public.reports_8d_supplier_default() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.supplier_id is null then
    select d.supplier_id into new.supplier_id from public.defects d where d.id = new.defect_id and d.org_id = new.org_id;
  end if;
  return new;
end $$;
drop trigger if exists ac_supplier_default on public.reports_8d;
create trigger ac_supplier_default before insert on public.reports_8d for each row execute function public.reports_8d_supplier_default();

-- ---------- 2. Richtung nachträglich setzen / ändern (mit Pflichtgrund bei abgeschlossenen Fällen) ----------
create or replace function public.defect_set_direction(p_defect uuid, p_direction text, p_reason text default '')
returns public.defects language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.defects; v_prev text; v_reason text := btrim(coalesce(p_reason, ''));
begin
  select * into d from public.defects where id = p_defect for update;
  if d.id is null or not public.can_edit(d.org_id) then raise exception 'Fehlermeldung nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if p_direction is null or p_direction not in ('kunde', 'lieferant', 'intern') then raise exception 'Unbekannte Richtung' using errcode = '22023'; end if;
  if d.direction is not distinct from p_direction then return d; end if;
  if d.status = 'freigegeben' and char_length(v_reason) < 15 then raise exception 'Bei einem abgeschlossenen Fall bitte begründen (mindestens 15 Zeichen)' using errcode = '23514'; end if;
  if p_direction = 'lieferant' and d.supplier_id is null then raise exception 'Bei Richtung „Lieferant“ ist der Lieferant Pflicht – bitte zuerst den Lieferanten wählen' using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  update public.defects set direction = p_direction, direction_source = case when d.direction is null then 'erfasst' else 'umgestuft' end, direction_reason = left(v_reason, 500)
   where id = d.id returning * into d;
  perform public.qual_end(v_prev);
  return d;
end $$;

create or replace function public.defect_set_direction_bulk(p_ids uuid[], p_direction text, p_reason text)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid; v_n int := 0;
begin
  if char_length(btrim(coalesce(p_reason, ''))) < 15 then raise exception 'Bitte begründen (mindestens 15 Zeichen)' using errcode = '23514'; end if;
  if coalesce(array_length(p_ids, 1), 0) = 0 or array_length(p_ids, 1) > 200 then raise exception 'Bitte 1 bis 200 Fälle wählen' using errcode = '22023'; end if;
  foreach v_id in array p_ids loop
    perform public.defect_set_direction(v_id, p_direction, p_reason);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- Backfill: nur der eindeutige Fall (Reklamation ohne Verursacher-Lieferant). Alles mit supplier_id bleibt „nicht eingestuft“ (Vorschlag in der App).
create or replace function public.defect_direction_backfill() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_prev text; v_n int := 0; v_c int;
begin
  v_prev := public.qual_begin();
  update public.defects set direction = 'kunde', direction_source = 'altbestand' where direction is null and origin = 'reklamation' and supplier_id is null;
  get diagnostics v_c = row_count; v_n := v_c;
  perform public.qual_end(v_prev);
  return v_n;
end $$;
select public.defect_direction_backfill();

-- ---------- 3. Abschluss je Richtung: Kunde ohne 8D nur mit Pflichtgrund (mind. 15 Zeichen) ----------
create or replace function public.defect_close_direct(p_defect uuid, p_action text, p_reason text)
returns public.defects language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.defects; v_prev text; v_min int;
begin
  select * into d from public.defects where id = p_defect for update;
  if d.id is null or not public.can_edit(d.org_id) then raise exception 'Fehlermeldung nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if d.status = 'freigegeben' then raise exception 'Meldung ist bereits abgeschlossen' using errcode = '23514'; end if;
  if exists (select 1 from public.analyses a where a.defect_id = d.id) then raise exception 'Zu dieser Meldung läuft eine Ursachenanalyse' using errcode = '23514'; end if;
  if char_length(btrim(coalesce(p_action, ''))) < 2 then raise exception 'Bitte die Maßnahme angeben' using errcode = '23514'; end if;
  v_min := case when d.direction = 'kunde' then 15 else 5 end;
  if char_length(btrim(coalesce(p_reason, ''))) < v_min then
    raise exception 'Bitte begründen (mind. % Zeichen)%', v_min, case when d.direction = 'kunde' then ' – bei einer Kundenreklamation ohne 8D besonders sorgfältig' else '' end using errcode = '23514';
  end if;
  v_prev := public.qual_begin();
  update public.defects set status = 'freigegeben',
         closure = jsonb_build_object('kind', 'sofort', 'action', btrim(p_action), 'reason', btrim(p_reason), 'by', public.actor_name(d.org_id), 'at', now())
   where id = d.id returning * into d;
  perform public.qual_end(v_prev);
  return d;
end $$;

create or replace function public.qual_short_sync(p_analysis uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.analyses; v_all boolean; v_next text; v_prev text;
begin
  select * into a from public.analyses where id = p_analysis;
  if a.id is null or a.short_closed_at is null then return; end if;
  select count(*) > 0 and coalesce(bool_and(m.done_at is not null), false) into v_all
    from public.measures m where m.org_id = a.org_id and m.ref_type = 'analysis' and m.ref_id = a.id::text and not m.removed;
  v_next := case when v_all then 'freigegeben' else 'in_pruefung' end;
  v_prev := public.qual_begin();
  update public.defects
     set status = v_next,
         closure = case when v_all then jsonb_build_object('kind', 'kurz', 'action', 'Ursache + Maßnahme',
                          'reason', case when a.short_reason <> '' then a.short_reason else 'Alle Maßnahmen aus ' || a.nr || ' erledigt' end,
                          'by', public.actor_name(a.org_id), 'at', now()) end
   where id = a.defect_id and status is distinct from v_next;
  perform public.qual_end(v_prev);
end $$;

create or replace function public.analysis_close_short(p_analysis uuid, p_reason text)
returns public.analyses language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.analyses; d public.defects; v_prev text; v_reason text := btrim(coalesce(p_reason, ''));
begin
  select * into a from public.analyses where id = p_analysis for update;
  if a.id is null or not public.can_edit(a.org_id) then raise exception 'Analyse nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  select * into d from public.defects where id = a.defect_id;
  if a.report_id is not null then raise exception 'Analyse ist bereits in einen 8D überführt' using errcode = '23514'; end if;
  if a.short_closed_at is not null then raise exception 'Kurzer Weg ist bereits abgeschlossen' using errcode = '23514'; end if;
  if char_length(btrim(a.root_cause)) < 3 then raise exception 'Bitte zuerst die Grundursache eintragen' using errcode = '23514'; end if;
  if d.direction = 'kunde' and char_length(v_reason) < 15 then
    raise exception 'Kundenreklamation ohne 8D: bitte begründen (mindestens 15 Zeichen)' using errcode = '23514';
  end if;
  if not exists (select 1 from public.measures m where m.org_id = a.org_id and m.ref_type = 'analysis' and m.ref_id = a.id::text and not m.removed) then
    raise exception 'Mindestens eine Maßnahme ist nötig' using errcode = '23514';
  end if;
  v_prev := public.qual_begin();
  update public.analyses set status = 'freigegeben', short_closed_by = public.actor_name(a.org_id), short_closed_at = now(), status_note = '', short_reason = left(v_reason, 500)
   where id = a.id returning * into a;
  perform public.qual_short_sync(a.id);
  perform public.qual_end(v_prev);
  return a;
end $$;
create or replace function public.analysis_close_short(p_analysis uuid)
returns public.analyses language sql security definer set search_path = public, pg_temp as $$
  select * from public.analysis_close_short(p_analysis, '')
$$;

-- ---------- 4. Kundenfassung ----------
create table if not exists public.report_customer_views (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null,
  report_id        uuid not null references public.reports_8d (id) on delete restrict,
  report_nr        text not null default '',
  version          integer check (version is null or version >= 1),
  status           text not null default 'entwurf' check (status in ('entwurf', 'freigegeben')),
  kind             text not null default 'zwischen' check (kind in ('zwischen', 'abschluss')),
  head             jsonb not null default '{}' check (jsonb_typeof(head) = 'object'),
  contact_function text not null default 'Qualitätsmanagement' check (char_length(contact_function) <= 100),
  contact_person   text not null default '' check (char_length(contact_person) <= 100),
  d2_problem       text not null default '' check (char_length(d2_problem) <= 4000),
  d3_containment   text not null default '' check (char_length(d3_containment) <= 4000),
  d4_cause         text not null default '' check (char_length(d4_cause) <= 4000),
  d5_actions       text not null default '' check (char_length(d5_actions) <= 4000),
  d6_effect        text not null default '' check (char_length(d6_effect) <= 4000),
  d7_prevention    text not null default '' check (char_length(d7_prevention) <= 4000),
  d8_closing       text not null default '' check (char_length(d8_closing) <= 4000),
  released_by      text not null default '',
  released_at      timestamptz,
  self_released    boolean not null default false,
  scan_hits        integer not null default 0,
  scan_ack         boolean not null default false,
  release_body     text not null default '',
  hash             text,
  created_at       timestamptz not null default now(),
  created_by       text not null default '',
  updated_at       timestamptz not null default now(),
  updated_by       text not null default '',
  constraint rcv_release_complete check ((status = 'freigegeben') = (hash is not null and version is not null and released_at is not null))
);
create unique index if not exists rcv_draft_uq on public.report_customer_views (report_id) where status = 'entwurf';
create unique index if not exists rcv_version_uq on public.report_customer_views (report_id, version) where version is not null;
create index if not exists rcv_org_idx on public.report_customer_views (org_id, report_id);

-- feste Kopfdaten (nie Freitext aus dem 8D): 8D-Nummer, Kunde, Artikel, Charge, Menge
create or replace function public.customer_view_head(p_report uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('nr', r.nr, 'customer', d.customer, 'article', d.article, 'batch', d.batch, 'qty', d.qty)
  from public.reports_8d r join public.defects d on d.id = r.defect_id where r.id = p_report
$$;

create or replace function public.cv_second_person(p_org uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.memberships m
    join public.organizations o on o.id = m.org_id and o.active
    join public.app_areas ar on ar.key = '8d'
    where m.org_id = p_org and m.active and m.kind = 'person' and m.level in ('host', 'admin', 'freigabe')
      and m.level = any (ar.levels)
      and (m.areas is null or ar.ignores_restriction or ar.key = any (m.areas) or (ar.implied_by is not null and ar.implied_by = any (m.areas)))
      and m.user_id is distinct from auth.uid())
$$;

create or replace function public.report_customer_views_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.reports_8d; d public.defects;
begin
  if tg_op = 'INSERT' then
    if not public.qual_rpc() and not public.is_operator() then raise exception 'Kundenfassung über „Kundenfassung beginnen“ anlegen (customer_view_start)' using errcode = '42501'; end if;
  else
    if (new.org_id, new.report_id, new.report_nr) is distinct from (old.org_id, old.report_id, old.report_nr) then
      raise exception 'Firma und 8D einer Kundenfassung sind fest' using errcode = '42501';
    end if;
    if old.status = 'freigegeben' then raise exception 'Eine freigegebene Kundenfassung ist unveränderlich – für Änderungen einen neuen Stand beginnen' using errcode = '42501'; end if;
    if not public.qual_rpc() and (new.status, new.version, new.kind, new.head, new.released_by, new.released_at, new.self_released, new.scan_hits, new.scan_ack, new.release_body, new.hash)
         is distinct from (old.status, old.version, old.kind, old.head, old.released_by, old.released_at, old.self_released, old.scan_hits, old.scan_ack, old.release_body, old.hash) then
      raise exception 'Status, Stand und Siegel ändern sich nur über customer_view_release' using errcode = '42501';
    end if;
  end if;
  select * into r from public.reports_8d where id = new.report_id;
  if r.id is null or r.org_id <> new.org_id then raise exception 'Der 8D gehört nicht zu dieser Firma' using errcode = '23503'; end if;
  select * into d from public.defects where id = r.defect_id;
  if d.direction is distinct from 'kunde' then raise exception 'Eine Kundenfassung gibt es nur bei Richtung „Kunde“' using errcode = '23514'; end if;
  new.report_nr := r.nr;
  new.contact_function := btrim(new.contact_function); new.contact_person := btrim(new.contact_person);
  if new.status = 'entwurf' then new.head := public.customer_view_head(new.report_id); end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.report_customer_views;
create trigger ab_guard before insert or update on public.report_customer_views for each row execute function public.report_customer_views_guard();
drop trigger if exists aa_actor on public.report_customer_views;
create trigger aa_actor before insert or update on public.report_customer_views for each row execute function public.fach_actor();
drop trigger if exists zz_audit on public.report_customer_views;
create trigger zz_audit after insert or update on public.report_customer_views for each row execute function public.audit_row('kundenfassung', 'report_nr');

-- Entwurf holen oder neu beginnen (der neue Entwurf startet mit dem Text des letzten freigegebenen Stands)
create or replace function public.customer_view_start(p_report uuid) returns public.report_customer_views
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.reports_8d; d public.defects; v public.report_customer_views; l public.report_customer_views; v_prev text;
begin
  select * into r from public.reports_8d where id = p_report;
  if r.id is null or not public.can_edit(r.org_id) then raise exception '8D nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  select * into d from public.defects where id = r.defect_id;
  if d.direction is distinct from 'kunde' then raise exception 'Eine Kundenfassung gibt es nur bei Richtung „Kunde“' using errcode = '23514'; end if;
  select * into v from public.report_customer_views where report_id = r.id and status = 'entwurf';
  if v.id is not null then return v; end if;
  select * into l from public.report_customer_views where report_id = r.id and status = 'freigegeben' order by version desc limit 1;
  v_prev := public.qual_begin();
  insert into public.report_customer_views (org_id, report_id, contact_function, contact_person, d2_problem, d3_containment, d4_cause, d5_actions, d6_effect, d7_prevention, d8_closing)
    values (r.org_id, r.id, coalesce(l.contact_function, 'Qualitätsmanagement'), coalesce(l.contact_person, ''), coalesce(l.d2_problem, ''), coalesce(l.d3_containment, ''), coalesce(l.d4_cause, ''),
            coalesce(l.d5_actions, ''), coalesce(l.d6_effect, ''), coalesce(l.d7_prevention, ''), coalesce(l.d8_closing, ''))
    returning * into v;
  perform public.qual_end(v_prev);
  return v;
end $$;

-- Warn-Scan (nur Hinweis, keine Garantie): Lieferantennamen aus dem Stamm, Beträge/Währungen, „Einkaufspreis“, „intern“. Gleiche Regeln wie customerViewLogic.ts.
create or replace function public.customer_view_scan(p_view uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v public.report_customer_views; t text; s record; m text[]; out jsonb := '[]'::jsonb; term text;
begin
  select * into v from public.report_customer_views where id = p_view;
  if v.id is null or not public.can_view_quality(v.org_id) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  t := concat_ws(E'\n', v.contact_function, v.contact_person, v.d2_problem, v.d3_containment, v.d4_cause, v.d5_actions, v.d6_effect, v.d7_prevention, v.d8_closing);
  for s in select name from public.suppliers where org_id = v.org_id and char_length(btrim(name)) >= 3 order by name loop
    if position(lower(btrim(s.name)) in lower(t)) > 0 then out := out || jsonb_build_array(jsonb_build_object('kind', 'lieferant', 'term', btrim(s.name))); end if;
  end loop;
  for term in select distinct lower(x[1]) from regexp_matches(t, '(€|\meur\M|\mchf\M|\musd\M)', 'gi') x order by 1 loop
    out := out || jsonb_build_array(jsonb_build_object('kind', 'betrag', 'term', case when term = '€' then '€' else upper(term) end));
  end loop;
  if t ~* 'einkaufspreis' then out := out || jsonb_build_array(jsonb_build_object('kind', 'begriff', 'term', 'Einkaufspreis')); end if;
  if t ~* '\mintern(e|en|er|es|em)?\M' then out := out || jsonb_build_array(jsonb_build_object('kind', 'begriff', 'term', 'intern')); end if;
  return out;
end $$;

create or replace function public.customer_view_body(p_view uuid, p_version integer, p_kind text, p_by text, p_at timestamptz, p_self boolean) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('report', v.report_nr, 'version', p_version, 'kind', p_kind, 'head', v.head,
    'contact', jsonb_build_object('function', v.contact_function, 'person', v.contact_person),
    'sections', jsonb_build_object('d2', v.d2_problem, 'd3', v.d3_containment, 'd4', v.d4_cause, 'd5', v.d5_actions, 'd6', v.d6_effect, 'd7', v.d7_prevention, 'd8', v.d8_closing),
    'by', p_by, 'at', to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), 'selfReleased', p_self)::text
  from public.report_customer_views v where v.id = p_view
$$;

create or replace function public.customer_view_release(p_view uuid, p_kind text, p_ack boolean default false) returns public.report_customer_views
language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.report_customer_views; v_by text; v_at timestamptz := now(); v_self boolean; v_ver integer; v_hits integer; v_body text; v_prev text;
begin
  select * into v from public.report_customer_views where id = p_view for update;
  if v.id is null or not public.can_approve(v.org_id) then raise exception 'Kundenfassungen freigeben darf nur, wer das Freigabe-Recht hat' using errcode = '42501'; end if;
  if v.status <> 'entwurf' then raise exception 'Diese Kundenfassung ist bereits freigegeben' using errcode = '23514'; end if;
  if p_kind is null or p_kind not in ('zwischen', 'abschluss') then raise exception 'Typ: Zwischenbericht oder Abschlussbericht' using errcode = '22023'; end if;
  if char_length(btrim(v.d2_problem)) < 10 then raise exception 'Bitte das Problem (D2) für den Kunden beschreiben' using errcode = '23514'; end if;
  if char_length(btrim(v.d3_containment)) < 5 then raise exception 'Bitte die Sofortmaßnahmen (D3) für den Kunden beschreiben' using errcode = '23514'; end if;
  if p_kind = 'abschluss' and (char_length(btrim(v.d4_cause)) < 5 or char_length(btrim(v.d5_actions)) < 5 or char_length(btrim(v.d8_closing)) < 5) then
    raise exception 'Ein Abschlussbericht braucht Ursache (D4), Abstellmaßnahmen (D5) und Abschluss (D8)' using errcode = '23514';
  end if;
  v_hits := jsonb_array_length(public.customer_view_scan(v.id));
  if v_hits > 0 and not coalesce(p_ack, false) then raise exception 'Der Warn-Scan hat % Hinweis(e) – bitte prüfen und bestätigen', v_hits using errcode = '23514'; end if;
  v_by := public.actor_name(v.org_id);
  v_self := public.audit_person_key(v_by) <> '' and public.audit_person_key(v_by) in (public.audit_person_key(v.created_by), public.audit_person_key(v.updated_by));
  if v_self and public.cv_second_person(v.org_id) then
    raise exception 'Vier-Augen-Prinzip: Diese Kundenfassung hat eine andere Person mit Freigabe-Recht freizugeben' using errcode = '42501';
  end if;
  select coalesce(max(version), 0) + 1 into v_ver from public.report_customer_views where report_id = v.report_id;
  v_body := public.customer_view_body(v.id, v_ver, p_kind, v_by, v_at, v_self);
  v_prev := public.qual_begin();
  update public.report_customer_views set status = 'freigegeben', version = v_ver, kind = p_kind, released_by = v_by, released_at = v_at, self_released = v_self,
         scan_hits = v_hits, scan_ack = coalesce(p_ack, false), release_body = v_body, hash = public.sha256_hex(v_body)
   where id = v.id returning * into v;
  perform public.qual_end(v_prev);
  perform public.audit_append(v.org_id, null, 'kundenfassung', v.id::text, v.report_nr, 'status',
    jsonb_build_object('status', jsonb_build_object('new', 'freigegeben'), 'version', jsonb_build_object('new', v.version), 'hash', jsonb_build_object('new', v.hash)),
    'Kundenfassung zu ' || v.report_nr || ' Stand ' || v.version || ' (' || case v.kind when 'abschluss' then 'Abschlussbericht' else 'Zwischenbericht' end || ') für Kunden freigegeben'
      || case when v_hits > 0 then ' – ' || v_hits || ' Hinweis(e) des Warn-Scans bestätigt' else '' end
      || case when v_self then ' (Selbstfreigabe: keine zweite Person mit Freigabe-Recht)' else '' end || ' · SHA-256 ' || left(v.hash, 16) || '…');
  return v;
end $$;

-- Genau die Daten, die ins Kunden-PDF dürfen (feste Schlüssel, nur aus der freigegebenen Fassung)
create or replace function public.customer_view_public(p_view uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v public.report_customer_views;
begin
  select * into v from public.report_customer_views where id = p_view;
  if v.id is null or not public.can_view_quality(v.org_id) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  return jsonb_build_object('report', v.report_nr, 'version', v.version, 'kind', v.kind, 'status', v.status, 'head', v.head,
    'contactFunction', v.contact_function, 'contactPerson', v.contact_person,
    'sections', jsonb_build_object('d2', v.d2_problem, 'd3', v.d3_containment, 'd4', v.d4_cause, 'd5', v.d5_actions, 'd6', v.d6_effect, 'd7', v.d7_prevention, 'd8', v.d8_closing),
    'releasedAt', v.released_at, 'hash', v.hash);
end $$;

create or replace function public.customer_view_verify(p_org uuid) returns table (id uuid, nr text, version integer, ok boolean)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.can_view_quality(p_org) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  return query
    select v.id, v.report_nr, v.version,
           v.hash = public.sha256_hex(v.release_body) and v.release_body = public.customer_view_body(v.id, v.version, v.kind, v.released_by, v.released_at, v.self_released)
    from public.report_customer_views v where v.org_id = p_org and v.hash is not null order by v.report_nr, v.version;
end $$;

-- ---------- 5. Sicherheit ----------
alter table public.report_customer_views enable row level security;
drop policy if exists rcv_select on public.report_customer_views;
create policy rcv_select on public.report_customer_views for select using (public.can_view_quality(org_id));
drop policy if exists rcv_update on public.report_customer_views;
create policy rcv_update on public.report_customer_views for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));
drop trigger if exists report_customer_views_no_delete on public.report_customer_views;
create trigger report_customer_views_no_delete before delete on public.report_customer_views for each row execute function public.no_delete();
select public.core_harden('public.report_customer_views'::regclass);

do $$
declare f text;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.report_customer_views from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on public.report_customer_views from authenticated;
    grant select on public.report_customer_views to authenticated;
    grant update (contact_function, contact_person, d2_problem, d3_containment, d4_cause, d5_actions, d6_effect, d7_prevention, d8_closing) on public.report_customer_views to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then revoke all on public.report_customer_views from service_role; grant select on public.report_customer_views to service_role; end if;
  foreach f in array array['public.defects_direction_guard()', 'public.defects_supplier_sync()', 'public.reports_8d_supplier_default()', 'public.report_customer_views_guard()',
                           'public.customer_view_head(uuid)', 'public.cv_second_person(uuid)', 'public.customer_view_body(uuid, integer, text, text, timestamptz, boolean)',
                           'public.defect_direction_backfill()', 'public.analysis_close_short(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  foreach f in array array['public.defect_set_direction(uuid, text, text)', 'public.defect_set_direction_bulk(uuid[], text, text)', 'public.customer_view_start(uuid)',
                           'public.customer_view_scan(uuid)', 'public.customer_view_release(uuid, text, boolean)', 'public.customer_view_public(uuid)',
                           'public.customer_view_verify(uuid)', 'public.analysis_close_short(uuid, text)', 'public.defect_close_direct(uuid, text, text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
  -- 1-Argument-Fassung des kurzen Wegs bleibt für bestehende Aufrufer erreichbar (Kunde wird dort abgewiesen)
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'grant execute on function public.analysis_close_short(uuid) to authenticated'; end if;
end $$;
