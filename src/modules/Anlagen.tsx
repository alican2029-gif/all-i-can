// Asset- & Instandhaltungs-Manager. Zwei Werkzeuge auf gemeinsamem Register: „Anlagen“ (Maschinen, /anlagen – Instandhaltung)
// und „Prüfmittel“ (/pruefmittel – Prüfmittelüberwachung ISO 9001 7.1.5 / IATF 7.1.5.1.1). Gleiche Daten, Nummernkreise und QR-Etiketten.
// Mobile-first: Suche + QR-Scan oben, riesige Ampel auf der Detailseite, dicker roter „Defekt melden“-Knopf, 4 Reiter.
import { NfcRead, NfcWrite } from '../components/NfcTag';
import { routeFromTag, workplaceUrl } from '../lib/nfcLogic';
import { VideoClip, VideoPick } from '../components/Video';
import { actV, assetVideosOf } from '../lib/videoStore';
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  LuArchive, LuCalendarClock, LuCamera, LuCheck, LuChevronRight, LuCircleCheck, LuCircleX, LuClipboardCheck, LuCopy, LuDownload, LuExternalLink, LuFactory,
  LuFileText, LuFiles, LuGauge, LuHammer, LuHistory, LuInfo, LuLock, LuMail, LuMapPin, LuPencil, LuPhone, LuPlus, LuQrCode, LuScanLine, LuSearch,
  LuShoppingCart, LuSparkles, LuTriangleAlert, LuTruck, LuUpload, LuUser, LuVideo, LuWrench, LuX,
} from 'react-icons/lu';
import type { Asset, AssetAmpel, AssetContact, AssetDocKind, AssetEvent, AssetKind } from '../types';
import { act, useStore } from '../lib/store';
import { usePerm } from '../lib/perm';
import { go, Link } from '../lib/router';
import { toast } from '../lib/toast';
import { cx, fmtDate, fmtDateTime, todayISO } from '../lib/util';
import { personKey } from '../lib/tasks';
import { PersonList, PersonNote } from '../components/PersonField';
import { displayName } from '../lib/auth';
import {
  ASSET_KIND_LABEL, ASSET_KIND_SHORT, assetBase, CHECK_KINDS, DOC_KIND_LABEL, EVENT_KIND_LABEL, assetAmpel, assetBlockers, assetHints, assetMatches, checksOf, contactFilled,
  assetUrl, eventsOf, findAssetByCode, intervalText, mailHref, nextDueFrom, normBase, sortAssets, telHref, type AmpelInfo, type AssetHint,
} from '../lib/assetLogic';
import { actA, emptyDraft, openStored, type AssetDraft } from '../lib/assetStore';
import { PK_MITTEL_LABEL, mittelLabel, shopfloorGuides } from '../lib/pkLogic';
import { MittelGlyph, usePhotoUrl } from './Pruefkarte';
import { QrSvg } from './AnlagenEtiketten';
import { ToolFrame } from '../components/ToolFrame';
import { Redirect } from '../components/Redirect';
import { Btn, Card, Collapsible, Dialog, Empty, Notice } from '../components/ui';
import { AssetKiCard, KiGapOverview, KiGapReport } from './AnlagenKi';
import { AssetChatButton } from './AnlagenChat';

const STEPS_BY: Record<AssetKind, [string, string, string]> = {
  maschine: [
    'Alle Maschinen und Anlagen an einem Ort (Instandhaltung): Läuft sie, wann ist die nächste Wartung fällig, wen rufe ich bei einem Defekt an?',
    'Werker: QR-Code an der Maschine scannen oder Nummer suchen – bei einem Problem „Defekt melden“. Instandhaltung: Wartung mit Protokoll eintragen, Reparatur bestätigen, Dokumente hochladen.',
    'Ein Defekt sperrt sofort (Rot) und steht in der Historie. Eine Wartung i.O. berechnet die nächste Fälligkeit aus dem Intervall und schaltet auf Grün. Fällige Wartungen und Sperren landen beim Ansprechpartner in „Meine Aufgaben“. Alles im Audit-Trail.',
  ],
  pruefmittel: [
    'Prüfmittelüberwachung (ISO 9001 7.1.5, IATF 16949 7.1.5.1.1): Ist das Prüfmittel kalibriert und freigegeben, wann ist die nächste Kalibrierung fällig?',
    'Werker: QR-Code am Prüfmittel scannen oder Nummer suchen – bei Zweifel „Defekt melden“. QS/Messraum: Kalibrierung mit Protokoll und Zertifikat eintragen, Prüfmittel-Typ für die Prüfkarten zuordnen.',
    'Ein Defekt sperrt sofort (Rot); nach einer Reparatur bleibt das Prüfmittel gesperrt, bis eine Kalibrierung i.O. eingetragen ist. Abgelaufene Kalibrierung sperrt automatisch, wenn eingestellt. Fälliges landet in „Meine Aufgaben“. Alles im Audit-Trail.',
  ],
};
const TITLE: Record<AssetKind, string> = { maschine: 'Anlagen', pruefmittel: 'Prüfmittel' };
const ALL_LABEL: Record<AssetKind, string> = { maschine: 'Alle Anlagen', pruefmittel: 'Alle Prüfmittel' };
const AMPEL_STATUS = { rot: 'offen', gelb: 'in_pruefung', gruen: 'freigegeben' } as const;
const TONE: Record<AssetAmpel, { band: string; dot: string; chip: string; text: string }> = {
  gruen: { band: 'bg-emerald-600 text-white', dot: 'bg-emerald-500', chip: 'bg-emerald-50 text-emerald-800 ring-emerald-200', text: 'text-emerald-800' },
  gelb: { band: 'bg-amber-400 text-slate-950', dot: 'bg-amber-400', chip: 'bg-amber-50 text-amber-900 ring-amber-200', text: 'text-amber-900' },
  rot: { band: 'bg-red-600 text-white', dot: 'bg-red-600', chip: 'bg-red-50 text-red-800 ring-red-200', text: 'text-red-700' },
};
const AMPEL_ICON: Record<AssetAmpel, ReactNode> = { gruen: <LuCircleCheck aria-hidden />, gelb: <LuCalendarClock aria-hidden />, rot: <LuLock aria-hidden /> };
const KIND_ICON: Record<AssetKind, ReactNode> = { maschine: <LuFactory aria-hidden />, pruefmittel: <LuGauge aria-hidden /> };
const TABS = [
  { k: 'stammdaten', t: 'Stammdaten & Kontakte', short: 'Stammdaten', icon: <LuInfo aria-hidden /> },
  { k: 'pruefungen', t: 'Prüfungen', short: 'Prüfungen', icon: <LuClipboardCheck aria-hidden /> },
  { k: 'historie', t: 'Historie', short: 'Historie', icon: <LuHistory aria-hidden /> },
  { k: 'dokumente', t: 'Dokumente', short: 'Dokumente', icon: <LuFiles aria-hidden /> },
] as const;
type TabKey = (typeof TABS)[number]['k'];
const inp = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base sm:text-sm';
const lbl = 'mb-1 block text-xs font-semibold text-slate-700';
/** Link für QR-Code/Etikett: gespeicherte Adresse für Handys, sonst die aktuelle Adresse */
const useAssetLink = (nr: string) => { const b = useStore((s) => s.settings.labelBaseUrl); return assetUrl(b || normBase(`${location.origin}${location.pathname}`) || '', nr); };

// =====================================================================================================
// Seite + Routing: /anlagen · /anlagen/neu · /anlagen/:id|:nr[/tab] · /anlagen/:id/bearbeiten
// =====================================================================================================
export function AnlagenPage({ kind = 'maschine', param, sub }: { kind?: AssetKind; param?: string; sub?: string }) {
  const assets = useStore((s) => s.assets ?? []);
  if (!param) return <AssetListe kind={kind} />;
  if (param === 'neu') return <AssetFormPage kind={kind} />;
  const a = findAssetByCode(assets, param);
  if (!a) return <ToolFrame title={TITLE[kind]} icon={KIND_ICON[kind]} steps={STEPS_BY[kind]} back={{ to: assetBase(kind), label: ALL_LABEL[kind] }}><Empty>„{param}“ wurde nicht gefunden. Nummer prüfen oder in der Liste suchen.</Empty></ToolFrame>;
  // Gedruckte QR-Etiketten zeigen auf /anlagen/<nr> – Prüfmittel öffnen sich im eigenen Werkzeug
  if (a.kind !== kind) return <Redirect to={`${assetBase(a.kind)}/${param}${sub ? `/${sub}` : ''}`} />;
  if (sub === 'bearbeiten') return <AssetFormPage kind={a.kind} asset={a} />;
  return <AssetDetails a={a} tab={(TABS.some((t) => t.k === sub) ? sub : 'stammdaten') as TabKey} />;
}

