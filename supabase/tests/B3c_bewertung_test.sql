-- Verhaltenstests AP 3c (Bewertungsregel, Jahres-Scorecard mit Siegel). Läuft nach B3b in derselben Datenbank.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEGR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
select id as org_b from public.organizations where slug = 'beispiel-werk' \gset
\set ORG_A '''':org_a''''
select id as s1 from public.suppliers where org_id = :ORG_A and nr = '70001' \gset
select id as sb1 from public.suppliers where org_id = :'org_b' limit 1 \gset

-- ---------- Bewertungsregel ----------
:AS_BEAR
select public.t_err($$select public.supplier_rules_save('$$ || :'org_a' || $$', 'rating', '{"w_quality":60,"w_audit":25,"w_delivery":15,"ppm_good":100,"ppm_bad":5000,"a_min":80,"b_min":60}')$$, 'dürfen', 'Bearbeiter ändert keine Bewertung');
:AS_FREI
select public.supplier_rules_save(:ORG_A, 'rating', '{"w_quality":60,"w_audit":25,"w_delivery":15,"ppm_good":100,"ppm_bad":5000,"a_min":80,"b_min":60}', 'Bewertungsregel') as r1 \gset
select public.t_ok((select supplier_rules ? 'rating' and supplier_rules ? 'repeat' from public.org_settings where org_id = :ORG_A), 'Bewertung gespeichert, Wiederholfehler-Regel bleibt');
select public.t_err($$select public.supplier_rules_save('$$ || :'org_a' || $$', 'rating', '{"w_quality":60,"w_audit":30,"w_delivery":15,"ppm_good":100,"ppm_bad":5000,"a_min":80,"b_min":60}')$$, 'Summe', 'Gewichte müssen 100 ergeben');
select public.t_err($$select public.supplier_rules_save('$$ || :'org_a' || $$', 'rating', '{"w_quality":60,"w_audit":25,"w_delivery":15,"ppm_good":100,"ppm_bad":50,"a_min":80,"b_min":60}')$$, 'PPM', 'PPM-Grenzen geprüft');
select public.t_err($$select public.supplier_rules_save('$$ || :'org_a' || $$', 'rating', '{"w_quality":60,"w_audit":25,"w_delivery":15,"ppm_good":100,"ppm_bad":5000,"a_min":60,"b_min":60}')$$, 'Klassengrenzen', 'A über B');
select public.t_err($$select public.supplier_rules_save('$$ || :'org_a' || $$', 'rating', '{"w_quality":60.5,"w_audit":24.5,"w_delivery":15,"ppm_good":100,"ppm_bad":5000,"a_min":80,"b_min":60}')$$, 'ganze Zahlen', 'nur ganze Zahlen');

-- ---------- Scorecard ----------
\set SNAP '''{"supplier":{"id":"':s1'","nr":"70001","name":"Gusswerk Ost AG"},"year":2026,"kpi":{"ppm":1200},"rating":{"class":"B","total":72.5}}'''
:AS_BEAR
select public.t_err($$select public.supplier_scorecard_release('$$ || :'org_a' || $$', '$$ || :'s1' || $$', 2026, '', $$ || quote_literal(:SNAP) || $$)$$, 'QM-Leitung', 'Bearbeiter gibt keine Scorecard frei');
:AS_FREI
select public.t_err($$select public.supplier_scorecard_release('$$ || :'org_a' || $$', '$$ || :'s1' || $$', 2025, '', $$ || quote_literal(:SNAP) || $$)$$, 'Ungültiger', 'Jahr im Stand muss passen');
select public.t_err($$select public.supplier_scorecard_release('$$ || :'org_a' || $$', '$$ || :'sb1' || $$', 2026, '', '{}')$$, 'nicht gefunden', 'Lieferant einer anderen Firma');
select public.t_err($$select public.supplier_scorecard_release('$$ || :'org_a' || $$', '$$ || :'s1' || $$', 2999, '', '{}')$$, 'Jahr', 'Zukunftsjahr abgelehnt');
select * from public.supplier_scorecard_release(:ORG_A, :'s1', 2026, '', :SNAP) \gset c_
select public.t_ok(:'c_version' = '1' and :'c_class' = 'B' and :'c_score' = '72.5', 'Version 1, Klasse und Punkte aus dem Stand');
select public.t_ok(:'c_hash' = public.supplier_scorecard_digest(:'s1', 2026, 1, :SNAP, :'c_by_name', :'c_released_at', ''), 'Siegel nach Formel der App');
select public.t_err($$select public.supplier_scorecard_release('$$ || :'org_a' || $$', '$$ || :'s1' || $$', 2026, '', $$ || quote_literal(:SNAP) || $$)$$, 'Begründung', 'neue Version nur mit Begründung');
select (public.supplier_scorecard_release(:ORG_A, :'s1', 2026, 'Reklamation nachträglich zugeordnet', :SNAP)).version as v2 \gset
select public.t_ok(:'v2' = '2', 'Version 2 mit Begründung');
select public.t_err($$update public.supplier_scorecards set score = 99 where id = '$$ || :'c_id' || $$'$$, 'nur über|unveränderlich|permission', 'Scorecard unveränderlich');
select public.t_err($$insert into public.supplier_scorecards (org_id, supplier_id, year, version, released_at, by_name, snap, hash) values ('$$ || :'org_a' || $$', '$$ || :'s1' || $$', 2026, 9, '2026-01-01T00:00:00.000Z', 'x', '{}', repeat('a', 64))$$, 'nur über|permission', 'kein direktes Anlegen');
select public.t_err($$delete from public.supplier_scorecards where id = '$$ || :'c_id' || $$'$$, 'permission|Löschen', 'nicht löschbar');
select public.t_ok((select bool_and(ok) and count(*) = 2 from public.supplier_scorecard_verify(:ORG_A)), 'Siegel am Server bestätigt');
:AS_BEGR
select public.t_ok((select count(*) = 0 from public.supplier_scorecards), 'Melder sieht keine Scorecards');
:OP
select public.t_ok((select text like 'Scorecard 2026 freigegeben – Version 2, Klasse B (72,5 Punkte)%' from public.audit_log where org_id = :ORG_A and entity_type = 'lieferant' order by id desc limit 1), 'Freigabe im Lieferanten-Audit');
select public.t_err($$update public.supplier_scorecards set score = 99$$, 'nur über', 'auch der Betreiber ändert nicht direkt');
alter table public.supplier_scorecards disable trigger user;
update public.supplier_scorecards set snap = replace(snap, '72.5', '92.5') where id = :'c_id';
alter table public.supplier_scorecards enable trigger user;
:AS_FREI
select public.t_ok((select not ok from public.supplier_scorecard_verify(:ORG_A) where id = :'c_id'), 'Manipulation an der Datenbank wird erkannt');
:OP
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (3c)';
