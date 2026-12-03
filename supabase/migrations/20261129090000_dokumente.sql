-- =====================================================================================================
-- ALL I CAN · Dokumentenlenkung (AP 1, Teilschritt 1i) · Supabase / PostgreSQL 15+
-- Gelenkte Dokumente nach ISO 9001, 7.5: Register, Revisionen (Entwurf → In Prüfung → Gültig → Archiv), Freigabe mit Siegel,
-- Zurückziehen, regelmäßige Überprüfung und Lesebestätigungen. Läuft nach allen Migrationen aus 1a–1h. Wiederholbar.
--   · Bereichs-Schalter im Frontend: dokumente (documents, document_revisions, document_reads).
--   · Art: fester Schlüssel (QH, VA, AA, PA, FB, EXT) – Bezeichnung, Kürzel und Nummernformat kommen aus org_settings.doc_kinds.
--     Das Kürzel einer Art ist fest, sobald ein Dokument dieser Art existiert (zusätzlich serverseitig in doc_kinds_save).
--   · Nummern: Zähler je Art (org_counters 'dok:<Art>'). Leer oder bereits vergebener Vorschlag aus dem Nummernkreis → nächste
--     freie Nummer vom Server; eine eigene Nummer bleibt, wenn sie frei ist (stammt sie aus dem Nummernkreis, zieht der Zähler nach).
--     Nummern sind je Firma eindeutig und werden nie wieder vergeben (auch nicht nach einem verworfenen Entwurf).
--   · Inhalt einer Revision (Zweck, Ablauf, Prozessmodell, Prüfkarte, Datei-Kenndaten) ist nur im Entwurf änderbar.
--     Status, Einreichen, Freigabe, Zurückziehen, Überprüfung, Lesebestätigung und Verwerfen nur per RPC.
--   · Siegel: Inhalt liefert die App (JSON.stringify ohne approvedBy/approvedAt/validFrom), Name, Zeitpunkt und Gültig-ab hängt der
--     Server an und rechnet SHA-256 – exakt die Formel von revHash in src/lib/dokLogic.ts. Freigegebene Fassungen sind unveränderlich.
--   · Gelöscht wird nichts: verworfene Entwürfe werden als entfernt markiert, ein nie freigegebenes Dokument als inaktiv.
--   · Dateien (DokFile) stehen als Kenndaten mit SHA-256 in der Revision; der Inhalt zieht in 1j in den Storage.
-- VORAUSSETZUNG: Migrationen core … audits_projekte (1a–1h).
-- =====================================================================================================

-- =====================================================================================================
-- 1. Tabellen
-- =====================================================================================================
create table if not exists public.documents (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null,
  nr               text not null default '' check (char_length(nr) <= 40),
  kind             text not null check (kind in ('QH', 'VA', 'AA', 'PA', 'FB', 'EXT')),
  title            text not null check (char_length(btrim(title)) between 1 and 200),
  mode             text not null default 'text' check (mode in ('text', 'datei', 'prozess', 'pruefkarte')),
  process          text not null default '' check (char_length(process) <= 200),
  owner            text not null default '' check (char_length(owner) <= 200),
  issuer           text not null default '' check (char_length(issuer) <= 200),
  audience         jsonb not null default '[]' check (jsonb_typeof(audience) = 'array'),
  review_months    integer not null default 12 check (review_months between 1 and 120),
  next_review      date,                                                                  -- nur Server (Freigabe, Überprüfung, Intervall)
  last_review_at   timestamptz,
  last_review_by   text not null default '',
  withdrawn_at     timestamptz,
  withdrawn_by     text not null default '',
  withdraw_reason  text not null default '' check (char_length(withdraw_reason) <= 2000),
  active           boolean not null default true,                                         -- false = nie freigegeben und verworfen
  created_at       timestamptz not null default now(),
  created_by       text not null default '',
  updated_at       timestamptz not null default now(),
  updated_by       text not null default ''
);
create unique index if not exists documents_nr_uq on public.documents (org_id, lower(nr));
create index if not exists documents_org_idx on public.documents (org_id, kind);

