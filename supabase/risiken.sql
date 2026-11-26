-- =====================================================================================================
-- ALL I CAN · Risiken & Chancen (ISO 9001:2026 6.1.2 / 6.1.3) und Managementbewertung (9.3)
-- In der App zwei getrennte Werkzeuge (Bereiche „risiken“ und „managementbewertung“); die Tabellen bleiben gemeinsam, weil die Bewertung die Risiken auswertet.
-- Supabase / PostgreSQL 15+. Spiegel der App-Typen in src/types.ts (Risk, ManagementReview), Umwandlung in src/lib/riskDb.ts.
--
-- Grundsätze (wie in der App):
--   * Risikowert = Auswirkung × Wahrscheinlichkeit (1–25) – bewusst NICHT „RPZ“ (die gehört zur FMEA: B × A × E).
--   * Der Status wird nie gespeichert, sondern berechnet (Ansicht risks_with_status): offen → in Behandlung → Wirksamkeit prüfen → gemindert,
--     dazu akzeptiert / geschlossen.
--   * Akzeptanz eines Risikos und die Stellungnahme der Geschäftsführung nur mit Freigabe-Recht (Trigger, nicht nur Oberfläche).
--   * Managementbewertung: Freigabe nur per RPC review_sign (Freigabe-Recht, Pflichtfelder, SHA-256 über eingefrorene Kennzahlen,
--     Bewertung und Beschlüsse). Danach ist sie unveränderlich; Beschlüsse dürfen nur noch als erledigt markiert werden.
--   * Löschen gibt es nicht: active = false bzw. closed_at (Historie bleibt).
--
-- ANNAHME wie in supabase/assets.sql: Tabelle public.memberships (user_id, org_id, level, active) mit den Stufen der App
-- ('host','admin','leitung','bearbeiter','melder','leser'). Hilfsfunktionen identisch mit struktur.sql (create or replace).
-- Maßnahmen liegen hier in risk_measures bzw. review_decisions. Gibt es später eine gemeinsame Maßnahmen-Tabelle (CAPA),
-- dort ref_type 'risiko' / 'review' verwenden und diese beiden Tabellen als Ansicht darauf abbilden.
-- =====================================================================================================
create extension if not exists pgcrypto;

create or replace function public.org_level(p_org uuid) returns text
language sql stable security definer set search_path = public as $$
  select m.level from public.memberships m where m.user_id = auth.uid() and m.org_id = p_org and m.active limit 1
$$;
create or replace function public.is_member(p_org uuid) returns boolean language sql stable as $$ select public.org_level(p_org) is not null $$;
create or replace function public.can_edit(p_org uuid) returns boolean language sql stable as $$ select coalesce(public.org_level(p_org) in ('host','admin','leitung','bearbeiter'), false) $$;
create or replace function public.can_approve(p_org uuid) returns boolean language sql stable as $$ select coalesce(public.org_level(p_org) in ('host','admin','leitung'), false) $$;
-- Risiken und Managementbewertung: Melder sehen sie nicht (wie in der App), Leser lesen
create or replace function public.can_read_risks(p_org uuid) returns boolean language sql stable as $$ select coalesce(public.org_level(p_org) in ('host','admin','leitung','bearbeiter','leser'), false) $$;

