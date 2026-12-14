// Workshop-Board (Phase C, 4c) in der Moderation – auch für den Beamer: verdeckt stehen nur Anzahlen da.
import { useState } from 'react';
import { LuArrowRight, LuEye, LuEyeOff, LuGroup, LuSend, LuUngroup, LuX } from 'react-icons/lu';
import type { BoardView, LiveCard, Quadrant } from '../types';
import { cardsOf, nextPhase, phaseInfo, PHASES, QUADRANTS, quadrantLabel, ranking, wordCloud } from '../lib/liveBoardLogic';
import { Link } from '../lib/router';
import { Btn } from './ui';

export interface BoardActions {
  onAdvance?: () => void;
  onHide?: (cardId: string, hidden: boolean) => void;
  onGroup?: (cardIds: string[]) => void;
  onUngroup?: (cardId: string) => void;
  onQuadrant?: (cardId: string, q: Quadrant | null) => void;
  onTakeover?: (card: LiveCard) => void;
}
interface Props extends BoardActions { board: BoardView; busy?: boolean }
const COLS: Record<number, string> = { 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-2 xl:grid-cols-4', 5: 'sm:grid-cols-2 xl:grid-cols-5' };
const CLOUD = ['text-sm', 'text-lg', 'text-2xl', 'text-3xl', 'text-4xl'];
const mini = 'no-print inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:text-slate-400';
type View = 'spalten' | 'wolke' | 'matrix';

export function LiveBoard({ board, busy, onAdvance, onHide, onGroup, onUngroup, onQuadrant, onTakeover }: Props) {
  const [view, setView] = useState<View>('spalten');
  const [picked, setPicked] = useState<string[]>([]);
  const next = nextPhase(board.phase);
  const total = board.counts.reduce((a, b) => a + b, 0);
  const open = board.phase !== 'sammeln';
  const result = board.phase === 'ergebnis';
  const top = result ? ranking(board.cards).filter((c) => (c.points ?? 0) > 0).slice(0, 5) : [];
  const views: [View, string][] = [['spalten', 'Spalten'], ['wolke', 'Wortwolke'], ...(result ? [['matrix', 'Matrix']] as [View, string][] : [])];
  const current = views.some(([v]) => v === view) ? view : 'spalten';
  const selected = picked.filter((id) => board.cards.some((c) => c.id === id && !c.hidden));

  const matrixSelect = (c: LiveCard) => onQuadrant && (
    <label className="no-print mt-1 block text-xs font-semibold text-slate-700">Matrix
      <select value={c.quadrant ?? ''} disabled={busy} onChange={(e) => onQuadrant(c.id, (e.target.value || null) as Quadrant | null)} className="ml-1 rounded-lg border border-slate-300 bg-white px-1.5 py-1 text-xs" data-testid="board-quadrant">
        <option value="">–</option>{QUADRANTS.map((q) => <option key={q.key} value={q.key}>{q.label}</option>)}
      </select>
    </label>
  );

  const card = (c: LiveCard) => (
    <li key={c.id} className={`rounded-xl border bg-white p-2 text-sm ${c.hidden ? 'border-dashed border-slate-300 text-slate-500' : selected.includes(c.id) ? 'border-brand-600 ring-1 ring-brand-600 text-slate-900' : 'border-slate-200 text-slate-900'}`} data-testid="board-card">
      <div className="flex items-start gap-2">
        {onGroup && open && !c.hidden && (
          <input type="checkbox" checked={selected.includes(c.id)} onChange={(e) => setPicked(e.target.checked ? [...selected, c.id] : selected.filter((x) => x !== c.id))} className="no-print mt-1 size-4 shrink-0" aria-label={`Zum Zusammenlegen wählen: ${c.text}`} data-testid="board-pick" />
        )}
        <p className={`min-w-0 break-words ${c.hidden ? 'line-through' : ''}`}>{c.text}</p>
      </div>
      {!!c.members?.length && (
        <ul className="mt-1 space-y-1 border-l-2 border-slate-200 pl-2" aria-label="Weitere Karten der Gruppe" data-testid="board-members">
          {c.members.map((m) => (
            <li key={m.id} className="flex items-start justify-between gap-1 text-xs text-slate-700">
              <span className="min-w-0 break-words">{m.text}</span>
              {onUngroup && <button type="button" disabled={busy} onClick={() => onUngroup(m.id)} className="no-print shrink-0 rounded-full p-1 text-slate-600 hover:bg-slate-100" aria-label={`Aus der Gruppe lösen: ${m.text}`} data-testid="board-detach"><LuX aria-hidden /></button>}
            </li>
          ))}
        </ul>
      )}
      {c.points !== undefined && <p className="mt-1 text-xs font-bold text-emerald-800">{c.points} {c.points === 1 ? 'Punkt' : 'Punkte'}</p>}
      {c.links?.map((l) => (
        <Link key={l.target + l.ref} to={l.target === '8d' ? `/8d/${l.ref}` : '/capa'} className="mt-1 block break-words text-xs font-semibold text-brand-700 hover:underline" data-testid="board-link">
          → {l.target === '8d' ? `8D ${l.label ?? ''} (D4)` : `Maßnahme: ${l.label ?? ''}`}
        </Link>
      ))}
      {result && matrixSelect(c)}
      {result && !onQuadrant && c.quadrant && <p className="mt-1 text-xs font-semibold text-slate-600">{quadrantLabel(c.quadrant)}</p>}
      <div className="flex flex-wrap gap-1">
        {onHide && board.phase === 'aufgedeckt' && !c.members && (
          <button type="button" disabled={busy} onClick={() => onHide(c.id, !c.hidden)} className={mini} data-testid="board-hide">
            {c.hidden ? <><LuEye aria-hidden /> Einblenden</> : <><LuEyeOff aria-hidden /> Ausblenden</>}
          </button>
        )}
        {onUngroup && !!c.members?.length && <button type="button" disabled={busy} onClick={() => onUngroup(c.id)} className={mini} data-testid="board-ungroup"><LuUngroup aria-hidden /> Gruppe auflösen</button>}
        {onTakeover && result && !c.hidden && !c.links?.length && <button type="button" disabled={busy} onClick={() => onTakeover(c)} className={mini} data-testid="board-takeover"><LuSend aria-hidden /> Übernehmen</button>}
      </div>
    </li>
  );

  return (
    <div className="space-y-3 border-t border-slate-200 pt-3" data-testid="board">
      <ol className="flex flex-wrap gap-1.5 text-xs font-semibold" aria-label="Ablauf">
        {PHASES.map((p, i) => (
          <li key={p.key} aria-current={p.key === board.phase ? 'step' : undefined} className={`rounded-full px-3 py-1 ${p.key === board.phase ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-700'}`}>{i + 1}. {p.label}</li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-700">{phaseInfo(board.phase).hint}</p>
        <p className="text-sm font-semibold text-slate-900" data-testid="board-total">{total} {total === 1 ? 'Karte' : 'Karten'}{board.phase === 'punkte' || result ? ` · ${board.votes ?? 0} Punkte vergeben` : ''}</p>
        {onAdvance && next && <Btn small className="no-print" icon={<LuArrowRight />} disabled={busy} onClick={onAdvance} data-testid="board-next">{phaseInfo(next).action}</Btn>}
      </div>

      {open && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1" role="group" aria-label="Ansicht">
            {views.map(([v, label]) => <button key={v} type="button" aria-pressed={current === v} onClick={() => setView(v)} className={`rounded-full px-3 py-1 text-xs font-semibold ${current === v ? 'bg-slate-800 text-white' : 'border border-slate-300 bg-white text-slate-700'}`} data-testid={`view-${v}`}>{label}</button>)}
          </div>
          {onGroup && current === 'spalten' && <Btn small variant="soft" icon={<LuGroup />} disabled={busy || selected.length < 2} onClick={() => { onGroup(selected); setPicked([]); }} data-testid="board-group">Zusammenlegen{selected.length > 1 ? ` (${selected.length})` : ''}</Btn>}
        </div>
      )}

      {!!top.length && current === 'spalten' && (
        <ol className="space-y-1 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm" data-testid="board-top">
          {top.map((c) => <li key={c.id} className="flex items-start gap-2"><span className="rounded-full bg-emerald-700 px-2 py-0.5 text-xs font-bold text-white">{c.points}</span><span className="min-w-0 break-words text-slate-900">{c.text} <span className="text-slate-600">({board.columns[c.column - 1]}{c.members ? ` · ${c.members.length + 1} Karten` : ''})</span></span></li>)}
        </ol>
      )}

      {current === 'wolke' && (
        <ul className="flex flex-wrap items-baseline justify-center gap-x-4 gap-y-2 rounded-2xl bg-slate-50 p-4" aria-label="Häufigste Wörter" data-testid="board-cloud">
          {wordCloud(board.cards).map((w) => <li key={w.word} className={`${CLOUD[w.size - 1]} font-semibold text-slate-900`}>{w.word}<span className="ml-1 align-super text-[10px] text-slate-600">{w.count}</span></li>)}
        </ul>
      )}

      {current === 'matrix' && (
        <div className="space-y-2" data-testid="board-matrix">
          <div className="grid gap-2 sm:grid-cols-2">
            {QUADRANTS.map((q) => (
              <section key={q.key} className="min-w-0 rounded-2xl border border-slate-200 bg-slate-50 p-2" data-testid={`matrix-${q.key}`}>
                <h3 className="px-1 text-sm font-bold text-slate-900">{q.label}</h3>
                <p className="mb-2 px-1 text-xs text-slate-600">{q.hint}</p>
                <ul className="space-y-2">{ranking(board.cards).filter((c) => c.quadrant === q.key).map(card)}</ul>
              </section>
            ))}
          </div>
          {ranking(board.cards).some((c) => !c.quadrant) && (
            <section className="rounded-2xl bg-white p-2">
              <h3 className="mb-2 px-1 text-sm font-bold text-slate-900">Noch nicht eingeordnet</h3>
              <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{ranking(board.cards).filter((c) => !c.quadrant).map(card)}</ul>
            </section>
          )}
        </div>
      )}

      {current === 'spalten' && (
        <div className={`grid gap-3 ${COLS[board.columns.length] ?? ''}`}>
          {board.columns.map((title, i) => (
            <section key={title} className="min-w-0 rounded-2xl bg-slate-50 p-2" data-testid="board-column">
              <h3 className="mb-2 flex items-center justify-between gap-2 px-1 text-sm font-bold text-slate-900"><span className="break-words">{title}</span><span className="rounded-full bg-white px-2 text-xs text-slate-700">{board.counts[i] ?? 0}</span></h3>
              {board.phase === 'sammeln'
                ? <p className="rounded-xl border border-dashed border-slate-300 bg-white p-3 text-center text-xs text-slate-600">{board.counts[i] ?? 0} verdeckt</p>
                : <ul className="space-y-2">{cardsOf(board.cards, i + 1).map(card)}</ul>}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
