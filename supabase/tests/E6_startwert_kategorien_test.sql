-- Verhaltenstests: Startwert-Kategorien ohne bearbeitete Auswahlliste. Läuft nach E5.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

insert into public.organizations (name, slug) values ('Test Leer', 'test-ohne-listen') on conflict (slug) do nothing;
select id as org from public.organizations where slug = 'test-ohne-listen' \gset
select public.t_ok((select count(*) = 0 from public.picklist_items where org_id = :'org' and list_key in ('qualiKategorien', 'risikoKategorien')), 'Firma ohne bearbeitete Listen');

insert into public.skills (org_id, name, category, interval_months, teams) values (:'org', 'Test Startwert', 'qualiKategorien:sicherheit', 12, '{*}');
select public.t_ok((select count(*) = 1 from public.skills where org_id = :'org'), 'Qualifikation mit Startwert angelegt');
select public.t_err('insert into public.skills (org_id, name, category, interval_months, teams) values (''' || :'org' || ''', ''Test X'', ''qualiKategorien:erfunden'', 12, ''{*}'')', 'nicht wählbar', 'erfundene Kategorie abgelehnt');
select public.t_err('update public.skills set category = ''risikoKategorien:prozess'' where org_id = ''' || :'org' || '''', 'Auswahlliste', 'falsche Liste abgelehnt');

-- Liste bearbeitet: nur noch ihre aktiven Einträge
insert into public.picklist_items (org_id, list_key, item_key, label, sort_order, created_by, updated_by) values (:'org', 'qualiKategorien', 'qualiKategorien:qm', 'Qualität', 0, 'Test', 'Test');
select public.t_err('update public.skills set category = ''qualiKategorien:maschine'' where org_id = ''' || :'org' || '''', 'nicht wählbar', 'bearbeitete Liste: Startwert ohne Eintrag abgelehnt');
update public.skills set category = 'qualiKategorien:qm' where org_id = :'org';
select public.t_ok((select category = 'qualiKategorien:qm' from public.skills where org_id = :'org'), 'aktiver Eintrag wählbar');
select 'Alle Tests bestanden (Startwert-Kategorien)';
