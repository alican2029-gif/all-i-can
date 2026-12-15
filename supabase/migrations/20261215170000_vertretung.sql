-- ALL I CAN – Phase E, E3-1: Vertreterregelung bei Abwesenheit (Zeitraum, Vertretung, „im Auftrag“-Protokoll)
-- Plan: docs/E3_Vertretung_Plan.md. Die Vertretung ändert NUR die Zustellung (Sicht auf Aufgaben, Kopie von Benachrichtigungen), nie die Rechte.
--   · deputies:     eine Vertretung je abwesende Person und Zeitraum (höchstens 84 Tage), nie löschen, nur beenden (revoked_at).
--                   Keine Ketten (A → B → C), keine Überschneidung bei derselben abwesenden Person. Schreiben nur über RPC.
--   · deputy_acts:  nur anhängen – was die Vertretung „im Auftrag von“ erledigt hat (Rückkehr-Übersicht). Nie ändern, nie löschen.
--   · RPC: deputy_save, deputy_revoke, deputies_list, deputy_act_log, deputy_returns, deputy_return_seen; intern: deputy_of, member_label.
--   · Rechte: anlegen/beenden Host/Administrator für alle, jede Person für die eigene Abwesenheit; nie Tablet (Gerätekonto), nie anon.
--   · Nie vertretbar (fester Katalog der Bezugsarten): Lesebestätigungen, Unterweisungen, Schulungsteilnahme.
--   · Audit: audit_append (Entität „vertretung“, sichtbar im Bereich Verwaltung); „im Auftrag“-Einträge zusätzlich in deputy_acts.
-- Kein neues Modul im Katalog der Funktionsschalter: Die Vertretung ist Teil von Verwaltung und Meine Aufgaben (beide nie aus).
-- Idempotent.

-- ---------- 1. Hilfen ----------
-- Anzeigename wie in der App (src/lib/auth.ts displayName): „A. Kahya“
create or replace function public.member_label(p_org uuid, p_user uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select upper(left(btrim(m.first_name), 1)) || '. ' || btrim(m.last_name)
                   from public.memberships m where m.org_id = p_org and m.user_id = p_user limit 1), '')
$$;

-- aktive Person (kein Gerätekonto) dieser Firma
create or replace function public.deputy_person_ok(p_org uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.memberships m join public.organizations o on o.id = m.org_id and o.active
                 where m.org_id = p_org and m.user_id = p_user and m.active and coalesce(m.kind, 'person') = 'person')
$$;

-- ---------- 2. Tabellen ----------
create table if not exists public.deputies (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organizations (id) on delete restrict,
  absent_user      uuid not null,
  deputy_user      uuid not null,
  valid_from       date not null,
  valid_to         date not null,
  note             text not null default '' check (char_length(note) <= 200),
  revoked_at       timestamptz,
  revoked_by       text,
  return_seen_at   timestamptz,
  created_at       timestamptz not null default now(),
  created_by       text not null default '',
  created_user     uuid,
  constraint deputies_not_self check (absent_user <> deputy_user),
  constraint deputies_range check (valid_to >= valid_from and valid_to - valid_from <= 83)
);
create index if not exists deputies_absent_idx on public.deputies (org_id, absent_user, valid_from);
create index if not exists deputies_deputy_idx on public.deputies (org_id, deputy_user, valid_from);

create table if not exists public.deputy_acts (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete restrict,
  deputy_id   uuid not null references public.deputies (id) on delete restrict,
  absent_user uuid not null,
  deputy_user uuid not null,
  ref_type    text not null check (ref_type in ('massnahme', 'dokument', '8d', 'audit', 'projekt', 'sfm', 'termin', 'anlage', 'pruefmittel', 'pruefauftrag', 'sonstiges')),
  ref_id      text not null default '' check (char_length(ref_id) <= 80),
  ref_label   text not null default '' check (char_length(ref_label) <= 80),
  action      text not null check (action in ('erledigt', 'freigegeben', 'zurueckgewiesen', 'bearbeitet')),
  acted_at    timestamptz not null default now()
);
create index if not exists deputy_acts_deputy_idx on public.deputy_acts (org_id, deputy_id, acted_at);

