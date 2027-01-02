'use client';
// Maßprotokoll · Karte „Zeichnung“ (AP 2): PDF/Bild wie bisher, DXF mit eigener Ansicht (Zoom, Verschieben, Ebenen, Vollbild).
import { useEffect, useMemo, useState } from 'react';
import { LuCircleDot, LuDraftingCompass, LuFileCode2, LuFileText, LuImage, LuLayers, LuListPlus, LuTriangleAlert, LuUpload } from 'react-icons/lu';
import { ImageBalloons, addAllDims, dxfBalloonClick, dxfBalloonOverlay, freeDims } from './MassBalloons';
import { useScanStage } from './MassScans';
import { useMeasureStage } from './MassMeasure';
import { PdfDrawing } from './MassPdf';
import { useMarkup } from './MassMarkup';
import { SketchEditor } from './MassSketch';
import { sketchFromDoc, type SketchEnt } from '../../lib/dxf/sketch';
import { isPdf, openPdf } from '../../lib/pdf/pdf';
import type { DxfUnits, MassProtokoll } from '../../types';
import { actP } from '../../lib/pruefStore';
import { getFile, putFile } from '../../lib/fileStore';
import { fileSha256 } from '../../lib/dokStore';
import { DEMO_NAME, demoDrawingPng } from '../../lib/drawingAi';
import { DXF_MIME, inspectDxf, isDxf, loadDxf } from '../../lib/dxf/load';
import { UNIT_LABEL, type DxfDoc } from '../../lib/dxf/parse';
import { DEMO_SOLL_NAME, demoSollDxf } from '../../lib/dxf/demo';
import { DEMO_PDF_NAME, demoPdf } from '../../lib/pdf/demo';
import { checkUpload } from '../../lib/uploadAllow';
import { uid } from '../../lib/util';
import { toast } from '../../lib/toast';
import { Btn, Card } from '../../components/ui';
import { DxfViewer, type ViewApi, type ViewLayer } from '../../components/DxfViewer';
import type { ReactNode } from 'react';

export const SOLL_COLOR = '#1e293b';
export const MAX_FILE = 25 * 1024 * 1024;

export function useFileUrl(fileId: string | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let u: string | null = null; let live = true;
    if (fileId) getFile(fileId).then((b) => { if (b && live) { u = URL.createObjectURL(b); setUrl(u); } }).catch(() => setUrl(null));
    else setUrl(null);
    return () => { live = false; if (u) URL.revokeObjectURL(u); };
  }, [fileId]);
  return url;
}

/** DXF einer Datei lesen (mit Einheit aus der Datei bzw. der gespeicherten Wahl) */
export function useDxf(file: { id: string; name: string; mime?: string; units?: DxfUnits } | null | undefined) {
  const [st, setSt] = useState<{ doc: DxfDoc | null; error: string | null; key: string }>({ doc: null, error: null, key: '' });
  const dxf = isDxf(file);
  const key = file ? `${file.id}|${file.units ?? ''}` : '';
  useEffect(() => {
    if (!file || !dxf) return;
    let live = true;
    loadDxf(file.id, file.units, false)
      .then((d) => live && setSt({ doc: d, error: null, key }))
      .catch((e: Error) => live && setSt({ doc: null, error: e.message, key }));
    return () => { live = false; };
  }, [key, dxf]); // eslint-disable-line react-hooks/exhaustive-deps
  return st.key === key ? st : { doc: null, error: null, key };
}

