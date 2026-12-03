-- Verhaltenstests AP 2a (Maßprotokoll: Ballons, Messweg, Ist-Scans, erweitertes Siegel).
-- Läuft nach 10_core … 99_abschluss in derselben Datenbank. Bricht beim ersten Fehler ab.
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

-- Formel des Siegels vor AP 2 (Stand 1f) – bestehende Siegel müssen mit der neuen Formel identisch bleiben
create or replace function public.t_digest_1f(p_protocol uuid, p_by text, p_at timestamptz) returns text language sql stable as $$
  select encode(sha256(convert_to(jsonb_build_object(
    'nr', p.nr, 'order', p.order_id, 'artBez', p.art_bez, 'artNr', p.art_nr, 'abteilung', p.abteilung, 'ersteller', p.ersteller, 'pruefling', p.pruefling,
    'lieferant', p.lieferant, 'datum', to_char(p.datum, 'YYYY-MM-DD'), 'detail', p.detail, 'drawingNo', p.drawing_no, 'drawingRev', p.drawing_rev,
    'generalTol', p.general_tol, 'crit2', p.crit2, 'file', p.file -> 'sha256',
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'nr', x.nr, 'feature', x.feature, 'kind', x.kind, 'nominal', x.nominal, 'plus', x.plus,
              'minus', x.minus, 'tolSource', x.tol_source, 'normRef', x.norm_ref, 'fit', x.fit, 'leg', x.leg, 'special', x.special, 'ist', x.ist,
              'gauge', x.gauge, 'remark', x.remark, 'release', x.release) order by x.nr, x.id)
            from public.protocol_rows x where x.protocol_id = p.id and not x.removed), '[]'),
    'by', p_by, 'at', to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))::text, 'UTF8')), 'hex')
  from public.protocols p where p.id = p_protocol
$$;
select public.t_ok((select count(*) > 0 from public.protocols where status = 'freigegeben'), 'es gibt unterschriebene Maßprotokolle aus 1f/1k');
select public.t_ok(not exists (select 1 from public.protocols p where p.status = 'freigegeben'
  and (public.t_digest_1f(p.id, p.signed_by, p.signed_at) <> public.protocol_digest(p.id, p.signed_by, p.signed_at) or p.hash <> public.protocol_digest(p.id, p.signed_by, p.signed_at))),
  'bestehende Siegel: neue Formel ergibt dieselbe Prüfsumme');

-- =====================================================================================================
-- 1. Maßprotokoll mit DXF-Zeichnung (Prüfsumme der Zeichnung im Kopf)
-- =====================================================================================================
:AS_BEAR
insert into public.protocols (org_id, art_bez, art_nr, general_tol, drawing_no, file)
  values (:ORG_A, 'Test 2a Motorhalter MH-1', '300121', 'ISO 2768-m', 'ZN-300121',
          jsonb_build_object('id', 'b7c1a2d4-0000-4000-8000-00000000d001', 'name', 'ZN-300121.dxf', 'mime', 'image/vnd.dxf', 'size', 5120,
                             'path', 'local/b7c1a2d4-0000-4000-8000-00000000d001', 'sha256', repeat('d', 64)))
  returning id as p2 \gset
insert into public.protocols (org_id, art_bez) values (:ORG_A, 'Test 2a anderes Protokoll') returning id as p3 \gset

-- ---------- Ballons ----------
insert into public.protocol_rows (org_id, protocol_id, nr, feature, nominal, plus, minus, tol_source, balloon)
  values (:ORG_A, :'p2', 1, 'Gesamtlänge', 80, 0.3, -0.3, 'norm', '{"x": 40, "y": 12.5, "lx": 40, "ly": 22, "src": "dxf", "handle": "2F1"}') returning id as r1 \gset
insert into public.protocol_rows (org_id, protocol_id, nr, feature, nominal, plus, minus, tol_source, balloon)
  values (:ORG_A, :'p2', 2, 'Bohrung Ø', 8, 0.015, 0, 'zeichnung', '{"x": 0.25, "y": 0.6, "src": "bild"}') returning id as r2 \gset
