-- =====================================================================================================
-- ALL I CAN · QMS-Ausbau Paket 3.2: Zeugnisprüfung Stufe 1 (manuell, Siegel, Lieferanten-Kennzahl) · PostgreSQL 15+. Wiederholbar.
-- VORAUSSETZUNG: Migrationen bis 20261219100000_dokument_texte.sql (suppliers, inspection_orders, products, defects, file_objects, feature_flags).
--
--   · Drei neue Tabellen (alle mit org_id + RLS, ohne anon, kein DELETE):
--       material_specs    Vorgabe (Sollwerte) – die Firma hinterlegt sie selbst, wir liefern keine Normtabellen. Revisionsfest: Freigabe friert
--                         die Kennwerte (items) mit SHA-256 ein, eine Änderung ist eine neue Revision, die alte wird „ersetzt“.
--       cert_checks       Zeugnis-Kopf mit festem Lieferanten-Verweis (supplier_id), Datei-Prüfsumme, Status entwurf → geprueft → freigegeben
--                         (+ ersetzt / ungueltig), Urteil und Siegel nur über Funktionen (Spaltenrechte + Guard).
--       cert_check_rows   Werte je Kennwert. Der Client schreibt NUR die Originaleingabe (raw_text, unit_cert, text_value, text_ok); Zahl, Vergleich,
--                         Umrechnung und Urteil rechnet der Server selbst (Guard-Trigger) – nie ein vom Client gesendetes value_norm/verdict.
--                         Felder source/confirmed/confidence/source_ref sind für Paket 4.2 (Auslesen als Entwurf) vorbereitet, hier nur „manuell“.
--   · Je eine Spalte an products (cert_required) und inspection_orders (cert_required als Momentaufnahme beim Anlegen, cert_exception).
--     Alt-Aufträge bleiben false und werden nie nachträglich blockiert.
--   · Abschluss-Sperre in order_advance (abschliessen mit i.O./Sonder und skiplot): nur wenn Schalter „zeugnis“ an UND der Auftrag ein Zeugnis
--     verlangt; Ausnahme nur mit Freigabe-Recht und Begründung (mind. 15 Zeichen).
--   · Korrektur ohne Löschen: Entwurf verwerfen (ungueltig), freigegebenes Zeugnis ungültig setzen (Grund ≥ 15), Ersatzzeugnis (replaces_id):
--     der Vorgänger wird erst in der Transaktion der Freigabe des Ersatzes „ersetzt“, sein Siegel bleibt unverändert.
--   · Selbstfreigabe wie 2.4a: erlaubt und dauerhaft gekennzeichnet (self_released / self_approved), aber nur, wenn es in der Firma keine zweite
--     aktive Person (kind = 'person') mit Freigabe-Recht und Zugriff auf den Bereich Prüf-Routing gibt.
--   · Feature-Schalter „zeugnis“ (Teil-Flag, braucht pruef + lieferanten); Nummer ZP-<Jahr>-NNN fest (nicht in number_catalog).
-- =====================================================================================================

-- ---------- 1. Katalog: Schalter „zeugnis“, Bereich des Audit-Trails ----------
create or replace function public.feature_catalog()
returns table (key text, def boolean, never_off boolean, requires text[])
language sql immutable set search_path = public, pg_temp as $$
  select * from (values
    ('start', true, true, '{}'::text[]),
    ('profil', true, true, '{}'::text[]),
    ('verwaltung', true, true, '{}'::text[]),
    ('einstellungen', true, true, '{}'::text[]),
    ('auswahllisten', true, true, '{}'::text[]),
    ('dashboard', true, false, '{}'::text[]),
    ('aufgaben', true, false, '{}'::text[]),
    ('team', true, false, '{schulungen}'::text[]),
    ('live', true, false, '{}'::text[]),
    ('fsk', true, false, '{}'::text[]),
    ('pareto', true, false, '{fehler,fehlerbilder}'::text[]),
    ('fehler', true, false, '{capa}'::text[]),
    ('sfm', true, false, '{fehler,capa}'::text[]),
    ('pruef', true, false, '{fehler}'::text[]),
    ('lpa', true, false, '{checklisten,capa}'::text[]),
    ('lehrlinge', true, false, '{schulungen}'::text[]),
    ('uebergabe', true, false, '{}'::text[]),
    ('karten', true, false, '{dokumente}'::text[]),
    ('anlagen', true, false, '{}'::text[]),
    ('pruefmittel', true, false, '{}'::text[]),
    ('mass', true, false, '{}'::text[]),
    ('analyse', true, false, '{fehler}'::text[]),
    ('8d', true, false, '{fehler}'::text[]),
    ('capa', true, false, '{}'::text[]),
    ('kosten', true, false, '{fehler,capa}'::text[]),
    ('fmea', true, false, '{fehler,capa}'::text[]),
    ('projekte', true, false, '{fmea}'::text[]),
    ('struktur', true, false, '{}'::text[]),
    ('risiken', true, false, '{}'::text[]),
    ('managementbewertung', true, false, '{}'::text[]),
    ('audit', true, false, '{capa,struktur}'::text[]),
    ('checklisten', true, false, '{}'::text[]),
    ('termine', true, false, '{}'::text[]),
    ('schulungen', true, false, '{}'::text[]),
    ('dokumente', true, false, '{}'::text[]),
    ('normen', true, false, '{}'::text[]),
    ('fehlerbilder', true, false, '{artikel}'::text[]),
    ('pruefregeln', true, false, '{}'::text[]),
    ('artikel', true, false, '{}'::text[]),
    ('lieferanten', true, false, '{}'::text[]),
    ('ai_live_content', false, false, '{live}'::text[]),
    ('ai_asset_chat', false, false, '{anlagen}'::text[]),
    ('pruef_lager', true, false, '{pruef}'::text[]),
    ('zeugnis', true, false, '{pruef,lieferanten}'::text[])
  ) v (key, def, never_off, requires)
$$;

create or replace function public.audit_areas(p_entity text) returns text[]
language sql immutable set search_path = public, pg_temp as $$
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
    when 'uebergabe' then array['uebergabe']
    when 'checklist' then array['checklisten']
    when 'lpa' then array['lpa']
    when 'teampost' then array['team']
    when 'lehrling' then array['lehrlinge']
    when 'live' then array['live']
    when 'zeugnis' then array['pruef', 'lieferanten'] when 'zeugnis_zeile' then array['pruef', 'lieferanten'] when 'zeugnis_vorgabe' then array['pruef', 'lieferanten']
    else array['verwaltung']
  end
$$;

-- ---------- 2. Spalten an Artikelstamm und Prüfauftrag ----------
alter table public.products add column if not exists cert_required boolean not null default false;
alter table public.inspection_orders add column if not exists cert_required boolean not null default false;
alter table public.inspection_orders add column if not exists cert_exception text not null default '' check (char_length(cert_exception) <= 500);

-- Beim Anlegen des Prüfauftrags wird „Zeugnis verlangt“ aus dem Artikelstamm übernommen (nur bei eingeschaltetem Schalter) und danach festgehalten:
-- weder die Oberfläche noch ein späteres Umstellen des Artikels ändern bestehende Aufträge.
create or replace function public.inspection_orders_cert_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_req boolean := false; v_key text;
begin
  if tg_op = 'INSERT' then
    new.cert_exception := '';
    if public.feature_value(new.org_id, 'zeugnis') and new.article_ref is not null then
      v_key := new.article_ref ->> 'productId';
      if v_key is not null then
        select p.cert_required into v_req from public.products p where p.org_id = new.org_id and p.product_key = v_key;
      end if;
    end if;
    new.cert_required := coalesce(v_req, false);
    return new;
  end if;
  if not public.qual_rpc() and (new.cert_required, new.cert_exception) is distinct from (old.cert_required, old.cert_exception) then
    raise exception 'Zeugnispflicht und Ausnahme eines Prüfauftrags ändern sich nur über die Funktionen' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists ac_cert_guard on public.inspection_orders;
create trigger ac_cert_guard before insert or update on public.inspection_orders for each row execute function public.inspection_orders_cert_guard();

