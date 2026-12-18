-- =====================================================================================================
-- ALL I CAN · QMS-Ausbau Paket 2.1: vier Fehlerarten als Auswahlfeld + Mehrfachquellen je FMEA-Zeile
-- Wiederholbar. VORAUSSETZUNG: Migration 20261128110000_fmea_pareto.sql (fmea_docs, fmea_rows, fmea_versions, fmea_release).
--
--   · fmea_rows.failure_kind: ausfall | teilfunktion | sporadisch | unbeabsichtigt (null = Altbestand, bleibt erlaubt).
--     Bestehende Zeilen und freigegebene Revisionen werden nicht angefasst (Spalte ohne Standardwert, kein Update).
--   · fmea_row_sources: mehrere feste Quellen je FMEA-Zeile (8D, Fehler, Audit, Maßprotokoll/Wareneingang, Dokument).
--       - org_id + RLS wie die übrigen FMEA-Tabellen (lesen ab „Qualität sehen“, schreiben ab Bearbeiter), kein anon.
--       - Nie löschen: Entfernen = Soft-Unlink (removed, removed_at, removed_by, removed_in_rev) mit Audit-Eintrag.
--         Eindeutigkeit (Zeile, Typ, Quell-ID) nur für aktive Verknüpfungen – eine entfernte Quelle lässt sich neu verknüpfen.
--       - Revisionssicher: in einer freigegebenen FMEA sind Verknüpfen, Entfernen und Notiz gesperrt (neue Revision starten).
--         rev_from / removed_in_rev machen den Stand jeder Revision aus der Tabelle selbst ablesbar; bei der Freigabe friert
--         fmea_release den Stand der Quellen ein (frozen_rev, frozen_state aus dem Snapshot). Frozen-Spalten und Quell-Beschriftung
--         sind danach nie mehr änderbar.
--   · Bestehende Einzel-Verknüpfung fmea_rows.source_report_id bleibt unverändert lesbar.
-- =====================================================================================================

-- ---------- 1. Fehlerart-Auswahl ----------
alter table public.fmea_rows add column if not exists failure_kind text;
alter table public.fmea_rows drop constraint if exists fmea_rows_failure_kind_check;
alter table public.fmea_rows add constraint fmea_rows_failure_kind_check
  check (failure_kind is null or failure_kind in ('ausfall', 'teilfunktion', 'sporadisch', 'unbeabsichtigt'));

-- ---------- 2. Mehrfachquellen ----------
create table if not exists public.fmea_row_sources (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  doc_id        uuid not null references public.fmea_docs (id) on delete restrict,
  row_id        uuid not null references public.fmea_rows (id) on delete restrict,
  source_type   text not null check (source_type in ('8d', 'defect', 'audit', 'protocol', 'document')),
  source_id     text not null check (char_length(btrim(source_id)) between 1 and 80),
  source_label  text not null default '' check (char_length(source_label) <= 300),          -- z. B. „8D-2026-001 · Kratzer“ (Stand beim Verknüpfen)
  note          text not null default '' check (char_length(note) <= 500),
  rev_from      integer not null default 1 check (rev_from >= 1),                           -- FMEA-Revision, in der verknüpft wurde (Server)
  removed       boolean not null default false,
  removed_at    timestamptz,
  removed_by    text,
  removed_in_rev integer check (removed_in_rev is null or removed_in_rev >= 1),
  frozen_rev    integer check (frozen_rev is null or frozen_rev >= 1),                      -- Revision, mit der der Stand eingefroren wurde (fmea_release)
  frozen_state  jsonb check (frozen_state is null or jsonb_typeof(frozen_state) = 'object'),
  created_at    timestamptz not null default now(),
  created_by    text not null default '',
  updated_at    timestamptz not null default now(),
  updated_by    text not null default '',
  constraint fmea_row_sources_removed_ck check ((removed = (removed_at is not null)) and (removed = (removed_in_rev is not null)))
);
create index if not exists fmea_row_sources_row_idx on public.fmea_row_sources (org_id, row_id);
create index if not exists fmea_row_sources_doc_idx on public.fmea_row_sources (org_id, doc_id);
create index if not exists fmea_row_sources_src_idx on public.fmea_row_sources (org_id, source_type, source_id) where not removed;
create unique index if not exists fmea_row_sources_active_uq on public.fmea_row_sources (row_id, source_type, source_id) where not removed;

