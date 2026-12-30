// Lieferanten-8D einfordern (Paket 5.1b): Karte im Block „Außenwirkung“ des 8D und in der Fehlermeldung.
// Statuskette senkrecht (390 px einspaltig), Statuschip mit Text und Symbol, eine Hauptaktion, der Rest im „…“-Menü. Antworten erfasst die QS von Hand.
import { useEffect, useState } from 'react';
import { LuCheck, LuChevronDown, LuCircle, LuClock, LuEllipsis, LuPaperclip, LuTriangleAlert, LuX } from 'react-icons/lu';
import { useStore } from '../lib/store';
import { usePerm } from '../lib/perm';
import { Link } from '../lib/router';
import { cx, fmtDate, fmtDateTime, todayISO } from '../lib/util';
import { toast } from '../lib/toast';
import { Btn, Notice, TextField } from './ui';
import { ACTION_LABEL, CHAIN, EVENT_LABEL, STATUS_LABEL, actionsFor, daysLate, isOverdue, s8dKpi, type S8dAction, type S8dRequest } from '../lib/supplierRequestLogic';
import { acceptAnswer, addNote, cancelRequest, createRequest, eventsOf, loadS8d, receiveAnswer, requestRework, requestsOfDefect, setDue, storeAnswerFile, useS8d, type AnswerFile, type Res } from '../lib/supplierRequestStore';
import { getFile } from '../lib/fileStore';

const plus = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

function Chip({ r, today }: { r: S8dRequest; today: string }) {
  const late = isOverdue(r, today);
  const Icon = late ? LuTriangleAlert : r.status === 'akzeptiert' ? LuCheck : r.status === 'storniert' ? LuX : r.status === 'eingegangen' ? LuCheck : LuClock;
  const tone = late ? 'bg-red-100 text-red-900' : r.status === 'akzeptiert' ? 'bg-emerald-100 text-emerald-900' : r.status === 'storniert' ? 'bg-slate-200 text-slate-800' : r.status === 'eingegangen' ? 'bg-brand-50 text-brand-800' : 'bg-amber-100 text-amber-900';
  return <span data-testid="s8d-chip" className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold', tone)}><Icon aria-hidden />{late ? `${STATUS_LABEL[r.status]} · überfällig` : STATUS_LABEL[r.status]}</span>;
}