select public.t_ok((select entity_type = 'mass' and changes ? 'balloon' from public.t_last_audit), 'Ballon im Audit-Trail');
select public.t_err($$update public.protocol_rows set balloon = '{"x": 2, "y": 0.5, "src": "bild"}' where id = '$$ || :'r2' || $$'$$, 'balloon_ok|check', 'Bild-Ballon außerhalb 0..1 abgelehnt');
select public.t_err($$update public.protocol_rows set balloon = '{"x": 1, "y": 1, "src": "pdf"}' where id = '$$ || :'r2' || $$'$$, 'balloon_ok|check', 'unbekannte Quelle abgelehnt');
select public.t_err($$update public.protocol_rows set balloon = '{"x": "1", "y": 1, "src": "dxf"}' where id = '$$ || :'r2' || $$'$$, 'balloon_ok|check', 'Koordinate als Text abgelehnt');
update public.protocol_rows set balloon = '{"x": 0.3, "y": 0.6, "src": "bild"}' where id = :'r2';
select public.t_ok((select (balloon->>'x')::numeric = 0.3 from public.protocol_rows where id = :'r2'), 'Ballon verschoben');

-- ---------- Ist-Scans ----------
:AS_LES
select public.t_err($$insert into public.protocol_scans (org_id, protocol_id, name, file) values ('$$ || :'org_a' || $$', '$$ || :'p2' || $$', 'Scan', '{"id":"x1","name":"a.dxf","path":"local/x1","sha256":"$$ || repeat('a', 64) || $$"}')$$,
  'row-level|policy|permission', 'Leser lädt keinen Scan hoch');
:AS_BEAR
select public.t_err($$insert into public.protocol_scans (org_id, protocol_id, name, file) values ('$$ || :'org_a' || $$', '$$ || :'p2' || $$', 'Scan', '{"id":"x1","name":"a.dxf","path":"local/x1"}')$$,
  'check', 'Scan ohne Prüfsumme abgelehnt');
select public.t_err($$insert into public.protocol_scans (org_id, protocol_id, name, file) values ('$$ || :'org_b' || $$', '$$ || :'p2' || $$', 'Scan', '{"id":"x1","name":"a.dxf","path":"local/x1","sha256":"$$ || repeat('a', 64) || $$"}')$$,
  'Firma|row-level|policy', 'Scan nicht in fremde Firma');
insert into public.protocol_scans (org_id, protocol_id, name, sample, file, aligned_by)
  values (:ORG_A, :'p2', '  Scan Teil 1.dxf ', 'Teil 1', ('{"id":"c0000000-0000-4000-8000-0000000000s1","name":"Scan Teil 1.dxf","mime":"image/vnd.dxf","size":20480,"path":"local/c0000000-0000-4000-8000-0000000000s1","sha256":"' || repeat('a', 64) || '"}')::jsonb, 'Gefälscht')
  returning id as s1 \gset
select public.actor_name(:ORG_A) as bear \gset
select public.t_ok((select name = 'Scan Teil 1.dxf' and aligned_by is null and created_by = :'bear' from public.protocol_scans where id = :'s1'), 'Scan angelegt: Name getrimmt, Ausrichtung leer, Name vom Server');
select public.t_ok((select entity_type = 'mass' and entity_id = :'p2' and changes->>'_t' = 'protocol_scans' from public.t_last_audit), 'Scan im Audit-Trail am Maßprotokoll');
insert into public.protocol_scans (org_id, protocol_id, name, file)
  values (:ORG_A, :'p3', 'Scan fremdes Protokoll', ('{"id":"s9","name":"x.dxf","path":"local/s9","sha256":"' || repeat('b', 64) || '"}')::jsonb) returning id as s9 \gset