-- ---------- 3. Rechenfunktionen (Spiegel von src/lib/certLogic.ts; Vektoren in Y1 und certLogic.test.ts) ----------
-- Zahl aus Text: Dezimalkomma/-punkt, Tausendertrennung, Exponent. null = nicht lesbar.
create or replace function public.cert_parse_number(p_raw text) returns numeric
language plpgsql immutable set search_path = public, pg_temp as $$
declare t text := regexp_replace(coalesce(p_raw, ''), '^\s+|\s+$', '', 'g'); v_sign text := ''; v_exp text := ''; m text[]; v_out text; c text; v_th text; v_cnt int;
begin
  t := replace(t, chr(8722), '-');
  if left(t, 1) = '+' then t := regexp_replace(substr(t, 2), '^\s+', '');
  elsif left(t, 1) = '-' then v_sign := '-'; t := regexp_replace(substr(t, 2), '^\s+', ''); end if;
  m := regexp_match(t, '^(.*?)\s*[eE]([+-]?\d{1,3})$');
  if m is not null then
    t := m[1]; v_exp := 'e' || m[2];
    if abs(m[2]::int) > 60 then return null; end if;
  end if;
  if t ~ '^\d{1,3}( \d{3})+([.,]\d+)?$' then t := replace(t, ' ', ''); end if;
  if t !~ '^\d+([.,]\d+)*$' then return null; end if;
  if t ~ '^\d+$' then
    v_out := t;
  else
    c := (regexp_match(t, '([.,])[^.,]*$'))[1];
    if position('.' in t) > 0 and position(',' in t) > 0 then
      v_th := case when c = '.' then ',' else '.' end;
      if t !~ ('^\d{1,3}(\' || v_th || '\d{3})+\' || c || '\d+$') then return null; end if;
      v_out := replace(replace(t, v_th, ''), c, '.');
    else
      v_cnt := length(t) - length(replace(t, c, ''));
      if v_cnt = 1 then v_out := replace(t, c, '.');
      else
        if t !~ ('^\d{1,3}(\' || c || '\d{3})+$') then return null; end if;
        v_out := replace(t, c, '');
      end if;
    end if;
  end if;
  if length(regexp_replace(v_out, '\D', '', 'g')) > 40 then return null; end if;
  return (v_sign || v_out || v_exp)::numeric;
end $$;

-- Zeugniswert: „12,5“, „< 0,05“, „>= 520“, „520–540“ (Messspanne). ok = false → err sagt warum.
create or replace function public.cert_parse_value(p_raw text, out ok boolean, out cmp text, out lo numeric, out hi numeric, out err text)
language plpgsql immutable set search_path = public, pg_temp as $$
declare t text := regexp_replace(coalesce(p_raw, ''), '^\s+|\s+$', '', 'g'); cm text[]; parts text[]; a numeric; b numeric;
begin
  t := replace(replace(replace(t, chr(8722), '-'), chr(8804), '<='), chr(8805), '>=');
  t := regexp_replace(t, '\s+', ' ', 'g');
  ok := false;
  if t = '' then err := 'Wert fehlt'; return; end if;
  cm := regexp_match(t, '^(<=|>=|<|>|=)\s*(.*)$');
  if cm is not null then cmp := cm[1]; t := cm[2]; else cmp := '='; end if;
  if cm is null and t ~ '^\d+([.,]\d+)?-\d' then err := 'Spanne bitte mit „–“ oder „bis“ schreiben (ein Minus ohne Leerzeichen ist nicht eindeutig)'; return; end if;
  if cm is null then
    parts := regexp_split_to_array(t, '\s*(?:' || chr(8211) || '|' || chr(8212) || '|' || chr(8230) || '|\.\.|\sbis\s|\s-\s)\s*');
  else
    parts := array[t];
  end if;
  if cardinality(parts) = 2 then
    a := public.cert_parse_number(parts[1]); b := public.cert_parse_number(parts[2]);
    if a is null or b is null then err := 'Spanne nicht lesbar'; return; end if;
    if a > b then err := 'Spanne: der erste Wert ist größer als der zweite'; return; end if;
    ok := true; lo := a; hi := b; return;
  elsif cardinality(parts) > 2 then
    err := 'Wert nicht lesbar'; return;
  end if;
  a := public.cert_parse_number(t);
  if a is null then err := 'Wert nicht lesbar (Zahl erwartet)'; return; end if;
  ok := true; lo := a; hi := null;
end $$;

