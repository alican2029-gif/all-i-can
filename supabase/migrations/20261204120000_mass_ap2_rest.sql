-- =====================================================================================================
-- ALL I CAN · Maßprotokoll: Rest von AP 2 (2i–2l) · Supabase / PostgreSQL 15+
-- Läuft nach 20261203120000_mass_dxf.sql. Wiederholbar. Bestehende Daten und Siegel bleiben gültig.
--   2i · protocol_rows.balloon kennt src 'pdf' mit Seite (PDF-Punkte, y nach oben)
--   2j · protocol_scans.align kennt Best-Fit (method 'fit') aus 3–50 Punktpaaren mit Restabstand rms/max in mm
--   2k · Tabelle protocol_markups (Redlining: Freihand, Pfeil, Rechteck, Wolke, Text) – unveränderlich, im Siegel
--   2l · protocols.model (3D-Modell STL/STEP, SHA-256) – im Siegel
-- =====================================================================================================

-- =====================================================================================================
-- 2i. Ballons auf PDF-Zeichnungen
-- =====================================================================================================
-- Ballon: dxf = Zeichnungskoordinaten in mm, bild = Anteil 0..1 der Bildfläche, pdf = PDF-Punkte auf Seite „page“ (nur bei pdf, 1..9999)
create or replace function public.mass_balloon_ok(p jsonb) returns boolean language sql immutable as $$
  select p is null or (
    jsonb_typeof(p) = 'object' and octet_length(p::text) <= 1000
    and public.mass_num(p->'x') and public.mass_num(p->'y')
    and coalesce(p->>'src', '') in ('dxf', 'bild', 'pdf')
    and (p->'lx' is null or public.mass_num(p->'lx')) and (p->'ly' is null or public.mass_num(p->'ly'))
    and (p->'handle' is null or (jsonb_typeof(p->'handle') = 'string' and char_length(p->>'handle') <= 40))
    and (p->>'src' <> 'bild' or ((p->>'x')::numeric between 0 and 1 and (p->>'y')::numeric between 0 and 1))
    and ((p->>'src' = 'pdf') = (p->'page' is not null))
    and (p->'page' is null or (jsonb_typeof(p->'page') = 'number' and (p->>'page')::numeric = trunc((p->>'page')::numeric)
         and (p->>'page')::numeric between 1 and 9999))
  )
$$;
comment on column public.protocol_rows.balloon is 'Ballon auf der Zeichnung: {x, y, lx?, ly?, src: dxf|bild|pdf, page? (nur pdf), handle?}; Nummer = nr der Zeile';

-- =====================================================================================================
-- 2j. Best-Fit-Ausrichtung über 3–50 Punktpaare
-- =====================================================================================================
-- 2-Punkt (ohne method): je 2 Punkte, optional dl. Best-Fit (method 'fit'): 3–50 Paare, rms und max (mm, ≥ 0, max ≥ rms), kein dl.
create or replace function public.mass_align_ok(p jsonb) returns boolean language sql immutable as $$
  select p is null or (
    jsonb_typeof(p) = 'object' and octet_length(p::text) <= 8000
    and jsonb_typeof(p->'m') = 'array' and jsonb_array_length(p->'m') = 6
    and not exists (select 1 from jsonb_array_elements(p->'m') e where jsonb_typeof(e) <> 'number')
    and (p->'method' is null or p->>'method' = 'fit')
    and jsonb_typeof(p->'soll') = 'array' and jsonb_typeof(p->'ist') = 'array'
    and jsonb_array_length(p->'soll') = jsonb_array_length(p->'ist')
    and not exists (select 1 from jsonb_array_elements(p->'soll') e where not public.mass_pt(e))
    and not exists (select 1 from jsonb_array_elements(p->'ist') e where not public.mass_pt(e))
    and (p->'mirror' is null or jsonb_typeof(p->'mirror') = 'boolean')
    and (p->'dl' is null or public.mass_num(p->'dl'))
    and case when p->>'method' = 'fit' then
          jsonb_array_length(p->'soll') between 3 and 50 and p->'dl' is null
          and public.mass_num(p->'rms') and public.mass_num(p->'max')
          and (p->>'rms')::numeric >= 0 and (p->>'max')::numeric >= (p->>'rms')::numeric - 0.00001
        else
          jsonb_array_length(p->'soll') = 2 and p->'rms' is null and p->'max' is null
        end
  )
$$;
comment on column public.protocol_scans.align is 'Ausrichtung Ist → Soll: {m[6], soll[], ist[], mirror?, dl?} (2 Punkte) bzw. {…, method: fit, rms, max} (Best-Fit, 3–50 Paare, mm)';

