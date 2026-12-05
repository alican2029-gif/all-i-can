-- =====================================================================================================
-- ALL I CAN · Fehlerkosten & Einsparungen (AP 3f) · Supabase / PostgreSQL 15+
-- Läuft nach lieferanten_audit (AP 3e). Wiederholbar.
--   · org_settings.cost_rules: Kostenarten je Firma {types: [{code, label, basis stunden|stueck|betrag, rate, active}]}
--     – Code fest, deaktivieren statt löschen; Stundensätze je Kostenart; Speichern über cost_rules_save (Host, Administrator,
--     QM-Leitung). Startwerte: Ausschuss (Stück × Stückwert), Nacharbeit, Sortieraufwand, Stillstand (Stunden × Satz), Pauschale.
--   · quality_costs: Buchungen
--       kind 'fehler'      an einer Fehlermeldung (ref_type 'defect'): Kostenart, Menge, Satz, Betrag = Menge × Satz (Server);
--                          „weiterbelastbar an Lieferant“ nur mit Lieferant an der Meldung; Forderung offen → belastet →
--                          erstattet | abgelehnt
--       kind 'einsparung'  an einer Maßnahme (ref_type 'measure', alle Maßnahmen aus capa_all): Einsparung pro Jahr und
--                          einmaliger Aufwand; als realisiert zählt sie, sobald die Maßnahme erledigt ist (rechnet die App)
--     Satz bei Stunden-Kostenarten immer aus den Firmeneinstellungen; Kostenart, Bezeichnung, Grundlage und Satz werden als
--     Stand gespeichert. Betrag, Name und Zeit vom Server. Buchungen sind fest – nur Forderungsstatus, Notiz und Storno (mit
--     Grund, endgültig) ändern sich. Nichts wird gelöscht. Lesen ab Bearbeiter/Leser (Qualitätsdaten), buchen ab Bearbeiter.
-- =====================================================================================================

-- ---------- Bereich und Audit-Trail ----------
insert into public.app_areas (key, label, levels, sort_order, ignores_restriction, implied_by) values
  ('kosten', 'Fehlerkosten & Einsparungen', array['host', 'admin', 'freigabe', 'bearbeiten', 'lesen'], 326, false, null)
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
    else array['verwaltung']
  end
$$;

-- ---------- Kostenarten je Firma ----------
alter table public.org_settings add column if not exists cost_rules jsonb not null default '{}';

create or replace function public.cost_rules_default() returns jsonb language sql immutable as $$
  select '{"types":[
    {"code":"ausschuss","label":"Ausschuss (Material)","basis":"stueck","rate":0,"active":true},
    {"code":"nacharbeit","label":"Nacharbeit","basis":"stunden","rate":55,"active":true},
    {"code":"sortieren","label":"Sortieraufwand","basis":"stunden","rate":45,"active":true},
    {"code":"stillstand","label":"Stillstand","basis":"stunden","rate":120,"active":true},
    {"code":"pauschale","label":"Pauschale","basis":"betrag","rate":1,"active":true}]}'::jsonb
$$;

-- null = gültig. types: 1–30, code ^[a-z0-9_-]{1,30}$ eindeutig, label 2–60 eindeutig (aktive), basis stunden|stueck|betrag,
-- rate 0–100000 mit höchstens 2 Nachkommastellen (betrag: genau 1), mindestens eine aktive Kostenart
create or replace function public.cost_rules_error(p jsonb) returns text language plpgsql immutable as $$
declare t jsonb := p->'types';
begin
  if p is null or jsonb_typeof(p) <> 'object' then return 'Kostenregeln müssen ein Objekt sein'; end if;
  if t is null then return null; end if;
  if jsonb_typeof(t) <> 'array' or jsonb_array_length(t) not between 1 and 30 then return 'Kostenarten: 1 bis 30'; end if;
  if exists (select 1 from jsonb_array_elements(t) x where jsonb_typeof(x) <> 'object'
       or jsonb_typeof(x->'code') is distinct from 'string' or (x->>'code') !~ '^[a-z0-9_-]{1,30}$'
       or jsonb_typeof(x->'label') is distinct from 'string' or char_length(btrim(x->>'label')) not between 2 and 60
       or (x->>'basis') is null or (x->>'basis') not in ('stunden', 'stueck', 'betrag')
       or jsonb_typeof(x->'rate') is distinct from 'number' or (x->>'rate')::numeric < 0 or (x->>'rate')::numeric > 100000
       or (x->>'rate')::numeric <> round((x->>'rate')::numeric, 2)
       or ((x->>'basis') = 'betrag' and (x->>'rate')::numeric <> 1)
       or jsonb_typeof(x->'active') is distinct from 'boolean') then
    return 'Kostenart ungültig (Code a–z/0–9, Bezeichnung 2–60 Zeichen, Grundlage Stunden/Stück/Betrag, Satz 0–100 000 €)';
  end if;
  if (select count(distinct x->>'code') from jsonb_array_elements(t) x) <> jsonb_array_length(t) then return 'Kostenart: Code doppelt'; end if;
  if not exists (select 1 from jsonb_array_elements(t) x where (x->>'active')::boolean) then return 'Mindestens eine aktive Kostenart'; end if;
  if (select count(*) - count(distinct lower(btrim(x->>'label'))) from jsonb_array_elements(t) x where (x->>'active')::boolean) > 0 then
    return 'Kostenart: Bezeichnung doppelt';
  end if;
  return null;
