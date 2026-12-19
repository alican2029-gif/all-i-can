// Kundenfassung des 8D (Paket 5.1a): ein bearbeitbarer Entwurf je 8D plus nummerierte, unveränderliche Freigaben mit SHA-256.
//   Supabase: Tabelle report_customer_views und Funktionen customer_view_* (src/lib/db/kundenfassung.ts); der Server baut die Kopfdaten, prüft
//             Warn-Scan, Rechte und Vier-Augen selbst und friert die Fassung ein.
//   Lokaler Prototyp-Modus: dieselben Regeln aus customerViewLogic.ts; Daten im Browser dieses Geräts (Siegel nur lokal).
// Eigener kleiner Store (wie certStore): die Fassungen liegen nicht im zentralen App-Store.
import { useSyncExternalStore } from 'react';
import type { Report8D } from '../types';
import { SECTIONS, emptySections, isSelfRelease, nextVersion, releaseBlockers, scanView, DEFAULT_CONTACT_FUNCTION, KIND_LABEL, type CustomerView, type CvKind, type CvSections, type ScanHit, type SectionKey } from './customerViewLogic';
import { currentName } from './auth';
import { commit, getState } from './store';
import { sha256, uuid } from './util';

export type Res = { ok: true; msg: string; id?: string } | { ok: false; msg: string };
const OK = (msg = '', id?: string): Res => ({ ok: true, msg, ...(id ? { id } : {}) });
const NO = (msg: string): Res => ({ ok: false, msg });
const errText = (e: unknown) => (e instanceof Error ? e.message : (e as { message?: string })?.message ?? 'Unbekannter Fehler');

export interface DraftPatch { contactFunction?: string; contactPerson?: string; sections?: Partial<CvSections> }
export interface CvCloud {
  active(): boolean;
  load(): Promise<CustomerView[]>;
  start(reportId: string): Promise<void>;
  save(id: string, patch: DraftPatch): Promise<void>;
  release(id: string, kind: CvKind, ack: boolean): Promise<void>;
  verify(): Promise<{ nr: string; version: number | null; ok: boolean }[]>;
}
let cloud: CvCloud | null = null;
export const registerCvCloud = (c: CvCloud) => { cloud = c; };
const cl = () => (cloud?.active() ? cloud : null);
export const cvCloudActive = () => !!cl();

interface CvState { views: CustomerView[]; loaded: boolean; loading: boolean; error: string }
const LKEY = 'allican.kundenfassung.v1';
let st: CvState = { views: [], loaded: false, loading: false, error: '' };
const subs = new Set<() => void>();
const set = (p: Partial<CvState>) => { st = { ...st, ...p }; subs.forEach((f) => f()); };
export const useCustomerViews = (): CvState => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => st, () => st);
const persist = () => { if (!cl()) { try { localStorage.setItem(LKEY, JSON.stringify(st.views)); } catch { /* Speicher voll: nur nicht dauerhaft */ } } };
export const resetCustomerViews = () => { st = { views: [], loaded: false, loading: false, error: '' }; subs.forEach((f) => f()); };
export const viewsOfReport = (views: CustomerView[], reportId: string) => views.filter((v) => v.reportId === reportId).sort((a, b) => (b.version ?? 1e9) - (a.version ?? 1e9));

export async function loadCustomerViews(force = false): Promise<void> {
  if (st.loading || (st.loaded && !force)) return;
  set({ loading: true });
  try {
    const c = cl();
    if (c) { set({ views: await c.load(), loaded: true, loading: false, error: '' }); return; }
    let d: CustomerView[] = [];
    try { d = JSON.parse(localStorage.getItem(LKEY) ?? '[]'); } catch { /* leer */ }
    set({ views: d, loaded: true, loading: false, error: '' });
  } catch (e) { set({ loading: false, error: errText(e) }); }
}

const who = () => currentName() ?? (getState().role === 'leitung' ? 'QM-Leitung' : 'Bearbeitung');
const audit = (reportNr: string, id: string, text: string) => commit((s) => s, { entityType: '8d', entityId: id, ref: reportNr, text });
const canEdit = () => ['bearbeiter', 'leitung'].includes(getState().role);
const canApprove = () => getState().role === 'leitung';
async function viaCloud(f: (c: CvCloud) => Promise<void>): Promise<Res> {
  const c = cl();
  if (!c) return NO('Keine Verbindung zur Datenbank.');
  try { await f(c); await loadCustomerViews(true); return OK(); }
  catch (e) { await loadCustomerViews(true).catch(() => undefined); return NO(errText(e)); }
}
const headOf = (r: Report8D) => {
  const d = getState().defects.find((x) => x.id === r.defectId);
  return { nr: r.nr, customer: d?.customer ?? '', article: d?.article ?? '', batch: d?.batch ?? '', qty: d?.qty ?? null };
};
const supplierNames = () => (getState().suppliers ?? []).map((s) => s.name);
export const scanDraft = (v: CustomerView): ScanHit[] => scanView(v, supplierNames());

