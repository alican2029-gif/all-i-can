// Zeugnisprüfung Stufe 1 (Paket 3.2): Vorgaben (Sollwerte), Zeugnisse mit Werten, Urteil, Siegel, Ersatz/Ungültig, Zeugnispflicht im Prüfauftrag.
//   Supabase: Tabellen material_specs / cert_checks / cert_check_rows und Funktionen cert_* (src/lib/db/zeugnisse.ts). Der Server rechnet alles selbst:
//             der Browser schickt nur die Originaleingabe (Wert, Einheit, Text), nie ein Urteil.
//   Lokaler Prototyp-Modus: dieselben Regeln aus certLogic.ts; Daten im Browser dieses Geräts (nur zum Ausprobieren, Siegel nur lokal).
// Eigener kleiner Store (wie docTextStore): die Zeugnisse liegen nicht im zentralen App-Store.
import { checkUpload } from './uploadAllow';
import { useSyncExternalStore } from 'react';
import type { ArticleRef, PruefAuftrag } from '../types';
import { MIN_REASON, evalRow, overallVerdict, parseNumberText, reasonOk, sealBody, specItemsError, type CertStatus, type RowEval, type SpecItem } from './certLogic';
import { currentName } from './auth';
import { act, commit, getState } from './store';
import { featureOn } from './featureLogic';
import { putFile } from './fileStore';
import { toast } from './toast';
import { sha256, todayISO, uuid } from './util';

export type SpecStatus = 'entwurf' | 'freigegeben' | 'ersetzt' | 'zurueckgezogen';
export interface CertSpec {
  id: string; specKey: string; rev: number; title: string; material: string; supplierId: string | null; articleRef: ArticleRef | null; note: string;
  items: SpecItem[]; status: SpecStatus; approvedBy: string; approvedAt: string | null; selfApproved: boolean; withdrawReason: string;
  hash: string | null; createdBy: string; createdAt: string;
}
export interface CertRow { itemId: string; rawText: string; unitCert: string; textValue: string; textOk: boolean | null; remark: string; ev: RowEval }
export interface CertCheck {
  id: string; nr: string; supplierId: string; supplierName: string; orderId: string | null; articleRef: ArticleRef | null; articleText: string; batch: string; certNo: string;
  certKind: string; certDate: string; specId: string; fileKey: string; fileSha: string; fileName: string; note: string; status: CertStatus; verdict: '' | 'io' | 'nio' | 'sonder';
  verdictReason: string; replacesId: string | null; replacedBy: string | null; voidReason: string; defectId: string | null; checkedBy: string; checkedAt: string | null;
  releasedBy: string; releasedAt: string | null; selfReleased: boolean; hash: string | null; releaseBody: string; createdBy: string; createdAt: string; rows: CertRow[];
}
export interface SpecDraft { title: string; material: string; supplierId: string | null; articleRef: ArticleRef | null; note: string; items: SpecItem[] }
export interface CheckDraft {
  supplierId: string; orderId: string | null; articleRef: ArticleRef | null; articleText: string; batch: string; certNo: string; certKind: string; certDate: string; specId: string;
  fileKey: string; fileSha: string; fileName: string; note: string; replacesId?: string | null;
}
export interface RowInput { rawText: string; unitCert: string; textValue: string; textOk: boolean | null; remark: string }
export type Res = { ok: true; msg: string; id?: string } | { ok: false; msg: string };
const OK = (msg = '', id?: string): Res => ({ ok: true, msg, ...(id ? { id } : {}) });
const NO = (msg: string): Res => ({ ok: false, msg });
const errText = (e: unknown) => (e instanceof Error ? e.message : (e as { message?: string })?.message ?? 'Unbekannter Fehler');

