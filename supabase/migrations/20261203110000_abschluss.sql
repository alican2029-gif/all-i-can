-- =====================================================================================================
-- ALL I CAN – AP 1k: Abschluss des Supabase-Umstiegs
--   · Fotos der Fehlermeldungen in den Datei-Speicher (Bucket „files“ aus 1j):
--       defect_photos.file_key verweist auf file_objects (<org>/<sha256> im Bucket); data_url ist nur noch Altbestand.
--       Neue Fotos: App lädt über fileStore hoch (Schlüssel „defect-photo:<id>“), der Server übernimmt Größe, Typ und
--       SHA-256 aus file_objects. Altbestand: defect_photo_move zieht ein Foto in den Speicher, wenn der Inhalt
--       dort mit derselben Prüfsumme liegt (data_url wird geleert, Audit-Eintrag an der Meldung). Nichts wird gelöscht.
--   · Demo-Daten für alle Fachbereiche (demo_seed_content): fiktive Muster Fertigung GmbH – Organisation,
--       Prozesslandkarte, Schulungen, Anlagen, Risiken, Managementbewertung, Fehlermeldungen mit Analyse/8D,
--       Maßnahmen, Shopfloor, Fehlerbild-Katalog, Prüfregeln/Prüfaufträge, Prüfkarten-Arbeitsplätze, FMEA, Pareto,
--       Audits, Projekte, Dokumente. Läuft nur durch den Betreiber im Einrichtungs-Modus und nur für Bereiche,
--       in denen die Firma noch keine Daten hat (zweiter Aufruf ändert nichts).
--       Geschrieben wird mit den Rechten des Hosts der Firma; Namen in den Datensätzen und im Audit-Trail = „Demo-Daten“.
--   · template_apply: Hilfstabelle mit „where true“ leeren (pg_safeupdate in Supabase, Betreiber-Einrichtung brach ab).
--   · Löschschutz: jede Firmen-Tabelle mit Lösch-/Leer-Trigger, kein DELETE/TRUNCATE für App-Rollen (auch Sichten).
--   · actor_name: im Einrichtungs-Modus gilt der vom Betreiber gesetzte Name auch dann, wenn er mit den Rechten
--       eines Mitglieds schreibt (nur demo_seed_content).
-- Idempotent: mehrfach ausführbar.
-- =====================================================================================================

-- ---------- Handelnde Person: Einrichtungs-Name vor Mitgliedsname (nur Betreiber im Einrichtungs-Modus) ----------
create or replace function public.actor_name(p_org uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    case when public.setup_mode(p_org) then nullif(current_setting('allican.actor', true), '') end,
    (select upper(left(btrim(m.first_name), 1)) || '. ' || btrim(m.last_name)
            || case when coalesce(nullif(btrim(m.position), ''), m.dept_code) is not null
                    then ' (' || coalesce(nullif(btrim(m.position), ''), m.dept_code) || ')' else '' end
       from public.memberships m where m.org_id = p_org and m.user_id = auth.uid() limit 1),
    case when public.is_operator() then coalesce(nullif(current_setting('allican.actor', true), ''), 'Betreiber') else 'Unbekannt' end)
$$;

-- =====================================================================================================
-- 1. Fotos der Fehlermeldungen im Datei-Speicher
-- =====================================================================================================
alter table public.defect_photos add column if not exists file_key text;
alter table public.defect_photos alter column data_url drop not null;
alter table public.defect_photos drop constraint if exists defect_photos_source;
alter table public.defect_photos add constraint defect_photos_source check (num_nonnulls(data_url, file_key) = 1);
alter table public.defect_photos drop constraint if exists defect_photos_file_key;
alter table public.defect_photos add constraint defect_photos_file_key check (file_key is null or file_key ~ '^defect-photo:[0-9a-f-]{36}$');
create unique index if not exists defect_photos_file_key_uq on public.defect_photos (org_id, file_key) where file_key is not null;

create or replace function public.defect_photos_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare d public.defects; v_bytes bytea; f public.file_objects;
        v_move boolean := coalesce(current_setting('allican.photo_move', true), '') = new.id::text;
begin
  select * into d from public.defects where id = new.defect_id;
  if d.id is null or d.org_id <> new.org_id then raise exception 'Fehlermeldung gehört nicht zu dieser Firma'; end if;
  if tg_op = 'UPDATE' and v_move then
    -- Umzug in den Datei-Speicher (nur defect_photo_move): gleicher Inhalt, data_url → file_key
    if old.file_key is not null or new.file_key is null or new.data_url is not null
       or (to_jsonb(new) - array['data_url', 'file_key', 'updated_at', 'updated_by']) is distinct from (to_jsonb(old) - array['data_url', 'file_key', 'updated_at', 'updated_by']) then
      raise exception 'Foto-Umzug ändert nur den Speicherort' using errcode = '42501';
    end if;
    return new;
  end if;
  if not (public.can_edit(d.org_id) or public.is_operator()
          or (public.can_report(d.org_id) and d.reported_by = auth.uid() and d.status = 'offen')) then
    raise exception 'Fotos ergänzen Melder nur bei eigenen, noch offenen Meldungen' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    if new.file_key is not null then
      select * into f from public.file_objects where org_id = new.org_id and file_key = new.file_key;
      if f.id is null then raise exception 'Foto liegt nicht im Datei-Speicher (zuerst hochladen)' using errcode = '23514'; end if;
      if f.mime !~ '^image/(jpeg|png|webp)$' then raise exception 'Foto ist kein Bild (JPEG, PNG, WebP)' using errcode = '22023'; end if;
      if f.size > 1200000 then raise exception 'Foto ist zu groß (höchstens 1,2 MB)' using errcode = '22023'; end if;
      new.data_url := null;
      new.mime := f.mime;
      new.size_bytes := f.size;
      new.sha256 := f.sha256;
    else
      begin
        v_bytes := decode(split_part(new.data_url, ',', 2), 'base64');
      exception when others then raise exception 'Foto ist kein gültiges Bild (base64)' using errcode = '22023';
      end;
      if octet_length(v_bytes) < 100 then raise exception 'Foto ist leer oder beschädigt' using errcode = '22023'; end if;
      new.mime := substring(new.data_url from '^data:(image/[a-z]+);base64,');
      new.size_bytes := octet_length(v_bytes);
      new.sha256 := encode(sha256(v_bytes), 'hex');
    end if;
    new.active := true;
    if (select count(*) from public.defect_photos p where p.defect_id = new.defect_id and p.active) >= 5 then
      raise exception 'Höchstens 5 Fotos je Meldung' using errcode = '23514';
    end if;
    return new;
  end if;
  if (to_jsonb(new) - array['active', 'sort_order', 'updated_at', 'updated_by']) is distinct from (to_jsonb(old) - array['active', 'sort_order', 'updated_at', 'updated_by'])
     or (new.active and not old.active) then
    raise exception 'Fotos sind unveränderlich – nur entfernen ist möglich' using errcode = '42501';
  end if;
  return new;
