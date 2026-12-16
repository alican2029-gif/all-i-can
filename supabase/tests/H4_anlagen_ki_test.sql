-- Verhaltenstests Phase D, D8a (Anlagen-KI: Firmenschalter, Handbuch-Auszug, Qualifikationsstatus, Chat-Protokoll). Läuft nach H3.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_ADMIN 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEGR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_TAB   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000d8b1","role":"authenticated","session_id":"sess-d8-1"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'
\set AS_SRV   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000d8b1', 'geraet-d8@geraete.allican.invalid') on conflict do nothing;
insert into public.workplaces (org_id, team, name) values (:ORG_A, 'Montage', 'Test D8 Presse') on conflict do nothing;
select id as wp from public.workplaces where org_id = :ORG_A and name = 'Test D8 Presse' \gset
insert into public.assets (org_id, nr, kind, name, location, workplace_id, check_kind, owner, created_by) values (:ORG_A, 'AN-D81', 'maschine', 'Test D8 Presse', 'Halle 1', :'wp', 'Wartung', 'M. Muster', 'T') returning id as as1 \gset
insert into public.assets (org_id, nr, kind, name, location, check_kind, owner, created_by) values (:ORG_A, 'AN-D82', 'maschine', 'Test D8 ohne Platz', 'Halle 1', 'Wartung', 'M. Muster', 'T') returning id as as2 \gset
insert into public.assets (org_id, nr, kind, name, location, workplace_id, check_kind, owner, created_by, locked, lock_reason) values (:ORG_A, 'AN-D83', 'maschine', 'Test D8 gesperrt', 'Halle 1', :'wp', 'Wartung', 'M. Muster', 'T', true, 'Defekt') returning id as as3 \gset
insert into public.skills (org_id, name, category, interval_months, teams, workplace_id, created_by) values (:ORG_A, 'Test D8 Presse bedienen', 'qualiKategorien:maschine', 12, array['Montage'], :'wp', 'T') returning id as sk \gset
insert into public.employees (org_id, first_name, last_name, personal_nr, team, start_date, created_by) values (:ORG_A, 'Anna', 'Dacht1', '8801', 'Montage', current_date - 900, 'T') returning id as e1 \gset
insert into public.employees (org_id, first_name, last_name, personal_nr, team, start_date, created_by) values (:ORG_A, 'Bernd', 'Dacht2', '8802', 'Montage', current_date - 900, 'T') returning id as e2 \gset
insert into public.employees (org_id, first_name, last_name, personal_nr, team, start_date, created_by) values (:ORG_A, 'Cem', 'Dacht3', '8803', 'Montage', current_date - 900, 'T') returning id as e3 \gset
insert into public.employees (org_id, first_name, last_name, personal_nr, team, start_date, created_by) values (:ORG_A, 'Dora', 'Dacht4', '8804', 'Logistik', current_date - 900, 'T') returning id as e4 \gset
insert into public.employees (org_id, first_name, last_name, personal_nr, team, start_date, created_by) values (:ORG_A, 'Eva', 'Dacht5', '8805', 'Montage', current_date - 900, 'T') returning id as e5 \gset
insert into public.training_records (org_id, employee_id, skill_id, status, trained_at, trainer, effective, created_by) values
  (:ORG_A, :'e1', :'sk', 'geschult', current_date - 100, 'T. Trainer', true, 'T'),
  (:ORG_A, :'e3', :'sk', 'geschult', current_date - 345, 'T. Trainer', true, 'T'),
  (:ORG_A, :'e5', :'sk', 'geschult', current_date - 400, 'T. Trainer', true, 'T');
select public.t_ok((select valid_until > current_date from public.training_records where employee_id = :'e1')
  and (select valid_until between current_date and current_date + 30 from public.training_records where employee_id = :'e3')
  and (select valid_until < current_date from public.training_records where employee_id = :'e5'), 'Testdaten: gültig / bald ablaufend / abgelaufen');

-- Tablet anlegen und koppeln, Werker-PINs
:AS_ADMIN
select public.device_register(:ORG_A, '00000000-0000-0000-0000-00000000d8b1', 'Test D8 Tablet', 'frei') as reg \gset
select (:'reg'::jsonb)->>'code' as code \gset
:AS_SRV
select public.device_pair_claim(:'code') is not null as paired \gset
:AS_FREI
select public.pin_issue(:'e1') as pin1 \gset
select public.pin_issue(:'e2') as pin2 \gset
select public.pin_issue(:'e3') as pin3 \gset
select public.pin_issue(:'e4') as pin4 \gset
select public.pin_issue(:'e5') as pin5 \gset

