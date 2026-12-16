# Härtungsplan vor Phase F (Entwurf, Stand 16.12.2026)

Noch kein Code, keine Migration. Alle Befunde sind am Repository geprüft (Dateien, `npm audit`), nicht aus der Erinnerung.

## 1. Bestandsaufnahme und Trennung

### a) Muss vor Phase F erledigt sein

| Nr. | Punkt | Befund | Maßnahme |
|---|---|---|---|
| A1 | **Bekannte Sicherheitslücken in Next.js** | `npm audit --omit=dev`: Next 15.5.4 mit 1 kritischen Meldung (u. a. RCE im React-Flight-Protokoll, mehrere DoS, Cache-Poisoning, Middleware-Bypass) und `sharp` (2 hoch). Behebung laut Audit innerhalb der 15.5-Linie (15.5.31). | Update auf die gepatchte 15.5.x, `npm audit` danach erneut. |
| A2 | **HTTP-Security-Header / CSP** | Es gibt keinerlei Header: `next.config.mjs` ist leer bis auf Build-Optionen, keine Middleware. | `headers()` in `next.config.mjs`: HSTS, `frame-ancestors 'none'`, nosniff, Referrer-Policy, Permissions-Policy (Kamera/Mikrofon/NFC nur eigene Seite), `poweredByHeader: false`, CSP mit Allowlist (Supabase-URL inkl. WebSocket, `blob:` für pdf.js-Worker, `wasm-unsafe-eval` für occt-import-js, `data:` für Logo/Fotos). Erst im Browser auf allen Werkzeugen ohne Verstöße prüfen, dann scharf. |
| A3 | **Fehlerbehandlung ohne Datenlecks / Absturzschutz** | Es gibt keine React-Fehlergrenze und keine `app/error.tsx`: ein Fehler in einem Werkzeug = weißer Bildschirm. `/api/notify` gibt `e.message` aus (nur mit Schlüssel), `/api/members` reicht rohe Datenbank-Fehlertexte an die Oberfläche weiter. | Globale Fehlerseite mit „Neu laden“, Fehlergrenze je Werkzeug, API-Fehler neutral (Details nur ins Server-Log). |
| A4 | **Build darf keine Typfehler ausliefern** | `typescript.ignoreBuildErrors: true`. `tsc` ist grün. | Auf `false` stellen (ESLint-Ausnahme bleibt). |
| A5 | **Rate-Limiting** | Bremse `throttle` liegt im Speicher des Server-Prozesses (KI 30/min, Gast-Beitritt mit IP-Sperre, Fehlversuche). Wirkt nur, wenn die App als **ein langlebiger Prozess** läuft; bei Serverless/mehreren Instanzen wirkungslos. Anmeldung selbst begrenzt Supabase Auth. | Inventur aller Routen (welche gedrosselt, welche nicht), Lücken schließen, Betriebsvorgabe „ein Prozess“ dokumentieren. Kein neues System. Hängt an der Hosting-Entscheidung. |
| A6 | **Cron `asset_ai_log_expire`** | Funktion fertig (Mindestfrist 30 Tage), kein Aufrufer, Frist offen, Platzhalter in Datenschutz 9a. Gleiche Lücke: `live_sessions_close_expired` ohne Firma hat keinen Aufrufer. | Siehe Abschnitt 2. |
| A7 | **Backup und Restore-Probe** | Im Repo steht dazu nichts (nur eine Git-Sicherung auf der Platte). Ohne geprobte Wiederherstellung ist ein Backup nur eine Annahme. | `docs/BETRIEB.md` (Sicherung, Wiederherstellung, Rollback, Update), eine echte Restore-Probe in den PG16-Container. Dump zieht der Inhaber (Datenbank-Passwort bleibt bei ihm). |
| A8 | **Datenschutz-Platzhalter** (`Legal.tsx`, `legal.ts`) | Verantwortlicher, Hosting, Rechtsgrundlagen, AVV, Fristen noch offen. Ohne das darf kein Mitarbeiter-Konto angelegt werden. | Inhaber füllt Inhalte, ich trage sie ein (Frist 9a nach Entscheidung in Abschnitt 2). |
| A9 | **Abnahme Rechte-Stufen und Tablet im Browser** | In allen Phasen nur per SQL-Test belegt, nie mit zweitem Konto oder Tablet im Browser (nur ein Host-Konto in der Test-Firma). | Gebündelter Abnahmelauf mit 3 Testkonten (Bearbeiten, Nur lesen, Tablet mit PIN) in der Test-Firma, einmal, vor Phase F. Konten stellt der Inhaber aus. |