select public.t_err($$update public.protocol_scans set align = '{"m": [1, 0, 0, 1, 0], "soll": [[0,0],[1,0]], "ist": [[0,0],[1,0]]}' where id = '$$ || :'s1' || $$'$$, 'align_ok|check', 'Ausrichtung braucht 6 Werte');
update public.protocol_scans set align = '{"m": [0.99, 0.14, -0.14, 0.99, 2.5, -1], "soll": [[0,0],[80,0]], "ist": [[2.5,-1],[81.7,10.2]], "dl": 0.02}', aligned_by = 'Gefälscht' where id = :'s1';
select public.t_ok((select aligned_by = :'bear' and aligned_at is not null from public.protocol_scans where id = :'s1'), 'Ausrichtung: Name und Zeit vom Server');
select aligned_at as al1 from public.protocol_scans where id = :'s1' \gset
update public.protocol_scans set sample = 'Teil 1 – Draufsicht', aligned_by = 'Gefälscht', aligned_at = now() - interval '1 day' where id = :'s1';
select public.t_ok((select aligned_by = :'bear' and aligned_at = :'al1' from public.protocol_scans where id = :'s1'), 'Ausrichtung bleibt, wenn sie sich nicht ändert');
select public.t_err($$update public.protocol_scans set file = file || '{"sha256":"$$ || repeat('c', 64) || $$"}' where id = '$$ || :'s1' || $$'$$, 'fest', 'Datei eines Scans fest');
select public.t_err($$update public.protocol_scans set units = 'in' where id = '$$ || :'s1' || $$'$$, 'fest', 'Einheit eines Scans fest');
select public.t_err($$delete from public.protocol_scans where id = '$$ || :'s1' || $$'$$, 'permission|Löschen', 'Scan nicht löschbar');
:AS_BEGR
select public.t_ok((select count(*) = 0 from public.protocol_scans where protocol_id = :'p2'), 'Melder sieht keine Scans (wie Maßprotokolle)');

-- ---------- Messweg ----------
:AS_BEAR
select public.t_ok((select status = 'in_arbeit' from public.protocol_generate(:'p2')), 'Vorgabe mit Ballons freigegeben');
\set META1 '''{"scan": "':s1'", "tool": "dist", "pts": [[0, 0], [80.12, 0]], "snaps": ["end", "end"], "value": 80.12}'''
select public.t_err($$update public.protocol_rows set ist = 80.1, ist_meta = '{"scan": "$$ || :'s1' || $$", "tool": "dist", "pts": [[0,0],[80.12,0]], "value": 80.12}' where id = '$$ || :'r1' || $$'$$,
  'passt nicht', 'Messweg muss zum IST-Wert passen');
select public.t_err($$update public.protocol_rows set ist = 80.12, ist_meta = '{"scan": "$$ || :'s9' || $$", "tool": "dist", "pts": [[0,0],[80.12,0]], "value": 80.12}' where id = '$$ || :'r1' || $$'$$,
  'gehört nicht', 'Scan eines anderen Protokolls abgelehnt');
select public.t_err($$update public.protocol_rows set ist = 80.12, ist_meta = '{"scan": "$$ || :'s1' || $$", "tool": "lupe", "pts": [[0,0]], "value": 80.12}' where id = '$$ || :'r1' || $$'$$,
  'ist_meta_ok|check', 'unbekanntes Messwerkzeug abgelehnt');
update public.protocol_rows set ist = 80.12, ist_meta = :META1, gauge = 'DXF-Scan Scan Teil 1.dxf' where id = :'r1';
select public.t_ok((select ist = 80.12 and ist_meta->>'tool' = 'dist' from public.protocol_rows where id = :'r1'), 'IST mit Messweg übernommen');
select public.t_err($$update public.protocol_scans set removed = true where id = '$$ || :'s1' || $$'$$, 'Messweg', 'Scan mit Messweg nicht entfernbar');
update public.protocol_rows set ist = 80.2 where id = :'r1';
select public.t_ok((select ist = 80.2 and ist_meta is null from public.protocol_rows where id = :'r1'), 'IST von Hand geändert: Messweg gelöscht');
update public.protocol_rows set ist = 80.12, ist_meta = :META1 where id = :'r1';
update public.protocol_rows set remark = 'nachgemessen' where id = :'r1';
select public.t_ok((select ist_meta is not null from public.protocol_rows where id = :'r1'), 'andere Änderung lässt den Messweg stehen');
update public.protocol_rows set ist = 8.01, release = 'io' where id = :'r2';
update public.protocol_rows set release = 'io' where id = :'r1';

