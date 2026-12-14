// Workshop-Board (Phase C, 4c-1) in der Moderation – auch für den Beamer: verdeckt stehen nur Anzahlen da.
import { LuArrowRight, LuEye, LuEyeOff } from 'react-icons/lu';
import type { BoardView } from '../types';
import { cardsOf, nextPhase, phaseInfo, PHASES, ranking } from '../lib/liveBoardLogic';
import { Btn } from './ui';

interface Props {
  board: BoardView;
  busy?: boolean;
  /** fehlen bei beendeten Sitzungen: dann nur lesen */
  onAdvance?: () => void;
  onHide?: (cardId: string, hidden: boolean) => void;
}
const COLS: Record<number, string> = { 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-2 xl:grid-cols-4', 5: 'sm:grid-cols-2 xl:grid-cols-5' };

export function LiveBoard({ board, busy, onAdvance, onHide }: Props) {
  const next = nextPhase(board.phase);
  const total = board.counts.reduce((a, b) => a + b, 0);
  const top = board.phase === 'ergebnis' ? ranking(board.cards).filter((c) => (c.points ?? 0) > 0).slice(0, 5) : [];
  return (
    <div className="space-y-3 border-t border-slate-200 pt-3" data-testid="board">
      <ol className="flex flex-wrap gap-1.5 text-xs font-semibold" aria-label="Ablauf">
        {PHASES.map((p, i) => (
          <li key={p.key} aria-current={p.key === board.phase ? 'step' : undefined} className={`rounded-full px-3 py-1 ${p.key === board.phase ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-700'}`}>{i + 1}. {p.label}</li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-700">{phaseInfo(board.phase).hint}</p>
        <p className="text-sm font-semibold text-slate-900" data-testid="board-total">{total} {total === 1 ? 'Karte' : 'Karten'}{board.phase === 'punkte' || board.phase === 'ergebnis' ? ` · ${board.votes ?? 0} Punkte vergeben` : ''}</p>
        {onAdvance && next && <Btn small className="no-print" icon={<LuArrowRight />} disabled={busy} onClick={onAdvance} data-testid="board-next">{phaseInfo(next).action}</Btn>}
      </div>

      {!!top.length && (
        <ol className="space-y-1 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm" data-testid="board-top">
          {top.map((c) => <li key={c.id} className="flex items-start gap-2"><span className="rounded-full bg-emerald-700 px-2 py-0.5 text-xs font-bold text-white">{c.points}</span><span className="min-w-0 break-words text-slate-900">{c.text} <span className="text-slate-600">({board.columns[c.column - 1]})</span></span></li>)}
        </ol>
      )}

      <div className={`grid gap-3 ${COLS[board.columns.length] ?? ''}`}>
        {board.columns.map((title, i) => (
          <section key={title} className="min-w-0 rounded-2xl bg-slate-50 p-2" data-testid="board-column">
            <h3 className="mb-2 flex items-center justify-between gap-2 px-1 text-sm font-bold text-slate-900"><span className="break-words">{title}</span><span className="rounded-full bg-white px-2 text-xs text-slate-700">{board.counts[i] ?? 0}</span></h3>
            {board.phase === 'sammeln' ? (
              <p className="rounded-xl border border-dashed border-slate-300 bg-white p-3 text-center text-xs text-slate-600">{board.counts[i] ?? 0} verdeckt</p>
            ) : (
              <ul className="space-y-2">
                {cardsOf(board.cards, i + 1).map((c) => (
                  <li key={c.id} className={`rounded-xl border bg-white p-2 text-sm ${c.hidden ? 'border-dashed border-slate-300 text-slate-500 line-through' : 'border-slate-200 text-slate-900'}`} data-testid="board-card">
                    <p className="break-words">{c.text}</p>
                    {c.points !== undefined && <p className="mt-1 text-xs font-bold text-emerald-800">{c.points} {c.points === 1 ? 'Punkt' : 'Punkte'}</p>}
                    {onHide && board.phase === 'aufgedeckt' && (
                      <button type="button" disabled={busy} onClick={() => onHide(c.id, !c.hidden)} className="no-print mt-1 inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold text-slate-700 no-underline hover:bg-slate-100" data-testid="board-hide">
                        {c.hidden ? <><LuEye aria-hidden /> Einblenden</> : <><LuEyeOff aria-hidden /> Ausblenden</>}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
