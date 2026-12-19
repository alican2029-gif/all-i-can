// Supabase-Typen für Prüf-Routing, Maßprotokolle und Toleranztabellen (passend zu supabase/migrations/*_pruefen.sql,
// Tabellen routing_rules, inspection_orders, protocols, protocol_rows, norm_tables) + Umwandlung Zeile ⇄ App.
// Schreiben: actP (pruefStore.ts) ändert wie bisher die Bestände; im Supabase-Modus vergleicht store.commit vorher/nachher
// (diffPruefen) und schreibt nur Feldänderungen. Ablauf, Frist, Lagerplätze und Ergebnis eines Prüfauftrags sowie Status und
// Siegel eines Maßprotokolls werden dabei NIE geschrieben – die laufen über order_advance / protocol_generate / _sign / _reopen.
// Maßzeilen sind eigene Zeilen (protocol_rows): jede Änderung wird einzeln gespeichert, entfernte Zeilen nur markiert.
import { alignText, markupText } from './pruefLogic';
import { MARK_KIND_LABEL, MASS_TOOL_LABEL, STAGE_LABEL, type AuditEntry, type MassMarkup, type MassModel, type DxfUnits, type MassAlign, type MassBalloon, type MassIstMeta, type MassProtokoll, type MassRow, type MassScan, type MassTool, type NormTable, type PruefAuftrag, type PruefStage, type RoutingRule } from '../types';
import { auditRoleOf, type AuditTrailRow } from './masterDataDb';
import { clip } from './util';
import { supplierIdFromRow, withSupplierCol } from './supplierDb';

type Meta = { created_at: string; created_by: string; updated_at: string; updated_by: string };
export interface RuleRow extends Meta {
  id: string; org_id: string; cat: RoutingRule['cat']; phase: RoutingRule['phase']; scenario: string; dept: string | null; suffix: string | null;
  flow: RoutingRule['flow']; keep_hook: boolean; due_days: number; note: string;
}
export interface NormTableRow extends Meta {
  id: string; org_id: string; seed_key: string | null; code: string; cls: string; title: string; kind: NormTable['kind']; lookup: NormTable['lookup'];
  crit2_label: string; rows: NormTable['rows']; note: string; source: string; active: boolean;
}
export interface OrderRow extends Meta {
  id: string; org_id: string; nr: string; source: PruefAuftrag['source']; cat: PruefAuftrag['cat']; order_no: string; article_no: string; article: string;
  article_ref: PruefAuftrag['articleRef'] | null; supplier: string; supplier_id?: string | null; qty: number | null; unit: string; expected: string | null; lagerort: string; requester: string;
  note: string; report_id: string | null; stage: PruefStage; stage_at: string; due: string | null; booked_place: string; request: PruefAuftrag['request'];
  handover_qty: string; result: PruefAuftrag['result']; result_note: string; protocol_id: string | null; defect_id: string | null; final_place: string; skip_lot: boolean;
  received_at?: string | null; on_time?: boolean | null; cert_required?: boolean; cert_exception?: string;
}
export interface ProtocolRow extends Meta {
  id: string; org_id: string; nr: string; order_id: string | null; status: MassProtokoll['status']; status_note: string; art_bez: string; art_nr: string;
  abteilung: string; ersteller: string; pruefling: string; lieferant: string; supplier_id?: string | null; card_doc_id?: string | null; card_rev?: number | null; datum: string | null; detail: string; drawing_no: string; drawing_rev: string;
  article_ref: MassProtokoll['articleRef'] | null; general_tol: string; crit2: number | null;
  file: { id: string; name: string; mime?: string; size?: number; path: string; sha256?: string; units?: DxfUnits } | null; signed_by: string | null; signed_at: string | null; hash: string | null;
  model?: { id: string; name: string; mime?: string; size?: number; path: string; sha256: string; format: MassModel['format'] } | null;
}
export interface ProtocolLineRow extends Meta {
  id: string; org_id: string; protocol_id: string; nr: number; feature: string; kind: MassRow['kind']; nominal: number | null; plus: number | null; minus: number | null;
  tol_source: MassRow['tolSource']; norm_ref: string; fit: string; leg: number | null; special: MassRow['special']; ai: boolean; confirmed: boolean;
  confidence: number | null; ist: number | null; gauge: string; remark: string; release: MassRow['release']; removed: boolean;
  balloon: MassBalloon | null; ist_meta: MassIstMeta | null;
}
export interface ProtocolScanRow extends Meta {
  id: string; org_id: string; protocol_id: string; name: string; sample: string;
  file: { id: string; name: string; mime?: string; size?: number; path: string; sha256: string }; units: DxfUnits;
  align: MassAlign | null; aligned_by: string | null; aligned_at: string | null; removed: boolean;
}

