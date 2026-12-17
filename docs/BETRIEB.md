# ALL I CAN – Betrieb (EU-VPS, Reverse-Proxy, ein Node-Prozess, n8n)

Zielbild (Entscheidung des Inhabers, Dez. 2026): **ein EU-Server (VPS)**, darauf **ein dauerhaft laufender Node-Prozess** (`next start`) hinter einem **HTTPS-Reverse-Proxy** (Caddy oder Nginx) und **n8n auf demselben Rechner**. Daten und Konten liegen in Supabase (Frankfurt). Dieses Dokument ist die Anleitung für Einrichtung, Update, Rollback, Sicherung und Wiederherstellung. Geheimnisse stehen nie hier, nie im Repo und nie im Chat.

```
Internet ──443──► Caddy/Nginx (HTTPS, Header, Größenlimit)
                       │ 127.0.0.1:3001
                       ▼
                  Node-Prozess „allican“ (next start, EIN Prozess)
                       │                         ▲
                       ▼                         │ 127.0.0.1:3001
              Supabase (Frankfurt)        n8n (127.0.0.1:5678, Cron, Mail über eigenen SMTP)
```

## 1. Betriebsregeln (nicht verhandelbar)

1. **Ein Node-Prozess.** Die Bremsen (Rate-Limit, Fehlversuch-Sperre) liegen im Prozessspeicher. Mehrere Instanzen oder ein Cluster-Modus teilen sie nicht. Neustart setzt sie zurück (unkritisch).
2. **Die App lauscht nur auf `127.0.0.1`.** Sonst lässt sich der Proxy umgehen und der Kopf mit der Client-Adresse fälschen. Start: `next start -H 127.0.0.1 -p 3001`.
3. **Der Proxy setzt die Client-Adresse selbst** und überschreibt, was der Client schickt (Abschnitt 4), und die App kennt diese Einstellung (`CLIENT_IP_HEADER`). Ohne diese Einstellung gilt für alle „unbekannt“: Bremsen arbeiten mit einem gemeinsamen Eimer und höheren Grenzen (die App warnt dann einmal im Protokoll).
4. **Der Proxy reicht die Sicherheits-Header unverändert durch** (CSP mit Nonce, HSTS, `X-Frame-Options` …) und ergänzt nichts Widersprüchliches. Keine zweite CSP im Proxy.
   **HTML-Antworten werden nie zwischengespeichert** (kein Proxy-Cache, kein CDN-Cache für Seiten): die CSP-Nonce (H2) ist je Anfrage neu, eine zwischengespeicherte Seite käme mit veralteter Nonce und die Skripte würden blockiert. Nur `/_next/static/` und `public/` dürfen gecacht werden. Der `X-Real-IP`-Kopf wird vom Proxy hart mit der echten Client-Adresse überschrieben (siehe Abschnitt 2), sonst ist die IP-Bremse (H5) fälschbar.
5. **`.env.local` bleibt auf dem Server**, Rechte `600`, getrennt und verschlüsselt gesichert (nicht im Git). Schlüssel nie in Chat, Tickets oder Dateien im Repo.
7. **`public/` enthält nur echte Auslieferungsdateien** (Icons, Manifest, `vendor/`, Worker). Alles in `public/` ist ohne Anmeldung abrufbar. Migrations-Transportdateien, Sicherungen, Protokolle und Archive gehören nie dorthin (lokal: `.transport/`, gitignoriert; `middleware.ts` antwortet auf `/_sql/*` zusätzlich mit 404).
6. n8n und Node-Prozess sind nur von außen über den Proxy bzw. gar nicht erreichbar (n8n: nur `127.0.0.1`, siehe Abschnitt 6).

## 2. Server einrichten (einmalig)

Voraussetzungen: Linux-VPS in der EU (z. B. Debian/Ubuntu LTS), Domain mit A/AAAA-Eintrag auf den Server, Node.js 22 LTS (oder die in `package.json` verlangte Version), Git, Caddy oder Nginx, Firewall nur 22 (SSH, besser nur Schlüssel), 80, 443.

```bash
# als eigener Benutzer „allican“, nicht als root
git clone <repo-url> /opt/allican/app && cd /opt/allican/app
npm ci
cp .env.example .env.local && chmod 600 .env.local     # Werte eintragen (Abschnitt 3)
npm run build
```

### Prozess dauerhaft starten (systemd)

