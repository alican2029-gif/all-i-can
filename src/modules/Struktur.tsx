// Prozesslandkarte & Organigramm: Diagramme werden aus den Daten berechnet (kein Zeichnen, kein Verschieben).
// Klick auf einen Prozess → Drill-down mit allem, was in der App dazu existiert (SOPs, Prüfkarten, Fehler, Maßnahmen, Audits, Anlagen, Qualifikation).
// Klick auf eine Rolle → Stelle, Inhaber, Vertretung, Unterstellte, verantwortete Prozesse. KI-Vorlagen-Generator erstellt eine Startstruktur.
import { useMemo, useState, type ReactNode } from 'react';
import {
  LuArrowLeft, LuArrowRight, LuBadgeCheck, LuBuilding2, LuCircleAlert, LuClipboardCheck, LuFactory, LuFileText, LuGauge, LuGraduationCap, LuHistory, LuLink,
  LuListTree, LuNetwork, LuPencil, LuPlus, LuSearch, LuSparkles, LuStamp, LuTriangleAlert, LuTurtle, LuUser, LuUsers, LuWandSparkles, LuWrench,
} from 'react-icons/lu';
import { type AppState, type MapProcType, type OrgRole } from '../types';
import { useStore } from '../lib/store';
import { canAccess, usePerm, type Area } from '../lib/perm';
import { go, Link } from '../lib/router';
import { toast } from '../lib/toast';
import { cx, fmtDate, fmtDateTime } from '../lib/util';
import { PersonList, PersonNote } from '../components/PersonField';
import { AREAS } from '../lib/auditCatalog';
import { DOK_STATE_LABEL, dokState } from '../lib/dokLogic';
import { assetAmpel, assetBase } from '../lib/assetLogic';
import {
  TYPE_LABEL, TYPE_ORDER, TYPE_SHORT, activeRoles, activeUnits, mapGraph, mapHints, mapState, orgGraph, ownerLabel, procNr, processLinks, processesOfRole, procsOfType,
  roleOf, currentStructureHash, templateGraph, checkTemplate, layoutOrg, unitOf, type MapHint, type MapTemplate,
} from '../lib/mapLogic';
import { actM, descendants, emptyProc, emptyRole, emptyUnit, freeDepartments, procBlockers, releaseBlockers, roleBlockers, unitBlockers, type ProcDraft, type RoleDraft, type UnitDraft } from '../lib/mapStore';
import { aiMapTemplate } from '../lib/mapAi';
import { aiMode, AI_SHORT } from '../lib/aiBackend';
import { ToolFrame } from '../components/ToolFrame';
import { AuditCompact } from '../components/AuditTrail';
import { Drawer } from '../components/Drawer';
import { MapSvg, OrgSvg, Zoomable, unitColor } from '../components/MapCanvas';
import { Btn, Card, Collapsible, Dialog, Empty, Notice } from '../components/ui';
import { pickLabels } from '../lib/picklists';
import { TurtleView } from './Turtle';

const STEPS: [string, string, string] = [
  'Ersetzt Visio & Co.: Die Prozesslandkarte (ISO 9001, 4.4) und das Organigramm (5.3) entstehen automatisch aus den eingetragenen Prozessen und Rollen – niemand zeichnet Kästchen oder Pfeile.',
  'Je Prozess: Name, Art (Führung / Kern / Unterstützung), verantwortliche Rolle, Zweck, Input/Output, Kennzahl und Verknüpfungen (Fehlerorte, Teams, Dokumente). Je Rolle: Abteilung, Vorgesetzte, Inhaber, Vertretung. Für den Start: KI-Vorlage aus einer Beschreibung des Unternehmens.',
  'Die Diagramme ordnen sich selbst an. Ein Klick auf einen Prozess zeigt alles, was in der App dazu existiert. Die QM-Leitung gibt den Stand frei (SHA-256); jede spätere Änderung macht ihn wieder zum Entwurf. Alles im Audit-Trail.',
];
const TABS = [{ k: 'karte', t: 'Prozesslandkarte', I: LuNetwork }, { k: 'turtle', t: 'Turtle', I: LuTurtle }, { k: 'organigramm', t: 'Organigramm', I: LuListTree }, { k: 'vorlage', t: 'KI-Vorlage', I: LuWandSparkles }] as const;
type Tab = (typeof TABS)[number]['k'];
const inp = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm';
const lbl = 'mb-1 block text-xs font-semibold text-slate-700';
const KPI_KEY = 'allican.struktur.kpi';
const LEVEL_CLS: Record<MapHint['level'], string> = { kritisch: 'border-red-300 bg-red-50', warnung: 'border-amber-300 bg-amber-50', hinweis: 'border-slate-200 bg-white' };
const LEVEL_TAG: Record<MapHint['level'], string> = { kritisch: 'bg-red-600 text-white', warnung: 'bg-amber-300 text-amber-950', hinweis: 'bg-slate-200 text-slate-800' };

export function StrukturPage({ param, sub }: { param?: string; sub?: string }) {
  const s = useStore((x) => x);
  const perm = usePerm();
  const tab: Tab = (TABS.some((t) => t.k === param) ? param : 'karte') as Tab;
  const st = mapState(s);
  const hints = useMemo(() => mapHints(s), [s]);
  const [procDlg, setProcDlg] = useState<{ id?: string; draft: ProcDraft } | null>(null);
  const setTab = (t: Tab) => go(`/struktur${t === 'karte' ? '' : `/${t}`}`);
  const proc = tab === 'karte' && sub ? (s.mapProcesses ?? []).find((p) => p.id === sub && p.active) : undefined;
  const role = tab === 'organigramm' && sub ? (s.orgRoles ?? []).find((r) => r.id === sub && r.active) : undefined;
  const takeHint = (h: MapHint) => {
    if (h.add) { setProcDlg({ draft: { ...emptyProc(h.add.type), name: h.add.name, purpose: h.add.purpose } }); return; }
    if (h.procId) go(`/struktur/karte/${h.procId}`);
    else if (h.roleId) go(`/struktur/organigramm/${h.roleId}`);
    else if (h.id === 'leer') setTab('vorlage');
  };
  const status = st.state === 'aktuell' ? 'freigegeben' : st.state === 'geaendert' ? 'in_pruefung' : 'offen';
  const statusLabel = st.state === 'aktuell' ? `Stand ${st.last!.version} freigegeben` : st.state === 'geaendert' ? `Entwurf · Änderungen seit Stand ${st.last!.version}` : 'nicht freigegeben';
  return (
    <ToolFrame title="Prozesslandkarte & Organigramm" icon={<LuNetwork />} subtitle="Unternehmensstruktur nach ISO 9001 – automatisch aus den Daten gezeichnet" steps={STEPS} onExport={() => window.print()}
      status={status} statusLabel={statusLabel} ai={<MapAi hints={hints} onTake={takeHint} onTemplate={() => setTab('vorlage')} />}>
      <div className="no-print flex gap-1 overflow-x-auto rounded-2xl bg-slate-100 p-1" role="tablist" aria-label="Ansicht">
        {TABS.map((t) => <button key={t.k} type="button" role="tab" aria-selected={tab === t.k} onClick={() => setTab(t.k)} data-testid={`st-tab-${t.k}`}
          className={cx('flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 py-2.5 text-sm font-bold transition', tab === t.k ? 'bg-white text-brand-800 shadow' : 'text-slate-700 hover:bg-white/60')}><t.I aria-hidden /> {t.t}</button>)}
      </div>
      {st.state !== 'aktuell' && tab !== 'vorlage' && (
        <div className="hidden print:block print:text-center print:text-xl print:font-black print:tracking-widest print:text-slate-400">ENTWURF – NICHT FREIGEGEBEN</div>
      )}
      {tab === 'karte' && <MapTab s={s} onNew={(t) => setProcDlg({ draft: emptyProc(t) })} />}
      {tab === 'turtle' && <TurtleView s={s} id={sub} />}
      {tab === 'organigramm' && <OrgTab s={s} />}
      {tab === 'vorlage' && <TemplateTab s={s} />}
      {proc && <ProcDrawer s={s} id={proc.id} onClose={() => go('/struktur')} onEdit={() => setProcDlg({ id: proc.id, draft: { name: proc.name, type: proc.type, ownerRoleId: proc.ownerRoleId, purpose: proc.purpose, input: proc.input, output: proc.output, kpi: proc.kpi, docIds: proc.docIds, locations: proc.locations, teams: proc.teams, auditAreas: proc.auditAreas } })} />}
      {role && <RoleDrawer s={s} r={role} onClose={() => go('/struktur/organigramm')} />}
      {procDlg && perm.editDok && <ProcDialog s={s} init={procDlg} onClose={() => setProcDlg(null)} />}
    </ToolFrame>
  );
}

