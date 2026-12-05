-- =====================================================================================================
-- ALL I CAN · Abschluss AP 3 (3g): Demo-Daten Lieferantenmanagement & Kostenrechnung · Supabase / PostgreSQL 15+
-- Läuft nach kosten (AP 3f). Wiederholbar.
--   · demo_seed_suppliers(org): ergänzt die Demo-Firma der fiktiven Muster Fertigung GmbH um AP 3 – nur durch den Betreiber,
--     je Teil nur, solange die Firma dort keine Daten hat (erneuter Aufruf ergänzt, ändert nichts Vorhandenes):
--       Lieferantenstamm (5 fiktive Lieferanten), Zuordnung der Demo-Prüfaufträge, Liefertreue, eine Lieferanten-Reklamation,
--       ein freigegebenes Lieferantenaudit mit Abweichung und Maßnahme, Fehlerkosten (weiterbelastbar und intern) und eine
--       Einsparung. Geschrieben wird wie in demo_seed_content mit den Rechten des Hosts über dieselben Tabellen, Prüfungen
--       und RPCs wie in der App; Name in Datensätzen und Audit-Trail „Demo-Daten“.
--   · Die Betreiber-Route ruft die Funktion nach demo_seed_content auf.
-- =====================================================================================================

create or replace function public.demo_seed_suppliers(p_org uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_by constant text := 'Demo-Daten';
  v_host uuid; v_today date; v_out jsonb := '{}';
  v_claims text := current_setting('request.jwt.claims', true);
  v_sub text := current_setting('request.jwt.claim.sub', true);
  v_role text := current_setting('request.jwt.claim.role', true);
  s_guss uuid; s_stanz uuid; s_ots uuid; s_stahl uuid; s_blech uuid;
  d_rk uuid; d_int uuid; au uuid; au_nr text; f1 uuid; f1_nr text; m1 uuid; m_done uuid; c1 uuid; n int;
  v_qs constant jsonb := '[
    {"id":"l-qm1","ref":"L1.1","chapter":"QM-System","text":"Ist das QM-System zertifiziert und das Zertifikat für den gelieferten Umfang gültig?","hint":"Geltungsbereich und Standort mit unseren Teilen vergleichen, Ablaufdatum prüfen.","evidence":"Zertifikat, letzter Auditbericht des Zertifizierers","areas":[]},
    {"id":"l-en1","ref":"L2.1","chapter":"Entwicklung & Änderungen","text":"Sind Zeichnungsstand und Kundenanforderungen am Arbeitsplatz aktuell und eindeutig?","hint":"Index am Arbeitsplatz mit unserer Bestellung vergleichen.","evidence":"Zeichnung, Bestellung, Änderungsliste","areas":[]},
    {"id":"l-pr1","ref":"L3.1","chapter":"Produktion & Prozesslenkung","text":"Gibt es für unsere Teile einen Produktionslenkungs- bzw. Prüfplan mit Merkmalen, Häufigkeit und Reaktion?","hint":"Besondere Merkmale und Reaktionsplan bei n.i.O. ansehen.","evidence":"Produktionslenkungsplan, Prozess-FMEA","areas":[]},
    {"id":"l-pm1","ref":"L4.1","chapter":"Prüfung & Prüfmittel","text":"Sind die Prüfmittel geeignet, kalibriert und gegen Verstellen geschützt?","hint":"Drei Prüfmittel am Arbeitsplatz: Kennzeichnung, Kalibrierdatum, Eignung.","evidence":"Prüfmittelliste, Kalibrierzertifikate","areas":[]},
    {"id":"l-fe1","ref":"L5.1","chapter":"Fehler & Reklamationen","text":"Werden fehlerhafte Teile sofort gekennzeichnet, getrennt und gesperrt?","hint":"Sperrlager und Kennzeichnung vor Ort prüfen.","evidence":"Sperrlager, Fehlermeldungen","areas":[]},
    {"id":"l-lo1","ref":"L6.1","chapter":"Logistik & Rückverfolgbarkeit","text":"Sind Teile vom Rohmaterial bis zur Lieferung rückverfolgbar (Charge, Auftrag)?","hint":"Rückverfolgung einer gelieferten Charge durchspielen.","evidence":"Laufkarte, ERP-Buchung, Etikett","areas":[]}]';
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

  -- ---------- Lieferantenstamm und Zuordnung der Demo-Prüfaufträge ----------
  if not exists (select 1 from public.suppliers where org_id = p_org) then
    insert into public.suppliers (org_id, nr, name, aliases, zip, city, country, contact_name, contact_email) values
      (p_org, '70010', 'Gusswerk Ost AG', array['GW Ost'], '4020', 'Linz', 'AT', 'Eva Muster', 'qs@gusswerk-ost.example'),
      (p_org, '70020', 'Stanztechnik West GmbH', array['STW'], '6020', 'Innsbruck', 'AT', 'Max Beispiel', 'qs@stanztechnik-west.example'),
      (p_org, '70030', 'Oberflächentechnik Süd KG', '{}', '8010', 'Graz', 'AT', 'Lena Probe', 'qualitaet@ots.example'),
      (p_org, '70070', 'Stahlhandel Nord GmbH', '{}', '3100', 'St. Pölten', 'AT', 'Tom Test', 'verkauf@stahlhandel-nord.example'),
      (p_org, '70080', 'Blechbearbeitung Süd KG', '{}', '9020', 'Klagenfurt', 'AT', 'Anna Demo', 'qs@blech-sued.example');
    perform public.supplier_assign(p_org, 'Stahlhandel Nord GmbH', (select id from public.suppliers where org_id = p_org and nr = '70070'));
    perform public.supplier_assign(p_org, 'Blechbearbeitung Süd KG', (select id from public.suppliers where org_id = p_org and nr = '70080'));
    v_out := v_out || jsonb_build_object('lieferanten', 5);
  end if;
  select id into s_guss from public.suppliers where org_id = p_org and nr = '70010';
  select id into s_blech from public.suppliers where org_id = p_org and nr = '70080';
  n := 0;
  for c1 in select id from public.inspection_orders where org_id = p_org and supplier_id is not null and stage <> 'bestellt' and on_time is null loop
    perform public.order_set_on_time(c1, true); n := n + 1;
  end loop;
  if n > 0 then v_out := v_out || jsonb_build_object('liefertreue', n); end if;

  -- ---------- Lieferanten-Reklamation (Wareneingang) ----------
  if s_blech is not null and not exists (select 1 from public.defects where org_id = p_org and supplier_id is not null) then
    insert into public.defects (org_id, article, batch, error_type, location, description, qty, supplier, supplier_id)
      values (p_org, 'Hitzeschutzblech HB-80 (Zukaufteil)', 'Lieferschein LS-88412', 'Maßabweichung', 'Wareneingang',
              'Lochbild um ca. 0,8 mm versetzt – Teile lassen sich nicht montieren. Lieferung gesperrt.', 12, 'Blechbearbeitung Süd KG', s_blech)
      returning id into d_rk;
    v_out := v_out || jsonb_build_object('reklamation', 1);
  end if;
  select id into d_rk from public.defects where org_id = p_org and supplier_id is not null order by created_at limit 1;

  -- ---------- Freigegebenes Lieferantenaudit mit Abweichung und Maßnahme ----------
  if s_guss is not null and not exists (select 1 from public.audits where org_id = p_org and kind = 'extern' and extern_type = 'lieferant') then
    insert into public.audits (org_id, kind, extern_type, body, supplier_id, title, audit_date, lead, team, auditee, questions, summary, strengths, created_by)
      values (p_org, 'extern', 'lieferant', 'Gusswerk Ost AG', s_guss, 'Lieferantenaudit Gusswerk Ost AG', v_today - 20, 'Q. Leitung', 'A. Beispiel', 'Eva Muster (QS)', v_qs,
              'Lieferant qualitätsfähig; eine Nebenabweichung zum Zeichnungsstand am Arbeitsplatz.', 'Saubere Rückverfolgbarkeit, Sperrlager vorbildlich.', v_by)
      returning id, nr into au, au_nr;
    insert into public.audit_answers (org_id, audit_id, qid, rating, evidence) values
      (p_org, au, 'l-qm1', 'ok', 'Zertifikat ISO 9001 gültig bis 2028, Standort Linz enthalten'),
      (p_org, au, 'l-en1', 'neben', 'Zeichnung am Arbeitsplatz Index B, Bestellung Index C'),
      (p_org, au, 'l-pr1', 'vp', 'Prüfplan vorhanden, Reaktionsplan nur allgemein formuliert'),
      (p_org, au, 'l-pm1', 'ok', 'Messschieber und Lehrdorne gekennzeichnet und kalibriert'),
      (p_org, au, 'l-fe1', 'ok', 'Sperrlager abgeschlossen, Kennzeichnung rot'),
      (p_org, au, 'l-lo1', 'ok', 'Charge 24-117 bis zum Rohmaterial zurückverfolgt');
    insert into public.audit_findings (org_id, audit_id, qid, ref, kind, text) values
      (p_org, au, 'l-en1', 'L2.1', 'neben', 'Nebenabweichung zu L2.1 – Zeichnung am Arbeitsplatz Index B, Bestellung Index C: Zeichnungsstand nicht abgeglichen.')
      returning id, nr into f1, f1_nr;
    insert into public.measures (org_id, ref_type, ref_id, phase, title, owner, due, created_by)
      values (p_org, 'audit', au::text, 'Audit', f1_nr || ': Index-Abgleich Zeichnung ↔ Bestellung beim Lieferanten einführen', 'Eva Muster', v_today + 21, v_by) returning id into m1;
    update public.audit_findings set measure = 'Index-Abgleich Zeichnung ↔ Bestellung beim Lieferanten einführen', owner = 'Eva Muster', due = v_today + 21, measure_id = m1::text where id = f1;
    insert into public.audit_findings (org_id, audit_id, qid, ref, kind, text) values
      (p_org, au, 'l-pr1', 'L3.1', 'vp', 'Verbesserungspotenzial zu L3.1 – Reaktionsplan bei n.i.O. je Merkmal konkretisieren.');
    perform public.qaudit_set_status(au, 'submit');
    perform public.qaudit_release(au, jsonb_build_object('nr', au_nr, 'kind', 'extern', 'date', v_today - 20, 'lead', 'Q. Leitung',
      'answers', (select jsonb_object_agg(qid, jsonb_build_object('rating', rating, 'evidence', evidence, 'note', note)) from public.audit_answers where audit_id = au),
      'findings', (select jsonb_agg(jsonb_build_array(nr, kind, text, measure, owner, due) order by nr) from public.audit_findings where audit_id = au),
      'summary', 'Lieferant qualitätsfähig; eine Nebenabweichung zum Zeichnungsstand am Arbeitsplatz.')::text,
      'Erfüllungsgrad ' || (select round(sum(case rating when 'ok' then 10 when 'vp' then 8 when 'neben' then 4 else 0 end) * 10::numeric / count(*))::int
                             from public.audit_answers where audit_id = au and rating in ('ok', 'vp', 'neben', 'haupt')) || ' %, 0 Haupt-, 1 Nebenabweichungen, 1 Verbesserungspotenziale');
    v_out := v_out || jsonb_build_object('lieferantenaudit', au_nr);
  end if;

  -- ---------- Fehlerkosten und Einsparung ----------
  if not exists (select 1 from public.quality_costs where org_id = p_org) then
    n := 0;
    if d_rk is not null then
      insert into public.quality_costs (org_id, kind, ref_type, ref_id, cost_type, basis, qty, rate, cost_date, note, chargeable)
        values (p_org, 'fehler', 'defect', d_rk, 'sortieren', 'stunden', 6, 0, v_today - 2, 'Sortierprüfung der gesperrten Lieferung (500 Stk.)', true) returning id into c1;
      update public.quality_costs set claim = 'belastet', note = 'Belastungsanzeige BA-2026-014 an den Lieferanten' where id = c1;
      insert into public.quality_costs (org_id, kind, ref_type, ref_id, cost_type, basis, qty, rate, cost_date, note, chargeable)
        values (p_org, 'fehler', 'defect', d_rk, 'nacharbeit', 'stunden', 2, 0, v_today - 1, 'Bohrbild an 12 Teilen nachgearbeitet', true);
      n := n + 2;
    end if;
    select id into d_int from public.defects where org_id = p_org and supplier_id is null and description like 'Grat%' limit 1;
    if d_int is null then select id into d_int from public.defects where org_id = p_org and supplier_id is null order by created_at limit 1; end if;
    if d_int is not null then
      insert into public.quality_costs (org_id, kind, ref_type, ref_id, cost_type, basis, qty, rate, cost_date, note)
        values (p_org, 'fehler', 'defect', d_int, 'ausschuss', 'stueck', 25, 18.40, v_today - 10, 'Ausschuss nach Werkzeugbruch');
      n := n + 1;
    end if;
    select id into m_done from public.capa_all where org_id = p_org and done_at is not null order by done_at limit 1;
    if m_done is null then select id into m_done from public.capa_all where org_id = p_org order by created_at limit 1; end if;
    if m_done is not null then
      insert into public.quality_costs (org_id, kind, ref_type, ref_id, cost_type, basis, qty, rate, cost_date, note, invest)
        values (p_org, 'einsparung', 'measure', m_done, 'einsparung', 'betrag', 4800, 1, v_today, '2 h Nacharbeit je Woche entfallen (48 Wochen × 50 €)', 900);
      n := n + 1;
    end if;
    if n > 0 then v_out := v_out || jsonb_build_object('kosten', n); end if;
  end if;

  perform set_config('allican.setup_org', '', true);
  perform set_config('allican.actor', '', true);
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  if coalesce(v_sub, '') <> '' then perform set_config('request.jwt.claim.sub', v_sub, true); end if;
  if coalesce(v_role, '') <> '' then perform set_config('request.jwt.claim.role', v_role, true); end if;
  return v_out || jsonb_build_object('skipped', v_out = '{}'::jsonb);
end $$;

do $$ begin
  revoke all on function public.demo_seed_suppliers(uuid) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.demo_seed_suppliers(uuid) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on function public.demo_seed_suppliers(uuid) from authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function public.demo_seed_suppliers(uuid) to service_role; end if;
end $$;
