import { ConnectionBanner } from './ConnectionBanner';
import { cloudEnabled } from '../lib/db/env';
import { orgMeta } from '../lib/db/konto';
import { LegalFooter } from '../modules/Legal';
import { useEffect, useState, type ReactNode } from 'react';
import { LuChevronDown, LuMenu, LuX } from 'react-icons/lu';
import { LEVEL_HINT, LEVEL_LABEL } from '../types';
import { useCurrentUser } from '../lib/auth';
import { useStore } from '../lib/store';
import type { Area } from '../lib/perm';
import { Link } from '../lib/router';
import { isGroupOpen, isSimpleNav, withActiveOpen } from '../lib/navGroupsLogic';
import { useNavGroups } from '../lib/navGroupsStore';
import { useNavPrefs, useIsMd, useIsXl } from '../lib/navPrefsStore';
import { cx } from '../lib/util';
import { Toaster } from './ui';
import { OrgLogo, OrgMini } from './OrgMark';
import { GlobalSearch } from './Search';
import { Bell } from './Bell';
import { LiveBadge } from './LiveBadge';
import { UserMenu } from './UserMenu';
import { GlassSidebar, PINNED_PAD, RAIL_PAD } from './GlassSidebar';
import { BADGE_CLS, CORE, MOBILE_TABS, NAV, isActive, useNavModel } from './navShared';

export { NAV };

