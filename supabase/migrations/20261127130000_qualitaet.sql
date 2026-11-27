-- =====================================================================================================
-- ALL I CAN · Qualitätskreislauf (AP 1, Teilschritt 1e) · Supabase / PostgreSQL 15+
-- Fehlermeldungen (inkl. Fotos), 5-Why/Ishikawa, 8D-Reports, gemeinsame Maßnahmen-Tabelle, Shopfloor-OPL und -Meetings.
-- Läuft nach allen Migrationen aus 1a–1d. Wiederholbar.
--
--   · Bereichs-Schalter im Frontend: massnahmen (measures), fehler (defects, defect_photos, analyses, reports_8d),
--     shopfloor (sfm_points, sfm_meetings). Innerhalb von „fehler“ echte Fremdschlüssel (Meldung → Analyse → 8D).
--     Verweise über einen Bereich hinaus sind Text ohne Fremdschlüssel (measures.ref_id, sfm_points.defect_id / analysis_id /
--     measure_id) – die Bereiche sind einzeln umschaltbar; Rückbau in 1k möglich.
--   · Nummern vom Server je Jahr in der Zeitzone der Firma: F-, A-, 8D-, OP-, SFM-<Jahr>-<NNN> (auch bei gleichzeitigem Anlegen eindeutig).
--   · Name der handelnden Person setzt der Server (fach_actor, actor_name): created_by/updated_by, Melder einer Fehlermeldung,
--     Freigabe des 8D, Moderation, kurzer Weg. Werte aus dem Frontend werden überschrieben.
--   · Fotos der Fehlermeldungen: komprimiertes Bild als data-URL in defect_photos; Größe und SHA-256 rechnet der Server aus den
--     Bilddaten. Auf jedem Gerät sichtbar. In 1j ziehen die Bilder in Storage um.
--   · Abläufe über mehrere Zeilen als RPC (ganz oder gar nicht): defect_close_direct / _reopen, analysis_start,
--     analysis_close_short / _reopen_short, report_create, report_set_status, sfm_close / _reopen, sfm_discuss,
--     sfm_meeting_close, sfm_escalate, sfm_push_lang. Status, Abschluss und Freigabe sind nur über diese RPCs änderbar.
--   · Gesperrt: freigegebener 8D (Aufheben nur mit Freigabe-Recht und Grund), Analyse nach Freigabe des 8D bzw. nach dem kurzen Weg,
--     abgeschlossenes Meeting, geschlossener OPL-Punkt (Wiederöffnen über RPC). Gelöscht wird nichts: Fotos, Maßnahmen und
--     Ishikawa-Ursachen werden als entfernt markiert.
--   · Rechte (RLS) wie in der App: Melder („Begrenzt“) legen Meldungen an, sehen und ergänzen nur die eigenen, solange sie offen sind;
--     im Shopfloor bringen sie Punkte ein und haken die eigene Sofortmaßnahme ab. Analyse, 8D, Maßnahmen ab Bearbeiter,
--     8D-Freigabe nur mit Freigabe-Recht. Den Audit-Trail einer Fehlermeldung sehen Melder nur für eigene Meldungen.
--   · Risiko-Maßnahmen und Beschlüsse der Managementbewertung bleiben in risk_measures / review_decisions (1d);
--     die Ansicht capa_all liefert alle Maßnahmen zusammen.
-- VORAUSSETZUNG: Migrationen core … fachdaten_cloud (1a–1d). Danach: Migration fehlersammelkarte (Auswertung auf defects).
-- =====================================================================================================

-- =====================================================================================================
-- 0. Hilfen
-- =====================================================================================================
-- RPC-Klammer: Status/Abschluss/Freigabe dürfen nur innerhalb der RPCs dieser Migration geändert werden
create or replace function public.qual_rpc() returns boolean language sql stable as $$
  select coalesce(current_setting('allican.qual', true), '') = 'on'
$$;
create or replace function public.qual_begin() returns text language plpgsql as $$
declare v_prev text := coalesce(current_setting('allican.qual', true), '');
begin perform set_config('allican.qual', 'on', true); return v_prev; end $$;
create or replace function public.qual_end(p_prev text) returns void language plpgsql as $$
begin perform set_config('allican.qual', coalesce(p_prev, ''), true); end $$;

-- Rolle der App aus der Stufe (Role in src/types.ts): begrenzt = Melder
create or replace function public.app_role_of(p_level text) returns text language sql immutable as $$
  select case p_level when 'begrenzt' then 'melder' when 'lesen' then 'leser' when 'bearbeiten' then 'bearbeiter' else 'leitung' end
$$;
-- Qualitätsdaten (Analysen, 8D) sehen alle außer Meldern; Fehlermeldungen sehen Melder nur, wenn sie sie selbst angelegt haben
create or replace function public.can_view_quality(p_org uuid) returns boolean language sql stable as $$
  select coalesce(public.org_level(p_org) in ('host', 'admin', 'freigabe', 'bearbeiten', 'lesen'), false)
$$;
-- Personen über den Namen vor der Klammer vergleichen (wie personKey in src/lib/dokLogic.ts)
create or replace function public.person_key(p text) returns text language sql immutable as $$
  select lower(btrim(split_part(coalesce(p, ''), '(', 1)))
$$;

-- =====================================================================================================
-- 1. Tabellen
-- =====================================================================================================
create table if not exists public.defects (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null,
  nr                  text not null default '',                                  -- F-2026-001 (Server)
  reporter            text not null default '',                                  -- Name (Server)
  reporter_role       text not null default 'leitung' check (reporter_role in ('melder', 'bearbeiter', 'leitung', 'leser')),
  reported_by         uuid,                                                      -- Benutzer (Server) – Melder sehen nur eigene
  article             text not null default '',
  article_ref         jsonb,                                                     -- Verweis in den Artikelstamm (ArticleRef)
  batch               text not null default '',
  error_type          text not null check (char_length(btrim(error_type)) >= 1),
  error_type_id       text,                                                      -- feste ID aus der Auswahlliste 'fehlerarten'
  location            text not null default '',
  location_id         text,                                                      -- feste ID aus der Auswahlliste 'fehlerorte'
  blocked             boolean,
  qty                 integer check (qty is null or qty >= 0),
  description         text not null default '',
  status              text not null default 'offen' check (status in ('offen', 'in_arbeit', 'in_pruefung', 'freigegeben')),
  closure             jsonb,                                                     -- {kind sofort|kurz, action, reason, by, at}
  status_note         text not null default '',                                  -- Grund des letzten Wiederöffnens
  origin              text not null default 'intern' check (origin in ('intern', 'reklamation')),
  product_group       text not null default '',
  delivery_date       date,
  fehlerbild          text not null default '',
  settlement          text not null default '' check (settlement in ('', 'kulanz', 'verrechnet')),
  fehlerbild_proposal text not null default '',
  created_at          timestamptz not null default now(),
  created_by          text not null default '',
  updated_at          timestamptz not null default now(),
  updated_by          text not null default '',
  unique (org_id, nr)
);

create table if not exists public.defect_photos (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  defect_id   uuid not null references public.defects (id) on delete restrict,
  data_url    text not null check (left(data_url, 30) ~ '^data:image/(jpeg|png|webp);base64,' and octet_length(data_url) <= 1200000),
  mime        text not null default 'image/jpeg',
  size_bytes  integer not null default 0,                                        -- Server, aus den Bilddaten
  sha256      text not null default '',                                          -- Server, aus den Bilddaten
  sort_order  smallint not null default 0,
  active      boolean not null default true,                                     -- entfernt = false (nichts wird gelöscht)
  created_at  timestamptz not null default now(),
  created_by  text not null default '',
  updated_at  timestamptz not null default now(),
  updated_by  text not null default ''
);
create index if not exists defect_photos_defect_idx on public.defect_photos (defect_id) where active;

