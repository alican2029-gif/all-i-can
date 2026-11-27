// Asset- & Instandhaltungs-Manager – Aktionen. Jede Änderung schreibt einen Historien-Eintrag (fachlich, unveränderlich)
// und einen Audit-Trail-Eintrag (System-Protokoll mit Hash-Kette). Dateien liegen im Prototyp im Datei-Speicher des Browsers
// (IndexedDB, Schlüssel „dok:<id>“, SHA-256) – ab AP 1j im privaten Storage-Bucket „asset-files“.
// Mit Supabase (Bereich „anlagen“, AP 1d): gleiche Prüfungen, dann Store sofort ändern und im Hintergrund über die RPCs speichern –
// Inventar-Nr., Historien-Eintrag mit Namen und Audit-Eintrag setzt die Datenbank, siehe src/lib/cloudWrite.ts und src/lib/db/anlagen.ts.
// Neue Assets und Dokumente bekommen eine UUID (Schlüssel der Supabase-Tabellen). Dateien bleiben bis 1j im Browser des erfassenden Geräts.
import type { AppState, Asset, AssetContact, AssetDoc, AssetDocKind, AssetEvent, AssetKind, DokFile } from '../types';
import { ASSET_DEFAULTS, ASSET_KIND_SHORT, DOC_KIND_LABEL, assetAmpel, assetBlockers, emptyContact, intervalText, nextAssetNr, nextDueFrom } from './assetLogic';
import { anlagenCloud, background, type AnlagenWriter } from './cloudWrite';
import { commit, getState, setSlices } from './store';
import { me } from './pruefStore';
import { fileSha256, shrinkImage } from './dokStore';
import { getFile, putFile } from './fileStore';
import { seedBlob } from './dokSeed';
import { permsFor } from './perm';
import { clip, todayISO, uid, uuid } from './util';
import { toast } from './toast';

const now = () => new Date().toISOString();
const show = (v: unknown) => (v === null || v === undefined || v === '' ? '(leer)' : `„${clip(String(v), 60)}“`);
const perm = () => { const s = getState(); return permsFor(s.role, s.userLevel); };
const find = (id: string) => (getState().assets ?? []).find((a) => a.id === id);
const log = (a: Pick<Asset, 'id' | 'nr'>, text: string) => ({ entityType: 'asset' as const, entityId: a.id, ref: a.nr, text });
const evt = (a: Asset, kind: AssetEvent['kind'], text: string, x: Partial<AssetEvent> = {}): AssetEvent => ({ id: uid(), assetId: a.id, at: now(), by: me(), kind, text, ...x });
const MAX_FILE = 15 * 1024 * 1024;
type AssetSlices = Pick<AppState, 'assets' | 'assetEvents' | 'assetDocs'>;
/** Speichern: lokal mit Audit-Eintrag; mit Supabase Store sofort ändern und `cloud` im Hintergrund ausführen */
function save(fn: (x: AppState) => Partial<AssetSlices>, entry: ReturnType<typeof log>, cloud: (w: AnlagenWriter) => Promise<void>) {
  const w = anlagenCloud();
  if (w) { setSlices(fn(getState())); background(cloud(w)); return; }
  commit((x) => ({ ...x, ...fn(x) }), entry);
}

async function storeFile(file: File, image = false): Promise<DokFile> {
  if (image && file.type.startsWith('image/')) {
    const { blob } = await shrinkImage(file, 1600, 0.82);
    const f: DokFile = { id: uid(), name: file.name.replace(/\.[^.]+$/, '') + '.jpg', type: 'image/jpeg', size: blob.size, sha256: await fileSha256(blob) };
    await putFile(`dok:${f.id}`, blob);
    return f;
  }
  const f: DokFile = { id: uid(), name: file.name, type: file.type || 'application/octet-stream', size: file.size, sha256: await fileSha256(file) };
  await putFile(`dok:${f.id}`, file);
  return f;
}

