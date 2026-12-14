-- Verhaltenstests Phase C 4e-1 (Anonyme Q&A). Läuft nach G1.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_MELD  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_TAB   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000d5b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'
\set AS_SRV   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
select md5('4e1-1') || md5('a') as g1, md5('4e1-2') || md5('b') as g2, md5('4e1-3') || md5('c') as g3 \gset

-- ---------- Anlegen und Rechte ----------
:AS_MELD
select public.t_err($$select public.live_qa_create('$$ || :'org_a' || $$', 'Fragerunde')$$, 'Bearbeiten', '„Begrenzt“ legt keine Q&A an');
:AS_TAB
select public.t_err($$select public.live_qa_create('$$ || :'org_a' || $$', 'Fragerunde')$$, 'Bearbeiten', 'Tablet legt keine Q&A an');
:AS_ANON
select public.t_err($$select public.live_qa_create('$$ || :'org_a' || $$', 'Fragerunde')$$, 'permission denied', 'anon legt keine Q&A an');
:AS_FREMD
select public.t_err($$select public.live_qa_create('$$ || :'org_a' || $$', 'Fragerunde')$$, 'Bearbeiten', 'fremde Firma');
:AS_BEAR
select r->>'id' as s, r->>'code' as code from (select public.live_qa_create(:ORG_A, 'Fragerunde') as r) x \gset
select public.t_ok((select kind = 'qa' from public.live_sessions where id = :'s'), 'Sitzungsart qa');
select public.t_ok(public.live_qa_view(:'s') @> '{"moderated":true,"accepting":true,"waiting":0,"hidden":0,"questions":[]}', 'Standard: Freigabe-Modus an');
:AS_SRV
select public.live_join(:'code', :'g1') \gset
select public.live_join(:'code', :'g2') \gset
select public.live_join(:'code', :'g3') \gset

-- ---------- Kein Direktzugriff ----------
:AS_BEAR
select public.t_err($$select * from public.live_questions$$, 'permission denied', 'Fragen nur über Funktionen');
select public.t_err($$select * from public.live_question_votes$$, 'permission denied', 'Stimmen nie direkt lesbar');
select public.t_err($$select * from public.live_qa_takeovers$$, 'permission denied', 'Übernahmen nur über Funktionen');
select public.t_err($$select public.live_qa_json('$$ || :'s' || $$', null)$$, 'permission denied', 'interne Sicht gesperrt');
select public.t_err($$select public.live_question_add(repeat('a', 64), 'Eine Frage')$$, 'permission denied', 'Angemeldete rufen keine Gast-Funktion');
:AS_ANON
select public.t_err($$select * from public.live_questions$$, 'permission denied', 'anon liest keine Fragen');
select public.t_err($$select public.live_question_add(repeat('a', 64), 'Eine Frage')$$, 'permission denied', 'anon fragt nicht');
select public.t_err($$select public.live_question_vote(repeat('a', 64), gen_random_uuid(), true)$$, 'permission denied', 'anon stimmt nicht');
select public.t_err($$select public.live_question_withdraw(repeat('a', 64), gen_random_uuid())$$, 'permission denied', 'anon zieht nichts zurück');
select public.t_err($$select public.live_qa_view('$$ || :'s' || $$')$$, 'permission denied', 'anon sieht keine Q&A');
select public.t_err($$select public.live_qa_pending('$$ || :'s' || $$')$$, 'permission denied', 'anon sieht keine Prüfliste');
:AS_FREMD
select public.t_err($$select public.live_qa_view('$$ || :'s' || $$')$$, 'nicht gefunden', 'fremde Firma sieht nichts');
select public.t_err($$select public.live_qa_pending('$$ || :'s' || $$')$$, 'nicht gefunden', 'fremde Firma: keine Prüfliste');
select public.t_err($$select public.live_qa_set_accepting('$$ || :'s' || $$', false)$$, 'nicht gefunden', 'fremde Firma schließt nichts');
:AS_MELD
select public.t_err($$select public.live_qa_pending('$$ || :'s' || $$')$$, 'nicht gefunden', 'niedrigere Stufe: keine Prüfliste');
:AS_TAB
select public.t_err($$select public.live_qa_view('$$ || :'s' || $$')$$, 'nicht gefunden', 'Tablet gesperrt');