export interface ProtocolMarkupRow extends Meta {
  id: string; org_id: string; protocol_id: string; src: MassMarkup['src']; page: number | null; kind: MassMarkup['kind'];
  pts: [number, number][]; text: string; color: MassMarkup['color']; removed: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (id: string | null | undefined) => !!id && UUID.test(id);
const s = (v: string | null | undefined) => v ?? '';
const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const DATE_COLS = new Set(['expected', 'datum']);
const toCol = (col: string, v: unknown): unknown => (DATE_COLS.has(col) ? (v ? v : null) : v === undefined ? null : v);
/** Felder in Spalten übersetzen und nur die geänderten zurückgeben */
const changed = (cols: Record<string, string>, a: object, b: object): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  for (const [k, col] of Object.entries(cols)) {
    const x = (a as Record<string, unknown>)[k], y = (b as Record<string, unknown>)[k];
    if (!same(x, y)) out[col] = toCol(col, y);
  }
  return withSupplierCol(out);
};
const pick = (cols: Record<string, string>, o: object): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  for (const [k, col] of Object.entries(cols)) out[col] = toCol(col, (o as Record<string, unknown>)[k]);
  return withSupplierCol(out);
};

/** Kartenbezug (Paket 2.2) nur mitschicken, wenn gesetzt – so bleibt das Anlegen ohne Kartenbezug unverändert */
const omitEmptyCard = (o: Record<string, unknown>) => { if (o.card_doc_id == null) { delete o.card_doc_id; delete o.card_rev; } return o; };

// ---------- Prüfregeln ----------
const RULE_COLS = { scenario: 'scenario', dept: 'dept', suffix: 'suffix', flow: 'flow', keepHook: 'keep_hook', dueDays: 'due_days', note: 'note' } as const;
export const ruleFromRow = (r: RuleRow): RoutingRule => ({
  cat: r.cat, phase: r.phase, scenario: r.scenario, dept: r.dept, suffix: r.suffix, flow: r.flow, keepHook: r.keep_hook, dueDays: r.due_days, note: r.note,
});
/** Startwerte für pruef_init (aus SEED_RULES) */
export const ruleSeed = (r: RoutingRule) => ({ cat: r.cat, phase: r.phase, scenario: r.scenario, dept: r.dept, suffix: r.suffix, flow: r.flow, keepHook: r.keepHook, dueDays: r.dueDays, note: r.note });

// ---------- Normtabellen ----------
const NORM_COLS = { code: 'code', cls: 'cls', title: 'title', kind: 'kind', lookup: 'lookup', crit2Label: 'crit2_label', rows: 'rows', note: 'note', source: 'source', active: 'active' } as const;
export const normFromRow = (r: NormTableRow): NormTable => ({
  id: r.id, code: r.code, cls: r.cls, title: r.title, kind: r.kind, lookup: r.lookup, crit2Label: r.crit2_label, rows: Array.isArray(r.rows) ? r.rows : [],
  note: r.note, source: r.source, active: r.active, updatedAt: r.updated_at,
});
export const normToInsert = (n: NormTable, orgId: string) => ({ id: n.id, org_id: orgId, ...pick(NORM_COLS, n) });
/** Startwerte für pruef_init (aus seedNorms – die feste id ist der Startwert-Schlüssel) */
export const normSeed = (n: NormTable) => ({ seedKey: n.id, code: n.code, cls: n.cls, title: n.title, kind: n.kind, lookup: n.lookup, crit2Label: n.crit2Label, rows: n.rows, note: n.note, source: n.source, active: n.active });

// ---------- Prüfaufträge ----------
/** Kopfdaten, die die App direkt schreibt (Ablauf, Frist, Plätze, Ergebnis nur über order_advance) */
const ORDER_COLS = {
  cat: 'cat', orderNo: 'order_no', articleNo: 'article_no', article: 'article', articleRef: 'article_ref', supplier: 'supplier', supplierId: 'supplier_id', qty: 'qty', unit: 'unit',
  expected: 'expected', lagerort: 'lagerort', note: 'note', reportId: 'report_id', protocolId: 'protocol_id',
} as const;
export const orderFromRow = (r: OrderRow): PruefAuftrag => ({
  id: r.id, nr: r.nr, createdAt: r.created_at, source: r.source, cat: r.cat, orderNo: r.order_no, articleNo: r.article_no, article: r.article,
  ...(r.article_ref ? { articleRef: r.article_ref } : {}), supplier: r.supplier, ...supplierIdFromRow(r), qty: num(r.qty), unit: r.unit, expected: s(r.expected), lagerort: r.lagerort,
  requester: r.requester, note: r.note, reportId: r.report_id, stage: r.stage, stageAt: r.stage_at, due: s(r.due), bookedPlace: r.booked_place,
  request: r.request ?? null, handoverQty: r.handover_qty, result: r.result, resultNote: r.result_note, protocolId: r.protocol_id, defectId: r.defect_id,
  finalPlace: r.final_place, ...(r.skip_lot ? { skipLot: true } : {}),
  ...(r.received_at ? { receivedAt: r.received_at } : {}), ...(typeof r.on_time === 'boolean' ? { onTime: r.on_time } : {}),
  ...(r.cert_required ? { certRequired: true } : {}), ...(r.cert_exception ? { certException: r.cert_exception } : {}),
});
export const orderToInsert = (o: PruefAuftrag, orgId: string) => {
  const { protocol_id: _p, ...head } = pick(ORDER_COLS, o);
  return { id: o.id, org_id: orgId, nr: '', source: o.source, ...head };
};