// =====================================================================================================
// Reiter 1: Prozesslandkarte
// =====================================================================================================
function MapTab({ s, onNew }: { s: AppState; onNew: (t: MapProcType) => void }) {
  const perm = usePerm();
  const [kpi, setKpi] = useState(() => { try { return localStorage.getItem(KPI_KEY) === '1'; } catch { return false; } });
  const toggleKpi = () => setKpi((v) => { try { localStorage.setItem(KPI_KEY, v ? '0' : '1'); } catch { /* egal */ } return !v; });
  const g = useMemo(() => mapGraph(s, { addTiles: perm.editDok, badges: kpi }), [s, perm.editDok, kpi]);
  const total = TYPE_ORDER.reduce((n, t) => n + procsOfType(s, t).length, 0);
  const st = mapState(s);
  return (
    <>
      <Card>
        <div className="no-print mb-3 flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-800">
            <input type="checkbox" checked={kpi} onChange={toggleKpi} className="h-4 w-4 accent-brand-700" data-testid="map-kpi" />
            <LuGauge aria-hidden /> Kennzahlen einblenden <span className="font-normal text-slate-600">(Fehler 30 Tage, Dokumente, überfällige Maßnahmen)</span>
          </label>
          {perm.editDok && <Btn small variant="soft" icon={<LuPlus />} className="ml-auto" onClick={() => onNew('kern')} data-testid="map-new">Neuer Prozess</Btn>}
        </div>
        {!total ? (
          <Empty>Noch keine Prozesse. <button type="button" className="font-semibold text-brand-700 underline" onClick={() => go('/struktur/vorlage')}>Mit dem KI-Vorlagen-Generator starten</button>{perm.editDok && <> oder <button type="button" className="font-semibold text-brand-700 underline" onClick={() => onNew('kern')}>ersten Prozess anlegen</button></>}.</Empty>
        ) : (
          <Zoomable width={g.width} height={g.height} label="Prozesslandkarte" testId="map-box" minFit={0.5}>
            {(z) => <MapSvg graph={g} zoom={z} label={`Prozesslandkarte, ${total} Prozesse`} onOpen={(id) => go(`/struktur/karte/${id}`)} onAdd={perm.editDok ? (t) => onNew(t as MapProcType) : undefined} />}
          </Zoomable>
        )}
        <p className="mt-2 text-xs text-slate-600">Klick auf einen Prozess zeigt alles, was dazu in der App existiert. Die Anordnung ergibt sich aus Art und Reihenfolge – im Prozess mit ← → verschieben.</p>
        <div className="hidden print:mt-2 print:block print:text-xs">{st.last ? `Stand ${st.last.version} · freigegeben ${fmtDateTime(st.last.at)} von ${st.last.by} · SHA-256 ${st.last.hash}` : 'Nicht freigegeben'}{st.state === 'geaendert' ? ' · seither geändert (Entwurf)' : ''}</div>
      </Card>
      <Collapsible title={<span className="inline-flex items-center gap-2"><LuListTree aria-hidden /> Prozessliste (Textansicht)</span>}>
        {TYPE_ORDER.map((t) => (
          <div key={t} className="mb-3">
            <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-700">{TYPE_LABEL[t]}</h3>
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200" data-testid="map-list">
              {procsOfType(s, t).map((p) => { const o = ownerLabel(s, p); return (
                <li key={p.id}><Link to={`/struktur/karte/${p.id}`} className="flex flex-wrap items-baseline gap-2 px-3 py-2 text-sm hover:bg-slate-50"><b className="w-8 text-brand-800">{procNr(s, p)}</b><span className="font-semibold text-slate-900">{p.name}</span><span className="text-slate-600">· {o.role}{o.holder ? ` | ${o.holder}` : ''}</span></Link></li>
              ); })}
              {!procsOfType(s, t).length && <li className="px-3 py-2 text-sm text-slate-600">– keine –</li>}
            </ul>
          </div>
        ))}
      </Collapsible>
      <ReleaseCard s={s} />
    </>
  );
}

function ReleaseCard({ s }: { s: AppState }) {
  const perm = usePerm();
  const st = mapState(s);
  const [open, setOpen] = useState(false);
  const rels = [...(s.mapReleases ?? [])].sort((a, b) => b.version - a.version);
  return (
    <Card title="Freigabe & Versionen" icon={<LuStamp />} right={perm.approve && st.state !== 'aktuell' ? <Btn small variant="success" className="no-print" icon={<LuBadgeCheck />} onClick={() => setOpen(true)} data-testid="map-release">Stand freigeben</Btn> : undefined}>
      <div className={cx('rounded-xl border p-3 text-sm', st.state === 'aktuell' ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : st.state === 'geaendert' ? 'border-amber-300 bg-amber-50 text-amber-950' : 'border-red-200 bg-red-50 text-red-900')} data-testid="map-state" data-state={st.state}>
        {st.state === 'aktuell' && <>Gültig ist <b>Stand {st.last!.version}</b> vom {fmtDateTime(st.last!.at)} ({st.last!.by}). Prüfsumme stimmt mit den Daten überein.</>}
        {st.state === 'geaendert' && <><b>Entwurf:</b> Seit Stand {st.last!.version} ({fmtDate(st.last!.at)}) wurde etwas geändert. Ausdrucke tragen „ENTWURF“, bis die QM-Leitung neu freigibt.</>}
        {st.state === 'keine' && <><b>Noch nicht freigegeben.</b> Erst nach der Freigabe durch die QM-Leitung gilt die Landkarte als gelenkte Information (ISO 9001, 7.5).</>}
      </div>
      {!perm.approve && st.state !== 'aktuell' && <p className="mt-2 text-xs text-slate-600">Freigeben darf die QM-Leitung (Stufe „Bearbeiten & Freigeben“).</p>}
      {rels.length > 0 && (
        <div className="mt-3 max-w-full overflow-x-auto"><table className="w-full text-left text-sm">
          <thead><tr className="text-xs text-slate-600"><th className="py-1 pr-2 font-semibold">Stand</th><th className="pr-2 font-semibold">Freigabe</th><th className="pr-2 font-semibold">Inhalt</th><th className="hidden font-semibold sm:table-cell">SHA-256</th></tr></thead>
          <tbody>{rels.map((r) => <tr key={r.id} className="border-t border-slate-100 align-top"><td className="py-1.5 pr-2 font-bold">{r.version}</td><td className="pr-2">{fmtDate(r.at)}<br /><span className="text-xs text-slate-600">{r.by}</span></td><td className="pr-2">{r.note}<br /><span className="text-xs text-slate-600">{r.processes} Prozesse · {r.roles} Rollen</span></td><td className="hidden font-mono text-[11px] text-slate-600 sm:table-cell">{r.hash.slice(0, 16)}…</td></tr>)}</tbody>
        </table></div>
      )}
      {open && <ReleaseDialog onClose={() => setOpen(false)} />}
    </Card>
  );
}