/** Datei speichern (Datei-Speicher, SHA-256) und am Protokoll hinterlegen */
export async function storeFile(p: MassProtokoll, blob: Blob, name: string) {
  const dxf = /\.dxf$/i.test(name);
  let units: DxfUnits | undefined;
  if (dxf) {
    const doc = await inspectDxf(blob);   // wirft bei unlesbarer Datei
    if (!doc.shapes.length) throw new Error('Die DXF-Datei enthält keine darstellbare Geometrie.');
    units = doc.units ?? 'mm';
  }
  if (!dxf && (blob.type === 'application/pdf' || /\.pdf$/i.test(name))) {
    const f = await openPdf(new Uint8Array(await blob.arrayBuffer()));   // wirft bei unlesbarer/geschützter Datei
    void f.doc.loadingTask.destroy();
  }
  // Typ immer selbst setzen (Browser melden DXF oft ohne Typ); PDF und Bilder zusätzlich nach Endung und Dateianfang prüfen
  let typed: Blob;
  if (dxf) typed = new Blob([blob], { type: DXF_MIME });
  else {
    const c = await checkUpload(new File([blob], name, { type: blob.type }), ['pdf', 'png', 'jpg', 'jpeg', 'webp'], 'DXF, PDF oder Bild (JPG, PNG, WebP)');
    if (!c.ok) throw new Error(c.msg);
    typed = c.blob;
  }
  const id = uid();
  const sha256 = await fileSha256(typed);
  await putFile(id, typed);
  actP.updateProtocol(p.id, { file: { id, name, mime: typed.type || 'application/octet-stream', size: typed.size, sha256, ...(units ? { units } : {}) } },
    `Zeichnung hinterlegt: „${name}“ (${Math.round(typed.size / 1024)} KB${units ? `, DXF in ${UNIT_LABEL[units]}` : ''}, SHA-256 ${sha256.slice(0, 16)}…)`);
}
export const loadDemo = (p: MassProtokoll) => demoDrawingPng().then((b) => storeFile(p, b, DEMO_NAME));
export const loadDemoDxf = (p: MassProtokoll) => storeFile(p, new Blob([demoSollDxf()], { type: DXF_MIME }), DEMO_SOLL_NAME);
export const loadDemoPdf = (p: MassProtokoll) => storeFile(p, new Blob([demoPdf() as BlobPart], { type: 'application/pdf' }), DEMO_PDF_NAME);