create table if not exists public.analyses (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null,
  nr               text not null default '',                                     -- A-2026-001 (Server)
  defect_id        uuid not null references public.defects (id) on delete restrict,
  problem          text not null default '',
  whys             jsonb not null default '["", "", "", "", ""]' check (jsonb_typeof(whys) = 'array' and jsonb_array_length(whys) = 5),
  root_cause       text not null default '',
  -- {Mensch: [{id, text, likely, side, eval, evidence, owner, due, removed}], Maschine: […], …} – Ursachen werden nie gelöscht
  ishikawa         jsonb not null default '{"Mensch": [], "Maschine": [], "Methode": [], "Material": [], "Mitwelt": [], "Messung": [], "Management": []}'
                   check (jsonb_typeof(ishikawa) = 'object'),
  status           text not null default 'offen' check (status in ('offen', 'in_arbeit', 'in_pruefung', 'freigegeben')),
  report_id        uuid,                                                         -- → reports_8d (Fremdschlüssel unten)
  short_closed_by  text,
  short_closed_at  timestamptz,
  status_note      text not null default '',                                     -- Grund, wenn der kurze Weg aufgehoben wurde
  created_at       timestamptz not null default now(),
  created_by       text not null default '',
  updated_at       timestamptz not null default now(),
  updated_by       text not null default '',
  unique (org_id, nr),
  unique (defect_id)
);

create table if not exists public.reports_8d (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null,
  nr              text not null default '',                                      -- 8D-2026-001 (Server)
  defect_id       uuid not null references public.defects (id) on delete restrict,
  analysis_id     uuid not null references public.analyses (id) on delete restrict,
  status          text not null default 'in_arbeit' check (status in ('offen', 'in_arbeit', 'in_pruefung', 'freigegeben')),
  status_note     text not null default '',                                      -- Grund des letzten Statuswechsels (z. B. „Freigabe aufgehoben“)
  title           text not null default '',
  supplier        text not null default '',
  sponsor         text not null default '',
  start_date      date,
  d1_leader       text not null default '',
  d1_team         text not null default '',
  d1_partner      text not null default '',
  d2_problem      text not null default '',
  d2_gap          text not null default '',
  is_not          jsonb not null default '{}' check (jsonb_typeof(is_not) = 'object'),
  d3_containment  text not null default '',
  d3_customer     text not null default '',
  d3_effect       text not null default '',
  d3_risk         text not null default '',
  d4_root_cause   text not null default '',
  d4_tun          text not null default '',
  d4_sua          text not null default '',
  d4_sun          text not null default '',
  decision        jsonb not null default '{}' check (jsonb_typeof(decision) = 'object'),
  d6_method       text not null default '',
  d6_result       text not null default '' check (d6_result in ('', 'wirksam', 'nicht_wirksam', 'offen')),
  d6_date         date,
  d6_lifted       boolean not null default false,
  d7_text         text not null default '',
  d7_checks       jsonb not null default '{}' check (jsonb_typeof(d7_checks) = 'object'),
  d8_text         text not null default '',
  d8_date         date,
  d8_understood   boolean not null default false,
  d8_effective    boolean not null default false,
  d8_comment      text not null default '',
  review_partner  text not null default '',
  effort          jsonb not null default '[]' check (jsonb_typeof(effort) = 'array'),
  fmea_skip       text,
  approved_by     text,
  approved_at     timestamptz,
  created_at      timestamptz not null default now(),
  created_by      text not null default '',
  updated_at      timestamptz not null default now(),
  updated_by      text not null default '',
  unique (org_id, nr),
  unique (analysis_id),
  constraint approval_complete check ((status = 'freigegeben') = (approved_at is not null))
);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'analyses_report_fk') then
    alter table public.analyses add constraint analyses_report_fk foreign key (report_id) references public.reports_8d (id) on delete restrict;
  end if;
end $$;

-- Eine Tabelle für alle Maßnahmen außer Risiko/Bewertung (die bleiben in risk_measures / review_decisions, Ansicht capa_all)
create table if not exists public.measures (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  ref_type    text not null check (ref_type in ('8d', 'analysis', 'sfm', 'fmea', 'pareto', 'audit')),
  ref_id      text not null check (char_length(ref_id) between 1 and 100),    -- id des Bezugs als Text (Bereiche einzeln umschaltbar)
  phase       text not null check (phase in ('D5', 'D7', 'Analyse', 'Shopfloor', 'FMEA', 'Pareto', 'Audit')),
  title       text not null check (char_length(btrim(title)) >= 2),
  owner       text not null default '',
  due         date,
  done_at     timestamptz,                                                     -- Server-Zeitpunkt
  removed     boolean not null default false,                                  -- statt Löschen (z. B. im 8D-Entwurf entfernt)
  created_at  timestamptz not null default now(),
  created_by  text not null default '',
  updated_at  timestamptz not null default now(),
  updated_by  text not null default ''
);
create index if not exists measures_ref_idx on public.measures (org_id, ref_type, ref_id);
create index if not exists measures_open_idx on public.measures (org_id, due) where done_at is null and not removed;

create table if not exists public.sfm_points (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null,
  nr               text not null default '',                                     -- OP-2026-001 (Server)
  raised_by        text not null default '',                                     -- wer den Punkt eingebracht hat (leer = Server-Name)
  raised_by_user   uuid,                                                         -- angemeldete Person beim Anlegen (Server)
  area             text not null default '',
  cat              text not null check (cat in ('S', 'Q', 'L', 'K', 'P', 'A')),
  prio             text not null default 'B' check (prio in ('A', 'B', 'C')),
  title            text not null check (char_length(btrim(title)) >= 3),
  description      text not null default '',
  article          text not null default '',
  article_ref      jsonb,
  defect_id        text,                                                         -- Fehlermeldung (Bereich „fehler“)
  analysis_id      text,                                                         -- Eskalation in die Ursachenanalyse
  sofort           text not null default '',
  sofort_owner     text not null default '',
  sofort_due       date,
  sofort_done      boolean not null default false,
  lang             text not null default '',
  lang_owner       text not null default '',
  lang_due         date,
  measure_id       text,                                                         -- Langfristmaßnahme (Bereich „massnahmen“)
  lang_not_needed  text not null default '',
  closed_at        timestamptz,
  close_note       text not null default '',
  meetings         uuid[] not null default '{}',
  created_at       timestamptz not null default now(),
  created_by       text not null default '',
  updated_at       timestamptz not null default now(),
  updated_by       text not null default '',
  unique (org_id, nr)
);

create table if not exists public.sfm_meetings (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  nr          text not null default '',                                        -- SFM-2026-001 (Server)
  started_at  timestamptz not null default now(),
  closed_at   timestamptz,
  moderator   text not null default '',                                        -- Server
  teams       text[] not null default '{}',
  notes       text not null default '',
  discussed   jsonb not null default '[]' check (jsonb_typeof(discussed) = 'array'),  -- [{pointId, nr, title, decision, at}]
  summary     jsonb,                                                           -- {open, overdue, newPoints, closed} beim Abschluss
  hash        text,                                                            -- SHA-256 beim Abschluss (Server)
  created_at  timestamptz not null default now(),
  created_by  text not null default '',
  updated_at  timestamptz not null default now(),
  updated_by  text not null default '',
  unique (org_id, nr),
  constraint close_complete check ((closed_at is null) = (hash is null))
);

