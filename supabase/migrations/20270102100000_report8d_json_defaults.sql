-- =====================================================================================================
-- ALL I CAN · 8D-Report: fehlende JSON-Unterfelder beim Anlegen mit Standardwerten auffüllen. Wiederholbar.
--
-- Anlass: Testlauf Staging 02.01.2027. Der Demo-8D wurde mit is_not = {was}, d7_checks = {} und decision = {goal} angelegt,
-- die App las is_not.wo.is bzw. d7_checks.fmea.state und stürzte ab. Die App füllt seither fehlende Schlüssel selbst auf
-- (src/lib/reportNormalize.ts); diese Migration sorgt dafür, dass neue Zeilen (auch aus Demo-Seed und Importen) vollständig
-- gespeichert werden. Bestehende Zeilen bleiben unverändert (kein Eingriff ohne Audit-Eintrag).
-- Wann: bei INSERT und bei jedem UPDATE, das eines der drei Felder setzt (auch Teil-Updates bleiben so vollständig). Statuswechsel,
-- Freigabe und Lieferanten-Zuordnung setzen diese Felder nicht und lösen nichts aus: freigegebene Reports bleiben unverändert.
-- Die Ergänzung läuft vor dem Audit-Trigger und steht damit im selben Audit-Eintrag wie die Änderung selbst.
-- effort ist absichtlich nicht dabei: eine Liste ohne Pflicht-Unterfelder, die Tabelle erzwingt bereits „not null“ und Typ Liste.
-- =====================================================================================================
create or replace function public.report_json_fill(p_is_not jsonb, p_d7 jsonb, p_decision jsonb,
  out is_not jsonb, out d7_checks jsonb, out decision jsonb)
language plpgsql immutable set search_path = public, pg_temp as $$
declare
  k text;
  dec jsonb := case when jsonb_typeof(p_decision) = 'object' then p_decision else '{}'::jsonb end;
begin
  is_not := case when jsonb_typeof(p_is_not) = 'object' then p_is_not else '{}'::jsonb end;
  foreach k in array array['was', 'wo', 'wann', 'wieviel'] loop
    is_not := jsonb_set(is_not, array[k],
      jsonb_build_object('is', '', 'not', '', 'diff', '', 'change', '') || case when jsonb_typeof(is_not -> k) = 'object' then jsonb_strip_nulls(is_not -> k) else '{}'::jsonb end);
  end loop;
  d7_checks := case when jsonb_typeof(p_d7) = 'object' then p_d7 else '{}'::jsonb end;
  foreach k in array array['fmea', 'prozess', 'fehlermatrix', 'pruef', 'transfer'] loop
    d7_checks := jsonb_set(d7_checks, array[k],
      jsonb_build_object('state', 'offen', 'note', '', 'owner', '') || case when jsonb_typeof(d7_checks -> k) = 'object' then jsonb_strip_nulls(d7_checks -> k) else '{}'::jsonb end);
  end loop;
  -- falsche Typen (null, Text statt Liste) nicht übernehmen, dann greift der Standardwert
  if jsonb_typeof(dec -> 'goal') is distinct from 'string' then dec := dec - 'goal'; end if;
  foreach k in array array['variants', 'must', 'soll'] loop
    if jsonb_typeof(dec -> k) is distinct from 'array' then dec := dec - k; end if;
  end loop;
  decision := jsonb_build_object(
    'goal', '', 'variants', jsonb_build_array('Variante 1', 'Variante 2', 'Variante 3'),
    'must', jsonb_build_array(jsonb_build_object('text', '', 'ok', jsonb_build_array(null, null, null)), jsonb_build_object('text', '', 'ok', jsonb_build_array(null, null, null)), jsonb_build_object('text', '', 'ok', jsonb_build_array(null, null, null))),
    'soll', jsonb_build_array(
      jsonb_build_object('text', '', 'weight', 5, 'scores', jsonb_build_array(0, 0, 0)), jsonb_build_object('text', '', 'weight', 5, 'scores', jsonb_build_array(0, 0, 0)),
      jsonb_build_object('text', '', 'weight', 5, 'scores', jsonb_build_array(0, 0, 0)), jsonb_build_object('text', '', 'weight', 5, 'scores', jsonb_build_array(0, 0, 0)))
  ) || dec;
end $$;

create or replace function public.reports_8d_json_defaults() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare f record;
begin
  select * into f from public.report_json_fill(new.is_not, new.d7_checks, new.decision);
  new.is_not := f.is_not; new.d7_checks := f.d7_checks; new.decision := f.decision;
  return new;
end $$;

drop trigger if exists ad_json_defaults on public.reports_8d;
create trigger ad_json_defaults before insert or update of is_not, d7_checks, decision on public.reports_8d
  for each row execute function public.reports_8d_json_defaults();

-- Nur interne Nutzung: kein Aufruf durch PUBLIC, anon oder authenticated (Aufrufer ist der Trigger, SECURITY DEFINER)
revoke execute on function public.report_json_fill(jsonb, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.reports_8d_json_defaults() from public, anon, authenticated;