// ---------- Maßprotokolle und Maßzeilen ----------
const PROTO_COLS = {
  artBez: 'art_bez', artNr: 'art_nr', abteilung: 'abteilung', pruefling: 'pruefling', lieferant: 'lieferant', supplierId: 'supplier_id', datum: 'datum', detail: 'detail',
  drawingNo: 'drawing_no', drawingRev: 'drawing_rev', articleRef: 'article_ref', generalTol: 'general_tol', crit2: 'crit2', cardDocId: 'card_doc_id', cardRev: 'card_rev',
} as const;
const LINE_COLS = {
  nr: 'nr', feature: 'feature', kind: 'kind', nominal: 'nominal', plus: 'plus', minus: 'minus', tolSource: 'tol_source', normRef: 'norm_ref', fit: 'fit', leg: 'leg',
  special: 'special', ai: 'ai', confirmed: 'confirmed', confidence: 'confidence', ist: 'ist', gauge: 'gauge', remark: 'remark', release: 'release',
  balloon: 'balloon', istMeta: 'ist_meta',
} as const;
/** Ist-Scans: änderbar sind nur Name, Stichprobe und Ausrichtung (Datei und Einheit fest) */
const SCAN_COLS = { name: 'name', sample: 'sample', align: 'align' } as const;
/** Verweis auf die Datei im Datei-Speicher (Schlüssel = id); SHA-256 ist Teil des Siegels (AP 2a) */
const modelToRow = (m: MassProtokoll['model']) => (m ? { id: m.id, name: m.name, mime: m.mime, size: m.size, path: `local/${m.id}`, sha256: m.sha256, format: m.format } : null);
const fileToRow = (f: MassProtokoll['file']) => (f ? { id: f.id, name: f.name, mime: f.mime, size: f.size, path: `local/${f.id}`, ...(f.sha256 ? { sha256: f.sha256 } : {}), ...(f.units ? { units: f.units } : {}) } : null);

