-- =====================================================================================================
-- ALL I CAN · Maßprotokoll: Rest von AP 2 (2i–2l) · Supabase / PostgreSQL 15+
-- Läuft nach 20261203120000_mass_dxf.sql. Wiederholbar. Bestehende Daten und Siegel bleiben gültig.
--   2i · protocol_rows.balloon kennt src 'pdf' mit Seite (PDF-Punkte, y nach oben)
--   2j · protocol_scans.align kennt Best-Fit (method 'fit') aus 3–50 Punktpaaren mit Restabstand rms/max in mm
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
