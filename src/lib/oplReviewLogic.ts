// Paket 2.5 – OPL-Besprechungsansicht (Jour-Fixe): reine Auswertung über die vorhandenen OPL-Daten, keine Speicherung.
// Die Regeln (Status, Fristen, Eskalation) liegen ausschließlich in sfmLogic.ts (Single Source of Truth) und werden hier
// über `ReviewPorts` hereingereicht – diese Datei kopiert keine Regel und bleibt dadurch ohne Store/Browser testbar.
// Bewusst getrennt von der Auditdichte (Paket 2.4b): Eskalationen fließen dort (noch) nicht ein; `escalatedOpenByArea`
// ist nur die vorbereitende Hilfsfunktion für eine spätere Entscheidung (siehe docs/QMS_AUSBAUPLAN.md).
import type { SfmMeeting, SfmPoint } from '../types.ts';

export const REVIEW_DAYS = [7, 14, 28] as const;
export type ReviewDays = (typeof REVIEW_DAYS)[number];
export const DEFAULT_REVIEW_DAYS: ReviewDays = 14;
export const ALL_AREAS = 'alle';

/** Regeln aus sfmLogic.ts, von der Oberfläche hereingereicht */
export interface ReviewPorts {
  /** `sfmStatus(p)` */
  status: (p: SfmPoint) => 'offen' | 'in_arbeit' | 'eskaliert' | 'erledigt';
  /** `sfmDue(p, measures)` – nur die benötigten Felder */
  due: (p: SfmPoint) => { late: boolean; sofortLate: boolean; langLate: boolean };
  /** `escalationReasons(p, alle Punkte, measures, defects)` */
  escalate: (p: SfmPoint) => string[];
}

// ---- Adresse (Zeitraum und Bereich bleiben in der URL, damit der Rückweg exakt zurückführt) ---------------------
export interface ReviewParams { days: ReviewDays; area: string }
const safeDecode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

export function parseReviewParams(daysRaw?: string, areaRaw?: string): ReviewParams {
  const n = Number(daysRaw);
  const days = (REVIEW_DAYS as readonly number[]).includes(n) ? (n as ReviewDays) : DEFAULT_REVIEW_DAYS;
  const area = areaRaw ? safeDecode(areaRaw).trim() : '';
  return { days, area: area && area !== ALL_AREAS ? area : ALL_AREAS };
}
const seg = (area: string) => encodeURIComponent(area && area !== ALL_AREAS ? area : ALL_AREAS);
export const reviewPath = (days: ReviewDays, area: string) => `/sfm/jourfixe/${days}/${seg(area)}`;
export const reviewPrintPath = (days: ReviewDays, area: string) => `/sfm/jourfixe/druck/${days}/${seg(area)}`;
/** Punkt öffnen und von dort wieder genau in dieselbe Besprechungsansicht zurückkehren */
export const pointPath = (id: string, days: ReviewDays, area: string) => `/sfm/${id}/jf/${days}/${seg(area)}`;

// ---- Datum -----------------------------------------------------------------------------------------------------
const day = (iso: string) => iso.slice(0, 10);
const ms = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
export const daysBetween = (from: string, to: string) => Math.round((ms(day(to)) - ms(day(from))) / 86400000);
export const periodStart = (today: string, days: number) => { const d = new Date(ms(today) - days * 86400000); return d.toISOString().slice(0, 10); };

// ---- Auswertung --------------------------------------------------------------------------------------------------
export type AmpelLevel = 'leer' | 'rot' | 'gelb' | 'gruen';
export type DecideKind = 'eskalation' | 'ueberfaellig' | 'ohne_massnahme';
export const DECIDE_LABEL: Record<DecideKind, string> = { eskalation: 'Eskalation empfohlen', ueberfaellig: 'Überfällig', ohne_massnahme: 'A-Punkt ohne Sofortmaßnahme' };
const KIND_RANK: Record<DecideKind, number> = { eskalation: 0, ueberfaellig: 1, ohne_massnahme: 2 };

