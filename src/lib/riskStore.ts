// Risiken & Chancen und Managementbewertung – Aktionen. Jede Änderung im Audit-Trail; Löschen gibt es nicht.
// Mit Supabase (Bereich „risiken“, AP 1d): gleiche Prüfungen, dann Store sofort ändern und im Hintergrund speichern – Nummern,
// Namen, Zeitpunkte und den Audit-Eintrag setzt die Datenbank, siehe src/lib/cloudWrite.ts und src/lib/db/risiken.ts.
// Maßnahmen zu Risiken und Beschlüsse liegen dann im Bestand cloudMeasures statt in measures (src/lib/measureSource.ts).
// Neue Datensätze bekommen eine UUID (Schlüssel der Supabase-Tabellen).
import type { AppState, ManagementReview, Measure, ReviewDecision, Risk, RiskRating } from '../types';
import { ACTION_FROM, measuresOf, nextRiskNr, riskStatus, scoreOf, STRATEGY_LABEL } from './riskLogic';
import { catFor } from './picklistDefs';
import { catLabel } from './picklists';
import { collectReviewData, reviewNr, signBlockers, type Period } from './reviewLogic';
import { background, risikenCloud, type RisikenWriter } from './cloudWrite';
import { commit, getState, setSlices } from './store';
import { me } from './pruefStore';
import { permsFor } from './perm';
import { clip, sha256, todayISO, uuid } from './util';
import { toast } from './toast';

const now = () => new Date().toISOString();
const show = (v: unknown) => (v === null || v === undefined || v === '' ? '(leer)' : `„${clip(String(v), 60)}“`);
const perm = () => { const s = getState(); return permsFor(s.role, s.userLevel); };
const deny = (t = 'Das dürfen Bearbeiter und QM-Leitung.') => { toast(t, 'warn'); return false as const; };
const logR = (r: Pick<Risk, 'id' | 'nr'>, text: string) => ({ entityType: 'risiko' as const, entityId: r.id, ref: r.nr, text });
const logM = (r: Pick<ManagementReview, 'id' | 'nr'>, text: string) => ({ entityType: 'review' as const, entityId: r.id, ref: r.nr, text });
const rt = (x: RiskRating | null) => (x ? `${x.impact}×${x.likelihood}=${scoreOf(x)}` : '–');
type RiskSlices = Pick<AppState, 'risks' | 'reviews' | 'measures' | 'cloudMeasures'>;
type Entry = ReturnType<typeof logR> | ReturnType<typeof logM>;
/** Speichern: lokal mit Audit-Eintrag; mit Supabase Store sofort ändern und `cloud` im Hintergrund ausführen.
 *  fn bekommt mitgeteilt, ob Maßnahmen in cloudMeasures (Server) oder measures (lokal) liegen. */
function save(fn: (x: AppState, cloud: boolean) => Partial<RiskSlices>, entry: Entry, cloud: (w: RisikenWriter) => Promise<void>) {
  const w = risikenCloud();
  if (w) { setSlices(fn(getState(), true)); background(cloud(w)); return; }
  commit((x) => ({ ...x, ...fn(x, false) }), entry);
}