/** Ebenen der Datei ein-/ausblenden */
function LayerPicker({ doc, hidden, setHidden }: { doc: DxfDoc; hidden: Set<string>; setHidden: (s: Set<string>) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <Btn small variant="secondary" icon={<LuLayers />} onClick={() => setOpen(!open)} aria-expanded={open} data-testid="dxf-layers">Ebenen ({doc.layers.length - hidden.size}/{doc.layers.length})</Btn>
      {open && (
        <div className="absolute left-0 top-full z-20 mt-1 max-h-72 w-60 overflow-auto rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
          {doc.layers.map((l) => (
            <label key={l} className="flex items-center gap-2 rounded px-1.5 py-1 text-xs hover:bg-slate-50">
              <input type="checkbox" checked={!hidden.has(l)} onChange={(e) => { const n = new Set(hidden); if (e.target.checked) n.delete(l); else n.add(l); setHidden(n); }} />{l}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

export interface DxfStageProps {
  /** zusätzliche Ebenen (Ist-Scans) */
  extra?: ViewLayer[];
  overlay?: (api: ViewApi) => ReactNode;
  onClick?: Parameters<typeof DxfViewer>[0]['onClick'];
  onMove?: Parameters<typeof DxfViewer>[0]['onMove'];
  cursor?: string;
  tools?: ReactNode;
  sollColor?: string;
}

export function Drawing({ p, disabled, canScan, measuring, stage, sel, onSel }: { p: MassProtokoll; disabled: boolean; canScan: boolean; measuring: boolean; stage?: DxfStageProps; sel: string | null; onSel: (id: string) => void }) {
  const dxf = isDxf(p.file);
  const pdf = !dxf && isPdf(p.file);
  const url = useFileUrl(dxf || pdf ? undefined : p.file?.id);
  const { doc, error } = useDxf(dxf ? p.file : null);
  const [open, setOpen] = useState(true);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [balloonMode, setBalloonMode] = useState(false);
  const [sketch, setSketch] = useState<SketchEnt[] | null>(null);
  // Redlining (AP 2k): DXF und Bild hier, PDF je Seite in PdfDrawing
  const mk = useMarkup(p, dxf ? 'dxf' : 'bild', undefined, canScan && !pdf);
  const ballooning = balloonMode && !disabled && !mk.active;
  const free = doc ? freeDims(p, doc) : [];
  const balloonTools = !disabled && (
    <>
      <Btn small variant={ballooning ? 'primary' : 'secondary'} icon={<LuCircleDot />} onClick={() => setBalloonMode(!balloonMode)} aria-pressed={ballooning} data-testid="balloon-mode">{ballooning ? 'Ballon setzen: an' : 'Ballon setzen'}</Btn>
      {doc && free.length > 0 && <Btn small variant="secondary" icon={<LuListPlus />} onClick={() => addAllDims(p, doc)} data-testid="all-dims">Alle Bemaßungen übernehmen ({free.length})</Btn>}
      {ballooning ? <span className="text-xs text-slate-600">{doc ? 'Bemaßung (blau umrandet) oder beliebige Stelle anklicken → Ballon + Maßzeile' : pdf ? 'Maßtext (blau umrandet), anderen Text oder freie Stelle anklicken → Ballon + Maßzeile' : 'Stelle im Bild anklicken → Ballon + Maßzeile'}</span>
        : p.rows.some((r) => r.balloon) && <span className="text-xs text-slate-500">Ballon ziehen = verschieben · ausgewählten Ballon: Spitze ziehen</span>}
    </>
  );
  const scan = useScanStage(p, doc, canScan);
  const meas = useMeasureStage(p, scan.visible, measuring && !scan.busy, sel, onSel);
  const layers = useMemo<ViewLayer[]>(() => (doc ? [{ key: 'soll', doc, color: stage?.sollColor ?? scan.sollColor ?? SOLL_COLOR, hidden }, ...scan.layers, ...(stage?.extra ?? [])] : []), [doc, hidden, stage?.extra, stage?.sollColor, scan.sollColor, scan.layers]);
  const upload = async (f: File) => {
    if (f.size > MAX_FILE) { toast('Datei größer als 25 MB.', 'err'); return; }
    setBusy(true);
    try { await storeFile(p, f, f.name); toast('Zeichnung gespeichert.'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Datei nicht lesbar.', 'err'); }
    finally { setBusy(false); }
  };
  return (
    <>
    {sketch && <SketchEditor p={p} start={sketch} editable={!disabled} onClose={() => setSketch(null)} />}
    <Card title="Zeichnung" icon={<LuImage />} right={p.file ? <button type="button" className="text-xs font-semibold text-brand-700" onClick={() => setOpen(!open)}>{open ? 'einklappen' : 'anzeigen'}</button> : undefined}>
      {!disabled && (
        <div className="no-print mb-3 flex flex-wrap gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white">
            <LuUpload /> {p.file ? 'Andere Zeichnung' : 'Zeichnung hochladen'} (DXF / PDF / Bild)
            <input type="file" accept=".dxf,image/vnd.dxf,application/dxf,application/pdf,image/png,image/jpeg,image/webp" className="hidden" data-testid="drawing-file" disabled={busy}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} />
          </label>
          <Btn variant="secondary" icon={<LuDraftingCompass />} onClick={() => setSketch([])} data-testid="sketch-open">Skizze zeichnen</Btn>
          {doc && doc.shapes.length <= 3000 && <Btn variant="secondary" icon={<LuDraftingCompass />} onClick={() => setSketch(sketchFromDoc(doc))} data-testid="sketch-edit" title="Linien, Rechtecke, Kreise, Texte und Längenmaße der DXF in die Skizze übernehmen">Als Skizze bearbeiten</Btn>}
          <Btn variant="secondary" icon={<LuFileCode2 />} onClick={() => void loadDemoDxf(p)} data-testid="demo-dxf">Demo-DXF laden</Btn>
          <Btn variant="secondary" icon={<LuFileText />} onClick={() => void loadDemoPdf(p).catch((e: Error) => toast(e.message, 'err'))} data-testid="demo-pdf">Demo-PDF laden</Btn>
          <Btn variant="secondary" icon={<LuImage />} onClick={() => void loadDemo(p).catch((e: Error) => toast(e.message, 'err'))} data-testid="demo-drawing">Demo-Bild laden</Btn>
        </div>
      )}
      {!p.file ? <p className="text-sm text-slate-500">Keine Zeichnung hinterlegt. DXF aus dem CAD und PDF-Zeichnungen zeigen Maße zum Anklicken; auf Bildern Ballons an beliebiger Stelle.</p> : (
        <>
          <p className="mb-2 text-xs text-slate-600"><b>{p.file.name}</b> · {Math.round(p.file.size / 1024)} KB{p.file.sha256 && <> · SHA-256 <span className="font-mono">{p.file.sha256.slice(0, 12)}…</span></>}
            {doc && <> · {doc.shapes.length.toLocaleString('de-AT')} Elemente · {doc.dims.length} Bemaßungen · Einheit {UNIT_LABEL[(p.file.units ?? doc.units ?? 'mm') as DxfUnits]}</>}</p>
          {open && (dxf ? (
            error ? <p className="text-xs text-red-700">{error}</p> : !doc ? <p className="text-xs text-slate-500">DXF wird gelesen …</p> : (
              <>
                {doc.warnings.length > 0 && <p className="mb-2 flex items-start gap-1.5 text-xs text-amber-800"><LuTriangleAlert className="mt-0.5 shrink-0" />{doc.warnings.join(' · ')}</p>}
                <DxfViewer layers={layers} fitKey={p.file.id + scan.layers.map((l) => l.key).join(',') + (stage?.extra?.map((l) => l.key).join(',') ?? '')}
                  overlay={(api) => <>{stage?.overlay?.(api)}{mk.overlay(api.toScreen)}{dxfBalloonOverlay(api, p, doc, sel, onSel, ballooning, !disabled && !mk.active)}{scan.overlay(api)}{meas.overlay(api)}</>}
                  onDraw={mk.viewerDraw}
                  onClick={(e, api) => (ballooning ? dxfBalloonClick(p, doc, e.world, api, onSel) : scan.onClick ? scan.onClick(e, api) : meas.onClick ? meas.onClick(e, api) : stage?.onClick?.(e, api))}
                  onMove={ballooning ? undefined : scan.onMove ?? meas.onMove ?? stage?.onMove}
                  cursor={ballooning || meas.active ? 'crosshair' : scan.cursor ?? stage?.cursor} testId="dxf-view"
                  toolbar={<><LayerPicker doc={doc} hidden={hidden} setHidden={setHidden} />
                    {!doc.units && <label className="flex items-center gap-1.5 text-xs text-amber-900">Einheit der Datei
                      <select className="rounded-lg border border-amber-300 bg-amber-50 px-1.5 py-1 text-xs" value={p.file.units ?? 'mm'} disabled={disabled} data-testid="dxf-units"
                        onChange={(e) => p.file && actP.updateProtocol(p.id, { file: { ...p.file, units: e.target.value as DxfUnits } }, `Einheit der Zeichnung: ${UNIT_LABEL[e.target.value as DxfUnits]}`)}>
                        {(Object.keys(UNIT_LABEL) as DxfUnits[]).map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}
                      </select></label>}
                    {balloonTools}{mk.tools}{scan.tools}{meas.tools}{stage?.tools}</>} />
                {mk.panel}
                {meas.panel}
                {scan.panel}
              </>
            )
          ) : pdf ? <PdfDrawing p={p} disabled={disabled} sel={sel} onSel={onSel} balloonMode={balloonMode && !disabled} balloonTools={balloonTools} canMark={canScan} />
          : url ? (<>{(balloonTools || mk.tools) && <div className="no-print mb-2 flex flex-wrap items-center gap-2">{balloonTools}{mk.tools}</div>}<ImageBalloons url={url} p={p} sel={sel} onSel={onSel} mode={ballooning} alt="Zeichnung" editable={!disabled && !mk.active} marks={mk} />{mk.panel}</>)
            : <p className="text-xs text-slate-500">Datei wird geladen …</p>)}
        </>
      )}
    </Card>
    </>
  );
}
