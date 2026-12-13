-- =====================================================================================================
-- ALL I CAN · Abschluss Phase B (B12): Demo-Daten · Supabase / PostgreSQL 15+
-- Läuft nach lehrlingsplan (B10). Wiederholbar.
--   · demo_seed_phase_b(org): ergänzt die Demo-Firma der fiktiven Muster Fertigung GmbH – nur durch den Betreiber,
--     je Teil nur, solange die Firma dort keine Daten hat (Schulungstermin: solange heute und morgen keiner geplant ist):
--       LPA-Checkliste (freigegeben) mit Plan und einem Durchgang, ein Schulungstermin mit Erinnerung in der Glocke,
--       ein abgeschlossenes Kleinprojekt mit Abschluss-Feedback, drei Team-Board-Beiträge (nur Teams) und ein
--       Lehrverhältnis mit Meilensteinen und Gespräch (Ausbildungsperson: der Host).
--     Demo-Benachrichtigungen werden nie per Mail versendet. Unterschriften und NFC-Tags gehören nicht in die Demo-Daten
--     (brauchen Menschen bzw. Hardware); Turtle-Ansicht und Regelkarten entstehen aus den vorhandenen Daten.
--   · Die Betreiber-Route ruft die Funktion nach demo_seed_phase_a auf.
-- =====================================================================================================

