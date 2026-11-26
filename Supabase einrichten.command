#!/bin/bash
# Doppelklick: verbindet ALL I CAN mit dem Supabase-Cloud-Projekt und spielt die Migrationen aus supabase/migrations/ ein.
# Das Datenbank-Passwort fragt die Supabase CLI selbst ab (verdeckte Eingabe) – es wird nirgends gespeichert oder protokolliert.
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.nvm/versions/node/$(ls "$HOME/.nvm/versions/node" 2>/dev/null | tail -1)/bin:$PATH"
SB="npx --yes supabase@^2"
pause() { read -r -p "$1 (Enter = weiter, Ctrl + C = abbrechen) "; }
fail() { echo; echo "FEHLER: $1"; read -r -p "Enter zum Schließen"; exit 1; }

echo "=== ALL I CAN · Supabase einrichten ==="
command -v npx >/dev/null || fail "Node.js/npx nicht gefunden (wird auch für „ALL-I-CAN starten“ gebraucht)."
echo "Supabase CLI: $($SB --version 2>/dev/null || echo 'wird beim ersten Aufruf geladen')"

# 1. supabase init (nur einmal; legt supabase/config.toml an, Migrationen bleiben unverändert)
if [ ! -f supabase/config.toml ]; then
  echo; echo "1/4  supabase init …"
  printf 'n\nn\n' | $SB init || fail "supabase init fehlgeschlagen"
else
  echo "1/4  supabase/config.toml vorhanden – init übersprungen"
fi

# 2. Anmelden (öffnet den Browser, dort mit deinem supabase.com-Konto bestätigen)
echo; echo "2/4  Anmeldung bei Supabase – gleich öffnet sich der Browser."
pause "Bereit?"
$SB login || fail "Anmeldung fehlgeschlagen"

# 3. Projekt verbinden
echo; echo "3/4  Projekt verbinden"
echo "     Reference ID: supabase.com → dein Projekt → Project Settings → General → „Project ID“ (20 Kleinbuchstaben)."
read -r -p "     Reference ID: " REF
[[ "$REF" =~ ^[a-z]{20}$ ]] || fail "Das sieht nicht wie eine Reference ID aus (20 Kleinbuchstaben)."
echo "     Gleich fragt die CLI nach dem Datenbank-Passwort (Eingabe bleibt unsichtbar, einfach tippen + Enter)."
$SB link --project-ref "$REF" || fail "Verbinden fehlgeschlagen (Passwort falsch? Dann in Database Settings zurücksetzen)."

# 4. Migrationen einspielen: erst Vorschau, dann nach Bestätigung wirklich
echo; echo "4/4  Diese Migrationen würden eingespielt:"
$SB db push --dry-run || fail "Vorschau fehlgeschlagen"
pause "Jetzt wirklich einspielen?"
$SB db push || fail "Einspielen fehlgeschlagen – Meldung oben bitte an Claude weitergeben (ohne Passwort)."
echo; echo "Fertig: Migrationen sind im Projekt $REF."
read -r -p "Enter zum Schließen"