-- ---------- 3. Regeln ----------
create or replace function public.fmea_row_sources_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_doc public.fmea_docs; v_row public.fmea_rows;
begin
  select * into v_doc from public.fmea_docs where id = new.doc_id;
  if v_doc.id is null or v_doc.org_id <> new.org_id then raise exception 'FMEA gibt es nicht' using errcode = '23503'; end if;
  if tg_op = 'INSERT' then
    select * into v_row from public.fmea_rows where id = new.row_id;
    if v_row.id is null or v_row.org_id <> new.org_id or v_row.doc_id <> new.doc_id then raise exception 'Fehlerkette gibt es nicht in dieser FMEA' using errcode = '23503'; end if;
    if v_row.removed then raise exception 'Entfernte Fehlerketten nehmen keine Quellen auf' using errcode = '23514'; end if;
    if not public.qual_rpc() then
      if v_doc.status = 'freigegeben' then raise exception 'Quellen einer freigegebenen FMEA sind gesperrt – neue Revision starten' using errcode = '42501'; end if;
      new.rev_from := v_doc.rev; new.removed := false; new.removed_at := null; new.removed_by := null; new.removed_in_rev := null;
      new.frozen_rev := null; new.frozen_state := null;
    end if;
    new.source_id := btrim(new.source_id);
    return new;
  end if;
  -- UPDATE: feste Spalten
  if (new.org_id, new.doc_id, new.row_id, new.source_type, new.source_id, new.source_label, new.rev_from)
     is distinct from (old.org_id, old.doc_id, old.row_id, old.source_type, old.source_id, old.source_label, old.rev_from) then
    raise exception 'Zeile, Quelle und Beschriftung einer Verknüpfung sind fest – entfernen und neu verknüpfen' using errcode = '42501';
  end if;
  if old.removed then
    if (to_jsonb(new) - array['updated_at', 'updated_by']) is distinct from (to_jsonb(old) - array['updated_at', 'updated_by']) then
      raise exception 'Entfernte Verknüpfungen sind gesperrt (neu verknüpfen statt wiederherstellen)' using errcode = '42501';
    end if;
    return new;
  end if;
  if not public.qual_rpc() then
    if v_doc.status = 'freigegeben' then raise exception 'Quellen einer freigegebenen FMEA sind gesperrt – neue Revision starten' using errcode = '42501'; end if;
    -- Eingefrorenes nur über fmea_release
    new.frozen_rev := old.frozen_rev; new.frozen_state := old.frozen_state;
    if new.removed then
      new.removed_at := now(); new.removed_by := public.actor_name(new.org_id); new.removed_in_rev := v_doc.rev;
      new.note := old.note;
    else
      new.removed_at := null; new.removed_by := null; new.removed_in_rev := null;
      if old.frozen_rev is not null and new.note is distinct from old.note then
        raise exception 'Die Notiz einer bereits freigegebenen Verknüpfung ist unveränderlich' using errcode = '42501';
      end if;
    end if;
  else
    if old.frozen_rev is not null and (new.frozen_rev, new.frozen_state) is distinct from (old.frozen_rev, old.frozen_state) then
      raise exception 'Eingefrorener Stand ist unveränderlich' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.fmea_row_sources;
create trigger ab_guard before insert or update on public.fmea_row_sources for each row execute function public.fmea_row_sources_guard();