function ReleaseDialog({ onClose }: { onClose: () => void }) {
  const [note, setNote] = useState('');
  const s = useStore((x) => x);
  const bl = releaseBlockers();
  const hash = currentStructureHash(s);
  return (
    <Dialog label="Stand freigeben" onClose={onClose}>
      <h2 className="mb-1 text-lg font-bold">Prozesslandkarte & Organigramm freigeben</h2>
      <p className="mb-3 text-sm text-slate-700">Der aktuelle Stand wird mit SHA-256 eingefroren. Jede spätere Änderung macht ihn wieder zum Entwurf.</p>
      {bl.length > 0 && <Notice kind="err"><b>Freigabe gesperrt:</b><ul className="mt-1 list-disc pl-5">{bl.map((b) => <li key={b}>{b}</li>)}</ul></Notice>}
      <label className="mt-3 block"><span className={lbl}>Was hat sich geändert? *</span><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className={inp} placeholder="z. B. Erstfreigabe nach Managementbewertung 2026" data-testid="map-release-note" /></label>
      <p className="mt-2 font-mono text-[11px] text-slate-600">SHA-256: {hash || 'wird nach dem Speichern vom Server berechnet'}</p>
      <div className="mt-4 flex gap-2">
        <Btn variant="success" icon={<LuBadgeCheck />} disabled={bl.length > 0 || note.trim().length < 10} onClick={() => { if (actM.release(note)) { toast('Stand freigegeben.'); onClose(); } }} data-testid="map-release-save">Freigeben</Btn>
        <Btn variant="secondary" onClick={onClose}>Abbrechen</Btn>
      </div>
    </Dialog>
  );
}

// ---------- Drill-down Prozess ----------
function ProcDrawer({ s, id, onClose, onEdit }: { s: AppState; id: string; onClose: () => void; onEdit: () => void }) {
  const perm = usePerm();
  const p = (s.mapProcesses ?? []).find((x) => x.id === id)!;
  const l = useMemo(() => processLinks(s, p), [s, p]);
  const o = ownerLabel(s, p);
  const r = roleOf(s, p.ownerRoleId);
  const list = procsOfType(s, p.type);
  const idx = list.findIndex((x) => x.id === id);
  const [retire, setRetire] = useState(false);
  const may = (a: Area) => canAccess(s.role, a) && (!s.allowedAreas || s.allowedAreas.includes(a));
  const tile = (label: string, v: number, tone: 'red' | 'amber' | 'plain', I: typeof LuGauge) => (
    <div className={cx('rounded-xl border p-2.5', tone === 'red' && v ? 'border-red-200 bg-red-50' : tone === 'amber' && v ? 'border-amber-200 bg-amber-50' : 'border-slate-200 bg-white')}>
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700"><I aria-hidden /> {label}</div>
      <div className={cx('text-2xl font-black tabular-nums', tone === 'red' && v ? 'text-red-700' : tone === 'amber' && v ? 'text-amber-800' : 'text-slate-900')}>{v}</div>
    </div>
  );
  return (
    <Drawer label={`Prozess ${procNr(s, p)} ${p.name}`} onClose={onClose} testId="st-proc-drawer">
      <div className={cx('px-5 pb-4 pt-5', p.type === 'kern' ? 'bg-[#18181b] text-white' : p.type === 'fuehrung' ? 'bg-brand-50' : 'bg-slate-100')}>
        <div className="flex items-center gap-2 pr-10 text-xs font-bold uppercase tracking-wide"><span className={cx('rounded-full px-2 py-0.5', p.type === 'kern' ? 'bg-white text-[#18181b]' : 'bg-white text-slate-800')}>{procNr(s, p)}</span>{TYPE_LABEL[p.type]}</div>
        <h2 className="mt-1 text-2xl font-black" data-testid="st-proc-name">{p.name}</h2>
        <div className={cx('mt-1 text-sm', p.type === 'kern' ? 'text-[#e0f2f4]' : 'text-slate-700')}>
          Prozessverantwortung: {r ? <Link to={`/struktur/organigramm/${r.id}`} className="font-bold underline">{o.role}</Link> : <b className="text-red-700">fehlt</b>}{r && <> | <b>{o.holder}</b>{r.deputy && <> · Vertretung {r.deputy}</>}</>}
        </div>
        {perm.editDok && (
          <div className="mt-3 flex flex-wrap gap-2">
            <Btn small variant="soft" icon={<LuPencil />} onClick={onEdit} data-testid="st-proc-edit">Bearbeiten</Btn>
            <Btn small variant="soft" icon={<LuArrowLeft />} disabled={idx <= 0} onClick={() => actM.moveProcess(id, -1)} aria-label="Nach links" data-testid="st-proc-left">links</Btn>
            <Btn small variant="soft" icon={<LuArrowRight />} disabled={idx >= list.length - 1} onClick={() => actM.moveProcess(id, 1)} aria-label="Nach rechts" data-testid="st-proc-right">rechts</Btn>
            <Btn small variant="secondary" onClick={() => setRetire(true)}>Stilllegen</Btn>
          </div>
        )}
      </div>
      <div className="space-y-4 p-5">
        <Btn small variant="soft" icon={<LuTurtle />} onClick={() => go(`/struktur/turtle/${p.id}`)} data-testid="st-proc-turtle">Turtle-Ansicht</Btn>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div className="sm:col-span-2"><dt className={lbl}>Zweck</dt><dd className="text-slate-900">{p.purpose || <i className="text-slate-600">nicht beschrieben</i>}</dd></div>
          <div><dt className={lbl}>Input</dt><dd>{p.input || '–'}</dd></div>
          <div><dt className={lbl}>Output</dt><dd>{p.output || '–'}</dd></div>
          <div><dt className={lbl}>Kennzahl</dt><dd>{p.kpi || '–'}</dd></div>
          <div><dt className={lbl}>Verknüpft über</dt><dd className="text-xs text-slate-700">{[...p.locations.map((x) => `Ort: ${x}`), ...p.teams.map((x) => `Team: ${x}`), ...(p.auditAreas.length ? [`Systemaudit: ${p.auditAreas.join(', ')}`] : []), ...(p.docIds.length ? [`${p.docIds.length} Dokument(e)`] : [])].join(' · ') || '–'}</dd></div>
        </dl>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="st-proc-kpis">
          {tile('Fehler 30 Tage', l.defects30, 'red', LuTriangleAlert)}
          {tile('Offene Maßnahmen', l.openMeasures.length, l.overdueMeasures ? 'red' : 'amber', LuClipboardCheck)}
          {tile('Dokumente', l.docs.length + l.karten.length, 'plain', LuFileText)}
          {tile('Qualifikationslücken', l.skillGaps, 'amber', LuGraduationCap)}
        </div>
        <Section title="Dokumente & SOPs" icon={<LuFileText />} count={l.docs.length} testId="st-sec-docs"
          empty={<>Keine Prozessbeschreibung verknüpft. {may('dokumente') && <Link to="/dokumente" className="font-semibold text-brand-700 underline">Im Prozess- & SOP-Generator anlegen</Link>}</>}>
          {l.docs.map((d) => <Row key={d.id} to={may('dokumente') ? `/dokumente/${d.id}` : undefined} a={<b>{d.nr}</b>} b={d.title} c={DOK_STATE_LABEL[dokState(d)]} />)}
        </Section>
        <Section title="Prüfkarten an der Maschine" icon={<LuClipboardCheck />} count={l.karten.length} testId="st-sec-karten" empty={p.teams.length ? 'Keine Prüfkarten für die verknüpften Teams.' : 'Teams verknüpfen, um Prüfkarten zu sehen.'}>
          {l.karten.map((d) => <Row key={d.id} to={may('dokumente') ? `/dokumente/${d.id}` : undefined} a={<b>{d.nr}</b>} b={d.title} c={d.revisions.find((r) => r.card)?.card?.machine ?? ''} />)}
        </Section>
        <Section title="Fehlermeldungen" icon={<LuTriangleAlert />} count={l.defects.length} testId="st-sec-defects" empty={p.locations.length ? 'Keine Meldungen an den verknüpften Fehlerorten.' : 'Fehlerorte verknüpfen, um Meldungen zu sehen.'}
          more={l.defects.length > 8 && may('fsk') ? <Link to="/fsk" className="text-xs font-semibold text-brand-700 underline">Alle in der Fehlersammelkarte</Link> : undefined}>
          {l.defects.slice(0, 8).map((d) => <Row key={d.id} to={may('fehler') ? `/fehler/${d.id}` : undefined} a={<b>{d.nr}</b>} b={`${d.errorType} · ${d.article}`} c={`${fmtDate(d.createdAt)} · ${d.status === 'freigegeben' ? 'erledigt' : d.status === 'in_arbeit' ? 'in Arbeit' : 'offen'}`} warn={d.status !== 'freigegeben'} />)}
        </Section>
        <Section title="Offene Maßnahmen" icon={<LuClipboardCheck />} count={l.openMeasures.length} testId="st-sec-measures" empty="Keine offenen Maßnahmen aus Meldungen dieses Prozesses.">
          {l.openMeasures.slice(0, 8).map((m) => <Row key={m.id} to={may('capa') ? '/capa' : undefined} a={m.phase} b={m.title} c={`${m.owner} · bis ${fmtDate(m.due)}`} warn={!!m.due && m.due < new Date().toISOString().slice(0, 10)} />)}
        </Section>
        <Section title="Audits" icon={<LuSearch />} count={l.audits.length} testId="st-sec-audits" empty="Noch kein Audit zu diesem Prozess.">
          {l.audits.slice(0, 5).map((a) => <Row key={a.id} to={may('audit') ? `/audit/${a.id}` : undefined} a={<b>{a.nr}</b>} b={a.title} c={fmtDate(a.date)} />)}
        </Section>
        <Section title="Anlagen und Prüfmittel" icon={<LuWrench />} count={l.assets.length} testId="st-sec-assets" empty="Keine Anlagen in den verknüpften Teams.">
          {l.assets.map((a) => { const amp = assetAmpel(a).ampel; return <Row key={a.id} to={may(a.kind === 'pruefmittel' ? 'pruefmittel' : 'anlagen') ? `${assetBase(a.kind)}/${a.nr}` : undefined} a={<span className={cx('inline-block h-2.5 w-2.5 rounded-full', amp === 'rot' ? 'bg-red-600' : amp === 'gelb' ? 'bg-amber-400' : 'bg-emerald-600')} aria-label={`Ampel ${amp}`} />} b={`${a.nr} ${a.name}`} c={a.location} warn={amp === 'rot'} />; })}
        </Section>
        <Section title="Mitarbeitende & Qualifikation" icon={<LuUsers />} count={l.employees.length} testId="st-sec-people" empty="Keine Mitarbeitenden in den verknüpften Teams."
          more={may('schulungen') && l.employees.length ? <Link to="/schulungen" className="text-xs font-semibold text-brand-700 underline">Zur Kompetenzmatrix</Link> : undefined}>
          <li className="px-3 py-2 text-sm">{l.employees.length} Personen in {p.teams.join(', ')} · <b className={l.skillGaps ? 'text-red-700' : 'text-emerald-700'}>{l.skillGaps ? `${l.skillGaps} fehlende/abgelaufene Pflichtqualifikationen` : 'alle Pflichtqualifikationen gültig'}</b></li>
        </Section>
        <AuditCompact type="struktur" id={p.id} />
      </div>
      {retire && <RetireDialog name={p.name} onClose={() => setRetire(false)} onSave={(reason) => { if (actM.retireProcess(id, reason)) { setRetire(false); onClose(); toast('Prozess stillgelegt.'); } }} />}
    </Drawer>
  );
}

