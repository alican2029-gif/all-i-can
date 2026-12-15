# CLAUDE.md – ALL I CAN (feste Regeln, kompakt)

Durchgängig vernetzte QM-/QS- und Shopfloor-Plattform (ISO 9001:2026 / IATF 16949). Jede Angabe wird nur einmal erfasst (Single Source of Truth).
Ausführliche Produktbeschreibung: `docs/PRODUKT-REGELWERK.md`. Offenes: `ROADMAP.md`. Erledigtes: `ROADMAP_ARCHIV.md`.

## 1. Arbeitsweise
- Vor jeder größeren Erweiterung `ROADMAP.md` lesen; Vorhandenes per `grep` suchen, nie neu bauen.
- Genau ein Teilpaket pro Auftrag. Je Schritt: PG16-Test → SQL-Editor → `schema_migrations` → Browser-Test → ROADMAP abhaken → ein Git-Commit.
- Neue Tabellen oder Architektur-Änderungen vorher kurz abstimmen (außer der Auftrag nennt sie ausdrücklich).
- Keine Platzhalter, keine leeren TODOs: lieber kleines, vollständiges, typisiertes Teilfeature.
- Sprache: Oberfläche und Doku Deutsch; Code, Variablen, DB-Spalten Englisch. Kurz, direkt, ohne Floskeln.
- Läuft die Supabase-Anmeldung der Test-Firma im Browser ab, kann nur der Inhaber sie erneuern: nicht raten oder umgehen, sondern im lokalen Prototyp-Modus auf 127.0.0.1:3001 testen (Dev-Server mit leeren `NEXT_PUBLIC_SUPABASE_URL`/`_AREAS`) und das in der ROADMAP vermerken.
- **Grundsatz: kein Input von außen.** ALL I CAN importiert nie Daten aus anderen Systemen (kein ERP-Import, keine Lagerstandsprüfung, keine Artikel-/Auftragsimporte); nur interne Werkzeuge, höchstens einseitige Exporte. Bestehende Ausnahmen (CSV-Import Artikel/Lieferanten, KI-Datei-Import mit Vorschau) nicht ausbauen.
- Demo- und Testdaten nur fiktiv und branchenneutral („Muster Fertigung GmbH“); keine realen Firmen/Personen, keine Sonnenschutz-Begriffe.

## 2. Stack
- Next.js 15 (App Router), TypeScript strict, Tailwind, `react-icons` (Lu*), Hash-Router `#/…`.
- Zentraler Store `src/lib/store.ts`; je Bereich ein Adapter (`src/lib/db/*.ts`, `registerAdapter`). Umschalten je Bereich über `NEXT_PUBLIC_DATA_BACKEND_AREAS` in `.env.local`, Abhängigkeiten in `src/lib/db/backends.ts` (`AREA_REQUIRES`).
- Jedes neue Modul liefert mit: `supabase/migrations/*.sql`, `supabase/tests/*_test.sql`, Eintrag in `supabase/tests/run.sh`, Adapter `db/*.ts`, reine Logik in `src/lib/*Logic.ts` mit Test.

