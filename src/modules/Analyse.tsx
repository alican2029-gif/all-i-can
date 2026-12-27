import { useState } from 'react';
import { PersonField } from '../components/PersonField';
import { LuArrowRight, LuCheck, LuCircle, LuGitBranch, LuHistory, LuPlus, LuStar, LuTrash2 } from 'react-icons/lu';
import { historicalCauses } from '../lib/quality';
import { EVAL_LABEL, M7, type Analysis, type CauseEval, type CauseSide, type Defect, type M7Cat, type Status } from '../types';
import { act, getState, measureState, useStore } from '../lib/store';
import { usePerm } from '../lib/perm';
import { go, Link } from '../lib/router';
import { cx, fmtDate } from '../lib/util';
import { toast } from '../lib/toast';
import { SHORT_REASON_MIN } from '../lib/directionLogic';
import { savedNr, trackNr, useNrPending } from '../lib/db/adapter';
import type { Suggestion } from '../lib/ai';
import { AiPanel } from '../components/AiPanel';
import { ToolFrame } from '../components/ToolFrame';
import { Ampel, Btn, Card, Empty, LockBanner, Notice, PhotoGrid, TextField, SelectField } from '../components/ui';

const STEPS: [string, string, string] = [
  'Die echte Fehlerursache finden: mit der 5-Warum-Kette in die Tiefe und mit dem Ishikawa-Diagramm (7M) in die Breite.',
  'Problemstellung prüfen (ist vorausgefüllt), Warum-Kette von oben nach unten ausfüllen, Ursachen je Kategorie sammeln und die Grundursache formulieren.',
  'Mit „In 8D-Report überführen“ werden Fehlerdaten, Fotos und Ursachen automatisch in D1–D4 des 8D-Reports übernommen – ohne Neueingabe.',
];

const analysisStatus = (a: Analysis): { s: Status; label: string } =>
  a.reportId ? { s: 'freigegeben', label: 'In 8D überführt' } : a.shortClosed ? { s: 'freigegeben', label: 'Abgeschlossen (ohne 8D)' } : a.status === 'offen' ? { s: 'offen', label: 'Offen' } : { s: 'in_arbeit', label: 'In Arbeit' };

const filled = (a: Analysis) => a.whys.filter((w) => w.trim()).length;

