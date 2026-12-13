-- =====================================================================================================
-- ALL I CAN · Abschluss-Feedback zu 8D-Reports und Projekten (AP B7) · Supabase / PostgreSQL 15+ · wiederholbar
--   · closure_feedback: vier Bewertungen 1–5 (Ziel erreicht, Zusammenarbeit, Aufwand angemessen, Wissen gesichert),
--     „Was lief gut“, „Was machen wir anders“. Namentlich, je Person und Vorgang genau eine, danach unveränderlich.
--   · closure_feedback_submit: nur nach 8D-Freigabe bzw. Projektabschluss, ab „Bearbeiten“ mit dem Bereich des Vorgangs
--     (die Stufe „Begrenzt bearbeiten“ sieht weder 8D-Reports noch Projekte). Name und Zeit vom Server, Eintrag im Audit-Trail.
--   · Lesen: wer den Vorgang sehen darf.
-- VORAUSSETZUNG: Migrationen qualitaet (1e) und audits_projekte (1h).
-- =====================================================================================================

create table if not exists public.closure_feedback (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  ref_type    text not null check (ref_type in ('8d', 'projekt')),
  ref_id      uuid not null,
  ref_nr      text not null,
  user_id     uuid not null,
  by_name     text not null,
  goal        smallint not null check (goal between 1 and 5),
  teamwork    smallint not null check (teamwork between 1 and 5),
  effort      smallint not null check (effort between 1 and 5),
  knowledge   smallint not null check (knowledge between 1 and 5),
  went_well   text not null default '' check (char_length(went_well) <= 2000),
  improve     text not null default '' check (char_length(improve) <= 2000),
  created_at  timestamptz not null default now()
);
create unique index if not exists closure_feedback_once_uq on public.closure_feedback (org_id, ref_type, ref_id, user_id);

create or replace function public.closure_feedback_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'Ein abgegebenes Feedback ist unveränderlich' using errcode = '42501';
end $$;
drop trigger if exists ab_guard on public.closure_feedback;
create trigger ab_guard before update on public.closure_feedback for each row execute function public.closure_feedback_guard();

create or replace function public.closure_feedback_submit(p_ref_type text, p_ref_id uuid, p_goal integer, p_teamwork integer,
                                                          p_effort integer, p_knowledge integer, p_well text default '', p_improve text default '')
returns public.closure_feedback language plpgsql security definer set search_path = public, pg_temp as $$
declare f public.closure_feedback; v_org uuid; v_nr text; v_closed boolean; v_area text; v_well text := btrim(coalesce(p_well, '')); v_improve text := btrim(coalesce(p_improve, ''));
begin
  if p_ref_type = '8d' then
    select org_id, nr, status = 'freigegeben' into v_org, v_nr, v_closed from public.reports_8d where id = p_ref_id for share;
    v_area := '8d';
  elsif p_ref_type = 'projekt' then
    select org_id, nr, status = 'abgeschlossen' into v_org, v_nr, v_closed from public.projects where id = p_ref_id for share;
    v_area := 'projekte';
  else
    raise exception 'Bezug: 8D-Report oder Projekt' using errcode = '22023';
  end if;
  if v_org is null or auth.uid() is null or public.is_device(v_org) or not (public.can_edit(v_org) and public.area_allowed(v_org, v_area)) then
    raise exception 'Feedback ab „Bearbeiten“ mit Zugriff auf den Vorgang' using errcode = '42501';
  end if;
  if not v_closed then
    raise exception 'Feedback erst nach der 8D-Freigabe bzw. dem Projektabschluss' using errcode = '23514';
  end if;
  if p_goal is null or p_teamwork is null or p_effort is null or p_knowledge is null
     or p_goal not between 1 and 5 or p_teamwork not between 1 and 5 or p_effort not between 1 and 5 or p_knowledge not between 1 and 5 then
    raise exception 'Alle vier Bewertungen von 1 bis 5 ausfüllen' using errcode = '22023';
  end if;
  if char_length(v_well) > 2000 or char_length(v_improve) > 2000 then raise exception 'Texte höchstens 2000 Zeichen' using errcode = '23514'; end if;
  if exists (select 1 from public.closure_feedback x where x.org_id = v_org and x.ref_type = p_ref_type and x.ref_id = p_ref_id and x.user_id = auth.uid()) then
    raise exception 'Du hast zu diesem Vorgang schon Feedback gegeben' using errcode = '23505';
  end if;
  insert into public.closure_feedback (org_id, ref_type, ref_id, ref_nr, user_id, by_name, goal, teamwork, effort, knowledge, went_well, improve)
  values (v_org, p_ref_type, p_ref_id, v_nr, auth.uid(), public.actor_name(v_org), p_goal, p_teamwork, p_effort, p_knowledge, v_well, v_improve)
  returning * into f;
  perform public.audit_append(v_org, null, p_ref_type, p_ref_id::text, v_nr, 'insert', to_jsonb(f) - array['org_id', 'created_at', 'user_id'],
    'Abschluss-Feedback abgegeben: Ziel ' || p_goal || ', Zusammenarbeit ' || p_teamwork || ', Aufwand ' || p_effort || ', Wissen ' || p_knowledge || ' (von 5)');
  return f;
end $$;

-- ---------- Row Level Security, Löschsperre, Härtung, Rechte ----------
alter table public.closure_feedback enable row level security;
drop policy if exists p_select on public.closure_feedback;
create policy p_select on public.closure_feedback for select
  using (public.can_view_quality(org_id) and public.area_allowed(org_id, case ref_type when '8d' then '8d' else 'projekte' end));

do $$
declare f text := 'public.closure_feedback_submit(text, uuid, integer, integer, integer, integer, text, text)';
begin
  drop trigger if exists closure_feedback_no_delete on public.closure_feedback;
  create trigger closure_feedback_no_delete before delete on public.closure_feedback for each row execute function public.no_delete();
  perform public.core_harden('public.closure_feedback'::regclass);
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.closure_feedback from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on public.closure_feedback from authenticated;
    grant select on public.closure_feedback to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant select on public.closure_feedback to service_role; end if;
  execute format('revoke all on function %s from public', f);
  if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  revoke all on function public.closure_feedback_guard() from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.closure_feedback_guard() from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on function public.closure_feedback_guard() from authenticated; end if;
end $$;
