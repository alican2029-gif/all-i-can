import { LuPartyPopper } from 'react-icons/lu';
import { fmtDate } from '../lib/util';

const COLORS = ['#008291', '#1a9aa8', '#f59e0b', '#22c55e', '#6366f1', '#ec4899'];

/** Abschluss-Moment für freigegebene 8D-Reports: Würdigung des Teams (D8). Reines CSS, ohne Bibliothek. */
export function Celebrate({ nr, team, date, score }: { nr: string; team: string; date: string | null; score: string }) {
  return (
    <div className="no-print relative overflow-hidden rounded-3xl border border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-brand-50 p-6 text-center shadow-sm" data-testid="celebrate">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        {Array.from({ length: 22 }, (_, i) => (
          <span key={i} className="confetti" style={{ left: `${(i * 4.7 + 3) % 100}%`, background: COLORS[i % COLORS.length], animationDelay: `${(i % 7) * 0.12}s`, animationDuration: `${2.4 + (i % 5) * 0.35}s` }} />
        ))}
      </div>
      <div className="relative">
        <div className="pop mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-700 text-3xl text-white shadow-lg shadow-emerald-500/30"><LuPartyPopper /></div>
        <h2 className="mt-3 text-xl font-extrabold tracking-tight text-slate-900">{nr} ist abgeschlossen</h2>
        <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">Danke an das Team{team ? ` – ${team}` : ''}. Das Problem ist verstanden, abgestellt und für ähnliche Fälle abgesichert.</p>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs font-semibold">
          <span className="rounded-full bg-white px-3 py-1 text-emerald-700 ring-1 ring-emerald-200">Freigegeben {fmtDate(date)}</span>
          <span className="rounded-full bg-white px-3 py-1 text-brand-700 ring-1 ring-brand-200">Bewertung: {score}</span>
        </div>
      </div>
    </div>
  );
}