end $$;
alter table public.org_settings drop constraint if exists org_settings_cost_rules_check;
alter table public.org_settings add constraint org_settings_cost_rules_check check (public.cost_rules_error(cost_rules) is null);

-- wirksame Kostenarten (gespeichert oder Startwerte)
create or replace function public.cost_types_effective(p_org uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select cost_rules->'types' from public.org_settings where org_id = p_org and cost_rules ? 'types' and (public.is_member(p_org) or public.is_operator())),
                  public.cost_rules_default()->'types')
$$;

create or replace function public.cost_rules_save(p_org uuid, p_value jsonb, p_text text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_types jsonb; v_new jsonb; v_err text; v_gone text;
begin
  if not public.can_approve(p_org) then raise exception 'Kostenarten ändern dürfen Host, Administrator und QM-Leitung' using errcode = '42501'; end if;
  select cost_rules into v_old from public.org_settings where org_id = p_org;
  v_types := public.cost_types_effective(p_org);
  v_new := coalesce(v_old, '{}') || jsonb_build_object('types', p_value);
  v_err := public.cost_rules_error(v_new);
  if v_err is not null then raise exception '%', v_err using errcode = '23514'; end if;
  select string_agg(o->>'code', ', ') into v_gone from jsonb_array_elements(v_types) o
    where not exists (select 1 from jsonb_array_elements(p_value) x where x->>'code' = o->>'code');
  if v_gone is not null then raise exception 'Kostenarten werden deaktiviert, nicht gelöscht (%)', v_gone using errcode = '23514'; end if;
  if exists (select 1 from jsonb_array_elements(v_types) o join jsonb_array_elements(p_value) x on x->>'code' = o->>'code' where x->>'basis' <> o->>'basis') then
    raise exception 'Die Grundlage einer Kostenart ist fest' using errcode = '23514';
  end if;
  if v_new is not distinct from v_old then return v_new; end if;
  insert into public.org_settings as o (org_id, erp_name, cost_rules, updated_by) values (p_org, '', v_new, public.actor_name(p_org))
  on conflict (org_id) do update set cost_rules = excluded.cost_rules;
  perform public.audit_append(p_org, null, 'kosten', 'regeln', 'Kostenarten', 'update',
    jsonb_build_object('types', jsonb_build_object('old', v_types, 'new', p_value)), coalesce(nullif(left(p_text, 500), ''), 'Kostenarten geändert'));
  return v_new;
end $$;

-- ---------- Buchungen ----------
create table if not exists public.quality_costs (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  kind           text not null check (kind in ('fehler', 'einsparung')),
  ref_type       text not null check (ref_type in ('defect', 'measure')),
  ref_id         uuid not null,
  cost_type      text not null check (cost_type ~ '^[a-z0-9_-]{1,30}$'),
  type_label     text not null default '' check (char_length(type_label) <= 60),
  basis          text not null check (basis in ('stunden', 'stueck', 'betrag')),
  qty            numeric(14, 2) not null check (qty > 0 and qty < 1e9),
  rate           numeric(12, 2) not null check (rate >= 0 and rate <= 100000),
  amount         numeric(16, 2) not null default 0,
  invest         numeric(16, 2) not null default 0 check (invest >= 0 and invest < 1e12),
  cost_date      date not null,
  note           text not null default '' check (char_length(note) <= 1000),
  supplier       text not null default '' check (char_length(supplier) <= 200),
  supplier_id    uuid references public.suppliers (id) on delete restrict,
  chargeable     boolean not null default false,
  claim          text not null default '' check (claim in ('', 'offen', 'belastet', 'erstattet', 'abgelehnt')),
  removed        boolean not null default false,
  removed_reason text not null default '' check (char_length(removed_reason) <= 500),
  created_at     timestamptz not null default now(),
  created_by     text not null default '',
  updated_at     timestamptz not null default now(),
  updated_by     text not null default '',
  constraint quality_costs_kind_ref check ((kind = 'fehler') = (ref_type = 'defect')),
  constraint quality_costs_saving check (kind = 'fehler' or (basis = 'betrag' and not chargeable and claim = '')),
  constraint quality_costs_invest check (kind = 'einsparung' or invest = 0),
  constraint quality_costs_claim check (chargeable = (claim <> '')),
  constraint quality_costs_removed check (not removed or char_length(btrim(removed_reason)) >= 3)
);
create index if not exists quality_costs_org_idx on public.quality_costs (org_id, cost_date);
create index if not exists quality_costs_ref_idx on public.quality_costs (ref_id);
create index if not exists quality_costs_supplier_idx on public.quality_costs (supplier_id) where supplier_id is not null;

create or replace function public.quality_costs_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare t jsonb; d public.defects;
begin
  if tg_op = 'INSERT' then
    if new.kind = 'fehler' then
      select * into d from public.defects where id = new.ref_id and org_id = new.org_id;
      if d.id is null then raise exception 'Fehlermeldung nicht gefunden' using errcode = '23503'; end if;
      new.supplier := coalesce(d.supplier, ''); new.supplier_id := d.supplier_id;
      if new.chargeable and btrim(new.supplier) = '' and new.supplier_id is null then
        raise exception 'Weiterbelasten geht nur mit Lieferant an der Fehlermeldung' using errcode = '23514';
      end if;
      new.claim := case when new.chargeable then 'offen' else '' end;
    else
      if not exists (select 1 from public.capa_all c where c.id = new.ref_id and c.org_id = new.org_id) then
        raise exception 'Maßnahme nicht gefunden' using errcode = '23503';
      end if;
      new.supplier := ''; new.supplier_id := null; new.chargeable := false; new.claim := '';
    end if;
    select x into t from jsonb_array_elements(public.cost_types_effective(new.org_id)) x where x->>'code' = new.cost_type;
    if new.kind = 'einsparung' then
      if new.cost_type <> 'einsparung' then raise exception 'Einsparung: Kostenart „einsparung“' using errcode = '23514'; end if;
      new.type_label := 'Einsparung pro Jahr'; new.basis := 'betrag'; new.rate := 1;
    else
      if t is null or not (t->>'active')::boolean then raise exception 'Kostenart unbekannt oder deaktiviert' using errcode = '23514'; end if;
      new.type_label := t->>'label'; new.basis := t->>'basis';
      if new.basis = 'stunden' then new.rate := (t->>'rate')::numeric;          -- Stundensatz der Firma
      elsif new.basis = 'betrag' then new.rate := 1;
      end if;                                                                  -- Stück: Stückwert der Buchung
    end if;
    new.amount := round(new.qty * new.rate, 2);
    new.removed := false; new.removed_reason := '';
    return new;
  end if;
  if (to_jsonb(new) - array['claim', 'note', 'removed', 'removed_reason', 'updated_at', 'updated_by'])
     is distinct from (to_jsonb(old) - array['claim', 'note', 'removed', 'removed_reason', 'updated_at', 'updated_by']) then
    raise exception 'Kostenbuchungen sind fest – falsche Buchung stornieren und neu buchen' using errcode = '42501';
  end if;
  if old.removed and (new.removed is distinct from old.removed or new.removed_reason is distinct from old.removed_reason or new.claim is distinct from old.claim) then
    raise exception 'Stornierte Buchung bleibt storniert' using errcode = '42501';
  end if;
  if new.claim is distinct from old.claim then
    if not old.chargeable then raise exception 'Nicht weiterbelastbar' using errcode = '23514'; end if;
    if not ((old.claim = 'offen' and new.claim in ('belastet', 'abgelehnt')) or (old.claim = 'belastet' and new.claim in ('erstattet', 'abgelehnt', 'offen'))
            or (old.claim = 'abgelehnt' and new.claim = 'offen')) then
      raise exception 'Forderung: % → % ist nicht möglich', old.claim, new.claim using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists aa_actor on public.quality_costs;
create trigger aa_actor before insert or update on public.quality_costs for each row execute function public.fach_actor();
drop trigger if exists ab_guard on public.quality_costs;
create trigger ab_guard before insert or update on public.quality_costs for each row execute function public.quality_costs_guard();
drop trigger if exists zz_audit on public.quality_costs;
create trigger zz_audit after insert or update on public.quality_costs for each row execute function public.audit_row('kosten', 'type_label');
drop trigger if exists quality_costs_no_delete on public.quality_costs;
create trigger quality_costs_no_delete before delete on public.quality_costs for each row execute function public.no_delete();
select public.core_harden('public.quality_costs'::regclass);

alter table public.quality_costs enable row level security;
drop policy if exists p_select on public.quality_costs;
create policy p_select on public.quality_costs for select using (public.can_view_quality(org_id));
drop policy if exists p_insert on public.quality_costs;
create policy p_insert on public.quality_costs for insert with check (public.can_edit(org_id));
drop policy if exists p_update on public.quality_costs;
create policy p_update on public.quality_costs for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));

-- ---------- Rechte ----------
do $$
declare f text;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.quality_costs from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select, insert, update on public.quality_costs to authenticated;
    revoke delete, truncate on public.quality_costs from authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update on public.quality_costs to service_role;
    revoke delete, truncate on public.quality_costs from service_role;
  end if;
  foreach f in array array['cost_rules_save(uuid, jsonb, text)', 'cost_types_effective(uuid)'] loop
    execute 'revoke all on function public.' || f || ' from public';
    if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function public.' || f || ' from anon'; end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'grant execute on function public.' || f || ' to authenticated'; end if;
  end loop;
  execute 'revoke all on function public.quality_costs_guard() from public';
end $$;
