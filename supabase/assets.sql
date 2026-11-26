-- =====================================================================================================
-- ALL I CAN · Asset- & Instandhaltungs-Manager · Supabase-Schema (PostgreSQL 15+)
-- Maschinen und Prüfmittel in EINER Tabelle (assets), dazu Historie (asset_events, nur anhängen)
-- und Dokumente (asset_documents). Dateien im privaten Storage-Bucket „asset-files“.
--
-- Stand: vorbereitet für den Umstieg. Die App arbeitet im Prototyp noch mit dem Browser-Speicher;
-- die TypeScript-Typen und Umwandlungen dazu stehen in src/lib/assetDb.ts.
--
-- ANNAHME (bitte an euer Login-Modell anpassen): Es gibt eine Tabelle public.memberships
--   (user_id uuid → auth.users, org_id uuid, level text in 'host','admin','leitung','bearbeiter','melder','leser', active boolean).
-- Diese Rechte-Stufen entsprechen denen der App (CLAUDE.md, Abschnitt 4).
-- =====================================================================================================

create extension if not exists pgcrypto;

-- ---------- Typen ----------
do $$ begin
  create type public.asset_kind as enum ('maschine', 'pruefmittel');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.asset_event_kind as enum ('anlage', 'defekt', 'reparatur', 'pruefung', 'freigabe', 'aenderung', 'dokument', 'ausgeschieden');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.asset_doc_kind as enum ('anleitung', 'wartungsplan', 'zertifikat', 'sonstiges');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.asset_ampel as enum ('gruen', 'gelb', 'rot');
exception when duplicate_object then null; end $$;

-- ---------- Rechte-Hilfen (lesen die Mitgliedschaft der angemeldeten Person) ----------
create or replace function public.org_level(p_org uuid) returns text
language sql stable security definer set search_path = public as $$
  select m.level from public.memberships m
  where m.user_id = auth.uid() and m.org_id = p_org and m.active
  limit 1
$$;
create or replace function public.is_member(p_org uuid) returns boolean
language sql stable as $$ select public.org_level(p_org) is not null $$;
-- Defekt melden: alle außer „Nur lesen“
create or replace function public.can_report(p_org uuid) returns boolean
language sql stable as $$ select coalesce(public.org_level(p_org) in ('host','admin','leitung','bearbeiter','melder'), false) $$;
-- Anlegen, Prüfung eintragen, Reparatur, Dokumente: Bearbeiter und höher
create or replace function public.can_edit(p_org uuid) returns boolean
language sql stable as $$ select coalesce(public.org_level(p_org) in ('host','admin','leitung','bearbeiter'), false) $$;

-- ---------- Tabelle: assets ----------
create table if not exists public.assets (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null,
  nr               text not null,                                   -- AN-001 / PM-001, steht im QR-Code
  kind             public.asset_kind not null,
  name             text not null check (char_length(btrim(name)) >= 2),
  serial           text not null default '',
  location         text not null check (char_length(btrim(location)) >= 1),
  workplace_id     uuid,                                            -- Maschine → Arbeitsplatz-Stammdaten
  mittel_id        text,                                            -- Prüfmittel-Typ (eingebaut oder eigenes)
  photo_path       text,                                            -- Pfad im Bucket asset-files
  photo_sha256     text check (photo_sha256 is null or photo_sha256 ~ '^[0-9a-f]{64}$'),
  check_kind       text not null default '',
  interval_months  integer not null default 12 check (interval_months between 0 and 120),
  warn_days        integer not null default 30 check (warn_days between 0 and 365),
  block_on_expiry  boolean not null default false,
  last_check       date,
  next_due         date,
  locked           boolean not null default false,
  lock_reason      text not null default '',
  locked_at        timestamptz,
  locked_by        text,
  needs_check      boolean not null default false,
  owner            text not null check (char_length(btrim(owner)) >= 1),      -- Ansprechpartner intern
  service          jsonb not null default '{"name":"","company":"","phone":"","email":""}'::jsonb,
  procurement      jsonb not null default '{"name":"","company":"","phone":"","email":""}'::jsonb,
  note             text not null default '',
  active           boolean not null default true,
  retired_at       timestamptz,
  created_at       timestamptz not null default now(),
  created_by       text not null,
  updated_at       timestamptz not null default now(),
  constraint assets_nr_unique unique (org_id, nr),
  constraint assets_check_kind_needed check (interval_months = 0 or char_length(btrim(check_kind)) > 0),
  constraint assets_contact_shape check (service ?& array['name','company','phone','email'] and procurement ?& array['name','company','phone','email'])
);
create index if not exists assets_org_due_idx on public.assets (org_id, active, next_due);
create index if not exists assets_org_kind_idx on public.assets (org_id, kind);

