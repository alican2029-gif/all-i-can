-- =====================================================================================================
-- ALL I CAN · Audits & Projekte (AP 1, Teilschritt 1h) · Supabase / PostgreSQL 15+
-- Audits (System-/Prozess-/Produkt-/externe Audits mit Bewertungen und Feststellungen), Audit-Kalender (Termine & Fristen)
-- und Projekte (A: Entwicklungsprozess mit Phasen-Gates, B: Aktionsplan) mit Anforderungen, Meilensteinen und Arbeitspaketen.
-- Läuft nach allen Migrationen aus 1a–1g. Wiederholbar.
--
--   · Bereichs-Schalter im Frontend: audits (audits, audit_answers, audit_findings, audit_events),
--     projekte (projects, project_reqs, project_milestones, project_tasks, project_releases).
--   · Verweise: audits.process_id → map_processes (Name als Snapshot in process), audit_events.audit_id → audits,
--     projects.fmea_project_id → fmea_projects (echte Fremdschlüssel, immer innerhalb der Firma geprüft).
--     Verweise über Bereiche hinaus als Text: Maßnahme einer Feststellung (measure_id → measures), 8D eines Termins,
--     FMEA-Dokumente eines Projekts (fmea_doc_ids), FMEA-Funktion einer Anforderung.
--   · Bewertungen je Frage und Feststellungen sind eigene Zeilen (zwei Auditoren überschreiben sich nicht);
--     Anforderungen, Meilensteine und Arbeitspakete ebenso. Benchmark, Stand der Technik, Patente bleiben jsonb im Projekt.
--   · Nummern vom Server: AU-/PJ-<Jahr>-<NNN> (qual_number), Feststellungen <Audit>-Fnn, Anforderungen LH-NNN und
--     Arbeitspakete AP-NNN je Projekt. Namen und Zeitpunkte vom Server.
--   · Abläufe als RPC: qaudit_set_status (Start, Einreichen, Zurück), qaudit_release (Siegel), project_release (Lasten-/
--     Pflichtenheft mit Siegel), project_revise, project_pass_gate. Status, Freigabe, Phase, Gates, Lasten-/Pflichtenheft nur dort.
--   · Siegel: Inhalt liefert die App (JSON.stringify ohne Zeit/Name), Zeitpunkt und Name hängt der Server an und rechnet SHA-256 –
--     ergibt exakt die Formel der App (Schlüsselreihenfolge wie lokal). Freigegebene Audits und Heft-Freigaben sind unveränderlich.
--   · Gelöscht wird nichts: Feststellungen, Anforderungen, Meilensteine, Arbeitspakete werden als entfernt markiert.
-- VORAUSSETZUNG: Migrationen core … fmea_pareto (1a–1g).
-- =====================================================================================================

-- =====================================================================================================
-- 0. Hilfen
-- =====================================================================================================
-- Innerhalb einzelner RPCs: Zeilen-Protokoll aus (die RPC schreibt einen eigenen, sprechenden Eintrag)
create or replace function public.audit_quiet() returns boolean language sql stable as $$
  select coalesce(current_setting('allican.audit_quiet', true), '') = 'on'
$$;

-- Protokoll einer Unter-Zeile am übergeordneten Datensatz (entity_id = Audit bzw. Projekt), damit der Verlauf beim Audit/Projekt steht.
-- Argumente: entity_type, Spalte des Elternverweises ('' = fester Eintrag), Elterntabelle bzw. feste ID, Bezeichnungs-Spalte bzw. fester Bezug.
-- changes enthält zusätzlich _t (Tabelle), _id (Zeile) und _label (z. B. Frage, Feststellungs-Nr.) für die Anzeige in der App.
create or replace function public.audit_child_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_entity text := tg_argv[0]; v_pcol text := tg_argv[1]; v_ptab text := tg_argv[2]; v_lcol text := tg_argv[3];
  v_skip text[] := array['created_at', 'created_by', 'updated_at', 'updated_by', 'id', 'org_id'];
  v_new jsonb := to_jsonb(new) - v_skip;
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) - v_skip end;
  v_pid text; v_ref text := ''; v_label text; v_changes jsonb; v_keys text[]; v_action text; v_text text;
begin
  if v_pcol = '' then
    v_pid := v_ptab; v_ref := v_lcol; v_label := coalesce(v_new->>'title', '');
  else
    v_pid := to_jsonb(new)->>v_pcol;
    execute format('select nr from public.%I where id = $1', v_ptab) into v_ref using v_pid::uuid;
    v_label := coalesce(to_jsonb(new)->>v_lcol, '');
    v_new := v_new - v_pcol; v_old := v_old - v_pcol;
  end if;
  if tg_op = 'INSERT' then
    select jsonb_object_agg(k, jsonb_build_object('new', v)) into v_changes from jsonb_each(v_new) e(k, v) where v <> 'null'::jsonb;
    v_action := 'insert'; v_text := 'Angelegt: ' || left(v_label, 80);
  else
    select jsonb_object_agg(k, jsonb_build_object('old', v_old->k, 'new', v_new->k)), array_agg(k order by k) into v_changes, v_keys
    from jsonb_object_keys(v_new) k where (v_old->k) is distinct from (v_new->k);
    if v_changes is null then return new; end if;
    v_action := case when v_keys <@ array['removed'] then 'status' else 'update' end;
    v_text := left(v_label, 80) || ': ' || case when v_keys <@ array['removed'] then 'entfernt' else 'geändert (' || array_to_string(v_keys, ', ') || ')' end;
  end if;
  v_changes := coalesce(v_changes, '{}') || jsonb_build_object('_t', tg_table_name, '_id', to_jsonb(new)->>'id', '_label', left(v_label, 200));
  perform public.audit_append(new.org_id, null, v_entity, coalesce(v_pid, ''), coalesce(v_ref, ''), v_action, v_changes, v_text);
  return new;
end $$;

-- Laufende Nummer je Eltern-Datensatz (Feststellungen, Anforderungen, Arbeitspakete); hält eine Sperre je Eltern-Datensatz
create or replace function public.child_number(p_table text, p_parent_col text, p_parent uuid, p_pattern text) returns integer
language plpgsql security definer set search_path = public as $$
declare v_max int;
begin
  perform pg_advisory_xact_lock(hashtext('child_number:' || p_table || ':' || p_parent::text));
  execute format('select coalesce(max((substring(nr from %L))::int), 0) from public.%I where %I = $1', p_pattern, p_table, p_parent_col) into v_max using p_parent;
  return v_max + 1;
