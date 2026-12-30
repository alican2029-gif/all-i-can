// Werkzeug „Fehlerkosten & Einsparungen“ (AP 3f): Fehlerkosten aus den Meldungen nach Kostenart, Lieferant und Monat,
// Weiterbelastung an Lieferanten (Forderung offen → belastet → erstattet | abgelehnt), Einsparungen abgeschlossener Maßnahmen
// und Kostenarten/Stundensätze je Firma. Gebucht wird an der Fehlermeldung bzw. hier an der Maßnahme; nichts wird gelöscht.
'use client';
import { useMemo, useState, type ReactNode } from 'react';
import { LuArrowDown, LuArrowUp, LuCheck, LuEuro, LuHandCoins, LuListChecks, LuPiggyBank, LuPlus, LuSettings, LuSparkles, LuUndo2 } from 'react-icons/lu';
import { ToolFrame } from '../components/ToolFrame';
import { Btn, Card, Empty, Notice, SelectField, Stat, TextField } from '../components/ui';
import { actCosts, canBookCosts, canEditCostTypes, costsOf, costTypes, type Res } from '../lib/costs';
import { BASIS_LABEL, BASIS_UNIT, CLAIM_LABEL, CLAIM_NEXT, codeFor, costTotals, eur, eurKpi, savings } from '../lib/qualityCost';
import { resolveSupplier, supplierLabel } from '../lib/suppliers';
import { allMeasures } from '../lib/measureSource';
import { Link } from '../lib/router';
import { useStore } from '../lib/store';
import { toast } from '../lib/toast';
import { cx, fmtDate, todayISO } from '../lib/util';
import type { AppState, CostBasis, CostClaim, CostType, QualityCost } from '../types';

const STEPS: [string, string, string] = [
  'Was kosten Fehler – und was bringen Maßnahmen? Fehlerkosten (Ausschuss, Nacharbeit, Sortieraufwand, Stillstand, Pauschale) werden an der Fehlermeldung gebucht, Einsparungen an der Maßnahme.',
  'In der Fehlermeldung unter „Fehlerkosten“ Kostenart und Stunden/Stück/Betrag eintragen; Stundensätze kommen aus den Kostenarten der Firma. Mit Lieferant an der Meldung lässt sich die Buchung als „weiterbelastbar“ markieren und hier als Forderung verfolgen.',
  'Die Übersicht zeigt Kosten je Kostenart, Lieferant und Monat, offene und erstattete Forderungen sowie realisierte Einsparungen (Maßnahme erledigt) mit Amortisation. Buchungen werden nie gelöscht – falsche werden mit Grund storniert. Alles im Audit-Trail.',
];
const res = (r: Res) => { if (r.msg) toast(r.msg, r.ok ? 'ok' : 'warn'); return r.ok; };
const pill = (on: boolean) => cx('inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-semibold', on ? 'bg-brand-700 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200');
const CLAIM_CLS: Record<string, string> = { offen: 'bg-amber-100 text-amber-900', belastet: 'bg-sky-100 text-sky-900', erstattet: 'bg-emerald-100 text-emerald-900', abgelehnt: 'bg-red-100 text-red-900' };
export const ClaimBadge = ({ c }: { c: CostClaim }) => (c ? <span className={cx('rounded px-1.5 py-0.5 text-[10px] font-bold', CLAIM_CLS[c])} data-claim={c}>{CLAIM_LABEL[c as Exclude<CostClaim, ''>]}</span> : null);
const num = (v: string) => Number(v.replace(',', '.'));

type Range = { key: string; label: string; from: string; to: string };
function ranges(): Range[] {
  const t = todayISO(); const y = Number(t.slice(0, 4));
  const d = new Date(`${t}T12:00:00Z`); d.setUTCFullYear(d.getUTCFullYear() - 1); d.setUTCDate(d.getUTCDate() + 1);
  return [{ key: `j${y}`, label: `Jahr ${y}`, from: `${y}-01-01`, to: `${y}-12-31` }, { key: 'r12', label: 'Letzte 12 Monate', from: d.toISOString().slice(0, 10), to: t }, { key: `j${y - 1}`, label: `Jahr ${y - 1}`, from: `${y - 1}-01-01`, to: `${y - 1}-12-31` }];
}

