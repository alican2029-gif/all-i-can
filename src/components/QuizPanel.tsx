// Live-Quiz (4d-1), Moderationsansicht – hängt oft am Beamer: Lösung und Verteilung erst, wenn die Frage geschlossen ist.
import { LuCheck, LuCircleCheck, LuLock, LuPlay } from 'react-icons/lu';
import type { QuizView } from '../types';
import { MIN_PARTICIPANTS, optionLetter, resultLine } from '../lib/liveQuizLogic';
import { Ampel, Btn, Notice } from './ui';

interface Props {
  quiz: QuizView;
  busy?: boolean;
  /** Anwesende im Warteraum, solange das Quiz noch nicht läuft */
  waiting?: number;
  onStart?: () => void;
  onOpen?: (no: number) => void;
  onClose?: (no: number) => void;
  onFinish?: () => void;
}

function Bars({ options, correct, counts }: { options: string[]; correct?: number; counts?: number[] }) {
  const max = Math.max(1, ...(counts ?? []));
  return (
    <ul className="space-y-2">
      {options.map((o, i) => {
        const right = correct === i + 1;
        return (
          <li key={i} className={`rounded-xl border-2 px-3 py-2 ${right ? 'border-emerald-700 bg-emerald-50' : 'border-slate-200 bg-white'}`}>
            <div className="flex items-center gap-2 text-slate-900">
              <b aria-hidden>{optionLetter(i)}</b><span className="min-w-0 flex-1 break-words">{o}</span>
              {right && <span className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-800"><LuCircleCheck aria-hidden /> richtig</span>}
              {counts && <span className="font-bold tabular-nums">{counts[i]}</span>}
            </div>
            {counts && <div className="mt-1 h-2 rounded-full bg-slate-100"><div className={`h-2 rounded-full ${right ? 'bg-emerald-600' : 'bg-slate-400'}`} style={{ width: `${(counts[i] / max) * 100}%` }} /></div>}
          </li>
        );
      })}
    </ul>
  );
}

export function QuizPanel({ quiz, busy, waiting, onStart, onOpen, onClose, onFinish }: Props) {
  const c = quiz.current;
  const r = quiz.result;

  if (quiz.phase === 'abgebrochen') return <Notice kind="warn">Abgebrochen, ohne Auswertung. Dieser Versuch bleibt im Verlauf sichtbar.</Notice>;

  if (quiz.phase === 'ergebnis' && r) return (
    <div className="space-y-4" data-testid="quiz-result">
      <div className="flex flex-wrap items-center gap-3">
        <Ampel big status={r.passed ? 'freigegeben' : 'offen'} label={r.passed ? 'Zielquote erreicht' : 'Zielquote verfehlt'} />
        <p className="text-lg font-semibold text-slate-900">{resultLine(r)}</p>
      </div>
      <p className="text-sm text-slate-700">{r.correct} von {r.possible} Antworten richtig ({r.participants} Teilnehmende × {r.questions.length} Fragen, unbeantwortet zählt als falsch). Versuch {r.attempt}.</p>
      <ol className="space-y-4">
        {r.questions.map((q) => (
          <li key={q.no} className="space-y-1">
            <p className="font-semibold text-slate-900">{q.no}. {q.text}</p>
            <Bars options={q.options} correct={q.correct} counts={q.counts} />
            {q.unanswered > 0 && <p className="text-xs text-slate-600">{q.unanswered} ohne Antwort</p>}
          </li>
        ))}
      </ol>
      <p className="break-all font-mono text-[11px] text-slate-500">SHA-256 {quiz.resultHash}</p>
    </div>
  );

  if (quiz.phase === 'bereit') return (
    <div className="space-y-2" data-testid="quiz-ready">
      <p className="text-slate-800">{quiz.total} Fragen, Zielquote {quiz.threshold} %. Mit dem Start wird der Beitritt endgültig gesperrt.</p>
      <Btn icon={<LuPlay />} disabled={busy || (waiting ?? 0) < MIN_PARTICIPANTS} onClick={onStart} data-testid="quiz-start">Quiz starten</Btn>
      {(waiting ?? 0) < MIN_PARTICIPANTS && <p className="text-xs font-semibold text-amber-800">Ab {MIN_PARTICIPANTS} Teilnehmenden – darunter wäre die Auswertung nicht anonym.</p>}
    </div>
  );

  const next = c ? c.no + 1 : 1;
  return (
    <div className="space-y-3" data-testid="quiz-running">
      <p className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600"><LuLock aria-hidden /> Beitritt gesperrt · {quiz.participants} Teilnehmende{c ? ` · Frage ${c.no} von ${quiz.total}` : ''}</p>
      {c && (
        <>
          <p className="break-words text-2xl font-semibold text-slate-900">{c.text}</p>
          <Bars options={c.options} correct={c.correct} counts={c.counts} />
        </>
      )}
      {c?.open && <p className="text-lg font-bold text-slate-900" role="status" data-testid="quiz-answered">{c.answered ?? 0} von {quiz.participants} haben geantwortet</p>}
      <div className="flex flex-wrap gap-2">
        {c?.open && <Btn icon={<LuCheck />} disabled={busy} onClick={() => onClose?.(c.no)} data-testid="quiz-close">Frage schließen</Btn>}
        {!c?.open && next <= quiz.total && <Btn icon={<LuPlay />} disabled={busy} onClick={() => onOpen?.(next)} data-testid="quiz-open">Frage {next} zeigen</Btn>}
        {!!c && !c.open && c.no === quiz.total && <Btn icon={<LuCheck />} disabled={busy} onClick={onFinish} data-testid="quiz-finish">Auswerten</Btn>}
      </div>
    </div>
  );
}
