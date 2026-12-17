---
name: supabase-migration
description: Neue SQL-Migration für ALL I CAN schreiben, mit PG16-Gesamttest prüfen, im Supabase SQL-Editor einspielen und in schema_migrations eintragen. Nutzen bei jeder Änderung unter supabase/migrations.
---

# Supabase-Migration (ALL I CAN)

## Schreiben
1. `ROADMAP.md` lesen, bestehende Tabellen/Funktionen per `grep -rn` in `supabase/migrations` suchen.
2. Datei `supabase/migrations/<JJJJMMTThhmmss>_<name>.sql` anlegen (Zeitstempel größer als die letzte Migration). Idempotent: `create table if not exists`, `create or replace function`, `drop trigger if exists`.
3. Pflicht in jeder Migration:
   - Jede Funktion `set search_path = public, pg_temp` (oder fest benannt).
   - `revoke execute on function … from public, anon;` danach nur `grant` an `authenticated` bzw. `service_role`.
   - Tabellen: RLS an, Policies nur für `authenticated`, kein Zugriff für `anon`; `core_harden`-Muster der Nachbar-Migrationen übernehmen.
   - Kein Löschen (`no_delete`-Trigger); Änderungen an Freigegebenem nur über RPC (`rpc_only_guard`, `qual_*`).
   - Jede inhaltliche Änderung mit `audit_append`/`audit_row` protokollieren.
   - Demo-Daten: nur „Muster Fertigung GmbH“, nur über Betreiber-Funktionen.
4. Test `supabase/tests/<Kürzel>_<name>_test.sql` schreiben (Rechte je Stufe, Sperren, Audit-Eintrag, Unveränderlichkeit, `anon` ohne Zugriff) und in `supabase/tests/run.sh` eintragen.

## Prüfen (PG16)
- `bash scripts/pg16-check.sh` (Skill `pg16-gesamttest`; Docker-Container `allican-pg16`, verlässlicher Exit-Code und Zähler). Betrifft die Migration E1–E4, 7b–7d, Live oder Feature-Flags: vorher Skill `db-regeln` lesen.
- Alles grün, auch „Migrationen erneut auf befüllter DB“, Parallel- und Manipulationsprüfung. Bei Fehlern erst Migration/Test korrigieren, nie den Test aufweichen.

## Einspielen
1. Supabase-Dashboard (Projekt `mruutkgopivtomxzthoy`) → SQL-Editor, Migration einfügen, ausführen. Den Warndialog („Potential issue/destructive“) mit „Run query“ bestätigen, wenn der Inhalt erwartet ist.
2. Eintragen: `insert into supabase_migrations.schema_migrations (version, name) values ('<Zeitstempel>', '<name>');`
3. Prüfen: Tabelle/Funktionen vorhanden, Eintrag in `schema_migrations` da.
4. In `.env.local` den neuen Bereich bei `NEXT_PUBLIC_DATA_BACKEND_AREAS` ergänzen (`<bereich>=supabase`).

## Abschluss
ROADMAP abhaken, ein eigener Git-Commit. `.transport/` (Transportdateien, außerhalb von `public/`, gitignoriert) darf nie unter `public/` liegen: `public/` wird ohne Anmeldung ausgeliefert.
