// Fachlogik Modul 6 (Prüf-Routing) und Modul 7 (Maßprotokoll & Toleranztabellen).
// Bewusst als feste, nachvollziehbare Regeln – die KI liest nur Zeichnungen, gerechnet wird hier.
import type { Dept, Lagerort, MassAlign, MassMarkup, StorageLocation, MassProtokoll, MassRow, NormRow, NormTable, PruefAuftrag, PruefKat, PruefStage, Role, RoutingRule, DimKind } from '../types.ts';
import { MARK_KIND_LABEL } from '../types.ts';
import { uid, uuid } from './util.ts';

// ---------------------------------------------------------------------------------------
// Verantwortungsmatrix (Startwerte – je Firma unter Prüf-Routing → Regeln anpassbar)
export const SEED_RULES: RoutingRule[] = [
  { cat: 'A', phase: 'muster', scenario: 'Neues oder geändertes Bauteil (alle Arten)', dept: 'TE', suffix: 'MP', flow: 'standard', keepHook: false, dueDays: 5, note: '' },
  { cat: 'B', phase: 'muster', scenario: 'Folgewerkzeug oder Neulieferant (Guss-, Stanz- und Biegeteile)', dept: 'TE', suffix: 'MP', flow: 'standard', keepHook: false, dueDays: 5, note: '' },
  { cat: 'C', phase: 'muster', scenario: 'Folgewerkzeug oder Neulieferant (Profile und Langware)', dept: 'QS', suffix: 'MP', flow: 'standard', keepHook: false, dueDays: 5, note: 'Toleranzen laut Zeichnung bzw. Profilnorm des Werkstoffs.' },
  { cat: 'D', phase: 'muster', scenario: 'Beschichtete Teile (Optik / Schichtdicke)', dept: 'QS', suffix: 'MP', flow: 'standard', keepHook: false, dueDays: 5, note: 'Optik- und Schichtprüfung.' },
  { cat: 'X', phase: 'serie', scenario: 'Serienlieferung bereits freigegebener Profile und Langware', dept: null, suffix: null, flow: 'keine', keepHook: false, dueDays: 0, note: 'Keine Prüfung – wurde bereits während der Musterphase freigegeben. Prüfhaken NICHT setzen.' },
  { cat: 'E', phase: 'serie', scenario: 'Folgewerkzeug oder Neulieferant (Guss-, Stanz- und Biegeteile)', dept: 'QS', suffix: 'SP', flow: 'standard', keepHook: false, dueDays: 3, note: '' },
  { cat: 'F', phase: 'serie', scenario: 'Neues oder geändertes Bauteil (alle Arten)', dept: 'QS', suffix: 'SP', flow: 'standard', keepHook: false, dueDays: 3, note: '' },
  { cat: 'G', phase: 'serie', scenario: 'Beschichtete Teile vom Lieferanten (Serie)', dept: 'QS', suffix: 'SP', flow: 'standard', keepHook: false, dueDays: 3, note: 'Einlagerung im Hochregallager; Prüfling ins Labor (Haftung, Schichtdicke), danach umgehend zur QS.' },
  { cat: 'H', phase: 'hochregal', scenario: 'Vordefinierte fortlaufende Prüfung im Hochregallager', dept: 'LO', suffix: 'LP', flow: 'hochregal', keepHook: true, dueDays: 2, note: '' },
  { cat: 'L', phase: 'laufend', scenario: 'Vordefinierte fortlaufende Prüfung (Bestellprozess)', dept: 'QS', suffix: 'LP', flow: 'qs_bestellt', keepHook: true, dueDays: 3, note: 'Prüfhaken bleibt dauerhaft gesetzt – jede Lieferung wird geprüft. QS legt Länge/Anzahl selbst fest.' },
  { cat: 'S', phase: 'sonder', scenario: 'Aufgrund eines laufenden 8D ist für die nächste Lieferung eine Sonderprüfung erforderlich', dept: 'QS', suffix: 'SO', flow: 'qs_bestellt', keepHook: false, dueDays: 1, note: 'Pflicht: Verknüpfung mit dem offenen 8D-Report.' },
];

export const KAT_ORDER: PruefKat[] = ['A', 'B', 'C', 'D', 'X', 'E', 'F', 'G', 'H', 'L', 'S'];
export const ruleOf = (rules: RoutingRule[], cat: PruefKat) => rules.find((r) => r.cat === cat) ?? SEED_RULES.find((r) => r.cat === cat)!;

