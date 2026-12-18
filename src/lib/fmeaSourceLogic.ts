// Paket 2.1: vier feste Fehlerarten und Mehrfachquellen je FMEA-Zeile – rein, ohne Store und React.
// Die Verknüpfungen liegen in einer eigenen Tabelle (fmea_row_sources, lokal: state.fmeaSources); entfernt wird nur markiert.
// Jede Verknüpfung trägt die Revision, ab der sie gilt (revFrom), und die, in der sie entfernt wurde (removedInRev) –
// so ist der Stand jeder Revision aus den Verknüpfungen selbst ablesbar; bei der Freigabe wird der Stand der Quellen zusätzlich
// in den Freigabe-Snapshot eingefroren (quellenForSnapshot) und am Server je Verknüpfung festgeschrieben.
import type { AppState, FmeaFailureKind, FmeaRow, FmeaRowSource, FmeaSourceType } from '../types.ts';

// ---- Fehlerarten ------------------------------------------------------------------------------
export interface FailureKindInfo { value: FmeaFailureKind; label: string; short: string; hint: string }
export const FAILURE_KINDS: readonly FailureKindInfo[] = [
  { value: 'ausfall', label: 'Komplettausfall / Funktion fehlt', short: 'Fällt aus', hint: 'Die Funktion ist gar nicht vorhanden oder fällt ganz aus.' },
  { value: 'teilfunktion', label: 'Teilfunktion – zu schwach oder zu stark', short: 'Teilweise', hint: 'Die Funktion arbeitet, aber zu schwach, zu stark, zu langsam oder zu ungenau.' },
  { value: 'sporadisch', label: 'Zeitweiser / sporadischer Fehler', short: 'Zeitweise', hint: 'Die Funktion fällt nur manchmal aus oder wackelt (Wackelkontakt, nur bei bestimmten Bedingungen).' },
  { value: 'unbeabsichtigt', label: 'Unbeabsichtigte Funktion', short: 'Ungewollt', hint: 'Das Bauteil tut etwas, das es nicht tun soll (löst von selbst aus, bewegt sich ungewollt).' },
];
const KIND_BY = new Map(FAILURE_KINDS.map((k) => [k.value, k]));
/** Gültige Fehlerart oder null (leer, Altbestand oder unbekannter Wert) */
export const parseFailureKind = (v: unknown): FmeaFailureKind | null => (typeof v === 'string' && KIND_BY.has(v as FmeaFailureKind) ? (v as FmeaFailureKind) : null);
export const failureKindInfo = (v: unknown): FailureKindInfo | null => { const k = parseFailureKind(v); return k ? KIND_BY.get(k)! : null; };

// ---- Quelltypen -------------------------------------------------------------------------------
export const SOURCE_TYPES: readonly { value: FmeaSourceType; label: string }[] = [
  { value: '8d', label: '8D' }, { value: 'defect', label: 'Fehler' }, { value: 'audit', label: 'Audit' },
  { value: 'protocol', label: 'Maßprotokoll / Wareneingang' }, { value: 'document', label: 'Dokument' },
];
export const sourceTypeLabel = (t: FmeaSourceType): string => SOURCE_TYPES.find((x) => x.value === t)?.label ?? t;
const TYPES = new Set<string>(SOURCE_TYPES.map((x) => x.value));
export const isSourceType = (v: unknown): v is FmeaSourceType => typeof v === 'string' && TYPES.has(v);

export interface SourceInfo { sourceId: string; label: string; state: string; to: string }
type Pool = Pick<AppState, 'reports' | 'defects'> & Partial<Pick<AppState, 'audits' | 'protocols' | 'orders' | 'dokumente'>>;
const STATUS: Record<string, string> = { offen: 'offen', in_arbeit: 'in Arbeit', in_pruefung: 'in Prüfung', freigegeben: 'freigegeben' };
const AUDIT_STATE: Record<string, string> = { geplant: 'geplant', durchfuehrung: 'in Durchführung', bericht: 'Bericht', abgeschlossen: 'abgeschlossen' };
const clip = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const join = (nr: string, t: string | undefined) => (t?.trim() ? `${nr} · ${clip(t.trim())}` : nr);