function Section({ title, icon, count, children, empty, more, testId }: { title: string; icon: ReactNode; count: number; children: ReactNode; empty: ReactNode; more?: ReactNode; testId: string }) {
  return (
    <section data-testid={testId} data-count={count}>
      <h3 className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-900"><span aria-hidden>{icon}</span>{title}<span className="rounded-full bg-slate-100 px-2 text-xs text-slate-700">{count}</span>{more && <span className="ml-auto">{more}</span>}</h3>
      {count ? <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">{children}</ul> : <p className="rounded-xl border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-600">{empty}</p>}
    </section>
  );
}
function Row({ to, a, b, c, warn }: { to?: string; a: ReactNode; b: ReactNode; c: ReactNode; warn?: boolean }) {
  const inner = <><span className="w-24 shrink-0 whitespace-nowrap text-slate-900">{a}</span><span className="min-w-0 flex-1 truncate text-slate-800">{b}</span><span className={cx('shrink-0 text-xs', warn ? 'font-semibold text-red-700' : 'text-slate-600')}>{c}</span></>;
  return <li>{to ? <Link to={to} className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-slate-50">{inner}</Link> : <div className="flex items-center gap-2 px-3 py-2 text-sm">{inner}</div>}</li>;
}

function RetireDialog({ name, onClose, onSave }: { name: string; onClose: () => void; onSave: (reason: string) => void }) {
  const [r, setR] = useState('');
  return (
    <Dialog label="Prozess stilllegen" onClose={onClose}>
      <h2 className="mb-1 text-lg font-bold">„{name}“ stilllegen</h2>
      <p className="mb-3 text-sm text-slate-700">Der Prozess verschwindet aus der Landkarte, bleibt aber mit Historie im Audit-Trail.</p>
      <label className="block"><span className={lbl}>Grund *</span><textarea value={r} onChange={(e) => setR(e.target.value)} rows={2} className={inp} /></label>
      <div className="mt-4 flex gap-2"><Btn variant="danger" disabled={r.trim().length < 10} onClick={() => onSave(r)}>Stilllegen</Btn><Btn variant="secondary" onClick={onClose}>Abbrechen</Btn></div>
    </Dialog>
  );
}

function Chips({ options, value, onChange, testId }: { options: string[]; value: string[]; onChange: (v: string[]) => void; testId: string }) {
  return (
    <div className="flex flex-wrap gap-1.5" data-testid={testId}>
      {options.map((o) => { const on = value.includes(o); return (
        <button key={o} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])} data-chip={o}
          className={cx('rounded-full border px-3 py-1 text-xs font-semibold', on ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50')}>{o}</button>
      ); })}
    </div>
  );
}

function ProcDialog({ s, init, onClose }: { s: AppState; init: { id?: string; draft: ProcDraft }; onClose: () => void }) {
  const [d, setD] = useState<ProcDraft>(init.draft);
  const [docQ, setDocQ] = useState('');
  const set = <K extends keyof ProcDraft>(k: K, v: ProcDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  const bl = procBlockers(d, init.id);
  const roles = activeRoles(s).sort((a, b) => a.title.localeCompare(b.title, 'de'));
  const teams = [...new Set([...(s.workplaces ?? []).filter((w) => w.active).map((w) => w.team), ...(s.employees ?? []).filter((e) => e.active).map((e) => e.team)])].sort((a, b) => a.localeCompare(b, 'de'));
  const docs = (s.dokumente ?? []).filter((x) => x.mode !== 'pruefkarte' && dokState(x) !== 'zurueckgezogen');
  const shownDocs = docs.filter((x) => d.docIds.includes(x.id) || !docQ.trim() || `${x.nr} ${x.title} ${x.process}`.toLowerCase().includes(docQ.trim().toLowerCase())).slice(0, 12);
  const save = () => {
    if (init.id) { if (actM.updateProcess(init.id, d)) { toast('Prozess gespeichert.'); onClose(); } }
    else { const p = actM.addProcess(d); if (p) { toast(`Prozess angelegt: ${p.name}`); onClose(); go(`/struktur/karte/${p.id}`); } }
  };
  return (
    <Dialog label={init.id ? 'Prozess bearbeiten' : 'Neuer Prozess'} onClose={onClose} wide>
      <div data-testid="st-proc-dialog">
        <h2 className="mb-3 text-lg font-bold">{init.id ? 'Prozess bearbeiten' : 'Neuer Prozess'}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="sm:col-span-2"><span className={lbl}>Prozessname *</span><input value={d.name} onChange={(e) => set('name', e.target.value)} className={inp} data-testid="st-p-name" /></label>
          <label><span className={lbl}>Art *</span><select value={d.type} onChange={(e) => set('type', e.target.value as MapProcType)} className={inp} data-testid="st-p-type">{TYPE_ORDER.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}</select></label>
          <label><span className={lbl}>Prozessverantwortliche Rolle *</span><select value={d.ownerRoleId ?? ''} onChange={(e) => set('ownerRoleId', e.target.value || null)} className={inp} data-testid="st-p-owner"><option value="">– wählen –</option>{roles.map((r) => <option key={r.id} value={r.id}>{r.title}{r.holder ? ` | ${r.holder}` : ' (unbesetzt)'}</option>)}</select></label>
          <label className="sm:col-span-2"><span className={lbl}>Zweck</span><textarea value={d.purpose} onChange={(e) => set('purpose', e.target.value)} rows={2} className={inp} data-testid="st-p-purpose" /></label>
          <label><span className={lbl}>Input</span><input value={d.input} onChange={(e) => set('input', e.target.value)} className={inp} /></label>
          <label><span className={lbl}>Output</span><input value={d.output} onChange={(e) => set('output', e.target.value)} className={inp} /></label>
          <label><span className={lbl}>Kennzahl</span><input value={d.kpi} onChange={(e) => set('kpi', e.target.value)} className={inp} /></label>
        </div>
        <fieldset className="mt-4 space-y-3 rounded-2xl border border-slate-200 p-3">
          <legend className="px-1 text-sm font-bold text-slate-900"><LuLink className="mr-1 inline" aria-hidden />Verknüpfungen für den Drill-down</legend>
          <div><span className={lbl}>Fehlerorte (Meldungen aus der Fehleraufnahme)</span><Chips options={Array.from(new Set([...pickLabels('fehlerorte'), ...d.locations]))} value={d.locations} onChange={(v) => set('locations', v)} testId="st-p-locs" /></div>
          <div><span className={lbl}>Fragen-Bereiche im Systemaudit (Bereichsaudit dieses Prozesses)</span><Chips options={Array.from(new Set([...AREAS, ...d.auditAreas]))} value={d.auditAreas} onChange={(v) => set('auditAreas', v)} testId="st-p-areas" /><p className="mt-1 text-xs text-slate-500">Jeder Prozess der Landkarte ist automatisch ein Auditprozess im Auditprogramm.</p></div>
          <div><span className={lbl}>Produktionsteams (Prüfkarten, Anlagen, Mitarbeitende)</span>{teams.length ? <Chips options={teams} value={d.teams} onChange={(v) => set('teams', v)} testId="st-p-teams" /> : <p className="text-xs text-slate-600">Noch keine Teams in den Arbeitsplatz-Stammdaten.</p>}</div>
          <div>
            <span className={lbl}>Gelenkte Dokumente (zusätzlich zu denen, deren Prozess-Feld passt)</span>
            <input value={docQ} onChange={(e) => setDocQ(e.target.value)} placeholder="Dokument suchen …" className={inp + ' mb-1.5'} aria-label="Dokument suchen" />
            <div className="max-h-40 space-y-1 overflow-y-auto">{shownDocs.map((x) => <label key={x.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.docIds.includes(x.id)} onChange={() => set('docIds', d.docIds.includes(x.id) ? d.docIds.filter((y) => y !== x.id) : [...d.docIds, x.id])} className="h-4 w-4 accent-brand-700" /><b>{x.nr}</b> {x.title}</label>)}</div>
          </div>
        </fieldset>
        {bl.length > 0 && <p className="mt-3 text-sm text-red-700">Noch offen: {bl.join(' · ')}</p>}
        <div className="mt-4 flex gap-2"><Btn icon={<LuBadgeCheck />} disabled={bl.length > 0} onClick={save} data-testid="st-p-save">{init.id ? 'Speichern' : 'Anlegen'}</Btn><Btn variant="secondary" onClick={onClose}>Abbrechen</Btn></div>
      </div>
    </Dialog>
  );
}

// =====================================================================================================
// Reiter 2: Organigramm
// =====================================================================================================
function OrgTab({ s }: { s: AppState }) {
  const perm = usePerm();
  const [q, setQ] = useState('');
  const [unit, setUnit] = useState<string | null>(null);
  const [roleDlg, setRoleDlg] = useState<{ id?: string; draft: RoleDraft } | null>(null);
  const [unitDlg, setUnitDlg] = useState<{ id?: string; draft: UnitDraft } | null>(null);
  const g = useMemo(() => orgGraph(s), [s]);
  const units = activeUnits(s);
  const roles = activeRoles(s);
  const hl = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t && !unit) return null;
    return new Set(roles.filter((r) => (!unit || r.unitId === unit) && (!t || `${r.title} ${r.holder} ${r.deputy}`.toLowerCase().includes(t))).map((r) => r.id));
  }, [q, unit, roles]);
  const vacant = roles.filter((r) => !r.holder.trim()).length;
  return (
    <>
      <Card>
        <div className="no-print mb-3 flex flex-wrap items-end gap-3">
          <label className="min-w-[14rem] flex-1"><span className={lbl}>Rolle oder Person suchen</span>
            <span className="relative block"><LuSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden /><input value={q} onChange={(e) => setQ(e.target.value)} className={inp + ' pl-9'} placeholder="z. B. Beispiel, Montage, Leitung …" data-testid="org-search" /></span>
          </label>
          <div className="text-sm text-slate-700">{roles.length} Rollen · {vacant ? <b className="text-amber-800">{vacant} unbesetzt</b> : 'alle besetzt'}{hl && <> · <b data-testid="org-hits">{hl.size} Treffer</b></>}</div>
          {perm.editDok && <Btn small variant="soft" icon={<LuPlus />} className="ml-auto" onClick={() => setRoleDlg({ draft: emptyRole(roles.find((r) => !r.reportsTo)?.id ?? null) })} data-testid="org-new">Neue Rolle</Btn>}
        </div>
        <div className="no-print mb-3 flex flex-wrap gap-1.5" aria-label="Abteilungen hervorheben">
          {units.map((u, i) => <button key={u.id} type="button" aria-pressed={unit === u.id} onClick={() => setUnit(unit === u.id ? null : u.id)} data-testid="org-unit"
            className={cx('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold', unit === u.id ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-300 bg-white text-slate-800')}>
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: unitColor(i) }} aria-hidden />{u.short} · {u.name}</button>)}
        </div>
        {roles.length ? (
          <Zoomable width={g.width} height={g.height} label="Organigramm" testId="org-box" minFit={0.55}>
            {(z) => <OrgSvg graph={g} zoom={z} label={`Organigramm, ${roles.length} Rollen`} highlight={hl} onOpen={(id) => go(`/struktur/organigramm/${id}`)} />}
          </Zoomable>
        ) : <Empty>Noch keine Rollen. {perm.editDok ? 'Mit „Neue Rolle“ oder dem KI-Vorlagen-Generator anlegen.' : ''}</Empty>}
        <p className="mt-2 text-xs text-slate-600">Gestrichelt = Stabsstelle · gelb = unbesetzt · „P 2“ = verantwortet 2 Prozesse der Landkarte · Farbe = Abteilung. Viele Unterstellte ohne eigenes Team werden platzsparend untereinander gezeigt.</p>
      </Card>
      <Collapsible title={<span className="inline-flex items-center gap-2"><LuListTree aria-hidden /> Organigramm als Liste</span>}>
        <RoleTree s={s} parent={null} />
      </Collapsible>
      <Card title="Abteilungen" icon={<LuBuilding2 />} right={perm.editDok ? <Btn small variant="soft" icon={<LuPlus />} onClick={() => setUnitDlg({ draft: emptyUnit() })} data-testid="unit-new">Abteilung</Btn> : undefined}>
        <ul className="divide-y divide-slate-100 text-sm" data-testid="unit-list">
          {units.map((u, i) => (
            <li key={u.id} className="flex items-center gap-2 py-2">
              <span className="h-3 w-3 rounded-full" style={{ background: unitColor(i) }} aria-hidden />
              <b className="w-10">{u.short}</b><span className="flex-1">{u.name}{u.parentId && <span className="text-slate-600"> · unter {unitOf(s, u.parentId)?.name}</span>}{u.deptCode && <span className="ml-2 rounded-full border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700" title="Verknüpfte Stammdaten-Abteilung" data-testid={`unit-dept-${u.id}`}>Stammdaten: {u.deptCode}</span>}</span>
              <span className="text-xs text-slate-600">{roles.filter((r) => r.unitId === u.id).length} Rollen</span>
              {perm.editDok && <button type="button" className="rounded p-1 text-slate-600 hover:bg-slate-100" aria-label={`${u.name} bearbeiten`} onClick={() => setUnitDlg({ id: u.id, draft: { name: u.name, short: u.short, parentId: u.parentId, deptCode: u.deptCode ?? null } })}><LuPencil aria-hidden /></button>}
            </li>
          ))}
        </ul>
      </Card>
      {roleDlg && <RoleDialog s={s} init={roleDlg} onClose={() => setRoleDlg(null)} />}
      {unitDlg && <UnitDialog s={s} init={unitDlg} onClose={() => setUnitDlg(null)} />}
    </>
  );
}

