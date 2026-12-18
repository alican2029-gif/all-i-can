import { useMemo, useState, type ReactNode } from 'react';
import { TeamTeaser } from '../components/TeamTeaser';
import {
  LuArrowRight, LuChartColumn, LuFiles, LuCircleCheck, LuClipboardList, LuFileText, LuFolderKanban, LuGitBranch, LuHistory, LuLayoutDashboard,
  LuListChecks, LuListTodo, LuPackageCheck, LuPlus, LuRuler, LuShieldCheck, LuSparkles, LuTriangleAlert, LuUsers, LuWrench, LuGrid3X3, LuGraduationCap, LuNetwork, LuShieldAlert, LuClipboardCheck, LuCalendarClock, LuGauge, LuNotebookPen, LuChevronDown } from 'react-icons/lu';
import { measureState, useStore } from '../lib/store';
import { canAccess, usePerm, type Area } from '../lib/perm';
import { featureOn } from '../lib/featureLogic';
import { aiMode } from '../lib/aiBackend';
import { useCurrentUser } from '../lib/auth';
import { bucketOf, defaultMe, tasksFor } from '../lib/tasks';
import { isOpen } from '../lib/pruefLogic';
import { mustRead } from '../lib/dokLogic';
import { assetAmpel } from '../lib/assetLogic';
import { anomalies, rowsFromDefects } from '../lib/fskLogic';
import { activeEmployees, activeSkills, cellOf } from '../lib/skillLogic';
import { activeProcs, mapHints } from '../lib/mapLogic';
import { ACTION_FROM, activeRisks, currentScore, riskStatus } from '../lib/riskLogic';
import { Link, go } from '../lib/router';
import { isApHigh, withRule } from '../lib/fmeaLogic';
import { type AppState } from '../types';
import { cx, todayISO } from '../lib/util';
import { LogoMark, BRAND } from '../components/Logo';
import { START_TOP_N, pickTop } from '../lib/startLogic';

// =====================================================================================================
// Startseite: freundlicher Einstieg – wer bin ich, was steht heute an, wie hängt alles zusammen?
// =====================================================================================================

type StageKey = 'erkennen' | 'verstehen' | 'loesen' | 'umsetzen' | 'vorbeugen';

/** Farben je Phase – Text immer in dunklem Ton (Kontrast ≥ 4,5:1), Fläche hell */
const TONE: Record<StageKey, { ring: string; dot: string; soft: string; text: string; border: string }> = {
  erkennen: { ring: '#ea580c', dot: 'bg-orange-700', soft: 'bg-orange-50', text: 'text-orange-800', border: 'border-orange-200' },
  verstehen: { ring: '#0284c7', dot: 'bg-sky-700', soft: 'bg-sky-50', text: 'text-sky-800', border: 'border-sky-200' },
  loesen: { ring: '#0d9488', dot: 'bg-teal-700', soft: 'bg-teal-50', text: 'text-teal-800', border: 'border-teal-200' },
  umsetzen: { ring: '#16a34a', dot: 'bg-emerald-700', soft: 'bg-emerald-50', text: 'text-emerald-800', border: 'border-emerald-200' },
  vorbeugen: { ring: '#7c3aed', dot: 'bg-violet-600', soft: 'bg-violet-50', text: 'text-violet-800', border: 'border-violet-200' },
};

const STAGES: { k: StageKey; verb: string; q: string; text: string; areas: Area[] }[] = [
  { k: 'erkennen', verb: 'Erkennen', q: 'Was ist passiert?', text: 'Fehler, Abweichungen und Prüfergebnisse dort festhalten, wo sie entstehen – in der Halle, im Wareneingang, im Shopfloor-Meeting.', areas: ['fehler', 'pruef', 'mass', 'sfm', 'uebergabe', 'anlagen', 'pruefmittel'] },
  { k: 'verstehen', verb: 'Verstehen', q: 'Warum ist es passiert?', text: 'Mit 5-mal-Warum und dem Ishikawa-Diagramm die echte Ursache finden, statt nur das Symptom zu behandeln.', areas: ['analyse'] },
  { k: 'loesen', verb: 'Lösen', q: 'Wie beheben wir es dauerhaft?', text: 'Der 8D-Report führt das Team in 8 Schritten zur Lösung. Daten aus Meldung und Analyse sind schon eingetragen.', areas: ['8d'] },
  { k: 'umsetzen', verb: 'Umsetzen', q: 'Wer macht was bis wann?', text: 'Jede Maßnahme landet im Maßnahmen-Cockpit und bei der verantwortlichen Person – mit Frist und Warnung, wenn sie überfällig wird.', areas: ['capa', 'aufgaben'] },
  { k: 'vorbeugen', verb: 'Vorbeugen', q: 'Wie verhindern wir es künftig?', text: 'Risiken vorab bewerten (FMEA) und mit Pareto und Kennzahlen sehen, wo sich Verbesserung am meisten lohnt.', areas: ['fmea', 'pareto', 'dashboard', 'fsk', 'schulungen'] },
];

interface ModInfo { title: string; icon: ReactNode; what: string; when: string; count?: (s: AppState, me: string) => { n: number; label: string; alert?: boolean } }

