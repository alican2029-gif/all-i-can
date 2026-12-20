-- Verhaltenstests Phase E, 7a (Feature-Flags je Firma: Standard, Lesen/Ändern, Abhängigkeiten, Audit, Sperren für neue Daten). Läuft nach H4.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ADMIN 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_TAB   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000d8b1","role":"authenticated","session_id":"sess-d8-1"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'
\set AS_SRV   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
select id as org_b from public.organizations where id <> :ORG_A order by created_at limit 1 \gset
\set ORG_B '''':org_b''''
-- Ausgangslage normieren (die KI-Schalter hängen vom Ende von H2/H4 ab)
update public.org_settings set ai_live_content = false, ai_asset_chat = false where org_id = :ORG_A;
select count(*) as n_cat from public.feature_catalog() \gset
select count(*) as n_aud0 from public.audit_log where org_id = :ORG_A and entity_type = 'settings' \gset
select count(*) filter (where text = 'Firmenschalter „Anlagen-KI am Tablet“ eingeschaltet') as n_ai1, count(*) filter (where text = 'Firmenschalter „KI darf Live-Inhalte auswerten“ eingeschaltet') as n_ai2 from public.audit_log where org_id = :ORG_A and entity_type = 'settings' \gset

-- ---------- 1. Katalog und Standardwerte ----------
select public.t_ok(not exists (select 1 from public.app_areas a where not exists (select 1 from public.feature_catalog() c where c.key = a.key)), 'jeder Bereich (app_areas) steht im Katalog');
select public.t_ok(not exists (select 1 from public.feature_catalog() c where c.key not like 'ai\_%' and c.key not in ('pruef_lager', 'zeugnis', 'erstpruefung') and not exists (select 1 from public.app_areas a where a.key = c.key)), 'jeder Modul-Schlüssel ist ein Bereich (Teil-Flags pruef_lager, zeugnis, erstpruefung ausgenommen)');
select public.t_ok((select count(*) = 43 from public.feature_catalog() c where c.key not like 'ai\_%') and :n_cat = 45, 'Katalog: 40 Bereiche + Teil-Flags pruef_lager, zeugnis und erstpruefung + 2 KI-Schalter');
select public.t_ok((select array_agg(key order by key) from public.feature_catalog() where never_off) = array['auswahllisten', 'einstellungen', 'profil', 'start', 'verwaltung'], 'Nie-aus-Liste: Start, Profil, Verwaltung, Einstellungen, Auswahllisten');
select public.t_ok(not exists (select 1 from public.feature_catalog() c where c.key not like 'ai\_%' and c.key <> 'erstpruefung' and not c.def), 'Standard: alle Module an (außer dem Teil-Flag Abteilungs-Erstprüfung)');
select public.t_ok((select not def from public.feature_catalog() where key = 'erstpruefung'), 'Standard: Abteilungs-Erstprüfung aus');
select public.t_ok((select not def from public.feature_catalog() where key = 'ai_live_content') and (select not def from public.feature_catalog() where key = 'ai_asset_chat'), 'Standard: KI-Schalter aus');
select public.t_ok(not exists (select 1 from public.feature_catalog() c cross join unnest(c.requires) r where not exists (select 1 from public.feature_catalog() x where x.key = r)), 'Voraussetzungen zeigen auf bekannte Schlüssel');
select public.t_ok(not exists (select 1 from public.feature_catalog() c cross join unnest(c.requires) r where r = c.key), 'keine Voraussetzung auf sich selbst');
select public.t_ok(not exists (select 1 from public.feature_catalog() c cross join unnest(c.requires) r join public.feature_catalog() x on x.key = r and x.never_off), 'Voraussetzungen sind keine Nie-aus-Bereiche (sonst sinnlos)');
select public.t_ok((select feature_flags = '{}'::jsonb from public.org_settings where org_id = :ORG_A), 'bestehende Firma: feature_flags leer, nichts verschwindet (kein Backfill)');
select public.t_ok((select bool_and(public.feature_value(:ORG_A, c.key)) from public.feature_catalog() c where c.key not like 'ai\_%' and c.key <> 'erstpruefung'), 'bestehende Firma: alle Module an (außer Erstprüfung)');
select public.t_ok(not public.feature_value(:ORG_A, 'ai_live_content') and not public.feature_value(:ORG_A, 'ai_asset_chat'), 'bestehende Firma: KI-Schalter aus');
select public.t_ok(public.feature_value('00000000-0000-0000-0000-00000000dead', 'kosten') and not public.feature_value('00000000-0000-0000-0000-00000000dead', 'ai_asset_chat'), 'Firma ohne Einstellungszeile: Standardwerte');
select public.t_ok(public.feature_value(:ORG_A, 'gibt-es-nicht'), 'unbekannter Schlüssel (nicht schaltbar) = offen');