-- ---------- 1. Firmenschalter ----------
:AS_TAB
select public.worker_login(:ORG_A, '8801', :'pin1') is not null as li \gset
select public.t_ok(not coalesce((select ai_asset_chat from public.org_settings where org_id = :ORG_A), false), 'Standard: Anlagen-KI aus');
select public.t_ok(public.asset_ai_context(:ORG_A, :'as1')->>'result' = 'aus', 'ausgeschaltet: Kontext liefert „aus“');
:AS_BEAR
update public.org_settings set ai_asset_chat = true where org_id = :ORG_A;
:OP
select public.t_ok(not (select ai_asset_chat from public.org_settings where org_id = :ORG_A), 'Bearbeiter kann den Schalter nicht ändern');
:AS_ADMIN
update public.org_settings set ai_asset_chat = true where org_id = :ORG_A;
:OP
select public.t_ok((select ai_asset_chat from public.org_settings where org_id = :ORG_A), 'Administrator schaltet ein');
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and entity_type = 'settings' and text = 'Firmenschalter „Anlagen-KI am Tablet“ eingeschaltet'), 'Schalter im Audit-Trail');

-- ---------- 2. Handbuch-Auszug: Entwurf ab Bearbeiten, Freigabe ab Freigeben ----------
:AS_BEGR
select public.t_err($$select public.asset_excerpt_save('$$ || :'org_a' || $$', '$$ || :'as1' || $$', 'Dieser Text ist lang genug für den Test.')$$, 'Berechtigung', 'Melder speichert keinen Auszug');
:AS_TAB
select public.t_err($$select public.asset_excerpt_save('$$ || :'org_a' || $$', '$$ || :'as1' || $$', 'Dieser Text ist lang genug für den Test.')$$, 'Berechtigung', 'Tablet speichert keinen Auszug');
:AS_BEAR
select public.t_err($$select public.asset_excerpt_save('$$ || :'org_a' || $$', '$$ || :'as1' || $$', 'zu kurz')$$, '20 bis 30', 'zu kurzer Auszug abgelehnt');
select public.asset_excerpt_save(:ORG_A, :'as1', 'Die Presse arbeitet mit höchstens 6 bar. Vor dem Rüsten den Hauptschalter ausschalten und sichern.') as x1 \gset
select public.asset_excerpt_save(:ORG_A, :'as1', 'Die Presse arbeitet mit höchstens 6 bar. Vor dem Rüsten den Hauptschalter ausschalten und sichern. Schutzhaube schließen.') as x1b \gset
select public.t_ok(:'x1' = :'x1b' and (select count(*) = 1 and max(rev) = 1 from public.asset_manual_excerpts where asset_id = :'as1'), 'Entwurf wird überschrieben, nicht verdoppelt');
select public.t_err($$select public.asset_excerpt_release('$$ || :'org_a' || $$', '$$ || :'x1' || $$')$$, 'Stufe', 'Bearbeiter kann nicht freigeben');
select public.t_err($$update public.asset_manual_excerpts set status = 'gueltig', released_at = now() where id = '$$ || :'x1' || $$'$$, 'vorgesehenen Funktionen|row-level security|permission denied', 'Direktes Freischalten abgelehnt');
:AS_FREI
select public.asset_excerpt_release(:ORG_A, :'x1');
:OP
select public.t_ok((select status = 'gueltig' and released_at is not null and sha256 ~ '^[0-9a-f]{64}$' from public.asset_manual_excerpts where id = :'x1'), 'freigegeben: gültig mit SHA-256');
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and entity_type = 'asset' and entity_id = :'as1' and text like 'Handbuch-Auszug freigegeben (Revision 1, SHA-256 %'), 'Freigabe im Audit-Trail');
select public.t_ok(not exists (select 1 from public.audit_log where org_id = :ORG_A and text like '%6 bar%'), 'Auszugstext nie im Audit-Trail');
select public.t_err($$update public.asset_manual_excerpts set body = 'Manipulierter Text, der lang genug ist.' where id = '$$ || :'x1' || $$'$$, 'unveränderlich|vorgesehenen', 'Freigegebener Auszug unveränderlich');
select public.t_err($$delete from public.asset_manual_excerpts where id = '$$ || :'x1' || $$'$$, 'Löschen|vorgesehenen', 'Auszug nicht löschbar');
:AS_BEAR
select public.asset_excerpt_save(:ORG_A, :'as1', 'Revision zwei: Die Presse arbeitet mit höchstens 6 bar. Schutzhaube vor jedem Hub schließen.') as x2 \gset
select public.t_ok((select rev = 2 and status = 'entwurf' from public.asset_manual_excerpts where id = :'x2'), 'neue Revision als Entwurf');
select public.t_ok((select count(*) = 2 from public.asset_manual_excerpts where asset_id = :'as1'), 'Bearbeiter sieht Revisionen');
:AS_TAB
select public.t_ok((select count(*) = 0 from public.asset_manual_excerpts), 'Tablet liest die Auszug-Tabelle nie');
:AS_LES
select public.t_ok((select count(*) = 0 from public.asset_manual_excerpts), 'Leser sieht keine Auszüge');