-- ---------- Risiken & Chancen ----------
create table if not exists public.risks (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  nr            text not null,                                         -- R-001 / C-001
  kind          text not null default 'risiko' check (kind in ('risiko', 'chance')),
  title         text not null check (char_length(btrim(title)) >= 5),
  description   text not null default '',
  category      text not null,                                         -- item_key der Auswahlliste 'risikoKategorien' (auswahllisten.sql)
  process_id    uuid,                                                  -- map_processes.id (struktur.sql), absichtlich ohne FK: Modul optional
  asset_id      uuid,                                                  -- assets.id (assets.sql)
  supplier      text not null default '',
  impact        smallint not null check (impact between 1 and 5),
  likelihood    smallint not null check (likelihood between 1 and 5),
  score         smallint generated always as (impact * likelihood) stored,
  target_impact smallint check (target_impact between 1 and 5),
  target_likelihood smallint check (target_likelihood between 1 and 5),
  strategy      text not null check (strategy in ('vermeiden','vermindern','uebertragen','akzeptieren','nutzen')),
  owner         text not null check (char_length(btrim(owner)) >= 2),
  review_date   date not null,
  accepted_by   text, accepted_at timestamptz, accepted_reason text,
  eff_impact    smallint check (eff_impact between 1 and 5),
  eff_likelihood smallint check (eff_likelihood between 1 and 5),
  eff_by        text, eff_at timestamptz, eff_note text,
  source        text not null default 'manuell',                       -- 'manuell' oder Schlüssel des KI-Vorschlags
  active        boolean not null default true,
  closed_at     timestamptz, close_reason text,
  created_at    timestamptz not null default now(),
  created_by    text not null,
  unique (org_id, nr),
  constraint target_pair check ((target_impact is null) = (target_likelihood is null)),
  constraint target_not_worse check (target_impact is null or target_impact * target_likelihood <= impact * likelihood),
  constraint strategy_fits check ((kind = 'chance' and strategy in ('nutzen','akzeptieren')) or (kind = 'risiko' and strategy <> 'nutzen')),
  constraint acceptance_complete check ((accepted_at is null) or (accepted_by is not null and char_length(btrim(coalesce(accepted_reason, ''))) >= 20)),
  constraint eff_complete check ((eff_at is null) = (eff_impact is null) and (eff_at is null) = (eff_likelihood is null)
                                 and (eff_at is null or char_length(btrim(coalesce(eff_note, ''))) >= 10)),
  constraint close_complete check ((closed_at is null) = active and (closed_at is null or char_length(btrim(coalesce(close_reason, ''))) >= 10))
);
create index if not exists risks_org_idx on public.risks (org_id) where active;

create table if not exists public.risk_measures (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  risk_id     uuid not null references public.risks(id) on delete restrict,
  title       text not null check (char_length(btrim(title)) >= 5),
  owner       text not null check (char_length(btrim(owner)) >= 2),
  due         date not null,
  done_at     timestamptz,
  created_at  timestamptz not null default now(),
  created_by  text not null
);
create index if not exists risk_measures_risk_idx on public.risk_measures (risk_id);

-- ---------- Kategorie = Eintrag der Auswahlliste (auswahllisten.sql, Paket 3a) ----------
-- Gespeichert wird die feste item_key (z. B. 'risikoKategorien:maschine'). Neu gewählt werden dürfen nur aktive Einträge;
-- bestehende Datensätze behalten ihre Kategorie auch dann, wenn sie später deaktiviert wird. Argument: Listenschlüssel.
-- Identisch in risiken.sql und schulungen.sql (create or replace).
create or replace function public.category_guard() returns trigger language plpgsql as $$
begin
  if split_part(new.category, ':', 1) <> tg_argv[0] then
    raise exception 'Kategorie muss ein Eintrag der Auswahlliste „%“ sein', tg_argv[0] using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and new.category = old.category then return new; end if;
  if to_regclass('public.picklist_items') is null then return new; end if;   -- Auswahllisten noch nicht eingespielt: nur Formatprüfung
  if not exists (select 1 from public.picklist_items p
                  where p.org_id = new.org_id and p.list_key = tg_argv[0] and p.item_key = new.category and p.active) then
    raise exception 'Kategorie „%“ ist nicht wählbar (unbekannt oder deaktiviert) – siehe System → Auswahllisten', new.category using errcode = '23503';
  end if;
  return new;
end $$;

-- Bestehende Installation (vor Paket 3a): feste Kategorien → Einträge der Auswahlliste ('maschine' → 'risikoKategorien:maschine')
drop trigger if exists risks_category_guard on public.risks;
alter table public.risks drop constraint if exists risks_category_check;
update public.risks set category = 'risikoKategorien:' || category where position(':' in category) = 0;
alter table public.risks drop constraint if exists risks_category_list;
alter table public.risks add constraint risks_category_list check (category ~ '^risikoKategorien:[A-Za-z0-9-]{1,60}$');
create trigger risks_category_guard before insert or update of category on public.risks for each row execute function public.category_guard('risikoKategorien');

