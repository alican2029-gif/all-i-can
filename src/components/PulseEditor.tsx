// Stimmungsbild / Puls-Check (4e-2): 1–5 Fragen zusammenstellen, aus Vorlagen oder selbst formuliert.
import { LuPlus, LuX } from 'react-icons/lu';
import type { PulseQuestionDraft } from '../types';
import { editQuestion, emptyPulseQuestion, fromTemplate, PULSE_LABEL_MAX, PULSE_MAX_QUESTIONS, PULSE_TEMPLATES, PULSE_TEXT_MAX } from '../lib/livePulseLogic';
import { Btn } from './ui';

const inp = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm';
const lbl = 'mb-1 block text-xs font-semibold text-slate-700';

export function PulseEditor({ questions, onChange }: { questions: PulseQuestionDraft[]; onChange: (q: PulseQuestionDraft[]) => void }) {
  const set = (i: number, q: PulseQuestionDraft) => onChange(questions.map((x, j) => (j === i ? q : x)));
  return (
    <div className="space-y-3">
      {questions.map((q, i) => (
        <fieldset key={i} className="rounded-2xl border border-slate-200 p-3" data-testid="pulse-draft">
          <legend className="px-1 text-sm font-bold text-slate-900">Frage {i + 1}{q.templateKey && <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">Vorlage – vergleichbar</span>}</legend>
          <div className="grid gap-2 sm:grid-cols-[1fr_14rem]">
            <label><span className={lbl}>Aussage * (Skala 1–5)</span><input value={q.text} maxLength={PULSE_TEXT_MAX} onChange={(e) => set(i, editQuestion(q, { text: e.target.value }))} className={inp} data-testid="pulse-text" /></label>
            <label><span className={lbl}>Vorlage</span><select value={q.templateKey} onChange={(e) => e.target.value && set(i, fromTemplate(e.target.value))} className={inp} data-testid="pulse-template"><option value="">eigene Frage</option>{PULSE_TEMPLATES.map((t) => <option key={t.key} value={t.key} disabled={questions.some((x, j) => j !== i && x.templateKey === t.key)}>{t.text}</option>)}</select></label>
          </div>
          <div className="mt-2 flex items-end gap-2">
            <label className="min-w-0 flex-1"><span className={lbl}>1 bedeutet</span><input value={q.low} maxLength={PULSE_LABEL_MAX} onChange={(e) => set(i, editQuestion(q, { low: e.target.value }))} className={inp} data-testid="pulse-low" /></label>
            <label className="min-w-0 flex-1"><span className={lbl}>5 bedeutet</span><input value={q.high} maxLength={PULSE_LABEL_MAX} onChange={(e) => set(i, editQuestion(q, { high: e.target.value }))} className={inp} data-testid="pulse-high" /></label>
            {questions.length > 1 && <button type="button" onClick={() => onChange(questions.filter((_, j) => j !== i))} className="rounded-full p-2 text-slate-600 hover:bg-red-50 hover:text-red-700" aria-label={`Frage ${i + 1} entfernen`}><LuX aria-hidden /></button>}
          </div>
        </fieldset>
      ))}
      {questions.length < PULSE_MAX_QUESTIONS && <Btn small variant="secondary" icon={<LuPlus />} onClick={() => onChange([...questions, emptyPulseQuestion()])} data-testid="pulse-add">Frage</Btn>}
    </div>
  );
}