-- Einheit → (Familie, Zehnerpotenz zur Basiseinheit). Quelle der Wahrheit: UNIT_TABLE in src/lib/certLogic.ts (Test vergleicht beide).
create or replace function public.cert_unit_key(p_unit text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select replace(lower(regexp_replace(coalesce(p_unit, ''), '\s+', '', 'g')), chr(956), chr(181))
$$;
create or replace function public.cert_unit_table() returns table (k text, fam text, e integer)
language sql immutable set search_path = public, pg_temp as $$
  select * from (values
    ('mpa', 'festigkeit', 0),
    ('n/mm²', 'festigkeit', 0),
    ('n/mm2', 'festigkeit', 0),
    ('gpa', 'festigkeit', 3),
    ('kpa', 'festigkeit', -3),
    ('pa', 'festigkeit', -6),
    ('bar', 'festigkeit', -1),
    ('mm', 'laenge', 0),
    ('µm', 'laenge', -3),
    ('um', 'laenge', -3),
    ('cm', 'laenge', 1),
    ('m', 'laenge', 3),
    ('g', 'masse', 0),
    ('kg', 'masse', 3),
    ('mg', 'masse', -3),
    ('%', 'anteil', 0),
    ('‰', 'anteil', -1),
    ('ppm', 'anteil', -4),
    ('j', 'energie', 0),
    ('kj', 'energie', 3),
    ('°c', 'temperatur', 0),
    ('hb', 'haerte_hb', 0),
    ('hv', 'haerte_hv', 0),
    ('hrc', 'haerte_hrc', 0),
    ('hrb', 'haerte_hrb', 0)
  ) u (k, fam, e)
$$;
create or replace function public.cert_unit_exp(p_from text, p_to text) returns integer
language plpgsql immutable set search_path = public, pg_temp as $$
declare a text := public.cert_unit_key(p_from); b text := public.cert_unit_key(p_to); fa text; fb text; ea int; eb int;
begin
  if a = b then return 0; end if;
  select u.fam, u.e into fa, ea from public.cert_unit_table() u where u.k = a;
  select u.fam, u.e into fb, eb from public.cert_unit_table() u where u.k = b;
  if fa is null or fb is null or fa <> fb then return null; end if;
  return ea - eb;
end $$;

-- Urteil einer Zeile. Gerechnet wird exakt (numeric), nie gerundet. verdict: io | nio | unklar.
create or replace function public.cert_row_eval(p_kind text, p_unit text, p_min numeric, p_max numeric, p_raw text, p_unit_cert text, p_text_value text, p_text_ok boolean,
  out verdict text, out note text, out cmp text, out lo numeric, out hi numeric, out shift integer, out lo_norm numeric, out hi_norm numeric)
language plpgsql immutable set search_path = public, pg_temp as $$
declare pv record; f numeric; v text := 'io'; w text;
begin
  if p_kind = 'text' then
    if btrim(coalesce(p_text_value, '')) = '' then verdict := 'unklar'; note := 'Angabe des Zeugnisses fehlt';
    elsif p_text_ok is true then verdict := 'io'; note := 'Vom Prüfer als erfüllt bestätigt';
    elsif p_text_ok is false then verdict := 'nio'; note := 'Vom Prüfer als nicht erfüllt bewertet';
    else verdict := 'unklar'; note := 'Entscheidung des Prüfers fehlt'; end if;
    return;
  end if;
  select * into pv from public.cert_parse_value(p_raw);
  if not pv.ok then verdict := 'unklar'; note := pv.err; return; end if;
  cmp := pv.cmp; lo := pv.lo; hi := pv.hi;
  shift := public.cert_unit_exp(p_unit_cert, p_unit);
  if shift is null then
    verdict := 'unklar'; note := 'Einheit „' || coalesce(nullif(btrim(p_unit_cert), ''), '–') || '“ ist nicht in „' || coalesce(nullif(btrim(p_unit), ''), '–') || '“ umrechenbar'; return;
  end if;
  f := ('1e' || shift)::numeric;
  lo_norm := lo * f; hi_norm := hi * f;
  if p_kind in ('max', 'range') then
    if p_max is null then verdict := 'unklar'; note := 'Obergrenze der Vorgabe fehlt'; return; end if;
    w := case when cmp = '=' then (case when coalesce(hi_norm, lo_norm) <= p_max then 'io' else 'nio' end)
              when cmp in ('<', '<=') then (case when lo_norm <= p_max then 'io' else 'unklar' end)
              when cmp = '>' then (case when lo_norm >= p_max then 'nio' else 'unklar' end)
              else (case when lo_norm > p_max then 'nio' else 'unklar' end) end;
    v := case when w = 'nio' or v = 'nio' then 'nio' when w = 'unklar' or v = 'unklar' then 'unklar' else 'io' end;
  end if;
  if p_kind in ('min', 'range') then
    if p_min is null then verdict := 'unklar'; note := 'Untergrenze der Vorgabe fehlt'; return; end if;
    w := case when cmp = '=' then (case when lo_norm >= p_min then 'io' else 'nio' end)
              when cmp in ('>', '>=') then (case when lo_norm >= p_min then 'io' else 'unklar' end)
              when cmp = '<' then (case when lo_norm <= p_min then 'nio' else 'unklar' end)
              else (case when lo_norm < p_min then 'nio' else 'unklar' end) end;
    v := case when w = 'nio' or v = 'nio' then 'nio' when w = 'unklar' or v = 'unklar' then 'unklar' else 'io' end;
  end if;
  verdict := v;
  note := case v when 'io' then '' when 'nio' then 'Außerhalb der Vorgabe' else 'Der Wert („' || cmp || '“) reicht nicht, um die Vorgabe zu belegen' end;
end $$;

-- Vorgabe prüfen (Spiegel specItemsError); null = gültig
create or replace function public.cert_items_error(p_items jsonb) returns text
language plpgsql immutable set search_path = public, pg_temp as $$
declare it jsonb; ids text[] := '{}'; v_id text; v_name text; v_kind text; v_min text; v_max text; n int := 0;
  re constant text := '^-?\d+(\.\d+)?([eE][+-]?\d{1,3})?$';
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then return 'Mindestens ein Kennwert nötig.'; end if;
  if jsonb_array_length(p_items) > 60 then return 'Höchstens 60 Kennwerte je Vorgabe.'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    n := n + 1;
    if jsonb_typeof(it) <> 'object' then return 'Kennwert ' || n || ' ist ungültig.'; end if;
    v_id := it ->> 'id'; v_name := coalesce(it ->> 'name', ''); v_kind := coalesce(it ->> 'kind', ''); v_min := coalesce(it ->> 'min', ''); v_max := coalesce(it ->> 'max', '');
    if coalesce(v_id, '') = '' or char_length(v_id) > 40 or v_id = any (ids) then return 'Kennwert ohne eindeutige Kennung.'; end if;
    ids := ids || v_id;
    if char_length(btrim(v_name)) not between 1 and 100 then return 'Kennwert: Name 1 bis 100 Zeichen.'; end if;
    if char_length(coalesce(it ->> 'unit', '')) > 20 then return '„' || v_name || '“: Einheit höchstens 20 Zeichen.'; end if;
    if v_kind not in ('range', 'min', 'max', 'text') then return '„' || v_name || '“: Art unbekannt.'; end if;
    if v_kind = 'text' then
      if char_length(coalesce(it ->> 'expect', '')) > 300 then return '„' || v_name || '“: Erwartung höchstens 300 Zeichen.'; end if;
      continue;
    end if;
    if v_min <> '' and v_min !~ re then return '„' || v_name || '“: Mindestwert ist keine Zahl.'; end if;
    if v_max <> '' and v_max !~ re then return '„' || v_name || '“: Höchstwert ist keine Zahl.'; end if;
    if v_kind in ('range', 'min') and v_min = '' then return '„' || v_name || '“: Mindestwert fehlt.'; end if;
    if v_kind in ('range', 'max') and v_max = '' then return '„' || v_name || '“: Höchstwert fehlt.'; end if;
    if v_kind = 'min' and v_max <> '' then return '„' || v_name || '“: nur ein Mindestwert erlaubt.'; end if;
    if v_kind = 'max' and v_min <> '' then return '„' || v_name || '“: nur ein Höchstwert erlaubt.'; end if;
    if v_min <> '' and v_max <> '' and v_min::numeric > v_max::numeric then return '„' || v_name || '“: Mindestwert größer als Höchstwert.'; end if;
  end loop;
  return null;
end $$;

-- Gibt es außer mir eine zweite aktive Person (kein Geräte-Konto) mit Freigabe-Recht und Zugriff auf das Prüf-Routing?
create or replace function public.cert_second_person(p_org uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.memberships m
    join public.organizations o on o.id = m.org_id and o.active
    join public.app_areas ar on ar.key = 'pruef'
    where m.org_id = p_org and m.active and m.kind = 'person' and m.level in ('host', 'admin', 'freigabe')
      and m.level = any (ar.levels)
      and (m.areas is null or ar.ignores_restriction or ar.key = any (m.areas) or (ar.implied_by is not null and ar.implied_by = any (m.areas)))
      and m.user_id is distinct from auth.uid())
$$;

-- ---------- 4. Tabellen ----------
create table if not exists public.material_specs (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null,
  spec_key        uuid not null default gen_random_uuid(),
  rev             integer not null default 1 check (rev between 1 and 999),
  title           text not null check (char_length(btrim(title)) between 1 and 200),
  article_ref     jsonb check (article_ref is null or jsonb_typeof(article_ref) = 'object'),
  material        text not null default '' check (char_length(material) <= 200),
  supplier_id     uuid references public.suppliers (id) on delete restrict,
  note            text not null default '' check (char_length(note) <= 1000),
  items           jsonb not null default '[]' check (jsonb_typeof(items) = 'array' and pg_column_size(items) < 60000),
  status          text not null default 'entwurf' check (status in ('entwurf', 'freigegeben', 'ersetzt', 'zurueckgezogen')),
  approved_by     text not null default '',
  approved_at     timestamptz,
  self_approved   boolean not null default false,
  withdraw_reason text not null default '' check (char_length(withdraw_reason) <= 500),
  hash            text check (hash is null or hash ~ '^[0-9a-f]{64}$'),
  release_body    text not null default '',
  created_at      timestamptz not null default now(),
  created_by      text not null default '',
  updated_at      timestamptz not null default now(),
  updated_by      text not null default '',
  unique (org_id, spec_key, rev),
  constraint material_specs_seal_ck check ((status = 'entwurf') = (hash is null))
);
create unique index if not exists material_specs_draft_uq on public.material_specs (org_id, spec_key) where status = 'entwurf';
create unique index if not exists material_specs_live_uq on public.material_specs (org_id, spec_key) where status = 'freigegeben';
create index if not exists material_specs_org_idx on public.material_specs (org_id, status);

create table if not exists public.cert_checks (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null,
  nr              text not null default '',
  supplier_id     uuid not null references public.suppliers (id) on delete restrict,
  supplier_name   text not null default '',
  order_id        uuid references public.inspection_orders (id) on delete restrict,
  article_ref     jsonb check (article_ref is null or jsonb_typeof(article_ref) = 'object'),
  article_text    text not null default '' check (char_length(article_text) <= 200),
  batch           text not null check (char_length(btrim(batch)) between 1 and 60),
  cert_no         text not null check (char_length(btrim(cert_no)) between 1 and 60),
  cert_kind       text not null default '' check (char_length(cert_kind) <= 60),
  cert_date       date not null,
  spec_id         uuid not null references public.material_specs (id) on delete restrict,
  file_key        text not null default '' check (file_key = '' or file_key ~ '^[A-Za-z0-9:_.-]{1,120}$'),
  file_sha256     text not null default '' check (file_sha256 = '' or file_sha256 ~ '^[0-9a-f]{64}$'),
  file_name       text not null default '' check (char_length(file_name) <= 200),
  note            text not null default '' check (char_length(note) <= 1000),
  status          text not null default 'entwurf' check (status in ('entwurf', 'geprueft', 'freigegeben', 'ersetzt', 'ungueltig')),
  verdict         text not null default '' check (verdict in ('', 'io', 'nio', 'sonder')),
  verdict_reason  text not null default '' check (char_length(verdict_reason) <= 500),
  special         boolean not null default false,
  source          text not null default 'manuell' check (source in ('manuell', 'ki')),
  replaces_id     uuid references public.cert_checks (id) on delete restrict,
  replaced_by     uuid references public.cert_checks (id) on delete restrict,
  void_reason     text not null default '' check (char_length(void_reason) <= 500),
  defect_id       uuid references public.defects (id) on delete restrict,
  checked_by      text not null default '',
  checked_at      timestamptz,
  released_by     text not null default '',
  released_at     timestamptz,
  self_released   boolean not null default false,
  hash            text check (hash is null or hash ~ '^[0-9a-f]{64}$'),
  release_body    text not null default '',
  created_at      timestamptz not null default now(),
  created_by      text not null default '',
  updated_at      timestamptz not null default now(),
  updated_by      text not null default '',
  unique (org_id, nr),
  constraint cert_checks_seal_ck check ((status in ('freigegeben', 'ersetzt')) = (hash is not null) or status = 'ungueltig'),
  constraint cert_checks_verdict_ck check ((status in ('freigegeben', 'ersetzt')) = (verdict <> '') or status = 'ungueltig' or (status = 'geprueft' and verdict in ('io', 'nio'))),
  constraint cert_checks_special_ck check (special = (verdict = 'sonder'))
);
create index if not exists cert_checks_org_idx on public.cert_checks (org_id, supplier_id, status);
create index if not exists cert_checks_order_idx on public.cert_checks (order_id) where order_id is not null;
create unique index if not exists cert_checks_dup_uq on public.cert_checks (org_id, supplier_id, lower(btrim(cert_no)), lower(btrim(batch))) where status in ('entwurf', 'geprueft', 'freigegeben') and replaces_id is null;
create unique index if not exists cert_checks_replacement_uq on public.cert_checks (replaces_id) where replaces_id is not null and status in ('entwurf', 'geprueft', 'freigegeben');

create table if not exists public.cert_check_rows (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  check_id     uuid not null references public.cert_checks (id) on delete restrict,
  spec_item_id text not null check (char_length(spec_item_id) between 1 and 40),
  nr           integer not null default 0,
  name         text not null default '',
  kind         text not null default 'range' check (kind in ('range', 'min', 'max', 'text')),
  unit_spec    text not null default '',
  spec_min     numeric,
  spec_max     numeric,
  raw_text     text not null default '' check (char_length(raw_text) <= 60),
  unit_cert    text not null default '' check (char_length(unit_cert) <= 20),
  text_value   text not null default '' check (char_length(text_value) <= 300),
  text_ok      boolean,
  cmp          text check (cmp is null or cmp in ('=', '<', '<=', '>', '>=')),
  lo           numeric,
  hi           numeric,
  shift        integer,
  lo_norm      numeric,
  hi_norm      numeric,
  verdict      text not null default 'unklar' check (verdict in ('io', 'nio', 'unklar')),
  verdict_note text not null default '' check (char_length(verdict_note) <= 300),
  remark       text not null default '' check (char_length(remark) <= 500),
  source       text not null default 'manuell' check (source in ('manuell', 'ki')),
  confirmed    boolean not null default true,
  confidence   numeric check (confidence is null or confidence between 0 and 1),
  source_ref   jsonb check (source_ref is null or jsonb_typeof(source_ref) = 'object'),
  removed      boolean not null default false,
  created_at   timestamptz not null default now(),
  created_by   text not null default '',
  updated_at   timestamptz not null default now(),
  updated_by   text not null default ''
);
create index if not exists cert_check_rows_check_idx on public.cert_check_rows (check_id, nr);
create unique index if not exists cert_check_rows_item_uq on public.cert_check_rows (check_id, spec_item_id) where not removed;

-- Nummer ZP-<Jahr>-NNN (fest, nicht in number_catalog)
create or replace function public.cert_number() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_year int; v_max int;
begin
  v_year := extract(year from public.org_today(new.org_id))::int;
  perform pg_advisory_xact_lock(hashtext('cert_number:' || new.org_id::text || ':' || v_year));
  select coalesce(max((substring(c.nr from '^ZP-\d{4}-(\d{1,9})$'))::int), 0) into v_max from public.cert_checks c where c.org_id = new.org_id and c.nr like 'ZP-' || v_year || '-%';
  new.nr := 'ZP-' || v_year || '-' || lpad((v_max + 1)::text, 3, '0');
  return new;
end $$;
drop trigger if exists aa_number on public.cert_checks;
create trigger aa_number before insert on public.cert_checks for each row execute function public.cert_number();
do $$
declare t text;
begin
  foreach t in array array['material_specs', 'cert_checks', 'cert_check_rows'] loop
    execute format('drop trigger if exists aa_actor on public.%I', t);
    execute format('create trigger aa_actor before insert or update on public.%I for each row execute function public.fach_actor()', t);
  end loop;
end $$;

-- ---------- 5. Regeln: Vorgabe ----------
create or replace function public.material_specs_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_err text;
begin
  if tg_op = 'INSERT' then
    if not public.qual_rpc() then
      new.rev := 1; new.spec_key := gen_random_uuid(); new.status := 'entwurf'; new.approved_by := ''; new.approved_at := null; new.self_approved := false;
      new.withdraw_reason := ''; new.hash := null; new.release_body := '';
    end if;
  else
    if (new.org_id, new.spec_key, new.rev) is distinct from (old.org_id, old.spec_key, old.rev) then
      raise exception 'Firma, Schlüssel und Revision einer Vorgabe sind fest' using errcode = '42501';
    end if;
    if old.status <> 'entwurf' and (new.items, new.title, new.article_ref, new.material, new.supplier_id, new.note, new.hash, new.release_body, new.approved_by, new.approved_at, new.self_approved)
         is distinct from (old.items, old.title, old.article_ref, old.material, old.supplier_id, old.note, old.hash, old.release_body, old.approved_by, old.approved_at, old.self_approved) then
      raise exception 'Eine freigegebene Vorgabe ist unveränderlich – neue Revision anlegen' using errcode = '42501';
    end if;
    if not public.qual_rpc() and (new.status, new.approved_by, new.approved_at, new.self_approved, new.withdraw_reason, new.hash, new.release_body)
         is distinct from (old.status, old.approved_by, old.approved_at, old.self_approved, old.withdraw_reason, old.hash, old.release_body) then
      raise exception 'Status und Siegel einer Vorgabe ändern sich nur über cert_spec_release / cert_spec_withdraw' using errcode = '42501';
    end if;
  end if;
  new.title := btrim(new.title);
  if new.supplier_id is not null and not exists (select 1 from public.suppliers s where s.id = new.supplier_id and s.org_id = new.org_id) then
    raise exception 'Lieferant gehört nicht zu dieser Firma' using errcode = '23503';
  end if;
  if new.status = 'entwurf' and (tg_op = 'INSERT' or new.items is distinct from old.items) then
    v_err := public.cert_items_error(new.items);
    if v_err is not null and (new.items <> '[]'::jsonb or tg_op = 'UPDATE') then raise exception '%', v_err using errcode = '23514'; end if;
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.material_specs;
create trigger ab_guard before insert or update on public.material_specs for each row execute function public.material_specs_guard();

-- ---------- 6. Regeln: Zeugnis-Kopf ----------
create or replace function public.cert_checks_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.material_specs; o public.inspection_orders; p public.cert_checks; v_n int;
  v_free text[] := array['status', 'verdict', 'replaced_by', 'void_reason', 'updated_at', 'updated_by'];
begin
  if tg_op = 'INSERT' then
    if not public.qual_rpc() then
      new.status := 'entwurf'; new.verdict := ''; new.verdict_reason := ''; new.special := false; new.source := 'manuell'; new.replaced_by := null; new.void_reason := '';
      new.defect_id := null; new.checked_by := ''; new.checked_at := null; new.released_by := ''; new.released_at := null; new.self_released := false; new.hash := null; new.release_body := '';
    end if;
  else
    if (new.org_id, new.nr, new.replaces_id, new.source) is distinct from (old.org_id, old.nr, old.replaces_id, old.source) then
      raise exception 'Firma, Nummer, Vorgänger und Herkunft eines Zeugnisses sind fest' using errcode = '42501';
    end if;
    if old.status in ('ersetzt', 'ungueltig') then raise exception 'Das Zeugnis ist % – nicht mehr änderbar', case old.status when 'ersetzt' then 'ersetzt' else 'ungültig' end using errcode = '42501'; end if;
    if old.status = 'freigegeben' and (to_jsonb(new) - v_free) is distinct from (to_jsonb(old) - v_free) then
      raise exception 'Ein freigegebenes Zeugnis ist unveränderlich (nur ersetzen oder ungültig setzen)' using errcode = '42501';
    end if;
    if not public.qual_rpc() then
      if (new.status, new.verdict, new.verdict_reason, new.special, new.replaced_by, new.void_reason, new.defect_id, new.checked_by, new.checked_at, new.released_by, new.released_at, new.self_released, new.hash, new.release_body)
           is distinct from (old.status, old.verdict, old.verdict_reason, old.special, old.replaced_by, old.void_reason, old.defect_id, old.checked_by, old.checked_at, old.released_by, old.released_at, old.self_released, old.hash, old.release_body) then
        raise exception 'Status, Urteil und Siegel eines Zeugnisses ändern sich nur über die Funktionen cert_check_*' using errcode = '42501';
      end if;
      if old.status <> 'entwurf' then raise exception 'Das Zeugnis ist nicht mehr im Entwurf – zuerst zurückgeben' using errcode = '42501'; end if;
    end if;
  end if;
  new.batch := btrim(new.batch); new.cert_no := btrim(new.cert_no);
  if new.cert_date > public.org_today(new.org_id) + 1 then raise exception 'Das Zeugnisdatum liegt in der Zukunft' using errcode = '23514'; end if;
  if tg_op = 'INSERT' or new.supplier_id is distinct from old.supplier_id then
    select s0.name into new.supplier_name from public.suppliers s0 where s0.id = new.supplier_id and s0.org_id = new.org_id and s0.active;
    if new.supplier_name is null then raise exception 'Lieferant gehört nicht zu dieser Firma oder ist stillgelegt' using errcode = '23503'; end if;
  end if;
  select * into s from public.material_specs where id = new.spec_id;
  if s.id is null or s.org_id <> new.org_id then raise exception 'Vorgabe gehört nicht zu dieser Firma' using errcode = '23503'; end if;
  if (tg_op = 'INSERT' or new.spec_id is distinct from old.spec_id) and s.status <> 'freigegeben' then
    raise exception 'Es kann nur eine freigegebene Vorgabe gewählt werden' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and new.spec_id is distinct from old.spec_id and exists (select 1 from public.cert_check_rows r where r.check_id = new.id and not r.removed) then
    raise exception 'Die Vorgabe lässt sich nicht mehr wechseln, sobald Werte erfasst sind' using errcode = '23514';
  end if;
  if s.supplier_id is not null and s.supplier_id <> new.supplier_id then raise exception 'Die Vorgabe gilt für einen anderen Lieferanten' using errcode = '23514'; end if;
  if s.article_ref is not null and (s.article_ref ->> 'productId') is distinct from (new.article_ref ->> 'productId') then
    raise exception 'Die Vorgabe gilt für einen anderen Artikel' using errcode = '23514';
  end if;
  if new.order_id is not null then
    select * into o from public.inspection_orders where id = new.order_id;
    if o.id is null or o.org_id <> new.org_id then raise exception 'Prüfauftrag gehört nicht zu dieser Firma' using errcode = '23503'; end if;
    if o.supplier_id is not null and o.supplier_id <> new.supplier_id then raise exception 'Der Prüfauftrag gehört zu einem anderen Lieferanten' using errcode = '23514'; end if;
  end if;
  if tg_op = 'INSERT' and new.replaces_id is not null then
    select * into p from public.cert_checks where id = new.replaces_id;
    if p.id is null or p.org_id <> new.org_id then raise exception 'Das ersetzte Zeugnis gibt es nicht' using errcode = '23503'; end if;
    if p.status <> 'freigegeben' then raise exception 'Ersetzt werden kann nur ein freigegebenes Zeugnis' using errcode = '23514'; end if;
    if p.supplier_id <> new.supplier_id then raise exception 'Ein Ersatzzeugnis gehört zum selben Lieferanten' using errcode = '23514'; end if;
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.cert_checks;
create trigger ab_guard before insert or update on public.cert_checks for each row execute function public.cert_checks_guard();

-- ---------- 7. Regeln: Zeilen (Server rechnet, nicht der Client) ----------
create or replace function public.cert_check_rows_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.cert_checks; s public.material_specs; it jsonb; ord int; e record;
begin
  select * into c from public.cert_checks where id = new.check_id;
  if c.id is null or c.org_id <> new.org_id then raise exception 'Zeugnis gehört nicht zu dieser Firma' using errcode = '23503'; end if;
  if tg_op = 'UPDATE' and (new.check_id, new.spec_item_id, new.org_id) is distinct from (old.check_id, old.spec_item_id, old.org_id) then
    raise exception 'Zeugnis und Kennwert einer Zeile sind fest' using errcode = '42501';
  end if;
  if not public.qual_rpc() and c.status <> 'entwurf' then raise exception 'Das Zeugnis ist nicht im Entwurf – die Werte sind gesperrt' using errcode = '42501'; end if;
  if tg_op = 'UPDATE' and old.removed and not public.qual_rpc() then raise exception 'Entfernte Zeilen sind gesperrt (neu anlegen)' using errcode = '42501'; end if;
  select * into s from public.material_specs where id = c.spec_id;
  select x.value, x.ord::int into it, ord from jsonb_array_elements(s.items) with ordinality as x(value, ord) where x.value ->> 'id' = new.spec_item_id;
  if it is null then raise exception 'Kennwert % gehört nicht zur Vorgabe', new.spec_item_id using errcode = '23503'; end if;
  -- Herkunft: in Paket 3.2 nur manuell; die Felder bleiben für 4.2 (Auslesen als prüfbarer Entwurf) vorbereitet
  if new.source <> 'manuell' or new.confirmed is not true or new.confidence is not null or new.source_ref is not null then
    raise exception 'Zeilen entstehen in diesem Paket nur durch manuelle Erfassung' using errcode = '42501';
  end if;
  new.nr := ord; new.name := it ->> 'name'; new.kind := it ->> 'kind'; new.unit_spec := coalesce(it ->> 'unit', '');
  new.spec_min := nullif(it ->> 'min', '')::numeric; new.spec_max := nullif(it ->> 'max', '')::numeric;
  new.raw_text := btrim(new.raw_text); new.unit_cert := btrim(new.unit_cert); new.text_value := btrim(new.text_value);
  if new.kind = 'text' then new.raw_text := ''; new.unit_cert := ''; else new.text_value := ''; new.text_ok := null; end if;
  select * into e from public.cert_row_eval(new.kind, new.unit_spec, new.spec_min, new.spec_max, new.raw_text, new.unit_cert, new.text_value, new.text_ok);
  new.cmp := e.cmp; new.lo := e.lo; new.hi := e.hi; new.shift := e.shift; new.lo_norm := e.lo_norm; new.hi_norm := e.hi_norm;
  new.verdict := e.verdict; new.verdict_note := left(coalesce(e.note, ''), 300);
  return new;
end $$;
drop trigger if exists ab_guard on public.cert_check_rows;
create trigger ab_guard before insert or update on public.cert_check_rows for each row execute function public.cert_check_rows_guard();

-- Audit-Trail
drop trigger if exists zz_audit on public.material_specs;
create trigger zz_audit after insert or update on public.material_specs for each row execute function public.audit_row('zeugnis_vorgabe', 'title');
drop trigger if exists zz_audit on public.cert_checks;
create trigger zz_audit after insert or update on public.cert_checks for each row execute function public.audit_row('zeugnis', 'nr');
drop trigger if exists zz_audit on public.cert_check_rows;
create trigger zz_audit after insert or update on public.cert_check_rows for each row execute function public.audit_row('zeugnis_zeile', 'name');

-- ---------- 8. Funktionen: Vorgabe ----------
create or replace function public.cert_spec_body(p_spec uuid, p_by text, p_at timestamptz, p_self boolean) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('key', s.spec_key, 'rev', s.rev, 'title', s.title, 'material', s.material, 'supplier', s.supplier_id, 'article', s.article_ref, 'note', s.note,
    'items', s.items, 'by', p_by, 'at', to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), 'self', p_self)::text
  from public.material_specs s where s.id = p_spec
