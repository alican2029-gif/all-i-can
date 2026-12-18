// FMEA-Fachlogik nach AIAG-VDA (1. Ausgabe 2019): 7 Schritte, Bewertungskataloge, Aufgabenpriorität, Prüfungen.
import type { FmeaBlock, FmeaDoc, FmeaRow, FmeaType } from '../types';

export const STEP_LABEL = ['Betrachtungsumfang', 'Strukturanalyse', 'Funktionsanalyse', 'Fehleranalyse', 'Risikoanalyse', 'Optimierung', 'Dokumentation'] as const;

export const SCOPE_SOURCES = [
  'Gesetzliche & behördliche Anforderungen', 'Kundenspezifische Anforderungen', 'Pflichtenheft / Spezifikation', 'Zeichnung / Stückliste',
  'Prozessflussdiagramm', 'Frühere FMEAs ähnlicher Produkte', 'Gefahrenanalysen / Risikobeurteilungen', 'Qualitätshistorie (Reklamationen, Ausschuss, 8D)',
  'Ergonomie- und Arbeitsschutzfaktoren', 'QFD / Kundenwünsche',
];

export const STRUCT_KINDS: Record<FmeaType, string[]> = {
  pfmea: ['Prozess (Prozesselement)', 'Prozessschritt', 'Ursachenelement (4M)'],
  dfmea: ['System', 'Subsystem / Baugruppe', 'Komponente / Bauteil'],
};
export const CAUSE_ELEMENTS = ['Mensch', 'Maschine', 'Material', 'Mitwelt', 'Methode', 'Messung'] as const;

// ---------- Bewertungskataloge (gekürzt, firmenspezifisch anpassbar) ----------
export interface Crit { n: number; label: string; text: string }
export interface Catalog { b: Crit[]; a: Crit[]; e: Crit[] }

const E_CAT: Crit[] = [
  { n: 10, label: 'Absolut unsicher', text: 'Fehler/Ursache wird nicht entdeckt oder es gibt kein Prüf-/Testverfahren.' },
  { n: 9, label: 'Sehr unsicher', text: 'Entdeckung nicht einfach; zufällige Audits (< 100 %), unwahrscheinlich, dass der Fehler entdeckt wird.' },
  { n: 8, label: 'Unsicher', text: 'Nachgelagerte visuelle/tastbare Prüfung; Verfahren unsicher oder nicht bewährt; verlässt sich auf menschliche Verifikation.' },
  { n: 7, label: 'Sehr gering', text: 'Visuelle/tastbare Entdeckung in der Station; geringe Erfahrung mit dem Verfahren; verlässt sich auf menschliche Verifikation.' },
  { n: 6, label: 'Gering', text: 'Messende Prüfung nachgelagert; Fähigkeit noch nicht bewährt für diese Anwendung.' },
  { n: 5, label: 'Mäßig', text: 'Messende Prüfung/Messung in der Station; Fähigkeit für vergleichbare Produkte nachgewiesen.' },
  { n: 4, label: 'Mäßig hoch', text: 'Nachgelagerte Prüfung entdeckt fehlerhafte Produkte und lenkt sie aus; bewährt; Fehlhandlungssicherheit durchgeführt.' },
  { n: 3, label: 'Hoch', text: 'Prüfung in der Station entdeckt Fehler und lenkt aus; bewährt; Fehlhandlungssicherheit durchgeführt.' },
  { n: 2, label: 'Sehr hoch', text: 'Entdeckung verhindert die Produktion fehlerhafter Produkte in der Station; Verfahren bei identischen Prozessen bestätigt.' },
  { n: 1, label: 'Fast sicher', text: 'Fehlerhafte Produkte können physikalisch nicht produziert werden (Auslegung/Vorrichtung); Fehlhandlungssicherheit nachgewiesen.' },
];