/** Prüflagerplatz = Präfix des Lagerorts + Kategorie-Suffix (z. B. PRUEF-MP) */
export function placeFor(rule: RoutingRule, loc: StorageLocation): string {
  if (!rule.suffix) return '';
  return loc.testPrefix + rule.suffix;
}
/** Ziel nach der Prüfung: frei → Freigabeplatz des Lagerorts, gesperrt → Sperrplatz */
export function targetFor(loc: StorageLocation, ok: boolean): string {
  return ok ? `${loc.releasePlace} (${loc.name})` : `${loc.blockPlace} (Sperrlager)`;
}
export const normPlace = (s: string) => s.trim().toUpperCase().replace(/\s+/g, '').replace(/_/g, '-');

// ---------------------------------------------------------------------------------------
// Ablauf: wer ist in welcher Stufe dran, was ist zu tun?
export interface NextStep { dept: Dept | null; label: string; action: 'buchen' | 'anfordern' | 'liefern' | 'starten' | 'abschliessen' | 'umbuchen' | null; /** Lager-Team startet die Prüfung selbst (Hochregal) */ byStore?: boolean }

export function nextStep(o: PruefAuftrag, rule: RoutingRule, loc: StorageLocation, lager = true): NextStep {
  const pd = rule.dept;
  switch (o.stage) {
    case 'bestellt': return { dept: 'WE', label: lager ? `Bei Anlieferung auf Prüfplatz ${placeFor(rule, loc)} buchen (scannen)` : 'Wareneingang bestätigen (Ware ist angeliefert)', action: 'buchen' };
    case 'eingegangen':
      if (rule.flow === 'qs_bestellt') return { dept: pd, label: lager ? 'Ware liegt im Prüflager – Prüfling anfordern (Länge / Anzahl festlegen)' : 'Ware ist eingegangen – Prüfling anfordern (Länge / Anzahl festlegen)', action: 'anfordern' };
      if (rule.flow === 'hochregal') return { dept: loc.dept, label: 'Ware auslagern und Prüfung starten', action: 'starten', byStore: true };
      return { dept: 'WE', label: lager ? `Prüfling an Prüfstelle ${pd ?? ''} übergeben (scannen)` : `Prüfling an Prüfstelle ${pd ?? ''} übergeben`, action: 'liefern' };
    case 'angefordert': return { dept: 'WE', label: `Angeforderten Prüfling (${o.request?.count || '?'} Stk.${o.request?.length ? ', ' + o.request.length + ' mm' : ''}) an Prüfstelle ${pd ?? ''} liefern`, action: 'liefern' };
    case 'an_pruefstelle': return { dept: pd, label: 'Prüfling ist da – Prüfung starten', action: 'starten' };
    case 'in_pruefung': return { dept: pd, label: 'Prüfen und Ergebnis festhalten (i.O. / n.i.O.)', action: 'abschliessen' };
    case 'abgeschlossen': return { dept: lager ? loc.dept : (pd ?? 'WE'), label: lager ? `Ware umbuchen auf ${o.finalPlace}` : 'Prüfauftrag abschließen (ohne Lagerbuchung)', action: 'umbuchen' };
    default: return { dept: null, label: o.stage === 'keine_pruefung' ? 'Keine Prüfung nötig' : 'Erledigt', action: null };
  }
}

export const isOpen = (o: PruefAuftrag) => o.stage !== 'umgebucht' && o.stage !== 'keine_pruefung';
export const isOverdue = (o: PruefAuftrag, today: string) => isOpen(o) && !!o.due && o.due < today && o.stage !== 'bestellt';
export const ampelOf = (o: PruefAuftrag): 'offen' | 'in_arbeit' | 'in_pruefung' | 'freigegeben' =>
  o.stage === 'umgebucht' || o.stage === 'keine_pruefung' ? 'freigegeben' : o.stage === 'in_pruefung' || o.stage === 'an_pruefstelle' ? 'in_pruefung' : o.stage === 'abgeschlossen' ? 'in_arbeit' : 'offen';
export const STAGE_ORDER: PruefStage[] = ['bestellt', 'eingegangen', 'angefordert', 'an_pruefstelle', 'in_pruefung', 'abgeschlossen', 'umgebucht'];