// ---------- Anbindung Supabase (registriert von src/lib/db/zeugnisse.ts) ----------
export interface CertCloud {
  active(): boolean;
  load(): Promise<{ specs: CertSpec[]; checks: CertCheck[] }>;
  specSave(d: SpecDraft, id: string | null): Promise<void>;
  specAction(kind: 'release' | 'revise' | 'withdraw', id: string, reason: string): Promise<void>;
  checkSave(d: CheckDraft, id: string | null): Promise<string>;
  rowSave(checkId: string, itemId: string, r: RowInput): Promise<void>;
  checkAction(kind: 'submit' | 'return' | 'release' | 'void', id: string, o: { special: boolean; reason: string }): Promise<void>;
  verify(): Promise<{ nr: string; ok: boolean }[]>;
}
let cloud: CertCloud | null = null;
export const registerCertCloud = (c: CertCloud) => { cloud = c; };
const cl = () => (cloud?.active() ? cloud : null);
export const certCloudActive = () => !!cl();

// ---------- Zustand ----------
interface CertState { specs: CertSpec[]; checks: CertCheck[]; loaded: boolean; loading: boolean; error: string }
const LKEY = 'allican.zeugnisse.v1';
let st: CertState = { specs: [], checks: [], loaded: false, loading: false, error: '' };
const subs = new Set<() => void>();
const set = (p: Partial<CertState>) => { st = { ...st, ...p }; subs.forEach((f) => f()); };
export const useCerts = (): CertState => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => st, () => st);
export const certState = () => st;
const persist = () => { if (!cl()) { try { localStorage.setItem(LKEY, JSON.stringify({ specs: st.specs, checks: st.checks })); } catch { /* Speicher voll: nur nicht dauerhaft */ } } };
const setData = (specs: CertSpec[], checks: CertCheck[]) => { set({ specs, checks, loaded: true, loading: false, error: '' }); persist(); };

/** Laden (einmal je Sitzung; mit force erneut). Gibt die Daten zurück. */
export async function loadCerts(force = false): Promise<void> {
  if (st.loading || (st.loaded && !force)) return;
  set({ loading: true });
  try {
    const c = cl();
    if (c) { const d = await c.load(); set({ specs: d.specs, checks: d.checks, loaded: true, loading: false, error: '' }); return; }
    let d: { specs?: CertSpec[]; checks?: CertCheck[] } = {};
    try { d = JSON.parse(localStorage.getItem(LKEY) ?? '{}'); } catch { /* leer */ }
    set({ specs: d.specs ?? [], checks: d.checks ?? [], loaded: true, loading: false, error: '' });
  } catch (e) { set({ loading: false, error: errText(e) }); }
}
/** Nach Wechsel der Firma/des Modus neu laden */
export const resetCerts = () => { st = { specs: [], checks: [], loaded: false, loading: false, error: '' }; subs.forEach((f) => f()); };

// ---------- Hilfen ----------
const who = () => currentName() ?? (getState().role === 'leitung' ? 'QM-Leitung' : 'Prüfer');
const nowIso = () => new Date().toISOString();
const audit = (entityId: string, ref: string, text: string) => commit((s) => s, { entityType: 'pruef', entityId, ref, text });
export const specById = (id: string | null | undefined) => st.specs.find((x) => x.id === id);
export const checkById = (id: string | null | undefined) => st.checks.find((x) => x.id === id);
export const isTextKind = (i: SpecItem) => i.kind === 'text';
const emptyEv = (): RowEval => ({ verdict: 'unklar', note: '', cmp: null, lo: null, hi: null, shift: null, loNorm: null, hiNorm: null });
export const rowOf = (c: CertCheck, itemId: string): CertRow | undefined => c.rows.find((r) => r.itemId === itemId);
/** Gesamturteil aus den gespeicherten Zeilen (Anzeige; der Server rechnet beim Einreichen/Freigeben neu) */
export const verdictOf = (c: CertCheck, s: CertSpec | undefined) => (s ? overallVerdict(s.items, c.rows.map((r) => ({ itemId: r.itemId, verdict: r.ev.verdict }))) : 'unklar');
export const unclearNames = (c: CertCheck, s: CertSpec | undefined) => (s ? s.items.filter((i) => (rowOf(c, i.id)?.ev.verdict ?? 'unklar') === 'unklar').map((i) => i.name) : []);
export const certsOfOrder = (orderId: string) => st.checks.filter((c) => c.orderId === orderId && c.status !== 'ungueltig' && c.status !== 'ersetzt');
/** Freigegebenes Zeugnis i.O./Sonderfreigabe zum Prüfauftrag vorhanden? */
export const orderHasGoodCert = (orderId: string) => st.checks.some((c) => c.orderId === orderId && c.status === 'freigegeben' && (c.verdict === 'io' || c.verdict === 'sonder'));