create or replace function public.demo_seed_phase_b(p_org uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_by constant text := 'Demo-Daten';
  v_host uuid; v_today date; v_out jsonb := '{}'; v_p text; n int;
  v_wp uuid; v_team text; v_team2 text; v_cl uuid; v_run uuid; v_pj uuid; v_skill uuid; v_emp uuid; v_appr uuid; v_ms uuid; v_start timestamp;
  v_parts uuid[];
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
  v_today := public.org_today(p_org);
  select id, team into v_wp, v_team from public.workplaces where org_id = p_org and active order by (name = 'Montage Linie 2') desc, name limit 1;
  select team into v_team2 from public.employees where org_id = p_org and active and team <> v_team order by team limit 1;

  -- ---------- B1–B3: LPA-Checkliste, Plan, ein Durchgang ----------
  if v_wp is not null and not exists (select 1 from public.checklists where org_id = p_org and kind = 'lpa') then
    insert into public.checklists (org_id, nr, kind, title, description, est_minutes, draft_items)
    values (p_org, 'CL-' || lpad(public.next_number(p_org, 'checklist', 0)::text, 3, '0'), 'lpa', 'Schichtbeginn an der Montagelinie', 'Kurzer Rundgang je Schicht', 10,
      (select jsonb_agg(jsonb_build_object('id', x.id, 'text', x.t, 'hint', '', 'type', 'ok_nok', 'unit', '', 'min', null, 'max', null, 'layers', x.l::jsonb, 'picto', '', 'critical', false, 'photoOnNok', false))
         from (values ('p1', 'Liegt die gültige Prüfkarte am Arbeitsplatz?', '[1,2]'), ('p2', 'Sind die Prüfmittel gekennzeichnet und in der Frist?', '[1,2]'),
                      ('p3', 'Ist der Arbeitsplatz nach 5S in Ordnung?', '[1]'), ('p4', 'Sind offene Punkte aus der Übergabe bekannt?', '[1,2]')) x(id, t, l)))
    returning id into v_cl;
    perform public.checklist_release(v_cl, '');
    perform public.lpa_plan_create(v_cl, v_wp, 1, 'tag', 1, 'Teamleitung', v_today - 14);
    perform public.lpa_plan_create(v_cl, v_wp, 2, 'woche', 1, 'Meister', v_today - 14);
    select id into v_run from public.lpa_start(v_cl, v_wp, 1);
    perform public.lpa_answer(v_run, 'p1', 'ok');
    perform public.lpa_answer(v_run, 'p2', 'ok');
    perform public.lpa_answer(v_run, 'p3', 'nok', '', 'Leere Kartons im Gang, sofort weggeräumt', null, true);
    perform public.lpa_answer(v_run, 'p4', 'ok');
    perform public.lpa_finish(v_run);
    v_out := v_out || jsonb_build_object('lpa', 1);
  end if;

  -- ---------- B5: Schulungstermin in den nächsten 24 Stunden → Erinnerung in der Glocke ----------
  select id into v_skill from public.skills where org_id = p_org and active order by (name = 'Drehmomentschrauber bedienen') desc, name limit 1;
  select array_agg(x.id) into v_parts from (select id from public.employees where org_id = p_org and active order by last_name limit 2) x;
  if v_skill is not null and v_parts is not null and not exists (select 1 from public.training_sessions where org_id = p_org and status = 'geplant' and date between v_today and v_today + 1) then
    v_start := date_trunc('hour', (now() + interval '21 hours') at time zone public.org_timezone(p_org));
    insert into public.training_sessions (org_id, skill_id, date, time, duration_min, location, trainer, participants, created_by)
    values (p_org, v_skill, v_start::date, v_start::time, 60, 'Schulungsecke Halle 1', 'G. Muster', v_parts, v_by);
    n := public.notify_due_trainings(p_org);
    v_out := v_out || jsonb_build_object('schulungstermin', 1, 'erinnerungen', n);
  end if;

  -- ---------- B7: abgeschlossenes Kleinprojekt mit Feedback ----------
  if not exists (select 1 from public.closure_feedback where org_id = p_org) then
    insert into public.projects (org_id, cls, type, title, reason, goal, sponsor, lead, start_date, end_date, created_by)
    values (p_org, 'B', 'prozess', 'Materialregal an der Montage neu ordnen', 'Lange Suchwege beim Schichtbeginn', 'Jedes Teil hat einen festen Platz',
            'G. Muster', 'P. Leiter', v_today - 60, v_today - 5, v_by) returning id into v_pj;
    v_p := public.qual_begin();
    update public.projects set status = 'abgeschlossen' where id = v_pj;
    perform public.qual_end(v_p);
    perform public.closure_feedback_submit('projekt', v_pj, 5, 4, 4, 4, 'Beschriftung gemeinsam mit dem Team festgelegt', 'Früher mit der Nachbarschicht abstimmen');
    v_out := v_out || jsonb_build_object('feedback', 1);
  end if;

  -- ---------- B9: Team-Board (nur Teams) ----------
  if v_team is not null and not exists (select 1 from public.team_posts where org_id = p_org) then
    perform public.team_post_publish(p_org, 'kvp', 'Materialregal neu geordnet', 'Jedes Teil hat jetzt einen festen Platz, die Suchzeit am Schichtbeginn sinkt spürbar.', v_team, v_today - 5);
    perform public.team_post_publish(p_org, 'erfolg', 'Vier Wochen ohne Reklamation', 'Starke Leistung bei hoher Auslastung.', coalesce(v_team2, v_team), v_today - 2);
    perform public.team_post_publish(p_org, 'dank', 'Danke für die Hilfe beim Schichtwechsel', 'Die Übergabe lief trotz Ausfall reibungslos.', v_team, v_today);
    v_out := v_out || jsonb_build_object('teamboard', 3);
  end if;

  -- ---------- B10: Lehrverhältnis mit Meilensteinen und Gespräch ----------
  if v_team is not null and not exists (select 1 from public.apprenticeships where org_id = p_org) then
    select id into v_emp from public.employees where org_id = p_org and personal_nr = '2190';
    if v_emp is null then
      v_emp := public.employee_save(p_org, jsonb_build_object('id', gen_random_uuid(), 'firstName', 'Lea', 'lastName', 'Lernfeld', 'personalNr', '2190', 'team', v_team, 'position', 'Lehrling', 'startDate', (v_today - 100)::text), '{}'::jsonb);
    end if;
    select id into v_appr from public.apprentice_create(p_org, v_emp, 'Metalltechnik', v_today - 100, v_today + 1180, v_host);
    select id into v_ms from public.apprentice_milestone_add(v_appr, 1, 'Sicherheitsregeln an der Linie kennen', v_today - 10);
    perform public.apprentice_milestone_set(v_ms, 'erfuellt');
    perform public.apprentice_milestone_add(v_appr, 1, 'Drehmomentschrauber sicher bedienen', v_today + 20, v_skill);
    perform public.apprentice_milestone_add(v_appr, 1, 'Einfache Zeichnungen lesen', v_today + 200);
    perform public.apprentice_feedback_add(v_appr, v_today - 8, 'Arbeitet sorgfältig und fragt nach.', 'Prüfschritte selbstständig nach Prüfkarte durchführen.');
    v_out := v_out || jsonb_build_object('lehrling', 1);
  end if;

  -- Demo-Benachrichtigungen werden nie per Mail versendet
  v_p := public.qual_begin();
  update public.notifications set mail_status = 'aus' where org_id = p_org and mail_status = 'offen' and created_at >= transaction_timestamp();
  perform public.qual_end(v_p);

  perform set_config('allican.setup_org', '', true);
  perform set_config('allican.actor', '', true);
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  if coalesce(v_sub, '') <> '' then perform set_config('request.jwt.claim.sub', v_sub, true); end if;
  if coalesce(v_role, '') <> '' then perform set_config('request.jwt.claim.role', v_role, true); end if;
  return v_out || jsonb_build_object('skipped', v_out = '{}'::jsonb);
end $$;

do $$ begin
  revoke all on function public.demo_seed_phase_b(uuid) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.demo_seed_phase_b(uuid) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on function public.demo_seed_phase_b(uuid) from authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function public.demo_seed_phase_b(uuid) to service_role; end if;
end $$;
