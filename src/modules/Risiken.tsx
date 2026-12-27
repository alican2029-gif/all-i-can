// Risiken & Chancen (ISO 9001:2026 6.1): 5×5-Matrix (X = Auswirkung, Y = Wahrscheinlichkeit),
// Klick → Seitenleiste „Wie mindern wir das Risiko?“. Die Managementbewertung (9.3) ist ein eigenes Werkzeug
// (Managementbewertung.tsx) und liest die Risiken von hier aus (9.3.2 g, h).
import { SupplierPicker } from '../components/SupplierPicker';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  LuArrowUpRight, LuCheck, LuCircleCheck, LuClipboardList, LuPencil, LuPlus, LuShieldAlert, LuSparkles, LuTarget, LuTriangleAlert, LuWandSparkles,
} from 'react-icons/lu';
import type { AppState, Risk, RiskKind, RiskRating } from '../types';
import { act, getState, useStore } from '../lib/store';
import { canAccess, usePerm, type Area } from '../lib/perm';
import { go, Link } from '../lib/router';
import { toast } from '../lib/toast';
import { savedNr, trackNr, useNrPending } from '../lib/db/adapter';
import { cx, fmtDate, todayISO } from '../lib/util';
import { plural } from '../lib/plural';
import { PersonList, PersonNote } from '../components/PersonField';
import { activeProcs, procNr } from '../lib/mapLogic';
import { catFilter, catLabel, catOptions } from '../lib/picklists';
import {
  ACTION_FROM, BAND_HEX, BAND_LABEL, CHANCE_BAND_LABEL, CHANCE_IMPACT_LABEL, IMPACT_LABEL, LIKELIHOOD_LABEL, STRATEGY_LABEL, activeRisks, bandCounts, bandOf,
  currentRating, currentScore, matrix, measuresOf, riskIssues, riskStatus, riskSuggestions, scoreOf, statusLabel, type Band, type RiskSuggestion,
} from '../lib/riskLogic';
import { actR, emptyRisk, riskBlockers, type RiskDraft } from '../lib/riskStore';
import { assetBase } from '../lib/assetLogic';
import { ToolFrame } from '../components/ToolFrame';
import { AuditCompact } from '../components/AuditTrail';
import { Drawer } from '../components/Drawer';
import { StackBar } from '../components/MiniCharts';
import { Btn, Card, Dialog, Empty, Hint, Notice } from '../components/ui';

const inp = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm';
const lbl = 'mb-1 block text-xs font-semibold text-slate-700';
/** Zellfarben je Band (Risiken: grün → rot; Chancen: hell → kräftig blaugrün). Weiße Schrift nie auf hellen Tönen. */
const CELL: Record<RiskKind, Record<Band, string>> = {
  risiko: { gering: 'bg-emerald-100', mittel: 'bg-yellow-200', hoch: 'bg-orange-300', kritisch: 'bg-red-400' },
  chance: { gering: 'bg-slate-100', mittel: 'bg-cyan-100', hoch: 'bg-teal-200', kritisch: 'bg-teal-300' },
};
const BADGE: Record<RiskKind, Record<Band, string>> = {
  risiko: { gering: 'bg-emerald-100 text-emerald-900 border-emerald-300', mittel: 'bg-yellow-100 text-yellow-900 border-yellow-300', hoch: 'bg-orange-100 text-orange-900 border-orange-300', kritisch: 'bg-red-600 text-white border-red-700' },
  chance: { gering: 'bg-slate-100 text-slate-800 border-slate-300', mittel: 'bg-cyan-50 text-cyan-900 border-cyan-300', hoch: 'bg-teal-100 text-teal-900 border-teal-300', kritisch: 'bg-teal-700 text-white border-teal-800' },
};
const bandText = (k: RiskKind, b: Band) => (k === 'chance' ? CHANCE_BAND_LABEL[b] : BAND_LABEL[b]);

const STEPS: [string, string, string] = [
  'Risiken und Chancen (ISO 9001:2026, 6.1.2 / 6.1.3) laufend bewerten und steuern: bei neuen Prozessen, Produkten, Anlagen oder Lieferanten, nach größeren 8D oder Auditabweichungen und einmal im Jahr im Risiko-Workshop vor der Managementbewertung.',
  'Je Risiko: Titel, Kategorie, Prozess, Auswirkung und Wahrscheinlichkeit (je 1–5), verantwortliche Person, Behandlung, Ziel nach Maßnahmen, Maßnahmen und nächste Überprüfung.',
  'Der Status rechnet sich selbst (offen → in Behandlung → Wirksamkeit prüfen → gemindert). Maßnahmen laufen ins Maßnahmen-Cockpit und zu „Meine Aufgaben“. Die Managementbewertung übernimmt den Stand automatisch (9.3.2 g, h).',
];

