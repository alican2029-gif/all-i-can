// PIN-Login für Werker am Tablet (AP 5h) – reine Regeln, gleich wie in der Datenbank
// (supabase/migrations/20261206090000_werker_pin.sql: pin_trivial, worker_pin_change, pin_rules, device_code_hash).

/** Standardwerte, wenn die Firma nichts anderes eingestellt hat (org_settings.security) */
export const PIN_RULES_DEFAULT = { pinLen: 6, pinMaxFailed: 5, pinLockMin: 15, workerIdleMin: 10, workerMaxH: 12 } as const;
export type PinRules = { pinLen: number; pinMaxFailed: number; pinLockMin: number; workerIdleMin: number; workerMaxH: number };
/** erlaubte Bereiche der Regeln (wie security_error) */
export const PIN_LIMITS: Record<keyof PinRules, [number, number, string]> = {
  pinLen: [4, 8, 'PIN-Länge (Ziffern)'],
  pinMaxFailed: [3, 10, 'Sperre nach Fehlversuchen'],
  pinLockMin: [5, 120, 'Sperrdauer (Minuten)'],
  workerIdleMin: [2, 60, 'Werker abmelden nach Inaktivität (Minuten)'],
  workerMaxH: [1, 16, 'Höchstdauer einer Werker-Sitzung (Stunden)'],
};

/** PIN zu einfach? gleiche Ziffern, auf-/absteigende Folge, Personalnummer */
export function pinTrivial(pin: string, persNr = ''): boolean {
  if (/^(\d)\1*$/.test(pin)) return true;
  let up = true; let down = true;
  for (let i = 1; i < pin.length; i++) {
    const d = Number(pin[i]) - Number(pin[i - 1]);
    if (d !== 1) up = false;
    if (d !== -1) down = false;
  }
  const nr = persNr.replace(/\D/g, '');
  return up || down || (persNr.trim() !== '' && pin === nr);
}

/** Probleme einer neuen PIN (leer = in Ordnung) */
export function pinProblems(pin: string, len: number, persNr = '', old = ''): string[] {
  const out: string[] = [];
  if (!new RegExp(`^\\d{${len}}$`).test(pin)) out.push(`Die PIN muss genau ${len} Ziffern haben.`);
  else if (pinTrivial(pin, persNr)) out.push('Die PIN ist zu einfach (gleiche Ziffern, Zahlenfolge oder Personalnummer).');
  if (old && pin === old) out.push('Die neue PIN muss sich von der bisherigen unterscheiden.');
  return out;
}

/** Koppel-Code vereinheitlichen: Groß/Klein, Leerzeichen und Bindestrich egal → „ABCD-EFGH“; null = kein gültiger Code */
export function normCode(raw: string): string | null {
  const v = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^[A-HJ-NP-Z2-9]{8}$/.test(v)) return null;
  return `${v.slice(0, 4)}-${v.slice(4)}`;
}

/** Restzeit bis zur automatischen Abmeldung in Sekunden (≤ 0 = abgelaufen) */
export function idleLeft(lastActivityMs: number, idleMin: number, nowMs = Date.now()): number {
  return Math.round((lastActivityMs + idleMin * 60000 - nowMs) / 1000);
}

/** Einsatzort eines Tablets → Startseite in der App */
export function deviceHome(d: { scope: 'arbeitsplatz' | 'bereich' | 'frei'; place_name: string; area_key: string | null }): string {
  if (d.scope === 'arbeitsplatz' && d.place_name) return `/karten/${encodeURIComponent(d.place_name)}`;
  if (d.scope === 'bereich' && d.area_key) return `/uebergabe/b/${encodeURIComponent(d.area_key)}`;
  return '/karten';
}
