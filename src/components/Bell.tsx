// Benachrichtigungs-Glocke (AP 5j) in der Kopfleiste: eigene Benachrichtigungen, ungelesene zuerst, Tipp springt zum Anlass.
// Alle 60 s (und beim Öffnen) werden fällige Erinnerungen angelegt – lokal im Browser, mit Supabase am Server.
import { useEffect, useRef, useState } from 'react';
import { LuBell, LuBellRing, LuCheck, LuCheckCheck, LuMail } from 'react-icons/lu';
import { useCurrentUser } from '../lib/auth';
import { bellList, unreadCount } from '../lib/notifyLogic';
import { actN } from '../lib/notifyStore';
import { go } from '../lib/router';
import { useStore } from '../lib/store';
import { cx, fmtDateTime } from '../lib/util';
import type { AppNotification } from '../types';

const MAIL_HINT: Record<AppNotification['mailStatus'], string> = { aus: '', offen: 'Mail folgt', gesendet: 'auch per Mail', fehler: 'Mail fehlgeschlagen', entfallen: '' };

/** Erinnerungen prüfen: beim Start und alle 60 s, solange die Seite sichtbar ist (nicht am Tablet) */
export function useBellPoll(uid: string | undefined, tablet: boolean) {
  useEffect(() => {
    if (!uid || tablet) return;
    void actN.check();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') void actN.check(); }, 60_000);
    return () => window.clearInterval(t);
  }, [uid, tablet]);
}

/** Liste der Benachrichtigungen (Glocken-Popover und Glas-Sidebar) */
export function BellList({ list, onPick, maxH = 'max-h-[60vh]' }: { list: AppNotification[]; onPick: (x: AppNotification) => void; maxH?: string }) {
  const pick = onPick;
  return (
    <>
          {list.length === 0 ? <p className="px-2 py-6 text-center text-sm text-slate-500">Keine Benachrichtigungen.</p> : (
            <ul className={`${maxH} space-y-1 overflow-y-auto`} data-testid="bell-list">
              {list.map((x) => (
                <li key={x.id}>
                  <button type="button" onClick={() => pick(x)} className={cx('w-full rounded-xl px-3 py-2 text-left hover:bg-slate-50', !x.readAt && !x.resolvedAt ? 'bg-amber-50' : '', x.resolvedAt && 'opacity-60')}>
                    <span className="flex items-start gap-2">
                      {!x.readAt && !x.resolvedAt ? <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-red-500" aria-label="neu" /> : <span className="mt-1.5 h-2 w-2 shrink-0" />}
                      <span className="min-w-0 flex-1">
                        <span className={cx('block text-[13px] leading-snug text-slate-900', !x.readAt && 'font-semibold')}>{x.title}</span>
                        {x.body && <span className="block text-xs leading-snug text-slate-600">{x.body}</span>}
                        <span className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                          {fmtDateTime(x.createdAt)}
                          {x.resolvedAt && <span className="inline-flex items-center gap-0.5 font-semibold text-emerald-700"><LuCheck /> erledigt</span>}
                          {MAIL_HINT[x.mailStatus] && <span className="inline-flex items-center gap-0.5"><LuMail /> {MAIL_HINT[x.mailStatus]}</span>}
                        </span>
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
    </>
  );
}

export function Bell() {
  const u = useCurrentUser();
  const all = useStore((s) => s.notifications) ?? [];
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const tablet = u?.kind === 'device';
  useBellPoll(u?.id, tablet);
  useEffect(() => { const f = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); }; document.addEventListener('mousedown', f); return () => document.removeEventListener('mousedown', f); }, []);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && open) { setOpen(false); ref.current?.querySelector('button')?.focus(); } }; document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [open]);
  if (!u || tablet) return null;
  const list = bellList(all, u.id);
  const n = unreadCount(all, u.id);
  const pick = (x: AppNotification) => { setOpen(false); if (!x.readAt) void actN.read([x.id]); if (x.link) go(x.link); };
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => { setOpen(!open); if (!open) void actN.check(); }} aria-expanded={open} aria-controls="bell-panel" data-testid="bell"
        aria-label={n ? `Benachrichtigungen, ${n} neu` : 'Benachrichtigungen'} title="Benachrichtigungen"
        className={cx('relative flex h-12 w-12 items-center justify-center rounded-full border bg-white text-xl shadow-sm xl:h-10 xl:w-10', n ? 'border-amber-300 text-amber-700' : 'border-slate-200 text-slate-600 hover:border-slate-300')}>
        {n ? <LuBellRing aria-hidden /> : <LuBell aria-hidden />}
        {n > 0 && <span className="absolute -right-1 -top-1 min-w-[20px] rounded-full bg-red-600 px-1.5 py-0.5 text-center text-[10px] font-bold text-white" data-testid="bell-count">{n > 99 ? '99+' : n}</span>}
      </button>
      {open && (
        <div id="bell-panel" className="absolute right-0 top-full z-50 mt-2 w-[min(92vw,380px)] rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
          <div className="flex items-center justify-between px-2 pb-1.5 pt-1">
            <span className="text-sm font-bold text-slate-900">Benachrichtigungen</span>
            {n > 0 && <button type="button" onClick={() => void actN.readAll()} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline" data-testid="bell-read-all"><LuCheckCheck /> Alle gelesen</button>}
          </div>
          <BellList list={list} onPick={pick} />
        </div>
      )}
    </div>
  );
}
