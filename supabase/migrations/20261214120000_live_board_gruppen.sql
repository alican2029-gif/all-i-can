-- =====================================================================================================
-- ALL I CAN · Workshop-Board Teil 2 (Phase C, 4c-2) · Wiederholbar.
--   · Beitritt sperren: live_sessions.join_locked – wer noch nicht dabei ist, kommt nicht mehr herein.
--   · Gruppen: live_cards.group_card zeigt auf die Leitkarte (deren Text ist der Titel). Eine Gruppe ist eine Einheit:
--     ein Punkt je Person und Gruppe, eine Einordnung in der Matrix, eine Übernahme. group_source hält fest, woher der
--     Vorschlag kam ('manuell' | 'regel' | 'ki') – die KI (Phase D) nutzt dieselbe Funktion live_card_group.
--   · 2×2-Matrix: live_cards.quadrant (Nutzen/Aufwand), von der Moderation im Ergebnis gesetzt.
--   · Übernahme: live_takeovers verknüpft eine Karte/Gruppe mit genau einer Maßnahme (Bezug 'workshop') oder mit der
--     Ursache (D4) eines offenen 8D – nie doppelt.
--   · Kein Direktzugriff, nie löschen, anon ohne Rechte. Audit: Sperre, Zusammenlegen/Trennen, Matrix, Übernahme.
-- VORAUSSETZUNG: Migration live_board (4c-1).
-- =====================================================================================================

alter table public.live_sessions add column if not exists join_locked boolean not null default false;
alter table public.live_cards add column if not exists group_card uuid references public.live_cards (id) on delete restrict;
alter table public.live_cards add column if not exists group_source text not null default '' check (group_source in ('', 'manuell', 'regel', 'ki'));
alter table public.live_cards add column if not exists quadrant text check (quadrant in ('schnell', 'gross', 'neben', 'vermeiden'));
create index if not exists live_cards_group_idx on public.live_cards (group_card) where group_card is not null;

create table if not exists public.live_takeovers (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations (id) on delete restrict,
  session_id uuid not null references public.live_boards (session_id) on delete restrict,
  card_id    uuid not null references public.live_cards (id) on delete restrict,
  target     text not null check (target in ('massnahme', '8d')),
  ref_id     uuid not null,
  created_at timestamptz not null default now(),
  created_by text not null
);
create index if not exists live_takeovers_session_idx on public.live_takeovers (session_id);
create unique index if not exists live_takeovers_card_uq on public.live_takeovers (card_id, target, ref_id);
drop trigger if exists ab_guard on public.live_takeovers;
create trigger ab_guard before insert or update on public.live_takeovers for each row execute function public.live_rpc_guard();

-- ---------- Maßnahmen: Bezug „workshop“ ----------
alter table public.measures drop constraint if exists measures_ref_type_check;
alter table public.measures add constraint measures_ref_type_check check (ref_type in ('8d', 'analysis', 'sfm', 'fmea', 'pareto', 'audit', 'lieferant', 'lpa', 'workshop'));
alter table public.measures drop constraint if exists measures_phase_check;
alter table public.measures add constraint measures_phase_check check (phase in ('D5', 'D7', 'Analyse', 'Shopfloor', 'FMEA', 'Pareto', 'Audit', 'Lieferant', 'LPA', 'Workshop'));
alter table public.measures drop constraint if exists measures_workshop_phase;
alter table public.measures add constraint measures_workshop_phase check ((ref_type = 'workshop') = (phase = 'Workshop'));

create or replace function public.measures_workshop_ref() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.ref_type = 'workshop' and not exists (select 1 from public.live_boards b where b.org_id = new.org_id and b.session_id::text = new.ref_id) then
    raise exception 'Maßnahme: Workshop unbekannt' using errcode = '23503';
  end if;
  return new;
end $$;
drop trigger if exists ac_workshop on public.measures;
create trigger ac_workshop before insert on public.measures for each row execute function public.measures_workshop_ref();

-- ---------- Stimmen je Person und Gruppe ----------
create or replace function public.live_board_votes(p_session uuid, p_participant uuid default null)
returns integer language sql stable security definer set search_path = public, pg_temp as $$
  select count(distinct (v.participant_id, coalesce(c.group_card, c.id)))::int
    from public.live_votes v join public.live_cards c on c.id = v.card_id and c.hidden_at is null
   where v.session_id = p_session and v.revoked_at is null and (p_participant is null or v.participant_id = p_participant)
$$;

