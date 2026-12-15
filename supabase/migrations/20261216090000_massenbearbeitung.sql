-- E4-1: Massenbearbeitung in den Stammdaten (Status aktiv/inaktiv). Version 1; „Umhängen“ folgt in E4-5.
--   · bulk_catalog() / bulk_def(): feste Liste der Bereiche (Tabelle, Modul, Bezeichnung, Audit-Entität). Gespiegelt in src/lib/bulkLogic.ts (Abgleichtest).
--   · RPC: bulk_overview, bulk_list, bulk_preview, bulk_apply – nur Host/Administrator (can_admin), nie Tablet, nie anon, nie Betreiber-Hilfe.
--   · Zwei Schritte: bulk_preview ändert nichts (Probelauf je Datensatz in einem Unterschritt, der zurückgerollt wird: dieselben Trigger und
--     Sperren wie später) und liefert je Datensatz ok / warn / blocked / unchanged plus einen Prüfwert. bulk_apply rechnet die Vorschau erneut, vergleicht
--     den Prüfwert (Zustand der Datensätze UND Stand der offenen Verweise) und führt nur aus, wenn nichts blockiert ist („alles oder nichts“).
--   · Höchstens 200 Datensätze je Lauf. Nie löschen: nur das Feld active (Anlagen/Prüfmittel: „ausscheiden“ mit Grund, unumkehrbar).
--   · Audit: EIN Sammel-Eintrag je Lauf (Entität „massenbearbeitung“, Änderungsfeld mit Bereich, Aktion, Anzahl und Liste [{id,label,old,new}]).
--     Die Einzel-Trigger audit_row (Anlagen, Qualifikationen, Lieferanten, Arbeitsplätze) schweigen dafür, solange der transaktionslokale
--     Schalter allican.bulk_run der LAUFENDEN Transaktion gleicht (txid_current(); ein hängengebliebener Wert wirkt nie). Artikel, Varianten und
--     Auswahllisten schreiben weiter in ihr eigenes Stammdaten-Protokoll (master_data_log), nicht in den Haupt-Trail.
-- Keine neue Tabelle. Idempotent.

-- ---------- 1. Einzel-Audit schweigt im Massenlauf (Stand: aus 20261206120000 + Schalter) ----------
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_skip text[] := array['created_at', 'created_by', 'updated_at', 'updated_by'];
  v_new jsonb := to_jsonb(new) - v_skip;
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) - v_skip end;
  v_org uuid := coalesce((to_jsonb(new)->>'org_id')::uuid, case when tg_table_name = 'organizations' then (to_jsonb(new)->>'id')::uuid end);
  v_site uuid := case when tg_table_name = 'sites' then (to_jsonb(new)->>'id')::uuid else (to_jsonb(new)->>'site_id')::uuid end;
  v_entity text := tg_argv[0];
  v_ref text := case when tg_nargs > 1 then coalesce(to_jsonb(new)->>tg_argv[1], '') else '' end;
  v_changes jsonb; v_action text; v_text text; v_keys text[];
begin
  -- Massenlauf (E4): der Sammel-Eintrag steht in bulk_apply; Schalter nur gültig, wenn er der laufenden Transaktion gehört
  if tg_op = 'UPDATE' and coalesce(current_setting('allican.bulk_run', true), '') = txid_current()::text then return new; end if;
  if tg_op = 'INSERT' then
    select jsonb_object_agg(k, jsonb_build_object('new', v)) into v_changes from jsonb_each(v_new) e(k, v) where v <> 'null'::jsonb and k <> 'id';
    v_action := 'insert'; v_text := 'Angelegt';
  else
    select jsonb_object_agg(k, jsonb_build_object('old', v_old->k, 'new', v_new->k)), array_agg(k order by k) into v_changes, v_keys
    from jsonb_object_keys(v_new) k where (v_old->k) is distinct from (v_new->k);
    if v_changes is null then return new; end if;                               -- nichts Fachliches geändert
    if v_keys <@ array['active'] then
      v_action := 'status'; v_text := case when (v_new->>'active')::boolean then 'Wieder aktiviert' else 'Deaktiviert' end;
    elsif 'status' = any (v_keys) then
      v_action := 'status'; v_text := 'Status: ' || coalesce(v_old->>'status', '–') || ' → ' || coalesce(v_new->>'status', '–');
    else
      v_action := 'update'; v_text := 'Geändert: ' || array_to_string(v_keys, ', ');
    end if;
  end if;
  perform public.audit_append(v_org, v_site, v_entity, coalesce(v_new->>'id', ''), v_ref, v_action, v_changes, v_text);
  return new;