-- Der Entwurf (Revision 2) erreicht den Shopfloor nie, bevor er freigegeben ist
:AS_TAB
select public.t_ok(public.asset_ai_context(:ORG_A, :'as1')->'excerpt'->>'rev' = '1' and public.asset_ai_context(:ORG_A, :'as1')->'excerpt'->>'text' not like '%Revision zwei%', 'Tablet bekommt nur den gültigen Auszug');

-- ---------- 3. Kontext und Qualifikationsstatus ----------
select public.t_ok(public.asset_ai_context(:ORG_A, :'as1')->>'result' = 'ok' and public.asset_ai_context(:ORG_A, :'as1')->>'qual' = 'darf'
  and public.asset_ai_context(:ORG_A, :'as1')->>'block' is null and public.asset_ai_context(:ORG_A, :'as1')->'asset'->>'nr' = 'AN-D81', 'Werker mit Schulung: darf');
select public.t_ok(position(:'e1' in public.asset_ai_context(:ORG_A, :'as1')::text) = 0 and public.asset_ai_context(:ORG_A, :'as1')::text not like '%Dacht%' and public.asset_ai_context(:ORG_A, :'as1')::text not like '%8801%',
  'Kontext enthält weder Mitarbeiter-ID noch Namen noch Personalnummer');
select public.t_ok(public.asset_ai_context(:ORG_A, :'as1', false)->'excerpt' is null or public.asset_ai_context(:ORG_A, :'as1', false)->>'excerpt' is null, 'ohne Text: kein Auszug im Status');
select public.t_ok(public.asset_ai_context(:ORG_A, :'as2')->>'qual' = 'keine_vorgabe' and public.asset_ai_context(:ORG_A, :'as2')->>'block' = 'kein_auszug', 'Anlage ohne Arbeitsplatz: keine_vorgabe, kein Auszug');
select public.t_ok(public.asset_ai_context(:ORG_A, :'as3')->>'block' = 'gesperrt' and public.asset_ai_context(:ORG_A, :'as3')->>'ampel' = 'rot', 'gesperrte Anlage blockiert');
select public.t_ok(public.asset_ai_context(:ORG_A, gen_random_uuid())->>'result' = 'keine_anlage', 'unbekannte Anlage');
select public.worker_logout(:ORG_A) as x \gset
select public.t_ok(public.asset_ai_context(:ORG_A, :'as1')->>'result' = 'recht', 'Tablet ohne Werker: kein Zugriff');
select public.worker_login(:ORG_A, '8802', :'pin2') is not null as li \gset
select public.t_ok(public.asset_ai_context(:ORG_A, :'as1')->>'qual' = 'nicht_freigegeben' and public.asset_ai_context(:ORG_A, :'as1')->>'block' = 'nicht_freigegeben', 'ohne Schulung: nicht freigegeben, blockiert');
select public.worker_login(:ORG_A, '8803', :'pin3') is not null as li \gset
select public.t_ok(public.asset_ai_context(:ORG_A, :'as1')->>'qual' = 'bald_ablaufend' and public.asset_ai_context(:ORG_A, :'as1')->>'block' is null, 'Schulung läuft in ≤ 30 Tagen ab: Hinweis, kein Verbot');
select public.worker_login(:ORG_A, '8804', :'pin4') is not null as li \gset
select public.t_ok(public.asset_ai_context(:ORG_A, :'as1')->>'qual' = 'keine_vorgabe', 'Team ohne Pflicht an dieser Anlage: keine_vorgabe');
select public.worker_login(:ORG_A, '8805', :'pin5') is not null as li \gset
select public.t_ok(public.asset_ai_context(:ORG_A, :'as1')->>'qual' = 'nicht_freigegeben', 'abgelaufene Schulung: nicht freigegeben');
:AS_BEAR
select public.t_ok(public.asset_ai_context(:ORG_A, :'as1')->>'result' = 'ok' and public.asset_ai_context(:ORG_A, :'as1')->>'qual' = 'unbekannt', 'Büro-Konto: Status unbekannt (kein Werker)');
:AS_LES
select public.t_ok(public.asset_ai_context(:ORG_A, :'as1')->>'result' = 'recht', 'Leser: kein Zugriff');
:AS_FREMD
select public.t_ok(public.asset_ai_context(:ORG_A, :'as1')->>'result' = 'recht', 'fremde Firma: kein Zugriff');
:AS_ANON
select public.t_err($$select public.asset_ai_context('$$ || :'org_a' || $$', '$$ || :'as1' || $$')$$, 'permission denied', 'anon: kein Zugriff');