$$;

create or replace function public.cert_spec_release(p_spec uuid) returns public.material_specs
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.material_specs; v_by text; v_at timestamptz := now(); v_self boolean; v_body text; v_err text; v_prev text;
begin
  select * into s from public.material_specs where id = p_spec for update;
  if s.id is null or not public.can_approve(s.org_id) then raise exception 'Vorgaben freigeben darf nur, wer das Freigabe-Recht hat' using errcode = '42501'; end if;
  if s.status <> 'entwurf' then raise exception 'Nur ein Entwurf kann freigegeben werden' using errcode = '23514'; end if;
  v_err := public.cert_items_error(s.items);
  if v_err is not null then raise exception '%', v_err using errcode = '23514'; end if;
  v_by := public.actor_name(s.org_id);
  v_self := public.audit_person_key(v_by) <> '' and public.audit_person_key(v_by) = public.audit_person_key(s.created_by);
  if v_self and public.cert_second_person(s.org_id) then
    raise exception 'Vier-Augen-Prinzip: Diese Vorgabe hat eine andere Person mit Freigabe-Recht zu prüfen und freizugeben' using errcode = '42501';
  end if;
  v_body := public.cert_spec_body(s.id, v_by, v_at, v_self);
  v_prev := public.qual_begin();
  update public.material_specs set status = 'ersetzt' where org_id = s.org_id and spec_key = s.spec_key and status = 'freigegeben';
  update public.material_specs set status = 'freigegeben', approved_by = v_by, approved_at = v_at, self_approved = v_self, release_body = v_body, hash = public.sha256_hex(v_body)
   where id = s.id returning * into s;
  perform public.qual_end(v_prev);
  perform public.audit_append(s.org_id, null, 'zeugnis_vorgabe', s.id::text, s.title, 'status', jsonb_build_object('status', jsonb_build_object('new', 'freigegeben'), 'rev', jsonb_build_object('new', s.rev)),
    'Vorgabe „' || s.title || '“ Rev. ' || s.rev || ' freigegeben' || case when v_self then ' (Selbstfreigabe: keine zweite Person mit Freigabe-Recht)' else '' end || ' · SHA-256 ' || left(s.hash, 16) || '…');
  return s;
