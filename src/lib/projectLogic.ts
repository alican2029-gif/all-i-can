// Projektlogik: Phasen-Gate-Modell (A/B), Gate-Prüfungen (Poka-Yoke), Projektgesundheit, Gantt-Berechnung,
// Benchmark-Auswertung und regelbasierte KI-Vorschläge (Kriterien, Lastenheft, Nachweise, Plan, Patentrecherche).
import type { AppState, ProjClass, ProjCriterion, ProjMilestone, ProjReq, ProjTask, ProjType, Project, SotaKind, Status } from '../types';
import { isApHigh, withRule } from './fmeaLogic';
import { addDays, todayISO } from './util';

export const PHASES: Record<ProjClass, { name: string; short: string; goal: string }[]> = {
  A: [
    { name: 'Projektauftrag', short: 'Auftrag', goal: 'Ziel, Umfang, Team, Budget und Termine sind festgelegt und vom Sponsor beauftragt.' },
    { name: 'Analyse', short: 'Analyse', goal: 'Benchmark, Stand der Technik und Patentrecherche sind durchgeführt und bewertet.' },
    { name: 'Lastenheft', short: 'Lastenheft', goal: 'Alle Anforderungen (WAS & WOFÜR) sind messbar beschrieben und freigegeben.' },
    { name: 'Konzept & Planung', short: 'Konzept', goal: 'Pflichtenheft (WIE & WOMIT), FMEA und Projektplan mit Meilensteinen stehen.' },
    { name: 'Umsetzung & Verifizierung', short: 'Umsetzung', goal: 'Arbeitspakete erledigt, jede Anforderung nachgewiesen.' },
    { name: 'Abschluss', short: 'Abschluss', goal: 'Übergabe in Serie/Betrieb, Lessons Learned dokumentiert.' },
  ],
  B: [
    { name: 'Projektauftrag', short: 'Auftrag', goal: 'Ziel, Team und Termin sind klar.' },
    { name: 'Aktionsplan', short: 'Plan', goal: 'Maßnahmen mit Verantwortlichen, Terminen und Meilensteinen festgelegt.' },
    { name: 'Umsetzung', short: 'Umsetzung', goal: 'Alle Maßnahmen erledigt, Ziel erreicht.' },
    { name: 'Abschluss', short: 'Abschluss', goal: 'Ergebnis bewertet, Lessons Learned festgehalten.' },
  ],
};
export const lastPhase = (p: Pick<Project, 'cls'>) => PHASES[p.cls].length - 1;

