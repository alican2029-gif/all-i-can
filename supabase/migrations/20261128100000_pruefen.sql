-- =====================================================================================================
-- ALL I CAN · Prüfen & Messen (AP 1, Teilschritt 1f) · Supabase / PostgreSQL 15+
-- Fehlerbild-Katalog, Prüf-Routing (Prüfregeln, Prüfaufträge), Maßprotokolle mit Maßzeilen, Normen-Cockpit,
-- Arbeitsplätze, eigene Prüfmittel der Prüfkarten und Prüfergebnisse an der Maschine.
-- Läuft nach allen Migrationen aus 1a–1e. Wiederholbar.
--
--   · Bereichs-Schalter im Frontend: fehlerbilder (fault_catalog), pruefen (routing_rules, inspection_orders, protocols,
--     protocol_rows, norm_tables), pruefkarten (workplaces, pk_gauges, pk_records).
--     Innerhalb von „pruefen“ echte Fremdschlüssel (Prüfauftrag ⇄ Maßprotokoll → Maßzeilen). Verweise über einen Bereich hinaus
--     sind Text ohne Fremdschlüssel (inspection_orders.report_id / defect_id, pk_records.dok_id / defect_id).
--   · Nummern vom Server je Jahr in der Zeitzone der Firma: PA-, MP-<Jahr>-<NNN> (qual_number aus 1e).
--   · Name der handelnden Person setzt der Server (fach_actor, actor_name): created_by/updated_by, Anforderer eines Prüfauftrags,
--     Ersteller und Unterschrift eines Maßprotokolls, Prüfer eines Prüfergebnisses.
--   · Abläufe als RPC (ganz oder gar nicht): pruef_init (Startwerte), order_advance (jeder Schritt des Prüfauftrags),
--     order_misbook (verhinderte Fehlbuchung, nur Protokoll), protocol_generate / _sign / _reopen, pk_records_save.
--     Status, Frist, Lagerplätze und Ergebnis eines Prüfauftrags sowie Status und Siegel eines Maßprotokolls sind nur über diese RPCs änderbar.
--   · Rechte prüft der Server nur über die Stufe (nicht über die Abteilung – die bleibt Arbeitsfilter der App):
--     Buchen, Liefern, Umbuchen ab Melder; Anfordern, Prüfen, Abschließen, Skip-Lot ab Bearbeiter; Sonderfreigabe nur mit Freigabe-Recht.
--   · Gesperrt: unterschriebenes Maßprotokoll samt Maßzeilen (Wiederöffnen nur über RPC mit Grund; das alte Siegel bleibt im
--     Audit-Trail), Prüfergebnisse an der Maschine (nie änderbar, mit den damals gültigen Grenzen). Gelöscht wird nichts:
--     Maßzeilen werden als entfernt markiert, Normtabellen, Arbeitsplätze, Prüfmittel und Fehlerbilder deaktiviert.
--   · Dateien (Zeichnung des Maßprotokolls, Bild eines Prüfmittels) bleiben bis 1j auf dem erfassenden Gerät: hier nur Name,
--     Größe, SHA-256 und Pfad local/<id>.
-- VORAUSSETZUNG: Migrationen core … fehlersammelkarte (1a–1e).
-- =====================================================================================================

-- =====================================================================================================
-- 0. Hilfen
-- =====================================================================================================
-- Schreibweise vergleichen wie norm() in src/lib/faultCatalog.ts (Umlaute ausgeschrieben, nur Buchstaben/Ziffern)
create or replace function public.fc_norm(p text) returns text language sql immutable as $$
  select btrim(regexp_replace(regexp_replace(replace(replace(replace(replace(lower(coalesce(p, '')), 'ä', 'ae'), 'ö', 'oe'), 'ü', 'ue'), 'ß', 'ss'),
         '[^a-z0-9 ]+', ' ', 'g'), '\s+', ' ', 'g'))
