// Dokumentenlenkung (ISO 9001, Kapitel 7.5): Register aller gelenkten Dokumente, Revisionen, Freigabe, Lesebestätigung, Überprüfung, Archiv.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  LuArchive, LuArrowDown, LuUsers, LuArrowUp, LuBan, LuBookOpenCheck, LuCalendarCheck, LuCheck, LuClipboardCheck, LuDownload, LuEye, LuFilePlus, LuFiles, LuHistory, LuMonitor, LuPaperclip, LuPencil, LuPlus,
  LuSearch, LuSend, LuSparkles, LuTrash2, LuUndo2, LuUpload, LuWorkflow, LuX,
} from 'react-icons/lu';
import { DOK_KIND_HINT, DOK_REV_LABEL, type DokKind, type DokRevision, type DokStep, type Dokument, type Status } from '../types';
import { DOK_KINDS, kindLabel, kindOption, kindShort } from '../lib/dokKinds';
import { act, getState, useStore } from '../lib/store';
import { usePerm } from '../lib/perm';
import { Link, go } from '../lib/router';
import { cx, fmtDate, fmtDateTime } from '../lib/util';
import { toast } from '../lib/toast';
import { defaultMe } from '../lib/tasks';
import { personNames } from '../lib/people';
import {
  DOK_STATE_LABEL, archivedRevs, audienceLabel, audienceOptions, dokState, downloadName, fmtSize, hasRead, lastChange, latestRev, mustRead, needsSteps, newStep, nextNr, nrTaken, openRev,
  pendingInstruction, personKey, readDue, readStats, registerCheck, releaseBlockers, revLabel, revOf, reviewDays, reviewDoc, reviewDue, suggestOutline, validRev, type DokHint,
} from '../lib/dokLogic';
import { MAX_FILE, actD } from '../lib/dokStore';
import { revDiff, type DiffItem } from '../lib/dokDiff';
import { DocImportPage } from './DocImport';
import { DocTextSearch, PdfCompareCard, TextLayerBlock } from './DokTexte';
import { GuideEditor, GuidePrintBody, GuideSide } from './Anleitung';
import { ToolFrame } from '../components/ToolFrame';
import { AuditCompact } from '../components/AuditTrail';
import { ProcAiCard, ProcEditor } from './Prozess';
import { FlowDiagram, SopTable } from '../components/ProcView';
import { DocSection, PrintDoc } from '../components/PrintDoc';
import { PkCard, PkEditor, PkRegister, PkResults, PkSide, PkSpecTable, Scaled, usePhotoUrl } from './Pruefkarte';
import { Btn, Card, LinkBtn, Dialog, Empty, LockBanner, MoreMenu, Notice, SelectField, TextField } from '../components/ui';
import { backendOf, savedNr, trackNr, useNrPending } from '../lib/db/adapter';
import { NR_SERVER_NOTE, nrPreview } from '../lib/dokNrPreview';
import { kindCfg } from '../lib/dokKinds';
import { useRequiredLevels } from '../lib/requiredStore';
import { useDeputies } from '../lib/vertretungStore';
import { UPLOAD_ACCEPT } from '../lib/uploadAllow';
import { docApprovalGuard, representing } from '../lib/deputyLogic';
import { isRequired, missingRequired } from '../lib/requiredLogic';

const KINDS = DOK_KINDS;
const STEPS_REGISTER: [string, string, string] = [
  'Hier stehen alle gelenkten Dokumente des Unternehmens: Arbeitsanweisungen, Verfahren, Formblätter und Vorgaben von außen – jeweils mit Nummer, Revision und Status. Gültig ist nur, was hier als gültig steht.',
  'Nichts, wenn du nur lesen willst: Dokument öffnen oder herunterladen und die neue Fassung mit „Gelesen und verstanden“ bestätigen. Zum Anlegen: Art, Titel, verantwortliche Person und wer es lesen muss.',
  'Jede Änderung wird eine neue Revision mit Änderungsgrund. Nach der Freigabe gilt die neue Fassung, die alte wandert ins Archiv. Lesebestätigungen und fällige Überprüfungen erscheinen in „Meine Aufgaben“.',
];
const STEPS_DOC: [string, string, string] = [
  'Ein gelenktes Dokument mit allen Fassungen. Oben siehst du, welche Revision gilt. Bearbeitet wird immer in einem Entwurf – die gültige Fassung bleibt bis zur Freigabe in Kraft.',
  'Im Entwurf: Zweck, Geltungsbereich und den Ablauf Schritt für Schritt (Was? Wer?) oder die Datei. Ab Revision 2 zusätzlich den Änderungsgrund. Pflichtfelder sind mit * markiert.',
  'Einreichen → Prüfung → Freigabe mit SHA-256-Siegel. Die Zielgruppe bekommt die Lesebestätigung als Aufgabe, die alte Fassung steht als UNGÜLTIG im Archiv, die nächste Überprüfung wird terminiert.',
];

// ---------- kleine Bausteine ----------
const CHIP: Record<'green' | 'amber' | 'red' | 'slate' | 'brand', string> = {
  green: 'border-emerald-300 bg-emerald-50 text-emerald-900', amber: 'border-amber-300 bg-amber-50 text-amber-900', red: 'border-red-300 bg-red-50 text-red-800',
  slate: 'border-slate-300 bg-slate-100 text-slate-700', brand: 'border-brand-200 bg-brand-50 text-brand-800',
};
const Chip = ({ tone, children, title }: { tone: keyof typeof CHIP; children: ReactNode; title?: string }) => <span title={title} className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold', CHIP[tone])}>{children}</span>;
const KindTag = ({ k }: { k: DokKind }) => <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-bold text-slate-700" title={DOK_KIND_HINT[k]}>{kindLabel(k)}</span>;
const AiTag = () => <span className="rounded bg-amber-200 px-1.5 py-0.5 text-xs font-extrabold uppercase tracking-wide text-amber-900">KI-Vorschlag (ungeprüft)</span>;
const TH = 'px-3 py-2 text-left text-xs font-bold uppercase tracking-wide text-slate-600';
const TD = 'px-3 py-2.5 align-top';

function StateChips({ d, me }: { d: Dokument; me: string }) {
  const s = useStore((x) => x);
  const st = dokState(d);
  const o = openRev(d);
  const days = reviewDays(d);
  return (
    <span className="flex flex-wrap gap-1">
      {st === 'gueltig' && <Chip tone="green">Gültig</Chip>}
      {st === 'ueberarbeitung' && <><Chip tone="green">Gültig</Chip><Chip tone="amber" title={`Rev. ${o!.rev} von ${o!.createdBy}`}>{o!.status === 'in_pruefung' ? `Rev. ${o!.rev} in Prüfung` : `Rev. ${o!.rev} in Arbeit`}</Chip></>}
      {st === 'entwurf' && <Chip tone="slate">Entwurf</Chip>}
      {st === 'in_pruefung' && <Chip tone="amber">In Prüfung</Chip>}
      {st === 'zurueckgezogen' && <Chip tone="red">Zurückgezogen</Chip>}
      {reviewDue(d) && <Chip tone="red">Überprüfung fällig</Chip>}
      {!reviewDue(d) && days !== null && days <= 30 && <Chip tone="amber">Überprüfung in {days} T.</Chip>}
      {mustRead(s, d, me) && <Chip tone="brand">Zu lesen</Chip>}
    </span>
  );
}

/** Öffnen = Druckansicht der Fassung; Herunterladen = Datei bzw. PDF über die Druckansicht */
const openTo = (d: Dokument, r: DokRevision) => `/dokumente/${d.id}/druck/${r.rev}`;
async function download(d: Dokument, r: DokRevision) {
  if (r.file) { if (await actD.download(d.id, r.rev)) toast(`${downloadName(d, r)} heruntergeladen.`); }
  else { go(openTo(d, r)); toast('Druckansicht geöffnet – „Drucken / als PDF speichern“ erzeugt die PDF-Datei.'); }
}
function RowActions({ d, r }: { d: Dokument; r: DokRevision }) {
  return (
    <span className="flex flex-col items-stretch gap-1.5 sm:items-end">
      <LinkBtn to={openTo(d, r)} small variant="secondary" icon={<LuEye aria-hidden />} data-testid="dok-open">Öffnen</LinkBtn>
      <Btn small variant="secondary" icon={<LuDownload aria-hidden />} onClick={() => void download(d, r)} data-testid="dok-download" aria-label={`${d.nr} Rev. ${r.rev} herunterladen`}>Herunterladen</Btn>
    </span>
  );
}

/** Handy-Ansicht einer Register-Zeile: alles Wichtige ohne Querscrollen */
function MobileCard({ d, r, to, chips, lines, noActions }: { d: Dokument; r: DokRevision; to: string; chips: ReactNode; lines: string[]; noActions?: boolean }) {
  return (
    <li className="rounded-2xl border border-slate-200 bg-white p-3">
      {/* Nummer und Titel sind EIN Tippziel (≥ 48 px, keine Überlagerung der Zeilen) */}
      <div className="flex items-start justify-between gap-2">
        <Link to={to} className="block min-h-12 min-w-0 flex-1 py-1"><span className="font-mono text-[13px] font-bold text-brand-700 underline">{d.nr}</span><span className="mt-0.5 block break-words text-sm font-semibold text-slate-900">{d.title || '(ohne Titel)'}</span></Link>
        <span className="shrink-0 pt-1"><KindTag k={d.kind} /></span>
      </div>
      <div className="mt-1.5">{chips}</div>
      {lines.filter(Boolean).map((l) => <p key={l} className="mt-1 text-xs text-slate-600">{l}</p>)}
      {!noActions && <div className="mt-2.5 flex flex-wrap gap-1.5"><LinkBtn to={openTo(d, r)} small variant="secondary" icon={<LuEye aria-hidden />}>Öffnen</LinkBtn><Btn small variant="secondary" icon={<LuDownload aria-hidden />} onClick={() => void download(d, r)}>Herunterladen</Btn></div>}
    </li>
  );
}

function ReasonDialog({ title, intro, label, min, confirm, danger, onOk, onClose }: { title: string; intro: ReactNode; label: string; min: number; confirm: string; danger?: boolean; onOk: (v: string) => void; onClose: () => void }) {
  const [v, setV] = useState('');
  const ok = v.trim().length >= min;
  return (
    <Dialog label={title} onClose={onClose}>
      <h2 className="pr-8 text-lg font-semibold text-slate-900">{title}</h2>
      <div className="mt-1 text-sm text-slate-600">{intro}</div>
      <div className="mt-3"><TextField label={label} required multiline rows={3} value={v} onChange={setV} hint={`Mindestens ${min} Zeichen – steht im Audit-Trail und in der Änderungshistorie.`} /></div>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Btn variant="secondary" onClick={onClose}>Abbrechen</Btn>
        <Btn variant={danger ? 'danger' : 'primary'} disabled={!ok} onClick={() => { onOk(v.trim()); onClose(); }} data-testid="reason-ok">{confirm}</Btn>
      </div>
    </Dialog>
  );
}

// =====================================================================================================
// Einstieg
// =====================================================================================================
export function DokumentePage({ param, sub }: { param?: string; sub?: string }) {
  if (param === 'import') return <DocImportPage preset="prozess" />;
  if (param === 'neu') return <NewDok preset={sub === 'prozess' ? 'prozess' : sub === 'pruefkarte' ? 'pruefkarte' : undefined} />;
  if (!param || param === 'arbeit' || param === 'archiv' || param === 'karten' || param === 'lesestatus') return <Register tab={(param ?? 'gueltig') as Tab} />;
  return <Detail id={param} sub={sub} />;
}

// =====================================================================================================
// Register
// =====================================================================================================
type Tab = 'gueltig' | 'karten' | 'arbeit' | 'archiv' | 'lesestatus';