-- =====================================================================================================
-- 2k. Redlining: Markierungen auf der Zeichnung (protocol_markups)
-- =====================================================================================================
-- Koordinaten wie die Ballons (dxf mm, pdf Punkte + Seite, bild 0..1). pen = Freihand (2–2000 Punkte), arrow/rect/cloud = 2 Punkte,
-- text = 1 Punkt + Text (1–500 Zeichen). Nach dem Anlegen unveränderlich – nur „entfernt“ setzen (endgültig). Nach dem Siegel gesperrt.
create or replace function public.mass_markup_ok(p_src text, p_page integer, p_kind text, p_pts jsonb, p_text text, p_color text) returns boolean
language sql immutable as $$
  select coalesce(p_src in ('dxf', 'pdf', 'bild')
    and (p_src = 'pdf') = (p_page is not null) and (p_page is null or p_page between 1 and 9999)
    and p_color in ('#dc2626', '#2563eb', '#16a34a', '#0f172a')
    and p_kind in ('pen', 'arrow', 'rect', 'cloud', 'text')
    and jsonb_typeof(p_pts) = 'array' and octet_length(p_pts::text) <= 65536
    and not exists (select 1 from jsonb_array_elements(p_pts) e where not public.mass_pt(e))
    and (p_src <> 'bild' or not exists (select 1 from jsonb_array_elements(p_pts) e
         where (e->>0)::numeric not between 0 and 1 or (e->>1)::numeric not between 0 and 1))
    and case p_kind
          when 'pen' then jsonb_array_length(p_pts) between 2 and 2000 and p_text = ''
          when 'text' then jsonb_array_length(p_pts) = 1 and char_length(btrim(p_text)) between 1 and 500
          else jsonb_array_length(p_pts) = 2 and p_text = '' and p_pts->0 <> p_pts->1
        end, false)
$$;

create table if not exists public.protocol_markups (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  protocol_id  uuid not null references public.protocols (id) on delete restrict,
  src          text not null,
  page         integer,
  kind         text not null,
  pts          jsonb not null,
  text         text not null default '',
  color        text not null,
  removed      boolean not null default false,
  created_at   timestamptz not null default now(),
  created_by   text not null default '',
  updated_at   timestamptz not null default now(),
  updated_by   text not null default '',
  constraint protocol_markups_ok check (public.mass_markup_ok(src, page, kind, pts, text, color))
);
create index if not exists protocol_markups_protocol_idx on public.protocol_markups (protocol_id, created_at);
comment on table public.protocol_markups is 'Redlining (AP 2k): Markierungen auf der Zeichnung eines Maßprotokolls; unveränderlich, nur entfernt markieren; Teil des Siegels';

drop trigger if exists aa_actor on public.protocol_markups;
create trigger aa_actor before insert or update on public.protocol_markups for each row execute function public.fach_actor();

create or replace function public.protocol_markups_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_p public.protocols;
begin
  select * into v_p from public.protocols where id = new.protocol_id;
  if v_p.id is null or v_p.org_id <> new.org_id then raise exception 'Maßprotokoll gehört nicht zu dieser Firma'; end if;
  if tg_op = 'INSERT' then
    new.text := btrim(new.text);
    if new.removed then raise exception 'Neue Markierung kann nicht entfernt sein' using errcode = '23514'; end if;
  else
    if (new.org_id, new.protocol_id, new.src, new.page, new.kind, new.pts, new.text, new.color, new.created_at, new.created_by)
       is distinct from (old.org_id, old.protocol_id, old.src, old.page, old.kind, old.pts, old.text, old.color, old.created_at, old.created_by) then
      raise exception 'Markierung ist unveränderlich – entfernen und neu setzen' using errcode = '42501';
    end if;
    if old.removed then raise exception 'Entfernte Markierung ist unveränderlich' using errcode = '42501'; end if;
  end if;
  if v_p.status = 'freigegeben' and not public.qual_rpc() then
    raise exception 'Unterschriebenes Maßprotokoll ist unveränderlich – zuerst mit Grund wieder öffnen' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.protocol_markups;
create trigger ab_guard before insert or update on public.protocol_markups for each row execute function public.protocol_markups_guard();

drop trigger if exists zz_audit on public.protocol_markups;
create trigger zz_audit after insert or update on public.protocol_markups for each row
  execute function public.audit_child_row('mass', 'protocol_id', 'protocols', 'kind');

alter table public.protocol_markups enable row level security;
drop policy if exists p_select on public.protocol_markups;
create policy p_select on public.protocol_markups for select using (public.can_view_quality(org_id));
drop policy if exists p_insert on public.protocol_markups;
create policy p_insert on public.protocol_markups for insert with check (public.can_edit(org_id));
drop policy if exists p_update on public.protocol_markups;
create policy p_update on public.protocol_markups for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));

