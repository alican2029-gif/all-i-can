'use client';
// Maßprotokoll · Ist-Scans (AP 2e): DXF aus der Messmaschine hochladen (mehrere je Protokoll: Stichproben/Ansichten),
// Überlagerung Soll (grün) / Ist (rot), geführte 2-Punkt-Ausrichtung (Nullpunkt + Kante) oder Best-Fit über 3–50 Punktpaare (AP 2j),
// Ausrichtung erst mit „Prüfen & Übernehmen“.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { LuCheck, LuCrosshair, LuEye, LuEyeOff, LuFileCode2, LuRotateCcw, LuScanLine, LuTrash2, LuUpload, LuX } from 'react-icons/lu';
import type { DxfUnits, MassAlign, MassProtokoll, MassScan } from '../../types';
import { actP } from '../../lib/pruefStore';
import { putFile } from '../../lib/fileStore';
import { fileSha256 } from '../../lib/dokStore';
import { DXF_MIME, inspectDxf, loadDxf } from '../../lib/dxf/load';
import { IDENT, align2, alignFit, apply, boxOk, fitOutliers, inv, translate, type Mat, type Pt } from '../../lib/dxf/geom';
import type { DxfDoc } from '../../lib/dxf/parse';
import { SNAP_LABEL, SnapIndex, gridSize, nearestOnShapes, snapPoints, type SnapKind, type SnapPt } from '../../lib/dxf/snap';
import { DEMO_SCAN_NAMES, demoScanDxf } from '../../lib/dxf/demo';
import { alignText, fmtNum } from '../../lib/pruefLogic';
import { uuid } from '../../lib/util';
import { toast } from '../../lib/toast';
import { Btn } from '../../components/ui';
import type { ViewApi, ViewLayer, ViewerPointer } from '../../components/DxfViewer';
import { cx } from '../../lib/util';

export const SOLL_GREEN = '#15803d';
export const IST_RED = '#dc2626';
const MAX_FILE = 25 * 1024 * 1024;

// ---------- Fang je Datei (einmal gebaut) ----------
const snapCache = new WeakMap<DxfDoc, SnapIndex>();
export function snapIndexOf(doc: DxfDoc): SnapIndex {
  let s = snapCache.get(doc);
  if (!s) {
    const w = boxOk(doc.box) ? Math.max(doc.box.max[0] - doc.box.min[0], doc.box.max[1] - doc.box.min[1]) : 100;
    s = new SnapIndex(snapPoints(doc.shapes), gridSize(w, w));
    snapCache.set(doc, s);
  }
  return s;
}
/** Fang an einer Datei, die mit Matrix m in der Ansicht liegt: Ergebnis in Datei- und Ansichtskoordinaten */
export function snapOn(doc: DxfDoc, m: Mat, world: Pt, api: ViewApi, radiusPx = 14): { local: Pt; world: Pt; kind: SnapKind | 'frei'; snap: SnapPt | null } {
  const im = inv(m);
  const local = apply(im, world);
  const k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
  const r = api.px(radiusPx) / k;
  const sp = snapIndexOf(doc).nearest(local, r) ?? nearestOnShapes(doc.shapes, local, r);
  return sp ? { local: sp.p, world: apply(m, sp.p), kind: sp.kind, snap: sp } : { local, world, kind: 'frei', snap: null };
}

