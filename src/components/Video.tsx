// Video abspielen und anhängen (AP 5k). Der Clip wird aus dem Zwischenspeicher bzw. über einen signierten Link geladen und
// lokal abgespielt (kein Autoplay, mit Ton nur auf Antippen). Im Druck erscheint statt des Players ein Hinweis mit Titel und Länge.
import { useEffect, useState } from 'react';
import { LuFilm, LuVideo } from 'react-icons/lu';
import type { VideoRef } from '../types';
import { fmtDuration, VIDEO_GOOD_S } from '../lib/videoLogic';
import { getVideo } from '../lib/videoStore';
import { cx } from '../lib/util';

export function VideoClip({ video, size = 'md', className }: { video: VideoRef; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let u: string | null = null; let live = true;
    setUrl(null); setErr('');
    getVideo(video.key).then((b) => { if (!live) return; if (!b) { setErr('Video nicht verfügbar'); return; } u = URL.createObjectURL(b); setUrl(u); })
      .catch(() => { if (live) setErr('Video konnte nicht geladen werden'); });
    return () => { live = false; if (u) URL.revokeObjectURL(u); };
  }, [video.key]);
  const cap = `${video.title || 'Video'} · ${fmtDuration(video.durationS)}`;
  return (
    <figure className={cx('overflow-hidden rounded-xl border border-slate-300 bg-black', className)} data-testid="video-clip">
      <div className="no-print">
        {url ? <video src={url} controls playsInline preload="metadata" className={cx('w-full bg-black', size === 'lg' ? 'max-h-[55vh]' : size === 'sm' ? 'max-h-40' : 'max-h-72')} aria-label={cap} />
          : <div className={cx('flex items-center justify-center gap-2 text-sm text-slate-300', size === 'lg' ? 'h-56' : 'h-32')}><LuFilm aria-hidden />{err || 'Video wird geladen …'}</div>}
      </div>
      <figcaption className={cx('flex items-center gap-1.5 bg-slate-900 px-2.5 py-1 text-white', size === 'lg' ? 'text-base' : 'text-xs')}>
        <LuVideo aria-hidden /><span className="min-w-0 flex-1 truncate">{cap}</span>
        {video.durationS > VIDEO_GOOD_S && <span className="no-print rounded bg-amber-400 px-1.5 text-[10px] font-bold text-amber-950" title={`länger als ${VIDEO_GOOD_S} s`}>lang</span>}
        <span className="hidden print:inline">(Video in der App)</span>
      </figcaption>
    </figure>
  );
}

/** Knopf zum Aufnehmen/Hochladen eines Clips (Tablet: Kamera) */
export function VideoPick({ onPick, busy, label = 'Video anhängen', small }: { onPick: (f: File) => void; busy?: boolean; label?: string; small?: boolean }) {
  return (
    <label className={cx('inline-flex cursor-pointer items-center gap-1 rounded-full bg-white font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50', small ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-sm', busy && 'pointer-events-none opacity-60')}>
      <LuVideo aria-hidden />{busy ? 'Video wird gespeichert …' : label}
      <input type="file" accept="video/mp4,video/webm,video/quicktime,video/*" capture="environment" className="sr-only" disabled={busy}
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPick(f); }} data-testid="video-input" />
    </label>
  );
}
