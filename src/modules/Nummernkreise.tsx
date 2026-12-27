// Verwaltung → „Nummernkreise“ (Phase E, E2-3): Präfix, Jahr ja/nein, Stellen 3–6, Jahreswechsel-Reset und Zählerstand je Vorgangsart.
// Die Nummer vergibt immer der Server beim Speichern (keine Lücken bei abgebrochenen Formularen). Ändern nur Host und Administratoren
// (Server prüft verbindlich), lesen alle Mitglieder. Bestehende Nummern bleiben unverändert; der Zähler lässt sich nur erhöhen.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { LuCheck, LuHash } from 'react-icons/lu';
import { useStore } from '../lib/store';
import { usePerm } from '../lib/perm';
import { cloudEnabled } from '../lib/db/env';
import { loadNumbersCloud, saveNumbersCloud, setCounterCloud } from '../lib/db/nummern';
import { dbMessage } from '../lib/db/client';
import { DIGITS_MAX, DIGITS_MIN, defaultRows, formatError, formatNumber, formatPattern, normalizeFormat, visibleRows, type NumberFormat, type NumberRow } from '../lib/numberLogic';
import { zonedParts } from '../lib/orgTime';
import { Btn, Card, Notice } from '../components/ui';
import { toast } from '../lib/toast';
import { cx } from '../lib/util';

const fmtOf = (r: NumberRow): NumberFormat => ({ prefix: r.prefix, year: r.year, digits: r.digits, reset: r.reset });
const same = (a: NumberFormat, b: NumberFormat) => a.prefix === b.prefix && a.year === b.year && a.digits === b.digits && a.reset === b.reset;

