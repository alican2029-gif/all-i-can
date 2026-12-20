// Bereich „fehler“ (AP 1e, Schritt 3): Fehlermeldungen (inkl. Fotos), Ursachenanalysen (5-Why/Ishikawa) und 8D-Reports aus Supabase.
// Tabellen und RPCs aus supabase/migrations/*_qualitaet.sql, Mapper in ../defectDb.ts.
//   Lesen:     defects (Melder nur eigene – RLS), aktive defect_photos, analyses, reports_8d (alle außer Meldern),
//              Fotos aus dem Datei-Speicher (AP 1k, über fileStore; Altbestand als data-URL wird im Hintergrund umgezogen: defect_photo_move),
//              Audit-Einträge aus audit_trail_v (entity_type 'defect', 'analysis', '8d').
//   Schreiben: Feldänderungen über sync() (store.commit vergleicht vorher/nachher, diffFehler); Abläufe über RPCs:
//              analysis_start, analysis_close_short / _reopen_short, defect_close_direct / defect_reopen, report_create, report_set_status.
// Setzt den Bereich „massnahmen“ auf Supabase voraus (backends.ts): der kurze Weg prüft am Server die Maßnahmen der Analyse.
import type { AppState, IshikawaCause, Report8D } from '../../types';
import { registerFehlerWriter } from '../cloudWrite';
import type { AuditTrailRow } from '../masterDataDb';
import { emptyIsNot, reportExtras } from '../migrate';
import {
  analysisFromRow, defectFromRow, defectToInsert, diffFehler, fehlerAuditEntry, reportFromRow, reportToRow,
  photoFileKey, type AnalysisRow, type DefectPhotoRow, type DefectRow, type Report8DRow,
} from '../defectDb';
import { dataUrlToBlob } from '../dataUrl';
import { getFile, putFile } from '../fileStore';
import { failedPhotos, photoFailText } from '../photoFailLogic';
import { stableId, uuid } from '../util';
import { backendOf, getActiveOrg, registerAdapter, runQueued } from './adapter';
import { pageAll } from './paging';
import { dbMessage, sb } from './client';
import { PartialSaveError } from './connLogic';

const AREA = 'fehler' as const;
/** So viele Protokolleinträge werden für die Anzeige geladen (neueste zuerst) */
const AUDIT_LIMIT = 1200;

/** Foto-IDs je Meldung und Bild (die App kennt nur die Bilder selbst) */
const photoIds = new Map<string, string>();
const photoKey = (defectId: string, url: string) => `${defectId}|${url.length}|${url.slice(-64)}`;
/** In der App entfernte Ishikawa-Ursachen je Analyse (am Server mit removed: true) */
const hiddenCauses = new Map<string, Record<string, IshikawaCause[]>>();

const reportBase = (): Report8D => ({
  id: '', nr: '', defectId: '', analysisId: '', createdAt: '', status: 'in_arbeit', d1Leader: '', d1Team: '', d1Partner: '', d2Problem: '', d3Containment: '',
  d3Customer: '', d4RootCause: '', d6Method: '', d6Result: '', d6Date: '', d7Text: '', d8Text: '', d8Date: '', approvedBy: null, approvedAt: null, ...reportExtras(), isNot: emptyIsNot(),
});

async function loadFehler(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [defects, photos, analyses, reports, audit] = await Promise.all([
    pageAll(() => c.from('defects').select('*').eq('org_id', orgId).order('created_at', { ascending: false })),
    c.from('defect_photos').select('id, defect_id, data_url, file_key, sha256, sort_order, created_at').eq('org_id', orgId).eq('active', true).order('sort_order').order('created_at'),
    pageAll(() => c.from('analyses').select('*').eq('org_id', orgId).order('created_at', { ascending: false })),
    pageAll(() => c.from('reports_8d').select('*').eq('org_id', orgId).order('created_at', { ascending: false })),
    c.from('audit_trail_v').select('source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash')
      .eq('org_id', orgId).eq('source', 'audit').in('entity_type', ['defect', 'analysis', '8d']).order('at', { ascending: false }).limit(AUDIT_LIMIT),
  ]);
  for (const r of [defects, photos, analyses, reports, audit]) if (r.error) throw r.error;
  photoIds.clear(); hiddenCauses.clear();
  const byDefect = new Map<string, string[]>();
  const rows = (photos.data ?? []) as Pick<DefectPhotoRow, 'id' | 'defect_id' | 'data_url' | 'file_key' | 'sha256'>[];
  const urls = await mapLimit(rows, 6, async (p) => (p.data_url ?? (p.file_key ? await photoUrl(p.file_key) : null)));
  rows.forEach((p, i) => {
    const url = urls[i];
    if (!url) return;   // Datei (noch) nicht abrufbar – Meldung bleibt ohne dieses Bild sichtbar
    byDefect.set(p.defect_id, [...(byDefect.get(p.defect_id) ?? []), url]);
    photoIds.set(photoKey(p.defect_id, url), p.id);
  });
  const legacy = rows.filter((p) => p.data_url && !p.file_key);
  if (legacy.length && filesOnServer()) void movePhotos(legacy as { id: string; data_url: string }[]);
  const defectList = ((defects.data ?? []) as DefectRow[]).map((d) => defectFromRow(d, byDefect.get(d.id) ?? []));
  const analysisList = ((analyses.data ?? []) as AnalysisRow[]).map((r) => { const { a, hidden } = analysisFromRow(r); if (Object.keys(hidden).length) hiddenCauses.set(a.id, hidden); return a; });
  const reportList = ((reports.data ?? []) as Report8DRow[]).map((r) => reportFromRow(r, reportBase()));
  const nr = <X extends { id: string; nr: string }>(l: X[]) => { const m = new Map(l.map((x) => [x.id, x.nr])); return (id: string) => m.get(id) ?? ''; };
  const look = { defectNr: nr(defectList), analysisNr: nr(analysisList), reportNr: nr(reportList) };
  const entries = ((audit.data ?? []) as AuditTrailRow[]).map((r) => fehlerAuditEntry(r, look)).filter((e): e is NonNullable<typeof e> => !!e).reverse();
  return { defects: defectList, analyses: analysisList, reports: reportList, serverAudit: { [AREA]: entries } };
}