-- =====================================================================================================
-- 2. Nummern vom Server: <Präfix>-<Jahr>-<NNN>, Jahr in der Zeitzone der Firma
--    Leere Nummer → nächste aus org_counters (mindestens höchste vorhandene des Jahres + 1).
--    Eigene Nummer im Format (nur Bearbeiter+ bzw. Betreiber, z. B. Demo-Daten) → Zähler mitziehen; sonst wird überschrieben.
-- =====================================================================================================
create or replace function public.qual_number() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_prefix text := tg_argv[0]; v_key text := tg_argv[1]; v_year int; v_max int; v_n int; v_given int; v_given_year int;
begin
  if coalesce(btrim(new.nr), '') ~ ('^' || v_prefix || '-\d{4}-\d{1,9}$') and (public.can_edit(new.org_id) or public.is_operator()) then
    v_given_year := (substring(new.nr from '^' || v_prefix || '-(\d{4})-'))::int;
    v_given := (substring(new.nr from '-(\d{1,9})$'))::int;
    perform pg_advisory_xact_lock(hashtext('qual_number:' || new.org_id::text || ':' || v_key || ':' || v_given_year));
    insert into public.org_counters as c (org_id, counter_key, year, value) values (new.org_id, v_key, v_given_year, v_given)
    on conflict (org_id, counter_key, year) do update set value = greatest(c.value, excluded.value), updated_at = now();
    return new;
  end if;
  v_year := extract(year from public.org_today(new.org_id))::int;
  perform pg_advisory_xact_lock(hashtext('qual_number:' || new.org_id::text || ':' || v_key || ':' || v_year));
  execute format('select coalesce(max((substring(nr from %L))::int), 0) from public.%I where org_id = $1',
                 '^' || v_prefix || '-' || v_year || '-(\d{1,9})$', tg_table_name) into v_max using new.org_id;
  insert into public.org_counters as c (org_id, counter_key, year, value) values (new.org_id, v_key, v_year, v_max + 1)
  on conflict (org_id, counter_key, year) do update set value = greatest(c.value + 1, v_max + 1), updated_at = now()
  returning c.value into v_n;
  new.nr := v_prefix || '-' || v_year || '-' || lpad(v_n::text, 3, '0');
  return new;
end $$;
drop trigger if exists aa_number on public.defects;      create trigger aa_number before insert on public.defects      for each row execute function public.qual_number('F', 'defect');
drop trigger if exists aa_number on public.analyses;     create trigger aa_number before insert on public.analyses     for each row execute function public.qual_number('A', 'analysis');
drop trigger if exists aa_number on public.reports_8d;   create trigger aa_number before insert on public.reports_8d   for each row execute function public.qual_number('8D', 'report');
drop trigger if exists aa_number on public.sfm_points;   create trigger aa_number before insert on public.sfm_points   for each row execute function public.qual_number('OP', 'sfm');
drop trigger if exists aa_number on public.sfm_meetings; create trigger aa_number before insert on public.sfm_meetings for each row execute function public.qual_number('SFM', 'sfm_meeting');

-- Name der handelnden Person (created_by / updated_by) wie in 1d
do $$
declare t text;
begin
  foreach t in array array['defects', 'defect_photos', 'analyses', 'reports_8d', 'measures', 'sfm_points', 'sfm_meetings'] loop
    execute format('drop trigger if exists aa_actor on public.%I', t);
    execute format('create trigger aa_actor before insert or update on public.%I for each row execute function public.fach_actor()', t);
  end loop;
end $$;

-- =====================================================================================================
-- 3. Regeln je Tabelle (gelten auch für direktes Schreiben)
-- =====================================================================================================
-- ---------- Fehlermeldungen ----------
create or replace function public.defects_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.reported_by := auth.uid();
    if not public.is_operator() then
      new.reporter := public.actor_name(new.org_id);
      new.reporter_role := public.app_role_of(public.org_level(new.org_id));
      new.status := 'offen'; new.closure := null; new.status_note := '';
    end if;
    return new;
  end if;
  if (new.nr, new.org_id, new.reported_by, new.reporter, new.reporter_role) is distinct from (old.nr, old.org_id, old.reported_by, old.reporter, old.reporter_role) then
    raise exception 'Nummer, Firma und Melder einer Fehlermeldung sind fest' using errcode = '42501';
  end if;
  if not public.qual_rpc() and (new.status, new.closure, new.status_note) is distinct from (old.status, old.closure, old.status_note) then
    raise exception 'Status und Abschluss ändern sich nur über Analyse, 8D oder „Sofort erledigt“' using errcode = '42501';
  end if;
  if not public.qual_rpc() and not public.can_edit(new.org_id) and not public.is_operator()
     and (old.reported_by is distinct from auth.uid() or old.status <> 'offen') then
    raise exception 'Melder ergänzen nur eigene, noch offene Meldungen' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.defects;
create trigger ab_guard before insert or update on public.defects for each row execute function public.defects_guard();

-- ---------- Fotos: Größe und SHA-256 vom Server, max. 5 aktive je Meldung, nur entfernen (active = false) ----------
create or replace function public.defect_photos_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare d public.defects; v_bytes bytea;
begin
  select * into d from public.defects where id = new.defect_id;
  if d.id is null or d.org_id <> new.org_id then raise exception 'Fehlermeldung gehört nicht zu dieser Firma'; end if;
  if not (public.can_edit(d.org_id) or public.is_operator()
          or (public.can_report(d.org_id) and d.reported_by = auth.uid() and d.status = 'offen')) then
    raise exception 'Fotos ergänzen Melder nur bei eigenen, noch offenen Meldungen' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    begin
      v_bytes := decode(split_part(new.data_url, ',', 2), 'base64');
    exception when others then raise exception 'Foto ist kein gültiges Bild (base64)' using errcode = '22023';
    end;
    if octet_length(v_bytes) < 100 then raise exception 'Foto ist leer oder beschädigt' using errcode = '22023'; end if;
    new.mime := substring(new.data_url from '^data:(image/[a-z]+);base64,');
    new.size_bytes := octet_length(v_bytes);
    new.sha256 := encode(sha256(v_bytes), 'hex');
    new.active := true;
    if (select count(*) from public.defect_photos p where p.defect_id = new.defect_id and p.active) >= 5 then
      raise exception 'Höchstens 5 Fotos je Meldung' using errcode = '23514';
    end if;
    return new;
  end if;
  if (to_jsonb(new) - array['active', 'sort_order', 'updated_at', 'updated_by']) is distinct from (to_jsonb(old) - array['active', 'sort_order', 'updated_at', 'updated_by'])
     or (new.active and not old.active) then
    raise exception 'Fotos sind unveränderlich – nur entfernen ist möglich' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.defect_photos;
create trigger ab_guard before insert or update on public.defect_photos for each row execute function public.defect_photos_guard();

-- Fotos im Audit-Trail der Meldung: nur Prüfsumme und Größe, nie die Bilddaten
create or replace function public.defect_photos_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_nr text := (select nr from public.defects where id = new.defect_id);
begin
  if tg_op = 'INSERT' then
    perform public.audit_append(new.org_id, null, 'defect', new.defect_id::text, v_nr, 'update',
      jsonb_build_object('photo', jsonb_build_object('new', jsonb_build_object('id', new.id, 'sha256', new.sha256, 'size', new.size_bytes))),
      'Foto hinzugefügt (SHA-256 ' || left(new.sha256, 16) || '…, ' || round(new.size_bytes / 1024.0) || ' KB)');
  elsif old.active and not new.active then
    perform public.audit_append(new.org_id, null, 'defect', new.defect_id::text, v_nr, 'update',
      jsonb_build_object('photo', jsonb_build_object('old', jsonb_build_object('id', new.id, 'sha256', new.sha256))),
      'Foto entfernt (SHA-256 ' || left(new.sha256, 16) || '…)');
  end if;
  return new;
end $$;
drop trigger if exists zz_audit on public.defect_photos;
create trigger zz_audit after insert or update on public.defect_photos for each row execute function public.defect_photos_audit();