`/etc/systemd/system/allican.service`:

```ini
[Unit]
Description=ALL I CAN (Next.js)
After=network.target

[Service]
User=allican
WorkingDirectory=/opt/allican/app
Environment=NODE_ENV=production
ExecStart=/usr/bin/npx next start -H 127.0.0.1 -p 3001
Restart=on-failure
RestartSec=3
# Härtung
NoNewPrivileges=true
ProtectSystem=full
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now allican
journalctl -u allican -f        # Protokoll
```

`next start` liest `.env.local` selbst. `NEXT_PUBLIC_*`-Werte werden **beim Build** eingebaut: nach jeder Änderung daran neu bauen.

## 3. Umgebungsvariablen (`.env.local`, Vorlage `.env.example`)

| Variable | Zweck | Hinweis |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser → Supabase | nur diese beiden sieht der Browser |
| `NEXT_PUBLIC_APP_URL` | öffentliche Adresse (Einladungen, Gäste-Links) | `https://…`, ohne `/` am Ende |
| `NEXT_PUBLIC_DATA_BACKEND`, `NEXT_PUBLIC_DATA_BACKEND_AREAS` | Bereiche auf Supabase umschalten | Abhängigkeiten in `src/lib/db/backends.ts` |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | nur serverseitig (Gäste, Betreiber, Wartung) | **nie** `NEXT_PUBLIC_`; Schlüssel nur auf dem Server |
| `OPERATOR_USER_IDS` | Betreiber-Konten (`#/betreiber`) | |
| `CRON_SECRET` | Bearer für `/api/notify`, `/api/maintenance` | ≥ 24 Zeichen, zufällig (`openssl rand -base64 32`); gleicher Wert im n8n-Zugang „Header Auth“ |
| `N8N_AI_WEBHOOK_URL`, `N8N_AI_WEBHOOK_SECRET` | KI über n8n | Ziel und Geheimnis nur hier |
| `ANTHROPIC_API_KEY`, `REVIEW_MODEL` | Review-Route | optional |
| `PROCESS_WEBHOOK_URL`, `PROCESS_WEBHOOK_SECRET` | Prozess-Ereignisse | optional |
| `AI_LOG_RETENTION_DAYS` | Frist Anlagen-KI-Protokoll | Standard **90**, nie unter 30 |
| `CLIENT_IP_HEADER` | Kopf mit der echten Client-Adresse | **`x-real-ip`** (Proxy setzt ihn selbst, Abschnitt 4) |
| `TRUSTED_PROXY_HOPS` | Alternative: Anzahl Proxys, die `X-Forwarded-For` anhängen | nur setzen, wenn `CLIENT_IP_HEADER` leer ist |

Nach Änderung: `sudo systemctl restart allican`.

## 4. Reverse-Proxy

### Caddy (empfohlen: HTTPS und Zertifikate automatisch)

`/etc/caddy/Caddyfile`:

```caddy
app.example.de {
    encode zstd gzip
    request_body {
        max_size 12MB          # größte Route: KI-Scan (8 MB), Rest weit darunter
    }
    reverse_proxy 127.0.0.1:3001 {
        # Die echte Adresse setzt der Proxy selbst und überschreibt Fremdes:
        header_up X-Real-IP {remote_host}
        header_up -X-Forwarded-For
        header_up X-Forwarded-For {remote_host}
        header_up X-Forwarded-Proto {scheme}
    }
    # Keine eigene CSP, kein eigenes HSTS hier: beides setzt die App (Nonce je Anfrage).
}
```

Dazu in `.env.local`: `CLIENT_IP_HEADER=x-real-ip`.

### Nginx (Alternative)

```nginx
server {
    listen 443 ssl http2;
    server_name app.example.de;
    # ssl_certificate … (z. B. certbot)
    client_max_body_size 12m;
    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;                 # überschreibt, was der Client schickt
        proxy_set_header X-Forwarded-For $remote_addr;           # nicht $proxy_add_x_forwarded_for
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;                  # Realtime/Entwicklung
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 120s;                                 # KI-Antworten
        # keine add_header-Zeilen für CSP/HSTS: die kommen aus der App
    }
}
server { listen 80; server_name app.example.de; return 301 https://$host$request_uri; }
```

### Abnahme nach der Einrichtung

