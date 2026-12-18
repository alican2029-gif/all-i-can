-- =====================================================================================================
-- ALL I CAN · QMS-Ausbau Paket 2.2: feste Brücke FMEA-Zeile ↔ Prüfkarte/Prüfmerkmal ↔ Maßprotokoll
-- Wiederholbar. VORAUSSETZUNG: 20261128100000_pruefen.sql (protocols), 20261129090000_dokumente.sql (documents, document_revisions),
--   20261204120000_mass_ap2_rest.sql (protocol_digest), 20261218140000_fmea_fehlerart_quellen.sql (fmea_row_sources).
--
--   · Verweis Prüfmerkmal → FMEA-Zeile: liegt im Inhalt der Karten-Revision (document_revisions.card, je Merkmal `fmea`: docId, rowId,
--     rev = FMEA-Revision beim Verknüpfen = Planstand, label). Keine eigene Tabelle: Prüfkarten sind Dokumente mit unveränderlichen
--     Revisionen; mit der Freigabe ist der Verweis fest (bestehende Sperre „Inhalt nur im Entwurf“). Lösen = neue Karten-Revision ohne
--     den Verweis, frühere Revisionen behalten ihn (Soft-Unlink). Mandantentrennung: neue Verweise müssen auf eine Zeile derselben
--     Firma zeigen, FMEA-Revision nie aus der Zukunft. Jedes Setzen/Lösen steht im Audit-Trail des Dokuments.
--   · protocols.card_doc_id / card_rev: Kartenbezug des Maßprotokolls (Karte + Revision, nach deren Plan gemessen wurde). Nur in der
--     Vorgabe-Phase setzbar, nur eine gültige Revision einer Prüfkarte derselben Firma; nach der Vorgabe und nach der Unterschrift fest.
--     Im Siegel enthalten – nur wenn gesetzt, damit bestehende Siegel gültig bleiben.
--   · n.i.O.-Feldbeleg: reine Auswertung in der App; als feste Quelle nutzt die FMEA die bestehende Tabelle fmea_row_sources (Typ protocol).
-- =====================================================================================================

-- ---------- 1. Kartenbezug am Maßprotokoll ----------
alter table public.protocols add column if not exists card_doc_id uuid references public.documents (id) on delete restrict;
alter table public.protocols add column if not exists card_rev integer;
alter table public.protocols drop constraint if exists protocols_card_ck;
alter table public.protocols add constraint protocols_card_ck check ((card_doc_id is null) = (card_rev is null) and (card_rev is null or card_rev >= 1));
create index if not exists protocols_card_idx on public.protocols (org_id, card_doc_id) where card_doc_id is not null;

create or replace function public.protocols_card_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.documents; v_status text;
begin
  if new.card_doc_id is null then
    if tg_op = 'UPDATE' and old.card_doc_id is not null and not public.qual_rpc() and old.status <> 'offen' then
      raise exception 'Der Kartenbezug ist nach der Vorgabe fest' using errcode = '42501';
    end if;
    return new;
  end if;
  if tg_op = 'UPDATE' and (new.card_doc_id, new.card_rev) is not distinct from (old.card_doc_id, old.card_rev) then return new; end if;
  if tg_op = 'UPDATE' and not public.qual_rpc() and old.status <> 'offen' then
    raise exception 'Der Kartenbezug ist nach der Vorgabe fest' using errcode = '42501';
  end if;
  if new.card_rev is null then raise exception 'Der Kartenbezug braucht Karte und Revision' using errcode = '23514'; end if;
  select * into d from public.documents where id = new.card_doc_id;
  if d.id is null or d.org_id <> new.org_id or d.mode <> 'pruefkarte' or not d.active then
    raise exception 'Prüfkarte gibt es nicht in dieser Firma' using errcode = '23503';
  end if;
  select status into v_status from public.document_revisions where document_id = d.id and rev = new.card_rev and not removed;
  if v_status is distinct from 'gueltig' then
    raise exception 'Für den Kartenbezug ist nur eine gültige Revision der Prüfkarte möglich' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists ac_card on public.protocols;
