import { ConnectionBanner } from './ConnectionBanner';
import { cloudEnabled } from '../lib/db/env';
import { orgMeta } from '../lib/db/konto';
import { LegalFooter } from '../modules/Legal';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LuBoxes, LuEuro, LuGraduationCap, LuGrid3X3, LuWrench, LuChartColumn, LuClipboardList, LuFileText, LuGitBranch, LuLayoutDashboard, LuHouse, LuListChecks, LuPackageCheck, LuRuler, LuSettings, LuTriangleAlert, LuUsers, LuLogOut, LuUserRound, LuChevronDown, LuListTodo, LuShieldCheck, LuFolderKanban, LuFiles, LuMonitorSmartphone, LuNetwork, LuShieldAlert, LuClipboardCheck, LuGauge, LuCalendarClock, LuScale, LuBookOpen, LuTable, LuTruck, LuFootprints, LuNotebookPen, LuSquareCheckBig, LuTrophy, LuRadio, LuSprout, LuMenu, LuX } from 'react-icons/lu';
import { LEVEL_HINT, LEVEL_LABEL } from '../types';
import { deptLabel, locOf, allLocations } from '../lib/masterData';
import { isOpen, nextStep, ruleOf } from '../lib/pruefLogic';
import { measureState, useStore } from '../lib/store';
import { displayName, fullName, initials, logout, useCurrentUser } from '../lib/auth';
import { areaLabelFor, canAccess, type Area } from '../lib/perm';
import { featureOn } from '../lib/featureLogic';
import { Link, useRoute } from '../lib/router';
import { cx } from '../lib/util';
import { Toaster } from './ui';
import { OrgLogo, OrgMini } from './OrgMark';
import { GlobalSearch } from './Search';
import { Bell } from './Bell';
import { LiveBadge } from './LiveBadge';
import { sfmDue } from '../lib/sfmLogic';
import { bucketOf, defaultMe, tasksFor } from '../lib/tasks';
import { mustRead, openRev } from '../lib/dokLogic';
import { allMeasures } from '../lib/measureSource';

/** Handy-Leiste: feste Reihenfolge der Haupt-Tabs; fehlt ein Recht, rückt der nächste nach (max. 4) */
const MOBILE_TABS: { area: Area; label: string }[] = [
  { area: 'start', label: 'Start' }, { area: 'aufgaben', label: 'Aufgaben' }, { area: 'fehler', label: 'Fehler' }, { area: 'dokumente', label: 'Dokumente' },
  { area: 'karten', label: 'Prüfkarten' }, { area: 'pruef', label: 'Wareneingang' }, { area: 'sfm', label: 'Shopfloor' },
];

