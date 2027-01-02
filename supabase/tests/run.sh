#!/bin/bash
# Testumgebung: lokaler PostgreSQL 16 (Socket /tmp/pg, Port 5544); die Datenbank „test“ wird bei jedem Lauf neu angelegt.
# Gesamttest AP 1a–1k und 2a–2l: Neuinstallation, zweiter Lauf, Verhaltenstests, zweiter Lauf mit Daten, Parallelbetrieb, Zeitzone, Manipulation, FSK
set -e
cd "$(dirname "$0")/.."   # Ordner supabase/
P="psql -h /tmp/pg -p 5544 -U postgres -d test -v ON_ERROR_STOP=1 -qtA"
tests/fresh.sh 2 | sed 's/^/  /'
$P -f tests/10_core_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed 's/^ */  Verhaltenstests: /'
$P -f tests/20_anbindung_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 1b: /"
$P -f tests/30_stammdaten_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 1c: /"
$P -f tests/40_fachdaten_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 1d: /"
$P -f tests/50_qualitaet_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 1e: /"
$P -f tests/60_pruefen_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 1f: /"
$P -f tests/70_fmea_pareto_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 1g: /"
$P -f tests/80_audits_projekte_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 1h: /"
$P -f tests/90_dokumente_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 1i: /"
$P -f tests/95_dateien_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 1j: /"
$P -f tests/99_abschluss_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 1k: /"
$P -f tests/A2_mass_dxf_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 2a: /"
$P -f tests/A3_mass_ap2_rest_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 2i–2l: /"
$P -f tests/B3a_lieferanten_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 3a: /"
$P -f tests/B3b_controlling_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 3b: /"
$P -f tests/B3c_bewertung_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 3c: /"
$P -f tests/B3d_akte_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 3d: /"
$P -f tests/B3e_lieferantenaudit_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 3e: /"
$P -f tests/B3f_kosten_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 3f: /"
$P -f tests/B3g_abschluss_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 3g: /"
$P -f tests/C5b_lesebestaetigung_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 5b: /"
$P -f tests/C5c_bildanleitung_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 5c: /"
$P -f tests/C5e_schichtuebergabe_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 5e: /"
$P -f tests/C5g_abschluss_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 5g: /"
$P -f tests/C5h_werker_pin_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 5h: /"
$P -f tests/C5i_uebergabe_werker_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 5i: /"
$P -f tests/C5j_benachrichtigungen_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 5j: /"
$P -f tests/C5k_videos_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 5k: /"
$P -f tests/C5l_abschluss_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 5l: /"
$P -f tests/D1_haertung_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests Härtung: /"
$P -f tests/E1_checklisten_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests B1: /"
$P -f tests/E2_lpa_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests B2: /"
$P -f tests/E3_lpa_plan_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests B3: /"
$P -f tests/E4_ki_audit_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests KI-Audit: /"
$P -f tests/E5_schulung_erinnerung_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests B5: /"
$P -f tests/E6_startwert_kategorien_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests Startwerte: /"
$P -f tests/E7_unterschriften_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests B4: /"
$P -f tests/F1_abschluss_feedback_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests B7: /"
$P -f tests/F2_team_board_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests B9: /"
$P -f tests/F3_lehrlingsplan_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests B10: /"
$P -f tests/F4_phase_b_demo_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests B12: /"
$P -f tests/F5_live_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 4a: /"
$P -f tests/F6_live_sessions_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 4b: /"
$P -f tests/F7_live_board_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 4c-1: /"
$P -f tests/F8_live_board_gruppen_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 4c-2: /"
$P -f tests/F9_live_quiz_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 4d-1: /"
$P -f tests/G1_quiz_wirksamkeit_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 4d-2: /"
$P -f tests/F10_live_qa_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 4e-1: /"
$P -f tests/F11_live_puls_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests 4e-2: /"
$P -f tests/G2_review_puls_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed "s/^ */  Verhaltenstests Puls-Verlauf: /"
$P -f tests/G3_phase_c_abschluss_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|Fehler|error" | sed "s/^ */  Verhaltenstests 4f: /"
$P -f tests/G4_live_gast_abgelehnt_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests D1 Gäste: /"
$P -f tests/H1_quiz_herkunft_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests D4 Herkunft: /"
$P -f tests/H2_live_ki_gruppen_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests D5 KI-Gruppen: /"
$P -f tests/H3_ki_einstellung_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests D5b KI-Einstellung: /"
$P -f tests/H4_anlagen_ki_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests D8a Anlagen-KI: /"
$P -f tests/H5_feature_flags_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests 7a Feature-Flags: /"
$P -f tests/I1_auswahllisten_pakete_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests E1-1 Auswahllisten-Pakete: /"
$P -f tests/I2_demo_module_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests E1-2 Demo-Befüllung und Module: /"
$P -f tests/J1_nummernkreise_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests E2-1 Nummernkreise: /"
$P -f tests/J2_pflichtfelder_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests E2-4 Pflichtfelder: /"
$P -f tests/K1_vertretung_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests E3-1 Vertretung: /"
$P -f tests/K2_vertretung_benachrichtigung_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests E3-5 Vertretung Benachrichtigung: /"
$P -f tests/L1_massenbearbeitung_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests E4-1 Massenbearbeitung: /"
$P -f tests/L2_umhaengen_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests E4-5 Umhängen: /"
$P -f tests/M1_auth_users_exposed_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests Sicherheit auth_users_exposed: /"
$P -f tests/N1_end_to_end_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests E2E vor Phase F: /"
$P -f tests/O1_branding_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests 7b-1 Erscheinungsbild: /"
$P -f tests/P1_firma_deaktivieren_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests 7d-1 Firma deaktivieren: /"
$P -f tests/Q1_qms_kern_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests Startprofil QMS-Kern: /"
$P -f tests/R1_wirksamkeit_aenderung_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests Wirksamkeit und Änderungsmanagement: /"
$P -f tests/S1_dokument_revision_benachrichtigung_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests Benachrichtigung neue Dokument-Revision: /"
$P -f tests/T1_fmea_quellen_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests FMEA Fehlerart und Quellen: /"
$P -f tests/U1_bruecke_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests Brücke FMEA-Prüfkarte-Maßprotokoll: /"
$P -f tests/V1_audit_team_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests Auditteam, Unabhängigkeit, Durchführungsart: /"
$P -f tests/W1_audit_jahresplan_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests Audit-Jahresplan, Belastung, Verschieben und Stornieren, Übernahme: /"
$P -f tests/X1_dokument_texte_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests Dokument-Texte, Volltextsuche, Entwurf-Tausch, Freigabe-Sperre: /"
$P -f tests/Y1_zeugnis_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests Zeugnisprüfung, Siegel, Server-Rechnung, Zeugnispflicht im Prüfauftrag: /"
$P -f tests/Z1_richtung_kundenfassung_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests Richtung, Kundenfassung, Abschluss je Richtung, Siegel: /"
$P -f tests/Z2_lieferant_8d_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests Lieferanten-8D (Anforderung, Antwort, Runden, Akzeptieren, Storno): /"
$P -f tests/AA1_erstpruefung_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests Abteilungs-Erstprüfung (RLS, Schreibschutz, Mehrfach-Abteilung, Fristen): /"
$P -f tests/Z1_interne_funktionen_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests Interne Funktionen und Sequenzen (Rechte): /"
$P -f tests/Z3_report8d_defaults_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR|error" | sed "s/^ */  Verhaltenstests 8D-JSON-Defaults (fehlende Unterfelder werden ergänzt): /"
for f in migrations/*.sql; do $P -f $f >/dev/null 2>&1 || { echo "FEHLER zweiter Lauf mit Daten: $f"; exit 1; }; done; echo "  Migrationen erneut auf befüllter DB: ok"
ORG=$($P -c "select id from organizations where slug='muster-fertigung'")
cat > /tmp/conc.sql <<SQL
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}', false);
set role authenticated;
select count(public.audit_event('$ORG', 'export', 'system', g::text, '', 'Export ' || g)) from generate_series(1, 400) g;
select count(public.next_number('$ORG', 'parallel', 0)) from generate_series(1, 400) g;
SQL
for i in 1 2 3 4; do $P -f /tmp/conc.sql >/dev/null 2>&1 & done; wait
echo "  4 parallele Sitzungen × 400: Zähler=$($P -c "select value from org_counters where org_id='$ORG' and counter_key='parallel'") (erwartet 1600), Kette ok=$($P -c "select ok from audit_verify('$ORG')"), Verzweigungen=$($P -c "select count(*) from (select prev_hash from audit_log where org_id='$ORG' and prev_hash is not null group by prev_hash having count(*) > 1) x")"
cat > /tmp/conc_nr.sql <<SQL
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}', false);
set role authenticated;
insert into public.risks (org_id, nr, kind, title, category, impact, likelihood, strategy, owner, review_date, created_by)
  select '$ORG', '', 'risiko', 'Parallel angelegt ' || g, 'risikoKategorien:prozess', 2, 2, 'vermindern', 'M. Muster', current_date + 30, '' from generate_series(1, 50) g;
SQL
for i in 1 2 3 4; do $P -f /tmp/conc_nr.sql >/dev/null 2>&1 & done; wait
echo "  4 parallele Sitzungen × 50 Risiken: verschiedene Nummern=$($P -c "select count(distinct nr) from risks where org_id='$ORG' and title like 'Parallel%'") (erwartet 200), höchste=$($P -c "select max(nr) from risks where org_id='$ORG' and kind='risiko'")"
cat > /tmp/conc_df.sql <<SQL
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}', false);
set role authenticated;
insert into public.defects (org_id, error_type, location, description)
  select '$ORG', 'Kratzer', 'Montage', 'Parallel gemeldet ' || g from generate_series(1, 50) g;
SQL
for i in 1 2 3 4; do $P -f /tmp/conc_df.sql >/dev/null 2>&1 & done; wait
echo "  4 parallele Melder × 50 Fehlermeldungen: verschiedene Nummern=$($P -c "select count(distinct nr) from defects where org_id='$ORG' and description like 'Parallel%'") (erwartet 200), Kette ok=$($P -c "select ok from audit_verify('$ORG')")"
cat > /tmp/conc_pa.sql <<SQL
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}', false);
set role authenticated;
insert into public.inspection_orders (org_id, cat, article, lagerort)
  select '$ORG', 'A', 'Parallel bestellt ' || g, 'PL' from generate_series(1, 50) g;
SQL
for i in 1 2 3 4; do $P -f /tmp/conc_pa.sql >/dev/null 2>&1 & done; wait
echo "  4 parallele Melder × 50 Prüfaufträge: verschiedene Nummern=$($P -c "select count(distinct nr) from inspection_orders where org_id='$ORG' and article like 'Parallel%'") (erwartet 200), Kette ok=$($P -c "select ok from audit_verify('$ORG')")"
echo "  Prüfung unter anderer Zeitzone/Datumsformat: ok=$($P -c "set timezone='America/New_York'; set datestyle='SQL, DMY'; select ok from audit_verify('$ORG')")"
echo "  Stammdaten-Protokoll aller Firmen unter anderer Zeitzone/Datumsformat: ok=$($P -c "set timezone='Asia/Tokyo'; set datestyle='German, DMY'; select bool_and(v.ok) from organizations o cross join lateral master_data_verify(o.id) v")"
T=$($P -c "select id from audit_log where org_id='$ORG' order by id offset 100 limit 1")
$P -c "alter table audit_log disable trigger audit_log_immutable; update audit_log set text = 'manipuliert' where id = $T; alter table audit_log enable trigger audit_log_immutable;" >/dev/null
echo "  Manipulation an Eintrag $T erkannt: $($P -c "select case when not ok and broken_at = $T then 'ja' else 'NEIN' end from audit_verify('$ORG')")"
# Fehlersammelkarte (Migration seit 1e): echte Tabelle defects, gerechnet in der Firmen-Zeitzone
$P >/dev/null <<SQL
insert into public.defects (org_id, created_at, error_type, location, description) values
  ('$ORG', '2026-11-20 05:30:00+00', 'Kratzer', 'Montage', 'FSK-Test'),   -- Berlin 06:30 → Früh
  ('$ORG', '2026-11-20 22:30:00+00', 'Kratzer', 'Montage', 'FSK-Test');   -- Berlin 23:30 → Nacht des 20.
SQL
echo "  Fehlersammelkarte mit Firmen-Zeitzone ($($P -c "select public.org_timezone('$ORG')")): $($P -c "select string_agg(day || ' ' || shift || ' ' || n, ', ' order by shift) from public.fsk_counts('$ORG', '2026-11-20', '2026-11-21')")"
