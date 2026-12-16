#!/bin/bash
# Restore-Probe (AP H6): Sicherung wiederherstellen und prüfen, ob sie wirklich trägt. Läuft im PG16-Container wie run.sh:
#   docker exec -u postgres allican-pg16 bash /work/supabase/tests/restore_probe.sh                       # Selbsttest mit selbst erzeugtem Dump
#   docker exec -u postgres allican-pg16 bash /work/supabase/tests/restore_probe.sh real /tmp/real/public.dump /tmp/real/users.csv
#                                                                                                       # mit dem echten Supabase-Dump (Schritte: docs/BETRIEB.md)
# Der Selbsttest baut Quelle (frische Test-DB + End-to-End-Daten), erzeugt den Dump mit DENSELBEN Befehlen wie beim echten Abzug
# (pg_dump -Fc --no-owner --schema=public + users.csv), stellt ihn in eine leere Datenbank „restore_probe“ wieder her und prüft.
# Ausgabe: Zeilen „OK …“ / „FEHLER …“; am Ende „RESTORE-PROBE BESTANDEN“ oder „RESTORE-PROBE FEHLGESCHLAGEN“. Bricht nicht bei Fehlern ab (wie run.sh).
cd "$(dirname "$0")/.."   # Ordner supabase/
MODE=${1:-selftest}
PSQL="psql -h /tmp/pg -p 5544 -U postgres -v ON_ERROR_STOP=1 -qtA"
FAILS=0
ok()   { echo "  OK     $1"; }
fehl() { echo "  FEHLER $1"; FAILS=$((FAILS+1)); }
chk()  { if [ "$2" = "$3" ]; then ok "$1 ($2)"; else fehl "$1: Quelle=$2 Wiederherstellung=$3"; fi; }
WORK=/tmp/probe; rm -rf $WORK; mkdir -p $WORK
DUMP=$WORK/public.dump; USERS=$WORK/users.csv

if [ "$MODE" = "selftest" ]; then
  echo "Selbsttest: Quelle aufbauen (frische Datenbank, alle Migrationen, End-to-End-Daten)"
  $PSQL -d postgres -c "drop database if exists restore_probe" >/dev/null   # sonst lassen sich die Rollen für den Neuaufbau nicht löschen
  tests/fresh.sh 1 | sed 's/^/  /'
  $PSQL -d test -f tests/N1_end_to_end_test.sql 2>&1 | grep -E "bestanden|FEHL|ERROR" | sed 's/^ */  N1: /'
  SRC=test
  echo "Dump erzeugen (wie beim echten Abzug)"
  pg_dump -h /tmp/pg -p 5544 -U postgres -d $SRC -Fc --no-owner --schema=public -f $DUMP || fehl "pg_dump"
  $PSQL -d $SRC -c "\copy (select id, email, last_sign_in_at from auth.users order by id) to '$USERS' csv header" || fehl "users.csv"
else
  [ -f "$2" ] || { echo "Dump-Datei fehlt: $2"; exit 2; }
  DUMP=$2; USERS=${3:-}
  SRC=""
fi

echo "Wiederherstellung in leere Datenbank restore_probe"
$PSQL -d postgres -c "drop database if exists restore_probe" -c "create database restore_probe" >/dev/null
# Supabase-Umgebung nachbilden (Rollen, auth/extensions/storage/realtime-Gerüst); Datenbankname im Stub anpassen
sed 's/alter database test /alter database restore_probe /' tests/00_supabase_stub.sql > $WORK/stub.sql
for r in anon authenticated service_role; do :; done   # Rollen gibt es im Cluster bereits (fresh.sh); sonst legt sie der Stub an
$PSQL -d postgres -c "do \$\$ declare r text; begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
  foreach r in array array['supabase_admin','supabase_auth_admin','supabase_storage_admin','dashboard_user'] loop
    if not exists (select 1 from pg_roles where rolname=r) then execute format('create role %I nologin', r); end if; end loop; end \$\$" >/dev/null
# der Stub legt die drei Rollen selbst an: für diese Probe vorhandene Rollen belassen
grep -v "^create role" $WORK/stub.sql > $WORK/stub2.sql
$PSQL -d restore_probe -f $WORK/stub2.sql >/dev/null 2>$WORK/err.txt || { fehl "Stub: $(head -2 $WORK/err.txt)"; }
# das leere Schema public aus dem Stub weg: der Dump legt es samt Rechten selbst an
$PSQL -d restore_probe -c "drop schema public cascade" >/dev/null
# Konten (nur id, E-Mail, letzter Login) zuerst: Fremdschlüssel der Fachtabellen zeigen darauf
if [ -n "$USERS" ] && [ -f "$USERS" ]; then $PSQL -d restore_probe -c "\copy auth.users (id, email, last_sign_in_at) from '$USERS' csv header" || fehl "Konten laden"; fi
# --disable-triggers: Daten laden, ohne dass Audit-, Schutz- und Prüf-Trigger erneut feuern (sonst entstünden neue Einträge / Ablehnungen)
pg_restore -h /tmp/pg -p 5544 -U postgres -d restore_probe --no-owner --disable-triggers --exit-on-error $DUMP 2>$WORK/restore.err
RC=$?
if [ $RC -ne 0 ]; then fehl "pg_restore Rückgabe $RC: $(grep -v '^$' $WORK/restore.err | head -3)"; else ok "pg_restore ohne Fehler"; fi
R="$PSQL -d restore_probe"

