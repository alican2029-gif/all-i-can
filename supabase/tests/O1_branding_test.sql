-- Verhaltenstests 7b-1 (Erscheinungsbild: Akzentfarbe, Logo mit Signaturprüfung, Rechte, Audit ohne Base64, anon/Fremde). Läuft nach N1.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

\set OP       'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set AS_HOST  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}'', false); set role authenticated;'
\set AS_ADMIN 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREI  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}'', false); set role authenticated;'
\set AS_BEAR  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}'', false); set role authenticated;'
\set AS_MELD  'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}'', false); set role authenticated;'
\set AS_LES   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000a6","role":"authenticated"}'', false); set role authenticated;'
\set AS_FREMD 'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}'', false); set role authenticated;'
\set AS_TAB   'reset role; select set_config(''request.jwt.claims'', ''{"sub":"00000000-0000-0000-0000-00000000d8b1","role":"authenticated","session_id":"sess-d8-1"}'', false); set role authenticated;'
\set AS_ANON  'reset role; select set_config(''request.jwt.claims'', '''', false); set role anon;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''
select extract(year from public.org_today(:ORG_A))::int as yr \gset

-- Test-Bilder: 1×1-PNG (echt), JPEG-Gerüst (Signatur FFD8FF … FFD9), Fälschungen
\set PNG 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
select encode('\xffd8ffe000104a4649460001010000010001000000000000000000000000ffd9'::bytea, 'base64') as jpg \gset
select encode('\x89504e470d0a1a0a0000000d49484452'::bytea || '\x0000000100000001'::bytea || decode(repeat('00', 204800 - 24), 'hex'), 'base64') as p_max_raw \gset
select replace(:'p_max_raw', E'\n', '') as p_max \gset
select replace(encode('\x89504e470d0a1a0a0000000d49484452'::bytea || '\x0000000100000001'::bytea || decode(repeat('00', 204800 - 23), 'hex'), 'base64'), E'\n', '') as p_over \gset
select replace(encode('\x89504e470d0a1a0a0000000d49484452'::bytea || '\x0000000100000001'::bytea || decode(repeat('00', 230000), 'hex'), 'base64'), E'\n', '') as p_huge \gset
select encode('\x89504e470d0a1a0a0000000d49484452'::bytea || '\x0000100100000001'::bytea || decode(repeat('00', 20), 'hex'), 'base64') as p_wide \gset

-- ---------- 1. Prüfung (reine Funktion) ----------
select public.t_ok(public.branding_logo_error('image/png', :'PNG') is null, 'echtes PNG gültig');
select public.t_ok(public.branding_logo_error('image/jpeg', :'jpg') is null, 'JPEG mit Signatur und Endmarke gültig');
select public.t_ok(public.branding_logo_error('image/png', :'jpg') like '%kein echtes PNG%', 'JPEG als PNG ausgegeben abgelehnt');
select public.t_ok(public.branding_logo_error('image/jpeg', :'PNG') like '%kein echtes JPEG%', 'PNG als JPEG ausgegeben abgelehnt');
select public.t_ok(public.branding_logo_error('image/gif', :'PNG') like '%Nur PNG oder JPEG%', 'GIF abgelehnt');
select public.t_ok(public.branding_logo_error('image/svg+xml', encode('<svg xmlns="http://www.w3.org/2000/svg"/>'::bytea, 'base64')) like '%Nur PNG oder JPEG%', 'SVG abgelehnt');
select public.t_ok(public.branding_logo_error('image/png', encode('Das ist kein Bild, nur Text mit genug Zeichen'::bytea, 'base64')) like '%kein echtes PNG%', 'Text mit PNG-Typ abgelehnt');
select public.t_ok(public.branding_logo_error('image/png', 'kein base64!!') like '%Base64%', 'ungültiges Base64 abgelehnt');
select public.t_ok(public.branding_logo_error('image/png', '') like '%leer%', 'leer abgelehnt');
select public.t_ok(public.branding_logo_error('image/png', :'p_max') is null, 'genau 200 KB gültig');
select public.t_ok(public.branding_logo_error('image/png', :'p_over') like '%200 KB%', '200 KB + 1 Byte abgelehnt');
select public.t_ok(public.branding_logo_error('image/png', :'p_huge') like '%200 KB%', 'weit über 200 KB abgelehnt');
select public.t_ok(public.branding_logo_error('image/png', :'p_wide') like '%4096%', 'PNG mit 4097 Bildpunkten abgelehnt');
select public.t_ok(public.branding_logo_error('image/jpeg', encode('\xffd8ffe000104a4649460001010000010001000000000000000000000000ffd800'::bytea, 'base64')) like '%unvollständig%', 'JPEG ohne Endmarke abgelehnt');

-- ---------- 2. Rechte ----------
:AS_LES
select public.t_err($$select public.branding_save('$$ || :'org_a' || $$', '{"accent":"#112233"}')$$, 'nur Host und Administratoren', 'Lesen-Stufe darf nicht ändern');
:AS_MELD
select public.t_err($$select public.branding_save('$$ || :'org_a' || $$', '{"accent":"#112233"}')$$, 'nur Host und Administratoren', 'Melden darf nicht ändern');
:AS_BEAR
select public.t_err($$select public.branding_save('$$ || :'org_a' || $$', '{"accent":"#112233"}')$$, 'nur Host und Administratoren', 'Bearbeiten darf nicht ändern');
:AS_FREI
select public.t_err($$select public.branding_save('$$ || :'org_a' || $$', '{"accent":"#112233"}')$$, 'nur Host und Administratoren', 'Bearbeiten & Freigeben darf nicht ändern');
:AS_TAB
select public.t_err($$select public.branding_save('$$ || :'org_a' || $$', '{"accent":"#112233"}')$$, 'nur Host und Administratoren', 'Tablet darf nicht ändern');
:AS_FREMD
select public.t_err($$select public.branding_save('$$ || :'org_a' || $$', '{"accent":"#112233"}')$$, 'nur Host und Administratoren', 'Nicht-Mitglied darf nicht ändern');
select public.t_err($$select public.branding_get('$$ || :'org_a' || $$')$$, 'Keine Berechtigung', 'Nicht-Mitglied darf nicht lesen');
:AS_ANON
select public.t_err($$select public.branding_get('$$ || :'org_a' || $$')$$, 'permission denied', 'anon darf nicht lesen (kein Branding vor der Anmeldung)');
select public.t_err($$select public.branding_save('$$ || :'org_a' || $$', '{}')$$, 'permission denied', 'anon darf nicht ändern');
select public.t_err($$select * from public.org_branding$$, 'permission denied', 'anon: Tabelle gesperrt');
:AS_HOST
select public.t_err($$select * from public.org_branding$$, 'permission denied', 'Host: Tabelle nicht direkt lesbar');
select public.t_err($$insert into public.org_branding (org_id, accent) values ('$$ || :'org_a' || $$', '#000000')$$, 'permission denied', 'Host: kein direktes Schreiben');

-- ---------- 3. Standard und Lesen ----------
:OP
select count(*) as n_aud0 from public.audit_log where org_id = :ORG_A and entity_type = 'settings' and text like 'Erscheinungsbild%' \gset
:AS_LES
select public.t_ok((select public.branding_get(:ORG_A) ->> 'accent') is null and (select public.branding_get(:ORG_A) ->> 'logo') is null, 'Standard: keine Farbe, kein Logo');
:AS_TAB
select public.t_ok(public.branding_get(:ORG_A) is not null, 'Tablet darf lesen');

-- ---------- 4. Akzentfarbe ----------
:AS_HOST
select public.t_err($$select public.branding_save('$$ || :'org_a' || $$', '{"accent":"rot"}')$$, 'Akzentfarbe ungültig', 'Farbname abgelehnt');
select public.t_err($$select public.branding_save('$$ || :'org_a' || $$', '{"accent":"#fff"}')$$, 'Akzentfarbe ungültig', 'dreistellig abgelehnt');
select public.t_err($$select public.branding_save('$$ || :'org_a' || $$', '{"accent":123456}')$$, 'Akzentfarbe ungültig', 'Zahl abgelehnt');
select public.t_err($$select public.branding_save('$$ || :'org_a' || $$', '{"farbe":"#112233"}')$$, 'Unbekanntes Feld', 'unbekanntes Feld abgelehnt');
select public.t_err($$select public.branding_save('$$ || :'org_a' || $$', '[]')$$, 'als Objekt', 'kein Objekt abgelehnt');
select public.t_ok((select count(*) = :n_aud0 from public.audit_log where org_id = :ORG_A and entity_type = 'settings' and text like 'Erscheinungsbild%'), 'abgelehnte Versuche schreiben nichts ins Audit');
select public.branding_save(:ORG_A, '{"accent":"#00616D"}') as r1 \gset
select public.t_ok((select public.branding_get(:ORG_A, false) ->> 'accent') = '#00616d', 'Host setzt Farbe (kleingeschrieben gespeichert)');
select public.t_ok((select changes -> 'accent' ->> 'old' is null and changes -> 'accent' ->> 'new' = '#00616d' and text = 'Erscheinungsbild: Akzentfarbe Standard → #00616d'
  from public.audit_log where org_id = :ORG_A and text like 'Erscheinungsbild: Akzentfarbe%' order by id desc limit 1), 'Audit: Farbe alt → neu');
select public.branding_save(:ORG_A, '{"accent":"#00616d"}') \gset
select public.t_ok((select count(*) = :n_aud0 + 1 from public.audit_log where org_id = :ORG_A and entity_type = 'settings' and text like 'Erscheinungsbild%'), 'gleiche Farbe: kein neuer Eintrag');
:AS_ADMIN
select public.branding_save(:ORG_A, '{"accent":"#fde68a"}') \gset
select public.t_ok((select public.branding_get(:ORG_A, false) ->> 'accent') = '#fde68a', 'Administrator ändert Farbe (hell erlaubt)');
select public.t_ok((select changes -> 'accent' ->> 'old' = '#00616d' and changes -> 'accent' ->> 'new' = '#fde68a' from public.audit_log where org_id = :ORG_A and text like 'Erscheinungsbild: Akzentfarbe%' order by id desc limit 1), 'Audit: zweite Änderung alt → neu');

-- ---------- 5. Logo ----------
:AS_HOST
select public.t_err($$select public.branding_save('$$ || :'org_a' || $$', '{"logo":{"mime":"image/png","data":"$$ || :'jpg' || $$"}}')$$, 'Logo abgelehnt', 'Server lehnt JPEG als PNG ab');
select public.t_err($$select public.branding_save('$$ || :'org_a' || $$', '{"logo":{"mime":"image/png","data":"$$ || :'p_over' || $$"}}')$$, 'Logo abgelehnt.*200 KB', 'Server lehnt Übergröße ab');
select public.t_err($$select public.branding_save('$$ || :'org_a' || $$', '{"logo":"abc"}')$$, 'Logo ungültig', 'Logo als Text abgelehnt');
select public.t_ok((select public.branding_get(:ORG_A) ->> 'logo') is null, 'abgelehnte Logos ändern nichts');
select public.branding_save(:ORG_A, jsonb_build_object('logo', jsonb_build_object('mime', 'image/png', 'data', :'PNG'))) as r2 \gset
select public.t_ok((select public.branding_get(:ORG_A) ->> 'logo') = :'PNG' and (select public.branding_get(:ORG_A) ->> 'logo_mime') = 'image/png', 'Logo gesetzt, vollständig lesbar');
select public.t_ok((select public.branding_get(:ORG_A, false) ->> 'logo') is null and (select (public.branding_get(:ORG_A, false) ->> 'logo_bytes')::int > 0), 'ohne Logo-Daten lesbar (nur Angaben)');
select public.t_ok((select public.branding_get(:ORG_A, false) ->> 'logo_sha256') = encode(sha256(decode(:'PNG', 'base64')), 'hex'), 'SHA-256 stimmt');
select public.t_ok((select text like 'Erscheinungsbild: Logo gesetzt (PNG, % KB, SHA-256 ____________…)' and char_length(text) < 120 and changes::text not like '%' || :'PNG' || '%'
  and changes -> 'logo' -> 'new' ->> 'sha256' = encode(sha256(decode(:'PNG', 'base64')), 'hex') and changes -> 'logo' -> 'old' = 'null'::jsonb
  from public.audit_log where org_id = :ORG_A and text like 'Erscheinungsbild: Logo%' order by id desc limit 1), 'Audit: Status, Größe, Hash – nie der Base64-Text');
select public.branding_save(:ORG_A, jsonb_build_object('logo', jsonb_build_object('mime', 'image/png', 'data', :'PNG'))) \gset
select public.t_ok((select count(*) = 1 from public.audit_log where org_id = :ORG_A and text like 'Erscheinungsbild: Logo%'), 'gleiches Logo: kein neuer Eintrag');
select public.branding_save(:ORG_A, jsonb_build_object('logo', jsonb_build_object('mime', 'image/jpeg', 'data', :'jpg'))) \gset
select public.t_ok((select text like 'Erscheinungsbild: Logo geändert (JPEG,%' and changes -> 'logo' -> 'old' ->> 'mime' = 'image/png' from public.audit_log where org_id = :ORG_A and text like 'Erscheinungsbild: Logo%' order by id desc limit 1), 'Logo geändert: alter und neuer Stand ohne Bild');
select public.branding_save(:ORG_A, jsonb_build_object('logo', jsonb_build_object('mime', 'image/png', 'data', :'p_max'))) \gset
select public.t_ok((select (public.branding_get(:ORG_A, false) ->> 'logo_bytes')::int = 204800 from (select 1) x), '200 KB genau werden gespeichert');
select public.t_ok((select max(octet_length(text)) < 300 and max(octet_length(changes::text)) < 1000 from public.audit_log where org_id = :ORG_A and text like 'Erscheinungsbild%'), 'Audit-Einträge bleiben klein');
select public.branding_save(:ORG_A, '{"accent":"#00616d","logo":null}') \gset
select public.t_ok((select public.branding_get(:ORG_A) ->> 'logo') is null and (select public.branding_get(:ORG_A, false) ->> 'logo_mime') is null, 'Logo entfernt');
select public.t_ok((select text = 'Erscheinungsbild: Logo entfernt' and changes -> 'logo' -> 'new' = 'null'::jsonb from public.audit_log where org_id = :ORG_A and text like 'Erscheinungsbild: Logo%' order by id desc limit 1), 'Audit: Logo entfernt');
select public.branding_save(:ORG_A, '{"logo":null}') \gset
select public.branding_save(:ORG_A, '{"accent":null}') \gset
select public.t_ok((select public.branding_get(:ORG_A, false) ->> 'accent') is null, 'Farbe auf Standard zurück');

-- ---------- 6. Mandantentrennung, Schutz, Kette ----------
:OP
select id as org_b from public.organizations where id <> :ORG_A order by created_at limit 1 \gset
select public.t_ok((select public.branding_get(:'org_b') ->> 'accent') is null, 'andere Firma unberührt (Betreiber liest)');
select public.t_err($$delete from public.org_branding$$, 'nicht gelöscht|Löschen|nie gelöscht', 'Löschen gesperrt');
select public.t_err($$update public.org_branding set logo = 'AAAA', logo_mime = 'image/png' where org_id = '$$ || :'org_a' || $$'$$, 'violates check constraint', 'Tabellenprüfung: Logo ohne Größe/Hash unmöglich');
select public.t_ok(not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname in ('branding_logo_error', 'branding_get', 'branding_save')
  and (has_function_privilege('anon', oid, 'execute') or coalesce(proconfig::text, '') not like '%search_path=public, pg_temp%')), 'fester search_path, kein anon');
select public.t_ok(not has_table_privilege('anon', 'public.org_branding', 'select') and not has_table_privilege('authenticated', 'public.org_branding', 'select'), 'Tabelle weder für anon noch für Anwender');
select public.t_ok((select relrowsecurity from pg_class where oid = 'public.org_branding'::regclass), 'RLS an');
select public.t_ok((select ok from public.audit_verify(:ORG_A)) and (select ok from public.master_data_verify(:ORG_A)), 'Audit-Ketten gültig');
select 'Alle Tests bestanden (O1 Erscheinungsbild)';
