// Beispieldaten Modul 6/7 – fiktive Muster Fertigung GmbH (Automobilzulieferer): fiktive Lieferanten und Zukaufteile.
import { DEFAULT_DEPARTMENTS, DEFAULT_LOCATIONS, type AppState, type MassProtokoll, type MassRow, type PruefAuftrag, type PruefKat, type PruefStage, type Lagerort } from '../types';
import { SEED_RULES, applyFallback, emptyRow, placeFor, ruleOf, seedNorms, targetFor } from './pruefLogic';
import { addDays } from './util';
import { locOf } from './masterData';

const L = (code: Lagerort) => locOf(DEFAULT_LOCATIONS, code);

const year = new Date().getFullYear();
const ago = (d: number, h = 9) => { const x = new Date(); x.setDate(x.getDate() - d); x.setHours(h, 15, 0, 0); return x.toISOString(); };

function order(n: number, cat: PruefKat, stage: PruefStage, p: Partial<PruefAuftrag>): PruefAuftrag {
  const rule = ruleOf(SEED_RULES, cat);
  const lo: Lagerort = p.lagerort ?? 'LA';
  const base: PruefAuftrag = {
    id: `pa${n}`, nr: `PA-${year}-${String(n).padStart(3, '0')}`, createdAt: ago(8 - n), source: 'manuell', cat, orderNo: `45001${23400 + n * 7}`, articleNo: '', article: '', supplier: '',
    qty: null, unit: 'Stk', expected: addDays(n - 4), lagerort: lo, requester: 'Einkauf – K. Vorlage', note: '', reportId: null, stage, stageAt: ago(Math.max(0, 5 - n)),
    due: stage === 'bestellt' ? '' : addDays(rule.dueDays - (6 - n)), bookedPlace: stage === 'bestellt' ? '' : placeFor(rule, L(lo)), request: null, handoverQty: '',
    result: '', resultNote: '', protocolId: null, defectId: null, finalPlace: '',
  };
  return { ...base, ...p };
}

/** Historie für Skip-Lot: 11 Lieferungen O-Ringe in Folge i.O. */
export function seedSkipHistory(): PruefAuftrag[] {
  return Array.from({ length: 11 }, (_, i) => {
    const o = order(100 + i, 'L', 'umgebucht', { articleNo: '200130', article: 'O-Ring OR-20 (FKM)', supplier: 'Dichtungstechnik Mitte GmbH', qty: 4000, unit: 'Stk', result: 'io', resultNote: 'Shore-Härte und Schnurstärke i.O.', finalPlace: targetFor(L('LA'), true), request: { length: '1000', count: '3' } });
    return { ...o, id: `pah${i + 1}`, nr: `PA-${year}-H${String(i + 1).padStart(2, '0')}`, createdAt: ago(100 - i * 8), stageAt: ago(98 - i * 8), due: '' };
  });
}

export function seedOrders(): PruefAuftrag[] {
  return [
    order(1, 'C', 'bestellt', { articleNo: '200245', article: 'Präzisionsstahlrohr R-40, 6000 mm', supplier: 'Metallbau Nord GmbH', qty: 120, expected: addDays(1), note: 'Neues Strangpresswerkzeug beim Lieferanten.' }),
    order(2, 'A', 'an_pruefstelle', { articleNo: '200512', article: 'Motorhalter MH-1 (Alu-Druckguss)', supplier: 'Gusswerk Ost AG', qty: 50, handoverQty: '5 Stk.', protocolId: 'mp1', stage: 'in_pruefung' }),
    order(3, 'S', 'eingegangen', { articleNo: '200388', article: 'Stanzteil Halteklammer K-4', supplier: 'Stanztechnik West GmbH', qty: 2000, reportId: 'r2', note: 'Sonderprüfung Lochbild nach 8D – Stanzwerkzeug überarbeitet.' }),
    order(4, 'G', 'abgeschlossen', { articleNo: '200702', article: 'Hitzeschutzblech HB-80, beschichtet', supplier: 'Oberflächentechnik Süd KG', qty: 300, lagerort: 'HRL', result: 'io', resultNote: 'Gitterschnitt Gt 0, Haftung i.O., Schichtdicke 68–79 µm.', finalPlace: targetFor(L('HRL'), true) }),
    order(5, 'E', 'umgebucht', { articleNo: '200877', article: 'Kunststoff-Kabelclip G-12 (Spritzguss)', supplier: 'Kunststofftechnik Süd KG', qty: 5000, lagerort: 'LB', result: 'io', resultNote: 'Maße und Optik i.O.', finalPlace: targetFor(L('LB'), true) }),
    order(6, 'L', 'angefordert', { articleNo: '200130', article: 'O-Ring OR-20 (FKM)', supplier: 'Dichtungstechnik Mitte GmbH', qty: 4000, unit: 'Rollen', request: { length: '1000', count: '3' } }),
    order(7, 'X', 'keine_pruefung', { articleNo: '200245', article: 'Präzisionsstahlrohr R-40, 6000 mm (2. Lieferant)', supplier: 'Profilwerk Nord AG', qty: 200, bookedPlace: '' }),
    order(8, 'B', 'eingegangen', { articleNo: '200990', article: 'Biegeteil Auspuffhalter KB-35 (Folgewerkzeug)', supplier: 'Stanztechnik West GmbH', qty: 80, lagerort: 'LB', due: addDays(-2), stageAt: ago(4) }),
  ];
}