// =====================================================================================================
// StatusAmpel – klein (Liste) oder riesig (Kopf der Detailseite)
// =====================================================================================================
export function StatusAmpel({ info, big }: { info: AmpelInfo; big?: boolean }) {
  const t = TONE[info.ampel];
  if (!big) return <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ring-1', t.chip)} data-ampel={info.ampel}><i className={cx('h-2.5 w-2.5 rounded-full', t.dot)} aria-hidden />{info.label}</span>;
  return (
    <div className={cx('flex items-center gap-4 rounded-3xl px-5 py-5 shadow-card sm:px-7 sm:py-6', t.band)} role="status" aria-live="polite" data-testid="asset-ampel" data-ampel={info.ampel}>
      <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-white/20 text-4xl sm:h-20 sm:w-20 sm:text-5xl">{AMPEL_ICON[info.ampel]}</span>
      <div className="min-w-0">
        <div className="text-4xl font-black uppercase leading-none tracking-tight sm:text-6xl">{info.ampel === 'gruen' ? 'Grün' : info.ampel === 'gelb' ? 'Gelb' : 'Rot'}</div>
        <div className="mt-1.5 text-lg font-bold leading-tight sm:text-2xl">{info.label}</div>
        <div className="mt-0.5 text-sm font-medium opacity-95 sm:text-base">{info.reason}</div>
      </div>
    </div>
  );
}

// =====================================================================================================
// AssetListe – Suche, QR-Scan, Filter, Ampel je Zeile
// =====================================================================================================
const filterKey = (k: AssetKind) => (k === 'pruefmittel' ? 'allican.pruefmittel.filter' : 'allican.anlagen.filter');
function readFilter(k: AssetKind): { amp: AssetAmpel | ''; old: boolean } {
  try { const x = JSON.parse(localStorage.getItem(filterKey(k)) || '{}'); return { amp: x.amp ?? '', old: !!x.old }; } catch { return { amp: '', old: false }; }
}
export function AssetListe({ kind }: { kind: AssetKind }) {
  const all = useStore((s) => s.assets ?? []);
  const perm = usePerm();
  const [q, setQ] = useState('');
  const [f, setF] = useState(() => readFilter(kind));
  const [scan, setScan] = useState(false);
  useEffect(() => { try { localStorage.setItem(filterKey(kind), JSON.stringify(f)); } catch { /* egal */ } }, [f, kind]);
  const today = todayISO();
  const base = all.filter((a) => (f.old ? !a.active : a.active) && a.kind === kind);
  const count = (k: AssetAmpel) => base.filter((a) => assetAmpel(a, today).ampel === k).length;
  const list = sortAssets(base.filter((a) => (!f.amp || assetAmpel(a, today).ampel === f.amp) && assetMatches(a, q)), today);
  const exact = q.trim() ? findAssetByCode(all, q) : undefined;
  const submit = () => { const hit = findAssetByCode(all, q); if (hit) go(`${assetBase(hit.kind)}/${hit.id}`); else if (list.length === 1) go(`${assetBase(list[0].kind)}/${list[0].id}`); };
  const chip = (on: boolean) => cx('rounded-full px-3 py-1.5 text-sm font-semibold ring-1 transition', on ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50');
  return (
    <ToolFrame title={TITLE[kind]} icon={kind === 'pruefmittel' ? <LuGauge /> : <LuWrench />} subtitle={kind === 'pruefmittel' ? 'Prüfmittel: Kalibrierstatus, Fristen, Zertifikate, Sperren' : 'Maschinen und Anlagen: Status, Wartungsfristen, Defekte, Kontakte'} steps={STEPS_BY[kind]} onExport={() => window.print()}
      status={count('rot') ? 'offen' : count('gelb') ? 'in_pruefung' : 'freigegeben'} statusLabel={count('rot') ? `${count('rot')} gesperrt` : count('gelb') ? `${count('gelb')} fällig` : 'alles freigegeben'}
      headerExtra={perm.editDok && <><Btn variant="secondary" icon={<LuQrCode />} onClick={() => go(`${assetBase(kind)}/etiketten`)} data-testid="asset-labels">QR-Etiketten</Btn><Btn icon={<LuPlus />} onClick={() => go(`${assetBase(kind)}/neu`)} data-testid="asset-new">Neu anlegen</Btn></>}>
      <Card>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); submit(); }} role="search">
          <label className="relative flex-1">
            <span className="sr-only">Suchen: Nummer, Bezeichnung, Seriennummer, Standort</span>
            <LuSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xl text-slate-500" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nummer, Name, Seriennr., Standort …" className="w-full rounded-2xl border border-slate-300 bg-white py-3.5 pl-11 pr-3 text-lg" data-testid="asset-search" enterKeyHint="search" autoComplete="off" />
          </label>
          <button type="button" onClick={() => setScan(true)} className="flex shrink-0 items-center gap-2 rounded-2xl bg-slate-900 px-4 text-base font-bold text-white hover:bg-slate-800" data-testid="asset-scan"><LuQrCode className="text-2xl" aria-hidden /><span className="hidden sm:inline">QR scannen</span></button>
        </form>
        {exact && <p className="mt-2 text-sm"><Link to={`${assetBase(exact.kind)}/${exact.id}`} className="font-semibold text-brand-700 underline">{exact.nr} · {exact.name} öffnen</Link> <span className="text-slate-600">(Enter)</span></p>}
        <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Filter">
          {(['rot', 'gelb', 'gruen'] as AssetAmpel[]).map((k) => (
            <button key={k} type="button" className={cx(chip(f.amp === k), 'inline-flex items-center gap-1.5')} onClick={() => setF({ ...f, amp: f.amp === k ? '' : k })} aria-pressed={f.amp === k} data-testid={`asset-f-${k}`}>
              <i className={cx('h-2.5 w-2.5 rounded-full', TONE[k].dot)} aria-hidden />{k === 'rot' ? 'Gesperrt' : k === 'gelb' ? 'Fällig' : 'Frei'} <b>{count(k)}</b>
            </button>
          ))}
          <label className="ml-auto inline-flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" checked={f.old} onChange={(e) => setF({ ...f, old: e.target.checked })} className="h-4 w-4 accent-brand-700" /> Ausgeschiedene</label>
        </div>
      </Card>
      {list.length === 0 ? <Empty>{all.some((a) => a.kind === kind) ? 'Nichts gefunden.' : kind === 'pruefmittel' ? 'Noch keine Prüfmittel angelegt.' : 'Noch keine Anlagen angelegt.'}</Empty> : (
        <ul className="space-y-2" data-testid="asset-list">
          {list.map((a) => <AssetRow key={a.id} a={a} today={today} />)}
        </ul>
      )}
      {kind === 'maschine' && <KiGapOverview />}
      {scan && <QrScanDialog onClose={() => setScan(false)} onCode={(c) => { const route = routeFromTag(c); if (route?.startsWith('/karten/')) { setScan(false); go(route); return; } const hit = findAssetByCode(all, c); if (hit) { setScan(false); go(`${assetBase(hit.kind)}/${hit.id}`); } else { toast(`Kein Asset zu „${c}“ gefunden.`, 'warn'); } }} />}
    </ToolFrame>
  );
}
function AssetRow({ a, today }: { a: Asset; today: string }) {
  const info = assetAmpel(a, today);
  const url = usePhotoUrl(a.photo);
  return (
    <li className={cx('relative flex items-center gap-3 rounded-2xl border border-l-[6px] bg-white p-3 shadow-sm transition hover:shadow-md', info.ampel === 'rot' ? 'border-l-red-600' : info.ampel === 'gelb' ? 'border-l-amber-400' : 'border-l-emerald-500', 'border-slate-200')} data-testid="asset-row" data-ampel={info.ampel}>
      <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-100 text-2xl text-slate-700">{url ? <img src={url} alt="" className="h-full w-full object-cover" /> : a.kind === 'pruefmittel' && a.mittelId ? <MittelGlyph id={a.mittelId} size={28} /> : KIND_ICON[a.kind]}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 text-xs font-semibold text-slate-600"><span className="font-mono">{a.nr}</span><span>· {ASSET_KIND_SHORT[a.kind]}</span></div>
        <Link to={`${assetBase(a.kind)}/${a.id}`} className="block truncate text-base font-bold text-slate-900 after:absolute after:inset-0 after:content-['']">{a.name}</Link>
        <div className="truncate text-xs text-slate-600"><LuMapPin className="mr-0.5 inline" aria-hidden />{a.location || '–'}</div>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1 text-right">
        <StatusAmpel info={info} />
        <span className={cx('max-w-[11rem] text-[11px] leading-tight', TONE[info.ampel].text)}>{info.reason}</span>
      </div>
      <LuChevronRight className="shrink-0 text-slate-400" aria-hidden />
    </li>
  );
}