end $$;

-- Altbestand in den Datei-Speicher: der Inhalt muss dort mit derselben Prüfsumme liegen (file_register prüft das Objekt im Bucket)
create or replace function public.defect_photo_move(p_photo uuid, p_key text) returns public.defect_photos
language plpgsql security definer set search_path = public as $$
declare p public.defect_photos; f public.file_objects; v_nr text;
begin
  select * into p from public.defect_photos where id = p_photo for update;
  if p.id is null or not public.can_report(p.org_id) or not exists (select 1 from public.defects d where d.id = p.defect_id and d.org_id = p.org_id) then
    raise exception 'Foto nicht gefunden oder keine Berechtigung' using errcode = '42501';
  end if;
  if p.file_key is not null then return p; end if;   -- schon umgezogen (zweites Gerät)
  select * into f from public.file_objects where org_id = p.org_id and file_key = p_key;
  if f.id is null then raise exception 'Foto liegt nicht im Datei-Speicher' using errcode = '23514'; end if;
  if f.sha256 <> p.sha256 then raise exception 'Inhalt im Datei-Speicher weicht ab (SHA-256)' using errcode = '23514'; end if;
  perform set_config('allican.photo_move', p.id::text, true);
  update public.defect_photos set file_key = p_key, data_url = null, updated_at = now(), updated_by = public.actor_name(p.org_id)
   where id = p.id returning * into p;
  perform set_config('allican.photo_move', '', true);
  v_nr := (select nr from public.defects where id = p.defect_id);
  perform public.audit_append(p.org_id, null, 'defect', p.defect_id::text, v_nr, 'update',
    jsonb_build_object('photo', jsonb_build_object('old', 'Datenbank', 'new', 'Datei-Speicher', 'sha256', p.sha256)),
    'Foto in den Datei-Speicher übernommen (SHA-256 ' || left(p.sha256, 16) || '…, unverändert)');
  return p;
end $$;

do $$ begin
  revoke all on function public.defect_photo_move(uuid, text) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.defect_photo_move(uuid, text) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function public.defect_photo_move(uuid, text) to authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function public.defect_photo_move(uuid, text) to service_role; end if;
end $$;

