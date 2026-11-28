// Supabase-Typen für Shopfloor-OPL & Meetings (passend zu supabase/migrations/*_qualitaet.sql, Tabellen sfm_points / sfm_meetings)
// + Umwandlung Zeile ⇄ App.
// Schreiben: sfmStore ändert wie bisher die Bestände `sfmPoints` / `sfmMeetings`; im Supabase-Modus vergleicht store.commit vorher/nachher
// (diffShopfloor) und schreibt nur Feldänderungen. Nummer, Moderation, Schließen/Wiederöffnen, Besprechen und Meeting-Abschluss
// werden dabei NIE geschrieben – die setzt der Server bzw. laufen über die RPCs sfm_close / _reopen / sfm_discuss / sfm_meeting_close.
// Verweise auf Fehlermeldung, Analyse und Maßnahme sind Text (die Bereiche sind einzeln umschaltbar).
import { SFM_CAT_LABEL, type ArticleRef, type AuditEntry, type SfmCat, type SfmMeeting, type SfmPoint, type SfmPrio } from '../types';
import { auditRoleOf, type AuditTrailRow } from './masterDataDb';
import { clip } from './util';

export interface SfmPointRow {
  id: string; org_id: string; nr: string; raised_by: string; raised_by_user: string | null; area: string; cat: SfmCat; prio: SfmPrio;
  title: string; description: string; article: string; article_ref: ArticleRef | null; defect_id: string | null; analysis_id: string | null;
  sofort: string; sofort_owner: string; sofort_due: string | null; sofort_done: boolean;
  lang: string; lang_owner: string; lang_due: string | null; measure_id: string | null; lang_not_needed: string;
  closed_at: string | null; close_note: string; meetings: string[];
  created_at: string; created_by: string; updated_at: string; updated_by: string;
}
export interface SfmMeetingRow {
  id: string; org_id: string; nr: string; started_at: string; closed_at: string | null; moderator: string; teams: string[]; notes: string;
  discussed: SfmMeeting['discussed']; summary: SfmMeeting['summary']; hash: string | null;
  created_at: string; created_by: string; updated_at: string; updated_by: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (id: string) => UUID.test(id);
const s = (v: string | null | undefined) => v ?? '';

/** Felder, die die App direkt schreibt (App-Feld → Spalte). Nicht dabei: nr, closedAt, closeNote, meetings (Server/RPC). */
const POINT_COLS = {
  raisedBy: 'raised_by', area: 'area', cat: 'cat', prio: 'prio', title: 'title', description: 'description', article: 'article', articleRef: 'article_ref',
  defectId: 'defect_id', analysisId: 'analysis_id', sofort: 'sofort', sofortOwner: 'sofort_owner', sofortDue: 'sofort_due', sofortDone: 'sofort_done',
  lang: 'lang', langOwner: 'lang_owner', langDue: 'lang_due', measureId: 'measure_id', langNotNeeded: 'lang_not_needed',
} as const satisfies Partial<Record<keyof SfmPoint, keyof SfmPointRow>>;
const DATE_COLS = new Set(['sofort_due', 'lang_due']);
const toCol = (col: string, v: unknown): unknown => (DATE_COLS.has(col) ? (v ? v : null) : v === undefined ? null : v);

export const pointFromRow = (r: SfmPointRow): SfmPoint => ({
  id: r.id, nr: r.nr, createdAt: r.created_at, raisedBy: r.raised_by, area: r.area, cat: r.cat, prio: r.prio, title: r.title, description: r.description,
  article: r.article, ...(r.article_ref ? { articleRef: r.article_ref } : {}), defectId: r.defect_id, sofort: r.sofort, sofortOwner: r.sofort_owner,
  sofortDue: s(r.sofort_due), sofortDone: r.sofort_done, lang: r.lang, langOwner: r.lang_owner, langDue: s(r.lang_due), measureId: r.measure_id,
  langNotNeeded: r.lang_not_needed, analysisId: r.analysis_id, closedAt: r.closed_at, closeNote: r.close_note, meetings: r.meetings ?? [],
});

export const meetingFromRow = (r: SfmMeetingRow): SfmMeeting => ({
  id: r.id, nr: r.nr, startedAt: r.started_at, closedAt: r.closed_at, moderator: r.moderator, teams: r.teams ?? [], notes: r.notes,
  discussed: Array.isArray(r.discussed) ? r.discussed : [], summary: r.summary ?? null, hash: s(r.hash),
});

/** Neuer Punkt: Nummer vergibt der Server; Besprechung nur mit einem bereits gespeicherten Meeting */
export function pointToInsert(p: SfmPoint, orgId: string): Record<string, unknown> {
  const out: Record<string, unknown> = { id: p.id, org_id: orgId, nr: '', meetings: p.meetings.filter(isUuid) };
  for (const [k, col] of Object.entries(POINT_COLS)) out[col] = toCol(col, (p as unknown as Record<string, unknown>)[k]);
  return out;
}
export const meetingToInsert = (m: SfmMeeting, orgId: string) => ({ id: m.id, org_id: orgId, nr: '', teams: m.teams, notes: m.notes });

export type ShopfloorOp =
  | { kind: 'meeting_insert'; m: SfmMeeting }
  | { kind: 'meeting_update'; id: string; patch: Record<string, unknown> }
  | { kind: 'point_insert'; p: SfmPoint }
  | { kind: 'point_update'; id: string; patch: Record<string, unknown> };
export interface ShopfloorSlices { sfmPoints: SfmPoint[]; sfmMeetings: SfmMeeting[] }

/** Feldänderungen zwischen zwei Ständen – neue Meetings zuerst (ein im Meeting eingebrachter Punkt verweist darauf) */
export function diffShopfloor(prev: ShopfloorSlices, next: ShopfloorSlices): ShopfloorOp[] {
  const out: ShopfloorOp[] = [];
  if (prev.sfmMeetings !== next.sfmMeetings) {
    const old = new Map(prev.sfmMeetings.map((m) => [m.id, m]));
    for (const m of next.sfmMeetings) {
      if (!isUuid(m.id)) continue;
      const o = old.get(m.id);
      if (!o) { out.push({ kind: 'meeting_insert', m }); continue; }
      if (o === m || o.closedAt) continue;
      const patch: Record<string, unknown> = {};
      if (JSON.stringify(o.teams) !== JSON.stringify(m.teams)) patch.teams = m.teams;
      if (o.notes !== m.notes) patch.notes = m.notes;
      if (Object.keys(patch).length) out.push({ kind: 'meeting_update', id: m.id, patch });
    }
  }
  if (prev.sfmPoints !== next.sfmPoints) {
    const old = new Map(prev.sfmPoints.map((p) => [p.id, p]));
    for (const p of next.sfmPoints) {
      if (!isUuid(p.id)) continue;
      const o = old.get(p.id);
      if (!o) { out.push({ kind: 'point_insert', p }); continue; }
      if (o === p) continue;
      const patch: Record<string, unknown> = {};
      for (const [k, col] of Object.entries(POINT_COLS)) {
        const a = (o as unknown as Record<string, unknown>)[k], b = (p as unknown as Record<string, unknown>)[k];
        if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) patch[col] = toCol(col, b);
      }
      if (Object.keys(patch).length) out.push({ kind: 'point_update', id: p.id, patch });
    }
  }
  return out;
}

