-- Verhaltenstests Paket 5.1a: Richtung (kunde | lieferant | intern), origin-Spiegel, Backfill, Abschluss je Richtung, Lieferanten-Verweis am 8D,
-- versionierte Kundenfassung (Whitelist, Warn-Scan, Freigaben mit SHA-256, Selbstfreigabe, Mandantentrennung; Migration 20261219160000). Läuft nach Y1.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'
\set AS_B     'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'

:OP
\o /dev/null
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
select id as org_b from public.organizations where slug = 'beispiel-werk' \gset
\set ORG_A '''':org_a''''
\set ORG_B '''':org_b''''
insert into public.suppliers (org_id, nr, name, created_by) values (:ORG_A, 'Z1-S1', 'Muster Stahl Z1', 'T') returning id as s1 \gset
insert into public.suppliers (org_id, nr, name, created_by) values (:ORG_A, 'Z1-S2', 'Zweiter Lieferant Z1', 'T') returning id as s2 \gset
insert into public.suppliers (org_id, nr, name, created_by, active) values (:ORG_A, 'Z1-S3', 'Stillgelegt Z1', 'T', false) returning id as s3 \gset
insert into public.suppliers (org_id, nr, name, created_by) values (:ORG_B, 'Z1-SB', 'Fremd Lieferant Z1', 'T') returning id as sb \gset

-- ---------- 0. Rechte und Aufbau ----------
select public.t_ok((select relrowsecurity from pg_class where relname = 'report_customer_views'), 'RLS an report_customer_views');
select public.t_ok(not has_table_privilege('anon', 'public.report_customer_views', 'select') and not has_table_privilege('authenticated', 'public.report_customer_views', 'delete')
  and not has_table_privilege('authenticated', 'public.report_customer_views', 'insert') and not has_column_privilege('authenticated', 'public.report_customer_views', 'status', 'update')
  and not has_column_privilege('authenticated', 'public.report_customer_views', 'hash', 'update') and not has_column_privilege('authenticated', 'public.report_customer_views', 'head', 'update')
  and has_column_privilege('authenticated', 'public.report_customer_views', 'd2_problem', 'update'), 'Rechte: kein anon, kein DELETE, kein Insert, Status/Siegel/Kopf nur über Server');
select public.t_ok(not has_function_privilege('anon', 'public.customer_view_release(uuid, text, boolean)', 'execute') and not has_function_privilege('anon', 'public.defect_set_direction(uuid, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.customer_view_public(uuid)', 'execute') and not has_function_privilege('anon', 'public.analysis_close_short(uuid, text)', 'execute')
  and has_function_privilege('authenticated', 'public.customer_view_start(uuid)', 'execute') and has_function_privilege('authenticated', 'public.analysis_close_short(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.defects_direction_guard()', 'execute') and not has_function_privilege('authenticated', 'public.report_customer_views_guard()', 'execute')
  and not has_function_privilege('authenticated', 'public.customer_view_body(uuid, integer, text, text, timestamptz, boolean)', 'execute') and not has_function_privilege('authenticated', 'public.defect_direction_backfill()', 'execute')
  and not has_function_privilege('authenticated', 'public.cv_second_person(uuid)', 'execute') and not has_function_privilege('authenticated', 'public.customer_view_head(uuid)', 'execute'), 'Funktionsrechte: anon nie, Wächter/Siegel nie aufrufbar');
select public.t_ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('defects_direction_guard', 'defects_supplier_sync', 'reports_8d_supplier_default', 'defect_set_direction',
  'defect_set_direction_bulk', 'defect_direction_backfill', 'qual_short_sync', 'analysis_close_short', 'defect_close_direct', 'customer_view_head', 'cv_second_person', 'report_customer_views_guard', 'customer_view_start',
  'customer_view_scan', 'customer_view_body', 'customer_view_release', 'customer_view_public', 'customer_view_verify') and not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')), 'search_path gesetzt (alle neuen Funktionen)');
select public.t_ok((select count(*) = 1 from pg_trigger where tgname = 'report_customer_views_no_delete'), 'no_delete-Trigger');
select public.t_err($$set role anon; select * from public.report_customer_views$$, 'permission denied', 'anon liest keine Kundenfassungen');
select public.t_ok(public.audit_areas('kundenfassung') = array['8d'] and public.audit_areas('zeugnis') = array['pruef', 'lieferanten'], 'audit_areas: kundenfassung im Bereich 8d, frühere Einträge unverändert');