-- Bildanleitung des Arbeitsplatzes fließt strukturiert ein
:OP
insert into public.documents (org_id, kind, title, mode, owner) values (:ORG_A, 'AA', 'Test D8 Presse rüsten', 'anleitung', 'B. Muster') returning id as dg \gset
alter table public.document_revisions disable trigger user;
insert into public.document_revisions (org_id, document_id, rev, status, guide)
  values (:ORG_A, :'dg', 1, 'gueltig', ('{"workplaceId":"' || :'wp' || '","machine":"Test D8 Presse","article":"","psa":["handschuhe"],"tools":["Schlüssel"],"minutes":5,"steps":[{"id":"s1","title":"Hauptschalter aus","hint":"Sichern","level":"gefahr","pictos":[]}]}')::jsonb);
alter table public.document_revisions enable trigger user;
:AS_BEAR
select public.t_ok(jsonb_array_length(public.asset_ai_context(:ORG_A, :'as1')->'guides') = 1 and public.asset_ai_context(:ORG_A, :'as1')->'guides'->0->'steps'->0->>'level' = 'gefahr'
  and public.asset_ai_context(:ORG_A, :'as1')->'guides'->0->'psa'->>0 = 'handschuhe', 'gültige Bildanleitung des Arbeitsplatzes im Kontext');
select public.t_ok(public.asset_ai_context(:ORG_A, :'as2')->>'block' = 'kein_auszug' and jsonb_array_length(public.asset_ai_context(:ORG_A, :'as2')->'guides') = 0, 'Anleitung anderer Arbeitsplätze fließt nicht ein');

-- ---------- 4. Chat-Protokoll ----------
select public.t_ok((select count(*) = 0 from information_schema.columns where table_schema = 'public' and table_name = 'asset_ai_log'
  and column_name ~* '(employee|user|device|worker|session|person|pin|tablet|name|ip$)'), 'Protokoll: keine Spalte mit Personen-, Geräte- oder Sitzungsbezug');