// ---------- Audit-Trail aus audit_log (AP 1e) ----------
// audit_row schreibt je Zeile (entity_type 'sfm' für Punkte und Meetings, changes {feld: {old, new}}). Für die Anzeige wird daraus
// ein Eintrag wie im lokalen Audit-Trail; ein Beschluss im Meeting erscheint beim besprochenen Punkt.
type Change = { old?: unknown; new?: unknown };
export interface SfmLookup {
  point(id: string): SfmPoint | undefined;
  meeting(id: string): SfmMeeting | undefined;
  defectNr(id: string): string;
  analysisNr(id: string): string;
}
const show = (v: unknown) => (v === true ? 'Ja' : v === false ? 'Nein' : v === null || v === undefined || v === '' ? '(leer)' : `„${clip(String(v), 48)}“`);
const POINT_LABEL: Record<string, string> = {
  title: 'Thema', description: 'Beschreibung', area: 'Bereich', cat: 'Kategorie', prio: 'Priorität', article: 'Artikel / Auftrag', raised_by: 'Eingebracht von',
  sofort: 'Sofortmaßnahme', sofort_owner: 'Sofort – Verantwortlich', sofort_due: 'Sofort – Frist', lang: 'Langfristmaßnahme', lang_owner: 'Langfrist – Verantwortlich',
  lang_due: 'Langfrist – Frist', lang_not_needed: 'Keine Langfristmaßnahme nötig, weil',
};
const fmt = (col: string, v: unknown) => (col === 'cat' ? SFM_CAT_LABEL[v as SfmCat] ?? v : v);
type Discussed = SfmMeeting['discussed'][number];

