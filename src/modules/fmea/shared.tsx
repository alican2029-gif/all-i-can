import { useState, type ReactNode } from 'react';
import type { FmeaDoc, FmeaRow, FmeaType } from '../../types';
import { useStore } from '../../lib/store';
import { usePerm } from '../../lib/perm';
import { AP_CLASS, AP_LABEL, CATALOG, type AP } from '../../lib/fmeaLogic';
import { cx } from '../../lib/util';

export function useDocCtx(id: string) {
  const perm = usePerm();
  const doc = useStore((s) => s.fmeaDocs.find((d) => d.id === id));
  const rows = useStore((s) => s.fmea.filter((r) => r.docId === id));
  const locked = !doc || !perm.editFmea || doc.status === 'freigegeben' || (doc.status === 'in_pruefung' && !perm.approve);
  return { perm, doc: doc as FmeaDoc, rows: rows as FmeaRow[], locked };
}

export const APBadge = ({ ap, big, title }: { ap: AP | null; big?: boolean; title?: string }) =>
  ap ? <span data-ap={ap} title={title ?? `Aufgabenpriorität ${AP_LABEL[ap]}`} className={cx('inline-flex items-center justify-center rounded-lg font-extrabold', AP_CLASS[ap], big ? 'min-w-[44px] px-3 py-1.5 text-base' : 'min-w-[28px] px-2 py-0.5 text-xs')}>{ap}</span>
    : <span className="text-slate-500" aria-label="keine Angabe">–</span>;

export function Rating({ type, k, value, onChange, disabled, label, nullable }: { type: FmeaType; k: 'b' | 'a' | 'e'; value: number | null | undefined; onChange: (n: number | null) => void; disabled?: boolean; label: string; nullable?: boolean }) {
  const cat = CATALOG[type][k];
  const cur = cat.find((c) => c.n === value);
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-semibold text-slate-600">{label}</span>
      <select
        value={value ?? ''} disabled={disabled} aria-label={label} title={cur ? `${cur.n} – ${cur.label}: ${cur.text}` : ''} data-rating={k}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        className="w-full rounded-xl border border-slate-200 bg-white px-2 py-2 text-sm font-bold hover:border-slate-300 disabled:bg-slate-50"
      >
        {nullable && <option value="">–</option>}
        {cat.map((c) => <option key={c.n} value={c.n}>{c.n} · {c.label}</option>)}
      </select>
    </label>
  );
}

export function Chip({ on, onClick, disabled, children }: { on: boolean; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} disabled={disabled} onClick={onClick}
      className={cx('rounded-full border px-3 py-1.5 text-xs font-semibold transition active:scale-[.98] disabled:cursor-not-allowed', on ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50')}>
      {children}
    </button>
  );
}

export function Seg<T extends string>({ items, value, onChange }: { items: { v: T; label: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex rounded-full bg-slate-200/70 p-1" role="tablist">
      {items.map((i) => (
        <button key={i.v} type="button" role="tab" aria-selected={value === i.v} onClick={() => onChange(i.v)}
          className={cx('rounded-full px-3.5 py-1.5 text-xs font-semibold transition', value === i.v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900')}>{i.label}</button>
      ))}
    </div>
  );
}

export function Hint({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-block align-middle">
      <button type="button" onClick={() => setOpen(!open)} className="ml-1 h-5 w-5 rounded-full bg-brand-50 text-[11px] font-bold text-brand-700" aria-label="Hinweis">?</button>
      {open && <span className="absolute left-0 top-6 z-10 w-64 rounded-xl border border-slate-200 bg-white p-3 text-xs font-normal text-slate-700 shadow-pop">{children}</span>}
    </span>
  );
}