-- ---------- 1. Altbestand-Backfill ----------
alter table public.defects disable trigger ac_direction;
insert into public.defects (org_id, article, error_type, location, description, origin) values (:ORG_A, 'Z1 alt 1', 'Kratzer', 'Montage', 'alt: Reklamation ohne Lieferant', 'reklamation') returning id as o1 \gset
insert into public.defects (org_id, article, error_type, location, description, origin, supplier_id, supplier) values (:ORG_A, 'Z1 alt 2', 'Kratzer', 'Montage', 'alt: Reklamation mit Lieferant', 'reklamation', :'s1', 'Muster Stahl Z1') returning id as o2 \gset
insert into public.defects (org_id, article, error_type, location, description, origin, supplier_id, supplier) values (:ORG_A, 'Z1 alt 3', 'Kratzer', 'Montage', 'alt: intern mit Lieferant', 'intern', :'s1', 'Muster Stahl Z1') returning id as o3 \gset
insert into public.defects (org_id, article, error_type, location, description, origin) values (:ORG_A, 'Z1 alt 4', 'Kratzer', 'Montage', 'alt: intern ohne Lieferant', 'intern') returning id as o4 \gset
alter table public.defects enable trigger ac_direction;
select public.t_ok((select count(*) = 4 and count(direction) = 0 from public.defects where id in (:'o1', :'o2', :'o3', :'o4')), 'Altbestand simuliert: Richtung leer');
select public.defect_direction_backfill() as n_bf \gset
select public.t_ok(:'n_bf'::int >= 1, 'Backfill ändert mindestens den eindeutigen Fall');
select public.t_ok((select direction = 'kunde' and direction_source = 'altbestand' and origin = 'reklamation' from public.defects where id = :'o1'), 'Reklamation ohne Lieferant → kunde (Herkunft Altbestand)');
select public.t_ok((select direction is null and origin = 'reklamation' from public.defects where id = :'o2'), 'Reklamation MIT Lieferant bleibt „nicht eingestuft“ (Vorschlag)');
select public.t_ok((select direction is null and origin = 'intern' from public.defects where id = :'o3') and (select direction is null from public.defects where id = :'o4'), 'intern mit/ohne Lieferant bleibt leer');
select public.t_ok(public.defect_direction_backfill() = 0, 'Backfill zweiter Lauf ändert nichts');
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and entity_type = 'defect' and entity_id = :'o1' and changes ? 'direction'), 'Backfill steht im Audit-Trail');

