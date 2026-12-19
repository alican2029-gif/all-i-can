// Querschnitts-Intelligenz: Fehlerart aus Freitext, Entdeckungsort-Analyse, Ishikawa aus der Historie,
// 8D→FMEA-Abgleich und Skip-Lot (dynamisierte Wareneingangsprüfung). Alles regelbasiert und nachvollziehbar;
// über n8n kann später ein Sprachmodell dieselben Schnittstellen bedienen. Ergebnisse sind immer nur Vorschläge.
import { M7, type Analysis, type Defect, type FmeaRow, type M7Cat, type PruefAuftrag } from '../types';
import { norm, stems } from './faultCatalog';
import { directionReasons } from './directionLogic';
import { activeLabelFor, defectLocKey, defectTypeKey, isCustomerLoc, isLateLoc, labelOfKey, pickItems } from './picklists';

// ---- Fehlerart aus Beschreibung ------------------------------------------------------------------
const TYPE_RULES: [RegExp, string][] = [
  [/kratz|riefe|schramme|scheuer/, 'Oberflächenfehler (Kratzer)'],
  [/ma(ss|ß)|zu kurz|zu lang|zu breit|abweich|toleranz|lochbild|spaltma|versatz|länge|laenge/, 'Maßabweichung'],
  [/lack|beschicht|pulver|farb|ral|blase|abplatz|glanz|haftung/, 'Beschichtungsfehler'],
  [/grat|scharfkant|kante/, 'Grat / Kantenfehler'],
  [/verbogen|verzug|verzogen|delle|knick|verform|wellig/, 'Verformung / Verzug'],
  [/schmutz|verunrein|öl|oel|span|staub|fleck/, 'Verunreinigung'],
  [/etikett|kennzeich|beschrift|falscher artikel|verwechs/, 'Falsche Kennzeichnung'],
  [/motor|antrieb|getriebe|welle|lagerstelle|schwergäng|schwergaeng|klemm|reagiert nicht|ohne funktion|funktion|steuerung|taster|funk/, 'Funktionsfehler (Mechanik / Antrieb)'],
  [/montage|falsch montiert|verschraub|schraube locker|nicht eingerastet|dichtung|falsch eingebaut/, 'Montagefehler'],
  [/fehlt|fehlteil|unvollständig|unvollstaendig|vergessen|nicht im lieferumfang/, 'Fehlteile / Vollständigkeit'],
  [/transport|verpackung|anlieferung beschädigt|anlieferung beschaedigt|gestell/, 'Transport- / Verpackungsschaden'],
  [/riss|bruch|gebrochen|porös|poroes|lunker|material/, 'Materialfehler'],
];
export function classifyErrorType(text: string): { type: string; hits: string[] } | null {
  const t = text.toLowerCase();
  const scored = TYPE_RULES.map(([re, type]) => ({ type, hits: (t.match(new RegExp(re.source, 'g')) ?? []) as string[] })).filter((x) => x.hits.length).sort((a, b) => b.hits.length - a.hits.length);
  // Regeln nennen Startnamen – auf den heutigen Namen der Firma abbilden; deaktivierte oder entfernte Arten nicht vorschlagen
  const best = scored.map((x) => ({ ...x, type: activeLabelFor('fehlerarten', x.type) })).find((x) => x.type);
  return best ? { type: best.type, hits: Array.from(new Set(best.hits)) } : null;
}

