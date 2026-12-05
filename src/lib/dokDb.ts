// Supabase-Typen für die Dokumentenlenkung (passend zu supabase/migrations/*_dokumente.sql, Tabellen documents,
// document_revisions, document_reads) + Umwandlung Zeile ⇄ App.
// Schreiben: Die Aktionen in dokStore.ts (actD.create, updateMeta, updateRev, setSteps, setFlow, setCard, attachFile, newRevision …)
// ändern den Bestand wie bisher; im Supabase-Modus vergleicht store.commit vorher/nachher (diffDokumente) und speichert die
// Unterschiede (neue Dokumente, Stammdaten, neue Revisionen, Inhalt des Entwurfs). Einreichen, Zurückweisen, Freigabe, Zurückziehen,
// Überprüfung, Lesebestätigung, Verwerfen und Herunterladen laufen nur über die RPCs dok_*. Nummer, Namen und Zeitpunkte setzt der Server.
import type { AuditEntry, DokFile, DokKind, DokRevision, DokRead, Dokument } from '../types';
import { auditRoleOf, type AuditTrailRow } from './masterDataDb';
import { clip } from './util';

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Actor = { created_at: string; created_by: string; updated_at: string; updated_by: string };

export interface DocumentRow extends Actor {
  id: string; org_id: string; nr: string; kind: DokKind; title: string; mode: Dokument['mode']; process: string; owner: string; issuer: string;
  audience: string[]; review_months: number; next_review: string | null; last_review_at: string | null; last_review_by: string;
  withdrawn_at: string | null; withdrawn_by: string; withdraw_reason: string; active: boolean;
}
export interface RevisionRow extends Actor {
  id: string; org_id: string; document_id: string; rev: number; status: DokRevision['status']; change_reason: string; purpose: string; scope: string;
  steps: DokRevision['steps']; body: string; related: string; ext_version: string; file: DokFile | null; flow: DokRevision['flow']; card: DokRevision['card']; guide?: DokRevision['guide'];
  submitted_at: string | null; submitted_by: string; approved_at: string; approved_by: string; self_approved: boolean; valid_from: string | null;
  valid_until: string | null; hash: string; removed: boolean;
}
export interface ReadRow {
  id: string; org_id: string; document_id: string; rev: number; user_id: string | null; user_name: string; at: string;
  /** AP 5b: Unterweisung für Mitarbeitende ohne Konto */
  employee_id?: string | null; method?: 'selbst' | 'unterwiesen' | 'tablet'; confirmed_by?: string; note?: string;
}
const readFromRow = (x: ReadRow): DokRead => ({
  rev: x.rev, user: x.user_name, at: x.at,
  ...(x.method === 'unterwiesen' && x.employee_id ? { method: 'unterwiesen' as const, employeeId: x.employee_id, by: x.confirmed_by ?? '', ...(x.note ? { note: x.note } : {}) } : {}),
  ...(x.method === 'tablet' && x.employee_id ? { method: 'tablet' as const, employeeId: x.employee_id, by: x.confirmed_by ?? '' } : {}),
});

// ---------- Zeile → App ----------
const revFromRow = (r: RevisionRow): DokRevision => ({
  rev: r.rev, status: r.status, createdAt: r.created_at, createdBy: r.created_by, changeReason: r.change_reason, purpose: r.purpose, scope: r.scope,
  steps: r.steps ?? [], body: r.body, related: r.related, extVersion: r.ext_version, file: r.file ?? null, flow: r.flow ?? null, card: r.card ?? null, guide: r.guide ?? null,
  submittedAt: r.submitted_at, submittedBy: r.submitted_by || null, approvedAt: r.approved_at || null, approvedBy: r.approved_by || null,
  ...(r.self_approved ? { selfApproved: true } : {}), validFrom: r.valid_from, validUntil: r.valid_until, hash: r.hash,
});
export const dokFromRow = (d: DocumentRow, revs: RevisionRow[], reads: ReadRow[]): Dokument => ({
  id: d.id, nr: d.nr, kind: d.kind, title: d.title, mode: d.mode, process: d.process, owner: d.owner, issuer: d.issuer, audience: d.audience ?? [],
  reviewMonths: d.review_months, nextReview: d.next_review, lastReviewAt: d.last_review_at, lastReviewBy: d.last_review_by || null,
  revisions: revs.slice().sort((a, b) => a.rev - b.rev).map(revFromRow),
  reads: reads.map(readFromRow),
  createdAt: d.created_at, updatedAt: d.updated_at, withdrawnAt: d.withdrawn_at, withdrawnBy: d.withdrawn_by || null, withdrawReason: d.withdraw_reason,
});

// ---------- App → Zeile ----------
const metaCols = (d: Dokument) => ({ kind: d.kind, title: d.title, process: d.process, owner: d.owner, issuer: d.issuer, audience: d.audience, review_months: d.reviewMonths });
const revCols = (r: DokRevision) => ({
  change_reason: r.changeReason, purpose: r.purpose, scope: r.scope, steps: r.steps, body: r.body, related: r.related, ext_version: r.extVersion,
  file: r.file ?? null, flow: r.flow ?? null, card: r.card ?? null, ...(r.guide ? { guide: r.guide } : {}),
});
function patchOf<T extends Record<string, unknown>>(a: T, b: T): Partial<T> {
  const p: Partial<T> = {};
  (Object.keys(b) as (keyof T)[]).forEach((k) => { if (JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null)) p[k] = b[k]; });
  return p;
}

/** Dokumente, deren Nummer automatisch vorgeschlagen wurde (Feld leer gelassen): die endgültige Nummer vergibt der Server */
export const autoNumbered = new Set<string>();