-- ---------- 2. Neuanlage, origin-Spiegel ----------
:AS_BEAR
insert into public.defects (org_id, article, error_type, location, description, origin) values (:ORG_A, 'Z1 neu 1', 'Kratzer', 'Montage', 'nur origin reklamation', 'reklamation') returning id as n1 \gset
insert into public.defects (org_id, article, error_type, location, description, supplier_id) values (:ORG_A, 'Z1 neu 2', 'Kratzer', 'Montage', 'nur Lieferant', :'s1') returning id as n2 \gset
insert into public.defects (org_id, article, error_type, location, description) values (:ORG_A, 'Z1 neu 3', 'Kratzer', 'Montage', 'nichts angegeben') returning id as n3 \gset
insert into public.defects (org_id, article, error_type, location, description, direction, origin) values (:ORG_A, 'Z1 neu 4', 'Kratzer', 'Montage', 'intern, origin widerspricht', 'intern', 'reklamation') returning id as n4 \gset
insert into public.defects (org_id, article, error_type, location, description, direction, supplier_id, customer) values (:ORG_A, 'Z1 neu 5', 'Kratzer', 'Montage', 'Kunde und Verursacher-Lieferant', 'kunde', :'s1', '  Muster Kunde AG ') returning id as n5 \gset
select public.t_ok((select direction = 'kunde' and origin = 'reklamation' and direction_source = 'erfasst' from public.defects where id = :'n1'), 'Neu: origin reklamation → Richtung kunde');
select public.t_ok((select direction = 'lieferant' and origin = 'intern' from public.defects where id = :'n2'), 'Neu: Lieferant gesetzt → Richtung lieferant');
select public.t_ok((select direction = 'intern' and origin = 'intern' from public.defects where id = :'n3'), 'Neu: ohne Angabe → intern');
select public.t_ok((select direction = 'intern' and origin = 'intern' from public.defects where id = :'n4'), 'Richtung gewinnt gegen widersprüchliches origin');
select public.t_ok((select direction = 'kunde' and origin = 'reklamation' and supplier_id = :'s1' and customer = 'Muster Kunde AG' from public.defects where id = :'n5'), 'kunde + Verursacher-Lieferant gleichzeitig, Kunde getrimmt');
select public.t_err($$insert into public.defects (org_id, article, error_type, location, description, direction) values ('$$ || :ORG_A || $$', 'x', 'Kratzer', 'Montage', 'x', 'lieferant')$$, 'Lieferant Pflicht', 'Neu: lieferant ohne supplier_id abgelehnt');
select public.t_err($$insert into public.defects (org_id, article, error_type, location, description, direction) values ('$$ || :ORG_A || $$', 'x', 'Kratzer', 'Montage', 'x', 'extern')$$, 'check', 'Unbekannte Richtung abgelehnt');
select public.t_err($$update public.defects set origin = 'reklamation' where id = '$$ || :'n3' || $$'$$, 'folgt der Richtung', 'origin lässt sich nicht getrennt ändern');
select public.t_err($$update public.defects set direction = 'lieferant' where id = '$$ || :'n3' || $$'$$, 'Pflicht', 'Wechsel auf lieferant ohne supplier_id abgelehnt');
select public.t_err($$update public.defects set supplier_id = null where id = '$$ || :'n2' || $$'$$, 'Lieferant gesetzt', 'Bei lieferant bleibt supplier_id gesetzt');
update public.defects set direction_source = 'altbestand', direction_reason = 'selbst gesetzt' where id = :'n3';
select public.t_ok((select direction_source = 'erfasst' and direction_reason = '' from public.defects where id = :'n3'), 'direction_source/-reason lassen sich nicht direkt setzen');
update public.defects set direction = 'kunde' where id = :'n3';
select public.t_ok((select direction = 'kunde' and origin = 'reklamation' and direction_source = 'umgestuft' from public.defects where id = :'n3'), 'Offener Fall: Richtung ändern spiegelt origin, Herkunft „umgestuft“');
update public.defects set direction = 'intern' where id = :'n3';
select public.t_ok((select direction = 'intern' and origin = 'intern' from public.defects where id = :'n3'), 'Zurück auf intern spiegelt origin');
select public.t_err($$update public.defects set direction = null where id = '$$ || :'n3' || $$'$$, 'nicht eingestuft', 'Richtung nicht zurück auf leer');
-- Einstufen eines Altfalls (offen) per Update
update public.defects set direction = 'intern' where id = :'o4';
select public.t_ok((select direction = 'intern' and direction_source = 'erfasst' from public.defects where id = :'o4'), 'Altfall einstufen: Herkunft „erfasst“');
-- Fremde und stillgelegte Lieferanten
select public.t_err($$update public.defects set supplier_id = '$$ || :'sb' || $$' where id = '$$ || :'n2' || $$'$$, 'nicht zu dieser Firma', 'Lieferant einer fremden Firma abgelehnt');
select public.t_err($$update public.defects set supplier_id = '$$ || :'s3' || $$' where id = '$$ || :'n2' || $$'$$, 'deaktiviert', 'Stillgelegter Lieferant nicht wählbar');

