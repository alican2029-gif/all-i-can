// Zentraler State. Ohne Supabase (lokaler Prototyp) mit LocalStorage-Persistenz; mit Supabase kommen die Fachdaten
// über die Adapter-Schicht (src/lib/db) vom Server, im LocalStorage liegen je Firma nur Geräte-Einstellungen und Zähler.
// Alle Zugriffe laufen über `act.*` – damit lässt sich die Persistenzschicht später 1:1 gegen Supabase tauschen.
import { lessonsForSnapshot, lessonsOfState } from './lessonsLogic';
import { useSyncExternalStore } from 'react';
import { DEFAULT_DEPARTMENTS, EVAL_LABEL, type FmeaRowSource, type FmeaSourceType, type FmeaBlock, type FmeaDoc, type FmeaFunction, type FmeaNode, type FmeaProject, type FmeaType, type Analysis, type AppState, type AuditEntry, type CauseSide, type Defect, type FmeaRow, type IshikawaCause, type M7Cat, type Measure, type Report8D, type Role, type Status } from '../types';
import { appendAudit, type AuditInput } from './audit';
import { seedState } from './seed';
import { emptyIsNot, migrate, reportExtras } from './migrate';
import { demoExtras } from './demoExtras';
import { clip, sha256, todayISO, uid, uuid } from './util';
import { newDoc, rowDefaults } from './fmeaSeed';
import { checks, versionLabel } from './fmeaLogic';
import { failureKindInfo, linkProblem, quellenForSnapshot, sourceInfo, sourceTypeLabel } from './fmeaSourceLogic';
import { toast } from './toast';
import { cloudEnabled } from './db/env';
import { QMS_KERN_FLAGS, featureOn } from './featureLogic';
import { FIRST_REVIEW_FLAG, applyClarify, applyDecision, applyEntry, applyRelease, decideError, enters, entersClarify, leavesOnChange, type ReviewAction } from './firstReviewLogic';
import { withDefectIds } from './picklists';
import { auditsCloud, background, dokumenteCloud, fehlerCloud, fmeaCloud, projekteCloud, massnahmenCloud, paretoCloud, pruefenCloud, pruefkartenCloud, risikenCloud, shopfloorCloud, type FehlerWriter, kiCloud } from './cloudWrite';
import { cloudMeasureOf } from './measureSource';
import type { Direction, MeasureKind } from '../types';
import { DIRECTION_REASON_MIN, SHORT_REASON_MIN, closeReasonMin, deriveDirection, directionLabel, originOf, shortReasonRequired } from './directionLogic';
import { KIND_LABEL, VERIFY_LABEL, approveError, changeLocked, changeOf, kindOf, mayComplete, supportsExtras, verifyClosed, verifyCloseError, verifyDueError } from './measureVerifyLogic';

const BASE_KEY = 'allican.qm.v1';
// Mit Supabase (AP 1b) bekommt jede Firma einen eigenen Speicherplatz für die noch lokalen Bereiche: allican.qm.v1.<orgId>
let KEY = BASE_KEY;

// Slices, deren Quelle Supabase ist (adapter.ts), werden nicht in den LocalStorage geschrieben (Listen leer, Rest unverändert)
let persistFilter: () => Set<keyof AppState> = () => new Set();
export const registerPersistFilter = (f: () => Set<keyof AppState>) => { persistFilter = f; };
function persistable(s: AppState): AppState {
  const skip = persistFilter();
  if (!skip.size) return s;
  const out = { ...s } as Record<string, unknown>;
  skip.forEach((k) => { if (Array.isArray(out[k])) out[k] = []; });
  return out as unknown as AppState;
}
/** Server-Slices aus dem aktuellen Stand behalten (beim Laden aus dem LocalStorage nicht überschreiben) */
const cloudPart = (s: AppState): Partial<AppState> => Object.fromEntries([...persistFilter()].map((k) => [k, s[k]]));
function save(s: AppState): boolean {
  try { localStorage.setItem(KEY, JSON.stringify(persistable(s))); return true; } catch { return false; }
}

function load(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as AppState;
      if (s && s.v === 1 && Array.isArray(s.defects)) {
        const m = migrate(s);
        // frühere Webhook-Adressen sofort auch aus dem Browser-Speicher entfernen
        if (raw.includes('"webhookUrl"') || raw.includes('"processWebhookUrl"')) { try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* voll oder gesperrt */ } }
        return m;
      }
    }
  } catch { /* ignore */ }
  // Lokaler Prototyp: frischer Browser startet wie eine neue Firma im Profil „QMS-Kern“ (geparkte Bereiche aus, einzeln wieder einschaltbar)
  const s = { ...demoExtras(migrate(seedState())), ...(cloudEnabled ? {} : { features: { ...QMS_KERN_FLAGS } }) };
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
  return s;
}

let state: AppState = load();
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => { listeners.add(f); return () => void listeners.delete(f); };
export const getState = () => state;

// Mehrere Fenster auf demselben Gerät (z. B. Büro und Werker-Ansicht am Tablet): Fachdaten sofort übernehmen.
// Die Anmeldung (Rolle, Stufe, Bereiche, Name) bleibt je Fenster erhalten – sonst würde ein Fenster die Rechte des anderen übernehmen.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || !e.newValue) return;
    try {
      const s = JSON.parse(e.newValue) as AppState;
      if (!s || s.v !== 1 || !Array.isArray(s.defects)) return;
      state = { ...migrate(s), ...cloudPart(state), role: state.role, dept: state.dept, userLevel: state.userLevel, allowedAreas: state.allowedAreas, me: state.me };
      listeners.forEach((f) => f());
    } catch { /* ignore */ }
  });
}

export function useStore<T>(sel: (s: AppState) => T): T {
  return sel(useSyncExternalStore(subscribe, getState, getState));
}

type AuditDraft = Omit<AuditInput, 'role'>;

/** Name der angemeldeten Person für den Audit-Trail (wird von auth.ts registriert, vermeidet Import-Zyklus) */
let userName: () => string | null = () => null;
export const registerUserName = (f: () => string | null) => { userName = f; };

/** Während einer Aktion im Supabase-Modus: lokale Audit-Einträge dieser Typen weglassen – den Eintrag schreibt die Datenbank */
let skipAudit: Set<string> | null = null;
const FEHLER_TYPES = new Set(['defect', 'analysis', '8d']);
/** Aktion des Bereichs „fehler“: im Supabase-Modus ohne lokalen Audit-Eintrag ausführen, danach ggf. die RPC (after) anstoßen */
function fehlerAct<T>(f: () => T, after?: (w: FehlerWriter, result: T) => Promise<void> | void): T {
  const w = fehlerCloud();
  if (!w) return f();
  const prev = skipAudit;
  skipAudit = FEHLER_TYPES;
  let result: T;
  try { result = f(); } finally { skipAudit = prev; }
  const p = after?.(w, result);
  if (p) background(p);
  return result;
}

/** Aktion eines Supabase-Bereichs ohne lokale Audit-Einträge dieser Typen ausführen (den Eintrag schreibt die Datenbank) */
export function withoutLocalAudit<T>(types: ReadonlySet<string>, f: () => T): T {
  const prev = skipAudit;
  skipAudit = new Set([...(prev ?? []), ...types]);
  try { return f(); } finally { skipAudit = prev; }
}

export function commit(mut: (s: AppState) => AppState, audit: AuditDraft | AuditDraft[] = []) {
  const prev = state;
  let next = mut(state);
  // Bereich „massnahmen“ auf Supabase (AP 1e): Unterschiede im Bestand measures im Hintergrund speichern – egal welches Modul ihn ändert
  if (next.measures !== prev.measures) { const w = massnahmenCloud(); if (w) background(w.sync(prev.measures, next.measures)); }
  // Bereich „fehler“ (AP 1e): Feldänderungen an Meldungen, Analysen und 8D (Status/Freigabe laufen über die RPCs der Aktionen)
  if (next.defects !== prev.defects || next.analyses !== prev.analyses || next.reports !== prev.reports) {
    const w = fehlerCloud();
    if (w) background(w.sync({ defects: prev.defects, analyses: prev.analyses, reports: prev.reports }, { defects: next.defects, analyses: next.analyses, reports: next.reports }));
  }
  // Bereich „shopfloor“ (AP 1e): Feldänderungen an OPL-Punkten und Meetings (Schließen, Besprechen, Abschluss über RPCs in sfmStore)
  if (next.sfmPoints !== prev.sfmPoints || next.sfmMeetings !== prev.sfmMeetings) {
    const w = shopfloorCloud();
    if (w) background(w.sync({ sfmPoints: prev.sfmPoints, sfmMeetings: prev.sfmMeetings }, { sfmPoints: next.sfmPoints, sfmMeetings: next.sfmMeetings }));
  }
  // Bereich „pruefen“ (AP 1f): Kopfdaten der Prüfaufträge, Maßprotokolle mit Maßzeilen, Prüfregeln, Normtabellen (Abläufe über RPCs in pruefStore)
  if (next.orders !== prev.orders || next.protocols !== prev.protocols || next.routingRules !== prev.routingRules || next.norms !== prev.norms) {
    const w = pruefenCloud();
    if (w) background(w.sync({ routingRules: prev.routingRules, orders: prev.orders, protocols: prev.protocols, norms: prev.norms },
      { routingRules: next.routingRules, orders: next.orders, protocols: next.protocols, norms: next.norms }));
  }
  // Bereich „pruefkarten“ (AP 1f): Arbeitsplätze und eigene Prüfmittel (Prüfergebnisse über pk_records_save in dokStore)
  if (next.workplaces !== prev.workplaces || next.pruefmittel !== prev.pruefmittel) {
    const w = pruefkartenCloud();
    if (w) background(w.sync({ workplaces: prev.workplaces ?? [], pruefmittel: prev.pruefmittel ?? [] }, { workplaces: next.workplaces ?? [], pruefmittel: next.pruefmittel ?? [] }));
  }
  // Bereich „fmea“ (AP 1g): Projekte, FMEA, Fehlerketten, Bausteine (Bestätigen, Einreichen, Freigabe, Revision über RPCs in act)
  const fw = fmeaCloud();
  const fmeaChanged = next.fmeaProjects !== prev.fmeaProjects || next.fmeaDocs !== prev.fmeaDocs || next.fmea !== prev.fmea || next.fmeaBlocks !== prev.fmeaBlocks || next.fmeaSources !== prev.fmeaSources;
  if (fw && fmeaChanged) {
    background(fw.sync({ fmeaProjects: prev.fmeaProjects, fmeaDocs: prev.fmeaDocs, fmea: prev.fmea, fmeaBlocks: prev.fmeaBlocks, fmeaSources: prev.fmeaSources },
      { fmeaProjects: next.fmeaProjects, fmeaDocs: next.fmeaDocs, fmea: next.fmea, fmeaBlocks: next.fmeaBlocks, fmeaSources: next.fmeaSources }));
  }
  // Bereich „pareto“ (AP 1g): Bewertungen je Jahr und Gruppe (Liefermengen und Abschlüsse über RPCs in paretoStore)
  const pw = paretoCloud();
  const paretoChanged = next.paretoSheets !== prev.paretoSheets || next.deliveries !== prev.deliveries || next.paretoReleases !== prev.paretoReleases;
  if (pw && next.paretoSheets !== prev.paretoSheets) background(pw.syncSheets(prev.paretoSheets, next.paretoSheets));
  // Bereich „audits“ (AP 1h): Audits, Bewertungen, Feststellungen, Termine (Status und Freigabe über RPCs in auditStore)
  const aw = auditsCloud();
  const auditsChanged = next.audits !== prev.audits || next.auditEvents !== prev.auditEvents || next.auditPlan !== prev.auditPlan;
  if (aw && auditsChanged) background(aw.sync({ audits: prev.audits, auditEvents: prev.auditEvents, auditPlan: prev.auditPlan }, { audits: next.audits, auditEvents: next.auditEvents, auditPlan: next.auditPlan }));
  // Bereich „projekte“ (AP 1h): Projekte mit Anforderungen, Meilensteinen, Arbeitspaketen (Gates und Heft-Freigaben über RPCs in projectStore)
  const jw = projekteCloud();
  const projectsChanged = next.projects !== prev.projects;
  if (jw && projectsChanged) background(jw.sync(prev.projects, next.projects));
  // Bereich „dokumente“ (AP 1i): neue Dokumente, Stammdaten, Revisionen, Entwurfsinhalt (Abläufe über RPCs in dokStore)
  const dw = dokumenteCloud();
  const doksChanged = next.dokumente !== prev.dokumente;
  if (dw && doksChanged) background(dw.sync(prev.dokumente, next.dokumente));
  // Den Audit-Eintrag geänderter Supabase-Daten schreibt die Datenbank – lokal nur noch Einträge ohne Datenänderung (z. B. KI-Hinweis)
  const serverLogged = (t: string) => (fw && fmeaChanged && (t === 'fmea' || t === 'fmeadoc')) || (pw && paretoChanged && t === 'pareto')
    || (aw && auditsChanged && t === 'qaudit') || (jw && projectsChanged && t === 'projekt') || (dw && doksChanged && t === 'dok');
  const who = userName();
  for (const a of (Array.isArray(audit) ? audit : [audit]).filter((x) => !skipAudit?.has(x.entityType) && !serverLogged(x.entityType))) {
    next = { ...next, audit: appendAudit(next.audit, { ...a, role: next.role, ...(who ? { user: who } : {}) }) };
  }
  state = next;
  if (!save(state)) toast('Speicher voll – bitte kleinere Fotos verwenden oder alte Daten zurücksetzen.', 'err');
  listeners.forEach((f) => f());
}

