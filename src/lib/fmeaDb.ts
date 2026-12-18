// Supabase-Typen für den FMEA-Ordner (passend zu supabase/migrations/*_fmea_pareto.sql, Tabellen fmea_projects, fmea_docs,
// fmea_rows, fmea_blocks, fmea_versions) + Umwandlung Zeile ⇄ App.
// Schreiben: Die Aktionen in store.ts (act.addFmea, addDoc, updateDoc …) ändern den Bestand wie bisher; im Supabase-Modus vergleicht
// store.commit vorher/nachher (diffFmea) und speichert die Unterschiede. Status, Revision, Team-Bestätigungen und Versionen ändern nur
// die RPCs fmea_confirm / _submit / _release / _new_revision. Nummern (PRJ-, FMEA-, P-), Namen und Zeitpunkte setzt der Server.
// Entfernte Fehlerketten werden am Server als entfernt markiert (nie gelöscht) und nicht mehr geladen.
import type { AuditEntry, FmeaBlock, FmeaDoc, FmeaProject, FmeaRow, FmeaRowSource, FmeaVersion, Role } from '../types';
import { diffSources, parseFailureKind } from './fmeaSourceLogic';
import { auditRoleOf, type AuditTrailRow } from './masterDataDb';
import { clip } from './util';

/** Planung & Umfang: fehlende Felder (z. B. FMEA aus den Server-Demo-Daten, AP 1k) mit leeren Werten ergänzen – wie emptyScope() */
const SCOPE_DEFAULTS: FmeaDoc['scope'] = { goal: '', inScope: '', outScope: '', sources: [], lessons: '', customer: '', product: '', start: '', end: '', sourceReportIds: [] };

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTOR = ['created_at', 'created_by', 'updated_at', 'updated_by'] as const;
type Actor = { [K in (typeof ACTOR)[number]]: string };

export interface FmeaProjectRow extends Actor {
  id: string; org_id: string; nr: string; name: string; customer: string; product: string; product_key: string | null; variant_key: string | null;
  description: string; active: boolean;
}
export interface FmeaDocRow extends Actor {
  id: string; org_id: string; nr: string; project_id: string | null; type: FmeaDoc['type']; kind: FmeaDoc['kind']; parent_id: string | null; title: string;
  status: FmeaDoc['status']; rev: number; scope: FmeaDoc['scope']; team: FmeaDoc['team']; nodes: FmeaDoc['nodes']; functions: FmeaDoc['functions'];
  meetings: FmeaDoc['meetings']; review: FmeaDoc['review']; questions: FmeaDoc['questions']; summary: string; conclusion: string;
  residual_accepted: boolean; pending_confirms: FmeaDoc['pendingConfirms']; active: boolean;
}
export interface FmeaRowRow extends Actor {
  id: string; org_id: string; doc_id: string; nr: string; step: string; effect: string; cause: string; controls: string; b: number; a: number; e: number;
  measure: string; owner: string; due: string | null; status: FmeaRow['status']; source_report_id: string | null; node_id: string | null; function_id: string | null;
  failure_mode: string; effect_own: string; effect_customer: string; effect_user: string; cause_element: string; prevention: string; special: NonNullable<FmeaRow['special']>;
  action_status: NonNullable<FmeaRow['actionStatus']>; done_date: string | null; evidence: string; b2: number | null; a2: number | null; e2: number | null;
  justification: string; rev: number; base_row_id: string | null; base_rev: number | null; block_id: string | null; removed: boolean;
  failure_kind: string | null;
}
export interface FmeaBlockRow extends Actor {
  id: string; org_id: string; name: string; category: string; type: FmeaBlock['type']; description: string; node_kind: string;
  functions: FmeaBlock['functions']; chains: FmeaBlock['chains']; uses: number; active: boolean;
}
export interface FmeaVersionRow {
  id: string; org_id: string; doc_id: string; label: string; rev: number; ts: string; role: string; by_name: string; note: string;
  snapshot: string; confirms: FmeaVersion['confirms']; hash: string; created_at: string;
}
export interface FmeaSlices { fmeaProjects: FmeaProject[]; fmeaDocs: FmeaDoc[]; fmea: FmeaRow[]; fmeaBlocks: FmeaBlock[]; fmeaSources?: FmeaRowSource[] }