export function KostenPage({ param }: { param?: string }) {
  const s = useStore((x) => x);
  const tab = param === 'buchungen' ? 'buchungen' : param === 'einsparungen' ? 'einsparungen' : param === 'kostenarten' ? 'kostenarten' : 'uebersicht';
  const rs = ranges(); const [rk, setRk] = useState(rs[0].key); const r = rs.find((x) => x.key === rk) ?? rs[0];
  const costs = costsOf(s);
  const tot = useMemo(() => costTotals(costs, r.from, r.to), [costs, r.from, r.to]);
  const sav = useMemo(() => savings(costs, allMeasures(s)), [costs, s]);
  return (
    <ToolFrame title="Fehlerkosten & Einsparungen" icon={<LuEuro />} subtitle="Kosten der Fehler, Weiterbelastung an Lieferanten, Einsparungen durch Maßnahmen" steps={STEPS}
      status={tot.open > 0 ? 'in_arbeit' : costs.length ? 'freigegeben' : 'offen'}
      statusLabel={tot.open > 0 ? `${eur(tot.open)} Forderungen offen` : costs.length ? `${eur(tot.total)} Fehlerkosten · ${r.label}` : 'Noch keine Buchungen'}
      ai={<Assistant s={s} />} audit={{ type: 'system', id: 'kosten' }}>
      <div className="flex flex-wrap items-center gap-2" role="tablist">
        <Link to="/kosten" className={pill(tab === 'uebersicht')} data-testid="cost-tab-overview"><LuEuro /> Übersicht</Link>
        <Link to="/kosten/buchungen" className={pill(tab === 'buchungen')} data-testid="cost-tab-entries"><LuListChecks /> Buchungen & Forderungen</Link>
        <Link to="/kosten/einsparungen" className={pill(tab === 'einsparungen')} data-testid="cost-tab-savings"><LuPiggyBank /> Einsparungen</Link>
        <Link to="/kosten/kostenarten" className={pill(tab === 'kostenarten')} data-testid="cost-tab-types"><LuSettings /> Kostenarten & Sätze</Link>
        {tab !== 'kostenarten' && tab !== 'einsparungen' && <select aria-label="Zeitraum" value={rk} onChange={(e) => setRk(e.target.value)} className="ml-auto rounded-lg border border-slate-200 px-2 py-1 text-sm" data-testid="cost-range">{rs.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select>}
      </div>
      {tab === 'uebersicht' ? <Overview s={s} r={r} />
        : tab === 'buchungen' ? <Entries s={s} r={r} />
        : tab === 'einsparungen' ? <Savings s={s} />
        : <TypesCard key={JSON.stringify(costTypes(s))} s={s} />}
      {tab === 'uebersicht' && sav.rows.length === 0 && costs.length === 0 && <Notice kind="info">Fehlerkosten bucht ihr direkt in der Fehlermeldung (Karte „Fehlerkosten“), Einsparungen hier unter „Einsparungen“.</Notice>}
    </ToolFrame>
  );
}

function Bar({ label, value, max, right, to }: { label: ReactNode; value: number; max: number; right: string; to?: string }) {
  const w = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <div className="grid grid-cols-[minmax(120px,200px)_1fr_auto] items-center gap-2 py-1 text-sm">
      <span className="truncate">{to ? <Link to={to} className="font-semibold text-brand-700 hover:underline">{label}</Link> : label}</span>
      <span className="h-3 rounded bg-slate-100"><span className="block h-3 rounded bg-brand-600" style={{ width: `${w}%` }} /></span>
      <span className="w-28 text-right font-semibold tabular-nums">{right}</span>
    </div>
  );
}

