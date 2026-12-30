import { fieldLimit, showCounter } from '../lib/fieldLimits';
import { useEffect, useId, useRef, useState, type ReactNode, type ButtonHTMLAttributes } from 'react';
import { LuCheck, LuChevronDown, LuEllipsis, LuLink, LuLock, LuX, LuTriangleAlert, LuInfo } from 'react-icons/lu';
import type { Status } from '../types';
import { createPortal } from 'react-dom';
import { cx } from '../lib/util';
import { Link } from '../lib/router';
import { onToast, type ToastMsg } from '../lib/toast';
import { GLOSSARY, STATUS_GLOSSARY, type GlossaryKey } from '../lib/glossary';

// ---- Ampel -----------------------------------------------------------------------------
const AMPEL: Record<Status, { dot: string; bg: string; text: string; label: string }> = {
  offen: { dot: 'bg-red-500', bg: 'bg-red-50 border-red-200', text: 'text-red-800', label: 'Offen' },
  in_arbeit: { dot: 'bg-amber-400', bg: 'bg-amber-50 border-amber-200', text: 'text-amber-900', label: 'In Arbeit' },
  in_pruefung: { dot: 'bg-amber-400', bg: 'bg-amber-50 border-amber-200', text: 'text-amber-900', label: 'In Prüfung' },
  freigegeben: { dot: 'bg-emerald-500', bg: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-800', label: 'Freigegeben' },
};

export function Ampel({ status, label, big }: { status: Status; label?: string; big?: boolean }) {
  const a = AMPEL[status];
  return (
    <span data-ampel={status} title={STATUS_GLOSSARY[label ?? a.label]} className={cx('inline-flex items-center gap-2 rounded-full border font-semibold', a.bg, a.text, big ? 'px-3.5 py-1.5 text-sm' : 'px-2.5 py-0.5 text-xs')}>
      <span className={cx('rounded-full', a.dot, big ? 'h-3.5 w-3.5' : 'h-2.5 w-2.5')} />
      {label ?? a.label}
    </span>
  );
}

// ---- Buttons ---------------------------------------------------------------------------
// Zentrale Quelle für Schaltflächen. Varianten: primary (Hauptaktion: Fast-Schwarz, weiße Schrift – höchstens eine je Ansicht),
// secondary (umrandet), ghost (nur Text), danger (rote Schrift, nur Rand), plus die Sonderfälle warn und soft.
// Größen: md (Standard, ≥ 48 px unter 1280 px bzw. bei Touch, ab 1280 px kompakt 40 px), sm (≥ 44 px bzw. 32 px), lg (56 px, z. B. Anmelden).
// Die Mindesthöhe kommt über data-btn aus app/globals.css (kein !important); die alten Varianten success/ghost-outlined bleiben als Alias:
// „success“ ist jetzt ebenfalls Hauptaktion (Ink), das frühere umrandete „ghost“ heißt seit Stufe B1 „secondary“.
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'warn' | 'soft' | 'success';
type Size = 'sm' | 'md' | 'lg';
const INK = 'bg-brand-600 text-white hover:bg-brand-700 disabled:bg-slate-300 disabled:text-slate-600';
const VAR: Record<Variant, string> = {
  primary: INK,
  success: INK,
  secondary: 'bg-white text-slate-900 ring-1 ring-slate-300 hover:bg-slate-50 disabled:text-slate-500 disabled:ring-slate-200',
  ghost: 'bg-transparent text-slate-800 hover:bg-black/[0.05] disabled:text-slate-500',
  danger: 'bg-white text-red-700 ring-1 ring-red-300 hover:bg-red-50 disabled:text-slate-500 disabled:ring-slate-200',
  warn: 'bg-amber-500 text-amber-950 hover:bg-amber-600 disabled:bg-slate-300',
  soft: 'bg-slate-100 text-slate-900 hover:bg-slate-200 disabled:text-slate-500',
};
const SIZE: Record<Size, string> = {
  sm: 'px-3 text-xs xl:min-h-8',
  md: 'px-4 text-sm xl:min-h-10',
  lg: 'px-5 text-[15px] min-h-14',
};

export function Btn({ variant = 'primary', size, icon, small, className, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; icon?: ReactNode; small?: boolean }) {
  const sz: Size = size ?? (small ? 'sm' : 'md');
  return (
    <button
      type="button"
      data-btn={sz}
      {...p}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-md font-semibold transition disabled:cursor-not-allowed',
        SIZE[sz], VAR[variant], className,
      )}
    >
      {icon}
      {children}
    </button>
  );
}

