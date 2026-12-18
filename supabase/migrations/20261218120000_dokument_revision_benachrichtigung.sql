-- QMS-Ausbau Paket 1.1: Benachrichtigung bei neuer Dokument-Revision (Entscheidung 6 des Inhabers).
--   · Keine neue Tabelle, kein neuer Benachrichtigungstyp: Anlass über notify_push (Art „info“, Bezug „dokument“, Link auf das Dokument),
--     gleiches Muster wie notify_due_verifications. notify_run ruft die neue Funktion mit auf.
--   · Neue gültige Fassung (Freigabe in den letzten 14 Tage): jede Person mit Konto, die lesen muss und noch nicht bestätigt hat, bekommt die Glocke.
--     Diese Glocke löst nie eine Mail aus (Status „aus“).
--   · Mail nur bei überfälliger Lesebestätigung: Frist 14 Tage nach „gültig ab“ (wie readDue in dokLogic.ts), Frist seit höchstens 14 Tagen abgelaufen
--     (keine Flut alter Fälle beim ersten Einschalten). Diese Erinnerung geht – wie jede andere – per n8n als Mail, wenn Mail an ist und eine Adresse hinterlegt ist.
--   · Lesepflichtig (wie readers() in dokLogic.ts): aktive Personen-Konten ohne Stufe „Lesen“, die den Bereich Dokumente öffnen dürfen und zur Zielgruppe
--     gehören (leer = alle, Abteilung, Funktion oder – über das verknüpfte Mitarbeiter-Profil – Team/Funktion). Wer die Fassung schon bestätigt hat
--     (selbst oder als Unterwiesene/r des verknüpften Profils), bekommt nichts.
--   · Erledigt (Fassung ersetzt/zurückgezogen, Dokument verworfen oder Person hat bestätigt) → resolved, offene Mail entfällt.
--   · Mandantentrennung: alles läuft je p_org; Benachrichtigungen haben RLS (nur eigene). Nichts wird gelöscht.
--   · Hilfsfunktionen nur für service_role bzw. andere security-definer-Funktionen.

-- ---------- 1. Bausteine ----------
-- Hat dieses Konto die Fassung bestätigt? (selbst oder Unterweisung des verknüpften Mitarbeiter-Profils)
create or replace function public.dok_account_read(p_doc uuid, p_rev int, p_user uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.documents d join public.memberships m on m.org_id = d.org_id and m.user_id = p_user
     where d.id = p_doc and exists (
       select 1 from public.document_reads r
        where r.document_id = d.id and r.rev = p_rev
          and (r.user_id = p_user
               or r.employee_id = (select e.id from public.employees e where e.org_id = m.org_id and e.active
                                      and (e.id = m.employee_id or (m.employee_id is null and btrim(m.personnel_no) <> '' and lower(btrim(e.personal_nr)) = lower(btrim(m.personnel_no))))
                                    limit 1))))
$$;

-- Konten, die ein Dokument lesen müssen
create or replace function public.dok_reader_accounts(p_doc uuid) returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select m.user_id
    from public.documents d
    join public.organizations o on o.id = d.org_id and o.active
    join public.memberships m on m.org_id = d.org_id and m.active and coalesce(m.kind, 'person') = 'person' and m.level <> 'lesen'
    join public.app_areas a on a.key = 'dokumente' and m.level = any (a.levels)
   where d.id = p_doc and d.active
     and (m.areas is null or a.ignores_restriction or a.key = any (m.areas) or (a.implied_by is not null and a.implied_by = any (m.areas)))
     and (jsonb_array_length(d.audience) = 0
          or exists (select 1 from jsonb_array_elements_text(d.audience) x(v)
                      where (m.dept_code is not null and lower(btrim(x.v)) = lower(btrim(m.dept_code)))
                         or (btrim(m.position) <> '' and lower(btrim(x.v)) = lower(btrim(m.position))))
          or exists (select 1 from public.employees e
                      where e.org_id = m.org_id and e.active
                        and (e.id = m.employee_id or (m.employee_id is null and btrim(m.personnel_no) <> '' and lower(btrim(e.personal_nr)) = lower(btrim(m.personnel_no))))
                        and public.dok_employee_in_audience(d.id, e.id)))
$$;

