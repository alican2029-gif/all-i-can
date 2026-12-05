-- Verhaltenstests AP 5g (Demo-Daten Lesebestätigung, Bildanleitung, Schichtübergabe). Läuft nach C5e; Firma „neue-firma“ hat die Demo-Daten aus 99/B3g.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_NEU   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}'', false); set role authenticated;'
\set AS_SVC   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'

:OP
select id as org_n from public.organizations where slug = 'neue-firma' \gset
\set ORG_N '''':org_n''''

:AS_NEU
select public.t_err($$select public.demo_seed_ap5('$$ || :'org_n' || $$')$$, 'permission denied|Betreiber', 'Demo-Daten AP 5 nicht für den Host');
:AS_SVC
select public.demo_seed_ap5(:ORG_N) as demo \gset
select public.t_ok(not (:'demo'::jsonb->>'skipped')::boolean and :'demo'::jsonb ? 'unterweisung' and :'demo'::jsonb ? 'bildanleitung' and :'demo'::jsonb ? 'uebergaben',
  'Demo-Daten AP 5 eingespielt (' || :'demo' || ')');
select public.t_ok(auth.uid() is null and auth.role() = 'service_role' and coalesce(current_setting('allican.setup_org', true), '') = '', 'Anmeldung und Einrichtungs-Modus danach wie vorher');
select public.t_ok((public.demo_seed_ap5(:ORG_N)->>'skipped')::boolean, 'zweiter Lauf ändert nichts');
:OP
select public.t_ok((select count(*) from public.document_reads where org_id = :ORG_N and method = 'unterwiesen') = 2, 'zwei Mitarbeitende unterwiesen');
select public.t_ok((select r.status = 'gueltig' and jsonb_array_length(r.guide->'steps') = 5 and (r.release_body::jsonb->'guide') = public.dok_guide_part(r.guide)
                    from public.documents d join public.document_revisions r on r.document_id = d.id where d.org_id = :ORG_N and d.mode = 'anleitung'), 'Bildanleitung gültig, Anleitung im Siegel');
select public.t_ok((select bool_and(ok) from public.dokumente_verify(:ORG_N)) is not false, 'Siegel der Dokumente gültig');
select (exists (select 1 from public.picklist_items where org_id = :ORG_N and list_key = 'sfmBereiche' and item_key = 'sfmBereiche:montage' and active))::int as has_area \gset
select public.t_ok((select count(*) from public.shift_handovers where org_id = :ORG_N) = 3 + :has_area, 'Schichtübergaben (Arbeitsplätze, Bereich Montage falls in der Auswahlliste)');
select public.t_ok((select count(*) from public.shift_handovers where org_id = :ORG_N and status = 'uebergeben') = 1, 'eine wartet auf Übernahme');
select public.t_ok((select count(*) from public.shift_handovers where org_id = :ORG_N and alone and alone_reason <> '') = :has_area, 'Bereich allein übernommen mit Begründung');
select public.t_ok((select count(*) from public.shift_handover_items where org_id = :ORG_N and open and closed_at is null) = 2
               and (select count(*) from public.shift_handover_items where org_id = :ORG_N and closed_at is not null) = :has_area, 'zwei offene Punkte (Bereich: ein geschlossener)');
select public.t_ok((select created_by from public.shift_handovers where org_id = :ORG_N limit 1) = 'Demo-Daten', 'Name „Demo-Daten“');
select public.t_ok((select ok from public.audit_verify(:ORG_N)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (5g)';
