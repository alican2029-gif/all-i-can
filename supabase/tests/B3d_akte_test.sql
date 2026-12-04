-- Verhaltenstests AP 3d (Maßnahmen am Lieferanten). Läuft nach B3c in derselben Datenbank.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEGR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
select id as org_b from public.organizations where slug = 'beispiel-werk' \gset
\set ORG_A '''':org_a''''
select id as s1 from public.suppliers where org_id = :ORG_A and nr = '70001' \gset
select id as s_off from public.suppliers where org_id = :ORG_A and not active limit 1 \gset
select id as sb1 from public.suppliers where org_id = :'org_b' limit 1 \gset

:AS_BEAR
insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due) values (:ORG_A, 'lieferant', :'s1', 'Lieferant', 'Eskalationsgespräch Gusswerk Ost', 'M. Muster', current_date + 14) returning id as m1 \gset
select public.t_ok((select count(*) = 1 from public.capa_all where id = :'m1' and ref_type = 'lieferant'), 'Lieferanten-Maßnahme im Maßnahmen-Cockpit');
select public.t_err($$insert into public.measures (org_id, ref_type, ref_id, phase, title) values ('$$ || :'org_a' || $$', 'lieferant', gen_random_uuid()::text, 'Lieferant', 'Unbekannt')$$, 'unbekannt', 'unbekannter Lieferant abgelehnt');
select public.t_err($$insert into public.measures (org_id, ref_type, ref_id, phase, title) values ('$$ || :'org_a' || $$', 'lieferant', '$$ || :'sb1' || $$', 'Lieferant', 'Fremd')$$, 'unbekannt', 'Lieferant einer anderen Firma abgelehnt');
select public.t_err($$insert into public.measures (org_id, ref_type, ref_id, phase, title) values ('$$ || :'org_a' || $$', 'lieferant', '$$ || :'s_off' || $$', 'Lieferant', 'Deaktiviert')$$, 'deaktiviert', 'deaktivierter Lieferant abgelehnt');
select public.t_err($$insert into public.measures (org_id, ref_type, ref_id, phase, title) values ('$$ || :'org_a' || $$', 'lieferant', 'kein-uuid', 'Lieferant', 'Text')$$, 'unbekannt', 'ref_id muss eine Lieferanten-ID sein');
select public.t_err($$insert into public.measures (org_id, ref_type, ref_id, phase, title) values ('$$ || :'org_a' || $$', 'lieferant', '$$ || :'s1' || $$', 'D5', 'Falsche Phase')$$, 'check', 'Phase passt zum Bezug');
select public.t_err($$update public.measures set ref_id = '$$ || :'s_off' || $$' where id = '$$ || :'m1' || $$'$$, 'fest', 'Bezug bleibt fest');
update public.measures set done_at = now() where id = :'m1';
select public.t_ok((select done_at is not null from public.measures where id = :'m1'), 'Lieferanten-Maßnahme erledigen');
:AS_BEGR
select public.t_err($$insert into public.measures (org_id, ref_type, ref_id, phase, title) values ('$$ || :'org_a' || $$', 'lieferant', '$$ || :'s1' || $$', 'Lieferant', 'Melder')$$, 'row-level|policy', 'Melder legt keine Maßnahme an');
:OP
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (3d)';
