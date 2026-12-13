-- =====================================================================================================
-- ALL I CAN · LPA-Plan & Auswertung (AP B3) · Supabase / PostgreSQL 15+ · wiederholbar
--   · lpa_plans: Soll je Checkliste, Layer und (optional) Arbeitsplatz: Anzahl Audits je Tag/Woche/Monat/Quartal/Jahr.
--     Checkliste, Arbeitsplatz, Layer, Rhythmus, Soll und „gültig ab“ sind fest – sonst würden vergangene Zeiträume neu bewertet.
--     Änderbar sind Verantwortliche und aktiv/deaktiviert; anderes Soll = alten Plan deaktivieren, neuen anlegen.
--   · Pflegen ab „Bearbeiten & Freigeben“ (nie vom Tablet), lesen mit dem Bereich „lpa“.
--   · lpa_report: abgeschlossene Audits und Abweichungen mit Kalendertag der Firma – ohne Namen, auch für „Begrenzt bearbeiten“.
-- VORAUSSETZUNG: Migration lpa (AP B2).
-- =====================================================================================================

create table if not exists public.lpa_plans (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  checklist_id  uuid not null references public.checklists (id) on delete restrict,
  workplace_id  uuid references public.workplaces (id) on delete restrict,
  layer         integer not null check (layer between 1 and 4),
  rhythm        text not null check (rhythm in ('tag', 'woche', 'monat', 'quartal', 'jahr')),
  target        integer not null check (target between 1 and 31),
  owner         text not null default '' check (char_length(owner) <= 80),
  valid_from    date not null,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  created_by    text not null,
  updated_at    timestamptz not null default now(),
  updated_by    text not null
);
-- je Checkliste, Arbeitsplatz (oder „alle“) und Layer höchstens ein aktiver Plan
create unique index if not exists lpa_plans_active_uq on public.lpa_plans
  (org_id, checklist_id, coalesce(workplace_id, '00000000-0000-0000-0000-000000000000'::uuid), layer) where active;

create or replace function public.lpa_plan_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if (to_jsonb(new) - array['owner', 'active', 'updated_at', 'updated_by']) is distinct from (to_jsonb(old) - array['owner', 'active', 'updated_at', 'updated_by']) then
    raise exception 'Am Plan sind nur Verantwortliche und aktiv änderbar – für ein anderes Soll bitte neu anlegen' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.lpa_plans;
create trigger ab_guard before update on public.lpa_plans for each row execute function public.lpa_plan_guard();

create or replace function public.lpa_plan_label(p_checklist uuid, p_layer integer, p_workplace uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select c.nr || ', Layer ' || p_layer || coalesce(', ' || (select w.name from public.workplaces w where w.id = p_workplace), ', alle Arbeitsplätze')
    from public.checklists c where c.id = p_checklist
$$;

create or replace function public.lpa_plan_create(p_checklist uuid, p_workplace uuid, p_layer integer, p_rhythm text, p_target integer,
                                                  p_owner text default '', p_valid_from date default null)
returns public.lpa_plans language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.checklists; p public.lpa_plans; v_today date; v_from date; v_by text; v_text text;
begin
  select * into c from public.checklists where id = p_checklist;
  if c.id is null or not (public.can_approve(c.org_id) and public.area_allowed(c.org_id, 'lpa')) or public.is_device(c.org_id) then
    raise exception 'LPA-Plan pflegen ab „Bearbeiten & Freigeben“' using errcode = '42501';
  end if;
  if c.kind <> 'lpa' or not c.active or c.current_version_id is null then raise exception 'Keine freigegebene, aktive LPA-Checkliste' using errcode = '23514'; end if;
  if p_layer is null or p_layer not between 1 and 4 then raise exception 'Layer 1 bis 4' using errcode = '22023'; end if;
  if not exists (select 1 from public.checklist_versions v, jsonb_array_elements(v.items) x where v.id = c.current_version_id and x->'layers' @> to_jsonb(p_layer)) then
    raise exception 'Für Layer % gibt es keine Prüfpunkte', p_layer using errcode = '23514';
  end if;
  if p_workplace is not null and not exists (select 1 from public.workplaces w where w.id = p_workplace and w.org_id = c.org_id) then
    raise exception 'Arbeitsplatz gehört nicht zu dieser Firma' using errcode = '23503';
  end if;
  if p_rhythm is null or p_rhythm not in ('tag', 'woche', 'monat', 'quartal', 'jahr') then raise exception 'Rhythmus: Tag, Woche, Monat, Quartal oder Jahr' using errcode = '22023'; end if;
  if p_target is null or p_target not between 1 and 31 then raise exception 'Soll: 1 bis 31 Audits' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_owner, ''))) > 80 then raise exception 'Verantwortliche höchstens 80 Zeichen' using errcode = '23514'; end if;
  v_today := (now() at time zone public.org_timezone(c.org_id))::date;
  v_from := coalesce(p_valid_from, v_today);
  if v_from not between v_today - 366 and v_today + 366 then raise exception '„Gültig ab“ höchstens ein Jahr zurück oder voraus' using errcode = '22023'; end if;
  if exists (select 1 from public.lpa_plans x where x.org_id = c.org_id and x.checklist_id = c.id and x.layer = p_layer and x.active
              and x.workplace_id is not distinct from p_workplace) then
    raise exception 'Dafür gibt es schon einen aktiven Plan' using errcode = '23505';
  end if;
  v_by := public.actor_name(c.org_id);
  insert into public.lpa_plans (org_id, checklist_id, workplace_id, layer, rhythm, target, owner, valid_from, created_by, updated_by)
  values (c.org_id, c.id, p_workplace, p_layer, p_rhythm, p_target, btrim(coalesce(p_owner, '')), v_from, v_by, v_by)
  returning * into p;
  v_text := 'LPA-Plan angelegt: ' || public.lpa_plan_label(c.id, p_layer, p_workplace) || ' – ' || p_target || ' je ' || initcap(p_rhythm)
            || ', gültig ab ' || to_char(v_from, 'DD.MM.YYYY') || case when p.owner <> '' then ', verantwortlich ' || p.owner else '' end;
  perform public.audit_append(c.org_id, null, 'lpa', p.id::text, c.nr, 'insert', to_jsonb(p) - array['created_at', 'updated_at'], v_text);
  return p;