export function SupplierRequestCard({ defectId }: { defectId: string }) {
  const perm = usePerm();
  const d = useStore((s) => s.defects.find((x) => x.id === defectId));
  const sup = useStore((s) => (s.suppliers ?? []).find((x) => x.id === d?.supplierId));
  const { requests, events, loaded, error } = useS8d();
  const [mode, setMode] = useState<S8dAction | 'create' | null>(null);
  const [menu, setMenu] = useState(false);
  const [text, setText] = useState('');
  const [due, setDueV] = useState(plus(14));
  const [received, setReceived] = useState(todayISO());
  const [file, setFile] = useState<AnswerFile | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void loadS8d(); }, []);
  if (!d) return null;
  const today = todayISO();
  const mine = requestsOfDefect(requests, defectId);
  const cur = mine.find((r) => r.status !== 'storniert') ?? null;
  const past = mine.filter((r) => r.id !== cur?.id);
  const can = { edit: perm.editDefect, approve: perm.approve };
  const acts = cur ? actionsFor(cur, can) : { main: null, more: [] as S8dAction[] };
  const kpi = d.supplierId ? s8dKpi(requests, events, today, d.supplierId) : null;
  const close = () => { setMode(null); setMenu(false); setText(''); setFile(null); };
  const run = async (f: () => Promise<Res>, ok: string) => { setBusy(true); const res = await f().finally(() => setBusy(false)); if (!res.ok) { toast(res.msg, 'warn'); return; } toast(ok); close(); };
  const pick = async (f: File | undefined) => { if (!f) return; setBusy(true); const r = await storeAnswerFile(f); setBusy(false); if (!r.ok) { toast(r.msg, 'warn'); return; } setFile(r.file); };
  const open = (a: S8dAction) => { setMenu(false); setText(''); setMode(a); if (a === 'rework' || a === 'setDue') setDueV(plus(7)); };
  const submit = () => {
    if (!cur) return;
    if (mode === 'receive') void run(() => receiveAnswer(cur.id, text, received, file), 'Antwort erfasst.');
    else if (mode === 'accept') void run(() => acceptAnswer(cur.id, text), 'Antwort akzeptiert.');
    else if (mode === 'rework') void run(() => requestRework(cur.id, due, text), 'Nachbesserung verlangt.');
    else if (mode === 'setDue') void run(() => setDue(cur.id, due), 'Termin geändert.');
    else if (mode === 'note') void run(() => addNote(cur.id, text), 'Notiz gespeichert.');
    else if (mode === 'cancel') void run(() => cancelRequest(cur.id, text), 'Anforderung storniert.');
  };
  const MODE_TITLE: Partial<Record<S8dAction | 'create', string>> = { ...ACTION_LABEL, create: 'Lieferanten-8D anfordern' };

  return (
    <div className="space-y-3" data-testid="supplier-8d-card">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="sr-only">Lieferanten-8D</h3>
        {sup && <Link to={`/lieferanten/${sup.id}`} className="relative text-xs font-semibold text-brand-700 underline before:absolute before:-inset-x-2 before:-inset-y-4 before:content-[''] sm:before:-inset-y-1">{sup.name}</Link>}
        {cur && <Chip r={cur} today={today} />}
      </div>
      {error && (
        <div className="flex flex-wrap items-center gap-2">
          <Notice kind="err">{error}</Notice>
          <button type="button" onClick={() => void loadS8d(true)} data-testid="s8d-reload" className="inline-flex min-h-12 items-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800">Erneut laden</button>
        </div>
      )}
      {!loaded && <p className="text-xs text-slate-600">Wird geladen …</p>}
      {!d.supplierId && <p className="text-xs text-slate-700">Zum Einfordern zuerst den Verursacher (Lieferant) an der Fehlermeldung wählen.</p>}

      {!cur && d.supplierId && perm.editDefect && mode !== 'create' && (
        <Btn variant="soft" className="!min-h-12" disabled={busy} data-testid="s8d-create" onClick={() => { setMode('create'); setDueV(plus(14)); setText(''); }}>Lieferanten-8D anfordern</Btn>
      )}

      {cur && (
        <div className="space-y-3" data-testid="s8d-current">
          <ol className="space-y-1.5" aria-label="Statuskette">
            {CHAIN.map((st, i) => {
              const idx = CHAIN.indexOf(cur.status === 'storniert' ? 'angefordert' : cur.status);
              const reached = i <= idx || (cur.status === 'akzeptiert');
              const here = st === cur.status;
              return (
                <li key={st} className={cx('flex min-h-12 items-center gap-2 rounded-xl px-3 text-sm', here ? 'bg-brand-50 font-bold text-brand-900' : reached ? 'text-slate-800' : 'text-slate-500')}>
                  {reached ? <LuCheck aria-hidden className="shrink-0 text-emerald-700" /> : <LuCircle aria-hidden className="shrink-0" />}
                  <span>{STATUS_LABEL[st]}{st === 'nachbesserung' && cur.round > 1 ? ` (Runde ${cur.round})` : ''}</span>
                </li>
              );
            })}
          </ol>
          <p className="text-sm text-slate-800" data-testid="s8d-due">
            {cur.status === 'angefordert' || cur.status === 'nachbesserung'
              ? <>Antwort bis <b>{fmtDate(cur.responseDue)}</b>{isOverdue(cur, today) ? <span className="ml-2 font-bold text-red-700">{daysLate(cur, today)} {daysLate(cur, today) === 1 ? 'Tag' : 'Tage'} überfällig</span> : null}</>
              : cur.status === 'eingegangen' ? <>Antwort eingegangen{cur.receivedAt ? ` am ${fmtDate(cur.receivedAt)}` : ''} – bitte prüfen.</>
              : <>Akzeptiert am {cur.acceptedAt ? fmtDate(cur.acceptedAt) : ''} durch {cur.acceptedBy}{cur.selfReleased ? ' (Selbstfreigabe)' : ''}.</>}
          </p>

          {mode === null && acts.main && (
            <div className="flex flex-wrap items-center gap-2">
              <Btn className="!min-h-12" disabled={busy} data-testid={`s8d-main-${acts.main}`} onClick={() => open(acts.main!)}>{ACTION_LABEL[acts.main]}</Btn>
              {acts.more.length > 0 && (
                <div className="relative">
                  <button type="button" aria-haspopup="menu" aria-expanded={menu} aria-label="Weitere Aktionen" data-testid="s8d-more" onClick={() => setMenu(!menu)} className="flex min-h-12 min-w-12 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-800"><LuEllipsis /></button>
                  {menu && (
                    <ul role="menu" className="absolute left-0 z-20 mt-1 min-w-56 rounded-2xl border border-slate-200 bg-white p-1 shadow-lg">
                      {acts.more.map((a) => <li key={a} role="none"><button role="menuitem" type="button" data-testid={`s8d-menu-${a}`} onClick={() => open(a)} className="flex min-h-12 w-full items-center rounded-xl px-3 text-left text-sm font-semibold text-slate-900 hover:bg-slate-50">{ACTION_LABEL[a]}</button></li>)}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {mode && (
        <div className="space-y-3 rounded-2xl border border-brand-200 bg-brand-50/50 p-3" data-testid="s8d-form">
          <p className="text-sm font-bold text-slate-900">{MODE_TITLE[mode]}</p>
          {mode === 'create' && <>
            <TextField label="Antwort erwartet bis" type="date" value={due} onChange={setDueV} />
            <TextField label="Hinweis an die Akte (optional)" multiline rows={2} value={text} onChange={setText} placeholder="z. B. Bitte 8D mit Ursachenanalyse und Sofortmaßnahmen" />
          </>}
          {mode === 'receive' && <>
            <TextField label="Originaltext der Antwort (Pflicht, wenn keine Datei)" multiline rows={5} value={text} onChange={setText} hint="So einfügen, wie der Lieferant es geschickt hat – nicht umformulieren." />
            <TextField label="Eingegangen am" type="date" value={received} onChange={setReceived} max={todayISO()} />
            <div>
              <label className="flex min-h-12 cursor-pointer items-center gap-2 text-sm font-semibold text-brand-700 underline"><LuPaperclip aria-hidden />{file ? `Datei: ${file.name}` : 'Datei der Antwort anhängen (optional)'}
                <input type="file" className="hidden" data-testid="s8d-file" onChange={(e) => void pick(e.target.files?.[0])} /></label>
            </div>
          </>}
          {mode === 'accept' && <TextField label="Anmerkung (optional)" multiline rows={2} value={text} onChange={setText} />}
          {mode === 'rework' && <>
            <TextField label="Was ist nachzubessern? (mind. 10 Zeichen)" multiline rows={3} value={text} onChange={setText} />
            <TextField label="Neuer Antworttermin" type="date" value={due} onChange={setDueV} />
          </>}
          {mode === 'setDue' && <TextField label="Neuer Antworttermin" type="date" value={due} onChange={setDueV} />}
          {mode === 'note' && <TextField label="Interne Notiz" multiline rows={3} value={text} onChange={setText} />}
          {mode === 'cancel' && <TextField label="Begründung der Stornierung (mind. 15 Zeichen)" multiline rows={2} value={text} onChange={setText} />}
          <div className="flex flex-wrap gap-2">
            <Btn className="!min-h-12" disabled={busy} data-testid="s8d-submit" onClick={mode === 'create' ? () => void run(() => createRequest(defectId, due, text), 'Lieferanten-8D angefordert.') : submit}>{mode === 'create' ? 'Anfordern' : 'Speichern'}</Btn>
            <Btn variant="soft" className="!min-h-12" onClick={close}>Abbrechen</Btn>
          </div>
        </div>
      )}

      {cur && (
        <details className="rounded-2xl border border-slate-200 bg-white" data-testid="s8d-history">
          <summary className="flex min-h-12 cursor-pointer sm:min-h-10 items-center gap-2 px-3 text-sm font-semibold text-slate-900"><LuChevronDown aria-hidden />Verlauf ({eventsOf(events, cur.id).length})</summary>
          <ul className="divide-y divide-slate-100 px-3 pb-2">
            {eventsOf(events, cur.id).map((e) => (
              <li key={e.id} className="py-2 text-sm">
                <div className="flex flex-wrap items-center gap-2"><b>{EVENT_LABEL[e.kind]}</b><span className="text-xs text-slate-600">Runde {e.round} · {fmtDateTime(e.createdAt)} · {e.byName}{e.channel === 'lieferant_erfasst' ? ' · von Hand erfasst' : ''}</span></div>
                {e.body && <p className="mt-0.5 whitespace-pre-wrap text-slate-800">{e.body}</p>}
                {e.fileKey && <button type="button" className="tap mt-1 !min-h-12 gap-1 text-sm font-semibold text-brand-700 underline sm:!min-h-9" onClick={() => void openFile(e.fileKey)}><LuPaperclip aria-hidden />{e.fileName || 'Datei öffnen'}</button>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {past.length > 0 && <p className="text-xs text-slate-600">Frühere Anforderungen: {past.map((r) => `${STATUS_LABEL[r.status]}${r.cancelReason ? ` („${r.cancelReason}“)` : ''}`).join('; ')}</p>}

      {kpi && kpi.cases > 0 && (
        <p className="text-xs text-slate-700" data-testid="s8d-kpi">
          Dieser Lieferant, letzte 12 Monate: {kpi.cases} {kpi.cases === 1 ? 'Anforderung' : 'Anforderungen'}
          {kpi.enough ? <>{kpi.avgResponseDays !== null ? `, Ø Antwortzeit ${kpi.avgResponseDays} Tage` : ''}, bei {kpi.reworkCases} Nachbesserung{kpi.reworkCases === 1 ? '' : 'en'}{kpi.overdue ? `, ${kpi.overdue} überfällig` : ''}</> : ' (Kennzahlen ab 5 Fällen)'}. Zählwerte – ohne Einfluss auf die Lieferantennote.
        </p>
      )}
    </div>
  );
}

async function openFile(key: string) {
  const b = await getFile(key);
  if (!b) { toast('Die Datei wurde nicht gefunden.', 'warn'); return; }
  const url = URL.createObjectURL(b);
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