-- =====================================================================================================
-- 2. Demo-Daten für alle Fachbereiche
--    p_extra (optional, aus der App – eine Quelle mit dem lokalen Prototyp): {"rules": [...], "norms": [...]} für pruef_init
-- =====================================================================================================
create or replace function public.demo_seed_content(p_org uuid, p_extra jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_by constant text := 'Demo-Daten';
  v_host uuid; v_today date; v_year int; v_out jsonb := '{}';
  v_claims text := current_setting('request.jwt.claims', true);
  v_sub text := current_setting('request.jwt.claim.sub', true);
  v_role text := current_setting('request.jwt.claim.role', true);
  -- Struktur
  u_gf uuid; u_qs uuid; u_pr uuid; u_lo uuid; r_gf uuid; r_qm uuid; r_pl uuid; r_lo uuid;
  p_fuehren uuid; p_fertigen uuid; p_montieren uuid; p_pruefen uuid;
  -- Schulungen, Anlagen
  v_cat_q text; v_cat_r text; sk1 uuid; sk2 uuid; sk3 uuid; e1 uuid; e2 uuid; e3 uuid; e4 uuid;
  a_presse uuid := gen_random_uuid(); a_dreh uuid := gen_random_uuid(); a_ms uuid := gen_random_uuid(); a_lehre uuid := gen_random_uuid();
  -- Qualität
  d1 uuid; d2 uuid; d3 uuid; d4 uuid; an1 uuid; an2 uuid; rp2 uuid; m1 uuid; mt uuid; rk1 uuid; mb uuid;
  -- Sonstiges
  v_grp text; v_loc public.storage_locations; o1 uuid; o2 uuid; pr1 uuid; fp uuid; fd uuid; au1 uuid; au2 uuid; f1 uuid; f1_nr text;
  pj1 uuid; pj2 uuid; ms1 uuid; t1 uuid; doc uuid; v_rev uuid; x jsonb;
begin
  if not public.is_operator() then raise exception 'Demo-Daten spielt nur der Betreiber ein' using errcode = '42501'; end if;
  if not exists (select 1 from public.org_settings where org_id = p_org and setup_at is not null) then raise exception 'Firma zuerst einrichten (org_setup)'; end if;
  select m.user_id into v_host from public.memberships m join public.organizations o on o.id = m.org_id and o.active
   where m.org_id = p_org and m.level = 'host' and m.active limit 1;
  if v_host is null then raise exception 'Firma hat keinen aktiven Host'; end if;
  perform pg_advisory_xact_lock(hashtext('demo_seed:' || p_org::text));

  -- Schreiben mit den Rechten des Hosts (Prüfungen, Nummern, Siegel und Audit-Trail wie in der App), Name „Demo-Daten“
  perform set_config('request.jwt.claims', jsonb_build_object('role', 'service_role', 'sub', v_host)::text, true);
  -- ältere PostgREST-Versionen setzen zusätzlich einzelne Werte – dann auch diese überschreiben
  if coalesce(v_sub, '') <> '' then perform set_config('request.jwt.claim.sub', v_host::text, true); end if;
  if coalesce(v_role, '') <> '' then perform set_config('request.jwt.claim.role', 'service_role', true); end if;
  perform set_config('allican.setup_org', p_org::text, true);
  perform set_config('allican.actor', v_by, true);
  v_today := public.org_today(p_org);
  v_year := extract(year from v_today)::int;
  select item_key into v_cat_q from public.picklist_items where org_id = p_org and list_key = 'qualiKategorien' and active order by sort_order, item_key limit 1;
  select item_key into v_cat_r from public.picklist_items where org_id = p_org and list_key = 'risikoKategorien' and active order by sort_order, item_key limit 1;
  select code into v_grp from public.product_groups where org_id = p_org and active order by code limit 1;
  select * into v_loc from public.storage_locations where org_id = p_org and active and test_prefix <> '' order by code limit 1;

  -- ---------- Struktur: Organigramm und Prozesslandkarte ----------
  if not exists (select 1 from public.org_units where org_id = p_org) and not exists (select 1 from public.map_processes where org_id = p_org) then
    insert into public.org_units (org_id, name, short, created_by) values (p_org, 'Geschäftsführung', 'GF', v_by) returning id into u_gf;
    insert into public.org_units (org_id, name, short, parent_id, dept_code, created_by)
      values (p_org, 'Qualitätssicherung', 'QS', u_gf, (select code from public.departments where org_id = p_org and code = 'QS'), v_by) returning id into u_qs;
    insert into public.org_units (org_id, name, short, parent_id, created_by) values (p_org, 'Produktion', 'PR', u_gf, v_by) returning id into u_pr;
    insert into public.org_units (org_id, name, short, parent_id, created_by) values (p_org, 'Einkauf & Logistik', 'EL', u_gf, v_by) returning id into u_lo;
    insert into public.org_roles (org_id, title, unit_id, holder, created_by) values (p_org, 'Geschäftsführung', u_gf, 'G. Muster', v_by) returning id into r_gf;
    insert into public.org_roles (org_id, title, unit_id, reports_to, holder, deputy, created_by) values (p_org, 'QM-Leitung', u_qs, r_gf, 'Q. Leitung', 'A. Beispiel', v_by) returning id into r_qm;
    insert into public.org_roles (org_id, title, unit_id, reports_to, holder, created_by) values (p_org, 'Produktionsleitung', u_pr, r_gf, 'P. Leiter', v_by) returning id into r_pl;
    insert into public.org_roles (org_id, title, unit_id, reports_to, holder, created_by) values (p_org, 'Leitung Einkauf & Logistik', u_lo, r_gf, 'E. Kauf', v_by) returning id into r_lo;
    insert into public.org_roles (org_id, title, unit_id, reports_to, staff, created_by) values (p_org, 'Fachkraft für Arbeitssicherheit', u_gf, r_gf, true, v_by);
    insert into public.map_processes (org_id, name, type, sort_order, owner_role_id, created_by) values
      (p_org, 'Unternehmen führen', 'fuehrung', 0, r_gf, v_by),
      (p_org, 'Managementbewertung & Ziele', 'fuehrung', 1, r_qm, v_by),
      (p_org, 'Angebot & Auftrag', 'kern', 0, r_gf, v_by),
      (p_org, 'Fertigen (Stanzen, Biegen, Beschichten)', 'kern', 1, r_pl, v_by),
      (p_org, 'Montieren', 'kern', 2, r_pl, v_by),
      (p_org, 'Prüfen & Versenden', 'kern', 3, r_qm, v_by),
      (p_org, 'Einkaufen & Wareneingang', 'unterstuetzung', 0, r_lo, v_by),
      (p_org, 'Instandhalten & Prüfmittel', 'unterstuetzung', 1, r_pl, v_by),
      (p_org, 'Personal & Schulung', 'unterstuetzung', 2, r_gf, v_by);
    v_out := v_out || jsonb_build_object('struktur', 13);
  end if;
  select id into p_fuehren from public.map_processes where org_id = p_org and type = 'fuehrung' and active order by sort_order limit 1;
  select id into p_fertigen from public.map_processes where org_id = p_org and type = 'kern' and active order by sort_order offset 1 limit 1;
  select id into p_montieren from public.map_processes where org_id = p_org and type = 'kern' and active order by sort_order offset 2 limit 1;
  select id into p_pruefen from public.map_processes where org_id = p_org and type = 'kern' and active order by sort_order offset 3 limit 1;

  -- ---------- Schulungen: Qualifikationen, Mitarbeitende, Nachweise, Termin ----------
  if v_cat_q is not null and not exists (select 1 from public.skills where org_id = p_org) and not exists (select 1 from public.employees where org_id = p_org) then
    insert into public.skills (org_id, name, category, interval_months, teams, description, created_by)
      values (p_org, 'Unterweisung Arbeitssicherheit', v_cat_q, 12, array['*'], 'Jährliche Sicherheitsunterweisung für alle Mitarbeitenden', v_by) returning id into sk1;
    insert into public.skills (org_id, name, category, interval_months, teams, min_qualified, created_by)
      values (p_org, 'Drehmomentschrauber bedienen', v_cat_q, 24, array['Montage'], 2, v_by) returning id into sk2;
    insert into public.skills (org_id, name, category, interval_months, teams, created_by)
      values (p_org, 'Messschieber und Bügelmessschraube', v_cat_q, 0, array['Montage', 'Qualität'], v_by) returning id into sk3;
    e1 := public.employee_save(p_org, jsonb_build_object('id', gen_random_uuid(), 'firstName', 'Max', 'lastName', 'Muster', 'personalNr', '2101', 'team', 'Montage', 'position', 'Vorarbeiter', 'startDate', (v_today - 900)::text), null);
    e2 := public.employee_save(p_org, jsonb_build_object('id', gen_random_uuid(), 'firstName', 'Anna', 'lastName', 'Beispiel', 'personalNr', '2102', 'team', 'Qualität', 'position', 'Prüferin', 'startDate', (v_today - 600)::text), null);
    e3 := public.employee_save(p_org, jsonb_build_object('id', gen_random_uuid(), 'firstName', 'Tom', 'lastName', 'Probe', 'personalNr', '2103', 'team', 'Montage', 'position', 'Monteur', 'startDate', (v_today - 40)::text), null);
    e4 := public.employee_save(p_org, jsonb_build_object('id', gen_random_uuid(), 'firstName', 'Lena', 'lastName', 'Vorlage', 'personalNr', '2104', 'team', 'Stanzerei', 'position', 'Maschinenführerin', 'startDate', (v_today - 1200)::text), null);
    insert into public.training_records (org_id, employee_id, skill_id, status, trained_at, trainer, effective, created_by) values
      (p_org, e1, sk1, 'geschult', v_today - 200, 'Sicherheitsfachkraft', true, v_by),
      (p_org, e2, sk1, 'geschult', v_today - 380, 'Sicherheitsfachkraft', true, v_by),
      (p_org, e4, sk1, 'geschult', v_today - 100, 'Sicherheitsfachkraft', true, v_by),
      (p_org, e1, sk2, 'geschult', v_today - 300, 'P. Leiter', true, v_by),
      (p_org, e2, sk3, 'geschult', v_today - 500, 'Q. Leitung', true, v_by);
    perform public.training_session_plan(p_org, jsonb_build_object('skillId', sk2, 'date', (v_today + 7)::text, 'time', '07:30', 'durationMin', 60,
      'location', 'Montage Linie 2', 'trainer', 'M. Muster', 'participants', jsonb_build_array(e3), 'note', 'Einschulung neuer Mitarbeiter'));
    perform public.training_session_plan(p_org, jsonb_build_object('skillId', sk1, 'date', (v_today + 14)::text, 'time', '13:00', 'durationMin', 45,
      'location', 'Schulungsraum', 'trainer', 'Sicherheitsfachkraft', 'participants', jsonb_build_array(e2, e3), 'note', ''));
    v_out := v_out || jsonb_build_object('schulungen', 3 + 4 + 5 + 2);
  end if;

  -- ---------- Anlagen & Prüfmittel ----------
  if not exists (select 1 from public.assets where org_id = p_org) then
    perform public.asset_create(p_org, jsonb_build_object('id', a_presse, 'kind', 'maschine', 'name', 'Stanzpresse P3', 'location', 'Halle 1 / Stanzerei',
      'checkKind', 'UVV-Prüfung', 'intervalMonths', 12, 'warnDays', 30, 'owner', 'P. Leiter', 'lastCheck', (v_today - 340)::text));
    perform public.asset_create(p_org, jsonb_build_object('id', a_dreh, 'kind', 'maschine', 'name', 'Drehmomentschrauber DS-2', 'location', 'Montage Linie 2',
      'checkKind', 'Wartung', 'intervalMonths', 6, 'warnDays', 14, 'owner', 'M. Muster', 'lastCheck', (v_today - 60)::text));
    perform public.asset_create(p_org, jsonb_build_object('id', a_ms, 'kind', 'pruefmittel', 'name', 'Messschieber 150 mm MS-07', 'location', 'Messraum',
      'checkKind', 'Kalibrierung', 'intervalMonths', 12, 'warnDays', 30, 'blockOnExpiry', true, 'owner', 'A. Beispiel', 'lastCheck', (v_today - 200)::text));
    perform public.asset_create(p_org, jsonb_build_object('id', a_lehre, 'kind', 'pruefmittel', 'name', 'Biegewinkel-Lehre 90° BL-3', 'location', 'Biegestation',
      'checkKind', 'Kalibrierung', 'intervalMonths', 24, 'warnDays', 30, 'blockOnExpiry', true, 'owner', 'A. Beispiel', 'lastCheck', (v_today - 700)::text));
    v_out := v_out || jsonb_build_object('anlagen', 4);
  end if;

  -- ---------- Risiken & Chancen, Managementbewertung ----------
  if v_cat_r is not null and not exists (select 1 from public.risks where org_id = p_org) then
    insert into public.risks (org_id, nr, kind, title, category, process_id, asset_id, impact, likelihood, strategy, owner, review_date, created_by)
      values (p_org, '', 'risiko', 'Ausfall Stanzpresse P3 (Einzelmaschine, kein Ersatz)', v_cat_r, p_fertigen::text, a_presse::text, 4, 3, 'vermindern', 'P. Leiter', v_today + 90, v_by)
      returning id into rk1;
    insert into public.risks (org_id, nr, kind, title, category, impact, likelihood, strategy, owner, review_date, created_by)
      values (p_org, '', 'risiko', 'Lieferverzug Pulverlack (ein Lieferant)', v_cat_r, 3, 3, 'vermindern', 'E. Kauf', v_today + 120, v_by);
    insert into public.risks (org_id, nr, kind, title, category, impact, likelihood, strategy, owner, review_date, created_by)
      values (p_org, '', 'chance', 'Neuer Kunde für Parkbrems-Aktuatoren', v_cat_r, 4, 3, 'nutzen', 'G. Muster', v_today + 180, v_by);
    insert into public.risk_measures (org_id, risk_id, title, owner, due, created_by)
      values (p_org, rk1, 'Ersatzteilpaket Stempel/Matrize für P3 bevorraten', 'P. Leiter', v_today + 30, v_by);
    insert into public.management_reviews (org_id, nr, year, period_from, period_to, created_by)
      values (p_org, '', v_year, make_date(v_year, 1, 1), make_date(v_year, 12, 31), v_by) returning id into mb;
    insert into public.review_decisions (org_id, review_id, kind, text, owner, due, created_by)
      values (p_org, mb, 'verbesserung', 'Zweitlieferanten für Pulverlack freigeben', 'E. Kauf', v_today + 90, v_by);
    v_out := v_out || jsonb_build_object('risiken', 6);
  end if;

  -- ---------- Fehlermeldungen, Analysen, 8D, Maßnahmen ----------
  if not exists (select 1 from public.defects where org_id = p_org) then
    insert into public.defects (org_id, article, batch, error_type, location, blocked, qty, description, origin, created_by)
      values (p_org, 'Getriebegehäuse GH-300', 'Auftrag 4500123', 'Oberflächenfehler (Kratzer)', 'Montage', true, 24,
              'Längskratzer auf der Sichtfläche, tritt nach dem Ablegen auf dem Montagetisch auf. 24 Stück gesperrt.', 'intern', v_by) returning id into d1;
    insert into public.defects (org_id, article, batch, error_type, location, blocked, qty, description, origin, delivery_date, created_by)
      values (p_org, 'Stanzteil Motorhalter MH-1', 'Lieferschein LS-8812', 'Maßabweichung', 'Endkontrolle', true, 1200,
              'Lochabstand 42,00 ±0,10 mm – gemessen 42,18 mm an 6 von 20 Teilen. Kunde meldet Montageproblem.', 'reklamation', v_today - 9, v_by) returning id into d2;
    insert into public.defects (org_id, article, error_type, location, qty, description, created_by)
      values (p_org, 'Hitzeschutzblech HB-80', 'Gratbildung', 'Stanzerei', 6, 'Grat an der Schnittkante nach Werkzeugwechsel.', v_by) returning id into d3;
    insert into public.defects (org_id, article, error_type, location, qty, description, created_by)
      values (p_org, 'Querlenker QL-40', 'Beschichtungsfehler', 'Beschichtung', 3, 'Farbtonabweichung RAL 7016 zwischen zwei Pulverchargen.', v_by) returning id into d4;
    -- Meldung 1: Ursachenanalyse, kurzer Weg mit offener Maßnahme
    an1 := (public.analysis_start(d1)).id;
    update public.analyses set whys = '["Kratzer entstehen beim Ablegen", "Auflage aus Stahl ohne Schutz", "Tisch nach Umbau nicht angepasst", "Änderung ohne Prüfung der Auswirkungen", ""]',
           root_cause = 'Montagetisch nach Umbau ohne Kunststoffauflage – Änderungsverfahren prüft Auswirkungen auf Oberflächen nicht'
     where id = an1;
    insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due, created_by)
      values (p_org, 'analysis', an1::text, 'Analyse', 'POM-Auflage auf Montagetisch Linie 2 montieren', 'M. Muster', v_today + 7, v_by);
    insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due, created_by)
      values (p_org, 'analysis', an1::text, 'Analyse', 'Änderungs-Checkliste um Punkt „Oberflächen“ ergänzen', 'Q. Leitung', v_today + 21, v_by) returning id into m1;
    perform public.analysis_close_short(an1);
    -- Meldung 2: Reklamation mit 8D-Report in Arbeit
    an2 := (public.analysis_start(d2)).id;
    update public.analyses set root_cause = 'Führungsstift im Folgeverbundwerkzeug verschlissen' where id = an2;
    rp2 := (public.report_create(an2, jsonb_build_object('title', 'Lochabstand Motorhalter MH-1', 'supplier', 'Eigenfertigung', 'sponsor', 'Geschäftsführung',
      'start_date', (v_today - 8)::text, 'd1_leader', 'Q. Leitung', 'd1_team', 'A. Beispiel, L. Vorlage, P. Leiter', 'd1_partner', 'Muster Kunde AG (Einkauf)',
      'd2_problem', 'Lochabstand 42,18 mm statt 42,00 ±0,10 mm an 6 von 20 Teilen; Kunde kann Motorhalter nicht verschrauben.',
      'd3_containment', '1200 Teile gesperrt, 100 %-Sortierung mit Lehre, Ersatzlieferung aus Lagerbestand.', 'd6_date', '', 'd8_date', '',
      'is_not', jsonb_build_object('was', jsonb_build_object('is', 'Lochabstand zu groß an MH-1', 'not', 'Andere Maße unauffällig', 'diff', 'nur Folgeverbundwerkzeug WZ-14', 'change', 'Werkzeugwechsel KW 46')),
      'effort', '[]'::jsonb, 'decision', jsonb_build_object('goal', ''), 'd7_checks', '{}'::jsonb))).id;
    insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due, created_by)
      values (p_org, '8d', rp2::text, 'D5', 'Führungsstift tauschen und Standzeit im Wartungsplan festlegen', 'P. Leiter', v_today + 5, v_by);
    insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due, done_at, created_by)
      values (p_org, '8d', rp2::text, 'D7', 'Prüfanweisung Lochbild um Lehrenprüfung je 500 Teile ergänzen', 'A. Beispiel', v_today - 6, now() - interval '5 days', v_by);
    -- Meldung 3: direkt abgeschlossen (Einzelfall)
    perform public.defect_close_direct(d3, 'Nachgearbeitet', 'Einzelfall nach Werkzeugwechsel, Grat entfernt und Teile geprüft');
    v_out := v_out || jsonb_build_object('fehler', 4, 'massnahmen', 4);
  end if;

  -- ---------- Shopfloor: Punkte und laufendes Meeting ----------
  if not exists (select 1 from public.sfm_points where org_id = p_org) and not exists (select 1 from public.sfm_meetings where org_id = p_org) then
    insert into public.sfm_meetings (org_id, nr) values (p_org, '') returning id into mt;
    insert into public.sfm_points (org_id, cat, prio, area, title, description, sofort, sofort_owner, sofort_due, meetings, created_by)
      values (p_org, 'Q', 'A', 'Stanzerei', 'Stanzpresse P3: Stempelbruch – 2× diese Woche', 'Stempel bricht beim Klemmclip nach ca. 8000 Hüben.',
              'Ersatzstempel einbauen, Hubzahl protokollieren', 'L. Vorlage', v_today + 1, array[mt], v_by);
    insert into public.sfm_points (org_id, cat, prio, area, title, sofort, sofort_owner, sofort_due, sofort_done, created_by)
      values (p_org, 'S', 'A', 'Zuschnitt', 'Späne am Boden bei Säge 2 – Rutschgefahr', 'Bereich reinigen, Späneschutz prüfen', 'M. Muster', v_today, true, v_by);
    insert into public.sfm_points (org_id, cat, prio, area, title, created_by)
      values (p_org, 'L', 'B', 'Logistik', 'Kantenschutz für Langgut knapp – reicht noch 2 Tage', v_by);
    v_out := v_out || jsonb_build_object('shopfloor', 4);
  end if;

  -- ---------- Fehlerbild-Katalog ----------
  if not exists (select 1 from public.fault_catalog where org_id = p_org) then
    insert into public.fault_catalog (org_id, product_group, name, aliases, error_type, created_by) values
      (p_org, '*', 'Kratzer auf Sichtfläche', array['Kratzer', 'Riefen'], 'Oberflächenfehler (Kratzer)', v_by),
      (p_org, '*', 'Grat an Schnittkante', array['Grat', 'Stanzgrat'], 'Gratbildung', v_by),
      (p_org, '*', 'Lochabstand außerhalb Toleranz', array['Lochbild falsch'], 'Maßabweichung', v_by),
      (p_org, '*', 'Farbtonabweichung Beschichtung', array['Farbton'], 'Beschichtungsfehler', v_by);
    v_out := v_out || jsonb_build_object('fehlerbilder', 4);
  end if;

  -- ---------- Prüfen & Messen: Startwerte (aus der App), Prüfaufträge, Maßprotokoll ----------
  if jsonb_typeof(p_extra->'rules') = 'array' and not exists (select 1 from public.routing_rules where org_id = p_org) then
    perform public.pruef_init(p_org, p_extra->'rules', coalesce(p_extra->'norms', '[]'));
  end if;
  if v_loc.id is not null and not exists (select 1 from public.inspection_orders where org_id = p_org)
     and exists (select 1 from public.routing_rules where org_id = p_org and cat = 'A') then
    insert into public.inspection_orders (org_id, cat, order_no, article_no, article, supplier, qty, lagerort)
      values (p_org, 'A', '4500231', '200512', 'Motorhalter MH-1 (Rohteil)', 'Stahlhandel Nord GmbH', 2000, v_loc.code) returning id into o1;
    insert into public.inspection_orders (org_id, cat, order_no, article, supplier, qty, lagerort)
      values (p_org, 'A', '4500240', 'Hitzeschutzblech HB-80 (Zukaufteil)', 'Blechbearbeitung Süd KG', 500, v_loc.code) returning id into o2;
    begin
      perform public.order_advance(o2, 'buchen', jsonb_build_object('place', (select v_loc.test_prefix || r.suffix from public.routing_rules r where r.org_id = p_org and r.cat = 'A')));
    exception when others then null;   -- Prüfregel ohne festen Platz: Auftrag bleibt „Bestellt“
    end;
    insert into public.protocols (org_id, order_id, art_bez, art_nr, datum, general_tol)
      values (p_org, o1, 'Motorhalter MH-1', '200512', v_today, 'ISO 2768-m') returning id into pr1;
    update public.inspection_orders set protocol_id = pr1 where id = o1;
    insert into public.protocol_rows (org_id, protocol_id, nr, feature, nominal, plus, minus, tol_source, confirmed) values
      (p_org, pr1, 1, 'Gesamtlänge', 80, 0.3, -0.3, 'norm', true),
      (p_org, pr1, 2, 'Lochabstand', 42, 0.1, -0.1, 'zeichnung', true),
      (p_org, pr1, 3, 'Blechdicke', 2, 0.05, -0.05, 'zeichnung', true);
    v_out := v_out || jsonb_build_object('pruefen', 6);
  end if;

  -- ---------- Prüfkarten: Arbeitsplätze und Prüfmittel ----------
  if not exists (select 1 from public.workplaces where org_id = p_org) and not exists (select 1 from public.pk_gauges where org_id = p_org) then
    insert into public.workplaces (org_id, team, name, created_by) values
      (p_org, 'Stanzerei', 'Stanzpresse P3', v_by), (p_org, 'Stanzerei', 'Biegestation', v_by), (p_org, 'Montage', 'Montage Linie 2', v_by);
    insert into public.pk_gauges (org_id, gauge_key, name, icon, resolution_mm, art, created_by) values
      (p_org, 'pm-messschieber', 'Messschieber', 'ruler', 0.01, 'mess', v_by),
      (p_org, 'pm-winkel', 'Biegewinkel-Lehre', 'triangle', null, 'attr', v_by),
      (p_org, 'pm-sicht', 'Sichtprüfung', 'eye', null, 'attr', v_by);
    v_out := v_out || jsonb_build_object('pruefkarten', 6);
  end if;

  -- ---------- FMEA ----------
  if not exists (select 1 from public.fmea_projects where org_id = p_org) then
    insert into public.fmea_projects (org_id, name, customer, created_by) values (p_org, 'Motorhalter MH-1', 'Muster Kunde AG', v_by) returning id into fp;
    insert into public.fmea_docs (org_id, project_id, type, title, team, created_by)
      values (p_org, fp, 'pfmea', 'Prozess-FMEA Motorhalter MH-1 (Stanzen, Biegen)',
              '[{"id":"t1","name":"Q. Leitung","fn":"QM","role":"moderator"},{"id":"t2","name":"P. Leiter","fn":"Produktion","role":"experte"},{"id":"t3","name":"L. Vorlage","fn":"Stanzerei","role":"experte"}]', v_by)
      returning id into fd;
    insert into public.fmea_rows (org_id, doc_id, step, failure_mode, effect, cause, prevention, controls, b, a, e, created_by) values
      (p_org, fd, 'Stanzen Lochbild', 'Lochabstand außerhalb Toleranz', 'Motorhalter beim Kunden nicht montierbar', 'Führungsstift verschlissen',
       'Standzeit Führungsstift im Wartungsplan', 'Erstteil- und Stichprobenprüfung mit Lehre', 8, 4, 4, v_by),
      (p_org, fd, 'Stanzen Kontur', 'Grat an Schnittkante', 'Verletzungsgefahr bei der Montage', 'Schneidspalt zu groß',
       'Schneidspalt bei Werkzeugwechsel einstellen', 'Sichtprüfung je Behälter', 6, 3, 5, v_by),
      (p_org, fd, 'Biegen', 'Biegewinkel außerhalb 90° ±1°', 'Anschraubfläche liegt nicht plan', 'Rückfederung je Coil unterschiedlich',
       'Coil-Wechsel mit Erstteilprüfung', 'Biegewinkel-Lehre je 500 Teile', 7, 3, 3, v_by);
    v_out := v_out || jsonb_build_object('fmea', 5);
  end if;

  -- ---------- Pareto: Liefermengen der Produktgruppe ----------
  if v_grp is not null and not exists (select 1 from public.deliveries where org_id = p_org) then
    perform public.deliveries_import(p_org, jsonb_build_array(
      jsonb_build_object('year', v_year, 'q', 1, 'aufnr', 'K-1001', 'qty', 1200, 'artnr', '200512', 'group', v_grp),
      jsonb_build_object('year', v_year, 'q', 2, 'aufnr', 'K-1002', 'qty', 1500, 'artnr', '200512', 'group', v_grp),
      jsonb_build_object('year', v_year, 'q', 3, 'aufnr', 'K-1003', 'qty', 1350, 'artnr', '200512', 'group', v_grp)), false);
    v_out := v_out || jsonb_build_object('pareto', 3);
  end if;

  -- ---------- Audits: geplant, in Durchführung mit Feststellung, Termine ----------
  if not exists (select 1 from public.audits where org_id = p_org) then
    insert into public.audits (org_id, kind, title, audit_date, lead, process_id, process, questions, created_by)
      values (p_org, 'prozess', 'Prozessaudit Stanzerei', v_today - 3, 'Q. Leitung', p_fertigen,
              coalesce((select name from public.map_processes where id = p_fertigen), ''),
              '[{"id":"q1","ref":"P1","text":"Sind die Arbeitsanweisungen am Arbeitsplatz aktuell und verstanden?"},{"id":"q2","ref":"P2","text":"Werden Prüfmittel überwacht und sind sie gekennzeichnet?"},{"id":"q3","ref":"P3","text":"Werden Werkzeugwechsel mit Erstteilprüfung freigegeben?"}]', v_by)
      returning id into au1;
    insert into public.audit_answers (org_id, audit_id, qid, rating, evidence) values (p_org, au1, 'q1', 'ok', 'AA Stanzerei Rev. 2 am Platz, Mitarbeiterin erklärt Ablauf');
    insert into public.audit_answers (org_id, audit_id, qid, rating, evidence) values (p_org, au1, 'q2', 'neben', 'Messschieber MS-11 ohne Kalibriermarke');
    insert into public.audit_findings (org_id, audit_id, qid, ref, kind, text) values (p_org, au1, 'q2', 'P2', 'neben', 'Messschieber MS-11 ohne Kalibriermarke im Einsatz')
      returning id, nr into f1, f1_nr;
    insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due, created_by)
      values (p_org, 'audit', au1::text, 'Audit', f1_nr || ': Messschieber MS-11 kalibrieren und Prüfmittel-Liste abgleichen', 'A. Beispiel', v_today + 14, v_by) returning id into m1;
    update public.audit_findings set measure = 'Messschieber MS-11 kalibrieren und Prüfmittel-Liste abgleichen', owner = 'A. Beispiel', due = v_today + 14, measure_id = m1::text where id = f1;
    insert into public.audits (org_id, kind, title, audit_date, lead, scope, questions, created_by)
      values (p_org, 'system', 'Systemaudit Unterstützung (ISO 9001, Kap. 7)', v_today + 30, 'Q. Leitung', 'Ressourcen, Kompetenz, Dokumentation',
              '[{"id":"q1","ref":"7.2","text":"Ist die Kompetenz für qualitätsrelevante Tätigkeiten festgelegt und nachgewiesen?"},{"id":"q2","ref":"7.5","text":"Ist dokumentierte Information gelenkt?"}]', v_by)
      returning id into au2;
    insert into public.audit_events (org_id, type, title, event_date, owner, created_by)
      values (p_org, 'ueberwachung', 'Überwachungsaudit ISO 9001 (Zertifizierer)', v_today + 75, 'Q. Leitung', v_by);
    insert into public.audit_events (org_id, type, title, event_date, owner, created_by)
      values (p_org, 'managementreview', 'Managementbewertung ' || v_year, make_date(v_year, 12, 15), 'G. Muster', v_by);
    v_out := v_out || jsonb_build_object('audits', 7);
  end if;

  -- ---------- Projekte ----------
  if not exists (select 1 from public.projects where org_id = p_org) then
    insert into public.projects (org_id, cls, type, title, reason, goal, kpis, sponsor, lead, team, start_date, end_date, budget, created_by)
      values (p_org, 'B', 'prozess', 'Rüstzeit Stanzpresse P3 halbieren (SMED)', 'Viele Kleinserien, Rüsten dauert 90 min.', 'Rüstzeit ≤ 45 min',
              'Rüstzeit je Wechsel, OEE', 'G. Muster', 'P. Leiter', 'L. Vorlage, M. Muster', v_today - 20, v_today + 70, 15000, v_by) returning id into pj1;
    insert into public.project_milestones (org_id, project_id, name, due, gate) values (p_org, pj1, 'Ist-Analyse abgeschlossen', v_today + 10, 1) returning id into ms1;
    insert into public.project_tasks (org_id, project_id, title, owner, start_date, end_date, milestone_id)
      values (p_org, pj1, 'Rüstvorgang filmen und auswerten', 'L. Vorlage', v_today - 20, v_today + 5, ms1) returning id into t1;
    insert into public.project_tasks (org_id, project_id, title, owner, start_date, end_date, depends_on)
      values (p_org, pj1, 'Schnellspanner für Werkzeugaufnahme beschaffen', 'E. Kauf', v_today + 5, v_today + 35, jsonb_build_array(t1));
    insert into public.projects (org_id, cls, type, title, customer, product, reason, goal, sponsor, lead, start_date, end_date, fmea_project_id, created_by)
      values (p_org, 'A', 'produkt', 'Neuer Parkbrems-Aktuator EPB-200', 'Muster Kunde AG', 'Parkbrems-Aktuator', 'Anfrage des Kunden für Plattform 2028',
              'Serienreife mit 15 % weniger Herstellkosten', 'G. Muster', 'P. Leiter', v_today, v_today + 365,
              (select id from public.fmea_projects where org_id = p_org order by created_at limit 1), v_by) returning id into pj2;
    insert into public.project_reqs (org_id, project_id, cat, kind, text, value) values
      (p_org, pj2, 'Funktion', 'muss', 'Haltekraft der Parkbremse', '≥ 18 kN'),
      (p_org, pj2, 'Lebensdauer', 'muss', 'Zyklenfestigkeit', '≥ 100 000 Zyklen'),
      (p_org, pj2, 'Akustik', 'soll', 'Geräusch beim Spannen', '≤ 55 dB(A)');
    v_out := v_out || jsonb_build_object('projekte', 9);
  end if;

  -- ---------- Dokumente: gültige VA und QH (Selbstfreigabe der Demo), AA im Entwurf ----------
  if not exists (select 1 from public.documents where org_id = p_org) then
    for x in select * from jsonb_array_elements(jsonb_build_array(
        jsonb_build_object('kind', 'QH', 'title', 'Qualitätspolitik', 'purpose', 'Grundsätze und Qualitätsziele der Muster Fertigung GmbH',
          'scope', 'Alle Standorte und Mitarbeitenden', 'body', 'Wir liefern fehlerfreie Teile termingerecht. Fehler werden analysiert und dauerhaft abgestellt.', 'release', true),
        jsonb_build_object('kind', 'VA', 'title', 'Lenkung von Dokumenten', 'purpose', 'Regelt Erstellung, Prüfung, Freigabe und Verteilung dokumentierter Information',
          'scope', 'Alle QM-Dokumente', 'body', 'Dokumente werden im Werkzeug Dokumentenlenkung erstellt, von einer zweiten Person geprüft und freigegeben.', 'release', true),
        jsonb_build_object('kind', 'AA', 'title', 'Erstmuster prüfen und freigeben', 'purpose', 'Ablauf der Erstmusterprüfung nach Werkzeugwechsel',
          'scope', 'Stanzerei, Biegestation', 'body', '', 'release', false))) loop
      insert into public.documents (org_id, nr, kind, title, mode, owner, review_months, created_by)
        values (p_org, '', x->>'kind', x->>'title', 'text', 'Q. Leitung', 12, v_by) returning id into doc;
      insert into public.document_revisions (org_id, document_id, rev, purpose, scope, body, created_by)
        values (p_org, doc, 1, x->>'purpose', x->>'scope', x->>'body', v_by) returning id into v_rev;
      if (x->>'release')::boolean then
        perform public.dok_submit(doc);
        perform public.dok_approve(doc, (
          select '{"nr":' || to_json(d.nr)::text || ',"kind":' || to_json(d.kind)::text || ',"title":' || to_json(d.title)::text || ',"rev":' || r.rev
              || ',"purpose":' || to_json(r.purpose)::text || ',"scope":' || to_json(r.scope)::text || ',"steps":[],"body":' || to_json(r.body)::text
              || ',"related":' || to_json(r.related)::text || ',"flow":null,"extVersion":' || to_json(r.ext_version)::text || ',"file":null,"changeReason":'
              || to_json(r.change_reason)::text || ',"createdBy":' || to_json(r.created_by)::text || '}'
            from public.documents d join public.document_revisions r on r.id = v_rev where d.id = doc), true);
      end if;
    end loop;
    v_out := v_out || jsonb_build_object('dokumente', 3);
  end if;

  update public.org_settings set demo_data = true, updated_by = v_by where org_id = p_org and not demo_data;
  perform set_config('allican.setup_org', '', true);
  perform set_config('allican.actor', '', true);
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  if coalesce(v_sub, '') <> '' then perform set_config('request.jwt.claim.sub', v_sub, true); end if;
  if coalesce(v_role, '') <> '' then perform set_config('request.jwt.claim.role', v_role, true); end if;
  return v_out || jsonb_build_object('skipped', v_out = '{}'::jsonb);
