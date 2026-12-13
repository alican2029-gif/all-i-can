-- =====================================================================================================
-- ALL I CAN · Unterschrift am Tablet für Schulungsnachweise (Phase B4) · Supabase / PostgreSQL 15+
-- Ablauf (Entscheidung 13.12.2026, „A“): Die Schulungsleitung öffnet den Termin, die Teilnehmenden unterschreiben
-- nacheinander und bestätigen mit ihrer eigenen PIN. Wer keine eigene PIN hat, unterschreibt „von der Schulungsleitung bezeugt“.
--   · training_signatures: eine Zeile je Termin und Person, unveränderlich, SHA-256 über Termin, Thema, Person und Bild.
--   · Schreiben nur per training_sign (ab „Bearbeiten“, nicht mit Tablet-Konto); Fehlversuche zählen wie bei der Anmeldung.
--   · Wer unterschrieben hat, kann nicht mehr als „nicht teilgenommen“ eingetragen, der Termin nicht mehr abgesagt werden.
-- VORAUSSETZUNG: Migrationen schulungen, fachdaten_cloud, werker_pin. Wiederholbar.
-- =====================================================================================================
create table if not exists public.training_signatures (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  session_id    uuid not null references public.training_sessions (id) on delete restrict,
  employee_id   uuid not null references public.employees (id) on delete restrict,
  employee_name text not null check (char_length(employee_name) between 2 and 200),
  method        text not null check (method in ('pin', 'bezeugt')),
  image         text not null check (image ~ '^data:image/png;base64,[A-Za-z0-9+/=]+$' and char_length(image) between 200 and 200000),
  signed_at     timestamptz not null default now(),
  witness_name  text not null,
  witness_user  uuid,
  hash          text not null,
  unique (session_id, employee_id)
);
create index if not exists training_signatures_org_idx on public.training_signatures (org_id, session_id);