-- ---------- Analysen ----------
create or replace function public.analyses_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_bad text; v_locked boolean;
begin
  if tg_op = 'INSERT' then
    if not public.qual_rpc() and not public.is_operator() then raise exception 'Analyse über „Ursachenanalyse starten“ anlegen (analysis_start)' using errcode = '42501'; end if;
  else
    if (new.nr, new.org_id, new.defect_id) is distinct from (old.nr, old.org_id, old.defect_id) then
      raise exception 'Nummer und Fehlermeldung einer Analyse sind fest' using errcode = '42501';
    end if;
    if not public.qual_rpc() then
      if (new.report_id, new.short_closed_by, new.short_closed_at, new.status_note) is distinct from (old.report_id, old.short_closed_by, old.short_closed_at, old.status_note)
         or (new.status is distinct from old.status and not (old.status = 'offen' and new.status = 'in_arbeit')) then
        raise exception 'Status, 8D-Verknüpfung und kurzer Weg ändern sich nur über die Abläufe der App' using errcode = '42501';
      end if;
      v_locked := old.short_closed_at is not null
                  or exists (select 1 from public.reports_8d r where r.id = old.report_id and r.status = 'freigegeben');
      if v_locked then raise exception 'Analyse ist abgeschlossen (8D freigegeben bzw. kurzer Weg) und gesperrt' using errcode = '42501'; end if;
      -- erste Bearbeitung: offen → in Arbeit (wie updateAnalysis in store.ts)
      if old.status = 'offen' and (new.problem, new.whys, new.root_cause, new.ishikawa) is distinct from (old.problem, old.whys, old.root_cause, old.ishikawa) then
        new.status := 'in_arbeit';
      end if;
    end if;
    -- Ishikawa: keine Ursache verschwindet (entfernen = removed: true)
    select string_agg(e->>'text', ', ') into v_bad
      from jsonb_each(old.ishikawa) c(cat, arr), jsonb_array_elements(case when jsonb_typeof(arr) = 'array' then arr else '[]' end) e
     where not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(new.ishikawa->c.cat) = 'array' then new.ishikawa->c.cat else '[]' end) n
                       where n->>'id' = e->>'id');
    if v_bad is not null then raise exception 'Ishikawa-Ursachen werden nicht gelöscht, sondern als entfernt markiert: %', v_bad using errcode = '23514'; end if;
  end if;
  select string_agg(k, ', ') into v_bad from jsonb_object_keys(new.ishikawa) k
   where k not in ('Mensch', 'Maschine', 'Methode', 'Material', 'Mitwelt', 'Messung', 'Management');
  if v_bad is not null then raise exception 'Unbekannte Ishikawa-Kategorie: %', v_bad using errcode = '23514'; end if;
  if exists (select 1 from jsonb_each(new.ishikawa) c(cat, arr) where jsonb_typeof(arr) <> 'array') then
    raise exception 'Ishikawa-Kategorien sind Listen' using errcode = '23514';
  end if;
  if not exists (select 1 from public.defects d where d.id = new.defect_id and d.org_id = new.org_id) then
    raise exception 'Fehlermeldung gehört nicht zu dieser Firma';
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.analyses;
create trigger ab_guard before insert or update on public.analyses for each row execute function public.analyses_guard();

-- ---------- 8D-Reports ----------
create or replace function public.reports_8d_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not public.qual_rpc() and not public.is_operator() then raise exception '8D-Report über „In 8D überführen“ anlegen (report_create)' using errcode = '42501'; end if;
  else
    if (new.nr, new.org_id, new.defect_id, new.analysis_id) is distinct from (old.nr, old.org_id, old.defect_id, old.analysis_id) then
      raise exception 'Nummer, Fehlermeldung und Analyse eines 8D sind fest' using errcode = '42501';
    end if;
    if not public.qual_rpc() then
      if old.status = 'freigegeben' then raise exception 'Freigegebener 8D-Report ist unveränderlich – Freigabe zuerst aufheben' using errcode = '42501'; end if;
      if (new.approved_by, new.approved_at, new.status_note) is distinct from (old.approved_by, old.approved_at, old.status_note)
         or (new.status is distinct from old.status and not (old.status = 'offen' and new.status = 'in_arbeit')) then
        raise exception 'Status und Freigabe ändern sich nur über „Einreichen“ bzw. „Freigeben“' using errcode = '42501';
      end if;
      if old.status = 'in_pruefung' and not public.can_approve(old.org_id) then
        raise exception 'Während der Prüfung ändert nur, wer freigeben darf' using errcode = '42501';
      end if;
      if old.status = 'offen' then new.status := 'in_arbeit'; end if;                -- erste Bearbeitung (wie updateReport in store.ts)
    end if;
  end if;
  if not exists (select 1 from public.analyses a where a.id = new.analysis_id and a.org_id = new.org_id and a.defect_id = new.defect_id) then
    raise exception 'Analyse und Fehlermeldung passen nicht zu diesem 8D';
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.reports_8d;
create trigger ab_guard before insert or update on public.reports_8d for each row execute function public.reports_8d_guard();

-- ---------- Maßnahmen ----------
create or replace function public.measures_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    if (new.org_id, new.ref_type, new.ref_id, new.phase) is distinct from (old.org_id, old.ref_type, old.ref_id, old.phase) then
      raise exception 'Bezug einer Maßnahme ist fest' using errcode = '42501';
    end if;
    if old.removed then raise exception 'Entfernte Maßnahme ist unveränderlich' using errcode = '42501'; end if;
  elsif new.removed then
    raise exception 'Neue Maßnahme kann nicht entfernt sein' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.measures;
create trigger ab_guard before insert or update on public.measures for each row execute function public.measures_guard();
drop trigger if exists ab_done_at on public.measures;
create trigger ab_done_at before insert or update on public.measures for each row execute function public.done_at_server();

-- Kurzer Weg: Meldung folgt den Maßnahmen der Analyse (alle erledigt → freigegeben, sonst in Prüfung) – wie syncShortPath in store.ts
create or replace function public.qual_short_sync(p_analysis uuid) returns void
language plpgsql security definer set search_path = public as $$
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
         closure = case when v_all then jsonb_build_object('kind', 'kurz', 'action', 'Ursache + Maßnahme', 'reason', 'Alle Maßnahmen aus ' || a.nr || ' erledigt',
                                                         'by', public.actor_name(a.org_id), 'at', now()) end
   where id = a.defect_id and status is distinct from v_next;
  perform public.qual_end(v_prev);
end $$;

create or replace function public.measures_short_sync() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if new.ref_type <> 'analysis' or new.ref_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return new; end if;
  select a.id into v_id from public.analyses a where a.id = new.ref_id::uuid and a.org_id = new.org_id;
  if v_id is not null then perform public.qual_short_sync(v_id); end if;
  return new;
end $$;
drop trigger if exists zy_short_sync on public.measures;
create trigger zy_short_sync after insert or update on public.measures for each row execute function public.measures_short_sync();

