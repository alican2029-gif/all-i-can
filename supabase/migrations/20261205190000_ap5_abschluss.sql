-- =====================================================================================================
-- ALL I CAN · Abschluss AP 5 (5g): Demo-Daten Lesebestätigung, Bildanleitung, Schichtübergabe · Supabase / PostgreSQL 15+
-- Läuft nach schichtuebergabe (AP 5e). Wiederholbar.
--   · demo_seed_ap5(org): ergänzt die Demo-Firma der fiktiven Muster Fertigung GmbH um AP 5 – nur durch den Betreiber,
--     je Teil nur, solange die Firma dort keine Daten hat (erneuter Aufruf ergänzt, ändert nichts Vorhandenes):
--       Unterweisung zweier Mitarbeitender ohne Konto zur gültigen VA (dok_confirm_read_for),
--       eine freigegebene Bildanleitung „Stanzpresse P3 rüsten“ (Inhaltsart anleitung, Piktogramme, Gefahr-Schritt, ohne Fotos)
--       und Schichtübergaben der beiden letzten Schichten (übernommen mit offenem Punkt, wartet auf Übernahme, Bereich allein
--       übernommen mit geschlossenem Sicherheitspunkt).
--     Geschrieben wird wie in demo_seed_content mit den Rechten des Hosts über dieselben Tabellen, Prüfungen und RPCs wie in der App;
--     Name in Datensätzen und Audit-Trail „Demo-Daten“. Vergangene Schichten legt die Funktion selbst an (die RPCs kennen nur „jetzt“).
--   · Die Betreiber-Route ruft die Funktion nach demo_seed_suppliers auf.
-- =====================================================================================================

-- Text eines JSON-Felds wie JSON.stringify in der App (kompakt, für den Siegel-Text der Bildanleitung)
create or replace function public.demo_json_str_array(a text[]) returns text language sql immutable as $$
  select '[' || coalesce((select string_agg(to_json(x)::text, ',' order by o) from unnest(a) with ordinality u(x, o)), '') || ']'
$$;

