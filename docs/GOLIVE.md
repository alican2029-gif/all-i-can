# Go-Live-Vorbereitung (Stand 30.12.2026)

Ergänzt `docs/BETRIEB.md` (dort stehen Server-Einrichtung, Proxy, Sicherung). Hier nur: was für den Start gesetzt sein muss, was geprüft ist, die Hosting-Empfehlung und was auf den Inhaber wartet.

## 1. Umgebungsvariablen (nur Namen; Werte nie in Repo oder Chat)

| Gruppe | Name | Pflicht für Start ohne KI |
|---|---|---|
| Öffentlich (im Browser sichtbar, beim Build eingebaut) | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | ja |
| Öffentlich | `NEXT_PUBLIC_APP_URL` (`https://…`, ohne `/` am Ende; für Einladungen, Gäste-Links, Mail-Links) | ja |
| Öffentlich | `NEXT_PUBLIC_DATA_BACKEND`, `NEXT_PUBLIC_DATA_BACKEND_AREAS` | ja (Bereiche auf `supabase`; Abhängigkeiten `src/lib/db/backends.ts`) |
| Geheim, nur Server | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | ja (Gäste, Betreiber, Wartung, Benachrichtigungen) |
| Geheim | `CRON_SECRET` (≥ 24 Zeichen) | ja, sobald Wartung oder Benachrichtigungen laufen |
| Server | `OPERATOR_USER_IDS` (Benutzer-IDs des Betreibers, kommagetrennt) | ja für `#/betreiber` |
| Server | `CLIENT_IP_HEADER=x-real-ip` (oder `TRUSTED_PROXY_HOPS`) | ja hinter Proxy, sonst teilen alle Adressen eine Bremse |
| Optional (KI) | `N8N_AI_WEBHOOK_URL`, `N8N_AI_WEBHOOK_SECRET`, `OLLAMA_HOST`, `ANTHROPIC_API_KEY`, `REVIEW_MODEL`, `AI_LOG_RETENTION_DAYS` | nein |
| Optional | `PROCESS_WEBHOOK_URL`, `PROCESS_WEBHOOK_SECRET` | nein |
| Alternativ benannt | `SUPABASE_SECRET_KEY` (statt Service-Role), `NEXT_PUBLIC_SUPABASE_ANON_KEY` (statt Publishable) | nein |

Mail: nur über n8n mit eigenem SMTP (`/api/notify`); die App selbst kennt keine SMTP-Zugangsdaten. Ohne n8n läuft alles außer Mailversand und Wartungsplan.

## 2. Hosting-Bereitschaft (aus dem Code geprüft)
- **Header:** CSP mit Nonce je Anfrage (`middleware.ts`), HSTS nur in Produktion, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` (Kamera/Mikrofon nur eigene Seite), COOP. **Neu:** `X-Robots-Tag: noindex`, Meta-Tag `robots` und `robots.txt` (alles gesperrt), damit das interne System nicht in Suchmaschinen landet.
- **Cookies:** keine eigenen (Anmeldung im Browserspeicher, `allican.auth`); damit entfallen Cookie-Flags. Kein Banner nötig.
- **Uploads:** Fotos und Dateien gehen direkt vom Browser in den Supabase-Speicher (Bucket-Limit 25 MB je Datei), nicht durch die App. Durch die App laufen nur `/api/*` (KI-Scan bis 8 MB, Prozess-Ereignisse klein).
- **Zeitlimits:** `/api/ai` bis 100 s, `/api/notify` 60 s, `/api/process-event` 30 s.
- **Offen (Infrastruktur, nichts am Code):** Reverse-Proxy mit Zertifikat (Caddy, `docs/BETRIEB.md` Abschnitt 4), Seiten nie im CDN zwischenspeichern (Nonce), Site-URL und Redirect-Liste im Supabase-Dashboard auf die echte Domain setzen.

## 3. Empfehlung Hosting
**Eigener EU-Server (kleiner VPS, ein Node-Prozess hinter Caddy) für den Piloten, nicht Vercel.** Gründe: (1) Die Bremsen (Rate-Limit, Fehlversuch-Sperre) liegen im Prozessspeicher; auf Serverless mit vielen Instanzen greifen sie nicht (Betriebsregel 1). (2) Die CSP-Nonce verträgt kein Seiten-Caching des CDN. (3) `/api/ai` kann bis 100 s laufen, KI-Scans bis 8 MB; Vercel-Pläne begrenzen Laufzeit und Anfragegröße enger. (4) n8n und ein optionales lokales Modell liegen ohnehin beim Server. (5) Datenhaltung bleibt EU/Frankfurt wie die Datenbank. Kosten ca. 5–15 € im Monat; Aufwand: Updates, Sicherung, Proxy (steht in `docs/BETRIEB.md`). Vercel wäre nur mit einem externen Zähler (z. B. Redis) für die Bremsen und fra1 als Region vertretbar, das ist ein eigener Umbau.

## 4. Tablet: was passiert, wenn die Anmeldung abläuft (nur gelesen, `cloudAuth.ts`, `WerkerLogin.tsx`)
- Das Gerätekonto bleibt angemeldet; Werker melden sich mit Personalnummer und PIN an und nach Leerlauf automatisch ab (Abmelden meldet nur den Werker ab, nicht das Gerät).
- Läuft die **Sitzung des Gerätekontos** ab (Erneuerung fehlgeschlagen, Konto gesperrt, Gerätekonto in der Verwaltung entkoppelt), geht die App auf die normale Anmeldeseite (E-Mail und Passwort) mit „Sitzung abgelaufen – bitte neu anmelden“. Ein Werker kommt dort nicht weiter; die Verwaltung muss das Tablet neu koppeln (`#/geraet/koppeln`).
- Eingaben bleiben erhalten: Entwurf einer Meldung liegt lokal, nicht gesendete Änderungen warten im Ausgang („Erneut senden“).
- **Lücke:** die Anmeldeseite sagt dem Werker nicht, dass das Tablet neu gekoppelt werden muss. Ein Hinweis auf der Anmeldeseite wäre ein kleiner Folgeschritt (nach dem Piloten).

## 5. Wartet auf den Inhaber
Hosting-Domain und Server, Staging-Projekt (Spickzettel: `~/Desktop/all-i-can-cli-staging/START_STAGING.md`), 2-Konten-Test, Site-URL und Redirects im Supabase-Dashboard, SMTP/n8n, echter Restore-Test.