-- ---------- 2. Erinnerung ----------
create or replace function public.notify_due_doc_revisions(p_org uuid) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_today date; v_p text; r record; u uuid; v_n int := 0; v_bell int; v_late int; v_due date; v_title text; v_body text; v_link text;
begin
  if not (public.is_member(p_org) or public.is_operator()) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  -- Modul Dokumente ausgeschaltet = keine Erinnerung (wie die übrigen Anlässe)
  if not public.feature_value(p_org, 'dokumente') then return 0; end if;
  v_today := public.org_today(p_org);

  -- 1. Erledigte Anlässe schließen: Fassung nicht mehr gültig, Dokument verworfen oder Person hat bestätigt
  v_p := public.qual_begin();
  update public.notifications n set resolved_at = now(), mail_status = case when n.mail_status = 'offen' then 'entfallen' else n.mail_status end
   where n.org_id = p_org and n.resolved_at is null and n.ref_type = 'dokument'
     and not exists (select 1 from public.document_revisions rv join public.documents d on d.id = rv.document_id and d.org_id = p_org and d.active
                      where rv.id::text = split_part(n.dedupe_key, ':', 2) and d.id::text = n.ref_id and rv.status = 'gueltig' and not rv.removed
                        and not public.dok_account_read(d.id, rv.rev, n.user_id));
  perform public.qual_end(v_p);

  -- 2. Gültige Fassungen der letzten 28 Tage
  for r in
    select rv.id as rev_id, rv.rev, rv.valid_from, d.id as doc_id, d.nr, d.title
      from public.document_revisions rv join public.documents d on d.id = rv.document_id
     where rv.org_id = p_org and d.org_id = p_org and d.active and rv.status = 'gueltig' and not rv.removed
       and rv.valid_from is not null and rv.valid_from >= v_today - 28
     order by rv.valid_from, d.nr
  loop
    v_bell := 0; v_late := 0; v_due := r.valid_from + 14; v_link := '/dokumente/' || r.doc_id;
    for u in select x from public.dok_reader_accounts(r.doc_id) x loop
      continue when public.dok_account_read(r.doc_id, r.rev, u);
      if v_due >= v_today then
        -- Frist läuft noch: nur die Glocke, nie eine Mail
        v_title := left('Neue Fassung: ' || r.nr || ' ' || r.title, 120);
        v_body := 'Rev. ' || r.rev || ' gilt seit ' || to_char(r.valid_from, 'DD.MM.YYYY') || '. Bitte lesen und bestätigen (Frist ' || to_char(v_due, 'DD.MM.YYYY') || ').';
        if public.notify_push(p_org, u, 'info', v_title, v_body, v_link, 'dokument', r.doc_id::text, 'dokrev:' || r.rev_id) then
          v_p := public.qual_begin();
          update public.notifications set mail_status = 'aus' where org_id = p_org and user_id = u and dedupe_key = 'dokrev:' || r.rev_id and mail_status = 'offen';
          perform public.qual_end(v_p);
          v_bell := v_bell + 1;
        end if;
      elsif v_due >= v_today - 14 then
        -- Frist abgelaufen: Erinnerung (mit Mail, wenn Mail an ist); die Glocke zur neuen Fassung ist damit erledigt
        v_title := left('Lesebestätigung überfällig: ' || r.nr || ' ' || r.title, 120);
        v_body := 'Rev. ' || r.rev || ' gilt seit ' || to_char(r.valid_from, 'DD.MM.YYYY') || ', die Frist ' || to_char(v_due, 'DD.MM.YYYY') || ' ist abgelaufen. Bitte jetzt lesen und bestätigen.';
        if public.notify_push(p_org, u, 'info', v_title, v_body, v_link, 'dokument', r.doc_id::text, 'dokfrist:' || r.rev_id) then
          v_p := public.qual_begin();
          update public.notifications set resolved_at = now(), mail_status = case when mail_status = 'offen' then 'entfallen' else mail_status end
           where org_id = p_org and user_id = u and dedupe_key = 'dokrev:' || r.rev_id and resolved_at is null;
          perform public.qual_end(v_p);
          v_late := v_late + 1;
        end if;
      end if;
    end loop;
    if v_bell > 0 then
      perform public.audit_append(p_org, null, 'dok', r.doc_id::text, r.nr, 'update', jsonb_build_object('_t', 'notifications', 'anlass', 'dokrev', '_rev', r.rev, 'anzahl', v_bell),
        'Erinnerung: neue Rev. ' || r.rev || ' – ' || v_bell || ' Lesepflichtige per Glocke benachrichtigt');
    end if;
    if v_late > 0 then
      perform public.audit_append(p_org, null, 'dok', r.doc_id::text, r.nr, 'update', jsonb_build_object('_t', 'notifications', 'anlass', 'dokfrist', '_rev', r.rev, 'anzahl', v_late),
        'Erinnerung: Lesebestätigung Rev. ' || r.rev || ' seit ' || to_char(v_due, 'DD.MM.YYYY') || ' überfällig – ' || v_late || ' benachrichtigt');
    end if;
    v_n := v_n + v_bell + v_late;
  end loop;
  return v_n;
end $$;

create or replace function public.notify_run() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare o record; v_n int := 0;
begin
  if not public.is_operator() then raise exception 'Nur für den Server-Lauf' using errcode = '42501'; end if;
  for o in select id from public.organizations where active loop
    v_n := v_n + public.notify_due_handovers(o.id) + public.notify_due_trainings(o.id) + public.notify_due_apprentices(o.id) + public.notify_due_verifications(o.id)
           + public.notify_due_doc_revisions(o.id);
  end loop;
  return jsonb_build_object('neu', v_n);
end $$;

-- ---------- 3. Rechte ----------
do $$
declare f text;
begin
  foreach f in array array['public.dok_account_read(uuid, int, uuid)', 'public.dok_reader_accounts(uuid)', 'public.notify_due_doc_revisions(uuid)', 'public.notify_run()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      if f = 'public.notify_due_doc_revisions(uuid)' then execute format('grant execute on function %s to authenticated', f);
      else execute format('revoke all on function %s from authenticated', f);
      end if;
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
