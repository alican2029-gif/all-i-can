-- =====================================================================================================
-- ALL I CAN · Termin- und Unterweisungs-Erinnerungen (Phase B5) · Supabase / PostgreSQL 15+
-- Löst den alten Weg /api/notify-training (Resend/Twilio) ab: alles läuft über notify_push (Glocke) und /api/notify (n8n, eigener SMTP).
--   · Termin: Schulung beginnt in den nächsten 24 Stunden (Zeitzone der Firma) → Teilnehmende mit eigenem Konto und Verantwortliche.
--   · Unterweisung: Pflicht-Qualifikation läuft in ≤ 30 Tagen ab und es ist kein Termin geplant → Person mit eigenem Konto und Verantwortliche.
--   · Verantwortliche: aktive Personen-Konten ab „Bearbeiten & Freigeben“ mit Bereich Schulungen.
--   · Mitarbeitende ohne Konto bekommen keine eigene Nachricht; die Verantwortlichen sehen ihre Namen.
--   · Anlass erledigt (Termin vorbei/abgesagt, neuer Nachweis, Termin geplant, Austritt) → resolved, offene Mail entfällt.
-- Keine SMS. Die Tabelle training_notifications (altes Versand-Protokoll) bleibt erhalten. Wiederholbar.
-- =====================================================================================================

create or replace function public.notify_training_recipients(p_org uuid) returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select m.user_id
    from public.memberships m
    join public.organizations o on o.id = m.org_id and o.active
    join public.app_areas a on a.key = 'schulungen'
   where m.org_id = p_org and m.active and coalesce(m.kind, 'person') = 'person'
     and m.level = any (a.levels) and m.level in ('host', 'admin', 'freigabe')
     and (m.areas is null or a.ignores_restriction or a.key = any (m.areas) or (a.implied_by is not null and a.implied_by = any (m.areas)))
$$;

-- Konto einer mitarbeitenden Person samt Sprungziel (leer, wenn das Konto den Bereich Schulungen nicht öffnen darf)
create or replace function public.notify_training_account(p_org uuid, p_employee uuid) returns table (user_id uuid, link text)
language sql stable security definer set search_path = public, pg_temp as $$
  select m.user_id, case when m.level = any (a.levels) and (m.areas is null or a.ignores_restriction or a.key = any (m.areas)
                              or (a.implied_by is not null and a.implied_by = any (m.areas))) then '/schulungen' else '' end
    from public.memberships m join public.app_areas a on a.key = 'schulungen'
   where m.org_id = p_org and m.employee_id = p_employee and m.active and coalesce(m.kind, 'person') = 'person'
$$;

