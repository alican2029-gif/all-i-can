-- =====================================================================================================
-- ALL I CAN · Anonyme Q&A mit Beamer-Schutz (Phase C, 4e-1) · Wiederholbar.
--   · Neue Sitzungsart „qa“: live_qa, live_questions, live_question_votes, live_qa_takeovers.
--   · Freigabe-Modus (Standard an): neue Fragen „wartet“. Die normale Sicht (Moderation und Beamer) enthält von
--     wartenden und ausgeblendeten Fragen nur die Anzahl; Texte nur über live_qa_pending / live_qa_hidden.
--   · Anonym: keine Teilnehmer-Kennung verlässt die Datenbank; Gäste sehen nur is_mine und die eigene Stimme.
--   · Nie löschen. Datenschutz: abgelehnte/ausgeblendete Fragen lassen sich endgültig schwärzen (Text wird ersetzt).
--   · Übernahme als Maßnahme (Bezug „workshop“), höchstens einmal je Frage.
--   · Audit (Typ 'live') ohne Fragentext und ohne Absender.
--   · Kein Direktzugriff auf die Tabellen; Gäste nur über den eigenen Server (service_role); anon hat keine Rechte.
-- VORAUSSETZUNG: Migrationen bis quiz_wirksamkeit (4d-2).
-- =====================================================================================================

alter table public.live_sessions drop constraint if exists live_sessions_kind_check;
alter table public.live_sessions add constraint live_sessions_kind_check check (kind in ('warteraum', 'board', 'quiz', 'qa', 'puls'));

-- ---------- Tabellen ----------
create table if not exists public.live_qa (
  session_id     uuid primary key references public.live_sessions (id) on delete restrict,
  org_id         uuid not null references public.organizations (id) on delete restrict,
  moderated      boolean not null default true,
  accepting      boolean not null default true,
  max_per_person integer not null default 5 check (max_per_person between 1 and 20),
  max_total      integer not null default 100 check (max_total between 1 and 500),
  pause_seconds  integer not null default 10 check (pause_seconds between 0 and 600)
);

create table if not exists public.live_questions (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations (id) on delete restrict,
  session_id     uuid not null references public.live_qa (session_id) on delete restrict,
  participant_id uuid not null references public.live_participants (id) on delete restrict,
  no             integer not null check (no >= 1),
  text           text not null check (char_length(text) between 5 and 350),
  status         text not null check (status in ('wartet', 'offen', 'beantwortet', 'ausgeblendet')),
  hidden_source  text not null default '' check (hidden_source in ('', 'autor', 'moderation')),
  hidden_by      text not null default '',
  created_at     timestamptz not null default now(),
  released_at    timestamptz,
  answered_at    timestamptz,
  redacted_at    timestamptz,
  unique (session_id, no),
  check ((status = 'ausgeblendet') = (hidden_source <> '')),
  check (redacted_at is null or status = 'ausgeblendet')
);

create table if not exists public.live_question_votes (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations (id) on delete restrict,
  session_id     uuid not null references public.live_qa (session_id) on delete restrict,
  question_id    uuid not null references public.live_questions (id) on delete restrict,
  participant_id uuid not null references public.live_participants (id) on delete restrict,
  created_at     timestamptz not null default now(),
  revoked_at     timestamptz
);
create unique index if not exists live_question_votes_uq on public.live_question_votes (question_id, participant_id) where revoked_at is null;
create index if not exists live_question_votes_session_idx on public.live_question_votes (session_id);

create table if not exists public.live_qa_takeovers (
  question_id uuid primary key references public.live_questions (id) on delete restrict,
  org_id      uuid not null references public.organizations (id) on delete restrict,
  session_id  uuid not null references public.live_qa (session_id) on delete restrict,
  ref_id      uuid not null,
  created_at  timestamptz not null default now(),
  created_by  text not null
);
create index if not exists live_qa_takeovers_session_idx on public.live_qa_takeovers (session_id);

