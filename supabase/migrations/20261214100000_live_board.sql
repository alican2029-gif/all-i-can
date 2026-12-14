-- =====================================================================================================
-- ALL I CAN · Workshop-Board (Phase C, 4c-1) · Wiederholbar.
--   · Neue Sitzungsart „board“ auf den Live-Sitzungen aus 4b: live_boards (Spalten, Phase, Punkte), live_cards, live_votes.
--   · Ablauf nur vorwärts: sammeln (verdeckt) → aufgedeckt → punkte → ergebnis.
--   · Anonym: kein Browser liest live_cards / live_votes. Alles geht durch live_board_json, das nie eine
--     Teilnehmer-Kennung ausgibt. Verdeckt sieht ein Gast nur die eigenen Karten, die Moderation nur Anzahlen.
--   · 1 Punkt je Karte (partieller Unique-Index auf aktive Stimmen), Punkte je Person standardmäßig 3.
--   · Nie löschen: Karten werden ausgeblendet (Autor oder Moderation), Stimmen zurückgenommen.
--   · Gäste nur über den eigenen Server (service_role); anon hat keine Rechte.
--   · Audit (Typ 'live'): Board angelegt, Phasenwechsel, Karte aus-/eingeblendet – ohne Kartentext, ohne Verfasser.
-- VORAUSSETZUNG: Migration live_sessions (4b).
-- =====================================================================================================

alter table public.live_sessions drop constraint if exists live_sessions_kind_check;
alter table public.live_sessions add constraint live_sessions_kind_check check (kind in ('warteraum', 'board', 'quiz', 'qa', 'puls'));   -- 'quiz' seit 4d-1, 'qa' seit 4e-1, 'puls' seit 4e-2, nötig für den erneuten Lauf auf befüllter DB

-- ---------- Tabellen ----------
create table if not exists public.live_boards (
  session_id uuid primary key references public.live_sessions (id) on delete restrict,
  org_id     uuid not null references public.organizations (id) on delete restrict,
  layout     text not null default 'spalten' check (layout in ('spalten')),   -- 4c-2: weitere Ansichten
  columns    jsonb not null check (jsonb_typeof(columns) = 'array' and jsonb_array_length(columns) between 2 and 5),
  points     integer not null default 3 check (points between 1 and 10),
  phase      text not null default 'sammeln' check (phase in ('sammeln', 'aufgedeckt', 'punkte', 'ergebnis')),
  phase_at   timestamptz not null default now()
);

create table if not exists public.live_cards (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations (id) on delete restrict,
  session_id     uuid not null references public.live_boards (session_id) on delete restrict,
  participant_id uuid not null references public.live_participants (id) on delete restrict,
  column_no      integer not null check (column_no between 1 and 5),
  text           text not null check (char_length(text) between 1 and 300),
  created_at     timestamptz not null default now(),
  hidden_at      timestamptz,
  hidden_source  text not null default '' check (hidden_source in ('', 'autor', 'moderation')),
  hidden_by      text not null default '',   -- nur bei der Moderation ein Name
  check ((hidden_at is null) = (hidden_source = ''))
);
create index if not exists live_cards_session_idx on public.live_cards (session_id);

create table if not exists public.live_votes (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations (id) on delete restrict,
  session_id     uuid not null references public.live_boards (session_id) on delete restrict,
  card_id        uuid not null references public.live_cards (id) on delete restrict,
  participant_id uuid not null references public.live_participants (id) on delete restrict,
  created_at     timestamptz not null default now(),
  revoked_at     timestamptz
);
create unique index if not exists live_votes_active_uq on public.live_votes (card_id, participant_id) where revoked_at is null;
create index if not exists live_votes_session_idx on public.live_votes (session_id, participant_id);

-- Schreiben nur über Funktionen (live_rpc_guard aus 4b); Inhalte bleiben unverändert
create or replace function public.live_card_immutable() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if (new.org_id, new.session_id, new.participant_id, new.column_no, new.text, new.created_at)
     is distinct from (old.org_id, old.session_id, old.participant_id, old.column_no, old.text, old.created_at) then
    raise exception 'Karten sind unveränderlich – nur aus- und einblenden' using errcode = '42501';
  end if;
  return new;
end $$;
create or replace function public.live_vote_immutable() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if old.revoked_at is not null
     or (new.org_id, new.session_id, new.card_id, new.participant_id, new.created_at)
        is distinct from (old.org_id, old.session_id, old.card_id, old.participant_id, old.created_at) then
    raise exception 'Stimmen sind unveränderlich – nur einmal zurücknehmen' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.live_boards;
