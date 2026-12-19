-- =====================================================================================================
-- ALL I CAN · QMS-Ausbau Paket 3.1: Textschicht hochgeladener PDFs je Dokument-Revision, Volltextsuche mit Fundstelle, PDF-Vergleich
-- Wiederholbar. VORAUSSETZUNG: Migration 20261129090000_dokumente.sql (documents, document_revisions) und 20261127130000_qualitaet.sql
-- (can_view_quality, qual_begin/qual_end).
--
--   · document_texts: je Dokument-Revision höchstens EIN Text (document_id, rev). Der Browser liest die Textschicht beim Hochladen
--     (pdf.js), der Server speichert nur das Ergebnis; keine KI, kein OCR, kein externer Dienst.
--       - status: ok (alle Seiten gelesen) | teilweise (gekürzt ab Seite n: Seiten- oder Zeichenlimit) | leer (keine lesbare Textschicht)
--                 | geschuetzt (Kennwort) | zu_gross (Datei zu groß, nichts gelesen). Fehlversuche (unlesbar, Zeitüberschreitung)
--                 werden NICHT gespeichert – ein neuer Leseversuch bleibt möglich.
--       - Zeichenlimit hart: chars <= 200000 (nachgerechnet im Trigger aus dem Text, nicht aus der Angabe des Aufrufers), höchstens 1000 Seiten.
--       - pages = jsonb-Array mit dem Text je Seite (Index 0 = Seite 1); fts = tsvector (Konfiguration „german“) mit GIN-Index, vom Server gesetzt.
--       - Speichern nur über document_text_save (can_edit + Bereich dokumente, Prüfsumme der Datei der Revision muss passen).
--         Ersetzen (neue Datei oder erneuter Leseversuch) nur, solange die Revision ein Entwurf ist; ab „in Prüfung“ und bei freigegebenen
--         Fassungen ist der Text unveränderlich (ein erster Text darf für Altbestand nachträglich angelegt werden). Kein DELETE.
--       - Die Fassung selbst (release_body, hash, Siegel) bleibt unberührt: der Text ist ein Zusatz, kein Teil des Siegels.
--   · Lesen: Metadaten über die Tabelle (Spaltenrechte: pages und fts sind für die App-Rollen NICHT lesbar), Seitentext nur einzeln über
--     document_text_pages, Suche über document_search (Treffer mit Dokument, Revision, Status, Seite und Ausschnitt; nie alle Seiten).
--     Sichtbar ist, was die Revision selbst auch wäre: Melder/Begrenzt nur gültige Fassungen, ab „Lesen“ auch Entwürfe und Archiv.
-- =====================================================================================================

create table if not exists public.document_texts (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null,
  document_id     uuid not null references public.documents (id) on delete restrict,
  rev             integer not null check (rev between 1 and 9999),
  file_sha256     text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  status          text not null check (status in ('ok', 'teilweise', 'leer', 'geschuetzt', 'zu_gross')),
  pages_total     integer not null default 0 check (pages_total between 0 and 100000),
  pages_read      integer not null default 0 check (pages_read between 0 and 1000),
  pages_empty     integer not null default 0 check (pages_empty between 0 and 100000),
  chars           integer not null default 0 check (chars between 0 and 200000),
  truncated       boolean not null default false,
  truncated_from  integer check (truncated_from is null or truncated_from between 2 and 1001),
  pages           jsonb not null default '[]' check (jsonb_typeof(pages) = 'array' and jsonb_array_length(pages) = pages_read and pg_column_size(pages) < 1500000),
  fts             tsvector,
  created_at      timestamptz not null default now(),
  created_by      text not null default '',
  updated_at      timestamptz not null default now(),
  updated_by      text not null default '',
  unique (document_id, rev),
  constraint document_texts_shape_ck check (
    case status
      when 'ok'         then pages_read >= 1 and pages_read = pages_total and chars > 0 and not truncated and truncated_from is null and pages_empty < pages_total
      when 'teilweise'  then pages_read >= 1 and pages_read < pages_total and chars > 0 and truncated and truncated_from = pages_read + 1
      when 'leer'       then pages_total >= 1 and pages_read = 0 and chars = 0 and not truncated and pages_empty = pages_total
      when 'geschuetzt' then pages_total = 0 and pages_read = 0 and chars = 0 and not truncated
      when 'zu_gross'   then pages_read = 0 and chars = 0 and not truncated
    end),
  constraint document_texts_empty_ck check (pages_empty <= pages_total)
);
create index if not exists document_texts_org_idx on public.document_texts (org_id, document_id);
create index if not exists document_texts_fts_idx on public.document_texts using gin (fts);

