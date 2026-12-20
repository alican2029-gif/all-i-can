-- Verhaltenstests Paket 5.3a: Abteilungs-Erstprüfung für interne Fehlermeldungen (Migration 20261220100000): Schalter, Eintritt, echte RLS (SELECT und
-- Schreiben auf abhängigen Tabellen), Mehrfach-Abteilung mit Entziehen, E3-Vertretung, Entscheidung, Austritt bei Richtungswechsel/Sperre, Fristen und
-- Eskalation, Audit-Sichtbarkeit, Server-Pfade ohne Erstprüfung, fremde Firma, anon. Eigene Firma und eigene Konten, läuft nach Z2.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;
\set OP    'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_ANON 'reset role; select set_config(''request.jwt.claims'', ''{"role":"anon"}'', false); set role anon;'
\set AS_SRV 'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'
\set U_HOST '''00000000-0000-0000-0000-00000000f301'''
\set U_QM   '''00000000-0000-0000-0000-00000000f303'''
\set U_A1   '''00000000-0000-0000-0000-00000000f304'''
\set U_B1   '''00000000-0000-0000-0000-00000000f305'''
\set U_M    '''00000000-0000-0000-0000-00000000f306'''
\set U_V    '''00000000-0000-0000-0000-00000000f307'''
\set U_C1   '''00000000-0000-0000-0000-00000000f308'''
\set U_L    '''00000000-0000-0000-0000-00000000f309'''
\set U_TAB  '''00000000-0000-0000-0000-00000000f3d1'''
\set U_FREMD '''00000000-0000-0000-0000-00000000f3f1'''
\set AS_HOST 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000f301","role":"authenticated"}'', false); set role authenticated;'
\set AS_QM   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000f303","role":"authenticated"}'', false); set role authenticated;'
\set AS_A1   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000f304","role":"authenticated"}'', false); set role authenticated;'
\set AS_B1   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000f305","role":"authenticated"}'', false); set role authenticated;'
\set AS_M    'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000f306","role":"authenticated"}'', false); set role authenticated;'
\set AS_V    'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000f307","role":"authenticated"}'', false); set role authenticated;'
\set AS_C1   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000f308","role":"authenticated"}'', false); set role authenticated;'
\set AS_L    'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000f309","role":"authenticated"}'', false); set role authenticated;'
\set AS_TAB  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000f3d1","role":"authenticated","session_id":"sess-ep"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000f3f1","role":"authenticated"}'', false); set role authenticated;'

-- ---------- 0. Aufbau ----------
:OP
insert into auth.users (id, email) values (:U_HOST, 'host@ep.test'), (:U_QM, 'qm@ep.test'), (:U_A1, 'a1@ep.test'), (:U_B1, 'b1@ep.test'), (:U_M, 'm@ep.test'),
  (:U_V, 'v@ep.test'), (:U_C1, 'c1@ep.test'), (:U_L, 'l@ep.test'), (:U_TAB, 'geraet-ep@geraete.allican.invalid'), (:U_FREMD, 'fremd@ep.test');
select public.org_create('Erstprüfung Test GmbH', 'ep-test', :U_HOST, 'Hanna', 'Host') as org \gset
select public.org_create('Erstprüfung Fremd GmbH', 'ep-fremd', :U_FREMD, 'Fritz', 'Fremd') as org_f \gset
\set ORG '''':org''''
\set ORGF '''':org_f''''
insert into public.departments (org_id, code, name) values (:ORG, 'EA', 'Abteilung A'), (:ORG, 'EB', 'Abteilung B'), (:ORG, 'EC', 'Abteilung C'), (:ORG, 'ED', 'Abteilung D');
insert into public.departments (org_id, code, name) values (:ORGF, 'EA', 'Fremd A');
insert into public.memberships (org_id, user_id, level, first_name, last_name, personnel_no, dept_code) values
  (:ORG, :U_QM, 'freigabe', 'Quirin', 'QM', '7003', null), (:ORG, :U_A1, 'bearbeiten', 'Anna', 'EinsA', '7004', 'EA'),
  (:ORG, :U_B1, 'bearbeiten', 'Bernd', 'ZweiB', '7005', 'EB'), (:ORG, :U_M, 'begrenzt', 'Mia', 'Melder', '7006', 'EA'),
  (:ORG, :U_V, 'bearbeiten', 'Vera', 'Vertretung', '7007', 'ED'), (:ORG, :U_C1, 'bearbeiten', 'Carl', 'DreiC', '7008', 'EC'),
  (:ORG, :U_L, 'lesen', 'Lena', 'Leser', '7009', null);
