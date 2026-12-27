// Fragen für ein neues Live-Quiz (4d-1). Zeigt die Lösungen – deshalb vor dem Beamen ausfüllen.
import { LuPlus, LuTrash2, LuX } from 'react-icons/lu';
import type { QuizQuestionDraft } from '../types';
import { emptyQuestion, MAX_OPTIONS, MAX_QUESTIONS, MIN_OPTIONS, OPTION_MAX, optionLetter, QUESTION_MAX } from '../lib/liveQuizLogic';
import { Btn } from './ui';

const inp = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm';

export function QuizEditor({ questions, onChange }: { questions: QuizQuestionDraft[]; onChange: (q: QuizQuestionDraft[]) => void }) {
  const set = (i: number, patch: Partial<QuizQuestionDraft>) => onChange(questions.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  const removeOption = (i: number, k: number) => {
    const q = questions[i];
    set(i, { options: q.options.filter((_, j) => j !== k), correct: q.correct === k + 1 ? 0 : q.correct > k + 1 ? q.correct - 1 : q.correct });
  };
  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-600">Je Frage die richtige Antwort anklicken. Diese Liste zeigt die Lösungen – vor dem Beamen ausfüllen.</p>
      <ol className="space-y-3">
        {questions.map((q, i) => (
          <li key={i} className="rounded-xl border border-slate-200 bg-slate-50 p-3" data-testid="quiz-edit-question">
            <div className="flex items-start gap-2">
              <label className="min-w-0 flex-1"><span className="mb-1 block text-xs font-semibold text-slate-700">Frage {i + 1}</span>
                <input value={q.text} maxLength={QUESTION_MAX} onChange={(e) => set(i, { text: e.target.value })} className={inp} data-testid="quiz-edit-text" /></label>
              {questions.length > 1 && <button type="button" onClick={() => onChange(questions.filter((_, j) => j !== i))} className="mt-5 rounded-full p-2 text-slate-600 hover:bg-red-50 hover:text-red-700" aria-label={`Frage ${i + 1} entfernen`}><LuTrash2 aria-hidden /></button>}
            </div>
            <fieldset className="mt-2 space-y-1">
              <legend className="sr-only">Antworten zu Frage {i + 1}</legend>
              {q.options.map((o, k) => (
                <div key={k} className="flex items-center gap-2">
                  <input type="radio" name={`quiz-correct-${i}`} checked={q.correct === k + 1} onChange={() => set(i, { correct: k + 1 })} className="h-5 w-5 accent-emerald-700" aria-label={`Antwort ${optionLetter(k)} ist richtig`} data-testid="quiz-edit-correct" />
                  <b className="w-4 text-sm text-slate-700" aria-hidden>{optionLetter(k)}</b>
                  <input value={o} maxLength={OPTION_MAX} onChange={(e) => set(i, { options: q.options.map((x, j) => (j === k ? e.target.value : x)) })} className={inp} aria-label={`Frage ${i + 1}, Antwort ${optionLetter(k)}`} data-testid="quiz-edit-option" />
                  {q.options.length > MIN_OPTIONS && <button type="button" onClick={() => removeOption(i, k)} className="rounded-full p-2 text-slate-600 hover:bg-red-50 hover:text-red-700" aria-label={`Antwort ${optionLetter(k)} entfernen`}><LuX aria-hidden /></button>}
                </div>
              ))}
            </fieldset>
            {q.options.length < MAX_OPTIONS && <Btn small variant="secondary" icon={<LuPlus />} onClick={() => set(i, { options: [...q.options, ''] })}>Antwort</Btn>}
          </li>
        ))}
      </ol>
      {questions.length < MAX_QUESTIONS && <Btn small variant="secondary" icon={<LuPlus />} onClick={() => onChange([...questions, emptyQuestion()])} data-testid="quiz-add-question">Frage</Btn>}
    </div>
  );
}
