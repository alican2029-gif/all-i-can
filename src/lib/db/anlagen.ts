// Bereich „anlagen“ (AP 1d, Schritt 4): Maschinen & Prüfmittel, Historie und Dokumente aus Supabase.
// Tabellen und RPCs aus supabase/migrations/*_assets.sql (+ *_fachdaten_cloud.sql), Mapper in ../assetDb.ts.
//   Lesen:     assets, asset_events, asset_documents (alle Mitglieder der Firma); Audit-Einträge aus audit_trail_v (entity_type 'asset').
//              Die Ampel rechnet die App wie bisher aus den Feldern (assetAmpel).
//   Schreiben: Anlegen, Ändern, Ausscheiden, Dokumente über asset_create / asset_update / asset_retire / asset_doc_add / asset_doc_retire
//              (Bearbeiter+); Defekt melden über asset_report_defect (auch Melder), Reparatur und Prüfung über asset_repaired /
//              asset_record_check. Das Foto per update auf assets (RLS). Jede RPC schreibt ihren Historien-Eintrag in derselben Transaktion.
// Nummer (AN-/PM-), Name der handelnden Person und den Audit-Eintrag (audit_log) setzt die Datenbank. Dateien bleiben bis 1j im
// Browser des erfassenden Geräts; in der Datenbank stehen Pfad „local/<id>“, Name, Größe und SHA-256.
import { rowToAssetVideo, type AssetVideoRow } from './videos';
import type { AppState, Asset, AssetDoc, AssetEvent, AssetEventKind, DokFile } from '../../types';
import { registerAnlagenWriter } from '../cloudWrite';
import type { AuditTrailRow } from '../masterDataDb';
import { getState } from '../store';
import {
  assetAuditEntry, assetPayload, docPayload, filePath, patchPayload, rowToAsset, rowToDoc, rowToEvent,
  type AssetDocumentRow, type AssetEventRow, type AssetPatch, type AssetRow,
} from '../assetDb';
import { backendOf, getActiveOrg, registerAdapter, runQueued } from './adapter';
import { sb } from './client';
import { pageAll } from './paging';
import { loadBulkAuditCloud } from './massenbearbeitung';

const byNewest = (a: { ts: string }, b: { ts: string }) => b.ts.localeCompare(a.ts);
const AREA = 'anlagen' as const;
/** So viele Protokolleinträge werden für die Anzeige geladen (neueste zuerst) */
const AUDIT_LIMIT = 800;

async function loadAnlagen(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [assets, events, docs, videos, audit] = await Promise.all([
    pageAll(() => c.from('assets').select('*').eq('org_id', orgId).order('created_at', { ascending: false })),
    c.from('asset_events').select('*').eq('org_id', orgId).order('at', { ascending: false }),
    c.from('asset_documents').select('*').eq('org_id', orgId).order('at', { ascending: false }),
    c.from('asset_videos').select('*').eq('org_id', orgId).order('at', { ascending: false }),
    c.from('audit_trail_v').select('source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash')
      .eq('org_id', orgId).eq('source', 'audit').eq('entity_type', 'asset').order('at', { ascending: false }).limit(AUDIT_LIMIT),
  ]);
  for (const r of [assets, events, docs, videos, audit]) if (r.error) throw r.error;
  const assetList = ((assets.data ?? []) as AssetRow[]).map(rowToAsset);
  const assetEvents = ((events.data ?? []) as AssetEventRow[]).map(rowToEvent);
  const assetDocs = ((docs.data ?? []) as AssetDocumentRow[]).map(rowToDoc);
  const amap = new Map(assetList.map((a) => [a.id, a]));
  const dmap = new Map(assetDocs.map((d) => [d.id, d]));
  const byAsset = new Map<string, AssetEvent[]>();
  for (const e of assetEvents) byAsset.set(e.assetId, [...(byAsset.get(e.assetId) ?? []), e]);   // je Asset neueste zuerst
  const look = {
    asset: (id: string) => amap.get(id),
    doc: (id: string) => dmap.get(id),
    // Historie und Audit-Eintrag entstehen in derselben Transaktion – 2 s Spielraum für die Uhrzeit
    event: (assetId: string, kind: AssetEventKind, until: string) => {
      const t = Date.parse(until) + 2000;
      return (byAsset.get(assetId) ?? []).find((e) => e.kind === kind && Date.parse(e.at) <= t);
    },
    workplace: (id: string) => (getState().workplaces ?? []).find((w) => w.id === id)?.name ?? id,
  };
  const entries = ((audit.data ?? []) as AuditTrailRow[]).map((r) => assetAuditEntry(r, look)).filter((e): e is NonNullable<typeof e> => !!e).reverse();
  return { assets: assetList, assetEvents, assetDocs, assetVideos: ((videos.data ?? []) as AssetVideoRow[]).map(rowToAssetVideo), serverAudit: { [AREA]: [...(await loadBulkAuditCloud(orgId, ['anlagen', 'pruefmittel'])), ...entries].sort(byNewest) } };
}

registerAdapter({ area: AREA, slices: ['assets', 'assetEvents', 'assetDocs', 'assetVideos', 'serverAudit'], load: loadAnlagen });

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
const rpc = async (fn: string, args: Record<string, unknown>) => { const { error } = await sb().rpc(fn, args); if (error) throw error; };

registerAnlagenWriter({
  active: () => backendOf(AREA) === 'supabase',

  create: (a: Asset) => runQueued(AREA, () => rpc('asset_create', { p_org: org(), p_asset: assetPayload(a) })),

  update: (id: string, patch: AssetPatch, text: string) => runQueued(AREA, () => rpc('asset_update', { p_asset: id, p_patch: patchPayload(patch), p_text: text })),

  setPhoto: (id: string, f: DokFile | null) => runQueued(AREA, async () => {
    changed(await sb().from('assets').update({ photo_path: f ? filePath(f) : null, photo_sha256: f?.sha256 ?? null }).eq('org_id', org()).eq('id', id).select('id'));
  }),

  reportDefect: (id: string, text: string, f: DokFile | null) =>
    runQueued(AREA, () => rpc('asset_report_defect', { p_asset: id, p_text: text.trim(), p_by: '', p_file_path: f ? filePath(f) : null, p_file_sha256: f?.sha256 ?? null })),

  repaired: (id: string, text: string) => runQueued(AREA, () => rpc('asset_repaired', { p_asset: id, p_text: text.trim(), p_by: '' })),

  recordCheck: (id: string, p: { date: string; result: 'io' | 'nio'; note: string; file: DokFile }) =>
    runQueued(AREA, () => rpc('asset_record_check', {
      p_asset: id, p_date: p.date, p_result: p.result, p_note: p.note.trim(), p_by: '', p_file_path: filePath(p.file), p_file_name: p.file.name, p_file_sha256: p.file.sha256,
    })),

  addDoc: (d: AssetDoc) => runQueued(AREA, () => rpc('asset_doc_add', { p_asset: d.assetId, p_doc: docPayload(d) })),

  retireDoc: (docId: string) => runQueued(AREA, () => rpc('asset_doc_retire', { p_doc: docId })),

  retire: (id: string, reason: string) => runQueued(AREA, () => rpc('asset_retire', { p_asset: id, p_reason: reason.trim() })),
});
