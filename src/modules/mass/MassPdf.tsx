'use client';
// Maßprotokoll · PDF-Zeichnung (AP 2i): Seite mit pdf.js im eigenen Viewer (Zoom, Verschieben, Vollbild wie DXF),
// Ballons in PDF-Punkten je Seite; Maßtext anklicken → Maßzeile mit SOLL/Toleranz, „Alle Maße dieser Seite“ als Entwurf.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { LuChevronLeft, LuChevronRight, LuListPlus } from 'react-icons/lu';
import type { MassProtokoll } from '../../types';
import { mul, type Box, type Mat } from '../../lib/dxf/geom';
import { loadPage, loadPdf, renderPage, renderQuality, type PdfFile, type PdfPage } from '../../lib/pdf/pdf';
import { Btn } from '../../components/ui';
import { DxfViewer, type View, type ViewLayer } from '../../components/DxfViewer';
import { useMarkup } from './MassMarkup';
import { addAllPdfDims, freePdfDims, pdfBalloonClick, pdfBalloonOverlay } from './MassBalloons';

const NO_LAYERS: ViewLayer[] = [];

export function PdfDrawing({ p, disabled, sel, onSel, balloonMode, balloonTools, canMark }: { p: MassProtokoll; disabled: boolean; sel: string | null; onSel: (id: string) => void; balloonMode: boolean; balloonTools: ReactNode; canMark: boolean }) {
  const fileId = p.file?.id;
  const [file, setFile] = useState<{ id: string; f: PdfFile | null; error: string | null } | null>(null);
  const [page, setPage] = useState(1);
  const [pg, setPg] = useState<PdfPage | null>(null);
  const [q, setQ] = useState(0);
  const [bmp, setBmp] = useState<{ c: HTMLCanvasElement; q: number; n: number } | null>(null);
  const mk = useMarkup(p, 'pdf', pg?.n ?? page, canMark);
  const ballooning = balloonMode && !mk.active;

  useEffect(() => {
    if (!fileId) return;
    let live = true;
    setFile(null); setPg(null); setBmp(null); setPage(1);
    loadPdf(fileId).then((f) => live && setFile({ id: fileId, f, error: null })).catch((e: Error) => live && setFile({ id: fileId, f: null, error: e.message }));
    return () => { live = false; };
  }, [fileId]);
  const f = file?.id === fileId ? file?.f ?? null : null;
  const pages = f?.pages ?? 0;

  // ausgewählter Ballon auf einer anderen Seite → dorthin blättern
  const selPage = p.rows.find((r) => r.id === sel)?.balloon;
  useEffect(() => { if (selPage?.src === 'pdf' && selPage.page && selPage.page !== page && selPage.page <= pages) setPage(selPage.page); }, [selPage?.src, selPage?.page, pages]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!f) return;
    let live = true;
    const n = Math.min(Math.max(1, page), f.pages);
    loadPage(f, n).then((x) => live && setPg(x)).catch(() => live && setPg(null));
    return () => { live = false; };
  }, [f, page]);

  // Auflösung folgt dem Zoom (Zweierpotenzen, verzögert) – scharf auch bei starker Vergrößerung
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onView = useCallback((v: View, dpr: number) => {
    if (!pg) return;
    const want = renderQuality(pg.w, pg.h, v.s, dpr);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setQ(want), 150);
  }, [pg]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  useEffect(() => {
    if (!pg || !q) return;
    if (bmp && bmp.n === pg.n && bmp.q === q) return;
    const sig = { cancelled: false };
    renderPage(pg, q, sig).then((c) => { if (c && !sig.cancelled) setBmp({ c, q, n: pg.n }); });
    return () => { sig.cancelled = true; };
  }, [pg, q]); // eslint-disable-line react-hooks/exhaustive-deps

  const under = useCallback((ctx: CanvasRenderingContext2D, V: Mat) => {
    if (!pg) return;
    ctx.setTransform(V[0], V[1], V[2], V[3], V[4], V[5]);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, pg.w, pg.h);
    if (bmp && bmp.n === pg.n) {
      const M = mul(V, [1 / bmp.q, 0, 0, -1 / bmp.q, 0, pg.h]);
      ctx.setTransform(M[0], M[1], M[2], M[3], M[4], M[5]);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp.c, 0, 0);
      ctx.setTransform(V[0], V[1], V[2], V[3], V[4], V[5]);
    }
    ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 1 / Math.abs(V[0]); ctx.strokeRect(0, 0, pg.w, pg.h);
  }, [pg, bmp]);
  const extraBox = useMemo<Box | undefined>(() => (pg ? { min: [0, 0], max: [pg.w, pg.h] } : undefined), [pg]);
  const diag = pg ? Math.hypot(pg.w, pg.h) : 1000;
  const free = pg && !disabled ? freePdfDims(p, pg.n, pg.groups) : [];
  const onPage = (n: number) => p.rows.filter((r) => r.balloon?.src === 'pdf' && (r.balloon.page ?? 1) === n).length;

  if (file?.id === fileId && file?.error) return <p className="text-xs text-red-700">{file.error}</p>;
  if (!f || !pg) return <p className="text-xs text-slate-500" data-testid="pdf-loading">PDF wird gelesen …</p>;
  return (
    <>
    <DxfViewer layers={NO_LAYERS} under={under} extraBox={extraBox} onView={onView} fitKey={`${fileId}|${pg.n}`} testId="pdf-view" unit="pt"
      overlay={(api) => <>{mk.overlay(api.toScreen)}{pdfBalloonOverlay(api, p, pg.n, pg.groups, sel, onSel, ballooning, !disabled && !mk.active)}</>}
      onDraw={mk.viewerDraw}
      onClick={(e, api) => { if (ballooning) pdfBalloonClick(p, pg.n, pg.groups, diag, e.world, api, onSel); }}
      cursor={ballooning ? 'crosshair' : undefined}
      toolbar={<>
        {pages > 1 && (
          <span className="flex items-center gap-1 text-xs font-semibold text-slate-700" data-testid="pdf-pages">
            <Btn small variant="secondary" icon={<LuChevronLeft />} disabled={pg.n <= 1} onClick={() => setPage(pg.n - 1)} aria-label="Vorige Seite" />
            <select aria-label="Seite" value={pg.n} onChange={(e) => setPage(Number(e.target.value))} className="rounded-lg border border-slate-200 px-1.5 py-1 text-xs" data-testid="pdf-page">
              {Array.from({ length: pages }, (_, i) => i + 1).map((n) => <option key={n} value={n}>Seite {n} / {pages}{onPage(n) ? ` · ${onPage(n)} Ballons` : ''}</option>)}
            </select>
            <Btn small variant="secondary" icon={<LuChevronRight />} disabled={pg.n >= pages} onClick={() => setPage(pg.n + 1)} aria-label="Nächste Seite" />
          </span>
        )}
        {balloonTools}
        {mk.tools}
        {free.length > 0 && <Btn small variant="secondary" icon={<LuListPlus />} onClick={() => addAllPdfDims(p, pg.n, pg.groups, diag)} data-testid="all-pdf-dims">Alle Maßtexte dieser Seite übernehmen ({free.length})</Btn>}
        {pg.groups.length === 0 && <span className="text-[11px] text-amber-800">Seite enthält keinen Text (gescannt?) – Ballons nur an freien Stellen.</span>}
      </>} />
    {mk.panel}
    </>
  );
}