-- ---------- 3. Richtung nachträglich ändern (RPC) ----------
:AS_BEAR
insert into public.defects (org_id, article, error_type, location, description) values (:ORG_A, 'Z1 zu', 'Kratzer', 'Montage', 'wird geschlossen') returning id as cz \gset
select (public.defect_close_direct(:'cz', 'Nachgearbeitet', 'Einzelfall, geprüft')).status as st2 \gset
select public.t_ok(:'st2' = 'freigegeben', 'intern: Abschluss ohne 8D mit kurzem Grund (5 Zeichen) möglich');
select public.t_err($$update public.defects set direction = 'kunde' where id = '$$ || :'cz' || $$'$$, 'nachträglich ändern', 'Abgeschlossen: direkte Änderung der Richtung abgelehnt');
select public.t_err($$select public.defect_set_direction('$$ || :'cz' || $$', 'kunde', 'kurz')$$, '15 Zeichen', 'Abgeschlossen: Grund unter 15 Zeichen abgelehnt');
select public.t_err($$select public.defect_set_direction('$$ || :'cz' || $$', 'lieferant', 'Grund ist lang genug hier')$$, 'Lieferant Pflicht', 'lieferant per RPC ohne supplier_id abgelehnt');
select public.t_ok((select direction = 'kunde' and origin = 'reklamation' and direction_source = 'umgestuft' and direction_reason = 'Kunde hat es nachträglich reklamiert'
                    from public.defect_set_direction(:'cz', 'kunde', 'Kunde hat es nachträglich reklamiert')), 'Abgeschlossen: RPC mit Grund ändert Richtung und origin');
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and entity_type = 'defect' and entity_id = :'cz' and changes -> 'direction' ->> 'new' = 'kunde' and changes -> 'direction_reason' ->> 'new' like 'Kunde hat%'), 'Audit-Trail mit Richtung und Grund');
select public.t_ok(public.defect_set_direction_bulk(array[:'o2', :'o3']::uuid[], 'lieferant', 'Sammel-Einstufung nach Prüfung') = 2, 'Bulk-Aufruf stuft 2 Fälle ein');
select public.t_ok((select bool_and(direction = 'lieferant' and origin = 'intern') from public.defects where id in (:'o2', :'o3')), 'Bulk: Einstufung, origin intern (auch bei früherer Reklamation mit Lieferant)');
select public.t_err($$select public.defect_set_direction_bulk(array['$$ || :'o4' || $$']::uuid[], 'kunde', 'kurz')$$, '15 Zeichen', 'Bulk: Grund Pflicht');
:AS_LES
select public.t_err($$select public.defect_set_direction('$$ || :'cz' || $$', 'intern', 'Leser darf das nicht ändern')$$, 'Berechtigung', 'Leser darf die Richtung nicht ändern');
:AS_B
select public.t_err($$select public.defect_set_direction('$$ || :'cz' || $$', 'intern', 'Fremde Firma darf nichts ändern')$$, 'Berechtigung', 'Fremde Firma darf die Richtung nicht ändern');
select public.t_ok((select count(*) = 0 from public.defects where id in (:'cz', :'n1')), 'Firma B sieht keine Fälle von Firma A');

-- ---------- 4. Abschluss Kunde ohne 8D: Pflichtgrund ab 15 Zeichen ----------
:AS_BEAR
insert into public.defects (org_id, article, error_type, location, description, direction) values (:ORG_A, 'Z1 Kunde zu', 'Kratzer', 'Montage', 'Kunde sofort', 'kunde') returning id as ks \gset
select public.t_err($$select public.defect_close_direct('$$ || :'ks' || $$', 'Nachgearbeitet', 'Einzelfall')$$, 'mind. 15', 'Kunde: Sofort-Abschluss mit kurzem Grund abgelehnt');
select public.t_ok((select status = 'freigegeben' from public.defect_close_direct(:'ks', 'Ersatz geliefert', 'Kunde bestätigt telefonisch, kein 8D gewünscht')), 'Kunde: Sofort-Abschluss mit Pflichtgrund');
insert into public.defects (org_id, article, error_type, location, description, direction) values (:ORG_A, 'Z1 Kunde kurz', 'Kratzer', 'Montage', 'Kunde kurzer Weg', 'kunde') returning id as kk \gset
select (public.analysis_start(:'kk')).id as akk \gset
update public.analyses set root_cause = 'Verpackung unzureichend' where id = :'akk';
insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due) values (:ORG_A, 'analysis', :'akk', 'Analyse', 'Verpackung ändern', 'A. Beispiel', current_date + 14) returning id as mkk \gset
select public.t_err($$select public.analysis_close_short('$$ || :'akk' || $$')$$, 'Kundenreklamation ohne 8D', 'Kunde: kurzer Weg ohne Grund (1 Argument) abgelehnt');
select public.t_err($$select public.analysis_close_short('$$ || :'akk' || $$', 'zu kurz')$$, 'mindestens 15', 'Kunde: kurzer Weg mit zu kurzem Grund abgelehnt');
select public.t_ok((select short_closed_at is not null and short_reason = 'Kunde akzeptiert die Maßnahme ohne 8D' from public.analysis_close_short(:'akk', 'Kunde akzeptiert die Maßnahme ohne 8D')), 'Kunde: kurzer Weg mit Pflichtgrund');
update public.measures set done_at = now() where id = :'mkk';
select public.t_ok((select status = 'freigegeben' and closure ->> 'kind' = 'kurz' and closure ->> 'reason' = 'Kunde akzeptiert die Maßnahme ohne 8D' from public.defects where id = :'kk'), 'Kunde: Begründung steht im Abschluss der Meldung');
insert into public.defects (org_id, article, error_type, location, description, direction) values (:ORG_A, 'Z1 intern kurz', 'Kratzer', 'Montage', 'intern kurzer Weg', 'intern') returning id as ik \gset
select (public.analysis_start(:'ik')).id as aik \gset
update public.analyses set root_cause = 'Werkzeug verschlissen' where id = :'aik';
insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due, done_at) values (:ORG_A, 'analysis', :'aik', 'Analyse', 'Werkzeug tauschen', 'A. Beispiel', current_date + 14, now()) returning id as mik \gset
select public.t_ok((select short_closed_at is not null from public.analysis_close_short(:'aik')), 'intern: kurzer Weg ohne Zusatzgrund (1 Argument) wie bisher');

