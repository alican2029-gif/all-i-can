// Supabase-Typen für Risiken & Chancen und Managementbewertung (in der App zwei Werkzeuge) (passend zu supabase/migrations/*_risiken.sql
// + *_fachdaten_cloud.sql) + Umwandlung Zeile ⇄ App. Lesen per select aus den Tabellen (der Status wird wie bisher in der App
// berechnet, riskStatus); schreiben per insert/update (Bearbeiter+). Akzeptanz und Stellungnahme der Geschäftsführung prüft ein Trigger
// auf Freigabe-Recht. Seit AP 1d setzt die Datenbank: Nummer (R-/C-, MB-Jahr), created_by / updated_by, wer und wann akzeptiert,
// Wirksamkeit bewertet, geschlossen, Bewertung übernommen und Maßnahmen erledigt hat – Werte aus dem Frontend werden überschrieben.
// Freigabe der Managementbewertung NUR über RPC review_sign(p_review, p_snapshot, p_by_name) – p_snapshot = collectReviewData(…),
// der Server bildet die SHA-256 über Kennzahlen, Bewertung und Beschlüsse und sperrt den Datensatz (p_by_name ohne Wirkung).
// Maßnahmen: risk_measures bzw. review_decisions; in der App laufen sie als Measure (refType 'risiko' / 'review') im Bestand
// cloudMeasures und erscheinen über allMeasures() im Maßnahmen-Cockpit (src/lib/measureSource.ts).
import type { AuditEntry, ManagementReview, Measure, ReviewDecision, Risk, RiskCategory, RiskKind, RiskStrategy } from '../types';
import { auditRoleOf, type AuditTrailRow } from './masterDataDb';
import { clip, sha256 } from './util';
import { supplierIdFromRow, withSupplierCol } from './supplierDb';

interface Stamp { created_at: string; created_by: string; updated_at: string; updated_by: string }
export interface RiskRow extends Stamp {
  id: string; org_id: string; nr: string; kind: RiskKind; title: string; description: string; category: RiskCategory;
  /** Prozess bzw. Anlage als Text (Bereiche einzeln umschaltbar, ohne Fremdschlüssel) */
  process_id: string | null; asset_id: string | null; supplier: string; supplier_id?: string | null;
  impact: number; likelihood: number; score: number; target_impact: number | null; target_likelihood: number | null;
  strategy: RiskStrategy; owner: string; review_date: string;
  accepted_by: string | null; accepted_at: string | null; accepted_reason: string | null;
  eff_impact: number | null; eff_likelihood: number | null; eff_by: string | null; eff_at: string | null; eff_note: string | null;
  source: string; active: boolean; closed_at: string | null; close_reason: string | null;
}
export interface RiskStatusRow extends RiskRow {
  current_score: number; band: 'gering' | 'mittel' | 'hoch' | 'kritisch';
  measures_total: number; measures_open: number; measures_overdue: number;
  status: 'offen' | 'in_behandlung' | 'wirksamkeit_pruefen' | 'gemindert' | 'akzeptiert' | 'geschlossen';
}
export interface RiskMeasureRow extends Stamp { id: string; org_id: string; risk_id: string; title: string; owner: string; due: string; done_at: string | null }
export interface ManagementReviewRow extends Stamp {
  id: string; org_id: string; nr: string; year: number; period_from: string; period_to: string; status: 'entwurf' | 'freigegeben';
  context: string; ai_summary: string; ai_source: string; ai_accepted_by: string | null; ai_accepted_at: string | null; feedback: string;
  snapshot: unknown | null; hash: string | null; signed_by: string | null; signed_user: string | null; signed_at: string | null;
}
export interface ReviewDecisionRow extends Stamp { id: string; org_id: string; review_id: string; kind: ReviewDecision['kind']; text: string; owner: string; due: string; done_at: string | null; removed: boolean }

