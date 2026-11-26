// Asset- & Instandhaltungs-Manager – reine Logik (ohne Speicher): Ampel, Fälligkeit, Scan, KI-Regeln.
// Die Ampel wird nie von Hand gesetzt, sondern immer aus Sperre und Fälligkeit berechnet – so kann sie nicht „vergessen“ werden.
import type { AppState, Asset, AssetAmpel, AssetContact, AssetDocKind, AssetEvent, AssetEventKind, AssetKind } from '../types';
import { addMonths } from './dokLogic';
import { daysBetween, todayISO } from './util';

export const ASSET_KIND_LABEL: Record<AssetKind, string> = { maschine: 'Maschine / Anlage', pruefmittel: 'Prüfmittel' };
export const ASSET_KIND_SHORT: Record<AssetKind, string> = { maschine: 'Maschine', pruefmittel: 'Prüfmittel' };
export const ASSET_PREFIX: Record<AssetKind, string> = { maschine: 'AN', pruefmittel: 'PM' };
export const AMPEL_LABEL: Record<AssetAmpel, string> = { gruen: 'Freigegeben', gelb: 'Prüfung fällig', rot: 'Gesperrt' };
export const EVENT_KIND_LABEL: Record<AssetEventKind, string> = {
  anlage: 'Angelegt', defekt: 'Defekt gemeldet', reparatur: 'Repariert', pruefung: 'Prüfung', freigabe: 'Freigegeben', aenderung: 'Geändert', dokument: 'Dokument', ausgeschieden: 'Ausgeschieden',
};
export const DOC_KIND_LABEL: Record<AssetDocKind, string> = { anleitung: 'Bedienungsanleitung', wartungsplan: 'Wartungsplan', zertifikat: 'Zertifikat / Kalibrierschein', sonstiges: 'Sonstiges' };
/** Übliche Prüfarten – frei erweiterbar */
export const CHECK_KINDS: Record<AssetKind, string[]> = {
  maschine: ['Wartung', 'UVV-Prüfung', 'Elektroprüfung (ortsfest)', 'Sicherheitstechnische Prüfung', 'Inspektion'],
  pruefmittel: ['Kalibrierung', 'Prüfmittelüberwachung (intern)', 'Sichtprüfung / Funktionsprüfung'],
};
/** Standardwerte für neue Assets (bewusst vorsichtig; die KI schlägt nur vor, der Mensch entscheidet) */
export const ASSET_DEFAULTS: Record<AssetKind, { checkKind: string; intervalMonths: number; warnDays: number; blockOnExpiry: boolean }> = {
  maschine: { checkKind: 'Wartung', intervalMonths: 12, warnDays: 30, blockOnExpiry: false },
  pruefmittel: { checkKind: 'Kalibrierung', intervalMonths: 12, warnDays: 30, blockOnExpiry: true },
};

export const emptyContact = (): AssetContact => ({ name: '', company: '', phone: '', email: '' });
export const intervalText = (m: number) => (!m ? 'keine wiederkehrende Prüfung' : m === 1 ? 'jeden Monat' : m % 12 === 0 ? (m === 12 ? 'alle 12 Monate (jährlich)' : `alle ${m} Monate (${m / 12} Jahre)`) : `alle ${m} Monate`);
/** Nächste Fälligkeit aus Prüfdatum + Intervall */
export const nextDueFrom = (checkDate: string, months: number): string | null => (months > 0 ? addMonths(checkDate, months) : null);

export interface AmpelInfo { ampel: AssetAmpel; label: string; reason: string; days: number | null }
/** Die Ampel: Rot = gesperrt (Defekt, Prüfung n.i.O., nach Reparatur ungeprüft, abgelaufen bei Sperrpflicht, ausgeschieden) ·
 *  Gelb = Prüfung fällig (innerhalb der Vorwarnung oder überfällig ohne Sperrpflicht) · Grün = freigegeben */