-- ---------- Zweiter Scan, Entfernen ----------
insert into public.protocol_scans (org_id, protocol_id, name, sample, file)
  values (:ORG_A, :'p2', 'Scan Teil 2.dxf', 'Teil 2', ('{"id":"s2","name":"Scan Teil 2.dxf","path":"local/s2","sha256":"' || repeat('e', 64) || '"}')::jsonb) returning id as s2 \gset
update public.protocol_scans set removed = true where id = :'s2';
select public.t_err($$update public.protocol_scans set removed = false where id = '$$ || :'s2' || $$'$$, 'unveränderlich', 'entfernter Scan unveränderlich');

-- =====================================================================================================
-- 2. Siegel mit Ballons, Messweg und Scan
-- =====================================================================================================
select (public.protocol_sign(:'p2')).hash as h2 \gset
:OP
select public.t_ok((select hash = :'h2' and hash = public.protocol_digest(id, signed_by, signed_at) and hash <> public.t_digest_1f(id, signed_by, signed_at) from public.protocols where id = :'p2'),
  'Siegel umfasst Ballons, Messweg und Scans');
:AS_BEAR
select public.t_ok(public.protocol_verify(:'p2'), 'protocol_verify: Siegel mit Scan gültig');
select public.t_err($$update public.protocol_rows set balloon = '{"x": 41, "y": 12.5, "src": "dxf"}' where id = '$$ || :'r1' || $$'$$, 'unveränderlich', 'unterschrieben: Ballon gesperrt');
select public.t_err($$update public.protocol_scans set sample = 'nachträglich' where id = '$$ || :'s1' || $$'$$, 'unveränderlich', 'unterschrieben: Scan gesperrt');
select public.t_err($$insert into public.protocol_scans (org_id, protocol_id, name, file) values ('$$ || :'org_a' || $$', '$$ || :'p2' || $$', 'Nachzügler', '{"id":"s3","name":"n.dxf","path":"local/s3","sha256":"$$ || repeat('f', 64) || $$"}')$$,
  'unveränderlich', 'unterschrieben: kein neuer Scan');
:OP
alter table public.protocol_scans disable trigger ab_guard;
update public.protocol_scans set align = jsonb_set(align, '{m,4}', '3') where id = :'s1';
alter table public.protocol_scans enable trigger ab_guard;
:AS_BEAR
select public.t_ok(public.protocol_verify(:'p2') = false, 'protocol_verify erkennt geänderte Ausrichtung');
:OP
alter table public.protocol_scans disable trigger ab_guard;
update public.protocol_scans set align = jsonb_set(align, '{m,4}', '2.5') where id = :'s1';
alter table public.protocol_scans enable trigger ab_guard;
alter table public.protocol_rows disable trigger ab_guard;
update public.protocol_rows set balloon = jsonb_set(balloon, '{x}', '41') where id = :'r1';
:AS_BEAR
select public.t_ok(public.protocol_verify(:'p2') = false, 'protocol_verify erkennt verschobenen Ballon');
:OP
update public.protocol_rows set balloon = jsonb_set(balloon, '{x}', '40') where id = :'r1';
alter table public.protocol_rows enable trigger ab_guard;
:AS_BEAR
select public.t_ok(public.protocol_verify(:'p2'), 'nach Rücknahme wieder gültig');

-- ---------- Wieder öffnen: Scan-Ausrichtung wieder änderbar ----------
:AS_BEAR
select public.protocol_reopen(:'p2', 'Ausrichtung prüfen');
update public.protocol_scans set align = null where id = :'s1';
select public.t_ok((select aligned_by is null and aligned_at is null from public.protocol_scans where id = :'s1'), 'Ausrichtung zurückgesetzt: Name und Zeit leer');

:OP
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette nach allen Änderungen 2a gültig');
select public.t_ok(not exists (select 1 from public.protocol_scans where 'Gefälscht' in (created_by, updated_by, coalesce(aligned_by, ''))), 'kein gefälschter Name an Scans');
drop function public.t_digest_1f(uuid, text, timestamptz);
drop view public.t_last_audit;
select 'Alle Tests bestanden (2a)';
