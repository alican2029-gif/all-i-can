-- Verhaltenstests AP B7 (Abschluss-Feedback). Läuft nach E7.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_MELD  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LESE  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
select id as rep from public.reports_8d where org_id = :ORG_A order by nr limit 1 \gset
select id as pj from public.projects where org_id = :ORG_A and status = 'abgeschlossen' order by nr limit 1 \gset
select id as open_pj from public.projects where org_id = :ORG_A and status = 'aktiv' order by nr limit 1 \gset

-- ---------- erst nach dem Abschluss ----------
:AS_HOST
select public.t_err($$select public.closure_feedback_submit('8d', '$$ || :'rep' || $$', 4, 4, 4, 4)$$, 'erst nach', 'offener 8D-Report');
select public.t_err($$select public.closure_feedback_submit('projekt', '$$ || :'open_pj' || $$', 4, 4, 4, 4)$$, 'erst nach', 'laufendes Projekt');
select public.t_err($$select public.closure_feedback_submit('lpa', '$$ || :'pj' || $$', 4, 4, 4, 4)$$, 'Bezug', 'fremde Art');
select public.t_err($$select public.closure_feedback_submit('8d', '$$ || :'pj' || $$', 4, 4, 4, 4)$$, 'Zugriff', 'id passt nicht zur Art');

-- ---------- Abgeben, Rechte, einmal ----------
select public.t_err($$select public.closure_feedback_submit('projekt', '$$ || :'pj' || $$', 0, 4, 4, 4)$$, 'von 1 bis 5', 'Bewertung 0');
select public.t_err($$select public.closure_feedback_submit('projekt', '$$ || :'pj' || $$', 4, 4, null, 4)$$, 'von 1 bis 5', 'Bewertung fehlt');
select public.t_err($$select public.closure_feedback_submit('projekt', '$$ || :'pj' || $$', 4, 4, 4, 4, repeat('x', 2001))$$, '2000', 'Text zu lang');
select id as f from public.closure_feedback_submit('projekt', :'pj', 5, 4, 3, 2, '  Gute Abstimmung  ', 'Früher testen') \gset
select public.t_ok((select went_well = 'Gute Abstimmung' and by_name <> '' and ref_nr like 'PJ-%' from public.closure_feedback where id = :'f'), 'Name und Nummer vom Server, Text getrimmt');
select public.t_err($$select public.closure_feedback_submit('projekt', '$$ || :'pj' || $$', 1, 1, 1, 1)$$, 'schon Feedback', 'nur einmal je Person');
:AS_BEAR
select public.t_ok((public.closure_feedback_submit('projekt', :'pj', 3, 3, 3, 3)).goal = 3, 'zweite Person ab „Bearbeiten“');
:AS_MELD
select public.t_err($$select public.closure_feedback_submit('projekt', '$$ || :'pj' || $$', 3, 3, 3, 3)$$, 'Bearbeiten', '„Begrenzt“ gibt kein Feedback');
select public.t_ok((select count(*) = 0 from public.closure_feedback), '„Begrenzt“ liest keines');
:AS_LESE
select public.t_err($$select public.closure_feedback_submit('projekt', '$$ || :'pj' || $$', 3, 3, 3, 3)$$, 'Bearbeiten', 'Leser gibt kein Feedback');
select public.t_ok((select count(*) = 2 from public.closure_feedback where ref_id = :'pj'), 'Leser sieht das Feedback');
:AS_FREMD
select public.t_err($$select public.closure_feedback_submit('projekt', '$$ || :'pj' || $$', 3, 3, 3, 3)$$, 'Zugriff', 'fremde Firma');
select public.t_ok((select count(*) = 0 from public.closure_feedback), 'fremde Firma sieht nichts');

-- ---------- 8D nach Freigabe ----------
:OP
begin;
alter table public.reports_8d disable trigger user;
update public.reports_8d set status = 'freigegeben', approved_at = now(), approved_by = 'Test' where id = :'rep';
alter table public.reports_8d enable trigger user;
:AS_BEAR
select public.t_ok((public.closure_feedback_submit('8d', :'rep', 4, 5, 3, 4)).ref_type = '8d', '8D-Feedback nach Freigabe');
:OP
rollback;

-- ---------- unveränderlich, Audit, anon ----------
:AS_HOST
select public.t_err($$update public.closure_feedback set goal = 1 where id = '$$ || :'f' || $$'$$, 'permission denied', 'kein direktes Schreiben');
:OP
select public.t_err($$update public.closure_feedback set goal = 1 where id = '$$ || :'f' || $$'$$, 'unveränderlich', 'auch der Betreiber nicht');
select public.t_err($$delete from public.closure_feedback where id = '$$ || :'f' || $$'$$, '.', 'nie löschen');
select public.t_ok(not has_table_privilege('anon', 'public.closure_feedback', 'select')
  and not has_function_privilege('anon', 'public.closure_feedback_submit(text, uuid, integer, integer, integer, integer, text, text)', 'execute'), 'anon ohne Zugriff');
select public.t_ok((select count(*) = 2 from public.audit_log where entity_type = 'projekt' and entity_id = :'pj' and text like 'Abschluss-Feedback%'), 'Audit je Abgabe');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (AP B7)';
