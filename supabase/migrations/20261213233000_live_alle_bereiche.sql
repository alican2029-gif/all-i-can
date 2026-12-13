-- =====================================================================================================
-- ALL I CAN · Live für alle übrigen Bereiche (Phase C, 4a-2) · Wiederholbar.
-- Gleicher Kanal und gleiches Kanal-Recht wie 4a-1 (nur Bereichsname, nur eigene Firma, nur Lesen).
--   · Je Vorgang (Transaktion) höchstens ein Signal je Firma und Bereich – Importe und Demo-Daten fluten den Kanal nicht.
--   · Firmendaten (organizations) haben keine org_id; dort zählt die id.
--   · Nicht angeschlossen: Audit-Trail (jede Änderung signalisiert schon über ihre Tabelle), Zähler, PINs,
--     Werker-Sitzungen und Tablet-Verwaltung (kein Fachbereich im Speicher der App).
-- VORAUSSETZUNG: Migration live_basis (4a-1).
-- =====================================================================================================

create or replace function public.live_signal() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_orgs uuid[]; v_org uuid; v_area text; v_key text; v_sent text; i integer;
begin
  if tg_table_name = 'organizations' then
    v_orgs := array(select id from changed_rows);
  else
    v_orgs := array(select distinct org_id from changed_rows where org_id is not null);
  end if;
  foreach v_org in array v_orgs loop
    for i in 0 .. tg_nargs - 1 loop
      v_area := tg_argv[i];
      v_key := '|' || v_org::text || ':' || v_area || '|';
      v_sent := coalesce(current_setting('allican.live_sent', true), '');
      continue when position(v_key in v_sent) > 0;
      begin
        perform realtime.send(jsonb_build_object('area', v_area), 'changed', 'org:' || v_org::text, true);
        perform set_config('allican.live_sent', v_sent || v_key, true);   -- gilt nur bis zum Ende des Vorgangs
      exception when others then
        raise warning 'Live-Signal % nicht gesendet: %', v_area, sqlerrm;
      end;
    end loop;
  end loop;
  return null;
end $$;
revoke all on function public.live_signal() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.live_signal() from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on function public.live_signal() from authenticated; end if;
end $$;

-- ---------- Angeschlossene Tabellen ----------
do $$
declare r record;
begin
  for r in select * from (values
    ('organizations', 'konto'), ('sites', 'konto'), ('memberships', 'konto'),
    ('org_settings', 'konto,stammdaten,auswahllisten,kosten,lieferanten'),
    ('departments', 'stammdaten'), ('storage_locations', 'stammdaten'), ('shifts', 'stammdaten'),
    ('picklist_items', 'auswahllisten'),
    ('product_groups', 'artikel'), ('products', 'artikel'), ('product_variants', 'artikel'),
    ('org_units', 'struktur'), ('org_roles', 'struktur'), ('map_processes', 'struktur'), ('map_releases', 'struktur'),
    ('employees', 'schulungen'), ('employee_contacts', 'schulungen'), ('skills', 'schulungen'), ('training_sessions', 'schulungen'),
    ('training_records', 'schulungen'), ('training_signatures', 'schulungen'),
    ('assets', 'anlagen'), ('asset_events', 'anlagen'), ('asset_documents', 'anlagen'), ('asset_videos', 'anlagen'),
    ('risks', 'risiken'), ('risk_measures', 'risiken'), ('management_reviews', 'risiken'), ('review_decisions', 'risiken'),
    ('defects', 'fehler'), ('defect_photos', 'fehler'), ('analyses', 'fehler'), ('reports_8d', 'fehler'),
    ('fault_catalog', 'fehlerbilder'),
    ('routing_rules', 'pruefen'), ('norm_tables', 'pruefen'), ('inspection_orders', 'pruefen'), ('protocols', 'pruefen'),
    ('protocol_rows', 'pruefen'), ('protocol_scans', 'pruefen'), ('protocol_markups', 'pruefen'),
    ('workplaces', 'pruefkarten'), ('pk_gauges', 'pruefkarten'), ('pk_records', 'pruefkarten'),
    ('fmea_projects', 'fmea'), ('fmea_docs', 'fmea'), ('fmea_rows', 'fmea'), ('fmea_blocks', 'fmea'), ('fmea_versions', 'fmea'),
    ('deliveries', 'pareto'), ('pareto_sheets', 'pareto'), ('pareto_releases', 'pareto'),
    ('audits', 'audits'), ('audit_answers', 'audits'), ('audit_findings', 'audits'), ('audit_events', 'audits'),
    ('projects', 'projekte'), ('project_reqs', 'projekte'), ('project_milestones', 'projekte'), ('project_tasks', 'projekte'),
    ('project_releases', 'projekte'),
    ('documents', 'dokumente'), ('document_revisions', 'dokumente'), ('document_reads', 'dokumente'),
    ('suppliers', 'lieferanten'), ('supplier_scorecards', 'lieferanten'),
    ('quality_costs', 'kosten'),
    ('checklists', 'checklisten,lpa'), ('checklist_versions', 'checklisten,lpa'),
    ('lpa_runs', 'lpa'), ('lpa_answers', 'lpa'), ('lpa_plans', 'lpa'),
    ('closure_feedback', 'feedback'),
    ('team_posts', 'team'),
    ('apprenticeships', 'lehrlinge'), ('apprentice_milestones', 'lehrlinge'), ('apprentice_feedback', 'lehrlinge')
  ) as t(tab, areas) loop
    perform public.live_watch(('public.' || r.tab)::regclass, variadic string_to_array(r.areas, ','));
  end loop;
end $$;