select public.org_today(:ORG) as today \gset
insert into public.org_settings (org_id) values (:ORG) on conflict (org_id) do nothing;
insert into public.org_settings (org_id) values (:ORGF) on conflict (org_id) do nothing;
select count(*) = 1 as flags_row from public.org_settings where org_id = :ORG \gset
select public.t_ok(:'flags_row' = 't', 'Aufbau: Firma mit Einstellungen, Abteilungen EA–ED, Personen');

-- ---------- 1. Aufbau der Datenbank ----------
select public.t_ok((select relrowsecurity from pg_class where oid = 'public.person_departments'::regclass), 'person_departments: RLS an');
select public.t_ok(not has_table_privilege('anon', 'public.person_departments', 'select') and not has_table_privilege('authenticated', 'public.person_departments', 'insert')
  and not has_table_privilege('authenticated', 'public.person_departments', 'update') and not has_table_privilege('authenticated', 'public.person_departments', 'delete')
  and has_table_privilege('authenticated', 'public.person_departments', 'select'), 'person_departments: kein anon, Schreiben nur über Funktion, kein DELETE');
select public.t_ok(not exists (select 1 from pg_policies where tablename = 'person_departments' and roles::text like '%anon%'), 'person_departments: keine Policy für anon');
select public.t_ok((select count(*) = 1 from pg_trigger where tgname = 'person_departments_no_delete'), 'person_departments: no_delete-Trigger');
select public.t_ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like any (array['first_review%', 'defects_first_review', 'defect_review_decide', 'dept_first_review_set', 'person_dept_set', 'notify_due_first_reviews', 'departments_first_review_guard'])
  and not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')), 'search_path gesetzt an allen neuen Funktionen');
select public.t_ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like any (array['first_review%', 'defect_review_decide', 'dept_first_review_set', 'person_dept_set', 'notify_due_first_reviews', 'defects_first_review'])
  and has_function_privilege('anon', p.oid, 'execute')), 'kein Execute für anon an den neuen Funktionen');
select public.t_ok((select count(*) = 9 from pg_policies where policyname = 'first_review_sel' and schemaname = 'public' and permissive = 'RESTRICTIVE'), 'restriktive SELECT-Policy auf defects und 8 abhängigen Tabellen');
select public.t_ok((select count(*) = 16 from pg_policies where policyname in ('first_review_ins', 'first_review_upd') and schemaname = 'public' and permissive = 'RESTRICTIVE' and tablename <> 'defects') and
  (select count(*) = 1 from pg_policies where policyname = 'first_review_upd' and tablename = 'defects'), 'restriktive INSERT/UPDATE-Policies auf allen abhängigen Tabellen');
select public.t_ok((select count(*) = 8 from pg_trigger where tgname = 'a0_first_review'), 'Schreibschutz-Trigger an 8 abhängigen Tabellen');
select public.t_ok((select def = false from public.feature_catalog() where key = 'erstpruefung'), 'Schalter erstpruefung: Standard AUS');
select public.t_ok(not public.feature_value(:ORG, 'erstpruefung') and not public.feature_value(:ORGF, 'erstpruefung'), 'Schalter für beide Firmen aus');

-- ---------- 2. Schalter AUS: Verhalten exakt wie vorher ----------
:AS_HOST
select public.t_ok((public.dept_first_review_set(:ORG, 'EA', true, 12)).first_review, 'Abteilung EA: Erstprüfung an (Frist 12), Schalter der Firma noch aus');
:AS_M
insert into public.defects (org_id, article, error_type, location, description, direction, review_state, review_dept) values (:ORG, 'EP Aus', 'Kratzer', 'Montage', 'Schalter aus', 'intern', 'erstpruefung', 'EA') returning id as d_off \gset
:AS_B1
select public.t_ok((select count(*) = 1 from public.defects where id = :'d_off') and (select review_state is null and review_dept is null from public.defects where id = :'d_off'), 'Schalter aus: Meldung normal sichtbar, trotz gesetzter Client-Werte kein review_state');