function Overview({ s, r }: { s: AppState; r: Range }) {
  const costs = costsOf(s);
  const t = costTotals(costs, r.from, r.to);
  const sav = savings(costs, allMeasures(s));
  const bySup = useMemo(() => {
    const m = new Map<string, { key: string; name: string; to?: string; total: number; open: number; recovered: number }>();
    costs.filter((c) => !c.removed && c.kind === 'fehler' && c.chargeable && c.date >= r.from && c.date <= r.to).forEach((c) => {
      const x = resolveSupplier(c.supplier, c.supplierId, s);
      const key = x?.id ?? c.supplier.trim().toLowerCase();
      const e = m.get(key) ?? { key, name: x ? supplierLabel(x) : c.supplier, to: x ? `/lieferanten/${x.id}` : undefined, total: 0, open: 0, recovered: 0 };
      e.total += c.amount; if (c.claim === 'offen' || c.claim === 'belastet') e.open += c.amount; if (c.claim === 'erstattet') e.recovered += c.amount;
      m.set(key, e);
    });
    return [...m.values()].sort((a, b) => b.total - a.total);
  }, [costs, r.from, r.to, s]);
  const maxT = Math.max(0, ...t.byType.map((x) => x.amount)); const maxM = Math.max(0, ...t.byMonth.map((x) => x.amount)); const maxS = Math.max(0, ...bySup.map((x) => x.total));
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-3" data-testid="cost-tiles">
        <Stat label="Fehlerkosten" value={eurKpi(t.total)} title={eur(t.total)} sub={`${t.count} Buchungen · ${r.label}`} tone={t.total ? 'red' : 'plain'} />
        <Stat label="davon weiterbelastbar" value={eurKpi(t.chargeable)} title={eur(t.chargeable)} sub="an Lieferanten" />
        <Stat label="Forderungen offen" value={eurKpi(t.open + t.charged)} title={eur(t.open + t.charged)} sub={`offen ${eur(t.open)} · belastet ${eur(t.charged)}`} tone={t.open + t.charged ? 'amber' : 'plain'} to="/kosten/buchungen" />
        <Stat label="erstattet" value={eurKpi(t.recovered)} title={eur(t.recovered)} sub={t.rejected ? `abgelehnt ${eur(t.rejected)}` : undefined} tone={t.recovered ? 'green' : 'plain'} />
        <Stat label="Einsparungen realisiert" value={eurKpi(sav.realized)} unit="/Jahr" title={`${eur(sav.realized)} pro Jahr`} sub="Maßnahme erledigt" tone={sav.realized ? 'green' : 'plain'} to="/kosten/einsparungen" />
        <Stat label="Einsparungen geplant" value={eurKpi(sav.planned)} unit="/Jahr" title={`${eur(sav.planned)} pro Jahr`} sub="Maßnahme offen" to="/kosten/einsparungen" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Fehlerkosten je Kostenart" icon={<LuEuro />}>{t.byType.length ? <div data-testid="cost-by-type">{t.byType.map((x) => <Bar key={x.code} label={`${x.label} (${x.n})`} value={x.amount} max={maxT} right={eur(x.amount)} />)}</div> : <Empty>Keine Fehlerkosten im Zeitraum.</Empty>}</Card>
        <Card title="Fehlerkosten je Monat" icon={<LuEuro />}>{t.byMonth.length ? <div>{t.byMonth.map((x) => <Bar key={x.month} label={new Date(`${x.month}-01T12:00:00`).toLocaleDateString('de-AT', { month: 'long', year: 'numeric' })} value={x.amount} max={maxM} right={eur(x.amount)} />)}</div> : <Empty>Keine Fehlerkosten im Zeitraum.</Empty>}</Card>
      </div>
      <Card title="Weiterbelastbar je Lieferant" icon={<LuHandCoins />}>
        {bySup.length ? <div data-testid="cost-by-supplier">{bySup.map((x) => <Bar key={x.key} label={x.name} to={x.to} value={x.total} max={maxS} right={`${eur(x.total)}${x.open ? ` · offen ${eur(x.open)}` : ''}${x.recovered ? ` · erstattet ${eur(x.recovered)}` : ''}`} />)}</div>
          : <Empty>Keine weiterbelastbaren Kosten im Zeitraum.</Empty>}
      </Card>
    </div>
  );
}