end $$;

do $$ begin
  revoke all on function public.demo_seed_content(uuid, jsonb) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.demo_seed_content(uuid, jsonb) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on function public.demo_seed_content(uuid, jsonb) from authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function public.demo_seed_content(uuid, jsonb) to service_role; end if;
end $$;

-- =====================================================================================================
-- 4. Korrektur aus dem Gesamttest: Supabase (Erweiterung pg_safeupdate) lehnt über die API jedes DELETE/UPDATE ohne
--    WHERE ab – auch auf temporären Tabellen in RPCs. template_apply (Branchen-Vorlage, org_setup) leert seine
--    Hilfstabelle deshalb mit „where true“. Sonst unverändert gegenüber 20261127110000_stammdaten_cloud.sql.
-- =====================================================================================================

create or replace function public.template_apply(p_org uuid, p_industry text, p_lists jsonb, p_shifts jsonb, p_by_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_key text; v_items jsonb; v_missing text; v_n int := 0; v_out jsonb := '{}';
begin
  if not public.can_approve(p_org) then raise exception 'Branchen-Vorlagen übernehmen dürfen Host, Administrator und QM-Leitung'; end if;
  -- p_industry null = Branche unverändert lassen (KI-Vorschlag aus Paket 4b: nur neue Einträge)
  if p_industry is not null and p_industry not in ('metall', 'kunststoff', 'lebensmittel') then raise exception 'Unbekannte Branche %', p_industry; end if;
  if p_lists is null or jsonb_typeof(p_lists) <> 'object' then raise exception 'Listen als Objekt je Liste angeben'; end if;
  perform pg_advisory_xact_lock(hashtext('template_apply:' || p_org::text));
  create temp table if not exists tpl_new (list_key text, item_key text, label text, active boolean, flags text[], pos int) on commit drop;
  delete from tpl_new where true;   -- Supabase (pg_safeupdate) lehnt DELETE ohne WHERE über die API ab
  for v_key, v_items in select * from jsonb_each(p_lists) loop
    if v_key in ('eskalation', 'anforderungen') then raise exception 'Liste % gehört nicht zu den Branchen-Vorlagen', v_key; end if;
    if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then raise exception 'Liste % ohne Einträge', v_key; end if;
    insert into tpl_new select v_key, e.value->>'id', btrim(e.value->>'label'), coalesce((e.value->>'active')::boolean, true),
           coalesce(array(select jsonb_array_elements_text(coalesce(e.value->'flags', '[]'))), '{}'), (e.ordinality::int - 1) * 10
      from jsonb_array_elements(v_items) with ordinality e;
    select string_agg(x.label, ', ') into v_missing from public.picklist_items x
     where x.org_id = p_org and x.list_key = v_key and not exists (select 1 from tpl_new n where n.list_key = v_key and n.item_key = x.item_key);
    if v_missing is not null then raise exception 'Liste %: Einträge werden nicht gelöscht, nur deaktiviert (fehlt: %)', v_key, v_missing; end if;
    v_out := v_out || jsonb_build_object(v_key, jsonb_array_length(v_items));
  end loop;
  -- 1) Sammelposten abgeben, wo er wandert
  update public.picklist_items x set flags = array_remove(x.flags, 'rest'), updated_by = p_by_name
    from tpl_new n where x.org_id = p_org and x.list_key = n.list_key and x.item_key = n.item_key and 'rest' = any(x.flags) and not ('rest' = any(n.flags));
  -- 2) anlegen bzw. aktiv halten / aktivieren
  insert into public.picklist_items as x (org_id, list_key, item_key, label, sort_order, active, flags, created_by, updated_by)
  select p_org, n.list_key, n.item_key, n.label, n.pos, true, n.flags, p_by_name, p_by_name from tpl_new n where n.active
  on conflict (org_id, list_key, item_key) do update set label = excluded.label, sort_order = excluded.sort_order, active = true, flags = excluded.flags, updated_by = excluded.updated_by
    where (x.label, x.sort_order, x.active, x.flags) is distinct from (excluded.label, excluded.sort_order, true, excluded.flags);
  -- 3) deaktivieren (bestehende) bzw. inaktiv anlegen
  insert into public.picklist_items as x (org_id, list_key, item_key, label, sort_order, active, flags, created_by, updated_by)
  select p_org, n.list_key, n.item_key, n.label, n.pos, false, n.flags, p_by_name, p_by_name from tpl_new n where not n.active
  on conflict (org_id, list_key, item_key) do update set label = excluded.label, sort_order = excluded.sort_order, active = false, flags = excluded.flags, updated_by = excluded.updated_by
    where (x.label, x.sort_order, x.active, x.flags) is distinct from (excluded.label, excluded.sort_order, false, excluded.flags);
  if exists (select 1 from tpl_new where list_key = 'fehlerarten')
     and (select count(*) from public.picklist_items where org_id = p_org and list_key = 'fehlerarten' and active and 'rest' = any(flags)) <> 1 then
    raise exception 'Fehlerarten: genau ein aktiver Eintrag muss der Sammelposten sein';
  end if;
  if p_shifts is not null then v_n := public.shifts_save(p_org, p_shifts, p_by_name); end if;
  if p_industry is not null then
    insert into public.org_settings as o (org_id, erp_name, industry, updated_by) values (p_org, '', p_industry, p_by_name)
    on conflict (org_id) do update set industry = excluded.industry, updated_by = excluded.updated_by where o.industry is distinct from excluded.industry;
  end if;
  return jsonb_build_object('lists', v_out, 'shifts', v_n, 'industry', p_industry);