export interface AssetDraft {
  kind: AssetKind; name: string; serial: string; location: string; workplaceId: string | null; mittelId: string | null;
  checkKind: string; intervalMonths: number; warnDays: number; blockOnExpiry: boolean;
  /** letzte Prüfung (optional) → nächste Fälligkeit wird berechnet; sonst erste Fälligkeit direkt */
  lastCheck: string | null; nextDue: string | null;
  owner: string; service: AssetContact; procurement: AssetContact; note: string;
}
export const emptyDraft = (kind: AssetKind): AssetDraft => ({
  kind, name: '', serial: '', location: '', workplaceId: null, mittelId: null, ...ASSET_DEFAULTS[kind],
  lastCheck: null, nextDue: null, owner: me(), service: emptyContact(), procurement: emptyContact(), note: '',
});

type Editable = Pick<Asset, 'name' | 'serial' | 'location' | 'workplaceId' | 'mittelId' | 'checkKind' | 'intervalMonths' | 'warnDays' | 'blockOnExpiry' | 'owner' | 'service' | 'procurement' | 'note' | 'nextDue'>;
const FIELD: Record<keyof Editable, string> = {
  name: 'Bezeichnung', serial: 'Seriennummer', location: 'Standort', workplaceId: 'Arbeitsplatz', mittelId: 'Prüfmittel-Typ', checkKind: 'Prüfart', intervalMonths: 'Intervall (Monate)',
  warnDays: 'Vorwarnung (Tage)', blockOnExpiry: 'Sperre bei Ablauf', owner: 'Ansprechpartner intern', service: 'Dienstleister extern', procurement: 'Kontakt Neubeschaffung', note: 'Bemerkung', nextDue: 'Nächste Fälligkeit',
};
const fmtVal = (k: keyof Editable, v: unknown) => {
  if (k === 'blockOnExpiry') return v ? 'ja' : 'nein';
  if (k === 'service' || k === 'procurement') { const c = v as AssetContact; return show([c.company, c.name, c.phone, c.email].filter(Boolean).join(' · ')); }
  if (k === 'workplaceId') return show((getState().workplaces ?? []).find((w) => w.id === v)?.name ?? '');
  return show(v);
};

