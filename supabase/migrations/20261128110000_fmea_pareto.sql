-- =====================================================================================================
-- ALL I CAN · FMEA & Produkt-Pareto (AP 1, Teilschritt 1g) · Supabase / PostgreSQL 15+
-- FMEA-Ordner (Projekte, FMEA-Dokumente, Fehlerketten, Bausteinbibliothek, unveränderliche Versionen) und Produkt-Pareto
-- (Liefermengen, Bewertung je Produktgruppe und Jahr, signierte Quartals-/Jahresabschlüsse).
-- Läuft nach allen Migrationen aus 1a–1f. Wiederholbar.
--
--   · Bereichs-Schalter im Frontend: fmea (fmea_projects, fmea_docs, fmea_rows, fmea_blocks, fmea_versions),
--     pareto (deliveries, pareto_sheets, pareto_releases).
--     Innerhalb von „fmea“ echte Fremdschlüssel (Projekt → FMEA → Fehlerketten/Versionen, Variante → Familie, Zeile → Familien-Zeile).
--     Verweise über den Bereich hinaus sind Text (source_report_id, Artikel product_key/variant_key, Pareto-Schlüssel der Maßnahmen).
--   · Struktur, Funktionen, Team, Meetings, Bewertung und Umfang einer FMEA liegen als jsonb im Dokument (werden immer gemeinsam
--     bearbeitet); Fehlerketten sind eigene Zeilen (zwei Personen überschreiben sich nicht).
--   · Nummern vom Server: PRJ-/FMEA-<Jahr>-<NNN> (qual_number aus 1e), Fehlerketten P-<NNN> fortlaufend je Firma.
--   · Name der handelnden Person setzt der Server (fach_actor, actor_name).
--   · Abläufe als RPC (ganz oder gar nicht): fmea_confirm (Team-Bestätigung), fmea_submit, fmea_release (Version mit Siegel),
--     fmea_new_revision, deliveries_import, deliveries_clear, pareto_release.
--     Status, Revision und offene Team-Bestätigungen einer FMEA sowie der Status ihrer Fehlerketten sind nur über diese RPCs
--     änderbar – außer dem Rücksprung „In Arbeit“ bei inhaltlicher Änderung (wie in der App, setzt der Server selbst).
--   · Siegel: Inhalt (Snapshot) liefert die App in derselben Form wie lokal; Zeitpunkt, Name und SHA-256 setzt der Server –
--     nach derselben Formel, mit der die App „Prüfsumme prüfen“ rechnet. Versionen und Pareto-Abschlüsse sind nie änderbar.
--   · Gelöscht wird nichts: Fehlerketten und Liefermengen werden als entfernt markiert, Projekte, FMEA und Bausteine deaktiviert.
-- VORAUSSETZUNG: Migrationen core … pruefen_misbook (1a–1f).
-- =====================================================================================================

