// Beispieldaten für den Asset- & Instandhaltungs-Manager – eindeutig fiktiv (Firmen „… Demo GmbH“, Mailadressen @example.com,
// Telefonnummern als Platzhalter). Daten liegen relativ zu heute, damit Grün/Gelb/Rot sofort sichtbar sind.
import type { AppState, Asset, AssetContact, AssetEvent } from '../types';
import { ASSET_DEFAULTS, emptyContact } from './assetLogic';
import { addMonths } from './dokLogic';
import { addDays } from './util';

const svc = (company: string, name: string, mail: string): AssetContact => ({ company, name, phone: '+43 000 000000', email: mail });
const NOW = () => new Date().toISOString();
const ago = (days: number) => addDays(-days);

function base(id: string, nr: string, kind: Asset['kind'], name: string, extra: Partial<Asset>): Asset {
  const d = ASSET_DEFAULTS[kind];
  return {
    id, nr, kind, name, serial: '', location: '', workplaceId: null, mittelId: null, photo: null,
    checkKind: d.checkKind, intervalMonths: d.intervalMonths, warnDays: d.warnDays, blockOnExpiry: d.blockOnExpiry,
    lastCheck: null, nextDue: null, locked: false, lockReason: '', lockedAt: null, lockedBy: null, needsCheck: false,
    owner: 'M. Muster (Technik)', service: emptyContact(), procurement: svc('Einkauf (intern)', 'K. Vorlage (Einkauf)', 'einkauf@example.com'),
    note: '', active: true, retiredAt: null, createdAt: NOW(), createdBy: 'Beispieldaten', ...extra,
  };
}

export function seedAssets(s: AppState): { assets: Asset[]; events: AssetEvent[] } {
  const wp = (name: string) => (s.workplaces ?? []).find((w) => w.name === name)?.id ?? null;
  const kal = svc('Kalibrierlabor West GmbH', 'Kundendienst', 'service@kalibrierlabor.example.com');
  const masch = svc('Maschinenservice Ost GmbH', 'Hotline', 'hotline@maschinenservice.example.com');
  const L = (days: number, months: number) => ({ lastCheck: ago(days), nextDue: addMonths(ago(days), months) });
  const assets: Asset[] = [
    base('as-bieg1', 'AN-001', 'maschine', 'Biegestation 1', { serial: 'BS-2019-0147', location: 'Halle 2 · Montage', workplaceId: wp('Biegestation 1'), service: masch, ...L(40, 12), note: 'Wartung laut Herstellerplan, Ölwechsel jährlich.' }),
    base('as-saege3', 'AN-002', 'maschine', 'Säge 3 (Kappsäge Profile)', { serial: 'KS-2016-0032', location: 'Halle 1 · Zuschnitt', workplaceId: wp('Säge 3'), service: masch, ...L(200, 12), locked: true, lockReason: 'Defekt: Schutzhaube schließt nicht vollständig', lockedAt: new Date(Date.now() - 2 * 86400000).toISOString(), lockedBy: 'A. Exempel (Montage)' }),
    base('as-stanze2', 'AN-003', 'maschine', 'Stanze 2', { serial: 'ST-2012-0911', location: 'Halle 1 · Stanzerei', workplaceId: wp('Stanze 2'), checkKind: 'UVV-Prüfung', service: masch, ...L(372, 12) }),
    base('as-ms1', 'PM-001', 'pruefmittel', 'Messschieber digital 0–150 mm', { serial: 'MS-150-2207', location: 'Prüfmittelschrank Montage, Fach 1', mittelId: 'messschieber', owner: 'A. Beispiel (QS)', service: kal, ...L(120, 12) }),
    base('as-ms2', 'PM-002', 'pruefmittel', 'Messschieber 0–300 mm', { serial: 'MS-300-1934', location: 'Prüfmittelschrank Montage, Fach 2', mittelId: 'messschieber', owner: 'A. Beispiel (QS)', service: kal, ...L(353, 12) }),
    base('as-wm1', 'PM-003', 'pruefmittel', 'Winkelmesser digital', { serial: 'WM-0815', location: 'Biegestation 1', mittelId: 'winkelmesser', owner: 'A. Beispiel (QS)', service: kal, ...L(380, 12) }),
    base('as-mb1', 'PM-004', 'pruefmittel', 'Maßband 5 m', { serial: '', location: 'Endmontage Getriebe', mittelId: 'massband', owner: 'A. Beispiel (QS)', checkKind: 'Prüfmittelüberwachung (intern)', intervalMonths: 24, ...L(300, 24) }),
  ];
  const ev = (id: string, assetId: string, daysAgo: number, by: string, kind: AssetEvent['kind'], text: string, x: Partial<AssetEvent> = {}): AssetEvent => {
    const d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(7 + (daysAgo % 8), (daysAgo * 13) % 60, 0, 0);
    return { id, assetId, at: d.toISOString(), by, kind, text, ...x };
  };
  const events: AssetEvent[] = [
    ...assets.map((a, i) => ev(`ae-a${i}`, a.id, 400, 'Beispieldaten', 'anlage', `${a.nr} angelegt (Übernahme aus der bisherigen Liste)`)),
    ...assets.filter((a) => a.lastCheck).map((a, i) => ev(`ae-p${i}`, a.id, Math.round((Date.now() - new Date(a.lastCheck + 'T09:00:00').getTime()) / 86400000), a.kind === 'pruefmittel' ? 'Kalibrierlabor West GmbH' : 'M. Muster (Technik)', 'pruefung', `${a.checkKind} durchgeführt – Protokoll in Papierform (Übernahme)`, { result: 'io', checkDate: a.lastCheck!, nextDue: a.nextDue, file: null })),
    ev('ae-d1', 'as-bieg1', 95, 'A. Exempel (Montage)', 'defekt', 'Hydraulik verliert Öl an der Kupplung'),
    ev('ae-r1', 'as-bieg1', 94, 'M. Muster (Technik)', 'reparatur', 'Dichtung an der Kupplung getauscht, Probelauf i.O. – freigegeben'),
    ev('ae-d2', 'as-saege3', 2, 'A. Exempel (Montage)', 'defekt', 'Schutzhaube schließt nicht vollständig'),
  ];
  return { assets, events };
}

/** Beim ersten Start bzw. bei älteren Speicherständen ergänzen */
export function withAssets(s: AppState): AppState {
  if (s.assetsSeeded) return { ...s, assets: s.assets ?? [], assetEvents: s.assetEvents ?? [], assetDocs: s.assetDocs ?? [] };
  const { assets, events } = seedAssets(s);
  return { ...s, assetsSeeded: true, assets: [...assets, ...(s.assets ?? [])], assetEvents: [...events, ...(s.assetEvents ?? [])], assetDocs: s.assetDocs ?? [], counters: { ...s.counters, asset: { maschine: 3, pruefmittel: 4, ...s.counters.asset } } };
}