-- ---------- 5. Lieferanten-Verweis am 8D ----------
:AS_BEAR
insert into public.defects (org_id, article, error_type, location, description, direction, supplier_id) values (:ORG_A, 'Z1 Lieferant', 'Kratzer', 'Wareneingang', 'Lieferantenfall', 'lieferant', :'s1') returning id as dl \gset
select (public.analysis_start(:'dl')).id as al \gset
select (public.report_create(:'al', '{"title":"Lieferant 8D"}')).id as rl \gset
select public.t_ok((select supplier_id = :'s1' from public.reports_8d where id = :'rl'), '8D übernimmt supplier_id des Falls (Standard beim Anlegen)');
update public.defects set supplier_id = :'s2' where id = :'dl';
select public.t_ok((select supplier_id = :'s2' from public.reports_8d where id = :'rl'), 'Unfreigegebener 8D folgt der Verursacher-Änderung (defects.supplier_id ist die Wahrheit)');
:AS_FREI
select (public.report_set_status(:'rl', 'freigegeben')).status as rst \gset
:OP
select md5(to_jsonb(r)::text) as rl_before from public.reports_8d r where id = :'rl' \gset
:AS_BEAR
update public.defects set supplier_id = :'s1' where id = :'dl';
:OP
select public.t_ok((select md5(to_jsonb(r)::text) = :'rl_before' and supplier_id = :'s2' and status = 'freigegeben' from public.reports_8d r where id = :'rl'), 'Freigegebener 8D bleibt unverändert (nur defects.supplier_id folgt)');
select public.t_ok((select supplier_id = :'s1' from public.defects where id = :'dl'), 'Verursacher am Fall geändert');
:AS_BEAR
insert into public.defects (org_id, article, error_type, location, description, direction) values (:ORG_A, 'Z1 ohne Lieferant', 'Kratzer', 'Montage', 'intern', 'intern') returning id as di \gset
select (public.analysis_start(:'di')).id as ai \gset
select (public.report_create(:'ai', '{"title":"intern"}')).id as ri \gset
select public.t_ok((select supplier_id is null from public.reports_8d where id = :'ri'), '8D ohne Verursacher: supplier_id leer');

-- ---------- 6. Kundenfassung ----------
:AS_BEAR
insert into public.defects (org_id, article, batch, qty, error_type, location, description, direction, customer) values
  (:ORG_A, 'Z1 Gehäuse', 'C-77', 12, 'Kratzer', 'Montage', 'CANARY-DESC interne Beschreibung', 'kunde', 'Muster Kunde AG') returning id as dk \gset
select (public.analysis_start(:'dk')).id as ak \gset
select (public.report_create(:'ak', '{"title":"CANARY-TITEL","supplier":"Muster Stahl Z1","d1_team":"CANARY-TEAM","d1_leader":"CANARY-LEITER","d3_customer":"CANARY-D3C","d3_containment":"CANARY-D3","d4_root_cause":"CANARY-D4","d8_text":"CANARY-D8","sponsor":"CANARY-SPONSOR"}')).id as rk \gset
select public.t_err($$select public.customer_view_start('$$ || :'rl' || $$')$$, 'nur bei Richtung', 'Kundenfassung nur bei Richtung kunde');
:AS_LES
select public.t_err($$select public.customer_view_start('$$ || :'rk' || $$')$$, 'Berechtigung', 'Leser beginnt keine Kundenfassung');
:AS_BEAR
select (public.customer_view_start(:'rk')).id as v1 \gset
select public.t_ok((public.customer_view_start(:'rk')).id = :'v1', 'Start liefert den vorhandenen Entwurf');
select public.t_ok((select status = 'entwurf' and version is null and hash is null and report_nr = (select nr from public.reports_8d where id = :'rk')
                    and (select array_agg(k order by k) from jsonb_object_keys(head) k) = array['article', 'batch', 'customer', 'nr', 'qty'] and head ->> 'customer' = 'Muster Kunde AG'
                    from public.report_customer_views where id = :'v1'), 'Entwurf: feste Kopfdaten (nr, Kunde, Artikel, Charge, Menge), kein Siegel');
