import { useEffect, useRef, useState } from 'react';
import { LuChevronDown, LuListTodo, LuLogOut, LuSettings, LuUserRound } from 'react-icons/lu';
import { LEVEL_HINT, LEVEL_LABEL } from '../types';
import { deptLabel } from '../lib/masterData';
import { displayName, fullName, initials, logout, useCurrentUser } from '../lib/auth';
import { Link } from '../lib/router';
import { cx } from '../lib/util';

/** Tooltip-Griffe der Glas-Sidebar (nur echtes Hover oder Tastaturfokus) */
export type TipHandlers = (label: string) => Record<string, unknown>;

/** Benutzer-Menü oben rechts: wer ist angemeldet, Profil, Verwaltung, Abmelden */
export function UserMenu({ place = 'bar', tip }: { place?: 'bar' | 'rail' | 'panel'; tip?: TipHandlers }) {
  const u = useCurrentUser();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { const f = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); }; document.addEventListener('mousedown', f); return () => document.removeEventListener('mousedown', f); }, []);
  // Tastatur: Escape schließt und gibt den Fokus an den Knopf zurück
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && open) { setOpen(false); ref.current?.querySelector('button')?.focus(); } }; document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [open]);
  if (!u) return null;
  const admin = u.level === 'host' || u.level === 'admin';
  return (
    <div className={cx('relative', place === 'panel' && 'min-w-0 flex-1')} ref={ref}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="user-menu-panel" data-testid="user-menu" aria-label={place === 'bar' ? undefined : `Benutzermenü ${fullName(u)}`} {...(tip?.(`${fullName(u)} · ${LEVEL_LABEL[u.level]}`) ?? {})}
        className={cx('flex min-h-12 items-center gap-2 rounded-full border border-slate-200 bg-white py-1 pl-1 shadow-sm xl:min-h-0 hover:border-slate-300', place === 'rail' ? 'pr-1' : 'pr-2.5', place === 'panel' && 'w-full')}>
        <span className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-extrabold text-white" style={{ background: u.color }}>{initials(u)}</span>
        <span className={cx('text-left leading-tight', place === 'bar' ? 'hidden sm:block' : place === 'rail' ? 'hidden' : 'min-w-0 flex-1')}><span className="block truncate text-[13px] font-semibold text-slate-900">{fullName(u)}</span><span className="block text-[10.5px] font-medium text-slate-500">{LEVEL_LABEL[u.level]}</span></span>
        {place !== 'rail' && <LuChevronDown className="shrink-0 text-slate-500" aria-hidden />}
      </button>
      {open && (
        <div id="user-menu-panel" onBlur={(e) => { if (!ref.current?.contains(e.relatedTarget as Node)) setOpen(false); }} className={cx('absolute z-50 w-72 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl', place === 'bar' ? 'right-0 top-full mt-2' : place === 'rail' ? 'bottom-0 left-full ml-3' : 'bottom-full left-0 mb-2')}>
          <div className="rounded-xl bg-slate-50 px-3 py-2.5"><div className="font-semibold text-slate-900">{fullName(u)}</div><div className="text-xs text-slate-500">Personalnr. {u.personalNr}{u.dept ? ` · ${deptLabel(u.dept)}` : ''}</div><div className="mt-1 inline-block rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-bold text-brand-800">{LEVEL_LABEL[u.level]}</div><div className="mt-1 text-[11px] text-slate-500">{LEVEL_HINT[u.level]}</div><div className="mt-1 text-[11px] text-slate-500">In Formularen als „{displayName(u)}“</div></div>
          <Link to="/profil" className="mt-1 flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"><LuUserRound /> Mein Profil &amp; Passwort</Link>
          <Link to="/aufgaben" className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"><LuListTodo /> Meine Aufgaben</Link>
          {admin && <Link to="/verwaltung" className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"><LuSettings /> Verwaltung</Link>}
          <button type="button" onClick={() => logout()} data-testid="logout" className="mt-1 flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50"><LuLogOut /> Abmelden</button>
        </div>
      )}
    </div>
  );
}