-- ---------- 3. Einrichten ----------
:AS_A1
select public.t_err($$select public.dept_first_review_set('$$ || :'org' || $$', 'EB', true, 14)$$, 'Host und Administratoren', 'Bearbeiter stellt keine Abteilung ein');
select public.t_err($$select public.person_dept_set('$$ || :'org' || $$', '00000000-0000-0000-0000-00000000f305', 'EC', true)$$, 'Host und Administratoren', 'Bearbeiter ordnet keine Abteilung zu');
:AS_HOST
select public.t_err($$select public.dept_first_review_set('$$ || :'org' || $$', 'EB', true, 9)$$, 'zwischen 10 und 14', 'Frist unter 10 abgelehnt');
select public.t_err($$select public.dept_first_review_set('$$ || :'org' || $$', 'EB', true, 15)$$, 'zwischen 10 und 14', 'Frist über 14 abgelehnt');
select public.dept_first_review_set(:ORG, 'EB', true, 14) is not null as x1 \gset
select public.dept_first_review_set(:ORG, 'EC', true, 10) is not null as x2 \gset
select public.t_ok((select first_review_days = 12 from public.departments where org_id = :ORG and code = 'EA') and (select not first_review from public.departments where org_id = :ORG and code = 'ED'), 'Fristen und Zustand je Abteilung gespeichert');
select public.person_dept_set(:ORG, :U_B1, 'EC', true) is not null as x3 \gset
select public.t_ok((select active and valid_to is null from public.person_departments where org_id = :ORG and user_id = :U_B1 and dept_code = 'EC'), 'Mehrfach-Zuordnung: Bernd (Hauptabteilung EB) zusätzlich in EC');
select public.t_err($$select public.person_dept_set('$$ || :'org' || $$', '00000000-0000-0000-0000-00000000f3f1', 'EC', true)$$, 'nicht gefunden', 'Person einer anderen Firma nicht zuordenbar');
select public.t_err($$insert into public.person_departments (org_id, user_id, dept_code) values ('$$ || :'org' || $$', '00000000-0000-0000-0000-00000000f304', 'EC')$$, 'permission denied|row-level', 'keine direkten Schreibrechte auf person_departments');
select public.t_err($$delete from public.person_departments$$, 'permission denied|unveränderlich|löschen', 'person_departments: kein DELETE');
:AS_HOST
select public.feature_flag_set(:ORG, 'erstpruefung', true) is not null as fl_on \gset
select public.t_ok(public.feature_on(:ORG, 'erstpruefung'), 'Firmenschalter an');
:OP
select public.t_ok(not public.feature_value(:ORGF, 'erstpruefung'), 'Firmenschalter nur für diese Firma');
-- E3-Vertretung: Vera (ED) vertritt Anna (EA) ab heute
:AS_HOST
select public.t_err($$update public.departments set first_review = true where code = 'ED'$$, 'ändert sich nur', 'Erstprüfung einer Abteilung nur über die Funktion (auch nicht direkt durch den Host)');
select public.deputy_save(:ORG, :U_A1, :U_V, :'today'::date, (:'today'::date + 5), 'Urlaub') is not null as dep \gset

-- ---------- 4. Eintritt ----------
:AS_M
insert into public.defects (org_id, article, error_type, location, description, direction, review_state, review_dept, review_due) values (:ORG, 'EP Eins', 'Kratzer', 'Montage', 'Interne Meldung A', 'intern', 'freigegeben', 'EB', '2000-01-01') returning id as d1 \gset
select public.t_ok((select review_state = 'erstpruefung' and review_dept = 'EA' and review_due = :'today'::date + 12 and review_by = '' from public.defects where id = :'d1'), 'interne Meldung der Abteilung EA: Erstprüfung, Frist 12 Tage; Client-Werte überschrieben');
insert into public.defects (org_id, article, error_type, location, description, blocked, qty) values (:ORG, 'EP Sperre', 'Kratzer', 'Montage', 'mit Sofort-Sperre', true, 5) returning id as d_blk \gset
insert into public.defects (org_id, article, error_type, location, description, direction, customer) values (:ORG, 'EP Kunde', 'Kratzer', 'Montage', 'Kundenfall', 'kunde', 'Muster Kunde') returning id as d_kd \gset
select public.t_ok((select count(*) = 0 from public.defects where id in (:'d_blk', :'d_kd') and review_state is not null), 'gesperrt und Richtung Kunde: nie in der Erstprüfung');
:OP
select public.t_ok((select review_state is null from public.defects where id = :'d_off'), 'Altbestand/Meldung bei Schalter aus bleibt ohne Erstprüfung');
insert into public.defects (org_id, article, error_type, location, description, direction, reported_by) values (:ORG, 'EP Betreiber', 'Kratzer', 'Montage', 'Betreiber-Anlage', 'intern', :U_M) returning id as d_op \gset
select public.t_ok((select review_state is null from public.defects where id = :'d_op'), 'Anlage durch Betreiber/Server ohne Erstprüfung');
create or replace function public.ep_test_srv_insert(p_org uuid) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid; begin insert into public.defects (org_id, article, error_type, location, description, direction) values (p_org, 'EP Definer', 'Kratzer', 'Wareneingang', 'aus Server-Funktion', 'intern') returning id into v; return v; end $$;
grant execute on function public.ep_test_srv_insert(uuid) to authenticated;
:AS_M
select public.ep_test_srv_insert(:ORG) as d_srv \gset
:OP
select public.t_ok((select review_state is null from public.defects where id = :'d_srv'), 'Anlage über Server-Funktion (wie order_advance/cert_checks) durch eine angemeldete Person: ohne Erstprüfung');
drop function public.ep_test_srv_insert(uuid);

