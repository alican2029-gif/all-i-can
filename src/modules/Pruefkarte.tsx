// Werker-Prüfkarte: Inhaltsart „Prüfkarte“ einer Prüfanweisung (Dokumentenlenkung) + Werker-Ansicht für das Tablet an der Maschine.
// Eine Datenstruktur (Pruefkarte), drei Ansichten: Editor im Dokument, Karte (Vorschau / Druck A4 quer) und Vollbild an der Maschine.
// Revisionen, Freigabe (Vier-Augen, SHA-256), Archiv und Lesebestätigung kommen unverändert aus der Dokumentenlenkung.
import { CardBridge } from '../components/Bridge';
import { LuNfc } from 'react-icons/lu';
import { NfcRead } from '../components/NfcTag';
import { nfcSupported, writeTag } from '../lib/nfc';
import { routeFromTag, workplaceUrl } from '../lib/nfcLogic';
import { isLocalOnly, normBase } from '../lib/assetLogic';
import { HandoverTile } from './Uebergabe';
import { createElement, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import type { IconBaseProps, IconType } from 'react-icons';
import {
  LuArrowUpDown, LuBadgeCheck, LuBookOpenCheck, LuCheck, LuChevronLeft, LuChevronRight, LuCircle, LuCircleCheckBig, LuClipboardCheck, LuClock3, LuExpand, LuEye, LuFactory,
  LuFootprints, LuGauge, LuGlasses, LuHand, LuHardHat, LuHeadphones, LuImagePlus, LuInfinity, LuLayoutGrid, LuLock, LuLogOut, LuMinimize, LuMinus, LuMonitor, LuMoveUpRight,
  LuOctagonX, LuPackageX, LuPencilRuler, LuPhoneCall, LuPresentation, LuPrinter, LuRepeat, LuRotateCw, LuRuler, LuShieldCheck, LuShirt, LuSparkles, LuTrash2, LuTriangleAlert,
  LuTriangleRight, LuUndo2, LuX, LuArrowUp, LuArrowDown, LuCopy, LuPlus, LuClipboardPen, LuDownload, LuCircleX, LuListChecks, LuUsers,
  LuScale, LuThermometer, LuMicroscope, LuSearch, LuWrench, LuZap, LuMagnet, LuFlashlight, LuTimer, LuLayers, LuCrosshair, LuCamera, LuCompass, LuTarget, LuActivity,
  LuScanLine, LuDroplet, LuWeight, LuCog, LuHammer, LuLightbulb, LuDisc, LuCylinder, LuMoveHorizontal, LuWaves, LuFlaskConical, LuPlug, LuBolt, LuBox, LuScanSearch,
  LuRadar, LuCircleDot, LuSquareDashed, LuDrill, LuNut, LuSun, LuRadius, LuDiameter, LuMicrochip, LuBattery, LuPencil, LuImage,
} from 'react-icons/lu';
import type { DokFile, DokRevision, Dokument, PkFarbe, PkIntervall, PkMark, PkMarkTyp, PkMerkmal, PkMittel, PkMittelId, PkPruefmittel, PkPsa, PkReaktion, PkRecord, Pruefkarte } from '../types';
import { act, useStore } from '../lib/store';
import { canAccess, usePerm } from '../lib/perm';
import { Link, go } from '../lib/router';
import { cx, fmtDate, uid } from '../lib/util';
import { toast } from '../lib/toast';
import { defaultMe } from '../lib/tasks';
import { getFile } from '../lib/fileStore';
import { seedBlob } from '../lib/dokSeed';
import { parseNum } from '../lib/pruefLogic';
import { mustRead, openRev, readDue, revOf, validRev, latestRev } from '../lib/dokLogic';
import { actD } from '../lib/dokStore';
import {
  MAX_AKTION_WORTE, MAX_MERKMALE, pkEinheiten, PK_INTERVALL_LABEL, PK_MITTEL_LABEL, PK_PSA_LABEL, PK_REAKTION_LABEL, PK_REAKTION_TEXT, activeWorkplaces, cardBlockers, cardHints, customMittel, findWorkplace, isBuiltinMittel, mittelLabel, mittelUsage, fmtAbmass, fmtZahl, grenzen,
  inTol, intervallText, mNr, mStats, machinesOf, recordsOf, shopfloorCards, shopfloorGuides, sollText, stellen, teamsOf, teamsWithMachines, wortAnzahl, type PkHint,
} from '../lib/pkLogic';
import { currentName } from '../lib/auth';
import { Btn, Card, Dialog, Empty, Notice, SelectField, TextField, Toaster } from '../components/ui';
import { ArticlePicker } from '../components/ArticlePicker';
import { hitLabel, refForText, resolveArticle } from '../lib/articles';
import { TeamTile } from '../components/TeamTeaser';


// =====================================================================================================
// Piktogramme – jede Auswahl ist fest an genau ein Symbol gekoppelt (Lucide, gleiche Strichstärke)
// =====================================================================================================
/** Messschieber im Lucide-Stil (Lucide hat keinen) */
const LuCaliper: IconType = ({ size = '1em', strokeWidth = 2, ...rest }: IconBaseProps) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" {...rest}>
    <rect x="2" y="5" width="20" height="4" rx="1" /><path d="M3 9v11l3-4V9" /><rect x="9" y="3.5" width="6" height="7" rx="1" /><path d="M10 10.5V20l3-4v-5.5" /><path d="M18 7h2" />
  </svg>
);
export const MITTEL_ICON: Record<PkMittel, IconType> = { messschieber: LuCaliper, massband: LuRuler, messuhr: LuGauge, hoehenmess: LuArrowUpDown, winkelmesser: LuTriangleRight, lehre: LuPencilRuler, sicht: LuEye };
export const PSA_ICON: Record<PkPsa, IconType> = { handschuhe: LuHand, brille: LuGlasses, gehoer: LuHeadphones, schuhe: LuFootprints, helm: LuHardHat, kleidung: LuShirt };
export const REAKTION_ICON: Record<PkReaktion, IconType> = { stopp: LuOctagonX, schichtleiter: LuPhoneCall, sperren: LuLock, aussortieren: LuPackageX };
export const INTERVALL_ICON: Record<PkIntervall, IconType> = { jedes: LuInfinity, erstes: LuBadgeCheck, n: LuRotateCw, schicht: LuClock3, frei: LuRepeat };
const PSA_BLAU = '#005387'; // ISO 7010 Sicherheitsblau
const WARN_ROT = '#C8102E';
export const MARK_FARBE: Record<PkFarbe, string> = { gelb: '#FFD400', rot: '#E3001B', gruen: '#00A651', blau: '#0072CE' };
const MITTEL = Object.keys(PK_MITTEL_LABEL) as PkMittel[];
/** Feste Piktogramm-Auswahl für eigene Prüfmittel (gleiche Strichstärke wie die eingebauten) */
export const PM_ICONS: Record<string, { I: IconType; label: string }> = {
  caliper: { I: LuCaliper, label: 'Messschieber' }, ruler: { I: LuRuler, label: 'Lineal / Maßstab' }, gauge: { I: LuGauge, label: 'Messuhr / Anzeige' }, diameter: { I: LuDiameter, label: 'Durchmesser' },
  radius: { I: LuRadius, label: 'Radius' }, angle: { I: LuTriangleRight, label: 'Winkel' }, height: { I: LuArrowUpDown, label: 'Höhe' }, length: { I: LuMoveHorizontal, label: 'Länge' },
  template: { I: LuPencilRuler, label: 'Lehre / Schablone' }, thread: { I: LuNut, label: 'Gewinde / Mutter' }, pin: { I: LuCylinder, label: 'Dorn / Bolzen' }, ring: { I: LuDisc, label: 'Ring / Scheibe' },
  target: { I: LuTarget, label: 'Lage / Position' }, crosshair: { I: LuCrosshair, label: 'Koordinaten' }, compass: { I: LuCompass, label: 'Zirkel' }, square: { I: LuSquareDashed, label: 'Ebenheit / Kontur' },
  scale: { I: LuScale, label: 'Waage' }, weight: { I: LuWeight, label: 'Gewicht' }, torque: { I: LuWrench, label: 'Drehmoment' }, drill: { I: LuDrill, label: 'Schrauber / Bohrer' },
  hammer: { I: LuHammer, label: 'Härte / Schlag' }, layers: { I: LuLayers, label: 'Schichtdicke' }, magnet: { I: LuMagnet, label: 'Magnetisch' }, waves: { I: LuWaves, label: 'Rauheit / Ultraschall' },
  thermo: { I: LuThermometer, label: 'Temperatur' }, drop: { I: LuDroplet, label: 'Flüssigkeit / Dichtheit' }, flask: { I: LuFlaskConical, label: 'Labor / Chemie' }, micro: { I: LuMicroscope, label: 'Mikroskop' },
  lupe: { I: LuSearch, label: 'Lupe' }, scan: { I: LuScanLine, label: 'Scanner' }, scan3d: { I: LuScanSearch, label: 'Messsystem / 3D' }, camera: { I: LuCamera, label: 'Kamera' },
  light: { I: LuFlashlight, label: 'Lampe' }, sun: { I: LuSun, label: 'Lichtkabine' }, bulb: { I: LuLightbulb, label: 'Leuchte' }, eye: { I: LuEye, label: 'Sicht' },
  volt: { I: LuZap, label: 'Spannung' }, plug: { I: LuPlug, label: 'Elektrisch' }, battery: { I: LuBattery, label: 'Akku / Batterie' }, chip: { I: LuMicrochip, label: 'Elektronik' },
  activity: { I: LuActivity, label: 'Signal / Kurve' }, radar: { I: LuRadar, label: 'Sensor' }, timer: { I: LuTimer, label: 'Zeit' }, cog: { I: LuCog, label: 'Funktion' },
  bolt: { I: LuBolt, label: 'Schraube' }, dot: { I: LuCircleDot, label: 'Punkt' }, box: { I: LuBox, label: 'Verpackung' }, other: { I: LuGauge, label: 'Sonstiges' },
};
/** Ein Prüfmittel als Symbol – eingebaut, eigenes Piktogramm oder eigenes Bild. Unbekannte ids zeigen ein neutrales Symbol. */
export function MittelGlyph({ id, size = 24, strokeWidth, className, title }: { id: PkMittelId; size?: number; strokeWidth?: number; className?: string; title?: string }) {
  const p = useStore((s) => (isBuiltinMittel(id) ? undefined : customMittel(s, id)));
  const url = usePhotoUrl(p?.image ?? null);
  if (isBuiltinMittel(id)) { const I = MITTEL_ICON[id]; return <I size={size} strokeWidth={strokeWidth} className={className} aria-hidden={title ? undefined : true} aria-label={title} />; }
  if (p?.image) return url ? <img src={url} alt={title ?? ''} width={size} height={size} className={cx('shrink-0 rounded object-contain', className)} style={{ width: size, height: size }} data-testid="pm-img" /> : <span className={className} style={{ display: 'inline-block', width: size, height: size }} aria-hidden />;
  const I = (p && PM_ICONS[p.icon]?.I) || LuGauge;
  return <I size={size} strokeWidth={strokeWidth} className={className} aria-hidden={title ? undefined : true} aria-label={title} />;
}
const PSA = Object.keys(PK_PSA_LABEL) as PkPsa[];
const REAKTION = Object.keys(PK_REAKTION_LABEL) as PkReaktion[];
const INTERVALL = Object.keys(PK_INTERVALL_LABEL) as PkIntervall[];

// =====================================================================================================
// Foto aus dem Datei-Speicher (IndexedDB; Beispiel-Fotos aus dem Seed)
// =====================================================================================================
export function usePhotoUrl(photo: DokFile | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const id = photo?.id;
  useEffect(() => {
    if (!id) { setUrl(null); return; }
    let alive = true;
    let u: string | null = null;
    void (async () => {
      const blob = (await getFile(`dok:${id}`).catch(() => undefined)) ?? seedBlob(id);
      if (!alive || !blob) return;
      u = URL.createObjectURL(blob);
      setUrl(u);
    })();
    return () => { alive = false; if (u) URL.revokeObjectURL(u); };
  }, [id]);
  return url;
}

// =====================================================================================================
// Markierungen (SVG) – Editor und Karte zeichnen dieselbe Geometrie
// =====================================================================================================
/** Nummer des Prüfmerkmals als Ballon (wie in der Zeichnung): schwarzer Kreis mit weißer Zahl */
function Balloon({ x, y, nr, W, H }: { x: number; y: number; nr: number; W: number; H: number }) {
  const r = Math.max(W, H) * 0.028;
  const cx = Math.min(W - r - 2, Math.max(r + 2, x)), cy = Math.min(H - r - 2, Math.max(r + 2, y));
  return <g data-testid="pk-balloon" data-nr={nr}><circle cx={cx} cy={cy} r={r} fill="#111827" stroke="#fff" strokeWidth={r * 0.2} /><text x={cx} y={cy + r * 0.38} textAnchor="middle" fontSize={r * 1.15} fontWeight={800} fontFamily="Arial, Helvetica, sans-serif" fill="#fff">{nr}</text></g>;
}
export function MarkShapes({ m, W, H, nr }: { m: PkMark; W: number; H: number; nr?: number | null }) {
  const sw = Math.max(W, H) * 0.009;
  const f = MARK_FARBE[m.farbe];
  const k = '#000';
  const x1 = m.x1 * W, y1 = m.y1 * H, x2 = m.x2 * W, y2 = m.y2 * H;
  const ball = nr ? (m.typ === 'pfeil' ? <Balloon x={x1 - (x2 - x1) * 0.12} y={y1 - (y2 - y1) * 0.12} nr={nr} W={W} H={H} /> : m.typ === 'markierung' ? <Balloon x={Math.max(x1, x2)} y={Math.min(y1, y2)} nr={nr} W={W} H={H} /> : <Balloon x={x2} y={y2 - Math.max(W, H) * 0.04} nr={nr} W={W} H={H} />) : null;
  return <g>{shape()}{ball}</g>;
  function shape() {
  if (m.typ === 'pfeil') {
    const w = Math.atan2(y2 - y1, x2 - x1);
    const kopf = sw * 4.2;
    const bx = x2 - Math.cos(w) * kopf * 0.9, by = y2 - Math.sin(w) * kopf * 0.9;
    const p = (dw: number, l: number) => `${x2 - Math.cos(w) * l + Math.cos(w + Math.PI / 2) * dw},${y2 - Math.sin(w) * l + Math.sin(w + Math.PI / 2) * dw}`;
    const pts = `${x2},${y2} ${p(kopf * 0.6, kopf)} ${p(-kopf * 0.6, kopf)}`;
    return <g strokeLinecap="round" strokeLinejoin="round"><line x1={x1} y1={y1} x2={bx} y2={by} stroke={k} strokeWidth={sw * 1.9} /><polygon points={pts} fill={k} stroke={k} strokeWidth={sw * 0.9} /><line x1={x1} y1={y1} x2={bx} y2={by} stroke={f} strokeWidth={sw} /><polygon points={pts} fill={f} /></g>;
  }
  if (m.typ === 'markierung') {
    const e = { cx: (x1 + x2) / 2, cy: (y1 + y2) / 2, rx: Math.abs(x2 - x1) / 2, ry: Math.abs(y2 - y1) / 2, fill: 'none' };
    return <g><ellipse {...e} stroke={k} strokeWidth={sw * 1.9} /><ellipse {...e} stroke={f} strokeWidth={sw} /></g>;
  }
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
  const d = sw * 3;
  const tri = `${mx + ux * d},${my + uy * d} ${mx - ux * d},${my - uy * d} ${mx + uy * d * 1.6},${my - ux * d * 1.6}`;
  const r = sw * 3.2;
  return (
    <g strokeLinecap="round" strokeLinejoin="round">
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={k} strokeWidth={sw * 2.4} /><line x1={x1} y1={y1} x2={x2} y2={y2} stroke={f} strokeWidth={sw * 1.5} />
      <polygon points={tri} fill={f} stroke={k} strokeWidth={sw * 0.5} /><circle cx={x1} cy={y1} r={r} fill={f} stroke={k} strokeWidth={sw * 0.5} />
      <text x={x1} y={y1 + r * 0.5} textAnchor="middle" fontSize={r * 1.4} fontWeight={800} fontFamily="Arial, Helvetica, sans-serif" fill="#fff">0</text>
    </g>
  );
  }
}
function MarkLayer({ W, H, marks, card }: { W: number; H: number; marks: PkMark[]; card: Pruefkarte }) {
  const multi = card.merkmale.length > 1;
  return <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}>{marks.map((m) => <MarkShapes key={m.id} m={m} W={W} H={H} nr={multi ? mNr(card, m.m) : null} />)}</svg>;
}

