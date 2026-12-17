#!/bin/bash
# PG16-Gesamttest über Docker (Container allican-pg16) mit verlässlichem Ergebnis.
# Gibt nur Problemzeilen und die Abschluss-Zähler aus; das volle Protokoll steht in .pg16-check.log.
# Exit 0 = grün; 1 = Testfehler/Abbruch von run.sh; 2 = Umgebung (Docker/Container) nicht bereit.
cd "$(dirname "$0")/.." || exit 2
LOG=.pg16-check.log
C=${PG16_CONTAINER:-allican-pg16}

if ! command -v docker >/dev/null 2>&1; then echo "ERGEBNIS: UMGEBUNGSFEHLER – docker nicht gefunden"; exit 2; fi
if ! docker info >/dev/null 2>&1; then echo "ERGEBNIS: UMGEBUNGSFEHLER – Docker läuft nicht"; exit 2; fi
if [ "$(docker inspect -f '{{.State.Running}}' "$C" 2>/dev/null)" != "true" ]; then
  echo "ERGEBNIS: UMGEBUNGSFEHLER – Container $C läuft nicht (docker start $C)"; exit 2
fi

# Eine liegengebliebene Wegwerf-Datenbank der Restore-Probe blockiert in run.sh das Löschen der Rollen (anon/authenticated/service_role)
docker exec -u postgres "$C" psql -h /tmp/pg -p 5544 -U postgres -d postgres -qc "drop database if exists restore_probe" >/dev/null 2>&1

docker exec -u postgres "$C" bash /work/supabase/tests/run.sh >"$LOG" 2>&1
rc=$?

passed=$(grep -c 'bestanden' "$LOG")
# Problemzeilen: Fehler, Abbruch, Skript-/Umgebungsfehler (Zeilen mit „bestanden“ zählen nur, wenn sie selbst einen Fehler nennen)
bad=$(grep -E 'ERROR|FEHL|NEIN|FATAL|PANIC|command not found|No such file|syntax error|could not connect|Permission denied|Traceback' "$LOG" | grep -v '^$')
failed=$(printf '%s' "$bad" | grep -c .)
# Lauf muss bis zur letzten Ausgabe von run.sh gekommen sein
complete=0; grep -q 'Fehlersammelkarte mit Firmen-Zeitzone' "$LOG" && complete=1

if [ -n "$bad" ]; then echo "--- Problemzeilen (max. 40) ---"; printf '%s\n' "$bad" | head -n 40; fi
echo "--- Abschluss ---"
echo "Exit-Code run.sh: $rc | vollständig durchgelaufen: $([ $complete = 1 ] && echo ja || echo NEIN)"
echo "bestanden: $passed | fehlgeschlagen (Problemzeilen): $failed"
if [ $rc -eq 0 ] && [ "$failed" -eq 0 ] && [ $complete -eq 1 ] && [ "$passed" -gt 0 ]; then
  echo "ERGEBNIS: GRÜN"; exit 0
fi
echo "ERGEBNIS: ROT (Protokoll: $LOG)"; [ $rc -ne 0 ] && exit $rc; exit 1
