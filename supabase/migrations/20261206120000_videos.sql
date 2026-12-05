-- =====================================================================================================
-- ALL I CAN · Videos an Anleitungsschritten und Anlagen (AP 5k) · Supabase / PostgreSQL 15+
-- Kurze Clips (Richtwert ≤ 60 s, höchstens 90 s und 50 MB; MP4, WebM, MOV) in einem eigenen privaten Bucket. Wiederholbar.
--   · Bucket „videos“: Pfad <org_id>/<sha256> (inhaltsadressiert), nie änderbar oder löschbar; Lesen Mitglieder, Hochladen ab Bearbeiter.
--   · video_objects: Schlüssel der App („vid:<id>“) → SHA-256, Größe, Typ, Dauer, Titel. Eintragen nur über video_register (prüft das Objekt
--     im Bucket); ein Schlüssel zeigt für immer auf denselben Inhalt.
--   · Bildanleitung: Schritt mit optionalem „video“ {key, sha256, durationS, title, …}. Ins Siegel (dok_guide_part) kommt nur die Prüfsumme
--     des Videos – nie die Datei. Schritte ohne Video bleiben im Siegel unverändert (ältere Siegel gültig). Das Video muss in video_objects
--     derselben Firma mit derselben Prüfsumme liegen.
--   · asset_videos: Videos an Anlagen/Prüfmitteln (wie asset_documents: ungültig setzen statt löschen), nur über asset_video_add/_retire,
--     Eintrag in der Anlagen-Historie und im Audit-Trail.
-- VORAUSSETZUNG: Migrationen bis benachrichtigungen (AP 5j); dateien (1j), bildanleitung (5c), assets/fachdaten_cloud.
-- =====================================================================================================

-- ---------- 1. Bucket und Zugriff ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('videos', 'videos', false, 52428800, array['video/mp4', 'video/webm', 'video/quicktime'])
on conflict (id) do update set public = false, file_size_limit = 52428800, allowed_mime_types = array['video/mp4', 'video/webm', 'video/quicktime'];

drop policy if exists videos_read on storage.objects;
create policy videos_read on storage.objects for select
  using (bucket_id = 'videos' and name ~ '^[0-9a-f-]{36}/[0-9a-f]{64}$' and public.is_member(((storage.foldername(name))[1])::uuid));
drop policy if exists videos_write on storage.objects;
create policy videos_write on storage.objects for insert
  with check (bucket_id = 'videos' and name ~ '^[0-9a-f-]{36}/[0-9a-f]{64}$' and public.can_edit(((storage.foldername(name))[1])::uuid));

-- ---------- 2. Zuordnung Schlüssel → Video ----------
create table if not exists public.video_objects (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  video_key   text not null check (video_key ~ '^vid:[A-Za-z0-9_.-]{1,100}$'),
  sha256      text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  size        bigint not null check (size between 1 and 52428800),
  mime        text not null check (mime in ('video/mp4', 'video/webm', 'video/quicktime')),
  duration_s  numeric(5, 1) not null check (duration_s > 0 and duration_s <= 90),
  title       text not null default '' check (char_length(title) <= 80),
  created_at  timestamptz not null default now(),
  created_by  text not null default '',
  unique (org_id, video_key)
);
create index if not exists video_objects_sha_idx on public.video_objects (org_id, sha256);
drop trigger if exists ab_guard on public.video_objects;
create trigger ab_guard before insert or update on public.video_objects for each row execute function public.rpc_only_guard('Video-Zuordnung', 'frozen');

create or replace function public.video_register(p_org uuid, p_key text, p_sha256 text, p_size bigint, p_mime text, p_duration numeric, p_title text default '')
returns public.video_objects language plpgsql security definer set search_path = public as $$
declare v public.video_objects; v_prev text;
begin
  if not public.can_edit(p_org) then raise exception 'Videos hochladen dürfen Bearbeiter und QM-Leitung' using errcode = '42501'; end if;
  if coalesce(p_sha256, '') !~ '^[0-9a-f]{64}$' then raise exception 'Ungültige Prüfsumme' using errcode = '22023'; end if;
  if coalesce(p_key, '') !~ '^vid:[A-Za-z0-9_.-]{1,100}$' then raise exception 'Ungültiger Video-Schlüssel' using errcode = '22023'; end if;
  if coalesce(p_mime, '') not in ('video/mp4', 'video/webm', 'video/quicktime') then raise exception 'Nur MP4, WebM oder MOV' using errcode = '22023'; end if;
  if p_size is null or p_size < 1 or p_size > 52428800 then raise exception 'Video höchstens 50 MB' using errcode = '22023'; end if;
  if p_duration is null or p_duration <= 0 or p_duration > 90 then raise exception 'Video höchstens 90 Sekunden (Richtwert 60)' using errcode = '22023'; end if;
  select * into v from public.video_objects where org_id = p_org and video_key = p_key;
  if v.id is not null then
    if v.sha256 <> p_sha256 then raise exception 'Video-Schlüssel % zeigt schon auf einen anderen Inhalt', p_key using errcode = '23505'; end if;
    return v;
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'videos' and o.name = p_org::text || '/' || p_sha256) then
    raise exception 'Video liegt nicht im Speicher – bitte erneut hochladen' using errcode = '23503';
  end if;
  v_prev := public.qual_begin();
  insert into public.video_objects (org_id, video_key, sha256, size, mime, duration_s, title, created_by)
  values (p_org, p_key, p_sha256, p_size, p_mime, round(p_duration, 1), left(btrim(coalesce(p_title, '')), 80), public.actor_name(p_org))
  returning * into v;
  perform public.qual_end(v_prev);
  return v;
