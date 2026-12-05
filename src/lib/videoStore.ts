// Videos an Anleitungsschritten und Anlagen (AP 5k). Speicher: im Prototyp der Zwischenspeicher des Browsers (IndexedDB, Schlüssel „vid:<id>“);
// mit Supabase (Bereich „dateien“) der eigene private Bucket „videos“ (Pfad <org>/<sha256>) plus Eintrag per video_register – siehe
// src/lib/db/videos.ts. Ins Siegel einer Bildanleitung kommt nur die Prüfsumme (guideHashPart), nie die Datei. Nichts wird gelöscht:
// ein Video an einer Anlage wird ungültig gesetzt, ein Schritt-Video im Entwurf nur vom Schritt gelöst (die Datei bleibt erhalten).
import type { AppState, AssetVideo, VideoRef } from '../types';
import { roundDuration, videoFileError, videoType, VIDEO_TITLE_MAX, fmtDuration } from './videoLogic';
import { cacheGet, cachePut } from './fileStore';
import { actD, fileSha256 } from './dokStore';
import { commit, getState } from './store';
import { me } from './pruefStore';
import { permsFor } from './perm';
import { toast } from './toast';
import { uid, uuid } from './util';

export interface VideoCloud {
  /** Bucket „videos“ aktiv (Bereich „dateien“ auf Supabase) */
  active(): boolean;
  upload(v: VideoRef, blob: Blob): Promise<void>;
  download(key: string): Promise<Blob | undefined>;
  /** Anlagen auf Supabase (Bereich „anlagen“) */
  assetsActive(): boolean;
  addToAsset(assetId: string, key: string, title: string): Promise<void>;
  retireAsset(id: string): Promise<void>;
}
let cloud: VideoCloud | null = null;
export const registerVideoCloud = (c: VideoCloud) => { cloud = c; };
const perm = () => { const s = getState(); return permsFor(s.role, s.userLevel); };
const now = () => new Date().toISOString();

/** Länge eines Videos aus dem Browser (null = nicht lesbar) */
export function readDuration(file: Blob): Promise<number | null> {
  return new Promise((res) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    const done = (d: number | null) => { URL.revokeObjectURL(url); v.removeAttribute('src'); res(d); };
    const t = window.setTimeout(() => done(null), 15_000);
    v.preload = 'metadata'; v.muted = true;
    v.onloadedmetadata = () => {
      // manche Aufnahmen melden Infinity, bis einmal ans Ende gesprungen wurde
      if (Number.isFinite(v.duration)) { window.clearTimeout(t); done(v.duration); return; }
      v.ontimeupdate = () => { v.ontimeupdate = null; window.clearTimeout(t); done(Number.isFinite(v.duration) ? v.duration : null); };
      v.currentTime = 1e7;
    };
    v.onerror = () => { window.clearTimeout(t); done(null); };
    v.src = url;
  });
}

/** Video prüfen, Prüfsumme bilden und speichern (Bucket bzw. Browser). Liefert den Verweis oder null (Hinweis wurde angezeigt). */
export async function saveVideo(file: File, title: string): Promise<VideoRef | null> {
  if (!perm().editDok) { toast('Videos hängen Bearbeiter und QM-Leitung an.', 'warn'); return null; }
  const type = videoType(file.type, file.name);
  const durationS = await readDuration(file);
  const e = videoFileError({ type, size: file.size, durationS });
  if (e) { toast(e, 'warn'); return null; }
  const blob = file.type === type ? file : new Blob([file], { type });
  const v: VideoRef = { key: `vid:${uuid()}`, sha256: await fileSha256(blob), name: file.name.slice(0, 120), type, size: file.size,
    durationS: roundDuration(durationS!), title: (title.trim() || file.name.replace(/\.[^.]+$/, '')).slice(0, VIDEO_TITLE_MAX) };
  try {
    await cachePut(v.key, blob);
    const c = cloud?.active() ? cloud : null;
    if (c) await c.upload(v, blob);
    return v;
  } catch (x) {
    toast(`Das Video konnte nicht gespeichert werden: ${(x as Error).message || 'Browser-Speicher voll oder keine Verbindung'}`, 'err');
    return null;
  }
}

/** Video abrufen: Zwischenspeicher dieses Geräts, sonst signierter Link aus dem Bucket (danach zwischengespeichert – läuft dann auch offline) */
export async function getVideo(key: string): Promise<Blob | undefined> {
  const local = await cacheGet(key);
  if (local) return local;
  const c = cloud?.active() ? cloud : null;
  if (!c) return undefined;
  const b = await c.download(key);
  if (b) void cachePut(key, b).catch(() => undefined);
  return b;
}

