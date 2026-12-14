// Anonyme Q&A (4e-1) auf dem eigenen Handy. Zeigt nur, was der Server für diese Person freigibt.
import { useState, type FormEvent } from 'react';
import { LuChevronUp, LuSend, LuUndo2 } from 'react-icons/lu';
import type { QaQuestion, QaView } from '../types';
import { cleanText } from '../lib/liveBoardLogic';
import { answeredQuestions, openQuestions, OWN_LABEL, QUESTION_MAX, QUESTION_MIN, questionLength, questionOk, votesText } from '../lib/liveQaLogic';

interface Props {
  qa: QaView;
  /** Schreibt an den Server; wirft mit verständlicher Meldung */
  send: (path: '/api/live/question' | '/api/live/qvote', body: Record<string, unknown>) => Promise<void>;
}

export function GuestQa({ qa, send }: Props) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const length = questionLength(text);
  const left = qa.left ?? 0;

  const run = async (path: '/api/live/question' | '/api/live/qvote', body: Record<string, unknown>, done?: () => void) => {
    setBusy(true); setError(''); setSent(false);
    try { await send(path, body); done?.(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Nicht gespeichert.'); }
    setBusy(false);
  };
  const ask = (e: FormEvent) => {
    e.preventDefault();
    if (!questionOk(text)) return;
    void run('/api/live/question', { text: cleanText(text) }, () => { setText(''); setSent(true); });
  };
  const withdraw = (id: string) => (
    <button type="button" disabled={busy} onClick={() => run('/api/live/question', { withdraw: id })} className="mt-2 inline-flex min-h-11 items-center gap-1 rounded-full border border-slate-300 px-3 text-sm font-semibold text-slate-800" data-testid="guest-q-withdraw"><LuUndo2 aria-hidden /> Zurückziehen</button>
  );

  const card = (q: QaQuestion) => (
    <li key={q.id} className={`rounded-2xl border bg-white p-3 ${q.is_mine ? 'border-brand-600' : 'border-slate-200'}`} data-testid="guest-question">
      <p className="break-words text-slate-900">{q.text}</p>
      <p className="mt-1 text-xs text-slate-600">{votesText(q.votes)}{q.is_mine ? ' · deine Frage' : ''}</p>
      {q.status === 'offen' && !q.is_mine && (
        <button type="button" aria-pressed={!!q.voted} disabled={busy} onClick={() => run('/api/live/qvote', { question: q.id, on: !q.voted })} className={`mt-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-full font-semibold ${q.voted ? 'bg-emerald-700 text-white' : 'border border-slate-300 bg-white text-slate-800'}`} data-testid="guest-q-vote">
          <LuChevronUp aria-hidden /> {q.voted ? 'Hochgewählt – zurücknehmen' : 'Hochwählen'}
        </button>
      )}
      {q.withdrawable && withdraw(q.id)}
    </li>
  );

  return (
    <div className="space-y-4 text-left" data-testid="guest-qa">
      {!qa.accepting ? <p className="rounded-2xl bg-slate-100 px-4 py-3 text-sm font-semibold text-slate-800" role="status">Es werden gerade keine neuen Fragen angenommen.</p>
        : !left ? <p className="rounded-2xl bg-slate-100 px-4 py-3 text-sm font-semibold text-slate-800" role="status">Du hast alle deine Fragen gestellt.</p>
          : (
            <form onSubmit={ask} className="space-y-2">
              <label className="block"><span className="mb-1 block text-sm font-semibold text-slate-700">Deine Frage (anonym)</span>
                <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={QUESTION_MAX} rows={4} className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-lg" data-testid="guest-q-text" />
                <span className="flex justify-between text-xs text-slate-600"><span>Noch {left} {left === 1 ? 'Frage' : 'Fragen'}</span><span data-testid="guest-q-count">{length} / {QUESTION_MAX}</span></span></label>
              <button type="submit" disabled={busy || !questionOk(text)} className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-brand-700 text-lg font-semibold text-white disabled:bg-slate-300 disabled:text-slate-700" data-testid="guest-q-send"><LuSend aria-hidden /> Frage senden</button>
              <p className="text-xs text-slate-600">Ohne Namen. Mindestens {QUESTION_MIN} Zeichen. Bitte keine persönlichen Angaben.{qa.moderated ? ' Fragen werden vor der Anzeige geprüft.' : ''}</p>
            </form>
          )}
      {sent && <p role="status" className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900">{qa.moderated ? 'Gesendet – wartet auf Freigabe.' : 'Gesendet.'}</p>}
      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{error}</p>}

      {!!qa.own?.length && (
        <ul className="space-y-2" data-testid="guest-q-own">
          {qa.own.map((q) => (
            <li key={q.id} className="rounded-2xl border border-dashed border-slate-300 bg-white p-3">
              <p className="break-words text-slate-900">{q.text}</p>
              <p className={`mt-1 text-xs font-semibold ${q.status === 'wartet' ? 'text-amber-800' : 'text-slate-700'}`}>{OWN_LABEL[q.status]}</p>
              {q.withdrawable && withdraw(q.id)}
            </li>
          ))}
        </ul>
      )}
      <ul className="space-y-2">{openQuestions(qa.questions).map(card)}</ul>
      {!!answeredQuestions(qa.questions).length && (
        <section className="space-y-2">
          <h2 className="text-base font-bold text-slate-900">Beantwortet</h2>
          <ul className="space-y-2">{answeredQuestions(qa.questions).map(card)}</ul>
        </section>
      )}
    </div>
  );
}
