-- AP „Puls-Verlauf in der Managementbewertung“ (Phase C, vor 4f)
--   · review_pulse_history(p_org): ausgewertete Puls-Check-Runden als reine Zähl- und Mittelwerte (aus live_pulse_results).
--   · Rechte wie die Managementbewertung selbst (Stufe „Lesen“ aufwärts, Bereich „managementbewertung“, nie Tablet), nicht wie die Live-Moderation.
--   · Keine Namen (auch nicht, wer die Runde beendet hat), keine Teilnehmenden, keine Einzelantworten – die gibt es in der Datenbank nicht.
--   · Zahlenwerte stehen nur bei Fragen mit n >= 3; kleinere Runden und Fragen kommen mit Markierung ohne Werte.
-- Idempotent. Nur lesend: keine neue Tabelle.

create or replace function public.review_pulse_history(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (public.can_read_risks(p_org) and public.area_allowed(p_org, 'managementbewertung') and not public.is_device(p_org)) then
    raise exception 'Keine Berechtigung für die Managementbewertung' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('sessionId', s.id, 'nr', s.nr, 'title', s.title, 'closedAt', p.closed_at,
             'deptCode', p.dept_code, 'department', p.dept_name, 'participants', p.participants, 'comparable', p.participants >= 3,
             'results', public.live_pulse_results_json(s.id)) order by p.closed_at desc, s.nr desc)
      from (select * from public.live_pulses where org_id = p_org and closed_at is not null order by closed_at desc limit 300) p
      join public.live_sessions s on s.id = p.session_id), '[]'::jsonb);
end $$;

do $$
declare f text := 'public.review_pulse_history(uuid)';
begin
  execute format('revoke all on function %s from public', f);
  if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
end $$;