export const CATALOG: Record<FmeaType, Catalog> = {
  pfmea: {
    b: [
      { n: 10, label: 'Sehr hoch', text: 'Gesundheits-/Sicherheitsrisiko für Bediener oder Endnutzer (ohne Vorwarnung).' },
      { n: 9, label: 'Sehr hoch', text: 'Gesundheits-/Sicherheitsrisiko mit Vorwarnung oder Nichteinhaltung gesetzlicher/behördlicher Vorgaben.' },
      { n: 8, label: 'Hoch', text: 'Gesamte Produktion verschrottet oder Lieferstopp; beim Endnutzer Verlust der Hauptfunktion.' },
      { n: 7, label: 'Hoch', text: 'Teil der Produktion verschrottet, Sortierung / Verlangsamung der Linie; Hauptfunktion eingeschränkt.' },
      { n: 6, label: 'Mittel', text: '100 % Nacharbeit außerhalb der Linie; Verlust einer Komfortfunktion.' },
      { n: 5, label: 'Mittel', text: 'Teil der Produktion Nacharbeit außerhalb der Linie; Komfortfunktion eingeschränkt.' },
      { n: 4, label: 'Mittel', text: '100 % Nacharbeit in der Station; Qualität deutlich wahrnehmbar (Erscheinungsbild, Geräusch, Haptik).' },
      { n: 3, label: 'Niedrig', text: 'Teil der Produktion Nacharbeit in der Station; Qualität mäßig wahrnehmbar.' },
      { n: 2, label: 'Niedrig', text: 'Geringfügige Unannehmlichkeit bei Prozess/Arbeitsgang; Qualität geringfügig wahrnehmbar.' },
      { n: 1, label: 'Sehr niedrig', text: 'Keine erkennbare Auswirkung.' },
    ],
    a: [
      { n: 10, label: 'Extrem hoch', text: 'Neuer Prozess ohne Erfahrung; keine Vermeidungsmaßnahme, Auftreten nicht vorhersehbar.' },
      { n: 9, label: 'Sehr hoch', text: 'Vermeidungsmaßnahmen kaum wirksam; erste Anwendung unter geänderten Bedingungen.' },
      { n: 8, label: 'Sehr hoch', text: 'Fehlerursache tritt häufig auf; Standards/Arbeitsanweisungen fehlen oder werden nicht eingehalten.' },
      { n: 7, label: 'Hoch', text: 'Ähnlicher Prozess mit Problemen; Vermeidung nur teilweise wirksam.' },
      { n: 6, label: 'Hoch', text: 'Gelegentliches Auftreten; Vermeidungsmaßnahmen vorhanden, aber nicht systematisch geprüft.' },
      { n: 5, label: 'Mäßig', text: 'Gelegentlich aus vergleichbaren Prozessen bekannt; Standardanweisungen vorhanden.' },
      { n: 4, label: 'Mäßig', text: 'Vereinzelt aus vergleichbaren Prozessen; vorbeugende Instandhaltung, Poka-Yoke teilweise umgesetzt.' },
      { n: 3, label: 'Niedrig', text: 'Bewährter Prozess mit Serienerfahrung; wirksame Vermeidung (Poka-Yoke, SPC, Wartung).' },
      { n: 2, label: 'Sehr niedrig', text: 'Bewährter Prozess; Fähigkeit nachgewiesen; Vermeidung robust und überwacht.' },
      { n: 1, label: 'Äußerst niedrig', text: 'Ursache kann nicht auftreten (durch Vermeidung beseitigt) oder Fehler in Serie ausgeschlossen.' },
    ],
    e: E_CAT,
  },
  dfmea: {
    b: [
      { n: 10, label: 'Sehr hoch', text: 'Auswirkung auf den sicheren Betrieb, Gesundheit von Nutzern oder Dritten.' },
      { n: 9, label: 'Sehr hoch', text: 'Nichteinhaltung von gesetzlichen und behördlichen Vorgaben.' },
      { n: 8, label: 'Hoch', text: 'Verlust einer Hauptfunktion, die für den normalen Betrieb über die vorgesehene Lebensdauer notwendig ist.' },
      { n: 7, label: 'Hoch', text: 'Herabsetzung (Einschränkung) einer Hauptfunktion.' },
      { n: 6, label: 'Mittel', text: 'Verlust einer Komfortfunktion.' },
      { n: 5, label: 'Mittel', text: 'Herabsetzung einer Komfortfunktion.' },
      { n: 4, label: 'Mittel', text: 'Wahrnehmbare Qualität (Erscheinungsbild, Geräusch, Haptik) durch die meisten Kunden beeinträchtigt.' },
      { n: 3, label: 'Niedrig', text: 'Wahrnehmbare Qualität durch viele Kunden beeinträchtigt.' },
      { n: 2, label: 'Niedrig', text: 'Wahrnehmbare Qualität durch einige Kunden beeinträchtigt.' },
      { n: 1, label: 'Sehr niedrig', text: 'Keine wahrnehmbare Auswirkung.' },
    ],
    a: [
      { n: 10, label: 'Extrem hoch', text: 'Erstmalige Anwendung neuer Technologie ohne Erfahrung; keine Standards; Auftreten nicht bestimmbar.' },
      { n: 9, label: 'Sehr hoch', text: 'Neues Design, keine Erfahrung; Standards unzureichend; Vermeidung nicht nachgewiesen.' },
      { n: 8, label: 'Sehr hoch', text: 'Neues Design/neue Anwendung; Standards nur teilweise anwendbar.' },
      { n: 7, label: 'Hoch', text: 'Design mit Änderungen gegenüber Vorgänger; geringe Absicherung durch Tests.' },
      { n: 6, label: 'Hoch', text: 'Ähnliche Anwendung mit bekannten Schwächen; Vermeidung teilweise wirksam.' },
      { n: 5, label: 'Mäßig', text: 'Vergleichbares Design; Absicherung durch Erprobung, aber begrenzte Felderfahrung.' },
      { n: 4, label: 'Mäßig', text: 'Bewährtes Design mit kleinen Änderungen; Standards und Simulation angewandt.' },
      { n: 3, label: 'Niedrig', text: 'Bewährtes Design mit Felderfahrung; Standards und Best Practices berücksichtigt.' },
      { n: 2, label: 'Sehr niedrig', text: 'Nahezu identisches, robustes Design mit langer Felderfahrung.' },
      { n: 1, label: 'Äußerst niedrig', text: 'Fehler durch Vermeidungsmaßnahmen und fehlerfreie Serienfertigung in der Vergangenheit praktisch ausgeschlossen.' },
    ],
    e: E_CAT,
  },
};

