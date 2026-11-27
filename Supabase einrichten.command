#!/bin/bash
# Doppelklick: verbindet ALL I CAN mit dem Supabase-Cloud-Projekt (EU/Frankfurt). Kann jederzeit erneut ausgeführt werden.
#   1. Paket @supabase/supabase-js installieren
#   2. Supabase CLI: anmelden und Projekt verbinden (nur beim ersten Mal)
#   3. Migrationen aus supabase/migrations/ einspielen (erst Vorschau, dann nach Bestätigung)
#   4. Projekt-URL und Schlüssel über die CLI holen und in .env.local eintragen (andere Einträge bleiben)
#   5. Betreiber-Konto anlegen bzw. prüfen und seine Benutzer-ID als OPERATOR_USER_IDS eintragen
#   6. Typprüfung (TypeScript)
# Passwörter fragt das Skript verdeckt ab; sie werden nirgends gespeichert oder protokolliert.
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.nvm/versions/node/$(ls "$HOME/.nvm/versions/node" 2>/dev/null | tail -1)/bin:$PATH"
SB="npx --yes supabase@^2"
APP_URL="http://localhost:3001"
pause() { read -r -p "$1 (Enter = weiter, Ctrl + C = abbrechen) "; }
fail() { echo; echo "FEHLER: $1"; read -r -p "Enter zum Schließen"; exit 1; }

echo "=== ALL I CAN · Supabase einrichten ==="
command -v npx >/dev/null || fail "Node.js/npx nicht gefunden (wird auch für „ALL-I-CAN starten“ gebraucht)."

# ---------- 1. Paket ----------
echo; echo "1/6  Paket @supabase/supabase-js"
if [ -d node_modules/@supabase/supabase-js ]; then echo "     schon installiert"; else npm install || fail "npm install fehlgeschlagen"; fi

# ---------- 2. Projekt verbinden ----------
echo; echo "2/6  Supabase-Projekt"
if [ ! -f supabase/config.toml ]; then printf 'n\nn\n' | $SB init >/dev/null || fail "supabase init fehlgeschlagen"; fi
if ! $SB projects list >/dev/null 2>&1; then
  echo "     Anmeldung bei Supabase – gleich öffnet sich der Browser."; pause "Bereit?"
  $SB login || fail "Anmeldung fehlgeschlagen"
fi
REF="$(cat supabase/.temp/project-ref 2>/dev/null)"
if [ -z "$REF" ]; then
  echo "     Reference ID: supabase.com → dein Projekt → Project Settings → General → „Project ID“ (20 Kleinbuchstaben)."
  read -r -p "     Reference ID [Enter = mruutkgopivtomxzthoy, ALL I CAN Frankfurt]: " REF
  REF="${REF:-mruutkgopivtomxzthoy}"
  [[ "$REF" =~ ^[a-z]{20}$ ]] || fail "Das sieht nicht wie eine Reference ID aus (20 Kleinbuchstaben)."
  echo "     Gleich fragt die CLI nach dem Datenbank-Passwort (Eingabe bleibt unsichtbar)."
  $SB link --project-ref "$REF" || fail "Verbinden fehlgeschlagen (Passwort falsch? Dann in Database Settings zurücksetzen)."
else
  echo "     verbunden mit $REF"
fi

# ---------- 3. Migrationen ----------
echo; echo "3/6  Migrationen – Vorschau:"
$SB db push --dry-run || fail "Vorschau fehlgeschlagen"
pause "Jetzt einspielen?"
$SB db push || fail "Einspielen fehlgeschlagen – Meldung oben bitte an Claude weitergeben (ohne Passwort)."

# ---------- 4. Schlüssel → .env.local ----------
echo; echo "4/6  Schlüssel holen und in .env.local eintragen"
KEYS="$($SB projects api-keys --project-ref "$REF" -o json 2>/dev/null)" || fail "Schlüssel konnten nicht geholt werden"
touch .env.local && chmod 600 .env.local
printf '%s' "$KEYS" | REF="$REF" APP_URL="$APP_URL" node -e '
const fs = require("fs");
let keys; try { keys = JSON.parse(fs.readFileSync(0, "utf8")); } catch { console.error("Antwort der CLI ist kein JSON"); process.exit(1); }
if (!Array.isArray(keys)) keys = keys.keys ?? [];
const full = (k) => k && k.api_key && !/[*•]/.test(k.api_key) ? k.api_key : "";
const pub = full(keys.find((k) => k.type === "publishable")) || full(keys.find((k) => k.name === "anon"));
const sec = full(keys.find((k) => k.name === "service_role")) || full(keys.find((k) => k.type === "secret"));
if (!pub || !sec) { console.error("publishable/anon- oder service_role-Schlüssel fehlt in der Antwort der CLI"); process.exit(1); }
const url = `https://${process.env.REF}.supabase.co`;
const want = {
  NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: pub, NEXT_PUBLIC_APP_URL: process.env.APP_URL,
  SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: sec,
};
const lines = fs.readFileSync(".env.local", "utf8").split("\n").filter((l, i, a) => l !== "" || i < a.length - 1);
const seen = new Set();
const out = lines.map((l) => { const k = l.split("=")[0].trim(); if (k in want) { seen.add(k); return `${k}=${want[k]}`; } return l; });
const add = Object.keys(want).filter((k) => !seen.has(k));
if (add.length) out.push("", "# Supabase (AP 1b) – service_role nur hier auf dem Server, nie NEXT_PUBLIC_", ...add.map((k) => `${k}=${want[k]}`));
if (!out.some((l) => l.startsWith("OPERATOR_USER_IDS="))) out.push("# Betreiber (Firmen anlegen): Supabase-Benutzer-IDs, kommagetrennt", "OPERATOR_USER_IDS=");
fs.writeFileSync(".env.local", out.join("\n") + "\n", { mode: 0o600 });
console.log("     .env.local aktualisiert (" + Object.keys(want).join(", ") + ")");
' || fail ".env.local konnte nicht geschrieben werden"