create trigger ab_guard before insert or update on public.live_boards for each row execute function public.live_rpc_guard();
drop trigger if exists ab_guard on public.live_cards;
create trigger ab_guard before insert or update on public.live_cards for each row execute function public.live_rpc_guard();
drop trigger if exists ab_guard on public.live_votes;
create trigger ab_guard before insert or update on public.live_votes for each row execute function public.live_rpc_guard();
drop trigger if exists ac_immutable on public.live_cards;
create trigger ac_immutable before update on public.live_cards for each row execute function public.live_card_immutable();
drop trigger if exists ac_immutable on public.live_votes;
create trigger ac_immutable before update on public.live_votes for each row execute function public.live_vote_immutable();

-- ---------- Die eine Sicht auf das Board ----------
-- p_participant null = Moderation. Gibt nie participant_id, Spitzname oder Zeitpunkte aus.
create or replace function public.live_board_json(p_session uuid, p_participant uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare b public.live_boards; v_mod boolean := p_participant is null; v_cards jsonb; v_counts jsonb; v_used int; v_votes int;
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
           || case when v_mod then case when c.hidden_at is null then '{}'::jsonb else '{"hidden":true}'::jsonb end
                   else jsonb_build_object('is_mine', c.participant_id = p_participant) end
           || case when not v_mod and b.phase in ('punkte', 'ergebnis') then jsonb_build_object('voted', exists (
                   select 1 from public.live_votes m where m.card_id = c.id and m.participant_id = p_participant and m.revoked_at is null))
                   else '{}'::jsonb end
           || case when b.phase = 'ergebnis' and c.hidden_at is null then jsonb_build_object('points', v.n) else '{}'::jsonb end as card
      from public.live_cards c
      cross join lateral (select count(*)::int as n from public.live_votes l where l.card_id = c.id and l.revoked_at is null) v
     where c.session_id = p_session
       and case
             when b.phase = 'sammeln' then not v_mod and c.participant_id = p_participant and c.hidden_at is null
             when b.phase = 'aufgedeckt' and v_mod then c.hidden_source <> 'autor'
             else c.hidden_at is null
           end
  ) x;

  select count(*) filter (where m.participant_id = p_participant), count(*) into v_used, v_votes
    from public.live_votes m join public.live_cards c on c.id = m.card_id and c.hidden_at is null
   where m.session_id = p_session and m.revoked_at is null;

  return jsonb_build_object('phase', b.phase, 'layout', b.layout, 'columns', b.columns, 'points', b.points, 'counts', v_counts, 'cards', v_cards)
    || case when v_mod then jsonb_build_object('votes', v_votes) else jsonb_build_object('left', greatest(b.points - v_used, 0)) end;
end $$;

-- ---------- Moderation ----------
create or replace function public.live_board_create(p_org uuid, p_title text, p_minutes integer, p_columns text[], p_points integer default 3)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_cols text[]; v_r jsonb; v_id uuid;
begin
  if not public.live_can_moderate(p_org) then raise exception 'Live-Sitzungen starten ab „Bearbeiten“, nicht am Tablet' using errcode = '42501'; end if;
  select array_agg(btrim(regexp_replace(coalesce(c, ''), '[[:cntrl:][:space:]]+', ' ', 'g')) order by i)
    into v_cols from unnest(p_columns) with ordinality u(c, i);
  if coalesce(cardinality(v_cols), 0) not between 2 and 5 then raise exception 'Ein Board hat 2 bis 5 Spalten' using errcode = '23514'; end if;
  if exists (select 1 from unnest(v_cols) c where char_length(c) not between 1 and 40) then raise exception 'Spaltentitel: 1 bis 40 Zeichen' using errcode = '23514'; end if;
  if (select count(distinct lower(c)) from unnest(v_cols) c) <> cardinality(v_cols) then raise exception 'Spaltentitel doppelt' using errcode = '23514'; end if;
  if p_points is null or p_points not between 1 and 10 then raise exception 'Punkte je Person: 1 bis 10' using errcode = '23514'; end if;
  v_r := public.live_session_create(p_org, p_title, p_minutes);
  v_id := (v_r->>'id')::uuid;
  perform set_config('allican.live_op', 'on', true);
  update public.live_sessions set kind = 'board' where id = v_id;
  insert into public.live_boards (session_id, org_id, columns, points) values (v_id, p_org, to_jsonb(v_cols), p_points);
  perform public.audit_append(p_org, null, 'live', v_id::text, v_r->>'nr', 'update', jsonb_build_object('columns', to_jsonb(v_cols), 'points', p_points),
    'Workshop-Board angelegt: ' || array_to_string(v_cols, ' | ') || ' (' || p_points || ' Punkte je Person)');
  return v_r;
end $$;