-- ---------- Unveränderlichkeit ----------
create or replace function public.live_question_immutable() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if old.redacted_at is not null then raise exception 'Eine geschwärzte Frage ist unveränderlich' using errcode = '42501'; end if;
  if (new.id, new.org_id, new.session_id, new.participant_id, new.no, new.created_at)
     is distinct from (old.id, old.org_id, old.session_id, old.participant_id, old.no, old.created_at) then
    raise exception 'Fragen sind unveränderlich' using errcode = '42501';
  end if;
  -- Die einzige erlaubte Textänderung: Schwärzen einer ausgeblendeten Frage mit dem festen Platzhalter
  if (new.text is distinct from old.text or new.redacted_at is not null)
     and not (old.status = 'ausgeblendet' and new.status = 'ausgeblendet' and new.redacted_at is not null
              and new.hidden_source = old.hidden_source and new.text = '[Inhalt aus Datenschutz-/Moderationsgründen entfernt]') then
    raise exception 'Der Text einer Frage ist unveränderlich (nur Schwärzen nach dem Ausblenden)' using errcode = '42501';
  end if;
  return new;
end $$;
create or replace function public.live_question_vote_immutable() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if old.revoked_at is not null
     or (new.id, new.org_id, new.session_id, new.question_id, new.participant_id, new.created_at)
        is distinct from (old.id, old.org_id, old.session_id, old.question_id, old.participant_id, old.created_at) then
    raise exception 'Stimmen lassen sich nur zurücknehmen' using errcode = '42501';
  end if;
  return new;
end $$;
create or replace function public.live_qa_takeover_immutable() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'Übernahmen sind unveränderlich' using errcode = '42501';
end $$;

do $$
declare t text;
begin
  foreach t in array array['public.live_qa', 'public.live_questions', 'public.live_question_votes', 'public.live_qa_takeovers'] loop
    execute format('drop trigger if exists ab_guard on %s', t);
    execute format('create trigger ab_guard before insert or update on %s for each row execute function public.live_rpc_guard()', t);
  end loop;
end $$;
drop trigger if exists ac_immutable on public.live_questions;
create trigger ac_immutable before update on public.live_questions for each row execute function public.live_question_immutable();
drop trigger if exists ac_immutable on public.live_question_votes;
create trigger ac_immutable before update on public.live_question_votes for each row execute function public.live_question_vote_immutable();
drop trigger if exists ac_immutable on public.live_qa_takeovers;
create trigger ac_immutable before update on public.live_qa_takeovers for each row execute function public.live_qa_takeover_immutable();

-- ---------- Maßnahmen: Bezug „workshop“ gilt auch für Q&A-Sitzungen (ersetzt 4c-2) ----------
create or replace function public.measures_workshop_ref() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.ref_type = 'workshop'
     and not exists (select 1 from public.live_boards b where b.org_id = new.org_id and b.session_id::text = new.ref_id)
     and not exists (select 1 from public.live_qa a where a.org_id = new.org_id and a.session_id::text = new.ref_id) then
    raise exception 'Maßnahme: Workshop unbekannt' using errcode = '23503';
  end if;
  return new;
end $$;

-- Sitzung beendet: Zähler ins Protokoll
create or replace function public.live_qa_on_end() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare c record; v_votes int;
begin
  if not exists (select 1 from public.live_qa where session_id = new.id) then return new; end if;
  select count(*) as n, count(*) filter (where status = 'offen') as offen, count(*) filter (where status = 'beantwortet') as beantwortet,
         count(*) filter (where status = 'ausgeblendet') as aus, count(*) filter (where status = 'wartet') as wartet
    into c from public.live_questions where session_id = new.id;
  select count(*) into v_votes from public.live_question_votes where session_id = new.id and revoked_at is null;
  perform public.audit_append(new.org_id, null, 'live', new.id::text, new.nr, 'status',
    jsonb_build_object('questions', c.n, 'open', c.offen, 'answered', c.beantwortet, 'hidden', c.aus, 'waiting', c.wartet, 'votes', v_votes),
    'Q&A beendet: ' || c.n || ' Fragen (' || c.offen || ' offen, ' || c.beantwortet || ' beantwortet, ' || c.aus || ' ausgeblendet, '
    || c.wartet || ' ungeprüft), ' || v_votes || ' Stimmen');
  return new;