-- ---------- Die eine Sicht auf das Board (ersetzt 4c-1) ----------
create or replace function public.live_board_json(p_session uuid, p_participant uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare b public.live_boards; v_mod boolean := p_participant is null; v_cards jsonb; v_counts jsonb;
begin
  select * into b from public.live_boards where session_id = p_session;
  if b.session_id is null then return null; end if;

  select coalesce(jsonb_agg((select count(*) from public.live_cards c
           where c.session_id = p_session and c.column_no = i and c.hidden_at is null) order by i), '[]'::jsonb)
    into v_counts from generate_series(1, jsonb_array_length(b.columns)) i;

  select coalesce(jsonb_agg(x.card order by x.col, x.pts desc, x.mix), '[]'::jsonb) into v_cards from (
    select c.column_no as col, md5(c.id::text) as mix,   -- Reihenfolge verrät nicht, wann eine Karte kam
           case when b.phase = 'ergebnis' then v.n else 0 end as pts,
           jsonb_build_object('id', c.id, 'column', c.column_no, 'text', c.text)
           || case when g.members is null then '{}'::jsonb else jsonb_build_object('members', g.members) end
           || case when v_mod then
                     case when c.hidden_at is null then '{}'::jsonb else '{"hidden":true}'::jsonb end
                     || case when g.members is null then '{}'::jsonb else jsonb_build_object('source', c.group_source) end
                     || case when t.links is null then '{}'::jsonb else jsonb_build_object('links', t.links) end
                   else jsonb_build_object('is_mine', c.participant_id = p_participant or coalesce(g.mine, false)) end
           || case when not v_mod and b.phase in ('punkte', 'ergebnis') then jsonb_build_object('voted', exists (
                   select 1 from public.live_votes m join public.live_cards k on k.id = m.card_id
                    where coalesce(k.group_card, k.id) = c.id and m.participant_id = p_participant and m.revoked_at is null))
                   else '{}'::jsonb end
           || case when b.phase = 'ergebnis' and c.hidden_at is null then jsonb_build_object('points', v.n) || case when c.quadrant is null then '{}'::jsonb else jsonb_build_object('quadrant', c.quadrant) end
                   else '{}'::jsonb end as card
      from public.live_cards c
      cross join lateral (
        select count(distinct l.participant_id)::int as n from public.live_votes l join public.live_cards k on k.id = l.card_id and k.hidden_at is null
         where coalesce(k.group_card, k.id) = c.id and l.revoked_at is null) v
      left join lateral (
        select jsonb_agg(jsonb_build_object('id', m.id, 'column', m.column_no, 'text', m.text)
                         || case when v_mod then '{}'::jsonb else jsonb_build_object('is_mine', m.participant_id = p_participant) end
                         order by md5(m.id::text)) as members,
               bool_or(m.participant_id = p_participant) as mine
          from public.live_cards m where m.group_card = c.id and m.hidden_at is null) g on true
      left join lateral (
        select jsonb_agg(jsonb_build_object('target', o.target, 'ref', o.ref_id,
                 'label', case o.target when '8d' then (select r.nr from public.reports_8d r where r.id = o.ref_id)
                                        else (select ms.title from public.measures ms where ms.id = o.ref_id) end) order by o.created_at) as links
          from public.live_takeovers o join public.live_cards k on k.id = o.card_id
         where coalesce(k.group_card, k.id) = c.id
           and (o.target = '8d' or exists (select 1 from public.measures ms where ms.id = o.ref_id and not ms.removed))) t on true
     where c.session_id = p_session and c.group_card is null
       and case
             when b.phase = 'sammeln' then not v_mod and c.participant_id = p_participant and c.hidden_at is null
             when b.phase = 'aufgedeckt' and v_mod then c.hidden_source <> 'autor'
             else c.hidden_at is null
           end
  ) x;

  return jsonb_build_object('phase', b.phase, 'layout', b.layout, 'columns', b.columns, 'points', b.points, 'counts', v_counts, 'cards', v_cards)
    || case when v_mod then jsonb_build_object('votes', public.live_board_votes(p_session))
            else jsonb_build_object('left', greatest(b.points - public.live_board_votes(p_session, p_participant), 0)) end;
end $$;

create or replace function public.live_board_advance(p_session uuid, p_to text)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.live_sessions := public.live_session_for_edit(p_session); b public.live_boards;
        v_order text[] := array['sammeln', 'aufgedeckt', 'punkte', 'ergebnis']; v_cards int; v_votes int;
begin
  select * into b from public.live_boards where session_id = s.id for update;
  if b.session_id is null then raise exception 'Diese Sitzung hat kein Board' using errcode = '23514'; end if;
  if p_to = b.phase then return b.phase; end if;
  if array_position(v_order, p_to) is distinct from array_position(v_order, b.phase) + 1 then
    raise exception 'Die Phasen laufen nur der Reihe nach: Sammeln, Aufdecken, Punkte, Ergebnis' using errcode = '23514';
  end if;
  select count(*) into v_cards from public.live_cards where session_id = s.id and hidden_at is null;
  v_votes := public.live_board_votes(s.id);
  perform set_config('allican.live_op', 'on', true);
  update public.live_boards set phase = p_to, phase_at = now() where session_id = s.id;
  perform public.audit_append(s.org_id, null, 'live', s.id::text, s.nr, 'status',
    jsonb_build_object('phase', p_to, 'cards', v_cards, 'votes', v_votes),
    case p_to when 'aufgedeckt' then 'Karten aufgedeckt (' || v_cards || ')'
              when 'punkte' then 'Punktevergabe gestartet (' || v_cards || ' Karten)'
              else 'Ergebnis gezeigt (' || v_votes || ' Punkte vergeben)' end);
  return p_to;
end $$;

-- Ausblenden nur ohne Gruppe, sonst hingen Karten an einer unsichtbaren Leitkarte
create or replace function public.live_card_set_hidden(p_card uuid, p_hidden boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.live_cards; s public.live_sessions; b public.live_boards;
begin
  select * into c from public.live_cards where id = p_card;
  s := public.live_session_for_edit(c.session_id);
  select * into b from public.live_boards where session_id = s.id for update;
  if b.phase <> 'aufgedeckt' then raise exception 'Ausblenden geht nach dem Aufdecken und vor der Punktevergabe' using errcode = '23514'; end if;
  select * into c from public.live_cards where id = p_card;
  if c.hidden_source = 'autor' then raise exception 'Die Karte wurde zurückgezogen' using errcode = '23514'; end if;
  if (c.hidden_at is not null) = coalesce(p_hidden, true) then return; end if;
  if c.group_card is not null or exists (select 1 from public.live_cards m where m.group_card = c.id) then
    raise exception 'Gruppierte Karten zuerst aus der Gruppe lösen' using errcode = '23514';
  end if;
  perform set_config('allican.live_op', 'on', true);
  if coalesce(p_hidden, true) then
    update public.live_cards set hidden_at = now(), hidden_source = 'moderation', hidden_by = public.actor_name(s.org_id) where id = c.id;
  else
    update public.live_cards set hidden_at = null, hidden_source = '', hidden_by = '' where id = c.id;
  end if;
  perform public.audit_append(s.org_id, null, 'live', s.id::text, s.nr, 'update', jsonb_build_object('card', c.id, 'hidden', coalesce(p_hidden, true)),
    'Karte ' || case when coalesce(p_hidden, true) then 'ausgeblendet' else 'wieder eingeblendet' end
    || ' (Spalte „' || (b.columns->>(c.column_no - 1)) || '“)');
end $$;

-- ---------- Gruppen: eine Schnittstelle für Hand, Regel und später KI ----------
-- Die erste Karte gibt den Titel. Karten bereits bestehender Gruppen ziehen mit um.
create or replace function public.live_card_group(p_session uuid, p_cards uuid[], p_source text default 'manuell')
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.live_sessions := public.live_session_for_edit(p_session); b public.live_boards;
        v_leads uuid[]; v_lead uuid; v_all uuid[];
begin
  select * into b from public.live_boards where session_id = s.id for update;
  if b.session_id is null or b.phase = 'sammeln' then raise exception 'Zusammenlegen geht erst nach dem Aufdecken' using errcode = '23514'; end if;
  if p_source not in ('manuell', 'regel', 'ki') then raise exception 'Unbekannte Herkunft' using errcode = '23514'; end if;
  if exists (select 1 from unnest(p_cards) u(id) where not exists (
       select 1 from public.live_cards c where c.id = u.id and c.session_id = s.id and c.hidden_at is null)) then
    raise exception 'Karte nicht gefunden oder ausgeblendet' using errcode = '23514';
  end if;
  select array_agg(lead order by first) into v_leads from (
    select coalesce(c.group_card, c.id) as lead, min(u.i) as first
      from unnest(p_cards) with ordinality u(id, i) join public.live_cards c on c.id = u.id group by 1) x;
  if coalesce(cardinality(v_leads), 0) < 2 then raise exception 'Bitte mindestens zwei Karten oder Gruppen wählen' using errcode = '23514'; end if;
  v_lead := v_leads[1];
  select array_agg(id) into v_all from public.live_cards where session_id = s.id and coalesce(group_card, id) = any (v_leads);
  perform set_config('allican.live_op', 'on', true);
  update public.live_cards set group_card = case when id = v_lead then null else v_lead end,
         group_source = case when id = v_lead then p_source else '' end,
         quadrant = case when id = v_lead then quadrant end
   where id = any (v_all);
  -- Ein Punkt je Person und Gruppe: überzählige Stimmen werden endgültig zurückgenommen
  update public.live_votes set revoked_at = now() where id in (
    select v.id from (select m.id, row_number() over (partition by m.participant_id order by (m.card_id = v_lead) desc, m.created_at, m.id) as n
      from public.live_votes m where m.card_id = any (v_all) and m.revoked_at is null) v where v.n > 1);
  perform public.audit_append(s.org_id, null, 'live', s.id::text, s.nr, 'update',
    jsonb_build_object('group', v_lead, 'cards', cardinality(v_all), 'source', p_source),
    cardinality(v_all) || ' Karten zusammengelegt (' || case p_source when 'regel' then 'Vorschlag nach Regel' when 'ki' then 'KI-Vorschlag' else 'von Hand' end || ')');
  return v_lead;
end $$;

-- Leitkarte: Gruppe auflösen; andere Karte: nur diese herauslösen
create or replace function public.live_card_ungroup(p_card uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.live_cards; s public.live_sessions; v_lead uuid; v_n int;
begin
  select * into c from public.live_cards where id = p_card;
  s := public.live_session_for_edit(c.session_id);
  perform 1 from public.live_boards where session_id = s.id for update;
  select * into c from public.live_cards where id = p_card;
  v_lead := coalesce(c.group_card, c.id);
  select count(*) into v_n from public.live_cards where group_card = v_lead;
  if v_n = 0 then return; end if;
  perform set_config('allican.live_op', 'on', true);
  if c.group_card is null then
    update public.live_cards set group_card = null where group_card = c.id;
    update public.live_cards set group_source = '' where id = c.id;
  else
    update public.live_cards set group_card = null where id = c.id;
    if v_n = 1 then update public.live_cards set group_source = '' where id = v_lead; end if;
  end if;
  perform public.audit_append(s.org_id, null, 'live', s.id::text, s.nr, 'update', jsonb_build_object('group', v_lead, 'card', c.id),
    case when c.group_card is null then 'Gruppe aufgelöst (' || (v_n + 1) || ' Karten)' else 'Karte aus Gruppe gelöst' end);
end $$;

-- ---------- 2×2-Matrix ----------
create or replace function public.live_card_set_quadrant(p_card uuid, p_quadrant text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.live_cards; s public.live_sessions; b public.live_boards;
begin
  select * into c from public.live_cards where id = p_card;
  s := public.live_session_for_edit(c.session_id);
  select * into b from public.live_boards where session_id = s.id for update;
  select * into c from public.live_cards where id = p_card;
  if b.phase <> 'ergebnis' then raise exception 'Die Matrix wird nach der Punktevergabe gefüllt' using errcode = '23514'; end if;
  if c.group_card is not null or c.hidden_at is not null then raise exception 'Nur sichtbare Karten oder Gruppen einordnen' using errcode = '23514'; end if;
  if c.quadrant is not distinct from p_quadrant then return; end if;
  perform set_config('allican.live_op', 'on', true);
  update public.live_cards set quadrant = p_quadrant where id = c.id;
  perform public.audit_append(s.org_id, null, 'live', s.id::text, s.nr, 'update', jsonb_build_object('card', c.id, 'quadrant', p_quadrant),
    case p_quadrant when 'schnell' then 'Matrix: Schnell gewinnen' when 'gross' then 'Matrix: Großes Vorhaben' when 'neben' then 'Matrix: Nebenbei'
                    when 'vermeiden' then 'Matrix: Zurückstellen' else 'Matrix: Einordnung entfernt' end);
end $$;

-- ---------- Übernahme in Maßnahme oder 8D (D4) ----------
-- Auch nach dem Ende der Sitzung möglich. Rechte wie beim direkten Anlegen (ab „Bearbeiten“, Bereich).
create or replace function public.live_card_takeover(p_card uuid, p_target text, p_text text, p_owner text default '', p_due date default null, p_report uuid default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.live_cards; s public.live_sessions; b public.live_boards; r public.reports_8d; v_ref uuid; v_label text;
        v_text text := btrim(regexp_replace(coalesce(p_text, ''), '[[:cntrl:][:space:]]+', ' ', 'g'));
begin
  select * into c from public.live_cards where id = p_card;
  select * into s from public.live_sessions where id = c.session_id for update;
  if s.id is null or not public.live_can_moderate(s.org_id) then raise exception 'Live-Sitzung nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  select * into b from public.live_boards where session_id = s.id;
  select * into c from public.live_cards where id = p_card;
  if b.phase <> 'ergebnis' then raise exception 'Übernehmen geht im Ergebnis' using errcode = '23514'; end if;
  if c.group_card is not null or c.hidden_at is not null then raise exception 'Nur sichtbare Karten oder Gruppen übernehmen' using errcode = '23514'; end if;
  if exists (select 1 from public.live_takeovers o join public.live_cards k on k.id = o.card_id where coalesce(k.group_card, k.id) = c.id
              and (o.target = '8d' or exists (select 1 from public.measures m where m.id = o.ref_id and not m.removed))) then
    raise exception 'Schon übernommen' using errcode = '23505';
  end if;
  if char_length(v_text) not between 2 and 400 then raise exception 'Text: 2 bis 400 Zeichen' using errcode = '23514'; end if;

  if p_target = 'massnahme' then
    if not (public.can_edit(s.org_id) and public.area_allowed(s.org_id, 'capa')) then raise exception 'Keine Berechtigung für Maßnahmen' using errcode = '42501'; end if;
    insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due, created_by, updated_by)
    values (s.org_id, 'workshop', s.id::text, 'Workshop', v_text, left(btrim(coalesce(p_owner, '')), 200), p_due, public.actor_name(s.org_id), public.actor_name(s.org_id))
    returning id into v_ref;
    v_label := 'Maßnahme';
  elsif p_target = '8d' then
    if not (public.can_edit(s.org_id) and public.area_allowed(s.org_id, '8d')) then raise exception 'Keine Berechtigung für 8D-Reports' using errcode = '42501'; end if;
    select * into r from public.reports_8d where id = p_report and org_id = s.org_id for update;
    if r.id is null or r.status not in ('offen', 'in_arbeit') then raise exception 'Bitte einen offenen 8D-Report wählen' using errcode = '23514'; end if;
    update public.reports_8d set d4_root_cause = concat_ws(E'\n', nullif(d4_root_cause, ''), v_text || ' (Workshop ' || s.nr || ')') where id = r.id;
    v_ref := r.id; v_label := 'Ursache in ' || r.nr || ' (D4)';
  else
    raise exception 'Unbekanntes Ziel' using errcode = '23514';
  end if;
  perform set_config('allican.live_op', 'on', true);
  insert into public.live_takeovers (org_id, session_id, card_id, target, ref_id, created_by)
  values (s.org_id, s.id, c.id, p_target, v_ref, public.actor_name(s.org_id));
  perform public.audit_append(s.org_id, null, 'live', s.id::text, s.nr, 'update', jsonb_build_object('card', c.id, 'target', p_target, 'ref', v_ref),
    'Karte übernommen: ' || v_label);
  return jsonb_build_object('target', p_target, 'ref', v_ref);
end $$;

-- ---------- Beitritt sperren ----------
create or replace function public.live_session_set_join_lock(p_session uuid, p_locked boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.live_sessions := public.live_session_for_edit(p_session);
begin
  if s.join_locked = coalesce(p_locked, true) then return; end if;
  perform set_config('allican.live_op', 'on', true);
  update public.live_sessions set join_locked = coalesce(p_locked, true), updated_at = now() where id = s.id;
  perform public.audit_append(s.org_id, null, 'live', s.id::text, s.nr, 'update', jsonb_build_object('join_locked', coalesce(p_locked, true)),
    case when coalesce(p_locked, true) then 'Beitritt gesperrt' else 'Beitritt wieder freigegeben' end);
end $$;

create or replace function public.live_join(p_code text, p_token_hash text, p_nickname text default '')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.live_sessions; v_nick text := btrim(regexp_replace(coalesce(p_nickname, ''), '[[:cntrl:][:space:]]+', ' ', 'g')); v_active int; v_total int; v_no int;
begin
  if not public.is_operator() then raise exception 'Nur für den Server' using errcode = '42501'; end if;
  if char_length(regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g')) <> 8 then return jsonb_build_object('result', 'ungueltig'); end if;
  select ls.* into s from public.live_sessions ls join public.organizations o on o.id = ls.org_id and o.active
   where ls.code_hash = public.device_code_hash(p_code) and ls.status = 'offen' and ls.expires_at > now() for update of ls;
  if s.id is null then return jsonb_build_object('result', 'ungueltig'); end if;
  if s.join_locked then return jsonb_build_object('result', 'gesperrt'); end if;
  select count(*) filter (where removed_at is null and left_at is null), count(*), coalesce(max(no), 0) + 1
    into v_active, v_total, v_no from public.live_participants where session_id = s.id;
  if v_active >= s.max_participants or v_total >= s.max_participants * 4 then return jsonb_build_object('result', 'voll'); end if;
  perform set_config('allican.live_op', 'on', true);
  insert into public.live_participants (org_id, session_id, no, nickname, token_hash) values (s.org_id, s.id, v_no, left(v_nick, 30), p_token_hash);
  return jsonb_build_object('result', 'ok', 'title', s.title, 'kind', s.kind, 'no', v_no);
end $$;

-- ---------- Punkte: eine Gruppe zählt als eine Karte ----------
create or replace function public.live_vote(p_token_hash text, p_card uuid, p_on boolean)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.live_participants; b public.live_boards; c public.live_cards; v_active boolean;
begin
  if not public.is_operator() then raise exception 'Nur für den Server' using errcode = '42501'; end if;
  p := public.live_guest_lock(p_token_hash);
  if p.id is null then return jsonb_build_object('result', 'beendet'); end if;
  select * into b from public.live_boards where session_id = p.session_id;
  if b.session_id is null or b.phase <> 'punkte' then return jsonb_build_object('result', 'phase'); end if;
  select * into c from public.live_cards where id = p_card and session_id = p.session_id and hidden_at is null;
  if c.id is null then return jsonb_build_object('result', 'ungueltig'); end if;
  if c.group_card is not null then select * into c from public.live_cards where id = c.group_card; end if;
  select exists (select 1 from public.live_votes m join public.live_cards k on k.id = m.card_id
                  where coalesce(k.group_card, k.id) = c.id and m.participant_id = p.id and m.revoked_at is null) into v_active;
  perform set_config('allican.live_op', 'on', true);
  if not coalesce(p_on, false) then
    update public.live_votes m set revoked_at = now() from public.live_cards k
     where k.id = m.card_id and coalesce(k.group_card, k.id) = c.id and m.participant_id = p.id and m.revoked_at is null;
    return jsonb_build_object('result', 'ok');
  end if;
  if v_active then return jsonb_build_object('result', 'ok'); end if;
  if public.live_board_votes(p.session_id, p.id) >= b.points then return jsonb_build_object('result', 'punkte'); end if;
  if (select count(*) from public.live_votes where session_id = p.session_id and participant_id = p.id) >= 200 then
    return jsonb_build_object('result', 'limit');
  end if;
  insert into public.live_votes (org_id, session_id, card_id, participant_id) values (p.org_id, p.session_id, c.id, p.id);
  return jsonb_build_object('result', 'ok');
end $$;

-- ---------- Row Level Security, Löschsperre, Rechte ----------
alter table public.live_takeovers enable row level security;
drop trigger if exists live_takeovers_no_delete on public.live_takeovers;
create trigger live_takeovers_no_delete before delete on public.live_takeovers for each row execute function public.no_delete();
select public.core_harden('public.live_takeovers');
do $$
declare f text;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.live_takeovers from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on public.live_takeovers from authenticated;
    grant select (join_locked) on public.live_sessions to authenticated;
  end if;
  foreach f in array array['public.live_card_group(uuid, uuid[], text)', 'public.live_card_ungroup(uuid)', 'public.live_card_set_quadrant(uuid, text)',
                           'public.live_card_takeover(uuid, text, text, text, date, uuid)', 'public.live_session_set_join_lock(uuid, boolean)',
                           'public.live_board_advance(uuid, text)', 'public.live_card_set_hidden(uuid, boolean)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  foreach f in array array['public.live_join(text, text, text)', 'public.live_vote(text, uuid, boolean)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  foreach f in array array['public.live_board_votes(uuid, uuid)', 'public.live_board_json(uuid, uuid)', 'public.measures_workshop_ref()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;

select public.live_watch('public.live_takeovers', 'sitzungen');
