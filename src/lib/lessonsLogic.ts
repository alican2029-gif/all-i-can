// Lessons Learned beim FMEA-Abschluss (Paket 2.3): rein deterministisch aus den echten Daten der FMEA und ihrer Belege – ohne Store, React und KI.
//  a) größte echte Risikosenkungen (AP nach Umsetzung und Neubewertung gesunken, streng nach der Bewertungsregel des Dokuments)
//  b) häufigste Fehlerarten (Paket 2.1) und zentrale Ursachen/Quellen (8D, Fehler, Audit, n.i.O.-Maßprotokolle aus 2.2)
//  c) nachweislich wirksame Maßnahmen, die als Standard taugen (Wirksamkeit bestätigt oder Nachweis dokumentiert)
//  d) Restrisiken und offene Punkte; offene Prüflücken nur als Kennzahl mit Verweis auf die Lücken-Liste (Paket 2.2), nie dupliziert
// Wenig Daten ⇒ wenig Text: ohne abgeschlossene Maßnahmen oder Belege entstehen keine erfundenen Aussagen.
// Eingefroren wird beim Freigeben im Snapshot (Schlüssel `lessons`); frühere Revisionen werden nie nachträglich verändert.
import type { AppState, FmeaDoc, FmeaLessonItem, FmeaRow, FmeaRowSource, Measure } from '../types.ts';
import { AP_LABEL, AP_RANK, apOf, needsAction, ruleOfDoc, type AP, type RuleVersion } from './fmeaLogic.ts';
import { FAILURE_KINDS, parseFailureKind, sourceTypeLabel } from './fmeaSourceLogic.ts';
import { bridgeSummary, evidenceOfRow, fieldEvidence, type FieldEvidence } from './bridgeLogic.ts';

export const MAX_NOTES = 8;
export const NOTE_MAX_LEN = 240;
export const TOP_REDUCTIONS = 3;
export const TOP_STANDARDS = 4;

export const LESSON_GROUPS: readonly { key: FmeaLessonItem['group']; title: string; hint: string }[] = [
  { key: 'senkung', title: 'Größte Risikosenkungen', hint: 'Zeilen, deren Aufgabenpriorität nach umgesetzter Maßnahme und Neubewertung spürbar gesunken ist.' },
  { key: 'fehlerart', title: 'Häufige Fehlerarten und Ursachen', hint: 'Aus den Fehlerarten und Ursachenelementen dieser FMEA.' },
  { key: 'quelle', title: 'Belege aus dem Feld', hint: 'Verknüpfte Quellen (8D, Fehler, Audit, Maßprotokoll).' },
  { key: 'standard', title: 'Bewährt – als Standard geeignet', hint: 'Nur Maßnahmen mit bestätigter Wirksamkeit oder dokumentiertem Nachweis.' },
  { key: 'rest', title: 'Restrisiken und offene Punkte', hint: 'Was nach den Maßnahmen offen bleibt.' },
];

export interface LessonsInput {
  doc: Pick<FmeaDoc, 'nodes' | 'scope'>;
  rows: readonly FmeaRow[];
  sources?: readonly FmeaRowSource[];
  measures?: readonly Measure[];
  /** Zahl der offenen Prüflücken dieser FMEA (aus fmeaGaps der Brücke, Paket 2.2) – nur als Kennzahl */
  gapCount?: number;
  evidence?: readonly FieldEvidence[];
}
export interface LessonsStats { rows: number; closed: number; sources: number; proven: number; reduced: number }
export interface LessonsDerived { items: FmeaLessonItem[]; stats: LessonsStats; thin: boolean; thinText: string; gaps: number }

const quote = (s: string) => `„${s.trim().replace(/\s+/g, ' ')}“`;
const cut = (s: string, n = 90) => { const t = s.trim().replace(/\s+/g, ' '); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };
const deDate = (iso: string | null | undefined) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? ''); return m ? `${m[3]}.${m[2]}.${m[1]}` : ''; };
const nrCmp = (a: string, b: string) => a.localeCompare(b, 'de', { numeric: true });
const times = (n: number, word: string) => `${n} × ${word}`;
const rowsText = (nrs: string[], max = 4) => nrs.length > max ? `${nrs.slice(0, max).join(', ')} u. a.` : nrs.join(', ');