-- ---------- Tabelle: asset_events (Historie – nur anhängen, nie ändern) ----------
create table if not exists public.asset_events (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  asset_id     uuid not null references public.assets(id) on delete restrict,
  at           timestamptz not null default now(),
  by_name      text not null,
  by_user      uuid default auth.uid(),
  kind         public.asset_event_kind not null,
  text         text not null,
  result       text check (result in ('io','nio')),
  check_date   date,
  next_due     date,
  file_path    text,
  file_name    text,
  file_sha256  text check (file_sha256 is null or file_sha256 ~ '^[0-9a-f]{64}$'),
  constraint asset_events_check_fields check (kind <> 'pruefung' or (result is not null and check_date is not null))
);
create index if not exists asset_events_asset_idx on public.asset_events (asset_id, at desc);

-- ---------- Tabelle: asset_documents ----------
create table if not exists public.asset_documents (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  asset_id     uuid not null references public.assets(id) on delete restrict,
  title        text not null,
  kind         public.asset_doc_kind not null default 'sonstiges',
  file_path    text not null,
  file_name    text not null,
  file_type    text not null default 'application/octet-stream',
  file_size    bigint not null check (file_size between 1 and 15728640),   -- max. 15 MB
  file_sha256  text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  at           timestamptz not null default now(),
  by_name      text not null,
  active       boolean not null default true                              -- ungültig statt löschen
);
create index if not exists asset_documents_asset_idx on public.asset_documents (asset_id, active);

-- ---------- Ampel als Ansicht (Grün/Gelb/Rot wird berechnet, nie gespeichert) ----------
create or replace view public.assets_with_status with (security_invoker = true) as
select a.*,
  case
    when not a.active then 'rot'::public.asset_ampel
    when a.locked then 'rot'::public.asset_ampel
    when a.next_due is not null and a.next_due < current_date and a.block_on_expiry then 'rot'::public.asset_ampel
    when a.next_due is not null and a.next_due <= current_date + a.warn_days then 'gelb'::public.asset_ampel
    else 'gruen'::public.asset_ampel
  end as ampel,
  case when a.next_due is null then null else (a.next_due - current_date) end as days_left
from public.assets a;

-- ---------- updated_at pflegen ----------
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists assets_touch on public.assets;
create trigger assets_touch before update on public.assets for each row execute function public.touch_updated_at();

-- ---------- Historie unveränderlich (zusätzlich zu den fehlenden UPDATE/DELETE-Policies) ----------
create or replace function public.asset_events_immutable() returns trigger language plpgsql as $$
begin raise exception 'Historie ist unveränderlich (ISO 9001: aufbewahrte Information)'; end $$;
drop trigger if exists asset_events_no_update on public.asset_events;
create trigger asset_events_no_update before update or delete on public.asset_events for each row execute function public.asset_events_immutable();

-- =====================================================================================================
-- Geschäftslogik serverseitig (eine Transaktion: Status + Historie gemeinsam oder gar nicht)
-- =====================================================================================================

-- Defekt melden: sofort ROT + Historien-Eintrag
create or replace function public.asset_report_defect(p_asset uuid, p_text text, p_by text, p_file_path text default null, p_file_sha256 text default null)
returns public.assets language plpgsql security invoker as $$
declare a public.assets;
begin
  -- erst lesen (Sichtbarkeit), dann Rechte prüfen, dann sperren – so bekommt „Nur lesen“ eine klare Meldung
  select * into a from public.assets where id = p_asset;
  if not found then raise exception 'Asset nicht gefunden'; end if;
  if not public.can_report(a.org_id) then raise exception 'Keine Berechtigung'; end if;
  perform 1 from public.assets where id = p_asset for update;
  if char_length(btrim(coalesce(p_text,''))) < 5 then raise exception 'Bitte kurz beschreiben, was defekt ist (mind. 5 Zeichen)'; end if;
  update public.assets set locked = true, lock_reason = 'Defekt: ' || left(btrim(p_text), 90), locked_at = now(), locked_by = p_by, needs_check = false
   where id = p_asset returning * into a;
  insert into public.asset_events (org_id, asset_id, by_name, kind, text, file_path, file_sha256)
  values (a.org_id, a.id, p_by, 'defekt', btrim(p_text), p_file_path, p_file_sha256);
  return a;