-- Akzeptanz nur mit Freigabe-Recht; neue Maßnahme setzt Akzeptanz und Wirksamkeit zurück (wie actR.addMeasure)
create or replace function public.risks_guard() returns trigger language plpgsql as $$
begin
  if (new.accepted_at is distinct from old.accepted_at or new.accepted_reason is distinct from old.accepted_reason)
     and new.accepted_at is not null and not public.can_approve(new.org_id) then
    raise exception 'Risiko akzeptieren darf nur die QM-Leitung / Geschäftsführung' using errcode = '42501';
  end if;
  if new.strategy = 'akzeptieren' and new.kind = 'risiko' and new.impact * new.likelihood >= 10 and new.accepted_at is null then
    raise exception 'Ab Risikowert 10 nur mit begründeter Akzeptanz durch die Leitung' using errcode = '23514';
  end if;
  if new.org_id <> old.org_id or new.nr <> old.nr or new.created_by <> old.created_by or new.created_at <> old.created_at then
    raise exception 'Nummer, Organisation und Ersteller sind unveränderlich' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists risks_guard on public.risks;
create trigger risks_guard before update on public.risks for each row execute function public.risks_guard();

create or replace function public.risks_insert_guard() returns trigger language plpgsql as $$
begin
  if new.accepted_at is not null and not public.can_approve(new.org_id) then
    raise exception 'Risiko akzeptieren darf nur die QM-Leitung / Geschäftsführung' using errcode = '42501';
  end if;
  if new.strategy = 'akzeptieren' and new.kind = 'risiko' and new.impact * new.likelihood >= 10 and new.accepted_at is null then
    raise exception 'Ab Risikowert 10 nur mit begründeter Akzeptanz durch die Leitung' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists risks_insert_guard on public.risks;
create trigger risks_insert_guard before insert on public.risks for each row execute function public.risks_insert_guard();

create or replace function public.risk_measures_guard() returns trigger language plpgsql as $$
declare v_active boolean;
begin
  if tg_op = 'INSERT' then
    select active into v_active from public.risks where id = new.risk_id and org_id = new.org_id;
    if not coalesce(v_active, false) then raise exception 'Risiko geschlossen oder nicht gefunden' using errcode = '23514'; end if;
    update public.risks set accepted_at = null, accepted_by = null, accepted_reason = null,
           eff_impact = null, eff_likelihood = null, eff_by = null, eff_at = null, eff_note = null
     where id = new.risk_id and (accepted_at is not null or eff_at is not null)
       and strategy <> 'akzeptieren';
    return new;
  end if;
  if new.risk_id <> old.risk_id or new.org_id <> old.org_id or new.created_at <> old.created_at then
    raise exception 'Zuordnung der Maßnahme ist unveränderlich' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists risk_measures_guard on public.risk_measures;
create trigger risk_measures_guard before insert or update on public.risk_measures for each row execute function public.risk_measures_guard();

-- Schließen nur ohne offene Maßnahme
create or replace function public.risks_close_guard() returns trigger language plpgsql as $$
begin
  if old.active and not new.active and exists (select 1 from public.risk_measures m where m.risk_id = new.id and m.done_at is null) then
    raise exception 'Erst alle Maßnahmen erledigen, dann schließen' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists risks_close_guard on public.risks;
create trigger risks_close_guard before update of active on public.risks for each row execute function public.risks_close_guard();

-- ---------- Berechneter Status (entspricht riskStatus in src/lib/riskLogic.ts) ----------
create or replace view public.risks_with_status with (security_invoker = true) as
select r.*,
       coalesce(r.eff_impact, r.impact) * coalesce(r.eff_likelihood, r.likelihood) as current_score,
       case when coalesce(r.eff_impact * r.eff_likelihood, r.score) >= 15 then 'kritisch'
            when coalesce(r.eff_impact * r.eff_likelihood, r.score) >= 10 then 'hoch'
            when coalesce(r.eff_impact * r.eff_likelihood, r.score) >= 5 then 'mittel' else 'gering' end as band,
       m.total as measures_total, m.open as measures_open, m.overdue as measures_overdue,
       case when not r.active then 'geschlossen'
            when r.accepted_at is not null then 'akzeptiert'
            when m.total > 0 and m.open = 0 and r.eff_at is not null then 'gemindert'
            when m.total > 0 and m.open = 0 then 'wirksamkeit_pruefen'
            when m.total > 0 then 'in_behandlung'
            else 'offen' end as status
