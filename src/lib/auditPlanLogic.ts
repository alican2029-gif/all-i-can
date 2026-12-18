// Paket 2.4b – Audit-Jahresplan: Belastungskalender und Planlogik (rein, ohne Store; Spiegel der Regeln in
// supabase/migrations/20261218200000_audit_jahresplan.sql). Der Server prüft verbindlich (Termin, Status, Grund, Unabhängigkeit).
//
// Belastung: pro Person und Kalendertag zählt ein Audit-Tag, wenn die Person Leitung oder Co-Auditor ist.
// Fachexperte, Beobachter und Betreuer werden angezeigt, zählen aber nicht. Gezählt wird nur Mo–Fr (Feiertage sind nicht hinterlegt).
// Überschneidet sich dieselbe Person am selben Tag in zwei Einträgen, zählt der Tag einmal und wird als Zeitkonflikt gemeldet.
import type { AuditPlanItem, AuditTeamRole, QAudit } from '../types.ts';
import { AUDIT_TEAM_ROLE_LABEL } from '../types.ts';
import { personKey } from './auditTeamLogic.ts';

export const LOAD_YELLOW = 6;
export const LOAD_RED = 10;
export const MIN_REASON = 15;
export const WEEKEND_NOTE = 'Wochenende – in Monatslast (Mo–Fr) nicht gezählt';

export type LoadLevel = 'ok' | 'gelb' | 'rot';
export const LOAD_LABEL: Record<LoadLevel, string> = { ok: 'im Rahmen', gelb: `ab ${LOAD_YELLOW} Audit-Tagen: hoch`, rot: `ab ${LOAD_RED} Audit-Tagen: sehr hoch` };
export const loadLevel = (days: number): LoadLevel => (days >= LOAD_RED ? 'rot' : days >= LOAD_YELLOW ? 'gelb' : 'ok');