create or replace function public.notify_due_trainings(p_org uuid) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_tz text; v_today date; s record; x record; a record; u uuid; v_p text; v_n int := 0; v_new int; v_names text[]; v_title text; v_body text; v_when text;
begin
  if not (public.is_member(p_org) or public.is_operator()) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  v_tz := coalesce(public.org_timezone(p_org), 'Europe/Vienna');
  v_today := public.org_today(p_org);

  -- 1. Erledigte Anlässe schließen
  v_p := public.qual_begin();
  update public.notifications n set resolved_at = now(), mail_status = case when n.mail_status = 'offen' then 'entfallen' else n.mail_status end
   where n.org_id = p_org and n.resolved_at is null
     and ((n.ref_type = 'schulung_termin' and not exists (
             select 1 from public.training_sessions t where t.org_id = p_org and t.id::text = n.ref_id and t.status = 'geplant' and (t.date + t.time) at time zone v_tz > now()))
       or (n.ref_type = 'unterweisung' and not exists (
             select 1 from public.training_matrix m where m.org_id = p_org and m.record_id::text = n.ref_id and m.required and m.ampel <> 'gruen'
               and not exists (select 1 from public.training_sessions t where t.org_id = p_org and t.status = 'geplant' and t.skill_id = m.skill_id
                               and m.employee_id = any (t.participants) and t.date >= v_today))));
  perform public.qual_end(v_p);

  -- 2. Termine in den nächsten 24 Stunden
  for s in
    select t.*, k.name as skill from public.training_sessions t join public.skills k on k.id = t.skill_id
     where t.org_id = p_org and t.status = 'geplant' and (t.date + t.time) at time zone v_tz > now() and (t.date + t.time) at time zone v_tz <= now() + interval '24 hours'
     order by t.date, t.time
  loop
    v_new := 0; v_names := array[]::text[];
    v_title := 'Schulung: ' || left(s.skill, 90);
    v_when := to_char(s.date, 'DD.MM.YYYY') || ' um ' || to_char(s.time, 'HH24:MI') || ' Uhr' || coalesce(', ' || nullif(s.location, ''), '') || coalesce(' · Trainer: ' || nullif(s.trainer, ''), '');
    -- zuerst die Teilnehmenden mit eigenem Konto (wer auch verantwortlich ist, bekommt nur diese eine Nachricht)
    for x in select e.id, e.first_name || ' ' || e.last_name as name from public.employees e where e.org_id = p_org and e.id = any (s.participants) and e.active order by 2 loop
      v_names := v_names || x.name;
      for a in select * from public.notify_training_account(p_org, x.id) loop
        if public.notify_push(p_org, a.user_id, 'termin', v_title, 'Du bist eingeplant: ' || v_when, a.link, 'schulung_termin', s.id::text, 'termin:' || s.id) then v_new := v_new + 1; end if;
      end loop;
    end loop;
    if cardinality(v_names) = 0 then continue; end if;
    v_body := v_when || ' · Teilnehmende: ' || array_to_string(v_names, ', ');
    for u in select public.notify_training_recipients(p_org) loop
      if public.notify_push(p_org, u, 'termin', v_title, v_body, '/schulungen', 'schulung_termin', s.id::text, 'termin:' || s.id) then v_new := v_new + 1; end if;
    end loop;
    if v_new > 0 then
      perform public.audit_append(p_org, null, 'schulung', s.id::text, s.skill, 'update', jsonb_build_object('_t', 'notifications', 'anlass', 'termin', 'anzahl', v_new),
        'Erinnerung: Schulung am ' || to_char(s.date, 'DD.MM.YYYY') || ' um ' || to_char(s.time, 'HH24:MI') || ' – ' || v_new || ' benachrichtigt');
    end if;
    v_n := v_n + v_new;
  end loop;

  -- 3. Ablaufende Pflicht-Qualifikationen ohne geplanten Termin
  for s in
    select m.record_id, m.employee_id, m.valid_until, k.name as skill, e.first_name || ' ' || e.last_name as name
      from public.training_matrix m
      join public.employees e on e.id = m.employee_id
      join public.skills k on k.id = m.skill_id
     where m.org_id = p_org and m.required and m.ampel = 'gelb'
       and not exists (select 1 from public.training_sessions t where t.org_id = p_org and t.status = 'geplant' and t.skill_id = m.skill_id
                       and m.employee_id = any (t.participants) and t.date >= v_today)
     order by m.valid_until, name
  loop
    v_new := 0;
    for a in select * from public.notify_training_account(p_org, s.employee_id) loop
      if public.notify_push(p_org, a.user_id, 'unterweisung', 'Nachschulung: ' || left(s.skill, 90),
           'Deine Qualifikation läuft am ' || to_char(s.valid_until, 'DD.MM.YYYY') || ' ab. Bitte Termin vereinbaren.', a.link, 'unterweisung', s.record_id::text, 'unterweisung:' || s.record_id) then
        v_new := v_new + 1;
      end if;
    end loop;
    for u in select public.notify_training_recipients(p_org) loop
      if public.notify_push(p_org, u, 'unterweisung', left('Nachschulung fällig: ' || s.name || ' – ' || s.skill, 120),
           'Läuft am ' || to_char(s.valid_until, 'DD.MM.YYYY') || ' ab, noch kein Termin geplant.', '/schulungen', 'unterweisung', s.record_id::text, 'unterweisung:' || s.record_id) then
        v_new := v_new + 1;
      end if;
    end loop;
    if v_new > 0 then
      perform public.audit_append(p_org, null, 'schulung', s.employee_id::text, s.name, 'update', jsonb_build_object('_t', 'notifications', 'anlass', 'unterweisung', 'anzahl', v_new),
        'Erinnerung: „' || s.skill || '“ läuft am ' || to_char(s.valid_until, 'DD.MM.YYYY') || ' ab – ' || v_new || ' benachrichtigt');
    end if;
    v_n := v_n + v_new;
  end loop;
  return v_n;
end $$;

-- Server-Lauf (n8n über /api/notify): Übergaben und Schulungen aller aktiven Firmen
create or replace function public.notify_run() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare o record; v_n int := 0;
begin
  if not public.is_operator() then raise exception 'Nur für den Server-Lauf' using errcode = '42501'; end if;
  for o in select id from public.organizations where active loop
    v_n := v_n + public.notify_due_handovers(o.id) + public.notify_due_trainings(o.id);
  end loop;
  return jsonb_build_object('neu', v_n);
end $$;

-- Alter Versandweg (Resend/Twilio) entfällt
drop function if exists public.training_due_notifications();
drop function if exists public.training_mark_notified(text, text);

do $$
declare f text;
begin
  foreach f in array array['public.notify_training_recipients(uuid)', 'public.notify_training_account(uuid, uuid)', 'public.notify_due_trainings(uuid)', 'public.notify_run()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function public.notify_due_trainings(uuid) to authenticated; end if;
end $$;
