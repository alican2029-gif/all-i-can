// Paket 5.1b – Lieferanten-8D einfordern: reine Regeln ohne Store/React (Spiegel der Funktionen s8d_request_* aus Migration 20261219180000).
// Antworten des Lieferanten erfasst die QS von Hand (Originaltext, optional Datei) – es gibt keinen externen Zugang und keine Außenfelder.
// Kennzahlen sind reine Zählwerte (ab 5 Anforderungen in 12 Monaten) und fließen NICHT in die Scorecard-Note ein.
export type S8dStatus = 'angefordert' | 'eingegangen' | 'nachbesserung' | 'akzeptiert' | 'storniert';
export type S8dKind = 'angefordert' | 'antwort' | 'nachbesserung' | 'akzeptiert' | 'storniert' | 'termin' | 'notiz';
export type S8dChannel = 'intern' | 'lieferant_erfasst';

export interface S8dRequest {
  id: string; defectId: string; defectNr: string; reportId: string | null; supplierId: string; round: number; status: S8dStatus;
  requestedAt: string; responseDue: string; receivedAt: string | null; acceptedBy: string; acceptedAt: string | null; selfReleased: boolean;
  cancelReason: string; note: string; requestedBy: string; createdAt: string; updatedAt: string;
}
export interface S8dEvent {
  id: string; requestId: string; round: number; kind: S8dKind; channel: S8dChannel; body: string; eventDate: string | null;
  fileKey: string; fileSha256: string; fileName: string; byName: string; createdAt: string;
}

export const STATUS_LABEL: Record<S8dStatus, string> = { angefordert: 'Angefordert', eingegangen: 'Antwort eingegangen', nachbesserung: 'Nachbesserung angefordert', akzeptiert: 'Akzeptiert', storniert: 'Storniert' };
/** Statuskette von oben nach unten (storniert steht außerhalb der Kette) */
export const CHAIN: S8dStatus[] = ['angefordert', 'eingegangen', 'nachbesserung', 'akzeptiert'];
export const EVENT_LABEL: Record<S8dKind, string> = { angefordert: '8D angefordert', antwort: 'Antwort erfasst', nachbesserung: 'Nachbesserung verlangt', akzeptiert: 'Antwort akzeptiert', storniert: 'Storniert', termin: 'Termin geändert', notiz: 'Notiz' };
export const CANCEL_MIN = 15;
export const REWORK_MIN = 10;

/** Es wird auf eine Antwort des Lieferanten gewartet */
export const waiting = (r: Pick<S8dRequest, 'status'>) => r.status === 'angefordert' || r.status === 'nachbesserung';
export const finished = (r: Pick<S8dRequest, 'status'>) => r.status === 'akzeptiert' || r.status === 'storniert';
export const daysLate = (r: Pick<S8dRequest, 'status' | 'responseDue'>, today: string): number =>
  waiting(r) ? Math.round((new Date(today + 'T00:00:00').getTime() - new Date(r.responseDue + 'T00:00:00').getTime()) / 86400000) : 0;
export const isOverdue = (r: Pick<S8dRequest, 'status' | 'responseDue'>, today: string) => daysLate(r, today) > 0;

export type S8dAction = 'receive' | 'accept' | 'rework' | 'setDue' | 'note' | 'cancel';
/** Eine Hauptaktion je Stand, der Rest im „…“-Menü */
export function actionsFor(r: Pick<S8dRequest, 'status'>, can: { edit: boolean; approve: boolean }): { main: S8dAction | null; more: S8dAction[] } {
  if (finished(r) || !can.edit) return { main: null, more: [] };
  switch (r.status) {
    case 'angefordert': case 'nachbesserung': return { main: 'receive', more: ['setDue', 'note', 'cancel'] };
    case 'eingegangen': return { main: can.approve ? 'accept' : 'rework', more: [...(can.approve ? ['rework' as const] : []), 'note', 'cancel'] };
    default: return { main: null, more: [] };
  }
}
export const ACTION_LABEL: Record<S8dAction, string> = { receive: 'Antwort erfassen', accept: 'Antwort akzeptieren', rework: 'Nachbesserung verlangen', setDue: 'Termin ändern', note: 'Notiz', cancel: 'Stornieren' };