/** Alle verknüpfbaren Datensätze eines Typs (für die Auswahl) */
export function sourceCandidates(pool: Pool, type: FmeaSourceType): SourceInfo[] {
  switch (type) {
    case '8d': return pool.reports.map((r) => ({ sourceId: r.id, label: join(r.nr, r.title), state: STATUS[r.status] ?? r.status, to: `/8d/${r.id}` }));
    case 'defect': return pool.defects.map((d) => ({ sourceId: d.id, label: join(d.nr, d.errorType || d.article), state: STATUS[d.status] ?? d.status, to: `/fehler/${d.id}` }));
    case 'audit': return (pool.audits ?? []).map((a) => ({ sourceId: a.id, label: join(a.nr, a.title), state: AUDIT_STATE[a.status] ?? a.status, to: `/audit/${a.id}` }));
    case 'protocol': return [
      ...(pool.protocols ?? []).map((p) => ({ sourceId: p.id, label: join(p.nr, p.artBez || p.artNr), state: STATUS[p.status] ?? p.status, to: `/mass/${p.id}` })),
      ...(pool.orders ?? []).map((o) => ({ sourceId: o.id, label: join(o.nr, o.article || o.articleNo), state: o.result === 'io' ? 'i.O.' : o.result === 'nio' ? 'n.i.O.' : o.result === 'sonder' ? 'Sonderfreigabe' : 'ohne Ergebnis', to: `/pruef/${o.id}` })),
    ];
    case 'document': return (pool.dokumente ?? []).map((d) => {
      const rev = d.revisions.find((r) => r.status === 'gueltig');
      return { sourceId: d.id, label: join(d.nr, d.title), state: d.withdrawnAt ? 'zurückgezogen' : rev ? `gültig, Rev. ${rev.rev}` : 'Entwurf', to: `/dokumente/${d.id}` };
    });
  }
}
export const sourceInfo = (pool: Pool, type: FmeaSourceType, id: string): SourceInfo | null => sourceCandidates(pool, type).find((c) => c.sourceId === id) ?? null;

// ---- Auswertung der Verknüpfungen -------------------------------------------------------------
/**
 * Verknüpfungen einer Zeile. Ohne `rev`: die heute aktiven. Mit `rev`: der Stand dieser Revision
 * (verknüpft ab revFrom, entfernt erst in einer späteren Revision).
 */
export function sourcesOfRow(all: readonly FmeaRowSource[] | undefined, rowId: string, rev?: number): FmeaRowSource[] {
  return (all ?? []).filter((s) => s.rowId === rowId && (rev == null ? !s.removed : s.revFrom <= rev && (s.removedInRev == null || s.removedInRev > rev)))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}
/** Früher entfernte Verknüpfungen einer Zeile (Historie, nur Anzeige) */
export const removedSourcesOfRow = (all: readonly FmeaRowSource[] | undefined, rowId: string): FmeaRowSource[] => (all ?? []).filter((s) => s.rowId === rowId && s.removed);

/** Einzel-Verknüpfung aus Altbestand (`sourceReportId`, nur lesbar) – nur wenn sie nicht schon als Mehrfachquelle geführt wird */
export interface LegacySource { id: string; type: '8d'; sourceId: string; legacy: true }
export function legacySourceOf(row: Pick<FmeaRow, 'id' | 'sourceReportId'>, all: readonly FmeaRowSource[] | undefined): LegacySource | null {
  if (!row.sourceReportId) return null;
  if (sourcesOfRow(all, row.id).some((s) => s.type === '8d' && s.sourceId === row.sourceReportId)) return null;
  return { id: `legacy-${row.id}`, type: '8d', sourceId: row.sourceReportId, legacy: true };
}

/** Prüft vor dem Verknüpfen: Typ gültig, ID da, nicht doppelt (aktiv). Gibt Fehlertext oder null zurück. */
export function linkProblem(all: readonly FmeaRowSource[] | undefined, rowId: string, type: FmeaSourceType, sourceId: string, row?: Pick<FmeaRow, 'sourceReportId'>): string | null {
  if (!isSourceType(type)) return 'Unbekannter Quelltyp.';
  if (!sourceId.trim()) return 'Bitte eine Quelle wählen.';
  if (sourcesOfRow(all, rowId).some((s) => s.type === type && s.sourceId === sourceId)) return 'Diese Quelle ist schon verknüpft.';
  if (type === '8d' && row?.sourceReportId === sourceId) return 'Dieser 8D ist bereits als ursprüngliche Verknüpfung (aus 8D übertragen) hinterlegt.';
  return null;
}