function RoleTree({ s, parent, depth = 0 }: { s: AppState; parent: string | null; depth?: number }) {
  const all = activeRoles(s);
  const ids = new Set(all.map((r) => r.id));
  const kids = all.filter((r) => (parent ? r.reportsTo === parent : !r.reportsTo || !ids.has(r.reportsTo))).sort((a, b) => Number(b.staff) - Number(a.staff) || a.title.localeCompare(b.title, 'de'));
  if (!kids.length || depth > 12) return null;
  return (
    <ul className={cx('space-y-1 text-sm', depth > 0 && 'ml-5 border-l border-slate-200 pl-3')} data-testid={depth === 0 ? 'org-list' : undefined}>
      {kids.map((r) => <li key={r.id}><Link to={`/struktur/organigramm/${r.id}`} className="hover:underline"><b>{r.title}</b>{r.staff && <span className="text-slate-600"> (Stab)</span>} – {r.holder || <i className="text-amber-800">unbesetzt</i>}</Link><RoleTree s={s} parent={r.id} depth={depth + 1} /></li>)}
    </ul>
  );
}

function RoleDrawer({ s, r, onClose }: { s: AppState; r: OrgRole; onClose: () => void }) {
  const perm = usePerm();
  const [dlg, setDlg] = useState<{ id?: string; draft: RoleDraft } | null>(null);
  const boss = roleOf(s, r.reportsTo);
  const kids = activeRoles(s).filter((x) => x.reportsTo === r.id);
  const procs = processesOfRole(s, r.id);
  const u = unitOf(s, r.unitId);
  const others = activeRoles(s).filter((x) => x.id !== r.id && x.holder.trim() && x.holder.trim().toLowerCase() === r.holder.trim().toLowerCase());
  return (
    <Drawer label={`Rolle ${r.title}`} onClose={onClose} testId="st-role-drawer">
      <div className="bg-slate-50 px-5 pb-4 pt-5">
        <div className="flex flex-wrap items-center gap-2 pr-10 text-xs font-bold uppercase tracking-wide text-slate-700">{u && <span className="rounded-full border border-slate-300 bg-white px-2 py-0.5">{u.short} · {u.name}</span>}{r.staff && <span className="rounded-full bg-slate-200 px-2 py-0.5">Stabsstelle</span>}</div>
        <h2 className="mt-1 text-2xl font-black text-slate-900" data-testid="st-role-title">{r.title}</h2>
        <p className="mt-1 flex items-center gap-2 text-base">{r.holder ? <><LuUser aria-hidden /> <b>{r.holder}</b></> : <span className="inline-flex items-center gap-1.5 font-bold italic text-amber-800"><LuCircleAlert aria-hidden /> unbesetzt</span>}</p>
        <p className="text-sm text-slate-700">Vertretung: {r.deputy || <i>keine</i>}</p>
        {perm.editDok && (
          <div className="mt-3 flex flex-wrap gap-2">
            <Btn small variant="soft" icon={<LuPencil />} onClick={() => setDlg({ id: r.id, draft: { title: r.title, unitId: r.unitId, reportsTo: r.reportsTo, holder: r.holder, deputy: r.deputy, staff: r.staff } })} data-testid="st-role-edit">Bearbeiten</Btn>
            <Btn small variant="soft" icon={<LuPlus />} onClick={() => setDlg({ draft: { ...emptyRole(r.id), unitId: r.unitId } })} data-testid="st-role-child">Unterstellte Rolle</Btn>
            <Btn small variant="secondary" onClick={() => { if (actM.retireRole(r.id)) { toast('Rolle aufgelöst.'); onClose(); } }}>Auflösen</Btn>
          </div>
        )}
      </div>
      <div className="space-y-4 p-5">
        <div className="text-sm"><span className={lbl}>Berichtet an</span>{boss ? <Link to={`/struktur/organigramm/${boss.id}`} className="font-semibold text-brand-700 underline">{boss.title}{boss.holder && ` | ${boss.holder}`}</Link> : 'oberste Ebene'}</div>
        <Section title="Verantwortete Prozesse" icon={<LuNetwork />} count={procs.length} testId="st-role-procs" empty="Diese Rolle verantwortet keinen Prozess der Landkarte.">
          {procs.map((p) => <Row key={p.id} to={`/struktur/karte/${p.id}`} a={<b>{procNr(s, p)}</b>} b={p.name} c={TYPE_SHORT[p.type]} />)}
        </Section>
        <Section title="Direkt unterstellt" icon={<LuUsers />} count={kids.length} testId="st-role-kids" empty="Keine unterstellten Rollen.">
          {kids.map((k) => <Row key={k.id} to={`/struktur/organigramm/${k.id}`} a={k.staff ? 'Stab' : ''} b={k.title} c={k.holder || 'unbesetzt'} warn={!k.holder} />)}
        </Section>
        {others.length > 0 && <Notice kind="info">{r.holder} hat zusätzlich: {others.map((o) => o.title).join(', ')}.</Notice>}
        <AuditCompact type="struktur" id={r.id} />
      </div>
      {dlg && <RoleDialog s={s} init={dlg} onClose={() => setDlg(null)} />}
    </Drawer>
  );
}