// ---------- Eingabeprüfungen (wie am Server) ----------
const clean = (t: string | undefined) => (t ?? '').trim();
export function createError(o: { supplierId?: string; due: string; today: string }): string | null {
  if (!o.supplierId) return 'Bitte zuerst den Verursacher (Lieferant) am Fall wählen.';
  if (!o.due || o.due < o.today) return 'Bitte einen Antworttermin in der Zukunft (oder heute) setzen.';
  return null;
}
export function receiveError(o: { text: string; fileKey?: string; received?: string; today: string }): string | null {
  if (clean(o.text).length < 5 && !o.fileKey) return 'Bitte den Originaltext der Antwort einfügen oder die Datei anhängen.';
  if (o.received && o.received > o.today) return 'Das Eingangsdatum liegt in der Zukunft.';
  return null;
}
export const reworkError = (o: { text: string; due: string; today: string }): string | null =>
  clean(o.text).length < REWORK_MIN ? `Bitte beschreiben, was nachzubessern ist (mindestens ${REWORK_MIN} Zeichen).` : (!o.due || o.due < o.today) ? 'Bitte einen neuen Antworttermin setzen.' : null;
export const cancelError = (reason: string): string | null => (clean(reason).length < CANCEL_MIN ? `Bitte die Stornierung begründen (mindestens ${CANCEL_MIN} Zeichen).` : null);

// ---------- Kennzahlen: nur Zählwerte, nie Teil der Lieferantennote ----------
export const KPI_MIN_CASES = 5;
export interface S8dKpi { cases: number; enough: boolean; withAnswer: number; avgResponseDays: number | null; reworkCases: number; accepted: number; overdue: number }
const dayDiff = (a: string, b: string) => Math.round((new Date(b.slice(0, 10) + 'T00:00:00').getTime() - new Date(a.slice(0, 10) + 'T00:00:00').getTime()) / 86400000);
const monthsAgo = (today: string, n: number) => { const d = new Date(today + 'T00:00:00'); d.setMonth(d.getMonth() - n); return d.toISOString().slice(0, 10); };
/** Zählwerte der letzten 12 Monate (storniert zählt nicht). Erst ab 5 Anforderungen werden Mittelwerte gezeigt, sonst nur die Anzahl. */
export function s8dKpi(requests: S8dRequest[], events: S8dEvent[], today: string, supplierId?: string): S8dKpi {
  const from = monthsAgo(today, 12);
  const rs = requests.filter((r) => r.status !== 'storniert' && (!supplierId || r.supplierId === supplierId) && r.requestedAt.slice(0, 10) >= from);
  const ev = (id: string) => events.filter((e) => e.requestId === id);
  const days: number[] = [];
  let withAnswer = 0, reworkCases = 0;
  for (const r of rs) {
    const e = ev(r.id);
    const first = e.filter((x) => x.kind === 'antwort').sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
    if (first) { withAnswer++; days.push(Math.max(0, dayDiff(r.requestedAt, first.eventDate ?? first.createdAt))); }
    if (e.some((x) => x.kind === 'nachbesserung')) reworkCases++;
  }
  const enough = rs.length >= KPI_MIN_CASES;
  return {
    cases: rs.length, enough, withAnswer, reworkCases, accepted: rs.filter((r) => r.status === 'akzeptiert').length,
    avgResponseDays: enough && days.length ? Math.round((days.reduce((a, b) => a + b, 0) / days.length) * 10) / 10 : null,
    overdue: rs.filter((r) => isOverdue(r, today)).length,
  };
}

/** Anzeige der Zählwerte (Lieferanten-Akte): unter 5 Fällen nur Anzahlen, ab 5 zusätzlich Ø Antwortzeit und Nachbesserungsquote – nie eine Note */
export function s8dKpiText(k: S8dKpi): { value: string; sub: string } {
  if (!k.cases) return { value: '–', sub: 'Keine Lieferanten-8D-Anforderung in 12 Monaten' };
  const base = `${k.withAnswer} mit Antwort · ${k.reworkCases} mit Nachbesserung`;
  if (!k.enough) return { value: String(k.cases), sub: `${base} · Mittelwerte ab ${KPI_MIN_CASES} Fällen` };
  const rate = k.cases ? Math.round((k.reworkCases / k.cases) * 100) : 0;
  return { value: String(k.cases), sub: `${k.avgResponseDays != null ? `Ø Antwortzeit ${String(k.avgResponseDays).replace('.', ',')} Tage` : 'noch keine Antwort'} · Nachbesserungsquote ${rate} %${k.overdue ? ` · ${k.overdue} überfällig` : ''}` };
}

