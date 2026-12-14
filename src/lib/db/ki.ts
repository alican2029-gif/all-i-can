// „KI-Vorschlag geprüft und übernommen“ im Supabase-Betrieb: Der Eintrag gehört in die Hash-Kette am Server (RPC audit_ai),
// nicht nur in den Browser. Geschrieben wird er, wenn der Bereich des Datensatzes über Supabase läuft. Gelesen werden die
// Einträge zentral (serverAudit.ki, mit dem Bereich „konto“), damit kein Bereichs-Mapper ihren Text umschreibt.
// Ebenso hier: Export-Einträge, der vollständige Verlauf eines Vorgangs für den PDF-Anhang und die Kettenprüfung.
import type { AuditEntry } from '../../types';
import { registerKiWriter } from '../cloudWrite';
import { auditRoleOf, type AuditTrailRow } from '../masterDataDb';
import { getState, setSlices } from '../store';
import { backendOf, getActiveOrg, reloadArea, runQueued } from './adapter';
import type { DataArea } from './backends';
import { sb } from './client';

const AREA_OF: Partial<Record<AuditEntry['entityType'], DataArea>> = {
  defect: 'fehler', analysis: 'fehler', '8d': 'fehler', fmea: 'fmea', fmeadoc: 'fmea', measure: 'massnahmen', pruef: 'pruefen', mass: 'pruefen', norm: 'pruefen',
  rule: 'pruefen', pareto: 'pareto', sfm: 'shopfloor', qaudit: 'audits', projekt: 'projekte', dok: 'dokumente', asset: 'anlagen', schulung: 'schulungen',
  struktur: 'struktur', risiko: 'risiken', review: 'risiken', lieferant: 'lieferanten', uebergabe: 'uebergabe', checklist: 'checklisten', lpa: 'lpa', live: 'sitzungen',
};
const COLS = 'source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash';

const toEntry = (x: AuditTrailRow & { ref?: string }): AuditEntry => ({
  id: `raw-${x.id}`, ts: new Date(x.at).toISOString(), user: x.by_name, role: auditRoleOf(x.by_level),
  entityType: x.entity_type as AuditEntry['entityType'], entityId: x.entity_id, ref: x.ref ?? '', text: x.text, hash: x.hash ?? '',
});

export async function loadKiEntries(orgId: string): Promise<AuditEntry[]> {
  const r = await sb().from('audit_trail_v').select(COLS).eq('org_id', orgId).eq('source', 'audit').eq('action', 'system')
    .like('text', 'KI-Vorschlag geprüft und übernommen:%').order('at', { ascending: false }).limit(500);
  if (r.error) throw r.error;
  return ((r.data ?? []) as (AuditTrailRow & { ref?: string })[]).map((x) => ({ ...toEntry(x), id: `ki-${x.id}` })).reverse();
}

// PostgREST liefert höchstens 1000 Zeilen, lange ID-Listen (FMEA-Zeilen) sprengen die Adresse → in Blöcken laden
const PAGE = 1000;
const CHUNK = 100;
async function trail(types: AuditEntry['entityType'][], ids: string[]): Promise<AuditEntry[]> {
  const orgId = getActiveOrg()!;
  const out: AuditEntry[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    for (let from = 0; ; from += PAGE) {
      const r = await sb().from('audit_trail_v').select(COLS).eq('org_id', orgId).eq('source', 'audit').in('entity_type', types)
        .in('entity_id', ids.slice(i, i + CHUNK)).order('id').range(from, from + PAGE - 1);
      if (r.error) throw r.error;
      const rows = (r.data ?? []) as (AuditTrailRow & { ref?: string })[];
      out.push(...rows.map(toEntry));
      if (rows.length < PAGE) break;
    }
  }
  return out;
}

registerKiWriter({
  trail,
  verify: async () => {
    if (!['host', 'admin'].includes(getState().userLevel ?? '')) return null;
    const r = await sb().rpc('audit_verify', { p_org: getActiveOrg()! });
    if (r.error) throw r.error;
    const row = (r.data as { ok: boolean; entries: number }[])[0];
    return row ? { ok: row.ok, entries: row.entries } : null;
  },
  active: (entityType) => { const a = AREA_OF[entityType]; return !!a && !!getActiveOrg() && backendOf(a) === 'supabase'; },
  log: async (entityType, entityId, ref, text) => {
    const area = AREA_OF[entityType]!;
    const orgId = getActiveOrg()!;
    // nach den laufenden Speichervorgängen des Bereichs; der Bereich selbst muss dafür nicht neu geladen werden
    await runQueued(area, async () => {
      const r = await sb().rpc('audit_ai', { p_org: orgId, p_entity: entityType, p_id: entityId, p_ref: ref, p_text: text.slice(0, 500) });
      if (r.error) throw r.error;
    }, { reload: false });
    setSlices({ serverAudit: { ...getState().serverAudit, ki: await loadKiEntries(orgId) } });
  },
  exported: async (entityType, entityId, ref, text) => {
    const area = AREA_OF[entityType]!;
    const orgId = getActiveOrg()!;
    await runQueued(area, async () => {
      const r = await sb().rpc('audit_event', { p_org: orgId, p_action: 'export', p_entity: entityType, p_entity_id: entityId, p_ref: ref, p_text: text.slice(0, 500) });
      if (r.error) throw r.error;
    }, { reload: false });
    await reloadArea(area);
  },
});
