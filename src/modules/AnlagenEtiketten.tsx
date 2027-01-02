// QR-Etiketten für Anlagen bzw. Prüfmittel (je Werkzeug eigene Liste): Auswahl, Format, Vorschau 1:1 in mm, Druck (Etikettendrucker oder A4-Bogen).
// Der QR-Code enthält den Link auf das Gerät – die Kamera-App am Handy öffnet damit direkt die Detailseite.
import { useEffect, useMemo, useState } from 'react';
import { LuArrowLeft, LuPrinter, LuQrCode, LuTriangleAlert } from 'react-icons/lu';
import type { Asset, AssetKind } from '../types';
import { useStore } from '../lib/store';
import { usePerm } from '../lib/perm';
import { Link } from '../lib/router';
import { cx } from '../lib/util';
import { makeQr, qrPath } from '../lib/qr';
import { ASSET_KIND_SHORT, assetBase, assetMatches, assetUrl, findAssetByCode, isLocalOnly, normBase } from '../lib/assetLogic';
import { fitPt, labelLayout, textEm } from '../lib/labelLayout';
import { logLabelsPrinted, setLabelBase } from '../lib/assetStore';
import { LogoMark } from '../components/Logo';
import { Btn, Notice } from '../components/ui';

export interface LabelFormat { t: string; w: number; h: number; cols?: number; rows?: number; top?: number; left?: number; gapX?: number; gapY?: number }
/** Gängige Formate. A4-Bögen: Maße der Etiketten, die Seite wird lückenlos gefüllt (Randabstände je Bogen ggf. anpassen). */
export const LABEL_FORMATS: Record<string, LabelFormat> = {
  rolle50: { t: 'Etikettendrucker 50 × 30 mm', w: 50, h: 30 },
  rolle62: { t: 'Etikettendrucker 62 × 40 mm', w: 62, h: 40 },
  a4_70x37: { t: 'A4-Bogen 3 × 8 (70 × 37 mm)', w: 70, h: 37, cols: 3, rows: 8, top: 0.5, left: 0 },
  a4_105x74: { t: 'A4-Bogen 2 × 4 (105 × 74 mm) – groß, für Maschinen', w: 105, h: 74, cols: 2, rows: 4, top: 0.5, left: 0 },
};
const PREF_KEY = 'allican.etiketten';
const readPref = (): { fmt: string; due: boolean; skip: number } => {
  try { return { fmt: 'a4_70x37', due: false, skip: 0, ...JSON.parse(localStorage.getItem(PREF_KEY) || '{}') }; } catch { return { fmt: 'a4_70x37', due: false, skip: 0 }; }
};
const monthYear = (iso: string | null) => (iso ? `${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '–');

/** Ein QR-Code als SVG (scharfe Kanten, skaliert verlustfrei) */
export function QrSvg({ text, sizeMm, ecc = 'Q', className, title }: { text: string; sizeMm?: number; ecc?: 'L' | 'M' | 'Q' | 'H'; className?: string; title?: string }) {
  const q = useMemo(() => makeQr(text, ecc), [text, ecc]);
  const n = q.size + 4;
  return (
    <svg viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges" role="img" aria-label={title ?? `QR-Code: ${text}`} className={className} style={sizeMm ? { width: `${sizeMm}mm`, height: `${sizeMm}mm` } : undefined} data-qr={text}>
      <rect width={n} height={n} fill="#fff" /><path d={qrPath(q, 2)} fill="#000" />
    </svg>
  );
}

const nowrap = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } as const;
/** Ein Etikett, Maße in mm. Aufteilung und Schriftgrößen: src/lib/labelLayout.ts (kein Wort und keine Nummer wird abgeschnitten). */
export function AssetLabel({ a, base, f, due }: { a: Asset; base: string; f: LabelFormat; due: boolean }) {
  const { pad, qr, text, k, nrPt, namePt } = labelLayout(f.w, f.h, a.nr, a.name);
  const fit = (t: string, pt: number) => `${fitPt(textEm(t), text, pt * k, 4.5)}pt`;
  const info = `${ASSET_KIND_SHORT[a.kind]}${a.serial ? ` · SN ${a.serial}` : ''}`;
  const dueKind = a.checkKind || 'Prüfung', dueDate = `bis ${monthYear(a.nextDue)}`;
  // Extrafette Schrift läuft breiter (Faktor 1,15); wird es trotzdem eng, kürzt nur die Prüfart, nie das Datum
  const duePt = fitPt(textEm(`${dueKind} ${dueDate}`) * 1.15, text - 1.6 * k - 0.5, 6 * k, 4);
  const scan = 'Scannen: Status · Defekt melden';
  return (
    <div className="flex items-center overflow-hidden bg-white text-black" style={{ width: `${f.w}mm`, height: `${f.h}mm`, padding: `${pad}mm`, gap: `${pad}mm`, fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif' }} data-testid="asset-label">
      <QrSvg text={assetUrl(base, a.nr)} sizeMm={qr} title={`QR-Code ${a.nr}`} className="shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col justify-center [&>*]:shrink-0" style={{ lineHeight: 1.15, gap: `${1.1 * k}mm` }}>
        <div className="flex items-center" style={{ gap: `${0.8 * k}mm`, fontSize: `${5.2 * k}pt`, fontWeight: 700, letterSpacing: '0.04em', whiteSpace: 'nowrap' }}><LogoMark size={Math.round(11 * k)} /><span>ALL I CAN</span></div>
        <div style={{ ...nowrap, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: `${nrPt}pt`, fontWeight: 800, letterSpacing: '-0.01em' }} data-testid="asset-label-nr">{a.nr}</div>
        <div lang="de" className="overflow-hidden" style={{ fontSize: `${namePt}pt`, fontWeight: 600, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflowWrap: 'anywhere' }} data-testid="asset-label-name">{a.name}</div>
        {due && a.intervalMonths > 0 ? (
          <div className="flex" style={{ maxWidth: '100%', gap: '0.3em', whiteSpace: 'nowrap', fontSize: `${duePt}pt`, fontWeight: 800, border: '0.25mm solid #000', padding: `${0.3 * k}mm ${0.8 * k}mm`, alignSelf: 'flex-start' }} data-testid="asset-label-due"><span className="min-w-0" style={nowrap}>{dueKind}</span><span className="shrink-0">{dueDate}</span></div>
        ) : (
          <div style={{ ...nowrap, fontSize: fit(info, 5) }}>{info}</div>
        )}
        <div style={{ fontSize: fit(scan, 4.8), fontWeight: 600 }}>{scan}</div>
      </div>
    </div>
  );
}

export function AssetLabels({ kind = 'maschine', preset }: { kind?: AssetKind; preset?: string }) {
  const perm = usePerm();
  const all = useStore((s) => s.assets ?? []);
  const saved = useStore((s) => s.settings.labelBaseUrl ?? '');
  const fallback = typeof location !== 'undefined' ? normBase(`${location.origin}${location.pathname}`) ?? '' : '';
  const [baseIn, setBaseIn] = useState(saved || fallback);
  const base = normBase(baseIn);
  const [pref, setPref] = useState(readPref);
  const f = LABEL_FORMATS[pref.fmt] ?? LABEL_FORMATS.a4_70x37;
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<Set<string>>(() => {
    const ids = (preset ?? '').split(',').map((x) => findAssetByCode(all, x)?.id).filter(Boolean) as string[];
    return new Set(ids.length ? ids : []);
  });
  useEffect(() => { try { localStorage.setItem(PREF_KEY, JSON.stringify(pref)); } catch { /* egal */ } }, [pref]);
  // Druckformat: Seite = Etikett (Rolle) bzw. A4 hoch (Bogen); Kopf-/Fußzeilen der Berichte abschalten
  useEffect(() => {
    const st = document.createElement('style');
    st.textContent = `@page { size: ${f.cols ? 'A4 portrait' : `${f.w}mm ${f.h}mm`}; margin: 0; } @page { @top-left { content: none } @top-right { content: none } @bottom-left { content: none } @bottom-right { content: none } } @media print { html, body { margin: 0 !important; background: #fff !important; } }`;
    document.head.appendChild(st);
    return () => { st.remove(); };
  }, [f]);

  if (!perm.editDok) return <div className="p-6"><Notice kind="warn">QR-Etiketten drucken dürfen Bearbeiter und QM-Leitung.</Notice><Link to={assetBase(kind)} className="mt-3 inline-block font-semibold text-brand-700 underline">Zurück</Link></div>;

  const active = all.filter((a) => a.active && a.kind === kind).sort((x, y) => x.nr.localeCompare(y.nr));
  const list = active.filter((a) => assetMatches(a, q));
  const chosen = active.filter((a) => sel.has(a.id));
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const perPage = f.cols && f.rows ? f.cols * f.rows : 1;
  const skip = f.cols ? Math.min(pref.skip, perPage - 1) : 0;
  const slots: (Asset | null)[] = [...Array<null>(skip).fill(null), ...chosen];
  const pages: (Asset | null)[][] = [];
  for (let i = 0; i < slots.length; i += perPage) pages.push(slots.slice(i, i + perPage));
  const print = () => {
    if (!base || !chosen.length) return;
    if (base !== saved) setLabelBase(base);
    logLabelsPrinted(chosen.map((a) => a.nr), base, f.t);
    window.print();
  };
  const local = base ? isLocalOnly(base) : false;

  return (
    <div className="min-h-screen bg-slate-200 print:bg-white">
      <div className="no-print border-b border-slate-300 bg-white px-4 py-3">
        <div className="mx-auto max-w-6xl space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <Link to={assetBase(kind)} className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline"><LuArrowLeft aria-hidden /> {kind === 'pruefmittel' ? 'Prüfmittel' : 'Anlagen'}</Link>
            <h1 className="flex items-center gap-2 text-xl font-semibold text-slate-900"><LuQrCode className="text-brand-700" aria-hidden /> QR-Etiketten drucken</h1>
            <Btn className="ml-auto" icon={<LuPrinter />} disabled={!base || !chosen.length} onClick={print} data-testid="label-print">{chosen.length ? `${chosen.length} Etikett${chosen.length === 1 ? '' : 'en'} drucken` : 'Geräte auswählen'}</Btn>
          </div>
          <div className="grid gap-3 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <div className="space-y-2">
              <label className="block"><span className="mb-1 block text-xs font-semibold text-slate-700">Adresse der App, wie Handys sie erreichen <span className="text-red-600">*</span></span>
                <input value={baseIn} onChange={(e) => setBaseIn(e.target.value)} className={cx('w-full rounded-xl border bg-white px-3 py-2 font-mono text-sm', base ? 'border-slate-300' : 'border-red-500')} placeholder="http://192.168.1.20:3001/" data-testid="label-base" spellCheck={false} /></label>
              {!base && <p className="text-xs font-semibold text-red-700">Bitte eine gültige Adresse eintragen (http:// oder https://).</p>}
              {local && <div className="flex gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="label-local"><LuTriangleAlert className="mt-0.5 shrink-0" aria-hidden /><span><b>„localhost“ funktioniert nur auf diesem Rechner.</b> Handys im WLAN brauchen die Netzwerk-Adresse des Rechners (App mit „npm run handy“ starten, Adresse z. B. http://192.168.…:3001) bzw. später die Adresse des Servers. Der App-Scanner findet die Geräte trotzdem über die Nummer.</span></div>}
              <div className="flex flex-wrap items-end gap-3">
                <label><span className="mb-1 block text-xs font-semibold text-slate-700">Format</span>
                  <select value={pref.fmt} onChange={(e) => setPref({ ...pref, fmt: e.target.value })} className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" data-testid="label-format">{Object.entries(LABEL_FORMATS).map(([k, v]) => <option key={k} value={k}>{v.t}</option>)}</select></label>
                {f.cols && <label><span className="mb-1 block text-xs font-semibold text-slate-700">Freie Felder überspringen</span>
                  <input type="number" min={0} max={perPage - 1} value={skip} onChange={(e) => setPref({ ...pref, skip: Math.max(0, Math.min(perPage - 1, Math.round(Number(e.target.value) || 0))) })} className="w-24 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" data-testid="label-skip" /></label>}
                <label className="inline-flex items-center gap-2 pb-2 text-sm text-slate-800"><input type="checkbox" checked={pref.due} onChange={(e) => setPref({ ...pref, due: e.target.checked })} className="h-4 w-4 accent-brand-700" data-testid="label-due" /> Fälligkeit aufdrucken</label>
              </div>
              {pref.due && <p className="text-xs text-slate-600">Mit Fälligkeit muss das Etikett nach jeder Prüfung neu gedruckt werden. Ohne Fälligkeit zeigt der QR-Code immer den aktuellen Stand.</p>}
              {f.cols && <p className="text-xs text-slate-600">Beim Drucken „Tatsächliche Größe / 100 %“ wählen, nicht „An Seite anpassen“. Vor dem ersten Bogen einmal auf Normalpapier testen und gegen das Etikettenblatt halten.</p>}
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-2">
              <div className="mb-2 flex items-center gap-2">
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Geräte filtern …" className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm" aria-label="Geräte filtern" />
                <Btn small variant="secondary" onClick={() => setSel(new Set([...sel, ...list.map((a) => a.id)]))} data-testid="label-all">Alle</Btn>
                <Btn small variant="secondary" onClick={() => setSel(new Set())}>Keine</Btn>
              </div>
              <ul className="max-h-48 space-y-0.5 overflow-auto" aria-label="Geräte">
                {list.map((a) => (
                  <li key={a.id}><label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-white"><input type="checkbox" checked={sel.has(a.id)} onChange={() => toggle(a.id)} className="h-4 w-4 accent-brand-700" data-testid="label-pick" /><span className="font-mono text-xs text-slate-600">{a.nr}</span><span className="truncate">{a.name}</span></label></li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>

      {!chosen.length ? <p className="no-print p-8 text-center text-slate-600">Rechts oben Geräte auswählen – die Vorschau erscheint hier in Originalgröße.</p> : !base ? null : (
        <div className="py-6 print:py-0" data-testid="label-sheets">
          {pages.map((pg, pi) => f.cols ? (
            <div key={pi} className="mx-auto mb-6 bg-white shadow-xl print:mb-0 print:shadow-none" style={{ width: '210mm', height: '296.5mm', paddingTop: `${f.top ?? 0}mm`, paddingLeft: `${f.left ?? 0}mm`, breakAfter: pi < pages.length - 1 ? 'page' : 'auto', overflow: 'hidden' }}>
              <div className="grid" style={{ gridTemplateColumns: `repeat(${f.cols}, ${f.w}mm)`, gridAutoRows: `${f.h}mm`, columnGap: `${f.gapX ?? 0}mm`, rowGap: `${f.gapY ?? 0}mm` }}>
                {pg.map((a, i) => a ? <div key={a.id} className="outline outline-1 outline-dashed outline-slate-300 print:outline-0"><AssetLabel a={a} base={base} f={f} due={pref.due} /></div> : <div key={`leer${i}`} className="bg-slate-100 print:bg-transparent" aria-hidden />)}
              </div>
            </div>
          ) : (
            <div key={pi} className="mx-auto mb-4 w-fit bg-white shadow-lg print:mb-0 print:shadow-none" style={{ breakAfter: pi < pages.length - 1 ? 'page' : 'auto' }}>
              {pg[0] && <AssetLabel a={pg[0]} base={base} f={f} due={pref.due} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
