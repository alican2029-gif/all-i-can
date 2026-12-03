-- =====================================================================================================
-- ALL I CAN · Dateien im Storage (AP 1, Teilschritt 1j) · Supabase / PostgreSQL 15+
-- Ersetzt den Datei-Speicher des Browsers (IndexedDB) durch Supabase Storage. Läuft nach 1a–1i. Wiederholbar.
--   · Bereichs-Schalter im Frontend: dateien (src/lib/fileStore.ts bleibt die einzige Schnittstelle put/get/del).
--   · Privater Bucket „files“, inhaltsadressiert: Pfad <org_id>/<sha256> – gleiche Datei liegt je Firma nur einmal,
--     ein Objekt ist nie änderbar und nie löschbar (keine UPDATE-/DELETE-Policy). Auslieferung nur über signierte,
--     befristete Links (createSignedUrl, 60 s).
--   · file_objects: Schlüssel der App (z. B. „dok:<id>“ für Dokument-Dateien, Prüfkarten-Fotos, Prüfmittel-Bilder, Anlagen-Dateien,
--     „<id>“ für Zeichnungen der Maßprotokolle) → SHA-256, Größe, Typ, wer und wann. Eintragen nur über file_register: prüft,
--     dass das Objekt im Bucket liegt; ein Schlüssel zeigt für immer auf denselben Inhalt (neuer Inhalt = neuer Schlüssel).
--   · Verweise in den Fachtabellen („local/<id>“ + SHA-256) bleiben gültig: der Schlüssel löst über file_objects auf.
-- VORAUSSETZUNG: Migrationen core … dokumente (1a–1i).
-- =====================================================================================================

-- =====================================================================================================
-- 1. Bucket und Zugriff
-- =====================================================================================================
insert into storage.buckets (id, name, public, file_size_limit)
values ('files', 'files', false, 26214400)
on conflict (id) do update set public = false, file_size_limit = 26214400;

-- Lesen: Mitglieder der Firma (erster Ordner = org_id); Hochladen: ab Melder (Prüfkarten-Fotos, Prüfergebnisse);
-- Pfadname = <org_id>/<64 Hex-Zeichen>, sonst abgelehnt. Kein UPDATE/DELETE: Nachweise bleiben erhalten.
drop policy if exists files_read on storage.objects;
create policy files_read on storage.objects for select
  using (bucket_id = 'files' and name ~ '^[0-9a-f-]{36}/[0-9a-f]{64}$' and public.is_member(((storage.foldername(name))[1])::uuid));
drop policy if exists files_write on storage.objects;
create policy files_write on storage.objects for insert
  with check (bucket_id = 'files' and name ~ '^[0-9a-f-]{36}/[0-9a-f]{64}$' and public.can_report(((storage.foldername(name))[1])::uuid));

-- =====================================================================================================
-- 2. Zuordnung Schlüssel → Inhalt
-- =====================================================================================================
create table if not exists public.file_objects (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  file_key    text not null check (file_key ~ '^[A-Za-z0-9:_.-]{1,120}$'),
  sha256      text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  size        bigint not null check (size between 1 and 26214400),
  mime        text not null default 'application/octet-stream' check (char_length(mime) <= 120),
  created_at  timestamptz not null default now(),
  created_by  text not null default '',
  unique (org_id, file_key)
);
create index if not exists file_objects_sha_idx on public.file_objects (org_id, sha256);

drop trigger if exists ab_guard on public.file_objects;
create trigger ab_guard before insert or update on public.file_objects for each row execute function public.rpc_only_guard('Datei-Zuordnung', 'frozen');

-- Datei eintragen: liegt das Objekt im Bucket? Gleicher Schlüssel mit gleichem Inhalt = ok (wiederholter Upload), anderer Inhalt = Fehler.
create or replace function public.file_register(p_org uuid, p_key text, p_sha256 text, p_size bigint, p_mime text default '')
returns public.file_objects language plpgsql security definer set search_path = public as $$
declare f public.file_objects; v_prev text;
begin
  if not public.can_report(p_org) then raise exception 'Keine Berechtigung zum Hochladen' using errcode = '42501'; end if;
  if coalesce(p_sha256, '') !~ '^[0-9a-f]{64}$' then raise exception 'Ungültige Prüfsumme' using errcode = '22023'; end if;
  if coalesce(p_key, '') !~ '^[A-Za-z0-9:_.-]{1,120}$' then raise exception 'Ungültiger Datei-Schlüssel' using errcode = '22023'; end if;
  select * into f from public.file_objects where org_id = p_org and file_key = p_key;
  if f.id is not null then
    if f.sha256 <> p_sha256 then raise exception 'Datei-Schlüssel % zeigt schon auf einen anderen Inhalt', p_key using errcode = '23505'; end if;
    return f;
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'files' and o.name = p_org::text || '/' || p_sha256) then
    raise exception 'Datei liegt nicht im Speicher – bitte erneut hochladen' using errcode = '23503';
  end if;
  v_prev := public.qual_begin();
  insert into public.file_objects (org_id, file_key, sha256, size, mime, created_by)
  values (p_org, p_key, p_sha256, p_size, left(coalesce(nullif(btrim(p_mime), ''), 'application/octet-stream'), 120), public.actor_name(p_org))
  returning * into f;
  perform public.qual_end(v_prev);
  return f;
end $$;

-- =====================================================================================================
-- 3. Row Level Security, Löschsperre, Rechte
-- =====================================================================================================
alter table public.file_objects enable row level security;
drop policy if exists p_select on public.file_objects;
create policy p_select on public.file_objects for select using (public.is_member(org_id));

do $$
begin
  drop trigger if exists file_objects_no_delete on public.file_objects;
  create trigger file_objects_no_delete before delete on public.file_objects for each row execute function public.no_delete();
  perform public.core_harden('public.file_objects'::regclass);
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.file_objects from anon;
    revoke all on function public.file_register(uuid, text, text, bigint, text) from anon;
  end if;
  revoke all on function public.file_register(uuid, text, text, bigint, text) from public;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select on public.file_objects to authenticated;
    revoke insert, update on public.file_objects from authenticated;
    grant execute on function public.file_register(uuid, text, text, bigint, text) to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select on public.file_objects to service_role;
    grant execute on function public.file_register(uuid, text, text, bigint, text) to service_role;
  end if;
end $$;