// ---- Entdeckungsort entlang des Prozesses --------------------------------------------------------
/** Zeilen in Prozess-Reihenfolge der Auswahlliste „Fehlerorte“; spät/beim Kunden kommt aus deren Merkmalen */
export function detection(defects: Defect[]) {
  const total = defects.length || 1;
  const count = new Map<string, number>();
  for (const d of defects) { const k = defectLocKey(d); if (k) count.set(k, (count.get(k) ?? 0) + 1); }
  const items = pickItems('fehlerorte');
  const known = items.filter((i) => i.active || count.has(i.id)).map((i) => ({ key: i.id, loc: i.label, n: count.get(i.id) ?? 0, late: !!i.flags?.includes('late'), customer: !!i.flags?.includes('customer') }));
  const other = [...count.keys()].filter((k) => k.startsWith('text:')).map((k) => ({ key: k, loc: labelOfKey('fehlerorte', k), n: count.get(k) ?? 0, late: false, customer: false }));
  const rows = [...known, ...other];
  const late = defects.filter((d) => isLateLoc(d)).length;
  const customer = defects.filter((d) => isCustomerLoc(d)).length;
  const internal = defects.filter((d) => !isCustomerLoc(d));
  const lateInternal = internal.filter((d) => isLateLoc(d)).length;
  return { rows, latePct: (late * 100) / total, customerPct: (customer * 100) / total, lateInternalPct: internal.length ? (lateInternal * 100) / internal.length : 0, internal: internal.length };
}

// ---- KPI-Trend: letzte 30 Tage gegen die 30 Tage davor -------------------------------------------
export function trend30<T>(items: T[], date: (x: T) => string, now = Date.now()) {
  const d30 = now - 30 * 86400000; const d60 = now - 60 * 86400000;
  const cur = items.filter((x) => { const t = new Date(date(x)).getTime(); return t > d30 && t <= now; }).length;
  const prev = items.filter((x) => { const t = new Date(date(x)).getTime(); return t > d60 && t <= d30; }).length;
  return { cur, prev, delta: cur - prev };
}

// ---- Ishikawa: typische Ursachen aus früheren Analysen -------------------------------------------
export interface HistCause { cat: M7Cat; text: string; n: number; confirmed: number; from: string[] }
export function historicalCauses(analyses: Analysis[], defects: Defect[], current: Analysis): HistCause[] {
  const me = defects.find((d) => d.id === current.defectId);
  if (!me) return [];
  const myKey = me.fehlerbild?.trim() ? norm(me.fehlerbild) : '';
  const mine = new Set(M7.flatMap((c) => current.ishikawa[c].map((x) => `${c}|${norm(x.text)}`)));
  const m = new Map<string, HistCause>();
  for (const a of analyses) {
    if (a.id === current.id) continue;
    const d = defects.find((x) => x.id === a.defectId);
    if (!d) continue;
    const same = defectTypeKey(d) === defectTypeKey(me) || (myKey && norm(d.fehlerbild ?? '') === myKey);
    if (!same) continue;
    for (const c of M7) for (const x of a.ishikawa[c]) {
      if (!(x.eval === 'bestaetigt' || x.eval === 'wahrscheinlich' || x.likely)) continue;
      const k = `${c}|${norm(x.text)}`;
      if (mine.has(k)) continue;
      const e = m.get(k) ?? { cat: c, text: x.text, n: 0, confirmed: 0, from: [] };
      e.n += 1; if (x.eval === 'bestaetigt') e.confirmed += 1; if (!e.from.includes(a.nr)) e.from.push(a.nr);
      m.set(k, e);
    }
  }
  return [...m.values()].sort((a, b) => b.confirmed - a.confirmed || b.n - a.n).slice(0, 8);
}

// ---- 8D → FMEA: passt die neue Ursache zu einer bestehenden Fehlerkette? ---------------------------
export function similarFmea(rows: FmeaRow[], text: string, extra = ''): { row: FmeaRow; score: number }[] {
  const t = stems(`${text} ${extra}`);
  if (!t.size) return [];
  return rows.map((r) => {
    const s = stems(`${r.cause} ${r.failureMode ?? ""} ${r.step}`);
    let i = 0; s.forEach((x) => { if (t.has(x)) i++; });
    return { row: r, score: s.size ? i / Math.min(s.size, t.size) : 0 };
  }).filter((x) => x.score >= 0.34).sort((a, b) => b.score - a.score).slice(0, 3);
}
/** Vorschlag für Auftreten A: Fehler ist real aufgetreten → mindestens 2 Stufen höher, max. 10 */
export const proposeA = (a: number) => Math.min(10, Math.max(a + 2, 5));