const MODS: Partial<Record<Area, ModInfo>> = {
  uebergabe: { title: 'Schichtübergabe', icon: <LuNotebookPen />, what: 'Das digitale Rote Buch: Störungen, Qualität, Sicherheit und Material je Arbeitsplatz an die nächste Schicht – mit Foto, Ampel und Übernahme.', when: 'Am Schichtende und zu Schichtbeginn.', count: (s) => { const n = (s.handoverItems ?? []).filter((i) => i.open && !i.closedAt && !i.removed).length; return { n, label: 'offene Punkte', alert: n > 0 }; } },
  fehler: { title: 'Fehleraufnahme', icon: <LuClipboardList />, what: 'Fehler in einer Minute melden – mit Foto, Sofort-Sperre und Pflichtfeldern. Auch am Handy.', when: 'Ein Teil ist beschädigt, falsch oder wurde reklamiert.', count: (s) => ({ n: s.defects.filter((d) => d.status !== 'freigegeben').length, label: 'offen' }) },
  pruef: { title: 'Prüf-Routing', icon: <LuPackageCheck />, what: 'Sagt beim Wareneingang, wer was wo prüft, und bucht per Scan um.', when: 'Eine neue Lieferung ist angekommen.', count: (s) => ({ n: s.orders.filter(isOpen).length, label: 'in Prüfung' }) },
  mass: { title: 'Maßprotokoll & Toleranztabellen', icon: <LuRuler />, what: 'Maße aus der Zeichnung übernehmen, Toleranz nach Norm nachschlagen, Messwerte mit i.O./n.i.O. bewerten.', when: 'Ein Erstmuster oder Prüfling wird vermessen.', count: (s) => ({ n: s.protocols.filter((p) => p.status !== 'freigegeben').length, label: 'offen' }) },
  fsk: { title: 'Fehlersammelkarte', icon: <LuGrid3X3 />, what: 'Die digitale Strichliste: Fehlerarten je Tag, Schicht oder Ort als Farbkarte, Trendkurve und Warnung bei Ausreißern.', when: 'Vor dem Shopfloor-Meeting oder wenn du wissen willst, ob sich gerade etwas häuft.', count: (s) => { const r = rowsFromDefects(s.defects); return { n: anomalies(r, { measure: 'meldungen', origin: 'intern' }).length, label: 'Trend-Warnungen' }; } },
  anlagen: { title: 'Anlagen', icon: <LuWrench />, what: 'Status jeder Maschine, Wartungsfristen, Defekt melden per Knopf, Kontakte für Reparatur.', when: 'Eine Maschine spinnt oder eine Wartung ist fällig.', count: (s) => ({ n: (s.assets ?? []).filter((a) => a.active && a.kind === 'maschine' && assetAmpel(a).ampel !== 'gruen').length, label: 'gesperrt/fällig' }) },
  pruefmittel: { title: 'Prüfmittel', icon: <LuGauge />, what: 'Kalibrierstatus jedes Prüfmittels, Fristen, Zertifikate – gesperrt, solange es nicht kalibriert ist.', when: 'Du willst wissen, ob ein Messmittel freigegeben ist, oder eine Kalibrierung ist fällig.', count: (s) => ({ n: (s.assets ?? []).filter((a) => a.active && a.kind === 'pruefmittel' && assetAmpel(a).ampel !== 'gruen').length, label: 'gesperrt/fällig' }) },
  sfm: { title: 'Shopfloor-Meeting', icon: <LuUsers />, what: 'Die kurze Runde am Board: Probleme sammeln, Sofortmaßnahme festlegen, dranbleiben.', when: 'Täglich mit den produktionsnahen Teams.', count: (s) => ({ n: s.sfmPoints.filter((p) => !p.closedAt).length, label: 'offene Punkte' }) },
  analyse: { title: '5W & Ishikawa', icon: <LuGitBranch />, what: 'Fünfmal „Warum?“ fragen und mögliche Ursachen nach den 7M ordnen (Mensch, Maschine, Methode …).', when: 'Ein Fehler soll nicht wiederkommen.', count: (s) => ({ n: s.analyses.filter((a) => a.status !== 'freigegeben').length, label: 'in Arbeit' }) },
  '8d': { title: '8D-Reports', icon: <LuFileText />, what: 'Der Standardweg für Reklamationen: von Team und Sofortmaßnahme bis Abschluss – druckfertig für den Kunden.', when: 'Ein Kunde reklamiert oder ein Fehler ist schwerwiegend.', count: (s) => ({ n: s.reports.filter((r) => r.status !== 'freigegeben').length, label: 'in Bearbeitung' }) },
  capa: { title: 'Maßnahmen-Cockpit', icon: <LuListChecks />, what: 'Alle offenen Maßnahmen aus allen Werkzeugen an einem Ort – mit Ampel bei Überfälligkeit.', when: 'Du willst wissen, was noch offen ist und was brennt.', count: (s) => { const n = s.measures.filter((m) => measureState(m).overdue).length; return { n, label: 'überfällig', alert: n > 0 }; } },
  aufgaben: { title: 'Meine Aufgaben', icon: <LuListTodo />, what: 'Deine persönliche Liste: alles, wofür du verantwortlich bist – überfällig, heute, in 14 Tagen.', when: 'Jeden Morgen als Erstes.', count: (s, me) => { const n = tasksFor(s, me).filter((t) => ['ueberfaellig', 'heute'].includes(bucketOf(t))).length; return { n, label: 'heute fällig', alert: n > 0 }; } },
  fmea: { title: 'FMEA', icon: <LuTriangleAlert />, what: 'Risiken bewerten, bevor sie passieren: Bedeutung, Auftreten und Entdeckung ergeben die Aufgabenpriorität (hoch, mittel, niedrig).', when: 'Neuer Prozess, neues Produkt oder nach einem 8D.', count: (s) => { const n = withRule(s.fmea, s.fmeaDocs).filter(isApHigh).length; return { n, label: 'Risiken mit AP hoch', alert: n > 0 }; } },
  pareto: { title: 'Produkt-Pareto', icon: <LuChartColumn />, what: 'Welche wenigen Fehlerbilder machen die meisten Reklamationen aus? Je Quartal und Produktgruppe.', when: 'Quartalsauswertung und Top-5-Maßnahmen.', count: (s) => ({ n: s.defects.filter((d) => d.origin === 'reklamation').length, label: 'Reklamationen' }) },
  dashboard: { title: 'Kennzahlen', icon: <LuLayoutDashboard />, what: 'Trends, Pareto 80/20 und wo Fehler entdeckt werden – das Lagebild auf einen Blick.', when: 'Für Besprechungen und den Wochenblick.' },
  termine: { title: 'Termine & Fristen', icon: <LuCalendarClock />, what: 'Rezertifizierung, Überwachungsaudit, Kundenaudits, Reklamationsfristen und Managementbewertung mit Countdown.', when: 'Du willst wissen, welche Frist als Nächstes fällig ist.', count: (s) => { const t = todayISO(); const n = (s.auditEvents ?? []).filter((e) => !e.done && e.date < t).length; return n ? { n, label: 'überschritten', alert: true } : { n: (s.auditEvents ?? []).filter((e) => !e.done).length, label: 'offen' }; } },
  audit: { title: 'Audits', icon: <LuShieldCheck />, what: 'System-, Prozess- und Produktaudits nach ISO 9001 mit Fragen, Bericht und Auditprogramm.', when: 'Audit planen, durchführen oder Zertifizierung vorbereiten.', count: (s) => { const t = todayISO(); const in30 = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10); return { n: (s.auditEvents ?? []).filter((e) => !e.done && e.date >= t && e.date <= in30).length, label: 'Termine in 30 Tagen' }; } },
  schulungen: { title: 'Schulungen & Qualifikationen', icon: <LuGraduationCap />, what: 'Kompetenzmatrix statt Excel: wer welche Maschine darf, wessen Unterweisung abläuft, Einarbeitung der Neuen in 90 Tagen.', when: 'Schulung planen, Vertretung suchen oder vor dem Audit (ISO 9001, 7.2).', count: (s) => { const k = activeSkills(s); const n = activeEmployees(s).reduce((a, e) => a + k.filter((x) => cellOf(s, e, x).ampel === 'rot').length, 0); return { n, label: 'Lücken', alert: n > 0 }; } },
  struktur: { title: 'Prozesslandkarte & Organigramm', icon: <LuNetwork />, what: 'Wer ist wofür verantwortlich? Prozesse und Rollen einmal eintragen – Landkarte und Organigramm zeichnen sich selbst. Klick auf einen Prozess zeigt SOPs, Fehler und Maßnahmen dazu.', when: 'Neue Mitarbeitende einweisen, Audit vorbereiten oder Verantwortung klären.', count: (s) => { const n = activeProcs(s).length; const crit = mapHints(s).filter((h) => h.level === 'kritisch').length; return { n: crit || n, label: crit ? 'kritische Lücken' : 'Prozesse', alert: crit > 0 }; } },
  risiken: { title: 'Risiken & Chancen', icon: <LuShieldAlert />, what: 'Was kann schiefgehen, was können wir nutzen? 5×5-Risikomatrix mit Maßnahmen, Verantwortlichen und Wirksamkeitsprüfung.', when: 'Neuer Prozess, neues Produkt, neuer Lieferant, nach einem größeren 8D – und im jährlichen Risiko-Workshop.', count: (s) => { const n = activeRisks(s, 'risiko').filter((r) => currentScore(r) >= ACTION_FROM && riskStatus(s, r) === 'offen').length; const all = activeRisks(s, 'risiko').length; return n ? { n, label: 'hohe Risiken ohne Maßnahme', alert: true } : { n: all, label: 'Risiken' }; } },
  managementbewertung: { title: 'Managementbewertung', icon: <LuClipboardCheck />, what: 'Die jährliche Bewertung durch die Geschäftsführung (ISO 9001, 9.3) – stellt sich aus den Live-Daten aller Werkzeuge selbst zusammen, mit Beschlüssen und Freigabe.', when: 'Einmal im Jahr mit der Geschäftsführung, vor dem Zertifizierungsaudit.', count: (s) => { const d = (s.reviews ?? []).find((r) => r.status === 'entwurf'); if (d) return { n: 1, label: `Entwurf ${d.nr} offen` }; const next = (s.auditEvents ?? []).filter((e) => e.type === 'managementreview' && !e.done).sort((a, b) => a.date.localeCompare(b.date))[0]; const days = next ? Math.ceil((new Date(next.date).getTime() - Date.now()) / 86400000) : null; return days === null ? { n: (s.reviews ?? []).filter((r) => r.status === 'freigegeben').length, label: 'freigegeben' } : days < 0 ? { n: -days, label: 'Tage überfällig', alert: true } : { n: days, label: 'Tage bis zum Termin' }; } },
  dokumente: { title: 'Dokumente', icon: <LuFiles />, what: 'Alle gültigen Arbeitsanweisungen, Verfahren und Formblätter an einem Ort – mit Nummer, Revision und Freigabe.', when: 'Du suchst die gültige Anweisung oder willst eine neue schreiben.', count: (s, me) => { const n = (s.dokumente ?? []).filter((d) => mustRead(s, d, me)).length; return n ? { n, label: 'zu lesen', alert: true } : { n: (s.dokumente ?? []).filter((d) => d.revisions.some((r) => r.status === 'gueltig')).length, label: 'gültig' }; } },
  projekte: { title: 'Projekte', icon: <LuFolderKanban />, what: 'Von der Idee bis zum Abschluss: Phasen mit Gates, Lastenheft, Zeitplan und Meilensteine.', when: 'Neues Produkt, neue Anlage oder Verbesserungsprojekt.', count: (s) => ({ n: (s.projects ?? []).filter((p) => p.status === 'aktiv').length, label: 'aktiv' }) },
};