/** Darf diese Rolle/Abteilung den nächsten Schritt ausführen? (QM-Leitung darf vertreten – wird protokolliert) */
export function mayAct(role: Role, dept: Dept, step: NextStep): { ok: boolean; why?: string } {
  if (!step.action) return { ok: false };
  if (role === 'leser') return { ok: false, why: 'Leser haben nur Lesezugriff.' };
  if (role === 'leitung') return { ok: true };
  if (step.dept !== dept) return { ok: false, why: `Zuständig: ${step.dept}. Wechsle oben die Abteilung, um diesen Schritt auszuführen.` };
  if (role === 'melder' && (step.action === 'starten' || step.action === 'abschliessen' || step.action === 'anfordern') && !step.byStore) return { ok: false, why: 'Prüfentscheidungen trifft ein Bearbeiter (QS/TE).' };
  return { ok: true };
}

// ---------------------------------------------------------------------------------------
// Toleranztabellen – Startwerte ISO 2768-1 (Allgemeintoleranzen). Alles editierbar und versioniert über den Audit-Trail.
const LIN_RANGES: [number, number][] = [[0.5, 3], [3, 6], [6, 30], [30, 120], [120, 400], [400, 1000], [1000, 2000], [2000, 4000]];
const LIN: Record<string, (number | null)[]> = {
  f: [0.05, 0.05, 0.1, 0.15, 0.2, 0.3, 0.5, null],
  m: [0.1, 0.1, 0.2, 0.3, 0.5, 0.8, 1.2, 2],
  c: [0.2, 0.3, 0.5, 0.8, 1.2, 2, 3, 4],
  v: [null, 0.5, 1, 1.5, 2.5, 4, 6, 8],
};
const RAD_RANGES: [number, number][] = [[0.5, 3], [3, 6], [6, 99999]];
const RAD: Record<string, number[]> = { f: [0.2, 0.5, 1], m: [0.2, 0.5, 1], c: [0.4, 1, 2], v: [0.4, 1, 2] };
const ANG_RANGES: [number, number][] = [[0, 10], [10, 50], [50, 120], [120, 400], [400, 99999]];
const ANG: Record<string, number[]> = { // in Grad (1° 30' = 1,5°)
  f: [1, 0.5, 20 / 60, 10 / 60, 5 / 60], m: [1, 0.5, 20 / 60, 10 / 60, 5 / 60], c: [1.5, 1, 0.5, 0.25, 10 / 60], v: [3, 2, 1, 0.5, 20 / 60],
};
const CLS_NAME: Record<string, string> = { f: 'fein', m: 'mittel', c: 'grob', v: 'sehr grob' };

const mk = (ranges: [number, number][], vals: (number | null)[]): NormRow[] =>
  ranges.flatMap(([from, to], i) => (vals[i] == null ? [] : [{ id: uid(), from, to, plus: vals[i] as number, minus: -(vals[i] as number) }]));

export function seedNorms(now: string): NormTable[] {
  const out: NormTable[] = [];
  for (const c of ['f', 'm', 'c', 'v']) {
    out.push({ id: `iso2768-${c}-lin`, code: 'ISO 2768', cls: c, title: `ISO 2768-1 · Toleranzklasse ${c} (${CLS_NAME[c]}) – Längenmaße`, kind: 'linear', lookup: 'nennmass', crit2Label: '', rows: mk(LIN_RANGES, LIN[c]), note: 'Längenmaße außer Rundungshalbmesser und Fasen. Unter 0,5 mm: Toleranz direkt am Maß angeben.', source: 'ISO 2768-1:1989 – Werte vor Einsatz gegen eure Normausgabe prüfen', active: true, updatedAt: now });
    out.push({ id: `iso2768-${c}-rad`, code: 'ISO 2768', cls: c, title: `ISO 2768-1 · Klasse ${c} – Rundungshalbmesser und Fasenhöhen`, kind: 'radius', lookup: 'nennmass', crit2Label: '', rows: mk(RAD_RANGES, RAD[c]), note: '', source: 'ISO 2768-1:1989 – Werte vor Einsatz prüfen', active: true, updatedAt: now });
    out.push({ id: `iso2768-${c}-ang`, code: 'ISO 2768', cls: c, title: `ISO 2768-1 · Klasse ${c} – Winkelmaße (nach Länge des kürzeren Schenkels)`, kind: 'winkel', lookup: 'schenkel', crit2Label: '', rows: mk(ANG_RANGES, ANG[c]), note: 'Abmaße in Grad (0,5° = 30′). Bereich nach Länge des kürzeren Schenkels in mm.', source: 'ISO 2768-1:1989 – Werte vor Einsatz prüfen', active: true, updatedAt: now });
  }
  out.push({ id: 'en755-9-lin', code: 'EN 755-9', cls: '', title: 'EN 755-9 · Strangpressprofile Aluminium – Querschnittsmaße', kind: 'linear', lookup: 'nennmass', crit2Label: 'Umschreibender Kreis CD [mm]', rows: [], note: 'Toleranz hängt vom Nennmaß UND vom umschreibenden Kreis (CD) ab, teils auch von Legierungsgruppe und Hohl-/Vollmaß. Werte bitte aus eurer gekauften Normausgabe übernehmen (urheberrechtlich geschützt – nicht mitgeliefert).', source: 'Werkseingabe ausstehend', active: false, updatedAt: now });
  out.push({ id: 'iso20457', code: 'DIN ISO 20457', cls: '', title: 'DIN ISO 20457 · Kunststoff-Formteile (Nachfolger von DIN 16901 / DIN 16742)', kind: 'linear', lookup: 'nennmass', crit2Label: '', rows: [], note: 'Toleranzgruppe je Werkstoff/Fertigung. Werte aus der Normausgabe eintragen.', source: 'Werkseingabe ausstehend', active: false, updatedAt: now });
  return out;
}