/** Link im Aussehen einer Btn (gleiche Varianten/Größen und Mindesthöhen über data-btn, siehe app/globals.css) – für Navigation statt Aktion */
export function LinkBtn({ to, variant = 'secondary', size, small, icon, className, children, ...p }: { to: string; variant?: Variant; size?: Size; small?: boolean; icon?: ReactNode; className?: string; children: ReactNode; title?: string; [data: `data-${string}`]: string | undefined }) {
  const sz: Size = size ?? (small ? 'sm' : 'md');
  return (
    <Link to={to} data-btn={sz} {...p} className={cx('inline-flex items-center justify-center gap-2 rounded-md font-semibold transition', SIZE[sz], VAR[variant], className)}>
      {icon}
      {children}
    </Link>
  );
}

// ---- Card ------------------------------------------------------------------------------
export function Card({ title, icon, right, children, className, id, tone }: { title?: ReactNode; icon?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; id?: string; tone?: 'plain' | 'ai' }) {
  return (
    <section id={id} className={cx('avoid-break scroll-mt-28 rounded-xl border bg-white shadow-card', tone === 'ai' ? 'border-amber-200' : 'border-black/[0.04]', className)}>
      {(title || right) && (
        <header className="flex items-center justify-between gap-3 px-5 pb-1 pt-4">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-slate-900"><span className="text-brand-700">{icon}</span>{title}</h2>
          {right}
        </header>
      )}
      <div className="px-5 pb-5 pt-3">{children}</div>
    </section>
  );
}

/** Einklappbare Karte mit Kurzstatus im Kopf (Stufe B2a). Der Inhalt bleibt immer eingehängt (Entwürfe, Deep-Links, Tests),
 *  geschlossen ist er nur ausgeblendet – im Druck erscheint er immer. Öffnet sich von selbst, wenn `autoOpen` wahr wird; schließt nie von selbst. */
export function FoldCard({ title, icon, summary, preview, tone = 'neutral', autoOpen, applicable = true, children, className, id, testId }: { title: ReactNode; icon?: ReactNode; summary?: ReactNode; /** Kurzfassung unter dem Kopf, nur solange die Karte zu ist */ preview?: ReactNode; tone?: 'neutral' | 'warn' | 'ok'; autoOpen: boolean; applicable?: boolean; children: ReactNode; className?: string; id?: string; testId?: string }) {
  const [open, setOpen] = useState(autoOpen);
  useEffect(() => { if (autoOpen) setOpen(true); }, [autoOpen]);
  const bodyId = useId();
  const chipCls = tone === 'warn' ? 'bg-amber-100 text-amber-900' : tone === 'ok' ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-700';
  const head = (
    <>
      <span className="flex min-w-0 items-center gap-2 text-[15px] font-semibold tracking-tight text-slate-900"><span className="text-brand-700">{icon}</span><span className="min-w-0 [overflow-wrap:anywhere]">{title}</span></span>
      <span className="flex shrink-0 items-center gap-2">
        {summary && <span className={cx('rounded-full px-2.5 py-1 text-xs font-semibold', chipCls)} data-testid={testId ? `${testId}-summary` : undefined}>{summary}</span>}
        {applicable && <LuChevronDown aria-hidden className={cx('text-slate-600 transition no-print', open && 'rotate-180')} />}
      </span>
    </>
  );
  return (
    <section id={id} data-testid={testId} className={cx('avoid-break scroll-mt-28 rounded-xl border border-black/[0.04] bg-white shadow-card', className)}>
      <h2 className="m-0">
        {applicable ? (
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={bodyId} className="flex min-h-12 w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl px-5 py-2.5 text-left">{head}</button>
        ) : (
          <div className="flex min-h-12 w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 px-5 py-2.5 opacity-80">{head}</div>
        )}
      </h2>
      {applicable && !open && preview && <div className="border-t border-black/[0.04] px-5 py-3 print:hidden" data-testid={testId ? `${testId}-preview` : undefined}>{preview}</div>}
      {applicable && <div id={bodyId} className={cx('border-t border-black/[0.04] px-5 pb-5 pt-3', !open && 'hidden print:block')}>{children}</div>}
    </section>
  );
}