const greeting = () => { const h = new Date().getHours(); return h < 11 ? 'Guten Morgen' : h < 18 ? 'Hallo' : 'Guten Abend'; };

export function StartPage() {
  const s = useStore((x) => x);
  const role = s.role;
  const user = useCurrentUser();
  const perm = usePerm();
  const me = useMemo(() => defaultMe(s), [s]);
  const can = (a: Area) => canAccess(role, a);
  const stages = STAGES.map((st) => ({ ...st, areas: st.areas.filter(can) })).filter((st) => st.areas.length);
  const [sel, setSel] = useState<StageKey>(stages[0]?.k ?? 'erkennen');
  const cur = stages.find((x) => x.k === sel) ?? stages[0];

  const tasks = useMemo(() => tasksFor(s, me), [s, me]);
  const late = tasks.filter((t) => bucketOf(t) === 'ueberfaellig').length;
  const today = tasks.filter((t) => bucketOf(t) === 'heute').length;
  const week = tasks.filter((t) => bucketOf(t) === 'woche').length;
  const stageOpen = (k: StageKey) => (STAGES.find((x) => x.k === k)?.areas.filter(can) ?? []).filter((a) => a !== 'pareto').reduce((n, a) => n + (MODS[a]?.count?.(s, me).n ?? 0), 0);
  const toolCards = useMemo(() => {
    const all: { a: Area; tone?: StageKey; tag: string }[] = [
      ...stages.flatMap((st) => st.areas.map((a) => ({ a, tone: st.k as StageKey | undefined, tag: `${STAGES.findIndex((x) => x.k === st.k) + 1} · ${st.verb}` }))),
      ...(['struktur', 'risiken', 'managementbewertung', 'dokumente', 'audit', 'termine', 'projekte'] as Area[]).filter(can).map((a) => ({ a, tone: undefined, tag: 'Rund um den Kreislauf' })),
    ];
    return all.filter((c) => !!MODS[c.a]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, s.features, s.allowedAreas, s.userLevel]);
  const top = pickTop(role, toolCards.map((c) => c.a));
  const [allTools, setAllTools] = useState(false);
  const shownTools = allTools ? toolCards : top.map((a) => toolCards.find((c) => c.a === a)!);
  const explainKey = `allican.start.explain.${user?.id ?? ''}`;
  const [explainOpen, setExplainOpen] = useState(() => { try { return localStorage.getItem(explainKey) === '1'; } catch { return false; } });
  const toggleExplain = () => { const v = !explainOpen; setExplainOpen(v); try { localStorage.setItem(explainKey, v ? '1' : '0'); } catch { /* privat-Modus */ } };
  const dateLine = new Date().toLocaleDateString('de-AT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <div className="space-y-6" data-testid="start">
      {/* ---------- Begrüßung ---------- */}
      <section className="relative overflow-hidden rounded-[28px] p-6 text-white shadow-pop sm:p-8" style={{ background: `radial-gradient(120% 140% at 0% 0%, ${BRAND.tealLight} 0%, ${BRAND.teal} 55%, #00343b 100%)` }} aria-labelledby="start-title">
        <svg className="pointer-events-none absolute -right-16 -top-10 h-80 w-80 opacity-[0.08]" viewBox="0 0 64 64" aria-hidden><path d="M16 34 L27.5 45.5 L45 22.5" fill="none" stroke="#fff" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" /><circle cx="52" cy="13.2" r="5.2" fill="#fff" /></svg>
        <div className="relative grid gap-6 lg:grid-cols-[1fr_auto] lg:items-end">
          <div>
            <p className="text-sm font-semibold text-teal-50">{dateLine}</p>
            <h1 id="start-title" className="mt-1 text-3xl font-extrabold tracking-tight sm:text-4xl">{greeting()}{user ? `, ${user.firstName}` : ''}<span style={{ color: BRAND.orange }}>.</span></h1>
            <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-teal-50">Ich kann. Alles im Blick. Alles geprüft. Alles verbessert. – Hier siehst du, was heute ansteht und wie die Werkzeuge zusammenspielen.</p>
            <div className="mt-5 flex flex-wrap gap-2">
              {can('fehler') && <button type="button" onClick={() => go('/fehler/neu')} className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2.5 text-sm font-bold text-slate-900 shadow-lg hover:bg-orange-50" data-testid="quick-defect"><span className="flex h-6 w-6 items-center justify-center rounded-full text-white" style={{ background: BRAND.orange }}><LuPlus aria-hidden /></span>Fehler melden</button>}
              {can('sfm') && <Link to="/sfm" className="inline-flex items-center gap-2 rounded-full border border-white/40 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/20"><LuUsers aria-hidden /> {perm.raiseSfm ? 'Shopfloor-Punkt' : 'Shopfloor-Liste'}</Link>}
              {can('pruef') && <Link to="/pruef" className="inline-flex items-center gap-2 rounded-full border border-white/40 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/20"><LuPackageCheck aria-hidden /> Wareneingang</Link>}
            </div>
          </div>
          {can('aufgaben') && (
            <Link to="/aufgaben" className="group block rounded-3xl bg-white/95 p-4 text-slate-900 shadow-xl transition hover:-translate-y-0.5 lg:w-80" data-testid="today-card">
              <div className="flex items-center justify-between"><span className="text-xs font-bold uppercase tracking-wider text-slate-600">Deine Aufgaben</span><LuArrowRight className="text-slate-500 transition group-hover:translate-x-0.5" aria-hidden /></div>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                <TaskNum n={late} label="überfällig" cls={late ? 'bg-red-50 text-red-700' : 'bg-slate-50 text-slate-700'} />
                <TaskNum n={today} label="heute" cls={today ? 'bg-amber-50 text-amber-800' : 'bg-slate-50 text-slate-700'} />
                <TaskNum n={week} label="14 Tage" cls="bg-slate-50 text-slate-700" />
              </div>
              <p className="mt-3 text-xs text-slate-600">{late + today === 0 ? 'Nichts Dringendes – stark!' : 'Tipp: Überfälliges zuerst, dann „heute“.'}</p>
            </Link>
          )}
        </div>
      </section>

      <FirstSteps uid={user?.id} can={can} host={user?.level === 'host' || user?.level === 'admin'} />

      <TeamTeaser />

      {/* ---------- Werkzeuge: Top-6, Rest hinter „Alle Werkzeuge“ ---------- */}
      <section aria-labelledby="tools-title">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2 px-1">
          <div>
            <h2 id="tools-title" className="text-2xl font-extrabold tracking-tight text-slate-900">{allTools ? 'Alle Werkzeuge auf einen Blick' : 'Deine wichtigsten Werkzeuge'}</h2>
            <p className="text-sm text-slate-600">Wozu es da ist, wann du es brauchst – und was gerade offen ist.</p>
          </div>
          {toolCards.length > START_TOP_N && (
            <button type="button" onClick={() => setAllTools(!allTools)} aria-expanded={allTools} data-testid="tools-toggle" className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
              <LuChevronDown className={cx('transition', allTools && 'rotate-180')} aria-hidden />{allTools ? 'Nur die wichtigsten' : `Alle Werkzeuge (${toolCards.length})`}
            </button>
          )}
        </div>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="tools">
          {shownTools.map((c) => <ModCard key={c.a} a={c.a} s={s} me={me} tone={c.tone} tag={c.tag} />)}
        </ul>
      </section>

      {/* ---------- So funktioniert ALL I CAN (Standard: zu, Zustand je Person gemerkt) ---------- */}
      <section className="rounded-[28px] border border-black/5 bg-white shadow-card" data-testid="explain">
        <button type="button" onClick={toggleExplain} aria-expanded={explainOpen} aria-controls="explain-body" data-testid="explain-toggle" className="flex w-full items-center justify-between gap-3 rounded-[28px] px-5 py-4 text-left sm:px-7">
          <span><span className="block text-lg font-extrabold tracking-tight text-slate-900">So funktioniert ALL I CAN</span><span className="block text-sm text-slate-600">Der Kreislauf in fünf Schritten, „Einmal erfasst – überall da“, Ampel, KI-Entwürfe und Audit-Trail.</span></span>
          <LuChevronDown className={cx('shrink-0 text-xl text-slate-600 transition', explainOpen && 'rotate-180')} aria-hidden />
        </button>
        {explainOpen && <div id="explain-body" className="space-y-6 border-t border-slate-100 p-3 sm:p-5">
      {/* ---------- Der Kreislauf ---------- */}
      <section className="p-2 sm:p-3" aria-labelledby="loop-title">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider" style={{ color: BRAND.teal }}>So arbeitet ALL I CAN</p>
            <h2 id="loop-title" className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">Ein Kreislauf – fünf Schritte</h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-600">Jedes Problem läuft durch dieselben fünf Schritte. Was du einmal einträgst, wandert automatisch weiter – niemand muss etwas doppelt schreiben. Tippe auf einen Schritt.</p>
          </div>
        </div>
        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,460px)_1fr] lg:items-center">
          <Loop stages={stages.map((x) => x.k)} sel={cur?.k} onSel={setSel} open={stageOpen} />
          {cur && (
            <div className={cx('rounded-3xl border p-5', TONE[cur.k].soft, TONE[cur.k].border)} data-testid="stage-detail" aria-live="polite">
              <div className="flex items-center gap-3">
                <span className={cx('flex h-10 w-10 items-center justify-center rounded-full text-lg font-extrabold text-white', TONE[cur.k].dot)}>{STAGES.findIndex((x) => x.k === cur.k) + 1}</span>
                <div><h3 className={cx('text-xl font-extrabold', TONE[cur.k].text)}>{cur.verb}</h3><p className="text-sm font-semibold text-slate-700">{cur.q}</p></div>
              </div>
              <p className="mt-3 text-[15px] leading-relaxed text-slate-800">{cur.text}</p>
              <ul className="mt-4 grid gap-2 sm:grid-cols-2">{cur.areas.map((a) => <ModCard key={a} a={a} s={s} me={me} tone={cur.k} compact />)}</ul>
            </div>
          )}
        </div>
        {(can('audit') || can('projekte')) && (
          <div className="mt-6 flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-700">
            <LuShieldCheck className="shrink-0 text-xl" style={{ color: BRAND.teal }} aria-hidden />
            <p className="min-w-0 flex-1"><b>Rund um den Kreislauf:</b> {can('audit') && <><Link to="/audit" className="font-semibold text-brand-700 underline-offset-2 hover:underline">Audits</Link> prüfen, ob das System wirkt</>}{can('audit') && can('projekte') && ' – '}{can('projekte') && <><Link to="/projekte" className="font-semibold text-brand-700 underline-offset-2 hover:underline">Projekte</Link> bringen Neues sauber an den Start</>}.</p>
          </div>
        )}
      </section>

      {/* ---------- Einmal erfasst ---------- */}
      <section className="p-2 sm:p-3" aria-labelledby="flow-title">
        <p className="text-xs font-bold uppercase tracking-wider" style={{ color: BRAND.teal }}>Keine Doppelarbeit</p>
        <h2 id="flow-title" className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">Einmal erfasst – überall da</h2>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">Ein Beispiel: Ein Kratzer an einem Getriebegehäuse wird in der Halle gemeldet. So reisen die Daten durch die App.</p>
        <ol className="mt-5 grid gap-3 md:grid-cols-6" data-testid="flow">
          {[
            ['erkennen', 'Fehlermeldung', 'Artikel, Charge, Fotos, Sperre'],
            ['verstehen', '5W & Ishikawa', 'übernimmt den Fehler – du findest die Ursache'],
            ['loesen', '8D-Reports', 'D1–D4 sind schon ausgefüllt'],
            ['umsetzen', 'Maßnahme', 'mit Verantwortlichem und Frist'],
            ['umsetzen', 'Meine Aufgaben', 'erscheint bei der zuständigen Person'],
            ['vorbeugen', 'FMEA', 'Risiko wird neu bewertet'],
          ].map(([k, t, d], i, arr) => (
            <li key={t} className="relative">
              <div className={cx('h-full rounded-2xl border p-3', TONE[k as StageKey].soft, TONE[k as StageKey].border)}>
                <div className="flex items-center gap-2"><span className={cx('flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold text-white', TONE[k as StageKey].dot)}>{i + 1}</span><span className={cx('text-sm font-extrabold', TONE[k as StageKey].text)}>{t}</span></div>
                <p className="mt-1.5 text-xs leading-snug text-slate-700">{d}</p>
              </div>
              {i < arr.length - 1 && <LuArrowRight aria-hidden className="absolute -right-3 top-1/2 z-10 hidden -translate-y-1/2 rounded-full bg-white text-slate-500 md:block" />}
            </li>
          ))}
        </ol>
      </section>

      {/* ---------- So liest du die App ---------- */}
      <section className="grid gap-3 md:grid-cols-3" aria-label="So liest du die App">
        <Legend icon={<span className="flex gap-1" aria-hidden><i className="h-3 w-3 rounded-full bg-red-500" /><i className="h-3 w-3 rounded-full bg-amber-400" /><i className="h-3 w-3 rounded-full bg-emerald-500" /></span>} title="Die Ampel" text="Rot = offen, Gelb = in Arbeit oder Prüfung, Grün = freigegeben. Steht oben in jedem Werkzeug." />
        <Legend icon={<LuSparkles className="text-amber-600" aria-hidden />} title="KI-Vorschläge" text="Sind immer nur ein Entwurf. Erst wenn du „Prüfen & übernehmen“ klickst, landet etwas im Formular." />
        <Legend icon={<LuHistory style={{ color: BRAND.teal }} aria-hidden />} title="Audit-Trail" text="Jede Änderung wird mit Zeit und Person protokolliert und kann nicht verändert werden – wie ISO 9001 es verlangt." />
      </section>
        </div>}
      </section>
    </div>
  );
}