-- ---------- Shopfloor-Punkte ----------
create or replace function public.sfm_points_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_bad boolean;
begin
  if tg_op = 'INSERT' then
    new.raised_by_user := auth.uid();
    if btrim(new.raised_by) = '' then new.raised_by := public.actor_name(new.org_id); end if;
    if not public.qual_rpc() then new.closed_at := null; end if;                    -- im Meeting eingebracht: meetings = [Meeting]
    if not public.can_edit(new.org_id) and not public.is_operator() then
      -- Melder bringen einen Punkt ein – Maßnahmen und Verknüpfungen legt das Meeting fest
      new.measure_id := null; new.analysis_id := null; new.sofort_done := false;
    end if;
  else
    if (new.nr, new.org_id, new.raised_by_user) is distinct from (old.nr, old.org_id, old.raised_by_user) then
      raise exception 'Nummer und Firma eines OPL-Punkts sind fest' using errcode = '42501';
    end if;
    if not public.qual_rpc() then
      if new.closed_at is distinct from old.closed_at then raise exception 'Schließen und Wiederöffnen nur über sfm_close / sfm_reopen' using errcode = '42501'; end if;
      if old.closed_at is not null then raise exception 'Geschlossener OPL-Punkt ist unveränderlich – zuerst wieder öffnen' using errcode = '42501'; end if;
      if new.meetings is distinct from old.meetings then raise exception 'Besprechungen werden nur über sfm_discuss eingetragen' using errcode = '42501'; end if;
      if not public.can_edit(new.org_id) and not public.is_operator() then
        -- Melder: nur die eigene Sofortmaßnahme abhaken
        v_bad := (to_jsonb(new) - array['sofort_done', 'updated_at', 'updated_by']) is distinct from (to_jsonb(old) - array['sofort_done', 'updated_at', 'updated_by'])
                 or public.person_key(old.sofort_owner) <> public.person_key(public.actor_name(old.org_id)) or btrim(old.sofort) = '';
        if v_bad then raise exception 'Melder haken nur die eigene Sofortmaßnahme ab' using errcode = '42501'; end if;
      end if;
    end if;
  end if;
  if exists (select 1 from unnest(new.meetings) x where not exists (select 1 from public.sfm_meetings m where m.id = x and m.org_id = new.org_id)) then
    raise exception 'Meeting gehört nicht zu dieser Firma';
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.sfm_points;
create trigger ab_guard before insert or update on public.sfm_points for each row execute function public.sfm_points_guard();

-- ---------- Shopfloor-Meetings ----------
create or replace function public.sfm_meetings_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.moderator := public.actor_name(new.org_id); new.started_at := now();
    if not public.qual_rpc() then new.closed_at := null; new.summary := null; new.hash := null; new.discussed := '[]'; end if;
    return new;
  end if;
  if (new.nr, new.org_id, new.started_at, new.moderator) is distinct from (old.nr, old.org_id, old.started_at, old.moderator) then
    raise exception 'Nummer, Beginn und Moderation eines Meetings sind fest' using errcode = '42501';
  end if;
  if not public.qual_rpc() then
    if old.closed_at is not null then raise exception 'Abgeschlossenes Meeting ist unveränderlich' using errcode = '42501'; end if;
    if (new.closed_at, new.summary, new.hash, new.discussed) is distinct from (old.closed_at, old.summary, old.hash, old.discussed) then
      raise exception 'Besprechen und Abschließen nur über sfm_discuss / sfm_meeting_close' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.sfm_meetings;
create trigger ab_guard before insert or update on public.sfm_meetings for each row execute function public.sfm_meetings_guard();

-- =====================================================================================================
-- 4. Audit-Trail: jede Zeilenänderung in audit_log (Bereiche: defect, analysis, 8d, measure, sfm)
-- =====================================================================================================
do $$
declare r record;
begin
  for r in select * from (values ('defects', 'defect', 'nr'), ('analyses', 'analysis', 'nr'), ('reports_8d', '8d', 'nr'),
                                 ('measures', 'measure', 'title'), ('sfm_points', 'sfm', 'nr'), ('sfm_meetings', 'sfm', 'nr')) v(tbl, entity, ref) loop
    execute format('drop trigger if exists zz_audit on public.%I', r.tbl);
    execute format('create trigger zz_audit after insert or update on public.%I for each row execute function public.audit_row(%L, %L)', r.tbl, r.entity, r.ref);
  end loop;
end $$;