/** Zustand neu melden, ohne Inhalt zu ändern (z. B. wenn ein eigener kleiner Store Aufgaben nachliefert) */
export function touchState() { state = { ...state }; listeners.forEach((f) => f()); }

/** Vom Server geladene Slices übernehmen (Adapter-Schicht) – ohne Audit-Eintrag, der Server protokolliert selbst */
export function setSlices(patch: Partial<AppState>) {
  if (!Object.keys(patch).length) return;
  state = { ...state, ...patch };
  save(state);
  listeners.forEach((f) => f());
}

/**
 * Leerer Start einer Firma mit Supabase (AP 1k): Alle Fachdaten kommen vom Server (Adapter), lokal bleiben nur
 * Geräte-Einstellungen (Webhook, KI, QR-Basis) und Zähler. Keine Beispieldaten – auch nicht für Bereiche, die per
 * Schalter noch lokal laufen; die lokalen Beispiel-Generatoren (…Seeded) gelten als erledigt.
 * Demo-Daten einer Firma spielt der Betreiber am Server ein (demo_seed + demo_seed_content).
 */
function cloudBase(): AppState {
  const s = migrate(seedState()) as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s)) out[k] = Array.isArray(v) ? [] : v;
  return {
    ...(out as unknown as AppState), audit: [],
    assetsSeeded: true, mapSeeded: true, risksSeeded: true, skillsSeeded: true, dokProcSeeded: true, dokPkSeeded: true, dokPkMultiSeeded: true,
  };
}

/**
 * Speicherplatz der Firma für die lokalen Reste wählen (nach der Anmeldung über Supabase). Gibt es dort noch keinen
 * Stand, startet die Firma leer (cloudBase) – die Daten lädt die Adapter-Schicht. Anmeldung (Rolle, Stufe, Bereiche)
 * und Server-Slices bleiben erhalten.
 */
export function switchOrgStorage(orgId: string | null) {
  const key = orgId ? `${BASE_KEY}.${orgId}` : BASE_KEY;
  if (key === KEY) return;
  KEY = key;
  const keep = { ...cloudPart(state), role: state.role, dept: state.dept, userLevel: state.userLevel, allowedAreas: state.allowedAreas, me: state.me };
  let stored: AppState | null = null;
  try { const raw = localStorage.getItem(KEY); const s = raw ? (JSON.parse(raw) as AppState) : null; if (s && s.v === 1 && Array.isArray(s.defects)) stored = migrate(s); } catch { /* ignore */ }
  state = { ...(stored ?? (orgId ? cloudBase() : demoExtras(migrate(seedState())))), ...keep };
  save(state);
  listeners.forEach((f) => f());
}

/** Mit Supabase angemeldet (eigener Speicherplatz je Firma): Fachdaten liegen am Server */
export const isCloudSession = () => KEY !== BASE_KEY;

// ---- Feldbezeichnungen für den Audit-Trail ------------------------------------------
const L = {
  defect: { article: 'Artikel / Bauteil', batch: 'Charge / Auftrag', errorType: 'Fehlerart', location: 'Fehlerort', blocked: 'Sofort-Sperre', qty: 'Betroffene Menge', description: 'Fehlerbeschreibung', origin: 'Herkunft', productGroup: 'Produktgruppe', deliveryDate: 'Lieferdatum', fehlerbild: 'Fehlerbild (Pareto)', settlement: 'Abrechnung (Kulanz / verrechnet)', supplier: 'Lieferant', direction: 'Richtung', customer: 'Kunde' },
  analysis: { problem: 'Problemstellung', rootCause: 'Grundursache' },
  report: {
    d1Leader: 'D1 Teamleiter', d1Team: 'D1 Teammitglieder', d1Partner: 'D1 Kunde / Ansprechpartner', d2Problem: 'D2 Problembeschreibung',
    d3Containment: 'D3 Sofortmaßnahmen', d3Customer: 'D3 Kunden-Stellungnahme', d4RootCause: 'D4 Technische Ursache Auftreten', fmeaSkip: '8D→FMEA nicht übertragen (Begründung)', d6Method: 'D6 Prüfmethode',
    d6Result: 'D6 Ergebnis', d6Date: 'D6 Prüfdatum', d7Text: 'D7 Vorbeugung', d8Text: 'D8 Abschluss', d8Date: 'D8 Abschlussdatum',
    title: 'Titel', supplier: 'Lieferant', sponsor: 'Sponsor', startDate: 'Startdatum', effort: 'Aufwand', isNot: 'D2 IST / IST-NICHT', d2Gap: 'D2 Lückenanalyse (GAP)', d3Effect: 'D3 Wirksamkeitsnachweis', d3Risk: 'D3 Restrisiko / Nebenwirkungen',
    d4Tun: 'D4 Technische Ursache Nicht-Entdeckung', d4Sua: 'D4 Systemische Ursache Auftreten', d4Sun: 'D4 Systemische Ursache Nicht-Entdeckung', decision: 'D5 Entscheidungsmatrix', d6Lifted: 'D6 Sofortmaßnahme aufgehoben',
    d7Checks: 'D7 Checkliste', reviewPartner: 'D8 Review-Partner', d8Understood: 'D8 Ursache verstanden', d8Effective: 'D8 Maßnahmen dauerhaft wirksam', d8Comment: 'D8 Kommentar',
  },
  fmea: {
    step: 'Prozessschritt', effect: 'Fehlerfolge', cause: 'Fehlerursache', controls: 'Entdeckungsmaßnahme', b: 'Bedeutung B', a: 'Auftreten A', e: 'Entdeckung E', measure: 'Maßnahme', owner: 'Verantwortlich', due: 'Frist',
    failureMode: 'Fehlerart', effectOwn: 'Fehlerfolge eigenes Werk', effectCustomer: 'Fehlerfolge Kunde', effectUser: 'Fehlerfolge Endnutzer', causeElement: 'Ursachenelement', prevention: 'Vermeidungsmaßnahme',
    special: 'Besonderes Merkmal', actionStatus: 'Maßnahmenstatus', doneDate: 'Umgesetzt am', evidence: 'Wirksamkeitsnachweis', b2: 'Neubewertung B', a2: 'Neubewertung A', e2: 'Neubewertung E', justification: 'Begründung',
  },
  fmeadoc: {
    title: 'Titel', scope: 'Betrachtungsumfang', team: 'Team', nodes: 'Strukturanalyse', functions: 'Funktionsanalyse', meetings: 'Sitzungen', review: 'Review', questions: 'Rückblickende Fragen',
    summary: 'Kurzfassung', conclusion: 'Schlussfolgerung', residualAccepted: 'Restrisiko akzeptiert',
  },
  measure: { title: 'Maßnahme', owner: 'Verantwortlich', due: 'Frist' },
} as const;

const show = (v: unknown) => (v === true ? 'Ja' : v === false ? 'Nein' : v === null || v === undefined || v === '' ? '(leer)' : `„${clip(String(v), 48)}“`);

function diff<T extends object>(old: T, patch: Partial<T>, labels: Record<string, string>): string[] {
  const out: string[] = [];
  for (const k of Object.keys(patch) as (keyof T)[]) {
    const label = labels[k as string];
    if (!label) continue;
    if (typeof patch[k] === 'object' && patch[k] !== null) { if (JSON.stringify(old[k]) !== JSON.stringify(patch[k])) out.push(`${label}: aktualisiert`); continue; }
    if (old[k] !== patch[k]) out.push(`${label}: ${show(old[k])} → ${show(patch[k])}`);
  }
  return out;
}

const STATUS_LABEL: Record<Status, string> = { offen: 'Offen', in_arbeit: 'In Arbeit', in_pruefung: 'In Prüfung', freigegeben: 'Freigegeben' };
export const statusLabel = (s: Status) => STATUS_LABEL[s];

const year = () => new Date().getFullYear();
const pad = (n: number) => String(n).padStart(3, '0');

const setIn = <T extends { id: string }>(arr: T[], id: string, f: (x: T) => T) => arr.map((x) => (x.id === id ? f(x) : x));

/** Audit-Trail-Typ einer Maßnahmen-Quelle (Audit-Maßnahmen laufen im Trail des Audits) */
const et = (r: Measure['refType']): AuditEntry['entityType'] => (r === 'audit' ? 'qaudit' : r === 'workshop' ? 'live' : r);

/** Herkunftsdokument einer Maßnahme (für Audit-Referenz) */
const docOf = (m: Pick<Measure, 'refType' | 'refId'>): { nr: string } | undefined => (m.refType === 'workshop' ? (state.liveSessions ?? []).find((x) => x.id === m.refId) : m.refType === 'lieferant' ? (() => { const x = (state.suppliers ?? []).find((y) => y.id === m.refId); return x ? { nr: x.name } : undefined; })() : m.refType === 'risiko' ? (state.risks ?? []).find((x) => x.id === m.refId) : m.refType === 'review' ? (state.reviews ?? []).find((x) => x.id === m.refId) : m.refType === 'analysis' ? state.analyses.find((x) => x.id === m.refId) : m.refType === '8d' ? state.reports.find((x) => x.id === m.refId) : m.refType === 'sfm' ? state.sfmPoints.find((x) => x.id === m.refId) : m.refType === 'audit' ? state.audits.find((x) => x.id === m.refId) : state.fmea.find((x) => x.id === m.refId));