-- ---------- Wächter: Mandant, Seiten als Text, Zeichen nachrechnen, Suchvektor setzen, ab Freigabe eingefroren ----------
create or replace function public.document_texts_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.documents; v_status text; v_chars integer; v_txt text;
begin
  select * into d from public.documents where id = new.document_id;
  if d.id is null or d.org_id <> new.org_id then raise exception 'Dokument gibt es nicht' using errcode = '23503'; end if;
  select r.status into v_status from public.document_revisions r where r.document_id = new.document_id and r.rev = new.rev and not r.removed;
  if v_status is null then raise exception 'Revision gibt es nicht' using errcode = '23503'; end if;
  if tg_op = 'UPDATE' then
    if (new.org_id, new.document_id, new.rev) is distinct from (old.org_id, old.document_id, old.rev) then
      raise exception 'Dokument und Revision des Textes sind fest' using errcode = '42501';
    end if;
    if v_status <> 'entwurf' then
      raise exception 'Rev. % ist % – der Text ist unveränderlich', new.rev, v_status using errcode = '42501';
    end if;
  end if;
  if exists (select 1 from jsonb_array_elements(new.pages) e where jsonb_typeof(e) <> 'string') then
    raise exception 'Seitentexte müssen Text sein' using errcode = '22023';
  end if;
  select coalesce(sum(char_length(x)), 0), coalesce(string_agg(x, E'\n'), '') into v_chars, v_txt from jsonb_array_elements_text(new.pages) x;
  if v_chars > 200000 then raise exception 'Der Text ist zu lang (höchstens 200000 Zeichen je Revision)' using errcode = '23514'; end if;
  new.chars := v_chars;                                   -- nie die Angabe des Aufrufers
  new.fts := to_tsvector('german', v_txt);
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.document_texts;
create trigger ab_guard before insert or update on public.document_texts for each row execute function public.rpc_only_guard('Dokumenttext', 'open');
drop trigger if exists ac_guard on public.document_texts;
create trigger ac_guard before insert or update on public.document_texts for each row execute function public.document_texts_guard();
drop trigger if exists document_texts_no_delete on public.document_texts;
create trigger document_texts_no_delete before delete on public.document_texts for each row execute function public.no_delete();

-- ---------- Row Level Security: gleiche Sicht wie auf die Revision ----------
alter table public.document_texts enable row level security;
drop policy if exists p_select on public.document_texts;
create policy p_select on public.document_texts for select using (
  public.area_allowed(org_id, 'dokumente')
  and (public.can_view_quality(org_id)
       or exists (select 1 from public.document_revisions r where r.document_id = document_texts.document_id and r.rev = document_texts.rev and r.status = 'gueltig' and not r.removed)));

-- ---------- Speichern ----------
create or replace function public.document_text_save(p_doc uuid, p_rev integer, p_file_sha256 text, p_status text, p_pages_total integer,
  p_pages jsonb default '[]', p_pages_empty integer default 0)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.documents; r public.document_revisions; t public.document_texts; v_prev text; v_pages jsonb := coalesce(p_pages, '[]'::jsonb);
        v_read integer; v_from integer; v_trunc boolean; v_new boolean; v_chars integer;