-- ---------- 2. Lesen ----------
:AS_HOST
select public.feature_flags_get(:ORG_A) as fl \gset
select public.t_ok((select count(*) = 45 from jsonb_object_keys(:'fl'::jsonb)) and (:'fl'::jsonb->>'kosten')::boolean and not (:'fl'::jsonb->>'ai_asset_chat')::boolean, 'Host liest alle Schalter mit Standardwerten');
:AS_LES
select public.t_ok((public.feature_flags_get(:ORG_A)->>'kosten')::boolean and public.feature_on(:ORG_A, 'kosten'), 'Leser liest die Schalter');
:AS_TAB
select public.t_ok((public.feature_flags_get(:ORG_A)->>'kosten')::boolean and public.feature_on(:ORG_A, 'kosten'), 'Tablet-Konto liest die Schalter');
:AS_FREMD
select public.t_err($$select public.feature_flags_get('$$ || :'org_a' || $$')$$, 'Keine Berechtigung', 'fremde Firma: Lesen abgelehnt');
select public.t_ok(not public.feature_on(:ORG_A, 'kosten'), 'fremde Firma: feature_on = aus');
:AS_ANON
select public.t_err($$select public.feature_flags_get('$$ || :'org_a' || $$')$$, 'permission denied', 'anon: Lesen abgelehnt');
select public.t_err($$select public.feature_on('$$ || :'org_a' || $$', 'kosten')$$, 'permission denied', 'anon: feature_on abgelehnt');
select public.t_err($$select public.area_open('$$ || :'org_a' || $$', 'kosten')$$, 'permission denied', 'anon: area_open abgelehnt');
select public.t_err($$select public.feature_flag_set('$$ || :'org_a' || $$', 'kosten', false)$$, 'permission denied', 'anon: Ändern abgelehnt');
select public.t_err($$select * from public.feature_catalog()$$, 'permission denied', 'anon: Katalog nicht direkt');
:AS_SRV
select public.t_ok((public.feature_flags_get(:ORG_A)->>'kosten')::boolean and public.feature_on(:ORG_A, 'kosten'), 'service_role (Server-Routen) liest die Schalter');

-- ---------- 3. Ändern nur Host/Administrator ----------
:AS_TAB
select public.t_err($$select public.feature_flag_set('$$ || :'org_a' || $$', 'kosten', false)$$, 'nur Host und Administratoren', 'Tablet ändert nicht');
:AS_LES
select public.t_err($$select public.feature_flag_set('$$ || :'org_a' || $$', 'kosten', false)$$, 'nur Host und Administratoren', 'Leser ändert nicht');
:AS_BEAR
select public.t_err($$select public.feature_flag_set('$$ || :'org_a' || $$', 'kosten', false)$$, 'nur Host und Administratoren', 'Bearbeiter ändert nicht');
:AS_FREI
select public.t_err($$select public.feature_flag_set('$$ || :'org_a' || $$', 'kosten', false)$$, 'nur Host und Administratoren', 'Freigeber ändert nicht');
:AS_FREMD
select public.t_err($$select public.feature_flag_set('$$ || :'org_a' || $$', 'kosten', false)$$, 'nur Host und Administratoren', 'fremde Firma ändert nicht');
:AS_ADMIN
select public.t_err($$select public.feature_flag_set('$$ || :'org_a' || $$', 'gibt-es-nicht', false)$$, 'Unbekannter Schalter', 'unbekannter Schalter abgelehnt');
select public.t_err($$select public.feature_flag_set('$$ || :'org_a' || $$', 'kosten', null)$$, 'Wert fehlt', 'Wert null abgelehnt');
select public.t_err($$select public.feature_flag_set('$$ || :'org_a' || $$', 'start', false)$$, 'nicht ausschalten', 'Start nie aus');
select public.t_err($$select public.feature_flag_set('$$ || :'org_a' || $$', 'verwaltung', false)$$, 'nicht ausschalten', 'Verwaltung nie aus');
select public.t_err($$select public.feature_flag_set('$$ || :'org_a' || $$', 'profil', false)$$, 'nicht ausschalten', 'Profil nie aus');
select public.t_err($$select public.feature_flag_set('$$ || :'org_a' || $$', 'einstellungen', false)$$, 'nicht ausschalten', 'Einstellungen nie aus');
select public.t_err($$select public.feature_flag_set('$$ || :'org_a' || $$', 'auswahllisten', false)$$, 'nicht ausschalten', 'Auswahllisten nie aus');
select public.t_ok((public.feature_flag_set(:ORG_A, 'start', true)->>'start')::boolean, 'Nie-aus-Bereich einschalten: nichts zu tun, kein Fehler');