-- ---------- Freigabe-Modus, Zeichenlimit, Pause ----------
:AS_SRV
select public.t_ok((public.live_question_add(:'g1', 'Wie'))->>'result' = 'ungueltig', 'unter 5 Zeichen');
select public.t_ok((public.live_question_add(:'g1', repeat('x', 351)))->>'result' = 'ungueltig', 'über 350 Zeichen');
select public.t_ok((public.live_question_add(:'g1', 'GEHEIM wartende Frage eins'))->>'result' = 'ok', 'Frage angenommen');
select public.t_ok((public.live_question_add(:'g1', 'Direkt hinterher gefragt'))->>'result' = 'pause', '10 Sekunden Pause');
select public.t_ok((public.live_question_add(:'g2', repeat('y', 350)))->>'result' = 'ok', 'genau 350 Zeichen');
select public.t_ok(position('GEHEIM' in public.live_state(:'g2')::text) = 0, 'andere Gäste sehen wartenden Text nicht');
select public.t_ok(public.live_state(:'g1')->'qa'->'own' @> '[{"text":"GEHEIM wartende Frage eins","status":"wartet","withdrawable":true}]' and public.live_state(:'g1')->'qa'->>'left' = '4', 'Autor: wartet auf Freigabe');
select public.t_ok(position('participant' in public.live_state(:'g1')::text) = 0 and position(:'g1' in public.live_state(:'g1')::text) = 0, 'ohne Kennungen');
:AS_BEAR
select public.live_qa_view(:'s') as m \gset
select public.t_ok(:'m'::jsonb->>'waiting' = '2' and position('GEHEIM' in :'m') = 0 and :'m'::jsonb->'questions' = '[]'::jsonb, 'Moderation/Beamer: nur Anzahl, kein Text');
select public.t_ok(public.live_qa_pending(:'s')->0 @> '{"no":1,"text":"GEHEIM wartende Frage eins"}' and jsonb_array_length(public.live_qa_pending(:'s')) = 2, 'Prüfliste');
:OP
select id as q1 from public.live_questions where session_id = :'s' and no = 1 \gset
select id as q2 from public.live_questions where session_id = :'s' and no = 2 \gset
:AS_SRV
select public.t_ok((public.live_question_vote(:'g2', :'q1', true))->>'result' = 'phase', 'wartende Frage nicht wählbar');
:AS_BEAR
select public.live_question_set(:'q1', 'freigeben');
select public.live_question_set(:'q1', 'freigeben');
select public.live_question_set(:'q2', 'freigeben');
select public.t_err($$select public.live_question_set('$$ || :'q1' || $$', 'ablehnen')$$, 'geht bei dieser Frage nicht', 'freigegebene nicht „ablehnen“');
select public.t_err($$select public.live_question_set('$$ || :'q1' || $$', 'loeschen')$$, 'Unbekannte', 'kein Löschen');

-- ---------- Stimmen ----------
:AS_SRV
select public.t_ok((public.live_question_vote(:'g1', :'q1', true))->>'result' = 'eigene', 'eigene Frage nicht wählbar');
select public.t_ok((public.live_question_vote(:'g1', :'q2', true))->>'result' = 'ok', 'Stimme');
select public.t_ok((public.live_question_vote(:'g1', :'q2', true))->>'result' = 'ok', 'doppelt: ok, ohne zweite Stimme');
select public.t_ok((public.live_question_vote(:'g3', :'q2', true))->>'result' = 'ok', 'zweite Person');
select public.t_ok((public.live_question_vote(repeat('9', 64), :'q2', true))->>'result' = 'beendet', 'unbekanntes Token');
select public.t_ok(public.live_state(:'g1')->'qa'->'questions'->0 @> '{"votes":2,"voted":true,"is_mine":false}', 'meiste Stimmen zuerst');
select public.t_ok(public.live_state(:'g1')->'qa'->'questions'->1 @> '{"votes":0,"is_mine":true,"voted":false,"withdrawable":true}', 'eigene markiert');
select public.t_ok((public.live_question_vote(:'g1', :'q2', false))->>'result' = 'ok', 'Stimme zurück');
select public.t_ok((public.live_question_vote(:'g3', :'q2', false))->>'result' = 'ok', 'Stimme zurück 2');
select public.t_ok(public.live_state(:'g1')->'qa'->'questions'->0->>'text' like 'GEHEIM%', 'Gleichstand: älteste zuerst');
select public.t_ok((public.live_question_vote(:'g1', :'q2', true))->>'result' = 'ok', 'erneut geben');
:OP
select public.t_ok((select count(*) = 3 and count(*) filter (where revoked_at is null) = 1 from public.live_question_votes where session_id = :'s'), 'zurückgenommen statt gelöscht');