### b) Bewusst hinter Phase F

| Punkt | Was dahintersteckt | Warum kein Startrisiko |
|---|---|---|
| Nebenbefund 3a (Risiko-Kategorien ohne gespeicherte Listen) | Der Fall ist seit `20261213170000_startwert_kategorien.sql` entschärft. Phase F Schritt 3 speichert alle Listen am Server. | Entfällt mit dem Phase-F-Schritt „alle Auswahllisten einmal speichern“; Kontrolle dort. |
| Nebenbefund 3e (409 bei sehr schnellem Klicken) | In ROADMAP nur als Stichwort, kein Wortlaut, kein Bezug zur Stelle. Vermutlich Doppelklick auf ein Anlegen/Speichern (Dokumentarten/Dokumente). | Der Server weist den zweiten Aufruf ab, es entsteht kein doppelter Datensatz. Erst reproduzieren, dann entscheiden. Nur falls Datenverlust: vorziehen. |
| Reste AP 3: Belastungsanzeige als PDF, Kosten in der Scorecard, Kosten je Produktgruppe | Komfort/Auswertung. Hinweis „Belastungsanzeige schicken“ gibt es als Text; Browser-Druck funktioniert. | Kein Sicherheits- oder Tagesbetrieb-Thema. |
| Reste AP 2: ICP, Messwerte aus 3D, zweizeilige PDF-Toleranzen | Ausdrücklich „nur nach Bedarf“. | Nichts davon blockiert Prüfen oder Messen. |
| KI-Echtläufe (Vision, n8n-Aktionen, Claude-Antworten) | Alle KI-Funktionen liefern nur Entwürfe, KI-Schalter stehen standardmäßig aus, Rückfall auf Regeln. | Ohne KI voll nutzbar. Echtläufe nach Start. |
| Anlagen-KI am Tablet, Muttersprachler-Prüfung der 7 Sprachen | Firmenschalter Standard **aus**. | Bleibt ausgeschaltet, bis Betriebsrat/DSB und Sprachprüfung durch sind. |
| NFC mit echter Hardware, echtes Handy bei Live-Sitzungen | Nur nachgebildet getestet. | Funktionen sind optional; QR funktioniert. |
| Grenzen Live, E4, 7b, 7c/7d, Pflichtfelder, Feature-Flags | Dokumentierte, bewusst akzeptierte Grenzen (z. B. Punkte neu bei Neubeitritt, Branding nur im Browser, stillgelegte Firma nicht lesbar). | Keine offenen Sicherheitslücken, nur Verhaltensgrenzen. |
| Weitere Pflichtfeld-Formulare, Spezial-Module (Change, Rechtskataster, KVP) | Ausbau. | Planmäßig nach dem Start. |

## 2. Cron-Lauf `asset_ai_log_expire`

### Empfehlung: 90 Tage

| | 90 Tage | 180 Tage |
|---|---|---|
| Datenschutz | Freitext von Werkern (trotz Filter können Namen oder Hinweise darin stehen), kürzeste Frist, Betriebsrat/DSB am leichtesten zustimmbar | doppelt so lange Freitext-Bestand |
| Nutzen | Monatszähler und Lückenbericht brauchen nur den laufenden Monat; Metadaten (Anlage, Status, Zähler) bleiben nach dem Schwärzen ohnehin stehen, es wird nur Frage/Antwort überschrieben | längerer Rückblick auf Fragetexte, aber nur für gruppierte unbeantwortete Fragen |
| Audit | Auditfest ist der Nachweis der **Freigaben** (Auszug-Revisionen mit SHA-256, Audit-Trail), nicht der Chat-Wortlaut; der bleibt unbefristet | kein zusätzlicher Nachweiswert |
| Änderbarkeit | Frist ist ein Parameter, später per Wert anhebbar (Untergrenze 30 Tage in der Funktion) | – |

Entscheidung für **90 Tage**; Betriebsrat/DSB kann sie später anheben.

### Umsetzung (keine Migration nötig)

1. Neue Route `POST /api/maintenance` (Bearer `CRON_SECRET`, `timingSafeEqual`, `no-store`, wie `/api/notify`), Aktion `daily`:
   * Alle Firmen laden, je Firma `asset_ai_log_expire(org, now() - 90 Tage)`. **Auch stillgelegte Firmen**: Datensparsamkeit gilt weiter, und die Funktion schwärzt nur.
   * `live_sessions_close_expired` ohne Firma aufrufen (schließt die zweite offene Lücke).
   * Antwort nur Zahlen (Firmen, geschwärzte Einträge, beendete Sitzungen), Fehler neutral.
