-- =====================================================================================================
-- ALL I CAN · Schichtübergabe und Meldungen am Tablet mit mehreren Werkern (AP 5i) · Supabase / PostgreSQL 15+
-- Am Tablet teilen sich alle Werker dasselbe Gerätekonto (AP 5h). Darum zählt dort die per PIN angemeldete Person.
-- Wiederholbar.
--   · shift_handovers: übergeben/übernommen durch zusätzlich mit Mitarbeiter-ID und Tablet. Person einer Handlung =
--     angemeldeter Werker (actor_employee_id) bzw. das mit dem Konto verknüpfte Mitarbeiter-Profil (memberships.employee_id).
--   · handover_take: „andere Person“ über diese Person – zwei Werker am selben Tablet sind verschiedene Personen, derselbe
--     Werker an zwei Tablets bzw. mit eigenem Konto ist dieselbe. Ohne Mitarbeiter-Bezug wie bisher über das Konto.
--   · defects.reported_by_employee_id: Werker, der am Tablet gemeldet hat (vom Server gesetzt, danach fest). Melder sehen
--     am Tablet nur die eigenen Meldungen des angemeldeten Werkers (nicht alle Meldungen des Geräts); Fotos ebenso.
-- VORAUSSETZUNG: Migrationen bis werker_pin (AP 5h).
-- =====================================================================================================

