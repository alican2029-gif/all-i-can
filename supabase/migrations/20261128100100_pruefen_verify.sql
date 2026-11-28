-- =====================================================================================================
-- ALL I CAN · Prüfen & Messen (AP 1, Teilschritt 1f) · Nachtrag: Siegel eines Maßprotokolls nachprüfen
-- „Prüfsumme prüfen“ in der App rechnet die Inhalts-Prüfsumme am Server neu (protocol_digest bleibt intern).
-- Wiederholbar. VORAUSSETZUNG: Migration pruefen.
-- =====================================================================================================
create or replace function public.protocol_verify(p_protocol uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare p public.protocols;
begin
  select * into p from public.protocols where id = p_protocol;
  if p.id is null or not public.can_view_quality(p.org_id) then raise exception 'Maßprotokoll nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  if p.hash is null then return null; end if;
  return p.hash = public.protocol_digest(p.id, p.signed_by, p.signed_at);
end $$;

do $$
begin
  execute 'revoke all on function public.protocol_verify(uuid) from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function public.protocol_verify(uuid) from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'grant execute on function public.protocol_verify(uuid) to authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function public.protocol_verify(uuid) to service_role'; end if;
end $$;