// ---------- Zeile → App ----------
export const projectFromRow = (r: FmeaProjectRow): FmeaProject => ({
  id: r.id, nr: r.nr, name: r.name, customer: r.customer, product: r.product, description: r.description, createdAt: r.created_at,
  ...(r.product_key ? { productRef: { productId: r.product_key, ...(r.variant_key ? { variantId: r.variant_key } : {}) } } : {}),
});
const ROLES: Role[] = ['melder', 'bearbeiter', 'leitung', 'leser'];
export const versionFromRow = (r: FmeaVersionRow): FmeaVersion => ({
  id: r.id, label: r.label, rev: r.rev, ts: r.ts, role: (ROLES as string[]).includes(r.role) ? (r.role as Role) : 'leitung', by: r.by_name, note: r.note,
  hash: r.hash, snapshot: r.snapshot, confirms: r.confirms ?? [],
});
export const docFromRow = (r: FmeaDocRow, versions: FmeaVersion[]): FmeaDoc => ({
  id: r.id, nr: r.nr, projectId: r.project_id ?? '', type: r.type, kind: r.kind, parentId: r.parent_id, title: r.title, status: r.status, rev: r.rev,
  createdAt: r.created_at, updatedAt: r.updated_at, scope: { ...SCOPE_DEFAULTS, ...((r.scope ?? {}) as Partial<FmeaDoc['scope']>) }, team: r.team ?? [], nodes: r.nodes ?? [], functions: r.functions ?? [],
  meetings: r.meetings ?? [], review: r.review ?? {}, questions: r.questions ?? {}, summary: r.summary, conclusion: r.conclusion,
  residualAccepted: r.residual_accepted, versions, pendingConfirms: r.pending_confirms ?? [],
});
export const rowFromRow = (r: FmeaRowRow): FmeaRow => ({
  id: r.id, nr: r.nr, docId: r.doc_id, step: r.step, effect: r.effect, cause: r.cause, controls: r.controls, b: r.b, a: r.a, e: r.e,
  measure: r.measure, owner: r.owner, due: r.due ?? '', status: r.status, sourceReportId: r.source_report_id, createdAt: r.created_at,
  nodeId: r.node_id, functionId: r.function_id, failureMode: r.failure_mode, effectOwn: r.effect_own, effectCustomer: r.effect_customer, effectUser: r.effect_user,
  causeElement: r.cause_element, prevention: r.prevention, special: r.special, actionStatus: r.action_status, doneDate: r.done_date ?? '', evidence: r.evidence,
  b2: r.b2, a2: r.a2, e2: r.e2, justification: r.justification, rev: r.rev, baseRowId: r.base_row_id, baseRev: r.base_rev, blockId: r.block_id,
  failureKind: parseFailureKind(r.failure_kind),
});
export const blockFromRow = (r: FmeaBlockRow): FmeaBlock => ({
  id: r.id, name: r.name, category: r.category, type: r.type, description: r.description, nodeKind: r.node_kind, functions: r.functions ?? [], chains: r.chains ?? [], uses: r.uses,
});

// ---------- App → Zeile ----------
const d = (v: string | undefined | null) => (v ? v.slice(0, 10) : null);
const projectCols = (p: FmeaProject) => ({
  name: p.name, customer: p.customer, product: p.product, description: p.description,
  product_key: p.productRef?.productId ?? null, variant_key: p.productRef?.productId && p.productRef.variantId ? p.productRef.variantId : null,
});
const docCols = (x: FmeaDoc) => ({
  project_id: x.projectId && UUID.test(x.projectId) ? x.projectId : null, title: x.title, scope: x.scope, team: x.team, nodes: x.nodes, functions: x.functions,
  meetings: x.meetings, review: x.review, questions: x.questions, summary: x.summary, conclusion: x.conclusion, residual_accepted: x.residualAccepted,
});
const rowCols = (r: FmeaRow) => ({
  step: r.step, effect: r.effect, cause: r.cause, controls: r.controls, b: r.b, a: r.a, e: r.e, measure: r.measure, owner: r.owner, due: d(r.due),
  source_report_id: r.sourceReportId ?? null, node_id: r.nodeId ?? null, function_id: r.functionId ?? null, failure_mode: r.failureMode ?? '',
  effect_own: r.effectOwn ?? '', effect_customer: r.effectCustomer ?? '', effect_user: r.effectUser ?? '', cause_element: r.causeElement ?? '',
  prevention: r.prevention ?? '', special: r.special ?? '', action_status: r.actionStatus ?? 'offen', done_date: d(r.doneDate), evidence: r.evidence ?? '',
  b2: r.b2 ?? null, a2: r.a2 ?? null, e2: r.e2 ?? null, justification: r.justification ?? '', rev: r.rev ?? 1,
  base_row_id: r.baseRowId && UUID.test(r.baseRowId) ? r.baseRowId : null, base_rev: r.baseRev ?? null, block_id: r.blockId ?? null,
  failure_kind: parseFailureKind(r.failureKind),
});
const blockCols = (b: FmeaBlock) => ({
  name: b.name, category: b.category, type: b.type, description: b.description, node_kind: b.nodeKind, functions: b.functions, chains: b.chains, uses: b.uses,
});
export const blockToInsert = (b: FmeaBlock, orgId: string) => ({ id: b.id, org_id: orgId, ...blockCols(b) });