function Entries({ s, r }: { s: AppState; r: Range }) {
  const [only, setOnly] = useState<'alle' | 'forderung' | 'storno'>('alle');
  const [stor, setStor] = useState<{ id: string; why: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const edit = canBookCosts();
  const defNr = new Map(s.defects.map((d) => [d.id, d.nr]));
  const list = costsOf(s).filter((c) => c.kind === 'fehler' && c.date >= r.from && c.date <= r.to && (only === 'alle' ? !c.removed : only === 'storno' ? c.removed : !c.removed && (c.claim === 'offen' || c.claim === 'belastet')))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const run = async (p: Promise<Res>) => { setBusy(true); const ok = res(await p); setBusy(false); return ok; };
  return (
    <Card title="Buchungen & Forderungen" icon={<LuListChecks />} right={<select aria-label="Filter" value={only} onChange={(e) => setOnly(e.target.value as typeof only)} className="rounded-lg border border-slate-200 px-2 py-1 text-sm" data-testid="cost-filter"><option value="alle">alle Buchungen</option><option value="forderung">nur offene Forderungen</option><option value="storno">stornierte</option></select>}>
      {!list.length ? <Empty>Keine Buchungen im Zeitraum.</Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm" data-testid="cost-entries">
            <thead className="text-[10px] uppercase text-slate-500"><tr><th className="py-1.5 pr-2">Datum</th><th className="pr-2">Meldung</th><th className="pr-2">Kostenart</th><th className="pr-2 text-right">Menge × Satz</th><th className="pr-2 text-right">Betrag</th><th className="pr-2">Lieferant / Forderung</th><th /></tr></thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id} className={cx('border-t border-slate-100 align-top', c.removed && 'text-slate-400 line-through')} data-cost={c.id}>
                  <td className="py-1.5 pr-2 whitespace-nowrap">{fmtDate(c.date)}</td>
                  <td className="pr-2"><Link to={`/fehler/${c.refId}`} className="font-semibold text-brand-700">{defNr.get(c.refId) ?? '–'}</Link></td>
                  <td className="pr-2">{c.typeLabel}{c.note && <div className="text-[11px] text-slate-500 no-underline">{c.note}</div>}{c.removed && <div className="text-[11px] text-red-700">storniert: {c.removedReason}</div>}</td>
                  <td className="pr-2 text-right whitespace-nowrap">{c.basis === 'betrag' ? '–' : `${String(c.qty).replace('.', ',')} ${BASIS_UNIT[c.basis]} × ${eur(c.rate)}`}</td>
                  <td className="pr-2 text-right font-semibold">{eur(c.amount)}</td>
                  <td className="pr-2">{c.chargeable ? <><span className="mr-1 text-xs">{c.supplier}</span><ClaimBadge c={c.claim} />{edit && !c.removed && <span className="ml-1 inline-flex gap-1">{CLAIM_NEXT[c.claim].map((n) => <button key={n} type="button" disabled={busy} className="rounded border border-slate-300 px-1.5 text-[11px] font-semibold text-slate-700 hover:border-brand-500" data-testid={`claim-${n}`} onClick={() => run(actCosts.setClaim(c.id, n))}>→ {CLAIM_LABEL[n as Exclude<CostClaim, ''>]}</button>)}</span>}</> : <span className="text-xs text-slate-400">nicht weiterbelastbar</span>}</td>
                  <td className="whitespace-nowrap">{edit && !c.removed && (stor?.id === c.id
                    ? <span className="inline-flex items-center gap-1"><input aria-label="Grund für das Storno" className="w-40 rounded border border-slate-300 px-1 text-xs" value={stor.why} onChange={(e) => setStor({ id: c.id, why: e.target.value })} placeholder="Grund" /><button type="button" className="text-xs font-semibold text-red-700" disabled={busy} data-testid="cost-storno-ok" onClick={async () => { if (await run(actCosts.storno(c.id, stor.why))) setStor(null); }}>stornieren</button><button type="button" className="text-xs" onClick={() => setStor(null)}>abbrechen</button></span>
                    : <button type="button" className="text-xs text-slate-500 hover:text-red-700" data-testid="cost-storno" onClick={() => setStor({ id: c.id, why: '' })}><LuUndo2 className="inline" /> Storno</button>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Savings({ s }: { s: AppState }) {
  const edit = canBookCosts();
  const ms = allMeasures(s);
  const sav = savings(costsOf(s), ms);
  const [f, setF] = useState({ m: '', perYear: '', invest: '', note: '' });
  const [busy, setBusy] = useState(false);
  const opts = ms.slice().sort((a, b) => Number(a.done) - Number(b.done) || b.createdAt.localeCompare(a.createdAt)).map((m) => ({ value: m.id, label: `${m.done ? '✓ ' : ''}${m.title.slice(0, 90)} (${m.phase})` }));
  const add = async () => { setBusy(true); const ok = res(await actCosts.addSaving(f.m, num(f.perYear || '0'), num(f.invest || '0'), f.note)); setBusy(false); if (ok) setF({ m: '', perYear: '', invest: '', note: '' }); };
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-3" data-testid="saving-tiles">
        <Stat label="Realisiert" value={eurKpi(sav.realized)} unit="/Jahr" title={`${eur(sav.realized)} pro Jahr`} sub="Maßnahme erledigt" tone={sav.realized ? 'green' : 'plain'} />
        <Stat label="Geplant" value={eurKpi(sav.planned)} unit="/Jahr" title={`${eur(sav.planned)} pro Jahr`} sub="Maßnahme noch offen" />
        <Stat label="Einmaliger Aufwand" value={eurKpi(sav.invest)} title={eur(sav.invest)} />
        <Stat label="Maßnahmen mit Einsparung" value={sav.rows.length} />
      </div>
      {edit && (
        <Card title="Einsparung erfassen" icon={<LuPlus />}>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] gap-3" data-testid="saving-form">
            <SelectField label="Maßnahme (aus dem Maßnahmen-Cockpit)" required value={f.m} options={opts} onChange={(v) => setF({ ...f, m: v })} />
            <TextField label="Einsparung pro Jahr (€)" required type="number" min="0" value={f.perYear} onChange={(v) => setF({ ...f, perYear: v })} />
            <TextField label="Einmaliger Aufwand (€)" type="number" min="0" value={f.invest} onChange={(v) => setF({ ...f, invest: v })} />
            <div className="col-span-full"><TextField label="Herleitung (z. B. 8 h Sortieren je Woche entfallen)" value={f.note} onChange={(v) => setF({ ...f, note: v })} /></div>
          </div>
          <div className="mt-3"><Btn icon={<LuCheck />} disabled={busy || !f.m || !f.perYear} onClick={add} data-testid="saving-add">Einsparung erfassen</Btn><span className="ml-2 text-xs text-slate-500">Zählt als realisiert, sobald die Maßnahme erledigt ist.</span></div>
        </Card>
      )}
      <Card title="Einsparungen je Maßnahme" icon={<LuPiggyBank />}>
        {!sav.rows.length ? <Empty>Noch keine Einsparungen erfasst.</Empty> : (
          <table className="w-full text-left text-sm" data-testid="saving-table">
            <thead className="text-[10px] uppercase text-slate-500"><tr><th className="py-1.5 pr-2">Maßnahme</th><th className="pr-2">Status</th><th className="pr-2 text-right">pro Jahr</th><th className="pr-2 text-right">Aufwand</th><th className="text-right">Amortisation</th></tr></thead>
            <tbody>{sav.rows.map((x) => (
              <tr key={x.measureId} className="border-t border-slate-100 align-top" data-saving={x.measure?.title ?? x.measureId}>
                <td className="py-1.5 pr-2">{x.measure ? <Link to="/capa" className="font-semibold text-brand-700">{x.measure.title}</Link> : <span className="text-slate-500">Maßnahme nicht mehr vorhanden</span>}{x.entries.map((e) => e.note).filter(Boolean).map((n, i) => <div key={i} className="text-[11px] text-slate-500">{n}</div>)}</td>
                <td className="pr-2"><span className={cx('rounded px-1.5 py-0.5 text-[10px] font-bold', x.realized ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-700')}>{x.realized ? 'realisiert' : 'geplant'}</span></td>
                <td className="pr-2 text-right font-semibold">{eur(x.perYear)}</td>
                <td className="pr-2 text-right">{x.invest ? eur(x.invest) : '–'}</td>
                <td className="text-right">{x.paybackMonths === null ? '–' : `${String(x.paybackMonths).replace('.', ',')} Monate`}</td>
              </tr>))}</tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

function TypesCard({ s }: { s: AppState }) {
  const saved = costTypes(s);
  const edit = canEditCostTypes();
  const [rows, setRows] = useState<(CostType & { rateS: string })[]>(() => saved.map((t) => ({ ...t, rateS: String(t.rate).replace('.', ',') })));
  const [nw, setNw] = useState({ label: '', basis: 'stunden' as CostBasis });
  const savedCodes = new Set(saved.map((t) => t.code));
  const set = (i: number, p: Partial<CostType & { rateS: string }>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const move = (i: number, d: -1 | 1) => { const j = i + d; if (j < 0 || j >= rows.length) return; const n = rows.slice(); [n[i], n[j]] = [n[j], n[i]]; setRows(n); };
  const list = (): CostType[] => rows.map(({ rateS, ...t }) => ({ ...t, rate: t.basis === 'betrag' ? 1 : num(rateS || '0') }));
  const dirty = JSON.stringify(list()) !== JSON.stringify(saved);
  return (
    <Card title="Kostenarten & Stundensätze (je Firma)" icon={<LuSettings />}>
      <p className="text-xs text-slate-600">Grundlage je Kostenart: Stunden × Stundensatz (Satz gilt verbindlich für neue Buchungen), Stück × Stückwert (Satz ist nur Vorschlag, der Stückwert wird je Buchung eingetragen) oder ein Betrag. Bestehende Buchungen behalten ihren Satz. Kostenarten werden deaktiviert, nie gelöscht; die Grundlage ist fest.</p>
      {!s.costRules && <Notice kind="info">Startwerte – noch nicht für die Firma gespeichert.</Notice>}
      <table className="mt-2 w-full text-left text-sm" data-testid="cost-types">
        <thead className="text-[10px] uppercase text-slate-500"><tr><th className="py-1 pr-2">Bezeichnung</th><th className="pr-2">Grundlage</th><th className="pr-2">Satz (€)</th><th className="pr-2">Aktiv</th><th /></tr></thead>
        <tbody>{rows.map((t, i) => (
          <tr key={t.code} className={cx('border-t border-slate-100', !t.active && 'opacity-60')} data-type={t.code}>
            <td className="py-1 pr-2"><input aria-label="Bezeichnung" className="w-full rounded-lg border border-slate-200 px-2 py-1 text-sm disabled:bg-slate-50" value={t.label} disabled={!edit} onChange={(e) => set(i, { label: e.target.value })} /><div className="text-[10px] text-slate-400">{t.code}{savedCodes.has(t.code) ? '' : ' · neu'}</div></td>
            <td className="pr-2 text-xs">{BASIS_LABEL[t.basis]}</td>
            <td className="w-32 pr-2">{t.basis === 'betrag' ? <span className="text-xs text-slate-500">–</span> : <input aria-label="Satz" inputMode="decimal" className="w-full rounded-lg border border-slate-200 px-2 py-1 text-right text-sm disabled:bg-slate-50" value={t.rateS} disabled={!edit} onChange={(e) => set(i, { rateS: e.target.value })} />}</td>
            <td className="pr-2"><input type="checkbox" aria-label="Aktiv" checked={t.active} disabled={!edit} onChange={(e) => set(i, { active: e.target.checked })} /></td>
            <td className="whitespace-nowrap">{edit && <><button type="button" aria-label="nach oben" className="p-1 text-slate-500" onClick={() => move(i, -1)}><LuArrowUp /></button><button type="button" aria-label="nach unten" className="p-1 text-slate-500" onClick={() => move(i, 1)}><LuArrowDown /></button>{!savedCodes.has(t.code) && <button type="button" className="p-1 text-xs text-red-600" onClick={() => setRows(rows.filter((_, j) => j !== i))}>verwerfen</button>}</>}</td>
          </tr>))}</tbody>
      </table>
      {edit && (
        <div className="mt-3 grid items-end gap-2 rounded-xl bg-slate-50 p-2.5 sm:grid-cols-[1fr_220px_auto]" data-testid="cost-type-new">
          <TextField label="Neue Kostenart" value={nw.label} onChange={(v) => setNw({ ...nw, label: v })} placeholder="z. B. Zusatzprüfung Labor" />
          <SelectField label="Grundlage" value={nw.basis} options={(Object.keys(BASIS_LABEL) as CostBasis[]).map((b) => ({ value: b, label: BASIS_LABEL[b] }))} onChange={(v) => setNw({ ...nw, basis: (v || 'stunden') as CostBasis })} />
          <Btn small icon={<LuPlus />} disabled={nw.label.trim().length < 2} onClick={() => { setRows([...rows, { code: codeFor(nw.label, rows.map((r) => r.code)), label: nw.label.trim(), basis: nw.basis, rate: nw.basis === 'betrag' ? 1 : 0, rateS: nw.basis === 'betrag' ? '1' : '0', active: true }]); setNw({ label: '', basis: 'stunden' }); }} data-testid="cost-type-add">Hinzufügen</Btn>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Btn icon={<LuCheck />} disabled={!edit || !dirty} onClick={async () => { res(await actCosts.saveTypes(list())); }} data-testid="cost-types-save">Kostenarten speichern</Btn>
        {!edit && <span className="text-xs text-slate-500">Ändern dürfen Host, Administrator und QM-Leitung.</span>}
      </div>
    </Card>
  );
}

function Assistant({ s }: { s: AppState }) {
  const costs = costsOf(s);
  const y = todayISO().slice(0, 4);
  const t = costTotals(costs, `${y}-01-01`, `${y}-12-31`);
  const old = costs.filter((c) => !c.removed && c.claim === 'offen' && c.date < new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10));
  const sup = s.defects.filter((d) => (d.supplier || d.supplierId) && d.createdAt.slice(0, 4) === y && !costs.some((c) => c.refId === d.id && !c.removed)).length;
  const done = allMeasures(s).filter((m) => m.done && !costs.some((c) => c.kind === 'einsparung' && c.refId === m.id && !c.removed)).length;
  return (
    <Card tone="ai" title="KI-Assistent" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">regelbasiert</span>}>
      <ul className="space-y-2 text-xs" data-testid="cost-ai">
        {t.byType[0] && <li><b>Größter Kostenblock {y}:</b> {t.byType[0].label} mit {eur(t.byType[0].amount)} ({t.total ? Math.round((t.byType[0].amount / t.total) * 100) : 0} %).</li>}
        {old.length > 0 && <li className="text-amber-800"><b>{old.length} Forderungen</b> seit über 30 Tagen offen ({eur(old.reduce((a, c) => a + c.amount, 0))}) – Belastungsanzeige an den Lieferanten schicken.</li>}
        {sup > 0 && <li><b>{sup} Meldungen mit Lieferant</b> im laufenden Jahr ohne Kostenbuchung – weiterbelastbare Kosten prüfen.</li>}
        {done > 0 && <li><b>{done} erledigte Maßnahmen</b> ohne erfasste Einsparung.</li>}
        <li className="text-slate-500">Buchungen sind Entwürfe nur bis zum Speichern – danach fest, Korrektur über Storno mit Grund.</li>
      </ul>
    </Card>
  );
}

/** Karte in der Fehlermeldung: Fehlerkosten buchen und anzeigen */
export function DefectCosts({ defectId, bare }: { defectId: string; bare?: boolean }) {
  const s = useStore((x) => x);
  const d = s.defects.find((x) => x.id === defectId);
  const types = costTypes(s).filter((t) => t.active);
  const edit = canBookCosts();
  const list = costsOf(s).filter((c) => c.kind === 'fehler' && c.refId === defectId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const hasSup = !!(d?.supplier?.trim() || d?.supplierId);
  const [f, setF] = useState({ code: types[0]?.code ?? '', qty: '', rate: '', chargeable: hasSup, note: '' });
  const [busy, setBusy] = useState(false);
  if (!d) return null;
  const t = types.find((x) => x.code === f.code);
  const preview = t && num(f.qty || '0') > 0 ? num(f.qty) * (t.basis === 'stunden' ? t.rate : t.basis === 'betrag' ? 1 : num(f.rate || String(t.rate))) : null;
  const sum = list.filter((c) => !c.removed).reduce((a, c) => a + c.amount, 0);
  const add = async () => {
    setBusy(true);
    const ok = res(await actCosts.addDefectCost(d.id, { code: f.code, qty: num(f.qty || '0'), rate: t?.basis === 'stueck' ? num(f.rate || String(t.rate)) : undefined, chargeable: f.chargeable && hasSup, note: f.note }));
    setBusy(false);
    if (ok) setF({ ...f, qty: '', rate: '', note: '' });
  };
  const body = (
    <>
      {list.length > 0 && (
        <ul className="mb-2 divide-y divide-slate-100 text-sm" data-testid="defect-costs">
          {list.map((c) => <li key={c.id} className={cx('flex flex-wrap items-center gap-2 py-1', c.removed && 'text-slate-400 line-through')}><span>{c.typeLabel}</span><span className="text-xs text-slate-500">{c.basis === 'betrag' ? '' : `${String(c.qty).replace('.', ',')} ${BASIS_UNIT[c.basis]} × ${eur(c.rate)}`}</span><b>{eur(c.amount)}</b>{c.chargeable && <><span className="text-xs">weiterbelastbar</span><ClaimBadge c={c.claim} /></>}<span className="text-[11px] text-slate-400">{fmtDate(c.date)} · {c.by}</span></li>)}
        </ul>
      )}
      {edit ? (
        <div className="grid items-end gap-2 sm:grid-cols-[1.3fr_0.7fr_0.7fr_1fr]" data-testid="defect-cost-form">
          <SelectField label="Kostenart" value={f.code} options={types.map((x) => ({ value: x.code, label: `${x.label}${x.basis === 'stunden' ? ` (${eur(x.rate)}/h)` : ''}` }))} onChange={(v) => setF({ ...f, code: v })} />
          <TextField label={t?.basis === 'stunden' ? 'Stunden' : t?.basis === 'stueck' ? 'Stück' : 'Betrag (€)'} type="number" min="0" value={f.qty} onChange={(v) => setF({ ...f, qty: v })} />
          {t?.basis === 'stueck' ? <TextField label="Stückwert (€)" type="number" min="0" value={f.rate} onChange={(v) => setF({ ...f, rate: v })} placeholder={t.rate ? String(t.rate) : ''} /> : <div className="pb-2 text-xs text-slate-500">{t?.basis === 'stunden' ? `Satz ${eur(t.rate)} je Stunde` : ''}</div>}
          <TextField label="Notiz" value={f.note} onChange={(v) => setF({ ...f, note: v })} />
          <label className={cx('flex items-center gap-2 text-sm sm:col-span-2', !hasSup && 'text-slate-400')}><input type="checkbox" checked={f.chargeable && hasSup} disabled={!hasSup} onChange={(e) => setF({ ...f, chargeable: e.target.checked })} data-testid="defect-cost-chargeable" /> weiterbelastbar an Lieferant{hasSup ? ` (${d.supplier})` : ' – kein Lieferant an der Meldung'}</label>
          <div className="flex items-center gap-2 sm:col-span-2 sm:justify-end">{preview !== null && <span className="text-sm">= <b>{eur(Math.round(preview * 100) / 100)}</b></span>}<Btn small icon={<LuPlus />} disabled={busy || !f.qty} onClick={add} data-testid="defect-cost-add">Kosten buchen</Btn></div>
        </div>
      ) : !list.length ? <p className="text-xs text-slate-500">Keine Kosten gebucht.</p> : null}
      <div className="mt-2 text-xs"><Link to="/kosten" className="font-semibold text-brand-700">Zur Kostenübersicht</Link></div>
    </>
  );
  if (bare) return body;
  return (
    <Card title={<>Fehlerkosten {sum > 0 && <span className="ml-1 text-sm font-bold text-red-700" data-testid="defect-cost-sum">{eur(sum)}</span>}</>} icon={<LuEuro />} className="no-print">
      {body}
    </Card>
  );
}