-- direkte Änderungen am Weg vorbei
select public.t_err($$update public.org_settings set feature_flags = '{"kosten": false}' where org_id = '$$ || :'org_a' || $$'$$, 'nur über feature_flag_set', 'Administrator schreibt feature_flags nicht direkt');
:OP
select public.t_err($$update public.org_settings set feature_flags = '{"kosten": false}' where org_id = '$$ || :'org_a' || $$'$$, 'nur über feature_flag_set', 'auch SQL/Betreiber nicht direkt');
select public.t_err($$update public.org_settings set feature_flags = '{"start": false}' where org_id = '$$ || :'org_a' || $$'$$, 'nur über feature_flag_set|nicht ausschalten|check', 'Nie-aus-Schlüssel nicht direkt');
select set_config('allican.feature_write', 'on', false);
select public.t_err($$update public.org_settings set feature_flags = '{"start": false}' where org_id = '$$ || :'org_a' || $$'$$, 'org_settings_feature_flags_check', 'Prüfregel: Nie-aus-Schlüssel mit „aus“ unzulässig');
select public.t_err($$update public.org_settings set feature_flags = '{"unbekannt": true}' where org_id = '$$ || :'org_a' || $$'$$, 'org_settings_feature_flags_check', 'Prüfregel: unbekannter Schlüssel');
select public.t_err($$update public.org_settings set feature_flags = '{"kosten": "nein"}' where org_id = '$$ || :'org_a' || $$'$$, 'org_settings_feature_flags_check', 'Prüfregel: Wert muss boolean sein');
select public.t_err($$update public.org_settings set feature_flags = '{"ai_asset_chat": true}' where org_id = '$$ || :'org_a' || $$'$$, 'org_settings_feature_flags_check', 'Prüfregel: KI-Schalter nie im JSON');
select public.t_err($$update public.org_settings set feature_flags = '[1]' where org_id = '$$ || :'org_a' || $$'$$, 'org_settings_feature_flags_check', 'Prüfregel: Objekt erforderlich');
select set_config('allican.feature_write', '', false);
select public.t_ok((select feature_flags = '{}'::jsonb from public.org_settings where org_id = :ORG_A), 'nach allen Fehlversuchen unverändert');

-- ---------- 4. Ändern, Audit mit altem und neuem Zustand ----------
:AS_ADMIN
select public.feature_flag_set(:ORG_A, 'kosten', false) as r1 \gset
select public.t_ok(not (:'r1'::jsonb->>'kosten')::boolean and (:'r1'::jsonb->>'fehler')::boolean, 'Admin schaltet „Kosten“ aus, andere bleiben an');
select public.t_ok(not public.feature_on(:ORG_A, 'kosten') and not public.area_open(:ORG_A, 'kosten') and public.area_allowed(:ORG_A, 'kosten'), 'feature_on/area_open aus, area_allowed (Rechte) unverändert');
:OP
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'settings' and text = 'Modul „Fehlerkosten & Einsparungen“ ausgeschaltet'
                       and changes = '{"kosten": {"old": true, "new": false}}'::jsonb and by_level = 'admin') = 1, 'genau ein Audit-Eintrag mit altem und neuem Zustand');
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'settings') = :n_aud0 + 1, 'sonst kein weiterer Audit-Eintrag');
select public.t_ok((select count(*) from public.master_data_log where org_id = :ORG_A and entity = 'settings' and (new_data->'feature_flags') = '{"kosten": false}'::jsonb) = 1, 'Stammdaten-Protokoll hält den Zustand ebenfalls fest');
:AS_HOST
select public.feature_flag_set(:ORG_A, 'kosten', false) as r2 \gset
:OP
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'settings') = :n_aud0 + 1, 'unveränderter Wert: kein neuer Audit-Eintrag');
:AS_HOST
select public.feature_flag_set(:ORG_A, 'kosten', true) as r3 \gset
select public.t_ok((:'r3'::jsonb->>'kosten')::boolean and public.feature_on(:ORG_A, 'kosten'), 'Host schaltet „Kosten“ wieder ein');
:OP
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'settings' and text = 'Modul „Fehlerkosten & Einsparungen“ eingeschaltet'
                       and changes = '{"kosten": {"old": false, "new": true}}'::jsonb and by_level = 'host') = 1, 'Wiedereinschalten: eigener Eintrag mit old/new');
