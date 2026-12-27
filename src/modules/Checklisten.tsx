// Checklisten-Editor (AP B1): Liste und Editor. Entwurf ab „Bearbeiten“, Freigabe (unveränderliche Version) ab „Bearbeiten & Freigeben“.
import { useState } from 'react';
import { LuArrowDown, LuArrowUp, LuCircleCheck, LuFileUp, LuPlus, LuSquareCheckBig, LuTrash2 } from 'react-icons/lu';
import { AiPanel } from '../components/AiPanel';
import { ToolFrame } from '../components/ToolFrame';
import { Btn, Card, Empty, Notice, SelectField, TextField } from '../components/ui';
import { CL_KIND_LABEL, CL_MAX, CL_STATE_LABEL, CL_TYPE_LABEL, LAYERS, LAYER_LABEL, newItem, releaseBlockers, stateOf, versionContent, type ChecklistState } from '../lib/checklistLogic';
import { actC, canEditChecklists, canReleaseChecklists, checklistsOf, versionsOf, type Res } from '../lib/checklistStore';
import { GUIDE_PICTOS, PICTO_KEYS } from '../lib/guideLogic';
import { Link, go } from '../lib/router';
import { useStore } from '../lib/store';
import { toast } from '../lib/toast';
import { fmtDateTime, uuid } from '../lib/util';
import type { Checklist, ChecklistItem, ChecklistKind, ChecklistVersion, GuidePicto, Status } from '../types';
import { PictoIcon } from './Anleitung';
import { DocImportPage } from './DocImport';

const AMPEL: Record<ChecklistState, Status> = { entwurf: 'in_arbeit', geaendert: 'in_pruefung', freigegeben: 'freigegeben', deaktiviert: 'offen' };
const STEPS: [string, string, string] = [
  'Eigene Checklisten für Layered Process Audits (LPA) und andere Kontrollen anlegen und anpassen.',
  'Titel, Fragen und je Frage Antwortart; bei LPA auch die Layer 1–4. Speichern, dann freigeben.',
  'Jede Freigabe erzeugt eine unveränderliche Version mit Prüfsumme. Durchgeführt wird immer die freigegebene Version.',
];
const say = (r: Res) => { if (r.msg) toast(r.msg, r.ok ? 'ok' : 'warn'); return r; };
const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-50';

export function ChecklistenPage({ param }: { param?: string }) {
  const list = useStore((s) => s.checklists);
  const c = param ? (list ?? []).find((x) => x.id === param) : undefined;
  if (param === 'import') return <DocImportPage preset="checkliste" />;
  if (param && !c) return <Empty>Checkliste nicht gefunden. <Link to="/checklisten" className="underline">Zur Übersicht</Link></Empty>;
  return c ? <Editor c={c} /> : <Overview />;
}