end $$;

create or replace function public.cert_spec_revise(p_spec uuid) returns public.material_specs
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.material_specs; n public.material_specs; v_prev text;
begin
  select * into s from public.material_specs where id = p_spec for update;
  if s.id is null or not public.can_edit(s.org_id) then raise exception 'Neue Revision anlegen ab Bearbeiter' using errcode = '42501'; end if;
  if s.status not in ('freigegeben', 'ersetzt', 'zurueckgezogen') then raise exception 'Revision nur von einer freigegebenen Vorgabe aus' using errcode = '23514'; end if;
  if exists (select 1 from public.material_specs x where x.org_id = s.org_id and x.spec_key = s.spec_key and x.status = 'entwurf') then raise exception 'Es gibt schon einen Entwurf dieser Vorgabe' using errcode = '23505'; end if;
  if s.rev < (select max(x.rev) from public.material_specs x where x.org_id = s.org_id and x.spec_key = s.spec_key) then raise exception 'Revision nur von der neuesten Fassung aus' using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  insert into public.material_specs (org_id, spec_key, rev, title, article_ref, material, supplier_id, note, items)
    values (s.org_id, s.spec_key, s.rev + 1, s.title, s.article_ref, s.material, s.supplier_id, s.note, s.items) returning * into n;
  perform public.qual_end(v_prev);
  return n;
