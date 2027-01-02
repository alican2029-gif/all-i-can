-- Verhaltenstests: 8D-JSON-Defaults (Migration 20270102100000). Läuft nach Z2.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;
\set OP 'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_HOST 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}'', false); set role authenticated;'
:OP
\o /dev/null
-- Demo-Form: is_not nur „was“, d7_checks leer, decision nur goal
select * from public.report_json_fill('{"was":{"is":"X"}}', '{}', '{"goal":"Z"}') \gset f_
\o
select public.t_ok((:'f_is_not'::jsonb -> 'wo' ->> 'is') = '' and (:'f_is_not'::jsonb -> 'was' ->> 'is') = 'X', 'is_not: fehlende Zeilen ergänzt, vorhandene bleiben');
select public.t_ok((select count(*) = 4 from jsonb_object_keys(:'f_is_not'::jsonb)), 'is_not hat alle vier Zeilen');
select public.t_ok((select count(*) = 5 from jsonb_object_keys(:'f_d7_checks'::jsonb)) and (:'f_d7_checks'::jsonb -> 'fmea' ->> 'state') = 'offen', 'd7_checks: alle fünf Punkte, Status offen');
select public.t_ok((:'f_decision'::jsonb ->> 'goal') = 'Z' and jsonb_array_length(:'f_decision'::jsonb -> 'soll') = 4 and jsonb_array_length(:'f_decision'::jsonb -> 'variants') = 3, 'decision: Ziel bleibt, Varianten/Kriterien ergänzt');
select public.t_ok((select (public.report_json_fill(null, '"x"', '[]')).is_not ->> 'was') is not null, 'kaputte Typen (null, Text, Array) ergeben gültige Defaults');
-- null-Werte und falsche Listentypen
select public.t_ok((select (is_not -> 'was' ->> 'is') = '' and (d7_checks -> 'fmea' ->> 'state') = 'offen' and jsonb_array_length(decision -> 'must') = 3 and (decision ->> 'goal') = ''
  from public.report_json_fill('{"was":{"is":null}}', '{"fmea":{"state":null}}', '{"goal":null,"must":null,"soll":"x"}')), 'null in Unterfeldern und falsche Listentypen → Standardwerte');
-- Alle 8D, die Demo-Befüllung und report_create in diesem Testlauf angelegt haben, sind vollständig
select public.t_ok((select count(*) > 0 and bool_and(is_not ?& array['was','wo','wann','wieviel'] and d7_checks ?& array['fmea','prozess','fehlermatrix','pruef','transfer'] and decision ?& array['goal','variants','must','soll'])
  from public.reports_8d), 'Demo-Befüllung neuer Firmen und report_create: 8D vollständig');
select public.t_ok(exists (select 1 from public.reports_8d where title = 'Lochabstand Motorhalter MH-1' and (is_not -> 'was' ->> 'is') = 'Lochabstand zu groß an MH-1' and (is_not -> 'wo' ->> 'is') = ''), 'Demo-8D einer neuen Firma ist ergänzt, Inhalte bleiben');
-- Teil-Update wird ergänzt; Status-/Freigabeänderung fasst die Felder nicht an (Rollback danach)
begin;
select id as rid from public.reports_8d where status <> 'freigegeben' order by id limit 1 \gset
select public.qual_begin() as qb \gset
update public.reports_8d set is_not = '{"wo":{"is":"Linie 2"}}', d7_checks = '{}' where id = :'rid';
select public.t_ok((select (is_not -> 'wo' ->> 'is') = 'Linie 2' and (is_not -> 'was' ->> 'is') = '' and (d7_checks -> 'pruef' ->> 'state') = 'offen' from public.reports_8d where id = :'rid'), 'Teil-Update bleibt vollständig');
alter table public.reports_8d disable trigger ad_json_defaults;
update public.reports_8d set d7_checks = '{}' where id = :'rid';
alter table public.reports_8d enable trigger ad_json_defaults;
update public.reports_8d set status = case when status = 'in_pruefung' then 'in_arbeit' else 'in_pruefung' end where id = :'rid';
select public.t_ok((select d7_checks = '{}' from public.reports_8d where id = :'rid'), 'Statuswechsel ändert die Felder nicht');
rollback;
-- Teilangaben je Punkt bleiben
select public.t_ok(((select d7_checks from public.report_json_fill('{}', '{"fmea":{"state":"erledigt"}}', '{}')) -> 'fmea' ->> 'owner') = '' and ((select d7_checks from public.report_json_fill('{}', '{"fmea":{"state":"erledigt"}}', '{}')) -> 'fmea' ->> 'state') = 'erledigt', 'd7: Teilangaben bleiben, Rest ergänzt');
-- kein Zugriff von außen
:AS_HOST
select public.t_ok(not has_function_privilege('authenticated', 'public.report_json_fill(jsonb, jsonb, jsonb)', 'execute') and not has_function_privilege('anon', 'public.report_json_fill(jsonb, jsonb, jsonb)', 'execute'), 'Hilfsfunktion nicht direkt aufrufbar');
:OP
select public.t_ok(exists (select 1 from pg_trigger where tgname = 'ad_json_defaults' and tgrelid = 'public.reports_8d'::regclass), 'Trigger ad_json_defaults vorhanden');
-- Foto freiwillig (20270102120000)
select public.t_ok((select def = 'aus' and allowed = '{aus,anlegen,abschliessen}'::text[] from public.required_catalog() where form = 'defect' and field = 'photos'), 'Foto: Standard freiwillig, Firma kann es verlangen');
select public.t_ok(has_function_privilege('authenticated', 'public.required_catalog()', 'execute') and not has_function_privilege('anon', 'public.required_catalog()', 'execute'), 'required_catalog: Rechte unverändert');
select public.t_ok((select 'image/png' = any (allowed_mime_types) and not allowed_mime_types && array['image/svg+xml','text/html','application/octet-stream'] and not public from storage.buckets where id = 'files'), 'Bucket files: Typliste gesetzt, ohne SVG/HTML/octet-stream');
select 'Alle Tests bestanden (Z3 8D-JSON-Defaults)';
