#!/bin/bash
# Doppelklick startet ALL I CAN auf http://localhost:3001 – Fenster offen lassen, beenden mit Ctrl + C
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.nvm/versions/node/$(ls "$HOME/.nvm/versions/node" 2>/dev/null | tail -1)/bin:$PATH"
LOG="$(pwd)/start.log"
echo "ALL I CAN wird gestartet … (Protokoll: start.log)"
{
  echo "=== Start $(date) ==="
  echo "node: $(command -v node) $(node -v 2>&1)"; echo "npm: $(command -v npm) $(npm -v 2>&1)"
} > "$LOG"
if ! command -v npm >/dev/null; then echo "FEHLER: Node.js/npm nicht gefunden." | tee -a "$LOG"; read -r -p "Enter zum Schließen"; exit 1; fi
if lsof -nP -iTCP:3001 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Hinweis: Auf Port 3001 läuft schon etwas:" | tee -a "$LOG"; lsof -nP -iTCP:3001 -sTCP:LISTEN | tee -a "$LOG"
  echo "Wenn das ALL I CAN ist: einfach http://localhost:3001 öffnen." | tee -a "$LOG"
  open "http://localhost:3001"; read -r -p "Enter zum Schließen"; exit 0
fi
if [ ! -d node_modules/next ] || [ ! -d node_modules/@supabase/supabase-js ]; then npm install 2>&1 | tee -a "$LOG" || { echo "npm install fehlgeschlagen"; read -r -p "Enter"; exit 1; }; fi
( sleep 8; open "http://localhost:3001" ) &
npm run dev 2>&1 | tee -a "$LOG"
echo "Server beendet (siehe start.log)."; read -r -p "Enter zum Schließen"
