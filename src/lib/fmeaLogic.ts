// FMEA-Fachlogik: 7 Schritte, eigene Bewertungsskalen, versionierte Aufgabenpriorität, Prüfungen.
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

// ---------- Bewertungskataloge (eigene Formulierung, 1–10; firmenspezifisch anpassbar) ----------
// Die Skalen beschreiben in Alltagssprache, woran man eine Zahl festmacht. Sie gelten für alle Dokumente;
// die gespeicherten Zahlen (B/A/E) werden nie umgerechnet. Nur die Prioritätsregel ist versioniert (siehe unten).
export interface Crit { n: number; label: string; text: string }
export interface Catalog { b: Crit[]; a: Crit[]; e: Crit[] }

const E_CAT: Crit[] = [
  { n: 10, label: 'Blind', text: 'Es gibt keine Kontrolle, oder sie kann diesen Fehler gar nicht finden.' },
  { n: 9, label: 'Fast blind', text: 'Nur gelegentliche Stichproben; der Fehler wird sehr wahrscheinlich übersehen.' },
  { n: 8, label: 'Zufall', text: 'Erst später im Ablauf, nur durch Hinsehen oder Fühlen; hängt von der Aufmerksamkeit der Person ab.' },
  { n: 7, label: 'Schwach', text: 'Sichtkontrolle direkt am Arbeitsplatz; Methode ist noch wenig erprobt und hängt an der Person.' },
  { n: 6, label: 'Unsicher', text: 'Messende Prüfung, aber erst später im Ablauf; für diesen Fall noch nicht nachgewiesen, dass sie zuverlässig ist.' },
  { n: 5, label: 'Brauchbar', text: 'Messende Prüfung direkt am Arbeitsplatz; bei ähnlichen Teilen als zuverlässig belegt.' },
  { n: 4, label: 'Gut', text: 'Spätere automatische Prüfung findet das Teil und sortiert es aus; bewährt und gegen Fehlbedienung gesichert.' },
  { n: 3, label: 'Sehr gut', text: 'Prüfung direkt am Arbeitsplatz findet das Teil und sortiert es aus; bewährt und gegen Fehlbedienung gesichert.' },
  { n: 2, label: 'Fast sicher', text: 'Die Anlage stoppt oder gibt das Teil gar nicht erst weiter; bei gleichem Ablauf bereits bestätigt.' },
  { n: 1, label: 'Sicher', text: 'Ein fehlerhaftes Teil kann durch Vorrichtung oder Konstruktion gar nicht erst entstehen oder weitergegeben werden.' },
];

