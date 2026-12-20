// Supabase-Client im Browser (nur publishable/anon Key). Die Sitzung liegt im Browser-Speicher (localStorage,
// Schlüssel „allican.auth“) – keine Cookies. Tokens aus E-Mail-Links (Einladung, Passwort vergessen) wertet
// cloudAuth.handleAuthRedirect selbst aus, weil die App das Hash-Routing (#/…) nutzt.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_PUBLIC_KEY, SUPABASE_URL, cloudEnabled } from './env';
import { withTimeout } from './fetchTimeoutLogic';

let client: SupabaseClient | null = null;

export function sb(): SupabaseClient {
  if (!cloudEnabled) throw new Error('Supabase ist nicht eingerichtet (.env.local)');
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY, {
      auth: { storageKey: 'allican.auth', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: 'implicit' },
      // Zeitlimit je Anfrage (schwaches Hallen-WLAN): hängende Anfragen enden als „Keine Verbindung“ statt minutenlang zu warten
      global: { fetch: withTimeout((input, init) => fetch(input, init)) },
    });
  }
  return client;
}

/** Fehlermeldung aus Supabase/PostgreSQL für die Oberfläche (Meldungen der Datenbank sind bereits deutsch) */
export function dbMessage(e: unknown): string {
  const m = (e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e ?? '')).trim();
  if (/Failed to fetch \(Serverfehler (\d+)\)/i.test(m)) return `Keine Verbindung zum Server (Serverfehler ${/Serverfehler (\d+)/.exec(m)?.[1]}) – bitte gleich noch einmal senden.`;
  if (/Failed to fetch|NetworkError|Load failed|fetch failed/i.test(m)) return 'Keine Verbindung zum Server – bitte Internetverbindung prüfen.';
  if (/JWT expired|invalid JWT|refresh_token/i.test(m)) return 'Sitzung abgelaufen – bitte neu anmelden.';
  if (/duplicate key.*personnel/i.test(m)) return 'Personalnummer ist in dieser Firma schon vergeben.';
  if (/duplicate key.*memberships_org_id_user_id/i.test(m)) return 'Diese Person ist bereits Mitglied der Firma.';
  if (/violates foreign key.*dept/i.test(m)) return 'Abteilung ist in der Datenbank nicht angelegt.';
  if (/duplicate key.*(departments|storage_locations|product_groups)_org_id_code/i.test(m)) return 'Dieses Kürzel gibt es schon.';
  if (/duplicate key.*shifts_name_uq/i.test(m)) return 'Diesen Schichtnamen gibt es schon.';
  if (/duplicate key/i.test(m)) return 'Diesen Eintrag gibt es schon.';
  if (/row-level security|permission denied/i.test(m)) return 'Keine Berechtigung für diese Änderung.';
  return m || 'Unbekannter Fehler';
}
