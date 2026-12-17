// Gemeinsames, durchsuchbares Artikel-Auswahlfeld (Artikelstamm, Paket 2).
// Suche über Artikelnummer, Name, Variante, Zeichnung und Produktgruppe. Freitext bleibt erlaubt (Sonderteile, Übergangszeit)
// und wird gelb als „nicht im Artikelstamm“ markiert. Der Datensatz speichert den Text (Snapshot) plus den Verweis articleRef.
import { FIELD_SHORT } from '../lib/fieldLimits';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { LuBoxes, LuLink, LuLock, LuTriangleAlert } from 'react-icons/lu';
import type { ArticleRef } from '../types';
import { hitLabel, resolveArticle, searchArticles, type ArticleHit } from '../lib/articles';
import { useStore } from '../lib/store';
import { cx } from '../lib/util';

interface Props {
  label: string;
  /** gespeicherter Text (je nach Feld die Artikelnummer oder „Nr – Name“) */
  value: string;
  articleRef?: ArticleRef;
  /** Auswahl aus dem Stamm – der Aufrufer entscheidet, welche Felder er daraus befüllt */
  onPick: (hit: ArticleHit) => void;
  /** Freitext: beim Verlassen des Feldes (oder bei live=true bei jedem Tastendruck) */
  onText: (text: string) => void;
  live?: boolean;
  /** Was nach der Auswahl im Feld steht: nur die Artikelnummer oder „Nr – Name“ */
  show?: 'nr' | 'label';
  /** Auch Produkte mit Varianten wählbar (z. B. FMEA für die ganze Produktfamilie) */
  includeProducts?: boolean;
  required?: boolean; disabled?: boolean; error?: string | false | null; hint?: string; placeholder?: string; auto?: boolean;
  testId?: string;
}

export function ArticlePicker({ label, value, articleRef, onPick, onText, live, show = 'label', includeProducts, required, disabled, error, hint, placeholder, auto, testId = 'article-picker' }: Props) {
  const stamm = useStore((s) => s.products);
  useStore((s) => s.productVariants); useStore((s) => s.productGroups);
  const [t, setT] = useState(value);
  const [open, setOpen] = useState(false);
  const [idx, setIdx] = useState(0);
  const focused = useRef(false);
  const picked = useRef(false);
  const listId = useId();
  useEffect(() => { if (!focused.current) setT(value); }, [value]);
  const hits = useMemo(() => (open ? searchArticles(t, undefined, { includeProducts, limit: 8 }) : []), [open, t, includeProducts, stamm]); // eslint-disable-line react-hooks/exhaustive-deps
  const known = value.trim() ? resolveArticle(value, articleRef) : undefined;
  const free = !!value.trim() && !known && !focused.current;
  const hasStamm = (stamm?.length ?? 0) > 0;

  const pick = (h: ArticleHit) => {
    picked.current = true;
    setT(show === 'nr' && h.articleNo ? h.articleNo : hitLabel(h));
    setOpen(false);
    onPick(h);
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
          maxLength={FIELD_SHORT} role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list" autoComplete="off"
          value={t} disabled={disabled} placeholder={placeholder ?? (hasStamm ? 'Artikelnummer oder Name suchen …' : 'Artikel eintragen')}
          className={cx('w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-slate-900 transition placeholder:text-slate-500 disabled:bg-slate-50 disabled:text-slate-600',
            error ? 'border-red-400 bg-red-50/40' : free ? 'border-amber-400 bg-amber-50/60' : 'border-slate-200 hover:border-slate-300')}
          onFocus={() => { focused.current = true; picked.current = false; setOpen(true); setIdx(0); }}
          onChange={(e) => { setT(e.target.value); setOpen(true); setIdx(0); picked.current = false; if (live) onText(e.target.value); }}
          onKeyDown={(e) => {
            if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { setOpen(true); return; }
            if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(i + 1, Math.max(hits.length - 1, 0))); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)); }
            else if (e.key === 'Enter' && open && hits[idx]) { e.preventDefault(); pick(hits[idx]); }
            else if (e.key === 'Escape') setOpen(false);
          }}
          onBlur={() => { focused.current = false; setOpen(false); if (!picked.current && !live && t !== value) onText(t); }}
        />
      </label>
      {open && !disabled && hits.length > 0 && (
        <ul id={listId} role="listbox" className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg" data-testid={`${testId}-list`}>
          {hits.map((h, i) => (
            <li key={h.key} role="option" aria-selected={i === idx} data-article={h.articleNo}
              onMouseDown={(e) => { e.preventDefault(); pick(h); }} onMouseEnter={() => setIdx(i)}
              className={cx('cursor-pointer px-3 py-1.5 text-sm', i === idx ? 'bg-brand-50' : 'hover:bg-slate-50')}>
              <div className="flex items-baseline gap-2"><b className="font-mono text-xs text-slate-900">{h.articleNo || '(Produktfamilie)'}</b><span className="min-w-0 flex-1 truncate text-slate-800">{h.name}</span><span className="shrink-0 rounded bg-slate-100 px-1.5 text-[10px] font-bold text-slate-600">{h.groupCode}</span></div>
              {(h.drawingNo || h.kind === 'produkt' && includeProducts) && <div className="text-[11px] text-slate-500">{h.drawingNo ? `Zeichnung ${h.drawingNo}${h.drawingRev ? ` · Index ${h.drawingRev}` : ''}` : ''}</div>}
            </li>
          ))}
        </ul>
      )}
      {open && !disabled && hits.length === 0 && t.trim() && (
        <div className="absolute z-30 mt-1 w-full rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 shadow">Kein Artikel gefunden – der Text wird als Freitext übernommen (Sonderteil).</div>
      )}
      {error ? <span className="mt-1 flex items-center gap-1 text-[11px] font-medium text-red-600" role="alert"><LuTriangleAlert /> {error}</span>
        : free ? <span className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-amber-700" data-testid={`${testId}-free`}><LuTriangleAlert /> Nicht im Artikelstamm – Freitext (z. B. Sonderteil)</span>
        : known ? <span className="mt-1 flex items-center gap-1 text-[11px] text-slate-500" data-testid={`${testId}-known`}><LuBoxes className="text-brand-700" /> {known.groupCode} · {hitLabel(known)}{known.drawingNo ? ` · Zeichnung ${known.drawingNo}${known.drawingRev ? ` Index ${known.drawingRev}` : ''}` : ''}{known.active ? '' : ' · deaktiviert'}</span>
        : hint ? <span className="mt-1 block text-[11px] text-slate-500">{hint}</span> : null}
    </div>
  );
}
