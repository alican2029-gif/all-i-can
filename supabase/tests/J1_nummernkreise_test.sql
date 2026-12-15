-- Verhaltenstests Phase E, E2-1 (Nummernkreise: Katalog, Standard = heutiges Format, Format je Art, Rechte, Audit, Formatwechsel,
-- Zähler nur erhöhen, Rollback ohne Lücke, Stellen nie abgeschnitten). Läuft nach I2.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ADMIN 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_MELD  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_TAB   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000d8b1","role":"authenticated","session_id":"sess-d8-1"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
select extract(year from public.org_today(:ORG_A))::int as yr \gset

-- ---------- 1. Katalog ----------
select public.t_ok((select count(*) = 15 from public.number_catalog()), '15 Nummernarten');
select public.t_ok(not exists (select 1 from public.number_catalog() c where not exists (select 1 from public.feature_catalog() f where f.key = c.module and not f.never_off)), 'jedes Modul steht im Feature-Katalog und ist schaltbar');
select public.t_ok(not exists (select 1 from public.number_catalog() c where not exists (select 1 from pg_class t where t.relname = c.tbl and t.relnamespace = 'public'::regnamespace)), 'jede Tabelle existiert');
select public.t_ok((select count(distinct prefix) = 15 from public.number_catalog()), 'Standardpräfixe sind eindeutig');
select public.t_ok(public.number_formats_error('{}') is null, 'leer ist gültig');
select public.t_ok(public.number_formats_error('{"defect":{"prefix":"f","year":true,"digits":3,"reset":true}}') is not null, 'Präfix klein abgelehnt');
select public.t_ok(public.number_formats_error('{"defect":{"prefix":"FM","year":true,"digits":2,"reset":true}}') is not null, '2 Stellen abgelehnt');
select public.t_ok(public.number_formats_error('{"defect":{"prefix":"FM","year":true,"digits":7,"reset":true}}') is not null, '7 Stellen abgelehnt');
select public.t_ok(public.number_formats_error('{"defect":{"prefix":"FM","year":false,"digits":3,"reset":false}}') is not null, 'ohne Jahr kein Reset-Nein');
select public.t_ok(public.number_formats_error('{"defect":{"prefix":"A","year":true,"digits":3,"reset":true}}') is not null, 'doppeltes Präfix (A = Analysen) abgelehnt');
select public.t_ok(public.number_formats_error('{"gibtsnicht":{"prefix":"XX","year":true,"digits":3,"reset":true}}') is not null, 'unbekannte Art abgelehnt');
select public.t_ok(public.number_formats_error('{"defect":{"prefix":"FM","year":true,"digits":3,"reset":true,"x":1}}') is not null, 'unbekanntes Feld abgelehnt');
select public.t_ok(public.number_formats_error('{"defect":{"prefix":"FM","year":true,"digits":4,"reset":false}}') is null, 'gültiges Format');

-- ---------- 2. Standard = heutiges Format ----------
:AS_MELD
insert into public.defects (org_id, error_type, location, description) values (:ORG_A, 'Kratzer', 'Montage', 'J1 Standardformat') returning nr as nr_def \gset
select public.t_ok(:'nr_def' ~ ('^F-' || :yr || '-\d{3,}$'), 'Fehler: Standard F-JJJJ-NNN (' || :'nr_def' || ')');
:AS_BEAR
insert into public.risks (org_id, nr, kind, title, category, impact, likelihood, strategy, owner, review_date, created_by)
  values (:ORG_A, '', 'chance', 'J1 Chance', 'risikoKategorien:prozess', 2, 2, 'nutzen', 'M. Muster', current_date + 30, '') returning nr as nr_ch \gset
select public.t_ok(:'nr_ch' ~ '^C-\d{3,}$', 'Chance: Standard C-NNN (' || :'nr_ch' || ')');
:OP
select public.t_ok((select number_formats = '{}'::jsonb from public.org_settings where org_id = :ORG_A), 'ohne Einstellung bleibt number_formats leer');