## 3. Datenbank (Supabase / PostgreSQL)
- Migrationen: `supabase/migrations/<JJJJMMTThhmmss>_<name>.sql`, idempotent, Einspiel-Reihenfolge wegen Fremdschlüsseln beachten.
- **Jede Funktion in `public`: `set search_path = public, pg_temp` (bzw. fest benannt) – nie leer lassen.**
- **`anon` hat nie Zugriff:** `revoke execute … from public, anon`, nur `authenticated` bzw. `service_role` gezielt freigeben; Trigger-Funktionen nicht direkt aufrufbar. Neue Tabellen: RLS an, keine Policy für `anon`.
- Nie löschen: `no_delete`-Trigger, nur deaktivieren/archivieren. Freigegebenes ist unveränderlich (`rpc_only_guard`, `qual_begin`/`qual_end`, SHA-256).
- Audit-Trail: jede Änderung über `audit_append`/`audit_row` (Zeitstempel, Name, Rolle, Hash-Kette). Rechte über `can_report`/`can_edit`/`can_admin`/`area_allowed`; 6 Rechte-Stufen.
- **Auswahllisten-Pakete (E1):** nur `picklist_pack_apply` (Host/Administrator, `can_admin`, nie Tablet), nur über `picklist_items`, legt nur fehlende Einträge an (Vergleich über `norm_label()`/`normLabel()` auch gegen frühere Namen; feste Codes `liste:code` bleiben), Liste → Modul über `picklist_list_module()` (Modul aus = Liste übersprungen), ein Audit-Eintrag je Lauf. `template_apply` nur Host/Administrator (Ausnahme: eine einzelne Liste durch QM-Leitung). Regeln stehen in SQL und `picklistPacks.ts`, `picklistPacks.test.ts` gleicht sie ab. Die `demo_seed_*`-Funktionen überspringen ausgeschaltete Module (`skipped_modules`).
- **Nummernkreise (E2):** 15 Arten (`number_catalog()`), nur Abweichungen in `org_settings.number_formats`; Nummern vergibt ausschließlich `number_issue` (Sperre je Firma/Art, Zähler im selben Schritt, Rollback = keine Lücke, `lpad` schneidet nie ab). Ändern nur über `number_formats_save`/`counter_set` (Host/Administrator, nie Tablet, Audit alt/neu); Zähler nur erhöhen, Absenken nur ohne Datensatz der Art; Wechsel Jahr↔fortlaufend startet mindestens beim höchsten bisherigen Stand. Dokumente bleiben in `doc_kinds`. Neue nummerierte Art = Eintrag in `number_catalog()` + `numberLogic.ts` (Abgleichtest) + Modul in `featureLogic.ts`.
- **Pflichtfelder (E2):** Katalog `required_catalog()`/`required_forms()` (SQL) gespiegelt in `requiredLogic.ts` (Test liest die Migration). Stufen `aus|anlegen|abschliessen`, Kernfelder fest. Server-Prüfung (Trigger `required_guard`) nur nach Aktivierung durch Host/Administrator (`required_fields_save`, `null` = aus); Anlegen prüft nur direkte Spalten der Haupttabelle (Fotos nie beim INSERT), Abschließen am Statuswechsel in den Zielstatus; Betreiber ausgenommen. Neues Formular = Katalogzeilen + `required_forms()` + `requiredLogic.ts` + Trigger + Test + Modul in `featureLogic.ts`; im Formular Stufen über `useRequiredLevels`/`missingRequired`.
- **Vertreterregelung (E3):** Vertretung ändert nur die Zustellung, nie Rechte. `deputies` (≤ 84 Tage, nie löschen, nur `deputy_revoke`; keine Überschneidung bei derselben Person, **keine Ketten** A→B→C, nur aktive Personenkonten, nie Tablet) und `deputy_acts` (nur anhängen, nur über `deputy_act_log`); anlegen/beenden Host/Administrator für alle, jede Person für die eigene Abwesenheit. Auflösung ausschließlich `deputy_of` (eine Stufe). `notify_push` legt für eine vertretene Person zusätzlich eine Kopie an (nie für Unterweisung, Schulungsteilnahme, Lesebestätigung, Hinweise). Nie vertretbar: Lesebestätigungen, Unterweisungen, Schulungsteilnahme (`deputyLogic.ts`, Abgleichtest mit der Migration). Vier-Augen zählt nach der handelnden Person; „im Auftrag“ nur aus der Gruppe „In Vertretung“ in Meine Aufgaben, erst Protokoll (`deputy_act_log`), dann Aktion. Nur Supabase (kein lokaler Modus, kein eigener `DataArea`, kein Funktionsschalter). Neue vertretbare Aktion = Bezugsart in `deputy_acts_ref_type_check`/`deputy_act_log`/`ACT_REF_TYPES` + `actRefOf`.
- **Massenbearbeitung (E4):** nur Host/Administrator (`can_admin`, nie Tablet, nie anon), nur über `bulk_preview` (ändert nichts: Probelauf je Datensatz im zurückgerollten Unterschritt, Urteile ok/warn/blocked/unchanged + Prüfwert über Zustand der Datensätze und aktive Verweise) und `bulk_apply` (rechnet neu, vergleicht den Prüfwert, Alles-oder-nichts, Warnungen nur mit Bestätigung, höchstens 200 je Lauf). Nur `active` wird geändert, nie löschen; Anlagen/Prüfmittel scheiden nur aus (Grund ≥ 10 Zeichen, unumkehrbar). Modul-Schalter (7a) serverseitig über `bulk_catalog()`. Audit: ein Sammel-Eintrag je Lauf (`massenbearbeitung`, Änderungsfeld mit Bereich, Aktion, Anzahl, Liste `{id,label,old,new}`); `audit_row` schweigt nur, wenn `allican.bulk_run` = `txid_current()` (nur per `set_config(…, true)`, nie sitzungsweit). **Umhängen:** nur Felder aus `bulk_move_catalog()` (Verantwortlicher/Arbeitsplatz bei Anlagen, Artikelgruppe bei Artikeln) über `bulk_move_preview`/`bulk_move_apply` (gleiche Regeln: Prüfwert inkl. Ziel, Alles-oder-nichts, 200, Sammel-Eintrag mit Aktion `update`); Ziele nur aktiv und gültig, ausgeschiedene Anlagen nie. Neues Feld = Zeile in `bulk_move_catalog()` + `bulk_move_target()`/`bulk_move_old_label()`/`bulk_move_options()` + `BULK_MOVES` in `bulkLogic.ts` (Abgleichtest). Neuer Bereich = Zeile in `bulk_catalog()` + `bulk_def()` + `bulk_refs()` + `bulkLogic.ts` (`BULK_AREAS`, `bulkLogic.test.ts` gleicht ab) + Reload in `BULK_RELOAD` + Sammel-Einträge im Adapter (`loadBulkAuditCloud`) + Test.
- **Erscheinungsbild (7b):** Logo (nur PNG/JPEG, höchstens 200 KB, Base64) und eine Akzentfarbe je Firma in eigener Tabelle `org_branding` (nicht in `org_settings`: `select('*')` und das Stammdaten-Protokoll würden den Bildtext mitschleppen). Kein Tabellenzugriff für `anon`/`authenticated`; lesen nur über `branding_get` (aktive Mitglieder, nie anon), schreiben nur über `branding_save` (Host/Administrator, nie Tablet; Betreiber). Server prüft Obergrenze, Base64 und Datei-Signatur (PNG mit IHDR ≤ 4096 Bildpunkte, JPEG mit Endmarke; Typ muss zur Signatur passen). Audit: nur Farbe alt → neu und Logo gesetzt/geändert/entfernt mit Typ, Größe, SHA-256-Anfang – nie der Bildtext. **Kein Branding vor der Anmeldung** (keine Abfrage für die Anmeldeseite, Gäste-, Betreiber- und Rechtsseiten bleiben neutral); angewendet wird es in `Routed` (`useBrandTheme`, `html[data-brand]`). Farben nie fest eintragen: Flächen `bg-brand-*` (Textfarbe automatisch über `--brand-on-*`), Schrift `text-brand-*` (über `--brand-ink`), Rahmen `border-brand-600/700` (über `--brand-edge`), Ausdruck/PDF über `var(--pd-accent)`/`var(--pd-on)`/`var(--pd-ink)`; neue Textfarben auf Akzentflächen nur über diese Klassen, nicht `text-white`/`#00616d`. Logo im Kopf immer über `OrgMark`/`OrgLogo`. Regeln stehen in SQL und `brandingLogic.ts`, `brandingLogic.test.ts` gleicht sie ab und prüft den Kontrast (≥ 4,5:1 Text, ≥ 3:1 Rahmen). Nur Supabase (kein lokaler Modus, kein eigener `DataArea`, kein Funktionsschalter, Teil der Verwaltung).
- Betreiber-Funktionen nur für `service_role` (`is_operator()`), Server-Routen mit `CRON_SECRET` (Bearer, `timingSafeEqual`).