$$;
-- Bezeichnungen vergleichen wie wpKey() in src/lib/pkLogic.ts
create or replace function public.wp_key(p text) returns text language sql immutable as $$
  select lower(regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g'))
$$;
-- Lagerplatz vergleichen wie normPlace() in src/lib/pruefLogic.ts
create or replace function public.place_key(p text) returns text language sql immutable as $$
  select replace(regexp_replace(upper(btrim(coalesce(p, ''))), '\s+', '', 'g'), '_', '-')
$$;
-- Datei-Verweis bis 1j: {id, name, mime|type, size, sha256?, path 'local/<id>'}
create or replace function public.local_file_ok(p jsonb) returns boolean language sql immutable as $$
  select p is null or (jsonb_typeof(p) = 'object' and coalesce(p->>'id', '') ~ '^[A-Za-z0-9-]{1,80}$'
         and char_length(coalesce(p->>'name', '')) between 1 and 200 and coalesce(p->>'path', '') = 'local/' || (p->>'id')
         and (p->>'sha256' is null or p->>'sha256' ~ '^[0-9a-f]{64}$'))
$$;

-- Audit-Trail: neue Eintragstypen dieser Migration den Bereichen zuordnen (sonst wie in core)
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
    else array['verwaltung']                                  -- system, auth, member, site, org, department, unbekannt
  end
$$;

-- =====================================================================================================
-- 1. Tabellen
-- =====================================================================================================
-- ---------- Fehlerbild-Katalog (Bereich „fehlerbilder“) ----------
create table if not exists public.fault_catalog (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  product_group  text not null check (product_group = '*' or product_group ~ '^[A-Z0-9]{1,6}$'),   -- '*' = alle Gruppen
  name           text not null check (char_length(btrim(name)) between 4 and 120),
  aliases        text[] not null default '{}',                                                      -- Schreibvarianten, frühere Namen
  error_type     text not null default '' check (char_length(error_type) <= 80),
  active         boolean not null default true,
  product_key    text,                                                                              -- nur für ein Produkt …
  variant_key    text,                                                                              -- … oder nur eine Variante
  created_at     timestamptz not null default now(),
  created_by     text not null default '',
  updated_at     timestamptz not null default now(),
  updated_by     text not null default '',
  constraint fc_scope check ((variant_key is null or product_key is not null) and (product_group <> '*' or product_key is null)),
  constraint fc_aliases check (cardinality(aliases) <= 50)
);
create index if not exists fault_catalog_org_idx on public.fault_catalog (org_id, product_group);

-- ---------- Prüfregeln: eine Zeile je Kategorie (Bereich „pruefen“) ----------
create table if not exists public.routing_rules (
  id          uuid not null default gen_random_uuid() unique,
  org_id      uuid not null,
  cat         text not null check (cat in ('A', 'B', 'C', 'D', 'X', 'E', 'F', 'G', 'H', 'L', 'S')),
  phase       text not null check (phase in ('muster', 'serie', 'hochregal', 'laufend', 'sonder')),
  scenario    text not null default '' check (char_length(scenario) <= 300),
  dept        text check (dept is null or dept ~ '^[A-Z0-9]{1,6}$'),                     -- zuständige Prüfstelle (Abteilungs-Kürzel)
  suffix      text check (suffix is null or suffix ~ '^[A-Z0-9]{1,4}$'),                 -- + Präfix des Lagerorts = Prüflagerplatz
  flow        text not null check (flow in ('standard', 'qs_bestellt', 'hochregal', 'keine')),
  keep_hook   boolean not null default false,
  due_days    integer not null default 0 check (due_days between 0 and 60),
  note        text not null default '' check (char_length(note) <= 500),
  created_at  timestamptz not null default now(),
  created_by  text not null default '',
  updated_at  timestamptz not null default now(),
  updated_by  text not null default '',
  primary key (org_id, cat)
);

-- ---------- Normen-Cockpit ----------
create table if not exists public.norm_tables (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  seed_key     text check (seed_key is null or seed_key ~ '^[a-z0-9-]{1,60}$'),        -- Startwert aus pruef_init (z. B. iso2768-m-lin)
  code         text not null check (char_length(btrim(code)) between 1 and 40),
  cls          text not null default '' check (char_length(cls) <= 20),
  title        text not null check (char_length(btrim(title)) between 3 and 200),
  kind         text not null check (kind in ('linear', 'radius', 'winkel')),
  lookup       text not null check (lookup in ('nennmass', 'schenkel')),
  crit2_label  text not null default '' check (char_length(crit2_label) <= 80),
  rows         jsonb not null default '[]' check (jsonb_typeof(rows) = 'array'),         -- [{id, from, to, plus, minus, c2From?, c2To?}]
  note         text not null default '' check (char_length(note) <= 2000),
  source       text not null default '' check (char_length(source) <= 200),
  active       boolean not null default false,
  created_at   timestamptz not null default now(),
  created_by   text not null default '',
  updated_at   timestamptz not null default now(),
  updated_by   text not null default ''
);
create unique index if not exists norm_tables_seed_uq on public.norm_tables (org_id, seed_key) where seed_key is not null;

-- ---------- Prüfaufträge ----------
create table if not exists public.inspection_orders (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  nr            text not null default '',                                                 -- PA-2026-001 (Server)
  source        text not null default 'manuell' check (source in ('manuell', 'erp')),
  cat           text not null check (cat in ('A', 'B', 'C', 'D', 'X', 'E', 'F', 'G', 'H', 'L', 'S')),
  order_no      text not null default '' check (char_length(order_no) <= 60),
  article_no    text not null default '' check (char_length(article_no) <= 60),
  article       text not null default '' check (char_length(article) <= 200),
  article_ref   jsonb check (article_ref is null or jsonb_typeof(article_ref) = 'object'),
  supplier      text not null default '' check (char_length(supplier) <= 200),
  qty           numeric check (qty is null or qty >= 0),
  unit          text not null default 'Stk' check (char_length(unit) <= 20),
  expected      date,
  lagerort      text not null check (lagerort ~ '^[A-Z0-9]{1,6}$'),
  requester     text not null default '',                                                 -- Server
  note          text not null default '' check (char_length(note) <= 2000),
  report_id     text,                                                                     -- 8D (Bereich „fehler“), nur Kategorie S
  stage         text not null default 'bestellt' check (stage in ('bestellt', 'eingegangen', 'angefordert', 'an_pruefstelle', 'in_pruefung', 'abgeschlossen', 'umgebucht', 'keine_pruefung')),
  stage_at      timestamptz not null default now(),
  due           date,
  booked_place  text not null default '' check (char_length(booked_place) <= 60),
  request       jsonb check (request is null or jsonb_typeof(request) = 'object'),        -- {length, count}
  handover_qty  text not null default '' check (char_length(handover_qty) <= 60),
  result        text not null default '' check (result in ('', 'io', 'nio', 'sonder')),
  result_note   text not null default '' check (char_length(result_note) <= 2000),
  protocol_id   uuid,
  defect_id     text,                                                                     -- Fehlermeldung bei n.i.O. (Bereich „fehler“)
  final_place   text not null default '' check (char_length(final_place) <= 120),
  skip_lot      boolean not null default false,
  created_at    timestamptz not null default now(),
  created_by    text not null default '',
  updated_at    timestamptz not null default now(),
  updated_by    text not null default '',
  unique (org_id, nr)
);
create index if not exists inspection_orders_open_idx on public.inspection_orders (org_id, stage) where stage not in ('umgebucht', 'keine_pruefung');

-- ---------- Maßprotokolle und Maßzeilen ----------
create table if not exists public.protocols (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  nr            text not null default '',                                                 -- MP-2026-001 (Server)
  order_id      uuid references public.inspection_orders (id) on delete restrict,
  status        text not null default 'offen' check (status in ('offen', 'in_arbeit', 'freigegeben')),
  status_note   text not null default '' check (char_length(status_note) <= 500),
  art_bez       text not null default '' check (char_length(art_bez) <= 200),
  art_nr        text not null default '' check (char_length(art_nr) <= 60),
  abteilung     text not null default '' check (char_length(abteilung) <= 20),
  ersteller     text not null default '',                                                 -- Server
  pruefling     text not null default '' check (char_length(pruefling) <= 200),
  lieferant     text not null default '' check (char_length(lieferant) <= 200),
  datum         date,
  detail        text not null default '' check (char_length(detail) <= 500),
  drawing_no    text not null default '' check (char_length(drawing_no) <= 60),
  drawing_rev   text not null default '' check (char_length(drawing_rev) <= 20),
  article_ref   jsonb check (article_ref is null or jsonb_typeof(article_ref) = 'object'),
  general_tol   text not null default '' check (char_length(general_tol) <= 60),
  crit2         numeric,
  file          jsonb check (public.local_file_ok(file)),                                 -- Zeichnung (bis 1j auf dem Gerät)
  signed_by     text,
  signed_at     timestamptz,
  hash          text check (hash is null or hash ~ '^[0-9a-f]{64}$'),
  created_at    timestamptz not null default now(),
  created_by    text not null default '',
  updated_at    timestamptz not null default now(),
  updated_by    text not null default '',
  unique (org_id, nr),
  constraint sign_complete check ((status = 'freigegeben') = (hash is not null) and (hash is null) = (signed_at is null) and (signed_at is null) = (signed_by is null))
);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'inspection_orders_protocol_fk') then
    alter table public.inspection_orders add constraint inspection_orders_protocol_fk foreign key (protocol_id) references public.protocols (id) on delete restrict;
  end if;
end $$;

create table if not exists public.protocol_rows (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  protocol_id  uuid not null references public.protocols (id) on delete restrict,
  nr           integer not null check (nr between 1 and 9999),
  feature      text not null default '' check (char_length(feature) <= 200),
  kind         text not null default 'linear' check (kind in ('linear', 'radius', 'winkel')),
  nominal      numeric,
  plus         numeric,
  minus        numeric,
  tol_source   text not null default '' check (tol_source in ('', 'zeichnung', 'norm', 'manuell')),
  norm_ref     text not null default '' check (char_length(norm_ref) <= 200),
  fit          text not null default '' check (char_length(fit) <= 20),
  leg          numeric,
  special      text not null default '' check (special in ('', 'sicherheit', 'gesetz', 'kunde')),
  ai           boolean not null default false,
  confirmed    boolean not null default true,
  confidence   numeric check (confidence is null or confidence between 0 and 1),
  ist          numeric,
  gauge        text not null default '' check (char_length(gauge) <= 120),
  remark       text not null default '' check (char_length(remark) <= 500),
  release      text not null default '' check (release in ('', 'io', 'nio', 'sonder')),
  removed      boolean not null default false,
  created_at   timestamptz not null default now(),
  created_by   text not null default '',
  updated_at   timestamptz not null default now(),
  updated_by   text not null default '',
  constraint tol_order check (plus is null or minus is null or plus >= minus)
);
create index if not exists protocol_rows_protocol_idx on public.protocol_rows (protocol_id, nr);

-- ---------- Prüfkarten: Arbeitsplätze, eigene Prüfmittel, Prüfergebnisse (Bereich „pruefkarten“) ----------
create table if not exists public.workplaces (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  team        text not null check (char_length(btrim(team)) between 1 and 80),
  name        text not null check (char_length(btrim(name)) between 2 and 80),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  created_by  text not null default '',
  updated_at  timestamptz not null default now(),
  updated_by  text not null default ''
);
create unique index if not exists workplaces_name_uq on public.workplaces (org_id, public.wp_key(name));

