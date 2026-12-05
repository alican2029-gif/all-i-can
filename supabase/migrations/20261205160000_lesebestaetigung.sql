-- =====================================================================================================
-- ALL I CAN · Lesebestätigung erweitert (AP 5b) · Supabase / PostgreSQL 15+
-- Ergänzt die Dokumentenlenkung (1i) um die Unterweisung für Mitarbeitende ohne Benutzerkonto. Wiederholbar.
--   · document_reads: neben der eigenen Bestätigung (method 'selbst', user_id = angemeldete Person) gibt es die Unterweisung
--     (method 'unterwiesen', employee_id = Mitarbeiter/in aus „Schulungen“). Unterwiesen wird nur über dok_confirm_read_for durch
--     Bearbeiter (can_edit) – Name, Zeit und „bestätigt durch“ setzt der Server, eine Notiz (z. B. „Unterweisung Frühschicht“) ist frei.
--   · Je Fassung höchstens eine Bestätigung je Konto und je Mitarbeiter/in. Ist ein Konto über memberships.employee_id mit einem
--     Mitarbeitenden verknüpft, zählt eine der beiden Bestätigungen (die zweite wird übersprungen).
--   · Zielgruppe (documents.audience): Abteilungs-Kürzel, Funktionen (Text) und neu Teams als ID der Auswahlliste „Teams“
--     ('teams:<code>', wie picklist_items.item_key). Mitarbeitende gehören zur Zielgruppe, wenn sie leer ist, ihr Team (heutiger oder früherer Name) einem 'teams:'-Eintrag
--     entspricht oder ihre Funktion einem Funktions-Eintrag – dieselbe Regel wie employeeInAudience in src/lib/dokLogic.ts.
--   · Bestätigungen sind unveränderlich und werden nie gelöscht (Trigger aus 1i, no_delete).
-- VORAUSSETZUNG: Migrationen bis lieferanten_abschluss (AP 3g).
-- =====================================================================================================

-- 1. Spalten
alter table public.document_reads alter column user_id drop not null;
alter table public.document_reads add column if not exists employee_id uuid references public.employees (id) on delete restrict;
alter table public.document_reads add column if not exists method text not null default 'selbst';
alter table public.document_reads add column if not exists confirmed_by text not null default '';
alter table public.document_reads add column if not exists confirmed_by_user_id uuid;
alter table public.document_reads add column if not exists note text not null default '';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'document_reads_method_ok') then
    alter table public.document_reads add constraint document_reads_method_ok check (
      (method = 'selbst' and user_id is not null and employee_id is null)
      or (method = 'unterwiesen' and employee_id is not null and user_id is null and confirmed_by_user_id is not null));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'document_reads_note_len') then
    alter table public.document_reads add constraint document_reads_note_len check (char_length(note) <= 300);
  end if;
end $$;
create unique index if not exists document_reads_emp_uq on public.document_reads (document_id, rev, employee_id) where employee_id is not null;

