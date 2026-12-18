-- QMS-Kern: Maßnahmentyp, schlanker Änderungs-Block (ISO 9001 6.3 / 8.5.6) und zeitversetzte Wirksamkeitsprüfung an der bestehenden Tabelle measures.
--   · Keine neue Tabelle, kein neues Menü-Modul. Alt-Daten bleiben unverändert (Typ „korrektur“, kein Termin, leerer Block).
--   · measure_kind: korrektur | vorbeugung | aenderung.
--   · change_meta (nur Typ „aenderung“): purpose, consequences, resources (je ≤ 1000 Zeichen), approved, approved_by, approved_at.
--     Freigabe nur ab Stufe „Freigeben“ (can_approve), Person und Zeitpunkt setzt die Datenbank; danach unveränderlich.
--     Eine Änderung gilt erst nach der Freigabe als erledigt (Umsetzung).
--   · verify_due / verify_result (offen | wirksam | nicht_wirksam) / verify_at / verify_by / verify_note: Nachprüfung nach der Umsetzung.
--     Ergebnis erst, wenn die Maßnahme erledigt ist; „nicht wirksam“ braucht eine Begründung; Person und Zeitpunkt setzt die Datenbank; abgeschlossen = unveränderlich.
--   · notify_due_verifications: fällige Nachprüfungen in die Glocke (und über /api/notify per n8n als Mail); notify_run ruft sie mit auf.
--   · Audit-Trail: audit_row der Tabelle protokolliert die neuen Spalten wie alle anderen. Löschen bleibt gesperrt (nur „removed“).

-- ---------- 1. Spalten ----------
alter table public.measures add column if not exists measure_kind text not null default 'korrektur';
alter table public.measures add column if not exists change_meta  jsonb not null default '{}'::jsonb;
alter table public.measures add column if not exists verify_due    date;
alter table public.measures add column if not exists verify_result text;
alter table public.measures add column if not exists verify_at     timestamptz;
alter table public.measures add column if not exists verify_by     text not null default '';
alter table public.measures add column if not exists verify_note   text not null default '';

alter table public.measures drop constraint if exists measures_kind_check;
alter table public.measures add constraint measures_kind_check check (measure_kind in ('korrektur', 'vorbeugung', 'aenderung'));
alter table public.measures drop constraint if exists measures_change_meta_check;
alter table public.measures add constraint measures_change_meta_check check (
  jsonb_typeof(change_meta) = 'object' and (measure_kind = 'aenderung' or change_meta = '{}'::jsonb) and char_length(change_meta::text) <= 5000);
alter table public.measures drop constraint if exists measures_verify_check;
alter table public.measures add constraint measures_verify_check check (
  (verify_result is null or verify_result in ('offen', 'wirksam', 'nicht_wirksam'))
  and ((verify_due is null) = (verify_result is null))
  and (coalesce(verify_result in ('wirksam', 'nicht_wirksam'), false) = (verify_at is not null))
  and char_length(verify_note) <= 1000 and char_length(verify_by) <= 200);
create index if not exists measures_verify_idx on public.measures (org_id, verify_due) where verify_result = 'offen' and not removed;