end $$;
drop trigger if exists zz_qa_end on public.live_sessions;
create trigger zz_qa_end after update of status on public.live_sessions for each row
  when (old.status = 'offen' and new.status = 'beendet') execute function public.live_qa_on_end();

-- ---------- Die eine Sicht auf die Q&A ----------
-- p_participant null = Moderation und Beamer: wartende/ausgeblendete Fragen nur als Anzahl.
create or replace function public.live_qa_json(p_session uuid, p_participant uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a public.live_qa; v_mod boolean := p_participant is null; v_list jsonb;
begin
  select * into a from public.live_qa where session_id = p_session;
  if a.session_id is null then return null; end if;

  select coalesce(jsonb_agg(
           jsonb_build_object('id', q.id, 'text', q.text, 'status', q.status, 'votes', v.n)
           || case when v_mod then
                jsonb_build_object('no', q.no)
                || case when t.ref_id is null then '{}'::jsonb else jsonb_build_object('link', jsonb_build_object('ref', t.ref_id,
                     'code', 'M-' || upper(left(t.ref_id::text, 8)), 'label', (select m.title from public.measures m where m.id = t.ref_id and not m.removed))) end
              else jsonb_build_object('is_mine', q.participant_id = p_participant,
                     'voted', exists (select 1 from public.live_question_votes m where m.question_id = q.id and m.participant_id = p_participant and m.revoked_at is null),
                     'withdrawable', q.participant_id = p_participant and q.status = 'offen' and t.ref_id is null) end
           order by (q.status = 'beantwortet'), case when q.status = 'offen' then v.n end desc, case when q.status = 'offen' then q.no end, q.answered_at desc, q.no), '[]'::jsonb)
    into v_list
    from public.live_questions q
    cross join lateral (select count(*)::int as n from public.live_question_votes l where l.question_id = q.id and l.revoked_at is null) v
    left join public.live_qa_takeovers t on t.question_id = q.id
   where q.session_id = p_session and q.status in ('offen', 'beantwortet');

  return jsonb_build_object('moderated', a.moderated, 'accepting', a.accepting, 'questions', v_list)
    || case when v_mod then jsonb_build_object(
         'waiting', (select count(*) from public.live_questions where session_id = p_session and status = 'wartet'),
         'hidden', (select count(*) from public.live_questions where session_id = p_session and status = 'ausgeblendet'))
       else jsonb_build_object(
         'left', greatest(a.max_per_person - (select count(*) from public.live_questions where session_id = p_session and participant_id = p_participant), 0),
         'own', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'text', q.text,
                    'status', case when q.status = 'wartet' then 'wartet' when q.released_at is null then 'abgelehnt' else 'ausgeblendet' end,
                    'withdrawable', q.status = 'wartet') order by q.no)
                  from public.live_questions q where q.session_id = p_session and q.participant_id = p_participant
                   and (q.status = 'wartet' or (q.status = 'ausgeblendet' and q.hidden_source = 'moderation'))), '[]'::jsonb)) end;
end $$;

-- ---------- Moderation ----------
create or replace function public.live_qa_create(p_org uuid, p_title text, p_minutes integer default 120, p_moderated boolean default true)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_r jsonb; v_id uuid; v_mod boolean := coalesce(p_moderated, true);
begin
  if not public.live_can_moderate(p_org) then raise exception 'Live-Sitzungen starten ab „Bearbeiten“, nicht am Tablet' using errcode = '42501'; end if;
  v_r := public.live_session_create(p_org, p_title, p_minutes);
  v_id := (v_r->>'id')::uuid;
  perform set_config('allican.live_op', 'on', true);
  update public.live_sessions set kind = 'qa' where id = v_id;
  insert into public.live_qa (session_id, org_id, moderated) values (v_id, p_org, v_mod);
  perform public.audit_append(p_org, null, 'live', v_id::text, v_r->>'nr', 'update', jsonb_build_object('moderated', v_mod),
    'Q&A angelegt (Freigabe-Modus ' || case when v_mod then 'an' else 'aus' end || ')');
  return v_r;
end $$;