create or replace function public.demo_seed_ap5(p_org uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_by constant text := 'Demo-Daten';
  v_host uuid; v_today date; v_out jsonb := '{}'; v_p text;
  v_claims text := current_setting('request.jwt.claims', true);
  v_sub text := current_setting('request.jwt.claim.sub', true);
  v_role text := current_setting('request.jwt.claim.role', true);
  doc uuid; v_rev uuid; v_emps uuid[]; n int; wp_p3 uuid; wp_m2 uuid; v_area text; v_area_label text;
  s0 record; s1 record; s2 record; h uuid; i uuid;
  v_guide jsonb; v_steps jsonb; v_part text;
begin
  if not public.is_operator() then raise exception 'Demo-Daten spielt nur der Betreiber ein' using errcode = '42501'; end if;
  if not exists (select 1 from public.org_settings where org_id = p_org and setup_at is not null) then raise exception 'Firma zuerst einrichten (org_setup)'; end if;
  select m.user_id into v_host from public.memberships m join public.organizations o on o.id = m.org_id and o.active
   where m.org_id = p_org and m.level = 'host' and m.active limit 1;
  if v_host is null then raise exception 'Firma hat keinen aktiven Host'; end if;
  perform pg_advisory_xact_lock(hashtext('demo_seed:' || p_org::text));

  perform set_config('request.jwt.claims', jsonb_build_object('role', 'service_role', 'sub', v_host)::text, true);
  if coalesce(v_sub, '') <> '' then perform set_config('request.jwt.claim.sub', v_host::text, true); end if;
  if coalesce(v_role, '') <> '' then perform set_config('request.jwt.claim.role', 'service_role', true); end if;
  perform set_config('allican.setup_org', p_org::text, true);
  perform set_config('allican.actor', v_by, true);
  v_today := public.org_today(p_org);

  -- ---------- 5b: Unterweisung von Mitarbeitenden ohne Konto ----------
  if not exists (select 1 from public.document_reads where org_id = p_org and method = 'unterwiesen') then
    select d.id into doc from public.documents d join public.document_revisions r on r.document_id = d.id and r.status = 'gueltig'
     where d.org_id = p_org and d.active and d.kind = 'VA' order by d.created_at limit 1;
    select array_agg(e.id order by e.personal_nr) into v_emps from public.employees e
     where e.org_id = p_org and e.active and e.team in ('Montage', 'Stanzerei') and doc is not null and public.dok_employee_in_audience(doc, e.id);
    if doc is not null and cardinality(v_emps) > 0 then
      n := public.dok_confirm_read_for(doc, v_emps[1:2], 'Unterweisung im Team-Meeting am Board, Fragen beantwortet');
      if n > 0 then v_out := v_out || jsonb_build_object('unterweisung', n); end if;
    end if;
  end if;

  -- ---------- 5c: freigegebene Bildanleitung am Arbeitsplatz ----------
  select id into wp_p3 from public.workplaces where org_id = p_org and active and name = 'Stanzpresse P3';
  select id into wp_m2 from public.workplaces where org_id = p_org and active and name = 'Montage Linie 2';
  if wp_p3 is not null and not exists (select 1 from public.documents where org_id = p_org and mode = 'anleitung') then
    v_steps := jsonb_build_array(
      jsonb_build_object('id', 'demo-s1', 'title', 'Presse stillsetzen und sichern', 'hint', 'Hauptschalter aus, Schloss anbringen', 'level', 'gefahr', 'pictos', jsonb_build_array('strom', 'verboten'), 'confirm', true),
      jsonb_build_object('id', 'demo-s2', 'title', 'Oberwerkzeug lösen', 'hint', 'Quetschgefahr zwischen Stempel und Matrize', 'level', 'achtung', 'pictos', jsonb_build_array('handschuhe', 'quetsch'), 'confirm', false),
      jsonb_build_object('id', 'demo-s3', 'title', 'Neues Werkzeug einsetzen', 'hint', 'Spannpratzen über Kreuz anziehen', 'level', 'info', 'pictos', jsonb_build_array('werkzeug', 'drehmoment'), 'confirm', false),
      jsonb_build_object('id', 'demo-s4', 'title', 'Erstteil messen', 'hint', 'Lochabstand 42,0 ± 0,1 mm', 'level', 'info', 'pictos', jsonb_build_array('messen'), 'confirm', true),
      jsonb_build_object('id', 'demo-s5', 'title', 'Erstteil freigeben', 'hint', 'Prüfkarte ausfüllen, dann Serie starten', 'level', 'info', 'pictos', jsonb_build_array('ok'), 'confirm', false));
    v_steps := (select jsonb_agg(s || jsonb_build_object('photo', null, 'photoW', 0, 'photoH', 0, 'marks', '[]'::jsonb) order by o) from jsonb_array_elements(v_steps) with ordinality x(s, o));
    v_guide := jsonb_build_object('workplaceId', wp_p3, 'machine', 'Stanzpresse P3', 'article', '', 'psa', jsonb_build_array('handschuhe', 'schuhe'),
      'tools', jsonb_build_array('Innensechskant-Satz', 'Drehmomentschlüssel'), 'minutes', 25, 'steps', v_steps);
    insert into public.documents (org_id, nr, kind, title, mode, owner, review_months, created_by)
      values (p_org, '', 'AA', 'Stanzpresse P3 rüsten (Bildanleitung)', 'anleitung', 'Q. Leitung', 12, v_by) returning id into doc;
    insert into public.document_revisions (org_id, document_id, rev, purpose, scope, body, guide, created_by)
      values (p_org, doc, 1, 'Werkzeugwechsel an der Stanzpresse P3 sicher und in gleicher Reihenfolge', 'Stanzerei, Stanzpresse P3', '', v_guide, v_by) returning id into v_rev;
    -- Siegel-Teil der Anleitung wie guideHashPart in src/lib/guideLogic.ts (kompakt, gleiche Reihenfolge)
    v_part := '{"workplaceId":' || to_json(wp_p3::text)::text || ',"machine":"Stanzpresse P3","article":"","psa":["handschuhe","schuhe"],"tools":'
      || public.demo_json_str_array(array['Innensechskant-Satz', 'Drehmomentschlüssel']) || ',"minutes":25,"steps":['
      || (select string_agg('[' || to_json(s->>'id')::text || ',' || to_json(s->>'title')::text || ',' || to_json(s->>'hint')::text || ',' || to_json(s->>'level')::text || ','
            || public.demo_json_str_array(array(select jsonb_array_elements_text(s->'pictos'))) || ',null,[],' || (s->>'confirm') || ']', ',' order by o)
          from jsonb_array_elements(v_steps) with ordinality x(s, o)) || ']}';
    perform public.dok_submit(doc);
    perform public.dok_approve(doc, (
      select '{"nr":' || to_json(d.nr)::text || ',"kind":' || to_json(d.kind)::text || ',"title":' || to_json(d.title)::text || ',"rev":' || r.rev
          || ',"purpose":' || to_json(r.purpose)::text || ',"scope":' || to_json(r.scope)::text || ',"steps":[],"body":' || to_json(r.body)::text
          || ',"related":' || to_json(r.related)::text || ',"flow":null,"guide":' || v_part || ',"extVersion":' || to_json(r.ext_version)::text || ',"file":null,"changeReason":'
          || to_json(r.change_reason)::text || ',"createdBy":' || to_json(r.created_by)::text || '}'
        from public.documents d join public.document_revisions r on r.id = v_rev where d.id = doc), true);
    v_out := v_out || jsonb_build_object('bildanleitung', (select nr from public.documents where id = doc));
  end if;

  -- ---------- 5e: Schichtübergaben der beiden letzten Schichten ----------
  if wp_p3 is not null and not exists (select 1 from public.shift_handovers where org_id = p_org) then
    select * into s0 from public.org_shift_at(p_org, now());
    select * into s1 from public.org_shift_at(p_org, now() - interval '8 hours');
    select * into s2 from public.org_shift_at(p_org, now() - interval '16 hours');
    select item_key, label into v_area, v_area_label from public.picklist_items where org_id = p_org and list_key = 'sfmBereiche' and active and item_key = 'sfmBereiche:montage';
    if (s1.shift_day, s1.code) is distinct from (s0.shift_day, s0.code) and (s2.shift_day, s2.code) is distinct from (s1.shift_day, s1.code) then
      v_p := public.qual_begin();
      n := 0;
      -- Stanzpresse P3, vorletzte Schicht: übernommen, Verschleiß bleibt offen
      insert into public.shift_handovers (org_id, scope, workplace_id, scope_name, shift_day, shift_code, shift_name)
        values (p_org, 'arbeitsplatz', wp_p3, 'Stanzpresse P3', s2.shift_day, s2.code, s2.name) returning id into h;
      insert into public.shift_handover_items (org_id, handover_id, kind, text, open, created_at) values
        (p_org, h, 'stoerung', 'Stempel zeigt Verschleiß (Grat am Loch 2) – Werkzeugwechsel für die nächste Woche geplant, bis dahin jedes 50. Teil prüfen', true, now() - interval '12 hours'),
        (p_org, h, 'info', '1 850 Teile gefertigt, Coil gewechselt (Charge 24-311)', false, now() - interval '9 hours 10 minutes');
      update public.shift_handovers set status = 'uebergeben', traffic = 'gelb', summary = 'Verschleiß am Stempel, Teile i.O. bei erhöhter Prüfhäufigkeit',
             handed_by = 'L. Vorlage', handed_at = now() - interval '9 hours' where id = h;
      update public.shift_handovers set status = 'uebernommen', taken_by = 'M. Muster', taken_at = now() - interval '8 hours 50 minutes', take_note = 'Prüfhäufigkeit übernommen' where id = h;
      n := n + 1;
      -- Stanzpresse P3, letzte Schicht: wartet auf Übernahme
      insert into public.shift_handovers (org_id, scope, workplace_id, scope_name, shift_day, shift_code, shift_name)
        values (p_org, 'arbeitsplatz', wp_p3, 'Stanzpresse P3', s1.shift_day, s1.code, s1.name) returning id into h;
      insert into public.shift_handover_items (org_id, handover_id, kind, text, open, created_at) values
        (p_org, h, 'material', 'Coil für Auftrag 4711 reicht noch ca. 2 Stunden – Nachschub beim Lager angefragt', true, now() - interval '2 hours'),
        (p_org, h, 'info', '1 920 Teile gefertigt, Stichproben jedes 50. Teil i.O.', false, now() - interval '35 minutes');
      update public.shift_handovers set status = 'uebergeben', traffic = 'gruen', summary = '', handed_by = 'M. Muster', handed_at = now() - interval '25 minutes' where id = h;
      n := n + 1;
      -- Montage Linie 2, letzte Schicht: übernommen
      if wp_m2 is not null then
        insert into public.shift_handovers (org_id, scope, workplace_id, scope_name, shift_day, shift_code, shift_name)
          values (p_org, 'arbeitsplatz', wp_m2, 'Montage Linie 2', s1.shift_day, s1.code, s1.name) returning id into h;
        insert into public.shift_handover_items (org_id, handover_id, kind, text, open, created_at) values
          (p_org, h, 'qualitaet', 'Drei Gehäuse mit Kratzern aussortiert und gekennzeichnet (Sperrlager Fach 3)', false, now() - interval '3 hours');
        update public.shift_handovers set status = 'uebergeben', traffic = 'gruen', handed_by = 'T. Probe', handed_at = now() - interval '30 minutes' where id = h;
        update public.shift_handovers set status = 'uebernommen', taken_by = 'A. Beispiel', taken_at = now() - interval '10 minutes' where id = h;
        n := n + 1;
      end if;
      -- Bereich Montage, vorletzte Schicht: allein übernommen, Sicherheitspunkt erledigt
      if v_area is not null then
        insert into public.shift_handovers (org_id, scope, area_key, scope_name, shift_day, shift_code, shift_name)
          values (p_org, 'bereich', v_area, v_area_label, s2.shift_day, s2.code, s2.name) returning id into h;
        insert into public.shift_handover_items (org_id, handover_id, kind, text, open, created_at)
          values (p_org, h, 'sicherheit', 'Schutzgitter am Übergabeband lose – abgesperrt, Instandhaltung verständigt', true, now() - interval '11 hours') returning id into i;
        update public.shift_handover_items set closed_at = now() - interval '7 hours', closed_by = 'Instandhaltung', close_note = 'Gitter neu verschraubt und geprüft' where id = i;
        update public.shift_handovers set status = 'uebergeben', traffic = 'rot', summary = 'Schutzgitter lose, Bereich abgesperrt', handed_by = 'T. Probe', handed_at = now() - interval '9 hours' where id = h;
        update public.shift_handovers set status = 'uebernommen', taken_by = 'T. Probe', taken_at = now() - interval '8 hours 55 minutes', alone = true,
               alone_reason = 'Folgeschicht im Bereich nur einfach besetzt (Urlaub)' where id = h;
        n := n + 1;
      end if;
      perform public.qual_end(v_p);
      v_out := v_out || jsonb_build_object('uebergaben', n);
    end if;
  end if;

  perform set_config('allican.setup_org', '', true);
  perform set_config('allican.actor', '', true);
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  if coalesce(v_sub, '') <> '' then perform set_config('request.jwt.claim.sub', v_sub, true); end if;
  if coalesce(v_role, '') <> '' then perform set_config('request.jwt.claim.role', v_role, true); end if;
  return v_out || jsonb_build_object('skipped', v_out = '{}'::jsonb);
end $$;

do $$ begin
  revoke all on function public.demo_seed_ap5(uuid) from public;
  revoke all on function public.demo_json_str_array(text[]) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.demo_seed_ap5(uuid) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on function public.demo_seed_ap5(uuid) from authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function public.demo_seed_ap5(uuid) to service_role; end if;
end $$;
