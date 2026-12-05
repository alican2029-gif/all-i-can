// Videos (AP 5k) mit Supabase: eigener privater Bucket „videos“ (Pfad <org>/<sha256>, nie änderbar/löschbar), Zuordnung „vid:<id>“ → Inhalt
// in video_objects über video_register (prüft das Objekt im Bucket, Dauer, Typ, Größe). Abruf über signierten Link (60 s).
// Videos an Anlagen: asset_videos über asset_video_add/_retire (Bereich „anlagen“, Historie und Audit-Trail schreibt die Datenbank).
// Der Bucket folgt dem Bereichs-Schalter „dateien“. Migration supabase/migrations/*_videos.sql.
import type { AssetVideo } from '../../types';
import { registerVideoCloud } from '../videoStore';
import { backendOf, getActiveOrg, runQueued } from './adapter';
import { sb } from './client';

const BUCKET = 'videos';
export interface AssetVideoRow {
  id: string; org_id: string; asset_id: string; title: string; video_key: string; sha256: string; duration_s: number | string; size: number; mime: string;
  at: string; by_name: string; active: boolean;
}
export const rowToAssetVideo = (r: AssetVideoRow): AssetVideo => ({
  id: r.id, assetId: r.asset_id, title: r.title, at: r.at, by: r.by_name, active: r.active,
  video: { key: r.video_key, sha256: r.sha256, name: r.title, type: r.mime, size: Number(r.size), durationS: Number(r.duration_s), title: r.title },
});
const org = () => { const o = getActiveOrg(); if (!o) throw new Error('Keine Firma angemeldet'); return o; };
const ok = (r: { error: unknown }) => { if (r.error) throw r.error; };

registerVideoCloud({
  active: () => backendOf('dateien') === 'supabase',
  async upload(v, blob) {
    const o = org();
    const up = await sb().storage.from(BUCKET).upload(`${o}/${v.sha256}`, blob, { contentType: v.type, upsert: false });
    if (up.error && !/exist|duplicate|409/i.test(`${up.error.message} ${(up.error as { statusCode?: string }).statusCode ?? ''}`)) throw up.error;
    ok(await sb().rpc('video_register', { p_org: o, p_key: v.key, p_sha256: v.sha256, p_size: v.size, p_mime: v.type, p_duration: v.durationS, p_title: v.title }));
  },
  async download(key) {
    const o = org();
    const { data, error } = await sb().from('video_objects').select('sha256').eq('org_id', o).eq('video_key', key).maybeSingle();
    if (error) throw error;
    if (!data?.sha256) return undefined;
    const s = await sb().storage.from(BUCKET).createSignedUrl(`${o}/${data.sha256}`, 60);
    if (s.error || !s.data?.signedUrl) throw s.error ?? new Error('Kein Link zum Video');
    const r = await fetch(s.data.signedUrl);
    if (!r.ok) throw new Error(`Video nicht abrufbar (${r.status})`);
    return r.blob();
  },
  assetsActive: () => backendOf('anlagen') === 'supabase',
  addToAsset: (assetId, key, title) => runQueued('anlagen', async () => { ok(await sb().rpc('asset_video_add', { p_asset: assetId, p_key: key, p_title: title })); }),
  retireAsset: (id) => runQueued('anlagen', async () => { ok(await sb().rpc('asset_video_retire', { p_id: id })); }),
});