drop trigger if exists protocol_markups_no_delete on public.protocol_markups;
create trigger protocol_markups_no_delete before delete on public.protocol_markups for each row execute function public.no_delete();
select public.core_harden('public.protocol_markups'::regclass);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.protocol_markups from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select, insert, update on public.protocol_markups to authenticated;
    revoke delete, truncate on public.protocol_markups from authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select on public.protocol_markups to service_role;
    revoke delete, truncate on public.protocol_markups from service_role;
  end if;
  execute 'revoke all on function public.mass_markup_ok(text, integer, text, jsonb, text, text) from public';
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'grant execute on function public.mass_markup_ok(text, integer, text, jsonb, text, text) to authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function public.mass_markup_ok(text, integer, text, jsonb, text, text) to service_role'; end if;
end $$;

-- =====================================================================================================
-- 2l. 3D-Modell am Maßprotokoll (STL / STEP)
-- =====================================================================================================
-- Verweis wie die Zeichnung (Datei im Bucket „files“ über file_register), Prüfsumme Pflicht, Format stl|step.
-- Nach der Unterschrift gesperrt (protocols_guard sperrt den ganzen Kopf).
alter table public.protocols add column if not exists model jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'protocols_model_ok') then
    alter table public.protocols add constraint protocols_model_ok check (model is null or (
      public.local_file_ok(model) and coalesce(model->>'sha256', '') ~ '^[0-9a-f]{64}$' and model->>'format' in ('stl', 'step')
      and octet_length(model::text) <= 2000));
  end if;
end $$;
comment on column public.protocols.model is '3D-Modell (AP 2l): {id, name, mime, size, path, sha256, format: stl|step}; SHA-256 ist Teil des Siegels';

-- =====================================================================================================
-- Siegel (2k/2l): zusätzlich Markierungen und 3D-Modell – jeweils nur, wenn vorhanden (bestehende Siegel bleiben gültig)
-- =====================================================================================================
create or replace function public.protocol_digest(p_protocol uuid, p_by text, p_at timestamptz) returns text
language sql stable security definer set search_path = public as $$
  select encode(sha256(convert_to((jsonb_build_object(
    'nr', p.nr, 'order', p.order_id, 'artBez', p.art_bez, 'artNr', p.art_nr, 'abteilung', p.abteilung, 'ersteller', p.ersteller, 'pruefling', p.pruefling,
    'lieferant', p.lieferant, 'datum', to_char(p.datum, 'YYYY-MM-DD'), 'detail', p.detail, 'drawingNo', p.drawing_no, 'drawingRev', p.drawing_rev,
    'generalTol', p.general_tol, 'crit2', p.crit2, 'file', p.file -> 'sha256',
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'nr', x.nr, 'feature', x.feature, 'kind', x.kind, 'nominal', x.nominal, 'plus', x.plus,
              'minus', x.minus, 'tolSource', x.tol_source, 'normRef', x.norm_ref, 'fit', x.fit, 'leg', x.leg, 'special', x.special, 'ist', x.ist,
              'gauge', x.gauge, 'remark', x.remark, 'release', x.release)
              || jsonb_strip_nulls(jsonb_build_object('balloon', x.balloon, 'istMeta', x.ist_meta)) order by x.nr, x.id)
            from public.protocol_rows x where x.protocol_id = p.id and not x.removed), '[]'),
    'by', p_by, 'at', to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))
    || coalesce((select jsonb_build_object('scans', jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'sample', s.sample, 'sha256', s.file->>'sha256',
              'units', s.units, 'align', s.align) order by s.created_at, s.id))
            from public.protocol_scans s where s.protocol_id = p.id and not s.removed having count(*) > 0), '{}'::jsonb)
    || coalesce((select jsonb_build_object('markups', jsonb_agg(jsonb_build_object('id', m.id, 'src', m.src, 'page', m.page, 'kind', m.kind, 'pts', m.pts,
              'text', m.text, 'color', m.color, 'by', m.created_by, 'at', to_char(m.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) order by m.created_at, m.id))
            from public.protocol_markups m where m.protocol_id = p.id and not m.removed having count(*) > 0), '{}'::jsonb)
    || case when p.model is not null then jsonb_build_object('model', jsonb_build_object('sha256', p.model->>'sha256', 'format', p.model->>'format')) else '{}'::jsonb end
    )::text, 'UTF8')), 'hex')
  from public.protocols p where p.id = p_protocol
$$;
do $$
begin
  execute 'revoke all on function public.protocol_digest(uuid, text, timestamptz) from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function public.protocol_digest(uuid, text, timestamptz) from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on function public.protocol_digest(uuid, text, timestamptz) from authenticated'; end if;
end $$;
