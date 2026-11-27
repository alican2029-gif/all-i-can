// Verbindung zu Supabase (AP 1b). Im Browser stehen nur die öffentliche Projekt-URL und der publishable/anon Key –
// beide sind ohne Anmeldung wertlos, weil Row Level Security jeden Zugriff prüft. Der service_role-Key liegt nur auf dem Server.
// Ohne diese Werte läuft ALL I CAN wie bisher vollständig lokal im Browser (Prototyp-Modus).

export const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
export const SUPABASE_PUBLIC_KEY = (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '').trim();

/** true = Anmeldung über Supabase Auth, Konten/Firma aus der Datenbank; false = lokaler Prototyp */
export const cloudEnabled = /^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/.test(SUPABASE_URL) && SUPABASE_PUBLIC_KEY.length > 20;

/** Adresse der App für Links in E-Mails (Einladung, Passwort zurücksetzen) */
export const appUrl = () => (typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : (process.env.NEXT_PUBLIC_APP_URL ?? '').trim());