export interface DecideItem { p: SfmPoint; kinds: DecideKind[]; reasons: string[]; age: number }
export interface AgingBucket { key: 'b7' | 'b14' | 'b28' | 'older'; label: string; points: SfmPoint[] }
export interface AreaRow { area: string; open: number; late: number; prioA: number; escalated: number }
export interface ReviewDecision { nr: string; pointId: string; title: string; decision: string; at: string }
export interface ReviewMeeting { m: SfmMeeting; decisions: ReviewDecision[] }
export interface Review {
  days: ReviewDays; area: string; from: string; today: string;
  scopedCount: number;
  ampel: { level: AmpelLevel; text: string; reasons: string[] };
  stats: { opened: number; closed: number; open: number; late: number };
  decide: DecideItem[];
  aging: AgingBucket[];
  byArea: AreaRow[];
  newPoints: SfmPoint[]; closedPoints: SfmPoint[];
  meetings: ReviewMeeting[];
  gaps: { noOwner: SfmPoint[]; noDue: SfmPoint[] };
}

export const AMPEL_TEXT: Record<AmpelLevel, string> = { leer: 'Noch keine Daten', rot: 'Handlungsbedarf', gelb: 'Zu besprechen', gruen: 'Im Rahmen' };

export interface ReviewInput { points: SfmPoint[]; meetings: SfmMeeting[]; today: string; days: ReviewDays; area: string; ports: ReviewPorts }

const inScope = (p: SfmPoint, area: string) => area === ALL_AREAS || p.area === area;
const byAgeDesc = (a: { age: number }, b: { age: number }) => b.age - a.age;

