// Shopfloor-Meeting / offene Punkteliste (OPL): Status, Fristen, Tagesordnung, Eskalationsregeln und
// regelbasierte KI-Vorschläge. Alles nachvollziehbar – über n8n kann später ein Sprachmodell übernehmen.
import { type Defect, type Measure, type SfmCat, type SfmMeeting, type SfmPoint, type SfmPrio, type Status } from '../types';
import { stems } from './faultCatalog';
import { classifyErrorType } from './quality';
import { todayISO } from './util';
import { activeLabelFor } from './picklists';

export type SfmStatus = 'offen' | 'in_arbeit' | 'eskaliert' | 'erledigt';
export const SFM_STATUS_LABEL: Record<SfmStatus, string> = { offen: 'Offen – Maßnahme fehlt', in_arbeit: 'In Arbeit', eskaliert: 'Eskaliert (Problemlösung)', erledigt: 'Erledigt' };
export const SFM_AMPEL: Record<SfmStatus, Status> = { offen: 'offen', in_arbeit: 'in_arbeit', eskaliert: 'in_arbeit', erledigt: 'freigegeben' };

export const sfmStatus = (p: SfmPoint): SfmStatus => (p.closedAt ? 'erledigt' : p.analysisId ? 'eskaliert' : p.sofort.trim() || p.lang.trim() ? 'in_arbeit' : 'offen');

const daysAgo = (iso: string, today = todayISO()) => Math.round((new Date(today + 'T00:00:00').getTime() - new Date(iso.slice(0, 10) + 'T00:00:00').getTime()) / 86400000);

/** Fristen eines Punktes: Sofortmaßnahme und Langfristmaßnahme (aus dem Maßnahmen-Cockpit) */
export function sfmDue(p: SfmPoint, measures: Measure[], today = todayISO()) {
  const m = p.measureId ? measures.find((x) => x.id === p.measureId) : undefined;
  const sofortLate = !p.closedAt && !!p.sofort.trim() && !p.sofortDone && !!p.sofortDue && p.sofortDue < today;
  const langLate = !p.closedAt && !!m && !m.done && m.due < today;
  return { measure: m, sofortLate, langLate, late: sofortLate || langLate, langDone: !!m?.done, age: daysAgo(p.createdAt, today) };
}

/** Poka-Yoke beim Schließen: Sofortmaßnahme erledigt UND (Langfristmaßnahme erledigt ODER begründet nicht nötig) */
export function closeBlockers(p: SfmPoint, measures: Measure[]): string[] {
  const out: string[] = [];
  if (!p.sofort.trim()) out.push('Sofortmaßnahme fehlt');
  else if (!p.sofortDone) out.push('Sofortmaßnahme ist noch nicht erledigt');
  const m = p.measureId ? measures.find((x) => x.id === p.measureId) : undefined;
  if (!p.langNotNeeded.trim()) {
    if (!m) out.push('Langfristmaßnahme fehlt (oder begründen, warum keine nötig ist)');
    else if (!m.done) out.push('Langfristmaßnahme ist im Maßnahmen-Cockpit noch offen');
  }
  return out;
}

export const lastClosedMeeting = (meetings: SfmMeeting[]) => meetings.filter((m) => m.closedAt).sort((a, b) => (b.closedAt ?? '').localeCompare(a.closedAt ?? ''))[0];

/** Tagesordnung: jeder offene Punkt genau einmal, in der Reihenfolge Neu → Überfällig → Prio A → Rest */
export function agenda(points: SfmPoint[], measures: Measure[], since: string | undefined) {
  const open = points.filter((p) => !p.closedAt);
  const used = new Set<string>();
  const take = (f: (p: SfmPoint) => boolean) => open.filter((p) => !used.has(p.id) && f(p)).map((p) => { used.add(p.id); return p; });
  const byPrio = (a: SfmPoint, b: SfmPoint) => a.prio.localeCompare(b.prio) || a.createdAt.localeCompare(b.createdAt);
  const sections = [
    { key: 'neu', title: 'Neu seit dem letzten Meeting', hint: 'Kurz vorstellen, Priorität festlegen, Sofortmaßnahme und Verantwortlichen bestimmen.', items: take((p) => !since || p.createdAt > since).sort(byPrio) },
    { key: 'ueberfaellig', title: 'Überfällig', hint: 'Warum nicht erledigt? Neue Frist nur mit Grund – sonst eskalieren.', items: take((p) => sfmDue(p, measures).late).sort(byPrio) },
    { key: 'a', title: 'Offene A-Punkte', hint: 'Stand abfragen – bei Wiederholung oder Stillstand in die Ursachenanalyse.', items: take((p) => p.prio === 'A').sort(byPrio) },
    { key: 'rest', title: 'Weitere offene Punkte', hint: 'Nur kurzer Statusabgleich.', items: take(() => true).sort(byPrio) },
  ];
  return sections;
}