function Register({ tab }: { tab: Tab }) {
  const s = useStore((x) => x);
  const perm = usePerm();
  const me = useMemo(() => defaultMe(s), [s]);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [onlyMine, setOnlyMine] = useState(false);
  const docs = s.dokumente ?? [];
  const seeWork = perm.editDok;
  const seeArchive = perm.editDok || perm.role === 'leser';
  const t: Tab = (tab === 'arbeit' && !seeWork) || ((tab === 'archiv' || tab === 'lesestatus') && !seeArchive) ? 'gueltig' : tab;

  const match = (d: Dokument) => {
    if (kind && d.kind !== kind) return false;
    const x = q.trim().toLowerCase();
    if (!x) return true;
    const v = validRev(d) ?? latestRev(d);
    return [d.nr, d.title, d.process, d.owner, d.issuer, v.purpose, v.body, ...v.steps.map((y) => y.text), ...(v.flow?.nodes ?? []).map((y) => y.title), v.card?.team, v.card?.machine, v.card?.article, v.card?.part, ...(v.card?.merkmale ?? []).map((m) => m.merkmal)].join(' ').toLowerCase().includes(x);
  };
  const valid = docs.filter((d) => validRev(d)).filter(match).filter((d) => !onlyMine || mustRead(s, d, me)).sort((a, b) => a.nr.localeCompare(b.nr, 'de', { numeric: true }));
  const work = docs.filter((d) => openRev(d)).filter(match).sort((a, b) => lastChange(b).localeCompare(lastChange(a)));
  const archive = docs.flatMap((d) => archivedRevs(d).map((r) => ({ d, r }))).filter(({ d }) => match(d)).sort((a, b) => (b.r.validUntil ?? '').localeCompare(a.r.validUntil ?? ''));
  const counts = { karten: docs.filter((d) => d.mode === 'pruefkarte' && (validRev(d) || (perm.editDok && openRev(d)))).length, gueltig: docs.filter((d) => validRev(d)).length, arbeit: docs.filter((d) => openRev(d)).length, archiv: docs.reduce((n, d) => n + archivedRevs(d).length, 0), lesestatus: docs.filter((d) => validRev(d) && readStats(s, d).done < readStats(s, d).total).length };
  const toRead = docs.filter((d) => mustRead(s, d, me));
  const check = useMemo(() => registerCheck(s), [s]);

  const tabs: { k: Tab; label: string; show: boolean; icon: ReactNode }[] = [
    { k: 'gueltig', label: 'Gültige Dokumente', show: true, icon: <LuFiles aria-hidden /> },
    { k: 'karten', label: 'Prüfkarten', show: true, icon: <LuClipboardCheck aria-hidden /> },
    { k: 'arbeit', label: 'In Arbeit', show: seeWork, icon: <LuPencil aria-hidden /> },
    { k: 'archiv', label: 'Archiv', show: seeArchive, icon: <LuArchive aria-hidden /> },
    { k: 'lesestatus', label: 'Lesestatus', show: seeArchive, icon: <LuBookOpenCheck aria-hidden /> },
  ];

  return (
    <ToolFrame title="Dokumente" icon={<LuFiles />} subtitle="Dokumentensteuerung nach ISO 9001, Kapitel 7.5 – was hier als gültig steht, gilt." steps={STEPS_REGISTER} stepsLast onExport={perm.editDok ? undefined : () => window.print()}
      headerExtra={perm.editDok ? <><Btn icon={<LuFilePlus />} onClick={() => go('/dokumente/neu')} data-testid="dok-new">Neues Dokument</Btn><MoreMenu items={[
        { label: 'Prozess modellieren', icon: <LuWorkflow />, onClick: () => go('/dokumente/neu/prozess'), testId: 'dok-new-proc' },
        { label: 'Neue Prüfkarte', icon: <LuClipboardCheck />, onClick: () => go('/dokumente/neu/pruefkarte'), testId: 'dok-new-pk' },
        { label: 'Aus Datei importieren', icon: <LuUpload />, onClick: () => go('/dokumente/import'), testId: 'dok-import' },
        { label: 'Prüfkarten an der Maschine', icon: <LuMonitor />, onClick: () => go('/karten/auswahl'), testId: 'dok-werker' },
        { label: 'Als PDF exportieren', icon: <LuDownload />, onClick: () => window.print() },
      ]} /></> : <Btn variant="secondary" icon={<LuMonitor />} onClick={() => go('/karten')}>Prüfkarten an der Maschine</Btn>}
      banner={toRead.length > 0 ? <Notice kind="warn"><b>{toRead.length === 1 ? 'Ein Dokument wartet' : `${toRead.length} Dokumente warten`} auf deine Lesebestätigung:</b> <span className="mt-1 flex flex-col sm:mt-0 sm:inline-flex sm:flex-row sm:flex-wrap sm:gap-x-2">{toRead.map((d) => <Link key={d.id} to={`/dokumente/${d.id}`} className="flex min-h-12 items-center font-semibold underline sm:inline sm:min-h-0">{d.nr} {d.title}</Link>)}</span></Notice> : undefined}
      ai={perm.editDok ? (<>
        <Card tone="ai" title="Steuerungs-Check: Handlungsbedarf" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600">regelbasiert</span>}>
          <p className="mb-2 text-xs text-slate-600">Wo die Dokumentensteuerung gerade Aufmerksamkeit braucht. Hinweise, keine automatischen Änderungen.</p>
          <ul className="space-y-1.5" data-testid="dok-check">
            {check.map((c, i) => (
              <li key={i} className={cx('rounded-xl border px-3 py-2 text-xs', c.tone === 'err' ? CHIP.red : c.tone === 'warn' ? CHIP.amber : CHIP.green)}>
                {c.to ? <Link to={c.to} className="font-semibold underline">{c.text}</Link> : c.text}
              </li>
            ))}
          </ul>
        </Card>
        <AuditCompact type="dok" id="*" />
      </>) : undefined}>
      <Card>
        <div className="no-print mb-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Ansicht">
          {tabs.filter((x) => x.show).map((x) => (
            <Link key={x.k} to={x.k === 'gueltig' ? '/dokumente' : `/dokumente/${x.k}`} data-testid={`dok-tab-${x.k}`}
              className={cx('inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-semibold', t === x.k ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50')}>
              {x.icon}{x.label} <span className={cx('rounded-full px-1.5 text-xs', t === x.k ? 'bg-white/20' : 'bg-slate-100')}>{counts[x.k]}</span>
            </Link>
          ))}
        </div>
        <div className="no-print mb-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_220px_auto]">
          <label className="relative block">
            <span className="sr-only">Dokumente durchsuchen</span>
            <LuSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Suche: Nummer, Titel, Inhalt …" data-testid="dok-search" className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm" />
          </label>
          {t !== 'karten' && <label><span className="sr-only">Dokumentart filtern</span>
            <select value={kind} onChange={(e) => setKind(e.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm" data-testid="dok-kind">
              <option value="">Alle Arten</option>{KINDS.map((k) => <option key={k} value={k}>{kindOption(k)}</option>)}
            </select>
          </label>}
          {t === 'gueltig' && <label className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700"><input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} className="h-4 w-4 accent-brand-700" /> Nur ungelesene</label>}
        </div>

        {(t === 'gueltig' || t === 'arbeit' || t === 'archiv') && <div className="no-print mb-3 empty:hidden"><DocTextSearch q={q} docs={docs} seeAll={seeArchive} /></div>}
        {t === 'karten' && <PkRegister q={q} />}
        {t === 'lesestatus' && <ReadStatus q={q} kind={kind} />}

        {t === 'gueltig' && (valid.length === 0 ? <Empty>{docs.some((d) => validRev(d)) ? 'Kein gültiges Dokument passt zur Suche.' : 'Noch kein gültiges Dokument. Lege das erste über „Neues Dokument“ an.'}</Empty> : (
          <><ul className="space-y-2 md:hidden" data-testid="dok-cards">{valid.map((d) => { const v = validRev(d)!; return <MobileCard key={d.id} d={d} r={v} to={`/dokumente/${d.id}`} chips={<StateChips d={d} me={me} />} lines={[`Rev. ${revLabel(d, v)} · geändert ${fmtDate(lastChange(d))}`, `Verantwortlich: ${d.owner || '–'} · Überprüfung bis ${fmtDate(d.nextReview)}`]} />; })}</ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-sm" data-testid="dok-table">
              <thead><tr className="border-b border-slate-200"><th className={TH}>Dok.-Nr.</th><th className={TH}>Titel</th><th className={cx(TH, 'text-center')}>Rev.</th><th className={TH}>Status</th><th className={TH}>Letzte Änderung</th><th className={cx(TH, 'no-print text-right')}>Aktionen</th></tr></thead>
              <tbody>
                {valid.map((d) => { const v = validRev(d)!; return (
                  <tr key={d.id} className="border-b border-slate-100 hover:bg-slate-50/70" data-testid="dok-row">
                    <td className={cx(TD, 'whitespace-nowrap font-mono text-[13px] font-bold')}><Link to={`/dokumente/${d.id}`} className="text-brand-700 hover:underline">{d.nr}</Link></td>
                    <td className={TD}><Link to={`/dokumente/${d.id}`} className="font-semibold text-slate-900 hover:underline">{d.title}</Link><div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500"><KindTag k={d.kind} />{d.process && <span>{d.process}</span>}{d.mode === 'prozess' && <span className="inline-flex items-center gap-0.5"><LuWorkflow aria-hidden />Prozess</span>}{d.mode === 'pruefkarte' && <span className="inline-flex items-center gap-0.5"><LuClipboardCheck aria-hidden />Prüfkarte{v.card?.machine ? ` · ${v.card.machine}` : ''}</span>}{d.mode === 'anleitung' && <span className="inline-flex items-center gap-0.5"><LuBookOpenCheck aria-hidden />Bildanleitung{v.guide?.machine ? ` · ${v.guide.machine}` : ''}{v.guide ? ` · ${v.guide.steps.length} Schritte` : ''}</span>}{v.file && <span className="inline-flex items-center gap-0.5"><LuPaperclip aria-hidden />{v.file.name.split('.').pop()?.toUpperCase()}</span>}</div><div className="mt-0.5 text-xs text-slate-600">Verantwortlich: {d.owner || '–'}</div></td>
                    <td className={cx(TD, 'text-center font-semibold')}>{revLabel(d, v)}</td>
                    <td className={TD}><StateChips d={d} me={me} /><div className={cx('mt-1 text-xs', reviewDue(d) ? 'font-semibold text-red-700' : 'text-slate-600')}>Überprüfung bis {fmtDate(d.nextReview)}</div></td>
                    <td className={cx(TD, 'whitespace-nowrap')}>{fmtDate(lastChange(d))}</td>
                    <td className={cx(TD, 'no-print')}><RowActions d={d} r={v} /></td>
                  </tr>
                ); })}
              </tbody>
            </table>
          </div></>
        ))}

        {t === 'arbeit' && (work.length === 0 ? <Empty>Gerade wird an keinem Dokument gearbeitet.</Empty> : (
          <><ul className="space-y-2 md:hidden">{work.map((d) => { const o = openRev(d)!; const v = validRev(d); return <MobileCard key={d.id} d={d} r={o} to={`/dokumente/${d.id}/entwurf`} noActions chips={o.status === 'in_pruefung' ? <Chip tone="amber">Wartet auf Freigabe</Chip> : <Chip tone="slate">Entwurf</Chip>} lines={[`Rev. ${o.rev} · ${o.createdBy} · seit ${fmtDate(o.createdAt)}`, o.changeReason || (o.rev === 1 ? 'Erstausgabe' : ''), v ? `Gültig bleibt Rev. ${v.rev}` : 'Noch nie freigegeben']} />; })}</ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-sm" data-testid="dok-work">
              <thead><tr className="border-b border-slate-200"><th className={TH}>Dok.-Nr.</th><th className={TH}>Titel</th><th className={cx(TH, 'text-center')}>Rev.</th><th className={TH}>Status</th><th className={TH}>Bearbeitet von</th><th className={TH}>Änderungsgrund</th><th className={TH}>Gültig bleibt</th></tr></thead>
              <tbody>
                {work.map((d) => { const o = openRev(d)!; const v = validRev(d); return (
                  <tr key={d.id} className="border-b border-slate-100 hover:bg-slate-50/70">
                    <td className={cx(TD, 'whitespace-nowrap font-mono text-[13px] font-bold')}><Link to={`/dokumente/${d.id}/entwurf`} className="text-brand-700 hover:underline">{d.nr}</Link></td>
                    <td className={TD}><Link to={`/dokumente/${d.id}/entwurf`} className="font-semibold text-slate-900 hover:underline">{d.title || '(ohne Titel)'}</Link><div className="mt-0.5"><KindTag k={d.kind} /></div></td>
                    <td className={cx(TD, 'text-center font-semibold')}>{o.rev}</td>
                    <td className={TD}>{o.status === 'in_pruefung' ? <Chip tone="amber">Wartet auf Freigabe</Chip> : <Chip tone="slate">Entwurf</Chip>}</td>
                    <td className={TD}>{o.createdBy}<div className="text-xs text-slate-500">seit {fmtDate(o.createdAt)}</div></td>
                    <td className={cx(TD, 'max-w-[280px] text-slate-700')}>{o.changeReason || (o.rev === 1 ? 'Erstausgabe' : '–')}</td>
                    <td className={TD}>{v ? `Rev. ${v.rev}` : '– (noch nie freigegeben)'}</td>
                  </tr>
                ); })}
              </tbody>
            </table>
          </div></>
        ))}

        {t === 'archiv' && (
          <>
            <Notice kind="info">Im Archiv stehen alle <b>ersetzten Revisionen</b> und <b>zurückgezogenen Dokumente</b>. Sie sind ungültig und dürfen nicht mehr angewendet werden, bleiben aber lesbar – so lässt sich im Audit zeigen, was wann galt.</Notice>
            {archive.length === 0 ? <div className="mt-3"><Empty>Das Archiv ist leer.</Empty></div> : (
              <><ul className="mt-3 space-y-2 md:hidden">{archive.map(({ d, r }) => <MobileCard key={d.id + r.rev} d={d} r={r} to={openTo(d, r)} chips={r.status === 'zurueckgezogen' ? <Chip tone="red">Zurückgezogen</Chip> : <Chip tone="slate">Ersetzt</Chip>} lines={[`Rev. ${revLabel(d, r)} · galt ${fmtDate(r.validFrom)} – ${fmtDate(r.validUntil)}`, r.status === 'zurueckgezogen' ? d.withdrawReason : '']} />)}</ul>
              <div className="mt-3 hidden overflow-x-auto md:block">
                <table className="w-full border-collapse text-sm" data-testid="dok-archive">
                  <thead><tr className="border-b border-slate-200"><th className={TH}>Dok.-Nr.</th><th className={TH}>Titel</th><th className={cx(TH, 'text-center')}>Rev.</th><th className={TH}>Galt von – bis</th><th className={TH}>Warum ungültig?</th><th className={cx(TH, 'no-print text-right')}>Aktionen</th></tr></thead>
                  <tbody>
                    {archive.map(({ d, r }) => { const next = d.revisions.find((x) => x.rev > r.rev && x.validFrom && x.validFrom === r.validUntil) ?? d.revisions.filter((x) => x.rev > r.rev && x.validFrom).sort((a, b) => a.rev - b.rev)[0]; return (
                      <tr key={d.id + r.rev} className="border-b border-slate-100 hover:bg-slate-50/70" data-testid="dok-archive-row">
                        <td className={cx(TD, 'whitespace-nowrap font-mono text-[13px] font-bold')}><Link to={`/dokumente/${d.id}`} className="text-brand-700 hover:underline">{d.nr}</Link></td>
                        <td className={TD}><span className="font-semibold text-slate-900">{d.title}</span><div className="mt-0.5"><KindTag k={d.kind} /></div></td>
                        <td className={cx(TD, 'text-center font-semibold')}>{revLabel(d, r)}</td>
                        <td className={TD}>{fmtDate(r.validFrom)} –<br />{fmtDate(r.validUntil)}</td>
                        <td className={cx(TD, 'max-w-[320px]')}>{r.status === 'zurueckgezogen' ? <><Chip tone="red">Zurückgezogen</Chip><div className="mt-1 text-xs text-slate-700">{d.withdrawReason}</div></> : <><Chip tone="slate">Ersetzt{next ? ` durch Rev. ${next.rev}` : ''}</Chip>{next?.changeReason && <div className="mt-1 text-xs text-slate-700">{next.changeReason}</div>}</>}</td>
                        <td className={cx(TD, 'no-print')}><RowActions d={d} r={r} /></td>
                      </tr>
                    ); })}
                  </tbody>
                </table>
              </div></>
            )}
          </>
        )}
      </Card>
    </ToolFrame>
  );
}

// =====================================================================================================
// Neues Dokument
// =====================================================================================================
const guessKind = (title: string): DokKind | null => {
  const t = title.toLowerCase();
  if (t.trim().length < 4) return null;
  if (/formblatt|protokoll|vorlage|checkliste|formular|liste\b/.test(t)) return 'FB';
  if (/norm\b|kunden|lieferant|spezifikation|\bdin\b|\biso\b|\ben\b|datenblatt|zeichnung/.test(t)) return 'EXT';
  if (/prüfanweisung|prüfplan|messen|messung|prüfung von/.test(t)) return 'PA';
  if (/politik|handbuch|ziele|leitbild|organigramm/.test(t)) return 'QH';
  if (/verfahren|lenkung|prozess|reklamation|beschaffung|schulung|audit/.test(t)) return 'VA';
  return 'AA';
};

function NewDok({ preset }: { preset?: 'prozess' | 'pruefkarte' }) {
  const s = useStore((x) => x);
  const perm = usePerm();
  const me = useMemo(() => defaultMe(s), [s]);
  const [f, setF] = useState({ kind: (preset === 'pruefkarte' ? 'PA' : preset ? 'VA' : '') as DokKind | '', title: '', mode: (preset ?? 'text') as Dokument['mode'], nr: '', process: '', owner: me, issuer: '', audience: [] as string[], reviewMonths: '12' });
  const [tried, setTried] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const server = backendOf('dokumente') === 'supabase';
  const pv = f.kind ? nrPreview(server, kindCfg(f.kind, s).prefix, nextNr(s, f.kind).nr) : null;
  const auto = pv?.binding ? pv.text : '';
  const nr = f.nr.trim() || auto;
  const guess = guessKind(f.title);
  const people = useMemo(() => personNames(s), [s]);
  const aud = useMemo(() => audienceOptions(s), [s]);
  const reqLevels = useRequiredLevels('document');
  const rq = (k: string) => isRequired(reqLevels, k);
  if (!perm.editDok) return <Empty>Dokumente anlegen dürfen Bearbeiter und die QM-Leitung.</Empty>;

  // Pflichtfelder nach den Stufen der Firma (E2-8): Titel und Dokumentart sind fest, Verantwortlich/Herausgeber/Prozess je nach Stufe
  const miss = new Set(missingRequired('document', 'anlegen', { title: f.title, kind: f.kind, owner: f.owner, issuer: f.issuer, process: f.process }, reqLevels, { tbl: 'documents' }).map((m) => m.field));
  const err = {
    kind: !f.kind && 'Bitte die Dokumentart wählen',
    title: f.title.trim().length < 4 && 'Titel fehlt (mindestens 4 Zeichen)',
    owner: miss.has('owner') && 'Wer ist für den Inhalt verantwortlich?',
    process: miss.has('process') && 'Bitte Prozess / Bereich angeben',
    nr: !!f.nr.trim() && nrTaken(s, f.nr) && 'Diese Nummer ist schon vergeben',
    issuer: miss.has('issuer') && 'Von wem stammt das Dokument?',
    review: !(Number(f.reviewMonths) >= 1 && Number(f.reviewMonths) <= 60) && '1 bis 60 Monate',
  };
  const ok = !Object.values(err).some(Boolean);
  // Formblätter und externe Dokumente sind meist Dateien; eine bewusste Wahl bei den anderen Arten bleibt erhalten
  const pickKind = (k: DokKind) => setF((x) => { const file = (y: DokKind | '') => y === 'FB' || y === 'EXT'; const std = (y: DokKind): Dokument['mode'] => (file(y) ? 'datei' : y === 'VA' || y === 'AA' ? 'prozess' : y === 'PA' ? 'pruefkarte' : 'text'); return { ...x, kind: k, mode: file(k) || x.kind === '' || file(x.kind) || x.mode === std(x.kind as DokKind) ? (preset && !file(k) && (preset !== 'pruefkarte' || k === 'PA') ? preset : std(k)) : x.mode, reviewMonths: k === 'FB' ? '24' : x.reviewMonths }; });
  const save = () => {
    setTried(true);
    if (!ok || !f.kind) { toast('Bitte die markierten Pflichtfelder ausfüllen.', 'warn'); return; }
    const d = actD.create({ kind: f.kind, title: f.title, mode: f.mode, nr: f.nr, process: f.process, owner: f.owner, issuer: f.issuer, audience: f.audience, reviewMonths: Number(f.reviewMonths) });
    if (d) {
      trackNr('dokumente', d.id);
      void savedNr('dokumente', () => getState().dokumente.find((x) => x.id === d.id)?.nr, d.nr).then((nr) => toast(`${nr} als Entwurf angelegt.`));
      go(`/dokumente/${d.id}/entwurf`);
    }
  };
  const e = (k: keyof typeof err) => tried && err[k];

  return (
    <ToolFrame title="Neues Dokument" icon={<LuFilePlus />} subtitle="Stammdaten festlegen – der Inhalt folgt im nächsten Schritt" steps={STEPS_REGISTER} back={{ to: '/dokumente', label: 'Zurück zum Register' }} status="offen" statusLabel="Noch nicht angelegt"
      ai={
        <Card tone="ai" title="Hinweise: Einordnung" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600">regelbasiert</span>}>
          {guess && guess !== f.kind ? (
            <div data-suggestion className="rounded-lg border-2 border-dashed border-amber-300 bg-amber-50/60 p-3">
              <AiTag />
              <p className="mt-1.5 text-sm text-slate-800">Der Titel klingt nach: <b>{kindLabel(guess)}</b>. {DOK_KIND_HINT[guess]}</p>
              <div className="mt-2"><Btn small variant="success" icon={<LuCheck />} onClick={() => pickKind(guess)} data-testid="kind-ai">Prüfen &amp; übernehmen</Btn></div>
            </div>
          ) : <p className="text-xs text-slate-600">{f.title.trim().length < 4 ? 'Gib einen Titel ein – dann schlage ich die passende Dokumentart vor.' : 'Die gewählte Dokumentart passt zum Titel.'}</p>}
          <div className="mt-3 space-y-1.5 text-xs text-slate-600">
            <p className="font-semibold text-slate-700">Welche Art ist richtig?</p>
            {KINDS.map((k) => <p key={k}><b className="text-slate-800">{kindShort(k)} · {kindLabel(k)}:</b> {DOK_KIND_HINT[k]}</p>)}
          </div>
        </Card>
      }>
      <Card title="Stammdaten" icon={<LuFiles />}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><TextField label="Titel" required value={f.title} onChange={(v) => set('title', v)} error={e('title')} placeholder={f.mode === 'pruefkarte' ? 'z. B. Prüfkarte Distanzstück ablängen' : 'z. B. Wareneingang prüfen'} name="dok-title" /></div>
          <SelectField label="Dokumentart" required value={f.kind} options={KINDS.map((k) => ({ value: k, label: kindOption(k) }))} onChange={(v) => v && pickKind(v as DokKind)} error={e('kind')} hint={f.kind ? DOK_KIND_HINT[f.kind] : undefined} />
          <TextField label="Dokument-Nr." value={f.nr} onChange={(v) => set('nr', v)} error={e('nr')} placeholder={pv && !pv.binding ? `${NR_SERVER_NOTE} (${pv.text})` : auto || 'wird vergeben, sobald die Art gewählt ist'} hint={f.kind ? `Leer lassen für die nächste freie Nummer${pv?.binding ? `: ${auto}` : ' (vergibt der Server beim Speichern)'}. Eigene Nummer nur eintragen, wenn ein bestehendes Dokument übernommen wird.` : undefined} name="dok-nr" />
          <div className="sm:col-span-2">
            <span className="mb-1 block text-xs font-semibold text-slate-700">Wie entsteht der Inhalt? <span className="text-red-600">*</span></span>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3" role="radiogroup" aria-label="Wie entsteht der Inhalt?">
              {([['pruefkarte', 'Prüfkarte für die Maschine', 'Foto mit Pfeil, Soll und Toleranz, Prüfmittel, Intervall, Schutzausrüstung, Reaktion – sprachneutral für den Werker am Tablet oder als A4-Aushang.'], ['prozess', 'Prozess modellieren', 'Flussdiagramm zeichnen, Verantwortliche (RACI) zuweisen – das Dokument entsteht automatisch daraus.'], ['anleitung', 'Bildanleitung (Schritt für Schritt)', 'Fotos mit Pfeilen und Piktogrammen statt Textwüste – für Arbeitsanweisungen am Arbeitsplatz, am Tablet Schritt für Schritt.'], ['text', 'Als Text schreiben', 'Zweck, Geltungsbereich und Schritte als einfache Liste. Für kurze Anweisungen und Grundsatz-Dokumente.'], ['datei', 'Datei hochladen', 'Bestehende Word-, Excel- oder PDF-Datei. Zum Ändern auschecken, bearbeiten, als neue Revision hochladen.']] as const).map(([k, t, h]) => (
                <label key={k} className={cx('flex cursor-pointer items-start gap-2.5 rounded-xl border p-3', f.mode === k ? 'border-brand-600 bg-brand-50' : 'border-slate-300 bg-white')}>
                  <input type="radio" name="dok-mode" checked={f.mode === k} onChange={() => setF((x) => ({ ...x, mode: k, kind: k === 'pruefkarte' && !x.kind ? 'PA' : x.kind }))} className="mt-0.5 h-4 w-4 accent-brand-700" data-testid={`mode-${k}`} />
                  <span><span className="block text-sm font-semibold text-slate-900">{t}</span><span className="block text-xs text-slate-600">{h}</span></span>
                </label>
              ))}
            </div>
          </div>
          <TextField label="Prozess / Bereich" required={rq('process')} error={e('process')} value={f.process} onChange={(v) => set('process', v)} placeholder="z. B. Wareneingang, Montage" />
          <SelectField label="Verantwortlich für den Inhalt" required={rq('owner')} value={f.owner} options={people.includes(f.owner) || !f.owner ? people : [f.owner, ...people]} onChange={(v) => set('owner', v)} error={e('owner')} hint="Bekommt die regelmäßige Überprüfung als Aufgabe." />
          {f.kind === 'EXT' && <div className="sm:col-span-2"><TextField label="Herausgeber" required={rq('issuer')} value={f.issuer} onChange={(v) => set('issuer', v)} error={e('issuer')} placeholder="z. B. Kunde, Normungsinstitut, Lieferant" /></div>}
          <div className="sm:col-span-2">
            <span className="mb-1 block text-xs font-semibold text-slate-700">Wer muss das Dokument lesen und bestätigen?</span>
            <AudiencePicker value={f.audience} options={aud} onChange={(v) => set('audience', v)} />
          </div>
          <TextField label="Überprüfung alle … Monate" required type="number" min="1" max="60" value={f.reviewMonths} onChange={(v) => set('reviewMonths', v)} error={e('review')} hint="Üblich: 12 Monate. Die App erinnert die verantwortliche Person 30 Tage vorher." />
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
          <p className="text-xs text-slate-600">{f.kind ? (nr ? <>Wird angelegt als <b className="font-mono">{nr}</b>, Rev. 1, Status Entwurf.</> : <>Wird angelegt mit Nummer {pv?.text} (vergibt der Server beim Speichern), Rev. 1, Status Entwurf.</>) : 'Wähle zuerst die Dokumentart.'}</p>
          <div className="flex gap-2"><Btn variant="secondary" onClick={() => go('/dokumente')}>Abbrechen</Btn><Btn icon={<LuCheck />} onClick={save} data-testid="dok-create">Anlegen &amp; Inhalt bearbeiten</Btn></div>
        </div>
      </Card>
    </ToolFrame>
  );
}

function AudiencePicker({ value, options, onChange, disabled }: { value: string[]; options: { value: string; label: string }[]; onChange: (v: string[]) => void; disabled?: boolean }) {
  const all = value.length === 0;
  const opts = [...options, ...value.filter((v) => !options.some((o) => o.value === v)).map((v) => ({ value: v, label: v }))];
  const btn = (on: boolean) => cx('rounded-full border px-3 py-1.5 text-xs font-semibold disabled:cursor-not-allowed', on ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50');
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Zielgruppe" data-testid="audience">
      <button type="button" disabled={disabled} aria-pressed={all} onClick={() => onChange([])} className={btn(all)}>Alle Mitarbeitenden</button>
      {opts.map((o) => { const on = value.includes(o.value); return <button key={o.value} type="button" disabled={disabled} aria-pressed={on} onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])} className={btn(on)}>{o.label}</button>; })}
    </div>
  );
}

// =====================================================================================================
// Detail: gültige Fassung oder Entwurf
// =====================================================================================================
function Detail({ id, sub }: { id: string; sub?: string }) {
  const s = useStore((x) => x);
  const perm = usePerm();
  const d = (s.dokumente ?? []).find((x) => x.id === id);
  const me = useMemo(() => defaultMe(s), [s]);
  const [dlg, setDlg] = useState<null | 'neu' | 'zurueck' | 'reject' | 'review' | 'discard' | 'approve'>(null);
  const [selfOk, setSelfOk] = useState(false);
  const [hints, setHints] = useState<DokHint[]>([]);
  const [procSel, setProcSel] = useState<string | null>(null);
  const people = useMemo(() => personNames(s), [s]);
  const aud = useMemo(() => audienceOptions(s), [s]);
  const reqLevels = useRequiredLevels('document');
  const dep = useDeputies();
  const covers = useMemo(() => (dep.list ? representing(dep.list) : []), [dep.list]);
  const nrPending = useNrPending(id);   // Nummer kommt vom Server: bis dahin keine geschätzte Nummer zeigen

  if (!d) return <Empty>Dokument nicht gefunden. <Link to="/dokumente" className="font-semibold text-brand-700 underline">Zum Register</Link></Empty>;
  const v = validRev(d);
  const o = openRev(d);
  const st = dokState(d);
  // Melder sehen nur Gültiges, Leser zusätzlich Zurückgezogenes (Archiv)
  if (!perm.editDok && !v && !(perm.role === 'leser' && st === 'zurueckgezogen')) return <Empty>Dieses Dokument ist noch nicht freigegeben. <Link to="/dokumente" className="font-semibold text-brand-700 underline">Zum Register</Link></Empty>;
  const showDraft = !!o && perm.editDok && (sub === 'entwurf' || !v);
  const r = showDraft ? o! : v ?? latestRev(d);
  const edit = perm.editDok && r.status === 'entwurf';
  const blockers = r.status === 'entwurf' || r.status === 'in_pruefung' ? releaseBlockers(d, r, reqLevels) : [];
  const stats = readStats(s, d);
  const own = personKey(me) === personKey(r.createdBy);
  const deputyGuard = docApprovalGuard(own, covers);
  const status: Status = r.status === 'gueltig' ? 'freigegeben' : r.status === 'in_pruefung' ? 'in_pruefung' : r.status === 'entwurf' ? 'in_arbeit' : 'offen';
  const statusLabel = r.status === 'gueltig' ? `Gültig · Rev. ${r.rev}` : r.status === 'in_pruefung' ? `Rev. ${r.rev} in Prüfung` : r.status === 'entwurf' ? `Entwurf · Rev. ${r.rev}` : 'Zurückgezogen';
  const um = (p: Parameters<typeof actD.updateMeta>[1]) => actD.updateMeta(d.id, p);
  const ur = (p: Parameters<typeof actD.updateRev>[1]) => actD.updateRev(d.id, p);
  const metaEdit = perm.editDok && st !== 'zurueckgezogen';

  const applyHint = (h: DokHint) => {
    if (!h.apply || !edit) return;
    if ('steps' in h.apply) actD.setSteps(d.id, [...r.steps, ...h.apply.steps], `${h.apply.steps.length} Schritte aus KI-Vorschlag übernommen`);
    else ur({ [h.apply.field]: h.apply.value });
    act.logAI('dok', d.id, d.nr, `${h.title} übernommen`);
    setHints((l) => l.filter((x) => x.id !== h.id));
    toast('KI-Vorschlag übernommen – bitte fachlich prüfen und Lücken („__“) ausfüllen.');
  };

  return (
    <ToolFrame title={`${nrPending ? 'Nummer wird vergeben …' : d.nr} · ${d.title || '(ohne Titel)'}`} icon={<LuFiles />} subtitle={<span className="flex flex-wrap items-center gap-2"><KindTag k={d.kind} />{d.process && <span>{d.process}</span>}<span>· verantwortlich {d.owner || '–'}</span></span>}
      steps={STEPS_DOC} status={status} statusLabel={statusLabel} back={{ to: '/dokumente', label: 'Zurück zum Register' }}
      onExport={() => go(openTo(d, r))} exportLabel="Öffnen / als PDF exportieren"
      audit={{ type: 'dok', id: d.id }}
      banner={<>
        {v && o && perm.editDok && (
          <div className="no-print flex flex-wrap items-center gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900" data-testid="dok-switch">
            <span className="min-w-0 flex-1"><b>Rev. {o.rev} ist {o.status === 'in_pruefung' ? 'in Prüfung' : 'in Arbeit'}</b> (von {o.createdBy}). Gültig bleibt Rev. {v.rev}, bis die neue Fassung freigegeben ist.</span>
            <Link to={`/dokumente/${d.id}`} className={cx('rounded-full border px-3 py-1.5 font-semibold', !showDraft ? 'border-amber-700 bg-amber-700 text-white' : 'border-amber-400 bg-white text-amber-900')}>Gültige Rev. {v.rev}</Link>
            <Link to={`/dokumente/${d.id}/entwurf`} className={cx('rounded-full border px-3 py-1.5 font-semibold', showDraft ? 'border-amber-700 bg-amber-700 text-white' : 'border-amber-400 bg-white text-amber-900')} data-testid="to-draft">Entwurf Rev. {o.rev}</Link>
          </div>
        )}
        {v && o && !perm.editDok && <Notice kind="info">Dieses Dokument wird gerade überarbeitet. Bis zur Freigabe der neuen Fassung gilt Rev. {v.rev} unverändert.</Notice>}
        {st === 'zurueckgezogen' && <Notice kind="err"><b>Zurückgezogen am {fmtDate(d.withdrawnAt)}</b> von {d.withdrawnBy}: {d.withdrawReason} – Dieses Dokument ist ungültig und steht nur noch im Archiv.</Notice>}
        {r.status === 'in_pruefung' && <LockBanner>Rev. {r.rev} wurde am {fmtDate(r.submittedAt)} von {r.submittedBy} zur Prüfung eingereicht und ist bis zur Entscheidung gesperrt.</LockBanner>}
        {r.status === 'gueltig' && mustRead(s, d, me) && (
          <div className="no-print flex flex-wrap items-center gap-3 rounded-2xl border border-brand-200 bg-brand-50 px-3.5 py-3 text-sm text-brand-900" data-testid="read-box">
            <LuBookOpenCheck className="shrink-0 text-xl" aria-hidden />
            <span className="min-w-0 flex-1"><b>Bitte lesen und bestätigen</b> (bis {fmtDate(readDue(r))}).{r.changeReason && <> Geändert in Rev. {r.rev}: {r.changeReason}</>}</span>
            <Btn variant="success" icon={<LuCheck />} onClick={() => { if (actD.confirmRead(d.id)) toast('Danke – deine Lesebestätigung ist protokolliert.'); }} data-testid="read-confirm">Gelesen und verstanden</Btn>
          </div>
        )}
      </>}
      ai={d.mode === 'pruefkarte' ? <PkSide d={d} r={r} edit={edit} /> : d.mode === 'anleitung' && perm.editDok ? <GuideSide d={d} r={r} edit={edit} /> : perm.editDok && d.mode === 'prozess' && (r.status === 'entwurf' || r.status === 'in_pruefung') ? <ProcAiCard d={d} r={r} edit={edit} onPick={setProcSel} /> : perm.editDok && (r.status === 'entwurf' || r.status === 'in_pruefung') ? (
        <Card tone="ai" title="Hinweise: Dokument" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600">regelbasiert</span>}>
          <p className="mb-3 text-xs text-slate-600">Vorschläge sind <b>Entwürfe</b>. Erst mit „Prüfen &amp; übernehmen“ landen sie im Dokument. Lücken sind mit „__“ markiert.</p>
          <div className="flex flex-col gap-2">
            {d.mode === 'text' && <Btn variant="soft" icon={<LuSparkles />} className="!justify-start" disabled={!edit} onClick={() => setHints(suggestOutline(d, r))} data-testid="ai-outline">Gliederung vorschlagen</Btn>}
            <Btn variant="soft" icon={<LuSparkles />} className="!justify-start" onClick={() => setHints(reviewDoc(s, d, r))} data-testid="ai-review">Dokument prüfen</Btn>
          </div>
          {hints.length > 0 && (
            <ul className="mt-3 space-y-3" aria-label="KI-Vorschläge">
              {hints.map((h) => (
                <li key={h.id} data-suggestion className="rounded-lg border-2 border-dashed border-amber-300 bg-amber-50/60 p-3">
                  <div className="mb-1 flex flex-wrap items-center gap-2">{h.apply ? <AiTag /> : <span className="rounded bg-amber-200 px-1.5 py-0.5 text-xs font-extrabold uppercase tracking-wide text-amber-900">KI-Hinweis</span>}<span className="text-xs font-semibold text-slate-600">{h.title}</span></div>
                  <p className="whitespace-pre-wrap text-sm text-slate-800">{h.text}</p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {h.apply && <Btn small variant="success" icon={<LuCheck />} disabled={!edit} onClick={() => applyHint(h)} data-testid="ai-apply">Prüfen &amp; übernehmen</Btn>}
                    <Btn small variant="secondary" icon={<LuX />} onClick={() => setHints((l) => l.filter((x) => x.id !== h.id))}>{h.apply ? 'Verwerfen' : 'Ausblenden'}</Btn>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : undefined}>

      {/* ---------- Stammdaten ---------- */}
      <Card title="Stammdaten" icon={<LuFiles />} right={<span className="font-mono text-xs font-bold text-slate-600">{d.nr} · Rev. {revLabel(d, r)}</span>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><TextField label="Titel" required value={d.title} disabled={!edit} onCommit={(x) => (x.trim().length >= 4 ? um({ title: x }) : toast('Titel zu kurz.', 'warn'))} hint={metaEdit && !edit ? 'Der Titel gehört zum Inhalt – ändern über eine neue Revision.' : undefined} /></div>
          <SelectField label="Dokumentart" required value={d.kind} disabled={!edit || d.revisions.length > 1} options={KINDS.map((k) => ({ value: k, label: kindOption(k) }))} onCommit={(x) => x && um({ kind: x as DokKind })} hint={DOK_KIND_HINT[d.kind]} />
          <TextField label="Prozess / Bereich" required={isRequired(reqLevels, 'process')} value={d.process} disabled={!metaEdit} onCommit={(x) => um({ process: x })} />
          <SelectField label="Verantwortlich für den Inhalt" required={isRequired(reqLevels, 'owner')} value={d.owner} disabled={!metaEdit} options={people.includes(d.owner) || !d.owner ? people : [d.owner, ...people]} onCommit={(x) => x && um({ owner: x })} />
          <TextField label="Überprüfung alle … Monate" required type="number" min="1" max="60" value={String(d.reviewMonths)} disabled={!metaEdit} onCommit={(x) => (Number(x) >= 1 && Number(x) <= 60 ? um({ reviewMonths: Math.round(Number(x)) }) : toast('Bitte 1 bis 60 Monate eintragen.', 'warn'))} />
          {d.kind === 'EXT' && <TextField label="Herausgeber" required={isRequired(reqLevels, 'issuer')} value={d.issuer} disabled={!metaEdit} onCommit={(x) => um({ issuer: x })} />}
          {d.kind === 'EXT' && <TextField label="Ausgabe des Herausgebers" value={r.extVersion} disabled={!edit} onCommit={(x) => ur({ extVersion: x })} placeholder="z. B. B oder 2026-03" hint="Stand, den der Herausgeber selbst angibt." />}
          <div className="sm:col-span-2">
            <span className="mb-1 block text-xs font-semibold text-slate-700">Wer muss lesen und bestätigen?</span>
            {metaEdit ? <AudiencePicker value={d.audience} options={aud} onChange={(x) => um({ audience: x })} /> : <p className="text-sm text-slate-800">{audienceLabel(d, getState())}</p>}
          </div>
        </div>
      </Card>

      {/* ---------- Änderungsgrund ---------- */}
      {r.rev > 1 && (
        <Card title={`Was ist in Rev. ${r.rev} neu?`} icon={<LuHistory />}>
          <TextField label="Änderungsgrund" required multiline rows={2} value={r.changeReason} disabled={!edit} onCommit={(x) => ur({ changeReason: x })} error={edit && r.changeReason.trim().length < 10 && 'Was wurde geändert und warum? (mindestens 10 Zeichen)'} />
        </Card>
      )}

      {/* ---------- Inhalt ---------- */}
      {d.mode === 'pruefkarte' ? <><PkEditor d={d} r={r} edit={edit} /><PkResults d={d} r={r} /></> : d.mode === 'anleitung' ? <GuideEditor d={d} r={r} edit={edit} /> : d.mode === 'datei' ? <FileCard d={d} r={r} edit={edit} /> : d.mode === 'prozess' ? <ProcEditor d={d} r={r} edit={edit} sel={procSel} setSel={setProcSel} /> : <TextContent d={d} r={r} edit={edit} whoOptions={Array.from(new Set([...aud.map((a) => a.label), 'QM-Leitung', 'Ersteller', 'Alle Mitarbeitenden']))} />}

      {/* ---------- Freigabe-Weg ---------- */}
      {perm.editDok && (r.status === 'entwurf' || r.status === 'in_pruefung') && (
        <Card title="Prüfung und Freigabe" icon={<LuSend />}>
          {blockers.length > 0 ? (
            <Notice kind="warn"><b>Vor dem Einreichen noch nötig:</b><ul className="mt-1 list-disc pl-4" data-testid="dok-blockers">{blockers.map((b) => <li key={b}>{b}</li>)}</ul></Notice>
          ) : <Notice kind="ok">Alle Pflichtangaben sind vollständig.{r.status === 'entwurf' ? ' Der Entwurf kann eingereicht werden.' : ''}</Notice>}
          <ol className="mt-3 flex flex-wrap gap-2 text-xs" aria-label="Weg zur Freigabe">
            {([['entwurf', '1 · Entwurf'], ['in_pruefung', '2 · In Prüfung'], ['gueltig', '3 · Gültig']] as const).map(([k, label]) => <li key={k} className={cx('rounded-full border px-3 py-1 font-semibold', r.status === k ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-600')}>{label}</li>)}
          </ol>
          <div className="mt-4 flex flex-wrap gap-2">
            {r.status === 'entwurf' && <Btn icon={<LuSend />} disabled={blockers.length > 0} onClick={() => { if (actD.submit(d.id)) toast('Zur Prüfung eingereicht – die QM-Leitung kann jetzt freigeben.'); }} data-testid="dok-submit">Zur Prüfung einreichen</Btn>}
            {r.status === 'entwurf' && <Btn variant="danger" icon={<LuTrash2 />} onClick={() => setDlg('discard')} data-testid="dok-discard">Entwurf verwerfen</Btn>}
            {r.status === 'in_pruefung' && perm.approve && <Btn variant="success" icon={<LuCheck />} disabled={blockers.length > 0} onClick={() => { setSelfOk(false); setDlg('approve'); }} data-testid="dok-approve">Freigeben</Btn>}
            {r.status === 'in_pruefung' && (perm.approve || own) && <Btn variant="secondary" icon={<LuUndo2 />} onClick={() => setDlg('reject')} data-testid="dok-reject">{perm.approve ? 'Zurück an den Ersteller' : 'Einreichung zurückziehen'}</Btn>}
            {r.status === 'in_pruefung' && !perm.approve && <p className="self-center text-xs text-slate-600">Die Freigabe erteilt die QM-Leitung.</p>}
          </div>
        </Card>
      )}

      {/* ---------- Gültige Fassung: Lenkung ---------- */}
      {r.status === 'gueltig' && (
        <Card title="Gültigkeit und Überprüfung" icon={<LuCalendarCheck />}>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            <div><dt className="text-xs font-semibold text-slate-600">Gültig ab</dt><dd>{fmtDate(r.validFrom)} · freigegeben von {r.approvedBy}{r.selfApproved ? ' (ohne Vier-Augen-Prinzip)' : ''}</dd></div>
            <div><dt className="text-xs font-semibold text-slate-600">Nächste Überprüfung</dt><dd className={cx(reviewDue(d) && 'font-semibold text-red-700')}>{fmtDate(d.nextReview)}{reviewDue(d) ? ` – seit ${-(reviewDays(d) ?? 0)} Tagen überfällig` : ''}{d.lastReviewAt ? ` · zuletzt überprüft ${fmtDate(d.lastReviewAt)} von ${d.lastReviewBy}` : ''}</dd></div>
            <div className="sm:col-span-2"><dt className="text-xs font-semibold text-slate-600">Integritätsnachweis</dt><dd className="break-all font-mono text-xs text-slate-700">SHA-256 {r.hash}</dd></div>
          </dl>
          {perm.editDok && (
            <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
              {!o && <Btn icon={<LuPencil />} onClick={() => setDlg('neu')} data-testid="dok-edit">{d.mode === 'datei' ? 'Auschecken & bearbeiten (neue Revision)' : 'Bearbeiten (neue Revision)'}</Btn>}
              {o && <Btn icon={<LuPencil />} onClick={() => go(`/dokumente/${d.id}/entwurf`)}>Zum Entwurf Rev. {o.rev}</Btn>}
              <Btn variant="secondary" icon={<LuCalendarCheck />} onClick={() => setDlg('review')} data-testid="dok-review">Überprüft: unverändert gültig</Btn>
              {perm.approve && !o && <Btn variant="danger" icon={<LuBan />} onClick={() => setDlg('zurueck')} data-testid="dok-withdraw">Zurückziehen</Btn>}
            </div>
          )}
        </Card>
      )}
      {st === 'zurueckgezogen' && perm.editDok && !o && (
        <Card title="Wieder in Kraft setzen?" icon={<LuPencil />}>
          <p className="text-sm text-slate-700">Ein zurückgezogenes Dokument wird über eine neue Revision wieder gültig – mit Änderungsgrund, Prüfung und Freigabe.</p>
          <div className="mt-3"><Btn icon={<LuPencil />} onClick={() => setDlg('neu')}>Neue Revision beginnen</Btn></div>
        </Card>
      )}

      {/* ---------- Was ist neu? (AP 5b) ---------- */}
      {r.status === 'gueltig' && <WhatsNew d={d} r={r} />}
      <PdfCompareCard d={d} r={r} />

      {/* ---------- Lesebestätigungen ---------- */}
      {r.status === 'gueltig' && <ReadCard d={d} r={r} me={me} />}

      {/* ---------- Revisionen ---------- */}
      {(perm.editDok || perm.role === 'leser') && (
        <Card title="Revisionen" icon={<LuHistory />} right={<Link to="/dokumente/archiv" className="no-print text-xs font-semibold text-brand-700 hover:underline">Zum Archiv</Link>}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-sm" data-testid="dok-revs">
              <thead><tr className="border-b border-slate-200"><th className={TH}>Rev.</th><th className={TH}>Status</th><th className={TH}>Galt von – bis</th><th className={TH}>Änderung</th><th className={TH}>Erstellt / freigegeben</th><th className={cx(TH, 'no-print text-right')}>Aktionen</th></tr></thead>
              <tbody>
                {d.revisions.filter((x) => perm.editDok || (x.status !== 'entwurf' && x.status !== 'in_pruefung')).slice().sort((a, b) => b.rev - a.rev).map((x) => (
                  <tr key={x.rev} className={cx('border-b border-slate-100', x.rev === r.rev && 'bg-brand-50/50')}>
                    <td className={cx(TD, 'font-semibold')}>{revLabel(d, x)}</td>
                    <td className={TD}><Chip tone={x.status === 'gueltig' ? 'green' : x.status === 'in_pruefung' ? 'amber' : x.status === 'zurueckgezogen' ? 'red' : 'slate'}>{DOK_REV_LABEL[x.status]}</Chip></td>
                    <td className={cx(TD, 'whitespace-nowrap')}>{x.validFrom ? `${fmtDate(x.validFrom)} – ${x.validUntil ? fmtDate(x.validUntil) : 'heute'}` : '–'}</td>
                    <td className={cx(TD, 'max-w-[260px] text-slate-700')}>{x.changeReason || (x.rev === 1 ? 'Erstausgabe' : '–')}</td>
                    <td className={cx(TD, 'text-xs text-slate-700')}>{x.createdBy}{x.approvedBy ? <> / {x.approvedBy}</> : ''}</td>
                    <td className={cx(TD, 'no-print')}><RowActions d={d} r={x} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* ---------- Dialoge ---------- */}
      {dlg === 'neu' && <ReasonDialog title={d.mode === 'datei' ? 'Auschecken und neue Revision beginnen' : 'Neue Revision beginnen'} label="Änderungsgrund" min={10} confirm="Entwurf anlegen" onClose={() => setDlg(null)}
        intro={<>Es entsteht <b>Rev. {Math.max(...d.revisions.map((x) => x.rev)) + 1}</b> als Entwurf.{v ? <> Rev. {v.rev} bleibt gültig, bis die neue Fassung freigegeben ist.</> : ''}{d.mode === 'datei' ? ' Lade danach die Datei herunter, bearbeite sie und lade sie im Entwurf wieder hoch.' : ''}</>}
        onOk={(x) => { if (actD.newRevision(d.id, x)) { toast('Entwurf angelegt.'); go(`/dokumente/${d.id}/entwurf`); } }} />}
      {dlg === 'zurueck' && <ReasonDialog title="Dokument zurückziehen" label="Begründung" min={10} confirm="Zurückziehen" danger onClose={() => setDlg(null)}
        intro={<>Das Dokument gilt ab sofort nicht mehr und steht mit dem Stempel <b>UNGÜLTIG</b> im Archiv. Es wird nichts gelöscht.</>} onOk={(x) => { if (actD.withdraw(d.id, x)) toast('Dokument zurückgezogen und im Archiv.'); }} />}
      {dlg === 'reject' && <ReasonDialog title={perm.approve ? 'Zurück an den Ersteller' : 'Einreichung zurückziehen'} label="Was ist zu korrigieren?" min={5} confirm="Zurückgeben" onClose={() => setDlg(null)}
        intro="Der Entwurf wird wieder bearbeitbar. Der Grund steht im Audit-Trail." onOk={(x) => { actD.reject(d.id, x); toast('Zurück im Entwurf.'); }} />}
      {dlg === 'review' && (
        <ReviewDialog d={d} onClose={() => setDlg(null)} />
      )}
      {dlg === 'discard' && (
        <Dialog label="Entwurf verwerfen" onClose={() => setDlg(null)}>
          <h2 className="pr-8 text-lg font-semibold text-slate-900">Entwurf Rev. {r.rev} verwerfen?</h2>
          <p className="mt-1 text-sm text-slate-600">{d.revisions.length === 1 ? <>Das Dokument wurde noch nie freigegeben. Mit dem Entwurf wird auch <b>{d.nr}</b> entfernt. Das kann nicht rückgängig gemacht werden.</> : <>Alle Änderungen dieses Entwurfs gehen verloren. Rev. {v?.rev} bleibt unverändert gültig. Das kann nicht rückgängig gemacht werden.</>}</p>
          <div className="mt-4 flex flex-wrap justify-end gap-2"><Btn variant="secondary" onClick={() => setDlg(null)}>Abbrechen</Btn><Btn variant="danger" icon={<LuTrash2 />} data-testid="discard-ok" onClick={() => { const res = actD.discardDraft(d.id); setDlg(null); if (res === 'doc') { toast('Entwurf verworfen.'); go('/dokumente'); } else if (res) { toast('Entwurf verworfen.'); go(`/dokumente/${d.id}`); } }}>Verwerfen</Btn></div>
        </Dialog>
      )}
      {dlg === 'approve' && (
        <Dialog label="Dokument freigeben" onClose={() => setDlg(null)}>
          <h2 className="pr-8 text-lg font-semibold text-slate-900">{d.nr} Rev. {r.rev} freigeben?</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
            <li>Rev. {r.rev} wird <b>ab heute gültig</b> und mit SHA-256 versiegelt.</li>
            {v && <li>Rev. {v.rev} wird ungültig und wandert ins Archiv.</li>}
            <li>{readers_text(stats.total, d)}</li>
          </ul>
          {deputyGuard.blocked && <p className="mt-3 rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-900" role="alert" data-testid="approve-deputy-block">{deputyGuard.message}</p>}
          {own && !deputyGuard.blocked && (
            <label className="mt-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
              <input type="checkbox" checked={selfOk} onChange={(e) => setSelfOk(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#b45309]" data-testid="self-ok" />
              <span><b>Du hast diese Fassung selbst erstellt.</b> Üblich ist das Vier-Augen-Prinzip. Ich gebe trotzdem frei, weil keine zweite Person zur Verfügung steht – das wird im Audit-Trail vermerkt.</span>
            </label>
          )}
          <div className="mt-4 flex flex-wrap justify-end gap-2"><Btn variant="secondary" onClick={() => setDlg(null)}>Abbrechen</Btn><Btn variant="success" icon={<LuCheck />} disabled={deputyGuard.blocked || (own && !selfOk)} data-testid="approve-ok" onClick={() => { if (actD.approve(d.id, selfOk)) { setDlg(null); toast(`${d.nr} Rev. ${r.rev} ist jetzt gültig.`); go(`/dokumente/${d.id}`); } }}>Freigeben</Btn></div>
        </Dialog>
      )}
    </ToolFrame>
  );
}
const readers_text = (n: number, d: Dokument) => (n > 0 ? `${n} ${n === 1 ? 'Person muss' : 'Personen müssen'} die neue Fassung bestätigen – mit Konto als Aufgabe, ohne Konto über die Unterweisung (${audienceLabel(d, getState())}).` : 'In der Zielgruppe ist noch niemand angelegt (Benutzerkonto oder Mitarbeiter/in) – es entsteht keine Lese-Aufgabe.');

function ReviewDialog({ d, onClose }: { d: Dokument; onClose: () => void }) {
  const [note, setNote] = useState('');
  return (
    <Dialog label="Überprüfung bestätigen" onClose={onClose}>
      <h2 className="pr-8 text-lg font-semibold text-slate-900">Ist {d.nr} noch aktuell?</h2>
      <p className="mt-1 text-sm text-slate-600">Bestätige nur, wenn der Inhalt weiterhin stimmt. Sonst abbrechen und eine neue Revision beginnen. Der nächste Termin wird in {d.reviewMonths} Monaten gesetzt.</p>
      <div className="mt-3"><TextField label="Bemerkung (optional)" value={note} onChange={setNote} placeholder="z. B. mit dem Wareneingang durchgesprochen" /></div>
      <div className="mt-4 flex flex-wrap justify-end gap-2"><Btn variant="secondary" onClick={onClose}>Abbrechen</Btn><Btn variant="success" icon={<LuCalendarCheck />} data-testid="review-ok" onClick={() => { actD.confirmReview(d.id, note); toast('Überprüfung protokolliert, neuer Termin gesetzt.'); onClose(); }}>Unverändert gültig</Btn></div>
    </Dialog>
  );
}

// ---------- Inhalt: in der App geschrieben ----------
function StepInput({ value, label, onCommit, disabled, list, placeholder, error, multi }: { value: string; label: string; onCommit: (v: string) => void; disabled?: boolean; list?: string; placeholder?: string; error?: boolean; multi?: boolean }) {
  const [v, setV] = useState(value);
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setV(value); }, [value]);
  const common = {
    'aria-label': label, value: v, disabled, placeholder, onFocus: () => { focused.current = true; }, onChange: (e: { target: { value: string } }) => setV(e.target.value), onBlur: () => { focused.current = false; if (v !== value) onCommit(v); },
    className: cx('w-full rounded-lg border bg-white px-2.5 py-2 text-sm text-slate-900 placeholder:text-slate-500 disabled:bg-slate-50 disabled:text-slate-700', error ? 'border-red-400' : 'border-slate-300'),
  };
  return multi ? <textarea {...common} rows={Math.min(4, Math.max(1, Math.ceil(v.length / 48)))} className={common.className + ' resize-y'} /> : <input {...common} list={list} />;
}

function TextContent({ d, r, edit, whoOptions }: { d: Dokument; r: DokRevision; edit: boolean; whoOptions: string[] }) {
  const ur = (p: Parameters<typeof actD.updateRev>[1]) => actD.updateRev(d.id, p);
  const setSteps = (steps: DokStep[], what: string) => actD.setSteps(d.id, steps, what);
  const patch = (i: number, k: 'text' | 'who' | 'note', val: string) => setSteps(r.steps.map((x, j) => (j === i ? { ...x, [k]: val } : x)), `Schritt ${i + 1} · ${k === 'text' ? 'Was' : k === 'who' ? 'Wer' : 'Hinweis'}: „${val.slice(0, 60)}“`);
  const move = (i: number, dir: -1 | 1) => { const a = r.steps.slice(); const j = i + dir; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; setSteps(a, `Schritt ${i + 1} nach ${dir < 0 ? 'oben' : 'unten'} verschoben`); };
  const must = needsSteps(d.kind);
  const reqLevels = useRequiredLevels('document');
  const scopeReq = isRequired(reqLevels, 'scope', 'abschliessen');
  return (
    <>
      <Card title="Zweck und Geltungsbereich" icon={<LuFiles />}>
        <div className="grid gap-3">
          <TextField label="Zweck" required multiline rows={2} value={r.purpose} disabled={!edit} onCommit={(x) => ur({ purpose: x })} placeholder="Wozu gibt es dieses Dokument? Was soll es sicherstellen?" error={edit && r.purpose.trim().length < 10 && 'Pflichtfeld (mindestens 10 Zeichen)'} />
          <TextField label="Geltungsbereich" required={scopeReq} multiline rows={2} value={r.scope} disabled={!edit} onCommit={(x) => ur({ scope: x })} placeholder="Für wen und wo gilt es? (Abteilung, Arbeitsplatz, Produkt)" error={edit && scopeReq && r.scope.trim().length < 3 && 'Pflichtfeld (mindestens 3 Zeichen) – wird von der Firma beim Abschließen verlangt'} />
        </div>
      </Card>
      <Card title={`Ablauf${must ? '' : ' (optional)'}`} icon={<LuFiles />} right={<span className="text-xs text-slate-600">{r.steps.length} {r.steps.length === 1 ? 'Schritt' : 'Schritte'}</span>}>
        <datalist id="dok-who">{whoOptions.map((w) => <option key={w} value={w} />)}</datalist>
        {r.steps.length === 0 ? <Empty>{edit ? 'Noch kein Schritt. Füge den ersten hinzu oder nutze „Gliederung vorschlagen“ rechts.' : 'Kein Ablauf hinterlegt.'}</Empty> : (
          <ol className="space-y-2" data-testid="dok-steps">
            {r.steps.map((x, i) => (
              <li key={x.id} className="rounded-2xl border border-slate-200 bg-slate-50/60 p-2.5">
                <div className="flex items-start gap-2">
                  <span className="mt-1.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-700 text-xs font-bold text-white" aria-hidden>{i + 1}</span>
                  <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[minmax(0,1fr)_200px]">
                    <StepInput label={`Schritt ${i + 1}: Was ist zu tun?`} value={x.text} disabled={!edit} onCommit={(val) => patch(i, 'text', val)} multi placeholder="Was ist zu tun?" error={edit && !x.text.trim()} />
                    <StepInput label={`Schritt ${i + 1}: Wer führt aus?`} value={x.who} disabled={!edit} onCommit={(val) => patch(i, 'who', val)} placeholder="Wer?" list="dok-who" error={edit && !!x.text.trim() && !x.who.trim()} />
                    <div className="sm:col-span-2"><StepInput label={`Schritt ${i + 1}: Hinweis oder Prüfmerkmal`} value={x.note} disabled={!edit} onCommit={(val) => patch(i, 'note', val)} multi placeholder="Hinweis, Prüfmerkmal oder was bei Abweichung zu tun ist (optional)" /></div>
                  </div>
                  {edit && (
                    <div className="flex shrink-0 flex-col gap-1">
                      <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Schritt ${i + 1} nach oben`} className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40"><LuArrowUp aria-hidden /></button>
                      <button type="button" onClick={() => move(i, 1)} disabled={i === r.steps.length - 1} aria-label={`Schritt ${i + 1} nach unten`} className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40"><LuArrowDown aria-hidden /></button>
                      <button type="button" onClick={() => setSteps(r.steps.filter((_, j) => j !== i), `Schritt ${i + 1} entfernt: „${x.text.slice(0, 60)}“`)} aria-label={`Schritt ${i + 1} entfernen`} className="rounded-lg border border-red-200 bg-white p-1.5 text-red-700 hover:bg-red-50"><LuTrash2 aria-hidden /></button>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
        {edit && <div className="mt-3"><Btn variant="soft" icon={<LuPlus />} onClick={() => setSteps([...r.steps, newStep()], `Schritt ${r.steps.length + 1} hinzugefügt`)} data-testid="step-add">Schritt hinzufügen</Btn></div>}
      </Card>
      <Card title="Weitere Festlegungen und Verweise" icon={<LuFiles />}>
        <div className="grid gap-3">
          <TextField label={must ? 'Weitere Festlegungen (optional)' : 'Inhalt'} multiline rows={must ? 3 : 8} value={r.body} disabled={!edit} onCommit={(x) => ur({ body: x })} placeholder={must ? 'Sicherheit, Begriffe, Sonderfälle …' : 'Text des Dokuments'} />
          <TextField label="Mitgeltende Unterlagen" value={r.related} disabled={!edit} onCommit={(x) => ur({ related: x })} placeholder="z. B. FB-021 Prüfprotokoll Wareneingang" />
        </div>
      </Card>
    </>
  );
}

// ---------- Inhalt: hochgeladene Datei ----------
function FileCard({ d, r, edit }: { d: Dokument; r: DokRevision; edit: boolean }) {
  const perm = usePerm();
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const v = validRev(d);
  const unchanged = edit && !!r.file && !!v && v.rev !== r.rev && v.file?.id === r.file.id;
  const pick = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    if (await actD.attachFile(d.id, file)) toast('Datei gespeichert und mit SHA-256 gesichert.');
    setBusy(false);
    if (input.current) input.current.value = '';
  };
  return (
    <Card title="Datei" icon={<LuPaperclip />}>
      <div className="grid gap-3">
        <TextField label="Kurzbeschreibung" multiline rows={2} value={r.purpose} disabled={!edit} onCommit={(x) => actD.updateRev(d.id, { purpose: x })} placeholder="Wozu dient das Dokument? Was ist beim Verwenden zu beachten?" />
        {r.file ? (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3" data-testid="dok-file">
            <LuPaperclip className="shrink-0 text-xl text-brand-700" aria-hidden />
            <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold text-slate-900">{r.file.name}</div><div className="break-all text-xs text-slate-600">{fmtSize(r.file.size)} · SHA-256 {r.file.sha256.slice(0, 24)}…</div></div>
            <Btn small variant="secondary" icon={<LuDownload />} onClick={() => void download(d, r)} data-testid="file-download">Herunterladen</Btn>
          </div>
        ) : <Empty>Noch keine Datei hochgeladen.</Empty>}
        {r.file && <TextLayerBlock d={d} r={r} canEdit={perm.editDok} />}
        {unchanged && <Notice kind="warn">Im Entwurf liegt noch die <b>gültige Datei aus Rev. {v!.rev}</b>. Herunterladen, bearbeiten und die geänderte Datei hier hochladen.</Notice>}
        {edit && (
          <div>
            <input ref={input} type="file" id="dok-file-input" accept={UPLOAD_ACCEPT} className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} data-testid="file-input" />
            <label htmlFor="dok-file-input" className={cx('inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold', busy ? 'bg-slate-300 text-white' : 'bg-brand-600 text-white hover:bg-brand-700')}><LuUpload aria-hidden /> {busy ? 'Wird gespeichert …' : r.file ? 'Geänderte Datei hochladen' : 'Datei hochladen'}</label>
            <p className="mt-1.5 text-xs text-slate-600">Word, Excel, PDF oder Bild (JPG, PNG, WebP), höchstens {fmtSize(MAX_FILE)}. {backendOf('dateien') === 'supabase' ? 'Die Datei liegt im gesicherten Speicher der Firma (unveränderlich, mit SHA-256) und ist auf allen Geräten abrufbar.' : 'Im Prototyp liegt die Datei nur im Speicher dieses Browsers und ist nicht in der Datensicherung enthalten.'}</p>
          </div>
        )}
      </div>
    </Card>
  );
}

// =====================================================================================================
// Druckansicht / PDF – auch für Fassungen aus dem Archiv (Stempel UNGÜLTIG)
// =====================================================================================================
export function DokPrint({ id, rev }: { id: string; rev?: string }) {
  const perm = usePerm();
  const d = useStore((s) => (s.dokumente ?? []).find((x) => x.id === id));
  if (!d) return <Empty>Dokument nicht gefunden.</Empty>;
  const r = (rev ? revOf(d, Number(rev)) : undefined) ?? validRev(d) ?? openRev(d) ?? latestRev(d);
  const archived = r.status === 'ersetzt' || r.status === 'zurueckgezogen';
  let secNo = 0; const nx = () => String(++secNo);   // Abschnittsnummern ohne Lücke, auch wenn optionale Abschnitte fehlen
  const open = r.status === 'entwurf' || r.status === 'in_pruefung';
  if (open && !perm.editDok) return <Empty>Diese Fassung ist noch nicht freigegeben.</Empty>;
  if (archived && !perm.editDok && perm.role !== 'leser') return <Empty>Diese Fassung ist ungültig und steht nur im Archiv. <Link to={`/dokumente/${d.id}`} className="font-semibold text-brand-700 underline">Zur gültigen Fassung</Link></Empty>;
  const history = d.revisions.filter((x) => x.rev <= r.rev && x.validFrom).sort((a, b) => a.rev - b.rev);
  const T = 'border border-slate-300 px-2 py-1 align-top';
  const H = 'border border-slate-300 bg-slate-100 px-2 py-1 text-left text-[10px] font-semibold uppercase tracking-wide text-slate-600';
  return (
    <PrintDoc docType={kindLabel(d.kind)} docNo={d.nr} title={d.title} subtitle={d.process || undefined} rev={revLabel(d, r)}
      status={open ? (r.status === 'in_pruefung' ? 'in_pruefung' : 'entwurf') : 'freigegeben'} voidLabel={archived ? (r.status === 'ersetzt' ? 'UNGÜLTIG – ERSETZT' : 'UNGÜLTIG – ZURÜCKGEZOGEN') : undefined}
      created={{ by: r.createdBy, at: r.createdAt }} released={r.approvedAt ? { by: r.approvedBy, at: r.approvedAt, hash: r.hash } : null} validFrom={r.validFrom}
      back={{ to: archived ? '/dokumente/archiv' : `/dokumente/${d.id}${open ? '/entwurf' : ''}`, label: archived ? 'Zurück zum Archiv' : 'Zurück zum Dokument' }}
      toolbar={r.file ? <Btn variant="secondary" icon={<LuDownload />} onClick={() => void download(d, r)}>Datei herunterladen</Btn> : undefined}
      meta={[['Dokumentart', `${d.kind} · ${kindLabel(d.kind)}`], ['Prozess / Bereich', d.process || '–'], ['Verantwortlich', d.owner || '–'], ['Gilt für', audienceLabel(d, getState())],
        archived ? ['Gültig bis', fmtDate(r.validUntil)] : ['Nächste Überprüfung', r.status === 'gueltig' ? fmtDate(d.nextReview) : '–'], ['Überprüfung', `alle ${d.reviewMonths} Monate`],
        ...(d.kind === 'EXT' ? [['Herausgeber', d.issuer || '–'], ['Ausgabe des Herausgebers', r.extVersion || '–']] as [string, ReactNode][] : [])]}
      signatures={[{ role: 'Erstellt', name: r.createdBy, at: r.createdAt }, { role: 'Geprüft und freigegeben', name: r.approvedBy, at: r.approvedAt, electronic: !!r.approvedAt }]}>
      {archived && <div className="avoid-break mb-4 rounded border-2 border-red-500 bg-red-50 p-2.5 text-[11.5px] font-semibold text-red-800" data-testid="void-box">UNGÜLTIG seit {fmtDate(r.validUntil)} – {r.status === 'ersetzt' ? 'durch eine neuere Revision ersetzt' : `zurückgezogen: ${d.withdrawReason}`}. Diese Fassung dient nur dem Nachweis und darf nicht mehr angewendet werden.</div>}
      {r.rev > 1 && r.changeReason && <DocSection title={`Änderung gegenüber Rev. ${r.rev - 1}`}><p className="whitespace-pre-wrap">{r.changeReason}</p></DocSection>}
      {d.mode === 'datei' ? (
        <>
          {r.purpose && <DocSection k="1" title="Kurzbeschreibung"><p className="whitespace-pre-wrap">{r.purpose}</p></DocSection>}
          <DocSection k={r.purpose ? '2' : '1'} title="Gelenkte Datei">
            {r.file ? (
              <table className="w-full border-collapse text-[11px]"><tbody>
                <tr><th className={cx(H, 'w-36')}>Dateiname</th><td className={T}>{r.file.name}</td></tr>
                <tr><th className={H}>Größe</th><td className={T}>{fmtSize(r.file.size)}</td></tr>
                <tr><th className={H}>SHA-256 der Datei</th><td className={cx(T, 'break-all font-mono text-[9.5px]')}>{r.file.sha256}</td></tr>
              </tbody></table>
            ) : <p className="text-slate-500">Noch keine Datei hochgeladen.</p>}
            <p className="mt-2 text-[10.5px] text-slate-600">Dieses Blatt ist das Deckblatt der Dokumentensteuerung. Der Inhalt steht in der Datei; maßgeblich ist die Fassung mit genau dieser Prüfsumme.</p>
          </DocSection>
        </>
      ) : d.mode === 'anleitung' && r.guide ? (
        <>
          <DocSection k="1" title="Bildanleitung"><GuidePrintBody g={r.guide} /><p className="mt-1.5 text-[10.5px] text-slate-600">Am Arbeitsplatz Schritt für Schritt auf dem Tablet (Werker-Ansicht). Maßgeblich ist die freigegebene Fassung mit der unten angegebenen Prüfsumme.</p></DocSection>
          {r.related && <DocSection k="2" title="Mitgeltende Unterlagen"><p className="whitespace-pre-wrap">{r.related}</p></DocSection>}
        </>
      ) : d.mode === 'pruefkarte' && r.card ? (
        <>
          <DocSection k="1" title="Prüfkarte (Aushang an der Maschine)"><PkPrintCard d={d} r={r} /><p className="mt-1.5 text-[10.5px] text-slate-600">Diese Karte hängt als A4-Querformat an der Maschine und erscheint in der Werker-Ansicht. Maßgeblich ist die freigegebene Fassung mit der unten angegebenen Prüfsumme.</p></DocSection>
          <DocSection k="2" title="Prüfvorgaben"><PkSpecTable c={r.card} /></DocSection>
          {r.related && <DocSection k="3" title="Mitgeltende Unterlagen"><p className="whitespace-pre-wrap">{r.related}</p></DocSection>}
        </>
      ) : d.mode === 'prozess' && r.flow ? (
        <>
          <DocSection k={nx()} title="Zweck"><p className="whitespace-pre-wrap">{r.purpose || '–'}</p></DocSection>
          {r.scope && <DocSection k={nx()} title="Geltungsbereich"><p className="whitespace-pre-wrap">{r.scope}</p></DocSection>}
          <DocSection k={nx()} title="Ablauf im Überblick (Flussdiagramm)"><div className="rounded border border-slate-300 p-2" data-testid="print-flow"><FlowDiagram flow={r.flow} label={`Flussdiagramm ${d.title}`} /></div></DocSection>
          <DocSection k={nx()} title="Ablaufbeschreibung"><SopTable flow={r.flow} compact /></DocSection>
          {r.related && <DocSection k={nx()} title="Mitgeltende Unterlagen"><p className="whitespace-pre-wrap">{r.related}</p></DocSection>}
        </>
      ) : (
        <>
          <DocSection k={nx()} title="Zweck"><p className="whitespace-pre-wrap">{r.purpose || '–'}</p></DocSection>
          {r.scope && <DocSection k={nx()} title="Geltungsbereich"><p className="whitespace-pre-wrap">{r.scope}</p></DocSection>}
          {r.steps.length > 0 && (
            <DocSection k={nx()} title="Ablauf">
              <table className="w-full border-collapse text-[11px]" data-testid="print-steps">
                <thead><tr><th className={cx(H, 'w-9')}>Nr.</th><th className={H}>Was ist zu tun?</th><th className={cx(H, 'w-36')}>Wer?</th><th className={cx(H, 'w-[30%]')}>Hinweis / Prüfmerkmal</th></tr></thead>
                <tbody>{r.steps.map((x, i) => <tr key={x.id} className="avoid-break"><td className={cx(T, 'text-center font-semibold')}>{i + 1}</td><td className={T}>{x.text}</td><td className={T}>{x.who || '–'}</td><td className={T}>{x.note}</td></tr>)}</tbody>
              </table>
            </DocSection>
          )}
          {r.body && <DocSection k={nx()} title={needsSteps(d.kind) ? 'Weitere Festlegungen' : 'Inhalt'}><p className="whitespace-pre-wrap">{r.body}</p></DocSection>}
          {r.related && <DocSection k={nx()} title="Mitgeltende Unterlagen"><p className="whitespace-pre-wrap">{r.related}</p></DocSection>}
        </>
      )}
      <DocSection title="Änderungshistorie">
        {history.length === 0 ? <p className="text-slate-500">Noch keine freigegebene Fassung.</p> : (
          <table className="w-full border-collapse text-[10.5px]" data-testid="print-history">
            <thead><tr><th className={cx(H, 'w-10')}>Rev.</th><th className={cx(H, 'w-20')}>Gültig ab</th><th className={H}>Änderung</th><th className={cx(H, 'w-32')}>Erstellt</th><th className={cx(H, 'w-36')}>Freigegeben</th></tr></thead>
            <tbody>{history.map((x) => <tr key={x.rev} className="avoid-break"><td className={cx(T, 'text-center font-semibold')}>{x.rev}</td><td className={T}>{fmtDate(x.validFrom)}</td><td className={T}>{x.changeReason || (x.rev === 1 ? 'Erstausgabe' : '–')}</td><td className={T}>{x.createdBy}</td><td className={T}>{x.approvedBy}{x.approvedAt ? ` · ${fmtDateTime(x.approvedAt).slice(0, 10)}` : ''}</td></tr>)}</tbody>
          </table>
        )}
      </DocSection>
    </PrintDoc>
  );
}

/** Prüfkarte verkleinert im gelenkten Dokument (Druckansicht) */
function PkPrintCard({ d, r }: { d: Dokument; r: DokRevision }) {
  const url = usePhotoUrl(r.card?.photo);
  if (!r.card) return null;
  return <div className="avoid-break" data-testid="print-pk"><Scaled format="a4"><PkCard d={d} r={r} c={r.card} format="a4" photoUrl={url} /></Scaled></div>;
}

// =====================================================================================================
// Lesebestätigung (AP 5b): Was ist neu? · Lesebestätigungen mit Unterweisung · Lesestatus über alle Dokumente
// =====================================================================================================
const DIFF_TONE: Record<DiffItem['kind'], { cls: string; label: string }> = {
  neu: { cls: 'border-emerald-300 bg-emerald-50 text-emerald-900', label: 'neu' },
  geaendert: { cls: 'border-amber-300 bg-amber-50 text-amber-900', label: 'geändert' },
  entfernt: { cls: 'border-red-300 bg-red-50 text-red-800 line-through decoration-red-400/70', label: 'entfällt' },
};
/** Unterschiede der gültigen Fassung zur vorherigen – damit beim Lesen sofort klar ist, was sich geändert hat */
function WhatsNew({ d, r }: { d: Dokument; r: DokRevision }) {
  const prev = d.revisions.filter((x) => x.rev < r.rev && (x.status === 'ersetzt' || x.status === 'zurueckgezogen')).sort((a, b) => b.rev - a.rev)[0];
  const items = useMemo(() => revDiff(prev, r), [prev, r]);
  if (!prev) return null;
  return (
    <Card title={`Was ist neu in Rev. ${r.rev}?`} icon={<LuSparkles />} right={<span className="text-xs text-slate-500">gegenüber Rev. {prev.rev}</span>}>
      {r.changeReason && <p className="mb-2 text-sm text-slate-700"><b>Änderungsgrund:</b> {r.changeReason}</p>}
      {items.length === 0 ? <p className="text-sm text-slate-500">Inhaltlich keine Unterschiede gefunden.</p> : (
        <ul className="space-y-1.5" data-testid="dok-diff">
          {items.map((x, i) => (
            <li key={i} className="flex flex-wrap items-start gap-2 text-sm">
              <span className={cx('shrink-0 rounded-full border px-2 py-0.5 text-xs font-bold no-underline', DIFF_TONE[x.kind].cls.replace(/line-through.*$/, ''))}>{x.area} · {DIFF_TONE[x.kind].label}</span>
              <span className={cx('min-w-0 flex-1 rounded-lg border px-2 py-1', DIFF_TONE[x.kind].cls)}>{x.text}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function ReadCard({ d, r, me }: { d: Dokument; r: DokRevision; me: string }) {
  const s = useStore((x) => x);
  const perm = usePerm();
  const stats = useMemo(() => readStats(s, d), [s, d]);
  const pending = useMemo(() => pendingInstruction(s, d), [s, d]);
  const [sel, setSel] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [open, setOpen] = useState(false);
  const mine = d.reads.find((x) => x.rev === r.rev && !x.employeeId && personKey(x.user) === personKey(me));
  const teams = Array.from(new Set(pending.map((p) => p.team))).sort((a, b) => a.localeCompare(b, 'de'));
  const toggle = (id: string) => setSel((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  const submit = () => {
    const n = actD.confirmReadFor(d.id, sel, note);
    if (n) { toast(`Unterweisung protokolliert: ${n} ${n === 1 ? 'Person' : 'Personen'}.`); setSel([]); setNote(''); setOpen(false); }
  };
  return (
    <Card title="Lesebestätigungen" icon={<LuBookOpenCheck />} right={stats.total > 0 ? <Chip tone={stats.done === stats.total ? 'green' : 'amber'}>{stats.done} von {stats.total}</Chip> : undefined}>
      <p className="text-sm text-slate-700">Zielgruppe: <b>{audienceLabel(d, s)}</b> · Frist {fmtDate(readDue(r))}. {mine ? <>Du hast Rev. {r.rev} am {fmtDate(mine.at)} bestätigt.</> : mustRead(s, d, me) ? 'Deine Bestätigung fehlt noch.' : stats.rows.some((x) => x.read && x.kind === 'konto' && personKey(x.name) === personKey(me)) ? 'Du wurdest unterwiesen.' : 'Du gehörst nicht zur Zielgruppe.'}</p>
      {(perm.editDok || perm.role === 'leser') && stats.total > 0 && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[520px] border-collapse text-xs" data-testid="read-stats">
            <thead><tr className="border-b border-slate-200"><th className={TH}>Person</th><th className={TH}>Team / Abteilung</th><th className={TH}>Bestätigung</th></tr></thead>
            <tbody>
              {stats.rows.map((x) => (
                <tr key={x.key} className="border-b border-slate-100">
                  <td className={cx(TD, 'font-semibold text-slate-800')}>{x.name.split(' (')[0]} {x.kind === 'mitarbeiter' && <span className="ml-1 rounded bg-slate-100 px-1 py-0.5 text-xs font-semibold text-slate-600" title="Mitarbeiter/in ohne Benutzerkonto">ohne Konto</span>}</td>
                  <td className={cx(TD, 'text-slate-600')}>{x.team || '–'}</td>
                  <td className={TD}>{x.read ? (
                    <span className="text-slate-700"><LuCheck className="mr-1 inline text-emerald-700" aria-hidden />{fmtDate(x.read.at)} · {x.read.method === 'unterwiesen' ? <>unterwiesen durch {x.read.by}{x.read.note ? ` – „${x.read.note}“` : ''}</> : x.read.method === 'tablet' ? 'selbst am Tablet bestätigt' : 'selbst gelesen'}</span>
                  ) : <Chip tone={daysOver(r) > 0 ? 'red' : 'amber'}>{daysOver(r) > 0 ? 'überfällig' : 'offen'}</Chip>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {perm.editDok && pending.length > 0 && (
        <div className="no-print mt-3 rounded-xl border border-brand-200 bg-brand-50/50 p-3" data-testid="instruct-box">
          {!open ? (
            <div className="flex flex-wrap items-center gap-2"><span className="min-w-0 flex-1 text-sm text-slate-700"><b>{pending.length}</b> {pending.length === 1 ? 'Person aus „Schulungen“ hat' : 'Personen aus „Schulungen“ haben'} noch nicht bestätigt. Wer kein Konto hat, wird unterwiesen: Inhalt erklären, dann hier für alle Anwesenden bestätigen.</span><Btn icon={<LuUsers />} onClick={() => setOpen(true)} data-testid="instruct-open">Unterweisung erfassen</Btn></div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm font-semibold text-slate-800">Wer war bei der Unterweisung zu Rev. {r.rev} dabei?</p>
              {teams.map((t) => { const ids = pending.filter((p) => p.team === t).map((p) => p.employeeId as string); const all = ids.every((i) => sel.includes(i)); return (
                <fieldset key={t} className="rounded-lg border border-slate-200 bg-white p-2.5">
                  <legend className="px-1 text-xs font-bold uppercase tracking-wide text-slate-600">{t || 'ohne Team'}</legend>
                  <label className="mb-1 flex items-center gap-2 text-xs font-semibold text-brand-800"><input type="checkbox" checked={all} onChange={() => setSel((l) => (all ? l.filter((x) => !ids.includes(x)) : Array.from(new Set([...l, ...ids]))))} className="h-4 w-4 accent-brand-700" /> alle aus {t || 'dieser Gruppe'}</label>
                  <div className="grid gap-1 sm:grid-cols-2">
                    {pending.filter((p) => p.team === t).map((p) => (
                      <label key={p.key} className="flex min-h-[40px] items-center gap-2 rounded-lg px-2 text-sm hover:bg-slate-50"><input type="checkbox" checked={sel.includes(p.employeeId as string)} onChange={() => toggle(p.employeeId as string)} className="h-5 w-5 accent-brand-700" data-testid="instruct-person" />{p.name.split(' (')[0]}{p.kind === 'konto' && <span className="text-xs text-slate-500">(hat ein Konto)</span>}</label>
                    ))}
                  </div>
                </fieldset>
              ); })}
              <TextField label="Notiz (optional)" value={note} onChange={setNote} placeholder="z. B. Unterweisung Frühschicht am Arbeitsplatz" />
              <p className="text-xs text-slate-600">Mit dem Bestätigen erklärst du, dass die ausgewählten Personen die gültige Fassung erklärt bekommen und verstanden haben. Das wird mit deinem Namen unveränderlich protokolliert.</p>
              <div className="flex flex-wrap justify-end gap-2"><Btn variant="secondary" onClick={() => { setOpen(false); setSel([]); }}>Abbrechen</Btn><Btn variant="success" icon={<LuCheck />} disabled={!sel.length} onClick={submit} data-testid="instruct-ok">Unterweisung bestätigen ({sel.length})</Btn></div>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
const daysOver = (r: DokRevision) => { const due = readDue(r); const t = new Date().toISOString().slice(0, 10); return due < t ? 1 : 0; };

/** Lesestatus aller gültigen Dokumente – Nachweis für Audits, mit CSV-Export */
function ReadStatus({ q, kind }: { q: string; kind: string }) {
  const s = useStore((x) => x);
  const [team, setTeam] = useState('');
  const [onlyOpen, setOnlyOpen] = useState(true);
  const [exp, setExp] = useState<string | null>(null);
  const list = useMemo(() => (s.dokumente ?? []).filter((d) => validRev(d)).filter((d) => !kind || d.kind === kind)
    .filter((d) => { const x = q.trim().toLowerCase(); return !x || `${d.nr} ${d.title}`.toLowerCase().includes(x); })
    .map((d) => ({ d, v: validRev(d)!, st: readStats(s, d) })).sort((a, b) => a.d.nr.localeCompare(b.d.nr, 'de', { numeric: true })), [s, q, kind]);
  const teams = Array.from(new Set(list.flatMap((x) => x.st.rows.map((r) => r.team)).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'de'));
  const rowsOf = (x: (typeof list)[number]) => x.st.rows.filter((r) => !team || r.team === team);
  const shown = list.filter((x) => { const rows = rowsOf(x); return rows.length && (!onlyOpen || rows.some((r) => !r.read)); });
  const csv = () => {
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [['Dok.-Nr.', 'Titel', 'Rev.', 'Gültig ab', 'Frist', 'Person', 'Team / Abteilung', 'Konto', 'Status', 'Bestätigt am', 'Art', 'Bestätigt durch', 'Notiz'].map(esc).join(';')];
    list.forEach((x) => rowsOf(x).forEach((r) => lines.push([x.d.nr, x.d.title, String(x.v.rev), x.v.validFrom ?? '', readDue(x.v), r.name.split(' (')[0], r.team, r.kind === 'konto' ? 'ja' : 'nein',
      r.read ? 'bestätigt' : daysOver(x.v) > 0 ? 'überfällig' : 'offen', r.read ? fmtDate(r.read.at) : '', r.read ? (r.read.method === 'unterwiesen' ? 'unterwiesen' : r.read.method === 'tablet' ? 'selbst am Tablet' : 'selbst gelesen') : '', r.read?.by ?? '', r.read?.note ?? ''].map(esc).join(';'))));
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `Lesestatus_${new Date().toISOString().slice(0, 10)}.csv`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  return (
    <div data-testid="read-status">
      <div className="no-print mb-3 flex flex-wrap items-center gap-2">
        <label className="text-sm"><span className="sr-only">Team filtern</span><select value={team} onChange={(e) => setTeam(e.target.value)} className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" data-testid="read-team"><option value="">Alle Teams / Abteilungen</option>{teams.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
        <label className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700"><input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} className="h-4 w-4 accent-brand-700" /> Nur mit offenen Bestätigungen</label>
        <span className="flex-1" />
        <Btn variant="soft" icon={<LuDownload />} onClick={csv} data-testid="read-csv">CSV für Audit</Btn>
      </div>
      {shown.length === 0 ? <Empty>{onlyOpen ? 'Alle Lesebestätigungen sind vollständig.' : 'Kein gültiges Dokument mit Zielgruppe.'}</Empty> : (
        <ul className="space-y-2">
          {shown.map((x) => { const rows = rowsOf(x); const done = rows.filter((r) => r.read).length; const over = daysOver(x.v) > 0 && done < rows.length; return (
            <li key={x.d.id} className="rounded-xl border border-slate-200 bg-white p-3" data-testid="read-status-row">
              <div className="flex flex-wrap items-center gap-2">
                <Link to={`/dokumente/${x.d.id}`} className="font-mono text-[13px] font-bold text-brand-700 hover:underline">{x.d.nr}</Link>
                <span className="min-w-0 flex-1 truncate font-semibold text-slate-900">{x.d.title} <span className="font-normal text-slate-500">· Rev. {x.v.rev} · Frist {fmtDate(readDue(x.v))}</span></span>
                <Chip tone={done === rows.length ? 'green' : over ? 'red' : 'amber'}>{done} von {rows.length}{over ? ' · überfällig' : ''}</Chip>
                <button type="button" onClick={() => setExp(exp === x.d.id ? null : x.d.id)} className="text-xs font-semibold text-brand-700 hover:underline" aria-expanded={exp === x.d.id}>{exp === x.d.id ? 'Weniger' : 'Personen'}</button>
              </div>
              {exp === x.d.id && (
                <ul className="mt-2 grid gap-1 text-xs sm:grid-cols-2">
                  {rows.map((r) => <li key={r.key} className={r.read ? 'text-slate-700' : 'font-semibold text-red-700'}>{r.read ? <LuCheck className="mr-1 inline text-emerald-700" aria-hidden /> : '○ '}{r.name}{r.read ? ` · ${fmtDate(r.read.at)}${r.read.method === 'unterwiesen' ? ` · unterwiesen durch ${r.read.by}` : ''}` : ''}</li>)}
                </ul>
              )}
            </li>
          ); })}
        </ul>
      )}
    </div>
  );
}