export const CATALOG: Record<FmeaType, Catalog> = {
  pfmea: {
    b: [
      { n: 10, label: 'Lebensgefahr', text: 'Schwere Verletzung oder Gesundheitsschaden bei Bediener oder Nutzer ist möglich – ohne dass es vorher jemand merkt.' },
      { n: 9, label: 'Gefahr / Rechtsverstoß', text: 'Verletzungs- oder Gesundheitsgefahr, aber mit Vorwarnung erkennbar – oder ein Verstoß gegen Gesetz, Vorschrift oder Zulassung.' },
      { n: 8, label: 'Lieferstopp', text: 'Die ganze Charge ist unbrauchbar oder die Lieferung steht; beim Kunden fällt die Hauptfunktion aus.' },
      { n: 7, label: 'Großer Schaden', text: 'Ein Teil der Charge ist Ausschuss oder muss aufwendig aussortiert werden, die Linie wird langsamer; Hauptfunktion nur eingeschränkt.' },
      { n: 6, label: 'Große Nacharbeit', text: 'Alle Teile müssen abseits der Linie nachgearbeitet werden; eine Komfortfunktion fällt beim Kunden aus.' },
      { n: 5, label: 'Nacharbeit', text: 'Ein Teil der Teile muss abseits der Linie nachgearbeitet werden; Komfortfunktion eingeschränkt.' },
      { n: 4, label: 'Deutlicher Mangel', text: 'Alle Teile müssen am Arbeitsplatz nachgebessert werden; Optik, Geräusch oder Haptik fallen den meisten Kunden auf.' },
      { n: 3, label: 'Spürbarer Mangel', text: 'Einzelne Teile müssen am Arbeitsplatz nachgebessert werden; der Mangel fällt manchen Kunden auf.' },
      { n: 2, label: 'Kleiner Mangel', text: 'Kleine Störung im Ablauf; der Mangel fällt nur bei genauem Hinsehen auf.' },
      { n: 1, label: 'Ohne Folgen', text: 'Weder im Werk noch beim Kunden ist eine Auswirkung zu bemerken.' },
    ],
    a: [
      { n: 10, label: 'Fast sicher', text: 'Neuer, nie erprobter Ablauf ohne jeden Schutz – oder der Fehler tritt im laufenden Betrieb ständig auf (bei fast jedem Teil).' },
      { n: 9, label: 'Sehr wahrscheinlich', text: 'Stark geänderte oder noch ungetestete Bedingungen ohne Erfahrung – oder ein chronisch häufiger Fehler im laufenden Betrieb (mehr als 50 Fälle im Jahr) trotz Schutzmaßnahmen.' },
      { n: 8, label: 'Regelmäßig', text: 'Der Fehler tritt regelmäßig auf; Arbeitsanweisungen fehlen oder werden nicht befolgt.' },
      { n: 7, label: 'Immer wieder', text: 'Beim Vorgängerprozess gab es immer wieder Probleme; der Schutz wirkt nur zum Teil.' },
      { n: 6, label: 'Ab und zu', text: 'Der Fehler tritt hin und wieder auf; Schutz ist vorhanden, wird aber nicht regelmäßig kontrolliert.' },
      { n: 5, label: 'Kommt vor', text: 'Aus ähnlichen Abläufen bekannt; eine Standardanweisung gilt.' },
      { n: 4, label: 'Selten', text: 'Nur vereinzelt bekannt; Wartungsplan und Fehlervermeidung (z. B. Poka-Yoke) sind teilweise umgesetzt.' },
      { n: 3, label: 'Sehr selten', text: 'Bewährter Ablauf mit Serienerfahrung; Schutz wirkt nachweislich (z. B. Poka-Yoke, SPC, Wartung).' },
      { n: 2, label: 'Praktisch nie', text: 'In der Serie noch nie beobachtet; Prozessfähigkeit nachgewiesen, Schutz wird laufend überwacht.' },
      { n: 1, label: 'Ausgeschlossen', text: 'Die Ursache kann technisch nicht auftreten (beseitigt oder gesperrt).' },
    ],
    e: E_CAT,
  },
  dfmea: {
    b: [
      { n: 10, label: 'Lebensgefahr', text: 'Der sichere Betrieb ist gefährdet; Nutzer oder Dritte können schwer verletzt werden.' },
      { n: 9, label: 'Rechtsverstoß', text: 'Das Produkt erfüllt eine gesetzliche oder behördliche Vorgabe nicht.' },
      { n: 8, label: 'Hauptfunktion weg', text: 'Eine Hauptfunktion, die über die Lebensdauer gebraucht wird, fällt ganz aus.' },
      { n: 7, label: 'Hauptfunktion schwach', text: 'Eine Hauptfunktion arbeitet nur noch eingeschränkt.' },
      { n: 6, label: 'Komfort weg', text: 'Eine Komfortfunktion fällt ganz aus.' },
      { n: 5, label: 'Komfort schwach', text: 'Eine Komfortfunktion arbeitet nur noch eingeschränkt.' },
      { n: 4, label: 'Deutlicher Mangel', text: 'Optik, Geräusch oder Haptik fallen den meisten Kunden negativ auf.' },
      { n: 3, label: 'Spürbarer Mangel', text: 'Optik, Geräusch oder Haptik fallen vielen Kunden negativ auf.' },
      { n: 2, label: 'Kleiner Mangel', text: 'Optik, Geräusch oder Haptik fallen nur wenigen Kunden auf.' },
      { n: 1, label: 'Ohne Folgen', text: 'Es ist keine Auswirkung zu bemerken.' },
    ],
    a: [
      { n: 10, label: 'Fast sicher', text: 'Neue Technik ohne Erfahrung und ohne Regelwerk (Häufigkeit nicht abschätzbar) – oder der Fehler tritt bei fast jedem Produkt im Feld auf.' },
      { n: 9, label: 'Sehr wahrscheinlich', text: 'Neue oder ungetestete Konstruktion ohne Erfahrung, Absicherung durch Regeln oder Tests fehlt weitgehend – oder ein chronisch häufiger Fehler im laufenden Betrieb (mehr als 50 Fälle im Jahr).' },
      { n: 8, label: 'Wahrscheinlich', text: 'Neue Konstruktion oder neuer Einsatz; vorhandene Regeln passen nur zum Teil.' },
      { n: 7, label: 'Häufiger', text: 'Gegenüber dem Vorgänger verändert; wenig durch Tests abgesichert.' },
      { n: 6, label: 'Bekannte Schwäche', text: 'Ähnlicher Einsatz mit bekannten Schwächen; Gegenmaßnahmen wirken nur zum Teil.' },
      { n: 5, label: 'Kommt vor', text: 'Vergleichbare Konstruktion; durch Erprobung abgesichert, aber wenig Erfahrung im Feld.' },
      { n: 4, label: 'Selten', text: 'Bewährte Konstruktion mit kleinen Änderungen; Regeln und Simulation wurden angewendet.' },
      { n: 3, label: 'Sehr selten', text: 'Bewährte Konstruktion mit Felderfahrung; Regelwerk und gute Praxis berücksichtigt.' },
      { n: 2, label: 'Praktisch nie', text: 'Nahezu gleiche, robuste Konstruktion mit langer Felderfahrung.' },
      { n: 1, label: 'Ausgeschlossen', text: 'Der Fehler kann durch die Konstruktion nicht entstehen.' },
    ],
    e: E_CAT,
  },
};

