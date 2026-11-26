// Supabase-Typen für Risiken & Chancen und Managementbewertung (in der App zwei Werkzeuge) (passend zu supabase/migrations/*_risiken.sql) + Umwandlung Zeile ⇄ App.
// Beim Umstieg: lesen über die Ansicht risks_with_status (Status wird dort berechnet, nie gespeichert), schreiben per insert/update
// (Bearbeiter+; Akzeptanz und Stellungnahme der Geschäftsführung prüft ein Trigger auf Freigabe-Recht).
// Freigabe der Managementbewertung NUR über RPC review_sign(p_review, p_snapshot, p_by_name) – p_snapshot = collectReviewData(…),
// der Server bildet die SHA-256 über Kennzahlen, Bewertung und Beschlüsse und sperrt den Datensatz.
// Maßnahmen: risk_measures bzw. review_decisions; in der App laufen sie als Measure (refType 'risiko' / 'review') im Maßnahmen-Cockpit.
import type { ManagementReview, Measure, ReviewDecision, Risk, RiskCategory, RiskKind, RiskStrategy } from '../types';

export interface RiskRow {
  id: string; org_id: string; nr: string; kind: RiskKind; title: string; description: string; category: RiskCategory;
  process_id: string | null; asset_id: string | null; supplier: string;
  impact: number; likelihood: number; score: number; target_impact: number | null; target_likelihood: number | null;
  strategy: RiskStrategy; owner: string; review_date: string;
  accepted_by: string | null; accepted_at: string | null; accepted_reason: string | null;
  eff_impact: number | null; eff_likelihood: number | null; eff_by: string | null; eff_at: string | null; eff_note: string | null;
  source: string; active: boolean; closed_at: string | null; close_reason: string | null; created_at: string; created_by: string;
}
export interface RiskStatusRow extends RiskRow {
  current_score: number; band: 'gering' | 'mittel' | 'hoch' | 'kritisch';
  measures_total: number; measures_open: number; measures_overdue: number;
  status: 'offen' | 'in_behandlung' | 'wirksamkeit_pruefen' | 'gemindert' | 'akzeptiert' | 'geschlossen';
}
export interface RiskMeasureRow { id: string; org_id: string; risk_id: string; title: string; owner: string; due: string; done_at: string | null; created_at: string; created_by: string }
export interface ManagementReviewRow {
  id: string; org_id: string; nr: string; year: number; period_from: string; period_to: string; status: 'entwurf' | 'freigegeben';
  context: string; ai_summary: string; ai_source: string; ai_accepted_by: string | null; ai_accepted_at: string | null; feedback: string;
  snapshot: unknown | null; hash: string | null; signed_by: string | null; signed_user: string | null; signed_at: string | null; created_at: string; created_by: string;
}
export interface ReviewDecisionRow { id: string; org_id: string; review_id: string; kind: ReviewDecision['kind']; text: string; owner: string; due: string; done_at: string | null; removed: boolean; created_at: string; created_by: string }

type Insert<R, Opt extends keyof R> = Omit<R, Opt> & Partial<Pick<R, Opt>>;
type Fixed = 'id' | 'org_id' | 'created_at' | 'created_by';

