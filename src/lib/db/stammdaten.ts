// Bereich „stammdaten“ (AP 1c): Abteilungen, Lagerorte, ERP-Name, Schichten und Dokumentarten aus Supabase.
// Tabellen und RPCs aus supabase/migrations/*_stammdaten.sql (+ *_stammdaten_cloud.sql), Mapper in ../masterDataDb.ts.
//   Lesen:     departments, storage_locations, shifts, org_settings (erp_name, doc_kinds) – alle Mitglieder (RLS);
//              Audit-Einträge aus audit_trail_v (nur Host/Administrator/QM-Leitung sehen das Protokoll).
//   Schreiben: Abteilungen + ERP-Name Host/Administrator (direkt, RLS), Lagerorte QM-Leitung+ (direkt, RLS),
//              Schichten über shifts_save, Dokumentarten über doc_kinds_save. Den Namen setzt die Datenbank.
// Der ERP-Name steht in der App in settings.erpName (die übrigen settings – Webhook, KI, QR – bleiben lokal):
// der Adapter mischt ihn beim Laden in die vorhandenen Einstellungen, statt den ganzen Slice zu übernehmen.
import type { AppState, Department, DokKind, DokKindCfg, Shift, StorageLocation } from '../../types';
import { registerStammdatenWriter } from '../cloudWrite';
import {
  departmentFromRow, personDeptFromRow, type PersonDeptRow, departmentToInsert, departmentToUpdate, dokKindsFromRow, erpNameFromRow, locationFromRow, locationToInsert, locationToUpdate,
  masterAuditEntry, shiftFromRow, shiftsPayload, type AuditTrailRow, type DepartmentRow, type OrgSettingsRow, type ShiftRow, type StorageLocationRow,
} from '../masterDataDb';
import { getState } from '../store';
import { backendOf, getActiveOrg, registerAdapter, runQueued } from './adapter';
import { sb } from './client';

const AREA = 'stammdaten' as const;
/** So viele Protokolleinträge werden für die Anzeige geladen (neueste zuerst) */
const AUDIT_LIMIT = 300;
const AUDIT_ENTITIES = ['department', 'location', 'settings', 'shift'];

async function loadStammdaten(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [deps, locs, shifts, settings, audit, pdeps] = await Promise.all([
    c.from('departments').select('*').eq('org_id', orgId).order('code'),
    c.from('storage_locations').select('*').eq('org_id', orgId).order('code'),
    c.from('shifts').select('*').eq('org_id', orgId).order('sort_order'),
    c.from('org_settings').select('org_id, erp_name, doc_kinds').eq('org_id', orgId).maybeSingle(),
    c.from('audit_trail_v').select('source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, action, changes, text, hash')
      .eq('org_id', orgId).eq('source', 'stammdaten').in('entity_type', AUDIT_ENTITIES).order('at', { ascending: false }).limit(AUDIT_LIMIT),
    c.from('person_departments').select('*').eq('org_id', orgId).order('dept_code'),
  ]);
  for (const r of [deps, locs, shifts, settings, audit, pdeps]) if (r.error) throw r.error;
  const s = settings.data as OrgSettingsRow | null;
  const entries = ((audit.data ?? []) as AuditTrailRow[]).map(masterAuditEntry).filter((e): e is NonNullable<typeof e> => !!e).reverse();
  return {
    departments: ((deps.data ?? []) as DepartmentRow[]).map(departmentFromRow),
    personDepts: ((pdeps.data ?? []) as PersonDeptRow[]).map(personDeptFromRow),
    storageLocations: ((locs.data ?? []) as StorageLocationRow[]).map(locationFromRow),
    shifts: ((shifts.data ?? []) as ShiftRow[]).map(shiftFromRow),
    dokKinds: dokKindsFromRow(s),
    settings: { ...getState().settings, erpName: erpNameFromRow(s) },
    serverAudit: { [AREA]: entries },
  };
}

registerAdapter({ area: AREA, slices: ['departments', 'personDepts', 'storageLocations', 'shifts', 'dokKinds', 'serverAudit'], load: loadStammdaten });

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

registerStammdatenWriter({
  active: () => backendOf(AREA) === 'supabase',

  saveDepartment: (d: Department, isNew: boolean) => runQueued(AREA, async () => {
    const o = org();
    if (isNew) { const { error } = await sb().from('departments').insert(departmentToInsert(d, o)); if (error) throw error; }
    else changed(await sb().from('departments').update(departmentToUpdate(d)).eq('org_id', o).eq('code', d.code).select('id'));
  }),

  setFirstReview: (code: string, on: boolean, days: number) => runQueued(AREA, async () => {
    const { error } = await sb().rpc('dept_first_review_set', { p_org: org(), p_dept: code, p_on: on, p_days: days });
    if (error) throw error;
  }),

  setPersonDept: (userId: string, dept: string, active: boolean) => runQueued(AREA, async () => {
    const { error } = await sb().rpc('person_dept_set', { p_org: org(), p_user: userId, p_dept: dept, p_active: active });
    if (error) throw error;
  }),

  saveLocation: (l: StorageLocation, isNew: boolean) => runQueued(AREA, async () => {
    const o = org();
    if (isNew) { const { error } = await sb().from('storage_locations').insert(locationToInsert(l, o)); if (error) throw error; }
    else changed(await sb().from('storage_locations').update(locationToUpdate(l)).eq('org_id', o).eq('code', l.code).select('id'));
  }),

  setErpName: (name: string) => runQueued(AREA, async () => {
    changed(await sb().from('org_settings').update({ erp_name: name.trim() }).eq('org_id', org()).select('org_id'));
  }),

  saveShifts: (list: Shift[]) => runQueued(AREA, async () => {
    const { error } = await sb().rpc('shifts_save', { p_org: org(), p_shifts: shiftsPayload(list), p_by_name: null });
    if (error) throw error;
  }),

  saveDokKinds: (stored: Partial<Record<DokKind, DokKindCfg>>) => runQueued(AREA, async () => {
    const { error } = await sb().rpc('doc_kinds_save', { p_org: org(), p_kinds: stored, p_by_name: null });
    if (error) throw error;
  }),
});