end $$;

create or replace function public.cert_spec_withdraw(p_spec uuid, p_reason text) returns public.material_specs
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.material_specs; v_prev text;
begin
  select * into s from public.material_specs where id = p_spec for update;
  if s.id is null or not public.can_approve(s.org_id) then raise exception 'Vorgaben zurückziehen darf nur, wer das Freigabe-Recht hat' using errcode = '42501'; end if;
  if s.status <> 'freigegeben' then raise exception 'Nur die gültige Fassung kann zurückgezogen werden' using errcode = '23514'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 15 then raise exception 'Zurückziehen: Begründung mit mindestens 15 Zeichen nötig' using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  update public.material_specs set status = 'zurueckgezogen', withdraw_reason = left(btrim(p_reason), 500) where id = s.id returning * into s;
  perform public.qual_end(v_prev);
  perform public.audit_append(s.org_id, null, 'zeugnis_vorgabe', s.id::text, s.title, 'status', jsonb_build_object('status', jsonb_build_object('new', 'zurueckgezogen')),
    'Vorgabe „' || s.title || '“ Rev. ' || s.rev || ' zurückgezogen: ' || left(btrim(p_reason), 300));
  return s;
end $$;

-- ---------- 9. Funktionen: Zeugnis ----------
-- Siegelinhalt (deterministisch: jsonb). Zeigt Umrechnung (shift) und die umgerechneten Werte je Zeile.
create or replace function public.cert_check_body(p_check uuid, p_verdict text, p_by text, p_at timestamptz, p_reason text, p_self boolean) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'nr', c.nr, 'supplier', jsonb_build_object('id', c.supplier_id, 'name', c.supplier_name), 'order', c.order_id, 'article', c.article_ref, 'articleText', c.article_text,
    'batch', c.batch, 'certNo', c.cert_no, 'certKind', c.cert_kind, 'certDate', to_char(c.cert_date, 'YYYY-MM-DD'),
    'file', jsonb_build_object('key', c.file_key, 'sha256', c.file_sha256, 'name', c.file_name),
    'spec', jsonb_build_object('id', s.id, 'key', s.spec_key, 'rev', s.rev, 'title', s.title, 'hash', s.hash),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('item', r.spec_item_id, 'nr', r.nr, 'name', r.name, 'kind', r.kind, 'unit', r.unit_spec, 'min', r.spec_min, 'max', r.spec_max,
        'raw', r.raw_text, 'unitCert', r.unit_cert, 'textValue', r.text_value, 'textOk', r.text_ok, 'cmp', r.cmp, 'lo', r.lo, 'hi', r.hi, 'shift', r.shift, 'loNorm', r.lo_norm, 'hiNorm', r.hi_norm,
        'verdict', r.verdict, 'remark', r.remark) order by r.nr, r.id) from public.cert_check_rows r where r.check_id = c.id and not r.removed), '[]'),
    'replaces', case when c.replaces_id is null then null else (select jsonb_build_object('id', p.id, 'nr', p.nr, 'hash', p.hash) from public.cert_checks p where p.id = c.replaces_id) end,
    'verdict', p_verdict, 'reason', coalesce(p_reason, ''), 'by', p_by, 'at', to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), 'selfReleased', p_self)::text
  from public.cert_checks c join public.material_specs s on s.id = c.spec_id where c.id = p_check
$$;

-- Server-Rechnung aller aktiven Zeilen: Gesamturteil und Zahl der abweichenden gespeicherten Zeilen (Schutz gegen Manipulation)
create or replace function public.cert_check_calc(p_check uuid, out verdict text, out unclear text, out tampered integer, out missing integer)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare c public.cert_checks; s public.material_specs; it jsonb; r public.cert_check_rows; e record; v_any_nio boolean := false; v_names text[] := '{}'; n_items int;
begin
  select * into c from public.cert_checks where id = p_check;
  select * into s from public.material_specs where id = c.spec_id;
  tampered := 0; missing := 0;
  n_items := jsonb_array_length(s.items);
  for it in select * from jsonb_array_elements(s.items) loop
    select * into r from public.cert_check_rows x where x.check_id = c.id and x.spec_item_id = it ->> 'id' and not x.removed;
    if r.id is null then missing := missing + 1; v_names := v_names || (it ->> 'name'); continue; end if;
    select * into e from public.cert_row_eval(it ->> 'kind', coalesce(it ->> 'unit', ''), nullif(it ->> 'min', '')::numeric, nullif(it ->> 'max', '')::numeric, r.raw_text, r.unit_cert, r.text_value, r.text_ok);
    if (e.verdict, e.cmp, e.lo, e.hi, e.shift, e.lo_norm, e.hi_norm) is distinct from (r.verdict, r.cmp, r.lo, r.hi, r.shift, r.lo_norm, r.hi_norm) then tampered := tampered + 1; end if;
    if e.verdict = 'nio' then v_any_nio := true; elsif e.verdict = 'unklar' then v_names := v_names || (it ->> 'name'); end if;
  end loop;
  unclear := array_to_string(v_names, ', ');
  verdict := case when n_items = 0 then 'unklar' when v_any_nio then 'nio' when cardinality(v_names) > 0 then 'unklar' else 'io' end;
end $$;