select public.t_ok((select ok from public.audit_verify(:ORG_A)) and (select ok from public.master_data_verify(:ORG_A)), 'Audit-Ketten gültig');

-- ---------- 5. Abhängigkeiten ----------
:AS_ADMIN
select public.t_err($$select public.feature_flag_set('$$ || :'org_a' || $$', 'dokumente', false)$$, 'Prüfkarten an der Maschine', 'Dokumente aus: Prüfkarten hängen daran (Liste der abhängigen Module)');
select public.t_err($$select public.feature_flag_set('$$ || :'org_a' || $$', 'capa', false)$$, 'abhängige Module aktiv.*(Fehleraufnahme|Fehlerkosten)', 'Maßnahmen aus: abhängige Module genannt');
select public.t_err($$select public.feature_flag_set('$$ || :'org_a' || $$', 'schulungen', false)$$, 'Lehrlingsplan', 'Schulungen aus: Lehrlingsplan hängt daran');
select public.feature_flag_set(:ORG_A, 'karten', false) as x \gset
select public.feature_flag_set(:ORG_A, 'dokumente', false) as x \gset
select public.t_ok(not public.feature_on(:ORG_A, 'dokumente') and not public.feature_on(:ORG_A, 'karten'), 'erst abhängiges Modul aus, dann Voraussetzung aus');
select public.t_err($$select public.feature_flag_set('$$ || :'org_a' || $$', 'karten', true)$$, 'braucht zuerst: Dokumente', 'abhängiges Modul an bei ausgeschalteter Voraussetzung abgelehnt');
select public.feature_flag_set(:ORG_A, 'dokumente', true) as x \gset
select public.feature_flag_set(:ORG_A, 'karten', true) as x \gset
select public.t_ok(public.feature_on(:ORG_A, 'dokumente') and public.feature_on(:ORG_A, 'karten'), 'in richtiger Reihenfolge wieder an');

-- ---------- 6. Bestehende KI-Schalter über dieselben Helper ----------
:AS_TAB
select public.t_err($$select public.feature_flag_set('$$ || :'org_a' || $$', 'ai_asset_chat', true)$$, 'nur Host und Administratoren', 'Tablet schaltet KI nicht');
:AS_ADMIN
select public.feature_flag_set(:ORG_A, 'ai_asset_chat', true) as x \gset
select public.t_ok(public.feature_on(:ORG_A, 'ai_asset_chat') and (select ai_asset_chat from public.org_settings where org_id = :ORG_A) and (public.feature_flags_get(:ORG_A)->>'ai_asset_chat')::boolean, 'ai_asset_chat: Spalte, feature_on und feature_flags_get stimmen überein');
select public.t_ok((select not (feature_flags ? 'ai_asset_chat') from public.org_settings where org_id = :ORG_A), 'KI-Schalter liegen nie im JSON');
select public.t_err($$select public.feature_flag_set('$$ || :'org_a' || $$', 'anlagen', false)$$, 'Anlagen-KI am Tablet', 'Anlagen aus: Anlagen-KI hängt daran');
select public.feature_flag_set(:ORG_A, 'ai_live_content', true) as x \gset
select public.t_ok(public.feature_on(:ORG_A, 'ai_live_content') and (select ai_live_content from public.org_settings where org_id = :ORG_A), 'ai_live_content über feature_flag_set eingeschaltet');
select public.t_err($$select public.feature_flag_set('$$ || :'org_a' || $$', 'live', false)$$, 'KI darf Live-Inhalte auswerten', 'Live aus: Live-KI hängt daran');
:OP
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'settings' and text = 'Firmenschalter „Anlagen-KI am Tablet“ eingeschaltet' and changes = '{"ai_asset_chat": {"old": false, "new": true}}'::jsonb) = :n_ai1 + 1, 'KI-Schalter: genau ein Audit-Eintrag mit old/new (kein doppelter)');
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'settings' and text = 'Firmenschalter „KI darf Live-Inhalte auswerten“ eingeschaltet' and changes = '{"ai_live_content": {"old": false, "new": true}}'::jsonb) = :n_ai2 + 1, 'Live-KI-Schalter: genau ein Audit-Eintrag mit old/new');
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'settings') = :n_aud0 + 8, 'Audit-Einträge insgesamt: Kosten aus/an, 4 Abhängigkeits-Umschaltungen, zwei KI-Schalter ein (kein Doppeleintrag)');
-- der bisherige Weg (Spalte direkt, Administrator) funktioniert weiter
:AS_ADMIN
update public.org_settings set ai_asset_chat = false where org_id = :ORG_A;
select public.t_ok(not public.feature_on(:ORG_A, 'ai_asset_chat'), 'bisheriger Weg (Spalte direkt) wirkt weiter auf feature_on');
update public.org_settings set ai_asset_chat = true where org_id = :ORG_A;
select public.feature_flag_set(:ORG_A, 'ai_live_content', false) as x \gset
select public.feature_flag_set(:ORG_A, 'ai_asset_chat', false) as x \gset
select public.t_ok(not public.feature_on(:ORG_A, 'ai_live_content') and not public.feature_on(:ORG_A, 'ai_asset_chat'), 'KI-Schalter wieder aus');