begin
  select * into d from public.documents where id = p_doc;
  if d.id is null or not d.active then raise exception 'Dokument gibt es nicht' using errcode = '23503'; end if;
  if not (public.can_edit(d.org_id) and public.area_allowed(d.org_id, 'dokumente')) then
    raise exception 'Den Text einer Datei speichern darf nur, wer Dokumente bearbeiten darf' using errcode = '42501';
  end if;
  select * into r from public.document_revisions where document_id = p_doc and rev = p_rev and not removed for update;
  if r.id is null then raise exception 'Revision gibt es nicht' using errcode = '23503'; end if;
  if r.file is null or r.file->>'sha256' is distinct from p_file_sha256 then
    raise exception 'Die Datei dieser Revision hat eine andere Prüfsumme – Text nicht gespeichert' using errcode = '23514';
  end if;
  if p_status not in ('ok', 'teilweise', 'leer', 'geschuetzt', 'zu_gross') then raise exception 'Unbekannter Status des Textes' using errcode = '22023'; end if;
  if jsonb_typeof(v_pages) <> 'array' then raise exception 'Seitentexte müssen eine Liste sein' using errcode = '22023'; end if;
  v_read := jsonb_array_length(v_pages);
  v_trunc := p_status = 'teilweise';
  v_from := case when v_trunc then v_read + 1 end;
  select coalesce(sum(char_length(x)), 0) into v_chars from jsonb_array_elements_text(v_pages) x;
  select * into t from public.document_texts where document_id = p_doc and rev = p_rev for update;
  v_new := t.id is null;
  if not v_new and r.status <> 'entwurf' then
    raise exception 'Rev. % ist % – der Text ist unveränderlich', p_rev, r.status using errcode = '42501';
  end if;
  v_prev := public.qual_begin();
  if v_new then
    insert into public.document_texts (org_id, document_id, rev, file_sha256, status, pages_total, pages_read, pages_empty, chars, truncated, truncated_from, pages, created_by, updated_by)
    values (d.org_id, p_doc, p_rev, p_file_sha256, p_status, coalesce(p_pages_total, 0), v_read, coalesce(p_pages_empty, 0), v_chars, v_trunc, v_from, v_pages,
            public.actor_name(d.org_id), public.actor_name(d.org_id))
    returning * into t;
  else
    update public.document_texts set file_sha256 = p_file_sha256, status = p_status, pages_total = coalesce(p_pages_total, 0), pages_read = v_read,
           pages_empty = coalesce(p_pages_empty, 0), chars = v_chars, truncated = v_trunc, truncated_from = v_from, pages = v_pages,
           updated_by = public.actor_name(d.org_id)
     where id = t.id returning * into t;
  end if;
  perform public.qual_end(v_prev);
  perform public.audit_append(d.org_id, null, 'dok', d.id::text, d.nr, 'update', jsonb_build_object('_t', 'document_texts', '_label', p_rev::text),
    'Rev. ' || p_rev || ' · Textschicht der Datei ' || case when v_new then 'ausgelesen' else 'neu ausgelesen' end
    || ' (Status ' || t.status || ', ' || t.pages_read || ' von ' || t.pages_total || ' Seiten, ' || t.chars || ' Zeichen)');
  return jsonb_build_object('id', t.id, 'document_id', t.document_id, 'rev', t.rev, 'file_sha256', t.file_sha256, 'status', t.status, 'pages_total', t.pages_total,
    'pages_read', t.pages_read, 'pages_empty', t.pages_empty, 'chars', t.chars, 'truncated', t.truncated, 'truncated_from', t.truncated_from);
end $$;

-- ---------- Seitentext einer Revision (für den Vergleich; nur wenn der Text zur aktuellen Datei der Revision passt) ----------
create or replace function public.document_text_pages(p_doc uuid, p_rev integer)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare d public.documents; r public.document_revisions; t public.document_texts;
begin
  select * into d from public.documents where id = p_doc;
  if d.id is null or not d.active or not public.area_allowed(d.org_id, 'dokumente') then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  select * into r from public.document_revisions where document_id = p_doc and rev = p_rev and not removed;
  if r.id is null or not (public.can_view_quality(d.org_id) or r.status = 'gueltig') then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  select * into t from public.document_texts where document_id = p_doc and rev = p_rev;
  if t.id is null or t.file_sha256 is distinct from r.file->>'sha256' then return null; end if;
  return jsonb_build_object('rev', t.rev, 'file_sha256', t.file_sha256, 'status', t.status, 'pages_total', t.pages_total, 'pages_read', t.pages_read,
    'pages_empty', t.pages_empty, 'truncated', t.truncated, 'truncated_from', t.truncated_from, 'pages', t.pages);
