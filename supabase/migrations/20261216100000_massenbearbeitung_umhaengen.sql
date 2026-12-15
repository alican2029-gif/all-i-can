-- Phase E, E4-5: Massenbearbeitung – Umhängen (Verantwortlicher und Arbeitsplatz bei Anlagen, Artikelgruppe bei Artikeln).
-- Baut auf 20261216090000_massenbearbeitung.sql auf (Rechte bulk_can, Katalog bulk_def, Prüfwert bulk_digest, Einzel-Audit-Schalter allican.bulk_run).
--   · bulk_move_catalog(): feste Liste der Felder (Feld, Bereich, Bezeichnung, Modul, Tabelle, Spalte). Gespiegelt in src/lib/bulkLogic.ts (Abgleichtest).
--   · RPC: bulk_move_options (gültige Ziele), bulk_move_preview, bulk_move_apply – nur Host/Administrator (can_admin), nie Tablet, nie anon.
--   · Ziele nur aus aktiven Werten: Verantwortlicher = aktive Person der Firma (Anzeigename wie member_label), Arbeitsplatz = aktiver Arbeitsplatz,
--     Artikelgruppe = aktive Produktgruppe. Ausgeschiedene Anlagen sind nicht umhängbar. „Schon so“ = unverändert.
--   · Wie bulk_apply: Vorschau ändert nichts (Probelauf je Datensatz im zurückgerollten Unterschritt, dieselben Trigger), Prüfwert über Zustand der Datensätze
--     UND das Ziel, Alles-oder-nichts, höchstens 200, Modul-Schalter (7a), EIN Sammel-Eintrag (Aktion „update“, Liste [{id,label,old,new}]),
--     Einzel-Trigger schweigen nur in der laufenden Transaktion. Keine neue Tabelle. Idempotent.

create or replace function public.bulk_move_catalog() returns table (field text, area text, label text, module text, tbl text, col text)
language sql immutable set search_path = public, pg_temp as $$
  select * from (values
    ('owner',     'anlagen', 'Verantwortlicher', 'anlagen', 'assets',   'owner'),
    ('workplace', 'anlagen', 'Arbeitsplatz',     'anlagen', 'assets',   'workplace_id'),
    ('group',     'artikel', 'Artikelgruppe',    'artikel', 'products', 'group_code')
  ) v (field, area, label, module, tbl, col)
$$;