end $$;

-- ---------- 2. Katalog ----------
-- area, Bezeichnung, Modul (feature_catalog), „wieder aktivieren“ erlaubt, Grund Pflicht (Anlagen/Prüfmittel: ausscheiden)
create or replace function public.bulk_catalog() returns table (area text, label text, module text, can_activate boolean, needs_reason boolean)
language sql immutable set search_path = public, pg_temp as $$
  select * from (values
    ('artikel',         'Artikel',                 'artikel',       true,  false),
    ('varianten',       'Artikelvarianten',        'artikel',       true,  false),
    ('lieferanten',     'Lieferanten',             'lieferanten',   true,  false),
    ('arbeitsplaetze',  'Arbeitsplätze',           'karten',        true,  false),
    ('anlagen',         'Anlagen',                 'anlagen',       false, true),
    ('pruefmittel',     'Prüfmittel',              'pruefmittel',   false, true),
    ('qualifikationen', 'Qualifikationen',         'schulungen',    true,  false),
    ('auswahllisten',   'Auswahllisten-Einträge',  'auswahllisten', true,  false)
  ) v (area, label, module, can_activate, needs_reason)
$$;

-- Tabelle, Zusatzfilter, Anzeigetext, Detailtext (Alias t) und Audit-Entität je Bereich
create or replace function public.bulk_def(p_area text) returns table (area text, tbl text, filt text, label_sql text, detail_sql text, audit_entity text)
language sql immutable set search_path = public, pg_temp as $$
  select * from (values
    ('artikel',         'products',         'true',                 $q$t.name || case when t.article_no <> '' then ' · ' || t.article_no else '' end$q$, $q$'Gruppe ' || t.group_code$q$, 'product'),
    ('varianten',       'product_variants', 'true',                 $q$t.name || ' · ' || t.article_no$q$,                                              $q$'Produkt ' || t.product_key$q$, 'variant'),
    ('lieferanten',     'suppliers',        'true',                 $q$case when t.nr <> '' then t.nr || ' · ' else '' end || t.name$q$,               $q$t.city$q$,                      'lieferant'),
    ('arbeitsplaetze',  'workplaces',       'true',                 $q$t.team || ' · ' || t.name$q$,                                                    $q$''::text$q$,                    'arbeitsplatz'),
    ('anlagen',         'assets',           $q$t.kind = 'maschine'$q$,    $q$t.nr || ' · ' || t.name$q$,                                                $q$t.location$q$,                  'asset'),
    ('pruefmittel',     'assets',           $q$t.kind = 'pruefmittel'$q$, $q$t.nr || ' · ' || t.name$q$,                                                $q$t.location$q$,                  'asset'),
    ('qualifikationen', 'skills',           'true',                 $q$t.name$q$,                                                                       $q$t.category$q$,                  'schulung'),
    ('auswahllisten',   'picklist_items',   'true',                 $q$t.label$q$,                                                                      $q$t.list_key$q$,                  'picklist')
  ) v (area, tbl, filt, label_sql, detail_sql, audit_entity) where v.area = p_area
$$;

