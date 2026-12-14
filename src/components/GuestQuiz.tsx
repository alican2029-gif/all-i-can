// Live-Quiz (4d-1) auf dem eigenen Handy. Die Lösung kennt diese Seite erst, wenn der Server sie nach dem Schließen mitschickt.
import { useState } from 'react';
import { LuCircleCheck, LuCircleX } from 'react-icons/lu';
import type { QuizView } from '../types';
import { optionLetter } from '../lib/liveQuizLogic';

interface Props { quiz: QuizView; send: (path: '/api/live/answer', body: Record<string, unknown>) => Promise<void> }

export function GuestQuiz({ quiz, send }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const c = quiz.current;
  const answer = async (option: number) => {
    if (!c) return;
    setBusy(true); setError('');
    try { await send('/api/live/answer', { question: c.id, option }); }
    catch (e) { setError(e instanceof Error ? e.message : 'Nicht gespeichert.'); }
    setBusy(false);
  };
  const info = (text: string) => <p className="rounded-2xl bg-slate-100 px-4 py-3 text-center text-sm font-semibold text-slate-800" role="status">{text}</p>;

  if (quiz.phase === 'bereit') return info(`${quiz.total} ${quiz.total === 1 ? 'Frage' : 'Fragen'}. Warte, bis das Quiz startet.`);
  if (quiz.phase === 'abgebrochen') return info('Das Quiz wurde abgebrochen.');
  if (quiz.phase === 'ergebnis') return (
    <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-5 text-center" data-testid="quiz-own">
      <p className="text-sm font-semibold text-slate-700">Dein Ergebnis</p>
      <p className="text-4xl font-bold text-slate-900">{quiz.own ?? 0} von {quiz.total}</p>
      <p className="text-sm text-slate-700">richtig. Nur du siehst das.</p>
    </div>
  );
  if (!c) return info('Das Quiz läuft. Gleich kommt die erste Frage.');

  return (
    <div className="space-y-3 text-left" data-testid="guest-quiz">
      <p className="text-sm font-semibold text-slate-600">Frage {c.no} von {quiz.total}</p>
      <p className="break-words text-xl font-semibold text-slate-900">{c.text}</p>
      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{error}</p>}
      <ul className="space-y-2">
        {c.options.map((o, i) => {
          const no = i + 1;
          const mine = c.mine === no;
          const right = c.correct === no;
          const tone = right ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
            : mine && c.correct ? 'border-red-700 bg-red-50 text-red-900'
              : mine ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-900';
          return (
            <li key={no}>
              <button type="button" disabled={busy || !c.open || !!c.mine} aria-pressed={mine} onClick={() => void answer(no)}
                className={`flex min-h-14 w-full items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left text-lg ${tone}`} data-testid="quiz-option">
                <span className="font-bold" aria-hidden>{optionLetter(i)}</span>
                <span className="min-w-0 flex-1 break-words">{o}</span>
                {right && <><LuCircleCheck aria-hidden /><span className="sr-only">richtig</span></>}
                {mine && !!c.correct && !right && <><LuCircleX aria-hidden /><span className="sr-only">deine Antwort, falsch</span></>}
              </button>
            </li>
          );
        })}
      </ul>
      {c.correct ? info(c.mine === c.correct ? 'Richtig beantwortet.' : c.mine ? 'Leider falsch. Die richtige Antwort ist grün.' : 'Nicht beantwortet. Die richtige Antwort ist grün.')
        : c.mine ? info('Antwort gespeichert. Die Lösung kommt, wenn die Frage geschlossen ist.') : info('Eine Antwort antippen – sie lässt sich nicht ändern.')}
    </div>
  );
}