export function assetAmpel(a: Asset, today = todayISO()): AmpelInfo {
  const days = a.nextDue ? daysBetween(today, a.nextDue) : null;
  if (!a.active) return { ampel: 'rot', label: 'Ausgeschieden', reason: 'Nicht mehr im Einsatz', days };
  if (a.locked) return { ampel: 'rot', label: 'Gesperrt', reason: a.lockReason || 'Gesperrt', days };
  if (days !== null && days < 0) {
    const t = `${a.checkKind || 'Prüfung'} seit ${-days} Tag${days === -1 ? '' : 'en'} überfällig`;
    return a.blockOnExpiry ? { ampel: 'rot', label: 'Gesperrt', reason: `${t} – darf nicht verwendet werden`, days } : { ampel: 'gelb', label: 'Prüfung überfällig', reason: t, days };
  }
  if (days !== null && days <= a.warnDays) return { ampel: 'gelb', label: AMPEL_LABEL.gelb, reason: days === 0 ? `${a.checkKind || 'Prüfung'} heute fällig` : `${a.checkKind || 'Prüfung'} fällig in ${days} Tag${days === 1 ? '' : 'en'}`, days };
  return { ampel: 'gruen', label: AMPEL_LABEL.gruen, reason: a.nextDue ? `Nächste ${a.checkKind || 'Prüfung'} am ${a.nextDue.split('-').reverse().join('.')}` : 'Keine wiederkehrende Prüfung', days };
}

/** Darf jemand das Asset jetzt benutzen? (für Prüfkarten/Werker) */
export const assetUsable = (a: Asset, today = todayISO()) => assetAmpel(a, today).ampel !== 'rot';

export const nextAssetNr = (s: Pick<AppState, 'counters' | 'assets'>, kind: AssetKind): { nr: string; n: number } => {
  let n = (s.counters.asset?.[kind] ?? 0) + 1;
  const taken = new Set((s.assets ?? []).map((a) => a.nr.toUpperCase()));
  while (taken.has(`${ASSET_PREFIX[kind]}-${String(n).padStart(3, '0')}`)) n++;
  return { nr: `${ASSET_PREFIX[kind]}-${String(n).padStart(3, '0')}`, n };
};

/** QR-Code / Eingabe auflösen: Inventar-Nr. („PM-004“, „pm 4“), Seriennummer, interne id oder ein App-Link (…#/anlagen/<id|nr>) */
export function findAssetByCode(list: Asset[], raw: string): Asset | undefined {
  const code = raw.trim();
  if (!code) return undefined;
  const link = code.match(/#?\/(?:anlagen|pruefmittel)\/(?:scan\/)?([^/?#\s]+)/i);
  const key = decodeURIComponent(link ? link[1] : code).trim();
  const norm = (x: string) => x.toUpperCase().replace(/[\s_]/g, '').replace(/^([A-Z]+)-?0*(\d+)$/, (_m, p: string, d: string) => `${p}-${d.padStart(3, '0')}`);
  const k = norm(key);
  return list.find((a) => a.id === key) ?? list.find((a) => norm(a.nr) === k) ?? list.find((a) => a.serial && a.serial.trim().toUpperCase() === key.toUpperCase());
}

/** Adresse der App für QR-Etiketten normalisieren (http/https, ohne #-Teil, mit Schrägstrich am Ende) – null, wenn ungültig */
export function normBase(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : `http://${t}`);
    if (!/^https?:$/.test(u.protocol)) return null;
    u.hash = ''; u.search = '';
    return u.toString().replace(/\/?$/, '/');
  } catch { return null; }
}
/** Ist die Adresse nur auf diesem Rechner erreichbar? (Handys im WLAN kommen an „localhost“ nicht heran) */
export const isLocalOnly = (base: string) => /^https?:\/\/(localhost|127\.|\[::1\]|0\.0\.0\.0)/i.test(base);
/** Inhalt des QR-Codes: Link auf das Gerät (Kamera-App öffnet direkt) */
export const assetUrl = (base: string, nr: string) => `${base}#/anlagen/${encodeURIComponent(nr)}`;
/** Eigenes Werkzeug je Art: Maschinen unter /anlagen, Prüfmittel unter /pruefmittel (QR-Links auf /anlagen/<nr> leiten Prüfmittel weiter) */
export const assetBase = (k: AssetKind) => (k === 'pruefmittel' ? '/pruefmittel' : '/anlagen');