/** Ein Eintrag aus audit_trail_v (source 'audit', entity_type 'sfm') → Einträge für den Audit-Trail (leer = nicht anzeigen) */
export function sfmAuditEntries(r: AuditTrailRow, look: SfmLookup): AuditEntry[] {
  if (r.entity_type !== 'sfm') return [];
  const ch = (r.changes ?? {}) as unknown as Record<string, Change>;
  const nw = (k: string) => ch[k]?.new;
  const has = (k: string) => k in ch;
  const isNew = r.action === 'insert';
  const base = { id: `al-${r.id}`, ts: new Date(r.at).toISOString(), role: auditRoleOf(r.by_level), user: r.by_name, hash: r.hash, entityType: 'sfm' as const };
  const meeting = look.meeting(r.entity_id);
  const isMeeting = meeting ? true : has('moderator') || has('started_at') || has('discussed') || has('teams');
  if (isMeeting) {
    const ref = meeting?.nr || r.ref || 'Meeting';
    const one = (text: string): AuditEntry[] => [{ ...base, entityId: r.entity_id, ref, text }];
    if (isNew) return one(`Shopfloor-Meeting gestartet – Moderation ${String(nw('moderator') ?? '')}, Teams: ${((nw('teams') as string[] | undefined) ?? []).join(', ') || '–'}`);
    if (has('closed_at') && nw('closed_at')) {
      const sum = nw('summary') as SfmMeeting['summary'];
      const n = ((meeting?.discussed ?? []) as Discussed[]).length;
      return one(`Meeting abgeschlossen – ${n} Punkte besprochen, ${sum?.open ?? 0} offen, ${sum?.overdue ?? 0} überfällig · SHA-256 ${String(nw('hash') ?? '').slice(0, 16)}…`);
    }
    const out: AuditEntry[] = [];
    if (has('discussed')) {
      const before = new Map(((ch.discussed.old as Discussed[] | undefined) ?? []).map((d) => [d.pointId, d]));
      for (const d of (nw('discussed') as Discussed[] | undefined) ?? []) {
        const b = before.get(d.pointId);
        if (b && b.at === d.at && b.decision === d.decision) continue;
        out.push({ ...base, id: `${base.id}-${d.pointId}`, entityId: d.pointId, ref: look.point(d.pointId)?.nr || d.nr, text: `Im Meeting ${ref} besprochen: ${show(d.decision)}` });
      }
    }
    const lines: string[] = [];
    if (has('teams')) lines.push(`Teams: ${((ch.teams.old as string[] | undefined) ?? []).join(', ') || '–'} → ${((nw('teams') as string[] | undefined) ?? []).join(', ') || '–'}`);
    if (has('notes')) lines.push(`Notizen: ${show(nw('notes'))}`);
    if (lines.length) out.push({ ...base, entityId: r.entity_id, ref, text: lines.join(' · ') });
    return out;
  }
  const p = look.point(r.entity_id);
  const ref = p?.nr || r.ref || 'OPL-Punkt';
  const one = (text: string): AuditEntry[] => [{ ...base, entityId: r.entity_id, ref, text }];
  if (isNew) {
    const d = nw('defect_id') ? look.defectNr(String(nw('defect_id'))) : '';
    return one(`Punkt in OPL aufgenommen: ${show(nw('title'))} – ${String(nw('area') ?? '')}, ${SFM_CAT_LABEL[nw('cat') as SfmCat] ?? ''}, Prio ${String(nw('prio') ?? '')}`
      + `${d ? ` (aus Fehlermeldung ${d} übernommen)` : ''}${((nw('meetings') as string[] | undefined) ?? []).length ? ' – im Meeting eingebracht' : ''}`);
  }
  const lines: string[] = [];
  if (has('closed_at')) {
    if (nw('closed_at')) lines.push(`Punkt geschlossen – Wirksamkeit bestätigt${nw('close_note') ? `: ${show(nw('close_note'))}` : ''}`);
    else lines.push(`Wieder geöffnet – Grund: ${show(String(nw('close_note') ?? '').replace(/^Wieder geöffnet:\s*/, ''))}`);
  }
  if (has('analysis_id') && nw('analysis_id')) lines.push(`Eskaliert in die Ursachenanalyse ${look.analysisNr(String(nw('analysis_id'))) || ''} (5W & Ishikawa → 8D)`.replace('  ', ' '));
  else if (has('defect_id') && nw('defect_id')) lines.push(`Mit Fehlermeldung ${look.defectNr(String(nw('defect_id'))) || ''} verknüpft`.replace('  ', ' '));
  if (has('measure_id') && nw('measure_id')) lines.push('Langfristmaßnahme ins Maßnahmen-Cockpit übergeben');
  if (has('sofort_done')) lines.push(`Sofortmaßnahme ${nw('sofort_done') ? 'erledigt' : 'wieder offen'}: ${show(has('sofort') ? nw('sofort') : p?.sofort)}`);
  for (const col of Object.keys(POINT_LABEL)) {
    if (!has(col) || (col === 'lang_not_needed' && has('measure_id'))) continue;
    lines.push(`${POINT_LABEL[col]}: ${show(fmt(col, ch[col].old))} → ${show(fmt(col, ch[col].new))}`);
  }
  return lines.length ? one(lines.join(' · ')) : [];
}
