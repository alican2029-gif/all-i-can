-- =====================================================================================================
-- ALL I CAN · Lieferantenaudits mit eigener Checkliste (AP 3e) · Supabase / PostgreSQL 15+
-- Läuft nach lieferanten_akte (AP 3d). Wiederholbar.
--   · audits.supplier_id: Lieferantenaudit = externes Audit der Art „lieferant“ mit Verweis auf den Lieferantenstamm
--     (gleiche Prüfung wie die übrigen Verweise: Firma, aktiv); fest, sobald das Audit gestartet ist – nur Zuordnen und
--     Zusammenführen (RPC) hängen offene Audits noch um, freigegebene Audits bleiben unverändert
--   · supplier_rules.checklist: Audit-Checkliste je Firma (Code fest, Gruppe, Frage, Hinweis, Nachweis, aktiv); Fragen werden
--     deaktiviert, nie gelöscht – Speichern über supplier_rules_save (Host, Administrator, QM-Leitung)
--   · supplier_audit_results: Erfüllungsgrad freigegebener Lieferantenaudits nach derselben Formel wie die App
--     (konform 10, Verbesserungspotenzial 8, Nebenabweichung 4, Hauptabweichung 0 Punkte; „nicht anwendbar“ zählt nicht)
--   · supplier_scorecard_release prüft das Audit-Ergebnis im Stand gegen diese Sicht (Kriterium „Audit“ der A/B/C-Bewertung)
-- Die Bewertung rechnet die App (src/lib/supplierAudit.ts, supplierRating.ts): letztes freigegebenes Lieferantenaudit bis
-- Ende des Zeitraums, höchstens 3 Jahre alt.
-- =====================================================================================================

-- ---------- Verweis am Audit ----------
alter table public.audits add column if not exists supplier_id uuid references public.suppliers (id) on delete restrict;
create index if not exists audits_supplier_idx on public.audits (org_id, supplier_id) where supplier_id is not null;
alter table public.audits drop constraint if exists audits_supplier_kind;
alter table public.audits add constraint audits_supplier_kind check (supplier_id is null or (kind = 'extern' and extern_type = 'lieferant'));

drop trigger if exists ac_supplier on public.audits;
create trigger ac_supplier before insert or update on public.audits for each row execute function public.supplier_ref_guard();

create or replace function public.audits_supplier_fixed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.supplier_id is distinct from old.supplier_id and old.status <> 'geplant' and not public.qual_rpc() then
    raise exception 'Der Lieferant eines Audits ist nach dem Start fest' using errcode = '42501';
  end if;
  if new.extern_type is distinct from old.extern_type and old.status <> 'geplant' then
    raise exception 'Die Art eines externen Audits ist nach dem Start fest' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists ad_supplier_fixed on public.audits;
create trigger ad_supplier_fixed before update on public.audits for each row execute function public.audits_supplier_fixed();
revoke all on function public.audits_supplier_fixed() from public;

-- Lieferantennummer fest, sobald auch ein Audit auf den Lieferanten zeigt
create or replace function public.supplier_used(p_id uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.inspection_orders where supplier_id = p_id) or exists (select 1 from public.protocols where supplier_id = p_id)
      or exists (select 1 from public.reports_8d where supplier_id = p_id) or exists (select 1 from public.risks where supplier_id = p_id)
      or exists (select 1 from public.defects where supplier_id = p_id) or exists (select 1 from public.audits where supplier_id = p_id)
$$;

create or replace function public.supplier_counts_text(r jsonb) returns text language sql immutable as $$
  select string_agg(value || ' ' || case key when 'orders' then 'Prüfaufträge' when 'protocols' then 'Maßprotokolle' when 'reports' then '8D-Reports'
                                    when 'risks' then 'Risiken' when 'defects' then 'Fehlermeldungen' when 'audits' then 'Lieferantenaudits' else key end, ', '
                    order by array_position(array['orders','protocols','reports','risks','defects','audits'], key))
  from jsonb_each_text(r) where value <> '0'
$$;

