// Beispieldaten Risiken & Chancen + Vorjahres-Managementbewertung – fiktiv, passend zur Demo-Fertigung.
// Absichtlich mit Lücken für den Assistenten: ein hohes Risiko ohne Maßnahme, eine überfällige Maßnahme, eine überfällige Überprüfung,
// ein Risiko mit erledigten Maßnahmen ohne Wirksamkeitsbewertung, ein offener Beschluss aus dem Vorjahr.
import type { AppState, ManagementReview, Measure, Risk } from '../types';
import { collectReviewData, ruleSummary } from './reviewLogic';
import { sha256, todayISO } from './util';

const BY = 'Beispieldaten';
const add = (n: number) => { const d = new Date(todayISO() + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const at = (n: number) => new Date(Date.now() + n * 864e5).toISOString();

type RS = [string, string, Risk['kind'], string, Risk['category'], number, number, [number, number] | null, Risk['strategy'], string, number, Partial<Risk>, string];
// id, Nr, Art, Titel, Kategorie, Auswirkung, Wahrscheinlichkeit, Ziel, Behandlung, Verantwortlich, Überprüfung in Tagen, Extras, Beschreibung
const R: RS[] = [
  ['rk-saege', 'R-001', 'risiko', 'Ausfall Säge 3 im Zuschnitt', 'maschine', 4, 4, [4, 2], 'vermindern', 'H. Prototyp (Instandhaltung)', 120, { assetId: 'as-saege3', processId: 'mp-k3' }, 'Säge 3 ist der Engpass im Zuschnitt. Ein Stillstand von mehr als zwei Tagen gefährdet die Liefertermine der Getriebegehäuse-Serie.'],
  ['rk-stanz', 'R-002', 'risiko', 'Maßabweichungen bei Stanzteilen vom Lieferanten', 'lieferant', 3, 3, [3, 2], 'vermindern', 'K. Vorlage (Einkauf)', 200, { supplier: 'Stanztechnik West GmbH', processId: 'mp-u1' }, 'Wiederholt Grat und Lochabstand außerhalb der Toleranz – Nacharbeit in der Montage.'],
  ['rk-wissen', 'R-003', 'risiko', 'Wissensverlust: Programmierung Biegestationen hängt an einer Person', 'personal', 4, 3, null, 'vermindern', 'D. Dummy (Personal)', 90, { processId: 'mp-u2' }, 'Nur eine Person kann neue Biegeprogramme erstellen. Bei Ausfall können keine neuen Artikel anlaufen.'],
  ['rk-farbe', 'R-004', 'risiko', 'Farbabweichung bei Pulverbeschichtung führt zu Reklamationen', 'prozess', 3, 4, [3, 2], 'vermindern', 'L. Test (Beschichtung)', 150, { processId: 'mp-k4', supplier: 'Oberflächentechnik Süd KG' }, 'Unterschiedliche Pulverchargen ergeben sichtbare Farbtonunterschiede an zusammen montierten Teilen.'],
  ['rk-erp', 'R-005', 'risiko', 'Ausfall des ERP-Systems (Auftragsdaten, Umbuchungen)', 'it', 5, 2, null, 'uebertragen', 'C. Modell (GF)', 300, {}, 'Ohne ERP keine Auftragsfreigabe und keine Lagerbuchungen.'],
  ['rk-energie', 'R-006', 'risiko', 'Stromausfall während des Einbrennens im Beschichtungsofen', 'umwelt', 4, 2, null, 'vermindern', 'H. Prototyp (Instandhaltung)', 240, { processId: 'mp-k4' }, 'Abgebrochener Einbrennvorgang macht die Ofenladung zu Ausschuss.'],
  ['rk-norm', 'R-007', 'risiko', 'Geänderte Produktnorm für Windwiderstand nicht umgesetzt', 'recht', 3, 2, null, 'vermindern', 'A. Beispiel (QS)', -12, {}, 'Revision der Produktnorm könnte neue Prüfungen für die Windwiderstandsklasse verlangen.'],
  ['rk-kunde', 'R-008', 'risiko', 'Abhängigkeit von einem Großkunden (> 30 % Umsatz)', 'kunde', 4, 3, [3, 3], 'vermindern', 'C. Modell (GF)', 180, { processId: 'mp-k1' }, 'Verlust oder Preisdruck des Großkunden würde die Auslastung stark senken.'],
  ['rk-stanze', 'R-009', 'risiko', 'Handverletzung beim Werkzeugwechsel an der Stanze', 'personal', 5, 2, [5, 1], 'vermindern', 'R. Fiktiv (Stanzerei)', 60, { assetId: 'as-stanze2', processId: 'mp-k3' }, 'Beim Werkzeugwechsel ohne Sicherung kann der Stößel nachlaufen.'],
  ['ch-foerder', 'C-001', 'chance', 'Förderung für energieeffizienten Beschichtungsofen', 'umwelt', 4, 3, null, 'nutzen', 'C. Modell (GF)', 120, { processId: 'mp-k4' }, 'Ein neuer Ofen senkt Energiekosten und CO₂ – Förderantrag möglich.'],
  ['ch-pk', 'C-002', 'chance', 'Digitale Prüfkarten an der Maschine senken Ausschuss', 'prozess', 3, 4, null, 'nutzen', 'A. Beispiel (QS)', 200, { processId: 'mp-k5' }, 'Werker sehen Sollwert und Reaktion direkt an der Maschine – weniger Fehler durch alte Papier-Prüfpläne.'],
];
// Risiko-ID, Maßnahme, Verantwortlich, Frist (Tage), erledigt
const M: [string, string, string, number, boolean][] = [
  ['rk-saege', 'Ersatz-Sägeblattsatz und Verschleißteile an Lager legen', 'H. Prototyp (Instandhaltung)', -10, false],
  ['rk-saege', 'Vorbeugende Wartung Säge 3 auf monatlich umstellen', 'H. Prototyp (Instandhaltung)', -40, true],
  ['rk-stanz', 'Erstmusterprüfbericht je Werkzeugänderung vom Lieferanten fordern', 'K. Vorlage (Einkauf)', -60, true],
  ['rk-stanz', 'Wareneingangsprüfung Lochabstand auf jede Lieferung verdichten', 'M. Probe (Wareneingang)', -45, true],
  ['rk-farbe', 'Farbmusterfreigabe je Pulvercharge vor dem Einsatz', 'L. Test (Beschichtung)', 20, false],
  ['rk-kunde', 'Akquise Tier-1-Kunden Süddeutschland – 5 neue Kunden gewinnen', 'C. Modell (GF)', 90, false],
  ['rk-stanze', 'Zweihandschaltung und Sicherungsbolzen beim Werkzeugwechsel nachrüsten', 'R. Fiktiv (Stanzerei)', -5, true],
  ['ch-foerder', 'Förderantrag Energieeffizienz einreichen', 'C. Modell (GF)', 45, false],
  ['ch-pk', 'Prüfkarten an allen Biegestationen einführen', 'A. Beispiel (QS)', -20, true],
];

export function withRisks(s: AppState): AppState {
  if (s.risksSeeded) return { ...s, risks: s.risks ?? [], reviews: s.reviews ?? [] };
  const t = new Date().toISOString();
  const risks: Risk[] = R.map(([id, nr, kind, title, category, impact, likelihood, target, strategy, owner, rev, extra, description]) => ({
    id, nr, kind, title, description, category, processId: null, assetId: null, supplier: '', impact, likelihood, target: target ? { impact: target[0], likelihood: target[1] } : null,
    strategy, owner, reviewDate: add(rev), acceptance: null, effectiveness: null, source: 'manuell', active: true, closedAt: null, closeReason: '', createdAt: at(-150), createdBy: BY, ...extra,
  }));
  const set = (id: string, p: Partial<Risk>) => { const r = risks.find((x) => x.id === id)!; Object.assign(r, p); };
  set('rk-stanz', { effectiveness: { impact: 3, likelihood: 2, note: '3 Lieferungen in Folge ohne Maßabweichung, Erstmusterbericht liegt vor', by: 'K. Vorlage (Einkauf)', at: at(-20) } });
  set('rk-erp', { acceptance: { by: 'A. Beispiel (QS)', at: at(-90), reason: 'Wartungsvertrag mit 4 Stunden Reaktionszeit, tägliche Sicherung, Notfallablauf auf Papier geübt' } });
  set('ch-pk', { effectiveness: { impact: 3, likelihood: 2, note: 'Prüfkarten an Biegestation 1 und 2 im Einsatz, n.i.O.-Quote sinkt', by: 'A. Beispiel (QS)', at: at(-10) } });
  const measures: Measure[] = M.map(([rid, title, owner, due, done], i) => ({ id: `rm-${i + 1}`, title, owner, due: add(due), done, doneAt: done ? add(due - 2) : null, refType: 'risiko', refId: rid, phase: 'Risiko', createdAt: at(-140) }));
  // Vorjahres-Bewertung (freigegeben) – die Zahlen kommen aus den Beispieldaten, nichts ist ausgedacht
  const y = Number(todayISO().slice(0, 4)) - 1;
  const prev: ManagementReview = {
    id: 'mr-prev', nr: `MB-${y}`, year: y, from: `${y}-01-01`, to: `${y}-12-31`, status: 'freigegeben',
    context: 'Neue Produktnorm für Windwiderstand angekündigt; Energiepreise gestiegen; ein Großkunde verlangt Lieferantenaudit.',
    aiSummary: '', aiSource: 'Eingebaute Regeln', aiAcceptedBy: 'A. Beispiel (QS)', aiAcceptedAt: `${y + 1}-01-20T09:00:00.000Z`,
    feedback: 'Schwerpunkte für das neue Jahr: Lieferantenqualität und Qualifikation in der Produktion. Budget für Schulungen ist freigegeben.',
    decisions: [], snapshot: null, hash: null, signedBy: 'C. Modell (GF)', signedAt: `${y + 1}-01-22T10:00:00.000Z`, createdAt: `${y + 1}-01-15T08:00:00.000Z`, createdBy: BY,
  };
  const decs: [string, string, string, string, boolean, 'verbesserung' | 'aenderung' | 'ressource'][] = [
    ['rd-1', 'Lieferantenbewertung auf vierteljährlich umstellen', 'K. Vorlage (Einkauf)', `${y + 1}-03-31`, true, 'aenderung'],
    ['rd-2', 'Kompetenzmatrix für alle Produktionsteams einführen', 'D. Dummy (Personal)', `${y + 1}-06-30`, true, 'verbesserung'],
    ['rd-3', 'Zweite Person für Programmierung der Biegestationen ausbilden', 'M. Muster (Technik)', add(-30), false, 'ressource'],
  ];
  decs.forEach(([id, text, owner, due, done, kind]) => {
    measures.push({ id: `m-${id}`, title: text, owner, due, done, doneAt: done ? due : null, refType: 'review', refId: prev.id, phase: 'Review', createdAt: prev.createdAt });
    prev.decisions.push({ id, kind, text, owner, due, measureId: `m-${id}` });
  });
  let next: AppState = { ...s, risksSeeded: true, risks: [...risks, ...(s.risks ?? [])], measures: [...s.measures, ...measures], reviews: [...(s.reviews ?? [])] };
  const snap = collectReviewData(next, { from: prev.from, to: prev.to }, prev.to, prev.id);
  prev.snapshot = snap;
  prev.aiSummary = ruleSummary(snap);
  prev.hash = sha256(JSON.stringify({ nr: prev.nr, from: prev.from, to: prev.to, context: prev.context, aiSummary: prev.aiSummary, feedback: prev.feedback, decisions: prev.decisions, snapshot: snap }));
  next = { ...next, reviews: [prev, ...(next.reviews ?? [])] };
  return next;
}