/** Entwurf holen oder neu beginnen (der neue Entwurf startet mit dem Text des letzten freigegebenen Stands) */
export async function startDraft(r: Report8D): Promise<Res> {
  const dir = getState().defects.find((x) => x.id === r.defectId)?.direction;
  if (dir !== 'kunde') return NO('Eine Kundenfassung gibt es nur bei Richtung „Kunde“.');
  if (!canEdit()) return NO('Dafür fehlt die Berechtigung.');
  if (cl()) return viaCloud((c) => c.start(r.id));
  const mine = viewsOfReport(st.views, r.id);
  const draft = mine.find((v) => v.status === 'entwurf');
  if (draft) return OK('', draft.id);
  const last = mine.find((v) => v.status === 'freigegeben');
  const v: CustomerView = {
    id: uuid(), reportId: r.id, reportNr: r.nr, version: null, status: 'entwurf', kind: 'zwischen', head: headOf(r),
    contactFunction: last?.contactFunction ?? DEFAULT_CONTACT_FUNCTION, contactPerson: last?.contactPerson ?? '', sections: { ...(last?.sections ?? emptySections()) },
    releasedBy: '', releasedAt: null, selfReleased: false, scanHits: 0, scanAck: false, releaseBody: '', hash: null, createdBy: who(), updatedBy: who(), updatedAt: new Date().toISOString(),
  };
  set({ views: [...st.views, v] }); persist();
  audit(r.nr, v.id, `Kundenfassung zu ${r.nr}: Entwurf angelegt`);
  return OK('', v.id);
}

export async function saveDraft(id: string, patch: DraftPatch): Promise<Res> {
  const v = st.views.find((x) => x.id === id);
  if (!v || v.status !== 'entwurf') return NO('Eine freigegebene Fassung ist unveränderlich – bitte einen neuen Stand beginnen.');
  if (!canEdit()) return NO('Dafür fehlt die Berechtigung.');
  if (cl()) return viaCloud((c) => c.save(id, patch));
  const r = getState().reports.find((x) => x.id === v.reportId);
  const next: CustomerView = { ...v, ...(patch.contactFunction !== undefined ? { contactFunction: patch.contactFunction } : {}), ...(patch.contactPerson !== undefined ? { contactPerson: patch.contactPerson } : {}),
    sections: { ...v.sections, ...(patch.sections ?? {}) }, head: r ? headOf(r) : v.head, updatedBy: who(), updatedAt: new Date().toISOString() };
  set({ views: st.views.map((x) => (x.id === id ? next : x)) }); persist();
  return OK();
}

export async function releaseView(id: string, kind: CvKind, ack: boolean): Promise<Res> {
  const v = st.views.find((x) => x.id === id);
  if (!v || v.status !== 'entwurf') return NO('Diese Kundenfassung ist bereits freigegeben.');
  if (!canApprove()) return NO('Kundenfassungen freigeben darf nur, wer das Freigabe-Recht hat.');
  const blockers = releaseBlockers(v, kind);
  if (blockers.length) return NO(blockers[0]);
  if (cl()) return viaCloud((c) => c.release(id, kind, ack));
  const hits = scanDraft(v);
  if (hits.length && !ack) return NO(`Der Warn-Scan hat ${hits.length} Hinweis(e) – bitte prüfen und bestätigen.`);
  const by = who(), at = new Date().toISOString(), version = nextVersion(viewsOfReport(st.views, v.reportId));
  const self = isSelfRelease(by, v);
  const body = JSON.stringify({ report: v.reportNr, version, kind, head: v.head, contact: { function: v.contactFunction, person: v.contactPerson }, sections: v.sections, by, at, selfReleased: self });
  const done: CustomerView = { ...v, status: 'freigegeben', version, kind, releasedBy: by, releasedAt: at, selfReleased: self, scanHits: hits.length, scanAck: ack, releaseBody: body, hash: sha256(body) };
  set({ views: st.views.map((x) => (x.id === id ? done : x)) }); persist();
  audit(v.reportNr, id, `Kundenfassung zu ${v.reportNr} Stand ${version} (${KIND_LABEL[kind]}) für Kunden freigegeben · SHA-256 ${done.hash!.slice(0, 16)}…${self ? ' (lokal: Selbstfreigabe)' : ''}`);
  return OK('', id);
}

/** Übernimmt den internen Text eines Abschnitts in den Entwurf – nur auf Klick, überschreibt nie still einen vorhandenen Text */
export const takeSource = (v: CustomerView, key: SectionKey, text: string): Promise<Res> => {
  const cur = v.sections[key].trim();
  return saveDraft(v.id, { sections: { [key]: cur ? `${v.sections[key].replace(/\s+$/, '')}\n${text}` : text } });
};
export const sectionLabel = (key: SectionKey) => SECTIONS.find((s) => s.key === key)!.label;

export async function verifyViews(): Promise<{ nr: string; version: number | null; ok: boolean }[]> {
  const c = cl();
  if (c) return c.verify();
  return st.views.filter((v) => v.status === 'freigegeben').map((v) => ({ nr: v.reportNr, version: v.version, ok: !!v.hash && sha256(v.releaseBody) === v.hash }));
}
