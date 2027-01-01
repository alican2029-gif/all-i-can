-- =====================================================================================================
-- ALL I CAN · Interne Hilfsfunktionen und Protokoll-Sequenzen: kein direkter Zugriff für PUBLIC, anon und authenticated. Wiederholbar.
--
-- Anlass: Rechte-Abgleich Staging/Produktion vom 01.01.2027. Je nach Standardrechten des Projekts waren z. B. audit_append und
-- inspection_orders_backfill_received für jeden angemeldeten Benutzer direkt aufrufbar. Beide prüfen weder Stufe noch Firma.
-- Alle SQL-Aufrufer der 13 Funktionen sind SECURITY DEFINER, sie laufen mit den Rechten des Eigentümers und sind nicht betroffen.
-- Bewusst unverändert: actor_name, can_report, org_timezone, org_today (Aufrufe mit den Rechten der angemeldeten Person)
-- und alle Rechte von service_role.
-- Fehlt ein Objekt oder stimmt eine Signatur nicht, bricht die Migration ab.
-- =====================================================================================================
do $$
declare
  f text;
  c text;
  s text;
  has_anon boolean := exists (select 1 from pg_roles where rolname = 'anon');
  has_auth boolean := exists (select 1 from pg_roles where rolname = 'authenticated');
begin
  foreach f in array array[
    'public.audit_append(uuid, uuid, text, text, text, text, jsonb, text)',
    'public.inspection_orders_backfill_received()',
    'public.supplier_used(uuid)',
    'public.supplier_audit_matches(uuid, uuid)',
    'public.pin_rules(uuid)',
    'public.notify_settings(uuid)',
    'public.org_shift_at(uuid, timestamp with time zone)',
    'public.dok_kind_cfg(uuid, text)',
    'public.dok_fmt_nr(uuid, text, integer)',
    'public.dok_nr_seq(uuid, text, text)',
    'public.deputy_of(uuid, uuid, date)',
    'public.dok_account_read(uuid, integer, uuid)',
    'public.dok_reader_accounts(uuid)'
  ] loop
    if to_regprocedure(f) is null then
      raise exception 'Funktion % nicht gefunden', f using errcode = '42883';
    end if;
    execute format('revoke all on function %s from public', f);
    if has_anon then execute format('revoke all on function %s from anon', f); end if;
    if has_auth then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;

  -- Identity-Spalten: geschrieben wird nur über audit_append und den Trigger master_data_audit (beide SECURITY DEFINER)
  foreach c in array array['public.audit_log', 'public.master_data_log'] loop
    s := pg_get_serial_sequence(c, 'id');
    if s is null then
      raise exception 'Sequenz zu %.id nicht gefunden', c using errcode = '42P01';
    end if;
    execute format('revoke all on sequence %s from public', s);
    if has_anon then execute format('revoke all on sequence %s from anon', s); end if;
    if has_auth then execute format('revoke all on sequence %s from authenticated', s); end if;
  end loop;
end $$;
