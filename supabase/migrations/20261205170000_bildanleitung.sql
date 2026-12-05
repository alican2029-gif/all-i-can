-- =====================================================================================================
-- ALL I CAN · Bildanleitung („IKEA-Anleitung“, AP 5c) · Supabase / PostgreSQL 15+
-- Neue Inhaltsart 'anleitung' der Dokumentenlenkung: Schritte mit Foto, Markierungen und Piktogrammen statt Textwüste. Wiederholbar.
--   · documents.mode erlaubt zusätzlich 'anleitung'; document_revisions.guide (jsonb) trägt die Anleitung – nur bei dieser Inhaltsart.
--   · Aufbau und Grenzen prüft dok_guide_error (gleiche Regeln wie guideError in src/lib/guideLogic.ts): höchstens 40 Schritte, Titel bis
--     60, Hinweis bis 160 Zeichen, höchstens 3 verschiedene Piktogramme je Schritt, Fotos nur mit SHA-256, Markierungen 0..1, Arbeitsplatz
--     (falls gesetzt) aus den Arbeitsplätzen derselben Firma.
--   · Inhalt nur im Entwurf änderbar (wie alle übrigen Inhalte); Freigabe, Siegel, Archiv und Lesebestätigung unverändert aus 1i/5b.
--   · Siegel: Die App nimmt die Anleitung in fester Form (guideHashPart) in den Freigabe-Stand auf; bei der Freigabe vergleicht der Server
--     diesen Teil mit dok_guide_part(guide) der gespeicherten Fassung – abweichend = abgelehnt. Fassungen ohne Anleitung: unverändert.
--   · Fotos liegen wie alle Dateien im Bucket „files“ (fileStore, Schlüssel dok:<id>), hier nur Kenndaten mit SHA-256.
-- VORAUSSETZUNG: Migrationen bis lesebestaetigung (AP 5b).
-- =====================================================================================================

-- 1. Inhaltsart und Spalte
alter table public.documents drop constraint if exists documents_mode_check;
alter table public.documents add constraint documents_mode_check check (mode in ('text', 'datei', 'prozess', 'pruefkarte', 'anleitung'));
alter table public.document_revisions add column if not exists guide jsonb;

-- 2. Aufbau prüfen (null = in Ordnung)
create or replace function public.dok_guide_error(g jsonb) returns text
language plpgsql immutable set search_path = public as $$
declare s jsonb; m jsonb; i int := 0; v_ids text[] := '{}'; v numeric; k text;
  PSA constant text[] := array['handschuhe', 'brille', 'gehoer', 'schuhe', 'helm', 'kleidung'];
  PICTO constant text[] := array['handschuhe', 'brille', 'gehoer', 'schuhe', 'helm', 'kleidung', 'achtung', 'strom', 'heiss', 'quetsch', 'verboten',
                                 'drehmoment', 'werkzeug', 'messen', 'sicht', 'zeit', 'reinigen', 'oel', 'ok', 'nok'];