-- ---------- 3. Lesen ----------
:AS_LES
select public.t_ok(jsonb_array_length(public.number_formats_get(:ORG_A)) = 15, 'Lesen: alle aktiven Mitglieder (Lesen-Stufe)');
:AS_TAB
select public.t_ok(jsonb_array_length(public.number_formats_get(:ORG_A)) = 15, 'Lesen: auch das Tablet');
:AS_FREMD
select public.t_err($$select public.number_formats_get('$$ || :'org_a' || $$')$$, 'Keine Berechtigung', 'Lesen: Nicht-Mitglied abgelehnt');
:AS_ANON
select public.t_err($$select public.number_formats_get('$$ || :'org_a' || $$')$$, 'permission denied', 'Lesen: anon abgelehnt');
:AS_MELD
select public.t_ok((select (e->>'next')::int > 1 and e->>'example' ~ '^F-\d{4}-\d{3,}$' from jsonb_array_elements(public.number_formats_get(:ORG_A)) e where e->>'key' = 'defect'), 'Lesen: Beispiel und nächste Nummer');

-- ---------- 4. Rechte zum Ändern ----------
\set F1 '''{"defect":{"prefix":"FM","year":false,"digits":5,"reset":true}}'''
\set SQL_SAVE '$$select public.number_formats_save(''$$ || :''org_a'' || $$'', ''$$ || :F1 || $$''::jsonb)$$'
select count(*) as n_aud0 from public.audit_log where org_id = :ORG_A and entity_type = 'settings' and text like 'Nummernkreis%' \gset
:AS_FREI
select public.t_err('select public.number_formats_save(' || quote_literal(:'org_a') || ', ' || quote_literal('{"defect":{"prefix":"FM","year":false,"digits":5,"reset":true}}') || '::jsonb)', 'Host und Administratoren', 'QM-Leitung abgelehnt');
:AS_BEAR
select public.t_err('select public.number_formats_save(' || quote_literal(:'org_a') || ', ' || quote_literal('{"defect":{"prefix":"FM","year":false,"digits":5,"reset":true}}') || '::jsonb)', 'Host und Administratoren', 'Bearbeiten abgelehnt');
:AS_MELD
select public.t_err('select public.number_formats_save(' || quote_literal(:'org_a') || ', ' || quote_literal('{"defect":{"prefix":"FM","year":false,"digits":5,"reset":true}}') || '::jsonb)', 'Host und Administratoren', 'Melden abgelehnt');
select public.t_err('select public.counter_set(' || quote_literal(:'org_a') || ', ''defect'', 5000)', 'Host und Administratoren', 'Zähler: Melden abgelehnt');
:AS_LES
select public.t_err('select public.number_formats_save(' || quote_literal(:'org_a') || ', ' || quote_literal('{"defect":{"prefix":"FM","year":false,"digits":5,"reset":true}}') || '::jsonb)', 'Host und Administratoren', 'Lesen abgelehnt');
:AS_TAB
select public.t_err('select public.number_formats_save(' || quote_literal(:'org_a') || ', ' || quote_literal('{"defect":{"prefix":"FM","year":false,"digits":5,"reset":true}}') || '::jsonb)', 'Host und Administratoren', 'Tablet abgelehnt');
select public.t_err('select public.counter_set(' || quote_literal(:'org_a') || ', ''defect'', 5000)', 'Host und Administratoren', 'Zähler: Tablet abgelehnt');
:AS_FREMD
select public.t_err('select public.number_formats_save(' || quote_literal(:'org_a') || ', ' || quote_literal('{"defect":{"prefix":"FM","year":false,"digits":5,"reset":true}}') || '::jsonb)', 'Host und Administratoren', 'Nicht-Mitglied abgelehnt');
:AS_ANON
select public.t_err('select public.number_formats_save(' || quote_literal(:'org_a') || ', ''{}''::jsonb)', 'permission denied', 'anon abgelehnt');
select public.t_err('select public.counter_set(' || quote_literal(:'org_a') || ', ''defect'', 5000)', 'permission denied', 'Zähler: anon abgelehnt');
select public.t_err('select public.number_issue(' || quote_literal(:'org_a') || ', ''defect'', '''', ''overwrite'')', 'permission denied', 'number_issue nicht direkt aufrufbar (anon)');
:AS_HOST
select public.t_err('select public.number_issue(' || quote_literal(:'org_a') || ', ''defect'', '''', ''overwrite'')', 'permission denied', 'number_issue nicht direkt aufrufbar (Host)');
select public.t_err('update public.org_settings set number_formats = ''{"defect":{"prefix":"FM","year":false,"digits":5,"reset":true}}'' where org_id = ' || quote_literal(:'org_a'), 'nur über number_formats_save|permission denied|row-level', 'direktes Schreiben abgelehnt');
:OP
select public.t_err('update public.org_settings set number_formats = ''{"defect":{"prefix":"FM","year":false,"digits":5,"reset":true}}'' where org_id = ' || quote_literal(:'org_a'), 'nur über number_formats_save', 'direktes Schreiben abgelehnt (auch Superuser)');
select public.t_ok((select count(*) = :n_aud0 from public.audit_log where org_id = :ORG_A and entity_type = 'settings' and text like 'Nummernkreis%'), 'abgelehnte Versuche schreiben nichts ins Audit');