// ---- Ähnliche Punkte / Wiederholer -----------------------------------------------------------------
// Füllwörter aus dem Hallenalltag (Wochentage, Zeit, Ort), die keine inhaltliche Ähnlichkeit belegen
const NOISE = new Set(['seit', 'monta', 'diens', 'mittw', 'donne', 'freit', 'woche', 'diese', 'heute', 'geste', 'stuec', 'stück', 'linie', 'bishe', 'durch', 'noch', 'werde', 'wurde', 'schic', 'platz', 'neue', 'zwei', 'drei', 'immer', 'wiede', 'beim', 'nach', 'sowie', 'ca']);
const sig = (s: string) => { const out = new Set<string>(); stems(s).forEach((w) => { if (!NOISE.has(w)) out.add(w); }); return out; };

/** Ähnliche Punkte: mind. ein gemeinsamer Begriff im Thema und mind. zwei insgesamt (Füllwörter ausgenommen). */
export function similarPoints(points: SfmPoint[], p: Pick<SfmPoint, 'id' | 'title' | 'description' | 'area'>, days = 120) {
  const tt = sig(p.title);
  const t = sig(`${p.title} ${p.description}`);
  if (!tt.size) return [];
  const today = todayISO();
  return points.filter((x) => x.id !== p.id && daysAgo(x.createdAt, today) <= days).map((x) => {
    const xt = sig(x.title);
    const s = sig(`${x.title} ${x.description}`);
    let titleHits = 0; xt.forEach((w) => { if (tt.has(w)) titleHits++; });
    let i = 0; s.forEach((w) => { if (t.has(w)) i++; });
    const score = titleHits >= 1 && i >= 2 && s.size ? i / Math.min(s.size, t.size) + (x.area === p.area ? 0.1 : 0) : 0;
    return { point: x, score };
  }).filter((x) => x.score >= 0.3).sort((a, b) => b.score - a.score).slice(0, 4);
}

/** Eskalationsregeln: wann gehört ein OPL-Punkt in die echte Problemlösung (5W/Ishikawa → 8D)? */
export function escalationReasons(p: SfmPoint, all: SfmPoint[], measures: Measure[], defects: Defect[]): string[] {
  if (p.closedAt || p.analysisId) return [];
  const out: string[] = [];
  const sim = similarPoints(all, p);
  if (sim.length >= 1) out.push(`Wiederholer: ${sim.length} ähnliche${sim.length === 1 ? 'r' : ''} Punkt${sim.length === 1 ? '' : 'e'} in den letzten 120 Tagen (${sim.map((x) => x.point.nr).join(', ')})`);
  const d = sfmDue(p, measures);
  if (d.age > 14 && !p.sofortDone) out.push(`Seit ${d.age} Tagen offen, Sofortmaßnahme noch nicht wirksam umgesetzt`);
  if (d.langLate) out.push('Langfristmaßnahme überfällig');
  if (p.prio === 'A' && p.cat === 'Q' && !p.lang.trim() && d.age >= 2) out.push('A-Qualitätsthema ohne Langfristmaßnahme');
  const def = p.defectId ? defects.find((x) => x.id === p.defectId) : undefined;
  if (def?.origin === 'reklamation') out.push('Betrifft eine Kundenreklamation – 8D erforderlich');
  return out;
}

// ---- KI-Vorschläge aus Titel/Beschreibung -------------------------------------------------------------
const CAT_RULES: [RegExp, SfmCat][] = [
  [/verletz|unfall|quetsch|schnittverletz|sicherheit|schutz|gefahr|rutsch|stolper|brand|absturz|psa|handschuh|not-?aus|lichtschranke/, 'S'],
  [/stillstand|defekt|ausfall|presse|maschine|anlage|stempel|werkzeug|wartung|instandhalt|hydraulik|pneumatik|sensor|störung|stoerung|säge|saege|roboter/, 'A'],
  [/liefer|termin|rückstand|rueckstand|engpass|material fehlt|knapp|disposition|verspät|verspaet|auftrag/, 'L'],
  [/ausschuss|nacharbeit|kosten|verschwend|energie|druckluft|verbrauch/, 'K'],
  [/personal|krank|schulung|einschul|unterweis|einarbeit|urlaub|schicht|besetzung|qualifikation|mitarbeiter/, 'P'],
  [/kratz|maß|mass|farb|lack|fehler|reklam|grat|verbogen|montiert|falsch|fehlt|qualit|toleranz|dichtung|undicht/, 'Q'],
];
const AREA_RULES: [RegExp, string][] = [
  [/wareneingang|anliefer|lieferant/, 'Wareneingang'], [/säge|saege|zuschnitt|abläng|ablaeng|späne|spaene/, 'Zuschnitt / Sägen'],
  [/stanz|stempel|presse|lochbild/, 'Stanzerei'], [/biege|abkant|umform|roll/, 'Umformung'], [/pulver|lack|beschicht|farb|ral/, 'Beschichtung / Lackierung'],
  [/montage|montiert|dichtung|verschraub|schraube|deckel|endkappe|baugruppe/, 'Montage'], [/endkontroll|prüfplatz|pruefplatz/, 'Endkontrolle'],
  [/verpack|versand|kantenschutz|palette|lkw|kommission/, 'Verpackung / Versand'], [/wartung|instandhalt|hydraulik|ersatzteil/, 'Instandhaltung'], [/lager|stapler|regal|hochregal/, 'Logistik / Lager'],
];
const SOFORT: Record<SfmCat, string> = {
  S: 'Gefahrenstelle sofort absichern bzw. abschranken, Sicherheitsfachkraft informieren, betroffene Mitarbeiter unterweisen.',
  Q: 'Betroffene Teile sperren und kennzeichnen, laufende Fertigung 100 % prüfen, bis die Ursache geklärt ist.',
  L: 'Engpass mit Arbeitsvorbereitung/Disposition abstimmen, Kundenaufträge priorisieren, Ersatzmaterial klären.',
  K: 'Ausschuss separieren und mengenmäßig erfassen, Ursache direkt am Arbeitsplatz mit dem Team klären.',
  P: 'Vertretung bzw. Springer einteilen, Unterweisung am Arbeitsplatz durch erfahrenen Kollegen.',
  A: 'Instandhaltung verständigen, Anlage prüfen bzw. instandsetzen, Erstteil nach der Reparatur freigeben.',
};
const LANG: Record<SfmCat, string> = {
  S: 'Gefährdungsbeurteilung aktualisieren und technische Schutzmaßnahme umsetzen (TOP-Prinzip: technisch vor organisatorisch vor persönlich).',
  Q: 'Ursache mit 5-Why klären, Arbeitsanweisung bzw. Prüfplan anpassen, Poka-Yoke prüfen.',
  L: 'Mindestbestand bzw. Kanban-Menge anpassen, Kapazitäts- und Rüstplanung überprüfen.',
  K: 'Ausschussursache abstellen und Kennzahl am Board 4 Wochen verfolgen.',
  P: 'Qualifikationsmatrix ergänzen, Schulungsplan und Einarbeitungs-Checkliste festlegen.',
  A: 'Wartungsplan anpassen (TPM), Verschleißteile bevorraten, Standzeit überwachen.',
};