export const critText = (type: FmeaType, k: 'b' | 'a' | 'e', n: number) => CATALOG[type][k].find((c) => c.n === n);

// ---------- Aufgabenpriorität AP (H / M / L) ----------
// Die Regel ist versioniert, damit freigegebene Revisionen nie rückwirkend ihre Priorität ändern:
//  · Regel 1 (Altbestand): bisherige Stufentabelle, unverändert. Gilt für jedes Dokument ohne Vermerk.
//  · Regel 2 (Standard für neue FMEAs): eigene Summenregel, siehe RULE_V2_TEXT. Vermerk in doc.scope.ruleVersion (JSON, keine Migration).
export type AP = 'H' | 'M' | 'L';
export type RuleVersion = 1 | 2;
export const RULE_CURRENT: RuleVersion = 2;
export const RULE_NAME: Record<RuleVersion, string> = { 1: 'Bewertungsregel 1 (früher)', 2: 'Bewertungsregel 2 (aktuell)' };

const sBand = (s: number) => (s >= 9 ? 4 : s >= 7 ? 3 : s >= 5 ? 2 : s >= 2 ? 1 : 0);
const oBand = (o: number) => (o >= 8 ? 4 : o >= 6 ? 3 : o >= 4 ? 2 : o >= 2 ? 1 : 0);
const dBand = (d: number) => (d >= 7 ? 3 : d >= 5 ? 2 : d >= 2 ? 1 : 0);
// [S-Band][O-Band][D-Band]
const T: AP[][][] = [
  [['L', 'L', 'L', 'L'], ['L', 'L', 'L', 'L'], ['L', 'L', 'L', 'L'], ['L', 'L', 'L', 'L'], ['L', 'L', 'L', 'L']], // B 1
  [['L', 'L', 'L', 'L'], ['L', 'L', 'L', 'L'], ['L', 'L', 'L', 'L'], ['L', 'L', 'L', 'M'], ['L', 'L', 'M', 'M']], // B 2–4
  [['L', 'L', 'L', 'L'], ['L', 'L', 'M', 'M'], ['L', 'L', 'M', 'M'], ['L', 'M', 'M', 'M'], ['M', 'M', 'M', 'H']], // B 5–6
  [['L', 'L', 'L', 'L'], ['L', 'L', 'M', 'M'], ['L', 'M', 'M', 'M'], ['L', 'M', 'M', 'H'], ['M', 'H', 'H', 'H']], // B 7–8
  [['L', 'L', 'L', 'L'], ['L', 'L', 'M', 'M'], ['L', 'M', 'H', 'H'], ['M', 'H', 'H', 'H'], ['H', 'H', 'H', 'H']], // B 9–10
];
/** Regel 1 (Altbestand, eingefroren – nicht ändern) */
export const apOfV1 = (b: number, a: number, e: number): AP => T[sBand(b)][oBand(a)][dBand(e)];