-- ---------- 5. Sichtbarkeit (echte RLS) ----------
:AS_M
select public.t_ok((select count(*) = 1 from public.defects where id = :'d1'), 'Melder sieht die eigene Meldung in der Erstprüfung');
:AS_A1
select public.t_ok((select count(*) = 1 from public.defects where id = :'d1'), 'Abteilung EA sieht die Meldung');
:AS_QM
select public.t_ok((select count(*) = 1 from public.defects where id = :'d1'), 'QM (Freigabe) sieht die Meldung');
:AS_HOST
select public.t_ok((select count(*) = 1 from public.defects where id = :'d1'), 'Host sieht die Meldung');
:AS_V
select public.t_ok((select count(*) = 1 from public.defects where id = :'d1'), 'E3-Vertretung der Abteilung sieht die Meldung');
:AS_B1
select public.t_ok((select count(*) = 0 from public.defects where id = :'d1'), 'Abteilung EB/EC (Mehrfach, aber nicht EA) sieht die Meldung nicht');
select public.t_ok((select count(*) = 0 from public.defects where review_state = 'erstpruefung'), 'B1: keine Erstprüfung aus EA in der Liste');
:AS_L
select public.t_ok((select count(*) = 0 from public.defects where id = :'d1'), 'Leser ohne Abteilung sieht sie nicht');
select public.t_ok((select count(*) = 5 from public.defects where org_id = :ORG and review_state is null), 'Leser sieht alle übrigen Meldungen wie vorher (Aus-Fall, Sperre, Kunde …)') ;
:AS_FREMD
select public.t_ok((select count(*) = 0 from public.defects where id = :'d1'), 'fremde Firma sieht nichts');
:AS_ANON
select public.t_err($$select count(*) from public.defects$$, 'permission denied', 'anon: kein Zugriff');
:AS_B1
-- Schreiben per bekannter UUID auf die Meldung selbst
update public.defects set description = 'fremd überschrieben' where id = :'d1';
select public.t_ok((select description from public.defects where id = :'d1' ) is null, 'B1: UPDATE auf fremde Erstprüfung ohne Wirkung (0 Zeilen)');
:OP
select public.t_ok((select description = 'Interne Meldung A' from public.defects where id = :'d1'), 'Beschreibung unverändert');
:AS_B1
select public.t_err($$select public.defect_review_decide('$$ || :'d1' || $$', 'freigeben', '')$$, 'keine Berechtigung', 'B1 entscheidet nicht über fremde Erstprüfung');
select public.t_err($$select public.analysis_start('$$ || :'d1' || $$', gen_random_uuid())$$, 'keine Berechtigung', 'B1 startet keine Analyse an fremder Erstprüfung (definer-Funktion)');
select public.t_err($$select public.defect_set_direction('$$ || :'d1' || $$', 'kunde', '')$$, 'keine Berechtigung', 'B1 stellt die Richtung fremder Erstprüfung nicht um');
select public.t_err($$select public.defect_close_direct('$$ || :'d1' || $$', 'weg', 'ohne Berechtigung')$$, 'keine Berechtigung', 'B1 schließt fremde Erstprüfung nicht direkt');
select public.t_err($$select public.s8d_request_create('$$ || :'d1' || $$', current_date + 7, '')$$, 'keine Berechtigung|Verursacher', 'B1 fordert kein Lieferanten-8D an fremder Erstprüfung an');
select public.t_err($$insert into public.quality_costs (org_id, kind, ref_type, ref_id, cost_type, basis, qty, rate, cost_date) values ('$$ || :'org' || $$', 'fehler', 'defect', '$$ || :'d1' || $$', 'nacharbeit', 'stunden', 1, 10, current_date)$$, 'keine Berechtigung|row-level|violates', 'B1 bucht keine Kosten auf fremde Erstprüfung');
:AS_M
select public.t_err($$select public.defect_review_decide('$$ || :'d1' || $$', 'freigeben', '')$$, 'keine Berechtigung', 'Melder entscheidet nicht über die eigene Meldung');
:AS_L
select public.t_err($$select public.defect_review_decide('$$ || :'d1' || $$', 'freigeben', '')$$, 'keine Berechtigung', 'Leser entscheidet nicht');
:AS_A1
select public.t_ok((select count(*) = 1 from (select (public.analysis_start(:'d1', gen_random_uuid())).id) x), 'Abteilung EA darf an der eigenen Erstprüfung arbeiten (Analyse)');
select id as an1 from public.analyses where defect_id = :'d1' \gset
select public.t_ok((select count(*) = 1 from public.analyses where id = :'an1'), 'Analyse für EA sichtbar');
insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due) values (:ORG, 'analysis', :'an1', 'Analyse', 'EP Maßnahme A1', 'Anna', current_date + 5) returning id as ms1 \gset
select public.t_ok((select count(*) = 1 from public.measures where id = :'ms1'), 'Maßnahme zur Analyse in EA angelegt');
:AS_B1
select public.t_ok((select count(*) = 0 from public.analyses where id = :'an1'), 'B1 sieht die Analyse der fremden Erstprüfung nicht');
select public.t_ok((select count(*) = 0 from public.measures where id = :'ms1'), 'B1 sieht die Maßnahme der fremden Erstprüfung nicht (Bezug Analyse → Meldung)');
update public.analyses set root_cause = 'fremd' where id = :'an1';
update public.measures set title = 'fremd' where id = :'ms1';
select public.t_err($$insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due) values ('$$ || :'org' || $$', 'analysis', '$$ || :'an1' || $$', 'Analyse', 'Einschleusen', 'B', current_date + 5)$$, 'keine Berechtigung|row-level', 'B1 legt keine Maßnahme an fremde Analyse an (UUID bekannt)');
select public.t_err($$insert into public.defect_photos (org_id, defect_id, data_url, sha256) values ('$$ || :'org' || $$', '$$ || :'d1' || $$', 'data:image/jpeg;base64,AAAA', repeat('a', 64))$$, 'keine Berechtigung|row-level|violates', 'B1 legt kein Foto an fremder Erstprüfung an');
select public.t_err($$select public.report_create('$$ || :'an1' || $$', '{}'::jsonb)$$, 'keine Berechtigung|nicht gefunden', 'B1 legt keinen 8D zur fremden Analyse an');
:OP
select public.t_ok((select root_cause is distinct from 'fremd' from public.analyses where id = :'an1') and (select title = 'EP Maßnahme A1' from public.measures where id = :'ms1'), 'Analyse und Maßnahme unverändert');