-- ---------- Modus, Annahme, Status, Zurückziehen ----------
select set_config('allican.live_op', 'on', false) \gset
update public.live_qa set pause_seconds = 0 where session_id = :'s';
select set_config('allican.live_op', '', false) \gset
:AS_BEAR
select public.live_qa_set_accepting(:'s', false);
:AS_SRV
select public.t_ok((public.live_question_add(:'g1', 'Noch eine Frage'))->>'result' = 'zu', 'Annahme geschlossen');
:AS_BEAR
select public.live_qa_set_accepting(:'s', true);
:AS_SRV
select public.live_question_add(:'g3', 'Wartend vor dem Moduswechsel') \gset
:AS_BEAR
select public.live_qa_set_moderated(:'s', false);
select public.t_ok(public.live_qa_view(:'s')->>'waiting' = '1', 'wartende bleiben wartend');
:AS_SRV
select public.live_question_add(:'g3', 'Sofort sichtbar ohne Prüfung') \gset
select public.t_ok(position('Sofort sichtbar' in public.live_state(:'g1')::text) > 0, 'ohne Freigabe-Modus sofort sichtbar');
:OP
select id as q3 from public.live_questions where session_id = :'s' and no = 3 \gset
select id as q4 from public.live_questions where session_id = :'s' and no = 4 \gset
:AS_SRV
select public.t_ok((public.live_question_withdraw(:'g1', :'q4'))->>'result' = 'phase', 'fremde Frage nicht zurückziehbar');
select public.t_ok((public.live_question_withdraw(:'g3', :'q3'))->>'result' = 'ok', 'wartende zurückziehen');
select public.t_ok((public.live_question_withdraw(:'g3', :'q3'))->>'result' = 'ok', 'doppelt: ok');
select public.t_ok((public.live_question_withdraw(:'g3', :'q4'))->>'result' = 'ok', 'offene zurückziehen');
select public.t_ok(position('Sofort sichtbar' in public.live_state(:'g1')::text) = 0 and public.live_state(:'g3')->'qa'->'own' = '[]'::jsonb, 'zurückgezogene verschwinden');
:AS_BEAR
select public.t_err($$select public.live_question_set('$$ || :'q4' || $$', 'einblenden')$$, 'geht bei dieser Frage nicht', 'vom Absender zurückgezogen: nicht einblenden');
select public.live_question_set(:'q1', 'beantwortet');
:AS_SRV
select public.t_ok((public.live_question_withdraw(:'g1', :'q1'))->>'result' = 'phase', 'nach „beantwortet“ nicht zurückziehen');
select public.t_ok((public.live_question_vote(:'g3', :'q1', true))->>'result' = 'phase', 'beantwortete nicht wählbar');
select public.t_ok(public.live_state(:'g1')->'qa'->'questions'->1 @> '{"status":"beantwortet","withdrawable":false}', 'beantwortete unten');
:AS_BEAR
select public.live_question_set(:'q1', 'oeffnen');
select public.live_question_set(:'q1', 'beantwortet');
select public.live_question_set(:'q1', 'ausblenden');
select public.live_question_set(:'q1', 'einblenden');
select public.t_ok(exists (select 1 from jsonb_array_elements(public.live_qa_view(:'s')->'questions') x where x->>'id' = :'q1' and x->>'status' = 'beantwortet'), 'einblenden: wieder beantwortet');