-- Auch für beendete Sitzungen (Ergebnis nachlesen); was verdeckt war, bleibt verdeckt
create or replace function public.live_board_view(p_session uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s public.live_sessions;
begin
  select * into s from public.live_sessions where id = p_session;
  if s.id is null or not public.live_can_moderate(s.org_id) then raise exception 'Live-Sitzung nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  return public.live_board_json(s.id, null);
end $$;

-- p_to ist die gewünschte nächste Phase: ein doppelter Klick überspringt nichts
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
  select count(*) into v_votes from public.live_votes m join public.live_cards c on c.id = m.card_id and c.hidden_at is null
   where m.session_id = s.id and m.revoked_at is null;
  perform set_config('allican.live_op', 'on', true);
  update public.live_boards set phase = p_to, phase_at = now() where session_id = s.id;
  perform public.audit_append(s.org_id, null, 'live', s.id::text, s.nr, 'status',
    jsonb_build_object('phase', p_to, 'cards', v_cards, 'votes', v_votes),
    case p_to when 'aufgedeckt' then 'Karten aufgedeckt (' || v_cards || ')'
              when 'punkte' then 'Punktevergabe gestartet (' || v_cards || ' Karten)'
              else 'Ergebnis gezeigt (' || v_votes || ' Punkte vergeben)' end);
  return p_to;
end $$;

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

-- ---------- Gäste: nur der eigene Server (service_role) ----------
-- Beigetretene Person einer offenen Sitzung; sperrt die Sitzung (gleiche Reihenfolge wie die Moderation)
create or replace function public.live_guest_lock(p_token_hash text)
returns public.live_participants language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.live_participants; s public.live_sessions;
begin
  select * into p from public.live_participants where token_hash = p_token_hash;
  if p.id is null then return null; end if;
  select ls.* into s from public.live_sessions ls join public.organizations o on o.id = ls.org_id and o.active
   where ls.id = p.session_id and ls.status = 'offen' and ls.expires_at > now() for update of ls;
  if s.id is null then return null; end if;
  select * into p from public.live_participants where id = p.id and left_at is null and removed_at is null;
  return p;
end $$;

create or replace function public.live_card_add(p_token_hash text, p_column integer, p_text text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.live_participants; b public.live_boards; v_text text := btrim(regexp_replace(coalesce(p_text, ''), '[[:cntrl:][:space:]]+', ' ', 'g'));
        v_own int; v_own_all int; v_all int; v_total int;
begin
  if not public.is_operator() then raise exception 'Nur für den Server' using errcode = '42501'; end if;
  p := public.live_guest_lock(p_token_hash);
  if p.id is null then return jsonb_build_object('result', 'beendet'); end if;
  select * into b from public.live_boards where session_id = p.session_id;
  if b.session_id is null or b.phase <> 'sammeln' then return jsonb_build_object('result', 'phase'); end if;
  if char_length(v_text) not between 1 and 300 or p_column is null or p_column not between 1 and jsonb_array_length(b.columns) then
    return jsonb_build_object('result', 'ungueltig');
  end if;
  select count(*) filter (where participant_id = p.id and hidden_at is null), count(*) filter (where participant_id = p.id),
         count(*) filter (where hidden_at is null), count(*)
    into v_own, v_own_all, v_all, v_total from public.live_cards where session_id = p.session_id;
  if v_own >= 20 or v_own_all >= 60 then return jsonb_build_object('result', 'limit'); end if;
  if v_all >= 300 or v_total >= 900 then return jsonb_build_object('result', 'voll'); end if;
  perform set_config('allican.live_op', 'on', true);
  insert into public.live_cards (org_id, session_id, participant_id, column_no, text) values (p.org_id, p.session_id, p.id, p_column, v_text);
  return jsonb_build_object('result', 'ok');
end $$;

-- Eigene Karte zurückziehen, solange sie noch verdeckt ist
create or replace function public.live_card_withdraw(p_token_hash text, p_card uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.live_participants; b public.live_boards; c public.live_cards;
begin
  if not public.is_operator() then raise exception 'Nur für den Server' using errcode = '42501'; end if;
  p := public.live_guest_lock(p_token_hash);
  if p.id is null then return jsonb_build_object('result', 'beendet'); end if;
  select * into b from public.live_boards where session_id = p.session_id;
  if b.session_id is null or b.phase <> 'sammeln' then return jsonb_build_object('result', 'phase'); end if;
  select * into c from public.live_cards where id = p_card and participant_id = p.id;
  if c.id is null then return jsonb_build_object('result', 'ungueltig'); end if;
  if c.hidden_at is null then
    perform set_config('allican.live_op', 'on', true);
    update public.live_cards set hidden_at = now(), hidden_source = 'autor' where id = c.id;
  end if;
  return jsonb_build_object('result', 'ok');
end $$;

create or replace function public.live_vote(p_token_hash text, p_card uuid, p_on boolean)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.live_participants; b public.live_boards; c public.live_cards; v_active uuid; v_used int;
begin
  if not public.is_operator() then raise exception 'Nur für den Server' using errcode = '42501'; end if;
  p := public.live_guest_lock(p_token_hash);
  if p.id is null then return jsonb_build_object('result', 'beendet'); end if;
  select * into b from public.live_boards where session_id = p.session_id;
  if b.session_id is null or b.phase <> 'punkte' then return jsonb_build_object('result', 'phase'); end if;
  select * into c from public.live_cards where id = p_card and session_id = p.session_id and hidden_at is null;
  if c.id is null then return jsonb_build_object('result', 'ungueltig'); end if;
  select id into v_active from public.live_votes where card_id = c.id and participant_id = p.id and revoked_at is null;
  perform set_config('allican.live_op', 'on', true);
  if not coalesce(p_on, false) then
    update public.live_votes set revoked_at = now() where id = v_active;
    return jsonb_build_object('result', 'ok');
  end if;
  if v_active is not null then return jsonb_build_object('result', 'ok'); end if;
  select count(*) into v_used from public.live_votes m join public.live_cards k on k.id = m.card_id and k.hidden_at is null
   where m.session_id = p.session_id and m.participant_id = p.id and m.revoked_at is null;
  if v_used >= b.points then return jsonb_build_object('result', 'punkte'); end if;
  if (select count(*) from public.live_votes where session_id = p.session_id and participant_id = p.id) >= 200 then
    return jsonb_build_object('result', 'limit');
  end if;
  insert into public.live_votes (org_id, session_id, card_id, participant_id) values (p.org_id, p.session_id, c.id, p.id);
  return jsonb_build_object('result', 'ok');
end $$;

-- Stand für den Gast (4b), bei einem Board mit dessen Sicht
create or replace function public.live_state(p_token_hash text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare p public.live_participants; s public.live_sessions;
begin
  if not public.is_operator() then raise exception 'Nur für den Server' using errcode = '42501'; end if;
  select * into p from public.live_participants where token_hash = p_token_hash;
  if p.id is null or p.left_at is not null then return jsonb_build_object('state', 'unbekannt'); end if;
  if p.removed_at is not null then return jsonb_build_object('state', 'entfernt'); end if;
  select ls.* into s from public.live_sessions ls join public.organizations o on o.id = ls.org_id and o.active where ls.id = p.session_id;
  if s.id is null or s.status = 'beendet' then return jsonb_build_object('state', 'beendet'); end if;
  if s.expires_at <= now() then return jsonb_build_object('state', 'abgelaufen'); end if;
  return jsonb_build_object('state', 'offen', 'title', s.title, 'kind', s.kind, 'no', p.no, 'nickname', p.nickname,
    'count', (select count(*) from public.live_participants x where x.session_id = s.id and x.removed_at is null and x.left_at is null))
    || case when s.kind = 'board' then jsonb_build_object('board', public.live_board_json(s.id, p.id)) else '{}'::jsonb end;
end $$;

-- ---------- Row Level Security, Löschsperre, Rechte ----------
do $$
declare f text; t text;
begin
  -- Kein Direktzugriff: RLS ohne Policy und keine Tabellenrechte, gelesen wird nur über live_board_json
  foreach t in array array['public.live_boards', 'public.live_cards', 'public.live_votes'] loop
    execute format('alter table %s enable row level security', t);
    execute format('drop trigger if exists %I on %s', split_part(t, '.', 2) || '_no_delete', t);
    execute format('create trigger %I before delete on %s for each row execute function public.no_delete()', split_part(t, '.', 2) || '_no_delete', t);
    perform public.core_harden(t::regclass);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on %s from anon', t); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on %s from authenticated', t); end if;
  end loop;
  -- Moderation: angemeldete Personen
  foreach f in array array['public.live_board_create(uuid, text, integer, text[], integer)', 'public.live_board_view(uuid)',
                           'public.live_board_advance(uuid, text)', 'public.live_card_set_hidden(uuid, boolean)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- Gäste: nur service_role
  foreach f in array array['public.live_card_add(text, integer, text)', 'public.live_card_withdraw(text, uuid)',
                           'public.live_vote(text, uuid, boolean)', 'public.live_state(text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- interne Bausteine
  foreach f in array array['public.live_board_json(uuid, uuid)', 'public.live_guest_lock(text)',
                           'public.live_card_immutable()', 'public.live_vote_immutable()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;

-- ---------- Live für die Moderation (Kanal aus 4a) ----------
select public.live_watch('public.live_boards', 'sitzungen');
select public.live_watch('public.live_cards', 'sitzungen');
select public.live_watch('public.live_votes', 'sitzungen');
