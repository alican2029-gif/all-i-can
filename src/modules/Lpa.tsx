// LPA-Audits (AP B2): kurzes Audit am Arbeitsplatz – große Tasten für Tablet und Handy. Grundlage ist die freigegebene Checkliste.
import { useEffect, useState } from 'react';
import { LuCamera, LuCheck, LuFootprints, LuListChecks, LuMinus, LuPlay, LuX } from 'react-icons/lu';
import { AiPanel } from '../components/AiPanel';
import { PersonField } from '../components/PersonField';
import { ToolFrame } from '../components/ToolFrame';
import { Btn, Card, Empty, Notice, SelectField, TextField } from '../components/ui';
import { LAYERS, LAYER_LABEL } from '../lib/checklistLogic';
import { getFile } from '../lib/fileStore';
import { finishBlockers, fulfilment, limitText, LPA_MAX, LPA_RESULT_LABEL, LPA_STATUS_LABEL, runItems } from '../lib/lpaLogic';
import { actL, answersOf, canRunLpa, isOwnRun, itemsOfRun, lpaVersionsOf, runsOf, saveLpaPhoto, templatesOf, type Res } from '../lib/lpaStore';
import { allMeasures } from '../lib/measureSource';
import { Link, go } from '../lib/router';
import { useStore } from '../lib/store';
import { toast } from '../lib/toast';
import { cx, fmtDate, fmtDateTime } from '../lib/util';
import type { ChecklistItem, LpaAnswer, LpaLayer, LpaResult, LpaRun, Status } from '../types';
import { PictoIcon } from './Anleitung';
import { LpaPlanPage } from './LpaPlan';
import { LpaTabs } from './LpaTabs';

const STEPS: [string, string, string] = [
  'Kurzes Audit direkt am Arbeitsplatz (Layered Process Audit): wird nach Standard gearbeitet?',
  'Checkliste, Layer und Arbeitsplatz wählen. Je Frage i. O., n. i. O. oder entfällt antippen; bei Abweichung kurz notieren.',
  'Mit dem Abschluss wird das Audit unveränderlich und mit Prüfsumme versiegelt. Maßnahmen erscheinen im Maßnahmen-Cockpit.',
];
const AMPEL: Record<LpaRun['status'], Status> = { offen: 'in_arbeit', abgeschlossen: 'freigegeben', abgebrochen: 'offen' };
const say = (r: Res) => { if (r.msg) toast(r.msg, r.ok ? 'ok' : 'warn'); return r; };

export function LpaPage({ param }: { param?: string }) {
  const run = useStore((s) => (param ? runsOf(s).find((x) => x.id === param) : undefined));
  if (param === 'plan') return <LpaPlanPage />;
  if (param && !run) return <Empty>LPA-Durchgang nicht gefunden. <Link to="/lpa" className="underline">Zur Übersicht</Link></Empty>;
  return run ? <Run r={run} /> : <Overview />;
}

