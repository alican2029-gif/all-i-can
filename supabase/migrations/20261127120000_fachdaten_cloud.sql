-- =====================================================================================================
-- ALL I CAN · Fach-Schemas auf Supabase (AP 1, Teilschritt 1d) · Supabase / PostgreSQL 15+
-- Prozesslandkarte & Organigramm, Schulungen & Qualifikationen, Anlagen & Prüfmittel, Risiken & Managementbewertung.
-- Läuft nach allen Migrationen aus 1a–1c. Wiederholbar.
--
--   · Name der handelnden Person setzt der Server (actor_name): created_by beim Anlegen, neu updated_by/updated_at bei jeder
--     Änderung, by_name in Historie, Dokumenten und Freigaben. Werte aus dem Frontend werden überschrieben.
--   · Audit-Trail: jede Zeilenänderung über audit_row in audit_log (SHA-256-Kette); Kontaktdaten nur mit Feldnamen, ohne Werte.
--   · Nummern vergibt der Server (AN-/PM-, R-/C-, MB-Jahr) – auch bei gleichzeitigem Anlegen eindeutig.
--   · Verweise auf Daten, die noch lokal liegen bzw. in einem anderen Bereich umschaltbar sind, sind text statt uuid:
--     map_processes.doc_ids (Dokumente, 1i), assets.workplace_id / skills.workplace_id (Arbeitsplätze, 1f),
--     risks.process_id / risks.asset_id (Bereiche einzeln umschaltbar). Ohne Fremdschlüssel; Rückbau in 1k möglich.
--   · Verweise innerhalb einer Firma: Einträge anderer Firmen werden abgelehnt (Rolle, Abteilung, Mitarbeitende, Asset …).
--   · Organigramm: org_units.dept_code verknüpft optional mit einer Stammdaten-Abteilung (departments).
--   · Neue RPCs für Schritte über mehrere Zeilen (ganz oder gar nicht): map_reorder, employee_save, employee_retire,
--     training_session_plan / _complete / _cancel, asset_create, asset_update, asset_doc_add, asset_doc_retire, asset_retire.
--   · Vorhandene RPCs (map_release, map_apply_template, asset_report_defect, asset_repaired, asset_record_check, review_sign):
--     Parameter p_by_name / p_by bleibt (Aufrufe funktionieren weiter), ist aber ohne Wirkung.
--   · Datumsgrenzen („heute“, überfällig, Erinnerungen) in der Zeitzone der Firma (org_timezone) statt fest Europe/Vienna.
-- VORAUSSETZUNG: Migrationen core, stammdaten, auswahllisten, artikelstamm, struktur, schulungen, assets, risiken,
--                anbindung, service_role_rechte, stammdaten_cloud.
-- =====================================================================================================

-- „Heute“ in der Zeitzone der Firma
create or replace function public.org_today(p_org uuid) returns date
language sql stable security definer set search_path = public as $$
  select (now() at time zone coalesce(public.org_timezone(p_org), 'Europe/Vienna'))::date
$$;

-- =====================================================================================================
-- 1. Spalten: Verweise auf noch lokale Daten als text, updated_at/updated_by, Gründe, Abteilungs-Verknüpfung
-- =====================================================================================================
-- Ansichten mit * hängen an allen Spalten → vor dem Typwechsel entfernen, unten neu anlegen
drop view if exists public.assets_with_status;
drop view if exists public.risks_with_status;