## 4. Tests (PG16)
- Lokal PostgreSQL 16 (Socket `/tmp/pg`, Port 5544, Benutzer `postgres`); `supabase/tests/run.sh` baut die Datenbank „test“ neu auf und läuft komplett: Neuinstallation, zweiter Lauf, Verhaltenstests, Lauf auf befüllter DB, Parallelbetrieb, Manipulationsprüfung.
- Auf dem Mac im Docker-Container `allican-pg16`: `docker exec -u postgres allican-pg16 bash /work/supabase/tests/run.sh`. `run.sh` bricht bei Testfehlern nicht ab: Ausgabe nach `ERROR|FEHL|NEIN` durchsuchen.
- Erst wenn der Gesamttest grün ist, wird eingespielt. Zusätzlich `npx tsc --noEmit` und die Logik-Tests müssen grün sein.

### Live-Sitzungen (Gäste ohne Konto)
- Gäste nur über `/api/live/*` (`service_role`); nie Teilnehmer-Kennungen nach außen, keine Gast-Texte im Audit.
- Ungeprüfte/verdeckte Inhalte sieht die Moderation nur als Anzahl, Texte nur über eigene Funktionen. Nie löschen: `revoked_at`, Status, Schwärzen (Platzhalter + `redacted_at`).
- Neue Sitzungsart: `live_sessions_kind_check` auch in den älteren Live-Migrationen ergänzen (Wiederholbarkeit); `live_state` in der neuen Migration mit allen Arten neu definieren.
- Anonyme Abfragen (Puls-Check): nur Zähler, keine Zeile je Antwort, Teilnahmenachweis ohne Wert und Zeitstempel, unter 3 Antworten keine Zahlen; Trends nur aus vergleichbaren Runden.
- Neue Tabellen: `live_watch`, `LIVE_AREAS` und die Anzahl in `F5_live_test.sql` nachziehen.

