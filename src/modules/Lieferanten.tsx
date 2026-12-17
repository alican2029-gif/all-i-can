// Werkzeug „Lieferanten“ (AP 3a): Lieferantenstamm je Firma mit Aliasen/früheren Namen, CSV-Import aus dem ERP,
// Zuordnungshilfe für bestehende Freitexte und Zusammenführen doppelter Lieferanten. Nichts wird gelöscht.
'use client';
import { useMemo, useState, type ReactNode } from 'react';
import { LuArrowDown, LuArrowUp, LuAward, LuChartColumn, LuCheck, LuClipboardList, LuFileDown, LuShieldCheck, LuCombine, LuFileSpreadsheet, LuLink2, LuPencil, LuPlus, LuSearch, LuSettings, LuSiren, LuSparkles, LuTruck, LuUpload, LuX } from 'react-icons/lu';
import { kpiTotals, LEVEL_TEXT, supplierKpis, type RepeatRule, type SupplierKpi } from '../lib/supplierKpi';
import { DEFAULT_RATING, rate, type RatingResult, type RatingRule } from '../lib/supplierRating';
import { PrintDoc, DocSection } from '../components/PrintDoc';
import { ToolFrame } from '../components/ToolFrame';
import { Btn, Card, Empty, Hint, Notice, SelectField, TextField } from '../components/ui';
import {
  actSuppliers, auditResultOf, canEditSuppliers, checklistOf, resolveSupplier, rulesOf, scorecardSealOk, scorecardSnapFor, scorecardsOf, emptySupplier, mapSupplierHeader, MODULE_LABEL, openSupplierTexts, planSupplierImport, SUPPLIER_FIELDS, SUPPLIER_TEMPLATE,
  supplierLabel, supplierNorm, usageOf, type Res, type SupplierImportPlan, type SupplierInput, type SupplierModule,
} from '../lib/suppliers';
import { erpName } from '../lib/masterData';
import { download, parseCsv } from '../lib/pruefLogic';
import { go, Link } from '../lib/router';
import { act, useStore } from '../lib/store';
import { allMeasures } from '../lib/measureSource';
import { usePerm } from '../lib/perm';
import { currentName } from '../lib/auth';
import { toast } from '../lib/toast';
import { addDays, cx, fmtDate, todayISO } from '../lib/util';
import { AUDIT_STATUS_LABEL, type AppState, type Supplier, type SupplierAuditItem, type SupplierScorecard } from '../types';
import { AUDIT_VALID_YEARS, answersPct, auditOfSupplier, isSupplierAudit } from '../lib/supplierAudit';
import { planSupplierAudit } from './Audit';
import { ClaimBadge } from './Kosten';
import { costsOf } from '../lib/costs';
import { eur } from '../lib/qualityCost';
import { canAccess } from '../lib/perm';

const STEPS: [string, string, string] = [
  'Ein Lieferantenstamm für die ganze App: Nummer aus dem ERP, Name, Anschrift, Ansprechperson und frühere Namen (Aliase). Wareneingang, Maßprotokoll, 8D, Risiken und Fehleraufnahme wählen aus dieser Liste.',
  'Lieferanten anlegen, ändern oder deaktivieren – oder per CSV aus dem ERP laden. Die Zuordnungshilfe hängt alte Freitexte („GW Ost“, „Gusswerk Ost AG“) an den richtigen Lieferanten; Doppelte werden zusammengeführt.',
  'Auswertungen (PPM, Bewertung, Kosten) zählen über den Verweis und – bei Altdaten – über Name und Aliase. Unterschriebene Protokolle und freigegebene 8D bleiben unverändert. Jede Änderung steht im Audit-Trail.',
];
const res = (r: Res) => { if (r.msg) toast(r.msg, r.ok ? 'ok' : 'warn'); return r.ok; };
const pill = (on: boolean) => cx('inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-semibold', on ? 'bg-brand-700 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200');
const usageText = (u: Partial<Record<SupplierModule, number>>) => (Object.keys(u) as SupplierModule[]).map((k) => `${u[k]} ${MODULE_LABEL[k]}`).join(' · ');

export function LieferantenPage({ param }: { param?: string }) {
  const s = useStore((x) => x);
  const edit = canEditSuppliers();
  const list = s.suppliers ?? [];
  const tab = param === 'import' ? 'import' : param === 'zuordnung' ? 'zuordnung' : param === 'neu' ? 'neu' : param === 'controlling' ? 'controlling' : param === 'checkliste' ? 'checkliste' : 'liste';
  const sel = list.find((x) => x.id === param);
  const open = useMemo(() => openSupplierTexts(s), [s]);
  const nActive = list.filter((x) => x.active).length;

  return (
    <ToolFrame title="Lieferanten" icon={<LuTruck />} subtitle="Lieferantenstamm mit Aliasen · je Firma einstellbar" steps={STEPS}
      status={!nActive ? 'offen' : open.length ? 'in_arbeit' : 'freigegeben'}
      statusLabel={!nActive ? 'Noch keine Lieferanten' : open.length ? `${nActive} aktiv · ${open.length} Freitexte offen` : `${nActive} aktive Lieferanten`}
      ai={<Assistant s={s} open={open.length} />} audit={{ type: 'system', id: 'lieferanten' }}>
      {!edit && <Notice kind="info">Nur lesen – den Lieferantenstamm pflegen dürfen Host, Administrator und QM-Leitung.</Notice>}
      <div className="flex flex-wrap items-center gap-2" role="tablist">
        <Link to="/lieferanten" className={pill(tab === 'liste' && !sel)} data-testid="sup-tab-list">Liste ({list.length})</Link>
        <Link to="/lieferanten/controlling" className={pill(tab === 'controlling')} data-testid="sup-tab-ctrl"><LuChartColumn /> Controlling</Link>
        <Link to="/lieferanten/checkliste" className={pill(tab === 'checkliste')} data-testid="sup-tab-check"><LuClipboardList /> Audit-Checkliste</Link>
        <Link to="/lieferanten/zuordnung" className={pill(tab === 'zuordnung')} data-testid="sup-tab-assign"><LuLink2 /> Zuordnungshilfe{open.length ? ` (${open.length})` : ''}</Link>
        <Link to="/lieferanten/import" className={pill(tab === 'import')} data-testid="sup-tab-import"><LuUpload /> CSV-Import aus {erpName()}</Link>
        {edit && <Btn small icon={<LuPlus />} onClick={() => go('/lieferanten/neu')} data-testid="sup-new">Neuer Lieferant</Btn>}
      </div>
      {sel ? <Detail key={sel.id} x={sel} s={s} edit={edit} />
        : tab === 'neu' ? <SupplierForm key="neu" edit={edit} />
        : tab === 'controlling' ? <Controlling s={s} edit={edit} />
        : tab === 'checkliste' ? <ChecklistCard edit={edit} s={s} />
        : tab === 'import' ? <ImportCard edit={edit} />
        : tab === 'zuordnung' ? <AssignCard s={s} edit={edit} />
        : <ListCard s={s} />}
    </ToolFrame>
  );
}

