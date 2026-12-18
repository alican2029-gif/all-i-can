// Bereich „benachrichtigungen“ (AP 5j): Glocke aus Supabase. Tabelle notifications und RPCs aus supabase/migrations/*_benachrichtigungen.sql.
//   Lesen:     nur die eigenen (RLS user_id = auth.uid()), die letzten 60 Tage, höchstens 200.
//   Auslösen:  notify_due_handovers(org) und notify_due_trainings(org) legen fällige Erinnerungen an (jedes Mitglied darf auslösen, doppelt ausgeschlossen) –
//              unabhängig davon ruft n8n alle 15 min /api/notify auf (Mail über den eigenen SMTP).
//   Schreiben: nur „gelesen“ per RPC. Einstellungen der Firma: org_settings.notify (Bereich „konto“, ab Administrator).
// Setzt uebergabe voraus (der Server sieht nur Übergaben, die in Supabase liegen).
import type { AppNotification, AppState } from '../../types';
import { registerNotifyCloud, registerNotifySettingsCloud } from '../notifyStore';
import { backendOf, getActiveOrg, registerAdapter, reloadArea, runQueued } from './adapter';
import { sb } from './client';
import { cloudEnabled } from './env';

const AREA = 'benachrichtigungen' as const;
export interface NotificationRow {
  id: string; org_id: string; user_id: string; kind: AppNotification['kind']; title: string; body: string; link: string; ref_type: string; ref_id: string;
  dedupe_key: string; created_at: string; read_at: string | null; resolved_at: string | null; mail_status: AppNotification['mailStatus'];
}
export const notificationFromRow = (r: NotificationRow): AppNotification => ({
  id: r.id, kind: r.kind, userId: r.user_id, title: r.title, body: r.body, link: r.link, refType: r.ref_type, refId: r.ref_id, dedupeKey: r.dedupe_key,
  createdAt: r.created_at, ...(r.read_at ? { readAt: r.read_at } : {}), ...(r.resolved_at ? { resolvedAt: r.resolved_at } : {}), mailStatus: r.mail_status,
});

async function loadBenachrichtigungen(orgId: string): Promise<Partial<AppState>> {
  const since = new Date(Date.now() - 60 * 864e5).toISOString();
  const r = await sb().from('notifications').select('*').eq('org_id', orgId).gte('created_at', since).order('created_at', { ascending: false }).limit(200);
  if (r.error) throw r.error;
  return { notifications: ((r.data ?? []) as NotificationRow[]).map(notificationFromRow) };
}
registerAdapter({ area: AREA, slices: ['notifications'], load: loadBenachrichtigungen });

const org = (): string => { const o = getActiveOrg(); if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.'); return o; };
const ok = (r: { error: unknown }) => { if (r.error) throw r.error; };
registerNotifyCloud({
  active: () => backendOf(AREA) === 'supabase',
  // still im Hintergrund: kein „Nicht gespeichert“-Hinweis, wenn die Verbindung kurz weg ist
  check: async () => {
    ok(await sb().rpc('notify_due_handovers', { p_org: org() }));
    ok(await sb().rpc('notify_due_trainings', { p_org: org() }));
    if (backendOf('lehrlinge') === 'supabase') ok(await sb().rpc('notify_due_apprentices', { p_org: org() }));
    // Wirksamkeits-Nachprüfung (Maßnahmen-Cockpit): ein Fehler hier (z. B. Migration noch nicht eingespielt) hält die übrigen Erinnerungen nicht auf
    if (backendOf('massnahmen') === 'supabase') await sb().rpc('notify_due_verifications', { p_org: org() }).then(() => undefined, () => undefined);
    // Neue Dokument-Fassung (Glocke) und überfällige Lesebestätigung (Mail): gleiche Absicherung
    if (backendOf('dokumente') === 'supabase') await sb().rpc('notify_due_doc_revisions', { p_org: org() }).then(() => undefined, () => undefined);
    await reloadArea(AREA);
  },
  read: (ids) => runQueued(AREA, async () => { ok(await sb().rpc('notification_read', { p_ids: ids })); }),
  readAll: () => runQueued(AREA, async () => { ok(await sb().rpc('notification_read_all', { p_org: org() })); }),
});
if (cloudEnabled) registerNotifySettingsCloud((p) => runQueued('konto', async () => {
  const r = await sb().from('org_settings').update({ notify: p }).eq('org_id', org()).select('org_id');
  ok(r);
  if (!r.data?.length) throw new Error('Keine Berechtigung (nur Host und Administratoren).');
}));