function RoleDialog({ s, init, onClose }: { s: AppState; init: { id?: string; draft: RoleDraft }; onClose: () => void }) {
  const [d, setD] = useState<RoleDraft>(init.draft);
  const set = <K extends keyof RoleDraft>(k: K, v: RoleDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  const bl = roleBlockers(d, init.id);
  const blocked = init.id ? descendants(init.id) : new Set<string>();
  const bosses = activeRoles(s).filter((r) => r.id !== init.id && !blocked.has(r.id)).sort((a, b) => a.title.localeCompare(b.title, 'de'));
  const save = () => {
    if (init.id) { if (actM.updateRole(init.id, d)) { toast('Rolle gespeichert.'); onClose(); } }
    else { const r = actM.addRole(d); if (r) { toast(`Rolle angelegt: ${r.title}`); onClose(); go(`/struktur/organigramm/${r.id}`); } }
  };
  return (
    <Dialog label={init.id ? 'Rolle bearbeiten' : 'Neue Rolle'} onClose={onClose}>
      <div data-testid="st-role-dialog">
        <h2 className="mb-3 text-lg font-bold">{init.id ? 'Rolle bearbeiten' : 'Neue Rolle'}</h2>
        <div className="space-y-3">
          <label className="block"><span className={lbl}>Bezeichnung der Stelle *</span><input value={d.title} onChange={(e) => set('title', e.target.value)} className={inp} placeholder="z. B. Leitung Montage" data-testid="st-r-title" /></label>
          <label className="block"><span className={lbl}>Abteilung</span><select value={d.unitId ?? ''} onChange={(e) => set('unitId', e.target.value || null)} className={inp} data-testid="st-r-unit"><option value="">– keine –</option>{activeUnits(s).map((u) => <option key={u.id} value={u.id}>{u.short} · {u.name}</option>)}</select></label>
          <label className="block"><span className={lbl}>Berichtet an</span><select value={d.reportsTo ?? ''} onChange={(e) => set('reportsTo', e.target.value || null)} className={inp} data-testid="st-r-boss"><option value="">– oberste Ebene –</option>{bosses.map((r) => <option key={r.id} value={r.id}>{r.title}{r.holder ? ` | ${r.holder}` : ''}</option>)}</select></label>
          <label className="block"><span className={lbl}>Stelleninhaber (leer = unbesetzt)</span><input value={d.holder} onChange={(e) => set('holder', e.target.value)} list="st-people" className={inp} placeholder="Name wie in der App, z. B. A. Beispiel (QS)" data-testid="st-r-holder" /><PersonNote name={d.holder} /></label>
          <label className="block"><span className={lbl}>Vertretung</span><input value={d.deputy} onChange={(e) => set('deputy', e.target.value)} list="st-people" className={inp} data-testid="st-r-deputy" /><PersonNote name={d.deputy} /></label>
          <PersonList id="st-people" />
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={d.staff} onChange={(e) => set('staff', e.target.checked)} className="mt-0.5 h-4 w-4 accent-brand-700" data-testid="st-r-staff" /><span><b>Stabsstelle</b> – berät die vorgesetzte Stelle ohne eigene Linienverantwortung (z. B. QM-Beauftragte, Sicherheitsfachkraft); wird seitlich gezeichnet.</span></label>
        </div>
        {bl.length > 0 && <p className="mt-3 text-sm text-red-700">Noch offen: {bl.join(' · ')}</p>}
        <div className="mt-4 flex gap-2"><Btn icon={<LuBadgeCheck />} disabled={bl.length > 0} onClick={save} data-testid="st-r-save">{init.id ? 'Speichern' : 'Anlegen'}</Btn><Btn variant="secondary" onClick={onClose}>Abbrechen</Btn></div>
      </div>
    </Dialog>
  );
}

function UnitDialog({ s, init, onClose }: { s: AppState; init: { id?: string; draft: UnitDraft }; onClose: () => void }) {
  const [d, setD] = useState<UnitDraft>(init.draft);
  const bl = unitBlockers(d, init.id);
  const save = () => { const ok = init.id ? actM.updateUnit(init.id, d) : !!actM.addUnit(d); if (ok) { toast('Abteilung gespeichert.'); onClose(); } };
  return (
    <Dialog label={init.id ? 'Abteilung bearbeiten' : 'Neue Abteilung'} onClose={onClose}>
      <h2 className="mb-3 text-lg font-bold">{init.id ? 'Abteilung bearbeiten' : 'Neue Abteilung'}</h2>
      <div className="space-y-3">
        <label className="block"><span className={lbl}>Name *</span><input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} className={inp} data-testid="st-u-name" /></label>
        <label className="block"><span className={lbl}>Kürzel (max. 6)</span><input value={d.short} onChange={(e) => setD({ ...d, short: e.target.value.slice(0, 6) })} className={inp} data-testid="st-u-short" /></label>
        <label className="block"><span className={lbl}>Übergeordnet</span><select value={d.parentId ?? ''} onChange={(e) => setD({ ...d, parentId: e.target.value || null })} className={inp}><option value="">– keine –</option>{activeUnits(s).filter((u) => u.id !== init.id).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
        <label className="block"><span className={lbl}>Stammdaten-Abteilung (optional)</span>
          <select value={d.deptCode ?? ''} onChange={(e) => setD({ ...d, deptCode: e.target.value || null })} className={inp} data-testid="st-u-dept">
            <option value="">– nicht verknüpft –</option>
            {freeDepartments(init.id).map((x) => <option key={x.code} value={x.code}>{x.code} · {x.name}</option>)}
          </select>
          <span className="mt-1 block text-xs text-slate-600">Verbindet diese Abteilung mit dem Kürzel aus den Stammdaten (Prüf-Routing, Lagerorte, Benutzer). Jede Stammdaten-Abteilung kann nur einmal verknüpft werden.</span>
        </label>
      </div>
      {bl.length > 0 && <p className="mt-3 text-sm text-red-700">Noch offen: {bl.join(' · ')}</p>}
      <div className="mt-4 flex gap-2">
        <Btn disabled={bl.length > 0} onClick={save} data-testid="st-u-save">Speichern</Btn>
        {init.id && <Btn variant="secondary" onClick={() => { if (actM.retireUnit(init.id!)) { toast('Abteilung aufgelöst.'); onClose(); } }}>Auflösen</Btn>}
        <Btn variant="secondary" onClick={onClose}>Abbrechen</Btn>
      </div>
    </Dialog>
  );
}

// =====================================================================================================
// Reiter 3: KI-Vorlagen-Generator
// =====================================================================================================
const EXAMPLES = ['Metallverarbeitung, 45 Mitarbeiter, Fahrwerks- und Motorkomponenten für Automobilhersteller', 'Bäckerei mit Filialen, 12 Mitarbeiter', 'Softwarefirma (SaaS), 30 Mitarbeiter', 'Träger für Freizeitpädagogik und Nachmittagsbetreuung, 80 Mitarbeitende', 'Elektroinstallateur, 18 Mitarbeiter'];

function TemplateTab({ s }: { s: AppState }) {
  const perm = usePerm();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ t: MapTemplate; source: string; note?: string } | null>(null);
  const [mode, setMode] = useState<'ergaenzen' | 'ersetzen'>(() => ((s.mapProcesses ?? []).some((p) => p.active) ? 'ergaenzen' : 'ersetzen'));
  const [json, setJson] = useState('');
  const has = (s.mapProcesses ?? []).some((p) => p.active);
  const run = async () => {
    if (text.trim().length < 5) { toast('Bitte das Unternehmen kurz beschreiben (Branche, Größe).', 'warn'); return; }
    setBusy(true);
    try { const r = await aiMapTemplate(text.trim()); setRes({ t: r.value, source: r.mode === 'sim' ? 'Eingebaute Branchen-Regeln' : AI_SHORT[r.mode], note: r.note }); } finally { setBusy(false); }
  };
  const fromJson = () => {
    let raw: unknown; try { raw = JSON.parse(json); } catch { toast('Kein gültiges JSON.', 'warn'); return; }
    const t = checkTemplate(raw);
    if (!t) { toast('Die Vorlage braucht mindestens einen Kernprozess mit Name und Art.', 'warn'); return; }
    setRes({ t, source: 'Eingefügte Vorlage (JSON)' });
  };
  const take = () => {
    if (!res) return;
    const r = actM.applyTemplate(res.t, mode);
    if (r) { toast(`Übernommen: ${r.procs} Prozesse, ${r.roles} Rollen, ${r.units} Abteilungen.`); setRes(null); go('/struktur'); }
  };
  return (
    <>
      <Card title="KI-Vorlagen-Generator" icon={<LuWandSparkles />} right={<span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">{aiMode() === 'sim' ? 'regelbasiert' : AI_SHORT[aiMode()]}</span>}>
        <label className="block"><span className={lbl}>Beschreibe dein Unternehmen (Branche, Größe, was ihr herstellt oder leistet)</span>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} className={inp} placeholder="z. B. Metallverarbeitung, 45 Mitarbeiter, Fahrwerks- und Motorkomponenten für Automobilhersteller" data-testid="tpl-text" />
        </label>
        <div className="mt-2 flex flex-wrap gap-1.5">{EXAMPLES.map((e) => <button key={e} type="button" onClick={() => setText(e)} className="rounded-full border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800 hover:bg-slate-50" data-testid="tpl-example">{e}</button>)}</div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Btn icon={<LuSparkles />} disabled={busy} onClick={() => void run()} data-testid="tpl-run">{busy ? 'Erstelle Vorschlag …' : 'Vorschlag erstellen'}</Btn>
          <span className="text-xs text-slate-600">3 Führungs-, 4–6 Kern- und 3–4 Unterstützungsprozesse plus Organigramm – als Entwurf, nichts wird ohne „Prüfen & übernehmen“ gespeichert.</span>
        </div>
        <Collapsible title="Eigene Vorlage als JSON einfügen (z. B. aus einem anderen KI-Werkzeug)">
          <textarea value={json} onChange={(e) => setJson(e.target.value)} rows={5} className={inp + ' font-mono text-xs'} placeholder='{"industry":"…","units":[…],"roles":[…],"processes":[{"name":"…","type":"kern","owner":"…"}]}' aria-label="Vorlage als JSON" data-testid="tpl-json" />
          <Btn small variant="soft" className="mt-2" onClick={fromJson} data-testid="tpl-json-check">Prüfen & als Vorschlag anzeigen</Btn>
        </Collapsible>
      </Card>
      {res && <TemplatePreview res={res} mode={mode} setMode={setMode} has={has} canTake={perm.editDok} onTake={take} onDiscard={() => setRes(null)} />}
    </>
  );
}