-- Inhalt, über den die Prüfsumme läuft (auch für die spätere Prüfung)
create or replace function public.training_signature_hash(s public.training_signatures) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select encode(sha256(convert_to(concat_ws(chr(31), s.org_id::text, s.session_id::text, t.date::text, to_char(t.time, 'HH24:MI'), t.trainer, k.name,
           s.employee_id::text, s.employee_name, s.method, to_char(s.signed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'), s.witness_name, s.image), 'UTF8')), 'hex')
    from public.training_sessions t join public.skills k on k.id = t.skill_id where t.id = s.session_id
$$;

create or replace function public.training_signatures_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op <> 'INSERT' then raise exception 'Unterschriften sind unveränderlich' using errcode = '42501'; end if;
  if coalesce(current_setting('allican.sign', true), '') <> 'on' then raise exception 'Unterschreiben nur über die vorgesehene Funktion' using errcode = '42501'; end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.training_signatures;
create trigger ab_guard before insert or update or delete on public.training_signatures for each row execute function public.training_signatures_guard();

-- Wer unterschrieben hat, war da
create or replace function public.training_signed_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.status = 'abgesagt' and old.status = 'geplant' and new.session_id is not null
     and exists (select 1 from public.training_signatures s where s.session_id = new.session_id and s.employee_id = new.employee_id) then
    raise exception 'Diese Person hat schon unterschrieben und zählt als anwesend (Termin mit Unterschriften kann nicht abgesagt werden)' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists zz_signed_guard on public.training_records;
create trigger zz_signed_guard before update on public.training_records for each row execute function public.training_signed_guard();

-- Teilnehmerliste eines Termins für die Unterschriften (ohne Bilder)
create or replace function public.training_sign_list(p_session uuid)
returns table (employee_id uuid, name text, has_pin boolean, signed_at timestamptz, method text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare t public.training_sessions;
begin
  select * into t from public.training_sessions where id = p_session;
  if t.id is null or not public.can_edit(t.org_id) or public.is_device(t.org_id) then raise exception 'Termin nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  return query
    select e.id, e.first_name || ' ' || e.last_name,
           exists (select 1 from public.employee_pins p where p.employee_id = e.id and not p.must_change), s.signed_at, s.method
      from public.employees e
      left join public.training_signatures s on s.session_id = t.id and s.employee_id = e.id
     where e.org_id = t.org_id and e.id = any (t.participants)
     order by e.last_name, e.first_name;
end $$;

-- Unterschreiben. Falsche oder gesperrte PIN → ok=false (kein Abbruch, damit der Fehlversuch zählt)
create or replace function public.training_sign(p_session uuid, p_employee uuid, p_image text, p_pin text default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.training_sessions; e public.employees; p public.employee_pins; s public.training_signatures; r jsonb; v_skill text; v_own boolean; v_locked boolean := false;
begin
  select * into t from public.training_sessions where id = p_session for update;
  if t.id is null or not public.can_edit(t.org_id) or public.is_device(t.org_id) then raise exception 'Termin nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if t.status = 'abgesagt' then raise exception 'Der Termin ist abgesagt'; end if;
  if t.date > public.org_today(t.org_id) then raise exception 'Unterschreiben erst am Tag der Schulung'; end if;
  select * into e from public.employees where id = p_employee and org_id = t.org_id;
  if e.id is null or not (e.id = any (t.participants)) then raise exception 'Unterschreiben kann nur, wer eingeplant war'; end if;
  if t.status = 'durchgefuehrt' and not exists (select 1 from public.training_records x where x.session_id = t.id and x.employee_id = e.id and x.status = 'geschult') then
    raise exception 'Laut Teilnahme war diese Person nicht anwesend';
  end if;
  if exists (select 1 from public.training_signatures x where x.session_id = t.id and x.employee_id = e.id) then raise exception 'Schon unterschrieben'; end if;

  select * into p from public.employee_pins where employee_id = e.id for update;
  v_own := p.employee_id is not null and not p.must_change;
  if v_own then
    if p_pin is null then return jsonb_build_object('ok', false, 'msg', 'Bitte mit der eigenen PIN bestätigen.'); end if;
    r := public.pin_rules(t.org_id);
    if p.locked_until > now() then
      return jsonb_build_object('ok', false, 'msg', 'PIN gesperrt bis ' || to_char(p.locked_until at time zone public.org_timezone(t.org_id), 'HH24:MI') || ' Uhr.');
    end if;
    perform set_config('allican.device_op', 'on', true);
    if not coalesce(p_pin ~ '^\d{4,8}$' and p.pin_hash = extensions.crypt(p_pin, p.pin_hash), false) then
      update public.employee_pins set failed = failed + 1 where employee_id = e.id returning * into p;
      if p.failed >= (r->>'pinMaxFailed')::int then
        update public.employee_pins set locked_until = now() + make_interval(mins => (r->>'pinLockMin')::int), failed = 0 where employee_id = e.id;
        v_locked := true;
      end if;
      perform set_config('allican.device_op', '', true);
      perform public.audit_append(t.org_id, null, 'schulung', t.id::text, e.first_name || ' ' || e.last_name, 'update', null,
        'Unterschrift abgelehnt: falsche PIN für ' || public.employee_label(e) || case when v_locked then ' – PIN für ' || (r->>'pinLockMin') || ' Minuten gesperrt' else '' end);
      return jsonb_build_object('ok', false, 'msg', case when v_locked then 'Zu viele Fehlversuche – PIN für ' || (r->>'pinLockMin') || ' Minuten gesperrt.' else 'PIN falsch.' end);
    end if;
    update public.employee_pins set failed = 0 where employee_id = e.id and failed <> 0;
    perform set_config('allican.device_op', '', true);
  end if;

  select name into v_skill from public.skills where id = t.skill_id;
  s.id := gen_random_uuid(); s.org_id := t.org_id; s.session_id := t.id; s.employee_id := e.id; s.employee_name := e.first_name || ' ' || e.last_name;
  s.method := case when v_own then 'pin' else 'bezeugt' end; s.image := p_image; s.signed_at := now();
  s.witness_name := public.actor_name(t.org_id); s.witness_user := auth.uid();
  s.hash := public.training_signature_hash(s);
  perform set_config('allican.sign', 'on', true);
  insert into public.training_signatures select s.*;
  perform set_config('allican.sign', '', true);
  perform public.audit_append(t.org_id, null, 'schulung', t.id::text, v_skill, 'update', jsonb_build_object('_t', 'training_signatures', 'methode', s.method, 'sha256', s.hash),
    'Unterschrift: ' || s.employee_name || case when v_own then ' (mit eigener PIN bestätigt)' else ' (von der Schulungsleitung bezeugt)' end
      || ' – Schulung „' || v_skill || '“ am ' || to_char(t.date, 'DD.MM.YYYY'));
  return jsonb_build_object('ok', true, 'method', s.method);
end $$;

-- Unterschriften eines Termins samt Prüfung der Prüfsumme (für das Protokoll)
create or replace function public.training_signatures_of(p_session uuid)
returns table (employee_id uuid, employee_name text, method text, image text, signed_at timestamptz, witness_name text, hash text, intact boolean)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare t public.training_sessions;
begin
  select * into t from public.training_sessions where id = p_session;
  if t.id is null or not public.can_view_skills(t.org_id) or public.is_device(t.org_id) then raise exception 'Termin nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  return query
    select s.employee_id, s.employee_name, s.method, s.image, s.signed_at, s.witness_name, s.hash, s.hash = public.training_signature_hash(s)
      from public.training_signatures s where s.session_id = t.id order by s.employee_name;
end $$;

alter table public.training_signatures enable row level security;
drop policy if exists p_select on public.training_signatures;
create policy p_select on public.training_signatures for select using (public.can_view_skills(org_id) and not public.is_device(org_id));
drop trigger if exists training_signatures_no_delete on public.training_signatures;
create trigger training_signatures_no_delete before delete on public.training_signatures for each row execute function public.no_delete();
select public.core_harden('public.training_signatures'::regclass);

do $$
declare f text;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.training_signatures from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on public.training_signatures from authenticated;
    grant select on public.training_signatures to authenticated;
  end if;
  foreach f in array array['public.training_sign_list(uuid)', 'public.training_sign(uuid, uuid, text, text)', 'public.training_signatures_of(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
  foreach f in array array['public.training_signature_hash(public.training_signatures)', 'public.training_signatures_guard()', 'public.training_signed_guard()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;