export const lineFromRow = (r: ProtocolLineRow): MassRow => ({
  id: r.id, nr: r.nr, feature: r.feature, kind: r.kind, nominal: num(r.nominal), plus: num(r.plus), minus: num(r.minus), tolSource: r.tol_source, normRef: r.norm_ref,
  fit: r.fit, leg: num(r.leg), special: r.special, ai: r.ai, confirmed: r.confirmed, ...(r.confidence !== null ? { confidence: num(r.confidence)! } : {}),
  ist: num(r.ist), gauge: r.gauge, remark: r.remark, release: r.release,
  ...(r.balloon ? { balloon: r.balloon } : {}), ...(r.ist_meta ? { istMeta: r.ist_meta } : {}),
});
export const scanFromRow = (r: ProtocolScanRow): MassScan => ({
  id: r.id, name: r.name, sample: r.sample, units: r.units, createdAt: r.created_at,
  file: { id: r.file.id, name: r.file.name, mime: r.file.mime ?? '', size: r.file.size ?? 0, sha256: r.file.sha256, units: r.units },
  align: r.align ?? null, alignedBy: s(r.aligned_by), alignedAt: s(r.aligned_at),
});
export const scanToInsert = (x: MassScan, protocolId: string, orgId: string) => ({
  id: x.id, org_id: orgId, protocol_id: protocolId, name: x.name, sample: x.sample, units: x.units, align: x.align,
  file: { id: x.file.id, name: x.file.name, mime: x.file.mime, size: x.file.size, path: `local/${x.file.id}`, sha256: x.file.sha256 },
});
export const markupFromRow = (r: ProtocolMarkupRow): MassMarkup => ({
  id: r.id, src: r.src, ...(r.page != null ? { page: r.page } : {}), kind: r.kind, pts: r.pts, text: r.text, color: r.color, createdBy: r.created_by, createdAt: r.created_at,
});
export const markupToInsert = (x: MassMarkup, protocolId: string, orgId: string) => ({
  id: x.id, org_id: orgId, protocol_id: protocolId, src: x.src, page: x.page ?? null, kind: x.kind, pts: x.pts, text: x.text, color: x.color,
});
export const protocolFromRow = (r: ProtocolRow, rows: MassRow[], scans: MassScan[] = [], markups: MassMarkup[] = []): MassProtokoll => ({
  id: r.id, nr: r.nr, createdAt: r.created_at, orderId: r.order_id, status: r.status, artBez: r.art_bez, artNr: r.art_nr, abteilung: r.abteilung, ersteller: r.ersteller,
  pruefling: r.pruefling, lieferant: r.lieferant, ...supplierIdFromRow(r), datum: s(r.datum), detail: r.detail, drawingNo: r.drawing_no, drawingRev: r.drawing_rev,
  ...(r.article_ref ? { articleRef: r.article_ref } : {}), generalTol: r.general_tol, crit2: num(r.crit2),
  ...(r.card_doc_id ? { cardDocId: r.card_doc_id, ...(r.card_rev ? { cardRev: r.card_rev } : {}) } : {}),
  file: r.file ? { id: r.file.id, name: r.file.name, mime: r.file.mime ?? '', size: r.file.size ?? 0, ...(r.file.sha256 ? { sha256: r.file.sha256 } : {}), ...(r.file.units ? { units: r.file.units } : {}) } : null,
  rows: rows.slice().sort((a, b) => a.nr - b.nr), signedBy: s(r.signed_by), signedAt: s(r.signed_at), hash: s(r.hash),
  ...(scans.length ? { scans: scans.slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt)) } : {}),
  ...(r.model ? { model: { id: r.model.id, name: r.model.name, mime: r.model.mime ?? '', size: r.model.size ?? 0, sha256: r.model.sha256, format: r.model.format } } : {}),
  ...(markups.length ? { markups: markups.slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)) } : {}),
});
export const protocolToInsert = (p: MassProtokoll, orgId: string) => ({ id: p.id, org_id: orgId, nr: '', order_id: p.orderId, ...omitEmptyCard(pick(PROTO_COLS, p)), file: fileToRow(p.file), ...(p.model ? { model: modelToRow(p.model) } : {}) });
export const lineToInsert = (r: MassRow, protocolId: string, orgId: string) => ({ id: r.id, org_id: orgId, protocol_id: protocolId, ...pick(LINE_COLS, r) });

// ---------- Unterschiede zwischen zwei Ständen ----------
export interface PruefSlices { routingRules: RoutingRule[]; orders: PruefAuftrag[]; protocols: MassProtokoll[]; norms: NormTable[] }
export type PruefOp =
  | { kind: 'order_insert'; o: PruefAuftrag }
  | { kind: 'protocol_insert'; p: MassProtokoll }
  | { kind: 'protocol_update'; id: string; patch: Record<string, unknown> }
  | { kind: 'line_insert'; r: MassRow; protocolId: string }
  | { kind: 'line_update'; id: string; patch: Record<string, unknown> }
  | { kind: 'scan_insert'; x: MassScan; protocolId: string }
  | { kind: 'scan_update'; id: string; patch: Record<string, unknown> }
  | { kind: 'markup_insert'; x: MassMarkup; protocolId: string }
  | { kind: 'markup_remove'; id: string }
  | { kind: 'order_update'; id: string; patch: Record<string, unknown> }
  | { kind: 'rule_update'; cat: RoutingRule['cat']; patch: Record<string, unknown> }
  | { kind: 'norm_insert'; n: NormTable }
  | { kind: 'norm_update'; id: string; patch: Record<string, unknown> };