end $$;

-- ---------- Volltextsuche ----------
-- Standard: nur gültige Revisionen. p_include_old = auch Entwürfe und Archiv (ersetzt, zurückgezogen) – nur ab Stufe „Lesen“; die Spalte
-- rev_status kennzeichnet sie. Je Treffer (Dokument+Revision) bis zu 3 Seiten mit Ausschnitt («…» markiert die Fundstelle); p_limit zählt Treffer (höchstens 100).
-- Siehe Seitentexte der Treffer-Revisionen, nie alle Seiten der Firma.
create or replace function public.document_search(p_org uuid, p_query text, p_include_old boolean default false, p_limit integer default 30)
returns table (document_id uuid, nr text, title text, rev integer, rev_status text, page integer, snippet text, rank real)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_q text := btrim(coalesce(p_query, '')); v_lim integer := least(greatest(coalesce(p_limit, 30), 1), 100); tsq tsquery; tsq_or tsquery; v_all boolean;
begin
  if not public.area_allowed(p_org, 'dokumente') then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  if char_length(v_q) < 2 or char_length(v_q) > 200 then return; end if;
  tsq := websearch_to_tsquery('german', v_q);
  if tsq is null or btrim(tsq::text) = '' then return; end if;
  tsq_or := case when position('!' in tsq::text) = 0 then replace(tsq::text, ' & ', ' | ')::tsquery else tsq end;
  v_all := coalesce(p_include_old, false) and public.can_view_quality(p_org);
  return query
  with hits as (
    select t.document_id as did, t.rev as trev, t.pages as tpages, ts_rank(t.fts, tsq) as rk, d.nr as dnr, d.title as dtitle, r.status as rstatus
      from public.document_texts t
      join public.documents d on d.id = t.document_id and d.org_id = p_org and d.active
      join public.document_revisions r on r.document_id = t.document_id and r.rev = t.rev and not r.removed
     where t.org_id = p_org and t.fts @@ tsq and t.file_sha256 = r.file->>'sha256'
       and (r.status = 'gueltig' or (v_all and public.can_view_quality(p_org)))
     order by rk desc, d.nr, t.rev desc
     limit v_lim
  ), pg as (
    select h.did, h.trev, h.dnr, h.dtitle, h.rstatus, h.rk, e.ord::integer as pno, e.txt,
           row_number() over (partition by h.did, h.trev order by (to_tsvector('german', e.txt) @@ tsq) desc, ts_rank(to_tsvector('german', e.txt), tsq_or) desc, e.ord) as rn
      from hits h cross join lateral jsonb_array_elements_text(h.tpages) with ordinality as e(txt, ord)
     where to_tsvector('german', e.txt) @@ tsq_or
  )
  select p.did, p.dnr, p.dtitle, p.trev, p.rstatus, p.pno,
         ts_headline('german', p.txt, tsq_or, 'StartSel=«, StopSel=», MaxWords=30, MinWords=10, MaxFragments=1'), p.rk::real
    from pg p where p.rn <= 3
   order by p.rk desc, p.dnr, p.trev desc, p.pno;
end $$;

-- ---------- Rechte ----------
do $$
declare f text;
begin
  perform public.core_harden('public.document_texts'::regclass);
  revoke all on public.document_texts from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.document_texts from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on public.document_texts from authenticated;
    -- nur Metadaten: pages (Seitentexte) und fts bleiben unlesbar – Zugriff über document_text_pages / document_search
    grant select (id, org_id, document_id, rev, file_sha256, status, pages_total, pages_read, pages_empty, chars, truncated, truncated_from,
                  created_at, created_by, updated_at, updated_by) on public.document_texts to authenticated;
  end if;
  revoke all on function public.document_texts_guard() from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.document_texts_guard() from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on function public.document_texts_guard() from authenticated; end if;
  foreach f in array array['public.document_text_save(uuid, integer, text, text, integer, jsonb, integer)', 'public.document_text_pages(uuid, integer)',
                           'public.document_search(uuid, text, boolean, integer)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