create trigger ac_card before insert or update on public.protocols for each row execute function public.protocols_card_guard();

-- Siegel: Kartenbezug nur, wenn gesetzt (bestehende Siegel bleiben gültig) – sonst unverändert gegenüber 20261204120000
create or replace function public.protocol_digest(p_protocol uuid, p_by text, p_at timestamptz) returns text
language sql stable security definer set search_path = public as $$
  select encode(sha256(convert_to((jsonb_build_object(
    'nr', p.nr, 'order', p.order_id, 'artBez', p.art_bez, 'artNr', p.art_nr, 'abteilung', p.abteilung, 'ersteller', p.ersteller, 'pruefling', p.pruefling,
    'lieferant', p.lieferant, 'datum', to_char(p.datum, 'YYYY-MM-DD'), 'detail', p.detail, 'drawingNo', p.drawing_no, 'drawingRev', p.drawing_rev,
    'generalTol', p.general_tol, 'crit2', p.crit2, 'file', p.file -> 'sha256',
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'nr', x.nr, 'feature', x.feature, 'kind', x.kind, 'nominal', x.nominal, 'plus', x.plus,
              'minus', x.minus, 'tolSource', x.tol_source, 'normRef', x.norm_ref, 'fit', x.fit, 'leg', x.leg, 'special', x.special, 'ist', x.ist,
              'gauge', x.gauge, 'remark', x.remark, 'release', x.release)
              || jsonb_strip_nulls(jsonb_build_object('balloon', x.balloon, 'istMeta', x.ist_meta)) order by x.nr, x.id)
            from public.protocol_rows x where x.protocol_id = p.id and not x.removed), '[]'),
    'by', p_by, 'at', to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))
    || coalesce((select jsonb_build_object('scans', jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'sample', s.sample, 'sha256', s.file->>'sha256',
              'units', s.units, 'align', s.align) order by s.created_at, s.id))
            from public.protocol_scans s where s.protocol_id = p.id and not s.removed having count(*) > 0), '{}'::jsonb)
    || coalesce((select jsonb_build_object('markups', jsonb_agg(jsonb_build_object('id', m.id, 'src', m.src, 'page', m.page, 'kind', m.kind, 'pts', m.pts,
              'text', m.text, 'color', m.color, 'by', m.created_by, 'at', to_char(m.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) order by m.created_at, m.id))
            from public.protocol_markups m where m.protocol_id = p.id and not m.removed having count(*) > 0), '{}'::jsonb)
    || case when p.model is not null then jsonb_build_object('model', jsonb_build_object('sha256', p.model->>'sha256', 'format', p.model->>'format')) else '{}'::jsonb end
    || case when p.card_doc_id is not null then jsonb_build_object('card', jsonb_build_object('doc', p.card_doc_id, 'rev', p.card_rev)) else '{}'::jsonb end
    )::text, 'UTF8')), 'hex')
  from public.protocols p where p.id = p_protocol
$$;

-- ---------- 2. Verweise Prüfmerkmal → FMEA-Zeile in der Karten-Revision ----------
-- Alle Verweise eines Karten-Inhalts als Zeilen (docId, rowId, rev, label, Merkmal); Form wird geprüft.
create or replace function public.pk_fmea_links(p_card jsonb)
returns table (doc_id uuid, row_id uuid, rev integer, label text, merkmal text)
language plpgsql immutable set search_path = public, pg_temp as $$
declare m jsonb; l jsonb; v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if p_card is null or jsonb_typeof(p_card -> 'merkmale') is distinct from 'array' then return; end if;
  for m in select * from jsonb_array_elements(p_card -> 'merkmale') loop
    if not (m ? 'fmea') then continue; end if;
    if jsonb_typeof(m -> 'fmea') <> 'array' or jsonb_array_length(m -> 'fmea') > 20 then raise exception 'FMEA-Verweise eines Prüfmerkmals ungültig (höchstens 20)' using errcode = '22023'; end if;
    for l in select * from jsonb_array_elements(m -> 'fmea') loop
      if jsonb_typeof(l) <> 'object' or coalesce(l ->> 'docId', '') !~* v_uuid or coalesce(l ->> 'rowId', '') !~* v_uuid
         or coalesce(l ->> 'rev', '') !~ '^[0-9]{1,4}$' or (l ->> 'rev')::int < 1 or char_length(coalesce(l ->> 'label', '')) > 120 then
        raise exception 'FMEA-Verweis ungültig (docId, rowId, rev, label)' using errcode = '22023';
      end if;
      doc_id := (l ->> 'docId')::uuid; row_id := (l ->> 'rowId')::uuid; rev := (l ->> 'rev')::int; label := coalesce(l ->> 'label', ''); merkmal := coalesce(m ->> 'merkmal', '');
      return next;
    end loop;
  end loop;