drop trigger if exists aa_actor on public.fmea_row_sources;
create trigger aa_actor before insert or update on public.fmea_row_sources for each row execute function public.fach_actor();

-- Eingereichte FMEA fällt bei Änderung der Quellen wieder auf „In Arbeit“ (wie bei Fehlerketten)
create or replace function public.fmea_row_sources_touch_doc() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_prev text;
begin
  if public.qual_rpc() then return new; end if;
  v_prev := public.qual_begin();
  update public.fmea_docs set status = 'in_arbeit' where id = new.doc_id and status = 'in_pruefung';
  perform public.qual_end(v_prev);
  return new;
end $$;
drop trigger if exists ba_touch_doc on public.fmea_row_sources;
create trigger ba_touch_doc after insert or update on public.fmea_row_sources for each row execute function public.fmea_row_sources_touch_doc();

-- Audit-Trail: am Datensatz der Fehlerkette (Typ „fmea“), nur echte Änderungen
create or replace function public.fmea_row_sources_audit() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_ref text; v_what text;
begin
  select d.nr || ' / ' || r.nr into v_ref from public.fmea_rows r join public.fmea_docs d on d.id = r.doc_id where r.id = new.row_id;
  v_what := case new.source_type when '8d' then '8D' when 'defect' then 'Fehler' when 'audit' then 'Audit' when 'protocol' then 'Maßprotokoll' else 'Dokument' end
            || ' ' || coalesce(nullif(new.source_label, ''), new.source_id);
  if tg_op = 'INSERT' then
    perform public.audit_append(new.org_id, null, 'fmea', new.row_id::text, v_ref, 'update', null, 'Quelle verknüpft: ' || v_what);
  elsif new.removed and not old.removed then
    perform public.audit_append(new.org_id, null, 'fmea', new.row_id::text, v_ref, 'update', null, 'Quelle entfernt (bleibt in früheren Revisionen sichtbar): ' || v_what);
  elsif new.note is distinct from old.note then
    perform public.audit_append(new.org_id, null, 'fmea', new.row_id::text, v_ref, 'update', null, 'Notiz zur Quelle geändert: ' || v_what);
  end if;
  return new;
end $$;
drop trigger if exists zz_audit on public.fmea_row_sources;
create trigger zz_audit after insert or update on public.fmea_row_sources for each row execute function public.fmea_row_sources_audit();