-- Sitzung lesen (auch nach dem Ende); fremde, fehlende oder ohne Q&A: gleiche Meldung
create or replace function public.live_qa_session(p_session uuid) returns public.live_sessions
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.live_sessions;
begin
  select * into s from public.live_sessions where id = p_session;
  if s.id is null or not public.live_can_moderate(s.org_id) or not exists (select 1 from public.live_qa where session_id = s.id) then
    raise exception 'Live-Sitzung nicht gefunden oder keine Berechtigung' using errcode = '42501';
  end if;
  return s;
end $$;

create or replace function public.live_qa_view(p_session uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.live_sessions := public.live_qa_session(p_session);
begin
  return public.live_qa_json(s.id, null);
end $$;

-- Prüfliste: ungeprüfte Texte nur auf ausdrücklichen Aufruf
create or replace function public.live_qa_pending(p_session uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.live_sessions := public.live_qa_session(p_session);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'no', no, 'text', text) order by no)
                     from public.live_questions where session_id = s.id and status = 'wartet'), '[]'::jsonb);
end $$;

create or replace function public.live_qa_hidden(p_session uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.live_sessions := public.live_qa_session(p_session);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'no', no, 'text', text, 'redacted', redacted_at is not null,
                            'reason', case when hidden_source = 'autor' then 'zurueckgezogen' when released_at is null then 'abgelehnt' else 'ausgeblendet' end) order by no)
                     from public.live_questions where session_id = s.id and status = 'ausgeblendet'), '[]'::jsonb);
end $$;