create or replace function public.cert_file_ok(p_org uuid, p_key text, p_sha text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select p_key <> '' and p_sha <> '' and exists (select 1 from public.file_objects f where f.org_id = p_org and f.file_key = p_key and f.sha256 = p_sha)
$$;

create or replace function public.cert_check_submit(p_check uuid) returns public.cert_checks
language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.cert_checks; k record; v_prev text;
begin
  select * into c from public.cert_checks where id = p_check for update;
  if c.id is null or not public.can_edit(c.org_id) then raise exception 'Zeugnis prüfen ab Bearbeiter' using errcode = '42501'; end if;
  if c.status <> 'entwurf' then raise exception 'Nur ein Entwurf kann zur Prüfung eingereicht werden' using errcode = '23514'; end if;
  if not public.cert_file_ok(c.org_id, c.file_key, c.file_sha256) then raise exception 'Das Zeugnis-PDF fehlt oder liegt nicht im Speicher' using errcode = '23514'; end if;
  select * into k from public.cert_check_calc(c.id);
  if k.tampered > 0 then raise exception 'Gespeicherte Zeilen passen nicht zur Server-Rechnung – bitte Werte neu speichern' using errcode = '23514'; end if;
  if k.missing > 0 then raise exception 'Es fehlen Werte zu: %', k.unclear using errcode = '23514'; end if;
  if k.verdict = 'unklar' then raise exception 'Noch unklar (bitte klären): %', k.unclear using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  update public.cert_checks set status = 'geprueft', verdict = k.verdict, checked_by = public.actor_name(c.org_id), checked_at = now() where id = c.id returning * into c;
  perform public.qual_end(v_prev);
  perform public.audit_append(c.org_id, null, 'zeugnis', c.id::text, c.nr, 'status', jsonb_build_object('status', jsonb_build_object('new', 'geprueft'), 'verdict', jsonb_build_object('new', c.verdict)),
    'Zeugnis ' || c.nr || ' geprüft: ' || case c.verdict when 'io' then 'i.O.' else 'n.i.O.' end);
  return c;
end $$;

create or replace function public.cert_check_return(p_check uuid, p_reason text) returns public.cert_checks
language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.cert_checks; v_prev text;
begin
  select * into c from public.cert_checks where id = p_check for update;
  if c.id is null or not public.can_edit(c.org_id) then raise exception 'Zeugnis zurückgeben ab Bearbeiter' using errcode = '42501'; end if;
  if c.status <> 'geprueft' then raise exception 'Nur ein geprüftes Zeugnis kann zurückgegeben werden' using errcode = '23514'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Bitte einen Grund angeben (mind. 5 Zeichen)' using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  update public.cert_checks set status = 'entwurf', verdict = '', checked_by = '', checked_at = null where id = c.id returning * into c;
  perform public.qual_end(v_prev);
  perform public.audit_append(c.org_id, null, 'zeugnis', c.id::text, c.nr, 'status', jsonb_build_object('status', jsonb_build_object('new', 'entwurf')), 'Zeugnis ' || c.nr || ' zurück in den Entwurf: ' || left(btrim(p_reason), 300));
  return c;
end $$;

-- Freigabe/Siegel. Gesamturteil rechnet der Server. n.i.O. bleibt n.i.O. (legt/verknüpft die gesperrte Fehlermeldung) – oder wird mit p_special = true
-- und Begründung (mind. 15 Zeichen, Freigabe-Recht) bewusst als Sonderfreigabe freigegeben.
create or replace function public.cert_check_release(p_check uuid, p_special boolean default false, p_reason text default '') returns public.cert_checks
language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.cert_checks; s public.material_specs; o public.inspection_orders; pr public.cert_checks; k record; v_by text; v_at timestamptz := now(); v_self boolean;
  v_verdict text; v_reason text := btrim(coalesce(p_reason, '')); v_body text; v_prev text; v_def uuid; v_art text;
begin
  select * into c from public.cert_checks where id = p_check for update;
  if c.id is null or not public.can_approve(c.org_id) then raise exception 'Zeugnisse freigeben darf nur, wer das Freigabe-Recht hat' using errcode = '42501'; end if;
  if c.status <> 'geprueft' then raise exception 'Freigegeben wird ein geprüftes Zeugnis' using errcode = '23514'; end if;
  select * into s from public.material_specs where id = c.spec_id;
  if s.status = 'zurueckgezogen' then raise exception 'Die Vorgabe wurde zurückgezogen – Zeugnis kann nicht freigegeben werden' using errcode = '23514'; end if;
  if not public.cert_file_ok(c.org_id, c.file_key, c.file_sha256) then raise exception 'Das Zeugnis-PDF fehlt oder liegt nicht im Speicher' using errcode = '23514'; end if;
  select * into k from public.cert_check_calc(c.id);
  if k.tampered > 0 then raise exception 'Gespeicherte Zeilen passen nicht zur Server-Rechnung – Freigabe abgelehnt' using errcode = '23514'; end if;
  if k.missing > 0 or k.verdict = 'unklar' then raise exception 'Noch unklar (bitte klären): %', k.unclear using errcode = '23514'; end if;
  if k.verdict = 'io' and coalesce(p_special, false) then raise exception 'Sonderfreigabe gibt es nur bei einem n.i.O.-Zeugnis' using errcode = '23514'; end if;
  if k.verdict = 'nio' and coalesce(p_special, false) and char_length(v_reason) < 15 then raise exception 'Sonderfreigabe: Begründung mit mindestens 15 Zeichen nötig' using errcode = '23514'; end if;
  v_verdict := case when k.verdict = 'nio' and coalesce(p_special, false) then 'sonder' else k.verdict end;
  v_by := public.actor_name(c.org_id);
  v_self := public.audit_person_key(v_by) <> '' and public.audit_person_key(v_by) in (public.audit_person_key(c.created_by), public.audit_person_key(c.checked_by));
  if v_self and public.cert_second_person(c.org_id) then
    raise exception 'Vier-Augen-Prinzip: Dieses Zeugnis hat eine andere Person mit Freigabe-Recht freizugeben' using errcode = '42501';
  end if;
  if c.replaces_id is not null then
    select * into pr from public.cert_checks where id = c.replaces_id for update;
    if pr.status <> 'freigegeben' then raise exception 'Das ersetzte Zeugnis ist nicht mehr freigegeben (%): Ersatz kann nicht freigegeben werden', pr.status using errcode = '23514'; end if;
  end if;
  v_prev := public.qual_begin();
  -- n.i.O. (nicht als Sonderfreigabe): gesperrte Fehlermeldung – bestehende am Prüfauftrag oder am Vorgänger wird verknüpft, nie verdoppelt
  if v_verdict = 'nio' then
    if c.order_id is not null then
      select * into o from public.inspection_orders where id = c.order_id;
      if coalesce(o.defect_id, '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        select d.id into v_def from public.defects d where d.id = o.defect_id::uuid and d.org_id = c.org_id;
      end if;
    end if;
    if v_def is null and pr.id is not null then v_def := pr.defect_id; end if;
    if v_def is null then
      v_art := coalesce(nullif(btrim(c.article_text), ''), 'Zeugnis ' || c.cert_no);
      insert into public.defects (org_id, article, article_ref, batch, error_type, location, blocked, description, origin, supplier, supplier_id)
        values (c.org_id, v_art, c.article_ref, c.batch, 'Zeugnis n.i.O.', 'Wareneingang', true,
                'Zeugnisprüfung ' || c.nr || ' (Zeugnis ' || c.cert_no || ', Lieferant ' || c.supplier_name || ') ergibt n.i.O. Abweichend: '
                  || coalesce((select string_agg(r.name, ', ' order by r.nr) from public.cert_check_rows r where r.check_id = c.id and not r.removed and r.verdict = 'nio'), '–') || '.',
                'intern', c.supplier_name, c.supplier_id)
        returning id into v_def;
    end if;
    if c.order_id is not null and coalesce(o.defect_id, '') = '' then
      update public.inspection_orders set defect_id = v_def::text where id = c.order_id;
    end if;
  end if;
  v_body := public.cert_check_body(c.id, v_verdict, v_by, v_at, v_reason, v_self);
  update public.cert_checks set status = 'freigegeben', verdict = v_verdict, special = (v_verdict = 'sonder'), verdict_reason = left(v_reason, 500), released_by = v_by, released_at = v_at,
         self_released = v_self, defect_id = v_def, release_body = v_body, hash = public.sha256_hex(v_body) where id = c.id returning * into c;
  if pr.id is not null then
    update public.cert_checks set status = 'ersetzt', replaced_by = c.id where id = pr.id;
    perform public.audit_append(pr.org_id, null, 'zeugnis', pr.id::text, pr.nr, 'status', jsonb_build_object('status', jsonb_build_object('old', 'freigegeben', 'new', 'ersetzt'), 'replaced_by', jsonb_build_object('new', c.id)),
      'Zeugnis ' || pr.nr || ' ersetzt durch ' || c.nr || ' (Siegel unverändert)' || case when pr.defect_id is not null then ' – die zugehörige Fehlermeldung bleibt bestehen und wird nicht still geschlossen' else '' end);
  end if;
  perform public.qual_end(v_prev);
  perform public.audit_append(c.org_id, null, 'zeugnis', c.id::text, c.nr, 'status', jsonb_build_object('status', jsonb_build_object('new', 'freigegeben'), 'verdict', jsonb_build_object('new', c.verdict), 'hash', jsonb_build_object('new', c.hash)),
    'Zeugnis ' || c.nr || ' freigegeben: ' || case c.verdict when 'io' then 'i.O.' when 'nio' then 'n.i.O. (Fehlermeldung gesperrt angelegt bzw. verknüpft)' else 'Sonderfreigabe – ' || left(v_reason, 200) end
      || case when v_self then ' (Selbstfreigabe: keine zweite Person mit Freigabe-Recht)' else '' end || ' · SHA-256 ' || left(c.hash, 16) || '…');
  return c;
end $$;

create or replace function public.cert_check_void(p_check uuid, p_reason text) returns public.cert_checks
language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.cert_checks; v_prev text; v_reason text := btrim(coalesce(p_reason, ''));
begin
  select * into c from public.cert_checks where id = p_check for update;
  if c.id is null then raise exception 'Zeugnis nicht gefunden' using errcode = '42501'; end if;
  if c.status in ('entwurf', 'geprueft') then
    if not public.can_edit(c.org_id) then raise exception 'Entwurf verwerfen ab Bearbeiter' using errcode = '42501'; end if;
    if char_length(v_reason) < 5 then raise exception 'Bitte einen Grund angeben (mind. 5 Zeichen)' using errcode = '23514'; end if;
  elsif c.status = 'freigegeben' then
    if not public.can_approve(c.org_id) then raise exception 'Ein freigegebenes Zeugnis ungültig setzen darf nur, wer das Freigabe-Recht hat' using errcode = '42501'; end if;
    if char_length(v_reason) < 15 then raise exception 'Ungültig setzen: Begründung mit mindestens 15 Zeichen nötig' using errcode = '23514'; end if;
  else
    raise exception 'Das Zeugnis ist bereits % ', c.status using errcode = '23514';
  end if;
  v_prev := public.qual_begin();
  update public.cert_checks set status = 'ungueltig', void_reason = left(v_reason, 500) where id = c.id returning * into c;
  perform public.qual_end(v_prev);
  perform public.audit_append(c.org_id, null, 'zeugnis', c.id::text, c.nr, 'status', jsonb_build_object('status', jsonb_build_object('new', 'ungueltig'), 'void_reason', jsonb_build_object('new', left(v_reason, 300))),
    'Zeugnis ' || c.nr || ' ungültig gesetzt: ' || left(v_reason, 300) || case when c.hash is not null then ' (Siegel bleibt im Audit-Trail)' else '' end);
  return c;
end $$;

-- Prüfung der Siegel: gespeicherter Hash und neu aufgebauter Siegelinhalt müssen übereinstimmen
create or replace function public.cert_check_verify(p_org uuid) returns table (id uuid, nr text, ok boolean)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.is_member(p_org) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  return query
    select c.id, c.nr,
           c.hash = public.sha256_hex(c.release_body)
           and c.release_body = public.cert_check_body(c.id, c.verdict, c.released_by, c.released_at, c.verdict_reason, c.self_released)
    from public.cert_checks c where c.org_id = p_org and c.hash is not null order by c.nr;
end $$;

-- Abschluss-Sperre des Prüfauftrags: nur bei eingeschaltetem Schalter UND wenn dieser Auftrag ein Zeugnis verlangt.
-- Liefert die Ausnahme-Begründung (oder ''), wirft sonst einen Fehler. Alt-Aufträge (cert_required = false) sind nie betroffen.
create or replace function public.cert_order_gate(p_order public.inspection_orders, p_data jsonb) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_reason text := btrim(coalesce(p_data ->> 'certException', ''));
begin
  if not p_order.cert_required or not public.feature_value(p_order.org_id, 'zeugnis') then return ''; end if;
  if exists (select 1 from public.cert_checks c where c.order_id = p_order.id and c.status = 'freigegeben' and c.verdict in ('io', 'sonder')) then return ''; end if;
  if v_reason = '' then
    raise exception 'Für diesen Prüfauftrag wird ein freigegebenes Zeugnis (i.O. oder Sonderfreigabe) verlangt – oder eine Ausnahme mit Begründung durch die QM-Leitung' using errcode = '23514';
  end if;
  if not public.can_approve(p_order.org_id) then raise exception 'Eine Ausnahme von der Zeugnispflicht erteilt nur, wer das Freigabe-Recht hat' using errcode = '42501'; end if;
  if char_length(v_reason) < 15 then raise exception 'Ausnahme von der Zeugnispflicht: Begründung mit mindestens 15 Zeichen nötig' using errcode = '23514'; end if;
  update public.inspection_orders set cert_exception = left(v_reason, 500) where id = p_order.id;
  perform public.audit_append(p_order.org_id, null, 'pruef', p_order.id::text, p_order.nr, 'update', jsonb_build_object('cert_exception', jsonb_build_object('new', left(v_reason, 300))),
    'Ausnahme von der Zeugnispflicht: ' || left(v_reason, 300));
  return v_reason;
end $$;

-- ---------- 10. order_advance mit Zeugnis-Sperre ----------
create or replace function public.order_advance(p_order uuid, p_action text, p_data jsonb default '{}')
returns public.inspection_orders language plpgsql security definer set search_path = public, pg_temp as $$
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
      if v_res in ('io', 'sonder') then perform public.cert_order_gate(o, v_d); end if;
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
      perform public.cert_order_gate(o, v_d);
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

-- ---------- 11. RLS, Löschsperre, Rechte ----------
alter table public.material_specs enable row level security;
alter table public.cert_checks enable row level security;
alter table public.cert_check_rows enable row level security;
drop policy if exists p_select on public.material_specs;
create policy p_select on public.material_specs for select using (public.is_member(org_id));
drop policy if exists p_insert on public.material_specs;
create policy p_insert on public.material_specs for insert with check (public.can_edit(org_id));
drop policy if exists p_update on public.material_specs;
create policy p_update on public.material_specs for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));
drop policy if exists p_select on public.cert_checks;
create policy p_select on public.cert_checks for select using (public.is_member(org_id));
drop policy if exists p_insert on public.cert_checks;
create policy p_insert on public.cert_checks for insert with check (public.can_report(org_id));
drop policy if exists p_update on public.cert_checks;
create policy p_update on public.cert_checks for update using (public.can_report(org_id)) with check (public.can_report(org_id));
drop policy if exists p_select on public.cert_check_rows;
create policy p_select on public.cert_check_rows for select using (public.is_member(org_id));
drop policy if exists p_insert on public.cert_check_rows;
create policy p_insert on public.cert_check_rows for insert with check (public.can_report(org_id));
drop policy if exists p_update on public.cert_check_rows;
create policy p_update on public.cert_check_rows for update using (public.can_report(org_id)) with check (public.can_report(org_id));