const TaskNum = ({ n, label, cls }: { n: number; label: string; cls: string }) => (
  <div className={cx('rounded-2xl px-2 py-2', cls)}><div className="text-2xl font-extrabold leading-none">{n}</div><div className="mt-1 text-[11px] font-semibold">{label}</div></div>
);

const Legend = ({ icon, title, text }: { icon: ReactNode; title: string; text: string }) => (
  <div className="rounded-3xl border border-black/5 bg-white p-4 shadow-card"><div className="flex items-center gap-2 text-base font-bold text-slate-900"><span className="text-lg">{icon}</span>{title}</div><p className="mt-1.5 text-sm leading-relaxed text-slate-600">{text}</p></div>
);

function ModCard({ a, s, me, tone, compact, tag }: { a: Area; s: AppState; me: string; tone?: StageKey; compact?: boolean; tag?: string }) {
  const base = MODS[a];
  const lager = featureOn(s.features, 'pruef_lager');
  // Ohne Lagerteil heißt das Prüf-Routing „Wareneingangsprüfung" und kennt weder Scan noch Umbuchung
  const m = base && a === 'pruef' && !lager ? { ...base, title: 'Wareneingangsprüfung', what: 'Sagt beim Wareneingang, wer was prüft, und hält das Ergebnis fest.' } : base;
  if (!m) return null;
  const c = m.count?.(s, me);
  const t = tone ? TONE[tone] : null;
  return (
    <li>
      <Link to={'/' + a} className={cx('group flex h-full flex-col rounded-2xl border bg-white p-4 transition hover:-translate-y-0.5 hover:shadow-card', compact ? 'border-white/80' : 'border-slate-200')} data-mod={a}>
        <div className="flex items-start gap-3">
          <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xl', t ? cx(t.soft, t.text) : 'bg-slate-100 text-slate-700')} aria-hidden>{m.icon}</span>
          <div className="min-w-0 flex-1">
            {tag && <div className={cx('mb-0.5 text-[11px] font-bold uppercase tracking-wider', t ? t.text : 'text-slate-600')}>{tag}</div>}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-bold text-slate-900">{m.title}</span>{c && <span className={cx('rounded-full px-2 py-0.5 text-[11px] font-bold', c.alert ? 'bg-red-600 text-white' : c.n ? 'bg-slate-100 text-slate-700' : 'bg-emerald-50 text-emerald-800')}>{c.n ? `${c.n} ${c.label}` : <><LuCircleCheck className="-mt-0.5 mr-0.5 inline" aria-hidden />alles erledigt</>}</span>}</div>
            <p className="mt-1 text-sm leading-snug text-slate-700">{m.what}</p>
          </div>
        </div>
        {!compact && <p className="mt-3 border-t border-slate-100 pt-2 text-xs text-slate-600"><b className="text-slate-700">Wann?</b> {m.when}</p>}
        <span className="mt-auto inline-flex items-center gap-1 pt-2 text-xs font-bold text-brand-700">Öffnen <LuArrowRight className="transition group-hover:translate-x-0.5" aria-hidden /></span>
      </Link>
    </li>
  );
}

