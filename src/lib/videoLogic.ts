// Videos an Anleitungsschritten und Anlagen (AP 5k) – reine Logik ohne Store, auch unter `node --test`.
// Gleiche Grenzen wie die Datenbank (supabase/migrations/*_videos.sql: video_register, dok_guide_video_error).
import type { VideoRef } from '../types.ts';

export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'] as const;
export const VIDEO_MAX_BYTES = 50 * 1048576;
/** Richtwert: kurze Clips bis 60 s; was darüber liegt, wird angezeigt, aber angemahnt */
export const VIDEO_GOOD_S = 60;
/** Harte Grenze (Server) */
export const VIDEO_MAX_S = 90;
export const VIDEO_TITLE_MAX = 80;
const SHA = /^[0-9a-f]{64}$/;
const KEY = /^vid:[A-Za-z0-9_.-]{1,100}$/;

/** Dateityp aus Typ oder Endung (iPhone liefert .mov als video/quicktime, manche Browser ohne Typ) */
export function videoType(type: string, name: string): string {
  if ((VIDEO_TYPES as readonly string[]).includes(type)) return type;
  const ext = name.toLowerCase().split('.').pop();
  return ext === 'mp4' || ext === 'm4v' ? 'video/mp4' : ext === 'webm' ? 'video/webm' : ext === 'mov' ? 'video/quicktime' : type;
}
/** Fehler vor dem Hochladen (null = in Ordnung) */
export function videoFileError(p: { type: string; size: number; durationS: number | null }): string | null {
  if (!(VIDEO_TYPES as readonly string[]).includes(p.type)) return 'Bitte ein Video als MP4, WebM oder MOV wählen.';
  if (p.size > VIDEO_MAX_BYTES) return `Das Video hat ${fmtMB(p.size)} – höchstens 50 MB. Bitte kürzen oder in geringerer Auflösung aufnehmen.`;
  if (p.durationS === null || !Number.isFinite(p.durationS) || p.durationS <= 0) return 'Die Länge des Videos lässt sich nicht lesen – bitte als MP4 speichern.';
  if (p.durationS > VIDEO_MAX_S) return `Das Video dauert ${fmtDuration(p.durationS)} – höchstens ${VIDEO_MAX_S} s (Richtwert ${VIDEO_GOOD_S} s). Bitte auf das Wesentliche kürzen.`;
  return null;
}
/** Hinweis ohne Sperre */
export const videoHint = (durationS: number) => (durationS > VIDEO_GOOD_S ? `${fmtDuration(durationS)} – länger als der Richtwert von ${VIDEO_GOOD_S} s. Kurze Clips schaut man sich am Arbeitsplatz eher an.` : '');
/** Prüfung eines gespeicherten Verweises (wie dok_guide_video_error) */
export function videoRefError(v: VideoRef | null | undefined): string | null {
  if (!v) return null;
  if (!SHA.test(v.sha256) || !KEY.test(v.key)) return 'Video ohne Prüfsumme';
  if (!(v.durationS > 0 && v.durationS <= VIDEO_MAX_S)) return `Video höchstens ${VIDEO_MAX_S} Sekunden`;
  if ((v.title ?? '').length > VIDEO_TITLE_MAX) return `Videotitel höchstens ${VIDEO_TITLE_MAX} Zeichen`;
  return null;
}
export const roundDuration = (s: number) => Math.round(s * 10) / 10;
export const fmtDuration = (s: number) => { const t = Math.round(s); return t >= 60 ? `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')} min` : `${t} s`; };
export const fmtMB = (b: number) => `${(b / 1048576).toLocaleString('de-AT', { maximumFractionDigits: 1 })} MB`;