// ---- Datum (nur Kalendertage, ohne Zeitzone) ----
const ms = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
export const isIsoDate = (v: string | undefined | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(ms(v));
export const isWeekend = (d: string) => { const w = new Date(ms(d)).getUTCDay(); return w === 0 || w === 6; };
/** Alle Kalendertage von start bis end (einschließlich); end vor start → nur start */
export function daysOf(start: string, end?: string | null): string[] {
  if (!isIsoDate(start)) return [];
  const e = isIsoDate(end) && ms(end) >= ms(start) ? ms(end) : ms(start);
  const out: string[] = [];
  for (let t = ms(start); t <= e && out.length < 400; t += 86400000) out.push(iso(t));
  return out;
}
export const weekdaysOf = (start: string, end?: string | null) => daysOf(start, end).filter((d) => !isWeekend(d));
export const dayCount = (start: string, end?: string | null) => daysOf(start, end).length;

// ---- Einträge des Kalenders (geplant und echt) ----
export interface CalPerson { name: string; key: string; role: 'lead' | AuditTeamRole; counts: boolean }
export interface CalEntry {
  key: string; source: 'plan' | 'audit'; id: string; title: string; start: string; end: string;
  persons: CalPerson[]; /** nur Plan: nach Verschiebung */ moved: boolean; /** nur echtes Audit: Status */ status?: QAudit['status']; nr?: string;
}
const COUNTS: Record<'lead' | AuditTeamRole, boolean> = { lead: true, co_auditor: true, fachexperte: false, beobachter: false, betreuer: false };
export const roleCounts = (r: 'lead' | AuditTeamRole) => COUNTS[r];
export const calRoleLabel = (r: 'lead' | AuditTeamRole) => (r === 'lead' ? 'Leitung' : AUDIT_TEAM_ROLE_LABEL[r].split(' (')[0]);

const person = (name: string, role: 'lead' | AuditTeamRole): CalPerson | null => {
  const key = personKey(name);
  return key ? { name: name.trim(), key, role, counts: COUNTS[role] } : null;
};
const compact = (list: (CalPerson | null)[]) => {
  // eine Person je Eintrag: die zählende Rolle gewinnt (Leitung vor Co-Auditor vor den Hinweis-Rollen)
  const m = new Map<string, CalPerson>();
  for (const p of list) {
    if (!p) continue;
    const o = m.get(p.key);
    if (!o || (!o.counts && p.counts) || (o.role !== 'lead' && p.role === 'lead')) m.set(p.key, p);
  }
  return Array.from(m.values());
};

/** Geplante Einträge (nur „geplant“; verschobene bleiben drin) und echte Audits. Übernommene Pläne zählen als Audit, nicht doppelt. */
export function calEntries(plan: AuditPlanItem[] = [], audits: QAudit[] = []): CalEntry[] {
  const out: CalEntry[] = [];
  for (const p of plan) {
    if (p.status !== 'geplant') continue;
    out.push({
      key: `plan:${p.id}`, source: 'plan', id: p.id, title: p.title, start: p.start, end: p.end, moved: !!p.movedFrom,
      persons: compact([person(p.lead, 'lead'), ...p.members.filter((m) => !m.removed).map((m) => person(m.person, m.role))]),
    });
  }
  for (const a of audits) {
    out.push({
      key: `audit:${a.id}`, source: 'audit', id: a.id, title: a.title, start: a.date, end: a.endDate && a.endDate >= a.date ? a.endDate : a.date, moved: false, status: a.status, nr: a.nr,
      persons: compact([person(a.lead, 'lead'), ...(a.teamMembers ?? []).filter((m) => !m.removed).map((m) => person(m.person, m.role))]),
    });
  }
  return out.filter((e) => isIsoDate(e.start));
}

// ---- Belastung je Person und Monat ----
export interface DayConflict { date: string; entries: CalEntry[] }
export interface PersonLoad {
  key: string; name: string;
  /** Audit-Tage Mo–Fr je Monat (0–11), jeder Kalendertag einmal */
  months: number[]; levels: LoadLevel[];
  conflicts: DayConflict[]; weekendEntries: CalEntry[];
  /** Hinweis-Rollen (zählen nicht), je Monat die Zahl der Einträge */
  support: number[];
}

export function loadByPerson(entries: CalEntry[], year: number): PersonLoad[] {
  const people = new Map<string, PersonLoad>();
  const perDay = new Map<string, Map<string, CalEntry[]>>(); // person → Tag → Einträge (nur zählende Rollen)
  const get = (p: CalPerson) => {
    let l = people.get(p.key);
    if (!l) { l = { key: p.key, name: p.name, months: Array(12).fill(0), levels: Array(12).fill('ok'), conflicts: [], weekendEntries: [], support: Array(12).fill(0) }; people.set(p.key, l); }
    return l;
  };
  for (const e of entries) {
    const days = daysOf(e.start, e.end);
    for (const p of e.persons) {
      const l = get(p);
      if (!p.counts) {
        const seen = new Set<number>();
        days.filter((d) => d.startsWith(String(year))).forEach((d) => { const m = +d.slice(5, 7) - 1; if (!seen.has(m)) { seen.add(m); l.support[m] += 1; } });
        continue;
      }
      const map = perDay.get(p.key) ?? new Map<string, CalEntry[]>();
      perDay.set(p.key, map);
      for (const d of days) map.set(d, [...(map.get(d) ?? []), e]);
      if (days.some((d) => isWeekend(d) && d.startsWith(String(year))) && !l.weekendEntries.includes(e)) l.weekendEntries.push(e);
    }
  }
  for (const [key, map] of perDay) {
    const l = people.get(key)!;
    for (const [d, list] of Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b))) {
      if (!d.startsWith(String(year))) continue;
      const uniq = Array.from(new Set(list));
      if (uniq.length > 1) l.conflicts.push({ date: d, entries: uniq });
      if (!isWeekend(d)) l.months[+d.slice(5, 7) - 1] += 1; // ein Kalendertag zählt einmal, auch bei Überschneidung
    }
  }
  const res = Array.from(people.values());
  res.forEach((l) => { l.levels = l.months.map(loadLevel); });
  return res.sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/** Gesamte Audit-Tage (Mo–Fr) einer Person im Jahr */