/** Kurzer Weg: Meldung ist erst erledigt, wenn alle Maßnahmen der Analyse erledigt sind */
function setDirectionLocal(id: string, direction: Direction, reason: string) {
  const d = state.defects.find((x) => x.id === id);
  if (!d || d.direction === direction) return;
  if (d.status === 'freigegeben' && reason.trim().length < DIRECTION_REASON_MIN) { toast('Bei einem abgeschlossenen Fall bitte begründen (mindestens 15 Zeichen).', 'err'); return; }
  if (direction === 'lieferant' && !d.supplierId) { toast('Bei Richtung „Lieferant“ ist der Lieferant Pflicht – bitte zuerst den Lieferanten wählen.', 'err'); return; }
  const leave = leavesOnChange(d, { direction });
  const at = new Date().toISOString();
  commit((s) => ({ ...s, defects: setIn(s.defects, id, (x) => { const y: Defect = { ...x, direction, origin: originOf(direction), directionSource: x.direction ? 'umgestuft' : 'erfasst', directionReason: reason.trim() }; return leave ? applyRelease(y, leave, at) : y; }) }),
    { entityType: 'defect', entityId: id, ref: d.nr, text: `Richtung: ${directionLabel(d.direction)} → ${directionLabel(direction)}${reason.trim() ? ` – ${show(reason.trim())}` : ''}${leave ? ` · Erstprüfung beendet (${leave})` : ''}` });
}
function syncShortPath(analysisId: string) {
  // Supabase: die Meldung folgt am Server den Maßnahmen (Trigger auf measures) – hier nur sofort anzeigen
  fehlerAct(() => syncShortPathLocal(analysisId));
}
function syncShortPathLocal(analysisId: string) {
  const a = state.analyses.find((x) => x.id === analysisId);
  if (!a?.shortClosed) return;
  const d = state.defects.find((x) => x.id === a.defectId);
  if (!d) return;
  const ms = state.measures.filter((m) => m.refType === 'analysis' && m.refId === a.id);
  const allDone = ms.length > 0 && ms.every((m) => m.done);
  const next: Status = allDone ? 'freigegeben' : 'in_pruefung';
  if (d.status === next) return;
  commit((s) => ({ ...s, defects: setIn(s.defects, d.id, (x) => ({ ...x, status: next, closure: allDone ? { kind: 'kurz', action: 'Ursache + Maßnahme', reason: a.shortReason ? a.shortReason : `Alle Maßnahmen aus ${a.nr} erledigt`, by: userName() ?? '', at: new Date().toISOString() } : undefined })) }),
    { entityType: 'defect', entityId: d.id, ref: d.nr, text: allDone ? `Status: → Freigegeben (alle Maßnahmen aus ${a.nr} erledigt – Meldung abgeschlossen)` : `Status: → In Prüfung (Maßnahme aus ${a.nr} wieder offen)` });
}

/** Werkszustand dieses Browsers: entfernt alle ALL-I-CAN-Daten des Geräts (LocalStorage, SessionStorage, IndexedDB) und lädt neu.
 *  Lokaler Prototyp: alle Daten. Mit Supabase (AP 1k): nur Zwischenspeicher, Geräte-Einstellungen und Anmeldung dieses
 *  Browsers – die Daten der Firma am Server bleiben unverändert (dort wird nie gelöscht). */
export async function factoryReset(): Promise<void> {
  const wipe = (st: Storage) => { try { Object.keys(st).filter((k) => k.startsWith('allican.')).forEach((k) => st.removeItem(k)); } catch { /* Privat-Modus */ } };
  wipe(localStorage); wipe(sessionStorage);
  await new Promise<void>((res) => {
    try { const r = indexedDB.deleteDatabase('allican.files'); r.onsuccess = () => res(); r.onerror = () => res(); r.onblocked = () => res(); } catch { res(); }
  });
  location.reload();
}

