// Supabase-Typen für Fehlermeldungen, Ursachenanalysen und 8D-Reports (passend zu supabase/migrations/*_qualitaet.sql) + Umwandlung
// Zeile ⇄ App. Schreiben im Supabase-Modus (Bereich „fehler“, AP 1e):
//   · Feldänderungen gleicht store.commit ab (diffFehler): neue Meldung → insert (+ Fotos), geänderte Felder → update. Status,
//     Abschluss, Freigabe, 8D-Verknüpfung und kurzer Weg werden dabei NIE geschrieben – die laufen über die RPCs (siehe db/fehler.ts).
//   · Neue Analysen und 8D-Reports legt nur der Server an (analysis_start, report_create).
//   · Fotos: komprimierte Bilder im Datei-Speicher (AP 1k, Schlüssel defect-photo:<id>), Altbestand als data-URL in defect_photos;
//     Größe und SHA-256 rechnet der Server. Entfernt = active false.
//   · Ishikawa-Ursachen werden am Server nie gelöscht: in der App entfernte Ursachen gehen mit removed: true mit; beim Laden
//     blendet die App sie aus und hält sie für das nächste Speichern bereit (hiddenCauses).
import { EVAL_LABEL, type Analysis, type AuditEntry, type Defect, type Direction, type IshikawaCause, type M7Cat, type Report8D, type Status } from '../types';
import { auditRoleOf, type AuditTrailRow } from './masterDataDb';
import { clip } from './util';
import { originOf } from './directionLogic';
import { supplierIdFromRow, withSupplierCol } from './supplierDb';

type Json = string | number | boolean | null | { [k: string]: Json } | Json[];
interface Stamp { created_at: string; created_by: string; updated_at: string; updated_by: string }
export interface DefectRow extends Stamp {
  id: string; org_id: string; nr: string; reporter: string; reporter_role: Defect['reporterRole']; reported_by: string | null;
  article: string; article_ref: Json | null; batch: string; error_type: string; error_type_id: string | null; location: string; location_id: string | null;
  blocked: boolean | null; qty: number | null; description: string; status: Status; closure: Json | null; status_note: string;
  origin: 'intern' | 'reklamation'; product_group: string; delivery_date: string | null; fehlerbild: string; settlement: '' | 'kulanz' | 'verrechnet'; fehlerbild_proposal: string;
  supplier: string; supplier_id?: string | null;
  direction?: Direction | null; direction_source?: '' | 'altbestand' | 'erfasst' | 'umgestuft'; direction_reason?: string; customer?: string;
  review_state?: 'erstpruefung' | 'freigegeben' | 'geschlossen' | null; review_dept?: string | null; review_due?: string | null; review_by?: string; review_at?: string | null; review_reason?: string;
}
/** Foto einer Meldung: seit 1k im Datei-Speicher (file_key → file_objects); data_url nur noch Altbestand bis zum Umzug */
export interface DefectPhotoRow extends Stamp { id: string; org_id: string; defect_id: string; data_url: string | null; file_key: string | null; mime: string; size_bytes: number; sha256: string; sort_order: number; active: boolean }
/** Schlüssel eines Fotos im Datei-Speicher (fileStore / file_objects) */
export const photoFileKey = (photoId: string) => `defect-photo:${photoId}`;
export interface AnalysisRow extends Stamp {
  id: string; org_id: string; nr: string; defect_id: string; problem: string; whys: string[]; root_cause: string;
  ishikawa: Record<string, (IshikawaCause & { removed?: boolean })[]>; status: Status; report_id: string | null;
  short_closed_by: string | null; short_closed_at: string | null; status_note: string; short_reason?: string;
}
export interface Report8DRow extends Stamp {
  id: string; org_id: string; nr: string; defect_id: string; analysis_id: string; status: Status; status_note: string;
  title: string; supplier: string; supplier_id?: string | null; sponsor: string; start_date: string | null; d1_leader: string; d1_team: string; d1_partner: string;
  d2_problem: string; d2_gap: string; is_not: Json; d3_containment: string; d3_customer: string; d3_effect: string; d3_risk: string;
  d4_root_cause: string; d4_tun: string; d4_sua: string; d4_sun: string; decision: Json; d6_method: string; d6_result: Report8D['d6Result'];
  d6_date: string | null; d6_lifted: boolean; d7_text: string; d7_checks: Json; d8_text: string; d8_date: string | null; d8_understood: boolean;
  d8_effective: boolean; d8_comment: string; review_partner: string; effort: Json; fmea_skip: string | null; approved_by: string | null; approved_at: string | null;
}

