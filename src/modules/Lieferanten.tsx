// Werkzeug „Lieferanten“ (AP 3a): Lieferantenstamm je Firma mit Aliasen/früheren Namen, CSV-Import aus dem ERP,
// Zuordnungshilfe für bestehende Freitexte und Zusammenführen doppelter Lieferanten. Nichts wird gelöscht.
'use client';
import { useMemo, useState } from 'react';
import { LuCheck, LuCombine, LuFileSpreadsheet, LuLink2, LuPencil, LuPlus, LuSearch, LuSparkles, LuTruck, LuUpload, LuX } from 'react-icons/lu';
import { ToolFrame } from '../components/ToolFrame';
import { Btn, Card, Empty, Notice, SelectField, TextField } from '../components/ui';
import {
  actSuppliers, canEditSuppliers, emptySupplier, mapSupplierHeader, MODULE_LABEL, openSupplierTexts, planSupplierImport, SUPPLIER_FIELDS, SUPPLIER_TEMPLATE,
  supplierLabel, supplierNorm, usageOf, type Res, type SupplierImportPlan, type SupplierInput, type SupplierModule,
} from '../lib/suppliers';
import { erpName } from '../lib/masterData';
import { download, parseCsv } from '../lib/pruefLogic';
import { go, Link } from '../lib/router';
import { useStore } from '../lib/store';
import { toast } from '../lib/toast';
import { cx } from '../lib/util';
import type { AppState, Supplier } from '../types';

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
  const tab = param === 'import' ? 'import' : param === 'zuordnung' ? 'zuordnung' : param === 'neu' ? 'neu' : 'liste';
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
        <Link to="/lieferanten/zuordnung" className={pill(tab === 'zuordnung')} data-testid="sup-tab-assign"><LuLink2 /> Zuordnungshilfe{open.length ? ` (${open.length})` : ''}</Link>
        <Link to="/lieferanten/import" className={pill(tab === 'import')} data-testid="sup-tab-import"><LuUpload /> CSV-Import aus {erpName()}</Link>
        {edit && <Btn small icon={<LuPlus />} onClick={() => go('/lieferanten/neu')} data-testid="sup-new">Neuer Lieferant</Btn>}
      </div>
      {sel ? <Detail key={sel.id} x={sel} s={s} edit={edit} />
        : tab === 'neu' ? <SupplierForm key="neu" edit={edit} />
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
        {row('Verwendet in', usageText(u))}{row('Herkunft', x.source === 'csv' ? `CSV-Import aus ${erpName()}` : 'manuell angelegt')}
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
  const noNr = list.filter((x) => x.active && !x.nr);
  const noContact = list.filter((x) => x.active && !x.contactEmail);
  return (
    <Card title="Assistent" icon={<LuSparkles className="text-amber-500" />}>
      <div className="space-y-2 text-sm">
        {!open && !noNr.length && !noContact.length && <p className="text-xs text-slate-600">Keine Auffälligkeiten im Lieferantenstamm.</p>}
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