/** Reihenfolge: neue Aufträge → neue Protokolle → Kopf und Ist-Scans → Zeilen (Messweg verweist auf den Scan) → Kopfdaten der Aufträge (Verweis aufs Protokoll) → Regeln, Normen */
export function diffPruefen(prev: PruefSlices, next: PruefSlices): PruefOp[] {
  const inserts: PruefOp[] = [], protos: PruefOp[] = [], lines: PruefOp[] = [], orders: PruefOp[] = [], rest: PruefOp[] = [];
  if (prev.orders !== next.orders) {
    const old = new Map(prev.orders.map((o) => [o.id, o]));
    for (const o of next.orders) {
      if (!isUuid(o.id)) continue;
      const a = old.get(o.id);
      if (!a) {
        inserts.push({ kind: 'order_insert', o });
        if (o.protocolId) orders.push({ kind: 'order_update', id: o.id, patch: { protocol_id: o.protocolId } });
        continue;
      }
      if (a === o) continue;
      const patch = changed(ORDER_COLS, a, o);
      if (Object.keys(patch).length) orders.push({ kind: 'order_update', id: o.id, patch });
    }
  }
  if (prev.protocols !== next.protocols) {
    const old = new Map(prev.protocols.map((p) => [p.id, p]));
    for (const p of next.protocols) {
      if (!isUuid(p.id)) continue;
      const a = old.get(p.id);
      if (!a) {
        protos.push({ kind: 'protocol_insert', p });
        for (const r of p.rows) if (isUuid(r.id)) lines.push({ kind: 'line_insert', r, protocolId: p.id });
        continue;
      }
      if (a === p) continue;
      const patch = changed(PROTO_COLS, a, p);
      if (!same(a.file, p.file)) patch.file = fileToRow(p.file);
      if (!same(a.model, p.model)) patch.model = modelToRow(p.model);
      if (Object.keys(patch).length) protos.push({ kind: 'protocol_update', id: p.id, patch });
      if (a.scans !== p.scans) {
        const before = new Map((a.scans ?? []).map((x) => [x.id, x]));
        const now = new Set((p.scans ?? []).map((x) => x.id));
        for (const x of p.scans ?? []) {
          if (!isUuid(x.id)) continue;
          const b = before.get(x.id);
          if (!b) { protos.push({ kind: 'scan_insert', x, protocolId: p.id }); continue; }
          if (b === x) continue;
          const sp = changed(SCAN_COLS, b, x);
          if (Object.keys(sp).length) protos.push({ kind: 'scan_update', id: x.id, patch: sp });
        }
        for (const x of a.scans ?? []) if (!now.has(x.id) && isUuid(x.id)) protos.push({ kind: 'scan_update', id: x.id, patch: { removed: true } });
      }
      // Markierungen (AP 2k): nur anlegen oder entfernen – nie ändern
      if (a.markups !== p.markups) {
        const before = new Set((a.markups ?? []).map((x) => x.id));
        const now = new Set((p.markups ?? []).map((x) => x.id));
        for (const x of p.markups ?? []) if (isUuid(x.id) && !before.has(x.id)) protos.push({ kind: 'markup_insert', x, protocolId: p.id });
        for (const x of a.markups ?? []) if (isUuid(x.id) && !now.has(x.id)) protos.push({ kind: 'markup_remove', id: x.id });
      }
      if (a.rows !== p.rows) {
        const before = new Map(a.rows.map((r) => [r.id, r]));
        const now = new Set(p.rows.map((r) => r.id));
        for (const r of p.rows) {
          if (!isUuid(r.id)) continue;
          const b = before.get(r.id);
          if (!b) { lines.push({ kind: 'line_insert', r, protocolId: p.id }); continue; }
          if (b === r) continue;
          const lp = changed(LINE_COLS, b, r);
          if (Object.keys(lp).length) lines.push({ kind: 'line_update', id: r.id, patch: lp });
        }
        for (const r of a.rows) if (!now.has(r.id) && isUuid(r.id)) lines.push({ kind: 'line_update', id: r.id, patch: { removed: true } });
      }
    }
  }
  if (prev.routingRules !== next.routingRules) {
    const old = new Map(prev.routingRules.map((r) => [r.cat, r]));
    for (const r of next.routingRules) {
      const a = old.get(r.cat);
      if (!a || a === r) continue;
      const patch = changed(RULE_COLS, a, r);
      if (Object.keys(patch).length) rest.push({ kind: 'rule_update', cat: r.cat, patch });
    }
  }
  if (prev.norms !== next.norms) {
    const old = new Map(prev.norms.map((n) => [n.id, n]));
    for (const n of next.norms) {
      if (!isUuid(n.id)) continue;
      const a = old.get(n.id);
      if (!a) { rest.push({ kind: 'norm_insert', n }); continue; }
      if (a === n) continue;
      const patch = changed(NORM_COLS, a, n);
      if (Object.keys(patch).length) rest.push({ kind: 'norm_update', id: n.id, patch });
    }
  }
  return [...inserts, ...protos, ...lines, ...orders, ...rest];
}