/** Text-Suche in der Liste */
export const assetMatches = (a: Asset, q: string) => {
  const t = q.trim().toLowerCase();
  if (!t) return true;
  return [a.nr, a.name, a.serial, a.location, a.owner, a.service.company, a.service.name, a.checkKind].some((x) => (x ?? '').toLowerCase().includes(t));
};

export const eventsOf = (s: Pick<AppState, 'assetEvents'>, id: string): AssetEvent[] => (s.assetEvents ?? []).filter((e) => e.assetId === id).sort((a, b) => b.at.localeCompare(a.at));
export const checksOf = (s: Pick<AppState, 'assetEvents'>, id: string) => eventsOf(s, id).filter((e) => e.kind === 'pruefung');
export const defectsIn = (s: Pick<AppState, 'assetEvents'>, id: string, days: number, today = todayISO()) => eventsOf(s, id).filter((e) => e.kind === 'defekt' && daysBetween(e.at.slice(0, 10), today) <= days);

/** Sortierung für die Liste: Rot zuerst, dann Gelb (nach Fälligkeit), dann Grün */
const RANK: Record<AssetAmpel, number> = { rot: 0, gelb: 1, gruen: 2 };
export const sortAssets = (list: Asset[], today = todayISO()) => list.slice().sort((a, b) => {
  const x = assetAmpel(a, today), y = assetAmpel(b, today);
  return RANK[x.ampel] - RANK[y.ampel] || (a.nextDue ?? '9999').localeCompare(b.nextDue ?? '9999') || a.nr.localeCompare(b.nr);
});

/** Telefonnummer für tel:-Links (nur Ziffern und führendes +) */
export const telHref = (p: string) => { const t = p.replace(/[^\d+]/g, ''); return t.length >= 4 ? `tel:${t}` : null; };
export const mailHref = (m: string, subject?: string) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m.trim()) ? `mailto:${m.trim()}${subject ? `?subject=${encodeURIComponent(subject)}` : ''}` : null);
export const contactFilled = (c: AssetContact) => !!(c.name.trim() || c.company.trim() || c.phone.trim() || c.email.trim());

// ---------- Poka-Yoke beim Anlegen/Speichern ----------
export function assetBlockers(a: Pick<Asset, 'name' | 'kind' | 'location' | 'owner' | 'intervalMonths' | 'checkKind' | 'warnDays'>): string[] {
  const out: string[] = [];
  if (a.name.trim().length < 2) out.push('Bezeichnung fehlt');
  if (!a.location.trim()) out.push('Standort fehlt');
  if (!a.owner.trim()) out.push('Ansprechpartner intern fehlt');
  if (a.intervalMonths < 0 || a.intervalMonths > 120 || !Number.isInteger(a.intervalMonths)) out.push('Intervall: ganze Monate von 0 bis 120');
  if (a.intervalMonths > 0 && !a.checkKind.trim()) out.push('Art der Prüfung fehlt (z. B. Wartung, Kalibrierung)');
  if (a.warnDays < 0 || a.warnDays > 365) out.push('Vorwarnung: 0 bis 365 Tage');
  return out;
}