function ListCard({ s }: { s: AppState }) {
  const [q, setQ] = useState(''); const [all, setAll] = useState(false);
  const k = supplierNorm(q); const t = q.trim().toLowerCase();
  const rows = (s.suppliers ?? []).filter((x) => (all || x.active) && (!t || x.nr.toLowerCase().includes(t) || x.name.toLowerCase().includes(t) || x.city.toLowerCase().includes(t)
    || (k && (supplierNorm(x.name).includes(k) || x.aliases.some((a) => supplierNorm(a).includes(k))))))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'de'));
  return (
    <Card title="Lieferantenstamm" icon={<LuTruck />} right={<label className="flex items-center gap-1.5 text-xs text-slate-600"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} data-testid="sup-show-inactive" /> auch deaktivierte</label>}>
      <label className="mb-3 flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm">
        <LuSearch className="text-slate-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Suchen (Nummer, Name, früherer Name, Ort)" aria-label="Lieferant suchen" className="min-w-0 flex-1 outline-none" data-testid="sup-search" />
        {q && <button type="button" aria-label="Suche leeren" onClick={() => setQ('')}><LuX /></button>}
      </label>
      {!rows.length ? <Empty>{q ? 'Kein Lieferant gefunden.' : 'Noch keine Lieferanten – anlegen oder per CSV laden.'}</Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm" data-testid="sup-list">
            <thead className="text-[10px] uppercase text-slate-500"><tr><th className="py-1.5 pr-2">Nr.</th><th className="pr-2">Name</th><th className="pr-2">Ort</th><th className="pr-2">Verwendet in</th><th /></tr></thead>
            <tbody>
              {rows.map((x) => {
                const u = usageOf(x, s);
                return (
                  <tr key={x.id} className={cx('border-t border-slate-100', !x.active && 'text-slate-400')} data-supplier={x.name}>
                    <td className="py-1.5 pr-2 font-mono text-xs">{x.nr || '–'}</td>
                    <td className="pr-2"><Link to={`/lieferanten/${x.id}`} className="font-semibold text-brand-700 hover:underline">{x.name}</Link>
                      {x.aliases.length > 0 && <div className="text-[11px] text-slate-500">auch: {x.aliases.join(', ')}</div>}
                      {!x.active && <span className="ml-1 rounded bg-slate-100 px-1.5 text-[10px] font-bold text-slate-600">deaktiviert</span>}</td>
                    <td className="pr-2 text-xs">{[x.zip, x.city].filter(Boolean).join(' ') || '–'}</td>
                    <td className="pr-2 text-xs text-slate-600">{usageText(u) || '–'}</td>
                    <td className="text-right"><Link to={`/lieferanten/${x.id}`} className="text-xs font-semibold text-brand-700">Öffnen</Link></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Detail({ x, s, edit }: { x: Supplier; s: AppState; edit: boolean }) {
  const [editing, setEditing] = useState(false);
  const u = usageOf(x, s);
  if (editing) return <SupplierForm x={x} edit={edit} onDone={() => setEditing(false)} />;
  const row = (l: string, v: string) => <div className="grid grid-cols-[130px_1fr] gap-2 py-1 text-sm"><span className="text-slate-500">{l}</span><span className="text-slate-900">{v || '–'}</span></div>;
  return (
    <Card title={supplierLabel(x)} icon={<LuTruck />} right={<div className="flex gap-2">
      {edit && <Btn small variant="ghost" icon={<LuPencil />} onClick={() => setEditing(true)} data-testid="sup-edit">Bearbeiten</Btn>}
      {edit && <Btn small variant="ghost" onClick={() => res(actSuppliers.setActive(x.id, !x.active))} data-testid="sup-toggle">{x.active ? 'Deaktivieren' : 'Wieder aktivieren'}</Btn>}
    </div>}>
      {!x.active && <Notice kind="warn">Deaktiviert – nicht mehr wählbar, bleibt in allen Datensätzen und Auswertungen erhalten.</Notice>}
      <div data-testid="sup-detail">
        {row('Nummer', x.nr)}{row('Frühere Namen / Aliase', x.aliases.join(', '))}
        {row('Anschrift', [x.street, [x.zip, x.city].filter(Boolean).join(' '), x.country].filter(Boolean).join(', '))}
        {row('Ansprechperson', [x.contactName, x.contactEmail, x.contactPhone].filter(Boolean).join(' · '))}
        {row('Verwendet in', usageText(u))}
        <SupplierYear x={x} s={s} />
        <ScorecardBox x={x} s={s} edit={edit} />
        <Akte x={x} s={s} />{row('Herkunft', x.source === 'csv' ? `CSV-Import aus ${erpName()}` : 'manuell angelegt')}
        {x.note && <div className="mt-2 whitespace-pre-line rounded-xl bg-slate-50 p-2 text-xs text-slate-700">{x.note}</div>}
      </div>
      <div className="mt-3"><Link to="/lieferanten" className="text-xs font-semibold text-brand-700">← Zur Liste</Link></div>
    </Card>
  );
}

function SupplierForm({ x, edit, onDone }: { x?: Supplier; edit: boolean; onDone?: () => void }) {
  const [d, setD] = useState<SupplierInput>(() => (x ? { ...x } : emptySupplier()));
  const [alias, setAlias] = useState('');
  const set = <K extends keyof SupplierInput>(k: K, v: SupplierInput[K]) => setD((y) => ({ ...y, [k]: v }));
  const addAlias = () => { if (alias.trim()) { set('aliases', [...d.aliases, alias.trim()]); setAlias(''); } };
  const saveIt = () => {
    if (x) { if (res(actSuppliers.update(x.id, d))) onDone?.(); return; }
    const r = actSuppliers.create(d); if (res(r) && r.id) go(`/lieferanten/${r.id}`);
  };
  return (
    <Card title={x ? `${x.name} bearbeiten` : 'Neuer Lieferant'} icon={<LuPencil />}>
      <div className="grid gap-3 sm:grid-cols-2" data-testid="sup-form">
        <TextField label="Name" required value={d.name} onChange={(v) => set('name', v)} disabled={!edit} />
        <TextField label={`Nummer (aus ${erpName()})`} value={d.nr} onChange={(v) => set('nr', v)} disabled={!edit} hint="Bleibt fest, sobald der Lieferant in Datensätzen verwendet wird." />
        <TextField label="Straße" value={d.street} onChange={(v) => set('street', v)} disabled={!edit} />
        <div className="grid grid-cols-[90px_1fr_80px] gap-2">
          <TextField label="PLZ" value={d.zip} onChange={(v) => set('zip', v)} disabled={!edit} />
          <TextField label="Ort" value={d.city} onChange={(v) => set('city', v)} disabled={!edit} />
          <TextField label="Land" value={d.country} onChange={(v) => set('country', v)} disabled={!edit} />
        </div>
        <TextField label="Ansprechperson" value={d.contactName} onChange={(v) => set('contactName', v)} disabled={!edit} />
        <div className="grid grid-cols-2 gap-2">
          <TextField label="E-Mail" type="email" value={d.contactEmail} onChange={(v) => set('contactEmail', v)} disabled={!edit} />
          <TextField label="Telefon" value={d.contactPhone} onChange={(v) => set('contactPhone', v)} disabled={!edit} />
        </div>
        <div className="sm:col-span-2">
          <span className="mb-1 block text-xs font-semibold text-slate-700">Frühere Namen / Aliase (Schreibweisen aus Altdaten)</span>
          <div className="flex flex-wrap gap-1.5" data-testid="sup-aliases">
            {d.aliases.map((a, i) => <span key={a + i} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs">{a}{edit && <button type="button" aria-label={`Alias ${a} entfernen`} onClick={() => set('aliases', d.aliases.filter((_, j) => j !== i))}><LuX /></button>}</span>)}
            {edit && <input value={alias} onChange={(e) => setAlias(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addAlias(); } }} onBlur={addAlias} placeholder="Alias + Enter" className="min-w-[160px] rounded-full border border-slate-200 px-3 py-1 text-xs" data-testid="sup-alias-input" />}
          </div>
        </div>
        <div className="sm:col-span-2"><TextField label="Notiz" multiline rows={2} value={d.note} onChange={(v) => set('note', v)} disabled={!edit} /></div>
      </div>
      <div className="mt-3 flex gap-2">
        <Btn icon={<LuCheck />} disabled={!edit} onClick={saveIt} data-testid="sup-save">Speichern</Btn>
        <Btn variant="ghost" onClick={() => (onDone ? onDone() : go('/lieferanten'))}>Abbrechen</Btn>
      </div>
    </Card>
  );
}

function AssignCard({ s, edit }: { s: AppState; edit: boolean }) {
  const open = useMemo(() => openSupplierTexts(s), [s]);
  const act = (s.suppliers ?? []).filter((x) => x.active).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const opts = act.map((x) => ({ value: x.id, label: supplierLabel(x) }));
  const [pick, setPick] = useState<Record<string, string>>({});
  const [from, setFrom] = useState(''); const [into, setInto] = useState(''); const [ask, setAsk] = useState(false);
  const fromS = act.find((x) => x.id === from);
  return (
    <div className="space-y-4">
      <Card title="Zuordnungshilfe: Freitexte ohne Lieferant" icon={<LuLink2 />}>
        <p className="text-xs text-slate-600">Gleiche Schreibweisen sind zusammengefasst (Rechtsform, Groß-/Kleinschreibung und Satzzeichen zählen nicht). Beim Zuordnen wird der Text als Alias übernommen – künftige Einträge erkennt die App dann von selbst. Unterschriebene Maßprotokolle und freigegebene 8D bleiben unverändert und zählen über den Alias.</p>
        {!open.length ? <div className="mt-3"><Empty>Alle Lieferanten-Texte sind zugeordnet.</Empty></div> : (
          <ul className="mt-3 divide-y divide-slate-100" data-testid="sup-open-texts">
            {open.map((o) => {
              const sel = pick[o.key] ?? o.suggestion?.id ?? '';
              return (
                <li key={o.key} className="grid items-end gap-2 py-2 sm:grid-cols-[1fr_260px_auto]" data-open-text={o.text}>
                  <div>
                    <div className="font-semibold text-slate-900">„{o.text}“{o.variants.length > 1 && <span className="ml-1 text-xs font-normal text-slate-500">(auch {o.variants.filter((v) => v !== o.text).map((v) => `„${v}“`).join(', ')})</span>}</div>
                    <div className="text-xs text-slate-600">{usageText(o.count)}{o.open < o.total ? ` · ${o.total - o.open} davon versiegelt` : ''}</div>
                    {o.suggestion && <span data-suggestion className="mt-0.5 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">Vorschlag (ungeprüft): {o.suggestion.name}</span>}
                  </div>
                  <SelectField label="Lieferant" value={sel} options={opts} onChange={(v) => setPick((p) => ({ ...p, [o.key]: v }))} disabled={!edit} />
                  <Btn small icon={<LuCheck />} disabled={!edit || !sel} data-testid="sup-assign" onClick={() => res(actSuppliers.assign(o.text, sel))}>Prüfen &amp; zuordnen</Btn>
                </li>
              );
            })}
          </ul>
        )}
        {edit && open.length > 0 && <div className="mt-2 text-xs text-slate-500">Lieferant fehlt? <Link to="/lieferanten/neu" className="font-semibold text-brand-700">Neu anlegen</Link> und danach zuordnen.</div>}
      </Card>
      <Card title="Doppelte Lieferanten zusammenführen" icon={<LuCombine />}>
        <p className="text-xs text-slate-600">Der erste Lieferant wird deaktiviert; sein Name und seine Aliase wandern zum zweiten, alle offenen Verweise werden umgehängt. Nicht umkehrbar über diesen Knopf – der Audit-Trail hält alles fest.</p>
        <div className="mt-2 grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <SelectField label="Doppelt angelegt (wird deaktiviert)" value={from} options={opts} onChange={(v) => { setFrom(v); setAsk(false); }} disabled={!edit} />
          <SelectField label="Zusammenführen in" value={into} options={opts.filter((o) => o.value !== from)} onChange={(v) => { setInto(v); setAsk(false); }} disabled={!edit} />
          <Btn icon={<LuCombine />} disabled={!edit || !from || !into || from === into || ask} data-testid="sup-merge" onClick={() => setAsk(true)}>Zusammenführen</Btn>
        </div>
        {ask && fromS && (
          <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm" data-testid="sup-merge-confirm">
            <p>„<b>{fromS.name}</b>“ wird deaktiviert und in „<b>{act.find((x) => x.id === into)?.name}</b>“ zusammengeführt. Wirklich?</p>
            <div className="mt-2 flex gap-2">
              <Btn small icon={<LuCheck />} data-testid="sup-merge-yes" onClick={() => { if (res(actSuppliers.merge(from, into))) { setFrom(''); setInto(''); } setAsk(false); }}>Ja, zusammenführen</Btn>
              <Btn small variant="ghost" onClick={() => setAsk(false)}>Abbrechen</Btn>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

function ImportCard({ edit }: { edit: boolean }) {
  const s = useStore((x) => x);
  const [file, setFile] = useState<{ name: string; rows: string[][] } | null>(null);
  const [filter, setFilter] = useState<'alle' | 'neu' | 'geaendert' | 'fehler'>('alle');
  const load = (name: string, t: string) => setFile({ name, rows: parseCsv(t) });
  const map = useMemo(() => mapSupplierHeader(file?.rows[0] ?? []), [file]);
  const plan: SupplierImportPlan | null = useMemo(() => (file ? planSupplierImport(file.rows.slice(1), map, file.name, s) : null), [file, map, s]);
  const lines = plan?.lines.filter((l) => filter === 'alle' || l.kind === filter) ?? [];
  const ok = plan ? plan.count.neu + plan.count.geaendert : 0;
  return (
    <Card title={`Lieferanten aus ${erpName()} importieren (CSV)`} icon={<LuFileSpreadsheet />}>
      <p className="text-xs text-slate-600">Spalten werden über die Überschrift erkannt: {SUPPLIER_FIELDS.map((f) => f.label).join(', ')}. Mehrere Aliase mit „|“ trennen. Abgleich über die Nummer, sonst über Name/Alias. Ändert sich bei gleicher Nummer der Name, wird der alte Name zum Alias. Lieferanten, die in der Datei fehlen, werden <b>nicht</b> deaktiviert. Übernommen wird nur ganz oder gar nicht.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <label className={cx('inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold text-white', edit ? 'cursor-pointer bg-brand-600' : 'bg-slate-300')}><LuFileSpreadsheet /> CSV auswählen<input type="file" accept=".csv,text/csv,.txt" className="hidden" disabled={!edit} data-testid="sup-file" onChange={async (e) => { const f = e.target.files?.[0]; if (f) load(f.name, await f.text()); e.target.value = ''; }} /></label>
        <Btn small variant="ghost" disabled={!edit} onClick={() => load('Beispiel.csv', SUPPLIER_TEMPLATE)} data-testid="sup-sample">Beispiel laden</Btn>
        <Btn small variant="ghost" onClick={() => download('Vorlage_Lieferanten.csv', '﻿' + SUPPLIER_TEMPLATE, 'text/csv')}>Vorlage herunterladen</Btn>
      </div>
      {!edit && <div className="mt-2"><Notice kind="info">Importieren dürfen Host, Administrator und QM-Leitung.</Notice></div>}
      {file && plan && (
        <div className="mt-3 space-y-3">
          <p className="text-xs text-slate-600"><b>{file.name}</b> · {plan.lines.length} Zeilen · erkannte Spalten: {SUPPLIER_FIELDS.filter((f) => map[f.key] !== undefined).map((f) => f.label).join(', ') || 'keine'}</p>
          {map.name === undefined && map.nr === undefined && <Notice kind="err">Spalte fehlt: Name oder Nummer.</Notice>}
          <div className="flex flex-wrap gap-1.5" data-testid="sup-import-count">
            {([['alle', `Alle ${plan.lines.length}`], ['neu', `Neu ${plan.count.neu}`], ['geaendert', `Geändert ${plan.count.geaendert}`], ['fehler', `Fehler ${plan.count.fehler}`]] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setFilter(k)} className={cx('rounded-full px-3 py-1 text-xs font-semibold', filter === k ? 'bg-slate-800 text-white' : k === 'fehler' && plan.count.fehler ? 'bg-red-50 text-red-800' : k === 'neu' ? 'bg-emerald-50 text-emerald-800' : k === 'geaendert' ? 'bg-sky-50 text-sky-800' : 'bg-slate-100 text-slate-700')}>{l}</button>
            ))}
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600">Unverändert {plan.count.gleich}</span>
          </div>
          <div className="max-h-80 overflow-y-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs" data-testid="sup-import-preview">
              <thead className="sticky top-0 bg-slate-50 text-[10px] uppercase text-slate-500"><tr><th className="px-2 py-1.5">Zeile</th><th className="px-2">Status</th><th className="px-2">Lieferant</th><th className="px-2">Hinweis</th></tr></thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.row} className="border-t border-slate-100" data-kind={l.kind}>
                    <td className="px-2 py-1 font-mono">{l.row}</td>
                    <td className="px-2"><span className={cx('rounded px-1.5 py-0.5 text-[10px] font-bold', { neu: 'bg-emerald-100 text-emerald-800', geaendert: 'bg-sky-100 text-sky-800', gleich: 'bg-slate-100 text-slate-600', fehler: 'bg-red-100 text-red-800' }[l.kind])}>{{ neu: 'Neu', geaendert: 'Geändert', gleich: 'Unverändert', fehler: 'Fehler' }[l.kind]}</span></td>
                    <td className="px-2">{l.text}</td><td className="px-2 text-slate-600">{l.msg}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Btn icon={<LuUpload />} disabled={!edit || ok === 0 || plan.count.fehler > 0} data-testid="sup-import" onClick={() => { if (res(actSuppliers.applyImport(plan))) setFile(null); }}>{ok} Zeilen übernehmen</Btn>
            {plan.count.fehler > 0 && <span className="text-xs font-semibold text-red-700">Bitte erst die {plan.count.fehler} fehlerhaften Zeilen in der Datei korrigieren.</span>}
            <Btn small variant="ghost" onClick={() => setFile(null)}>Verwerfen</Btn>
          </div>
        </div>
      )}
    </Card>
  );
}

/** Rechte Spalte: regelbasierte Hinweise – immer als Entwurf, Übernahme nur per Klick */
function Assistant({ s, open }: { s: AppState; open: number }) {
  const list = s.suppliers ?? [];
  const esc = useMemo(() => kpisFor(s, yearRange()).filter((k) => k.level > 0), [s]);
  const noNr = list.filter((x) => x.active && !x.nr);
  const noContact = list.filter((x) => x.active && !x.contactEmail);
  return (
    <Card title="Assistent" icon={<LuSparkles className="text-amber-500" />}>
      <div className="space-y-2 text-sm">
        {esc.length > 0 && (
          <div data-suggestion className="rounded-xl border-2 border-dashed border-red-300 bg-red-50/60 p-2.5" data-testid="sup-ai-escalation">
            <span className="rounded bg-red-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-red-900">Hinweis (ungeprüft)</span>
            <p className="mt-1 text-xs">Wiederholfehler: {esc.map((k) => `${k.supplier.name} (Stufe ${k.level})`).join(', ')}. Vorschlag laut Regel: {LEVEL_TEXT[esc[0].level as 1 | 2 | 3]}. <Link to="/lieferanten/controlling" className="font-semibold text-brand-700">Zum Controlling</Link></p>
          </div>
        )}
        {!esc.length && !open && !noNr.length && !noContact.length && <p className="text-xs text-slate-600">Keine Auffälligkeiten im Lieferantenstamm.</p>}
        {open > 0 && (
          <div data-suggestion className="rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/60 p-2.5">
            <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-amber-900">Hinweis (ungeprüft)</span>
            <p className="mt-1 text-xs">{open} Lieferanten-Texte ohne Verweis – sie fehlen sonst in PPM, Bewertung und Kosten. <Link to="/lieferanten/zuordnung" className="font-semibold text-brand-700">Zur Zuordnungshilfe</Link></p>
          </div>
        )}
        {noNr.length > 0 && <Notice kind="info">Ohne {erpName()}-Nummer: {noNr.map((x) => x.name).join(', ')}. Der CSV-Import gleicht dann nur über den Namen ab.</Notice>}
        {noContact.length > 0 && <Notice kind="info">Ohne E-Mail der Ansprechperson: {noContact.map((x) => x.name).join(', ')}.</Notice>}
      </div>
    </Card>
  );
}

// ---------- Reklamationscontrolling, PPM, Wiederholfehler (AP 3b) ----------
type Range = { key: string; label: string; from: string; to: string };
const yearRange = (y = Number(todayISO().slice(0, 4))): Range => ({ key: `j${y}`, label: `Jahr ${y}`, from: `${y}-01-01`, to: `${y}-12-31` });
function ranges(): Range[] {
  const t = todayISO(); const y = Number(t.slice(0, 4));
  const d = new Date(`${t}T12:00:00Z`); d.setUTCFullYear(d.getUTCFullYear() - 1); d.setUTCDate(d.getUTCDate() + 1);
  return [yearRange(y), { key: 'r12', label: 'Letzte 12 Monate', from: d.toISOString().slice(0, 10), to: t }, yearRange(y - 1)];
}
const kpisFor = (s: AppState, r: Range) => supplierKpis({ suppliers: s.suppliers ?? [], orders: s.orders, defects: s.defects, reports: s.reports, from: r.from, to: r.to, today: todayISO(), rules: s.supplierRules ?? rulesOf() });
const fmtPpm = (n: number | null) => (n === null ? '–' : n.toLocaleString('de-AT'));
const fmtPct = (n: number | null) => (n === null ? '–' : `${Math.round(n * 100)} %`);
const LEVEL_CLS = ['', 'bg-amber-100 text-amber-900', 'bg-orange-200 text-orange-900', 'bg-red-600 text-white'];
const LevelBadge = ({ l }: { l: number }) => (l ? <span className={cx('rounded px-1.5 py-0.5 text-[10px] font-extrabold', LEVEL_CLS[l])}>Stufe {l}</span> : <span className="text-xs text-slate-400">–</span>);

function Controlling({ s, edit }: { s: AppState; edit: boolean }) {
  const rs = ranges(); const [rk, setRk] = useState(rs[0].key); const r = rs.find((x) => x.key === rk) ?? rs[0];
  const list = useMemo(() => kpisFor(s, r), [s, r]);
  const tot = kpiTotals(list);
  const rule = s.supplierRules?.repeat ?? rulesOf().repeat;
  const rating = s.supplierRules?.rating ?? DEFAULT_RATING;
  const hits = list.flatMap((k) => k.repeats.map((h) => ({ k, h })));
  const defNr = new Map(s.defects.map((d) => [d.id, d.nr]));
  return (
    <div className="space-y-4">
      <Card title={<>Reklamationscontrolling & PPM <Hint term="ppm" className="ml-1 align-middle" /></>} icon={<LuChartColumn />} right={
        <select aria-label="Zeitraum" value={rk} onChange={(e) => setRk(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1 text-sm" data-testid="sup-range">{rs.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select>}>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5" data-testid="sup-totals">
          {([['PPM gesamt', fmtPpm(tot.ppm)], ['Gelieferte Teile', tot.deliveredQty.toLocaleString('de-AT')], ['Reklamationen', `${tot.complaints} (${tot.open} offen)`], ['Liefertreue', fmtPct(tot.onTimeRate)], ['Eskaliert', String(tot.escalated)]] as const).map(([l, v]) => (
            <div key={l} className="rounded-xl bg-slate-50 p-2.5"><div className="text-[11px] font-semibold text-slate-500">{l}</div><div className="text-lg font-bold text-slate-900">{v}</div></div>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-slate-500">PPM = n.i.O.-Teile ÷ gelieferte Teile × 1 000 000 (nur Lieferungen in Stück; Eingang laut Wareneingang). Reklamationen = Fehlermeldungen mit diesem Lieferanten, nach Meldedatum. Liefertreue aus dem Feld „termingerecht“. Audit = Erfüllungsgrad des letzten freigegebenen Lieferantenaudits bis Zeitraumende (höchstens {AUDIT_VALID_YEARS} Jahre alt).</p>
        {!list.length ? <div className="mt-3"><Empty>Noch keine Lieferanten im Stamm.</Empty></div> : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm" data-testid="sup-kpi-table">
              <thead className="text-[10px] uppercase text-slate-500"><tr><th className="py-1.5 pr-2">Lieferant</th><th className="pr-2 text-right">Lieferungen</th><th className="pr-2 text-right">Teile</th><th className="pr-2 text-right">Reklam. (offen)</th><th className="pr-2 text-right">n.i.O.</th><th className="pr-2 text-right">PPM</th><th className="pr-2 text-right">Liefertreue</th><th className="pr-2 text-right">8D (offen)</th><th className="pr-2">Eskalation</th><th className="pr-2 text-right">Audit</th>{canAccess(s.role, 'kosten') && <th className="pr-2 text-right">Kosten weiterbel.</th>}<th>Bewertung</th></tr></thead>
              <tbody>
                {list.map((k) => (
                  <tr key={k.supplier.id} className="border-t border-slate-100" data-kpi={k.supplier.name}>
                    <td className="py-1.5 pr-2"><Link to={`/lieferanten/${k.supplier.id}`} className="font-semibold text-brand-700 hover:underline">{k.supplier.name}</Link>{!k.supplier.active && <span className="ml-1 text-[10px] text-slate-500">(deaktiviert)</span>}</td>
                    <td className="pr-2 text-right">{k.deliveries}</td>
                    <td className="pr-2 text-right">{k.deliveredQty.toLocaleString('de-AT')}{k.otherUnits ? <span className="text-[10px] text-slate-500"> +{k.otherUnits} andere Einh.</span> : ''}</td>
                    <td className="pr-2 text-right">{k.complaints} ({k.openComplaints})</td>
                    <td className="pr-2 text-right">{k.nioQty.toLocaleString('de-AT')}{k.withoutQty ? <span className="text-[10px] text-amber-700" title="Meldungen ohne Menge"> +{k.withoutQty} o. Menge</span> : ''}</td>
                    <td className="pr-2 text-right font-bold" data-ppm>{fmtPpm(k.ppm)}</td>
                    <td className="pr-2 text-right">{fmtPct(k.onTimeRate)}{k.onTimeKnown ? <span className="text-[10px] text-slate-500"> ({k.onTimeYes}/{k.onTimeKnown})</span> : ''}</td>
                    <td className="pr-2 text-right">{k.reports} ({k.openReports})</td>
                    <td className="pr-2"><LevelBadge l={k.level} /></td>
                    {(() => { const au = auditResultOf(k.supplier, r.to, s); return <>
                      <td className="pr-2 text-right" data-audit>{au ? <Link to={`/audit/${au.id}`} className="text-brand-700 hover:underline" title={`${au.nr} vom ${fmtDate(au.date)}`}>{au.pct} %</Link> : <span className="text-xs text-slate-400">–</span>}</td>
                      {canAccess(s.role, 'kosten') && <td className="pr-2 text-right" data-cost>{(() => { const ids = new Set(k.defectIds); const v = costsOf(s).filter((c) => !c.removed && c.chargeable && c.date >= r.from && c.date <= r.to && (c.supplierId === k.supplier.id || ids.has(c.refId))).reduce((a, c) => a + c.amount, 0); return v ? eur(v) : <span className="text-xs text-slate-400">–</span>; })()}</td>}
                      <td><ClassBadge r={rate(k, au?.pct ?? null, rating)} /></td></>; })()}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Card title={`Wiederholfehler (letzte ${rule.days} Tage)`} icon={<LuSiren />}>
        {!hits.length ? <Empty>Keine Wiederholfehler nach der aktuellen Regel.</Empty> : (
          <ul className="divide-y divide-slate-100" data-testid="sup-repeats">
            {hits.map(({ k, h }) => (
              <li key={k.supplier.id + h.errorType} className="py-2" data-repeat={`${k.supplier.name}|${h.errorType}`}>
                <div className="flex flex-wrap items-center gap-2"><LevelBadge l={h.level} /><b>{k.supplier.name}</b><span>· {h.errorType}: {h.n}× (Schwelle {h.threshold}{h.critical ? ', kritisch' : ''})</span><span className="text-xs text-slate-500">{fmtDate(h.first)} – {fmtDate(h.last)}</span></div>
                <div className="mt-0.5 text-xs text-slate-700"><EscalateBtn x={k.supplier} text={`${LEVEL_TEXT[h.level as 1 | 2 | 3]} – ${h.errorType} ${h.n}×`} s={s} /> {LEVEL_TEXT[h.level as 1 | 2 | 3]} · Meldungen: {h.defectIds.map((id, i) => <span key={id}>{i ? ', ' : ''}<Link to={`/fehler/${id}`} className="font-semibold text-brand-700">{defNr.get(id) ?? id.slice(0, 8)}</Link></span>)}</div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <RuleCard rule={rule} edit={edit} />
      <RatingCard rule={rating} edit={edit} />
    </div>
  );
}

function RuleCard({ rule, edit }: { rule: RepeatRule; edit: boolean }) {
  const [d, setD] = useState({ days: String(rule.days), count: String(rule.count), criticalCount: String(rule.criticalCount), types: rule.criticalTypes.join(', '), blocked: rule.blockedCritical });
  const save = () => res(actSuppliers.saveRepeatRule({ days: Number(d.days), count: Number(d.count), criticalCount: Number(d.criticalCount), criticalTypes: d.types.split(',').map((t) => t.trim()).filter(Boolean), blockedCritical: d.blocked }));
  return (
    <Card title="Regel für Wiederholfehler (je Firma)" icon={<LuSettings />}>
      <p className="text-xs text-slate-600">Gleiche Fehlerart beim selben Lieferanten – Stufe 1 bei erreichter Schwelle (8D anfordern), Stufe 2 bei weiteren Fehlern (Eskalationsgespräch/Audit), Stufe 3 ab doppelter Schwelle (Liefersperre prüfen).</p>
      <div className="mt-2 grid gap-3 sm:grid-cols-4" data-testid="sup-rule">
        <TextField label="Zeitraum (Tage)" type="number" min="7" max="730" value={d.days} onChange={(v) => setD({ ...d, days: v })} disabled={!edit} />
        <TextField label="Anzahl" type="number" min="2" max="20" value={d.count} onChange={(v) => setD({ ...d, count: v })} disabled={!edit} />
        <TextField label="Anzahl bei kritischen Fehlern" type="number" min="1" value={d.criticalCount} onChange={(v) => setD({ ...d, criticalCount: v })} disabled={!edit} />
        <TextField label="Kritische Fehlerarten (mit Komma)" value={d.types} onChange={(v) => setD({ ...d, types: v })} disabled={!edit} placeholder="z. B. Riss, Maßabweichung" />
      </div>
      <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={d.blocked} disabled={!edit} onChange={(e) => setD({ ...d, blocked: e.target.checked })} data-testid="sup-rule-blocked" /> Meldungen mit Sofort-Sperre gelten als kritisch</label>
      <div className="mt-3"><Btn icon={<LuCheck />} disabled={!edit} onClick={save} data-testid="sup-rule-save">Regel speichern</Btn>{!edit && <span className="ml-2 text-xs text-slate-500">Ändern dürfen Host, Administrator und QM-Leitung.</span>}</div>
    </Card>
  );
}

/** Kennzahlen des laufenden Jahres in der Lieferanten-Akte */
function SupplierYear({ x, s }: { x: Supplier; s: AppState }) {
  const r = yearRange();
  const k: SupplierKpi | undefined = useMemo(() => kpisFor(s, r).find((y) => y.supplier.id === x.id), [s, x.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!k) return null;
  return (
    <div className="mt-2 rounded-xl bg-slate-50 p-2.5 text-sm" data-testid="sup-year">
      <div className="text-[11px] font-bold uppercase text-slate-500">{r.label}</div>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        <span>PPM <b>{fmtPpm(k.ppm)}</b></span><span>Lieferungen <b>{k.deliveries}</b></span><span>Reklamationen <b>{k.complaints}</b> ({k.openComplaints} offen)</span>
        <span>Liefertreue <b>{fmtPct(k.onTimeRate)}</b></span><span>8D <b>{k.reports}</b> ({k.openReports} offen)</span><span>Eskalation <LevelBadge l={k.level} /></span>
      </div>
      {k.repeats.map((h) => <div key={h.errorType} className="mt-1 text-xs text-red-800">Wiederholfehler {h.errorType}: {h.n}× – {LEVEL_TEXT[h.level as 1 | 2 | 3]}</div>)}
    </div>
  );
}

// ---------- A/B/C-Bewertung und Jahres-Scorecard (AP 3c) ----------
const CLASS_CLS: Record<string, string> = { A: 'bg-emerald-600 text-white', B: 'bg-amber-400 text-amber-950', C: 'bg-red-600 text-white' };
function ClassBadge({ r }: { r: Pick<RatingResult, 'class' | 'total' | 'missing'> }) {
  if (!r.class) return <span className="text-xs text-slate-400" title="Keine Kennzahlen im Zeitraum">nicht bewertbar</span>;
  return <span className="inline-flex items-center gap-1" title={r.missing.length ? `Ohne ${r.missing.map((m) => ({ quality: 'Qualität', audit: 'Audit', delivery: 'Liefertreue' })[m]).join(', ')} – Gewicht verteilt` : undefined}>
    <span className={cx('rounded px-1.5 py-0.5 text-[11px] font-extrabold', CLASS_CLS[r.class])} data-class={r.class}>{r.class}</span><span className="text-xs text-slate-600">{String(r.total).replace('.', ',')}</span></span>;
}

function RatingCard({ rule, edit }: { rule: RatingRule; edit: boolean }) {
  const [d, setD] = useState<Record<keyof RatingRule, string>>(() => Object.fromEntries(Object.entries(rule).map(([k, v]) => [k, String(v)])) as Record<keyof RatingRule, string>);
  const set = (k: keyof RatingRule) => (v: string) => setD({ ...d, [k]: v });
  const sum = Number(d.wQuality) + Number(d.wAudit) + Number(d.wDelivery);
  const save = () => res(actSuppliers.saveRatingRule(Object.fromEntries(Object.entries(d).map(([k, v]) => [k, Number(v)])) as unknown as RatingRule));
  return (
    <Card title="A/B/C-Bewertung (je Firma)" icon={<LuAward />}>
      <p className="text-xs text-slate-600">Gesamtpunkte = gewichteter Mittelwert aus Qualität (PPM), Audit und Liefertreue. Fehlt ein Kriterium (z. B. noch kein Audit), verteilt sich sein Gewicht anteilig auf die übrigen.</p>
      <div className="mt-2 grid gap-3 sm:grid-cols-3" data-testid="sup-rating">
        <TextField label="Gewicht Qualität/PPM (%)" type="number" value={d.wQuality} onChange={set('wQuality')} disabled={!edit} />
        <TextField label="Gewicht Audit (%)" type="number" value={d.wAudit} onChange={set('wAudit')} disabled={!edit} />
        <TextField label="Gewicht Liefertreue (%)" type="number" value={d.wDelivery} onChange={set('wDelivery')} disabled={!edit} hint={sum === 100 ? 'Summe 100 %' : `Summe ${sum} % – muss 100 % sein`} />
        <TextField label="PPM bis … = 100 Punkte" type="number" value={d.ppmGood} onChange={set('ppmGood')} disabled={!edit} />
        <TextField label="PPM ab … = 0 Punkte" type="number" value={d.ppmBad} onChange={set('ppmBad')} disabled={!edit} />
        <div className="grid grid-cols-2 gap-2"><TextField label="A ab Punkten" type="number" value={d.aMin} onChange={set('aMin')} disabled={!edit} /><TextField label="B ab Punkten" type="number" value={d.bMin} onChange={set('bMin')} disabled={!edit} /></div>
      </div>
      <div className="mt-3"><Btn icon={<LuCheck />} disabled={!edit} onClick={save} data-testid="sup-rating-save">Bewertung speichern</Btn></div>
    </Card>
  );
}

/** Lieferanten-Akte: Bewertung je Jahr, Freigabe der Scorecard, frühere Versionen mit Siegel */
function ScorecardBox({ x, s, edit }: { x: Supplier; s: AppState; edit: boolean }) {
  const now = Number(todayISO().slice(0, 4));
  const [year, setYear] = useState(now - (todayISO().slice(5) < '03-01' ? 1 : 0));
  const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false);
  const live = useMemo(() => scorecardSnapFor(x, year, s), [x, year, s]);
  const cards = scorecardsOf(x.id).filter((c) => c.year === year);
  const release = async () => { setBusy(true); const r = await actSuppliers.releaseScorecard(x.id, year, reason); setBusy(false); if (res(r)) setReason(''); };
  return (
    <div className="mt-3 rounded-xl border border-slate-200 p-3" data-testid="sup-scorecard">
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-sm">Jahres-Scorecard</b>
        <select aria-label="Jahr" value={year} onChange={(e) => setYear(Number(e.target.value))} className="rounded-lg border border-slate-200 px-2 py-1 text-sm" data-testid="sup-sc-year">{[now, now - 1, now - 2].map((y) => <option key={y} value={y}>{y}</option>)}</select>
        <span className="text-xs text-slate-500">Live-Stand:</span><ClassBadge r={live.rating} />
        <span className="text-xs text-slate-500">Qualität {live.rating.quality ?? '–'} · Audit {live.rating.audit ?? '–'}{live.audit ? <> (<Link to={`/audit/${live.audit.id}`} className="text-brand-700">{live.audit.nr}</Link>)</> : ''} · Liefertreue {live.rating.delivery ?? '–'}</span>
      </div>
      {cards.length > 0 && (
        <ul className="mt-2 space-y-1 text-xs" data-testid="sup-sc-list">
          {cards.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">Version {c.version}</span><ClassBadge r={{ class: c.cls, total: c.score, missing: c.snap.rating.missing }} />
              <span className="text-slate-500">{fmtDate(c.releasedAt)} · {c.by}{c.reason ? ` · Grund: ${c.reason}` : ''}</span>
              <span className={cx('inline-flex items-center gap-1 font-semibold', scorecardSealOk(c) ? 'text-emerald-700' : 'text-red-700')} data-testid="sup-sc-seal"><LuShieldCheck /> {scorecardSealOk(c) ? 'Siegel gültig' : 'Siegel ungültig'}</span>
              <Link to={`/lieferanten/${c.id}/scorecard`} className="inline-flex items-center gap-1 font-semibold text-brand-700"><LuFileDown /> Scorecard (PDF)</Link>
            </li>
          ))}
        </ul>
      )}
      {edit && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          {cards.length > 0 && <div className="min-w-[260px] flex-1"><TextField label="Begründung für neue Version" required value={reason} onChange={setReason} /></div>}
          <Btn small icon={<LuShieldCheck />} disabled={busy || (cards.length > 0 && !reason.trim())} onClick={release} data-testid="sup-sc-release">Scorecard {year} prüfen &amp; freigeben</Btn>
        </div>
      )}
    </div>
  );
}

/** Druckansicht einer freigegebenen Scorecard (über Browser „Als PDF speichern“) */
export function ScorecardPrint({ id }: { id: string }) {
  const s = useStore((x) => x);
  const c: SupplierScorecard | undefined = (s.supplierScorecards ?? []).find((y) => y.id === id);
  if (!c) return <Empty>Scorecard nicht gefunden.</Empty>;
  const d = c.snap; const k = d.kpi; const r = d.rating;
  const T = 'border border-slate-300 px-2 py-1 align-top';
  const row = (t: string, v: string) => <tr key={t}><td className={T + ' w-64 font-semibold'}>{t}</td><td className={T}>{v}</td></tr>;
  const pts = (v: number | null) => (v === null ? 'keine Daten – Gewicht verteilt' : `${String(v).replace('.', ',')} Punkte`);
  return (
    <PrintDoc docType="Lieferanten-Scorecard" docNo={`${d.supplier.nr || d.supplier.name}-${c.year}-V${c.version}`} title={`Scorecard ${c.year} · ${d.supplier.name}`} subtitle={`Zeitraum ${fmtDate(d.from)} – ${fmtDate(d.to)}`}
      status="freigegeben" rev={c.version} created={{ by: c.by, at: c.releasedAt }} released={{ by: c.by, at: c.releasedAt, hash: c.hash }} validFrom={new Date(c.releasedAt).toLocaleDateString('sv-SE')} classification="vertraulich – an den Lieferanten"
      back={{ to: `/lieferanten/${c.supplierId}`, label: 'Zurück zum Lieferanten' }}
      signatures={[{ role: 'Freigegeben (QM-Leitung)', name: c.by, at: c.releasedAt, electronic: true }]}
      meta={[['Lieferant', `${d.supplier.nr ? d.supplier.nr + ' – ' : ''}${d.supplier.name}`], ['Siegel', scorecardSealOk(c) ? `gültig · SHA-256 ${c.hash.slice(0, 16)}…` : 'UNGÜLTIG'], ...(c.reason ? [['Grund der Version', c.reason] as [string, string]] : [])]}>
      <DocSection k="1" title={`Ergebnis: Klasse ${r.class ?? '–'}${r.total !== null ? ` (${String(r.total).replace('.', ',')} Punkte)` : ' – nicht bewertbar'}`}>
        <table className="w-full border-collapse text-[11px]"><tbody>
          {row(`Qualität / PPM (Gewicht ${r.weights.quality} %)`, pts(r.quality))}
          {row(`Audit (Gewicht ${r.weights.audit} %)`, pts(r.audit) + (d.audit ? ` – Lieferantenaudit ${d.audit.nr} vom ${fmtDate(d.audit.date)}, Erfüllungsgrad ${d.audit.pct} %` : ''))}
          {row(`Liefertreue (Gewicht ${r.weights.delivery} %)`, pts(r.delivery))}
          {row('Regel', `Vorgabe ${d.rule.wQuality}/${d.rule.wAudit}/${d.rule.wDelivery} % · PPM bis ${d.rule.ppmGood} = 100, ab ${d.rule.ppmBad} = 0 Punkte · A ab ${d.rule.aMin}, B ab ${d.rule.bMin}`)}
        </tbody></table>
      </DocSection>
      <DocSection k="2" title="Kennzahlen">
        <table className="w-full border-collapse text-[11px]"><tbody>
          {row('Lieferungen / gelieferte Teile', `${k.deliveries} / ${k.deliveredQty.toLocaleString('de-AT')}${k.otherUnits ? ` (+${k.otherUnits} in anderen Einheiten)` : ''}`)}
          {row('n.i.O.-Teile / PPM', `${k.nioQty.toLocaleString('de-AT')} / ${k.ppm === null ? '–' : k.ppm.toLocaleString('de-AT')}`)}
          {row('Reklamationen (offen)', `${k.complaints} (${k.openComplaints})`)}
          {row('8D-Reports (offen)', `${k.reports} (${k.openReports})`)}
          {row('Liefertreue', k.onTimeRate === null ? 'nicht erfasst' : `${Math.round(k.onTimeRate * 100)} % (${k.onTimeYes} von ${k.onTimeKnown} termingerecht)`)}
          {row('Wiederholfehler', k.repeats.length ? k.repeats.map((h) => `${h.errorType} ${h.n}× (Stufe ${h.level})`).join(', ') : 'keine')}
        </tbody></table>
      </DocSection>
      <DocSection k="3" title="Reklamationen im Zeitraum">
        {d.defects.length ? <table className="w-full border-collapse text-[11px]"><thead><tr><th className={T + ' text-left'}>Nr.</th><th className={T + ' text-left'}>Datum</th><th className={T + ' text-left'}>Fehlerart</th><th className={T + ' text-right'}>Menge</th><th className={T + ' text-left'}>Status</th></tr></thead>
          <tbody>{d.defects.map((x) => <tr key={x.id}><td className={T}>{x.nr}</td><td className={T}>{fmtDate(x.date)}</td><td className={T}>{x.errorType}</td><td className={T + ' text-right'}>{x.qty ?? '–'}</td><td className={T}>{x.status === 'freigegeben' ? 'abgeschlossen' : 'offen'}</td></tr>)}</tbody></table> : <p className="text-[12px]">Keine.</p>}
      </DocSection>
    </PrintDoc>
  );
}

// ---------- Lieferanten-Akte und Verknüpfung CAPA ↔ 8D ↔ Lieferant (AP 3d) ----------
/** Ein-Klick-Maßnahme am Lieferanten (z. B. aus einer Eskalation); Frist 14 Tage, verantwortlich die angemeldete Person */
function EscalateBtn({ x, text, s }: { x: Supplier; text: string; s: AppState }) {
  const perm = usePerm();
  const exists = allMeasures(s).some((m) => m.refType === 'lieferant' && m.refId === x.id && !m.done && m.title === text);
  if (!perm.editCapa || !x.active) return null;
  return exists ? <span className="mr-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">Maßnahme offen</span>
    : <button type="button" className="mr-1 rounded bg-brand-700 px-2 py-0.5 text-[11px] font-bold text-white" data-testid="sup-escalate"
      onClick={() => { act.addMeasure({ refType: 'lieferant', refId: x.id, phase: 'Lieferant', title: text, owner: currentName() ?? 'QM-Leitung', due: addDays(14) }); toast('Maßnahme angelegt – im Maßnahmen-Cockpit und in der Lieferanten-Akte.'); }}>Maßnahme anlegen</button>;
}

function Akte({ x, s }: { x: Supplier; s: AppState }) {
  const perm = usePerm();
  const mine = (text?: string, id?: string) => resolveSupplier(text, id)?.id === x.id;
  const defects = s.defects.filter((d) => mine(d.supplier, d.supplierId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const defIds = new Set(defects.map((d) => d.id));
  const reports = s.reports.filter((r) => mine(r.supplier, r.supplierId) || defIds.has(r.defectId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const repIds = new Set(reports.map((r) => r.id));
  const audits = s.audits.filter((a) => isSupplierAudit(a) && auditOfSupplier(a, x, s.suppliers ?? [])).sort((a, b) => b.date.localeCompare(a.date));
  const audIds = new Set(audits.map((a) => a.id));
  const ms0 = allMeasures(s).filter((m) => (m.refType === 'lieferant' && m.refId === x.id) || (m.refType === '8d' && repIds.has(m.refId)));
  const ms = [...ms0, ...allMeasures(s).filter((m) => m.refType === 'audit' && audIds.has(m.refId))];
  const audNr = new Map(audits.map((a) => [a.id, a.nr]));
  const orders = s.orders.filter((o) => mine(o.supplier, o.supplierId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const protocols = s.protocols.filter((p) => mine(p.lieferant, p.supplierId));
  const risks = (s.risks ?? []).filter((r) => mine(r.supplier, r.supplierId));
  const [m, setM] = useState({ title: '', owner: currentName() ?? '', due: addDays(14) });
  const repNr = new Map(s.reports.map((r) => [r.id, r.nr]));
  const sec = (title: string, n: number, body: ReactNode, id: string) => (
    <details className="rounded-xl border border-slate-200 p-2.5" open={n > 0 && n <= 8} data-testid={`akte-${id}`}>
      <summary className="cursor-pointer text-sm font-semibold text-slate-800">{title} <span className="text-xs font-normal text-slate-500">({n})</span></summary>
      <div className="mt-2 text-sm">{n ? body : <span className="text-xs text-slate-500">Keine.</span>}</div>
    </details>
  );
  const li = 'flex flex-wrap items-center gap-x-2 py-0.5';
  return (
    <div className="mt-3 space-y-2" data-testid="sup-akte">
      <div className="text-[11px] font-bold uppercase text-slate-500">Lieferanten-Akte</div>
      {sec('Reklamationen / Fehlermeldungen', defects.length, <ul>{defects.slice(0, 50).map((d) => <li key={d.id} className={li}><Link to={`/fehler/${d.id}`} className="font-semibold text-brand-700">{d.nr}</Link><span className="text-xs text-slate-500">{fmtDate(d.createdAt)}</span><span>{d.errorType}</span>{d.qty !== null && <span className="text-xs">{d.qty} Stk.</span>}<span className={cx('text-xs font-semibold', d.status === 'freigegeben' ? 'text-emerald-700' : 'text-amber-700')}>{d.status === 'freigegeben' ? 'abgeschlossen' : 'offen'}</span>{!d.supplierId && <span className="text-[10px] text-slate-400">über Namen zugeordnet</span>}</li>)}</ul>, 'defects')}
      {sec('8D-Reports', reports.length, <ul>{reports.map((r) => { const open = ms.filter((y) => y.refType === '8d' && y.refId === r.id && !y.done).length; return <li key={r.id} className={li}><Link to={`/8d/${r.id}`} className="font-semibold text-brand-700">{r.nr}</Link><span>{r.title || '–'}</span><span className={cx('text-xs font-semibold', r.status === 'freigegeben' ? 'text-emerald-700' : 'text-amber-700')}>{r.status === 'freigegeben' ? 'freigegeben' : 'in Arbeit'}</span>{open > 0 && <span className="text-xs text-red-700">{open} Maßnahmen offen</span>}</li>; })}</ul>, '8d')}
      {sec('Maßnahmen (CAPA)', ms.length, <ul>{ms.map((y) => <li key={y.id} className={li}><span className="rounded bg-slate-800 px-1.5 text-[10px] font-bold text-white">{y.phase}</span>{y.refType === '8d' && <Link to={`/8d/${y.refId}`} className="text-xs font-semibold text-brand-700">{repNr.get(y.refId)}</Link>}{y.refType === 'audit' && <Link to={`/audit/${y.refId}`} className="text-xs font-semibold text-brand-700">{audNr.get(y.refId)}</Link>}<span className={y.done ? 'text-slate-500 line-through' : ''}>{y.title}</span><span className="text-xs text-slate-500">{y.owner} · {fmtDate(y.due)}</span>{!y.done && y.due < todayISO() && <span className="text-[10px] font-bold text-red-700">ÜBERFÄLLIG</span>}</li>)}<li className="pt-1"><Link to="/capa" className="text-xs font-semibold text-brand-700">Zum Maßnahmen-Cockpit</Link></li></ul>, 'capa')}
      {canAccess(perm.role, 'kosten') && (() => { const cs = costsOf(s).filter((c) => !c.removed && c.kind === 'fehler' && (c.supplierId === x.id || defIds.has(c.refId))); const ch = cs.filter((c) => c.chargeable);
        return sec(`Fehlerkosten (${eur(cs.reduce((a, c) => a + c.amount, 0))}, davon weiterbelastbar ${eur(ch.reduce((a, c) => a + c.amount, 0))})`, cs.length, <ul>{cs.slice(0, 50).map((c) => <li key={c.id} className={li}><span className="text-xs text-slate-500">{fmtDate(c.date)}</span><Link to={`/fehler/${c.refId}`} className="font-semibold text-brand-700">{s.defects.find((d) => d.id === c.refId)?.nr ?? '–'}</Link><span>{c.typeLabel}</span><b>{eur(c.amount)}</b>{c.chargeable ? <ClaimBadge c={c.claim} /> : <span className="text-[10px] text-slate-400">intern</span>}</li>)}<li className="pt-1"><Link to="/kosten/buchungen" className="text-xs font-semibold text-brand-700">Zu den Forderungen</Link></li></ul>, 'kosten'); })()}
      {sec('Lieferantenaudits', audits.length, <ul>{audits.map((a) => { const pct = answersPct(a.questions, a.answers); const dev = a.findings.filter((f) => f.kind === 'haupt' || f.kind === 'neben'); return <li key={a.id} className={li}><Link to={`/audit/${a.id}`} className="font-semibold text-brand-700">{a.nr}</Link><span className="text-xs text-slate-500">{fmtDate(a.date)}</span><span className={cx('text-xs font-semibold', a.status === 'abgeschlossen' ? 'text-emerald-700' : 'text-amber-700')}>{AUDIT_STATUS_LABEL[a.status]}</span>{pct !== null && <span className="text-xs">Erfüllungsgrad <b>{pct} %</b></span>}{dev.length > 0 && <span className="text-xs text-red-700">{dev.length} Abweichungen ({dev.filter((f) => !f.closedAt).length} offen)</span>}</li>; })}</ul>, 'audits')}
      {perm.editAudit && x.active && <div><Btn small variant="ghost" icon={<LuShieldCheck />} onClick={() => planSupplierAudit(x.id, x.name)} data-testid="sup-plan-audit">Lieferantenaudit planen</Btn></div>}
      {perm.editCapa && x.active && (
        <div className="grid items-end gap-2 rounded-xl bg-slate-50 p-2.5 sm:grid-cols-[1fr_180px_150px_auto]" data-testid="sup-measure-new">
          <TextField label="Neue Maßnahme am Lieferanten" value={m.title} onChange={(v) => setM({ ...m, title: v })} placeholder="z. B. 8D-Report anfordern, Eskalationsgespräch" />
          <TextField label="Verantwortlich" value={m.owner} onChange={(v) => setM({ ...m, owner: v })} />
          <TextField label="Frist" type="date" value={m.due} onChange={(v) => setM({ ...m, due: v })} />
          <Btn small icon={<LuPlus />} disabled={m.title.trim().length < 2 || !m.owner.trim() || !m.due} data-testid="sup-measure-add"
            onClick={() => { act.addMeasure({ refType: 'lieferant', refId: x.id, phase: 'Lieferant', title: m.title.trim(), owner: m.owner.trim(), due: m.due }); setM({ ...m, title: '' }); toast('Maßnahme angelegt.'); }}>Anlegen</Btn>
        </div>
      )}
      {sec('Prüfaufträge (Wareneingang)', orders.length, <ul>{orders.slice(0, 30).map((o) => <li key={o.id} className={li}><Link to={`/pruef/${o.id}`} className="font-semibold text-brand-700">{o.nr}</Link><span>{o.article}</span><span className="text-xs text-slate-500">{o.qty ?? '–'} {o.unit}</span>{o.result && <span className={cx('text-xs font-semibold', o.result === 'nio' ? 'text-red-700' : 'text-emerald-700')}>{o.result === 'nio' ? 'n.i.O.' : o.result === 'io' ? 'i.O.' : 'Sonderfreigabe'}</span>}{o.onTime !== undefined && <span className="text-xs">{o.onTime ? 'termingerecht' : 'verspätet'}</span>}</li>)}</ul>, 'orders')}
      {sec('Maßprotokolle', protocols.length, <ul>{protocols.map((p) => <li key={p.id} className={li}><Link to={`/mass/${p.id}`} className="font-semibold text-brand-700">{p.nr}</Link><span>{p.artBez}</span><span className="text-xs">{p.status === 'freigegeben' ? 'unterschrieben' : 'offen'}</span></li>)}</ul>, 'mass')}
      {sec('Risiken', risks.length, <ul>{risks.map((r) => <li key={r.id} className={li}><Link to={`/risiken/matrix/${r.id}`} className="font-semibold text-brand-700">{r.nr}</Link><span>{r.title}</span>{!r.active && <span className="text-xs text-slate-500">geschlossen</span>}</li>)}</ul>, 'risks')}
    </div>
  );
}

// ---------- Audit-Checkliste je Firma (AP 3e) ----------
/** Fragen der Lieferantenaudits: Gruppe, Frage, Hinweis, typische Nachweise; deaktivieren statt löschen, Reihenfolge = Reihenfolge im Audit */
function ChecklistCard({ edit, s }: { edit: boolean; s: AppState }) {
  const saved = checklistOf();
  const [rows, setRows] = useState<SupplierAuditItem[]>(() => saved.map((x) => ({ ...x })));
  const [showOff, setShowOff] = useState(false);
  const used = useMemo(() => {
    const m = new Map<string, number>();
    s.audits.filter(isSupplierAudit).forEach((a) => a.questions.forEach((q) => { if (q.id.startsWith('l-')) m.set(q.id.slice(2), (m.get(q.id.slice(2)) ?? 0) + 1); }));
    return m;
  }, [s.audits]);
  const dirty = JSON.stringify(rows) !== JSON.stringify(saved);
  const savedCodes = new Set(saved.map((x) => x.code));
  const set = (i: number, p: Partial<SupplierAuditItem>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const move = (i: number, d: -1 | 1) => { const j = i + d; if (j < 0 || j >= rows.length) return; const n = rows.slice(); [n[i], n[j]] = [n[j], n[i]]; setRows(n); };
  const groups = Array.from(new Set(rows.map((x) => x.group).filter(Boolean)));
  const add = () => setRows([...rows, { code: '', group: groups[groups.length - 1] ?? 'Allgemein', text: '', hint: '', evidence: '', active: true }]);
  const visible = rows.map((x, i) => ({ x, i })).filter(({ x }) => showOff || x.active || !savedCodes.has(x.code));
  const inp = 'w-full rounded-lg border border-slate-200 px-2 py-1 text-sm disabled:bg-slate-50';
  return (
    <Card title="Audit-Checkliste für Lieferantenaudits" icon={<LuClipboardList />} right={<label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={showOff} onChange={(e) => setShowOff(e.target.checked)} /> deaktivierte zeigen</label>}>
      <p className="text-xs text-slate-600">Eigene Fragen der Firma. Ein neues Lieferantenaudit übernimmt die aktiven Fragen in dieser Reihenfolge als Stand; spätere Änderungen gelten nur für neu geplante Audits. Fragen werden deaktiviert, nie gelöscht. Bewertung je Frage: konform 10, Verbesserungspotenzial 8, Nebenabweichung 4, Hauptabweichung 0 Punkte – der Erfüllungsgrad des freigegebenen Audits geht in die A/B/C-Bewertung ein.</p>
      {!rulesOf().checklist && <Notice kind="info">Startwerte – noch nicht für die Firma gespeichert.</Notice>}
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left text-sm" data-testid="sup-checklist">
          <thead className="text-[10px] uppercase text-slate-500"><tr><th className="py-1 pr-2">Gruppe</th><th className="pr-2">Frage</th><th className="pr-2">Worauf achten</th><th className="pr-2">Typische Nachweise</th><th className="pr-2">Aktiv</th><th /></tr></thead>
          <tbody>
            {visible.map(({ x, i }) => (
              <tr key={x.code || `neu-${i}`} className={cx('border-t border-slate-100 align-top', !x.active && 'opacity-60')} data-code={x.code || 'neu'}>
                <td className="w-40 py-1 pr-2"><input aria-label="Gruppe" list="sup-check-groups" className={inp} value={x.group} disabled={!edit} onChange={(e) => set(i, { group: e.target.value })} /><div className="mt-0.5 text-[10px] text-slate-400">{x.code || 'neu'}{used.get(x.code) ? ` · in ${used.get(x.code)} Audits` : ''}</div></td>
                <td className="min-w-[260px] pr-2"><textarea aria-label="Frage" rows={2} className={inp} value={x.text} disabled={!edit} onChange={(e) => set(i, { text: e.target.value })} /></td>
                <td className="min-w-[200px] pr-2"><textarea aria-label="Worauf achten" rows={2} className={inp} value={x.hint} disabled={!edit} onChange={(e) => set(i, { hint: e.target.value })} /></td>
                <td className="min-w-[160px] pr-2"><textarea aria-label="Typische Nachweise" rows={2} className={inp} value={x.evidence} disabled={!edit} onChange={(e) => set(i, { evidence: e.target.value })} /></td>
                <td className="pr-2 pt-2"><input type="checkbox" aria-label="Aktiv" checked={x.active} disabled={!edit} onChange={(e) => set(i, { active: e.target.checked })} /></td>
                <td className="whitespace-nowrap pt-1">{edit && <><button type="button" aria-label="nach oben" className="p-1 text-slate-500" onClick={() => move(i, -1)}><LuArrowUp /></button><button type="button" aria-label="nach unten" className="p-1 text-slate-500" onClick={() => move(i, 1)}><LuArrowDown /></button>
                  {!savedCodes.has(x.code) && <button type="button" aria-label="Neue Zeile verwerfen" className="p-1 text-red-600" onClick={() => setRows(rows.filter((_, j) => j !== i))}><LuX /></button>}</>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <datalist id="sup-check-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {edit && <Btn small variant="ghost" icon={<LuPlus />} onClick={add} data-testid="sup-check-add">Frage hinzufügen</Btn>}
        <Btn icon={<LuCheck />} disabled={!edit || !dirty} onClick={() => { if (res(actSuppliers.saveChecklist(rows))) setRows(checklistOf().map((x) => ({ ...x }))); }} data-testid="sup-check-save">Checkliste speichern</Btn>
        {edit && dirty && <Btn small variant="ghost" onClick={() => setRows(saved.map((x) => ({ ...x })))}>Verwerfen</Btn>}
        <span className="text-xs text-slate-500">{rows.filter((x) => x.active).length} aktive Fragen in {new Set(rows.filter((x) => x.active).map((x) => x.group)).size} Gruppen</span>
        {!edit && <span className="text-xs text-slate-500">Ändern dürfen Host, Administrator und QM-Leitung.</span>}
      </div>
    </Card>
  );
}