// ---------- Feldzuordnung App ⇄ Zeile ----------
// Meldung: nur Inhaltsfelder (Status/Abschluss/Melder setzt der Server)
const DEFECT_COLS = {
  article: 'article', articleRef: 'article_ref', batch: 'batch', errorType: 'error_type', errorTypeId: 'error_type_id', location: 'location', locationId: 'location_id',
  blocked: 'blocked', qty: 'qty', description: 'description', origin: 'origin', productGroup: 'product_group', deliveryDate: 'delivery_date',
  fehlerbild: 'fehlerbild', settlement: 'settlement', fehlerbildProposal: 'fehlerbild_proposal', supplier: 'supplier', supplierId: 'supplier_id', customer: 'customer',
} as const satisfies Partial<Record<keyof Defect, keyof DefectRow>>;
/** Beim Aktualisieren geht die Herkunft nie mit: Richtung und origin ändern sich nur über defect_set_direction (der Server spiegelt origin) */
const DEFECT_UPDATE_COLS = Object.fromEntries(Object.entries(DEFECT_COLS).filter(([k]) => k !== 'origin')) as Record<string, string>;
const REPORT_COLS = {
  title: 'title', supplier: 'supplier', supplierId: 'supplier_id', sponsor: 'sponsor', startDate: 'start_date', d1Leader: 'd1_leader', d1Team: 'd1_team', d1Partner: 'd1_partner',
  d2Problem: 'd2_problem', d2Gap: 'd2_gap', isNot: 'is_not', d3Containment: 'd3_containment', d3Customer: 'd3_customer', d3Effect: 'd3_effect', d3Risk: 'd3_risk',
  d4RootCause: 'd4_root_cause', d4Tun: 'd4_tun', d4Sua: 'd4_sua', d4Sun: 'd4_sun', decision: 'decision', d6Method: 'd6_method', d6Result: 'd6_result',
  d6Date: 'd6_date', d6Lifted: 'd6_lifted', d7Text: 'd7_text', d7Checks: 'd7_checks', d8Text: 'd8_text', d8Date: 'd8_date', d8Understood: 'd8_understood',
  d8Effective: 'd8_effective', d8Comment: 'd8_comment', reviewPartner: 'review_partner', effort: 'effort', fmeaSkip: 'fmea_skip',
} as const satisfies Partial<Record<keyof Report8D, keyof Report8DRow>>;
const DATE_COLS = new Set(['delivery_date', 'start_date', 'd6_date', 'd8_date']);
const toCol = (col: string, v: unknown): unknown => (DATE_COLS.has(col) ? (v ? v : null) : v === undefined ? null : v);
const s = (v: string | null | undefined) => v ?? '';
const opt = (v: string | null | undefined) => (v ? v : undefined);