create table if not exists public.pk_gauges (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  gauge_key      text not null check (gauge_key ~ '^pm-[A-Za-z0-9-]{1,60}$'),            -- Schlüssel an den Merkmalen der Prüfkarten
  name           text not null check (char_length(btrim(name)) between 2 and 80),
  icon           text not null default '' check (char_length(icon) <= 40),
  image          jsonb check (public.local_file_ok(image)),                                -- eigenes Bild (bis 1j auf dem Gerät)
  resolution_mm  numeric check (resolution_mm is null or resolution_mm > 0),
  art            text not null default 'mess' check (art in ('mess', 'attr', 'beide')),
  active         boolean not null default true,
  created_at     timestamptz not null default now(),
  created_by     text not null default '',
  updated_at     timestamptz not null default now(),
  updated_by     text not null default '',
  unique (org_id, gauge_key)
);
create unique index if not exists pk_gauges_name_uq on public.pk_gauges (org_id, public.wp_key(name));

create table if not exists public.pk_records (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  at           timestamptz not null default now(),                                        -- Server
  by_name      text not null default '',                                                  -- Server
  dok_id       text not null check (char_length(dok_id) between 1 and 100),              -- Prüfkarte (Bereich „dokumente“ bis 1i lokal)
  dok_nr       text not null default '' check (char_length(dok_nr) <= 60),
  rev          integer not null check (rev >= 0),
  team         text not null default '' check (char_length(team) <= 80),
  machine      text not null default '' check (char_length(machine) <= 80),
  article      text not null default '' check (char_length(article) <= 200),
  batch        text not null default '' check (char_length(batch) <= 120),
  merkmal_id   text not null check (char_length(merkmal_id) between 1 and 100),
  merkmal_nr   integer not null check (merkmal_nr between 1 and 99),
  merkmal      text not null default '' check (char_length(merkmal) <= 120),
  art          text not null check (art in ('mess', 'attr')),
  value        numeric,
  usg          numeric,                                                                   -- Grenzen zum Zeitpunkt der Prüfung
  osg          numeric,
  einheit      text not null default '' check (char_length(einheit) <= 20),
  ok           boolean not null,
  note         text not null default '' check (char_length(note) <= 500),
  defect_id    text,                                                                      -- gesperrte Fehlermeldung bei n.i.O.
  constraint pk_value check ((art = 'mess') = (value is not null) and (art = 'attr' or (usg is not null and osg is not null and usg <= osg)))
);
create index if not exists pk_records_dok_idx on public.pk_records (org_id, dok_id, merkmal_id, at);

-- =====================================================================================================
-- 2. Nummern und Namen vom Server
-- =====================================================================================================
drop trigger if exists aa_number on public.inspection_orders; create trigger aa_number before insert on public.inspection_orders for each row execute function public.qual_number('PA', 'order');
drop trigger if exists aa_number on public.protocols;         create trigger aa_number before insert on public.protocols         for each row execute function public.qual_number('MP', 'protocol');
do $$
declare t text;
begin
  foreach t in array array['fault_catalog', 'routing_rules', 'norm_tables', 'inspection_orders', 'protocols', 'protocol_rows', 'workplaces', 'pk_gauges'] loop
    execute format('drop trigger if exists aa_actor on public.%I', t);
    execute format('create trigger aa_actor before insert or update on public.%I for each row execute function public.fach_actor()', t);
  end loop;
end $$;

-- =====================================================================================================
-- 3. Regeln je Tabelle (gelten auch für direktes Schreiben)
-- =====================================================================================================
-- ---------- Fehlerbild-Katalog ----------
create or replace function public.fault_catalog_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_mine text[]; x record;
begin
  new.name := btrim(new.name);
  new.error_type := btrim(coalesce(new.error_type, ''));
  if tg_op = 'UPDATE' then
    if (new.org_id, new.product_group, new.product_key, new.variant_key) is distinct from (old.org_id, old.product_group, old.product_key, old.variant_key) then
      raise exception 'Gruppe, Produkt und Variante eines Fehlerbilds sind fest – neues anlegen, altes deaktivieren' using errcode = '42501';
    end if;
    -- Umbenennen: der alte Name wird Schreibvariante, damit bestehende Meldungen weiter zählen
    if public.fc_norm(new.name) <> public.fc_norm(old.name) then new.aliases := array_append(new.aliases, old.name); end if;
  else
    if new.product_group <> '*' and not exists (select 1 from public.product_groups g where g.org_id = new.org_id and g.code = new.product_group) then
      raise exception 'Produktgruppe % gibt es nicht', new.product_group using errcode = '23503';
    end if;
    if new.product_key is not null and not exists (select 1 from public.products p where p.org_id = new.org_id and p.product_key = new.product_key and p.group_code = new.product_group) then
      raise exception 'Produkt gehört nicht zu dieser Produktgruppe' using errcode = '23503';
    end if;
    if new.variant_key is not null and not exists (select 1 from public.product_variants v where v.org_id = new.org_id and v.variant_key = new.variant_key and v.product_key = new.product_key) then
      raise exception 'Variante gehört nicht zu diesem Produkt' using errcode = '23503';
    end if;
  end if;
  -- Schreibvarianten: getrimmt, ohne Dubletten, ohne den Namen selbst
  select coalesce(array_agg(a order by ord), '{}') into new.aliases from (
    select distinct on (public.fc_norm(a)) btrim(a) a, ord from unnest(new.aliases) with ordinality u(a, ord)
     where btrim(coalesce(a, '')) <> '' and public.fc_norm(a) <> public.fc_norm(new.name) and public.fc_norm(a) <> '' order by public.fc_norm(a), ord) z;
  if exists (select 1 from unnest(new.aliases) a where char_length(a) > 120) then raise exception 'Schreibvariante höchstens 120 Zeichen' using errcode = '23514'; end if;
  -- Eindeutig über Name und Varianten innerhalb derselben Gruppe (und gegenüber „alle Gruppen“)
  v_mine := array(select public.fc_norm(a) from unnest(array_prepend(new.name, new.aliases)) a);
  for x in select f.name, f.aliases from public.fault_catalog f
            where f.org_id = new.org_id and f.id <> new.id and (f.product_group = new.product_group or f.product_group = '*' or new.product_group = '*') loop
    if v_mine && array(select public.fc_norm(a) from unnest(array_prepend(x.name, x.aliases)) a) then
      raise exception 'Dieses Fehlerbild gibt es schon (als Name oder Variante bei „%“)', x.name using errcode = '23505';
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists ab_guard on public.fault_catalog;
create trigger ab_guard before insert or update on public.fault_catalog for each row execute function public.fault_catalog_guard();

-- ---------- Prüfregeln: anlegen nur über pruef_init; Kategorie und Phase fest ----------
create or replace function public.routing_rules_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not public.qual_rpc() and not public.is_operator() then raise exception 'Prüfregeln legt nur pruef_init an' using errcode = '42501'; end if;
  elsif (new.org_id, new.cat, new.phase, new.id) is distinct from (old.org_id, old.cat, old.phase, old.id) then
    raise exception 'Kategorie und Phase einer Prüfregel sind fest' using errcode = '42501';
  end if;
  new.scenario := btrim(new.scenario); new.note := btrim(new.note);
  if new.flow = 'keine' then new.suffix := null; end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.routing_rules;
create trigger ab_guard before insert or update on public.routing_rules for each row execute function public.routing_rules_guard();