// ---------- Audit-Trail aus audit_log (AP 1f) ----------
// audit_row schreibt je Zeile (entity_type 'pruef', 'mass', 'norm', 'rule'); die verhinderte Fehlbuchung schreibt order_misbook mit
// fertigem Text. Für die Anzeige wird daraus ein Eintrag wie im lokalen Audit-Trail – Maßzeilen erscheinen beim Protokoll.
type Change = { old?: unknown; new?: unknown };
export interface PruefLookup {
  orderNr(id: string): string;
  protocolNr(id: string): string;
  /** Maßzeile → Protokoll (auch entfernte Zeilen) */
  line(id: string): { protocolId: string; nr: number; feature: string } | undefined;
  normTitle(id: string): string;
}
const show = (v: unknown) => (v === true ? 'Ja' : v === false ? 'Nein' : v === null || v === undefined || v === '' ? '(leer)' : typeof v === 'number' ? String(v).replace('.', ',') : `„${clip(String(v), 48)}“`);
const RESULT: Record<string, string> = { io: 'i.O.', nio: 'n.i.O. – Ware gesperrt, Fehlermeldung angelegt', sonder: 'Sonderfreigabe durch QM-Leitung' };
const ORDER_LABEL: Record<string, string> = {
  cat: 'Kategorie', order_no: 'Bestellung', article_no: 'Art.Nr.', article: 'Artikel', supplier: 'Lieferant', qty: 'Menge', unit: 'Einheit', expected: 'Liefertermin',
  lagerort: 'Lagerort', note: 'Hinweis', report_id: '8D-Verweis', on_time: 'Termingerecht',
};
const PROTO_LABEL: Record<string, string> = {
  art_bez: 'Art. Bezeichnung', art_nr: 'Art.Nr.', abteilung: 'Abteilung', pruefling: 'Prüfling', lieferant: 'Lieferant', datum: 'Datum', detail: 'Detail',
  drawing_no: 'Zeichnungsnr.', drawing_rev: 'Zeichnungsindex', general_tol: 'Allgemeintoleranz', crit2: 'Zusatzkriterium',
};
const LINE_LABEL: Record<string, string> = {
  feature: 'Merkmal', kind: 'Art', nominal: 'SOLL', plus: 'Tol [+]', minus: 'Tol [−]', fit: 'Passung', leg: 'Schenkellänge', special: 'Besonderes Merkmal',
  ist: 'IST', gauge: 'Messmittel', remark: 'Bemerkung', release: 'Freigabe', tol_source: 'Toleranzquelle', norm_ref: 'Normbezug', nr: 'Nr.',
};
const RULE_LABEL: Record<string, string> = { scenario: 'Szenario', dept: 'Prüfstelle', suffix: 'Suffix', flow: 'Ablauf', keep_hook: 'Prüfhaken bleibt', due_days: 'Prüffrist (Tage)', note: 'Hinweis' };
const NORM_LABEL: Record<string, string> = { code: 'Norm', cls: 'Klasse', title: 'Titel', kind: 'Art', lookup: 'Nachschlagen nach', crit2_label: 'Zusatzkriterium', note: 'Hinweis', source: 'Quelle' };
const fields = (ch: Record<string, Change>, labels: Record<string, string>) =>
  Object.keys(labels).filter((k) => k in ch).map((k) => (ch[k].new && typeof ch[k].new === 'object') || (ch[k].old && typeof ch[k].old === 'object') ? `${labels[k]}: aktualisiert` : `${labels[k]}: ${show(ch[k].old)} → ${show(ch[k].new)}`);

function stageText(ch: Record<string, Change>): string {
  const nw = (k: string) => ch[k]?.new;
  switch (nw('stage') as PruefStage) {
    case 'eingegangen': return `Ware eingegangen und auf Prüfplatz ${String(nw('booked_place') ?? '')} gebucht; Prüffrist ${String(nw('due') ?? '–')}`;
    case 'angefordert': { const q = nw('request') as { length?: string; count?: string } | null; return `Prüfling angefordert – ${q?.count ?? '?'} Stk.${q?.length ? `, Länge ${q.length} mm` : ''}`; }
    case 'an_pruefstelle': return `Prüfling (${String(nw('handover_qty') || 'Menge lt. Anforderung')}) an Prüfstelle übergeben`;
    case 'in_pruefung': return 'Prüfung gestartet';
    case 'abgeschlossen':
      if (nw('skip_lot')) return `Skip-Lot: Lieferung ohne Prüfung freigegeben – ${String(nw('result_note') ?? '').replace(/^Skip-Lot \(reduzierte Prüfung\):\s*/, '')} → Umbuchung auf ${String(nw('final_place') ?? '')}`;
      return `Prüfung abgeschlossen: ${RESULT[String(nw('result'))] ?? String(nw('result') ?? '')}${nw('result_note') ? ` – ${clip(String(nw('result_note')), 80)}` : ''} → Umbuchung auf ${String(nw('final_place') ?? '')}`;
    case 'umgebucht': return 'Ware umgebucht – erledigt';
    default: return `Status: ${STAGE_LABEL[nw('stage') as PruefStage] ?? String(nw('stage'))}`;
  }
}

