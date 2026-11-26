-- NOCH KEINE MIGRATION (AP 1, Teilschritt 1e): Diese Auswertung liest aus public.defects. Die Tabelle entsteht erst mit der
-- Migration „qualitaet“ (1e); danach wird diese Datei als Migration direkt dahinter eingespielt.
-- =====================================================================================================
-- ALL I CAN · Digitale Fehlersammelkarte & Trend-Analyse · Supabase (PostgreSQL 15+)
-- Reine Auswertung (Read-Only): gruppiert die gemeldeten Fehler nach Tag, Schicht, Ort und Fehlerart.
-- Das Frontend (src/lib/fskLogic.ts) baut daraus Heatmap, Sparklines und Trend-Warnungen.
--
-- ANNAHME: Die Fehlermeldungen liegen in public.defects (Spiegel der Fehleraufnahme, Felder siehe unten).
-- Heißt eure Tabelle anders (z. B. error_reports, quality_issues), NUR die Ansicht fsk_source anpassen.
-- VORAUSSETZUNG: Migration auswahllisten (Tabelle picklist_items) und Migration stammdaten (Tabelle shifts). error_type/location sind der Snapshot-Text der
-- Meldung, error_type_id/location_id die feste Eintrags-ID (PickItem.id). Gruppiert wird über den Eintrag: per ID,
-- sonst über den heutigen oder einen früheren Namen – umbenannte Fehlerarten/-orte zählen so zusammen und
-- erscheinen mit dem heutigen Namen. „Beim Kunden entdeckt“ kommt aus dem Merkmal 'customer' des Fehlerorts.
-- RLS: Die Ansicht läuft mit den Rechten der aufrufenden Person (security_invoker) – es gelten die Policies
-- der Quelltabelle. Melder sehen dort nur eigene Meldungen, also auch hier nur ihre eigenen Zahlen.
-- =====================================================================================================

-- Eintrag einer Auswahlliste zu ID bzw. Text (heutiger oder früherer Name) – wie findItem in src/lib/picklists.ts
create or replace function public.picklist_match(p_org uuid, p_list text, p_text text, p_id text)
returns public.picklist_items language sql stable security invoker set search_path = public as $$
  select p.* from public.picklist_items p
  where p.org_id = p_org and p.list_key = p_list
    and (p.item_key = p_id
         or lower(p.label) = lower(btrim(p_text))
         or lower(btrim(p_text)) = any (select lower(f) from unnest(p.former_labels) f))
  order by (p.item_key = coalesce(p_id, '')) desc, (lower(p.label) = lower(btrim(coalesce(p_text, '')))) desc
  limit 1
$$;

-- Einheitliche Quelle – hier den Tabellen- bzw. Spaltennamen anpassen
create or replace view public.fsk_source with (security_invoker = true) as
select
  d.org_id,
  d.created_at,                                                      -- timestamptz der Meldung
  coalesce(ft.label, d.error_type) as error_type,                    -- Fehlerart (heutiger Name)
  coalesce(fo.label, nullif(d.location, ''), '–') as location,       -- Fehlerort (heutiger Name)
  greatest(coalesce(d.qty, 1), 1) as qty,                            -- betroffene Stückzahl (leer = 1)
  case when d.origin = 'reklamation' or coalesce('customer' = any (fo.flags), false) then 'reklamation' else 'intern' end as origin
from public.defects d
left join lateral public.picklist_match(d.org_id, 'fehlerarten', d.error_type, d.error_type_id) ft on ft.id is not null
left join lateral public.picklist_match(d.org_id, 'fehlerorte', d.location, d.location_id) fo on fo.id is not null
where d.error_type is not null and d.error_type <> '';

-- Gruppierung in der Zeitzone der Firma (org_settings.timezone, ohne Einstellung Europe/Vienna – AP 1a); Schichten aus public.shifts (Paket 3d, Migration stammdaten), ohne gespeicherte Schichten die
-- Standardschichten Früh 6–14, Spät 14–22, Nacht 22–6. Schicht über Mitternacht: Zeit danach zählt zum Tag des Schichtbeginns.
-- VORAUSSETZUNG: Migrationen core, stammdaten (shifts, org_timezone) und auswahllisten.
create or replace function public.fsk_counts(p_org uuid, p_from date, p_to date, p_origin text default 'alle')
returns table (day date, type text, location text, shift text, origin text, n integer, qty integer)
language sql stable security invoker set search_path = public as $$
  with sh as (
    select x.code, x.start_min, x.end_min from public.shifts x where x.org_id = p_org and x.active
    union all
    select v.code, v.start_min, v.end_min from (values ('frueh', 360, 840), ('spaet', 840, 1320), ('nacht', 1320, 360)) v(code, start_min, end_min)
    where not exists (select 1 from public.shifts x where x.org_id = p_org and x.active)
  ), s as (
    select src.*, (src.created_at at time zone public.org_timezone(p_org)) as lt
    from public.fsk_source src
    where src.org_id = p_org
      and (p_origin = 'alle' or src.origin = p_origin)
      -- Puffer von einem Tag, weil Zeit nach Mitternacht zum Vortag zählen kann
      and src.created_at >= (p_from::timestamp at time zone public.org_timezone(p_org))
      and src.created_at <  ((p_to + 2)::timestamp at time zone public.org_timezone(p_org))
  ), m as (
    select s.*, (extract(hour from s.lt) * 60 + extract(minute from s.lt))::int as mi from s
  ), k as (
    select
      case when sh.start_min > sh.end_min and m.mi < sh.end_min then (m.lt::date - 1) else m.lt::date end as day,
      m.error_type as type, m.location, sh.code as shift, m.origin, m.qty
    from m
    join lateral (
      select sh.* from sh
      where case when sh.start_min < sh.end_min then m.mi >= sh.start_min and m.mi < sh.end_min else m.mi >= sh.start_min or m.mi < sh.end_min end
      limit 1
    ) sh on true
  )
  select day, type, location, shift, origin, count(*)::int as n, sum(qty)::int as qty
  from k
  where day between p_from and p_to
  group by day, type, location, shift, origin
  order by day, type
$$;

comment on function public.fsk_counts(uuid, date, date, text) is
  'Fehlersammelkarte: gruppierte Fehlerzahlen je Tag/Fehlerart/Ort/Schicht/Herkunft. Für Trend-Warnungen p_from = heute − 36 Tage abfragen (7 Tage + 30 Tage Basis).';

-- Schneller Zugriff nach Organisation und Zeit
create index if not exists defects_org_created_idx on public.defects (org_id, created_at);

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.fsk_source from anon;
    revoke execute on function public.fsk_counts(uuid, date, date, text) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select on public.fsk_source to authenticated;
    grant execute on function public.fsk_counts(uuid, date, date, text) to authenticated;
  end if;
end $$;
