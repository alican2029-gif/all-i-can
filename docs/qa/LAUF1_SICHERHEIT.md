# QA-Lauf 1 – Sicherheit, Datenbank-Sichten, API-Grenzen (17.12.2026)

Umfang: nur lesen und prüfen, kein App-Code und keine Migration geändert. Quellen: alle 79 Migrationen unter `supabase/migrations/`, `app/api/*` (22 Routen), `src/`, die lokale PG16-Testdatenbank „test“ (Container `allican-pg16`, Stand des letzten Gesamttests) und `localhost:3001` (Dev-Server, ohne Anmeldung, nur ungültige oder leere Anfragen).
Nicht geprüft: die echte Supabase-Instanz (Advisor, Live-Rechte), ein Produktionsbuild, Anfragen mit gültiger Sitzung.

## Ergebnis in Kürze
| Bereich | Ergebnis |
|---|---|
| `auth_users_exposed` | **Kein Befund.** Die Sicht `members_v` wird in `20261213090000_member_contacts.sql` gelöscht und nie erneut angelegt. Keine Sicht, kein Materialized View und kein anderes Schema liest `auth.users`. |
| Zugriffe auf `auth.users` | 6 Funktionen, alle `SECURITY DEFINER` mit festem `search_path`: `member_contacts` (nur `can_admin`), `device_register` (`can_admin`), `auth_failed`, `user_id_by_email`, `notify_push`, `notify_mail_due` (alle `is_operator()`, nur `service_role`). `anon`: keine Ausführungsrechte. |
| Sichten | 9 von 9 in `public` mit `security_invoker = true`. |
| RLS | 0 Tabellen in `public` ohne RLS (118 Tabellen; `t_count` ist ein Testhelfer aus `10_core_test.sql`). |
| `SECURITY DEFINER` ohne `search_path` | 0 von 393. Auch keine übrige Funktion in `public` ohne festen `search_path`. |
| `anon` | Keine Ausführungsrechte auf Funktionen in `public`; in den Migrationen je Tabelle `revoke all … from anon`. `anon` und `authenticated` ohne Recht auf `auth.users`. |
| API ohne Sitzung | 22 Routen, 156 verformte Anfragen: alle geschützten Routen antworten 401/403/405, keine Stacktraces. 2 kleine Befunde (F2, F3). |
| Statische Dateien | 1 wichtiger Befund (F1). |

Hinweis: Die Datenbankprüfung lief gegen die PG16-Testdatenbank, nicht gegen Supabase. Sie gilt für die Live-Instanz, soweit alle Migrationen dort eingespielt sind (ROADMAP: Stand 15.12.2026 geprüft, Advisor 0 Fehler).

## Funde

### F1 – Migrations-Transportdateien unter `public/_sql/` sind ohne Anmeldung abrufbar – **BEHOBEN 17.12.2026**
- **Schweregrad:** wichtig
- **Nachvollziehbarkeit:** `curl -i http://localhost:3001/_sql/m.sql` → 200 `application/x-sql` (26 141 Byte); `curl -i http://localhost:3001/_sql/sb.tgz` → 200 (300 470 Byte). Das Archiv enthält 88 Dateien aus `supabase/` (komplettes Schema, Policies, Funktionsnamen, Testdateien). Keine Schlüssel gefunden (Suche nach Token-Mustern ohne Treffer). Die Dateien sind gitignoriert (`.gitignore:15`), liegen aber im Ordner, den Next.js als Webroot ausliefert. `npm run handy` und `dev:handy` starten mit `-H 0.0.0.0`, damit sieht jedes Gerät im WLAN die Dateien.
- **Erwartet:** Ohne Anmeldung nur App, Icons und Manifest.
- **Tatsächlich:** Vollständiges Datenbank-Schema öffentlich lesbar (Hilfe für gezielte Angriffe, keine Datenpreisgabe).
- **Fix-Vorschlag:** (a) Transportdateien aus `public/` herausnehmen (z. B. ein Ordner `.transport/` im Projekt; Skill `supabase-migration` und Hooks anpassen), (b) bis dahin die Dateien nach dem Einspielen löschen, (c) zusätzlich `/_sql/*` in `middleware.ts` mit 404 sperren, (d) in `docs/BETRIEB.md` festhalten, dass `public/` nur Auslieferungsdateien enthält. Nicht umgesetzt, wartet auf Freigabe.