end $$;

-- ---------- 3. Bildanleitung: Video am Schritt ----------
-- Prüfung des Aufbaus (gleiche Regeln wie guideError in src/lib/guideLogic.ts) – Videos kommen dazu, alles andere unverändert
create or replace function public.dok_guide_video_error(g jsonb) returns text
language plpgsql immutable set search_path = public as $$
declare s jsonb; i int := 0; v jsonb;
begin
  if g is null or jsonb_typeof(g->'steps') <> 'array' then return null; end if;
  for s in select x from jsonb_array_elements(g->'steps') x loop
    i := i + 1;
    v := s->'video';
    if coalesce(jsonb_typeof(v), 'null') = 'null' then continue; end if;
    if jsonb_typeof(v) <> 'object' or coalesce(v->>'sha256', '') !~ '^[0-9a-f]{64}$' or coalesce(v->>'key', '') !~ '^vid:[A-Za-z0-9_.-]{1,100}$' then
      return 'Schritt ' || i || ': Video ohne Prüfsumme';
    end if;
    if jsonb_typeof(v->'durationS') <> 'number' or (v->>'durationS')::numeric <= 0 or (v->>'durationS')::numeric > 90 then return 'Schritt ' || i || ': Video höchstens 90 Sekunden'; end if;
    if jsonb_typeof(coalesce(v->'title', '""')) <> 'string' or char_length(coalesce(v->>'title', '')) > 80 then return 'Schritt ' || i || ': Videotitel höchstens 80 Zeichen'; end if;
  end loop;
  return null;
end $$;
do $$ begin
  alter table public.document_revisions drop constraint if exists document_revisions_guide_video_ok;
  alter table public.document_revisions add constraint document_revisions_guide_video_ok check (public.dok_guide_video_error(guide) is null);
end $$;