select public.t_err($$insert into public.report_customer_views (org_id, report_id) values ('$$ || :ORG_A || $$', '$$ || :'rk' || $$')$$, 'permission|customer_view_start', 'Direkter Insert abgelehnt');
select public.t_err($$update public.report_customer_views set status = 'freigegeben' where id = '$$ || :'v1' || $$'$$, 'permission', 'Status nicht direkt änderbar');
select public.t_err($$update public.report_customer_views set head = '{"x":1}' where id = '$$ || :'v1' || $$'$$, 'permission', 'Kopfdaten nicht direkt änderbar');
update public.report_customer_views set d2_problem = 'Oberfläche des Gehäuses ist verkratzt, Charge C-77.', d3_containment = 'Betroffene Teile aussortiert, Ersatzlieferung eingeleitet.',
  contact_person = 'M. Beispiel' where id = :'v1';
select public.t_ok((select d2_problem like 'Oberfläche%' and contact_function = 'Qualitätsmanagement' and contact_person = 'M. Beispiel' from public.report_customer_views where id = :'v1'), 'Entwurf bearbeiten (Funktion Standard, optional eine Ansprechperson)');
:AS_LES
update public.report_customer_views set d2_problem = 'Leser ändert' where id = :'v1';
select public.t_ok((select d2_problem like 'Oberfläche%' from public.report_customer_views where id = :'v1'), 'Leser kann den Entwurf nicht ändern');
select public.t_ok(public.customer_view_scan(:'v1') = '[]'::jsonb, 'Warn-Scan: sauberer Text ohne Hinweise');
:AS_BEAR
update public.report_customer_views set d4_cause = 'Wir haben bei Muster Stahl Z1 für 120 EUR eingekauft, Einkaufspreis 3,50 €, interne Notiz, USD und CHF auch.' where id = :'v1';
select public.t_ok((select count(*) filter (where e ->> 'kind' = 'lieferant' and e ->> 'term' = 'Muster Stahl Z1') = 1
                    and count(*) filter (where e ->> 'kind' = 'betrag' and e ->> 'term' = '€') = 1 and count(*) filter (where e ->> 'kind' = 'betrag' and e ->> 'term' = 'EUR') = 1
                    and count(*) filter (where e ->> 'kind' = 'betrag' and e ->> 'term' = 'CHF') = 1 and count(*) filter (where e ->> 'kind' = 'betrag' and e ->> 'term' = 'USD') = 1
                    and count(*) filter (where e ->> 'term' = 'Einkaufspreis') = 1 and count(*) filter (where e ->> 'term' = 'intern') = 1
                    from jsonb_array_elements(public.customer_view_scan(:'v1')) e), 'Warn-Scan: Lieferantenname, €, EUR, CHF, USD, Einkaufspreis, intern');
update public.report_customer_views set d4_cause = 'Das Ergebnis ist international gleich; Euro und Eurozone sind keine Treffer.' where id = :'v1';
select public.t_ok(public.customer_view_scan(:'v1') = '[]'::jsonb, 'Warn-Scan: „international“, „Euro“ sind kein Treffer');
update public.report_customer_views set d4_cause = 'Hinweis: 120 EUR im Text.' where id = :'v1';
-- Freigabe
select public.t_err($$select public.customer_view_release('$$ || :'v1' || $$', 'zwischen', true)$$, 'Freigabe-Recht', 'Bearbeiter ohne Freigabe-Recht kann nicht freigeben');
:AS_FREI
select public.t_err($$select public.customer_view_release('$$ || :'v1' || $$', 'zwischen', false)$$, 'Warn-Scan', 'Warn-Scan-Hinweise ohne Bestätigung blockieren');
select public.t_err($$select public.customer_view_release('$$ || :'v1' || $$', 'sonstiges', true)$$, 'Typ', 'Unbekannter Typ abgelehnt');
:AS_BEAR
update public.report_customer_views set d4_cause = 'Ursache war eine unzureichende Verpackung beim Versand.' where id = :'v1';
:AS_FREI
select public.t_err($$select public.customer_view_release('$$ || :'v1' || $$', 'abschluss', false)$$, 'Abschlussbericht braucht', 'Abschlussbericht ohne D5/D8 abgelehnt');
select public.t_ok((select status = 'freigegeben' and version = 1 and kind = 'zwischen' and hash ~ '^[0-9a-f]{64}$' and not self_released and released_by <> '' and scan_hits = 0 and not scan_ack
                    from public.customer_view_release(:'v1', 'zwischen', false)), 'Freigabe Stand 1 „Zwischenbericht“: SHA-256, keine Selbstfreigabe');