/** Allgemeintoleranz-Angabe aus Zeichnung erkennen: „ISO 2768-mK“, „DIN ISO 2768 m“, „EN 755-9“ … */
export function parseGeneralTol(s: string): { code: string; cls: string } | null {
  const t = s.toUpperCase().replace(/\s+/g, ' ');
  const iso = t.match(/2768\s*-?\s*1?\s*-?\s*([FMCV])([HKL])?\b/);
  if (/2768/.test(t)) return iso ? { code: 'ISO 2768', cls: iso[1].toLowerCase() } : { code: 'ISO 2768', cls: '' };
  if (/755\s*-?\s*9/.test(t)) return { code: 'EN 755-9', cls: '' };
  if (/20457|16901|16742/.test(t)) return { code: 'DIN ISO 20457', cls: '' };
  return null;
}
export const GENERAL_TOL_OPTIONS = ['ISO 2768-f', 'ISO 2768-m', 'ISO 2768-c', 'ISO 2768-v', 'EN 755-9', 'DIN ISO 20457'];

export interface Lookup { plus: number; minus: number; ref: string }
/** Toleranz-Fallback: kein Toleranzwert am Maß → Allgemeintoleranz der Zeichnung in den Toleranztabellen nachschlagen. */
export function lookupTol(norms: NormTable[], general: string, kind: DimKind, nominal: number | null, leg: number | null, crit2: number | null): Lookup | { error: string } {
  const g = parseGeneralTol(general);
  if (!g) return { error: 'Keine Allgemeintoleranz im Schriftfeld erkannt – bitte im Kopf auswählen.' };
  const t = norms.find((n) => n.code === g.code && (n.cls === g.cls || !g.cls && !n.cls) && n.kind === kind);
  if (!t) return { error: `Im Toleranztabellen gibt es keine Tabelle „${general}“ für ${kind === 'winkel' ? 'Winkel' : kind === 'radius' ? 'Radien/Fasen' : 'Längenmaße'}.` };
  if (!t.active || !t.rows.length) return { error: `Tabelle „${t.title}“ ist noch leer / inaktiv – Werte in den Toleranztabellen nachtragen.` };
  const v = t.lookup === 'schenkel' ? leg : nominal;
  if (v == null || !isFinite(v)) return { error: t.lookup === 'schenkel' ? 'Für Winkel die Länge des kürzeren Schenkels eintragen.' : 'Soll-Maß fehlt.' };
  if (t.lookup === 'nennmass' && t.code === 'ISO 2768' && v < 0.5) return { error: 'Nennmaße unter 0,5 mm: ISO 2768 gilt nicht – Toleranz direkt angeben.' };
  const hit = t.rows.find((r) => (v > r.from || (r.from === t.rows[0].from && v >= r.from)) && v <= r.to && (r.c2From == null || crit2 == null || (crit2 > r.c2From && crit2 <= (r.c2To ?? Infinity))));
  if (!hit) return { error: `Kein Bereich in „${t.title}“ für ${fmtNum(v)}${t.crit2Label && crit2 == null ? ` (${t.crit2Label} im Kopf eintragen)` : ''}.` };
  const rng = `${fmtNum(hit.from)}${hit.to >= 99999 ? ' und mehr' : ` bis ${fmtNum(hit.to)}`}`;
  return { plus: hit.plus, minus: hit.minus, ref: `${t.code}${t.cls ? '-' + t.cls : ''}: ${t.lookup === 'schenkel' ? 'Schenkel ' : ''}${rng} → ${fmtTol(hit.plus, hit.minus)}` };
}

