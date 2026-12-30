import { ConnectionBanner } from './ConnectionBanner';
import { LegalFooter } from '../modules/Legal';
import { useEffect, useState, type ReactNode } from 'react';
import { LuMenu, LuX } from 'react-icons/lu';
import { useCurrentUser } from '../lib/auth';
import type { Area } from '../lib/perm';
import { Link } from '../lib/router';
import { useNavPrefs, useIsMd, useIsXl } from '../lib/navPrefsStore';
import { cx } from '../lib/util';
import { Toaster } from './ui';
import { OrgMini } from './OrgMark';
import { GlobalSearch } from './Search';
import { Bell } from './Bell';
import { LiveBadge } from './LiveBadge';
import { UserMenu } from './UserMenu';
import { GlassSidebar, PINNED_PAD, RAIL_PAD } from './GlassSidebar';
import { BADGE_CLS, MOBILE_TABS, NAV, isActive, isComposePath, useNavModel } from './navShared';

export { NAV };

export function Shell({ children }: { children: ReactNode }) {
  const user = useCurrentUser();
  const { path, allowed, tools, lbl, badgeOf } = useNavModel();
  const myLate = badgeOf('aufgaben')?.n ?? 0;
  const [prefs, setPrefs] = useNavPrefs(user?.id);
  const isMd = useIsMd();
  const isXl = useIsXl();
  const side = isMd;                                  // eine Navigation: Seitenleiste ab Tablet, Leiste unten auf dem Handy
  const pinned = side && prefs.pinned && isXl;
  const badge = (area: Area) => {
    const b = badgeOf(area);
    return b ? <span className={cx('rounded-full px-2 py-0.5 text-xs font-bold', BADGE_CLS[b.tone])} title={b.title}>{b.n}</span> : null;
  };
  // Handy: vier feste Haupt-Tabs (je nach Rechten) + „Mehr“ mit allen Werkzeugen
  const tabs = MOBILE_TABS.map((t) => allowed.find((n) => n.area === t.area)).filter((n): n is (typeof NAV)[number] => !!n).slice(0, 4);
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => { setMoreOpen(false); }, [path]);
  useEffect(() => { if (!moreOpen) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setMoreOpen(false); }; document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [moreOpen]);
  const compose = isComposePath(path);
  const moreDot = allowed.some((n) => !tabs.includes(n) && badgeOf(n.area));

  return (
    <div className="min-h-screen">
      {side && <GlassSidebar prefs={prefs} setPrefs={setPrefs} pinned={pinned} />}

      <div className={cx('min-w-0 flex-1', side && cx('glass-pad', pinned ? PINNED_PAD : RAIL_PAD))}>
        <ConnectionBanner />
        {/* Kopfleiste mit Suche und Benutzer-Menü (nur Handy; ab Tablet wohnen Suche, Glocke, Konto und Live-Status in der Seitenleiste) */}
        <div className={'no-print sticky top-0 z-30 border-b border-black/5 bg-white/95 backdrop-blur-xl md:hidden'}>
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 md:px-6">
            <OrgMini />
            <div className="hidden min-w-0 flex-1 md:flex"><GlobalSearch tools={tools} /></div>
            <div className="flex shrink-0 items-center gap-2">{user?.kind !== 'device' && <LiveBadge />}<Bell /><UserMenu /></div>
          </div>
          <div className={cx('border-t border-slate-100 px-4 py-1.5 md:hidden', compose && 'hidden')}><GlobalSearch tools={tools} compact /></div>
        </div>

        <main className={cx('mx-auto max-w-[1400px] px-4 py-5 md:px-6 md:pb-10', compose ? 'pb-6' : 'pb-28')}>{children}<LegalFooter className="mt-10 border-t border-black/5 pt-3" /></main>
      </div>

      {/* Untere Navigationsleiste (Handy): vier Haupt-Tabs + „Mehr“ */}
      <nav className={cx('no-print fixed inset-x-0 bottom-0 z-40 border-t border-black/5 bg-white/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden', compose ? 'hidden' : 'flex')} aria-label="Hauptnavigation mobil">
        {tabs.map((n) => (
          <Link key={n.to} to={n.to} className={cx('relative flex min-h-[56px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-xs font-bold', isActive(path, n.to) ? 'text-brand-600' : 'text-slate-600')}>
            {isActive(path, n.to) && <span aria-hidden className="absolute left-1/2 top-0 h-[3px] w-9 -translate-x-1/2 bg-accent" />}
            <span className="text-xl">{n.icon}</span>
            <span className="max-w-full truncate">{MOBILE_TABS.find((t) => t.area === n.area)?.label}</span>
            {(n.area === 'aufgaben' && myLate > 0) && <span className="absolute right-[22%] top-1.5 h-2.5 w-2.5 rounded-full bg-red-500" aria-label="Überfällig" />}
          </Link>
        ))}
        <button type="button" onClick={() => setMoreOpen(!moreOpen)} aria-expanded={moreOpen} aria-controls="mobile-all-tools" data-testid="mobile-more" className={cx('relative flex min-h-[56px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-xs font-bold', moreOpen || !tabs.some((n) => isActive(path, n.to)) ? 'text-brand-600' : 'text-slate-600')}>
          {(moreOpen || !tabs.some((n) => isActive(path, n.to))) && <span aria-hidden className="absolute left-1/2 top-0 h-[3px] w-9 -translate-x-1/2 bg-accent" />}
          <span className="text-xl"><LuMenu /></span>
          <span>Mehr</span>
          {moreDot && <span className="absolute right-[22%] top-1.5 h-2.5 w-2.5 rounded-full bg-red-500" aria-label="Es gibt Überfälliges" />}
        </button>
      </nav>
      {moreOpen && (
        <div id="mobile-all-tools" role="dialog" aria-modal="true" aria-label="Alle Werkzeuge" className="no-print fixed inset-0 z-[60] overflow-y-auto bg-white pb-24 md:hidden">
          <div className="sticky top-0 z-10 flex items-center justify-between border-b border-black/5 bg-white/95 px-4 py-2 backdrop-blur">
            <h2 className="text-lg font-semibold text-slate-900">Alle Werkzeuge</h2>
            <button type="button" onClick={() => setMoreOpen(false)} aria-label="Schließen" className="flex h-11 w-11 items-center justify-center rounded-full text-2xl text-slate-700 hover:bg-slate-100"><LuX /></button>
          </div>
          <div className="px-4 pt-2">
            {allowed.map((n, i) => [
              (i === 0 || allowed[i - 1].group !== n.group) && <div key={'g' + n.group} className="px-1 pb-1 pt-4 text-xs font-bold uppercase tracking-wider text-slate-600">{n.group}</div>,
              <Link key={n.to} to={n.to} className={cx('flex min-h-[48px] items-center gap-3 rounded-xl px-3 text-[15px] font-medium', isActive(path, n.to) ? 'nav-active' : 'text-slate-800 active:bg-slate-100')}>
                <span className="text-xl">{n.icon}</span>
                <span className="flex-1">{lbl(n)}</span>
                {badge(n.area)}
              </Link>,
            ])}
            <div className="mt-6 border-t border-black/5 pt-3"><LegalFooter /></div>
          </div>
        </div>
      )}
      <Toaster />
    </div>
  );
}