:AS_TAB
select public.t_err($$select public.asset_ai_log_write('$$ || :'org_a' || $$', '$$ || :'as1' || $$', 'Frage', 'Antwort', 'de', 'answered', false, 1, null, false, 'ollama')$$, 'permission denied|Nur der Server', 'Tablet schreibt nicht ins Protokoll');
:AS_BEAR
select public.t_err($$select public.asset_ai_log_write('$$ || :'org_a' || $$', '$$ || :'as1' || $$', 'Frage', 'Antwort', 'de', 'answered', false, 1, null, false, 'ollama')$$, 'permission denied|Nur der Server', 'Bearbeiter schreibt nicht ins Protokoll');
:AS_SRV
select public.asset_ai_log_write(:ORG_A, :'as1', 'Welcher Druck gilt?', 'Höchstens 6 bar.', 'de', 'answered', false, 1, null, false, 'ollama');
select public.asset_ai_log_write(:ORG_A, :'as1', 'Welches Reinigungsmittel?', 'Dazu steht nichts im Handbuch.', 'tr', 'not_in_manual', false, 1, null, true, 'n8n');
select public.t_err($$select public.asset_ai_log_write('$$ || :'org_a' || $$', '$$ || :'as1' || $$', 'F', 'A', 'de', 'erfunden', false, 1, null, false, 'n8n')$$, 'outcome', 'unbekanntes Ergebnis abgelehnt');
select public.t_err($$select public.asset_ai_log_write('$$ || :'org_a' || $$', gen_random_uuid(), 'F', 'A', 'de', 'answered', false, 1, null, false, 'n8n')$$, 'Anlage nicht gefunden', 'fremde Anlage abgelehnt');
select count(*) as n from (select public.asset_ai_log_write(:ORG_A, :'as1', 'Frage ' || g, 'Antwort', 'de', 'blocked', true, null, null, false, 'ollama') from generate_series(1, 4) g) x \gset
:OP
select public.t_ok((select bool_and(asked_at = date_trunc('hour', asked_at)) from public.asset_ai_log where org_id = :ORG_A), 'Zeitpunkt auf die volle Stunde gerundet');
select public.t_err($$insert into public.asset_ai_log (org_id, asset_id, asset_nr, asked_at, question, answer, lang, outcome, provider) values ('$$ || :'org_a' || $$', '$$ || :'as1' || $$', 'AN-D81', now(), 'q', 'a', 'de', 'answered', 'n8n')$$, 'nur vom Server', 'direktes Schreiben abgelehnt');
:AS_FREI
select public.t_err($$select count(*) from public.asset_ai_log$$, 'permission denied', 'Tabelle nicht direkt lesbar');
select public.t_ok((select count(*) = 6 from public.asset_ai_log_list(:ORG_A, :'as1')), 'Freigeber liest das Protokoll');
select public.t_ok((select not bool_or(to_jsonb(l) ? 'qual_warning') from public.asset_ai_log_list(:ORG_A, :'as1') l), 'Protokollzeilen ohne Warn-Flag');
select public.t_ok((select qual_warnings is null and total = 6 and not_in_manual = 1 and blocked = 4 from public.asset_ai_gaps(:ORG_A) where asset_id = :'as1'), 'Lückenbericht: Warn-Zähler unter 5 ausgeblendet');
:AS_SRV
select public.asset_ai_log_write(:ORG_A, :'as1', 'Noch eine', 'Antwort', 'de', 'blocked', true, null, null, false, 'ollama');
:AS_FREI
select public.t_ok((select qual_warnings = 5 from public.asset_ai_gaps(:ORG_A) where asset_id = :'as1'), 'Lückenbericht: Warn-Zähler ab 5');
:AS_BEAR
select public.t_err($$select * from public.asset_ai_log_list('$$ || :'org_a' || $$')$$, 'Berechtigung', 'Bearbeiter liest das Protokoll nicht');
select public.t_err($$select * from public.asset_ai_gaps('$$ || :'org_a' || $$')$$, 'Berechtigung', 'Bearbeiter liest den Lückenbericht nicht');
:AS_TAB
select public.t_err($$select * from public.asset_ai_log_list('$$ || :'org_a' || $$')$$, 'Berechtigung|permission', 'Tablet liest das Protokoll nicht');
:AS_FREI
select id as l1 from public.asset_ai_log_list(:ORG_A, :'as1') where question like 'Welcher Druck%' \gset
select public.t_err($$select public.asset_ai_log_redact('$$ || :'org_a' || $$', '$$ || :'l1' || $$')$$, 'Berechtigung', 'Freigeber schwärzt nicht (ab Administrator)');
:AS_ADMIN
select public.asset_ai_log_redact(:ORG_A, :'l1');
:OP
select public.t_ok((select question = '[geschwärzt]' and answer = '[geschwärzt]' and redacted_at is not null and outcome = 'answered' from public.asset_ai_log where id = :'l1'), 'Geschwärzt: Text weg, Kennzahlen bleiben');
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and text = 'Eintrag im KI-Protokoll der Anlage geschwärzt'), 'Schwärzen im Audit-Trail (ohne Text)');
select public.t_err($$update public.asset_ai_log set outcome = 'blocked' where id = '$$ || :'l1' || $$'$$, 'nur Schwärzen|vorgesehenen|nur vom Server', 'Protokoll nicht änderbar');
select public.t_err($$delete from public.asset_ai_log$$, 'Löschen', 'Protokoll nicht löschbar');
-- Frist
select set_config('allican.ailog_op', 'on', false);
insert into public.asset_ai_log (org_id, asset_id, asset_nr, asked_at, question, answer, lang, outcome, provider) values (:ORG_A, :'as1', 'AN-D81', now() - interval '400 days', 'alte Frage', 'alte Antwort', 'de', 'answered', 'n8n');
select set_config('allican.ailog_op', '', false);
:AS_ADMIN
select public.t_err($$select public.asset_ai_log_expire('$$ || :'org_a' || $$', now())$$, 'permission denied|Nur der Server', 'Fristlauf nicht im Browser');
:AS_SRV
select public.t_err($$select public.asset_ai_log_expire('$$ || :'org_a' || $$', now() - interval '10 days')$$, 'mindestens 30 Tage', 'Frist unter 30 Tagen abgelehnt');
select public.asset_ai_log_expire(:ORG_A, now() - interval '365 days') as ex \gset
select public.t_ok(:'ex' = 1, 'Fristlauf schwärzt genau den alten Eintrag');
:OP
select public.t_ok(exists (select 1 from public.audit_log where org_id = :ORG_A and text like 'KI-Protokoll der Anlagen: 1 Einträge nach Ablauf der Frist geschwärzt'), 'Fristlauf im Audit-Trail');

