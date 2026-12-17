---
name: qm-modul-bauen
description: Ein neues Werkzeug/Modul oder Teilpaket in ALL I CAN bauen (Store, Adapter, Logik, UI, Schema, Tests). Nutzen bei jedem Arbeitspaket aus ROADMAP.md.
---

# Modul oder Teilpaket bauen (ALL I CAN)

1. **Vorbereiten:** nur den relevanten Teil von `ROADMAP.md` lesen (Kopf, Teil 3, das beauftragte Paket), nur das eine beauftragte Paket bearbeiten. Mit `grep` prüfen, was es schon gibt (`ROADMAP_ARCHIV.md`, `src/modules`, `src/lib`). Bei neuen Tabellen vorher kurz Vorschlag abstimmen.
2. **Reihenfolge:** Typen in `src/lib/types.ts` → reine Logik `src/lib/<name>Logic.ts` + `<name>Logic.test.ts` → Migration + SQL-Test (Skill `supabase-migration`) → Adapter `src/lib/db/<name>.ts` (Mapper, `registerAdapter`) → Bereich in `src/lib/db/backends.ts` (`AREA_REQUIRES`) → UI `src/modules/<Name>.tsx` + Menüpunkt/Route.
3. **Layout (verbindlich):** oben Kurzanleitung (3 Punkte) und Ampel, Mitte Arbeitsbereich, rechts KI-Assistent und Audit-Trail. Büro: Dashboard und Freigaben; Shopfloor: große Touch-Flächen, Ampelfarben, Piktogramme.
4. **Regeln:** Oberfläche Deutsch, Code Englisch. Nie löschen, nur deaktivieren/archivieren. Jede Änderung in den Audit-Trail (Zeit, Name, Rolle). KI nur als Entwurf mit „Prüfen & Übernehmen“. Rechte über die 6 Stufen und Bereichs-Einschränkung. Keine Schlüssel im Frontend, keine Tracker.
5. **Demo-Daten:** fiktiv, „Muster Fertigung GmbH“, branchenneutral; Anlage über Betreiber-Funktion (`demo_seed_*`), nur solange leer.
6. **Live (Phase C):** Jede neue Tabelle eines Bereichs in ihrer Migration anschließen – `select public.live_watch('public.<tabelle>', '<bereich>');` – und den Bereich in `src/lib/liveLogic.ts` (`LIVE_AREAS`) ergänzen; `supabase/tests/F5_live_test.sql` zählt die Tabellen.
7. **Prüfen:** `npx tsc --noEmit`, Logik-Tests, PG16-Gesamttest (Skill `pg16-gesamttest`, `scripts/pg16-check.sh`), danach Einspielen und Browser-Test (Skill `browser-test`).
8. **Abschluss:** ROADMAP-Eintrag abhaken (kurz, mit Migrationsname), ein Git-Commit „AP <Nr>: …“.