/** Zeugnispflicht des Artikels (Variante erbt vom Produkt) – nur wenn der Schalter „zeugnis“ an ist */
export function certRequiredFor(ref: ArticleRef | undefined): boolean {
  const s = getState();
  if (!featureOn(s.features, 'zeugnis') || !ref) return false;
  return !!(s.products ?? []).find((p) => p.id === ref.productId)?.certRequired;
}

/** Abschluss-Sperre im lokalen Prototyp-Modus (Supabase: entscheidet order_advance). Alt-Aufträge ohne Pflicht werden nie blockiert. */
export function certGate(o: PruefAuftrag, exception: string): { ok: true; exception: string } | { ok: false; msg: string } {
  if (!o.certRequired || !featureOn(getState().features, 'zeugnis')) return { ok: true, exception: '' };
  if (cl()) return { ok: true, exception: exception.trim() };   // Supabase: der Server entscheidet (order_advance)
  if (orderHasGoodCert(o.id)) return { ok: true, exception: '' };
  const ex = exception.trim();
  if (!ex) return { ok: false, msg: 'Für diesen Prüfauftrag wird ein freigegebenes Zeugnis (i.O. oder Sonderfreigabe) verlangt – oder eine Ausnahme mit Begründung durch die QM-Leitung.' };
  if (getState().role !== 'leitung') return { ok: false, msg: 'Eine Ausnahme von der Zeugnispflicht erteilt nur die QM-Leitung.' };
  if (!reasonOk(ex)) return { ok: false, msg: `Ausnahme von der Zeugnispflicht: Begründung mit mindestens ${MIN_REASON} Zeichen nötig.` };
  return { ok: true, exception: ex };
}

// ---------- Datei ----------
async function sha256Blob(b: Blob): Promise<string> {
  const h = await globalThis.crypto.subtle.digest('SHA-256', await b.arrayBuffer());
  return Array.from(new Uint8Array(h), (x) => x.toString(16).padStart(2, '0')).join('');
}
/** Zeugnis-PDF ablegen (Supabase: Speicher der Firma; lokal: Zwischenspeicher dieses Geräts). Gibt Schlüssel, Prüfsumme und Name zurück. */
export async function storeCertFile(f: File): Promise<{ ok: true; key: string; sha: string; name: string } | { ok: false; msg: string }> {
  if (f.size > 25 * 1024 * 1024) return { ok: false, msg: 'Die Datei ist größer als 25 MB.' };
  try {
    const c = await checkUpload(f, ['pdf'], 'PDF');
    if (!c.ok) return c;
    const sha = await sha256Blob(c.blob);
    const key = `cert:${uuid()}`;
    await putFile(key, c.blob);
    return { ok: true, key, sha, name: f.name.slice(0, 200) };
  } catch (e) { return { ok: false, msg: `Die Datei konnte nicht abgelegt werden: ${errText(e)}` }; }
}

// ---------- Aktionen ----------
const canEdit = () => ['bearbeiter', 'leitung'].includes(getState().role);
const canReport = () => getState().role !== 'leser';
const canApprove = () => getState().role === 'leitung';
async function viaCloud(f: (c: CertCloud) => Promise<string | void>): Promise<Res> {
  const c = cl();
  if (!c) return NO('Keine Verbindung zur Datenbank.');
  try { const id = await f(c); await loadCerts(true); return OK('', typeof id === 'string' ? id : undefined); }
  catch (e) { await loadCerts(true).catch(() => undefined); return NO(errText(e)); }
}
const failOrSave = (e: string | null): Res | null => (e ? NO(e) : null);
const replaceCheck = (id: string, f: (c: CertCheck) => CertCheck) => st.checks.map((c) => (c.id === id ? f(c) : c));
const replaceSpec = (id: string, f: (c: CertSpec) => CertSpec) => st.specs.map((c) => (c.id === id ? f(c) : c));