-- ---------- 7. Sperren für neue Daten (nur Aus/An, nichts gelöscht) ----------
:OP
select id as wp from public.workplaces where org_id = :ORG_A and name = 'Test D8 Presse' \gset
insert into public.workplaces (org_id, team, name) values (:ORG_A, 'Montage', 'Test H5 Platz 2') on conflict do nothing;
select id as wp2 from public.workplaces where org_id = :ORG_A and name = 'Test H5 Platz 2' \gset
select id as as1 from public.assets where org_id = :ORG_A and nr = 'AN-D81' \gset
select id as emp from public.employees where org_id = :ORG_A and personal_nr = '8804' \gset
insert into public.defects (org_id, error_type, location, description) values (:ORG_A, 'Kratzer', 'Montage', 'Test H5 Kosten') returning id as dfct \gset
\set ITEMS '''[{"id":"q1","text":"Ist der Arbeitsplatz sauber?","hint":"","type":"ok_nok","unit":"","min":null,"max":null,"layers":[1,2],"picto":"","critical":false,"photoOnNok":false}]'''
select (select count(*) from public.checklists where org_id = :ORG_A) as n_cl, (select count(*) from public.asset_manual_excerpts) as n_ex, (select count(*) from public.team_posts) as n_tp \gset

-- 7a Live-Sitzungen (Anlegen, Moderieren, Gast-Beitritt)
:AS_BEAR
select public.live_session_create(:ORG_A, 'T-H5 Live eins') as ls \gset
select (:'ls'::jsonb)->>'code' as lcode, (:'ls'::jsonb)->>'id' as lid \gset
:AS_SRV
select public.live_join(:'lcode', (md5('h5-a') || md5('h5-a2'))) as j1 \gset
select public.t_ok((:'j1'::jsonb)->>'result' = 'ok', 'Live an: Gast tritt bei');
:AS_ADMIN
select public.feature_flag_set(:ORG_A, 'live', false) as x \gset
:AS_BEAR
select public.t_err($$select public.live_session_create('$$ || :'org_a' || $$', 'T-H5 Live zwei')$$, 'Live-Sitzungen starten', 'Live aus: keine neue Sitzung');
select public.t_err($$select public.live_session_end('$$ || :'lid' || $$')$$, 'Berechtigung|nicht gefunden|starten|moderieren', 'Live aus: Moderation gesperrt');
:AS_SRV
select public.t_err($$select public.live_join('$$ || :'lcode' || $$', (md5('h5-b') || md5('h5-b2')))$$, 'nicht aktiviert', 'Live aus: Gast-Beitritt gesperrt');
:OP
select public.t_err($$insert into public.live_participants (org_id, session_id, no, nickname, token_hash) select org_id, session_id, 98, 'x', (md5('h5-e') || md5('h5-e2')) from public.live_participants limit 1$$, 'nicht aktiviert', 'Live aus: Tabellensperre gilt auch für SQL/Betreiber');
do $$ declare ok boolean := false; begin
  begin insert into public.live_participants (org_id, session_id, no, nickname, token_hash) select org_id, session_id, 99, 'x', (md5('h5-d') || md5('h5-d2')) from public.live_participants limit 1;
  exception when sqlstate 'AF001' then ok := true; end;
  if not ok then raise exception 'TEST FEHLGESCHLAGEN: Sonderfehlercode AF001 fehlt'; end if;