-- Berechtigung: Host/Administrator einer Firma, nie Tablet, nie ohne Anmeldung
create or replace function public.bulk_can(p_org uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and not public.is_device(p_org) and public.can_admin(p_org)
$$;

-- ---------- 3. Offene Verweise je Datensatz (Warnungen; Teil des Prüfwerts) ----------
create or replace function public.bulk_refs(p_org uuid, p_area text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r jsonb := '{}'::jsonb; n int; v_key text; v_label text; v_list text; v_today date := public.org_today(p_org);
begin
  if p_area = 'artikel' then
    select count(*) into n from public.product_variants v join public.products p on p.org_id = v.org_id and p.product_key = v.product_key where p.id = p_id and p.org_id = p_org and v.active;
    if n > 0 then r := r || jsonb_build_object('aktive Varianten', n); end if;
  elsif p_area = 'lieferanten' then
    select count(*) into n from public.inspection_orders o where o.org_id = p_org and o.supplier_id = p_id and o.stage not in ('abgeschlossen', 'umgebucht', 'keine_pruefung');
    if n > 0 then r := r || jsonb_build_object('offene Prüfaufträge', n); end if;
    select count(*) into n from public.defects d where d.org_id = p_org and d.supplier_id = p_id and d.status <> 'freigegeben';
    if n > 0 then r := r || jsonb_build_object('offene Fehlermeldungen', n); end if;
    select count(*) into n from public.audits a where a.org_id = p_org and a.supplier_id = p_id and a.status <> 'abgeschlossen' and a.active;
    if n > 0 then r := r || jsonb_build_object('laufende Audits', n); end if;
  elsif p_area = 'arbeitsplaetze' then
    select count(*) into n from public.assets a where a.org_id = p_org and a.workplace_id = p_id::text and a.active;
    if n > 0 then r := r || jsonb_build_object('aktive Anlagen', n); end if;
    select count(*) into n from public.skills s where s.org_id = p_org and s.workplace_id = p_id::text and s.active;
    if n > 0 then r := r || jsonb_build_object('aktive Qualifikationen', n); end if;
  elsif p_area in ('anlagen', 'pruefmittel') then
    select (case when a.locked then 1 else 0 end), (case when a.needs_check or (a.next_due is not null and a.next_due <= v_today) then 1 else 0 end)
      into n, v_key from public.assets a where a.id = p_id and a.org_id = p_org;
    if coalesce(n, 0) > 0 then r := r || jsonb_build_object('gesperrt', 1); end if;
    if coalesce(v_key::int, 0) > 0 then r := r || jsonb_build_object('Prüfung fällig', 1); end if;
  elsif p_area = 'qualifikationen' then
    select count(*) into n from public.training_sessions t where t.org_id = p_org and t.skill_id = p_id and t.status = 'geplant';
    if n > 0 then r := r || jsonb_build_object('geplante Schulungen', n); end if;
  elsif p_area = 'auswahllisten' then
    select i.list_key, i.item_key, i.label into v_list, v_key, v_label from public.picklist_items i where i.id = p_id and i.org_id = p_org;
    if v_list = 'fehlerarten' then
      select count(*) into n from public.defects d where d.org_id = p_org and d.status <> 'freigegeben' and (d.error_type_id = v_key or lower(d.error_type) = lower(v_label));
      if n > 0 then r := r || jsonb_build_object('offene Fehlermeldungen', n); end if;
    elsif v_list = 'fehlerorte' then
      select count(*) into n from public.defects d where d.org_id = p_org and d.status <> 'freigegeben' and (d.location_id = v_key or lower(d.location) = lower(v_label));
      if n > 0 then r := r || jsonb_build_object('offene Fehlermeldungen', n); end if;
    end if;
  end if;
  return r;
end $$;

-- ---------- 4. Ein Schritt (Probe und Ausführung teilen ihn) ----------
create or replace function public.bulk_step(p_area text, p_org uuid, p_id uuid, p_target boolean, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.assets; d record;
begin
  if p_area in ('anlagen', 'pruefmittel') then
    if p_target then raise exception 'Ausgeschiedene Anlagen und Prüfmittel bleiben ausgeschieden' using errcode = '23514'; end if;
    update public.assets set active = false, retired_at = now() where id = p_id and org_id = p_org returning * into a;
    perform public.asset_event_add(a, 'ausgeschieden', btrim(p_reason));
  else
    select * into d from public.bulk_def(p_area);
    execute format('update public.%I set active = $1 where id = $2 and org_id = $3', d.tbl) using p_target, p_id, p_org;
  end if;
end $$;

-- ---------- 5. Probelauf: Urteil je Datensatz (ändert nichts) ----------
create or replace function public.bulk_probe(p_org uuid, p_area text, p_ids uuid[], p_action text, p_reason text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare d record; v_id uuid; v_row jsonb; v_label text; v_detail text; v_target boolean := (p_action = 'activate');
        v_verdict text; v_reason text; v_refs jsonb; v_items jsonb := '[]'::jsonb;
begin
  select * into d from public.bulk_def(p_area);
  foreach v_id in array p_ids loop
    v_verdict := 'ok'; v_reason := ''; v_refs := '{}'::jsonb; v_row := null; v_label := ''; v_detail := '';
    execute format('select to_jsonb(t), (%s)::text, (%s)::text from public.%I t where t.id = $1 and t.org_id = $2 and (%s)', d.label_sql, d.detail_sql, d.tbl, d.filt)
      into v_row, v_label, v_detail using v_id, p_org;
    if v_row is null then
      v_verdict := 'blocked'; v_reason := 'Datensatz nicht gefunden';
    elsif (v_row->>'active')::boolean = v_target then
      v_verdict := 'unchanged'; v_reason := case when v_target then 'ist schon aktiv' else 'ist schon inaktiv' end;
    elsif p_area = 'auswahllisten' and not public.feature_value(p_org, coalesce(public.picklist_list_module(v_row->>'list_key'), 'auswahllisten')) then
      v_verdict := 'blocked'; v_reason := 'Das Modul dieser Liste ist ausgeschaltet';
    else
      if not v_target then v_refs := public.bulk_refs(p_org, p_area, v_id); end if;      -- Verweise zählen nur beim Deaktivieren
      begin
        perform public.bulk_step(p_area, p_org, v_id, v_target, p_reason);
        raise exception 'probe' using errcode = 'BK001';                     -- Unterschritt zurückrollen
      exception
        when sqlstate 'BK001' then null;
        when others then v_verdict := 'blocked'; v_reason := sqlerrm;
      end;
      if v_verdict = 'ok' and v_refs <> '{}'::jsonb then v_verdict := 'warn'; v_reason := 'wird noch verwendet'; end if;
    end if;
    v_items := v_items || jsonb_build_array(jsonb_build_object('id', v_id, 'label', coalesce(v_label, ''), 'detail', coalesce(v_detail, ''),
      'active', coalesce((v_row->>'active')::boolean, false), 'verdict', v_verdict, 'reason', v_reason, 'refs', v_refs,
      'rowHash', coalesce(md5(v_row::text), '')));
  end loop;
  return v_items;
end $$;

create or replace function public.bulk_digest(p_area text, p_action text, p_reason text, p_items jsonb) returns text
language sql immutable set search_path = public, pg_temp as $$
  select encode(sha256(convert_to(p_area || '|' || p_action || '|' || coalesce(btrim(p_reason), '') || '|' || p_items::text, 'UTF8')), 'hex')
$$;

-- gemeinsame Prüfung der Eingaben (Rechte, Modul, Aktion, Menge); gibt die bereinigte, sortierte ID-Liste zurück
create or replace function public.bulk_check(p_org uuid, p_area text, p_ids uuid[], p_action text, p_reason text) returns uuid[]
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare c record; v_ids uuid[];
begin
  if not public.bulk_can(p_org) then raise exception 'Massenbearbeitung dürfen Host und Administratoren (nicht am Tablet)' using errcode = '42501'; end if;
  select * into c from public.bulk_catalog() k where k.area = p_area;
  if not found then raise exception 'Unbekannter Bereich' using errcode = '23514'; end if;
  if not public.feature_value(p_org, c.module) then raise exception 'Das Modul dieses Bereichs ist ausgeschaltet' using errcode = 'AF001'; end if;
  if p_action not in ('deactivate', 'activate') then raise exception 'Unbekannte Aktion' using errcode = '23514'; end if;
  if p_action = 'activate' and not c.can_activate then raise exception 'Ausgeschiedene Anlagen und Prüfmittel bleiben ausgeschieden' using errcode = '23514'; end if;
  if c.needs_reason and char_length(btrim(coalesce(p_reason, ''))) < 10 then raise exception 'Bitte einen Grund angeben (mindestens 10 Zeichen)' using errcode = '23514'; end if;
  if char_length(coalesce(p_reason, '')) > 300 then raise exception 'Grund zu lang (höchstens 300 Zeichen)' using errcode = '23514'; end if;
  select coalesce(array_agg(distinct x order by x), '{}') into v_ids from unnest(coalesce(p_ids, '{}')) x where x is not null;
  if cardinality(v_ids) = 0 then raise exception 'Keine Datensätze ausgewählt' using errcode = '23514'; end if;
  if cardinality(v_ids) > 200 then raise exception 'Höchstens 200 Datensätze je Lauf' using errcode = '23514'; end if;
  return v_ids;
end $$;

-- ---------- 6. RPC ----------
-- Bereiche mit Schalterstand (für die Oberfläche)
create or replace function public.bulk_overview(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.bulk_can(p_org) then raise exception 'Massenbearbeitung dürfen Host und Administratoren (nicht am Tablet)' using errcode = '42501'; end if;
  return jsonb_build_object('max', 200, 'areas', coalesce((select jsonb_agg(jsonb_build_object('area', k.area, 'label', k.label, 'module', k.module,
      'on', public.feature_value(p_org, k.module), 'canActivate', k.can_activate, 'needsReason', k.needs_reason) order by k.label) from public.bulk_catalog() k), '[]'::jsonb));
end $$;

-- Kandidaten (höchstens 300 Zeilen): Suchtext, Zustand alle|aktiv|inaktiv
create or replace function public.bulk_list(p_org uuid, p_area text, p_search text default '', p_state text default 'alle', p_limit int default 300) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare c record; d record; v_rows jsonb; v_total int; v_lim int := least(greatest(coalesce(p_limit, 300), 1), 300); v_q text := '%' || lower(btrim(coalesce(p_search, ''))) || '%';
        v_where text;
begin
  if not public.bulk_can(p_org) then raise exception 'Massenbearbeitung dürfen Host und Administratoren (nicht am Tablet)' using errcode = '42501'; end if;
  select * into c from public.bulk_catalog() k where k.area = p_area;
  if not found then raise exception 'Unbekannter Bereich' using errcode = '23514'; end if;
  if not public.feature_value(p_org, c.module) then raise exception 'Das Modul dieses Bereichs ist ausgeschaltet' using errcode = 'AF001'; end if;
  if p_state not in ('alle', 'aktiv', 'inaktiv') then raise exception 'Unbekannter Zustand' using errcode = '23514'; end if;
  select * into d from public.bulk_def(p_area);
  v_where := format('t.org_id = $1 and (%s) and (($2 = ''alle'') or ($2 = ''aktiv'' and t.active) or ($2 = ''inaktiv'' and not t.active)) and (lower((%s)::text || '' '' || (%s)::text) like $3)', d.filt, d.label_sql, d.detail_sql);
  if p_area = 'auswahllisten' then
    v_where := v_where || ' and public.feature_value($1, coalesce(public.picklist_list_module(t.list_key), ''auswahllisten''))';
  end if;
  execute format('select count(*) from public.%I t where %s', d.tbl, v_where) into v_total using p_org, p_state, v_q;
  execute format('select coalesce(jsonb_agg(x), ''[]''::jsonb) from (select jsonb_build_object(''id'', t.id, ''label'', (%s)::text, ''detail'', coalesce((%s)::text, ''''), ''active'', t.active) as x
                  from public.%I t where %s order by (%s)::text, t.id limit %s) s', d.label_sql, d.detail_sql, d.tbl, v_where, d.label_sql, v_lim)
    into v_rows using p_org, p_state, v_q;
  return jsonb_build_object('rows', v_rows, 'total', v_total, 'limit', v_lim);
end $$;

-- Vorschau: ändert nichts. Urteil je Datensatz + Prüfwert.
create or replace function public.bulk_preview(p_org uuid, p_area text, p_ids uuid[], p_action text, p_reason text default '') returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_ids uuid[]; v_items jsonb;
begin
  v_ids := public.bulk_check(p_org, p_area, p_ids, p_action, p_reason);
  v_items := public.bulk_probe(p_org, p_area, v_ids, p_action, p_reason);
  return jsonb_build_object('area', p_area, 'action', p_action, 'check', public.bulk_digest(p_area, p_action, p_reason, v_items),
    'total', jsonb_array_length(v_items),
    'ok',        (select count(*) from jsonb_array_elements(v_items) i where i->>'verdict' = 'ok'),
    'warn',      (select count(*) from jsonb_array_elements(v_items) i where i->>'verdict' = 'warn'),
    'blocked',   (select count(*) from jsonb_array_elements(v_items) i where i->>'verdict' = 'blocked'),
    'unchanged', (select count(*) from jsonb_array_elements(v_items) i where i->>'verdict' = 'unchanged'),
    'items', (select coalesce(jsonb_agg(i - 'rowHash'), '[]'::jsonb) from jsonb_array_elements(v_items) i));
end $$;

-- Ausführen: alles oder nichts, nur mit gültigem Prüfwert; Warnungen nur mit Bestätigung
create or replace function public.bulk_apply(p_org uuid, p_area text, p_ids uuid[], p_action text, p_reason text, p_check text, p_ack boolean default false) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_ids uuid[]; v_items jsonb; d record; c record; i jsonb; v_run uuid := gen_random_uuid(); v_changed int := 0; v_unchanged int; v_list jsonb := '[]'::jsonb;
        v_target boolean := (p_action = 'activate'); v_text text;
begin
  v_ids := public.bulk_check(p_org, p_area, p_ids, p_action, p_reason);
  select * into d from public.bulk_def(p_area);
  select * into c from public.bulk_catalog() k where k.area = p_area;
  perform pg_advisory_xact_lock(hashtextextended('bulk:' || p_org::text, 0));
  execute format('select 1 from public.%I t where t.org_id = $1 and t.id = any ($2) for update', d.tbl) using p_org, v_ids;
  v_items := public.bulk_probe(p_org, p_area, v_ids, p_action, p_reason);
  if p_check is distinct from public.bulk_digest(p_area, p_action, p_reason, v_items) then
    raise exception 'Die Daten haben sich seit der Vorschau geändert – bitte die Vorschau neu erstellen' using errcode = '40001';
  end if;
  if exists (select 1 from jsonb_array_elements(v_items) x where x->>'verdict' = 'blocked') then
    raise exception 'Blockierte Datensätze verhindern die Ausführung – bitte in der Vorschau abwählen' using errcode = '23514';
  end if;
  if exists (select 1 from jsonb_array_elements(v_items) x where x->>'verdict' = 'warn') and not coalesce(p_ack, false) then
    raise exception 'Warnungen bitte bestätigen' using errcode = '23514';
  end if;
  select count(*) into v_changed from jsonb_array_elements(v_items) x where x->>'verdict' in ('ok', 'warn');
  if v_changed = 0 then raise exception 'Nichts zu ändern' using errcode = '23514'; end if;
  v_unchanged := jsonb_array_length(v_items) - v_changed;
  -- Einzel-Audit schweigt nur für diese Transaktion
  perform set_config('allican.bulk_run', txid_current()::text, true);
  for i in select x from jsonb_array_elements(v_items) x where x->>'verdict' in ('ok', 'warn') loop
    perform public.bulk_step(p_area, p_org, (i->>'id')::uuid, v_target, p_reason);
    v_list := v_list || jsonb_build_array(jsonb_build_object('id', i->>'id', 'label', i->>'label',
      'old', case when v_target then 'inaktiv' else 'aktiv' end, 'new', case when v_target then 'aktiv' else 'inaktiv' end));
  end loop;
  perform set_config('allican.bulk_run', '', true);
  v_text := 'Massenbearbeitung ' || c.label || ': ' || v_changed || case when v_target then ' aktiviert' when p_area in ('anlagen', 'pruefmittel') then ' ausgeschieden' else ' deaktiviert' end
         || case when v_unchanged > 0 then ' (' || v_unchanged || ' unverändert)' else '' end;
  perform public.audit_append(p_org, null, 'massenbearbeitung', v_run::text, c.label, 'status',
    jsonb_build_object('area', p_area, 'action', p_action, 'count', v_changed, 'unchanged', v_unchanged, 'reason', coalesce(btrim(p_reason), ''), 'items', v_list), v_text);
  return jsonb_build_object('run', v_run, 'changed', v_changed, 'unchanged', v_unchanged);
end $$;

-- ---------- 7. Rechte ----------
do $$ declare f text;
begin
  foreach f in array array['public.bulk_catalog()', 'public.bulk_def(text)', 'public.bulk_can(uuid)', 'public.bulk_refs(uuid, text, uuid)', 'public.bulk_step(text, uuid, uuid, boolean, text)',
      'public.bulk_probe(uuid, text, uuid[], text, text)', 'public.bulk_digest(text, text, text, jsonb)', 'public.bulk_check(uuid, text, uuid[], text, text)',
      'public.bulk_overview(uuid)', 'public.bulk_list(uuid, text, text, text, integer)', 'public.bulk_preview(uuid, text, uuid[], text, text)',
      'public.bulk_apply(uuid, text, uuid[], text, text, text, boolean)', 'public.audit_row()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('revoke all on function %s from service_role', f); end if;
  end loop;
  foreach f in array array['public.bulk_overview(uuid)', 'public.bulk_list(uuid, text, text, text, integer)', 'public.bulk_preview(uuid, text, uuid[], text, text)',
      'public.bulk_apply(uuid, text, uuid[], text, text, text, boolean)'] loop
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
