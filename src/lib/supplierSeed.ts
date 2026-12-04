// Lieferantenstamm (AP 3a): fiktive Startwerte der Muster Fertigung GmbH. Je Firma frei pflegbar oder per CSV aus dem ERP.
// Die Demo-Datensätze mit passendem Text bekommen den Verweis; „Kunststofftechnik Süd KG“ bleibt bewusst Freitext –
// so zeigt die Zuordnungshilfe gleich einen Fall. Unterschriebene/freigegebene Datensätze bleiben ohne Verweis (Siegel).
import type { AppState, Supplier } from '../types';
import { supplierNorm } from './supplierMatch';

const T = '2026-01-07T08:00:00.000Z';
type S = [id: string, nr: string, name: string, aliases: string[], zip: string, city: string, contact: string, email: string];
const SUPPLIERS: S[] = [
  ['00000000-0000-4000-8000-00000000a010', '70010', 'Gusswerk Ost AG', ['GW Ost', 'Gießerei Ost'], '4020', 'Linz', 'Eva Muster', 'qs@gusswerk-ost.example'],
  ['00000000-0000-4000-8000-00000000a020', '70020', 'Stanztechnik West GmbH', ['STW'], '6020', 'Innsbruck', 'Max Beispiel', 'qs@stanztechnik-west.example'],
  ['00000000-0000-4000-8000-00000000a030', '70030', 'Oberflächentechnik Süd KG', [], '8010', 'Graz', 'Lena Probe', 'qualitaet@ots.example'],
  ['00000000-0000-4000-8000-00000000a040', '70040', 'Dichtungstechnik Mitte GmbH', [], '5020', 'Salzburg', 'Tom Test', 'qs@dichtung-mitte.example'],
  ['00000000-0000-4000-8000-00000000a050', '70050', 'Profilwerk Nord AG', ['Profilwerk Nord'], '3100', 'St. Pölten', '', ''],
  ['00000000-0000-4000-8000-00000000a060', '70060', 'Metallbau Nord GmbH', [], '1210', 'Wien', 'Anna Demo', 'einkauf@metallbau-nord.example'],
];
export const DEMO_SUPPLIERS: Supplier[] = SUPPLIERS.map(([id, nr, name, aliases, zip, city, contactName, contactEmail]) => ({
  id, nr, name, aliases, street: '', zip, city, country: 'AT', contactName, contactEmail, contactPhone: '', note: '', active: true, source: 'manuell', createdAt: T, updatedAt: T,
}));

/** Startwerte nur, wenn der Stamm noch nie angelegt wurde; passende Demo-Datensätze verweisen darauf */
export function withSuppliers(s: AppState): AppState {
  if (Array.isArray(s.suppliers)) return s;
  const key = new Map<string, string>();
  for (const x of DEMO_SUPPLIERS) for (const t of [x.name, ...x.aliases]) key.set(supplierNorm(t), x.id);
  const idOf = (t?: string, cur?: string, sealed = false) => (cur || sealed ? cur : key.get(supplierNorm(t)));
  const set = <T extends { supplierId?: string }>(x: T, id?: string): T => (id && id !== x.supplierId ? { ...x, supplierId: id } : x);
  return {
    ...s, suppliers: DEMO_SUPPLIERS,
    orders: (s.orders ?? []).map((o) => set(o, idOf(o.supplier, o.supplierId))),
    protocols: (s.protocols ?? []).map((p) => set(p, idOf(p.lieferant, p.supplierId, p.status === 'freigegeben'))),
    reports: (s.reports ?? []).map((r) => set(r, idOf(r.supplier, r.supplierId, r.status === 'freigegeben'))),
    risks: s.risks?.map((r) => set(r, idOf(r.supplier, r.supplierId))),
    defects: (s.defects ?? []).map((d) => set(d, idOf(d.supplier, d.supplierId))),
  };
}
