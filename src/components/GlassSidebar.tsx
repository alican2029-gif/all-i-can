// Frosted-Glass-Sidebar (Paket 0.3): schwebende Icon-Leiste, die sich per Klick zu einem Glas-Panel aufklappt.
// Menü, Rechte, Badges und Feature-Flags kommen aus useNavModel (navShared.tsx) – genau wie die klassische Navigation.
// Das Panel überlagert den Inhalt (kein Layout-Shift). Blur nur auf der Hintergrundebene dieser Leiste, nie auf Inhaltsflächen.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { LuArrowLeft, LuPin, LuPinOff, LuBell, LuBellRing, LuCheckCheck, LuChevronDown, LuPanelLeftClose, LuPanelLeftOpen, LuSearch, LuSettings } from 'react-icons/lu';
import { cloudEnabled } from '../lib/db/env';
import { orgMeta } from '../lib/db/konto';
import { useLive } from '../lib/db/live';
import { useCurrentUser } from '../lib/auth';
import { bellList, unreadCount } from '../lib/notifyLogic';
import { actN } from '../lib/notifyStore';
import { glassBlur, type NavPrefs } from '../lib/navPrefsLogic';
import { go } from '../lib/router';
import { useStore } from '../lib/store';
import { cx } from '../lib/util';
import { LEVEL_LABEL } from '../types';
import type { AppNotification } from '../types';
import { BADGE_CLS, CORE, isActive, useNavModel } from './navShared';
import { OrgLogo, OrgMark } from './OrgMark';
import { GlobalSearch } from './Search';
import { BellList, useBellPoll } from './Bell';
import { LiveBadge } from './LiveBadge';
import { UserMenu, type TipHandlers } from './UserMenu';

/** Breite der eingeklappten Leiste samt Rand: so viel Platz reserviert der Inhalt links (Shell) */
export const RAIL_PAD = 'md:pl-[5.5rem]';
/** Angepinnt (ab xl): Platz für das 18-rem-Panel samt Rand, der Inhalt rückt nach rechts */
export const PINNED_PAD = 'md:pl-[19.5rem]';

type Tip = { label: string; top: number; left: number };