// ---------- Zeile → App ----------
export const defectFromRow = (r: DefectRow, photos: string[]): Defect => ({
  id: r.id, nr: r.nr, createdAt: r.created_at, reporterRole: r.reporter_role, reporter: r.reporter, article: r.article,
  ...(r.article_ref ? { articleRef: r.article_ref as unknown as NonNullable<Defect['articleRef']> } : {}),
  batch: r.batch, errorType: r.error_type, location: r.location, errorTypeId: opt(r.error_type_id), locationId: opt(r.location_id),
  blocked: r.blocked, qty: r.qty, description: r.description, photos, status: r.status,
  ...(r.closure && (r.closure as { kind?: string }).kind ? { closure: r.closure as unknown as NonNullable<Defect['closure']> } : {}),
  origin: r.origin, productGroup: opt(r.product_group), deliveryDate: opt(r.delivery_date), fehlerbild: opt(r.fehlerbild),
  settlement: r.settlement || undefined, fehlerbildProposal: opt(r.fehlerbild_proposal),
  ...(r.supplier ? { supplier: r.supplier } : {}), ...supplierIdFromRow(r),
  ...(r.direction ? { direction: r.direction, directionSource: r.direction_source ?? '' } : {}), ...(r.direction_reason ? { directionReason: r.direction_reason } : {}), ...(r.customer ? { customer: r.customer } : {}),
  ...(r.review_state ? { reviewState: r.review_state, reviewDept: opt(r.review_dept), reviewDue: opt(r.review_due), reviewBy: opt(r.review_by), reviewAt: opt(r.review_at), reviewReason: opt(r.review_reason) } : {}),
});
const CATS: M7Cat[] = ['Mensch', 'Maschine', 'Methode', 'Material', 'Mitwelt', 'Messung', 'Management'];
/** Analyse für die App: entfernte Ursachen ausgeblendet (hidden = die entfernten, für das nächste Speichern) */
export function analysisFromRow(r: AnalysisRow): { a: Analysis; hidden: Record<string, IshikawaCause[]> } {
  const ishikawa = {} as Analysis['ishikawa'];
  const hidden: Record<string, IshikawaCause[]> = {};
  for (const c of CATS) {
    const all = Array.isArray(r.ishikawa?.[c]) ? r.ishikawa[c] : [];
    ishikawa[c] = all.filter((x) => !x.removed).map(({ removed: _r, ...x }) => x);
    const rem = all.filter((x) => x.removed);
    if (rem.length) hidden[c] = rem;
  }
  const whys = Array.isArray(r.whys) ? [...r.whys, '', '', '', '', ''].slice(0, 5) : ['', '', '', '', ''];
  return {
    a: {
      id: r.id, defectId: r.defect_id, nr: r.nr, createdAt: r.created_at, problem: r.problem, whys, rootCause: r.root_cause, ishikawa, status: r.status,
      reportId: r.report_id, ...(r.short_closed_at ? { shortClosed: { by: s(r.short_closed_by), at: r.short_closed_at } } : {}), ...(r.short_reason ? { shortReason: r.short_reason } : {}),
    },
    hidden,
  };
}
export function reportFromRow(r: Report8DRow, base: Report8D): Report8D {
  const out = { ...base, id: r.id, nr: r.nr, defectId: r.defect_id, analysisId: r.analysis_id, createdAt: r.created_at, status: r.status,
    approvedBy: r.approved_by, approvedAt: r.approved_at } as Report8D & Record<string, unknown>;
  for (const [k, col] of Object.entries(REPORT_COLS)) {
    const v = (r as unknown as Record<string, unknown>)[col];
    out[k] = DATE_COLS.has(col) ? s(v as string | null) : k === 'fmeaSkip' ? (v ?? undefined) : v ?? (base as unknown as Record<string, unknown>)[k];
  }
  return out as Report8D;
}