export const NAV: { area: Area; to: string; label: string; icon: ReactNode; group: string }[] = [
  { group: 'Überblick', area: 'start', to: '/start', label: 'Start', icon: <LuHouse /> },
  { group: 'Überblick', area: 'team', to: '/team', label: 'Team-Board', icon: <LuTrophy /> },
  { group: 'Überblick', area: 'live', to: '/live', label: 'Live-Sitzungen', icon: <LuRadio /> },
  { group: 'Überblick', area: 'dashboard', to: '/dashboard', label: 'Kennzahlen', icon: <LuLayoutDashboard /> },
  { group: 'Überblick', area: 'fsk', to: '/fsk', label: 'Fehlersammelkarte', icon: <LuGrid3X3 /> },
  { group: 'Überblick', area: 'aufgaben', to: '/aufgaben', label: 'Meine Aufgaben', icon: <LuListTodo /> },
  { group: 'Überblick', area: 'pareto', to: '/pareto', label: 'Produkt-Pareto', icon: <LuChartColumn /> },
  { group: 'Tagesgeschäft', area: 'fehler', to: '/fehler', label: 'Fehleraufnahme', icon: <LuClipboardList /> },
  { group: 'Tagesgeschäft', area: 'sfm', to: '/sfm', label: 'Shopfloor-Meeting (OPL)', icon: <LuUsers /> },
  { group: 'Tagesgeschäft', area: 'pruef', to: '/pruef', label: 'Prüf-Routing (WE)', icon: <LuPackageCheck /> },
  { group: 'Tagesgeschäft', area: 'lpa', to: '/lpa', label: 'LPA-Audits', icon: <LuFootprints /> },
  { group: 'Tagesgeschäft', area: 'lehrlinge', to: '/lehrlinge', label: 'Lehrlingsplan', icon: <LuSprout /> },
  { group: 'Tagesgeschäft', area: 'uebergabe', to: '/uebergabe', label: 'Schichtübergabe', icon: <LuNotebookPen /> },
  { group: 'Tagesgeschäft', area: 'karten', to: '/karten', label: 'Prüfkarten an der Maschine', icon: <LuMonitorSmartphone /> },
  { group: 'Tagesgeschäft', area: 'anlagen', to: '/anlagen', label: 'Anlagen', icon: <LuWrench /> },
  { group: 'Tagesgeschäft', area: 'pruefmittel', to: '/pruefmittel', label: 'Prüfmittel', icon: <LuGauge /> },
  { group: 'Tagesgeschäft', area: 'mass', to: '/mass', label: 'Maßprotokoll', icon: <LuRuler /> },
  { group: 'Problemlösung', area: 'analyse', to: '/analyse', label: '5W & Ishikawa', icon: <LuGitBranch /> },
  { group: 'Problemlösung', area: '8d', to: '/8d', label: '8D-Reports', icon: <LuFileText /> },
  { group: 'Problemlösung', area: 'capa', to: '/capa', label: 'Maßnahmen-Cockpit (CAPA)', icon: <LuListChecks /> },
  { group: 'Problemlösung', area: 'kosten', to: '/kosten', label: 'Fehlerkosten & Einsparungen', icon: <LuEuro /> },
  { group: 'Vorbeugung', area: 'fmea', to: '/fmea', label: 'FMEA-Ordner', icon: <LuTriangleAlert /> },
  { group: 'Projekte & Entwicklung', area: 'projekte', to: '/projekte', label: 'Projekte', icon: <LuFolderKanban /> },
  { group: 'Managementsystem', area: 'struktur', to: '/struktur', label: 'Prozesslandkarte & Organigramm', icon: <LuNetwork /> },
  { group: 'Managementsystem', area: 'risiken', to: '/risiken', label: 'Risiken & Chancen', icon: <LuShieldAlert /> },
  { group: 'Managementsystem', area: 'managementbewertung', to: '/managementbewertung', label: 'Managementbewertung', icon: <LuClipboardCheck /> },
  { group: 'Managementsystem', area: 'audit', to: '/audit', label: 'Audits', icon: <LuShieldCheck /> },
  { group: 'Managementsystem', area: 'checklisten', to: '/checklisten', label: 'Checklisten', icon: <LuSquareCheckBig /> },
  { group: 'Managementsystem', area: 'termine', to: '/termine', label: 'Termine & Fristen', icon: <LuCalendarClock /> },
  { group: 'Managementsystem', area: 'schulungen', to: '/schulungen', label: 'Schulungen & Qualifikationen', icon: <LuGraduationCap /> },
  { group: 'Managementsystem', area: 'dokumente', to: '/dokumente', label: 'Dokumente', icon: <LuFiles /> },
  { group: 'System', area: 'normen', to: '/normen', label: 'Toleranztabellen', icon: <LuScale /> },
  { group: 'System', area: 'fehlerbilder', to: '/fehlerbilder', label: 'Fehlerbild-Katalog', icon: <LuBookOpen /> },
  { group: 'System', area: 'pruefregeln', to: '/pruefregeln', label: 'Prüfregeln & Lagerplätze', icon: <LuTable /> },
  { group: 'System', area: 'artikel', to: '/artikel', label: 'Artikelstamm', icon: <LuBoxes /> },
  { group: 'System', area: 'lieferanten', to: '/lieferanten', label: 'Lieferanten', icon: <LuTruck /> },
  { group: 'System', area: 'auswahllisten', to: '/auswahllisten', label: 'Auswahllisten', icon: <LuListChecks /> },
  { group: 'System', area: 'verwaltung', to: '/verwaltung', label: 'Verwaltung', icon: <LuSettings /> },
];

/** Einfache Ansicht: Das Wichtigste zuerst – der Rest steckt hinter „Mehr Werkzeuge“ (nichts geht verloren, die Startseite zeigt immer alles) */
const CORE = new Set<Area>(['start', 'aufgaben', 'fehler', 'sfm', 'analyse', '8d', 'capa', 'dokumente']);
const navPref = (uid?: string) => { try { return localStorage.getItem(`allican.nav.${uid ?? ''}`); } catch { return null; } };
const setNavPref = (uid: string | undefined, v: 'alle' | 'einfach') => { try { localStorage.setItem(`allican.nav.${uid ?? ''}`, v); } catch { /* privat-Modus */ } };