end $$;
:AS_SRV
select public.t_ok(public.live_state((md5('h5-a') || md5('h5-a2'))) is not null, 'Live aus: bisheriger Gast liest seinen Stand weiter');
:AS_BEAR
select public.t_ok((select count(*) >= 1 from public.live_sessions where id = :'lid'), 'Live aus: alte Sitzungen bleiben lesbar');
select public.t_ok((select count(*) >= 1 from public.audit_log where org_id = :ORG_A and entity_type = 'live'), 'Live aus: Audit-Historie bleibt sichtbar');
:AS_ADMIN
select public.feature_flag_set(:ORG_A, 'live', true) as x \gset
:AS_BEAR
select (public.live_session_create(:ORG_A, 'T-H5 Live zwei')) is not null as ok2 \gset
select public.t_ok(:'ok2', 'Live wieder an: Sitzung anlegbar');
:AS_SRV
select public.t_ok((public.live_join(:'lcode', (md5('h5-b') || md5('h5-b2'))))->>'result' = 'ok', 'Live wieder an: Gast tritt bei');

-- 7b Anlagen-KI (Kontext, Auszug speichern/freigeben, Protokoll)
:AS_BEAR
select public.asset_excerpt_save(:ORG_A, :'as1', 'Test H5 Handbuch-Auszug: Vor Arbeitsbeginn die Schutzhaube schließen und den Not-Halt prüfen.') as exc \gset
:AS_ADMIN
select public.feature_flag_set(:ORG_A, 'ai_asset_chat', true) as x \gset
select public.t_ok(public.asset_ai_context(:ORG_A, :'as1')->>'result' = 'ok', 'Anlagen an, KI an: Kontext liefert „ok“');
select public.feature_flag_set(:ORG_A, 'ai_asset_chat', false) as x \gset
select public.feature_flag_set(:ORG_A, 'anlagen', false) as x \gset
select public.t_ok(public.asset_ai_context(:ORG_A, :'as1')->>'result' = 'recht', 'Anlagen aus: Kontext verweigert');
:AS_BEAR
select public.t_err($$select public.asset_excerpt_save('$$ || :'org_a' || $$', '$$ || :'as1' || $$', 'Test H5 zweiter Entwurf mit genug Zeichen für die Prüfung.')$$, 'nicht aktiviert', 'Anlagen aus: Auszug speichern gesperrt');
:AS_ADMIN
select public.t_err($$select public.asset_excerpt_release('$$ || :'org_a' || $$', '$$ || :'exc' || $$')$$, 'nicht aktiviert', 'Anlagen aus: Auszug freigeben gesperrt');
:OP
select set_config('allican.ailog_op', 'on', false);
select public.t_err($$insert into public.asset_ai_log (org_id, asset_id, asset_nr, question, answer, lang, outcome, provider) values ('$$ || :'org_a' || $$', '$$ || :'as1' || $$', 'AN-D81', 'f', 'a', 'de', 'answered', 'n8n')$$, 'nicht aktiviert', 'Anlagen aus: kein neues KI-Protokoll');
select set_config('allican.ailog_op', '', false);
:AS_BEAR
select public.t_ok((select count(*) from public.asset_manual_excerpts) >= :n_ex, 'Anlagen aus: Auszüge nicht gelöscht, weiter lesbar');
:AS_ADMIN
select public.feature_flag_set(:ORG_A, 'anlagen', true) as x \gset
select public.asset_excerpt_release(:ORG_A, :'exc') as rel \gset
select public.t_ok((select status = 'gueltig' from public.asset_manual_excerpts where id = :'exc'), 'Anlagen wieder an: Auszug freigeben möglich');

-- 7c Checklisten und LPA (Anlegen, Ausführen)
:AS_BEAR
insert into public.checklists (org_id, kind, title, draft_items) values (:ORG_A, 'lpa', 'T-H5 LPA', :ITEMS::jsonb) returning id as cl \gset
:AS_ADMIN
select (public.checklist_release(:'cl')).id as clv \gset
:AS_BEAR
select (public.lpa_start(:'cl', :'wp', 1)).id as run \gset
select public.t_ok(:'run' is not null, 'LPA an: Durchgang startet');
:AS_ADMIN
select public.feature_flag_set(:ORG_A, 'lpa', false) as x \gset
:AS_BEAR
select public.t_err($$select public.lpa_start('$$ || :'cl' || $$', '$$ || :'wp2' || $$', 2)$$, 'nicht aktiviert', 'LPA aus: neuer Durchgang gesperrt');
select public.t_err($$select public.lpa_answer('$$ || :'run' || $$', 'q1', 'ok')$$, 'nicht aktiviert', 'LPA aus: Antwort gesperrt');
:AS_ADMIN
select public.feature_flag_set(:ORG_A, 'checklisten', false) as x \gset
:AS_BEAR
select public.t_err($$insert into public.checklists (org_id, kind, title, draft_items) values ('$$ || :'org_a' || $$', 'lpa', 'T-H5 zweite Liste', '$$ || :ITEMS || $$'::jsonb)$$, 'nicht aktiviert', 'Checklisten aus: keine neue Checkliste');
select public.t_ok((select count(*) from public.checklists where org_id = :ORG_A) = :n_cl + 1, 'Checklisten aus: vorhandene bleiben lesbar und unverändert');
:AS_ADMIN
select public.feature_flag_set(:ORG_A, 'checklisten', true) as x \gset
select public.feature_flag_set(:ORG_A, 'lpa', true) as x \gset
:AS_BEAR
select public.t_ok((public.lpa_answer(:'run', 'q1', 'ok')).result = 'ok', 'LPA wieder an: Antwort möglich');

