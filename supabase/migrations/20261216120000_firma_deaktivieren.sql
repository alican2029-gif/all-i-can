-- 7d-1: Firma deaktivieren (nie löschen). Nur der Betreiber, Anmeldung und Zugriff der Firma sind gesperrt, alle Daten bleiben.
--   · organizations.active gab es seit dem Kern (org_level/is_member/can_*/area_allowed/my_orgs, Live-Gäste, Läufe prüfen es). Neu: Zeitstempel und Grund
--     (deactivated_at/deactivated_reason), CHECK „active ⇔ beide leer; inaktiv ⇔ Zeitstempel + Grund ≥ 10 Zeichen“.
--   · RPC org_deactivate(org, grund) / org_reactivate(org, grund): nur Betreiber (is_operator: service_role oder postgres), nie authenticated/anon.
--     Reaktivieren setzt Zeitstempel und Grund auf NULL zurück (die Historie steht im Audit-Trail) und verlangt ebenfalls einen Grund.
--   · Der Status ändert sich NUR über diese Funktionen (Guard über transaktionslokalen Schalter allican.org_status_run = txid_current()).
--   · Audit: genau EIN Eintrag je Statuswechsel (Entität „org“, Aktion „status“, Grund, active/Zeitstempel alt → neu). Der allgemeine Trigger
--     audit_row bleibt für alle anderen Änderungen der Firma, schweigt aber beim Statuswechsel (WHEN-Bedingung).
--   · my_blocked_orgs(): für die Oberfläche – stillgelegte Firmen, in denen die Person aktives Mitglied ist (Name + Datum, nie der Grund).
--   · device_pair_claim: Kopplungscode einer stillgelegten Firma wird nicht mehr eingelöst (Lücke: Funktion prüfte die Firma nicht).
-- Wiederholbar.

-- ---------- 1. Spalten, Altbestand, Prüfung ----------
alter table public.organizations add column if not exists deactivated_at timestamptz;
alter table public.organizations add column if not exists deactivated_reason text;

-- Altbestand (vor 7d deaktivierte Firmen) bekommt Zeitstempel und einen Vermerk; der Statuswechsel-Trigger ist hier noch nicht da/aktiv
do $$ begin
  perform set_config('allican.org_status_run', txid_current()::text, true);
  update public.organizations set deactivated_at = coalesce(deactivated_at, updated_at, now()),
         deactivated_reason = case when char_length(btrim(coalesce(deactivated_reason, ''))) >= 10 then deactivated_reason
                                   else 'Vor Einführung der Firmen-Stilllegung deaktiviert (Bestand)' end
   where not active and (deactivated_at is null or char_length(btrim(coalesce(deactivated_reason, ''))) < 10);
  update public.organizations set deactivated_at = null, deactivated_reason = null
   where active and (deactivated_at is not null or deactivated_reason is not null);
  perform set_config('allican.org_status_run', '', true);
end $$;

alter table public.organizations drop constraint if exists organizations_status_check;
alter table public.organizations add constraint organizations_status_check check (
  (active and deactivated_at is null and deactivated_reason is null)
  or (not active and deactivated_at is not null and char_length(btrim(coalesce(deactivated_reason, ''))) >= 10 and char_length(deactivated_reason) <= 500));

-- ---------- 2. Guard: Status nur über die Funktionen ----------
create or replace function public.organizations_status_guard() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if (new.active is distinct from old.active or new.deactivated_at is distinct from old.deactivated_at or new.deactivated_reason is distinct from old.deactivated_reason)
     and coalesce(current_setting('allican.org_status_run', true), '') <> txid_current()::text then
    raise exception 'Der Status einer Firma ändert sich nur über org_deactivate/org_reactivate (Betreiber)' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists organizations_status_guard on public.organizations;
create trigger organizations_status_guard before update on public.organizations for each row execute function public.organizations_status_guard();

-- ---------- 3. Audit: ein sauberer Eintrag je Statuswechsel ----------
create or replace function public.organizations_status_audit() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_reason text := coalesce(current_setting('allican.org_reason', true), '');
begin
  perform public.audit_append(new.id, null, 'org', new.id::text, new.name, 'status',
    jsonb_build_object('active', jsonb_build_object('old', old.active, 'new', new.active),
                       'deactivated_at', jsonb_build_object('old', old.deactivated_at, 'new', new.deactivated_at),
                       'reason', jsonb_build_object('old', old.deactivated_reason, 'new', new.deactivated_reason, 'given', v_reason)),
    case when new.active then 'Firma wieder aktiviert: ' else 'Firma deaktiviert: ' end || v_reason);
  return new;
end $$;
drop trigger if exists organizations_status_audit on public.organizations;
create trigger organizations_status_audit after update on public.organizations for each row
  when (old.active is distinct from new.active) execute function public.organizations_status_audit();