-- ---------- Schwärzen ----------
select public.t_err($$select public.live_question_redact('$$ || :'q2' || $$')$$, 'nur bei abgelehnten', 'sichtbare nicht schwärzen');
select public.live_qa_set_moderated(:'s', true);
:AS_SRV
select public.live_question_add(:'g2', 'PERSONENBEZUG Max Muster ist immer zu spät') \gset
:OP
select id as q5 from public.live_questions where session_id = :'s' and no = 5 \gset
:AS_BEAR
select public.live_question_set(:'q5', 'ablehnen');
:AS_SRV
select public.t_ok(public.live_state(:'g2')->'qa'->'own' @> '[{"status":"abgelehnt","withdrawable":false}]', 'Autor: nicht freigegeben');
select public.t_ok((public.live_question_withdraw(:'g2', :'q5'))->>'result' = 'phase', 'abgelehnte nicht zurückziehen');
select public.t_ok(position('PERSONENBEZUG' in public.live_state(:'g1')::text) = 0, 'abgelehnte für andere unsichtbar');
:AS_BEAR
select public.t_ok(position('PERSONENBEZUG' in public.live_qa_view(:'s')::text) = 0, 'normaler Stand ohne ausgeblendeten Text');
select public.t_ok(exists (select 1 from jsonb_array_elements(public.live_qa_hidden(:'s')) x where x->>'id' = :'q5' and x->>'reason' = 'abgelehnt' and x->>'text' like 'PERSONENBEZUG%'), '„Ausgeblendete“ zeigt Text');
:AS_MELD
select public.t_err($$select public.live_question_redact('$$ || :'q5' || $$')$$, 'keine Berechtigung', 'niedrigere Stufe schwärzt nicht');
:AS_FREMD
select public.t_err($$select public.live_question_redact('$$ || :'q5' || $$')$$, 'keine Berechtigung', 'fremde Firma schwärzt nicht');
:OP
select set_config('allican.live_op', 'on', false) \gset
select public.t_err($$update public.live_questions set text = 'anderer Text' where id = '$$ || :'q5' || $$'$$, 'unveränderlich', 'Text fest');
select public.t_err($$update public.live_questions set text = 'anderer Text', redacted_at = now() where id = '$$ || :'q5' || $$'$$, 'unveränderlich', 'nur der Platzhalter');
select public.t_err($$update public.live_questions set text = '[Inhalt aus Datenschutz-/Moderationsgründen entfernt]', redacted_at = now() where id = '$$ || :'q2' || $$'$$, 'unveränderlich', 'nur ausgeblendete');
select set_config('allican.live_op', '', false) \gset
:AS_BEAR
select public.live_question_redact(:'q5');
select public.live_question_redact(:'q5');
select public.t_err($$select public.live_question_set('$$ || :'q5' || $$', 'einblenden')$$, 'geschwärzt', 'geschwärzt nicht einblendbar');
select public.t_err($$select public.live_question_takeover('$$ || :'q5' || $$', 'Q&A: egal')$$, 'freigegebene', 'geschwärzt nicht übernehmbar');
:OP
select public.t_ok((select text = '[Inhalt aus Datenschutz-/Moderationsgründen entfernt]' and redacted_at is not null from public.live_questions where id = :'q5'), 'Platzhalter');
select public.t_ok(not exists (select 1 from public.live_questions where text like '%PERSONENBEZUG%')
  and not exists (select 1 from public.audit_log a where to_jsonb(a)::text like '%PERSONENBEZUG%')
  and not exists (select 1 from public.measures m where to_jsonb(m)::text like '%PERSONENBEZUG%'), 'Originaltext nirgends mehr');
select set_config('allican.live_op', 'on', false) \gset
select public.t_err($$update public.live_questions set status = 'offen', hidden_source = '' where id = '$$ || :'q5' || $$'$$, 'unveränderlich', 'geschwärzte Zeile fest');
select public.t_err($$update public.live_question_votes set revoked_at = null where revoked_at is not null$$, 'nur zurücknehmen', 'Stimme nicht wiederbeleben');
select set_config('allican.live_op', '', false) \gset
select public.t_err($$update public.live_questions set status = 'offen' where id = '$$ || :'q2' || $$'$$, 'nur über die vorgesehenen', 'kein direktes Schreiben');
select public.t_err($$delete from public.live_questions$$, 'Löschen ist nicht erlaubt', 'Fragen nie löschen');
select public.t_err($$delete from public.live_question_votes$$, 'Löschen ist nicht erlaubt', 'Stimmen nie löschen');

-- ---------- Übernahme ----------
:AS_MELD
select public.t_err($$select public.live_question_takeover('$$ || :'q2' || $$', 'Q&A: Text')$$, 'keine Berechtigung', 'niedrigere Stufe übernimmt nicht');
:AS_BEAR
select public.live_question_takeover(:'q2', 'Leiter im Lager ersetzen', 'M. Muster', current_date + 14) as t \gset
select public.t_ok(:'t'::jsonb->>'code' like 'M-%', 'Kennung');
select public.t_ok((select title = 'Q&A: Leiter im Lager ersetzen' and ref_type = 'workshop' and phase = 'Workshop' and ref_id = :'s' from public.measures where id = (:'t'::jsonb->>'ref')::uuid), 'Maßnahme mit „Q&A:“');
select public.t_err($$select public.live_question_takeover('$$ || :'q2' || $$', 'noch einmal')$$, 'Schon übernommen', 'nur einmal');
select public.t_ok(exists (select 1 from jsonb_array_elements(public.live_qa_view(:'s')->'questions') x where x->>'id' = :'q2' and x->'link'->>'code' = :'t'::jsonb->>'code'), 'Markierung an der Frage');
:AS_SRV
select public.t_ok((public.live_question_withdraw(:'g2', :'q2'))->>'result' = 'phase', 'nach Übernahme nicht zurückziehen');