/** Für das Gedächtnis (memoryLogic): aktive Verknüpfungen je Zeile; nur Fehler und 8D werden dort ausgewertet */
export function rowSourcesForMemory(all: readonly FmeaRowSource[] | undefined): Record<string, { type: FmeaSourceType; id: string }[]> {
  const out: Record<string, { type: FmeaSourceType; id: string }[]> = {};
  for (const s of all ?? []) if (!s.removed) (out[s.rowId] ??= []).push({ type: s.type, id: s.sourceId });
  return out;
}

/** Eingefrorener Stand für den Freigabe-Snapshot (Schlüssel `quellen`): aktive Verknüpfungen der FMEA mit Zustand der Quelle zum Zeitpunkt der Freigabe */
export interface SnapshotSource { id: string; rowId: string; type: FmeaSourceType; sourceId: string; label: string; note: string; revFrom: number; state: string; ts: string }
export function quellenForSnapshot(all: readonly FmeaRowSource[] | undefined, docId: string, info: (type: FmeaSourceType, id: string) => SourceInfo | null, ts: string): SnapshotSource[] {
  return (all ?? []).filter((s) => s.docId === docId && !s.removed).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    .map((s) => ({ id: s.id, rowId: s.rowId, type: s.type, sourceId: s.sourceId, label: s.label, note: s.note, revFrom: s.revFrom, state: info(s.type, s.sourceId)?.state ?? 'nicht mehr auffindbar', ts }));
}

// ---- Datenbank-Abbildung (Tabelle fmea_row_sources) -------------------------------------------
export interface FmeaSourceRow {
  id: string; org_id: string; doc_id: string; row_id: string; source_type: FmeaSourceType; source_id: string; source_label: string; note: string; rev_from: number;
  removed: boolean; removed_at: string | null; removed_by: string | null; removed_in_rev: number | null; frozen_rev: number | null; frozen_state: Record<string, unknown> | null;
  created_at: string; created_by: string;
}
export const sourceFromRow = (r: FmeaSourceRow): FmeaRowSource => ({
  id: r.id, docId: r.doc_id, rowId: r.row_id, type: r.source_type, sourceId: r.source_id, label: r.source_label, note: r.note, revFrom: r.rev_from,
  removed: r.removed, removedAt: r.removed_at, removedBy: r.removed_by ?? '', removedInRev: r.removed_in_rev, frozenRev: r.frozen_rev, frozenState: r.frozen_state,
  createdAt: r.created_at, createdBy: r.created_by,
});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type SourceOp = { kind: 'insert'; table: 'fmea_row_sources'; rows: Record<string, unknown>[] } | { kind: 'update'; table: 'fmea_row_sources'; id: string; patch: Record<string, unknown> };
/**
 * Unterschiede zwischen zwei Ständen → Schreibschritte. Neu: insert (Revision, Zeitpunkt, Person setzt der Server).
 * Geändert: nur Notiz und „entfernt“ (Soft-Unlink). Nie ein Löschen; lokale Datensätze ohne UUID werden nicht geschrieben.
 */
export function diffSources(prev: readonly FmeaRowSource[], next: readonly FmeaRowSource[], orgId: string): SourceOp[] {
  if (prev === next) return [];
  const ok = (x: FmeaRowSource) => UUID.test(x.id) && UUID.test(x.rowId) && UUID.test(x.docId);
  const old = new Map(prev.filter(ok).map((x) => [x.id, x]));
  const fresh: Record<string, unknown>[] = []; const upd: SourceOp[] = [];
  for (const x of next.filter(ok)) {
    const o = old.get(x.id);
    if (!o) { fresh.push({ id: x.id, org_id: orgId, doc_id: x.docId, row_id: x.rowId, source_type: x.type, source_id: x.sourceId, source_label: x.label, note: x.note, removed: false }); if (x.removed) upd.push({ kind: 'update', table: 'fmea_row_sources', id: x.id, patch: { removed: true } }); continue; }
    const patch: Record<string, unknown> = {};
    if (o.note !== x.note) patch.note = x.note;
    if (!o.removed && x.removed) patch.removed = true;
    if (Object.keys(patch).length) upd.push({ kind: 'update', table: 'fmea_row_sources', id: x.id, patch });
  }
  return [...(fresh.length ? [{ kind: 'insert' as const, table: 'fmea_row_sources' as const, rows: fresh }] : []), ...upd];
}