-- Siegel-Teil: je Schritt wie bisher; nur bei einem Video kommt dessen Prüfsumme als letztes Element dazu
create or replace function public.dok_guide_part(g jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select case when g is null then null else jsonb_build_object(
    'workplaceId', coalesce(g->'workplaceId', 'null'::jsonb), 'machine', coalesce(g->'machine', '""'::jsonb), 'article', coalesce(g->'article', '""'::jsonb),
    'psa', coalesce(g->'psa', '[]'::jsonb), 'tools', coalesce(g->'tools', '[]'::jsonb), 'minutes', coalesce(g->'minutes', 'null'::jsonb),
    'steps', coalesce((select jsonb_agg(jsonb_build_array(s->'id', s->'title', coalesce(s->'hint', '""'::jsonb), s->'level', coalesce(s->'pictos', '[]'::jsonb),
                        coalesce(s->'photo'->'sha256', 'null'::jsonb),
                        coalesce((select jsonb_agg(jsonb_build_array(m->'typ', m->'farbe', m->'x1', m->'y1', m->'x2', m->'y2') order by mo) from jsonb_array_elements(coalesce(s->'marks', '[]'::jsonb)) with ordinality mm(m, mo)), '[]'::jsonb),
                        coalesce(s->'confirm', 'false'::jsonb))
                        || case when jsonb_typeof(s->'video') = 'object' then jsonb_build_array(s->'video'->'sha256') else '[]'::jsonb end
                        order by o)
                       from jsonb_array_elements(g->'steps') with ordinality st(s, o)), '[]'::jsonb)) end
$$;

-- Videos der Anleitung müssen in derselben Firma mit derselben Prüfsumme hochgeladen sein (läuft nach ac_guide)
create or replace function public.document_revisions_video_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v jsonb; i int := 0;
begin
  if new.guide is null or (tg_op = 'UPDATE' and new.guide is not distinct from old.guide) then return new; end if;
  for v in select s->'video' from jsonb_array_elements(coalesce(new.guide->'steps', '[]'::jsonb)) s loop
    i := i + 1;
    if jsonb_typeof(v) = 'object' and not exists (select 1 from public.video_objects o where o.org_id = new.org_id and o.video_key = v->>'key' and o.sha256 = v->>'sha256') then
      raise exception 'Schritt %: Video nicht im Video-Speicher (oder Prüfsumme weicht ab)', i using errcode = '23503';
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists ad_guide_video on public.document_revisions;
create trigger ad_guide_video before insert or update on public.document_revisions for each row execute function public.document_revisions_video_guard();

-- ---------- 4. Videos an Anlagen ----------
create table if not exists public.asset_videos (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  asset_id    uuid not null references public.assets (id) on delete restrict,
  title       text not null check (char_length(btrim(title)) between 1 and 80),
  video_key   text not null check (video_key ~ '^vid:[A-Za-z0-9_.-]{1,100}$'),
  sha256      text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  duration_s  numeric(5, 1) not null,
  size        bigint not null,
  mime        text not null,
  at          timestamptz not null default now(),
  by_name     text not null default '',
  active      boolean not null default true
);
create index if not exists asset_videos_asset_idx on public.asset_videos (asset_id, active);
drop trigger if exists ab_guard on public.asset_videos;
create trigger ab_guard before insert or update on public.asset_videos for each row execute function public.rpc_only_guard('Anlagen-Video', 'open');
drop trigger if exists aa_by_name on public.asset_videos;
create trigger aa_by_name before insert on public.asset_videos for each row execute function public.fach_by_name();
drop trigger if exists zz_audit on public.asset_videos;
create trigger zz_audit after insert or update on public.asset_videos for each row execute function public.audit_row('asset', 'title');

create or replace function public.asset_video_add(p_asset uuid, p_key text, p_title text)
returns public.asset_videos language plpgsql security definer set search_path = public as $$
declare a public.assets; o public.video_objects; r public.asset_videos; v_prev text;
begin
  select * into a from public.assets where id = p_asset;
  if a.id is null or not public.can_edit(a.org_id) then raise exception 'Anlage nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if not a.active then raise exception 'Anlage ist ausgeschieden' using errcode = '23514'; end if;
  select * into o from public.video_objects where org_id = a.org_id and video_key = p_key;
  if o.id is null then raise exception 'Video nicht im Video-Speicher – bitte erneut hochladen' using errcode = '23503'; end if;
  if char_length(btrim(coalesce(p_title, ''))) < 1 then raise exception 'Titel fehlt' using errcode = '23514'; end if;
  if (select count(*) from public.asset_videos where asset_id = a.id and active) >= 10 then raise exception 'Höchstens 10 Videos je Anlage' using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  insert into public.asset_videos (org_id, asset_id, title, video_key, sha256, duration_s, size, mime)
  values (a.org_id, a.id, left(btrim(p_title), 80), o.video_key, o.sha256, o.duration_s, o.size, o.mime) returning * into r;
  perform public.qual_end(v_prev);
  perform public.asset_event_add(a, 'dokument', 'Video hinzugefügt: ' || r.title || ' (' || r.duration_s || ' s)', jsonb_build_object('path', r.video_key, 'name', r.title, 'sha256', r.sha256));
  return r;
end $$;

create or replace function public.asset_video_retire(p_id uuid)
returns public.asset_videos language plpgsql security definer set search_path = public as $$
declare r public.asset_videos; a public.assets; v_prev text;
begin
  select * into r from public.asset_videos where id = p_id for update;
  if r.id is null or not public.can_edit(r.org_id) then raise exception 'Video nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if not r.active then raise exception 'Video ist bereits ungültig' using errcode = '23514'; end if;
  v_prev := public.qual_begin();
  update public.asset_videos set active = false where id = r.id returning * into r;
  perform public.qual_end(v_prev);
  select * into a from public.assets where id = r.asset_id;
  perform public.asset_event_add(a, 'dokument', 'Video ungültig gesetzt: ' || r.title);
  return r;
end $$;

-- ---------- 5. Row Level Security, Löschsperre, Härtung, Rechte ----------
alter table public.video_objects enable row level security;
alter table public.asset_videos enable row level security;
drop policy if exists p_select on public.video_objects;
create policy p_select on public.video_objects for select using (public.is_member(org_id));
drop policy if exists p_select on public.asset_videos;
create policy p_select on public.asset_videos for select using (public.is_member(org_id) and public.area_allowed(org_id, 'anlagen'));
do $$
declare t text; f text;
begin
  foreach t in array array['video_objects', 'asset_videos'] loop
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
  foreach f in array array['public.video_register(uuid, text, text, bigint, text, numeric, text)', 'public.asset_video_add(uuid, text, text)', 'public.asset_video_retire(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  foreach f in array array['public.dok_guide_video_error(jsonb)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
  foreach f in array array['public.document_revisions_video_guard()'] loop execute format('revoke all on function %s from public', f); end loop;
end $$;
