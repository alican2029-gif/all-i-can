-- =====================================================================================================
-- ALL I CAN · Maßprotokoll: Zeichnung, Ballons und DXF-Messung (AP 2, Teilschritt 2a) · Supabase / PostgreSQL 15+
-- Läuft nach 1a–1k. Wiederholbar. Keine neue Datei-Infrastruktur: DXF-Dateien und Ist-Scans liegen wie alle Dateien
-- im Bucket „files“ (fileStore → file_register, Pfad <org_id>/<sha256>).
--   · protocol_rows.balloon   – Ballon auf der Zeichnung ({x, y, lx?, ly?, src: dxf|bild, handle?}); Nummer = nr der Zeile
--   · protocol_rows.ist_meta  – Messweg des übernommenen IST-Werts ({scan, tool, pts, snaps?, value}); gilt nur, solange
--                               ist = value (ein von Hand geänderter IST-Wert löscht den Messweg automatisch)
--   · protocol_scans          – Ist-Scans (DXF) je Maßprotokoll, mehrere möglich (Stichproben/Ansichten), mit 2-Punkt-Ausrichtung
--   · protocol_digest         – versiegelt zusätzlich Ballons, Messwege und Scans; nur wenn vorhanden, damit bestehende
--                               Siegel unverändert gültig bleiben. Die Prüfsumme der Zeichnung (file.sha256) war schon Teil
--                               der Formel – die App schreibt sie ab jetzt mit.
-- Rechte wie die Maßzeilen: lesen alle außer Meldern, schreiben ab „Bearbeiten“; nach der Unterschrift gesperrt; nie löschen.
-- VORAUSSETZUNG: Migrationen core … abschluss (1a–1k).
-- =====================================================================================================

-- =====================================================================================================
-- 1. Prüfungen der jsonb-Felder
-- =====================================================================================================
create or replace function public.mass_num(p jsonb) returns boolean language sql immutable as $$
  select p is not null and jsonb_typeof(p) = 'number'
$$;
create or replace function public.mass_pt(p jsonb) returns boolean language sql immutable as $$
  select p is not null and jsonb_typeof(p) = 'array' and jsonb_array_length(p) = 2 and public.mass_num(p->0) and public.mass_num(p->1)
$$;
-- Ballon: dxf = Zeichnungskoordinaten in mm, bild = Anteil 0..1 der Bildbreite/-höhe
create or replace function public.mass_balloon_ok(p jsonb) returns boolean language sql immutable as $$
  select p is null or (
    jsonb_typeof(p) = 'object' and octet_length(p::text) <= 1000
    and public.mass_num(p->'x') and public.mass_num(p->'y')
    and coalesce(p->>'src', '') in ('dxf', 'bild')
    and (p->'lx' is null or public.mass_num(p->'lx')) and (p->'ly' is null or public.mass_num(p->'ly'))
    and (p->'handle' is null or (jsonb_typeof(p->'handle') = 'string' and char_length(p->>'handle') <= 40))
    and (p->>'src' <> 'bild' or ((p->>'x')::numeric between 0 and 1 and (p->>'y')::numeric between 0 and 1))
  )