// ---------- KI-Assistent (regelbasiert, immer Vorschlag) ----------
export interface AssetHint { id: string; title: string; text: string; apply?: Partial<Asset> }
export function assetHints(s: AppState, a: Asset, today = todayISO()): AssetHint[] {
  const out: AssetHint[] = [];
  const amp = assetAmpel(a, today);
  const d180 = defectsIn(s, a.id, 180, today).length;
  if (!a.intervalMonths) {
    const def = ASSET_DEFAULTS[a.kind];
    out.push({ id: 'iv', title: 'Kein Prüfintervall', text: `Ohne Intervall wird nie an eine ${def.checkKind} erinnert. Üblicher Startwert für ${ASSET_KIND_SHORT[a.kind] === 'Prüfmittel' ? 'Prüfmittel' : 'Maschinen'}: ${def.checkKind} ${intervalText(def.intervalMonths)}. Herstellervorgaben und eigene Erfahrung gehen vor.`, apply: { intervalMonths: def.intervalMonths, checkKind: a.checkKind || def.checkKind } });
  }
  if (a.intervalMonths >= 3 && d180 >= 2) {
    const neu = Math.max(1, Math.floor(a.intervalMonths / 2));
    out.push({ id: 'short', title: 'Häufige Defekte', text: `${d180} Defektmeldungen in den letzten 180 Tagen. Vorschlag: Intervall von ${a.intervalMonths} auf ${neu} Monate verkürzen und die Ursache im Shopfloor-Meeting oder mit 5-Warum klären.`, apply: { intervalMonths: neu } });
  }
  if (a.kind === 'pruefmittel' && !a.blockOnExpiry) out.push({ id: 'block', title: 'Prüfmittel ohne Sperre bei Ablauf', text: 'Ein Prüfmittel mit abgelaufener Kalibrierung darf nicht mehr für Prüfentscheidungen verwendet werden. Vorschlag: bei Ablauf automatisch sperren.', apply: { blockOnExpiry: true } });
  if (a.kind === 'pruefmittel' && !a.mittelId) {
    const n = a.name.toLowerCase();
    const guess: [RegExp, string][] = [[/schieb|caliper/, 'messschieber'], [/mess ?uhr|fühlhebel/, 'messuhr'], [/höhen/, 'hoehenmess'], [/winkel/, 'winkelmesser'], [/lehre|dorn|ring/, 'lehre'], [/maßband|bandmaß|rollmaß/, 'massband']];
    const hit = guess.find(([r]) => r.test(n));
    if (hit) out.push({ id: 'typ', title: 'Prüfmittel-Typ zuordnen', text: `„${a.name}“ sieht nach dem Typ aus den Prüfmittel-Stammdaten aus. Mit der Zuordnung sieht man auf den Prüfkarten, welches Exemplar gesperrt ist.`, apply: { mittelId: hit[1] } });
  }
  if (a.locked && a.lockedAt) {
    const dd = daysBetween(a.lockedAt.slice(0, 10), today);
    if (dd >= 7) out.push({ id: 'long', title: 'Lange gesperrt', text: `Seit ${dd} Tagen gesperrt. Klären: Reparatur beauftragt? Ersatz nötig? Kontakt für Neubeschaffung im Reiter „Stammdaten & Kontakte“.` });
  }
  if (a.locked && a.kind === 'pruefmittel') out.push({ id: 'rueck', title: 'Rückverfolgung', text: 'Prüfmittel defekt oder n.i.O.: Prüfen, welche Teile seit der letzten i.O.-Prüfung damit gemessen wurden – bei Zweifel nachmessen oder Fehlermeldung anlegen.' });
  if (amp.ampel === 'gelb' && !contactFilled(a.service)) out.push({ id: 'svc', title: 'Kein Dienstleister hinterlegt', text: `Die ${a.checkKind || 'Prüfung'} ist bald fällig, aber es ist kein externer Dienstleister eingetragen. Kontakt ergänzen, damit der Termin rechtzeitig vereinbart werden kann.` });
  if (a.warnDays < 14 && a.intervalMonths >= 6) out.push({ id: 'warn', title: 'Kurze Vorwarnung', text: `Nur ${a.warnDays} Tage Vorwarnung – für externe Termine (Kalibrierlabor, Service) reichen oft 30 Tage nicht. Vorschlag: 30 Tage.`, apply: { warnDays: 30 } });
  return out;
}