from public.risks r
left join lateral (
  select count(*)::int as total, count(*) filter (where x.done_at is null)::int as open,
         count(*) filter (where x.done_at is null and x.due < (now() at time zone 'Europe/Vienna')::date)::int as overdue
  from public.risk_measures x where x.risk_id = r.id
) m on true;

-- ---------- Managementbewertung ----------
create table if not exists public.management_reviews (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null,
  nr              text not null,                                       -- MB-2026
  year            smallint not null check (year between 2000 and 2100),
  period_from     date not null,
  period_to       date not null,
  status          text not null default 'entwurf' check (status in ('entwurf', 'freigegeben')),
  context         text not null default '',                            -- 9.3.2 b externe/interne Themen
  ai_summary      text not null default '',                            -- übernommene Bewertung (KI-Vorschlag geprüft oder eigener Text)
  ai_source       text not null default '',
  ai_accepted_by  text, ai_accepted_at timestamptz,
  feedback        text not null default '',                            -- Stellungnahme der Geschäftsführung
  snapshot        jsonb,                                               -- eingefrorene Kennzahlen (collectReviewData) bei der Freigabe
  hash            text,                                                -- SHA-256 über snapshot + Bewertung + Beschlüsse
  signed_by       text, signed_user uuid, signed_at timestamptz,
  created_at      timestamptz not null default now(),
  created_by      text not null,
  unique (org_id, year),
  constraint period_ok check (period_from <= period_to),
  constraint signed_complete check ((status = 'freigegeben') = (signed_at is not null and hash is not null and snapshot is not null))
);

create table if not exists public.review_decisions (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  review_id   uuid not null references public.management_reviews(id) on delete restrict,
  kind        text not null check (kind in ('verbesserung', 'aenderung', 'ressource')),     -- 9.3.3 a–c
  text        text not null check (char_length(btrim(text)) >= 10),
  owner       text not null check (char_length(btrim(owner)) >= 2),
  due         date not null,
  done_at     timestamptz,
  removed     boolean not null default false,                          -- statt Löschen (nur im Entwurf)
  created_at  timestamptz not null default now(),
  created_by  text not null
);
create index if not exists review_decisions_review_idx on public.review_decisions (review_id);

-- Freigegebene Bewertung ist unveränderlich; Freigabe nur über review_sign; Stellungnahme nur mit Freigabe-Recht
create or replace function public.management_reviews_guard() returns trigger language plpgsql as $$
begin
  if old.status = 'freigegeben' then raise exception 'Freigegebene Managementbewertung ist unveränderlich' using errcode = '42501'; end if;
  if new.status = 'freigegeben' and coalesce(current_setting('allican.review_sign', true), '') <> new.id::text then
    raise exception 'Freigabe nur über review_sign()' using errcode = '42501';
  end if;
  if new.feedback is distinct from old.feedback and not public.can_approve(new.org_id) then
    raise exception 'Stellungnahme schreibt die Geschäftsführung bzw. QM-Leitung' using errcode = '42501';
  end if;
  if new.org_id <> old.org_id or new.year <> old.year or new.nr <> old.nr or new.created_by <> old.created_by then
    raise exception 'Jahr, Nummer und Ersteller sind unveränderlich' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists management_reviews_guard on public.management_reviews;
create trigger management_reviews_guard before update on public.management_reviews for each row execute function public.management_reviews_guard();

create or replace function public.management_reviews_insert_guard() returns trigger language plpgsql as $$
begin
  if new.status <> 'entwurf' or new.snapshot is not null or new.hash is not null or new.signed_at is not null or new.feedback <> '' then
    raise exception 'Neue Managementbewertung beginnt als leerer Entwurf' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists management_reviews_insert_guard on public.management_reviews;