// ---- Aktionen -----------------------------------------------------------------------
export const act = {
  setRole(role: Role) {
    state = { ...state, role, dept: role === 'melder' ? 'WE' : 'QS' };
    save(state);
    listeners.forEach((f) => f());
  },

  setAi(patch: Partial<Pick<AppState['settings'], 'aiProvider' | 'ollamaUrl' | 'ollamaModel'>>) {
    const label = { sim: 'eingebaute Simulation', ollama: 'lokale KI (Ollama)', n8n: 'n8n (über den App-Server)' } as const;
    commit((s) => ({ ...s, settings: { ...s.settings, ...patch } }), {
      entityType: 'system', entityId: 'settings', ref: 'Einstellungen', text: `KI-Anbindung: ${label[patch.aiProvider ?? 'sim']}${patch.aiProvider === 'ollama' ? ` · Modell ${patch.ollamaModel ?? ''}` : ''}`,
    });
  },

  resetDemo() {
    // Nur lokaler Prototyp – mit Supabase liegen die Fachdaten am Server und werden nie gelöscht (AP 1k)
    if (isCloudSession()) { toast('Mit Supabase werden Fachdaten nicht zurückgesetzt – Datensätze bleiben erhalten.', 'err'); return; }
    // Benutzer, Unternehmen, Sicherheit und die laufende Sitzung bleiben erhalten
    const keep = { role: state.role, dept: state.dept, users: state.users, company: state.company, security: state.security, userLevel: state.userLevel, allowedAreas: state.allowedAreas, me: state.me };
    state = { ...demoExtras(migrate(seedState())), ...keep };
    save(state);
    listeners.forEach((f) => f());
  },

  // ---------- Modul 1 ----------
  addDefect(d: Omit<Defect, 'id' | 'nr' | 'createdAt' | 'reporterRole' | 'reporter' | 'status'>, opts: { id?: string } = {}): Defect {
    const role = state.role;
    const n = state.counters.defect + 1;
    const direction = d.direction ?? deriveDirection(d);
    let rec: Defect = {
      ...withDefectIds(d), direction, directionSource: 'erfasst', origin: originOf(direction), customer: (d.customer ?? '').trim(), id: opts.id ?? uuid(), nr: `F-${year()}-${pad(n)}`, createdAt: new Date().toISOString(), reporterRole: role,
      reporter: state.me ?? (role === 'melder' ? 'M. Probe (Produktion)' : 'A. Beispiel (QM)'), status: 'offen',
    };
    // Paket 5.3a: Review-Werte kommen nie vom Aufrufer; Eintritt nur intern, nicht gesperrt, Abteilung und Firmenschalter an (mit Supabase setzt der Server dasselbe)
    rec = { ...rec, reviewState: undefined, reviewDept: undefined, reviewDue: undefined, reviewBy: undefined, reviewAt: undefined, reviewReason: undefined };
    const reviewDept = (state.departments?.length || isCloudSession() ? state.departments ?? [] : DEFAULT_DEPARTMENTS).find((x) => x.code === (state.dept ?? ''));
    const reviewFlag = featureOn(state.features, FIRST_REVIEW_FLAG);
    if (reviewDept && enters(rec, reviewDept, reviewFlag)) rec = applyEntry(rec, reviewDept, todayISO());
    else if (!reviewDept && !(state.dept ?? '') && entersClarify(rec, [], state.departments?.length || isCloudSession() ? state.departments ?? [] : DEFAULT_DEPARTMENTS, reviewFlag)) rec = applyClarify(rec, todayISO());
    commit((s) => ({ ...s, defects: [rec, ...s.defects], counters: { ...s.counters, defect: n } }), {
      entityType: 'defect', entityId: rec.id, ref: rec.nr,
      text: `Fehlermeldung angelegt (${rec.photos.length} Foto${rec.photos.length === 1 ? '' : 's'}, Sofort-Sperre: ${rec.blocked ? 'Ja' : 'Nein'})${rec.reviewState === 'erstpruefung' ? ` – zur Erstprüfung der Abteilung ${rec.reviewDept}` : ''}`,
    });
    return rec;
  },

  updateDefect(id: string, patch: Partial<Defect>) {
    const old = state.defects.find((x) => x.id === id);
    if (!old) return;
    patch = withDefectIds(patch);
    const lines = diff(old, patch, L.defect);
    if ('supplierId' in patch && (patch.supplierId ?? '') !== (old.supplierId ?? '') && !('supplier' in patch && patch.supplier !== old.supplier)) lines.push(patch.supplierId ? `Lieferantenstamm verknüpft: ${(state.suppliers ?? []).find((x) => x.id === patch.supplierId)?.name ?? ''}` : 'Lieferant als Freitext (nicht im Lieferantenstamm)');
    if (patch.photos && patch.photos.length !== old.photos.length) lines.push(`Fotos: ${old.photos.length} → ${patch.photos.length}`);
    if (!lines.length) return;
    // Paket 5.3a: eine neue Sofort-Sperre beendet die Erstprüfung sofort
    const leave = leavesOnChange(old, { blocked: patch.blocked });
    if (leave) lines.push(`Erstprüfung beendet: ${leave}`);
    commit((s) => ({ ...s, defects: setIn(s.defects, id, (x) => { const y = { ...x, ...patch }; return leave ? applyRelease(y, leave, new Date().toISOString()) : y; }) }),
      lines.map((text) => ({ entityType: 'defect' as const, entityId: id, ref: old.nr, text })));
  },

  /** AP 5.1a: Richtung setzen/ändern; origin folgt (kunde ⇔ reklamation). Bei abgeschlossenen Fällen Pflichtgrund ab 15 Zeichen. */
  setDefectDirection(id: string, direction: Direction, reason = '') { setDirectionLocal(id, direction, reason); },
  setDefectDirectionBulk(ids: string[], direction: Direction, reason: string) {
    if (reason.trim().length < DIRECTION_REASON_MIN) { toast('Bitte begründen (mindestens 15 Zeichen).', 'err'); return; }
    for (const id of ids) setDirectionLocal(id, direction, reason);
  },

  // ---------- Modul 2 ----------
  /** Einstufung „Sofort erledigt“: kleine Abweichung ohne Analyse abschließen (mit Begründung, im Audit-Trail) */
  closeDefectDirect(id: string, action: string, reason: string) {
    const d = state.defects.find((x) => x.id === id);
    if (!d) return;
    if (d.direction === 'kunde' && reason.trim().length < closeReasonMin('kunde')) { toast('Kundenreklamation ohne 8D: bitte begründen (mindestens 15 Zeichen).', 'err'); return; }
    commit((s) => ({ ...s, defects: setIn(s.defects, id, (x) => ({ ...x, status: 'freigegeben', closure: { kind: 'sofort', action, reason: reason.trim(), by: userName() ?? '', at: new Date().toISOString() } })) }),
      { entityType: 'defect', entityId: id, ref: d.nr, text: `Einstufung: Sofort erledigt (${action}) – ${show(reason.trim())}. Status: → Freigegeben, keine Ursachenanalyse nötig` });
  },

  /** Paket 5.3a: Abteilungs-Erstprüfung entscheiden – freigeben oder begründet schließen (ab 15 Zeichen); nichts wird gelöscht */
  decideReview(id: string, action: ReviewAction, reason: string) {
    const d = state.defects.find((x) => x.id === id);
    if (!d || d.reviewState !== 'erstpruefung') return;
    const err = decideError(action, reason);
    if (err) { toast(err, 'err'); return; }
    const by = userName() ?? ''; const at = new Date().toISOString();
    commit((s) => ({ ...s, defects: setIn(s.defects, id, (x) => applyDecision(x, action, reason, by, at)) }),
      { entityType: 'defect', entityId: id, ref: d.nr, text: `Erstprüfung ${d.reviewDept ?? ''}: ${action === 'freigeben' ? 'freigegeben' : 'begründet geschlossen'}${reason.trim() ? ` – ${show(reason.trim())}` : ''}` });
  },

  reopenDefect(id: string, reason: string) {
    const d = state.defects.find((x) => x.id === id);
    if (!d) return;
    commit((s) => ({ ...s, defects: setIn(s.defects, id, (x) => ({ ...x, status: 'offen', closure: undefined })) }),
      { entityType: 'defect', entityId: id, ref: d.nr, text: `Meldung wieder geöffnet – Grund: ${show(reason.trim())}` });
  },

  /** Kurzer Weg: Analyse mit Ursache + Maßnahme(n) abschließen, ohne 8D-Report */
  closeAnalysisShort(analysisId: string, reason = '') {
    const a = state.analyses.find((x) => x.id === analysisId);
    if (!a) return;
    // AP 5.1a: bei Richtung „Kunde“ ist der kurze Weg nur mit Pflichtgrund (mind. 15 Zeichen) möglich – wie am Server
    if (shortReasonRequired(state.defects.find((x) => x.id === a.defectId)?.direction) && reason.trim().length < SHORT_REASON_MIN) { toast('Kundenreklamation ohne 8D: bitte begründen (mindestens 15 Zeichen).', 'err'); return; }
    const n = state.measures.filter((m) => m.refType === 'analysis' && m.refId === analysisId).length;
    commit((s) => ({ ...s, analyses: setIn(s.analyses, analysisId, (x) => ({ ...x, status: 'freigegeben', shortClosed: { by: userName() ?? '', at: new Date().toISOString() }, ...(reason.trim() ? { shortReason: reason.trim() } : {}) })) }),
      { entityType: 'analysis', entityId: analysisId, ref: a.nr, text: `Analyse ohne 8D abgeschlossen (kurzer Weg) – ${n} Maßnahme(n) im Maßnahmen-Cockpit` });
    syncShortPath(analysisId);
  },

  reopenAnalysisShort(analysisId: string, reason: string) {
    const a = state.analyses.find((x) => x.id === analysisId);
    if (!a) return;
    commit((s) => ({ ...s, analyses: setIn(s.analyses, analysisId, (x) => ({ ...x, status: 'in_arbeit', shortClosed: undefined })), defects: setIn(s.defects, a.defectId, (x) => ({ ...x, status: 'in_arbeit', closure: undefined })) }),
      { entityType: 'analysis', entityId: analysisId, ref: a.nr, text: `Kurzer Weg aufgehoben – Grund: ${show(reason.trim())}` });
  },

  startAnalysis(defectId: string): Analysis {
    const ex = state.analyses.find((a) => a.defectId === defectId);
    if (ex) return ex;
    const d = state.defects.find((x) => x.id === defectId)!;
    const n = state.counters.analysis + 1;
    const a: Analysis = {
      id: uuid(), defectId, nr: `A-${year()}-${pad(n)}`, createdAt: new Date().toISOString(), problem: d.description,
      whys: ['', '', '', '', ''], rootCause: '', status: 'offen', reportId: null,
      ishikawa: { Mensch: [], Maschine: [], Methode: [], Material: [], Mitwelt: [], Messung: [], Management: [] },
    };
    commit((s) => ({
      ...s,
      analyses: [a, ...s.analyses],
      defects: setIn(s.defects, defectId, (x) => (x.status === 'offen' ? { ...x, status: 'in_arbeit' } : x)),
      counters: { ...s.counters, analysis: n },
    }), [
      { entityType: 'analysis', entityId: a.id, ref: a.nr, text: `Ursachenanalyse aus ${d.nr} gestartet (Stammdaten übernommen)` },
      ...(d.status === 'offen' ? [{ entityType: 'defect' as const, entityId: d.id, ref: d.nr, text: 'Status: Offen → In Arbeit (Analyse gestartet)' }] : []),
    ]);
    return a;
  },

  updateAnalysis(id: string, patch: Partial<Pick<Analysis, 'problem' | 'rootCause'>>, whyIndex?: number, whyValue?: string) {
    const old = state.analyses.find((x) => x.id === id);
    if (!old) return;
    const lines = diff(old, patch, L.analysis);
    let whys = old.whys;
    if (whyIndex !== undefined && whyValue !== undefined && old.whys[whyIndex] !== whyValue) {
      lines.push(`Warum ${whyIndex + 1}: ${show(old.whys[whyIndex])} → ${show(whyValue)}`);
      whys = old.whys.map((w, i) => (i === whyIndex ? whyValue : w));
    }
    if (!lines.length) return;
    commit((s) => ({ ...s, analyses: setIn(s.analyses, id, (x) => ({ ...x, ...patch, whys, status: x.status === 'offen' ? 'in_arbeit' : x.status })) }),
      lines.map((text) => ({ entityType: 'analysis' as const, entityId: id, ref: old.nr, text })));
  },

  updateCause(id: string, cat: M7Cat, causeId: string, patch: Partial<IshikawaCause>) {
    const a = state.analyses.find((x) => x.id === id);
    const c = a?.ishikawa[cat].find((x) => x.id === causeId);
    if (!a || !c) return;
    const lines: string[] = [];
    if (patch.eval !== undefined && patch.eval !== c.eval) lines.push(`Bewertung: ${EVAL_LABEL[c.eval ?? 'moeglich']} → ${EVAL_LABEL[patch.eval]}`);
    if (patch.side !== undefined && patch.side !== (c.side ?? 'auftreten')) lines.push(`Zuordnung: ${patch.side === 'auftreten' ? 'Auftreten' : 'Nicht-Entdeckung'}`);
    if (patch.evidence !== undefined && patch.evidence !== (c.evidence ?? '')) lines.push(`Nachweis: ${show(patch.evidence)}`);
    if (patch.owner !== undefined && patch.owner !== (c.owner ?? '')) lines.push(`Verantwortlich: ${show(patch.owner)}`);
    if (patch.due !== undefined && patch.due !== (c.due ?? '')) lines.push(`Termin: ${show(patch.due)}`);
    if (!lines.length) return;
    const next = { ...patch };
    if (patch.eval) next.likely = patch.eval === 'wahrscheinlich' || patch.eval === 'bestaetigt';
    commit((s) => ({ ...s, analyses: setIn(s.analyses, id, (x) => ({ ...x, ishikawa: { ...x.ishikawa, [cat]: x.ishikawa[cat].map((y) => (y.id === causeId ? { ...y, ...next } : y)) } })) }),
      lines.map((t) => ({ entityType: 'analysis' as const, entityId: id, ref: a.nr, text: `Ishikawa ${cat} – ${show(c.text)}: ${t}` })));
  },

  addCause(id: string, cat: M7Cat, text: string, fromAI = false, side: CauseSide = 'auftreten') {
    const a = state.analyses.find((x) => x.id === id);
    if (!a || !text.trim()) return;
    commit((s) => ({ ...s, analyses: setIn(s.analyses, id, (x) => ({ ...x, status: x.status === 'offen' ? 'in_arbeit' : x.status, ishikawa: { ...x.ishikawa, [cat]: [...x.ishikawa[cat], { id: uid(), text: text.trim(), likely: false, side, eval: 'moeglich' }] } })) }),
      { entityType: 'analysis', entityId: id, ref: a.nr, text: `Ishikawa ${cat}: Ursache ergänzt – ${show(text.trim())}${fromAI ? ' (aus KI-Vorschlag übernommen)' : ''}` });
  },

  removeCause(id: string, cat: M7Cat, causeId: string) {
    const a = state.analyses.find((x) => x.id === id);
    const c = a?.ishikawa[cat].find((x) => x.id === causeId);
    if (!a || !c) return;
    commit((s) => ({ ...s, analyses: setIn(s.analyses, id, (x) => ({ ...x, ishikawa: { ...x.ishikawa, [cat]: x.ishikawa[cat].filter((y) => y.id !== causeId) } })) }),
      { entityType: 'analysis', entityId: id, ref: a.nr, text: `Ishikawa ${cat}: Ursache entfernt – ${show(c.text)}` });
  },

  toggleLikely(id: string, cat: M7Cat, causeId: string) {
    const a = state.analyses.find((x) => x.id === id);
    const c = a?.ishikawa[cat].find((x) => x.id === causeId);
    if (!a || !c) return;
    commit((s) => ({ ...s, analyses: setIn(s.analyses, id, (x) => ({ ...x, ishikawa: { ...x.ishikawa, [cat]: x.ishikawa[cat].map((y) => (y.id === causeId ? { ...y, likely: !y.likely } : y)) } })) }),
      { entityType: 'analysis', entityId: id, ref: a.nr, text: `Ishikawa ${cat}: ${show(c.text)} als ${c.likely ? 'nicht mehr ' : ''}wahrscheinlich markiert` });
  },

  // ---------- Modul 3 ----------
  createReport(analysisId: string): Report8D {
    const a = state.analyses.find((x) => x.id === analysisId)!;
    if (a.reportId) return state.reports.find((r) => r.id === a.reportId)!;
    const d = state.defects.find((x) => x.id === a.defectId)!;
    const n = state.counters.report + 1;
    const r: Report8D = {
      id: uuid(), nr: `8D-${year()}-${pad(n)}`, defectId: d.id, analysisId, createdAt: new Date().toISOString(), status: 'in_arbeit',
      d1Leader: state.role === 'bearbeiter' || state.role === 'leitung' ? 'A. Beispiel (QM)' : '', d1Team: '', d1Partner: '',
      d2Problem: a.problem || d.description,
      d3Containment: d.blocked ? `Betroffene Ware (${d.qty ?? '?'} Stk., ${d.batch}) gesperrt und gekennzeichnet. ` : '',
      d3Customer: '', d4RootCause: a.rootCause,
      d6Method: '', d6Result: '', d6Date: '', d7Text: '', d8Text: '', d8Date: '', approvedBy: null, approvedAt: null,
      ...reportExtras(), title: d.errorType, startDate: todayISO(),
      isNot: { ...emptyIsNot(), was: { ...emptyIsNot().was, is: `${d.errorType} an ${d.article}` }, wo: { ...emptyIsNot().wo, is: d.location }, wieviel: { ...emptyIsNot().wieviel, is: d.qty ? `${d.qty} Stk.` : '' } },
    };
    commit((s) => ({
      ...s, reports: [r, ...s.reports], analyses: setIn(s.analyses, analysisId, (x) => ({ ...x, reportId: r.id, status: 'freigegeben' })),
      counters: { ...s.counters, report: n },
    }), [
      { entityType: '8d', entityId: r.id, ref: r.nr, text: `8D-Report aus ${a.nr} / ${d.nr} angelegt (D1–D4 aus Meldung und Analyse vorbefüllt)` },
      { entityType: 'analysis', entityId: analysisId, ref: a.nr, text: `In 8D-Report ${r.nr} überführt` },
    ]);
    return r;
  },

  updateReport(id: string, patch: Partial<Report8D>) {
    const old = state.reports.find((x) => x.id === id);
    if (!old) return;
    const lines = diff(old, patch, L.report);
    if ('supplierId' in patch && (patch.supplierId ?? '') !== (old.supplierId ?? '')) lines.push(patch.supplierId ? `Lieferantenstamm verknüpft: ${(state.suppliers ?? []).find((x) => x.id === patch.supplierId)?.name ?? ''}` : 'Lieferant als Freitext (nicht im Lieferantenstamm)');
    if (!lines.length) return;
    commit((s) => ({ ...s, reports: setIn(s.reports, id, (x) => ({ ...x, ...patch, status: x.status === 'offen' ? 'in_arbeit' : x.status })) }),
      lines.map((text) => ({ entityType: '8d' as const, entityId: id, ref: old.nr, text })));
  },

  setReportStatus(id: string, to: Status, note?: string) {
    const r = state.reports.find((x) => x.id === id);
    if (!r || r.status === to) return;
    const approved = to === 'freigegeben';
    commit((s) => ({
      ...s,
      reports: setIn(s.reports, id, (x) => ({ ...x, status: to, approvedBy: approved ? 'QM-Leitung' : null, approvedAt: approved ? new Date().toISOString() : null })),
      defects: setIn(s.defects, r.defectId, (x) => ({ ...x, status: approved ? 'freigegeben' : 'in_arbeit' })),
    }), {
      entityType: '8d', entityId: id, ref: r.nr, text: `Status: ${statusLabel(r.status)} → ${statusLabel(to)}${note ? ` (${note})` : ''}`,
    });
  },

  // ---------- Maßnahmen (8D D5/D7, FMEA) ----------
  addMeasure(m: Pick<Measure, 'refType' | 'refId' | 'phase' | 'title' | 'owner' | 'due'> & Partial<Pick<Measure, 'kind' | 'verifyDue'>>) {
    const rec: Measure = { ...m, id: uuid(), done: false, doneAt: null, createdAt: new Date().toISOString() };
    const doc = docOf(m);
    commit((s) => ({ ...s, measures: [...s.measures, rec] }), massnahmenCloud() ? [] : {
      entityType: et(m.refType), entityId: m.refId, ref: doc?.nr ?? '', text: `${m.phase}-Maßnahme angelegt: ${show(m.title)} – ${m.owner}, Frist ${m.due} (erscheint im Maßnahmen-Cockpit)`,
    });
  },

  updateMeasure(id: string, patch: Partial<Pick<Measure, 'title' | 'owner' | 'due'>>) {
    const old = state.measures.find((x) => x.id === id);
    if (!old) return;
    const lines = diff(old, patch, L.measure);
    if (!lines.length) return;
    const doc = docOf(old);
    commit((s) => ({ ...s, measures: setIn(s.measures, id, (x) => ({ ...x, ...patch })) }),
      massnahmenCloud() ? [] : lines.map((text) => ({ entityType: et(old.refType), entityId: old.refId, ref: doc?.nr ?? '', text: `${old.phase}-Maßnahme – ${text}` })));
  },

  toggleMeasure(id: string) {
    // Maßnahme zu einem Risiko / Beschluss einer Managementbewertung auf dem Server (Bereich „risiken“ über Supabase, AP 1d):
    // sofort anzeigen, im Hintergrund speichern – Zeitpunkt und Audit-Eintrag setzt die Datenbank
    const cm = cloudMeasureOf(state, id);
    const w = cm ? risikenCloud() : null;
    if (cm && w) {
      const done = !cm.done;
      setSlices({ cloudMeasures: (state.cloudMeasures ?? []).map((x) => (x.id === id ? { ...x, done, doneAt: done ? todayISO() : null } : x)) });
      background(w.setMeasureDone(cm, done));
      return;
    }
    const old = state.measures.find((x) => x.id === id);
    if (!old) return;
    // Änderung erst nach Freigabe umsetzen; geprüfte Maßnahme bleibt erledigt (wie measures_extra_guard)
    if (!old.done && !mayComplete(old)) { toast('Eine Änderung gilt erst nach der Freigabe als erledigt.'); return; }
    if (old.done && verifyClosed(old)) { toast('Die Wirksamkeit ist geprüft – die Maßnahme bleibt erledigt.'); return; }
    const doc = docOf(old);
    commit((s) => ({
      ...s, measures: setIn(s.measures, id, (x) => ({ ...x, done: !x.done, doneAt: !x.done ? todayISO() : null })),
      // Pareto-Bewertung (FB-PA-01) zieht den Status aus dem Maßnahmen-Cockpit mit
      paretoSheets: old.refType === 'pareto' ? s.paretoSheets.map((sh) => sh.id !== old.refId ? sh : { ...sh, items: Object.fromEntries(Object.entries(sh.items).map(([k, it]) => [k, it.measureId === id ? { ...it, status: old.done ? 'offen' : 'abgeschlossen' } : it])) }) : s.paretoSheets,
    }), massnahmenCloud() ? [] : {
      entityType: et(old.refType), entityId: old.refId, ref: doc?.nr ?? (old.refType === 'pareto' ? `Pareto ${old.refId}` : ''), text: `${old.phase}-Maßnahme ${show(old.title)} als ${old.done ? 'wieder offen' : 'erledigt'} gesetzt`,
    });
    if (old.refType === 'analysis') syncShortPath(old.refId);
  },

  /** Typ, Änderungs-Block und Nachprüfung (Migration 20261218100000). Rückgabe: Fehlermeldung oder null. Lokal gelten dieselben Regeln wie in der Datenbank. */
  setMeasureKind(id: string, kind: MeasureKind): string | null {
    const old = state.measures.find((x) => x.id === id);
    if (!old || !supportsExtras(old)) return 'Typ und Nachprüfung gibt es nur für Maßnahmen aus 8D, FMEA, Pareto, Shopfloor, Audit, Lieferant, LPA und Workshop.';
    if (kindOf(old) === kind) return null;
    if (changeLocked(old) || verifyClosed(old)) return 'Typ ist nach Freigabe bzw. abgeschlossener Wirksamkeitsprüfung fest.';
    const doc = docOf(old);
    commit((s) => ({ ...s, measures: setIn(s.measures, id, (x) => ({ ...x, kind, change: kind === 'aenderung' ? changeOf(x) : undefined })) }),
      massnahmenCloud() ? [] : { entityType: et(old.refType), entityId: old.refId, ref: doc?.nr ?? '', text: `${old.phase}-Maßnahme – Typ: ${KIND_LABEL[kindOf(old)]} → ${KIND_LABEL[kind]}` });
    return null;
  },

  saveMeasureChange(id: string, c: { purpose: string; consequences: string; resources: string }): string | null {
    const old = state.measures.find((x) => x.id === id);
    if (!old || kindOf(old) !== 'aenderung') return 'Der Block gehört zum Typ „Änderung“.';
    if (changeLocked(old)) return 'Eine freigegebene Änderung ist unveränderlich.';
    const doc = docOf(old);
    commit((s) => ({ ...s, measures: setIn(s.measures, id, (x) => ({ ...x, change: { ...changeOf(x), ...c } })) }),
      massnahmenCloud() ? [] : { entityType: et(old.refType), entityId: old.refId, ref: doc?.nr ?? '', text: `${old.phase}-Maßnahme ${show(old.title)}: Änderungs-Block (6.3 / 8.5.6) bearbeitet` });
    return null;
  },

  /** Freigabe der Änderung: Person und Zeitpunkt setzt mit Supabase die Datenbank (Recht „Freigeben“) */
  approveMeasureChange(id: string): string | null {
    const old = state.measures.find((x) => x.id === id);
    if (!old) return 'Maßnahme nicht gefunden.';
    const err = approveError(old);
    if (err) return err;
    const who = userName() ?? 'QM-Leitung'; const doc = docOf(old);
    commit((s) => ({ ...s, measures: setIn(s.measures, id, (x) => ({ ...x, change: { ...changeOf(x), approved: true, approvedBy: who, approvedAt: new Date().toISOString() } })) }),
      massnahmenCloud() ? [] : { entityType: et(old.refType), entityId: old.refId, ref: doc?.nr ?? '', text: `${old.phase}-Maßnahme ${show(old.title)}: Änderung freigegeben (${who})` });
    return null;
  },

  setMeasureVerifyDue(id: string, due: string | null): string | null {
    const old = state.measures.find((x) => x.id === id);
    if (!old || !supportsExtras(old)) return 'Nachprüfung gibt es nur für Maßnahmen aus 8D, FMEA, Pareto, Shopfloor, Audit, Lieferant, LPA und Workshop.';
    if (verifyClosed(old)) return 'Die Wirksamkeitsprüfung ist abgeschlossen und unveränderlich.';
    if (due) { const e = verifyDueError(due, old.createdAt); if (e) return e; }
    if ((old.verifyDue || null) === (due || null)) return null;
    const doc = docOf(old);
    commit((s) => ({ ...s, measures: setIn(s.measures, id, (x) => ({ ...x, verifyDue: due ?? '', verifyResult: due ? 'offen' : null })) }),
      massnahmenCloud() ? [] : { entityType: et(old.refType), entityId: old.refId, ref: doc?.nr ?? '', text: `${old.phase}-Maßnahme ${show(old.title)}: ${due ? `Nachprüfung am ${due} (${VERIFY_LABEL.geplant})` : 'Nachprüfungstermin entfernt'}` });
    return null;
  },

  closeMeasureVerify(id: string, result: 'wirksam' | 'nicht_wirksam', note: string): string | null {
    const old = state.measures.find((x) => x.id === id);
    if (!old || !supportsExtras(old)) return 'Maßnahme nicht gefunden.';
    const err = verifyCloseError(old, result, note);
    if (err) return err;
    const who = userName() ?? ''; const doc = docOf(old); const n = note.trim();
    commit((s) => ({ ...s, measures: setIn(s.measures, id, (x) => ({ ...x, verifyResult: result, verifyNote: n, verifyAt: new Date().toISOString(), verifyBy: who })) }),
      massnahmenCloud() ? [] : { entityType: et(old.refType), entityId: old.refId, ref: doc?.nr ?? '', text: `${old.phase}-Maßnahme ${show(old.title)}: Wirksamkeit geprüft – ${result === 'wirksam' ? 'wirksam' : 'NICHT wirksam'}${n ? ` (${clip(n, 80)})` : ''}` });
    return null;
  },

  removeMeasure(id: string) {
    const old = state.measures.find((x) => x.id === id);
    if (!old) return;
    const doc = docOf(old);
    commit((s) => ({ ...s, measures: s.measures.filter((x) => x.id !== id) }), massnahmenCloud() ? [] : {
      entityType: et(old.refType), entityId: old.refId, ref: doc?.nr ?? '', text: `${old.phase}-Maßnahme entfernt: ${show(old.title)}`,
    });
  },

  // ---------- Modul 4 ----------
  addFmea(p: Partial<FmeaRow> = {}): FmeaRow {
    const n = state.counters.fmea + 1;
    let docs = state.fmeaDocs;
    let docId = p.docId;
    let extraDoc: FmeaDoc | null = null;
    if (!docId) {
      // Zeilen ohne Ziel (z. B. aus D7 eines 8D-Reports) landen in der Sammel-FMEA „Aus 8D-Reports“
      let inbox = docs.find((d) => d.title === 'Sammel-FMEA aus 8D-Reports');
      if (!inbox) {
        const dn = (state.counters.fmeaDoc ?? docs.length) + 1;
        extraDoc = newDoc({ nr: `FMEA-${year()}-${pad(dn)}`, projectId: state.fmeaProjects[0]?.id ?? '', type: 'pfmea', title: 'Sammel-FMEA aus 8D-Reports' });
        extraDoc.scope.goal = 'Sammelstelle für Fehlerketten, die aus D7 (Vorbeugung) von 8D-Reports angelegt wurden. Von hier in die passende Familien-/Projekt-FMEA übernehmen.';
        inbox = extraDoc;
      }
      docId = inbox.id;
    }
    const doc = (extraDoc ?? docs.find((d) => d.id === docId))!;
    const node = p.nodeId ? doc.nodes.find((x) => x.id === p.nodeId) : undefined;
    const r: FmeaRow = {
      ...rowDefaults(docId), id: uuid(), nr: `P-${pad(n)}`, step: node?.name ?? '', effect: '', cause: '', controls: '', b: 5, a: 5, e: 5, measure: '', owner: '', due: '',
      status: 'in_arbeit', sourceReportId: null, createdAt: new Date().toISOString(), ...p, docId,
    } as FmeaRow;
    commit((s) => ({
      ...s, fmea: [...s.fmea, r], fmeaDocs: extraDoc ? [...s.fmeaDocs, extraDoc] : setIn(s.fmeaDocs, docId!, (x) => ({ ...x, status: x.status === 'in_pruefung' ? 'in_arbeit' : x.status, updatedAt: new Date().toISOString() })),
      counters: { ...s.counters, fmea: n, fmeaDoc: extraDoc ? (s.counters.fmeaDoc ?? 0) + 1 : s.counters.fmeaDoc },
    }), {
      entityType: 'fmea', entityId: r.id, ref: `${doc.nr} / ${r.nr}`, text: p.sourceReportId ? `Fehlerkette aus ${state.reports.find((x) => x.id === p.sourceReportId)?.nr} angelegt (D7-Verweis)` : 'Fehlerkette angelegt',
    });
    return r;
  },

  updateFmea(id: string, patch: Partial<FmeaRow>) {
    const old = state.fmea.find((x) => x.id === id);
    if (!old) return;
    const lines = diff(old, { ...patch, failureKind: undefined }, L.fmea);
    if ('failureKind' in patch && (old.failureKind ?? null) !== (patch.failureKind ?? null)) {
      const nm = (k: unknown) => failureKindInfo(k)?.label ?? '(leer)';
      lines.push(`Fehlerart (Auswahl): ${nm(old.failureKind)} → ${nm(patch.failureKind)}`);
    }
    if (!lines.length) return;
    const doc = state.fmeaDocs.find((d) => d.id === old.docId);
    const p2: Partial<FmeaRow> = { ...patch };
    if ('effectOwn' in patch || 'effectCustomer' in patch || 'effectUser' in patch) {
      const m = { ...old, ...patch };
      p2.effect = m.effectUser || m.effectCustomer || m.effectOwn || '';
    }
    if (patch.nodeId !== undefined) p2.step = doc?.nodes.find((x) => x.id === patch.nodeId)?.name ?? old.step;
    if (patch.actionStatus === 'abgeschlossen' && !old.doneDate && !patch.doneDate) p2.doneDate = todayISO();
    const nextRow: FmeaRow = { ...old, ...p2, rev: (old.rev ?? 1) + 1, status: 'in_arbeit' };
    const wasReleased = old.status === 'freigegeben';
    const audits: AuditDraft[] = lines.map((text) => ({ entityType: 'fmea' as const, entityId: id, ref: `${doc?.nr ?? ''} / ${old.nr}`, text }));
    if (wasReleased) audits.push({ entityType: 'fmea', entityId: id, ref: `${doc?.nr ?? ''} / ${old.nr}`, text: 'Status: Freigegeben → In Arbeit (Änderung erfordert neue Freigabe)' });
    commit((s) => {
      let measures = s.measures;
      const ex = measures.find((m) => m.refType === 'fmea' && m.refId === id);
      const complete = nextRow.measure.trim() && nextRow.owner.trim() && nextRow.due;
      const finished = nextRow.actionStatus === 'abgeschlossen' || nextRow.actionStatus === 'verworfen';
      if (complete && ex) measures = measures.map((m) => (m === ex ? { ...m, title: nextRow.measure, owner: nextRow.owner, due: nextRow.due, done: finished ? true : m.done && nextRow.actionStatus !== 'offen' ? m.done : finished, doneAt: finished ? m.doneAt ?? (nextRow.doneDate || todayISO()) : null } : m));
      else if (complete) measures = [...measures, { id: uuid(), refType: 'fmea', refId: id, phase: 'FMEA', title: nextRow.measure, owner: nextRow.owner, due: nextRow.due, done: finished, doneAt: finished ? todayISO() : null, createdAt: new Date().toISOString() }];
      else if (ex && !ex.done) measures = measures.filter((m) => m !== ex);
      return {
        ...s, fmea: setIn(s.fmea, id, () => nextRow), measures,
        fmeaDocs: setIn(s.fmeaDocs, old.docId, (d) => ({ ...d, status: d.status === 'in_pruefung' || d.status === 'freigegeben' ? 'in_arbeit' : d.status, updatedAt: new Date().toISOString() })),
      };
    }, audits);
  },

  // ---------- Mehrfachquellen je Fehlerkette (Paket 2.1; Tabelle fmea_row_sources) ----------
  addFmeaSource(rowId: string, type: FmeaSourceType, sourceId: string, note = ''): FmeaRowSource | null {
    const row = state.fmea.find((x) => x.id === rowId);
    const doc = row ? state.fmeaDocs.find((d) => d.id === row.docId) : undefined;
    if (!row || !doc) return null;
    if (doc.status === 'freigegeben') { toast('Quellen einer freigegebenen FMEA sind gesperrt – dafür eine neue Revision starten.', 'warn'); return null; }
    const problem = linkProblem(state.fmeaSources, rowId, type, sourceId, row);
    if (problem) { toast(problem, 'warn'); return null; }
    const info = sourceInfo(state, type, sourceId);
    if (!info) { toast('Diese Quelle gibt es nicht (mehr).', 'warn'); return null; }
    const rec: FmeaRowSource = { id: uuid(), docId: doc.id, rowId, type, sourceId, label: clip(info.label, 300), note: clip(note.trim(), 500), revFrom: doc.rev, removed: false, createdAt: new Date().toISOString() };
    commit((s) => ({ ...s, fmeaSources: [...(s.fmeaSources ?? []), rec], fmeaDocs: setIn(s.fmeaDocs, doc.id, (d) => ({ ...d, status: d.status === 'in_pruefung' ? 'in_arbeit' : d.status })) }),
      { entityType: 'fmea', entityId: rowId, ref: `${doc.nr} / ${row.nr}`, text: `Quelle verknüpft: ${sourceTypeLabel(type)} ${rec.label}` });
    return rec;
  },
  /** Entfernen = Soft-Unlink: bleibt als Historie (in früheren Revisionen sichtbar) und kann neu verknüpft werden */
  removeFmeaSource(id: string) {
    const src = (state.fmeaSources ?? []).find((x) => x.id === id);
    const row = src ? state.fmea.find((x) => x.id === src.rowId) : undefined;
    const doc = src ? state.fmeaDocs.find((d) => d.id === src.docId) : undefined;
    if (!src || !row || !doc || src.removed) return;
    if (doc.status === 'freigegeben') { toast('Quellen einer freigegebenen FMEA sind gesperrt – dafür eine neue Revision starten.', 'warn'); return; }
    const at = new Date().toISOString();
    commit((s) => ({ ...s, fmeaSources: (s.fmeaSources ?? []).map((x) => (x.id === id ? { ...x, removed: true, removedAt: at, removedInRev: doc.rev } : x)), fmeaDocs: setIn(s.fmeaDocs, doc.id, (d) => ({ ...d, status: d.status === 'in_pruefung' ? 'in_arbeit' : d.status })) }),
      { entityType: 'fmea', entityId: row.id, ref: `${doc.nr} / ${row.nr}`, text: `Quelle entfernt (bleibt in früheren Revisionen sichtbar): ${sourceTypeLabel(src.type)} ${src.label}` });
  },
  setFmeaSourceNote(id: string, note: string) {
    const src = (state.fmeaSources ?? []).find((x) => x.id === id);
    const row = src ? state.fmea.find((x) => x.id === src.rowId) : undefined;
    const doc = src ? state.fmeaDocs.find((d) => d.id === src.docId) : undefined;
    if (!src || !row || !doc || src.removed || doc.status === 'freigegeben' || src.frozenRev || clip(note.trim(), 500) === src.note) return;
    commit((s) => ({ ...s, fmeaSources: (s.fmeaSources ?? []).map((x) => (x.id === id ? { ...x, note: clip(note.trim(), 500) } : x)) }),
      { entityType: 'fmea', entityId: row.id, ref: `${doc.nr} / ${row.nr}`, text: `Notiz zur Quelle geändert: ${sourceTypeLabel(src.type)} ${src.label}` });
  },

  removeFmea(id: string) {
    const old = state.fmea.find((x) => x.id === id);
    if (!old) return;
    const doc = state.fmeaDocs.find((d) => d.id === old.docId);
    commit((s) => ({ ...s, fmea: s.fmea.filter((x) => x.id !== id), measures: s.measures.filter((m) => !(m.refType === 'fmea' && m.refId === id)) }), {
      entityType: 'fmea', entityId: id, ref: `${doc?.nr ?? ''} / ${old.nr}`, text: `Fehlerkette entfernt (${show(old.failureMode || old.step)})`,
    });
  },

  // ---------- FMEA-Ordnerstruktur (Projekt → Familie/Variante → FMEA) ----------
  addProject(p: Pick<FmeaProject, 'name' | 'customer' | 'product' | 'description' | 'productRef'>): FmeaProject {
    const n = (state.counters.fmeaProject ?? state.fmeaProjects.length) + 1;
    const rec: FmeaProject = { ...p, id: uuid(), nr: `PRJ-${year()}-${pad(n)}`, createdAt: new Date().toISOString() };
    commit((s) => ({ ...s, fmeaProjects: [...s.fmeaProjects, rec], counters: { ...s.counters, fmeaProject: n } }), { entityType: 'fmeadoc', entityId: rec.id, ref: rec.nr, text: `FMEA-Projekt angelegt: ${show(rec.name)}` });
    return rec;
  },

  addDoc(p: { projectId: string; type: FmeaType; title: string; kind: FmeaDoc['kind']; parentId?: string | null }): FmeaDoc {
    const n = (state.counters.fmeaDoc ?? state.fmeaDocs.length) + 1;
    const doc = newDoc({ ...p, nr: `FMEA-${year()}-${pad(n)}` });
    const parent = p.kind === 'variante' && p.parentId ? state.fmeaDocs.find((d) => d.id === p.parentId) : undefined;
    let newRows: FmeaRow[] = [];
    let counter = state.counters.fmea;
    if (parent) {
      const map = new Map<string, string>();
      doc.nodes = parent.nodes.map((x) => { const id = uid(); map.set(x.id, id); return { ...x, id }; }).map((x) => ({ ...x, parentId: x.parentId ? map.get(x.parentId) ?? null : null }));
      const fmap = new Map<string, string>();
      doc.functions = parent.functions.map((f) => { const id = uid(); fmap.set(f.id, id); return { ...f, id, nodeId: map.get(f.nodeId) ?? f.nodeId }; });
      doc.scope = { ...parent.scope, sourceReportIds: [...parent.scope.sourceReportIds] };
      doc.team = parent.team.map((m) => ({ ...m, id: uid() }));
      newRows = state.fmea.filter((r) => r.docId === parent.id).map((r) => {
        counter += 1;
        return { ...r, id: uuid(), nr: `P-${pad(counter)}`, docId: doc.id, nodeId: r.nodeId ? map.get(r.nodeId) ?? null : null, functionId: r.functionId ? fmap.get(r.functionId) ?? null : null,
          status: 'in_arbeit', measure: '', owner: '', due: '', actionStatus: 'offen', doneDate: '', evidence: '', b2: null, a2: null, e2: null, sourceReportId: null, createdAt: new Date().toISOString(),
          baseRowId: r.id, baseRev: r.rev ?? 1, rev: 1, blockId: null };
      });
    }
    commit((s) => ({ ...s, fmeaDocs: [...s.fmeaDocs, doc], fmea: [...s.fmea, ...newRows], counters: { ...s.counters, fmeaDoc: n, fmea: counter } }), [
      { entityType: 'fmeadoc', entityId: doc.id, ref: doc.nr, text: `${p.type === 'pfmea' ? 'Prozess' : 'Design'}-FMEA angelegt: ${show(doc.title)}${parent ? ` – Variante der Familie ${parent.nr} (${newRows.length} Fehlerketten übernommen)` : ''}` },
    ]);
    return doc;
  },

  updateDoc(id: string, patch: Partial<FmeaDoc>, text?: string) {
    const old = state.fmeaDocs.find((d) => d.id === id);
    if (!old) return;
    const lines = text ? [text] : diff(old, patch, L.fmeadoc);
    if (!lines.length) return;
    commit((s) => ({ ...s, fmeaDocs: setIn(s.fmeaDocs, id, (d) => ({ ...d, ...patch, status: d.status === 'in_pruefung' ? 'in_arbeit' : d.status, updatedAt: new Date().toISOString() })) }),
      lines.map((t) => ({ entityType: 'fmeadoc' as const, entityId: id, ref: old.nr, text: t })));
  },

  removeNode(docId: string, nodeId: string) {
    const d = state.fmeaDocs.find((x) => x.id === docId);
    if (!d) return;
    const kill = new Set<string>([nodeId]);
    let grew = true;
    while (grew) { grew = false; d.nodes.forEach((n) => { if (n.parentId && kill.has(n.parentId) && !kill.has(n.id)) { kill.add(n.id); grew = true; } }); }
    const name = d.nodes.find((n) => n.id === nodeId)?.name ?? '';
    commit((s) => ({
      ...s,
      fmeaDocs: setIn(s.fmeaDocs, docId, (x) => ({ ...x, nodes: x.nodes.filter((n) => !kill.has(n.id)), functions: x.functions.filter((f) => !kill.has(f.nodeId)), status: x.status === 'in_pruefung' ? 'in_arbeit' : x.status, updatedAt: new Date().toISOString() })),
      fmea: s.fmea.map((r) => (r.docId === docId && r.nodeId && kill.has(r.nodeId) ? { ...r, nodeId: null, functionId: null } : r)),
    }), { entityType: 'fmeadoc', entityId: docId, ref: d.nr, text: `Strukturelement entfernt: ${show(name)}${kill.size > 1 ? ` (inkl. ${kill.size - 1} untergeordnete)` : ''}` });
  },

  /** Baustein aus der Bibliothek in eine FMEA einfügen (Strukturelement + Funktionen + Fehlerketten) */
  insertBlock(docId: string, blockId: string, parentId: string | null) {
    const d = state.fmeaDocs.find((x) => x.id === docId);
    const b = state.fmeaBlocks.find((x) => x.id === blockId);
    if (!d || !b) return;
    const node: FmeaNode = { id: uid(), parentId, name: b.name, kind: b.nodeKind };
    const fns: FmeaFunction[] = b.functions.map((f) => ({ id: uid(), nodeId: node.id, text: f.text, requirement: f.requirement }));
    let counter = state.counters.fmea;
    const rows: FmeaRow[] = b.chains.map((c) => {
      counter += 1;
      return { ...rowDefaults(docId), id: uuid(), nr: `P-${pad(counter)}`, step: b.name, effect: c.effectUser || c.effectCustomer || c.effectOwn, cause: c.cause, controls: c.controls, b: c.b, a: c.a, e: c.e,
        measure: '', owner: '', due: '', status: 'in_arbeit', sourceReportId: null, createdAt: new Date().toISOString(), docId, nodeId: node.id, functionId: fns[c.fn]?.id ?? null, failureMode: c.failureMode,
        effectOwn: c.effectOwn, effectCustomer: c.effectCustomer, effectUser: c.effectUser, causeElement: c.causeElement, prevention: c.prevention, blockId: b.id } as FmeaRow;
    });
    commit((s) => ({
      ...s, fmeaDocs: setIn(s.fmeaDocs, docId, (x) => ({ ...x, nodes: [...x.nodes, node], functions: [...x.functions, ...fns], status: x.status === 'in_pruefung' ? 'in_arbeit' : x.status, updatedAt: new Date().toISOString() })),
      fmea: [...s.fmea, ...rows], fmeaBlocks: s.fmeaBlocks.map((x) => (x.id === blockId ? { ...x, uses: x.uses + 1 } : x)), counters: { ...s.counters, fmea: counter },
    }), { entityType: 'fmeadoc', entityId: docId, ref: d.nr, text: `Baustein „${b.name}“ eingefügt (${fns.length} Funktion(en), ${rows.length} Fehlerkette(n) – bitte B/A/E im Team prüfen)` });
  },

  /** Strukturelement samt Funktionen und Fehlerketten als Baustein speichern */
  saveAsBlock(docId: string, nodeId: string, name: string, category: string) {
    const d = state.fmeaDocs.find((x) => x.id === docId);
    const node = d?.nodes.find((n) => n.id === nodeId);
    if (!d || !node || !name.trim()) return;
    const fns = d.functions.filter((f) => f.nodeId === nodeId);
    const rows = state.fmea.filter((r) => r.docId === docId && r.nodeId === nodeId);
    const blk: FmeaBlock = {
      id: uuid(), name: name.trim(), category: category.trim() || 'Allgemein', type: d.type, description: `Aus ${d.nr} – ${node.name}`, nodeKind: node.kind, uses: 0,
      functions: fns.map((f) => ({ text: f.text, requirement: f.requirement })),
      chains: rows.map((r) => ({ fn: Math.max(0, fns.findIndex((f) => f.id === r.functionId)), failureMode: r.failureMode ?? '', effectOwn: r.effectOwn ?? '', effectCustomer: r.effectCustomer ?? '', effectUser: r.effectUser ?? '',
        cause: r.cause, causeElement: r.causeElement ?? '', prevention: r.prevention ?? '', controls: r.controls, b: r.b, a: r.a, e: r.e })),
    };
    commit((s) => ({ ...s, fmeaBlocks: [...s.fmeaBlocks, blk] }), { entityType: 'fmeadoc', entityId: docId, ref: d.nr, text: `Baustein „${blk.name}“ in der Bibliothek gespeichert (${blk.chains.length} Fehlerkette(n))` });
  },

  /** Strukturelement (mit Funktionen + Fehlerketten) aus einer anderen FMEA übernehmen (zusammenführen) */
  importNode(fromDocId: string, nodeId: string, toDocId: string) {
    const from = state.fmeaDocs.find((x) => x.id === fromDocId);
    const to = state.fmeaDocs.find((x) => x.id === toDocId);
    const node = from?.nodes.find((n) => n.id === nodeId);
    if (!from || !to || !node) return;
    const ids = new Set<string>([nodeId]);
    let grew = true;
    while (grew) { grew = false; from.nodes.forEach((n) => { if (n.parentId && ids.has(n.parentId) && !ids.has(n.id)) { ids.add(n.id); grew = true; } }); }
    const nmap = new Map<string, string>(); [...ids].forEach((i) => nmap.set(i, uid()));
    const nodes = from.nodes.filter((n) => ids.has(n.id)).map((n) => ({ ...n, id: nmap.get(n.id)!, parentId: n.id === nodeId ? null : nmap.get(n.parentId as string) ?? null }));
    const fmap = new Map<string, string>();
    const fns = from.functions.filter((f) => ids.has(f.nodeId)).map((f) => { const id = uid(); fmap.set(f.id, id); return { ...f, id, nodeId: nmap.get(f.nodeId)! }; });
    let counter = state.counters.fmea;
    const rows = state.fmea.filter((r) => r.docId === fromDocId && r.nodeId && ids.has(r.nodeId)).map((r) => {
      counter += 1;
      return { ...r, id: uuid(), nr: `P-${pad(counter)}`, docId: toDocId, nodeId: nmap.get(r.nodeId as string)!, functionId: r.functionId ? fmap.get(r.functionId) ?? null : null, status: 'in_arbeit' as Status,
        measure: '', owner: '', due: '', actionStatus: 'offen' as const, doneDate: '', evidence: '', b2: null, a2: null, e2: null, sourceReportId: null, createdAt: new Date().toISOString(), baseRowId: null, baseRev: null, rev: 1, blockId: null };
    });
    commit((s) => ({
      ...s, fmeaDocs: setIn(s.fmeaDocs, toDocId, (x) => ({ ...x, nodes: [...x.nodes, ...nodes], functions: [...x.functions, ...fns], status: x.status === 'in_pruefung' ? 'in_arbeit' : x.status, updatedAt: new Date().toISOString() })),
      fmea: [...s.fmea, ...rows], counters: { ...s.counters, fmea: counter },
    }), { entityType: 'fmeadoc', entityId: toDocId, ref: to.nr, text: `„${node.name}“ aus ${from.nr} übernommen (${nodes.length} Strukturelement(e), ${fns.length} Funktion(en), ${rows.length} Fehlerkette(n))` });
  },

  /** Variante: Zeile von der Familie neu übernehmen */
  syncRowFromFamily(rowId: string) {
    const r = state.fmea.find((x) => x.id === rowId);
    const base = r?.baseRowId ? state.fmea.find((x) => x.id === r.baseRowId) : undefined;
    if (!r || !base) return;
    const copy: Partial<FmeaRow> = { effect: base.effect, effectOwn: base.effectOwn, effectCustomer: base.effectCustomer, effectUser: base.effectUser, failureMode: base.failureMode, cause: base.cause, causeElement: base.causeElement,
      prevention: base.prevention, controls: base.controls, b: base.b, a: base.a, e: base.e, special: base.special };
    commit((s) => ({ ...s, fmea: setIn(s.fmea, rowId, (x) => ({ ...x, ...copy, baseRev: base.rev ?? 1, rev: (x.rev ?? 1) + 1, status: 'in_arbeit' })) }),
      { entityType: 'fmea', entityId: rowId, ref: r.nr, text: `Von Familien-FMEA aktualisiert (Familien-Revision ${r.baseRev ?? 1} → ${base.rev ?? 1}); lokale Maßnahmen blieben unverändert` });
  },

  /** Variante: neue Familien-Zeilen übernehmen */
  syncNewFromFamily(docId: string): number {
    const d = state.fmeaDocs.find((x) => x.id === docId);
    const fam = d?.parentId ? state.fmeaDocs.find((x) => x.id === d.parentId) : undefined;
    if (!d || !fam) return 0;
    const have = new Set(state.fmea.filter((r) => r.docId === docId).map((r) => r.baseRowId));
    const missing = state.fmea.filter((r) => r.docId === fam.id && !have.has(r.id));
    if (!missing.length) return 0;
    let nodes = [...d.nodes]; let fns = [...d.functions]; let counter = state.counters.fmea;
    const rows: FmeaRow[] = missing.map((r) => {
      const fnode = fam.nodes.find((n) => n.id === r.nodeId);
      let node = fnode ? nodes.find((n) => n.name === fnode.name) : undefined;
      if (!node && fnode) { node = { id: uid(), parentId: null, name: fnode.name, kind: fnode.kind }; nodes = [...nodes, node]; }
      const ffn = fam.functions.find((f) => f.id === r.functionId);
      let fn = ffn && node ? fns.find((f) => f.nodeId === node!.id && f.text === ffn.text) : undefined;
      if (!fn && ffn && node) { fn = { id: uid(), nodeId: node.id, text: ffn.text, requirement: ffn.requirement }; fns = [...fns, fn]; }
      counter += 1;
      return { ...r, id: uuid(), nr: `P-${pad(counter)}`, docId, nodeId: node?.id ?? null, functionId: fn?.id ?? null, status: 'in_arbeit' as Status, measure: '', owner: '', due: '', actionStatus: 'offen' as const, doneDate: '', evidence: '',
        b2: null, a2: null, e2: null, sourceReportId: null, createdAt: new Date().toISOString(), baseRowId: r.id, baseRev: r.rev ?? 1, rev: 1, blockId: null };
    });
    commit((s) => ({ ...s, fmeaDocs: setIn(s.fmeaDocs, docId, (x) => ({ ...x, nodes, functions: fns, updatedAt: new Date().toISOString() })), fmea: [...s.fmea, ...rows], counters: { ...s.counters, fmea: counter } }),
      { entityType: 'fmeadoc', entityId: docId, ref: d.nr, text: `${rows.length} neue Fehlerkette(n) aus Familien-FMEA ${fam.nr} übernommen` });
    return rows.length;
  },

  // ---------- Team-Bestätigung, Einreichen, Freigabe, Revision ----------
  confirm(docId: string, memberId: string) {
    const d = state.fmeaDocs.find((x) => x.id === docId);
    const m = d?.team.find((x) => x.id === memberId);
    if (!d || !m) return;
    const ch = contentHash(d, state.fmea.filter((r) => r.docId === docId));
    const ts = new Date().toISOString();
    const c = { memberId, name: m.name, fn: m.fn, ts, ch, hash: sha256(`${ch}|${m.name}|${ts}`) };
    commit((s) => ({ ...s, fmeaDocs: setIn(s.fmeaDocs, docId, (x) => ({ ...x, pendingConfirms: [...x.pendingConfirms.filter((p) => p.memberId !== memberId), c] })) }),
      { entityType: 'fmeadoc', entityId: docId, ref: d.nr, text: `Team-Bestätigung: ${m.name} (${m.fn}) bestätigt den Stand ${ch.slice(0, 8)}` });
    const w = fmeaCloud();
    if (w) background(w.confirm(docId, memberId, ch));
  },

  submitDoc(docId: string): boolean {
    const d = state.fmeaDocs.find((x) => x.id === docId);
    if (!d) return false;
    const blocks = checks(d, state.fmea.filter((r) => r.docId === docId)).filter((c) => c.level === 'block');
    if (blocks.length) { toast(`Einreichen nicht möglich: ${blocks.length} offene Pflichtpunkte (siehe Freigabe-Check).`, 'warn'); return false; }
    commit((s) => ({ ...s, fmeaDocs: setIn(s.fmeaDocs, docId, (x) => ({ ...x, status: 'in_pruefung' })), fmea: s.fmea.map((r) => (r.docId === docId ? { ...r, status: 'in_pruefung' } : r)) }),
      { entityType: 'fmeadoc', entityId: docId, ref: d.nr, text: `Status: ${statusLabel(d.status)} → In Prüfung (zur Freigabe eingereicht)` });
    const w = fmeaCloud();
    if (w) background(w.submit(docId));
    return true;
  },

  releaseDoc(docId: string, note: string): boolean {
    const d = state.fmeaDocs.find((x) => x.id === docId);
    if (!d) return false;
    const rows = state.fmea.filter((r) => r.docId === docId);
    const blocks = checks(d, rows).filter((c) => c.level === 'block');
    if (blocks.length) { toast(`Freigabe nicht möglich: ${blocks.length} offene Pflichtpunkte.`, 'warn'); return false; }
    const ch = contentHash(d, rows);
    const valid = d.pendingConfirms.filter((c) => c.ch === ch);
    const { versions: _v, pendingConfirms: _p, ...docCore } = d;
    const proj = state.fmeaProjects.find((p) => p.id === d.projectId);
    const ts = new Date().toISOString();
    // Stand der verknüpften Quellen einfrieren (Paket 2.1): nur wenn es Quellen gibt, damit Freigaben ohne Quellen unverändert bleiben
    const quellen = quellenForSnapshot(state.fmeaSources, docId, (t, id) => sourceInfo(state, t, id), ts);
    // Lessons Learned (Paket 2.3): heutige Ableitung aus den Daten plus Praxishinweise des Teams mit einfrieren; ältere Freigaben bleiben unberührt
    const live = lessonsOfState(state, docId);
    const lessons = live ? lessonsForSnapshot(d, live, ts) : null;
    const snapshot = JSON.stringify({ projekt: proj, fmea: docCore, fehlerketten: rows, ...(quellen.length ? { quellen } : {}), ...(lessons ? { lessons } : {}) });
    const ver = { id: uid(), label: versionLabel(d.rev), rev: d.rev, ts, role: state.role, by: 'QM-Leitung', note, snapshot, confirms: valid, hash: sha256(`${snapshot}|${valid.map((c) => c.hash).join(',')}|${ts}`) };
    commit((s) => ({
      ...s,
      fmeaDocs: setIn(s.fmeaDocs, docId, (x) => ({ ...x, status: 'freigegeben', versions: [...x.versions, ver], pendingConfirms: [], updatedAt: ts })),
      fmea: s.fmea.map((r) => (r.docId === docId ? { ...r, status: 'freigegeben' } : r)),
    }), { entityType: 'fmeadoc', entityId: docId, ref: d.nr, text: `FREIGEGEBEN als ${ver.label} · SHA-256 ${ver.hash.slice(0, 16)}… · ${valid.length}/${d.team.length} Team-Bestätigungen${note ? ` · ${show(note)}` : ''}` });
    const w = fmeaCloud();
    if (w) background(w.release(docId, ch, snapshot, note));
    return true;
  },

  newRevision(docId: string, reason: string) {
    const d = state.fmeaDocs.find((x) => x.id === docId);
    if (!d || d.status !== 'freigegeben') return;
    commit((s) => ({ ...s, fmeaDocs: setIn(s.fmeaDocs, docId, (x) => ({ ...x, status: 'in_arbeit', rev: x.rev + 1, pendingConfirms: [], updatedAt: new Date().toISOString() })), fmea: s.fmea.map((r) => (r.docId === docId ? { ...r, status: 'in_arbeit' } : r)) }),
      { entityType: 'fmeadoc', entityId: docId, ref: d.nr, text: `Neue Revision ${versionLabel(d.rev + 1)} gestartet – Grund: ${show(reason)} (Vorversion ${versionLabel(d.rev)} bleibt unveränderlich archiviert)` });
    const w = fmeaCloud();
    if (w) background(w.newRevision(docId, reason));
  },

  // ---------- KI ----------
  logAI(entityType: AuditEntry['entityType'], entityId: string, ref: string, text: string) {
    const w = kiCloud(entityType);
    if (w) { background(w.log(entityType, entityId, ref, text)); return; }   // Zeit, Name und Hash vom Server
    commit((s) => s, { entityType, entityId, ref, text: `KI-Vorschlag geprüft und übernommen: ${text}` });
  },

  // ---------- Export ----------
  logExport(entityType: AuditEntry['entityType'], entityId: string, ref: string, text: string) {
    const w = kiCloud(entityType);
    if (w) { background(w.exported(entityType, entityId, ref, text)); return; }
    commit((s) => s, { entityType, entityId, ref, text });
  },
};

