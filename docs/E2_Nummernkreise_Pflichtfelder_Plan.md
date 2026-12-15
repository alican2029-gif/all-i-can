# Phase E: Nummernkreise & Pflichtfelder – Umsetzungsplan (Entwurf, 15.12.2026)

Stand: nur gelesen (CLAUDE.md, ROADMAP, Skills, Migrationen, Fehler.tsx, dokKinds.ts). Kein Code, keine Migration. Nicht geprüft: CAPA/Maßnahmen-Nummern und die Pflichtfelder der übrigen Formulare; das ist Schritt 0 unten.

## 1. Bestandsaufnahme & Geltungsbereich

**Nummern heute (alle serverseitig beim INSERT, im selben Transaktionsschritt wie das Speichern):**

| Vorgangsart | Format heute | Zähler (`org_counters`) | Modul (Flag) |
|---|---|---|---|
| Fehler | F-JJJJ-NNN | `defect`, je Jahr | fehler |
| Analyse / 8D | A-… / 8D-JJJJ-NNN | `analysis` / `report` | analyse / 8d |
| SFM-Punkte, -Termine | OP-… / SFM-… | `sfm` / `sfm_meeting` | sfm |
| Prüfaufträge, Prüfprotokolle | PA-… / MP-… | `order` / `protocol` | pruef |
| Audits, Projekte | AU-… / PJ-… | `qaudit` / `projekt` | audit / projekte |
| FMEA-Dokument, -Projekt | FMEA-… / PRJ-… | `fmea_doc` / `fmea_project` | fmea |
| Anlagen | AN-NNN / PM-NNN (ohne Jahr) | `asset_maschine` / `asset_pruefmittel` | anlagen |
| Risiken / Chancen, Bewertung | R-NNN / C-NNN, MB-JJJJ | `risk_*` | risiken, managementbewertung |
| Checklisten, LPA, Live | CL-NNN, LPA-JJJJ-NNN, LIVE-JJJJ-NNN | `checklist`, `lpa`, `live` | checklisten, lpa, live |
| Dokumente | Präfix + Stellen je Art aus `org_settings.doc_kinds` (QH, VA, AA, PA, FB, EXT), ohne Jahr | `dok:<Art>` | dokumente |

- Nur die Dokumentarten sind heute einstellbar (Präfix, Stellen, Kürzel). Alle anderen Formate stehen fest in den Triggern `qual_number(...)`, `fach_number()` und in einzelnen RPCs (CL, LPA, LIVE). Drei Stellen sind überall fest.
- Der Jahreswechsel läuft heute von selbst: Der Zähler ist je Jahr getrennt (Firmen-Zeitzone über `org_today`), das neue Jahr beginnt beim ersten Datensatz mit 1. Dafür ist kein Cron nötig.
- Pflichtfelder: Fehler hat 7 Pflichten nur im Browser (`Fehler.tsx`: Artikel, Charge, Fehlerart, Fehlerort, Sperre ja/nein, Beschreibung ≥ 15 Zeichen, ≥ 1 Foto; bei Reklamation zusätzlich Produktgruppe, Fehlerbild, Lieferdatum). Die Datenbank prüft bei `defects` nur, dass die Fehlerart nicht leer ist. Fest in der Datenbank stehen außerdem: Beschluss bei Managementbewertung, Begründung bei neuer Version (Lieferanten, FMEA), Anspruch bei Fehlerkosten, Pflichtenheft nach Freigabe. Diese bleiben unveränderliche Kernregeln.
- Kopplung an 7a: Jeder Nummernkreis und jedes Formular trägt den Modulschlüssel aus `FEATURE_CATALOG`. Modul aus = Eintrag in der Oberfläche ausgeblendet, gespeicherte Einstellung bleibt unverändert, Trigger vergeben ohnehin nichts (die geschützten Tabellen sperren neue Daten per `aa_feature_guard`). Ein Test prüft, dass jeder Schlüssel im neuen Katalog auch in `featureLogic.ts` existiert.

## 2. Nummernkreise