export interface SfmSuggestion { key: 'cat' | 'area' | 'prio' | 'sofort' | 'lang' | 'errorType'; label: string; value: string; why: string }

export function suggestForPoint(p: Pick<SfmPoint, 'id' | 'title' | 'description' | 'cat' | 'area' | 'prio' | 'sofort' | 'lang'>, all: SfmPoint[]): SfmSuggestion[] {
  const text = `${p.title} ${p.description}`.toLowerCase();
  if (text.trim().length < 6) return [];
  const out: SfmSuggestion[] = [];
  const cat = CAT_RULES.find(([re]) => re.test(text));
  const c: SfmCat = cat ? cat[1] : p.cat;
  if (cat && cat[1] !== p.cat) out.push({ key: 'cat', label: 'Kategorie', value: cat[1], why: `Stichwort „${text.match(cat[0])?.[0]}“` });
  // Regeln nennen Startnamen – auf die heutigen Bereiche der Firma abbilden; deaktivierte nicht vorschlagen
  const area = AREA_RULES.map(([re, a]) => [re, activeLabelFor('sfmBereiche', a)] as const).find(([re, a]) => a && re.test(text));
  if (area && area[1] !== p.area) out.push({ key: 'area', label: 'Bereich', value: area[1], why: `Stichwort „${text.match(area[0])?.[0]}“` });
  const urgent = c === 'S' || /stillstand|steht|kunde|reklam|gesperrt|sperre/.test(text);
  if (urgent && p.prio !== 'A') out.push({ key: 'prio', label: 'Priorität', value: 'A', why: c === 'S' ? 'Sicherheitsthema' : 'Stillstand / Kundenbezug' });
  // Früher wirksame Maßnahmen aus ähnlichen, erledigten Punkten haben Vorrang vor Textbausteinen
  const sim = similarPoints(all, { id: p.id, title: p.title, description: p.description, area: p.area }).filter((x) => x.point.closedAt);
  const prevS = sim.find((x) => x.point.sofort.trim());
  const prevL = sim.find((x) => x.point.lang.trim());
  if (!p.sofort.trim()) out.push({ key: 'sofort', label: 'Sofortmaßnahme', value: prevS ? prevS.point.sofort : SOFORT[c], why: prevS ? `hat bei ${prevS.point.nr} geholfen` : `Standard für ${c === 'Q' ? 'Qualität' : 'diese Kategorie'}` });
  if (!p.lang.trim()) out.push({ key: 'lang', label: 'Langfristmaßnahme', value: prevL ? prevL.point.lang : LANG[c], why: prevL ? `bewährt bei ${prevL.point.nr}` : 'Standard-Abstellmaßnahme' });
  return out;
}

/** Abbildung OPL-Bereich → Fehlerort (Modul 1) beim Eskalieren */
export const areaToLocation = (area: string) => activeLabelFor('fehlerorte', area);
export const guessErrorType = (p: Pick<SfmPoint, 'title' | 'description'>) => classifyErrorType(`${p.title} ${p.description}`)?.type ?? '';
export const isArea = (a: string) => !!activeLabelFor('sfmBereiche', a);
export const prioRank = (p: SfmPrio) => ({ A: 0, B: 1, C: 2 })[p];
