import { ProtocolCardRef } from '../components/Bridge';
import { SupplierPicker } from '../components/SupplierPicker';
import { AI_LABEL, aiMode } from '../lib/aiBackend';
import { useEffect, useMemo, useState } from 'react';
import { LuBookOpen, LuCheck, LuFileCheck, LuFileSpreadsheet, LuImage, LuListOrdered, LuLoader, LuPlus, LuRefreshCw, LuRotateCcw, LuRuler, LuScale, LuShieldCheck, LuSparkles, LuTrash2, LuTriangleAlert, LuX } from 'react-icons/lu';
import { DIMKIND_LABEL, MASS_TOOL_LABEL, type DimKind, type MassProtokoll, type MassRow, type NormTable } from '../types';
import { getState, useStore } from '../lib/store';
import { actP, protocolHash } from '../lib/pruefStore';
import { pruefenCloud } from '../lib/cloudWrite';
import { GENERAL_TOL_OPTIONS, download, evalRow, fmtNum, fmtTol, lookupTol, parseNum, protocolSummary } from '../lib/pruefLogic';
import { DEMO_NAME, DRAWING_CONTRACT, runDrawingAi } from '../lib/drawingAi';
import { blobToBase64, getFile } from '../lib/fileStore';
import { ModelCard } from './mass/MassModel';
import { Drawing, loadDemo } from './mass/MassDrawing';
import { isDxf } from '../lib/dxf/load';
import { exportFormMp01 } from '../lib/xlsxExport';
import { fileName } from '../lib/brand';
import { go, Link } from '../lib/router';
import { cx, fmtDate, fmtDateTime } from '../lib/util';
import { toast } from '../lib/toast';
import { Redirect } from '../components/Redirect';
import { ToolFrame } from '../components/ToolFrame';
import { Ampel, Btn, Card, Collapsible, Empty, LockBanner, Notice, SelectField, Stat, TextField } from '../components/ui';
import { ArticlePicker } from '../components/ArticlePicker';
import { refForText } from '../lib/articles';

import { pickOptions } from '../lib/picklists';

const STEPS: [string, string, string] = [
  'Erstellt das Maßprotokoll aus der Zeichnung: Bei DXF Bemaßungen, bei PDF Maßtexte anklicken (Ballon + Maßzeile), sonst liest die KI die Maße; fehlende Toleranzen ergänzt die App aus den Toleranztabellen (z. B. ISO 2768-m).',
  'Zeichnung (DXF/PDF/Bild) hochladen oder skizzieren, Ballons setzen und verschieben, Hinweise mit „Markieren“ eintragen, optional 3D-Modell (STL/STEP) anhängen, „Protokoll generieren“. Dann Ist-Scan (DXF der Messmaschine) hochladen, mit 2 Punkten oder Best-Fit ausrichten und messen – oder IST von Hand eintragen; Freigabe JA/NEIN.',
  'Abweichung und CONFORM/NON-CONFORM rechnet die App wie eure Excel-Formeln. Abschluss mit Unterschrift + SHA-256-Siegel (inkl. Ballons, Messwegen, Scans, Markierungen und 3D-Modell), Export in die Excel-Vorlage, Ergebnis fließt in den Prüfauftrag; n.i.O. wird zur gesperrten Fehlermeldung.',
];
const REL_LABEL: Record<string, string> = { io: 'JA', nio: 'NEIN', sonder: 'JA (Sonderfreigabe)' };

export function MassPage({ param }: { param?: string }) {
  if (param === 'normen') return <Redirect to="/normen" />;
  if (param) return <Editor id={param} />;
  return <List />;
}