-- ---------- Normtabellen: Zeilen geprüft, nur deaktivieren ----------
create or replace function public.norm_tables_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if tg_op = 'UPDATE' and (new.org_id, new.seed_key) is distinct from (old.org_id, old.seed_key) then
    raise exception 'Firma und Startwert-Schlüssel einer Normtabelle sind fest' using errcode = '42501';
  end if;
  if jsonb_array_length(new.rows) > 200 then raise exception 'Höchstens 200 Bereiche je Normtabelle' using errcode = '23514'; end if;
  for r in select * from jsonb_array_elements(new.rows) loop
    if jsonb_typeof(r) <> 'object' or coalesce(r->>'id', '') = '' or coalesce(jsonb_typeof(r->'from'), '') <> 'number' or coalesce(jsonb_typeof(r->'to'), '') <> 'number'
       or coalesce(jsonb_typeof(r->'plus'), '') <> 'number' or coalesce(jsonb_typeof(r->'minus'), '') <> 'number' then
      raise exception 'Normtabelle: jeder Bereich braucht id, von, bis, Tol [+] und Tol [−] als Zahl' using errcode = '23514';
    end if;
    if (r->>'from')::numeric >= (r->>'to')::numeric then raise exception 'Normtabelle: „von“ muss kleiner als „bis“ sein (% – %)', r->>'from', r->>'to' using errcode = '23514'; end if;
    if (r->>'plus')::numeric < (r->>'minus')::numeric then raise exception 'Normtabelle: Tol [+] muss mindestens Tol [−] sein' using errcode = '23514'; end if;
  end loop;
  return new;
end $$;
drop trigger if exists ab_guard on public.norm_tables;
create trigger ab_guard before insert or update on public.norm_tables for each row execute function public.norm_tables_guard();

-- ---------- Prüfaufträge: Schritte nur über order_advance ----------
create or replace function public.inspection_orders_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_rule public.routing_rules; v_free text[] := array['protocol_id', 'updated_at', 'updated_by', 'created_at', 'created_by'];
begin
  if tg_op = 'INSERT' then
    if not public.is_operator() then
      select * into v_rule from public.routing_rules where org_id = new.org_id and cat = new.cat;
      new.requester := public.actor_name(new.org_id);
      new.stage := case when v_rule.flow = 'keine' then 'keine_pruefung' when v_rule.cat is null and new.stage = 'keine_pruefung' then 'keine_pruefung' else 'bestellt' end;
      new.stage_at := now(); new.due := null; new.booked_place := ''; new.request := null; new.handover_qty := '';
      new.result := ''; new.result_note := ''; new.protocol_id := null; new.defect_id := null; new.final_place := ''; new.skip_lot := false;
    end if;
    if new.cat <> 'S' then new.report_id := null; end if;
    return new;
  end if;
  if (new.nr, new.org_id, new.source, new.requester) is distinct from (old.nr, old.org_id, old.source, old.requester) then
    raise exception 'Nummer, Firma, Herkunft und Anforderer eines Prüfauftrags sind fest' using errcode = '42501';
  end if;
  if not public.qual_rpc() then
    if (new.stage, new.stage_at, new.due, new.booked_place, new.request, new.handover_qty, new.result, new.result_note, new.final_place, new.skip_lot, new.defect_id)
       is distinct from (old.stage, old.stage_at, old.due, old.booked_place, old.request, old.handover_qty, old.result, old.result_note, old.final_place, old.skip_lot, old.defect_id) then
      raise exception 'Ablauf, Frist und Ergebnis eines Prüfauftrags ändern sich nur über order_advance' using errcode = '42501';
    end if;
    if old.stage <> 'bestellt' and (to_jsonb(new) - v_free) is distinct from (to_jsonb(old) - v_free) then
      raise exception 'Prüfauftrag ist schon eingegangen – Kopfdaten sind fest' using errcode = '42501';
    end if;
    if new.protocol_id is distinct from old.protocol_id and not public.can_edit(new.org_id) and not public.is_operator() then
      raise exception 'Maßprotokoll verknüpfen ab Bearbeiter' using errcode = '42501';
    end if;
  end if;
  if new.cat <> 'S' then new.report_id := null; end if;
  if new.protocol_id is not null and not exists (select 1 from public.protocols p where p.id = new.protocol_id and p.org_id = new.org_id) then
    raise exception 'Maßprotokoll gehört nicht zu dieser Firma';
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.inspection_orders;
create trigger ab_guard before insert or update on public.inspection_orders for each row execute function public.inspection_orders_guard();

-- ---------- Maßprotokolle: Status und Siegel nur über RPC, nach der Unterschrift gesperrt ----------
create or replace function public.protocols_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not public.is_operator() then
      new.ersteller := public.actor_name(new.org_id);
      if not public.qual_rpc() then new.status := 'offen'; new.status_note := ''; new.signed_by := null; new.signed_at := null; new.hash := null; end if;
    end if;
    if new.order_id is not null and not exists (select 1 from public.inspection_orders o where o.id = new.order_id and o.org_id = new.org_id) then
      raise exception 'Prüfauftrag gehört nicht zu dieser Firma';
    end if;
    return new;
  end if;
  if (new.nr, new.org_id, new.order_id, new.ersteller) is distinct from (old.nr, old.org_id, old.order_id, old.ersteller) then
    raise exception 'Nummer, Firma, Prüfauftrag und Ersteller eines Maßprotokolls sind fest' using errcode = '42501';
  end if;
  if not public.qual_rpc() then
    if old.status = 'freigegeben' then raise exception 'Unterschriebenes Maßprotokoll ist unveränderlich – zuerst mit Grund wieder öffnen' using errcode = '42501'; end if;
    if (new.status, new.status_note, new.signed_by, new.signed_at, new.hash) is distinct from (old.status, old.status_note, old.signed_by, old.signed_at, old.hash) then
      raise exception 'Status und Unterschrift ändern sich nur über protocol_generate / _sign / _reopen' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.protocols;
create trigger ab_guard before insert or update on public.protocols for each row execute function public.protocols_guard();

-- ---------- Maßzeilen: je Zeile geschrieben, nach der Unterschrift gesperrt, nur als entfernt markieren ----------
create or replace function public.protocol_rows_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_p public.protocols; v_prev text;
begin
  select * into v_p from public.protocols where id = new.protocol_id;
  if v_p.id is null or v_p.org_id <> new.org_id then raise exception 'Maßprotokoll gehört nicht zu dieser Firma'; end if;
  if tg_op = 'UPDATE' then
    if (new.org_id, new.protocol_id) is distinct from (old.org_id, old.protocol_id) then raise exception 'Maßzeile gehört fest zu ihrem Protokoll' using errcode = '42501'; end if;
    if old.removed and not public.qual_rpc() then raise exception 'Entfernte Maßzeile ist unveränderlich' using errcode = '42501'; end if;
  end if;
  if v_p.status = 'freigegeben' and not public.qual_rpc() then
    raise exception 'Unterschriebenes Maßprotokoll ist unveränderlich – zuerst mit Grund wieder öffnen' using errcode = '42501';
  end if;
  new.feature := btrim(new.feature);
  -- erster IST-Wert: Protokoll ist in Arbeit (wie updateRow in pruefStore.ts)
  if v_p.status = 'offen' and new.ist is not null and (tg_op = 'INSERT' or new.ist is distinct from old.ist) then
    v_prev := public.qual_begin();
    update public.protocols set status = 'in_arbeit' where id = v_p.id;
    perform public.qual_end(v_prev);
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.protocol_rows;
create trigger ab_guard before insert or update on public.protocol_rows for each row execute function public.protocol_rows_guard();

-- ---------- Arbeitsplätze und Prüfmittel: Firma und Schlüssel fest ----------
create or replace function public.workplaces_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.org_id <> old.org_id then raise exception 'Firma eines Arbeitsplatzes ist fest' using errcode = '42501'; end if;
  new.team := btrim(new.team); new.name := regexp_replace(btrim(new.name), '\s+', ' ', 'g');
  return new;
