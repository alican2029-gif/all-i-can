// Paket 5.2 – Offene QMS-Last je Person: reine Zählwerte (keine Prozente, keine Kapazität, keine Rangliste). Rein, ohne Store und React.
// Quelle der Aufgaben ist immer tasksFor (tasks.ts); Audit-Tage kommen getrennt aus dem Belastungskalender (auditPlanLogic.ts) und werden
// nie mit den Aufgaben addiert. Hier liegen nur die Regeln: Doppelzählung, Bereichs-/Modulfilter, Rechte der betrachtenden Person.
import type { Task, TaskSource } from './tasks.ts';
import type { Area } from './perm.ts';
import type { AppState, OrgRole, Role } from '../types.ts';
import { loadByPerson, type CalEntry } from './auditPlanLogic.ts';
import { personKey, keyIssues, type KeyIssue } from './personKey.ts';

/** Pflichthinweis, überall wo Zählwerte stehen */
export const LOAD_NOTE = 'Nur QMS-Aufgaben in ALL I CAN – ohne Tagesgeschäft und ohne Urlaub. Zählwerte, keine Auslastung.';
export const LOAD_NOTE_SHORT = 'nur QMS-Aufgaben in ALL I CAN, ohne Tagesgeschäft und Urlaub';

/** Bereich, zu dem jede Aufgabenquelle gehört (Menü-Bereich: Rechte-Stufe, Bereichs-Einschränkung und Modul-Schalter der Firma) */
export const SOURCE_AREA: Record<TaskSource, Area> = {
  Maßnahme: 'capa', Wirksamkeit: 'capa', Shopfloor: 'sfm', Audit: 'audit', Feststellung: 'audit', Termin: 'termine', '8D': '8d',
  Prüfauftrag: 'pruef', Projekt: 'projekte', Dokument: 'dokumente', Anlage: 'anlagen', Prüfmittel: 'pruefmittel', Schulung: 'schulungen', Erstprüfung: 'fehler',
};
/** Alle Bereiche, aus denen Zählwerte stammen können (Aufgaben, Audit-Tage); Grundlage für „n Bereiche für dich nicht sichtbar“ */
export const COUNT_AREAS: readonly Area[] = Array.from(new Set<Area>([...Object.values(SOURCE_AREA), 'risiken']));

/** Gruppen der Zählwerte: Maßnahmen (aus 8D, FMEA, Shopfloor, Audit-Feststellung) getrennt von Leitung, Terminen und sonstigen Aufgaben */
export const isMeasureSource = (s: TaskSource) => s === 'Maßnahme' || s === 'Wirksamkeit' || s === 'Feststellung' || s === 'Shopfloor';

/** Sieht die betrachtende Person den Bereich (Rechte-Stufe, Bereichs-Einschränkung) bzw. ist das Modul in der Firma an? */
export interface Gate { rights: (a: Area) => boolean; module: (a: Area) => boolean }
export const gateAll = (g: Gate) => (a: Area) => g.rights(a) && g.module(a);

/** Fremde Zählwerte (Team-Übersicht, Kurzzeile im Personen-Picker) sehen nur Bearbeitung und QM-Leitung – wie die Wahl „Person“ in Meine Aufgaben */
export const canSeeTeamLoad = (role: Role) => role === 'bearbeiter' || role === 'leitung';

/**
 * Anzahl der Bereiche, die die Person nicht sehen darf (Rechte-Stufe/Bereichs-Einschränkung). Hängt nie davon ab, ob dort Aufgaben liegen –
 * so verrät die Zahl nichts über Inhalte. Ausgeschaltete Module der Firma zählen nicht (sie sind für alle weg).
 */
export const hiddenAreaCount = (g: Gate): number => COUNT_AREAS.filter((a) => g.module(a) && !g.rights(a)).length;
export const hiddenAreaText = (n: number) => (n > 0 ? `${n} ${n === 1 ? 'Bereich' : 'Bereiche'} für dich nicht sichtbar – nicht mitgezählt.` : '');