/** Fang-Marke wie im CAD: Quadrat = Endpunkt, Dreieck = Mitte, Kreis = Mittelpunkt, Raute = Quadrant, Kreuz = Punkt */
export function SnapMark({ p, kind, color = '#7c3aed' }: { p: Pt; kind: SnapKind | 'frei'; color?: string }) {
  const [x, y] = p; const s = 7;
  const common = { fill: 'none', stroke: color, strokeWidth: 2 } as const;
  return (
    <g data-snap={kind}>
      {kind === 'end' && <rect x={x - s} y={y - s} width={2 * s} height={2 * s} {...common} />}
      {kind === 'mid' && <polygon points={`${x},${y - s} ${x + s},${y + s} ${x - s},${y + s}`} {...common} />}
      {kind === 'center' && <circle cx={x} cy={y} r={s} {...common} />}
      {kind === 'quad' && <polygon points={`${x},${y - s} ${x + s},${y} ${x},${y + s} ${x - s},${y}`} {...common} />}
      {kind === 'near' && <path d={`M${x - s} ${y - s}L${x + s} ${y - s}L${x - s} ${y + s}L${x + s} ${y + s}Z`} {...common} />}
      {kind === 'node' && <path d={`M${x - s} ${y - s}L${x + s} ${y + s}M${x + s} ${y - s}L${x - s} ${y + s}`} {...common} />}
      {kind === 'frei' && <path d={`M${x - s} ${y}H${x + s}M${x} ${y - s}V${y + s}`} stroke={color} strokeWidth={1} />}
      {kind !== 'frei' && <text x={x + 10} y={y - 9} fontSize={10} fill={color} fontWeight={600}>{SNAP_LABEL[kind]}</text>}
    </g>
  );
}