export const critText = (type: FmeaType, k: 'b' | 'a' | 'e', n: number) => CATALOG[type][k].find((c) => c.n === n);

// ---------- Aufgabenpriorität AP (H / M / L) ----------
// Vereinfachte, monotone Abbildung der AIAG-VDA-Logik. Sie bildet die in der Schulung gezeigten Kernregeln ab
// (z. B. B 9–10 mit A 6–10 → H; B 1 → L; A 1 → L). Die vollständige Originaltabelle ist lizenzpflichtig und kann hinterlegt werden.
export type AP = 'H' | 'M' | 'L';
const sBand = (s: number) => (s >= 9 ? 4 : s >= 7 ? 3 : s >= 5 ? 2 : s >= 2 ? 1 : 0);
const oBand = (o: number) => (o >= 8 ? 4 : o >= 6 ? 3 : o >= 4 ? 2 : o >= 2 ? 1 : 0);
const dBand = (d: number) => (d >= 7 ? 3 : d >= 5 ? 2 : d >= 2 ? 1 : 0);
// [S-Band][O-Band][D-Band]
const T: AP[][][] = [
  [['L', 'L', 'L', 'L'], ['L', 'L', 'L', 'L'], ['L', 'L', 'L', 'L'], ['L', 'L', 'L', 'L'], ['L', 'L', 'L', 'L']], // S 1
  [['L', 'L', 'L', 'L'], ['L', 'L', 'L', 'L'], ['L', 'L', 'L', 'L'], ['L', 'L', 'L', 'M'], ['L', 'L', 'M', 'M']], // S 2–4
  [['L', 'L', 'L', 'L'], ['L', 'L', 'M', 'M'], ['L', 'L', 'M', 'M'], ['L', 'M', 'M', 'M'], ['M', 'M', 'M', 'H']], // S 5–6
  [['L', 'L', 'L', 'L'], ['L', 'L', 'M', 'M'], ['L', 'M', 'M', 'M'], ['L', 'M', 'M', 'H'], ['M', 'H', 'H', 'H']], // S 7–8
  [['L', 'L', 'L', 'L'], ['L', 'L', 'M', 'M'], ['L', 'M', 'H', 'H'], ['M', 'H', 'H', 'H'], ['H', 'H', 'H', 'H']], // S 9–10
];
export const apOf = (b: number, a: number, e: number): AP => T[sBand(b)][oBand(a)][dBand(e)];
export const AP_LABEL: Record<AP, string> = { H: 'Hoch', M: 'Mittel', L: 'Niedrig' };
export const AP_RULE: Record<AP, string> = {
  H: 'Höchste Priorität: Das Team MUSS eine Maßnahme zur Verbesserung von Auftreten und/oder Entdeckung festlegen – oder begründen, warum die bestehenden Maßnahmen angemessen sind.',
  M: 'Mittlere Priorität: Das Team SOLLTE eine Maßnahme festlegen oder begründen, warum die bestehenden Maßnahmen angemessen sind.',
  L: 'Niedrige Priorität: Das Team KANN Maßnahmen festlegen.',
};
export const AP_CLASS: Record<AP, string> = { H: 'bg-red-600 text-white', M: 'bg-amber-400 text-slate-900', L: 'bg-emerald-100 text-emerald-900' };