/** Aufgaben aus Bereichen, die die Person sehen darf und deren Modul an ist */
export const visibleTasks = (tasks: Task[], g: Gate): Task[] => tasks.filter((t) => gateAll(g)(SOURCE_AREA[t.source]));

/**
 * Doppelzählung: Aufgaben mit gleichem Vorgang (`ref`, sonst die eigene Kennung) zählen einmal – z. B. das Audit als Leitung und ein Termin
 * mit Audit-Bezug. Behalten wird der Eintrag mit der frühesten Frist (so bleibt Überfälliges sichtbar). Reihenfolge der Eingabe bleibt.
 */
export function dedupeTasks(tasks: Task[]): Task[] {
  const first = new Map<string, number>();
  const out: Task[] = [];
  for (const t of tasks) {
    const k = t.ref ?? t.id;
    const i = first.get(k);
    if (i === undefined) { first.set(k, out.length); out.push(t); continue; }
    const cur = out[i];
    if (t.due && (!cur.due || t.due < cur.due)) out[i] = t;
  }
  return out;
}

export interface Counts { open: number; late: number; soon: number; measures: number; others: number }
const dayNo = (iso: string) => Math.floor(new Date(iso + 'T00:00:00Z').getTime() / 86400000);
/** Zählwerte aus offenen Aufgaben (erledigte nie): überfällig = Frist vor heute; „14 Tage“ = heute bis +14 Tage */
export function countTasks(tasks: Task[], today: string): Counts {
  const open = dedupeTasks(tasks.filter((t) => !t.done));
  let late = 0; let soon = 0; let measures = 0;
  for (const t of open) {
    if (isMeasureSource(t.source)) measures += 1;
    if (!t.due) continue;
    if (t.due < today) late += 1;
    else if (dayNo(t.due) - dayNo(today) <= 14) soon += 1;
  }
  return { open: open.length, late, soon, measures, others: open.length - measures };
}

// ---- Audit-Tage (getrennt, aus dem Belastungskalender) ----
const MONTHS = ['Jän.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sep.', 'Okt.', 'Nov.', 'Dez.'];
/** „2026-12“ → „Dez. 2026“ */
export const monthLabel = (ym: string) => { const [y, m] = ym.split('-'); return `${MONTHS[+m - 1] ?? m} ${y}`; };
export const monthOf = (iso: string) => iso.slice(0, 7);
/** Monat für die Audit-Tage: Monat des Kontextdatums (z. B. Termin), sonst der aktuelle Monat – nie still gemischt */
export const periodFor = (contextDate: string | null | undefined, today: string) => (contextDate && /^\d{4}-\d{2}-\d{2}/.test(contextDate) ? monthOf(contextDate) : monthOf(today));

/** Audit-Tage (Mo–Fr, nur Leitung und Co-Auditor, jeder Kalendertag einmal) je Person im Monat `ym` */
export function auditDaysByPerson(entries: CalEntry[], ym: string): Map<string, number> {
  const year = +ym.slice(0, 4); const m = +ym.slice(5, 7) - 1;
  const out = new Map<string, number>();
  for (const l of loadByPerson(entries, year)) if (l.months[m]) out.set(l.key, l.months[m]);
  return out;
}

// ---- Zeile je Person ----
export interface LoadRow extends Counts { key: string; name: string; auditDays: number | null }
export function loadRow(name: string, tasks: Task[], gate: (a: Area) => boolean, today: string, audit: Map<string, number> | null): LoadRow {
  const key = personKey(name);
  return { key, name, ...countTasks(tasks.filter((t) => gate(SOURCE_AREA[t.source])), today), auditDays: audit ? audit.get(key) ?? 0 : null };
}

/** Kurzzeile unter dem Personenfeld, z. B. „4 offen, 1 überfällig · 3 Audit-Tage (Dez. 2026)“ */
export function loadLine(r: LoadRow, ym: string): string {
  const parts = [`${r.open} offen`];
  if (r.late) parts.push(`${r.late} überfällig`);
  const base = parts.join(', ');
  return r.auditDays === null ? base : `${base} · ${r.auditDays} ${r.auditDays === 1 ? 'Audit-Tag' : 'Audit-Tage'} (${monthLabel(ym)})`;
}

