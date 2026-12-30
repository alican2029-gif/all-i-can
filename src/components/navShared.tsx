// Gemeinsame Datenquelle beider Navigationen (klassisch und Glas-Sidebar) sowie der Handy-Leiste (Paket 0.3):
// Menüpunkte, Rechte (canAccess inkl. Feature-Flags), Beschriftungen und Badges kommen nur von hier.
import type { ReactNode } from 'react';
import { LuBoxes, LuEuro, LuGraduationCap, LuGrid3X3, LuWrench, LuChartColumn, LuClipboardList, LuFileText, LuGitBranch, LuLayoutDashboard, LuHouse, LuListChecks, LuPackageCheck, LuRuler, LuSettings, LuTriangleAlert, LuUsers, LuListTodo, LuShieldCheck, LuFolderKanban, LuFiles, LuMonitorSmartphone, LuNetwork, LuShieldAlert, LuClipboardCheck, LuGauge, LuCalendarClock, LuScale, LuBookOpen, LuTable, LuTruck, LuFootprints, LuNotebookPen, LuSquareCheckBig, LuTrophy, LuRadio, LuSprout } from 'react-icons/lu';
import { deptLabel, locOf, allLocations } from '../lib/masterData';
import { isOpen, nextStep, ruleOf } from '../lib/pruefLogic';
import { measureState, useStore } from '../lib/store';
import { areaLabelFor, canAccess, type Area } from '../lib/perm';
import { featureOn } from '../lib/featureLogic';
import { useRoute } from '../lib/router';
import { sfmDue } from '../lib/sfmLogic';
import { bucketOf, defaultMe, tasksFor } from '../lib/tasks';
import { mustRead, openRev } from '../lib/dokLogic';
import { allMeasures } from '../lib/measureSource';

/** Handy-Leiste: feste Reihenfolge der Haupt-Tabs; fehlt ein Recht, rückt der nächste nach (max. 4) */
export const MOBILE_TABS: { area: Area; label: string }[] = [
  { area: 'start', label: 'Start' }, { area: 'aufgaben', label: 'Aufgaben' }, { area: 'fehler', label: 'Fehler' }, { area: 'dokumente', label: 'Dokumente' },
  { area: 'karten', label: 'Prüfkarten' }, { area: 'pruef', label: 'Wareneingang' }, { area: 'sfm', label: 'Shopfloor' },
];

/** Erfassungsformulare am Handy zeigen keine untere Leiste und keine Suchzeile: Speichern/Abbrechen bleiben die einzige feste Leiste. */
export const isComposePath = (path: string) => /^\/fehler\/neu\/?$/.test(path);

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
  { group: 'Tagesgeschäft', area: 'pruef', to: '/pruef', label: 'Wareneingangsprüfung', icon: <LuPackageCheck /> },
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
export const CORE = new Set<Area>(['start', 'aufgaben', 'fehler', 'sfm', 'analyse', '8d', 'capa', 'dokumente']);

export function isActive(path: string, to: string) {
  return path === to || path.startsWith(to + '/');
}


export type NavItem = (typeof NAV)[number];
export interface NavBadge { n: number; tone: 'red' | 'amber'; title: string }

/** Alles, was Klassisch, Glas-Sidebar und Handy-Leiste brauchen – an genau einer Stelle berechnet */
export function useNavModel() {
  const role = useStore((s) => s.role);
  useStore((s) => s.allowedAreas);
  useStore((s) => s.features);   // ausgeschaltete Module verschwinden sofort aus dem Menü (7a)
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
  const badgeOf = (area: Area): NavBadge | null => {
    if (area === 'capa' && overdue > 0) return { n: overdue, tone: 'red', title: 'Überfällige Maßnahmen' };
    if (area === 'aufgaben' && myLate > 0) return { n: myLate, tone: 'red', title: 'Meine überfälligen Aufgaben' };
    if (area === 'sfm' && sfmLate > 0) return { n: sfmLate, tone: 'red', title: 'Überfällige OPL-Punkte' };
    if (area === 'dokumente' && dokOpen > 0) return { n: dokOpen, tone: 'amber', title: 'Offene Lesebestätigungen und Freigaben' };
    if (area === 'pruef' && myTasks > 0) return { n: myTasks, tone: 'amber', title: `Aufgaben für ${deptLabel(dept)}` };
    return null;
  };
  return { path, allowed, tools, lbl, badgeOf };
}

export const BADGE_CLS = { red: 'bg-red-600 text-white', amber: 'bg-amber-500 text-amber-950' } as const;