/** Regel 2: Kennzahl 2·A + E (3–30; Fehlervermeidung zählt doppelt so stark wie Entdeckung). Ab dieser Kennzahl wird die Priorität je Bedeutung B = 1…10 „hoch“ bzw. „mittel“ (99 = nie). Mit steigendem B sinken die Schwellen. */
export const H_FROM: readonly number[] = [99, 99, 99, 99, 24, 21, 18, 15, 11, 9];
export const M_FROM: readonly number[] = [99, 25, 22, 20, 17, 15, 13, 11, 8, 6];
export const RULE_V2_TEXT = [
  'Die Priorität hängt an der Bedeutung B (wie schlimm ist die Folge) und an der Kennzahl 2·A + E: Fehlervermeidung zählt doppelt so stark wie Entdeckung, weil Aussortieren den Fehler nicht verhindert.',
  'Je schlimmer die Folge, desto kleiner darf die Kennzahl sein: Sicherheit und Gesetz (B 9–10) werden schon ab 2·A + E = 11 bzw. 9 „hoch“, bei B 1–4 gibt es nie „hoch“, bei B 1 immer „niedrig“.',
  'Ist die Ursache ausgeschlossen (A = 1), ist die Priorität immer „niedrig“; ein schlechterer B-, A- oder E-Wert macht sie nie besser. Chronische Fehler (A ≥ 9) verlangen ab B 2 immer eine Maßnahme.',
];
/** Regel 2 (Standard): Tabelle H_FROM / M_FROM, monoton in B, A und E */
export const apOfV2 = (b: number, a: number, e: number): AP => {
  if (a <= 1) return 'L';
  const i = Math.min(10, Math.max(1, Math.round(b))) - 1;
  const sum = 2 * a + e;
  return sum >= H_FROM[i] ? 'H' : sum >= M_FROM[i] ? 'M' : 'L';
};
/** Regelversion eines Dokuments: ohne Vermerk = Regel 1 (Altbestand) */
export const ruleOfDoc = (d?: { scope?: { ruleVersion?: number } } | null): RuleVersion => (d?.scope?.ruleVersion === 2 ? 2 : 1);
/** Fehlerketten mit der Regelversion ihres Dokuments versehen (für Listen über mehrere FMEAs) */
export function withRule<T extends { docId: string }>(rows: T[], docs: { id: string; scope?: { ruleVersion?: number } }[]): (T & { ruleVersion: RuleVersion })[] {
  const m = new Map(docs.map((d) => [d.id, ruleOfDoc(d)]));
  return rows.map((r) => ({ ...r, ruleVersion: m.get(r.docId) ?? 1 }));
}
type Scored = { b: number; a: number; e: number; ruleVersion?: RuleVersion };
export const apOf = (b: number, a: number, e: number, rule: RuleVersion = 1): AP => (rule === 2 ? apOfV2(b, a, e) : apOfV1(b, a, e));
export const AP_LABEL: Record<AP, string> = { H: 'Hoch', M: 'Mittel', L: 'Niedrig' };
export const AP_RULE: Record<AP, string> = {
  H: 'Höchste Priorität: Das Team MUSS eine Maßnahme zur Verbesserung von Auftreten und/oder Entdeckung festlegen – oder begründen, warum die bestehenden Maßnahmen angemessen sind.',
  M: 'Mittlere Priorität: Das Team SOLLTE eine Maßnahme festlegen oder begründen, warum die bestehenden Maßnahmen angemessen sind.',
  L: 'Niedrige Priorität: Das Team KANN Maßnahmen festlegen.',
};
export const AP_CLASS: Record<AP, string> = { H: 'bg-red-600 text-white', M: 'bg-amber-400 text-slate-900', L: 'bg-emerald-100 text-emerald-900' };

export const rowAp = (r: Scored) => apOf(r.b, r.a, r.e, r.ruleVersion ?? 1);
/** Führende Größe für Listen und Kennzahlen: Aufgabenpriorität „hoch“ (statt RPZ-Schwelle). */
export const isApHigh = (r: Scored) => rowAp(r) === 'H';
export const AP_RANK: Record<AP, number> = { H: 2, M: 1, L: 0 };
/** Sortierung absteigend: erst AP, bei gleicher AP das Produkt B×A×E (nur Tiebreaker, nicht angezeigt als Maßstab). */
export const byApDesc = (x: Scored, y: Scored) => AP_RANK[rowAp(y)] - AP_RANK[rowAp(x)] || y.b * y.a * y.e - x.b * x.a * x.e;
/** Kurztext für Verweise und Druck: „AP hoch (B9 A5 E6)“ – die RPZ steht bewusst nicht mehr im Vordergrund. */
export const apText = (r: Scored) => `AP ${AP_LABEL[rowAp(r)].toLowerCase()} (B${r.b} A${r.a} E${r.e})`;
export const rowAp2 = (r: Pick<FmeaRow, 'b2' | 'a2' | 'e2' | 'b'> & { ruleVersion?: RuleVersion }): AP | null => (r.b2 && r.a2 && r.e2 ? apOf(r.b2, r.a2, r.e2, r.ruleVersion ?? 1) : null);
/** Maßnahmenpflicht. Regel 1: AP = H oder B/A ≥ 9. Regel 2: AP = H oder chronischer Fehler (A ≥ 9) bei B ≥ 2. */
export const needsAction = (r: Scored) => rowAp(r) === 'H' || (r.ruleVersion === 2 ? r.a >= 9 && r.b >= 2 : r.b >= 9 || r.a >= 9);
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
  if (!reviewScore(doc).answered) out.push({ level: 'warn', step: 7, text: 'Review der Ergebnisdokumentation (Schritt 7) wurde noch nicht durchgeführt.' });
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
