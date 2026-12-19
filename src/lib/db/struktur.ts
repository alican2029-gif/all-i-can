// Bereich „struktur“ (AP 1d, Schritt 2): Prozesslandkarte & Organigramm aus Supabase.
// Tabellen und RPCs aus supabase/migrations/*_struktur.sql (+ *_fachdaten_cloud.sql), Mapper in ../mapDb.ts.
//   Lesen:     org_units, org_roles, map_processes (auch stillgelegte – für Historie und Audit-Texte), map_releases,
//              map_state (Freigabe-Zustand und Prüfsumme des Servers) – alle Mitglieder (RLS);
//              Audit-Einträge aus audit_trail_v (entity_type 'struktur'; sichtbar für alle, die den Bereich öffnen dürfen).
//   Schreiben: Bearbeiter+ (can_edit) – Abteilungen, Rollen, Prozesse direkt (insert/update, RLS), Reihenfolge über map_reorder,
//              KI-Vorlage über map_apply_template; Freigabe nur QM-Leitung über map_release.
// Den Namen der handelnden Person und den Audit-Eintrag (audit_log) schreibt die Datenbank.
import type { AppState, MapProcess, MapProcType, OrgRole, OrgUnit } from '../../types';
import { registerStrukturWriter } from '../cloudWrite';
import type { MapTemplate } from '../mapLogic';
import {
  processFromRow, processToInsert, processToUpdate, releaseFromRow, roleFromRow, roleToInsert, roleToUpdate, strukturAuditEntry, templatePayload,
  unitFromRow, unitToInsert, unitToUpdate, type MapProcessRow, type MapReleaseRow, type MapStateRow, type OrgRoleRow, type OrgUnitRow,
} from '../mapDb';
import type { AuditTrailRow } from '../masterDataDb';
import { backendOf, getActiveOrg, registerAdapter, runQueued } from './adapter';
import { sb } from './client';
import { pageAll } from './paging';

const AREA = 'struktur' as const;
/** So viele Protokolleinträge werden für die Anzeige geladen (neueste zuerst) – eine KI-Vorlage schreibt viele Zeilen */
const AUDIT_LIMIT = 500;

async function loadStruktur(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [units, roles, procs, rels, state, audit] = await Promise.all([
    c.from('org_units').select('*').eq('org_id', orgId).order('name'),
    pageAll(() => c.from('org_roles').select('*').eq('org_id', orgId).order('title')),
    c.from('map_processes').select('*').eq('org_id', orgId).order('type').order('sort_order'),
    c.from('map_releases').select('id, org_id, version, at, by_name, by_user, hash, note, processes, roles').eq('org_id', orgId).order('version'),
    c.from('map_state').select('*').eq('org_id', orgId).maybeSingle(),
    c.from('audit_trail_v').select('source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash')
      .eq('org_id', orgId).eq('source', 'audit').eq('entity_type', 'struktur').order('at', { ascending: false }).limit(AUDIT_LIMIT),
  ]);
  for (const r of [units, roles, procs, rels, state, audit]) if (r.error) throw r.error;
  const orgUnits = ((units.data ?? []) as OrgUnitRow[]).map(unitFromRow);
  const orgRoles = ((roles.data ?? []) as OrgRoleRow[]).map(roleFromRow);
  const mapProcesses = ((procs.data ?? []) as MapProcessRow[]).map(processFromRow);
  const by = <X extends { id: string }>(l: X[]) => { const m = new Map(l.map((x) => [x.id, x])); return (id: string) => m.get(id); };
  const look = { unit: by(orgUnits), role: by(orgRoles), process: by(mapProcesses) };
  const entries = ((audit.data ?? []) as AuditTrailRow[]).map((r) => strukturAuditEntry(r, look)).filter((e): e is NonNullable<typeof e> => !!e).reverse();
  const st = state.data as MapStateRow | null;
  return {
    orgUnits, orgRoles, mapProcesses,
    mapReleases: ((rels.data ?? []) as MapReleaseRow[]).map(releaseFromRow),
    // map_state kennt nur Firmen mit Prozessen – ohne Zeile: noch nichts freigegeben
    mapServer: { state: st?.state ?? 'keine', hash: st?.current_hash ?? '' },
    serverAudit: { [AREA]: entries },
  };
}

registerAdapter({ area: AREA, slices: ['orgUnits', 'orgRoles', 'mapProcesses', 'mapReleases', 'mapServer', 'serverAudit'], load: loadStruktur });

// ---------- Schreiben ----------
const org = (): string => {
  const o = getActiveOrg();
  if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.');
  return o;
};
/** Update ohne Treffer: Supabase meldet bei fehlendem Recht (RLS) keinen Fehler, sondern ändert einfach nichts */
const changed = (r: { data: unknown[] | null; error: unknown }) => {
  if (r.error) throw r.error;
  if (!r.data?.length) throw new Error('Keine Berechtigung für diese Änderung (oder Eintrag nicht gefunden).');
};

registerStrukturWriter({
  active: () => backendOf(AREA) === 'supabase',

  saveUnit: (u: OrgUnit, isNew: boolean) => runQueued(AREA, async () => {
    const o = org();
    if (isNew) { const { error } = await sb().from('org_units').insert(unitToInsert(u, o)); if (error) throw error; }
    else changed(await sb().from('org_units').update(unitToUpdate(u)).eq('org_id', o).eq('id', u.id).select('id'));
  }),

  saveRole: (r: OrgRole, isNew: boolean) => runQueued(AREA, async () => {
    const o = org();
    if (isNew) { const { error } = await sb().from('org_roles').insert(roleToInsert(r, o)); if (error) throw error; }
    else changed(await sb().from('org_roles').update(roleToUpdate(r)).eq('org_id', o).eq('id', r.id).select('id'));
  }),

  saveProcess: (p: MapProcess, isNew: boolean, opts = {}) => runQueued(AREA, async () => {
    const o = org();
    if (isNew) { const { error } = await sb().from('map_processes').insert(processToInsert(p, o)); if (error) throw error; }
    else changed(await sb().from('map_processes').update(processToUpdate(p, opts)).eq('org_id', o).eq('id', p.id).select('id'));
  }),

  reorder: (type: MapProcType, ids: string[]) => runQueued(AREA, async () => {
    const { error } = await sb().rpc('map_reorder', { p_org: org(), p_type: type, p_ids: ids });
    if (error) throw error;
  }),

  release: (note: string) => runQueued(AREA, async () => {
    const { error } = await sb().rpc('map_release', { p_org: org(), p_note: note.trim(), p_by_name: null });
    if (error) throw error;
  }),

  applyTemplate: (t: MapTemplate, mode: 'ersetzen' | 'ergaenzen') => runQueued(AREA, async () => {
    const { error } = await sb().rpc('map_apply_template', { p_org: org(), p_tpl: templatePayload(t), p_mode: mode, p_by_name: null });
    if (error) throw error;
  }),
});
