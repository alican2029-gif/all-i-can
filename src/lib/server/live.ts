// Gast-Routen für Live-Sitzungen (4b): Gäste haben kein Konto und keinen Datenbankzugriff. Nur diese Server-Routen rufen
// mit service_role die drei Funktionen live_join / live_state / live_leave auf. Nach außen gehen nie Datenbankmeldungen.
import { createHash, randomBytes } from 'node:crypto';
import { HttpError, adminClient, json, serverReady } from './supa';

export const newToken = () => randomBytes(32).toString('base64url');
export const tokenHash = (t: string) => createHash('sha256').update(t).digest('hex');
export const clientIp = (req: Request) => (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'lokal';

export async function liveRpc<T>(fn: 'live_join' | 'live_state' | 'live_leave', args: Record<string, string>): Promise<T> {
  if (!serverReady()) throw new HttpError(503, 'Beitritt ist auf diesem Server nicht eingerichtet.');
  const { data, error } = await adminClient().rpc(fn, args);
  if (error) { console.error(`[live] ${fn}`, error.message); throw new HttpError(502, 'Gerade nicht erreichbar – bitte erneut versuchen.'); }
  return data as T;
}

export function guestFail(e: unknown) {
  if (e instanceof HttpError) return json({ error: e.message }, e.status);
  console.error('[live]', e instanceof Error ? e.message : e);
  return json({ error: 'Gerade nicht erreichbar – bitte erneut versuchen.' }, 500);
}