-- ---------- 6. Entscheidung ----------
:AS_A1
select public.t_err($$select public.defect_review_decide('$$ || :'d1' || $$', 'schliessen', 'zu kurz')$$, 'mindestens 15', 'Schließen ohne ausreichenden Grund abgelehnt');
select public.t_err($$select public.defect_review_decide('$$ || :'d1' || $$', 'wasanderes', '')$$, 'Unbekannte', 'unbekannte Entscheidung abgelehnt');
select public.t_ok((public.defect_review_decide(:'d1', 'freigeben', 'Fall ist echt, weiter mit Analyse')).review_state = 'freigegeben', 'Abteilung gibt frei');
select public.t_err($$select public.defect_review_decide('$$ || :'d1' || $$', 'freigeben', '')$$, 'nicht in der Erstprüfung', 'zweite Entscheidung abgelehnt');
:AS_B1
select public.t_ok((select count(*) = 1 from public.defects where id = :'d1') and (select count(*) = 1 from public.analyses where id = :'an1'), 'nach Freigabe sehen alle (wie vorher)');
:AS_M
insert into public.defects (org_id, article, error_type, location, description, direction) values (:ORG, 'EP Zwei', 'Kratzer', 'Montage', 'Interne Meldung B', 'intern') returning id as d2 \gset
update public.defects set review_state = 'freigegeben', description = 'Interne Meldung B (ergänzt)' where id = :'d2';
select public.t_ok((select review_state = 'erstpruefung' and description like '%ergänzt%' from public.defects where id = :'d2'), 'Melder ergänzt, kann sich aber nicht selbst freigeben');
:AS_QM
select public.t_ok((public.defect_review_decide(:'d2', 'schliessen', 'Kein Fehler, Teil war im Toleranzbereich')).review_state = 'geschlossen', 'QM schließt begründet');
select public.t_ok((select status = 'freigegeben' and closure->>'kind' = 'sofort' and review_reason like 'Kein Fehler%' and review_by <> '' and review_at is not null from public.defects where id = :'d2'), 'geschlossen: Status abgeschlossen, Begründung, Person und Zeit gespeichert');
:OP
select public.t_ok((select count(*) >= 2 from public.audit_log where org_id = :ORG and entity_type = 'defect' and entity_id in (:'d1', :'d2') and text like 'Erstprüfung EA:%'), 'Audit-Trail: Entscheidungen mit Text');
select public.t_err($$delete from public.defects where id = '$$ || :'d2' || $$'$$, 'löschen|unveränderlich|no_delete|nicht', 'kein Löschen');