/** Der Kreislauf als Grafik: fünf Stationen auf einem Ring, Pfeile im Uhrzeigersinn */
function Loop({ stages, sel, onSel, open }: { stages: StageKey[]; sel?: StageKey; onSel: (k: StageKey) => void; open: (k: StageKey) => number }) {
  const N = stages.length, C = 200, R = 148;
  const ang = (i: number) => (-90 + (360 / N) * i) * (Math.PI / 180);
  const pt = (a: number, r = R) => [C + r * Math.cos(a), C + r * Math.sin(a)];
  const gap = N > 1 ? (Math.PI * 2) / N * 0.27 : 0;
  return (
    <>
      {/* Grafik ab kleiner Tablet-Breite */}
      <div className="relative mx-auto hidden aspect-square w-full max-w-[460px] sm:block" data-testid="loop">
        <svg viewBox="0 0 400 400" className="absolute inset-0 h-full w-full" aria-hidden>
          <defs>{stages.map((k) => <marker key={k} id={`ah-${k}`} viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill={TONE[k].ring} /></marker>)}</defs>
          <circle cx={C} cy={C} r={R} fill="none" stroke="#eef2f6" strokeWidth="22" />
          {N > 1 && stages.map((k, i) => {
            const a1 = ang(i) + gap, a2 = ang(i + 1) - gap;
            const [x1, y1] = pt(a1), [x2, y2] = pt(a2);
            return <path key={k} d={`M${x1} ${y1} A${R} ${R} 0 0 1 ${x2} ${y2}`} fill="none" stroke={TONE[k].ring} strokeWidth="6" strokeLinecap="round" markerEnd={`url(#ah-${k})`} opacity={sel === k ? 1 : 0.55} />;
          })}
        </svg>
        <div className="absolute left-1/2 top-1/2 flex w-[44%] -translate-x-1/2 -translate-y-1/2 flex-col items-center text-center">
          <LogoMark size={56} />
          <p className="mt-2 text-sm font-extrabold text-slate-900">Ständige Verbesserung</p>
          <p className="mt-0.5 text-[11px] leading-snug text-slate-600">Jede Runde macht den Betrieb ein Stück besser.</p>
        </div>
        {stages.map((k, i) => {
          const [x, y] = pt(ang(i));
          const st = STAGES.find((s) => s.k === k)!;
          const n = open(k);
          return (
            <button key={k} type="button" onClick={() => onSel(k)} aria-pressed={sel === k} data-stage={k}
              className={cx('absolute flex w-[25%] -translate-x-1/2 -translate-y-1/2 flex-col items-center rounded-3xl border-2 bg-white px-2 py-2.5 shadow-card transition hover:scale-[1.04]', sel === k ? 'scale-[1.06] shadow-pop' : 'border-transparent')}
              style={{ left: `${(x / 400) * 100}%`, top: `${(y / 400) * 100}%`, borderColor: sel === k ? TONE[k].ring : undefined }}>
              <span className={cx('flex h-8 w-8 items-center justify-center rounded-full text-sm font-extrabold text-white', TONE[k].dot)}>{STAGES.indexOf(st) + 1}</span>
              <span className={cx('mt-1 text-sm font-extrabold', TONE[k].text)}>{st.verb}</span>
              <span className="text-[11px] font-semibold text-slate-600">{n ? `${n} offen` : 'alles ruhig'}</span>
            </button>
          );
        })}
      </div>
      {/* Handy: senkrechte Schrittfolge */}
      <ol className="space-y-2 sm:hidden" data-testid="loop-mobile">
        {stages.map((k, i) => {
          const st = STAGES.find((s) => s.k === k)!;
          const n = open(k);
          return (
            <li key={k} className="relative">
              <button type="button" onClick={() => onSel(k)} aria-pressed={sel === k} className={cx('flex w-full items-center gap-3 rounded-2xl border-2 bg-white px-3 py-2.5 text-left', sel === k ? '' : 'border-slate-100')} style={{ borderColor: sel === k ? TONE[k].ring : undefined }}>
                <span className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-extrabold text-white', TONE[k].dot)}>{STAGES.indexOf(st) + 1}</span>
                <span className="min-w-0 flex-1"><span className={cx('block font-extrabold', TONE[k].text)}>{st.verb}</span><span className="block text-xs text-slate-600">{st.q}</span></span>
                <span className="text-xs font-semibold text-slate-600">{n ? `${n} offen` : '✓'}</span>
              </button>
              {i < stages.length - 1 && <span aria-hidden className="ml-7 block h-2 w-0.5 bg-slate-200" />}
            </li>
          );
        })}
        <li className="pl-3 text-xs text-slate-600">↺ und wieder von vorn – ständige Verbesserung</li>
      </ol>
    </>
  );
}