select public.t_ok((select release_body::jsonb -> 'sections' ->> 'd2' like 'Oberfläche%' and release_body::jsonb ->> 'version' = '1' and release_body::jsonb ->> 'selfReleased' = 'false' from public.report_customer_views where id = :'v1'), 'Siegeltext enthält Inhalt, Stand und Markierung');
:OP
select public.t_err($$update public.report_customer_views set d2_problem = 'Nachträglich' where id = '$$ || :'v1' || $$'$$, 'unveränderlich', 'Freigegebene Fassung nicht änderbar (auch nicht vom Betreiber)');
:AS_BEAR
-- Canary: nichts Internes in Fassung und öffentlichem Auszug
select public.t_ok((select position('CANARY' in to_jsonb(v)::text) = 0 from public.report_customer_views v where v.id = :'v1') and position('CANARY' in public.customer_view_public(:'v1')::text) = 0
                    and position('Muster Stahl' in public.customer_view_public(:'v1')::text) = 0 and position('Muster Stahl' in (select to_jsonb(v)::text from public.report_customer_views v where v.id = :'v1')) = 0,
                   'Whitelist: keine internen Texte (Titel, Team, Leiter, D3–D8, Sponsor, Lieferant) in Fassung und Auszug');
select public.t_ok((select array_agg(k order by k) from jsonb_object_keys(public.customer_view_public(:'v1')) k) = array['contactFunction', 'contactPerson', 'hash', 'head', 'kind', 'releasedAt', 'report', 'sections', 'status', 'version']
                    and (select array_agg(k order by k) from jsonb_object_keys(public.customer_view_public(:'v1') -> 'sections') k) = array['d2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8']
                    and (select array_agg(k order by k) from jsonb_object_keys(public.customer_view_public(:'v1') -> 'head') k) = array['article', 'batch', 'customer', 'nr', 'qty'], 'Kunden-RPC liefert exakt die erlaubten Schlüssel');
-- zweiter Stand
select (public.customer_view_start(:'rk')).id as v2 \gset
select public.t_ok(:'v2' <> :'v1' and (select status = 'entwurf' and d2_problem like 'Oberfläche%' and version is null from public.report_customer_views where id = :'v2'), 'Neuer Entwurf startet mit dem Text des letzten Stands');
update public.report_customer_views set d4_cause = 'Ursache war eine unzureichende Verpackung beim Versand.', d5_actions = 'Neue Verpackung mit Zwischenlagen eingeführt.', d6_effect = 'Drei Lieferungen ohne Beanstandung.',
  d7_prevention = 'Verpackungsanweisung angepasst.', d8_closing = 'Wir bedanken uns für die Geduld.' where id = :'v2';
