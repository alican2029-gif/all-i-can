#!/usr/bin/env bash
# ALL I CAN – Live-Check nach dem Deployment (rein lesend, ca. 10 Sekunden).
# Aufruf:   bash deploy/check-live.sh https://app.meine-firma.example
# Optional: CRON_SECRET als Umgebungsvariable setzen (NIE als Argument, nie in der Ausgabe), dann wird zusätzlich
#           der echte Wartungslauf POST /api/maintenance mit gültigem Schlüssel geprüft. Das löst den täglichen Lauf aus
#           (Anlagen-KI-Protokoll schwärzen, abgelaufene Live-Sitzungen beenden): idempotent und harmlos.
#             read -rs CRON_SECRET && export CRON_SECRET && bash deploy/check-live.sh https://…
# Prüft: HTTPS-Erreichbarkeit, Weiterleitung http→https, noindex, Sicherheits-Header, Wartungsroute lehnt ohne/mit falschem Schlüssel ab.
# Exit-Code 0 = alles grün, 1 = mindestens ein Fehler.
set -u

BASE="${1:-}"
if [ -z "$BASE" ]; then echo "Aufruf: bash deploy/check-live.sh https://<domain>" >&2; exit 2; fi
BASE="${BASE%/}"
case "$BASE" in https://*) ;; *) echo "FEHLER: nur https:// ist erlaubt (Produktion)." >&2; exit 2 ;; esac
command -v curl >/dev/null 2>&1 || { echo "curl fehlt." >&2; exit 2; }

FAIL=0
ok()   { printf '  [ OK ] %s\n' "$1"; }
bad()  { printf '  [FEHL] %s\n' "$1"; FAIL=$((FAIL + 1)); }
CURL=(curl -sS --max-time 15 -o /dev/null)

HDR="$(mktemp)"; trap 'rm -f "$HDR"' EXIT
echo "ALL I CAN Live-Check: $BASE"

# 1. HTTPS erreichbar
CODE="$("${CURL[@]}" -D "$HDR" -w '%{http_code}' "$BASE/" 2>/dev/null)"
if [ "$CODE" = "200" ]; then ok "HTTPS erreichbar (200)"; else bad "HTTPS-Aufruf lieferte '$CODE' statt 200"; fi
h() { grep -i "^$1:" "$HDR" | tail -1 | tr -d '\r'; }

# 2. http -> https
HOST="${BASE#https://}"
RCODE="$("${CURL[@]}" -w '%{http_code} %{redirect_url}' "http://$HOST/" 2>/dev/null)"
case "$RCODE" in 30[1278]\ https://*) ok "http leitet auf https weiter" ;; *) bad "http:// leitet nicht auf https weiter ($RCODE)" ;; esac

# 3. noindex + Sicherheits-Header
h x-robots-tag | grep -qi 'noindex' && ok "X-Robots-Tag: noindex" || bad "X-Robots-Tag noindex fehlt"
for name in strict-transport-security x-content-type-options x-frame-options referrer-policy permissions-policy cross-origin-opener-policy content-security-policy; do
  [ -n "$(h "$name")" ] && ok "Header $name gesetzt" || bad "Header $name fehlt"
done
h x-powered-by | grep -q . && bad "X-Powered-By sichtbar (sollte fehlen)" || ok "kein X-Powered-By"
h content-security-policy | grep -q "nonce-" && ok "CSP mit Nonce" || bad "CSP ohne Nonce (Proxy ändert Header oder Seite aus dem Cache?)"
h cache-control | grep -qiE 'public|max-age=[1-9]|s-maxage=[1-9]' && bad "HTML wird als cachebar ausgeliefert ($(h cache-control))" || ok "HTML nicht zwischenspeicherbar"
robots="$(curl -sS --max-time 15 "$BASE/robots.txt" 2>/dev/null)"
printf '%s' "$robots" | grep -qi 'disallow: */' && ok "robots.txt sperrt alles" || bad "robots.txt sperrt nicht alles"

# 4. Wartungsroute: ohne / mit falschem Schlüssel muss abgelehnt werden
M="$BASE/api/maintenance"
C1="$("${CURL[@]}" -X POST -H 'Content-Type: application/json' -d '{"action":"daily"}' -w '%{http_code}' "$M" 2>/dev/null)"
case "$C1" in 401|403) ok "POST /api/maintenance ohne Schlüssel abgelehnt ($C1)" ;; *) bad "POST /api/maintenance ohne Schlüssel lieferte '$C1' (erwartet 401/403)" ;; esac
C2="$("${CURL[@]}" -X POST -H 'Authorization: Bearer ungueltig-ungueltig-ungueltig' -H 'Content-Type: application/json' -d '{"action":"daily"}' -w '%{http_code}' "$M" 2>/dev/null)"
case "$C2" in 401|403) ok "POST /api/maintenance mit falschem Schlüssel abgelehnt ($C2)" ;; *) bad "POST /api/maintenance mit falschem Schlüssel lieferte '$C2'" ;; esac
C3="$("${CURL[@]}" -X GET -w '%{http_code}' "$M" 2>/dev/null)"
[ "$C3" = "405" ] && ok "GET /api/maintenance nicht erlaubt (405)" || bad "GET /api/maintenance lieferte '$C3' (erwartet 405)"

# 5. optional: gültiger Schlüssel (nur aus der Umgebung, Header über Datei-Deskriptor, nie in der Prozessliste)
if [ -n "${CRON_SECRET:-}" ]; then
  C4="$("${CURL[@]}" -X POST -H @<(printf 'Authorization: Bearer %s\n' "$CRON_SECRET") -H 'Content-Type: application/json' -d '{"action":"daily"}' -w '%{http_code}' "$M" 2>/dev/null)"
  case "$C4" in 200) ok "POST /api/maintenance mit gültigem Schlüssel: 200" ;; 401) bad "gültig gemeinter Schlüssel wurde abgelehnt (CRON_SECRET auf dem Server anders oder unter 24 Zeichen)" ;; 501) bad "Wartung antwortet 501: SUPABASE_URL oder SUPABASE_SERVICE_ROLE_KEY fehlt auf dem Server" ;; *) bad "Wartungslauf lieferte '$C4'" ;; esac
else
  echo "  [ –– ] CRON_SECRET nicht gesetzt: Prüfung mit gültigem Schlüssel übersprungen"
fi

echo
if [ "$FAIL" -eq 0 ]; then echo "ERGEBNIS: alles grün"; exit 0; fi
echo "ERGEBNIS: $FAIL Fehler"; exit 1