/** Datenbank-Typ im Format von `supabase gen types typescript` (Ausschnitt für dieses Modul) */
export interface RiskDatabase {
  public: {
    Tables: {
      risks: { Row: RiskRow; Insert: Insert<Omit<RiskRow, 'score'>, 'id' | 'description' | 'process_id' | 'asset_id' | 'supplier' | 'target_impact' | 'target_likelihood' | 'accepted_by' | 'accepted_at' | 'accepted_reason' | 'eff_impact' | 'eff_likelihood' | 'eff_by' | 'eff_at' | 'eff_note' | 'source' | 'active' | 'closed_at' | 'close_reason' | 'created_at'>; Update: Partial<Omit<RiskRow, Fixed | 'nr' | 'score'>>; Relationships: [] };
      risk_measures: { Row: RiskMeasureRow; Insert: Insert<RiskMeasureRow, 'id' | 'done_at' | 'created_at'>; Update: Partial<Pick<RiskMeasureRow, 'title' | 'owner' | 'due' | 'done_at'>>; Relationships: [] };
      management_reviews: { Row: ManagementReviewRow; Insert: Pick<ManagementReviewRow, 'org_id' | 'nr' | 'year' | 'period_from' | 'period_to' | 'created_by'>; Update: Partial<Pick<ManagementReviewRow, 'period_from' | 'period_to' | 'context' | 'ai_summary' | 'ai_source' | 'ai_accepted_by' | 'ai_accepted_at' | 'feedback'>>; Relationships: [] };
      review_decisions: { Row: ReviewDecisionRow; Insert: Insert<ReviewDecisionRow, 'id' | 'done_at' | 'removed' | 'created_at'>; Update: Partial<Pick<ReviewDecisionRow, 'kind' | 'text' | 'owner' | 'due' | 'done_at' | 'removed'>>; Relationships: [] };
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

// ---------- Umwandlung ----------
const pair = (i: number | null, l: number | null) => (i != null && l != null ? { impact: i, likelihood: l } : null);

export const riskFromRow = (r: RiskRow): Risk => ({
  id: r.id, nr: r.nr, kind: r.kind, title: r.title, description: r.description, category: r.category,
  processId: r.process_id, assetId: r.asset_id, supplier: r.supplier, impact: r.impact, likelihood: r.likelihood,
  target: pair(r.target_impact, r.target_likelihood), strategy: r.strategy, owner: r.owner, reviewDate: r.review_date,
  acceptance: r.accepted_at ? { by: r.accepted_by ?? '', at: r.accepted_at, reason: r.accepted_reason ?? '' } : null,
  effectiveness: r.eff_at && r.eff_impact != null && r.eff_likelihood != null ? { impact: r.eff_impact, likelihood: r.eff_likelihood, by: r.eff_by ?? '', at: r.eff_at, note: r.eff_note ?? '' } : null,
  source: r.source, active: r.active, closedAt: r.closed_at, closeReason: r.close_reason ?? '', createdAt: r.created_at, createdBy: r.created_by,
});
export const riskToRow = (x: Risk, orgId: string): Omit<RiskRow, 'score'> => ({
  id: x.id, org_id: orgId, nr: x.nr, kind: x.kind, title: x.title, description: x.description, category: x.category,
  process_id: x.processId, asset_id: x.assetId, supplier: x.supplier, impact: x.impact, likelihood: x.likelihood,
  target_impact: x.target?.impact ?? null, target_likelihood: x.target?.likelihood ?? null, strategy: x.strategy, owner: x.owner, review_date: x.reviewDate,
  accepted_by: x.acceptance?.by ?? null, accepted_at: x.acceptance?.at ?? null, accepted_reason: x.acceptance?.reason ?? null,
  eff_impact: x.effectiveness?.impact ?? null, eff_likelihood: x.effectiveness?.likelihood ?? null, eff_by: x.effectiveness?.by ?? null, eff_at: x.effectiveness?.at ?? null, eff_note: x.effectiveness?.note ?? null,
  source: x.source, active: x.active, closed_at: x.closedAt, close_reason: x.closeReason || null, created_at: x.createdAt, created_by: x.createdBy,
});
/** Maßnahme der App (Maßnahmen-Cockpit) aus einer risk_measures-Zeile */
export const riskMeasureFromRow = (r: RiskMeasureRow): Pick<Measure, 'id' | 'title' | 'owner' | 'due' | 'done' | 'refType' | 'refId'> => ({ id: r.id, title: r.title, owner: r.owner, due: r.due, done: !!r.done_at, refType: 'risiko', refId: r.risk_id });

export const reviewFromRows = (r: ManagementReviewRow, decisions: ReviewDecisionRow[]): ManagementReview => ({
  id: r.id, nr: r.nr, year: r.year, from: r.period_from, to: r.period_to, status: r.status, context: r.context,
  aiSummary: r.ai_summary, aiSource: r.ai_source, aiAcceptedBy: r.ai_accepted_by ?? '', aiAcceptedAt: r.ai_accepted_at, feedback: r.feedback,
  decisions: decisions.filter((d) => d.review_id === r.id && !d.removed).map((d) => ({ id: d.id, kind: d.kind, text: d.text, owner: d.owner, due: d.due, measureId: d.id })),
  snapshot: r.snapshot, hash: r.hash, signedBy: r.signed_by ?? '', signedAt: r.signed_at, createdAt: r.created_at, createdBy: r.created_by,
});
