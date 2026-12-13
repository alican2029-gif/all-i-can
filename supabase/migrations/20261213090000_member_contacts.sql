-- Sicherheits-Hinweis von Supabase (Advisor „Exposed Auth Users“ + „Security Definer View“, 28.11./06.12.2026):
-- Die Sicht members_v las auth.users mit den Rechten ihres Besitzers und lag im API-Schema public.
-- Sie gab zwar nur Host/Admin Zeilen zurück (can_admin) und anon hatte keinen Zugriff, Supabase stuft das Muster aber als kritisch ein.
-- Ersatz: RPC member_contacts(org) – nur E-Mail und letzte Anmeldung, nur für Host/Admin der Firma, fester search_path.
-- Die übrigen Mitgliedsfelder liest die App ohnehin aus memberships (RLS mem_select).

drop view if exists public.members_v;

create or replace function public.member_contacts(p_org uuid)
returns table (user_id uuid, email text, last_sign_in_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.user_id, u.email::text, u.last_sign_in_at
  from public.memberships m
  join auth.users u on u.id = m.user_id
  where m.org_id = p_org and public.can_admin(p_org)
$$;
comment on function public.member_contacts(uuid) is 'E-Mail und letzte Anmeldung der Mitglieder einer Firma – nur für Host und Administrator (Ersatz für members_v)';

do $$ begin
  revoke all on function public.member_contacts(uuid) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.member_contacts(uuid) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function public.member_contacts(uuid) to authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function public.member_contacts(uuid) to service_role; end if;
end $$;