do $$
declare t text;
begin
  foreach t in array array['material_specs', 'cert_checks', 'cert_check_rows'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_no_delete', t);
    execute format('create trigger %I before delete on public.%I for each row execute function public.no_delete()', t || '_no_delete', t);
    perform public.core_harden(('public.' || t)::regclass);
  end loop;
end $$;

do $$
declare f text;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.material_specs, public.cert_checks, public.cert_check_rows from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on public.material_specs, public.cert_checks, public.cert_check_rows from authenticated;
    grant select on public.material_specs, public.cert_checks, public.cert_check_rows to authenticated;
    -- Status, Urteil, Siegel, Herkunft und alles Berechnete sind nicht direkt schreibbar (nur über die Funktionen bzw. den Guard)
    grant insert (id, org_id, title, article_ref, material, supplier_id, note, items) on public.material_specs to authenticated;
    grant update (title, article_ref, material, supplier_id, note, items) on public.material_specs to authenticated;
    grant insert (id, org_id, supplier_id, order_id, article_ref, article_text, batch, cert_no, cert_kind, cert_date, spec_id, file_key, file_sha256, file_name, note, replaces_id) on public.cert_checks to authenticated;
    grant update (supplier_id, order_id, article_ref, article_text, batch, cert_no, cert_kind, cert_date, spec_id, file_key, file_sha256, file_name, note) on public.cert_checks to authenticated;
    grant insert (id, org_id, check_id, spec_item_id, raw_text, unit_cert, text_value, text_ok, remark, removed) on public.cert_check_rows to authenticated;
    grant update (raw_text, unit_cert, text_value, text_ok, remark, removed) on public.cert_check_rows to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke all on public.material_specs, public.cert_checks, public.cert_check_rows from service_role;
    grant select on public.material_specs, public.cert_checks, public.cert_check_rows to service_role;
  end if;
  -- Trigger-, Rechen- und Siegelhilfen: nicht direkt aufrufbar
  foreach f in array array['public.inspection_orders_cert_guard()', 'public.material_specs_guard()', 'public.cert_checks_guard()', 'public.cert_check_rows_guard()', 'public.cert_number()',
                           'public.cert_spec_body(uuid, text, timestamptz, boolean)', 'public.cert_check_body(uuid, text, text, timestamptz, text, boolean)',
                           'public.cert_check_calc(uuid)', 'public.cert_file_ok(uuid, text, text)', 'public.cert_second_person(uuid)',
                           'public.cert_order_gate(public.inspection_orders, jsonb)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('revoke all on function %s from service_role', f); end if;
  end loop;
  -- reine Rechenfunktionen: für angemeldete Mitglieder (Vorschau), nie für anon
  foreach f in array array['public.cert_parse_number(text)', 'public.cert_parse_value(text)', 'public.cert_unit_key(text)', 'public.cert_unit_table()', 'public.cert_unit_exp(text, text)',
                           'public.cert_row_eval(text, text, numeric, numeric, text, text, text, boolean)', 'public.cert_items_error(jsonb)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- Funktionen für Mitglieder (Recht prüft die Funktion selbst), nie für anon
  foreach f in array array['public.cert_spec_release(uuid)', 'public.cert_spec_revise(uuid)', 'public.cert_spec_withdraw(uuid, text)',
                           'public.cert_check_submit(uuid)', 'public.cert_check_return(uuid, text)', 'public.cert_check_release(uuid, boolean, text)',
                           'public.cert_check_void(uuid, text)', 'public.cert_check_verify(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
