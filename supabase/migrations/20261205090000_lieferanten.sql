-- =====================================================================================================
-- ALL I CAN · Lieferantenstamm (AP 3a) · Supabase / PostgreSQL 15+
-- Läuft nach mass_ap2_rest. Wiederholbar.
--   · suppliers: Lieferantennummer (ERP), Name, frühere Namen/Aliase, Adresse, Ansprechperson; deaktivieren statt löschen
--   · Verweis supplier_id (optional) neben dem Text-Snapshot an inspection_orders, protocols, reports_8d, risks, defects
--     (defects bekommt dazu die Textspalte supplier)
--   · suppliers_import (CSV aus dem ERP), supplier_assign (Zuordnungshilfe für Freitexte), supplier_merge (Doppelte zusammenführen)
-- Pflegen: Host, Administrator, QM-Leitung (can_approve). Lesen: alle Mitglieder (Melder buchen den Wareneingang).
-- Versiegelte Datensätze (unterschriebenes Maßprotokoll, freigegebener 8D) bekommen nachträglich keinen Verweis – sie werden
-- über Name/Alias dem Lieferanten zugerechnet, ihr Inhalt und ihr Siegel bleiben unverändert.
-- =====================================================================================================

-- ---------- Bereich ----------
insert into public.app_areas (key, label, levels, sort_order, ignores_restriction, implied_by) values
  ('lieferanten', 'Lieferanten', array['host', 'admin', 'freigabe', 'bearbeiten', 'lesen'], 325, false, null)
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
    else array['verwaltung']
  end
$$;

-- ---------- Namen vergleichen: ohne Groß/Klein, Satzzeichen, Leerzeichen und Rechtsform ----------
create or replace function public.supplier_norm(p text) returns text language sql immutable as $$
  select regexp_replace(
           regexp_replace(lower(coalesce(p, '')),
             '\m(gmbh|gesmbh|ges\.?m\.?b\.?h|ag|kg|ohg|og|ug|se|e\.?\s?k|co|ltd|inc|llc|s\.?r\.?o|sp\.?\s?z\.?\s?o\.?\s?o|sa|sas|srl|spa|bv|nv|a\.?s)\M\.?', ' ', 'g'),
           '[^[:alnum:]]+', '', 'g')
$$;

-- ---------- Tabelle ----------
create table if not exists public.suppliers (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  nr             text not null default '' check (nr = '' or nr ~ '^[A-Za-z0-9._/-]{1,30}$'),
  name           text not null check (char_length(btrim(name)) between 2 and 200),
  aliases        text[] not null default '{}' check (cardinality(aliases) <= 50),
  street         text not null default '' check (char_length(street) <= 200),
  zip            text not null default '' check (char_length(zip) <= 20),
  city           text not null default '' check (char_length(city) <= 120),
  country        text not null default '' check (char_length(country) <= 80),
  contact_name   text not null default '' check (char_length(contact_name) <= 120),
  contact_email  text not null default '' check (char_length(contact_email) <= 200),
  contact_phone  text not null default '' check (char_length(contact_phone) <= 60),
  note           text not null default '' check (char_length(note) <= 2000),
  active         boolean not null default true,
  source         text not null default 'manuell' check (source in ('manuell', 'csv')),
  created_at     timestamptz not null default now(),
  created_by     text not null default '',
  updated_at     timestamptz not null default now(),
  updated_by     text not null default ''
);
create index if not exists suppliers_org_idx on public.suppliers (org_id, active);

drop trigger if exists aa_actor on public.suppliers;
create trigger aa_actor before insert or update on public.suppliers for each row execute function public.fach_actor();

create or replace function public.suppliers_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_keys text[]; v_hit text;
begin
  new.nr := btrim(new.nr); new.name := btrim(regexp_replace(new.name, '\s+', ' ', 'g'));
  -- Aliase: getrimmt, ohne Leere, ohne Dubletten (auch nicht gleich dem Namen)
  select coalesce(array_agg(a order by ord), '{}') into new.aliases from (
    select min(ord) as ord, min(a2) as a from (
      select btrim(regexp_replace(x, '\s+', ' ', 'g')) as a2, ord from unnest(new.aliases) with ordinality as t(x, ord)
    ) y where a2 <> '' and public.supplier_norm(a2) <> public.supplier_norm(new.name) group by public.supplier_norm(a2)
  ) z;
  if tg_op = 'UPDATE' then
    if new.org_id <> old.org_id then raise exception 'Firma eines Lieferanten ist fest' using errcode = '42501'; end if;
    if new.nr <> old.nr and old.nr <> '' and public.supplier_used(old.id) then
      raise exception 'Lieferantennummer % ist schon in Verwendung und bleibt fest', old.nr using errcode = '42501';
    end if;
  end if;
  if new.active then
    perform pg_advisory_xact_lock(hashtext('suppliers:' || new.org_id::text));
    if new.nr <> '' and exists (select 1 from public.suppliers s where s.org_id = new.org_id and s.id <> new.id and s.active and upper(s.nr) = upper(new.nr)) then
      raise exception 'Lieferantennummer % gibt es schon', new.nr using errcode = '23505';
    end if;
    v_keys := array(select public.supplier_norm(k) from unnest(array[new.name] || new.aliases) k where public.supplier_norm(k) <> '');
    select s.name into v_hit from public.suppliers s where s.org_id = new.org_id and s.id <> new.id and s.active
      and exists (select 1 from unnest(array[s.name] || s.aliases) k where public.supplier_norm(k) = any (v_keys)) limit 1;
    if v_hit is not null then raise exception 'Name oder Alias gehört schon zu Lieferant „%“', v_hit using errcode = '23505'; end if;
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.suppliers;
create trigger ab_guard before insert or update on public.suppliers for each row execute function public.suppliers_guard();

