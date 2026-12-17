# Server-, KI- und Betriebsregeln (ALL I CAN)

Wird bei Änderungen an `src/app/api/*`, KI-Aktionen, HTTP-Headern/CSP, Fehlerbehandlung, Bremsen, Wartungslauf oder Betrieb gelesen (Verweis aus `CLAUDE.md`). Jede Regel steht nur hier.

## KI-Zugang
- Browser ruft KI über n8n nur über `/api/ai`; Ziel und Geheimnis ausschließlich aus `.env.local` (`N8N_AI_WEBHOOK_URL`, `N8N_AI_WEBHOOK_SECRET`), nie aus der Anfrage. Server-Routen, die Geld kosten oder Daten weitergeben, prüfen Anmeldung, Firma und Recht.
- Neue KI-Aktion: `aiPromptLogic.ts` (TASK), `aiProxyLogic.ts` (Recht, Grenzen; lange Texte in `LONG_ACTIONS`), n8n-Workflow (beide Code-Knoten); `aiWorkflow.test.ts` muss grün sein.
- Datei-Import: Datei nur im Browser lesen, nie Metadaten, Kommentare oder Ausgeblendetes; vor dem KI-Versand bearbeitbare Vorschau und Bestätigung; immer neuer Entwurf. `audit_ai` ohne Dokumentinhalt und Dateiname.
- Fotos/Scan-PDFs: im Browser zu JPEG (≤ 1.600 px, ≤ 5 Seiten, ohne Metadaten), Bestätigung mit Pflicht-Häkchen, KI schreibt nur Text ab (`import_scan`), danach normale Textvorschau. Body-Limit getrennt: 8 MB für `import_scan`, 100 KB für Text, in `/api/ai` und `/api/ollama` gleich. Lokale Modelle nur mit Vision (Server prüft `/api/show`).
- pdf.js (`getDocument`) leert den übergebenen Puffer: Bytes, die weiter gebraucht werden, als Kopie (`slice()`) übergeben.
- Neue KI-Aktion im n8n-Workflow: Datei neu importieren holt alle offenen Aktionen auf einmal; `aiWorkflow.test.ts` prüft sie.
- Geheimnisse und API-Schlüssel nur in `.env.local` bzw. n8n-Zugängen, nie im Workflow-JSON; n8n-Webhooks mit Geheimnis, ohne gespeicherte Ausführungsdaten.
- **Anlagen-KI (`asset_chat`):** gesperrte Anlage oder fehlende Freigabe = nie ein KI-Aufruf, keine Bedienantwort (Server und Oberfläche, Oberfläche vor jeder Frage); Antwort nur aus dem gültigen Handbuch-Auszug mit Zitat- und Zahlenprüfung, feste übersetzte Bausteine nie vom Modell; Protokoll anlagenbezogen ohne Werker/Benutzer/Gerät/Sitzung, Chat-Texte nie in den Audit-Trail, Warn-Zähler erst ab 5; Sicherheitsbegriffe über festen Glossar (`SAFETY_GLOSSARY`, App und n8n identisch); Fragen nach Dauer/Anzahl/Grenzwert nur mit Zahl oder Einheit im Zitat (`quantityKind`); Scan-Abschriften: Prüf-/Freigabe-/Unterschriftsvermerke schwärzt `scanRedact.ts` (nie dem Modell überlassen); Auszug-Entwurf ab „Bearbeiten“, Freigabe ab „Freigeben“; neue Aktion zusätzlich in n8n und REPORT/LONG_ACTIONS.
- Live-Inhalte erst an eine KI, wenn Firmenschalter (Standard aus) und Bestätigung der Moderation auf dem Server erzwungen werden (Datenschutz Ziffer 9); Q&A und Puls-Check nie.