-- ---------- 3. Regeln als Trigger ----------
-- Zustand der Zeile nur über die RPC ändern; danach nur beenden (revoked_*) und „gesehen“ (return_seen_at), einmalig
create or replace function public.deputies_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.qual_rpc() then raise exception 'Vertretungen nur über die vorgesehene Funktion' using errcode = '42501'; end if;
  if tg_op = 'UPDATE' then
    if (to_jsonb(new) - array['revoked_at', 'revoked_by', 'return_seen_at']) is distinct from (to_jsonb(old) - array['revoked_at', 'revoked_by', 'return_seen_at']) then
      raise exception 'Eine Vertretung ist unveränderlich – bitte beenden und neu anlegen' using errcode = '42501';
    end if;
    if old.revoked_at is not null and (new.revoked_at is distinct from old.revoked_at or new.revoked_by is distinct from old.revoked_by) then
      raise exception 'Die Vertretung ist bereits beendet' using errcode = '42501';
    end if;
    if old.return_seen_at is not null and new.return_seen_at is distinct from old.return_seen_at then
      raise exception 'Bereits als gesehen markiert' using errcode = '42501';
    end if;
    return new;
  end if;
  -- Anlegen: beide Konten aktive Personen derselben Firma
  if not public.deputy_person_ok(new.org_id, new.absent_user) then raise exception 'Die abwesende Person ist kein aktives Personenkonto dieser Firma' using errcode = '23514'; end if;
  if not public.deputy_person_ok(new.org_id, new.deputy_user) then raise exception 'Die Vertretung ist kein aktives Personenkonto dieser Firma' using errcode = '23514'; end if;
  -- genau eine Vertretung je abwesende Person und Zeitpunkt
  if exists (select 1 from public.deputies d where d.org_id = new.org_id and d.revoked_at is null and d.absent_user = new.absent_user and d.id <> new.id
             and daterange(d.valid_from, d.valid_to, '[]') && daterange(new.valid_from, new.valid_to, '[]')) then
    raise exception 'Für diese Person besteht im Zeitraum bereits eine Vertretung' using errcode = '23514';
  end if;
  -- keine Ketten: die Vertretung darf im Zeitraum nicht selbst abwesend sein, die abwesende Person im Zeitraum nicht jemand anderen vertreten
  if exists (select 1 from public.deputies d where d.org_id = new.org_id and d.revoked_at is null and d.absent_user = new.deputy_user and d.id <> new.id
             and daterange(d.valid_from, d.valid_to, '[]') && daterange(new.valid_from, new.valid_to, '[]')) then
    raise exception 'Die Vertretung ist im Zeitraum selbst abwesend (keine Vertretungsketten)' using errcode = '23514';
  end if;
  if exists (select 1 from public.deputies d where d.org_id = new.org_id and d.revoked_at is null and d.deputy_user = new.absent_user and d.id <> new.id
             and daterange(d.valid_from, d.valid_to, '[]') && daterange(new.valid_from, new.valid_to, '[]')) then
    raise exception 'Diese Person vertritt im Zeitraum jemand anderen (keine Vertretungsketten)' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.deputies;
create trigger ab_guard before insert or update on public.deputies for each row execute function public.deputies_guard();

drop trigger if exists ab_guard on public.deputy_acts;
create trigger ab_guard before insert or update on public.deputy_acts for each row execute function public.rpc_only_guard('Vertretungs-Protokoll', 'frozen');

-- ---------- 4. Auflösung (eine Stufe, nie rekursiv) ----------
-- Vertretung der Person am Tag p_at (Firmen-Zeitzone, wenn nicht angegeben); null = keine oder die Vertretung wäre selbst abwesend
create or replace function public.deputy_of(p_org uuid, p_user uuid, p_at date default null) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_at date := coalesce(p_at, public.org_today(p_org)); v_dep uuid;
begin
  select d.deputy_user into v_dep from public.deputies d
   where d.org_id = p_org and d.absent_user = p_user and d.revoked_at is null and v_at between d.valid_from and d.valid_to
   order by d.created_at desc limit 1;
  if v_dep is null or not public.deputy_person_ok(p_org, v_dep) then return null; end if;
  if exists (select 1 from public.deputies d where d.org_id = p_org and d.absent_user = v_dep and d.revoked_at is null and v_at between d.valid_from and d.valid_to) then return null; end if;
  return v_dep;
end $$;