// ---- „?“-Hinweis: Fachbegriff in einem Satz (Texte in src/lib/glossary.ts) ------------------------------
export function Hint({ term, className }: { term: GlossaryKey; className?: string }) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const ref = useRef<HTMLButtonElement>(null);
  const g = GLOSSARY[term];
  useEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', key); window.addEventListener('scroll', close, true);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', key); window.removeEventListener('scroll', close, true); };
  }, [pos]);
  const toggle = (e: { preventDefault: () => void; stopPropagation: () => void }) => {
    e.preventDefault(); e.stopPropagation();
    if (pos) { setPos(null); return; }
    const r = ref.current!.getBoundingClientRect();
    const w = Math.min(288, window.innerWidth - 16);
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), top: r.bottom + 6 });
  };
  return (
    <>
      <button ref={ref} type="button" onClick={toggle} onMouseDown={(e) => e.stopPropagation()} aria-expanded={!!pos} aria-label={`Erklärung: ${g.term}`} title={g.term + ': ' + g.text} data-hint={term}
        className={cx('tap-off relative inline-flex h-6 w-6 shrink-0 before:absolute before:-inset-[13px] before:content-[\'\'] sm:before:hidden items-center justify-center rounded-full border border-slate-300 bg-white text-xs font-bold leading-none text-slate-600 hover:border-brand-400 hover:text-brand-700', className)}>?</button>
      {pos && createPortal(
        <span role="tooltip" style={{ position: 'fixed', left: pos.left, top: pos.top, width: Math.min(288, window.innerWidth - 16) }} onMouseDown={(e) => e.stopPropagation()}
          className="z-50 block rounded-xl border border-slate-200 bg-white p-3 text-left text-xs font-normal normal-case leading-snug tracking-normal text-slate-700 shadow-xl">
          <b className="block text-slate-900">{g.term}</b>{g.text}
        </span>, document.body)}
    </>
  );
}

// ---- Felder ----------------------------------------------------------------------------
const FIELD = 'w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-slate-900 transition placeholder:text-slate-500 disabled:bg-slate-50 disabled:text-slate-600';
const fieldCls = (err?: string | false | null) => cx(FIELD, err ? 'border-red-400 bg-red-50/40' : 'border-slate-200 hover:border-slate-300');

function FieldShell({ label, required, error, hint, auto, children, lock, help }: { label: string; help?: GlossaryKey; required?: boolean; error?: string | false | null; hint?: string; auto?: boolean; children: ReactNode; lock?: boolean }) {
  return (
    <label className="block">
      <span className="mb-1 flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-700">
        <span>{label}{required && <span className="text-red-600" title="Pflichtfeld"> *</span>}</span>
        {help && <Hint term={help} />}
        {auto && <span className="inline-flex items-center gap-1 rounded bg-brand-50 px-1.5 py-0.5 text-xs font-semibold text-brand-700"><LuLink /> automatisch übernommen</span>}
        {lock && auto && <LuLock className="text-slate-500" />}
      </span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
      {error && <span className="mt-1 flex items-center gap-1 text-xs font-medium text-red-600" role="alert"><LuTriangleAlert /> {error}</span>}
    </label>
  );
}

interface TF {
  label: string; value: string; onChange?: (v: string) => void; onCommit?: (v: string) => void;
  required?: boolean; error?: string | false | null; hint?: string; help?: GlossaryKey; disabled?: boolean; multiline?: boolean; rows?: number;
  placeholder?: string; type?: string; list?: string; auto?: boolean; name?: string; min?: string; max?: string;
  /** Zeichengrenze; Standard: Kurztext 200, mehrzeilig 4000, Zahl/Datum keine */
  maxLength?: number;
}

/** Textfeld: onChange live, onCommit beim Verlassen des Feldes (nur bei echter Änderung → saubere Audit-Einträge) */
export function TextField({ label, value, onChange, onCommit, required, error, hint, help, disabled, multiline, rows = 3, placeholder, type = 'text', list, auto, name, min, max, maxLength }: TF) {
  const [v, setV] = useState(value);
  const focused = useRef(false);
  const limit = maxLength ?? fieldLimit({ multiline, type });
  useEffect(() => { if (!focused.current) setV(value); }, [value]);
  const common = {
    value: v, disabled, placeholder, name,
    maxLength: limit,
    className: fieldCls(error),
    onFocus: () => { focused.current = true; },
    onChange: (e: { target: { value: string } }) => { setV(e.target.value); onChange?.(e.target.value); },
    onBlur: () => { focused.current = false; if (v !== value) onCommit?.(v); },
  };
  return (
    <FieldShell label={label} required={required} error={error} hint={hint} help={help} auto={auto} lock={disabled}>
      {multiline ? <textarea {...common} rows={rows} /> : <input {...common} type={type} list={list} min={min} max={max} />}
      {showCounter(v.length, limit) && <span className="mt-1 block text-right text-xs text-slate-500" aria-live="polite">{v.length} / {limit} Zeichen</span>}
    </FieldShell>
  );
}