### F2 – JSON-Body `null` führt bei allen Live-Routen zu HTTP 500 – **BEHOBEN 17.12.2026**
- **Schweregrad:** klein
- **Nachvollziehbarkeit:** `curl -X POST -H 'Content-Type: application/json' --data 'null' http://localhost:3001/api/live/join` (ebenso `state`, `card`, `answer`, `vote`, `qvote`, `question`, `pulse`, `leave`) → 500 `{"error":"Gerade nicht erreichbar – bitte erneut versuchen."}`. Ursache: `readJson` in `src/lib/server/supa.ts:62` gibt `null` zurück, danach wird `b.code` bzw. `b.token` gelesen (TypeError, von `guestFail` als 500 protokolliert). Dasselbe Muster haben die angemeldeten Routen, die `readJson` nutzen (hier nicht erreichbar, nicht geprüft).
- **Erwartet:** 400 „Ungültige Anfrage.“ ohne Eintrag als Serverfehler.
- **Tatsächlich:** 500; die Meldung ist neutral (kein Stacktrace, keine Interna), aber Status und Log sind falsch.
- **Fix-Vorschlag:** In `readJson` prüfen, dass das Ergebnis ein Objekt ist (nicht `null`, kein Array), sonst `HttpError(400, 'Ungültige Anfrage.')`; Logik-Test mit `null`, `[]`, `"x"`, `1`.

### F3 – `/api/training-ics` antwortet bei Body `null` mit leerem 500 – **BEHOBEN 17.12.2026**
- **Schweregrad:** klein
- **Nachvollziehbarkeit:** `curl -X POST -H 'Content-Type: application/json' --data 'null' http://localhost:3001/api/training-ics` → 500, leerer Body. `app/api/training-ics/route.ts:31` liest `body.events` ohne Objektprüfung. Gleiches Muster in `notify` (Zeile 33) und `maintenance` (Zeile 34), beide aber vorher durch die Bearer-Prüfung geschützt.
- **Erwartet:** 400 mit JSON-Fehlertext.
- **Tatsächlich:** Unbehandelter Fehler, Next-Standard-500 ohne Text (keine Details nach außen).
- **Fix-Vorschlag:** Objektprüfung wie bei F2 (gemeinsame Hilfe) auch in diesen drei Routen.

### F4 – `/api/auth/failed` ist offen und schreibt in den Audit-Trail – **offen, als Nachzügler in `ROADMAP.md` vorgemerkt**
- **Schweregrad:** klein (Hinweis auf eine bewusste Entscheidung)
- **Nachvollziehbarkeit:** `POST /api/auth/failed {}` → 200 `{"ok":true}` ohne Anmeldung. Wer die E-Mail-Adresse eines Mitglieds kennt, kann bis zu 10 Einträge je Minute („Fehlgeschlagene Anmeldung für …“) in den Audit-Trail der Firmen dieser Person schreiben (Bremse: 20 je Minute und Client-Adresse; hinter dem Proxy wirkt sie nur mit gesetztem `CLIENT_IP_HEADER` oder `TRUSTED_PROXY_HOPS`). Die Antwort verrät nicht, ob das Konto existiert (gut).
- **Erwartet:** Audit-Trail enthält nur echte Ereignisse.
- **Tatsächlich:** Von Dritten fälschbar; kein Datenabfluss.
- **Fix-Vorschlag:** Beibehalten, aber Einträge je Person und Stunde zusammenfassen oder als „vom Browser gemeldet“ kennzeichnen. Nur mit Entscheidung des Inhabers.