end $$;
drop trigger if exists ab_guard on public.workplaces;
create trigger ab_guard before insert or update on public.workplaces for each row execute function public.workplaces_guard();

create or replace function public.pk_gauges_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and (new.org_id, new.gauge_key) is distinct from (old.org_id, old.gauge_key) then
    raise exception 'Firma und Schlüssel eines Prüfmittels sind fest' using errcode = '42501';
  end if;
  new.name := regexp_replace(btrim(new.name), '\s+', ' ', 'g');
  return new;
end $$;
drop trigger if exists ab_guard on public.pk_gauges;
create trigger ab_guard before insert or update on public.pk_gauges for each row execute function public.pk_gauges_guard();

-- ---------- Prüfergebnisse: nur über pk_records_save, nie änderbar ----------
create or replace function public.pk_records_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then raise exception 'Prüfergebnisse sind unveränderlich (Nachweis)' using errcode = '42501'; end if;
  if not public.qual_rpc() and not public.is_operator() then raise exception 'Prüfergebnisse werden nur über pk_records_save gespeichert' using errcode = '42501'; end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.pk_records;
create trigger ab_guard before insert or update on public.pk_records for each row execute function public.pk_records_guard();

-- =====================================================================================================
-- 4. Audit-Trail: jede Zeilenänderung in audit_log
--    (Prüfergebnisse schreibt pk_records_save als einen Eintrag je Prüfung an der Prüfkarte)
-- =====================================================================================================
do $$
declare r record;
begin
  for r in select * from (values ('fault_catalog', 'fehlerbild', 'name'), ('routing_rules', 'rule', 'cat'), ('norm_tables', 'norm', 'title'),
                                 ('inspection_orders', 'pruef', 'nr'), ('protocols', 'mass', 'nr'), ('protocol_rows', 'mass', 'feature'),
                                 ('workplaces', 'arbeitsplatz', 'name'), ('pk_gauges', 'pk_gauge', 'name')) v(tbl, entity, ref) loop
    execute format('drop trigger if exists zz_audit on public.%I', r.tbl);
    execute format('create trigger zz_audit after insert or update on public.%I for each row execute function public.audit_row(%L, %L)', r.tbl, r.entity, r.ref);
  end loop;
end $$;

-- =====================================================================================================
-- 5. RPCs (je eine Transaktion; Name und Zeit vom Server)
-- =====================================================================================================
-- Startwerte: Prüfregeln je fehlender Kategorie, Normtabellen je fehlendem Startwert-Schlüssel. Werte aus src/lib/pruefLogic.ts
-- (SEED_RULES, seedNorms – eine Quelle). Wiederholbar; ändert vorhandene Einträge nie.
-- p_rules = [{cat, phase, scenario, dept, suffix, flow, keepHook, dueDays, note}], p_norms = [{seedKey, code, cls, title, kind, lookup, crit2Label, rows, note, source, active}]
create or replace function public.pruef_init(p_org uuid, p_rules jsonb, p_norms jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare x jsonb; n_r int := 0; n_n int := 0; v_prev text;
begin
  if not (public.can_edit(p_org) or public.setup_mode(p_org) or public.is_operator()) then
    raise exception 'Startwerte für Prüfregeln und Normen legt ein Bearbeiter an' using errcode = '42501';
  end if;
  if not exists (select 1 from public.organizations where id = p_org) then raise exception 'Firma nicht gefunden'; end if;
  perform pg_advisory_xact_lock(hashtext('pruef_init:' || p_org::text));
  v_prev := public.qual_begin();
  for x in select * from jsonb_array_elements(coalesce(p_rules, '[]')) loop
    if not exists (select 1 from public.routing_rules where org_id = p_org and cat = x->>'cat') then
      insert into public.routing_rules (org_id, cat, phase, scenario, dept, suffix, flow, keep_hook, due_days, note)
      values (p_org, x->>'cat', x->>'phase', coalesce(x->>'scenario', ''), nullif(x->>'dept', ''), nullif(x->>'suffix', ''), x->>'flow',
              coalesce((x->>'keepHook')::boolean, false), coalesce((x->>'dueDays')::int, 0), coalesce(x->>'note', ''));
      n_r := n_r + 1;
    end if;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_norms, '[]')) loop
    if coalesce(x->>'seedKey', '') = '' then raise exception 'Startwert ohne Schlüssel' using errcode = '23514'; end if;
    if not exists (select 1 from public.norm_tables where org_id = p_org and seed_key = x->>'seedKey') then
      insert into public.norm_tables (org_id, seed_key, code, cls, title, kind, lookup, crit2_label, rows, note, source, active)
      values (p_org, x->>'seedKey', x->>'code', coalesce(x->>'cls', ''), x->>'title', x->>'kind', x->>'lookup', coalesce(x->>'crit2Label', ''),
              coalesce(x->'rows', '[]'), coalesce(x->>'note', ''), coalesce(x->>'source', ''), coalesce((x->>'active')::boolean, false));
      n_n := n_n + 1;
    end if;
  end loop;
  perform public.qual_end(v_prev);
  return jsonb_build_object('rules', n_r, 'norms', n_n);
end $$;

-- Ein Schritt des Prüfauftrags (wie actP in src/lib/pruefStore.ts). Prüflagerplatz, Frist und Zielplatz rechnet der Server aus Prüfregel
-- und Lagerort (Stammdaten); fehlt der Lagerort am Server, gilt der Platz aus p_data.
--   buchen       bestellt → eingegangen               {place}              ab Melder; gescannter Platz muss zum Soll-Platz passen
--   anfordern    eingegangen → angefordert            {length, count}      ab Bearbeiter
--   liefern      eingegangen/angefordert → an_pruefstelle {qty}            ab Melder
--   starten      an_pruefstelle → in_pruefung (ab Bearbeiter); bei Hochregal-Ablauf auch eingegangen → in_pruefung (ab Melder)
--   abschliessen in_pruefung → abgeschlossen          {result, note, defectId, finalPlace}  ab Bearbeiter, Sonderfreigabe nur mit Freigabe-Recht
--   skiplot      eingegangen/angefordert/an_pruefstelle → abgeschlossen {reason, finalPlace}  ab Bearbeiter
--   umbuchen     abgeschlossen → umgebucht            ab Melder
create or replace function public.order_advance(p_order uuid, p_action text, p_data jsonb default '{}')
returns public.inspection_orders language plpgsql security definer set search_path = public as $$
declare o public.inspection_orders; r public.routing_rules; l public.storage_locations; v_prev text; v_soll text; v_note text; v_res text;
        v_nok int; v_final text; v_d jsonb := coalesce(p_data, '{}');