create or replace function public.live_qa_set_moderated(p_session uuid, p_moderated boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.live_sessions := public.live_session_for_edit(p_session); a public.live_qa; v boolean := coalesce(p_moderated, true);
begin
  select * into a from public.live_qa where session_id = s.id for update;
  if a.session_id is null then raise exception 'Diese Sitzung hat keine Q&A' using errcode = '23514'; end if;
  if a.moderated = v then return; end if;
  perform set_config('allican.live_op', 'on', true);
  update public.live_qa set moderated = v where session_id = s.id;   -- wartende Fragen bleiben wartend
  perform public.audit_append(s.org_id, null, 'live', s.id::text, s.nr, 'update', jsonb_build_object('moderated', v),
    'Freigabe-Modus ' || case when v then 'eingeschaltet' else 'ausgeschaltet' end);
end $$;

create or replace function public.live_qa_set_accepting(p_session uuid, p_accepting boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.live_sessions := public.live_session_for_edit(p_session); a public.live_qa; v boolean := coalesce(p_accepting, false);
begin
  select * into a from public.live_qa where session_id = s.id for update;
  if a.session_id is null then raise exception 'Diese Sitzung hat keine Q&A' using errcode = '23514'; end if;
  if a.accepting = v then return; end if;
  perform set_config('allican.live_op', 'on', true);
  update public.live_qa set accepting = v where session_id = s.id;
  perform public.audit_append(s.org_id, null, 'live', s.id::text, s.nr, 'update', jsonb_build_object('accepting', v),
    case when v then 'Annahme von Fragen geöffnet' else 'Annahme von Fragen geschlossen' end);
end $$;

-- Statuswechsel. Ablehnen und Ausblenden gehen auch nach dem Ende (Datenschutz), alles andere nur bei offener Sitzung.
create or replace function public.live_question_set(p_question uuid, p_action text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare q public.live_questions; s public.live_sessions; v_to text; v_label text;
begin
  select * into q from public.live_questions where id = p_question;
  select * into s from public.live_sessions where id = q.session_id for update;
  if s.id is null or not public.live_can_moderate(s.org_id) then raise exception 'Live-Sitzung nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if p_action is null or p_action not in ('freigeben', 'ablehnen', 'beantwortet', 'oeffnen', 'ausblenden', 'einblenden') then
    raise exception 'Unbekannte Aktion' using errcode = '23514';
  end if;
  if s.status <> 'offen' and p_action not in ('ablehnen', 'ausblenden') then raise exception 'Die Sitzung ist beendet' using errcode = '23514'; end if;
  select * into q from public.live_questions where id = p_question for update;
  if q.redacted_at is not null then raise exception 'Diese Frage ist geschwärzt' using errcode = '23514'; end if;

  -- doppelter Klick: nichts tun
  if (p_action = 'freigeben' and q.status = 'offen') or (p_action = 'beantwortet' and q.status = 'beantwortet')
     or (p_action = 'oeffnen' and q.status = 'offen') or (p_action = 'einblenden' and q.status in ('offen', 'beantwortet'))
     or (p_action in ('ablehnen', 'ausblenden') and q.status = 'ausgeblendet') then
    return;
  end if;
  if not ((p_action in ('freigeben', 'ablehnen') and q.status = 'wartet')
          or (p_action = 'beantwortet' and q.status = 'offen') or (p_action = 'oeffnen' and q.status = 'beantwortet')
          or (p_action = 'ausblenden' and q.status in ('offen', 'beantwortet'))
          or (p_action = 'einblenden' and q.status = 'ausgeblendet' and q.hidden_source = 'moderation')) then
    raise exception 'Das geht bei dieser Frage nicht' using errcode = '23514';
  end if;
  v_to := case p_action when 'freigeben' then 'offen' when 'oeffnen' then 'offen' when 'beantwortet' then 'beantwortet'
                        when 'einblenden' then case when q.answered_at is null then 'offen' else 'beantwortet' end else 'ausgeblendet' end;
  v_label := case p_action when 'freigeben' then 'freigegeben' when 'ablehnen' then 'abgelehnt' when 'beantwortet' then 'als beantwortet markiert'
                           when 'oeffnen' then 'wieder geöffnet' when 'ausblenden' then 'ausgeblendet' else 'wieder eingeblendet' end;
  perform set_config('allican.live_op', 'on', true);
  update public.live_questions set status = v_to,
         hidden_source = case when v_to = 'ausgeblendet' then 'moderation' else '' end,
         hidden_by = case when v_to = 'ausgeblendet' then public.actor_name(s.org_id) else '' end,
         released_at = case when v_to = 'ausgeblendet' then released_at else coalesce(released_at, now()) end,
         answered_at = case when p_action = 'beantwortet' then now() when p_action = 'oeffnen' then null else answered_at end
   where id = q.id;
  perform public.audit_append(s.org_id, null, 'live', s.id::text, s.nr, 'status', jsonb_build_object('question', q.no, 'status', v_to),
    'Frage ' || q.no || ' ' || v_label);
end $$;

-- Datenschutz: Text endgültig ersetzen. Zeile, Zähler, Stimmen und Spur bleiben.
create or replace function public.live_question_redact(p_question uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare q public.live_questions; s public.live_sessions;
begin
  select * into q from public.live_questions where id = p_question;
  select * into s from public.live_sessions where id = q.session_id for update;
  if s.id is null or not public.live_can_moderate(s.org_id) then raise exception 'Live-Sitzung nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  select * into q from public.live_questions where id = p_question for update;
  if q.redacted_at is not null then return; end if;
  if q.status <> 'ausgeblendet' then raise exception 'Schwärzen geht nur bei abgelehnten oder ausgeblendeten Fragen' using errcode = '23514'; end if;
  perform set_config('allican.live_op', 'on', true);
  update public.live_questions set text = '[Inhalt aus Datenschutz-/Moderationsgründen entfernt]', redacted_at = now() where id = q.id;
  perform public.audit_append(s.org_id, null, 'live', s.id::text, s.nr, 'update', jsonb_build_object('question', q.no, 'redacted', true),
    'Frage ' || q.no || ' geschwärzt');
end $$;

create or replace function public.live_question_takeover(p_question uuid, p_text text, p_owner text default '', p_due date default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare q public.live_questions; s public.live_sessions; v_ref uuid; v_code text;
        v_text text := btrim(regexp_replace(coalesce(p_text, ''), '[[:cntrl:][:space:]]+', ' ', 'g'));
begin
  select * into q from public.live_questions where id = p_question;
  select * into s from public.live_sessions where id = q.session_id for update;
  if s.id is null or not public.live_can_moderate(s.org_id) then raise exception 'Live-Sitzung nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if not (public.can_edit(s.org_id) and public.area_allowed(s.org_id, 'capa')) then raise exception 'Keine Berechtigung für Maßnahmen' using errcode = '42501'; end if;
  select * into q from public.live_questions where id = p_question for update;
  if q.status not in ('offen', 'beantwortet') then raise exception 'Nur freigegebene Fragen übernehmen' using errcode = '23514'; end if;
  if exists (select 1 from public.live_qa_takeovers where question_id = q.id) then raise exception 'Schon übernommen' using errcode = '23505'; end if;
  if char_length(v_text) < 2 then raise exception 'Text: 2 bis 400 Zeichen' using errcode = '23514'; end if;
  if v_text not like 'Q&A:%' then v_text := 'Q&A: ' || v_text; end if;
  if char_length(v_text) > 400 then raise exception 'Text: 2 bis 400 Zeichen' using errcode = '23514'; end if;
  insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due, created_by, updated_by)
  values (s.org_id, 'workshop', s.id::text, 'Workshop', v_text, left(btrim(coalesce(p_owner, '')), 200), p_due, public.actor_name(s.org_id), public.actor_name(s.org_id))
  returning id into v_ref;
  v_code := 'M-' || upper(left(v_ref::text, 8));
  perform set_config('allican.live_op', 'on', true);
  insert into public.live_qa_takeovers (question_id, org_id, session_id, ref_id, created_by)
  values (q.id, s.org_id, s.id, v_ref, public.actor_name(s.org_id));
  perform public.audit_append(s.org_id, null, 'live', s.id::text, s.nr, 'update', jsonb_build_object('question', q.no, 'ref', v_ref),
    'Frage ' || q.no || ' als Maßnahme ' || v_code || ' übernommen');
  return jsonb_build_object('ref', v_ref, 'code', v_code);
end $$;

-- ---------- Gäste: nur der eigene Server (service_role) ----------
create or replace function public.live_question_add(p_token_hash text, p_text text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.live_participants; a public.live_qa; v_own int; v_total int; v_no int;
        v_text text := btrim(regexp_replace(coalesce(p_text, ''), '[[:cntrl:][:space:]]+', ' ', 'g'));
begin
  if not public.is_operator() then raise exception 'Nur für den Server' using errcode = '42501'; end if;
  p := public.live_guest_lock(p_token_hash);   -- sperrt die Sitzung: Limits gelten auch bei gleichzeitigen Anfragen
  if p.id is null then return jsonb_build_object('result', 'beendet'); end if;
  select * into a from public.live_qa where session_id = p.session_id;
  if a.session_id is null then return jsonb_build_object('result', 'phase'); end if;
  if not a.accepting then return jsonb_build_object('result', 'zu'); end if;
  if char_length(v_text) not between 5 and 350 then return jsonb_build_object('result', 'ungueltig'); end if;
  select count(*) filter (where participant_id = p.id), count(*), coalesce(max(no), 0) + 1
    into v_own, v_total, v_no from public.live_questions where session_id = p.session_id;
  if v_own >= a.max_per_person then return jsonb_build_object('result', 'limit'); end if;
  if v_total >= a.max_total then return jsonb_build_object('result', 'voll'); end if;
  if exists (select 1 from public.live_questions where session_id = p.session_id and participant_id = p.id
              and created_at > now() - make_interval(secs => a.pause_seconds)) then
    return jsonb_build_object('result', 'pause');
  end if;
  perform set_config('allican.live_op', 'on', true);
  insert into public.live_questions (org_id, session_id, participant_id, no, text, status, released_at)
  values (p.org_id, p.session_id, p.id, v_no, v_text, case when a.moderated then 'wartet' else 'offen' end, case when a.moderated then null else now() end);
  return jsonb_build_object('result', 'ok');
end $$;

create or replace function public.live_question_withdraw(p_token_hash text, p_question uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.live_participants; q public.live_questions;
begin
  if not public.is_operator() then raise exception 'Nur für den Server' using errcode = '42501'; end if;
  p := public.live_guest_lock(p_token_hash);
  if p.id is null then return jsonb_build_object('result', 'beendet'); end if;
  select * into q from public.live_questions where id = p_question and session_id = p.session_id and participant_id = p.id for update;
  if q.id is null then return jsonb_build_object('result', 'phase'); end if;
  if q.status = 'ausgeblendet' and q.hidden_source = 'autor' then return jsonb_build_object('result', 'ok'); end if;
  if q.status not in ('wartet', 'offen') or exists (select 1 from public.live_qa_takeovers where question_id = q.id) then
    return jsonb_build_object('result', 'phase');
  end if;
  perform set_config('allican.live_op', 'on', true);
  update public.live_questions set status = 'ausgeblendet', hidden_source = 'autor' where id = q.id;
  return jsonb_build_object('result', 'ok');
end $$;

create or replace function public.live_question_vote(p_token_hash text, p_question uuid, p_on boolean)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.live_participants; q public.live_questions;
begin
  if not public.is_operator() then raise exception 'Nur für den Server' using errcode = '42501'; end if;
  p := public.live_guest_lock(p_token_hash);
  if p.id is null then return jsonb_build_object('result', 'beendet'); end if;
  select * into q from public.live_questions where id = p_question and session_id = p.session_id;
  if q.id is null or q.status <> 'offen' then return jsonb_build_object('result', 'phase'); end if;
  if q.participant_id = p.id then return jsonb_build_object('result', 'eigene'); end if;
  perform set_config('allican.live_op', 'on', true);
  if coalesce(p_on, false) then
    if not exists (select 1 from public.live_question_votes where question_id = q.id and participant_id = p.id and revoked_at is null) then
      insert into public.live_question_votes (org_id, session_id, question_id, participant_id) values (p.org_id, p.session_id, q.id, p.id);
    end if;
  else
    update public.live_question_votes set revoked_at = now() where question_id = q.id and participant_id = p.id and revoked_at is null;
  end if;
  return jsonb_build_object('result', 'ok');
end $$;

-- Stand für den Gast (4b), je nach Art mit Board, Quiz oder Q&A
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
    || case s.kind when 'board' then jsonb_build_object('board', public.live_board_json(s.id, p.id))
                   when 'quiz' then jsonb_build_object('quiz', public.live_quiz_json(s.id, p.id))
                   when 'qa' then jsonb_build_object('qa', public.live_qa_json(s.id, p.id))
                   else '{}'::jsonb end;
end $$;

-- ---------- Row Level Security, Löschsperre, Rechte ----------
do $$
declare f text; t text;
begin
  -- Kein Direktzugriff: RLS ohne Policy und keine Tabellenrechte
  foreach t in array array['public.live_qa', 'public.live_questions', 'public.live_question_votes', 'public.live_qa_takeovers'] loop
    execute format('alter table %s enable row level security', t);
    execute format('drop trigger if exists %I on %s', split_part(t, '.', 2) || '_no_delete', t);
    execute format('create trigger %I before delete on %s for each row execute function public.no_delete()', split_part(t, '.', 2) || '_no_delete', t);
    perform public.core_harden(t::regclass);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on %s from anon', t); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on %s from authenticated', t); end if;
  end loop;
  -- Moderation: angemeldete Personen
  foreach f in array array['public.live_qa_create(uuid, text, integer, boolean)', 'public.live_qa_view(uuid)', 'public.live_qa_pending(uuid)',
                           'public.live_qa_hidden(uuid)', 'public.live_qa_set_moderated(uuid, boolean)', 'public.live_qa_set_accepting(uuid, boolean)',
                           'public.live_question_set(uuid, text)', 'public.live_question_redact(uuid)',
                           'public.live_question_takeover(uuid, text, text, date)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- Gäste: nur service_role
  foreach f in array array['public.live_question_add(text, text)', 'public.live_question_withdraw(text, uuid)',
                           'public.live_question_vote(text, uuid, boolean)', 'public.live_state(text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- interne Bausteine
  foreach f in array array['public.live_qa_json(uuid, uuid)', 'public.live_qa_session(uuid)', 'public.live_qa_on_end()', 'public.live_question_immutable()',
                           'public.live_question_vote_immutable()', 'public.live_qa_takeover_immutable()', 'public.measures_workshop_ref()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;

-- ---------- Live für die Moderation (Kanal aus 4a) ----------
select public.live_watch('public.live_qa', 'sitzungen');
select public.live_watch('public.live_questions', 'sitzungen');
select public.live_watch('public.live_question_votes', 'sitzungen');
select public.live_watch('public.live_qa_takeovers', 'sitzungen');