export const actA = {
  add(d: AssetDraft): Asset | null {
    if (!perm().editDok) { toast('Anlegen dürfen nur Bearbeiter und QM-Leitung.', 'warn'); return null; }
    const bl = assetBlockers(d);
    if (bl.length) { toast(`Bitte ergänzen: ${bl.join(', ')}`, 'warn'); return null; }
    const s = getState();
    const w = anlagenCloud();
    // Supabase: vorläufige Nummer aus dem geladenen Bestand – die endgültige vergibt der Server (erscheint nach dem Speichern)
    const { nr, n } = nextAssetNr(w ? { counters: { ...s.counters, asset: undefined }, assets: s.assets } : s, d.kind);
    const nextDue = d.lastCheck ? nextDueFrom(d.lastCheck, d.intervalMonths) : d.nextDue;
    const a: Asset = {
      ...d, name: d.name.trim(), serial: d.serial.trim(), location: d.location.trim(), owner: d.owner.trim(), id: uuid(), nr, photo: null, nextDue,
      locked: false, lockReason: '', lockedAt: null, lockedBy: null, needsCheck: false, active: true, retiredAt: null, createdAt: now(), createdBy: me(),
    };
    const e = evt(a, 'anlage', `${ASSET_KIND_SHORT[a.kind]} ${a.nr} angelegt · ${a.checkKind || 'Prüfung'} ${intervalText(a.intervalMonths)}${a.nextDue ? ` · fällig am ${a.nextDue.split('-').reverse().join('.')}` : ''}`);
    if (w) { setSlices({ assets: [a, ...(s.assets ?? [])], assetEvents: [e, ...(s.assetEvents ?? [])] }); background(w.create(a)); return a; }
    commit((x) => ({ ...x, assets: [a, ...(x.assets ?? [])], assetEvents: [e, ...(x.assetEvents ?? [])], counters: { ...x.counters, asset: { ...x.counters.asset, [d.kind]: n } } }), log(a, e.text));
    return a;
  },

  update(id: string, patch: Partial<Editable>): boolean {
    const a = find(id);
    if (!a || !perm().editDok) return false;
    const keys = (Object.keys(patch) as (keyof Editable)[]).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(patch[k]));
    if (!keys.length) return false;
    const next = { ...a, ...patch } as Asset;
    const bl = assetBlockers(next);
    if (bl.length) { toast(bl.join(', '), 'warn'); return false; }
    // Intervall geändert → Fälligkeit neu aus der letzten Prüfung (sofern nicht ausdrücklich gesetzt)
    if (keys.includes('intervalMonths') && !keys.includes('nextDue') && next.lastCheck) next.nextDue = nextDueFrom(next.lastCheck, next.intervalMonths);
    const text = keys.map((k) => `${FIELD[k]}: ${fmtVal(k, a[k])} → ${fmtVal(k, next[k])}`).join(' · ') + (next.nextDue !== a.nextDue && !keys.includes('nextDue') ? ` · Fälligkeit neu: ${next.nextDue ?? '–'}` : '');
    const e = evt(a, 'aenderung', text);
    const changedPatch = Object.fromEntries(keys.map((k) => [k, patch[k]])) as Partial<Editable>;
    save((x) => ({ assets: (x.assets ?? []).map((y) => (y.id === id ? next : y)), assetEvents: [e, ...(x.assetEvents ?? [])] }), log(a, text),
      (w) => w.update(id, changedPatch, text));
    return true;
  },

  async setPhoto(id: string, file: File | null): Promise<boolean> {
    const a = find(id);
    if (!a || !perm().editDok) return false;
    if (file && !file.type.startsWith('image/')) { toast('Bitte ein Foto (JPG oder PNG) wählen.', 'warn'); return false; }
    try {
      const f = file ? await storeFile(file, true) : null;
      save((x) => ({ assets: (x.assets ?? []).map((y) => (y.id === id ? { ...y, photo: f } : y)) }), log(a, f ? `Foto ${a.photo ? 'ersetzt' : 'hinterlegt'} (SHA-256 ${f.sha256.slice(0, 16)}…)` : 'Foto entfernt'),
        (w) => w.setPhoto(id, f));
      return true;
    } catch { toast('Das Foto konnte nicht gespeichert werden.', 'err'); return false; }
  },

  /** Der dicke rote Knopf: sperrt sofort und schreibt die Historie. Darf jede angemeldete Person außer „Nur lesen“. */
  async reportDefect(id: string, text: string, photo: File | null = null): Promise<boolean> {
    const a = find(id);
    if (!a) return false;
    if (getState().role === 'leser') { toast('Mit „Nur lesen“ kann kein Defekt gemeldet werden.', 'warn'); return false; }
    const t = text.trim();
    if (t.length < 5) { toast('Bitte kurz beschreiben, was defekt ist (mind. 5 Zeichen).', 'warn'); return false; }
    let f: DokFile | null = null;
    if (photo) { try { f = await storeFile(photo, true); } catch { toast('Foto konnte nicht gespeichert werden – Meldung wird ohne Foto gespeichert.', 'warn'); } }
    const cur = find(id)!;
    const e = evt(cur, 'defekt', t, { file: f });
    const reason = `Defekt: ${clip(t, 90)}`;
    save((x) => ({ assets: (x.assets ?? []).map((y) => (y.id === id ? { ...y, locked: true, lockReason: reason, lockedAt: e.at, lockedBy: e.by } : y)), assetEvents: [e, ...(x.assetEvents ?? [])] }),
      log(cur, `Defekt gemeldet – Status ROT (gesperrt): ${show(t)}${f ? ' · mit Foto' : ''}`), (w) => w.reportDefect(id, t, f));
    return true;
  },

  /** Reparatur abgeschlossen. Maschine: wieder frei. Prüfmittel: bleibt gesperrt, bis eine Prüfung i.O. eingetragen ist. */
  repaired(id: string, text: string): boolean {
    const a = find(id);
    if (!a || !perm().editDok) { toast('Reparatur bestätigen dürfen Bearbeiter und QM-Leitung.', 'warn'); return false; }
    if (!a.locked) return false;
    const t = text.trim();
    if (t.length < 10) { toast('Bitte beschreiben, was gemacht wurde (mind. 10 Zeichen).', 'warn'); return false; }
    const recheck = a.kind === 'pruefmittel';
    const e = evt(a, 'reparatur', `${t}${recheck ? ' – gesperrt bis zur Prüfung i.O.' : ' – freigegeben'}`);
    const upd: Partial<Asset> = recheck ? { lockReason: 'Nach Reparatur: Prüfung i.O. erforderlich', needsCheck: true } : { locked: false, lockReason: '', lockedAt: null, lockedBy: null, needsCheck: false };
    save((x) => ({ assets: (x.assets ?? []).map((y) => (y.id === id ? { ...y, ...upd } : y)), assetEvents: [e, ...(x.assetEvents ?? [])] }),
      log(a, `Reparatur: ${show(t)}${recheck ? ' · bleibt gesperrt bis Prüfung i.O.' : ' · Sperre aufgehoben'}`), (w) => w.repaired(id, t));
    return true;
  },

  /** Prüfung eintragen – Protokoll ist Pflicht (Nachweis). i.O. → Fälligkeit neu aus Intervall, Ampel wird grün (sofern kein offener Defekt).
   *  n.i.O. → gesperrt. */
  async recordCheck(id: string, p: { date: string; result: 'io' | 'nio'; note: string; file: File | null }): Promise<boolean> {
    const a = find(id);
    if (!a || !perm().editDok) { toast('Prüfungen eintragen dürfen Bearbeiter und QM-Leitung.', 'warn'); return false; }
    if (!p.file) { toast('Bitte das Prüfprotokoll hochladen – ohne Nachweis keine Freigabe.', 'warn'); return false; }
    if (p.file.size > MAX_FILE) { toast('Datei ist größer als 15 MB.', 'warn'); return false; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date) || p.date > todayISO()) { toast('Prüfdatum darf nicht in der Zukunft liegen.', 'warn'); return false; }
    if (p.result === 'nio' && p.note.trim().length < 5) { toast('Bei n.i.O. bitte den Befund kurz beschreiben.', 'warn'); return false; }
    let f: DokFile;
    try { f = await storeFile(p.file, false); } catch { toast('Das Protokoll konnte nicht gespeichert werden.', 'err'); return false; }
    const cur = find(id)!;
    const before = assetAmpel(cur);
    const ok = p.result === 'io';
    const nextDue = ok ? nextDueFrom(p.date, cur.intervalMonths) : cur.nextDue;
    // Offener Defekt (nicht repariert) bleibt gesperrt – eine Prüfung ersetzt keine Reparatur
    const openDefect = cur.locked && !cur.needsCheck && cur.lockReason.startsWith('Defekt');
    const upd: Partial<Asset> = ok
      ? { lastCheck: p.date, nextDue, ...(openDefect ? {} : { locked: false, lockReason: '', lockedAt: null, lockedBy: null, needsCheck: false }) }
      : { lastCheck: p.date, locked: true, lockReason: `Prüfung n.i.O.: ${clip(p.note.trim(), 80)}`, lockedAt: now(), lockedBy: me(), needsCheck: true };
    const text = `${cur.checkKind || 'Prüfung'} am ${p.date.split('-').reverse().join('.')}: ${ok ? 'i.O.' : 'n.i.O.'}${p.note.trim() ? ` – ${p.note.trim()}` : ''}`;
    const e = evt(cur, 'pruefung', text, { result: p.result, checkDate: p.date, nextDue, file: f });
    const after = assetAmpel({ ...cur, ...upd } as Asset);
    const fileRef = f;
    save((x) => ({ assets: (x.assets ?? []).map((y) => (y.id === id ? { ...y, ...upd } : y)), assetEvents: [e, ...(x.assetEvents ?? [])] }),
      log(cur, `${text} · Protokoll ${show(f.name)} (SHA-256 ${f.sha256.slice(0, 16)}…) · Ampel ${before.label} → ${after.label}${ok && nextDue ? ` · nächste Fälligkeit ${nextDue}` : ''}`),
      (w) => w.recordCheck(id, { date: p.date, result: p.result, note: p.note, file: fileRef }));
    if (ok && openDefect) toast('Prüfung gespeichert. Achtung: Der gemeldete Defekt ist noch offen – erst nach „Reparatur abgeschlossen“ wird freigegeben.', 'warn');
    return true;
  },

  async addDoc(id: string, p: { title: string; kind: AssetDocKind; file: File | null }): Promise<boolean> {
    const a = find(id);
    if (!a || !perm().editDok) return false;
    if (!p.file) { toast('Bitte eine Datei wählen.', 'warn'); return false; }
    if (p.file.size > MAX_FILE) { toast('Datei ist größer als 15 MB.', 'warn'); return false; }
    const title = p.title.trim() || p.file.name.replace(/\.[^.]+$/, '');
    let f: DokFile;
    try { f = await storeFile(p.file, false); } catch { toast('Die Datei konnte nicht gespeichert werden.', 'err'); return false; }
    const doc: AssetDoc = { id: uuid(), assetId: id, title, kind: p.kind, file: f, at: now(), by: me(), active: true };
    const e = evt(a, 'dokument', `${DOC_KIND_LABEL[p.kind]} hinzugefügt: ${title}`, { file: f });
    save((x) => ({ assetDocs: [doc, ...(x.assetDocs ?? [])], assetEvents: [e, ...(x.assetEvents ?? [])] }), log(a, `${e.text} (${f.name}, SHA-256 ${f.sha256.slice(0, 16)}…)`), (w) => w.addDoc(doc));
    return true;
  },

  /** Dokument nicht löschen, sondern als ungültig markieren – bleibt im Archiv lesbar */
  retireDoc(docId: string): boolean {
    const d = (getState().assetDocs ?? []).find((x) => x.id === docId);
    const a = d && find(d.assetId);
    if (!d || !a || !perm().editDok || !d.active) return false;
    const e = evt(a, 'dokument', `Dokument ungültig gesetzt: ${d.title}`);
    save((x) => ({ assetDocs: (x.assetDocs ?? []).map((y) => (y.id === docId ? { ...y, active: false } : y)), assetEvents: [e, ...(x.assetEvents ?? [])] }), log(a, e.text), (w) => w.retireDoc(docId));
    return true;
  },

  /** Ausscheiden statt löschen – Historie bleibt (Aufbewahrung) */
  retire(id: string, reason: string): boolean {
    const a = find(id);
    if (!a || !perm().editDok || !a.active) return false;
    if (reason.trim().length < 10) { toast('Bitte einen Grund angeben (mind. 10 Zeichen).', 'warn'); return false; }
    const e = evt(a, 'ausgeschieden', reason.trim());
    save((x) => ({ assets: (x.assets ?? []).map((y) => (y.id === id ? { ...y, active: false, retiredAt: e.at } : y)), assetEvents: [e, ...(x.assetEvents ?? [])] }), log(a, `Ausgeschieden: ${show(reason.trim())}`),
      (w) => w.retire(id, reason));
    return true;
  },
};

