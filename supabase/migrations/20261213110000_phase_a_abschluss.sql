-- =====================================================================================================
-- ALL I CAN · Abschluss Phase A (5l): Demo-Daten Erinnerung bei offener Übernahme · Supabase / PostgreSQL 15+
-- Läuft nach videos (5k) und der Härtung. Wiederholbar.
--   · demo_seed_phase_a(org): ergänzt die Demo-Firma der fiktiven Muster Fertigung GmbH – nur durch den Betreiber,
--     je Teil nur, solange die Firma dort keine Daten hat (erneuter Aufruf ändert nichts Vorhandenes):
--       eine seit Stunden nicht übernommene Schichtübergabe (Montage Linie 2, vorletzte Schicht) – daraus entsteht über
--       notify_due_handovers die Erinnerung in der Glocke (Eintrag auch im Audit-Trail der Übergabe),
--       eine Info-Nachricht „So funktioniert die Glocke“ für alle Empfänger der Übergabe-Erinnerungen.
--     Demo-Benachrichtigungen werden nie per Mail versendet (mail_status 'aus'), auch wenn n8n später läuft.
--     Videos und Tablet-Konten gehören nicht in die Demo-Daten: Video-Dateien liegen im Bucket und sind nicht aus SQL
--     erzeugbar, Tablets brauchen ein Konto im Anmeldedienst, Start-PINs werden nur einmal angezeigt.
--   · Die Betreiber-Route ruft die Funktion nach demo_seed_ap5 auf.
-- =====================================================================================================

create or replace function public.demo_seed_phase_a(p_org uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_by constant text := 'Demo-Daten';
  v_host uuid; v_out jsonb := '{}'; v_p text; n int; h uuid; u uuid; wp_m2 uuid; s2 record;
  v_claims text := current_setting('request.jwt.claims', true);
  v_sub text := current_setting('request.jwt.claim.sub', true);
  v_role text := current_setting('request.jwt.claim.role', true);
begin
  if not public.is_operator() then raise exception 'Demo-Daten spielt nur der Betreiber ein' using errcode = '42501'; end if;
  if not exists (select 1 from public.org_settings where org_id = p_org and setup_at is not null) then raise exception 'Firma zuerst einrichten (org_setup)'; end if;
  select m.user_id into v_host from public.memberships m join public.organizations o on o.id = m.org_id and o.active
   where m.org_id = p_org and m.level = 'host' and m.active limit 1;
  if v_host is null then raise exception 'Firma hat keinen aktiven Host'; end if;
  perform pg_advisory_xact_lock(hashtext('demo_seed:' || p_org::text));

  perform set_config('request.jwt.claims', jsonb_build_object('role', 'service_role', 'sub', v_host)::text, true);
  if coalesce(v_sub, '') <> '' then perform set_config('request.jwt.claim.sub', v_host::text, true); end if;
  if coalesce(v_role, '') <> '' then perform set_config('request.jwt.claim.role', 'service_role', true); end if;
  perform set_config('allican.setup_org', p_org::text, true);
  perform set_config('allican.actor', v_by, true);

  -- ---------- 5j: Übergabe wartet seit Stunden → Erinnerung in der Glocke ----------
  select id into wp_m2 from public.workplaces where org_id = p_org and active and name = 'Montage Linie 2';
  select * into s2 from public.org_shift_at(p_org, now() - interval '16 hours');
  if wp_m2 is not null and s2.shift_day is not null
     and not exists (select 1 from public.shift_handovers where org_id = p_org and workplace_id = wp_m2 and shift_day = s2.shift_day and shift_code = s2.code)
     and not exists (select 1 from public.notifications where org_id = p_org and kind = 'uebergabe_offen') then
    v_p := public.qual_begin();
    insert into public.shift_handovers (org_id, scope, workplace_id, scope_name, shift_day, shift_code, shift_name)
      values (p_org, 'arbeitsplatz', wp_m2, 'Montage Linie 2', s2.shift_day, s2.code, s2.name) returning id into h;
    insert into public.shift_handover_items (org_id, handover_id, kind, text, open, created_at) values
      (p_org, h, 'material', 'Etikettendrucker meldet Papierende – neue Rolle liegt im Schrank neben der Linie', true, now() - interval '9 hours'),
      (p_org, h, 'info', '2 400 Gehäuse montiert, Drehmomentprüfung jede Stunde i.O.', false, now() - interval '8 hours');
    update public.shift_handovers set status = 'uebergeben', traffic = 'gelb', summary = 'Etiketten fast leer, sonst ohne Auffälligkeiten',
           handed_by = 'T. Probe', handed_at = now() - interval '7 hours 30 minutes' where id = h;
    perform public.qual_end(v_p);
    n := public.notify_due_handovers(p_org);
    v_out := v_out || jsonb_build_object('uebergabe_wartet', 1, 'erinnerungen', n);
  end if;

  -- ---------- Info-Nachricht für die Empfänger der Übergabe-Erinnerungen ----------
  if not exists (select 1 from public.notifications where org_id = p_org and dedupe_key = 'demo:phase_a:glocke') then
    n := 0;
    for u in select public.notify_handover_recipients(p_org) loop
      if public.notify_push(p_org, u, 'info', 'So funktioniert die Glocke',
           'Hier erscheinen Erinnerungen, z. B. wenn eine Schichtübergabe nicht übernommen wurde. Die Frist stellt die Administration unter Verwaltung → Benachrichtigungen ein.',
           '/start', '', '', 'demo:phase_a:glocke') then n := n + 1; end if;
    end loop;
    if n > 0 then v_out := v_out || jsonb_build_object('info', n); end if;
  end if;

  -- Demo-Benachrichtigungen werden nie per Mail versendet
  v_p := public.qual_begin();
  update public.notifications set mail_status = 'aus'
   where org_id = p_org and mail_status = 'offen' and (dedupe_key like 'demo:%' or (ref_type = 'uebergabe' and ref_id = h::text));
  perform public.qual_end(v_p);

  perform set_config('allican.setup_org', '', true);
  perform set_config('allican.actor', '', true);
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  if coalesce(v_sub, '') <> '' then perform set_config('request.jwt.claim.sub', v_sub, true); end if;
  if coalesce(v_role, '') <> '' then perform set_config('request.jwt.claim.role', v_role, true); end if;
  return v_out || jsonb_build_object('skipped', v_out = '{}'::jsonb);
end $$;

do $$ begin
  revoke all on function public.demo_seed_phase_a(uuid) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.demo_seed_phase_a(uuid) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on function public.demo_seed_phase_a(uuid) from authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function public.demo_seed_phase_a(uuid) to service_role; end if;
end $$;