export function GlassSidebar({ prefs, setPrefs, pinned }: { prefs: NavPrefs; setPrefs: (p: Partial<NavPrefs>) => void; pinned: boolean }) {
  const { path, allowed, tools, lbl, badgeOf } = useNavModel();
  const u = useCurrentUser();
  const tablet = u?.kind === 'device';
  const notifs = useStore((s) => s.notifications) ?? [];
  const demo = !!orgMeta()?.demoData;
  const live = useLive();
  useBellPoll(u?.id, tablet);

  const [openState, setOpen] = useState(!prefs.collapsed);          // sofort sichtbarer Zustand
  const open = pinned || openState;                       // angepinnt: dauerhaft offen
  const [view, setView] = useState<'menu' | 'bell'>('menu');
  const [focusSig, setFocusSig] = useState(0);
  const [groupOpen, setGroupOpen] = useState<Record<string, boolean>>({});
  const [tip, setTip] = useState<Tip | null>(null);
  const ref = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { setOpen(!prefs.collapsed); }, [prefs.collapsed]);

  const unread = u ? unreadCount(notifs, u.id) : 0;
  const list = u ? bellList(notifs, u.id) : [];
  const collapseTransient = () => { if (pinned) return; setOpen(false); setView('menu'); };
  const openPanel = (v: 'menu' | 'bell' = 'menu') => { setView(v); setOpen(true); setTip(null); };
  // Nach einer Auswahl wieder zuklappen, wenn das Panel nur kurz geöffnet war (oder der Platz knapp ist); fest aufgeklappt Gestartete bleiben offen
  const afterNavigate = () => { if (!pinned && (prefs.collapsed || (typeof window !== 'undefined' && window.innerWidth < 1280))) collapseTransient(); };

  // Strg/⌘ + K: Panel aufklappen und Suchfeld fokussieren
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPanel('menu'); setFocusSig((n) => n + 1); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  // Escape und Klick daneben schließen das Panel (Fokus zurück auf den Knopf)
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { collapseTransient(); toggleRef.current?.focus(); } };
    const m = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) collapseTransient(); };
    document.addEventListener('keydown', k); document.addEventListener('mousedown', m);
    return () => { document.removeEventListener('keydown', k); document.removeEventListener('mousedown', m); };
  }, [open, pinned]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Tooltips: nur in der eingeklappten Leiste, nur bei echtem Hover oder Tastaturfokus, fixed positioniert (nie vom Scroll-Bereich abgeschnitten)
  const show = (el: HTMLElement, label: string) => { const r = el.getBoundingClientRect(); setTip({ label, top: r.top + r.height / 2, left: r.right + 12 }); };
  const tipFor: TipHandlers = (label) => ({
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => { if (!open && window.matchMedia('(hover: hover)').matches) show(e.currentTarget, label); },
    onMouseLeave: () => setTip(null),
    onFocus: (e: React.FocusEvent<HTMLElement>) => { if (!open && e.currentTarget.matches(':focus-visible')) show(e.currentTarget, label); },
    onBlur: () => setTip(null),
  });

  const railItems = allowed.filter((n) => n.area !== 'start' && (CORE.has(n.area) || isActive(path, n.to)));
  const groups = useMemo(() => {
    const out: { name: string; items: typeof allowed }[] = [];
    for (const n of allowed) { const g = out.find((x) => x.name === n.group); if (g) g.items.push(n); else out.push({ name: n.group, items: [n] }); }
    return out;
  }, [allowed]);
  const startItem = allowed.find((n) => n.area === 'start');
  const pickBell = (x: AppNotification) => { if (!x.readAt) void actN.read([x.id]); if (x.link) go(x.link); afterNavigate(); };
  const togglePin = () => { setTip(null); if (pinned) { setOpen(true); setPrefs({ pinned: false, collapsed: false }); } else setPrefs({ pinned: true, collapsed: false }); };
  const flip = () => { const next = !open; setOpen(next); setView('menu'); setTip(null); setPrefs({ collapsed: !next }); };

  const style = { '--glass-a': String(prefs.opacity / 100), '--glass-blur': `${glassBlur(prefs.opacity)}px` } as CSSProperties;
  const iconBtn = 'relative flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-xl text-slate-700 transition hover:bg-black/[0.06]';
  const badgeDot = (n: number, tone: 'red' | 'amber', title: string) => <span className={cx('absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full px-1 text-center text-[10px] font-bold leading-[18px]', BADGE_CLS[tone])} title={title}>{n > 99 ? '99+' : n}</span>;

  return (
    <>
      <aside ref={ref} id="glass-sidebar" style={style} data-testid="glass-sidebar" data-open={open ? '1' : '0'} aria-label="Hauptnavigation"
        className={cx('glass-aside no-print fixed bottom-3 left-3 top-3 z-40 isolate hidden rounded-3xl md:block', open ? 'w-72' : 'w-16')}>
        <div aria-hidden className="glass-bg absolute inset-0 -z-10 rounded-3xl" />
        {!open ? (
          /* ---------- eingeklappt: Icon-Leiste ---------- */
          <div className="flex h-full flex-col items-center py-2" data-testid="glass-rail">
            <div className="flex shrink-0 flex-col items-center gap-1">
              <a href="#/start" aria-label="Start" {...tipFor(startItem ? lbl(startItem) : 'Start')} className={cx(iconBtn, 'h-12 w-12')}>
                <OrgMark size={30} />
                {demo && <span className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-orange-500 ring-2 ring-white" title="Demo-Firma" data-testid="demo-badge" />}
              </a>
              <button type="button" aria-label="Suche öffnen" aria-keyshortcuts="Control+K Meta+K" {...tipFor('Suche (Strg/⌘ K)')} onClick={() => { openPanel('menu'); setFocusSig((n) => n + 1); }} className={iconBtn} data-testid="glass-search-btn"><LuSearch aria-hidden /></button>
              <button ref={toggleRef} type="button" aria-label="Navigation aufklappen" aria-expanded={false} aria-controls="glass-sidebar" {...tipFor('Aufklappen')} onClick={flip} className={iconBtn} data-testid="glass-toggle"><LuPanelLeftOpen aria-hidden /></button>
            </div>
            <div className="my-1 h-px w-8 shrink-0 bg-slate-300/70" aria-hidden />
            <nav aria-label="Hauptbereiche" className="glass-scroll min-h-0 w-full flex-1 overflow-y-auto overflow-x-hidden px-2 py-1" onScroll={() => setTip(null)}>
              <ul className="flex flex-col items-center gap-1">
                {railItems.map((n) => { const b = badgeOf(n.area); const act = isActive(path, n.to); return (
                  <li key={n.to}>
                    <a href={'#' + n.to} aria-label={lbl(n) + (b ? ` (${b.n} ${b.title})` : '')} aria-current={act ? 'page' : undefined} {...tipFor(lbl(n))} className={cx(iconBtn, act && 'bg-brand-600 text-white shadow-md shadow-brand-600/25 hover:bg-brand-700')}>
                      {n.icon}{b && badgeDot(b.n, b.tone, b.title)}
                    </a>
                  </li>
                ); })}
              </ul>
            </nav>
            <div className="my-1 h-px w-8 shrink-0 bg-slate-300/70" aria-hidden />
            <div className="flex shrink-0 flex-col items-center gap-1">
              {live !== 'off' && !tablet && <span role="status" aria-label={live === 'live' ? 'Live verbunden' : 'Nicht live'} title={live === 'live' ? 'Live: Änderungen anderer erscheinen von selbst.' : 'Nicht live: Änderungen anderer erscheinen erst nach dem Neuladen.'} data-testid="live-badge" data-state={live} className={cx('h-2.5 w-2.5 rounded-full', live === 'live' ? 'bg-emerald-600' : live === 'down' ? 'bg-amber-600' : 'bg-slate-400')} />}
              {!tablet && <button type="button" aria-label={unread ? `Benachrichtigungen, ${unread} neu` : 'Benachrichtigungen'} {...tipFor('Benachrichtigungen')} onClick={() => openPanel('bell')} className={iconBtn} data-testid="bell">
                {unread ? <LuBellRing aria-hidden /> : <LuBell aria-hidden />}{unread > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-red-600 px-1 text-center text-[10px] font-bold leading-[18px] text-white" data-testid="bell-count">{unread > 99 ? '99+' : unread}</span>}
              </button>}
              <a href="#/profil" aria-label="Einstellungen" {...tipFor('Einstellungen')} className={cx(iconBtn, isActive(path, '/profil') && 'bg-brand-600 text-white hover:bg-brand-700')}><LuSettings aria-hidden /></a>
              <UserMenu place="rail" tip={tipFor} />
            </div>
          </div>
        ) : (
          /* ---------- aufgeklappt: Glas-Panel ---------- */
          <div className="glass-fade flex h-full min-w-0 flex-col" data-testid="glass-panel">
            <div className="flex shrink-0 items-start gap-2 px-4 pb-2 pt-4">
              <a href="#/start" aria-label="Zur Startseite" className="min-w-0 flex-1"><OrgLogo size={36} /></a>
              <div className="flex shrink-0 items-center gap-0.5">
                <button type="button" onClick={togglePin} aria-pressed={prefs.pinned} aria-label={prefs.pinned ? 'Navigation lösen' : 'Navigation anpinnen'} title={prefs.pinned ? (pinned ? 'Lösen: Panel wird wieder ein schließbares Overlay' : 'Angepinnt, wirkt ab 1280 px Breite') : 'Anpinnen: Panel bleibt offen, der Inhalt rückt nach rechts (ab 1280 px Breite)'} className={cx(iconBtn, 'hidden h-10 w-10 md:flex', prefs.pinned && 'bg-brand-600 text-white shadow-md shadow-brand-600/25 hover:bg-brand-700')} data-testid="glass-pin">{prefs.pinned ? <LuPinOff aria-hidden /> : <LuPin aria-hidden />}</button>
                {!pinned && <button ref={toggleRef} type="button" aria-label="Navigation einklappen" aria-expanded aria-controls="glass-sidebar" onClick={flip} className={cx(iconBtn, 'h-10 w-10')} data-testid="glass-toggle"><LuPanelLeftClose aria-hidden /></button>}
              </div>
            </div>
            {demo && <div className="px-4 pb-1"><span className="inline-block rounded-full bg-orange-100 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-orange-800" data-testid="demo-badge">Demo-Firma</span></div>}
            {view === 'menu' ? (
              <>
                <div className="shrink-0 px-3 pb-2 pt-1"><GlobalSearch tools={tools} side focusSignal={focusSig} onPicked={afterNavigate} /></div>
                <nav aria-label="Alle Bereiche" className="glass-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-2" data-testid="glass-menu">
                  {groups.map((g) => {
                    const hasActive = g.items.some((n) => isActive(path, n.to));
                    const isOpen = groupOpen[g.name] ?? (hasActive || g.name === 'Überblick');
                    const dot = !isOpen && g.items.some((n) => badgeOf(n.area));
                    const id = 'glass-grp-' + g.name.replace(/\W+/g, '-');
                    return (
                      <div key={g.name} className="pt-1">
                        <button type="button" aria-expanded={isOpen} aria-controls={id} onClick={() => setGroupOpen({ ...groupOpen, [g.name]: !isOpen })} className="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-[11px] font-bold uppercase tracking-wider text-slate-600 hover:bg-black/[0.05]">
                          <span className="flex-1 truncate">{g.name}</span>
                          {dot && <span className="h-2 w-2 rounded-full bg-red-600" aria-label="Es gibt Überfälliges" />}
                          <LuChevronDown className={cx('shrink-0 text-base transition', isOpen && 'rotate-180')} aria-hidden />
                        </button>
                        <div id={id} className={cx('glass-acc grid', isOpen ? 'glass-acc-open' : '')}>
                          <ul className="min-h-0 space-y-0.5 overflow-hidden">
                            {g.items.map((n) => { const b = badgeOf(n.area); const act = isActive(path, n.to); return (
                              <li key={n.to}>
                                <a href={'#' + n.to} tabIndex={isOpen ? 0 : -1} onClick={afterNavigate} aria-current={act ? 'page' : undefined} className={cx('flex min-h-11 items-center gap-3 rounded-xl px-3 py-1.5 text-[13.5px] font-medium transition', act ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25' : 'text-slate-700 hover:bg-black/[0.06]')}>
                                  <span className="text-lg">{n.icon}</span>
                                  <span className="min-w-0 flex-1 leading-tight">{lbl(n)}</span>
                                  {b && <span className={cx('rounded-full px-2 py-0.5 text-[10px] font-bold', BADGE_CLS[b.tone])} title={b.title}>{b.n}</span>}
                                </a>
                              </li>
                            ); })}
                          </ul>
                        </div>
                      </div>
                    );
                  })}
                </nav>
              </>
            ) : (
              <section aria-label="Benachrichtigungen" className="flex min-h-0 flex-1 flex-col px-3 pb-2" data-testid="glass-bell-view">
                <div className="flex shrink-0 items-center gap-1 pb-2">
                  <button type="button" onClick={() => setView('menu')} aria-label="Zurück zum Menü" className={cx(iconBtn, 'h-10 w-10')} data-testid="glass-bell-back"><LuArrowLeft aria-hidden /></button>
                  <h2 className="min-w-0 flex-1 text-[13px] font-bold leading-tight text-slate-900">Benachrichtigungen {unread > 0 && <span className="ml-1 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white" data-testid="bell-count">{unread}</span>}</h2>
                  {unread > 0 && <button type="button" onClick={() => void actN.readAll()} className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap rounded-lg px-1.5 text-xs font-semibold text-brand-700 hover:underline" data-testid="bell-read-all"><LuCheckCheck aria-hidden /> Alle gelesen</button>}
                </div>
                <div className="glass-scroll min-h-0 flex-1 overflow-y-auto"><BellList list={list} onPick={pickBell} maxH="max-h-none" /></div>
              </section>
            )}
            <div className="shrink-0 space-y-1 border-t border-black/5 px-3 pb-3 pt-2">
              <div className="flex items-center gap-1">
                {!tablet && <button type="button" onClick={() => setView(view === 'bell' ? 'menu' : 'bell')} aria-pressed={view === 'bell'} aria-label={unread ? `Benachrichtigungen, ${unread} neu` : 'Benachrichtigungen'} className={cx(iconBtn, view === 'bell' && 'bg-black/[0.08]')} data-testid="bell">
                  {unread ? <LuBellRing aria-hidden /> : <LuBell aria-hidden />}{unread > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-red-600 px-1 text-center text-[10px] font-bold leading-[18px] text-white" data-testid="bell-count">{unread > 99 ? '99+' : unread}</span>}
                </button>}
                <a href="#/profil" onClick={afterNavigate} aria-label="Einstellungen" title="Einstellungen" className={cx(iconBtn, isActive(path, '/profil') && 'bg-brand-600 text-white hover:bg-brand-700')}><LuSettings aria-hidden /></a>
                <span className="flex-1" />
                {!tablet && <LiveBadge />}
              </div>
              <UserMenu place="panel" />
              <p className="truncate px-1 pt-1 text-[11px] leading-snug text-slate-600" data-role-hint title={u ? LEVEL_LABEL[u.level] : ''}>{cloudEnabled ? 'Konten in der Datenbank (EU)' : 'Daten lokal im Browser'}</p>
            </div>
          </div>
        )}
      </aside>
      {tip && !open && <div role="presentation" className="glass-tip no-print pointer-events-none fixed z-[70] -translate-y-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white shadow-lg" style={{ top: tip.top, left: tip.left }}>{tip.label}</div>}
    </>
  );
}