// =====================================================================================================
// AssetDetails – riesige Ampel, Defekt melden, 4 Reiter
// =====================================================================================================
export function AssetDetails({ a, tab }: { a: Asset; tab: TabKey }) {
  const perm = usePerm();
  const info = assetAmpel(a);
  const [defect, setDefect] = useState(false);
  const [retire, setRetire] = useState(false);
  const canReport = perm.role !== 'leser' && a.active;
  const setTab = (k: TabKey) => go(`${assetBase(a.kind)}/${a.id}${k === 'stammdaten' ? '' : `/${k}`}`);
  return (
    <ToolFrame title={a.name} icon={KIND_ICON[a.kind]} subtitle={<><span className="font-mono">{a.nr}</span> · {ASSET_KIND_LABEL[a.kind]}{a.serial ? ` · SN ${a.serial}` : ''}</>} steps={STEPS_BY[a.kind]}
      status={AMPEL_STATUS[info.ampel]} statusLabel={info.label} onExport={() => window.print()} back={{ to: assetBase(a.kind), label: ALL_LABEL[a.kind] }}
      headerExtra={perm.editDok && a.active && <Btn variant="secondary" icon={<LuPencil />} onClick={() => go(`${assetBase(a.kind)}/${a.id}/bearbeiten`)} data-testid="asset-edit">Bearbeiten</Btn>}
      ai={<AssetAiCard a={a} />} audit={{ type: 'asset', id: a.id }}>
      <StatusAmpel info={info} big />
      {canReport && !a.locked && (
        <button type="button" onClick={() => setDefect(true)} className="no-print flex w-full items-center justify-center gap-3 rounded-3xl bg-red-600 px-6 py-5 text-2xl font-black uppercase tracking-wide text-white shadow-lg ring-4 ring-red-200 transition hover:bg-red-700 focus-visible:ring-red-400 active:scale-[0.99] sm:text-3xl" data-testid="asset-defect">
          <LuTriangleAlert className="text-3xl sm:text-4xl" aria-hidden /> Defekt melden
        </button>
      )}
      {canReport && a.kind === 'maschine' && <AssetChatButton a={a} />}
      {a.locked && <LockedBox a={a} />}
      {!a.active && <Notice kind="warn">Ausgeschieden am {fmtDate(a.retiredAt)} – nur noch zur Nachverfolgung sichtbar.</Notice>}

      <div className="no-print grid grid-cols-4 gap-1 rounded-2xl bg-slate-100 p-1" role="tablist" aria-label="Bereiche">
        {TABS.map((t) => (
          <button key={t.k} type="button" role="tab" aria-selected={tab === t.k} onClick={() => setTab(t.k)} data-testid={`asset-tab-${t.k}`}
            className={cx('flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-2 text-[11px] font-bold leading-tight transition sm:flex-row sm:gap-1.5 sm:px-3 sm:py-2.5 sm:text-sm', tab === t.k ? 'bg-white text-brand-800 shadow' : 'text-slate-700 hover:bg-white/60')}>
            <span className="text-lg sm:text-base">{t.icon}</span><span className="max-w-full truncate sm:hidden">{t.short}</span><span className="hidden truncate sm:inline">{t.t}</span>
          </button>
        ))}
      </div>
      <div role="tabpanel" aria-label={TABS.find((t) => t.k === tab)?.t}>
        {tab === 'stammdaten' && <TabStammdaten a={a} onRetire={() => setRetire(true)} />}
        {tab === 'pruefungen' && <TabPruefungen a={a} />}
        {tab === 'historie' && <TabHistorie a={a} />}
        {tab === 'dokumente' && <TabDokumente a={a} />}
      </div>
      {defect && <DefectDialog a={a} onClose={() => setDefect(false)} />}
      {retire && <RetireDialog a={a} onClose={() => setRetire(false)} />}
    </ToolFrame>
  );
}

function LockedBox({ a }: { a: Asset }) {
  const perm = usePerm();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const isDefect = !a.needsCheck;
  return (
    <div className="rounded-2xl border-2 border-red-300 bg-red-50 p-4" data-testid="asset-locked">
      <div className="flex items-start gap-2 text-red-900"><LuLock className="mt-0.5 shrink-0 text-xl" aria-hidden /><div><b>{a.lockReason}</b><div className="text-sm">Gesperrt seit {a.lockedAt ? fmtDateTime(a.lockedAt) : '–'}{a.lockedBy ? ` · ${a.lockedBy}` : ''}. Nicht verwenden.</div></div></div>
      {perm.editDok && isDefect && !open && <Btn className="mt-3" variant="success" icon={<LuHammer />} onClick={() => setOpen(true)} data-testid="asset-repair">Reparatur abgeschlossen</Btn>}
      {perm.editDok && isDefect && open && (
        <div className="mt-3 space-y-2">
          <label className="block"><span className={lbl}>Was wurde gemacht? <span className="text-red-600">*</span></span><textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} className={inp} placeholder="z. B. Schutzhaube neu eingestellt, Funktionstest i.O." data-testid="asset-repair-text" /></label>
          {a.kind === 'pruefmittel' && <p className="text-xs text-slate-700">Prüfmittel bleibt nach der Reparatur gesperrt, bis eine Prüfung (Kalibrierung) i.O. eingetragen ist.</p>}
          <div className="flex gap-2"><Btn variant="success" icon={<LuCheck />} disabled={text.trim().length < 10} onClick={() => { if (actA.repaired(a.id, text)) { setOpen(false); setText(''); toast(a.kind === 'pruefmittel' ? 'Reparatur gespeichert – jetzt Prüfung eintragen.' : 'Reparatur gespeichert – freigegeben.', 'ok'); } }} data-testid="asset-repair-save">Speichern</Btn><Btn variant="secondary" onClick={() => setOpen(false)}>Abbrechen</Btn></div>
        </div>
      )}
      {a.needsCheck && <p className="mt-2 text-sm text-red-900">Freigabe erst mit einer Prüfung i.O. im Reiter <Link to={`${assetBase(a.kind)}/${a.id}/pruefungen`} className="font-semibold underline">Prüfungen</Link>.</p>}
    </div>
  );
}