end $$;

-- =====================================================================================================
-- 1. Tabellen
-- =====================================================================================================
-- ---------- Audits ----------
create table if not exists public.audits (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  nr             text not null default '',                                              -- AU-2026-001 (Server)
  kind           text not null check (kind in ('system', 'prozess', 'produkt', 'extern')),
  extern_type    text check (extern_type is null or extern_type in ('zertifizierung', 'ueberwachung', 'rezertifizierung', 'umstellung', 'kunde', 'lieferant')),
  body           text not null default '' check (char_length(body) <= 200),             -- Zertifizierer / Kunde
  title          text not null check (char_length(btrim(title)) between 1 and 200),
  scope          text not null default '' check (char_length(scope) <= 300),
  chapters       jsonb not null default '[]' check (jsonb_typeof(chapters) = 'array'),
  process_id     uuid references public.map_processes (id) on delete restrict,          -- Prozess der Landkarte
  process        text not null default '' check (char_length(process) <= 200),           -- Name als Snapshot bei der Planung
  product_group  text not null default '' check (char_length(product_group) <= 100),
  article        text not null default '' check (char_length(article) <= 200),
  sample         integer check (sample is null or sample between 0 and 100000),
  audit_date     date not null,
  lead           text not null default '' check (char_length(lead) <= 200),
  team           text not null default '' check (char_length(team) <= 500),
  auditee        text not null default '' check (char_length(auditee) <= 500),
  status         text not null default 'geplant' check (status in ('geplant', 'durchfuehrung', 'bericht', 'abgeschlossen')),
  questions      jsonb not null default '[]' check (jsonb_typeof(questions) = 'array'),   -- Fragen aus dem Katalog (Snapshot) + Zusatzfragen
  summary        text not null default '' check (char_length(summary) <= 8000),
  strengths      text not null default '' check (char_length(strengths) <= 8000),
  released_by    text not null default '',                                              -- nur über qaudit_release
  released_at    text not null default '',
  hash           text not null default '',
  release_body   text not null default '',                                              -- versiegelter Inhalt (JSON wie in der App)
  active         boolean not null default true,
  created_at     timestamptz not null default now(),
  created_by     text not null default '',
  updated_at     timestamptz not null default now(),
  updated_by     text not null default '',
  constraint audits_size check (pg_column_size(questions) < 2000000)
);
create index if not exists audits_org_idx on public.audits (org_id, audit_date);

-- ---------- Bewertung je Frage ----------
create table if not exists public.audit_answers (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  audit_id    uuid not null references public.audits (id) on delete restrict,
  qid         text not null check (char_length(qid) between 1 and 80),
  rating      text not null default '' check (rating in ('', 'ok', 'vp', 'neben', 'haupt', 'na')),
  evidence    text not null default '' check (char_length(evidence) <= 4000),
  note        text not null default '' check (char_length(note) <= 4000),
  created_at  timestamptz not null default now(),
  created_by  text not null default '',
  updated_at  timestamptz not null default now(),
  updated_by  text not null default '',
  unique (audit_id, qid)
);

-- ---------- Feststellungen ----------
create table if not exists public.audit_findings (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  audit_id      uuid not null references public.audits (id) on delete restrict,
  nr            text not null default '',                                               -- AU-2026-001-F01 (Server)
  qid           text check (qid is null or char_length(qid) <= 80),
  ref           text not null default '' check (char_length(ref) <= 60),
  kind          text not null check (kind in ('haupt', 'neben', 'vp', 'positiv')),
  text          text not null check (char_length(btrim(text)) between 1 and 4000),
  cause         text not null default '' check (char_length(cause) <= 4000),
  measure       text not null default '' check (char_length(measure) <= 2000),
  owner         text not null default '' check (char_length(owner) <= 200),
  due           date,
  measure_id    text check (measure_id is null or char_length(measure_id) <= 80),          -- Maßnahme im Bestand measures (Text-Verweis)
  defect_class  text not null default '' check (defect_class in ('', 'A', 'B', 'C')),
  effective     text not null default '' check (char_length(effective) <= 4000),
  closed_at     timestamptz,                                                             -- Server-Zeitpunkt
  removed       boolean not null default false,
  created_at    timestamptz not null default now(),
  created_by    text not null default '',
  updated_at    timestamptz not null default now(),
  updated_by    text not null default ''
);
create index if not exists audit_findings_audit_idx on public.audit_findings (org_id, audit_id);

-- ---------- Termine & Fristen ----------
create table if not exists public.audit_events (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  type        text not null check (type in ('rezertifizierung', 'ueberwachung', 'umstellung', 'kundenaudit', 'reklamation', 'managementreview', 'sonstiges')),
  title       text not null check (char_length(btrim(title)) between 1 and 200),
  event_date  date not null,
  owner       text not null default '' check (char_length(owner) <= 200),
  note        text not null default '' check (char_length(note) <= 2000),
  report_id   text check (report_id is null or char_length(report_id) <= 80),              -- 8D (Text-Verweis)
  audit_id    uuid references public.audits (id) on delete restrict,
  done        boolean not null default false,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  created_by  text not null default '',
  updated_at  timestamptz not null default now(),
  updated_by  text not null default ''
);
create index if not exists audit_events_org_idx on public.audit_events (org_id, event_date);