// ---------- Meine Aufgaben (5.2) ----------
/** Aufgabenform wie in tasks.ts (hier nicht importiert, damit die Datei rein bleibt) */
export interface S8dTask { id: string; source: '8D'; origin: string; title: string; sub: string; due: string; to: string; done: boolean; doneAt?: string | null; ref?: string }
/** Aufgaben der anfordernden Person: auf Antwort warten (mit Termin, überfällig wird im Untertitel genannt) oder eingegangene Antwort prüfen. Quelle bleibt „8D“. */
export function s8dTasks(requests: S8dRequest[], o: { suppliers: { id: string; name: string }[]; mine: (n?: string | null) => boolean; withDone: boolean; today: string }): S8dTask[] {
  const out: S8dTask[] = [];
  for (const r of requests) {
    if (r.status === 'storniert' || (r.status === 'akzeptiert' && !o.withDone) || !o.mine(r.requestedBy)) continue;
    const sup = o.suppliers.find((x) => x.id === r.supplierId)?.name ?? 'Lieferant';
    const to = r.reportId ? `/8d/${r.reportId}` : `/fehler/${r.defectId}`;
    const base = { source: '8D' as const, id: 'q' + r.id, to, ref: 's8d:' + r.id };
    if (r.status === 'akzeptiert') { out.push({ ...base, origin: `${r.defectNr} · Lieferanten-8D`, title: `Lieferanten-8D von ${sup}`, sub: 'akzeptiert', due: r.responseDue, done: true, doneAt: r.acceptedAt }); continue; }
    const wait = waiting(r), late = daysLate(r, o.today);
    out.push({ ...base, origin: `${r.defectNr} · Lieferanten-8D · Runde ${r.round}`, title: wait ? `Antwort von ${sup} erwartet` : `Antwort von ${sup} prüfen`,
      sub: late > 0 ? `Lieferantenantwort überfällig (${late} ${late === 1 ? 'Tag' : 'Tage'})` : wait ? STATUS_LABEL[r.status] : 'Antwort eingegangen – akzeptieren oder Nachbesserung verlangen',
      due: wait ? r.responseDue : '', done: false });
  }
  return out;
}

/** Ändert ein Teil-Update Anforderungen oder Verlauf, muss der zentrale Store neu melden (Aufgaben-Zähler, Lastanzeige 5.2). */
export const notifiesStore = (p: { requests?: unknown; events?: unknown; loaded?: unknown; loading?: unknown; error?: unknown }): boolean => p.requests !== undefined || p.events !== undefined;

// ---------- Laden nach Netzfehler (Stufe B2b) ----------
/** Wartezeit vor dem nächsten selbstständigen Versuch (nach 1., 2., 3. Fehlschlag); danach nur noch auf Klick oder bei Netz-zurück */
export const LOAD_BACKOFF_MS = [5_000, 15_000, 60_000] as const;
export type LoadTrigger = 'mount' | 'online' | 'manual';
export interface LoadGate { loaded: boolean; loading: boolean; error: string; failures: number; lastFailAt: number | null }
/** Verbindungs- und Serverstörungen (Wiederholen sinnvoll); alles andere hat der Server bewusst abgelehnt */
export const isTransientLoadError = (msg: string): boolean => /Keine Verbindung|Zeitüberschreitung|Serverfehler|Failed to fetch|NetworkError|Load failed/i.test(msg);
/**
 * Darf jetzt (erneut) geladen werden? Läuft schon ein Laden: nie. Klick: immer. Netz wieder da: nach einem Verbindungsfehler sofort.
 * Seitenwechsel/Öffnen der Ansicht: nur wenn noch nichts geladen ist, mit Wartezeit nach Fehlschlägen und höchstens so vielen
 * selbstständigen Versuchen, wie `LOAD_BACKOFF_MS` Stufen hat – so entsteht nie eine Endlosschleife.
 */
export function mayLoad(g: LoadGate, trigger: LoadTrigger, now: number): boolean {
  if (g.loading) return false;
  if (trigger === 'manual') return true;
  if (trigger === 'online') return !!g.error && isTransientLoadError(g.error);
  if (g.loaded) return false;
  if (!g.error) return true;
  if (g.failures > LOAD_BACKOFF_MS.length) return false;
  const wait = LOAD_BACKOFF_MS[Math.min(g.failures, LOAD_BACKOFF_MS.length) - 1] ?? 0;
  return g.lastFailAt === null || now - g.lastFailAt >= wait;
}