// ---------- Reiter 1: Stammdaten & Kontakte ----------
function TabStammdaten({ a, onRetire }: { a: Asset; onRetire: () => void }) {
  const perm = usePerm();
  const s = useStore((x) => x);
  const url = usePhotoUrl(a.photo);
  const ref = useRef<HTMLInputElement>(null);
  const wp = (s.workplaces ?? []).find((w) => w.id === a.workplaceId);
  // AP 5d: gültige Bildanleitungen dieses Arbeitsplatzes (über die Arbeitsplatz-ID, sonst den Namen)
  const guides = wp ? shopfloorGuides(s).filter(({ g }) => g.workplaceId === wp.id || g.machine.trim().toLowerCase() === wp.name.trim().toLowerCase()) : [];
  // Telefon/E-Mail des internen Ansprechpartners kommen aus der Benutzerverwaltung (Name vor der Klammer)
  const ownerUser = (s.users ?? []).find((u) => u.active && personKey(displayName(u)) === personKey(a.owner));
  const link = useAssetLink(a.nr);
  const rows: [string, ReactNode][] = [
    ['Inventar-Nr.', <span className="font-mono">{a.nr}</span>], ['Art', ASSET_KIND_LABEL[a.kind]], ['Seriennummer', a.serial || '–'], ['Standort', a.location || '–'],
    ...(a.kind === 'maschine' ? [['Arbeitsplatz', wp ? <span className="inline-flex flex-wrap items-center gap-2">{wp.team} · {wp.name}<Link to={`/karten/${encodeURIComponent(wp.name)}`} className="text-xs font-semibold text-brand-700 underline">Werker-Ansicht</Link></span> : '–'] as [string, ReactNode]] : []),
    ...(a.kind === 'maschine' && guides.length ? [['Bildanleitungen', <span className="flex flex-wrap gap-1.5" data-testid="asset-guides">{guides.map(({ d }) => <Link key={d.id} to={`/karten/${encodeURIComponent(wp!.name)}/anleitung/${d.id}`} className="rounded-full border border-brand-200 bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-800">{d.nr} · {d.title}</Link>)}</span>] as [string, ReactNode]] : []),
    ...(a.kind === 'pruefmittel' ? [['Prüfmittel-Typ', a.mittelId ? <span className="inline-flex items-center gap-1.5"><MittelGlyph id={a.mittelId} size={18} />{mittelLabel(s, a.mittelId)}</span> : '–'] as [string, ReactNode]] : []),
    ['Prüfung', `${a.checkKind || '–'} · ${intervalText(a.intervalMonths)}`], ['Sperre bei Ablauf', a.blockOnExpiry ? 'ja – abgelaufen = gesperrt' : 'nein – abgelaufen = gelb'],
    ...(a.note ? [['Bemerkung', a.note] as [string, ReactNode]] : []),
  ];
  return (
    <div className="space-y-4">
      <Card>
        <div className="grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
          <div>
            <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-2xl bg-slate-100 text-5xl text-slate-500">{url ? <img src={url} alt={`Foto ${a.name}`} className="h-full w-full object-cover" /> : KIND_ICON[a.kind]}</div>
            {perm.editDok && a.active && <>
              <input ref={ref} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void actA.setPhoto(a.id, f); }} data-testid="asset-photo-file" />
              <Btn small variant="soft" className="mt-2 w-full" icon={<LuCamera />} onClick={() => ref.current?.click()}>{a.photo ? 'Foto ersetzen' : 'Foto aufnehmen'}</Btn>
            </>}
          </div>
          <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            {rows.map(([k, v]) => <Fragment key={k}><dt className="font-semibold text-slate-600">{k}</dt><dd className="text-slate-900">{v}</dd></Fragment>)}
          </dl>
        </div>
      </Card>
      <div className="grid gap-3 md:grid-cols-3">
        <ContactCard title="Ansprechpartner intern" icon={<LuUser />} c={{ name: a.owner, company: 'intern', phone: ownerUser?.phone ?? '', email: ownerUser?.email ?? '' }} subject={`${a.nr} ${a.name}`} />
        <ContactCard title="Reparatur / Service extern" icon={<LuTruck />} c={a.service} subject={`Service-Anfrage ${a.nr} ${a.name}${a.serial ? ` (SN ${a.serial})` : ''}`} highlight={a.locked} />
        <ContactCard title="Neubeschaffung" icon={<LuShoppingCart />} c={a.procurement} subject={`Ersatzbeschaffung ${a.nr} ${a.name}`} />
      </div>
      <Card title="QR-Code & NFC-Tag am Gerät" icon={<LuQrCode />}>
        <div className="flex flex-wrap items-start gap-4">
          <QrSvg text={link} className="h-28 w-28 shrink-0 rounded-lg border border-slate-200" />
          <div className="min-w-0 flex-1">
            <p className="text-sm text-slate-700">Das Etikett am Gerät enthält diesen Link. Die Kamera-App am Handy öffnet damit direkt diese Seite; „QR scannen“ in der App findet das Gerät auch über die Nummer <b className="font-mono">{a.nr}</b>.</p>
            <div className="mt-2 flex flex-wrap items-center gap-2"><code className="max-w-full truncate rounded-lg bg-slate-100 px-2 py-1 text-xs" data-testid="asset-link">{link}</code><Btn small variant="secondary" icon={<LuCopy />} onClick={() => { void navigator.clipboard?.writeText(link).then(() => toast('Link kopiert.', 'ok')).catch(() => toast('Kopieren nicht möglich – Link bitte markieren.', 'warn')); }}>Link kopieren</Btn></div>
            {perm.editDok && a.active && <Btn className="mt-2" small icon={<LuQrCode />} onClick={() => go(`${assetBase(a.kind)}/etiketten/${a.id}`)} data-testid="asset-label-one">Etikett drucken</Btn>}
            {perm.editDok && a.active && <NfcWrite url={link} label="NFC-Tag am Gerät" />}
            {perm.editDok && a.active && wp && <NfcWrite url={workplaceUrl(link.slice(0, link.indexOf('#')), wp.name)} label={`NFC-Tag für die Prüfkarten an „${wp.name}“`} />}
          </div>
        </div>
      </Card>
      {perm.editDok && a.active && <div className="no-print flex justify-end"><Btn small variant="secondary" icon={<LuArchive />} onClick={onRetire} data-testid="asset-retire">Ausscheiden</Btn></div>}
    </div>
  );
}
function ContactCard({ title, icon, c, subject, highlight }: { title: string; icon: ReactNode; c: AssetContact; subject: string; highlight?: boolean }) {
  const tel = telHref(c.phone);
  const mail = mailHref(c.email, subject);
  return (
    <section className={cx('rounded-2xl border bg-white p-4 shadow-sm', highlight ? 'border-red-300 ring-2 ring-red-100' : 'border-slate-200')} aria-label={title} data-testid="asset-contact">
      <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900"><span className="text-brand-700">{icon}</span>{title}</h3>
      {!contactFilled(c) ? <p className="mt-2 text-sm text-slate-600">Nicht hinterlegt.</p> : <>
        {c.company && c.company !== 'intern' && <div className="mt-2 text-sm font-semibold text-slate-900">{c.company}</div>}
        {c.name && <div className="text-sm text-slate-700">{c.name}</div>}
        <div className="mt-3 flex flex-col gap-2">
          {tel && <a href={tel} className="flex items-center gap-2 rounded-xl bg-brand-700 px-3 py-2.5 text-sm font-bold text-white hover:bg-brand-800"><LuPhone aria-hidden /> {c.phone}</a>}
          {mail && <a href={mail} className="flex items-center gap-2 rounded-xl border border-brand-700 px-3 py-2.5 text-sm font-bold text-brand-800 hover:bg-brand-50"><LuMail aria-hidden /> <span className="truncate">{c.email}</span></a>}
          {!tel && !mail && <p className="text-xs text-slate-600">Keine Telefonnummer oder E-Mail hinterlegt.</p>}
        </div>
      </>}
    </section>
  );
}