// ---- Liste ---------------------------------------------------------------------------------
function List() {
  const role = useStore((s) => s.role);
  const all = useStore((s) => s.protocols);
  const orders = useStore((s) => s.orders);
  const rows = role === 'leser' ? all.filter((p) => p.status === 'freigegeben') : all;
  const canEdit = role === 'bearbeiter' || role === 'leitung';
  return (
    <ToolFrame title="Maßprotokoll" icon={<LuRuler />} steps={STEPS} subtitle="KI-Zeichnungsanalyse · Toleranz-Fallback aus den Toleranztabellen"
      headerExtra={<>
        {canEdit && <Btn icon={<LuPlus />} data-testid="new-protocol" onClick={() => { const p = actP.addProtocol(null); go(`/mass/${p.id}`); }}>Neues Maßprotokoll</Btn>}
        <Btn variant="secondary" icon={<LuBookOpen />} onClick={() => go('/normen')}>Toleranztabellen</Btn>
      </>}
      banner={role === 'leser' ? <LockBanner>Rolle <b>Leser</b>: nur abgeschlossene Protokolle im Lese-Modus.</LockBanner> : undefined}>
      <Card>
        {rows.length === 0 ? <Empty>Noch keine Maßprotokolle.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm" data-testid="protocols">
              <thead><tr className="border-b text-[11px] uppercase text-slate-500"><th className="py-2 pr-2">Nr.</th><th className="pr-2">Artikel</th><th className="pr-2">Zeichnung</th><th className="pr-2">Maße</th><th className="pr-2">Ergebnis</th><th>Status</th></tr></thead>
              <tbody>
                {rows.map((p) => {
                  const sm = protocolSummary(p);
                  const o = p.orderId ? orders.find((x) => x.id === p.orderId) : undefined;
                  return (
                    <tr key={p.id} className="cursor-pointer border-b border-slate-100 hover:bg-slate-50" onClick={() => go(`/mass/${p.id}`)} data-protocol={p.nr}>
                      <td className="py-2 pr-2 font-semibold"><Link to={`/mass/${p.id}`} className="rounded underline-offset-2 hover:underline" aria-label={`Maßprotokoll ${p.nr} öffnen`}>{p.nr}</Link></td>
                      <td className="pr-2"><div className="font-semibold text-slate-900">{p.artBez || '–'}</div><div className="text-[11px] text-slate-500">{p.artNr} · {p.lieferant}{o ? ` · ${o.nr}` : ''}</div></td>
                      <td className="pr-2 text-xs">{p.drawingNo || '–'}{p.drawingRev ? ` Ind. ${p.drawingRev}` : ''}<div className="text-[11px] text-slate-500">{p.generalTol}</div></td>
                      <td className="pr-2 text-xs">{sm.measured}/{sm.total}{sm.drafts ? <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] font-bold text-amber-800">{sm.drafts} KI-Entwurf</span> : null}</td>
                      <td className="pr-2 text-xs">{sm.measured ? (sm.nok ? <b className="text-red-600">{sm.nok} NON-CONFORM</b> : <b className="text-emerald-700">CONFORM</b>) : '–'}</td>
                      <td><Ampel status={p.status} label={STATUS_LABEL[p.status]} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </ToolFrame>
  );
}
const STATUS_LABEL: Record<string, string> = { offen: 'Vorgabe in Arbeit', in_arbeit: 'Messung', in_pruefung: 'In Prüfung', freigegeben: 'Abgeschlossen' };

// ---- Zahleneingabe (Komma oder Punkt, Speichern beim Verlassen) -----------------------------
function Num({ value, onCommit, disabled, label, className, signed }: { value: number | null; onCommit: (v: number | null) => void; disabled?: boolean; label: string; className?: string; signed?: boolean }) {
  const [v, setV] = useState(fmtNum(value, 4));
  const [bad, setBad] = useState(false);
  useEffect(() => setV(fmtNum(value, 4)), [value]);
  return (
    <input aria-label={label} inputMode="decimal" disabled={disabled} value={signed && value != null && value > 0 && v === fmtNum(value, 4) ? '+' + v : v}
      onChange={(e) => { setV(e.target.value.replace(/^\+/, '')); setBad(false); }}
      onBlur={() => { const t = v.trim(); const n = t ? parseNum(t) : null; if (t && n == null) { setBad(true); return; } if (n !== value) onCommit(n); }}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      className={cx('w-[4.6rem] rounded-lg border px-1.5 py-1 text-right font-mono text-[13px] disabled:border-transparent disabled:bg-transparent disabled:text-slate-800', bad ? 'border-red-400 bg-red-50' : 'border-slate-200', className)} />
  );
}
function Txt({ value, onCommit, disabled, label, className, placeholder }: { value: string; onCommit: (v: string) => void; disabled?: boolean; label: string; className?: string; placeholder?: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return <input aria-label={label} disabled={disabled} value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onCommit(v)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} className={cx('rounded-lg border border-slate-200 px-1.5 py-1 text-[13px] disabled:border-transparent disabled:bg-transparent', className)} />;
}

// ---- Editor --------------------------------------------------------------------------------
function Editor({ id }: { id: string }) {
  const p = useStore((s) => s.protocols.find((x) => x.id === id));
  const role = useStore((s) => s.role);
  const norms = useStore((s) => s.norms);
  const order = useStore((s) => (p?.orderId ? s.orders.find((o) => o.id === p.orderId) : undefined));
  const [checked, setChecked] = useState(false);
  const [reason, setReason] = useState('');
  const [verify, setVerify] = useState<boolean | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  if (!p) return <Empty>Maßprotokoll nicht gefunden. <Link to="/mass" className="font-semibold text-brand-700 underline">Zur Übersicht</Link></Empty>;
  if (role === 'leser' && p.status !== 'freigegeben') return <Empty>Nur abgeschlossene Protokolle sind für Leser sichtbar.</Empty>;
  const canEdit = role === 'bearbeiter' || role === 'leitung';
  const sealed = p.status === 'freigegeben';
  const vorgabe = canEdit && p.status === 'offen';
  const messung = canEdit && !sealed;
  const sm = protocolSummary(p);
  const drafts = p.rows.filter((r) => r.ai && !r.confirmed);
  const generalOpts = Array.from(new Set([...GENERAL_TOL_OPTIONS, ...norms.map((n) => (n.cls ? `${n.code}-${n.cls}` : n.code))]));
  const crit2Label = norms.find((n) => p.generalTol.startsWith(n.code) && n.crit2Label)?.crit2Label;
  const head = (k: keyof MassProtokoll) => (v: string) => actP.updateProtocol(p.id, { [k]: v } as Partial<MassProtokoll>);
  const exportX = async () => { const b = await exportFormMp01(p); download(`${fileName('Massprotokoll', p.nr, p.artNr || 'ohne-ArtNr', p.status === 'freigegeben' ? '' : 'ENTWURF')}.xlsx`, b, b.type); toast('Excel-Maßprotokoll erstellt.'); };
  const phase = sealed ? 5 : p.status === 'in_arbeit' ? 4 : drafts.length ? 2 : p.rows.length ? 3 : 1;

  return (
    <ToolFrame title={`${p.nr} · ${p.artBez || 'Maßprotokoll'}`} icon={<LuRuler />} steps={STEPS} back={{ to: '/mass', label: 'Maßprotokolle' }}
      subtitle={<>{p.artNr && `Art.-Nr. ${p.artNr} · `}{p.lieferant}{order && <> · Prüfauftrag <Link to={`/pruef/${order.id}`} className="font-semibold text-brand-700 underline">{order.nr}</Link></>}</>}
      status={p.status} statusLabel={STATUS_LABEL[p.status]} onExport={() => window.print()}
      headerExtra={<Btn variant="secondary" icon={<LuFileSpreadsheet />} onClick={exportX} disabled={!p.rows.length} data-testid="export-xlsx">Excel-Export</Btn>}
      audit={{ type: 'mass', id: p.id }}
      ai={<DrawingAi p={p} disabled={!vorgabe} />}
      banner={sealed ? <Notice kind="ok"><b>Abgeschlossen und versiegelt</b> von {p.signedBy} am {fmtDateTime(p.signedAt)} · SHA-256 <span className="font-mono">{p.hash.slice(0, 24)}…</span></Notice> : !canEdit ? <LockBanner>Nur Bearbeiter (QS/TE) oder QM-Leitung bearbeiten Maßprotokolle.</LockBanner> : undefined}>

      <ol className="no-print flex flex-wrap gap-1.5" aria-label="Ablauf" data-testid="mp-phase">
        {['Kopf & Zeichnung', 'KI-Entwurf prüfen', 'Protokoll generieren', 'Messen', 'Abschließen'].map((t, i) => (
          <li key={t} className={cx('flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold', i + 1 < phase ? 'bg-emerald-50 text-emerald-800' : i + 1 === phase ? 'bg-brand-600 text-white shadow' : 'bg-white text-slate-500 ring-1 ring-slate-200')}>{i + 1 < phase ? <LuCheck /> : <span className="text-[10px]">{i + 1}</span>}{t}</li>
        ))}
      </ol>

      <Card title="Protokollkopf">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <TextField label="Art. Bezeichnung" required value={p.artBez} onCommit={head('artBez')} disabled={!vorgabe} />
          <ArticlePicker label="Art.Nr." required show="nr" value={p.artNr} articleRef={p.articleRef} disabled={!vorgabe} testId="mp-article"
            onPick={(h) => actP.updateProtocol(p.id, { artNr: h.articleNo, artBez: h.name, articleRef: h.ref, ...(h.drawingNo ? { drawingNo: h.drawingNo, drawingRev: h.drawingRev } : {}) })}
            onText={(t) => actP.updateProtocol(p.id, { artNr: t.trim(), articleRef: refForText(t) })} hint="Füllt Bezeichnung und Zeichnung aus dem Artikelstamm" />
          <SelectField label="Abteilung" required value={p.abteilung} options={['TE', 'QS']} onCommit={head('abteilung')} disabled={!vorgabe} />
          <SelectField label="Prüfling" required value={p.pruefling} options={pickOptions('pruefling', p.pruefling)} onCommit={head('pruefling')} disabled={!vorgabe} error={vorgabe && !p.pruefling ? 'Auswahl wie in der Vorlage' : false} />
          <TextField label="Ersteller" value={p.ersteller} onCommit={head('ersteller')} disabled={!vorgabe} />
          <SupplierPicker label="Lieferant" value={p.lieferant} supplierId={p.supplierId} disabled={!vorgabe} testId="mp-supplier"
            onChange={(name, supplierId) => actP.updateProtocol(p.id, { lieferant: name, supplierId })} />
          <TextField label="Datum" type="date" value={p.datum} onCommit={head('datum')} disabled={!messung} />
          <TextField label="Detail" value={p.detail} onCommit={head('detail')} disabled={!messung} />
          <TextField label="Zeichnungsnummer" value={p.drawingNo} onCommit={head('drawingNo')} disabled={!vorgabe} />
          <TextField label="Index" value={p.drawingRev} onCommit={head('drawingRev')} disabled={!vorgabe} />
          <SelectField label="Allgemeintoleranz (Schriftfeld)" required value={p.generalTol} options={p.generalTol && !generalOpts.includes(p.generalTol) ? [...generalOpts, p.generalTol] : generalOpts} onCommit={head('generalTol')} disabled={!vorgabe} placeholder="– aus Schriftfeld –" hint="Steuert den Toleranz-Fallback" />
          {crit2Label && <TextField label={crit2Label} value={fmtNum(p.crit2)} onCommit={(v) => actP.updateProtocol(p.id, { crit2: parseNum(v) })} disabled={!vorgabe} />}
          <ProtocolCardRef p={p} editable={vorgabe} />
        </div>
      </Card>

      <Drawing p={p} disabled={!vorgabe} canScan={canEdit && !sealed} measuring={canEdit && p.status === 'in_arbeit'} sel={sel} onSel={setSel} />
      <ModelCard p={p} editable={vorgabe} />

      <Card title={<>Prüfmaße <span className="ml-1 text-xs font-normal text-slate-500">{sm.total} Maße · {sm.measured} gemessen</span></>} icon={<LuListOrdered />}
        right={<div className="no-print flex flex-wrap gap-1.5">
          {vorgabe && <Btn small variant="secondary" icon={<LuPlus />} onClick={() => actP.addRow(p.id)} data-testid="add-row">Maß</Btn>}
          {vorgabe && <Btn small variant="secondary" icon={<LuListOrdered />} onClick={() => actP.renumber(p.id)}>1…n</Btn>}
          {vorgabe && <Btn small variant="secondary" icon={<LuRefreshCw />} onClick={() => { actP.recalcAll(p.id); toast('Toleranzen neu nachgeschlagen.'); }}>Toleranzen neu</Btn>}
        </div>}>
        {drafts.length > 0 && (
          <div className="mb-3 rounded-2xl border-2 border-dashed border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid="draft-box">
            <b>{drafts.length} KI-Vorschläge (ungeprüft).</b> Bitte jede Zeile mit der Zeichnung vergleichen (Maßzahl, Toleranz, Ø/R/°, Passung) und einzeln mit ✓ übernehmen oder mit ✕ verwerfen.
            {drafts.some((d) => (d.confidence ?? 1) < 0.8) && <div className="mt-1 font-semibold text-red-700">Rot markierte Zeilen hat die KI als unsicher gekennzeichnet.</div>}
            {vorgabe && (
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} data-testid="draft-checked" /> Ich habe alle {drafts.length} Zeilen mit der Zeichnung verglichen.</label>
                <Btn small variant="success" icon={<LuCheck />} disabled={!checked} data-testid="confirm-all" onClick={() => { actP.confirmRows(p.id, drafts.map((d) => d.id)); setChecked(false); toast('KI-Vorschläge übernommen.'); }}>Alle geprüft & übernehmen</Btn>
              </div>
            )}
          </div>
        )}
        {p.rows.length === 0 ? <Empty>Noch keine Maße. Zeichnung hochladen und rechts „Zeichnung analysieren“ – oder Maße manuell hinzufügen.</Empty> : <RowsTable p={p} vorgabe={vorgabe} messung={messung && p.status === 'in_arbeit'} role={role} sel={sel} onSel={setSel} />}
        {messung && p.status === 'in_arbeit' && sm.measured > 0 && (
          <div className="no-print mt-3"><Btn small variant="soft" icon={<LuCheck />} data-testid="prefill-release" onClick={() => p.rows.forEach((r) => { const v = evalRow(r).verdict; if (!r.release && v) actP.updateRow(p.id, r.id, { release: v === 'CONFORM' ? 'io' : 'nio' }); })}>Freigabe vorbelegen (CONFORM → JA, NON-CONFORM → NEIN)</Btn></div>
        )}
      </Card>

      <Card title="Abschluss" icon={<LuShieldCheck />}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Maße" value={sm.total} sub={`${sm.drafts} KI-Entwurf · ${sm.noTol} ohne Toleranz`} tone={sm.drafts || sm.noTol ? 'amber' : 'plain'} />
          <Stat label="Gemessen" value={`${sm.measured}/${sm.total}`} tone={sm.complete ? 'green' : 'amber'} />
          <Stat label="NON-CONFORM" value={sm.nok} tone={sm.nok ? 'red' : 'green'} sub={sm.nok ? `${sm.nok - sm.nokOpen} mit Sonderfreigabe` : 'alle in Toleranz'} />
          <Stat label="Status" value={<span className="text-xl">{STATUS_LABEL[p.status]}</span>} tone={sealed ? 'green' : 'plain'} />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {p.status === 'offen' && <Btn icon={<LuFileCheck />} disabled={!canEdit} data-testid="generate" onClick={() => { const r = actP.generate(p.id); toast(r.msg, r.ok ? 'ok' : 'warn'); }}>Protokoll generieren</Btn>}
          {p.status === 'in_arbeit' && <Btn variant="success" icon={<LuShieldCheck />} disabled={!canEdit} data-testid="sign" onClick={() => { const r = actP.sign(p.id); toast(r.msg, r.ok ? 'ok' : 'warn'); }}>Abschließen & unterschreiben</Btn>}
          {sealed && <Btn variant="secondary" icon={<LuShieldCheck />} data-testid="verify" onClick={() => { const w = pruefenCloud(); if (w) void w.verify(p.id).then((ok) => setVerify(ok === true)).catch(() => setVerify(false)); else setVerify(protocolHash(p, p.signedBy, p.signedAt) === p.hash); }}>Prüfsumme prüfen</Btn>}
          {order && order.stage === 'in_pruefung' && <Btn variant="soft" onClick={() => go(`/pruef/${order.id}`)}>Zum Prüfauftrag – Ergebnis festhalten</Btn>}
        </div>
        {verify !== null && <div className="mt-2"><Notice kind={verify ? 'ok' : 'err'}>{verify ? 'Prüfsumme stimmt – Inhalt seit der Unterschrift unverändert.' : 'Prüfsumme stimmt NICHT – Inhalt wurde verändert!'}</Notice></div>}
        {sealed && role === 'leitung' && (
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <div className="min-w-[240px] flex-1"><TextField label="Grund für Wiedereröffnung (Pflicht)" value={reason} onChange={setReason} /></div>
            <Btn variant="secondary" icon={<LuRotateCcw />} disabled={!reason.trim()} onClick={() => { actP.reopen(p.id, reason); setReason(''); toast('Wieder geöffnet – altes Siegel bleibt im Audit-Trail.'); }}>Wieder öffnen</Btn>
          </div>
        )}
      </Card>
    </ToolFrame>
  );
}

function SourceBadge({ r }: { r: MassRow }) {
  const c = r.tolSource === 'zeichnung' ? ['Zeichnung', 'bg-sky-50 text-sky-800'] : r.tolSource === 'norm' ? ['Norm', 'bg-brand-50 text-brand-800'] : r.tolSource === 'manuell' ? ['manuell', 'bg-slate-100 text-slate-700'] : ['fehlt', 'bg-red-100 text-red-700'];
  return <span className={cx('whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-bold', c[1])} title={r.normRef}>{c[0]}</span>;
}

function RowsTable({ p, vorgabe, messung, role, sel, onSel }: { p: MassProtokoll; vorgabe: boolean; messung: boolean; role: string; sel: string | null; onSel: (id: string) => void }) {
  const rows = useMemo(() => p.rows.slice().sort((a, b) => a.nr - b.nr), [p.rows]);
  // Ballon angeklickt → Zeile in den Blick holen
  useEffect(() => { if (sel) document.querySelector(`[data-row-id="${sel}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [sel]);
  const up = (r: MassRow, patch: Partial<MassRow>) => actP.updateRow(p.id, r.id, patch);
  return (
    <div className="-mx-2 overflow-x-auto px-2">
      <table className="w-full min-w-[1080px] text-left text-sm" data-testid="rows">
        <thead><tr className="border-b text-[10px] uppercase tracking-wide text-slate-500">
          <th className="py-2 pr-1">Nr.</th><th className="pr-1">Merkmal / Art</th><th className="pr-1 text-right">SOLL</th><th className="pr-1 text-right">Tol. [+]</th><th className="pr-1 text-right">Tol. [−]</th><th className="pr-1">Quelle</th>
          <th className="pr-1 text-right">IST</th><th className="pr-1 text-right">Abw.</th><th className="pr-1">Beurteilung</th><th className="pr-1">Prüfmittel</th><th className="pr-1">Bemerkung</th><th className="pr-1">Freigabe</th><th />
        </tr></thead>
        <tbody>
          {rows.map((r) => {
            const ev = evalRow(r);
            const draft = r.ai && !r.confirmed;
            const unsure = draft && (r.confidence ?? 1) < 0.8;
            return (
              <tr key={r.id} data-row={r.nr} data-row-id={r.id} data-draft={draft || undefined} className={cx('border-b border-slate-100 align-top', draft && (unsure ? 'bg-red-50/70 outline-dashed outline-1 outline-red-300' : 'bg-amber-50/70 outline-dashed outline-1 outline-amber-300'), ev.verdict === 'NON-CONFORM' && 'bg-red-50', sel === r.id && 'bg-cyan-50 outline outline-2 outline-cyan-600')}>
                <td className="py-1.5 pr-1 font-semibold">{r.balloon
                  ? <button type="button" onClick={() => onSel(r.id)} aria-label={`Ballon ${r.nr} in der Zeichnung zeigen`} title="Ballon in der Zeichnung" className={cx('grid h-6 w-6 place-items-center rounded-full border-2 border-cyan-700 text-[11px] font-bold', sel === r.id ? 'bg-cyan-700 text-white' : 'text-cyan-800')}>{r.nr}</button>
                  : r.nr}{r.special && <span className="ml-1 rounded bg-red-600 px-1 text-[9px] font-bold text-white" title={`Besonderes Merkmal: ${r.special}`}>BM</span>}</td>
                <td className="pr-1">
                  <Txt label={`Merkmal ${r.nr}`} value={r.feature} onCommit={(v) => up(r, { feature: v })} disabled={!vorgabe} className="w-40" placeholder="Merkmal" />
                  <div className="mt-0.5 flex flex-wrap items-center gap-1">
                    {vorgabe ? <select aria-label={`Art ${r.nr}`} value={r.kind} onChange={(e) => up(r, { kind: e.target.value as DimKind })} className="rounded border border-slate-200 px-1 py-0.5 text-[11px]">{(Object.keys(DIMKIND_LABEL) as DimKind[]).map((k) => <option key={k} value={k}>{DIMKIND_LABEL[k]}</option>)}</select> : <span className="text-[11px] text-slate-500">{DIMKIND_LABEL[r.kind]}</span>}
                    {(vorgabe || r.fit) && <Txt label={`Passung ${r.nr}`} value={r.fit} onCommit={(v) => up(r, { fit: v.trim() })} disabled={!vorgabe} className="w-14 !py-0.5 text-[11px]" placeholder="Passung" />}
                    {r.kind === 'winkel' && <span className="flex items-center gap-0.5 text-[11px] text-slate-500">Schenkel <Num label={`Schenkel ${r.nr}`} value={r.leg} onCommit={(v) => up(r, { leg: v })} disabled={!vorgabe} className="!w-12 !py-0.5" /></span>}
                  </div>
                  {draft && (r.balloon?.handle
                    ? <div className="mt-0.5 text-[10px] font-extrabold uppercase text-amber-800">{r.balloon.src === 'pdf' ? `Vorschlag aus PDF-Text, Seite ${r.balloon.page ?? 1} (ungeprüft)` : 'Vorschlag aus DXF-Bemaßung (ungeprüft)'}</div>
                    : <div className="mt-0.5 text-[10px] font-extrabold uppercase text-amber-800">KI-Vorschlag (ungeprüft){r.confidence != null && ` · Sicherheit ${Math.round(r.confidence * 100)} %`}</div>)}
                </td>
                <td className="pr-1 text-right"><Num label={`SOLL ${r.nr}`} value={r.nominal} onCommit={(v) => up(r, { nominal: v })} disabled={!vorgabe} /></td>
                <td className="pr-1 text-right"><Num label={`Tol plus ${r.nr}`} value={r.plus} onCommit={(v) => up(r, { plus: v })} disabled={!vorgabe} signed /></td>
                <td className="pr-1 text-right"><Num label={`Tol minus ${r.nr}`} value={r.minus} onCommit={(v) => up(r, { minus: v })} disabled={!vorgabe} /></td>
                <td className="max-w-[150px] pr-1"><SourceBadge r={r} />{r.tolSource !== 'zeichnung' && <div className={cx('mt-0.5 text-[10px] leading-tight', r.tolSource ? 'text-slate-500' : 'text-red-600')}>{r.normRef}</div>}
                  {vorgabe && r.tolSource === 'manuell' && <button type="button" className="text-[10px] font-semibold text-brand-700 underline" onClick={() => up(r, { tolSource: '' })}>aus Norm</button>}</td>
                <td className="pr-1 text-right"><Num label={`IST ${r.nr}`} value={r.ist} onCommit={(v) => up(r, { ist: v })} disabled={!messung} className={messung ? 'border-brand-300 bg-brand-50/40' : ''} />
                  {r.istMeta && <div className="mt-0.5 text-[10px] font-semibold text-violet-700" data-ist-meta={r.nr} title={`Gemessen auf Ist-Scan: ${MASS_TOOL_LABEL[r.istMeta.tool]}, ${r.istMeta.pts.length} Punkte`}>aus Scan · {MASS_TOOL_LABEL[r.istMeta.tool]}</div>}</td>
                <td className="pr-1 text-right font-mono text-[13px]">{ev.dev != null ? (ev.dev > 0 ? '+' : '') + fmtNum(ev.dev) : ''}</td>
                <td className="pr-1">{ev.verdict && <span data-verdict={ev.verdict} className={cx('whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-extrabold', ev.verdict === 'CONFORM' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-600 text-white')}>{ev.verdict}</span>}{ev.over != null && <div className="mt-0.5 font-mono text-[10px] text-red-700">{ev.over > 0 ? '+' : ''}{fmtNum(ev.over)} über Tol.</div>}</td>
                <td className="pr-1"><Txt label={`Prüfmittel ${r.nr}`} value={r.gauge} onCommit={(v) => up(r, { gauge: v })} disabled={!messung} className="w-32" /></td>
                <td className="pr-1"><Txt label={`Bemerkung ${r.nr}`} value={r.remark} onCommit={(v) => up(r, { remark: v })} disabled={!(messung || vorgabe)} className="w-36" /></td>
                <td className="pr-1">
                  {messung ? (
                    <select aria-label={`Freigabe ${r.nr}`} value={r.release} onChange={(e) => up(r, { release: e.target.value as MassRow['release'] })} className={cx('rounded-lg border px-1.5 py-1 text-[12px]', r.release === 'nio' ? 'border-red-300 text-red-700' : 'border-slate-200')}>
                      <option value="">–</option>
                      <option value="io" disabled={ev.verdict === 'NON-CONFORM'}>JA</option>
                      <option value="nio">NEIN</option>
                      {(role === 'leitung' || r.release === 'sonder') && <option value="sonder" disabled={role !== 'leitung'}>JA (Sonderfreigabe)</option>}
                    </select>
                  ) : <span className="text-xs font-semibold">{REL_LABEL[r.release] ?? ''}</span>}
                </td>
                <td className="whitespace-nowrap">
                  {draft && vorgabe && <button type="button" aria-label={`Maß ${r.nr} übernehmen`} data-testid={`ok-${r.nr}`} onClick={() => actP.confirmRows(p.id, [r.id])} className="rounded-full p-1.5 text-emerald-700 hover:bg-emerald-50"><LuCheck /></button>}
                  {vorgabe && <button type="button" aria-label={`Maß ${r.nr} entfernen`} onClick={() => actP.removeRow(p.id, r.id)} className="rounded-full p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600">{draft ? <LuX /> : <LuTrash2 />}</button>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function DrawingAi({ p, disabled }: { p: MassProtokoll; disabled: boolean }) {
  const norms = useStore((s) => s.norms);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const run = async (demo: boolean) => {
    setBusy(true); setNote(null);
    try {
      let cur = getState().protocols.find((x) => x.id === p.id)!;
      if (demo && cur.file?.name !== DEMO_NAME) { await loadDemo(cur); cur = getState().protocols.find((x) => x.id === p.id)!; }
      let file: { name: string; mime: string; base64: string } | null = null;
      if (cur.file && cur.file.name !== DEMO_NAME) {
        const b = await getFile(cur.file.id);
        if (b) file = { name: cur.file.name, mime: cur.file.mime, base64: await blobToBase64(b) };
      } else if (cur.file) file = { name: DEMO_NAME, mime: 'image/svg+xml', base64: '' };
      const res = await runDrawingAi(file, norms.filter((n) => n.active).map((n) => (n.cls ? `${n.code}-${n.cls}` : n.code)));
      if (res.rows.length) {
        const gt = res.generalTol.toUpperCase().includes('2768') ? `ISO 2768-${(res.generalTol.match(/2768\s*-?\s*([fmcv])/i)?.[1] ?? 'm').toLowerCase()}` : res.generalTol;
        actP.addAiDraft(p.id, res.rows, { generalTol: gt, drawingNo: res.drawingNo, drawingRev: res.drawingRev }, res.mode === 'n8n' ? 'n8n' : 'Simulation');
        setNote(`${res.rows.length} Maße als Entwurf eingefügt${res.generalTol ? ` · Schriftfeld: ${res.generalTol}` : ''}. ${res.note ?? ''}`);
      } else setNote(res.note ?? 'Keine Maße erkannt.');
    } finally { setBusy(false); }
  };
  return (
    <Card tone="ai" title="KI-Zeichnungsanalyse" icon={<LuSparkles className="text-amber-500" />} right={<span className={cx('rounded-full px-2 py-0.5 text-[10px] font-bold', aiMode() === 'n8n' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600')}>{aiMode() === 'n8n' ? AI_LABEL.n8n : aiMode() === 'ollama' ? 'Lokale KI liest keine Zeichnungen' : AI_LABEL.sim}</span>}>
      <ol className="mb-3 list-decimal space-y-1 pl-4 text-xs text-slate-600">
        <li>Liest das Schriftfeld (Allgemeintoleranz, Zeichnungsnr.) und alle Prüfmaße.</li>
        <li>Toleranz direkt am Maß → wird übernommen. Keine Toleranz → die <b>App</b> schlägt sie in den Toleranztabellen nach (feste Regel, nicht KI).</li>
        <li>Alles landet als <b>Entwurf</b> in der Tabelle – erst dein ✓ übernimmt es.</li>
      </ol>
      <div className="flex flex-col gap-2">
        <Btn variant="soft" disabled={disabled || busy || !p.file || isDxf(p.file)} title={isDxf(p.file) ? 'DXF enthält die Bemaßungen selbst – in der Zeichnung anklicken' : undefined} data-testid="analyze" onClick={() => run(false)} icon={busy ? <LuLoader className="animate-spin" /> : <LuSparkles />} className="!justify-start">Zeichnung analysieren</Btn>
        <Btn variant="soft" disabled={disabled || busy} data-testid="analyze-demo" onClick={() => run(true)} icon={<LuImage />} className="!justify-start">Mit Demo-Zeichnung ausprobieren</Btn>
      </div>
      {disabled && <p className="mt-2 text-[11px] text-slate-500">Nur in der Phase „Vorgabe“ (vor „Protokoll generieren“) und für Bearbeiter.</p>}
      {note && <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">{note}</div>}
      {aiMode() === 'n8n' && <p className="mt-3 flex items-start gap-1.5 text-[11px] text-slate-500"><LuTriangleAlert className="mt-0.5 shrink-0" />Die Zeichnung wird an euren n8n-Workflow geschickt. Geheimhaltung (Kunden-/Lieferanten-NDA, IT-Richtlinie) vorher klären.</p>}
      <div className="mt-3"><Collapsible title="Schnittstelle für n8n"><pre className="whitespace-pre-wrap text-[10.5px] leading-snug">{DRAWING_CONTRACT}</pre></Collapsible></div>
    </Card>
  );
}

// ---- Toleranztabellen --------------------------------------------------------------------------
export function NormenCockpit() {
  const role = useStore((s) => s.role);
  const norms = useStore((s) => s.norms);
  const edit = role === 'leitung';
  const [sel, setSel] = useState(norms.find((n) => n.id === 'iso2768-m-lin')?.id ?? norms[0]?.id);
  const t = norms.find((n) => n.id === sel);
  const groups = Array.from(new Set(norms.map((n) => n.code)));
  const [test, setTest] = useState({ general: 'ISO 2768-m', kind: 'linear' as DimKind, nominal: '15', leg: '', crit2: '' });
  const res = lookupTol(norms, test.general, test.kind, parseNum(test.nominal), parseNum(test.leg), parseNum(test.crit2));
  const [nn, setNn] = useState({ code: '', cls: '', title: '', kind: 'linear' as DimKind, crit2Label: '' });

  return (
    <ToolFrame title="Toleranztabellen" icon={<LuScale />} steps={[
      'Zentrale Toleranz-Datenbank: Allgemeintoleranzen (ISO 2768), Profilnormen (EN 755-9), Kunststoff (DIN ISO 20457) und eigene Werk-/Kundennormen.',
      'Je Tabelle Nennmaßbereiche mit oberem/unterem Abmaß – bei Bedarf mit Zusatzkriterium (z. B. umschreibender Kreis CD bei Strangpressprofilen). Werte aus eurer gekauften Normausgabe übernehmen.',
      'Jedes Maßprotokoll schlägt fehlende Toleranzen hier nach. Fertige Protokolle behalten ihre Werte (eingefroren); offene können „Toleranzen neu“ nachschlagen. Jede Änderung steht im Audit-Trail.',
    ]} audit={{ type: 'norm', id: '*' }}>
      {!edit && <LockBanner>Nur die QM-Leitung darf Toleranztabellen ändern.</LockBanner>}
      <Notice kind="warn">Die mitgelieferten ISO-2768-Werte sind Startwerte – bitte einmal gegen eure Normausgabe prüfen. EN 755-9 und DIN ISO 20457 sind als leere Struktur angelegt, weil die Normtabellen urheberrechtlich geschützt sind.</Notice>

      <Card title="Nachschlagen testen" icon={<LuScale />}>
        <div className="grid gap-2 sm:grid-cols-5">
          <SelectField label="Allgemeintoleranz" value={test.general} placeholder="" options={Array.from(new Set(norms.map((n) => (n.cls ? `${n.code}-${n.cls}` : n.code))))} onChange={(v) => setTest({ ...test, general: v })} />
          <SelectField label="Art" value={test.kind} placeholder="" options={(Object.keys(DIMKIND_LABEL) as DimKind[]).map((k) => ({ value: k, label: DIMKIND_LABEL[k] }))} onChange={(v) => setTest({ ...test, kind: v as DimKind })} />
          <TextField label="Nennmaß" value={test.nominal} onChange={(v) => setTest({ ...test, nominal: v })} />
          {test.kind === 'winkel' && <TextField label="Kürzerer Schenkel [mm]" value={test.leg} onChange={(v) => setTest({ ...test, leg: v })} />}
          <TextField label="Zusatzkriterium (z. B. CD)" value={test.crit2} onChange={(v) => setTest({ ...test, crit2: v })} />
        </div>
        <div className="mt-3" data-testid="lookup-result">{'error' in res ? <Notice kind="err">{res.error}</Notice> : <Notice kind="ok"><b>{fmtTol(res.plus, res.minus)}</b> · {res.ref}</Notice>}</div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        <Card title="Tabellen">
          <div className="space-y-3">
            {groups.map((g) => (
              <div key={g}>
                <div className="mb-1 text-[11px] font-bold uppercase text-slate-500">{g}</div>
                <ul className="space-y-1">
                  {norms.filter((n) => n.code === g).map((n) => (
                    <li key={n.id}><button type="button" onClick={() => setSel(n.id)} data-norm={n.id} className={cx('w-full rounded-xl px-2.5 py-1.5 text-left text-xs', sel === n.id ? 'bg-brand-600 text-white' : 'hover:bg-slate-100')}>
                      {n.cls ? `Klasse ${n.cls} · ` : ''}{DIMKIND_LABEL[n.kind]}{!n.active && <span className={cx('ml-1 rounded px-1 text-[9px] font-bold', sel === n.id ? 'bg-white/20' : 'bg-amber-100 text-amber-800')}>inaktiv</span>}
                    </button></li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {edit && (
            <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
              <div className="text-xs font-bold text-slate-700">Neue Tabelle (Werk-/Kundennorm)</div>
              <TextField label="Kürzel" value={nn.code} onChange={(v) => setNn({ ...nn, code: v })} placeholder="z. B. WN-0815" />
              <TextField label="Klasse (optional)" value={nn.cls} onChange={(v) => setNn({ ...nn, cls: v })} />
              <TextField label="Titel" value={nn.title} onChange={(v) => setNn({ ...nn, title: v })} />
              <SelectField label="Art" value={nn.kind} placeholder="" options={(Object.keys(DIMKIND_LABEL) as DimKind[]).map((k) => ({ value: k, label: DIMKIND_LABEL[k] }))} onChange={(v) => setNn({ ...nn, kind: v as DimKind })} />
              <TextField label="Zusatzkriterium (optional)" value={nn.crit2Label} onChange={(v) => setNn({ ...nn, crit2Label: v })} placeholder="z. B. Umschreibender Kreis CD [mm]" />
              <Btn small icon={<LuPlus />} disabled={!nn.code.trim() || !nn.title.trim()} onClick={() => { const x = actP.addNorm({ code: nn.code.trim(), cls: nn.cls.trim(), title: nn.title.trim(), kind: nn.kind, lookup: nn.kind === 'winkel' ? 'schenkel' : 'nennmass', crit2Label: nn.crit2Label.trim() }); setSel(x.id); setNn({ code: '', cls: '', title: '', kind: 'linear', crit2Label: '' }); }}>Anlegen</Btn>
            </div>
          )}
        </Card>
        {t && <NormTableCard t={t} edit={edit} />}
      </div>
    </ToolFrame>
  );
}

function NormTableCard({ t, edit }: { t: NormTable; edit: boolean }) {
  return (
    <Card title={t.title} right={<label className="flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={t.active} disabled={!edit} onChange={(e) => actP.updateNorm(t.id, { active: e.target.checked }, e.target.checked ? 'Tabelle aktiviert' : 'Tabelle deaktiviert')} /> aktiv</label>}>
      <p className="mb-1 text-xs text-slate-600">{t.note}</p>
      <p className="mb-3 text-[11px] text-slate-500">Quelle: {t.source} · zuletzt geändert {fmtDate(t.updatedAt)} · Bereich nach {t.lookup === 'schenkel' ? 'Länge des kürzeren Schenkels' : 'Nennmaß'} („über … bis einschließlich …“)</p>
      {t.rows.length === 0 ? <Empty>Noch keine Bereiche. {edit ? 'Mit „Bereich hinzufügen“ Werte aus der Norm eintragen.' : ''}</Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="norm-rows">
            <thead><tr className="border-b text-[10px] uppercase text-slate-500"><th className="py-1.5 text-left">über</th><th className="text-left">bis</th>{t.crit2Label && <><th className="text-left">{t.crit2Label} über</th><th className="text-left">bis</th></>}<th className="text-left">oberes Abmaß</th><th className="text-left">unteres Abmaß</th><th /></tr></thead>
            <tbody>
              {t.rows.map((r) => (
                <tr key={r.id} className="border-b border-slate-100">
                  {(['from', 'to', ...(t.crit2Label ? ['c2From', 'c2To'] : []), 'plus', 'minus'] as const).map((k) => (
                    <td key={k} className="py-1 pr-1"><Num label={`${k} ${fmtNum(r.from)}`} value={(r as unknown as Record<string, number | null>)[k]} disabled={!edit} signed={k === 'plus'} onCommit={(v) => v != null && actP.updateNormRow(t.id, r.id, { [k]: v })} /></td>
                  ))}
                  <td>{edit && <button type="button" aria-label="Bereich entfernen" onClick={() => actP.removeNormRow(t.id, r.id)} className="rounded-full p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"><LuTrash2 /></button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {edit && <div className="mt-3"><Btn small variant="secondary" icon={<LuPlus />} onClick={() => actP.addNormRow(t.id)}>Bereich hinzufügen</Btn></div>}
      {edit && <div className="mt-3"><TextField label="Quelle / Normausgabe" value={t.source} onCommit={(v) => actP.updateNorm(t.id, { source: v }, `Quelle geändert: „${v}“`)} /></div>}
    </Card>
  );
}

