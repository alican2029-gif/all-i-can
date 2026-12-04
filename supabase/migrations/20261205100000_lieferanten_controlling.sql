-- =====================================================================================================
-- ALL I CAN · Reklamationscontrolling, PPM und Wiederholfehler (AP 3b) · Supabase / PostgreSQL 15+
-- Läuft nach lieferanten (AP 3a). Wiederholbar.
--   · inspection_orders.received_at: Eingang der Lieferung (Basis der PPM-Rechnung je Zeitraum) – setzt die Datenbank beim
--     Buchen (Stufe „bestellt“ → weiter) bzw. beim Anlegen ohne Prüfung; Altdaten aus created_at
--   · inspection_orders.on_time: Liefertreue „termingerecht ja/nein“ – nur über order_set_on_time, auch nach dem Eingang
--   · org_settings.supplier_rules: Regeln je Firma (Wiederholfehler; 3c/3f ergänzen Gewichtung und Kosten) – nur über
--     supplier_rules_save (Host, Administrator, QM-Leitung), Prüfung supplier_rules_error
-- PPM, Reklamationen und Eskalationsstufen rechnet die App aus Prüfaufträgen und Fehlermeldungen (src/lib/supplierKpi.ts).
-- =====================================================================================================

alter table public.inspection_orders add column if not exists received_at timestamptz;
alter table public.inspection_orders add column if not exists on_time boolean;
create index if not exists inspection_orders_supplier_recv_idx on public.inspection_orders (org_id, supplier_id, received_at) where supplier_id is not null;

-- Eingang und Liefertreue: nur die Datenbank (Ablauf) bzw. order_set_on_time setzen sie
create or replace function public.inspection_orders_receipt() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not public.is_operator() then new.on_time := null; new.received_at := null; end if;
    if new.received_at is null and new.stage <> 'bestellt' then new.received_at := now(); end if;
    return new;
  end if;
  if not public.qual_rpc() and not public.is_operator() and (new.on_time, new.received_at) is distinct from (old.on_time, old.received_at) then
    raise exception 'Eingang und Liefertreue ändern sich nur über den Wareneingang' using errcode = '42501';
  end if;
  if new.received_at is null and old.stage = 'bestellt' and new.stage <> 'bestellt' then new.received_at := now(); end if;
  return new;
end $$;
drop trigger if exists ad_receipt on public.inspection_orders;
create trigger ad_receipt before insert or update on public.inspection_orders for each row execute function public.inspection_orders_receipt();

-- Altdaten: Eingang aus dem Anlagedatum (als Ablauf-Schritt, sonst sperrt der Schutz eingegangener Prüfaufträge)
create or replace function public.inspection_orders_backfill_received() returns integer
language plpgsql security definer set search_path = public as $$
declare v_prev text; n int := 0;
begin
  if exists (select 1 from public.inspection_orders where received_at is null and stage <> 'bestellt') then
    v_prev := public.qual_begin();
    update public.inspection_orders set received_at = created_at where received_at is null and stage <> 'bestellt';
    get diagnostics n = row_count;
    perform public.qual_end(v_prev);
  end if;
  return n;
end $$;
revoke all on function public.inspection_orders_backfill_received() from public;
select public.inspection_orders_backfill_received();

-- Liefertreue erfassen (Wareneingang beim Buchen, später nachtragen oder korrigieren); Audit über audit_row der Tabelle
create or replace function public.order_set_on_time(p_order uuid, p_on_time boolean)
returns public.inspection_orders language plpgsql security definer set search_path = public as $$
declare o public.inspection_orders; v_prev text;
begin
  select * into o from public.inspection_orders where id = p_order for update;
  if o.id is null or not public.can_report(o.org_id) then raise exception 'Prüfauftrag nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if o.stage = 'bestellt' then raise exception 'Termingerecht erst beim Eingang der Ware angeben' using errcode = '23514'; end if;
  if o.on_time is not distinct from p_on_time then return o; end if;
  if o.on_time is not null and not public.can_edit(o.org_id) then raise exception 'Liefertreue korrigieren ab Bearbeiter' using errcode = '42501'; end if;
  v_prev := public.qual_begin();
  update public.inspection_orders set on_time = p_on_time where id = o.id returning * into o;
  perform public.qual_end(v_prev);
  return o;
end $$;

-- ---------- Regeln je Firma ----------
alter table public.org_settings add column if not exists supplier_rules jsonb not null default '{}';

-- null = gültig. repeat: {days 7–730, count 2–20, critical_count 1–count, critical_types [≤50 Texte], blocked_critical bool}
create or replace function public.supplier_rules_error(p jsonb) returns text language plpgsql immutable as $$
declare r jsonb := p->'repeat'; t jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return 'Regeln müssen ein Objekt sein'; end if;
  if r is null then return null; end if;
  if jsonb_typeof(r) <> 'object' then return 'Wiederholfehler-Regel fehlt'; end if;
  if jsonb_typeof(r->'days') <> 'number' or (r->>'days')::numeric not between 7 and 730 or (r->>'days')::numeric % 1 <> 0 then return 'Zeitraum: 7 bis 730 Tage'; end if;
  if jsonb_typeof(r->'count') <> 'number' or (r->>'count')::numeric not between 2 and 20 or (r->>'count')::numeric % 1 <> 0 then return 'Anzahl: 2 bis 20'; end if;
  if jsonb_typeof(r->'critical_count') <> 'number' or (r->>'critical_count')::numeric < 1 or (r->>'critical_count')::numeric > (r->>'count')::numeric
     or (r->>'critical_count')::numeric % 1 <> 0 then return 'Anzahl bei kritischen Fehlern: 1 bis zur normalen Anzahl'; end if;
  t := coalesce(r->'critical_types', '[]');
  if jsonb_typeof(t) <> 'array' or jsonb_array_length(t) > 50 then return 'Kritische Fehlerarten: höchstens 50'; end if;
  if exists (select 1 from jsonb_array_elements(t) x where jsonb_typeof(x) <> 'string' or char_length(x #>> '{}') not between 1 and 80) then return 'Kritische Fehlerart: 1 bis 80 Zeichen'; end if;
  if r ? 'blocked_critical' and jsonb_typeof(r->'blocked_critical') <> 'boolean' then return 'Sofort-Sperre als kritisch: ja oder nein'; end if;
  return null;
end $$;
alter table public.org_settings drop constraint if exists org_settings_supplier_rules_check;
alter table public.org_settings add constraint org_settings_supplier_rules_check check (public.supplier_rules_error(supplier_rules) is null);

-- Teilbereich speichern (p_key: repeat; 3c/3f ergänzen weitere Schlüssel); schreibt zusätzlich einen Eintrag in den Lieferanten-Audit
create or replace function public.supplier_rules_save(p_org uuid, p_key text, p_value jsonb, p_text text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb; v_err text;
begin
  if not public.can_approve(p_org) then raise exception 'Regeln ändern dürfen Host, Administrator und QM-Leitung' using errcode = '42501'; end if;
  if p_key not in ('repeat') then raise exception 'Unbekannte Regel %', p_key using errcode = '22023'; end if;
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

-- ---------- Rechte ----------
do $$
declare f text;
begin
  foreach f in array array['order_set_on_time(uuid, boolean)', 'supplier_rules_save(uuid, text, jsonb, text)'] loop
    execute 'revoke all on function public.' || f || ' from public';
    if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function public.' || f || ' from anon'; end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'grant execute on function public.' || f || ' to authenticated'; end if;
  end loop;
  execute 'revoke all on function public.inspection_orders_receipt() from public';
end $$;