// ---------- Risiken ----------
export type RiskDraft = Pick<Risk, 'kind' | 'title' | 'description' | 'category' | 'processId' | 'assetId' | 'supplier' | 'supplierId' | 'impact' | 'likelihood' | 'target' | 'strategy' | 'owner' | 'reviewDate' | 'source'>;
const inYear = () => { const d = new Date(); d.setFullYear(d.getFullYear() + 1); return d.toISOString().slice(0, 10); };
export const emptyRisk = (kind: Risk['kind'] = 'risiko'): RiskDraft => ({ kind, title: '', description: '', category: catFor('risikoKategorien', 'process', getState()), processId: null, assetId: null, supplier: '', impact: 3, likelihood: 3, target: null, strategy: kind === 'chance' ? 'nutzen' : 'vermindern', owner: '', reviewDate: inYear(), source: 'manuell' });
const ok15 = (n: number) => Number.isInteger(n) && n >= 1 && n <= 5;
export function riskBlockers(d: RiskDraft): string[] {
  const out: string[] = [];
  if (d.title.trim().length < 5) out.push('Titel (mind. 5 Zeichen)');
  if (!d.category) out.push('Kategorie');
  if (!ok15(d.impact) || !ok15(d.likelihood)) out.push('Auswirkung und Wahrscheinlichkeit 1–5');
  if (!d.owner.trim()) out.push('Verantwortliche Person');
  if (!d.reviewDate) out.push('Nächste Überprüfung');
  if (d.target && (!ok15(d.target.impact) || !ok15(d.target.likelihood))) out.push('Ziel-Bewertung 1–5');
  if (d.kind === 'risiko' && d.target && scoreOf(d.target) > scoreOf(d)) out.push('Ziel nach Maßnahmen darf nicht schlechter sein als heute');
  if (d.kind === 'risiko' && d.strategy === 'nutzen') out.push('„Nutzen“ gilt nur für Chancen');
  if (d.kind === 'chance' && !['nutzen', 'akzeptieren'].includes(d.strategy)) out.push('Chancen werden genutzt oder bewusst nicht verfolgt (akzeptieren)');
  if (d.kind === 'risiko' && d.strategy === 'akzeptieren' && scoreOf(d) >= ACTION_FROM) out.push(`Ab Risikowert ${ACTION_FROM} akzeptiert nur die QM-Leitung mit Begründung (Knopf „Akzeptieren“ im Risiko)`);
  return out;
}
const FIELD: Partial<Record<keyof RiskDraft, string>> = { title: 'Titel', description: 'Beschreibung', category: 'Kategorie', supplier: 'Lieferant', impact: 'Auswirkung', likelihood: 'Wahrscheinlichkeit', strategy: 'Behandlung', owner: 'Verantwortlich', reviewDate: 'Nächste Überprüfung', processId: 'Prozess', assetId: 'Anlage' };

// ---------- Managementbewertung ----------
export type DecisionDraft = Pick<ReviewDecision, 'kind' | 'text' | 'owner' | 'due'>;
const DEC_LABEL: Record<ReviewDecision['kind'], string> = { verbesserung: 'Verbesserung', aenderung: 'Änderung am QMS', ressource: 'Ressourcen' };