function Overview() {
  const all = useStore((s) => checklistsOf(s));
  const versions = useStore((s) => versionsOf(s));
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<ChecklistKind>('lpa');
  const [showOff, setShowOff] = useState(false);
  const [busy, setBusy] = useState(false);
  const rows = all.filter((c) => showOff || c.active);
  const create = async () => {
    setBusy(true);
    const r = say(await actC.create(kind, title));
    setBusy(false);
    if (r.ok && r.id) go(`/checklisten/${r.id}`);
  };
  return (
    <ToolFrame title="Checklisten" icon={<LuSquareCheckBig />} steps={STEPS} subtitle="LPA- und allgemeine Checklisten"
      headerExtra={canEditChecklists() ? <Btn variant="soft" icon={<LuFileUp />} onClick={() => go('/checklisten/import')} data-testid="cl-import">Aus Datei importieren</Btn> : undefined}>
      {canEditChecklists() && (
        <Card title="Neue Checkliste" icon={<LuPlus />}>
          <div className="grid items-end gap-3 sm:grid-cols-[1fr_240px_auto]">
            <TextField label="Titel" value={title} onChange={setTitle} placeholder="z. B. LPA Montage Linie 2" name="cl-title" />
            <SelectField label="Art" value={kind} onChange={(v) => v && setKind(v as ChecklistKind)} options={[{ value: 'lpa', label: CL_KIND_LABEL.lpa }, { value: 'allgemein', label: CL_KIND_LABEL.allgemein }]} />
            <Btn icon={<LuPlus />} disabled={busy || title.trim().length < 3} onClick={create}>Anlegen</Btn>
          </div>
        </Card>
      )}
      <Card title={`Checklisten (${rows.length})`} icon={<LuSquareCheckBig />}
        right={<label className="flex items-center gap-1.5 text-xs text-slate-600"><input type="checkbox" checked={showOff} onChange={(e) => setShowOff(e.target.checked)} /> auch deaktivierte</label>}>
        {!rows.length ? <Empty>Noch keine Checkliste angelegt.</Empty> : (
          <ul className="divide-y divide-slate-100" data-testid="cl-list">
            {rows.map((c) => {
              const st = stateOf(c, versions);
              return (
                <li key={c.id}>
                  <Link to={`/checklisten/${c.id}`} className="flex flex-wrap items-center justify-between gap-2 px-1 py-3 hover:bg-slate-50">
                    <span className="min-w-0"><b className="mr-2 text-slate-500">{c.nr}</b><span className="font-semibold text-slate-900">{c.title}</span>
                      <span className="block text-xs text-slate-500">{CL_KIND_LABEL[c.kind]} · {c.draft.length} Punkte{c.currentVersion ? ` · gültig: Version ${c.currentVersion}` : ''}</span></span>
                    <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700">{CL_STATE_LABEL[st]}</span>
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

function Editor({ c }: { c: Checklist }) {
  const versions = useStore((s) => versionsOf(s)).filter((v) => v.checklistId === c.id).sort((a, b) => b.version - a.version);
  const processes = useStore((s) => s.mapProcesses);
  const workplaces = useStore((s) => s.workplaces);
  const [d, setD] = useState<Checklist>(c);
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const edit = canEditChecklists() && c.active;
  const approve = canReleaseChecklists();
  const dirty = versionContent(d, d.draft) !== versionContent(c, c.draft) || d.processId !== c.processId || d.workplaceId !== c.workplaceId;
  const state = stateOf(c, versions);
  const blockers = releaseBlockers(c, versions, note);
  const patch = (p: Partial<Checklist>) => setD((x) => ({ ...x, ...p }));
  const setItem = (id: string, p: Partial<ChecklistItem>) => setD((x) => ({ ...x, draft: x.draft.map((i) => (i.id === id ? { ...i, ...p } : i)) }));
  const move = (n: number, by: number) => setD((x) => {
    const l = [...x.draft]; const [i] = l.splice(n, 1); l.splice(n + by, 0, i); return { ...x, draft: l };
  });
  const add = (text = '') => {
    if (d.draft.length >= CL_MAX.items) return false;
    setD((x) => ({ ...x, draft: [...x.draft, { ...newItem(uuid().slice(0, 8), x.kind), text }] }));
    return true;
  };
  const run = async (f: () => Promise<Res>) => { setBusy(true); const r = say(await f()); setBusy(false); return r; };
  const save = async () => { const r = await run(() => actC.save(c.id, d)); if (r.ok) { const s = checklistsOf().find((x) => x.id === c.id); if (s) setD(s); } };
  const release = async () => { const r = await run(() => actC.release(c.id, note)); if (r.ok) setNote(''); };

  return (
    <ToolFrame title={`${c.nr} · ${c.title}`} icon={<LuSquareCheckBig />} steps={STEPS} subtitle={CL_KIND_LABEL[c.kind]} back={{ to: '/checklisten', label: 'Alle Checklisten' }}
      status={AMPEL[state]} statusLabel={CL_STATE_LABEL[state]} onExport={() => window.print()} audit={{ type: 'checklist', id: c.id }}
      ai={<AiPanel buttons={[{ action: 'checklist_items', label: 'Prüfpunkte vorschlagen' }]} context={{ checklist: { title: d.title, kind: d.kind, description: d.description, items: d.draft.map((i) => i.text) } }}
        entity={{ type: 'checklist', id: c.id, ref: c.nr }} onApply={(s) => add(s.text)} disabled={!edit} disabledReason="Vorschläge nur mit Schreibrecht an einer aktiven Checkliste." />}>
      {!c.active && <Notice kind="warn">Diese Checkliste ist deaktiviert. Freigegebene Versionen bleiben erhalten.</Notice>}
      <Card title="Kopfdaten">
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Titel" required value={d.title} onChange={(v) => patch({ title: v })} disabled={!edit} />
          <TextField label="Geschätzte Dauer (Minuten)" type="number" min="1" max={String(CL_MAX.minutes)} value={d.estMinutes === null ? '' : String(d.estMinutes)}
            onChange={(v) => patch({ estMinutes: v === '' ? null : Math.round(Number(v)) })} disabled={!edit} />
          <SelectField label="Prozess (optional)" value={d.processId ?? ''} disabled={!edit} onChange={(v) => patch({ processId: v || null })}
            options={(processes ?? []).filter((p) => p.active || p.id === d.processId).map((p) => ({ value: p.id, label: p.name }))} />
          <SelectField label="Arbeitsplatz (optional)" value={d.workplaceId ?? ''} disabled={!edit} onChange={(v) => patch({ workplaceId: v || null })}
            options={(workplaces ?? []).filter((w) => w.active || w.id === d.workplaceId).map((w) => ({ value: w.id, label: `${w.team} · ${w.name}` }))} />
          <div className="sm:col-span-2"><TextField label="Beschreibung / Zweck" multiline rows={2} value={d.description} onChange={(v) => patch({ description: v })} disabled={!edit} /></div>
        </div>
      </Card>

      <Card title={`Prüfpunkte (${d.draft.length})`} icon={<LuSquareCheckBig />}>
        {!d.draft.length && <Empty>Noch keine Prüfpunkte.</Empty>}
        <ol className="space-y-3" data-testid="cl-items">
          {d.draft.map((i, n) => <Item key={i.id} i={i} n={n} last={n === d.draft.length - 1} lpa={d.kind === 'lpa'} edit={edit} set={(p) => setItem(i.id, p)} move={(by) => move(n, by)}
            remove={() => patch({ draft: d.draft.filter((x) => x.id !== i.id) })} />)}
        </ol>
        {edit && (
          <div className="no-print mt-3 flex flex-wrap items-center gap-3">
            <Btn variant="soft" icon={<LuPlus />} onClick={() => add()}>Prüfpunkt hinzufügen</Btn>
            <Btn disabled={busy || !dirty} onClick={save}>Entwurf speichern</Btn>
            {dirty && <span className="text-xs font-semibold text-amber-800" role="status">Nicht gespeicherte Änderungen</span>}
          </div>
        )}
      </Card>

      {c.active && approve && (
        <Card title="Freigabe" icon={<LuCircleCheck />}>
          {c.currentVersion > 0 && <TextField label="Was hat sich geändert?" required value={note} onChange={setNote} />}
          {(dirty || blockers.length > 0) && <ul className="my-2 list-disc pl-5 text-sm text-slate-600">{dirty && <li>Zuerst den Entwurf speichern.</li>}{blockers.map((b) => <li key={b}>{b}</li>)}</ul>}
          <Btn className="mt-2" icon={<LuCircleCheck />} disabled={busy || dirty || blockers.length > 0} onClick={release}>Version {c.currentVersion + 1} freigeben</Btn>
        </Card>
      )}

      <Card title={`Freigegebene Versionen (${versions.length})`}>
        {!versions.length ? <Empty>Noch nicht freigegeben.</Empty> : <ul className="space-y-2" data-testid="cl-versions">{versions.map((v) => <Version key={v.id} v={v} current={v.id === c.currentVersionId} />)}</ul>}
      </Card>

      {approve && (
        <div className="no-print">
          <Card title={c.active ? 'Checkliste deaktivieren' : 'Checkliste wieder aktivieren'}>
            <div className="flex flex-wrap items-end gap-3">
              {c.active && <div className="min-w-[240px] flex-1"><TextField label="Begründung" value={reason} onChange={setReason} /></div>}
              <Btn variant="secondary" disabled={busy || (c.active && reason.trim().length < 3)} onClick={() => run(() => actC.setActive(c.id, !c.active, reason))}>{c.active ? 'Deaktivieren' : 'Aktivieren'}</Btn>
            </div>
          </Card>
        </div>
      )}
    </ToolFrame>
  );
}

function Item({ i, n, last, lpa, edit, set, move, remove }: { i: ChecklistItem; n: number; last: boolean; lpa: boolean; edit: boolean; set: (p: Partial<ChecklistItem>) => void; move: (by: number) => void; remove: () => void }) {
  const num = (v: string) => (v.trim() === '' || Number.isNaN(Number(v.replace(',', '.'))) ? null : Number(v.replace(',', '.')));
  const icon = 'rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-30';
  return (
    <li className="avoid-break rounded-xl border border-slate-200 p-3">
      <div className="flex items-start gap-2">
        <span className="mt-2 w-6 shrink-0 text-right text-sm font-bold text-slate-500">{n + 1}</span>
        <textarea className={field} rows={2} value={i.text} disabled={!edit} maxLength={CL_MAX.text} aria-label={`Frage ${n + 1}`} placeholder="Prüffrage, mit Ja/Nein beantwortbar" onChange={(e) => set({ text: e.target.value })} />
        {edit && (
          <div className="no-print flex shrink-0 gap-1">
            <button type="button" className={icon} disabled={n === 0} onClick={() => move(-1)} aria-label={`Frage ${n + 1} nach oben`}><LuArrowUp /></button>
            <button type="button" className={icon} disabled={last} onClick={() => move(1)} aria-label={`Frage ${n + 1} nach unten`}><LuArrowDown /></button>
            <button type="button" className={icon} onClick={remove} aria-label={`Frage ${n + 1} entfernen`}><LuTrash2 /></button>
          </div>
        )}
      </div>
      <div className="mt-2 space-y-2 pl-8">
        <input className={field} value={i.hint} disabled={!edit} maxLength={CL_MAX.hint} aria-label={`Hinweis ${n + 1}`} placeholder="Hinweis: woran erkennt man es? (optional)" onChange={(e) => set({ hint: e.target.value })} />
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <select className={field + ' !w-auto'} value={i.type} disabled={!edit} aria-label={`Antwortart ${n + 1}`} onChange={(e) => set({ type: e.target.value as ChecklistItem['type'], unit: '', min: null, max: null })}>
            {Object.entries(CL_TYPE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          {i.type === 'zahl' && (
            <>
              <input className={field + ' !w-24'} type="number" step="any" defaultValue={i.min ?? ''} disabled={!edit} aria-label={`Untergrenze ${n + 1}`} placeholder="min" onChange={(e) => set({ min: num(e.target.value) })} />
              <input className={field + ' !w-24'} type="number" step="any" defaultValue={i.max ?? ''} disabled={!edit} aria-label={`Obergrenze ${n + 1}`} placeholder="max" onChange={(e) => set({ max: num(e.target.value) })} />
              <input className={field + ' !w-24'} value={i.unit} maxLength={CL_MAX.unit} disabled={!edit} aria-label={`Einheit ${n + 1}`} placeholder="Einheit" onChange={(e) => set({ unit: e.target.value })} />
            </>
          )}
          <select className={field + ' !w-auto'} value={i.picto} disabled={!edit} aria-label={`Piktogramm ${n + 1}`} onChange={(e) => set({ picto: e.target.value as GuidePicto | '' })}>
            <option value="">ohne Piktogramm</option>
            {PICTO_KEYS.map((k) => <option key={k} value={k}>{GUIDE_PICTOS[k].label}</option>)}
          </select>
          {i.picto && <PictoIcon p={i.picto} size={28} />}
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={i.critical} disabled={!edit} onChange={(e) => set({ critical: e.target.checked })} /> kritisch</label>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={i.photoOnNok} disabled={!edit} onChange={(e) => set({ photoOnNok: e.target.checked })} /> Foto bei Abweichung</label>
        </div>
        {lpa && (
          <fieldset className="flex flex-wrap gap-2 text-sm"><legend className="sr-only">Layer für Frage {n + 1}</legend>
            {LAYERS.map((l) => (
              <label key={l} title={LAYER_LABEL[l]} className={'flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 ' + (i.layers.includes(l) ? 'border-brand-700 bg-brand-50 font-semibold text-brand-800' : 'border-slate-200 text-slate-600')}>
                <input type="checkbox" checked={i.layers.includes(l)} disabled={!edit} onChange={(e) => set({ layers: e.target.checked ? [...i.layers, l].sort() : i.layers.filter((x) => x !== l) })} /> Layer {l}
              </label>
            ))}
          </fieldset>
        )}
      </div>
    </li>
  );
}

function Version({ v, current }: { v: ChecklistVersion; current: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="rounded-lg border border-slate-200 p-3 text-sm">
      <button type="button" className="flex w-full flex-wrap items-center justify-between gap-2 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span><b>Version {v.version}</b>{current && <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">gültig</span>} · {v.items.length} Punkte</span>
        <span className="text-xs text-slate-500">{fmtDateTime(v.releasedAt)} · {v.releasedBy}</span>
      </button>
      {v.note && <p className="mt-1 text-slate-700">{v.note}</p>}
      {open && (
        <>
          <ol className="mt-2 list-decimal space-y-1 pl-5">{v.items.map((i) => <li key={i.id}>{i.text}{v.kind === 'lpa' && <span className="text-xs text-slate-500"> · Layer {i.layers.join(', ')}</span>}{i.critical && <span className="text-xs font-bold text-red-700"> · kritisch</span>}</li>)}</ol>
          <p className="mt-2 break-all font-mono text-[10px] text-slate-500">SHA-256 {v.hash}</p>
        </>
      )}
    </li>
  );
}