export function SelectField({ label, value, options, onChange, onCommit, required, error, disabled, placeholder = '– bitte wählen –', hint, auto }: {
  label: string; value: string; options: readonly (string | { value: string; label: string })[]; onChange?: (v: string) => void; onCommit?: (v: string) => void;
  required?: boolean; error?: string | false | null; disabled?: boolean; placeholder?: string; hint?: string; auto?: boolean;
}) {
  return (
    <FieldShell label={label} required={required} error={error} hint={hint} auto={auto} lock={disabled}>
      <select
        className={fieldCls(error)} value={value} disabled={disabled}
        onChange={(e) => { onChange?.(e.target.value); onCommit?.(e.target.value); }}
      >
        <option value="">{placeholder}</option>
        {options.map((o) => {
          const x = typeof o === 'string' ? { value: o, label: o } : o;
          return <option key={x.value} value={x.value}>{x.label}</option>;
        })}
      </select>
    </FieldShell>
  );
}

export function YesNo({ label, value, onChange, disabled, error, required, big }: { label: string; value: boolean | null; onChange: (v: boolean) => void; disabled?: boolean; error?: string | false | null; required?: boolean; big?: boolean }) {
  return (
    <div>
      <span className="mb-1 flex items-center gap-2 text-xs font-semibold text-slate-700">{label}{required && <span className="text-red-600">*</span>}{disabled && <LuLock className="text-slate-500" />}</span>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={label}>
        {[true, false].map((opt) => {
          const on = value === opt;
          return (
            <button
              key={String(opt)} type="button" role="radio" aria-checked={on} disabled={disabled} onClick={() => onChange(opt)}
              className={cx('rounded-2xl border px-3 py-2 font-bold transition active:scale-[.98] disabled:cursor-not-allowed', big ? 'min-h-[60px] text-base' : 'min-h-[46px] text-sm',
                on ? (opt ? 'border-red-500 bg-red-600 text-white' : 'border-emerald-500 bg-emerald-700 text-white') : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
                !on && error && 'border-red-400')}
            >
              {opt ? 'Ja – sperren' : 'Nein'}
            </button>
          );
        })}
      </div>
      {error && <span className="mt-1 flex items-center gap-1 text-xs font-medium text-red-600" role="alert"><LuTriangleAlert /> {error}</span>}
    </div>
  );
}

// ---- Hinweise --------------------------------------------------------------------------
export function LockBanner({ children }: { children: ReactNode }) {
  return (
    <div className="no-print flex items-start gap-2 rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs text-slate-700" role="status">
      <LuLock className="mt-0.5 shrink-0" /> <div>{children}</div>
    </div>
  );
}

export function Notice({ kind = 'info', children }: { kind?: 'info' | 'warn' | 'err' | 'ok'; children: ReactNode }) {
  const c = { info: 'border-brand-200 bg-brand-50 text-brand-900', warn: 'border-amber-300 bg-amber-50 text-amber-900', err: 'border-red-300 bg-red-50 text-red-800', ok: 'border-emerald-300 bg-emerald-50 text-emerald-900' }[kind];
  return <div className={cx('flex items-start gap-2 rounded-2xl border px-3.5 py-2.5 text-xs', c)}>{kind === 'info' ? <LuInfo className="mt-0.5 shrink-0" /> : kind === 'ok' ? <LuCheck className="mt-0.5 shrink-0" /> : <LuTriangleAlert className="mt-0.5 shrink-0" />}<div>{children}</div></div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-3xl border border-dashed border-slate-300 bg-white/70 px-4 py-12 text-center text-sm text-slate-500">{children}</div>;
}