end $$;

-- Reparatur abgeschlossen: Maschine frei; Prüfmittel bleibt gesperrt bis Prüfung i.O.
create or replace function public.asset_repaired(p_asset uuid, p_text text, p_by text)
returns public.assets language plpgsql security invoker as $$
declare a public.assets; recheck boolean;
begin
  -- erst lesen (Sichtbarkeit), dann Rechte prüfen, dann sperren – so bekommt „Nur lesen“ eine klare Meldung
  select * into a from public.assets where id = p_asset;
  if not found then raise exception 'Asset nicht gefunden'; end if;
  if not public.can_edit(a.org_id) then raise exception 'Keine Berechtigung'; end if;
  select * into a from public.assets where id = p_asset for update;
  if not a.locked then raise exception 'Nicht gesperrt'; end if;
  if char_length(btrim(coalesce(p_text,''))) < 10 then raise exception 'Bitte beschreiben, was gemacht wurde (mind. 10 Zeichen)'; end if;
  recheck := a.kind = 'pruefmittel';
  if recheck then
    update public.assets set lock_reason = 'Nach Reparatur: Prüfung i.O. erforderlich', needs_check = true where id = p_asset returning * into a;
  else
    update public.assets set locked = false, lock_reason = '', locked_at = null, locked_by = null, needs_check = false where id = p_asset returning * into a;
  end if;
  insert into public.asset_events (org_id, asset_id, by_name, kind, text)
  values (a.org_id, a.id, p_by, 'reparatur', btrim(p_text) || case when recheck then ' – gesperrt bis zur Prüfung i.O.' else ' – freigegeben' end);
  return a;
end $$;

-- Prüfung eintragen (Protokoll Pflicht): i.O. → Fälligkeit = Prüfdatum + Intervall, Sperre aufheben (außer offener Defekt);
-- n.i.O. → gesperrt. Die Ampel (Ansicht) springt damit automatisch auf Grün bzw. Rot.
create or replace function public.asset_record_check(p_asset uuid, p_date date, p_result text, p_note text, p_by text, p_file_path text, p_file_name text, p_file_sha256 text)
returns public.assets language plpgsql security invoker as $$
declare a public.assets; v_next date; open_defect boolean; v_text text;
begin
  -- erst lesen (Sichtbarkeit), dann Rechte prüfen, dann sperren – so bekommt „Nur lesen“ eine klare Meldung
  select * into a from public.assets where id = p_asset;
  if not found then raise exception 'Asset nicht gefunden'; end if;
  if not public.can_edit(a.org_id) then raise exception 'Keine Berechtigung'; end if;
  select * into a from public.assets where id = p_asset for update;
  if p_result not in ('io','nio') then raise exception 'Ergebnis muss io oder nio sein'; end if;
  if p_date > current_date then raise exception 'Prüfdatum darf nicht in der Zukunft liegen'; end if;
  if coalesce(p_file_path,'') = '' or coalesce(p_file_sha256,'') !~ '^[0-9a-f]{64}$' then raise exception 'Prüfprotokoll fehlt – ohne Nachweis keine Freigabe'; end if;
  if p_result = 'nio' and char_length(btrim(coalesce(p_note,''))) < 5 then raise exception 'Bei n.i.O. bitte den Befund beschreiben'; end if;
  open_defect := a.locked and not a.needs_check and a.lock_reason like 'Defekt%';
  v_text := coalesce(nullif(a.check_kind,''), 'Prüfung') || ' am ' || to_char(p_date, 'DD.MM.YYYY') || ': ' || case when p_result = 'io' then 'i.O.' else 'n.i.O.' end
            || case when btrim(coalesce(p_note,'')) <> '' then ' – ' || btrim(p_note) else '' end;
  if p_result = 'io' then
    v_next := case when a.interval_months > 0 then (p_date + make_interval(months => a.interval_months))::date else null end;
    update public.assets set last_check = p_date, next_due = v_next,
      locked = case when open_defect then locked else false end,
      lock_reason = case when open_defect then lock_reason else '' end,
      locked_at = case when open_defect then locked_at else null end,
      locked_by = case when open_defect then locked_by else null end,
      needs_check = false
     where id = p_asset returning * into a;
  else
    v_next := a.next_due;
    update public.assets set last_check = p_date, locked = true, lock_reason = 'Prüfung n.i.O.: ' || left(btrim(p_note), 80), locked_at = now(), locked_by = p_by, needs_check = true
     where id = p_asset returning * into a;
  end if;
  insert into public.asset_events (org_id, asset_id, by_name, kind, text, result, check_date, next_due, file_path, file_name, file_sha256)
  values (a.org_id, a.id, p_by, 'pruefung', v_text, p_result, p_date, v_next, p_file_path, p_file_name, p_file_sha256);
  return a;