-- Ziel prüfen: ok, Anzeigename, Fehlertext
create or replace function public.bulk_move_target(p_org uuid, p_field text, p_value text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_label text; v text := btrim(coalesce(p_value, ''));
begin
  if v = '' then return jsonb_build_object('ok', false, 'label', '', 'error', 'Bitte ein Ziel wählen'); end if;
  if p_field = 'owner' then
    select public.member_label(p_org, m.user_id) into v_label from public.memberships m
     where m.org_id = p_org and m.active and coalesce(m.kind, 'person') = 'person' and public.member_label(p_org, m.user_id) = v limit 1;
    if v_label is null then return jsonb_build_object('ok', false, 'label', v, 'error', 'Das Ziel ist keine aktive Person dieser Firma'); end if;
  elsif p_field = 'workplace' then
    if v !~ '^[0-9a-fA-F-]{36}$' then return jsonb_build_object('ok', false, 'label', v, 'error', 'Unbekannter Arbeitsplatz'); end if;
    select w.team || ' · ' || w.name into v_label from public.workplaces w where w.org_id = p_org and w.id = v::uuid and w.active;
    if v_label is null then return jsonb_build_object('ok', false, 'label', v, 'error', 'Der Arbeitsplatz ist nicht aktiv'); end if;
  elsif p_field = 'group' then
    select g.code || ' · ' || g.name into v_label from public.product_groups g where g.org_id = p_org and g.code = v and g.active;
    if v_label is null then return jsonb_build_object('ok', false, 'label', v, 'error', 'Die Produktgruppe ist nicht aktiv'); end if;
  else
    return jsonb_build_object('ok', false, 'label', v, 'error', 'Unbekanntes Feld');
  end if;
  return jsonb_build_object('ok', true, 'label', v_label, 'error', '');
end $$;

-- Anzeigename des aktuellen Werts (für alt → neu)
create or replace function public.bulk_move_old_label(p_org uuid, p_field text, p_value text) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_label text;
begin
  if coalesce(btrim(p_value), '') = '' then return '–'; end if;
  if p_field = 'workplace' then
    if p_value ~ '^[0-9a-fA-F-]{36}$' then select w.team || ' · ' || w.name into v_label from public.workplaces w where w.org_id = p_org and w.id = p_value::uuid; end if;
    return coalesce(v_label, p_value);
  elsif p_field = 'group' then
    select g.code || ' · ' || g.name into v_label from public.product_groups g where g.org_id = p_org and g.code = p_value;
    return coalesce(v_label, p_value);
  end if;
  return p_value;
end $$;

create or replace function public.bulk_move_check(p_org uuid, p_field text, p_ids uuid[], p_target text) returns uuid[]
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare c record; v_ids uuid[]; t jsonb;
begin
  if not public.bulk_can(p_org) then raise exception 'Massenbearbeitung dürfen Host und Administratoren (nicht am Tablet)' using errcode = '42501'; end if;
  select * into c from public.bulk_move_catalog() k where k.field = p_field;
  if not found then raise exception 'Unbekanntes Feld' using errcode = '23514'; end if;
  if not public.feature_value(p_org, c.module) then raise exception 'Das Modul dieses Bereichs ist ausgeschaltet' using errcode = 'AF001'; end if;
  t := public.bulk_move_target(p_org, p_field, p_target);
  if not (t->>'ok')::boolean then raise exception '%', t->>'error' using errcode = '23514'; end if;
  select coalesce(array_agg(distinct x order by x), '{}') into v_ids from unnest(coalesce(p_ids, '{}')) x where x is not null;
  if cardinality(v_ids) = 0 then raise exception 'Keine Datensätze ausgewählt' using errcode = '23514'; end if;
  if cardinality(v_ids) > 200 then raise exception 'Höchstens 200 Datensätze je Lauf' using errcode = '23514'; end if;
  return v_ids;
end $$;

create or replace function public.bulk_move_probe(p_org uuid, p_field text, p_ids uuid[], p_target text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare c record; d record; v_id uuid; v_row jsonb; v_label text; v_detail text; v_old text; v_verdict text; v_reason text; v_items jsonb := '[]'::jsonb; v_t text := btrim(p_target);
begin
  select * into c from public.bulk_move_catalog() k where k.field = p_field;
  select * into d from public.bulk_def(c.area);
  foreach v_id in array p_ids loop
    v_verdict := 'ok'; v_reason := ''; v_row := null; v_label := ''; v_detail := ''; v_old := '';
    execute format('select to_jsonb(t), (%s)::text, (%s)::text from public.%I t where t.id = $1 and t.org_id = $2 and (%s)', d.label_sql, d.detail_sql, d.tbl, d.filt)
      into v_row, v_label, v_detail using v_id, p_org;
    if v_row is null then
      v_verdict := 'blocked'; v_reason := 'Datensatz nicht gefunden';
    else
      v_old := coalesce(v_row->>c.col, '');
      if not (v_row->>'active')::boolean then
        v_verdict := 'blocked'; v_reason := 'ist ausgeschieden bzw. inaktiv – nicht umhängbar';
      elsif lower(btrim(v_old)) = lower(v_t) then
        v_verdict := 'unchanged'; v_reason := 'steht schon so';
      else
        begin
          execute format('update public.%I set %I = $1 where id = $2 and org_id = $3', c.tbl, c.col) using v_t, v_id, p_org;
          raise exception 'probe' using errcode = 'BK001';
        exception when sqlstate 'BK001' then null;
                  when others then v_verdict := 'blocked'; v_reason := sqlerrm;
        end;
      end if;
    end if;
    v_items := v_items || jsonb_build_array(jsonb_build_object('id', v_id, 'label', coalesce(v_label, ''), 'detail', coalesce(v_detail, ''),
      'active', coalesce((v_row->>'active')::boolean, false), 'verdict', v_verdict, 'reason', v_reason, 'refs', '{}'::jsonb,
      'old', public.bulk_move_old_label(p_org, p_field, v_old), 'rowHash', coalesce(md5(v_row::text), '')));
  end loop;
  return v_items;
end $$;

create or replace function public.bulk_move_options(p_org uuid, p_field text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare c record;
begin
  if not public.bulk_can(p_org) then raise exception 'Massenbearbeitung dürfen Host und Administratoren (nicht am Tablet)' using errcode = '42501'; end if;
  select * into c from public.bulk_move_catalog() k where k.field = p_field;
  if not found then raise exception 'Unbekanntes Feld' using errcode = '23514'; end if;
  if not public.feature_value(p_org, c.module) then raise exception 'Das Modul dieses Bereichs ist ausgeschaltet' using errcode = 'AF001'; end if;
  if p_field = 'owner' then
    return coalesce((select jsonb_agg(jsonb_build_object('value', n, 'label', n) order by n)
      from (select distinct public.member_label(p_org, m.user_id) as n from public.memberships m
             where m.org_id = p_org and m.active and coalesce(m.kind, 'person') = 'person') s where n <> ''), '[]'::jsonb);
  elsif p_field = 'workplace' then
    return coalesce((select jsonb_agg(jsonb_build_object('value', w.id::text, 'label', w.team || ' · ' || w.name) order by w.team, w.name)
      from public.workplaces w where w.org_id = p_org and w.active), '[]'::jsonb);
  else
    return coalesce((select jsonb_agg(jsonb_build_object('value', g.code, 'label', g.code || ' · ' || g.name) order by g.code)
      from public.product_groups g where g.org_id = p_org and g.active), '[]'::jsonb);
  end if;
end $$;

create or replace function public.bulk_move_preview(p_org uuid, p_field text, p_ids uuid[], p_target text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_ids uuid[]; v_items jsonb; c record; t jsonb;
begin
  v_ids := public.bulk_move_check(p_org, p_field, p_ids, p_target);
  select * into c from public.bulk_move_catalog() k where k.field = p_field;
  t := public.bulk_move_target(p_org, p_field, p_target);
  v_items := public.bulk_move_probe(p_org, p_field, v_ids, p_target);
  return jsonb_build_object('area', c.area, 'field', p_field, 'action', 'move', 'target', btrim(p_target), 'targetLabel', t->>'label',
    'check', public.bulk_digest(p_field, 'move', btrim(p_target) || '|' || (t->>'label'), v_items),
    'total', jsonb_array_length(v_items),
    'ok', (select count(*) from jsonb_array_elements(v_items) i where i->>'verdict' = 'ok'),
    'warn', 0,
    'blocked', (select count(*) from jsonb_array_elements(v_items) i where i->>'verdict' = 'blocked'),
    'unchanged', (select count(*) from jsonb_array_elements(v_items) i where i->>'verdict' = 'unchanged'),
    'items', (select coalesce(jsonb_agg(i - 'rowHash'), '[]'::jsonb) from jsonb_array_elements(v_items) i));
end $$;

create or replace function public.bulk_move_apply(p_org uuid, p_field text, p_ids uuid[], p_target text, p_check text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_ids uuid[]; v_items jsonb; c record; d record; ca record; i jsonb; t jsonb; v_run uuid := gen_random_uuid(); v_changed int := 0; v_unchanged int;
        v_list jsonb := '[]'::jsonb; v_text text; v_t text := btrim(p_target);
begin
  v_ids := public.bulk_move_check(p_org, p_field, p_ids, p_target);
  select * into c from public.bulk_move_catalog() k where k.field = p_field;
  select * into ca from public.bulk_catalog() k where k.area = c.area;
  perform pg_advisory_xact_lock(hashtextextended('bulk:' || p_org::text, 0));
  execute format('select 1 from public.%I t where t.org_id = $1 and t.id = any ($2) for update', c.tbl) using p_org, v_ids;
  t := public.bulk_move_target(p_org, p_field, p_target);
  if not (t->>'ok')::boolean then raise exception '%', t->>'error' using errcode = '23514'; end if;
  v_items := public.bulk_move_probe(p_org, p_field, v_ids, p_target);
  if p_check is distinct from public.bulk_digest(p_field, 'move', v_t || '|' || (t->>'label'), v_items) then
    raise exception 'Die Daten haben sich seit der Vorschau geändert – bitte die Vorschau neu erstellen' using errcode = '40001';
  end if;
  if exists (select 1 from jsonb_array_elements(v_items) x where x->>'verdict' = 'blocked') then
    raise exception 'Blockierte Datensätze verhindern die Ausführung – bitte in der Vorschau abwählen' using errcode = '23514';
  end if;
  select count(*) into v_changed from jsonb_array_elements(v_items) x where x->>'verdict' = 'ok';
  if v_changed = 0 then raise exception 'Nichts zu ändern' using errcode = '23514'; end if;
  v_unchanged := jsonb_array_length(v_items) - v_changed;
  perform set_config('allican.bulk_run', txid_current()::text, true);
  for i in select x from jsonb_array_elements(v_items) x where x->>'verdict' = 'ok' loop
    execute format('update public.%I set %I = $1 where id = $2 and org_id = $3', c.tbl, c.col) using v_t, (i->>'id')::uuid, p_org;
    v_list := v_list || jsonb_build_array(jsonb_build_object('id', i->>'id', 'label', i->>'label', 'old', i->>'old', 'new', t->>'label'));
  end loop;
  perform set_config('allican.bulk_run', '', true);
  v_text := 'Massenbearbeitung ' || ca.label || ': ' || c.label || ' → ' || (t->>'label') || ' bei ' || v_changed || ' Datensätzen'
         || case when v_unchanged > 0 then ' (' || v_unchanged || ' unverändert)' else '' end;
  perform public.audit_append(p_org, null, 'massenbearbeitung', v_run::text, ca.label, 'update',
    jsonb_build_object('area', c.area, 'action', 'move', 'field', p_field, 'target', v_t, 'targetLabel', t->>'label', 'count', v_changed, 'unchanged', v_unchanged, 'reason', '', 'items', v_list), v_text);
  return jsonb_build_object('run', v_run, 'changed', v_changed, 'unchanged', v_unchanged);
end $$;

-- Übersicht: je Bereich zusätzlich die möglichen Umhängen-Felder
create or replace function public.bulk_overview(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.bulk_can(p_org) then raise exception 'Massenbearbeitung dürfen Host und Administratoren (nicht am Tablet)' using errcode = '42501'; end if;
  return jsonb_build_object('max', 200, 'areas', coalesce((select jsonb_agg(jsonb_build_object(
      'area', k.area, 'label', k.label, 'module', k.module, 'on', public.feature_value(p_org, k.module),
      'canActivate', k.can_activate, 'needsReason', k.needs_reason,
      'moves', coalesce((select jsonb_agg(jsonb_build_object('field', m.field, 'label', m.label) order by m.label) from public.bulk_move_catalog() m where m.area = k.area), '[]'::jsonb))
    order by k.label) from public.bulk_catalog() k), '[]'::jsonb));
end $$;

do $$
declare f text;
begin
  foreach f in array array['public.bulk_move_catalog()', 'public.bulk_move_target(uuid, text, text)', 'public.bulk_move_old_label(uuid, text, text)',
    'public.bulk_move_check(uuid, text, uuid[], text)', 'public.bulk_move_probe(uuid, text, uuid[], text)', 'public.bulk_move_options(uuid, text)',
    'public.bulk_move_preview(uuid, text, uuid[], text)', 'public.bulk_move_apply(uuid, text, uuid[], text, text)', 'public.bulk_overview(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('revoke all on function %s from service_role', f); end if;
  end loop;
  foreach f in array array['public.bulk_move_options(uuid, text)', 'public.bulk_move_preview(uuid, text, uuid[], text)',
    'public.bulk_move_apply(uuid, text, uuid[], text, text)', 'public.bulk_overview(uuid)'] loop
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