-- ---------- 2. Server-Regeln (vor dem Audit-Trigger) ----------
create or replace function public.measures_extra_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  k text; v jsonb; o_appr boolean := false; n_appr boolean := false; o_final boolean := false; n_final boolean := false;
begin
  new.change_meta := coalesce(new.change_meta, '{}'::jsonb);
  if jsonb_typeof(new.change_meta) <> 'object' then raise exception 'Der Änderungs-Block muss ein Objekt sein' using errcode = '23514'; end if;
  new.verify_note := coalesce(new.verify_note, '');
  new.verify_by := coalesce(new.verify_by, '');

  -- ----- Änderungs-Block (ISO 9001 6.3 / 8.5.6) -----
  for k, v in select * from jsonb_each(new.change_meta) loop
    if k in ('purpose', 'consequences', 'resources', 'approved_by', 'approved_at') then
      if jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') > 1000 then raise exception 'Änderungs-Block: „%“ als Text bis 1000 Zeichen', k using errcode = '23514'; end if;
    elsif k = 'approved' then
      if jsonb_typeof(v) <> 'boolean' then raise exception 'Änderungs-Block: „approved“ ist ja/nein' using errcode = '23514'; end if;
    else
      raise exception 'Änderungs-Block: unbekanntes Feld „%“', k using errcode = '23514';
    end if;
  end loop;
  n_appr := coalesce((new.change_meta->>'approved')::boolean, false);
  if tg_op = 'UPDATE' then
    o_appr := coalesce((old.change_meta->>'approved')::boolean, false);
    o_final := old.verify_result in ('wirksam', 'nicht_wirksam');
  end if;
  n_final := new.verify_result in ('wirksam', 'nicht_wirksam');

  if tg_op = 'INSERT' then
    if n_appr then raise exception 'Die Freigabe einer Änderung ist erst nach dem Anlegen möglich' using errcode = '23514'; end if;
    new.change_meta := new.change_meta - 'approved' - 'approved_by' - 'approved_at';
  elsif o_appr then
    if new.change_meta is distinct from old.change_meta or new.measure_kind is distinct from old.measure_kind then
      raise exception 'Eine freigegebene Änderung ist unveränderlich' using errcode = '42501';
    end if;
  elsif n_appr then
    if not public.can_approve(new.org_id) then raise exception 'Änderungen geben nur Personen ab der Stufe „Freigeben“ frei' using errcode = '42501'; end if;
    if char_length(btrim(coalesce(new.change_meta->>'purpose', ''))) < 3 or char_length(btrim(coalesce(new.change_meta->>'consequences', ''))) < 3
       or char_length(btrim(coalesce(new.change_meta->>'resources', ''))) < 3 then
      raise exception 'Vor der Freigabe Zweck, Folgen für das QMS und Ressourcen/Betroffene ausfüllen' using errcode = '23514';
    end if;
    new.change_meta := jsonb_set(jsonb_set(new.change_meta, '{approved_by}', to_jsonb(public.actor_name(new.org_id))),
                                 '{approved_at}', to_jsonb(to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')));
  else
    new.change_meta := new.change_meta - 'approved_by' - 'approved_at';
  end if;
  -- Umgesetzt (erledigt) wird eine Änderung erst nach der Freigabe
  if new.measure_kind = 'aenderung' and new.done_at is not null and not n_appr then
    raise exception 'Eine Änderung gilt erst nach der Freigabe als erledigt' using errcode = '23514';
  end if;

  -- ----- Wirksamkeitsprüfung -----
  if new.verify_due is not null and new.verify_result is null then new.verify_result := 'offen'; end if;
  if new.verify_due is null and new.verify_result = 'offen' then new.verify_result := null; end if;
  n_final := new.verify_result in ('wirksam', 'nicht_wirksam');
  if new.verify_due is null and new.verify_result is not null then raise exception 'Ohne Nachprüfungstermin gibt es kein Ergebnis' using errcode = '23514'; end if;

  if tg_op = 'INSERT' then
    if n_final then raise exception 'Das Ergebnis der Wirksamkeitsprüfung gibt es erst nach dem Anlegen' using errcode = '23514'; end if;
    new.verify_at := null; new.verify_by := '';
  elsif o_final then
    if (new.verify_due, new.verify_result, new.verify_at, new.verify_by, new.verify_note, new.measure_kind)
       is distinct from (old.verify_due, old.verify_result, old.verify_at, old.verify_by, old.verify_note, old.measure_kind) then
      raise exception 'Eine abgeschlossene Wirksamkeitsprüfung ist unveränderlich' using errcode = '42501';
    end if;
    if new.done_at is null and old.done_at is not null then
      raise exception 'Eine Maßnahme mit abgeschlossener Wirksamkeitsprüfung bleibt erledigt' using errcode = '42501';
    end if;
  elsif n_final then
    if new.done_at is null then raise exception 'Die Wirksamkeit lässt sich erst prüfen, wenn die Maßnahme erledigt ist' using errcode = '23514'; end if;
    if new.verify_result = 'nicht_wirksam' and char_length(btrim(new.verify_note)) < 5 then
      raise exception 'Bei „nicht wirksam“ bitte kurz begründen und die Nachbesserung festhalten (mindestens 5 Zeichen)' using errcode = '23514';
    end if;
    new.verify_at := now(); new.verify_by := public.actor_name(new.org_id);
  else
    new.verify_at := null; new.verify_by := '';
  end if;
  if new.verify_due is not null and (tg_op = 'INSERT' or new.verify_due is distinct from old.verify_due) and new.verify_due < new.created_at::date then
    raise exception 'Der Nachprüfungstermin liegt vor dem Anlegen der Maßnahme' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists ad_extra_guard on public.measures;
create trigger ad_extra_guard before insert or update on public.measures for each row execute function public.measures_extra_guard();

-- ---------- 3. Erinnerungen: fällige Nachprüfungen ----------
-- Empfänger: das Konto der verantwortlichen Person (Name vor der Klammer wie person_key); ohne Konto die Stufen Host, Administrator, Freigeben
create or replace function public.notify_due_verifications(p_org uuid) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_today date; v_p text; m record; u uuid; v_n int := 0; v_new int; v_users uuid[]; v_title text; v_body text;
begin
  if not (public.is_member(p_org) or public.is_operator()) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  v_today := public.org_today(p_org);

  -- 1. Erledigte Anlässe schließen (geprüft, verschoben, entfernt oder wieder offen)
  v_p := public.qual_begin();
  update public.notifications n set resolved_at = now(), mail_status = case when n.mail_status = 'offen' then 'entfallen' else n.mail_status end
   where n.org_id = p_org and n.resolved_at is null and n.ref_type = 'wirksamkeit'
     and not exists (select 1 from public.measures x where x.org_id = p_org and x.id::text = n.ref_id and not x.removed and x.done_at is not null
                        and x.verify_result = 'offen' and x.verify_due <= v_today and n.dedupe_key like '%:' || x.verify_due::text);
  perform public.qual_end(v_p);

  -- 2. Fällige Nachprüfungen
  for m in
    select x.* from public.measures x
     where x.org_id = p_org and not x.removed and x.done_at is not null and x.verify_result = 'offen' and x.verify_due <= v_today
     order by x.verify_due, x.created_at
  loop
    v_new := 0;
    select coalesce(array_agg(ms.user_id), array[]::uuid[]) into v_users from public.memberships ms
     where ms.org_id = p_org and ms.active and coalesce(ms.kind, 'person') = 'person'
       and public.person_key(upper(left(btrim(ms.first_name), 1)) || '. ' || btrim(ms.last_name)) = public.person_key(m.owner) and public.person_key(m.owner) <> '';
    if cardinality(v_users) = 0 then
      select coalesce(array_agg(ms.user_id), array[]::uuid[]) into v_users from public.memberships ms
       where ms.org_id = p_org and ms.active and coalesce(ms.kind, 'person') = 'person' and ms.level in ('host', 'admin', 'freigabe');
    end if;
    v_title := left('Wirksamkeit prüfen: ' || m.title, 120);
    v_body := 'Nachprüfung seit ' || to_char(m.verify_due, 'DD.MM.YYYY') || ' fällig'
              || case when btrim(m.owner) <> '' then ' · Verantwortlich: ' || left(btrim(m.owner), 80) else '' end || ' · Ergebnis im Maßnahmen-Cockpit eintragen.';
    foreach u in array v_users loop
      if public.notify_push(p_org, u, 'info', v_title, v_body, '/capa', 'wirksamkeit', m.id::text, 'wirksamkeit:' || m.id || ':' || m.verify_due) then v_new := v_new + 1; end if;
    end loop;
    if v_new > 0 then
      perform public.audit_append(p_org, null, 'measure', m.id::text, m.title, 'update', jsonb_build_object('_t', 'notifications', 'anlass', 'wirksamkeit', 'anzahl', v_new),
        'Erinnerung: Wirksamkeitsprüfung seit ' || to_char(m.verify_due, 'DD.MM.YYYY') || ' fällig – ' || v_new || ' benachrichtigt');
    end if;
    v_n := v_n + v_new;
  end loop;
  return v_n;
end $$;

create or replace function public.notify_run() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare o record; v_n int := 0;
begin
  if not public.is_operator() then raise exception 'Nur für den Server-Lauf' using errcode = '42501'; end if;
  for o in select id from public.organizations where active loop
    v_n := v_n + public.notify_due_handovers(o.id) + public.notify_due_trainings(o.id) + public.notify_due_apprentices(o.id) + public.notify_due_verifications(o.id);
  end loop;
  return jsonb_build_object('neu', v_n);
end $$;

-- ---------- 4. Rechte ----------
do $$
declare f text;
begin
  foreach f in array array['public.measures_extra_guard()', 'public.notify_due_verifications(uuid)', 'public.notify_run()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      if f = 'public.notify_due_verifications(uuid)' then execute format('grant execute on function %s to authenticated', f);
      else execute format('revoke all on function %s from authenticated', f);
      end if;
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') and f <> 'public.measures_extra_guard()' then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
