-- =====================================================================================================
-- ALL I CAN · Abschluss Phase C (4f): abgelaufene Sitzungen schließen, Demo-Daten · Supabase / PostgreSQL 15+
-- Läuft nach review_puls_verlauf. Wiederholbar. Keine neue Tabelle.
--   · live_sessions_close_expired(org): beendet offene Sitzungen, deren Ablaufzeit vorbei ist. Die Auswertung übernehmen die
--     vorhandenen Ende-Trigger: Puls-Runde mit weniger als 3 Abgaben „zu wenig Beteiligung“ und Zähler auf 0, Quiz, das nicht
--     ausgewertet war, „abgebrochen“ (nie ein Wirksamkeitsnachweis), Q&A mit Zählerstand im Protokoll. Aufruf:
--       – angemeldet mit p_org (ab „Bearbeiten“ im Bereich Live-Sitzungen; wer das nicht darf, bekommt 0 und keinen Fehler),
--         die App ruft das beim Laden der Live-Sitzungen auf;
--       – service_role ohne p_org für alle Firmen (n8n o. Ä.).
--     „beendet von“ ist „System (abgelaufen)“, im Audit-Trail steht „automatisch beendet“.
--   · demo_seed_phase_c(org): nur Betreiber, je Sitzungsart nur, solange es dort keine „Demo: …“-Sitzung gibt.
--     Spielt über die echten Funktionen ein beendetes Board (mit Gruppe und Punkten), Quiz (ausgewertet, ohne Schulungsbezug),
--     eine Q&A-Runde und zwei Puls-Checks (einer mit 5 Abgaben, einer mit 2 = „zu wenig Beteiligung“). Gäste sind
--     erfundene Spitznamen. Kein Wirksamkeitsnachweis und kein Termin-Bezug (braucht Anwesenheitsliste und Menschen).
-- =====================================================================================================

create or replace function public.live_sessions_close_expired(p_org uuid default null)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.live_sessions; v_n int := 0; v_people int;
begin
  if p_org is null then
    if not public.is_operator() then raise exception 'Nur für den Server' using errcode = '42501'; end if;
  elsif not (public.is_operator() or public.live_can_moderate(p_org)) then
    return 0;
  end if;
  for s in select * from public.live_sessions
            where status = 'offen' and expires_at <= now() and (p_org is null or org_id = p_org)
            order by expires_at limit 100 for update skip locked loop
    select count(*) into v_people from public.live_participants where session_id = s.id and removed_at is null;
    perform set_config('allican.live_op', 'on', true);
    update public.live_sessions set status = 'beendet', ended_at = now(), ended_by = 'System (abgelaufen)', updated_at = now() where id = s.id;
    perform public.audit_append(s.org_id, null, 'live', s.id::text, s.nr, 'status',
      jsonb_build_object('participants', v_people, 'expired', true, 'expiredAt', s.expires_at),
      'Live-Sitzung abgelaufen und automatisch beendet (' || v_people || ' Teilnehmende)');
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

