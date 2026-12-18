import { LuCheck, LuCircle, LuSparkles } from 'react-icons/lu';
import { cx } from '../lib/util';

export interface Crit { text: string; ok: boolean; excellent?: boolean }
export interface StepCrit { k: string; title: string; items: Crit[] }

/** 8D-Bewertung nach den Bewertungskriterien der VDA-/TÜV-Schulung: Grundanforderung + „Exzellent“-Kriterien je Disziplin. */
export function scoreOf(steps: StepCrit[]) {
  const all = steps.flatMap((s) => s.items);
  const base = all.filter((c) => !c.excellent);
  const exc = all.filter((c) => c.excellent);
  const basePct = base.length ? base.filter((c) => c.ok).length / base.length : 0;
  const excPct = exc.length ? exc.filter((c) => c.ok).length / exc.length : 0;
  const pct = Math.round((basePct * 0.7 + excPct * 0.3) * 100);
  const label = pct >= 90 ? 'Exzellent' : pct >= 75 ? 'Sehr gut' : pct >= 50 ? 'Gut' : 'In Arbeit';
  return { pct, label, basePct, excPct };
}

export function Ring({ pct, size = 64, label }: { pct: number; size?: number; label?: string }) {
  const r = (size - 10) / 2, c = 2 * Math.PI * r;
  const col = pct >= 90 ? '#16a34a' : pct >= 60 ? 'var(--color-brand-600, #008291)' : pct >= 30 ? '#f59e0b' : '#ef4444';
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={`${pct} Prozent`}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e5e9ee" strokeWidth="7" /><circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth="7" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} style={{ stroke: col, transition: 'stroke-dashoffset .6s cubic-bezier(.2,.8,.2,1)' }} /></svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none"><span className="font-extrabold text-slate-900" style={{ fontSize: size / 3.4 }}>{pct}</span>{label && <span className="mt-0.5 text-[9px] font-semibold text-slate-500">{label}</span>}</div>
    </div>
  );
}

export function QualityCard({ steps }: { steps: StepCrit[] }) {
  const sc = scoreOf(steps);
  return (
    <div className="space-y-4" data-testid="quality">
      <div className="flex items-center gap-4">
        <Ring pct={sc.pct} size={84} />
        <div>
          <div className="flex items-center gap-2"><span className="text-lg font-extrabold text-slate-900">{sc.label}</span>{sc.label === 'Exzellent' && <LuSparkles className="text-amber-500" />}</div>
          <p className="text-xs text-slate-500">Grundanforderungen {Math.round(sc.basePct * 100)} % · Exzellenz-Kriterien {Math.round(sc.excPct * 100)} %</p>
          <p className="mt-1 text-xs text-slate-500">Die Bewertung ist ein Hinweis für das Team – freigegeben wird nach den Pflichtpunkten.</p>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {steps.map((s) => {
          const done = s.items.filter((i) => i.ok).length;
          return (
            <div key={s.k} className="rounded-2xl border border-slate-200 bg-white p-3">
              <div className="mb-1.5 flex items-center justify-between"><span className="text-xs font-extrabold text-slate-800"><span className="mr-1.5 rounded-md bg-brand-600 px-1.5 py-0.5 text-[10px] text-white">{s.k}</span>{s.title}</span><span className="text-[11px] font-bold text-slate-500">{done}/{s.items.length}</span></div>
              <ul className="space-y-1">
                {s.items.map((c) => (
                  <li key={c.text} className={cx('flex items-start gap-1.5 text-xs', c.ok ? 'text-emerald-700' : 'text-slate-500')}>
                    {c.ok ? <LuCheck className="mt-0.5 shrink-0" /> : <LuCircle className="mt-0.5 shrink-0 opacity-50" />}
                    <span>{c.text}{c.excellent && <span className="ml-1 rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-800">EXZELLENT</span>}</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}