## 5. Supabase-Einspielen (SQL-Editor)
- Projekt `mruutkgopivtomxzthoy`: Migration im SQL-Editor ausführen (Warndialog „destructive“ mit „Run query“ bestätigen; meldet er auch fehlende RLS, „Run and enable RLS“), danach in `supabase_migrations.schema_migrations` eintragen (version, name) und per Abfrage prüfen.
- Nichts am Dashboard ändern, was die Sicherheit schwächt. Die 130 verbleibenden Advisor-Hinweise sind bewusst akzeptiert.
- Passwort-Mindestlänge: 8 Zeichen (Supabase Auth und App-Prüfung identisch).

## 6. Secrets & Datenschutz
- `.env.local` nie committen (`.gitignore`); Schlüssel (`SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, KI) nur serverseitig, nie im Browser.
- Browser sieht nur `NEXT_PUBLIC_SUPABASE_URL` und den publishable Key.
- Keine Tracker, keine Cookies, keine fremden Cloud-Dienste außer Supabase und n8n. Mail nur über n8n mit eigenem SMTP.

### KI-Zugang
- Browser ruft KI über n8n nur über `/api/ai`; Ziel und Geheimnis ausschließlich aus `.env.local` (`N8N_AI_WEBHOOK_URL`, `N8N_AI_WEBHOOK_SECRET`), nie aus der Anfrage. Server-Routen, die Geld kosten oder Daten weitergeben, prüfen Anmeldung, Firma und Recht.
- Neue KI-Aktion: `aiPromptLogic.ts` (TASK), `aiProxyLogic.ts` (Recht, Grenzen; lange Texte in `LONG_ACTIONS`), n8n-Workflow (beide Code-Knoten); `aiWorkflow.test.ts` muss grün sein.
- Datei-Import: Datei nur im Browser lesen, nie Metadaten, Kommentare oder Ausgeblendetes; vor dem KI-Versand bearbeitbare Vorschau und Bestätigung; immer neuer Entwurf. `audit_ai` ohne Dokumentinhalt und Dateiname.
- Fotos/Scan-PDFs: im Browser zu JPEG (≤ 1.600 px, ≤ 5 Seiten, ohne Metadaten), Bestätigung mit Pflicht-Häkchen, KI schreibt nur Text ab (`import_scan`), danach normale Textvorschau. Body-Limit getrennt: 8 MB für `import_scan`, 100 KB für Text, in `/api/ai` und `/api/ollama` gleich. Lokale Modelle nur mit Vision (Server prüft `/api/show`).
- pdf.js (`getDocument`) leert den übergebenen Puffer: Bytes, die weiter gebraucht werden, als Kopie (`slice()`) übergeben.
- Neue KI-Aktion im n8n-Workflow: Datei neu importieren holt alle offenen Aktionen auf einmal; `aiWorkflow.test.ts` prüft sie.
- Geheimnisse und API-Schlüssel nur in `.env.local` bzw. n8n-Zugängen, nie im Workflow-JSON; n8n-Webhooks mit Geheimnis, ohne gespeicherte Ausführungsdaten.
- **Anlagen-KI (`asset_chat`):** gesperrte Anlage oder fehlende Freigabe = nie ein KI-Aufruf, keine Bedienantwort (Server und Oberfläche, Oberfläche vor jeder Frage); Antwort nur aus dem gültigen Handbuch-Auszug mit Zitat- und Zahlenprüfung, feste übersetzte Bausteine nie vom Modell; Protokoll anlagenbezogen ohne Werker/Benutzer/Gerät/Sitzung, Chat-Texte nie in den Audit-Trail, Warn-Zähler erst ab 5; Sicherheitsbegriffe über festen Glossar (`SAFETY_GLOSSARY`, App und n8n identisch); Fragen nach Dauer/Anzahl/Grenzwert nur mit Zahl oder Einheit im Zitat (`quantityKind`); Scan-Abschriften: Prüf-/Freigabe-/Unterschriftsvermerke schwärzt `scanRedact.ts` (nie dem Modell überlassen); Auszug-Entwurf ab „Bearbeiten“, Freigabe ab „Freigeben“; neue Aktion zusätzlich in n8n und REPORT/LONG_ACTIONS.
- Live-Inhalte erst an eine KI, wenn Firmenschalter (Standard aus) und Bestätigung der Moderation auf dem Server erzwungen werden (Datenschutz Ziffer 9); Q&A und Puls-Check nie.

### Feature-Flags je Firma (Module & Funktionen)
- Ein Schalterweg: `org_settings.feature_flags` (+ die KI-Spalten `ai_live_content`/`ai_asset_chat`), geändert nur über `feature_flag_set` (Host/Admin, nie Tablet; Audit mit altem/neuem Zustand), gelesen über `feature_on`/`feature_flags_get`. Standard: Module an, KI aus. Flags löschen oder verändern nie Daten; `audit_visible` nie einschränken.
- Neues Modul/Bereich = Eintrag in `app_areas` UND in `feature_catalog()` (SQL) plus `featureLogic.ts` (schaltbar oder Nie-aus, Abhängigkeiten); der Test `featureLogic.test.ts` vergleicht beide. Neue Fachtabelle eines schaltbaren Moduls: `aa_feature_guard`-Trigger. Neue KI-Aktion = Eintrag in `AI_ACTION_FEATURES`. Neue Server-Route mit Modulbezug ruft `requireFeatures` nach der Rechteprüfung.
- Grenzen merken: Module ohne Datentabellen-Sperre sind nur in UI/Route ausgeblendet; die KI-Schalter-Spalten haben einen direkten Spaltenweg ohne Abhängigkeitsprüfung (Server prüft Schalter + Modul); Betreiber-Demo-Befüllung scheitert bei ausgeschaltetem Modul; `asset_ai_log_expire` hat noch keinen Cron-Lauf (Frist offen), Details in ROADMAP „Erkenntnisse 7a“.

## 7. UI-Muster
- Jedes Werkzeug: oben Kurzanleitung + Ampel, Mitte Arbeitsbereich, rechts KI-Assistent + Audit-Trail.
- KI-Vorschläge immer als Entwurf, verbindlich erst mit „Prüfen & Übernehmen“.
- Büro: Dashboards und Freigaben; Shopfloor/Tablet: große Touch-Flächen, Ampelfarben, Piktogramme, QR.
- Barrierefreiheit WCAG 2.1 AA (Kontrast ≥ 4,5:1).

## 8. Git
- Ein Commit je Teilpaket, Nachricht „AP <Nr>: <Inhalt> (PG16-Gesamttest, in Supabase eingespielt), ROADMAP“.
- `tsconfig.tsbuildinfo`, `public/_sql/`, `.env*` nicht committen.
- Skills: `.claude/skills/supabase-migration`, `qm-modul-bauen`, `browser-test`.