export const rowAp = (r: Pick<FmeaRow, 'b' | 'a' | 'e'>) => apOf(r.b, r.a, r.e);
/** Führende Größe für Listen und Kennzahlen: Aufgabenpriorität „hoch“ (statt RPZ-Schwelle). */
export const isApHigh = (r: Pick<FmeaRow, 'b' | 'a' | 'e'>) => rowAp(r) === 'H';
const AP_RANK: Record<AP, number> = { H: 2, M: 1, L: 0 };
/** Sortierung absteigend: erst AP, bei gleicher AP das Produkt B×A×E (nur Tiebreaker, nicht angezeigt als Maßstab). */
export const byApDesc = (x: Pick<FmeaRow, 'b' | 'a' | 'e'>, y: Pick<FmeaRow, 'b' | 'a' | 'e'>) => AP_RANK[rowAp(y)] - AP_RANK[rowAp(x)] || y.b * y.a * y.e - x.b * x.a * x.e;
/** Kurztext für Verweise und Druck: „AP hoch (B9 A5 E6)“ – die RPZ steht bewusst nicht mehr im Vordergrund. */
export const apText = (r: Pick<FmeaRow, 'b' | 'a' | 'e'>) => `AP ${AP_LABEL[rowAp(r)].toLowerCase()} (B${r.b} A${r.a} E${r.e})`;
export const rowAp2 = (r: Pick<FmeaRow, 'b2' | 'a2' | 'e2' | 'b'>): AP | null => (r.b2 && r.a2 && r.e2 ? apOf(r.b2, r.a2, r.e2) : null);
/** Maßnahmenpflicht: AP = H oder Bedeutung/Auftreten ≥ 9 (Schulung: „immer Maßnahmen planen“) */
export const needsAction = (r: Pick<FmeaRow, 'b' | 'a' | 'e'>) => rowAp(r) === 'H' || r.b >= 9 || r.a >= 9;
export const hasMeasure = (r: Pick<FmeaRow, 'measure' | 'owner' | 'due'>) => !!(r.measure.trim() && r.owner.trim() && r.due);

export const BAD_WORDS = ['defekt', 'kaputt', 'nicht ok', 'nicht in ordnung', 'bedienerausfall', 'nichterfüllung', 'fehlerhaft', 'schlecht'];
export const badWord = (s: string) => BAD_WORDS.find((w) => s.toLowerCase().includes(w));