export function Collapsible({ title, defaultOpen = false, children, icon, forceOpen, testId }: { title: ReactNode; defaultOpen?: boolean; children: ReactNode; icon?: ReactNode; forceOpen?: boolean; testId?: string }) {
  const [open, setOpen] = useState(defaultOpen);
  // Von außen aufklappen (z. B. wenn ein Pflichtfeld im eingeklappten Block fehlt); Zuklappen bleibt Sache der Person
  useEffect(() => { if (forceOpen) setOpen(true); }, [forceOpen]);
  return (
    <div className="rounded-2xl border border-brand-100 bg-brand-50/70">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} data-testid={testId} className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-sm font-bold text-brand-800">
        <span className="flex items-center gap-2">{icon}{title}</span>
        <LuChevronDown className={cx('transition', open && 'rotate-180')} />
      </button>
      {open && <div className="border-t border-brand-100 px-4 py-3 text-sm text-slate-700">{children}</div>}
    </div>
  );
}

// ---- Fotos -----------------------------------------------------------------------------
export function PhotoGrid({ photos, onRemove, size = 'md' }: { photos: string[]; onRemove?: (i: number) => void; size?: 'sm' | 'md' }) {
  const [big, setBig] = useState<string | null>(null);
  if (!photos.length) return null;
  return (
    <>
      <ul className={cx('grid gap-2', size === 'sm' ? 'grid-cols-4' : 'grid-cols-2 sm:grid-cols-3')}>
        {photos.map((p, i) => (
          <li key={i} className="relative overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
            <button type="button" onClick={() => setBig(p)} className="block w-full" aria-label={`Foto ${i + 1} vergrößern`}>
              <img src={p} alt={`Foto ${i + 1}`} className={cx('w-full object-cover', size === 'sm' ? 'h-16' : 'h-28')} />
            </button>
            {onRemove && (
              <button type="button" onClick={() => onRemove(i)} aria-label="Foto entfernen" className="no-print absolute right-1 top-1 rounded-full bg-white/90 p-1 text-red-600 shadow hover:bg-white"><LuX /></button>
            )}
          </li>
        ))}
      </ul>
      {big && (
        <Dialog label="Foto-Vorschau" onClose={() => setBig(null)} bare>
          <img src={big} alt={`Foto ${photos.indexOf(big) + 1} in voller Größe`} className="max-h-[85vh] max-w-full rounded-lg bg-white" />
        </Dialog>
      )}
    </>
  );
}

// ---- Dialog (barrierefrei: Escape schließt, Fokus bleibt im Dialog, Fokus kehrt zurück) ----
export function Dialog({ label, onClose, children, bare, wide }: { label: string; onClose: () => void; children: ReactNode; bare?: boolean; wide?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const focusables = () => Array.from(box.current?.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])') ?? []).filter((e) => !e.hasAttribute('disabled'));
    (focusables()[0] ?? box.current)?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
      if (e.key !== 'Tab') return;
      const f = focusables(); if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); prev?.focus?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Portal an <body>: sonst begrenzen Eltern mit transform/backdrop-filter die Überlagerung
  return createPortal(
    <div className="no-print fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} className={cx('relative max-h-full outline-none', bare && 'max-w-full', !bare && cx('w-full rounded-3xl bg-white p-6 shadow-2xl', wide ? 'max-w-[760px] overflow-y-auto' : 'max-w-md'))}>
        <button type="button" onClick={onClose} aria-label="Schließen" className={cx('absolute right-2 top-2 z-10 rounded-full p-1.5', bare ? 'bg-white/90 text-slate-800 shadow hover:bg-white' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800')}><LuX /></button>
        {children}
      </div>
    </div>,
    document.body,
  );
}

// ---- Toasts ----------------------------------------------------------------------------
export function Toaster() {
  const [items, setItems] = useState<ToastMsg[]>([]);
  useEffect(() => onToast((t) => {
    setItems((x) => [...x, t]);
    setTimeout(() => setItems((x) => x.filter((y) => y.id !== t.id)), 4200);
  }), []);
  return (
    <div className="no-print pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 px-4 md:bottom-6" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={cx('pointer-events-auto max-w-md rounded-full px-5 py-3 text-sm font-medium shadow-pop', t.kind === 'ok' ? 'bg-slate-900/90 text-white backdrop-blur' : t.kind === 'warn' ? 'bg-amber-500 text-amber-950' : 'bg-red-600 text-white')}>{t.text}</div>
      ))}
    </div>
  );
}