-- 2. Zielgruppe: gehört ein Mitarbeiter/eine Mitarbeiterin zur Zielgruppe eines Dokuments?
create or replace function public.dok_employee_in_audience(p_doc uuid, p_emp uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select jsonb_array_length(d.audience) = 0
      or exists (
        select 1 from jsonb_array_elements_text(d.audience) a(v)
         where (a.v like 'teams:%' and exists (
                  select 1 from public.picklist_items p
                   where p.org_id = d.org_id and p.list_key = 'teams' and p.item_key = a.v
                     and (lower(btrim(p.label)) = lower(btrim(e.team)) or lower(btrim(e.team)) = any (select lower(btrim(x)) from unnest(p.former_labels) x))))
            or (btrim(e.position) <> '' and lower(btrim(a.v)) = lower(btrim(e.position))))
    from public.documents d join public.employees e on e.id = p_emp and e.org_id = d.org_id
   where d.id = p_doc
$$;

-- 3. Unterweisung: Bearbeiter bestätigt für anwesende Mitarbeitende die gültige Fassung
create or replace function public.dok_confirm_read_for(p_doc uuid, p_employees uuid[], p_note text default '') returns integer
language plpgsql security definer set search_path = public as $$
declare d public.documents; v_rev int; v_emp uuid; e public.employees; v_n int := 0; v_names text[] := '{}'; v_by text; v_p text; v_note text := left(btrim(coalesce(p_note, '')), 300);
begin
  select * into d from public.documents where id = p_doc;
  if d.id is null or not d.active or not public.is_member(d.org_id) then raise exception 'Dokument nicht gefunden' using errcode = '42501'; end if;
  if not public.can_edit(d.org_id) then raise exception 'Unterweisungen erfassen dürfen Bearbeiter, QM-Leitung und Administration' using errcode = '42501'; end if;
  select rev into v_rev from public.document_revisions where document_id = d.id and status = 'gueltig';
  if v_rev is null then raise exception 'Keine gültige Fassung' using errcode = '23514'; end if;
  if p_employees is null or cardinality(p_employees) = 0 then raise exception 'Bitte mindestens eine Person auswählen' using errcode = '23514'; end if;
  if cardinality(p_employees) > 200 then raise exception 'Höchstens 200 Personen je Unterweisung' using errcode = '23514'; end if;
  perform pg_advisory_xact_lock(hashtext('dok_read:' || d.id::text));
  v_by := public.actor_name(d.org_id);
  v_p := public.qual_begin();
  foreach v_emp in array (select array_agg(distinct x) from unnest(p_employees) x) loop
    select * into e from public.employees where id = v_emp and org_id = d.org_id;
    if e.id is null then raise exception 'Mitarbeiter/in nicht gefunden' using errcode = '23503'; end if;
    if not e.active then raise exception '% % ist ausgeschieden', e.first_name, e.last_name using errcode = '23514'; end if;
    if not public.dok_employee_in_audience(d.id, e.id) then raise exception '% % gehört nicht zur Zielgruppe des Dokuments', e.first_name, e.last_name using errcode = '23514'; end if;
    -- schon bestätigt (unterwiesen oder über das verknüpfte Konto selbst) → überspringen
    continue when exists (select 1 from public.document_reads r where r.document_id = d.id and r.rev = v_rev and r.employee_id = e.id)
               or exists (select 1 from public.document_reads r join public.memberships m on m.user_id = r.user_id and m.org_id = d.org_id
                           where r.document_id = d.id and r.rev = v_rev and m.employee_id = e.id);
    insert into public.document_reads (org_id, document_id, rev, user_id, user_name, employee_id, method, confirmed_by, confirmed_by_user_id, note)
    values (d.org_id, d.id, v_rev, null, left(e.first_name, 1) || '. ' || e.last_name || ' (' || e.team || ')', e.id, 'unterwiesen', v_by, auth.uid(), v_note);
    v_n := v_n + 1; v_names := v_names || (left(e.first_name, 1) || '. ' || e.last_name);
  end loop;
  perform public.qual_end(v_p);
  if v_n > 0 then
    perform public.audit_append(d.org_id, null, 'dok', d.id::text, d.nr, 'insert',
      jsonb_build_object('_t', 'document_reads', '_rev', v_rev, 'method', 'unterwiesen', 'count', v_n),
      'Unterweisung Rev. ' || v_rev || ': ' || v_n || ' ' || case when v_n = 1 then 'Person' else 'Personen' end || ' bestätigt durch ' || v_by
        || ' (' || array_to_string(v_names[1:12], ', ') || case when v_n > 12 then ' …' else '' end || ')'
        || case when v_note <> '' then ' – „' || v_note || '“' else '' end);
  end if;
  return v_n;
end $$;

-- 4. Eigene Bestätigung: unverändert, aber nicht doppelt, wenn das verknüpfte Mitarbeiter-Profil schon unterwiesen wurde
create or replace function public.dok_confirm_read(p_doc uuid) returns public.document_reads
language plpgsql security definer set search_path = public as $$
declare d public.documents; v_rev int; x public.document_reads; v_p text; v_emp uuid;
begin
  select * into d from public.documents where id = p_doc;
  if d.id is null or not d.active or not public.is_member(d.org_id) or auth.uid() is null then raise exception 'Dokument nicht gefunden' using errcode = '42501'; end if;
  select rev into v_rev from public.document_revisions where document_id = d.id and status = 'gueltig';
  if v_rev is null then raise exception 'Keine gültige Fassung' using errcode = '23514'; end if;
  select * into x from public.document_reads where document_id = d.id and rev = v_rev and user_id = auth.uid();
  if x.id is not null then return x; end if;
  select employee_id into v_emp from public.memberships where org_id = d.org_id and user_id = auth.uid();
  if v_emp is not null then
    select * into x from public.document_reads where document_id = d.id and rev = v_rev and employee_id = v_emp;
    if x.id is not null then return x; end if;
  end if;
  v_p := public.qual_begin();
  insert into public.document_reads (org_id, document_id, rev, user_id, user_name) values (d.org_id, d.id, v_rev, auth.uid(), public.actor_name(d.org_id)) returning * into x;
  perform public.qual_end(v_p);
  perform public.audit_append(d.org_id, null, 'dok', d.id::text, d.nr, 'insert', jsonb_build_object('_t', 'document_reads', '_rev', v_rev), 'Gelesen und verstanden: Rev. ' || v_rev);
  return x;
end $$;

-- 5. RLS: Melder sehen eigene Bestätigungen – auch die Unterweisung ihres verknüpften Mitarbeiter-Profils
drop policy if exists p_select on public.document_reads;
create policy p_select on public.document_reads for select using (public.can_view_quality(org_id) or (public.is_member(org_id) and (user_id = auth.uid()
  or employee_id = (select m.employee_id from public.memberships m where m.org_id = document_reads.org_id and m.user_id = auth.uid()))));

-- 6. Rechte
do $$
declare f text;
begin
  foreach f in array array['public.dok_confirm_read_for(uuid, uuid[], text)', 'public.dok_employee_in_audience(uuid, uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