-- 7d Schichtübergabe
select (public.handover_open(:ORG_A, 'arbeitsplatz', :'wp')).id as ho \gset
select public.t_ok(:'ho' is not null, 'Übergabe an: öffnen möglich');
:AS_ADMIN
select public.feature_flag_set(:ORG_A, 'uebergabe', false) as x \gset
:AS_BEAR
select public.t_err($$select public.handover_open('$$ || :'org_a' || $$', 'arbeitsplatz', '$$ || :'wp2' || $$')$$, 'nicht aktiviert', 'Übergabe aus: keine neue Übergabe');
:OP
select public.t_ok(not public.notify_push(:ORG_A, '00000000-0000-0000-0000-0000000000a4', 'uebergabe_offen', 'T-H5', 'b', '/x', 'uebergabe', 'h5', 'h5-dk1'), 'Übergabe aus: keine Erinnerung (ohne Fehler)');
:AS_ADMIN
select public.feature_flag_set(:ORG_A, 'uebergabe', true) as x \gset
:OP
select public.t_ok(public.notify_push(:ORG_A, '00000000-0000-0000-0000-0000000000a4', 'uebergabe_offen', 'T-H5', 'b', '/x', 'uebergabe', 'h5', 'h5-dk1'), 'Übergabe wieder an: Erinnerung entsteht');

-- 7e Team-Board
:AS_FREI
select (public.team_post_publish(:ORG_A, 'erfolg', 'T-H5 Rüstzeit halbiert', '', 'Montage')).id is not null as tp \gset
select public.t_ok(:'tp', 'Team-Board an: Beitrag möglich');
:AS_ADMIN
select public.feature_flag_set(:ORG_A, 'team', false) as x \gset
:AS_FREI
select public.t_err($$select public.team_post_publish('$$ || :'org_a' || $$', 'erfolg', 'T-H5 Zweiter Erfolg', '', 'Montage')$$, 'nicht aktiviert', 'Team-Board aus: kein neuer Beitrag');
:AS_ADMIN
select public.feature_flag_set(:ORG_A, 'team', true) as x \gset

-- 7f Lehrlingsplan
:AS_FREI
select (public.apprentice_create(:ORG_A, :'emp', 'Metalltechnik', current_date - 100, current_date + 900, '00000000-0000-0000-0000-0000000000a4')).id as apid \gset
select public.t_ok(:'apid' is not null, 'Lehrlingsplan an: Ausbildung anlegbar');
:AS_ADMIN
select public.feature_flag_set(:ORG_A, 'lehrlinge', false) as x \gset
:AS_FREI
select public.t_err($$select public.apprentice_feedback_add('$$ || :'apid' || $$', current_date, 'Gut gelernt', 'Ziel: Messen')$$, 'nicht aktiviert', 'Lehrlingsplan aus: kein neues Gespräch');
:AS_ADMIN
select public.feature_flag_set(:ORG_A, 'lehrlinge', true) as x \gset

