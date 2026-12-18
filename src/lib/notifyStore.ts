// Aktionen Benachrichtigungen (AP 5j). Lokal: der Browser legt die Erinnerungen selbst an (gleiche Regeln wie der Server) und
// speichert sie im Store. Mit Supabase (Bereich „benachrichtigungen“): der Server legt sie an (notify_due_handovers, auch über n8n),
// die Glocke liest nur die eigenen; „gelesen“ per RPC. Nichts wird gelöscht.
import type { AppNotification, NotifySettings, ShiftHandover } from '../types';
import { handoverRecipients, newHandoverNotes, notifyError, notifyOf, overdueHandovers, resolveNotes, fmtRemind, trainingRecipients, verifyRecipients } from './notifyLogic';
import { dueReminders, dueVerifyReminders, reminderOpen, verifyReminderOpen } from './reminderLogic';
import { localToUtc } from './ics';
import { currentUser, displayName } from './auth';
import { orgTimeZone } from './orgTime';
import { commit, getState, setSlices } from './store';
import { todayISO, uuid } from './util';
import { allMeasures } from './measureSource';
import { docRevisionReminders, docRevMailStatus, docRevNoteOpen, type DocRevFact } from './docRevisionNotifyLogic';
import { readerRows, validRev } from './dokLogic';

export type Res = { ok: boolean; msg: string };
export interface NotifyCloud {
  active(): boolean;
  /** fällige Erinnerungen der Firma anlegen lassen und die eigenen neu laden */
  check(): Promise<void>;
  read(ids: string[]): Promise<void>;
  readAll(): Promise<void>;
}
let cloud: NotifyCloud | null = null;
export const registerNotifyCloud = (w: NotifyCloud) => { cloud = w; };
const cl = () => (cloud?.active() ? cloud : null);
/** Einstellungen der Firma liegen in org_settings (Bereich „konto“) – mit Supabase immer dort */
let settingsCloud: ((p: NotifySettings) => Promise<void>) | null = null;
export const registerNotifySettingsCloud = (f: (p: NotifySettings) => Promise<void>) => { settingsCloud = f; };

export const notifySettings = (): NotifySettings => notifyOf(getState().notify);
export const notificationsOf = (): AppNotification[] => getState().notifications ?? [];

/** Lokal: Termin- und Unterweisungs-Erinnerungen an die Verantwortlichen (mit Supabase macht das der Server) */
function checkTrainingsLocal(): number {
  const s = getState(); const now = new Date().toISOString(); const cfg = notifySettings();
  const to = trainingRecipients((s.users ?? []).map((u) => ({ id: u.id, level: u.level, active: u.active, kind: u.kind, areas: u.areas })));
  const list = (s.notifications ?? []).map((n) => ((n.refType === 'schulung_termin' || n.refType === 'unterweisung') && !n.resolvedAt && !reminderOpen(s, n.refType, n.refId, Date.now(), localToUtc)
    ? { ...n, resolvedAt: now, mailStatus: n.mailStatus === 'offen' ? 'entfallen' as const : n.mailStatus } : n));
  const due = dueReminders(s, Date.now(), localToUtc);
  const fresh: AppNotification[] = to.flatMap((userId) => {
    const have = new Set(list.filter((n) => n.userId === userId).map((n) => n.dedupeKey));
    return due.filter((d) => !have.has(d.dedupeKey)).map((d) => ({ ...d, id: uuid(), userId, link: '/schulungen', createdAt: now, mailStatus: cfg.mail ? 'offen' as const : 'aus' as const }));
  });
  if (!fresh.length && !list.some((n, i) => n !== (s.notifications ?? [])[i])) return 0;
  const audits = due.filter((d) => fresh.some((n) => n.dedupeKey === d.dedupeKey))
    .map((d) => ({ entityType: 'schulung' as const, entityId: d.refId, ref: d.title, text: `Erinnerung: ${d.title} – ${fresh.filter((n) => n.dedupeKey === d.dedupeKey).length} benachrichtigt` }));
  const next = [...fresh, ...list];
  if (audits.length) commit((x) => ({ ...x, notifications: next }), audits);
  else setSlices({ notifications: next });
  return fresh.length;
}