do $$
declare c record;
begin
  for c in select * from (values ('map_processes', 'doc_ids', 'text[]', '''{}''::text[]'), ('skills', 'workplace_id', 'text', null),
                                 ('assets', 'workplace_id', 'text', null), ('risks', 'process_id', 'text', null), ('risks', 'asset_id', 'text', null))
                         v(tbl, col, typ, def) loop
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = c.tbl and column_name = c.col and udt_name in ('uuid', '_uuid')) then
      if c.def is not null then execute format('alter table public.%I alter column %I drop default', c.tbl, c.col); end if;
      execute format('alter table public.%I alter column %I type %s using %I::%s', c.tbl, c.col, c.typ, c.col, c.typ);
      if c.def is not null then execute format('alter table public.%I alter column %I set default %s', c.tbl, c.col, c.def); end if;
    end if;
  end loop;
end $$;

do $$
declare t text;
begin
  foreach t in array array['org_units', 'org_roles', 'map_processes', 'employees', 'skills', 'training_sessions', 'training_records',
                           'assets', 'risks', 'risk_measures', 'management_reviews', 'review_decisions'] loop
    execute format('alter table public.%I add column if not exists updated_at timestamptz not null default now()', t);
    if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'updated_by') then
      execute format('alter table public.%I add column updated_by text not null default %L', t, '');
      -- vorhandene Zeilen: zuletzt geändert = angelegt (Schutz-Trigger dafür kurz aus, nur in diesem ersten Lauf)
      execute format('alter table public.%I disable trigger user', t);
      execute format('update public.%I set updated_by = created_by', t);
      execute format('alter table public.%I enable trigger user', t);
    end if;
  end loop;
end $$;

alter table public.map_processes add column if not exists retire_reason text not null default '';
alter table public.employees add column if not exists left_reason text not null default '';

-- Organigramm-Abteilung ⇄ Stammdaten-Abteilung (optional, je Stammdaten-Abteilung höchstens eine aktive Organigramm-Abteilung)
alter table public.org_units add column if not exists dept_code text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'org_units_dept_fk') then
    alter table public.org_units add constraint org_units_dept_fk foreign key (org_id, dept_code) references public.departments (org_id, code) on update restrict on delete restrict;
  end if;
end $$;
create unique index if not exists org_units_dept_uq on public.org_units (org_id, dept_code) where active and dept_code is not null;

-- =====================================================================================================
-- 2. Name der handelnden Person serverseitig
-- =====================================================================================================
create or replace function public.fach_actor() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at; new.created_by := old.created_by;
  else
    new.created_by := public.actor_name(new.org_id);
  end if;
  new.updated_by := public.actor_name(new.org_id);
  new.updated_at := now();
  return new;
end $$;

-- Historie, Dokumente, Freigaben: by_name beim Anlegen vom Server, danach fest
create or replace function public.fach_by_name() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then new.by_name := old.by_name;
  else new.by_name := public.actor_name(new.org_id); end if;
  return new;
end $$;

do $$
declare t text;
begin
  -- „aa_“: läuft vor den fachlichen Schutz-Triggern (Reihenfolge nach Name), die created_by vergleichen
  foreach t in array array['org_units', 'org_roles', 'map_processes', 'employees', 'skills', 'training_sessions', 'training_records',
                           'assets', 'risks', 'risk_measures', 'management_reviews', 'review_decisions'] loop
    execute format('drop trigger if exists aa_actor on public.%I', t);
    execute format('create trigger aa_actor before insert or update on public.%I for each row execute function public.fach_actor()', t);
  end loop;
  foreach t in array array['asset_events', 'asset_documents', 'map_releases'] loop
    execute format('drop trigger if exists aa_by_name on public.%I', t);
    execute format('create trigger aa_by_name before insert%s on public.%I for each row execute function public.fach_by_name()',
                   case when t = 'asset_documents' then ' or update' else '' end, t);
  end loop;
end $$;

-- =====================================================================================================
-- 3. Verweise nur innerhalb der eigenen Firma (Fremdschlüssel prüfen nur die id)
-- =====================================================================================================
create or replace function public.fach_refs_guard() returns trigger language plpgsql as $$
declare v_bad text;
begin
  case tg_table_name
    when 'org_units' then
      if new.parent_id is not null and not exists (select 1 from public.org_units u where u.id = new.parent_id and u.org_id = new.org_id) then
        raise exception 'Übergeordnete Abteilung gehört nicht zu dieser Firma'; end if;
      if new.dept_code is not null and (tg_op = 'INSERT' or new.dept_code is distinct from old.dept_code)
         and not exists (select 1 from public.departments d where d.org_id = new.org_id and d.code = new.dept_code and d.active) then
        raise exception 'Stammdaten-Abteilung % ist nicht aktiv', new.dept_code; end if;
    when 'org_roles' then
      if new.unit_id is not null and not exists (select 1 from public.org_units u where u.id = new.unit_id and u.org_id = new.org_id) then
        raise exception 'Abteilung gehört nicht zu dieser Firma'; end if;
      if new.reports_to is not null and not exists (select 1 from public.org_roles r where r.id = new.reports_to and r.org_id = new.org_id) then
        raise exception 'Vorgesetzte Rolle gehört nicht zu dieser Firma'; end if;
    when 'map_processes' then
      if new.owner_role_id is not null and not exists (select 1 from public.org_roles r where r.id = new.owner_role_id and r.org_id = new.org_id) then
        raise exception 'Prozessverantwortung gehört nicht zu dieser Firma'; end if;
    when 'employees' then
      select string_agg(x::text, ', ') into v_bad from unnest(new.extra_skills || new.exempt_skills) x
       where not exists (select 1 from public.skills k where k.id = x and k.org_id = new.org_id);
      if v_bad is not null then raise exception 'Qualifikation gehört nicht zu dieser Firma'; end if;
    when 'training_sessions' then
      if not exists (select 1 from public.skills k where k.id = new.skill_id and k.org_id = new.org_id) then
        raise exception 'Qualifikation gehört nicht zu dieser Firma'; end if;
      if exists (select 1 from unnest(new.participants) x where not exists (select 1 from public.employees e where e.id = x and e.org_id = new.org_id)) then
        raise exception 'Teilnehmer gehört nicht zu dieser Firma'; end if;
      if (select count(distinct x) from unnest(new.participants) x) <> cardinality(new.participants) then raise exception 'Teilnehmer doppelt angegeben'; end if;
    when 'training_records' then
      if not exists (select 1 from public.employees e where e.id = new.employee_id and e.org_id = new.org_id) then
        raise exception 'Mitarbeiter gehört nicht zu dieser Firma'; end if;
      if not exists (select 1 from public.skills k where k.id = new.skill_id and k.org_id = new.org_id) then
        raise exception 'Qualifikation gehört nicht zu dieser Firma'; end if;
      if new.session_id is not null and not exists (select 1 from public.training_sessions s where s.id = new.session_id and s.org_id = new.org_id and s.skill_id = new.skill_id) then
        raise exception 'Schulungstermin passt nicht'; end if;
    when 'employee_contacts' then
      if not exists (select 1 from public.employees e where e.id = new.employee_id and e.org_id = new.org_id) then
        raise exception 'Mitarbeiter gehört nicht zu dieser Firma'; end if;
    when 'asset_events', 'asset_documents' then
      if not exists (select 1 from public.assets a where a.id = new.asset_id and a.org_id = new.org_id) then
        raise exception 'Anlage gehört nicht zu dieser Firma'; end if;
    else null;
  end case;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['org_units', 'org_roles', 'map_processes', 'employees', 'training_sessions', 'training_records', 'employee_contacts',
                           'asset_events', 'asset_documents'] loop
    execute format('drop trigger if exists refs_guard on public.%I', t);
    execute format('create trigger refs_guard before insert or update on public.%I for each row execute function public.fach_refs_guard()', t);
  end loop;
end $$;

-- =====================================================================================================
-- 4. Nummern vom Server: AN-001 / PM-001, R-001 / C-001, MB-<Jahr>
--    Leere Nummer → nächste aus org_counters (mindestens höchste vorhandene + 1). Eigene Nummer im Format → Zähler mitziehen.
-- =====================================================================================================
create or replace function public.fach_number() returns trigger language plpgsql as $$
declare v_prefix text; v_key text; v_max int; v_n int;
begin
  if tg_table_name = 'management_reviews' then
    if coalesce(btrim(new.nr), '') = '' then new.nr := 'MB-' || new.year; end if;
    return new;
  end if;
  if tg_table_name = 'assets' then
    v_prefix := case new.kind when 'maschine' then 'AN' else 'PM' end; v_key := 'asset_' || new.kind::text;
  else
    v_prefix := case new.kind when 'chance' then 'C' else 'R' end; v_key := 'risk_' || new.kind;
  end if;
  perform pg_advisory_xact_lock(hashtext('fach_number:' || new.org_id::text || ':' || v_key));
  if coalesce(btrim(new.nr), '') = '' then
    execute format('select coalesce(max((substring(nr from %L))::int), 0) from public.%I where org_id = $1', '^' || v_prefix || '-(\d{1,9})$', tg_table_name)
      into v_max using new.org_id;
    v_n := public.next_number(new.org_id, v_key, 0);
    if v_n <= v_max then v_n := v_max + 1; perform public.counter_raise(new.org_id, v_key, 0, v_n); end if;
    new.nr := v_prefix || '-' || lpad(v_n::text, 3, '0');
  elsif new.nr ~ ('^' || v_prefix || '-\d{1,9}$') then
    perform public.counter_raise(new.org_id, v_key, 0, (substring(new.nr from '^' || v_prefix || '-(\d{1,9})$'))::int);
  end if;
  return new;
end $$;
drop trigger if exists aa_number on public.assets;             create trigger aa_number before insert on public.assets for each row execute function public.fach_number();
drop trigger if exists aa_number on public.risks;              create trigger aa_number before insert on public.risks for each row execute function public.fach_number();
drop trigger if exists aa_number on public.management_reviews; create trigger aa_number before insert on public.management_reviews for each row execute function public.fach_number();

-- =====================================================================================================
-- 5. Audit-Trail: jede Zeilenänderung in audit_log (Bereiche: struktur, schulung, asset, risiko, review)
-- =====================================================================================================
do $$
declare r record;
begin
  for r in select * from (values ('org_units', 'struktur', 'name'), ('org_roles', 'struktur', 'title'), ('map_processes', 'struktur', 'name'),
                                 ('employees', 'schulung', 'last_name'), ('skills', 'schulung', 'name'), ('training_sessions', 'schulung', 'date'),
                                 ('training_records', 'schulung', 'status'), ('assets', 'asset', 'nr'), ('asset_documents', 'asset', 'title'),
                                 ('risks', 'risiko', 'nr'), ('risk_measures', 'risiko', 'title'), ('management_reviews', 'review', 'nr'),
                                 ('review_decisions', 'review', 'text')) v(tbl, entity, ref) loop
    execute format('drop trigger if exists zz_audit on public.%I', r.tbl);
    execute format('create trigger zz_audit after insert or update on public.%I for each row execute function public.audit_row(%L, %L)', r.tbl, r.entity, r.ref);
  end loop;
end $$;

-- Kontaktdaten: nur welche Felder sich geändert haben, keine Werte (das Protokoll sehen auch Leser des Bereichs)
create or replace function public.employee_contacts_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_keys text[]; v_label text;
begin
  select array_agg(k order by k) into v_keys from unnest(array['phone', 'email', 'sms_consent']) k
   where tg_op = 'INSERT' or (to_jsonb(old)->k) is distinct from (to_jsonb(new)->k);
  if v_keys is null then return new; end if;
  if tg_op = 'INSERT' and new.phone = '' and new.email = '' and not new.sms_consent then return new; end if;
  select string_agg(case k when 'phone' then 'Telefon' when 'email' then 'E-Mail' else 'SMS-Einwilligung' end, ', ') into v_label from unnest(v_keys) k;
  perform public.audit_append(new.org_id, null, 'schulung', new.employee_id::text, '', case when tg_op = 'INSERT' then 'insert' else 'update' end,
    jsonb_build_object('fields', to_jsonb(v_keys)), 'Kontaktdaten geändert: ' || v_label);
  return new;
end $$;
drop trigger if exists zz_audit on public.employee_contacts;
create trigger zz_audit after insert or update on public.employee_contacts for each row execute function public.employee_contacts_audit();

-- =====================================================================================================
-- 6. Prozesslandkarte & Organigramm
-- =====================================================================================================
-- Reihenfolge einer Bahn in einem Schritt: p_ids = alle aktiven Prozesse der Art in neuer Reihenfolge, jeder genau einmal
create or replace function public.map_reorder(p_org uuid, p_type public.map_proc_type, p_ids uuid[])
returns integer language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if not public.can_edit(p_org) then raise exception 'Das dürfen Bearbeiter und QM-Leitung'; end if;
  if p_ids is null or cardinality(p_ids) = 0 then raise exception 'Reihenfolge ohne Prozesse'; end if;
  if (select count(distinct x) from unnest(p_ids) x) <> cardinality(p_ids) then raise exception 'Reihenfolge: Prozess doppelt angegeben'; end if;
  perform pg_advisory_xact_lock(hashtext('map_reorder:' || p_org::text));
  if exists (select 1 from public.map_processes p where p.org_id = p_org and p.type = p_type and p.active and not (p.id = any(p_ids)))
     or exists (select 1 from unnest(p_ids) x where not exists (select 1 from public.map_processes p where p.id = x and p.org_id = p_org and p.type = p_type and p.active)) then
    raise exception 'Reihenfolge passt nicht zum aktuellen Stand – bitte neu laden';
  end if;
  update public.map_processes p set sort_order = o.pos - 1
    from unnest(p_ids) with ordinality o(id, pos)
   where p.id = o.id and p.sort_order <> o.pos - 1;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Freigabe: Name vom Server, Eintrag im Audit-Trail
create or replace function public.map_release(p_org uuid, p_note text, p_by_name text)
returns public.map_releases language plpgsql security definer set search_path = public, extensions as $$
declare v_rel public.map_releases; v_json jsonb; v_missing text;
begin
  if not public.can_approve(p_org) then raise exception 'Freigeben darf nur die QM-Leitung'; end if;
  if char_length(btrim(coalesce(p_note, ''))) < 10 then raise exception 'Bitte beschreiben, was sich geändert hat (mind. 10 Zeichen)'; end if;
  perform pg_advisory_xact_lock(hashtext('map_release:' || p_org::text));
  select string_agg(p.name, ', ') into v_missing from public.map_processes p
   where p.org_id = p_org and p.active and not exists (select 1 from public.org_roles r where r.id = p.owner_role_id and r.active);
  if v_missing is not null then raise exception 'Freigabe gesperrt – ohne Prozessverantwortung: %', v_missing; end if;
  if (select count(distinct type) from public.map_processes where org_id = p_org and active) < 3 then
    raise exception 'Freigabe gesperrt – Führungs-, Kern- und Unterstützungsprozesse müssen vorhanden sein';
  end if;
  v_json := public.map_structure_json(p_org);
  insert into public.map_releases (org_id, version, by_name, by_user, hash, note, processes, roles, snapshot)
  values (p_org, coalesce((select max(version) from public.map_releases where org_id = p_org), 0) + 1, '', auth.uid(),
          encode(digest(v_json::text, 'sha256'), 'hex'), btrim(p_note), jsonb_array_length(v_json->'processes'), jsonb_array_length(v_json->'roles'), v_json)
  returning * into v_rel;
  perform public.audit_append(p_org, null, 'struktur', v_rel.id::text, 'Stand ' || v_rel.version, 'release',
    jsonb_build_object('version', v_rel.version, 'hash', v_rel.hash, 'processes', v_rel.processes, 'roles', v_rel.roles),
    'Prozesslandkarte & Organigramm freigegeben – Stand ' || v_rel.version || ': ' || v_rel.note);
  return v_rel;
end $$;

-- KI-Vorlage: wie bisher; „ersetzen“ hinterlegt den Grund, Name setzen die Trigger
create or replace function public.map_apply_template(p_org uuid, p_tpl jsonb, p_mode text, p_by_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  u jsonb; r jsonb; p jsonb; v_id uuid; v_type public.map_proc_type;
  umap jsonb := '{}'; rmap jsonb := '{}'; n_u int := 0; n_r int := 0; n_p int := 0; v_order int;
begin
  if not public.can_edit(p_org) then raise exception 'Das dürfen Bearbeiter und QM-Leitung'; end if;
  if p_mode not in ('ersetzen', 'ergaenzen') then raise exception 'Modus ersetzen oder ergaenzen'; end if;
  if jsonb_typeof(p_tpl->'processes') <> 'array' or not exists (select 1 from jsonb_array_elements(p_tpl->'processes') x where x->>'type' = 'kern') then
    raise exception 'Vorlage ohne Kernprozess';
  end if;
  perform pg_advisory_xact_lock(hashtext('map_reorder:' || p_org::text));
  if p_mode = 'ersetzen' then
    update public.map_processes set active = false, retire_reason = 'Durch KI-Vorlage ersetzt' where org_id = p_org and active;
    update public.org_roles set active = false where org_id = p_org and active;
    update public.org_units set active = false where org_id = p_org and active;
  end if;
  for u in select * from jsonb_array_elements(coalesce(p_tpl->'units', '[]')) loop
    select id into v_id from public.org_units where org_id = p_org and active and lower(name) = lower(btrim(u->>'name'));
    if v_id is null then
      insert into public.org_units (org_id, name, short, created_by) values (p_org, btrim(u->>'name'), upper(left(coalesce(u->>'short', ''), 6)), '') returning id into v_id;
      n_u := n_u + 1;
    end if;
    umap := umap || jsonb_build_object(u->>'key', v_id);
  end loop;
  for u in select * from jsonb_array_elements(coalesce(p_tpl->'units', '[]')) loop
    if u->>'parent' is not null and umap ? (u->>'parent') then
      update public.org_units set parent_id = (umap->>(u->>'parent'))::uuid where id = (umap->>(u->>'key'))::uuid and parent_id is null and id <> (umap->>(u->>'parent'))::uuid;
    end if;
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_tpl->'roles', '[]')) loop
    select id into v_id from public.org_roles where org_id = p_org and active and lower(title) = lower(btrim(r->>'title'));
    if v_id is null then
      insert into public.org_roles (org_id, title, unit_id, created_by) values (p_org, btrim(r->>'title'), (umap->>(r->>'unit'))::uuid, '') returning id into v_id;
      n_r := n_r + 1;
    end if;
    rmap := rmap || jsonb_build_object(r->>'key', v_id);
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_tpl->'roles', '[]')) loop
    if r->>'reportsTo' is not null and rmap ? (r->>'reportsTo') and (r->>'reportsTo') <> (r->>'key') then
      update public.org_roles set reports_to = (rmap->>(r->>'reportsTo'))::uuid, staff = coalesce((r->>'staff')::boolean, false)
       where id = (rmap->>(r->>'key'))::uuid and reports_to is null;
    end if;
  end loop;
  for p in select * from jsonb_array_elements(p_tpl->'processes') loop
    v_type := (p->>'type')::public.map_proc_type;
    continue when exists (select 1 from public.map_processes where org_id = p_org and active and lower(name) = lower(btrim(p->>'name')));
    select coalesce(max(sort_order), -1) + 1 into v_order from public.map_processes where org_id = p_org and active and type = v_type;
    insert into public.map_processes (org_id, name, type, sort_order, owner_role_id, purpose, input, output, kpi, created_by)
    values (p_org, btrim(p->>'name'), v_type, v_order, (rmap->>(p->>'owner'))::uuid, coalesce(p->>'purpose', ''), coalesce(p->>'input', ''), coalesce(p->>'output', ''), coalesce(p->>'kpi', ''), '');
    n_p := n_p + 1;
  end loop;
  return jsonb_build_object('processes', n_p, 'roles', n_r, 'units', n_u);
end $$;

-- =====================================================================================================
-- 7. Schulungen & Qualifikationen
-- =====================================================================================================
-- Nachweis „geschult“: Datum nicht in der Zukunft, Gültigkeit rechnet der Server aus dem Intervall der Qualifikation
-- (wie validUntilFrom in src/lib/skillLogic.ts: 31.01. + 1 Monat → 28./29.02.)
create or replace function public.training_records_validity() returns trigger language plpgsql as $$
declare v_months int;
begin
  if new.status = 'geschult' and (tg_op = 'INSERT' or old.status <> 'geschult') then
    if new.trained_at is null or new.trained_at > public.org_today(new.org_id) then raise exception 'Schulungsdatum fehlt oder liegt in der Zukunft'; end if;
    select interval_months into v_months from public.skills where id = new.skill_id and org_id = new.org_id;
    if not found then raise exception 'Qualifikation nicht gefunden'; end if;
    new.valid_until := case when v_months > 0 then (new.trained_at + make_interval(months => v_months))::date end;
  end if;
  return new;
end $$;
drop trigger if exists training_records_validity on public.training_records;
create trigger training_records_validity before insert or update on public.training_records for each row execute function public.training_records_validity();

-- Mitarbeiter anlegen oder ändern, Kontaktdaten gemeinsam (eine Transaktion). p_employee.id = uuid aus dem Frontend.
--   p_employee = {id, firstName, lastName, personalNr, team, position, startDate, extraSkills[], exemptSkills[]}
--   p_contact  = {phone, email, smsConsent} oder null (Kontaktdaten unverändert)
create or replace function public.employee_save(p_org uuid, p_employee jsonb, p_contact jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := (p_employee->>'id')::uuid; v_exists boolean;
begin
  if not public.can_edit(p_org) then raise exception 'Das dürfen Bearbeiter und QM-Leitung'; end if;
  if v_id is null then raise exception 'Mitarbeiter ohne id'; end if;
  select true into v_exists from public.employees where id = v_id and org_id = p_org for update;
  if v_exists then
    if not (select active from public.employees where id = v_id) then raise exception 'Ausgetretene Mitarbeitende werden nicht mehr geändert'; end if;
    update public.employees set
      first_name = btrim(coalesce(p_employee->>'firstName', first_name)), last_name = btrim(coalesce(p_employee->>'lastName', last_name)),
      personal_nr = btrim(coalesce(p_employee->>'personalNr', personal_nr)), team = btrim(coalesce(p_employee->>'team', team)),
      position = btrim(coalesce(p_employee->>'position', position)), start_date = coalesce((p_employee->>'startDate')::date, start_date),
      extra_skills = case when p_employee ? 'extraSkills' then array(select jsonb_array_elements_text(p_employee->'extraSkills'))::uuid[] else extra_skills end,
      exempt_skills = case when p_employee ? 'exemptSkills' then array(select jsonb_array_elements_text(p_employee->'exemptSkills'))::uuid[] else exempt_skills end
     where id = v_id;
  elsif exists (select 1 from public.employees where id = v_id) then
    raise exception 'Mitarbeiter gehört nicht zu dieser Firma';
  else
    insert into public.employees (id, org_id, first_name, last_name, personal_nr, team, position, start_date, extra_skills, exempt_skills, created_by)
    values (v_id, p_org, btrim(p_employee->>'firstName'), btrim(p_employee->>'lastName'), btrim(coalesce(p_employee->>'personalNr', '')), btrim(p_employee->>'team'),
            btrim(coalesce(p_employee->>'position', '')), (p_employee->>'startDate')::date,
            coalesce(array(select jsonb_array_elements_text(p_employee->'extraSkills'))::uuid[], '{}'),
            coalesce(array(select jsonb_array_elements_text(p_employee->'exemptSkills'))::uuid[], '{}'), '');
  end if;
  if p_contact is not null and jsonb_typeof(p_contact) = 'object' then
    insert into public.employee_contacts as c (employee_id, org_id, phone, email, sms_consent, consent_at)
    values (v_id, p_org, btrim(coalesce(p_contact->>'phone', '')), btrim(coalesce(p_contact->>'email', '')), coalesce((p_contact->>'smsConsent')::boolean, false),
            case when coalesce((p_contact->>'smsConsent')::boolean, false) then now() end)
    on conflict (employee_id) do update set phone = excluded.phone, email = excluded.email, sms_consent = excluded.sms_consent,
      consent_at = case when excluded.sms_consent and not c.sms_consent then now() when excluded.sms_consent then c.consent_at end
    where (c.phone, c.email, c.sms_consent) is distinct from (excluded.phone, excluded.email, excluded.sms_consent);
  end if;
  return v_id;
end $$;

-- Austritt: inaktiv, Grund, aus geplanten Schulungen nehmen (deren geplante Nachweise → abgesagt; Termin ohne Teilnehmer → abgesagt).
-- Nachweise bleiben erhalten (Aufbewahrung).
create or replace function public.employee_retire(p_employee uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e public.employees; s record; n_s int := 0; n_c int := 0;
begin
  select * into e from public.employees where id = p_employee for update;
  if e.id is null or not public.can_edit(e.org_id) then raise exception 'Mitarbeiter nicht gefunden oder keine Berechtigung'; end if;
  if not e.active then raise exception 'Bereits ausgetreten'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Bitte einen Grund angeben (mind. 5 Zeichen)'; end if;
  update public.employees set active = false, left_at = public.org_today(e.org_id), left_reason = btrim(p_reason) where id = e.id;
  update public.training_records set status = 'abgesagt', note = 'ausgetreten'
   where employee_id = e.id and status = 'geplant' and session_id in (select id from public.training_sessions where org_id = e.org_id and status = 'geplant');
  for s in select * from public.training_sessions where org_id = e.org_id and status = 'geplant' and e.id = any(participants) for update loop
    if cardinality(s.participants) = 1 then
      update public.training_sessions set status = 'abgesagt', note = concat_ws(' · ', nullif(note, ''), 'Abgesagt: einziger Teilnehmer ausgetreten') where id = s.id;
      n_c := n_c + 1;
    else
      update public.training_sessions set participants = array_remove(participants, e.id) where id = s.id;
      n_s := n_s + 1;
    end if;
  end loop;
  return jsonb_build_object('sessions', n_s, 'cancelled', n_c);
end $$;

-- Schulung planen: Termin + je Teilnehmer ein geplanter Nachweis.
--   p_session = {id, skillId, date, time, durationMin, location, trainer, participants[], note}
create or replace function public.training_session_plan(p_org uuid, p_session jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := coalesce((p_session->>'id')::uuid, gen_random_uuid()); v_skill uuid := (p_session->>'skillId')::uuid;
        v_parts uuid[] := array(select jsonb_array_elements_text(coalesce(p_session->'participants', '[]')))::uuid[]; v_bad text;
begin
  if not public.can_edit(p_org) then raise exception 'Das dürfen Bearbeiter und QM-Leitung'; end if;
  if not exists (select 1 from public.skills where id = v_skill and org_id = p_org and active) then raise exception 'Qualifikation nicht gefunden oder deaktiviert'; end if;
  if (p_session->>'date')::date < public.org_today(p_org) then raise exception 'Datum liegt in der Vergangenheit'; end if;
  if cardinality(v_parts) = 0 then raise exception 'Mindestens eine Person einplanen'; end if;
  select string_agg(x::text, ', ') into v_bad from unnest(v_parts) x where not exists (select 1 from public.employees e where e.id = x and e.org_id = p_org and e.active);
  if v_bad is not null then raise exception 'Teilnehmer nicht gefunden oder ausgetreten'; end if;
  insert into public.training_sessions (id, org_id, skill_id, date, time, duration_min, location, trainer, participants, note, created_by)
  values (v_id, p_org, v_skill, (p_session->>'date')::date, (p_session->>'time')::time, (p_session->>'durationMin')::int, btrim(p_session->>'location'),
          btrim(p_session->>'trainer'), v_parts, btrim(coalesce(p_session->>'note', '')), '');
  insert into public.training_records (org_id, employee_id, skill_id, status, trainer, session_id, created_by)
  select p_org, x, v_skill, 'geplant', btrim(p_session->>'trainer'), v_id, '' from unnest(v_parts) x;
  return v_id;
end $$;

-- Durchgeführt: anwesend → geschult (gültig ab Termin), abwesend → abgesagt
create or replace function public.training_session_complete(p_session uuid, p_attended uuid[], p_effective boolean, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.training_sessions; v_bad text; n_ok int; n_no int;
begin
  select * into s from public.training_sessions where id = p_session for update;
  if s.id is null or not public.can_edit(s.org_id) then raise exception 'Termin nicht gefunden oder keine Berechtigung'; end if;
  if s.status <> 'geplant' then raise exception 'Termin ist bereits abgeschlossen oder abgesagt'; end if;
  if s.date > public.org_today(s.org_id) then raise exception 'Der Termin liegt noch in der Zukunft'; end if;
  select string_agg(x::text, ', ') into v_bad from unnest(coalesce(p_attended, '{}')) x where not (x = any(s.participants));
  if v_bad is not null then raise exception 'Anwesend ist nur, wer eingeplant war'; end if;
  if cardinality(coalesce(p_attended, '{}')) > 0 and not coalesce(p_effective, false) then raise exception 'Bitte die Wirksamkeit bestätigen'; end if;
  update public.training_sessions set status = 'durchgefuehrt', done_at = now(),
         note = case when btrim(coalesce(p_note, '')) <> '' then concat_ws(' · ', nullif(note, ''), btrim(p_note)) else note end
   where id = s.id;
  update public.training_records set status = 'geschult', trained_at = s.date, effective = true
   where session_id = s.id and status = 'geplant' and employee_id = any(coalesce(p_attended, '{}'));
  get diagnostics n_ok = row_count;
  update public.training_records set status = 'abgesagt', note = 'nicht teilgenommen' where session_id = s.id and status = 'geplant';
  get diagnostics n_no = row_count;
  return jsonb_build_object('trained', n_ok, 'absent', n_no);
end $$;

create or replace function public.training_session_cancel(p_session uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare s public.training_sessions;
begin
  select * into s from public.training_sessions where id = p_session for update;
  if s.id is null or not public.can_edit(s.org_id) then raise exception 'Termin nicht gefunden oder keine Berechtigung'; end if;
  if s.status <> 'geplant' then raise exception 'Termin ist bereits abgeschlossen oder abgesagt'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Bitte einen Grund angeben (mind. 5 Zeichen)'; end if;
  update public.training_sessions set status = 'abgesagt', note = concat_ws(' · ', nullif(note, ''), 'Abgesagt: ' || btrim(p_reason)) where id = s.id;
  update public.training_records set status = 'abgesagt', note = 'Termin abgesagt' where session_id = s.id and status = 'geplant';
end $$;

-- Erinnerungen: Termine in der Zeitzone der Firma (sonst unverändert aus der Migration schulungen)
create or replace function public.training_due_notifications()
returns table (key text, kind text, channel text, "to" text, name text, subject text, text text)
language sql stable security definer set search_path = public as $$
  with base as (
    select m.org_id, m.employee_id, m.skill_id, m.valid_until, m.record_id, e.first_name, e.last_name, k.name as skill, c.phone, c.email, coalesce(c.sms_consent, false) as sms
    from public.training_matrix m
    join public.employees e on e.id = m.employee_id
    join public.skills k on k.id = m.skill_id
    left join public.employee_contacts c on c.employee_id = e.id
    where m.required and m.ampel = 'gelb'
      and not exists (select 1 from public.training_sessions s where s.status = 'geplant' and s.skill_id = m.skill_id and m.employee_id = any(s.participants) and s.date >= public.org_today(m.org_id))
  ), ablauf as (
    select 'ablauf:' || record_id || ':' || employee_id as k0, 'ablauf' as kind, first_name, last_name, phone, email, sms,
           'Nachschulung: ' || skill as subject,
           'Hallo ' || first_name || ', deine Qualifikation „' || skill || '“ läuft am ' || to_char(valid_until, 'DD.MM.YYYY') || ' ab. Bitte Termin für die Nachschulung vereinbaren. – ALL I CAN' as body
    from base
  ), termin as (
    select 'termin:' || s.id || ':' || e.id as k0, 'termin' as kind, e.first_name, e.last_name, c.phone, c.email, coalesce(c.sms_consent, false) as sms,
           'Erinnerung Schulung: ' || k.name as subject,
           'Hallo ' || e.first_name || ', Erinnerung: Schulung „' || k.name || '“ am ' || to_char(s.date, 'DD.MM.YYYY') || ' um ' || to_char(s.time, 'HH24:MI') || ' Uhr, ' || s.location || '. Trainer: ' || s.trainer || '. – ALL I CAN' as body
    from public.training_sessions s
    join public.skills k on k.id = s.skill_id
    join public.employees e on e.id = any(s.participants) and e.active
    left join public.employee_contacts c on c.employee_id = e.id
    where s.status = 'geplant'
      and ((s.date + s.time) at time zone coalesce(public.org_timezone(s.org_id), 'Europe/Vienna')) between now() and now() + interval '24 hours'
  ), alle as (select * from ablauf union all select * from termin), mit_kanal as (
    select a.*, case when a.sms and length(regexp_replace(coalesce(a.phone, ''), '\D', '', 'g')) >= 6 then 'sms'
                     when coalesce(a.email, '') ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then 'email' end as ch
    from alle a
  )
  select k0 || ':' || ch, kind, ch, case when ch = 'sms' then phone else email end, first_name || ' ' || last_name, subject,
         case when ch = 'sms' and length(body) > 300 then left(body, 297) || '…' else body end
  from mit_kanal
  where ch is not null and not exists (select 1 from public.training_notifications n where n.key = mit_kanal.k0 || ':' || mit_kanal.ch)
$$;

-- =====================================================================================================
-- 8. Anlagen & Prüfmittel
--    Dateien liegen bis 1j im Browser des erfassenden Geräts: Pfad „local/<Datei-id>“ + SHA-256 (später Storage-Pfad).
-- =====================================================================================================
create or replace function public.asset_event_add(p_asset public.assets, p_kind public.asset_event_kind, p_text text, p_file jsonb default null)
returns void language sql security definer set search_path = public as $$
  insert into public.asset_events (org_id, asset_id, by_name, by_user, kind, text, file_path, file_name, file_sha256)
  values (p_asset.org_id, p_asset.id, '', auth.uid(), p_kind, left(btrim(p_text), 2000), p_file->>'path', p_file->>'name', p_file->>'sha256')
$$;

-- Anlegen: Nummer vom Server, erster Historien-Eintrag. p_asset = Felder wie AssetDraft (+ id aus dem Frontend)
create or replace function public.asset_create(p_org uuid, p_asset jsonb)
returns public.assets language plpgsql security definer set search_path = public as $$
declare a public.assets; v_last date := nullif(p_asset->>'lastCheck', '')::date; v_months int := coalesce((p_asset->>'intervalMonths')::int, 12);
begin
  if not public.can_edit(p_org) then raise exception 'Anlegen dürfen nur Bearbeiter und QM-Leitung'; end if;
  insert into public.assets (id, org_id, nr, kind, name, serial, location, workplace_id, mittel_id, check_kind, interval_months, warn_days, block_on_expiry,
                             last_check, next_due, owner, service, procurement, note, created_by)
  values (coalesce((p_asset->>'id')::uuid, gen_random_uuid()), p_org, '', (p_asset->>'kind')::public.asset_kind, btrim(p_asset->>'name'), btrim(coalesce(p_asset->>'serial', '')),
          btrim(p_asset->>'location'), nullif(p_asset->>'workplaceId', ''), nullif(p_asset->>'mittelId', ''), btrim(coalesce(p_asset->>'checkKind', '')), v_months,
          coalesce((p_asset->>'warnDays')::int, 30), coalesce((p_asset->>'blockOnExpiry')::boolean, false), v_last,
          case when v_last is not null then case when v_months > 0 then (v_last + make_interval(months => v_months))::date end else nullif(p_asset->>'nextDue', '')::date end,
          btrim(p_asset->>'owner'), coalesce(p_asset->'service', '{"name":"","company":"","phone":"","email":""}'), coalesce(p_asset->'procurement', '{"name":"","company":"","phone":"","email":""}'),
          btrim(coalesce(p_asset->>'note', '')), '')
  returning * into a;
  perform public.asset_event_add(a, 'anlage', case a.kind when 'maschine' then 'Maschine' else 'Prüfmittel' end || ' ' || a.nr || ' angelegt · '
    || coalesce(nullif(a.check_kind, ''), 'Prüfung') || ' ' || case when a.interval_months > 0 then 'alle ' || a.interval_months || ' Monate' else 'ohne Intervall' end
    || coalesce(' · fällig am ' || to_char(a.next_due, 'DD.MM.YYYY'), ''));
  return a;
end $$;

-- Ändern: nur die genannten Felder; Intervall geändert ohne neue Fälligkeit → Fälligkeit aus der letzten Prüfung.
-- p_text = Zusammenfassung für die Historie (wie im Frontend angezeigt); die genauen Werte stehen im Audit-Trail.
create or replace function public.asset_update(p_asset uuid, p_patch jsonb, p_text text)
returns public.assets language plpgsql security definer set search_path = public as $$
declare a public.assets; b public.assets; v_bad text;
begin
  select * into a from public.assets where id = p_asset for update;
  if a.id is null or not public.can_edit(a.org_id) then raise exception 'Anlage nicht gefunden oder keine Berechtigung'; end if;
  if not a.active then raise exception 'Ausgeschiedene Anlagen werden nicht mehr geändert'; end if;
  select string_agg(k, ', ') into v_bad from jsonb_object_keys(p_patch) k
   where k not in ('name', 'serial', 'location', 'workplaceId', 'mittelId', 'checkKind', 'intervalMonths', 'warnDays', 'blockOnExpiry', 'owner', 'service', 'procurement', 'note', 'nextDue');
  if v_bad is not null then raise exception 'Feld % ist hier nicht änderbar', v_bad; end if;
  update public.assets set
    name = case when p_patch ? 'name' then btrim(p_patch->>'name') else name end,
    serial = case when p_patch ? 'serial' then btrim(p_patch->>'serial') else serial end,
    location = case when p_patch ? 'location' then btrim(p_patch->>'location') else location end,
    workplace_id = case when p_patch ? 'workplaceId' then nullif(p_patch->>'workplaceId', '') else workplace_id end,
    mittel_id = case when p_patch ? 'mittelId' then nullif(p_patch->>'mittelId', '') else mittel_id end,
    check_kind = case when p_patch ? 'checkKind' then btrim(p_patch->>'checkKind') else check_kind end,
    interval_months = case when p_patch ? 'intervalMonths' then (p_patch->>'intervalMonths')::int else interval_months end,
    warn_days = case when p_patch ? 'warnDays' then (p_patch->>'warnDays')::int else warn_days end,
    block_on_expiry = case when p_patch ? 'blockOnExpiry' then (p_patch->>'blockOnExpiry')::boolean else block_on_expiry end,
    owner = case when p_patch ? 'owner' then btrim(p_patch->>'owner') else owner end,
    service = case when p_patch ? 'service' then p_patch->'service' else service end,
    procurement = case when p_patch ? 'procurement' then p_patch->'procurement' else procurement end,
    note = case when p_patch ? 'note' then btrim(p_patch->>'note') else note end,
    next_due = case when p_patch ? 'nextDue' then nullif(p_patch->>'nextDue', '')::date
                    when p_patch ? 'intervalMonths' and last_check is not null and (p_patch->>'intervalMonths')::int <> interval_months
                      then case when (p_patch->>'intervalMonths')::int > 0 then (last_check + make_interval(months => (p_patch->>'intervalMonths')::int))::date end
                    else next_due end
   where id = a.id returning * into b;
  if to_jsonb(b) - array['updated_at', 'updated_by'] is distinct from to_jsonb(a) - array['updated_at', 'updated_by'] then
    perform public.asset_event_add(b, 'aenderung', coalesce(nullif(btrim(p_text), ''), 'Stammdaten geändert'));
  end if;
  return b;
end $$;

create or replace function public.asset_doc_add(p_asset uuid, p_doc jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare a public.assets; v_id uuid := coalesce((p_doc->>'id')::uuid, gen_random_uuid());
        v_kind public.asset_doc_kind := coalesce(nullif(p_doc->>'kind', ''), 'sonstiges')::public.asset_doc_kind;
begin
  select * into a from public.assets where id = p_asset;
  if a.id is null or not public.can_edit(a.org_id) then raise exception 'Anlage nicht gefunden oder keine Berechtigung'; end if;
  if char_length(btrim(coalesce(p_doc->>'title', ''))) < 1 then raise exception 'Titel fehlt'; end if;
  insert into public.asset_documents (id, org_id, asset_id, title, kind, file_path, file_name, file_type, file_size, file_sha256, by_name)
  values (v_id, a.org_id, a.id, btrim(p_doc->>'title'), v_kind, p_doc->'file'->>'path', p_doc->'file'->>'name',
          coalesce(nullif(p_doc->'file'->>'type', ''), 'application/octet-stream'), (p_doc->'file'->>'size')::bigint, p_doc->'file'->>'sha256', '');
  perform public.asset_event_add(a, 'dokument', case v_kind when 'anleitung' then 'Bedienungsanleitung' when 'wartungsplan' then 'Wartungsplan'
    when 'zertifikat' then 'Zertifikat' else 'Dokument' end || ' hinzugefügt: ' || btrim(p_doc->>'title'), p_doc->'file');
  return v_id;
end $$;

create or replace function public.asset_doc_retire(p_doc uuid)
returns void language plpgsql security definer set search_path = public as $$
declare d public.asset_documents; a public.assets;
begin
  select * into d from public.asset_documents where id = p_doc for update;
  if d.id is null or not public.can_edit(d.org_id) then raise exception 'Dokument nicht gefunden oder keine Berechtigung'; end if;
  if not d.active then raise exception 'Dokument ist bereits ungültig'; end if;
  update public.asset_documents set active = false where id = d.id;
  select * into a from public.assets where id = d.asset_id;
  perform public.asset_event_add(a, 'dokument', 'Dokument ungültig gesetzt: ' || d.title);
end $$;

create or replace function public.asset_retire(p_asset uuid, p_reason text)
returns public.assets language plpgsql security definer set search_path = public as $$
declare a public.assets;
begin
  select * into a from public.assets where id = p_asset for update;
  if a.id is null or not public.can_edit(a.org_id) then raise exception 'Anlage nicht gefunden oder keine Berechtigung'; end if;
  if not a.active then raise exception 'Bereits ausgeschieden'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 10 then raise exception 'Bitte einen Grund angeben (mind. 10 Zeichen)'; end if;
  update public.assets set active = false, retired_at = now() where id = a.id returning * into a;
  perform public.asset_event_add(a, 'ausgeschieden', btrim(p_reason));
  return a;
end $$;

-- Melder dürfen nur sperren: updated_by (neu, vom Server gesetzt) zählt wie updated_at nicht als Änderung
create or replace function public.assets_guard_melder() returns trigger language plpgsql as $$
begin
  if public.can_edit(old.org_id) then return new; end if;
  if (new.locked is distinct from true)
     or (to_jsonb(new) - array['locked','lock_reason','locked_at','locked_by','needs_check','updated_at','updated_by'])
        is distinct from (to_jsonb(old) - array['locked','lock_reason','locked_at','locked_by','needs_check','updated_at','updated_by']) then
    raise exception 'Melder dürfen nur einen Defekt melden (sperren)';
  end if;
  return new;
end $$;

-- Defekt melden (auch Melder): Name vom Server, sonst unverändert
create or replace function public.asset_report_defect(p_asset uuid, p_text text, p_by text, p_file_path text default null, p_file_sha256 text default null)
returns public.assets language plpgsql security invoker as $$
declare a public.assets;
begin
  select * into a from public.assets where id = p_asset;
  if not found then raise exception 'Asset nicht gefunden'; end if;
  if not public.can_report(a.org_id) then raise exception 'Keine Berechtigung'; end if;
  perform 1 from public.assets where id = p_asset for update;
  if char_length(btrim(coalesce(p_text,''))) < 5 then raise exception 'Bitte kurz beschreiben, was defekt ist (mind. 5 Zeichen)'; end if;
  update public.assets set locked = true, lock_reason = 'Defekt: ' || left(btrim(p_text), 90), locked_at = now(), locked_by = public.actor_name(a.org_id), needs_check = false
   where id = p_asset returning * into a;
  insert into public.asset_events (org_id, asset_id, by_name, kind, text, file_path, file_sha256)
  values (a.org_id, a.id, '', 'defekt', btrim(p_text), p_file_path, p_file_sha256);
  return a;
end $$;

create or replace function public.asset_repaired(p_asset uuid, p_text text, p_by text)
returns public.assets language plpgsql security invoker as $$
declare a public.assets; recheck boolean;
begin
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
  values (a.org_id, a.id, '', 'reparatur', btrim(p_text) || case when recheck then ' – gesperrt bis zur Prüfung i.O.' else ' – freigegeben' end);
  return a;
end $$;

create or replace function public.asset_record_check(p_asset uuid, p_date date, p_result text, p_note text, p_by text, p_file_path text, p_file_name text, p_file_sha256 text)
returns public.assets language plpgsql security invoker as $$
declare a public.assets; v_next date; open_defect boolean; v_text text;
begin
  select * into a from public.assets where id = p_asset;
  if not found then raise exception 'Asset nicht gefunden'; end if;
  if not public.can_edit(a.org_id) then raise exception 'Keine Berechtigung'; end if;
  select * into a from public.assets where id = p_asset for update;
  if p_result not in ('io','nio') then raise exception 'Ergebnis muss io oder nio sein'; end if;
  if p_date > public.org_today(a.org_id) then raise exception 'Prüfdatum darf nicht in der Zukunft liegen'; end if;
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
    update public.assets set last_check = p_date, locked = true, lock_reason = 'Prüfung n.i.O.: ' || left(btrim(p_note), 80), locked_at = now(),
      locked_by = public.actor_name(a.org_id), needs_check = true
     where id = p_asset returning * into a;
  end if;
  insert into public.asset_events (org_id, asset_id, by_name, kind, text, result, check_date, next_due, file_path, file_name, file_sha256)
  values (a.org_id, a.id, '', 'pruefung', v_text, p_result, p_date, v_next, p_file_path, p_file_name, p_file_sha256);
  return a;
end $$;

create view public.assets_with_status with (security_invoker = true) as
select a.*,
  case
    when not a.active then 'rot'::public.asset_ampel
    when a.locked then 'rot'::public.asset_ampel
    when a.next_due is not null and a.next_due < public.org_today(a.org_id) and a.block_on_expiry then 'rot'::public.asset_ampel
    when a.next_due is not null and a.next_due <= public.org_today(a.org_id) + a.warn_days then 'gelb'::public.asset_ampel
    else 'gruen'::public.asset_ampel
  end as ampel,
  case when a.next_due is null then null else (a.next_due - public.org_today(a.org_id)) end as days_left
from public.assets a;

-- =====================================================================================================
-- 9. Risiken & Managementbewertung
-- =====================================================================================================
-- Wer akzeptiert, Wirksamkeit bewertet, schließt, übernimmt: Name und Zeit setzt der Server.
create or replace function public.risks_server_fields() returns trigger language plpgsql as $$
declare v_name text := public.actor_name(new.org_id);
begin
  if new.accepted_at is not null and (tg_op = 'INSERT' or old.accepted_at is null or new.accepted_reason is distinct from old.accepted_reason) then
    new.accepted_by := v_name; new.accepted_at := now();
  end if;
  if new.eff_at is not null and (tg_op = 'INSERT' or old.eff_at is null or (new.eff_impact, new.eff_likelihood, new.eff_note) is distinct from (old.eff_impact, old.eff_likelihood, old.eff_note)) then
    if tg_op = 'INSERT' then raise exception 'Wirksamkeit erst nach umgesetzten Maßnahmen bewerten'; end if;
    if not exists (select 1 from public.risk_measures m where m.risk_id = new.id)
       or exists (select 1 from public.risk_measures m where m.risk_id = new.id and m.done_at is null) then
      raise exception 'Wirksamkeit erst bewerten, wenn alle Maßnahmen erledigt sind' using errcode = '23514';
    end if;
    new.eff_by := v_name; new.eff_at := now();
  end if;
  if not new.active and (tg_op = 'INSERT' or old.active) then new.closed_at := now(); end if;
  if tg_op = 'UPDATE' and not old.active then
    if to_jsonb(new) - array['updated_at', 'updated_by'] is distinct from to_jsonb(old) - array['updated_at', 'updated_by'] then
      raise exception 'Geschlossene Risiken sind unveränderlich' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ab_server_fields on public.risks;
create trigger ab_server_fields before insert or update on public.risks for each row execute function public.risks_server_fields();

-- Maßnahmen und Beschlüsse: Erledigt-Zeitpunkt vom Server
create or replace function public.done_at_server() returns trigger language plpgsql as $$
begin
  if new.done_at is not null and (tg_op = 'INSERT' or old.done_at is null) then new.done_at := now(); end if;
  return new;
end $$;
drop trigger if exists ab_done_at on public.risk_measures;    create trigger ab_done_at before insert or update on public.risk_measures for each row execute function public.done_at_server();
drop trigger if exists ab_done_at on public.review_decisions; create trigger ab_done_at before insert or update on public.review_decisions for each row execute function public.done_at_server();

-- Bewertung übernommen (KI-Vorschlag geprüft oder eigener Text): Name und Zeit vom Server
create or replace function public.review_server_fields() returns trigger language plpgsql as $$
begin
  if new.ai_summary is distinct from old.ai_summary then
    new.ai_accepted_by := public.actor_name(new.org_id); new.ai_accepted_at := now();
  end if;
  return new;
end $$;
drop trigger if exists ab_server_fields on public.management_reviews;
create trigger ab_server_fields before update on public.management_reviews for each row execute function public.review_server_fields();

-- Freigabe: Name vom Server (p_by_name ohne Wirkung), sonst unverändert; zusätzlich Eintrag „Freigabe“ im Audit-Trail
create or replace function public.review_sign(p_review uuid, p_snapshot jsonb, p_by_name text)
returns public.management_reviews language plpgsql security definer set search_path = public, extensions as $$
declare v public.management_reviews; v_dec jsonb; v_hash text;
begin
  select * into v from public.management_reviews where id = p_review for update;
  if v.id is null then raise exception 'Managementbewertung nicht gefunden' using errcode = '23503'; end if;
  if not public.can_approve(v.org_id) then raise exception 'Freigeben darf nur die Geschäftsführung bzw. QM-Leitung' using errcode = '42501'; end if;
  if v.status = 'freigegeben' then raise exception 'Bereits freigegeben' using errcode = '23514'; end if;
  if char_length(btrim(v.ai_summary)) < 80 then raise exception 'Bewertung fehlt (mind. 80 Zeichen)' using errcode = '23514'; end if;
  if char_length(btrim(v.feedback)) < 20 then raise exception 'Stellungnahme der Geschäftsführung fehlt (mind. 20 Zeichen)' using errcode = '23514'; end if;
  if p_snapshot is null or jsonb_typeof(p_snapshot) <> 'object' then raise exception 'Kennzahlen fehlen' using errcode = '23514'; end if;
  if not exists (select 1 from public.review_decisions d where d.review_id = v.id and not d.removed) then
    raise exception 'Mindestens ein Beschluss (9.3.3) ist Pflicht' using errcode = '23514';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('kind', d.kind, 'text', d.text, 'owner', d.owner, 'due', d.due) order by d.created_at, d.id), '[]'::jsonb)
    into v_dec from public.review_decisions d where d.review_id = v.id and not d.removed;
  v_hash := encode(digest(convert_to(jsonb_build_object('nr', v.nr, 'from', v.period_from, 'to', v.period_to, 'snapshot', p_snapshot,
              'summary', v.ai_summary, 'context', v.context, 'feedback', v.feedback, 'decisions', v_dec)::text, 'UTF8'), 'sha256'), 'hex');
  perform set_config('allican.review_sign', v.id::text, true);
  update public.management_reviews
     set status = 'freigegeben', snapshot = p_snapshot, hash = v_hash, signed_by = public.actor_name(v.org_id), signed_user = auth.uid(), signed_at = now()
   where id = v.id returning * into v;
  perform set_config('allican.review_sign', '', true);
  perform public.audit_append(v.org_id, null, 'review', v.id::text, v.nr, 'release', jsonb_build_object('hash', v.hash),
    'Gelesen & freigegeben durch ' || v.signed_by || ' – Kennzahlen eingefroren · SHA-256 ' || v.hash);
  return v;
end $$;

create view public.risks_with_status with (security_invoker = true) as
select r.*,
       coalesce(r.eff_impact, r.impact) * coalesce(r.eff_likelihood, r.likelihood) as current_score,
       case when coalesce(r.eff_impact * r.eff_likelihood, r.score) >= 15 then 'kritisch'
            when coalesce(r.eff_impact * r.eff_likelihood, r.score) >= 10 then 'hoch'
            when coalesce(r.eff_impact * r.eff_likelihood, r.score) >= 5 then 'mittel' else 'gering' end as band,
       m.total as measures_total, m.open as measures_open, m.overdue as measures_overdue,
       case when not r.active then 'geschlossen'
            when r.accepted_at is not null then 'akzeptiert'
            when m.total > 0 and m.open = 0 and r.eff_at is not null then 'gemindert'
            when m.total > 0 and m.open = 0 then 'wirksamkeit_pruefen'
            when m.total > 0 then 'in_behandlung'
            else 'offen' end as status
from public.risks r
left join lateral (
  select count(*)::int as total, count(*) filter (where x.done_at is null)::int as open,
         count(*) filter (where x.done_at is null and x.due < public.org_today(r.org_id))::int as overdue
  from public.risk_measures x where x.risk_id = r.id
) m on true;

-- =====================================================================================================
-- 10. Rechte: neue Funktionen nur für angemeldete Benutzer (Prüfung in der Funktion), Ansichten neu freigeben
-- =====================================================================================================
do $$
declare f text;
begin
  foreach f in array array['public.map_reorder(uuid, public.map_proc_type, uuid[])', 'public.employee_save(uuid, jsonb, jsonb)', 'public.employee_retire(uuid, text)',
                           'public.training_session_plan(uuid, jsonb)', 'public.training_session_complete(uuid, uuid[], boolean, text)', 'public.training_session_cancel(uuid, text)',
                           'public.asset_create(uuid, jsonb)', 'public.asset_update(uuid, jsonb, text)', 'public.asset_doc_add(uuid, jsonb)', 'public.asset_doc_retire(uuid)',
                           'public.asset_retire(uuid, text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  -- interne Hilfen: nicht direkt aufrufbar
  foreach f in array array['public.asset_event_add(public.assets, public.asset_event_kind, text, jsonb)', 'public.employee_contacts_audit()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.org_today(uuid) to authenticated';
    execute 'grant select on public.assets_with_status, public.risks_with_status to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.org_today(uuid) from anon';
    execute 'revoke all on public.assets_with_status, public.risks_with_status from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant select on public.assets_with_status, public.risks_with_status to service_role';
  end if;
end $$;
revoke all on function public.org_today(uuid) from public;
