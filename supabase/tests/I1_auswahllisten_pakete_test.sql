-- Verhaltenstests Phase E, E1-1 (Auswahllisten-Vorlagenpakete: Vergleichsform, Liste→Modul, Paket anwenden, Rechte, Audit,
-- template_apply nur Host/Administrator). Läuft nach H5.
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
\set AS_SRV   'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'

:OP
select id as org_a from public.organizations where slug = 'muster-fertigung' \gset
\set ORG_A '''':org_a''''

\set P1 '''{"einheiten":[{"id":"einheiten:mm","label":"mm"},{"id":"einheiten:my","label":"µm"},{"id":"einheiten:g","label":"g"}],"pruefling":[{"id":"pruefling:neuteil","label":"Neuteil"},{"id":"pruefling:aend","label":"geändertes Teil"}],"fehlerarten":[{"id":"fehlerarten:einfallstellen","label":"Einfallstellen"},{"id":"fehlerarten:sammel","label":"Sammelposten Test","flags":["rest"]},{"id":"fehlerarten:grat","label":"  GRAT  "}]}'''

-- ---------- 1. Vergleichsform ----------
select public.t_ok(public.norm_label('  Einfallstellen ') = 'einfallstellen', 'norm_label: Leerzeichen am Rand, Großschreibung');
select public.t_ok(public.norm_label('Lunker  /   Blasen') = 'lunker / blasen', 'norm_label: doppelte Leerzeichen');
select public.t_ok(public.norm_label(E'\tLunker\n/ Blasen ') = 'lunker / blasen', 'norm_label: Tabulator und Zeilenumbruch');
select public.t_ok(public.norm_label(null) = '' and public.norm_label('   ') = '', 'norm_label: leer');
select public.t_ok(public.norm_label('Grat') = public.norm_label(' GRAT'), 'norm_label: gleiche Namen gleich');

-- ---------- 2. Liste → Modul ----------
select public.t_ok((select count(*) = 11 from unnest(array['fehlerarten', 'fehlerorte', 'abschluss', 'ursachen', 'sfmBereiche', 'teams', 'pruefling', 'einheiten', 'anforderungen', 'risikoKategorien', 'qualiKategorien']) l
  where public.picklist_list_module(l) is not null), 'alle 11 Paket-Listen haben ein Modul');
select public.t_ok(not exists (select 1 from unnest(array['fehlerarten', 'fehlerorte', 'abschluss', 'ursachen', 'sfmBereiche', 'teams', 'pruefling', 'einheiten', 'anforderungen', 'eskalation', 'risikoKategorien', 'qualiKategorien']) l
  where not exists (select 1 from public.feature_catalog() c where c.key = public.picklist_list_module(l) and not c.never_off)), 'jedes Listen-Modul steht im Katalog und ist schaltbar');
select public.t_ok(public.picklist_list_module('ursachen') = 'pareto' and public.picklist_list_module('einheiten') = 'karten'
  and public.picklist_list_module('abschluss') = 'fehler' and public.picklist_list_module('pruefling') = 'mass' and public.picklist_list_module('gibt-es-nicht') is null, 'Zuordnung wie geplant');
