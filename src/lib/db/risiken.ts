// Bereich „risiken“ (AP 1d, Schritt 5): Risiken & Chancen, Maßnahmen dazu, Managementbewertung und ihre Beschlüsse aus Supabase.
// Tabellen und RPC aus supabase/migrations/*_risiken.sql (+ *_fachdaten_cloud.sql), Mapper in ../riskDb.ts.
//   Lesen:     risks, risk_measures, management_reviews, review_decisions (can_read_risks); Audit-Einträge aus audit_trail_v
//              (entity_type 'risiko' und 'review'). Den Status berechnet die App wie bisher (riskStatus).
//              Maßnahmen und Beschlüsse kommen in den Bestand cloudMeasures – Cockpit & Co. lesen über allMeasures().
//   Schreiben: Bearbeiter+ per insert/update (RLS); Akzeptieren und Stellungnahme nur mit Freigabe-Recht (Trigger);
//              Freigabe der Managementbewertung nur über review_sign.
// Nummern (R-/C-, MB-Jahr), Namen und Zeitpunkte (angelegt, akzeptiert, bewertet, geschlossen, erledigt) und den Audit-Eintrag
// setzt die Datenbank.
import type { AppState, Measure, ReviewDecision, ReviewPulseRound } from '../../types';
import { registerRisikenWriter } from '../cloudWrite';
import type { AuditTrailRow } from '../masterDataDb';
import { getState } from '../store';
import { catLabel } from '../picklists';
import {
  decisionMeasureFromRow, decisionToInsert, measureToInsert, reviewFromRows, reviewToInsert, reviewToUpdate, riskFromRow, riskMeasureFromRow, risikenAuditEntry,
  riskToInsert, riskToUpdate, type ManagementReviewRow, type ReviewDecisionRow, type RiskMeasureRow, type RiskRow,
} from '../riskDb';
import { backendOf, getActiveOrg, registerAdapter, runQueued } from './adapter';
import { sb } from './client';
import { pageAll } from './paging';

const AREA = 'risiken' as const;
/** So viele Protokolleinträge werden für die Anzeige geladen (neueste zuerst) */
const AUDIT_LIMIT = 800;

async function loadRisiken(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [risks, measures, reviews, decisions, audit, pulse] = await Promise.all([
    pageAll(() => c.from('risks').select('*').eq('org_id', orgId).order('created_at')),
    pageAll(() => c.from('risk_measures').select('*').eq('org_id', orgId).order('created_at')),
    c.from('management_reviews').select('*').eq('org_id', orgId).order('year'),
    pageAll(() => c.from('review_decisions').select('*').eq('org_id', orgId).order('created_at')),
    c.from('audit_trail_v').select('source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash')
      .eq('org_id', orgId).eq('source', 'audit').in('entity_type', ['risiko', 'review']).order('at', { ascending: false }).limit(AUDIT_LIMIT),
    // Puls-Verlauf: nur Aggregate, Rechte wie die Managementbewertung (die Funktion prüft selbst)
    c.rpc('review_pulse_history', { p_org: orgId }),
  ]);
  // Ohne Recht (z. B. Tablet) bleibt der Verlauf leer; jeder andere Fehler wird nicht verschluckt
  if (pulse.error && pulse.error.code !== '42501') throw pulse.error;
  for (const r of [risks, measures, reviews, decisions, audit]) if (r.error) throw r.error;
  const riskList = ((risks.data ?? []) as RiskRow[]).map(riskFromRow);
  const decRows = (decisions.data ?? []) as ReviewDecisionRow[];
  const reviewList = ((reviews.data ?? []) as ManagementReviewRow[]).map((r) => reviewFromRows(r, decRows));
  const cloudMeasures: Measure[] = [
    ...((measures.data ?? []) as RiskMeasureRow[]).map(riskMeasureFromRow),
    ...decRows.filter((d) => !d.removed).map(decisionMeasureFromRow),
  ];
  const by = <X extends { id: string }>(l: X[]) => { const m = new Map(l.map((x) => [x.id, x])); return (id: string) => m.get(id); };
  const decMap = new Map(decRows.map((d) => [d.id, { reviewId: d.review_id, kind: d.kind as ReviewDecision['kind'], text: d.text }]));
  const s = getState();
  const look = {
    risk: by(riskList), measure: by(cloudMeasures), review: by(reviewList), decision: (id: string) => decMap.get(id),
    catLabel: (id: string) => catLabel('risikoKategorien', id),
    processName: (id: string) => (s.mapProcesses ?? []).find((p) => p.id === id)?.name ?? id,
    assetName: (id: string) => { const a = (s.assets ?? []).find((x) => x.id === id); return a ? `${a.nr} ${a.name}` : id; },
  };
  const entries = ((audit.data ?? []) as AuditTrailRow[]).map((r) => risikenAuditEntry(r, look)).filter((e): e is NonNullable<typeof e> => !!e).reverse();
  // je Bereich ein Schlüssel in serverAudit; Risiken und Managementbewertung teilen sich den Bereich
  return { risks: riskList, reviews: reviewList, cloudMeasures, reviewPulse: pulse.error ? [] : ((pulse.data ?? []) as ReviewPulseRound[]), serverAudit: { [AREA]: entries } };
}