/** Erste Schritte: kurze, abhakbare Liste für den ersten Besuch – je Person ausblendbar */
function FirstSteps({ uid, can, host }: { uid?: string; can: (a: Area) => boolean; host: boolean }) {
  const key = `allican.welcome.${uid ?? ''}`;
  const read = (): { hidden?: boolean; done?: string[] } => { try { return JSON.parse(localStorage.getItem(key) ?? '{}'); } catch { return {}; } };
  const [st, setSt] = useState(read);
  const save = (n: { hidden?: boolean; done?: string[] }) => { setSt(n); try { localStorage.setItem(key, JSON.stringify(n)); } catch { /* privat-Modus */ } };
  if (st.hidden) return null;
  const steps = [
    can('fehler') && { id: 'melden', to: '/fehler/neu', t: 'Ein Problem melden', d: 'Dauert eine Minute: Artikel, Foto, kurze Beschreibung. Zum Üben gern mit einem Beispiel.' },
    can('aufgaben') && { id: 'aufgaben', to: '/aufgaben', t: 'Deine Aufgaben ansehen', d: 'Hier landet alles, wofür du verantwortlich bist – nichts geht unter.' },
    can('analyse') && { id: 'weg', to: '/fehler', t: 'Eine Meldung einstufen', d: 'Meldung öffnen und den Weg wählen: sofort erledigt, Ursache + Maßnahme oder 8D-Report.' },
    host && { id: 'team', to: '/verwaltung/benutzer', t: 'Dein Team anlegen', d: 'Kolleginnen und Kollegen bekommen ein eigenes Konto mit passender Rechte-Stufe.' },
    host && aiMode() === 'sim' && { id: 'ki', to: '/verwaltung/integrationen', t: 'Kostenlose lokale KI einschalten', d: 'Mit Ollama auf diesem Rechner – die Vorschläge bleiben immer Entwürfe.' },
  ].filter(Boolean) as { id: string; to: string; t: string; d: string }[];
  if (!steps.length) return null;
  const done = new Set(st.done ?? []);
  return (
    <section className="rounded-[28px] border-2 border-dashed border-orange-300 bg-orange-50/60 p-5 sm:p-6" aria-labelledby="first-title" data-testid="first-steps">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="first-title" className="text-xl font-extrabold tracking-tight text-slate-900">Neu hier? In {steps.length} Schritten startklar</h2>
          <p className="mt-1 text-sm text-slate-700">Du musst nicht alles auf einmal kennen. Fang mit dem ersten Punkt an – der Rest erklärt sich unterwegs. Jedes Werkzeug hat oben eine Kurzanleitung in 3 Punkten.</p>
        </div>
        <button type="button" onClick={() => save({ ...st, hidden: true })} className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50" data-testid="first-hide">Ausblenden</button>
      </div>
      <ol className="mt-4 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {steps.map((x, i) => (
          <li key={x.id}>
            <Link to={x.to} className="flex h-full items-start gap-3 rounded-2xl border border-white bg-white p-3 shadow-card transition hover:-translate-y-0.5" data-first={x.id}>
              <span onClick={() => save({ ...st, done: [...done, x.id] })} className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-extrabold', done.has(x.id) ? 'bg-emerald-700 text-white' : 'bg-orange-700 text-white')}>{done.has(x.id) ? <LuCircleCheck aria-label="erledigt" /> : i + 1}</span>
              <span className="min-w-0" onClick={() => save({ ...st, done: [...done, x.id] })}><span className="block font-bold text-slate-900">{x.t}</span><span className="mt-0.5 block text-xs leading-snug text-slate-700">{x.d}</span></span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