/** Lokal: fällige Wirksamkeits-Nachprüfungen an die verantwortliche Person (mit Supabase macht das notify_due_verifications) */
function checkVerifyLocal(): number {
  const s = getState(); const now = new Date().toISOString(); const cfg = notifySettings(); const today = todayISO();
  const ms = allMeasures(s);
  const list = (s.notifications ?? []).map((n) => (n.refType === 'wirksamkeit' && !n.resolvedAt && !verifyReminderOpen(ms, n.dedupeKey, today)
    ? { ...n, resolvedAt: now, mailStatus: n.mailStatus === 'offen' ? 'entfallen' as const : n.mailStatus } : n));
  const users = (s.users ?? []).map((u) => ({ id: u.id, level: u.level, active: u.active, kind: u.kind, areas: u.areas, name: displayName(u) }));
  const due = dueVerifyReminders(ms, today);
  const fresh: AppNotification[] = due.flatMap((d) => verifyRecipients(users, d.owner).flatMap((userId) => (list.some((n) => n.userId === userId && n.dedupeKey === d.dedupeKey) ? []
    : [{ id: uuid(), userId, kind: d.kind, title: d.title, body: d.body, link: '/capa', refType: d.refType, refId: d.refId, dedupeKey: d.dedupeKey, createdAt: now, mailStatus: (cfg.mail ? 'offen' : 'aus') as AppNotification['mailStatus'] }])));
  if (!fresh.length && !list.some((n, i) => n !== (s.notifications ?? [])[i])) return 0;
  const next = [...fresh, ...list];
  const audits = due.filter((d) => fresh.some((n) => n.dedupeKey === d.dedupeKey)).map((d) => ({ entityType: 'measure' as const, entityId: d.refId, ref: d.title, text: `Erinnerung: ${d.title} – ${fresh.filter((n) => n.dedupeKey === d.dedupeKey).length} benachrichtigt` }));
  if (audits.length) commit((x) => ({ ...x, notifications: next }), audits);
  else setSlices({ notifications: next });
  return fresh.length;
}

/** Lokal: neue Dokument-Fassungen (Glocke für Lesepflichtige, nie Mail) und überfällige Lesebestätigungen (mit Server: notify_due_doc_revisions, Paket 1.1) */
function checkDocRevisionsLocal(): number {
  const s = getState(); const now = new Date().toISOString(); const cfg = notifySettings();
  const facts: DocRevFact[] = (s.dokumente ?? []).flatMap((d) => {
    const v = validRev(d);
    if (!v) return [];
    const pendingUserIds = readerRows(s, d).filter((r) => r.kind === 'konto' && !r.read).map((r) => r.key.slice(1));
    return [{ docId: d.id, nr: d.nr, title: d.title, rev: v.rev, validFrom: v.validFrom, pendingUserIds }];
  });
  const due = docRevisionReminders(facts, todayISO());
  const lateKeys = new Set(due.filter((d) => d.phase === 'frist').flatMap((d) => d.userIds.map((u) => `${u}|${d.refId}`)));
  const closed = (n: AppNotification) => ({ ...n, resolvedAt: now, mailStatus: n.mailStatus === 'offen' ? 'entfallen' as const : n.mailStatus });
  const list = (s.notifications ?? []).map((n) => (n.refType === 'dokument' && !n.resolvedAt
    && (!docRevNoteOpen(facts, n.dedupeKey, n.userId) || (n.dedupeKey.startsWith('dokrev:') && lateKeys.has(`${n.userId}|${n.refId}`))) ? closed(n) : n));
  const have = (userId: string, key: string) => list.some((n) => n.userId === userId && n.dedupeKey === key);
  const fresh: AppNotification[] = due.flatMap((d) => d.userIds.filter((userId) => !have(userId, d.dedupeKey)).map((userId) => ({
    id: uuid(), userId, kind: d.kind, title: d.title, body: d.body, link: d.link, refType: d.refType, refId: d.refId, dedupeKey: d.dedupeKey, createdAt: now,
    mailStatus: docRevMailStatus(d.phase, cfg.mail) })));
  if (!fresh.length && !list.some((n, i) => n !== (s.notifications ?? [])[i])) return 0;
  const next = [...fresh, ...list];
  const audits = due.filter((d) => fresh.some((n) => n.dedupeKey === d.dedupeKey)).map((d) => ({ entityType: 'dok' as const, entityId: d.refId, ref: d.title,
    text: `Erinnerung: ${d.phase === 'neu' ? 'neue Fassung' : 'Lesebestätigung überfällig'} – ${fresh.filter((n) => n.dedupeKey === d.dedupeKey).length} benachrichtigt` }));
  if (audits.length) commit((x) => ({ ...x, notifications: next }), audits);
  else setSlices({ notifications: next });
  return fresh.length;
}