begin
  if g is null then return null; end if;
  if jsonb_typeof(g) <> 'object' or jsonb_typeof(g->'steps') <> 'array' then return 'Aufbau ungültig'; end if;
  if jsonb_array_length(g->'steps') > 40 then return 'Höchstens 40 Schritte'; end if;
  if jsonb_typeof(coalesce(g->'machine', '""')) <> 'string' or char_length(coalesce(g->>'machine', '')) > 80 then return 'Arbeitsplatz ungültig'; end if;
  if jsonb_typeof(coalesce(g->'article', '""')) <> 'string' or char_length(coalesce(g->>'article', '')) > 200 then return 'Artikel ungültig'; end if;
  if coalesce(jsonb_typeof(g->'workplaceId'), 'null') not in ('null', 'string') then return 'Arbeitsplatz ungültig'; end if;
  if jsonb_typeof(coalesce(g->'tools', '[]')) <> 'array' or jsonb_array_length(coalesce(g->'tools', '[]')) > 10
     or exists (select 1 from jsonb_array_elements(coalesce(g->'tools', '[]')) t where jsonb_typeof(t) <> 'string' or char_length(t #>> '{}') > 60) then
    return 'Höchstens 10 Werkzeuge mit je 60 Zeichen';
  end if;
  if jsonb_typeof(coalesce(g->'psa', '[]')) <> 'array'
     or exists (select 1 from jsonb_array_elements_text(coalesce(g->'psa', '[]')) p where p <> all (PSA)) then return 'Unbekannte Schutzausrüstung'; end if;
  if coalesce(jsonb_typeof(g->'minutes'), 'null') <> 'null' then
    if jsonb_typeof(g->'minutes') <> 'number' then return 'Dauer 1–600 Minuten'; end if;
    v := (g->>'minutes')::numeric;
    if v <> trunc(v) or v < 1 or v > 600 then return 'Dauer 1–600 Minuten'; end if;
  end if;
  for s in select x from jsonb_array_elements(g->'steps') x loop
    i := i + 1;
    if jsonb_typeof(s) <> 'object' then return 'Schritt ' || i || ': Aufbau ungültig'; end if;
    k := s->>'id';
    if coalesce(btrim(k), '') = '' or k = any (v_ids) then return 'Schritt ' || i || ': ID fehlt oder doppelt'; end if;
    v_ids := v_ids || k;
    if jsonb_typeof(s->'title') <> 'string' or char_length(btrim(s->>'title')) > 60 then return 'Schritt ' || i || ': Titel höchstens 60 Zeichen'; end if;
    if jsonb_typeof(coalesce(s->'hint', '""')) <> 'string' or char_length(btrim(coalesce(s->>'hint', ''))) > 160 then return 'Schritt ' || i || ': Hinweis höchstens 160 Zeichen'; end if;
    if coalesce(s->>'level', '') not in ('info', 'achtung', 'gefahr') then return 'Schritt ' || i || ': Stufe unbekannt'; end if;
    if jsonb_typeof(coalesce(s->'pictos', '[]')) <> 'array' or jsonb_array_length(coalesce(s->'pictos', '[]')) > 3
       or exists (select 1 from jsonb_array_elements_text(coalesce(s->'pictos', '[]')) p where p <> all (PICTO))
       or (select count(distinct p) from jsonb_array_elements_text(coalesce(s->'pictos', '[]')) p) <> jsonb_array_length(coalesce(s->'pictos', '[]')) then
      return 'Schritt ' || i || ': höchstens 3 verschiedene Piktogramme';
    end if;
    if coalesce(jsonb_typeof(s->'photo'), 'null') <> 'null' and (jsonb_typeof(s->'photo') <> 'object' or coalesce(s->'photo'->>'sha256', '') !~ '^[0-9a-f]{64}$') then
      return 'Schritt ' || i || ': Foto ohne Prüfsumme';
    end if;
    if jsonb_typeof(coalesce(s->'marks', '[]')) <> 'array' or jsonb_array_length(coalesce(s->'marks', '[]')) > 30 then return 'Schritt ' || i || ': Markierungen ungültig'; end if;
    if jsonb_array_length(coalesce(s->'marks', '[]')) > 0 and coalesce(jsonb_typeof(s->'photo'), 'null') = 'null' then return 'Schritt ' || i || ': Markierungen ohne Foto'; end if;
    for m in select x from jsonb_array_elements(coalesce(s->'marks', '[]')) x loop
      if jsonb_typeof(m) <> 'object' or coalesce(m->>'typ', '') not in ('pfeil', 'markierung', 'nullpunkt') or coalesce(m->>'farbe', '') not in ('gelb', 'rot', 'gruen', 'blau') then
        return 'Schritt ' || i || ': Markierung ungültig';
      end if;
      foreach k in array array['x1', 'y1', 'x2', 'y2'] loop
        if jsonb_typeof(m->k) <> 'number' or (m->>k)::numeric < 0 or (m->>k)::numeric > 1 then return 'Schritt ' || i || ': Markierung außerhalb des Bilds'; end if;
      end loop;
    end loop;
    if coalesce(jsonb_typeof(s->'confirm'), 'boolean') <> 'boolean' then return 'Schritt ' || i || ': Antippen ja/nein'; end if;
  end loop;
  return null;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'document_revisions_guide_ok') then
    alter table public.document_revisions add constraint document_revisions_guide_ok check (public.dok_guide_error(guide) is null and (guide is null or pg_column_size(guide) < 2000000));
  end if;
end $$;

-- 3. Teil des Siegels in fester Form (wie guideHashPart in src/lib/guideLogic.ts)
create or replace function public.dok_guide_part(g jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select case when g is null then null else jsonb_build_object(
    'workplaceId', coalesce(g->'workplaceId', 'null'::jsonb), 'machine', coalesce(g->'machine', '""'::jsonb), 'article', coalesce(g->'article', '""'::jsonb),
    'psa', coalesce(g->'psa', '[]'::jsonb), 'tools', coalesce(g->'tools', '[]'::jsonb), 'minutes', coalesce(g->'minutes', 'null'::jsonb),
    'steps', coalesce((select jsonb_agg(jsonb_build_array(s->'id', s->'title', coalesce(s->'hint', '""'::jsonb), s->'level', coalesce(s->'pictos', '[]'::jsonb),
                        coalesce(s->'photo'->'sha256', 'null'::jsonb),
                        coalesce((select jsonb_agg(jsonb_build_array(m->'typ', m->'farbe', m->'x1', m->'y1', m->'x2', m->'y2') order by mo) from jsonb_array_elements(coalesce(s->'marks', '[]'::jsonb)) with ordinality mm(m, mo)), '[]'::jsonb),
                        coalesce(s->'confirm', 'false'::jsonb)) order by o)
                       from jsonb_array_elements(g->'steps') with ordinality st(s, o)), '[]'::jsonb)) end
$$;

-- 4. Regeln: Anleitung nur bei Inhaltsart 'anleitung', nur im Entwurf änderbar, Arbeitsplatz der Firma, Siegel passt bei der Freigabe
create or replace function public.document_revisions_guide_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_mode text; v_wp text;
begin
  select mode into v_mode from public.documents where id = new.document_id;
  if new.guide is not null and v_mode is distinct from 'anleitung' then
    raise exception 'Eine Bildanleitung gibt es nur bei der Inhaltsart „Bildanleitung“' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and old.status <> 'entwurf' and new.guide is distinct from old.guide then
    raise exception 'Rev. % ist % – der Inhalt ist nicht mehr änderbar', old.rev, old.status using errcode = '42501';
  end if;
  v_wp := new.guide->>'workplaceId';
  if v_wp is not null and (tg_op = 'INSERT' or v_wp is distinct from old.guide->>'workplaceId') then
    if v_wp !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or not exists (select 1 from public.workplaces w where w.id = v_wp::uuid and w.org_id = new.org_id) then
      raise exception 'Arbeitsplatz der Bildanleitung gibt es nicht' using errcode = '23503';
    end if;
  end if;
  -- Freigabe: eingereichter Stand muss die gespeicherte Anleitung enthalten (und umgekehrt)
  if tg_op = 'UPDATE' and new.status = 'gueltig' and old.status = 'in_pruefung' then
    if (new.release_body::jsonb -> 'guide') is distinct from public.dok_guide_part(new.guide) then
      raise exception 'Freigabe-Stand passt nicht zur gespeicherten Bildanleitung – bitte neu laden' using errcode = '40001';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ac_guide on public.document_revisions;
create trigger ac_guide before insert or update on public.document_revisions for each row execute function public.document_revisions_guide_guard();

-- 5. Rechte (nur interne Prüfungen; keine neuen RPCs)
do $$
declare f text;
begin
  foreach f in array array['public.dok_guide_error(jsonb)', 'public.dok_guide_part(jsonb)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
