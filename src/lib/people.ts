// Personen – eine Quelle für alle Personenfelder (Paket 3b): aktive Benutzerkonten + aktive Mitarbeitende (Schulungen).
// Zusammengeführt über die Personalnummer, sonst über „Initiale + Nachname“ (personKey). Einheitliche Schreibweise
// „V. Nachname (Abteilung/Team)“; bei Doppelten gewinnt das Benutzerkonto (Abteilung/Funktion).
// Datensätze speichern weiter den Namen als Text; zugeordnet wird über personKey. Eine feste Personen-ID kommt mit AP 1 (Supabase).
// Benutzer mit „Nur lesen“ (z. B. externe Auditoren) werden nicht als Verantwortliche vorgeschlagen.
import type { AppState, Employee, User } from '../types';
import { displayName } from './auth';
import { personKey } from './dokLogic';

export { personKey };
type PS = Pick<AppState, 'users' | 'employees'>;

/** Anzeigename einer/eines Mitarbeitenden in derselben Form wie Benutzerkonten: „V. Nachname (Team)“ */
export const employeeDisplayName = (e: Pick<Employee, 'firstName' | 'lastName' | 'team'>) =>
  `${e.firstName.trim().charAt(0).toUpperCase()}. ${e.lastName.trim()}${e.team.trim() ? ` (${e.team.trim()})` : ''}`;

export interface PersonOption {
  name: string; key: string;
  /** Herkunft: Benutzerkonto, Mitarbeitende (ohne Konto) oder beides */
  source: 'konto' | 'mitarbeiter' | 'beide';
}

const nr = (x: string | undefined | null) => (x ?? '').trim();
const suggest = (u: User) => u.active && u.level !== 'lesen' && u.kind !== 'device';

/** Alle wählbaren Personen, alphabetisch (Benutzer außer „Nur lesen“ + aktive Mitarbeitende, zusammengeführt) */
export function personOptions(s: PS): PersonOption[] {
  const out: (PersonOption & { pnr: string })[] = [];
  (s.users ?? []).filter(suggest).forEach((u) => {
    const name = displayName(u);
    out.push({ name, key: personKey(name), source: 'konto', pnr: nr(u.personalNr) });
  });
  (s.employees ?? []).filter((e) => e.active).forEach((e) => {
    const name = employeeDisplayName(e); const key = personKey(name); const pnr = nr(e.personalNr);
    const hit = out.find((p) => (pnr && p.pnr === pnr) || p.key === key);
    if (hit) { if (hit.source === 'konto') hit.source = 'beide'; } else out.push({ name, key, source: 'mitarbeiter', pnr });
  });
  // gleicher Schlüssel aus zwei Konten (Namensvetter) nur einmal anbieten
  const seen = new Set<string>();
  return out.filter((p) => (seen.has(p.key) ? false : (seen.add(p.key), true)))
    .map(({ name, key, source }) => ({ name, key, source }))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

export const personNames = (s: PS) => personOptions(s).map((p) => p.name);

/** ok = in der Liste · extern = als extern gekennzeichnet (kein Hinweis) · inaktiv = deaktiviert/ausgeschieden · leser = nur Leserecht · unbekannt = Freitext */
export type PersonStatus = 'leer' | 'ok' | 'extern' | 'inaktiv' | 'leser' | 'unbekannt';
/** Externe Personen (z. B. „Externer Auditor“, „Sicherheitsfachkraft (extern)“) sind bewusst nicht in der Liste */
export const isExternal = (name: string) => /\bextern/i.test(name);
export function personStatus(s: PS, name: string | null | undefined): PersonStatus {
  const k = personKey(name ?? '');
  if (!k) return 'leer';
  if (personOptions(s).some((p) => p.key === k)) return 'ok';
  if (isExternal(name ?? '')) return 'extern';
  const users = (s.users ?? []).filter((u) => personKey(displayName(u)) === k);
  if (users.some((u) => u.active && u.level === 'lesen')) return 'leser';
  if (users.length || (s.employees ?? []).some((e) => personKey(employeeDisplayName(e)) === k)) return 'inaktiv';
  return 'unbekannt';
}