export interface Check { label: string; ok: boolean }
/** Gate-Prüfung: was muss erfüllt sein, um die aktuelle Phase zu verlassen? */
export function gateChecks(p: Project, s: AppState): Check[] {
  const ms = (n: number) => p.milestones.length >= n;
  const tasksOk = p.tasks.length > 0 && p.tasks.every((t) => t.owner.trim() && t.start && t.end);
  const muss = p.reqs.filter((r) => r.kind === 'muss');
  const rows = withRule(s.fmea.filter((r) => p.fmeaDocIds.includes(r.docId)), s.fmeaDocs);
  const highOpen = rows.filter((r) => isApHigh(r) && !r.measure.trim());
  if (p.cls === 'B') {
    return [
      [{ label: 'Ziel messbar beschrieben (mind. 20 Zeichen)', ok: p.goal.trim().length >= 20 }, { label: 'Projektleiter und Endtermin festgelegt', ok: !!p.lead.trim() && !!p.end }],
      [{ label: 'Mindestens 3 Maßnahmen im Aktionsplan', ok: p.tasks.length >= 3 }, { label: 'Jede Maßnahme mit Verantwortlichem, Start und Ende', ok: tasksOk }, { label: 'Mindestens 2 Meilensteine', ok: ms(2) }],
      [{ label: 'Alle Maßnahmen erledigt', ok: p.tasks.length > 0 && p.tasks.every((t) => t.doneAt) }, { label: 'Alle Meilensteine erreicht', ok: p.milestones.every((m) => m.doneAt) }],
      [{ label: 'Lessons Learned dokumentiert', ok: p.lessons.trim().length >= 20 }],
    ][p.phase] ?? [];
  }
  return [
    [{ label: 'Ausgangslage und Ziel beschrieben', ok: p.reason.trim().length >= 20 && p.goal.trim().length >= 20 }, { label: 'Umfang (enthalten / nicht enthalten)', ok: !!p.scope.trim() && !!p.outScope.trim() }, { label: 'Sponsor, Projektleiter, Team', ok: !!p.sponsor.trim() && !!p.lead.trim() && !!p.team.trim() }, { label: 'Start, Ende und Budget', ok: !!p.start && !!p.end && !!p.budget }],
    [{ label: 'Benchmark: mind. 3 Vergleichsprodukte (inkl. eigenes) und 4 Kriterien bewertet', ok: p.competitors.length >= 3 && p.criteria.length >= 4 && p.competitors.every((c) => p.criteria.every((k) => p.scores[`${k.id}:${c.id}`])) }, { label: 'Stand der Technik: mind. 3 Quellen, davon eine Norm/Richtlinie', ok: p.sota.length >= 3 && p.sota.some((x) => x.kind === 'Norm / Richtlinie') }, { label: 'Patentrecherche dokumentiert (Suchbegriffe, Datenbanken, Ergebnis)', ok: !!p.patentSearch.terms.trim() && p.patentSearch.databases.length > 0 && !!p.patentSearch.conclusion }, { label: 'Kein ungeklärter Patentkonflikt', ok: !p.patents.some((x) => x.risk === 'konflikt' && !x.note.trim()) && p.patentSearch.conclusion !== 'konflikt' }],
    [{ label: 'Mindestens 5 Anforderungen, davon Muss-Anforderungen', ok: p.reqs.length >= 5 && muss.length > 0 }, { label: 'Jede Muss-Anforderung mit Zielwert und Abnahmekriterium', ok: muss.every((r) => r.value.trim() && r.acceptance.trim()) }, { label: 'Lastenheft freigegeben', ok: !!p.lh }],
    [{ label: 'Pflichtenheft: jede Muss-/Soll-Anforderung mit Lösung und Nachweis', ok: p.reqs.filter((r) => r.kind !== 'kann').every((r) => r.solution.trim() && r.verification.trim()) }, { label: 'Pflichtenheft freigegeben', ok: !!p.ph }, { label: 'FMEA verknüpft, technische Muss-Anforderungen als Funktion übernommen', ok: p.fmeaDocIds.length > 0 && muss.filter((r) => !['Kosten', 'Termine'].includes(r.cat)).every((r) => r.fmeaFunctionId) }, { label: 'Keine Fehlerkette mit Aufgabenpriorität hoch ohne Maßnahme', ok: p.fmeaDocIds.length > 0 && highOpen.length === 0 }, { label: 'Projektplan: mind. 4 Meilensteine, Arbeitspakete mit Verantwortlichen', ok: ms(4) && tasksOk }],
    [{ label: 'Alle Arbeitspakete erledigt', ok: p.tasks.length > 0 && p.tasks.every((t) => t.doneAt) }, { label: 'Jede Muss-Anforderung nachweislich erfüllt', ok: muss.length > 0 && muss.every((r) => r.verifyStatus === 'erfuellt') }, { label: 'FMEA-Maßnahmen umgesetzt', ok: rows.filter((r) => r.measure.trim()).every((r) => r.actionStatus === 'abgeschlossen' || r.actionStatus === 'verworfen') }],
    [{ label: 'Lessons Learned dokumentiert', ok: p.lessons.trim().length >= 20 }, { label: 'Kosten Ist erfasst', ok: p.costActual !== null }],
  ][p.phase] ?? [];
}

// ---- Gesundheit / Ampel -------------------------------------------------------------------------
const span = (a: string, b: string) => Math.max(1, (new Date(b + 'T00:00:00').getTime() - new Date(a + 'T00:00:00').getTime()) / 86400000);
/** Soll-Fortschritt eines Pakets heute (linear) */
export const plannedPct = (t: Pick<ProjTask, 'start' | 'end'>, today = todayISO()) => (today <= t.start ? 0 : today >= t.end ? 100 : Math.round((span(t.start, today) / span(t.start, t.end)) * 100));
export const taskLate = (t: ProjTask, today = todayISO()) => !t.doneAt && !!t.end && t.end < today;
export const msLate = (m: ProjMilestone, today = todayISO()) => !m.doneAt && !!m.due && m.due < today;