end $$;

create or replace function public.document_revisions_fmea_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare x record; v_fdoc public.fmea_docs; v_row public.fmea_rows; d public.documents; v_old jsonb := case when tg_op = 'UPDATE' then old.card else null end;
begin
  if new.card is null and v_old is null then return new; end if;
  select * into d from public.documents where id = new.document_id;
  -- neu gesetzte Verweise prüfen (vorhandene bleiben unangetastet, auch wenn die Zeile inzwischen entfernt wurde)
  for x in select n.* from public.pk_fmea_links(new.card) n
            where not exists (select 1 from public.pk_fmea_links(v_old) o where (o.doc_id, o.row_id) = (n.doc_id, n.row_id)) loop
    if d.mode <> 'pruefkarte' then raise exception 'FMEA-Verweise gibt es nur an Prüfkarten' using errcode = '23514'; end if;
    select * into v_fdoc from public.fmea_docs where id = x.doc_id;
    select * into v_row from public.fmea_rows where id = x.row_id;
    if v_fdoc.id is null or v_fdoc.org_id <> new.org_id or v_row.id is null or v_row.org_id <> new.org_id or v_row.doc_id <> v_fdoc.id or v_row.removed then
      raise exception 'FMEA-Zeile gibt es nicht in dieser Firma' using errcode = '23503';
    end if;
    if x.rev > v_fdoc.rev then raise exception 'FMEA-Revision % gibt es noch nicht (aktuell %)', x.rev, v_fdoc.rev using errcode = '23514'; end if;
    perform public.audit_append(new.org_id, null, 'dok', d.id::text, d.nr, 'update', null,
      'Rev. ' || new.rev || ' · FMEA-Verweis gesetzt: Merkmal „' || left(x.merkmal, 60) || '“ → ' || coalesce(nullif(x.label, ''), v_fdoc.nr || ' / ' || v_row.nr) || ' (FMEA Rev. ' || x.rev || ')');
  end loop;
  -- gelöste Verweise (Soft-Unlink: frühere Revisionen behalten ihn)
  if v_old is not null then
    for x in select o.* from public.pk_fmea_links(v_old) o
              where not exists (select 1 from public.pk_fmea_links(new.card) n where (n.doc_id, n.row_id) = (o.doc_id, o.row_id)) loop
      perform public.audit_append(new.org_id, null, 'dok', d.id::text, d.nr, 'update', null,
        'Rev. ' || new.rev || ' · FMEA-Verweis gelöst: Merkmal „' || left(x.merkmal, 60) || '“ → ' || coalesce(nullif(x.label, ''), x.row_id::text) || ' (bleibt in früheren Revisionen)');
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists ad_fmea on public.document_revisions;
create trigger ad_fmea before insert or update on public.document_revisions for each row execute function public.document_revisions_fmea_guard();

-- ---------- 3. Rechte ----------
do $$
declare f text;
begin
  foreach f in array array['public.protocols_card_guard()', 'public.pk_fmea_links(jsonb)', 'public.document_revisions_fmea_guard()', 'public.protocol_digest(uuid, text, timestamptz)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;
