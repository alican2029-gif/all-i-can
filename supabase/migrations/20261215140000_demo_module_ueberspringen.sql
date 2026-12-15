-- =====================================================================================================
-- ALL I CAN · Phase E, E1-2: Demo-Befüllung überspringt ausgeschaltete Module · Supabase / PostgreSQL 15+. Wiederholbar.
-- Hintergrund (7a): Die Sperre aa_feature_guard (SQLSTATE AF001) lehnt NEUE Daten in Tabellen ausgeschalteter Module ab – auch für den
-- Betreiber. Die Demo-Befüllung brach deshalb bei Firmen mit ausgeschaltetem Modul ab. Jetzt prüft jeder Baustein, der in eine
-- gesperrte Tabelle schreibt, vorher feature_value(Firma, Modul) und wird bei ausgeschaltetem Modul übersprungen – ohne Umgehung der Sperre,
-- ohne Abbruch. Der Rückgabewert behält „skipped“ (true = es gab nichts zu tun) und nennt zusätzlich in „skipped_modules“ die ausgeschalteten
-- Module, die für diese Funktion eine Rolle spielen (Liste von Modul-Schlüsseln, leer = nichts übersprungen).
--   · demo_seed_suppliers  – Fehlerkosten und Einsparung (quality_costs)            → kosten
--   · demo_seed_ap5        – Schichtübergaben (shift_handovers, _items)             → uebergabe
--   · demo_seed_phase_a    – wartende Übergabe mit Erinnerung                       → uebergabe
--   · demo_seed_phase_b    – LPA-Checkliste (checklists, lpa_*) → checklisten, lpa; Team-Board → team; Lehrlingsplan → lehrlinge
--   · demo_seed_phase_c    – Workshop-Board, Quiz, Q&A, Puls-Checks (live_*)        → live
--   Ohne Sperrtabellen und daher unverändert: demo_seed (Artikelstamm), demo_seed_content (Fachbereiche).
-- Umsetzung: Die Funktionskörper (rund 800 Zeilen) bleiben unverändert. Die Migration holt die vorhandene Definition (pg_get_functiondef),
-- ersetzt genau die Bedingungen der Bausteine und den Rückgabewert und legt die Funktion neu an. Fehlt eine erwartete Stelle, bricht sie ab
-- (nichts halb geändert; der search_path darf fehlen). Ein zweiter Lauf ändert nichts. demo_seed_suppliers und demo_seed_ap5 bekommen den festen search_path
-- „public, pg_temp“ (CLAUDE.md, Abschnitt 3).
-- VORAUSSETZUNG: Migrationen bis auswahllisten_pakete (E1-1).
-- =====================================================================================================

create or replace function pg_temp.demo_patch(p_fn regprocedure, p_pairs text[], p_need text)
returns void language plpgsql set search_path = public, pg_temp as $f$
declare d text; i int;
begin
  d := pg_get_functiondef(p_fn);
  for i in 1 .. array_length(p_pairs, 1) by 2 loop
    -- jede erwartete Stelle muss vorhanden sein (alt = noch nicht angepasst, neu = schon angepasst); nur der search_path darf fehlen
    if position(p_pairs[i] in d) = 0 and position(p_pairs[i + 1] in d) = 0 and left(p_pairs[i], 5) <> ' SET ' then
      raise exception 'Demo-Funktion %: erwartete Stelle nicht gefunden (%)', p_fn, left(btrim(p_pairs[i]), 60);
    end if;
    d := replace(d, p_pairs[i], p_pairs[i + 1]);
  end loop;
  if position(p_need in d) = 0 or position('skipped_modules' in d) = 0 then raise exception 'Demo-Funktion % hat nicht die erwartete Form', p_fn; end if;
  execute d;
end $f$;

select pg_temp.demo_patch('public.demo_seed_suppliers(uuid)'::regprocedure, array[
    $o$  if not exists (select 1 from public.quality_costs where org_id = p_org) then$o$,
    $n$  if public.feature_value(p_org, 'kosten') and not exists (select 1 from public.quality_costs where org_id = p_org) then$n$,
    $o$  return v_out || jsonb_build_object('skipped', v_out = '{}'::jsonb);$o$,
    $n$  return v_out || jsonb_build_object('skipped', v_out = '{}'::jsonb,
    'skipped_modules', to_jsonb(array(select m from unnest(array['kosten']) m where not public.feature_value(p_org, m))));$n$,
    $o$ SET search_path TO 'public'
AS $o$,
    $n$ SET search_path TO 'public', 'pg_temp'
AS $n$],
  $m$feature_value$m$);