$$;
create or replace function public.mass_ist_meta_ok(p jsonb) returns boolean language sql immutable as $$
  select p is null or (
    jsonb_typeof(p) = 'object' and octet_length(p::text) <= 4000
    and coalesce(p->>'scan', '') ~ '^[0-9a-f-]{36}$'
    and coalesce(p->>'tool', '') in ('dist', 'perp', 'dia', 'rad', 'angle')
    and public.mass_num(p->'value')
    and jsonb_typeof(p->'pts') = 'array' and jsonb_array_length(p->'pts') between 1 and 8
    and not exists (select 1 from jsonb_array_elements(p->'pts') e where not public.mass_pt(e))
    and (p->'snaps' is null or (jsonb_typeof(p->'snaps') = 'array' and jsonb_array_length(p->'snaps') <= 8
         and not exists (select 1 from jsonb_array_elements(p->'snaps') e where jsonb_typeof(e) <> 'string' or char_length(e #>> '{}') > 20)))
  )
$$;
-- Ausrichtung Ist → Soll: m = [a, b, c, d, e, f] (x' = a·x + c·y + e, y' = b·x + d·y + f), je zwei Punkte auf Soll und Ist
create or replace function public.mass_align_ok(p jsonb) returns boolean language sql immutable as $$
  select p is null or (
    jsonb_typeof(p) = 'object' and octet_length(p::text) <= 2000
    and jsonb_typeof(p->'m') = 'array' and jsonb_array_length(p->'m') = 6
    and not exists (select 1 from jsonb_array_elements(p->'m') e where jsonb_typeof(e) <> 'number')
    and jsonb_typeof(p->'soll') = 'array' and jsonb_array_length(p->'soll') = 2 and public.mass_pt(p->'soll'->0) and public.mass_pt(p->'soll'->1)
    and jsonb_typeof(p->'ist') = 'array' and jsonb_array_length(p->'ist') = 2 and public.mass_pt(p->'ist'->0) and public.mass_pt(p->'ist'->1)
    and (p->'mirror' is null or jsonb_typeof(p->'mirror') = 'boolean')
    and (p->'dl' is null or public.mass_num(p->'dl'))
  )
$$;

-- =====================================================================================================
-- 2. Neue Spalten an den Maßzeilen
-- =====================================================================================================
alter table public.protocol_rows add column if not exists balloon jsonb;
alter table public.protocol_rows add column if not exists ist_meta jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'protocol_rows_balloon_ok') then
    alter table public.protocol_rows add constraint protocol_rows_balloon_ok check (public.mass_balloon_ok(balloon));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'protocol_rows_ist_meta_ok') then
    alter table public.protocol_rows add constraint protocol_rows_ist_meta_ok check (public.mass_ist_meta_ok(ist_meta));
  end if;
end $$;

-- =====================================================================================================
-- 3. Ist-Scans
-- =====================================================================================================
create table if not exists public.protocol_scans (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  protocol_id  uuid not null references public.protocols (id) on delete restrict,
  name         text not null check (char_length(name) between 1 and 200),
  sample       text not null default '' check (char_length(sample) <= 120),             -- Stichprobe / Ansicht
  file         jsonb not null check (public.local_file_ok(file) and file->>'sha256' is not null),
  units        text not null default 'mm' check (units in ('mm', 'cm', 'm', 'in', 'ft', 'um')),
  align        jsonb check (public.mass_align_ok(align)),
  aligned_by   text,                                                                     -- Server
  aligned_at   timestamptz,                                                              -- Server
  removed      boolean not null default false,
  created_at   timestamptz not null default now(),
  created_by   text not null default '',
  updated_at   timestamptz not null default now(),
  updated_by   text not null default ''
);
create index if not exists protocol_scans_protocol_idx on public.protocol_scans (protocol_id, created_at);

drop trigger if exists aa_actor on public.protocol_scans;
create trigger aa_actor before insert or update on public.protocol_scans for each row execute function public.fach_actor();

create or replace function public.protocol_scans_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_p public.protocols;
begin
  select * into v_p from public.protocols where id = new.protocol_id;
  if v_p.id is null or v_p.org_id <> new.org_id then raise exception 'Maßprotokoll gehört nicht zu dieser Firma'; end if;
  new.name := btrim(new.name);
  new.sample := btrim(new.sample);
  if tg_op = 'UPDATE' then
    if (new.org_id, new.protocol_id, new.file, new.units) is distinct from (old.org_id, old.protocol_id, old.file, old.units) then
      raise exception 'Datei und Einheit eines Ist-Scans sind fest – neuen Scan hochladen' using errcode = '42501';
    end if;
    if old.removed and not public.qual_rpc() then raise exception 'Entfernter Ist-Scan ist unveränderlich' using errcode = '42501'; end if;
    if new.removed and not old.removed and exists (
      select 1 from public.protocol_rows x where x.protocol_id = new.protocol_id and not x.removed and x.ist_meta->>'scan' = new.id::text) then
      raise exception 'Ist-Scan ist Messweg eines IST-Werts – zuerst den Wert ändern' using errcode = '23503';
    end if;
  end if;
  if v_p.status = 'freigegeben' and not public.qual_rpc() then
    raise exception 'Unterschriebenes Maßprotokoll ist unveränderlich – zuerst mit Grund wieder öffnen' using errcode = '42501';
  end if;
  -- Ausrichtung: Name und Zeit vom Server, nur wenn sie sich ändert
  if tg_op = 'INSERT' or new.align is distinct from old.align then
    if new.align is null then new.aligned_by := null; new.aligned_at := null;
    else new.aligned_by := public.actor_name(new.org_id); new.aligned_at := now(); end if;
  else
    new.aligned_by := old.aligned_by; new.aligned_at := old.aligned_at;
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.protocol_scans;
create trigger ab_guard before insert or update on public.protocol_scans for each row execute function public.protocol_scans_guard();

drop trigger if exists zz_audit on public.protocol_scans;
create trigger zz_audit after insert or update on public.protocol_scans for each row
  execute function public.audit_child_row('mass', 'protocol_id', 'protocols', 'name');

-- =====================================================================================================
-- 4. Ballon und Messweg an den Maßzeilen (eigener Trigger nach ab_guard)
-- =====================================================================================================
create or replace function public.protocol_rows_dxf() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- IST von Hand geändert, Messweg nicht mitgeschickt → Messweg gilt nicht mehr
  if tg_op = 'UPDATE' and new.ist is distinct from old.ist and new.ist_meta is not distinct from old.ist_meta then
    new.ist_meta := null;
  end if;
  if new.ist_meta is not null then
    if new.ist is null or abs(new.ist - (new.ist_meta->>'value')::numeric) > 1e-9 then
      raise exception 'Messweg passt nicht zum IST-Wert' using errcode = '23514';
    end if;
    if not exists (select 1 from public.protocol_scans s where s.id::text = new.ist_meta->>'scan' and s.protocol_id = new.protocol_id and not s.removed) then
      raise exception 'Ist-Scan des Messwegs gehört nicht zu diesem Maßprotokoll' using errcode = '23503';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ac_dxf on public.protocol_rows;
create trigger ac_dxf before insert or update on public.protocol_rows for each row execute function public.protocol_rows_dxf();

-- =====================================================================================================
-- 5. Siegel: Ballons, Messwege und Scans nur, wenn vorhanden (bestehende Siegel bleiben gültig)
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
            from public.protocol_scans s where s.protocol_id = p.id and not s.removed having count(*) > 0), '{}'::jsonb))::text, 'UTF8')), 'hex')
  from public.protocols p where p.id = p_protocol