export function buildReview(i: ReviewInput): Review {
  const { today, days, ports } = i;
  const area = i.area || ALL_AREAS;
  const from = periodStart(today, days);
  const scoped = i.points.filter((p) => inScope(p, area));
  const open = scoped.filter((p) => !p.closedAt);
  const age = (p: SfmPoint) => Math.max(0, daysBetween(p.createdAt, today));

  // Zu entscheiden – Eskalationsregeln stammen aus sfmLogic (ports.escalate), hier wird nur gesammelt und sortiert
  const decide: DecideItem[] = [];
  for (const p of open) {
    const esc = ports.escalate(p);
    const due = ports.due(p);
    const kinds: DecideKind[] = [];
    const reasons = [...esc];
    if (esc.length) kinds.push('eskalation');
    if (due.late) {
      kinds.push('ueberfaellig');
      if (due.sofortLate) reasons.push('Sofortmaßnahme überfällig');
      if (due.langLate && !esc.length) reasons.push('Langfristmaßnahme überfällig');
    }
    if (p.prio === 'A' && ports.status(p) === 'offen') { kinds.push('ohne_massnahme'); reasons.push('Priorität A ohne Sofortmaßnahme'); }
    if (kinds.length) decide.push({ p, kinds, reasons, age: age(p) });
  }
  decide.sort((a, b) => KIND_RANK[a.kinds[0]] - KIND_RANK[b.kinds[0]] || a.p.prio.localeCompare(b.p.prio) || byAgeDesc(a, b) || a.p.nr.localeCompare(b.p.nr));

  const late = open.filter((p) => ports.due(p).late);
  const opened = scoped.filter((p) => day(p.createdAt) > from);
  const closed = scoped.filter((p) => p.closedAt && day(p.closedAt) > from);

  // Alter der offenen Punkte
  const bucket = (n: number): AgingBucket['key'] => (n <= 7 ? 'b7' : n <= 14 ? 'b14' : n <= 28 ? 'b28' : 'older');
  const aging: AgingBucket[] = [
    { key: 'b7', label: 'bis 7 Tage', points: [] }, { key: 'b14', label: '8–14 Tage', points: [] },
    { key: 'b28', label: '15–28 Tage', points: [] }, { key: 'older', label: 'älter als 28 Tage', points: [] },
  ];
  for (const p of open) aging.find((b) => b.key === bucket(age(p)))!.points.push(p);
  aging.forEach((b) => b.points.sort((a, c) => age(c) - age(a) || a.nr.localeCompare(c.nr)));

  const areas = Array.from(new Set(open.map((p) => p.area || '(ohne Bereich)')));
  const lateIds = new Set(late.map((p) => p.id));
  const byArea: AreaRow[] = areas.map((a) => {
    const rows = open.filter((p) => (p.area || '(ohne Bereich)') === a);
    return { area: a, open: rows.length, late: rows.filter((p) => lateIds.has(p.id)).length, prioA: rows.filter((p) => p.prio === 'A').length, escalated: rows.filter((p) => !!p.analysisId).length };
  }).sort((a, b) => b.late - a.late || b.open - a.open || a.area.localeCompare(b.area, 'de'));

  // Beschlüsse der (abgeschlossenen) Tagesmeetings im Zeitraum, bei Bereichsfilter nur Punkte dieses Bereichs
  const byId = new Map(i.points.map((p) => [p.id, p]));
  const meetings: ReviewMeeting[] = i.meetings
    .filter((m) => m.closedAt && day(m.closedAt) > from && day(m.closedAt) <= today)
    .sort((a, b) => (b.closedAt ?? '').localeCompare(a.closedAt ?? ''))
    .map((m) => ({
      m,
      decisions: m.discussed.filter((d) => area === ALL_AREAS || byId.get(d.pointId)?.area === area).map((d) => ({ nr: d.nr, pointId: d.pointId, title: d.title, decision: d.decision, at: d.at })),
    }));

  // Lücken im Altbestand: Sofortmaßnahme steht, aber Verantwortliche/Frist fehlen – sichtbar machen, nie ausblenden
  const gaps = {
    noOwner: open.filter((p) => p.sofort.trim() && !p.sofortOwner.trim()),
    noDue: open.filter((p) => p.sofort.trim() && !p.sofortDue),
  };

  // Kopf-Ampel: ohne Punkte neutral, nie grün
  const reasons: string[] = [];
  if (late.length) reasons.push(`${late.length} überfällig`);
  const esc = decide.filter((d) => d.kinds.includes('eskalation')).length;
  if (esc) reasons.push(`${esc} mit empfohlener Eskalation`);
  const noAct = decide.filter((d) => d.kinds.includes('ohne_massnahme')).length;
  if (noAct) reasons.push(`${noAct} A-Punkt${noAct === 1 ? '' : 'e'} ohne Sofortmaßnahme`);
  const level: AmpelLevel = scoped.length === 0 ? 'leer' : late.length ? 'rot' : decide.length ? 'gelb' : 'gruen';

  return {
    days, area, from, today, scopedCount: scoped.length,
    ampel: { level, text: AMPEL_TEXT[level], reasons: level === 'leer' ? [] : reasons },
    stats: { opened: opened.length, closed: closed.length, open: open.length, late: late.length },
    decide, aging, byArea,
    newPoints: opened.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    closedPoints: closed.sort((a, b) => (b.closedAt ?? '').localeCompare(a.closedAt ?? '')),
    meetings, gaps,
  };
}

/** Vorbereitende Hilfsfunktion (noch nicht angebunden): offene, in die Problemlösung eskalierte Punkte je Bereich.
 *  Gedacht für eine spätere, bewusste Entscheidung zur Auditdichte – Paket 2.4b nutzt sie bewusst nicht. */
export function escalatedOpenByArea(points: Pick<SfmPoint, 'area' | 'nr' | 'analysisId' | 'closedAt'>[]): { area: string; count: number; nrs: string[] }[] {
  const m = new Map<string, string[]>();
  for (const p of points) {
    if (p.closedAt || !p.analysisId) continue;
    const a = p.area || '(ohne Bereich)';
    m.set(a, [...(m.get(a) ?? []), p.nr]);
  }
  return Array.from(m, ([area, nrs]) => ({ area, count: nrs.length, nrs: nrs.sort() })).sort((a, b) => b.count - a.count || a.area.localeCompare(b.area, 'de'));
}