// ---- Liste --------------------------------------------------------------------------------
export function AnalyseList() {
  const perm = usePerm();
  const analyses = useStore((s) => s.analyses);
  const defects = useStore((s) => s.defects);
  const reports = useStore((s) => s.reports);
  const withAnalysis = new Set(analyses.map((a) => a.defectId));
  const todo = defects.filter((d) => !withAnalysis.has(d.id) && d.status === 'offen');

  return (
    <ToolFrame title="5W & Ishikawa" icon={<LuGitBranch />} subtitle="Ursachenanalyse: 5-Warum-Kette und Ishikawa (7M)" steps={STEPS} onExport={() => window.print()}>
      <Card title="Laufende und abgeschlossene Analysen">
        {analyses.length === 0 ? <Empty>Noch keine Analysen. Starte eine aus „Fehleraufnahme“ oder unten aus der Liste offener Meldungen.</Empty> : (
          <ul className="divide-y divide-slate-100" data-testid="analysis-list">
            {analyses.map((a) => {
              const d = defects.find((x) => x.id === a.defectId);
              const st = analysisStatus(a);
              const r = reports.find((x) => x.id === a.reportId);
              return (
                <li key={a.id}>
                  <Link to={`/analyse/${a.id}`} className="flex items-center gap-3 rounded-lg px-2 py-3 hover:bg-slate-50">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-extrabold text-brand-800">{a.nr}</span><Ampel status={st.s} label={st.label} />{r && <span className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold text-brand-700">{r.nr}</span>}</div>
                      <div className="mt-0.5 truncate text-sm font-semibold text-slate-800">{d?.article}</div>
                      <div className="text-xs text-slate-500">{d?.nr} · {d?.errorType} · Warum-Kette {filled(a)}/5 · gestartet {fmtDate(a.createdAt)}</div>
                    </div>
                    <LuArrowRight className="text-slate-500" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card title={`Meldungen ohne Analyse (${todo.length})`}>
        {todo.length === 0 ? <p className="text-sm text-slate-500">Alle offenen Meldungen sind bereits in Analyse.</p> : (
          <ul className="divide-y divide-slate-100">
            {todo.map((d) => (
              <li key={d.id} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1"><div className="text-sm font-bold text-slate-800">{d.nr} · {d.article}</div><div className="truncate text-xs text-slate-500">{d.errorType} · {d.location}</div></div>
                <Btn small disabled={!perm.editAnalysis} onClick={() => { const a = act.startAnalysis(d.id); go(`/analyse/${a.id}`); }}>Analyse starten</Btn>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </ToolFrame>
  );
}

// ---- Ishikawa-Kategorie -------------------------------------------------------------------------
const CAT_STYLE: Record<M7Cat, string> = {
  Mensch: 'border-sky-300 bg-sky-50 text-sky-900', Maschine: 'border-violet-300 bg-violet-50 text-violet-900', Methode: 'border-teal-300 bg-teal-50 text-teal-900',
  Material: 'border-orange-300 bg-orange-50 text-orange-900', Mitwelt: 'border-lime-300 bg-lime-50 text-lime-900', Messung: 'border-pink-300 bg-pink-50 text-pink-900', Management: 'border-slate-400 bg-slate-100 text-slate-900',
};

const EVALS: CauseEval[] = ['moeglich', 'wahrscheinlich', 'bestaetigt', 'ausgeschlossen'];
const EVAL_CLS: Record<CauseEval, string> = {
  moeglich: 'border-slate-200 bg-slate-50 text-slate-700', wahrscheinlich: 'border-amber-300 bg-amber-50 text-amber-900',
  bestaetigt: 'border-emerald-300 bg-emerald-50 text-emerald-900', ausgeschlossen: 'border-slate-200 bg-white text-slate-500 line-through',
};
const evalOf = (c: { eval?: CauseEval; likely: boolean }): CauseEval => c.eval ?? (c.likely ? 'wahrscheinlich' : 'moeglich');
const sideOf = (c: { side?: CauseSide }): CauseSide => c.side ?? 'auftreten';

function IshikawaCategory({ a, cat, locked, side }: { a: Analysis; cat: M7Cat; locked: boolean; side: CauseSide }) {
  const [txt, setTxt] = useState('');
  const add = () => { if (txt.trim()) { act.addCause(a.id, cat, txt, false, side); setTxt(''); } };
  const list = a.ishikawa[cat].filter((c) => sideOf(c) === side);
  return (
    <div className="rounded-2xl border border-slate-200 bg-white" data-cat={cat}>
      <div className={cx('rounded-t-2xl border-b px-3 py-1.5 text-xs font-extrabold uppercase tracking-wide', CAT_STYLE[cat])}>{cat}</div>
      <ul className="min-h-[36px] space-y-1.5 p-2.5">
        {list.length === 0 && <li className="text-[11px] italic text-slate-500">Noch keine Ursache</li>}
        {list.map((c) => {
          const ev = evalOf(c);
          return (
            <li key={c.id} className={cx('flex items-start gap-1.5 rounded-xl border px-2 py-1.5 text-xs', EVAL_CLS[ev])}>
              <button type="button" disabled={locked} onClick={() => act.updateCause(a.id, cat, c.id, { eval: EVALS[(EVALS.indexOf(ev) + 1) % EVALS.length] })} title={`${EVAL_LABEL[ev]} – klicken zum Weiterschalten`} aria-label={`Bewertung: ${EVAL_LABEL[ev]}`} className="mt-0.5 shrink-0 disabled:cursor-not-allowed">
                <span className={cx('block h-3.5 w-3.5 rounded-full ring-2 ring-white', ev === 'bestaetigt' ? 'bg-emerald-500' : ev === 'wahrscheinlich' ? 'bg-amber-400' : ev === 'ausgeschlossen' ? 'bg-slate-300' : 'border-2 border-slate-400 bg-white')} />
              </button>
              <span className="flex-1 text-slate-800">{c.text}</span>
              {!locked && <button type="button" onClick={() => act.removeCause(a.id, cat, c.id)} aria-label="Ursache entfernen" className="shrink-0 text-slate-500 hover:text-red-600"><LuTrash2 /></button>}
            </li>
          );
        })}
      </ul>
      {!locked && (
        <div className="no-print flex gap-1.5 border-t border-slate-100 p-2">
          <input value={txt} onChange={(e) => setTxt(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="Ursache ergänzen …" aria-label={`Ursache für ${cat}`} className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-xs" />
          <Btn small variant="soft" onClick={add} icon={<LuPlus />} aria-label="Hinzufügen">&nbsp;</Btn>
        </div>
      )}
    </div>
  );
}

/** Ishikawa-Bewertung: jede gesammelte Ursache wird mit Methode/Nachweis, Verantwortlichem und Termin bewertet. */
function IshikawaEvaluation({ a, locked }: { a: Analysis; locked: boolean }) {
  const rows = M7.flatMap((c) => a.ishikawa[c].map((x) => ({ c, x })));
  if (!rows.length) return <p className="text-sm text-slate-500">Sammle zuerst Ursachen im Ishikawa-Board – sie erscheinen hier zur Bewertung.</p>;
  const count = (e: CauseEval) => rows.filter((r) => evalOf(r.x) === e).length;
  return (
    <div className="space-y-3" data-testid="ishikawa-eval">
      <div className="flex flex-wrap gap-2 text-xs font-semibold">
        {EVALS.map((e) => <span key={e} className={cx('rounded-full border px-2.5 py-1', EVAL_CLS[e].replace('line-through', ''))}>{EVAL_LABEL[e]}: {count(e)}</span>)}
      </div>
      <ul className="space-y-2">
        {rows.map(({ c, x }) => (
          <li key={x.id} className="rounded-2xl border border-slate-200 bg-white p-3">
            <div className="mb-2 flex flex-wrap items-center gap-2"><span className={cx('rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase', CAT_STYLE[c])}>{c}</span><span className="text-sm font-semibold text-slate-800">{x.text}</span></div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[170px_170px_1fr_140px_140px]">
              <SelectField label="Bewertung" disabled={locked} value={evalOf(x)} placeholder="" options={EVALS.map((e) => ({ value: e, label: EVAL_LABEL[e] }))} onChange={(v) => act.updateCause(a.id, c, x.id, { eval: v as CauseEval })} />
              <SelectField label="Betrifft" disabled={locked} value={sideOf(x)} placeholder="" options={[{ value: 'auftreten', label: 'Auftreten' }, { value: 'nicht_entdeckt', label: 'Nicht-Entdeckung' }]} onChange={(v) => act.updateCause(a.id, c, x.id, { side: v as CauseSide })} />
              <TextField label="Bewertungsmethode / Nachweis" disabled={locked} value={x.evidence ?? ''} onCommit={(v) => act.updateCause(a.id, c, x.id, { evidence: v })} placeholder="z. B. Messung, Versuch, Audit, Foto" />
              <PersonField label="Verantwortlich" disabled={locked} value={x.owner ?? ''} onCommit={(v) => act.updateCause(a.id, c, x.id, { owner: v })} />
              <TextField label="Termin" type="date" disabled={locked} value={x.due ?? ''} onCommit={(v) => act.updateCause(a.id, c, x.id, { due: v })} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---- Editor -------------------------------------------------------------------------------------
export function AnalyseEditor({ id }: { id: string }) {
  const perm = usePerm();
  const a = useStore((s) => s.analyses.find((x) => x.id === id));
  const d = useStore((s) => s.defects.find((x) => x.id === a?.defectId));
  const report = useStore((s) => s.reports.find((r) => r.id === a?.reportId));
  const [side, setSide] = useState<CauseSide>('auftreten');
  const [shortReason, setShortReason] = useState('');
  const nrPending = useNrPending(id);
  const nMeasures = useStore((s) => s.measures.filter((m) => m.refType === 'analysis' && m.refId === id).length);
  if (!a || !d) return <Empty>Analyse nicht gefunden. <Link to="/analyse" className="font-semibold text-brand-700 underline">Zur Liste</Link></Empty>;

  const locked = !perm.editAnalysis || report?.status === 'freigegeben' || !!a.shortClosed;
  const st = analysisStatus(a);
  const nFilled = filled(a);
  const checks = [
    { ok: a.problem.trim().length >= 10, text: 'Problemstellung ausgefüllt' },
    { ok: nFilled >= 3, text: `Mindestens 3 Warum-Schritte (aktuell ${nFilled})` },
    { ok: a.rootCause.trim().length >= 15, text: 'Grundursache formuliert (mind. 15 Zeichen)' },
  ];
  const ready = checks.every((c) => c.ok);

  const apply = (s: Suggestion): boolean => {
    if (locked) return false;
    if (s.target === 'why') {
      const idx = a.whys.findIndex((w) => !w.trim());
      if (idx < 0) { toast('Alle 5 Warum-Felder sind bereits belegt.', 'warn'); return false; }
      act.updateAnalysis(a.id, {}, idx, s.text);
      return true;
    }
    if (s.target === 'ishikawa') {
      const cat = (M7 as readonly string[]).includes(String(s.extra?.category)) ? (s.extra!.category as M7Cat) : 'Methode';
      act.addCause(a.id, cat, s.text, true);
      return true;
    }
    return false;
  };

  const toReport = () => {
    const r = act.createReport(a.id);
    if (report) toast('Zum 8D-Report.');
    else { trackNr('fehler', r.id); void savedNr('fehler', () => getState().reports.find((x) => x.id === r.id)?.nr, r.nr).then((nr) => toast(`8D-Report ${nr} angelegt – D1 bis D4 sind vorbefüllt.`)).catch(() => undefined); }
    go(`/8d/${r.id}`);
  };

  const likely = M7.flatMap((c) => a.ishikawa[c].filter((x) => x.likely).map((x) => ({ c, t: x.text })));
  const nSide = (sd: CauseSide) => M7.reduce((n, c) => n + a.ishikawa[c].filter((x) => sideOf(x) === sd).length, 0);

  return (
    <ToolFrame
      title={nrPending ? 'Nummer wird vergeben …' : a.nr}
      icon={<LuGitBranch />}
      subtitle={`Ursachenanalyse zu ${d.nr} · ${d.article}`}
      steps={STEPS}
      status={st.s}
      statusLabel={st.label}
      onExport={() => window.print()}
      back={{ to: '/analyse', label: 'Zur Analyse-Liste' }}
      banner={locked ? <LockBanner>{report?.status === 'freigegeben' ? 'Der zugehörige 8D-Report ist freigegeben – die Analyse ist gesperrt.' : 'Für deine Rolle ist die Analyse nur lesbar.'}</LockBanner> : undefined}
      ai={<div className="space-y-4">
        <HistoryCauses a={a} locked={locked} />
        <AiPanel
          buttons={[{ action: 'why_causes', label: 'Mögliche technische Ursachen vorschlagen' }, { action: 'ishikawa_7m', label: 'Ishikawa-Ansätze (7M) vorschlagen' }]}
          context={{ defect: d, analysis: { nr: a.nr, problem: a.problem, whys: a.whys, rootCause: a.rootCause } }}
          entity={{ type: 'analysis', id: a.id, ref: a.nr }}
          onApply={apply}
          disabled={locked}
          disabledReason="Analyse ist gesperrt."
        />
      </div>}
      audit={{ type: 'analysis', id: a.id }}
    >
      <Card title={<>Fehlerdaten aus {d.nr}</>} right={<Link to={`/fehler/${d.id}`} className="text-xs font-semibold text-brand-700 underline">Meldung öffnen</Link>}>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          {[['Artikel / Bauteil', d.article], ['Charge / Auftrag', d.batch], ['Fehlerart', d.errorType], ['Fehlerort', d.location], ['Sofort-Sperre', d.blocked ? 'Ja' : 'Nein'], ['Betroffene Menge', d.qty ? `${d.qty} Stk.` : '–']].map(([k, v]) => (
            <div key={k}><dt className="text-[11px] font-semibold uppercase text-slate-500">{k}</dt><dd className="font-medium text-slate-900">{v}</dd></div>
          ))}
        </dl>
        <div className="mt-3"><PhotoGrid photos={d.photos} size="sm" /></div>
      </Card>

      <Card title="Problemstellung">
        <TextField label="Was genau ist das Problem?" multiline rows={3} required auto disabled={locked} value={a.problem} onCommit={(v) => act.updateAnalysis(a.id, { problem: v })} error={a.problem.trim().length < 10 && 'Bitte Problem beschreiben.'} />
      </Card>

      <Card title="5-Warum-Kette" icon={<LuGitBranch />}>
        <ol className="space-y-1">
          {a.whys.map((w, i) => {
            const prevEmpty = i > 0 && !a.whys[i - 1].trim();
            return (
              <li key={i} className="flex gap-3">
                <div className="flex flex-col items-center"><span className={cx('flex h-7 w-7 items-center justify-center rounded-full text-xs font-extrabold', w.trim() ? 'bg-brand-700 text-white' : 'bg-slate-200 text-slate-500')}>{i + 1}</span>{i < 4 && <span className="my-0.5 w-0.5 flex-1 bg-slate-200" />}</div>
                <div className="flex-1 pb-2">
                  <TextField label={`Warum ${i + 1}?`} multiline rows={2} disabled={locked || prevEmpty} value={w} onCommit={(v) => act.updateAnalysis(a.id, {}, i, v)} placeholder={prevEmpty ? `Erst Warum ${i} ausfüllen` : i === 0 ? 'Warum ist der Fehler aufgetreten?' : 'Warum ist das passiert?'} />
                </div>
              </li>
            );
          })}
        </ol>
        <div className="mt-2 rounded-lg border-2 border-brand-200 bg-brand-50/50 p-3">
          <TextField label="Grundursache (Ergebnis der Kette)" required multiline rows={2} disabled={locked} value={a.rootCause} onCommit={(v) => act.updateAnalysis(a.id, { rootCause: v })} hint="Die Ursache, die du abstellen kannst – wird nach D4 des 8D-Reports übernommen." />
          {!locked && !a.rootCause.trim() && nFilled > 0 && (
            <Btn small variant="secondary" className="mt-2" onClick={() => { const last = [...a.whys].reverse().find((w) => w.trim()); if (last) act.updateAnalysis(a.id, { rootCause: last }); }}>Letztes Warum als Grundursache übernehmen</Btn>
          )}
        </div>
      </Card>

      <Card title="Ishikawa-Board (7M)" icon={<LuStar className="text-amber-500" />}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-full bg-slate-100 p-0.5" role="tablist" aria-label="Ishikawa-Sicht">
            {([['auftreten', 'Auftreten'], ['nicht_entdeckt', 'Nicht-Entdeckung']] as const).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={side === k} type="button" onClick={() => setSide(k)} className={cx('rounded-full px-4 py-1.5 text-xs font-bold transition', side === k ? 'bg-white text-brand-800 shadow-sm ring-1 ring-black/5' : 'text-slate-600 hover:text-slate-800')}>{l} <span className="opacity-60">({nSide(k)})</span></button>
            ))}
          </div>
          <span className="text-[11px] text-slate-500">Punkt anklicken = Bewertung weiterschalten</span>
        </div>
        <div className="mb-3 rounded-2xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white">{side === 'auftreten' ? 'Warum ist der Fehler aufgetreten?' : 'Warum wurde der Fehler nicht entdeckt?'} · {d.errorType} – {d.article}</div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{M7.map((c) => <IshikawaCategory key={c} a={a} cat={c} locked={locked} side={side} />)}</div>
        {likely.length > 0 && <p className="mt-3 text-xs text-slate-700"><b>Wahrscheinlich / bestätigt:</b> {likely.map((l) => `${l.c}: ${l.t}`).join(' · ')}</p>}
      </Card>

      <Card title="Ishikawa-Bewertung der gesammelten Einflüsse" icon={<LuCheck />}>
        <IshikawaEvaluation a={a} locked={locked} />
      </Card>

      {!report && <ShortMeasures a={a} locked={locked} canEdit={perm.editAnalysis} />}

      <Card title="Nächster Schritt" icon={<LuArrowRight />} className="no-print">
        {report ? (
          <div className="flex flex-wrap items-center gap-3"><p className="text-sm text-slate-700">Aus dieser Analyse wurde der 8D-Report <b>{report.nr}</b> erstellt.</p><Btn icon={<LuArrowRight />} onClick={toReport}>8D-Report öffnen</Btn></div>
        ) : a.shortClosed ? (
          <ShortClosedInfo a={a} canEdit={perm.editAnalysis} />
        ) : (
          <div data-testid="next-step">
            <ul className="mb-3 space-y-1">{checks.map((c) => <li key={c.text} className={cx('flex items-center gap-2 text-sm', c.ok ? 'text-emerald-700' : 'text-slate-600')}>{c.ok ? <LuCheck /> : <LuCircle />}{c.text}</li>)}</ul>
            <div className="grid gap-2 md:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 p-3">
                <p className="font-bold text-slate-900">Kurzer Weg: mit Maßnahme abschließen</p>
                <p className="mt-1 text-xs text-slate-700">Für interne Probleme. Ursache steht fest, mindestens eine Maßnahme ist oben angelegt. Kein 8D-Bericht nötig.</p>
                <ul className="mt-2 space-y-0.5"><li className={cx('flex items-center gap-2 text-xs', nMeasures ? 'text-emerald-700' : 'text-slate-600')}>{nMeasures ? <LuCheck /> : <LuCircle />}Mindestens 1 Maßnahme mit Verantwortlichem und Frist (aktuell {nMeasures})</li></ul>
                {d?.direction === 'kunde' && <div className="mt-2"><TextField label="Begründung (Pflicht bei Kundenreklamation, mind. 15 Zeichen)" multiline rows={2} value={shortReason} onChange={setShortReason} hint="Warum genügt hier kein 8D-Bericht? Steht im Audit-Trail." /></div>}
                <Btn className="mt-2" variant="success" icon={<LuCheck />} disabled={!ready || !nMeasures || !perm.editAnalysis || (d?.direction === 'kunde' && shortReason.trim().length < SHORT_REASON_MIN)} data-testid="close-short" onClick={() => { act.closeAnalysisShort(a.id, shortReason); toast('Analyse abgeschlossen – die Maßnahmen laufen im Maßnahmen-Cockpit weiter.'); }}>Ohne 8D abschließen</Btn>
              </div>
              <div className="rounded-2xl border border-slate-200 p-3">
                <p className="font-bold text-slate-900">Voller Weg: 8D-Report</p>
                <p className="mt-1 text-xs text-slate-700">Für Kundenreklamationen, Wiederholfehler und große Schäden. D1 bis D4 werden aus Meldung und Analyse ausgefüllt.{d.origin === 'reklamation' ? ' Diese Meldung ist eine Kundenreklamation – der 8D-Report wird empfohlen.' : ''}</p>
                <Btn className="mt-2" icon={<LuArrowRight />} disabled={!ready || !perm.editAnalysis} onClick={toReport} data-testid="to-8d">In 8D-Report überführen</Btn>
              </div>
            </div>
            {!perm.editAnalysis && <div className="mt-3"><Notice>Nur Bearbeiter und QM-Leitung dürfen die Analyse abschließen.</Notice></div>}
          </div>
        )}
      </Card>
    </ToolFrame>
  );
}

export const AnalysePage = ({ param }: { param?: string }) => (param ? <AnalyseEditor id={param} /> : <AnalyseList />);
export type { Defect };

/** Lernen aus der Vergangenheit: bestätigte/wahrscheinliche Ursachen früherer Analysen mit gleicher Fehlerart / gleichem Fehlerbild */
function HistoryCauses({ a, locked }: { a: Analysis; locked: boolean }) {
  const analyses = useStore((s) => s.analyses);
  const defects = useStore((s) => s.defects);
  const list = historicalCauses(analyses, defects, a);
  const d = defects.find((x) => x.id === a.defectId);
  return (
    <Card tone="ai" title="Aus früheren Analysen" icon={<LuHistory className="text-amber-500" />}>
      <p className="mb-2 text-xs text-slate-600">Ursachen, die bei „{d?.fehlerbild || d?.errorType}“ schon einmal bestätigt oder als wahrscheinlich bewertet wurden. Nicht bei null anfangen – aber jede Ursache für diesen Fall neu prüfen.</p>
      {list.length === 0 ? <p className="text-xs text-slate-500">Keine passenden früheren Analysen.</p> : (
        <ul className="space-y-1.5" data-testid="history-causes">
          {list.map((h) => (
            <li key={h.cat + h.text} data-suggestion className="rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/60 p-2 text-sm">
              <div className="flex items-start gap-2">
                <span className="min-w-0 flex-1"><b className="text-xs text-amber-900">{h.cat}:</b> {h.text}<span className="block text-[10px] text-slate-500">{h.confirmed ? `${h.confirmed}× bestätigt` : `${h.n}× wahrscheinlich`} · {h.from.join(', ')}</span></span>
                {!locked && <Btn small variant="success" icon={<LuCheck />} data-testid="history-accept" onClick={() => { act.addCause(a.id, h.cat, h.text, true); toast(`Als mögliche Ursache (${h.cat}) übernommen – bitte für diesen Fall bewerten.`); }}>Prüfen & übernehmen</Btn>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ---- Kurzer Weg: Maßnahmen direkt aus der Analyse (ohne 8D) -------------------------------------
function ShortMeasures({ a, locked, canEdit }: { a: Analysis; locked: boolean; canEdit: boolean }) {
  const list = useStore((s) => s.measures.filter((m) => m.refType === 'analysis' && m.refId === a.id));
  const [title, setTitle] = useState(''); const [owner, setOwner] = useState(''); const [due, setDue] = useState('');
  const add = () => {
    if (title.trim().length < 5 || !owner.trim() || !due) { toast('Maßnahme, Verantwortlicher und Frist sind Pflicht.', 'warn'); return; }
    act.addMeasure({ refType: 'analysis', refId: a.id, phase: 'Analyse', title: title.trim(), owner: owner.trim(), due });
    setTitle(''); setOwner(''); setDue(''); toast('Maßnahme angelegt – sie erscheint im Maßnahmen-Cockpit und bei der verantwortlichen Person.');
  };
  return (
    <Card title="Maßnahmen (kurzer Weg ohne 8D)" icon={<LuCheck />}>
      <div data-testid="short-measures">
        <p className="mb-3 text-sm text-slate-700">Was wird getan, damit die Ursache nicht wieder auftritt? Für den 8D-Report kannst du das überspringen – dort gibt es D5 und D7.</p>
        {list.length > 0 && (
          <ul className="mb-3 space-y-2">
            {list.map((m) => { const ms = measureState(m); return (
              <li key={m.id} className={cx('flex flex-wrap items-center gap-2 rounded-xl border p-2.5 text-sm', m.done ? 'border-emerald-200 bg-emerald-50/50' : ms.overdue ? 'border-red-300 bg-red-50/50' : 'border-slate-200 bg-slate-50')}>
                <label className="flex min-w-0 flex-1 items-center gap-2"><input type="checkbox" checked={m.done} disabled={!canEdit} onChange={() => act.toggleMeasure(m.id)} className="h-4 w-4" /><span className={cx('min-w-0', m.done && 'line-through text-slate-600')}>{m.title}</span></label>
                <span className="text-xs text-slate-600">{m.owner} · bis {fmtDate(m.due)}{ms.overdue ? ' · überfällig' : ''}</span>
                {!locked && <button type="button" onClick={() => act.removeMeasure(m.id)} aria-label={`Maßnahme „${m.title}“ entfernen`} className="rounded-full p-1 text-red-700 hover:bg-red-50"><LuTrash2 /></button>}
              </li>
            ); })}
          </ul>
        )}
        {!locked && (
          <div className="grid grid-cols-2 items-end gap-2 [&>*:first-child]:col-span-2 [&>*:last-child]:col-span-2 xl:grid-cols-[2fr_1fr_auto_auto] xl:[&>*:first-child]:col-span-1 xl:[&>*:last-child]:col-span-1">
            <TextField label="Maßnahme" value={title} onChange={setTitle} placeholder="z. B. Biegerolle in den Wartungsplan aufnehmen" />
            <PersonField label="Verantwortlich" value={owner} onChange={setOwner} />
            <TextField label="Frist" type="date" value={due} onChange={setDue} />
            <Btn variant="soft" icon={<LuPlus />} onClick={add} data-testid="add-short-measure">Hinzufügen</Btn>
          </div>
        )}
      </div>
    </Card>
  );
}

function ShortClosedInfo({ a, canEdit }: { a: Analysis; canEdit: boolean }) {
  const list = useStore((s) => s.measures.filter((m) => m.refType === 'analysis' && m.refId === a.id));
  const [why, setWhy] = useState('');
  const open = list.filter((m) => !m.done).length;
  return (
    <div data-testid="short-closed">
      <Notice kind={open ? 'info' : 'ok'}>{open ? `Analyse abgeschlossen (ohne 8D). ${open} von ${list.length} Maßnahmen sind noch offen – sind alle erledigt, schließt sich die Meldung von selbst.` : 'Analyse abgeschlossen und alle Maßnahmen erledigt – die Meldung ist geschlossen.'}</Notice>
      <p className="mt-2 text-xs text-slate-600">{a.shortClosed?.by ? `${a.shortClosed.by} · ` : ''}{fmtDate(a.shortClosed?.at)} · <Link to="/capa" className="font-semibold text-brand-700 underline">Maßnahmen-Cockpit</Link></p>
      {canEdit && (
        <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
          <TextField label="Doch ein 8D nötig oder Ursache falsch? Grund für das Wiederöffnen" value={why} onChange={setWhy} />
          <Btn variant="secondary" disabled={why.trim().length < 5} data-testid="reopen-short" onClick={() => { act.reopenAnalysisShort(a.id, why); setWhy(''); toast('Analyse wieder geöffnet.'); }}>Wieder öffnen</Btn>
        </div>
      )}
    </div>
  );
}