export function RisikenPage({ param, sub }: { param?: string; sub?: string }) {
  const s = useStore((x) => x);
  // Alte Adressen aus der Zeit vor der Trennung (Lesezeichen, Links in Mails) zur Managementbewertung weiterleiten
  const legacy = param === 'review' ? (sub ? `/managementbewertung/${sub}` : '/managementbewertung') : param === 'bericht' && sub ? `/managementbewertung/${sub}/bericht` : null;
  useEffect(() => { if (legacy) go(legacy); }, [legacy]);
  const risks = activeRisks(s, 'risiko');
  const counts = bandCounts(risks);
  const issues = risks.reduce((n, r) => n + riskIssues(s, r).length, 0);
  const withoutAction = risks.filter((r) => currentScore(r) >= ACTION_FROM && riskStatus(s, r) === 'offen').length;
  const [riskDlg, setRiskDlg] = useState<{ id?: string; draft: RiskDraft } | null>(null);
  const status = counts.kritisch || withoutAction ? 'offen' : issues ? 'in_pruefung' : 'freigegeben';
  const statusLabel = counts.kritisch || withoutAction ? `${counts.kritisch} kritisch · ${withoutAction} ohne Maßnahme` : issues ? plural(issues, 'offener Punkt', 'offene Punkte') : 'alles behandelt';
  const riskId = param === 'matrix' && sub ? sub : null;
  const risk = riskId ? (s.risks ?? []).find((r) => r.id === riskId) : undefined;
  if (legacy) return <Empty>Weiterleitung zur Managementbewertung …</Empty>;
  return (
    <ToolFrame title="Risiken & Chancen" icon={<LuShieldAlert />} subtitle="ISO 9001:2026 – 6.1 Maßnahmen zum Umgang mit Risiken und Chancen" steps={STEPS} status={status} statusLabel={statusLabel}
      onExport={() => window.print()}
      ai={<RiskAi s={s} onTake={(x) => setRiskDlg({ draft: { ...emptyRisk(x.draft.kind), ...x.draft, source: x.key } })} />}
      >
      <MatrixTab s={s} onNew={(k) => setRiskDlg({ draft: emptyRisk(k) })} />
      {risk && <RiskDrawer s={s} r={risk} onClose={() => go('/risiken')} onEdit={() => setRiskDlg({ id: risk.id, draft: { kind: risk.kind, title: risk.title, description: risk.description, category: risk.category, processId: risk.processId, assetId: risk.assetId, supplier: risk.supplier, supplierId: risk.supplierId, impact: risk.impact, likelihood: risk.likelihood, target: risk.target, strategy: risk.strategy, owner: risk.owner, reviewDate: risk.reviewDate, source: risk.source } })} />}
      {riskDlg && <RiskDialog s={s} init={riskDlg} onClose={() => setRiskDlg(null)} />}
    </ToolFrame>
  );
}