/** Alle Ist-Scans eines Protokolls lesen */
export function useScanDocs(scans: MassScan[] | undefined) {
  const [docs, setDocs] = useState<Record<string, DxfDoc | string>>({});
  const key = (scans ?? []).map((s) => s.id).join(',');
  useEffect(() => {
    let live = true;
    for (const s of scans ?? []) {
      if (docs[s.id]) continue;
      loadDxf(s.file.id, s.units, false).then((d) => live && setDocs((x) => ({ ...x, [s.id]: d }))).catch((e: Error) => live && setDocs((x) => ({ ...x, [s.id]: e.message })));
    }
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return docs;
}

/** Lage eines Scans in der Ansicht: Ausrichtung, sonst grob über die Rahmenmitte auf die Soll-Zeichnung geschoben */
export function scanMat(s: MassScan, doc: DxfDoc, soll: DxfDoc | null): Mat {
  if (s.align) return s.align.m;
  if (!soll || !boxOk(soll.box) || !boxOk(doc.box)) return IDENT;
  const c = (b: DxfDoc['box']): Pt => [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2];
  const a = c(soll.box), b = c(doc.box);
  return translate(a[0] - b[0], a[1] - b[1]);
}

async function storeScan(p: MassProtokoll, blob: Blob, name: string, sample: string) {
  if (blob.size > MAX_FILE) throw new Error('Datei größer als 25 MB.');
  const doc = await inspectDxf(blob);
  if (!doc.shapes.length) throw new Error('Der Scan enthält keine darstellbare Geometrie.');
  const typed = blob.type === DXF_MIME ? blob : new Blob([blob], { type: DXF_MIME });
  const id = uuid();
  const sha256 = await fileSha256(typed);
  await putFile(id, typed);
  const units: DxfUnits = doc.units ?? 'mm';
  const scan: MassScan = { id: uuid(), name: name.slice(0, 200), sample: sample.trim().slice(0, 120), file: { id, name: name.slice(0, 200), mime: DXF_MIME, size: typed.size, sha256, units }, units, align: null, alignedBy: '', alignedAt: '', createdAt: new Date().toISOString() };
  const r = actP.addScan(p.id, scan);
  if (!r.ok) throw new Error(r.msg);
  return scan;
}

// ---------- Ausrichtung ----------
type AlignStep = 0 | 1 | 2 | 3;
interface AlignState { scanId: string; step: AlignStep; soll: Pt[]; ist: Pt[]; mirror: boolean; mode: 'two' | 'fit' }
export const FIT_MIN = 3, FIT_MAX = 50;
/** Best-Fit: Rest über diesem Wert (mm) gelb markieren – meist falsches Gegenstück oder falscher Fang */
const FIT_WARN_MM = 0.1;
type Preview = { m: Mat; dl: number; fit?: undefined } | { m: Mat; fit: { res: number[]; rms: number; max: number; out: number[] }; dl?: undefined } | { error: string };
const STEP_TEXT = ['Nullpunkt auf der SOLL-Zeichnung (grün) anklicken', 'denselben Nullpunkt am IST-Scan (rot) anklicken', 'Punkt auf der Bezugskante der SOLL-Zeichnung anklicken', 'denselben Kantenpunkt am IST-Scan anklicken'];

export interface ScanStage {
  layers: ViewLayer[];
  overlay: (api: ViewApi) => ReactNode;
  onClick?: (e: ViewerPointer, api: ViewApi) => void;
  onMove?: (e: ViewerPointer | null, api: ViewApi) => void;
  cursor?: string;
  tools: ReactNode;
  panel: ReactNode;
  sollColor: string;
  /** für 2f: sichtbare Scans mit Lage */
  visible: { scan: MassScan; doc: DxfDoc; m: Mat }[];
  /** Messwerkzeug (2f) darf Klicks bekommen */
  busy: boolean;
}

export function useScanStage(p: MassProtokoll, soll: DxfDoc | null, editable: boolean): ScanStage {
  const scans = p.scans ?? [];
  const docs = useScanDocs(scans);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [al, setAl] = useState<AlignState | null>(null);
  const [hover, setHover] = useState<{ world: Pt; kind: SnapKind | 'frei' } | null>(null);
  const [sample, setSample] = useState('');
  const [busy, setBusy] = useState(false);

  const visible = useMemo(() => scans.filter((s) => !hidden.has(s.id) && typeof docs[s.id] === 'object').map((s) => {
    const doc = docs[s.id] as DxfDoc;
    return { scan: s, doc, m: scanMat(s, doc, soll) };
  }), [scans, docs, hidden, soll]);
  const layers = useMemo<ViewLayer[]>(() => visible.map((v) => ({ key: `scan:${v.scan.id}:${v.scan.align ? 'a' : 'r'}`, doc: v.doc, color: IST_RED, m: v.m, width: 1.1 })), [visible]);
  const overlayOn = visible.length > 0;

  // Vorschau der Ausrichtung, sobald 4 Punkte da sind
  const preview = useMemo<Preview | null>(() => {
    if (!al) return null;
    if (al.mode === 'fit') {
      const n = Math.min(al.soll.length, al.ist.length);
      if (n < FIT_MIN) return null;
      try {
        const s = al.soll.slice(0, n), i = al.ist.slice(0, n);
        const f = alignFit(s, i, al.mirror);
        return { m: f.m, fit: { res: f.res, rms: f.rms, max: f.max, out: fitOutliers(s, i, al.mirror) } };
      } catch (e) { return { error: (e as Error).message }; }
    }
    if (al.soll.length < 2 || al.ist.length < 2) return null;
    try { return align2(al.soll[0], al.soll[1], al.ist[0], al.ist[1], al.mirror); } catch (e) { return { error: (e as Error).message }; }
  }, [al]);
  const alignScan = al ? visible.find((v) => v.scan.id === al.scanId) : undefined;
  const target: 'soll' | 'ist' | null = !al ? null
    : al.mode === 'fit' ? (al.soll.length > al.ist.length ? 'ist' : al.soll.length >= FIT_MAX ? null : 'soll')
    : !(al.soll.length === 2 && al.ist.length === 2) ? (al.step % 2 === 0 ? 'soll' : 'ist') : null;

  const pick = (e: ViewerPointer, api: ViewApi) => {
    if (!al || !target) return;
    if (target === 'soll') {
      if (!soll) return;
      const s = snapOn(soll, IDENT, e.world, api);
      setAl({ ...al, soll: [...al.soll, s.local], step: Math.min(3, al.step + 1) as AlignStep });
    } else {
      if (!alignScan) return;
      const s = snapOn(alignScan.doc, alignScan.m, e.world, api);
      // Ist-Punkte in Scan-Koordinaten (unabhängig von der Lage in der Ansicht; Spiegelung rechnet align2)
      setAl({ ...al, ist: [...al.ist, s.local], step: Math.min(3, al.step + 1) as AlignStep });
    }
  };
  const move = (e: ViewerPointer | null, api: ViewApi) => {
    if (!e || !target) { setHover(null); return; }
    if (target === 'soll' && soll) { const s = snapOn(soll, IDENT, e.world, api); setHover({ world: s.world, kind: s.kind }); }
    else if (target === 'ist' && alignScan) { const s = snapOn(alignScan.doc, alignScan.m, e.world, api); setHover({ world: s.world, kind: s.kind }); }
  };
  const accept = () => {
    if (!al || !preview || 'error' in preview) return;
    const m = preview.m.map((v) => Math.round(v * 1e9) / 1e9) as MassAlign['m'];
    const r6 = (q: Pt): [number, number] => [Math.round(q[0] * 1e6) / 1e6, Math.round(q[1] * 1e6) / 1e6];
    if (preview.fit) {
      const n = preview.fit.res.length;
      const a: MassAlign = { m, soll: al.soll.slice(0, n).map(r6), ist: al.ist.slice(0, n).map(r6), method: 'fit', rms: Math.round(preview.fit.rms * 1e6) / 1e6, max: Math.round(preview.fit.max * 1e6) / 1e6, ...(al.mirror ? { mirror: true } : {}) };
      actP.updateScan(p.id, al.scanId, { align: a });
      const warn = preview.fit.max > FIT_WARN_MM || preview.fit.out.length > 0;
      toast(warn ? `Ausgerichtet (Best-Fit) – Achtung: größter Rest ${fmtNum(preview.fit.max, 3)} mm${preview.fit.out.length ? `, auffällig: Paar ${preview.fit.out.map((i) => i + 1).join(', ')}` : ''}.` : `Ist-Scan per Best-Fit aus ${n} Punktpaaren ausgerichtet.`, warn ? 'warn' : 'ok');
    } else {
      const a: MassAlign = { m, soll: [al.soll[0], al.soll[1]], ist: [al.ist[0], al.ist[1]], ...(al.mirror ? { mirror: true } : {}), dl: Math.round(preview.dl * 1e4) / 1e4 };
      actP.updateScan(p.id, al.scanId, { align: a });
      toast(Math.abs(a.dl ?? 0) > 0.5 ? `Ausgerichtet – Achtung: Bezugsstrecke weicht ${fmtNum(a.dl ?? 0, 2)} % ab (Maßstab/Einheit prüfen).` : 'Ist-Scan ausgerichtet.', Math.abs(a.dl ?? 0) > 0.5 ? 'warn' : 'ok');
    }
    setAl(null);
  };
  /** Best-Fit: ein Paar entfernen bzw. letzten Punkt zurücknehmen */
  const dropPair = (i: number) => al && setAl({ ...al, soll: al.soll.filter((_, j) => j !== i), ist: al.ist.filter((_, j) => j !== i) });
  const undoLast = () => al && setAl(al.soll.length > al.ist.length ? { ...al, soll: al.soll.slice(0, -1) } : { ...al, ist: al.ist.slice(0, -1) });
  const fitOut = preview && 'fit' in preview && preview.fit ? new Set(preview.fit.out) : new Set<number>();

  const overlay = (api: ViewApi) => (
    <g>
      {al && al.soll.map((q, i) => <PickMark key={`s${i}`} p={api.toScreen(q)} label={al.mode === 'fit' ? `S${i + 1}` : i === 0 ? 'S0' : 'S1'} color={SOLL_GREEN} warn={fitOut.has(i)} />)}
      {al && alignScan && al.ist.map((q, i) => <PickMark key={`i${i}`} p={api.toScreen(apply(alignScan.m, q))} label={al.mode === 'fit' ? `I${i + 1}` : i === 0 ? 'I0' : 'I1'} color={IST_RED} warn={fitOut.has(i)} />)}
      {hover && target && <SnapMark p={api.toScreen(hover.world)} kind={hover.kind} color={target === 'soll' ? SOLL_GREEN : IST_RED} />}
    </g>
  );

  const upload = async (f: File) => {
    setBusy(true);
    try { await storeScan(p, f, f.name, sample); setSample(''); toast('Ist-Scan gespeichert – jetzt ausrichten.'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Datei nicht lesbar.', 'err'); }
    finally { setBusy(false); }
  };
  const demo = async (i: 0 | 1) => {
    setBusy(true);
    try { await storeScan(p, new Blob([demoScanDxf(i)], { type: DXF_MIME }), DEMO_SCAN_NAMES[i], sample || `Teil ${i + 1}`); setSample(''); toast('Demo-Scan gespeichert – jetzt ausrichten.'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Demo-Scan nicht gespeichert.', 'err'); }
    finally { setBusy(false); }
  };

  const tools = scans.length > 0 ? <span className="flex items-center gap-1.5 text-[11px] font-semibold"><span className="h-2 w-4 rounded" style={{ background: SOLL_GREEN }} />SOLL<span className="ml-1 h-2 w-4 rounded" style={{ background: IST_RED }} />IST</span> : null;

  const panel = (
    <div className="no-print mt-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-3" data-testid="scans">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1.5 text-sm font-bold text-slate-800"><LuScanLine /> Ist-Scans ({scans.length})</span>
        {editable && <>
          <input aria-label="Stichprobe / Ansicht" placeholder="Stichprobe / Ansicht (z. B. Teil 3, Draufsicht)" value={sample} onChange={(e) => setSample(e.target.value)} maxLength={120}
            className="min-w-[200px] flex-1 rounded-lg border border-slate-200 px-2 py-1.5 text-xs" data-testid="scan-sample" />
          <label className={cx('inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-red-600 px-3 py-1.5 text-xs font-semibold text-white', busy && 'opacity-50')}>
            <LuUpload /> Ist-Scan (DXF) hochladen
            <input type="file" accept=".dxf,image/vnd.dxf,application/dxf" className="hidden" disabled={busy} data-testid="scan-file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} />
          </label>
          <Btn small variant="secondary" icon={<LuFileCode2 />} disabled={busy} onClick={() => void demo(0)} data-testid="demo-scan-1">Demo-Scan Teil 1</Btn>
          <Btn small variant="secondary" icon={<LuFileCode2 />} disabled={busy} onClick={() => void demo(1)} data-testid="demo-scan-2">Demo-Scan Teil 2</Btn>
        </>}
      </div>
      {scans.length === 0 ? <p className="text-xs text-slate-500">Noch kein Ist-Scan. DXF aus der Messmaschine hochladen – er wird rot über die SOLL-Zeichnung gelegt.</p> : (
        <ul className="space-y-1.5">
          {scans.map((s) => {
            const d = docs[s.id];
            const on = !hidden.has(s.id);
            const aligning = al?.scanId === s.id;
            return (
              <li key={s.id} className={cx('flex flex-wrap items-center gap-2 rounded-xl bg-white px-2.5 py-2 text-xs ring-1', aligning ? 'ring-2 ring-violet-500' : 'ring-slate-200')} data-scan={s.name}>
                <button type="button" onClick={() => { const n = new Set(hidden); if (on) n.add(s.id); else n.delete(s.id); setHidden(n); }} aria-label={on ? 'ausblenden' : 'einblenden'} className="rounded p-1 text-slate-600 hover:bg-slate-100">{on ? <LuEye /> : <LuEyeOff />}</button>
                <span className="font-semibold text-slate-900">{s.name}</span>
                {s.sample && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px]">{s.sample}</span>}
                {typeof d === 'string' && <span className="text-red-700">{d}</span>}
                {s.align
                  ? <span className={cx('rounded-full px-2 py-0.5 text-[10px] font-bold', (s.align.method === 'fit' ? (s.align.max ?? 0) > FIT_WARN_MM : Math.abs(s.align.dl ?? 0) > 0.5) ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-800')} data-aligned={s.align.method ?? 'two'} title={alignText(s.align)}>
                      {s.align.method === 'fit' ? `Best-Fit · ${s.align.soll.length} Paare · RMS ${fmtNum(s.align.rms ?? 0, 3)} mm · max ${fmtNum(s.align.max ?? 0, 3)} mm` : `ausgerichtet${typeof s.align.dl === 'number' ? ` · Δ Bezugsstrecke ${fmtNum(s.align.dl, 3)} %` : ''}`}{s.alignedBy ? ` · ${s.alignedBy}` : ''}</span>
                  : <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">nicht ausgerichtet</span>}
                <span className="ml-auto flex gap-1">
                  {editable && typeof d === 'object' && !aligning && <Btn small variant="soft" icon={<LuCrosshair />} onClick={() => { const n = new Set(hidden); n.delete(s.id); setHidden(n); setAl({ scanId: s.id, step: 0, soll: [], ist: [], mirror: !!s.align?.mirror, mode: s.align?.method === 'fit' ? 'fit' : 'two' }); }} data-testid="scan-align">{s.align ? 'Neu ausrichten' : 'Ausrichten'}</Btn>}
                  {editable && s.align && !aligning && <Btn small variant="secondary" icon={<LuRotateCcw />} onClick={() => actP.updateScan(p.id, s.id, { align: null })}>Zurücksetzen</Btn>}
                  {editable && !aligning && <button type="button" aria-label={`Ist-Scan ${s.name} entfernen`} onClick={() => { const r = actP.removeScan(p.id, s.id); toast(r.msg, r.ok ? 'ok' : 'warn'); }} className="rounded-full p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"><LuTrash2 /></button>}
                </span>
                {aligning && al && (
                  <div className="mt-1 w-full rounded-xl border-2 border-dashed border-violet-300 bg-violet-50 p-2.5 text-violet-950" data-testid="align-box">
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <span className="font-bold">Ausrichtung</span>
                      <span className="inline-flex overflow-hidden rounded-lg ring-1 ring-violet-300" role="group" aria-label="Verfahren">
                        {(['two', 'fit'] as const).map((m) => (
                          <button key={m} type="button" aria-pressed={al.mode === m} data-testid={`align-mode-${m}`} onClick={() => al.mode !== m && setAl({ ...al, mode: m, step: 0, soll: [], ist: [] })}
                            className={cx('px-2.5 py-1 text-[11px] font-semibold', al.mode === m ? 'bg-violet-600 text-white' : 'bg-white text-violet-800 hover:bg-violet-100')}>{m === 'two' ? '2 Punkte (schnell)' : `Best-Fit (${FIT_MIN}–${FIT_MAX} Punktpaare)`}</button>
                        ))}
                      </span>
                    </div>
                    {al.mode === 'two' ? (
                      <ol className="mb-2 space-y-0.5">
                        {STEP_TEXT.map((t, i) => {
                          const count = al.soll.length + al.ist.length;   // Reihenfolge S0, I0, S1, I1
                          const done = i < count, now = i === count;
                          return <li key={t} className={cx('flex items-center gap-1.5', done ? 'text-emerald-800' : now ? 'font-bold' : 'text-violet-700/70')}>{done ? <LuCheck /> : <span className="w-3 text-center">{i + 1}</span>}{t}</li>;
                        })}
                      </ol>
                    ) : (
                      <div className="mb-2 space-y-1.5" data-testid="fit-box">
                        <p>Abwechselnd einen Punkt auf der SOLL-Zeichnung (grün) und denselben Punkt am IST-Scan (rot) anklicken – mindestens {FIT_MIN} Paare, gut über das ganze Teil verteilt (Ecken, Bohrungsmitten). Die Lage wird so berechnet, dass die Reste aller Paare zusammen am kleinsten sind; der Scan wird nie skaliert.</p>
                        <p className="font-bold" data-testid="fit-next">{target === 'soll' ? `Paar ${al.soll.length + 1}: Punkt auf der SOLL-Zeichnung anklicken` : target === 'ist' ? `Paar ${al.ist.length + 1}: denselben Punkt am IST-Scan anklicken` : `Höchstens ${FIT_MAX} Paare.`}</p>
                        {al.ist.length > 0 && (
                          <ul className="flex flex-wrap gap-1" aria-label="Punktpaare">
                            {al.ist.map((_, i) => {
                              const r = preview && 'fit' in preview && preview.fit ? preview.fit.res[i] : undefined;
                              const bad = fitOut.has(i) || (r ?? 0) > FIT_WARN_MM;
                              return (
                                <li key={i} className={cx('flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] ring-1', bad ? 'bg-amber-100 text-amber-900 ring-amber-300' : 'bg-white text-slate-700 ring-violet-200')} data-pair={i + 1} data-outlier={fitOut.has(i) || undefined}>
                                  {i + 1}{r != null && `: ${fmtNum(r, 4)} mm`}{fitOut.has(i) && ' · auffällig'}
                                  <button type="button" aria-label={`Paar ${i + 1} entfernen`} onClick={() => dropPair(i)} className="rounded-full p-0.5 text-slate-500 hover:bg-red-100 hover:text-red-700"><LuX /></button>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    )}
                    <label className="mb-2 flex items-center gap-1.5"><input type="checkbox" checked={al.mirror} onChange={(e) => setAl({ ...al, mirror: e.target.checked })} /> Scan ist gespiegelt (Rückseite gemessen)</label>
                    {preview && ('error' in preview ? <p className="font-semibold text-red-700">{preview.error}</p> : preview.fit ? (
                      <p className={cx('mb-2 rounded-lg px-2 py-1 font-semibold', preview.fit.max > FIT_WARN_MM || preview.fit.out.length ? 'bg-amber-100 text-amber-900' : 'bg-white text-slate-800')} data-testid="align-preview">
                        Vorschau: Drehung {fmtNum((Math.atan2(preview.m[1], preview.m[0]) * 180) / Math.PI, 3)}°, {preview.fit.res.length} Paare, Rest RMS {fmtNum(preview.fit.rms, 4)} mm, größter Rest {fmtNum(preview.fit.max, 4)} mm
                        {preview.fit.out.length > 0 ? ` – Paar ${preview.fit.out.map((i) => i + 1).join(', ')} passt nicht zu den übrigen (falscher Punkt?)` : preview.fit.max > FIT_WARN_MM ? ' – Punkte prüfen' : ''}.
                      </p>
                    ) : (
                      <p className={cx('mb-2 rounded-lg px-2 py-1 font-semibold', Math.abs(preview.dl) > 0.5 ? 'bg-amber-100 text-amber-900' : 'bg-white text-slate-800')} data-testid="align-preview">
                        Vorschau: Drehung {fmtNum((Math.atan2(preview.m[1], preview.m[0]) * 180) / Math.PI, 3)}°, Bezugsstrecke weicht {fmtNum(preview.dl, 3)} % ab{Math.abs(preview.dl) > 0.5 ? ' – Einheit oder falsche Punkte?' : ''}. Der Scan wird nicht skaliert.
                      </p>
                    ))}
                    <div className="flex flex-wrap gap-2">
                      <Btn small variant="success" icon={<LuCheck />} disabled={!preview || 'error' in preview || (al.mode === 'fit' && al.soll.length !== al.ist.length)} onClick={accept} data-testid="align-accept">Prüfen & Übernehmen</Btn>
                      {al.mode === 'fit' && <Btn small variant="secondary" icon={<LuRotateCcw />} disabled={!al.soll.length} onClick={undoLast} data-testid="fit-undo">Letzten Punkt zurück</Btn>}
                      <Btn small variant="secondary" icon={<LuRotateCcw />} onClick={() => setAl({ ...al, step: 0, soll: [], ist: [] })}>Punkte neu</Btn>
                      <Btn small variant="secondary" icon={<LuX />} onClick={() => { setAl(null); setHover(null); }}>Abbrechen</Btn>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  return {
    layers, overlay, tools, panel, visible, sollColor: overlayOn ? SOLL_GREEN : '#1e293b', busy: !!al,
    onClick: al ? pick : undefined, onMove: al ? move : undefined, cursor: al ? 'crosshair' : undefined,
  };
}

function PickMark({ p, label, color, warn }: { p: Pt; label: string; color: string; warn?: boolean }) {
  return (
    <g>
      {warn && <circle cx={p[0]} cy={p[1]} r={10} fill="none" stroke="#d97706" strokeWidth={2.5} />}
      <circle cx={p[0]} cy={p[1]} r={5} fill={color} stroke="#fff" strokeWidth={2} />
      <text x={p[0] + 8} y={p[1] + 14} fontSize={11} fontWeight={700} fill={color}>{label}</text>
    </g>
  );
}
