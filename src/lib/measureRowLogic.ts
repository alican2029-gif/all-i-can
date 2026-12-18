// Zeile ⇄ App und Unterschiede (Diff) für das Maßnahmen-Cockpit – reine Logik ohne Supabase-Import, auch unter `node --test`.
// Typen und Umwandlung gehören zu supabase/migrations/*_qualitaet.sql und *_massnahmen_wirksamkeit_aenderung.sql (Tabelle measures).
import type { ChangeMeta, Measure, MeasureKind, VerifyResult } from '../types.ts';
import { kindOf } from './measureVerifyLogic.ts';

export type MeasureRefType = Exclude<Measure['refType'], 'risiko' | 'review'>;
export type MeasurePhase = Exclude<Measure['phase'], 'Risiko' | 'Review'>;
export interface MeasureRow {
  id: string; org_id: string; ref_type: MeasureRefType; ref_id: string; phase: MeasurePhase; title: string; owner: string; due: string | null;
  done_at: string | null; removed: boolean; created_at: string; created_by: string; updated_at: string; updated_by: string;
  measure_kind: MeasureKind; change_meta: ChangeMetaRow; verify_due: string | null; verify_result: VerifyResult | null; verify_at: string | null; verify_by: string; verify_note: string;
}
/** Änderungs-Block wie in der Datenbank (Felder fehlen, solange sie leer sind) */
export interface ChangeMetaRow { purpose?: string; consequences?: string; resources?: string; approved?: boolean; approved_by?: string; approved_at?: string }

export interface MeasureTable {
  Row: MeasureRow;
  Insert: Pick<MeasureRow, 'id' | 'org_id' | 'ref_type' | 'ref_id' | 'phase' | 'title' | 'owner' | 'due' | 'done_at'> & Partial<Pick<MeasureRow, 'measure_kind' | 'change_meta' | 'verify_due' | 'verify_note'>>;
  Update: Partial<Pick<MeasureRow, 'title' | 'owner' | 'due' | 'done_at' | 'removed' | 'measure_kind' | 'change_meta' | 'verify_due' | 'verify_result' | 'verify_note'>>;
  Relationships: [];
}
type T = MeasureTable;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Maßnahmen dieses Bereichs (Risiko/Bewertung gehören zum Bereich „risiken“) mit gültigem Schlüssel */
export const syncable = (m: Measure) => m.refType !== 'risiko' && m.refType !== 'review' && UUID.test(m.id);
/** Datum in Ortszeit (yyyy-mm-dd) aus einem Zeitstempel */
const localDay = (ts: string) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// ---------- Zeile → App ----------
export const changeFromRow = (c: ChangeMetaRow | null | undefined): ChangeMeta | undefined => (c && Object.keys(c).length
  ? { purpose: c.purpose ?? '', consequences: c.consequences ?? '', resources: c.resources ?? '', approved: c.approved === true, approvedBy: c.approved_by ?? '', approvedAt: c.approved_at ?? '' } : undefined);
/** Nur die vom Nutzer gepflegten Felder; Freigabe-Person und -Zeitpunkt setzt der Server */
export const changeToRow = (c: ChangeMeta | undefined): ChangeMetaRow => {
  if (!c) return {};
  const out: ChangeMetaRow = {};
  if (c.purpose.trim()) out.purpose = c.purpose.trim();
  if (c.consequences.trim()) out.consequences = c.consequences.trim();
  if (c.resources.trim()) out.resources = c.resources.trim();
  if (c.approved) out.approved = true;
  return out;
};
export const measureFromRow = (r: MeasureRow): Measure => ({
  id: r.id, title: r.title, owner: r.owner, due: r.due ?? '', done: !!r.done_at, doneAt: r.done_at ? localDay(r.done_at) : null,
  refType: r.ref_type, refId: r.ref_id, phase: r.phase, createdAt: r.created_at,
  kind: r.measure_kind ?? 'korrektur', change: changeFromRow(r.change_meta),
  verifyDue: r.verify_due ?? '', verifyResult: r.verify_result ?? null, verifyAt: r.verify_at, verifyBy: r.verify_by ?? '', verifyNote: r.verify_note ?? '',
});

// ---------- App → Zeile ----------
export const measureToInsert = (m: Measure, orgId: string): T['Insert'] => ({
  id: m.id, org_id: orgId, ref_type: m.refType as MeasureRefType, ref_id: m.refId, phase: m.phase as MeasurePhase,
  title: m.title.trim(), owner: m.owner.trim(), due: m.due || null, done_at: m.done ? new Date().toISOString() : null,
  ...(kindOf(m) !== 'korrektur' ? { measure_kind: kindOf(m) } : {}),
  ...(m.change && kindOf(m) === 'aenderung' ? { change_meta: { ...changeToRow(m.change), approved: undefined } } : {}),
  ...(m.verifyDue ? { verify_due: m.verifyDue } : {}),
});

export type MeasureOp =
  | { kind: 'insert'; m: Measure }
  | { kind: 'update'; id: string; patch: T['Update'] }
  | { kind: 'remove'; id: string };

/** Unterschiede zwischen zwei Ständen des Bestands `measures` – nur Maßnahmen dieses Bereichs (syncable) */
export function diffMeasures(before: Measure[], after: Measure[]): MeasureOp[] {
  const old = new Map(before.filter(syncable).map((m) => [m.id, m]));
  const out: MeasureOp[] = [];
  const seen = new Set<string>();
  for (const m of after) {
    if (!syncable(m)) continue;
    seen.add(m.id);
    const o = old.get(m.id);
    if (!o) { out.push({ kind: 'insert', m }); continue; }
    const patch: T['Update'] = {};
    if (m.title.trim() !== o.title.trim()) patch.title = m.title.trim();
    if (m.owner.trim() !== o.owner.trim()) patch.owner = m.owner.trim();
    if ((m.due || null) !== (o.due || null)) patch.due = m.due || null;
    if (m.done !== o.done) patch.done_at = m.done ? new Date().toISOString() : null;
    if (kindOf(m) !== kindOf(o)) patch.measure_kind = kindOf(m);
    if (JSON.stringify(changeToRow(m.change)) !== JSON.stringify(changeToRow(o.change))) patch.change_meta = changeToRow(m.change);
    if ((m.verifyDue || null) !== (o.verifyDue || null)) patch.verify_due = m.verifyDue || null;
    if ((m.verifyResult ?? null) !== (o.verifyResult ?? null) && (m.verifyResult === 'wirksam' || m.verifyResult === 'nicht_wirksam')) patch.verify_result = m.verifyResult;
    if ((m.verifyNote ?? '') !== (o.verifyNote ?? '')) patch.verify_note = m.verifyNote ?? '';
    if (Object.keys(patch).length) out.push({ kind: 'update', id: m.id, patch });
  }
  for (const id of old.keys()) if (!seen.has(id)) out.push({ kind: 'remove', id });
  return out;
}