type Insert<R, Opt extends keyof R> = Omit<R, Opt> & Partial<Pick<R, Opt>>;
type Auto = keyof Stamp;
type RiskServer = 'accepted_by' | 'accepted_at' | 'accepted_reason' | 'eff_impact' | 'eff_likelihood' | 'eff_by' | 'eff_at' | 'eff_note' | 'active' | 'closed_at' | 'close_reason';

/** Datenbank-Typ im Format von `supabase gen types typescript` (Ausschnitt für dieses Modul) */
export interface RiskDatabase {
  public: {
    Tables: {
      risks: { Row: RiskRow; Insert: Insert<Omit<RiskRow, 'score'>, Auto | RiskServer | 'description' | 'process_id' | 'asset_id' | 'supplier' | 'target_impact' | 'target_likelihood' | 'source'>; Update: Partial<Omit<RiskRow, 'id' | 'org_id' | 'nr' | 'kind' | 'score' | Auto>>; Relationships: [] };
      risk_measures: { Row: RiskMeasureRow; Insert: Insert<RiskMeasureRow, Auto | 'done_at'>; Update: Partial<Pick<RiskMeasureRow, 'title' | 'owner' | 'due' | 'done_at'>>; Relationships: [] };
      management_reviews: { Row: ManagementReviewRow; Insert: Pick<ManagementReviewRow, 'id' | 'org_id' | 'nr' | 'year' | 'period_from' | 'period_to' | 'created_by'>; Update: Partial<Pick<ManagementReviewRow, 'period_from' | 'period_to' | 'context' | 'ai_summary' | 'ai_source' | 'feedback'>>; Relationships: [] };
      review_decisions: { Row: ReviewDecisionRow; Insert: Insert<ReviewDecisionRow, Auto | 'done_at' | 'removed'>; Update: Partial<Pick<ReviewDecisionRow, 'kind' | 'text' | 'owner' | 'due' | 'done_at' | 'removed'>>; Relationships: [] };
    };
    Views: { risks_with_status: { Row: RiskStatusRow; Relationships: [] } };
    Functions: {
      review_sign: { Args: { p_review: string; p_snapshot: unknown; p_by_name: string }; Returns: ManagementReviewRow };
      review_risk_kpis: { Args: { p_org: string }; Returns: Record<string, number> };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
type T = RiskDatabase['public']['Tables'];

// ---------- Zeile → App ----------
const pair = (i: number | null, l: number | null) => (i != null && l != null ? { impact: i, likelihood: l } : null);
const day = (ts: string | null) => (ts ? ts.slice(0, 10) : null);

export const riskFromRow = (r: RiskRow): Risk => ({
  id: r.id, nr: r.nr, kind: r.kind, title: r.title, description: r.description, category: r.category,
  processId: r.process_id, assetId: r.asset_id, supplier: r.supplier, ...supplierIdFromRow(r), impact: r.impact, likelihood: r.likelihood,
  target: pair(r.target_impact, r.target_likelihood), strategy: r.strategy, owner: r.owner, reviewDate: r.review_date,
  acceptance: r.accepted_at ? { by: r.accepted_by ?? '', at: r.accepted_at, reason: r.accepted_reason ?? '' } : null,
  effectiveness: r.eff_at && r.eff_impact != null && r.eff_likelihood != null ? { impact: r.eff_impact, likelihood: r.eff_likelihood, by: r.eff_by ?? '', at: r.eff_at, note: r.eff_note ?? '' } : null,
  source: r.source, active: r.active, closedAt: r.closed_at, closeReason: r.close_reason ?? '', createdAt: r.created_at, createdBy: r.created_by,
});
/** Maßnahme der App (Maßnahmen-Cockpit) aus einer risk_measures-Zeile */
export const riskMeasureFromRow = (r: RiskMeasureRow): Measure => ({
  id: r.id, title: r.title, owner: r.owner, due: r.due, done: !!r.done_at, doneAt: day(r.done_at), refType: 'risiko', refId: r.risk_id, phase: 'Risiko', createdAt: r.created_at,
});
/** Beschluss der Managementbewertung als Maßnahme (gleiche id – ein Datensatz) */
export const decisionMeasureFromRow = (d: ReviewDecisionRow): Measure => ({
  id: d.id, title: d.text, owner: d.owner, due: d.due, done: !!d.done_at, doneAt: day(d.done_at), refType: 'review', refId: d.review_id, phase: 'Review', createdAt: d.created_at,
});
export const reviewFromRows = (r: ManagementReviewRow, decisions: ReviewDecisionRow[]): ManagementReview => ({
  id: r.id, nr: r.nr, year: r.year, from: r.period_from, to: r.period_to, status: r.status, context: r.context,
  aiSummary: r.ai_summary, aiSource: r.ai_source, aiAcceptedBy: r.ai_accepted_by ?? '', aiAcceptedAt: r.ai_accepted_at, feedback: r.feedback,
  decisions: decisions.filter((d) => d.review_id === r.id && !d.removed).map((d) => ({ id: d.id, kind: d.kind, text: d.text, owner: d.owner, due: d.due, measureId: d.id })),
  snapshot: r.snapshot, hash: r.hash, signedBy: r.signed_by ?? '', signedAt: r.signed_at, createdAt: r.created_at, createdBy: r.created_by,
});

// ---------- App → Zeile ----------
/** Felder, die beim Bearbeiten eines Risikos geändert werden (RiskDraft ohne kind/source) */
export type RiskPatch = Partial<Pick<Risk, 'title' | 'description' | 'category' | 'processId' | 'assetId' | 'supplier' | 'supplierId' | 'impact' | 'likelihood' | 'target' | 'strategy' | 'owner' | 'reviewDate'>>;
export function riskToUpdate(p: RiskPatch): T['risks']['Update'] {
  const u: T['risks']['Update'] = {};
  if (p.title !== undefined) u.title = p.title.trim();
  if (p.description !== undefined) u.description = p.description.trim();
  if (p.category !== undefined) u.category = p.category;
  if (p.processId !== undefined) u.process_id = p.processId;
  if (p.assetId !== undefined) u.asset_id = p.assetId;
  if (p.supplier !== undefined) u.supplier = p.supplier.trim();
  if (p.supplierId !== undefined || p.supplier !== undefined) (u as Record<string, unknown>).supplier_id = p.supplierId ?? null;
  if (p.impact !== undefined) u.impact = p.impact;
  if (p.likelihood !== undefined) u.likelihood = p.likelihood;
  if (p.target !== undefined) { u.target_impact = p.target?.impact ?? null; u.target_likelihood = p.target?.likelihood ?? null; }
  if (p.strategy !== undefined) u.strategy = p.strategy;
  if (p.owner !== undefined) u.owner = p.owner.trim();
  if (p.reviewDate !== undefined) u.review_date = p.reviewDate;
  return withSupplierCol(u as Record<string, unknown>) as T['risks']['Update'];
}
/** Neues Risiko: Nummer leer → der Server vergibt R-/C-Nummer */
export const riskToInsert = (x: Risk, orgId: string): T['risks']['Insert'] => ({
  id: x.id, org_id: orgId, nr: '', kind: x.kind, title: x.title.trim(), description: x.description.trim(), category: x.category,
  process_id: x.processId, asset_id: x.assetId, supplier: x.supplier.trim(), impact: x.impact, likelihood: x.likelihood,
  target_impact: x.target?.impact ?? null, target_likelihood: x.target?.likelihood ?? null, strategy: x.strategy, owner: x.owner.trim(), review_date: x.reviewDate, source: x.source,
  ...withSupplierCol({ supplier_id: x.supplierId ?? null }),
} as T['risks']['Insert']);
export const measureToInsert = (m: Measure, orgId: string): T['risk_measures']['Insert'] => ({ id: m.id, org_id: orgId, risk_id: m.refId, title: m.title.trim(), owner: m.owner.trim(), due: m.due });
export const reviewToInsert = (r: ManagementReview, orgId: string): T['management_reviews']['Insert'] => ({
  id: r.id, org_id: orgId, nr: '', year: r.year, period_from: r.from, period_to: r.to, created_by: '',
});
export type ReviewPatch = Partial<Pick<ManagementReview, 'from' | 'to' | 'context' | 'aiSummary' | 'aiSource' | 'feedback'>>;
export function reviewToUpdate(p: ReviewPatch): T['management_reviews']['Update'] {
  const u: T['management_reviews']['Update'] = {};
  if (p.from !== undefined) u.period_from = p.from;
  if (p.to !== undefined) u.period_to = p.to;
  if (p.context !== undefined) u.context = p.context;
  if (p.aiSummary !== undefined) u.ai_summary = p.aiSummary.trim();
  if (p.aiSource !== undefined) u.ai_source = p.aiSource;
  if (p.feedback !== undefined) u.feedback = p.feedback.trim();
  return u;
}
export const decisionToInsert = (d: ReviewDecision, reviewId: string, orgId: string): T['review_decisions']['Insert'] => ({
  id: d.id, org_id: orgId, review_id: reviewId, kind: d.kind, text: d.text.trim(), owner: d.owner.trim(), due: d.due,
});

// ---------- Audit-Trail aus audit_log (AP 1d) ----------
// audit_row schreibt je Zeile: risks und risk_measures als entity_type 'risiko', management_reviews und review_decisions als 'review'
// (changes {feld: {old, new}}); review_sign zusätzlich einen Eintrag „release“ mit fertigem Text. Für die Anzeige wird daraus ein
// Eintrag wie im lokalen Audit-Trail; Maßnahmen erscheinen beim Risiko, Beschlüsse bei der Managementbewertung.
type Change = { old?: unknown; new?: unknown };
export interface RisikenLookup {
  risk(id: string): Risk | undefined; measure(id: string): Measure | undefined; review(id: string): ManagementReview | undefined;
  /** Beschluss inkl. entfernter (für die Zuordnung zur Bewertung) */
  decision(id: string): { reviewId: string; kind: ReviewDecision['kind']; text: string } | undefined;
  catLabel(id: string): string; processName(id: string): string; assetName(id: string): string;
}
const STRAT: Record<RiskStrategy, string> = { vermeiden: 'Vermeiden', vermindern: 'Vermindern', uebertragen: 'Übertragen (z. B. Versicherung, Vertrag)', akzeptieren: 'Akzeptieren', nutzen: 'Nutzen (Chance)' };
const DEC_LABEL: Record<ReviewDecision['kind'], string> = { verbesserung: 'Verbesserung', aenderung: 'Änderung am QMS', ressource: 'Ressourcen' };
const show = (v: unknown) => (v === null || v === undefined || v === '' ? '(leer)' : `„${clip(String(v), 60)}“`);
const rt = (i: unknown, l: unknown) => (i != null && l != null ? `${Number(i)}×${Number(l)}=${Number(i) * Number(l)}` : '–');
const RISK_FIELD: Record<string, string> = { title: 'Titel', description: 'Beschreibung', supplier: 'Lieferant', impact: 'Auswirkung', likelihood: 'Wahrscheinlichkeit', owner: 'Verantwortlich', review_date: 'Nächste Überprüfung' };

/** Ein Eintrag aus audit_trail_v (source 'audit', entity_type 'risiko' oder 'review') → Eintrag für den Audit-Trail; null = nicht anzeigen */
export function risikenAuditEntry(r: AuditTrailRow, look: RisikenLookup): AuditEntry | null {
  if (r.entity_type !== 'risiko' && r.entity_type !== 'review') return null;
  const ch = (r.changes ?? {}) as unknown as Record<string, Change>;
  const nw = (k: string) => ch[k]?.new;
  const old = (k: string) => ch[k]?.old;
  const has = (k: string) => k in ch;
  const isNew = r.action === 'insert';
  const base = { id: `al-${r.id}`, ts: new Date(r.at).toISOString(), role: auditRoleOf(r.by_level), user: r.by_name, hash: r.hash };

  if (r.entity_type === 'risiko') {
    const risk = look.risk(r.entity_id);
    if (risk) {
      const e = { ...base, entityType: 'risiko' as const, entityId: risk.id, ref: risk.nr };
      if (isNew) return { ...e, text: `${risk.kind === 'chance' ? 'Chance' : 'Risiko'} angelegt: ${String(nw('title'))} · ${look.catLabel(String(nw('category')))} · Bewertung ${rt(nw('impact'), nw('likelihood'))} · ${STRAT[nw('strategy') as RiskStrategy] ?? String(nw('strategy'))} · verantwortlich ${String(nw('owner'))}${nw('source') && nw('source') !== 'manuell' ? ' · aus KI-Vorschlag übernommen' : ''}` };
      if (has('active') && nw('active') === false) return { ...e, text: `Geschlossen: ${String(nw('close_reason') ?? risk.closeReason)}` };
      if (has('accepted_at') && nw('accepted_at')) return { ...e, text: `Risiko akzeptiert (Risikowert ${risk.impact * risk.likelihood}): ${String(nw('accepted_reason') ?? risk.acceptance?.reason ?? '')}` };
      if (has('eff_at') && nw('eff_at')) {
        const worse = Number(nw('eff_impact')) * Number(nw('eff_likelihood')) >= risk.impact * risk.likelihood;
        return { ...e, text: `Wirksamkeit bewertet: ${rt(risk.impact, risk.likelihood)} → ${rt(nw('eff_impact'), nw('eff_likelihood'))}${worse ? ' (keine Verbesserung!)' : ''} – Nachweis: ${String(nw('eff_note') ?? '')}` };
      }
      const parts: string[] = [];
      for (const k of Object.keys(RISK_FIELD)) if (has(k)) parts.push(`${RISK_FIELD[k]}: ${show(old(k))} → ${show(nw(k))}`);
      if (has('category')) parts.push(`Kategorie: ${show(look.catLabel(String(old('category'))))} → ${show(look.catLabel(String(nw('category'))))}`);
      if (has('strategy')) parts.push(`Behandlung: ${show(STRAT[old('strategy') as RiskStrategy])} → ${show(STRAT[nw('strategy') as RiskStrategy])}`);
      if (has('target_impact') || has('target_likelihood')) {
        const oi = has('target_impact') ? old('target_impact') : risk.target?.impact, ol = has('target_likelihood') ? old('target_likelihood') : risk.target?.likelihood;
        const ni = has('target_impact') ? nw('target_impact') : risk.target?.impact, nl = has('target_likelihood') ? nw('target_likelihood') : risk.target?.likelihood;
        parts.push(`Ziel: ${rt(oi, ol)} → ${rt(ni, nl)}`);
      }
      if (has('process_id')) parts.push(`Prozess: ${show(old('process_id') ? look.processName(String(old('process_id'))) : '')} → ${show(nw('process_id') ? look.processName(String(nw('process_id'))) : '')}`);
      if (has('asset_id')) parts.push(`Anlage: ${show(old('asset_id') ? look.assetName(String(old('asset_id'))) : '')} → ${show(nw('asset_id') ? look.assetName(String(nw('asset_id'))) : '')}`);
      if (parts.length) return { ...e, text: `Geändert: ${parts.join(' · ')}` };
      if (has('accepted_at') && !nw('accepted_at')) return { ...e, text: has('eff_at') ? 'Neue Maßnahme – bisherige Akzeptanz bzw. Wirksamkeitsbewertung zurückgesetzt' : 'Akzeptanz zurückgenommen – Risiko wird wieder behandelt' };
      if (has('eff_at') && !nw('eff_at')) return { ...e, text: 'Neue Maßnahme – bisherige Wirksamkeitsbewertung zurückgesetzt' };
      return null;
    }
    const m = look.measure(r.entity_id);
    if (m) {
      const owner = look.risk(m.refId);
      const e = { ...base, entityType: 'risiko' as const, entityId: m.refId, ref: owner?.nr ?? 'Risiko' };
      if (isNew) return { ...e, text: `Maßnahme angelegt: ${show(nw('title'))} – ${String(nw('owner'))}, Frist ${String(nw('due'))} (erscheint im Maßnahmen-Cockpit)` };
      if (has('done_at')) return { ...e, text: `Risiko-Maßnahme ${show(m.title)} als ${nw('done_at') ? 'erledigt' : 'wieder offen'} gesetzt` };
      const parts = (['title', 'owner', 'due'] as const).filter(has).map((k) => `${k === 'title' ? 'Maßnahme' : k === 'owner' ? 'Verantwortlich' : 'Frist'}: ${show(old(k))} → ${show(nw(k))}`);
      return parts.length ? { ...e, text: `Risiko-Maßnahme – ${parts.join(' · ')}` } : null;
    }
    return { ...base, entityType: 'risiko', entityId: r.entity_id, ref: r.ref || 'Risiken', text: r.text || 'Geändert' };
  }

  // ---------- Managementbewertung ----------
  const rv = look.review(r.entity_id);
  if (rv) {
    const e = { ...base, entityType: 'review' as const, entityId: rv.id, ref: rv.nr };
    if (r.action === 'release') return { ...e, text: r.text };
    if (isNew) return { ...e, text: `Managementbewertung angelegt: Zeitraum ${String(nw('period_from'))} bis ${String(nw('period_to'))}` };
    if (has('status') || has('hash')) return null;                                  // Freigabe steht im Eintrag „release“
    const parts: string[] = [];
    if (has('period_from')) parts.push(`Zeitraum ab: ${String(old('period_from'))} → ${String(nw('period_from'))}`);
    if (has('period_to')) parts.push(`Zeitraum bis: ${String(old('period_to'))} → ${String(nw('period_to'))}`);
    if (has('context')) parts.push(`Externe/interne Themen: ${show(nw('context'))}`);
    if (has('ai_summary')) { const t = String(nw('ai_summary') ?? ''); parts.push(`Bewertung übernommen (${String(nw('ai_source') ?? rv.aiSource)}, ${t.length} Zeichen, SHA-256 ${sha256(t).slice(0, 12)}…)`); }
    if (has('feedback')) parts.push(`Stellungnahme der Geschäftsführung: ${show(nw('feedback'))}`);
    return parts.length ? { ...e, text: parts.join(' · ') } : null;
  }
  const d = look.decision(r.entity_id);
  if (d) {
    const owner = look.review(d.reviewId);
    const e = { ...base, entityType: 'review' as const, entityId: d.reviewId, ref: owner?.nr ?? 'Managementbewertung' };
    if (isNew) return { ...e, text: `Beschluss (${DEC_LABEL[d.kind]}): ${show(nw('text'))} – ${String(nw('owner'))}, bis ${String(nw('due'))} (erscheint im Maßnahmen-Cockpit)` };
    if (has('removed') && nw('removed') === true) return { ...e, text: `Beschluss entfernt (Entwurf): ${show(d.text)}` };
    if (has('done_at')) return { ...e, text: `Beschluss ${show(d.text)} als ${nw('done_at') ? 'erledigt' : 'wieder offen'} gesetzt` };
    return null;
  }
  return { ...base, entityType: 'review', entityId: r.entity_id, ref: r.ref || 'Managementbewertung', text: r.text || 'Geändert' };
}