// ---------- Bereich „fehler“ auf Supabase (AP 1e, Schritt 3) ----------
// Feldänderungen speichert commit (fehlerCloud().sync). Diese Aktionen laufen ohne lokalen Audit-Eintrag (den schreibt die Datenbank);
// Status, Abschluss, Freigabe, Analyse- und 8D-Anlage zusätzlich über die passende RPC.
type ActFn = (...args: unknown[]) => unknown;
type RpcAfter = (w: FehlerWriter, args: unknown[], result: unknown) => Promise<void> | void;
const FEHLER_RPC: Partial<Record<string, RpcAfter>> = {
  decideReview: (w, a) => w.decideReview(a[0] as string, a[1] as string, (a[2] as string | undefined) ?? ''),
  closeDefectDirect: (w, a) => w.closeDirect(a[0] as string, a[1] as string, a[2] as string),
  reopenDefect: (w, a) => w.reopenDefect(a[0] as string, a[1] as string),
  closeAnalysisShort: (w, a) => w.closeShort(a[0] as string, (a[1] as string | undefined) ?? ''),
  setDefectDirection: (w, a) => w.setDirection(a[0] as string, a[1] as string, (a[2] as string | undefined) ?? ''),
  setDefectDirectionBulk: (w, a) => w.setDirectionBulk(a[0] as string[], a[1] as string, a[2] as string),
  reopenAnalysisShort: (w, a) => w.reopenShort(a[0] as string, a[1] as string),
  startAnalysis: (w, a, res) => w.startAnalysis(a[0] as string, (res as Analysis).id),
  createReport: (w, a, res) => w.createReport(a[0] as string, res as Report8D),
  setReportStatus: (w, a) => w.setReportStatus(a[0] as string, a[1] as Status, (a[2] as string | undefined) ?? ''),
};
for (const k of ['addDefect', 'updateDefect', 'setDefectDirection', 'setDefectDirectionBulk', 'closeDefectDirect', 'decideReview', 'reopenDefect', 'closeAnalysisShort', 'reopenAnalysisShort', 'startAnalysis', 'updateAnalysis',
                 'updateCause', 'addCause', 'removeCause', 'toggleLikely', 'createReport', 'updateReport', 'setReportStatus'] as const) {
  const f = act[k] as unknown as ActFn;
  const after = FEHLER_RPC[k];
  (act as unknown as Record<string, ActFn>)[k] = (...args: unknown[]) => fehlerAct(() => f.apply(act, args), after ? (w, res) => after(w, args, res) : undefined);
}

