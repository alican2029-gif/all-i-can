// Vertreterregelung (E3-2): reine Logik. Spiegel der Server-Regeln aus supabase/migrations/20261215170000_vertretung.sql
// (deputyLogic.test.ts liest die Migration und gleicht Grenzen, Bezugsarten und Aktionen ab). Die Vertretung ändert nur die Zustellung,
// nie die Rechte: Aufgaben der abwesenden Person erscheinen zusätzlich in „In Vertretung für …“, Benachrichtigungen als Kopie.

/** Höchstdauer einer Vertretung in Kalendertagen (Server: valid_to - valid_from <= 83) */
export const DEPUTY_MAX_DAYS = 84;
export const DEPUTY_NOTE_MAX = 200;

export type DeputyState = 'aktiv' | 'geplant' | 'abgelaufen' | 'beendet';
export const DEPUTY_STATE_LABEL: Record<DeputyState, string> = { aktiv: 'läuft', geplant: 'geplant', abgelaufen: 'abgelaufen', beendet: 'beendet' };

export interface DeputyRow {
  id: string; absentUser: string; absentName: string; absentLevel: string | null; deputyUser: string; deputyName: string; deputyLevel: string | null;
  from: string; to: string; note: string; revokedAt: string | null; revokedBy: string | null; seenAt: string | null; createdBy: string; createdAt: string; state: DeputyState;
}
export interface DeputyPerson { user: string; name: string; level: string }
export interface DeputyList { me: string | null; today: string; canAdmin: boolean; device: boolean; rows: DeputyRow[]; people: DeputyPerson[] }

export interface DeputyActRow { refType: string; refId: string; label: string; action: string; at: string }
export interface DeputyReturn { id: string; from: string; to: string; deputyName: string; revokedAt: string | null; seenAt: string | null; state: DeputyState; acts: DeputyActRow[] }

/** Bezugsarten, die „im Auftrag“ protokolliert werden dürfen (Server: deputy_acts_ref_type_check). Nie dabei: Lesebestätigung, Unterweisung, Schulung. */
export const ACT_REF_TYPES = ['massnahme', 'dokument', '8d', 'audit', 'projekt', 'sfm', 'termin', 'anlage', 'pruefmittel', 'pruefauftrag', 'sonstiges'] as const;
export const ACT_ACTIONS = ['erledigt', 'freigegeben', 'zurueckgewiesen', 'bearbeitet'] as const;
export type ActRefType = (typeof ACT_REF_TYPES)[number];
export type ActAction = (typeof ACT_ACTIONS)[number];
export const ACT_ACTION_LABEL: Record<ActAction, string> = { erledigt: 'erledigt', freigegeben: 'freigegeben', zurueckgewiesen: 'zurückgewiesen', bearbeitet: 'bearbeitet' };
export const ACT_REF_LABEL: Record<string, string> = {
  massnahme: 'Maßnahme', dokument: 'Dokument', '8d': '8D', audit: 'Audit', projekt: 'Projekt', sfm: 'Shopfloor-Punkt', termin: 'Termin', anlage: 'Anlage',
  pruefmittel: 'Prüfmittel', pruefauftrag: 'Prüfauftrag', sonstiges: 'Sonstiges',
};

/** Aktionsarten der Aufgabenliste (src/lib/tasks.ts) → Bezugsart; null = nicht vertretbar (Lesebestätigung bleibt persönlich) */
export function actRefOf(kind: string): ActRefType | null {
  switch (kind) {
    case 'measure': return 'massnahme';
    case 'sofort': return 'sfm';
    case 'ptask': case 'pms': return 'projekt';
    case 'event': return 'audit';
    default: return null;
  }
}
/** Aufgabenquellen, die nie in Vertretung erscheinen (Schulungsteilnahme und Lesebestätigungen sind persönlich) */
export const NOT_DEPUTIZABLE_SOURCES: readonly string[] = ['Schulung'];
export const isDeputizableTask = (t: { source: string; action?: { kind: string } }): boolean =>
  !NOT_DEPUTIZABLE_SOURCES.includes(t.source) && !(t.action && t.action.kind === 'dokread');

// ---------- Datum ----------
const dayNo = (iso: string): number => { const [y, m, d] = iso.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 86400000); };
export const daysBetween = (a: string, b: string): number => dayNo(b) - dayNo(a);
const overlaps = (a1: string, a2: string, b1: string, b2: string) => a1 <= b2 && b1 <= a2;
const isIso = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(dayNo(s));

/** Zustand einer Zeile am Tag `today` (Server liefert ihn ebenso; hier für Vorschau und Tests) */
export function stateOf(r: Pick<DeputyRow, 'from' | 'to' | 'revokedAt'>, today: string): DeputyState {
  return r.revokedAt ? 'beendet' : r.to < today ? 'abgelaufen' : r.from > today ? 'geplant' : 'aktiv';
}