create table if not exists public.document_revisions (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  document_id    uuid not null references public.documents (id) on delete restrict,
  rev            integer not null check (rev between 1 and 9999),
  status         text not null default 'entwurf' check (status in ('entwurf', 'in_pruefung', 'gueltig', 'ersetzt', 'zurueckgezogen')),
  change_reason  text not null default '' check (char_length(change_reason) <= 2000),
  purpose        text not null default '' check (char_length(purpose) <= 8000),
  scope          text not null default '' check (char_length(scope) <= 8000),
  steps          jsonb not null default '[]' check (jsonb_typeof(steps) = 'array'),
  body           text not null default '' check (char_length(body) <= 100000),
  related        text not null default '' check (char_length(related) <= 8000),
  ext_version    text not null default '' check (char_length(ext_version) <= 60),
  file           jsonb check (file is null or (jsonb_typeof(file) = 'object' and file->>'sha256' ~ '^[0-9a-f]{64}$')),
  flow           jsonb check (flow is null or jsonb_typeof(flow) = 'object'),
  card           jsonb check (card is null or jsonb_typeof(card) = 'object'),
  submitted_at   timestamptz,                                                            -- ab hier nur über RPCs
  submitted_by   text not null default '',
  approved_at    text not null default '',                                               -- ISO-Text wie im Siegel
  approved_by    text not null default '',
  self_approved  boolean not null default false,
  valid_from     date,
  valid_until    date,
  hash           text not null default '',
  release_body   text not null default '',                                               -- versiegelter Inhalt (JSON wie in der App)
  removed        boolean not null default false,                                         -- verworfener Entwurf
  created_at     timestamptz not null default now(),
  created_by     text not null default '',
  updated_at     timestamptz not null default now(),
  updated_by     text not null default '',
  constraint document_revisions_size check (pg_column_size(flow) < 2000000 and pg_column_size(card) < 2000000)
);
create unique index if not exists document_revisions_rev_uq on public.document_revisions (document_id, rev) where not removed;
create unique index if not exists document_revisions_open_uq on public.document_revisions (document_id) where not removed and status in ('entwurf', 'in_pruefung');
create unique index if not exists document_revisions_valid_uq on public.document_revisions (document_id) where status = 'gueltig';
create index if not exists document_revisions_org_idx on public.document_revisions (org_id, document_id);

create table if not exists public.document_reads (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  document_id  uuid not null references public.documents (id) on delete restrict,
  rev          integer not null,
  user_id      uuid not null,
  user_name    text not null default '',
  at           timestamptz not null default now(),
  unique (document_id, rev, user_id)
);
create index if not exists document_reads_org_idx on public.document_reads (org_id, document_id);