drop trigger if exists zz_audit on public.suppliers;
create trigger zz_audit after insert or update on public.suppliers for each row execute function public.audit_row('lieferant', 'name');

alter table public.suppliers enable row level security;
drop policy if exists p_select on public.suppliers;
create policy p_select on public.suppliers for select using (public.is_member(org_id));
drop policy if exists p_insert on public.suppliers;
create policy p_insert on public.suppliers for insert with check (public.can_approve(org_id));
drop policy if exists p_update on public.suppliers;
create policy p_update on public.suppliers for update using (public.can_approve(org_id)) with check (public.can_approve(org_id));
drop trigger if exists suppliers_no_delete on public.suppliers;
create trigger suppliers_no_delete before delete on public.suppliers for each row execute function public.no_delete();
select public.core_harden('public.suppliers'::regclass);

-- ---------- Verweise an den Datensätzen ----------
alter table public.defects add column if not exists supplier text not null default '';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'defects_supplier_len') then
    alter table public.defects add constraint defects_supplier_len check (char_length(supplier) <= 200);
  end if;
end $$;
alter table public.inspection_orders add column if not exists supplier_id uuid references public.suppliers (id) on delete restrict;
alter table public.protocols         add column if not exists supplier_id uuid references public.suppliers (id) on delete restrict;
alter table public.reports_8d        add column if not exists supplier_id uuid references public.suppliers (id) on delete restrict;
alter table public.risks             add column if not exists supplier_id uuid references public.suppliers (id) on delete restrict;
alter table public.defects           add column if not exists supplier_id uuid references public.suppliers (id) on delete restrict;
create index if not exists inspection_orders_supplier_idx on public.inspection_orders (supplier_id) where supplier_id is not null;
create index if not exists protocols_supplier_idx on public.protocols (supplier_id) where supplier_id is not null;
create index if not exists reports_8d_supplier_idx on public.reports_8d (supplier_id) where supplier_id is not null;
create index if not exists risks_supplier_idx on public.risks (supplier_id) where supplier_id is not null;
create index if not exists defects_supplier_idx on public.defects (supplier_id) where supplier_id is not null;

-- Wird ein Lieferant irgendwo verwendet?
create or replace function public.supplier_used(p_id uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.inspection_orders where supplier_id = p_id) or exists (select 1 from public.protocols where supplier_id = p_id)
      or exists (select 1 from public.reports_8d where supplier_id = p_id) or exists (select 1 from public.risks where supplier_id = p_id)
      or exists (select 1 from public.defects where supplier_id = p_id)
$$;


-- Verweis nur auf Lieferanten derselben Firma; ein neu gesetzter Verweis nur auf aktive Lieferanten
create or replace function public.supplier_ref_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.supplier_id is not null and (tg_op = 'INSERT' or new.supplier_id is distinct from old.supplier_id) then
    if not exists (select 1 from public.suppliers s where s.id = new.supplier_id and s.org_id = new.org_id) then
      raise exception 'Lieferant gehört nicht zu dieser Firma' using errcode = '23503';
    end if;
    if not exists (select 1 from public.suppliers s where s.id = new.supplier_id and s.active) and not public.qual_rpc() then
      raise exception 'Lieferant ist deaktiviert und nicht mehr wählbar' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['inspection_orders', 'protocols', 'reports_8d', 'risks', 'defects'] loop
    execute format('drop trigger if exists ac_supplier on public.%I', t);
    execute format('create trigger ac_supplier before insert or update on public.%I for each row execute function public.supplier_ref_guard()', t);
  end loop;
end $$;

