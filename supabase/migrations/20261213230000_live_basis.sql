-- =====================================================================================================
-- ALL I CAN · Live-Basis (Phase C, 4a-1): Änderungen anderer erscheinen ohne Neuladen · Wiederholbar.
-- Die Datenbank sendet je Firma über den privaten Broadcast-Kanal „org:<Firmen-ID>“ nur den Namen des geänderten
-- Bereichs ({"area": "…"}) – nie Datensätze. Die App lädt den Bereich danach wie gewohnt über die RLS neu.
--   · Empfangen: nur angemeldete, aktive Mitglieder genau dieser Firma (Policy auf realtime.messages), auch Tablets.
--   · Senden: nur die Datenbank (Trigger). Es gibt bewusst keine INSERT-Policy, anon hat keinen Zugriff.
--   · Ein Fehler beim Senden verhindert nie das Speichern.
--   · Kein Audit-Eintrag: es ändert sich kein Inhalt.
-- Erste Bereiche: Schichtübergabe, Benachrichtigungen, Shopfloor, Maßnahmen.
-- VORAUSSETZUNG: Migrationen bis phase_b_abschluss (B12); in Supabase ist das Schema „realtime“ vorhanden.
-- =====================================================================================================

-- Trigger-Funktion: je betroffener Firma ein Signal je Bereich (Argumente = Bereichsnamen).
-- Anweisungs-Trigger mit Übergangstabelle: eine Anweisung ohne Zeilen sendet nichts.
create or replace function public.live_signal() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_area text; i integer;
begin
  for v_org in select distinct org_id from changed_rows where org_id is not null loop
    for i in 0 .. tg_nargs - 1 loop
      v_area := tg_argv[i];
      begin
        perform realtime.send(jsonb_build_object('area', v_area), 'changed', 'org:' || v_org::text, true);
      exception when others then
        raise warning 'Live-Signal % nicht gesendet: %', v_area, sqlerrm;
      end;
    end loop;
  end loop;
  return null;
end $$;

-- Darf die angemeldete Person diesen Kanal hören? Nur „org:<eigene Firma>“.
create or replace function public.live_topic_allowed(p_topic text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_topic ~ '^org:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then public.is_member(substr(p_topic, 5)::uuid)
    else false
  end
$$;

-- Tabelle an die Live-Basis anschließen (nur für Migrationen)
create or replace function public.live_watch(p_table regclass, variadic p_areas text[]) returns void
language plpgsql set search_path = public, pg_temp as $$
declare v_args text; v_op text;
begin
  select string_agg(quote_literal(a), ', ') into v_args from unnest(p_areas) a;
  foreach v_op in array array['insert', 'update'] loop
    execute format('drop trigger if exists %I on %s', 'zz_live_' || v_op, p_table);
    execute format('create trigger %I after %s on %s referencing new table as changed_rows for each statement execute function public.live_signal(%s)',
                   'zz_live_' || v_op, v_op, p_table, v_args);
  end loop;
end $$;

do $$
declare f text;
begin
  foreach f in array array['public.live_signal()', 'public.live_watch(regclass, text[])'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  revoke all on function public.live_topic_allowed(text) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.live_topic_allowed(text) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function public.live_topic_allowed(text) to authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function public.live_topic_allowed(text) to service_role; end if;
end $$;

-- ---------- Kanal-Recht: nur Lesen, nur die eigene Firma ----------
drop policy if exists allican_live_receive on realtime.messages;
create policy allican_live_receive on realtime.messages for select to authenticated
  using (realtime.messages.extension = 'broadcast' and public.live_topic_allowed((select realtime.topic())));

-- ---------- Angeschlossene Tabellen ----------
select public.live_watch('public.shift_handovers', 'uebergabe');
select public.live_watch('public.shift_handover_items', 'uebergabe');
select public.live_watch('public.notifications', 'benachrichtigungen');
select public.live_watch('public.sfm_points', 'shopfloor');
select public.live_watch('public.sfm_meetings', 'shopfloor');
select public.live_watch('public.measures', 'massnahmen');