// ---------------------------------------------------------------------------------------
// Zahlen: Komma und Punkt akzeptieren
export const parseNum = (s: string): number | null => {
  const t = s.trim().replace(/\s/g, '').replace('±', '').replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return isFinite(n) ? n : null;
};
export const fmtNum = (n: number | null | undefined, d = 3) => (n == null || !isFinite(n) ? '' : String(Math.round(n * 10 ** d) / 10 ** d).replace('.', ','));
export const fmtTol = (p: number | null, m: number | null) => (p != null && m != null && Math.abs(p + m) < 1e-9 ? `±${fmtNum(p)}` : `${p != null && p >= 0 ? '+' : ''}${fmtNum(p)} / ${m != null && m > 0 ? '+' : ''}${fmtNum(m)}`);

/** Gleiche Logik wie Spalten F/G/H im FB-MP-01: Abweichung = IST − SOLL; CONFORM wenn Tol[−] ≤ Abw ≤ Tol[+] */
export function evalRow(r: Pick<MassRow, 'nominal' | 'plus' | 'minus' | 'ist'>): { dev: number | null; over: number | null; verdict: '' | 'CONFORM' | 'NON-CONFORM' } {
  if (r.nominal == null || r.ist == null) return { dev: null, over: null, verdict: '' };
  const dev = Math.round((r.ist - r.nominal) * 1e6) / 1e6;
  if (r.plus == null || r.minus == null) return { dev, over: null, verdict: '' };
  const eps = 1e-9;
  if (dev <= r.plus + eps && dev >= r.minus - eps) return { dev, over: null, verdict: 'CONFORM' };
  return { dev, over: Math.round((dev > r.plus ? dev - r.plus : dev - r.minus) * 1e6) / 1e6, verdict: 'NON-CONFORM' };
}

export function protocolSummary(p: MassProtokoll) {
  const rows = p.rows;
  const drafts = rows.filter((r) => r.ai && !r.confirmed).length;
  const noTol = rows.filter((r) => r.plus == null || r.minus == null || r.nominal == null).length;
  const measured = rows.filter((r) => r.ist != null).length;
  const nok = rows.filter((r) => evalRow(r).verdict === 'NON-CONFORM');
  const nokOpen = nok.filter((r) => r.release !== 'sonder');
  return { total: rows.length, drafts, noTol, measured, nok: nok.length, nokOpen: nokOpen.length, complete: rows.length > 0 && measured === rows.length };
}

export const emptyRow = (nr: number, p: Partial<MassRow> = {}): MassRow => ({
  id: uuid(), nr, feature: '', kind: 'linear', nominal: null, plus: null, minus: null, tolSource: '', normRef: '', fit: '', leg: null, special: '',
  ai: false, confirmed: true, ist: null, gauge: '', remark: '', release: '', ...p,
});

/** Wendet die Fallback-Logik auf eine Zeile an (nur wenn am Maß keine eigene Toleranz steht). */
export function applyFallback(r: MassRow, norms: NormTable[], general: string, crit2: number | null): MassRow {
  if (r.tolSource === 'zeichnung' || r.tolSource === 'manuell') return r;
  if (r.fit) return { ...r, plus: null, minus: null, tolSource: '', normRef: `Passung ${r.fit}: Abmaße nach ISO 286 bitte direkt eintragen` };
  const l = lookupTol(norms, general, r.kind, r.nominal, r.leg, crit2);
  if ('error' in l) return { ...r, plus: null, minus: null, tolSource: '', normRef: l.error };
  return { ...r, plus: l.plus, minus: l.minus, tolSource: 'norm', normRef: l.ref };
}