-- Wer darf für p_absent anlegen/beenden? Host/Administrator für alle, jede Person nur für die eigene Abwesenheit; nie Tablet, nie anon
create or replace function public.deputy_can_manage(p_org uuid, p_absent uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select public.is_operator()
      or (not public.is_device(p_org) and public.is_member(p_org) and (public.can_admin(p_org) or (auth.uid() is not null and auth.uid() = p_absent)))
$$;

-- ---------- 5. Schreiben ----------
create or replace function public.deputy_save(p_org uuid, p_absent uuid, p_deputy uuid, p_from date, p_to date, p_note text default '') returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid; v_p text; v_today date; v_admin boolean;
begin
  if not public.deputy_can_manage(p_org, p_absent) then
    raise exception 'Vertretungen legen Host und Administratoren an – oder jede Person für die eigene Abwesenheit (nicht am Tablet)' using errcode = '42501';
  end if;
  if p_absent is null or p_deputy is null or p_from is null or p_to is null then raise exception 'Abwesende Person, Vertretung und Zeitraum angeben' using errcode = '23514'; end if;
  if p_absent = p_deputy then raise exception 'Eine Person kann sich nicht selbst vertreten' using errcode = '23514'; end if;
  if p_to < p_from then raise exception 'Das Ende liegt vor dem Beginn' using errcode = '23514'; end if;
  if p_to - p_from > 83 then raise exception 'Eine Vertretung gilt höchstens 12 Wochen – bitte danach neu anlegen' using errcode = '23514'; end if;
  v_today := public.org_today(p_org);
  v_admin := public.is_operator() or public.can_admin(p_org);
  if p_from < v_today and not v_admin then raise exception 'Der Beginn darf nicht in der Vergangenheit liegen' using errcode = '23514'; end if;
  if char_length(coalesce(p_note, '')) > 200 then raise exception 'Notiz zu lang (höchstens 200 Zeichen)' using errcode = '23514'; end if;
  perform pg_advisory_xact_lock(hashtextextended('deputies:' || p_org::text, 0));
  v_p := public.qual_begin();
  insert into public.deputies (org_id, absent_user, deputy_user, valid_from, valid_to, note, created_by, created_user)
  values (p_org, p_absent, p_deputy, p_from, p_to, coalesce(btrim(p_note), ''), public.actor_name(p_org), auth.uid())
  returning id into v_id;
  perform public.qual_end(v_p);
  perform public.audit_append(p_org, null, 'vertretung', v_id::text, public.member_label(p_org, p_absent), 'insert',
    jsonb_build_object('absent', public.member_label(p_org, p_absent), 'deputy', public.member_label(p_org, p_deputy), 'from', p_from, 'to', p_to),
    'Vertretung angelegt: ' || public.member_label(p_org, p_absent) || ' wird vom ' || to_char(p_from, 'DD.MM.YYYY') || ' bis ' || to_char(p_to, 'DD.MM.YYYY') || ' von ' || public.member_label(p_org, p_deputy) || ' vertreten');
  return v_id;
end $$;

create or replace function public.deputy_revoke(p_org uuid, p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.deputies; v_p text;
begin
  select * into d from public.deputies where id = p_id and org_id = p_org for update;
  if not found then raise exception 'Vertretung nicht gefunden' using errcode = '23503'; end if;
  if not (public.deputy_can_manage(p_org, d.absent_user) or (auth.uid() is not null and auth.uid() = d.deputy_user and not public.is_device(p_org))) then
    raise exception 'Vertretungen beenden Host, Administratoren, die abwesende Person oder die Vertretung selbst' using errcode = '42501';
  end if;
  if d.revoked_at is not null then raise exception 'Die Vertretung ist bereits beendet' using errcode = '23514'; end if;
  if d.valid_to < public.org_today(p_org) then raise exception 'Die Vertretung ist bereits abgelaufen' using errcode = '23514'; end if;
  v_p := public.qual_begin();
  update public.deputies set revoked_at = now(), revoked_by = public.actor_name(p_org) where id = p_id;
  perform public.qual_end(v_p);
  perform public.audit_append(p_org, null, 'vertretung', p_id::text, public.member_label(p_org, d.absent_user), 'status',
    jsonb_build_object('revoked', true),
    'Vertretung beendet: ' || public.member_label(p_org, d.absent_user) || ' (Vertretung ' || public.member_label(p_org, d.deputy_user) || ', geplant ' || to_char(d.valid_from, 'DD.MM.YYYY') || ' bis ' || to_char(d.valid_to, 'DD.MM.YYYY') || ')');
end $$;

-- Die vertretene Person bestätigt „gesehen“ (Rückkehr-Übersicht klappt zu)
create or replace function public.deputy_return_seen(p_org uuid, p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.deputies; v_p text;
begin
  select * into d from public.deputies where id = p_id and org_id = p_org for update;
  if not found or d.absent_user <> auth.uid() or public.is_device(p_org) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  if d.return_seen_at is not null then return; end if;
  v_p := public.qual_begin();
  update public.deputies set return_seen_at = now() where id = p_id;
  perform public.qual_end(v_p);
end $$;

-- „Im Auftrag von“: Protokoll einer Handlung der Vertretung (Aufruf aus der Gruppe „In Vertretung“ der Aufgabenliste)
-- Prüft: gültige, nicht beendete Vertretung heute, Aufrufer ist die Vertretung; Freigaben von Dokumenten der eigenen Erstellung nie in Vertretung.
create or replace function public.deputy_act_log(p_org uuid, p_absent uuid, p_ref_type text, p_ref_id text, p_label text, p_action text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.deputies; v_p text; v_me uuid := auth.uid(); v_self boolean := false;
begin
  if v_me is null or public.is_device(p_org) or not public.deputy_person_ok(p_org, v_me) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  select * into d from public.deputies x
   where x.org_id = p_org and x.absent_user = p_absent and x.deputy_user = v_me and x.revoked_at is null and public.org_today(p_org) between x.valid_from and x.valid_to
   order by x.created_at desc limit 1;
  if not found or public.deputy_of(p_org, p_absent) is distinct from v_me then raise exception 'Keine gültige Vertretung für diese Person' using errcode = '42501'; end if;
  if p_ref_type not in ('massnahme', 'dokument', '8d', 'audit', 'projekt', 'sfm', 'termin', 'anlage', 'pruefmittel', 'pruefauftrag', 'sonstiges') then
    raise exception 'Diese Art von Vorgang ist nicht vertretbar (Lesebestätigungen, Unterweisungen und Schulungsteilnahme bleiben persönlich)' using errcode = '23514';
  end if;
  if p_action not in ('erledigt', 'freigegeben', 'zurueckgewiesen', 'bearbeitet') then raise exception 'Unbekannte Aktion' using errcode = '23514'; end if;
  -- Vier-Augen: eine Freigabe, die die Vertretung selbst erstellt hat, bleibt bei einer dritten Person (ohne Ausnahme „bewusst bestätigen“)
  if p_action = 'freigegeben' and p_ref_type = 'dokument' and public.is_uuid_text(p_ref_id) then
    select exists (select 1 from public.document_revisions r where r.document_id = p_ref_id::uuid and r.org_id = p_org and r.status in ('in_pruefung', 'entwurf')
                   and lower(btrim(split_part(r.created_by, '(', 1))) = lower(btrim(split_part(public.actor_name(p_org), '(', 1)))) into v_self;
    if v_self then raise exception 'Vier-Augen-Prinzip: Eine selbst erstellte Fassung gibt in Vertretung eine dritte Person frei' using errcode = '23514'; end if;
  end if;
  v_p := public.qual_begin();
  insert into public.deputy_acts (org_id, deputy_id, absent_user, deputy_user, ref_type, ref_id, ref_label, action)
  values (p_org, d.id, p_absent, v_me, p_ref_type, left(coalesce(p_ref_id, ''), 80), left(coalesce(p_label, ''), 80), p_action);
  perform public.qual_end(v_p);
  perform public.audit_append(p_org, null, 'vertretung', d.id::text, left(coalesce(p_label, ''), 80), 'update',
    jsonb_build_object('ref_type', p_ref_type, 'ref_id', left(coalesce(p_ref_id, ''), 80), 'action', p_action),
    public.member_label(p_org, v_me) || ' im Auftrag von ' || public.member_label(p_org, p_absent) || ': ' || p_action || ' – ' || left(coalesce(p_label, ''), 80));
end $$;

create or replace function public.is_uuid_text(p text) returns boolean language sql immutable set search_path = public, pg_temp as $$
  select p ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
$$;

-- ---------- 6. Lesen ----------
-- Verwaltung (Host/Administrator): alle Vertretungen der letzten 180 Tage und künftige; sonst: eigene (als abwesende oder vertretende Person).
-- „people“: auswählbare aktive Personen (nur Name und Stufe) für Anlegen.
create or replace function public.deputies_list(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_admin boolean; v_today date; v_me uuid := auth.uid();
begin
  if not (public.is_member(p_org) or public.is_operator()) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  v_admin := public.is_operator() or public.can_admin(p_org);
  v_today := public.org_today(p_org);
  return jsonb_build_object(
    'me', v_me, 'today', v_today, 'canAdmin', v_admin and not public.is_device(p_org), 'device', public.is_device(p_org),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', d.id, 'absentUser', d.absent_user, 'absentName', public.member_label(p_org, d.absent_user), 'absentLevel', (select m.level from public.memberships m where m.org_id = p_org and m.user_id = d.absent_user limit 1),
        'deputyUser', d.deputy_user, 'deputyName', public.member_label(p_org, d.deputy_user), 'deputyLevel', (select m.level from public.memberships m where m.org_id = p_org and m.user_id = d.deputy_user limit 1),
        'from', d.valid_from, 'to', d.valid_to, 'note', d.note, 'revokedAt', d.revoked_at, 'revokedBy', d.revoked_by, 'seenAt', d.return_seen_at,
        'createdBy', d.created_by, 'createdAt', d.created_at,
        'state', case when d.revoked_at is not null then 'beendet' when d.valid_to < v_today then 'abgelaufen' when d.valid_from > v_today then 'geplant' else 'aktiv' end)
        order by d.valid_from desc, d.created_at desc)
      from public.deputies d
      where d.org_id = p_org and d.valid_to >= v_today - 180 and (v_admin or d.absent_user = v_me or d.deputy_user = v_me)), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(jsonb_build_object('user', m.user_id, 'name', public.member_label(p_org, m.user_id), 'level', m.level) order by m.last_name, m.first_name)
      from public.memberships m where m.org_id = p_org and m.active and coalesce(m.kind, 'person') = 'person'), '[]'::jsonb));