# ---------- 5. Betreiber-Konto ----------
echo; echo "5/6  Betreiber-Konto (darf Firmen anlegen)"
CUR="$(grep -E '^OPERATOR_USER_IDS=' .env.local | cut -d= -f2-)"
if [ -n "$CUR" ]; then
  echo "     OPERATOR_USER_IDS ist schon gesetzt – übersprungen."
else
  read -r -p "     E-Mail deines Betreiber-Kontos: " OPMAIL
  read -r -s -p "     Passwort (mind. 8 Zeichen, Groß/Klein + Ziffer; neu oder bestehend): " OPPW; echo
  printf '%s\n%s' "$OPMAIL" "$OPPW" | node -e '
const fs = require("fs");
const [email, password] = fs.readFileSync(0, "utf8").split("\n");
const env = Object.fromEntries(fs.readFileSync(".env.local", "utf8").split("\n").filter((l) => l.includes("=") && !l.startsWith("#")).map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]));
const url = env.SUPABASE_URL, sec = env.SUPABASE_SERVICE_ROLE_KEY, pub = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email || "")) { console.error("E-Mail ungültig"); process.exit(1); }
if (!(password.length >= 8 && /[a-zäöü]/.test(password) && /[A-ZÄÖÜ]/.test(password) && /\d/.test(password))) { console.error("Passwort zu schwach"); process.exit(1); }
(async () => {
  const h = (k) => ({ apikey: k, Authorization: `Bearer ${k}`, "Content-Type": "application/json" });
  let r = await fetch(`${url}/auth/v1/admin/users`, { method: "POST", headers: h(sec), body: JSON.stringify({ email: email.trim().toLowerCase(), password, email_confirm: true }) });
  let j = await r.json().catch(() => ({}));
  let id = r.ok ? j.id : null;
  if (!id) {
    // Konto gibt es schon: mit Passwort anmelden, um die ID zu bekommen (prüft zugleich das Passwort)
    r = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: pub, "Content-Type": "application/json" }, body: JSON.stringify({ email: email.trim().toLowerCase(), password }) });
    j = await r.json().catch(() => ({}));
    id = j.user && j.user.id;
    if (!id) { console.error("Konto existiert, Passwort stimmt aber nicht (" + (j.error_description || j.msg || r.status) + ")"); process.exit(1); }
    console.log("     Konto vorhanden – ID übernommen.");
  } else console.log("     Konto angelegt.");
  const t = fs.readFileSync(".env.local", "utf8").replace(/^OPERATOR_USER_IDS=.*$/m, `OPERATOR_USER_IDS=${id}`);
  fs.writeFileSync(".env.local", t, { mode: 0o600 });
  console.log("     OPERATOR_USER_IDS=" + id);
})().catch((e) => { console.error(e.message); process.exit(1); });
' || fail "Betreiber-Konto: siehe Meldung oben"
  unset OPPW
fi

# ---------- 6. Typprüfung ----------
echo; echo "6/6  Typprüfung"
if npx tsc --noEmit -p . > .tsc-check.log 2>&1; then echo "     ok"; rm -f .tsc-check.log; else echo "     Fehler – Inhalt von .tsc-check.log bitte an Claude weitergeben:"; head -30 .tsc-check.log; fi

echo
echo "Fertig. Jetzt im Supabase-Dashboard (Authentication) noch einstellen:"
echo "  • Sign In / Providers → „Allow new users to sign up“ AUS (Konten nur per Einladung)"
echo "  • URL Configuration → Site URL: $APP_URL  ·  Redirect URLs: $APP_URL/**"
echo "Danach „ALL-I-CAN starten“ neu starten (liest .env.local), anmelden und unter $APP_URL/#/betreiber die erste Firma anlegen."
read -r -p "Enter zum Schließen"