begin
  select * into o from public.inspection_orders where id = p_order for update;
  if o.id is null or not public.can_report(o.org_id) then raise exception 'Prüfauftrag nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  select * into r from public.routing_rules where org_id = o.org_id and cat = o.cat;
  if r.cat is null then raise exception 'Prüfregel für Kategorie % fehlt (Startwerte anlegen)', o.cat using errcode = '23514'; end if;
  select * into l from public.storage_locations where org_id = o.org_id and code = o.lagerort;
  v_soll := case when r.suffix is null then '' when l.id is not null then l.test_prefix || r.suffix else coalesce(v_d->>'place', '') end;
  v_prev := public.qual_begin();
  case p_action
    when 'buchen' then
      if o.stage <> 'bestellt' then raise exception 'Auftrag ist nicht im Status „Bestellt“' using errcode = '23514'; end if;
      if public.place_key(v_d->>'place') <> public.place_key(v_soll) then
        raise exception 'Falscher Lagerplatz – Soll-Platz %', v_soll using errcode = '23514';
      end if;
      update public.inspection_orders set stage = 'eingegangen', booked_place = v_soll, due = public.org_today(o.org_id) + r.due_days, stage_at = now()
       where id = o.id returning * into o;
    when 'anfordern' then
      if not public.can_edit(o.org_id) then raise exception 'Prüfling anfordern ab Bearbeiter' using errcode = '42501'; end if;
      if o.stage <> 'eingegangen' then raise exception 'Anfordern nur, solange die Ware im Prüflager liegt' using errcode = '23514'; end if;
      if btrim(coalesce(v_d->>'count', '')) = '' then raise exception 'Bitte die Anzahl angeben' using errcode = '23514'; end if;
      update public.inspection_orders set stage = 'angefordert', request = jsonb_build_object('length', btrim(coalesce(v_d->>'length', '')), 'count', btrim(v_d->>'count')), stage_at = now()
       where id = o.id returning * into o;
    when 'liefern' then
      if o.stage not in ('eingegangen', 'angefordert') then raise exception 'Übergabe an die Prüfstelle nur nach dem Eingang' using errcode = '23514'; end if;
      update public.inspection_orders set stage = 'an_pruefstelle', handover_qty = left(btrim(coalesce(v_d->>'qty', '')), 60), stage_at = now()
       where id = o.id returning * into o;
    when 'starten' then
      if o.stage = 'eingegangen' and r.flow = 'hochregal' then null;
      elsif o.stage = 'an_pruefstelle' then
        if not public.can_edit(o.org_id) then raise exception 'Prüfung starten ab Bearbeiter' using errcode = '42501'; end if;
      else raise exception 'Prüfung starten erst, wenn der Prüfling an der Prüfstelle ist' using errcode = '23514'; end if;
      update public.inspection_orders set stage = 'in_pruefung', stage_at = now() where id = o.id returning * into o;
    when 'abschliessen' then
      if not public.can_edit(o.org_id) then raise exception 'Prüfentscheidungen trifft ein Bearbeiter' using errcode = '42501'; end if;
      if o.stage <> 'in_pruefung' then raise exception 'Auftrag ist nicht in Prüfung' using errcode = '23514'; end if;
      v_res := coalesce(v_d->>'result', ''); v_note := btrim(coalesce(v_d->>'note', ''));
      if v_res not in ('io', 'nio', 'sonder') then raise exception 'Ergebnis i.O., n.i.O. oder Sonderfreigabe angeben' using errcode = '23514'; end if;
      if v_res = 'sonder' and not public.can_approve(o.org_id) then raise exception 'Sonderfreigabe darf nur die QM-Leitung (Freigabe-Recht) erteilen' using errcode = '42501'; end if;
      if v_res <> 'io' and v_note = '' then raise exception 'Bitte Begründung / Befund eintragen' using errcode = '23514'; end if;
      if v_res = 'nio' and coalesce(v_d->>'defectId', o.defect_id, '') = '' then raise exception 'n.i.O. braucht die angelegte Fehlermeldung' using errcode = '23514'; end if;
      if v_res = 'io' and o.protocol_id is not null then
        select count(*) into v_nok from public.protocol_rows x
         where x.protocol_id = o.protocol_id and not x.removed and x.nominal is not null and x.ist is not null and x.plus is not null and x.minus is not null
           and (round(x.ist - x.nominal, 6) > x.plus or round(x.ist - x.nominal, 6) < x.minus) and x.release <> 'sonder';
        if v_nok > 0 then raise exception 'Das Maßprotokoll enthält NON-CONFORM-Maße – i.O. nicht möglich' using errcode = '23514'; end if;
      end if;
      v_final := case when l.id is null then left(coalesce(v_d->>'finalPlace', ''), 120)
                      when v_res <> 'nio' then l.release_place || ' (' || l.name || ')' else l.block_place || ' (Sperrlager)' end;
      update public.inspection_orders set stage = 'abgeschlossen', result = v_res, result_note = v_note, final_place = v_final,
             defect_id = coalesce(nullif(v_d->>'defectId', ''), defect_id), stage_at = now()
       where id = o.id returning * into o;
    when 'skiplot' then
      if not public.can_edit(o.org_id) then raise exception 'Skip-Lot entscheidet QS (Bearbeiter) oder QM-Leitung' using errcode = '42501'; end if;
      if o.stage not in ('eingegangen', 'angefordert', 'an_pruefstelle') then raise exception 'Skip-Lot nur vor Prüfbeginn möglich' using errcode = '23514'; end if;
      v_note := btrim(coalesce(v_d->>'reason', ''));
      if v_note = '' then raise exception 'Bitte den Grund für Skip-Lot angeben' using errcode = '23514'; end if;
      v_final := case when l.id is null then left(coalesce(v_d->>'finalPlace', ''), 120) else l.release_place || ' (' || l.name || ')' end;
      update public.inspection_orders set stage = 'abgeschlossen', result = 'io', skip_lot = true, result_note = 'Skip-Lot (reduzierte Prüfung): ' || v_note,
             final_place = v_final, stage_at = now()
       where id = o.id returning * into o;
    when 'umbuchen' then
      if o.stage <> 'abgeschlossen' then raise exception 'Umbuchen erst nach dem Prüfabschluss' using errcode = '23514'; end if;
      update public.inspection_orders set stage = 'umgebucht', stage_at = now() where id = o.id returning * into o;
    else
      raise exception 'Unbekannter Schritt %', p_action using errcode = '22023';
  end case;
  perform public.qual_end(v_prev);
  return o;
end $$;

-- Verhinderte Fehlbuchung (Poka-Yoke): nur ein Protokolleintrag, keine Datenänderung
create or replace function public.order_misbook(p_order uuid, p_scanned text)
returns void language plpgsql security definer set search_path = public as $$
declare o public.inspection_orders; r public.routing_rules; l public.storage_locations; v_soll text;
begin
  select * into o from public.inspection_orders where id = p_order;
  if o.id is null or not public.can_report(o.org_id) then raise exception 'Prüfauftrag nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  select * into r from public.routing_rules where org_id = o.org_id and cat = o.cat;
  select * into l from public.storage_locations where org_id = o.org_id and code = o.lagerort;
  v_soll := case when r.suffix is null then '–' when l.id is not null then l.test_prefix || r.suffix else '–' end;
  perform public.audit_append(o.org_id, null, 'pruef', o.id::text, o.nr, 'system', jsonb_build_object('misbook', true, 'scanned', left(coalesce(p_scanned, ''), 40), 'soll', v_soll),
    'Fehlbuchung verhindert: gescannt „' || left(btrim(coalesce(p_scanned, '')), 20) || '“, Soll-Platz ' || v_soll);
end $$;

-- Maße als Vorgabe freigeben: alle KI-Entwürfe geprüft, alle Maße mit SOLL und Toleranz
create or replace function public.protocol_generate(p_protocol uuid)
returns public.protocols language plpgsql security definer set search_path = public as $$
declare p public.protocols; v_total int; v_drafts int; v_notol int; v_prev text;
begin
  select * into p from public.protocols where id = p_protocol for update;
  if p.id is null or not public.can_edit(p.org_id) then raise exception 'Maßprotokoll nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if p.status = 'freigegeben' then raise exception 'Maßprotokoll ist schon unterschrieben' using errcode = '23514'; end if;
  select count(*), count(*) filter (where ai and not confirmed), count(*) filter (where nominal is null or plus is null or minus is null)
    into v_total, v_drafts, v_notol from public.protocol_rows where protocol_id = p.id and not removed;
  if v_total = 0 then raise exception 'Noch keine Maße erfasst' using errcode = '23514'; end if;
  if v_drafts > 0 then raise exception '% KI-Vorschläge sind noch nicht geprüft', v_drafts using errcode = '23514'; end if;
  if v_notol > 0 then raise exception '% Maße ohne SOLL oder Toleranz', v_notol using errcode = '23514'; end if;
  if p.status = 'offen' then
    v_prev := public.qual_begin();
    update public.protocols set status = 'in_arbeit' where id = p.id returning * into p;
    perform public.qual_end(v_prev);
  end if;
  return p;
