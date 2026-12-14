// Workshop-Board (Phase C, 4c-1) auf dem eigenen Handy. Zeigt nur, was der Server für diese Person freigibt.
import { useState, type FormEvent } from 'react';
import { LuCircleCheck, LuCircle, LuSend, LuUndo2 } from 'react-icons/lu';
import type { BoardView, LiveCard } from '../types';
import { CARD_MAX, cardsOf, cleanText, phaseInfo, quadrantLabel, ranking } from '../lib/liveBoardLogic';

interface Props {
  board: BoardView;
  /** Schreibt an den Server; wirft mit verständlicher Meldung */
  send: (path: '/api/live/card' | '/api/live/vote', body: Record<string, unknown>) => Promise<void>;
}

export function GuestBoard({ board, send }: Props) {
  const [column, setColumn] = useState(1);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (path: '/api/live/card' | '/api/live/vote', body: Record<string, unknown>, done?: () => void) => {
    setBusy(true); setError('');
    try { await send(path, body); done?.(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Nicht gespeichert.'); }
    setBusy(false);
  };
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!cleanText(text)) return;
    void run('/api/live/card', { column, text: cleanText(text) }, () => setText(''));
  };

  const card = (c: LiveCard, extra?: React.ReactNode) => (
    <li key={c.id} className={`rounded-2xl border bg-white p-3 ${c.is_mine ? 'border-brand-600' : 'border-slate-200'}`} data-testid="guest-card">
      <p className="break-words text-slate-900">{c.text}</p>
      {c.members?.map((m) => <p key={m.id} className="mt-1 break-words border-l-2 border-slate-200 pl-2 text-sm text-slate-700">{m.text}</p>)}
      <p className="mt-1 text-xs text-slate-600">{board.columns[c.column - 1]}{c.is_mine ? (c.members ? ' · mit deiner Karte' : ' · deine Karte') : ''}{c.quadrant ? ` · ${quadrantLabel(c.quadrant)}` : ''}</p>
      {extra}
    </li>
  );

  return (
    <div className="space-y-4 text-left" data-testid="guest-board">
      <p className="rounded-2xl bg-slate-100 px-4 py-3 text-sm font-semibold text-slate-800" role="status">{phaseInfo(board.phase).label}</p>
      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{error}</p>}

      {board.phase === 'sammeln' && (
        <>
          <form onSubmit={add} className="space-y-3">
            <fieldset>
              <legend className="mb-1 text-sm font-semibold text-slate-700">Spalte</legend>
              <div className="flex flex-wrap gap-2">
                {board.columns.map((title, i) => (
                  <button key={title} type="button" aria-pressed={column === i + 1} onClick={() => setColumn(i + 1)} className={`min-h-12 rounded-full px-4 text-sm font-semibold ${column === i + 1 ? 'bg-brand-700 text-white' : 'border border-slate-300 bg-white text-slate-800'}`} data-testid="guest-column">{title}</button>
                ))}
              </div>
            </fieldset>
            <label className="block"><span className="mb-1 block text-sm font-semibold text-slate-700">Deine Karte</span>
              <span className="mb-1 block text-sm text-amber-900" data-testid="guest-no-personal">Bitte keine Namen oder persönlichen Angaben eintippen.</span>
              <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={CARD_MAX} rows={3} className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-lg" data-testid="guest-text" />
              <span className="block text-right text-xs text-slate-600">{text.length} / {CARD_MAX}</span></label>
            <button type="submit" disabled={busy || !cleanText(text)} className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-brand-700 text-lg font-semibold text-white disabled:bg-slate-300 disabled:text-slate-700" data-testid="guest-send"><LuSend aria-hidden /> Karte senden</button>
          </form>
          <p className="text-xs text-slate-600">Nur du siehst deine Karten, bis aufgedeckt wird. Sie erscheinen ohne Namen.</p>
          <ul className="space-y-2">
            {board.cards.map((c) => card(c, (
              <button type="button" disabled={busy} onClick={() => run('/api/live/card', { withdraw: c.id })} className="mt-2 inline-flex min-h-11 items-center gap-1 rounded-full border border-slate-300 px-3 text-sm font-semibold text-slate-800" data-testid="guest-withdraw"><LuUndo2 aria-hidden /> Zurückziehen</button>
            )))}
          </ul>
        </>
      )}

      {(board.phase === 'aufgedeckt' || board.phase === 'punkte') && (
        <>
          {board.phase === 'punkte' && <p className="text-center text-lg font-bold text-slate-900" data-testid="guest-left">Noch {board.left} von {board.points} Punkten</p>}
          {board.columns.map((title, i) => {
            const list = cardsOf(board.cards, i + 1);
            return (
              <section key={title} className="space-y-2">
                <h2 className="text-base font-bold text-slate-900">{title}</h2>
                {!list.length && <p className="text-sm text-slate-600">Keine Karte.</p>}
                <ul className="space-y-2">
                  {list.map((c) => card(c, board.phase === 'punkte' ? (
                    <button type="button" aria-pressed={!!c.voted} disabled={busy || (!c.voted && !board.left)} onClick={() => run('/api/live/vote', { card: c.id, on: !c.voted })} className={`mt-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-full font-semibold ${c.voted ? 'bg-emerald-700 text-white' : 'border border-slate-300 bg-white text-slate-800 disabled:text-slate-500'}`} data-testid="guest-vote">
                      {c.voted ? <><LuCircleCheck aria-hidden /> Punkt gegeben</> : <><LuCircle aria-hidden /> Punkt geben</>}
                    </button>
                  ) : undefined))}
                </ul>
              </section>
            );
          })}
        </>
      )}

      {board.phase === 'ergebnis' && (
        <ol className="space-y-2" data-testid="guest-result">
          {ranking(board.cards).map((c) => card(c, <p className="mt-1 text-sm font-bold text-emerald-800">{c.points ?? 0} {c.points === 1 ? 'Punkt' : 'Punkte'}{c.voted ? ' · auch von dir' : ''}</p>))}
        </ol>
      )}
    </div>
  );
}