create or replace function public.demo_seed_phase_c(p_org uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_by constant text := 'Demo-Daten';
  v_host uuid; v_out jsonb := '{}'; v_r jsonb; v_s uuid; v_code text; v_tok text[]; i int; j int; v_res text; v_q uuid; v_c1 uuid; v_c2 uuid; v_c3 uuid;
  v_nick constant text[] := array['Eule', 'Fuchs', 'Igel', 'Hase', 'Marder', 'Dachs'];
  v_claims text := current_setting('request.jwt.claims', true);
  v_sub text := current_setting('request.jwt.claim.sub', true);
  v_role text := current_setting('request.jwt.claim.role', true);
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

  -- ---------- 4c: Workshop-Board (beendet, Ergebnis mit Gruppe und Punkten) ----------
  if not exists (select 1 from public.live_sessions where org_id = p_org and title = 'Demo: Workshop Linie 2') then
    v_r := public.live_board_create(p_org, 'Demo: Workshop Linie 2', 60, array['Was läuft gut', 'Was stört', 'Ideen'], 3);
    v_s := (v_r->>'id')::uuid; v_code := v_r->>'code';
    v_tok := array(select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '') from generate_series(1, 4));
    for i in 1..4 loop perform public.live_join(v_code, v_tok[i], v_nick[i]); end loop;
    for i, j, v_res in select g, col, txt from (values (1, 1, 'Die Übergabe zwischen den Schichten ist klar'), (2, 1, 'Schnelle Hilfe bei Störungen'),
                                   (1, 2, 'Material kommt oft zu spät an die Linie'), (3, 2, 'Nachschub für Kleinteile fehlt am Schichtbeginn'),
                                   (4, 2, 'Beleuchtung am Prüfplatz ist zu schwach'), (2, 3, 'Feste Plätze für Kleinteile mit Etikett'),
                                   (3, 3, 'Kurzes Treffen vor Schichtbeginn')) x(g, col, txt) loop
      if (public.live_card_add(v_tok[i], j, v_res))->>'result' <> 'ok' then raise exception 'Demo-Board: Karte abgelehnt'; end if;
    end loop;
    perform public.live_board_advance(v_s, 'aufgedeckt');
    select id into v_c1 from public.live_cards where session_id = v_s and text like 'Material kommt%';
    select id into v_c2 from public.live_cards where session_id = v_s and text like 'Nachschub für Kleinteile%';
    select id into v_c3 from public.live_cards where session_id = v_s and text like 'Feste Plätze%';
    perform public.live_card_group(v_s, array[v_c1, v_c2]::uuid[], 'manuell');
    perform public.live_board_advance(v_s, 'punkte');
    for i in 1..4 loop
      perform public.live_vote(v_tok[i], v_c1, true);
      if i <= 2 then perform public.live_vote(v_tok[i], v_c3, true); end if;
    end loop;
    perform public.live_board_advance(v_s, 'ergebnis');
    perform public.live_session_end(v_s);
    v_out := v_out || jsonb_build_object('board', 1);
  end if;

  -- ---------- 4d: Live-Quiz (ausgewertet, ohne Schulungstermin) ----------
  if not exists (select 1 from public.live_sessions where org_id = p_org and title = 'Demo: Quiz Arbeitssicherheit') then
    v_r := public.live_quiz_create(p_org, 'Demo: Quiz Arbeitssicherheit', 60,
      '[{"text":"Wo ist der Sammelplatz im Notfall?","options":["Auf dem Hof","In der Kantine","Im Lager"],"correct":1},
        {"text":"Wer darf Flurförderzeuge bedienen?","options":["Alle","Nur unterwiesene Personen"],"correct":2},
        {"text":"Wann wird ein Beinahe-Unfall gemeldet?","options":["Nie","Nur bei Verletzung","Immer"],"correct":3}]'::jsonb, 80);
    v_s := (v_r->>'id')::uuid; v_code := v_r->>'code';
    v_tok := array(select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '') from generate_series(1, 4));
    for i in 1..4 loop perform public.live_join(v_code, v_tok[i], v_nick[i]); end loop;
    perform public.live_quiz_start(v_s);
    for j in 1..3 loop
      select id into v_q from public.live_quiz_questions where session_id = v_s and no = j;
      perform public.live_quiz_open(v_s, j);
      for i in 1..4 loop
        -- Person 3 liegt bei Frage 3 falsch, alle anderen richtig
        if (public.live_quiz_answer(v_tok[i], v_q, case when i = 3 and j = 3 then 2 else j end))->>'result' <> 'ok' then raise exception 'Demo-Quiz: Antwort abgelehnt'; end if;
      end loop;
      perform public.live_quiz_close(v_s, j);
    end loop;
    perform public.live_quiz_finish(v_s);
    perform public.live_session_end(v_s);
    v_out := v_out || jsonb_build_object('quiz', 1);
  end if;

  -- ---------- 4e-1: Q&A ----------
  if not exists (select 1 from public.live_sessions where org_id = p_org and title = 'Demo: Fragerunde Schichtleitung') then
    v_r := public.live_qa_create(p_org, 'Demo: Fragerunde Schichtleitung', 60, true);
    v_s := (v_r->>'id')::uuid; v_code := v_r->>'code';
    v_tok := array(select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '') from generate_series(1, 4));
    for i in 1..4 loop perform public.live_join(v_code, v_tok[i], v_nick[i]); end loop;
    for i, v_res in select g, t from (values (1, 'Gibt es im nächsten Quartal zusätzliche Prüfmittel für Linie 2?'),
                                             (2, 'Wann wird die Beleuchtung am Prüfplatz verbessert?'),
                                             (3, 'Kann die Schichtübergabe künftig am Tablet vorbereitet werden?')) x(g, t) loop
      if (public.live_question_add(v_tok[i], v_res))->>'result' <> 'ok' then raise exception 'Demo-Q&A: Frage abgelehnt'; end if;
    end loop;
    for v_q in select id from public.live_questions where session_id = v_s order by no loop
      perform public.live_question_set(v_q, 'freigeben');
    end loop;
    select id into v_q from public.live_questions where session_id = v_s and no = 2;
    perform public.live_question_vote(v_tok[1], v_q, true);
    perform public.live_question_vote(v_tok[3], v_q, true);
    perform public.live_question_vote(v_tok[4], v_q, true);
    select id into v_q from public.live_questions where session_id = v_s and no = 3;
    perform public.live_question_vote(v_tok[1], v_q, true);
    perform public.live_question_set(v_q, 'beantwortet');
    perform public.live_session_end(v_s);
    v_out := v_out || jsonb_build_object('qa', 1);
  end if;

  -- ---------- 4e-2: Puls-Check (eine Runde mit Auswertung, eine zu klein) ----------
  if not exists (select 1 from public.live_sessions where org_id = p_org and title = 'Demo: Puls Team Montage') then
    v_r := public.live_pulse_create(p_org, 'Demo: Puls Team Montage', 60, jsonb_build_array(
      jsonb_build_object('text', public.live_pulse_template('teamklima'), 'low', 'trifft gar nicht zu', 'high', 'trifft voll zu', 'templateKey', 'teamklima'),
      jsonb_build_object('text', public.live_pulse_template('sicherheit'), 'low', 'trifft gar nicht zu', 'high', 'trifft voll zu', 'templateKey', 'sicherheit')));
    v_s := (v_r->>'id')::uuid; v_code := v_r->>'code';
    v_tok := array(select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '') from generate_series(1, 5));
    for i in 1..5 loop perform public.live_join(v_code, v_tok[i], v_nick[i]); end loop;
    for i in 1..5 loop
      if (public.live_pulse_submit(v_tok[i], jsonb_build_array(3 + (i % 3), 4 + (i % 2))))->>'result' <> 'ok' then raise exception 'Demo-Puls: Abgabe abgelehnt'; end if;
    end loop;
    perform public.live_session_end(v_s);
    v_out := v_out || jsonb_build_object('puls', 1);
  end if;
  if not exists (select 1 from public.live_sessions where org_id = p_org and title = 'Demo: Puls kleine Runde') then
    v_r := public.live_pulse_create(p_org, 'Demo: Puls kleine Runde', 60, jsonb_build_array(
      jsonb_build_object('text', public.live_pulse_template('material'), 'low', 'trifft gar nicht zu', 'high', 'trifft voll zu', 'templateKey', 'material')));
    v_s := (v_r->>'id')::uuid; v_code := v_r->>'code';
    v_tok := array(select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '') from generate_series(1, 2));
    for i in 1..2 loop perform public.live_join(v_code, v_tok[i], v_nick[i]); end loop;
    for i in 1..2 loop
      if (public.live_pulse_submit(v_tok[i], jsonb_build_array(2 + i)))->>'result' <> 'ok' then raise exception 'Demo-Puls: Abgabe abgelehnt'; end if;
    end loop;
    perform public.live_session_end(v_s);
    v_out := v_out || jsonb_build_object('puls_klein', 1);
  end if;

  perform set_config('allican.setup_org', '', true);
  perform set_config('allican.actor', '', true);
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  if coalesce(v_sub, '') <> '' then perform set_config('request.jwt.claim.sub', v_sub, true); end if;
  if coalesce(v_role, '') <> '' then perform set_config('request.jwt.claim.role', v_role, true); end if;
  return v_out || jsonb_build_object('skipped', v_out = '{}'::jsonb);
end $$;

do $$
declare f text;
begin
  foreach f in array array['public.live_sessions_close_expired(uuid)', 'public.demo_seed_phase_c(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on function %s from authenticated', f);
      if f like '%close_expired%' then execute format('grant execute on function %s to authenticated', f); end if;
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