const handedLabel = (h: ShiftHandover) => (h.handedAt ? new Date(h.handedAt).toLocaleString('de-AT', { timeZone: orgTimeZone() ?? undefined, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');

/** Lokal: fällige Erinnerungen für alle Empfänger anlegen, übernommene erledigen. Liefert die Zahl neuer Benachrichtigungen. */
function checkLocal(): number {
  const s = getState(); const now = new Date().toISOString(); const cfg = notifySettings();
  const due = overdueHandovers(s.shiftHandovers ?? [], now, cfg.handoverRemindMin);
  const to = handoverRecipients((s.users ?? []).map((u) => ({ id: u.id, level: u.level, active: u.active, kind: u.kind, areas: u.areas })), cfg);
  let list = resolveNotes(s.notifications ?? [], s.shiftHandovers ?? [], now);
  const fresh = to.flatMap((uid) => newHandoverNotes(list, due, uid, now, handedLabel, cfg.mail, uuid));
  const changed = fresh.length > 0 || list.some((n, i) => n !== (s.notifications ?? [])[i]);
  if (!changed) return 0;
  list = [...fresh, ...list];
  const names = (ids: string[]) => ids.map((id) => { const u = s.users.find((x) => x.id === id); return u ? `${u.firstName} ${u.lastName}` : '?'; }).join(', ');
  const audits = due.map((h) => ({ h, who: fresh.filter((n) => n.refId === h.id).map((n) => n.userId) })).filter((x) => x.who.length)
    .map(({ h, who }) => ({ entityType: 'uebergabe' as const, entityId: h.id, ref: `${h.scopeName} · ${h.day} ${h.shiftName}`,
      text: `Erinnerung: seit mehr als ${cfg.handoverRemindMin} min nicht übernommen – benachrichtigt: ${names(who)}` }));
  if (audits.length) commit((x) => ({ ...x, notifications: list }), audits);
  else setSlices({ notifications: list });
  return fresh.length;
}

export const actN = {
  /** Glocke öffnen bzw. alle 60 s: fällige Erinnerungen anlegen (Server bzw. lokal) */
  async check(): Promise<void> {
    if (!currentUser()) return;
    const w = cl();
    if (w) { try { await w.check(); } catch { /* still: die Glocke zeigt den letzten Stand */ } return; }
    checkLocal();
    checkTrainingsLocal();
    checkVerifyLocal();
    checkDocRevisionsLocal();
  },
  async read(ids: string[]): Promise<void> {
    const me = currentUser()?.id; if (!me || !ids.length) return;
    const w = cl();
    if (w) { try { await w.read(ids); } catch { /* Hinweis kommt aus runQueued */ } return; }
    const now = new Date().toISOString();
    setSlices({ notifications: notificationsOf().map((n) => (ids.includes(n.id) && n.userId === me && !n.readAt ? { ...n, readAt: now } : n)) });
  },
  async readAll(): Promise<void> {
    const me = currentUser()?.id; if (!me) return;
    const w = cl();
    if (w) { try { await w.readAll(); } catch { /* Hinweis kommt aus runQueued */ } return; }
    const now = new Date().toISOString();
    setSlices({ notifications: notificationsOf().map((n) => (n.userId === me && !n.readAt ? { ...n, readAt: now } : n)) });
  },
  /** Einstellungen der Firma (ab Administrator) */
  async saveSettings(p: NotifySettings): Promise<Res> {
    const u = currentUser();
    if (!u || (u.level !== 'host' && u.level !== 'admin')) return { ok: false, msg: 'Benachrichtigungen stellen Host und Administratoren ein.' };
    const e = notifyError(p); if (e) return { ok: false, msg: e };
    if (settingsCloud) { try { await settingsCloud(p); return { ok: true, msg: 'Gespeichert.' }; } catch (x) { return { ok: false, msg: (x as Error).message }; } }
    commit((s) => ({ ...s, notify: p }), { entityType: 'system', entityId: 'notify', ref: 'Verwaltung',
      text: `Benachrichtigungen: Erinnerung nach ${fmtRemind(p.handoverRemindMin)}, Mail ${p.mail ? 'an' : 'aus'}, Empfänger ${p.handoverTo.length ? p.handoverTo.length + ' ausgewählt' : 'ab „Bearbeiten & Freigeben“'}` });
    return { ok: true, msg: 'Gespeichert.' };
  },
};