echo "Prüfungen der wiederhergestellten Datenbank"
# Plausibilität: eine leere Wiederherstellung darf nie als „gleich“ durchgehen
for q in "Tabellen in public|select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'|100" \
         "Funktionen in public|select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'|400" \
         "Firmen|select count(*) from organizations|1"; do
  IFS='|' read -r L S MIN <<< "$q"; V=$($PSQL -d restore_probe -c "$S" 2>/dev/null); V=${V:-0}
  if [ "$V" -ge "$MIN" ]; then ok "$L: $V (mindestens $MIN)"; else fehl "$L: nur $V (erwartet mindestens $MIN)"; fi
done
# 1. Zeilenzahl aller Tabellen im Schema public (gegen die Quelle, bei real: nur Ausgabe)
ROWS_SQL="select string_agg(format('%s=%s', relname, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', relname), false, true, '')))[1]::text), ' ' order by relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname='public' and c.relkind='r'"
RR=$($R -c "$ROWS_SQL")
NTAB=$(echo "$RR" | wc -w | tr -d ' ')
if [ -n "$SRC" ]; then SR=$($PSQL -d $SRC -c "$ROWS_SQL"); chk "Zeilenzahl aller $NTAB Tabellen in public gleich" "$(echo "$SR" | md5sum | cut -c1-12)" "$(echo "$RR" | md5sum | cut -c1-12)"; else echo "  Zeilenzahlen: $RR" | fold -w 160 | head -12; fi
# 2. Aufbau
for q in "Funktionen|select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'" \
         "Trigger|select count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal" \
         "Richtlinien (RLS)|select count(*) from pg_policies where schemaname='public'" \
         "Tabellen mit RLS|select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relrowsecurity" \
         "Tabellen mit Zugriff für anon|select count(*) from information_schema.role_table_grants where table_schema='public' and grantee='anon'" \
         "Funktionen mit Ausführungsrecht für anon|select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and has_function_privilege('anon', p.oid, 'execute') and p.prokind='f' and p.proname !~ '^(t_ok|t_err)'" \
         "Funktionen ohne festen search_path (security definer)|select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef and not coalesce(p.proconfig::text,'') like '%search_path%'"; do
  L=${q%%|*}; S=${q#*|}
  RV=$($R -c "$S")
  if [ -n "$SRC" ]; then chk "$L gleich" "$($PSQL -d $SRC -c "$S")" "$RV"; else echo "  $L: $RV"; fi
done
# 3. Daten tragen: Hash-Ketten und Siegel prüfen (rechnen aus den wiederhergestellten Daten neu)
NORG=$($R -c "select count(*) from organizations")
BAD=$($R -c "select count(*) from organizations o cross join lateral audit_verify(o.id) v where not v.ok")
chk "Audit-Kette (audit_verify) in allen $NORG Firmen gültig, ungültige Firmen" "0" "$BAD"
BAD2=$($R -c "select count(*) from organizations o cross join lateral master_data_verify(o.id) v where not v.ok")
chk "Stammdaten-Protokoll (master_data_verify), ungültige Firmen" "0" "$BAD2"
EN=$($R -c "select count(*) from audit_log")
[ "${EN:-0}" -gt 0 ] && ok "Audit-Trail enthält $EN Einträge" || fehl "Audit-Trail leer"
if [ -n "$SRC" ]; then
  chk "Hash-Folge des Audit-Trails (alle Einträge, alle Firmen) gleich" "$($PSQL -d $SRC -c "select md5(string_agg(hash, ',' order by org_id, id)) from audit_log")" "$($R -c "select md5(string_agg(hash, ',' order by org_id, id)) from audit_log")"
fi
# 4. Schutzmechanismen leben: Löschschutz greift in der wiederhergestellten Datenbank
DEL=$($R -c "select count(*) from audit_log" 2>/dev/null)
$R -c "delete from audit_log where true" >/dev/null 2>$WORK/del.err && fehl "Audit-Trail ließ sich löschen" || ok "Audit-Trail nicht löschbar ($(head -c 70 $WORK/del.err | tr '\n' ' '))"
# 4b. Die Prüfung schlägt auch an: ein manipulierter Eintrag (im zurückgerollten Schritt) muss von audit_verify erkannt werden
TAMPER=$($R -c "begin; alter table audit_log disable trigger all; update audit_log set by_name='Manipuliert' where id=(select min(id) from audit_log); select count(*) filter (where not ok) from organizations o cross join lateral audit_verify(o.id) v; rollback;" 2>/dev/null | grep -E '^[0-9]+$' | head -1)
[ "${TAMPER:-0}" -ge 1 ] && ok "Manipulation wird von audit_verify erkannt ($TAMPER Firma)" || fehl "audit_verify erkennt eine Manipulation nicht"
# 5. Fremdschlüssel: keine Verweise ins Leere (Konten)
ORPH=$($R -c "select count(*) from memberships m left join auth.users u on u.id = m.user_id where u.id is null")
chk "Mitgliedschaften ohne Konto (verwaist)" "0" "$ORPH"

echo
if [ $FAILS -eq 0 ]; then echo "RESTORE-PROBE BESTANDEN"; else echo "RESTORE-PROBE FEHLGESCHLAGEN ($FAILS Fehler)"; fi