function Overview() {
  const templates = useStore((s) => templatesOf(s));
  const versions = useStore((s) => lpaVersionsOf(s));
  const runs = useStore((s) => runsOf(s));
  const workplaces = useStore((s) => s.workplaces) ?? [];
  const [checklist, setChecklist] = useState('');
  const [layer, setLayer] = useState<LpaLayer>(1);
  const [place, setPlace] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const t = templates.find((x) => x.checklistId === checklist) ?? (templates.length === 1 ? templates[0] : undefined);
  const v = t && versions.find((x) => x.id === t.versionId);
  const layers = v ? LAYERS.filter((l) => runItems(v.items, l).length) : [];
  const useLayer = layers.includes(layer) ? layer : layers[0];
  const workplace = place ?? t?.workplaceId ?? '';
  const placeName = (id: string | null) => workplaces.find((w) => w.id === id)?.name ?? '';
  const start = async () => {
    if (!t || !useLayer) return;
    setBusy(true);
    const r = say(await actL.start(t.checklistId, workplace || null, useLayer));
    setBusy(false);
    if (r.ok && r.id) go(`/lpa/${r.id}`);
  };
  const open = runs.filter((r) => r.status === 'offen');
  const done = runs.filter((r) => r.status !== 'offen');
  const row = (r: LpaRun) => {
    const f = fulfilment(r);
    return (
      <li key={r.id}>
        <Link to={`/lpa/${r.id}`} className="flex min-h-[56px] flex-wrap items-center justify-between gap-2 px-1 py-2 hover:bg-slate-50">
          <span className="min-w-0"><b className="mr-2 text-slate-500">{r.nr}</b><span className="font-semibold text-slate-900">{r.title}</span>
            <span className="block text-xs text-slate-500">Layer {r.layer}{placeName(r.workplaceId) ? ` · ${placeName(r.workplaceId)}` : ''} · {r.byName} · {fmtDateTime(r.startedAt)}</span></span>
          {r.status === 'abgeschlossen'
            ? <span className={cx('rounded-full px-3 py-1 text-xs font-bold', r.nokCount ? 'bg-red-100 text-red-800' : 'bg-emerald-100 text-emerald-800')}>{f === null ? 'ohne Bewertung' : `${f} %`}{r.nokCount ? ` · ${r.nokCount} n. i. O.` : ''}</span>
            : <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700">{LPA_STATUS_LABEL[r.status]}</span>}
        </Link>
      </li>
    );
  };
  return (
    <ToolFrame title="LPA-Audits" icon={<LuFootprints />} steps={STEPS} subtitle="Layered Process Audit am Arbeitsplatz">
      <LpaTabs active="audits" />
      {canRunLpa() && (
        <Card title="Neues Audit" icon={<LuPlay />}>
          {!templates.length ? <Empty>Noch keine freigegebene LPA-Checkliste. Zuerst unter „Checklisten“ anlegen und freigeben.</Empty> : (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <SelectField label="Checkliste" required value={t?.checklistId ?? ''} onChange={(x) => { setChecklist(x); setPlace(null); }}
                  options={templates.map((x) => ({ value: x.checklistId, label: `${x.nr} · ${versions.find((y) => y.id === x.versionId)?.title ?? ''}` }))} />
                <SelectField label="Arbeitsplatz (optional)" value={workplace} onChange={setPlace}
                  options={workplaces.filter((w) => w.active).map((w) => ({ value: w.id, label: `${w.team} · ${w.name}` }))} />
              </div>
              {!!layers.length && (
                <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Layer">
                  {layers.map((l) => (
                    <button key={l} type="button" role="radio" aria-checked={useLayer === l} onClick={() => setLayer(l)}
                      className={cx('min-h-[56px] rounded-xl border px-3 text-left text-sm font-semibold', useLayer === l ? 'border-transparent bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-800')}>
                      {LAYER_LABEL[l]}<span className="block text-xs font-normal opacity-90">{v && runItems(v.items, l).length === 1 ? '1 Frage' : `${v ? runItems(v.items, l).length : 0} Fragen`}{v?.estMinutes ? ` · ca. ${v.estMinutes} min` : ''}</span>
                    </button>
                  ))}
                </div>
              )}
              <Btn icon={<LuPlay />} disabled={busy || !t || !useLayer} onClick={start} className="min-h-[52px] w-full justify-center text-base" data-testid="lpa-start">Audit starten</Btn>
            </div>
          )}
        </Card>
      )}
      {!!open.length && <Card title={`Angefangen (${open.length})`} icon={<LuListChecks />}><ul className="divide-y divide-slate-100">{open.map(row)}</ul></Card>}
      <Card title={`Durchgeführt (${done.length})`} icon={<LuListChecks />}>
        {!done.length ? <Empty>Noch kein Audit abgeschlossen.</Empty> : <ul className="divide-y divide-slate-100" data-testid="lpa-list">{done.map(row)}</ul>}
      </Card>
    </ToolFrame>
  );
}

function Run({ r }: { r: LpaRun }) {
  const versions = useStore((s) => lpaVersionsOf(s));
  const answers = useStore((s) => answersOf(s)).filter((a) => a.runId === r.id);
  const workplaces = useStore((s) => s.workplaces) ?? [];
  const items = itemsOfRun(r, versions);
  const version = versions.find((v) => v.id === r.versionId);
  const edit = r.status === 'offen' && canRunLpa() && isOwnRun(r);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const blockers = finishBlockers(items, answers);
  const place = workplaces.find((w) => w.id === r.workplaceId)?.name ?? '';
  const by = new Map(answers.map((a) => [a.itemId, a]));
  const findings = items.filter((i) => by.get(i.id)?.result === 'nok' && !by.get(i.id)?.measureId);
  const run = async (f: () => Promise<Res>) => { setBusy(true); const res = say(await f()); setBusy(false); return res; };
  const f = fulfilment(r);
  return (
    <ToolFrame title={`${r.nr} · ${r.title}`} icon={<LuFootprints />} steps={STEPS} back={{ to: '/lpa', label: 'Alle LPA-Audits' }}
      subtitle={`${LAYER_LABEL[r.layer]}${place ? ` · ${place}` : ''} · ${r.byName} · Version ${version?.version ?? '–'}`}
      status={AMPEL[r.status]} statusLabel={LPA_STATUS_LABEL[r.status]} onExport={() => window.print()} audit={{ type: 'lpa', id: r.id }}
      ai={<AiPanel buttons={[{ action: 'lpa_actions', label: 'Maßnahmen vorschlagen' }]}
        context={{ lpa: { title: r.title, findings: findings.map((i) => ({ itemId: i.id, question: i.text, note: by.get(i.id)?.note ?? '' })) } }}
        entity={{ type: 'lpa', id: r.id, ref: r.nr }} disabled={!findings.length || r.status === 'abgebrochen'} disabledReason="Vorschläge gibt es zu Abweichungen ohne Maßnahme."
        onApply={(s) => { const id = String(s.extra?.itemId ?? findings[0]?.id ?? ''); if (!id) return false; setDrafts((d) => ({ ...d, [id]: s.text.slice(0, LPA_MAX.title) })); return true; }} />}>
      {r.status === 'abgeschlossen' && (
        <Notice kind={r.nokCount ? 'warn' : 'ok'}>
          Ergebnis: <b>{f === null ? 'ohne Bewertung' : `${f} %`}</b> · {r.okCount} i. O. · {r.nokCount} n. i. O. · {r.naCount} entfällt · abgeschlossen {fmtDateTime(r.finishedAt!)}
          {r.hash && <span className="block break-all text-xs">Prüfsumme: {r.hash}</span>}
        </Notice>
      )}
      {r.status === 'abgebrochen' && <Notice kind="warn">Abgebrochen: {r.cancelReason}</Notice>}
      {r.status === 'offen' && !edit && <Notice>Diesen Durchgang führt {r.byName}. Ansicht ohne Bearbeitung.</Notice>}
      <div className="text-sm font-semibold text-slate-700" role="status">{answers.length} von {items.length} beantwortet</div>
      {!items.length && <Empty>Die Prüfpunkte werden geladen …</Empty>}
      <ol className="space-y-3" data-testid="lpa-items">
        {items.map((i, n) => <Item key={i.id} r={r} i={i} n={n} a={by.get(i.id)} edit={edit} draft={drafts[i.id]} />)}
      </ol>
      {edit && (
        <Card title="Abschluss">
          {!!blockers.length && <ul className="mb-2 list-disc pl-5 text-sm text-slate-600">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>}
          <Btn variant="success" icon={<LuCheck />} disabled={busy || !!blockers.length} onClick={() => run(() => actL.finish(r.id))} className="min-h-[52px] w-full justify-center text-base" data-testid="lpa-finish">Audit abschließen</Btn>
          <div className="no-print mt-4 flex flex-wrap items-end gap-2">
            <div className="min-w-[220px] flex-1"><TextField label="Abbrechen – Begründung" value={reason} onChange={setReason} name="lpa-cancel" /></div>
            <Btn variant="secondary" disabled={busy || reason.trim().length < 3} onClick={() => run(() => actL.cancel(r.id, reason))}>Abbrechen</Btn>
          </div>
        </Card>
      )}
    </ToolFrame>
  );
}

const CHOICE: { r: LpaResult; icon: typeof LuCheck; on: string }[] = [
  { r: 'ok', icon: LuCheck, on: 'bg-emerald-700 text-white border-transparent' },
  { r: 'nok', icon: LuX, on: 'bg-red-700 text-white border-transparent' },
  { r: 'na', icon: LuMinus, on: 'bg-slate-600 text-white border-transparent' },
];

function Item({ r, i, n, a, edit, draft }: { r: LpaRun; i: ChecklistItem; n: number; a?: LpaAnswer; edit: boolean; draft?: string }) {
  const [value, setValue] = useState(a?.value ?? '');
  const [note, setNote] = useState(a?.note ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setValue(a?.value ?? ''); setNote(a?.note ?? ''); }, [a?.value, a?.note]);
  const save = async (p: Partial<Pick<LpaAnswer, 'result' | 'photoKey' | 'fixedNow'>>) => {
    setBusy(true);
    say(await actL.answer(r.id, i, { result: p.result ?? a?.result ?? 'ok', value, note, photoKey: p.photoKey !== undefined ? p.photoKey : a?.photoKey ?? null, fixedNow: p.fixedNow ?? a?.fixedNow ?? false }));
    setBusy(false);
  };
  const photo = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast('Bitte ein Foto (JPG, PNG) wählen.', 'warn'); return; }
    setBusy(true);
    try {
      await save({ photoKey: await saveLpaPhoto(file) });
    } catch { toast('Das Foto konnte nicht gespeichert werden.', 'warn'); }
    setBusy(false);
  };
  return (
    <li className={cx('rounded-xl border bg-white p-3', a?.result === 'nok' ? 'border-red-300' : a ? 'border-emerald-300' : 'border-slate-200')} data-item={i.id}>
      <div className="flex gap-3">
        {i.picto && <PictoIcon p={i.picto} size={48} />}
        <div className="min-w-0 flex-1">
          <div className="text-base font-semibold text-slate-900">{n + 1}. {i.text}{i.critical && <span className="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-xs font-bold text-red-800">kritisch</span>}</div>
          {i.hint && <div className="text-sm text-slate-600">{i.hint}</div>}
          {i.type === 'zahl' && limitText(i) && <div className="text-sm font-semibold text-slate-700">Soll: {limitText(i)}</div>}
        </div>
      </div>
      {edit && i.type !== 'ok_nok' && (
        <input className="mt-2 min-h-[48px] w-full rounded-lg border border-slate-300 px-3 text-lg" inputMode={i.type === 'zahl' ? 'decimal' : 'text'} maxLength={LPA_MAX.value}
          aria-label={i.type === 'zahl' ? `Messwert zu Frage ${n + 1}` : `Text zu Frage ${n + 1}`} placeholder={i.type === 'zahl' ? `Messwert ${i.unit}` : 'Antwort'} value={value} onChange={(e) => setValue(e.target.value)} />
      )}
      {!edit && a?.value && <div className="mt-1 text-sm">Wert: <b>{a.value} {i.unit}</b></div>}
      {edit ? (
        <div className="mt-2 grid grid-cols-3 gap-2">
          {CHOICE.map((c) => (
            <button key={c.r} type="button" disabled={busy} aria-pressed={a?.result === c.r} onClick={() => save({ result: c.r })}
              className={cx('flex min-h-[56px] items-center justify-center gap-1.5 rounded-xl border text-sm font-bold', a?.result === c.r ? c.on : 'border-slate-300 bg-white text-slate-800')} data-result={c.r}>
              <c.icon aria-hidden /> {LPA_RESULT_LABEL[c.r]}
            </button>
          ))}
        </div>
      ) : <div className={cx('mt-2 text-sm font-bold', a?.result === 'nok' ? 'text-red-800' : 'text-slate-700')}>{a ? LPA_RESULT_LABEL[a.result] : 'nicht beantwortet'}{a?.fixedNow ? ' · sofort behoben' : ''}</div>}
      {a?.photoKey && <Photo k={a.photoKey} />}
      {a?.result === 'nok' && (
        <div className="mt-3 space-y-2 rounded-lg bg-red-50 p-3">
          {edit ? (
            <>
              <TextField label={`Notiz zu Frage ${n + 1}`} required multiline rows={2} value={note} onChange={setNote} />
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <Btn small disabled={busy || note.trim() === a.note} onClick={() => save({})}>Notiz speichern</Btn>
                <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3"><LuCamera /> {a.photoKey ? 'Foto ersetzen' : `Foto${i.photoOnNok ? ' (Pflicht)' : ''}`}
                  <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => photo(e.target.files?.[0])} /></label>
                <label className="flex min-h-[44px] items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={a.fixedNow} onChange={(e) => save({ fixedNow: e.target.checked })} /> sofort behoben</label>
              </div>
            </>
          ) : a.note && <div className="text-sm">{a.note}</div>}
          <MeasureBox r={r} a={a} n={n} draft={draft} />
        </div>
      )}
    </li>
  );
}

