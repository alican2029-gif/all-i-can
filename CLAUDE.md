# CLAUDE.md – ALL I CAN (feste Regeln, kompakt)

Durchgängig vernetzte QM-/QS- und Shopfloor-Plattform (ISO 9001:2026 / IATF 16949). Jede Angabe wird nur einmal erfasst (Single Source of Truth).
Ausführliche Produktbeschreibung: `docs/PRODUKT-REGELWERK.md`. Offenes: `ROADMAP.md`. Erledigtes: `ROADMAP_ARCHIV.md`.

## 1. Arbeitsweise
- Vor jeder größeren Erweiterung nur den relevanten Teil von `ROADMAP.md` lesen (Kopf, „Teil 3“ und das beauftragte Paket per `grep -n`/Zeilenbereich), nie pauschal die ganze Datei und nie `ROADMAP_ARCHIV.md`; Vorhandenes per `grep` (auch im Archiv) suchen, nie neu bauen.
- Genau ein Teilpaket pro Auftrag. Je Schritt: PG17-Test → SQL-Editor → `schema_migrations` → Browser-Test → ROADMAP abhaken → ein Git-Commit.
- Neue Tabellen oder Architektur-Änderungen vorher kurz abstimmen (außer der Auftrag nennt sie ausdrücklich).
- Keine Platzhalter, keine leeren TODOs: lieber kleines, vollständiges, typisiertes Teilfeature.
- Sprache: Oberfläche und Doku Deutsch; Code, Variablen, DB-Spalten Englisch. Kurz, direkt, ohne Floskeln.
- Läuft die Supabase-Anmeldung der Test-Firma im Browser ab, kann nur der Inhaber sie erneuern: nicht raten oder umgehen, sondern im lokalen Prototyp-Modus testen (leere `NEXT_PUBLIC_SUPABASE_URL`/`_AREAS`, nur aus einer eigenen Kopie bzw. einem Worktree ohne lokale Env-Datei, auf einem eigenen Port, siehe nächste Regel) und das in der ROADMAP vermerken.
- Prototyp-Browsertests (leere `NEXT_PUBLIC_SUPABASE_URL`/`_AREAS`) nur aus einer eigenen Kopie bzw. einem Worktree ohne lokale Env-Datei starten, nie einen zweiten `next dev` im selben Ordner (teilt `.next` und kippt den Cloud-Login auf 3001).
- Bereits in Supabase eingespielte Migrationen nie nachträglich ändern, nur neue Migrationen anlegen.
- Bei SQL-Text-/Unicode-Funktionen (Normalisierung, Leerraum, Sortierung, `lower`) entscheidet das Verhalten auf dem gehosteten Supabase, nicht allein der lokale PG17-Container (Locale kann abweichen).
- **Grundsatz: kein Input von außen.** ALL I CAN importiert nie Daten aus anderen Systemen (kein ERP-Import, keine Lagerstandsprüfung, keine Artikel-/Auftragsimporte); nur interne Werkzeuge, höchstens einseitige Exporte. Bestehende Ausnahmen (CSV-Import Artikel/Lieferanten, KI-Datei-Import mit Vorschau) nicht ausbauen.
- Demo- und Testdaten nur fiktiv und branchenneutral („Muster Fertigung GmbH“); keine realen Firmen/Personen, keine Sonnenschutz-Begriffe.

## 2. Stack
- Next.js 15 (App Router), TypeScript strict, Tailwind, `react-icons` (Lu*), Hash-Router `#/…`.
- Zentraler Store `src/lib/store.ts`; je Bereich ein Adapter (`src/lib/db/*.ts`, `registerAdapter`). Umschalten je Bereich über `NEXT_PUBLIC_DATA_BACKEND_AREAS` in `.env.local`, Abhängigkeiten in `src/lib/db/backends.ts` (`AREA_REQUIRES`).
- Jedes neue Modul liefert mit: `supabase/migrations/*.sql`, `supabase/tests/*_test.sql`, Eintrag in `supabase/tests/run.sh`, Adapter `db/*.ts`, reine Logik in `src/lib/*Logic.ts` mit Test.

## 2a. Harte Invarianten (immer, auch bei kleinen Bugfixes)
- Nie löschen (kein `DELETE`, `no_delete`-Trigger), nur deaktivieren/archivieren; Freigegebenes unveränderlich.
- Jede neue Tabelle mit `org_id` + RLS, keine Policy und kein Execute für `anon`; jede Funktion in `public` mit `set search_path = public, pg_temp` (bzw. fest benannt), nie leer.
- Jede inhaltliche Änderung in den Audit-Trail (`audit_append`/`audit_row`); Rechte nur über `can_*`/`area_allowed`.
- Farben nur über `brand-*`-Klassen (nie `text-white`/Hex auf Akzentflächen); Gestaltung nach `docs/DESIGN_SYSTEM.md`.
- Keine Secrets im Browser oder Repo (`.env*` nie lesen/committen); kein Input von außen, keine Tracker.
- Fachregeln zu E1–E4, 7b–7d, Live-Sitzungen, Feature-Flags: Skill `db-regeln` (`.claude/skills/db-regeln/SKILL.md`) vor Änderungen daran lesen.
- Regeln zu KI-Zugang, CSP/Header, Fehlertexte, Wartungslauf, Bremsen, Betrieb: `docs/REGELN_SERVER_KI.md` vor Änderungen an `src/app/api/*`, KI-Aktionen oder Betrieb lesen.