/** Dezimalkomma/Tausenderpunkt wie auf dem Zeugnis → Punkt-Schreibweise; Unlesbares bleibt stehen (dann meldet die Prüfung den Fehler) */
const normNum = (t: string): string => parseNumberText(t) ?? t.trim();
function cleanItems(items: SpecItem[]): SpecItem[] {
  return items.map((i) => ({ id: i.id, name: i.name.trim(), unit: i.unit.trim(), kind: i.kind, ...(i.kind === 'text' ? { expect: (i.expect ?? '').trim() } : { ...(i.min?.trim() ? { min: normNum(i.min) } : {}), ...(i.max?.trim() ? { max: normNum(i.max) } : {}) }) }));
}
const sealSpec = (s: CertSpec, by: string, at: string, self: boolean) => JSON.stringify({ key: s.specKey, rev: s.rev, title: s.title, material: s.material, supplier: s.supplierId, article: s.articleRef, note: s.note, items: s.items, by, at, self });

export const actC = {
  async specSave(d: SpecDraft, id: string | null): Promise<Res> {
    if (!canEdit()) return NO('Vorgaben pflegt ab Bearbeiter.');
    const title = d.title.trim();
    if (!title) return NO('Bitte einen Titel angeben.');
    const items = cleanItems(d.items);
    const e = failOrSave(specItemsError(items)); if (e) return e;
    const c = cl();
    if (c) return viaCloud(async (w) => { await w.specSave({ ...d, title, items }, id); });
    if (id) {
      const s = specById(id);
      if (!s || s.status !== 'entwurf') return NO('Nur ein Entwurf ist änderbar.');
      setData(replaceSpec(id, (x) => ({ ...x, title, material: d.material.trim(), supplierId: d.supplierId, articleRef: d.articleRef, note: d.note.trim(), items })), st.checks);
      audit(id, title, `Vorgabe „${title}“ Rev. ${s.rev} geändert (Entwurf)`);
      return OK('Gespeichert.', id);
    }
    const n: CertSpec = { id: uuid(), specKey: uuid(), rev: 1, title, material: d.material.trim(), supplierId: d.supplierId, articleRef: d.articleRef, note: d.note.trim(), items, status: 'entwurf',
      approvedBy: '', approvedAt: null, selfApproved: false, withdrawReason: '', hash: null, createdBy: who(), createdAt: nowIso() };
    setData([n, ...st.specs], st.checks);
    audit(n.id, title, `Vorgabe „${title}“ angelegt (Entwurf)`);
    return OK('Angelegt.', n.id);
  },
  async specRelease(id: string): Promise<Res> {
    if (!canApprove()) return NO('Vorgaben freigeben darf nur die QM-Leitung.');
    if (cl()) return viaCloud((w) => w.specAction('release', id, ''));
    const s = specById(id);
    if (!s || s.status !== 'entwurf') return NO('Nur ein Entwurf kann freigegeben werden.');
    const e = failOrSave(specItemsError(s.items)); if (e) return e;
    const by = who(), at = nowIso(), self = s.createdBy === by;
    const hash = sha256(sealSpec(s, by, at, self));
    setData(st.specs.map((x) => (x.id === id ? { ...x, status: 'freigegeben' as const, approvedBy: by, approvedAt: at, selfApproved: self, hash } : x.specKey === s.specKey && x.status === 'freigegeben' ? { ...x, status: 'ersetzt' as const } : x)), st.checks);
    audit(id, s.title, `Vorgabe „${s.title}“ Rev. ${s.rev} freigegeben${self ? ' (Selbstfreigabe)' : ''} · SHA-256 ${hash.slice(0, 16)}…`);
    return OK('Freigegeben.');
  },
  async specRevise(id: string): Promise<Res> {
    if (!canEdit()) return NO('Neue Revision ab Bearbeiter.');
    if (cl()) return viaCloud((w) => w.specAction('revise', id, ''));
    const s = specById(id);
    if (!s || s.status === 'entwurf') return NO('Revision nur von einer freigegebenen Vorgabe aus.');
    if (st.specs.some((x) => x.specKey === s.specKey && x.status === 'entwurf')) return NO('Es gibt schon einen Entwurf dieser Vorgabe.');
    if (s.rev < Math.max(...st.specs.filter((x) => x.specKey === s.specKey).map((x) => x.rev))) return NO('Revision nur von der neuesten Fassung aus.');
    const n: CertSpec = { ...s, id: uuid(), rev: s.rev + 1, status: 'entwurf', approvedBy: '', approvedAt: null, selfApproved: false, withdrawReason: '', hash: null, createdBy: who(), createdAt: nowIso() };
    setData([n, ...st.specs], st.checks);
    audit(n.id, s.title, `Vorgabe „${s.title}“: Revision ${n.rev} als Entwurf angelegt`);
    return OK('Revision angelegt.', n.id);
  },
  async specWithdraw(id: string, reason: string): Promise<Res> {
    if (!canApprove()) return NO('Vorgaben zurückziehen darf nur die QM-Leitung.');
    if (!reasonOk(reason)) return NO(`Zurückziehen: Begründung mit mindestens ${MIN_REASON} Zeichen nötig.`);
    if (cl()) return viaCloud((w) => w.specAction('withdraw', id, reason.trim()));
    const s = specById(id);
    if (!s || s.status !== 'freigegeben') return NO('Nur die gültige Fassung kann zurückgezogen werden.');
    setData(replaceSpec(id, (x) => ({ ...x, status: 'zurueckgezogen', withdrawReason: reason.trim() })), st.checks);
    audit(id, s.title, `Vorgabe „${s.title}“ Rev. ${s.rev} zurückgezogen: ${reason.trim()}`);
    return OK('Zurückgezogen.');
  },

  async checkSave(d: CheckDraft, id: string | null): Promise<Res> {
    if (!canReport()) return NO('Keine Berechtigung.');
    const batch = d.batch.trim(), certNo = d.certNo.trim();
    if (!d.supplierId) return NO('Bitte den Lieferanten aus dem Lieferantenstamm wählen.');
    if (!d.specId) return NO('Bitte die Vorgabe (Sollwerte) wählen.');
    if (!certNo) return NO('Bitte die Zeugnisnummer eintragen.');
    if (!batch) return NO('Bitte die Charge eintragen.');
    if (!d.certDate) return NO('Bitte das Zeugnisdatum eintragen.');
    if (d.certDate > todayISO()) return NO('Das Zeugnisdatum liegt in der Zukunft.');
    const spec = specById(d.specId);
    if (!spec || spec.status !== 'freigegeben') { const old = id ? checkById(id) : undefined; if (!old || old.specId !== d.specId) return NO('Es kann nur eine freigegebene Vorgabe gewählt werden.'); }
    if (spec?.supplierId && spec.supplierId !== d.supplierId) return NO('Die Vorgabe gilt für einen anderen Lieferanten.');
    if (spec?.articleRef && spec.articleRef.productId !== d.articleRef?.productId) return NO('Die Vorgabe gilt für einen anderen Artikel.');
    const clean = { ...d, batch, certNo, certKind: d.certKind.trim(), articleText: d.articleText.trim(), note: d.note.trim() };
    if (cl()) return viaCloud((w) => w.checkSave(clean, id));
    const dup = st.checks.find((x) => x.id !== id && !x.replacesId && x.supplierId === d.supplierId && x.certNo.toLowerCase() === certNo.toLowerCase() && x.batch.toLowerCase() === batch.toLowerCase() && ['entwurf', 'geprueft', 'freigegeben'].includes(x.status));
    if (dup && !d.replacesId) return NO(`Dieses Zeugnis (Nummer + Charge) ist schon erfasst: ${dup.nr}. Zum Korrigieren ein Ersatzzeugnis anlegen.`);
    const sup = (getState().suppliers ?? []).find((x) => x.id === d.supplierId);
    if (!sup) return NO('Lieferant nicht gefunden.');
    if (id) {
      const c = checkById(id);
      if (!c || c.status !== 'entwurf') return NO('Nur ein Entwurf ist änderbar.');
      if (c.specId !== d.specId && c.rows.length) return NO('Die Vorgabe lässt sich nicht mehr wechseln, sobald Werte erfasst sind.');
      setData(st.specs, replaceCheck(id, (x) => ({ ...x, ...clean, supplierName: sup.name, fileKey: d.fileKey, fileSha: d.fileSha, fileName: d.fileName })));
      audit(id, c.nr, `Zeugnis ${c.nr} geändert (Entwurf)`);
      return OK('Gespeichert.', id);
    }
    if (d.replacesId) {
      const p = checkById(d.replacesId);
      if (!p || p.status !== 'freigegeben') return NO('Ersetzt werden kann nur ein freigegebenes Zeugnis.');
      if (p.supplierId !== d.supplierId) return NO('Ein Ersatzzeugnis gehört zum selben Lieferanten.');
      if (st.checks.some((x) => x.replacesId === d.replacesId && ['entwurf', 'geprueft', 'freigegeben'].includes(x.status))) return NO('Es gibt schon ein offenes Ersatzzeugnis zu diesem Zeugnis.');
    }
    const year = new Date().getFullYear();
    const n = Math.max(0, ...st.checks.filter((x) => x.nr.startsWith(`ZP-${year}-`)).map((x) => +x.nr.slice(8) || 0)) + 1;
    const c: CertCheck = { id: uuid(), nr: `ZP-${year}-${String(n).padStart(3, '0')}`, supplierId: d.supplierId, supplierName: sup.name, orderId: d.orderId, articleRef: d.articleRef, articleText: clean.articleText,
      batch, certNo, certKind: clean.certKind, certDate: d.certDate, specId: d.specId, fileKey: d.fileKey, fileSha: d.fileSha, fileName: d.fileName, note: clean.note, status: 'entwurf', verdict: '', verdictReason: '',
      replacesId: d.replacesId ?? null, replacedBy: null, voidReason: '', defectId: null, checkedBy: '', checkedAt: null, releasedBy: '', releasedAt: null, selfReleased: false, hash: null, releaseBody: '', createdBy: who(), createdAt: nowIso(), rows: [] };
    setData(st.specs, [c, ...st.checks]);
    audit(c.id, c.nr, `Zeugnis ${c.nr} angelegt (Entwurf): ${sup.name}, Zeugnis ${certNo}, Charge ${batch}${d.replacesId ? ` – ersetzt ${checkById(d.replacesId)?.nr}` : ''}`);
    return OK('Angelegt.', c.id);
  },

  /** Wert einer Zeile speichern (nur Originaleingabe; Zahl, Umrechnung und Urteil rechnet der Server bzw. certLogic) */
  async rowSave(checkId: string, itemId: string, r: RowInput): Promise<Res> {
    const c = checkById(checkId), s = specById(c?.specId);
    if (!c || !s) return NO('Zeugnis nicht gefunden.');
    if (c.status !== 'entwurf') return NO('Das Zeugnis ist nicht im Entwurf – die Werte sind gesperrt.');
    if (!canReport()) return NO('Keine Berechtigung.');
    if (cl()) return viaCloud((w) => w.rowSave(checkId, itemId, r));
    const item = s.items.find((i) => i.id === itemId);
    if (!item) return NO('Kennwert gehört nicht zur Vorgabe.');
    const ev = evalRow(item, { raw: r.rawText, unit: r.unitCert, textValue: r.textValue, textOk: r.textOk });
    const row: CertRow = { itemId, rawText: item.kind === 'text' ? '' : r.rawText.trim(), unitCert: item.kind === 'text' ? '' : r.unitCert.trim(), textValue: item.kind === 'text' ? r.textValue.trim() : '', textOk: item.kind === 'text' ? r.textOk : null, remark: r.remark.trim(), ev };
    setData(st.specs, replaceCheck(checkId, (x) => ({ ...x, rows: x.rows.some((y) => y.itemId === itemId) ? x.rows.map((y) => (y.itemId === itemId ? row : y)) : [...x.rows, row] })));
    return OK();
  },

  async submit(id: string): Promise<Res> {
    if (!canEdit()) return NO('Zeugnis prüfen ab Bearbeiter.');
    if (cl()) return viaCloud((w) => w.checkAction('submit', id, { special: false, reason: '' }));
    const c = checkById(id), s = specById(c?.specId);
    if (!c || !s || c.status !== 'entwurf') return NO('Nur ein Entwurf kann eingereicht werden.');
    if (!c.fileKey) return NO('Das Zeugnis-PDF fehlt.');
    const bad = unclearNames(c, s);
    if (bad.length) return NO(`Noch unklar (bitte klären): ${bad.join(', ')}`);
    const v = verdictOf(c, s) as 'io' | 'nio';
    setData(st.specs, replaceCheck(id, (x) => ({ ...x, status: 'geprueft', verdict: v, checkedBy: who(), checkedAt: nowIso() })));
    audit(id, c.nr, `Zeugnis ${c.nr} geprüft: ${v === 'io' ? 'i.O.' : 'n.i.O.'}`);
    return OK('Geprüft – zur Freigabe bereit.');
  },
  async giveBack(id: string, reason: string): Promise<Res> {
    if (!canEdit()) return NO('Zeugnis zurückgeben ab Bearbeiter.');
    if (reason.trim().length < 5) return NO('Bitte einen Grund angeben (mind. 5 Zeichen).');
    if (cl()) return viaCloud((w) => w.checkAction('return', id, { special: false, reason: reason.trim() }));
    const c = checkById(id);
    if (!c || c.status !== 'geprueft') return NO('Nur ein geprüftes Zeugnis kann zurückgegeben werden.');
    setData(st.specs, replaceCheck(id, (x) => ({ ...x, status: 'entwurf', verdict: '', checkedBy: '', checkedAt: null })));
    audit(id, c.nr, `Zeugnis ${c.nr} zurück in den Entwurf: ${reason.trim()}`);
    return OK('Zurückgegeben.');
  },
  /** Freigeben (Siegel). n.i.O. bleibt n.i.O. (Fehlermeldung wird angelegt bzw. verknüpft) – oder bewusste Sonderfreigabe mit Begründung. */
  async release(id: string, o: { special: boolean; reason: string }): Promise<Res> {
    if (!canApprove()) return NO('Zeugnisse freigeben darf nur die QM-Leitung.');
    if (cl()) return viaCloud((w) => w.checkAction('release', id, { special: o.special, reason: o.reason.trim() }));
    const c = checkById(id), s = specById(c?.specId);
    if (!c || !s || c.status !== 'geprueft') return NO('Freigegeben wird ein geprüftes Zeugnis.');
    if (s.status === 'zurueckgezogen') return NO('Die Vorgabe wurde zurückgezogen – das Zeugnis kann nicht freigegeben werden.');
    const calc = verdictOf(c, s);
    if (calc === 'unklar') return NO(`Noch unklar (bitte klären): ${unclearNames(c, s).join(', ')}`);
    if (calc === 'io' && o.special) return NO('Sonderfreigabe gibt es nur bei einem n.i.O.-Zeugnis.');
    if (calc === 'nio' && o.special && !reasonOk(o.reason)) return NO(`Sonderfreigabe: Begründung mit mindestens ${MIN_REASON} Zeichen nötig.`);
    const verdict = calc === 'nio' && o.special ? 'sonder' : calc;
    const pr = c.replacesId ? checkById(c.replacesId) : undefined;
    if (pr && pr.status !== 'freigegeben') return NO('Das ersetzte Zeugnis ist nicht mehr freigegeben.');
    const by = who(), at = nowIso();
    let defectId: string | null = null;
    if (verdict === 'nio') {
      const order = c.orderId ? getState().orders.find((x) => x.id === c.orderId) : undefined;
      defectId = order?.defectId ?? pr?.defectId ?? null;
      if (!defectId) {
        const bad = s.items.filter((i) => rowOf(c, i.id)?.ev.verdict === 'nio').map((i) => i.name).join(', ');
        const d = act.addDefect({ article: c.articleText || `Zeugnis ${c.certNo}`, batch: c.batch, errorType: 'Zeugnis n.i.O.', location: 'Wareneingang', blocked: true, qty: null, photos: [], supplier: c.supplierName, supplierId: c.supplierId,
          description: `Zeugnisprüfung ${c.nr} (Zeugnis ${c.certNo}, Lieferant ${c.supplierName}) ergibt n.i.O. Abweichend: ${bad || '–'}.` });
        defectId = d.id;
      }
      if (order && !order.defectId) commit((x) => ({ ...x, orders: x.orders.map((y) => (y.id === order.id ? { ...y, defectId } : y)) }));
    }
    const body = sealBody({ nr: c.nr, supplierId: c.supplierId, supplierName: c.supplierName, batch: c.batch, certNo: c.certNo, certKind: c.certKind, certDate: c.certDate, fileSha: c.fileSha, specKey: s.specKey, specRev: s.rev,
      specHash: s.hash ?? '', verdict, reason: o.reason.trim(), by, at, replaces: pr ? `${pr.nr}:${pr.hash}` : '' },
      s.items.map((i) => { const r = rowOf(c, i.id)!; return { itemId: i.id, name: i.name, kind: i.kind, unit: i.unit, min: i.min ?? null, max: i.max ?? null, raw: r.rawText, unitCert: r.unitCert, textValue: r.textValue, textOk: r.textOk, ev: r.ev }; }));
    const hash = sha256(body);
    const self = c.createdBy === by || c.checkedBy === by;
    setData(st.specs, st.checks.map((x) => (x.id === id ? { ...x, status: 'freigegeben' as const, verdict, verdictReason: o.reason.trim(), releasedBy: by, releasedAt: at, selfReleased: self, defectId, releaseBody: body, hash }
      : pr && x.id === pr.id ? { ...x, status: 'ersetzt' as const, replacedBy: id } : x)));
    audit(id, c.nr, `Zeugnis ${c.nr} freigegeben: ${verdict === 'io' ? 'i.O.' : verdict === 'nio' ? 'n.i.O. (Fehlermeldung gesperrt angelegt bzw. verknüpft)' : `Sonderfreigabe – ${o.reason.trim()}`}${self ? ' (Selbstfreigabe)' : ''} · SHA-256 ${hash.slice(0, 16)}…`);
    if (pr) audit(pr.id, pr.nr, `Zeugnis ${pr.nr} ersetzt durch ${c.nr} (Siegel unverändert)`);
    return OK(verdict === 'nio' ? 'Freigegeben als n.i.O. – Fehlermeldung ist gesperrt angelegt.' : 'Freigegeben.');
  },
  async voidCheck(id: string, reason: string): Promise<Res> {
    const c = checkById(id);
    if (!c) return NO('Zeugnis nicht gefunden.');
    if (c.status === 'freigegeben') { if (!canApprove()) return NO('Ein freigegebenes Zeugnis ungültig setzen darf nur die QM-Leitung.'); if (!reasonOk(reason)) return NO(`Ungültig setzen: Begründung mit mindestens ${MIN_REASON} Zeichen nötig.`); }
    else if (c.status === 'entwurf' || c.status === 'geprueft') { if (!canEdit()) return NO('Entwurf verwerfen ab Bearbeiter.'); if (reason.trim().length < 5) return NO('Bitte einen Grund angeben (mind. 5 Zeichen).'); }
    else return NO('Das Zeugnis ist schon ersetzt oder ungültig.');
    if (cl()) return viaCloud((w) => w.checkAction('void', id, { special: false, reason: reason.trim() }));
    setData(st.specs, replaceCheck(id, (x) => ({ ...x, status: 'ungueltig', voidReason: reason.trim() })));
    audit(id, c.nr, `Zeugnis ${c.nr} ungültig gesetzt: ${reason.trim()}${c.hash ? ' (Siegel bleibt im Audit-Trail)' : ''}`);
    return OK('Ungültig gesetzt.');
  },
  /** Siegel prüfen: stimmt der gespeicherte Hash mit dem Inhalt überein? */
  async verify(): Promise<{ nr: string; ok: boolean }[]> {
    const c = cl();
    if (c) return c.verify();
    return st.checks.filter((x) => x.hash).map((x) => ({ nr: x.nr, ok: sha256(x.releaseBody) === x.hash }));
  },
};

/** Meldet das Ergebnis einer Aktion als Hinweis */
export function say(r: Res, okText?: string): boolean { toast(r.ok ? (okText ?? r.msg) || 'Erledigt.' : r.msg, r.ok ? 'ok' : 'warn'); return r.ok; }