select pg_temp.demo_patch('public.demo_seed_ap5(uuid)'::regprocedure, array[
    $o$  if wp_p3 is not null and not exists (select 1 from public.shift_handovers where org_id = p_org) then$o$,
    $n$  if wp_p3 is not null and public.feature_value(p_org, 'uebergabe') and not exists (select 1 from public.shift_handovers where org_id = p_org) then$n$,
    $o$  return v_out || jsonb_build_object('skipped', v_out = '{}'::jsonb);$o$,
    $n$  return v_out || jsonb_build_object('skipped', v_out = '{}'::jsonb,
    'skipped_modules', to_jsonb(array(select m from unnest(array['uebergabe']) m where not public.feature_value(p_org, m))));$n$,
    $o$ SET search_path TO 'public'
AS $o$,
    $n$ SET search_path TO 'public', 'pg_temp'
AS $n$],
  $m$feature_value$m$);

select pg_temp.demo_patch('public.demo_seed_phase_a(uuid)'::regprocedure, array[
    $o$  if wp_m2 is not null and s2.shift_day is not null
$o$,
    $n$  if wp_m2 is not null and s2.shift_day is not null and public.feature_value(p_org, 'uebergabe')
$n$,
    $o$  return v_out || jsonb_build_object('skipped', v_out = '{}'::jsonb);$o$,
    $n$  return v_out || jsonb_build_object('skipped', v_out = '{}'::jsonb,
    'skipped_modules', to_jsonb(array(select m from unnest(array['uebergabe']) m where not public.feature_value(p_org, m))));$n$],
  $m$feature_value$m$);

select pg_temp.demo_patch('public.demo_seed_phase_b(uuid)'::regprocedure, array[
    $o$  if v_wp is not null and not exists (select 1 from public.checklists where org_id = p_org and kind = 'lpa') then$o$,
    $n$  if v_wp is not null and public.feature_value(p_org, 'checklisten') and public.feature_value(p_org, 'lpa') and not exists (select 1 from public.checklists where org_id = p_org and kind = 'lpa') then$n$,
    $o$  if v_team is not null and not exists (select 1 from public.team_posts where org_id = p_org) then$o$,
    $n$  if v_team is not null and public.feature_value(p_org, 'team') and not exists (select 1 from public.team_posts where org_id = p_org) then$n$,
    $o$  if v_team is not null and not exists (select 1 from public.apprenticeships where org_id = p_org) then$o$,
    $n$  if v_team is not null and public.feature_value(p_org, 'lehrlinge') and not exists (select 1 from public.apprenticeships where org_id = p_org) then$n$,
    $o$  return v_out || jsonb_build_object('skipped', v_out = '{}'::jsonb);$o$,
    $n$  return v_out || jsonb_build_object('skipped', v_out = '{}'::jsonb,
    'skipped_modules', to_jsonb(array(select m from unnest(array['checklisten', 'lpa', 'team', 'lehrlinge']) m where not public.feature_value(p_org, m))));$n$],
  $m$feature_value$m$);

select pg_temp.demo_patch('public.demo_seed_phase_c(uuid)'::regprocedure, array[
    $o$  if not exists (select 1 from public.live_sessions where org_id = p_org and title = $o$,
    $n$  if public.feature_value(p_org, 'live') and not exists (select 1 from public.live_sessions where org_id = p_org and title = $n$,
    $o$  return v_out || jsonb_build_object('skipped', v_out = '{}'::jsonb);$o$,
    $n$  return v_out || jsonb_build_object('skipped', v_out = '{}'::jsonb,
    'skipped_modules', to_jsonb(array(select m from unnest(array['live']) m where not public.feature_value(p_org, m))));$n$],
  $m$feature_value$m$);

do $$
declare f text;
begin
  foreach f in array array['public.demo_seed_suppliers(uuid)', 'public.demo_seed_ap5(uuid)', 'public.demo_seed_phase_a(uuid)', 'public.demo_seed_phase_b(uuid)', 'public.demo_seed_phase_c(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
