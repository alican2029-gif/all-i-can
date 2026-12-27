// Prozess- & SOP-Generator: drei Ansichten (Editor, RACI-Matrix, Dokument) auf EINE Datenstruktur. Jede Änderung wirkt sofort in allen dreien.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { LuCheck, LuFileText, LuGitBranch, LuPlus, LuShieldAlert, LuShieldCheck, LuSparkles, LuTable, LuTrash2, LuWorkflow, LuX } from 'react-icons/lu';
import { PROC_KIND_LABEL, type DokRevision, type Dokument, type ProcEdge, type ProcFlow, type ProcKind, type ProcNode, type Raci } from '../types';
import { act, useStore } from '../lib/store';
import { actD } from '../lib/dokStore';
import { audienceOptions, revLabel } from '../lib/dokLogic';
import {
  RACI_CYCLE, RACI_LABEL, RACI_ROW_LABEL, appendAfter, inRow, toggleRow, type RaciRow, checkFlow, hasA, hasR, insertOnEdge, isActivity, layoutFlow, newRole, outEdges, patchNode, removeNode, removeRole, reviewFlow, rolesWith, setKind, setRaci,
  setTarget, shortFor, type ProcIssue,
} from '../lib/procLogic';
import { aiBuild, aiSourceLabel, aiText } from '../lib/procAi';
import { FlowDiagram, SopTable, roleTint, symbol } from '../components/ProcView';
import { Btn, Card, Empty, Notice, SelectField, TextField } from '../components/ui';
import { cx, fmtDate } from '../lib/util';
import { toast } from '../lib/toast';

type Tab = 'editor' | 'matrix' | 'dokument';
const ADDABLE: ProcKind[] = ['step', 'decision', 'doc', 'data', 'sub', 'end'];
const SHORT_KIND: Record<ProcKind, string> = { start: 'Start', end: 'Ende', step: 'Schritt', decision: 'Entscheidung', doc: 'Dokument', data: 'Daten', sub: 'Teilprozess' };
const AiTag = () => <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-900">KI-Vorschlag (ungeprüft)</span>;
const KindIcon = ({ k }: { k: ProcKind }) => <svg viewBox="-22 -14 44 28" width="40" height="26" aria-hidden>{symbol(k, 38, k === 'decision' ? 24 : 20, { fill: '#fff', stroke: '#1e293b', sw: 1.4 })}</svg>;
const RACI_TONE: Record<Raci, string> = { R: 'bg-brand-700 text-white border-brand-700', A: 'bg-orange-500 text-orange-950 border-orange-600', RA: 'bg-brand-700 text-white border-orange-500 ring-2 ring-orange-400', C: 'bg-slate-200 text-slate-900 border-slate-400', I: 'bg-white text-slate-700 border-slate-400' };