end $$;

create or replace function public.lpa_plan_update(p_plan uuid, p_owner text, p_active boolean)
returns public.lpa_plans language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.lpa_plans; v_old public.lpa_plans; v_owner text := btrim(coalesce(p_owner, ''));
begin
  select * into p from public.lpa_plans where id = p_plan for update;
  if p.id is null or not (public.can_approve(p.org_id) and public.area_allowed(p.org_id, 'lpa')) or public.is_device(p.org_id) then
    raise exception 'LPA-Plan pflegen ab „Bearbeiten & Freigeben“' using errcode = '42501';
  end if;
  if char_length(v_owner) > 80 then raise exception 'Verantwortliche höchstens 80 Zeichen' using errcode = '23514'; end if;
  if p_active is null then raise exception 'aktiv fehlt' using errcode = '22023'; end if;
  if p_active and not p.active and exists (select 1 from public.lpa_plans x where x.org_id = p.org_id and x.checklist_id = p.checklist_id and x.layer = p.layer
              and x.active and x.workplace_id is not distinct from p.workplace_id) then
    raise exception 'Dafür gibt es schon einen aktiven Plan' using errcode = '23505';
  end if;
  if v_owner = p.owner and p_active = p.active then return p; end if;
  v_old := p;
  update public.lpa_plans set owner = v_owner, active = p_active, updated_at = now(), updated_by = public.actor_name(p.org_id) where id = p.id returning * into p;
  perform public.audit_append(p.org_id, null, 'lpa', p.id::text, (select nr from public.checklists where id = p.checklist_id), case when p.active <> v_old.active then 'status' else 'update' end,
    jsonb_build_object('owner', jsonb_build_object('old', v_old.owner, 'new', p.owner), 'active', jsonb_build_object('old', v_old.active, 'new', p.active)),
    'LPA-Plan ' || case when p.active = v_old.active then 'geändert' when p.active then 'wieder aktiviert' else 'deaktiviert' end || ': '
      || public.lpa_plan_label(p.checklist_id, p.layer, p.workplace_id) || case when p.owner <> v_old.owner then ' – verantwortlich ' || coalesce(nullif(p.owner, ''), '–') else '' end);
  return p;
end $$;

-- Grundlage der Auswertung: abgeschlossene Audits und Abweichungen mit dem Kalendertag der Firma, ohne Personen
create or replace function public.lpa_report(p_org uuid, p_from date default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_tz text; v_today date; v_from date;
begin
  if not (public.is_member(p_org) and public.area_allowed(p_org, 'lpa')) then raise exception 'Kein Zugriff auf LPA-Audits' using errcode = '42501'; end if;
  v_tz := public.org_timezone(p_org);
  v_today := (now() at time zone v_tz)::date;
  v_from := greatest(coalesce(p_from, v_today - 400), v_today - 800);
  return jsonb_build_object(
    'today', v_today,
    'runs', coalesce((select jsonb_agg(jsonb_build_object('checklist_id', r.checklist_id, 'workplace_id', r.workplace_id, 'layer', r.layer,
                        'day', (r.finished_at at time zone v_tz)::date, 'ok', r.ok_count, 'nok', r.nok_count) order by r.finished_at)
                 from public.lpa_runs r where r.org_id = p_org and r.status = 'abgeschlossen' and (r.finished_at at time zone v_tz)::date >= v_from), '[]'::jsonb),
    'findings', coalesce((select jsonb_agg(jsonb_build_object('checklist_id', r.checklist_id, 'item_id', a.item_id, 'layer', r.layer,
                        'day', (r.finished_at at time zone v_tz)::date, 'text', x.item->>'text') order by r.finished_at)
                 from public.lpa_runs r
                 join public.lpa_answers a on a.run_id = r.id and a.result = 'nok'
                 join public.checklist_versions v on v.id = r.version_id
                 join lateral jsonb_array_elements(v.items) as x(item) on x.item->>'id' = a.item_id
                where r.org_id = p_org and r.status = 'abgeschlossen' and (r.finished_at at time zone v_tz)::date >= v_from), '[]'::jsonb));
end $$;

-- ---------- Row Level Security, Löschsperre, Härtung, Rechte ----------
alter table public.lpa_plans enable row level security;
drop policy if exists p_select on public.lpa_plans;
create policy p_select on public.lpa_plans for select using (public.is_member(org_id) and public.area_allowed(org_id, 'lpa'));

do $$
declare f text;
begin
  drop trigger if exists lpa_plans_no_delete on public.lpa_plans;
  create trigger lpa_plans_no_delete before delete on public.lpa_plans for each row execute function public.no_delete();
  perform public.core_harden('public.lpa_plans'::regclass);
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.lpa_plans from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on public.lpa_plans from authenticated;
    grant select on public.lpa_plans to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant select on public.lpa_plans to service_role; end if;
  foreach f in array array['public.lpa_plan_create(uuid, uuid, integer, text, integer, text, date)', 'public.lpa_plan_update(uuid, text, boolean)', 'public.lpa_report(uuid, date)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  foreach f in array array['public.lpa_plan_guard()', 'public.lpa_plan_label(uuid, integer, uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;