// ---------- Review (6-Schritte-Prozess, Schulung) ----------
export const REVIEW_ITEMS: { key: string; step: number; q: string }[] = [
  { key: '1.1', step: 1, q: 'Teamzusammensetzung: interdisziplinäres Team, qualifizierter Moderator, Review der Ergebnisse mit dem Management?' },
  { key: '1.2', step: 1, q: 'Zeitplanung: FMEA wurde rechtzeitig vor Einführung von Produkt/Prozess durchgeführt?' },
  { key: '1.3', step: 1, q: 'Zweck und Absicht der FMEA sind im Team verstanden (Schulung zum 7-Schritte-Vorgehen)?' },
  { key: '2.1', step: 2, q: 'Prozessschritte sind identifiziert (Strukturbaum / Prozessflussdiagramm)?' },
  { key: '2.2', step: 2, q: 'Schnittstellen und Ursachenelemente (4M) sind vollständig und in Übereinstimmung mit dem Design?' },
  { key: '3.1', step: 3, q: 'Funktionen sind verständlich beschrieben (Substantiv + Verb) und Anforderungen messbar?' },
  { key: '3.2', step: 3, q: 'Funktionen sind hierarchisch verknüpft (Prozess → Schritt → Ursachenelement)?' },
  { key: '4.1', step: 4, q: 'Fehlerketten sind vollständig (Folge – Art – Ursache) inkl. Folgen für eigenes Werk, Kunde und Endnutzer?' },
  { key: '4.2', step: 4, q: 'Ursachen sind konkret beschrieben (keine Platzhalter wie „defekt“, „kaputt“, „nicht OK“)?' },
  { key: '5.1', step: 5, q: 'Vermeidungs- und Entdeckungsmaßnahmen sind konkret beschrieben (mit Verweis auf Prüfpläne/Anweisungen)?' },
  { key: '5.2', step: 5, q: 'Bewertungen B/A/E sind anhand der Kataloge nachvollziehbar; Aufgabenpriorität wurde abgeleitet?' },
  { key: '6.1', step: 6, q: 'Maßnahmen sind konkret, messbar und umsetzbar – mit Verantwortlichem und Termin?' },
  { key: '6.2', step: 6, q: 'Wirksamkeit ist bestätigt, Risiken neu bewertet; Ursprungsbewertung blieb unverändert?' },
  { key: '7.1', step: 7, q: 'Ergebnisdokumentation (Kurzfassung, Schlussfolgerung, Restrisiko) liegt vor und wurde kommuniziert?' },
];
export const REVIEW_SCALE = ['0 – nicht erfüllt', '1 – rudimentär', '2 – teilweise', '3 – meistens erfüllt', '4 – erfüllt', '5 – fortgeschritten'];
export const RETRO_QUESTIONS = [
  'Ist die Fehleranalyse realistisch und vollständig?', 'Sind die Fehlerfolgen richtig eingeschätzt?', 'Ist die Ursachenanalyse erschöpfend?',
  'Sind die Entdeckungs-Chancen realistisch eingeschätzt?', 'Sind die Verbesserungsmaßnahmen durchführbar, notwendig und effizient?',
  'Ist die Risiko-Reduktion klar erkennbar?', 'Ist das Restrisiko vertretbar?', 'Sind die Verbesserungen für die Organisation relevant?',
];
export function reviewScore(doc: FmeaDoc) {
  const done = REVIEW_ITEMS.filter((i) => doc.review[i.key]);
  const sum = done.reduce((s, i) => s + doc.review[i.key].score, 0);
  const pct = Math.round((sum / (REVIEW_ITEMS.length * 5)) * 100);
  return { answered: done.length, total: REVIEW_ITEMS.length, pct, label: pct >= 80 ? 'Fortgeschritten' : pct >= 50 ? 'Meistens erfüllt' : 'Nachbesserung nötig' };
}