```bash
curl -sI https://app.example.de/ | grep -iE "content-security-policy|strict-transport|x-frame|x-content-type|referrer|permissions|cross-origin"
# erwartet: genau EINE Content-Security-Policy mit nonce-…, HSTS, DENY, nosniff
# Client-Adresse: zwei Rechner (oder Mobilfunk + WLAN) dürfen sich beim Fehlversuch-Zähler des Gäste-Beitritts nicht gegenseitig sperren;
# ein gefälschter Kopf darf nichts ändern:
for i in 1 2 3 4 5 6 7 8 9 10 11; do curl -s -o /dev/null -w "%{http_code} " -X POST https://app.example.de/api/live/join -H "Content-Type: application/json" -H "X-Forwarded-For: 1.2.3.$i" -H "X-Real-IP: 9.9.9.$i" -d '{"code":"ZZZZ-ZZZZ"}'; done
# erwartet: 10× 400, dann 429 (die Kopfwerte des Clients werden vom Proxy überschrieben)
```

## 5. Update und Rollback

**Update** (Kleinstwartungsfenster, die App ist ein Prozess: kurze Unterbrechung):

```bash
cd /opt/allican/app
git fetch origin && git status                  # sauber? sonst klären, nichts überschreiben
PREV=$(git rev-parse HEAD); echo $PREV          # Rückfallstand notieren
git pull --ff-only origin main
npm ci && npm run build
sudo systemctl restart allican
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3001/        # 200
journalctl -u allican -n 30 --no-pager          # keine Fehler
```

**Migrationen** (nur wenn der Stand neue Dateien unter `supabase/migrations/` bringt): erst im PG16-Gesamttest (`docker exec -u postgres allican-pg16 bash /work/supabase/tests/run.sh`), dann im Supabase-SQL-Editor „ALL I CAN Frankfurt“, danach in `supabase_migrations.schema_migrations` eintragen. **Reihenfolge: erst Migration, dann App-Update** (neue App braucht neue Funktionen; alte App läuft meist mit neuer Datenbank weiter, weil Migrationen nur ergänzen).

**Rollback der App:**

```bash
git checkout $PREV && npm ci && npm run build && sudo systemctl restart allican
```

Migrationen werden **nicht** zurückgerollt (nur ergänzend, nie löschend). Bei einem Fehler in der Datenbank gilt Abschnitt 7 (Wiederherstellung) bzw. eine korrigierende Folge-Migration.

**Schnelle Gesundheitsprüfung:** Anmeldeseite lädt (`https://app.example.de/`), Anmeldung mit Test-Konto, `#/start`, ein Werkzeug öffnen; im Protokoll (`journalctl`) keine wiederkehrenden Fehler.

## 6. n8n auf demselben Rechner

- n8n lauscht nur auf `127.0.0.1:5678` (Umgebung `N8N_HOST=127.0.0.1`), **nicht** öffentlich. Webhook-Eingänge (KI) laufen intern gegen `127.0.0.1`.
- Variable `ALLICAN_URL` in n8n = `http://127.0.0.1:3001` (intern, ohne Proxy; die Wartungs- und Benachrichtigungsläufe brauchen keine Internetadresse).
- Zugang „Header Auth“: Name `Authorization`, Wert `Bearer <CRON_SECRET>`.
- Importieren: `n8n/ALL-I-CAN_KI-Workflow_n8n.json` (mit `x-api-key`), `n8n/ALL-I-CAN_Benachrichtigungen_n8n.json` (alle 15 min, eigener SMTP), `n8n/ALL-I-CAN_Wartung_n8n.json` (täglich 03:30). Gespeicherte Ausführungsdaten aus (`saveDataSuccessExecution: none`), Geheimnisse nur in n8n-Zugängen, nie im Workflow-Text.
- n8n-Daten (`~/.n8n`) gehören in die Sicherung (Abschnitt 7), `N8N_ENCRYPTION_KEY` getrennt aufbewahren.

### Wartungslauf ohne n8n (Linux-Cronjob)

Dieselbe Route lässt sich auch ohne n8n auslösen:

```bash
# /etc/cron.d/allican-wartung  (täglich 03:30; Secret nur in einer root-lesbaren Datei)
30 3 * * * allican curl -fsS -X POST http://127.0.0.1:3001/api/maintenance \
  -H "Authorization: Bearer $(cat /opt/allican/cron_secret)" -H "Content-Type: application/json" \
  -d '{"action":"daily"}' >> /var/log/allican-wartung.log 2>&1
```