export const actR = {
  addRisk(d: RiskDraft): Risk | null {
    if (!perm().editDok) { deny(); return null; }
    const bl = riskBlockers(d);
    if (bl.length) { toast(`Bitte prüfen: ${bl[0]}`, 'warn'); return null; }
    const s = getState();
    // Supabase: vorläufige Nummer – die endgültige vergibt der Server (erscheint nach dem Speichern)
    const r: Risk = { ...d, title: d.title.trim(), description: d.description.trim(), supplier: d.supplier.trim(), owner: d.owner.trim(), id: uuid(), nr: nextRiskNr(s, d.kind), acceptance: null, effectiveness: null, active: true, closedAt: null, closeReason: '', createdAt: now(), createdBy: me() };
    save((x) => ({ risks: [...(x.risks ?? []), r] }), logR(r, `${r.kind === 'chance' ? 'Chance' : 'Risiko'} angelegt: ${r.title} · ${catLabel('risikoKategorien', r.category)} · Bewertung ${rt(r)} · ${STRATEGY_LABEL[r.strategy]} · verantwortlich ${r.owner}${r.source !== 'manuell' ? ' · aus KI-Vorschlag übernommen' : ''}`),
      (w) => w.createRisk(r));
    return r;
  },
  updateRisk(id: string, patch: Partial<RiskDraft>): boolean {
    const r = (getState().risks ?? []).find((x) => x.id === id);
    if (!r) return false;
    if (!perm().editDok) return deny();
    if (!r.active) { toast('Geschlossene Risiken sind unveränderlich.', 'warn'); return false; }
    const next = { ...r, ...patch };
    const bl = riskBlockers(next);
    if (bl.length) { toast(`Bitte prüfen: ${bl[0]}`, 'warn'); return false; }
    const keys = (Object.keys(patch) as (keyof RiskDraft)[]).filter((k) => JSON.stringify(r[k]) !== JSON.stringify(next[k]));
    if (!keys.length) return true;
    const txt = keys.map((k) => (k === 'supplierId' ? (next.supplierId ? `Lieferantenstamm verknüpft: ${(getState().suppliers ?? []).find((x) => x.id === next.supplierId)?.name ?? ''}` : 'Lieferant als Freitext') : k === 'target' ? `Ziel: ${rt(r.target)} → ${rt(next.target)}` : k === 'category' ? `Kategorie: ${show(catLabel('risikoKategorien', r.category))} → ${show(catLabel('risikoKategorien', next.category))}` : `${FIELD[k] ?? k}: ${show(r[k])} → ${show(next[k])}`)).join(' · ');
    const changedPatch = Object.fromEntries(keys.filter((k) => k !== 'kind' && k !== 'source').map((k) => [k, next[k]]));
    save((x) => ({ risks: (x.risks ?? []).map((y) => (y.id === id ? next : y)) }), logR(r, `Geändert: ${txt}`), (w) => w.updateRisk(id, changedPatch));
    return true;
  },
  addMeasure(riskId: string, m: { title: string; owner: string; due: string }): boolean {
    const r = (getState().risks ?? []).find((x) => x.id === riskId);
    if (!r) return false;
    if (!perm().editCapa) return deny();
    if (m.title.trim().length < 5 || !m.owner.trim() || !m.due) { toast('Maßnahme, Verantwortliche Person und Termin angeben.', 'warn'); return false; }
    const rec: Measure = { id: uuid(), title: m.title.trim(), owner: m.owner.trim(), due: m.due, done: false, doneAt: null, refType: 'risiko', refId: r.id, phase: 'Risiko', createdAt: now() };
    // Neue Maßnahme → eine frühere Wirksamkeitsbewertung gilt nicht mehr
    save((x, cloud) => ({
      ...(cloud ? { cloudMeasures: [...(x.cloudMeasures ?? []), rec] } : { measures: [...x.measures, rec] }),
      risks: (x.risks ?? []).map((y) => (y.id === r.id ? { ...y, effectiveness: null, acceptance: null } : y)),
    }), logR(r, `Maßnahme angelegt: ${show(rec.title)} – ${rec.owner}, Frist ${rec.due} (erscheint im Maßnahmen-Cockpit)${r.effectiveness ? ' · bisherige Wirksamkeitsbewertung zurückgesetzt' : ''}`),
    (w) => w.addMeasure(rec));
    return true;
  },
  /** Nach Umsetzung neu bewerten → Status „gemindert“ (Wirksamkeitsnachweis) */
  rateEffectiveness(id: string, x: RiskRating & { note: string }): boolean {
    const s = getState();
    const r = (s.risks ?? []).find((y) => y.id === id);
    if (!r) return false;
    if (!perm().editDok) return deny();
    if (riskStatus(s, r) !== 'wirksamkeit_pruefen') { toast('Erst wenn alle Maßnahmen erledigt sind.', 'warn'); return false; }
    if (!ok15(x.impact) || !ok15(x.likelihood) || x.note.trim().length < 10) { toast('Neue Bewertung und Nachweis (mind. 10 Zeichen) angeben.', 'warn'); return false; }
    const eff = { impact: x.impact, likelihood: x.likelihood, note: x.note.trim(), by: me(), at: now() };
    const worse = scoreOf(eff) >= scoreOf(r);
    save((y) => ({ risks: (y.risks ?? []).map((z) => (z.id === id ? { ...z, effectiveness: eff } : z)) }), logR(r, `Wirksamkeit bewertet: ${rt(r)} → ${rt(eff)}${worse ? ' (keine Verbesserung!)' : ''} – Nachweis: ${eff.note}`),
      (w) => w.rateEffectiveness(id, eff));
    if (worse) toast('Keine Verbesserung – weitere Maßnahme festlegen.', 'warn');
    return true;
  },
  accept(id: string, reason: string): boolean {
    const r = (getState().risks ?? []).find((y) => y.id === id);
    if (!r) return false;
    if (!perm().approve) return deny('Akzeptieren darf nur die QM-Leitung.');
    if (reason.trim().length < 20) { toast('Begründung mit mind. 20 Zeichen.', 'warn'); return false; }
    const acc = { by: me(), at: now(), reason: reason.trim() };
    save((y) => ({ risks: (y.risks ?? []).map((z) => (z.id === id ? { ...z, acceptance: acc } : z)) }), logR(r, `Risiko akzeptiert (Risikowert ${scoreOf(r)}): ${acc.reason}`), (w) => w.accept(id, acc.reason));
    return true;
  },
  revokeAcceptance(id: string): boolean {
    const r = (getState().risks ?? []).find((y) => y.id === id);
    if (!r?.acceptance) return false;
    if (!perm().approve) return deny('Das darf nur die QM-Leitung.');
    save((y) => ({ risks: (y.risks ?? []).map((z) => (z.id === id ? { ...z, acceptance: null } : z)) }), logR(r, 'Akzeptanz zurückgenommen – Risiko wird wieder behandelt'), (w) => w.revokeAcceptance(id));
    return true;
  },
  close(id: string, reason: string): boolean {
    const s = getState();
    const r = (s.risks ?? []).find((y) => y.id === id);
    if (!r) return false;
    if (!perm().editDok) return deny();
    if (reason.trim().length < 10) { toast('Grund angeben (mind. 10 Zeichen).', 'warn'); return false; }
    if (measuresOf(s, id).some((m) => !m.done)) { toast('Es gibt noch offene Maßnahmen.', 'warn'); return false; }
    save((y) => ({ risks: (y.risks ?? []).map((z) => (z.id === id ? { ...z, active: false, closedAt: now(), closeReason: reason.trim() } : z)) }), logR(r, `Geschlossen: ${reason.trim()}`), (w) => w.close(id, reason));
    return true;
  },

  // ---------- Managementbewertung ----------
  createReview(p: Period): ManagementReview | null {
    if (!perm().editDok) { deny(); return null; }
    if (!p.from || !p.to || p.from > p.to) { toast('Zeitraum prüfen.', 'warn'); return null; }
    const year = Number(p.to.slice(0, 4));
    const ex = (getState().reviews ?? []).find((r) => r.year === year);
    if (ex) { toast(`Für ${year} gibt es bereits ${ex.nr}.`, 'warn'); return ex.status === 'entwurf' ? ex : null; }
    const r: ManagementReview = { id: uuid(), nr: reviewNr(year), year, from: p.from, to: p.to, status: 'entwurf', context: '', aiSummary: '', aiSource: '', aiAcceptedBy: '', aiAcceptedAt: null, feedback: '', decisions: [], snapshot: null, hash: null, signedBy: '', signedAt: null, createdAt: now(), createdBy: me() };
    save((x) => ({ reviews: [...(x.reviews ?? []), r] }), logM(r, `Managementbewertung angelegt: Zeitraum ${p.from} bis ${p.to}`), (w) => w.createReview(r));
    return r;
  },
  updateReview(id: string, patch: Partial<Pick<ManagementReview, 'from' | 'to' | 'context'>>): boolean {
    const r = (getState().reviews ?? []).find((x) => x.id === id);
    if (!r || r.status !== 'entwurf') return false;
    if (!perm().editDok) return deny();
    const next = { ...r, ...patch };
    if (next.from > next.to) { toast('Zeitraum prüfen.', 'warn'); return false; }
    const keys = (Object.keys(patch) as (keyof typeof patch)[]).filter((k) => r[k] !== next[k]);
    if (!keys.length) return true;
    save((x) => ({ reviews: (x.reviews ?? []).map((y) => (y.id === id ? next : y)) }), logM(r, keys.map((k) => (k === 'context' ? `Externe/interne Themen: ${show(next.context)}` : `Zeitraum ${k === 'from' ? 'ab' : 'bis'}: ${r[k]} → ${next[k]}`)).join(' · ')),
      (w) => w.updateReview(id, Object.fromEntries(keys.map((k) => [k, next[k]]))));
    return true;
  },
  /** „Prüfen & übernehmen“ des KI-Vorschlags (oder eigener Text) */
  acceptSummary(id: string, text: string, source: string, unknownNumbers: string[] = []): boolean {
    const r = (getState().reviews ?? []).find((x) => x.id === id);
    if (!r || r.status !== 'entwurf') return false;
    if (!perm().editDok) return deny();
    if (text.trim().length < 80) { toast('Die Bewertung ist zu kurz (mind. 80 Zeichen).', 'warn'); return false; }
    save((x) => ({ reviews: (x.reviews ?? []).map((y) => (y.id === id ? { ...y, aiSummary: text.trim(), aiSource: source, aiAcceptedBy: me(), aiAcceptedAt: now() } : y)) }),
      logM(r, `Bewertung übernommen (${source}, ${text.trim().length} Zeichen, SHA-256 ${sha256(text.trim()).slice(0, 12)}…)${unknownNumbers.length ? ` – Zahlen ohne Beleg in den Kennzahlen bewusst übernommen: ${unknownNumbers.join(', ')}` : ''}`),
      (w) => w.updateReview(id, { aiSummary: text.trim(), aiSource: source }));
    return true;
  },
  setFeedback(id: string, text: string): boolean {
    const r = (getState().reviews ?? []).find((x) => x.id === id);
    if (!r || r.status !== 'entwurf') return false;
    if (!perm().approve) return deny('Die Stellungnahme schreibt die Geschäftsführung bzw. QM-Leitung.');
    if (text.trim() === r.feedback) return true;
    save((x) => ({ reviews: (x.reviews ?? []).map((y) => (y.id === id ? { ...y, feedback: text.trim() } : y)) }), logM(r, `Stellungnahme der Geschäftsführung: ${show(text.trim())}`),
      (w) => w.updateReview(id, { feedback: text.trim() }));
    return true;
  },
  addDecision(id: string, d: DecisionDraft): boolean {
    const r = (getState().reviews ?? []).find((x) => x.id === id);
    if (!r || r.status !== 'entwurf') return false;
    if (!perm().editDok) return deny();
    if (d.text.trim().length < 10 || !d.owner.trim() || !d.due) { toast('Beschluss (mind. 10 Zeichen), Verantwortliche Person und Termin angeben.', 'warn'); return false; }
    // Supabase: Beschluss und Maßnahme sind ein Datensatz (review_decisions) – gleiche id
    const cloudMode = !!risikenCloud();
    const m: Measure = { id: uuid(), title: d.text.trim(), owner: d.owner.trim(), due: d.due, done: false, doneAt: null, refType: 'review', refId: r.id, phase: 'Review', createdAt: now() };
    const dec: ReviewDecision = { id: cloudMode ? m.id : uuid(), kind: d.kind, text: d.text.trim(), owner: d.owner.trim(), due: d.due, measureId: m.id };
    save((x, cloud) => ({
      ...(cloud ? { cloudMeasures: [...(x.cloudMeasures ?? []), m] } : { measures: [...x.measures, m] }),
      reviews: (x.reviews ?? []).map((y) => (y.id === id ? { ...y, decisions: [...y.decisions, dec] } : y)),
    }), logM(r, `Beschluss (${DEC_LABEL[d.kind]}): ${show(dec.text)} – ${dec.owner}, bis ${dec.due} (erscheint im Maßnahmen-Cockpit)`),
    (w) => w.addDecision(r.id, dec));
    return true;
  },
  removeDecision(id: string, decId: string): boolean {
    const r = (getState().reviews ?? []).find((x) => x.id === id);
    const dec = r?.decisions.find((x) => x.id === decId);
    if (!r || !dec || r.status !== 'entwurf') return false;
    if (!perm().editDok) return deny();
    save((x, cloud) => ({
      ...(cloud ? { cloudMeasures: (x.cloudMeasures ?? []).filter((m) => m.id !== dec.measureId) } : { measures: x.measures.filter((m) => m.id !== dec.measureId) }),
      reviews: (x.reviews ?? []).map((y) => (y.id === id ? { ...y, decisions: y.decisions.filter((z) => z.id !== decId) } : y)),
    }), logM(r, `Beschluss entfernt (Entwurf): ${show(dec.text)}`), (w) => w.removeDecision(decId));
    return true;
  },
  /** Freigabe durch die Geschäftsführung: Kennzahlen einfrieren, SHA-256, Termin „Managementbewertung“ im Audit-Kalender erledigen */
  sign(id: string): ManagementReview | null {
    const s = getState();
    const r = (s.reviews ?? []).find((x) => x.id === id);
    if (!r) return null;
    if (!perm().approve) { deny('Freigeben darf nur die Geschäftsführung bzw. QM-Leitung.'); return null; }
    const bl = signBlockers(r);
    if (bl.length) { toast(`Freigabe gesperrt: ${bl[0]}`, 'warn'); return null; }
    const snapshot = collectReviewData(s, { from: r.from, to: r.to }, todayISO(), r.id);
    const at = now(), by = me();
    const hash = sha256(JSON.stringify({ nr: r.nr, from: r.from, to: r.to, context: r.context, aiSummary: r.aiSummary, feedback: r.feedback, decisions: r.decisions, snapshot }));
    const signed: ManagementReview = { ...r, status: 'freigegeben', snapshot, hash, signedBy: by, signedAt: at };
    const events = s.auditEvents.filter((e) => e.type === 'managementreview' && !e.done && Number(e.date.slice(0, 4)) === r.year);
    const w = risikenCloud();
    if (w) {
      // Server friert die Kennzahlen ein und bildet die SHA-256 (erscheint nach dem Speichern); Termine im Audit-Kalender liegen noch lokal (1h)
      setSlices({ reviews: (s.reviews ?? []).map((y) => (y.id === id ? signed : y)) });
      background(w.sign(id, snapshot));
      if (events.length) commit((x) => ({ ...x, auditEvents: x.auditEvents.map((e) => (events.some((v) => v.id === e.id) ? { ...e, done: true } : e)) }),
        events.map((e) => ({ entityType: 'qaudit' as const, entityId: e.id, ref: e.title, text: `Termin erledigt durch Freigabe ${r.nr}` })));
      return signed;
    }
    commit((x) => ({ ...x, reviews: (x.reviews ?? []).map((y) => (y.id === id ? signed : y)), auditEvents: x.auditEvents.map((e) => (events.some((v) => v.id === e.id) ? { ...e, done: true } : e)) }), [
      logM(r, `Gelesen & freigegeben durch ${by} – Kennzahlen eingefroren · SHA-256 ${hash}`),
      ...events.map((e) => ({ entityType: 'qaudit' as const, entityId: e.id, ref: e.title, text: `Termin erledigt durch Freigabe ${r.nr}` })),
    ]);
    return signed;
  },
};