/** `neutral`: Richtung wird nicht bewertet (kein Rot/Grün). `short`: kürzerer Text für schmale Kacheln (Handy). */
export interface Trend { delta: number; text: string; short?: string; goodWhenDown?: boolean; neutral?: boolean }
/** Kennzahl-Kachel. Mit `to` klickbar (Hover-Effekt + Pfeil), mit `trend` Vergleich zum Vorzeitraum. */
export const Stat = ({ label, value, tone = 'plain', sub, to, trend, unit, title }: { label: string; value: ReactNode; tone?: 'plain' | 'red' | 'amber' | 'green'; sub?: string; to?: string; trend?: Trend; unit?: string; title?: string }) => {
  // Text-Werte (v. a. Euro-Beträge) schrumpfen mit der Zeichenzahl auf die Kartenbreite (Container-Einheit cqw), nie Umbruch oder Abschneiden – egal ob Sidebar angepinnt ist.
  const fit = typeof value === 'string' || typeof value === 'number' ? String(value).length + (unit ? unit.length * 0.55 + 0.5 : 0) : 0;
  const valueStyle = fit > 8 ? { fontSize: `clamp(1rem, calc(100cqw / ${(fit * 0.64).toFixed(2)}), 1.875rem)` } : undefined;
  const good = trend ? (trend.goodWhenDown ?? true ? trend.delta < 0 : trend.delta > 0) : false;
  const body = (
    <div title={title} className={cx('group relative h-full min-w-0 rounded-3xl border bg-white p-5 shadow-card transition [container-type:inline-size]', to && 'cursor-pointer hover:-translate-y-0.5 hover:border-brand-400 hover:shadow-lg focus-within:ring-2 focus-within:ring-brand-300', tone === 'red' && 'border-red-200', tone === 'amber' && 'border-amber-200', tone === 'green' && 'border-emerald-200', tone === 'plain' && 'border-slate-200')}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 text-xs font-semibold uppercase tracking-wide text-slate-500 [hyphens:auto] [overflow-wrap:anywhere]" lang="de">{label}</div>
        {to && <span aria-hidden className="text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-brand-600">→</span>}
      </div>
      <div className={cx('mt-1 whitespace-nowrap text-3xl font-extrabold tabular-nums', tone === 'red' ? 'text-red-600' : tone === 'amber' ? 'text-amber-600' : tone === 'green' ? 'text-emerald-600' : 'text-slate-900')} style={valueStyle}>{value}{unit && <span className="ml-1 text-xs font-semibold text-slate-500">{unit}</span>}</div>
      {trend && (
        <div className={cx('mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold', trend.delta === 0 || trend.neutral ? 'bg-slate-100 text-slate-700' : good ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700')} data-trend={trend.delta}>
          {trend.delta === 0 ? '→' : trend.delta > 0 ? '▲' : '▼'} {trend.short ? <><span className="sm:hidden">{trend.short}</span><span className="hidden sm:inline">{trend.text}</span></> : trend.text}
        </div>
      )}
      {sub && <div className="mt-0.5 text-xs text-slate-500 [overflow-wrap:anywhere]">{sub}</div>}
      {to && <div className="mt-1 text-xs font-semibold text-brand-700 opacity-0 transition group-hover:opacity-100">Details anzeigen</div>}
    </div>
  );
  return to ? <a href={'#' + to} className="block rounded-3xl" data-stat={label}>{body}</a> : body;
};

// ---- Mehr-Menü: Nebenaktionen bündeln, damit eine Hauptaktion klar bleibt -------------------------
export function MoreMenu({ items, label = 'Mehr' }: { items: { label: string; icon?: ReactNode; onClick: () => void; testId?: string }[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); ref.current?.querySelector('button')?.focus(); } };
    document.addEventListener('mousedown', down); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <Btn variant="secondary" icon={<LuEllipsis />} onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu" data-testid="more-menu">{label}</Btn>
      {open && (
        <div role="menu" className="absolute left-0 top-full z-40 mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl sm:left-auto sm:right-0">
          {items.map((it) => (
            <button key={it.label} type="button" role="menuitem" data-testid={it.testId} onClick={() => { setOpen(false); it.onClick(); }} className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium text-slate-800 hover:bg-slate-50">
              <span className="text-lg text-brand-700" aria-hidden>{it.icon}</span>{it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