registerAdapter({ area: AREA, slices: ['defects', 'analyses', 'reports', 'serverAudit'], load: loadFehler });

// ---------- Fotos im Datei-Speicher (AP 1k) ----------
/** Fotos liegen im Bucket, sobald der Bereich „dateien“ auf Supabase läuft; sonst wie bisher als data-URL in der Tabelle */
const filesOnServer = () => backendOf('dateien') === 'supabase';
const blobToDataUrl = (b: Blob): Promise<string> =>
  new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
async function photoUrl(key: string): Promise<string | null> {
  try { const b = await getFile(key); return b ? await blobToDataUrl(b) : null; } catch { return null; }
}
async function mapLimit<T, R>(items: T[], limit: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await f(items[i]); } }));
  return out;
}
/** Altbestand (Fotos aus 1e) einmalig in den Datei-Speicher: hochladen, Schlüssel eintragen, Server prüft die Prüfsumme */
let moving = false;
async function movePhotos(list: { id: string; data_url: string }[]): Promise<void> {
  if (moving) return;
  moving = true;
  try {
    for (const p of list) {
      const key = photoFileKey(p.id);
      try {
        await putFile(key, dataUrlToBlob(p.data_url));
        const { error } = await sb().rpc('defect_photo_move', { p_photo: p.id, p_key: key });
        if (error) throw error;
      } catch { /* nächster Start versucht es erneut – das Foto bleibt bis dahin in der Tabelle */ }
    }
  } finally { moving = false; }
}

// ---------- Schreiben ----------
const org = (): string => {
  const o = getActiveOrg();
  if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.');
  return o;
};
/** Update ohne Treffer: Supabase meldet bei fehlendem Recht (RLS) keinen Fehler, sondern ändert einfach nichts */
const changed = (r: { data: unknown[] | null; error: unknown }) => {
  if (r.error) throw r.error;
  if (!r.data?.length) throw new Error('Keine Berechtigung für diese Änderung (oder Eintrag nicht gefunden).');
};
const update = async (table: string, id: string, patch: Record<string, unknown>) => changed(await sb().from(table).update(patch).eq('org_id', org()).eq('id', id).select('id'));
const rpc = async (fn: string, args: Record<string, unknown>) => { const { error } = await sb().rpc(fn, args); if (error) throw error; };

/**
 * Ein Foto hochladen und eintragen. Gelingt das nicht, bleibt das Bild im Fehlerspeicher (failedPhotos) und der Grund wird
 * zurückgegeben – die Meldung selbst bleibt gespeichert, das Foto geht nicht still verloren.
 */
async function uploadPhoto(o: string, defectId: string, url: string, sort: number, id: string = uuid()): Promise<string | null> {
  try {
    let row: Record<string, unknown> = { id, org_id: o, defect_id: defectId, data_url: url, sort_order: sort };
    if (filesOnServer()) {
      const key = photoFileKey(id);
      await putFile(key, dataUrlToBlob(url));
      row = { id, org_id: o, defect_id: defectId, file_key: key, sort_order: sort };
    }
    const { error } = await sb().from('defect_photos').insert(row);
    // Wiederholtes Senden (feste ID): das Foto ist schon da – kein zweiter Eintrag, kein Fehler
    if (error && !isDuplicate(error, 'defect_photos_pkey')) throw error;
    photoIds.set(photoKey(defectId, url), id);
    failedPhotos.remove(defectId, url);
    return null;
  } catch (e) {
    const reason = dbMessage(e);
    failedPhotos.add(defectId, url, reason);
    return reason;
  }
}
/** Eintrag mit dieser ID gibt es schon (PostgreSQL 23505 auf dem Primärschlüssel) – beim erneuten Senden kein Fehler */
const isDuplicate = (e: unknown, constraint: string): boolean => {
  const x = e as { code?: string; message?: string } | null;
  return !!x && (x.code === '23505' || /duplicate key/i.test(x.message ?? '')) && (x.message ?? '').includes(constraint);
};
/** Nach dem Schreiben: Fehler melden, wenn Fotos nicht gespeichert wurden (Netzfehler behalten ihren Text für den Verbindungshinweis) */
function throwPhotoFailures(failures: string[]): void {
  if (!failures.length) return;
  const net = failures.find((f) => /Keine Verbindung/.test(f));
  if (net) throw new Error(net);
  throw new PartialSaveError(photoFailText(failures.length));
}