-- ---------- Person der angemeldeten Sitzung (Werker am Tablet oder verknüpftes Profil des Kontos) ----------
create or replace function public.actor_person_emp(p_org uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(public.actor_employee_id(p_org),
                  (select m.employee_id from public.memberships m where m.org_id = p_org and m.user_id = auth.uid() and m.kind = 'person' limit 1))
$$;
create or replace function public.actor_device_id(p_org uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select d.id from public.shopfloor_devices d where d.org_id = p_org and d.user_id = auth.uid() and d.active limit 1
$$;

-- ---------- 1. Schichtübergabe ----------
alter table public.shift_handovers add column if not exists handed_by_employee_id uuid references public.employees (id) on delete restrict;
alter table public.shift_handovers add column if not exists handed_device_id uuid references public.shopfloor_devices (id) on delete restrict;
alter table public.shift_handovers add column if not exists taken_by_employee_id uuid references public.employees (id) on delete restrict;
alter table public.shift_handovers add column if not exists taken_device_id uuid references public.shopfloor_devices (id) on delete restrict;

create or replace function public.handover_submit(p_id uuid, p_traffic text, p_summary text default '')
returns public.shift_handovers language plpgsql security definer set search_path = public as $$
declare h public.shift_handovers; v_p text; v_sum text := left(btrim(coalesce(p_summary, '')), 1000);
begin
  select * into h from public.shift_handovers where id = p_id for update;
  if h.id is null or not (public.can_report(h.org_id) and public.area_allowed(h.org_id, 'uebergabe')) then raise exception 'Übergabe nicht gefunden' using errcode = '42501'; end if;
  if h.status <> 'offen' then raise exception 'Die Übergabe ist schon übergeben' using errcode = '23514'; end if;
  if p_traffic not in ('gruen', 'gelb', 'rot') then raise exception 'Ampel grün, gelb oder rot' using errcode = '22023'; end if;
  if p_traffic <> 'gruen' and char_length(v_sum) < 5 then raise exception 'Bei gelb oder rot bitte kurz zusammenfassen, was los ist' using errcode = '23514'; end if;
  v_p := public.qual_begin();
  update public.shift_handovers set status = 'uebergeben', traffic = p_traffic, summary = v_sum,
         handed_by = public.actor_name(h.org_id), handed_by_user_id = auth.uid(), handed_at = now(),
         handed_by_employee_id = public.actor_person_emp(h.org_id), handed_device_id = public.actor_device_id(h.org_id)
   where id = h.id returning * into h;
  perform public.qual_end(v_p);
  return h;
end $$;

create or replace function public.handover_take(p_id uuid, p_note text default '', p_alone boolean default false, p_alone_reason text default '')
returns public.shift_handovers language plpgsql security definer set search_path = public as $$
declare h public.shift_handovers; v_p text; v_reason text := left(btrim(coalesce(p_alone_reason, '')), 300);
        v_emp uuid; v_same boolean;
begin
  select * into h from public.shift_handovers where id = p_id for update;
  if h.id is null or not (public.can_report(h.org_id) and public.area_allowed(h.org_id, 'uebergabe')) then raise exception 'Übergabe nicht gefunden' using errcode = '42501'; end if;
  if h.status <> 'uebergeben' then raise exception 'Übernehmen geht erst nach der Übergabe (und nur einmal)' using errcode = '23514'; end if;
  v_emp := public.actor_person_emp(h.org_id);
  -- dieselbe Person? Mit Mitarbeiter-Bezug über die Person, sonst über das Konto (nie über ein geteiltes Tablet-Konto)
  v_same := case when v_emp is not null or h.handed_by_employee_id is not null then v_emp is not distinct from h.handed_by_employee_id
                 else h.handed_by_user_id = auth.uid() end;
  if v_same then
    if not coalesce(p_alone, false) then raise exception 'Übernehmen muss eine andere Person – allein in der Schicht? Dann mit Begründung' using errcode = '23514'; end if;
    if char_length(v_reason) < 10 then raise exception 'Begründung, warum allein gearbeitet wird (mindestens 10 Zeichen)' using errcode = '23514'; end if;
  else
    p_alone := false; v_reason := '';
  end if;
  v_p := public.qual_begin();
  update public.shift_handovers set status = 'uebernommen', taken_by = public.actor_name(h.org_id), taken_by_user_id = auth.uid(), taken_at = now(),
         taken_by_employee_id = v_emp, taken_device_id = public.actor_device_id(h.org_id),
         take_note = left(btrim(coalesce(p_note, '')), 500), alone = coalesce(p_alone, false), alone_reason = v_reason where id = h.id returning * into h;
  perform public.qual_end(v_p);
  return h;
end $$;

-- ---------- 2. Meldungen: Werker am Tablet sieht nur die eigenen ----------
alter table public.defects add column if not exists reported_by_employee_id uuid references public.employees (id) on delete restrict;

create or replace function public.defects_reporter_emp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not public.is_operator() then new.reported_by_employee_id := public.actor_employee_id(new.org_id); end if;
  else
    new.reported_by_employee_id := old.reported_by_employee_id;
  end if;
  return new;
end $$;
drop trigger if exists ac_reporter_emp on public.defects;
create trigger ac_reporter_emp before insert or update on public.defects for each row execute function public.defects_reporter_emp();

-- eigene Meldung der angemeldeten Sitzung (am Tablet: nur die des angemeldeten Werkers)
create or replace function public.own_report(p_org uuid, p_by uuid, p_emp uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_by = auth.uid() and (not public.is_device(p_org) or (p_emp is not null and p_emp = public.actor_employee_id(p_org)))
$$;

drop policy if exists df_select on public.defects;
create policy df_select on public.defects for select using (public.can_view_quality(org_id) or (public.can_report(org_id) and public.own_report(org_id, reported_by, reported_by_employee_id)));
drop policy if exists df_update on public.defects;
create policy df_update on public.defects for update using (public.can_edit(org_id) or (public.can_report(org_id) and public.own_report(org_id, reported_by, reported_by_employee_id)))
  with check (public.can_edit(org_id) or (public.can_report(org_id) and public.own_report(org_id, reported_by, reported_by_employee_id)));

do $$
declare f text;
begin
  foreach f in array array['public.actor_person_emp(uuid)', 'public.actor_device_id(uuid)', 'public.own_report(uuid, uuid, uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  execute 'revoke all on function public.defects_reporter_emp() from public';
end $$;