export function NumberTab() {
  const perm = usePerm();
  const features = useStore((s) => s.features);
  const [rows, setRows] = useState<NumberRow[] | null>(null);
  const [draft, setDraft] = useState<Record<string, NumberFormat>>({});
  const [next, setNext] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const year = zonedParts(new Date()).year;
  const edit = perm.editSettings && cloudEnabled;

  const reload = useCallback(async () => {
    setErr('');
    try { setRows(cloudEnabled ? await loadNumbersCloud() : defaultRows(year)); setDraft({}); setNext({}); }
    catch (e) { setErr(dbMessage(e)); setRows([]); }
  }, [year]);
  useEffect(() => { void reload(); }, [reload]);

  const shown = useMemo(() => visibleRows(rows ?? [], features), [rows, features]);
  const cur = (r: NumberRow): NumberFormat => draft[r.key] ?? fmtOf(r);
  const changed = shown.filter((r) => draft[r.key] && !same(normalizeFormat(draft[r.key]), fmtOf(r)));
  const problem = (r: NumberRow) => (draft[r.key] ? formatError(rows ?? [], r.key, draft[r.key]) : null);
  const bad = changed.some((r) => problem(r));
  const set = (r: NumberRow, p: Partial<NumberFormat>) => setDraft((d) => ({ ...d, [r.key]: { ...cur(r), ...p } }));

  const save = async () => {
    setBusy(true);
    try {
      const body: Record<string, NumberFormat> = {};
      for (const r of changed) body[r.key] = normalizeFormat(draft[r.key]);
      const out = await saveNumbersCloud(body);
      setRows(out); setDraft({});
      toast(`Nummernkreise gespeichert (${changed.length} geändert) – gilt für neue Nummern.`);
    } catch (e) { toast(dbMessage(e), 'warn'); }
    setBusy(false);
  };
  const raise = async (r: NumberRow) => {
    const n = Number(next[r.key]);
    if (!Number.isInteger(n) || n < 1) { toast('Bitte eine ganze Zahl ab 1 eintragen.', 'warn'); return; }
    setBusy(true);
    try {
      const res = await setCounterCloud(r.key, n);
      toast(res.changed ? `„${r.label}“: nächste Nummer ${res.next}.` : `„${r.label}“: Zähler unverändert.`);
      await reload();
    } catch (e) { toast(dbMessage(e), 'warn'); }
    setBusy(false);
  };

  return (
    <div className="space-y-4" data-testid="number-tab">
      <Card title="Nummernkreise" icon={<LuHash />}>
        <p className="mb-3 text-sm text-slate-600">Je Vorgangsart: Präfix, Jahr in der Nummer, Stellenanzahl und Jahreswechsel. Die Nummer wird erst beim Speichern am Server vergeben – abgebrochene Formulare erzeugen keine Lücke, gleichzeitige Meldungen bekommen verschiedene Nummern. Bestehende Nummern bleiben unverändert.</p>
        {!cloudEnabled && <Notice kind="info">Lokaler Prototyp-Modus: Hier gelten die Standardformate. Einstellbar sind Nummernkreise nur mit Datenbank (Supabase).</Notice>}
        {cloudEnabled && !perm.editSettings && <Notice kind="info">Nur lesen – Nummernkreise ändern Host und Administratoren.</Notice>}
        {err && <Notice kind="err">{err}</Notice>}
        {rows === null && <p className="text-sm text-slate-500">Lädt …</p>}
        {rows !== null && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[56rem] text-sm" data-testid="number-table">
              <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="py-2 pr-2">Vorgangsart</th><th className="pr-2">Präfix</th><th className="pr-2">Jahr</th><th className="pr-2">Stellen</th><th className="pr-2">Jahreswechsel</th>
                <th className="pr-2">Beispiel (nächste Nummer)</th><th className="pr-2">Datensätze</th><th>Nächste Nummer festlegen</th></tr></thead>
              <tbody>
                {shown.map((r) => {
                  const f = cur(r); const p = problem(r); const n = normalizeFormat(f);
                  return (
                    <tr key={r.key} className={cx('border-b border-slate-100 align-top', draft[r.key] && !same(n, fmtOf(r)) && 'bg-amber-50')} data-testid={`number-row-${r.key}`}>
                      <td className="py-2 pr-2 font-semibold text-slate-900">{r.label}{r.custom && <span className="ml-1 rounded-full bg-violet-100 px-1.5 text-[10px] font-bold text-violet-800">angepasst</span>}</td>
                      <td className="pr-2"><input className="w-20 rounded-lg border border-slate-300 px-2 py-1 font-mono uppercase" value={f.prefix} maxLength={6} disabled={!edit || busy} aria-label={`Präfix ${r.label}`} data-testid={`number-prefix-${r.key}`} onChange={(e) => set(r, { prefix: e.target.value.toUpperCase() })} /></td>
                      <td className="pr-2"><input type="checkbox" className="size-5" checked={f.year} disabled={!edit || busy} aria-label={`Jahr in der Nummer ${r.label}`} data-testid={`number-year-${r.key}`} onChange={(e) => set(r, { year: e.target.checked, reset: e.target.checked ? f.reset : true })} /></td>
                      <td className="pr-2"><select className="rounded-lg border border-slate-300 px-2 py-1" value={f.digits} disabled={!edit || busy} aria-label={`Stellen ${r.label}`} data-testid={`number-digits-${r.key}`} onChange={(e) => set(r, { digits: Number(e.target.value) })}>
                        {Array.from({ length: DIGITS_MAX - DIGITS_MIN + 1 }, (_, i) => DIGITS_MIN + i).map((d) => <option key={d} value={d}>{d}</option>)}</select></td>
                      <td className="pr-2"><select className="rounded-lg border border-slate-300 px-2 py-1" value={f.year && !f.reset ? 'fort' : 'reset'} disabled={!edit || busy || !f.year} aria-label={`Jahreswechsel ${r.label}`} data-testid={`number-reset-${r.key}`} onChange={(e) => set(r, { reset: e.target.value === 'reset' })}>
                        <option value="reset">{f.year ? 'Zähler beginnt neu' : 'fortlaufend'}</option><option value="fort">Zähler läuft weiter</option></select></td>
                      <td className="pr-2"><span className="font-mono" data-testid={`number-example-${r.key}`}>{p ? '–' : formatNumber(n, year, r.next)}</span>
                        <span className="block text-[11px] text-slate-500">{formatPattern(n)}</span>
                        {p && <span className="block text-xs font-semibold text-rose-700" role="alert">{p}</span>}</td>
                      <td className="pr-2 tabular-nums">{r.records}</td>
                      <td><div className="flex items-center gap-1">
                        <input className="w-24 rounded-lg border border-slate-300 px-2 py-1 tabular-nums" inputMode="numeric" placeholder={String(r.next)} value={next[r.key] ?? ''} disabled={!edit || busy} aria-label={`Nächste Nummer ${r.label}`} data-testid={`number-next-${r.key}`} onChange={(e) => setNext((x) => ({ ...x, [r.key]: e.target.value.replace(/\D/g, '') }))} />
                        <Btn small variant="secondary" disabled={!edit || busy || !next[r.key]} onClick={() => void raise(r)} data-testid={`number-raise-${r.key}`}>Setzen</Btn></div>
                        <span className="block text-[11px] text-slate-500">nur erhöhen{r.records === 0 ? ' (ohne Datensatz auch senken)' : ''}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {rows !== null && shown.length < rows.length && <p className="mt-2 text-xs text-slate-500">Vorgangsarten ausgeschalteter Module sind ausgeblendet; ihre Einstellung bleibt gespeichert.</p>}
        {edit && <div className="mt-3 flex flex-wrap items-center gap-2">
          <Btn icon={<LuCheck />} variant="success" disabled={busy || changed.length === 0 || bad} onClick={() => void save()} data-testid="number-save">Prüfen &amp; Speichern{changed.length ? ` (${changed.length})` : ''}</Btn>
          {changed.length > 0 && <Btn variant="secondary" disabled={busy} onClick={() => setDraft({})}>Verwerfen</Btn>}
        </div>}
        <p className="mt-3 text-xs text-slate-500">Wechselt eine Art zwischen „Jahr mit Neubeginn“ und fortlaufend, startet der neue Zähler mindestens beim höchsten bisherigen Stand – es gibt weder Doppelte noch Rücksprünge. Dokumentnummern stellst du unter Auswahllisten → Dokumentarten ein. Jede Änderung steht mit altem und neuem Stand im Audit-Trail.</p>
      </Card>
    </div>
  );
}