-- ---------- Zuordnungshilfe: Freitext → Lieferant ----------
-- Setzt supplier_id an allen noch nicht zugeordneten, nicht versiegelten Datensätzen mit genau diesem Text (nach supplier_norm)
-- und nimmt den Text als Alias auf. Ergebnis: Anzahl je Tabelle.
-- Zähler je Tabelle als deutscher Text für den Audit-Trail („2 Prüfaufträge, 1 Risiken“); null, wenn alles 0
create or replace function public.supplier_counts_text(r jsonb) returns text language sql immutable as $$
  select string_agg(value || ' ' || case key when 'orders' then 'Prüfaufträge' when 'protocols' then 'Maßprotokolle' when 'reports' then '8D-Reports'
                                    when 'risks' then 'Risiken' when 'defects' then 'Fehlermeldungen' else key end, ', '
                    order by array_position(array['orders','protocols','reports','risks','defects'], key))
  from jsonb_each_text(r) where value <> '0'
$$;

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
  perform public.qual_end(v_prev);
  perform public.audit_append(p_org, null, 'lieferant', v_s.id::text, v_s.name, 'update',
    jsonb_build_object('assign', jsonb_build_object('text', p_text, 'counts', r)),
    'Freitext „' || left(p_text, 80) || '“ zugeordnet: ' || coalesce(public.supplier_counts_text(r), 'keine offenen Datensätze'));
  return r;
end $$;

-- ---------- Zusammenführen: from → into, from wird deaktiviert ----------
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
  perform public.qual_end(v_prev);
  perform public.audit_append(p_org, null, 'lieferant', v_i.id::text, v_i.name, 'update', jsonb_build_object('merge', jsonb_build_object('from', v_f.id, 'name', v_f.name, 'counts', r)),
    'Lieferant „' || v_f.name || '“ zusammengeführt in „' || v_i.name || '“' || coalesce(' – umgehängt: ' || public.supplier_counts_text(r), ''));
  return r;
end $$;

-- ---------- CSV-Import aus dem ERP (eine Transaktion) ----------
-- p_rows: [{op: 'new'|'update', id, nr, name, aliases?, street?, zip?, city?, country?, contact_name?, contact_email?, contact_phone?}]
-- Die App plant (Abgleich über Nummer, sonst Name/Alias) und zeigt die Vorschau; der Server prüft jede Zeile über suppliers_guard.
create or replace function public.suppliers_import(p_org uuid, p_rows jsonb, p_summary text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare x jsonb; v_new int := 0; v_upd int := 0;
begin
  if not public.can_approve(p_org) then raise exception 'Importieren dürfen Host, Administrator und QM-Leitung' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 5000 then raise exception 'Höchstens 5000 Zeilen je Import'; end if;
  for x in select * from jsonb_array_elements(p_rows) loop
    if x->>'op' = 'new' then
      insert into public.suppliers (id, org_id, nr, name, aliases, street, zip, city, country, contact_name, contact_email, contact_phone, source)
      values ((x->>'id')::uuid, p_org, coalesce(x->>'nr', ''), x->>'name', coalesce(array(select jsonb_array_elements_text(x->'aliases')), '{}'),
              coalesce(x->>'street', ''), coalesce(x->>'zip', ''), coalesce(x->>'city', ''), coalesce(x->>'country', ''),
              coalesce(x->>'contact_name', ''), coalesce(x->>'contact_email', ''), coalesce(x->>'contact_phone', ''), 'csv');
      v_new := v_new + 1;
    elsif x->>'op' = 'update' then
      update public.suppliers set
        nr = coalesce(x->>'nr', nr), name = coalesce(x->>'name', name),
        aliases = case when x ? 'aliases' then array(select jsonb_array_elements_text(x->'aliases')) else aliases end,
        street = coalesce(x->>'street', street), zip = coalesce(x->>'zip', zip), city = coalesce(x->>'city', city), country = coalesce(x->>'country', country),
        contact_name = coalesce(x->>'contact_name', contact_name), contact_email = coalesce(x->>'contact_email', contact_email), contact_phone = coalesce(x->>'contact_phone', contact_phone)
      where id = (x->>'id')::uuid and org_id = p_org;
      if not found then raise exception 'Lieferant % nicht gefunden', x->>'id'; end if;
      v_upd := v_upd + 1;
    else raise exception 'Unbekannte Aktion %', x->>'op'; end if;
  end loop;
  perform public.audit_append(p_org, null, 'lieferant', 'csv-import', 'CSV-Import', 'insert', jsonb_build_object('new', v_new, 'updated', v_upd),
    coalesce(nullif(p_summary, ''), 'CSV-Import Lieferanten: ' || v_new || ' neu, ' || v_upd || ' geändert'));
  return jsonb_build_object('new', v_new, 'updated', v_upd);
end $$;

-- ---------- Rechte ----------
do $$
declare f text;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.suppliers from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select, insert, update on public.suppliers to authenticated;
    revoke delete, truncate on public.suppliers from authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update on public.suppliers to service_role;
    revoke delete, truncate on public.suppliers from service_role;
  end if;
  foreach f in array array['public.supplier_assign(uuid, text, uuid)', 'public.supplier_merge(uuid, uuid, uuid)', 'public.suppliers_import(uuid, jsonb, text)', 'public.supplier_norm(text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
  execute 'revoke all on function public.supplier_used(uuid) from public';
end $$;
