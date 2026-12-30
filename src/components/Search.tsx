import { useEffect, useMemo, useRef, useState } from 'react';
import { LuSearch, LuX } from 'react-icons/lu';
import { useStore } from '../lib/store';
import { go } from '../lib/router';
import { cx } from '../lib/util';
import { flatHits, search, toolItems, TOOL_KIND, type Hit, type ToolEntry } from '../lib/searchIndex';
import { searchItems } from '../lib/searchSources';

/** Globale Suche (AP 5a) über alle Werkzeuge und Datensätze, die die Rolle sehen darf – Strg/⌘ + K.
 *  Treffer gruppiert nach Art, Werkzeuge zuerst; Umlaute, ß und Satzzeichen in Nummern sind egal, mehrere Wörter müssen alle vorkommen. */
export function GlobalSearch({ tools = [], compact = false, side = false, focusSignal = 0, onPicked }: { tools?: ToolEntry[]; compact?: boolean; side?: boolean; focusSignal?: number; onPicked?: () => void }) {
  const s = useStore((x) => x);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (compact || side) return;   // in der Glas-Sidebar übernimmt sie selbst Strg/⌘ + K (klappt erst auf)
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); ref.current?.focus(); ref.current?.select(); setOpen(true); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [compact, side]);
  useEffect(() => { if (focusSignal > 0) { ref.current?.focus(); ref.current?.select(); setOpen(true); } }, [focusSignal]);
  // Datenbestand nur neu aufbauen, wenn sich der Store ändert – nicht bei jedem Tastendruck
  const items = useMemo(() => [...toolItems(tools), ...searchItems(s)], [s, tools]);
  const groups = useMemo(() => search(items, q, { perGroup: 5, expanded }), [items, q, expanded]);
  const flat = flatHits(groups);
  const pick = (h?: Hit) => { if (!h) return; go(h.to); setQ(''); setOpen(false); setExpanded(null); ref.current?.blur(); onPicked?.(); };
  const reset = () => { setQ(''); setSel(0); setExpanded(null); ref.current?.focus(); };
  const kbdHint = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘K' : 'Strg K';
  let idx = -1;
  return (
    <div className={cx('relative min-w-0 flex-1', !side && 'md:max-w-xl')} data-testid="global-search">
      <LuSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden />
      <input ref={ref} value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); setSel(0); setExpanded(null); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setSel(Math.min(sel + 1, flat.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(Math.max(sel - 1, 0)); }
          else if (e.key === 'Enter') pick(flat[sel]);
          else if (e.key === 'Escape') { setOpen(false); ref.current?.blur(); }
        }}
        role="combobox" aria-expanded={open && q.trim().length >= 2} aria-controls="global-search-list" aria-label="Suche über alle Werkzeuge"
        placeholder="Suchen: Nummer, Artikel, Lieferant, Werkzeug …" className="w-full rounded-full border border-slate-200 bg-white/90 py-1.5 pl-9 min-h-12 xl:min-h-0 pr-14 text-sm shadow-sm placeholder:text-slate-500 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/60" data-testid="global-search-input" />
      {q ? <button type="button" onMouseDown={(e) => { e.preventDefault(); reset(); }} aria-label="Suche leeren" className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"><LuX aria-hidden /></button>
        : !compact && <kbd className={cx('pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded border border-slate-200 px-1.5 text-[10px] text-slate-500', !side && 'hidden lg:block')}>{side ? kbdHint : '⌘K'}</kbd>}
      {open && q.trim().length >= 2 && (
        <div id="global-search-list" className={cx('z-50 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl', side ? 'fixed left-[19.5rem] top-3 max-h-[calc(100vh-1.5rem)] w-[min(34rem,calc(100vw-21rem))]' : 'absolute left-0 right-0 top-full mt-1.5 max-h-[70vh]')} role="listbox" aria-label="Suchtreffer">
          {groups.length === 0 ? (
            <div className="px-3 py-2 text-sm text-slate-500"><p>Keine Treffer für „{q.trim()}“.</p><p className="mt-1 text-xs">Tipp: Teile einer Nummer reichen („2026-004“), Umlaute dürfen fehlen („pruef“), mehrere Wörter grenzen ein.</p></div>
          ) : groups.map((g) => (
            <div key={g.kind} role="group" aria-label={g.kind} className="pb-1" data-testid={`search-group-${g.kind}`}>
              <div className="flex items-center justify-between px-3 pb-0.5 pt-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                <span>{g.kind === TOOL_KIND ? 'Werkzeuge' : g.kind} <span className="font-semibold normal-case tracking-normal">({g.total})</span></span>
                {g.total > g.hits.length && <button type="button" onMouseDown={(e) => { e.preventDefault(); setExpanded(g.kind); setSel(0); }} className="rounded px-1.5 py-0.5 text-[11px] font-semibold normal-case tracking-normal text-brand-700 hover:bg-brand-50" data-testid={`search-more-${g.kind}`}>alle {g.total} anzeigen</button>}
              </div>
              {g.hits.map((h) => { idx += 1; const i = idx; return (
                <button key={h.kind + h.to + h.title} type="button" role="option" aria-selected={i === sel} onMouseDown={(e) => { e.preventDefault(); pick(h); }} onMouseEnter={() => setSel(i)} className={cx('flex w-full items-start gap-2 rounded-xl px-3 py-2 text-left', i === sel ? 'bg-brand-50' : '')}>
                  <span className={cx('mt-0.5 w-24 shrink-0 truncate rounded px-1.5 py-0.5 text-center text-[10px] font-bold uppercase', h.kind === TOOL_KIND ? 'bg-brand-100 text-brand-800' : 'bg-slate-100 text-slate-600')}>{h.kind}</span>
                  <span className="min-w-0"><span className="block truncate text-sm font-semibold text-slate-900">{h.title}</span><span className="block truncate text-xs text-slate-500">{h.sub}</span></span>
                </button>
              ); })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
