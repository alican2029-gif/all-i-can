// Aktionen Benachrichtigungen (AP 5j). Lokal: der Browser legt die Erinnerungen selbst an (gleiche Regeln wie der Server) und
// speichert sie im Store. Mit Supabase (Bereich „benachrichtigungen“): der Server legt sie an (notify_due_handovers, auch über n8n),
// die Glocke liest nur die eigenen; „gelesen“ per RPC. Nichts wird gelöscht.
import type { AppNotification, NotifySettings, ShiftHandover } from '../types';
import { handoverRecipients, newHandoverNotes, notifyError, notifyOf, overdueHandovers, resolveNotes, fmtRemind } from './notifyLogic';
import { currentUser } from './auth';
import { orgTimeZone } from './orgTime';
import { commit, getState, setSlices } from './store';
import { uuid } from './util';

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