drop trigger if exists organizations_audit on public.organizations;
create trigger organizations_audit after insert on public.organizations for each row execute function public.audit_row('org', 'name');
drop trigger if exists organizations_audit_upd on public.organizations;
create trigger organizations_audit_upd after update on public.organizations for each row
  when (old.active is not distinct from new.active) execute function public.audit_row('org', 'name');

-- ---------- 4. Betreiber-Funktionen ----------
create or replace function public.org_deactivate(p_org uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not public.is_operator() then raise exception 'Nur für den Betreiber' using errcode = '42501'; end if;
  if char_length(v_reason) < 10 or char_length(v_reason) > 500 then raise exception 'Grund: 10 bis 500 Zeichen' using errcode = '22023'; end if;
  perform 1 from public.organizations where id = p_org for update;
  if not found then raise exception 'Firma nicht gefunden' using errcode = '22023'; end if;
  if not exists (select 1 from public.organizations where id = p_org and active) then raise exception 'Firma ist bereits deaktiviert' using errcode = '22023'; end if;
  perform set_config('allican.org_status_run', txid_current()::text, true);
  perform set_config('allican.org_reason', v_reason, true);
  update public.organizations set active = false, deactivated_at = now(), deactivated_reason = v_reason where id = p_org;
  perform set_config('allican.org_status_run', '', true);
  perform set_config('allican.org_reason', '', true);
end $$;

create or replace function public.org_reactivate(p_org uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not public.is_operator() then raise exception 'Nur für den Betreiber' using errcode = '42501'; end if;
  if char_length(v_reason) < 10 or char_length(v_reason) > 500 then raise exception 'Grund: 10 bis 500 Zeichen' using errcode = '22023'; end if;
  perform 1 from public.organizations where id = p_org for update;
  if not found then raise exception 'Firma nicht gefunden' using errcode = '22023'; end if;
  if exists (select 1 from public.organizations where id = p_org and active) then raise exception 'Firma ist bereits aktiv' using errcode = '22023'; end if;
  perform set_config('allican.org_status_run', txid_current()::text, true);
  perform set_config('allican.org_reason', v_reason, true);
  update public.organizations set active = true, deactivated_at = null, deactivated_reason = null where id = p_org;
  perform set_config('allican.org_status_run', '', true);
  perform set_config('allican.org_reason', '', true);
end $$;

-- Für die Oberfläche: stillgelegte Firmen der angemeldeten Person (nur Name und Datum)
create or replace function public.my_blocked_orgs() returns table (org_id uuid, name text, deactivated_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select o.id, o.name, o.deactivated_at from public.memberships m join public.organizations o on o.id = m.org_id and not o.active
  where m.user_id = auth.uid() and m.active order by o.name
$$;

-- ---------- 5. Tablet-Kopplung: stillgelegte Firma löst keinen Code mehr ein ----------
create or replace function public.device_pair_claim(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d public.shopfloor_devices;
begin
  if not public.is_operator() then raise exception 'Nur für den Server' using errcode = '42501'; end if;
  if char_length(regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g')) <> 8 then return null; end if;
  select sd.* into d from public.shopfloor_devices sd join public.organizations o on o.id = sd.org_id and o.active
   where sd.pair_code_hash = public.device_code_hash(p_code) and sd.pair_expires_at > now() and sd.active for update of sd;
  if d.id is null then return null; end if;
  perform set_config('allican.device_op', 'on', true);
  perform set_config('allican.actor', 'System (Kopplung)', true);
  update public.shopfloor_devices set pair_code_hash = null, pair_expires_at = null, paired_at = now(), last_seen_at = now(), updated_at = now(),
         updated_by = 'System (Kopplung)' where id = d.id;
  perform set_config('allican.device_op', '', true);
  perform public.audit_append(d.org_id, null, 'geraet', d.id::text, d.name, 'update', null, 'Tablet gekoppelt: ' || d.name);
  perform set_config('allican.actor', '', true);
  return jsonb_build_object('id', d.id, 'org_id', d.org_id, 'user_id', d.user_id, 'name', d.name);
end $$;

-- ---------- 6. Rechte ----------
do $$ declare f text; begin
  foreach f in array array['public.org_deactivate(uuid, text)', 'public.org_reactivate(uuid, text)', 'public.my_blocked_orgs()',
                           'public.organizations_status_guard()', 'public.organizations_status_audit()', 'public.device_pair_claim(text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') and f in ('public.org_deactivate(uuid, text)', 'public.org_reactivate(uuid, text)', 'public.device_pair_claim(text)') then
      execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'grant execute on function public.my_blocked_orgs() to authenticated'; end if;
end $$;
