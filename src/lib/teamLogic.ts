// Team-Board (AP B9) – reine Logik, gleiche Regeln wie team_post_publish. Geehrt werden nur Teams, nie Einzelpersonen.
import type { TeamPost, TeamPostKind } from '../types';

export const TEAM_KIND_LABEL: Record<TeamPostKind, string> = { erfolg: 'Erfolg', kvp: 'Umgesetzte KVP-Idee', dank: 'Dank' };
export const TEAM_TITLE_MAX = 120;
export const TEAM_BODY_MAX = 2000;

export interface TeamDraft { kind: TeamPostKind; title: string; body: string; team: string; date: string }
export interface PersonName { firstName: string; lastName: string }

const flat = (t: string) => ` ${t.toLowerCase().replace(/[\s,;:!?()"„“]+/g, ' ')} `;
/** Steht der volle Name („Vorname Nachname“, umgekehrt oder „V. Nachname“) im Text? */
export function namesPerson(text: string, people: PersonName[]): boolean {
  const t = flat(text);
  return people.some((p) => {
    const f = p.firstName.trim().toLowerCase(), l = p.lastName.trim().toLowerCase();
    return !!f && !!l && (t.includes(`${f} ${l}`) || t.includes(`${l} ${f}`) || t.includes(` ${f[0]}. ${l}`));
  });
}

export function teamPostError(d: TeamDraft, teams: string[], people: PersonName[], today: string): string | null {
  const title = d.title.trim();
  if (title.length < 3 || title.length > TEAM_TITLE_MAX) return `Titel 3 bis ${TEAM_TITLE_MAX} Zeichen.`;
  if (d.body.trim().length > TEAM_BODY_MAX) return `Text höchstens ${TEAM_BODY_MAX} Zeichen.`;
  if (!teams.includes(d.team)) return 'Bitte ein Team wählen – geehrt werden nur Teams.';
  if (namesPerson(`${title} ${d.body}`, people)) return 'Bitte keine Personennamen – geehrt werden nur Teams.';
  if (!d.date || d.date > today) return 'Datum darf nicht in der Zukunft liegen.';
  return null;
}

/** Neueste zuerst; Ausgeblendetes nur auf Wunsch */
export const sortPosts = (list: TeamPost[], withHidden = false) => list.filter((p) => withHidden || !p.hidden)
  .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
/** Beiträge der letzten `days` Tage (für den Zähler am Tablet) */
export function freshCount(list: TeamPost[], today: string, days = 14): number {
  const from = new Date(`${today}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - days);
  return list.filter((p) => !p.hidden && p.date >= from.toISOString().slice(0, 10)).length;
}