-- 7g Fehlerkosten
:AS_BEAR
insert into public.quality_costs (org_id, kind, ref_type, ref_id, cost_type, basis, qty, rate, cost_date) values (:ORG_A, 'fehler', 'defect', :'dfct', 'pauschale', 'betrag', 10, 1, current_date);
select public.t_ok((select count(*) = 1 from public.quality_costs where ref_id = :'dfct'), 'Kosten an: Buchung möglich');
:AS_ADMIN
select public.feature_flag_set(:ORG_A, 'kosten', false) as x \gset
:AS_BEAR
select public.t_err($$insert into public.quality_costs (org_id, kind, ref_type, ref_id, cost_type, basis, qty, rate, cost_date) values ('$$ || :'org_a' || $$', 'fehler', 'defect', '$$ || :'dfct' || $$', 'pauschale', 'betrag', 20, 1, current_date)$$, 'nicht aktiviert', 'Kosten aus: keine neue Buchung');
select public.t_ok((select count(*) = 1 from public.quality_costs where ref_id = :'dfct'), 'Kosten aus: vorhandene Buchung unverändert lesbar');
:AS_ADMIN
select public.feature_flag_set(:ORG_A, 'kosten', true) as x \gset
:AS_BEAR
insert into public.quality_costs (org_id, kind, ref_type, ref_id, cost_type, basis, qty, rate, cost_date) values (:ORG_A, 'fehler', 'defect', :'dfct', 'pauschale', 'betrag', 30, 1, current_date);
select public.t_ok((select count(*) = 2 from public.quality_costs where ref_id = :'dfct'), 'Kosten wieder an: Buchung möglich');

-- 7h Alle geschützten Tabellen tragen die Sperre; nichts wurde gelöscht
:OP
select public.t_ok((select count(*) = 23 from pg_trigger t where t.tgname = 'aa_feature_guard' and not t.tgisinternal), 'Sperre auf 23 Fachtabellen');
select public.t_ok((select count(*) from public.team_posts) >= :n_tp and (select count(*) from public.checklists where org_id = :ORG_A) = :n_cl + 1, 'Zähler: nichts gelöscht');
select public.t_ok(not public.feature_value(:ORG_A, 'ai_asset_chat') and public.feature_value(:ORG_A, 'live'), 'Endzustand: Module an, KI aus');

-- ---------- 8. Betreiber und fremde Firma ----------
:AS_HOST
select public.t_err($$select public.feature_flag_set('$$ || :'org_b' || $$', 'kosten', false)$$, 'nur Host und Administratoren', 'Host der einen Firma ändert die andere nicht');
:AS_SRV
select public.feature_flag_set(:ORG_A, 'kosten', false) as x \gset
select public.t_ok(not public.feature_on(:ORG_A, 'kosten'), 'Betreiber (service_role) darf ändern');
select public.feature_flag_set(:ORG_A, 'kosten', true) as x \gset
:OP
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'settings' and by_level = 'operator' and text like 'Modul „Fehlerkosten%') = 2, 'Betreiber-Änderung im Audit-Trail');
-- Aufräumen: feature_flags zurück auf den Auslieferungszustand
select set_config('allican.feature_write', 'on', false);
update public.org_settings set feature_flags = '{}' where org_id = :ORG_A;
select set_config('allican.feature_write', '', false);
select public.t_ok((select bool_and(public.feature_value(:ORG_A, c.key)) from public.feature_catalog() c where c.key not like 'ai\_%' and c.key <> 'erstpruefung'), 'Aufgeräumt: alle Module an (außer Erstprüfung)');

-- ---------- 9. Härtung ----------
select public.t_ok(not exists (select 1 from pg_proc where proname in ('feature_catalog', 'feature_flags_error', 'feature_value', 'feature_flags_merged', 'feature_on', 'feature_flags_get', 'area_open', 'feature_flag_set', 'org_settings_feature_guard', 'feature_table_guard', 'live_can_moderate', 'asset_ai_context', 'notify_push')
  and pronamespace = 'public'::regnamespace and (has_function_privilege('anon', oid, 'execute') or not coalesce(proconfig::text, '') like '%search_path=public%')), 'fester search_path, kein anon');
select public.t_ok(not has_function_privilege('authenticated', 'public.feature_value(uuid, text)', 'execute') and not has_function_privilege('authenticated', 'public.feature_flags_merged(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.feature_table_guard()', 'execute') and not has_function_privilege('authenticated', 'public.org_settings_feature_guard()', 'execute'), 'interne Funktionen für authenticated gesperrt');
select public.t_ok(has_function_privilege('authenticated', 'public.feature_on(uuid, text)', 'execute') and has_function_privilege('authenticated', 'public.feature_flags_get(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.feature_flag_set(uuid, text, boolean)', 'execute') and has_function_privilege('service_role', 'public.feature_on(uuid, text)', 'execute'), 'App-Funktionen für authenticated und service_role');
select public.t_ok((select ok from public.audit_verify(:ORG_A)) and (select ok from public.master_data_verify(:ORG_A)), 'Audit-Ketten gültig');
select 'Alle Tests bestanden (H5 Feature-Flags)';