/** Ein Eintrag aus audit_trail_v (source 'audit', entity_type 'pruef' / 'mass' / 'norm' / 'rule') → Eintrag für den Audit-Trail; null = nicht anzeigen */
export function pruefAuditEntry(r: AuditTrailRow, look: PruefLookup): AuditEntry | null {
  const ch = (r.changes ?? {}) as unknown as Record<string, Change>;
  const nw = (k: string) => ch[k]?.new;
  const has = (k: string) => k in ch;
  const isNew = r.action === 'insert';
  const base = { id: `al-${r.id}`, ts: new Date(r.at).toISOString(), role: auditRoleOf(r.by_level), user: r.by_name, hash: r.hash };
  // Zeugnisprüfung (Paket 3.2): nur die vom Server formulierten Ereignisse (Status, Siegel, Ersatz); Feldänderungen der Entwürfe bleiben weg
  if (r.entity_type === 'zeugnis' || r.entity_type === 'zeugnis_vorgabe') return r.text ? { ...base, entityType: 'pruef' as const, entityId: r.entity_id, ref: r.ref || 'Zeugnis', text: r.text } : null;
  if (r.entity_type === 'pruef') {
    const e = { ...base, entityType: 'pruef' as const, entityId: r.entity_id, ref: look.orderNr(r.entity_id) || r.ref || 'Prüfauftrag' };
    if (r.action === 'system') return { ...e, text: r.text };                                                              // verhinderte Fehlbuchung
    if (isNew) return { ...e, text: nw('stage') === 'keine_pruefung' ? `Angelegt mit Kategorie ${String(nw('cat'))} – keine Prüfung nötig` : `Prüfauftrag angelegt${nw('source') === 'erp' ? ' (Import aus ERP-CSV)' : ''}: Kategorie ${String(nw('cat'))}, Lagerort ${String(nw('lagerort') ?? '')}${nw('report_id') ? ', verknüpft mit 8D' : ''}` };
    const lines: string[] = [];
    if (has('stage')) lines.push(stageText(ch));
    if (has('protocol_id') && nw('protocol_id')) lines.push(`Maßprotokoll ${look.protocolNr(String(nw('protocol_id'))) || ''} verknüpft`.replace('  ', ' '));
    if (!has('stage')) lines.push(...fields(ch, ORDER_LABEL).map((t) => `Geändert – ${t}`));
    return lines.length ? { ...e, text: lines.join(' · ') } : null;
  }
  if (r.entity_type === 'mass' && (r.changes as Record<string, unknown> | null)?._t === 'protocol_markups') {
    const e = { ...base, entityType: 'mass' as const, entityId: r.entity_id, ref: look.protocolNr(r.entity_id) || r.ref || 'Maßprotokoll' };
    const mk = { kind: (nw('kind') ?? 'pen') as MassMarkup['kind'], text: String(nw('text') ?? ''), src: (nw('src') ?? 'dxf') as MassMarkup['src'], page: (nw('page') as number | null) ?? undefined };
    if (isNew) return { ...e, text: `Markierung gesetzt: ${markupText(mk)}` };
    const lbl = String((r.changes as Record<string, unknown>)._label ?? '') as MassMarkup['kind'];
    if (has('removed') && nw('removed')) return { ...e, text: `Markierung entfernt: ${MARK_KIND_LABEL[lbl] ?? 'Markierung'}` };
    return null;
  }
  if (r.entity_type === 'mass' && (r.changes as Record<string, unknown> | null)?._t === 'protocol_scans') {
    const label = show(String((r.changes as Record<string, unknown>)._label ?? ''));
    const e = { ...base, entityType: 'mass' as const, entityId: r.entity_id, ref: look.protocolNr(r.entity_id) || r.ref || 'Maßprotokoll' };
    if (isNew) return { ...e, text: `Ist-Scan hochgeladen: ${label}${nw('sample') ? ` (${String(nw('sample'))})` : ''} · SHA-256 ${String((nw('file') as { sha256?: string } | undefined)?.sha256 ?? '').slice(0, 16)}…` };
    if (has('removed') && nw('removed')) return { ...e, text: `Ist-Scan entfernt: ${label}` };
    const lines: string[] = [];
    if (has('align')) lines.push(nw('align') ? `Ist-Scan ${label} ausgerichtet (${alignText(nw('align') as MassAlign)})` : `Ausrichtung von Ist-Scan ${label} zurückgesetzt`);
    for (const k of ['name', 'sample'] as const) if (has(k)) lines.push(`Ist-Scan ${k === 'name' ? 'umbenannt' : 'Stichprobe'}: ${show(ch[k].old)} → ${show(ch[k].new)}`);
    return lines.length ? { ...e, text: lines.join(' · ') } : null;
  }
  if (r.entity_type === 'mass') {
    const ln = look.line(r.entity_id);
    if (ln || has('protocol_id')) {
      const pid = ln?.protocolId ?? String(nw('protocol_id') ?? '');
      const nr = ln?.nr ?? Number(nw('nr') ?? 0);
      const e = { ...base, entityType: 'mass' as const, entityId: pid, ref: look.protocolNr(pid) || 'Maßprotokoll' };
      if (isNew) return { ...e, text: `Maß Nr. ${nr} ${nw('ai') && !nw('confirmed') ? ((nw('balloon') as MassBalloon | null)?.handle ? `als ENTWURF aus ${(nw('balloon') as MassBalloon).src === 'pdf' ? 'PDF-Text' : 'DXF-Bemaßung'} eingefügt` : 'als KI-ENTWURF eingefügt') : 'hinzugefügt'}${nw('feature') ? `: ${show(nw('feature'))}` : ''}${nw('balloon') ? ' (mit Ballon)' : ''}` };
      if (has('removed') && nw('removed')) return { ...e, text: `Maß Nr. ${nr} ${show(ln?.feature || '–')} entfernt` };
      if (has('confirmed') && nw('confirmed') && Object.keys(ch).length === 1) return { ...e, text: `KI-Vorschlag geprüft und übernommen: Maß Nr. ${nr}` };
      const parts = fields(ch, LINE_LABEL);
      if (has('balloon')) parts.unshift(nw('balloon') ? (ch.balloon.old ? 'Ballon verschoben' : 'Ballon gesetzt') : 'Ballon entfernt');
      if (has('ist_meta') && nw('ist_meta')) {
        const m = nw('ist_meta') as MassIstMeta;
        parts.push(`IST aus Ist-Scan gemessen (${MASS_TOOL_LABEL[m.tool as MassTool] ?? m.tool}, ${m.pts.length} Punkte${m.snaps?.length ? `, Fang ${m.snaps.join('/')}` : ''})`);
      } else if (has('ist_meta') && ch.ist_meta.old) parts.push('Messweg aus Ist-Scan nicht mehr gültig (IST von Hand geändert)');
      return parts.length ? { ...e, text: `Maß Nr. ${has('nr') ? String(ch.nr.old) : nr}: ${parts.join(', ')}` } : null;
    }
    const e = { ...base, entityType: 'mass' as const, entityId: r.entity_id, ref: look.protocolNr(r.entity_id) || r.ref || 'Maßprotokoll' };
    if (isNew) return { ...e, text: `Maßprotokoll angelegt${nw('order_id') ? ` aus Prüfauftrag ${look.orderNr(String(nw('order_id')))} (Kopfdaten übernommen)` : ''}` };
    const lines: string[] = [];
    if (has('status')) {
      if (nw('status') === 'freigegeben') lines.push(`Protokoll abgeschlossen und unterschrieben von ${String(nw('signed_by') ?? '')} – SHA-256 ${String(nw('hash') ?? '').slice(0, 16)}…`);
      else if (ch.status.old === 'freigegeben') lines.push(`Wieder geöffnet (vorheriges Siegel ${String(ch.hash?.old ?? '').slice(0, 16)}… bleibt im Audit-Trail) – Grund: ${show(String(nw('status_note') ?? '').replace(/^Wieder geöffnet:\s*/, ''))}`);
      else lines.push('Protokoll in Arbeit – Prüfmaße zur Messung freigegeben');
    }
    if (has('file')) lines.push(nw('file') ? `Zeichnung hinterlegt: ${show((nw('file') as { name?: string }).name)}` : 'Zeichnung entfernt');
    if (has('model')) lines.push(nw('model') ? `3D-Modell hinterlegt: ${show((nw('model') as { name?: string }).name)} (${String((nw('model') as { format?: string }).format ?? '').toUpperCase()}, SHA-256 ${String((nw('model') as { sha256?: string }).sha256 ?? '').slice(0, 16)}…)` : '3D-Modell entfernt');
    lines.push(...fields(ch, PROTO_LABEL));
    return lines.length ? { ...e, text: lines.join(' · ') } : null;
  }
  if (r.entity_type === 'norm') {
    const e = { ...base, entityType: 'norm' as const, entityId: r.entity_id, ref: look.normTitle(r.entity_id) || r.ref || 'Normtabelle' };
    if (isNew) return { ...e, text: `Normtabelle angelegt${nw('source') ? ` (${String(nw('source'))})` : ''}` };
    const lines: string[] = [];
    if (has('active')) lines.push(nw('active') ? 'Normtabelle aktiviert' : 'Normtabelle deaktiviert');
    if (has('rows')) {
      const a = (ch.rows.old as unknown[] | undefined)?.length ?? 0, b = (nw('rows') as unknown[] | undefined)?.length ?? 0;
      lines.push(b > a ? `Bereich hinzugefügt (${b} Bereiche)` : b < a ? `Bereich entfernt (${b} Bereiche)` : 'Toleranzbereiche geändert');
    }
    lines.push(...fields(ch, NORM_LABEL));
    return lines.length ? { ...e, text: lines.join(' · ') } : null;
  }
  if (r.entity_type === 'rule') {
    const cat = r.ref || String(nw('cat') ?? '');
    const e = { ...base, entityType: 'rule' as const, entityId: cat, ref: `Kategorie ${cat}` };
    if (isNew) return { ...e, text: 'Prüfregel aus den Startwerten angelegt' };
    const parts = fields(ch, RULE_LABEL);
    return parts.length ? { ...e, text: `Verantwortungsmatrix geändert – ${parts.join(', ')}` } : null;
  }
  return null;
}