end $$;

-- Rückkehr-Übersicht der eigenen Abwesenheit: beendete oder abgelaufene Zeiträume der letzten 90 Tage mit den „im Auftrag“-Handlungen
create or replace function public.deputy_returns(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_today date; v_me uuid := auth.uid();
begin
  if v_me is null or not public.is_member(p_org) or public.is_device(p_org) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  v_today := public.org_today(p_org);
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', d.id, 'from', d.valid_from, 'to', d.valid_to, 'deputyName', public.member_label(p_org, d.deputy_user), 'revokedAt', d.revoked_at, 'seenAt', d.return_seen_at,
      'state', case when d.revoked_at is not null then 'beendet' when d.valid_to < v_today then 'abgelaufen' when d.valid_from > v_today then 'geplant' else 'aktiv' end,
      'acts', coalesce((select jsonb_agg(jsonb_build_object('refType', a.ref_type, 'refId', a.ref_id, 'label', a.ref_label, 'action', a.action, 'at', a.acted_at) order by a.acted_at)
                        from public.deputy_acts a where a.deputy_id = d.id), '[]'::jsonb)) order by d.valid_from desc)
    from public.deputies d
    where d.org_id = p_org and d.absent_user = v_me and d.valid_from <= v_today and d.valid_to >= v_today - 90), '[]'::jsonb);