Antwort enthält nur Zähler: `{"firmen":N,"geschwaerzt":N,"live_geschlossen":N,"fehler":N}`. `fehler` > 0 → Ursache im Server-Protokoll (`journalctl -u allican | grep maintenance`), die übrigen Firmen laufen trotzdem durch.

## 7. Sicherung und Wiederherstellung

### Was gesichert wird

| Was | Wo | Wie |
|---|---|---|
| Datenbank (Fachdaten, Audit-Trail, Konten) | Supabase Frankfurt | **Supabase-Backups** (Plan und Aufbewahrung im Dashboard → Database → Backups prüfen; Point-in-Time nur in bestimmten Plänen) **plus eigener Dump** (unten), mindestens wöchentlich und vor jeder Migration |
| Dateien (Fotos, Zeichnungen, Dokumente) | Supabase Storage | Supabase sichert Storage-Objekte nicht über den Datenbank-Dump: Bucket regelmäßig herunterladen (Dashboard oder `supabase storage` / S3-Zugang) |
| `.env.local`, n8n-Zugänge, `N8N_ENCRYPTION_KEY`, `cron_secret` | VPS | verschlüsselt (z. B. `age`/GPG), getrennt vom Dump, nicht im Git |
| n8n-Ablaufdaten | `~/.n8n` | Kopie nach jeder Änderung |
| Quelltext | Git (origin/main) | ist die Sicherung des Programms |

Die Konten (E-Mail, Passwort-Hashes) liegen im Supabase-Schema `auth`. Der Dump hier sichert **nur das Schema `public`** samt `auth.users`-Verweisen (E-Mail, ID, letzter Login). **Passwort-Hashes** stehen bewusst nicht in unserem Dump; bei einem Totalverlust setzen Personen ihr Passwort über „Passwort vergessen“ neu, oder das Supabase-Projekt wird aus dem Supabase-Backup selbst wiederhergestellt (der übliche Weg bei einem Ausfall).

### Der eigene Dump (vom Inhaber auf dem Mac/Server gezogen, Passwort bleibt bei ihm)

Verbindungsdaten: Supabase Dashboard → *Connect* → „Session pooler“ (IPv4), Datenbank-Passwort aus dem Passwortmanager. **Das Passwort steht nie in einer Datei, im Chat oder im Shell-Verlauf:** es wird in der Sitzung abgefragt.

```bash
mkdir -p ~/allican-restore/real && cd ~/allican-restore/real
read -rs -p "DB-Passwort: " PGPASSWORD; export PGPASSWORD; echo
CONN="host=aws-0-eu-central-1.pooler.supabase.com port=5432 user=postgres.mruutkgopivtomxzthoy dbname=postgres sslmode=require"   # genaue Werte aus „Connect“ übernehmen
pg_dump "$CONN" -Fc --no-owner --schema=public -f public.dump
psql "$CONN" -c "\copy (select id, email, last_sign_in_at from auth.users order by id) to 'users.csv' csv header"
unset PGPASSWORD
ls -l public.dump users.csv
```

Die Dateien sind **personenbezogen und vertraulich**: verschlüsselt ablegen (`age -p -o public.dump.age public.dump`), nach der Probe das Klartext-Original löschen, nie in Git oder Cloud-Chat.

### Restore-Probe (technisch geprüft, Dez. 2026)

Skript `supabase/tests/restore_probe.sh` (läuft im PG16-Container wie `run.sh`).

**a) Selbsttest** – baut eine frische Quelle (alle Migrationen + End-to-End-Daten), zieht den Dump mit **denselben Befehlen wie oben**, stellt ihn in eine leere Datenbank `restore_probe` wieder her und prüft:

```bash
docker exec -u postgres allican-pg16 bash /work/supabase/tests/restore_probe.sh
```

Ergebnis (16.12.2026): `RESTORE-PROBE BESTANDEN` mit 18 Prüfungen: `pg_restore` ohne Fehler; **117 Tabellen, 563 Funktionen, 768 Trigger, 214 Richtlinien** identisch zur Quelle; **Zeilenzahl jeder Tabelle** identisch; RLS auf allen Tabellen, **kein** `anon`-Zugriff, keine Funktion ohne festen `search_path`; **`audit_verify` und `master_data_verify` für alle Firmen gültig**; Hash-Folge des Audit-Trails (alle Einträge) identisch; Audit-Trail nicht löschbar; **eine absichtliche Manipulation wird von `audit_verify` erkannt** (Gegenprobe, dass die Prüfung anschlägt); keine verwaisten Mitgliedschaften.

