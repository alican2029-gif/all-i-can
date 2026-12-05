-- Verhaltenstests AP 5e (Schichtübergabe / Logbuch). Läuft nach C5c.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEGR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
insert into public.workplaces (org_id, team, name) values (:ORG_A, 'Montage', 'Test 5e Montageplatz') on conflict do nothing;
select id as wp from public.workplaces where org_id = :ORG_A and name = 'Test 5e Montageplatz' \gset
select id as wp_b from public.workplaces where org_id <> :ORG_A order by name limit 1 \gset
:AS_FREI
select public.picklist_init(:ORG_A, '{"sfmBereiche":[{"id":"sfmBereiche:montage","label":"Montage"},{"id":"sfmBereiche:stanzerei","label":"Stanzerei"}]}', 'Test') is not null as ok \gset

-- ---------- 1. Schicht zu einem Zeitpunkt (Firmen-Zeitzone, Standard- bzw. gespeicherte Schichten) ----------
:OP
select tz from (select coalesce(public.org_timezone(:ORG_A), 'Europe/Vienna') tz) x \gset
select public.t_ok((select code = 'nacht' and shift_day = date '2026-03-09' from public.org_shift_at(:ORG_A, ('2026-03-10 02:30'::timestamp at time zone :'tz'))), 'Nacht nach Mitternacht zählt zum Vortag');
select public.t_ok((select code <> 'nacht' and shift_day = date '2026-03-10' from public.org_shift_at(:ORG_A, ('2026-03-10 10:00'::timestamp at time zone :'tz'))), 'Vormittag = Tag selbst');

-- ---------- 2. Öffnen ----------
:AS_LES
select public.t_err($$select public.handover_open('$$ || :'org_a' || $$', 'arbeitsplatz', '$$ || :'wp' || $$')$$, 'Berechtigung', 'Leser öffnet keine Übergabe');
:AS_BEGR
select public.t_err($$select public.handover_open('$$ || :'org_a' || $$', 'arbeitsplatz', '$$ || :'wp' || $$')$$, 'Berechtigung', 'Melder ohne Bereich Schichtübergabe abgelehnt');
:OP
update public.memberships set areas = array_append(areas, 'uebergabe') where user_id = '00000000-0000-0000-0000-0000000000a5' and org_id = :ORG_A;
:AS_BEGR
select public.t_err($$select public.handover_open('$$ || :'org_a' || $$', 'arbeitsplatz', '$$ || :'wp_b' || $$')$$, 'nicht gefunden', 'Arbeitsplatz einer anderen Firma abgelehnt');
select public.t_err($$select public.handover_open('$$ || :'org_a' || $$', 'bereich', null, 'sfmBereiche:gibtsnicht')$$, 'nicht gefunden', 'unbekannter Bereich abgelehnt');
select (public.handover_open(:ORG_A, 'arbeitsplatz', :'wp')).id as h1 \gset
select (public.handover_open(:ORG_A, 'arbeitsplatz', :'wp')).id as h1b \gset
select public.t_ok(:'h1' = :'h1b', 'zweites Öffnen liefert dieselbe Übergabe');
select (public.handover_open(:ORG_A, 'bereich', null, 'sfmBereiche:montage')).id as h2 \gset
select public.t_ok((select scope_name = 'Montage' and status = 'offen' and shift_code <> '' from public.shift_handovers where id = :'h2'), 'Übergabe je Bereich mit Namen und Schicht vom Server');
select public.t_err($$insert into public.shift_handovers (org_id, scope, workplace_id, scope_name, shift_day, shift_code) values ('$$ || :'org_a' || $$', 'arbeitsplatz', '$$ || :'wp' || $$', 'X', current_date, 'x')$$, 'vorgesehenen Funktionen', 'kein direktes Anlegen');
select public.t_err($$update public.shift_handovers set traffic = 'rot' where id = '$$ || :'h1' || $$'$$, 'vorgesehenen Funktionen', 'kein direktes Ändern');

-- ---------- 3. Punkte ----------
insert into public.shift_handover_items (org_id, handover_id, kind, text, open) values (:ORG_A, :'h1', 'stoerung', 'Test 5e Spanner klemmt, Instandhaltung informiert', true) returning id as i1 \gset
insert into public.shift_handover_items (org_id, handover_id, kind, text) values (:ORG_A, :'h1', 'info', 'Test 5e 120 Teile gefertigt') returning id as i2 \gset
update public.shift_handover_items set text = 'Test 5e 125 Teile gefertigt' where id = :'i2';
select public.t_err($$insert into public.shift_handover_items (org_id, handover_id, kind, text, photo_key) values ('$$ || :'org_a' || $$', '$$ || :'h1' || $$', 'info', 'Foto fehlt', 'gibt-es-nicht')$$, 'Datei-Speicher', 'Foto muss im Datei-Speicher liegen');
select public.t_err($$update public.shift_handover_items set closed_at = now(), close_note = 'x' where id = '$$ || :'i1' || $$'$$, 'vorgesehene Funktion', 'Schließen nicht direkt');
:AS_LES
select public.t_ok((select count(*) = 2 from public.shift_handover_items where handover_id = :'h1'), 'Leser sieht die Punkte');
select public.t_err($$insert into public.shift_handover_items (org_id, handover_id, kind, text) values ('$$ || :'org_a' || $$', '$$ || :'h1' || $$', 'info', 'Leser')$$, 'row-level security|permission', 'Leser schreibt keine Punkte');

