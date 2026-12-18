// Benachrichtigungen (AP 5j) – reine Logik ohne Store, auch unter `node --test`.
// Gleiche Regeln wie die Datenbank (supabase/migrations/*_benachrichtigungen.sql: notify_error, notify_handover_recipients,
// notify_due_handovers, *_schulung_erinnerung.sql). Lokal erzeugt der Browser damit die Erinnerungen selbst; mit Supabase legt sie der Server an.
import type { AccessLevel, AppNotification, NotifySettings, ShiftHandover } from '../types.ts';

export const NOTIFY_DEFAULT: NotifySettings = { handoverRemindMin: 120, mail: true, handoverTo: [] };
export const REMIND_MIN = 15;
export const REMIND_MAX = 720;
/** Ältere Übergaben erinnern nicht mehr (keine Flut beim ersten Einschalten) */
export const REMIND_WINDOW_DAYS = 7;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** null = gültig, sonst der erste Fehler (wie notify_error) */
export function notifyError(p: unknown): string | null {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'Benachrichtigungen als Objekt angeben';
  const o = p as Record<string, unknown>;
  if (Object.keys(o).some((k) => !['handoverRemindMin', 'mail', 'handoverTo'].includes(k))) return 'Unbekanntes Feld in den Benachrichtigungen';
  const m = o.handoverRemindMin;
  if (typeof m !== 'number' || !Number.isInteger(m) || m < REMIND_MIN || m > REMIND_MAX) return `Erinnerung nach: ganze Zahl ${REMIND_MIN}–${REMIND_MAX} Minuten`;
  if (typeof o.mail !== 'boolean') return 'Mail: ja oder nein';
  if (!Array.isArray(o.handoverTo) || o.handoverTo.length > 30) return 'Empfänger als Liste (höchstens 30)';
  if (o.handoverTo.some((x) => typeof x !== 'string' || !UUID.test(x))) return 'Empfänger: Konten-IDs';
  return null;
}
/** Einstellungen mit Standardwerten auffüllen (fehlende Zeile/Felder) */
export const notifyOf = (p?: Partial<NotifySettings> | null): NotifySettings => ({ ...NOTIFY_DEFAULT, ...(p ?? {}), handoverTo: [...(p?.handoverTo ?? [])] });

/** Frist als Text: „2 h“, „90 min“ */
export const fmtRemind = (min: number) => (min % 60 === 0 ? `${min / 60} h` : `${min} min`);

/** Übergaben, die länger als die Frist auf Übernahme warten (höchstens 7 Tage zurück) – älteste zuerst */
export function overdueHandovers(list: ShiftHandover[], nowIso: string, remindMin: number): ShiftHandover[] {
  const now = Date.parse(nowIso);
  return list.filter((h) => {
    if (h.status !== 'uebergeben' || !h.handedAt) return false;
    const t = Date.parse(h.handedAt);
    return t <= now - remindMin * 60_000 && t > now - REMIND_WINDOW_DAYS * 864e5;
  }).sort((a, b) => (a.handedAt! < b.handedAt! ? -1 : 1));
}

export interface Recipient { id: string; level: AccessLevel; active: boolean; kind?: 'person' | 'device'; areas?: string[] | null }
const HIGH: AccessLevel[] = ['host', 'admin', 'freigabe'];
/** Empfänger einer Übergabe-Erinnerung (wie notify_handover_recipients): eingestellte Konten, sonst ab „Bearbeiten & Freigeben“;
 *  nur aktive Personen, die den Bereich Schichtübergabe öffnen dürfen (alle Stufen; persönliche Einschränkung beachten) */
export function handoverRecipients(users: Recipient[], s: NotifySettings): string[] {
  return users.filter((u) => u.active && (u.kind ?? 'person') === 'person' && (!u.areas || u.areas.includes('uebergabe'))
    && (s.handoverTo.length ? s.handoverTo.includes(u.id) : HIGH.includes(u.level))).map((u) => u.id);
}

/** Verantwortliche für Termin- und Unterweisungs-Erinnerungen (wie notify_training_recipients) */
export function trainingRecipients(users: Recipient[]): string[] {
  return users.filter((u) => u.active && (u.kind ?? 'person') === 'person' && (!u.areas || u.areas.includes('schulungen')) && HIGH.includes(u.level)).map((u) => u.id);
}