const rated = (r: FmeaRow, rule: RuleVersion) => ({ b: r.b, a: r.a, e: r.e, ruleVersion: rule });
const hasReeval = (r: FmeaRow) => !!(r.b2 && r.a2 && r.e2);
const afterOf = (r: FmeaRow, rule: RuleVersion) => (hasReeval(r) ? { b: r.b2 as number, a: r.a2 as number, e: r.e2 as number, ruleVersion: rule } : rated(r, rule));
const apNow = (x: { b: number; a: number; e: number; ruleVersion: RuleVersion }): AP => apOf(x.b, x.a, x.e, x.ruleVersion);
const closedRow = (r: FmeaRow) => r.actionStatus === 'abgeschlossen' && r.measure.trim().length > 0;

/** Bereinigte Praxishinweise des Teams: getrimmt, ohne Leere und Doppelte, begrenzt */
export function cleanNotes(notes: readonly string[] | undefined): string[] {
  const out: string[] = [];
  for (const n of notes ?? []) { const t = n.trim().replace(/\s+/g, ' ').slice(0, NOTE_MAX_LEN); if (t && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t); }
  return out.slice(0, MAX_NOTES);
}

export function deriveLessons(inp: LessonsInput): LessonsDerived {
  const rule = ruleOfDoc(inp.doc);
  const rows = [...inp.rows].sort((a, b) => nrCmp(a.nr, b.nr));
  const nodeName = (r: FmeaRow) => inp.doc.nodes.find((n) => n.id === r.nodeId)?.name?.trim() || r.step?.trim() || '';
  const stepsOf = (rs: FmeaRow[]) => [...new Set(rs.map(nodeName).filter(Boolean))];
  const rowIds = new Set(rows.map((r) => r.id));
  const srcAll = (inp.sources ?? []).filter((s) => rowIds.has(s.rowId));
  const items: FmeaLessonItem[] = [];
  const add = (it: FmeaLessonItem) => items.push(it);

  // a) größte echte Risikosenkungen --------------------------------------------------------------
  const cuts = rows.filter((r) => closedRow(r) && hasReeval(r)).map((r) => {
    const before = rated(r, rule); const after = afterOf(r, rule);
    const apB = apNow(before); const apA = apNow(after);
    const dropRank = AP_RANK[apB] - AP_RANK[apA];
    const dutyGone = needsAction(before) && !needsAction(after);
    return { r, apB, apA, dropRank, dutyGone, rpz: before.b * before.a * before.e - after.b * after.a * after.e };
  }).filter((x) => x.dropRank > 0 || x.dutyGone)
    .sort((x, y) => y.dropRank - x.dropRank || Number(y.dutyGone) - Number(x.dutyGone) || y.rpz - x.rpz || nrCmp(x.r.nr, y.r.nr));
  cuts.slice(0, TOP_REDUCTIONS).forEach((x) => {
    const change = x.apB !== x.apA ? `AP ${AP_LABEL[x.apB].toLowerCase()} → ${AP_LABEL[x.apA].toLowerCase()}` : 'Maßnahmenpflicht entfällt';
    add({ id: `senkung:${x.r.nr}`, group: 'senkung', rows: [x.r.nr], steps: stepsOf([x.r]),
      text: `${x.r.nr} (${nodeName(x.r) || 'ohne Strukturelement'}): ${quote(x.r.failureMode || x.r.cause || 'ohne Fehlerart')} – ${change} durch ${quote(cut(x.r.measure))}.` });
  });
  if (cuts.length > TOP_REDUCTIONS) add({ id: 'senkung:mehr', group: 'senkung', rows: cuts.slice(TOP_REDUCTIONS).map((x) => x.r.nr), steps: stepsOf(cuts.slice(TOP_REDUCTIONS).map((x) => x.r)), text: `Weitere ${cuts.length - TOP_REDUCTIONS} Zeilen spürbar gesenkt (${rowsText(cuts.slice(TOP_REDUCTIONS).map((x) => x.r.nr))}).` });

  // b) häufigste Fehlerarten, Ursachenelemente, Quellen -------------------------------------------
  const kindRows = rows.filter((r) => parseFailureKind(r.failureKind));
  if (kindRows.length >= 2) {
    const n = new Map<string, number>(); kindRows.forEach((r) => n.set(r.failureKind as string, (n.get(r.failureKind as string) ?? 0) + 1));
    const order = FAILURE_KINDS.filter((k) => n.has(k.value)).sort((a, b) => n.get(b.value)! - n.get(a.value)!);
    const top = order[0]; const rest = order.slice(1);
    add({ id: 'fehlerart:kinds', group: 'fehlerart', rows: kindRows.filter((r) => r.failureKind === top.value).map((r) => r.nr), steps: stepsOf(kindRows.filter((r) => r.failureKind === top.value)),
      text: `Häufigste Fehlerart: ${quote(top.label)} (${n.get(top.value)} von ${kindRows.length} Zeilen mit gewählter Fehlerart)${rest.length ? `; danach ${rest.map((k) => `${quote(k.short)} (${n.get(k.value)})`).join(', ')}` : ''}.` });
  }
  const elRows = rows.filter((r) => (r.causeElement ?? '').trim());
  if (elRows.length >= 3) {
    const n = new Map<string, number>(); elRows.forEach((r) => n.set(r.causeElement!.trim(), (n.get(r.causeElement!.trim()) ?? 0) + 1));
    const [name, count] = [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    if (count >= 2 && count / elRows.length >= 0.5) {
      const rs = elRows.filter((r) => r.causeElement!.trim() === name);
      add({ id: 'fehlerart:element', group: 'fehlerart', rows: rs.map((r) => r.nr), steps: stepsOf(rs), text: `Ursachen liegen überwiegend bei ${quote(name)} (${count} von ${elRows.length} Zeilen mit Ursachenelement).` });
    }
  }
  if (srcAll.length) {
    const active = srcAll.filter((s) => !s.removed);
    const byType = new Map<string, number>(); active.forEach((s) => byType.set(s.type, (byType.get(s.type) ?? 0) + 1));
    if (active.length) {
      const labels = [...new Set(active.map((s) => s.label.split(' · ')[0].trim()).filter(Boolean))].slice(0, 3);
      const srcRows = rows.filter((r) => active.some((s) => s.rowId === r.id));
      add({ id: 'quelle:felder', group: 'quelle', rows: srcRows.map((r) => r.nr), steps: stepsOf(srcRows),
        text: `${active.length === 1 ? '1 verknüpfte Quelle' : `${active.length} verknüpfte Quellen`} aus dem Feld: ${[...byType.entries()].map(([t, c]) => times(c, sourceTypeLabel(t as FmeaRowSource['type']))).join(', ')}${labels.length ? ` (z. B. ${labels.join(', ')})` : ''}, an ${srcRows.length} von ${rows.length} Zeilen.` });
    }
  }
  const ev = rows.flatMap((r) => evidenceOfRow(inp.evidence ?? [], r.id).map((e) => ({ r, e })));
  if (ev.length) {
    const byProto = new Map<string, { nr: string; rows: FmeaRow[]; nok: number }>();
    ev.forEach(({ r, e }) => { const g = byProto.get(e.protocolId) ?? { nr: e.protocolNr, rows: [], nok: e.nok }; g.rows.push(r); byProto.set(e.protocolId, g); });
    const list = [...byProto.values()].sort((a, b) => nrCmp(a.nr, b.nr));
    add({ id: 'quelle:nio', group: 'quelle', rows: [...new Set(list.flatMap((g) => g.rows.map((r) => r.nr)))].sort(nrCmp), steps: stepsOf(list.flatMap((g) => g.rows)),
      text: `n.i.O.-Befund im Maßprotokoll: ${list.slice(0, 3).map((g) => `${g.nr} (${g.nok} Zeile${g.nok === 1 ? '' : 'n'} n.i.O.; betrifft ${rowsText(g.rows.map((r) => r.nr), 3)})`).join('; ')}${list.length > 3 ? ' u. a.' : ''}.` });
  }

  // c) nachweislich wirksame Maßnahmen als Standard -----------------------------------------------
  const rowById = new Map(rows.map((r) => [r.id, r]));
  const standards: { key: string; text: string; row: FmeaRow }[] = [];
  const seenRow = new Set<string>(); const seenTitle = new Set<string>();
  for (const m of inp.measures ?? []) {
    const r = m.refType === 'fmea' ? rowById.get(m.refId) : undefined;
    if (!r || m.verifyResult !== 'wirksam' || m.title.trim().length < 5) continue;
    const key = m.title.trim().toLowerCase(); if (seenTitle.has(key)) continue;
    seenTitle.add(key); seenRow.add(r.id);
    const when = deDate(m.verifyAt) || deDate(m.verifyDue);
    const ap = hasReeval(r) ? ` (AP ${AP_LABEL[apNow(rated(r, rule))].toLowerCase()} → ${AP_LABEL[apNow(afterOf(r, rule))].toLowerCase()})` : '';
    standards.push({ key, row: r, text: `${quote(cut(m.title))} an ${r.nr}${ap} – Wirksamkeit ${when ? `am ${when} ` : ''}bestätigt.` });
  }
  for (const r of rows) {
    if (seenRow.has(r.id) || !closedRow(r) || !hasReeval(r) || !(r.evidence ?? '').trim()) continue;
    const apB = apNow(rated(r, rule)); const apA = apNow(afterOf(r, rule));
    if (AP_RANK[apB] <= AP_RANK[apA]) continue;
    const key = r.measure.trim().toLowerCase(); if (seenTitle.has(key)) continue;
    seenTitle.add(key);
    standards.push({ key, row: r, text: `${quote(cut(r.measure))} an ${r.nr} (AP ${AP_LABEL[apB].toLowerCase()} → ${AP_LABEL[apA].toLowerCase()}) – Nachweis: ${quote(cut(r.evidence!, 70))}.` });
  }
  standards.slice(0, TOP_STANDARDS).forEach((s, i) => add({ id: `standard:${i}:${s.row.nr}`, group: 'standard', rows: [s.row.nr], steps: stepsOf([s.row]), text: s.text }));
  const proven = standards.length;

  // d) Restrisiken und offene Punkte --------------------------------------------------------------
  const effective = rows.map((r) => ({ r, x: afterOf(r, rule) }));
  const high = effective.filter(({ x }) => apNow(x) === 'H').map(({ r }) => r);
  const duty = effective.filter(({ x }) => apNow(x) !== 'H' && needsAction(x)).map(({ r }) => r);
  if (high.length) {
    const worst = [...high].sort((a, b) => nrCmp(a.nr, b.nr));
    add({ id: 'rest:hoch', group: 'rest', rows: worst.map((r) => r.nr), steps: stepsOf(worst), text: `${high.length === 1 ? '1 Zeile bleibt' : `${high.length} Zeilen bleiben`} mit AP hoch (${rowsText(worst.map((r) => r.nr))}) – im Restrisiko begründen oder weitere Maßnahme planen.` });
  }
  if (duty.length) {
    const d = [...duty].sort((a, b) => nrCmp(a.nr, b.nr));
    add({ id: 'rest:pflicht', group: 'rest', rows: d.map((r) => r.nr), steps: stepsOf(d), text: `${duty.length === 1 ? '1 weitere Zeile unterliegt' : `${duty.length} weitere Zeilen unterliegen`} der Maßnahmenpflicht (${rule === 2 ? 'Auftreten ≥ 9' : 'Bedeutung oder Auftreten ≥ 9'}): ${rowsText(d.map((r) => r.nr))}.` });
  }
  const unproven = rows.filter((r) => closedRow(r) && !seenRow.has(r.id) && !standards.some((s) => s.row.id === r.id));
  if (unproven.length) add({ id: 'rest:ungeprueft', group: 'rest', rows: unproven.map((r) => r.nr), steps: stepsOf(unproven), text: `${unproven.length === 1 ? '1 umgesetzte Maßnahme ohne' : `${unproven.length} umgesetzte Maßnahmen ohne`} bestätigte Wirksamkeit (${rowsText(unproven.map((r) => r.nr))}) – nicht als Standard geführt.` });
  const openM = rows.filter((r) => r.measure.trim() && r.actionStatus !== 'abgeschlossen' && r.actionStatus !== 'verworfen');
  if (openM.length) add({ id: 'rest:offen', group: 'rest', rows: openM.map((r) => r.nr), steps: stepsOf(openM), text: `${openM.length === 1 ? '1 Maßnahme ist' : `${openM.length} Maßnahmen sind`} noch nicht abgeschlossen (${rowsText(openM.map((r) => r.nr))}).` });
  const gaps = Math.max(0, Math.floor(inp.gapCount ?? 0));
  if (gaps) add({ id: 'rest:luecken', group: 'rest', rows: [], steps: [], text: `${gaps === 1 ? '1 Risiko' : `${gaps} Risiken`} ohne Prüfabsicherung – siehe Lücken-Liste.` });

  const stats: LessonsStats = { rows: rows.length, closed: rows.filter(closedRow).length, sources: srcAll.filter((s) => !s.removed).length, proven, reduced: cuts.length };
  const thin = stats.rows === 0 || (stats.closed === 0 && stats.sources === 0);
  const thinText = stats.rows === 0 ? 'Die FMEA enthält noch keine Fehlerketten – es gibt nichts abzuleiten.'
    : stats.closed === 0 && stats.sources === 0 ? 'Noch keine abgeschlossene Maßnahme und keine verknüpfte Quelle. Festgehalten ist nur, was an Restrisiken offen ist.'
    : stats.closed === 0 ? 'Noch keine abgeschlossene Maßnahme – Risikosenkungen und Standards folgen, sobald Maßnahmen umgesetzt und neu bewertet sind.' : '';
  return { items, stats, thin, thinText, gaps };
}

/** Ableitung aus dem Gesamtzustand (Store oder Test): Lücken und n.i.O.-Belege nur als Kennzahl bzw. Beleg dieser FMEA */
export function lessonsOfState(s: Pick<AppState, 'fmeaDocs' | 'fmea' | 'measures' | 'dokumente' | 'protocols'> & { fmeaSources?: FmeaRowSource[] }, docId: string): LessonsDerived | null {
  const doc = s.fmeaDocs.find((d) => d.id === docId); if (!doc) return null;
  const rows = s.fmea.filter((r) => r.docId === docId);
  const ids = new Set(rows.map((r) => r.id));
  const sum = bridgeSummary(s, docId);
  const evidence = fieldEvidence(s.protocols, s.dokumente).filter((e) => ids.has(e.rowId));
  return deriveLessons({ doc, rows, sources: s.fmeaSources, measures: s.measures, gapCount: sum.gaps.length, evidence });
}

/** Der Stand im Entwurf weicht von der heutigen Ableitung ab (Daten haben sich nach dem letzten Aktualisieren geändert) */
export const lessonsStale = (stored: readonly FmeaLessonItem[] | undefined, live: readonly FmeaLessonItem[]): boolean => JSON.stringify(stored ?? []) !== JSON.stringify(live);

// ---- Einfrieren und Rückfluss -----------------------------------------------------------------
export interface FrozenLessons { docId: string; docNr: string; rev: number; ts: string; items: FmeaLessonItem[]; notes: string[]; gaps: number }

/** Inhalt für den Freigabe-Snapshot (Schlüssel `lessons`): immer der heutige Stand der Daten plus die Praxishinweise des Teams */
export function lessonsForSnapshot(doc: Pick<FmeaDoc, 'scope' | 'rev'>, live: LessonsDerived, ts: string) {
  return { ts, rev: doc.rev, items: live.items, notes: cleanNotes(doc.scope?.lessonsLearned?.notes), gaps: live.gaps };
}

/** Eingefrorene Lessons der jeweils letzten freigegebenen Revision; ältere Freigaben ohne Schlüssel liefern null (nichts wird nachträglich ergänzt) */
export function frozenLessonsOf(doc: Pick<FmeaDoc, 'id' | 'nr' | 'versions'>): FrozenLessons | null {
  const v = doc.versions?.[doc.versions.length - 1]; if (!v) return null;
  try {
    const l = (JSON.parse(v.snapshot) as { lessons?: { ts?: string; rev?: number; items?: FmeaLessonItem[]; notes?: string[]; gaps?: number } }).lessons;
    if (!l || !Array.isArray(l.items)) return null;
    return { docId: doc.id, docNr: doc.nr, rev: typeof l.rev === 'number' ? l.rev : v.rev, ts: l.ts ?? v.ts, items: l.items, notes: cleanNotes(l.notes), gaps: l.gaps ?? 0 };
  } catch { return null; }
}
export const frozenLessonsOfDocs = (docs: readonly Pick<FmeaDoc, 'id' | 'nr' | 'versions'>[]): FrozenLessons[] => docs.flatMap((d) => { const f = frozenLessonsOf(d); return f ? [f] : []; });

/** Anzeige-Zählung für die Kopfzeile */
export const lessonsCount = (items: readonly FmeaLessonItem[], notes: readonly string[]) => items.length + notes.length;
