// Beispieldaten Produkt-Pareto: Kundenreklamationen (mit Lieferdatum) und Liefermengen je Quartal.
import type { AppState, Defect, Delivery, Measure, ParetoSheet } from '../types';
import { SEED_GROUPS, sheetId } from './paretoLogic';
import { SEED_CATALOG } from './faultCatalog';

const Y = new Date().getFullYear();
const now = new Date();
// deterministischer Zufall, damit die Demo immer gleich aussieht
function rng(seed: number) { let s = seed; return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }; }

const ERRTYPE: Record<string, string> = {
  'Gehäuse verkratzt': 'Oberflächenfehler (Kratzer)', 'Dichtung fehlt / verrutscht': 'Montagefehler', 'Welle schwergängig': 'Funktionsfehler (Mechanik / Antrieb)',
  'Bohrbild / Länge falsch': 'Maßabweichung', 'Baugruppe ohne Funktion': 'Funktionsfehler (Mechanik / Antrieb)', 'Fehlteile / Zubehör fehlt': 'Fehlteile / Vollständigkeit',
  'Transportschaden (Delle, Knick)': 'Transport- / Verpackungsschaden', 'Farbabweichung RAL': 'Beschichtungsfehler', 'Querlenker verbogen': 'Verformung / Verzug',
  'Oberfläche verkratzt': 'Oberflächenfehler (Kratzer)', 'Lagerstelle klemmt': 'Funktionsfehler (Mechanik / Antrieb)', 'Spaltmaß Deckel zu groß': 'Maßabweichung',
  'Oberfläche Lunker / Poren': 'Materialfehler', 'Gehäuse zerkratzt (Sichtseite)': 'Oberflächenfehler (Kratzer)', 'Dichtung kaputt': 'Montagefehler',
};
type Spec = [string, number][];
const SPEC: Record<string, Spec> = {
  GG: [['Gehäuse verkratzt', 9], ['Dichtung fehlt / verrutscht', 6], ['Welle schwergängig', 4], ['Bohrbild / Länge falsch', 3], ['Baugruppe ohne Funktion', 3], ['Fehlteile / Zubehör fehlt', 2], ['Transportschaden (Delle, Knick)', 2], ['Farbabweichung RAL', 1]],
  QL: [['Oberfläche verkratzt', 4], ['Baugruppe ohne Funktion', 4], ['Querlenker verbogen', 3], ['Fehlteile / Zubehör fehlt', 2], ['Transportschaden (Delle, Knick)', 1]],
  AW: [['Lagerstelle klemmt', 5], ['Baugruppe ohne Funktion', 3], ['Farbabweichung RAL', 2], ['Fehlteile / Zubehör fehlt', 1]],
  OP: [['Oberfläche Lunker / Poren', 4], ['Spaltmaß Deckel zu groß', 3], ['Baugruppe ohne Funktion', 2], ['Transportschaden (Delle, Knick)', 2]],
};
const DESC: Record<string, string> = {
  'Gehäuse verkratzt': 'Kunde meldet Kratzer an mehreren Gehäusen im Sichtbereich, bereits beim Auspacken sichtbar.',
  'Dichtung fehlt / verrutscht': 'Deckeldichtung verrutscht, Gehäuse nicht dicht.',
  'Welle schwergängig': 'Getriebewelle lässt sich nur mit hohem Kraftaufwand drehen, knackt beim Anlauf.',
  'Bohrbild / Länge falsch': 'Bohrbild um 2 mm versetzt, Maß lt. Zeichnung korrekt erfasst.',
  'Baugruppe ohne Funktion': 'Baugruppe reagiert beim Funktionstest nicht, Spannung liegt an.',
  'Fehlteile / Zubehör fehlt': 'Montagebügel und Schrauben fehlen im Lieferumfang.',
  'Transportschaden (Delle, Knick)': 'Deckel mit Delle angeliefert, Verpackung an der Ecke beschädigt.',
  'Farbabweichung RAL': 'Farbton weicht sichtbar vom Bestand ab (RAL 7016).',
  'Querlenker verbogen': 'Querlenker verbogen, Achsgeometrie lässt sich nicht einstellen.',
  'Oberfläche verkratzt': 'Kratzer in der KTL-Beschichtung des Querlenkers.',
  'Lagerstelle klemmt': 'Antriebswelle klemmt in der Lagerstelle, Gelenk schwergängig.',
  'Spaltmaß Deckel zu groß': 'Spalt zwischen Pumpendeckel und Gehäuse ungleichmäßig, bis 2 mm.',
  'Oberfläche Lunker / Poren': 'Lunker und Poren an der Gussoberfläche im unteren Drittel.',
};

