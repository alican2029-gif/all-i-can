-- =====================================================================================================
-- ALL I CAN · Startwert-Kategorien ohne bearbeitete Auswahlliste · Supabase / PostgreSQL 15+
-- Fehler: Eine Firma, die noch nie eine Auswahlliste bearbeitet hat, konnte keine Qualifikation und kein Risiko anlegen –
-- die App bietet die Startwerte an, category_guard kannte sie ohne Zeilen in picklist_items nicht.
-- Jetzt: Solange eine Liste keine Zeile hat, gelten genau ihre Startwerte. Sobald sie bearbeitet wird (picklist_init), wie bisher.
-- Es wird nichts geschrieben. Wiederholbar.
-- =====================================================================================================
create or replace function public.category_guard() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if split_part(new.category, ':', 1) <> tg_argv[0] then
    raise exception 'Kategorie muss ein Eintrag der Auswahlliste „%“ sein', tg_argv[0] using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and new.category = old.category then return new; end if;
  if to_regclass('public.picklist_items') is null then return new; end if;   -- Auswahllisten noch nicht eingespielt: nur Formatprüfung
  -- Liste noch nie bearbeitet (keine Zeile): es gelten die Startwerte der App (src/lib/picklistDefs.ts)
  if not exists (select 1 from public.picklist_items p where p.org_id = new.org_id and p.list_key = tg_argv[0]) then
    if new.category = any (case tg_argv[0]
         when 'qualiKategorien' then array['qualiKategorien:maschine', 'qualiKategorien:tool', 'qualiKategorien:sicherheit', 'qualiKategorien:qm']
         when 'risikoKategorien' then array['risikoKategorien:prozess', 'risikoKategorien:maschine', 'risikoKategorien:lieferant', 'risikoKategorien:personal',
                                            'risikoKategorien:kunde', 'risikoKategorien:it', 'risikoKategorien:umwelt', 'risikoKategorien:recht']
         else array[]::text[] end) then
      return new;
    end if;
  elsif exists (select 1 from public.picklist_items p
                 where p.org_id = new.org_id and p.list_key = tg_argv[0] and p.item_key = new.category and p.active) then
    return new;
  end if;
  raise exception 'Kategorie „%“ ist nicht wählbar (unbekannt oder deaktiviert) – siehe System → Auswahllisten', new.category using errcode = '23503';
end $$;

revoke all on function public.category_guard() from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.category_guard() from anon; end if;
end $$;
