// Supabase-Typen für das Maßnahmen-Cockpit (passend zu supabase/migrations/*_qualitaet.sql, Tabelle measures) + Umwandlung Zeile ⇄ App.
// Eine Tabelle für alle Maßnahmen außer Risiko/Bewertung (die liegen in risk_measures / review_decisions, Bereich „risiken“).
// Verweis auf den Bezug (8D, Analyse, FMEA-Zeile, Pareto-Bogen, Shopfloor-Punkt, Audit) als Text – die Bereiche sind einzeln umschaltbar.
// Schreiben: Die Fachmodule ändern wie bisher den Bestand `measures`; im Supabase-Modus vergleicht store.commit vorher/nachher
// (diffMeasures) und schreibt nur die Unterschiede: neu → insert, geändert → update, erledigt → done_at (Zeitpunkt vom Server),
// verschwunden → removed = true (gelöscht wird nichts). Name der handelnden Person und Audit-Eintrag setzt die Datenbank.
import type { AuditEntry, Measure } from '../types';
import { auditRoleOf, type AuditTrailRow } from './masterDataDb';
import { clip } from './util';

export type MeasureRefType = Exclude<Measure['refType'], 'risiko' | 'review'>;
export type MeasurePhase = Exclude<Measure['phase'], 'Risiko' | 'Review'>;
export interface MeasureRow {
  id: string; org_id: string; ref_type: MeasureRefType; ref_id: string; phase: MeasurePhase; title: string; owner: string; due: string | null;
  done_at: string | null; removed: boolean; created_at: string; created_by: string; updated_at: string; updated_by: string;
}
/** Datenbank-Typ im Format von `supabase gen types typescript` (Ausschnitt für dieses Modul) */
export interface MeasureDatabase {
  public: {
    Tables: {
      measures: {
        Row: MeasureRow;
        Insert: Pick<MeasureRow, 'id' | 'org_id' | 'ref_type' | 'ref_id' | 'phase' | 'title' | 'owner' | 'due' | 'done_at'>;
        Update: Partial<Pick<MeasureRow, 'title' | 'owner' | 'due' | 'done_at' | 'removed'>>;
        Relationships: [];
      };
    };
    Views: {
      capa_all: { Row: { org_id: string; id: string; source: 'measures' | 'risk_measures' | 'review_decisions'; ref_type: Measure['refType']; ref_id: string; phase: Measure['phase']; title: string; owner: string; due: string | null; done_at: string | null; created_at: string }; Relationships: [] };
    };
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
type T = MeasureDatabase['public']['Tables']['measures'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Maßnahmen dieses Bereichs (Risiko/Bewertung gehören zum Bereich „risiken“) mit gültigem Schlüssel */
export const syncable = (m: Measure) => m.refType !== 'risiko' && m.refType !== 'review' && UUID.test(m.id);
/** Datum in Ortszeit (yyyy-mm-dd) aus einem Zeitstempel */
const localDay = (ts: string) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// ---------- Zeile → App ----------
export const measureFromRow = (r: MeasureRow): Measure => ({
  id: r.id, title: r.title, owner: r.owner, due: r.due ?? '', done: !!r.done_at, doneAt: r.done_at ? localDay(r.done_at) : null,
  refType: r.ref_type, refId: r.ref_id, phase: r.phase, createdAt: r.created_at,
});

// ---------- App → Zeile ----------
export const measureToInsert = (m: Measure, orgId: string): T['Insert'] => ({
  id: m.id, org_id: orgId, ref_type: m.refType as MeasureRefType, ref_id: m.refId, phase: m.phase as MeasurePhase,
  title: m.title.trim(), owner: m.owner.trim(), due: m.due || null, done_at: m.done ? new Date().toISOString() : null,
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
    if (Object.keys(patch).length) out.push({ kind: 'update', id: m.id, patch });
  }
  for (const id of old.keys()) if (!seen.has(id)) out.push({ kind: 'remove', id });
  return out;
}

// ---------- Audit-Trail aus audit_log (AP 1e) ----------
// audit_row schreibt je Zeile (entity_type 'measure', entity_id = Maßnahme, changes {feld: {old, new}}). Angezeigt wird der Eintrag
// beim Bezug (8D, Analyse, FMEA-Zeile …) wie im lokalen Audit-Trail – dort, wo die Maßnahme entstanden ist.
type Change = { old?: unknown; new?: unknown };
export interface MeasureLookup {
  measure(id: string): MeasureRow | undefined;
  /** Nummer/Bezeichnung des Bezugs für die Spalte „Bezug“ */
  refLabel(refType: MeasureRefType, refId: string): string;
}
const show = (v: unknown) => (v === null || v === undefined || v === '' ? '(leer)' : `„${clip(String(v), 60)}“`);
const FIELD: Record<string, string> = { title: 'Maßnahme', owner: 'Verantwortlich', due: 'Frist' };
/** Eintragstyp des Bezugs (wie et() in store.ts) */
export const refEntityType = (r: MeasureRefType): AuditEntry['entityType'] => (r === 'audit' ? 'qaudit' : r === 'workshop' ? 'live' : r);

/** Ein Eintrag aus audit_trail_v (source 'audit', entity_type 'measure') → Eintrag für den Audit-Trail; null = nicht anzeigen */
export function measureAuditEntry(r: AuditTrailRow, look: MeasureLookup): AuditEntry | null {
  if (r.entity_type !== 'measure') return null;
  const m = look.measure(r.entity_id);
  if (!m) return null;
  const ch = (r.changes ?? {}) as unknown as Record<string, Change>;
  const nw = (k: string) => ch[k]?.new;
  const base = {
    id: `al-${r.id}`, ts: new Date(r.at).toISOString(), role: auditRoleOf(r.by_level), user: r.by_name, hash: r.hash,
    entityType: refEntityType(m.ref_type), entityId: m.ref_id, ref: look.refLabel(m.ref_type, m.ref_id),
  };
  let text: string;
  if (r.action === 'insert') text = `${m.phase}-Maßnahme angelegt: ${show(nw('title'))} – ${String(nw('owner') ?? '')}, Frist ${String(nw('due') ?? '–')} (erscheint im Maßnahmen-Cockpit)`;
  else if ('removed' in ch && nw('removed') === true) text = `${m.phase}-Maßnahme entfernt: ${show(m.title)}`;
  else if ('done_at' in ch) text = `${m.phase}-Maßnahme ${show(m.title)} als ${nw('done_at') ? 'erledigt' : 'wieder offen'} gesetzt`;
  else {
    const parts = Object.keys(FIELD).filter((k) => k in ch).map((k) => `${FIELD[k]}: ${show(ch[k].old)} → ${show(ch[k].new)}`);
    if (!parts.length) return null;
    text = `${m.phase}-Maßnahme – ${parts.join(' · ')}`;
  }
  return { ...base, text };
}
