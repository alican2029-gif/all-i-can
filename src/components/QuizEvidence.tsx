// Quiz als Wirksamkeitsnachweis beim Abschluss eines Schulungstermins (4d-2). Nur Gesamtwerte.
import { useEffect, useState } from 'react';
import { LuTriangleAlert } from 'react-icons/lu';
import type { TrainingQuizOverview } from '../types';
import { quizOverview } from '../lib/db/schulungen';
import { evidenceHints, evidenceRequired, finishedAttempts, REASON_MAX, REASON_MIN, reasonOk, resultLine, runningAttempt } from '../lib/liveQuizLogic';

const EMPTY: TrainingQuizOverview = { attempts: [], confirmation: null };

export function useQuizOverview(sessionId: string, active: boolean) {
  const [state, setState] = useState<{ data: TrainingQuizOverview; loaded: boolean; error: boolean }>({ data: EMPTY, loaded: false, error: false });
  useEffect(() => {
    if (!active) return;
    let stop = false;
    setState((s) => ({ ...s, loaded: false, error: false }));
    quizOverview(sessionId).then((data) => { if (!stop) setState({ data, loaded: true, error: false }); }, () => { if (!stop) setState({ data: EMPTY, loaded: true, error: true }); });
    return () => { stop = true; };
  }, [sessionId, active]);
  return { data: state.data, error: state.error, loading: active && !state.loaded };
}

/** Gewählter Versuch: ab 3 Anwesenden vorbelegt mit dem neuesten ausgewerteten, darunter nur auf Wunsch */
export function chosenEvidence(o: TrainingQuizOverview, attended: number, pick: string | null) {
  const done = finishedAttempts(o.attempts);
  if (!attended || !done.length) return null;
  const required = evidenceRequired(o.attempts, attended);
  const found = done.find((a) => a.sessionId === pick);
  return found ?? (required ? done[done.length - 1] : null);
}

export function HintList({ hints }: { hints: string[] }) {
  if (!hints.length) return null;
  return (
    <ul className="space-y-1" data-testid="quiz-hints">
      {hints.map((h) => <li key={h} className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900"><LuTriangleAlert className="mt-0.5 shrink-0" aria-hidden /> {h}</li>)}
    </ul>
  );
}

interface Props { overview: TrainingQuizOverview; attended: number; chosen: string; onChoose: (id: string) => void; reason: string; onReason: (v: string) => void }

export function QuizEvidence({ overview, attended, chosen, onChoose, reason, onReason }: Props) {
  const running = runningAttempt(overview.attempts);
  const done = finishedAttempts(overview.attempts);
  const aborted = overview.attempts.filter((a) => a.phase === 'abgebrochen');
  const required = evidenceRequired(overview.attempts, attended);
  const pick = done.find((a) => a.sessionId === chosen);
  if (!overview.attempts.length) return null;
  return (
    <fieldset className="space-y-2 rounded-xl border border-slate-200 p-3" data-testid="quiz-evidence">
      <legend className="px-1 text-xs font-bold text-slate-700">Quiz als Wirksamkeitsnachweis{required ? '' : ' (freiwillig)'}</legend>
      {running && <p role="alert" className="text-sm font-semibold text-red-800">Das Quiz {running.nr} läuft noch – erst auswerten oder beenden.</p>}
      {done.map((a) => (
        <label key={a.sessionId} className="flex items-start gap-2 text-sm">
          <input type="radio" name={`evidence-${overview.attempts[0].sessionId}`} checked={chosen === a.sessionId} onChange={() => onChoose(a.sessionId)} className="mt-0.5 h-4 w-4 accent-brand-700" data-testid="evidence-pick" />
          <span><b>{a.nr} · Versuch {a.attempt}</b>: {resultLine(a.result)}</span>
        </label>
      ))}
      {!required && done.length > 0 && (
        <label className="flex items-start gap-2 text-sm"><input type="radio" name={`evidence-${overview.attempts[0].sessionId}`} checked={!chosen} onChange={() => onChoose('')} className="mt-0.5 h-4 w-4 accent-brand-700" /><span>Ohne Quiz (praktische Prüfung)</span></label>
      )}
      {aborted.map((a) => <p key={a.sessionId} className="text-xs text-slate-600">{a.nr} · Versuch {a.attempt}: abgebrochen – kein Nachweis.</p>)}
      {pick && <HintList hints={evidenceHints(pick.result, attended, done[done.length - 1].attempt > pick.attempt)} />}
      {pick && !pick.result.passed && (
        <label className="block">
          <span className="mb-1 block text-xs font-bold text-red-800">Zielquote verfehlt – Begründung (Pflicht, mind. {REASON_MIN} Zeichen)</span>
          <textarea value={reason} onChange={(e) => onReason(e.target.value)} maxLength={REASON_MAX} rows={2} className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" placeholder="z. B. praktische Vorführung an der Anlage, Nachbesprechung" data-testid="evidence-reason" />
          {!reasonOk(reason) && <span className="text-xs text-slate-600">Ohne Begründung lässt sich der Termin nicht abschließen. Alternativ das Quiz wiederholen.</span>}
        </label>
      )}
    </fieldset>
  );
}
