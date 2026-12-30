import { useMemo, useState, type ReactNode } from 'react';
import type { FmeaDoc, FmeaRow, FmeaType } from '../../types';
import { act, useStore } from '../../lib/store';
import { usePerm } from '../../lib/perm';
import { AP_CLASS, AP_LABEL, CATALOG, H_FROM, M_FROM, RULE_NAME, RULE_V2_TEXT, ruleOfDoc, type AP } from '../../lib/fmeaLogic';
import { cx } from '../../lib/util';

export function useDocCtx(id: string) {
  const perm = usePerm();
  const doc = useStore((s) => s.fmeaDocs.find((d) => d.id === id));
  const rawRows = useStore((s) => s.fmea.filter((r) => r.docId === id));
  const rule = ruleOfDoc(doc);
  const rows = useMemo(() => rawRows.map((r) => ({ ...r, ruleVersion: rule })), [rawRows, rule]);
  const locked = !doc || !perm.editFmea || doc.status === 'freigegeben' || (doc.status === 'in_pruefung' && !perm.approve);
  return { perm, doc: doc as FmeaDoc, rows: rows as FmeaRow[], locked, rule };
}

export const APBadge = ({ ap, big, title }: { ap: AP | null; big?: boolean; title?: string }) =>
  ap ? <span data-ap={ap} title={title ?? `Aufgabenpriorität ${AP_LABEL[ap]}`} className={cx('inline-flex items-center justify-center rounded-lg font-extrabold', AP_CLASS[ap], big ? 'min-w-[44px] px-3 py-1.5 text-base' : 'min-w-[28px] px-2 py-0.5 text-xs')}>{ap}</span>
    : <span className="text-slate-500" aria-label="keine Angabe">–</span>;

export function Rating({ type, k, value, onChange, disabled, label, nullable }: { type: FmeaType; k: 'b' | 'a' | 'e'; value: number | null | undefined; onChange: (n: number | null) => void; disabled?: boolean; label: string; nullable?: boolean }) {
  const cat = CATALOG[type][k];
  const cur = cat.find((c) => c.n === value);
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-slate-600">{label}</span>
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
      <button type="button" onClick={() => setOpen(!open)} className="relative ml-1 h-5 w-5 rounded-full before:absolute before:-inset-3.5 before:content-[''] sm:before:hidden bg-brand-50 text-xs font-bold text-brand-700" aria-label="Hinweis">?</button>
      {open && <span className="absolute left-0 top-6 z-10 w-64 rounded-xl border border-slate-200 bg-white p-3 text-xs font-normal text-slate-700 shadow-pop">{children}</span>}
    </span>
  );
}

/** Kurzer, unaufdringlicher Hinweis bei Dokumenten nach der früheren Bewertungsregel */
export const RuleNote = ({ doc }: { doc: FmeaDoc }) => (
  <p className="rounded-xl bg-slate-100 px-3 py-1.5 text-xs text-slate-600" data-testid="rule-note">
    {doc.versions.length ? `Revisionen ${doc.versions.map((v) => v.label).join(', ')} und der laufende Stand` : 'Dieser Stand'} wurde nach der früheren Bewertungsregel (Regel 1) erstellt; die Prioritäten bleiben unverändert. Erklärung unter „Wie wird die Priorität berechnet?“ in Schritt 5.
  </p>
);

/** Aufklappbare Erklärung der Prioritätsregel + unaufdringlicher Hinweis bei Altbestand (Regel 1) */
export function RuleHelp({ doc, locked }: { doc: FmeaDoc; locked?: boolean }) {
  const rule = ruleOfDoc(doc);
  const canSwitch = rule === 1 && !locked && doc.versions.length === 0;
  return (
    <details className="rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-sm" data-testid="rule-help">
      <summary className="cursor-pointer font-semibold text-slate-700">Wie wird die Priorität berechnet? <span className="ml-1 text-xs font-normal text-slate-500">({RULE_NAME[rule]})</span></summary>
      {rule === 2 ? (
        <div className="mt-2 space-y-2 text-xs text-slate-700">
          <ol className="list-decimal space-y-1 pl-5">{RULE_V2_TEXT.map((t) => <li key={t}>{t}</li>)}</ol>
          <div className="overflow-x-auto">
            <table className="text-center text-xs">
              <caption className="pb-1 text-left font-semibold text-slate-600">Ab welcher Kennzahl 2·A + E wird die Priorität mittel / hoch?</caption>
              <thead><tr className="text-slate-500"><th className="px-2 text-left">Bedeutung B</th>{Array.from({ length: 10 }, (_, i) => 10 - i).map((b) => <th key={b} className="px-2">{b}</th>)}</tr></thead>
              <tbody>
                <tr><th className="px-2 text-left font-semibold">mittel ab</th>{Array.from({ length: 10 }, (_, i) => 9 - i).map((i) => <td key={i} className="px-2">{M_FROM[i] >= 99 ? '–' : M_FROM[i]}</td>)}</tr>
                <tr><th className="px-2 text-left font-semibold">hoch ab</th>{Array.from({ length: 10 }, (_, i) => 9 - i).map((i) => <td key={i} className="px-2 font-bold">{H_FROM[i] >= 99 ? '–' : H_FROM[i]}</td>)}</tr>
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="mt-2 space-y-2 text-xs text-slate-700">
          <p>Dieses Dokument wurde nach der früheren Bewertungsregel (Stufentabelle aus Bedeutung, Auftreten und Entdeckung) erstellt. Seine Prioritäten und freigegebenen Revisionen bleiben dadurch unverändert nachvollziehbar.</p>
          <p>Neue FMEAs verwenden die aktuelle Regel: Priorität aus Bedeutung und der Summe A + E.</p>
          {canSwitch && <button type="button" className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50"
            onClick={() => { if (window.confirm('Auf die aktuelle Bewertungsregel umstellen? Die Prioritäten dieses Entwurfs werden neu berechnet. Das ist nur möglich, solange noch keine Revision freigegeben wurde.')) act.updateDoc(doc.id, { scope: { ...doc.scope, ruleVersion: 2 } }, 'Bewertungsregel der Aufgabenpriorität: Regel 1 (früher) → Regel 2 (aktuell), noch keine Revision freigegeben'); }}>Entwurf auf aktuelle Regel umstellen</button>}
        </div>
      )}
    </details>
  );
}
