#!/bin/bash
cd "$(dirname "$0")/.."   # Ordner supabase/
# frische Test-DB, Stub, alle Migrationen; optional zweiter Lauf
P="psql -h /tmp/pg -p 5544 -U postgres -v ON_ERROR_STOP=1 -q"
$P -d postgres -c "drop database if exists test" -c "create database test" >/dev/null
for r in anon authenticated service_role; do $P -d postgres -c "drop role if exists $r" 2>/dev/null; done
$P -d test -f tests/00_supabase_stub.sql >/dev/null || exit 1
for run in $(seq 1 ${1:-1}); do
  for f in migrations/*.sql; do $P -d test -f $f >/dev/null 2>/tmp/err.txt || { echo "FEHLER Lauf $run in $f"; cat /tmp/err.txt; exit 1; }; grep -v "^NOTICE\|^psql.*NOTICE" /tmp/err.txt | grep -i "warn\|error" ; done
  echo "Lauf $run ok"
done