-- ---------- 5. Ungültige Eingaben (Host) ----------
:AS_HOST
select public.t_err('select public.number_formats_save(' || quote_literal(:'org_a') || ', ''{"defect":{"prefix":"A","year":true,"digits":3,"reset":true}}''::jsonb)', 'doppelt', 'doppeltes Präfix');
select public.t_err('select public.number_formats_save(' || quote_literal(:'org_a') || ', ''{"defect":{"prefix":"F","year":true,"digits":2,"reset":true}}''::jsonb)', '3 bis 6', '2 Stellen');
select public.t_err('select public.number_formats_save(' || quote_literal(:'org_a') || ', ''[]''::jsonb)', 'Objekt', 'kein Objekt');
select public.t_err('select public.number_formats_save(' || quote_literal(:'org_a') || ', ''{"defect":{"prefix":"F-X","year":true,"digits":3,"reset":true}}''::jsonb)', 'Präfix', 'Präfix mit Sonderzeichen');
select public.t_ok((select number_formats = '{}'::jsonb from public.org_settings where org_id = :ORG_A), 'nach Fehlern unverändert');

-- ---------- 6. Formatwechsel Jahr -> fortlaufend: Zähler startet mindestens beim höchsten Stand ----------
:OP
select greatest(
  (select coalesce(max(value), 0) from public.org_counters where org_id = :ORG_A and counter_key = 'defect'),
  (select coalesce(max((substring(nr from '-(\d{1,9})$'))::int), 0) from public.defects where org_id = :ORG_A)) as hi_def \gset
select count(*) as n_def0 from public.defects where org_id = :ORG_A \gset
:AS_ADMIN
select jsonb_array_length(public.number_formats_save(:ORG_A, '{"defect":{"prefix":"fm","year":false,"digits":5,"reset":true}}')) as n \gset
:OP
select public.t_ok((select number_formats -> 'defect' = '{"prefix":"FM","year":false,"digits":5,"reset":true}'::jsonb from public.org_settings where org_id = :ORG_A), 'gespeichert (Präfix groß)');
select public.t_ok((select value >= :hi_def from public.org_counters where org_id = :ORG_A and counter_key = 'defect' and year = 0), 'neuer Zähler (fortlaufend) startet mindestens beim bisherigen Höchststand ' || :hi_def);
:AS_MELD
insert into public.defects (org_id, error_type, location, description) values (:ORG_A, 'Kratzer', 'Montage', 'J1 neues Format') returning nr as nr_new \gset
select public.t_ok(:'nr_new' = 'FM-' || lpad((:hi_def + 1)::text, 5, '0'), 'neue Nummer FM-NNNNN, direkt nach dem Höchststand (' || :'nr_new' || ')');
select public.t_ok(exists (select 1 from public.defects where org_id = :ORG_A and nr = :'nr_def'), 'bestehende Nummern bleiben unverändert');
:OP
select count(*) as n_aud1 from public.audit_log where org_id = :ORG_A and entity_type = 'settings' and text like 'Nummernkreis „Fehlermeldungen“%' \gset
select public.t_ok(:n_aud1 = 1, 'ein Audit-Eintrag je geänderter Art');
select public.t_ok((select changes -> 'defect' -> 'old' = '{"prefix":"F","year":true,"digits":3,"reset":true}'::jsonb and changes -> 'defect' -> 'new' = '{"prefix":"FM","year":false,"digits":5,"reset":true}'::jsonb
  and (changes -> 'defect' ->> 'counter_min')::int = :hi_def and by_level in ('admin', 'host')
  from public.audit_log where org_id = :ORG_A and entity_type = 'settings' and text like 'Nummernkreis „Fehlermeldungen“%'), 'Audit: alter UND neuer Stand, Mindest-Zähler');