## 3. Datenbank (Supabase / PostgreSQL)
- Migrationen: `supabase/migrations/<JJJJMMTThhmmss>_<name>.sql`, idempotent, Einspiel-Reihenfolge wegen Fremdschlüsseln beachten.
- **`anon` hat nie Zugriff:** `revoke execute … from public, anon`, nur `authenticated` bzw. `service_role` gezielt freigeben; Trigger-Funktionen nicht direkt aufrufbar. Neue Tabellen: RLS an, keine Policy für `anon`.
- Nie löschen: `no_delete`-Trigger, nur deaktivieren/archivieren. Freigegebenes ist unveränderlich (`rpc_only_guard`, `qual_begin`/`qual_end`, SHA-256).
- Audit-Trail: jede Änderung über `audit_append`/`audit_row` (Zeitstempel, Name, Rolle, Hash-Kette). Rechte über `can_report`/`can_edit`/`can_admin`/`area_allowed`; 6 Rechte-Stufen.
- Betreiber-Funktionen nur für `service_role` (`is_operator()`), Server-Routen mit `CRON_SECRET` (Bearer, `timingSafeEqual`).

## 4. Tests (PG17.12, wie gehostetes Supabase)
- Lokal PostgreSQL 17.12 (Socket `/tmp/pg`, Port 5544, Benutzer `postgres`); `supabase/tests/run.sh` baut die Datenbank „test“ neu auf und läuft komplett: Neuinstallation, zweiter Lauf, Verhaltenstests, Lauf auf befüllter DB, Parallelbetrieb, Manipulationsprüfung.
- Auf dem Mac: `bash scripts/pg16-check.sh` (Skill `pg16-gesamttest`; Docker-Container `allican-pg17` mit `postgres:17.12`, Anlage-Befehl steht im Skript; gibt Exit-Code und Zähler aus).
- Erst wenn der Gesamttest grün ist, wird eingespielt. Zusätzlich `npx tsc --noEmit` und die Logik-Tests müssen grün sein.

## 5. Supabase-Einspielen (SQL-Editor)
- Projekt `mruutkgopivtomxzthoy`: Migration im SQL-Editor ausführen (Warndialog „destructive“ mit „Run query“ bestätigen; meldet er auch fehlende RLS, „Run and enable RLS“), danach in `supabase_migrations.schema_migrations` eintragen (version, name) und per Abfrage prüfen.
- Nichts am Dashboard ändern, was die Sicherheit schwächt. Die 130 verbleibenden Advisor-Hinweise sind bewusst akzeptiert.
- Passwort-Mindestlänge: 8 Zeichen (Supabase Auth und App-Prüfung identisch).

## 6. Secrets & Datenschutz
- `.env.local` nie committen (`.gitignore`); Schlüssel (`SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, KI) nur serverseitig, nie im Browser.
- Browser sieht nur `NEXT_PUBLIC_SUPABASE_URL` und den publishable Key.
- Keine Tracker, keine Cookies, keine fremden Cloud-Dienste außer Supabase und n8n. Mail nur über n8n mit eigenem SMTP.

## 7. UI-Muster
- **Feste Gestaltungsregeln für neue Module:** `docs/DESIGN_SYSTEM.md` (eine Hauptaktion, Progressive Disclosure, Glossar, Mindestschriftgröße); Anzeigetext „Dokumentensteuerung“ statt „Dokumentenlenkung“.
- Jedes Werkzeug: oben Kurzanleitung + Ampel, Mitte Arbeitsbereich, rechts KI-Assistent + Audit-Trail.
- KI-Vorschläge immer als Entwurf, verbindlich erst mit „Prüfen & Übernehmen“.
- Büro: Dashboards und Freigaben; Shopfloor/Tablet: große Touch-Flächen, Ampelfarben, Piktogramme, QR.
- Barrierefreiheit WCAG 2.1 AA (Kontrast ≥ 4,5:1).

## 8. Git
- Ein Commit je Teilpaket, Nachricht „AP <Nr>: <Inhalt> (PG17-Gesamttest, in Supabase eingespielt), ROADMAP“.
- `tsconfig.tsbuildinfo`, `.transport/`, `.env*` nicht committen.
- Skills: `.claude/skills/supabase-migration`, `qm-modul-bauen`, `browser-test`, `pg16-gesamttest`, `db-regeln`.