export function ProcEditor({ d, r, edit, sel, setSel }: { d: Dokument; r: DokRevision; edit: boolean; sel: string | null; setSel: (id: string | null) => void }) {
  const s = useStore((x) => x);
  const flow = r.flow;
  const [tab, setTab] = useState<Tab>('editor');
  const [adding, setAdding] = useState<null | { edge?: string; node?: string; label: ProcEdge['label']; key: string }>(null);
  const [showIssues, setShowIssues] = useState(false);
  const [pop, setPop] = useState<null | { node: string; row: RaciRow; x: number; y: number }>(null);
  const inspector = useRef<HTMLDivElement>(null);
  const L = useMemo(() => (flow ? layoutFlow(flow) : null), [flow]);
  const issues = useMemo(() => (flow && L ? checkFlow(flow, L) : []), [flow, L]);
  const marked = useMemo(() => new Set(issues.filter((i) => i.level === 'err' && i.node).map((i) => i.node!)), [issues]);
  const roleHints = useMemo(() => audienceOptions(s).map((o) => o.label).concat(['QM-Leitung', 'Produktion', 'Lager', 'Vertrieb', 'Geschäftsführung']), [s]);
  useEffect(() => { if (sel && flow && !flow.nodes.some((n) => n.id === sel)) setSel(null); }, [sel, flow, setSel]);
  // Auswahl von außen (Wächter, Review, Matrix) zeigt immer das Detailfenster im Diagramm
  useEffect(() => { if (sel) { setTab('editor'); setTimeout(() => inspector.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60); } }, [sel]);
  if (!flow || !L) return <Card><Empty>Für diese Fassung ist kein Prozess hinterlegt.</Empty></Card>;

  const save = (f: ProcFlow, what: string) => actD.setFlow(d.id, f, what);
  const node = sel ? flow.nodes.find((n) => n.id === sel) : undefined;
  const errs = issues.filter((i) => i.level === 'err'), warns = issues.filter((i) => i.level === 'warn');
  const nm = (n: ProcNode) => `${L.numbers[n.id] ? L.numbers[n.id] + ' ' : ''}„${n.title}“`;
  const pick = (id: string) => { setSel(id); setAdding(null); };
  const add = (kind: ProcKind) => {
    if (!adding) return;
    const res = adding.edge ? insertOnEdge(flow, adding.edge, kind) : appendAfter(flow, adding.node!, kind, adding.label);
    save(res.flow, `${SHORT_KIND[kind]} eingefügt`);
    setAdding(null); pick(res.id);
  };
  const cell = (n: ProcNode, roleId: string, v: '' | Raci) => {
    const res = setRaci(flow, n.id, roleId, v);
    const role = flow.roles.find((x) => x.id === roleId)!;
    save(res.flow, `RACI ${nm(n)} · ${role.name}: ${n.raci[roleId] ?? '–'} → ${v || '–'}${res.displaced.length ? ` (A von ${res.displaced.join(', ')} entfernt, 1-A-Regel)` : ''}`);
    if (res.displaced.length) toast(`1-A-Regel: Nur eine Rolle verantwortet den Schritt. Das A von ${res.displaced.join(', ')} wurde entfernt.`, 'warn');
  };

  const rowToggle = (n: ProcNode, roleId: string, row: RaciRow) => {
    const res = toggleRow(flow, n.id, roleId, row);
    const role = flow.roles.find((x) => x.id === roleId)!;
    const on = inRow(row, n.raci[roleId]);
    save(res.flow, `RACI ${nm(n)} · ${RACI_ROW_LABEL[row]}: ${role.name} ${on ? 'entfernt' : 'zugewiesen'}${res.displaced.length ? ` (statt ${res.displaced.join(', ')}, 1-A-Regel)` : ''}`);
  };
  const popNode = pop ? flow.nodes.find((n) => n.id === pop.node) : undefined;

  const tabs: { k: Tab; label: string; icon: ReactNode }[] = [
    { k: 'editor', label: 'Flussdiagramm', icon: <LuWorkflow aria-hidden /> }, { k: 'matrix', label: 'RACI-Matrix', icon: <LuTable aria-hidden /> }, { k: 'dokument', label: 'Dokument-Vorschau', icon: <LuFileText aria-hidden /> },
  ];

  return (
    <>
      <Card title="Zweck und Geltungsbereich" icon={<LuFileText />}>
        <div className="grid gap-3">
          <TextField label="Zweck" required multiline rows={2} value={r.purpose} disabled={!edit} onCommit={(x) => actD.updateRev(d.id, { purpose: x })} placeholder="Wozu gibt es diesen Prozess? Was soll er sicherstellen?" error={edit && r.purpose.trim().length < 10 && 'Pflichtfeld (mindestens 10 Zeichen)'} />
          <TextField label="Geltungsbereich" multiline rows={2} value={r.scope} disabled={!edit} onCommit={(x) => actD.updateRev(d.id, { scope: x })} placeholder="Für wen und wo gilt er? (Abteilung, Arbeitsplatz, Produkt)" />
          <TextField label="Mitgeltende Unterlagen" value={r.related} disabled={!edit} onCommit={(x) => actD.updateRev(d.id, { related: x })} placeholder="z. B. FB-021 Prüfprotokoll Wareneingang" />
        </div>
      </Card>

      <Card id="proc-editor">
        <div className="no-print flex flex-wrap items-center gap-1.5" data-testid="proc-editor" role="tablist" aria-label="Ansicht des Prozesses">
          {tabs.map((t) => (
            <button key={t.k} type="button" role="tab" aria-selected={tab === t.k} onClick={() => setTab(t.k)} data-testid={`proc-tab-${t.k}`}
              className={cx('inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-semibold', tab === t.k ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50')}>{t.icon}{t.label}</button>
          ))}
          <button type="button" onClick={() => setShowIssues((v) => !v)} aria-expanded={showIssues} data-testid="proc-guard"
            className={cx('ml-auto inline-flex items-center gap-1.5 rounded-full border px-3 py-2 text-xs font-bold', errs.length ? 'border-red-300 bg-red-50 text-red-800' : warns.length ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-emerald-300 bg-emerald-50 text-emerald-900')}>
            {errs.length ? <LuShieldAlert aria-hidden /> : <LuShieldCheck aria-hidden />}
            {errs.length ? `${errs.length} ${errs.length === 1 ? 'Fehler' : 'Fehler'}` : 'Regeln erfüllt'}{warns.length ? ` · ${warns.length} ${warns.length === 1 ? 'Hinweis' : 'Hinweise'}` : ''}
          </button>
        </div>
        <p className="no-print mt-2 text-xs text-slate-600">Eine Quelle, drei Ansichten: Was du im Diagramm, in der Matrix oder im Detailfenster änderst, steht sofort auch im Dokument.</p>
        {showIssues && issues.length > 0 && (
          <ul className="no-print mt-2 space-y-1" data-testid="proc-issues">
            {issues.map((i, k) => (
              <li key={k} className={cx('flex items-start gap-2 rounded-xl border px-3 py-1.5 text-xs', i.level === 'err' ? 'border-red-200 bg-red-50 text-red-800' : 'border-amber-200 bg-amber-50 text-amber-900')}>
                <span className="font-bold">{i.level === 'err' ? 'Fehler' : 'Hinweis'}</span>
                {i.node ? <button type="button" className="text-left underline" onClick={() => pick(i.node!)}>{i.text}</button> : <span>{i.text}</span>}
              </li>
            ))}
          </ul>
        )}

        {/* ================= 1) Flussdiagramm ================= */}
        {tab === 'editor' && (
          <div className="mt-3">
            {edit && adding && (
              <div className="no-print mb-3 rounded-2xl border-2 border-orange-300 bg-orange-50 p-3" data-testid="proc-palette">
                <div className="mb-2 flex items-center justify-between gap-2"><span className="text-sm font-semibold text-orange-950">Was soll {adding.label ? `am ${adding.label}-Ausgang` : 'hier'} eingefügt werden?</span><Btn small variant="secondary" icon={<LuX />} onClick={() => setAdding(null)}>Abbrechen</Btn></div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {ADDABLE.map((k) => (
                    <button key={k} type="button" onClick={() => add(k)} data-testid={`add-${k}`} className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-left text-xs font-semibold text-slate-800 hover:border-brand-600 hover:bg-brand-50">
                      <KindIcon k={k} /><span>{PROC_KIND_LABEL[k]}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {edit && !adding && <p className="no-print mb-2 text-xs text-slate-600"><b>+</b> fügt ein Element ein · Klick auf eines der vier Felder rechts am Schritt (R, A, C, I) weist direkt eine Rolle zu · Klick auf die Box öffnet die Details.</p>}
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-slate-50/60 p-2">
              <FlowDiagram flow={flow} layout={L} selected={sel} marked={marked} pending={adding?.key} label={`Flussdiagramm ${d.title}`}
                handlers={{ onSelect: pick, onRaci: edit ? (id, row, at) => { setAdding(null); setPop({ node: id, row, x: at.x, y: at.y }); } : undefined, onPlusEdge: edit ? (id) => { setAdding({ edge: id, label: '', key: id }); setSel(null); } : undefined, onPlusNode: edit ? (id, label) => { setAdding({ node: id, label, key: `${id}/${label}` }); setSel(null); } : undefined }} />
            </div>
            {flow.roles.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-700" aria-label="Farben der Rollen" data-testid="role-legend">
                {flow.roles.map((ro) => <li key={ro.id} className="inline-flex items-center gap-1.5"><span className="inline-block h-3 w-3 rounded-sm border border-slate-400" style={{ background: roleTint(flow, ro.id) }} aria-hidden /><span className="font-mono font-bold">{ro.short}</span> {ro.name}</li>)}
              </ul>
            )}
            {pop && popNode && edit && <RaciPopover flow={flow} node={popNode} row={pop.row} x={pop.x} y={pop.y} hints={roleHints} onClose={() => setPop(null)} onToggle={(roleId) => { rowToggle(popNode, roleId, pop.row); if (pop.row === 'A') setPop(null); }}
              onCreate={(name) => { const ro = newRole(flow, name); const res = toggleRow({ ...flow, roles: [...flow.roles, ro] }, popNode.id, ro.id, pop.row); save(res.flow, `Rolle „${ro.name}“ angelegt und bei ${nm(popNode)} als ${RACI_ROW_LABEL[pop.row]} zugewiesen`); if (pop.row === 'A') setPop(null); }} />}
            <div ref={inspector}>
              {node ? <Inspector key={node.id} d={d} flow={flow} node={node} nr={L.numbers[node.id]} edit={edit} save={save} onClose={() => setSel(null)} onCell={cell} issues={issues.filter((i) => i.node === node.id)} />
                : <p className="no-print mt-3 rounded-xl border border-dashed border-slate-300 px-3 py-3 text-center text-xs text-slate-600">Klicke ein Element im Diagramm an, um Titel, Arbeitsanweisung und Verantwortliche zu {edit ? 'bearbeiten' : 'sehen'}.</p>}
            </div>
          </div>
        )}

        {/* ================= 2) RACI-Matrix ================= */}
        {tab === 'matrix' && (
          <div className="mt-3">
            {flow.roles.length === 0 ? <Notice kind="warn">Noch keine Rolle angelegt. Lege unten die Stellen an, die am Prozess beteiligt sind.</Notice> : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm" data-testid="raci-table">
                  <thead>
                    <tr className="border-b-2 border-slate-300">
                      <th className="px-2 py-2 text-left text-[11px] font-bold uppercase tracking-wide text-slate-600">Schritt</th>
                      {flow.roles.map((ro) => <th key={ro.id} className="px-1 py-2 text-center text-[11px] font-bold text-slate-700" title={ro.name}><span className="block font-mono text-xs">{ro.short}</span><span className="block max-w-[84px] truncate font-medium text-slate-600">{ro.name}</span></th>)}
                      <th className="px-2 py-2 text-left text-[11px] font-bold uppercase tracking-wide text-slate-600">Regeln</th>
                    </tr>
                  </thead>
                  <tbody>
                    {L.order.map((id) => flow.nodes.find((n) => n.id === id)!).filter((n) => isActivity(n.kind) && !L.unreachable.has(n.id)).map((n) => {
                      const rc = rolesWith(flow, n, hasR).length, ac = rolesWith(flow, n, hasA).length;
                      return (
                        <tr key={n.id} className={cx('border-b border-slate-100', (!rc || ac > 1) && 'bg-red-50/60')} data-testid="raci-row">
                          <th scope="row" className="px-2 py-2 text-left font-medium"><button type="button" className="text-left hover:underline" onClick={() => pick(n.id)}><span className="mr-1.5 font-mono text-xs font-bold text-brand-700">{L.numbers[n.id]}</span>{n.title}{n.kind === 'decision' && <LuGitBranch className="ml-1 inline text-slate-500" aria-label="Entscheidung" />}</button></th>
                          {flow.roles.map((ro) => { const v = n.raci[ro.id]; const next = RACI_CYCLE[(RACI_CYCLE.indexOf(v ?? '') + 1) % RACI_CYCLE.length]; return (
                            <td key={ro.id} className="px-1 py-1.5 text-center">
                              <button type="button" disabled={!edit} onClick={() => cell(n, ro.id, next)} data-testid="raci-cell" data-v={v ?? ''} aria-label={`${n.title}, ${ro.name}: ${v ? RACI_LABEL[v] : 'nicht beteiligt'}${edit ? ' – klicken zum Ändern' : ''}`}
                                className={cx('h-9 w-11 rounded-lg border text-xs font-extrabold disabled:cursor-default', v ? RACI_TONE[v] : 'border-dashed border-slate-300 bg-white text-slate-400 hover:border-brand-500')}>{v === 'RA' ? 'R/A' : v ?? '·'}</button>
                            </td>
                          ); })}
                          <td className="px-2 py-2 text-xs">{!rc ? <span className="font-semibold text-red-700">R fehlt</span> : ac > 1 ? <span className="font-semibold text-red-700">mehr als ein A</span> : !ac ? <span className="font-semibold text-amber-800">kein A</span> : <span className="text-emerald-800"><LuCheck className="inline" aria-hidden /> in Ordnung</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-2 text-xs text-slate-600"><b>R</b> führt aus (mindestens eine Rolle je Schritt) · <b>A</b> verantwortet und entscheidet (höchstens eine – die 1-A-Regel wird erzwungen) · <b>C</b> wirkt mit · <b>I</b> wird informiert. {edit && 'Klick auf ein Feld wechselt: leer → R → A → R/A → C → I.'}</p>
            <RoleManager flow={flow} edit={edit} save={save} hints={roleHints} />
          </div>
        )}

        {/* ================= 3) Dokument-Vorschau ================= */}
        {tab === 'dokument' && (
          <div className="mt-3">
            <div className="no-print mb-2 flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-slate-600">So sieht das Dokument aus. „Öffnen / als PDF exportieren“ oben erzeugt die druckfertige A4-Fassung mit Dokumentensteuerung.</p></div>
            <div className="mx-auto max-w-[800px] rounded-xl border border-slate-300 bg-white p-4 shadow-sm sm:p-6" data-testid="sop-preview">
              <table className="w-full border-collapse text-[11.5px]">
                <tbody>
                  <tr><th className="w-36 border border-slate-400 bg-slate-100 px-2 py-1 text-left font-semibold">Prozess</th><td className="border border-slate-400 px-2 py-1 font-semibold" colSpan={3}>{d.title}</td></tr>
                  <tr><th className="border border-slate-400 bg-slate-100 px-2 py-1 text-left font-semibold">Dokument-Nr.</th><td className="border border-slate-400 px-2 py-1 font-mono">{d.nr}</td><th className="w-28 border border-slate-400 bg-slate-100 px-2 py-1 text-left font-semibold">Version</th><td className="border border-slate-400 px-2 py-1">Rev. {revLabel(d, r)}{r.status === 'entwurf' || r.status === 'in_pruefung' ? ' (Entwurf)' : ''}</td></tr>
                  <tr><th className="border border-slate-400 bg-slate-100 px-2 py-1 text-left font-semibold">Prozessverantwortlich</th><td className="border border-slate-400 px-2 py-1">{d.owner || '–'}</td><th className="border border-slate-400 bg-slate-100 px-2 py-1 text-left font-semibold">Gültig ab</th><td className="border border-slate-400 px-2 py-1">{r.validFrom ? fmtDate(r.validFrom) : 'nach Freigabe'}</td></tr>
                </tbody>
              </table>
              {r.purpose && <><h3 className="mt-4 text-[12.5px] font-bold text-slate-900">1 Zweck</h3><p className="whitespace-pre-wrap text-[11.5px] text-slate-800">{r.purpose}</p></>}
              {r.scope && <><h3 className="mt-3 text-[12.5px] font-bold text-slate-900">2 Geltungsbereich</h3><p className="whitespace-pre-wrap text-[11.5px] text-slate-800">{r.scope}</p></>}
              <h3 className="mb-1.5 mt-3 text-[12.5px] font-bold text-slate-900">3 Ablaufbeschreibung</h3>
              <SopTable flow={flow} />
              {r.related && <><h3 className="mt-3 text-[12.5px] font-bold text-slate-900">4 Mitgeltende Unterlagen</h3><p className="whitespace-pre-wrap text-[11.5px] text-slate-800">{r.related}</p></>}
            </div>
          </div>
        )}
      </Card>
    </>
  );
}

// ---------- Rollen-Auswahl direkt am Schritt (öffnet sich an der Mausposition) ----------
function RaciPopover({ flow, node, row, x, y, hints, onToggle, onCreate, onClose }: { flow: ProcFlow; node: ProcNode; row: RaciRow; x: number; y: number; hints: string[]; onToggle: (roleId: string) => void; onCreate: (name: string) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    opener.current = document.activeElement;
    input.current?.focus();
    const down = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    const t = setTimeout(() => document.addEventListener('mousedown', down), 0);
    document.addEventListener('keydown', key, true);
    return () => { clearTimeout(t); document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key, true); (opener.current as HTMLElement | null)?.focus?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const single = row === 'A';
  const f = q.trim().toLowerCase();
  const list = flow.roles.filter((r) => !f || r.name.toLowerCase().includes(f) || r.short.toLowerCase().includes(f));
  const exact = flow.roles.some((r) => r.name.toLowerCase() === f);
  const ideas = hints.filter((h, i) => hints.indexOf(h) === i && !flow.roles.some((r) => r.name.toLowerCase() === h.toLowerCase()) && (!f || h.toLowerCase().includes(f))).slice(0, 4);
  const W = 268, vw = typeof window === 'undefined' ? 1200 : window.innerWidth, vh = typeof window === 'undefined' ? 800 : window.innerHeight;
  const left = Math.max(8, Math.min(x + 6, vw - W - 8)), top = Math.max(8, Math.min(y + 6, vh - 340));
  return createPortal(
    <div ref={box} role="dialog" aria-label={`${RACI_ROW_LABEL[row]} für ${node.title} wählen`} data-testid="raci-pop" style={{ position: 'fixed', left, top, width: W, zIndex: 80 }} className="rounded-2xl border border-slate-300 bg-white p-3 shadow-2xl">
      <div className="mb-2 flex items-start justify-between gap-2">
        <div><p className="text-sm font-bold text-slate-900"><span className="mr-1.5 rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-white">{row}</span>{RACI_ROW_LABEL[row]}</p><p className="text-[11px] text-slate-600">{single ? 'Genau eine Rolle (1-A-Regel).' : 'Mehrere Rollen möglich.'}</p></div>
        <button type="button" onClick={onClose} aria-label="Schließen" className="rounded-lg p-1 text-slate-600 hover:bg-slate-100"><LuX aria-hidden /></button>
      </div>
      <label className="sr-only" htmlFor="raci-pop-q">Rolle suchen</label>
      <input id="raci-pop-q" ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rolle suchen oder neu eingeben …" data-testid="raci-pop-search"
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (list.length === 1) onToggle(list[0].id); else if (!list.length && q.trim().length >= 2) { onCreate(q.trim()); setQ(''); } } }}
        className="mb-2 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm placeholder:text-slate-500" />
      <ul className="max-h-48 space-y-0.5 overflow-auto" role={single ? 'radiogroup' : 'group'} aria-label="Rollen">
        {list.map((r) => { const on = inRow(row, node.raci[r.id]); const other = node.raci[r.id] && !on ? node.raci[r.id] : ''; return (
          <li key={r.id}>
            <label className={cx('flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-100', on && 'bg-brand-50')}>
              <input type={single ? 'radio' : 'checkbox'} name="raci-pop" checked={on} onChange={() => onToggle(r.id)} onClick={() => { if (single && on) onToggle(r.id); }} className="h-4 w-4 accent-brand-700" data-testid="raci-pop-opt" />
              <span className="inline-block h-3 w-3 shrink-0 rounded-sm border border-slate-400" style={{ background: roleTint(flow, r.id) }} aria-hidden />
              <span className="min-w-0 flex-1 truncate text-slate-900">{r.name}</span>
              <span className="font-mono text-[11px] font-bold text-slate-600">{r.short}</span>
              {other && <span className="rounded bg-slate-200 px-1 text-[10px] font-bold text-slate-700" title="Diese Rolle steht bei diesem Schritt derzeit in einem anderen Feld und wird umgesetzt">jetzt {other === 'RA' ? 'R/A' : other}</span>}
            </label>
          </li>
        ); })}
        {!list.length && <li className="px-2 py-1.5 text-xs text-slate-600">Keine Rolle gefunden.</li>}
      </ul>
      {(ideas.length > 0 || (q.trim().length >= 2 && !exact)) && (
        <div className="mt-2 border-t border-slate-200 pt-2">
          <p className="mb-1 text-[11px] font-semibold text-slate-600">Neue Rolle anlegen und zuweisen</p>
          <div className="flex flex-wrap gap-1">
            {q.trim().length >= 2 && !exact && <button type="button" onClick={() => { onCreate(q.trim()); setQ(''); }} data-testid="raci-pop-create" className="rounded-full border border-brand-600 bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-800">+ „{q.trim()}“</button>}
            {ideas.map((h) => <button key={h} type="button" onClick={() => onCreate(h)} className="rounded-full border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-brand-500">+ {h}</button>)}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}

// ---------- Detailfenster zu einem Element ----------
function Inspector({ d, flow, node, nr, edit, save, onClose, onCell, issues }: { d: Dokument; flow: ProcFlow; node: ProcNode; nr?: string; edit: boolean; save: (f: ProcFlow, what: string) => void; onClose: () => void; onCell: (n: ProcNode, roleId: string, v: '' | Raci) => void; issues: ProcIssue[] }) {
  const [draft, setDraft] = useState<null | { text: string; src: string; note?: string }>(null);
  const [busy, setBusy] = useState(false);
  const outs = outEdges(flow, node.id);
  const label = `${nr ? nr + ' ' : ''}„${node.title}“`;
  const targets = flow.nodes.filter((n) => n.id !== node.id && n.kind !== 'start').map((n) => ({ value: n.id, label: `${PROC_KIND_LABEL[n.kind].split(' ')[0]}: ${n.title || '(ohne Titel)'}` }));
  const conn = (lbl: ProcEdge['label'], title: string) => (
    <SelectField key={lbl} label={title} value={outs.find((e) => e.label === lbl)?.to ?? ''} disabled={!edit} options={targets} placeholder="– noch nicht verbunden –"
      onCommit={(v) => save(setTarget(flow, node.id, lbl, v), `${label}: ${lbl || 'weiter'} → ${v ? `„${flow.nodes.find((n) => n.id === v)?.title}“` : 'gelöst'}`)} />
  );
  const suggest = async () => { setBusy(true); const res = await aiText(flow, node, d.title); setBusy(false); setDraft({ text: res.value, src: aiSourceLabel(res.mode), note: res.note }); };
  const kinds: ProcKind[] = node.kind === 'start' ? ['start'] : ['step', 'decision', 'doc', 'data', 'sub', 'end'];
  const canDelete = edit && node.kind !== 'start';
  return (
    <div className="mt-3 rounded-2xl border-2 border-brand-600 bg-white p-3.5" data-testid="proc-inspector">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {nr && <span className="rounded-full bg-brand-700 px-2.5 py-0.5 font-mono text-xs font-bold text-white">{nr}</span>}
        <h3 className="min-w-0 flex-1 text-sm font-bold text-slate-900">Details: {node.title || '(ohne Titel)'}</h3>
        <Btn small variant="secondary" icon={<LuX />} onClick={onClose}>Schließen</Btn>
      </div>
      {issues.length > 0 && <div className="mb-3 space-y-1">{issues.map((i, k) => <p key={k} className={cx('rounded-lg px-2.5 py-1.5 text-xs font-medium', i.level === 'err' ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900')}>{i.text}</p>)}</div>}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><TextField label={node.kind === 'decision' ? 'Frage (mit Ja oder Nein zu beantworten)' : 'Titel'} required value={node.title} disabled={!edit} onCommit={(v) => save(patchNode(flow, node.id, { title: v.trim() }), `Titel: „${node.title}“ → „${v.trim()}“`)} name="node-title" /></div>
        <SelectField label="Art des Elements" required value={node.kind} disabled={!edit || node.kind === 'start'} options={kinds.map((k) => ({ value: k, label: PROC_KIND_LABEL[k] }))} onCommit={(v) => v && save(setKind(flow, node.id, v as ProcKind), `${label}: Art → ${PROC_KIND_LABEL[v as ProcKind]}`)} />
        {node.kind === 'decision' ? <>{conn('Ja', 'Bei Ja weiter mit')}{conn('Nein', 'Bei Nein weiter mit')}</> : node.kind !== 'end' ? conn('', 'Weiter mit') : <div />}
        {node.kind !== 'start' && node.kind !== 'end' && (
          <div className="sm:col-span-2">
            <TextField label={node.kind === 'decision' ? 'Entscheidungskriterium / Erläuterung' : 'Arbeitsanweisung (was genau ist zu tun?)'} multiline rows={3} value={node.text} disabled={!edit} onCommit={(v) => save(patchNode(flow, node.id, { text: v }), `${label}: Arbeitsanweisung geändert`)} name="node-text" />
            {edit && <div className="mt-1.5"><Btn small variant="soft" icon={<LuSparkles />} disabled={busy} onClick={() => void suggest()} data-testid="ai-node-text">{busy ? 'KI formuliert …' : 'KI: Arbeitsanweisung vorschlagen'}</Btn></div>}
            {draft && (
              <div data-suggestion className="mt-2 rounded-lg border-2 border-dashed border-amber-300 bg-amber-50/60 p-3">
                <div className="mb-1 flex flex-wrap items-center gap-2"><AiTag /><span className="text-[11px] font-semibold text-slate-600">{draft.src}</span></div>
                {draft.note && <p className="mb-1 text-[11px] text-amber-900">{draft.note}</p>}
                <p className="whitespace-pre-wrap text-sm text-slate-800">{draft.text}</p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <Btn small variant="success" icon={<LuCheck />} data-testid="ai-node-apply" onClick={() => { save(patchNode(flow, node.id, { text: draft.text }), `${label}: Arbeitsanweisung aus KI-Vorschlag übernommen`); act.logAI('dok', d.id, d.nr, `Arbeitsanweisung zu ${label} übernommen`); setDraft(null); toast('Übernommen – bitte fachlich prüfen und Lücken („__“) ausfüllen.'); }}>Prüfen &amp; übernehmen</Btn>
                  <Btn small variant="secondary" icon={<LuX />} onClick={() => setDraft(null)}>Verwerfen</Btn>
                </div>
              </div>
            )}
          </div>
        )}
        {isActivity(node.kind) && node.kind !== 'decision' && <>
          <TextField label="Input (was wird gebraucht?)" value={node.input} disabled={!edit} onCommit={(v) => save(patchNode(flow, node.id, { input: v }), `${label}: Input geändert`)} />
          <TextField label="Output (was ist das Ergebnis?)" value={node.output} disabled={!edit} onCommit={(v) => save(patchNode(flow, node.id, { output: v }), `${label}: Output geändert`)} />
        </>}
      </div>
      {isActivity(node.kind) && (
        <div className="mt-3">
          <p className="mb-1.5 text-xs font-semibold text-slate-700">Wer ist beteiligt? (RACI) <span className="text-red-600">*</span></p>
          {flow.roles.length === 0 ? <p className="text-xs text-amber-800">Noch keine Rolle angelegt – im Reiter „RACI-Matrix“ hinzufügen.</p> : (
            <ul className="space-y-1.5" data-testid="node-raci">
              {flow.roles.map((ro) => (
                <li key={ro.id} className="flex flex-wrap items-center gap-2">
                  <span className="w-40 min-w-0 truncate text-sm text-slate-800"><span className="mr-1 font-mono text-xs font-bold text-slate-600">{ro.short}</span>{ro.name}</span>
                  <span className="flex gap-1" role="group" aria-label={`RACI für ${ro.name}`}>
                    {RACI_CYCLE.map((v) => { const on = (node.raci[ro.id] ?? '') === v; return <button key={v || 'x'} type="button" disabled={!edit} aria-pressed={on} title={v ? RACI_LABEL[v] : 'nicht beteiligt'} onClick={() => onCell(node, ro.id, v)} className={cx('h-8 min-w-[34px] rounded-lg border px-1.5 text-xs font-extrabold disabled:cursor-default', on ? (v ? RACI_TONE[v] : 'border-slate-500 bg-slate-100 text-slate-700') : 'border-slate-300 bg-white text-slate-500 hover:border-brand-500')}>{v === 'RA' ? 'R/A' : v || '–'}</button>; })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {canDelete && <div className="mt-3 border-t border-slate-100 pt-3"><Btn small variant="danger" icon={<LuTrash2 />} data-testid="node-delete" onClick={() => { save(removeNode(flow, node.id), `${SHORT_KIND[node.kind]} ${label} entfernt`); onClose(); }}>Element entfernen</Btn></div>}
    </div>
  );
}

// ---------- Rollen ----------
function RoleManager({ flow, edit, save, hints }: { flow: ProcFlow; edit: boolean; save: (f: ProcFlow, what: string) => void; hints: string[] }) {
  const [name, setName] = useState('');
  const add = (n: string) => {
    const x = n.trim();
    if (x.length < 2) return;
    if (flow.roles.some((r) => r.name.toLowerCase() === x.toLowerCase())) { toast('Diese Rolle gibt es schon.', 'warn'); return; }
    save({ ...flow, roles: [...flow.roles, newRole(flow, x)] }, `Rolle „${x}“ angelegt`); setName('');
  };
  const free = hints.filter((h, i) => hints.indexOf(h) === i && !flow.roles.some((r) => r.name.toLowerCase() === h.toLowerCase()));
  return (
    <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-3" data-testid="role-manager">
      <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">Rollen / Abteilungen im Prozess</p>
      {flow.roles.length > 0 && (
        <ul className="mb-3 grid gap-2 sm:grid-cols-2">
          {flow.roles.map((ro) => (
            <li key={ro.id} className="flex items-end gap-2 rounded-xl border border-slate-200 bg-white p-2">
              <div className="w-20"><TextField label="Kürzel" value={ro.short} disabled={!edit} onCommit={(v) => { const x = v.trim().toUpperCase().slice(0, 5); if (!x || flow.roles.some((o) => o.id !== ro.id && o.short.toUpperCase() === x)) { toast('Kürzel leer oder schon vergeben.', 'warn'); return; } save({ ...flow, roles: flow.roles.map((o) => (o.id === ro.id ? { ...o, short: x } : o)) }, `Rolle „${ro.name}“: Kürzel ${ro.short} → ${x}`); }} /></div>
              <div className="min-w-0 flex-1"><TextField label="Bezeichnung" value={ro.name} disabled={!edit} onCommit={(v) => { const x = v.trim(); if (x.length < 2) return; save({ ...flow, roles: flow.roles.map((o) => (o.id === ro.id ? { ...o, name: x } : o)) }, `Rolle „${ro.name}“ → „${x}“`); }} /></div>
              {edit && <button type="button" aria-label={`Rolle ${ro.name} entfernen`} onClick={() => save(removeRole(flow, ro.id), `Rolle „${ro.name}“ entfernt (samt ihrer RACI-Einträge)`)} className="mb-0.5 rounded-lg border border-red-200 bg-white p-2 text-red-700 hover:bg-red-50"><LuTrash2 aria-hidden /></button>}
            </li>
          ))}
        </ul>
      )}
      {edit && (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[200px] flex-1"><TextField label="Neue Rolle" value={name} onChange={setName} placeholder="z. B. Wareneingang" name="role-new" hint={name.trim().length >= 2 ? `Kürzel wird: ${shortFor(name, flow.roles.map((r) => r.short))}` : undefined} /></div>
            <Btn variant="soft" icon={<LuPlus />} disabled={name.trim().length < 2} onClick={() => add(name)} data-testid="role-add">Hinzufügen</Btn>
          </div>
          {free.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{free.slice(0, 10).map((h) => <button key={h} type="button" onClick={() => add(h)} className="rounded-full border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-brand-500">+ {h}</button>)}</div>}
        </>
      )}
    </div>
  );
}

// ---------- KI-Assistent (rechte Spalte) ----------
export function ProcAiCard({ d, r, edit, onPick }: { d: Dokument; r: DokRevision; edit: boolean; onPick: (id: string) => void }) {
  const [kw, setKw] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<null | { flow: ProcFlow; src: string; note?: string }>(null);
  const [review, setReview] = useState<ProcIssue[] | null>(null);
  const flow = r.flow;
  if (!flow) return null;
  const build = async () => { setBusy(true); setReview(null); const res = await aiBuild(kw, flow.roles); setBusy(false); setDraft({ flow: res.value, src: aiSourceLabel(res.mode), note: res.note }); };
  const steps = draft ? draft.flow.nodes.filter((n) => isActivity(n.kind)).length : 0;
  const hasWork = flow.nodes.filter((n) => isActivity(n.kind)).length > 1;
  return (
    <Card tone="ai" title="KI-Assistent: Prozess" icon={<LuSparkles className="text-amber-500" />}>
      <p className="mb-3 text-xs text-slate-600">Vorschläge sind <b>Entwürfe</b>. Erst mit „Prüfen &amp; übernehmen“ landen sie im Prozess.</p>
      <div className={cx(!edit && 'opacity-60')}>
        <label htmlFor="proc-kw" className="mb-1 block text-xs font-semibold text-slate-700">1 · Prozess-Gerüst aus Stichworten</label>
        <textarea id="proc-kw" value={kw} onChange={(e) => setKw(e.target.value)} disabled={!edit} rows={3} data-testid="ai-kw" placeholder="z. B. Warenannahme, Sichtkontrolle, wenn ok -> Lager, wenn defekt -> Sperrlager" className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm placeholder:text-slate-500" />
        <p className="mt-1 text-[11px] text-slate-600">Schritte mit Komma trennen. Verzweigung: „wenn … -&gt; …“.</p>
        <div className="mt-2"><Btn variant="soft" icon={<LuSparkles />} disabled={!edit || busy || kw.trim().length < 5} onClick={() => void build()} data-testid="ai-build">{busy ? 'KI baut das Gerüst …' : 'Gerüst erzeugen'}</Btn></div>
      </div>
      {draft && (
        <div data-suggestion className="mt-3 rounded-lg border-2 border-dashed border-amber-300 bg-amber-50/60 p-3" data-testid="ai-build-draft">
          <div className="mb-1 flex flex-wrap items-center gap-2"><AiTag /><span className="text-[11px] font-semibold text-slate-600">{draft.src} · {steps} Schritte</span></div>
          {draft.note && <p className="mb-1 text-[11px] text-amber-900">{draft.note}</p>}
          <div className="max-h-[420px] overflow-auto rounded-lg border border-amber-200 bg-white p-1"><FlowDiagram flow={draft.flow} fit label="Vorschau des vorgeschlagenen Prozesses" /></div>
          {hasWork && <p className="mt-2 text-[11px] font-semibold text-amber-900">Achtung: Übernehmen ersetzt den bisherigen Ablauf dieses Entwurfs.</p>}
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Btn small variant="success" icon={<LuCheck />} data-testid="ai-build-apply" onClick={() => { actD.setFlow(d.id, draft.flow, `Prozess-Gerüst aus KI-Vorschlag übernommen (${steps} Schritte)`); act.logAI('dok', d.id, d.nr, `Prozess-Gerüst übernommen (${steps} Schritte)`); setDraft(null); setKw(''); toast('Gerüst übernommen – jetzt Verantwortliche und Arbeitsanweisungen ergänzen.'); }}>Prüfen &amp; übernehmen</Btn>
            <Btn small variant="secondary" icon={<LuX />} onClick={() => setDraft(null)}>Verwerfen</Btn>
          </div>
        </div>
      )}
      <div className="mt-4 border-t border-amber-200/70 pt-3">
        <p className="mb-1 text-xs font-semibold text-slate-700">2 · Arbeitsanweisung je Schritt</p>
        <p className="text-[11px] text-slate-600">Schritt im Diagramm anklicken → „KI: Arbeitsanweisung vorschlagen“.</p>
      </div>
      <div className="mt-3 border-t border-amber-200/70 pt-3">
        <p className="mb-1.5 text-xs font-semibold text-slate-700">3 · Prozess-Review</p>
        <Btn variant="soft" icon={<LuShieldCheck />} onClick={() => setReview(reviewFlow(flow))} data-testid="ai-proc-review">Prozess prüfen</Btn>
        {review && (
          <ul className="mt-2 space-y-1.5" data-testid="ai-review-list">
            {review.length === 0 && <li className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs text-emerald-900">Keine Logikfehler gefunden: Jeder Weg führt zum Ende, jede Entscheidung hat Ja und Nein, jeder Schritt hat R und A. Die fachliche Prüfung bleibt bei dir.</li>}
            {review.map((i, k) => (
              <li key={k} className={cx('rounded-lg border px-2.5 py-1.5 text-xs', i.level === 'err' ? 'border-red-200 bg-red-50 text-red-800' : 'border-amber-200 bg-amber-50 text-amber-900')}>
                <b>{i.level === 'err' ? 'Fehler: ' : 'Hinweis: '}</b>{i.node ? <button type="button" className="text-left underline" onClick={() => onPick(i.node!)}>{i.text}</button> : i.text}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