type Table = 'documents' | 'document_revisions';
export type DokOp =
  | { kind: 'insert'; table: Table; rows: Record<string, unknown>[] }
  | { kind: 'update'; table: Table; match: Record<string, string | number>; patch: Record<string, unknown> };

/** Unterschiede zwischen zwei Ständen → Schreibschritte. Entfernte Dokumente/Revisionen (Verwerfen) und Status laufen über RPCs. */
export function diffDokumente(prev: Dokument[], next: Dokument[], orgId: string, newId: () => string): DokOp[] {
  const heads: Record<string, unknown>[] = [];
  const revs: Record<string, unknown>[] = [];
  const upd: DokOp[] = [];
  const old = new Map(prev.map((d) => [d.id, d]));
  for (const d of next) {
    if (!UUID.test(d.id)) continue;
    const o = old.get(d.id);
    if (o === d) continue;
    if (!o) heads.push({ id: d.id, org_id: orgId, nr: autoNumbered.has(d.id) ? '' : d.nr, mode: d.mode, ...metaCols(d) });
    else {
      const p = patchOf(metaCols(o), metaCols(d));
      if (Object.keys(p).length) upd.push({ kind: 'update', table: 'documents', match: { id: d.id }, patch: p });
    }
    const orev = new Map((o?.revisions ?? []).map((r) => [r.rev, r]));
    for (const r of d.revisions) {
      const x = orev.get(r.rev);
      if (!x) { if (r.status === 'entwurf') revs.push({ id: newId(), org_id: orgId, document_id: d.id, rev: r.rev, ...revCols(r) }); continue; }
      // Nur der Inhalt eines Entwurfs geht als Feldänderung an den Server
      if (x === r || x.status !== 'entwurf' || r.status !== 'entwurf') continue;
      const p = patchOf(revCols(x), revCols(r));
      if (Object.keys(p).length) upd.push({ kind: 'update', table: 'document_revisions', match: { document_id: d.id, rev: r.rev, status: 'entwurf' }, patch: p });
    }
  }
  return [
    ...(heads.length ? [{ kind: 'insert' as const, table: 'documents' as const, rows: heads }] : []),
    ...(revs.length ? [{ kind: 'insert' as const, table: 'document_revisions' as const, rows: revs }] : []),
    ...upd,
  ];
}

// ---------- Audit-Trail aus audit_log ----------
type Change = { old?: unknown; new?: unknown };
const LABEL: Record<string, string> = {
  title: 'Titel', kind: 'Dokumentart', process: 'Prozess / Bereich', owner: 'Verantwortlich', issuer: 'Herausgeber', audience: 'Zielgruppe',
  review_months: 'Überprüfung alle (Monate)', purpose: 'Zweck', scope: 'Geltungsbereich', body: 'Weitere Festlegungen', related: 'Mitgeltende Unterlagen',
  change_reason: 'Änderungsgrund', ext_version: 'Ausgabe des Herausgebers', steps: 'Ablauf', flow: 'Prozess', card: 'Prüfkarte', guide: 'Bildanleitung', file: 'Datei',
};
const q = (v: unknown) => (v === null || v === undefined || v === '' ? '(leer)' : `„${clip(String(v), 60)}“`);
const SCALAR = (v: unknown) => v === null || ['string', 'number', 'boolean'].includes(typeof v);
const fileText = (f: unknown) => { const x = f as DokFile | null; return x ? `${q(x.name)} (SHA-256 ${String(x.sha256).slice(0, 16)}…)` : '(keine)'; };

/** Audit-Einträge für die Ansicht – Typ 'dok', ID = Dokument (wie bisher lokal) */
export function dokAuditEntry(r: AuditTrailRow): AuditEntry | null {
  if (r.entity_type !== 'dok') return null;
  // Prüfergebnisse an der Karte (pk_records_save) lädt der Bereich „pruefkarten“
  if (r.action === 'insert' && r.text.startsWith('Prüfung erfasst an')) return null;
  const ch = (r.changes ?? {}) as unknown as Record<string, Change> & { _t?: string; _label?: string };
  const base = { id: `al-${r.id}`, ts: new Date(r.at).toISOString(), role: auditRoleOf(r.by_level), user: r.by_name, hash: r.hash, entityType: 'dok' as const, entityId: r.entity_id, ref: r.ref ?? '' };
  const fields = Object.keys(ch).filter((k) => !k.startsWith('_'));
  const list = () => fields.map((k) => (k === 'file' ? `Datei: ${fileText(ch.file.new)}` : SCALAR(ch[k].new) ? `${LABEL[k] ?? k}: ${q(ch[k].old)} → ${q(ch[k].new)}` : `${LABEL[k] ?? k} geändert`)).join(' · ');
  if (ch._t === 'document_revisions') {
    const rev = String(ch._label ?? '');
    if (r.action === 'insert') return { ...base, text: rev === '1' ? 'Rev. 1 als Entwurf angelegt' : `Rev. ${rev} als Entwurf begonnen – Änderungsgrund: ${q(ch.change_reason?.new)}` };
    return { ...base, text: `Rev. ${rev} · ${list()}` };
  }
  if (ch._t === 'document_reads') return { ...base, text: r.text };
  if (r.action === 'insert' && !ch._t && 'title' in ch) return { ...base, text: `Dokument angelegt: ${q(ch.title?.new)} – verantwortlich ${String(ch.owner?.new || '–')}` };
  if (r.text.startsWith('Geändert: ')) return { ...base, text: list() || r.text };
  return { ...base, text: r.text };
}