export const yearDays = (l: PersonLoad) => l.months.reduce((s, n) => s + n, 0);
/** Zeitkonflikte als lesbare Zeile, höchstens 3 Tage genannt */
export function conflictLine(l: PersonLoad): string {
  if (!l.conflicts.length) return '';
  const first = l.conflicts.slice(0, 3).map((c) => `${c.date.slice(8)}.${c.date.slice(5, 7)}. (${c.entries.map((e) => e.title).join(' + ')})`).join('; ');
  return `${l.conflicts.length} Tag${l.conflicts.length === 1 ? '' : 'e'} doppelt belegt: ${first}${l.conflicts.length > 3 ? ' …' : ''}`;
}

/** Zeitkonflikt, wenn ein neuer oder verschobener Termin für diese Personen gelegt würde (vor dem Speichern anzeigen) */
export function clashFor(entries: CalEntry[], people: string[], start: string, end: string, ignoreKey?: string): { person: string; entry: CalEntry }[] {
  const days = new Set(weekdaysOf(start, end));
  const keys = new Set(people.map(personKey).filter(Boolean));
  const out: { person: string; entry: CalEntry }[] = [];
  for (const e of entries) {
    if (e.key === ignoreKey) continue;
    const mine = e.persons.filter((p) => p.counts && keys.has(p.key));
    if (!mine.length || !daysOf(e.start, e.end).some((d) => days.has(d))) continue;
    mine.forEach((p) => out.push({ person: p.name, entry: e }));
  }
  return out;
}

// ---- Planliste ----
export const planYears = (plan: AuditPlanItem[], today = new Date().getFullYear()) => Array.from(new Set([today, today + 1, ...plan.map((p) => p.planYear)])).sort();
export const openPlan = (plan: AuditPlanItem[] = []) => plan.filter((p) => p.status === 'geplant');
export const bySchedule = (a: { start: string; title: string }, b: { start: string; title: string }) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title, 'de');

/** Hinweis „verschoben“ aus movedFrom (kein Status) */
export const movedBadge = (p: Pick<AuditPlanItem, 'movedFrom' | 'moveCount'>) => (p.movedFrom ? `verschoben${p.moveCount > 1 ? ` (${p.moveCount}×)` : ''} – vorher ab ${p.movedFrom.slice(8)}.${p.movedFrom.slice(5, 7)}.${p.movedFrom.slice(0, 4)}` : '');
export const termText = (start: string, end: string) => {
  const f = (d: string) => `${d.slice(8)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
  return end && end !== start ? `${f(start)} – ${f(end)} (${dayCount(start, end)} Tage)` : f(start);
};

// ---- Regeln, wie am Server ----
export const validReason = (r: string | undefined | null) => (r ?? '').trim().length >= MIN_REASON;
export function termError(start: string, end: string): string | null {
  if (!isIsoDate(start)) return 'Beginn fehlt.';
  if (!isIsoDate(end)) return 'Ende fehlt.';
  if (end < start) return 'Das Ende liegt vor dem Beginn.';
  return null;
}
export function moveError(p: Pick<AuditPlanItem, 'status' | 'start' | 'end'>, start: string, end: string, reason: string): string | null {
  if (p.status !== 'geplant') return 'Nur ein offener Plan-Eintrag kann verschoben werden.';
  const e = termError(start, end);
  if (e) return e;
  if (start === p.start && end === p.end) return 'Der Termin ist unverändert.';
  if (!validReason(reason)) return `Verschieben: Begründung mit mindestens ${MIN_REASON} Zeichen nötig.`;
  return null;
}
export function cancelError(p: Pick<AuditPlanItem, 'status'>, reason: string): string | null {
  if (p.status !== 'geplant') return 'Nur ein offener Plan-Eintrag kann storniert werden.';
  if (!validReason(reason)) return `Stornieren: Begründung mit mindestens ${MIN_REASON} Zeichen nötig.`;
  return null;
}

/** Jahresübersicht je Monat: Anzahl geplanter/echter Audits, die in den Monat fallen */
export function monthCounts(entries: CalEntry[], year: number): { plan: number; audit: number }[] {
  const res = Array.from({ length: 12 }, () => ({ plan: 0, audit: 0 }));
  for (const e of entries) {
    const seen = new Set<number>();
    daysOf(e.start, e.end).filter((d) => d.startsWith(String(year))).forEach((d) => { const m = +d.slice(5, 7) - 1; if (!seen.has(m)) { seen.add(m); res[m][e.source] += 1; } });
  }
  return res;
}