export function health(p: Project, today = todayISO()) {
  if (p.status === 'abgeschlossen') return { status: 'freigegeben' as Status, label: 'Abgeschlossen', reasons: [] as string[] };
  const lateM = p.milestones.filter((m) => msLate(m, today));
  const lateT = p.tasks.filter((t) => taskLate(t, today));
  const behind = p.tasks.filter((t) => !t.doneAt && plannedPct(t, today) - t.progress >= 25);
  const budgetOver = p.budget && p.costActual !== null && p.costActual > p.budget;
  const reasons = [
    ...lateM.map((m) => `Meilenstein „${m.name}“ überfällig`),
    ...(lateT.length ? [`${lateT.length} Arbeitspaket${lateT.length === 1 ? '' : 'e'} überfällig`] : []),
    ...(behind.length ? [`${behind.length} Paket${behind.length === 1 ? '' : 'e'} hinter dem Plan (≥ 25 %)`] : []),
    ...(budgetOver ? ['Budget überschritten'] : []),
    ...(p.end && p.end < today ? ['Projektende überschritten'] : []),
  ];
  if (lateM.length || budgetOver || (p.end && p.end < today)) return { status: 'offen' as Status, label: 'Kritisch', reasons };
  if (lateT.length || behind.length) return { status: 'in_arbeit' as Status, label: 'Beobachten', reasons };
  return { status: 'freigegeben' as Status, label: 'Im Plan', reasons };
}
export const progressOf = (p: Project) => (p.tasks.length ? Math.round(p.tasks.reduce((a, t) => a + (t.doneAt ? 100 : t.progress), 0) / p.tasks.length) : 0);