function TemplatePreview({ res, mode, setMode, has, canTake, onTake, onDiscard }: { res: { t: MapTemplate; source: string; note?: string }; mode: 'ergaenzen' | 'ersetzen'; setMode: (m: 'ergaenzen' | 'ersetzen') => void; has: boolean; canTake: boolean; onTake: () => void; onDiscard: () => void }) {
  const { t } = res;
  const g = useMemo(() => templateGraph(t), [t]);
  const og = useMemo(() => layoutOrg(t.roles.map((r) => ({ id: r.key, title: r.title, unitId: r.unit, reportsTo: r.reportsTo, holder: '', deputy: '', staff: !!r.staff, active: true, createdAt: '', createdBy: '' })), t.units.map((u) => ({ id: u.key, name: u.name, short: u.short, parentId: u.parent, active: true, createdAt: '', createdBy: '' })), (k) => t.processes.filter((p) => p.owner === k).length), [t]);
  const json = useMemo(() => JSON.stringify({ industry: t.industry, size: t.size, units: t.units, roles: t.roles, processes: t.processes }, null, 2), [t]);
  return (
    <section className="space-y-3 rounded-3xl border-2 border-dashed border-violet-300 bg-violet-50/40 p-3" data-testid="tpl-preview" aria-label="KI-Vorschlag">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-violet-700 px-2.5 py-0.5 text-xs font-bold text-white">Entwurf / KI-Vorschlag</span>
        <b className="text-slate-900">{t.industry}</b><span className="text-sm text-slate-700">· {t.size}{t.employees ? ` (${t.employees} Mitarbeitende)` : ''} · {t.processes.length} Prozesse · {t.roles.length} Rollen · Quelle: {res.source}</span>
      </div>
      {res.note && <Notice kind="warn">{res.note}</Notice>}
      <ul className="list-disc pl-5 text-sm text-slate-800">{t.notes.map((n) => <li key={n}>{n}</li>)}</ul>
      <Zoomable width={g.width} height={g.height} label="Vorschau Prozesslandkarte" testId="tpl-map">{(z) => <MapSvg graph={g} zoom={z} label="Vorschau Prozesslandkarte (KI-Entwurf)" draft />}</Zoomable>
      <Collapsible title={<span className="inline-flex items-center gap-2"><LuListTree aria-hidden /> Vorschau Organigramm ({t.roles.length} Rollen)</span>}>
        <Zoomable width={og.width} height={og.height} label="Vorschau Organigramm" minFit={0.5}>{(z) => <OrgSvg graph={og} zoom={z} label="Vorschau Organigramm (KI-Entwurf)" />}</Zoomable>
      </Collapsible>
      <Collapsible title="Standardisiertes JSON ansehen"><pre className="max-h-72 overflow-auto rounded-xl bg-slate-900 p-3 text-[11px] leading-snug text-slate-100" data-testid="tpl-json-out">{json}</pre></Collapsible>
      <fieldset className="rounded-2xl border border-slate-200 bg-white p-3 text-sm">
        <legend className="px-1 font-bold">Wie übernehmen?</legend>
        <label className="flex items-start gap-2"><input type="radio" name="tpl-mode" checked={mode === 'ergaenzen'} onChange={() => setMode('ergaenzen')} className="mt-1" data-testid="tpl-mode-add" /><span><b>Ergänzen</b> – nur Prozesse, Rollen und Abteilungen hinzufügen, die es noch nicht gibt (gleicher Name).</span></label>
        <label className="mt-1 flex items-start gap-2"><input type="radio" name="tpl-mode" checked={mode === 'ersetzen'} onChange={() => setMode('ersetzen')} className="mt-1" data-testid="tpl-mode-replace" /><span><b>Ersetzen</b> – Bisheriges wird stillgelegt (bleibt in der Historie) und die Vorlage übernommen.{has && <b className="text-amber-800"> Es gibt bereits eine Landkarte.</b>}</span></label>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        {canTake ? <Btn variant="success" icon={<LuBadgeCheck />} onClick={onTake} data-testid="tpl-take">Prüfen & übernehmen</Btn> : <p className="text-sm text-slate-700">Übernehmen dürfen Bearbeiter und QM-Leitung.</p>}
        <Btn variant="secondary" onClick={onDiscard}>Verwerfen</Btn>
      </div>
    </section>
  );
}

