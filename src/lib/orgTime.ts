// Zeitzone der Firma (AP 1c). Mit Supabase setzt der Bereich „konto“ beim Laden org_settings.timezone; dann rechnen
// Tag und Schicht einer Meldung in der Zeitzone der Firma – genau wie fsk_counts in der Datenbank. Ohne Supabase
// (lokaler Prototyp) bleibt es bei der Ortszeit des Browsers.
let zone: string | null = null;

export const setOrgTimeZone = (z: string | null) => { zone = z && isZone(z) ? z : null; };
export const orgTimeZone = () => zone;

function isZone(z: string): boolean {
  try { new Intl.DateTimeFormat('de-AT', { timeZone: z }); return true; } catch { return false; }
}

export interface ZonedParts { year: number; month: number; day: number; hour: number; minute: number }
/** Datum und Uhrzeit eines Zeitpunkts in einer Zeitzone (ohne Zeitzone: Ortszeit des Browsers) */
export function zonedParts(d: Date, z: string | null = zone): ZonedParts {
  if (!z) return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), hour: d.getHours(), minute: d.getMinutes() };
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: z, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(d).filter((x) => x.type !== 'literal').map((x) => [x.type, Number(x.value)]));
  return { year: p.year, month: p.month, day: p.day, hour: p.hour, minute: p.minute };
}

const pad = (n: number) => String(n).padStart(2, '0');
/** Kalendertag „JJJJ-MM-TT“, optional um Tage verschoben (Kalenderrechnung, unabhängig von Sommerzeit) */
export function isoDay(p: Pick<ZonedParts, 'year' | 'month' | 'day'>, shiftDays = 0): string {
  const u = new Date(Date.UTC(p.year, p.month - 1, p.day + shiftDays));
  return `${u.getUTCFullYear()}-${pad(u.getUTCMonth() + 1)}-${pad(u.getUTCDate())}`;
}
