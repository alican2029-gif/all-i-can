import { AI_SHORT, aiMode, type AiMode } from '../lib/aiBackend';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { LuArrowRight, LuCamera, LuEuro, LuCheck, LuCircle, LuClipboardList, LuLoader, LuPackageX, LuPlus, LuSave, LuMic, LuSearch, LuSend, LuSparkles, LuX } from 'react-icons/lu';
import type { ArticleRef, Defect, Direction } from '../types';
import { DIRECTIONS, DIRECTION_REASON_MIN, closeReasonMin, directionError, directionLabel, originOf, suggestDirection } from '../lib/directionLogic';
import { akteOfArticle } from '../lib/akteLogic';
import { hitLabel, hitOfRef, refForText } from '../lib/articles';
import { ArticlePicker } from '../components/ArticlePicker';
import { SupplierPicker } from '../components/SupplierPicker';
import { SupplierRequestCard } from '../components/SupplierRequestCard';
import { isRestType, pickOptions, pickLabels, restTypeLabel } from '../lib/picklists';
import { classify, entriesFor, resolve } from '../lib/faultCatalog';
import { classifyErrorType, triage, type TriagePath } from '../lib/quality';
import { act, getState, useStore } from '../lib/store';
import { useCloud } from '../lib/db/cloudAuth';
import { cloudEnabled } from '../lib/db/env';
import { getActiveOrg, outbox, queueOf, resendArea, savedNr, trackNr, useNrPending } from '../lib/db/adapter';
import { PartialSaveError } from '../lib/db/connLogic';
import { clearDraft, draftKeyFor, draftNotice, loadDraft, nextSubmitStep, saveDraft } from '../lib/draftLogic';
import { effectiveErrorType, errorTypeRequired, hiddenHasError, needsCompletion, quickGaps, skippedRequired } from '../lib/quickReportLogic';
import { fehlerCloud } from '../lib/cloudWrite';
import { failedPhotos } from '../lib/photoFailLogic';
import { photoDecodeError, photoFileError } from '../lib/photoCheckLogic';
import { DefectCosts } from './Kosten';
import { FirstReviewCard } from '../components/FirstReviewCard';
import { useReviewCtx } from '../lib/firstReviewStore';
import { inFirstReview } from '../lib/firstReviewLogic';
import { canAccess, usePerm } from '../lib/perm';
import { go, Link } from '../lib/router';
import { clip, compressImage, cx, fmtDate, todayISO, uuid } from '../lib/util';
import { toast } from '../lib/toast';
import type { Suggestion } from '../lib/ai';
import { AiPanel } from '../components/AiPanel';
import { ToolFrame } from '../components/ToolFrame';
import { Ampel, Btn, Card, Collapsible, Dialog, Empty, FoldCard, LockBanner, Notice, PhotoGrid, SelectField, TextField, YesNo } from '../components/ui';
import { closedFacts, closedSummary, planSections } from '../lib/defectDetailLogic';
import { isOverdue as s8dOverdue } from '../lib/supplierRequestLogic';
import { requestsOfDefect, useS8d } from '../lib/supplierRequestStore';
import { costsOf } from '../lib/costs';
import { eur } from '../lib/qualityCost';
import { useRequiredInfo } from '../lib/requiredStore';
import { isRequired, missingRequired } from '../lib/requiredLogic';
import { setSpeechConsent, speechConsent } from '../lib/legal';

const STEPS: [string, string, string] = [
  'Schnelle Aufnahme eines Fehlers direkt in Halle oder Wareneingang – vom Handy aus, in unter einer Minute.',
  'Bereich/Ort antippen, „Teile gesperrt?“ (Ja/Nein), ein kurzer Satz und mindestens ein Foto – das genügt. Artikel, Charge, Fehlerart u. a. stehen unter „Weitere Angaben“ (sonst ergänzt sie die QM). Pflichtfelder sind mit * markiert.',
  'Alle Daten wandern ohne Neueingabe in die Ursachenanalyse (5W & Ishikawa) und später in D1–D3 des 8D-Reports. Jede Änderung wird im Audit-Trail protokolliert.',
];

/** „Einstufung prüfen“: Altbestand ohne Richtung, gebündelt nach Vorschlag – nie automatisch, nur auf Klick und mit Begründung (mind. 15 Zeichen) */
function ReviewDirections({ defects }: { defects: Defect[] }) {
  const open = defects.filter((d) => !d.direction);
  const [reason, setReason] = useState('');
  if (!open.length) return null;
  const groups = DIRECTIONS.map((o) => ({ ...o, list: open.filter((d) => suggestDirection(d).direction === o.key) })).filter((g) => g.list.length > 0);
  return (
    <Collapsible title={`Einstufung prüfen (${open.length} Meldung${open.length === 1 ? '' : 'en'} ohne Richtung)`} defaultOpen={false}>
      <div className="space-y-3 p-1" data-testid="direction-review">
        <p className="text-xs text-slate-700">Ältere Meldungen sind noch nicht eingestuft. Die Vorschläge unten sind nur Hinweise – bitte kurz prüfen und gebündelt bestätigen.</p>
        <TextField label="Begründung für die Einstufung (mind. 15 Zeichen)" value={reason} onChange={setReason} placeholder="z. B. Altbestand geprüft, Vorschlag übernommen" />
        {groups.map((g) => (
          <div key={g.key} className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3">
            <div className="min-w-0 flex-1 text-sm"><b>{g.list.length}</b> Meldung{g.list.length === 1 ? '' : 'en'} mit Vorschlag <b>{g.label}</b>
              <span className="block truncate text-xs text-slate-600">{g.list.slice(0, 6).map((d) => d.nr).join(', ')}{g.list.length > 6 ? ' …' : ''}</span></div>
            <Btn variant="soft" disabled={reason.trim().length < DIRECTION_REASON_MIN || g.list.length > 200} data-testid={`review-${g.key}`}
              onClick={() => { act.setDefectDirectionBulk(g.list.map((d) => d.id), g.key, reason.trim()); toast(`${g.list.length} Meldung(en) als „${g.label}“ eingestuft.`); }}>Als „{g.label}“ einstufen</Btn>
          </div>
        ))}
      </div>
    </Collapsible>
  );
}

