-- Verhaltenstests AP B9 (Team-Board). Läuft nach F1.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_MELD  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_TAB   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000d5b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
insert into public.employees (org_id, first_name, last_name, team, start_date, created_by) values (:ORG_A, 'Berta', 'Beispiel', 'T-B9 Team', current_date, 'Test');

-- ---------- Veröffentlichen ----------
:AS_BEAR
select public.t_err($$select public.team_post_publish('$$ || :'org_a' || $$', 'erfolg', 'Rüstzeit halbiert', '', 'T-B9 Team')$$, 'Bearbeiten & Freigeben', 'Bearbeiter veröffentlicht nicht');
:AS_HOST
select public.t_err($$select public.team_post_publish('$$ || :'org_a' || $$', 'preis', 'Rüstzeit halbiert', '', 'T-B9 Team')$$, 'Art', 'unbekannte Art');
select public.t_err($$select public.team_post_publish('$$ || :'org_a' || $$', 'erfolg', 'ab', '', 'T-B9 Team')$$, '3 bis 120', 'Titel zu kurz');
select public.t_err($$select public.team_post_publish('$$ || :'org_a' || $$', 'dank', 'Danke für den Einsatz', '', 'Berta Beispiel')$$, 'Nur Teams', 'Person statt Team');
select public.t_err($$select public.team_post_publish('$$ || :'org_a' || $$', 'dank', 'Danke an Berta Beispiel', '', 'T-B9 Team')$$, 'keine Personennamen', 'voller Name im Titel');
select public.t_err($$select public.team_post_publish('$$ || :'org_a' || $$', 'dank', 'Starker Einsatz', 'Besonders (B. Beispiel)!', 'T-B9 Team')$$, 'keine Personennamen', 'Kürzel-Form im Text');
select public.t_err($$select public.team_post_publish('$$ || :'org_a' || $$', 'erfolg', 'Rüstzeit halbiert', '', 'T-B9 Team', current_date + 2)$$, 'Zukunft', 'Datum in der Zukunft');
select id as p from public.team_post_publish(:ORG_A, 'kvp', 'Rüstzeit halbiert', 'Beispielhaft umgesetzt.', 't-b9 team') \gset
select public.t_ok((select team = 'T-B9 Team' and created_by <> '' and not hidden from public.team_posts where id = :'p'), 'Team in Stamm-Schreibweise, Name vom Server');

-- ---------- Lesen: alle, auch Tablet ----------
:AS_MELD
select public.t_ok((select count(*) = 1 from public.team_posts where id = :'p'), '„Begrenzt“ mit Bereichs-Einschränkung liest');
select public.t_ok(exists (select 1 from public.audit_trail_v where entity_type = 'teampost' and entity_id = :'p'), 'Audit-Eintrag sichtbar');
select public.t_err($$select public.team_post_set_hidden('$$ || :'p' || $$', true, 'weg damit')$$, 'Bearbeiten & Freigeben', '„Begrenzt“ blendet nicht aus');
:AS_TAB
select public.t_ok((select count(*) = 1 from public.team_posts where id = :'p'), 'Tablet liest');
select public.t_err($$select public.team_post_publish('$$ || :'org_a' || $$', 'erfolg', 'Vom Tablet', '', 'T-B9 Team')$$, 'Bearbeiten & Freigeben', 'Tablet veröffentlicht nicht');
:AS_FREMD
select public.t_ok((select count(*) = 0 from public.team_posts), 'fremde Firma sieht nichts');
select public.t_err($$select public.team_post_set_hidden('$$ || :'p' || $$', true, 'fremd')$$, 'Bearbeiten & Freigeben', 'fremde Firma blendet nicht aus');

-- ---------- Ausblenden, unveränderlich ----------
:AS_HOST
select public.t_err($$select public.team_post_set_hidden('$$ || :'p' || $$', true, '')$$, 'Grund', 'Ausblenden braucht Grund');
select public.t_ok((public.team_post_set_hidden(:'p', true, 'Doppelt veröffentlicht')).hidden, 'ausgeblendet');
select public.t_ok((select count(*) = 1 from public.team_posts where id = :'p'), 'Freigebende sehen Ausgeblendetes');
select public.t_err($$update public.team_posts set title = 'x' where id = '$$ || :'p' || $$'$$, 'permission denied', 'kein direktes Schreiben');
:AS_TAB
select public.t_ok((select count(*) = 0 from public.team_posts where id = :'p'), 'Tablet sieht Ausgeblendetes nicht');
:AS_HOST
select public.t_ok(not (public.team_post_set_hidden(:'p', false)).hidden, 'wieder eingeblendet');
:OP
select public.t_err($$update public.team_posts set title = 'anders' where id = '$$ || :'p' || $$'$$, 'unveränderlich', 'auch der Betreiber nicht');
select public.t_err($$delete from public.team_posts where id = '$$ || :'p' || $$'$$, '.', 'nie löschen');
select public.t_ok(not has_table_privilege('anon', 'public.team_posts', 'select')
  and not has_function_privilege('anon', 'public.team_post_publish(uuid, text, text, text, text, date)', 'execute')
  and not has_function_privilege('authenticated', 'public.team_names_person(uuid, text)', 'execute'), 'anon ohne Zugriff, Namensprüfung nicht direkt');
select public.t_ok((select count(*) = 3 from public.audit_log where entity_type = 'teampost' and entity_id = :'p'), 'Audit je Änderung');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (AP B9)';
