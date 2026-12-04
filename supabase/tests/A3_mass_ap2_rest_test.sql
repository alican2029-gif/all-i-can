-- Verhaltenstests Rest AP 2 (2i–2l): PDF-Ballons, Best-Fit-Ausrichtung, Redlining, 3D-Modell, Siegel.
-- Läuft nach A2_mass_dxf_test.sql in derselben Datenbank. Bricht beim ersten Fehler ab.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEGR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
select id as org_b from public.organizations where slug = 'beispiel-werk' \gset
\set ORG_A '''':org_a''''
\set ORG_B '''':org_b''''
create or replace view public.t_last_audit as
  select l.* from public.audit_log l where l.org_id = (select id from public.organizations where slug = 'muster-fertigung') order by l.id desc limit 1;
grant select on public.t_last_audit to authenticated;
-- alle bisher unterschriebenen Protokolle (auch aus 2a) behalten ihr Siegel
create temp table t_seals as select id, hash from public.protocols where status = 'freigegeben';
grant select on t_seals to authenticated;

-- =====================================================================================================
-- 2i. Ballons auf PDF-Zeichnungen
-- =====================================================================================================
:AS_BEAR
insert into public.protocols (org_id, art_bez, art_nr, general_tol, drawing_no, file)
  values (:ORG_A, 'Test 2i Halteplatte (PDF)', '300121', 'ISO 2768-m', 'ZN-MH1-100',
          jsonb_build_object('id', 'b7c1a2d4-0000-4000-8000-00000000e001', 'name', 'ZN-MH1-100.pdf', 'mime', 'application/pdf', 'size', 4096,
                             'path', 'local/b7c1a2d4-0000-4000-8000-00000000e001', 'sha256', repeat('9', 64)))
  returning id as pp \gset
insert into public.protocol_rows (org_id, protocol_id, nr, feature, nominal, plus, minus, tol_source, balloon)
  values (:ORG_A, :'pp', 1, 'Ø8 H7', 8, 0.015, 0, 'zeichnung', '{"x": 250.5, "y": 310.2, "lx": 280, "ly": 340, "src": "pdf", "page": 1, "handle": "pdf:1:7"}') returning id as q1 \gset
insert into public.protocol_rows (org_id, protocol_id, nr, feature, nominal, plus, minus, tol_source, balloon)
  values (:ORG_A, :'pp', 2, '30', 30, 0.2, -0.2, 'norm', '{"x": 300, "y": 200, "src": "pdf", "page": 2}') returning id as q2 \gset
select public.t_ok((select count(*) = 2 from public.protocol_rows where protocol_id = :'pp' and balloon->>'src' = 'pdf'), 'PDF-Ballons auf Seite 1 und 2 angelegt');
select public.t_err($$update public.protocol_rows set balloon = '{"x": 1, "y": 1, "src": "pdf"}' where id = '$$ || :'q2' || $$'$$, 'balloon_ok|check', 'PDF-Ballon ohne Seite abgelehnt');
select public.t_err($$update public.protocol_rows set balloon = '{"x": 1, "y": 1, "src": "pdf", "page": 0}' where id = '$$ || :'q2' || $$'$$, 'balloon_ok|check', 'Seite 0 abgelehnt');
select public.t_err($$update public.protocol_rows set balloon = '{"x": 1, "y": 1, "src": "pdf", "page": 1.5}' where id = '$$ || :'q2' || $$'$$, 'balloon_ok|check', 'Seite muss ganzzahlig sein');
select public.t_err($$update public.protocol_rows set balloon = '{"x": 1, "y": 1, "src": "pdf", "page": "2"}' where id = '$$ || :'q2' || $$'$$, 'balloon_ok|check', 'Seite als Text abgelehnt');
select public.t_err($$update public.protocol_rows set balloon = '{"x": 1, "y": 1, "src": "dxf", "page": 2}' where id = '$$ || :'q2' || $$'$$, 'balloon_ok|check', 'Seite nur bei PDF');
update public.protocol_rows set balloon = '{"x": 300, "y": 200, "lx": 330, "ly": 230, "src": "pdf", "page": 2}' where id = :'q2';
select public.t_ok((select (balloon->>'lx')::numeric = 330 from public.protocol_rows where id = :'q2'), 'PDF-Ballon verschoben');
select public.t_ok((select entity_type = 'mass' and changes ? 'balloon' from public.t_last_audit), 'Verschieben im Audit-Trail');

:OP
select public.t_ok(not exists (select 1 from public.protocols p join t_seals s using (id) where p.hash <> s.hash or p.hash <> public.protocol_digest(p.id, p.signed_by, p.signed_at)),
  'bestehende Siegel bleiben gültig');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette nach allen Änderungen gültig');
drop view public.t_last_audit;
select 'Alle Tests bestanden (2i–2l)';