// ---- Liste ------------------------------------------------------------------------------
type ListFilter = 'alle' | 'offen' | 'in_arbeit' | 'freigegeben' | 'ergaenzen' | 'gesperrt';
const FILTERS = (toComplete: number, blocked: number): [ListFilter, string][] => [['alle', 'Alle'], ['offen', 'Offen'], ['in_arbeit', 'In Arbeit'], ['freigegeben', 'Abgeschlossen'], ...(toComplete > 0 ? [['ergaenzen', `Angaben ergänzen (${toComplete})`] as [ListFilter, string]] : []), ...(blocked > 0 ? [['gesperrt', `Gesperrt (${blocked})`] as [ListFilter, string]] : [])];
export function FehlerList({ initialFilter = 'alle' }: { initialFilter?: ListFilter }) {
  const perm = usePerm();
  const rcl = useReviewCtx();
  const all = useStore((s) => s.defects);
  const analyses = useStore((s) => s.analyses);
  const [q, setQ] = useState('');
  const [f, setF] = useState<ListFilter>(initialFilter);

  const rows = useMemo(() => {
    let r = perm.seeOnlyOwn ? all.filter((d) => d.reporterRole === 'melder') : all;
    if (f === 'ergaenzen') r = r.filter((d) => needsCompletion(d, isRestType(d)));
    else if (f === 'gesperrt') r = r.filter((d) => d.blocked && d.status !== 'freigegeben');
    else if (f !== 'alle') r = r.filter((d) => d.status === f);
    const t = q.trim().toLowerCase();
    if (t) r = r.filter((d) => [d.nr, d.article, d.batch, d.errorType, d.location].join(' ').toLowerCase().includes(t));
    return r;
  }, [all, perm.seeOnlyOwn, f, q]);
  /** Schnell erfasste Meldungen, denen Artikel oder Charge fehlt – fallen der QM im Eingang auf, bis sie nachgepflegt sind */
  const toComplete = useMemo(() => all.filter((d) => needsCompletion(d, isRestType(d))).length, [all]);
  const blockedOpenN = useMemo(() => all.filter((d) => d.blocked && d.status !== 'freigegeben').length, [all]);

  return (
    <ToolFrame
      title={perm.seeOnlyOwn ? 'Meine Meldungen' : 'Fehleraufnahme'}
      icon={<LuClipboardList />}
      subtitle="Schnelle Fehleraufnahme – Mobile-First für Halle und Wareneingang"
      steps={STEPS}
      onExport={() => window.print()}
      headerExtra={<Btn icon={<LuPlus />} onClick={() => go('/fehler/neu')}>Neue Fehlermeldung</Btn>}
      banner={perm.seeOnlyOwn ? <LockBanner>Rolle <b>Melder</b>: Du siehst nur eigene Meldungen und kannst Fehler samt Fotos erfassen.</LockBanner> : undefined}
    >
      {perm.editDefect && <ReviewDirections defects={all} />}
      <Card>
        <div className="no-print mb-3 flex flex-wrap items-center gap-2">
          <label className="relative min-w-[200px] flex-1">
            <LuSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Suchen: Nummer, Artikel, Charge …" aria-label="Meldungen durchsuchen" className="w-full rounded-lg border border-slate-300 py-2.5 pl-9 pr-3 text-sm" />
          </label>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Statusfilter">
            {FILTERS(perm.editDefect ? toComplete : 0, perm.editDefect ? blockedOpenN : 0).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setF(k)} data-testid={`filter-${k}`} className={cx('rounded-full border px-3 py-1.5 text-xs font-bold', f === k ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-600')}>{l}</button>
            ))}
          </div>
        </div>

        {rows.length === 0 ? (
          <Empty>Keine Meldungen gefunden. Mit „Neue Fehlermeldung“ legst du die erste an.</Empty>
        ) : (
          <ul className="divide-y divide-slate-100" data-testid="defect-list">
            {rows.map((d) => {
              const an = analyses.find((a) => a.defectId === d.id);
              return (
                <li key={d.id}>
                  <Link to={`/fehler/${d.id}`} className="flex items-start gap-3 rounded-lg px-2 py-3 hover:bg-slate-50">
                    <img src={d.photos[0]} alt="" className="h-14 w-14 shrink-0 rounded-lg border border-slate-200 object-cover" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-extrabold text-brand-800">{d.nr}</span>
                        <Ampel status={d.status} label={d.status === 'freigegeben' ? 'Abgeschlossen' : undefined} />
                        {d.blocked && <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white"><LuPackageX /> GESPERRT</span>}
                        <span data-testid="direction-chip" className={cx('rounded-full px-2 py-0.5 text-[10px] font-bold', d.direction ? 'bg-brand-50 text-brand-800' : 'bg-amber-100 text-amber-900')}>{directionLabel(d.direction)}</span>
                        {needsCompletion(d, isRestType(d)) && <span data-testid="gaps-chip" className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">Angaben ergänzen</span>}
                        {inFirstReview(d, rcl.flagOn) && <span data-testid="review-chip" className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">Zur Erstprüfung</span>}
                        {an && <span className="rounded bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700">Analyse {an.nr}</span>}
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-sm font-semibold text-slate-800 [overflow-wrap:anywhere]" title={d.article} data-testid="defect-title">{d.article || <span className="font-normal text-slate-500">(ohne Artikel)</span>}</div>
                      <div className="truncate text-xs text-slate-500" title={`${d.errorType} · ${d.location} · ${d.batch}`}>{d.errorType} · {d.location} · {d.batch || 'ohne Charge'} · {fmtDate(d.createdAt)}</div>
                    </div>
                    <LuArrowRight className="mt-1 shrink-0 text-slate-500" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </ToolFrame>
  );
}

/** Dreier-Schalter „Wer ist betroffen?“ (Paket 5.1a): Kunde, Lieferant oder intern. Bei abgeschlossenen Fällen nur mit Begründung (mind. 15 Zeichen). */
function DirectionPicker({ value, disabled, closedCase, suggestion, supplierId, onPick }: { value: Direction | null; disabled: boolean; closedCase: boolean; suggestion: { direction: Direction; why: string } | null; supplierId?: string; onPick: (d: Direction, reason: string) => void }) {
  const [pending, setPending] = useState<Direction | null>(null);
  const [reason, setReason] = useState('');
  const choose = (d: Direction) => { if (d === value) return; if (closedCase) { setPending(d); return; } onPick(d, ''); };
  return (
    <div data-testid="direction-picker">
      {value === null && <div className="mb-3"><Notice kind="warn">Noch nicht eingestuft{suggestion ? <> – Vorschlag: <b>{directionLabel(suggestion.direction)}</b> ({suggestion.why})</> : ''}. Bitte einmal bestätigen.</Notice></div>}
      <div role="radiogroup" aria-label="Wer ist betroffen?" className="grid gap-2 sm:grid-cols-3">
        {DIRECTIONS.map((o) => (
          <button key={o.key} type="button" role="radio" aria-checked={value === o.key} disabled={disabled} data-testid={`direction-${o.key}`} onClick={() => choose(o.key)}
            className={cx('min-h-12 rounded-2xl border-2 p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-60', value === o.key ? 'border-brand-700 bg-brand-50' : 'border-slate-200 bg-white hover:border-slate-300')}>
            <span className="flex items-center gap-2 font-bold text-slate-900">{value === o.key ? <LuCheck aria-hidden /> : <LuCircle aria-hidden />}{o.label}</span>
            <span className="mt-1 block text-xs leading-snug text-slate-700">{o.hint}</span>
          </button>
        ))}
      </div>
      {pending && (
        <div className="mt-3 space-y-2 rounded-2xl border border-amber-300 bg-amber-50 p-3">
          <p className="text-sm font-semibold text-amber-900">Richtung eines abgeschlossenen Falls von „{directionLabel(value)}“ auf „{directionLabel(pending)}“ ändern</p>
          {pending === 'lieferant' && !supplierId && <Notice kind="warn">Dafür muss zuerst ein Lieferant gewählt sein.</Notice>}
          <TextField label="Begründung (Pflicht, mindestens 15 Zeichen)" multiline rows={2} value={reason} onChange={setReason} />
          <div className="flex flex-wrap gap-2">
            <Btn data-testid="direction-apply" disabled={reason.trim().length < DIRECTION_REASON_MIN} onClick={() => { onPick(pending, reason.trim()); setPending(null); setReason(''); }}>Richtung ändern</Btn>
            <Btn variant="soft" onClick={() => { setPending(null); setReason(''); }}>Abbrechen</Btn>
          </div>
        </div>
      )}
    </div>
  );
}

// ---- Erfassen / Bearbeiten ------------------------------------------------------------------
interface Draft { article: string; articleRef?: ArticleRef; batch: string; errorType: string; location: string; blocked: boolean | null; qty: string; description: string; photos: string[]; origin: 'intern' | 'reklamation'; direction: Direction; customer: string; productGroup: string; deliveryDate: string; fehlerbild: string; settlement: '' | 'kulanz' | 'verrechnet'; fehlerbildProposal: string; supplier: string; supplierId?: string }
const EMPTY: Draft = { article: '', batch: '', errorType: '', location: '', blocked: null, qty: '', description: '', photos: [], origin: 'intern', direction: 'intern', customer: '', productGroup: '', deliveryDate: '', fehlerbild: '', settlement: '', fehlerbildProposal: '', supplier: '' };

/** Spracheingabe (Web Speech API – Chrome/Edge/Safari; ohne Unterstützung wird der Knopf ausgeblendet) */
type SR = { lang: string; interimResults: boolean; continuous: boolean; start: () => void; stop: () => void; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void; onend: () => void; onerror: (e: { error: string }) => void };
export function MicButton({ onText }: { onText: (t: string) => void }) {
  const [on, setOn] = useState(false);
  const [ask, setAsk] = useState(false);
  const rec = useRef<SR | null>(null);
  const Ctor = typeof window !== 'undefined' ? ((window as unknown as Record<string, unknown>).SpeechRecognition ?? (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as (new () => SR) | undefined : undefined;
  if (!Ctor) return null;
  const toggle = () => {
    if (on) { rec.current?.stop(); return; }
    // Vor der ersten Nutzung: Hinweis + Bestätigung (Ton geht an den Sprachdienst des Browsers)
    if (!speechConsent()) { setAsk(true); return; }
    start();
  };
  const start = () => {
    const r = new Ctor(); r.lang = 'de-AT'; r.interimResults = false; r.continuous = false;
    r.onresult = (e) => { const t = Array.from(e.results).map((x) => x[0].transcript).join(' ').trim(); if (t) onText(t); };
    r.onend = () => setOn(false);
    r.onerror = (e) => { setOn(false); toast(e.error === 'not-allowed' ? 'Mikrofon nicht freigegeben.' : 'Spracheingabe nicht möglich.', 'warn'); };
    rec.current = r; r.start(); setOn(true);
  };
  return (
    <>
    {ask && (
      <Dialog label="Spracheingabe erlauben?" onClose={() => setAsk(false)}>
        <h2 className="pr-8 text-lg font-bold text-slate-900">Spracheingabe erlauben?</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">Für die Spracheingabe schickt Ihr Browser die Tonaufnahme an seinen Spracherkennungsdienst (z. B. Google bei Chrome, Apple bei Safari). Dabei ist eine Übermittlung außerhalb der EU möglich. Ohne Zustimmung wird nichts übertragen – Sie können den Text einfach tippen.</p>
        <p className="mt-2 text-xs text-slate-600">Mehr dazu in der <a href="#/datenschutz" className="font-semibold text-brand-700 underline">Datenschutzerklärung</a>. Die Zustimmung können Sie unter „Mein Profil“ jederzeit widerrufen.</p>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <button type="button" data-testid="speech-deny" onClick={() => setAsk(false)} className="rounded-full border-2 border-slate-700 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 hover:bg-slate-50">Nicht erlauben</button>
          <button type="button" data-testid="speech-allow" onClick={() => { setSpeechConsent(true); setAsk(false); start(); }} className="rounded-full border-2 border-slate-700 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 hover:bg-slate-50">Erlauben</button>
        </div>
      </Dialog>
    )}
    <button type="button" onClick={toggle} aria-label={on ? 'Spracheingabe stoppen' : 'Fehler einsprechen'} title="Fehler einsprechen" data-testid="mic"
      className={cx('absolute right-2 top-7 flex h-9 w-9 items-center justify-center rounded-full border shadow-sm transition', on ? 'animate-pulse border-red-300 bg-red-600 text-white' : 'border-slate-200 bg-white text-slate-600 hover:text-brand-700')}>
      <LuMic />
    </button>
    </>
  );
}

/** Vorschlag Fehlerart aus dem Freitext – feste Stichwort-Regeln (keine KI), live, als Entwurf, Übernahme nur per Klick */
function ErrorTypeHint({ text, current, onApply }: { text: string; current: string; onApply: (t: string) => void }) {
  const [dismissed, setDismissed] = useState('');
  const s = text.trim().length >= 15 ? classifyErrorType(text) : null;
  if (!s || s.type === current || dismissed === s.type) return null;
  const rest = !!current && isRestType({ errorType: current });
  return (
    <div data-suggestion data-testid="type-hint" className={cx('flex flex-wrap items-center gap-2 rounded-xl border-2 border-dashed px-3 py-2 text-sm', rest ? 'border-red-300 bg-red-50/60' : 'border-amber-300 bg-amber-50/60')}>
      <span className="rounded bg-amber-200 px-1.5 py-0.5 text-xs font-extrabold tracking-wide text-amber-900">Vorschlag nach Stichwörtern (ungeprüft)</span>
      <span>Fehlerart: <b>{s.type}</b> <span className="text-xs text-slate-500">(erkannt: {s.hits.join(', ')})</span></span>
      {rest && <span className="text-xs font-semibold text-red-700">„{restTypeLabel()}“ verschlechtert die Auswertung.</span>}
      <Btn small variant="success" icon={<LuCheck />} data-testid="type-accept" onClick={() => onApply(s.type)}>Prüfen & übernehmen</Btn>
      <button type="button" aria-label="Vorschlag verwerfen" onClick={() => setDismissed(s.type)} className="rounded-full p-1 text-slate-500 hover:bg-slate-100"><LuX /></button>
    </div>
  );
}

/** Fehlerbild nur aus dem Katalog (Poka-Yoke) – KI schlägt vor, Mensch bestätigt; Unbekanntes geht als Vorschlag an die QM. */
function FehlerbildPicker({ v, locked, setField, isNew, err }: { v: Draft; locked: boolean; setField: <K extends keyof Draft>(k: K, val: Draft[K]) => void; isNew: boolean; err?: string }) {
  const cat = useStore((s) => s.faultCatalog);
  const list = entriesFor(cat, v.productGroup || undefined, v.articleRef);
  const resolved = resolve(cat, v.fehlerbild, v.productGroup || undefined);
  const [other, setOther] = useState(!!v.fehlerbildProposal && !v.fehlerbild);
  const [busy, setBusy] = useState(false);
  const [sug, setSug] = useState<{ name: string; score: number; why: string; mode: string } | null>(null);
  const [prop, setProp] = useState(v.fehlerbildProposal);
  const value = other ? '__neu' : resolved?.name ?? (v.fehlerbild ? '__raw' : '');
  return (
    <div className="sm:col-span-2 space-y-2" data-testid="fehlerbild-picker">
      <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
        <label className="block text-xs font-semibold text-slate-700">Fehlerbild (Katalog, für das Pareto)
          <select aria-label="Fehlerbild" value={value} disabled={locked || !v.productGroup} onChange={(e) => {
            const x = e.target.value;
            if (x === '__neu') { setOther(true); return; }
            setOther(false); if (x !== '__raw') { setField('fehlerbild', x); if (v.fehlerbildProposal) setField('fehlerbildProposal', ''); }
          }} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm">
            <option value="">{v.productGroup ? '– aus Katalog wählen –' : 'zuerst Produktgruppe wählen'}</option>
            {list.map((e) => <option key={e.id} value={e.name}>{e.name}{e.group === '*' ? '' : ` (${e.group})`}</option>)}
            {v.fehlerbild && !resolved && <option value="__raw">„{v.fehlerbild}“ – nicht im Katalog</option>}
            <option value="__neu">Nicht dabei → neues Fehlerbild vorschlagen …</option>
          </select>
        </label>
        <Btn variant="soft" icon={busy ? <LuLoader className="animate-spin" /> : <LuSparkles />} disabled={locked || busy || !v.productGroup || v.description.trim().length < 10} data-testid="classify" onClick={async () => {
          setBusy(true); const r = await classify(cat, { description: v.description, article: v.article, group: v.productGroup }); setBusy(false);
          if (r.entry) setSug({ name: r.entry.name, score: r.score, why: r.why, mode: r.mode }); else { setSug(null); toast(r.why, 'warn'); }
        }}>{aiMode() === 'sim' ? 'Fehlerbild vorschlagen' : 'KI: Fehlerbild vorschlagen'}</Btn>
      </div>
      {sug && !locked && (
        <div data-suggestion className="rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/70 p-2.5 text-sm">
          <span className="rounded bg-amber-200 px-1.5 py-0.5 text-xs font-extrabold tracking-wide text-amber-900">{sug.mode === 'sim' ? 'Vorschlag nach Stichwörtern (ungeprüft)' : 'KI-Vorschlag (ungeprüft)'}</span>
          <p className="mt-1"><b>{sug.name}</b> · Übereinstimmung {Math.round(sug.score * 100)} % · {AI_SHORT[sug.mode as AiMode] ?? 'Simulation'}</p>
          <p className="text-[11px] text-slate-600">{sug.why}</p>
          <div className="mt-1.5 flex gap-2">
            <Btn small variant="success" icon={<LuCheck />} data-testid="classify-accept" onClick={() => { setOther(false); setField('fehlerbild', sug.name); if (v.fehlerbildProposal) setField('fehlerbildProposal', ''); setSug(null); }}>Prüfen & übernehmen</Btn>
            <Btn small variant="secondary" icon={<LuX />} onClick={() => setSug(null)}>Verwerfen</Btn>
          </div>
        </div>
      )}
      {other && (
        <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
          <TextField label="Vorschlag für neues Fehlerbild" value={prop} onChange={setProp} disabled={locked} placeholder="z. B. Deckelschraube abgerissen" hint="Die QM prüft und nimmt es in den Katalog auf (oder ordnet es zu). Bis dahin zählt die Meldung unter der Fehlerart." />
          <Btn variant="secondary" disabled={locked || prop.trim().length < 4} onClick={() => { setField('fehlerbild', ''); setField('fehlerbildProposal', prop.trim()); toast(isNew ? 'Vorschlag wird mit der Meldung gespeichert.' : 'Vorschlag an die QM übermittelt.'); }}>Vorschlag übernehmen</Btn>
        </div>
      )}
      {err && <p className="text-[11px] font-medium text-red-600" role="alert">{err}</p>}
      {v.fehlerbildProposal && <p className="text-[11px] font-semibold text-amber-700">Offener Vorschlag an die QM: „{v.fehlerbildProposal}“</p>}
    </div>
  );
}

/** Auswahl per Fingertipp (Handy, Halle): große Flächen statt Aufklappliste. Bei sehr vielen Einträgen bleibt es eine Liste. */
const CHIP_MAX = 9;
function ChipChoice({ label, options, value, onChange, disabled, error, required }: { label: string; options: readonly string[]; value: string; onChange: (v: string) => void; disabled?: boolean; error?: string | false | null; required?: boolean }) {
  if (options.length > CHIP_MAX) return <SelectField label={label} required={required} options={options} value={value} onChange={onChange} disabled={disabled} error={error} />;
  return (
    <div data-testid="chip-choice">
      <span className="mb-1 flex items-center gap-2 text-xs font-semibold text-slate-700">{label}{required && <span className="text-red-600">*</span>}</span>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label={label}>
        {options.map((o) => {
          const on = value === o;
          return (
            <button key={o} type="button" role="radio" aria-checked={on} disabled={disabled} onClick={() => onChange(o)}
              className={cx('min-h-[52px] rounded-2xl border-2 px-3 py-2 text-left text-sm font-bold leading-snug transition active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-60',
                on ? 'border-brand-700 bg-brand-50 text-brand-900' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50', !on && error && 'border-red-400')}>
              <span className="flex items-center gap-1.5">{on ? <LuCheck aria-hidden className="shrink-0" /> : null}{o}</span>
            </button>
          );
        })}
      </div>
      {error && <p className="mt-1 text-[11px] font-medium text-red-600" role="alert">{error}</p>}
    </div>
  );
}

export function FehlerEditor({ id }: { id?: string }) {
  useStore((s) => s.picklists); // neu zeichnen, wenn die QM-Leitung Auswahllisten ändert
  const perm = usePerm();
  const defect = useStore((s) => (id ? s.defects.find((d) => d.id === id) : undefined));
  const analysis = useStore((s) => (id ? s.analyses.find((a) => a.defectId === id) : undefined));
  const groups = useStore((s) => s.productGroups);
  const fileRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [showErr, setShowErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const [photoErrs, setPhotoErrs] = useState<string[]>([]);
  const [retrying, setRetrying] = useState(false);
  const nrPending = useNrPending(id);
  const lostPhotos = useSyncExternalStore(failedPhotos.subscribe, () => failedPhotos.list(id ?? ''), () => failedPhotos.list(''));

  const isNew = !id;
  const own = defect?.reporterRole === 'melder' && perm.role === 'melder';
  const canEdit = isNew ? perm.createDefect : !!defect && (perm.editDefect || (own && defect.status === 'offen'));
  /** Schnellmeldung (Handy/Halle): nur das Nötigste im ersten Block, der Rest eingeklappt (Stufe A) */
  const quick = isNew && perm.role === 'melder';

  // ---- Lokaler Entwurf (Stufe A): Reload oder Verbindungsabbruch vernichtet die Eingabe nicht ----
  const draftId = useRef('');
  if (!draftId.current) draftId.current = uuid();
  const cloudUser = useCloud().userId;
  const storageKey = draftKeyFor('defect', cloudEnabled, getActiveOrg(), cloudEnabled ? cloudUser : (getState().me ?? null));
  const clearOwnDraft = () => { if (storageKey) clearDraft(window.localStorage, storageKey); };
  const [ready, setReady] = useState(!isNew);
  const [restored, setRestored] = useState<{ at: number; photosDropped: number } | null>(null);
  const [saveWarn, setSaveWarn] = useState<string | null>(null);
  const finished = useRef(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const readyRef = useRef(false);
  const persist = useCallback(() => {
    if (!readyRef.current || finished.current || !storageKey) return;
    const r = saveDraft(window.localStorage, storageKey, draftId.current, draftRef.current, EMPTY);
    setSaveWarn(!r.ok ? 'Der Entwurf kann auf diesem Gerät nicht gesichert werden (Speicher voll oder gesperrt) – beim Neuladen der Seite gehen die Eingaben verloren.' : draftNotice(r.photosDropped));
  }, [storageKey]);
  useEffect(() => {
    if (!isNew) return;
    if (cloudEnabled && !storageKey) return;   // Anmeldung läuft noch: erst mit Konto-ID einen Entwurf laden
    const l = storageKey ? loadDraft(window.localStorage, storageKey, EMPTY, Date.now(), ['articleRef', 'supplierId']) : null;
    if (l) { setDraft(l.draft); draftId.current = l.id; setRestored({ at: l.savedAt, photosDropped: l.photosDropped }); }
    readyRef.current = true;
    setReady(true);
  }, [isNew, storageKey]);
  useEffect(() => {
    if (!isNew || !ready) return;
    const t = window.setTimeout(persist, 300);
    return () => window.clearTimeout(t);
  }, [draft, isNew, ready, persist]);
  useEffect(() => {
    if (!isNew) return;
    const flush = () => persist();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flush);
    return () => { window.removeEventListener('pagehide', flush); document.removeEventListener('visibilitychange', flush); };
  }, [isNew, persist]);

  // ---- Senden mit Wiederholung ----
  const [send, setSend] = useState<{ state: 'idle' | 'sending' | 'failed'; msg: string; transient: boolean }>({ state: 'idle', msg: '', transient: false });
  const heldHere = useSyncExternalStore(outbox.subscribe, () => outbox.has('fehler'), () => false);
  /** Während der Vorgang läuft oder auf „Erneut senden“ wartet, sind die Felder gesperrt – sonst gingen spätere Änderungen beim Senden verloren */
  const lockedBySend = isNew && (send.state === 'sending' || (send.state === 'failed' && heldHere));
  const locked = !canEdit || lockedBySend;
  /** Wurde die wartende Meldung über die Leiste oben gesendet, ist hier nichts mehr zu tun: weiter zur Meldung */
  const savedMeanwhile = useStore((st) => st.defects.some((x) => x.id === draftId.current));
  useEffect(() => {
    if (isNew && send.state === 'failed' && !heldHere && savedMeanwhile && !finished.current) {
      finished.current = true;
      clearOwnDraft();
      setSend({ state: 'idle', msg: '', transient: false });
      go(`/fehler/${draftId.current}`);
    }
  }, [isNew, send.state, heldHere, savedMeanwhile, storageKey]);
  const v0: Draft = isNew ? draft : defect ? { ...EMPTY, ...defect, description: defect.description ?? '', article: defect.article ?? '', batch: defect.batch ?? '', photos: defect.photos ?? [], origin: defect.origin ?? 'intern', direction: defect.direction ?? (defect.origin === 'reklamation' ? 'kunde' : 'intern'), customer: defect.customer ?? '', productGroup: defect.productGroup ?? '', deliveryDate: defect.deliveryDate ?? '', fehlerbild: defect.fehlerbild ?? '', settlement: defect.settlement ?? '', fehlerbildProposal: defect.fehlerbildProposal ?? '', supplier: defect.supplier ?? '', qty: defect.qty === null ? '' : String(defect.qty) } : EMPTY;
  const v: Draft = { ...v0, origin: originOf(v0.direction) };
  const unclassified = !isNew && !!defect && !defect.direction;
  const closedCase = !isNew && defect?.status === 'freigegeben';
  // Karten-Plan (B2a): was ist offen, was eingeklappt, was steht im Kopf
  const s8d = useS8d();
  const defectCosts = useStore((st) => (id ? costsOf(st).filter((c) => c.kind === 'fehler' && c.refId === id && !c.removed) : []));
  const plan = (() => {
    const mine = id ? requestsOfDefect(s8d.requests, id).filter((r) => r.status !== 'storniert') : [];
    const live = mine.filter((r) => r.status !== 'akzeptiert');
    const today = todayISO();
    const kunde = defect?.direction === 'kunde';
    const paretoMissing = kunde && defect ? [!(defect.productGroup ?? '').trim(), !defect.deliveryDate, !(defect.fehlerbild ?? '').trim()].filter(Boolean).length : 0;
    const sum = defectCosts.reduce((a, c) => a + c.amount, 0);
    return planSections({
      direction: defect?.direction, supplierId: defect?.supplierId, supplierName: defect?.supplier, customer: defect?.customer,
      s8dActive: live.length, s8dDone: mine.length - live.length, s8dOverdue: live.filter((r) => s8dOverdue(r, today)).length,
      paretoMissing, photoCount: defect?.photos?.length ?? 0, photoLost: id ? lostPhotos.length : 0,
      costCount: defectCosts.length, costSumText: sum > 0 ? eur(sum) : '',
    });
  })();

  const setField = <K extends keyof Draft>(k: K, val: Draft[K]) => {
    if (isNew) setDraft((d) => ({ ...d, [k]: val }));
    else {
      const patch: Partial<Defect> = { [k]: k === 'qty' ? (val === '' ? null : Number(val)) : val } as Partial<Defect>;
      act.updateDefect(defect!.id, patch);
    }
  };
  /** Artikel: Snapshot-Text + Verweis; bei Kundenreklamationen kommt die Produktgruppe automatisch aus dem Artikelstamm */
  const groupOfRef = (ref?: ArticleRef) => { const g = hitOfRef(ref)?.groupCode; return g && groups.some((x) => x.code === g && x.active !== false) ? g : ''; };
  const setArticle = (text: string, ref?: ArticleRef) => {
    const grp = v.origin === 'reklamation' ? groupOfRef(ref) : '';
    const patch: Partial<Defect> = { article: text, articleRef: ref, ...(grp && grp !== v.productGroup ? { productGroup: grp } : {}) };
    if (isNew) setDraft((d) => ({ ...d, ...patch } as Draft)); else act.updateDefect(defect!.id, patch);
  };
  const setDirection = (dir: Direction, reason = '') => {
    const grp = dir === 'kunde' && !v.productGroup ? groupOfRef(v.articleRef) : '';
    if (isNew) setDraft((d) => ({ ...d, direction: dir, origin: originOf(dir), ...(grp ? { productGroup: grp } : {}) }));
    else { act.setDefectDirection(defect!.id, dir, reason); if (grp) act.updateDefect(defect!.id, { productGroup: grp }); }
  };
  const bindText = (k: 'article' | 'batch' | 'description' | 'qty') => ({ value: v[k], disabled: locked, ...(isNew ? { onChange: (x: string) => setField(k, x) } : { onCommit: (x: string) => setField(k, x) }) });
  const bindSel = (k: 'errorType' | 'location') => ({ value: v[k], disabled: locked, onChange: (x: string) => setField(k, x) });

  const { levels: reqLevels, active: reqActive } = useRequiredInfo('defect');
  const mode = { quick, formActive: reqActive };
  const skip = skippedRequired(mode);
  const rq = (f: string) => isRequired(reqLevels, f);
  const errors = useMemo(() => {
    const e: Partial<Record<keyof Draft, string>> = {};
    const row = { article: v.article, batch: v.batch, error_type: v.errorType, location: v.location, blocked: v.blocked, description: v.description, qty: v.qty === '' ? null : Number(v.qty), origin: v.origin, product_group: v.productGroup, fehlerbild: v.fehlerbild, fehlerbild_proposal: v.fehlerbildProposal, delivery_date: v.deliveryDate };
    const KEY: Record<string, keyof Draft> = { article: 'article', batch: 'batch', location: 'location', blocked: 'blocked', description: 'description', qty: 'qty', photos: 'photos', product_group: 'productGroup', fehlerbild: 'fehlerbild', delivery_date: 'deliveryDate' };
    const MSG: Record<string, string> = {
      article: 'Bitte Artikel / Bauteil angeben.', batch: 'Bitte Charge oder Auftragsnummer angeben.', location: 'Bitte Fehlerort wählen.',
      blocked: 'Bitte „Ja“ oder „Nein“ wählen – ohne Entscheidung kein Speichern.', description: 'Bitte den Fehler in mindestens 15 Zeichen beschreiben (Was? Wo? Wie viele?).',
      photos: 'Bitte mindestens ein Foto hinzufügen.', qty: 'Bitte die Menge angeben.',
      product_group: 'Bei Kundenreklamationen Pflicht – sonst fehlt sie im Produkt-Pareto.', fehlerbild: 'Fehlerbild aus dem Katalog wählen (oder neues vorschlagen).',
      delivery_date: 'Lieferdatum ist die Basis der Pareto-Statistik (nicht das Reklamationsdatum).',
    };
    if (!v.errorType && errorTypeRequired(mode)) e.errorType = 'Bitte Fehlerart wählen.';
    for (const m of missingRequired('defect', 'anlegen', row, reqLevels, { photos: v.photos.length })) { if (skip.includes(m.field)) continue; const k = KEY[m.field]; if (k) e[k] = MSG[m.field] ?? `Bitte ${m.label} angeben.`; }
    if (v.qty !== '' && !(Number.isInteger(Number(v.qty)) && Number(v.qty) >= 1)) e.qty = 'Menge als ganze Zahl ab 1.';
    return e;
  }, [reqLevels, quick, reqActive, v.article, v.batch, v.errorType, v.location, v.blocked, v.description, v.photos.length, v.qty, v.origin, v.productGroup, v.deliveryDate, v.fehlerbild, v.fehlerbildProposal]);
  const errCount = Object.keys(errors).length;
  const eff = (k: keyof Draft) => (isNew && showErr ? errors[k] : undefined);
  if (!isNew && !defect) return <Empty>Meldung nicht gefunden. <Link to="/fehler" className="font-semibold text-brand-700 underline">Zur Liste</Link></Empty>;
  if (defect && perm.seeOnlyOwn && defect.reporterRole !== 'melder') return <Empty>Diese Meldung gehört nicht zu dir – als Melder siehst du nur eigene Meldungen.</Empty>;

  const addPhotos = async (files: FileList | null) => {
    if (!files || !files.length) return;
    setBusy(true);
    const errs: string[] = [];
    try {
      const room = 5 - v.photos.length;
      const picked = Array.from(files);
      const imgs: string[] = [];
      for (const f of picked) {
        if (imgs.length >= room) break;
        const why = photoFileError(f);
        if (why) { errs.push(why); continue; }
        try { imgs.push(await compressImage(f)); } catch { errs.push(photoDecodeError(f.name)); }
      }
      if (imgs.length) setField('photos', [...v.photos, ...imgs]);
      if (picked.length - errs.length > room) errs.push('Maximal 5 Fotos je Meldung.');
    } finally {
      setPhotoErrs(errs);
      if (errs.length) toast(errs[0], 'err');
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const retryPhotos = async () => {
    const w = fehlerCloud();
    if (!w || !defect) return;
    setRetrying(true);
    try { await w.retryPhotos(defect.id); toast('Foto gespeichert.'); } catch { /* Hinweis kommt aus dem Speichervorgang */ } finally { setRetrying(false); }
  };

  /** Meldung ist gespeichert (oder der Server hat sie samt allem Wesentlichen): Entwurf leeren, zur Meldung wechseln */
  const finishOk = (recId: string, nrText?: string) => {
    finished.current = true;
    clearOwnDraft();
    setSend({ state: 'idle', msg: '', transient: false });
    if (nrText) toast(`Meldung ${nrText} gespeichert.`);
    go(`/fehler/${recId}`);
  };
  const failSend = (e: unknown) => {
    const msg = e instanceof Error ? e.message : String(e);
    setSend({ state: 'failed', msg, transient: /Keine Verbindung|wartet|warten/.test(msg) });
  };
  const create = async () => {
    const rec = act.addDefect({ article: v.article.trim(), articleRef: v.articleRef, batch: v.batch.trim(), errorType: effectiveErrorType(v.errorType, mode, restTypeLabel()), location: v.location, blocked: v.blocked, qty: v.qty === '' ? null : Number(v.qty), description: v.description.trim(), photos: v.photos, origin: originOf(v.direction), direction: v.direction, ...(v.customer.trim() ? { customer: v.customer.trim() } : {}), productGroup: v.productGroup, deliveryDate: v.deliveryDate, fehlerbild: v.fehlerbild.trim(), settlement: v.settlement, fehlerbildProposal: v.fehlerbildProposal, ...(v.supplier.trim() ? { supplier: v.supplier.trim() } : {}), ...(v.supplierId ? { supplierId: v.supplierId } : {}) }, { id: draftId.current });
    if (!fehlerCloud()) { finished.current = true; clearOwnDraft(); toast(`Meldung ${rec.nr} gespeichert.`); go(`/fehler/${rec.id}`); return; }
    trackNr('fehler', rec.id);
    setSend({ state: 'sending', msg: '', transient: false });
    try {
      await queueOf('fehler');
      const nr = await savedNr('fehler', () => getState().defects.find((x) => x.id === rec.id)?.nr, rec.nr).catch(() => rec.nr);
      finishOk(rec.id, nr);
    } catch (e) {
      // Nur ein Foto fehlt: die Meldung steht am Server – weiter zur Meldung, dort gibt es „Erneut versuchen“ für das Foto
      if (e instanceof PartialSaveError) finishOk(rec.id);
      else failSend(e);
    }
  };
  const resend = async () => {
    setSend({ state: 'sending', msg: '', transient: false });
    const rep = await resendArea('fehler');
    if (rep.busy) { setSend({ state: 'failed', msg: 'Ein Sendevorgang läuft schon – bitte einen Moment warten.', transient: true }); return; }
    if (outbox.has('fehler')) { setSend({ state: 'failed', msg: 'Noch keine Verbindung – nichts verloren. Bitte später erneut senden.', transient: true }); return; }
    if (getState().defects.some((x) => x.id === draftId.current)) finishOk(draftId.current, getState().defects.find((x) => x.id === draftId.current)?.nr);
    else await create();   // vom Server abgelehnt oder verworfen: mit denselben Eingaben und derselben ID neu versuchen
  };
  const save = () => {
    setShowErr(true);
    if (send.state === 'sending') return;   // Doppelklick: kein zweiter Vorgang
    const dirErr = directionError(v.direction, v.supplierId);
    if (dirErr) { toast(dirErr, 'warn'); return; }
    if (errCount) {
      toast(`Bitte ${errCount} Pflichtangabe${errCount === 1 ? '' : 'n'} ergänzen.`, 'warn');
      return;
    }
    const step = nextSubmitStep({ savedInStore: getState().defects.some((x) => x.id === draftId.current), held: outbox.has('fehler') });
    if (step === 'resend') void resend();
    else if (step === 'finish') finishOk(draftId.current, getState().defects.find((x) => x.id === draftId.current)?.nr);
    else void create();
  };

  const applyAi = (s: Suggestion): boolean => {
    if (locked) return false;
    if (s.target === 'description') setField('description', v.description.trim() ? v.description.trim() + '\n' + s.text : s.text);
    else if (s.target === 'blocked') setField('blocked', !!s.extra?.value);
    else return false;
    return true;
  };

  const articleF = (
          <ArticlePicker label="Artikel / Bauteil" required={rq('article')} value={v.article} articleRef={v.articleRef} disabled={locked} error={eff('article')} live={isNew} testId="defect-article"
            onPick={(h) => setArticle(hitLabel(h), h.ref)} onText={(t) => setArticle(t, refForText(t))} />
  );
  const batchF = (
          <TextField label="Charge / Auftrag" required={rq('batch')} placeholder="z. B. Auftrag 4500123 / Charge WA-24-1187" error={eff('batch')} {...bindText('batch')} />
  );
  const descF = (
          <div className="sm:col-span-2 space-y-2">
            <div className="relative">
              <TextField label={quick ? 'Kurz beschreiben – eintippen oder einsprechen' : 'Fehlerbeschreibung – einfach eintippen oder einsprechen'} required={rq('description')} multiline rows={quick ? 3 : 4} placeholder="Was ist der Fehler? Wo am Teil? Wie viele Teile? Soll-Ist?" error={eff('description')} hint="Mindestens 15 Zeichen. Daraus wird anhand von Stichwörtern eine Fehlerart vorgeschlagen." {...bindText('description')} />
              {!locked && <MicButton onText={(t) => setField('description', (v.description ? v.description.trim() + ' ' : '') + t)} />}
            </div>
            {!locked && <ErrorTypeHint text={`${v.description} ${v.fehlerbild}`} current={v.errorType} onApply={(t) => setField('errorType', t)} />}
          </div>
  );
  const errF = (
          <SelectField label={quick ? 'Fehlerart (wenn bekannt)' : 'Fehlerart'} required={errorTypeRequired(mode)} placeholder={quick && !reqActive ? '– noch offen (QM ordnet zu) –' : undefined} options={pickOptions('fehlerarten', v.errorType)} error={eff('errorType')} {...bindSel('errorType')} />
  );
  const locF = (
          <SelectField label="Fehlerort (wo entdeckt?)" required={rq('location')} options={pickOptions('fehlerorte', v.location)} error={eff('location')} {...bindSel('location')} />
  );
  const blockedF = (
          <YesNo label={quick ? 'Teile gesperrt?' : 'Sofort-Sperre der Ware?'} big={quick} required={rq('blocked')} value={v.blocked} onChange={(x) => setField('blocked', x)} disabled={locked} error={eff('blocked')} />
  );
  const qtyF = (
          <TextField label="Betroffene Menge (Stück)" required={rq('qty')} type="number" min="1" placeholder={rq('qty') ? undefined : 'optional'} error={eff('qty')} {...bindText('qty')} />
  );
  const supF = (
          <SupplierPicker label={v.direction === 'lieferant' ? 'Lieferant (Pflicht)' : 'Lieferant / Verursacher (bei Zukaufteilen)'} value={v.supplier} supplierId={v.supplierId} disabled={locked} live={isNew} testId="defect-supplier" hint={v.direction === 'lieferant' ? 'Pflicht bei Richtung „Lieferant“ – zählt für PPM und Lieferantenbewertung.' : 'Optional – zählt für PPM und Lieferantenbewertung.'}
            onChange={(name, supplierId) => { if (isNew) setDraft((d) => ({ ...d, supplier: name, supplierId })); else act.updateDefect(defect!.id, { supplier: name, supplierId }); }} />
  );
  const directionBody = (
    <>
        <DirectionPicker value={unclassified ? null : v.direction} disabled={isNew ? locked : !perm.editDefect} closedCase={closedCase} suggestion={unclassified && defect ? suggestDirection(defect) : null} supplierId={v.supplierId}
          onPick={(dir, reason) => setDirection(dir, reason)} />
        {v.direction === 'kunde' && (
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <TextField label="Kunde (optional)" value={v.customer} disabled={locked} placeholder="z. B. Muster Kunde AG" maxLength={200} {...(isNew ? { onChange: (x: string) => setField('customer', x) } : { onCommit: (x: string) => setField('customer', x) })} hint="Erscheint in der Kundenfassung des 8D." />
          </div>
        )}
        {v.direction === 'lieferant' && !v.supplierId && <div className="mt-3"><Notice kind="warn">Bei Richtung „Lieferant“ ist der Lieferant Pflicht – bitte oben bei den Fehlerdaten wählen.</Notice></div>}
        {v.direction === 'kunde' && v.supplierId && <p className="mt-2 text-xs text-slate-700">Der Lieferant (Verursacher) bleibt zusätzlich erfasst – er zählt weiter für PPM und Lieferantenbewertung.</p>}
    </>
  );
  const directionCard = (
      <Card title="Wer ist betroffen?" icon={<LuClipboardList />} id="RICHTUNG">
        {directionBody}
      </Card>
  );
  const reklaBody = (
    <>
        {!isNew && v.direction === 'kunde' && (() => {
          const miss = [!v.productGroup.trim() && 'Produktgruppe (zählt im Pareto unter „Nicht zugeordnet“)', !v.deliveryDate && 'Lieferdatum (ersatzweise gilt das Meldedatum)', !v.fehlerbild.trim() && 'Fehlerbild (ersatzweise zählt die Fehlerart)'].filter(Boolean) as string[];
          return miss.length ? <div className="mb-3" data-testid="pareto-missing"><Notice kind="warn">Für das Produkt-Pareto fehlt noch: {miss.join('; ')}. Kein Muss – die Auswertung läuft auch so, wird mit den Angaben aber genauer.</Notice></div> : null;
        })()}
        <div className="grid gap-4 sm:grid-cols-2">
          {v.direction === 'kunde' && <>
            <SelectField label="Produktgruppe" required={rq('product_group')} value={v.productGroup} disabled={locked} options={groups.filter((g) => g.active !== false || g.code === v.productGroup).map((g) => ({ value: g.code, label: `${g.name} (${g.code})${g.active === false ? ' – deaktiviert' : ''}` }))} onChange={(x) => setField('productGroup', x)} error={eff('productGroup')} />
            <TextField label="Lieferdatum der Ware" required={rq('delivery_date')} type="date" value={v.deliveryDate} disabled={locked} {...(isNew ? { onChange: (x: string) => setField('deliveryDate', x) } : { onCommit: (x: string) => setField('deliveryDate', x) })} error={eff('deliveryDate')} hint="Statistik nach Lieferdatum – nicht nach Reklamationsdatum (FB-PA-01)." />
            <FehlerbildPicker v={v} locked={locked} setField={setField} isNew={isNew} err={eff('fehlerbild')} />
            <SelectField label="Abrechnung" value={v.settlement} placeholder="" disabled={locked} options={[{ value: '', label: 'normal bewerten' }, { value: 'kulanz', label: 'Kulanz (nicht bewertet)' }, { value: 'verrechnet', label: 'Reklamation verrechnet (nicht bewertet)' }]} onChange={(x) => setField('settlement', x as Draft['settlement'])} />
          </>}
        </div>
    </>
  );
  const directionFold = (
      <FoldCard title="Wer ist betroffen?" icon={<LuClipboardList />} summary={plan.richtung.summary} tone={plan.richtung.tone} autoOpen={plan.richtung.open} id="RICHTUNG" testId="fold-richtung">{directionBody}</FoldCard>
  );
  const reklaCard = (
      <Card title="Kundenreklamation & Produkt-Pareto" icon={<LuClipboardList />}>
        {reklaBody}
      </Card>
  );
  const photoBody = (
    <>
        <PhotoGrid photos={v.photos} onRemove={!locked && (isNew || v.photos.length > 1) ? (i) => setField('photos', v.photos.filter((_, j) => j !== i)) : undefined} />
        {!locked && (
          <div className="no-print mt-3">
            <input ref={fileRef} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => addPhotos(e.target.files)} data-testid="photo-input" aria-label="Foto aufnehmen oder hochladen" />
            <Btn variant="soft" icon={<LuCamera />} onClick={() => fileRef.current?.click()} disabled={busy || v.photos.length >= 5}>{busy ? 'Foto wird verarbeitet …' : 'Foto aufnehmen / hochladen'}</Btn>
            <span className="ml-3 whitespace-nowrap text-[11px] text-slate-500">{v.photos.length} von 5 Fotos</span>
            <p className="mt-2 text-[11px] text-slate-500">Pflicht: Mindestens ein Foto – es belegt den Fehler und hilft bei der Ursachensuche.</p>
            {eff('photos') && <p className="mt-2 text-[11px] font-medium text-red-600" role="alert">{eff('photos')}</p>}
            {photoErrs.length > 0 && <div className="mt-2"><Notice kind="err"><ul className="space-y-0.5" role="alert">{photoErrs.map((m) => <li key={m}>{m}</li>)}</ul></Notice></div>}
          </div>
        )}
        {!isNew && lostPhotos.length > 0 && (
          <div className="mt-3 space-y-2" data-testid="photo-failed">
            <Notice kind="err">
              <span><b>{lostPhotos.length === 1 ? '1 Foto ist nicht gespeichert.' : `${lostPhotos.length} Fotos sind nicht gespeichert.`}</b> Die Meldung selbst ist gespeichert. Das Foto bleibt auf diesem Gerät, bis es hochgeladen ist ({lostPhotos[0].reason}).</span>
            </Notice>
            <PhotoGrid photos={lostPhotos.map((p) => p.url)} size="sm" />
            <Btn variant="soft" icon={<LuLoader />} onClick={retryPhotos} disabled={retrying} data-testid="photo-retry">{retrying ? 'Wird hochgeladen …' : 'Erneut versuchen'}</Btn>
          </div>
        )}
        {isNew && showErr && errCount > 0 && <div className="mt-3"><Notice kind="err">Es fehlen noch {errCount} Pflichtangabe{errCount === 1 ? '' : 'n'} – rot markiert.</Notice></div>}
    </>
  );
  const photoCard = (
      <Card title={<>Fotos <span className="text-red-600">*</span></>} icon={<LuCamera />}>
        {photoBody}
      </Card>
  );
  const locQ = (
          <ChipChoice label="Bereich / Ort – wo ist es aufgefallen?" required={rq('location')} options={pickOptions('fehlerorte', v.location)} value={v.location} disabled={locked} error={eff('location')} onChange={(x) => setField('location', x)} />
  );
  const gaps = defect ? quickGaps(defect, isRestType(defect)) : null;
  const draftHasContent = draft.photos.length > 0 || JSON.stringify({ ...draft, photos: [] }) !== JSON.stringify({ ...EMPTY, photos: [] });
  const discardDraft = () => {
    clearOwnDraft();
    draftId.current = uuid();
    setDraft(EMPTY); setRestored(null); setShowErr(false); setSaveWarn(null); setSend({ state: 'idle', msg: '', transient: false });
  };

  const status = defect?.status ?? 'offen';
  const sev = v.blocked === true;

  return (
    <ToolFrame
      title={isNew ? 'Neue Fehlermeldung' : nrPending ? 'Nummer wird vergeben …' : defect!.nr}
      icon={<LuClipboardList />}
      subtitle={isNew ? 'Pflichtfelder sind mit * markiert' : `${defect!.article} · erfasst ${fmtDate(defect!.createdAt)} von ${defect!.reporter}`}
      steps={STEPS}
      status={isNew ? undefined : status}
      statusLabel={status === 'freigegeben' ? 'Abgeschlossen' : undefined}
      onExport={() => window.print()}
      back={{ to: '/fehler', label: 'Zur Meldungsliste' }}
      banner={locked && !isNew ? <LockBanner>{perm.role === 'leser' ? 'Rolle Leser: nur Lesezugriff.' : own ? 'Diese Meldung wird bereits bearbeitet und ist für dich gesperrt.' : 'Für deine Rolle ist die Bearbeitung gesperrt.'}</LockBanner> : undefined}
      ai={
        <AiPanel
          buttons={[{ action: 'defect_text', label: 'Fehlerbeschreibung vorformulieren' }, { action: 'defect_sperre', label: 'Sofort-Sperre einschätzen' }]}
          context={{ defect: { nr: defect?.nr ?? 'neu', article: v.article, batch: v.batch, errorType: v.errorType, location: v.location, blocked: v.blocked, qty: v.qty === '' ? null : Number(v.qty), description: v.description } }}
          entity={isNew ? undefined : { type: 'defect', id: defect!.id, ref: defect!.nr }}
          onApply={applyAi}
          disabled={locked}
          disabledReason="Für deine Rolle ist das Formular gesperrt."
        />
      }
      audit={isNew ? undefined : { type: 'defect', id: defect!.id }}
    >
      {sev && (
        <div className="flex items-start gap-2 rounded-lg border-2 border-red-400 bg-red-50 px-3 py-2.5 text-sm font-semibold text-red-800" role="alert">
          <LuPackageX className="mt-0.5 shrink-0 text-lg" /> Ware wird gesperrt: Sperrkennzeichnung anbringen, Ware getrennt lagern, QS informieren.
        </div>
      )}

      {!isNew && gaps?.open && perm.editDefect && (
        <div data-testid="quick-gaps"><Notice kind="warn"><span><b>Schnell erfasst – bitte nachpflegen:</b> {gaps.labels.join(', ')}. Ohne diese Angaben fehlt die Meldung in Artikel- und Chargen-Auswertungen.</span></Notice></div>
      )}

      {isNew && restored && !finished.current && (
        <div data-testid="draft-restored"><Notice kind="ok"><span><b>Entwurf wiederhergestellt</b> (gesichert {new Date(restored.at).toLocaleString('de-AT', { dateStyle: 'short', timeStyle: 'short' })}). Er bleibt auf diesem Gerät, bis du ihn verwirfst oder die Meldung gesendet ist.{restored.photosDropped > 0 ? ` ${restored.photosDropped} Foto${restored.photosDropped === 1 ? '' : 's'} konnte${restored.photosDropped === 1 ? '' : 'n'} nicht mitgesichert werden – bitte neu aufnehmen.` : ''}</span></Notice></div>
      )}
      {isNew && saveWarn && <div data-testid="draft-warn"><Notice kind="warn">{saveWarn}</Notice></div>}
      {isNew && send.state === 'failed' && (
        <div data-testid="send-failed"><Notice kind="err"><span><b>{send.transient ? 'Nicht gespeichert – Verbindung prüfen.' : 'Nicht gespeichert.'}</b> {send.transient ? 'Deine Eingaben sind erhalten (auch nach einem Neuladen der Seite). Sobald die Verbindung steht, unten „Erneut senden“ – es entsteht kein zweiter Eintrag.' : `Der Server hat die Meldung abgelehnt: ${send.msg} Deine Eingaben sind erhalten – bitte anpassen und erneut senden.`}</span></Notice></div>
      )}

      {!isNew && <NextStep defect={defect!} analysis={analysis} />}

      {isNew ? (
        <>
          <Card title={quick ? 'Schnellmeldung' : 'Fehlerdaten'} icon={<LuClipboardList />}>
            <div className="grid gap-4 sm:grid-cols-2">
              {quick ? <div className="sm:col-span-2">{locQ}</div> : locF}
              <div className={quick ? 'sm:col-span-2' : ''}>{blockedF}</div>
              {descF}
            </div>
          </Card>
          {photoCard}
          <Collapsible title="Weitere Angaben (optional, sonst QM)" defaultOpen={!quick} forceOpen={showErr && hiddenHasError(Object.keys(errors))} testId="more-toggle">
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                {articleF}
                {batchF}
                {errF}
                {qtyF}
                {supF}
              </div>
              {directionCard}
              {reklaCard}
            </div>
          </Collapsible>
        </>
      ) : (
        <>
          {(() => {
            const fields = (
              <div className="grid gap-4 sm:grid-cols-2">
                {articleF}
                {batchF}
                {descF}
                {errF}
                {locF}
                {blockedF}
                {qtyF}
                {supF}
              </div>
            );
            if (!closedCase || !defect) return <Card title="Fehlerdaten" icon={<LuClipboardList />}>{fields}</Card>;
            // Abgeschlossen: kompakte Zusammenfassung, jede Angabe in einer eigenen Zeile (390 px: nichts nebeneinander gequetscht); Felder dahinter
            const facts = closedFacts(defect);
            return (
              <FoldCard title="Fehlerdaten" icon={<LuClipboardList />} summary={closedSummary(defect)} tone={gaps?.open ? 'warn' : 'neutral'} autoOpen={!!gaps?.open} testId="fold-fehlerdaten"
                preview={(
                  <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2" data-testid="closed-facts">
                    {facts.map((x) => (
                      <div key={x.label} className="flex min-w-0 flex-col sm:flex-row sm:gap-2"><dt className="shrink-0 text-xs font-semibold text-slate-600 sm:w-32 sm:pt-0.5">{x.label}</dt><dd className="min-w-0 break-words font-medium text-slate-900">{x.value}</dd></div>
                    ))}
                  </dl>
                )}>
                {fields}
              </FoldCard>
            );
          })()}
          {directionFold}

          {!isNew && defect && defect.supplierId && perm.editDefect && (
            <FoldCard title="Lieferanten-8D" icon={<LuClipboardList />} summary={plan.lieferant8d.summary} tone={plan.lieferant8d.tone} autoOpen={plan.lieferant8d.open} className="no-print" testId="fold-lieferant8d"><SupplierRequestCard defectId={defect.id} /></FoldCard>
          )}

          <FoldCard title="Kundenreklamation & Produkt-Pareto" icon={<LuClipboardList />} summary={plan.rekla.summary} tone={plan.rekla.tone} autoOpen={plan.rekla.open} applicable={plan.rekla.applicable} testId="fold-rekla">{reklaBody}</FoldCard>

          <FoldCard title={<>Fotos <span className="text-red-600">*</span></>} icon={<LuCamera />} summary={plan.fotos.summary} tone={plan.fotos.tone} autoOpen={plan.fotos.open} testId="fold-fotos">{photoBody}</FoldCard>

          {!isNew && defect && canAccess(perm.role, 'kosten') && (
            <FoldCard title="Fehlerkosten" icon={<LuEuro />} summary={plan.kosten.summary} tone={plan.kosten.tone} autoOpen={plan.kosten.open} className="no-print" testId="fold-kosten"><DefectCosts defectId={defect.id} bare /></FoldCard>
          )}
        </>
      )}

      {isNew && draftHasContent && !lockedBySend && send.state !== 'sending' && (
        <div className="no-print"><button type="button" onClick={discardDraft} data-testid="draft-discard" className="text-xs font-semibold text-slate-600 underline">Eingaben verwerfen und leeres Formular</button></div>
      )}

      {isNew ? (
        <div className="no-print sticky bottom-20 z-10 space-y-2 md:bottom-4">
          <div className="flex flex-wrap gap-2">
            <Btn icon={send.state === 'sending' ? <LuLoader className="animate-spin" /> : send.state === 'failed' ? <LuSend /> : <LuSave />} onClick={save} disabled={send.state === 'sending'} className="flex-1 sm:flex-none" data-testid={send.state === 'failed' ? 'resend-defect' : 'save-defect'}>
              {send.state === 'sending' ? 'Wird gesendet …' : send.state === 'failed' ? 'Erneut senden' : 'Meldung speichern'}
            </Btn>
            <Btn variant="secondary" onClick={() => go('/fehler')}>Abbrechen</Btn>
          </div>
        </div>
      ) : null}
    </ToolFrame>
  );
}


/** Einstufung: Welchen Weg nimmt die Meldung? Sofort erledigt · Kurzer Weg (Ursache + Maßnahme) · 8D-Report */
function NextStep({ defect, analysis }: { defect: Defect; analysis?: { id: string; nr: string; shortClosed?: unknown; reportId: string | null } }) {
  const perm = usePerm();
  const all = useStore((s) => s.defects);
  const report = useStore((s) => s.reports.find((r) => r.defectId === defect.id));
  const [pick, setPick] = useState<TriagePath | null>(null);
  const [action, setAction] = useState('');
  const [reason, setReason] = useState('');
  const [reopen, setReopen] = useState('');
  const fmeaHigh = useStore((s) => (defect.articleRef ? akteOfArticle(s, defect.articleRef, todayISO())?.kpis.topAp?.ap === 'H' : false));
  const t = useMemo(() => triage(defect, all, { fmeaHigh }), [defect, all, fmeaHigh]);
  const minReason = closeReasonMin(defect.direction);
  const c = defect.closure;
  const rc = useReviewCtx();

  if (inFirstReview(defect, rc.flagOn)) return <FirstReviewCard defect={defect} />;

  if (c) return (
    <Card title="Abgeschlossen" icon={<LuCheck />} className="no-print">
      <div data-testid="closure">
        <p className="text-sm text-slate-800"><b>{c.kind === 'sofort' ? 'Sofort erledigt' : 'Kurzer Weg (Ursache + Maßnahme)'}:</b> {c.action}{c.reason ? ` – ${c.reason}` : ''}</p>
        <p className="mt-1 text-xs text-slate-600">{c.by ? `${c.by} · ` : ''}{fmtDate(c.at)}{analysis ? <> · <Link to={`/analyse/${analysis.id}`} className="font-semibold text-brand-700 underline">{analysis.nr}</Link></> : null}</p>
        {perm.editAnalysis && c.kind === 'sofort' && (
          <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
            <TextField label="Doch nicht erledigt? Grund für das Wiederöffnen" value={reopen} onChange={setReopen} />
            <Btn variant="secondary" disabled={reopen.trim().length < 5} data-testid="reopen" onClick={() => { act.reopenDefect(defect.id, reopen); setReopen(''); toast('Meldung wieder geöffnet.'); }}>Wieder öffnen</Btn>
          </div>
        )}
      </div>
    </Card>
  );

  if (analysis) return (
    <Card title="Nächster Schritt" icon={<LuArrowRight />} className="no-print" id="NAECHSTER-SCHRITT">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-slate-700">{report ? <>Für diese Meldung läuft der 8D-Report <b>{report.nr}</b>.</> : analysis.shortClosed ? <>Ursache ist geklärt – die Maßnahmen aus <b>{analysis.nr}</b> laufen. Sind alle erledigt, schließt sich die Meldung von selbst.</> : <>Für diese Meldung läuft die Ursachenanalyse <b>{analysis.nr}</b>.</>}</p>
        {report && perm.edit8D ? <Btn icon={<LuArrowRight />} onClick={() => go(`/8d/${report.id}`)}>8D-Report öffnen</Btn>
          : <Btn icon={<LuArrowRight />} onClick={() => go(`/analyse/${analysis.id}`)} disabled={!perm.editAnalysis && perm.role !== 'leser'}>Ursachenanalyse öffnen</Btn>}
      </div>
    </Card>
  );

  if (!perm.editAnalysis) return (
    <Card title="Nächster Schritt" icon={<LuArrowRight />} className="no-print" id="NAECHSTER-SCHRITT">
      <Notice kind="ok">Die Meldung ist gespeichert – danke! Das QS-Team entscheidet jetzt, wie es weitergeht. Du musst nichts weiter tun.</Notice>
    </Card>
  );

  const OPTS: { k: TriagePath; t: string; d: string; when: string }[] = [
    { k: 'sofort', t: 'Sofort erledigt', d: 'Kleine Abweichung, schon behoben. Kurz festhalten, was getan wurde – fertig.', when: 'Einzelfall, kein Kunde betroffen' },
    { k: 'kurz', t: 'Ursache + Maßnahme', d: 'Mit 5-mal-Warum die Ursache finden und eine Maßnahme festlegen. Ohne 8D-Bericht.', when: 'Soll nicht wieder passieren' },
    { k: '8d', t: '8D-Report', d: 'Der volle Weg im Team – mit Sofortmaßnahme, Wirksamkeitsprüfung und Bericht für den Kunden.', when: 'Reklamation, Wiederholer, großer Schaden' },
  ];
  const start = (to8d: boolean) => { const a = act.startAnalysis(defect.id); trackNr('fehler', a.id); void savedNr('fehler', () => getState().analyses.find((x) => x.id === a.id)?.nr, a.nr).then((nr) => toast(`Analyse ${nr} gestartet – alle Daten sind übernommen.${to8d ? ' Danach geht es in den 8D-Report.' : ''}`)).catch(() => undefined); go(`/analyse/${a.id}`); };
  return (
    <Card title="Nächster Schritt: wie geht es weiter?" icon={<LuArrowRight />} className="no-print" id="NAECHSTER-SCHRITT">
      <div data-testid="triage">
        <p className="text-sm text-slate-700">Nicht jede Meldung braucht einen 8D-Report. Wähle den Weg, der zum Problem passt – alle Daten werden übernommen.</p>
        <div className="mt-2 flex items-start gap-2 rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/70 p-2.5 text-sm" data-testid="triage-hint">
          <LuSparkles className="mt-0.5 shrink-0 text-amber-600" aria-hidden />
          <p><span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-900">Empfehlung</span> <b>{OPTS.find((o) => o.k === t.path)!.t}</b> – {t.reasons.join('; ')}. <span className="text-slate-600">Du entscheidest.</span></p>
        </div>
        <div className="mt-3 grid gap-2 md:grid-cols-3" role="radiogroup" aria-label="Weg wählen">
          {OPTS.map((o, i) => (
            <button key={o.k} type="button" role="radio" aria-checked={pick === o.k} data-path={o.k} onClick={() => setPick(o.k)}
              className={cx('rounded-2xl border-2 p-3 text-left transition', pick === o.k ? 'border-brand-700 bg-brand-50' : 'border-slate-200 bg-white hover:border-slate-300')}>
              <span className="flex items-center gap-2"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-800 text-xs font-extrabold text-white">{i + 1}</span><span className="font-bold text-slate-900">{o.t}</span>{t.path === o.k && <span className="rounded-full bg-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">empfohlen</span>}</span>
              <span className="mt-1.5 block text-xs leading-snug text-slate-700">{o.d}</span>
              <span className="mt-1.5 block text-[11px] font-semibold text-slate-600">Passt bei: {o.when}</span>
            </button>
          ))}
        </div>
        {pick === 'sofort' && (
          <div className="mt-3 space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-3">
            {t.path !== 'sofort' && <Notice kind="warn">Empfohlen wäre „{OPTS.find((o) => o.k === t.path)!.t}“ ({t.reasons[0]}). Wenn du trotzdem sofort abschließt, begründe es bitte gut.</Notice>}
            <SelectField label="Was wurde getan?" required value={action} options={pickLabels('abschluss').map((x) => ({ value: x, label: x }))} onChange={setAction} />
            <TextField label="Kurze Begründung" required multiline rows={2} value={reason} onChange={setReason} placeholder="z. B. 3 Gehäuse nachgearbeitet, Rest der Charge geprüft – in Ordnung." hint={`Mindestens ${minReason} Zeichen.${defect.direction === 'kunde' ? ' Bei einer Kundenreklamation ohne 8D ist die Begründung Pflicht.' : ''} Steht danach unveränderbar im Audit-Trail.`} />
            <Btn icon={<LuCheck />} variant="success" disabled={!action || reason.trim().length < minReason} data-testid="close-direct" onClick={() => { act.closeDefectDirect(defect.id, action, reason); toast('Meldung abgeschlossen – keine weitere Arbeit nötig.'); }}>Meldung abschließen</Btn>
          </div>
        )}
        {pick === 'kurz' && <div className="mt-3 flex flex-wrap items-center gap-3"><p className="min-w-0 flex-1 text-sm text-slate-700">Du findest in der Analyse die Ursache und legst eine Maßnahme fest. Ist sie erledigt, schließt sich die Meldung von selbst.</p><Btn icon={<LuArrowRight />} data-testid="start-analysis" onClick={() => start(false)}>Ursachenanalyse starten</Btn></div>}
        {pick === '8d' && <div className="mt-3 flex flex-wrap items-center gap-3"><p className="min-w-0 flex-1 text-sm text-slate-700">Der 8D-Report beginnt mit der Ursachenanalyse (D4). Danach überführst du sie mit einem Klick – D1 bis D4 sind dann schon ausgefüllt.</p><Btn icon={<LuArrowRight />} data-testid="start-8d" onClick={() => start(true)}>Mit der Ursachenanalyse beginnen</Btn></div>}
      </div>
    </Card>
  );
}

export function FehlerPage({ param }: { param?: string }) {
  if (!param) return <FehlerList />;
  // Sprungziele der Startseite: Liste gleich im passenden Filter
  if (param === 'ergaenzen' || param === 'gesperrt') return <FehlerList key={param} initialFilter={param} />;
  // key: jede Meldung und jede neue Erfassung bekommt einen frischen Editor (sonst blieben Entwurf-ID und „fertig“-Marke der letzten Erfassung hängen)
  if (param === 'neu') return <FehlerEditor key="neu" />;
  return <FehlerEditor key={param} id={param} />;
}