select public.t_ok(not exists (select 1 from unnest(array['fehlerarten', 'fehlerorte', 'abschluss', 'ursachen', 'sfmBereiche', 'teams', 'pruefling', 'einheiten', 'anforderungen', 'eskalation', 'risikoKategorien', 'qualiKategorien']) l
  where not exists (select 1 from pg_constraint k where k.conrelid = 'public.picklist_items'::regclass and k.conname = 'picklist_items_list_key_check' and pg_get_constraintdef(k.oid) like '%''' || l || '''%')), 'jede Listen-Art der Tabelle ist bekannt');

-- ---------- 3. Rechte ----------
select count(*) as n_items0 from public.picklist_items where org_id = :ORG_A \gset
select count(*) as n_aud0 from public.audit_log where org_id = :ORG_A and entity_type = 'picklist_pack' \gset
:AS_FREI
select public.t_err($$select public.picklist_pack_apply('$$ || :'org_a' || $$', 'allgemein', '{}')$$, 'nur Host und Administrator', 'QM-Leitung (Freigabe) abgelehnt');
:AS_BEAR
select public.t_err($$select public.picklist_pack_apply('$$ || :'org_a' || $$', 'allgemein', '{}')$$, 'nur Host und Administrator', 'Bearbeiten abgelehnt');
:AS_MELD
select public.t_err($$select public.picklist_pack_apply('$$ || :'org_a' || $$', 'allgemein', '{}')$$, 'nur Host und Administrator', 'Melden abgelehnt');
:AS_LES
select public.t_err($$select public.picklist_pack_apply('$$ || :'org_a' || $$', 'allgemein', '{}')$$, 'nur Host und Administrator', 'Lesen abgelehnt');
:AS_TAB
select public.t_err($$select public.picklist_pack_apply('$$ || :'org_a' || $$', 'allgemein', '{}')$$, 'nur Host und Administrator', 'Tablet abgelehnt');
:AS_FREMD
select public.t_err($$select public.picklist_pack_apply('$$ || :'org_a' || $$', 'allgemein', '{}')$$, 'nur Host und Administrator', 'Nicht-Mitglied abgelehnt');
:AS_ANON
select public.t_err($$select public.picklist_pack_apply('$$ || :'org_a' || $$', 'allgemein', '{}')$$, 'permission denied', 'anon abgelehnt');
:AS_SRV
select public.t_err($$select public.picklist_pack_apply('$$ || :'org_a' || $$', 'allgemein', '{}')$$, 'nur Host und Administrator', 'Betreiber ohne Einrichtungsmodus abgelehnt');
:OP
select public.t_ok((select count(*) from public.picklist_items where org_id = :ORG_A) = :n_items0
  and (select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'picklist_pack') = :n_aud0, 'abgelehnte Aufrufe ändern nichts');

-- ---------- 4. Eingaben prüfen ----------
:AS_HOST
select public.t_err($$select public.picklist_pack_apply('$$ || :'org_a' || $$', 'gibt-es-nicht', '{}')$$, 'Unbekanntes Vorlagenpaket', 'unbekanntes Paket');
select public.t_err($$select public.picklist_pack_apply('$$ || :'org_a' || $$', 'allgemein', '[]')$$, 'Objekt', 'Listen müssen ein Objekt sein');
select public.t_err($$select public.picklist_pack_apply('$$ || :'org_a' || $$', 'allgemein', '{"eskalation":[{"id":"eskalation:x","label":"X"}]}')$$, 'feste Liste', 'Eskalationsstufen nicht über Pakete');
select public.t_err($$select public.picklist_pack_apply('$$ || :'org_a' || $$', 'allgemein', '{"gibt-es-nicht":[]}')$$, 'Unbekannte Liste', 'unbekannte Liste');
select public.t_err($$select public.picklist_pack_apply('$$ || :'org_a' || $$', 'allgemein', '{"einheiten":[{"id":"teams:x","label":"X"}]}')$$, 'Eintragsschlüssel', 'Schlüssel gehört zur falschen Liste');
select public.t_err($$select public.picklist_pack_apply('$$ || :'org_a' || $$', 'allgemein', '{"einheiten":[{"id":"einheiten:x","label":"   "}]}')$$, 'Name muss', 'leerer Name');
select public.t_err($$select public.picklist_pack_apply('$$ || :'org_a' || $$', 'allgemein', '{"einheiten":[{"id":"einheiten:x","label":"X","flags":["unbekannt"]}]}')$$, 'flags_known', 'unbekanntes Merkmal');
:OP
select public.t_ok((select count(*) from public.picklist_items where org_id = :ORG_A) = :n_items0, 'Fehler legen nichts an (alles zurückgerollt)');

-- ---------- 5. Erster Lauf (Host) ----------
select count(*) filter (where not active) as n_inactive0 from public.picklist_items where org_id = :ORG_A \gset
:AS_HOST
select public.picklist_pack_apply(:ORG_A, 'fertigung', :P1) as r1 \gset
:OP
select public.t_ok((:'r1'::jsonb->>'created')::int = 7 and (:'r1'::jsonb->>'skipped_existing')::int = 1 and (:'r1'::jsonb->>'skipped_module')::int = 0, 'Lauf 1: 7 neu, 1 vorhanden ("  GRAT  " = Grat)');
select public.t_ok((:'r1'::jsonb->'lists'->'einheiten'->>'created')::int = 3 and (:'r1'::jsonb->'lists'->'pruefling'->>'created')::int = 2 and (:'r1'::jsonb->'lists'->'fehlerarten'->>'existing')::int = 1, 'Zähler je Liste');
select public.t_ok((select count(*) = 3 from public.picklist_items where org_id = :ORG_A and list_key = 'einheiten' and active), 'Einheiten angelegt');
select public.t_ok((select array_agg(label order by sort_order) = array['mm', 'µm', 'g'] from public.picklist_items where org_id = :ORG_A and list_key = 'einheiten'), 'Reihenfolge wie im Paket, ans Listenende');
select public.t_ok((select sort_order = 50 from public.picklist_items where org_id = :ORG_A and item_key = 'fehlerarten:einfallstellen'), 'neuer Eintrag steht hinter dem letzten (40 + 10)');
select public.t_ok((select count(*) = 1 from public.picklist_items where org_id = :ORG_A and list_key = 'fehlerarten' and active and 'rest' = any(flags)), 'Sammelposten nicht doppelt (Merkmal beim neuen Eintrag weggelassen)');
select public.t_ok((select flags = '{}' from public.picklist_items where org_id = :ORG_A and item_key = 'fehlerarten:sammel'), 'neuer Eintrag ohne Sammelposten-Merkmal');
select public.t_ok((select count(*) = 1 from public.picklist_items where org_id = :ORG_A and item_key = 'fehlerarten:grat'), 'vorhandener Eintrag unverändert (kein Duplikat)');
select public.t_ok((select created_by not in ('', 'Unbekannt', 'Betreiber') from public.picklist_items where org_id = :ORG_A and item_key = 'einheiten:mm'), 'Name der handelnden Person eingetragen');
select public.t_ok((select count(*) from public.picklist_items where org_id = :ORG_A) = :n_items0 + 7, 'Zeilen: genau 7 neu');

-- ---------- 6. Audit ----------
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'picklist_pack') = :n_aud0 + 1, 'genau ein Audit-Eintrag je Lauf');
select public.t_ok((select text = 'Vorlagenpaket Fertigung: 7 neu, 1 vorhanden, 0 Modul aus' and action = 'insert' and entity_id = 'fertigung' and ref = 'Auswahllisten-Paket Fertigung'
  and (changes->>'created')::int = 7 and changes->>'pack' = 'fertigung' and (changes->'lists'->'einheiten'->>'created')::int = 3
  from public.audit_log where org_id = :ORG_A and entity_type = 'picklist_pack' order by id desc limit 1), 'Audit-Eintrag nennt Paket und Zahlen');
select public.t_ok((select ok from public.audit_verify(:ORG_A)), 'Audit-Kette gültig');

-- ---------- 7. Zweiter Lauf: keine Duplikate ----------
:AS_ADMIN
select public.picklist_pack_apply(:ORG_A, 'fertigung', :P1) as r2 \gset
:OP
select public.t_ok((:'r2'::jsonb->>'created')::int = 0 and (:'r2'::jsonb->>'skipped_existing')::int = 8, 'Lauf 2 (Administrator): 0 neu, 8 vorhanden');
select public.t_ok((select count(*) from public.picklist_items where org_id = :ORG_A) = :n_items0 + 7, 'Zeilen unverändert');
select public.t_ok((select count(*) from public.audit_log where org_id = :ORG_A and entity_type = 'picklist_pack') = :n_aud0 + 2, 'auch ein Lauf ohne Neues wird protokolliert');

-- ---------- 8. Schreibvarianten und früherer Name ----------
:AS_HOST
select public.picklist_pack_apply(:ORG_A, 'allgemein', '{"einheiten":[{"id":"einheiten:x1","label":"  MM "},{"id":"einheiten:x2","label":"Mikrometer"},{"id":"einheiten:x3","label":"G"}],"pruefling":[{"id":"pruefling:y1","label":"geändertes   Teil"},{"id":"pruefling:y2","label":"NEUTEIL"}]}') as r3 \gset
:OP
select public.t_ok((:'r3'::jsonb->>'created')::int = 1 and (:'r3'::jsonb->>'skipped_existing')::int = 4, 'Schreibvarianten (Groß/Klein, Leerzeichen, doppelte Leerzeichen) werden übersprungen; nur „Mikrometer“ ist ein anderer Name');
:AS_HOST
update public.picklist_items set label = 'Millimeter' where org_id = :ORG_A and item_key = 'einheiten:mm';
select public.picklist_pack_apply(:ORG_A, 'allgemein', '{"einheiten":[{"id":"einheiten:mm","label":"mm"}]}') as r4 \gset
:OP
select public.t_ok((:'r4'::jsonb->>'created')::int = 0 and (:'r4'::jsonb->>'skipped_existing')::int = 1, 'früherer Name wird erkannt');
select public.t_ok((select label = 'Millimeter' and active from public.picklist_items where org_id = :ORG_A and item_key = 'einheiten:mm'), 'umbenannter Eintrag unverändert');

-- ---------- 9. Schlüsselkollision ----------
:AS_HOST
select public.picklist_pack_apply(:ORG_A, 'qualitaet', '{"fehlerarten":[{"id":"fehlerarten:riss","label":"Reißen"}]}') as r5 \gset
select public.picklist_pack_apply(:ORG_A, 'qualitaet', '{"fehlerarten":[{"id":"fehlerarten:riss","label":"Rissbildung"}]}') as r6 \gset
:OP
select public.t_ok((select label = 'Reißen' from public.picklist_items where org_id = :ORG_A and item_key = 'fehlerarten:riss-2'), 'Schlüsselkollision: -2');
select public.t_ok((select label = 'Rissbildung' from public.picklist_items where org_id = :ORG_A and item_key = 'fehlerarten:riss-3'), 'Schlüsselkollision: -3');
select public.t_ok((select label = 'Riss' and active from public.picklist_items where org_id = :ORG_A and item_key = 'fehlerarten:riss'), 'bestehender Eintrag mit dem Schlüssel unverändert');

-- ---------- 10. Modul aus: Liste übersprungen, Rest läuft ----------
:AS_HOST
select public.feature_flag_set(:ORG_A, 'mass', false) as x \gset
select public.picklist_pack_apply(:ORG_A, 'qualitaet', '{"pruefling":[{"id":"pruefling:modul-aus","label":"Nur wenn Maßprotokoll an"},{"id":"pruefling:modul-aus2","label":"Zweiter"}],"einheiten":[{"id":"einheiten:kg","label":"kg"}]}') as r7 \gset
:OP
select public.t_ok((:'r7'::jsonb->>'created')::int = 1 and (:'r7'::jsonb->>'skipped_module')::int = 2 and (:'r7'::jsonb->'lists'->'pruefling'->>'module_off')::boolean and (:'r7'::jsonb->'lists'->'pruefling'->>'module') = 'mass', 'Modul aus: Liste übersprungen, Rest läuft (kein Abbruch)');
select public.t_ok(not exists (select 1 from public.picklist_items where org_id = :ORG_A and item_key like 'pruefling:modul-aus%') and exists (select 1 from public.picklist_items where org_id = :ORG_A and item_key = 'einheiten:kg'), 'übersprungene Liste unverändert, andere angelegt');
select public.t_ok((select text = 'Vorlagenpaket Qualitätssicherung: 1 neu, 0 vorhanden, 2 Modul aus' from public.audit_log where org_id = :ORG_A and entity_type = 'picklist_pack' order by id desc limit 1), 'Audit nennt übersprungene Einträge (Modul aus)');
:AS_HOST
select public.feature_flag_set(:ORG_A, 'mass', true) as x \gset
select public.picklist_pack_apply(:ORG_A, 'qualitaet', '{"pruefling":[{"id":"pruefling:modul-aus","label":"Nur wenn Maßprotokoll an"}]}') as r8 \gset
:OP
select public.t_ok((:'r8'::jsonb->>'created')::int = 1, 'Modul wieder an: Eintrag wird nachgeholt');

-- ---------- 11. Nichts gelöscht oder deaktiviert ----------
select public.t_ok((select count(*) filter (where not active) from public.picklist_items where org_id = :ORG_A) = :n_inactive0, 'kein Eintrag deaktiviert');
select public.t_ok((select count(*) from public.picklist_items where org_id = :ORG_A) = :n_items0 + 12, 'nur angelegt: 7 + 1 + 1 + 1 + 1 + 1 Zeilen');
:AS_HOST
select public.t_err($$delete from public.picklist_items where org_id = '$$ || :'org_a' || $$'$$, 'permission denied|nicht erlaubt', 'Löschen bleibt gesperrt');

-- ---------- 12. template_apply: Host und Administrator ----------
:OP
select jsonb_build_object('teams', (select jsonb_agg(jsonb_build_object('id', item_key, 'label', label, 'active', active, 'flags', to_jsonb(flags)) order by sort_order)
  from public.picklist_items where org_id = :ORG_A and list_key = 'teams')) as tpl_teams \gset
select jsonb_build_object('teams', (select jsonb_agg(jsonb_build_object('id', item_key, 'label', label, 'active', active, 'flags', to_jsonb(flags)) order by sort_order)
  from public.picklist_items where org_id = :ORG_A and list_key = 'teams'),
  'sfmBereiche', (select jsonb_agg(jsonb_build_object('id', item_key, 'label', label, 'active', active, 'flags', to_jsonb(flags)) order by sort_order)
  from public.picklist_items where org_id = :ORG_A and list_key = 'sfmBereiche')) as tpl_two \gset
:AS_FREI
select public.t_err($$select public.template_apply('$$ || :'org_a' || $$', 'metall', '$$ || :'tpl_teams' || $$', null, null)$$, 'Host und Administrator', 'QM-Leitung: Branchen-Vorlage abgelehnt');
select public.t_err($$select public.template_apply('$$ || :'org_a' || $$', null, '$$ || :'tpl_two' || $$', null, null)$$, 'Host und Administrator', 'QM-Leitung: mehrere Listen (KI-Vorschlag) abgelehnt');
select public.t_err($$select public.template_apply('$$ || :'org_a' || $$', null, '$$ || :'tpl_teams' || $$', '[]', null)$$, 'Host und Administrator', 'QM-Leitung: mit Schichten abgelehnt');
select public.template_apply(:ORG_A, null, :'tpl_teams', null, null) as x \gset
select public.t_ok(true, 'QM-Leitung: eine einzelne Liste speichern (Sammelposten wandert) bleibt möglich');
:AS_BEAR
select public.t_err($$select public.template_apply('$$ || :'org_a' || $$', null, '$$ || :'tpl_teams' || $$', null, null)$$, 'Host und Administrator', 'Bearbeiten abgelehnt');
:AS_TAB
select public.t_err($$select public.template_apply('$$ || :'org_a' || $$', null, '$$ || :'tpl_teams' || $$', null, null)$$, 'Host und Administrator', 'Tablet abgelehnt');
:AS_FREMD
select public.t_err($$select public.template_apply('$$ || :'org_a' || $$', null, '$$ || :'tpl_teams' || $$', null, null)$$, 'Host und Administrator', 'Nicht-Mitglied abgelehnt');
:AS_ANON
select public.t_err($$select public.template_apply('$$ || :'org_a' || $$', null, '$$ || :'tpl_teams' || $$', null, null)$$, 'permission denied', 'anon abgelehnt');
:AS_SRV
select public.t_err($$select public.template_apply('$$ || :'org_a' || $$', null, '$$ || :'tpl_teams' || $$', null, null)$$, 'Host und Administrator', 'Betreiber nur über org_setup (Einrichtungsmodus)');
:AS_HOST
select public.template_apply(:ORG_A, 'metall', :'tpl_teams', null, null) as x \gset
select public.t_ok((select industry = 'metall' from public.org_settings where org_id = :ORG_A), 'Host: Branchen-Vorlage');
:AS_ADMIN
select public.template_apply(:ORG_A, null, :'tpl_two', null, null) as x \gset
select public.t_ok(true, 'Administrator: mehrere Listen');
-- Betreiber richtet eine neue Firma ein (org_setup → Einrichtungsmodus, template_apply über can_admin): Test 1b prüft das komplett
:OP
select public.t_ok(pg_get_functiondef('public.org_setup(uuid, jsonb, jsonb, jsonb, text, jsonb, jsonb, text)'::regprocedure) like '%template_apply%', 'org_setup ruft template_apply (Test 1b deckt den Betreiber-Pfad ab)');

-- ---------- 13. Härtung ----------
select public.t_ok(exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'picklist_items_norm_uq'), 'eindeutiger Index auf der Vergleichsform');
select public.t_ok(not exists (select 1 from pg_proc where proname in ('norm_label', 'picklist_list_module', 'picklist_pack_apply', 'template_apply')
  and pronamespace = 'public'::regnamespace and (has_function_privilege('anon', oid, 'execute') or not coalesce(proconfig::text, '') like '%search_path=public, pg_temp%')), 'fester search_path, kein anon');
select public.t_ok(has_function_privilege('authenticated', 'public.picklist_pack_apply(uuid, text, jsonb)', 'execute') and has_function_privilege('service_role', 'public.picklist_pack_apply(uuid, text, jsonb)', 'execute'), 'authenticated und service_role dürfen aufrufen');
select public.t_ok((select ok from public.audit_verify(:ORG_A)) and (select ok from public.master_data_verify(:ORG_A)), 'Audit-Ketten gültig');
select 'Alle Tests bestanden (I1 Auswahllisten-Pakete)';