end $$;


-- =====================================================================================================
-- 3. Löschschutz-Abschluss (Ergebnis des RLS-Gesamttests): jede Tabelle der Firmen-Daten hat einen Lösch- und
--    Leer-Schutz am Server, und keine App-Rolle hat DELETE/TRUNCATE – auch nicht auf Sichten.
-- =====================================================================================================
do $$
declare t record;
begin
  for t in
    select c.oid, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and c.relname not like 't\_%'
       and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped)
  loop
    if not exists (select 1 from pg_trigger g where g.tgrelid = t.oid and not g.tgisinternal and (g.tgtype & 8) = 8 and (g.tgtype & 1) = 1) then
      execute format('create trigger zz_no_delete before delete on public.%I for each row execute function public.no_delete()', t.relname);
    end if;
    if not exists (select 1 from pg_trigger g where g.tgrelid = t.oid and not g.tgisinternal and (g.tgtype & 32) = 32) then
      execute format('create trigger zz_no_truncate before truncate on public.%I for each statement execute function public.no_truncate()', t.relname);
    end if;
  end loop;
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'v', 'm') loop
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke delete, truncate on public.%I from anon', t.relname); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke delete, truncate on public.%I from authenticated', t.relname); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('revoke delete, truncate on public.%I from service_role', t.relname); end if;
  end loop;
end $$;