// =====================================================================================================
// Risikomatrix
// =====================================================================================================
function MatrixTab({ s, onNew }: { s: AppState; onNew: (k: RiskKind) => void }) {
  const perm = usePerm();
  const [kind, setKind] = useState<RiskKind>('risiko');
  const [view, setView] = useState<'aktuell' | 'ziel'>('aktuell');
  const [moves, setMoves] = useState(false);
  const [cat, setCat] = useState<string>('');
  const [cell, setCell] = useState<{ i: number; l: number } | null>(null);
  const list = activeRisks(s, kind).filter((r) => !cat || r.category === cat);
  const pos = (r: Risk): RiskRating => (view === 'ziel' ? (r.target ?? currentRating(r)) : currentRating(r));
  const m = matrix(list, pos);
  const counts = bandCounts(list, pos);
  const shown = cell ? list.filter((r) => { const p = pos(r); return p.impact === cell.i && p.likelihood === cell.l; }) : list;
  const sorted = [...shown].sort((a, b) => scoreOf(pos(b)) - scoreOf(pos(a)) || a.nr.localeCompare(b.nr));
  const impactLbl = kind === 'chance' ? CHANCE_IMPACT_LABEL : IMPACT_LABEL;
  return (
    <>
      <Card>
        <div className="no-print mb-3 flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-0.5" role="group" aria-label="Art">
            {(['risiko', 'chance'] as const).map((k) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); setCell(null); }} data-testid={`rk-kind-${k}`} className={cx('rounded-lg px-3 py-1.5 text-sm font-bold', kind === k ? 'bg-white text-slate-900 shadow' : 'text-slate-700')}>{k === 'risiko' ? `Risiken (${activeRisks(s, 'risiko').length})` : `Chancen (${activeRisks(s, 'chance').length})`}</button>)}
          </div>
          <div className="inline-flex rounded-xl bg-slate-100 p-0.5" role="group" aria-label="Bewertung">
            {(['aktuell', 'ziel'] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => { setView(v); setCell(null); }} data-testid={`rk-view-${v}`} className={cx('rounded-lg px-3 py-1.5 text-sm font-semibold', view === v ? 'bg-white text-slate-900 shadow' : 'text-slate-700')}>{v === 'aktuell' ? 'Aktuell' : 'Ziel nach Maßnahmen'}</button>)}
          </div>
          <label className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-800"><input type="checkbox" checked={moves} onChange={(e) => setMoves(e.target.checked)} className="h-4 w-4 accent-brand-700" data-testid="rk-moves" /> Bewegung zeigen</label>
          <select value={cat} onChange={(e) => { setCat(e.target.value); setCell(null); }} className="rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-sm" aria-label="Kategorie"><option value="">Alle Kategorien</option>{catFilter('risikoKategorien', (s.risks ?? []).filter((r) => r.active).map((r) => r.category), s).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
          {perm.editDok && <Btn small variant="soft" icon={<LuPlus />} className="ml-auto" onClick={() => onNew(kind)} data-testid="rk-new">{kind === 'chance' ? 'Neue Chance' : 'Neues Risiko'}</Btn>}
        </div>
        <RiskGrid m={m} kind={kind} list={list} pos={pos} moves={moves} sel={cell} onCell={(i, l) => setCell(cell && cell.i === i && cell.l === l ? null : { i, l })} impactLbl={impactLbl} />
        <div className="mt-3"><StackBar testId="rk-bands" parts={(['kritisch', 'hoch', 'mittel', 'gering'] as Band[]).map((b) => ({ label: `${bandText(kind, b)} (${b === 'kritisch' ? '15–25' : b === 'hoch' ? '10–14' : b === 'mittel' ? '5–9' : '1–4'})`, n: counts[b], color: kind === 'chance' ? ({ kritisch: '#0f766e', hoch: '#14b8a6', mittel: '#67e8f9', gering: '#cbd5e1' } as Record<Band, string>)[b] : BAND_HEX[b] }))} /></div>
        <p className="mt-2 text-xs text-slate-600">{kind === 'risiko' ? <>Risikowert = Auswirkung × Wahrscheinlichkeit (1–25). Ab {ACTION_FROM} ist eine Maßnahme Pflicht – oder eine begründete Akzeptanz durch die QM-Leitung. Nicht verwechseln mit der RPZ <Hint term="rpz" className="align-middle" /> der FMEA (B × A × E).</> : <>Chancen: Nutzen × Wahrscheinlichkeit. Große Chancen sollten mit Maßnahme und Verantwortlichem verfolgt werden.</>}</p>
      </Card>
      <Card title={cell ? `${sorted.length} Einträge im Feld Auswirkung ${cell.i} × Wahrscheinlichkeit ${cell.l}` : `${kind === 'chance' ? 'Chancen' : 'Risiken'} nach ${view === 'ziel' ? 'Ziel-' : ''}Wert`} icon={<LuClipboardList />} right={cell ? <Btn small variant="secondary" onClick={() => setCell(null)}>Alle zeigen</Btn> : undefined}>
        {!sorted.length ? <Empty>Keine Einträge.</Empty> : (
          <ul className="divide-y divide-slate-100" data-testid="rk-list">
            {sorted.map((r) => { const st = riskStatus(s, r); const is = riskIssues(s, r); const p = pos(r); return (
              <li key={r.id}>
                <Link to={`/risiken/matrix/${r.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 py-2.5 hover:bg-slate-50" data-testid="rk-row" data-risk={r.id}>
                  <ScoreBadge kind={r.kind} r={p} />
                  <span className="w-12 text-xs font-bold text-slate-700">{r.nr}</span>
                  <span className="order-last w-full font-semibold text-slate-900 sm:order-none sm:w-auto sm:min-w-0 sm:flex-1">{r.title}</span>
                  <span className="text-xs text-slate-700">{catLabel('risikoKategorien', r.category, s)}</span>
                  <StatusPill r={r} st={st} />
                  {is.length > 0 && <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800" title={is.join(' · ')}><LuTriangleAlert aria-hidden /> {is.length}</span>}
                </Link>
              </li>
            ); })}
          </ul>
        )}
      </Card>
    </>
  );
}

function ScoreBadge({ kind, r, big }: { kind: RiskKind; r: RiskRating; big?: boolean }) {
  const sc = scoreOf(r);
  const b = bandOf(sc);
  return <span className={cx('inline-flex shrink-0 items-center justify-center rounded-lg border font-black tabular-nums', BADGE[kind][b], big ? 'h-12 min-w-12 px-2 text-xl' : 'h-7 min-w-9 px-1.5 text-sm')} title={`${r.impact} × ${r.likelihood} = ${sc} (${bandText(kind, b)})`} aria-label={`Wert ${sc}, ${bandText(kind, b)}`}>{sc}</span>;
}
function StatusPill({ r, st }: { r: Risk; st: ReturnType<typeof riskStatus> }) {
  const cls = st === 'gemindert' || st === 'akzeptiert' || st === 'geschlossen' ? 'bg-emerald-50 text-emerald-900 border-emerald-200' : st === 'offen' ? 'bg-red-50 text-red-800 border-red-200' : 'bg-amber-50 text-amber-900 border-amber-200';
  return <span className={cx('rounded-full border px-2 py-0.5 text-xs font-semibold', cls)} data-testid="rk-status" data-status={st}>{statusLabel(r, st)}</span>;
}

/** 5×5-Gitter (CSS Grid). Oben rechts = schlimm. Pfeile (SVG-Überlagerung) zeigen den Weg von der Ausgangsbewertung zum Ziel/aktuellen Stand. */
function RiskGrid({ m, kind, list, pos, moves, sel, onCell, impactLbl }: { m: ReturnType<typeof matrix>; kind: RiskKind; list: Risk[]; pos: (r: Risk) => RiskRating; moves: boolean; sel: { i: number; l: number } | null; onCell: (i: number, l: number) => void; impactLbl: string[] }) {
  const MAX = 4;
  const arrows = moves ? list.map((r) => ({ r, from: { impact: r.impact, likelihood: r.likelihood }, to: pos(r) })).filter((a) => a.from.impact !== a.to.impact || a.from.likelihood !== a.to.likelihood) : [];
  const cx_ = (i: number) => (i - 0.5) * 100, cy_ = (l: number) => (5 - l + 0.5) * 100;
  return (
    <div className="flex gap-2">
      <div className="flex w-6 shrink-0 items-center justify-center"><span className="-rotate-90 whitespace-nowrap text-xs font-bold uppercase tracking-wide text-slate-700">Wahrscheinlichkeit →</span></div>
      <div className="min-w-0 flex-1">
        <div className="grid grid-cols-[3.2rem_repeat(5,minmax(0,1fr))] gap-1">
          {m.map((row) => (
            <RowFrag key={row[0].likelihood}>
              <div className="flex flex-col items-end justify-center pr-1 text-right"><b className="text-sm text-slate-900">{row[0].likelihood}</b><span className="hidden text-[10px] leading-tight text-slate-600 sm:block">{LIKELIHOOD_LABEL[row[0].likelihood]}</span></div>
              {row.map((c) => { const active = sel && sel.i === c.impact && sel.l === c.likelihood; return (
                <div key={c.impact} className={cx('relative aspect-square rounded-lg p-1', CELL[kind][c.band], active && 'ring-4 ring-slate-900')} data-testid="rk-cell" data-i={c.impact} data-l={c.likelihood} data-n={c.items.length}>
                  <button type="button" onClick={() => onCell(c.impact, c.likelihood)} className="absolute inset-0 rounded-lg focus:outline-none focus-visible:ring-4 focus-visible:ring-slate-900" aria-label={`Feld Auswirkung ${c.impact}, Wahrscheinlichkeit ${c.likelihood}, Wert ${c.score}: ${c.items.length} Einträge`}><span className="absolute right-1 top-0.5 text-[10px] font-bold text-slate-900/60" aria-hidden>{c.score}</span></button>
                  <div className="pointer-events-none relative flex h-full flex-wrap content-end gap-0.5">
                    {c.items.slice(0, c.items.length > MAX ? MAX - 1 : MAX).map((r) => (
                      <Link key={r.id} to={`/risiken/matrix/${r.id}`} className="pointer-events-auto rounded-md border border-slate-900/20 bg-white px-1 py-0.5 text-[10px] font-black leading-none text-slate-900 shadow-sm hover:bg-slate-900 hover:text-white sm:text-[11px]" title={`${r.nr} ${r.title}`} aria-label={`${r.nr} ${r.title} öffnen`} data-testid="rk-dot" data-risk={r.id}>{r.nr.slice(2)}</Link>
                    ))}
                    {c.items.length > MAX && <span className="rounded-md bg-slate-900 px-1 py-0.5 text-[10px] font-black leading-none text-white">+{c.items.length - (MAX - 1)}</span>}
                  </div>
                </div>
              ); })}
            </RowFrag>
          ))}
          <div />
          {[1, 2, 3, 4, 5].map((i) => <div key={i} className="text-center"><b className="text-sm text-slate-900">{i}</b><span className="hidden text-[10px] leading-tight text-slate-600 sm:block">{impactLbl[i]}</span></div>)}
        </div>
        <div className="mt-1 text-center text-xs font-bold uppercase tracking-wide text-slate-700">{kind === 'chance' ? 'Nutzen →' : 'Auswirkung →'}</div>
        {arrows.length > 0 && (
          <div>
            <ArrowLayer arrows={arrows} cx={cx_} cy={cy_} />
          </div>
        )}
      </div>
    </div>
  );
}
const RowFrag = ({ children }: { children: ReactNode }) => <>{children}</>;

/** Bewegungen als Liste unter dem Gitter (lesbar, ohne die Felder zu überdecken) */
function ArrowLayer({ arrows }: { arrows: { r: Risk; from: RiskRating; to: RiskRating }[]; cx: (i: number) => number; cy: (l: number) => number }) {
  return (
    <ul className="mt-2 grid gap-1 text-xs sm:grid-cols-2" data-testid="rk-moves-list" aria-label="Bewegung von der Ausgangsbewertung">
      {arrows.map(({ r, from, to }) => { const better = scoreOf(to) < scoreOf(from); return (
        <li key={r.id} className="flex items-center gap-1.5 rounded-lg bg-slate-50 px-2 py-1">
          <b className="w-10">{r.nr}</b><span className="tabular-nums">{from.impact}×{from.likelihood}={scoreOf(from)}</span>
          <LuArrowUpRight className={cx('shrink-0', better ? 'rotate-90 text-emerald-700' : 'text-red-700')} aria-hidden />
          <span className="tabular-nums font-bold">{to.impact}×{to.likelihood}={scoreOf(to)}</span>
          <span className={cx('ml-auto font-semibold', better ? 'text-emerald-800' : 'text-red-700')}>{better ? `−${scoreOf(from) - scoreOf(to)}` : 'keine Senkung'}</span>
        </li>
      ); })}
    </ul>
  );
}

// ---------- Seitenleiste: Wie mindern wir das Risiko? ----------
function RiskDrawer({ s, r, onClose, onEdit }: { s: AppState; r: Risk; onClose: () => void; onEdit: () => void }) {
  const perm = usePerm();
  const st = riskStatus(s, r);
  const ms = measuresOf(s, r.id);
  const issues = riskIssues(s, r);
  const today = todayISO();
  const [m, setM] = useState({ title: '', owner: r.owner, due: '' });
  const [eff, setEff] = useState({ impact: r.target?.impact ?? r.impact, likelihood: r.target?.likelihood ?? r.likelihood, note: '' });
  const [acc, setAcc] = useState<'' | 'accept' | 'close'>('');
  const [reason, setReason] = useState('');
  const proc = r.processId ? (s.mapProcesses ?? []).find((p) => p.id === r.processId) : undefined;
  const asset = r.assetId ? (s.assets ?? []).find((a) => a.id === r.assetId) : undefined;
  const may = (a: Area) => canAccess(s.role, a) && (!s.allowedAreas || s.allowedAreas.includes(a));
  const cur = currentRating(r);
  return (
    <Drawer label={`${r.nr} ${r.title}`} onClose={onClose} testId="rk-drawer">
      <div className="bg-slate-50 px-5 pb-4 pt-5">
        <div className="flex flex-wrap items-center gap-2 pr-10 text-xs font-bold uppercase tracking-wide text-slate-700"><span>{r.nr}</span><span>· {r.kind === 'chance' ? 'Chance' : 'Risiko'} · {catLabel('risikoKategorien', r.category, s)}</span><StatusPill r={r} st={st} /></div>
        <h2 className="mt-1 text-xl font-black text-slate-900" data-testid="rk-title">{r.title}</h2>
        {r.description && <p className="mt-1 text-sm text-slate-700">{r.description}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-3" data-testid="rk-scores">
          <ScoreStep label="Ausgangslage" kind={r.kind} r={{ impact: r.impact, likelihood: r.likelihood }} />
          <span aria-hidden className="text-slate-500">→</span>
          <ScoreStep label={r.effectiveness ? 'Nach Wirksamkeitsprüfung' : 'Aktuell'} kind={r.kind} r={cur} />
          <span aria-hidden className="text-slate-500">→</span>
          {r.target ? <ScoreStep label="Ziel" kind={r.kind} r={r.target} /> : <span className="text-xs italic text-slate-600">Ziel nicht bewertet</span>}
        </div>
        {perm.editDok && r.active && (
          <div className="mt-3 flex flex-wrap gap-2">
            <Btn small variant="soft" icon={<LuPencil />} onClick={onEdit} data-testid="rk-edit">Bearbeiten</Btn>
            {perm.approve && r.kind === 'risiko' && !r.acceptance && <Btn small variant="secondary" onClick={() => setAcc('accept')} data-testid="rk-accept">Akzeptieren</Btn>}
            {perm.approve && r.acceptance && <Btn small variant="secondary" onClick={() => actR.revokeAcceptance(r.id)}>Akzeptanz zurücknehmen</Btn>}
            <Btn small variant="secondary" onClick={() => setAcc('close')}>Schließen</Btn>
          </div>
        )}
      </div>
      <div className="space-y-4 p-5">
        {issues.length > 0 && <Notice kind="warn"><ul className="list-disc pl-5" data-testid="rk-issues">{issues.map((x) => <li key={x}>{x}</li>)}</ul></Notice>}
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className={lbl}>Behandlung</dt><dd>{STRATEGY_LABEL[r.strategy]}</dd></div>
          <div><dt className={lbl}>Verantwortlich</dt><dd>{r.owner || '–'}</dd></div>
          <div><dt className={lbl}>Nächste Überprüfung</dt><dd className={r.reviewDate < today ? 'font-bold text-red-700' : ''}>{fmtDate(r.reviewDate)}</dd></div>
          <div><dt className={lbl}>Bezug</dt><dd className="space-x-2">
            {proc ? <Link to={`/struktur/karte/${proc.id}`} className="font-semibold text-brand-700 underline">{procNr(s, proc)} {proc.name}</Link> : null}
            {asset ? (may(asset.kind === 'pruefmittel' ? 'pruefmittel' : 'anlagen') ? <Link to={`${assetBase(asset.kind)}/${asset.nr}`} className="font-semibold text-brand-700 underline">{asset.nr} {asset.name}</Link> : <span>{asset.nr}</span>) : null}
            {r.supplier && <span>Lieferant: {r.supplier}</span>}
            {!proc && !asset && !r.supplier && '–'}
          </dd></div>
          {r.acceptance && <div className="sm:col-span-2"><dt className={lbl}>Akzeptiert</dt><dd>{r.acceptance.reason} <span className="text-xs text-slate-600">({r.acceptance.by}, {fmtDate(r.acceptance.at)})</span></dd></div>}
          {r.effectiveness && <div className="sm:col-span-2"><dt className={lbl}>Wirksamkeit</dt><dd>{r.effectiveness.note} <span className="text-xs text-slate-600">({r.effectiveness.by}, {fmtDate(r.effectiveness.at)})</span></dd></div>}
          {r.source !== 'manuell' && <div className="sm:col-span-2"><dt className={lbl}>Herkunft</dt><dd className="text-xs text-slate-700">Aus KI-Vorschlag übernommen ({r.source})</dd></div>}
        </dl>
        <section data-testid="rk-measures">
          <h3 className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-900"><LuTarget aria-hidden /> {r.kind === 'chance' ? 'Wie nutzen wir die Chance?' : 'Wie mindern wir das Risiko?'} <span className="rounded-full bg-slate-100 px-2 text-xs">{ms.length}</span></h3>
          {ms.length ? (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {ms.map((x) => { const late = !x.done && x.due < today; return (
                <li key={x.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <button type="button" disabled={!perm.editCapa} onClick={() => act.toggleMeasure(x.id)} aria-pressed={x.done} aria-label={`${x.title} ${x.done ? 'wieder öffnen' : 'als erledigt markieren'}`} data-testid="rk-m-toggle"
                    className={cx('flex h-6 w-6 shrink-0 items-center justify-center rounded-md border', x.done ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-400 bg-white')}>{x.done && <LuCheck aria-hidden />}</button>
                  <span className={cx('min-w-0 flex-1', x.done && 'text-slate-600 line-through')}>{x.title}</span>
                  <span className={cx('shrink-0 text-xs', late ? 'font-bold text-red-700' : 'text-slate-600')}>{x.owner} · {fmtDate(x.due)}</span>
                </li>
              ); })}
            </ul>
          ) : <p className="rounded-xl border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-600">Noch keine Maßnahme.</p>}
          {perm.editCapa && r.active && !r.acceptance && (
            <div className="mt-2 grid gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-[1fr_12rem_9rem_auto] sm:items-end">
              <label><span className={lbl}>Neue Maßnahme</span><input value={m.title} onChange={(e) => setM({ ...m, title: e.target.value })} className={inp} placeholder="z. B. Ersatzteile an Lager legen" data-testid="rk-m-title" /></label>
              <label><span className={lbl}>Verantwortlich</span><input value={m.owner} onChange={(e) => setM({ ...m, owner: e.target.value })} list="rk-people" className={inp} data-testid="rk-m-owner" /><PersonNote name={m.owner} /></label>
              <label><span className={lbl}>Termin</span><input type="date" value={m.due} min={today} onChange={(e) => setM({ ...m, due: e.target.value })} className={inp} data-testid="rk-m-due" /></label>
              <Btn icon={<LuPlus />} disabled={m.title.trim().length < 5 || !m.owner.trim() || !m.due} onClick={() => { if (actR.addMeasure(r.id, m)) { setM({ title: '', owner: r.owner, due: '' }); toast('Maßnahme angelegt – erscheint im Maßnahmen-Cockpit.'); } }} data-testid="rk-m-add">Anlegen</Btn>
              <PersonList id="rk-people" />
            </div>
          )}
        </section>
        {st === 'wirksamkeit_pruefen' && perm.editDok && (
          <section className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-3" data-testid="rk-eff">
            <h3 className="mb-1 flex items-center gap-2 text-sm font-bold text-amber-950"><LuCircleCheck aria-hidden /> Alle Maßnahmen erledigt – wirkt es?</h3>
            <p className="mb-2 text-xs text-amber-950">Bewerte neu und nenne den Nachweis (z. B. Kennzahl, Prüfergebnis, Begehung). Erst dann gilt das {r.kind === 'chance' ? 'als genutzt' : 'Risiko als gemindert'}.</p>
            <div className="grid gap-2 sm:grid-cols-2"><Rating label={r.kind === 'chance' ? 'Nutzen' : 'Auswirkung'} value={eff.impact} onChange={(v) => setEff({ ...eff, impact: v })} testId="rk-eff-i" /><Rating label="Wahrscheinlichkeit" value={eff.likelihood} onChange={(v) => setEff({ ...eff, likelihood: v })} testId="rk-eff-l" /></div>
            <label className="mt-2 block"><span className={lbl}>Nachweis *</span><input value={eff.note} onChange={(e) => setEff({ ...eff, note: e.target.value })} className={inp} data-testid="rk-eff-note" /></label>
            <Btn className="mt-2" variant="success" icon={<LuCheck />} disabled={eff.note.trim().length < 10} onClick={() => { if (actR.rateEffectiveness(r.id, eff)) toast('Wirksamkeit bewertet.'); }} data-testid="rk-eff-save">Wirksamkeit bestätigen</Btn>
          </section>
        )}
        <AuditCompact type="risiko" id={r.id} />
      </div>
      {acc && (
        <Dialog label={acc === 'accept' ? 'Risiko akzeptieren' : 'Risiko schließen'} onClose={() => { setAcc(''); setReason(''); }}>
          <h2 className="mb-1 text-lg font-bold">{acc === 'accept' ? `${r.nr} bewusst akzeptieren` : `${r.nr} schließen`}</h2>
          <p className="mb-3 text-sm text-slate-700">{acc === 'accept' ? 'Die Leitung trägt das Risiko ohne (weitere) Maßnahme. Die Begründung steht im Audit-Trail und in der Managementbewertung.' : 'Das Risiko besteht nicht mehr (z. B. Anlage ausgeschieden, Lieferant gewechselt). Es bleibt mit Historie erhalten.'}</p>
          <label className="block"><span className={lbl}>Begründung *</span><textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} className={inp} data-testid="rk-reason" /></label>
          <div className="mt-4 flex gap-2">
            <Btn disabled={reason.trim().length < (acc === 'accept' ? 20 : 10)} onClick={() => { const ok = acc === 'accept' ? actR.accept(r.id, reason) : actR.close(r.id, reason); if (ok) { setAcc(''); setReason(''); if (acc === 'close') onClose(); } }} data-testid="rk-reason-save">{acc === 'accept' ? 'Akzeptieren' : 'Schließen'}</Btn>
            <Btn variant="secondary" onClick={() => { setAcc(''); setReason(''); }}>Abbrechen</Btn>
          </div>
        </Dialog>
      )}
    </Drawer>
  );
}
function ScoreStep({ label, kind, r }: { label: string; kind: RiskKind; r: RiskRating }) {
  return <div className="flex items-center gap-2"><ScoreBadge kind={kind} r={r} big /><div className="text-xs leading-tight text-slate-700"><b className="block text-slate-900">{label}</b>{r.impact} × {r.likelihood} · {bandText(kind, bandOf(scoreOf(r)))}</div></div>;
}
function Rating({ label, value, onChange, testId, labels }: { label: string; value: number; onChange: (v: number) => void; testId: string; labels?: string[] }) {
  return (
    <fieldset>
      <legend className={lbl}>{label}: <b>{value}</b>{labels ? ` – ${labels[value]}` : ''}</legend>
      <div className="flex gap-1" data-testid={testId}>
        {[1, 2, 3, 4, 5].map((v) => <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={cx('h-9 flex-1 rounded-lg border text-sm font-bold', value === v ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50')} title={labels?.[v]}>{v}</button>)}
      </div>
    </fieldset>
  );
}

function RiskDialog({ s, init, onClose }: { s: AppState; init: { id?: string; draft: RiskDraft }; onClose: () => void }) {
  const [d, setD] = useState<RiskDraft>(init.draft);
  const set = <K extends keyof RiskDraft>(k: K, v: RiskDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  const bl = riskBlockers(d);
  const chance = d.kind === 'chance';
  const save = () => {
    if (init.id) { if (actR.updateRisk(init.id, d)) { toast('Gespeichert.'); onClose(); } }
    else { const r = actR.addRisk(d); if (r) { trackNr('risiken', r.id); void savedNr('risiken', () => (getState().risks ?? []).find((x) => x.id === r.id)?.nr, r.nr).then((nr) => toast(`${nr} angelegt.`)).catch(() => undefined); onClose(); go(`/risiken/matrix/${r.id}`); } }
  };
  return (
    <Dialog label={init.id ? 'Bearbeiten' : chance ? 'Neue Chance' : 'Neues Risiko'} onClose={onClose} wide>
      <div data-testid="rk-dialog">
        <h2 className="mb-1 text-lg font-bold">{init.id ? 'Bearbeiten' : chance ? 'Neue Chance' : 'Neues Risiko'}</h2>
        {d.source !== 'manuell' && !init.id && <p className="mb-2 rounded-xl border border-violet-300 bg-violet-50 px-3 py-2 text-xs text-violet-950"><b>Entwurf / KI-Vorschlag</b> aus den Live-Daten – bitte prüfen, Verantwortliche Person eintragen und erst dann anlegen.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="sm:col-span-2"><span className={lbl}>Titel *</span><input value={d.title} onChange={(e) => set('title', e.target.value)} className={inp} data-testid="rk-d-title" /></label>
          <label className="sm:col-span-2"><span className={lbl}>Beschreibung (Ursache → Folge)</span><textarea value={d.description} onChange={(e) => set('description', e.target.value)} rows={2} className={inp} /></label>
          <label><span className={lbl}>Kategorie</span><select value={d.category} onChange={(e) => set('category', e.target.value as RiskDraft['category'])} className={inp} data-testid="rk-d-cat">{!d.category && <option value="">– wählen –</option>}{catOptions('risikoKategorien', d.category, s).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
          <label><span className={lbl}>Behandlung</span><select value={d.strategy} onChange={(e) => set('strategy', e.target.value as RiskDraft['strategy'])} className={inp} data-testid="rk-d-strategy">{(chance ? (['nutzen', 'akzeptieren'] as const) : (['vermindern', 'vermeiden', 'uebertragen', 'akzeptieren'] as const)).map((x) => <option key={x} value={x}>{x === 'akzeptieren' && chance ? 'Nicht verfolgen' : STRATEGY_LABEL[x]}</option>)}</select></label>
          <Rating label={chance ? 'Nutzen' : 'Auswirkung'} value={d.impact} onChange={(v) => set('impact', v)} testId="rk-d-impact" labels={chance ? CHANCE_IMPACT_LABEL : IMPACT_LABEL} />
          <Rating label="Wahrscheinlichkeit" value={d.likelihood} onChange={(v) => set('likelihood', v)} testId="rk-d-likelihood" labels={LIKELIHOOD_LABEL} />
          <div className="flex items-center gap-2 sm:col-span-2"><ScoreBadge kind={d.kind} r={d} /> <span className="text-sm text-slate-800">Wert {scoreOf(d)} – {bandText(d.kind, bandOf(scoreOf(d)))}{!chance && scoreOf(d) >= ACTION_FROM && <b className="text-red-700"> · Maßnahme Pflicht</b>}</span></div>
          <div className="sm:col-span-2">
            <label className="inline-flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={!!d.target} onChange={(e) => set('target', e.target.checked ? { impact: d.impact, likelihood: Math.max(1, d.likelihood - 1) } : null)} className="h-4 w-4 accent-brand-700" data-testid="rk-d-target-on" /> Ziel nach Maßnahmen bewerten</label>
            {d.target && <div className="mt-2 grid gap-2 sm:grid-cols-2"><Rating label={`Ziel ${chance ? 'Nutzen' : 'Auswirkung'}`} value={d.target.impact} onChange={(v) => set('target', { ...d.target!, impact: v })} testId="rk-d-ti" /><Rating label="Ziel Wahrscheinlichkeit" value={d.target.likelihood} onChange={(v) => set('target', { ...d.target!, likelihood: v })} testId="rk-d-tl" /></div>}
          </div>
          <label><span className={lbl}>Verantwortlich *</span><input value={d.owner} onChange={(e) => set('owner', e.target.value)} list="rk-d-people" className={inp} data-testid="rk-d-owner" /><PersonList id="rk-d-people" /><PersonNote name={d.owner} /></label>
          <label><span className={lbl}>Nächste Überprüfung *</span><input type="date" value={d.reviewDate} onChange={(e) => set('reviewDate', e.target.value)} className={inp} /></label>
          <label><span className={lbl}>Prozess (Prozesslandkarte)</span><select value={d.processId ?? ''} onChange={(e) => set('processId', e.target.value || null)} className={inp}><option value="">– keiner –</option>{activeProcs(s).map((p) => <option key={p.id} value={p.id}>{procNr(s, p)} {p.name}</option>)}</select></label>
          <label><span className={lbl}>Anlage / Prüfmittel</span><select value={d.assetId ?? ''} onChange={(e) => set('assetId', e.target.value || null)} className={inp}><option value="">– keine –</option>{(s.assets ?? []).filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{a.nr} {a.name}</option>)}</select></label>
          <div className="sm:col-span-2"><SupplierPicker label="Lieferant" live value={d.supplier} supplierId={d.supplierId} testId="rk-supplier" onChange={(name, supplierId) => setD((x) => ({ ...x, supplier: name, supplierId }))} /></div>
        </div>
        {bl.length > 0 && <p className="mt-3 text-sm text-red-700">Noch offen: {bl.join(' · ')}</p>}
        <div className="mt-4 flex gap-2"><Btn disabled={bl.length > 0} onClick={save} data-testid="rk-d-save">{init.id ? 'Speichern' : d.source !== 'manuell' ? 'Prüfen & übernehmen' : 'Anlegen'}</Btn><Btn variant="secondary" onClick={onClose}>Abbrechen</Btn></div>
      </div>
    </Dialog>
  );
}

function RiskAi({ s, onTake }: { s: AppState; onTake: (x: RiskSuggestion) => void }) {
  const perm = usePerm();
  const sug = useMemo(() => riskSuggestions(s), [s]);
  const todo = activeRisks(s).map((r) => ({ r, is: riskIssues(s, r) })).filter((x) => x.is.length).sort((a, b) => currentScore(b.r) - currentScore(a.r)).slice(0, 6);
  return (
    <Card tone="ai" title={<span className="inline-flex items-center gap-2"><LuSparkles className="text-amber-600" aria-hidden /> KI-Assistent: Risiken</span>} right={<span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">regelbasiert</span>}>
      <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-700">Neue Risiken aus den Live-Daten</h3>
      {!sug.length ? <p className="mb-3 text-sm text-slate-700">Keine neuen Auffälligkeiten in Anlagen, Wareneingang, Qualifikation, Fehlertrends und Prozessverantwortung.</p> : (
        <ul className="mb-3 space-y-2" data-testid="rk-sug">
          {sug.slice(0, 5).map((x) => (
            <li key={x.key} className="rounded-xl border border-violet-200 bg-white p-2.5 text-sm" data-testid="rk-sug-item">
              <b className="text-slate-900">{x.draft.title}</b>
              <p className="mt-0.5 text-xs text-slate-700">{x.why}</p>
              <p className="mt-0.5 text-xs text-slate-600">Vorschlag: {catLabel('risikoKategorien', x.draft.category, s)} · {x.draft.impact} × {x.draft.likelihood} = {x.draft.impact * x.draft.likelihood}</p>
              {perm.editDok && <Btn small variant="success" className="mt-1.5" icon={<LuWandSparkles />} onClick={() => onTake(x)} data-testid="rk-sug-take">Prüfen & übernehmen</Btn>}
            </li>
          ))}
        </ul>
      )}
      <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-700">Handlungsbedarf</h3>
      {!todo.length ? <p className="text-sm font-semibold text-emerald-800">Alle Risiken behandelt.</p> : (
        <ul className="space-y-1.5" data-testid="rk-todo">
          {todo.map(({ r, is }) => <li key={r.id}><Link to={`/risiken/matrix/${r.id}`} className="block rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs hover:bg-amber-100"><b>{r.nr} {r.title}</b><br />{is.join(' · ')}</Link></li>)}
        </ul>
      )}
    </Card>
  );
}
