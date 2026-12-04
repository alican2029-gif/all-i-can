-- =====================================================================================================
-- ALL I CAN · Maßprotokoll: Rest von AP 2 (2i–2l) · Supabase / PostgreSQL 15+
-- Läuft nach 20261203120000_mass_dxf.sql. Wiederholbar. Bestehende Daten und Siegel bleiben gültig.
--   2i · protocol_rows.balloon kennt src 'pdf' mit Seite (PDF-Punkte, y nach oben)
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