// =====================================================================================================
// KI-Assistent (rechts)
// =====================================================================================================
function MapAi({ hints, onTake, onTemplate }: { hints: MapHint[]; onTake: (h: MapHint) => void; onTemplate: () => void }) {
  const perm = usePerm();
  const [all, setAll] = useState(false);
  const shown = all ? hints : hints.slice(0, 6);
  return (
    <Card tone="ai" title={<span className="inline-flex items-center gap-2"><LuSparkles className="text-amber-600" aria-hidden /> KI-Assistent: Struktur</span>} right={<span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">regelbasiert</span>}>
      <p className="mb-2 text-xs text-slate-700">Prüft die Landkarte gegen typische ISO-9001-Erwartungen: Verantwortung je Prozess (5.3), besetzte Stellen und Vertretung, abgedeckte Themen (Audit, Managementbewertung, Einkauf, Kompetenz, Infrastruktur, Dokumentensteuerung), Prozessbeschreibungen und Freigabe.</p>
      {!hints.length ? <p className="text-sm font-semibold text-emerald-800">Keine Auffälligkeiten.</p> : (
        <ul className="space-y-2" data-testid="st-hints">
          {shown.map((h) => (
            <li key={h.id} className={cx('rounded-xl border p-2.5 text-sm', LEVEL_CLS[h.level])} data-testid="st-hint" data-level={h.level}>
              <div className="flex flex-wrap items-center gap-1.5"><span className={cx('rounded px-1.5 py-0.5 text-[10px] font-bold uppercase', LEVEL_TAG[h.level])}>{h.level}</span><b className="text-slate-900">{h.title}</b></div>
              <p className="mt-0.5 text-xs text-slate-700">{h.text}</p>
              {h.add && perm.editDok && <Btn small variant="success" className="mt-1.5" icon={<LuPlus />} onClick={() => onTake(h)} data-testid="st-hint-take">Prüfen & übernehmen</Btn>}
              {!h.add && (h.procId || h.roleId || h.id === 'leer') && <Btn small variant="secondary" className="mt-1.5" onClick={() => onTake(h)}>{h.procId ? 'Prozess öffnen' : h.roleId ? 'Rolle öffnen' : 'Zum Generator'}</Btn>}
            </li>
          ))}
        </ul>
      )}
      {hints.length > 6 && <button type="button" className="mt-2 text-xs font-semibold text-brand-700 underline" onClick={() => setAll(!all)}>{all ? 'weniger zeigen' : `alle ${hints.length} Hinweise zeigen`}</button>}
      <div className="mt-3 border-t border-amber-200 pt-2"><Btn small variant="soft" icon={<LuFactory />} onClick={onTemplate}>Vorlage aus Unternehmensbeschreibung</Btn></div>
      <p className="mt-2 flex items-center gap-1 text-[11px] text-slate-600"><LuHistory aria-hidden /> Änderungen stehen im Audit-Trail des jeweiligen Prozesses bzw. der Rolle.</p>
    </Card>
  );
}