### F5 – Fehlertexte der API sind nicht einheitlich – **bewusst unverändert**
- **Schweregrad:** Optik
- **Nachvollziehbarkeit:** Ohne Token „Nicht angemeldet.“ (401), mit ungültigem Token „Sitzung abgelaufen – bitte neu anmelden.“ (401), `maintenance` und `notify`: „Nicht berechtigt“ (401), GET auf reine POST-Routen: 405 mit leerem Body.
- **Erwartet / Tatsächlich:** Einheitliche Fehlerform. Kein Sicherheitsproblem; nur für spätere API-Tests vermerkt.
- **Fix-Vorschlag:** Keiner nötig.

## Behebung (17.12.2026)
- **F1:** `m.sql` und `sb.tgz` nach `.transport/` verschoben (gitignoriert), `public/_sql/` entfernt. `middleware.ts` antwortet auf `/_sql*` mit 404; der Matcher schließt diesen Pfad nicht aus. Skill `supabase-migration`, `CLAUDE.md`, `.gitignore` und `docs/BETRIEB.md` (Regel 7: `public/` nur Auslieferungsdateien) angepasst. Hooks und Skripte griffen nicht auf den Pfad zu. Nachweis per `curl`: beide Adressen 404.
- **F2/F3:** Neue Hilfe `src/lib/jsonBodyLogic.ts` (`isJsonObject`, `parseJsonObject`) mit Test `jsonBodyLogic.test.ts`. `readJson` (alle angemeldeten und Gäste-Routen) sowie `training-ics`, `notify` und `maintenance` antworten bei `null`, Array, Text, Zahl, leerem oder kaputtem Body mit 400 und JSON-Fehlertext. Alle Aufrufer von `readJson` erwarten ein Objekt.

## Geprüft ohne Befund (Auszug)
- Alle geschützten Routen (`ai`, `devices`, `generate-review`, `members`, `notify`, `maintenance`, `operator/orgs` inkl. PATCH, `process-event`, `profile/password`, `ollama/tags|chat`) weisen ohne Sitzung mit 401 ab; `ollama/<anderer Name>` und Pfadtricks ergeben 404 „Nicht erlaubt“.
- Keine Stacktraces, Pfade oder Datenbankmeldungen in Antworten (156 verformte Bodys: `null`, Arrays, Objekte statt Text, 5 000 Zeichen, 3 000-fach verschachtelt, 3 MB).
- Keine CORS-Freigabe (`OPTIONS` ohne `Access-Control-Allow-*`).
- Sicherheits-Header gesetzt (CSP mit Nonce, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy, COOP). `'unsafe-eval'` nur im Dev-Server (`src/lib/csp.ts:24`).
- Nicht ausgeliefert (404): `ROADMAP.md`, `CLAUDE.md`, `docs/`, `supabase/`, `src/`, `package.json`, `.git/`, `start.log`, Source Maps. Pfade zu Umgebungsdateien wurden nicht abgefragt, weil der Projekt-Hook solche Zugriffe sperrt; `public/` enthält keine.
- 22 Tabellen mit RLS, aber ohne Policy (z. B. `live_*`, `employee_pins`, `org_branding`) sind gewollt „nur über RPC“.
- Einzige Policy mit `using (true)`: `app_areas` (Katalog der Bereiche, nur lesen).

## Offene Prüfungen für spätere Läufe
- Echte Supabase-Instanz: Advisor-Stand und `anon`-Rechte direkt prüfen (Inhaber-Sitzung nötig).
- Produktionsbuild (`next start`) mit Proxy: Client-Adresse, Bremsen, CSP ohne `unsafe-eval`.
- Angemeldete API-Prüfung (Rechte-Stufen, fremde Firma) mit Testkonto der Test-Firma.