export function Shell({ children }: { children: ReactNode }) {
  const user = useCurrentUser();
  const company = useStore((s) => s.company);
  const { path, allowed, tools, lbl, badgeOf } = useNavModel();
  const myLate = badgeOf('aufgaben')?.n ?? 0;
  const [prefs, setPrefs] = useNavPrefs(user?.id);
  const isMd = useIsMd();
  const isXl = useIsXl();
  const glass = prefs.style === 'glass' && isMd;
  const pinned = glass && prefs.pinned && isXl;   // Handy bleibt immer bei der 4-Tab-Leiste
  // Klassisch: Gruppen auf-/zuklappbar (ein einziges Verhalten, Zustand je Nutzer; ersetzt „Mehr Werkzeuge“)
  const groups = allowed.reduce<{ name: string; items: typeof allowed }[]>((acc, n) => { const g = acc.find((x) => x.name === n.group); if (g) g.items.push(n); else acc.push({ name: n.group, items: [n] }); return acc; }, []);
  const [groupState, setGroupState] = useNavGroups(user?.id, groups.map((g) => g.name));
  const activeGroup = allowed.find((n) => isActive(path, n.to))?.group;
  useEffect(() => { const next = withActiveOpen(groupState, activeGroup); if (next !== groupState) setGroupState(next); }, [activeGroup]);   // eslint-disable-line react-hooks/exhaustive-deps
  const badge = (area: Area) => {
    const b = badgeOf(area);
    return b ? <span className={cx('rounded-full px-2 py-0.5 text-[10px] font-bold', BADGE_CLS[b.tone])} title={b.title}>{b.n}</span> : null;
  };
  // Handy: vier feste Haupt-Tabs (je nach Rechten) + „Mehr“ mit allen Werkzeugen
  const tabs = MOBILE_TABS.map((t) => allowed.find((n) => n.area === t.area)).filter((n): n is (typeof NAV)[number] => !!n).slice(0, 4);
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => { setMoreOpen(false); }, [path]);
  useEffect(() => { if (!moreOpen) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setMoreOpen(false); }; document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [moreOpen]);
  const moreDot = allowed.some((n) => !tabs.includes(n) && badgeOf(n.area));

  return (
    <div className={cx('min-h-screen', !glass && 'md:flex')}>
      {/* Glas-Sidebar (persönliche Wahl, ab Tablet) */}
      {glass && <GlassSidebar prefs={prefs} setPrefs={setPrefs} pinned={pinned} />}
      {/* Seitenleiste (Desktop, klassisch) */}
      {!glass && <aside className="no-print sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-black/5 bg-white/80 backdrop-blur-xl md:flex" aria-label="Hauptnavigation">
        <div className="px-5 pb-4 pt-6">
          <OrgLogo size={40} />
          {orgMeta()?.demoData && <span className="mt-2 inline-block rounded-full bg-orange-100 px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wide text-orange-800" data-testid="demo-badge">Demo-Firma</span>}
        </div>
        <nav className="flex-1 overflow-y-auto px-3 pb-2" data-testid="classic-nav">
          {groups.map((g, gi) => {
            const open = isGroupOpen(groupState, g.name, { hasActive: g.name === activeGroup, hasCore: g.items.some((n) => CORE.has(n.area)), simple: isSimpleNav(allowed.length) });
            const id = 'nav-grp-' + g.name.replace(/\W+/g, '-');
            const dot = !open && g.items.some((n) => badgeOf(n.area));
            return (
              <div key={g.name} className={gi === 0 ? 'pt-0' : 'pt-2'}>
                <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setGroupState({ ...groupState, [g.name]: !open })} data-testid={`nav-group-${g.name}`}
                  className="flex min-h-9 w-full items-center gap-2 rounded-lg px-3 text-left text-[10.5px] font-bold uppercase tracking-wider text-slate-600 hover:bg-black/[0.04] max-xl:min-h-11">
                  <span className="flex-1 truncate">{g.name}</span>
                  {dot && <span className="h-2 w-2 rounded-full bg-red-600" aria-label="Es gibt Überfälliges" />}
                  <LuChevronDown className={cx('shrink-0 text-base transition', open && 'rotate-180')} aria-hidden />
                </button>
                <div id={id} className={cx('glass-acc grid', open && 'glass-acc-open')}>
                  <ul className="min-h-0 space-y-0.5 overflow-hidden">
                    {g.items.map((n) => (
                      <li key={n.to}>
                        <a href={'#' + n.to} tabIndex={open ? 0 : -1} aria-current={isActive(path, n.to) ? 'page' : undefined} className={cx('flex items-center gap-3 rounded-xl px-3 py-2 max-xl:min-h-11 text-[13.5px] font-medium transition', isActive(path, n.to) ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25' : 'text-slate-600 hover:bg-black/[0.04]')}>
                          <span className="text-lg">{n.icon}</span>
                          <span className="flex-1">{lbl(n)}</span>
                          {badge(n.area)}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            );
          })}
        </nav>
        <div className="space-y-0.5 border-t border-black/5 px-5 py-3 text-[11px] leading-snug text-slate-500" data-role-hint>{user && <p className="truncate" title={LEVEL_HINT[user.level]}><b className="text-slate-700">{LEVEL_LABEL[user.level]}</b></p>}<p className="truncate text-slate-500" title={`${company?.name ? `${company.name}${company.site ? ' · ' + company.site : ''} · ` : ''}${cloudEnabled ? 'Konten in der Datenbank (EU), Fachdaten noch lokal' : 'Daten lokal im Browser'}`}>{cloudEnabled ? 'Konten in der Datenbank (EU)' : 'Daten lokal im Browser'}</p></div>
      </aside>}

      <div className={cx('min-w-0 flex-1', glass && cx('glass-pad', pinned ? PINNED_PAD : RAIL_PAD))}>
        <ConnectionBanner />
        {/* Kopfleiste mit Suche und Benutzer-Menü (Glas-Ansicht ab Tablet: Suche, Glocke, Konto und Live-Status wohnen in der Sidebar) */}
        <div className={cx('no-print sticky top-0 z-30 border-b border-black/5 bg-white/75 backdrop-blur-xl', glass && 'md:hidden')}>
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 md:px-6">
            <OrgMini />
            <div className="hidden min-w-0 flex-1 md:flex"><GlobalSearch tools={tools} /></div>
            <div className="flex shrink-0 items-center gap-2">{user?.kind !== 'device' && <LiveBadge />}<Bell /><UserMenu /></div>
          </div>
          <div className="border-t border-slate-100 px-4 py-1.5 md:hidden"><GlobalSearch tools={tools} compact /></div>
        </div>

        <main className="mx-auto max-w-[1400px] px-4 py-5 pb-28 md:px-6 md:pb-10">{children}<LegalFooter className="mt-10 border-t border-black/5 pt-3" /></main>
      </div>

      {/* Untere Navigationsleiste (Handy): vier Haupt-Tabs + „Mehr“ */}
      <nav className="no-print fixed inset-x-0 bottom-0 z-40 flex border-t border-black/5 bg-white/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden" aria-label="Hauptnavigation mobil">
        {tabs.map((n) => (
          <Link key={n.to} to={n.to} className={cx('relative flex min-h-[56px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-bold', isActive(path, n.to) ? 'text-brand-700' : 'text-slate-600')}>
            <span className="text-xl">{n.icon}</span>
            <span className="max-w-full truncate">{MOBILE_TABS.find((t) => t.area === n.area)?.label}</span>
            {(n.area === 'aufgaben' && myLate > 0) && <span className="absolute right-[22%] top-1.5 h-2.5 w-2.5 rounded-full bg-red-500" aria-label="Überfällig" />}
          </Link>
        ))}
        <button type="button" onClick={() => setMoreOpen(!moreOpen)} aria-expanded={moreOpen} aria-controls="mobile-all-tools" data-testid="mobile-more" className={cx('relative flex min-h-[56px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-bold', moreOpen || !tabs.some((n) => isActive(path, n.to)) ? 'text-brand-700' : 'text-slate-600')}>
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
              (i === 0 || allowed[i - 1].group !== n.group) && <div key={'g' + n.group} className="px-1 pb-1 pt-4 text-[11px] font-bold uppercase tracking-wider text-slate-600">{n.group}</div>,
              <Link key={n.to} to={n.to} className={cx('flex min-h-[48px] items-center gap-3 rounded-xl px-3 text-[15px] font-medium', isActive(path, n.to) ? 'bg-brand-600 text-white' : 'text-slate-800 active:bg-slate-100')}>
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
