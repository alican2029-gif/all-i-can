-- =====================================================================================================
-- ALL I CAN · Audit-Trail „KI-Vorschlag geprüft und übernommen“ am Server · Supabase / PostgreSQL 15+ · wiederholbar
--   · Bisher stand der Eintrag nur im Browser. audit_ai schreibt ihn in die Hash-Kette: Zeit, Name, Rolle vom Server.
--   · Ab „Begrenzt bearbeiten“, nur mit Zugriff auf den Bereich des Eintrags (audit_visible). Der Text beginnt immer fest,
--     der Browser ergänzt nur, was übernommen wurde.
-- VORAUSSETZUNG: Migrationen bis lpa (AP B2).
-- =====================================================================================================

create or replace function public.audit_ai(p_org uuid, p_entity text, p_id text, p_ref text, p_text text)
returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare v_text text := btrim(coalesce(p_text, ''));
begin
  if not (public.is_member(p_org) and public.can_report(p_org)) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  -- nur Fach-Einträge: unbekannte Arten fielen sonst unter „Verwaltung“
  if public.audit_areas(p_entity) = array['verwaltung'] or not public.audit_visible(p_org, p_entity) then
    raise exception 'Kein Zugriff auf diesen Bereich' using errcode = '42501';
  end if;
  if char_length(v_text) not between 1 and 500 then raise exception 'Text 1–500 Zeichen' using errcode = '23514'; end if;
  if char_length(coalesce(p_id, '')) not between 1 and 100 then raise exception 'Bezug fehlt' using errcode = '23514'; end if;
  return public.audit_append(p_org, null, p_entity, p_id, left(coalesce(p_ref, ''), 100), 'system', null, 'KI-Vorschlag geprüft und übernommen: ' || v_text);
end $$;

revoke all on function public.audit_ai(uuid, text, text, text, text) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.audit_ai(uuid, text, text, text, text) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function public.audit_ai(uuid, text, text, text, text) to authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function public.audit_ai(uuid, text, text, text, text) to service_role; end if;
end $$;
