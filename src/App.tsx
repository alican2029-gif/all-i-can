import { useEffect } from 'react';
import { useStore } from './lib/store';
import './lib/supplierRequestStore';
import { AREA_LABEL, canAccess, homeFor, rightsAccess, type Area } from './lib/perm';
import { FEATURE_OFF, FEATURE_OFF_HINT } from './lib/featureLogic';
import { go, useRoute } from './lib/router';
import { GuidePlayer } from './modules/Anleitung';
import { Shell } from './components/Shell';
import { Empty } from './components/ui';
import { DashboardPage } from './modules/Dashboard';
import { FehlerPage } from './modules/Fehler';
import { ReportPage } from './modules/Report8D';
import { ShopfloorPage } from './modules/Shopfloor';
import { AufgabenPage } from './modules/Aufgaben';
import { UebergabePage } from './modules/Uebergabe';
import { StartPage } from './modules/Start';
import { DokumentePage, DokPrint } from './modules/Dokumente';
import { PkCardPrint, WerkerKarten } from './modules/Pruefkarte';
import { ForceChangePage, LoginPage, SetupPage } from './modules/Login';
import { LEGAL_DOCS, LegalPage, type LegalDoc } from './modules/Legal';
import { checkTimeout, currentUser, restoreSession, touch, useSession } from './lib/auth';
import { cloudEnabled } from './lib/db/env';
import { startCloud, useCloud } from './lib/db/cloudAuth';
import { BlockedOrgPage, ChooseOrgPage, CloudLoading, CloudLoginPage, NoOrgPage, SetPasswordPage } from './modules/CloudLogin';
import { PairPage, WerkerBar } from './modules/WerkerLogin';
import { ErrorBoundary } from './components/ErrorBoundary';
import { lazyModule, prefetchLazyModules } from './components/lazyModule';
import { MitmachenPage } from './modules/Mitmachen';