// ---- Gantt ------------------------------------------------------------------------------------------
export function range(items: { start?: string; end?: string; due?: string }[], pad = 3) {
  const ds = items.flatMap((x) => [x.start, x.end, x.due]).filter(Boolean) as string[];
  if (!ds.length) return { from: todayISO(), to: addDays(30), days: 30 };
  const min = ds.reduce((a, b) => (a < b ? a : b)), max = ds.reduce((a, b) => (a > b ? a : b));
  const from = shift(min, -pad), to = shift(max, pad);
  return { from, to, days: span(from, to) };
}
export const shift = (iso: string, d: number) => { const x = new Date(iso + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };
export const pos = (iso: string, r: { from: string; days: number }) => Math.max(0, Math.min(100, (((new Date(iso + 'T00:00:00').getTime() - new Date(r.from + 'T00:00:00').getTime()) / 86400000) / r.days) * 100));
/** Abhängigkeits-Verletzung: Paket beginnt, bevor ein Vorgänger endet */
export const depConflicts = (t: ProjTask, all: ProjTask[]) => t.dependsOn.map((id) => all.find((x) => x.id === id)).filter((x): x is ProjTask => !!x && !!x.end && !!t.start && x.end > t.start);

// ---- Benchmark -------------------------------------------------------------------------------------
export function benchTotals(p: Project) {
  const wsum = p.criteria.reduce((a, c) => a + c.weight, 0) || 1;
  return p.competitors.map((c) => {
    const pts = p.criteria.reduce((a, k) => a + (p.scores[`${k.id}:${c.id}`] ?? 0) * k.weight, 0);
    return { c, pts, pct: Math.round((pts / (wsum * 5)) * 100), complete: p.criteria.every((k) => p.scores[`${k.id}:${c.id}`]) };
  }).sort((a, b) => b.pts - a.pts);
}
/** Kriterien, bei denen das eigene Produkt hinter dem Besten liegt → Lastenheft-Kandidaten */
export function benchGaps(p: Project) {
  const own = p.competitors.find((c) => c.own);
  if (!own) return [];
  return p.criteria.map((k) => {
    const o = p.scores[`${k.id}:${own.id}`] ?? 0;
    const best = p.competitors.filter((c) => !c.own).map((c) => ({ c, v: p.scores[`${k.id}:${c.id}`] ?? 0 })).sort((a, b) => b.v - a.v)[0];
    return { k, own: o, best };
  }).filter((x) => x.best && x.best.v > x.own).sort((a, b) => b.k.weight - a.k.weight);
}

// ---- KI-Vorschläge (regelbasiert) ----------------------------------------------------------------
const CRIT: Record<ProjType, [string, number, string][]> = {
  produkt: [['Funktion / Leistung', 5, ''], ['Zuverlässigkeit / Lebensdauer', 5, 'Zyklen'], ['Herstellkosten', 4, '€/Stk'], ['Montagezeit beim Kunden', 3, 'min'], ['Geräusch', 3, 'dB(A)'], ['Design / Optik', 2, ''], ['Lieferzeit', 3, 'AT'], ['Service / Ersatzteile', 2, '']],
  prozess: [['Taktzeit / Ausbringung', 5, 's'], ['Qualität (ppm / Ausschuss)', 5, 'ppm'], ['Investition', 4, 'T€'], ['Rüstzeit', 3, 'min'], ['Energieverbrauch', 3, 'kWh'], ['Platzbedarf', 2, 'm²'], ['Wartungsaufwand', 3, 'h/Monat'], ['Arbeitssicherheit / Ergonomie', 4, '']],
  organisation: [['Nutzen für Anwender', 5, ''], ['Kosten (Lizenz, Betrieb)', 4, '€/Jahr'], ['Einführungsaufwand', 3, 'PT'], ['Schnittstellen (ERP)', 4, ''], ['Datenschutz / Sicherheit', 4, ''], ['Support', 2, '']],
  kunde: [['Erfüllung Kundenspezifikation', 5, ''], ['Preis', 4, '€'], ['Liefertreue', 4, '%'], ['Qualität', 5, 'ppm'], ['Flexibilität', 2, '']],
};
export const suggestCriteria = (t: ProjType) => CRIT[t].map(([name, weight, unit]) => ({ name, weight, unit }));

export function suggestSota(p: Pick<Project, 'type' | 'title' | 'product' | 'goal'>): { kind: SotaKind; source: string; finding: string }[] {
  const t = `${p.title} ${p.product} ${p.goal}`.toLowerCase();
  const out: { kind: SotaKind; source: string; finding: string }[] = [];
  if (/gehäuse|platte|welle|halterung|bauteil|guss|blech|profil|alu/.test(t)) {
    out.push({ kind: 'Norm / Richtlinie', source: 'ISO 2768-1 / -2 – Allgemeintoleranzen für Längen-, Winkel- und Formmaße', finding: 'Toleranzklasse auf der Zeichnung festlegen; Funktionsmaße einzeln tolerieren (bitte aktuelle Ausgabe prüfen).' });
    out.push({ kind: 'Norm / Richtlinie', source: 'ISO 8015 – Geometrische Produktspezifikation (GPS), Tolerierungsgrundsatz', finding: 'Unabhängigkeitsprinzip bzw. Hüllbedingung eindeutig auf der Zeichnung angeben.' });
    out.push({ kind: 'Messe / Markt', source: 'Fachmessen der Zuliefer- und Metallindustrie', finding: 'Trends und Wettbewerbsneuheiten; Messebericht ablegen.' });
  }
  if (/antrieb|motor|elektr|steuerung/.test(t)) {
    out.push({ kind: 'Norm / Richtlinie', source: 'EN 60204-1 – Elektrische Ausrüstung von Maschinen', finding: 'Elektrische Sicherheit, Not-Halt, Schutz gegen elektrischen Schlag (bitte aktuelle Ausgabe prüfen).' });
    out.push({ kind: 'Norm / Richtlinie', source: 'EMV-Richtlinie 2014/30/EU, Niederspannungsrichtlinie 2014/35/EU', finding: 'CE-Konformität der Antriebseinheit.' });
  }
  if (p.type === 'prozess') {
    out.push({ kind: 'Norm / Richtlinie', source: 'Maschinenrichtlinie 2006/42/EG bzw. Maschinenverordnung (EU) 2023/1230, EN ISO 12100', finding: 'Risikobeurteilung und CE bei neuen/umgebauten Anlagen.' });
    out.push({ kind: 'Lieferant', source: 'Angebote / Referenzbesuche Anlagenhersteller', finding: 'Mind. 2 Referenzanlagen besichtigen, Leistungsdaten vor Ort verifizieren.' });
  }
  out.push({ kind: 'Intern / Erfahrung', source: 'Lessons Learned, 8D-Reports und FMEA vergleichbarer Produkte', finding: 'Bekannte Fehlerbilder als Anforderungen und FMEA-Ursachen übernehmen.' });
  return out;
}

export function suggestPatentSearch(p: Pick<Project, 'type' | 'title' | 'product' | 'goal'>) {
  const t = `${p.title} ${p.product} ${p.goal}`.toLowerCase();
  const words = Array.from(new Set(t.replace(/[^a-zäöüß0-9 -]/g, ' ').split(/\s+/).filter((w) => w.length > 4 && !/^(neue|neuer|neues|einer|durch|sowie|projekt|entwicklung|einheit)$/.test(w)))).slice(0, 6);
  const ipc: string[] = [];
  if (/antrieb|motor|getriebe/.test(t)) ipc.push('F16H (Getriebe)', 'H02K 7/116 (Motor mit Getriebe)');
  if (/welle|lager/.test(t)) ipc.push('F16C (Wellen, Lager)');
  if (/gehäuse/.test(t)) ipc.push('H05K 5/00 (Gehäuse für elektrische Geräte)');
  return { terms: words.join(' OR '), ipc: ipc.join('; ') || 'IPC-Klasse über Stichwortsuche in DEPATISnet ermitteln' };
}
export const PATENT_DBS: { name: string; url: string }[] = [
  { name: 'DEPATISnet (DPMA)', url: 'https://depatisnet.dpma.de' }, { name: 'Espacenet (EPA)', url: 'https://worldwide.espacenet.com' },
  { name: 'Google Patents', url: 'https://patents.google.com' }, { name: 'WIPO Patentscope', url: 'https://patentscope.wipo.int' }, { name: 'see.ip (Österr. Patentamt)', url: 'https://see.ip.gv.at' },
];

/** Lastenheft-Entwürfe aus Benchmark-Lücken, Normen im Stand der Technik und Projektrahmen */
export function suggestReqs(p: Project): Omit<ProjReq, 'id' | 'nr'>[] {
  const base = { solution: '', verification: '', verifyStatus: 'offen' as const, verifyNote: '', fmeaFunctionId: null };
  const out: Omit<ProjReq, 'id' | 'nr'>[] = [];
  benchGaps(p).slice(0, 4).forEach((g) => out.push({ ...base, cat: /kosten/i.test(g.k.name) ? 'Kosten' : /montage/i.test(g.k.name) ? 'Montage / Service' : 'Leistung', kind: g.k.weight >= 4 ? 'muss' : 'soll', text: `${g.k.name} mindestens auf Niveau von ${g.best.c.name}${g.best.c.product ? ` (${g.best.c.product})` : ''}`, value: g.k.unit ? `Zielwert in ${g.k.unit} festlegen` : `Bewertung ≥ ${g.best.v} von 5`, source: 'Benchmark', acceptance: 'Vergleichsmessung gegen Wettbewerbsprodukt' }));
  p.sota.filter((x) => x.kind === 'Norm / Richtlinie').forEach((x) => out.push({ ...base, cat: 'Normen / Gesetz', kind: 'muss', text: `Erfüllung ${x.source.split(' – ')[0]}`, value: 'vollständig', source: 'Stand der Technik', acceptance: 'Prüfbericht bzw. Konformitätserklärung' }));
  if (p.end) out.push({ ...base, cat: 'Termine', kind: 'muss', text: 'Serienfreigabe bzw. Inbetriebnahme bis Projektende', value: p.end, source: 'Projektauftrag', acceptance: 'Freigabeprotokoll' });
  if (p.budget) out.push({ ...base, cat: 'Kosten', kind: 'muss', text: 'Projektkosten innerhalb des Budgets', value: `≤ ${p.budget.toLocaleString('de-AT')} €`, source: 'Projektauftrag', acceptance: 'Kostenabrechnung' });
  return out.filter((r) => !p.reqs.some((x) => x.text === r.text));
}

const VERIFY: Record<string, string> = {
  'Funktion': 'Funktionsprüfung am Prototyp, Dauerlauf mit definierter Zyklenzahl', 'Leistung': 'Messung am Prüfstand, Vergleich mit Zielwert', 'Normen / Gesetz': 'Prüfbericht akkreditiertes Prüfinstitut, Konformitätserklärung',
  'Sicherheit': 'Risikobeurteilung, Sicherheitsprüfung', 'Qualität': 'Erstmusterprüfung mit Maßprotokoll, Prozessfähigkeit', 'Umwelt': 'Materialdatenblätter, REACH/RoHS-Erklärung Lieferant',
  'Montage / Service': 'Montageversuch mit Zeitmessung, Serviceanleitung im Test', 'Schnittstellen': 'Integrationstest mit Gegenstück / System', 'Kosten': 'Kalkulation, Angebotsvergleich', 'Termine': 'Meilenstein-Nachweis im Projektplan', 'Logistik / Verpackung': 'Transport- und Falltest',
};
export const suggestVerification = (r: Pick<ProjReq, 'cat'>) => VERIFY[r.cat] ?? 'Prüfung / Nachweis festlegen';

/** Plan-Vorlage: Meilensteine & Arbeitspakete gleichmäßig über die Laufzeit */
export function planTemplate(p: Project): { milestones: Omit<ProjMilestone, 'id'>[]; tasks: (Omit<ProjTask, 'id' | 'nr' | 'dependsOn' | 'milestoneId'> & { ms: number })[] } {
  const start = p.start || todayISO(), end = p.end || addDays(120);
  const d = span(start, end);
  const at = (f: number) => shift(start, Math.round(d * f));
  const own = p.lead;
  if (p.cls === 'B') {
    return {
      milestones: [{ name: 'Aktionsplan steht', due: at(0.15), owner: own, gate: 1, criteria: 'Maßnahmen mit Verantwortlichen und Terminen', doneAt: null }, { name: 'Maßnahmen umgesetzt', due: at(0.8), owner: own, gate: 2, criteria: 'Alle Maßnahmen erledigt', doneAt: null }, { name: 'Wirksamkeit bestätigt', due: at(1), owner: own, gate: 3, criteria: 'Zielwert erreicht', doneAt: null }],
      tasks: [
        { title: 'Ist-Aufnahme und Zielwert festlegen', owner: own, start: at(0), end: at(0.15), progress: 0, phase: 1, doneAt: null, note: '', ms: 0 },
        { title: 'Maßnahme 1 umsetzen', owner: '', start: at(0.15), end: at(0.5), progress: 0, phase: 2, doneAt: null, note: '', ms: 1 },
        { title: 'Maßnahme 2 umsetzen', owner: '', start: at(0.3), end: at(0.8), progress: 0, phase: 2, doneAt: null, note: '', ms: 1 },
        { title: 'Wirksamkeit messen und Standard festschreiben', owner: own, start: at(0.8), end: at(1), progress: 0, phase: 3, doneAt: null, note: '', ms: 2 },
      ],
    };
  }
  const M = ['Projektstart (Kick-off)', 'Analyse abgeschlossen', 'Lastenheft freigegeben', 'Pflichtenheft & Konzept freigegeben', 'Prototyp / Muster verifiziert', 'Serienfreigabe / Inbetriebnahme', 'Projektabschluss'];
  const F = [0, 0.15, 0.25, 0.4, 0.65, 0.92, 1];
  const G = [0, 1, 2, 3, 4, 4, 5];
  const T: [string, number, number, number, number][] = [
    ['Kick-off, Projektauftrag unterschreiben', 0, 0.03, 0, 0], ['Benchmark durchführen', 0.03, 0.13, 1, 1], ['Stand der Technik recherchieren', 0.03, 0.13, 1, 1], ['Patentrecherche und Bewertung', 0.05, 0.15, 1, 1],
    ['Lastenheft erstellen und abstimmen', 0.13, 0.25, 2, 2], ['Konzepte erarbeiten und bewerten', 0.25, 0.35, 3, 3], ['Pflichtenheft erstellen', 0.3, 0.4, 3, 3], ['FMEA durchführen', 0.3, 0.42, 3, 3],
    ['Konstruktion / Detailplanung', 0.4, 0.55, 4, 4], ['Prototyp / Muster bauen', 0.5, 0.62, 4, 4], ['Verifizierung (Prüfungen lt. Pflichtenheft)', 0.6, 0.8, 4, 5], ['Erstmusterprüfung und Serienfreigabe', 0.8, 0.92, 4, 5], ['Übergabe, Lessons Learned', 0.92, 1, 5, 6],
  ];
  return {
    milestones: M.map((name, i) => ({ name, due: at(F[i]), owner: own, gate: G[i], criteria: PHASES.A[Math.min(G[i], 5)].goal, doneAt: null })),
    tasks: T.map(([title, a, b, phase, ms]) => ({ title, owner: '', start: at(a), end: at(b), progress: 0, phase, doneAt: null, note: '', ms })),
  };
}

export const CRIT_DEFAULT = (t: ProjType): ProjCriterion[] => suggestCriteria(t).slice(0, 5).map((c, i) => ({ ...c, id: `k${i + 1}` }));