/** Adresse der App für QR-Etiketten speichern (Bearbeiter und höher) */
export function setLabelBase(url: string): boolean {
  const s = getState();
  if (!permsFor(s.role, s.userLevel).editDok) return false;
  const old = s.settings.labelBaseUrl ?? '';
  if (old === url) return false;
  commit((x) => ({ ...x, settings: { ...x.settings, labelBaseUrl: url } }), { entityType: 'system', entityId: 'settings', ref: 'QR-Etiketten', text: `Adresse für QR-Etiketten: ${show(old)} → ${show(url)}` });
  return true;
}
/** Druck von QR-Etiketten protokollieren (welche Geräte, welche Adresse) */
export function logLabelsPrinted(nrs: string[], base: string, format: string) {
  if (!nrs.length) return;
  commit((x) => x, { entityType: 'system', entityId: 'labels', ref: 'QR-Etiketten', text: `${nrs.length} QR-Etikett${nrs.length === 1 ? '' : 'en'} gedruckt (${format}): ${clip(nrs.join(', '), 160)} · Link-Adresse ${base}` });
}

/** Gespeicherte Datei öffnen (neuer Tab) oder herunterladen */
export async function openStored(f: DokFile, download = false): Promise<void> {
  const blob = (await getFile(`dok:${f.id}`).catch(() => undefined)) ?? seedBlob(f.id);
  if (!blob) { toast('Datei liegt nur auf dem erfassenden Gerät – bis zur zentralen Datei-Ablage bleiben Dateien im Browser, in dem sie hochgeladen wurden.', 'warn'); return; }
  const url = URL.createObjectURL(blob);
  if (download) { const el = document.createElement('a'); el.href = url; el.download = f.name; document.body.appendChild(el); el.click(); el.remove(); }
  else window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