const label = (v: VideoRef) => `„${v.title}“ (${fmtDuration(v.durationS)}, ${(v.size / 1048576).toFixed(1)} MB, SHA-256 ${v.sha256.slice(0, 16)}…)`;
export const assetVideosOf = (s: Pick<AppState, 'assetVideos'>, assetId: string) => (s.assetVideos ?? []).filter((x) => x.assetId === assetId);

export const actV = {
  /** Video an einen Schritt der Bildanleitung (nur Entwurf) */
  async attachToStep(docId: string, stepId: string, file: File): Promise<boolean> {
    const d = getState().dokumente.find((x) => x.id === docId);
    const o = d?.revisions.find((r) => r.status === 'entwurf');
    const st = o?.guide?.steps.find((x) => x.id === stepId);
    if (!d || !o || !st) { toast('Videos lassen sich nur im Entwurf anhängen.', 'warn'); return false; }
    const v = await saveVideo(file, st.title);
    if (!v) return false;
    const i = o.guide!.steps.findIndex((x) => x.id === stepId);
    actD.updateGuide(docId, (g) => ({ ...g, steps: g.steps.map((x) => (x.id === stepId ? { ...x, video: v } : x)) }), `Schritt ${i + 1} · Video ${st.video ? 'ersetzt' : 'angehängt'}: ${label(v)}`);
    return true;
  },
  /** Video vom Schritt lösen (nur Entwurf; die Datei bleibt im Speicher – frühere Fassungen verweisen ggf. darauf) */
  detachFromStep(docId: string, stepId: string) {
    const d = getState().dokumente.find((x) => x.id === docId);
    const o = d?.revisions.find((r) => r.status === 'entwurf');
    const i = o?.guide?.steps.findIndex((x) => x.id === stepId) ?? -1;
    const st = i >= 0 ? o!.guide!.steps[i] : undefined;
    if (!st?.video) return;
    actD.updateGuide(docId, (g) => ({ ...g, steps: g.steps.map((x) => (x.id === stepId ? { ...x, video: null } : x)) }), `Schritt ${i + 1} · Video entfernt: „${st.video.title}“`);
  },
  /** Video an eine Anlage bzw. ein Prüfmittel */
  async addToAsset(assetId: string, file: File, title: string): Promise<boolean> {
    const a = (getState().assets ?? []).find((x) => x.id === assetId);
    if (!a || !a.active || !perm().editDok) return false;
    if (assetVideosOf(getState(), assetId).filter((x) => x.active).length >= 10) { toast('Höchstens 10 Videos je Anlage.', 'warn'); return false; }
    const v = await saveVideo(file, title);
    if (!v) return false;
    const row: AssetVideo = { id: uuid(), assetId, title: v.title, video: v, at: now(), by: me(), active: true };
    const text = `Video hinzugefügt: ${v.title} (${v.durationS} s)`;
    const ev = { id: uid(), assetId, at: now(), by: me(), kind: 'dokument' as const, text };
    const c = cloud?.assetsActive() ? cloud : null;
    if (c) {
      try { await c.addToAsset(assetId, v.key, v.title); } catch { return false; }
      return true;
    }
    commit((s) => ({ ...s, assetVideos: [row, ...(s.assetVideos ?? [])], assetEvents: [ev, ...(s.assetEvents ?? [])] }),
      { entityType: 'asset', entityId: a.id, ref: a.nr, text: `${text} · ${label(v)}` });
    return true;
  },
  /** Ungültig setzen statt löschen – bleibt im Archiv abspielbar */
  async retireAssetVideo(id: string): Promise<boolean> {
    const r = (getState().assetVideos ?? []).find((x) => x.id === id);
    const a = r && (getState().assets ?? []).find((x) => x.id === r.assetId);
    if (!r || !a || !r.active || !perm().editDok) return false;
    const c = cloud?.assetsActive() ? cloud : null;
    if (c) { try { await c.retireAsset(id); } catch { return false; } return true; }
    const text = `Video ungültig gesetzt: ${r.title}`;
    commit((s) => ({ ...s, assetVideos: (s.assetVideos ?? []).map((x) => (x.id === id ? { ...x, active: false } : x)),
      assetEvents: [{ id: uid(), assetId: a.id, at: now(), by: me(), kind: 'dokument' as const, text }, ...(s.assetEvents ?? [])] }),
      { entityType: 'asset', entityId: a.id, ref: a.nr, text });
    return true;
  },
};