-- ---------- Limits je Person und Sitzung ----------
select public.live_question_add(:'g1', 'Limit Frage zwei') \gset
select public.live_question_add(:'g1', 'Limit Frage drei') \gset
select public.live_question_add(:'g1', 'Limit Frage vier') \gset
select public.t_ok((public.live_question_add(:'g1', 'Limit Frage fünf'))->>'result' = 'ok', 'fünfte Frage');
select public.t_ok((public.live_question_add(:'g1', 'Limit Frage sechs'))->>'result' = 'limit', '5 je Person');
select public.t_ok(public.live_state(:'g1')->'qa'->>'left' = '0', 'nichts mehr übrig');
:OP
select public.t_ok((select max_total = 100 and max_per_person = 5 from public.live_qa where session_id = :'s') and (select column_default = '10' from information_schema.columns where table_name = 'live_qa' and column_name = 'pause_seconds'), 'Standardlimits');
select id as p3 from public.live_participants where token_hash = :'g3' \gset
select set_config('allican.live_op', 'on', false) \gset
insert into public.live_questions (org_id, session_id, participant_id, no, text, status)
  select :'org_a', :'s', :'p3', 1000 + g, 'Auffüllen ' || g, 'wartet' from generate_series(1, 100 - (select count(*)::int from public.live_questions where session_id = :'s')) g;
select set_config('allican.live_op', '', false) \gset
:AS_SRV
select public.t_ok((public.live_question_add(:'g2', 'Die hundertunderste Frage'))->>'result' = 'voll', '100 je Sitzung');

-- ---------- Ende ----------
:AS_BEAR
select public.live_session_end(:'s');
select public.t_err($$select public.live_question_set('$$ || :'q2' || $$', 'beantwortet')$$, 'beendet', 'nach dem Ende kein Statuswechsel');
select public.t_err($$select public.live_qa_set_accepting('$$ || :'s' || $$', false)$$, 'beendet', 'nach dem Ende keine Einstellungen');
select public.t_ok(jsonb_array_length(public.live_qa_view(:'s')->'questions') >= 2, 'nach dem Ende lesbar');
:OP
select id as qw from public.live_questions where session_id = :'s' and status = 'wartet' order by no limit 1 \gset
:AS_BEAR
select public.live_question_set(:'qw', 'ablehnen');
select public.live_question_redact(:'qw');
:AS_SRV
select public.t_ok((public.live_question_add(:'g1', 'Zu spät gefragt'))->>'result' = 'beendet', 'nach dem Ende keine Frage');
select public.t_ok(public.live_state(:'g1')->>'state' = 'beendet' and not public.live_state(:'g1') ? 'qa', 'Gast: beendet, ohne Inhalte');

-- ---------- Audit und Härtung ----------
:OP
select public.t_ok(exists (select 1 from public.audit_log where entity_id = :'s' and text = 'Q&A angelegt (Freigabe-Modus an)'), 'Audit: angelegt');
select public.t_ok((select count(distinct text) from public.audit_log where entity_id = :'s' and text in ('Freigabe-Modus ausgeschaltet', 'Freigabe-Modus eingeschaltet',
  'Annahme von Fragen geschlossen', 'Annahme von Fragen geöffnet', 'Frage 1 freigegeben', 'Frage 1 als beantwortet markiert', 'Frage 1 wieder geöffnet',
  'Frage 1 ausgeblendet', 'Frage 1 wieder eingeblendet', 'Frage 5 abgelehnt', 'Frage 5 geschwärzt')) = 11, 'Audit: Moderationsschritte');
select public.t_ok(exists (select 1 from public.audit_log where entity_id = :'s' and text like 'Frage 2 als Maßnahme M-% übernommen'), 'Audit: Übernahme');
select public.t_ok(exists (select 1 from public.audit_log where entity_id = :'s' and text like 'Q&A beendet: 100 Fragen (%'), 'Audit: Ende mit Zählern');
select public.t_ok(not exists (select 1 from public.audit_log a where entity_id = :'s' and (to_jsonb(a)::text ~ 'GEHEIM|Sofort sichtbar|Limit Frage|PERSONENBEZUG|Auffüllen|participant_id')), 'Audit ohne Fragentext und Absender');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');
select public.t_ok(not exists (select 1 from pg_proc where (proname ~ '^live_(qa|question)' or proname in ('live_state', 'measures_workshop_ref'))
  and (has_function_privilege('anon', oid, 'execute') or not coalesce(proconfig::text, '') like '%search_path=public, pg_temp%')), 'fester search_path, kein anon');
select 'Alle Tests bestanden (4e-1 Anonyme Q&A)';