// ---------- Prüfung & Fortschritt ----------
export interface Check { level: 'block' | 'warn'; step: number; text: string }
export function checks(doc: FmeaDoc, rows: FmeaRow[]): Check[] {
  const out: Check[] = [];
  const mods = doc.team.filter((m) => m.role === 'moderator').length;
  if (!doc.team.some((m) => m.role === 'projektleiter')) out.push({ level: 'block', step: 1, text: 'Kein Projektleiter im Team benannt.' });
  if (!mods) out.push({ level: 'block', step: 1, text: 'Kein Moderator im Team benannt.' });
  if (doc.team.length < 2) out.push({ level: 'block', step: 1, text: 'Ein FMEA-Team braucht mindestens 2 Personen (interdisziplinär).' });
  if (doc.team.length > 8) out.push({ level: 'warn', step: 1, text: `Team hat ${doc.team.length} Personen – empfohlen sind höchstens 8.` });
  if (!doc.scope.goal.trim()) out.push({ level: 'block', step: 1, text: 'Ziel / Betrachtungsumfang ist nicht beschrieben.' });
  if (doc.nodes.length < 2) out.push({ level: 'block', step: 2, text: 'Strukturanalyse: mindestens zwei Strukturelemente anlegen.' });
  const funcNodes = new Set(doc.functions.map((f) => f.nodeId));
  const noFn = doc.nodes.filter((n) => !funcNodes.has(n.id));
  if (noFn.length) out.push({ level: 'warn', step: 3, text: `${noFn.length} Strukturelement(e) ohne Funktion: ${noFn.slice(0, 3).map((n) => n.name).join(', ')}${noFn.length > 3 ? ' …' : ''}` });
  if (!rows.length) out.push({ level: 'block', step: 4, text: 'Keine Fehlerketten erfasst.' });
  rows.forEach((r) => {
    const t = `${r.nr}`;
    if (!(r.failureMode ?? '').trim()) out.push({ level: 'block', step: 4, text: `${t}: Fehlerart fehlt.` });
    if (!(r.effect ?? '').trim()) out.push({ level: 'block', step: 4, text: `${t}: Fehlerfolge fehlt.` });
    if (!r.cause.trim()) out.push({ level: 'block', step: 4, text: `${t}: Fehlerursache fehlt.` });
    else { const w = badWord(r.cause); if (w) out.push({ level: 'warn', step: 4, text: `${t}: Ursache enthält „${w}“ – bitte konkreter beschreiben.` }); }
    if (!r.controls.trim()) out.push({ level: 'block', step: 5, text: `${t}: Entdeckungsmaßnahme fehlt.` });
    if (!(r.prevention ?? '').trim()) out.push({ level: 'warn', step: 5, text: `${t}: Vermeidungsmaßnahme fehlt.` });
    if (needsAction(r) && !hasMeasure(r) && !(r.justification ?? '').trim()) out.push({ level: 'block', step: 6, text: `${t}: Priorität ${rowAp(r) === 'H' ? 'HOCH' : 'B/A ≥ 9'} – Maßnahme (mit Verantwortlichem + Termin) oder Begründung erforderlich.` });
    if (hasMeasure(r) && (r.actionStatus ?? 'offen') === 'abgeschlossen' && !(r.evidence ?? '').trim()) out.push({ level: 'warn', step: 6, text: `${t}: Maßnahme abgeschlossen, aber kein Wirksamkeitsnachweis.` });
    if (hasMeasure(r) && (r.actionStatus ?? 'offen') === 'abgeschlossen' && !rowAp2(r)) out.push({ level: 'warn', step: 6, text: `${t}: Maßnahme abgeschlossen, aber keine Neubewertung (B/A/E).` });
  });
  if (!doc.conclusion.trim()) out.push({ level: 'block', step: 7, text: 'Schlussfolgerung / Restrisiko-Bewertung fehlt (Schritt 7).' });
  if (!reviewScore(doc).answered) out.push({ level: 'warn', step: 7, text: 'Review (6-Schritte-Prozess) wurde noch nicht durchgeführt.' });
  return out;
}

export function stepProgress(doc: FmeaDoc, rows: FmeaRow[]): number[] {
  const c = (n: number, d: number) => Math.round((Math.min(n, d) / d) * 100);
  const s1 = c([doc.scope.goal.trim(), doc.scope.inScope.trim(), doc.team.some((m) => m.role === 'moderator') ? 'x' : '', doc.team.some((m) => m.role === 'projektleiter') ? 'x' : '', doc.team.length > 1 ? 'x' : ''].filter(Boolean).length, 5);
  const s2 = c(doc.nodes.length, 4);
  const fnNodes = new Set(doc.functions.map((f) => f.nodeId));
  const s3 = doc.nodes.length ? c(doc.nodes.filter((n) => fnNodes.has(n.id)).length, doc.nodes.length) : 0;
  const s4 = rows.length ? c(rows.filter((r) => (r.failureMode ?? '').trim() && r.effect.trim() && r.cause.trim()).length, rows.length) : 0;
  const s5 = rows.length ? c(rows.filter((r) => r.controls.trim() && (r.prevention ?? '').trim()).length, rows.length) : 0;
  const act = rows.filter(needsAction);
  const s6 = rows.length ? (act.length ? c(act.filter((r) => hasMeasure(r) || (r.justification ?? '').trim()).length, act.length) : 100) : 0;
  const s7 = c([doc.summary.trim(), doc.conclusion.trim(), reviewScore(doc).answered ? 'x' : '', doc.versions.length ? 'x' : ''].filter(Boolean).length, 4);
  return [s1, s2, s3, s4, s5, s6, s7];
}

