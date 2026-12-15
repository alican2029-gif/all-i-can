-- ALL I CAN – Phase E, E3-5: Vertreterregelung – Kopie der Benachrichtigungen an die Vertretung
-- notify_push ist der einzige Engpass für Glocke und Mail. Neu: legt eine Benachrichtigung für eine abwesende Person (heute gültige, nicht beendete
-- Vertretung, deputy_of: eine Stufe, keine Ketten) an, bekommt die Vertretung zusätzlich eine Kopie „In Vertretung für …: …“ (gleicher Link und Anlass,
-- eigene Doppel-Sperre, Mail wie bei jeder Benachrichtigung). Die abwesende Person bekommt weiterhin alles. Nie kopiert: Unterweisung, Schulungsteilnahme,
-- Lesebestätigung und reine Hinweise (Art „info“). Jede Kopie steht im Audit-Trail (Entität „vertretung“). Rest der Funktion unverändert (Stand 7a: Module aus
-- = keine Erinnerung). Rechte unverändert (Aufruf nur security definer/service_role). Idempotent.

create or replace function public.notify_push(p_org uuid, p_user uuid, p_kind text, p_title text, p_body text, p_link text,
  p_ref_type text, p_ref_id text, p_dedupe text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_p text; v_id uuid; v_mail boolean; v_mod text; v_dep uuid; v_id2 uuid; v_mail2 boolean; v_name text;
begin
  -- Feature-Flags (7a): für ausgeschaltete Module entstehen keine neuen Erinnerungen (kein Fehler, damit der Server-Lauf aller Firmen weiterläuft)
  v_mod := case p_ref_type when 'uebergabe' then 'uebergabe' when 'schulung_termin' then 'schulungen' when 'unterweisung' then 'schulungen' when 'lehrgespraech' then 'lehrlinge' end;
  if v_mod is not null and not public.feature_value(p_org, v_mod) then return false; end if;
  if not exists (select 1 from public.memberships m join public.organizations o on o.id = m.org_id and o.active
                 where m.org_id = p_org and m.user_id = p_user and m.active and coalesce(m.kind, 'person') = 'person') then
    return false;
  end if;
  v_mail := coalesce((public.notify_settings(p_org)->>'mail')::boolean, true)
            and exists (select 1 from auth.users u where u.id = p_user and coalesce(u.email, '') ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' and u.email !~ '\.invalid$');
  v_p := public.qual_begin();
  insert into public.notifications (org_id, user_id, kind, title, body, link, ref_type, ref_id, dedupe_key, mail_status)
  values (p_org, p_user, p_kind, left(btrim(p_title), 120), left(coalesce(p_body, ''), 500), coalesce(p_link, ''), coalesce(p_ref_type, ''), coalesce(p_ref_id, ''),
          left(p_dedupe, 160), case when v_mail then 'offen' else 'aus' end)
  on conflict (org_id, user_id, dedupe_key) do nothing
  returning id into v_id;
  perform public.qual_end(v_p);
  -- Vertretung (E3-5): die abwesende Person bekommt weiter alles; die Vertretung erhält zusätzlich eine Kopie.
  -- Nie kopiert werden persönliche Anlässe (Unterweisung, Schulungsteilnahme, Lesebestätigung) und reine Hinweise. Keine Ketten: deputy_of löst nur eine Stufe auf.
  if v_id is not null and p_kind not in ('unterweisung', 'info') and coalesce(p_ref_type, '') not in ('schulung_termin', 'unterweisung', 'lesebestaetigung', 'dokread') then
    v_dep := public.deputy_of(p_org, p_user);
    if v_dep is not null and v_dep <> p_user then
      v_name := public.member_label(p_org, p_user);
      v_mail2 := coalesce((public.notify_settings(p_org)->>'mail')::boolean, true)
                 and exists (select 1 from auth.users u where u.id = v_dep and coalesce(u.email, '') ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' and u.email !~ '\.invalid$');
      v_p := public.qual_begin();
      insert into public.notifications (org_id, user_id, kind, title, body, link, ref_type, ref_id, dedupe_key, mail_status)
      values (p_org, v_dep, p_kind, left('In Vertretung für ' || v_name || ': ' || btrim(p_title), 120), left(coalesce(p_body, ''), 500), coalesce(p_link, ''), coalesce(p_ref_type, ''), coalesce(p_ref_id, ''),
              left('vertretung:' || p_user::text || ':' || p_dedupe, 160), case when v_mail2 then 'offen' else 'aus' end)
      on conflict (org_id, user_id, dedupe_key) do nothing
      returning id into v_id2;
      perform public.qual_end(v_p);
      if v_id2 is not null then
        perform public.audit_append(p_org, null, 'vertretung', v_id2::text, v_name, 'update',
          jsonb_build_object('absent', v_name, 'deputy', public.member_label(p_org, v_dep), 'kind', p_kind, 'ref_type', coalesce(p_ref_type, '')),
          'Benachrichtigung für ' || v_name || ' als Kopie an ' || public.member_label(p_org, v_dep) || ' (Vertretung): ' || left(btrim(p_title), 80));
      end if;
    end if;
  end if;
  return v_id is not null;
end $$;