-- ---------- Projekte ----------
create table if not exists public.projects (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null,
  nr               text not null default '',                                            -- PJ-2026-001 (Server)
  cls              text not null check (cls in ('A', 'B')),
  type             text not null check (type in ('produkt', 'prozess', 'organisation', 'kunde')),
  title            text not null check (char_length(btrim(title)) between 1 and 200),
  customer         text not null default '' check (char_length(customer) <= 200),
  product          text not null default '' check (char_length(product) <= 200),
  reason           text not null default '' check (char_length(reason) <= 8000),
  goal             text not null default '' check (char_length(goal) <= 8000),
  scope            text not null default '' check (char_length(scope) <= 8000),
  out_scope        text not null default '' check (char_length(out_scope) <= 8000),
  kpis             text not null default '' check (char_length(kpis) <= 4000),
  sponsor          text not null default '' check (char_length(sponsor) <= 200),
  lead             text not null default '' check (char_length(lead) <= 200),
  team             text not null default '' check (char_length(team) <= 1000),
  start_date       date,
  end_date         date,
  budget           numeric check (budget is null or (budget >= 0 and budget < 1e12)),
  cost_actual      numeric check (cost_actual is null or (cost_actual >= 0 and cost_actual < 1e12)),
  status           text not null default 'aktiv' check (status in ('entwurf', 'aktiv', 'pausiert', 'abgeschlossen', 'abgebrochen')),
  phase            integer not null default 0 check (phase between 0 and 5),            -- nur über project_pass_gate
  gates            jsonb not null default '[]' check (jsonb_typeof(gates) = 'array'),    -- nur über project_pass_gate
  criteria         jsonb not null default '[]' check (jsonb_typeof(criteria) = 'array'),
  competitors      jsonb not null default '[]' check (jsonb_typeof(competitors) = 'array'),
  scores           jsonb not null default '{}' check (jsonb_typeof(scores) = 'object'),
  bench_summary    text not null default '' check (char_length(bench_summary) <= 8000),
  sota             jsonb not null default '[]' check (jsonb_typeof(sota) = 'array'),
  sota_summary     text not null default '' check (char_length(sota_summary) <= 8000),
  patent_search    jsonb not null default '{}' check (jsonb_typeof(patent_search) = 'object'),
  patents          jsonb not null default '[]' check (jsonb_typeof(patents) = 'array'),
  lh               jsonb check (lh is null or jsonb_typeof(lh) = 'object'),               -- Freigabe Lastenheft (nur RPC)
  ph               jsonb check (ph is null or jsonb_typeof(ph) = 'object'),               -- Freigabe Pflichtenheft (nur RPC)
  fmea_project_id  uuid references public.fmea_projects (id) on delete restrict,
  fmea_doc_ids     jsonb not null default '[]' check (jsonb_typeof(fmea_doc_ids) = 'array'),
  lessons          text not null default '' check (char_length(lessons) <= 8000),
  close_note       text not null default '' check (char_length(close_note) <= 8000),
  active           boolean not null default true,
  created_at       timestamptz not null default now(),
  created_by       text not null default '',
  updated_at       timestamptz not null default now(),
  updated_by       text not null default '',
  constraint projects_dates check (start_date is null or end_date is null or end_date >= start_date),
  constraint projects_size check (pg_column_size(criteria) + pg_column_size(competitors) + pg_column_size(sota) + pg_column_size(patents) < 2000000)
);
create index if not exists projects_org_idx on public.projects (org_id);

-- ---------- Anforderungen (Lasten-/Pflichtenheft) ----------
create table if not exists public.project_reqs (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null,
  project_id        uuid not null references public.projects (id) on delete restrict,
  nr                text not null default '',                                           -- LH-001 (Server, je Projekt)
  cat               text not null default '' check (char_length(cat) <= 100),
  kind              text not null default 'muss' check (kind in ('muss', 'soll', 'kann')),
  text              text not null default '' check (char_length(text) <= 4000),
  value             text not null default '' check (char_length(value) <= 1000),
  source            text not null default '' check (char_length(source) <= 1000),
  acceptance        text not null default '' check (char_length(acceptance) <= 2000),
  solution          text not null default '' check (char_length(solution) <= 4000),
  verification      text not null default '' check (char_length(verification) <= 2000),
  verify_status     text not null default 'offen' check (verify_status in ('offen', 'erfuellt', 'teilweise', 'nicht')),
  verify_note       text not null default '' check (char_length(verify_note) <= 2000),
  fmea_function_id  text check (fmea_function_id is null or char_length(fmea_function_id) <= 80),
  removed           boolean not null default false,
  created_at        timestamptz not null default now(),
  created_by        text not null default '',
  updated_at        timestamptz not null default now(),
  updated_by        text not null default ''
);
create index if not exists project_reqs_idx on public.project_reqs (org_id, project_id);

-- ---------- Meilensteine ----------
create table if not exists public.project_milestones (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  project_id  uuid not null references public.projects (id) on delete restrict,
  name        text not null check (char_length(btrim(name)) between 1 and 200),
  due         date,
  owner       text not null default '' check (char_length(owner) <= 200),
  gate        integer check (gate is null or gate between 0 and 5),
  criteria    text not null default '' check (char_length(criteria) <= 2000),
  done_at     timestamptz,
  removed     boolean not null default false,
  created_at  timestamptz not null default now(),
  created_by  text not null default '',
  updated_at  timestamptz not null default now(),
  updated_by  text not null default ''
);
create index if not exists project_milestones_idx on public.project_milestones (org_id, project_id);

-- ---------- Arbeitspakete ----------
create table if not exists public.project_tasks (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  project_id    uuid not null references public.projects (id) on delete restrict,
  nr            text not null default '',                                               -- AP-001 (Server, je Projekt)
  title         text not null check (char_length(btrim(title)) between 1 and 300),
  owner         text not null default '' check (char_length(owner) <= 200),
  start_date    date,
  end_date      date,
  progress      integer not null default 0 check (progress between 0 and 100),
  depends_on    jsonb not null default '[]' check (jsonb_typeof(depends_on) = 'array'),   -- ids anderer Arbeitspakete desselben Projekts
  milestone_id  uuid references public.project_milestones (id) on delete restrict,
  phase         integer not null default 0 check (phase between 0 and 5),
  done_at       timestamptz,
  note          text not null default '' check (char_length(note) <= 2000),
  removed       boolean not null default false,
  created_at    timestamptz not null default now(),
  created_by    text not null default '',
  updated_at    timestamptz not null default now(),
  updated_by    text not null default ''
);
create index if not exists project_tasks_idx on public.project_tasks (org_id, project_id);