**b) Mit dem echten Supabase-Dump** (einmalig, dann z. B. vierteljährlich wiederholen):

```bash
# Dateien in den Container-Arbeitsordner legen (entschlüsselt, nur für die Probe), z. B. nach /work/real:
docker cp ~/allican-restore/real allican-pg16:/tmp/real && docker exec allican-pg16 chown -R postgres /tmp/real
docker exec -u postgres allican-pg16 bash /work/supabase/tests/restore_probe.sh real /tmp/real/public.dump /tmp/real/users.csv
```

Der Modus `real` stellt den Dump in `restore_probe` wieder her und führt dieselben Prüfungen aus; Zeilenzahlen werden **ausgegeben** (es gibt keine Quelle zum Vergleich). **Mit dem Dashboard abgleichen:** Zeilenzahlen von 3–4 großen Tabellen (z. B. `audit_log`, `defects`, `documents`, `memberships`) per SQL-Editor in Supabase zählen und mit der Ausgabe vergleichen (Dump-Zeitpunkt beachten). Bestanden heißt: Zeile `RESTORE-PROBE BESTANDEN` und keine `FEHLER`-Zeile. Danach:

```bash
docker exec -u postgres allican-pg16 psql -h /tmp/pg -p 5544 -U postgres -d postgres -c "drop database restore_probe"
docker exec allican-pg16 rm -rf /tmp/real && rm -rf ~/allican-restore/real      # Klartext weg
```

**Zu beachten:** Der echte Dump enthält Daten aus dem Supabase-Projekt; das Supabase-Schema `auth` fehlt bewusst (die Probe bildet es mit dem Test-Gerüst nach und lädt nur `users.csv`). Weicht die Postgres-Hauptversion ab (Supabase kann neuer sein als 16), meldet `pg_restore` das: dann `pg_dump`/`pg_restore` in der Version des Servers benutzen (z. B. `docker run postgres:17`).

### Echte Wiederherstellung (Ernstfall)

1. **Ursache klären**, nichts überschreiben, was noch gebraucht wird. 2. Bevorzugt **Supabase-Backup einspielen** (Dashboard → Database → Backups → Restore, oder Point-in-Time) – das stellt auch `auth` und Storage-Verweise mit her. 3. Nur wenn Supabase selbst nicht hilft: neues Supabase-Projekt anlegen, alle Migrationen in der Reihenfolge der Dateinamen einspielen, Dump mit `pg_restore --no-owner --disable-triggers --data-only` (Schema steht dann aus den Migrationen) in `public` laden, Konten per „Passwort vergessen“ neu anbinden. 4. Danach **immer** `audit_verify` und `master_data_verify` je Firma laufen lassen (wie in der Probe) und Stichproben im Browser. 5. `NEXT_PUBLIC_SUPABASE_URL`/Schlüssel neu eintragen, **neu bauen**, Dienst neu starten.

## 8. Laufender Betrieb (Checkliste)

- **Täglich automatisch:** Wartungslauf (Abschnitt 6) und Benachrichtigungen (alle 15 min). Kontrolle: n8n-Ausführungen ohne Fehler bzw. `/var/log/allican-wartung.log` zeigt `"fehler":0`.
- **Wöchentlich:** `journalctl -u allican --since "7 days ago" | grep -ci error`; freier Speicher (`df -h`); Zertifikat gültig (`curl -sI https://app.example.de/`).
- **Monatlich:** `npm audit --omit=dev` (soll 0 sein), Sicherheits-Updates des Betriebssystems, Node-LTS prüfen, Dump ziehen und verschlüsselt ablegen.
- **Vierteljährlich:** Restore-Probe mit echtem Dump (Abschnitt 7b).
- **Jederzeit:** Meldungen wie „Zu viele Anfragen“ bei vielen Gästen hinter derselben Adresse sind selten: Fehlversuch-Sperre zählt nur falsche Codes; bleibt sie ein Problem, Ursache im Protokoll prüfen (steht `CLIENT_IP_HEADER` wirklich in `.env.local`?).