end $$;

-- Inhalts-Prüfsumme eines Maßprotokolls (Kopf, Maßzeilen, Unterschrift; Zeit in UTC – unabhängig von Zeitzone und Datumsformat)
create or replace function public.protocol_digest(p_protocol uuid, p_by text, p_at timestamptz) returns text
language sql stable security definer set search_path = public as $$
  select encode(sha256(convert_to(jsonb_build_object(
    'nr', p.nr, 'order', p.order_id, 'artBez', p.art_bez, 'artNr', p.art_nr, 'abteilung', p.abteilung, 'ersteller', p.ersteller, 'pruefling', p.pruefling,
    'lieferant', p.lieferant, 'datum', to_char(p.datum, 'YYYY-MM-DD'), 'detail', p.detail, 'drawingNo', p.drawing_no, 'drawingRev', p.drawing_rev,
    'generalTol', p.general_tol, 'crit2', p.crit2, 'file', p.file -> 'sha256',
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'nr', x.nr, 'feature', x.feature, 'kind', x.kind, 'nominal', x.nominal, 'plus', x.plus,
              'minus', x.minus, 'tolSource', x.tol_source, 'normRef', x.norm_ref, 'fit', x.fit, 'leg', x.leg, 'special', x.special, 'ist', x.ist,
              'gauge', x.gauge, 'remark', x.remark, 'release', x.release) order by x.nr, x.id)
            from public.protocol_rows x where x.protocol_id = p.id and not x.removed), '[]'),
    'by', p_by, 'at', to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))::text, 'UTF8')), 'hex')
  from public.protocols p where p.id = p_protocol
$$;

-- Abschluss mit Unterschrift: vollständig gemessen, Freigabe je Maß, kein NON-CONFORM als i.O.; Siegel vom Server, danach gesperrt
create or replace function public.protocol_sign(p_protocol uuid)
returns public.protocols language plpgsql security definer set search_path = public as $$
declare p public.protocols; v_total int; v_drafts int; v_notol int; v_open int; v_norel int; v_wrong int; v_prev text;
        v_by text; v_at timestamptz := now();
begin
  select * into p from public.protocols where id = p_protocol for update;
  if p.id is null or not public.can_edit(p.org_id) then raise exception 'Abschließen dürfen Bearbeiter oder QM-Leitung' using errcode = '42501'; end if;
  if p.status = 'freigegeben' then raise exception 'Maßprotokoll ist schon unterschrieben' using errcode = '23514'; end if;
  perform 1 from public.protocol_rows where protocol_id = p.id for update;
  select count(*), count(*) filter (where ai and not confirmed), count(*) filter (where nominal is null or plus is null or minus is null),
         count(*) filter (where ist is null), count(*) filter (where release = ''),
         count(*) filter (where release = 'io' and nominal is not null and ist is not null and plus is not null and minus is not null
                          and (round(ist - nominal, 6) > plus or round(ist - nominal, 6) < minus))
    into v_total, v_drafts, v_notol, v_open, v_norel, v_wrong from public.protocol_rows where protocol_id = p.id and not removed;
  if v_total = 0 then raise exception 'Noch keine Maße erfasst' using errcode = '23514'; end if;
  if v_drafts > 0 or v_notol > 0 then raise exception 'Erst Vorgabe vervollständigen (KI-Entwürfe prüfen, Toleranzen ergänzen)' using errcode = '23514'; end if;
  if v_open > 0 then raise exception 'Noch % Maße ohne IST-Wert', v_open using errcode = '23514'; end if;
  if v_norel > 0 then raise exception 'Bei % Maßen fehlt die Spalte „Freigabe“', v_norel using errcode = '23514'; end if;
  if v_wrong > 0 then raise exception '% NON-CONFORM-Maße sind als „i.O.“ markiert – nur n.i.O. oder Sonderfreigabe möglich', v_wrong using errcode = '23514'; end if;
  v_by := public.actor_name(p.org_id);
  v_prev := public.qual_begin();
  update public.protocols set status = 'freigegeben', status_note = '', signed_by = v_by, signed_at = v_at, hash = public.protocol_digest(p.id, v_by, v_at)
   where id = p.id returning * into p;
  perform public.qual_end(v_prev);
  return p;
end $$;

-- Wieder öffnen mit Grund: Siegel und Unterschrift entfallen, das alte Siegel bleibt im Audit-Trail
create or replace function public.protocol_reopen(p_protocol uuid, p_reason text)
returns public.protocols language plpgsql security definer set search_path = public as $$
declare p public.protocols; v_prev text;
begin
  select * into p from public.protocols where id = p_protocol for update;
  if p.id is null or not public.can_edit(p.org_id) then raise exception 'Maßprotokoll nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if p.status <> 'freigegeben' then raise exception 'Maßprotokoll ist nicht unterschrieben' using errcode = '23514'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Bitte einen Grund angeben (mind. 5 Zeichen)' using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  update public.protocols set status = 'in_arbeit', status_note = 'Wieder geöffnet: ' || left(btrim(p_reason), 480), signed_by = null, signed_at = null, hash = null
   where id = p.id returning * into p;
  perform public.qual_end(v_prev);
  return p;
end $$;

-- Prüfergebnisse an der Maschine speichern (eine Prüfung = mehrere Merkmale). Zeit und Prüfer vom Server; i.O./n.i.O. bei Messwerten
-- muss zu den mitgegebenen Grenzen passen. Ein Eintrag im Audit-Trail der Prüfkarte.
-- p_card = {nr, rev, team, machine, article}, p_rows = [{id?, merkmalId, merkmalNr, merkmal, art, value, usg, osg, einheit, ok, note}]
create or replace function public.pk_records_save(p_org uuid, p_dok text, p_card jsonb, p_batch text, p_rows jsonb, p_defect text default null)
returns integer language plpgsql security definer set search_path = public as $$
declare x jsonb; v_prev text; v_by text; v_at timestamptz := now(); n int := 0; v_nok int := 0; v_parts text[] := '{}'; v_ok boolean; v_val numeric;
        v_card jsonb := coalesce(p_card, '{}');