// ---------- Reiter 2: Prüfungen ----------
function TabPruefungen({ a }: { a: Asset }) {
  const perm = usePerm();
  const checks = useStore((s) => checksOf(s, a.id));
  const info = assetAmpel(a);
  const [open, setOpen] = useState(a.needsCheck || (info.days !== null && info.days < 0));
  const big = a.nextDue ? fmtDate(a.nextDue) : '–';
  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-wide text-slate-600">Nächste {a.checkKind || 'Prüfung'} fällig</div>
            <div className={cx('text-4xl font-black tracking-tight sm:text-5xl', TONE[info.ampel === 'gruen' ? 'gruen' : info.ampel].text)} data-testid="asset-nextdue">{big}</div>
            <div className="mt-1 text-sm text-slate-700">{info.days === null ? 'Keine wiederkehrende Prüfung' : info.days < 0 ? `seit ${-info.days} Tagen überfällig` : info.days === 0 ? 'heute' : `in ${info.days} Tagen`} · {intervalText(a.intervalMonths)} · zuletzt {fmtDate(a.lastCheck)}</div>
          </div>
          {perm.editDok && a.active && !open && <Btn icon={<LuClipboardCheck />} onClick={() => setOpen(true)} data-testid="asset-check-open" className="!py-3 !text-base">Prüfung eintragen</Btn>}
        </div>
        {open && perm.editDok && <CheckForm a={a} onDone={() => setOpen(false)} />}
        {!perm.editDok && <p className="mt-3 text-xs text-slate-600">Prüfungen tragen Technik bzw. QS ein (Rechte-Stufe „Bearbeiten“).</p>}
      </Card>
      <Card title={`Bisherige Prüfungen (${checks.length})`} icon={<LuHistory />}>
        {checks.length === 0 ? <p className="text-sm text-slate-600">Noch keine Prüfung eingetragen.</p> : (
          <ul className="divide-y divide-slate-100" data-testid="asset-checks">
            {checks.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <span className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-lg', e.result === 'nio' ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700')}>{e.result === 'nio' ? <LuCircleX aria-hidden /> : <LuCircleCheck aria-hidden />}</span>
                <div className="min-w-0 flex-1"><div className="text-sm font-semibold text-slate-900">{fmtDate(e.checkDate)} · {e.result === 'nio' ? 'n.i.O.' : 'i.O.'}{e.nextDue && e.result === 'io' ? <span className="font-normal text-slate-600"> · nächste {fmtDate(e.nextDue)}</span> : null}</div><div className="truncate text-xs text-slate-600">{e.text} · {e.by}</div></div>
                {e.file ? <FileBtns f={e.file} /> : <span className="text-xs text-slate-500">kein Protokoll in der App</span>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
function CheckForm({ a, onDone }: { a: Asset; onDone: () => void }) {
  const [date, setDate] = useState(todayISO());
  const [result, setResult] = useState<'io' | 'nio'>('io');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const next = result === 'io' ? nextDueFrom(date, a.intervalMonths) : null;
  const missing = [!file && 'Prüfprotokoll', result === 'nio' && note.trim().length < 5 && 'Befund'].filter(Boolean) as string[];
  const save = async () => { setBusy(true); const ok = await actA.recordCheck(a.id, { date, result, note, file }); setBusy(false); if (ok) { toast(result === 'io' ? `Prüfung i.O. gespeichert${next ? ` – nächste Fälligkeit ${fmtDate(next)}` : ''}.` : 'Prüfung n.i.O. gespeichert – gesperrt.', result === 'io' ? 'ok' : 'warn'); onDone(); } };
  return (
    <div className="mt-4 space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-3" data-testid="asset-check-form">
      <div className="grid gap-3 sm:grid-cols-2">
        <label><span className={lbl}>Prüfdatum <span className="text-red-600">*</span></span><input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} className={inp} data-testid="asset-check-date" /></label>
        <div><span className={lbl}>Ergebnis <span className="text-red-600">*</span></span>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Ergebnis">
            <button type="button" role="radio" aria-checked={result === 'io'} onClick={() => setResult('io')} className={cx('flex items-center justify-center gap-2 rounded-xl border-2 py-2.5 text-base font-black', result === 'io' ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-300 bg-white text-slate-800')} data-testid="asset-check-io"><LuCircleCheck aria-hidden /> i.O.</button>
            <button type="button" role="radio" aria-checked={result === 'nio'} onClick={() => setResult('nio')} className={cx('flex items-center justify-center gap-2 rounded-xl border-2 py-2.5 text-base font-black', result === 'nio' ? 'border-red-600 bg-red-600 text-white' : 'border-slate-300 bg-white text-slate-800')} data-testid="asset-check-nio"><LuCircleX aria-hidden /> n.i.O.</button>
          </div>
        </div>
      </div>
      <label className="block"><span className={lbl}>{result === 'nio' ? <>Befund <span className="text-red-600">*</span></> : 'Bemerkung (optional)'}</span><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className={inp} placeholder={result === 'nio' ? 'Was ist außerhalb der Toleranz bzw. nicht in Ordnung?' : 'z. B. Prüfer, Kalibrierschein-Nr.'} data-testid="asset-check-note" /></label>
      <div>
        <span className={lbl}>Prüfprotokoll / Kalibrierschein <span className="text-red-600">*</span></span>
        <input ref={ref} type="file" accept="application/pdf,image/*,.doc,.docx,.xls,.xlsx" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ''; }} data-testid="asset-check-file" />
        <button type="button" onClick={() => ref.current?.click()} className={cx('flex w-full items-center gap-3 rounded-xl border-2 border-dashed px-4 py-4 text-left', file ? 'border-emerald-400 bg-emerald-50' : 'border-slate-300 bg-white hover:bg-slate-50')}>
          <LuUpload className="text-2xl text-slate-600" aria-hidden /><span className="min-w-0 flex-1 text-sm">{file ? <><b className="block truncate">{file.name}</b><span className="text-slate-600">{Math.max(1, Math.round(file.size / 1024))} KB · anderes wählen</span></> : <><b>Datei wählen oder Foto aufnehmen</b><span className="block text-slate-600">PDF, Bild, Word oder Excel bis 15 MB</span></>}</span>
        </button>
      </div>
      <p className="text-sm text-slate-700" data-testid="asset-check-preview">{result === 'io' ? (next ? <>Danach: Status <b className="text-emerald-700">Grün</b>{a.locked && !a.needsCheck ? ' (erst nach Reparatur des Defekts)' : ''} · nächste {a.checkKind || 'Prüfung'} am <b>{fmtDate(next)}</b> ({intervalText(a.intervalMonths)}).</> : 'Kein Intervall hinterlegt – es wird keine neue Fälligkeit berechnet.') : <>Danach: Status <b className="text-red-700">Rot (gesperrt)</b>, bis eine Prüfung i.O. eingetragen ist.</>}</p>
      {missing.length > 0 && <p className="text-xs font-semibold text-amber-900">Noch offen: {missing.join(', ')}</p>}
      <div className="flex flex-wrap gap-2"><Btn variant={result === 'io' ? 'success' : 'danger'} icon={<LuCheck />} disabled={missing.length > 0 || busy} onClick={() => void save()} data-testid="asset-check-save">Prüfung speichern</Btn><Btn variant="secondary" onClick={onDone}>Abbrechen</Btn></div>
    </div>
  );
}

// ---------- Reiter 3: Historie ----------
const EV_TONE: Record<AssetEvent['kind'], string> = { anlage: 'bg-slate-200 text-slate-700', defekt: 'bg-red-600 text-white', reparatur: 'bg-sky-600 text-white', pruefung: 'bg-emerald-600 text-white', freigabe: 'bg-emerald-600 text-white', aenderung: 'bg-slate-200 text-slate-700', dokument: 'bg-teal-100 text-teal-800', ausgeschieden: 'bg-slate-700 text-white' };
const EV_ICON: Record<AssetEvent['kind'], ReactNode> = { anlage: <LuPlus />, defekt: <LuTriangleAlert />, reparatur: <LuHammer />, pruefung: <LuClipboardCheck />, freigabe: <LuCircleCheck />, aenderung: <LuPencil />, dokument: <LuFileText />, ausgeschieden: <LuArchive /> };
function TabHistorie({ a }: { a: Asset }) {
  const events = useStore((s) => eventsOf(s, a.id));
  const [only, setOnly] = useState<'' | 'stoerung'>('');
  const list = only ? events.filter((e) => e.kind === 'defekt' || e.kind === 'reparatur') : events;
  return (
    <Card title="Historie" icon={<LuHistory />} right={<label className="inline-flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" checked={!!only} onChange={(e) => setOnly(e.target.checked ? 'stoerung' : '')} className="h-4 w-4 accent-brand-700" /> nur Defekte & Reparaturen</label>}>
      <ol className="relative space-y-4 border-l-2 border-slate-200 pl-6" data-testid="asset-history">
        {list.map((e) => (
          <li key={e.id} className="relative">
            <span className={cx('absolute -left-[37px] flex h-7 w-7 items-center justify-center rounded-full text-sm ring-4 ring-white', EV_TONE[e.kind])} aria-hidden>{e.kind === 'pruefung' && e.result === 'nio' ? <LuCircleX /> : EV_ICON[e.kind]}</span>
            <div className="text-xs text-slate-600"><time dateTime={e.at}>{fmtDateTime(e.at)}</time> · <b className="text-slate-800">{e.by}</b></div>
            <div className="text-sm font-bold text-slate-900">{EVENT_KIND_LABEL[e.kind]}{e.kind === 'pruefung' ? ` · ${e.result === 'nio' ? 'n.i.O.' : 'i.O.'}` : ''}</div>
            <p className="text-sm text-slate-700">{e.text}</p>
            {e.file && <div className="mt-1"><FileBtns f={e.file} /></div>}
          </li>
        ))}
        {list.length === 0 && <li className="text-sm text-slate-600">Keine Einträge.</li>}
      </ol>
      <p className="mt-4 text-[11px] text-slate-600">Einträge lassen sich nicht ändern oder löschen. Jeder Eintrag steht zusätzlich im Audit-Trail mit Prüfsumme.</p>
    </Card>
  );
}

// ---------- Reiter 4: Dokumente ----------
function TabDokumente({ a }: { a: Asset }) {
  const perm = usePerm();
  const docs = useStore((s) => (s.assetDocs ?? []).filter((d) => d.assetId === a.id));
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<AssetDocKind>('anleitung');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const active = docs.filter((d) => d.active);
  const old = docs.filter((d) => !d.active);
  const add = async () => { setBusy(true); const ok = await actA.addDoc(a.id, { title, kind, file }); setBusy(false); if (ok) { setTitle(''); setFile(null); toast('Dokument hinzugefügt.', 'ok'); } };
  return (
    <div className="space-y-4">
      <Card title={`Dokumente (${active.length})`} icon={<LuFiles />}>
        {active.length === 0 ? <p className="text-sm text-slate-600">Noch keine Bedienungsanleitung oder kein Wartungsplan hinterlegt.</p> : (
          <ul className="divide-y divide-slate-100" data-testid="asset-docs">
            {active.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <LuFileText className="shrink-0 text-2xl text-brand-700" aria-hidden />
                <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold text-slate-900">{d.title}</div><div className="text-xs text-slate-600">{DOC_KIND_LABEL[d.kind]} · {fmtDate(d.at)} · {d.by}</div></div>
                <FileBtns f={d.file} />
                {perm.editDok && <Btn small variant="secondary" onClick={() => actA.retireDoc(d.id)} title="Als ungültig markieren (bleibt im Archiv)">Ungültig</Btn>}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-[11px] text-slate-600">Gelenkte Vorgaben (Arbeits- und Prüfanweisungen) gehören ins Modul „Dokumente“. Hier liegen gerätebezogene Unterlagen wie Herstelleranleitungen und Wartungspläne.</p>
      </Card>
      {perm.editDok && a.active && (
        <Card title="Dokument hochladen" icon={<LuUpload />}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label><span className={lbl}>Art</span><select value={kind} onChange={(e) => setKind(e.target.value as AssetDocKind)} className={inp} data-testid="asset-doc-kind">{(Object.keys(DOC_KIND_LABEL) as AssetDocKind[]).map((k) => <option key={k} value={k}>{DOC_KIND_LABEL[k]}</option>)}</select></label>
            <label><span className={lbl}>Titel (optional)</span><input value={title} onChange={(e) => setTitle(e.target.value)} className={inp} placeholder="sonst Dateiname" data-testid="asset-doc-title" /></label>
          </div>
          <input ref={ref} type="file" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ''; }} data-testid="asset-doc-file" />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Btn variant="soft" icon={<LuUpload />} onClick={() => ref.current?.click()}>{file ? 'Andere Datei' : 'Datei wählen'}</Btn>
            {file && <span className="truncate text-sm text-slate-700">{file.name}</span>}
            <span className="flex-1" />
            <Btn icon={<LuPlus />} disabled={!file || busy} onClick={() => void add()} data-testid="asset-doc-add">Hinzufügen</Btn>
          </div>
        </Card>
      )}
      <AssetVideos a={a} />
      {old.length > 0 && (
        <details className="rounded-2xl border border-slate-200 bg-white p-3"><summary className="cursor-pointer text-sm font-semibold text-slate-700">Archiv: ungültige Dokumente ({old.length})</summary>
          <ul className="mt-2 divide-y divide-slate-100">{old.map((d) => <li key={d.id} className="flex flex-wrap items-center gap-3 py-2 text-sm"><span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">UNGÜLTIG</span><span className="min-w-0 flex-1 truncate">{d.title}</span><FileBtns f={d.file} /></li>)}</ul>
        </details>
      )}
      {a.kind === 'maschine' && <><AssetKiCard a={a} /><KiGapReport assetId={a.id} /></>}
    </div>
  );
}
function FileBtns({ f }: { f: NonNullable<AssetEvent['file']> }) {
  return (
    <span className="inline-flex gap-1.5">
      <Btn small variant="secondary" icon={<LuExternalLink />} onClick={() => void openStored(f)} title={`${f.name} öffnen`}>Öffnen</Btn>
      <Btn small variant="secondary" icon={<LuDownload />} onClick={() => void openStored(f, true)} title={`${f.name} herunterladen · SHA-256 ${f.sha256.slice(0, 16)}…`}>Laden</Btn>
    </span>
  );
}

// =====================================================================================================
// Dialoge: Defekt melden, Ausscheiden, QR-Scan
// =====================================================================================================
function DefectDialog({ a, onClose }: { a: Asset; onClose: () => void }) {
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const QUICK = a.kind === 'pruefmittel' ? ['Anzeige springt / unplausibel', 'Heruntergefallen', 'Batterie leer', 'Beschädigt / verbogen'] : ['Steht still', 'Ungewöhnliches Geräusch', 'Leck / Öl', 'Schutzeinrichtung defekt', 'Fehlermeldung am Display'];
  const send = async () => { setBusy(true); const ok = await actA.reportDefect(a.id, text, photo); setBusy(false); if (ok) { toast(`${a.nr} gesperrt – Defekt gemeldet.`, 'warn'); onClose(); } };
  return (
    <Dialog label="Defekt melden" onClose={onClose}>
      <div data-testid="asset-defect-dialog">
        <h2 className="flex items-center gap-2 pr-8 text-xl font-black text-red-700"><LuTriangleAlert aria-hidden /> Defekt melden</h2>
        <p className="mt-1 text-sm text-slate-700"><b>{a.nr} · {a.name}</b> wird sofort <b className="text-red-700">gesperrt (Rot)</b>. {a.owner ? `${a.owner} sieht die Meldung in „Meine Aufgaben“.` : ''}</p>
        <div className="mt-3 flex flex-wrap gap-1.5">{QUICK.map((q) => <button key={q} type="button" onClick={() => setText((t) => (t.trim() ? `${t.trim()}, ${q}` : q))} className="rounded-full bg-slate-100 px-3 py-1.5 text-sm font-semibold text-slate-800 hover:bg-slate-200">{q}</button>)}</div>
        <label className="mt-3 block"><span className={lbl}>Was ist defekt? <span className="text-red-600">*</span></span><textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} className={inp} autoFocus data-testid="asset-defect-text" /></label>
        <input ref={ref} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { setPhoto(e.target.files?.[0] ?? null); e.target.value = ''; }} />
        <Btn className="mt-2" variant="soft" icon={<LuCamera />} onClick={() => ref.current?.click()}>{photo ? `Foto: ${photo.name}` : 'Foto (optional)'}</Btn>
        <button type="button" disabled={text.trim().length < 5 || busy} onClick={() => void send()} className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-red-600 py-4 text-xl font-black uppercase text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50" data-testid="asset-defect-send">
          <LuLock aria-hidden /> Sperren und melden
        </button>
      </div>
    </Dialog>
  );
}
function RetireDialog({ a, onClose }: { a: Asset; onClose: () => void }) {
  const [r, setR] = useState('');
  return (
    <Dialog label="Ausscheiden" onClose={onClose}>
      <h2 className="pr-8 text-lg font-bold">{a.nr} ausscheiden</h2>
      <p className="mt-1 text-sm text-slate-700">Das Gerät verschwindet aus der aktiven Liste, Historie und Dokumente bleiben erhalten (Filter „Ausgeschiedene“).</p>
      <label className="mt-3 block"><span className={lbl}>Grund <span className="text-red-600">*</span></span><textarea value={r} onChange={(e) => setR(e.target.value)} rows={2} className={inp} placeholder="z. B. verschrottet, durch PM-012 ersetzt" /></label>
      <div className="mt-3 flex gap-2"><Btn variant="danger" disabled={r.trim().length < 10} onClick={() => { if (actA.retire(a.id, r)) onClose(); }}>Ausscheiden</Btn><Btn variant="secondary" onClick={onClose}>Abbrechen</Btn></div>
    </Dialog>
  );
}

interface BarcodeDetectorLike { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> }
/** QR-Scan mit der Kamera. Nutzt die eingebaute Barcode-Erkennung des Browsers (Chrome/Edge, Android). Wo es die nicht gibt (z. B. Safari):
 *  Nummer eintippen – oder den QR-Code mit der Kamera-App öffnen, die führt über den Link direkt auf die Seite. Bilder werden nicht gespeichert. */
function QrScanDialog({ onClose, onCode }: { onClose: () => void; onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<'start' | 'scan' | 'nocam' | 'unsupported'>('start');
  const [manual, setManual] = useState('');
  const supported = typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;
  useEffect(() => {
    if (!supported) { setState('unsupported'); return; }
    let stream: MediaStream | null = null; let timer = 0; let alive = true;
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (!alive || !video.current) return;
        video.current.srcObject = stream; await video.current.play(); setState('scan');
        const Det = (window as unknown as { BarcodeDetector: new (o: { formats: string[] }) => BarcodeDetectorLike }).BarcodeDetector;
        const det = new Det({ formats: ['qr_code', 'code_128', 'data_matrix'] });
        const tick = async () => {
          if (!alive || !video.current) return;
          try { const r = await det.detect(video.current); if (r[0]?.rawValue) { onCode(r[0].rawValue); return; } } catch { /* nächster Versuch */ }
          timer = window.setTimeout(() => void tick(), 300);
        };
        void tick();
      } catch { if (alive) setState('nocam'); }
    })();
    return () => { alive = false; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Dialog label="QR-Code scannen" onClose={onClose}>
      <div data-testid="asset-scan-dialog">
        <h2 className="flex items-center gap-2 pr-8 text-lg font-bold"><LuScanLine aria-hidden /> QR-Code oder NFC-Tag scannen</h2>
        <NfcRead onText={onCode} className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-brand-700 px-4 text-base font-bold text-brand-800" />
        {(state === 'start' || state === 'scan') && supported && <div className="relative mt-3 overflow-hidden rounded-2xl bg-black"><video ref={video} className="aspect-square w-full object-cover" muted playsInline /><div className="pointer-events-none absolute inset-[18%] rounded-2xl border-4 border-white/80" aria-hidden /></div>}
        {state === 'unsupported' && <Notice kind="info">Dieser Browser kann QR-Codes nicht direkt lesen. Tipp: Den QR-Code mit der Kamera-App des Handys scannen – der Link öffnet das Gerät direkt. Oder die Nummer unten eintippen.</Notice>}
        {state === 'nocam' && <Notice kind="warn">Kein Zugriff auf die Kamera (abgelehnt oder nicht vorhanden). Bitte die Nummer eintippen.</Notice>}
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (manual.trim()) onCode(manual.trim()); }}>
          <label className="flex-1"><span className="sr-only">Nummer vom Etikett</span><input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Nummer vom Etikett, z. B. PM-001" className={inp} data-testid="asset-scan-manual" autoFocus={state !== 'scan'} /></label>
          <Btn type="submit" icon={<LuSearch />} data-testid="asset-scan-go">Öffnen</Btn>
        </form>
        <p className="mt-2 text-[11px] text-slate-600">Das Kamerabild bleibt auf diesem Gerät und wird nicht gespeichert.</p>
      </div>
    </Dialog>
  );
}

// =====================================================================================================
// Anlegen / Bearbeiten (Poka-Yoke)
// =====================================================================================================
function AssetFormPage({ kind, asset }: { kind: AssetKind; asset?: Asset }) {
  const perm = usePerm();
  const s = useStore((x) => x);
  const [d, setD] = useState<AssetDraft>(() => asset ? { kind: asset.kind, name: asset.name, serial: asset.serial, location: asset.location, workplaceId: asset.workplaceId, mittelId: asset.mittelId, checkKind: asset.checkKind, intervalMonths: asset.intervalMonths, warnDays: asset.warnDays, blockOnExpiry: asset.blockOnExpiry, lastCheck: asset.lastCheck, nextDue: asset.nextDue, owner: asset.owner, service: { ...asset.service }, procurement: { ...asset.procurement }, note: asset.note } : emptyDraft(kind));
  if (!perm.editDok) return <ToolFrame title={TITLE[kind]} icon={KIND_ICON[kind]} steps={STEPS_BY[kind]} back={{ to: assetBase(kind), label: 'Zurück' }}><Empty>Anlegen und Bearbeiten dürfen Bearbeiter und QM-Leitung.</Empty></ToolFrame>;
  const set = (p: Partial<AssetDraft>) => setD((x) => ({ ...x, ...p }));
  const setKind = (k: AssetKind) => { if (asset) return; setD((x) => ({ ...emptyDraft(k), name: x.name, serial: x.serial, location: x.location, owner: x.owner, service: x.service, procurement: x.procurement, note: x.note })); };
  const bl = assetBlockers(d);
  const computed = d.lastCheck ? nextDueFrom(d.lastCheck, d.intervalMonths) : null;
  const wps = (s.workplaces ?? []).filter((w) => w.active || w.id === d.workplaceId);
  const own = (s.pruefmittel ?? []).filter((p) => p.active || p.id === d.mittelId);
  const save = () => {
    if (asset) {
      const ok = actA.update(asset.id, { name: d.name, serial: d.serial, location: d.location, workplaceId: d.workplaceId, mittelId: d.mittelId, checkKind: d.checkKind, intervalMonths: d.intervalMonths, warnDays: d.warnDays, blockOnExpiry: d.blockOnExpiry, owner: d.owner, service: d.service, procurement: d.procurement, note: d.note, ...(asset.lastCheck ? {} : { nextDue: d.nextDue }) });
      if (ok) toast('Gespeichert.', 'ok');
      go(`${assetBase(asset.kind)}/${asset.id}`);
    } else {
      const a = actA.add(d);
      if (a) { toast(`${a.nr} angelegt.`, 'ok'); go(`${assetBase(a.kind)}/${a.id}`); }
    }
  };
  const contact = (key: 'service' | 'procurement', title: string, icon: ReactNode) => (
    <fieldset className="rounded-2xl border border-slate-200 p-3"><legend className="flex items-center gap-1.5 px-1 text-sm font-bold text-slate-900">{icon}{title}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {(['company', 'name', 'phone', 'email'] as (keyof AssetContact)[]).map((f) => (
          <label key={f}><span className={lbl}>{f === 'company' ? 'Firma / Abteilung' : f === 'name' ? 'Name' : f === 'phone' ? 'Telefon' : 'E-Mail'}</span>
            <input value={d[key][f]} onChange={(e) => set({ [key]: { ...d[key], [f]: e.target.value } } as Partial<AssetDraft>)} type={f === 'email' ? 'email' : f === 'phone' ? 'tel' : 'text'} inputMode={f === 'phone' ? 'tel' : undefined} className={inp} data-testid={`asset-${key}-${f}`} /></label>
        ))}
      </div>
    </fieldset>
  );
  return (
    <ToolFrame title={asset ? `${asset.nr} bearbeiten` : d.kind === 'pruefmittel' ? 'Neues Prüfmittel' : 'Neue Maschine'} icon={KIND_ICON[d.kind]} steps={STEPS_BY[d.kind]} back={{ to: asset ? `${assetBase(asset.kind)}/${asset.id}` : assetBase(kind), label: 'Zurück' }}>
      <Card>
        <div className="space-y-4" data-testid="asset-form">
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Art">
            {(['maschine', 'pruefmittel'] as AssetKind[]).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={d.kind === k} disabled={!!asset && d.kind !== k} onClick={() => setKind(k)} data-testid={`asset-kind-${k}`}
                className={cx('flex items-center justify-center gap-2 rounded-2xl border-2 py-3 text-base font-bold disabled:opacity-40', d.kind === k ? 'border-brand-700 bg-brand-50 text-brand-900' : 'border-slate-200 bg-white text-slate-700')}>
                <span className="text-xl">{KIND_ICON[k]}</span>{ASSET_KIND_LABEL[k]}
              </button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label><span className={lbl}>Bezeichnung <span className="text-red-600">*</span></span><input value={d.name} onChange={(e) => set({ name: e.target.value })} className={inp} placeholder={d.kind === 'pruefmittel' ? 'z. B. Messschieber digital 0–150 mm' : 'z. B. Biegestation 3'} data-testid="asset-name" /></label>
            <label><span className={lbl}>Seriennummer</span><input value={d.serial} onChange={(e) => set({ serial: e.target.value })} className={inp} data-testid="asset-serial" /></label>
            <label><span className={lbl}>Standort <span className="text-red-600">*</span></span><input value={d.location} onChange={(e) => set({ location: e.target.value })} className={inp} placeholder="Halle, Bereich, Schrank/Fach" data-testid="asset-location" /></label>
            {d.kind === 'maschine' ? (
              <label><span className={lbl}>Arbeitsplatz (Prüfkarten)</span><select value={d.workplaceId ?? ''} onChange={(e) => set({ workplaceId: e.target.value || null })} className={inp} data-testid="asset-wp"><option value="">– keiner –</option>{wps.map((w) => <option key={w.id} value={w.id}>{w.team} · {w.name}</option>)}</select></label>
            ) : (
              <label><span className={lbl}>Prüfmittel-Typ</span><select value={d.mittelId ?? ''} onChange={(e) => set({ mittelId: e.target.value || null })} className={inp} data-testid="asset-mittel"><option value="">– keiner –</option>{Object.entries(PK_MITTEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}{own.map((p) => <option key={p.id} value={p.id}>{p.name}{p.active ? '' : ' (deaktiviert)'}</option>)}</select></label>
            )}
          </div>
          <fieldset className="rounded-2xl border border-slate-200 p-3"><legend className="flex items-center gap-1.5 px-1 text-sm font-bold text-slate-900"><LuCalendarClock aria-hidden />Wiederkehrende Prüfung</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              <label><span className={lbl}>Art der Prüfung</span><input value={d.checkKind} onChange={(e) => set({ checkKind: e.target.value })} list="asset-checkkinds" className={inp} data-testid="asset-checkkind" /><datalist id="asset-checkkinds">{CHECK_KINDS[d.kind].map((c) => <option key={c} value={c} />)}</datalist></label>
              <div><span className={lbl}>Intervall in Monaten</span>
                <div className="flex gap-1.5"><input type="number" min={0} max={120} step={1} value={d.intervalMonths} onChange={(e) => set({ intervalMonths: Math.round(Number(e.target.value) || 0) })} className={cx(inp, 'w-24')} data-testid="asset-interval" />
                  {[6, 12, 24].map((m) => <button key={m} type="button" onClick={() => set({ intervalMonths: m })} className={cx('rounded-lg px-2.5 text-sm font-semibold ring-1', d.intervalMonths === m ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-300')}>{m}</button>)}</div>
                <span className="mt-1 block text-[11px] text-slate-600">{intervalText(d.intervalMonths)}</span></div>
              <label><span className={lbl}>Vorwarnung (Tage vorher gelb)</span><input type="number" min={0} max={365} value={d.warnDays} onChange={(e) => set({ warnDays: Math.round(Number(e.target.value) || 0) })} className={inp} data-testid="asset-warn" /></label>
              {!asset?.lastCheck && <>
                <label><span className={lbl}>Letzte Prüfung am (falls bekannt)</span><input type="date" value={d.lastCheck ?? ''} max={todayISO()} onChange={(e) => set({ lastCheck: e.target.value || null })} className={inp} data-testid="asset-lastcheck" /></label>
                <label><span className={lbl}>{d.lastCheck ? 'Nächste Fälligkeit (berechnet)' : 'Erste Prüfung fällig am'}</span><input type="date" value={d.lastCheck ? computed ?? '' : d.nextDue ?? ''} disabled={!!d.lastCheck} onChange={(e) => set({ nextDue: e.target.value || null })} className={inp} data-testid="asset-nextdue-input" /></label>
              </>}
              <label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-800"><input type="checkbox" checked={d.blockOnExpiry} onChange={(e) => set({ blockOnExpiry: e.target.checked })} className="h-5 w-5 accent-brand-700" data-testid="asset-block" />Bei Ablauf sperren (Rot)</label>
            </div>
          </fieldset>
          <label className="block"><span className={lbl}>Ansprechpartner intern <span className="text-red-600">*</span></span><input value={d.owner} onChange={(e) => set({ owner: e.target.value })} list="asset-people" className={inp} data-testid="asset-owner" /><PersonList id="asset-people" /><PersonNote name={d.owner} /><span className="mt-1 block text-[11px] text-slate-600">Bekommt fällige Prüfungen und Defekte in „Meine Aufgaben“.</span></label>
          {contact('service', 'Dienstleister extern (Reparatur, Kalibrierung)', <LuTruck aria-hidden />)}
          {contact('procurement', 'Kontakt für Neubeschaffung', <LuShoppingCart aria-hidden />)}
          <label className="block"><span className={lbl}>Bemerkung</span><textarea value={d.note} onChange={(e) => set({ note: e.target.value })} rows={2} className={inp} /></label>
          {bl.length > 0 && <Notice kind="warn">Noch offen: {bl.join(' · ')}</Notice>}
          <div className="flex flex-wrap gap-2"><Btn icon={<LuCheck />} disabled={bl.length > 0} onClick={save} data-testid="asset-save">{asset ? 'Speichern' : 'Anlegen'}</Btn><Btn variant="secondary" onClick={() => go(asset ? `${assetBase(asset.kind)}/${asset.id}` : assetBase(kind))}>Abbrechen</Btn></div>
        </div>
      </Card>
    </ToolFrame>
  );
}

// =====================================================================================================
// KI-Assistent (regelbasiert, immer Vorschlag mit „Prüfen & übernehmen“)
// =====================================================================================================
const AiTag = () => <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-900">KI-Vorschlag (ungeprüft)</span>;
function AssetAiCard({ a }: { a: Asset }) {
  const s = useStore((x) => x);
  const perm = usePerm();
  const [hints, setHints] = useState<AssetHint[] | null>(null);
  const apply = (h: AssetHint) => {
    if (!h.apply || !perm.editDok) return;
    if (actA.update(a.id, h.apply as Parameters<typeof actA.update>[1])) { act.logAI('asset', a.id, a.nr, `${h.title} übernommen`); toast('KI-Vorschlag übernommen – bitte fachlich prüfen.'); }
    setHints((l) => (l ?? []).filter((x) => x.id !== h.id));
  };
  return (
    <Card tone="ai" title="KI-Assistent: Instandhaltung" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">regelbasiert</span>}>
      <p className="mb-3 text-xs text-slate-600">Prüft Intervall, Häufung von Defekten, Sperre bei Ablauf, Kontakte und Rückverfolgung. Vorschläge sind <b>Entwürfe</b> – erst „Prüfen &amp; übernehmen“ ändert die Daten.</p>
      <Btn variant="soft" icon={<LuSparkles />} className="!justify-start" onClick={() => setHints(assetHints(s, a))} data-testid="asset-ai">Gerät prüfen</Btn>
      {hints && (hints.length === 0 ? <p className="mt-3 text-sm text-emerald-800">Keine Auffälligkeiten.</p> : (
        <ul className="mt-3 space-y-3" aria-label="KI-Vorschläge">
          {hints.map((h) => (
            <li key={h.id} data-suggestion className="rounded-lg border-2 border-dashed border-amber-300 bg-amber-50/60 p-3">
              <div className="mb-1 flex flex-wrap items-center gap-2">{h.apply ? <AiTag /> : <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-900">KI-Hinweis</span>}<span className="text-[11px] font-semibold text-slate-600">{h.title}</span></div>
              <p className="text-sm text-slate-800">{h.text}</p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {h.apply && <Btn small variant="success" icon={<LuCheck />} disabled={!perm.editDok} onClick={() => apply(h)} data-testid="asset-ai-apply">Prüfen &amp; übernehmen</Btn>}
                <Btn small variant="secondary" icon={<LuX />} onClick={() => setHints((l) => (l ?? []).filter((x) => x.id !== h.id))}>{h.apply ? 'Verwerfen' : 'Ausblenden'}</Btn>
              </div>
            </li>
          ))}
        </ul>
      ))}
    </Card>
  );
}


// ---------- Videos an der Anlage (AP 5k): kurze Clips, z. B. Rüsten, Reinigen, Störung beheben ----------
function AssetVideos({ a }: { a: Asset }) {
  const perm = usePerm();
  const list = useStore((s) => assetVideosOf(s, a.id));
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const active = list.filter((v) => v.active);
  const old = list.filter((v) => !v.active);
  const add = async (f: File) => { setBusy(true); const ok = await actV.addToAsset(a.id, f, title); setBusy(false); if (ok) { setTitle(''); toast('Video hinzugefügt.', 'ok'); } };
  return (
    <Card title={`Videos (${active.length})`} icon={<LuVideo />}>
      {active.length === 0 ? <p className="text-sm text-slate-600">Noch kein Video. Kurze Clips (bis ca. 60 s) zeigen am besten, wie gerüstet, gereinigt oder eine Störung behoben wird.</p> : (
        <ul className="grid gap-3 md:grid-cols-2" data-testid="asset-videos">
          {active.map((v) => (
            <li key={v.id} className="space-y-1">
              <VideoClip video={v.video} />
              <div className="flex items-center gap-2 text-xs text-slate-600"><span className="min-w-0 flex-1 truncate">{fmtDate(v.at)} · {v.by}</span>
                {perm.editDok && <Btn small variant="secondary" onClick={() => void actV.retireAssetVideo(v.id)} title="Als ungültig markieren (bleibt im Archiv)">Ungültig</Btn>}</div>
            </li>
          ))}
        </ul>
      )}
      {perm.editDok && a.active && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} className={inp + ' max-w-xs'} placeholder="Titel (sonst Dateiname)" aria-label="Titel des Videos" data-testid="asset-video-title" />
          <VideoPick busy={busy} onPick={(f) => void add(f)} label="Video aufnehmen oder hochladen" />
          <span className="text-[11px] text-slate-500">MP4, WebM oder MOV · Richtwert 60 s · höchstens 50 MB · Prüfsumme (SHA-256) wird gespeichert</span>
        </div>
      )}
      {old.length > 0 && (
        <details className="mt-3"><summary className="cursor-pointer text-xs font-semibold text-slate-600">Archiv: ungültige Videos ({old.length})</summary>
          <ul className="mt-2 grid gap-3 md:grid-cols-2">{old.map((v) => <li key={v.id}><VideoClip video={v.video} size="sm" /></li>)}</ul>
        </details>
      )}
    </Card>
  );
}