function dateIn(year: number, r: () => number, maxIso: string): string {
  const max = new Date(maxIso).getTime();
  const start = new Date(year, 0, 5).getTime();
  return new Date(start + r() * (max - start)).toISOString().slice(0, 10);
}

export function seedComplaints(): Defect[] {
  const r = rng(42);
  const maxDel = new Date(now.getTime() - 20 * 86400000).toISOString();
  const out: Defect[] = [];
  let n = 0;
  const push = (group: string, fb: string | '', settlement: '' | 'kulanz' | 'verrechnet' = '') => {
    n += 1;
    const del = dateIn(Y, r, maxDel);
    const rep = new Date(new Date(del).getTime() + (10 + Math.floor(r() * 40)) * 86400000);
    const created = (rep > now ? now : rep).toISOString();
    out.push({
      id: `rk${n}`, nr: `RK-${Y}-${String(n).padStart(3, '0')}`, createdAt: created, reporterRole: 'bearbeiter', reporter: 'Kundendienst (Reklamation)',
      article: `${SEED_GROUPS.find((g) => g.code === group)?.name ?? group} – Kommission`, batch: `Kommission ${7012000 + Math.floor(r() * 900)}`,
      errorType: fb ? ERRTYPE[fb] ?? 'Sonstiges' : 'Sonstiges', location: 'Kundenreklamation', blocked: false, qty: 1 + Math.floor(r() * 3),
      description: fb ? (DESC[fb] ?? `${fb} – vom Kunden reklamiert.`) : 'Einzelfall ohne nähere Angabe des Kunden (Rückfrage läuft).', photos: [], status: r() < 0.85 ? 'freigegeben' : 'offen',
      origin: 'reklamation', productGroup: group, deliveryDate: del, fehlerbild: fb, settlement,
    });
  };
  for (const [g, spec] of Object.entries(SPEC)) {
    spec.forEach(([fb, k]) => { for (let i = 0; i < k; i++) push(g, fb); });
    push(g, ''); push(g, '');
  }
  push('GG', 'Gehäuse verkratzt', 'kulanz'); push('GG', 'Baugruppe ohne Funktion', 'verrechnet'); push('QL', 'Transportschaden (Delle, Knick)', 'kulanz');
  // Schreibvarianten (für die KI-Bereinigung) und ein Vorschlag für ein neues Fehlerbild
  push('GG', 'Gehäuse zerkratzt (Sichtseite)'); push('GG', 'Gehäuse zerkratzt (Sichtseite)'); push('GG', 'Dichtung kaputt');
  push('GG', ''); const prop = out[out.length - 1]; prop.fehlerbildProposal = 'Deckelschraube abgerissen'; prop.errorType = 'Montagefehler'; prop.description = 'Deckelschraube beim Anziehen abgerissen, Deckel lässt sich nicht mehr schließen.'; prop.status = 'offen';
  // Feste Lieferdaten für den Regelkreis-Demo: Dichtung GG (Maßnahme Ende Q2 erledigt, Fehler bleibt) / Funktion QL (wirkt)
  const fix = (g: string, fb: string, dates: string[], qty: number) => out.filter((d) => d.productGroup === g && d.fehlerbild === fb && !d.settlement).forEach((d, i) => {
    if (!dates[i]) return;
    d.deliveryDate = `${Y}-${dates[i]}`; d.qty = qty;
    const c = new Date(new Date(d.deliveryDate).getTime() + 20 * 86400000); d.createdAt = (c > now ? now : c).toISOString();
  });
  fix('GG', 'Dichtung fehlt / verrutscht', ['02-10', '03-05', '04-20', '05-25', '08-12', '09-03'], 2);
  fix('QL', 'Baugruppe ohne Funktion', ['01-20', '02-14', '03-02', '03-25'], 1);
  return out;
}

export function seedDeliveries(): Delivery[] {
  const r = rng(7);
  const out: Delivery[] = [];
  const curQ = Math.floor(now.getMonth() / 3) + 1;
  const base: Record<string, number> = { GG: 180, QL: 120, AW: 90, OP: 70 };
  let k = 0;
  for (const [g, lines] of Object.entries(base)) {
    for (let q = 1 as 1 | 2 | 3 | 4; q <= 4; q = (q + 1) as 1 | 2 | 3 | 4) {
      if (q > curQ) break;
      const cnt = Math.round(lines * (q === curQ ? 0.55 : 0.85 + r() * 0.3));
      for (let i = 0; i < cnt; i++) {
        k += 1;
        out.push({ id: `dl${k}`, year: Y, q, aufnr: String(7010000 + k), qty: 1 + Math.floor(r() * 9), artnr: String(300100 + Math.floor(r() * 40)), group: g });
      }
      if (q === 4) break;
    }
  }
  return out;
}