begin
  if not public.can_report(p_org) then raise exception 'Prüfergebnisse erfassen alle außer „Nur lesen“' using errcode = '42501'; end if;
  if coalesce(btrim(p_dok), '') = '' then raise exception 'Prüfkarte fehlt' using errcode = '23514'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 20 then raise exception '1 bis 20 Merkmale je Prüfung' using errcode = '23514'; end if;
  if p_defect is not null and not exists (select 1 from public.defects d where d.org_id = p_org and d.id::text = p_defect) then
    raise exception 'Fehlermeldung gehört nicht zu dieser Firma';
  end if;
  v_by := public.actor_name(p_org);
  v_prev := public.qual_begin();
  for x in select * from jsonb_array_elements(p_rows) loop
    v_val := case when x->>'art' = 'mess' then (x->>'value')::numeric end;
    v_ok := case when x->>'art' = 'mess' then v_val between (x->>'usg')::numeric and (x->>'osg')::numeric else coalesce((x->>'ok')::boolean, false) end;
    if x->>'art' = 'mess' and x ? 'ok' and (x->>'ok')::boolean is distinct from v_ok then
      raise exception 'Merkmal %: i.O./n.i.O. passt nicht zu den Grenzen', x->>'merkmalNr' using errcode = '23514';
    end if;
    insert into public.pk_records (id, org_id, at, by_name, dok_id, dok_nr, rev, team, machine, article, batch, merkmal_id, merkmal_nr, merkmal, art,
                                   value, usg, osg, einheit, ok, note, defect_id)
    values (coalesce(nullif(x->>'id', '')::uuid, gen_random_uuid()), p_org, v_at, v_by, btrim(p_dok), coalesce(v_card->>'nr', ''), coalesce((v_card->>'rev')::int, 0),
            coalesce(v_card->>'team', ''), coalesce(v_card->>'machine', ''), coalesce(v_card->>'article', ''), btrim(coalesce(p_batch, '')),
            x->>'merkmalId', (x->>'merkmalNr')::int, coalesce(x->>'merkmal', ''), x->>'art', v_val,
            case when x->>'art' = 'mess' then (x->>'usg')::numeric end, case when x->>'art' = 'mess' then (x->>'osg')::numeric end,
            case when x->>'art' = 'mess' then coalesce(x->>'einheit', '') else '' end, v_ok, btrim(coalesce(x->>'note', '')),
            case when not v_ok then p_defect end);
    n := n + 1;
    if not v_ok then v_nok := v_nok + 1; end if;
    v_parts := v_parts || ('M' || (x->>'merkmalNr') || ' ' || coalesce(x->>'merkmal', '') || ' '
                           || coalesce(replace(v_val::text, '.', ',') || ' ' || coalesce(x->>'einheit', '') || ' ', '') || case when v_ok then 'i.O.' else 'n.i.O.' end);
  end loop;
  perform public.qual_end(v_prev);
  perform public.audit_append(p_org, null, 'dok', btrim(p_dok), coalesce(v_card->>'nr', ''), 'insert',
    jsonb_build_object('records', n, 'nok', v_nok, 'machine', v_card->>'machine', 'batch', btrim(coalesce(p_batch, '')), 'defect_id', p_defect),
    'Prüfung erfasst an ' || coalesce(v_card->>'machine', '–') || case when btrim(coalesce(p_batch, '')) <> '' then ' (' || btrim(p_batch) || ')' else '' end || ': '
      || array_to_string(v_parts, ' · ') || case when p_defect is not null then ' → gesperrte Fehlermeldung angelegt' when v_nok > 0 then ' → ohne Fehlermeldung' else '' end);
  return n;
end $$;

-- =====================================================================================================
-- 6. Row Level Security
-- =====================================================================================================
alter table public.fault_catalog enable row level security;
alter table public.routing_rules enable row level security;
alter table public.norm_tables enable row level security;
alter table public.inspection_orders enable row level security;
alter table public.protocols enable row level security;
alter table public.protocol_rows enable row level security;
alter table public.workplaces enable row level security;
alter table public.pk_gauges enable row level security;
alter table public.pk_records enable row level security;

-- Stammdaten der Prüfung (Fehlerbilder, Prüfregeln, Normen, Arbeitsplätze, Prüfmittel): alle Mitglieder lesen, pflegen ab Bearbeiter
do $$
declare t text;
begin
  foreach t in array array['fault_catalog', 'norm_tables', 'workplaces', 'pk_gauges'] loop
    execute format('drop policy if exists p_select on public.%I', t);
    execute format('create policy p_select on public.%I for select using (public.is_member(org_id))', t);
    execute format('drop policy if exists p_insert on public.%I', t);
    execute format('create policy p_insert on public.%I for insert with check (public.can_edit(org_id))', t);
    execute format('drop policy if exists p_update on public.%I', t);
    execute format('create policy p_update on public.%I for update using (public.can_edit(org_id)) with check (public.can_edit(org_id))', t);
  end loop;
end $$;
drop policy if exists p_select on public.routing_rules;
create policy p_select on public.routing_rules for select using (public.is_member(org_id));
drop policy if exists p_update on public.routing_rules;
create policy p_update on public.routing_rules for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));
-- Prüfaufträge: alle Mitglieder lesen; anlegen und Kopfdaten ändern alle außer „Nur lesen“ (Schritte über order_advance)
drop policy if exists p_select on public.inspection_orders;
create policy p_select on public.inspection_orders for select using (public.is_member(org_id));
drop policy if exists p_insert on public.inspection_orders;
create policy p_insert on public.inspection_orders for insert with check (public.can_report(org_id));
drop policy if exists p_update on public.inspection_orders;
create policy p_update on public.inspection_orders for update using (public.can_report(org_id)) with check (public.can_report(org_id));
-- Maßprotokolle: lesen alle außer Meldern (wie der Bereich „Maßprotokoll“), schreiben ab Bearbeiter
drop policy if exists p_select on public.protocols;
create policy p_select on public.protocols for select using (public.can_view_quality(org_id));
drop policy if exists p_insert on public.protocols;
create policy p_insert on public.protocols for insert with check (public.can_edit(org_id));
drop policy if exists p_update on public.protocols;
create policy p_update on public.protocols for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));
drop policy if exists p_select on public.protocol_rows;
create policy p_select on public.protocol_rows for select using (public.can_view_quality(org_id));
drop policy if exists p_insert on public.protocol_rows;
create policy p_insert on public.protocol_rows for insert with check (public.can_edit(org_id));
drop policy if exists p_update on public.protocol_rows;
create policy p_update on public.protocol_rows for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));
-- Prüfergebnisse: alle Mitglieder lesen (Verlauf, Cpk an der Karte); schreiben nur über pk_records_save
drop policy if exists p_select on public.pk_records;
create policy p_select on public.pk_records for select using (public.is_member(org_id));

-- =====================================================================================================
-- 7. Löschsperre, Härtung, Rechte
-- =====================================================================================================
do $$
declare t text;
begin
  foreach t in array array['fault_catalog', 'routing_rules', 'norm_tables', 'inspection_orders', 'protocols', 'protocol_rows', 'workplaces', 'pk_gauges', 'pk_records'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_no_delete', t);
    execute format('create trigger %I before delete on public.%I for each row execute function public.no_delete()', t || '_no_delete', t);
    perform public.core_harden(('public.' || t)::regclass);
  end loop;
end $$;

do $$
declare f text;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.fault_catalog, public.routing_rules, public.norm_tables, public.inspection_orders, public.protocols, public.protocol_rows,
                  public.workplaces, public.pk_gauges, public.pk_records from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select, insert, update on public.fault_catalog, public.norm_tables, public.inspection_orders, public.protocols, public.protocol_rows,
                                    public.workplaces, public.pk_gauges to authenticated;
    grant select, update on public.routing_rules to authenticated;
    revoke insert on public.routing_rules from authenticated;
    grant select on public.pk_records to authenticated;
    revoke insert, update on public.pk_records from authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select on public.fault_catalog, public.routing_rules, public.norm_tables, public.inspection_orders, public.protocols, public.protocol_rows,
                    public.workplaces, public.pk_gauges, public.pk_records to service_role;
  end if;
  foreach f in array array['public.pruef_init(uuid, jsonb, jsonb)', 'public.order_advance(uuid, text, jsonb)', 'public.order_misbook(uuid, text)',
                           'public.protocol_generate(uuid)', 'public.protocol_sign(uuid)', 'public.protocol_reopen(uuid, text)',
                           'public.pk_records_save(uuid, text, jsonb, text, jsonb, text)', 'public.fc_norm(text)', 'public.wp_key(text)', 'public.place_key(text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- interne Hilfe: nicht direkt aufrufbar (Siegel nur über protocol_sign)
  execute 'revoke all on function public.protocol_digest(uuid, text, timestamptz) from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function public.protocol_digest(uuid, text, timestamptz) from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on function public.protocol_digest(uuid, text, timestamptz) from authenticated'; end if;
end $$;