function isActive(path: string, to: string) {
  return path === to || path.startsWith(to + '/');
}

export function Shell({ children }: { children: ReactNode }) {
  const role = useStore((s) => s.role);
  useStore((s) => s.allowedAreas);
  useStore((s) => s.features);   // ausgeschaltete Module verschwinden sofort aus dem Menü (7a)
  const user = useCurrentUser();
  const company = useStore((s) => s.company);
  const { path } = useRoute();
  const overdue = useStore((s) => allMeasures(s).filter((m) => measureState(m).overdue).length);
  const dept = useStore((s) => s.dept ?? 'QS');
  const lager = useStore((s) => featureOn(s.features, 'pruef_lager'));
  const lbl = (n: { area: Area; label: string }) => areaLabelFor(n.area, lager, n.label);
  const myTasks = useStore((s) => (featureOn(s.features, 'pruef') ? s.orders.filter((o) => isOpen(o) && nextStep(o, ruleOf(s.routingRules, o.cat), locOf(allLocations(s), o.lagerort), featureOn(s.features, 'pruef_lager')).dept === (s.dept ?? 'QS')).length : 0));
  const sfmLate = useStore((s) => s.sfmPoints.filter((p) => !p.closedAt && sfmDue(p, s.measures).late).length);
  const myLate = useStore((s) => { const p = s.me ?? defaultMe(s); return tasksFor(s, p).filter((t) => bucketOf(t) === 'ueberfaellig').length; });
  // Dokumente: eigene offene Lesebestätigungen, für die QM-Leitung zusätzlich wartende Freigaben
  const dokOpen = useStore((s) => { const p = s.me ?? defaultMe(s); return (s.dokumente ?? []).filter((d) => mustRead(s, d, p)).length + (s.role === 'leitung' ? (s.dokumente ?? []).filter((d) => openRev(d)?.status === 'in_pruefung').length : 0); });
  useStore((s) => s.apprenticeships?.length); // Ausbildungspersonen sehen den Eintrag, sobald ihre Lehrlinge geladen sind
  const allowed = NAV.filter((n) => canAccess(role, n.area));
  const tools = allowed.map((n) => ({ area: n.area, to: n.to, label: lbl(n) }));
  const extra = allowed.filter((n) => !CORE.has(n.area));
  const [showAll, setShowAll] = useState(() => navPref(user?.id) === 'alle');
  // Wenig Werkzeuge (z. B. Melder) → nichts verstecken; aktive Seite nie verstecken
  const simple = !showAll && extra.length >= 4;
  const items = simple ? allowed.filter((n) => CORE.has(n.area) || isActive(path, n.to)) : allowed;
  const badge = (area: Area) => {
    if (area === 'capa' && overdue > 0) return <span className="rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white" title="Überfällige Maßnahmen">{overdue}</span>;
    if (area === 'aufgaben' && myLate > 0) return <span className="rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white" title="Meine überfälligen Aufgaben">{myLate}</span>;
    if (area === 'sfm' && sfmLate > 0) return <span className="rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white" title="Überfällige OPL-Punkte">{sfmLate}</span>;
    if (area === 'dokumente' && dokOpen > 0) return <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-amber-950" title="Offene Lesebestätigungen und Freigaben">{dokOpen}</span>;
    if (area === 'pruef' && myTasks > 0) return <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-amber-950" title={`Aufgaben für ${deptLabel(dept)}`}>{myTasks}</span>;
    return null;
  };
  // Handy: vier feste Haupt-Tabs (je nach Rechten) + „Mehr“ mit allen Werkzeugen
  const tabs = MOBILE_TABS.map((t) => allowed.find((n) => n.area === t.area)).filter((n): n is (typeof NAV)[number] => !!n).slice(0, 4);
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => { setMoreOpen(false); }, [path]);
  useEffect(() => { if (!moreOpen) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setMoreOpen(false); }; document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [moreOpen]);
  const moreDot = allowed.some((n) => !tabs.includes(n) && badge(n.area));
  const toggleNav = () => { const v = !showAll; setShowAll(v); setNavPref(user?.id, v ? 'alle' : 'einfach'); };

  return (
    <div className="min-h-screen md:flex">
      {/* Seitenleiste (Desktop) */}
      <aside className="no-print sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-black/5 bg-white/80 backdrop-blur-xl md:flex" aria-label="Hauptnavigation">
        <div className="px-5 pb-4 pt-6">
          <OrgLogo size={40} />
          {orgMeta()?.demoData && <span className="mt-2 inline-block rounded-full bg-orange-100 px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wide text-orange-800" data-testid="demo-badge">Demo-Firma</span>}
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-2">
          {items.map((n, i) => [
            (i === 0 || items[i - 1].group !== n.group) && <div key={'g' + n.group} className={cx('px-3 pb-1 text-[10.5px] font-bold uppercase tracking-wider text-slate-500', i === 0 ? 'pt-1' : 'pt-4')}>{n.group}</div>,
            <Link key={n.to} to={n.to} className={cx('flex items-center gap-3 rounded-xl px-3 py-2 max-xl:min-h-11 text-[13.5px] font-medium transition', isActive(path, n.to) ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25' : 'text-slate-600 hover:bg-black/[0.04]')}>
              <span className="text-lg">{n.icon}</span>
              <span className="flex-1">{lbl(n)}</span>
              {badge(n.area)}
            </Link>,
          ])}
          {extra.length >= 4 && (
            <button type="button" onClick={toggleNav} aria-expanded={!simple} data-testid="nav-more" className="mt-3 flex w-full items-center gap-3 rounded-xl border border-dashed border-slate-300 px-3 py-2 text-left text-[13px] font-semibold text-slate-700 hover:bg-black/[0.04]">
              <LuChevronDown className={cx('text-lg transition', !simple && 'rotate-180')} aria-hidden />
              <span className="flex-1">{simple ? `Mehr Werkzeuge (${allowed.length - items.length})` : 'Weniger anzeigen'}</span>
            </button>
          )}
        </nav>
        <div className="space-y-0.5 border-t border-black/5 px-5 py-3 text-[11px] leading-snug text-slate-500" data-role-hint>{user && <p className="truncate" title={LEVEL_HINT[user.level]}><b className="text-slate-700">{LEVEL_LABEL[user.level]}</b></p>}<p className="truncate text-slate-500" title={`${company?.name ? `${company.name}${company.site ? ' · ' + company.site : ''} · ` : ''}${cloudEnabled ? 'Konten in der Datenbank (EU), Fachdaten noch lokal' : 'Daten lokal im Browser'}`}>{cloudEnabled ? 'Konten in der Datenbank (EU)' : 'Daten lokal im Browser'}</p></div>
      </aside>

      <div className="min-w-0 flex-1">
        <ConnectionBanner />
        {/* Kopfleiste mit Suche und Benutzer-Menü */}
        <div className="no-print sticky top-0 z-30 border-b border-black/5 bg-white/75 backdrop-blur-xl">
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

/** Benutzer-Menü oben rechts: wer ist angemeldet, Profil, Verwaltung, Abmelden */
function UserMenu() {
  const u = useCurrentUser();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { const f = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); }; document.addEventListener('mousedown', f); return () => document.removeEventListener('mousedown', f); }, []);
  // Tastatur: Escape schließt und gibt den Fokus an den Knopf zurück
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && open) { setOpen(false); ref.current?.querySelector('button')?.focus(); } }; document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [open]);
  if (!u) return null;
  const admin = u.level === 'host' || u.level === 'admin';
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="user-menu-panel" data-testid="user-menu" className="flex items-center gap-2 rounded-full border border-slate-200 bg-white py-1 pl-1 pr-2.5 shadow-sm hover:border-slate-300">
        <span className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-extrabold text-white" style={{ background: u.color }}>{initials(u)}</span>
        <span className="hidden text-left leading-tight sm:block"><span className="block text-[13px] font-semibold text-slate-900">{fullName(u)}</span><span className="block text-[10.5px] font-medium text-slate-500">{LEVEL_LABEL[u.level]}</span></span>
        <LuChevronDown className="text-slate-500" />
      </button>
      {open && (
        <div id="user-menu-panel" onBlur={(e) => { if (!ref.current?.contains(e.relatedTarget as Node)) setOpen(false); }} className="absolute right-0 top-full z-50 mt-2 w-72 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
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