// ---------------------------------------------------------------------------------------
// CSV (ERP-Export) – Trennzeichen ; oder , · Spalten über Synonyme erkannt
export const CSV_FIELDS = [
  { key: 'orderNo', label: 'Bestellnummer', syn: ['bestellnr', 'bestellnummer', 'bestellung', 'order', 'po'] },
  { key: 'articleNo', label: 'Artikelnummer', syn: ['artikelnr', 'artikelnummer', 'artnr', 'art.nr', 'material'] },
  { key: 'article', label: 'Bezeichnung', syn: ['bezeichnung', 'artikel', 'artikelbezeichnung', 'text', 'kurztext'] },
  { key: 'supplier', label: 'Lieferant', syn: ['lieferant', 'kreditor', 'supplier', 'lieferantname'] },
  { key: 'qty', label: 'Menge', syn: ['menge', 'bestellmenge', 'qty', 'anzahl'] },
  { key: 'unit', label: 'Einheit', syn: ['einheit', 'me', 'unit'] },
  { key: 'expected', label: 'Liefertermin', syn: ['liefertermin', 'termin', 'lieferdatum', 'wunschtermin'] },
  { key: 'cat', label: 'Prüfkategorie', syn: ['kategorie', 'prüfkategorie', 'pruefkategorie', 'prüfart', 'pruefart', 'szenario'] },
  { key: 'lagerort', label: 'Lagerort', syn: ['lagerort', 'lager', 'werk'] },
] as const;
export type CsvKey = (typeof CSV_FIELDS)[number]['key'];

export function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/)[0] ?? '';
  const sep = (first.match(/;/g)?.length ?? 0) >= (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = []; let row: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; continue; }
    if (c === '"') q = true; else if (c === sep) { row.push(cur); cur = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; } else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
export function mapHeader(h: string[]): Partial<Record<CsvKey, number>> {
  const m: Partial<Record<CsvKey, number>> = {};
  h.forEach((x, i) => {
    const k = x.trim().toLowerCase().replace(/[\s_]/g, '');
    for (const f of CSV_FIELDS) if (m[f.key] === undefined && f.syn.some((s) => k === s.replace(/\s/g, ''))) m[f.key] = i;
  });
  return m;
}
export const parseDate = (s: string): string => {
  const t = s.trim();
  const de = t.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$/);
  if (de) return `${de[3].length === 2 ? '20' + de[3] : de[3]}-${de[2].padStart(2, '0')}-${de[1].padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : '';
};
/** Lagerort aus CSV-Text: Kürzel oder Name (Groß/klein egal), sonst erster aktiver Lagerort */
export const parseLagerort = (s: string, list: StorageLocation[]): Lagerort => {
  const t = s.trim().toUpperCase();
  const act = list.filter((l) => l.active);
  return (act.find((l) => l.code === t) ?? act.find((l) => t && l.name.toUpperCase().includes(t)) ?? act.find((l) => t && t.includes(l.name.toUpperCase())) ?? act[0] ?? list[0]).code;
};
export const CSV_TEMPLATE = 'Bestellnummer;Artikelnummer;Bezeichnung;Lieferant;Menge;Einheit;Liefertermin;Kategorie;Lagerort\n4500123456;200410;Querlenker QL-4 Rohteil (geschmiedet);Metallbau Nord GmbH;120;Stk;24.11.2026;C;LA\n4500123457;200877;Kunststoff-Kabelclip G-12;Kunststofftechnik Süd KG;5000;Stk;26.11.2026;E;LB\n';

export const toCsv = (rows: (string | number)[][]) => '﻿' + rows.map((r) => r.map((x) => { const s = String(x ?? ''); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(';')).join('\r\n');
export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Kurzbeschreibung einer Ausrichtung für Audit-Trail und Anzeige */
export function alignText(a: MassAlign): string {
  const mir = a.mirror ? ', gespiegelt' : '';
  if (a.method === 'fit') return `Best-Fit aus ${a.soll.length} Punktpaaren, Rest RMS ${fmtNum(a.rms ?? 0, 4)} mm / max ${fmtNum(a.max ?? 0, 4)} mm${mir}`;
  return `2-Punkt-Ausrichtung${typeof a.dl === 'number' ? `, Längenabweichung ${fmtNum(a.dl, 3)} %` : ''}${mir}`;
}
/** Kurzbeschreibung einer Markierung (Audit-Trail, Liste) */
export function markupText(m: Pick<MassMarkup, 'kind' | 'text' | 'src' | 'page'>): string {
  const what = m.kind === 'text' ? `Text „${m.text.length > 60 ? `${m.text.slice(0, 59)}…` : m.text}“` : MARK_KIND_LABEL[m.kind];
  return `${what}${m.src === 'pdf' ? ` (Seite ${m.page ?? 1})` : ''}`;
}
