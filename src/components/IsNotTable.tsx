import { ISNOT_ROWS, type IsNotKey, type IsNotRow, type Report8D } from '../types';
import { TextField } from './ui';

/** IST / IST-NICHT-Analyse (WAS, WO, WANN, WIEVIEL) mit Unterschieden und Änderungen – aus der VDA-8D-Methodik. */
export function IsNotTable({ value, locked, onChange }: { value: Report8D['isNot']; locked: boolean; onChange: (v: Report8D['isNot']) => void }) {
  const set = (k: IsNotKey, f: keyof IsNotRow, v: string) => onChange({ ...value, [k]: { ...value[k], [f]: v } });
  return (
    <div className="space-y-3" data-testid="isnot">
      {ISNOT_ROWS.map((r) => (
        <div key={r.key} className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3">
          <div className="mb-2 flex items-baseline gap-2"><span className="rounded-full bg-brand-600 px-2.5 py-0.5 text-[11px] font-extrabold tracking-wide text-white">{r.label}</span><span className="text-xs text-slate-500">{r.q}</span></div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <TextField label="IST" multiline rows={3} disabled={locked} value={value[r.key].is} onCommit={(v) => set(r.key, 'is', v)} placeholder={r.isHint} />
            <TextField label="IST NICHT" multiline rows={3} disabled={locked} value={value[r.key].not} onCommit={(v) => set(r.key, 'not', v)} placeholder={r.notHint} />
            <TextField label="Unterschied" multiline rows={3} disabled={locked} value={value[r.key].diff} onCommit={(v) => set(r.key, 'diff', v)} placeholder="Worin besteht der Unterschied?" />
            <TextField label="Änderung (mit Datum)" multiline rows={3} disabled={locked} value={value[r.key].change} onCommit={(v) => set(r.key, 'change', v)} placeholder="Was wurde geändert?" />
          </div>
        </div>
      ))}
    </div>
  );
}
