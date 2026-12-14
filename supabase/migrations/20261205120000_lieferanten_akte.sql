-- =====================================================================================================
-- ALL I CAN · Verknüpfung CAPA ↔ 8D ↔ Lieferant, Lieferanten-Akte (AP 3d) · Supabase / PostgreSQL 15+
-- Läuft nach lieferanten_bewertung (AP 3c). Wiederholbar.
--   · measures: neuer Bezug „lieferant“ (Phase „Lieferant“) – Maßnahmen direkt am Lieferanten, z. B. aus einer
--     Wiederholfehler-Eskalation (8D anfordern, Eskalationsgespräch, Liefersperre prüfen); erscheint im Maßnahmen-Cockpit
--   · Prüfung: ref_id muss ein aktiver Lieferant derselben Firma sein (beim Anlegen)
-- Die Kette Maßnahme → 8D → Lieferant läuft über measures.ref_id (8D) und reports_8d.supplier_id (seit 3a).
-- =====================================================================================================

-- 'lpa' / 'LPA' (AP B2) stehen auch hier, damit ein erneuter Lauf auf befüllter DB nicht an vorhandenen LPA-Maßnahmen scheitert
alter table public.measures drop constraint if exists measures_ref_type_check;
alter table public.measures add constraint measures_ref_type_check check (ref_type in ('8d', 'analysis', 'sfm', 'fmea', 'pareto', 'audit', 'lieferant', 'lpa', 'workshop'));
alter table public.measures drop constraint if exists measures_phase_check;
alter table public.measures add constraint measures_phase_check check (phase in ('D5', 'D7', 'Analyse', 'Shopfloor', 'FMEA', 'Pareto', 'Audit', 'Lieferant', 'LPA', 'Workshop'));
alter table public.measures drop constraint if exists measures_supplier_phase;
alter table public.measures add constraint measures_supplier_phase check ((ref_type = 'lieferant') = (phase = 'Lieferant'));

create or replace function public.measures_supplier_ref() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.ref_type = 'lieferant' then
    if new.ref_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or not exists (select 1 from public.suppliers s where s.id = new.ref_id::uuid and s.org_id = new.org_id and (s.active or public.qual_rpc())) then
      raise exception 'Maßnahme: Lieferant unbekannt oder deaktiviert' using errcode = '23503';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ac_supplier on public.measures;
create trigger ac_supplier before insert on public.measures for each row execute function public.measures_supplier_ref();
revoke all on function public.measures_supplier_ref() from public;

-- Herkunft im Maßnahmen-Cockpit (capa_all) kennt den neuen Bezug schon über ref_type; Supplier-Name zeigt die App.