select public.t_ok((select count(*) from public.master_data_log where org_id = :ORG_A and entity = 'settings' and new_data ? 'number_formats') >= 1, 'Stammdaten-Protokoll enthält die Änderung');
-- erneutes Speichern ohne Änderung: kein weiterer Eintrag
:AS_HOST
select jsonb_array_length(public.number_formats_save(:ORG_A, '{"defect":{"prefix":"FM","year":false,"digits":5,"reset":true}}')) as n \gset
:OP
select public.t_ok((select count(*) = :n_aud1 from public.audit_log where org_id = :ORG_A and entity_type = 'settings' and text like 'Nummernkreis „Fehlermeldungen“%'), 'ohne Änderung kein Audit-Eintrag');

-- ---------- 7. Rollback: keine Lücke durch abgebrochenes Speichern ----------
:AS_MELD
begin;
insert into public.defects (org_id, error_type, location, description) values (:ORG_A, 'Kratzer', 'Montage', 'J1 Abbruch') returning nr as nr_gone \gset
rollback;
insert into public.defects (org_id, error_type, location, description) values (:ORG_A, 'Kratzer', 'Montage', 'J1 nach Abbruch') returning nr as nr_after \gset
select public.t_ok(:'nr_gone' = :'nr_after', 'abgebrochenes Speichern hinterlässt keine Lücke (' || :'nr_gone' || ')');

-- ---------- 8. Zähler nur erhöhen ----------
:AS_FREI
select public.t_err('select public.counter_set(' || quote_literal(:'org_a') || ', ''defect'', 9000)', 'Host und Administratoren', 'Zähler: QM-Leitung abgelehnt');
:AS_ADMIN
select public.t_err('select public.counter_set(' || quote_literal(:'org_a') || ', ''defect'', 1)', 'nur erhöhen', 'Zähler absenken mit Datensätzen abgelehnt');
select public.t_err('select public.counter_set(' || quote_literal(:'org_a') || ', ''defect'', 0)', 'zwischen 1', 'Zähler 0 abgelehnt');
select public.t_err('select public.counter_set(' || quote_literal(:'org_a') || ', ''gibtsnicht'', 10)', 'Unbekannte', 'unbekannte Art');
select (public.counter_set(:ORG_A, 'defect', 1234) ->> 'changed')::boolean as ch \gset
select public.t_ok(:'ch'::boolean, 'Zähler auf 1234 erhöht');
:AS_MELD
insert into public.defects (org_id, error_type, location, description) values (:ORG_A, 'Kratzer', 'Montage', 'J1 Zähler') returning nr as nr_c \gset
select public.t_ok(:'nr_c' = 'FM-01234', 'nächste Nummer 1234 (' || :'nr_c' || ')');
:AS_HOST
select public.t_ok((public.counter_set(:ORG_A, 'defect', 1235) ->> 'changed')::boolean = false, 'gleicher Stand: nichts geändert');
:OP
select public.t_ok((select changes -> 'counter:defect' ->> 'new' = '1233' from public.audit_log where org_id = :ORG_A and text like 'Nummernkreis „Fehlermeldungen“: nächste Nummer%' order by id desc limit 1), 'Audit des Zählers mit altem und neuem Stand');
-- eine Art ohne Datensatz darf auch gesenkt werden (Firma ohne Daten, Betreiber)
:OP
select id as org_e from public.organizations where slug = 'test-ohne-listen' \gset
select public.t_ok((select rows_n = 0 from public.number_state(:'org_e', 'defect')), 'Firma ohne Fehlermeldungen');
select (public.counter_set(:'org_e', 'defect', 500) ->> 'next')::int as nx \gset
select public.t_ok(:nx = 500, 'leere Art: Zähler auf 500 gesetzt');
select (public.counter_set(:'org_e', 'defect', 3) ->> 'next')::int as nx \gset
select public.t_ok(:nx = 3, 'leere Art: Absenken erlaubt');