registerFehlerWriter({
  active: () => backendOf(AREA) === 'supabase',

  sync: (prev, next) => {
    const ops = diffFehler(prev, next, (id) => hiddenCauses.get(id) ?? {});
    if (!ops.length) return Promise.resolve();
    // Eine Kennung je Speichervorgang: Foto-IDs daraus ableiten, damit „Erneut senden“ dieselben IDs schreibt (keine Doppelten)
    const attempt = uuid();
    const label = ops.some((x) => x.kind === 'defect_insert') ? 'Neue Fehlermeldung' : 'Änderung an Fehlermeldung/Analyse/8D';
    return runQueued(AREA, async () => {
      const o = org();
      const failures: string[] = [];
      for (const op of ops) {
        // Neue Meldung: feste ID – kam der erste Versuch beim Server an, aber die Antwort nicht zurück, ist der zweite ein No-op
        if (op.kind === 'defect_insert') { const { error } = await sb().from('defects').insert(defectToInsert(op.d, o)); if (error && !isDuplicate(error, 'defects_pkey')) throw error; }
        else if (op.kind === 'defect_update') await update('defects', op.id, op.patch);
        else if (op.kind === 'analysis_update') await update('analyses', op.id, op.patch);
        else if (op.kind === 'report_update') await update('reports_8d', op.id, op.patch);
        else {
          for (const [i, url] of op.added.entries()) {
            const sort = Math.max(0, op.all.indexOf(url));
            const reason = await uploadPhoto(o, op.defectId, url, sort, stableId(`${attempt}|${op.defectId}|${i}`));
            if (reason) failures.push(reason);
          }
          for (const url of op.removed) {
            const id = photoIds.get(photoKey(op.defectId, url));
            if (id) await update('defect_photos', id, { active: false });
          }
        }
      }
      throwPhotoFailures(failures);
    }, { resendable: true, label });
  },

  retryPhotos: (defectId) => runQueued(AREA, async () => {
    const o = org();
    const list = failedPhotos.list(defectId).map((p) => p.url);
    if (!list.length) return;
    const { count } = await sb().from('defect_photos').select('id', { count: 'exact', head: true }).eq('org_id', o).eq('defect_id', defectId).eq('active', true);
    const failures: string[] = [];
    for (const [i, url] of list.entries()) { const reason = await uploadPhoto(o, defectId, url, (count ?? 0) + i); if (reason) failures.push(reason); }
    throwPhotoFailures(failures);
  }),

  startAnalysis: (defectId, analysisId) => runQueued(AREA, () => rpc('analysis_start', { p_defect: defectId, p_id: analysisId })),
  closeShort: (analysisId, reason) => runQueued(AREA, () => (reason.trim() ? rpc('analysis_close_short', { p_analysis: analysisId, p_reason: reason.trim() }) : rpc('analysis_close_short', { p_analysis: analysisId }))),
  reopenShort: (analysisId, reason) => runQueued(AREA, () => rpc('analysis_reopen_short', { p_analysis: analysisId, p_reason: reason.trim() })),
  decideReview: (defectId, action, reason) => runQueued(AREA, () => rpc('defect_review_decide', { p_defect: defectId, p_action: action, p_reason: reason.trim() })),
  closeDirect: (defectId, action, reason) => runQueued(AREA, () => rpc('defect_close_direct', { p_defect: defectId, p_action: action, p_reason: reason.trim() })),
  setDirection: (defectId, direction, reason) => runQueued(AREA, () => rpc('defect_set_direction', { p_defect: defectId, p_direction: direction, p_reason: reason.trim() })),
  setDirectionBulk: (ids, direction, reason) => runQueued(AREA, () => rpc('defect_set_direction_bulk', { p_ids: ids, p_direction: direction, p_reason: reason.trim() })),
  reopenDefect: (defectId, reason) => runQueued(AREA, () => rpc('defect_reopen', { p_defect: defectId, p_reason: reason.trim() })),
  createReport: (analysisId, r) => runQueued(AREA, () => rpc('report_create', { p_analysis: analysisId, p_report: reportToRow(r) })),
  setReportStatus: (id, to, note) => runQueued(AREA, () => rpc('report_set_status', { p_report: id, p_to: to, p_note: note.trim() })),
});
