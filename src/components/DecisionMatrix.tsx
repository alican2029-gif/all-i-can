import { LuTrophy } from 'react-icons/lu';
import type { DecisionMatrix as DM } from '../types';
import { cx } from '../lib/util';
import { TextField } from './ui';

const total = (d: DM, i: number) => d.soll.reduce((a, r) => a + r.weight * (r.scores[i] || 0), 0);
const passes = (d: DM, i: number) => d.must.filter((m) => m.text.trim()).every((m) => m.ok[i] === true);

/** Entscheidungsmatrix: MUSS-Kriterien (+/–) und gewichtete SOLL-Kriterien (0–10) für drei Varianten. */
export function DecisionMatrix({ value, locked, onChange }: { value: DM; locked: boolean; onChange: (v: DM) => void }) {
  const totals = [0, 1, 2].map((i) => ({ i, t: total(value, i), ok: passes(value, i) }));
  const max = Math.max(...totals.map((x) => x.t), 0);
  const winner = max > 0 ? totals.filter((x) => x.ok && x.t === max)[0]?.i ?? -1 : -1;
  const setVar = (i: number, v: string) => onChange({ ...value, variants: value.variants.map((x, k) => (k === i ? v : x)) as DM['variants'] });
  const setMust = (r: number, patch: Partial<DM['must'][number]>) => onChange({ ...value, must: value.must.map((m, k) => (k === r ? { ...m, ...patch } : m)) });
  const setSoll = (r: number, patch: Partial<DM['soll'][number]>) => onChange({ ...value, soll: value.soll.map((m, k) => (k === r ? { ...m, ...patch } : m)) });
  const num = (v: string, min: number, max2: number) => Math.min(max2, Math.max(min, Number(v) || 0));

  return (
    <div className="space-y-3" data-testid="decision">
      <TextField label="Entscheidungsziel" disabled={locked} value={value.goal} onCommit={(v) => onChange({ ...value, goal: v })} placeholder="Kurzbeschreibung, z. B. Maßnahme gegen Kratzer am Ablagetisch" />
      <div className="overflow-x-auto rounded-2xl border border-slate-200">
        <table className="w-full min-w-[640px] border-collapse text-sm">
          <thead>
            <tr className="bg-slate-50 text-left text-xs text-slate-500">
              <th className="px-3 py-2 font-semibold">Kriterium</th>
              <th className="w-20 px-2 py-2 text-center font-semibold">Gewicht 1–10</th>
              {[0, 1, 2].map((i) => (
                <th key={i} className="px-2 py-2">
                  <input value={value.variants[i]} disabled={locked} onChange={(e) => setVar(i, e.target.value)} aria-label={`Variante ${i + 1}`} className="w-full rounded-lg border border-transparent bg-transparent px-2 py-1 text-center text-xs font-bold text-slate-800 hover:border-slate-300 focus:border-brand-500 focus:bg-white" />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr><td colSpan={5} className="bg-brand-50/60 px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-wide text-brand-800">MUSS-Kriterien (erfüllt ja / nein)</td></tr>
            {value.must.map((m, r) => (
              <tr key={r} className="border-t border-slate-100">
                <td className="px-3 py-1.5" colSpan={2}><input value={m.text} disabled={locked} onChange={(e) => setMust(r, { text: e.target.value })} placeholder={`MUSS-Kriterium ${r + 1}`} aria-label={`MUSS-Kriterium ${r + 1}`} className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm" /></td>
                {[0, 1, 2].map((i) => (
                  <td key={i} className="px-2 py-1.5 text-center">
                    <button type="button" disabled={locked} onClick={() => { const ok = [...m.ok] as typeof m.ok; ok[i] = ok[i] === true ? false : ok[i] === false ? null : true; setMust(r, { ok }); }}
                      className={cx('h-8 w-12 rounded-full text-sm font-extrabold transition', m.ok[i] === true ? 'bg-emerald-700 text-white' : m.ok[i] === false ? 'bg-red-600 text-white' : 'bg-slate-100 text-slate-500')} aria-label={`MUSS ${r + 1}, ${value.variants[i]}`}>{m.ok[i] === true ? '+' : m.ok[i] === false ? '–' : '·'}</button>
                  </td>
                ))}
              </tr>
            ))}
            <tr><td colSpan={5} className="bg-brand-50/60 px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-wide text-brand-800">SOLL-Kriterien (Erfüllungsgrad 0–10, Punkte = Gewicht × Grad)</td></tr>
            {value.soll.map((m, r) => (
              <tr key={r} className="border-t border-slate-100">
                <td className="px-3 py-1.5"><input value={m.text} disabled={locked} onChange={(e) => setSoll(r, { text: e.target.value })} placeholder={`SOLL-Kriterium ${r + 1}`} aria-label={`SOLL-Kriterium ${r + 1}`} className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm" /></td>
                <td className="px-2 py-1.5"><input type="number" min={1} max={10} value={m.weight} disabled={locked} onChange={(e) => setSoll(r, { weight: num(e.target.value, 1, 10) })} className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-center text-sm" aria-label="Gewichtung" /></td>
                {[0, 1, 2].map((i) => (
                  <td key={i} className="px-2 py-1.5 text-center">
                    <input type="number" min={0} max={10} value={m.scores[i]} disabled={locked} onChange={(e) => { const sc = [...m.scores] as typeof m.scores; sc[i] = num(e.target.value, 0, 10); setSoll(r, { scores: sc }); }} className="w-16 rounded-lg border border-slate-200 px-2 py-1.5 text-center text-sm" aria-label={`Erfüllungsgrad ${value.variants[i]}`} />
                    <div className="mt-0.5 text-[10px] text-slate-500">{m.weight * (m.scores[i] || 0)} P.</div>
                  </td>
                ))}
              </tr>
            ))}
            <tr className="border-t-2 border-slate-200 bg-slate-50">
              <td className="px-3 py-2 text-xs font-extrabold uppercase text-slate-600" colSpan={2}>Gesamtpunkte</td>
              {totals.map((x) => (
                <td key={x.i} className="px-2 py-2 text-center">
                  <div className={cx('inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-extrabold', winner === x.i ? 'bg-emerald-700 text-white' : !x.ok ? 'bg-red-50 text-red-700' : 'bg-white text-slate-800 ring-1 ring-slate-200')}>
                    {winner === x.i && <LuTrophy />}{x.t}
                  </div>
                  {!x.ok && <div className="mt-0.5 text-[10px] font-semibold text-red-600">MUSS nicht erfüllt</div>}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">{winner >= 0 ? <>Empfehlung: <b className="text-emerald-700">{value.variants[winner]}</b> – höchste Punktzahl bei erfüllten MUSS-Kriterien.</> : 'Varianten ausschließen, die ein MUSS-Kriterium nicht erfüllen (–); unter den übrigen gewinnt die höchste Punktzahl.'}</p>
    </div>
  );
}