function MeasureBox({ r, a, n, draft }: { r: LpaRun; a: LpaAnswer; n: number; draft?: string }) {
  const m = useStore((s) => allMeasures(s).find((x) => x.id === a.measureId));
  const [title, setTitle] = useState('');
  const [owner, setOwner] = useState('');
  const [due, setDue] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (draft) { setTitle(draft); setShow(true); } }, [draft]);
  if (a.measureId) return (
    <div className="text-sm"><Link to="/capa" className="font-semibold text-brand-700 underline">Maßnahme angelegt</Link>{m ? `: ${m.title}${m.owner ? ` · ${m.owner}` : ''}${m.due ? ` · bis ${fmtDate(m.due)}` : ''}${m.done ? ' · erledigt' : ''}` : ''}</div>
  );
  if (r.status === 'abgebrochen' || !canRunLpa()) return null;
  if (!show) return <Btn small variant="soft" onClick={() => setShow(true)} data-testid="lpa-measure-open">Maßnahme anlegen</Btn>;
  const save = async () => { setBusy(true); say(await actL.measure(r.id, a.itemId, title, owner, due)); setBusy(false); };
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <div className="sm:col-span-2"><TextField label={`Maßnahme zu Frage ${n + 1}`} required value={title} onChange={setTitle} /></div>
      <PersonField label="Verantwortlich" value={owner} onChange={setOwner} />
      <TextField label="Frist" type="date" value={due} onChange={setDue} />
      <div className="sm:col-span-2"><Btn small disabled={busy || title.trim().length < 3} onClick={save} data-testid="lpa-measure-save">Maßnahme speichern</Btn></div>
    </div>
  );
}

function Photo({ k }: { k: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let u: string | null = null; let live = true;
    void getFile(k).then((b) => { if (b && live) { u = URL.createObjectURL(b); setUrl(u); } }).catch(() => undefined);
    return () => { live = false; if (u) URL.revokeObjectURL(u); };
  }, [k]);
  return url ? <img src={url} alt="Foto zur Abweichung" className="mt-2 max-h-48 rounded-lg" /> : null;
}