registerAdapter({ area: AREA, slices: ['risks', 'reviews', 'cloudMeasures', 'reviewPulse', 'serverAudit'], load: loadRisiken });

// ---------- Schreiben ----------
const org = (): string => {
  const o = getActiveOrg();
  if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.');
  return o;
};
/** Update ohne Treffer: Supabase meldet bei fehlendem Recht (RLS) keinen Fehler, sondern ändert einfach nichts */
const changed = (r: { data: unknown[] | null; error: unknown }) => {
  if (r.error) throw r.error;
  if (!r.data?.length) throw new Error('Keine Berechtigung für diese Änderung (oder Eintrag nicht gefunden).');
};
const insert = async (table: string, row: Record<string, unknown>) => { const { error } = await sb().from(table).insert(row); if (error) throw error; };
const update = async (table: string, id: string, patch: Record<string, unknown>) =>
  changed(await sb().from(table).update(patch).eq('org_id', org()).eq('id', id).select('id'));
/** Zeitpunkte und Namen setzt der Server – „gesetzt“ heißt nur: nicht null */
const SET = () => new Date().toISOString();

registerRisikenWriter({
  active: () => backendOf(AREA) === 'supabase',

  createRisk: (r) => runQueued(AREA, () => insert('risks', riskToInsert(r, org()))),
  updateRisk: (id, patch) => runQueued(AREA, () => update('risks', id, riskToUpdate(patch))),
  addMeasure: (m) => runQueued(AREA, () => insert('risk_measures', measureToInsert(m, org()))),
  setMeasureDone: (m, done) => runQueued(AREA, () => update(m.refType === 'review' ? 'review_decisions' : 'risk_measures', m.id, { done_at: done ? SET() : null })),
  rateEffectiveness: (id, eff) => runQueued(AREA, () => update('risks', id, { eff_impact: eff.impact, eff_likelihood: eff.likelihood, eff_note: eff.note.trim(), eff_by: '', eff_at: SET() })),
  accept: (id, reason) => runQueued(AREA, () => update('risks', id, { accepted_reason: reason.trim(), accepted_by: '', accepted_at: SET() })),
  revokeAcceptance: (id) => runQueued(AREA, () => update('risks', id, { accepted_reason: null, accepted_by: null, accepted_at: null })),
  close: (id, reason) => runQueued(AREA, () => update('risks', id, { active: false, close_reason: reason.trim() })),

  createReview: (r) => runQueued(AREA, () => insert('management_reviews', reviewToInsert(r, org()))),
  updateReview: (id, patch) => runQueued(AREA, () => update('management_reviews', id, reviewToUpdate(patch))),
  addDecision: (reviewId, d) => runQueued(AREA, () => insert('review_decisions', decisionToInsert(d, reviewId, org()))),
  removeDecision: (decisionId) => runQueued(AREA, () => update('review_decisions', decisionId, { removed: true })),
  sign: (id, snapshot) => runQueued(AREA, async () => {
    const { error } = await sb().rpc('review_sign', { p_review: id, p_snapshot: snapshot, p_by_name: '' });
    if (error) throw error;
  }),
});