// Schwere und selten genutzte Werkzeuge werden erst beim Öffnen geladen (und im Leerlauf vorab). Kernpfade bleiben im Hauptbündel:
// Start, Kennzahlen, Fehler melden/Liste/Detail, 8D, Aufgaben, Shopfloor, Schichtübergabe, Dokumente, Prüfkarten am Tablet.
const LehrlingePage = lazyModule(() => import('./modules/Lehrlinge').then((m) => m.LehrlingePage));
const AnalysePage = lazyModule(() => import('./modules/Analyse').then((m) => m.AnalysePage));
const Print8D = lazyModule(() => import('./modules/Print8D').then((m) => m.Print8D));
const Print8DKunde = lazyModule(() => import('./modules/Print8DKunde').then((m) => m.Print8DKunde));
const SignPage = lazyModule(() => import('./modules/Unterschriften').then((m) => m.SignPage));
const SignProtocol = lazyModule(() => import('./modules/Unterschriften').then((m) => m.SignProtocol));
const RegelkartenPage = lazyModule(() => import('./modules/Regelkarten').then((m) => m.RegelkartenPage));
const FmeaPage = lazyModule(() => import('./modules/Fmea').then((m) => m.FmeaPage));
const FmeaPrint = lazyModule(() => import('./modules/fmea/Print').then((m) => m.FmeaPrint));
const CapaPage = lazyModule(() => import('./modules/Capa').then((m) => m.CapaPage));
const PruefPage = lazyModule(() => import('./modules/Pruef').then((m) => m.PruefPage));
const MatrixPage = lazyModule(() => import('./modules/Pruef').then((m) => m.MatrixPage));
const ZeugnisPrint = lazyModule(() => import('./modules/Zeugnisse').then((m) => m.ZeugnisPrint));
const MassPage = lazyModule(() => import('./modules/Mass').then((m) => m.MassPage));
const NormenCockpit = lazyModule(() => import('./modules/Mass').then((m) => m.NormenCockpit));
const ParetoPage = lazyModule(() => import('./modules/Pareto').then((m) => m.ParetoPage));
const FaultCatalogPage = lazyModule(() => import('./modules/Pareto').then((m) => m.FaultCatalogPage));
const OplReviewPrintPage = lazyModule(() => import('./modules/OplReview').then((m) => m.OplReviewPrintPage));
const AuditPage = lazyModule(() => import('./modules/Audit').then((m) => m.AuditPage));
const AuditReport = lazyModule(() => import('./modules/Audit').then((m) => m.AuditReport));
const TerminePage = lazyModule(() => import('./modules/Audit').then((m) => m.TerminePage));
const ProjektePage = lazyModule(() => import('./modules/Projekte').then((m) => m.ProjektePage));
const ProjectPrint = lazyModule(() => import('./modules/Projekte').then((m) => m.ProjectPrint));
const VerwaltungPage = lazyModule(() => import('./modules/Verwaltung').then((m) => m.VerwaltungPage));
const ProfilPage = lazyModule(() => import('./modules/Verwaltung').then((m) => m.ProfilPage));
const AuswahllistenPage = lazyModule(() => import('./modules/Auswahllisten').then((m) => m.AuswahllistenPage));
const ArtikelstammPage = lazyModule(() => import('./modules/Artikelstamm').then((m) => m.ArtikelstammPage));
const AktePrintPage = lazyModule(() => import('./modules/Akte').then((m) => m.AktePrintPage));
const LieferantenPage = lazyModule(() => import('./modules/Lieferanten').then((m) => m.LieferantenPage));
const ScorecardPrint = lazyModule(() => import('./modules/Lieferanten').then((m) => m.ScorecardPrint));
const KostenPage = lazyModule(() => import('./modules/Kosten').then((m) => m.KostenPage));
const ChecklistenPage = lazyModule(() => import('./modules/Checklisten').then((m) => m.ChecklistenPage));
const LpaPage = lazyModule(() => import('./modules/Lpa').then((m) => m.LpaPage));
const AnlagenPage = lazyModule(() => import('./modules/Anlagen').then((m) => m.AnlagenPage));
const AssetLabels = lazyModule(() => import('./modules/AnlagenEtiketten').then((m) => m.AssetLabels));
const FehlersammelkartePage = lazyModule(() => import('./modules/Fehlersammelkarte').then((m) => m.FehlersammelkartePage));
const SchulungenPage = lazyModule(() => import('./modules/Schulungen').then((m) => m.SchulungenPage));
const StrukturPage = lazyModule(() => import('./modules/Struktur').then((m) => m.StrukturPage));
const RisikenPage = lazyModule(() => import('./modules/Risiken').then((m) => m.RisikenPage));
const ManagementbewertungPage = lazyModule(() => import('./modules/Managementbewertung').then((m) => m.ManagementbewertungPage));
const ReviewPrint = lazyModule(() => import('./modules/Managementbewertung').then((m) => m.ReviewPrint));
const BetreiberPage = lazyModule(() => import('./modules/Betreiber').then((m) => m.BetreiberPage));
const TeamBoardPage = lazyModule(() => import('./modules/TeamBoard').then((m) => m.TeamBoardPage));
const LiveSitzungenPage = lazyModule(() => import('./modules/LiveSitzungen').then((m) => m.LiveSitzungenPage));
const QaBeamerPage = lazyModule(() => import('./modules/QaBeamer').then((m) => m.QaBeamerPage));

export default function App() {
  const hasUsers = useStore((s) => (s.users?.length ?? 0) > 0);
  const session = useSession();
  useEffect(() => { restoreSession(); }, []);
  useEffect(() => { if (session) prefetchLazyModules(); }, [!!session]);
  // Aktivität merken, bei Inaktivität automatisch abmelden
  useEffect(() => {
    const on = () => touch();
    ['pointerdown', 'keydown', 'scroll'].forEach((e) => window.addEventListener(e, on, { passive: true }));
    const t = setInterval(() => checkTimeout(), 30000);
    return () => { ['pointerdown', 'keydown', 'scroll'].forEach((e) => window.removeEventListener(e, on)); clearInterval(t); };
  }, []);
  const user = session ? currentUser() : null;
  const { parts } = useRoute();
  // Impressum, Datenschutz, Lizenzen: immer erreichbar, auch ohne Anmeldung
  if (LEGAL_DOCS.includes(parts[0] as LegalDoc)) return <LegalPage doc={parts[0] as LegalDoc} />;
  // Beitritt zu einer Live-Sitzung (4b): ohne Konto, ohne Datenbankzugriff – spricht nur mit /api/live/*
  if (parts[0] === 'mitmachen') return <MitmachenPage code={parts[1]} />;
  if (cloudEnabled) return <CloudApp />;
  if (!hasUsers) return <SetupPage />;
  if (!user) return <LoginPage />;
  if (user.mustChange) return <ForceChangePage />;
  return <Routed />;
}