end $$;

-- ---------- 7. Row Level Security, Löschsperre, Härtung, Rechte ----------
do $$
declare t text; f text;
begin
  foreach t in array array['deputies', 'deputy_acts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop trigger if exists %I on public.%I', t || '_no_delete', t);
    execute format('create trigger %I before delete on public.%I for each row execute function public.no_delete()', t || '_no_delete', t);
    perform public.core_harden(('public.' || t)::regclass);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on public.%I from anon', t); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on public.%I from authenticated', t);
      execute format('grant select on public.%I to authenticated', t);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant select on public.%I to service_role', t); end if;
  end loop;

  foreach f in array array['public.member_label(uuid, uuid)', 'public.deputy_person_ok(uuid, uuid)', 'public.deputies_guard()', 'public.deputy_of(uuid, uuid, date)',
      'public.deputy_can_manage(uuid, uuid)', 'public.deputy_save(uuid, uuid, uuid, date, date, text)', 'public.deputy_revoke(uuid, uuid)', 'public.deputy_return_seen(uuid, uuid)',
      'public.deputy_act_log(uuid, uuid, text, text, text, text)', 'public.is_uuid_text(text)', 'public.deputies_list(uuid)', 'public.deputy_returns(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('revoke all on function %s from service_role', f); end if;
  end loop;
  foreach f in array array['public.deputy_save(uuid, uuid, uuid, date, date, text)', 'public.deputy_revoke(uuid, uuid)', 'public.deputy_return_seen(uuid, uuid)',
      'public.deputy_act_log(uuid, uuid, text, text, text, text)', 'public.deputies_list(uuid)', 'public.deputy_returns(uuid)'] loop
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- interne Hilfen: nur der Betreiber (service_role) – für die Umleitung der Benachrichtigungen (E3-5) und Tests
  foreach f in array array['public.deputy_of(uuid, uuid, date)'] loop
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;

drop policy if exists p_select on public.deputies;
create policy p_select on public.deputies for select using (public.is_member(org_id) and (public.can_admin(org_id) or absent_user = auth.uid() or deputy_user = auth.uid()));
drop policy if exists p_select on public.deputy_acts;
create policy p_select on public.deputy_acts for select using (public.is_member(org_id) and (public.can_admin(org_id) or absent_user = auth.uid() or deputy_user = auth.uid()));