-- ---------- 4. Übergeben ----------
:AS_BEGR
select public.t_err($$select public.handover_submit('$$ || :'h1' || $$', 'gelb', '')$$, 'zusammenfassen', 'gelb ohne Zusammenfassung abgelehnt');
select (public.handover_submit(:'h1', 'gelb', 'Spanner klemmt, sonst normal')).status as st1 \gset
select public.t_ok(:'st1' = 'uebergeben' and (select handed_by <> '' and handed_by_user_id = '00000000-0000-0000-0000-0000000000a5' and handed_at is not null from public.shift_handovers where id = :'h1'), 'übergeben mit Name und Zeit vom Server');
select public.t_err($$insert into public.shift_handover_items (org_id, handover_id, kind, text) values ('$$ || :'org_a' || $$', '$$ || :'h1' || $$', 'info', 'zu spät')$$, 'schon übergeben', 'nach der Übergabe keine neuen Punkte');
select public.t_err($$update public.shift_handover_items set text = 'geändert' where id = '$$ || :'i2' || $$'$$, 'gesperrt', 'nach der Übergabe Punkte gesperrt');
select public.t_err($$select public.handover_submit('$$ || :'h1' || $$', 'gruen', '')$$, 'schon übergeben', 'zweite Übergabe abgelehnt');

-- ---------- 5. Übernehmen ----------
select public.t_err($$select public.handover_take('$$ || :'h1' || $$', '')$$, 'andere Person', 'eigene Übergabe nicht übernehmen');
select public.t_err($$select public.handover_take('$$ || :'h1' || $$', '', true, 'kurz')$$, 'Begründung', 'allein: Begründung Pflicht');
:AS_BEAR
select (public.handover_take(:'h1', 'Übernommen, Spanner wird getauscht')).status as st2 \gset
select public.t_ok(:'st2' = 'uebernommen' and (select taken_by_user_id = '00000000-0000-0000-0000-0000000000a4' and not alone from public.shift_handovers where id = :'h1'), 'von anderer Person übernommen');
select public.t_err($$select public.handover_take('$$ || :'h1' || $$', '')$$, 'nur einmal', 'zweite Übernahme abgelehnt');
-- allein in der Schicht
select (public.handover_submit(:'h2', 'gruen', '')).id as x \gset
select public.t_ok((public.handover_take(:'h2', '', true, 'Spätschicht allein besetzt (Krankheit)')).alone, 'Ausnahme allein mit Begründung');

-- ---------- 6. Offene Punkte schließen (auch nach der Übergabe) ----------
:AS_BEGR
select public.t_err($$select public.handover_item_close('$$ || :'i2' || $$', 'erledigt')$$, 'offene Punkte', 'nicht offener Punkt nicht schließbar');
select public.t_err($$select public.handover_item_close('$$ || :'i1' || $$', '')$$, 'notieren', 'Schließen nur mit Notiz');
select (public.handover_item_close(:'i1', 'Spanner getauscht')).closed_by <> '' as ok \gset
select public.t_ok((select closed_at is not null and close_note = 'Spanner getauscht' from public.shift_handover_items where id = :'i1'), 'offener Punkt geschlossen');
select public.t_err($$select public.handover_item_close('$$ || :'i1' || $$', 'nochmal')$$, 'schon geschlossen', 'zweites Schließen abgelehnt');

-- ---------- 7. Löschen, Audit ----------
:OP
select public.t_err($$delete from public.shift_handover_items where id = '$$ || :'i2' || $$'$$, 'permission denied|nicht gelöscht|löschen', 'Punkte nicht löschbar');
select public.t_err($$delete from public.shift_handovers where id = '$$ || :'h1' || $$'$$, 'permission denied|nicht gelöscht|löschen', 'Übergaben nicht löschbar');
select public.t_ok((select count(*) >= 5 from public.audit_log where org_id = :ORG_A and entity_type = 'uebergabe' and entity_id = :'h1'), 'Audit-Trail an der Übergabe (Anlegen, Punkte, Status)');
select public.t_ok((select count(*) = 1 from public.audit_log where org_id = :ORG_A and entity_type = 'uebergabe' and text like 'Punkt geschlossen:%'), 'Schließen im Audit-Trail');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
update public.memberships set areas = array_remove(areas, 'uebergabe') where user_id = '00000000-0000-0000-0000-0000000000a5' and org_id = :ORG_A;
select 'Alle Tests bestanden (5e)';
