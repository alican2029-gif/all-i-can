-- =====================================================================================================
-- ALL I CAN · Lieferantenbewertung A/B/C und Jahres-Scorecard (AP 3c) · Supabase / PostgreSQL 15+
-- Läuft nach lieferanten_controlling (AP 3b). Wiederholbar.
--   · supplier_rules.rating: Gewichtung Qualität/PPM, Audit, Liefertreue (Summe 100), PPM-Grenzen für 100 bzw. 0 Punkte,
--     Klassengrenzen A und B – je Firma, Speichern über supplier_rules_save (Host, Administrator, QM-Leitung)
--   · supplier_scorecards: freigegebene Jahres-Scorecard je Lieferant mit Stand (snap = JSON der App) und SHA-256-Siegel;
--     nur über supplier_scorecard_release, danach unveränderlich; neue Version nur mit Begründung
-- Die Punkte rechnet die App (src/lib/supplierRating.ts); fehlende Kriterien verteilen ihr Gewicht auf die vorhandenen.
-- =====================================================================================================

-- ---------- Regeln: Prüfung um rating erweitert ----------
create or replace function public.supplier_rules_error(p jsonb) returns text language plpgsql immutable as $$
declare r jsonb := p->'repeat'; g jsonb := p->'rating'; t jsonb; k text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return 'Regeln müssen ein Objekt sein'; end if;
  if r is not null then
    if jsonb_typeof(r) <> 'object' then return 'Wiederholfehler-Regel fehlt'; end if;
    if jsonb_typeof(r->'days') <> 'number' or (r->>'days')::numeric not between 7 and 730 or (r->>'days')::numeric % 1 <> 0 then return 'Zeitraum: 7 bis 730 Tage'; end if;
    if jsonb_typeof(r->'count') <> 'number' or (r->>'count')::numeric not between 2 and 20 or (r->>'count')::numeric % 1 <> 0 then return 'Anzahl: 2 bis 20'; end if;
    if jsonb_typeof(r->'critical_count') <> 'number' or (r->>'critical_count')::numeric < 1 or (r->>'critical_count')::numeric > (r->>'count')::numeric
       or (r->>'critical_count')::numeric % 1 <> 0 then return 'Anzahl bei kritischen Fehlern: 1 bis zur normalen Anzahl'; end if;
    t := coalesce(r->'critical_types', '[]');
    if jsonb_typeof(t) <> 'array' or jsonb_array_length(t) > 50 then return 'Kritische Fehlerarten: höchstens 50'; end if;
    if exists (select 1 from jsonb_array_elements(t) x where jsonb_typeof(x) <> 'string' or char_length(x #>> '{}') not between 1 and 80) then return 'Kritische Fehlerart: 1 bis 80 Zeichen'; end if;
    if r ? 'blocked_critical' and jsonb_typeof(r->'blocked_critical') <> 'boolean' then return 'Sofort-Sperre als kritisch: ja oder nein'; end if;
  end if;
  if g is not null then
    if jsonb_typeof(g) <> 'object' then return 'Bewertungsregel fehlt'; end if;
    foreach k in array array['w_quality', 'w_audit', 'w_delivery', 'ppm_good', 'ppm_bad', 'a_min', 'b_min'] loop
      if jsonb_typeof(g->k) <> 'number' or (g->>k)::numeric % 1 <> 0 or (g->>k)::numeric < 0 then return 'Bewertung: ganze Zahlen ab 0 (' || k || ')'; end if;
    end loop;
    if (g->>'w_quality')::int + (g->>'w_audit')::int + (g->>'w_delivery')::int <> 100 then return 'Gewichtung: Summe muss 100 % sein'; end if;
    if (g->>'ppm_bad')::int <= (g->>'ppm_good')::int or (g->>'ppm_bad')::int > 1000000 then return 'PPM-Grenzen: „0 Punkte ab“ muss größer als „100 Punkte bis“ sein'; end if;
    if (g->>'a_min')::int > 100 or (g->>'b_min')::int < 1 or (g->>'a_min')::int <= (g->>'b_min')::int then return 'Klassengrenzen: A über B, beide 1 bis 100'; end if;
  end if;
  return null;
end $$;

create or replace function public.supplier_rules_save(p_org uuid, p_key text, p_value jsonb, p_text text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb; v_err text;
begin
  if not public.can_approve(p_org) then raise exception 'Regeln ändern dürfen Host, Administrator und QM-Leitung' using errcode = '42501'; end if;
  if p_key not in ('repeat', 'rating') then raise exception 'Unbekannte Regel %', p_key using errcode = '22023'; end if;
  select supplier_rules into v_old from public.org_settings where org_id = p_org;
  v_new := coalesce(v_old, '{}') || jsonb_build_object(p_key, p_value);
  v_err := public.supplier_rules_error(v_new);
  if v_err is not null then raise exception '%', v_err using errcode = '23514'; end if;
  if v_new is not distinct from v_old then return v_new; end if;
  insert into public.org_settings as o (org_id, erp_name, supplier_rules, updated_by) values (p_org, '', v_new, public.actor_name(p_org))
  on conflict (org_id) do update set supplier_rules = excluded.supplier_rules;
  perform public.audit_append(p_org, null, 'lieferant', 'regeln', 'Lieferanten-Regeln', 'update',
    jsonb_build_object(p_key, jsonb_build_object('old', v_old->p_key, 'new', p_value)), coalesce(nullif(left(p_text, 500), ''), 'Regel geändert: ' || p_key));
  return v_new;
end $$;

-- ---------- Jahres-Scorecard ----------
create table if not exists public.supplier_scorecards (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  supplier_id  uuid not null references public.suppliers (id) on delete restrict,
  year         integer not null check (year between 2000 and 2999),
  version      integer not null check (version >= 1),
  released_at  text not null check (released_at ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$'),
  by_name      text not null,
  reason       text not null default '' check (char_length(reason) <= 1000),
  class        text check (class in ('A', 'B', 'C')),
  score        numeric(5, 1) check (score between 0 and 100),
  snap         text not null check (char_length(snap) <= 2000000),        -- JSON.stringify(snap) der App (Teil des Siegels)
  hash         text not null check (hash ~ '^[0-9a-f]{64}$'),
  created_at   timestamptz not null default now(),
  unique (org_id, supplier_id, year, version)
);
create index if not exists supplier_scorecards_org_idx on public.supplier_scorecards (org_id, year);

drop trigger if exists ab_guard on public.supplier_scorecards;
create trigger ab_guard before insert or update on public.supplier_scorecards for each row execute function public.rpc_only_guard('Lieferanten-Scorecard', 'frozen');
drop trigger if exists supplier_scorecards_no_delete on public.supplier_scorecards;
create trigger supplier_scorecards_no_delete before delete on public.supplier_scorecards for each row execute function public.no_delete();
select public.core_harden('public.supplier_scorecards'::regclass);

alter table public.supplier_scorecards enable row level security;
drop policy if exists p_select on public.supplier_scorecards;
create policy p_select on public.supplier_scorecards for select using (public.can_view_quality(org_id));

-- Siegel wie in der App: sha256(JSON.stringify({supplier, year, v, snap, by, at, reason}))
create or replace function public.supplier_scorecard_digest(p_supplier uuid, p_year int, p_v int, p_snap text, p_by text, p_at text, p_reason text) returns text
language sql immutable as $$
  select public.sha256_hex('{"supplier":' || to_json(p_supplier::text)::text || ',"year":' || p_year || ',"v":' || p_v || ',"snap":' || p_snap
                           || ',"by":' || to_json(p_by)::text || ',"at":' || to_json(p_at)::text || ',"reason":' || to_json(p_reason)::text || '}')
$$;

create or replace function public.supplier_scorecard_release(p_org uuid, p_supplier uuid, p_year int, p_reason text, p_snap text)
returns public.supplier_scorecards language plpgsql security definer set search_path = public as $$
declare r public.supplier_scorecards; s public.suppliers; v_ver int; v_at text := public.js_iso(now()); v_by text;
        v_reason text := btrim(coalesce(p_reason, '')); v_prev text; v_snap jsonb; v_class text; v_score numeric;
begin
  if not public.can_approve(p_org) then raise exception 'Freigeben darf nur die QM-Leitung' using errcode = '42501'; end if;
  select * into s from public.suppliers where id = p_supplier and org_id = p_org;
  if s.id is null then raise exception 'Lieferant nicht gefunden' using errcode = '23503'; end if;
  if p_year < 2000 or p_year > extract(year from now())::int then raise exception 'Jahr ungültig' using errcode = '22023'; end if;
  begin
    v_snap := p_snap::jsonb;
    if jsonb_typeof(v_snap) <> 'object' or not (v_snap ? 'kpi') or not (v_snap ? 'rating') or (v_snap->>'year')::int <> p_year
       or v_snap->'supplier'->>'id' <> p_supplier::text then raise exception 'x'; end if;
    v_class := v_snap->'rating'->>'class';
    v_score := nullif(v_snap->'rating'->>'total', '')::numeric;
    if v_class is not null and v_class not in ('A', 'B', 'C') then raise exception 'x'; end if;
  exception when others then raise exception 'Ungültiger Scorecard-Stand' using errcode = '22023';
  end;
  perform pg_advisory_xact_lock(hashtext('supplier_scorecard:' || p_supplier::text || ':' || p_year));
  select coalesce(max(version), 0) + 1 into v_ver from public.supplier_scorecards where org_id = p_org and supplier_id = p_supplier and year = p_year;
  if v_ver > 1 and v_reason = '' then raise exception 'Für eine neue Version ist eine Begründung Pflicht' using errcode = '23514'; end if;
  v_by := public.actor_name(p_org);
  v_prev := public.qual_begin();
  insert into public.supplier_scorecards (org_id, supplier_id, year, version, released_at, by_name, reason, class, score, snap, hash)
  values (p_org, p_supplier, p_year, v_ver, v_at, v_by, v_reason, v_class, round(v_score, 1), p_snap,
          public.supplier_scorecard_digest(p_supplier, p_year, v_ver, p_snap, v_by, v_at, v_reason))
  returning * into r;
  perform public.qual_end(v_prev);
  perform public.audit_append(p_org, null, 'lieferant', p_supplier::text, s.name, 'status',
    jsonb_build_object('scorecard', jsonb_build_object('year', p_year, 'version', v_ver, 'class', v_class, 'hash', r.hash)),
    'Scorecard ' || p_year || ' freigegeben – Version ' || v_ver || ', Klasse ' || coalesce(v_class, 'nicht bewertbar')
    || case when v_score is not null then ' (' || replace(round(v_score, 1)::text, '.', ',') || ' Punkte)' else '' end
    || case when v_reason <> '' then ', Grund: „' || left(v_reason, 60) || '“' else '' end || ', SHA-256 ' || left(r.hash, 16) || '…');
  return r;
end $$;

create or replace function public.supplier_scorecard_verify(p_org uuid) returns table (id uuid, ok boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.hash = public.supplier_scorecard_digest(c.supplier_id, c.year, c.version, c.snap, c.by_name, c.released_at, c.reason)
    from public.supplier_scorecards c where c.org_id = p_org and public.can_view_quality(p_org)
$$;

-- ---------- Rechte ----------
do $$
declare f text;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.supplier_scorecards from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select on public.supplier_scorecards to authenticated;
    revoke insert, update, delete, truncate on public.supplier_scorecards from authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant select on public.supplier_scorecards to service_role; end if;
  foreach f in array array['supplier_scorecard_release(uuid, uuid, integer, text, text)', 'supplier_scorecard_verify(uuid)', 'supplier_rules_save(uuid, text, jsonb, text)'] loop
    execute 'revoke all on function public.' || f || ' from public';
    if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function public.' || f || ' from anon'; end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'grant execute on function public.' || f || ' to authenticated'; end if;
  end loop;
end $$;