const row = (nr: number, p: Partial<MassRow>) => emptyRow(nr, p);

export function seedProtocols(s: Pick<AppState, 'norms'>): MassProtokoll[] {
  const g = 'ISO 2768-m';
  const rows: MassRow[] = [
    row(1, { feature: 'Gesamtlänge', nominal: 80, ist: 80.12, gauge: 'Messschieber MS-07' }),
    row(2, { feature: 'Breite', nominal: 40, ist: 39.86, gauge: 'Messschieber MS-07' }),
    row(3, { feature: 'Wandstärke', nominal: 3, plus: 0, minus: -0.1, tolSource: 'zeichnung', ist: 2.95, gauge: 'Bügelmessschraube BM-02' }),
    row(4, { feature: 'Lochabstand', nominal: 60, plus: 0.1, minus: -0.1, tolSource: 'zeichnung', ist: 60.14, gauge: 'Messschieber MS-07', special: 'kunde', remark: 'Funktionsmaß Lageraufnahme' }),
    row(5, { feature: 'Bohrung Ø', nominal: 6.5, plus: 0.2, minus: 0, tolSource: 'zeichnung', ist: 6.58, gauge: 'Grenzlehrdorn 6,5' }),
    row(6, { feature: 'Randabstand Bohrung', nominal: 10, ist: 10.05, gauge: 'Messschieber MS-07' }),
    row(7, { feature: 'Radius Außenkante', kind: 'radius', nominal: 2, ist: 2.1, gauge: 'Radienlehre' }),
    row(8, { feature: 'Schlitzbreite', nominal: 4.2, ist: 4.24, gauge: 'Messschieber MS-07' }),
    row(9, { feature: 'Abkantwinkel', kind: 'winkel', nominal: 90, leg: 15, ist: 90.3, gauge: 'Winkelmesser WM-01' }),
  ].map((r) => applyFallback(r, s.norms, g, null));
  return [{
    id: 'mp1', nr: `MP-${year}-001`, createdAt: ago(2), orderId: 'pa2', status: 'in_arbeit',
    artBez: 'Motorhalter MH-1', artNr: '200512', abteilung: 'TE', ersteller: 'A. Beispiel (QM)', pruefling: 'Muster 1 von 5', lieferant: 'Gusswerk Ost AG', datum: addDays(-1), detail: 'Erstmuster neues Werkzeug',
    drawingNo: 'Z-200512', drawingRev: 'C', generalTol: g, crit2: null, file: null, rows, signedBy: '', signedAt: '', hash: '',
  }];
}

/** Ergänzt ältere Speicherstände um Modul 6/7 (nur fehlende Teile). */
export function withPruef(s: AppState): AppState {
  const now = new Date().toISOString();
  const norms = Array.isArray(s.norms) && s.norms.length ? s.norms : seedNorms(now);
  const first = !Array.isArray(s.orders);
  // Stammdaten je Firma (Abteilungen, Lagerorte) – fehlen sie, kommen die Standardwerte. Unbekannte Altkürzel fallen beim Anzeigen auf den ersten Lagerort zurück.
  const departments = Array.isArray(s.departments) && s.departments.length ? s.departments : DEFAULT_DEPARTMENTS.map((d) => ({ ...d }));
  const storageLocations = Array.isArray(s.storageLocations) && s.storageLocations.length ? s.storageLocations : DEFAULT_LOCATIONS.map((l) => ({ ...l }));
  return {
    ...s,
    departments, storageLocations,
    dept: s.dept ?? (s.role === 'melder' ? 'WE' : 'QS'),
    settings: { ...s.settings, processWebhookUrl: s.settings?.processWebhookUrl ?? '' },
    routingRules: Array.isArray(s.routingRules) && s.routingRules.length ? s.routingRules : SEED_RULES.map((r) => ({ ...r })),
    norms,
    orders: first ? [...seedOrders(), ...seedSkipHistory()] : s.orders.some((o) => o.id === 'pa6') && !s.orders.some((o) => o.id === 'pah1') ? [...s.orders, ...seedSkipHistory()] : s.orders,
    protocols: Array.isArray(s.protocols) ? s.protocols : seedProtocols({ norms }),
    counters: { ...s.counters, order: s.counters.order ?? (first ? 8 : 0), protocol: s.counters.protocol ?? (Array.isArray(s.protocols) ? s.protocols.length : 1) },
  };
}