2. Neuer kleiner n8n-Ablauf `n8n/ALL-I-CAN_Wartung_n8n.json`: täglich 03:30, ein HTTP-Knoten mit „Header Auth“ (gleicher Zugang wie bei `/api/notify`). Keine Ausführungsdaten speichern.
3. Frist als Konstante im Code (90), optional überschreibbar über eine Variable, nie unter 30. `.env.local` bleibt unverändert.
4. Datenschutz Ziffer 9a: Platzhalter durch „90 Tage, danach werden Frage und Antwort geschwärzt; Zähler bleiben“ ersetzen; Grenze in ROADMAP „Offen beim Inhaber (6)“ abhaken.

Alternative `pg_cron` in Supabase (kein Netz, keine App-Abhängigkeit) wäre möglich, braucht aber Migration, Extension im Dashboard und ist auf PG16 nicht testbar. Ich bleibe beim bewährten Weg n8n + Route.

### Tests und Abnahme

* Logik-/Routen-Tests: 401 ohne Schlüssel, 400 bei unbekannter Aktion, 501 ohne Supabase, Frist nie unter 30, Antwort ohne Namen.
* PG16 (`H4_anlagen_ki_test.sql`): Grenzfall 89 Tage bleibt, 91 Tage wird geschwärzt, Zähler und Metadaten bleiben, ein Audit-Eintrag je Lauf mit Anzahl, zweiter Lauf = 0.
* Workflow-Test (wie `aiWorkflow.test.ts`): JSON enthält Zeitplan, Header-Auth, keine gespeicherten Ausführungsdaten.
* Browser/Supabase: zweiter Dev-Server mit `CRON_SECRET` nur auf der Kommandozeile (Datei unverändert); Aufruf liefert 401 ohne und 200 mit Schlüssel, 0 geschwärzte Einträge in der Test-Firma (es gibt dort kein Chat-Protokoll). Ablauflogik belegt der PG16-Test.

## 3. Manuelle Infrastruktur-Checkliste (Inhaber, in dieser Reihenfolge)

1. **Entscheidung Betriebsort und Domain** (siehe Frage unten). Alles Weitere hängt an der endgültigen HTTPS-Adresse.
2. **Supabase-Bedingungen/AVV:** neue Nutzungsbedingungen und DPA gelten für Bestandskunden ab **01.01.2027**; prüfen und AVV abschließen (Dashboard, Rechtliches).
3. **Supabase Auth, eigener SMTP** (Authentication → SMTP): Host, Port, Benutzer, Passwort, Absender auf eigener Domain; SPF, DKIM, DMARC bei der Domain setzen. Danach die Mail-Rate-Limits unter Authentication → Rate Limits anpassen (beim Standard-Versand nur wenige Mails pro Stunde, laut Supabase-Doku nur an Projekt-Mitglieder; Werte vor Ort im Dashboard prüfen). Test: Einladung und Passwort-Reset an eine externe Adresse.
4. **Auth-URLs:** Site URL = Produktiv-HTTPS-Adresse; Redirect URLs nur diese (localhost erst nach dem Start entfernen); `NEXT_PUBLIC_APP_URL` identisch. Mail-Vorlagen (Einladung, Reset) auf Deutsch und mit Site-URL-Link prüfen. Registrierung bleibt aus.
5. **Auth-Sicherheit** (planabhängig prüfen): Passwort-Mindestlänge 8 (steht), Schutz vor geleakten Passwörtern, Sitzungsdauer/Timeouts, optional MFA für Host.
6. **Backups:** Database → Backups: Plan, Aufbewahrung, ggf. Point-in-Time. Ein Dump für die Restore-Probe ziehen (Verbindungsdaten nie in Chat oder Dateien). Sicherung von `.env.local` getrennt und verschlüsselt ablegen.
7. **n8n:** Port nur lokal binden (Befehle in ROADMAP „KI-Zugang“); Läuft n8n auf dem Mac, ruht der Mailversand und der Wartungslauf bei Ruhezustand. Dann `ALL-I-CAN_KI-Workflow_n8n.json`, `ALL-I-CAN_Benachrichtigungen_n8n.json` und später `ALL-I-CAN_Wartung_n8n.json` neu importieren und veröffentlichen. Zugänge: „Header Auth“ `x-allican-secret` am KI-Webhook, `x-api-key` (Anthropic) am Knoten „Claude fragen“, „Header Auth“ mit `Authorization: Bearer <CRON_SECRET>` für Benachrichtigung und Wartung, SMTP-Zugang, Variable `ALLICAN_URL`.
8. **Umgebungsvariablen** (auf dem Produktivsystem, nicht nur lokal): `CRON_SECRET` (≥ 24 Zeichen), `NEXT_PUBLIC_APP_URL`, `N8N_AI_WEBHOOK_URL`/`_SECRET`, `ANTHROPIC_API_KEY` (nur für `/api/generate-review`; die n8n-KI braucht ihn nicht), `OPERATOR_USER_IDS`. Ich fasse `.env.local` nicht an.
9. **Datenschutz/Impressum:** Platzhalter in `Legal.tsx`/`legal.ts` liefern; Betriebsrat/DSB zu Anlagen-KI, Frist 90 Tage und Live-Sitzungen einbinden.
10. **Sprachen Anlagen-KI:** Deutsch, Englisch, Türkisch selbst prüfen; Schalter bleibt aus, bis das erledigt ist.
11. **Testkonten für die Abnahme (A9):** drei Konten in der Test-Firma anlegen oder freigeben (Bearbeiten, Nur lesen, Tablet mit PIN).
12. **Vorbereitung Phase F:** Firmenname, Branche, Host-E-Mail, Zeitzone, Schichten, Dokumentarten festlegen.