-- ---------- 9. Jahr mit „Reset nein“: Jahr im Text, Zähler läuft über das Jahr hinaus ----------
:AS_HOST
select jsonb_array_length(public.number_formats_save(:ORG_A, '{"defect":{"prefix":"FM","year":true,"digits":4,"reset":false}}')) as n \gset
:OP
select public.t_ok((select value >= 1234 from public.org_counters where org_id = :ORG_A and counter_key = 'defect' and year = 0), 'Jahr ja, Reset nein: Zähler bleibt im Bereich ohne Jahr (kein Rücksprung)');
:AS_MELD
insert into public.defects (org_id, error_type, location, description) values (:ORG_A, 'Kratzer', 'Montage', 'J1 Jahr ohne Reset') returning nr as nr_y \gset
select public.t_ok(:'nr_y' = 'FM-' || :yr || '-1235', 'FM-JJJJ-NNNN, Zähler läuft weiter (' || :'nr_y' || ')');

-- ---------- 10. Formatwechsel fortlaufend -> Jahr mit Reset: Zähler des Jahres startet mindestens beim Höchststand ----------
:AS_HOST
select jsonb_array_length(public.number_formats_save(:ORG_A, '{"defect":{"prefix":"FM","year":true,"digits":3,"reset":true}}')) as n \gset
:OP
select public.t_ok((select value >= 1235 from public.org_counters where org_id = :ORG_A and counter_key = 'defect' and year = :yr), 'Jahres-Zähler startet mindestens beim höchsten Stand (1235)');
:AS_MELD
insert into public.defects (org_id, error_type, location, description) values (:ORG_A, 'Kratzer', 'Montage', 'J1 Jahr mit Reset') returning nr as nr_r \gset
select public.t_ok(:'nr_r' = 'FM-' || :yr || '-1236', 'Stellen werden nie abgeschnitten (' || :'nr_r' || ')');

-- ---------- 11. Eigene Nummer im aktuellen Format zieht den Zähler mit; falsches Format wird überschrieben ----------
:AS_BEAR
insert into public.defects (org_id, nr, error_type, location, description) values (:ORG_A, 'FM-' || :yr || '-2000', 'Kratzer', 'Montage', 'J1 eigene Nummer') returning nr as nr_e \gset
select public.t_ok(:'nr_e' = 'FM-' || :yr || '-2000', 'eigene Nummer im Format bleibt (Bearbeiten)');
insert into public.defects (org_id, nr, error_type, location, description) values (:ORG_A, 'F-' || :yr || '-0777', 'Kratzer', 'Montage', 'J1 altes Format') returning nr as nr_o \gset
select public.t_ok(:'nr_o' = 'FM-' || :yr || '-2001', 'eigene Nummer im alten Format wird überschrieben (' || :'nr_o' || ')');
:AS_MELD
insert into public.defects (org_id, nr, error_type, location, description) values (:ORG_A, 'FM-' || :yr || '-9000', 'Kratzer', 'Montage', 'J1 Melder') returning nr as nr_m \gset
select public.t_ok(:'nr_m' = 'FM-' || :yr || '-2002', 'Melder kann keine eigene Nummer setzen (' || :'nr_m' || ')');

-- ---------- 12. Anlagen und Risiken (Art-Spalte, ohne Jahr) ----------
:AS_HOST
select jsonb_array_length(public.number_formats_save(:ORG_A, '{"risk_chance":{"prefix":"CH","year":true,"digits":4,"reset":true},"risk_risiko":{"prefix":"RK","year":false,"digits":3,"reset":true}}')) as n \gset
:AS_BEAR
insert into public.risks (org_id, nr, kind, title, category, impact, likelihood, strategy, owner, review_date, created_by)
  values (:ORG_A, '', 'chance', 'J1 Chance neu', 'risikoKategorien:prozess', 2, 2, 'nutzen', 'M. Muster', current_date + 30, '') returning nr as nr_ch2 \gset
select public.t_ok(:'nr_ch2' ~ ('^CH-' || :yr || '-\d{4,}$'), 'Chance mit Jahr und 4 Stellen (' || :'nr_ch2' || ')');
insert into public.risks (org_id, nr, kind, title, category, impact, likelihood, strategy, owner, review_date, created_by)
  values (:ORG_A, '', 'risiko', 'J1 Risiko neu', 'risikoKategorien:prozess', 2, 2, 'vermindern', 'M. Muster', current_date + 30, '') returning nr as nr_rk \gset