export const versionLabel = (rev: number) => `V${rev}.0`;

// ---------- Bausteinbibliothek (Seed) ----------
const ch = (fn: number, failureMode: string, effectOwn: string, effectCustomer: string, effectUser: string, cause: string, causeElement: string, prevention: string, controls: string, b: number, a: number, e: number) =>
  ({ fn, failureMode, effectOwn, effectCustomer, effectUser, cause, causeElement, prevention, controls, b, a, e });

export const SEED_BLOCKS: Omit<FmeaBlock, 'id' | 'uses'>[] = [
  {
    name: 'Stanzen / Lochen', category: 'Umformen', type: 'pfmea', nodeKind: 'Prozessschritt', description: 'Standardbaustein für Stanzprozesse mit Werkzeugverschleiß und Lochbild-Toleranzen.',
    functions: [{ text: 'Lochbild stanzen', requirement: 'Lochabstand ±0,2 mm, gratfrei (Grat ≤ 0,1 mm)' }],
    chains: [
      ch(0, 'Lochbild außerhalb Toleranz', 'Ausschuss des Loses, Sortieraufwand', 'Montage beim Kunden nicht möglich', 'Bauteil lässt sich nicht montieren', 'Verschleiß der Führungsleiste, Hubzahl nicht überwacht', 'Maschine', 'Wartungsplan Stanzwerkzeug nach Hubzahl', 'Erstteilfreigabe, Stichprobe alle 2 h mit Lehre', 8, 5, 4),
      ch(0, 'Grat an der Schnittkante', 'Nacharbeit (Entgraten)', 'Verletzungsgefahr bei Montage', 'Schnittverletzung beim Bedienen', 'Schneidkante stumpf, Schneidspalt falsch eingestellt', 'Maschine', 'Schleifintervall Schneidwerkzeug', 'Sichtprüfung mit Grenzmuster, Stichprobe', 6, 4, 5),
    ],
  },
  {
    name: 'Schrauben mit Drehmoment', category: 'Montage', type: 'pfmea', nodeKind: 'Prozessschritt', description: 'Schraubverbindungen mit Anzugsdrehmoment – Schrauber, Bediener, Schraubenqualität.',
    functions: [{ text: 'Schraube mit Soll-Drehmoment anziehen', requirement: 'Anzugsdrehmoment 8 Nm ±10 %, Schraube vollständig eingedreht' }],
    chains: [
      ch(0, 'Drehmoment zu niedrig', 'Nacharbeit / 100 %-Nachprüfung', 'Verbindung lockert sich im Feld', 'Bauteil löst sich, Funktionsausfall', 'Schrauber nicht kalibriert, falsches Programm gewählt', 'Maschine', 'Programmauswahl über Barcode, Kalibrierplan', 'Drehmoment- und Drehwinkelüberwachung am Schrauber (100 %)', 8, 3, 3),
      ch(0, 'Schraube fehlt', 'Nacharbeit am Bandende', 'Montagefehler beim Kunden', 'Lose Teile, Geräusch', 'Bediener vergisst Schraube, Zähleinrichtung fehlt', 'Mensch', 'Schraubenzählung (Poka-Yoke)', 'Anzahl-Überwachung am Schrauber, EOL-Sichtprüfung', 7, 4, 4),
    ],
  },
  {
    name: 'Pulverbeschichten / Einbrennen', category: 'Oberfläche', type: 'pfmea', nodeKind: 'Prozessschritt', description: 'Beschichtungsprozess mit Ofenprofil, Vorbehandlung und Schichtdicke.',
    functions: [{ text: 'Pulverlack einbrennen', requirement: 'Objekttemperatur 180 °C ±5 °C für 12 min, Schichtdicke 60–80 µm' }],
    chains: [
      ch(0, 'Blasen / Kocher in der Beschichtung', 'Nacharbeit, Ausschuss', 'Reklamation Oberfläche', 'Sichtbarer Oberflächenfehler', 'Verweilzeit im Ofen bei geänderter Taktzeit zu kurz', 'Methode', 'Ofenprofil nach jeder Taktzeitänderung messen', 'Ofenprofilmessung quartalsweise, Sichtprüfung', 7, 6, 5),
      ch(0, 'Schichtdicke außerhalb Toleranz', 'Nacharbeit', 'Passungsprobleme bei Montage', 'Klemmen / Optikabweichung', 'Pistolenparameter driften, Verschmutzung der Elektroden', 'Maschine', 'Reinigungsplan Pistolen', 'Schichtdickenmessung 3×/Schicht', 5, 4, 4),
    ],
  },
  {
    name: 'Wareneingangsprüfung', category: 'Prüfung', type: 'pfmea', nodeKind: 'Prozessschritt', description: 'Eingangskontrolle für Coils, Profile und Zukaufteile.',
    functions: [{ text: 'Lieferung auf Konformität prüfen', requirement: 'Materialgüte laut Bestellung, Prüfzeugnis 3.1 vorhanden' }],
    chains: [
      ch(0, 'Falsche Materialgüte wird freigegeben', 'Ausschuss ganzer Chargen', 'Reklamation, Rückruf möglich', 'Festigkeitsverlust, Sicherheitsrisiko', 'Verwechslung bei Lieferung, Zeugnis nicht mit Charge abgeglichen', 'Methode', 'Chargenkennzeichnung und Wareneingangs-Checkliste', 'Abnahmeprüfzeugnis 3.1 geprüft, Härte-Stichprobe', 9, 2, 3),
    ],
  },
  {
    name: 'Endkontrolle / Maßprüfung', category: 'Prüfung', type: 'pfmea', nodeKind: 'Prozessschritt', description: 'Abschlussprüfung mit Messmitteln und Prüfplan.',
    functions: [{ text: 'Maße gemäß Prüfplan prüfen', requirement: 'Alle Prüfmerkmale laut Prüfplan, Messmittel kalibriert' }],
    chains: [
      ch(0, 'Fehlerhaftes Teil wird als i.O. freigegeben', 'Rückruf der Charge', 'Reklamation, Montage nicht möglich', 'Funktionsstörung', 'Messmittel nicht kalibriert oder falsch eingestellt', 'Messung', 'Kalibrierplan, Messmittelüberwachung', 'Messsystemanalyse (MSA), Referenzteil-Prüfung zu Schichtbeginn', 8, 3, 3),
    ],
  },
  {
    name: 'Verpacken & Versand', category: 'Logistik', type: 'pfmea', nodeKind: 'Prozessschritt', description: 'Verpackungsanweisung, Schutz gegen Transportschäden.',
    functions: [{ text: 'Ware transportsicher verpacken', requirement: 'Verpackung nach Verpackungsanweisung, Schutzfolie und Zwischenlagen vollständig' }],
    chains: [
      ch(0, 'Transportschaden (Kratzer, Dellen)', 'Nacharbeit / Neuteil', 'Reklamation Optik', 'Beschädigtes Produkt', 'Zwischenlagen oder Schutzfolie fehlen in der Verpackungsanweisung', 'Methode', 'Verpackungsanweisung mit Bildern', 'Stichprobe Verpackung vor Verladung', 6, 5, 4),
    ],
  },
  {
    name: 'Antriebseinheit (Design)', category: 'Design', type: 'dfmea', nodeKind: 'Komponente / Bauteil', description: 'Baustein für die Design-FMEA einer elektromechanischen Antriebseinheit.',
    functions: [{ text: 'Drehmoment auf Welle übertragen', requirement: 'Nennmoment 20 Nm, Lebensdauer 15 000 Zyklen' }],
    chains: [
      ch(0, 'Kein Drehmoment an der Welle', 'Funktionsprüfung am Bandende nicht bestanden', 'Reklamation Antrieb', 'Funktion fällt aus', 'Wellensicherung falsch dimensioniert (Toleranzkette)', 'Material', 'Toleranzberechnung, Design-Standard Wellenverbindung', 'Dauerlauftest 15 000 Zyklen, Funktionsprüfung', 8, 3, 3),
    ],
  },
];