-- ---------- 7. Austritt: Richtungswechsel und Sofort-Sperre ----------
:AS_M
insert into public.defects (org_id, article, error_type, location, description, direction) values (:ORG, 'EP Drei', 'Kratzer', 'Montage', 'Wird zur Kundenreklamation', 'intern') returning id as d3 \gset
insert into public.defects (org_id, article, error_type, location, description, direction) values (:ORG, 'EP Vier', 'Kratzer', 'Montage', 'Wird gesperrt', 'intern') returning id as d4 \gset
:AS_B1
select public.t_ok((select count(*) = 0 from public.defects where id in (:'d3', :'d4')), 'beide zunächst nur für EA/Melder/QM sichtbar');
:AS_A1
select public.t_ok((public.defect_set_direction(:'d3', 'kunde', '')).direction = 'kunde', 'Abteilung stellt auf Kunde um');
select public.t_ok((select review_state = 'freigegeben' and review_by = 'System' and review_reason like 'Richtung auf Kunde%' from public.defects where id = :'d3'), 'Richtungswechsel auf Kunde: Erstprüfung endet sofort (mit Grund)');
update public.defects set blocked = true where id = :'d4';
select public.t_ok((select review_state = 'freigegeben' and review_reason like 'Sofort-Sperre%' from public.defects where id = :'d4'), 'Sofort-Sperre: Erstprüfung endet sofort');
:AS_B1
select public.t_ok((select count(*) = 2 from public.defects where id in (:'d3', :'d4')), 'danach für alle sichtbar');
:OP
select public.t_ok((select count(*) >= 2 from public.audit_log where org_id = :ORG and entity_type = 'defect' and entity_id in (:'d3', :'d4') and changes::text like '%review_state%'), 'Audit-Eintrag beim Austritt (Spaltenänderung review_state)');

-- ---------- 8. Entziehen, Mehrfach-Zuordnung, Hauptabteilung ----------
:AS_C1
insert into public.defects (org_id, article, error_type, location, description, direction) values (:ORG, 'EP Fünf', 'Kratzer', 'Montage', 'Meldung aus EC', 'intern') returning id as d5 \gset
select public.t_ok((select review_state = 'erstpruefung' and review_dept = 'EC' and review_due = :'today'::date + 10 from public.defects where id = :'d5'), 'Meldung aus EC: Abteilung EC, Frist 10 Tage');
:AS_B1
select public.t_ok((select count(*) = 1 from public.defects where id = :'d5'), 'B1 sieht EC dank Mehrfach-Zuordnung');
:AS_HOST
select public.t_ok((public.person_dept_set(:ORG, :U_B1, 'EC', false)).active = false, 'Zuordnung EC entzogen (aktiv aus, valid_to gesetzt)');
select public.t_ok((select not active and valid_to is not null from public.person_departments where org_id = :ORG and user_id = :U_B1 and dept_code = 'EC'), 'Entziehen über active/valid_to, Zeile bleibt');
:AS_B1
select public.t_ok((select count(*) = 0 from public.defects where id = :'d5'), 'nach dem Entziehen: B1 sieht EC nicht mehr');
:AS_HOST
select public.t_ok((public.person_dept_set(:ORG, :U_B1, 'EC', true)).active, 'wieder zugeordnet');
:AS_B1
select public.t_ok((select count(*) = 1 from public.defects where id = :'d5'), 'wieder sichtbar');
select public.t_ok((select count(*) = 1 from public.person_departments where org_id = :ORG), 'Zuordnungen für Mitglieder lesbar');
:AS_FREMD
select public.t_ok((select count(*) = 0 from public.person_departments where org_id = :ORG), 'Zuordnungen einer fremden Firma nicht lesbar');

-- ---------- 9. Tablet (Werker-Sitzung, own_report) ----------
:OP
insert into public.employees (org_id, first_name, last_name, personal_nr, team, start_date, created_by) values (:ORG, 'Tina', 'TabEP', '7501', 'Montage', current_date - 400, 'Test') returning id as emp \gset
update public.memberships set dept_code = 'EA' where org_id = :ORG and user_id = :U_TAB;
:AS_HOST
select public.device_register(:ORG, :U_TAB, 'EP Tablet', 'frei') as reg \gset
select (:'reg'::jsonb)->>'code' as code \gset
:AS_SRV
select public.device_pair_claim(:'code') is not null as paired \gset
:OP
update public.memberships set dept_code = 'EA' where org_id = :ORG and user_id = :U_TAB;
:AS_QM
select public.pin_issue(:'emp') as pin1 \gset
:AS_TAB
select (public.worker_login(:ORG, '7501', :'pin1')::jsonb->>'ok')::boolean as li \gset
insert into public.defects (org_id, article, error_type, location, description, direction) values (:ORG, 'EP Tablet', 'Kratzer', 'Montage', 'Am Tablet gemeldet', 'intern') returning id as dt \gset
select public.t_ok(:'li' = 't' and (select review_state = 'erstpruefung' and review_dept = 'EA' from public.defects where id = :'dt'), 'Tablet-Sitzung meldet: Erstprüfung Abteilung des Geräts');
select public.t_ok((select count(*) = 1 from public.defects where id = :'dt'), 'Tablet-Sitzung sieht die eigene Meldung (own_report)');
:AS_B1
select public.t_ok((select count(*) = 0 from public.defects where id = :'dt'), 'andere Abteilung sieht die Tablet-Meldung nicht');