-- Melder sehen den Audit-Trail einer Fehlermeldung nur für eigene Meldungen (sonst wie bisher: je Bereich)
create or replace function public.audit_entry_visible(p_org uuid, p_entity text, p_id text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.audit_visible(p_org, p_entity)
     and (p_entity <> 'defect' or coalesce(public.org_level(p_org) <> 'begrenzt', false)
          or exists (select 1 from public.defects d where d.org_id = p_org and d.id::text = p_id and d.reported_by = auth.uid()))
$$;
drop policy if exists aud_select on public.audit_log;
create policy aud_select on public.audit_log for select using (public.is_member(org_id) and public.audit_entry_visible(org_id, entity_type, entity_id));

-- =====================================================================================================
-- 5. RPCs (je eine Transaktion; Name und Zeit vom Server)
-- =====================================================================================================
-- „Sofort erledigt“: kleine Abweichung ohne Analyse abschließen
create or replace function public.defect_close_direct(p_defect uuid, p_action text, p_reason text)
returns public.defects language plpgsql security definer set search_path = public as $$
declare d public.defects; v_prev text;
begin
  select * into d from public.defects where id = p_defect for update;
  if d.id is null or not public.can_edit(d.org_id) then raise exception 'Fehlermeldung nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if d.status = 'freigegeben' then raise exception 'Meldung ist bereits abgeschlossen' using errcode = '23514'; end if;
  if exists (select 1 from public.analyses a where a.defect_id = d.id) then raise exception 'Zu dieser Meldung läuft eine Ursachenanalyse' using errcode = '23514'; end if;
  if char_length(btrim(coalesce(p_action, ''))) < 2 then raise exception 'Bitte die Maßnahme angeben' using errcode = '23514'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Bitte begründen (mind. 5 Zeichen)' using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  update public.defects set status = 'freigegeben',
         closure = jsonb_build_object('kind', 'sofort', 'action', btrim(p_action), 'reason', btrim(p_reason), 'by', public.actor_name(d.org_id), 'at', now())
   where id = d.id returning * into d;
  perform public.qual_end(v_prev);
  return d;
end $$;

create or replace function public.defect_reopen(p_defect uuid, p_reason text)
returns public.defects language plpgsql security definer set search_path = public as $$
declare d public.defects; v_prev text;
begin
  select * into d from public.defects where id = p_defect for update;
  if d.id is null or not public.can_edit(d.org_id) then raise exception 'Fehlermeldung nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if d.closure is null then raise exception 'Nur direkt abgeschlossene Meldungen werden hier wieder geöffnet' using errcode = '23514'; end if;
  if exists (select 1 from public.analyses a where a.defect_id = d.id) then raise exception 'Kurzen Weg in der Analyse aufheben' using errcode = '23514'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Bitte einen Grund angeben (mind. 5 Zeichen)' using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  update public.defects set status = 'offen', closure = null, status_note = btrim(p_reason) where id = d.id returning * into d;
  perform public.qual_end(v_prev);
  return d;
end $$;

-- Ursachenanalyse starten (oder die vorhandene liefern); Meldung offen → in Arbeit
create or replace function public.analysis_start(p_defect uuid, p_id uuid default null)
returns public.analyses language plpgsql security definer set search_path = public as $$
declare d public.defects; a public.analyses; v_prev text;
begin
  select * into d from public.defects where id = p_defect for update;
  if d.id is null or not public.can_edit(d.org_id) then raise exception 'Fehlermeldung nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  select * into a from public.analyses where defect_id = d.id;
  if a.id is not null then return a; end if;
  if d.status = 'freigegeben' then raise exception 'Meldung ist abgeschlossen – zuerst wieder öffnen' using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  insert into public.analyses (id, org_id, nr, defect_id, problem) values (coalesce(p_id, gen_random_uuid()), d.org_id, '', d.id, d.description)
  returning * into a;
  update public.defects set status = 'in_arbeit' where id = d.id and status = 'offen';
  perform public.qual_end(v_prev);
  return a;
end $$;

-- Kurzer Weg: Analyse mit Ursache + Maßnahme(n) abschließen, ohne 8D
create or replace function public.analysis_close_short(p_analysis uuid)
returns public.analyses language plpgsql security definer set search_path = public as $$
declare a public.analyses; v_prev text;
begin
  select * into a from public.analyses where id = p_analysis for update;
  if a.id is null or not public.can_edit(a.org_id) then raise exception 'Analyse nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if a.report_id is not null then raise exception 'Analyse ist bereits in einen 8D überführt' using errcode = '23514'; end if;
  if a.short_closed_at is not null then raise exception 'Kurzer Weg ist bereits abgeschlossen' using errcode = '23514'; end if;
  if char_length(btrim(a.root_cause)) < 3 then raise exception 'Bitte zuerst die Grundursache eintragen' using errcode = '23514'; end if;
  if not exists (select 1 from public.measures m where m.org_id = a.org_id and m.ref_type = 'analysis' and m.ref_id = a.id::text and not m.removed) then
    raise exception 'Mindestens eine Maßnahme ist nötig' using errcode = '23514';
  end if;
  v_prev := public.qual_begin();
  update public.analyses set status = 'freigegeben', short_closed_by = public.actor_name(a.org_id), short_closed_at = now(), status_note = '' where id = a.id returning * into a;
  perform public.qual_short_sync(a.id);
  perform public.qual_end(v_prev);
  return a;
end $$;

create or replace function public.analysis_reopen_short(p_analysis uuid, p_reason text)
returns public.analyses language plpgsql security definer set search_path = public as $$
declare a public.analyses; v_prev text;
begin
  select * into a from public.analyses where id = p_analysis for update;
  if a.id is null or not public.can_edit(a.org_id) then raise exception 'Analyse nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if a.short_closed_at is null then raise exception 'Kurzer Weg ist nicht abgeschlossen' using errcode = '23514'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Bitte einen Grund angeben (mind. 5 Zeichen)' using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  update public.analyses set status = 'in_arbeit', short_closed_by = null, short_closed_at = null, status_note = btrim(p_reason) where id = a.id returning * into a;
  update public.defects set status = 'in_arbeit', closure = null where id = a.defect_id;
  perform public.qual_end(v_prev);
  return a;
end $$;

-- 8D aus der Analyse anlegen (oder den vorhandenen liefern). p_report = Felder wie die Zeile (snake_case), vorbefüllt von der App.
create or replace function public.report_create(p_analysis uuid, p_report jsonb)
returns public.reports_8d language plpgsql security definer set search_path = public as $$
declare a public.analyses; r public.reports_8d; v_prev text;
begin
  select * into a from public.analyses where id = p_analysis for update;
  if a.id is null or not public.can_edit(a.org_id) then raise exception 'Analyse nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if a.report_id is not null then select * into r from public.reports_8d where id = a.report_id; return r; end if;
  if a.short_closed_at is not null then raise exception 'Analyse ist über den kurzen Weg abgeschlossen' using errcode = '23514'; end if;
  -- leere Datumsfelder aus der App ('') als null
  p_report := coalesce(p_report, '{}') - array(select k from jsonb_each(coalesce(p_report, '{}')) e(k, v)
                                                where k in ('start_date', 'd6_date', 'd8_date') and v in ('""'::jsonb, 'null'::jsonb));
  r := jsonb_populate_record(null::public.reports_8d, coalesce(p_report, '{}') - array['id', 'org_id', 'nr', 'defect_id', 'analysis_id', 'status', 'status_note',
         'approved_by', 'approved_at', 'created_at', 'created_by', 'updated_at', 'updated_by']);
  r.id := coalesce(nullif(p_report->>'id', '')::uuid, gen_random_uuid());
  r.org_id := a.org_id; r.nr := ''; r.defect_id := a.defect_id; r.analysis_id := a.id; r.status := 'in_arbeit'; r.status_note := '';
  r.approved_by := null; r.approved_at := null; r.created_at := now(); r.updated_at := now(); r.created_by := ''; r.updated_by := '';
  -- Spalten mit Vorgabewert, die im Entwurf fehlen
  r.title := coalesce(r.title, ''); r.supplier := coalesce(r.supplier, ''); r.sponsor := coalesce(r.sponsor, '');
  r.d1_leader := coalesce(r.d1_leader, ''); r.d1_team := coalesce(r.d1_team, ''); r.d1_partner := coalesce(r.d1_partner, '');
  r.d2_problem := coalesce(r.d2_problem, ''); r.d2_gap := coalesce(r.d2_gap, ''); r.is_not := coalesce(r.is_not, '{}');
  r.d3_containment := coalesce(r.d3_containment, ''); r.d3_customer := coalesce(r.d3_customer, ''); r.d3_effect := coalesce(r.d3_effect, ''); r.d3_risk := coalesce(r.d3_risk, '');
  r.d4_root_cause := coalesce(r.d4_root_cause, ''); r.d4_tun := coalesce(r.d4_tun, ''); r.d4_sua := coalesce(r.d4_sua, ''); r.d4_sun := coalesce(r.d4_sun, '');
  r.decision := coalesce(r.decision, '{}'); r.d6_method := coalesce(r.d6_method, ''); r.d6_result := coalesce(r.d6_result, ''); r.d6_lifted := coalesce(r.d6_lifted, false);
  r.d7_text := coalesce(r.d7_text, ''); r.d7_checks := coalesce(r.d7_checks, '{}'); r.d8_text := coalesce(r.d8_text, '');
  r.d8_understood := coalesce(r.d8_understood, false); r.d8_effective := coalesce(r.d8_effective, false); r.d8_comment := coalesce(r.d8_comment, '');
  r.review_partner := coalesce(r.review_partner, ''); r.effort := coalesce(r.effort, '[]');
  v_prev := public.qual_begin();
  insert into public.reports_8d select r.* returning * into r;
  update public.analyses set report_id = r.id, status = 'freigegeben' where id = a.id;
  perform public.qual_end(v_prev);
  return r;
end $$;

-- Status des 8D: einreichen, zurückgeben, freigeben, Freigabe aufheben (mit Grund). Meldung folgt.
create or replace function public.report_set_status(p_report uuid, p_to text, p_note text default '')
returns public.reports_8d language plpgsql security definer set search_path = public as $$
declare r public.reports_8d; v_prev text; v_note text := btrim(coalesce(p_note, ''));
begin
  select * into r from public.reports_8d where id = p_report for update;
  if r.id is null or not public.can_edit(r.org_id) then raise exception '8D-Report nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if p_to not in ('in_arbeit', 'in_pruefung', 'freigegeben') then raise exception 'Unbekannter Status %', p_to using errcode = '22023'; end if;
  if p_to = r.status then return r; end if;
  if p_to = 'freigegeben' and not public.can_approve(r.org_id) then raise exception 'Freigeben darf nur, wer die Stufe „Bearbeiten & Freigeben“ oder höher hat' using errcode = '42501'; end if;
  if r.status = 'freigegeben' then
    if not public.can_approve(r.org_id) then raise exception 'Freigabe aufheben darf nur, wer freigeben darf' using errcode = '42501'; end if;
    if char_length(v_note) < 5 then raise exception 'Bitte einen Grund für das Aufheben der Freigabe angeben' using errcode = '23514'; end if;
  end if;
  if p_to = 'in_pruefung' and r.status not in ('offen', 'in_arbeit') then raise exception 'Einreichen nur aus „In Arbeit“' using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  update public.reports_8d set status = p_to, status_note = v_note,
         approved_by = case when p_to = 'freigegeben' then public.actor_name(r.org_id) end,
         approved_at = case when p_to = 'freigegeben' then now() end
   where id = r.id returning * into r;
  update public.defects set status = case when p_to = 'freigegeben' then 'freigegeben' else 'in_arbeit' end, closure = null where id = r.defect_id;
  perform public.qual_end(v_prev);
  return r;
end $$;

-- ---------- Shopfloor ----------
-- Schließen nur ohne offene Punkte: Sofortmaßnahme erledigt, Langfristmaßnahme erledigt oder begründet nicht nötig (wie closeBlockers in sfmLogic.ts).
-- Liegt die Langfristmaßnahme noch lokal (Bereich „massnahmen“ nicht auf Supabase), prüft das die App.
create or replace function public.sfm_close(p_point uuid, p_note text)
returns public.sfm_points language plpgsql security definer set search_path = public as $$
declare p public.sfm_points; m public.measures; v_prev text;
begin
  select * into p from public.sfm_points where id = p_point for update;
  if p.id is null or not public.can_edit(p.org_id) then raise exception 'OPL-Punkt nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if p.closed_at is not null then raise exception 'Punkt ist bereits geschlossen' using errcode = '23514'; end if;
  if btrim(p.sofort) = '' then raise exception 'Sofortmaßnahme fehlt' using errcode = '23514'; end if;
  if not p.sofort_done then raise exception 'Sofortmaßnahme ist noch nicht erledigt' using errcode = '23514'; end if;
  if btrim(p.lang_not_needed) = '' then
    if p.measure_id is null then raise exception 'Langfristmaßnahme fehlt (oder begründen, warum keine nötig ist)' using errcode = '23514'; end if;
    select * into m from public.measures x where x.org_id = p.org_id and x.id::text = p.measure_id and not x.removed;
    if m.id is not null and m.done_at is null then raise exception 'Langfristmaßnahme ist im Maßnahmen-Cockpit noch offen' using errcode = '23514'; end if;
  end if;
  v_prev := public.qual_begin();
  update public.sfm_points set closed_at = now(), close_note = btrim(coalesce(p_note, '')) where id = p.id returning * into p;
  perform public.qual_end(v_prev);
  return p;
end $$;

create or replace function public.sfm_reopen(p_point uuid, p_reason text)
returns public.sfm_points language plpgsql security definer set search_path = public as $$
declare p public.sfm_points; v_prev text;
begin
  select * into p from public.sfm_points where id = p_point for update;
  if p.id is null or not public.can_edit(p.org_id) then raise exception 'OPL-Punkt nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if p.closed_at is null then raise exception 'Punkt ist nicht geschlossen' using errcode = '23514'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Bitte einen Grund angeben (mind. 5 Zeichen)' using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  update public.sfm_points set closed_at = null, close_note = 'Wieder geöffnet: ' || btrim(p_reason) where id = p.id returning * into p;
  perform public.qual_end(v_prev);
  return p;
end $$;

-- Punkt im Meeting besprechen: Beschluss ins Protokoll, Meeting beim Punkt vermerken
create or replace function public.sfm_discuss(p_meeting uuid, p_point uuid, p_decision text)
returns public.sfm_meetings language plpgsql security definer set search_path = public as $$
declare m public.sfm_meetings; p public.sfm_points; v_prev text;
begin
  select * into m from public.sfm_meetings where id = p_meeting for update;
  if m.id is null or not public.can_edit(m.org_id) then raise exception 'Meeting nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if m.closed_at is not null then raise exception 'Meeting ist abgeschlossen' using errcode = '23514'; end if;
  select * into p from public.sfm_points where id = p_point and org_id = m.org_id for update;
  if p.id is null then raise exception 'OPL-Punkt gehört nicht zu dieser Firma'; end if;
  -- erneut besprochen: der neue Beschluss ersetzt den bisherigen dieses Punkts (wie discuss in sfmStore.ts)
  v_prev := public.qual_begin();
  update public.sfm_meetings
     set discussed = coalesce((select jsonb_agg(e) from jsonb_array_elements(discussed) e where e->>'pointId' <> p.id::text), '[]'::jsonb)
                     || jsonb_build_array(jsonb_build_object('pointId', p.id, 'nr', p.nr, 'title', p.title,
                                                             'decision', coalesce(nullif(btrim(coalesce(p_decision, '')), ''), 'Status besprochen'), 'at', now()))
   where id = m.id returning * into m;
  update public.sfm_points set meetings = array_append(meetings, m.id) where id = p.id and not (m.id = any (meetings));
  perform public.qual_end(v_prev);
  return m;
end $$;

-- Meeting abschließen: Kennzahlen von der App, Zeit und SHA-256 vom Server; danach unveränderlich
create or replace function public.sfm_meeting_close(p_meeting uuid, p_summary jsonb)
returns public.sfm_meetings language plpgsql security definer set search_path = public as $$
declare m public.sfm_meetings; v_prev text; v_at timestamptz := now();
begin
  select * into m from public.sfm_meetings where id = p_meeting for update;
  if m.id is null or not public.can_edit(m.org_id) then raise exception 'Meeting nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if m.closed_at is not null then raise exception 'Meeting ist bereits abgeschlossen' using errcode = '23514'; end if;
  if p_summary is null or jsonb_typeof(p_summary) <> 'object' then raise exception 'Kennzahlen fehlen' using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  update public.sfm_meetings set closed_at = v_at, summary = p_summary,
         hash = encode(sha256(convert_to(jsonb_build_object('nr', m.nr, 'startedAt', m.started_at, 'closedAt', v_at, 'moderator', m.moderator, 'teams', to_jsonb(m.teams),
                       'notes', m.notes, 'discussed', m.discussed, 'summary', p_summary)::text, 'UTF8')), 'hex')
   where id = m.id returning * into m;
  perform public.qual_end(v_prev);
  return m;
end $$;

-- Eskalation in die Ursachenanalyse (beide Bereiche „shopfloor“ und „fehler“ auf Supabase): Meldung (falls keine), Analyse, Verknüpfung.
-- p_defect = Felder der neuen Meldung (snake_case) – ohne vorhandene Meldung Pflicht. Rückgabe: Analyse.
create or replace function public.sfm_escalate(p_point uuid, p_defect jsonb default null)
returns public.analyses language plpgsql security definer set search_path = public as $$
declare p public.sfm_points; d public.defects; a public.analyses; v_prev text; v_defect uuid;
begin
  select * into p from public.sfm_points where id = p_point for update;
  if p.id is null or not public.can_edit(p.org_id) then raise exception 'OPL-Punkt nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if p.closed_at is not null then raise exception 'Punkt ist geschlossen' using errcode = '23514'; end if;
  if p.analysis_id is not null then raise exception 'Punkt ist bereits eskaliert' using errcode = '23514'; end if;
  if p.defect_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select id into v_defect from public.defects where id = p.defect_id::uuid and org_id = p.org_id;
  end if;
  if v_defect is null then
    if p_defect is null then raise exception 'Daten für die Fehlermeldung fehlen' using errcode = '23514'; end if;
    d := jsonb_populate_record(null::public.defects, p_defect - array['org_id', 'nr', 'status', 'closure', 'reporter', 'reporter_role', 'reported_by',
           'created_at', 'created_by', 'updated_at', 'updated_by']);
    insert into public.defects (id, org_id, nr, article, article_ref, batch, error_type, error_type_id, location, location_id, blocked, qty, description, origin)
    values (coalesce(d.id, gen_random_uuid()), p.org_id, '', coalesce(d.article, p.article), coalesce(d.article_ref, p.article_ref), coalesce(d.batch, p.nr),
            d.error_type, d.error_type_id, coalesce(d.location, p.area), d.location_id, d.blocked, d.qty,
            coalesce(d.description, p.title || case when btrim(p.description) <> '' then ' – ' || p.description else '' end), coalesce(d.origin, 'intern'))
    returning id into v_defect;
  end if;
  a := public.analysis_start(v_defect, null);
  v_prev := public.qual_begin();
  update public.sfm_points set defect_id = v_defect::text, analysis_id = a.id::text where id = p.id;
  perform public.qual_end(v_prev);
  return a;
end $$;

-- Langfristmaßnahme ins Maßnahmen-Cockpit übergeben (beide Bereiche „shopfloor“ und „massnahmen“ auf Supabase). Rückgabe: Maßnahme.
create or replace function public.sfm_push_lang(p_point uuid, p_measure uuid default null)
returns public.measures language plpgsql security definer set search_path = public as $$
declare p public.sfm_points; m public.measures; v_prev text;
begin
  select * into p from public.sfm_points where id = p_point for update;
  if p.id is null or not public.can_edit(p.org_id) then raise exception 'OPL-Punkt nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if p.closed_at is not null then raise exception 'Punkt ist geschlossen' using errcode = '23514'; end if;
  if p.measure_id is not null then raise exception 'Langfristmaßnahme ist bereits im Maßnahmen-Cockpit' using errcode = '23514'; end if;
  if char_length(btrim(p.lang)) < 3 or btrim(p.lang_owner) = '' or p.lang_due is null then
    raise exception 'Langfristmaßnahme, Verantwortliche Person und Frist angeben' using errcode = '23514';
  end if;
  insert into public.measures (id, org_id, ref_type, ref_id, phase, title, owner, due)
  values (coalesce(p_measure, gen_random_uuid()), p.org_id, 'sfm', p.id::text, 'Shopfloor', btrim(p.lang), btrim(p.lang_owner), p.lang_due)
  returning * into m;
  v_prev := public.qual_begin();
  update public.sfm_points set measure_id = m.id::text, lang_not_needed = '' where id = p.id;
  perform public.qual_end(v_prev);
  return m;
end $$;

-- =====================================================================================================
-- 6. Alle Maßnahmen zusammen (Cockpit-Auswertungen, spätere Erinnerungen) – Rechte der Quelltabellen gelten (security_invoker)
-- =====================================================================================================
create or replace view public.capa_all with (security_invoker = true) as
select m.org_id, m.id, 'measures'::text as source, m.ref_type, m.ref_id, m.phase, m.title, m.owner, m.due, m.done_at, m.created_at
  from public.measures m where not m.removed
union all
select x.org_id, x.id, 'risk_measures', 'risiko', x.risk_id::text, 'Risiko', x.title, x.owner, x.due, x.done_at, x.created_at
  from public.risk_measures x
union all
select d.org_id, d.id, 'review_decisions', 'review', d.review_id::text, 'Review', d.text, d.owner, d.due, d.done_at, d.created_at
  from public.review_decisions d where not d.removed;

-- =====================================================================================================
-- 7. Row Level Security
-- =====================================================================================================
alter table public.defects enable row level security;
alter table public.defect_photos enable row level security;
alter table public.analyses enable row level security;
alter table public.reports_8d enable row level security;
alter table public.measures enable row level security;
alter table public.sfm_points enable row level security;
alter table public.sfm_meetings enable row level security;

-- Fehlermeldungen: Melder nur eigene; Leser alle (Kennzahlen, Pareto, 8D); anlegen alle außer „Nur lesen“
drop policy if exists df_select on public.defects;
create policy df_select on public.defects for select using (public.can_view_quality(org_id) or (public.can_report(org_id) and reported_by = auth.uid()));
drop policy if exists df_insert on public.defects;
create policy df_insert on public.defects for insert with check (public.can_report(org_id));
drop policy if exists df_update on public.defects;
create policy df_update on public.defects for update using (public.can_edit(org_id) or (public.can_report(org_id) and reported_by = auth.uid()))
  with check (public.can_edit(org_id) or (public.can_report(org_id) and reported_by = auth.uid()));
-- Fotos: sichtbar, wenn die Meldung sichtbar ist (RLS der Meldung gilt in der Unterabfrage)
drop policy if exists dp_select on public.defect_photos;
create policy dp_select on public.defect_photos for select using (exists (select 1 from public.defects d where d.id = defect_id));
drop policy if exists dp_insert on public.defect_photos;
create policy dp_insert on public.defect_photos for insert with check (public.can_report(org_id));
drop policy if exists dp_update on public.defect_photos;
create policy dp_update on public.defect_photos for update using (public.can_report(org_id)) with check (public.can_report(org_id));
-- Analyse und 8D: lesen alle außer Meldern, schreiben ab Bearbeiter (Anlegen nur über RPC)
drop policy if exists an_select on public.analyses;
create policy an_select on public.analyses for select using (public.can_view_quality(org_id));
drop policy if exists an_update on public.analyses;
create policy an_update on public.analyses for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));
drop policy if exists r8_select on public.reports_8d;
create policy r8_select on public.reports_8d for select using (public.can_view_quality(org_id));
drop policy if exists r8_update on public.reports_8d;
create policy r8_update on public.reports_8d for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));
-- Maßnahmen: alle Mitglieder lesen („Meine Aufgaben“, Kennzahlen), schreiben ab Bearbeiter
drop policy if exists ms_select on public.measures;
create policy ms_select on public.measures for select using (public.is_member(org_id));
drop policy if exists ms_insert on public.measures;
create policy ms_insert on public.measures for insert with check (public.can_edit(org_id));
drop policy if exists ms_update on public.measures;
create policy ms_update on public.measures for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));
-- Shopfloor: alle Mitglieder lesen; Punkte einbringen alle außer „Nur lesen“ (Melder: nur eigene Sofortmaßnahme abhaken, siehe Trigger)
drop policy if exists sp_select on public.sfm_points;
create policy sp_select on public.sfm_points for select using (public.is_member(org_id));
drop policy if exists sp_insert on public.sfm_points;
create policy sp_insert on public.sfm_points for insert with check (public.can_report(org_id));
drop policy if exists sp_update on public.sfm_points;
create policy sp_update on public.sfm_points for update using (public.can_report(org_id)) with check (public.can_report(org_id));
drop policy if exists sm_select on public.sfm_meetings;
create policy sm_select on public.sfm_meetings for select using (public.is_member(org_id));
drop policy if exists sm_insert on public.sfm_meetings;
create policy sm_insert on public.sfm_meetings for insert with check (public.can_edit(org_id));
drop policy if exists sm_update on public.sfm_meetings;
create policy sm_update on public.sfm_meetings for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));