/** Nur geänderte Spalten (Vergleich über JSON, damit jsonb-Felder nur bei echter Änderung geschrieben werden) */
function patchOf<T extends Record<string, unknown>>(a: T, b: T): Partial<T> {
  const p: Partial<T> = {};
  (Object.keys(b) as (keyof T)[]).forEach((k) => { if (JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null)) p[k] = b[k]; });
  return p;
}

export type FmeaOp =
  | { kind: 'insert'; table: 'fmea_projects' | 'fmea_docs' | 'fmea_rows' | 'fmea_blocks' | 'fmea_row_sources'; rows: Record<string, unknown>[] }
  | { kind: 'update'; table: 'fmea_projects' | 'fmea_docs' | 'fmea_rows' | 'fmea_blocks' | 'fmea_row_sources'; id: string; patch: Record<string, unknown> };

/** Unterschiede zwischen zwei Ständen → Schreibschritte in sicherer Reihenfolge (Projekte → FMEA → Fehlerketten → Bausteine) */
export function diffFmea(prev: FmeaSlices, next: FmeaSlices, orgId: string): FmeaOp[] {
  const ins: FmeaOp[] = [];
  const upd: FmeaOp[] = [];
  const each = <T extends { id: string }>(a: T[], b: T[], table: FmeaOp['table'], cols: (x: T) => Record<string, unknown>, extra: (x: T) => Record<string, unknown>) => {
    if (a === b) return;
    const old = new Map(a.map((x) => [x.id, x]));
    const fresh: Record<string, unknown>[] = [];
    for (const x of b) {
      if (!UUID.test(x.id)) continue;
      const o = old.get(x.id);
      if (!o) { fresh.push({ id: x.id, org_id: orgId, ...extra(x), ...cols(x) }); continue; }
      const p = patchOf(cols(o), cols(x));
      if (Object.keys(p).length) upd.push({ kind: 'update', table, id: x.id, patch: p });
    }
    if (fresh.length) ins.push({ kind: 'insert', table, rows: fresh });
  };
  each(prev.fmeaProjects, next.fmeaProjects, 'fmea_projects', projectCols, () => ({ nr: '' }));
  if (prev.fmeaDocs !== next.fmeaDocs) {
    // Familien vor ihren Varianten anlegen
    const sorted = [...next.fmeaDocs].sort((x, y) => Number(!!x.parentId) - Number(!!y.parentId));
    each(prev.fmeaDocs, sorted, 'fmea_docs', docCols, (x) => ({ nr: '', type: x.type, kind: x.kind, parent_id: x.parentId && UUID.test(x.parentId) ? x.parentId : null }));
  }
  if (prev.fmea !== next.fmea) {
    each(prev.fmea, next.fmea, 'fmea_rows', rowCols, (x) => ({ nr: '', doc_id: x.docId }));
    const still = new Set(next.fmea.map((r) => r.id));
    prev.fmea.filter((r) => !still.has(r.id) && UUID.test(r.id)).forEach((r) => upd.push({ kind: 'update', table: 'fmea_rows', id: r.id, patch: { removed: true } }));
  }
  each(prev.fmeaBlocks, next.fmeaBlocks, 'fmea_blocks', blockCols, () => ({}));
  // Quellen nach den Fehlerketten (Fremdschlüssel); nie gelöscht
  const so = diffSources(prev.fmeaSources ?? [], next.fmeaSources ?? [], orgId);
  ins.push(...so.filter((o) => o.kind === 'insert')); upd.push(...so.filter((o) => o.kind === 'update'));
  return [...ins, ...upd];
}