:AS_FREI
select public.t_ok((select version = 2 and kind = 'abschluss' and status = 'freigegeben' from public.customer_view_release(:'v2', 'abschluss', false)), 'Freigabe Stand 2 „Abschlussbericht“');
select public.t_ok((select count(*) = 2 and count(*) filter (where status = 'freigegeben') = 2 and min(version) = 1 and max(version) = 2 from public.report_customer_views where report_id = :'rk'), 'Beide Stände bleiben unveränderlich nebeneinander');
select public.t_ok((select bool_and(ok) and count(*) >= 2 from public.customer_view_verify(:ORG_A) where nr = (select nr from public.reports_8d where id = :'rk')), 'Prüfung: beide Siegel stimmen');
-- Manipulation wird erkannt
:OP
alter table public.report_customer_views disable trigger ab_guard;
update public.report_customer_views set d2_problem = 'Manipuliert' where id = :'v1';
alter table public.report_customer_views enable trigger ab_guard;
:AS_FREI
select public.t_ok((select count(*) filter (where not ok) = 1 from public.customer_view_verify(:ORG_A) where nr = (select nr from public.reports_8d where id = :'rk')), 'Manipulation an Stand 1 wird erkannt');
:OP
alter table public.report_customer_views disable trigger ab_guard;
update public.report_customer_views set d2_problem = 'Oberfläche des Gehäuses ist verkratzt, Charge C-77.' where id = :'v1';
alter table public.report_customer_views enable trigger ab_guard;
:AS_FREI
select public.t_ok((select bool_and(ok) from public.customer_view_verify(:ORG_A) where nr = (select nr from public.reports_8d where id = :'rk')), 'Nach Rückbau wieder gültig');
-- nachträgliche Kundenfassung zu bereits freigegebenem 8D, 8D bleibt unberührt
:AS_FREI
select (public.report_set_status(:'rk', 'freigegeben')).status as rkst \gset
:OP
select md5(to_jsonb(r)::text) as rk_before from public.reports_8d r where id = :'rk' \gset
:AS_BEAR
select (public.customer_view_start(:'rk')).id as v3 \gset
update public.report_customer_views set d8_closing = 'Nachträglich ergänzt nach Abschluss des 8D.' where id = :'v3';
:OP
select public.t_ok((select md5(to_jsonb(r)::text) = :'rk_before' from public.reports_8d r where id = :'rk'), 'Nachträgliche Kundenfassung zu freigegebenem 8D: 8D unverändert');
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and entity_type = 'kundenfassung' and text like '%Stand 2 (Abschlussbericht) für Kunden freigegeben%SHA-256%'), 'Audit-Trail: Freigabe mit Siegel');
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and entity_type = 'kundenfassung' and action = 'insert'), 'Audit-Trail: Entwurf angelegt');
-- Richtung später auf intern: keine neue Kundenfassung mehr, vorhandene bleiben
:AS_BEAR
select public.t_ok((select direction = 'intern' from public.defect_set_direction(:'dk', 'intern', 'Test: Richtung ändert sich später')), 'Richtung später auf intern');
select public.t_err($$select public.customer_view_start('$$ || :'rk' || $$')$$, 'nur bei Richtung', 'Nach Richtungswechsel keine Kundenfassung mehr');
select public.t_ok((select count(*) = 3 from public.report_customer_views where report_id = :'rk'), 'Vorhandene Stände bleiben erhalten');
select public.t_ok((select direction = 'kunde' from public.defect_set_direction(:'dk', 'kunde', 'Test: wieder Kundenreklamation')), 'Richtung wieder auf kunde');

-- ---------- 7. Vier-Augen und Selbstfreigabe (Firma B: nur eine Person) ----------
:AS_B
insert into public.defects (org_id, article, error_type, location, description, direction, customer) values (:ORG_B, 'Z1 B', 'Kratzer', 'Montage', 'B-Fall', 'kunde', 'Beispiel Kunde') returning id as bd \gset
select (public.analysis_start(:'bd')).id as ba \gset
select (public.report_create(:'ba', '{"title":"B"}')).id as br \gset
select (public.customer_view_start(:'br')).id as bv \gset
update public.report_customer_views set d2_problem = 'Problembeschreibung für den Kunden B.', d3_containment = 'Sofortmaßnahme B eingeleitet.' where id = :'bv';
select public.t_ok((select self_released and status = 'freigegeben' and release_body::jsonb ->> 'selfReleased' = 'true' from public.customer_view_release(:'bv', 'zwischen', false)), 'Firma B (eine Person): Selbstfreigabe erlaubt und dauerhaft markiert');
select public.t_ok((select count(*) = 0 from public.report_customer_views where org_id = :ORG_A), 'Firma B sieht keine Fassungen von Firma A');
:AS_FREI
select (public.customer_view_start(:'rk')).id as v4 \gset
update public.report_customer_views set d2_problem = 'Selbstfreigabe-Test in Firma A, zweite Person vorhanden.', d3_containment = 'Sofortmaßnahmen laufen.' where id = :'v4';
select public.t_err($$select public.customer_view_release('$$ || :'v4' || $$', 'zwischen', false)$$, 'Vier-Augen', 'Firma A mit mehreren Personen: keine Selbstfreigabe');
:AS_HOST
select public.t_ok((select status = 'freigegeben' and not self_released from public.customer_view_release(:'v4', 'zwischen', false)), 'Zweite Person gibt frei: keine Selbstfreigabe');
:AS_ANON
select public.t_err($$select public.customer_view_public('00000000-0000-0000-0000-000000000000')$$, 'permission denied', 'anon: Auszug nicht aufrufbar');
:OP
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette Firma A gültig');
select public.t_ok((select ok from public.audit_verify(:ORG_B)), 'Audit-Kette Firma B gültig');
\o
select 'Alle Tests bestanden (Z1 Richtung und Kundenfassung)';
