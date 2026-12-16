// 7c: Demo-Firma in einem Klick (Betreiber). Reine Logik: Name, Kürzel, Host-Namen, Doppelklick-Schutz.
// Kein Datenimport: die Route legt Firma + Demo-Daten aus den vorhandenen Betreiber-Funktionen an.

export const DEMO_NAME_BASE = 'Muster Fertigung GmbH (Demo)';
export const DEMO_SLUG_RE = /^demo-\d{6}-\d{1,3}$/;
const SLUG_RE = /^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/;
const MAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Firmenname: immer mit „(Demo)“, Zusatz optional („… (Demo) Test 7c“), höchstens 80 Zeichen */
export function demoName(extra: string): string {
  const e = extra.replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (e ? `${DEMO_NAME_BASE} ${e}` : DEMO_NAME_BASE).slice(0, 80).trim();
}

const two = (n: number) => String(n).padStart(2, '0');
/** JJMMTT in lokaler Zeit */
export const dayStamp = (d: Date) => `${two(d.getFullYear() % 100)}${two(d.getMonth() + 1)}${two(d.getDate())}`;

/** Nächstes freies Kürzel `demo-JJMMTT-n` (n ab 1): berücksichtigt alle vorhandenen Kürzel, auch unvollständige Firmen */
export function nextDemoSlug(existing: readonly string[], day: Date): string {
  const used = new Set(existing.map((s) => s.toLowerCase()));
  const stamp = dayStamp(day);
  for (let n = 1; n < 1000; n++) { const s = `demo-${stamp}-${n}`; if (!used.has(s)) return s; }
  throw new Error('Zu viele Demo-Firmen an einem Tag.');
}

/** Vor- und Nachname aus der Betreiber-Adresse („anna.muster@…“ → Anna Muster); sonst „Betreiber“ / „Demo“ */
export function hostNamesFromEmail(email: string): { firstName: string; lastName: string } {
  const local = email.split('@')[0] ?? '';
  const parts = local.split(/[._\-+]+/).map((p) => p.replace(/[^\p{L}]/gu, '')).filter((p) => p.length > 0);
  const cap = (p: string) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
  if (parts.length >= 2) return { firstName: cap(parts[0]), lastName: cap(parts[parts.length - 1]) };
  return { firstName: parts[0] ? cap(parts[0]) : 'Betreiber', lastName: 'Demo' };
}

export interface DemoForm { extra: string; email: string; firstName: string; lastName: string }
export function demoFormError(f: DemoForm): string | null {
  if (!MAIL_RE.test(f.email.trim())) return 'Host-E-Mail ungültig.';
  if (!f.firstName.trim() || !f.lastName.trim()) return 'Host: Vor- und Nachname angeben.';
  if (f.extra.length > 40) return 'Namenszusatz höchstens 40 Zeichen.';
  return null;
}

/**
 * Sitzungs-Kürzel: Beim ersten Klick festgelegt und bis zum Erfolg festgehalten (Doppelklick, Wiederholung nach Abbruch
 * setzen dieselbe Firma fort). `release()` nach Erfolg → der nächste Lauf nimmt das nächste freie Kürzel (n+1).
 */
export function createSlugKeeper() {
  let held: string | null = null;
  return {
    get: (existing: readonly string[], day: Date): string => { if (!held) held = nextDemoSlug(existing, day); return held; },
    release: () => { held = null; },
    current: () => held,
  };
}

export const isValidSlug = (s: string) => SLUG_RE.test(s);