function seedSheets(): { sheets: ParetoSheet[]; measures: Measure[] } {
  const id = sheetId(Y, 'GG');
  const created = new Date().toISOString();
  const due = (d: number) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
  const measures: Measure[] = [
    { id: 'pm1', title: 'Pareto GG: Gehäuse verkratzt – Schutzfolie an Kontaktstellen, Verpackungsanweisung mit Fotos', owner: 'M. Muster (Technik)', due: due(30), done: false, doneAt: null, refType: 'pareto', refId: id, phase: 'Pareto', createdAt: created },
    { id: 'pm2', title: 'Pareto GG: Dichtung fehlt / verrutscht – Montagevorrichtung für den Dichtungssitz', owner: 'A. Beispiel (QS)', due: `${Y}-06-30`, done: true, doneAt: `${Y}-06-30`, refType: 'pareto', refId: id, phase: 'Pareto', createdAt: created },
    { id: 'pm3', title: `Pareto QL ${Y}: Baugruppe ohne Funktion – 100 %-Funktionsprüfung am Prüfstand`, owner: 'M. Muster (Technik)', due: `${Y}-05-15`, done: true, doneAt: `${Y}-05-15`, refType: 'pareto', refId: sheetId(Y, 'QL'), phase: 'Pareto', createdAt: created },
  ];
  const sheets: ParetoSheet[] = [{
    id, year: Y, group: 'GG', followUp: due(60), comment: 'Quartalsbesprechung Getriebegehäuse – Fokus Oberfläche und Dichtung.', limit: 1.5,
    items: {
      'Gehäuse verkratzt': { measure: 'Schutzfolie an Kontaktstellen, Verpackungsanweisung mit Fotos', improvement: 75, cause: 'Produktion / Montage', status: 'offen', owner: 'M. Muster (Technik)', due: due(30), measureId: 'pm1', updatedAt: created },
      'Dichtung fehlt / verrutscht': { measure: 'Montagevorrichtung für den Dichtungssitz', improvement: 75, cause: 'Produktion / Montage', status: 'abgeschlossen', owner: 'A. Beispiel (QS)', due: `${Y}-06-30`, measureId: 'pm2', updatedAt: `${Y}-06-30T12:00:00.000Z` },
    },
  }, {
    id: sheetId(Y, 'QL'), year: Y, group: 'QL', followUp: due(45), comment: '', limit: 1.5,
    items: { 'Baugruppe ohne Funktion': { measure: '100 %-Funktionsprüfung am Prüfstand vor Verpackung', improvement: 50, cause: 'Lieferant', status: 'abgeschlossen', owner: 'M. Muster (Technik)', due: `${Y}-05-15`, measureId: 'pm3', updatedAt: `${Y}-05-15T12:00:00.000Z` } },
  }];
  return { sheets, measures };
}

/** Ergänzt ältere Speicherstände um das Produkt-Pareto (nur beim ersten Mal Demo-Daten). */
export function withPareto(s: AppState): AppState {
  if (Array.isArray(s.paretoSheets)) return fixSeed({ ...s, productGroups: s.productGroups?.length ? s.productGroups : SEED_GROUPS, deliveries: s.deliveries ?? [], faultCatalog: s.faultCatalog ?? SEED_CATALOG, paretoReleases: s.paretoReleases ?? [] });
  const { sheets, measures } = seedSheets();
  return {
    ...s,
    productGroups: SEED_GROUPS,
    deliveries: seedDeliveries(),
    paretoSheets: sheets,
    faultCatalog: SEED_CATALOG,
    paretoReleases: [],
    defects: [...s.defects, ...seedComplaints().filter((d) => !s.defects.some((x) => x.id === d.id))],
    measures: [...s.measures, ...measures],
  };
}

/** Korrektur älterer Demo-Stände: Reklamationen wurden beim Kunden entdeckt (nicht in der Endkontrolle),
 *  Fehlerarten auf die erweiterte Liste abbilden. Betrifft nur die mitgelieferten Demo-Datensätze (rk…). */
function fixSeed(s: AppState): AppState {
  if (s.defects.every((d) => !/^rk\d+$/.test(d.id) || d.location === 'Kundenreklamation')) return s;
  return {
    ...s,
    defects: s.defects.map((d) => (/^rk\d+$/.test(d.id) ? { ...d, location: 'Kundenreklamation', errorType: d.fehlerbild && ERRTYPE[d.fehlerbild] ? ERRTYPE[d.fehlerbild] : d.fehlerbildProposal ? 'Funktionsfehler (Mechanik / Antrieb)' : d.errorType } : d)),
    faultCatalog: s.faultCatalog.map((e) => { const t = e.id.startsWith('fc-') ? ERRTYPE[e.name] : undefined; return t ? { ...e, errorType: t } : e; }),
  };
}