-- =====================================================================================================
-- 0. Hilfen
-- =====================================================================================================
-- Zeitpunkt exakt wie Date.prototype.toISOString() (Millisekunden, UTC) – Teil der Siegel-Formeln der App
create or replace function public.js_iso(p timestamptz) returns text language sql immutable as $$
  select to_char(p at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;
create or replace function public.sha256_hex(p text) returns text language sql immutable as $$
  select encode(sha256(convert_to(coalesce(p, ''), 'UTF8')), 'hex')
$$;
-- Statuswechsel innerhalb der FMEA-RPCs: Fehlerketten nicht einzeln protokollieren (ein Eintrag am Dokument genügt)
create or replace function public.fmea_bulk() returns boolean language sql stable as $$
  select coalesce(current_setting('allican.fmea_bulk', true), '') = 'on'
$$;

-- =====================================================================================================
-- 1. Tabellen
-- =====================================================================================================
-- ---------- FMEA-Projekte ----------
create table if not exists public.fmea_projects (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  nr           text not null default '',                                                -- PRJ-2026-001 (Server)
  name         text not null check (char_length(btrim(name)) between 1 and 200),
  customer     text not null default '' check (char_length(customer) <= 200),
  product      text not null default '' check (char_length(product) <= 200),
  product_key  text check (product_key is null or char_length(product_key) <= 80),        -- Artikelstamm (Text-Verweis)
  variant_key  text check (variant_key is null or char_length(variant_key) <= 80),
  description  text not null default '' check (char_length(description) <= 4000),
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  created_by   text not null default '',
  updated_at   timestamptz not null default now(),
  updated_by   text not null default ''
);
create index if not exists fmea_projects_org_idx on public.fmea_projects (org_id);

-- ---------- FMEA-Dokumente ----------
create table if not exists public.fmea_docs (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null,
  nr                text not null default '',                                           -- FMEA-2026-001 (Server)
  project_id        uuid references public.fmea_projects (id) on delete restrict,
  type              text not null check (type in ('pfmea', 'dfmea')),
  kind              text not null default 'standard' check (kind in ('standard', 'familie', 'variante')),
  parent_id         uuid references public.fmea_docs (id) on delete restrict,          -- Variante → Familie
  title             text not null check (char_length(btrim(title)) between 1 and 200),
  status            text not null default 'in_arbeit' check (status in ('offen', 'in_arbeit', 'in_pruefung', 'freigegeben')),
  rev               integer not null default 1 check (rev between 1 and 999),
  scope             jsonb not null default '{}' check (jsonb_typeof(scope) = 'object'),
  team              jsonb not null default '[]' check (jsonb_typeof(team) = 'array'),
  nodes             jsonb not null default '[]' check (jsonb_typeof(nodes) = 'array'),
  functions         jsonb not null default '[]' check (jsonb_typeof(functions) = 'array'),
  meetings          jsonb not null default '[]' check (jsonb_typeof(meetings) = 'array'),
  review            jsonb not null default '{}' check (jsonb_typeof(review) = 'object'),
  questions         jsonb not null default '{}' check (jsonb_typeof(questions) = 'object'),
  summary           text not null default '' check (char_length(summary) <= 8000),
  conclusion        text not null default '' check (char_length(conclusion) <= 8000),
  residual_accepted boolean not null default false,
  pending_confirms  jsonb not null default '[]' check (jsonb_typeof(pending_confirms) = 'array'),   -- nur über fmea_confirm
  active            boolean not null default true,
  created_at        timestamptz not null default now(),
  created_by        text not null default '',
  updated_at        timestamptz not null default now(),
  updated_by        text not null default '',
  constraint fmea_docs_parent check ((kind = 'variante') = (parent_id is not null)),
  constraint fmea_docs_size check (pg_column_size(nodes) + pg_column_size(functions) + pg_column_size(team) + pg_column_size(meetings) < 2000000)
);
create index if not exists fmea_docs_org_idx on public.fmea_docs (org_id, project_id);

-- ---------- Fehlerketten ----------
create table if not exists public.fmea_rows (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null,
  doc_id            uuid not null references public.fmea_docs (id) on delete restrict,
  nr                text not null default '',                                           -- P-001 (Server, fortlaufend je Firma)
  step              text not null default '' check (char_length(step) <= 300),
  effect            text not null default '' check (char_length(effect) <= 2000),
  cause             text not null default '' check (char_length(cause) <= 2000),
  controls          text not null default '' check (char_length(controls) <= 2000),
  b                 integer not null default 5 check (b between 1 and 10),
  a                 integer not null default 5 check (a between 1 and 10),
  e                 integer not null default 5 check (e between 1 and 10),
  measure           text not null default '' check (char_length(measure) <= 2000),
  owner             text not null default '' check (char_length(owner) <= 200),
  due               date,
  status            text not null default 'in_arbeit' check (status in ('offen', 'in_arbeit', 'in_pruefung', 'freigegeben')),
  source_report_id  text check (source_report_id is null or char_length(source_report_id) <= 80),   -- 8D (Text-Verweis)
  node_id           text check (node_id is null or char_length(node_id) <= 80),                     -- Strukturelement im Dokument
  function_id       text check (function_id is null or char_length(function_id) <= 80),
  failure_mode      text not null default '' check (char_length(failure_mode) <= 2000),
  effect_own        text not null default '' check (char_length(effect_own) <= 2000),
  effect_customer   text not null default '' check (char_length(effect_customer) <= 2000),
  effect_user       text not null default '' check (char_length(effect_user) <= 2000),
  cause_element     text not null default '' check (char_length(cause_element) <= 200),
  prevention        text not null default '' check (char_length(prevention) <= 2000),
  special           text not null default '' check (special in ('', 'sicherheit', 'gesetz', 'kunde')),
  action_status     text not null default 'offen' check (action_status in ('offen', 'in_entscheidung', 'in_umsetzung', 'abgeschlossen', 'verworfen')),
  done_date         date,
  evidence          text not null default '' check (char_length(evidence) <= 2000),
  b2                integer check (b2 between 1 and 10),
  a2                integer check (a2 between 1 and 10),
  e2                integer check (e2 between 1 and 10),
  justification     text not null default '' check (char_length(justification) <= 2000),
  rev               integer not null default 1 check (rev >= 1),
  base_row_id       uuid references public.fmea_rows (id) on delete restrict,          -- Familien-Zeile einer Variante
  base_rev          integer check (base_rev >= 1),
  block_id          text check (block_id is null or char_length(block_id) <= 80),     -- Herkunft aus Baustein
  removed           boolean not null default false,
  created_at        timestamptz not null default now(),
  created_by        text not null default '',
  updated_at        timestamptz not null default now(),
  updated_by        text not null default ''
);
create index if not exists fmea_rows_doc_idx on public.fmea_rows (org_id, doc_id);

-- ---------- Bausteinbibliothek ----------
create table if not exists public.fmea_blocks (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  name         text not null check (char_length(btrim(name)) between 1 and 200),
  category     text not null default 'Allgemein' check (char_length(category) <= 100),
  type         text not null check (type in ('pfmea', 'dfmea')),
  description  text not null default '' check (char_length(description) <= 2000),
  node_kind    text not null default '' check (char_length(node_kind) <= 40),
  functions    jsonb not null default '[]' check (jsonb_typeof(functions) = 'array'),   -- [{text, requirement}]
  chains       jsonb not null default '[]' check (jsonb_typeof(chains) = 'array'),      -- [{fn, failureMode, …, b, a, e}]
  uses         integer not null default 0 check (uses >= 0),
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  created_by   text not null default '',
  updated_at   timestamptz not null default now(),
  updated_by   text not null default ''
);
create index if not exists fmea_blocks_org_idx on public.fmea_blocks (org_id);

-- ---------- Freigegebene Versionen (nur über fmea_release, nie änderbar) ----------
create table if not exists public.fmea_versions (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  doc_id       uuid not null references public.fmea_docs (id) on delete restrict,
  label        text not null check (label ~ '^V\d{1,3}\.0$'),
  rev          integer not null check (rev >= 1),
  ts           text not null check (ts ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$'),   -- wie toISOString() (Teil des Siegels)
  role         text not null default '',
  by_name      text not null default '',
  note         text not null default '' check (char_length(note) <= 2000),
  snapshot     text not null check (char_length(snapshot) <= 10000000),
  confirms     jsonb not null default '[]' check (jsonb_typeof(confirms) = 'array'),
  hash         text not null check (hash ~ '^[0-9a-f]{64}$'),
  created_at   timestamptz not null default now()
);
create index if not exists fmea_versions_doc_idx on public.fmea_versions (org_id, doc_id, rev);

-- ---------- Liefermengen (Import, nur über RPC) ----------
create table if not exists public.deliveries (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  year           integer not null check (year between 2000 and 2999),
  q              smallint not null check (q between 1 and 4),
  aufnr          text not null default '' check (char_length(aufnr) <= 60),
  qty            numeric not null check (qty >= 0 and qty < 1e12),
  artnr          text not null default '' check (char_length(artnr) <= 80),
  product_group  text not null check (char_length(btrim(product_group)) between 1 and 40),
  removed        boolean not null default false,
  removed_at     timestamptz,
  removed_by     text,
  created_at     timestamptz not null default now(),
  created_by     text not null default ''
);
create index if not exists deliveries_org_idx on public.deliveries (org_id, year, product_group) where not removed;

-- ---------- Pareto-Bewertung je Produktgruppe und Jahr ----------
create table if not exists public.pareto_sheets (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  sheet_key      text not null check (sheet_key ~ '^\d{4}-.{1,40}$'),                     -- sheetId(year, group) der App
  year           integer not null check (year between 2000 and 2999),
  product_group  text not null check (char_length(btrim(product_group)) between 1 and 40),
  follow_up      text not null default '' check (char_length(follow_up) <= 200),
  comment        text not null default '' check (char_length(comment) <= 4000),
  limit_value    numeric,
  items          jsonb not null default '{}' check (jsonb_typeof(items) = 'object'),       -- {Fehlerbild: ParetoItem}
  created_at     timestamptz not null default now(),
  created_by     text not null default '',
  updated_at     timestamptz not null default now(),
  updated_by     text not null default '',
  constraint pareto_sheets_key check (sheet_key = year::text || '-' || product_group),
  unique (org_id, sheet_key)
);

-- ---------- Pareto-Abschlüsse (nur über pareto_release, nie änderbar) ----------
create table if not exists public.pareto_releases (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  release_key    text not null,                                                          -- releaseId(year, period, group) der App
  year           integer not null check (year between 2000 and 2999),
  period         text not null check (period in ('J', 'Q1', 'Q2', 'Q3', 'Q4')),
  product_group  text not null check (char_length(btrim(product_group)) between 1 and 40),
  basis          text not null check (basis in ('reklamation', 'alle')),
  mode           text not null check (mode in ('stk', 'anzahl')),
  version        integer not null check (version >= 1),
  released_at    text not null check (released_at ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$'),
  by_name        text not null,
  reason         text not null default '' check (char_length(reason) <= 1000),
  snap           text not null check (char_length(snap) <= 20000000),                     -- JSON.stringify(snap) der App (Teil des Siegels)
  hash           text not null check (hash ~ '^[0-9a-f]{64}$'),
  created_at     timestamptz not null default now(),
  constraint pareto_releases_key check (release_key = year::text || '-' || product_group || '-' || period),
  unique (org_id, release_key, version)
);

-- =====================================================================================================
-- 2. Nummern und Namen vom Server
-- =====================================================================================================
drop trigger if exists aa_number on public.fmea_projects; create trigger aa_number before insert on public.fmea_projects for each row execute function public.qual_number('PRJ', 'fmea_project');
drop trigger if exists aa_number on public.fmea_docs;     create trigger aa_number before insert on public.fmea_docs     for each row execute function public.qual_number('FMEA', 'fmea_doc');

-- Fehlerketten: P-<NNN> fortlaufend je Firma (wie bisher in der App); eigene Nummer nur für den Betreiber (Demo-Daten)
create or replace function public.fmea_row_number() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_max int; v_n int;
begin
  perform pg_advisory_xact_lock(hashtext('fmea_row_number:' || new.org_id::text));
  if public.is_operator() and coalesce(new.nr, '') ~ '^P-\d{1,9}$' then
    insert into public.org_counters as c (org_id, counter_key, year, value) values (new.org_id, 'fmea', 0, substring(new.nr from 3)::int)
    on conflict (org_id, counter_key, year) do update set value = greatest(c.value, excluded.value), updated_at = now();
    return new;
  end if;
  select coalesce(max(substring(nr from '^P-(\d{1,9})$')::int), 0) into v_max from public.fmea_rows where org_id = new.org_id;
  insert into public.org_counters as c (org_id, counter_key, year, value) values (new.org_id, 'fmea', 0, v_max + 1)
  on conflict (org_id, counter_key, year) do update set value = greatest(c.value + 1, v_max + 1), updated_at = now()
  returning c.value into v_n;
  new.nr := 'P-' || lpad(v_n::text, 3, '0');
  return new;
end $$;
drop trigger if exists aa_number on public.fmea_rows;
create trigger aa_number before insert on public.fmea_rows for each row execute function public.fmea_row_number();

do $$
declare t text;
begin
  foreach t in array array['fmea_projects', 'fmea_docs', 'fmea_rows', 'fmea_blocks', 'pareto_sheets'] loop
    execute format('drop trigger if exists aa_actor on public.%I', t);
    execute format('create trigger aa_actor before insert or update on public.%I for each row execute function public.fach_actor()', t);
  end loop;
end $$;

-- =====================================================================================================
-- 3. Regeln je Tabelle (gelten auch für direktes Schreiben)
-- =====================================================================================================
-- ---------- Projekte: Firma und Nummer fest ----------
create or replace function public.fmea_projects_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.name := btrim(new.name);
  if tg_op = 'UPDATE' and (new.org_id, new.nr) is distinct from (old.org_id, old.nr) then
    raise exception 'Firma und Nummer eines FMEA-Projekts sind fest' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.fmea_projects;
create trigger ab_guard before insert or update on public.fmea_projects for each row execute function public.fmea_projects_guard();

-- ---------- FMEA-Dokumente: Status, Revision und Bestätigungen nur über RPC; Verweise innerhalb der Firma ----------
create or replace function public.fmea_docs_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_parent public.fmea_docs;
begin
  new.title := btrim(new.title);
  if tg_op = 'INSERT' then
    if not public.qual_rpc() then
      new.status := 'in_arbeit'; new.rev := 1; new.pending_confirms := '[]';
    end if;
    if new.project_id is not null and not exists (select 1 from public.fmea_projects p where p.id = new.project_id and p.org_id = new.org_id) then
      raise exception 'FMEA-Projekt gibt es nicht' using errcode = '23503';
    end if;
    if new.parent_id is not null then
      select * into v_parent from public.fmea_docs where id = new.parent_id;
      if v_parent.id is null or v_parent.org_id <> new.org_id then raise exception 'Familien-FMEA gibt es nicht' using errcode = '23503'; end if;
      if v_parent.kind <> 'familie' then raise exception 'Eine Variante braucht eine Familien-FMEA' using errcode = '23514'; end if;
    end if;
    return new;
  end if;
  if (new.org_id, new.nr, new.type, new.kind, new.parent_id) is distinct from (old.org_id, old.nr, old.type, old.kind, old.parent_id) then
    raise exception 'Firma, Nummer, Art und Familie einer FMEA sind fest' using errcode = '42501';
  end if;
  if new.project_id is distinct from old.project_id and new.project_id is not null
     and not exists (select 1 from public.fmea_projects p where p.id = new.project_id and p.org_id = new.org_id) then
    raise exception 'FMEA-Projekt gibt es nicht' using errcode = '23503';
  end if;
  if not public.qual_rpc() then
    new.status := old.status; new.rev := old.rev; new.pending_confirms := old.pending_confirms;
    -- Inhalt geändert, während die FMEA zur Freigabe eingereicht ist → wieder „In Arbeit“ (wie in der App)
    if old.status = 'in_pruefung' and (to_jsonb(new) - array['updated_at', 'updated_by', 'status', 'active'])
                                      is distinct from (to_jsonb(old) - array['updated_at', 'updated_by', 'status', 'active']) then
      new.status := 'in_arbeit';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.fmea_docs;
create trigger ab_guard before insert or update on public.fmea_docs for each row execute function public.fmea_docs_guard();

-- ---------- Fehlerketten: Status nur über RPC; inhaltliche Änderung → „In Arbeit“ (Zeile und Dokument) ----------
create or replace function public.fmea_rows_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_doc public.fmea_docs;
begin
  if tg_op = 'INSERT' then
    select * into v_doc from public.fmea_docs where id = new.doc_id;
    if v_doc.id is null or v_doc.org_id <> new.org_id then raise exception 'FMEA gibt es nicht' using errcode = '23503'; end if;
    if not public.qual_rpc() then new.status := 'in_arbeit'; end if;
    new.removed := false;
  else
    if (new.org_id, new.doc_id, new.nr) is distinct from (old.org_id, old.doc_id, old.nr) then
      raise exception 'Firma, FMEA und Nummer einer Fehlerkette sind fest' using errcode = '42501';
    end if;
    if old.removed and new.removed then
      if (to_jsonb(new) - array['updated_at', 'updated_by']) is distinct from (to_jsonb(old) - array['updated_at', 'updated_by']) then
        raise exception 'Entfernte Fehlerketten sind gesperrt' using errcode = '42501';
      end if;
    end if;
    if not public.qual_rpc() then
      new.status := case when (to_jsonb(new) - array['updated_at', 'updated_by', 'status'])
                              is distinct from (to_jsonb(old) - array['updated_at', 'updated_by', 'status']) then 'in_arbeit' else old.status end;
    end if;
  end if;
  if new.base_row_id is not null and (tg_op = 'INSERT' or new.base_row_id is distinct from old.base_row_id)
     and not exists (select 1 from public.fmea_rows r where r.id = new.base_row_id and r.org_id = new.org_id) then
    raise exception 'Familien-Zeile gibt es nicht' using errcode = '23503';
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.fmea_rows;
create trigger ab_guard before insert or update on public.fmea_rows for each row execute function public.fmea_rows_guard();

-- Nach einer Änderung an Fehlerketten: eingereichte bzw. freigegebene FMEA wieder „In Arbeit“ (neue Freigabe nötig, wie in der App)
create or replace function public.fmea_rows_touch_doc() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_prev text;
begin
  if public.qual_rpc() then return new; end if;
  if tg_op = 'UPDATE' and new.status = old.status and new.status <> 'in_arbeit' then return new; end if;   -- nichts Inhaltliches
  v_prev := public.qual_begin();
  update public.fmea_docs set status = 'in_arbeit'
   where id = new.doc_id and (status = 'in_pruefung' or (tg_op = 'UPDATE' and status = 'freigegeben'));
  perform public.qual_end(v_prev);
  return new;
end $$;
drop trigger if exists ba_touch_doc on public.fmea_rows;
create trigger ba_touch_doc after insert or update on public.fmea_rows for each row execute function public.fmea_rows_touch_doc();

-- ---------- Bausteine: Firma fest, Nutzungszähler nur aufwärts ----------
create or replace function public.fmea_blocks_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.name := btrim(new.name);
  if tg_op = 'UPDATE' then
    if new.org_id <> old.org_id then raise exception 'Firma eines Bausteins ist fest' using errcode = '42501'; end if;
    if new.uses < old.uses then new.uses := old.uses; end if;
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.fmea_blocks;
create trigger ab_guard before insert or update on public.fmea_blocks for each row execute function public.fmea_blocks_guard();

-- ---------- Versionen, Liefermengen, Abschlüsse: nur über RPC ----------
create or replace function public.rpc_only_guard() returns trigger language plpgsql as $$
begin
  if not public.qual_rpc() then raise exception '% nur über die vorgesehene Funktion', tg_argv[0] using errcode = '42501'; end if;
  if tg_op = 'UPDATE' and tg_argv[1] = 'frozen' then raise exception '% ist unveränderlich', tg_argv[0] using errcode = '42501'; end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.fmea_versions;
create trigger ab_guard before insert or update on public.fmea_versions for each row execute function public.rpc_only_guard('Freigegebene FMEA-Version', 'frozen');
drop trigger if exists ab_guard on public.pareto_releases;
create trigger ab_guard before insert or update on public.pareto_releases for each row execute function public.rpc_only_guard('Pareto-Abschluss', 'frozen');
drop trigger if exists ab_guard on public.deliveries;
create trigger ab_guard before insert or update on public.deliveries for each row execute function public.rpc_only_guard('Liefermengen', 'open');

-- Liefermengen: entfernte Zeilen bleiben entfernt, Werte nie änderbar
create or replace function public.deliveries_frozen() returns trigger language plpgsql as $$
begin
  if (to_jsonb(new) - array['removed', 'removed_at', 'removed_by']) is distinct from (to_jsonb(old) - array['removed', 'removed_at', 'removed_by']) or (old.removed and not new.removed) then
    raise exception 'Liefermengen sind nicht änderbar (nur entfernen)' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists ac_frozen on public.deliveries;
create trigger ac_frozen before update on public.deliveries for each row execute function public.deliveries_frozen();

-- ---------- Pareto-Bewertung: Schlüssel fest ----------
create or replace function public.pareto_sheets_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and (new.org_id, new.sheet_key, new.year, new.product_group) is distinct from (old.org_id, old.sheet_key, old.year, old.product_group) then
    raise exception 'Jahr und Produktgruppe einer Bewertung sind fest' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.pareto_sheets;
create trigger ab_guard before insert or update on public.pareto_sheets for each row execute function public.pareto_sheets_guard();

-- =====================================================================================================
-- 4. Audit-Trail: jede Zeilenänderung in audit_log
--    (Versionen, Abschlüsse und Liefermengen schreiben die RPCs als einen zusammengefassten Eintrag)
-- =====================================================================================================
do $$
declare r record;
begin
  for r in select * from (values ('fmea_projects', 'fmeadoc', 'nr'), ('fmea_docs', 'fmeadoc', 'nr'), ('fmea_blocks', 'fmeadoc', 'name'),
                                 ('pareto_sheets', 'pareto', 'sheet_key')) v(tbl, entity, ref) loop
    execute format('drop trigger if exists zz_audit on public.%I', r.tbl);
    execute format('create trigger zz_audit after insert or update on public.%I for each row execute function public.audit_row(%L, %L)', r.tbl, r.entity, r.ref);
  end loop;
end $$;
drop trigger if exists zz_audit on public.fmea_rows;
create trigger zz_audit after insert or update on public.fmea_rows for each row when (not public.fmea_bulk())
  execute function public.audit_row('fmea', 'nr');

-- =====================================================================================================
-- 5. RPCs (je eine Transaktion; Name und Zeit vom Server)
-- =====================================================================================================
-- Status aller (nicht entfernten) Fehlerketten einer FMEA setzen – ohne Einzel-Einträge im Audit-Trail
create or replace function public.fmea_rows_status(p_doc uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('allican.fmea_bulk', 'on', true);
  update public.fmea_rows set status = p_status where doc_id = p_doc and not removed and status <> p_status;
  perform set_config('allican.fmea_bulk', '', true);
end $$;

-- Team-Bestätigung: ein Teammitglied bestätigt den Stand p_ch (Inhalts-Prüfsumme der App). Zeit und Siegel vom Server:
-- hash = SHA-256(ch|Name|Zeit) wie in der App; eine frühere Bestätigung desselben Mitglieds wird ersetzt.
create or replace function public.fmea_confirm(p_doc uuid, p_member text, p_ch text)
returns public.fmea_docs language plpgsql security definer set search_path = public as $$
declare d public.fmea_docs; m jsonb; v_ts text := public.js_iso(now()); v_prev text;
begin
  select * into d from public.fmea_docs where id = p_doc for update;
  if d.id is null or not public.can_edit(d.org_id) then raise exception 'FMEA nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if d.status = 'freigegeben' then raise exception 'FMEA ist freigegeben – erst neue Revision starten' using errcode = '23514'; end if;
  if coalesce(p_ch, '') !~ '^[0-9a-f]{8,64}$' then raise exception 'Ungültige Inhalts-Prüfsumme' using errcode = '22023'; end if;
  select x into m from jsonb_array_elements(d.team) x where x->>'id' = p_member;
  if m is null then raise exception 'Teammitglied gibt es nicht' using errcode = '23503'; end if;
  v_prev := public.qual_begin();
  update public.fmea_docs set pending_confirms = coalesce((select jsonb_agg(c order by o) from jsonb_array_elements(d.pending_confirms) with ordinality e(c, o)
                                                          where c->>'memberId' <> p_member), '[]')
         || jsonb_build_array(jsonb_build_object('memberId', p_member, 'name', m->>'name', 'fn', coalesce(m->>'fn', ''), 'ts', v_ts, 'ch', p_ch,
                                                 'hash', public.sha256_hex(p_ch || '|' || (m->>'name') || '|' || v_ts)))
   where id = d.id returning * into d;
  perform public.qual_end(v_prev);
  return d;
end $$;

-- Zur Freigabe einreichen (die Pflichtpunkte prüft die App vorher, siehe checks() in src/lib/fmeaLogic.ts)
create or replace function public.fmea_submit(p_doc uuid)
returns public.fmea_docs language plpgsql security definer set search_path = public as $$
declare d public.fmea_docs; v_prev text;
begin
  select * into d from public.fmea_docs where id = p_doc for update;
  if d.id is null or not public.can_edit(d.org_id) then raise exception 'FMEA nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if d.status not in ('offen', 'in_arbeit') then raise exception 'FMEA ist schon eingereicht oder freigegeben' using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  update public.fmea_docs set status = 'in_pruefung' where id = d.id returning * into d;
  perform public.fmea_rows_status(d.id, 'in_pruefung');
  perform public.qual_end(v_prev);
  return d;
end $$;

-- Freigabe: neue unveränderliche Version. Snapshot = JSON.stringify({projekt, fmea, fehlerketten}) der App; gültig sind die
-- Team-Bestätigungen zum Stand p_ch. Siegel = SHA-256(snapshot|Bestätigungs-Siegel,…|Zeit) – dieselbe Formel wie „Prüfsumme prüfen“.
create or replace function public.fmea_release(p_doc uuid, p_ch text, p_snapshot text, p_note text default '')
returns public.fmea_versions language plpgsql security definer set search_path = public as $$
declare d public.fmea_docs; v public.fmea_versions; v_valid jsonb; v_ts text := public.js_iso(now()); v_by text; v_prev text; v_n int;
begin
  select * into d from public.fmea_docs where id = p_doc for update;
  if d.id is null or not public.can_approve(d.org_id) then raise exception 'Freigeben darf nur, wer das Freigabe-Recht hat' using errcode = '42501'; end if;
  if d.status = 'freigegeben' then raise exception 'FMEA ist schon freigegeben' using errcode = '23514'; end if;
  if char_length(coalesce(p_note, '')) > 2000 then raise exception 'Bemerkung höchstens 2000 Zeichen' using errcode = '23514'; end if;
  begin
    if jsonb_typeof(p_snapshot::jsonb) <> 'object' or not (p_snapshot::jsonb ? 'fmea') or (p_snapshot::jsonb #>> '{fmea,id}') <> d.id::text then raise exception 'x'; end if;
  exception when others then raise exception 'Ungültiger Freigabe-Stand' using errcode = '22023';
  end;
  select coalesce(jsonb_agg(c order by o), '[]') into v_valid from jsonb_array_elements(d.pending_confirms) with ordinality e(c, o) where c->>'ch' = p_ch;
  v_by := public.actor_name(d.org_id);
  v_prev := public.qual_begin();
  insert into public.fmea_versions (org_id, doc_id, label, rev, ts, role, by_name, note, snapshot, confirms, hash)
  values (d.org_id, d.id, 'V' || d.rev || '.0', d.rev, v_ts, public.app_role_of(public.org_level(d.org_id)), v_by, btrim(coalesce(p_note, '')), p_snapshot, v_valid,
          public.sha256_hex(p_snapshot || '|' || coalesce((select string_agg(c->>'hash', ',' order by o) from jsonb_array_elements(v_valid) with ordinality e(c, o)), '') || '|' || v_ts))
  returning * into v;
  update public.fmea_docs set status = 'freigegeben', pending_confirms = '[]' where id = d.id;
  perform public.fmea_rows_status(d.id, 'freigegeben');
  perform public.qual_end(v_prev);
  v_n := jsonb_array_length(v_valid);
  perform public.audit_append(d.org_id, null, 'fmeadoc', d.id::text, d.nr, 'status', jsonb_build_object('version', jsonb_build_object('new', v.label), 'hash', jsonb_build_object('new', v.hash)),
    'FREIGEGEBEN als ' || v.label || ' · SHA-256 ' || left(v.hash, 16) || '… · ' || v_n || '/' || jsonb_array_length(d.team) || ' Team-Bestätigungen'
    || case when v.note <> '' then ' · „' || left(v.note, 200) || '“' else '' end);
  return v;
end $$;

-- Neue Revision einer freigegebenen FMEA (die freigegebene Version bleibt unverändert archiviert)
create or replace function public.fmea_new_revision(p_doc uuid, p_reason text)
returns public.fmea_docs language plpgsql security definer set search_path = public as $$
declare d public.fmea_docs; v_prev text;
begin
  select * into d from public.fmea_docs where id = p_doc for update;
  if d.id is null or not public.can_edit(d.org_id) then raise exception 'FMEA nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if d.status <> 'freigegeben' then raise exception 'Nur eine freigegebene FMEA bekommt eine neue Revision' using errcode = '23514'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Bitte einen Grund angeben' using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  update public.fmea_docs set status = 'in_arbeit', rev = rev + 1, pending_confirms = '[]' where id = d.id returning * into d;
  perform public.fmea_rows_status(d.id, 'in_arbeit');
  perform public.qual_end(v_prev);
  perform public.audit_append(d.org_id, null, 'fmeadoc', d.id::text, d.nr, 'update', jsonb_build_object('rev', jsonb_build_object('old', d.rev - 1, 'new', d.rev)),
    'Neue Revision V' || d.rev || '.0 gestartet – Grund: „' || left(btrim(p_reason), 300) || '“ (Vorversion V' || (d.rev - 1) || '.0 bleibt unveränderlich archiviert)');
  return d;
end $$;

-- Liefermengen importieren (ganz oder gar nicht). p_rows = [{year, q, aufnr, qty, artnr, group}];
-- p_replace = Quartale der Datei vorher entfernen (nicht löschen). Doppelte Zeilen (Jahr, Quartal, Gruppe, Auftrag, Artikel) werden übersprungen.
create or replace function public.deliveries_import(p_org uuid, p_rows jsonb, p_replace boolean default false)
returns integer language plpgsql security definer set search_path = public as $$
declare v_prev text; v_by text; n int; v_total int; v_keys text;
begin
  if not public.can_edit(p_org) then raise exception 'Importieren dürfen Bearbeiter oder QM-Leitung' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'Keine Zeilen zum Import' using errcode = '22023'; end if;
  if jsonb_array_length(p_rows) > 50000 then raise exception 'Höchstens 50 000 Zeilen je Import' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('deliveries:' || p_org::text));
  create temp table if not exists _dl (year int, q smallint, aufnr text, qty numeric, artnr text, grp text) on commit drop;
  truncate _dl;
  begin
    insert into _dl select (x->>'year')::int, (x->>'q')::smallint, btrim(coalesce(x->>'aufnr', '')), (x->>'qty')::numeric, btrim(coalesce(x->>'artnr', '')), btrim(x->>'group')
      from jsonb_array_elements(p_rows) x;
  exception when others then raise exception 'Ungültige Liefermengen-Zeile (Jahr, Quartal, Menge prüfen)' using errcode = '22023';
  end;
  v_total := (select count(*) from _dl);
  v_by := public.actor_name(p_org);
  v_prev := public.qual_begin();
  if p_replace then
    update public.deliveries d set removed = true, removed_at = now(), removed_by = v_by
     where d.org_id = p_org and not d.removed and exists (select 1 from _dl k where k.year = d.year and k.q = d.q and k.grp = d.product_group);
  end if;
  insert into public.deliveries (org_id, year, q, aufnr, qty, artnr, product_group, created_by)
  select distinct on (k.year, k.q, k.grp, k.aufnr, k.artnr) p_org, k.year, k.q, k.aufnr, k.qty, k.artnr, k.grp, v_by from _dl k
   where not exists (select 1 from public.deliveries d where d.org_id = p_org and not d.removed and d.year = k.year and d.q = k.q
                       and d.product_group = k.grp and d.aufnr = k.aufnr and d.artnr = k.artnr);
  get diagnostics n = row_count;
  perform public.qual_end(v_prev);
  select string_agg(g, ', ') into v_keys from (select k.grp || ' ' || k.q || 'Q/' || k.year g from _dl k group by k.grp, k.q, k.year order by k.year, k.q, k.grp limit 8) z;
  perform public.audit_append(p_org, null, 'pareto', 'liefermengen', 'Liefermengen', 'update', jsonb_build_object('rows', jsonb_build_object('new', n)),
    v_total || ' Liefermengen-Zeilen importiert (' || case when p_replace then 'ersetzt' else 'ergänzt' end || ', ' || n || ' neu): ' || coalesce(v_keys, ''));
  return n;
end $$;

-- Liefermengen eines Jahres (und einer Gruppe bzw. 'alle') entfernen – als entfernt markiert, nicht gelöscht
create or replace function public.deliveries_clear(p_org uuid, p_year integer, p_group text)
returns integer language plpgsql security definer set search_path = public as $$
declare v_prev text; n int;
begin
  if not public.can_edit(p_org) then raise exception 'Entfernen dürfen Bearbeiter oder QM-Leitung' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('deliveries:' || p_org::text));
  v_prev := public.qual_begin();
  update public.deliveries set removed = true, removed_at = now(), removed_by = public.actor_name(p_org)
   where org_id = p_org and not removed and year = p_year and (p_group = 'alle' or product_group = p_group);
  get diagnostics n = row_count;
  perform public.qual_end(v_prev);
  perform public.audit_append(p_org, null, 'pareto', 'liefermengen', 'Liefermengen', 'update', jsonb_build_object('removed', jsonb_build_object('new', n)),
    n || ' Liefermengen-Zeilen entfernt (' || p_group || ' ' || p_year || ')');
  return n;
end $$;

-- Quartals-/Jahresabschluss freigeben: neue Version mit Siegel. p_snap = JSON.stringify(snap) der App.
-- hash = SHA-256(JSON.stringify({id, v, snap, by, at, reason})) – dieselbe Formel wie releaseHash() in src/lib/paretoStore.ts.
create or replace function public.pareto_release(p_org uuid, p_year integer, p_period text, p_group text, p_basis text, p_mode text, p_reason text, p_snap text)
returns public.pareto_releases language plpgsql security definer set search_path = public as $$
declare r public.pareto_releases; v_key text := p_year || '-' || p_group || '-' || p_period; v_ver int; v_at text := public.js_iso(now());
        v_by text; v_reason text := btrim(coalesce(p_reason, '')); v_prev text; v_snap jsonb;
begin
  if not public.can_approve(p_org) then raise exception 'Freigeben darf nur die QM-Leitung' using errcode = '42501'; end if;
  begin
    v_snap := p_snap::jsonb;
    if jsonb_typeof(v_snap) <> 'object' or not (v_snap ? 'rows') or not (v_snap ? 'defectIds') then raise exception 'x'; end if;
  exception when others then raise exception 'Ungültiger Abschluss-Stand' using errcode = '22023';
  end;
  perform pg_advisory_xact_lock(hashtext('pareto_release:' || p_org::text || ':' || v_key));
  select coalesce(max(version), 0) + 1 into v_ver from public.pareto_releases where org_id = p_org and release_key = v_key;
  if v_ver > 1 and v_reason = '' then raise exception 'Für eine neue Version ist eine Begründung Pflicht' using errcode = '23514'; end if;
  v_by := public.actor_name(p_org);
  v_prev := public.qual_begin();
  insert into public.pareto_releases (org_id, release_key, year, period, product_group, basis, mode, version, released_at, by_name, reason, snap, hash)
  values (p_org, v_key, p_year, p_period, p_group, p_basis, p_mode, v_ver, v_at, v_by, v_reason, p_snap,
          public.sha256_hex('{"id":' || to_json(v_key)::text || ',"v":' || v_ver || ',"snap":' || p_snap || ',"by":' || to_json(v_by)::text
                            || ',"at":' || to_json(v_at)::text || ',"reason":' || to_json(v_reason)::text || '}'))
  returning * into r;
  perform public.qual_end(v_prev);
  perform public.audit_append(p_org, null, 'pareto', p_year || '-' || p_group, 'Pareto ' || p_group || ' ' || p_year, 'status',
    jsonb_build_object('period', jsonb_build_object('new', p_period), 'version', jsonb_build_object('new', v_ver), 'hash', jsonb_build_object('new', r.hash)),
    case p_period when 'J' then 'Jahr' else p_period end || ' abgeschlossen und freigegeben – Version ' || v_ver
    || case when v_reason <> '' then ' (Grund: „' || left(v_reason, 60) || '“)' else '' end
    || ', ' || jsonb_array_length(v_snap->'defectIds') || ' Meldungen, SHA-256 ' || left(r.hash, 16) || '…');
  return r;
end $$;

-- Siegel prüfen (Server-Seite): stimmen gespeicherter Inhalt und Siegel noch überein?
create or replace function public.fmea_pareto_verify(p_org uuid) returns table (kind text, id uuid, ok boolean)
language sql stable security definer set search_path = public as $$
  select 'fmea', v.id, v.hash = public.sha256_hex(v.snapshot || '|' || coalesce((select string_agg(c->>'hash', ',' order by o) from jsonb_array_elements(v.confirms) with ordinality e(c, o)), '') || '|' || v.ts)
    from public.fmea_versions v where v.org_id = p_org and public.can_view_quality(p_org)
  union all
  select 'pareto', r.id, r.hash = public.sha256_hex('{"id":' || to_json(r.release_key)::text || ',"v":' || r.version || ',"snap":' || r.snap || ',"by":' || to_json(r.by_name)::text
                            || ',"at":' || to_json(r.released_at)::text || ',"reason":' || to_json(r.reason)::text || '}')
    from public.pareto_releases r where r.org_id = p_org and public.can_view_quality(p_org)
$$;

-- =====================================================================================================
-- 6. Row Level Security: lesen alle außer Meldern (wie die Bereiche „FMEA-Ordner“ und „Produkt-Pareto“), schreiben ab Bearbeiter
-- =====================================================================================================
do $$
declare t text;
begin
  foreach t in array array['fmea_projects', 'fmea_docs', 'fmea_rows', 'fmea_blocks', 'fmea_versions', 'deliveries', 'pareto_sheets', 'pareto_releases'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists p_select on public.%I', t);
    execute format('create policy p_select on public.%I for select using (public.can_view_quality(org_id))', t);
  end loop;
  foreach t in array array['fmea_projects', 'fmea_docs', 'fmea_rows', 'fmea_blocks', 'pareto_sheets'] loop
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
  foreach t in array array['fmea_projects', 'fmea_docs', 'fmea_rows', 'fmea_blocks', 'fmea_versions', 'deliveries', 'pareto_sheets', 'pareto_releases'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_no_delete', t);
    execute format('create trigger %I before delete on public.%I for each row execute function public.no_delete()', t || '_no_delete', t);
    perform public.core_harden(('public.' || t)::regclass);
  end loop;
end $$;

do $$
declare f text;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.fmea_projects, public.fmea_docs, public.fmea_rows, public.fmea_blocks, public.fmea_versions,
                  public.deliveries, public.pareto_sheets, public.pareto_releases from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select, insert, update on public.fmea_projects, public.fmea_docs, public.fmea_rows, public.fmea_blocks, public.pareto_sheets to authenticated;
    grant select on public.fmea_versions, public.deliveries, public.pareto_releases to authenticated;
    revoke insert, update on public.fmea_versions, public.deliveries, public.pareto_releases from authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select on public.fmea_projects, public.fmea_docs, public.fmea_rows, public.fmea_blocks, public.fmea_versions,
                    public.deliveries, public.pareto_sheets, public.pareto_releases to service_role;
  end if;
  foreach f in array array['public.fmea_confirm(uuid, text, text)', 'public.fmea_submit(uuid)', 'public.fmea_release(uuid, text, text, text)',
                           'public.fmea_new_revision(uuid, text)', 'public.deliveries_import(uuid, jsonb, boolean)', 'public.deliveries_clear(uuid, integer, text)',
                           'public.pareto_release(uuid, integer, text, text, text, text, text, text)', 'public.fmea_pareto_verify(uuid)',
                           'public.js_iso(timestamptz)', 'public.sha256_hex(text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- interne Hilfe: Status der Fehlerketten nur über die RPCs
  execute 'revoke all on function public.fmea_rows_status(uuid, text) from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function public.fmea_rows_status(uuid, text) from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on function public.fmea_rows_status(uuid, text) from authenticated'; end if;
end $$;