/** Link zur Bereichsansicht der Übergabe */
export const handoverLink = (h: Pick<ShiftHandover, 'scope' | 'refId'>) => `/uebergabe/${h.scope === 'arbeitsplatz' ? 'a' : 'b'}/${h.refId}`;
const TRAFFIC: Record<ShiftHandover['traffic'], string> = { gruen: 'grün', gelb: 'gelb', rot: 'rot' };
const dmy = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

/** Inhalt der Erinnerung (Titel ≤ 120, Text ≤ 500) */
export function handoverReminder(h: ShiftHandover, handedLabel: string): Pick<AppNotification, 'kind' | 'title' | 'body' | 'link' | 'refType' | 'refId' | 'dedupeKey'> {
  const body = `${h.shiftName} ${dmy(h.day)} · übergeben ${handedLabel}${h.handedBy ? ` von ${h.handedBy}` : ''} · Ampel ${TRAFFIC[h.traffic]}${h.summary ? ` – ${h.summary.slice(0, 200)}` : ''}`;
  return { kind: 'uebergabe_offen', title: `Übergabe nicht übernommen: ${h.scopeName.slice(0, 70)}`, body: body.slice(0, 500), link: handoverLink(h),
    refType: 'uebergabe', refId: h.id, dedupeKey: `uebergabe_offen:${h.id}` };
}

/** Neue Benachrichtigungen für eine Person aus den fälligen Übergaben (bereits vorhandene Anlässe werden übersprungen) */
export function newHandoverNotes(existing: AppNotification[], due: ShiftHandover[], userId: string, nowIso: string, label: (h: ShiftHandover) => string, mail: boolean, id: () => string): AppNotification[] {
  const have = new Set(existing.filter((n) => n.userId === userId).map((n) => n.dedupeKey));
  return due.map((h) => ({ ...handoverReminder(h, label(h)), id: id(), userId, createdAt: nowIso, mailStatus: (mail ? 'offen' : 'aus') as AppNotification['mailStatus'] }))
    .filter((n) => !have.has(n.dedupeKey));
}

/** Erledigt: Übergabe inzwischen übernommen → Erinnerung erledigt, offene Mail entfällt */
export function resolveNotes(list: AppNotification[], handovers: ShiftHandover[], nowIso: string): AppNotification[] {
  const taken = new Set(handovers.filter((h) => h.status === 'uebernommen').map((h) => h.id));
  return list.map((n) => (!n.resolvedAt && n.refType === 'uebergabe' && taken.has(n.refId) ? { ...n, resolvedAt: nowIso, mailStatus: n.mailStatus === 'offen' ? 'entfallen' : n.mailStatus } : n));
}

/** Glocke: eigene, ungelesene zuerst, dann neueste */
export function bellList(list: AppNotification[], userId: string | undefined, max = 50): AppNotification[] {
  return list.filter((n) => n.userId === userId).sort((a, b) => Number(!!a.readAt) - Number(!!b.readAt) || (a.createdAt < b.createdAt ? 1 : -1)).slice(0, max);
}
/** Zähler an der Glocke: ungelesen und noch nicht erledigt */
export const unreadCount = (list: AppNotification[], userId: string | undefined) => list.filter((n) => n.userId === userId && !n.readAt && !n.resolvedAt).length;

/** Empfänger einer Nachprüfungs-Erinnerung (wie notify_due_verifications): das Konto der verantwortlichen Person (Name vor der Klammer),
 *  ohne passendes Konto alle aktiven Personen mit Stufe Host, Administrator oder Freigeben */
export interface NamedRecipient extends Recipient { name: string }
const nameKey = (n: string) => n.split('(')[0].trim().toLowerCase();
export function verifyRecipients(users: NamedRecipient[], owner: string): string[] {
  const persons = users.filter((u) => u.active && (u.kind ?? 'person') === 'person');
  const k = nameKey(owner);
  const own = k ? persons.filter((u) => nameKey(u.name) === k) : [];
  return (own.length ? own : persons.filter((u) => HIGH.includes(u.level))).map((u) => u.id);
}