**Einstellbar je Vorgangsart (Host/Administrator):** Präfix (wie `PREFIX_RE`), Jahr im Text ja/nein, Stellenanzahl 3–6, Jahreswechsel-Reset ja/nein (nur bei „Jahr ja“; „nein“ = fortlaufend, Zähler ohne Jahr), Zählerstand (nur erhöhen). Trenner bleibt „-“. Keine freie Musterschreibweise, damit jede Eingabe prüfbar bleibt (Präfix-Kollisionsregel wie bei `doc_kinds_error`).

**Standard = heutiges Format.** Ohne Einstellung ändert sich keine Nummer (Regressionstest gegen die heutigen Muster).

**Atomar und lückenlos:**
- Eine gemeinsame Funktion `number_issue(...)` ersetzt die Rechenlogik in `qual_number`/`fach_number`. Sie läuft weiter im BEFORE-INSERT-Trigger, nimmt denselben Advisory-Lock wie heute und erhöht den Zähler per `insert … on conflict` im selben Schritt. Bricht das Speichern ab, nimmt der Rollback den Zähler zurück: keine Lücken durch abgebrochene Formulare, die Nummer entsteht erst beim Speichern, im Browser steht höchstens ein Hinweis „wird beim Speichern vergeben“.
- Gleichzeitige Tablets: Lock je Firma/Art/Jahr plus `unique (org_id, nr)`. Zusätzlich eine Schleife wie bei Dokumenten, falls nach einem Formatwechsel eine Nummer schon existiert.
- Zähler nie unter Bestand: Der Zähler ist immer mindestens die höchste vergebene Laufnummer der Art (wie heute `v_max + 1`). Neue RPC `counter_set` erlaubt nur Werte ≥ aktueller Stand (bewusste Lücke, z. B. Start bei 500). Absenken nie, Ausnahme: noch kein Datensatz der Art. Jede Änderung mit altem und neuem Stand im Audit.
- Formatwechsel gilt nur für neue Nummern, bestehende bleiben unverändert (wie bei Dokumentarten).
- Dokumentarten bleiben in `doc_kinds` (nicht doppeln); die Oberfläche zeigt sie im selben Dialog. Bewusst kein Jahr für Dokumentnummern (Dokumentnummern sollen stabil bleiben).

**Speicherort:** neue jsonb-Spalte `org_settings.number_formats` (nur Abweichungen vom Standard, wie `doc_kinds`), Check-Constraint mit Prüffunktion, Speichern über RPC `number_formats_save`. Keine neue Tabelle.

## 3. Pflichtfelder

**Katalog `required_catalog()`** (SQL, gespiegelt in `requiredLogic.ts`, Abgleichtest wie bei `featureLogic`): je Formular die Felder mit Spaltenname, Modul, Art der Pflicht:
- **Kern** (fest, nicht abschaltbar): z. B. Fehler: Fehlerart und Beschreibung nicht leer; Managementbewertung: Beschluss.
- **Konfigurierbar** mit Stufe `anlegen` oder `abschliessen` und Standard (= heutiges Browser-Verhalten).

**Trennung Anlegen / Abschließen:** Werker am Tablet melden mit wenigen Pflichten (Standard Fehler: wie heute, Admin kann Foto, Charge, Fehlerort lockern). Stufe „abschließen“ greift nur beim Statuswechsel in den Zielstatus (z. B. `freigegeben`, 8D abgeschlossen).

**Bestandsschutz:** Jede Konfiguration speichert `since` (Zeitpunkt der Aktivierung). Die Prüfung gilt nur für Datensätze mit `created_at >= since` (Anlegen) bzw. nur beim Statuswechsel (Abschließen, auch dort nur für Datensätze ab `since`). Updates, die das Feld nicht berühren, werden nie blockiert. Altbestand wird nicht gesperrt.

**Prüfung zweifach:**
- Browser: `requiredLogic.ts` (reine Funktion, mit Test) liest dieselbe Konfiguration (`required_fields_get`, alle aktiven Mitglieder) und liefert Fehlermeldungen; die Formulare (zuerst Fehler) nutzen sie anstelle der festen Liste. Lokaler Prototyp-Modus: Standardkatalog.
- Server: generischer BEFORE-INSERT/UPDATE-Trigger je angeschlossener Tabelle, Fehler `23514` mit Feldname; Betreiber/Demo-Befüllung (`is_operator`, `qual_rpc`) ausgenommen, sonst scheitern `demo_seed_*`. RPCs, die Datensätze anlegen, laufen über denselben Trigger.