// ---------- Audit-Trail aus audit_log (AP 1g) ----------
type Change = { old?: unknown; new?: unknown };
const LABEL: Record<string, string> = {
  name: 'Name', customer: 'Kunde', product: 'Produkt', description: 'Beschreibung', title: 'Titel', scope: 'Planung & Umfang', team: 'Team', nodes: 'Struktur',
  functions: 'Funktionen', meetings: 'Meetings', review: 'Bewertung', questions: 'Prüffragen', summary: 'Zusammenfassung', conclusion: 'Schlussfolgerung',
  residual_accepted: 'Restrisiko akzeptiert', project_id: 'Projekt', step: 'Prozessschritt', effect: 'Fehlerfolge', cause: 'Ursache', controls: 'Entdeckungsmaßnahme',
  b: 'B', a: 'A', e: 'E', measure: 'Maßnahme', owner: 'Verantwortlich', due: 'Termin', node_id: 'Strukturelement', function_id: 'Funktion', failure_mode: 'Fehlerart',
  effect_own: 'Folge eigenes Werk', effect_customer: 'Folge Kunde', effect_user: 'Folge Endnutzer', cause_element: 'Ursachenelement', prevention: 'Vermeidung',
  special: 'Besonderes Merkmal', action_status: 'Maßnahmen-Status', done_date: 'Erledigt am', evidence: 'Wirksamkeitsnachweis', b2: 'B neu', a2: 'A neu', e2: 'E neu',
  justification: 'Begründung', failure_kind: 'Fehlerart (Auswahl)', rev: 'Revision', base_rev: 'Familien-Revision', category: 'Kategorie', chains: 'Fehlerketten', uses: 'Verwendungen',
  pending_confirms: 'Team-Bestätigungen', removed: 'entfernt', active: 'aktiv', status: 'Status',
};
const SCALAR = (v: unknown) => v === null || ['string', 'number', 'boolean'].includes(typeof v);
const q = (v: unknown) => (typeof v === 'boolean' ? (v ? 'ja' : 'nein') : `„${clip(String(v ?? ''), 50)}“`);
const STATUS: Record<string, string> = { offen: 'Offen', in_arbeit: 'In Arbeit', in_pruefung: 'In Prüfung', freigegeben: 'Freigegeben' };

/** Audit-Einträge für die Ansicht – Typ und ID wie bisher lokal ('fmea' = Fehlerkette, 'fmeadoc' = FMEA/Projekt/Baustein) */
export function fmeaAuditEntry(r: AuditTrailRow): AuditEntry | null {
  if (r.entity_type !== 'fmea' && r.entity_type !== 'fmeadoc') return null;
  const ch = (r.changes ?? {}) as unknown as Record<string, Change>;
  const base = { id: `al-${r.id}`, ts: new Date(r.at).toISOString(), role: auditRoleOf(r.by_level), user: r.by_name, hash: r.hash, entityType: r.entity_type as 'fmea' | 'fmeadoc', entityId: r.entity_id, ref: r.ref ?? '' };
  if (r.action === 'insert') {
    const what = r.entity_type === 'fmea' ? 'Fehlerkette angelegt' : 'title' in ch ? `FMEA angelegt: ${q(ch.title.new)}` : 'chains' in ch ? `Baustein in der Bibliothek gespeichert: ${q(ch.name?.new)}` : `FMEA-Projekt angelegt: ${q(ch.name?.new)}`;
    return { ...base, text: what };
  }
  const keys = Object.keys(ch);
  if (keys.length === 1 && keys[0] === 'pending_confirms') {
    const list = (ch.pending_confirms.new ?? []) as { name: string; fn: string; ch: string; memberId: string }[];
    const before = new Set(((ch.pending_confirms.old ?? []) as { hash?: string }[]).map((c) => c.hash));
    const c = list.find((x) => !before.has((x as { hash?: string }).hash));
    return { ...base, text: c ? `Team-Bestätigung: ${c.name} (${c.fn}) bestätigt den Stand ${String(c.ch).slice(0, 8)}` : 'Team-Bestätigungen geändert' };
  }
  if (keys.length === 1 && keys[0] === 'removed') return { ...base, text: ch.removed.new ? 'Fehlerkette entfernt' : 'Fehlerkette wiederhergestellt' };
  if (r.action === 'status' && 'status' in ch && keys.length <= 2) return { ...base, text: `Status: ${STATUS[String(ch.status.old)] ?? '–'} → ${STATUS[String(ch.status.new)] ?? '–'}` };
  if (r.action !== 'update' || !keys.length) return { ...base, text: r.text };
  const parts = keys.filter((k) => k !== 'status').map((k) => (SCALAR(ch[k].new) ? `${LABEL[k] ?? k}: ${q(ch[k].new)}` : `${LABEL[k] ?? k} geändert`));
  if ('status' in ch) parts.push(`Status: ${STATUS[String(ch.status.old)] ?? '–'} → ${STATUS[String(ch.status.new)] ?? '–'}`);
  return { ...base, text: parts.join(', ') };
}