## 4. Paketschnitt (je ein Commit auf `main`)

Nach CLAUDE.md je Paket: Prüfung, ROADMAP abhaken, ein Commit „AP H<n>: …“. **Voraussichtlich braucht kein Paket eine Migration**; PG16-Gesamttest und Supabase-Einspielen entfallen dann. Bei H4 wird der Test `H4_anlagen_ki_test.sql` erweitert, deshalb läuft dort `run.sh` einmal vollständig.

| Paket | Inhalt | Prüfung |
|---|---|---|
| **H1** | Next.js auf gepatchte 15.5.x, `ignoreBuildErrors` aus (A1, A4) | `npm audit` ohne kritisch/hoch, `tsc`, Logik-Tests, Browser-Rauchtest Test-Firma (Anmeldung, Start, PDF-/DXF-/3D-Ansicht, KI-Verbindungstest, Live-Realtime) |
| **H2** | Security-Header und CSP, erst „Report-Only“, dann scharf (A2) | Header-Test, Browser-Lauf über alle Werkzeuge ohne CSP-Verstöße in der Konsole, auch Gäste-Seite, PDF-Import, 3D, Kamera, Logo |
| **H3** | Fehlergrenzen, globale Fehlerseite, neutrale API-Fehler (A3) | Routen-Test (kein Text aus Datenbank oder Server in der Antwort), Browser: absichtlich ausgelöster Fehler zeigt Fehlerseite |
| **H4** | Wartungslauf: `/api/maintenance`, n8n-Ablauf, 90 Tage, Datenschutz 9a, Doku (A6) | Siehe Abschnitt 2 |
| **H5** | Rate-Limit-Inventur und Lückenschluss, Betriebsvorgabe (A5) | Routen-Tests je Route (429), Tabelle in `docs/BETRIEB.md` |
| **H6** | `docs/BETRIEB.md` (Start, Update, Variablen, Backup, Rollback), Restore-Probe, CLAUDE.md und ROADMAP-Abschluss „Härtung“ (A7) | Restore in PG16-Container, Stichproben (Zeilenzahlen, `audit_verify`) |
| Danach | Inhaber-Abnahme A9, A8-Einträge, dann Phase F | – |

H1 zuerst (kritische Lücke), H2 und H3 danach unabhängig. H5 wartet auf die Hosting-Entscheidung.

## Entscheidungen, die ich von dir brauche

1. **Wo läuft die Produktiv-App?** Bestimmt HSTS, Rate-Limit-Wirkung und ob n8n/Cron dauerhaft erreichbar sind. Empfehlung: EU-Hoster mit **einem** dauerhaft laufenden Node-Prozess hinter HTTPS (kein Serverless, kein Mac im Ruhezustand), n8n auf demselben Rechner.
2. **Aufbewahrungsfrist Anlagen-KI-Protokoll: 90 Tage** (Empfehlung) oder 180?
3. **Wartungslauf über n8n + Route** (Empfehlung, keine Migration) statt `pg_cron`?