/** Mit Supabase (AP 1b): Anmeldung, Firmenwahl, Betreiber-Seite; danach dieselbe App wie lokal */
function CloudApp() {
  const cs = useCloud();
  const session = useSession();
  const { parts } = useRoute();
  useEffect(() => { void startCloud(); }, []);
  if (cs.phase === 'init') return <CloudLoading />;
  // Tablet koppeln (AP 5h): auch aus einer bestehenden Anmeldung heraus (Gerät wird dann zum Tablet)
  if (parts[0] === 'geraet' && (parts[1] ?? '').startsWith('koppeln')) return <PairPage />;
  if (cs.phase === 'signedOut') return <CloudLoginPage />;
  if (cs.phase === 'setPassword') return <SetPasswordPage />;
  if (parts[0] === 'betreiber') return <BetreiberPage />;
  if (cs.phase === 'chooseOrg') return <ChooseOrgPage />;
  if (cs.phase === 'noOrg') return <NoOrgPage />;
  if (cs.phase === 'blocked') return <BlockedOrgPage />;   // #/betreiber steht weiter oben und bleibt immer erreichbar
  const user = session ? currentUser() : null;
  if (!user) return <CloudLoading />;
  return <><Routed /><WerkerBar /></>;
}

function Routed() {
  const role = useStore((s) => s.role);
  useStore((s) => s.userLevel);
  useStore((s) => s.allowedAreas);
  useStore((s) => s.features);
  const { parts } = useRoute();
  const area = (parts[0] || '') as Area;
  const param = parts[1];
  const allowed = area && canAccess(role, area);
  // Modul der Firma ausgeschaltet (7a), obwohl die Person den Bereich sonst öffnen dürfte: verständliche Seite statt stiller Umleitung
  const moduleOff = !!area && !allowed && rightsAccess(role, area);

  // Seitenwechsel: immer oben beginnen (Hash-Routen scrollen sonst nicht zurück). Reiter innerhalb einer Seite (parts[2]) bleiben ausgenommen.
  useEffect(() => { window.scrollTo(0, 0); }, [area, param]);

  // Nicht erlaubte Bereiche sofort auf die Startseite der Rolle umleiten
  useEffect(() => {
    if (!area || (!allowed && !moduleOff)) go(homeFor(role));
  }, [area, allowed, moduleOff, role]);

  if (moduleOff) return <Shell><div data-testid="module-off" className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm"><h1 className="text-lg font-extrabold text-slate-900">{AREA_LABEL[area] ?? area}</h1><p className="mt-2 text-sm font-semibold text-slate-800">{FEATURE_OFF}</p><p className="mt-1 text-sm text-slate-600">{FEATURE_OFF_HINT}</p><a href="#/start" className="mt-4 inline-block rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white">Zur Startseite</a></div></Shell>;
  if (!allowed) return <Shell><Empty>Weiterleitung …</Empty></Shell>;

  // Druckansicht ohne Rahmen
  if (area === '8d' && parts[2] === 'druck' && param) return <Print8D id={param} />;
  if (area === '8d' && parts[2] === 'kunde' && parts[3] === 'druck' && param) return <Print8DKunde id={param} version={parts[4]} />;

  if (area === 'sfm' && param === 'jourfixe' && parts[2] === 'druck') return <OplReviewPrintPage daysRaw={parts[3]} areaRaw={parts[4]} />;
  if (area === 'fmea' && parts[2] === 'bericht' && param) return <FmeaPrint id={param} />;
  if (area === 'audit' && parts[2] === 'bericht' && param) return <AuditReport id={param} />;
  if ((area === 'artikel' || area === 'lieferanten') && parts[2] === 'akte' && parts[3] === 'druck' && param) return <AktePrintPage kind={area === 'artikel' ? 'artikel' : 'lieferant'} id={param} />;
  if (area === 'lieferanten' && parts[2] === 'scorecard' && param) return <ScorecardPrint id={param} />;
  if (area === 'pruef' && param === 'zeugnisse' && parts[2] && parts[3] === 'druck') return <ZeugnisPrint id={parts[2]} />;
  if (area === 'projekte' && param && parts[2] === 'druck' && ['lastenheft', 'pflichtenheft', 'steckbrief'].includes(parts[3] ?? '')) return <ProjectPrint id={param} doc={parts[3] as 'lastenheft' | 'pflichtenheft' | 'steckbrief'} />;

  if (area === 'schulungen' && param === 'unterschrift' && parts[2]) return <SignPage id={parts[2]} />;
  if (area === 'schulungen' && param === 'protokoll' && parts[2]) return <SignProtocol id={parts[2]} />;
  if (area === 'dokumente' && param && parts[2] === 'druck') return <DokPrint id={param} rev={parts[3]} />;
  if (area === 'dokumente' && param && parts[2] === 'karte') return <PkCardPrint id={param} rev={parts[3]} />;

  if (area === 'managementbewertung' && param && parts[2] === 'bericht') return <ReviewPrint id={param} />;
  if ((area === 'anlagen' || area === 'pruefmittel') && param === 'etiketten') return <AssetLabels kind={area === 'pruefmittel' ? 'pruefmittel' : 'maschine'} preset={parts[2]} />;

  // Beamer-Ansicht der Q&A (4e-1): ohne Navigation und ohne Moderation
  if (area === 'live' && param === 'beamer') return <QaBeamerPage id={parts[2]} code={parts[3]} base={parts[4]} />;

  // Werker-Ansicht: Vollbild am Tablet, ohne Navigation
  // Bildanleitung am Tablet (AP 5d): /karten/<Arbeitsplatz>/anleitung/<Dokument>
  if (area === 'karten' && param && parts[2] === 'anleitung' && parts[3]) return <GuidePlayer id={parts[3]} machine={decodeURIComponent(param)} />;
  if (area === 'karten') return <WerkerKarten param={param} />;

  return (
    <Shell>
      <ErrorBoundary resetKey={`${area}/${param ?? ''}/${parts[2] ?? ''}`}>
      {area === 'start' && <StartPage />}
      {area === 'dashboard' && (param === 'regelkarten' ? <RegelkartenPage /> : <DashboardPage />)}
      {area === 'team' && <TeamBoardPage />}
      {area === 'live' && <LiveSitzungenPage />}
      {area === 'lehrlinge' && <LehrlingePage param={param} sub={parts[2]} />}
      {area === 'fsk' && <FehlersammelkartePage />}
      {area === 'schulungen' && <SchulungenPage param={param} sub={parts[2]} />}
      {area === 'struktur' && <StrukturPage param={param} sub={parts[2]} />}
      {area === 'risiken' && <RisikenPage param={param} sub={parts[2]} />}
      {area === 'managementbewertung' && <ManagementbewertungPage key={param ?? ''} param={param} />}
      {area === 'fehler' && <FehlerPage param={param} />}
      {area === 'analyse' && <AnalysePage param={param} />}
      {area === '8d' && <ReportPage param={param} />}
      {area === 'fmea' && <FmeaPage param={param} sub={parts[2]} />}
      {area === 'capa' && <CapaPage />}
      {area === 'aufgaben' && <AufgabenPage />}
      {area === 'audit' && <AuditPage param={param} />}
      {area === 'termine' && <TerminePage />}
      {area === 'projekte' && <ProjektePage param={param} tab={parts[2]} />}
      {area === 'sfm' && <ShopfloorPage param={param} sub={parts[2]} rest={parts.slice(3)} />}
      {area === 'pruef' && <PruefPage param={param} sub={parts[2]} sub2={parts[3]} />}
      {area === 'mass' && <MassPage param={param} />}
      {area === 'pareto' && <ParetoPage key={param ?? ''} param={param} />}
      {area === 'normen' && <NormenCockpit />}
      {area === 'fehlerbilder' && <FaultCatalogPage />}
      {area === 'pruefregeln' && <MatrixPage />}
      {area === 'dokumente' && <DokumentePage param={param} sub={parts[2]} />}
      {area === 'anlagen' && <AnlagenPage key={'a' + (param ?? '')} kind="maschine" param={param} sub={parts[2]} />}
      {area === 'pruefmittel' && <AnlagenPage key={'p' + (param ?? '')} kind="pruefmittel" param={param} sub={parts[2]} />}
      {area === 'artikel' && <ArtikelstammPage param={param} sub={parts[2]} />}
      {area === 'lieferanten' && <LieferantenPage param={param} sub={parts[2]} />}
      {area === 'kosten' && <KostenPage param={param} />}
      {area === 'checklisten' && <ChecklistenPage key={param ?? ''} param={param} />}
      {area === 'lpa' && <LpaPage key={param ?? ''} param={param} />}
      {area === 'uebergabe' && <UebergabePage param={param} sub={parts[2]} />}
      {area === 'auswahllisten' && <AuswahllistenPage param={param} />}
      {area === 'verwaltung' && <VerwaltungPage tab={param} />}
      {area === 'profil' && <ProfilPage />}
      </ErrorBoundary>
    </Shell>
  );
}