end $$;

-- =====================================================================================================
-- Row Level Security – jede Tabelle, keine ohne Policy
-- =====================================================================================================
alter table public.assets enable row level security;
alter table public.asset_events enable row level security;
alter table public.asset_documents enable row level security;

drop policy if exists assets_select on public.assets;
create policy assets_select on public.assets for select using (public.is_member(org_id));
drop policy if exists assets_insert on public.assets;
create policy assets_insert on public.assets for insert with check (public.can_edit(org_id));
-- Direktes UPDATE nur für Bearbeiter; Defekt melden läuft über asset_report_defect (Melder) – deren Prüfung steht in der Funktion
drop policy if exists assets_update on public.assets;
create policy assets_update on public.assets for update using (public.can_report(org_id)) with check (public.can_report(org_id));
-- Kein DELETE: ausscheiden statt löschen (active = false)

drop policy if exists asset_events_select on public.asset_events;
create policy asset_events_select on public.asset_events for select using (public.is_member(org_id));
drop policy if exists asset_events_insert on public.asset_events;
create policy asset_events_insert on public.asset_events for insert with check (public.can_report(org_id) and by_user = auth.uid());
-- Kein UPDATE / DELETE (Trigger blockt zusätzlich)

drop policy if exists asset_documents_select on public.asset_documents;
create policy asset_documents_select on public.asset_documents for select using (public.is_member(org_id));
drop policy if exists asset_documents_insert on public.asset_documents;
create policy asset_documents_insert on public.asset_documents for insert with check (public.can_edit(org_id));
drop policy if exists asset_documents_update on public.asset_documents;
create policy asset_documents_update on public.asset_documents for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));

-- Hinweis: Weil assets_update auch Meldern UPDATE erlaubt (für asset_report_defect mit security invoker),
-- begrenzt dieser Trigger, was ein Melder ändern darf: nur die Sperr-Felder.
create or replace function public.assets_guard_melder() returns trigger language plpgsql as $$
begin
  if public.can_edit(old.org_id) then return new; end if;
  if (new.locked is distinct from true)
     or (to_jsonb(new) - array['locked','lock_reason','locked_at','locked_by','needs_check','updated_at'])
        is distinct from (to_jsonb(old) - array['locked','lock_reason','locked_at','locked_by','needs_check','updated_at']) then
    raise exception 'Melder dürfen nur einen Defekt melden (sperren)';
  end if;
  return new;
end $$;
drop trigger if exists assets_guard on public.assets;
create trigger assets_guard before update on public.assets for each row execute function public.assets_guard_melder();

-- ---------- Rechte der Datenbank-Rollen (Supabase: anon = nicht angemeldet, authenticated = angemeldet) ----------
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.assets, public.asset_events, public.asset_documents, public.assets_with_status from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select, insert, update on public.assets, public.asset_documents to authenticated;
    grant select, insert on public.asset_events to authenticated;
    grant select on public.assets_with_status to authenticated;
    revoke delete on public.assets, public.asset_events, public.asset_documents from authenticated;
    revoke update on public.asset_events from authenticated;
  end if;
end $$;

-- =====================================================================================================
-- Storage: privater Bucket „asset-files“ – Pfad: <org_id>/<asset_id>/<datei-uuid>-<dateiname>
-- Auslieferung nur über signierte Links mit kurzer Ablaufzeit (createSignedUrl, 60–300 s).
-- =====================================================================================================
insert into storage.buckets (id, name, public, file_size_limit)
values ('asset-files', 'asset-files', false, 15728640)
on conflict (id) do update set public = false, file_size_limit = 15728640;

drop policy if exists asset_files_read on storage.objects;
create policy asset_files_read on storage.objects for select
  using (bucket_id = 'asset-files' and public.is_member(((storage.foldername(name))[1])::uuid));
drop policy if exists asset_files_write on storage.objects;
create policy asset_files_write on storage.objects for insert
  with check (bucket_id = 'asset-files' and public.can_report(((storage.foldername(name))[1])::uuid));
-- Kein UPDATE/DELETE auf Dateien: Nachweise bleiben erhalten (neue Datei = neuer Pfad)
