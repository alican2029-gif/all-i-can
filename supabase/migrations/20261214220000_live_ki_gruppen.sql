-- =====================================================================================================
-- ALL I CAN · KI-Gruppenvorschläge für Workshop-Boards (Phase D, D5) · Supabase / PostgreSQL 15+ · wiederholbar
--   · org_settings.ai_live_content: Firmenschalter „KI darf Live-Inhalte auswerten“ (Standard aus). Lesen und ändern wie die
--     übrigen Firmen-Einstellungen (Policies set_select / set_update: ändern ab Administrator). Jedes Umschalten steht im Audit-Trail.
--   · live_group_input(Firma, Sitzung): die einzige Quelle für die Server-Routen /api/ai und /api/ollama. Liefert nur aufgedeckte,
--     sichtbare, ungruppierte Karten (nie ausgeblendete, zurückgezogene oder bereits gruppierte) – ohne Teilnehmer, Punkte, Zeiten.
--     Prüft Moderationsrecht, Firmenschalter, offene Sitzung und Phase. Ändert nichts.
-- VORAUSSETZUNG: Migrationen bis live_board_gruppen (4c-2).
-- =====================================================================================================

alter table public.org_settings add column if not exists ai_live_content boolean not null default false;

create or replace function public.org_settings_ai_live_audit() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_old boolean := false;
begin
  if tg_op = 'UPDATE' then v_old := old.ai_live_content; end if;
  if new.ai_live_content is distinct from v_old then
    perform public.audit_append(new.org_id, null, 'settings', new.org_id::text, '', 'update',
      jsonb_build_object('ai_live_content', jsonb_build_object('old', v_old, 'new', new.ai_live_content)),
      'Firmenschalter „KI darf Live-Inhalte auswerten“ ' || case when new.ai_live_content then 'eingeschaltet' else 'ausgeschaltet' end);
  end if;
  return new;
end $$;
drop trigger if exists org_settings_ai_live_audit on public.org_settings;
create trigger org_settings_ai_live_audit after insert or update on public.org_settings for each row execute function public.org_settings_ai_live_audit();

create or replace function public.live_group_input(p_org uuid, p_session uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s public.live_sessions; b public.live_boards; v_cards jsonb;
begin
  if not public.live_can_moderate(p_org) then return jsonb_build_object('result', 'recht'); end if;
  select * into s from public.live_sessions where id = p_session and org_id = p_org;
  if s.id is null then return jsonb_build_object('result', 'recht'); end if;
  if not coalesce((select o.ai_live_content from public.org_settings o where o.org_id = p_org), false) then
    return jsonb_build_object('result', 'aus');
  end if;
  if s.status <> 'offen' or s.expires_at <= now() then return jsonb_build_object('result', 'beendet'); end if;
  select * into b from public.live_boards where session_id = s.id;
  if b.session_id is null or b.phase = 'sammeln' then return jsonb_build_object('result', 'phase'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'column', b.columns ->> (c.column_no - 1), 'text', c.text)
                            order by c.column_no, md5(c.id::text)), '[]'::jsonb)   -- Reihenfolge verrät nicht, wann eine Karte kam
    into v_cards
    from public.live_cards c
   where c.session_id = s.id and c.hidden_at is null and c.group_card is null
     and not exists (select 1 from public.live_cards m where m.group_card = c.id);
  return jsonb_build_object('result', 'ok', 'cards', v_cards);
end $$;

do $$
declare f text;
begin
  foreach f in array array['public.org_settings_ai_live_audit()', 'public.live_group_input(uuid, uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function public.live_group_input(uuid, uuid) to authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function public.live_group_input(uuid, uuid) to service_role; end if;
end $$;
