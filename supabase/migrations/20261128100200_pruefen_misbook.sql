-- =====================================================================================================
-- ALL I CAN · Prüfen & Messen (AP 1, Teilschritt 1f) · Nachtrag: verhinderte Fehlbuchung mit Soll-Platz der App
-- Hat die Firma den Lagerort noch nicht in den Stammdaten (die App zeigt dann die Standard-Lagerorte), nennt der Eintrag
-- den Soll-Platz, den die App angezeigt hat, statt „–“. Wiederholbar. VORAUSSETZUNG: Migration pruefen.
-- =====================================================================================================
drop function if exists public.order_misbook(uuid, text);
create or replace function public.order_misbook(p_order uuid, p_scanned text, p_soll text default null)
returns void language plpgsql security definer set search_path = public as $$
declare o public.inspection_orders; r public.routing_rules; l public.storage_locations; v_soll text;
begin
  select * into o from public.inspection_orders where id = p_order;
  if o.id is null or not public.can_report(o.org_id) then raise exception 'Prüfauftrag nicht gefunden oder keine Berechtigung' using errcode = '42501'; end if;
  select * into r from public.routing_rules where org_id = o.org_id and cat = o.cat;
  select * into l from public.storage_locations where org_id = o.org_id and code = o.lagerort;
  v_soll := case when r.suffix is null then '–' when l.id is not null then l.test_prefix || r.suffix
                 else coalesce(nullif(left(btrim(coalesce(p_soll, '')), 40), ''), '–') end;
  perform public.audit_append(o.org_id, null, 'pruef', o.id::text, o.nr, 'system', jsonb_build_object('misbook', true, 'scanned', left(coalesce(p_scanned, ''), 40), 'soll', v_soll),
    'Fehlbuchung verhindert: gescannt „' || left(btrim(coalesce(p_scanned, '')), 20) || '“, Soll-Platz ' || v_soll);
end $$;

do $$
begin
  execute 'revoke all on function public.order_misbook(uuid, text, text) from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function public.order_misbook(uuid, text, text) from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'grant execute on function public.order_misbook(uuid, text, text) to authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function public.order_misbook(uuid, text, text) to service_role'; end if;
end $$;