-- Frist 90 Tage (AP H4, Wartungslauf): 89 Tage alt bleibt, 91 Tage alt wird geschwärzt, Kennzahlen bleiben, zweiter Lauf = 0
select set_config('allican.ailog_op', 'on', false);
insert into public.asset_ai_log (org_id, asset_id, asset_nr, asked_at, question, answer, lang, outcome, provider) values
  (:ORG_A, :'as1', 'AN-D81', date_trunc('hour', now() - interval '89 days'), 'Frage 89', 'Antwort 89', 'de', 'answered', 'n8n'),
  (:ORG_A, :'as1', 'AN-D81', date_trunc('hour', now() - interval '91 days'), 'Frage 91', 'Antwort 91', 'de', 'not_in_manual', 'n8n');
select set_config('allican.ailog_op', '', false);
:AS_SRV
select public.asset_ai_log_expire(:ORG_A, now() - interval '90 days') as ex90 \gset
select public.t_ok(:'ex90' = 1, 'Frist 90 Tage: genau der 91 Tage alte Eintrag wird geschwärzt');
select public.asset_ai_log_expire(:ORG_A, now() - interval '90 days') as ex90b \gset
select public.t_ok(:'ex90b' = 0, 'zweiter Lauf schwärzt nichts mehr');
:OP
select public.t_ok((select question = 'Frage 89' and answer = 'Antwort 89' and redacted_at is null from public.asset_ai_log where org_id = :ORG_A and question = 'Frage 89'), '89 Tage alt: Text bleibt');
select public.t_ok((select answer = '[geschwärzt]' and outcome = 'not_in_manual' and asset_nr = 'AN-D81' and lang = 'de' and redacted_at is not null from public.asset_ai_log where org_id = :ORG_A and asked_at = date_trunc('hour', now() - interval '91 days')), '91 Tage alt: Text weg, Ergebnis/Anlage/Sprache bleiben (Zähler)');

-- ---------- 5. Härtung ----------
select public.t_ok(not exists (select 1 from pg_proc where proname in ('asset_excerpt_save', 'asset_excerpt_release', 'asset_ai_qual', 'asset_ai_context', 'asset_ai_log_write', 'asset_ai_log_list', 'asset_ai_gaps', 'asset_ai_log_redact', 'asset_ai_log_expire', 'org_settings_ai_asset_audit', 'asset_excerpt_guard', 'asset_ai_log_guard')
  and (has_function_privilege('anon', oid, 'execute') or not coalesce(proconfig::text, '') like '%search_path=public%')), 'fester search_path, kein anon');
select public.t_ok(not has_function_privilege('authenticated', 'public.asset_ai_log_write(uuid, uuid, text, text, text, text, boolean, integer, text, boolean, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.asset_ai_log_expire(uuid, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.asset_ai_qual(uuid, uuid, uuid)', 'execute'), 'Server-Funktionen für authenticated gesperrt');
select public.t_ok(not has_table_privilege('anon', 'public.asset_ai_log', 'select') and not has_table_privilege('anon', 'public.asset_manual_excerpts', 'select')
  and not has_table_privilege('authenticated', 'public.asset_ai_log', 'select'), 'Tabellen: kein anon, Protokoll nicht direkt lesbar');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select 'Alle Tests bestanden (D8a Anlagen-KI)';