$$;

-- =====================================================================================================
-- 6. Row Level Security, Löschsperre, Rechte (wie die Maßzeilen)
-- =====================================================================================================
alter table public.protocol_scans enable row level security;
drop policy if exists p_select on public.protocol_scans;
create policy p_select on public.protocol_scans for select using (public.can_view_quality(org_id));
drop policy if exists p_insert on public.protocol_scans;
create policy p_insert on public.protocol_scans for insert with check (public.can_edit(org_id));
drop policy if exists p_update on public.protocol_scans;
create policy p_update on public.protocol_scans for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));

drop trigger if exists protocol_scans_no_delete on public.protocol_scans;
create trigger protocol_scans_no_delete before delete on public.protocol_scans for each row execute function public.no_delete();
select public.core_harden('public.protocol_scans'::regclass);

do $$
declare f text;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.protocol_scans from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select, insert, update on public.protocol_scans to authenticated;
    revoke delete, truncate on public.protocol_scans from authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select on public.protocol_scans to service_role;
    revoke delete, truncate on public.protocol_scans from service_role;
  end if;
  foreach f in array array['public.mass_num(jsonb)', 'public.mass_pt(jsonb)', 'public.mass_balloon_ok(jsonb)', 'public.mass_ist_meta_ok(jsonb)', 'public.mass_align_ok(jsonb)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- interne Hilfe bleibt gesperrt (Siegel nur über protocol_sign / protocol_verify)
  execute 'revoke all on function public.protocol_digest(uuid, text, timestamptz) from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function public.protocol_digest(uuid, text, timestamptz) from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on function public.protocol_digest(uuid, text, timestamptz) from authenticated'; end if;
end $$;