-- ---------- Freigaben Lasten-/Pflichtenheft (nur über project_release, nie änderbar) ----------
create table if not exists public.project_releases (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  project_id  uuid not null references public.projects (id) on delete restrict,
  which       text not null check (which in ('lh', 'ph')),
  rev         integer not null check (rev >= 1),
  at          text not null check (at ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$'),
  by_name     text not null,
  reqs        text not null check (char_length(reqs) <= 5000000),                         -- JSON.stringify(reqs) der App (Teil des Siegels)
  hash        text not null check (hash ~ '^[0-9a-f]{64}$'),
  created_at  timestamptz not null default now(),
  unique (project_id, which, rev)
);

-- =====================================================================================================
-- 2. Nummern und Namen vom Server
-- =====================================================================================================
drop trigger if exists aa_number on public.audits;   create trigger aa_number before insert on public.audits   for each row execute function public.qual_number('AU', 'qaudit');
drop trigger if exists aa_number on public.projects; create trigger aa_number before insert on public.projects for each row execute function public.qual_number('PJ', 'projekt');

do $$
declare t text;
begin
  foreach t in array array['audits', 'audit_answers', 'audit_findings', 'audit_events', 'projects', 'project_reqs', 'project_milestones', 'project_tasks'] loop
    execute format('drop trigger if exists aa_actor on public.%I', t);
    execute format('create trigger aa_actor before insert or update on public.%I for each row execute function public.fach_actor()', t);
  end loop;
end $$;

-- =====================================================================================================
-- 3. Regeln je Tabelle (gelten auch für direktes Schreiben)
-- =====================================================================================================
-- ---------- Audits: Status und Freigabe nur über RPC, freigegebene Audits unveränderlich ----------
create or replace function public.audits_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.title := btrim(new.title);
  if new.process_id is not null and (tg_op = 'INSERT' or new.process_id is distinct from old.process_id)
     and not exists (select 1 from public.map_processes p where p.id = new.process_id and p.org_id = new.org_id) then
    raise exception 'Prozess gibt es in der Landkarte nicht' using errcode = '23503';
  end if;
  if tg_op = 'INSERT' then
    if not public.qual_rpc() then
      new.status := 'geplant'; new.released_by := ''; new.released_at := ''; new.hash := ''; new.release_body := '';
    end if;
    return new;
  end if;
  if (new.org_id, new.nr, new.kind) is distinct from (old.org_id, old.nr, old.kind) then
    raise exception 'Firma, Nummer und Art eines Audits sind fest' using errcode = '42501';
  end if;
  if old.status = 'abgeschlossen' and (to_jsonb(new) - array['updated_at', 'updated_by', 'active']) is distinct from (to_jsonb(old) - array['updated_at', 'updated_by', 'active']) then
    raise exception 'Audit ist abgeschlossen und freigegeben – nicht mehr änderbar' using errcode = '42501';
  end if;
  if not public.qual_rpc() then
    new.status := old.status; new.released_by := old.released_by; new.released_at := old.released_at; new.hash := old.hash; new.release_body := old.release_body;
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.audits;
create trigger ab_guard before insert or update on public.audits for each row execute function public.audits_guard();

-- ---------- Bewertungen: nur während Planung/Durchführung; erste Bewertung startet das Audit ----------
create or replace function public.audit_answers_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare a public.audits; v_prev text;
begin
  if tg_op = 'UPDATE' and (new.org_id, new.audit_id, new.qid) is distinct from (old.org_id, old.audit_id, old.qid) then
    raise exception 'Audit und Frage einer Bewertung sind fest' using errcode = '42501';
  end if;
  select * into a from public.audits where id = new.audit_id;
  if a.id is null or a.org_id <> new.org_id then raise exception 'Audit gibt es nicht' using errcode = '23503'; end if;
  if a.status in ('bericht', 'abgeschlossen') then raise exception 'Bewertungen sind nach dem Einreichen des Berichts gesperrt' using errcode = '23514'; end if;
  if not exists (select 1 from jsonb_array_elements(a.questions) q where q->>'id' = new.qid) then
    raise exception 'Frage gibt es in diesem Audit nicht' using errcode = '23503';
  end if;
  if a.status = 'geplant' then
    v_prev := public.qual_begin();
    update public.audits set status = 'durchfuehrung' where id = a.id;
    perform public.qual_end(v_prev);
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.audit_answers;
create trigger ab_guard before insert or update on public.audit_answers for each row execute function public.audit_answers_guard();

-- ---------- Feststellungen: Nummer je Audit, Abschluss nur mit Wirksamkeit (und erledigter Maßnahme bei Abweichungen) ----------
create or replace function public.audit_findings_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare a public.audits; v_n int; v_open text[] := array['cause', 'measure', 'owner', 'due', 'measure_id', 'effective', 'closed_at'];
begin
  new.text := btrim(new.text);
  select * into a from public.audits where id = new.audit_id;
  if a.id is null or a.org_id <> new.org_id then raise exception 'Audit gibt es nicht' using errcode = '23503'; end if;
  if tg_op = 'INSERT' then
    if a.status = 'abgeschlossen' then raise exception 'Audit ist abgeschlossen – keine neuen Feststellungen' using errcode = '23514'; end if;
    v_n := public.child_number('audit_findings', 'audit_id', new.audit_id, '-F(\d{1,4})$');
    new.nr := a.nr || '-F' || lpad(v_n::text, 2, '0');
    new.closed_at := null; new.effective := ''; new.removed := false;
  else
    if (new.org_id, new.audit_id, new.nr) is distinct from (old.org_id, old.audit_id, old.nr) then
      raise exception 'Audit und Nummer einer Feststellung sind fest' using errcode = '42501';
    end if;
    if old.closed_at is not null and (to_jsonb(new) - array['updated_at', 'updated_by']) is distinct from (to_jsonb(old) - array['updated_at', 'updated_by']) then
      raise exception 'Feststellung ist geschlossen – nicht mehr änderbar' using errcode = '42501';
    end if;
    if old.removed and not new.removed then raise exception 'Entfernte Feststellungen bleiben entfernt' using errcode = '42501'; end if;
    if new.removed and not old.removed and (old.measure_id is not null or a.status = 'abgeschlossen') then
      raise exception 'Feststellung mit Maßnahme oder aus einem abgeschlossenen Audit kann nicht entfernt werden' using errcode = '23514';
    end if;
    if a.status = 'abgeschlossen' and (to_jsonb(new) - v_open - array['updated_at', 'updated_by']) is distinct from (to_jsonb(old) - v_open - array['updated_at', 'updated_by']) then
      raise exception 'Audit ist freigegeben – an der Feststellung nur noch Ursache, Maßnahme und Wirksamkeit bearbeiten' using errcode = '42501';
    end if;
    if old.measure_id is not null and new.measure_id is distinct from old.measure_id then
      raise exception 'Verknüpfte Maßnahme einer Feststellung ist fest' using errcode = '42501';
    end if;
    if new.closed_at is not null and old.closed_at is null then
      if btrim(new.effective) = '' then raise exception 'Bitte beschreiben, woran die Wirksamkeit erkannt wurde' using errcode = '23514'; end if;
      if new.kind in ('haupt', 'neben') and not exists (select 1 from public.measures m where m.org_id = new.org_id and m.id::text = new.measure_id and m.done_at is not null and not m.removed) then
        raise exception 'Erst die Maßnahme im Cockpit erledigen – dann Wirksamkeit bestätigen' using errcode = '23514';
      end if;
      new.closed_at := now();
    elsif new.closed_at is null and old.closed_at is not null then
      new.closed_at := old.closed_at;
    end if;
  end if;
  if new.measure_id is not null and (tg_op = 'INSERT' or new.measure_id is distinct from old.measure_id)
     and not exists (select 1 from public.measures m where m.org_id = new.org_id and m.id::text = new.measure_id) then
    raise exception 'Maßnahme gibt es nicht' using errcode = '23503';
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.audit_findings;
create trigger ab_guard before insert or update on public.audit_findings for each row execute function public.audit_findings_guard();

-- ---------- Termine: Verweis auf ein Audit derselben Firma ----------
create or replace function public.audit_events_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.title := btrim(new.title);
  if tg_op = 'UPDATE' and (new.org_id, new.type) is distinct from (old.org_id, old.type) then
    raise exception 'Firma und Art eines Termins sind fest' using errcode = '42501';
  end if;
  if new.audit_id is not null and (tg_op = 'INSERT' or new.audit_id is distinct from old.audit_id)
     and not exists (select 1 from public.audits a where a.id = new.audit_id and a.org_id = new.org_id) then
    raise exception 'Audit gibt es nicht' using errcode = '23503';
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.audit_events;
create trigger ab_guard before insert or update on public.audit_events for each row execute function public.audit_events_guard();

-- ---------- Projekte: Phase, Gates und Heft-Freigaben nur über RPC; „Abgeschlossen“ nur über das Abschluss-Gate ----------
create or replace function public.projects_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.title := btrim(new.title);
  if new.fmea_project_id is not null and (tg_op = 'INSERT' or new.fmea_project_id is distinct from old.fmea_project_id)
     and not exists (select 1 from public.fmea_projects p where p.id = new.fmea_project_id and p.org_id = new.org_id) then
    raise exception 'FMEA-Projekt gibt es nicht' using errcode = '23503';
  end if;
  if tg_op = 'INSERT' then
    if not public.qual_rpc() then
      new.phase := 0; new.gates := '[]'; new.lh := null; new.ph := null;
      if new.status = 'abgeschlossen' then new.status := 'aktiv'; end if;
    end if;
    return new;
  end if;
  if (new.org_id, new.nr, new.cls) is distinct from (old.org_id, old.nr, old.cls) then
    raise exception 'Firma, Nummer und Klasse eines Projekts sind fest' using errcode = '42501';
  end if;
  if not public.qual_rpc() then
    new.phase := old.phase; new.gates := old.gates; new.lh := old.lh; new.ph := old.ph;
    if new.status is distinct from old.status and (new.status = 'abgeschlossen' or old.status = 'abgeschlossen') then
      raise exception 'Abgeschlossen wird ein Projekt nur über das Abschluss-Gate' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.projects;
create trigger ab_guard before insert or update on public.projects for each row execute function public.projects_guard();

-- ---------- Anforderungen: Nummer je Projekt; Lastenheft-/Pflichtenheft-Felder nach Freigabe gesperrt ----------
create or replace function public.project_reqs_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare p public.projects; v_n int;
begin
  select * into p from public.projects where id = new.project_id;
  if p.id is null or p.org_id <> new.org_id then raise exception 'Projekt gibt es nicht' using errcode = '23503'; end if;
  if tg_op = 'INSERT' then
    v_n := public.child_number('project_reqs', 'project_id', new.project_id, '^LH-(\d{1,4})$');
    new.nr := 'LH-' || lpad(v_n::text, 3, '0'); new.removed := false;
    return new;
  end if;
  if (new.org_id, new.project_id, new.nr) is distinct from (old.org_id, old.project_id, old.nr) then
    raise exception 'Projekt und Nummer einer Anforderung sind fest' using errcode = '42501';
  end if;
  if old.removed and not new.removed then raise exception 'Entfernte Anforderungen bleiben entfernt' using errcode = '42501'; end if;
  if p.lh is not null and ((new.text, new.value, new.acceptance, new.kind) is distinct from (old.text, old.value, old.acceptance, old.kind) or (new.removed and not old.removed)) then
    raise exception 'Lastenheft ist freigegeben – für Änderungen erst eine neue Revision anlegen' using errcode = '23514';
  end if;
  if p.ph is not null and (new.solution, new.verification) is distinct from (old.solution, old.verification) then
    raise exception 'Pflichtenheft ist freigegeben – für Änderungen erst eine neue Revision anlegen' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.project_reqs;
create trigger ab_guard before insert or update on public.project_reqs for each row execute function public.project_reqs_guard();

-- ---------- Meilensteine und Arbeitspakete: Verweise innerhalb des Projekts, Zeitpunkte nie in der Zukunft ----------
create or replace function public.project_plan_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_proj uuid; v_n int; v_bad text;
begin
  if not exists (select 1 from public.projects p where p.id = new.project_id and p.org_id = new.org_id) then
    raise exception 'Projekt gibt es nicht' using errcode = '23503';
  end if;
  if tg_op = 'UPDATE' then
    if (new.org_id, new.project_id) is distinct from (old.org_id, old.project_id) then raise exception 'Projekt eines Plan-Eintrags ist fest' using errcode = '42501'; end if;
    if old.removed and not new.removed then raise exception 'Entfernte Plan-Einträge bleiben entfernt' using errcode = '42501'; end if;
  end if;
  if new.done_at is not null and (tg_op = 'INSERT' or old.done_at is null) then new.done_at := least(new.done_at, now()); end if;
  if tg_table_name = 'project_tasks' then
    if tg_op = 'INSERT' then
      v_n := public.child_number('project_tasks', 'project_id', new.project_id, '^AP-(\d{1,4})$');
      new.nr := 'AP-' || lpad(v_n::text, 3, '0');
    elsif new.nr is distinct from old.nr then
      raise exception 'Nummer eines Arbeitspakets ist fest' using errcode = '42501';
    end if;
    if new.start_date is not null and new.end_date is not null and new.end_date < new.start_date then
      raise exception 'Ende eines Arbeitspakets liegt vor dem Start' using errcode = '23514';
    end if;
    if new.milestone_id is not null then
      select project_id into v_proj from public.project_milestones where id = new.milestone_id;
      if v_proj is distinct from new.project_id then raise exception 'Meilenstein gehört nicht zu diesem Projekt' using errcode = '23503'; end if;
    end if;
    -- Vorgänger: Arbeitspakete desselben Projekts (im selben Schreibschritt angelegte sind hier noch nicht sichtbar → nur fremde abweisen)
    select x into v_bad from jsonb_array_elements_text(new.depends_on) x
     where x = new.id::text or x !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or exists (select 1 from public.project_tasks t where t.id::text = x and t.project_id <> new.project_id) limit 1;
    if v_bad is not null then raise exception 'Vorgänger gehört nicht zu diesem Projekt' using errcode = '23503'; end if;
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['project_milestones', 'project_tasks'] loop
    execute format('drop trigger if exists ab_guard on public.%I', t);
    execute format('create trigger ab_guard before insert or update on public.%I for each row execute function public.project_plan_guard()', t);
  end loop;
end $$;

-- ---------- Heft-Freigaben: nur über RPC, nie änderbar ----------
drop trigger if exists ab_guard on public.project_releases;
create trigger ab_guard before insert or update on public.project_releases for each row execute function public.rpc_only_guard('Freigabe Lasten-/Pflichtenheft', 'frozen');

-- =====================================================================================================
-- 4. Audit-Trail: Kopfdaten über audit_row, Unter-Zeilen am Audit bzw. Projekt (audit_child_row)
-- =====================================================================================================
drop trigger if exists zz_audit on public.audits;
create trigger zz_audit after insert or update on public.audits for each row when (not public.audit_quiet()) execute function public.audit_row('qaudit', 'nr');
drop trigger if exists zz_audit on public.projects;
create trigger zz_audit after insert or update on public.projects for each row when (not public.audit_quiet()) execute function public.audit_row('projekt', 'nr');
drop trigger if exists zz_audit on public.audit_answers;
create trigger zz_audit after insert or update on public.audit_answers for each row execute function public.audit_child_row('qaudit', 'audit_id', 'audits', 'qid');
drop trigger if exists zz_audit on public.audit_findings;
create trigger zz_audit after insert or update on public.audit_findings for each row execute function public.audit_child_row('qaudit', 'audit_id', 'audits', 'nr');
drop trigger if exists zz_audit on public.audit_events;
create trigger zz_audit after insert or update on public.audit_events for each row execute function public.audit_child_row('qaudit', '', 'termine', 'Termine');
drop trigger if exists zz_audit on public.project_reqs;
create trigger zz_audit after insert or update on public.project_reqs for each row execute function public.audit_child_row('projekt', 'project_id', 'projects', 'nr');
drop trigger if exists zz_audit on public.project_milestones;
create trigger zz_audit after insert or update on public.project_milestones for each row execute function public.audit_child_row('projekt', 'project_id', 'projects', 'name');
drop trigger if exists zz_audit on public.project_tasks;
create trigger zz_audit after insert or update on public.project_tasks for each row execute function public.audit_child_row('projekt', 'project_id', 'projects', 'nr');

-- =====================================================================================================
-- 5. RPCs (je eine Transaktion; Name und Zeit vom Server)
-- =====================================================================================================
-- Statuswechsel eines Audits: start (geplant → durchfuehrung), submit (→ bericht), back (bericht → durchfuehrung, mit Grund).
-- Die Vollständigkeit des Berichts prüft die App vorher (reportBlockers in src/lib/auditLogic.ts).
create or replace function public.qaudit_set_status(p_audit uuid, p_action text, p_reason text default '')
returns public.audits language plpgsql security definer set search_path = public as $$
declare a public.audits; v_to text; v_text text; v_prev text; v_quiet text;
  L constant jsonb := '{"geplant":"Geplant","durchfuehrung":"In Durchführung","bericht":"Bericht in Prüfung","abgeschlossen":"Abgeschlossen & freigegeben"}';
begin
  select * into a from public.audits where id = p_audit for update;
  if a.id is null or not public.can_edit(a.org_id) then raise exception 'Audit nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if p_action = 'start' and a.status = 'geplant' then
    v_to := 'durchfuehrung'; v_text := 'Status: ' || (L->>a.status) || ' → ' || (L->>v_to);
  elsif p_action = 'submit' and a.status in ('geplant', 'durchfuehrung') then
    v_to := 'bericht'; v_text := 'Status: ' || (L->>a.status) || ' → ' || (L->>v_to) || ' (Bericht zur Freigabe eingereicht)';
  elsif p_action = 'back' and a.status = 'bericht' then
    if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Bitte einen Grund angeben' using errcode = '23514'; end if;
    v_to := 'durchfuehrung'; v_text := 'Bericht zurück an Auditor – „' || left(btrim(p_reason), 300) || '“';
  else
    raise exception 'Statuswechsel % ist im Status % nicht möglich', p_action, a.status using errcode = '23514';
  end if;
  v_prev := public.qual_begin();
  v_quiet := coalesce(current_setting('allican.audit_quiet', true), '');
  perform set_config('allican.audit_quiet', 'on', true);
  update public.audits set status = v_to where id = a.id returning * into a;
  perform set_config('allican.audit_quiet', v_quiet, true);
  perform public.qual_end(v_prev);
  perform public.audit_append(a.org_id, null, 'qaudit', a.id::text, a.nr, 'status', jsonb_build_object('status', jsonb_build_object('new', v_to)), v_text);
  return a;
end $$;

-- Freigabe: p_body = JSON.stringify({nr, kind, date, lead, questions, answers, findings, summary}) der App (ohne Zeit und Name).
-- Der Server hängt releasedAt und releasedBy an und rechnet SHA-256 – dieselbe Formel wie actA.release in src/lib/auditStore.ts.
create or replace function public.qaudit_release(p_audit uuid, p_body text, p_score text default '')
returns public.audits language plpgsql security definer set search_path = public as $$
declare a public.audits; v_at text := public.js_iso(now()); v_by text; v_full text; v_hash text; v_prev text; v_quiet text; j jsonb;
begin
  select * into a from public.audits where id = p_audit for update;
  if a.id is null or not public.can_approve(a.org_id) then raise exception 'Freigeben darf nur, wer das Freigabe-Recht hat' using errcode = '42501'; end if;
  if a.status <> 'bericht' then raise exception 'Nur ein eingereichter Bericht kann freigegeben werden' using errcode = '23514'; end if;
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

-- Lasten-/Pflichtenheft freigeben: p_reqs = JSON.stringify(reqs) der App. Siegel = SHA-256(JSON.stringify({nr, which, reqs, at, by}))
-- wie actP.release in src/lib/projectStore.ts; Revision = Anzahl bisheriger Freigaben dieses Hefts + 1.
create or replace function public.project_release(p_project uuid, p_which text, p_reqs text)
returns public.projects language plpgsql security definer set search_path = public as $$
declare p public.projects; v_at text := public.js_iso(now()); v_by text; v_rev int; v_hash text; v_prev text; v_quiet text; v_n int;
begin
  select * into p from public.projects where id = p_project for update;
  if p.id is null or not public.can_approve(p.org_id) then raise exception 'Freigeben darf nur, wer das Freigabe-Recht hat' using errcode = '42501'; end if;
  if p_which not in ('lh', 'ph') then raise exception 'Unbekanntes Heft' using errcode = '22023'; end if;
  if (p_which = 'lh' and p.lh is not null) or (p_which = 'ph' and p.ph is not null) then raise exception 'Heft ist schon freigegeben' using errcode = '23514'; end if;
  if p_which = 'ph' and p.lh is null then raise exception 'Erst das Lastenheft freigeben' using errcode = '23514'; end if;
  begin
    if jsonb_typeof(p_reqs::jsonb) <> 'array' or jsonb_array_length(p_reqs::jsonb) = 0 then raise exception 'x'; end if;
  exception when others then raise exception 'Ungültiger Freigabe-Stand (keine Anforderungen)' using errcode = '22023';
  end;
  v_n := jsonb_array_length(p_reqs::jsonb);
  if v_n <> (select count(*) from public.project_reqs r where r.project_id = p.id and not r.removed) then
    raise exception 'Freigabe-Stand passt nicht zu den gespeicherten Anforderungen – bitte neu laden' using errcode = '40001';
  end if;
  select coalesce(max(rev), 0) + 1 into v_rev from public.project_releases where project_id = p.id and which = p_which;
  v_by := public.actor_name(p.org_id);
  v_hash := public.sha256_hex('{"nr":' || to_json(p.nr)::text || ',"which":' || to_json(p_which)::text || ',"reqs":' || p_reqs
                              || ',"at":' || to_json(v_at)::text || ',"by":' || to_json(v_by)::text || '}');
  v_prev := public.qual_begin();
  insert into public.project_releases (org_id, project_id, which, rev, at, by_name, reqs, hash) values (p.org_id, p.id, p_which, v_rev, v_at, v_by, p_reqs, v_hash);
  v_quiet := coalesce(current_setting('allican.audit_quiet', true), '');
  perform set_config('allican.audit_quiet', 'on', true);
  if p_which = 'lh' then
    update public.projects set lh = jsonb_build_object('by', v_by, 'at', v_at, 'hash', v_hash, 'rev', v_rev) where id = p.id returning * into p;
  else
    update public.projects set ph = jsonb_build_object('by', v_by, 'at', v_at, 'hash', v_hash, 'rev', v_rev) where id = p.id returning * into p;
  end if;
  perform set_config('allican.audit_quiet', v_quiet, true);
  perform public.qual_end(v_prev);
  perform public.audit_append(p.org_id, null, 'projekt', p.id::text, p.nr, 'status', jsonb_build_object(p_which, jsonb_build_object('new', v_rev), 'hash', jsonb_build_object('new', v_hash)),
    case p_which when 'lh' then 'Lastenheft' else 'Pflichtenheft' end || ' freigegeben (Rev. ' || v_rev || ') durch ' || v_by || ' – ' || v_n || ' Anforderungen · SHA-256 ' || left(v_hash, 16) || '…');
  return p;
end $$;

-- Heft zur Überarbeitung öffnen (Lastenheft öffnet auch das Pflichtenheft). Die Freigaben bleiben in project_releases archiviert.
create or replace function public.project_revise(p_project uuid, p_which text, p_reason text)
returns public.projects language plpgsql security definer set search_path = public as $$
declare p public.projects; v_prev text; v_quiet text;
begin
  select * into p from public.projects where id = p_project for update;
  if p.id is null or not public.can_edit(p.org_id) then raise exception 'Projekt nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if (p_which = 'lh' and p.lh is null) or (p_which = 'ph' and p.ph is null) or p_which not in ('lh', 'ph') then raise exception 'Heft ist nicht freigegeben' using errcode = '23514'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Bitte einen Grund angeben (mindestens 5 Zeichen)' using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  v_quiet := coalesce(current_setting('allican.audit_quiet', true), '');
  perform set_config('allican.audit_quiet', 'on', true);
  if p_which = 'lh' then update public.projects set lh = null, ph = null where id = p.id returning * into p;
  else update public.projects set ph = null where id = p.id returning * into p; end if;
  perform set_config('allican.audit_quiet', v_quiet, true);
  perform public.qual_end(v_prev);
  perform public.audit_append(p.org_id, null, 'projekt', p.id::text, p.nr, 'update', jsonb_build_object(p_which, jsonb_build_object('new', null)),
    case p_which when 'lh' then 'Lastenheft (und damit Pflichtenheft)' else 'Pflichtenheft' end || ' zur Überarbeitung geöffnet – Grund: „' || left(btrim(p_reason), 300) || '“');
  return p;
end $$;

-- Phasen-Gate: A-Projekte entscheidet, wer das Freigabe-Recht hat; B-Projekte Bearbeiter+. Die Gate-Prüfungen macht die App vorher
-- (gateChecks in src/lib/projectLogic.ts). Letzte Phase (A: 5, B: 3) → Projekt abgeschlossen.
create or replace function public.project_pass_gate(p_project uuid, p_note text default '')
returns public.projects language plpgsql security definer set search_path = public as $$
declare p public.projects; v_last int; v_by text; v_note text := btrim(coalesce(p_note, '')); v_prev text; v_quiet text; v_was int;
  NA constant text[] := array['Projektauftrag', 'Analyse', 'Lastenheft', 'Konzept & Planung', 'Umsetzung & Verifizierung', 'Abschluss'];
  NB constant text[] := array['Projektauftrag', 'Aktionsplan', 'Umsetzung', 'Abschluss'];
begin
  select * into p from public.projects where id = p_project for update;
  if p.id is null or not public.can_edit(p.org_id) then raise exception 'Projekt nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if p.cls = 'A' and not public.can_approve(p.org_id) then raise exception 'Gates von A-Projekten entscheidet, wer das Freigabe-Recht hat' using errcode = '42501'; end if;
  if p.status in ('abgeschlossen', 'abgebrochen') then raise exception 'Projekt ist % – kein Gate mehr möglich', p.status using errcode = '23514'; end if;
  if char_length(v_note) > 2000 then raise exception 'Notiz höchstens 2000 Zeichen' using errcode = '23514'; end if;
  v_last := case p.cls when 'A' then 5 else 3 end;
  v_by := public.actor_name(p.org_id);
  v_was := p.phase;
  v_prev := public.qual_begin();
  v_quiet := coalesce(current_setting('allican.audit_quiet', true), '');
  perform set_config('allican.audit_quiet', 'on', true);
  update public.projects set gates = gates || jsonb_build_array(jsonb_build_object('phase', p.phase, 'passedAt', public.js_iso(now()), 'passedBy', v_by, 'note', v_note)),
         phase = case when p.phase >= v_last then phase else phase + 1 end,
         status = case when p.phase >= v_last then 'abgeschlossen' else status end
   where id = p.id returning * into p;
  perform set_config('allican.audit_quiet', v_quiet, true);
  perform public.qual_end(v_prev);
  perform public.audit_append(p.org_id, null, 'projekt', p.id::text, p.nr, 'status', jsonb_build_object('phase', jsonb_build_object('old', v_was, 'new', p.phase), 'status', jsonb_build_object('new', p.status)),
    case when v_was >= v_last then 'Projekt abgeschlossen – Abschluss-Gate durch ' || v_by || case when v_note <> '' then ': „' || left(v_note, 300) || '“' else '' end
         else 'Gate ' || (v_was + 1) || ' bestanden: ' || (case p.cls when 'A' then NA else NB end)[v_was + 1] || ' → ' || (case p.cls when 'A' then NA else NB end)[v_was + 2]
              || ' (Entscheidung ' || v_by || case when v_note <> '' then ': ' || left(v_note, 300) else '' end || ')' end);
  return p;
end $$;

-- Siegel prüfen (Server-Seite): stimmen gespeicherter Inhalt und Siegel noch überein?
create or replace function public.audits_projekte_verify(p_org uuid) returns table (kind text, id uuid, ok boolean)
language sql stable security definer set search_path = public as $$
  select 'audit', a.id, a.hash = public.sha256_hex(a.release_body)
                     and right(a.release_body, char_length(',"releasedAt":' || to_json(a.released_at)::text || ',"releasedBy":' || to_json(a.released_by)::text || '}'))
                         = ',"releasedAt":' || to_json(a.released_at)::text || ',"releasedBy":' || to_json(a.released_by)::text || '}'
    from public.audits a where a.org_id = p_org and a.status = 'abgeschlossen' and public.can_view_quality(p_org)
  union all
  select 'projekt', r.id, r.hash = public.sha256_hex('{"nr":' || to_json(p.nr)::text || ',"which":' || to_json(r.which)::text || ',"reqs":' || r.reqs
                                                     || ',"at":' || to_json(r.at)::text || ',"by":' || to_json(r.by_name)::text || '}')
    from public.project_releases r join public.projects p on p.id = r.project_id where r.org_id = p_org and public.can_view_quality(p_org)
$$;

-- =====================================================================================================
-- 6. Row Level Security: lesen alle außer Meldern (wie die Bereiche „Audits“ und „Projekte“), schreiben ab Bearbeiter
-- =====================================================================================================
do $$
declare t text;
begin
  foreach t in array array['audits', 'audit_answers', 'audit_findings', 'audit_events', 'projects', 'project_reqs', 'project_milestones', 'project_tasks', 'project_releases'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists p_select on public.%I', t);
    execute format('create policy p_select on public.%I for select using (public.can_view_quality(org_id))', t);
  end loop;
  foreach t in array array['audits', 'audit_answers', 'audit_findings', 'audit_events', 'projects', 'project_reqs', 'project_milestones', 'project_tasks'] loop
    execute format('drop policy if exists p_insert on public.%I', t);
    execute format('create policy p_insert on public.%I for insert with check (public.can_edit(org_id))', t);
    execute format('drop policy if exists p_update on public.%I', t);
    execute format('create policy p_update on public.%I for update using (public.can_edit(org_id)) with check (public.can_edit(org_id))', t);
  end loop;
end $$;

-- =====================================================================================================
-- 7. Löschsperre, Härtung, Rechte
-- =====================================================================================================
do $$
declare t text;
begin
  foreach t in array array['audits', 'audit_answers', 'audit_findings', 'audit_events', 'projects', 'project_reqs', 'project_milestones', 'project_tasks', 'project_releases'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_no_delete', t);
    execute format('create trigger %I before delete on public.%I for each row execute function public.no_delete()', t || '_no_delete', t);
    perform public.core_harden(('public.' || t)::regclass);
  end loop;
end $$;

do $$
declare f text;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.audits, public.audit_answers, public.audit_findings, public.audit_events, public.projects, public.project_reqs,
                  public.project_milestones, public.project_tasks, public.project_releases from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select, insert, update on public.audits, public.audit_answers, public.audit_findings, public.audit_events, public.projects,
                                    public.project_reqs, public.project_milestones, public.project_tasks to authenticated;
    grant select on public.project_releases to authenticated;
    revoke insert, update on public.project_releases from authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select on public.audits, public.audit_answers, public.audit_findings, public.audit_events, public.projects, public.project_reqs,
                    public.project_milestones, public.project_tasks, public.project_releases to service_role;
  end if;
  foreach f in array array['public.qaudit_set_status(uuid, text, text)', 'public.qaudit_release(uuid, text, text)', 'public.project_release(uuid, text, text)',
                           'public.project_revise(uuid, text, text)', 'public.project_pass_gate(uuid, text)', 'public.audits_projekte_verify(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- interne Hilfe: Nummern nur über die Trigger
  execute 'revoke all on function public.child_number(text, text, uuid, text) from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function public.child_number(text, text, uuid, text) from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on function public.child_number(text, text, uuid, text) from authenticated'; end if;
end $$;