-- =====================================================================================================
-- 8. Löschsperre, Härtung, Rechte
-- =====================================================================================================
do $$
declare t text;
begin
  foreach t in array array['defects', 'defect_photos', 'analyses', 'reports_8d', 'measures', 'sfm_points', 'sfm_meetings'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_no_delete', t);
    execute format('create trigger %I before delete on public.%I for each row execute function public.no_delete()', t || '_no_delete', t);
    perform public.core_harden(('public.' || t)::regclass);
  end loop;
end $$;

do $$
declare f text;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.defects, public.defect_photos, public.analyses, public.reports_8d, public.measures, public.sfm_points, public.sfm_meetings, public.capa_all from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select, insert, update on public.defects, public.defect_photos, public.measures, public.sfm_points, public.sfm_meetings to authenticated;
    grant select, update on public.analyses, public.reports_8d to authenticated;
    revoke insert on public.analyses, public.reports_8d from authenticated;
    grant select on public.capa_all to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select on public.defects, public.defect_photos, public.analyses, public.reports_8d, public.measures, public.sfm_points, public.sfm_meetings, public.capa_all to service_role;
  end if;
  foreach f in array array['public.defect_close_direct(uuid, text, text)', 'public.defect_reopen(uuid, text)', 'public.analysis_start(uuid, uuid)',
                           'public.analysis_close_short(uuid)', 'public.analysis_reopen_short(uuid, text)', 'public.report_create(uuid, jsonb)',
                           'public.report_set_status(uuid, text, text)', 'public.sfm_close(uuid, text)', 'public.sfm_reopen(uuid, text)',
                           'public.sfm_discuss(uuid, uuid, text)', 'public.sfm_meeting_close(uuid, jsonb)', 'public.sfm_escalate(uuid, jsonb)',
                           'public.sfm_push_lang(uuid, uuid)', 'public.can_view_quality(uuid)', 'public.audit_entry_visible(uuid, text, text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- interne Hilfen: nicht direkt aufrufbar
  foreach f in array array['public.qual_short_sync(uuid)', 'public.qual_begin()', 'public.qual_end(text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;