// ---------- App → Zeile ----------
export function defectToInsert(d: Defect, orgId: string): Partial<DefectRow> {
  const out: Record<string, unknown> = { id: d.id, org_id: orgId, nr: '' };
  for (const [k, col] of Object.entries(DEFECT_COLS)) out[col] = toCol(col, (d as unknown as Record<string, unknown>)[k]);
  out.origin = d.direction ? originOf(d.direction) : d.origin ?? 'intern'; if (d.direction) out.direction = d.direction; out.settlement = d.settlement ?? ''; out.product_group = d.productGroup ?? ''; out.fehlerbild = d.fehlerbild ?? '';
  out.fehlerbild_proposal = d.fehlerbildProposal ?? ''; out.article = d.article ?? ''; out.batch = d.batch ?? ''; out.location = d.location ?? ''; out.description = d.description ?? '';
  out.supplier = d.supplier ?? '';
  return withSupplierCol(out) as Partial<DefectRow>;
}
/** Vorbefüllter 8D für report_create (Spalten wie die Zeile) */
export function reportToRow(r: Report8D): Record<string, unknown> {
  const out: Record<string, unknown> = { id: r.id };
  for (const [k, col] of Object.entries(REPORT_COLS)) out[col] = toCol(col, (r as unknown as Record<string, unknown>)[k]);
  return withSupplierCol(out);
}
const changedCols = <T extends object>(cols: Record<string, string>, o: T, n: T): Record<string, unknown> => {
  const patch: Record<string, unknown> = {};
  for (const [k, col] of Object.entries(cols)) {
    const a = (o as Record<string, unknown>)[k], b = (n as Record<string, unknown>)[k];
    if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) patch[col] = toCol(col, b);
  }
  return withSupplierCol(patch);
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (id: string) => UUID.test(id);

/** Ishikawa zum Speichern: aktuelle Ursachen + in der App entfernte (removed: true) + früher entfernte (hidden) */
export function ishikawaToRow(prev: Analysis['ishikawa'], next: Analysis['ishikawa'], hidden: Record<string, IshikawaCause[]> = {}): AnalysisRow['ishikawa'] {
  const out: AnalysisRow['ishikawa'] = {};
  for (const c of CATS) {
    const now = next[c] ?? [];
    const ids = new Set(now.map((x) => x.id));
    const gone = (prev[c] ?? []).filter((x) => !ids.has(x.id)).map((x) => ({ ...x, removed: true }));
    const old = (hidden[c] ?? []).filter((x) => !ids.has(x.id) && !gone.some((g) => g.id === x.id)).map((x) => ({ ...x, removed: true }));
    out[c] = [...now, ...gone, ...old];
  }
  return out;
}

export type FehlerOp =
  | { kind: 'defect_insert'; d: Defect }
  | { kind: 'defect_update'; id: string; patch: Record<string, unknown> }
  | { kind: 'photos'; defectId: string; added: string[]; removed: string[]; all: string[] }
  | { kind: 'analysis_update'; id: string; patch: Record<string, unknown> }
  | { kind: 'report_update'; id: string; patch: Record<string, unknown> };
type Slices = { defects: Defect[]; analyses: Analysis[]; reports: Report8D[] };

/** Feldänderungen zwischen zwei Ständen – ohne Status/Abschluss/Verknüpfung (RPC) und ohne neue Analysen/8D (Server legt an) */
export function diffFehler(prev: Slices, next: Slices, hidden: (analysisId: string) => Record<string, IshikawaCause[]> = () => ({})): FehlerOp[] {
  const out: FehlerOp[] = [];
  if (prev.defects !== next.defects) {
    const old = new Map(prev.defects.map((d) => [d.id, d]));
    for (const d of next.defects) {
      if (!isUuid(d.id)) continue;
      const o = old.get(d.id);
      if (!o) { out.push({ kind: 'defect_insert', d }); if (d.photos.length) out.push({ kind: 'photos', defectId: d.id, added: d.photos, removed: [], all: d.photos }); continue; }
      if (o === d) continue;
      const patch = changedCols(DEFECT_UPDATE_COLS, o, d);
      if (Object.keys(patch).length) out.push({ kind: 'defect_update', id: d.id, patch });
      if (o.photos !== d.photos) {
        const added = d.photos.filter((p) => !o.photos.includes(p)), removed = o.photos.filter((p) => !d.photos.includes(p));
        if (added.length || removed.length) out.push({ kind: 'photos', defectId: d.id, added, removed, all: d.photos });
      }
    }
  }
  if (prev.analyses !== next.analyses) {
    const old = new Map(prev.analyses.map((a) => [a.id, a]));
    for (const a of next.analyses) {
      const o = old.get(a.id);
      if (!o || o === a || !isUuid(a.id)) continue;
      const patch: Record<string, unknown> = {};
      if (a.problem !== o.problem) patch.problem = a.problem;
      if (a.rootCause !== o.rootCause) patch.root_cause = a.rootCause;
      if (JSON.stringify(a.whys) !== JSON.stringify(o.whys)) patch.whys = a.whys;
      if (JSON.stringify(a.ishikawa) !== JSON.stringify(o.ishikawa)) patch.ishikawa = ishikawaToRow(o.ishikawa, a.ishikawa, hidden(a.id));
      if (Object.keys(patch).length) out.push({ kind: 'analysis_update', id: a.id, patch });
    }
  }
  if (prev.reports !== next.reports) {
    const old = new Map(prev.reports.map((r) => [r.id, r]));
    for (const r of next.reports) {
      const o = old.get(r.id);
      if (!o || o === r || !isUuid(r.id)) continue;
      const patch = changedCols(REPORT_COLS, o, r);
      if (Object.keys(patch).length) out.push({ kind: 'report_update', id: r.id, patch });
    }
  }
  return out;
}