// ---- Skip-Lot (dynamisierte Prüfung, angelehnt an ISO 2859-3) -------------------------------------
export const SKIP_AFTER = 10; // Lieferungen in Folge i.O.
export const SKIP_EVERY = 5;  // dann nur jede 5. Lieferung prüfen
export const SKIP_CATS = new Set(['L', 'H']); // nur fortlaufende Prüfungen – nie Muster/Serienfreigabe/Sonderfall
export function skipLot(orders: PruefAuftrag[], o: PruefAuftrag): { eligible: boolean; streak: number; skippedSince: number; reason: string } {
  if (!SKIP_CATS.has(o.cat)) return { eligible: false, streak: 0, skippedSince: 0, reason: 'Skip-Lot nur bei fortlaufender Prüfung (Kategorie L/H).' };
  const hist = orders.filter((x) => x.id !== o.id && x.supplier === o.supplier && x.articleNo === o.articleNo && x.result && x.createdAt < o.createdAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  let streak = 0; let skippedSince = 0; let counting = true;
  for (const x of hist) {
    if (x.result !== 'io') break;
    streak++;
    if (counting) { if (x.skipLot) skippedSince++; else counting = false; }
  }
  if (streak < SKIP_AFTER) return { eligible: false, streak, skippedSince, reason: `${streak} von ${SKIP_AFTER} Lieferungen in Folge i.O. – normale Prüfung.` };
  if (skippedSince >= SKIP_EVERY - 1) return { eligible: false, streak, skippedSince, reason: `Die letzten ${skippedSince} Lieferungen wurden übersprungen – diese wird geprüft (jede ${SKIP_EVERY}. Lieferung).` };
  return { eligible: true, streak, skippedSince, reason: `${streak} Lieferungen in Folge i.O. → reduzierte Prüfung: nur jede ${SKIP_EVERY}. Lieferung prüfen.` };
}

// ---- Einstufung einer Meldung: welcher Weg passt? (regelbasiert, immer nur Empfehlung) ----
export type TriagePath = 'sofort' | 'kurz' | '8d';
export function triage(d: Defect, all: Defect[], opts: { fmeaHigh?: boolean } = {}): { path: TriagePath; reasons: string[]; repeats: number } {
  const since = new Date(Date.now() - 90 * 86400000).toISOString();
  const key = (x: Defect) => (x.article ?? '').trim().toLowerCase().split(/[\s,–-]+/).slice(0, 2).join(' ');
  const repeats = all.filter((x) => x.id !== d.id && x.createdAt >= since && defectTypeKey(x) === defectTypeKey(d) && key(x) === key(d)).length;
  const r8: string[] = [];
  if (d.origin === 'reklamation' && !d.direction) r8.push('Kundenreklamation – der Kunde erwartet in der Regel einen 8D-Bericht');
  const dr = directionReasons(d, repeats, !!opts.fmeaHigh);   // AP 5.1a: Richtung kunde/lieferant, FMEA-Risiko
  r8.push(...dr.r8);
  if (repeats >= 3) r8.push(`Wiederholfehler: ${repeats} ähnliche Meldungen in 90 Tagen`);
  if (d.blocked && (d.qty ?? 0) >= 50) r8.push(`Ware gesperrt und große Menge (${d.qty} Stück)`);
  if (r8.length) return { path: '8d', reasons: r8, repeats };
  const rk: string[] = [...dr.rk];
  if (repeats >= 1) rk.push(`${repeats} ähnliche Meldung${repeats === 1 ? '' : 'en'} in 90 Tagen – Ursache klären, bevor es öfter passiert`);
  if (d.blocked) rk.push('Ware wurde gesperrt – Ursache und Maßnahme festhalten');
  if (rk.length) return { path: 'kurz', reasons: rk, repeats };
  return { path: 'sofort', reasons: ['Einzelfall, keine Sperre, kein Kundenbezug'], repeats };
}