-- =====================================================================================================
-- 2. Hilfen: Format der Dokumentnummer je Art (wie fmtNr in src/lib/dokKinds.ts), Namen vom Server
-- =====================================================================================================
create or replace function public.dok_kind_cfg(p_org uuid, p_kind text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('short', p_kind, 'prefix', p_kind || '-', 'digits', 3)
         || coalesce((select s.doc_kinds->p_kind from public.org_settings s where s.org_id = p_org and jsonb_typeof(s.doc_kinds->p_kind) = 'object'), '{}')
$$;
create or replace function public.dok_fmt_nr(p_org uuid, p_kind text, p_n int) returns text
language sql stable security definer set search_path = public as $$
  select (c->>'prefix') || lpad(p_n::text, greatest(coalesce((c->>'digits')::int, 3), char_length(p_n::text)), '0')
  from (select public.dok_kind_cfg(p_org, p_kind) c) x
$$;
-- Laufende Nummer aus dem Nummernkreis der Art (null = nicht aus dem Nummernkreis), wie nrSeq in src/lib/dokKinds.ts
create or replace function public.dok_nr_seq(p_org uuid, p_kind text, p_nr text) returns integer
language plpgsql stable security definer set search_path = public as $$
declare c jsonb := public.dok_kind_cfg(p_org, p_kind); v_p text := upper(c->>'prefix'); v_rest text;
begin
  if upper(left(btrim(p_nr), char_length(v_p))) <> v_p then return null; end if;
  v_rest := substr(btrim(p_nr), char_length(v_p) + 1);
  if v_rest !~ '^\d{1,9}$' or char_length(v_rest) < coalesce((c->>'digits')::int, 3) then return null; end if;
  return v_rest::int;
end $$;

drop trigger if exists aa_actor on public.documents;
create trigger aa_actor before insert or update on public.documents for each row execute function public.fach_actor();
drop trigger if exists aa_actor on public.document_revisions;
create trigger aa_actor before insert or update on public.document_revisions for each row execute function public.fach_actor();

-- =====================================================================================================
-- 3. Regeln je Tabelle (gelten auch für direktes Schreiben)
-- =====================================================================================================
-- ---------- Dokument: Nummer vom Server, Art und Titel nur mit offenem Entwurf, Termine und Zurückziehen nur über RPC ----------
create or replace function public.documents_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_n int; v_seq int; v_key text; v_from date;
begin
  new.title := btrim(new.title); new.nr := btrim(new.nr);
  if tg_op = 'INSERT' then
    v_key := 'dok:' || new.kind;
    perform pg_advisory_xact_lock(hashtext('dok_number:' || new.org_id::text));
    v_seq := case when new.nr = '' then null else public.dok_nr_seq(new.org_id, new.kind, new.nr) end;
    if new.nr <> '' and exists (select 1 from public.documents d where d.org_id = new.org_id and lower(d.nr) = lower(new.nr)) then
      if v_seq is null then raise exception 'Die Dokument-Nr. % ist schon vergeben', new.nr using errcode = '23505'; end if;
      new.nr := '';                                                         -- Vorschlag aus dem Nummernkreis überholt → nächste freie
    end if;
    if new.nr = '' then
      select coalesce(max(c.value), 0) + 1 into v_n from public.org_counters c where c.org_id = new.org_id and c.counter_key = v_key and c.year = 0;
      while exists (select 1 from public.documents d where d.org_id = new.org_id and lower(d.nr) = lower(public.dok_fmt_nr(new.org_id, new.kind, v_n))) loop v_n := v_n + 1; end loop;
      new.nr := public.dok_fmt_nr(new.org_id, new.kind, v_n); v_seq := v_n;
    end if;
    if v_seq is not null then
      insert into public.org_counters as c (org_id, counter_key, year, value) values (new.org_id, v_key, 0, v_seq)
      on conflict (org_id, counter_key, year) do update set value = greatest(c.value, excluded.value), updated_at = now();
    end if;
    if not public.qual_rpc() then
      new.next_review := null; new.last_review_at := null; new.last_review_by := ''; new.withdrawn_at := null; new.withdrawn_by := ''; new.withdraw_reason := ''; new.active := true;
    end if;
    return new;
  end if;
  if (new.org_id, new.nr, new.mode) is distinct from (old.org_id, old.nr, old.mode) then
    raise exception 'Firma, Nummer und Inhaltsart eines Dokuments sind fest' using errcode = '42501';
  end if;
  if not public.qual_rpc() then
    new.next_review := old.next_review; new.last_review_at := old.last_review_at; new.last_review_by := old.last_review_by;
    new.withdrawn_at := old.withdrawn_at; new.withdrawn_by := old.withdrawn_by; new.withdraw_reason := old.withdraw_reason; new.active := old.active;
    if not old.active then raise exception 'Dokument ist verworfen' using errcode = '42501'; end if;
    if (new.title, new.kind) is distinct from (old.title, old.kind) and not exists (
         select 1 from public.document_revisions r where r.document_id = old.id and not r.removed and r.status = 'entwurf') then
      raise exception 'Titel und Art lassen sich nur in einem Entwurf ändern' using errcode = '42501';
    end if;
    -- Geändertes Intervall verschiebt den nächsten Überprüfungstermin der gültigen Fassung (wie actD.updateMeta)
    if new.review_months <> old.review_months then
      select r.valid_from into v_from from public.document_revisions r where r.document_id = old.id and r.status = 'gueltig';
      if v_from is not null then
        new.next_review := (coalesce((old.last_review_at at time zone coalesce(public.org_timezone(old.org_id), 'Europe/Vienna'))::date, v_from)
                            + make_interval(months => new.review_months))::date;
      end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.documents;
create trigger ab_guard before insert or update on public.documents for each row execute function public.documents_guard();

-- ---------- Revisionen: neue nur als Entwurf (fortlaufend, höchstens eine offene), Inhalt nur im Entwurf ----------
create or replace function public.document_revisions_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare d public.documents; v_max int;
  CONTENT constant text[] := array['change_reason', 'purpose', 'scope', 'steps', 'body', 'related', 'ext_version', 'file', 'flow', 'card'];
  RPC_ONLY constant text[] := array['status', 'submitted_at', 'submitted_by', 'approved_at', 'approved_by', 'self_approved', 'valid_from', 'valid_until', 'hash', 'release_body'];
begin
  select * into d from public.documents where id = new.document_id;
  if d.id is null or d.org_id <> new.org_id then raise exception 'Dokument gibt es nicht' using errcode = '23503'; end if;
  if tg_op = 'INSERT' then
    if not d.active then raise exception 'Dokument ist verworfen' using errcode = '42501'; end if;
    if not public.qual_rpc() then
      new.status := 'entwurf'; new.submitted_at := null; new.submitted_by := ''; new.approved_at := ''; new.approved_by := ''; new.self_approved := false;
      new.valid_from := null; new.valid_until := null; new.hash := ''; new.release_body := ''; new.removed := false;
    end if;
    perform pg_advisory_xact_lock(hashtext('dok_rev:' || new.document_id::text));
    select coalesce(max(rev), 0) into v_max from public.document_revisions where document_id = new.document_id and not removed;
    if new.rev <> v_max + 1 then raise exception 'Neue Revision muss Rev. % sein', v_max + 1 using errcode = '23514'; end if;
    if exists (select 1 from public.document_revisions r where r.document_id = new.document_id and not r.removed and r.status in ('entwurf', 'in_pruefung')) then
      raise exception 'Es gibt schon einen offenen Entwurf' using errcode = '23514';
    end if;
    if new.rev > 1 and char_length(btrim(new.change_reason)) < 10 then raise exception 'Bitte den Änderungsgrund angeben (mindestens 10 Zeichen)' using errcode = '23514'; end if;
    return new;
  end if;
  if (new.org_id, new.document_id, new.rev) is distinct from (old.org_id, old.document_id, old.rev) then
    raise exception 'Dokument und Revisionsnummer sind fest' using errcode = '42501';
  end if;
  if old.removed then raise exception 'Entwurf ist verworfen' using errcode = '42501'; end if;
  if not public.qual_rpc() then
    if (to_jsonb(new) - array['updated_at', 'updated_by']) -> 'removed' is distinct from to_jsonb(old) -> 'removed' then
      raise exception 'Entwurf verwerfen nur über die vorgesehene Funktion' using errcode = '42501';
    end if;
    if exists (select 1 from unnest(RPC_ONLY) k where to_jsonb(new)->k is distinct from to_jsonb(old)->k) then
      raise exception 'Status und Freigabe nur über die vorgesehenen Funktionen' using errcode = '42501';
    end if;
  end if;
  if old.status <> 'entwurf' and exists (select 1 from unnest(CONTENT) k where to_jsonb(new)->k is distinct from to_jsonb(old)->k) then
    raise exception 'Rev. % ist % – der Inhalt ist nicht mehr änderbar', old.rev, old.status using errcode = '42501';
  end if;
  if old.status in ('gueltig', 'ersetzt', 'zurueckgezogen') and (new.approved_at, new.approved_by, new.valid_from, new.hash, new.release_body, new.self_approved)
       is distinct from (old.approved_at, old.approved_by, old.valid_from, old.hash, old.release_body, old.self_approved) then
    raise exception 'Freigegebene Fassung ist unveränderlich' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists ab_guard on public.document_revisions;
create trigger ab_guard before insert or update on public.document_revisions for each row execute function public.document_revisions_guard();

drop trigger if exists ab_guard on public.document_reads;
create trigger ab_guard before insert or update on public.document_reads for each row execute function public.rpc_only_guard('Lesebestätigung', 'frozen');

-- ---------- Dokumentarten: Kürzel fest, sobald ein Dokument der Art existiert (Ergänzung zu doc_kinds_save aus 1c) ----------
create or replace function public.doc_kinds_save(p_org uuid, p_kinds jsonb, p_by_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb; v_err text; v_kind text; v_old text; v_new text;
begin
  if not public.can_approve(p_org) then raise exception 'Dokumentarten pflegen dürfen Host, Administrator und QM-Leitung'; end if;
  if p_kinds is null or jsonb_typeof(p_kinds) <> 'object' then raise exception 'Dokumentarten als Objekt je Art angeben'; end if;
  select coalesce(jsonb_object_agg(e.key,
           e.value || jsonb_strip_nulls(jsonb_build_object('label', btrim(e.value->>'label'), 'short', upper(btrim(e.value->>'short')), 'prefix', upper(btrim(e.value->>'prefix'))))), '{}')
    into v from jsonb_each(p_kinds) e where jsonb_typeof(e.value) = 'object';
  if (select count(*) from jsonb_each(p_kinds)) <> (select count(*) from jsonb_each(v)) then raise exception 'Dokumentarten ungültig: Einstellungen als Objekt angeben'; end if;
  v_err := public.doc_kinds_error(v);
  if v_err is not null then raise exception 'Dokumentarten ungültig: %', v_err; end if;
  perform pg_advisory_xact_lock(hashtext('dok_number:' || p_org::text));
  for v_kind in select distinct d.kind from public.documents d where d.org_id = p_org loop
    v_old := public.dok_kind_cfg(p_org, v_kind)->>'short';
    v_new := coalesce(v->v_kind->>'short', v_kind);
    if v_new <> v_old then
      raise exception 'Dokumentarten ungültig: Kürzel von % ist fest, weil schon Dokumente dieser Art existieren', v_old using errcode = '23514';
    end if;
  end loop;
  insert into public.org_settings (org_id, erp_name, doc_kinds, updated_by) values (p_org, '', v, p_by_name)
  on conflict (org_id) do update set doc_kinds = excluded.doc_kinds, updated_by = excluded.updated_by
  where public.org_settings.doc_kinds is distinct from excluded.doc_kinds;
  return v;
end $$;

-- =====================================================================================================
-- 4. Audit-Trail: Kopfdaten über audit_row, Revisionen am Dokument (audit_child_row, _label = Revisionsnummer)
-- =====================================================================================================
drop trigger if exists zz_audit on public.documents;
create trigger zz_audit after insert or update on public.documents for each row when (not public.audit_quiet()) execute function public.audit_row('dok', 'nr');
drop trigger if exists zz_audit on public.document_revisions;
create trigger zz_audit after insert or update on public.document_revisions for each row when (not public.audit_quiet())
  execute function public.audit_child_row('dok', 'document_id', 'documents', 'rev');

-- =====================================================================================================
-- 5. RPCs (je eine Transaktion; Name und Zeit vom Server, eigener sprechender Audit-Eintrag)
-- =====================================================================================================
-- Gemeinsamer Rahmen: Dokument sperren, Rechte prüfen
create or replace function public.dok_lock(p_doc uuid, p_approve boolean) returns public.documents
language plpgsql security definer set search_path = public as $$
declare d public.documents;
begin
  select * into d from public.documents where id = p_doc for update;
  if d.id is null or not d.active or not (case when p_approve then public.can_approve(d.org_id) else public.can_edit(d.org_id) end) then
    raise exception '%', case when p_approve then 'Dokument nicht gefunden oder kein Freigabe-Recht' else 'Dokument nicht gefunden oder keine Berechtigung' end using errcode = '42501';
  end if;
  return d;
end $$;
create or replace function public.dok_quiet(p_on boolean, p_prev text default '') returns text
language plpgsql as $$
declare v text := coalesce(current_setting('allican.audit_quiet', true), '');
begin perform set_config('allican.audit_quiet', case when p_on then 'on' else coalesce(p_prev, '') end, true); return v; end $$;

-- Einreichen (Vollständigkeit prüft die App vorher: releaseBlockers in src/lib/dokLogic.ts)
create or replace function public.dok_submit(p_doc uuid) returns public.document_revisions
language plpgsql security definer set search_path = public as $$
declare d public.documents := public.dok_lock(p_doc, false); r public.document_revisions; v_q text; v_p text;
begin
  select * into r from public.document_revisions where document_id = d.id and not removed and status = 'entwurf' for update;
  if r.id is null then raise exception 'Kein Entwurf zum Einreichen' using errcode = '23514'; end if;
  v_p := public.qual_begin(); v_q := public.dok_quiet(true);
  update public.document_revisions set status = 'in_pruefung', submitted_at = now(), submitted_by = public.actor_name(d.org_id) where id = r.id returning * into r;
  perform public.dok_quiet(false, v_q); perform public.qual_end(v_p);
  perform public.audit_append(d.org_id, null, 'dok', d.id::text, d.nr, 'status', jsonb_build_object('status', jsonb_build_object('new', 'in_pruefung'), '_rev', r.rev),
    'Rev. ' || r.rev || ' zur Prüfung eingereicht');
  return r;
end $$;

-- Zurück an den Ersteller (Korrektur nötig)
create or replace function public.dok_reject(p_doc uuid, p_reason text) returns public.document_revisions
language plpgsql security definer set search_path = public as $$
declare d public.documents := public.dok_lock(p_doc, true); r public.document_revisions; v_q text; v_p text;
begin
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Bitte einen Grund angeben (mindestens 5 Zeichen)' using errcode = '23514'; end if;
  select * into r from public.document_revisions where document_id = d.id and not removed and status = 'in_pruefung' for update;
  if r.id is null then raise exception 'Keine Fassung in Prüfung' using errcode = '23514'; end if;
  v_p := public.qual_begin(); v_q := public.dok_quiet(true);
  update public.document_revisions set status = 'entwurf', submitted_at = null, submitted_by = '' where id = r.id returning * into r;
  perform public.dok_quiet(false, v_q); perform public.qual_end(v_p);
  perform public.audit_append(d.org_id, null, 'dok', d.id::text, d.nr, 'status', jsonb_build_object('status', jsonb_build_object('new', 'entwurf'), '_rev', r.rev),
    'Rev. ' || r.rev || ' zurück an den Ersteller – Korrektur nötig: „' || left(btrim(p_reason), 500) || '“');
  return r;
end $$;

-- Freigabe: p_body = JSON.stringify({nr, kind, title, rev, …, changeReason, createdBy}) der App (revBody in src/lib/dokLogic.ts).
-- Der Server prüft die Kopfwerte gegen den gespeicherten Stand, hängt approvedBy, approvedAt und validFrom an und rechnet SHA-256.
-- Die bisher gültige Fassung wandert ins Archiv (ersetzt, ungültig ab heute). p_self_ok = bewusste Freigabe des eigenen Dokuments.
create or replace function public.dok_approve(p_doc uuid, p_body text, p_self_ok boolean default false) returns public.document_revisions
language plpgsql security definer set search_path = public as $$
declare d public.documents := public.dok_lock(p_doc, true); r public.document_revisions; o public.document_revisions;
  v_by text := public.actor_name(d.org_id); v_at text := public.js_iso(now()); v_from date := public.org_today(d.org_id);
  v_self boolean; v_full text; v_hash text; v_q text; v_p text; j jsonb;
begin
  select * into r from public.document_revisions where document_id = d.id and not removed and status = 'in_pruefung' for update;
  if r.id is null then raise exception 'Keine Fassung in Prüfung' using errcode = '23514'; end if;
  v_self := lower(btrim(split_part(v_by, '(', 1))) = lower(btrim(split_part(r.created_by, '(', 1)));
  if v_self and not coalesce(p_self_ok, false) then
    raise exception 'Eigene Fassung – Freigabe ohne Vier-Augen-Prinzip bitte ausdrücklich bestätigen' using errcode = '23514';
  end if;
  begin
    j := p_body::jsonb;
    if jsonb_typeof(j) <> 'object' or right(btrim(p_body), 1) <> '}' or (j ? 'approvedBy') or (j ? 'approvedAt') or (j ? 'validFrom') then raise exception 'x'; end if;
  exception when others then raise exception 'Ungültiger Freigabe-Stand' using errcode = '22023';
  end;
  if (j->>'nr', j->>'kind', j->>'title', (j->>'rev')::int, j->>'purpose', j->>'scope', j->>'body', j->>'related', j->>'extVersion', j->>'changeReason', j->>'createdBy')
     is distinct from (d.nr, d.kind, d.title, r.rev, r.purpose, r.scope, r.body, r.related, r.ext_version, r.change_reason, r.created_by)
     or coalesce(j->'file'->>'sha256', '') <> coalesce(r.file->>'sha256', '') then
    raise exception 'Freigabe-Stand passt nicht zum gespeicherten Dokument – bitte neu laden' using errcode = '40001';
  end if;
  v_full := left(btrim(p_body), -1) || ',"approvedBy":' || to_json(v_by)::text || ',"approvedAt":' || to_json(v_at)::text || ',"validFrom":' || to_json(v_from::text)::text || '}';
  v_hash := public.sha256_hex(v_full);
  v_p := public.qual_begin(); v_q := public.dok_quiet(true);
  update public.document_revisions set status = 'ersetzt', valid_until = v_from where document_id = d.id and status = 'gueltig' returning * into o;
  update public.document_revisions set status = 'gueltig', approved_at = v_at, approved_by = v_by, self_approved = v_self, valid_from = v_from, hash = v_hash, release_body = v_full
   where id = r.id returning * into r;
  update public.documents set next_review = (v_from + make_interval(months => review_months))::date, last_review_at = null, last_review_by = '',
         withdrawn_at = null, withdrawn_by = '', withdraw_reason = '' where id = d.id returning * into d;
  perform public.dok_quiet(false, v_q); perform public.qual_end(v_p);
  perform public.audit_append(d.org_id, null, 'dok', d.id::text, d.nr, 'status',
    jsonb_build_object('status', jsonb_build_object('new', 'gueltig'), 'hash', jsonb_build_object('new', v_hash), '_rev', r.rev),
    'Rev. ' || r.rev || ' freigegeben und gültig ab ' || v_from || case when v_self then ' (Freigabe durch den Ersteller, ohne Vier-Augen-Prinzip)' else '' end
      || ' · SHA-256 ' || left(v_hash, 16) || '… · nächste Überprüfung ' || d.next_review);
  if o.id is not null then
    perform public.audit_append(d.org_id, null, 'dok', d.id::text, d.nr, 'status', jsonb_build_object('status', jsonb_build_object('new', 'ersetzt'), '_rev', o.rev),
      'Rev. ' || o.rev || ' durch Rev. ' || r.rev || ' ersetzt und ins Archiv verschoben (ungültig ab ' || v_from || ')');
  end if;
  return r;
end $$;

-- Zurückziehen: gültige Fassung ins Archiv, Dokument gilt nicht mehr
create or replace function public.dok_withdraw(p_doc uuid, p_reason text) returns public.documents
language plpgsql security definer set search_path = public as $$
declare d public.documents := public.dok_lock(p_doc, true); r public.document_revisions; v_day date := public.org_today(d.org_id); v_q text; v_p text;
begin
  if char_length(btrim(coalesce(p_reason, ''))) < 10 then raise exception 'Bitte begründen, warum das Dokument zurückgezogen wird (mindestens 10 Zeichen)' using errcode = '23514'; end if;
  if exists (select 1 from public.document_revisions x where x.document_id = d.id and not x.removed and x.status in ('entwurf', 'in_pruefung')) then
    raise exception 'Es gibt noch einen offenen Entwurf – bitte zuerst freigeben oder verwerfen' using errcode = '23514';
  end if;
  select * into r from public.document_revisions where document_id = d.id and status = 'gueltig' for update;
  if r.id is null then raise exception 'Keine gültige Fassung' using errcode = '23514'; end if;
  v_p := public.qual_begin(); v_q := public.dok_quiet(true);
  update public.document_revisions set status = 'zurueckgezogen', valid_until = v_day where id = r.id;
  update public.documents set next_review = null, withdrawn_at = now(), withdrawn_by = public.actor_name(d.org_id), withdraw_reason = left(btrim(p_reason), 2000)
   where id = d.id returning * into d;
  perform public.dok_quiet(false, v_q); perform public.qual_end(v_p);
  perform public.audit_append(d.org_id, null, 'dok', d.id::text, d.nr, 'status', jsonb_build_object('status', jsonb_build_object('new', 'zurueckgezogen'), '_rev', r.rev),
    'Dokument zurückgezogen – Rev. ' || r.rev || ' ungültig ab ' || v_day || ' und im Archiv. Grund: „' || left(btrim(p_reason), 500) || '“');
  return d;
end $$;

-- Regelmäßige Überprüfung: Inhalt weiterhin richtig → nächster Termin
create or replace function public.dok_confirm_review(p_doc uuid, p_note text default '') returns public.documents
language plpgsql security definer set search_path = public as $$
declare d public.documents := public.dok_lock(p_doc, false); v_rev int; v_q text; v_p text;
begin
  select rev into v_rev from public.document_revisions where document_id = d.id and status = 'gueltig';
  if v_rev is null then raise exception 'Keine gültige Fassung' using errcode = '23514'; end if;
  if char_length(coalesce(p_note, '')) > 2000 then raise exception 'Notiz höchstens 2000 Zeichen' using errcode = '23514'; end if;
  v_p := public.qual_begin(); v_q := public.dok_quiet(true);
  update public.documents set next_review = (public.org_today(org_id) + make_interval(months => review_months))::date, last_review_at = now(), last_review_by = public.actor_name(org_id)
   where id = d.id returning * into d;
  perform public.dok_quiet(false, v_q); perform public.qual_end(v_p);
  perform public.audit_append(d.org_id, null, 'dok', d.id::text, d.nr, 'update', jsonb_build_object('next_review', jsonb_build_object('new', d.next_review)),
    'Überprüft: Rev. ' || v_rev || ' ist unverändert gültig' || case when btrim(coalesce(p_note, '')) <> '' then ' – „' || left(btrim(p_note), 300) || '“' else '' end
      || ' · nächste Überprüfung ' || d.next_review);
  return d;
end $$;

-- Lesebestätigung der angemeldeten Person für die gültige Fassung (alle Stufen, auch Melder)
create or replace function public.dok_confirm_read(p_doc uuid) returns public.document_reads
language plpgsql security definer set search_path = public as $$
declare d public.documents; v_rev int; x public.document_reads; v_p text;
begin
  select * into d from public.documents where id = p_doc;
  if d.id is null or not d.active or not public.is_member(d.org_id) or auth.uid() is null then raise exception 'Dokument nicht gefunden' using errcode = '42501'; end if;
  select rev into v_rev from public.document_revisions where document_id = d.id and status = 'gueltig';
  if v_rev is null then raise exception 'Keine gültige Fassung' using errcode = '23514'; end if;
  select * into x from public.document_reads where document_id = d.id and rev = v_rev and user_id = auth.uid();
  if x.id is not null then return x; end if;
  v_p := public.qual_begin();
  insert into public.document_reads (org_id, document_id, rev, user_id, user_name) values (d.org_id, d.id, v_rev, auth.uid(), public.actor_name(d.org_id)) returning * into x;
  perform public.qual_end(v_p);
  perform public.audit_append(d.org_id, null, 'dok', d.id::text, d.nr, 'insert', jsonb_build_object('_t', 'document_reads', '_rev', v_rev), 'Gelesen und verstanden: Rev. ' || v_rev);
  return x;
end $$;

-- Entwurf verwerfen: Revision als entfernt markieren; war es die einzige Fassung, wird das Dokument inaktiv (Nummer bleibt verbraucht)
create or replace function public.dok_discard(p_doc uuid) returns text
language plpgsql security definer set search_path = public as $$
declare d public.documents := public.dok_lock(p_doc, false); r public.document_revisions; v_only boolean; v_valid int; v_q text; v_p text;
begin
  select * into r from public.document_revisions where document_id = d.id and not removed and status = 'entwurf' for update;
  if r.id is null then raise exception 'Kein Entwurf zum Verwerfen' using errcode = '23514'; end if;
  v_only := not exists (select 1 from public.document_revisions x where x.document_id = d.id and not x.removed and x.id <> r.id);
  select rev into v_valid from public.document_revisions where document_id = d.id and status = 'gueltig';
  v_p := public.qual_begin(); v_q := public.dok_quiet(true);
  update public.document_revisions set removed = true where id = r.id;
  if v_only then update public.documents set active = false where id = d.id; end if;
  perform public.dok_quiet(false, v_q); perform public.qual_end(v_p);
  perform public.audit_append(d.org_id, null, 'dok', d.id::text, d.nr, 'status', jsonb_build_object('removed', jsonb_build_object('new', true), '_rev', r.rev),
    case when v_only then 'Entwurf verworfen – ' || d.nr || ' „' || d.title || '“ wurde nie freigegeben und ist entfernt'
         else 'Entwurf Rev. ' || r.rev || ' verworfen – gültig bleibt Rev. ' || coalesce(v_valid::text, '–') end);
  return case when v_only then 'doc' else 'rev' end;
end $$;

-- Herunterladen einer Datei-Fassung protokollieren (wer hat welche Kopie)
create or replace function public.dok_download(p_doc uuid, p_rev int) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents; r public.document_revisions;
begin
  select * into d from public.documents where id = p_doc;
  if d.id is null or not public.is_member(d.org_id) then raise exception 'Dokument nicht gefunden' using errcode = '42501'; end if;
  select * into r from public.document_revisions where document_id = d.id and rev = p_rev and not removed;
  if r.id is null or r.file is null or (r.status <> 'gueltig' and not public.can_view_quality(d.org_id)) then raise exception 'Fassung nicht gefunden' using errcode = '42501'; end if;
  perform public.audit_append(d.org_id, null, 'dok', d.id::text, d.nr, 'export', jsonb_build_object('_rev', r.rev),
    'Datei heruntergeladen: Rev. ' || r.rev || case when r.status = 'gueltig' then '' when r.status in ('entwurf', 'in_pruefung') then ' (Entwurf)' else ' (ungültige Fassung aus dem Archiv)' end);
end $$;

-- Prüfung der Siegel aller freigegebenen Fassungen
create or replace function public.dokumente_verify(p_org uuid) returns table (id uuid, nr text, rev int, ok boolean)
language sql stable security definer set search_path = public as $$
  select r.id, d.nr, r.rev, r.hash = public.sha256_hex(r.release_body)
         and right(r.release_body, char_length(',"approvedBy":' || to_json(r.approved_by)::text || ',"approvedAt":' || to_json(r.approved_at)::text || ',"validFrom":' || to_json(r.valid_from::text)::text || '}'))
           = ',"approvedBy":' || to_json(r.approved_by)::text || ',"approvedAt":' || to_json(r.approved_at)::text || ',"validFrom":' || to_json(r.valid_from::text)::text || '}'
    from public.document_revisions r join public.documents d on d.id = r.document_id
   where r.org_id = p_org and r.status in ('gueltig', 'ersetzt', 'zurueckgezogen') and public.can_view_quality(p_org)
$$;

-- =====================================================================================================
-- 6. Row Level Security: Bearbeiter+ und Leser sehen alles; Melder sehen gültige Dokumente und die gültige Fassung,
--    eigene Lesebestätigungen. Schreiben ab Bearbeiter (Abläufe über die RPCs).
-- =====================================================================================================
alter table public.documents enable row level security;
alter table public.document_revisions enable row level security;
alter table public.document_reads enable row level security;
drop policy if exists p_select on public.documents;
create policy p_select on public.documents for select using (public.can_view_quality(org_id) or (public.is_member(org_id) and active
  and exists (select 1 from public.document_revisions r where r.document_id = documents.id and r.status = 'gueltig')));
drop policy if exists p_select on public.document_revisions;
create policy p_select on public.document_revisions for select using (public.can_view_quality(org_id) or (public.is_member(org_id) and status = 'gueltig'));
drop policy if exists p_select on public.document_reads;
create policy p_select on public.document_reads for select using (public.can_view_quality(org_id) or (public.is_member(org_id) and user_id = auth.uid()));
do $$
declare t text;
begin
  foreach t in array array['documents', 'document_revisions'] loop
    execute format('drop policy if exists p_insert on public.%I', t);
    execute format('create policy p_insert on public.%I for insert with check (public.can_edit(org_id))', t);
    execute format('drop policy if exists p_update on public.%I', t);
    execute format('create policy p_update on public.%I for update using (public.can_edit(org_id)) with check (public.can_edit(org_id))', t);
  end loop;
end $$;

-- =====================================================================================================
-- 7. Löschsperre, Härtung, Rechte
-- =====================================================================================================
do $$
declare t text; f text;
begin
  foreach t in array array['documents', 'document_revisions', 'document_reads'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_no_delete', t);
    execute format('create trigger %I before delete on public.%I for each row execute function public.no_delete()', t || '_no_delete', t);
    perform public.core_harden(('public.' || t)::regclass);
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.documents, public.document_revisions, public.document_reads from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select, insert, update on public.documents, public.document_revisions to authenticated;
    grant select on public.document_reads to authenticated;
    revoke insert, update on public.document_reads from authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select on public.documents, public.document_revisions, public.document_reads to service_role;
  end if;
  foreach f in array array['public.dok_submit(uuid)', 'public.dok_reject(uuid, text)', 'public.dok_approve(uuid, text, boolean)', 'public.dok_withdraw(uuid, text)',
                           'public.dok_confirm_review(uuid, text)', 'public.dok_confirm_read(uuid)', 'public.dok_discard(uuid)', 'public.dok_download(uuid, integer)',
                           'public.dokumente_verify(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- interne Hilfen
  foreach f in array array['public.dok_lock(uuid, boolean)', 'public.dok_quiet(boolean, text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;