create trigger management_reviews_insert_guard before insert on public.management_reviews for each row execute function public.management_reviews_insert_guard();

create or replace function public.review_decisions_guard() returns trigger language plpgsql as $$
declare v_status text;
begin
  select status into v_status from public.management_reviews where id = new.review_id and org_id = new.org_id;
  if v_status is null then raise exception 'Managementbewertung nicht gefunden' using errcode = '23503'; end if;
  if tg_op = 'INSERT' then
    if v_status <> 'entwurf' then raise exception 'Beschlüsse nur im Entwurf' using errcode = '42501'; end if;
    return new;
  end if;
  if new.review_id <> old.review_id or new.org_id <> old.org_id or new.created_at <> old.created_at then
    raise exception 'Zuordnung des Beschlusses ist unveränderlich' using errcode = '42501';
  end if;
  if v_status = 'freigegeben' and (new.kind, new.text, new.owner, new.due, new.removed) is distinct from (old.kind, old.text, old.owner, old.due, old.removed) then
    raise exception 'Nach der Freigabe darf ein Beschluss nur noch erledigt werden' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists review_decisions_guard on public.review_decisions;
create trigger review_decisions_guard before insert or update on public.review_decisions for each row execute function public.review_decisions_guard();

-- ---------- RPC: Freigabe durch die Geschäftsführung ----------
-- p_snapshot = Kennzahlen aus collectReviewData (die App rechnet sie; der Server friert sie ein und bildet die Prüfsumme).
-- Gleiche Prüfungen wie signBlockers() in src/lib/reviewLogic.ts.
create or replace function public.review_sign(p_review uuid, p_snapshot jsonb, p_by_name text)
returns public.management_reviews language plpgsql security definer set search_path = public, extensions as $$
declare v public.management_reviews; v_dec jsonb; v_hash text;
begin
  select * into v from public.management_reviews where id = p_review for update;
  if v.id is null then raise exception 'Managementbewertung nicht gefunden' using errcode = '23503'; end if;
  if not public.can_approve(v.org_id) then raise exception 'Freigeben darf nur die Geschäftsführung bzw. QM-Leitung' using errcode = '42501'; end if;
  if v.status = 'freigegeben' then raise exception 'Bereits freigegeben' using errcode = '23514'; end if;
  if char_length(btrim(v.ai_summary)) < 80 then raise exception 'Bewertung fehlt (mind. 80 Zeichen)' using errcode = '23514'; end if;
  if char_length(btrim(v.feedback)) < 20 then raise exception 'Stellungnahme der Geschäftsführung fehlt (mind. 20 Zeichen)' using errcode = '23514'; end if;
  if char_length(btrim(coalesce(p_by_name, ''))) < 2 then raise exception 'Name fehlt' using errcode = '23514'; end if;
  if p_snapshot is null or jsonb_typeof(p_snapshot) <> 'object' then raise exception 'Kennzahlen fehlen' using errcode = '23514'; end if;
  if not exists (select 1 from public.review_decisions d where d.review_id = v.id and not d.removed) then
    raise exception 'Mindestens ein Beschluss (9.3.3) ist Pflicht' using errcode = '23514';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('kind', d.kind, 'text', d.text, 'owner', d.owner, 'due', d.due) order by d.created_at, d.id), '[]'::jsonb)
    into v_dec from public.review_decisions d where d.review_id = v.id and not d.removed;
  v_hash := encode(digest(convert_to(jsonb_build_object('nr', v.nr, 'from', v.period_from, 'to', v.period_to, 'snapshot', p_snapshot,
              'summary', v.ai_summary, 'context', v.context, 'feedback', v.feedback, 'decisions', v_dec)::text, 'UTF8'), 'sha256'), 'hex');
  perform set_config('allican.review_sign', v.id::text, true);
  update public.management_reviews
     set status = 'freigegeben', snapshot = p_snapshot, hash = v_hash, signed_by = btrim(p_by_name), signed_user = auth.uid(), signed_at = now()
   where id = v.id returning * into v;
  perform set_config('allican.review_sign', '', true);
  return v;
