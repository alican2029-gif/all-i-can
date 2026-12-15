// Modul-Prüfung auf dem Server (Phase E, 7a): Routen mit Modulbezug fragen nach der Rechteprüfung feature_on() im Namen der
// anrufenden Person. Fällt die Prüfung aus, wird abgelehnt (fail closed) – nie „im Zweifel an“.
import type { SupabaseClient } from '@supabase/supabase-js';
import { featureOffMessage } from '../featureLogic';
import { HttpError } from './supa';

export async function requireFeatures(db: SupabaseClient, orgId: string, keys: readonly string[]): Promise<void> {
  for (const key of keys) {
    const { data, error } = await db.rpc('feature_on', { p_org: orgId, p_key: key });
    if (error) { console.error('[feature]', key, error.message); throw new HttpError(503, 'Die Modulprüfung ist gerade nicht erreichbar – bitte erneut versuchen.'); }
    if (data !== true) throw new HttpError(403, featureOffMessage(key));
  }
}