select public.t_ok(:'nr_rk' ~ '^RK-\d{3,}$', 'Risiko mit RK-NNN (' || :'nr_rk' || ')');
:OP
select public.t_ok((select count(*) = count(distinct nr) from public.risks where org_id = :ORG_A), 'Risiko- und Chancen-Nummern eindeutig');
select public.t_err('select public.number_formats_save(' || quote_literal(:'org_a') || ', ''{"asset_maschine":{"prefix":"MA","year":false,"digits":4,"reset":true},"asset_pruefmittel":{"prefix":"MA","year":false,"digits":3,"reset":true}}''::jsonb)', 'doppelt', 'gleiches Präfix für zwei Arten abgelehnt');
select jsonb_array_length(public.number_formats_save(:ORG_A, '{"asset_maschine":{"prefix":"MA","year":false,"digits":4,"reset":true}}')) as n \gset
:AS_BEAR
insert into public.assets (org_id, nr, kind, name, location, check_kind, owner, created_by) values (:ORG_A, '', 'maschine', 'J1 Maschine', 'Halle 1', 'Wartung', 'M. Muster', 'T') returning nr as nr_a \gset
select public.t_ok(:'nr_a' ~ '^MA-\d{4,}$', 'Maschine mit MA-NNNN (' || :'nr_a' || ')');
insert into public.assets (org_id, nr, kind, name, location, check_kind, owner, created_by) values (:ORG_A, 'FRITZ', 'maschine', 'J1 eigene Kennung', 'Halle 1', 'Wartung', 'M. Muster', 'T') returning nr as nr_k \gset
select public.t_ok(:'nr_k' = 'FRITZ', 'Anlagen: eigene Kennung bleibt (Bestandsverhalten)');
insert into public.assets (org_id, nr, kind, name, location, check_kind, owner, created_by) values (:ORG_A, '', 'pruefmittel', 'J1 Prüfmittel', 'Halle 1', 'Kalibrierung', 'M. Muster', 'T') returning nr as nr_p \gset
select public.t_ok(:'nr_p' ~ '^PM-\d{3,}$', 'Prüfmittel unverändert PM-NNN (' || :'nr_p' || ')');

-- ---------- 13. Zurück auf Standard, Härtung ----------
:AS_HOST
select jsonb_array_length(public.number_formats_save(:ORG_A, '{"defect":{"prefix":"F","year":true,"digits":3,"reset":true},"risk_chance":{"prefix":"C","year":false,"digits":3,"reset":true},"risk_risiko":{"prefix":"R","year":false,"digits":3,"reset":true},"asset_maschine":{"prefix":"AN","year":false,"digits":3,"reset":true}}')) as n \gset
:OP
select public.t_ok((select number_formats = '{}'::jsonb from public.org_settings where org_id = :ORG_A), 'Standardwerte werden nicht gespeichert (number_formats leer)');
:AS_MELD
insert into public.defects (org_id, error_type, location, description) values (:ORG_A, 'Kratzer', 'Montage', 'J1 zurück') returning nr as nr_back \gset
select public.t_ok(:'nr_back' ~ ('^F-' || :yr || '-\d{4,}$') and (substring(:'nr_back' from '-(\d+)$'))::int > 2002, 'zurück auf F-JJJJ-NNN ohne Rücksprung (' || :'nr_back' || ')');
:OP
select public.t_ok((select count(*) = count(distinct nr) from public.defects where org_id = :ORG_A), 'Fehlernummern eindeutig');
select public.t_ok(not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname in ('number_catalog', 'number_format_eff', 'number_formats_error', 'number_regex', 'number_text', 'number_pattern',
  'number_state', 'number_issue', 'qual_number', 'fach_number', 'number_formats_get', 'number_formats_save', 'counter_set', 'org_settings_number_guard')
  and (has_function_privilege('anon', oid, 'execute') or coalesce(proconfig::text, '') not like '%search_path=public, pg_temp%')), 'fester search_path, kein anon');
select public.t_ok(not has_function_privilege('authenticated', 'public.number_issue(uuid, text, text, text)', 'execute') and not has_function_privilege('authenticated', 'public.number_state(uuid, text)', 'execute')
  and has_function_privilege('authenticated', 'public.number_formats_save(uuid, jsonb)', 'execute') and has_function_privilege('authenticated', 'public.counter_set(uuid, text, integer)', 'execute'), 'interne Funktionen nicht für Anwender');
select public.t_ok((select ok from public.audit_verify(:ORG_A)) and (select ok from public.master_data_verify(:ORG_A)), 'Audit-Ketten gültig');
select 'Alle Tests bestanden (J1 Nummernkreise)';