export interface DeputyInput { absent: string; deputy: string; from: string; to: string; note: string }
/** Eingabeprüfung wie am Server (Meldung = erster Fehler, null = in Ordnung). `rows` = bekannte, nicht beendete Vertretungen der Firma. */
export function checkDeputyInput(i: DeputyInput, rows: readonly DeputyRow[], today: string, admin: boolean, people: readonly DeputyPerson[] = []): string | null {
  if (!i.absent || !i.deputy) return 'Abwesende Person und Vertretung wählen.';
  if (i.absent === i.deputy) return 'Eine Person kann sich nicht selbst vertreten.';
  if (!isIso(i.from) || !isIso(i.to)) return 'Beginn und Ende angeben.';
  if (i.to < i.from) return 'Das Ende liegt vor dem Beginn.';
  if (daysBetween(i.from, i.to) > DEPUTY_MAX_DAYS - 1) return 'Eine Vertretung gilt höchstens 12 Wochen – bitte danach neu anlegen.';
  if (i.from < today && !admin) return 'Der Beginn darf nicht in der Vergangenheit liegen.';
  if (i.note.length > DEPUTY_NOTE_MAX) return `Notiz zu lang (höchstens ${DEPUTY_NOTE_MAX} Zeichen).`;
  if (people.length && !people.some((p) => p.user === i.deputy)) return 'Die Vertretung ist kein aktives Personenkonto dieser Firma.';
  const live = rows.filter((r) => !r.revokedAt);
  const hit = (r: DeputyRow) => overlaps(r.from, r.to, i.from, i.to);
  if (live.some((r) => r.absentUser === i.absent && hit(r))) return 'Für diese Person besteht im Zeitraum bereits eine Vertretung.';
  if (live.some((r) => r.absentUser === i.deputy && hit(r))) return 'Die Vertretung ist im Zeitraum selbst abwesend (keine Vertretungsketten).';
  if (live.some((r) => r.deputyUser === i.absent && hit(r))) return 'Diese Person vertritt im Zeitraum jemand anderen (keine Vertretungsketten).';
  return null;
}

// ---------- Rechte-Stufen ----------
const LEVEL_RANK: Record<string, number> = { begrenzt: 0, lesen: 1, bearbeiten: 2, freigabe: 3, admin: 4, host: 5 };
export const LEVEL_LABEL: Record<string, string> = { begrenzt: 'Melden', lesen: 'Lesen', bearbeiten: 'Bearbeiten', freigabe: 'QM-Leitung', admin: 'Administrator', host: 'Host' };
/** Hinweis, wenn die Vertretung weniger Rechte hat als die abwesende Person: Rechte ändern sich nie, einzelne Aufgaben bleiben dann unbedienbar */
export function levelWarning(absentLevel: string | null, deputyLevel: string | null): string | null {
  if (absentLevel == null || deputyLevel == null) return null;
  const a = LEVEL_RANK[absentLevel]; const d = LEVEL_RANK[deputyLevel];
  if (a === undefined || d === undefined || d >= a) return null;
  return `Die Vertretung hat die Stufe „${LEVEL_LABEL[deputyLevel]}“, die abwesende Person „${LEVEL_LABEL[absentLevel]}“. Die Rechte ändern sich nicht: Aufgaben, die mehr Rechte brauchen, kann die Vertretung nur sehen, nicht erledigen.`;
}

// ---------- Zusammenführung ----------
/** Heute laufende Vertretungen, die ich (Konto `me`) übernehme – höchstens eine je abwesende Person */
export function representing(list: Pick<DeputyList, 'me' | 'rows' | 'today'>): DeputyRow[] {
  if (!list.me) return [];
  const seen = new Set<string>();
  return list.rows.filter((r) => r.deputyUser === list.me && !r.revokedAt && r.from <= list.today && r.to >= list.today)
    .filter((r) => (seen.has(r.absentUser) ? false : (seen.add(r.absentUser), true)));
}
/** Vier-Augen bei Dokumentfreigabe (wie `deputy_act_log`): Wer heute jemanden vertritt, gibt eine selbst erstellte Fassung nicht frei –
 *  auch nicht mit dem Vermerk „keine zweite Person“; es braucht eine dritte Person. Ohne Vertretung bleibt der bekannte Hinweis. */
export function docApprovalGuard(own: boolean, covers: readonly Pick<DeputyRow, 'absentName'>[]): { blocked: boolean; message: string | null } {
  if (!own || covers.length === 0) return { blocked: false, message: null };
  const names = covers.map((c) => c.absentName).join(', ');
  return { blocked: true, message: `Du vertrittst derzeit ${names} und hast diese Fassung selbst erstellt. In Vertretung gilt das Vier-Augen-Prinzip ohne Ausnahme: Eine dritte Person muss freigeben.` };
}
/** Meine heutige Vertretung als abwesende Person (für den Hinweis „Du wirst vertreten von …“) */
export function myDeputy(list: Pick<DeputyList, 'me' | 'rows' | 'today'>): DeputyRow | null {
  if (!list.me) return null;
  return list.rows.find((r) => r.absentUser === list.me && !r.revokedAt && r.from <= list.today && r.to >= list.today) ?? null;
}
/** Kurzer Zeitraum für die Anzeige: „15.12.2026 – 21.12.2026“ */
export const rangeLabel = (from: string, to: string): string => {
  const f = (s: string) => s.split('-').reverse().join('.');
  return from === to ? f(from) : `${f(from)} – ${f(to)}`;
};

/** Rückkehr-Übersicht: ungesehene Zeiträume der eigenen Abwesenheit, die schon begonnen haben und beendet/abgelaufen sind oder Handlungen enthalten */
export const unseenReturns = (rows: readonly DeputyReturn[]): DeputyReturn[] =>
  rows.filter((r) => !r.seenAt && r.state !== 'geplant' && (r.state === 'abgelaufen' || r.state === 'beendet' || r.acts.length > 0));
/** Zeile je Handlung: „Maßnahme · M-12 Titel – erledigt“ */
export const actLine = (a: Pick<DeputyActRow, 'refType' | 'label' | 'action'>): string =>
  `${ACT_REF_LABEL[a.refType] ?? a.refType}${a.label ? ` · ${a.label}` : ''} – ${ACT_ACTION_LABEL[a.action as ActAction] ?? a.action}`;