/**
 * Welche Zeile darf die betrachtende Person im Personen-Picker sehen? Eigene Zeile immer; fremde nur mit Team-Recht (`teamView`).
 * Ohne Team-Recht gibt es für andere Personen nichts – die Kurzzeile darf nicht an der Team-Übersicht vorbeilecken.
 */
export function pickRow(idx: { ownKey: string; own: LoadRow; teamView: boolean; others: Map<string, LoadRow> }, name: string): { row: LoadRow; mine: boolean } | null {
  const k = personKey(name);
  if (!k) return null;
  if (k === idx.ownKey) return { row: idx.own, mine: true };
  const row = idx.teamView ? idx.others.get(k) : undefined;
  return row ? { row, mine: false } : null;
}

// ---- Stellen (org_roles): nur Kontext, nie in der Summe ----
export function roleContext(roles: OrgRole[] | undefined, key: string): string[] {
  const out: string[] = [];
  for (const r of roles ?? []) {
    if (!r.active) continue;
    if (personKey(r.holder) === key) out.push(r.title);
    else if (r.deputy && personKey(r.deputy) === key) out.push(`${r.title} (Stellvertretung)`);
  }
  return Array.from(new Set(out)).sort((a, b) => a.localeCompare(b, 'de'));
}

// ---- Unzugeordnet / Schreibweise prüfen ----
export interface OwnerRef { name: string; area: Area; label: string; to: string }
export type OwnerStatus = 'leer' | 'ok' | 'extern' | 'inaktiv' | 'leser' | 'unbekannt';
export interface UnassignedGroup { name: string; key: string; status: 'unbekannt' | 'inaktiv' | 'leser'; items: { label: string; to: string }[] }
export interface Unassigned { groups: UnassignedGroup[]; variants: KeyIssue[] }

/**
 * Verantwortliche offener Einträge, die keiner wählbaren Person entsprechen (Freitext, deaktiviert, nur Leserecht), plus Schreibvarianten
 * und Namen mit verschiedenen Klammerzusätzen. Externe fallen heraus. Nur Einträge aus Bereichen, die die betrachtende Person sehen darf.
 */
export function findUnassigned(owners: OwnerRef[], knownNames: string[], statusOf: (name: string) => OwnerStatus, visible: (a: Area) => boolean): Unassigned {
  const shown = owners.filter((o) => visible(o.area));
  const by = new Map<string, UnassignedGroup>();
  for (const o of shown) {
    const st = statusOf(o.name);
    if (st !== 'unbekannt' && st !== 'inaktiv' && st !== 'leser') continue;
    const key = personKey(o.name);
    const g = by.get(key) ?? { name: o.name, key, status: st, items: [] };
    g.items.push({ label: o.label, to: o.to });
    by.set(key, g);
  }
  const groups = Array.from(by.values()).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const variants = keyIssues([...knownNames, ...shown.filter((o) => statusOf(o.name) !== 'extern' && statusOf(o.name) !== 'leer').map((o) => o.name)]);
  return { groups, variants };
}

/** Eine Zusammenfassung der Quellen, die ein Zählwert nicht kennt – nur zur Anzeige im Tooltip */
export const COUNT_RULES = 'Gezählt wird je Vorgang einmal (Audit und Termin mit Audit-Bezug zusammen). Audit-Tage stehen getrennt daneben (Mo–Fr, nur Leitung und Co-Auditor) und sind nicht in „offen“ enthalten. Stellen aus der Prozesslandkarte sind nur Kontext. „In Vertretung“ zählt Aufgaben anderer, die die Person heute vertritt, und ist nicht in „offen“ enthalten.';

export type StateForLoad = Pick<AppState, 'users' | 'employees' | 'orgRoles'>;