// =====================================================================================================
// Die Karte – feste Pixelgröße je Format; Vorschau/Werker-Ansicht skalieren nur den Rahmen
// =====================================================================================================
export type PkFormat = 'a4' | 'screen';
export const PK_SIZE: Record<PkFormat, { w: number; h: number }> = { a4: { w: 1123, h: 794 }, screen: { w: 1280, h: 720 } };
const L = { kopf: 76, fuss: 28, pad: 14, gap: 14 };
const fit = (text: string, px: number, max: number, min = 16) => Math.max(min, Math.min(max, Math.floor(px / (Math.max(1, ...text.split(/\s+/).map((w) => w.length)) * 0.68))));

export function PkCard({ d, r, c, format, photoUrl }: { d: Dokument; r: DokRevision; c: Pruefkarte; format: PkFormat; photoUrl: string | null }) {
  const { w: W, h: H } = PK_SIZE[format];
  const bodyH = H - L.kopf - L.fuss;
  const multi = c.merkmale.length > 1;
  const m1 = c.merkmale[0];
  const leftW = Math.round((W - L.pad * 2 - L.gap) * (multi ? 0.6 : 0.7));
  const rightW = W - L.pad * 2 - L.gap - leftW;
  const fotoH = bodyH - L.pad * 2;
  const s = Math.min(leftW / c.photoW, fotoH / c.photoH);
  const bw = Math.round(c.photoW * s), bh = Math.round(c.photoH * s);
  const st = useStore((x) => x);
  const IIcon = m1 ? INTERVALL_ICON[m1.intervall] : LuInfinity;
  const iv = m1 ? intervallText(m1) : '';
  // Gemeinsames Intervall aller Merkmale (dann steht es einmal oben, sonst je Zeile)
  const sameIv = c.merkmale.every((m) => intervallText(m) === iv);
  const valid = r.status === 'gueltig';
  const voided = r.status === 'ersetzt' || r.status === 'zurueckgezogen';
  return (
    <div className="relative flex flex-col overflow-hidden bg-white text-black" style={{ width: W, height: H, fontFamily: 'Arial, Helvetica, sans-serif' }} data-testid="pk-card">
      <header className="flex shrink-0 items-center gap-5 px-5" style={{ height: L.kopf, background: '#111827', color: '#fff' }}>
        <div className="min-w-0"><div className="text-[13px] font-bold tracking-[0.2em]" style={{ color: '#9CA3AF' }}>ARTIKEL</div><div className="truncate text-[32px] font-black leading-none tracking-tight">{c.article || '—'}</div></div>
        <div className="h-10 w-px" style={{ background: '#374151' }} />
        <div className="min-w-0 flex-1 line-clamp-2 text-[22px] font-bold leading-[1.1]" title={c.part}>{c.part || '—'}</div>
        <div className="flex shrink-0 items-center gap-2.5 rounded-lg px-4 py-2" style={{ background: '#FFD400', color: '#111827' }}><LuFactory size={30} strokeWidth={2.5} aria-hidden /><span className="text-[28px] font-black leading-none">{c.machine || '—'}</span></div>
      </header>
      <div className="flex" style={{ height: bodyH, padding: L.pad, gap: L.gap }}>
        <div className="flex shrink-0 items-center justify-center overflow-hidden rounded-xl" style={{ width: leftW, height: fotoH, background: '#E5E7EB' }}>
          {c.photo ? (
            <div className="relative" style={{ width: bw, height: bh }}>
              {photoUrl && <img src={photoUrl} alt={`Prüfbild ${c.part}`} className="absolute inset-0 h-full w-full" draggable={false} />}
              <MarkLayer W={c.photoW} H={c.photoH} marks={c.marks} card={c} />
              {c.psa.length > 0 && (
                <div className="absolute bottom-3 left-3 flex gap-2" aria-label={`Schutzausrüstung: ${c.psa.map((p) => PK_PSA_LABEL[p]).join(', ')}`}>
                  {c.psa.map((p) => createElement(PSA_ICON[p], { key: p, size: 38, strokeWidth: 2.4, 'aria-hidden': true, style: { width: 68, height: 68, padding: 15, borderRadius: 9999, background: PSA_BLAU, color: '#fff', border: '4px solid #fff', boxShadow: '0 2px 8px rgba(0,0,0,.45)' } }))}
                </div>
              )}
            </div>
          ) : <span className="text-[22px] font-bold" style={{ color: '#6B7280' }}>KEIN FOTO</span>}
        </div>
        <div className="flex min-w-0 flex-col" style={{ width: rightW, gap: 10 }}>
          {!multi && m1 ? (
            <>
              <Tile><div className="flex items-center gap-3"><Round><IIcon size={34} strokeWidth={2.6} aria-hidden /></Round><div className="font-black uppercase leading-[1.05]" style={{ fontSize: fit(iv, rightW - 110, 26) }}>{iv || '—'}</div></div></Tile>
              <Tile><div className="flex items-center gap-3"><Round><MittelGlyph id={m1.mittel} size={34} strokeWidth={2.4} /></Round><div className="text-[19px] font-bold leading-tight">{mittelLabel(st, m1.mittel)}</div></div></Tile>
              <Tile grow>{m1.art === 'mess' ? <Soll m={m1} /> : (
                <div className="flex h-full flex-col justify-center"><Lbl>{m1.merkmal || 'Prüfmerkmal'}</Lbl><div className="mt-2 flex items-center gap-3"><LuCircleCheckBig size={56} strokeWidth={2.6} color="#00A651" aria-hidden /><div className="font-black uppercase leading-[1.05]" style={{ fontSize: fit(m1.kriterium, rightW - 100, 30) }}>{m1.kriterium || '—'}</div></div></div>
              )}</Tile>
            </>
          ) : (
            <>
              {sameIv && <Tile><div className="flex items-center gap-3"><Round small><IIcon size={26} strokeWidth={2.6} aria-hidden /></Round><div className="font-black uppercase leading-[1.05]" style={{ fontSize: fit(iv, rightW - 90, 24) }}>{iv || '—'}</div></div></Tile>}
              <div className="flex min-h-0 flex-1 flex-col" style={{ gap: 8 }} data-testid="pk-mlist">
                {c.merkmale.map((m, i) => <MRow key={m.id} m={m} nr={i + 1} n={c.merkmale.length} w={rightW} showIv={!sameIv} />)}
              </div>
            </>
          )}
          <div className="flex shrink-0 items-center gap-3 overflow-hidden rounded-xl px-4" style={{ background: WARN_ROT, color: '#fff', height: 112, border: '4px solid #000' }}>
            <LuTriangleAlert size={64} strokeWidth={2.4} className="shrink-0" fill="#FFD400" color="#000" aria-hidden />
            <div className="min-w-0"><div className="text-[13px] font-bold tracking-[0.15em]" style={{ opacity: 0.9 }}>BEI FEHLER</div><div className="font-black uppercase leading-[1.05]" style={{ fontSize: fit(c.aktion, rightW - 120, 30) }}>{c.aktion || '—'}</div></div>
          </div>
        </div>
      </div>
      <footer className="flex shrink-0 items-center px-5 text-[12px]" style={{ height: L.fuss, background: '#F3F4F6', color: '#374151', borderTop: '1px solid #D1D5DB' }}>
        <span className="truncate">Dok-Nr: {d.nr} | Rev. {r.rev} | {c.team ? `Team ${c.team} | ` : ''} {valid ? `Gültig ab ${fmtDate(r.validFrom)} | Freigabe: ${r.approvedBy}` : voided ? `UNGÜLTIG seit ${fmtDate(r.validUntil)}` : 'ENTWURF – nicht freigegeben, nicht für die Fertigung'} | Maschine: {c.machine || '–'}</span>
      </footer>
      {!valid && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden>
          <div className="rotate-[-18deg] rounded-xl border-[6px] px-8 py-2 text-[110px] font-black tracking-widest" style={{ color: 'rgba(200,16,46,.28)', borderColor: 'rgba(200,16,46,.28)' }}>{voided ? 'UNGÜLTIG' : 'ENTWURF'}</div>
        </div>
      )}
    </div>
  );
}
function Soll({ m }: { m: PkMerkmal }) {
  const { usg, osg } = grenzen(m);
  const span = osg - usg || 1;
  const lo = usg - span * 0.5, hi = osg + span * 0.5;
  const pos = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`;
  return (
    <div className="flex h-full flex-col justify-between">
      <div><Lbl>{m.merkmal || 'Sollwert'}</Lbl><div className={cx('flex items-baseline leading-none', m.einheit !== '°' && 'gap-2')}><span className="text-[80px] font-black tracking-tight">{fmtZahl(m.soll, stellen(m))}</span><span className="text-[32px] font-black">{m.einheit}</span></div></div>
      <div className="pb-1">
        <div className="relative h-[26px] overflow-hidden rounded-md" style={{ border: '2px solid #000' }}>
          <div className="absolute inset-y-0 left-0" style={{ width: pos(usg), background: WARN_ROT }} />
          <div className="absolute inset-y-0" style={{ left: pos(usg), right: `calc(100% - ${pos(osg)})`, background: '#00A651' }} />
          <div className="absolute inset-y-0 right-0" style={{ left: pos(osg), background: WARN_ROT }} />
          <div className="absolute inset-y-0 w-[3px] -translate-x-1/2" style={{ left: pos(m.soll), background: '#000' }} />
        </div>
        <div className="mt-2 flex justify-between text-[24px] font-black leading-none"><span><span className="text-[14px] font-bold" style={{ color: '#4B5563' }}>MIN </span>{fmtZahl(usg, stellen(m))}</span><span><span className="text-[14px] font-bold" style={{ color: '#4B5563' }}>MAX </span>{fmtZahl(osg, stellen(m))}</span></div>
      </div>
    </div>
  );
}
/** Ein Merkmal als Zeile (Karte mit mehreren Merkmalen): Nummer wie im Bild, Name, Soll groß mit MIN/MAX bzw. Kriterium, Prüfmittel als Symbol */
function MRow({ m, nr, n, w, showIv }: { m: PkMerkmal; nr: number; n: number; w: number; showIv: boolean }) {
  const lbl = useStore((s) => mittelLabel(s, m.mittel));
  const big = n <= 3 ? 38 : n <= 4 ? 32 : 26;
  const { usg, osg } = grenzen(m);
  return (
    <div className="flex min-h-0 flex-1 items-center gap-3 rounded-xl px-3" style={{ border: '3px solid #111827' }} data-testid="pk-mrow">
      <div className="flex shrink-0 items-center justify-center rounded-full font-black" style={{ width: 44, height: 44, background: '#111827', color: '#fff', fontSize: 26 }}>{nr}</div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-bold uppercase tracking-[0.12em]" style={{ color: '#4B5563' }}>{m.merkmal || 'Prüfmerkmal'}{showIv ? ` · ${intervallText(m)}` : ''}</div>
        {m.art === 'mess' ? (
          <div className="flex items-baseline gap-3 leading-none">
            <span className="font-black tracking-tight" style={{ fontSize: big }}>{fmtZahl(m.soll, stellen(m))}<span style={{ fontSize: big * 0.5 }}>{m.einheit === '°' ? '°' : ` ${m.einheit}`}</span></span>
            <span className="whitespace-nowrap text-[15px] font-black" style={{ color: '#374151' }}>{fmtZahl(usg, stellen(m))}–{fmtZahl(osg, stellen(m))}</span>
          </div>
        ) : <div className="flex items-center gap-2 leading-none"><LuCircleCheckBig size={big * 0.8} strokeWidth={2.6} color="#00A651" aria-hidden /><span className="truncate font-black uppercase" style={{ fontSize: fit(m.kriterium, w - 140, big * 0.75) }}>{m.kriterium || '—'}</span></div>}
      </div>
      <div className="flex shrink-0 items-center justify-center rounded-full" style={{ width: 40, height: 40, background: '#E5E7EB', color: '#111827' }} title={lbl}><MittelGlyph id={m.mittel} size={24} strokeWidth={2.4} /></div>
    </div>
  );
}
const Tile = ({ children, grow }: { children: ReactNode; grow?: boolean }) => <div className={cx('rounded-xl px-4 py-3', grow && 'flex-1')} style={{ border: '3px solid #111827' }}>{children}</div>;
const Round = ({ children, small }: { children: ReactNode; small?: boolean }) => <div className="flex shrink-0 items-center justify-center rounded-full" style={{ width: small ? 44 : 58, height: small ? 44 : 58, background: '#111827', color: '#fff' }}>{children}</div>;
const Lbl = ({ children }: { children: ReactNode }) => <div className="text-[14px] font-bold uppercase tracking-[0.15em]" style={{ color: '#4B5563' }}>{children}</div>;

/** Karte auf die verfügbare Fläche skalieren: Breite (Vorschau) oder Breite und Höhe (Werker-Ansicht) */
export function Scaled({ format, contain, children, className }: { format: PkFormat; contain?: boolean; children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const { w: W, h: H } = PK_SIZE[format];
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const k = size.w ? (contain ? Math.min(size.w / W, size.h / H) : size.w / W) : 0;
  return (
    <div ref={box} className={cx('relative', contain ? 'h-full w-full' : 'w-full', className)} style={contain ? undefined : { height: H * (k || 0.3) }}>
      {k > 0 && (
        <div className={cx('overflow-hidden', contain ? 'absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-lg shadow-2xl' : 'rounded-xl shadow-lg ring-1 ring-slate-900/10')} style={{ width: W * k, height: H * k }}>
          <div style={{ width: W, height: H, transform: `scale(${k})`, transformOrigin: 'top left' }}>{children}</div>
        </div>
      )}
    </div>
  );
}

// =====================================================================================================
// Editor im Dokument (Inhalt der Prüfanweisung)
// =====================================================================================================
export const MARK_TOOLS: { typ: PkMarkTyp; label: string; icon: ReactNode; farbe: PkFarbe }[] = [
  { typ: 'pfeil', label: 'Pfeil', icon: <LuMoveUpRight aria-hidden />, farbe: 'gelb' },
  { typ: 'markierung', label: 'Markierung', icon: <LuCircle aria-hidden />, farbe: 'rot' },
  { typ: 'nullpunkt', label: 'Anlagekante (0)', icon: <LuMinus aria-hidden />, farbe: 'blau' },
];
export const TYP_LABEL: Record<PkMarkTyp, string> = { pfeil: 'Pfeil', markierung: 'Markierung', nullpunkt: 'Anlagekante (Nullpunkt)' };
const tile = (on: boolean) => cx('flex flex-col items-center gap-1.5 rounded-xl border p-2.5 text-center text-xs font-semibold transition disabled:cursor-not-allowed', on ? 'border-brand-700 bg-brand-50 text-brand-900 ring-1 ring-brand-700' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50');

export function PkEditor({ d, r, edit }: { d: Dokument; r: DokRevision; edit: boolean }) {
  const s = useStore((x) => x);
  const perm = usePerm();
  const c = r.card;
  const [active, setActive] = useState<string | null>(null);
  const [newWp, setNewWp] = useState<null | string>(null);
  const teams = useMemo(() => teamsOf(s), [s]);
  if (!c) return <Empty>Diese Fassung hat noch keine Prüfkarte.</Empty>;
  const set = (p: Partial<Pruefkarte>, what?: string) => actD.setCard(d.id, p, what);
  const am = c.merkmale.find((m) => m.id === active) ?? c.merkmale[0];
  const blockers = edit ? cardBlockers(c) : [];
  const wps = activeWorkplaces(s, c.team || undefined);
  const known = !c.machine || wps.some((w) => w.name === c.machine);
  const legacyWp = c.machine && !findWorkplace(s, c.machine);
  return (
    <>
      <Card title="Produktionsteam, Arbeitsplatz und Bauteil" icon={<LuFactory />}>
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Produktionsteam" required value={c.team} disabled={!edit} options={Array.from(new Set([...teams, ...(c.team ? [c.team] : [])]))} onCommit={(v) => set(v === c.team ? {} : { team: v, machine: findWorkplace(s, c.machine)?.team === v ? c.machine : '' })} error={edit && !c.team && 'Pflichtfeld'} hint="Danach filtern Register und Werker-Ansicht." />
          <div>
            <SelectField label="Arbeitsplatz / Montageplatz / Maschine" required value={c.machine} disabled={!edit || !c.team} placeholder={c.team ? '– bitte wählen –' : 'zuerst das Team wählen'}
              options={[...wps.map((w) => ({ value: w.name, label: w.name })), ...(!known ? [{ value: c.machine, label: `${c.machine}${legacyWp ? ' (nicht in den Stammdaten)' : ` (Team ${findWorkplace(s, c.machine)?.team})`}` }] : [])]}
              onCommit={(v) => set({ machine: v })} error={edit && !c.machine && !!c.team && 'Pflichtfeld'} />
            {edit && perm.editDok && c.team && (newWp === null
              ? <button type="button" onClick={() => setNewWp('')} className="mt-1 text-xs font-semibold text-brand-700 hover:underline" data-testid="pk-wp-new">+ Neuer Arbeitsplatz im Team {c.team}</button>
              : <div className="mt-1.5 flex gap-1.5"><input autoFocus value={newWp} onChange={(e) => setNewWp(e.target.value)} placeholder="z. B. Montageplatz 3" aria-label="Neuer Arbeitsplatz" className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" data-testid="pk-wp-name" onKeyDown={(e) => { if (e.key === 'Escape') setNewWp(null); }} /><Btn small onClick={() => { const w = actD.addWorkplace(c.team, newWp); if (w) { set({ machine: w.name }); setNewWp(null); } }} data-testid="pk-wp-add">Anlegen</Btn><Btn small variant="secondary" onClick={() => setNewWp(null)}>Abbrechen</Btn></div>)}
          </div>
          <ArticlePicker label="Artikelnummer" required show="nr" value={c.article} articleRef={c.articleRef} disabled={!edit} error={edit && !c.article.trim() && 'Pflichtfeld'} testId="pk-article"
            onPick={(h) => { const old = resolveArticle(c.article, c.articleRef); set({ article: h.articleNo, articleRef: h.ref, ...(!c.part.trim() || c.part === old?.name ? { part: h.name } : {}) }); }}
            onText={(t) => set({ article: t.trim(), articleRef: refForText(t) })} />
          <TextField label="Bezeichnung des Bauteils" required value={c.part} disabled={!edit} onCommit={(v) => set({ part: v.trim() })} error={edit && !c.part.trim() && 'Pflichtfeld'} />
        </div>
      </Card>

      <Card title={`Prüfmerkmale (${c.merkmale.length} von höchstens ${MAX_MERKMALE})`} icon={<LuListChecks />}>
        <ul className="space-y-1.5" data-testid="pk-merkmale">
          {c.merkmale.map((m, i) => { const on = m.id === am?.id; const marked = c.marks.some((k) => k.m === m.id); return (
            <li key={m.id}>
              <div className={cx('flex items-center gap-2 rounded-xl border px-2.5 py-2', on ? 'border-brand-700 bg-brand-50 ring-1 ring-brand-700' : 'border-slate-200 bg-white')}>
                <button type="button" onClick={() => setActive(m.id)} className="flex min-w-0 flex-1 items-center gap-2.5 text-left" aria-pressed={on} data-testid="pk-m-pick">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-sm font-black text-white">{i + 1}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-slate-900">{m.merkmal || <i className="font-normal text-red-700">Bezeichnung fehlt</i>}</span><span className="block truncate text-xs text-slate-600">{sollText(m)} · {PK_INTERVALL_LABEL[m.intervall].replace('Jedes n. Teil', `Jedes ${m.n}. Teil`)}</span></span>
                  <MittelGlyph id={m.mittel} size={20} className="shrink-0 text-slate-600" title={mittelLabel(s, m.mittel)} />
                  {c.merkmale.length > 1 && c.photo && !marked && <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">nicht im Bild</span>}
                </button>
                {edit && (
                  <span className="flex shrink-0 gap-0.5">
                    <button type="button" onClick={() => actD.moveMerkmal(d.id, m.id, -1)} disabled={i === 0} aria-label={`Merkmal ${i + 1} nach oben`} className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30"><LuArrowUp aria-hidden /></button>
                    <button type="button" onClick={() => actD.moveMerkmal(d.id, m.id, 1)} disabled={i === c.merkmale.length - 1} aria-label={`Merkmal ${i + 1} nach unten`} className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30"><LuArrowDown aria-hidden /></button>
                    <button type="button" onClick={() => { const id = actD.addMerkmal(d.id, m.id); if (id) setActive(id); }} aria-label={`Merkmal ${i + 1} kopieren`} className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100" data-testid="pk-m-copy"><LuCopy aria-hidden /></button>
                    <button type="button" onClick={() => { actD.removeMerkmal(d.id, m.id); setActive(null); }} disabled={c.merkmale.length <= 1} aria-label={`Merkmal ${i + 1} entfernen`} className="rounded-lg p-1.5 text-red-700 hover:bg-red-50 disabled:opacity-30" data-testid="pk-m-del"><LuTrash2 aria-hidden /></button>
                  </span>
                )}
              </div>
            </li>
          ); })}
        </ul>
        {edit && <div className="mt-2"><Btn small variant="soft" icon={<LuPlus />} disabled={c.merkmale.length >= MAX_MERKMALE} onClick={() => { const id = actD.addMerkmal(d.id); if (id) setActive(id); }} data-testid="pk-m-add">Merkmal hinzufügen</Btn></div>}
        {am && <MerkmalForm key={am.id} d={d} m={am} nr={c.merkmale.indexOf(am) + 1} multi={c.merkmale.length > 1} edit={edit} />}
      </Card>

      <CardBridge d={d} r={r} edit={edit} />

      <Card title="Prüfbild und Markierung" icon={<LuImagePlus />}>
        <PhotoMarker d={d} c={c} edit={edit} active={am?.id ?? null} />
      </Card>

      <Card title="Arbeitssicherheit (Schutzausrüstung)" icon={<LuShieldCheck />}>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6" role="group" aria-label="Schutzausrüstung">
          {PSA.map((p) => { const on = c.psa.includes(p); const I = PSA_ICON[p]; return (
            <button key={p} type="button" aria-pressed={on} disabled={!edit} onClick={() => set({ psa: on ? c.psa.filter((x) => x !== p) : [...c.psa, p] })} className={tile(on)} data-testid={`pk-psa-${p}`}>
              <span className="flex h-10 w-10 items-center justify-center rounded-full" style={{ background: on ? PSA_BLAU : '#E2E8F0', color: on ? '#fff' : '#475569' }}><I size={22} aria-hidden /></span>{PK_PSA_LABEL[p]}
            </button>
          ); })}
        </div>
        <p className="mt-2 text-[11px] text-slate-600">Blaue Gebotszeichen nach ISO 7010. Sie erscheinen unten links im Prüfbild. Maßgeblich bleibt die Gefährdungsbeurteilung des Arbeitsplatzes.</p>
      </Card>

      <Card title="Reaktion bei n.i.O." icon={<LuTriangleAlert />}>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Reaktion">
          {REAKTION.map((k) => { const I = REAKTION_ICON[k]; return <button key={k} type="button" role="radio" aria-checked={c.reaktion === k} disabled={!edit} onClick={() => set({ reaktion: k, aktion: PK_REAKTION_TEXT[k] })} className={tile(c.reaktion === k)} data-testid={`pk-reaktion-${k}`}><I size={22} color={WARN_ROT} aria-hidden />{PK_REAKTION_LABEL[k]}</button>; })}
        </div>
        <div className="mt-3"><TextField label={`Text im roten Kasten (höchstens ${MAX_AKTION_WORTE} Worte · jetzt ${wortAnzahl(c.aktion)})`} required value={c.aktion} disabled={!edit} onCommit={(v) => set({ aktion: v.trim() })} error={edit && (wortAnzahl(c.aktion) > MAX_AKTION_WORTE ? `Zu lang: ${wortAnzahl(c.aktion)} Worte` : !wortAnzahl(c.aktion) && 'Pflichtfeld')} name="pk-aktion" /></div>
      </Card>

      {/* Handy: Vorschau direkt unter der Eingabe (am Desktop steht sie rechts) */}
      <div className="lg:hidden"><Card title="So sieht die Karte an der Maschine aus" icon={<LuEye />}><PkPreview d={d} r={r} /></Card></div>
      {edit && blockers.length > 0 && <Notice kind="warn"><b>Für die Freigabe fehlt noch:</b> {blockers.join(' · ')}</Notice>}
    </>
  );
}

/** Eingabe eines Prüfmerkmals (das in der Liste gewählte) */
function MerkmalForm({ d, m, nr, multi, edit }: { d: Dokument; m: PkMerkmal; nr: number; multi: boolean; edit: boolean }) {
  const set = (p: Partial<PkMerkmal>) => actD.setMerkmal(d.id, m.id, p);
  const num = (k: 'soll' | 'plus' | 'minus') => (v: string) => { const n = parseNum(v); if (n === null) { toast('Bitte eine Zahl eintragen (Komma oder Punkt).', 'warn'); return; } set({ [k]: n }); };
  const { usg, osg } = grenzen(m);
  const st = useStore((x) => x);
  const own = (st.pruefmittel ?? []).filter((p) => p.active || p.id === m.mittel);
  const [pmDlg, setPmDlg] = useState(false);
  return (
    <div className="mt-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3" data-testid="pk-mform">
      <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">{multi ? `Merkmal ${nr} bearbeiten` : 'Prüfmerkmal'}</p>
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-200/70 p-1" role="radiogroup" aria-label="Art der Prüfung">
        {([['mess', 'Messwert mit Toleranz'], ['attr', 'i.O. / n.i.O. (Sicht, Lehre)']] as const).map(([k, t]) => (
          <button key={k} type="button" role="radio" aria-checked={m.art === k} disabled={!edit} onClick={() => set(k === 'attr' ? { art: k, mittel: m.mittel === 'lehre' ? 'lehre' : 'sicht' } : { art: k, mittel: m.mittel === 'sicht' ? 'messschieber' : m.mittel })}
            className={cx('rounded-lg px-2 py-2 text-xs font-semibold transition disabled:cursor-not-allowed', m.art === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600')} data-testid={`pk-art-${k}`}>{t}</button>
        ))}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <TextField label="Prüfmerkmal (kurz)" required value={m.merkmal} disabled={!edit} onCommit={(v) => set({ merkmal: v.trim() })} placeholder="z. B. Länge, Biegewinkel" error={edit && !m.merkmal.trim() && 'Pflichtfeld'} name="pk-merkmal" />
        {m.art === 'mess' ? (
          <>
            <div className="grid grid-cols-[minmax(0,1fr)_90px_80px] gap-2">
              <TextField label="Sollwert" required value={String(m.soll).replace('.', ',')} disabled={!edit} onCommit={num('soll')} name="pk-soll" />
              <SelectField label="Einheit" value={m.einheit} disabled={!edit} placeholder="–" options={pkEinheiten(m.einheit)} onCommit={(v) => v && set({ einheit: v })} />
              <SelectField label="Stellen" value={String(m.stellen)} disabled={!edit} placeholder="–" options={['0', '1', '2', '3']} onCommit={(v) => v && set({ stellen: Number(v) })} />
            </div>
            <TextField label="Obere Toleranz (+)" value={String(m.plus).replace('.', ',')} disabled={!edit} onCommit={num('plus')} hint={`Höchstwert ${fmtZahl(osg, stellen(m))} ${m.einheit}`} error={edit && !(m.plus > m.minus) && 'Muss größer als die untere Toleranz sein'} name="pk-plus" />
            <TextField label="Untere Toleranz (−)" value={String(m.minus).replace('.', ',')} disabled={!edit} onCommit={num('minus')} hint={`Mindestwert ${fmtZahl(usg, stellen(m))} ${m.einheit}`} name="pk-minus" />
            <p className="text-xs text-slate-600 sm:col-span-2">Zeichnungsangabe: <b>{sollText(m)}</b>. Fehlt die Toleranz an der Zeichnung, schlägt der KI-Assistent die Allgemeintoleranz aus den Toleranztabellen vor.</p>
          </>
        ) : (
          <TextField label="i.O.-Kriterium (wenige Worte)" required value={m.kriterium} disabled={!edit} onCommit={(v) => set({ kriterium: v.trim() })} placeholder="z. B. Keine Kratzer" error={edit && !m.kriterium.trim() && 'Pflichtfeld'} />
        )}
      </div>
      <span className="mb-1.5 mt-3 block text-xs font-semibold text-slate-700">Prüfmittel <span className="text-red-600">*</span></span>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-7" role="radiogroup" aria-label="Prüfmittel">
        {MITTEL.map((x) => { const I = MITTEL_ICON[x]; return <button key={x} type="button" role="radio" aria-checked={m.mittel === x} disabled={!edit} onClick={() => set({ mittel: x })} className={tile(m.mittel === x)} data-testid={`pk-mittel-${x}`}><I size={26} aria-hidden />{PK_MITTEL_LABEL[x]}</button>; })}
        {own.map((p) => <button key={p.id} type="button" role="radio" aria-checked={m.mittel === p.id} disabled={!edit} onClick={() => set({ mittel: p.id })} className={cx(tile(m.mittel === p.id), !p.active && 'opacity-60')} data-testid="pk-mittel-own" title={p.active ? p.name : `${p.name} (deaktiviert)`}><MittelGlyph id={p.id} size={26} /><span className="line-clamp-2 w-full [overflow-wrap:anywhere] hyphens-auto" lang="de">{p.name}</span></button>)}
        {edit && <button type="button" onClick={() => setPmDlg(true)} className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-400 bg-white p-2.5 text-center text-xs font-semibold text-slate-700 hover:bg-slate-50" data-testid="pk-mittel-new"><LuPlus size={26} aria-hidden />Neues Prüfmittel</button>}
      </div>
      {!isBuiltinMittel(m.mittel) && !customMittel(st, m.mittel) && <p className="mt-1 text-xs font-semibold text-amber-800">Das gewählte Prüfmittel gibt es nicht mehr in den Stammdaten – bitte neu wählen.</p>}
      {pmDlg && <PruefmittelDialog onClose={() => setPmDlg(false)} onCreated={(p) => { set({ mittel: p.id }); setPmDlg(false); }} startNew />}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <SelectField label="Prüfintervall" required value={m.intervall} disabled={!edit} options={INTERVALL.map((k) => ({ value: k, label: PK_INTERVALL_LABEL[k] }))} onCommit={(v) => v && set({ intervall: v as PkIntervall })} />
        {m.intervall === 'n' && <TextField label="n (jedes n. Teil)" type="number" min="2" value={String(m.n)} disabled={!edit} onCommit={(v) => { const n = Math.round(Number(v)); if (n >= 2) set({ n }); else toast('n muss mindestens 2 sein.', 'warn'); }} />}
        {m.intervall === 'frei' && <TextField label="Eigener Text (kurz)" value={m.intervallText} disabled={!edit} onCommit={(v) => set({ intervallText: v.trim().slice(0, 24) })} placeholder="z. B. Je Coil" error={edit && !m.intervallText.trim() && 'Pflichtfeld'} />}
      </div>
    </div>
  );
}

/** Foto hochladen und darin zeichnen: Pfeil, Markierung, Anlagekante (Nullpunkt) – jede Markierung kann einem Merkmal gehören (Ballon-Nummer) */
function PhotoMarker({ d, c, edit, active }: { d: Dokument; c: Pruefkarte; edit: boolean; active: string | null }) {
  const url = usePhotoUrl(c.photo);
  const [tool, setTool] = useState<PkMarkTyp>('pfeil');
  const [farbe, setFarbe] = useState<PkFarbe>('gelb');
  const [owner, setOwner] = useState<string>(active ?? '');
  const [draft, setDraft] = useState<PkMark | null>(null);
  const [busy, setBusy] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const multi = c.merkmale.length > 1;
  useEffect(() => { setOwner(active ?? ''); }, [active]);
  const pt = (e: RPointerEvent) => { const b = area.current!.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), y: Math.min(1, Math.max(0, (e.clientY - b.top) / b.height)) }; };
  const down = (e: RPointerEvent<HTMLDivElement>) => { if (!edit) return; e.currentTarget.setPointerCapture(e.pointerId); const p = pt(e); setDraft({ id: uid(), typ: tool, farbe, x1: p.x, y1: p.y, x2: p.x, y2: p.y, m: tool === 'nullpunkt' || !owner ? undefined : owner }); };
  const move = (e: RPointerEvent<HTMLDivElement>) => {
    if (!draft) return;
    let p = pt(e);
    if (draft.typ === 'nullpunkt' && e.shiftKey) p = Math.abs(p.x - draft.x1) > Math.abs(p.y - draft.y1) ? { x: p.x, y: draft.y1 } : { x: draft.x1, y: p.y };
    setDraft({ ...draft, x2: p.x, y2: p.y });
  };
  const up = () => {
    if (draft && Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) > 0.015) { const n = mNr(c, draft.m); actD.setMarks(d.id, [...c.marks, draft], `${TYP_LABEL[draft.typ]} eingezeichnet (${draft.farbe})${n ? ` für Merkmal ${n}` : ''}`); }
    setDraft(null);
  };
  const pick = async (f?: File) => { if (!f) return; setBusy(true); if (await actD.attachCardPhoto(d.id, f)) toast('Prüfbild gespeichert und mit SHA-256 gesichert.'); setBusy(false); if (input.current) input.current.value = ''; };
  return (
    <div className="space-y-3">
      <input ref={input} id="pk-photo" type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} data-testid="pk-photo-input" />
      {c.photo ? (
        <>
          {edit && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-full border border-slate-200 bg-white p-0.5" role="radiogroup" aria-label="Zeichenwerkzeug">
                {MARK_TOOLS.map((t) => <button key={t.typ} type="button" role="radio" aria-checked={tool === t.typ} onClick={() => { setTool(t.typ); setFarbe(t.farbe); }} className={cx('inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold', tool === t.typ ? 'bg-brand-700 text-white' : 'text-slate-700 hover:bg-slate-100')} data-testid={`pk-tool-${t.typ}`}>{t.icon}{t.label}</button>)}
              </div>
              <div className="flex items-center gap-1" role="radiogroup" aria-label="Farbe">
                {(Object.keys(MARK_FARBE) as PkFarbe[]).map((f) => <button key={f} type="button" role="radio" aria-checked={farbe === f} aria-label={`Farbe ${f}`} onClick={() => setFarbe(f)} className={cx('h-7 w-7 rounded-full border-2', farbe === f ? 'border-slate-900 ring-2 ring-slate-300' : 'border-white shadow')} style={{ background: MARK_FARBE[f] }} />)}
              </div>
              {multi && tool !== 'nullpunkt' && (
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">gehört zu
                  <select value={owner} onChange={(e) => setOwner(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs" data-testid="pk-mark-owner">
                    <option value="">– allgemein –</option>{c.merkmale.map((m, i) => <option key={m.id} value={m.id}>{i + 1} · {m.merkmal || 'Merkmal'}</option>)}
                  </select>
                </label>
              )}
              <div className="ml-auto flex gap-1.5">
                <Btn small variant="secondary" icon={<LuUndo2 />} disabled={!c.marks.length} onClick={() => { const last = c.marks[c.marks.length - 1]; actD.setMarks(d.id, c.marks.slice(0, -1), `${TYP_LABEL[last.typ]} entfernt`); }}>Rückgängig</Btn>
                <Btn small variant="danger" icon={<LuTrash2 />} disabled={!c.marks.length} onClick={() => actD.setMarks(d.id, [], `Alle ${c.marks.length} Markierungen entfernt`)}>Alle löschen</Btn>
              </div>
            </div>
          )}
          <div ref={area} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDraft(null)} data-testid="pk-draw"
            className={cx('relative w-full select-none overflow-hidden rounded-2xl border border-slate-200 bg-slate-100', edit && 'cursor-crosshair touch-none')} style={{ aspectRatio: `${c.photoW} / ${c.photoH}` }}>
            {url && <img src={url} alt={`Prüfbild ${c.part}`} draggable={false} className="absolute inset-0 h-full w-full" />}
            <MarkLayer W={c.photoW} H={c.photoH} marks={draft ? [...c.marks, draft] : c.marks} card={c} />
          </div>
          {c.marks.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label="Markierungen" data-testid="pk-marks">
              {c.marks.map((k) => { const n = mNr(c, k.m); return (
                <li key={k.id} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white py-0.5 pl-1 pr-1.5 text-xs text-slate-700">
                  <span className="inline-block h-4 w-4 rounded-full border border-slate-400" style={{ background: MARK_FARBE[k.farbe] }} aria-hidden />{TYP_LABEL[k.typ]}{multi && <b className="text-slate-900">{n ? `· ${n}` : '· allgemein'}</b>}
                  {edit && <button type="button" onClick={() => actD.setMarks(d.id, c.marks.filter((x) => x.id !== k.id), `${TYP_LABEL[k.typ]}${n ? ` von Merkmal ${n}` : ''} entfernt`)} aria-label={`${TYP_LABEL[k.typ]} entfernen`} className="rounded-full p-0.5 text-slate-500 hover:bg-red-50 hover:text-red-700"><LuX aria-hidden /></button>}
                </li>
              ); })}
            </ul>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
            <span>{edit ? `Im Bild ziehen zum Zeichnen.${multi ? ' Pfeil und Markierung bekommen die Nummer des gewählten Merkmals.' : ''} Anlagekante: Startpunkt = „0“, mit Umschalttaste exakt gerade.` : `${c.marks.length} Markierung${c.marks.length === 1 ? '' : 'en'}`}</span>
            <span className="break-all">{c.photo.name} · SHA-256 {c.photo.sha256.slice(0, 16)}…</span>
          </div>
          {edit && <label htmlFor="pk-photo" className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"><LuImagePlus aria-hidden /> {busy ? 'Wird gespeichert …' : 'Anderes Foto (Markierungen werden zurückgesetzt)'}</label>}
        </>
      ) : edit ? (
        <label htmlFor="pk-photo" className="flex aspect-[16/10] w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 text-slate-600 hover:bg-slate-100" data-testid="pk-photo-drop">
          <LuImagePlus className="text-4xl" aria-hidden /><span className="text-sm font-semibold">{busy ? 'Wird gespeichert …' : 'Foto vom Bauteil aufnehmen oder hochladen'}</span>
          <span className="text-[11px]">Am Handy öffnet sich direkt die Kamera. Das Foto wird verkleinert und mit SHA-256 gesichert.</span>
        </label>
      ) : <Empty>Kein Prüfbild hinterlegt.</Empty>}
    </div>
  );
}

// ---------- Live-Vorschau und KI-Assistent (rechte Spalte) ----------
export function PkPreview({ d, r }: { d: Dokument; r: DokRevision }) {
  const perm = usePerm();
  const [format, setFormat] = useState<PkFormat>('a4');
  const url = usePhotoUrl(r.card?.photo);
  if (!r.card) return null;
  return (
    <div className="space-y-2.5" data-testid="pk-preview">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-full border border-slate-200 bg-white p-0.5 text-xs font-semibold" role="radiogroup" aria-label="Format">
          {([['a4', 'A4 quer', <LuPresentation key="a" aria-hidden />], ['screen', 'Bildschirm 16:9', <LuMonitor key="b" aria-hidden />]] as const).map(([k, t, i]) => <button key={k} type="button" role="radio" aria-checked={format === k} onClick={() => setFormat(k)} className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-1', format === k ? 'bg-brand-700 text-white' : 'text-slate-700')}>{i}{t}</button>)}
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] text-slate-600"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" aria-hidden /> Live</span>
      </div>
      <Scaled format={format}><PkCard d={d} r={r} c={r.card} format={format} photoUrl={url} /></Scaled>
      <div className="flex flex-wrap gap-2">
        <Link to={`/dokumente/${d.id}/karte/${r.rev}`} className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-2 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50" data-testid="pk-print"><LuPrinter aria-hidden /> Prüfkarte drucken (A4 quer)</Link>
        {perm.editDok && <button type="button" onClick={() => { const nd = actD.duplicateCard(d.id); if (nd) { toast(`${nd.nr} als Kopie angelegt – Artikel und Arbeitsplatz anpassen.`); go(`/dokumente/${nd.id}/entwurf`); } }} className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-2 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50" data-testid="pk-duplicate"><LuCopy aria-hidden /> Als Vorlage kopieren</button>}
        {r.status === 'gueltig' && r.card.machine && <Link to={`/karten/${encodeURIComponent(r.card.machine)}`} className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-2 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"><LuMonitor aria-hidden /> An der Maschine ansehen</Link>}
      </div>
      {r.status !== 'gueltig' && <p className="text-[11px] text-slate-600">An der Maschine erscheint die Karte erst nach der Freigabe. Bis dahin sehen die Werker die zuletzt gültige Fassung.</p>}
    </div>
  );
}

const AiTag = () => <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-900">KI-Vorschlag (ungeprüft)</span>;
export function PkSide({ d, r, edit }: { d: Dokument; r: DokRevision; edit: boolean }) {
  const s = useStore((x) => x);
  const perm = usePerm();
  const [hints, setHints] = useState<PkHint[]>([]);
  const apply = (h: PkHint) => {
    if (!h.apply || !edit) return;
    actD.setCard(d.id, h.apply);
    act.logAI('dok', d.id, d.nr, `Prüfkarte: ${h.title} übernommen`);
    setHints((l) => l.filter((x) => x.id !== h.id));
    toast('KI-Vorschlag übernommen – bitte fachlich prüfen.');
  };
  return (
    <>
      <div className="hidden lg:block"><Card title="Live-Vorschau: so sieht es der Werker" icon={<LuEye />}><PkPreview d={d} r={r} /></Card></div>
      {perm.editDok && r.card && (r.status === 'entwurf' || r.status === 'in_pruefung') && (
        <Card tone="ai" title="KI-Assistent: Prüfkarte" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">regelbasiert</span>}>
          <p className="mb-3 text-xs text-slate-600">Prüft Toleranz (Toleranztabellen), Eignung des Prüfmittels, Schutzausrüstung, Reaktion und Fehlermeldungen zum Artikel. Vorschläge sind <b>Entwürfe</b> – erst „Prüfen &amp; übernehmen“ ändert die Karte.</p>
          <Btn variant="soft" icon={<LuSparkles />} className="!justify-start" onClick={() => setHints(cardHints(s, d, r.card!))} data-testid="pk-ai">Prüfkarte prüfen</Btn>
          {hints.length > 0 && (
            <ul className="mt-3 space-y-3" aria-label="KI-Vorschläge">
              {hints.map((h) => (
                <li key={h.id} data-suggestion className="rounded-lg border-2 border-dashed border-amber-300 bg-amber-50/60 p-3">
                  <div className="mb-1 flex flex-wrap items-center gap-2">{h.apply ? <AiTag /> : <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-900">KI-Hinweis</span>}<span className="text-[11px] font-semibold text-slate-600">{h.title}</span></div>
                  <p className="text-sm text-slate-800">{h.text}</p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {h.apply && <Btn small variant="success" icon={<LuCheck />} disabled={!edit} onClick={() => apply(h)} data-testid="pk-ai-apply">Prüfen &amp; übernehmen</Btn>}
                    <Btn small variant="secondary" icon={<LuX />} onClick={() => setHints((l) => l.filter((x) => x.id !== h.id))}>{h.apply ? 'Verwerfen' : 'Ausblenden'}</Btn>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </>
  );
}

// ---------- Prüfvorgaben als Tabelle (im gelenkten Dokument / Druck) ----------
export function PkSpecTable({ c }: { c: Pruefkarte }) {
  const st = useStore((x) => x);
  const T = 'border border-slate-300 px-2 py-1 align-top';
  const H = 'w-44 border border-slate-300 bg-slate-100 px-2 py-1 text-left text-[10px] font-semibold uppercase tracking-wide text-slate-600';
  const HH = 'border border-slate-300 bg-slate-100 px-2 py-1 text-left text-[10px] font-semibold uppercase tracking-wide text-slate-600';
  const rows: [string, string][] = [
    ['Produktionsteam', c.team || '–'], ['Arbeitsplatz / Maschine', c.machine || '–'], ['Artikel', `${c.article || '–'} · ${c.part || '–'}`],
    ['Schutzausrüstung', c.psa.length ? c.psa.map((p) => PK_PSA_LABEL[p]).join(', ') : 'keine festgelegt'],
    ['Reaktion bei n.i.O.', `${PK_REAKTION_LABEL[c.reaktion]} – „${c.aktion}“`], ['Prüfbild', c.photo ? `${c.photo.name} · SHA-256 ${c.photo.sha256}` : '–'],
  ];
  return (
    <div className="space-y-2">
      <table className="w-full border-collapse text-[11px]" data-testid="pk-spec"><tbody>{rows.map(([k, v]) => <tr key={k} className="avoid-break"><th className={H}>{k}</th><td className={cx(T, k === 'Prüfbild' && 'break-all font-mono text-[9.5px]')}>{v}</td></tr>)}</tbody></table>
      <table className="w-full border-collapse text-[11px]" data-testid="pk-spec-m">
        <thead><tr><th className={cx(HH, 'w-9')}>Nr.</th><th className={HH}>Prüfmerkmal</th><th className={HH}>Soll / Toleranz bzw. Kriterium</th><th className={HH}>Grenzwerte</th><th className={HH}>Prüfmittel</th><th className={HH}>Intervall</th></tr></thead>
        <tbody>{c.merkmale.map((m, i) => { const g = grenzen(m); return <tr key={m.id} className="avoid-break"><td className={cx(T, 'text-center font-bold')}>{i + 1}</td><td className={T}>{m.merkmal || '–'}</td><td className={T}>{sollText(m)}</td><td className={T}>{m.art === 'mess' ? `${fmtZahl(g.usg, stellen(m))} … ${fmtZahl(g.osg, stellen(m))} ${m.einheit}` : 'i.O. / n.i.O.'}</td><td className={T}>{mittelLabel(st, m.mittel)}</td><td className={T}>{intervallText(m) || '–'}</td></tr>; })}</tbody>
      </table>
    </div>
  );
}

// =====================================================================================================
// Prüfergebnisse (Nachweise): Verlauf je Merkmal mit Grenzen, Kennzahlen, Liste, CSV-Export
// =====================================================================================================
const fmtVal = (v: number) => new Intl.NumberFormat('de-AT', { maximumFractionDigits: 4 }).format(v);
function RunChart({ recs, m }: { recs: PkRecord[]; m: PkMerkmal }) {
  const pts = recs.filter((r) => r.value !== null).slice(-50);
  if (pts.length < 2) return <p className="text-xs text-slate-600">Noch zu wenige Messwerte für einen Verlauf.</p>;
  const g = grenzen(m);
  const vals = pts.map((r) => r.value as number);
  const lo = Math.min(g.usg, ...vals), hi = Math.max(g.osg, ...vals), pad = (hi - lo) * 0.12 || 1;
  const W = 640, H = 170, L0 = 52, R0 = 12, T0 = 10, B0 = 22;
  const X = (i: number) => L0 + (i / Math.max(1, pts.length - 1)) * (W - L0 - R0);
  const Y = (v: number) => T0 + (1 - (v - (lo - pad)) / (hi - lo + 2 * pad)) * (H - T0 - B0);
  const st = stellen(m);
  const line = (v: number, lbl: string, col: string, dash?: string) => <g><line x1={L0} x2={W - R0} y1={Y(v)} y2={Y(v)} stroke={col} strokeWidth={1.5} strokeDasharray={dash} /><text x={L0 - 6} y={Y(v) + 4} textAnchor="end" fontSize={10.5} fontWeight={700} fill={col}>{lbl} {fmtZahl(v, st)}</text></g>;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Verlauf ${m.merkmal}: ${pts.length} Messwerte`} data-testid="pk-runchart">
      <rect x={L0} y={Y(g.osg)} width={W - L0 - R0} height={Y(g.usg) - Y(g.osg)} fill="#00A651" opacity={0.08} />
      {line(g.osg, 'OSG', '#C8102E', '5 4')}{line(m.soll, 'Soll', '#475569')}{line(g.usg, 'USG', '#C8102E', '5 4')}
      <polyline points={pts.map((r, i) => `${X(i)},${Y(r.value as number)}`).join(' ')} fill="none" stroke="#27272a" strokeWidth={1.6} />
      {pts.map((r, i) => <circle key={r.id} cx={X(i)} cy={Y(r.value as number)} r={r.ok ? 3.2 : 5} fill={r.ok ? '#27272a' : '#C8102E'} stroke="#fff" strokeWidth={1}><title>{`${fmtDate(r.at)} · ${fmtVal(r.value as number)} ${r.einheit} · ${r.ok ? 'i.O.' : 'n.i.O.'} · ${r.by}`}</title></circle>)}
      <text x={L0} y={H - 5} fontSize={10} fill="#475569">{fmtDate(pts[0].at)}</text><text x={W - R0} y={H - 5} textAnchor="end" fontSize={10} fill="#475569">{fmtDate(pts[pts.length - 1].at)}</text>
    </svg>
  );
}
export function PkResults({ d, r }: { d: Dokument; r: DokRevision }) {
  const s = useStore((x) => x);
  const perm = usePerm();
  const all = useMemo(() => recordsOf(s, d.id).sort((a, b) => b.at.localeCompare(a.at)), [s, d.id]);
  const c = r.card;
  if (!c || !(perm.editDok || perm.role === 'leser')) return null;
  const csv = () => {
    const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const head = ['Zeitpunkt', 'Person', 'Dokument', 'Rev', 'Team', 'Arbeitsplatz', 'Artikel', 'Charge/Auftrag', 'Merkmal-Nr', 'Merkmal', 'Messwert', 'Einheit', 'USG', 'OSG', 'Ergebnis', 'Bemerkung', 'Fehlermeldung'];
    const rows = all.map((x) => [x.at, x.by, x.nr, x.rev, x.team, x.machine, x.article, x.batch, x.merkmalNr, x.merkmal, x.value === null ? '' : String(x.value).replace('.', ','), x.einheit, x.usg === null ? '' : String(x.usg).replace('.', ','), x.osg === null ? '' : String(x.osg).replace('.', ','), x.ok ? 'i.O.' : 'n.i.O.', x.note, (s.defects ?? []).find((f) => f.id === x.defectId)?.nr ?? '']);
    const blob = new Blob(['\ufeff' + [head, ...rows].map((l) => l.map(q).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `ALL-I-CAN_Pruefergebnisse_${d.nr}.csv`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    act.logExport('dok', d.id, d.nr, `Prüfergebnisse als CSV exportiert (${all.length} Einträge)`);
  };
  return (
    <Card title="Prüfergebnisse an der Maschine (Nachweise)" icon={<LuClipboardPen />} right={all.length ? <Btn small variant="secondary" icon={<LuDownload />} onClick={csv} data-testid="pk-csv">CSV</Btn> : undefined}>
      {all.length === 0 ? <Empty>Noch keine Prüfergebnisse. Werker erfassen sie in der Werker-Ansicht mit „Prüfung erfassen“.</Empty> : (
        <div className="space-y-4" data-testid="pk-results">
          {c.merkmale.map((m, i) => {
            const recs = all.filter((x) => x.merkmalId === m.id).slice().reverse();
            const st = mStats(recs);
            const k = (lbl: string, v: ReactNode, warn?: boolean) => <div className={cx('rounded-xl border px-2.5 py-1.5', warn ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-white')}><div className="text-[10px] font-bold uppercase tracking-wide text-slate-600">{lbl}</div><div className={cx('text-sm font-bold', warn ? 'text-red-800' : 'text-slate-900')}>{v}</div></div>;
            return (
              <div key={m.id} className="rounded-2xl border border-slate-200 p-3">
                <p className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 text-xs font-black text-white">{i + 1}</span>{m.merkmal || 'Merkmal'} <span className="text-xs font-normal text-slate-600">{sollText(m)}</span></p>
                {!recs.length ? <p className="text-xs text-slate-600">Noch keine Ergebnisse zu diesem Merkmal.</p> : (
                  <>
                    <div className="mb-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
                      {k('Prüfungen', st.n)}{k('n.i.O.', `${st.nok} (${Math.round((st.nok / st.n) * 100)} %)`, st.nok > 0)}
                      {m.art === 'mess' && <>{k('Mittelwert', st.mean !== null ? fmtVal(Math.round(st.mean * 1000) / 1000) : '–')}{k('Streuung s', st.sd !== null ? fmtVal(Math.round(st.sd * 1000) / 1000) : '–')}{k('Cp', st.cp !== null ? fmtZahl(st.cp, 2) : 'ab 25 Werten')}{k('Cpk', st.cpk !== null ? fmtZahl(st.cpk, 2) : 'ab 25 Werten', st.cpk !== null && st.cpk < 1.33)}</>}
                    </div>
                    {m.art === 'mess' ? <RunChart recs={recs} m={m} /> : (
                      <div className="flex flex-wrap gap-1" aria-label="Letzte Ergebnisse">{recs.slice(-40).map((x) => <span key={x.id} title={`${fmtDate(x.at)} · ${x.ok ? 'i.O.' : 'n.i.O.'} · ${x.by}`} className={cx('h-4 w-4 rounded-sm', x.ok ? 'bg-emerald-600' : 'bg-red-600')} />)}</div>
                    )}
                    {m.art === 'mess' && st.cpk !== null && <p className="mt-1 text-[11px] text-slate-600">Cpk ≥ 1,33 gilt üblicherweise als fähig. Grundlage: {st.n} Werte; die Grenzen stammen aus der jeweils gültigen Fassung zum Prüfzeitpunkt.</p>}
                  </>
                )}
              </div>
            );
          })}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] border-collapse text-xs" data-testid="pk-rec-table">
              <thead><tr className="border-b border-slate-200 text-left text-[10px] font-bold uppercase tracking-wide text-slate-600"><th className="px-2 py-1.5">Zeitpunkt</th><th className="px-2 py-1.5">Person</th><th className="px-2 py-1.5">Charge / Auftrag</th><th className="px-2 py-1.5">Merkmal</th><th className="px-2 py-1.5">Wert</th><th className="px-2 py-1.5">Ergebnis</th><th className="px-2 py-1.5">Fehlermeldung</th></tr></thead>
              <tbody>{all.slice(0, 15).map((x) => { const f = (s.defects ?? []).find((y) => y.id === x.defectId); return (
                <tr key={x.id} className="border-b border-slate-100"><td className="whitespace-nowrap px-2 py-1.5">{new Date(x.at).toLocaleString('de-AT', { dateStyle: 'short', timeStyle: 'short' })}</td><td className="px-2 py-1.5">{x.by}</td><td className="px-2 py-1.5">{x.batch || '–'}</td><td className="px-2 py-1.5">{x.merkmalNr} · {x.merkmal}</td><td className="px-2 py-1.5 font-semibold">{x.value === null ? '–' : `${fmtVal(x.value)} ${x.einheit}`}</td><td className="px-2 py-1.5">{x.ok ? <span className="font-semibold text-emerald-800">i.O.</span> : <span className="font-bold text-red-700">n.i.O.</span>}{x.note ? <span className="text-slate-600"> · {x.note}</span> : ''}</td><td className="px-2 py-1.5">{f ? <Link to={`/fehler/${f.id}`} className="font-semibold text-brand-700 underline">{f.nr}</Link> : '–'}</td></tr>
              ); })}</tbody>
            </table>
            {all.length > 15 && <p className="mt-1 text-[11px] text-slate-600">Die letzten 15 von {all.length} Einträgen – alle im CSV-Export.</p>}
          </div>
        </div>
      )}
    </Card>
  );
}

// =====================================================================================================
// Druck der Werker-Karte: genau eine Seite A4 quer, ohne Rahmen
// =====================================================================================================
export function PkCardPrint({ id, rev }: { id: string; rev?: string }) {
  const perm = usePerm();
  const d = useStore((s) => (s.dokumente ?? []).find((x) => x.id === id));
  const r = d ? (rev ? revOf(d, Number(rev)) : undefined) ?? validRev(d) ?? openRev(d) ?? latestRev(d) : undefined;
  const url = usePhotoUrl(r?.card?.photo);
  useEffect(() => {
    const st = document.createElement('style');
    st.textContent = '@page { size: A4 landscape; margin: 0; } @page { @top-right { content: none } @bottom-left { content: none } @bottom-right { content: none } } @media print { html, body { margin: 0 !important; } }';
    document.head.appendChild(st);
    return () => st.remove();
  }, []);
  if (!d || !r?.card) return <Empty>Prüfkarte nicht gefunden.</Empty>;
  if ((r.status === 'entwurf' || r.status === 'in_pruefung') && !perm.editDok) return <Empty>Diese Fassung ist noch nicht freigegeben.</Empty>;
  return (
    <div className="min-h-screen bg-slate-200 print:bg-white">
      <div className="no-print flex flex-wrap items-center gap-2 border-b border-slate-300 bg-white px-4 py-3">
        <Link to={`/dokumente/${d.id}${r.status === 'entwurf' || r.status === 'in_pruefung' ? '/entwurf' : ''}`} className="text-sm font-semibold text-brand-700 hover:underline">← Zurück zum Dokument</Link>
        <span className="text-sm text-slate-600">{d.nr} · Rev. {r.rev}{r.status !== 'gueltig' ? ' · wird mit Wasserzeichen gedruckt' : ''}</span>
        <Btn className="ml-auto" icon={<LuPrinter />} onClick={() => window.print()} data-testid="pk-print-now">Drucken / als PDF speichern</Btn>
      </div>
      <div className="mx-auto my-6 overflow-hidden bg-white shadow-xl print:m-0 print:shadow-none" style={{ width: '297mm', height: '209.5mm' }}>
        <PkCard d={d} r={r} c={r.card} format="a4" photoUrl={url} />
      </div>
    </div>
  );
}

// =====================================================================================================
// Werker-Ansicht: Tablet an der Maschine – nur gültige Prüfkarten, Vollbild, Lesebestätigung per Tipp
// =====================================================================================================
const MACHINE_KEY = 'allican.karten.maschine';
const remember = (m: string) => { try { localStorage.setItem(MACHINE_KEY, m); } catch { /* privat-Modus */ } };
const remembered = () => { try { return localStorage.getItem(MACHINE_KEY); } catch { return null; } };

const TEAM_KEY = 'allican.karten.team';
export function WerkerKarten({ param }: { param?: string }) {
  const s = useStore((x) => x);
  const groups = useMemo(() => teamsWithMachines(s), [s]);
  const list = useMemo(() => machinesOf(s), [s]);
  const machine = param && param !== 'auswahl' ? decodeURIComponent(param) : null;
  const [team, setTeam] = useState<string>(() => { try { return localStorage.getItem(TEAM_KEY) ?? ''; } catch { return ''; } });
  const pickTeam = (t: string) => { setTeam(t); try { localStorage.setItem(TEAM_KEY, t); } catch { /* privat-Modus */ } };
  useEffect(() => {
    if (!param) { const m = remembered(); if (m && list.some((x) => x.machine === m)) go(`/karten/${encodeURIComponent(m)}`); }
  }, [param, list]);
  if (machine) return <><MachineView machine={machine} /><Toaster /></>;
  const shown = groups.filter((g) => !team || g.team === team);
  return (
    <div className="min-h-screen bg-neutral-950 p-6 text-white lg:p-10" data-testid="karten-auswahl">
      <Toaster />
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1"><p className="text-sm font-medium uppercase tracking-widest text-neutral-400">Prüfkarten an der Maschine</p><h1 className="mt-1 text-3xl font-bold">Arbeitsplatz wählen</h1><p className="mt-1 text-base text-neutral-400">Prüfkarten und Bildanleitungen</p></div>
        <NfcRead onText={(t) => { const r = routeFromTag(t); if (r) go(r); else toast('Auf dem Tag steht kein Ziel dieser App.', 'warn'); }} className="inline-flex items-center gap-2 rounded-xl bg-neutral-800 px-4 py-3 text-sm font-semibold text-white" />
        <Link to="/start" className="inline-flex items-center gap-2 rounded-xl bg-neutral-900 px-4 py-3 text-sm font-semibold text-neutral-200 ring-1 ring-white/10"><LuLogOut aria-hidden /> Zur App</Link>
      </div>
      {groups.length > 1 && (
        <div className="mt-6 flex flex-wrap gap-2" role="radiogroup" aria-label="Produktionsteam" data-testid="karten-teams">
          {['', ...groups.map((g) => g.team)].map((t) => <button key={t || 'alle'} type="button" role="radio" aria-checked={team === t} onClick={() => pickTeam(t)} className={cx('inline-flex min-h-12 items-center gap-2 rounded-2xl px-5 text-lg font-bold', team === t ? 'bg-white text-neutral-950' : 'bg-neutral-900 text-neutral-300 ring-1 ring-white/10')}><LuUsers aria-hidden />{t || 'Alle Teams'}</button>)}
        </div>
      )}
      {groups.length === 0 ? <p className="mt-8 rounded-2xl bg-neutral-900 p-6 text-lg text-neutral-300">Noch keine gültige Prüfkarte oder Bildanleitung. Beide entstehen unter „Dokumente“ und erscheinen hier nach der Freigabe.</p> : shown.map((g) => (
        <section key={g.team} className="mt-8" aria-label={`Team ${g.team}`}>
          <h2 className="mb-3 text-sm font-bold uppercase tracking-widest text-neutral-400">Team {g.team}</h2>
          <div className="grid grid-cols-2 gap-5 md:grid-cols-3 xl:grid-cols-4">
            {g.machines.map(({ machine: m, n, g: ng }) => (
              <Link key={m} to={`/karten/${encodeURIComponent(m)}`} className="flex min-h-40 flex-col justify-between rounded-2xl bg-neutral-900 p-6 ring-1 ring-white/10 transition hover:bg-neutral-800" data-testid="karten-machine" data-machine={m}>
                <span className="flex h-14 w-14 items-center justify-center rounded-xl text-neutral-950" style={{ background: '#FFD400' }}><LuFactory size={32} strokeWidth={2.4} aria-hidden /></span>
                <span><span className="block text-3xl font-black leading-tight">{m}</span><span className="mt-1 block text-base text-neutral-400">{[n ? `${n} ${n === 1 ? 'Prüfkarte' : 'Prüfkarten'}` : '', ng ? `${ng} ${ng === 1 ? 'Anleitung' : 'Anleitungen'}` : ''].filter(Boolean).join(' · ')}</span></span>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function MachineView({ machine }: { machine: string }) {
  const s = useStore((x) => x);
  const me = useMemo(() => defaultMe(s), [s]);
  const cards = useMemo(() => shopfloorCards(s).filter(({ c }) => c.machine.trim() === machine), [s, machine]);
  const guides = useMemo(() => shopfloorGuides(s).filter(({ g }) => g.machine.trim() === machine), [s, machine]);
  const [showGuides, setShowGuides] = useState(false);
  const [idx, setIdx] = useState(0);
  const [banner, setBanner] = useState<string | null>(null);
  const seen = useRef<Map<string, number> | null>(null);
  const wake = useWakeLock();
  const [full, setFull] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => { remember(machine); }, [machine]);
  useEffect(() => { const f = () => setFull(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);
  useEffect(() => { const el = area.current; if (!el) return; const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height })); ro.observe(el); return () => ro.disconnect(); }, []);
  // Neue Freigabe während die Ansicht offen ist → deutlicher Hinweis und die Karte nach vorne
  useEffect(() => {
    const now = new Map(cards.map(({ d, r }) => [d.id, r.rev]));
    const prev = seen.current;
    if (prev) {
      const changed = cards.filter(({ d, r }) => prev.get(d.id) !== r.rev);
      if (changed.length) { setBanner(changed.map(({ d, r }) => `${d.nr} → Rev. ${r.rev}`).join(' · ')); setIdx(cards.findIndex((x) => x.d.id === changed[0].d.id)); }
    }
    seen.current = now;
    setIdx((i) => Math.min(i, Math.max(0, cards.length - 1)));
  }, [cards]);
  useEffect(() => { if (!banner) return; const t = setTimeout(() => setBanner(null), 15000); return () => clearTimeout(t); }, [banner]);
  const n = cards.length;
  const step = (k: number) => n > 1 && setIdx((i) => (i + k + n) % n);
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1); }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); });
  const sx = useRef<number | null>(null);
  const cur = cards[idx];
  const url = usePhotoUrl(cur?.c.photo);
  const format: PkFormat = box.h && box.w / box.h > 1.5 ? 'screen' : 'a4';
  const toRead = cur && mustRead(s, cur.d, me);
  const perm = usePerm();
  const [capture, setCapture] = useState(false);
  // Letzte Prüfung = alle Ergebnisse mit demselben Zeitpunkt; n.i.O., wenn eines davon n.i.O. war
  const lastRec = useMemo(() => { if (!cur) return undefined; const l = recordsOf(s, cur.d.id).sort((a, b) => b.at.localeCompare(a.at)); const t = l[0]?.at; return t ? { at: t, ok: l.filter((x) => x.at === t).every((x) => x.ok) } : undefined; }, [s, cur]);
  const toggleFull = async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch { /* iPad: als Web-App zum Home-Bildschirm hinzufügen */ } };

  return (
    <div className="fixed inset-0 flex select-none flex-col bg-neutral-950 text-white" data-testid="karten-maschine">
      <header className="flex min-h-16 shrink-0 flex-wrap items-center gap-3 px-3 py-2">
        <Link to="/karten/auswahl" className="flex h-12 items-center justify-center gap-2 rounded-xl bg-neutral-900 px-3 text-base font-bold text-neutral-300" aria-label="Arbeitsplatz wechseln" title="Arbeitsplatz wechseln"><LuLayoutGrid size={24} aria-hidden /><span className="hidden md:inline">Arbeitsplatz</span></Link>
        <div className="flex items-center gap-2 rounded-xl px-4 py-2 text-neutral-950" style={{ background: '#FFD400' }}><LuFactory size={24} strokeWidth={2.5} aria-hidden /><span className="text-2xl font-black leading-none">{machine}</span></div>
        {n > 1 && (
          <div className="mx-auto flex min-w-0 items-center gap-2" aria-label={`Karte ${idx + 1} von ${n}`}>
            <button type="button" onClick={() => step(-1)} className="flex h-12 w-14 shrink-0 items-center justify-center rounded-xl bg-neutral-800" aria-label="Vorherige Karte"><LuChevronLeft size={34} aria-hidden /></button>
            <div className="flex min-w-0 gap-2 overflow-x-auto">{cards.map(({ d }, i) => <button key={d.id} type="button" onClick={() => setIdx(i)} className={cx('h-11 shrink-0 rounded-full px-4 text-base font-bold', i === idx ? 'bg-white text-neutral-950' : 'bg-neutral-800 text-neutral-300')}>{d.nr}{mustRead(s, d, me) && <span className="ml-1.5 inline-block h-2.5 w-2.5 rounded-full bg-amber-400 align-middle" aria-label="noch nicht bestätigt" />}</button>)}</div>
            <button type="button" onClick={() => step(1)} className="flex h-12 w-14 shrink-0 items-center justify-center rounded-xl bg-neutral-800" aria-label="Nächste Karte"><LuChevronRight size={34} aria-hidden /></button>
          </div>
        )}
        <div className={cx('flex items-center gap-2', n > 1 ? '' : 'ml-auto')}>
          {canAccess(s.role, 'uebergabe') && <HandoverTile machine={machine} />}
          <TeamTile />
          {perm.editDok && nfcSupported() && <button type="button" onClick={() => { const b = s.settings.labelBaseUrl || normBase(`${location.origin}${location.pathname}`) || ''; if (isLocalOnly(b)) { toast('Zuerst bei den QR-Etiketten die Adresse der App eintragen – diese gilt nur auf diesem Rechner.', 'warn'); return; } toast('Jetzt das NFC-Tag an das Gerät halten …'); void writeTag(workplaceUrl(b, machine)).then(() => toast('NFC-Tag für diesen Arbeitsplatz beschrieben.', 'ok')).catch(() => toast('Tag nicht beschrieben – bitte erneut versuchen.', 'warn')); }} className="flex h-12 w-12 items-center justify-center rounded-xl bg-neutral-900 text-neutral-300" aria-label="NFC-Tag für diesen Arbeitsplatz beschreiben"><LuNfc size={24} aria-hidden /></button>}
          {guides.length > 0 && <button type="button" onClick={() => setShowGuides(!showGuides)} aria-expanded={showGuides} className={cx('relative flex h-12 items-center gap-2 rounded-xl px-4 text-base font-bold', showGuides ? 'bg-white text-neutral-950' : 'bg-neutral-800 text-white')} data-testid="karten-guides-btn"><LuBookOpenCheck size={22} aria-hidden />Anleitungen ({guides.length}){guides.some(({ d }) => mustRead(s, d, me)) && <span className="absolute -right-1 -top-1 h-3.5 w-3.5 rounded-full bg-amber-400" aria-label="noch nicht bestätigt" />}</button>}
          <span className="hidden text-right text-xs leading-tight text-neutral-400 md:block">{currentName() ?? me}<br />{lastRec ? <span className={lastRec.ok ? '' : 'font-bold text-red-400'}>Zuletzt geprüft {new Date(lastRec.at).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' })} · {lastRec.ok ? 'i.O.' : 'n.i.O.'}</span> : wake ? 'Bildschirm bleibt an' : ''}</span>
          {typeof document !== 'undefined' && document.fullscreenEnabled && <button type="button" onClick={() => void toggleFull()} className="flex h-12 w-12 items-center justify-center rounded-xl bg-neutral-900 text-neutral-300" aria-label={full ? 'Vollbild beenden' : 'Vollbild'}>{full ? <LuMinimize size={24} aria-hidden /> : <LuExpand size={24} aria-hidden />}</button>}
          <Link to="/start" className="flex h-12 w-12 items-center justify-center rounded-xl bg-neutral-900 text-neutral-300" aria-label="Werker-Ansicht verlassen"><LuLogOut size={22} aria-hidden /></Link>
        </div>
      </header>

      {/* Hinweise stehen ÜBER der Karte und verdecken nie Sollwert oder Reaktion */}
      {banner && (
        <div role="alert" className="shrink-0 px-3 pb-2">
          <button type="button" onClick={() => setBanner(null)} className="flex w-full items-center gap-4 rounded-2xl border-4 border-neutral-950 px-5 py-3 text-left text-neutral-950" style={{ background: '#FFD400' }}>
            <LuTriangleAlert size={40} strokeWidth={2.5} className="shrink-0" aria-hidden /><span><span className="block text-xl font-black uppercase">Prüfkarte geändert – bitte beachten!</span><span className="block text-base font-semibold">{banner}</span></span>
          </button>
        </div>
      )}
      {toRead && cur && (
        <div className="shrink-0 px-3 pb-2" data-testid="karten-lesen">
          <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-white px-5 py-3 text-neutral-950">
            <LuBookOpenCheck size={40} className="shrink-0 text-brand-700" aria-hidden />
            <div className="min-w-0 flex-1"><div className="text-xl font-black">Neue Prüfkarte – bitte lesen und bestätigen</div><div className="text-sm text-neutral-700">{cur.r.changeReason ? `Geändert in Rev. ${cur.r.rev}: ${cur.r.changeReason}` : `Gültig seit ${fmtDate(cur.r.validFrom)}`} · Frist {fmtDate(readDue(cur.r))}</div></div>
            <button type="button" onClick={() => { if (actD.confirmRead(cur.d.id)) toast('Danke – deine Lesebestätigung ist gespeichert.'); }} className="flex min-h-[60px] items-center gap-3 rounded-2xl bg-emerald-700 px-6 text-xl font-black text-white active:scale-[.98]" data-testid="karten-gelesen">
              <LuCheck size={30} aria-hidden /> Gelesen und verstanden
            </button>
          </div>
        </div>
      )}

      {(showGuides || (!cur && guides.length > 0)) && (
        <div className="shrink-0 px-3 pb-3" data-testid="karten-guides">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {guides.map(({ d, r, g }) => (
              <Link key={d.id} to={`/karten/${encodeURIComponent(machine)}/anleitung/${d.id}`} className="flex min-h-24 items-center gap-4 rounded-2xl bg-neutral-900 p-4 ring-1 ring-white/10 hover:bg-neutral-800" data-testid="karten-guide">
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-white text-neutral-950"><LuBookOpenCheck size={30} aria-hidden /></span>
                <span className="min-w-0 flex-1"><span className="block truncate text-2xl font-black">{d.title}</span><span className="block text-sm text-neutral-400">{d.nr} · Rev. {r.rev} · {g.steps.length} Schritte{g.minutes ? ` · ${g.minutes} min` : ''}</span></span>
                {mustRead(s, d, me) && <span className="rounded-full bg-amber-400 px-3 py-1 text-sm font-bold text-neutral-950">neu</span>}
              </Link>
            ))}
          </div>
        </div>
      )}
      <div ref={area} className="relative min-h-0 flex-1 touch-pan-y overflow-hidden"
        onPointerDown={(e) => { sx.current = e.clientX; }} onPointerUp={(e) => { if (sx.current === null) return; const dx = e.clientX - sx.current; sx.current = null; if (Math.abs(dx) > 70) step(dx < 0 ? 1 : -1); }} onPointerCancel={() => { sx.current = null; }}>
        {!cur ? (
          guides.length ? null : <div className="absolute inset-0 flex items-center justify-center p-8"><p className="max-w-xl rounded-2xl bg-neutral-900 p-8 text-center text-2xl font-bold text-neutral-300">Für {machine} gibt es keine gültige Prüfkarte.</p></div>
        ) : (
          <Scaled format={format} contain><PkCard key={cur.d.id + cur.r.rev} d={cur.d} r={cur.r} c={cur.c} format={format} photoUrl={url} /></Scaled>
        )}
        {box.h > box.w && cur && <div className="pointer-events-none absolute inset-x-0 bottom-24 flex justify-center px-4"><span className="flex items-center gap-3 rounded-2xl bg-neutral-900 px-5 py-3 text-lg font-semibold text-neutral-200 ring-1 ring-white/10"><LuRotateCw size={26} aria-hidden /> Tablet quer halten – größere Ansicht</span></div>}
      </div>
      {cur && perm.role !== 'leser' && (
        <div className="shrink-0 px-3 pb-3 pt-2">
          <button type="button" onClick={() => setCapture(true)} className="flex min-h-[64px] w-full items-center justify-center gap-3 rounded-2xl bg-white text-2xl font-black text-neutral-950 active:scale-[.99]" data-testid="karten-erfassen">
            <LuClipboardPen size={32} aria-hidden /> Prüfung erfassen <span className="text-base font-semibold text-neutral-600">({cur.c.merkmale.length} {cur.c.merkmale.length === 1 ? 'Merkmal' : 'Merkmale'})</span>
          </button>
        </div>
      )}
      {capture && cur && <CaptureSheet key={cur.d.id + cur.r.rev} d={cur.d} c={cur.c} machine={machine} onClose={() => setCapture(false)} />}
    </div>
  );
}

// ---------- Prüfung an der Maschine erfassen: Messwert bzw. i.O./n.i.O. je Merkmal, sofortige Bewertung, n.i.O. → gesperrte Fehlermeldung ----------
const BATCH_KEY = 'allican.karten.charge.';
function CaptureSheet({ d, c, machine, onClose }: { d: Dokument; c: Pruefkarte; machine: string; onClose: () => void }) {
  const st = useStore((x) => x);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [attr, setAttr] = useState<Record<string, boolean | undefined>>({});
  const [batch, setBatch] = useState(() => { try { return sessionStorage.getItem(BATCH_KEY + machine) ?? ''; } catch { return ''; } });
  const [step, setStep] = useState<'enter' | 'nok'>('enter');
  const [qty, setQty] = useState('');
  const [note, setNote] = useState('');
  const parsed = c.merkmale.map((m) => {
    if (m.art === 'attr') return { m, done: attr[m.id] !== undefined, ok: attr[m.id] === true, value: null as number | null, bad: false };
    const raw = (vals[m.id] ?? '').trim();
    const v = raw ? parseNum(raw) : null;
    return { m, done: v !== null, ok: v !== null && inTol(m, v), value: v, bad: !!raw && v === null };
  });
  const done = parsed.filter((x) => x.done);
  const nok = done.filter((x) => !x.ok);
  const RIcon = REAKTION_ICON[c.reaktion];
  const save = (defect: boolean) => {
    try { sessionStorage.setItem(BATCH_KEY + machine, batch.trim()); } catch { /* ignore */ }
    const q = qty.trim() ? Math.max(0, Math.round(Number(qty.replace(',', '.')))) : null;
    const res = actD.recordResults(d.id, done.map((x) => ({ merkmalId: x.m.id, value: x.value, ok: x.ok })), batch, { defect, qty: Number.isFinite(q as number) ? q : null, note });
    if (!res.recs.length) { toast('Speichern nicht möglich – ist die Karte noch gültig?', 'err'); return; }
    toast(res.defectId ? 'Gespeichert – gesperrte Fehlermeldung angelegt.' : nok.length ? 'Gespeichert (n.i.O.).' : `Gespeichert – alles i.O. (${res.recs.length} ${res.recs.length === 1 ? 'Merkmal' : 'Merkmale'}).`, nok.length ? 'warn' : undefined);
    onClose();
  };
  return (
    <Dialog label="Prüfung erfassen" onClose={onClose} bare>
      <div className="max-h-[92vh] w-[min(760px,96vw)] overflow-y-auto rounded-3xl bg-white p-5 text-neutral-950" data-testid="capture">
        {step === 'enter' ? (
          <>
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1 pr-10"><p className="text-sm font-bold uppercase tracking-widest text-neutral-500">{d.nr} · {machine}</p><h2 className="text-2xl font-black">Prüfung erfassen</h2></div>
            </div>
            <label className="mt-3 block"><span className="text-sm font-bold text-neutral-700">Charge / Auftrag (optional)</span>
              <input value={batch} onChange={(e) => setBatch(e.target.value)} className="mt-1 w-full rounded-xl border-2 border-neutral-300 px-4 py-3 text-xl font-semibold" placeholder="z. B. FA-26-4412" data-testid="capture-batch" /></label>
            <ul className="mt-4 space-y-3">
              {parsed.map(({ m, done: dn, ok, bad }, i) => { const g = grenzen(m); const tone = !dn ? 'border-neutral-300' : ok ? 'border-emerald-600 bg-emerald-50' : 'border-red-600 bg-red-50'; return (
                <li key={m.id} className={cx('rounded-2xl border-[3px] p-3', tone)} data-testid="capture-row">
                  <div className="flex items-center gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-xl font-black text-white">{i + 1}</span>
                    <div className="min-w-0 flex-1"><div className="text-lg font-black">{m.merkmal}</div><div className="text-sm font-semibold text-neutral-600">{m.art === 'mess' ? `Soll ${fmtZahl(m.soll, stellen(m))} ${m.einheit} · erlaubt ${fmtZahl(g.usg, stellen(m))} bis ${fmtZahl(g.osg, stellen(m))}` : `i.O. = ${m.kriterium}`} · {mittelLabel(st, m.mittel)}</div></div>
                    {dn && (ok ? <LuCircleCheckBig size={40} className="shrink-0 text-emerald-700" aria-label="i.O." /> : <LuCircleX size={40} className="shrink-0 text-red-700" aria-label="n.i.O." />)}
                  </div>
                  {m.art === 'mess' ? (
                    <div className="mt-2 flex items-center gap-2">
                      <input inputMode="decimal" value={vals[m.id] ?? ''} onChange={(e) => setVals((v) => ({ ...v, [m.id]: e.target.value }))} aria-label={`Messwert ${m.merkmal} in ${m.einheit}`} placeholder="Messwert"
                        className={cx('w-full rounded-xl border-2 px-4 py-3 text-3xl font-black tabular-nums', bad ? 'border-red-600' : 'border-neutral-300')} data-testid="capture-value" />
                      <span className="w-12 text-2xl font-black">{m.einheit}</span>
                    </div>
                  ) : (
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <button type="button" aria-pressed={attr[m.id] === true} onClick={() => setAttr((a) => ({ ...a, [m.id]: true }))} className={cx('min-h-[60px] rounded-xl text-2xl font-black', attr[m.id] === true ? 'bg-emerald-700 text-white' : 'bg-neutral-100')} data-testid="capture-io">i.O.</button>
                      <button type="button" aria-pressed={attr[m.id] === false} onClick={() => setAttr((a) => ({ ...a, [m.id]: false }))} className={cx('min-h-[60px] rounded-xl text-2xl font-black', attr[m.id] === false ? 'bg-red-700 text-white' : 'bg-neutral-100')} data-testid="capture-nio">n.i.O.</button>
                    </div>
                  )}
                  {bad && <p className="mt-1 text-sm font-bold text-red-700">Bitte eine Zahl eintragen.</p>}
                </li>
              ); })}
            </ul>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <span className="text-sm font-semibold text-neutral-600">{done.length} von {c.merkmale.length} erfasst{done.length && done.length < c.merkmale.length ? ' – nicht erfasste Merkmale werden nicht gespeichert' : ''}</span>
              <button type="button" disabled={!done.length || parsed.some((x) => x.bad)} onClick={() => (nok.length ? setStep('nok') : save(false))} className="ml-auto flex min-h-[60px] items-center gap-3 rounded-2xl bg-emerald-700 px-7 text-xl font-black text-white disabled:opacity-40" data-testid="capture-save">
                <LuCheck size={28} aria-hidden /> Speichern
              </button>
            </div>
          </>
        ) : (
          <div data-testid="capture-nok">
            <div className="flex items-center gap-4 rounded-2xl border-4 border-black px-5 py-4 text-white" style={{ background: WARN_ROT }}>
              <LuTriangleAlert size={64} strokeWidth={2.4} className="shrink-0" fill="#FFD400" color="#000" aria-hidden />
              <div><div className="text-sm font-bold tracking-[0.15em]">N.I.O. – BEI FEHLER</div><div className="text-3xl font-black uppercase leading-tight">{c.aktion}</div></div>
              <RIcon size={48} className="ml-auto shrink-0" aria-hidden />
            </div>
            <ul className="mt-3 space-y-1 text-lg font-semibold">{nok.map((x) => <li key={x.m.id}>Merkmal {c.merkmale.indexOf(x.m) + 1} {x.m.merkmal}: {x.value !== null ? <b className="text-red-700">{fmtVal(x.value)} {x.m.einheit}</b> : <b className="text-red-700">n.i.O.</b>}</li>)}</ul>
            <div className="mt-3 grid gap-3 sm:grid-cols-[160px_1fr]">
              <label><span className="text-sm font-bold text-neutral-700">Betroffene Menge</span><input inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} className="mt-1 w-full rounded-xl border-2 border-neutral-300 px-4 py-3 text-2xl font-black" placeholder="Stück" data-testid="capture-qty" /></label>
              <label><span className="text-sm font-bold text-neutral-700">Bemerkung (optional)</span><input value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 w-full rounded-xl border-2 border-neutral-300 px-4 py-3 text-xl" placeholder="z. B. Rolle nachgestellt" /></label>
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <button type="button" onClick={() => save(true)} className="flex min-h-[64px] flex-1 items-center justify-center gap-3 rounded-2xl px-6 text-xl font-black text-white" style={{ background: WARN_ROT }} data-testid="capture-defect">
                <LuLock size={28} aria-hidden /> Speichern + Fehlermeldung (gesperrt)
              </button>
              <button type="button" onClick={() => save(false)} className="min-h-[64px] rounded-2xl bg-neutral-100 px-6 text-lg font-bold" data-testid="capture-nodefect">Nur speichern</button>
              <button type="button" onClick={() => setStep('enter')} className="min-h-[64px] rounded-2xl bg-white px-4 text-lg font-bold text-neutral-700 ring-1 ring-neutral-300">Zurück</button>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** Bildschirm bleibt an, solange die Werker-Ansicht offen ist (Screen Wake Lock, wo verfügbar) */
function useWakeLock() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    type Sentinel = { release: () => Promise<void>; addEventListener: (t: string, f: () => void) => void };
    let lock: Sentinel | null = null;
    let done = false;
    const req = async () => {
      try {
        const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Sentinel> } }).wakeLock;
        if (!wl || document.visibilityState !== 'visible') return;
        lock = await wl.request('screen');
        if (done) { void lock.release(); return; }
        setOn(true);
        lock.addEventListener('release', () => setOn(false));
      } catch { setOn(false); }
    };
    void req();
    const vis = () => { if (document.visibilityState === 'visible') void req(); };
    document.addEventListener('visibilitychange', vis);
    return () => { done = true; document.removeEventListener('visibilitychange', vis); void lock?.release().catch(() => undefined); };
  }, []);
  return on;
}

// =====================================================================================================
// Register-Reiter „Prüfkarten“: nach Produktionsteam und Arbeitsplatz gefiltert und gruppiert
// =====================================================================================================
const PKF_KEY = 'allican.pk.filter';
export function PkRegister({ q }: { q: string }) {
  const s = useStore((x) => x);
  const perm = usePerm();
  const [f, setF] = useState<{ team: string; machine: string; status: string }>(() => { try { return { team: '', machine: '', status: '', ...JSON.parse(localStorage.getItem(PKF_KEY) ?? '{}') }; } catch { return { team: '', machine: '', status: '' }; } });
  const [wpDlg, setWpDlg] = useState(false);
  const [pmDlg, setPmDlg] = useState(false);
  const upd = (p: Partial<typeof f>) => setF((x) => { const n = { ...x, ...p }; try { localStorage.setItem(PKF_KEY, JSON.stringify(n)); } catch { /* ignore */ } return n; });
  const rows = useMemo(() => (s.dokumente ?? []).filter((d) => d.mode === 'pruefkarte').flatMap((d) => {
    const v = validRev(d), o = openRev(d);
    const r = v ?? (perm.editDok ? o : undefined);
    if (!r?.card) return [];
    const recs = recordsOf(s, d.id);
    const last = recs.slice().sort((a, b) => b.at.localeCompare(a.at))[0];
    const since = Date.now() - 30 * 864e5;
    const nok30 = recs.filter((x) => !x.ok && Date.parse(x.at) >= since).length;
    const st = v ? (o && perm.editDok ? 'arbeit' : 'gueltig') : o?.status === 'in_pruefung' ? 'pruefung' : 'entwurf';
    return [{ d, r, c: r.card, last, nok30, st, team: r.card.team || findWorkplace(s, r.card.machine)?.team || 'Ohne Team' }];
  }), [s, perm.editDok]);
  const teams = Array.from(new Set(rows.map((x) => x.team))).sort((a, b) => a.localeCompare(b, 'de'));
  const machines = Array.from(new Set(rows.filter((x) => !f.team || x.team === f.team).map((x) => x.c.machine).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
  const x = q.trim().toLowerCase();
  const shown = rows.filter((r) => (!f.team || r.team === f.team) && (!f.machine || r.c.machine === f.machine) && (!f.status || (f.status === 'gueltig' ? r.st === 'gueltig' || r.st === 'arbeit' : f.status === 'nok' ? r.nok30 > 0 : r.st !== 'gueltig'))
    && (!x || [r.d.nr, r.d.title, r.c.article, r.c.part, r.c.machine, r.team, ...r.c.merkmale.map((m) => m.merkmal)].join(' ').toLowerCase().includes(x)));
  const groups = new Map<string, Map<string, typeof shown>>();
  shown.forEach((r) => { if (!groups.has(r.team)) groups.set(r.team, new Map()); const g = groups.get(r.team)!; const k = r.c.machine || '(ohne Arbeitsplatz)'; g.set(k, [...(g.get(k) ?? []), r]); });
  const ST: Record<string, [string, string]> = { gueltig: ['Gültig', 'border-emerald-300 bg-emerald-50 text-emerald-900'], arbeit: ['Gültig · neue Rev. in Arbeit', 'border-amber-300 bg-amber-50 text-amber-900'], pruefung: ['In Prüfung', 'border-amber-300 bg-amber-50 text-amber-900'], entwurf: ['Entwurf', 'border-slate-300 bg-slate-100 text-slate-700'] };
  const sel = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm';
  return (
    <div data-testid="pk-register">
      <div className="no-print mb-3 grid gap-2 sm:grid-cols-4">
        <label><span className="mb-1 block text-xs font-semibold text-slate-700">Produktionsteam</span><select value={f.team} onChange={(e) => upd({ team: e.target.value, machine: '' })} className={sel} data-testid="pk-f-team"><option value="">Alle Teams</option>{teams.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
        <label><span className="mb-1 block text-xs font-semibold text-slate-700">Arbeitsplatz / Montageplatz</span><select value={f.machine} onChange={(e) => upd({ machine: e.target.value })} className={sel} data-testid="pk-f-machine"><option value="">Alle Arbeitsplätze</option>{machines.map((m) => <option key={m} value={m}>{m}</option>)}</select></label>
        <label><span className="mb-1 block text-xs font-semibold text-slate-700">Status</span><select value={f.status} onChange={(e) => upd({ status: e.target.value })} className={sel} data-testid="pk-f-status"><option value="">Alle</option><option value="gueltig">Gültig (an der Maschine)</option>{perm.editDok && <option value="offen">Entwurf / In Prüfung</option>}<option value="nok">n.i.O. in den letzten 30 Tagen</option></select></label>
        <div className="flex items-end gap-2">
          {(f.team || f.machine || f.status) && <Btn small variant="secondary" icon={<LuX />} onClick={() => upd({ team: '', machine: '', status: '' })}>Filter löschen</Btn>}
          {perm.editDok && <Btn small variant="soft" icon={<LuFactory />} onClick={() => setWpDlg(true)} data-testid="pk-wp-manage">Arbeitsplätze</Btn>}
          {perm.editDok && <Btn small variant="soft" icon={<LuGauge />} onClick={() => setPmDlg(true)} data-testid="pk-pm-manage">Prüfmittel</Btn>}
        </div>
      </div>
      {teams.length > 1 && (
        <div className="no-print mb-3 flex flex-wrap gap-1.5" aria-label="Schnellfilter Team">
          {teams.map((t) => { const n = rows.filter((r) => r.team === t).length; return <button key={t} type="button" aria-pressed={f.team === t} onClick={() => upd({ team: f.team === t ? '' : t, machine: '' })} className={cx('rounded-full border px-3 py-1.5 text-xs font-semibold', f.team === t ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50')} data-testid="pk-team-chip">{t} <span className="opacity-75">{n}</span></button>; })}
        </div>
      )}
      {shown.length === 0 ? <Empty>{rows.length ? 'Keine Prüfkarte passt zu den Filtern.' : 'Noch keine Prüfkarte. Lege die erste über „Neue Prüfkarte“ an.'}</Empty> : (
        <div className="space-y-5">
          {[...groups].sort((a, b) => a[0].localeCompare(b[0], 'de')).map(([team, ms]) => (
            <section key={team} aria-label={`Team ${team}`} data-testid="pk-group">
              <h3 className="mb-2 flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-slate-700"><LuUsers aria-hidden /> Team {team} <span className="font-normal normal-case text-slate-500">· {[...ms.values()].reduce((n, l) => n + l.length, 0)} Prüfkarten</span></h3>
              <div className="space-y-3">
                {[...ms].sort((a, b) => a[0].localeCompare(b[0], 'de', { numeric: true })).map(([m, list]) => (
                  <div key={m} className="overflow-hidden rounded-2xl border border-slate-200">
                    <div className="flex flex-wrap items-center gap-2 bg-slate-50 px-3 py-2">
                      <span className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-sm font-black text-neutral-950" style={{ background: '#FFD400' }}><LuFactory aria-hidden />{m}</span>
                      <span className="text-xs text-slate-600">{list.length} {list.length === 1 ? 'Prüfkarte' : 'Prüfkarten'}</span>
                      {list.some((r) => r.st !== 'entwurf' && r.st !== 'pruefung') && m !== '(ohne Arbeitsplatz)' && <Link to={`/karten/${encodeURIComponent(m)}`} className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline" data-testid="pk-to-machine"><LuMonitor aria-hidden /> An der Maschine ansehen</Link>}
                    </div>
                    <ul className="divide-y divide-slate-100">
                      {list.map((r) => (
                        <li key={r.d.id} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-2.5" data-testid="pk-row">
                          <div className="min-w-0 flex-1 basis-64">
                            <Link to={`/dokumente/${r.d.id}${r.st === 'entwurf' || r.st === 'pruefung' ? '/entwurf' : ''}`} className="font-semibold text-slate-900 hover:underline"><span className="mr-1.5 font-mono text-[13px] font-bold text-brand-700">{r.d.nr}</span>{r.d.title}</Link>
                            <div className="mt-0.5 text-xs text-slate-600">{r.c.article} · {r.c.part}</div>
                            <div className="mt-1 flex flex-wrap gap-1">{r.c.merkmale.map((mk, i) => <span key={mk.id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700"><b className="text-slate-900">{i + 1}</b>{mk.merkmal || '–'}</span>)}</div>
                          </div>
                          <span className={cx('rounded-full border px-2 py-0.5 text-[11px] font-semibold', ST[r.st][1])}>{ST[r.st][0]} · Rev. {r.r.rev}</span>
                          <div className="w-44 text-xs text-slate-700">{r.last ? <>Zuletzt geprüft {fmtDate(r.last.at)} · <b className={r.last.ok ? 'text-emerald-800' : 'text-red-700'}>{r.last.ok ? 'i.O.' : 'n.i.O.'}</b></> : <span className="text-slate-500">Noch nicht geprüft</span>}{r.nok30 > 0 && <div className="font-semibold text-red-700">{r.nok30}× n.i.O. in 30 Tagen</div>}</div>
                          <Link to={`/dokumente/${r.d.id}/karte/${r.r.rev}`} className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"><LuPrinter aria-hidden /> Karte</Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      {wpDlg && <WorkplaceDialog onClose={() => setWpDlg(false)} />}
      {pmDlg && <PruefmittelDialog onClose={() => setPmDlg(false)} />}
    </div>
  );
}

/** Arbeitsplatz-Stammdaten pflegen: Team → Arbeitsplatz. Deaktivieren statt löschen (freigegebene Karten bleiben unverändert). */
function WorkplaceDialog({ onClose }: { onClose: () => void }) {
  const s = useStore((x) => x);
  const teams = teamsOf(s);
  const [team, setTeam] = useState(teams[0] ?? '');
  const [name, setName] = useState('');
  const [showOff, setShowOff] = useState(false);
  const all = (s.workplaces ?? []).filter((w) => showOff || w.active).sort((a, b) => a.team.localeCompare(b.team, 'de') || a.name.localeCompare(b.name, 'de', { numeric: true }));
  const used = (n: string) => (s.dokumente ?? []).filter((d) => d.revisions.some((r) => r.card?.machine === n && (r.status === 'gueltig' || r.status === 'entwurf' || r.status === 'in_pruefung'))).length;
  const add = () => { if (actD.addWorkplace(team, name)) setName(''); };
  return (
    <Dialog label="Arbeitsplätze verwalten" onClose={onClose} wide>
      <div className="w-full" data-testid="wp-dialog">
        <h2 className="pr-8 text-lg font-semibold text-slate-900">Arbeitsplätze verwalten</h2>
        <p className="mt-1 text-sm text-slate-600">Produktionsteams und ihre Arbeitsplätze, Montageplätze und Maschinen. Prüfkarten wählen nur aus dieser Liste – so entstehen keine Tippfehler-Dubletten. Umbenennen wirkt auf Entwürfe; freigegebene Fassungen bleiben, wie sie freigegeben wurden.</p>
        <div className="mt-3 flex flex-wrap items-end gap-2 rounded-2xl bg-slate-50 p-3">
          <label className="min-w-[150px] flex-1"><span className="mb-1 block text-xs font-semibold text-slate-700">Team</span><input list="wp-teams" value={team} onChange={(e) => setTeam(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm" data-testid="wp-team" /><datalist id="wp-teams">{teams.map((t) => <option key={t} value={t} />)}</datalist></label>
          <label className="min-w-[180px] flex-[2]"><span className="mb-1 block text-xs font-semibold text-slate-700">Neuer Arbeitsplatz</span><input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(); }} placeholder="z. B. Montageplatz 3" className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm" data-testid="wp-name" /></label>
          <Btn icon={<LuPlus />} disabled={!team.trim() || name.trim().length < 2} onClick={add} data-testid="wp-add">Anlegen</Btn>
        </div>
        <ul className="mt-3 max-h-[50vh] divide-y divide-slate-100 overflow-auto rounded-2xl border border-slate-200">
          {all.map((w) => { const n = used(w.name); return (
            <li key={w.id} className={cx('flex flex-wrap items-center gap-2 px-3 py-2', !w.active && 'bg-slate-50 opacity-70')} data-testid="wp-row">
              <select value={w.team} onChange={(e) => actD.updateWorkplace(w.id, { team: e.target.value })} aria-label={`Team von ${w.name}`} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs">{Array.from(new Set([...teams, w.team])).map((t) => <option key={t} value={t}>{t}</option>)}</select>
              <input defaultValue={w.name} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== w.name) actD.updateWorkplace(w.id, { name: v }); else e.target.value = w.name; }} aria-label="Bezeichnung" className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
              <span className="text-[11px] text-slate-600">{n ? `${n} Karte${n > 1 ? 'n' : ''}` : 'unbenutzt'}</span>
              <Btn small variant="secondary" onClick={() => actD.updateWorkplace(w.id, { active: !w.active })}>{w.active ? 'Deaktivieren' : 'Aktivieren'}</Btn>
            </li>
          ); })}
        </ul>
        <label className="mt-2 inline-flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" checked={showOff} onChange={(e) => setShowOff(e.target.checked)} className="h-4 w-4 accent-brand-700" /> Deaktivierte anzeigen</label>
      </div>
    </Dialog>
  );
}

// =====================================================================================================
// Eigene Prüfmittel: Name + Piktogramm oder eigenes Bild (Stammdaten, revisionssicher)
// =====================================================================================================
const ART_LBL: Record<PkPruefmittel['art'], string> = { mess: 'Messwert', attr: 'i.O. / n.i.O.', beide: 'beides' };
function IconPicker({ value, onPick, disabled }: { value: string; onPick: (k: string) => void; disabled?: boolean }) {
  return (
    <div className="grid max-h-44 grid-cols-6 gap-1 overflow-auto rounded-xl border border-slate-200 bg-white p-1.5 sm:grid-cols-10" role="radiogroup" aria-label="Piktogramm">
      {Object.entries(PM_ICONS).map(([k, { I, label }]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} aria-label={label} title={label} disabled={disabled} onClick={() => onPick(k)}
          className={cx('flex h-10 items-center justify-center rounded-lg border transition disabled:cursor-not-allowed disabled:opacity-50', value === k ? 'border-brand-700 bg-brand-50 text-brand-900 ring-1 ring-brand-700' : 'border-transparent text-slate-700 hover:bg-slate-100')} data-testid={`pm-icon-${k}`}>
          <I size={22} aria-hidden />
        </button>
      ))}
    </div>
  );
}
function PmImageBtn({ p, locked }: { p: PkPruefmittel; locked: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={ref} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void actD.setPruefmittelImage(p.id, f); }} data-testid="pm-file" />
      <Btn small variant="soft" icon={<LuImage />} disabled={locked} onClick={() => ref.current?.click()}>{p.image ? 'Bild ersetzen' : 'Eigenes Bild'}</Btn>
      {p.image && <Btn small variant="secondary" disabled={locked} onClick={() => void actD.setPruefmittelImage(p.id, null)}>Bild entfernen</Btn>}
    </>
  );
}
export function PruefmittelDialog({ onClose, onCreated, startNew }: { onClose: () => void; onCreated?: (p: PkPruefmittel) => void; startNew?: boolean }) {
  const s = useStore((x) => x);
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('caliper');
  const [art, setArt] = useState<PkPruefmittel['art']>('mess');
  const [res, setRes] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [edit, setEdit] = useState<string | null>(null);
  const [showOff, setShowOff] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const list = (s.pruefmittel ?? []).filter((p) => showOff || p.active).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const resNum = res.trim() ? parseNum(res) : null;
  const add = async () => {
    const p = actD.addPruefmittel({ name, icon, art, resolutionMm: resNum });
    if (!p) return;
    if (file) await actD.setPruefmittelImage(p.id, file);
    setName(''); setRes(''); setFile(null);
    toast(`Prüfmittel „${p.name}“ angelegt.`, 'ok');
    onCreated?.(p);
  };
  const inp = 'w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm';
  return (
    <Dialog label="Prüfmittel verwalten" onClose={onClose} wide>
      <div className="w-full" data-testid="pm-dialog">
        <h2 className="pr-8 text-lg font-semibold text-slate-900">{startNew ? 'Neues Prüfmittel' : 'Prüfmittel verwalten'}</h2>
        <p className="mt-1 text-sm text-slate-600">Eigene Prüfmittel zusätzlich zu den eingebauten – mit Piktogramm aus der Auswahl oder eigenem Bild (z. B. Foto der Lehre). Sobald ein Prüfmittel auf einer freigegebenen Prüfkarte steht, bleiben Name und Bild eingefroren; dann ein neues anlegen und das alte deaktivieren.</p>
        <section className="mt-3 rounded-2xl bg-slate-50 p-3" aria-label="Neues Prüfmittel anlegen">
          <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <label><span className="mb-1 block text-xs font-semibold text-slate-700">Name <span className="text-red-600">*</span></span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Gewindelehrdorn M8" className={inp} data-testid="pm-name" autoFocus /></label>
            <label><span className="mb-1 block text-xs font-semibold text-slate-700">Verwendung</span><select value={art} onChange={(e) => setArt(e.target.value as PkPruefmittel['art'])} className={inp} data-testid="pm-art">{(Object.keys(ART_LBL) as PkPruefmittel['art'][]).map((k) => <option key={k} value={k}>{ART_LBL[k]}</option>)}</select></label>
            <label><span className="mb-1 block text-xs font-semibold text-slate-700">Ablesewert in mm (optional)</span><input value={res} onChange={(e) => setRes(e.target.value)} inputMode="decimal" placeholder="z. B. 0,01" className={cx(inp, res.trim() && resNum === null && 'border-red-500')} data-testid="pm-res" disabled={art === 'attr'} /></label>
          </div>
          <span className="mb-1 mt-3 block text-xs font-semibold text-slate-700">Piktogramm {file && <span className="font-normal text-slate-600">(wird durch das eigene Bild ersetzt)</span>}</span>
          <IconPicker value={icon} onPick={setIcon} />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input ref={fileRef} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ''; }} data-testid="pm-new-file" />
            <Btn small variant="soft" icon={<LuImage />} onClick={() => fileRef.current?.click()}>{file ? 'Anderes Bild' : 'Eigenes Bild statt Piktogramm'}</Btn>
            {file && <span className="text-xs text-slate-700">{file.name} <button type="button" className="ml-1 underline" onClick={() => setFile(null)}>entfernen</button></span>}
            <span className="flex-1" />
            <Btn icon={<LuPlus />} disabled={name.trim().length < 2 || (res.trim() !== '' && resNum === null)} onClick={() => void add()} data-testid="pm-add">{startNew ? 'Anlegen und wählen' : 'Anlegen'}</Btn>
          </div>
        </section>
        {list.length > 0 && <ul className="mt-3 max-h-[42vh] divide-y divide-slate-100 overflow-auto rounded-2xl border border-slate-200">
          {list.map((p) => { const u = mittelUsage(s, p.id); const locked = u.released; const open = edit === p.id; return (
            <li key={p.id} className={cx('px-3 py-2', !p.active && 'bg-slate-50 opacity-70')} data-testid="pm-row">
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-800"><MittelGlyph id={p.id} size={24} /></span>
                <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold text-slate-900">{p.name}</div><div className="text-[11px] text-slate-600">{ART_LBL[p.art]}{p.resolutionMm ? ` · Ablesewert ${String(p.resolutionMm).replace('.', ',')} mm` : ''} · {u.cards ? `${u.cards} Karte${u.cards > 1 ? 'n' : ''}` : 'unbenutzt'}{locked && ' · freigegeben, eingefroren'}</div></div>
                {!locked && <Btn small variant="secondary" icon={<LuPencil />} onClick={() => setEdit(open ? null : p.id)} aria-expanded={open}>Bearbeiten</Btn>}
                <Btn small variant="secondary" onClick={() => actD.updatePruefmittel(p.id, { active: !p.active })}>{p.active ? 'Deaktivieren' : 'Aktivieren'}</Btn>
              </div>
              {open && !locked && (
                <div className="mt-2 rounded-xl bg-slate-50 p-2.5" data-testid="pm-edit">
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
                    <label><span className="mb-1 block text-xs font-semibold text-slate-700">Name</span><input defaultValue={p.name} onBlur={(e) => { if (!actD.updatePruefmittel(p.id, { name: e.target.value })) e.target.value = p.name; }} className={inp} data-testid="pm-edit-name" /></label>
                    <label><span className="mb-1 block text-xs font-semibold text-slate-700">Verwendung</span><select value={p.art} onChange={(e) => actD.updatePruefmittel(p.id, { art: e.target.value as PkPruefmittel['art'] })} className={inp}>{(Object.keys(ART_LBL) as PkPruefmittel['art'][]).map((k) => <option key={k} value={k}>{ART_LBL[k]}</option>)}</select></label>
                    <label><span className="mb-1 block text-xs font-semibold text-slate-700">Ablesewert in mm</span><input defaultValue={p.resolutionMm ? String(p.resolutionMm).replace('.', ',') : ''} onBlur={(e) => { const v = e.target.value.trim(); const n = v ? parseNum(v) : null; if (v && n === null) { toast('Bitte eine Zahl eintragen.', 'warn'); return; } actD.updatePruefmittel(p.id, { resolutionMm: n && n > 0 ? n : null }); }} inputMode="decimal" className={inp} /></label>
                  </div>
                  <span className="mb-1 mt-2 block text-xs font-semibold text-slate-700">Piktogramm {p.image && <span className="font-normal text-slate-600">(eigenes Bild hat Vorrang)</span>}</span>
                  <IconPicker value={p.icon} onPick={(k) => actD.updatePruefmittel(p.id, { icon: k })} />
                  <div className="mt-2 flex flex-wrap gap-2"><PmImageBtn p={p} locked={locked} /></div>
                </div>
              )}
            </li>
          ); })}
        </ul>}
        {(s.pruefmittel ?? []).some((p) => !p.active) && <label className="mt-2 inline-flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" checked={showOff} onChange={(e) => setShowOff(e.target.checked)} className="h-4 w-4 accent-brand-700" /> Deaktivierte anzeigen</label>}
      </div>
    </Dialog>
  );
}