// ---------- Audit-Trail aus audit_log (AP 1e) ----------
// audit_row schreibt je Zeile (entity_type 'defect' / 'analysis' / '8d', changes {feld: {old, new}}); Fotos schreibt der Server mit
// fertigem Text. Für die Anzeige wird daraus ein Eintrag wie im lokalen Audit-Trail.
type Change = { old?: unknown; new?: unknown };
export interface FehlerLookup { defectNr(id: string): string; analysisNr(id: string): string; reportNr(id: string): string }
const show = (v: unknown) => (v === true ? 'Ja' : v === false ? 'Nein' : v === null || v === undefined || v === '' ? '(leer)' : `„${clip(String(v), 48)}“`);
const STATUS_LABEL: Record<Status, string> = { offen: 'Offen', in_arbeit: 'In Arbeit', in_pruefung: 'In Prüfung', freigegeben: 'Freigegeben' };
const st = (v: unknown) => STATUS_LABEL[v as Status] ?? String(v ?? '–');
const DEFECT_LABEL: Record<string, string> = {
  article: 'Artikel / Bauteil', batch: 'Charge / Auftrag', error_type: 'Fehlerart', location: 'Fehlerort', blocked: 'Sofort-Sperre', qty: 'Betroffene Menge',
  description: 'Fehlerbeschreibung', origin: 'Herkunft', product_group: 'Produktgruppe', delivery_date: 'Lieferdatum', fehlerbild: 'Fehlerbild (Pareto)',
  settlement: 'Abrechnung (Kulanz / verrechnet)', fehlerbild_proposal: 'Vorschlag Fehlerbild',
};
const REPORT_LABEL: Record<string, string> = {
  d1_leader: 'D1 Teamleiter', d1_team: 'D1 Teammitglieder', d1_partner: 'D1 Kunde / Ansprechpartner', d2_problem: 'D2 Problembeschreibung',
  d3_containment: 'D3 Sofortmaßnahmen', d3_customer: 'D3 Kunden-Stellungnahme', d4_root_cause: 'D4 Technische Ursache Auftreten', fmea_skip: '8D→FMEA nicht übertragen (Begründung)',
  d6_method: 'D6 Prüfmethode', d6_result: 'D6 Ergebnis', d6_date: 'D6 Prüfdatum', d7_text: 'D7 Vorbeugung', d8_text: 'D8 Abschluss', d8_date: 'D8 Abschlussdatum',
  title: 'Titel', supplier: 'Lieferant', sponsor: 'Sponsor', start_date: 'Startdatum', effort: 'Aufwand', is_not: 'D2 IST / IST-NICHT', d2_gap: 'D2 Lückenanalyse (GAP)',
  d3_effect: 'D3 Wirksamkeitsnachweis', d3_risk: 'D3 Restrisiko / Nebenwirkungen', d4_tun: 'D4 Technische Ursache Nicht-Entdeckung', d4_sua: 'D4 Systemische Ursache Auftreten',
  d4_sun: 'D4 Systemische Ursache Nicht-Entdeckung', decision: 'D5 Entscheidungsmatrix', d6_lifted: 'D6 Sofortmaßnahme aufgehoben', d7_checks: 'D7 Checkliste',
  review_partner: 'D8 Review-Partner', d8_understood: 'D8 Ursache verstanden', d8_effective: 'D8 Maßnahmen dauerhaft wirksam', d8_comment: 'D8 Kommentar',
};
const fieldLines = (ch: Record<string, Change>, labels: Record<string, string>) => Object.keys(labels).filter((k) => k in ch).map((k) => {
  const a = ch[k].old, b = ch[k].new;
  return (a && typeof a === 'object') || (b && typeof b === 'object') ? `${labels[k]}: aktualisiert` : `${labels[k]}: ${show(a)} → ${show(b)}`;
});
/** Ishikawa-Änderungen wie in store.ts (ergänzt, entfernt, Bewertung, wahrscheinlich, Nachweis …) */
function ishikawaLines(o: AnalysisRow['ishikawa'] | undefined, n: AnalysisRow['ishikawa'] | undefined): string[] {
  const out: string[] = [];
  for (const c of CATS) {
    const before = new Map((o?.[c] ?? []).map((x) => [x.id, x]));
    for (const x of n?.[c] ?? []) {
      const b = before.get(x.id);
      if (!b) { if (!x.removed) out.push(`Ishikawa ${c}: Ursache ergänzt – ${show(x.text)}`); continue; }
      if (x.removed && !b.removed) { out.push(`Ishikawa ${c}: Ursache entfernt – ${show(x.text)}`); continue; }
      const t: string[] = [];
      if ((x.eval ?? 'moeglich') !== (b.eval ?? 'moeglich')) t.push(`Bewertung: ${EVAL_LABEL[b.eval ?? 'moeglich']} → ${EVAL_LABEL[x.eval ?? 'moeglich']}`);
      else if (x.likely !== b.likely) t.push(x.likely ? 'als wahrscheinlich markiert' : 'als nicht mehr wahrscheinlich markiert');
      if ((x.side ?? 'auftreten') !== (b.side ?? 'auftreten')) t.push(`Zuordnung: ${x.side === 'nicht_entdeckt' ? 'Nicht-Entdeckung' : 'Auftreten'}`);
      if ((x.evidence ?? '') !== (b.evidence ?? '')) t.push(`Nachweis: ${show(x.evidence)}`);
      if ((x.owner ?? '') !== (b.owner ?? '')) t.push(`Verantwortlich: ${show(x.owner)}`);
      if ((x.due ?? '') !== (b.due ?? '')) t.push(`Termin: ${show(x.due)}`);
      if (t.length) out.push(`Ishikawa ${c} – ${show(x.text)}: ${t.join(' · ')}`);
    }
  }
  return out;
}