## 6a. HTTP-Header & CSP (H2)
- Feste Header nur in `next.config.mjs` (`securityHeaders`), HSTS nur bei `NODE_ENV === 'production'`; die CSP baut `src/lib/csp.ts` (`buildCsp`), `middleware.ts` setzt sie mit Nonce je Anfrage (Layout `force-dynamic`, sonst bekommt Next kein Nonce). Test `csp.test.ts`.
- Neue Quelle (Bild-/Medien-/Verbindungs-Ziel, Worker, Dienst) = Eintrag in `buildCsp` + Testfall, nie `unsafe-inline`/`unsafe-eval` bei Skripten im Betrieb. Neue statische Ordner in `public/` gehören in den Matcher-Ausschluss der Middleware.
- Der Reverse-Proxy (VPS) reicht die Header unverändert durch und ergänzt nichts Widersprüchliches.

## 6b. Fehler nach außen (H3)
- API-Antworten nennen nie Tabellen-, Spalten-, Constraint- oder Funktionsnamen: in Routen `fail(e)` oder `throw dbError(e, 'Präfix: ')` (`src/lib/server/supa.ts`), nie `e.message` einer Datenbank-/Auth-Antwort in `HttpError`/`Response.json`. Neue Muster für technische Texte in `errorLogic.ts` (`TECH`) samt Test. Einzelheiten stehen nur im Server-Protokoll.
- Werkzeuge laufen in `ErrorBoundary` (`App.tsx`, `Routed`); neue Vollbild-Ansichten außerhalb der Shell werden von der Grenze um die App aufgefangen. Fehlerseiten zeigen nie den Fehlertext.

## 6c. Wartungslauf (H4)
- `POST /api/maintenance` `{"action":"daily"}` (Bearer `CRON_SECRET`, Auslöser n8n `ALL-I-CAN_Wartung_n8n.json` oder Linux-Cronjob mit `curl`): schwärzt das Anlagen-KI-Protokoll nach 90 Tage (`retentionDays`, nie unter 30, alle Firmen inkl. stillgelegter) und beendet abgelaufene Live-Sitzungen. Je Firma einzeln abgefangen, Antwort nur Zähler. Neue tägliche Aufräumarbeit = weiterer Schritt in dieser Route (kein neuer Cron) + Test in `serverRoutes.test.ts`; Aufbewahrungsfristen stehen in `maintenanceLogic.ts` und in `Legal.tsx` (Test gleicht ab).

## 6d. Bremsen & Client-Adresse (H5)
- Bremse je Person `throttle(…user.id…)`, je Gast-Token `throttle(…hash…)`, je Adresse **nur** `throttleIp(prefix, req, n)` bzw. `clientIp(req)` (`src/lib/server/supa.ts`) – nie selbst `x-forwarded-for` lesen. Adresse nur über `CLIENT_IP_HEADER`/`TRUSTED_PROXY_HOPS` (`clientIpLogic.ts`), sonst „unbekannt“ mit höheren Grenzen. Jede neue Route ohne Anmeldung bekommt eine Bremse und einen Eintrag in der Inventur (ROADMAP „H5“). Bremsen liegen im Prozessspeicher: Betrieb mit **einem** Node-Prozess, App nur auf `127.0.0.1`.

## 6e. Betrieb & Restore (H6)
- Betrieb steht in `docs/BETRIEB.md` (EU-VPS, Caddy/Nginx, **ein** Node-Prozess nur auf `127.0.0.1`, n8n lokal). Änderung an Env-Variablen, Proxy-Köpfen, Ports oder Sicherung dort mitziehen. Restore-Probe: `docker exec -u postgres allican-pg16 bash /work/supabase/tests/restore_probe.sh` (Selbsttest, muss `RESTORE-PROBE BESTANDEN` melden); nach jeder Migration, die Tabellen/Trigger/Ketten ändert, einmal laufen lassen. Echter Dump nur über `restore_probe.sh real …`, Datenbank-Passwort nie in Datei/Chat/Verlauf.