end $$;

-- ---------- Optional: Kennzahlen serverseitig (nur wenn die Tabellen der anderen Module schon in Supabase liegen) ----------
-- Liefert die Risiko-Zählung für 9.3.2 e; weitere Bereiche ergänzt man hier, sobald deren Tabellen existieren (to_regclass-Schutz).
create or replace function public.review_risk_kpis(p_org uuid)
returns jsonb language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'risiken', count(*) filter (where kind = 'risiko'),
    'kritisch', count(*) filter (where kind = 'risiko' and band = 'kritisch'),
    'hoch', count(*) filter (where kind = 'risiko' and band = 'hoch'),
    'mittel', count(*) filter (where kind = 'risiko' and band = 'mittel'),
    'gering', count(*) filter (where kind = 'risiko' and band = 'gering'),
    'ohne_massnahme', count(*) filter (where kind = 'risiko' and current_score >= 10 and status = 'offen'),
    'gemindert', count(*) filter (where status = 'gemindert'),
    'wirksamkeit_offen', count(*) filter (where status = 'wirksamkeit_pruefen'),
    'chancen', count(*) filter (where kind = 'chance'),
    'massnahmen_ueberfaellig', coalesce(sum(measures_overdue), 0))
  from public.risks_with_status where org_id = p_org and active
$$;

revoke all on function public.review_sign(uuid, jsonb, text) from public;
revoke all on function public.review_risk_kpis(uuid) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.review_sign(uuid, jsonb, text) from anon;
    revoke all on function public.review_risk_kpis(uuid) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function public.review_sign(uuid, jsonb, text) to authenticated;     -- Rechteprüfung in der Funktion
    grant execute on function public.review_risk_kpis(uuid) to authenticated;             -- security invoker → RLS greift
  end if;
end $$;

-- =====================================================================================================
-- Row Level Security: Bearbeiter/Leitung/Leser lesen, Melder nicht; Bearbeiter schreiben; niemand löscht.
-- =====================================================================================================
alter table public.risks enable row level security;
alter table public.risk_measures enable row level security;
alter table public.management_reviews enable row level security;
alter table public.review_decisions enable row level security;

drop policy if exists rk_select on public.risks;              create policy rk_select on public.risks for select using (public.can_read_risks(org_id));
drop policy if exists rk_insert on public.risks;              create policy rk_insert on public.risks for insert with check (public.can_edit(org_id));
drop policy if exists rk_update on public.risks;              create policy rk_update on public.risks for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));
drop policy if exists rm_select on public.risk_measures;      create policy rm_select on public.risk_measures for select using (public.can_read_risks(org_id));
drop policy if exists rm_insert on public.risk_measures;      create policy rm_insert on public.risk_measures for insert with check (public.can_edit(org_id));
drop policy if exists rm_update on public.risk_measures;      create policy rm_update on public.risk_measures for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));
drop policy if exists mrv_select on public.management_reviews; create policy mrv_select on public.management_reviews for select using (public.can_read_risks(org_id));
drop policy if exists mrv_insert on public.management_reviews; create policy mrv_insert on public.management_reviews for insert with check (public.can_edit(org_id));
drop policy if exists mrv_update on public.management_reviews; create policy mrv_update on public.management_reviews for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));
drop policy if exists rd_select on public.review_decisions;   create policy rd_select on public.review_decisions for select using (public.can_read_risks(org_id));
drop policy if exists rd_insert on public.review_decisions;   create policy rd_insert on public.review_decisions for insert with check (public.can_edit(org_id));
drop policy if exists rd_update on public.review_decisions;   create policy rd_update on public.review_decisions for update using (public.can_edit(org_id)) with check (public.can_edit(org_id));

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.risks, public.risk_measures, public.management_reviews, public.review_decisions, public.risks_with_status from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select, insert, update on public.risks, public.risk_measures, public.management_reviews, public.review_decisions to authenticated;
    grant select on public.risks_with_status to authenticated;
    revoke delete on public.risks, public.risk_measures, public.management_reviews, public.review_decisions from authenticated;
  end if;
end $$;