/** Ein Eintrag aus audit_trail_v (source 'audit', entity_type 'defect' / 'analysis' / '8d') → Eintrag für den Audit-Trail; null = nicht anzeigen */
export function fehlerAuditEntry(r: AuditTrailRow, look: FehlerLookup): AuditEntry | null {
  const ch = (r.changes ?? {}) as unknown as Record<string, Change>;
  const nw = (k: string) => ch[k]?.new;
  const has = (k: string) => k in ch;
  const isNew = r.action === 'insert';
  const base = { id: `al-${r.id}`, ts: new Date(r.at).toISOString(), role: auditRoleOf(r.by_level), user: r.by_name, hash: r.hash, entityId: r.entity_id };
  const lines: string[] = [];
  if (r.entity_type === 'defect') {
    const ref = look.defectNr(r.entity_id) || r.ref || 'Fehlermeldung';
    if (has('photo')) return { ...base, entityType: 'defect', ref, text: r.text };                                   // Foto (Text vom Server)
    if (isNew) return { ...base, entityType: 'defect', ref, text: `Fehlermeldung angelegt (Sofort-Sperre: ${nw('blocked') === true ? 'Ja' : 'Nein'})` };
    if (has('status')) {
      const cl = nw('closure') as { kind?: string; action?: string; reason?: string } | null | undefined;
      if (nw('status') === 'freigegeben' && cl?.kind === 'sofort') lines.push(`Einstufung: Sofort erledigt (${cl.action ?? ''}) – ${show(cl.reason)}. Status: → Freigegeben, keine Ursachenanalyse nötig`);
      else if (nw('status') === 'freigegeben' && cl?.kind === 'kurz') lines.push(`Status: → Freigegeben (${cl.reason ?? 'kurzer Weg'} – Meldung abgeschlossen)`);
      else if (nw('status') === 'offen' && has('status_note')) lines.push(`Meldung wieder geöffnet – Grund: ${show(nw('status_note'))}`);
      else lines.push(`Status: ${st(ch.status.old)} → ${st(nw('status'))}`);
    }
    lines.push(...fieldLines(ch, DEFECT_LABEL));
    return lines.length ? { ...base, entityType: 'defect', ref, text: lines.join(' · ') } : null;
  }
  if (r.entity_type === 'analysis') {
    const ref = look.analysisNr(r.entity_id) || r.ref || 'Analyse';
    if (isNew) return { ...base, entityType: 'analysis', ref, text: `Ursachenanalyse aus ${look.defectNr(String(nw('defect_id') ?? ''))} gestartet (Stammdaten übernommen)` };
    if (has('report_id') && nw('report_id')) lines.push(`In 8D-Report ${look.reportNr(String(nw('report_id')))} überführt`);
    else if (has('short_closed_at') && nw('short_closed_at')) lines.push('Analyse ohne 8D abgeschlossen (kurzer Weg) – Maßnahmen im Maßnahmen-Cockpit');
    else if (has('short_closed_at')) lines.push(`Kurzer Weg aufgehoben – Grund: ${show(nw('status_note'))}`);
    if (has('problem')) lines.push(`Problemstellung: ${show(ch.problem.old)} → ${show(nw('problem'))}`);
    if (has('root_cause')) lines.push(`Grundursache: ${show(ch.root_cause.old)} → ${show(nw('root_cause'))}`);
    if (has('whys')) {
      const a = (ch.whys.old as string[] | undefined) ?? [], b = (nw('whys') as string[] | undefined) ?? [];
      b.forEach((w, i) => { if ((a[i] ?? '') !== (w ?? '')) lines.push(`Warum ${i + 1}: ${show(a[i])} → ${show(w)}`); });
    }
    if (has('ishikawa')) lines.push(...ishikawaLines(ch.ishikawa.old as AnalysisRow['ishikawa'], nw('ishikawa') as AnalysisRow['ishikawa']));
    return lines.length ? { ...base, entityType: 'analysis', ref, text: lines.join(' · ') } : null;
  }
  if (r.entity_type === '8d') {
    const ref = look.reportNr(r.entity_id) || r.ref || '8D';
    if (r.text.startsWith('Abschluss-Feedback')) return { ...base, entityType: '8d', ref, text: r.text };
    if (isNew) return { ...base, entityType: '8d', ref, text: `8D-Report aus ${look.analysisNr(String(nw('analysis_id') ?? ''))} / ${look.defectNr(String(nw('defect_id') ?? ''))} angelegt (D1–D4 aus Meldung und Analyse vorbefüllt)` };
    if (has('status')) lines.push(`Status: ${st(ch.status.old)} → ${st(nw('status'))}${nw('status_note') ? ` (${String(nw('status_note'))})` : ''}${nw('status') === 'freigegeben' && nw('approved_by') ? ` – freigegeben durch ${String(nw('approved_by'))}` : ''}`);
    lines.push(...fieldLines(ch, REPORT_LABEL));
    return lines.length ? { ...base, entityType: '8d', ref, text: lines.join(' · ') } : null;
  }
  return null;
}