**Speicherort:** jsonb-Spalte `org_settings.required_fields` (`{form:{feld:{level,since}}}`), RPC `required_fields_save`.

## 4. Rechte, Audit & Paketschnitt

- Ändern: nur Host und Administratoren (`can_admin`, nie Tablet, nie niedrigere Stufen), gleiche Prüfung wie `feature_flag_set`. Lesen: alle aktiven Mitglieder. `anon` ohne Zugriff, `set search_path`, `revoke … from public, anon`.
- Audit: je Änderung ein `audit_append`-Eintrag mit altem und neuem Stand (Vorgangsart/Formular, Feld, Wert alt → neu), Zählerstand mit Zahlen.
- Commits (einzeln auf main, Push origin/main, je Migration erst PG16 `run.sh`, dann Supabase „ALL I CAN Frankfurt“, `schema_migrations`, Browser-Test Test-Firma localhost:3001):
  - E2-0: Bestandsaufnahme der restlichen Formulare (CAPA, Dokumente, Anlagen, Prüfkarten), nur ROADMAP-Notiz.
  - E2-1: Migration Nummernkreise (`number_formats`, `number_issue`, `number_formats_save`, `counter_set`) + SQL-Test (Parallel, Rollback, Jahreswechsel, Regression, Rechte, Audit).
  - E2-2: `numberLogic.ts` + Test, Adapter.
  - E2-3: Verwaltungsoberfläche Nummernkreise + Browser-Test.
  - E2-4: Migration Pflichtfelder (`required_fields`, Katalog, Trigger, RPCs) + SQL-Test (Bestandsschutz, Abschließen-Stufe, Betreiber-Ausnahme, Rechte).
  - E2-5: `requiredLogic.ts` + Test, Fehler-Formular daran angebunden (weitere Formulare je eigener Commit).
  - E2-6: Verwaltungsoberfläche Pflichtfelder + Browser-Test.
  - E2-7: ROADMAP abhaken, CLAUDE.md-Regeln.

## Offene Punkte zur Abstimmung

1. Strukturiertes Format (Präfix, Jahr, Stellen, Reset) statt freier Muster: einverstanden?
2. Zwei neue jsonb-Spalten in `org_settings` statt neuer Tabellen: einverstanden? (CLAUDE.md verlangt Abstimmung bei neuer Architektur.)
3. Erster Pflichtfeld-Umfang: nur Fehler (Anlegen + Abschließen) und Dokument, weitere Formulare danach?
4. Pflicht-Standard serverseitig durchsetzen (nur für Datensätze ab Aktivierung, Betreiber/Demo ausgenommen)?
5. Zähler nur erhöhbar, Absenken nie (außer Art ohne Datensatz)?

## Abgestimmt am 15.12.2026 (alle fünf Punkte bestätigt) – verbindliche Leitplanken

1. **Foto-Pflicht beim Anlegen:** Fotos werden erst nach dem INSERT hochgeladen. Der BEFORE-INSERT-Trigger prüft beim Anlegen nur direkte Spalten der Haupttabelle, nie Kind-Tabellen. Die Foto-Pflicht beim Anlegen bleibt im Browser, serverseitig höchstens beim Abschließen.
2. **Stufe „abschließen“:** Maßgeblich ist der Zeitpunkt des Statuswechsels in den Zielstatus, nicht `created_at`. Jeder Abschluss ab Aktivierung muss die Regeln erfüllen, auch bei früher angelegten Datensätzen. Wird ein Datensatz beim INSERT direkt im Zielstatus angelegt, greifen beide Stufen (anlegen und abschließen). (Ersetzt die Bestandsschutz-Regel `created_at >= since` für die Stufe „abschließen“; für „anlegen“ gilt sie weiter, da nur neue Datensätze geprüft werden.)
3. **Formatwechsel Jahr ↔ fortlaufend:** Der neue Zähler startet mindestens beim höchsten bisherigen Stand der Vorgangsart (über alle Jahre und Formate), damit keine Kollision und kein Rücksprung entsteht.