// ---- Selektoren / Ableitungen ----------------------------------------------------------
/** Inhalts-Prüfsumme einer FMEA (ohne Versionen/Bestätigungen/Zeitstempel) */
export function contentHash(d: FmeaDoc, rows: FmeaRow[]): string {
  const { versions: _v, pendingConfirms: _p, updatedAt: _u, status: _s, ...core } = d;
  const r = rows.slice().sort((a, b) => a.nr.localeCompare(b.nr)).map(({ status: _st, createdAt: _c, ruleVersion: _rv, ...x }) => x);
  return sha256(JSON.stringify({ core, r }));
}

export const auditForDoc = (s: AppState, docId: string) => {
  const rowIds = new Set(s.fmea.filter((r) => r.docId === docId).map((r) => r.id));
  return s.audit.filter((a) => (a.entityType === 'fmeadoc' && a.entityId === docId) || (a.entityType === 'fmea' && rowIds.has(a.entityId))).slice().reverse();
};

export const auditFor = (s: AppState, entityType: AuditEntry['entityType'], entityId: string) =>
  s.audit.filter((a) => a.entityType === entityType && a.entityId === entityId).slice().reverse();

export function measureState(m: Measure, today = todayISO()) {
  if (m.done) return { overdue: false, days: 0, level: 0 };
  const days = Math.round((new Date(today + 'T00:00:00').getTime() - new Date(m.due + 'T00:00:00').getTime()) / 86400000);
  const overdue = days > 0;
  return { overdue, days, level: !overdue ? 0 : days <= 7 ? 1 : days <= 14 ? 2 : 3 };
}

