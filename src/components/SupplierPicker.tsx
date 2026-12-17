// Gemeinsames, durchsuchbares Lieferanten-Auswahlfeld (Lieferantenstamm, AP 3a).
// Suche über Nummer, Name, frühere Namen/Aliase und Ort. Freitext bleibt erlaubt (neuer Lieferant, Übergangszeit) und wird
// gelb als „nicht im Lieferantenstamm“ markiert. Der Datensatz speichert den Namen (Snapshot) plus den Verweis supplierId.
import { FIELD_SHORT } from '../lib/fieldLimits';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { LuLink, LuLock, LuTriangleAlert, LuTruck } from 'react-icons/lu';
import type { Supplier } from '../types';
import { resolveSupplier, searchSuppliers, supplierIdForText, supplierLabel } from '../lib/suppliers';
import { useStore } from '../lib/store';
import { cx } from '../lib/util';

interface Props {
  label: string;
  /** gespeicherter Lieferanten-Text (Snapshot) */
  value: string;
  supplierId?: string;
  /** Auswahl oder Freitext: Name und Verweis (Verweis fehlt bei Freitext, der keinem aktiven Lieferanten entspricht) */
  onChange: (name: string, supplierId: string | undefined) => void;
  /** Freitext bei jedem Tastendruck melden (sonst beim Verlassen des Feldes) */
  live?: boolean;
  required?: boolean; disabled?: boolean; error?: string | false | null; hint?: string; placeholder?: string; auto?: boolean;
  testId?: string;
}

export function SupplierPicker({ label, value, supplierId, onChange, live, required, disabled, error, hint, placeholder, auto, testId = 'supplier-picker' }: Props) {
  const stamm = useStore((s) => s.suppliers);
  const [t, setT] = useState(value);
  const [open, setOpen] = useState(false);
  const [idx, setIdx] = useState(0);
  const focused = useRef(false);
  const picked = useRef(false);
  const listId = useId();
  useEffect(() => { if (!focused.current) setT(value); }, [value]);
  const hits = useMemo(() => (open ? searchSuppliers(t, undefined, 8) : []), [open, t, stamm]); // eslint-disable-line react-hooks/exhaustive-deps
  const known = value.trim() || supplierId ? resolveSupplier(value, supplierId) : undefined;
  const free = !!value.trim() && !known && !focused.current;
  const hasStamm = (stamm?.filter((x) => x.active).length ?? 0) > 0;
  const text = (v: string) => onChange(v.trim(), supplierIdForText(v));

  const pick = (x: Supplier) => {
    picked.current = true;
    setT(x.name); setOpen(false);
    onChange(x.name, x.id);
  };
  return (
    <div className="relative" data-testid={testId}>
      <label className="block">
        <span className="mb-1 flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-700">
          {label}
          {required && <span className="text-red-600" title="Pflichtfeld">*</span>}
          {auto && <span className="inline-flex items-center gap-1 rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold text-brand-700"><LuLink /> automatisch übernommen</span>}
          {disabled && auto && <LuLock className="text-slate-500" />}
        </span>
        <input
          maxLength={FIELD_SHORT} role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list" autoComplete="off" data-testid={`${testId}-input`}
          value={t} disabled={disabled} placeholder={placeholder ?? (hasStamm ? 'Lieferant suchen (Nr., Name, früherer Name) …' : 'Lieferant eintragen')}
          className={cx('w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-slate-900 transition placeholder:text-slate-500 disabled:bg-slate-50 disabled:text-slate-600',
            error ? 'border-red-400 bg-red-50/40' : free ? 'border-amber-400 bg-amber-50/60' : 'border-slate-200 hover:border-slate-300')}
          onFocus={() => { focused.current = true; picked.current = false; setOpen(true); setIdx(0); }}
          onChange={(e) => { setT(e.target.value); setOpen(true); setIdx(0); picked.current = false; if (live) text(e.target.value); }}
          onKeyDown={(e) => {
            if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { setOpen(true); return; }
            if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(i + 1, Math.max(hits.length - 1, 0))); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)); }
            else if (e.key === 'Enter' && open && hits[idx]) { e.preventDefault(); pick(hits[idx]); }
            else if (e.key === 'Escape') setOpen(false);
          }}
          onBlur={() => { focused.current = false; setOpen(false); if (!picked.current && !live && t !== value) text(t); }}
        />
      </label>
      {open && !disabled && hits.length > 0 && (
        <ul id={listId} role="listbox" className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg" data-testid={`${testId}-list`}>
          {hits.map((h, i) => (
            <li key={h.id} role="option" aria-selected={i === idx} data-supplier={h.id}
              onMouseDown={(e) => { e.preventDefault(); pick(h); }} onMouseEnter={() => setIdx(i)}
              className={cx('cursor-pointer px-3 py-1.5 text-sm', i === idx ? 'bg-brand-50' : 'hover:bg-slate-50')}>
              <div className="flex items-baseline gap-2"><b className="font-mono text-xs text-slate-900">{h.nr || '–'}</b><span className="min-w-0 flex-1 truncate text-slate-800">{h.name}</span>{h.city && <span className="shrink-0 text-[11px] text-slate-500">{h.city}</span>}</div>
              {h.aliases.length > 0 && <div className="truncate text-[11px] text-slate-500">auch: {h.aliases.join(', ')}</div>}
            </li>
          ))}
        </ul>
      )}
      {open && !disabled && hits.length === 0 && t.trim() && (
        <div className="absolute z-30 mt-1 w-full rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 shadow">Kein Lieferant gefunden – der Text wird als Freitext übernommen.</div>
      )}
      {error ? <span className="mt-1 flex items-center gap-1 text-[11px] font-medium text-red-600" role="alert"><LuTriangleAlert /> {error}</span>
        : free ? <span className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-amber-700" data-testid={`${testId}-free`}><LuTriangleAlert /> Nicht im Lieferantenstamm – Freitext (Zuordnung später im Werkzeug „Lieferanten“)</span>
        : known ? <span className="mt-1 flex items-center gap-1 text-[11px] text-slate-500" data-testid={`${testId}-known`}><LuTruck className="text-brand-700" /> {supplierLabel(known)}{known.city ? ` · ${known.city}` : ''}{known.active ? '' : ' · deaktiviert'}{known.name !== value.trim() && value.trim() ? ` · eingetragen als „${value.trim()}“` : ''}</span>
        : hint ? <span className="mt-1 block text-[11px] text-slate-500">{hint}</span> : null}
    </div>
  );
}
