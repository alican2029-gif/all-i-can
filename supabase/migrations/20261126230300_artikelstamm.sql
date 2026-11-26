-- =====================================================================================================
-- ALL I CAN · Artikelstamm (Paket 2: Produktgruppe → Produkt → Variante) · Supabase (PostgreSQL 15+)
-- Passend zu src/lib/articles.ts (Logik), src/lib/articleDb.ts (Typen + Mapper) und dem Werkzeug „Artikelstamm“ (#/artikel).
--
-- VORAUSSETZUNG: Migration 20261126230000_core (Firmen, Mitgliedschaften, Rechte-Hilfen, audit_log, core_harden).
-- VORAUSSETZUNG: Migration stammdaten (master_data_guard,
-- Änderungsprotokoll master_data_log mit SHA-256-Kette; dort sind die Einträge 'product_group', 'product', 'variant' erlaubt).
--
-- Grundsätze (wie im Prototyp, hier serverseitig erzwungen):
--   · Produktgruppen haben ein festes Kürzel (code) – Meldungen, Liefermengen und Pareto verweisen darauf.
--   · Produkte und Varianten haben einen festen Schlüssel (product_key / variant_key = id im Frontend). Datensätze speichern
--     den damals gewählten Text als Snapshot plus diesen Verweis (ArticleRef).
--   · Jede Artikelnummer gibt es je Organisation unter den aktiven Produkten UND Varianten nur einmal
--     (Vergleich ohne Leerzeichen, Groß-/Kleinschreibung egal). Varianten haben immer eine eigene Artikelnummer.
--   · Löschen gibt es nicht (active = false). Mindestens eine aktive Produktgruppe.
--   · Pflegen: Host, Administrator, QM-Leitung (can_approve). Lesen: alle Mitglieder. Jede Änderung → master_data_log.
--   · CSV-Import: das Frontend plant (Vorschau) und schreibt per insert/update – es gelten dieselben Regeln.
-- =====================================================================================================

-- Artikelnummer vergleichbar machen (wie normNo in src/lib/articles.ts)
create or replace function public.article_no_norm(p text) returns text language sql immutable as $$
  select upper(regexp_replace(coalesce(p, ''), '\s+', '', 'g'))
$$;

-- ---------- Produktgruppen ----------
create table if not exists public.product_groups (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  code        text not null check (code ~ '^[A-Z0-9]{1,6}$'),
  name        text not null check (char_length(btrim(name)) between 2 and 80),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  created_by  text not null,
  updated_at  timestamptz not null default now(),
  updated_by  text not null,
  unique (org_id, code)
);

-- ---------- Produkte ----------
create table if not exists public.products (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  product_key  text not null check (product_key ~ '^p-[A-Za-z0-9-]{1,60}$'),
  group_code   text not null,
  name         text not null check (char_length(btrim(name)) between 1 and 80 and name = btrim(name)),
  article_no   text not null default '' check (char_length(article_no) <= 40 and article_no = btrim(article_no)),
  drawing_no   text not null default '' check (char_length(drawing_no) <= 60),
  drawing_rev  text not null default '' check (char_length(drawing_rev) <= 20),
  active       boolean not null default true,
  source       text not null default 'manuell' check (source in ('manuell', 'csv')),
  created_at   timestamptz not null default now(),
  created_by   text not null,
  updated_at   timestamptz not null default now(),
  updated_by   text not null,
  unique (org_id, product_key),
  foreign key (org_id, group_code) references public.product_groups (org_id, code) on update restrict on delete restrict
);
create unique index if not exists products_name_uq on public.products (org_id, group_code, lower(name));
create unique index if not exists products_article_uq on public.products (org_id, public.article_no_norm(article_no)) where active and article_no <> '';
create index if not exists products_group_idx on public.products (org_id, group_code);

-- ---------- Varianten ----------
create table if not exists public.product_variants (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  variant_key  text not null check (variant_key ~ '^v-[A-Za-z0-9-]{1,60}$'),
  product_key  text not null,
  name         text not null check (char_length(btrim(name)) between 1 and 80 and name = btrim(name)),
  article_no   text not null check (char_length(btrim(article_no)) between 1 and 40 and article_no = btrim(article_no)),
  drawing_no   text not null default '' check (char_length(drawing_no) <= 60),   -- leer = Zeichnung des Produkts
  drawing_rev  text not null default '' check (char_length(drawing_rev) <= 20),
  active       boolean not null default true,
  source       text not null default 'manuell' check (source in ('manuell', 'csv')),
  created_at   timestamptz not null default now(),
  created_by   text not null,
  updated_at   timestamptz not null default now(),
  updated_by   text not null,
  unique (org_id, variant_key),
  foreign key (org_id, product_key) references public.products (org_id, product_key) on update restrict on delete restrict
);
create unique index if not exists product_variants_name_uq on public.product_variants (org_id, product_key, lower(name));
create unique index if not exists product_variants_article_uq on public.product_variants (org_id, public.article_no_norm(article_no)) where active;
create index if not exists product_variants_product_idx on public.product_variants (org_id, product_key);

-- =====================================================================================================
-- Schutzregeln
-- =====================================================================================================
-- Produktgruppen: Kürzel fest (master_data_guard aus Migration stammdaten), mindestens eine aktive Gruppe
drop trigger if exists product_groups_guard on public.product_groups;
create trigger product_groups_guard before insert or update on public.product_groups for each row execute function public.master_data_guard();

create or replace function public.product_groups_keep_one() returns trigger language plpgsql as $$
begin
  if old.active and not new.active and not exists (
    select 1 from public.product_groups g where g.org_id = new.org_id and g.active and g.id <> new.id) then
    raise exception 'Mindestens eine Produktgruppe muss aktiv bleiben';
  end if;
  return new;
end $$;
drop trigger if exists product_groups_keep_one on public.product_groups;
create trigger product_groups_keep_one before update of active on public.product_groups for each row execute function public.product_groups_keep_one();

-- Produkte und Varianten: Schlüssel fest, Zeitstempel, Artikelnummer über beide Tabellen eindeutig
create or replace function public.article_guard() returns trigger language plpgsql as $$
declare v_no text := public.article_no_norm(to_jsonb(new)->>'article_no'); v_owner text; v_grp_active boolean;
begin
  if tg_op = 'UPDATE' then
    if new.org_id <> old.org_id then raise exception 'Organisation ist nach dem Anlegen fest'; end if;
    if tg_table_name = 'products' and (to_jsonb(new)->>'product_key') <> (to_jsonb(old)->>'product_key') then raise exception 'Produktschlüssel ist nach dem Anlegen fest'; end if;
    if tg_table_name = 'product_variants' and ((to_jsonb(new)->>'variant_key') <> (to_jsonb(old)->>'variant_key') or (to_jsonb(new)->>'product_key') <> (to_jsonb(old)->>'product_key')) then
      raise exception 'Variante: Schlüssel und Produkt sind nach dem Anlegen fest';
    end if;
    new.created_at := old.created_at; new.created_by := old.created_by;
  end if;
  -- Neue Produkte nur in aktiven Gruppen
  if tg_table_name = 'products' and (tg_op = 'INSERT' or (to_jsonb(new)->>'group_code') <> (to_jsonb(old)->>'group_code')) then
    select g.active into v_grp_active from public.product_groups g where g.org_id = new.org_id and g.code = to_jsonb(new)->>'group_code';
    if not coalesce(v_grp_active, false) then raise exception 'Produktgruppe % ist nicht aktiv', to_jsonb(new)->>'group_code'; end if;
  end if;
  -- Artikelnummer unter allen aktiven Produkten und Varianten der Organisation nur einmal
  if new.active and v_no <> '' then
    perform pg_advisory_xact_lock(hashtext('article_no:' || new.org_id::text || ':' || v_no));
    select p.name into v_owner from public.products p
     where p.org_id = new.org_id and p.active and public.article_no_norm(p.article_no) = v_no and p.id <> new.id limit 1;
    if v_owner is null then
      select p.name || ' ' || v.name into v_owner from public.product_variants v join public.products p on p.org_id = v.org_id and p.product_key = v.product_key
       where v.org_id = new.org_id and v.active and public.article_no_norm(v.article_no) = v_no and v.id <> new.id limit 1;
    end if;
    if v_owner is not null then raise exception 'Artikelnummer % ist schon vergeben (%)', to_jsonb(new)->>'article_no', v_owner; end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists products_guard on public.products;
create trigger products_guard before insert or update on public.products for each row execute function public.article_guard();
drop trigger if exists product_variants_guard on public.product_variants;
create trigger product_variants_guard before insert or update on public.product_variants for each row execute function public.article_guard();

-- Nie löschen – auch nicht mit Service-Rolle aus Versehen
create or replace function public.article_no_delete() returns trigger language plpgsql as $$
begin raise exception 'Artikelstamm: nicht löschen, sondern deaktivieren (active = false)'; end $$;
drop trigger if exists product_groups_no_delete on public.product_groups;
create trigger product_groups_no_delete before delete on public.product_groups for each row execute function public.article_no_delete();
drop trigger if exists products_no_delete on public.products;
create trigger products_no_delete before delete on public.products for each row execute function public.article_no_delete();
drop trigger if exists product_variants_no_delete on public.product_variants;
create trigger product_variants_no_delete before delete on public.product_variants for each row execute function public.article_no_delete();

-- Änderungsprotokoll (SHA-256-Kette, gemeinsam mit den übrigen Stammdaten)
drop trigger if exists product_groups_audit on public.product_groups;
create trigger product_groups_audit after insert or update on public.product_groups for each row execute function public.master_data_audit();
drop trigger if exists products_audit on public.products;
create trigger products_audit after insert or update on public.products for each row execute function public.master_data_audit();
drop trigger if exists product_variants_audit on public.product_variants;
create trigger product_variants_audit after insert or update on public.product_variants for each row execute function public.master_data_audit();

-- =====================================================================================================
-- Ansicht: alle wählbaren Artikel (wie articleHits in src/lib/articles.ts) – Zeichnung der Variante, sonst des Produkts
-- =====================================================================================================
create or replace view public.article_hits with (security_invoker = true) as
select p.org_id, p.product_key, null::text as variant_key, 'produkt'::text as kind, p.article_no, p.name, p.group_code, g.name as group_name,
       p.drawing_no, p.drawing_rev, (p.active and g.active) as active
  from public.products p join public.product_groups g on g.org_id = p.org_id and g.code = p.group_code
 where p.article_no <> '' or not exists (select 1 from public.product_variants v where v.org_id = p.org_id and v.product_key = p.product_key)
union all
select v.org_id, v.product_key, v.variant_key, 'variante', v.article_no, p.name || ' ' || v.name, p.group_code, g.name,
       case when v.drawing_no <> '' then v.drawing_no else p.drawing_no end, case when v.drawing_no <> '' then v.drawing_rev else p.drawing_rev end,
       (v.active and p.active and g.active)
  from public.product_variants v
  join public.products p on p.org_id = v.org_id and p.product_key = v.product_key
  join public.product_groups g on g.org_id = p.org_id and g.code = p.group_code;

-- =====================================================================================================
-- Row Level Security: alle Mitglieder lesen, Host/Administrator/QM-Leitung pflegen, niemand löscht.
-- =====================================================================================================
alter table public.product_groups enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
drop policy if exists pg_select on public.product_groups;   create policy pg_select on public.product_groups for select using (public.is_member(org_id));
drop policy if exists pg_insert on public.product_groups;   create policy pg_insert on public.product_groups for insert with check (public.can_approve(org_id));
drop policy if exists pg_update on public.product_groups;   create policy pg_update on public.product_groups for update using (public.can_approve(org_id)) with check (public.can_approve(org_id));
drop policy if exists pr_select on public.products;         create policy pr_select on public.products for select using (public.is_member(org_id));
drop policy if exists pr_insert on public.products;         create policy pr_insert on public.products for insert with check (public.can_approve(org_id));
drop policy if exists pr_update on public.products;         create policy pr_update on public.products for update using (public.can_approve(org_id)) with check (public.can_approve(org_id));
drop policy if exists pv_select on public.product_variants; create policy pv_select on public.product_variants for select using (public.is_member(org_id));
drop policy if exists pv_insert on public.product_variants; create policy pv_insert on public.product_variants for insert with check (public.can_approve(org_id));
drop policy if exists pv_update on public.product_variants; create policy pv_update on public.product_variants for update using (public.can_approve(org_id)) with check (public.can_approve(org_id));
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.product_groups, public.products, public.product_variants, public.article_hits from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select, insert, update on public.product_groups, public.products, public.product_variants to authenticated;
    revoke delete on public.product_groups, public.products, public.product_variants from authenticated;
    grant select on public.article_hits to authenticated;
  end if;
end $$;

-- ---------- Härtung (AP 1a): kein DELETE/TRUNCATE für App-Rollen, Fremdschlüssel org_id → organizations ----------
select public.core_harden(t) from unnest(array['public.product_groups', 'public.products', 'public.product_variants']::regclass[]) t;