-- ---------- 10. Frist, Erinnerung, Eskalation ----------
:OP
do $$ begin perform public.qual_begin(); update public.defects set review_due = current_date - 3 where review_state = 'erstpruefung'; end $$;
select public.t_ok((select count(*) >= 2 from public.defects where org_id = :ORG and review_state = 'erstpruefung' and review_due < public.org_today(:ORG)), 'Aufbau: überfällige Erstprüfungen');
select public.notify_due_first_reviews(:ORG) as n1 \gset
select public.t_ok(:'n1'::int > 0, 'notify: Erinnerungen und Eskalation erzeugt');
select public.t_ok(exists (select 1 from public.notifications where org_id = :ORG and user_id = :U_A1 and ref_type = 'erstpruefung' and title like 'Erstprüfung überfällig%')
  and exists (select 1 from public.notifications where org_id = :ORG and user_id = :U_QM and ref_type = 'erstpruefung' and title like 'Eskalation Erstprüfung%')
  and exists (select 1 from public.notifications where org_id = :ORG and user_id = :U_HOST and ref_type = 'erstpruefung' and title like 'Eskalation Erstprüfung%')
  and not exists (select 1 from public.notifications where org_id = :ORG and user_id in (:U_M, :U_L, :U_B1) and ref_type = 'erstpruefung' and title like 'Erstprüfung%überfällig%' and ref_id in (:'d1', :'dt')), 'Abteilung EA bekommt „überfällig“, QM und Host die Eskalation, Unbeteiligte nichts');
select public.notify_due_first_reviews(:ORG) as n2 \gset
select public.t_ok(:'n2'::int = 0, 'zweiter Lauf: keine Doppelmeldung');
select public.t_ok((public.notify_run()->>'neu') is not null, 'notify_run ruft die Erstprüfungs-Erinnerung mit auf');
:AS_QM
select public.defect_review_decide(:'dt', 'freigeben', '') is not null as x9 \gset
:OP
select public.notify_due_first_reviews(:ORG) as n3 \gset
select public.t_ok((select resolved_at is not null from public.notifications where org_id = :ORG and ref_id = :'dt' and title like 'Erstprüfung überfällig%' limit 1), 'entschiedene Meldung: Erinnerung wird geschlossen');

-- ---------- 11. Audit-Trail verborgen ----------
:AS_M
insert into public.defects (org_id, article, error_type, location, description, direction) values (:ORG, 'EP Sechs', 'Kratzer', 'Montage', 'Audit-Sichtbarkeit', 'intern') returning id as d6 \gset
select public.t_ok((select review_state = 'erstpruefung' from public.defects where id = :'d6'), 'Aufbau: weitere Erstprüfung in EA');
:AS_B1
select public.t_ok((select count(*) = 0 from public.audit_trail_v where entity_type = 'defect' and entity_id = :'d6'), 'B1: Audit-Einträge einer fremden Erstprüfung unsichtbar');
:AS_A1
select public.t_ok((select count(*) > 0 from public.audit_trail_v where entity_type = 'defect' and entity_id = :'d6'), 'EA: Audit-Einträge der eigenen Erstprüfung sichtbar');
:AS_QM
select public.t_ok((select count(*) > 0 from public.audit_trail_v where entity_type = 'defect' and entity_id = :'d6'), 'QM: Audit-Einträge sichtbar');