-- ---------- 4. Freigabe friert den Stand der Quellen ein ----------
-- Wie bisher; zusätzlich: aktive Verknüpfungen der FMEA bekommen frozen_rev und den Stand aus snapshot.quellen (je Verknüpfungs-ID).
create or replace function public.fmea_release(p_doc uuid, p_ch text, p_snapshot text, p_note text default '')
returns public.fmea_versions language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.fmea_docs; v public.fmea_versions; v_valid jsonb; v_ts text := public.js_iso(now()); v_by text; v_prev text; v_n int;
begin
  select * into d from public.fmea_docs where id = p_doc for update;
  if d.id is null or not public.can_approve(d.org_id) then raise exception 'Freigeben darf nur, wer das Freigabe-Recht hat' using errcode = '42501'; end if;
  if d.status = 'freigegeben' then raise exception 'FMEA ist schon freigegeben' using errcode = '23514'; end if;
  if char_length(coalesce(p_note, '')) > 2000 then raise exception 'Bemerkung höchstens 2000 Zeichen' using errcode = '23514'; end if;
  begin
    if jsonb_typeof(p_snapshot::jsonb) <> 'object' or not (p_snapshot::jsonb ? 'fmea') or (p_snapshot::jsonb #>> '{fmea,id}') <> d.id::text then raise exception 'x'; end if;
  exception when others then raise exception 'Ungültiger Freigabe-Stand' using errcode = '22023';
  end;
  select coalesce(jsonb_agg(c order by o), '[]') into v_valid from jsonb_array_elements(d.pending_confirms) with ordinality e(c, o) where c->>'ch' = p_ch;
  v_by := public.actor_name(d.org_id);
  v_prev := public.qual_begin();
  insert into public.fmea_versions (org_id, doc_id, label, rev, ts, role, by_name, note, snapshot, confirms, hash)
  values (d.org_id, d.id, 'V' || d.rev || '.0', d.rev, v_ts, public.app_role_of(public.org_level(d.org_id)), v_by, btrim(coalesce(p_note, '')), p_snapshot, v_valid,
          public.sha256_hex(p_snapshot || '|' || coalesce((select string_agg(c->>'hash', ',' order by o) from jsonb_array_elements(v_valid) with ordinality e(c, o)), '') || '|' || v_ts))
  returning * into v;
  update public.fmea_docs set status = 'freigegeben', pending_confirms = '[]' where id = d.id;
  perform public.fmea_rows_status(d.id, 'freigegeben');
  -- Quellen einfrieren (nur noch nicht eingefrorene, aktive Verknüpfungen)
  update public.fmea_row_sources s
     set frozen_rev = d.rev,
         frozen_state = coalesce((select q from jsonb_array_elements(case when jsonb_typeof(p_snapshot::jsonb -> 'quellen') = 'array' then p_snapshot::jsonb -> 'quellen' else '[]'::jsonb end) q
                                   where q ->> 'id' = s.id::text and jsonb_typeof(q) = 'object' limit 1), '{}'::jsonb)
   where s.doc_id = d.id and not s.removed and s.frozen_rev is null;
  perform public.qual_end(v_prev);
  v_n := jsonb_array_length(v_valid);
  perform public.audit_append(d.org_id, null, 'fmeadoc', d.id::text, d.nr, 'status', jsonb_build_object('version', jsonb_build_object('new', v.label), 'hash', jsonb_build_object('new', v.hash)),
    'FREIGEGEBEN als ' || v.label || ' · SHA-256 ' || left(v.hash, 16) || '… · ' || v_n || '/' || jsonb_array_length(d.team) || ' Team-Bestätigungen'
    || case when v.note <> '' then ' · „' || left(v.note, 200) || '“' else '' end);
  return v;
end $$;

-- ---------- 5. Row Level Security, Löschsperre, Rechte ----------
alter table public.fmea_row_sources enable row level security;
drop policy if exists p_select on public.fmea_row_sources;
create policy p_select on public.fmea_row_sources for select using (public.can_view_quality(org_id));
drop policy if exists p_insert on public.fmea_row_sources;
create policy p_insert on public.fmea_row_sources for insert with check (public.can_edit(org_id));
drop policy if exists p_update on public.fmea_row_sources;
create policy p_update on public.fmea_row_sources for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));

drop trigger if exists fmea_row_sources_no_delete on public.fmea_row_sources;
create trigger fmea_row_sources_no_delete before delete on public.fmea_row_sources for each row execute function public.no_delete();
select public.core_harden('public.fmea_row_sources'::regclass);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.fmea_row_sources from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant select, insert, update on public.fmea_row_sources to authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant select on public.fmea_row_sources to service_role; end if;
  -- Trigger-Funktionen nicht direkt aufrufbar
  revoke all on function public.fmea_row_sources_guard() from public;
  revoke all on function public.fmea_row_sources_touch_doc() from public;
  revoke all on function public.fmea_row_sources_audit() from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.fmea_row_sources_guard() from anon;
    revoke all on function public.fmea_row_sources_touch_doc() from anon;
    revoke all on function public.fmea_row_sources_audit() from anon;
  end if;
  -- fmea_release wurde ersetzt: Rechte wie zuvor
  revoke all on function public.fmea_release(uuid, text, text, text) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.fmea_release(uuid, text, text, text) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function public.fmea_release(uuid, text, text, text) to authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function public.fmea_release(uuid, text, text, text) to service_role; end if;
end $$;
