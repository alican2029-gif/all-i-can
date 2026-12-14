// Stimmungsbild / Puls-Check (4e-2) auf dem eigenen Handy: alle Fragen auf einer Seite, kurze Prüfung, ein „Absenden“.
// Die Auswahl bleibt nur im Arbeitsspeicher dieser Seite.
import { useState } from 'react';
import { LuArrowLeft, LuCircleCheck, LuSend } from 'react-icons/lu';
import type { PulseView } from '../types';
import { PULSE_MIN_N, SCALE, toAnswers, unanswered, type PulseChoice } from '../lib/livePulseLogic';

interface Props {
  pulse: PulseView;
  /** Schreibt an den Server; wirft mit verständlicher Meldung */
  send: (path: '/api/live/pulse', body: Record<string, unknown>) => Promise<void>;
}
const big = 'flex h-14 w-full items-center justify-center gap-2 rounded-full text-lg font-semibold';

export function GuestPulse({ pulse, send }: Props) {
  const [choice, setChoice] = useState<PulseChoice>({});
  const [check, setCheck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ids = pulse.questions.map((q) => q.id);
  const open = unanswered(ids, choice);

  if (pulse.voted === true) return (
    <div className="space-y-3" data-testid="guest-pulse-done">
      <LuCircleCheck className="mx-auto text-emerald-600" size={56} aria-hidden />
      <p className="text-xl font-semibold text-slate-900" role="status">Danke, deine Antworten sind gezählt.</p>
      <p className="text-sm text-slate-600">Sie lassen sich nicht mehr ändern und sind keiner Person zugeordnet.</p>
    </div>
  );

  const submit = async () => {
    setBusy(true); setError('');
    try { await send('/api/live/pulse', { answers: toAnswers(ids, choice) }); setChoice({}); }
    catch (e) { setError(e instanceof Error ? e.message : 'Nicht gespeichert.'); setCheck(false); }
    setBusy(false);
  };
  const label = (id: string) => (choice[id] === null ? 'Keine Angabe' : `${choice[id]} von 5`);

  return (
    <div className="space-y-4 text-left" data-testid="guest-pulse">
      {check ? (
        <div className="space-y-3" data-testid="guest-pulse-check">
          <h2 className="text-xl font-semibold text-slate-900">Kurz prüfen</h2>
          <ul className="space-y-2">{pulse.questions.map((q) => <li key={q.id} className="rounded-2xl border border-slate-200 bg-white p-3"><p className="break-words text-slate-900">{q.text}</p><p className="font-bold text-slate-900">{label(q.id)}</p></li>)}</ul>
          <p className="text-sm text-slate-700">Nach dem Absenden lässt sich nichts mehr ändern.</p>
          <button type="button" disabled={busy} onClick={submit} className={`${big} bg-brand-700 text-white disabled:bg-slate-300`} data-testid="guest-pulse-send"><LuSend aria-hidden /> {busy ? 'Einen Moment …' : 'Absenden'}</button>
          <button type="button" disabled={busy} onClick={() => setCheck(false)} className={`${big} border border-slate-300 bg-white text-slate-800`}><LuArrowLeft aria-hidden /> Zurück</button>
        </div>
      ) : (
        <>
          <p className="text-sm text-slate-700">Anonym: Deine Antworten werden nur gezählt. Ein Ergebnis gibt es erst ab {PULSE_MIN_N} Antworten.</p>
          {pulse.questions.map((q) => (
            <fieldset key={q.id} className="rounded-2xl border border-slate-200 bg-white p-3" data-testid="guest-pulse-question">
              <legend className="sr-only">{q.text}</legend>
              <p className="break-words text-lg font-semibold text-slate-900" aria-hidden>{q.text}</p>
              <div className="mt-2 grid grid-cols-5 gap-1.5">
                {SCALE.map((v) => (
                  <label key={v} className={`flex h-14 cursor-pointer items-center justify-center rounded-xl text-xl font-bold focus-within:ring-2 focus-within:ring-brand-600 ${choice[q.id] === v ? 'bg-brand-700 text-white' : 'border border-slate-300 bg-white text-slate-900'}`}>
                    <input type="radio" name={q.id} className="sr-only" checked={choice[q.id] === v} onChange={() => setChoice((c) => ({ ...c, [q.id]: v }))} aria-label={`${v} von 5`} />{v}
                  </label>
                ))}
              </div>
              <p className="mt-1 flex justify-between gap-3 text-xs text-slate-600"><span>1 = {q.low}</span><span className="text-right">5 = {q.high}</span></p>
              <label className={`mt-2 flex min-h-11 cursor-pointer items-center justify-center rounded-full text-sm font-semibold focus-within:ring-2 focus-within:ring-brand-600 ${choice[q.id] === null ? 'bg-slate-700 text-white' : 'border border-slate-300 text-slate-800'}`}>
                <input type="radio" name={q.id} className="sr-only" checked={choice[q.id] === null} onChange={() => setChoice((c) => ({ ...c, [q.id]: null }))} />Keine Angabe
              </label>
            </fieldset>
          ))}
          <button type="button" disabled={open > 0} onClick={() => { setError(''); setCheck(true); }} className={`${big} bg-brand-700 text-white disabled:bg-slate-300 disabled:text-slate-700`} data-testid="guest-pulse-next">{open > 0 ? `Noch ${open} ${open === 1 ? 'Frage' : 'Fragen'} offen` : 'Prüfen und absenden'}</button>
        </>
      )}
      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{error}</p>}
    </div>
  );
}