-- ---------- 11b. Melder ohne Abteilung (Klärfall), Richtungswechsel nur durch Abteilung/QM ----------
\set U_N '''00000000-0000-0000-0000-00000000f30a'''
\set AS_N 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000f30a","role":"authenticated"}'', false); set role authenticated;'
:OP
insert into auth.users (id, email) values (:U_N, 'n@ep.test');
insert into public.memberships (org_id, user_id, level, first_name, last_name, personnel_no, dept_code) values (:ORG, :U_N, 'bearbeiten', 'Nora', 'OhneAbt', '7010', null);
:AS_N
insert into public.defects (org_id, article, error_type, location, description, direction) values (:ORG, 'EP Klär', 'Kratzer', 'Montage', 'Melder ohne Abteilung', 'intern') returning id as d7 \gset
select public.t_ok((select review_state = 'erstpruefung' and review_dept is null and review_due = :'today'::date + 14 from public.defects where id = :'d7'), 'Melder ohne Abteilung: Klärfall (Erstprüfung ohne Abteilung, Frist 14 Tage) statt stilles Durchrutschen');
select public.t_ok((select count(*) = 1 from public.defects where id = :'d7'), 'Melder sieht den Klärfall selbst');
select public.t_err($$select public.defect_set_direction('$$ || :'d7' || $$', 'kunde', '')$$, 'nur die Abteilung oder das QM', 'Melder (Bearbeiter) verlässt die Erstprüfung nicht per Richtungswechsel');
select public.t_err($$update public.defects set direction = 'lieferant' where id = '$$ || :'d7' || $$'$$, 'nur die Abteilung oder das QM|Lieferant', 'auch nicht per direktem UPDATE');
select public.t_err($$select public.defect_review_decide('$$ || :'d7' || $$', 'freigeben', '')$$, 'keine Berechtigung', 'Melder gibt sich nicht selbst frei');
select public.t_err($$select public.defect_close_direct('$$ || :'d7' || $$', 'Aussortiert', 'Melder will selbst schließen')$$, 'nur durch die Abteilung oder das QM', 'Melder schließt die Erstprüfung nicht per defect_close_direct ab');
select public.t_err($$update public.defects set status = 'freigegeben' where id = '$$ || :'d7' || $$'$$, 'Status und Abschluss ändern sich nur|nur durch die Abteilung oder das QM', 'auch nicht per direktem Status-UPDATE');
:AS_A1
select public.t_ok((select count(*) = 0 from public.defects where id = :'d7'), 'Abteilung EA sieht den Klärfall nicht');
select public.t_err($$select public.defect_review_decide('$$ || :'d7' || $$', 'freigeben', '')$$, 'keine Berechtigung', 'Abteilung entscheidet den Klärfall nicht');
:AS_QM
select public.t_ok((select count(*) = 1 from public.defects where id = :'d7'), 'QM sieht den Klärfall');
:OP
select public.notify_due_first_reviews(:ORG) as nk \gset
select public.t_ok(exists (select 1 from public.notifications where org_id = :ORG and user_id = :U_QM and ref_type = 'erstpruefung' and ref_id = :'d7' and title like 'Erstprüfung ohne Abteilung%')
  and not exists (select 1 from public.notifications where org_id = :ORG and user_id = :U_A1 and ref_id = :'d7'), 'QM wird sofort informiert, Abteilungen nicht');
select public.notify_due_first_reviews(:ORG) as nk2 \gset
select public.t_ok(not exists (select 1 from public.notifications where ref_id = :'d7' group by user_id having count(*) > 1), 'Klärfall-Hinweis nur einmal je Person');
:AS_QM
select public.t_ok((public.defect_set_direction(:'d7', 'kunde', '')).direction = 'kunde', 'QM stellt den Klärfall auf Kunde um');
select public.t_ok((select review_state = 'freigegeben' and review_by = 'System' from public.defects where id = :'d7'), 'Erstprüfung endet mit „System“ als Freigeber');
:AS_N
insert into public.defects (org_id, article, error_type, location, description, direction) values (:ORG, 'EP Klär2', 'Kratzer', 'Montage', 'zweiter Klärfall', 'intern') returning id as d8 \gset
:AS_QM
select public.t_ok((public.defect_review_decide(:'d8', 'schliessen', 'Doppelmeldung, Fall schon erfasst')).review_state = 'geschlossen', 'QM schließt den Klärfall begründet (Audit mit „QM-Klärung“)');
:OP
select public.t_ok(exists (select 1 from public.audit_log where entity_id = :'d8' and text like 'Erstprüfung QM-Klärung:%'), 'Audit-Text für Klärfall');
:AS_V
insert into public.defects (org_id, article, error_type, location, description, direction) values (:ORG, 'EP Aus-Abt', 'Kratzer', 'Montage', 'Abteilung ED ohne Erstprüfung', 'intern') returning id as d9 \gset
select public.t_ok((select review_state is null from public.defects where id = :'d9'), 'Melder einer Abteilung ohne Erstprüfung: kein Eintritt (gewollt, nicht Klärfall)');

-- ---------- 12. Schalter wieder AUS: alles wie vorher ----------
:AS_HOST
select public.feature_flag_set(:ORG, 'erstpruefung', false) is not null as fl_off \gset
:AS_B1
select public.t_ok((select count(*) >= 1 from public.defects where id = :'d6'), 'Schalter AUS: laufende Erstprüfungen für alle wieder sichtbar');
:OP
select public.notify_due_first_reviews(:ORG) as n4 \gset
select public.t_ok(:'n4'::int = 0, 'Schalter AUS: keine Erinnerungen');
-- Gesamt: nichts gelöscht, Kette ok
select public.t_ok((select ok from public.audit_verify(:ORG)), 'Audit-Kette der Firma intakt');
:OP

select 'Alle Tests bestanden (5.3a Abteilungs-Erstprüfung)';