-- ---------- Zuordnungshilfe und Zusammenführen kennen die Audits (offene Audits; freigegebene bleiben unverändert) ----------
create or replace function public.supplier_assign(p_org uuid, p_text text, p_supplier uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_s public.suppliers; v_key text := public.supplier_norm(p_text); v_prev text; r jsonb := '{}'; n int;
begin
  if not public.can_approve(p_org) then raise exception 'Zuordnen dürfen Host, Administrator und QM-Leitung' using errcode = '42501'; end if;
  select * into v_s from public.suppliers where id = p_supplier and org_id = p_org;
  if v_s.id is null then raise exception 'Lieferant nicht gefunden'; end if;
  if not v_s.active then raise exception 'Lieferant ist deaktiviert' using errcode = '23514'; end if;
  if v_key = '' then raise exception 'Leerer Text kann nicht zugeordnet werden'; end if;
  if public.supplier_norm(v_s.name) <> v_key and not exists (select 1 from unnest(v_s.aliases) a where public.supplier_norm(a) = v_key) then
    update public.suppliers set aliases = aliases || btrim(p_text) where id = v_s.id;
  end if;
  v_prev := public.qual_begin();
  update public.inspection_orders set supplier_id = v_s.id where org_id = p_org and supplier_id is null and public.supplier_norm(supplier) = v_key;
  get diagnostics n = row_count; r := r || jsonb_build_object('orders', n);
  update public.protocols set supplier_id = v_s.id where org_id = p_org and supplier_id is null and status <> 'freigegeben' and public.supplier_norm(lieferant) = v_key;
  get diagnostics n = row_count; r := r || jsonb_build_object('protocols', n);
  update public.reports_8d set supplier_id = v_s.id where org_id = p_org and supplier_id is null and status <> 'freigegeben' and public.supplier_norm(supplier) = v_key;
  get diagnostics n = row_count; r := r || jsonb_build_object('reports', n);
  update public.risks set supplier_id = v_s.id where org_id = p_org and supplier_id is null and public.supplier_norm(supplier) = v_key;
  get diagnostics n = row_count; r := r || jsonb_build_object('risks', n);
  update public.defects set supplier_id = v_s.id where org_id = p_org and supplier_id is null and public.supplier_norm(supplier) = v_key;
  get diagnostics n = row_count; r := r || jsonb_build_object('defects', n);
  update public.audits set supplier_id = v_s.id where org_id = p_org and supplier_id is null and kind = 'extern' and extern_type = 'lieferant'
    and status <> 'abgeschlossen' and public.supplier_norm(body) = v_key;
  get diagnostics n = row_count; r := r || jsonb_build_object('audits', n);
  perform public.qual_end(v_prev);
  perform public.audit_append(p_org, null, 'lieferant', v_s.id::text, v_s.name, 'update',
    jsonb_build_object('assign', jsonb_build_object('text', p_text, 'counts', r)),
    'Freitext „' || left(p_text, 80) || '“ zugeordnet: ' || coalesce(public.supplier_counts_text(r), 'keine offenen Datensätze'));
  return r;
end $$;

create or replace function public.supplier_merge(p_org uuid, p_from uuid, p_into uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_f public.suppliers; v_i public.suppliers; v_prev text; r jsonb := '{}'; n int;
begin
  if not public.can_approve(p_org) then raise exception 'Zusammenführen dürfen Host, Administrator und QM-Leitung' using errcode = '42501'; end if;
  select * into v_f from public.suppliers where id = p_from and org_id = p_org;
  select * into v_i from public.suppliers where id = p_into and org_id = p_org;
  if v_f.id is null or v_i.id is null or v_f.id = v_i.id then raise exception 'Zwei verschiedene Lieferanten dieser Firma wählen'; end if;
  if not v_i.active then raise exception 'Ziel-Lieferant ist deaktiviert' using errcode = '23514'; end if;
  update public.suppliers set active = false, note = left(btrim(note || E'\n' || 'Zusammengeführt in ' || v_i.name || case when v_i.nr <> '' then ' (' || v_i.nr || ')' else '' end, E' \n'), 2000) where id = v_f.id;
  update public.suppliers set aliases = (aliases || v_f.name || v_f.aliases)[1:50] where id = v_i.id;
  v_prev := public.qual_begin();
  update public.inspection_orders set supplier_id = v_i.id where org_id = p_org and supplier_id = v_f.id; get diagnostics n = row_count; r := r || jsonb_build_object('orders', n);
  update public.protocols set supplier_id = v_i.id where org_id = p_org and supplier_id = v_f.id and status <> 'freigegeben'; get diagnostics n = row_count; r := r || jsonb_build_object('protocols', n);
  update public.reports_8d set supplier_id = v_i.id where org_id = p_org and supplier_id = v_f.id and status <> 'freigegeben'; get diagnostics n = row_count; r := r || jsonb_build_object('reports', n);
  update public.risks set supplier_id = v_i.id where org_id = p_org and supplier_id = v_f.id; get diagnostics n = row_count; r := r || jsonb_build_object('risks', n);
  update public.defects set supplier_id = v_i.id where org_id = p_org and supplier_id = v_f.id; get diagnostics n = row_count; r := r || jsonb_build_object('defects', n);
  update public.audits set supplier_id = v_i.id where org_id = p_org and supplier_id = v_f.id and status <> 'abgeschlossen'; get diagnostics n = row_count; r := r || jsonb_build_object('audits', n);
  perform public.qual_end(v_prev);
  perform public.audit_append(p_org, null, 'lieferant', v_i.id::text, v_i.name, 'update', jsonb_build_object('merge', jsonb_build_object('from', v_f.id, 'name', v_f.name, 'counts', r)),
    'Lieferant „' || v_f.name || '“ zusammengeführt in „' || v_i.name || '“' || coalesce(' – umgehängt: ' || public.supplier_counts_text(r), ''));
  return r;
end $$;

-- ---------- Regeln: Audit-Checkliste ----------
-- checklist: [{code ^[a-z0-9_-]{1,30}$ eindeutig, group 1–60, text 5–500, hint ≤ 500, evidence ≤ 300, active bool}], 1–80 Fragen,
-- mindestens eine aktive, keine aktive Frage doppelt
create or replace function public.supplier_checklist_error(c jsonb) returns text language plpgsql immutable as $$
begin
  if c is null then return null; end if;
  if jsonb_typeof(c) <> 'array' or jsonb_array_length(c) not between 1 and 80 then return 'Audit-Checkliste: 1 bis 80 Fragen'; end if;
  if exists (select 1 from jsonb_array_elements(c) x where jsonb_typeof(x) <> 'object'
       or jsonb_typeof(x->'code') is distinct from 'string' or (x->>'code') !~ '^[a-z0-9_-]{1,30}$'
       or jsonb_typeof(x->'group') is distinct from 'string' or char_length(btrim(x->>'group')) not between 1 and 60
       or jsonb_typeof(x->'text') is distinct from 'string' or char_length(btrim(x->>'text')) not between 5 and 500
       or coalesce(jsonb_typeof(x->'hint'), 'string') <> 'string' or char_length(coalesce(x->>'hint', '')) > 500
       or coalesce(jsonb_typeof(x->'evidence'), 'string') <> 'string' or char_length(coalesce(x->>'evidence', '')) > 300
       or jsonb_typeof(x->'active') is distinct from 'boolean') then
    return 'Audit-Checkliste: Frage ungültig (Code a–z/0–9, Gruppe 1–60, Frage 5–500 Zeichen)';
  end if;
  if (select count(distinct x->>'code') from jsonb_array_elements(c) x) <> jsonb_array_length(c) then return 'Audit-Checkliste: Code doppelt'; end if;
  if not exists (select 1 from jsonb_array_elements(c) x where (x->>'active')::boolean) then return 'Audit-Checkliste: mindestens eine aktive Frage'; end if;
  if (select count(*) - count(distinct lower(btrim(x->>'text'))) from jsonb_array_elements(c) x where (x->>'active')::boolean) > 0 then
    return 'Audit-Checkliste: Frage doppelt';
  end if;
  return null;
end $$;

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
  return public.supplier_checklist_error(p->'checklist');
end $$;

create or replace function public.supplier_rules_save(p_org uuid, p_key text, p_value jsonb, p_text text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb; v_err text; v_gone text;
begin
  if not public.can_approve(p_org) then raise exception 'Regeln ändern dürfen Host, Administrator und QM-Leitung' using errcode = '42501'; end if;
  if p_key not in ('repeat', 'rating', 'checklist') then raise exception 'Unbekannte Regel %', p_key using errcode = '22023'; end if;
  select supplier_rules into v_old from public.org_settings where org_id = p_org;
  v_new := coalesce(v_old, '{}') || jsonb_build_object(p_key, p_value);
  v_err := public.supplier_rules_error(v_new);
  if v_err is not null then raise exception '%', v_err using errcode = '23514'; end if;
  if p_key = 'checklist' and jsonb_typeof(v_old->'checklist') = 'array' then
    select string_agg(o->>'code', ', ') into v_gone from jsonb_array_elements(v_old->'checklist') o
      where not exists (select 1 from jsonb_array_elements(p_value) x where x->>'code' = o->>'code');
    if v_gone is not null then raise exception 'Fragen der Audit-Checkliste werden deaktiviert, nicht gelöscht (%)', v_gone using errcode = '23514'; end if;
  end if;
  if v_new is not distinct from v_old then return v_new; end if;
  insert into public.org_settings as o (org_id, erp_name, supplier_rules, updated_by) values (p_org, '', v_new, public.actor_name(p_org))
  on conflict (org_id) do update set supplier_rules = excluded.supplier_rules;
  perform public.audit_append(p_org, null, 'lieferant', 'regeln', 'Lieferanten-Regeln', 'update',
    jsonb_build_object(p_key, jsonb_build_object('old', v_old->p_key, 'new', p_value)), coalesce(nullif(left(p_text, 500), ''), 'Regel geändert: ' || p_key));
  return v_new;
end $$;

-- ---------- Ergebnis freigegebener Lieferantenaudits ----------
create or replace view public.supplier_audit_results with (security_invoker = true) as
  select a.id, a.org_id, a.supplier_id, a.nr, a.audit_date, a.body, a.released_at,
         (select case when count(*) = 0 then null else round(sum(case x.rating when 'ok' then 10 when 'vp' then 8 when 'neben' then 4 else 0 end) * 10::numeric / count(*))::int end
            from public.audit_answers x
           where x.audit_id = a.id and x.rating in ('ok', 'vp', 'neben', 'haupt')
             and exists (select 1 from jsonb_array_elements(a.questions) q where q->>'id' = x.qid)) as pct
    from public.audits a
   where a.kind = 'extern' and a.extern_type = 'lieferant' and a.status = 'abgeschlossen' and a.active;

-- Gehört ein Audit (noch) zum Lieferanten? Verweis, sonst über den zusammengeführten bzw. Freitext-Namen (Alias)
create or replace function public.supplier_audit_matches(p_audit uuid, p_supplier uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.audits a join public.suppliers t on t.id = p_supplier and t.org_id = a.org_id
     where a.id = p_audit and (
       a.supplier_id = t.id
       or (a.supplier_id is null and public.supplier_norm(a.body) <> '' and public.supplier_norm(a.body) in (select public.supplier_norm(k) from unnest(array[t.name] || t.aliases) k))
       or exists (select 1 from public.suppliers f where f.id = a.supplier_id and not f.active
                   and public.supplier_norm(f.name) in (select public.supplier_norm(k) from unnest(t.aliases) k))))
$$;

-- ---------- Scorecard-Freigabe prüft das Audit-Ergebnis ----------
-- snap.audit = {id, nr, date, pct} (oder fehlt/null); snap.rating.audit muss genau diesem Ergebnis entsprechen
create or replace function public.supplier_scorecard_release(p_org uuid, p_supplier uuid, p_year int, p_reason text, p_snap text)
returns public.supplier_scorecards language plpgsql security definer set search_path = public as $$
declare r public.supplier_scorecards; s public.suppliers; v_ver int; v_at text := public.js_iso(now()); v_by text;
        v_reason text := btrim(coalesce(p_reason, '')); v_prev text; v_snap jsonb; v_class text; v_score numeric; v_audit jsonb; v_pct int;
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
  v_audit := v_snap->'audit';
  if v_audit is not null and jsonb_typeof(v_audit) <> 'null' then
    select x.pct into v_pct from public.supplier_audit_results x
     where x.org_id = p_org and x.id::text = v_audit->>'id' and x.audit_date <= make_date(p_year, 12, 31) and public.supplier_audit_matches(x.id, p_supplier);
    if v_pct is null or (v_audit->>'pct') is distinct from v_pct::text or (v_snap->'rating'->>'audit')::numeric is distinct from v_pct::numeric then
      raise exception 'Audit-Ergebnis im Stand passt nicht zum freigegebenen Lieferantenaudit' using errcode = '23514';
    end if;
  elsif nullif(v_snap->'rating'->>'audit', '') is not null then
    raise exception 'Audit-Ergebnis im Stand ohne freigegebenes Lieferantenaudit' using errcode = '23514';
  end if;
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
    || case when v_pct is not null then ', Audit ' || (v_audit->>'nr') || ' ' || v_pct || ' %' else '' end
    || case when v_reason <> '' then ', Grund: „' || left(v_reason, 60) || '“' else '' end || ', SHA-256 ' || left(r.hash, 16) || '…');
  return r;
end $$;

-- ---------- Rechte ----------
do $$
declare f text;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.supplier_audit_results from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select on public.supplier_audit_results to authenticated;
    revoke insert, update, delete, truncate on public.supplier_audit_results from authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select on public.supplier_audit_results to service_role;
    revoke insert, update, delete, truncate on public.supplier_audit_results from service_role;
  end if;
  foreach f in array array['supplier_scorecard_release(uuid, uuid, integer, text, text)', 'supplier_rules_save(uuid, text, jsonb, text)',
                           'supplier_assign(uuid, text, uuid)', 'supplier_merge(uuid, uuid, uuid)'] loop
    execute 'revoke all on function public.' || f || ' from public';
    if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function public.' || f || ' from anon'; end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'grant execute on function public.' || f || ' to authenticated'; end if;
  end loop;
  execute 'revoke all on function public.supplier_audit_matches(uuid, uuid) from public';
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'grant execute on function public.supplier_audit_matches(uuid, uuid) to authenticated'; end if;
  execute 'revoke all on function public.supplier_used(uuid) from public';
end $$;
