---
name: pg16-gesamttest
description: PG16-Gesamttest von ALL I CAN ausführen und knapp auswerten (Exit-Code, bestanden/fehlgeschlagen). Nutzen nach jeder neuen oder geänderten Migration oder SQL-Testdatei, vor dem Einspielen in Supabase.
---

# PG16-Gesamttest

1. `bash scripts/pg16-check.sh` ausführen (Dauer mehrere Minuten, ggf. im Hintergrund). Das Skript prüft Docker/Container `allican-pg16`, startet `supabase/tests/run.sh`, reicht dessen Exit-Code durch und gibt nur Problemzeilen plus Zähler aus. Volles Protokoll: `.pg16-check.log` (nicht committen).
2. Ergebnis lesen: **grün** nur bei `ERGEBNIS: GRÜN` (Exit 0, 0 Problemzeilen, „vollständig durchgelaufen: ja“, bestanden > 0). Exit 2 = Docker/Container nicht bereit (nichts getestet), Exit 1 oder Rot = Fehler.
3. Bei Rot: Ursache in Migration oder Test beheben, nie den Test aufweichen; für Kontext gezielt im Protokoll `grep -n` auf die Problemzeile, nicht das ganze Log lesen.
4. Erst bei Grün einspielen (Skill `supabase-migration`). Zusätzlich `npx tsc --noEmit` und `npm run test:logic`.
5. Restore-Probe nach Änderungen an Tabellen/Trigger/Ketten: siehe `docs/REGELN_SERVER_KI.md` (6e) bzw. `docs/BETRIEB.md`.
