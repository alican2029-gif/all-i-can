// Auswahllisten je Firma: alle Listen, aus denen in der App gewählt wird, an einer Stelle pflegen.
// Lesen: Bearbeiter und QM-Leitung. Pflegen: Host, Administrator, QM-Leitung (Rolle „leitung“).
// Nichts wird gelöscht: Einträge werden umbenannt (alter Name bleibt zugeordnet) oder deaktiviert.
import { useEffect, useMemo, useState } from 'react';
import { LuArrowDown, LuArrowUp, LuCheck, LuClock, LuFactory, LuFiles, LuLock, LuNetwork, LuListChecks, LuPencil, LuPlus, LuSparkles, LuUndo2, LuX } from 'react-icons/lu';
import { ToolFrame } from '../components/ToolFrame';
import { Btn, Card, Notice, TextField } from '../components/ui';
import { cx } from '../lib/util';
import { PICKLIST_DEFS, defOf, type PickListDef } from '../lib/picklistDefs';
import { actPL, actPack, canEditPicklists, pickItems } from '../lib/picklists';
import { PACKS, itemSel, planPack, type PackKey, type PackResult } from '../lib/picklistPacks';
import { usePerm } from '../lib/perm';
import { usage } from '../lib/picklistUsage';
import { actAiExtras, aiListSuggestions, type ListAiResult, type ListSuggestion } from '../lib/industryAi';
import { AI_SHORT } from '../lib/aiBackend';
import { defOf as plDef } from '../lib/picklistDefs';
import { INDUSTRY_TEMPLATES, MODE_LABEL, TEMPLATE_LISTS, actTemplate, industryLabel, listSummary, planTemplate, type IndustryKey, type TemplateMode, type TplListKey } from '../lib/industryTemplates';
import { Link } from '../lib/router';
import { useStore } from '../lib/store';
import { toast } from '../lib/toast';
import { MAX_ACTIVE, TIME_OPTIONS, actShift, allShifts, codeFor, crossesMidnight, hhmm, reassigned, shiftLength, shiftProblems, shiftRange, DAY } from '../lib/shifts';
import { DIGITS_MAX, DIGITS_MIN, DOK_KINDS, actDokKinds, allKindCfg, cleanCfg, kindProblems, kindUsage } from '../lib/dokKinds';
import { kindNextNr } from '../lib/dokNrPreview';
import { backendOf } from '../lib/db/adapter';
import { loadDokCountersCloud } from '../lib/db/nummern';
import { DOK_KIND_HINT, type AppState, type DokKind, type DokKindCfg, type PickItem, type PickListKey, type Shift } from '../types';

const STEPS: [string, string, string] = [
  'Hier pflegst du alle Auswahllisten der App für eure Firma: Fehlerarten, Fehlerorte, Bereiche, Teams, Ursachen, Einheiten, Risiko- und Qualifikations-Kategorien, Schichten, Dokumentarten und mehr.',
  'Liste links wählen, dann Einträge anlegen, umbenennen, sortieren oder deaktivieren. Merkmale wie „Beim Kunden“ steuern Auswertungen.',
  'Alle Auswahlfelder zeigen sofort die neue Liste. Bestehende Datensätze behalten ihren damaligen Text, Auswertungen zählen umbenannte Einträge über die feste ID zusammen. Jede Änderung steht im Audit-Trail.',
];

const simplify = (t: string) => t.toLowerCase().replace(/[^a-zäöüß0-9]/g, '');
/** Regelbasierter Assistent: mögliche Doppelungen (ein Name steckt im anderen) */
function duplicates(items: PickItem[]): [PickItem, PickItem][] {
  const act = items.filter((i) => i.active);
  const out: [PickItem, PickItem][] = [];
  for (let i = 0; i < act.length; i++) for (let j = i + 1; j < act.length; j++) {
    const a = simplify(act[i].label), b = simplify(act[j].label);
    if (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a))) out.push([act[i], act[j]]);
  }
  return out;
}

export function AuswahllistenPage({ param }: { param?: string }) {
  const s = useStore((x) => x);
  const edit = canEditPicklists();
  const key = (PICKLIST_DEFS.some((d) => d.key === param) ? param : 'fehlerarten') as PickListKey;
  const def = defOf(key);
  const items = pickItems(key, s);
  const used = useMemo(() => usage(s, key), [s, key]);
  const modules = Array.from(new Set(PICKLIST_DEFS.map((d) => d.module)));
  const customized = PICKLIST_DEFS.filter((d) => s.picklists?.[d.key]?.length).length;
  const isShifts = param === 'schichten';
  const isKinds = param === 'dokumentarten';
  const isTpl = param === 'branche';
  const isPack = param === 'pakete';
  const isStamm = isShifts || isKinds || isTpl || isPack;
  const admin = usePerm().editSettings; // Branchen-Vorlage, Pakete, KI-Vorschlag: nur Host/Administrator (template_apply)
  const [tplInd, setTplInd] = useState<IndustryKey>(s.industry ?? 'kunststoff');

  return (
    <ToolFrame title="Auswahllisten" icon={<LuListChecks />} subtitle="Alle Auswahlmöglichkeiten der App – je Firma einstellbar" steps={STEPS}
      status={customized ? 'freigegeben' : 'offen'} statusLabel={customized ? `${customized} von ${PICKLIST_DEFS.length} Listen angepasst` : 'Startwerte aktiv'}
      ai={isPack ? <PackAssistant /> : isTpl ? <TemplateAi s={s} edit={admin} ind={tplInd} setInd={setTplInd} /> : isKinds ? <KindAssistant s={s} /> : isShifts ? <ShiftAssistant shifts={allShifts(s)} /> : <Assistant def={def} items={items} used={used} edit={edit} />}
      audit={{ type: 'system', id: isPack ? 'picklist_pack' : isTpl ? 'industry' : isKinds ? 'dokKinds' : isShifts ? 'shifts' : `picklist:${key}` }}>
      {!edit && <Notice kind="info">Nur lesen – Auswahllisten pflegen dürfen Host, Administrator und QM-Leitung.</Notice>}
      <div className="grid gap-4 md:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label="Auswahllisten" className="space-y-3">
          {modules.map((mod) => (
            <div key={mod}>
              <div className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">{mod}</div>
              <ul className="space-y-0.5">
                {PICKLIST_DEFS.filter((d) => d.module === mod).map((d) => (
                  <li key={d.key}>
                    <Link to={`/auswahllisten/${d.key}`} data-testid={`pl-nav-${d.key}`}
                      className={cx('flex items-center justify-between rounded-lg px-2.5 py-1.5 text-sm', !isStamm && d.key === key ? 'bg-brand-700 font-semibold text-white' : 'text-slate-700 hover:bg-slate-100')}>
                      <span className="truncate">{d.title}</span>
                      <span className={cx('ml-2 text-xs', !isStamm && d.key === key ? 'text-brand-100' : 'text-slate-400')}>{pickItems(d.key, s).filter((i) => i.active).length}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <div>
            <div className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">Stammdaten</div>
            <Link to="/auswahllisten/branche" data-testid="pl-nav-branche"
              className={cx('mb-0.5 flex items-center justify-between rounded-lg px-2.5 py-1.5 text-sm', isTpl ? 'bg-brand-700 font-semibold text-white' : 'text-slate-700 hover:bg-slate-100')}>
              <span className="truncate">Branchen-Vorlage</span>
              <span className={cx('ml-2 truncate text-xs', isTpl ? 'text-brand-100' : 'text-slate-400')}>{industryLabel(s.industry) || '–'}</span>
            </Link>
            <Link to="/auswahllisten/pakete" data-testid="pl-nav-pakete"
              className={cx('mb-0.5 flex items-center justify-between rounded-lg px-2.5 py-1.5 text-sm', isPack ? 'bg-brand-700 font-semibold text-white' : 'text-slate-700 hover:bg-slate-100')}>
              <span className="truncate">Vorlagenpakete</span>
              <span className={cx('ml-2 text-xs', isPack ? 'text-brand-100' : 'text-slate-400')}>{PACKS.length}</span>
            </Link>
            <Link to="/auswahllisten/schichten" data-testid="pl-nav-schichten"
              className={cx('flex items-center justify-between rounded-lg px-2.5 py-1.5 text-sm', isShifts ? 'bg-brand-700 font-semibold text-white' : 'text-slate-700 hover:bg-slate-100')}>
              <span className="truncate">Schichten</span>
              <span className={cx('ml-2 text-xs', isShifts ? 'text-brand-100' : 'text-slate-400')}>{allShifts(s).filter((x) => x.active).length}</span>
            </Link>
            <Link to="/auswahllisten/dokumentarten" data-testid="pl-nav-dokumentarten"
              className={cx('mt-0.5 flex items-center justify-between rounded-lg px-2.5 py-1.5 text-sm', isKinds ? 'bg-brand-700 font-semibold text-white' : 'text-slate-700 hover:bg-slate-100')}>
              <span className="truncate">Dokumentarten</span>
              <span className={cx('ml-2 text-xs', isKinds ? 'text-brand-100' : 'text-slate-400')}>{DOK_KINDS.length}</span>
            </Link>
          </div>
        </nav>
        {isPack ? <PackEditor s={s} edit={admin} /> : isTpl ? <TemplateEditor s={s} edit={admin} ind={tplInd} setInd={setTplInd} /> : isKinds ? <KindEditor s={s} edit={edit} /> : isShifts ? <ShiftEditor s={s} edit={edit} /> : <ListEditor key={key} def={def} items={items} used={used} edit={edit} />}
      </div>
    </ToolFrame>
  );
}

function ListEditor({ def, items, used, edit }: { def: PickListDef; items: PickItem[]; used: Map<string, number>; edit: boolean }) {
  const [renaming, setRenaming] = useState<{ id: string; label: string } | null>(null);
  const [nu, setNu] = useState('');
  const [nuFlags, setNuFlags] = useState<string[]>([]);
  const [showOff, setShowOff] = useState(true);
  const list = showOff ? items : items.filter((i) => i.active);
  const add = () => { if (actPL.add(def.key, nu, nuFlags)) { toast(`„${nu.trim()}“ angelegt.`); setNu(''); setNuFlags([]); } };
  return (
    <Card title={def.title} right={<label className="flex items-center gap-1.5 text-xs text-slate-600"><input type="checkbox" checked={showOff} onChange={(e) => setShowOff(e.target.checked)} /> Deaktivierte zeigen</label>}>
      <p className="text-sm text-slate-700">{def.hint}</p>
      <p className="mt-1 text-xs text-slate-500"><b>Verwendet in:</b> {def.usedIn}</p>
      {def.flags && <ul className="mt-2 space-y-0.5 text-xs text-slate-600">{def.flags.map((f) => <li key={f.key}><b>{f.label}:</b> {f.hint}</li>)}</ul>}
      <ol className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200" data-testid="pl-items">
        {list.map((it) => {
          const idx = items.indexOf(it);
          const n = used.get(it.id) ?? 0;
          return (
            <li key={it.id} className={cx('flex flex-wrap items-center gap-2 px-3 py-2', !it.active && 'bg-slate-50 text-slate-400')} data-item={it.label}>
              {edit && (
                <span className="flex flex-col">
                  <button type="button" aria-label={`${it.label} nach oben`} disabled={idx === 0} onClick={() => actPL.move(def.key, it.id, -1)} className="rounded p-0.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30"><LuArrowUp size={12} /></button>
                  <button type="button" aria-label={`${it.label} nach unten`} disabled={idx === items.length - 1} onClick={() => actPL.move(def.key, it.id, 1)} className="rounded p-0.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30"><LuArrowDown size={12} /></button>
                </span>
              )}
              <div className="min-w-0 flex-1">
                {renaming?.id === it.id ? (
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="min-w-[220px] flex-1"><TextField label="Neuer Name" value={renaming.label} onChange={(v) => setRenaming({ id: it.id, label: v })} /></div>
                    <Btn small icon={<LuCheck />} onClick={() => { if (actPL.rename(def.key, it.id, renaming.label)) { toast('Umbenannt – bestehende Datensätze bleiben zugeordnet.'); setRenaming(null); } }}>Speichern</Btn>
                    <Btn small variant="secondary" icon={<LuX />} onClick={() => setRenaming(null)}>Abbrechen</Btn>
                  </div>
                ) : (
                  <>
                    <span className={cx('font-medium', it.active ? 'text-slate-900' : 'line-through')}>{it.label}</span>
                    {!it.active && <span className="ml-2 rounded-full bg-slate-200 px-1.5 text-xs font-bold text-slate-600">deaktiviert</span>}
                    {(it.formerLabels?.length ?? 0) > 0 && <div className="text-xs text-slate-500">früher: {it.formerLabels!.join(', ')}</div>}
                  </>
                )}
              </div>
              {def.flags?.map((f) => (
                <label key={f.key} title={f.hint} className={cx('flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold', it.flags?.includes(f.key) ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-slate-200 text-slate-500')}>
                  <input type="checkbox" className="h-3 w-3" disabled={!edit || !it.active} checked={!!it.flags?.includes(f.key)} onChange={(e) => actPL.setFlag(def.key, it.id, f.key, e.target.checked)} /> {f.label}
                </label>
              ))}
              <span className="w-20 text-right text-xs text-slate-500" title="Verwendung in bestehenden Datensätzen">{n ? `${n}× verwendet` : 'unbenutzt'}</span>
              {edit && renaming?.id !== it.id && (
                <span className="flex gap-1">
                  <Btn small variant="secondary" icon={<LuPencil />} onClick={() => setRenaming({ id: it.id, label: it.label })}>Umbenennen</Btn>
                  {!def.fixed && <Btn small variant="secondary" onClick={() => actPL.setActive(def.key, it.id, !it.active)}>{it.active ? 'Deaktivieren' : 'Aktivieren'}</Btn>}
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {edit && !def.fixed && (
        <div className="mt-3 flex flex-wrap items-end gap-2 rounded-xl border border-dashed border-slate-300 p-3">
          <div className="min-w-[240px] flex-1"><TextField label="Neuer Eintrag" value={nu} onChange={setNu} placeholder="Name, wie er in der Auswahl erscheinen soll" /></div>
          {def.flags?.map((f) => (
            <label key={f.key} className="flex items-center gap-1 pb-2 text-xs text-slate-600"><input type="checkbox" checked={nuFlags.includes(f.key)} onChange={(e) => setNuFlags(e.target.checked ? [...nuFlags, f.key] : nuFlags.filter((x) => x !== f.key))} /> {f.label}</label>
          ))}
          <Btn icon={<LuPlus />} disabled={nu.trim().length < 2} onClick={add} data-testid="pl-add">Anlegen</Btn>
        </div>
      )}
      {def.fixed && <p className="mt-2 text-xs text-slate-500">Diese Liste hat eine feste Anzahl – nur die Bezeichnungen sind änderbar.</p>}
    </Card>
  );
}

/** Rechte Spalte: regelbasierte Hinweise – immer als Entwurf, Übernahme nur per Klick */
function Assistant({ def, items, used, edit }: { def: PickListDef; items: PickItem[]; used: Map<string, number>; edit: boolean }) {
  const [hidden, setHidden] = useState<string[]>([]);
  const dups = duplicates(items).filter(([a, b]) => !hidden.includes(a.id + b.id));
  const inactiveUsed = items.filter((i) => !i.active && (used.get(i.id) ?? 0) > 0);
  const total = [...used.values()].reduce((a, b) => a + b, 0);
  const rest = items.find((i) => i.flags?.includes('rest'));
  const restPct = rest && total ? ((used.get(rest.id) ?? 0) * 100) / total : 0;
  return (
    <Card title="Assistent" icon={<LuSparkles className="text-amber-500" />}>
      <div className="space-y-2 text-sm">
        {dups.length === 0 && !inactiveUsed.length && restPct <= 10 && <p className="text-xs text-slate-600">Keine Auffälligkeiten in „{def.title}“.</p>}
        {dups.map(([a, b]) => {
          const keep = (used.get(a.id) ?? 0) >= (used.get(b.id) ?? 0) ? a : b; const drop = keep === a ? b : a;
          return (
            <div key={a.id + b.id} data-suggestion className="rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/60 p-2.5">
              <span className="rounded bg-amber-200 px-1.5 py-0.5 text-xs font-extrabold uppercase text-amber-900">KI-Vorschlag (ungeprüft)</span>
              <p className="mt-1 text-xs">„{a.label}“ und „{b.label}“ klingen ähnlich. Doppelte Einträge verteilen gleiche Fehler auf zwei Zeilen. Vorschlag: „{drop.label}“ deaktivieren ({used.get(drop.id) ?? 0}× verwendet – bestehende Datensätze bleiben).</p>
              <div className="mt-1.5 flex gap-1.5">
                <Btn small variant="success" icon={<LuCheck />} disabled={!edit || !!def.fixed} onClick={() => actPL.setActive(def.key, drop.id, false) && toast(`„${drop.label}“ deaktiviert.`)}>Prüfen & übernehmen</Btn>
                <Btn small variant="secondary" onClick={() => setHidden([...hidden, a.id + b.id])}>Verwerfen</Btn>
              </div>
            </div>
          );
        })}
        {inactiveUsed.length > 0 && <Notice kind="info">Deaktiviert, aber in Datensätzen vorhanden: {inactiveUsed.map((i) => `„${i.label}“ (${used.get(i.id)}×)`).join(', ')}. Diese bleiben in Auswertungen sichtbar.</Notice>}
        {restPct > 10 && rest && <Notice kind="warn">{restPct.toFixed(0)} % der Verwendungen entfallen auf „{rest.label}“ (Richtwert unter 10 %). Meist fehlt ein passender Eintrag – siehe <Link to="/dashboard" className="font-semibold underline">Kennzahlen → Datenqualität</Link>.</Notice>}
      </div>
    </Card>
  );
}

// =====================================================================================================
// Schichten (Paket 3d): Name, Beginn, Ende im 15-Minuten-Raster – aktive Schichten decken 24 h genau einmal ab
// =====================================================================================================
const sameShifts = (a: Shift[], b: Shift[]) => JSON.stringify(a.map((x) => [x.code, x.name.trim(), x.start, x.end, x.active])) === JSON.stringify(b.map((x) => [x.code, x.name.trim(), x.start, x.end, x.active]));

/** 24-Stunden-Band: zeigt, welche Schicht wann gilt (Lücken rot, Überschneidungen gelb) */
function DayBar({ shifts }: { shifts: Shift[] }) {
  const act = shifts.filter((x) => x.active);
  const COLORS = ['bg-brand-600', 'bg-sky-500', 'bg-indigo-600', 'bg-teal-500'];
  const segs = TIME_OPTIONS.map((m) => act.filter((x) => (x.start < x.end ? m >= x.start && m < x.end : m >= x.start || m < x.end)));
  return (
    <div data-testid="shift-bar">
      <div className="flex h-7 overflow-hidden rounded-lg border border-slate-200" role="img" aria-label="Schichten über 24 Stunden">
        {segs.map((c, i) => <div key={i} className={cx('h-full flex-1', c.length === 1 ? COLORS[act.indexOf(c[0]) % COLORS.length] : c.length ? 'bg-amber-400' : 'bg-red-200')} title={`${hhmm(i * 15)} ${c.length === 1 ? c[0].name : c.length ? 'Überschneidung' : 'Lücke'}`} />)}
      </div>
      <div className="mt-0.5 flex justify-between text-xs text-slate-500">{[0, 6, 12, 18, 24].map((h) => <span key={h}>{h}</span>)}</div>
      <div className="mt-1 flex flex-wrap gap-3 text-xs text-slate-600">{act.map((x, i) => <span key={x.code} className="flex items-center gap-1"><span className={cx('h-2.5 w-2.5 rounded', COLORS[i % COLORS.length])} />{x.name || '(ohne Name)'} {shiftRange(x)}</span>)}</div>
    </div>
  );
}

function ShiftEditor({ s, edit }: { s: AppState; edit: boolean }) {
  const saved = allShifts(s);
  const [d, setD] = useState<Shift[]>(saved);
  const set = (i: number, patch: Partial<Shift>) => setD((x) => x.map((y, j) => (j === i ? { ...y, ...patch } : y)));
  const move = (i: number, dir: -1 | 1) => setD((x) => { const n = [...x]; const j = i + dir; if (j < 0 || j >= n.length) return x; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const problems = shiftProblems(d);
  const dirty = !sameShifts(d, saved) || d.map((x) => x.code).join() !== saved.map((x) => x.code).join();
  const isNew = (code: string) => !saved.some((x) => x.code === code);
  const timesChanged = !sameShifts(d.map((x) => ({ ...x, name: '' })), saved.map((x) => ({ ...x, name: '' })));
  const since = new Date(); since.setDate(since.getDate() - 30);
  const moved = useMemo(() => (timesChanged && !problems.length ? reassigned(s.defects.filter((x) => x.createdAt && new Date(x.createdAt) >= since).map((x) => x.createdAt), saved, d) : 0), [d, timesChanged, problems.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const add = () => {
    const name = `Schicht ${d.length + 1}`;
    setD((x) => [...x, { code: codeFor(name, x.map((y) => y.code)), name, start: 0, end: 6 * 60, order: x.length, active: true }]);
  };
  const save = () => {
    if (actShift.save(d.map((x) => (isNew(x.code) ? { ...x, code: codeFor(x.name, d.filter((y) => y !== x).map((y) => y.code)) } : x)))) {
      toast(timesChanged ? 'Schichten gespeichert – die Fehlersammelkarte ordnet alle Meldungen nach den neuen Zeiten zu.' : 'Schichten gespeichert.');
      setD(allShifts());
    } else toast('Speichern nicht möglich – bitte die Hinweise prüfen.', 'warn');
  };
  const sel = 'rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm disabled:bg-slate-50';
  return (
    <Card title="Schichten" icon={<LuClock />}>
      <p className="mb-3 text-sm text-slate-600">Die Fehlersammelkarte ordnet jede Meldung über ihre Erfassungszeit einer Schicht zu. 1–{MAX_ACTIVE} aktive Schichten müssen zusammen 24 Stunden lückenlos und ohne Überschneidung abdecken. Endet eine Schicht vor ihrem Beginn, läuft sie über Mitternacht – die Zeit danach zählt zum Tag des Schichtbeginns.</p>
      <DayBar shifts={d} />
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm" data-testid="shift-table">
          <thead><tr className="text-left text-xs text-slate-500"><th className="w-16 pb-1">Reihe</th><th className="pb-1">Name</th><th className="pb-1">Beginn</th><th className="pb-1">Ende</th><th className="pb-1">Dauer</th><th className="pb-1">Aktiv</th></tr></thead>
          <tbody>
            {d.map((x, i) => (
              <tr key={x.code} className={cx('border-t border-slate-100', !x.active && 'text-slate-400')} data-shift={x.code}>
                <td className="py-1.5"><span className="flex gap-0.5"><button type="button" disabled={!edit || i === 0} onClick={() => move(i, -1)} aria-label="nach oben" className="rounded p-1 hover:bg-slate-100 disabled:opacity-30"><LuArrowUp /></button><button type="button" disabled={!edit || i === d.length - 1} onClick={() => move(i, 1)} aria-label="nach unten" className="rounded p-1 hover:bg-slate-100 disabled:opacity-30"><LuArrowDown /></button></span></td>
                <td className="py-1.5 pr-2"><input value={x.name} disabled={!edit} maxLength={30} onChange={(e) => set(i, { name: e.target.value })} aria-label="Name der Schicht" className={sel + ' w-full'} />{isNew(x.code) && <span className="text-xs font-semibold text-brand-700">neu</span>}</td>
                <td className="py-1.5 pr-2"><select value={x.start} disabled={!edit} onChange={(e) => set(i, { start: Number(e.target.value) })} aria-label={`Beginn ${x.name}`} className={sel}>{TIME_OPTIONS.map((m) => <option key={m} value={m}>{hhmm(m)}</option>)}</select></td>
                <td className="py-1.5 pr-2"><select value={x.end} disabled={!edit} onChange={(e) => set(i, { end: Number(e.target.value) })} aria-label={`Ende ${x.name}`} className={sel}>{TIME_OPTIONS.map((m) => <option key={m} value={m}>{hhmm(m)}</option>)}</select></td>
                <td className="py-1.5 pr-2 text-xs">{x.start === x.end ? '–' : `${Math.floor(shiftLength(x) / 60)}:${String(shiftLength(x) % 60).padStart(2, '0')} h`}{crossesMidnight(x) && <span className="block text-xs text-slate-500">über Mitternacht</span>}</td>
                <td className="py-1.5"><input type="checkbox" checked={x.active} disabled={!edit} onChange={(e) => set(i, { active: e.target.checked })} aria-label={`${x.name} aktiv`} className="h-4 w-4 accent-brand-700" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && <Btn small variant="secondary" icon={<LuPlus />} className="mt-2" onClick={add} data-testid="shift-add">Schicht hinzufügen</Btn>}
      {problems.length > 0 && <ul className="mt-3 space-y-0.5 rounded-xl border border-red-200 bg-red-50 p-2.5 text-sm text-red-800" data-testid="shift-problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {dirty && timesChanged && !problems.length && <Notice kind="warn">Die Schicht wird immer aus der Erfassungszeit berechnet: Neue Zeiten gelten auch für bereits erfasste Meldungen. {moved ? <b>{moved} Meldung{moved === 1 ? '' : 'en'} der letzten 30 Tage wechseln dadurch Schicht oder Tag.</b> : 'In den letzten 30 Tagen ändert sich dadurch keine Zuordnung.'}</Notice>}
      {edit && <div className="mt-3 flex gap-2"><Btn icon={<LuCheck />} disabled={!dirty || problems.length > 0} onClick={save} data-testid="shift-save">Speichern</Btn>{dirty && <Btn variant="secondary" icon={<LuUndo2 />} onClick={() => setD(saved)}>Verwerfen</Btn>}</div>}
      <p className="mt-3 text-xs text-slate-500">Nichts wird gelöscht – nicht mehr genutzte Schichten deaktivieren. Uhrzeiten in Ortszeit (Europe/Vienna), Raster 15 Minuten.</p>
    </Card>
  );
}

/** Regelbasierte Hinweise zu den Schichten (reine Anzeige, ändert nichts) */
function ShiftAssistant({ shifts }: { shifts: Shift[] }) {
  const act = shifts.filter((x) => x.active);
  const tips: string[] = [];
  act.filter((x) => shiftLength(x) > 12 * 60).forEach((x) => tips.push(`„${x.name}“ dauert ${Math.round(shiftLength(x) / 60)} h – passt für Zweischichtbetrieb mit Randzeit, sonst Zeiten prüfen.`));
  if (act.length === 1) tips.push('Nur eine aktive Schicht: Die Spalte „Schichten“ der Fehlersammelkarte zeigt dann keine Unterschiede.');
  if (act.some((x) => x.start % 60) || act.some((x) => x.end % 60)) tips.push('Schichtwechsel nicht zur vollen Stunde: Meldungen kurz vor/nach dem Wechsel landen in der jeweils laufenden Schicht.');
  if (!tips.length) tips.push(`${act.length} Schichten decken den Tag ab: ${act.map((x) => `${x.name} ${shiftRange(x)}`).join(', ')}.`);
  return (
    <Card tone="ai" title="Assistent" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600">regelbasiert</span>}>
      <ul className="space-y-1.5 text-xs text-slate-700" data-testid="shift-ai">{tips.map((x) => <li key={x}>{x}</li>)}</ul>
      <p className="mt-2 text-xs text-slate-500">Gesamt {DAY / 60} h · {act.length} von höchstens {MAX_ACTIVE} Schichten aktiv.</p>
    </Card>
  );
}

// =====================================================================================================
// Dokumentarten (Paket 3e): Bezeichnung, Kürzel (fest ab dem ersten Dokument), Nummernformat – Verhalten bleibt fest
// =====================================================================================================
function KindEditor({ s, edit }: { s: AppState; edit: boolean }) {
  const saved = allKindCfg(s);
  const [d, setD] = useState<Record<DokKind, DokKindCfg>>(saved);
  const set = (k: DokKind, patch: Partial<DokKindCfg>) => setD((x) => ({ ...x, [k]: { ...x[k], ...patch } }));
  const clean = Object.fromEntries(DOK_KINDS.map((k) => [k, cleanCfg(d[k])])) as Record<DokKind, DokKindCfg>;
  const problems = kindProblems(clean, s);
  const dirty = JSON.stringify(clean) !== JSON.stringify(saved);
  // Mit Datenbank gilt der Zähler des Servers; bis er geladen ist (oder bei Fehler) steht nur das Präfix da, nie eine geratene Nummer
  const server = backendOf('dokumente') === 'supabase';
  const [counters, setCounters] = useState<Partial<Record<string, number>> | null>(null);
  useEffect(() => {
    if (!server) return;
    let on = true;
    loadDokCountersCloud().then((c) => { if (on) setCounters(c); }).catch(() => { if (on) setCounters(null); });
    return () => { on = false; };
  }, [server, s.dokumente]);
  const next = (k: DokKind) => kindNextNr(clean[k], k, s.counters.dok, server ? counters : undefined, s.dokumente.map((x) => x.nr));
  const save = () => {
    if (actDokKinds.save(d)) { toast('Dokumentarten gespeichert – neue Einstellungen gelten für neue Nummern.'); setD(allKindCfg()); }
    else toast('Speichern nicht möglich – bitte die Hinweise prüfen.', 'warn');
  };
  const inp = 'w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm disabled:bg-slate-50 disabled:text-slate-500';
  return (
    <Card title="Dokumentarten" icon={<LuFiles />}>
      <p className="mb-3 text-sm text-slate-600">Die sechs Dokumentarten und ihr Verhalten (Pflichtfelder, Inhaltsart, Erklärung) sind fest. Einstellbar sind Bezeichnung, Kürzel und Nummernformat. Das Kürzel ist fest, sobald ein Dokument dieser Art existiert – auch ein Entwurf oder ein zurückgezogenes. Ein neues Nummernformat gilt nur für neue Nummern; bestehende Nummern bleiben, der Zähler läuft weiter.</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm" data-testid="kind-table">
          <thead><tr className="text-left text-xs text-slate-500"><th className="pb-1">Art</th><th className="pb-1">Bezeichnung</th><th className="w-24 pb-1">Kürzel</th><th className="w-32 pb-1">Präfix</th><th className="w-20 pb-1">Stellen</th><th className="pb-1">Nächste Nr.</th></tr></thead>
          <tbody>
            {DOK_KINDS.map((k) => { const used = kindUsage(k, s); return (
              <tr key={k} className="border-t border-slate-100 align-top" data-kind={k}>
                <td className="py-1.5 pr-2"><span className="font-mono text-xs font-bold text-slate-500">{k}</span><span className="block max-w-[180px] text-xs leading-tight text-slate-500" title="Verhalten fest">{DOK_KIND_HINT[k]}</span></td>
                <td className="py-1.5 pr-2"><input value={d[k].label} maxLength={40} disabled={!edit} onChange={(e) => set(k, { label: e.target.value })} aria-label={`Bezeichnung ${k}`} className={inp} /></td>
                <td className="py-1.5 pr-2"><input value={d[k].short} maxLength={6} disabled={!edit || used > 0} onChange={(e) => set(k, { short: e.target.value.toUpperCase() })} aria-label={`Kürzel ${k}`} className={inp + ' font-mono'} />{used > 0 && <span className="mt-0.5 flex items-center gap-1 text-xs text-slate-500"><LuLock aria-hidden />fest, {used} Dok.</span>}</td>
                <td className="py-1.5 pr-2"><input value={d[k].prefix} maxLength={12} disabled={!edit} onChange={(e) => set(k, { prefix: e.target.value.toUpperCase() })} aria-label={`Präfix ${k}`} className={inp + ' font-mono'} /></td>
                <td className="py-1.5 pr-2"><select value={d[k].digits} disabled={!edit} onChange={(e) => set(k, { digits: Number(e.target.value) })} aria-label={`Stellen ${k}`} className={inp}>{Array.from({ length: DIGITS_MAX - DIGITS_MIN + 1 }, (_, i) => DIGITS_MIN + i).map((n) => <option key={n} value={n}>{n}</option>)}</select></td>
                <td className="py-1.5 font-mono text-xs font-bold text-brand-800" data-testid={`kind-next-${k}`}>{next(k)}</td>
              </tr>
            ); })}
          </tbody>
        </table>
      </div>
      {problems.length > 0 && <ul className="mt-3 space-y-0.5 rounded-xl border border-red-200 bg-red-50 p-2.5 text-sm text-red-800" data-testid="kind-problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {edit && <div className="mt-3 flex gap-2"><Btn icon={<LuCheck />} disabled={!dirty || problems.length > 0} onClick={save} data-testid="kind-save">Speichern</Btn>{dirty && <Btn variant="secondary" icon={<LuUndo2 />} onClick={() => setD(saved)}>Verwerfen</Btn>}</div>}
    </Card>
  );
}

/** Regelbasierte Hinweise zu den Dokumentarten (reine Anzeige) */
function KindAssistant({ s }: { s: AppState }) {
  const c = allKindCfg(s);
  const tips: string[] = [];
  DOK_KINDS.forEach((k) => {
    const foreign = s.dokumente.filter((d) => d.kind === k && !d.nr.toLowerCase().startsWith(c[k].prefix.toLowerCase())).length;
    if (foreign) tips.push(`${c[k].label}: ${foreign} bestehende Nummer${foreign === 1 ? '' : 'n'} mit anderem Präfix – bleiben gültig, neue Dokumente bekommen „${c[k].prefix}“.`);
    const max = Math.max(0, ...s.dokumente.filter((d) => d.kind === k).map((d) => Number(/(\d+)$/.exec(d.nr)?.[1] ?? 0)));
    if (String(max + 1).length > c[k].digits) tips.push(`${c[k].label}: Laufnummer ${max + 1} hat mehr als ${c[k].digits} Stellen – mehr Stellen wählen, damit die Nummern gleich lang bleiben.`);
  });
  if (!tips.length) tips.push('Alle Nummernkreise passen zu den bestehenden Dokumenten.');
  return (
    <Card tone="ai" title="Assistent" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600">regelbasiert</span>}>
      <ul className="space-y-1.5 text-xs text-slate-700" data-testid="kind-ai">{tips.map((x) => <li key={x}>{x}</li>)}</ul>
    </Card>
  );
}

// =====================================================================================================
// Branchen-Vorlage (Paket 4a): Listen und Schichtmodell einer Branche mit Vorschau übernehmen – nie löschen
// =====================================================================================================
function TemplateEditor({ s, edit, ind, setInd }: { s: AppState; edit: boolean; ind: IndustryKey; setInd: (k: IndustryKey) => void }) {
  const [mode, setMode] = useState<TemplateMode>('ergaenzen');
  const [off, setOff] = useState<TplListKey[]>([]);
  const [shiftsOn, setShiftsOn] = useState<boolean | null>(null); // null = Vorgabe je Modus
  const [open, setOpen] = useState<TplListKey | null>(null);
  const withShifts = shiftsOn ?? mode === 'angleichen';
  const lists = TEMPLATE_LISTS.filter((k) => !off.includes(k));
  const all = useMemo(() => planTemplate(s, ind, mode), [s, ind, mode]);
  const changedLists = all.lists.filter((l) => lists.includes(l.key) && l.changed);
  const sh = all.shifts!;
  const shiftsTake = withShifts && sh.changed && !sh.problems.length;
  const nothing = !changedLists.length && !shiftsTake;
  const apply = () => {
    const r = actTemplate.apply(ind, mode, { lists, shifts: withShifts });
    if (r) toast(`Branchen-Vorlage ${industryLabel(ind)} übernommen (${MODE_LABEL[mode]}).`);
    else toast('Übernehmen nicht möglich – bitte die Hinweise prüfen.', 'warn');
  };
  const chip = (on: boolean) => cx('rounded-full border px-3 py-1.5 text-xs font-bold', on ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-600');
  const names = (l: { label: string }[]) => l.map((i) => i.label).join(', ');
  return (
    <Card title="Branchen-Vorlage" icon={<LuFactory />}>
      <p className="mb-3 text-sm text-slate-600">Füllt die Auswahllisten und das Schichtmodell mit passenden Startwerten für eure Branche. Gelöscht wird nie etwas; bestehende Einträge werden auch unter einem früheren Namen erkannt. Übernommen wird erst nach „Prüfen &amp; Übernehmen“.{s.industry && <> Zuletzt angewendet: <b>{industryLabel(s.industry)}</b>.</>}</p>
      <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Branche" data-testid="tpl-industry">
        {INDUSTRY_TEMPLATES.map((x) => <button key={x.key} type="button" role="radio" aria-checked={ind === x.key} onClick={() => setInd(x.key)} className={cx('rounded-2xl border-2 p-3 text-left text-sm', ind === x.key ? 'border-brand-600 bg-brand-50' : 'border-slate-200 bg-white hover:border-slate-300')}><div className="font-bold text-slate-900">{x.label}</div><div className="mt-0.5 text-xs text-slate-500">{x.hint}</div></button>)}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5" data-testid="tpl-mode">
        <span className="mr-1 text-xs font-semibold text-slate-700">Modus:</span>
        {(['ergaenzen', 'angleichen'] as TemplateMode[]).map((m) => <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className={chip(mode === m)}>{MODE_LABEL[m]}</button>)}
        <span className="ml-2 text-xs text-slate-500">{mode === 'ergaenzen' ? 'Legt nur fehlende Einträge an und aktiviert passende deaktivierte wieder.' : 'Zusätzlich: Merkmale und Reihenfolge wie in der Vorlage, nicht enthaltene Einträge deaktivieren – nur wenn unbenutzt.'}</span>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm" data-testid="tpl-preview">
          <thead><tr className="text-left text-xs text-slate-500"><th className="w-8 pb-1" /><th className="pb-1">Liste</th><th className="pb-1">Vorschau</th></tr></thead>
          <tbody>
            {all.lists.map((l) => { const on = !off.includes(l.key); return [
              <tr key={l.key} className={cx('border-t border-slate-100', !on && 'text-slate-400')} data-list={l.key}>
                <td className="py-1.5"><input type="checkbox" checked={on} disabled={!edit} onChange={() => setOff((x) => (on ? [...x, l.key] : x.filter((k) => k !== l.key)))} aria-label={`${l.title} übernehmen`} className="h-4 w-4 accent-brand-700" /></td>
                <td className="py-1.5 pr-2 font-medium">{l.title}</td>
                <td className="py-1.5">{listSummary(l)}{l.changed && <button type="button" className="ml-2 text-xs text-brand-700 underline" onClick={() => setOpen(open === l.key ? null : l.key)}>{open === l.key ? 'weniger' : 'Details'}</button>}</td>
              </tr>,
              open === l.key && <tr key={l.key + '-d'}><td /><td colSpan={2} className="pb-2 text-xs text-slate-600">
                {l.add.length > 0 && <p><b>Neu:</b> {names(l.add)}</p>}
                {l.reactivate.length > 0 && <p><b>Wieder aktiv:</b> {names(l.reactivate)}</p>}
                {l.deactivate.length > 0 && <p><b>Deaktiviert (unbenutzt):</b> {names(l.deactivate)}</p>}
                {l.flagChanged.length > 0 && <p><b>Merkmale wie Vorlage:</b> {names(l.flagChanged)}</p>}
                {l.keptUsed.length > 0 && <p><b>Nicht in der Vorlage, aber benutzt – bleibt aktiv:</b> {l.keptUsed.map((x) => `${x.item.label} (${x.n}×)`).join(', ')}</p>}
              </td></tr>,
            ]; })}
            <tr className={cx('border-t border-slate-200', !withShifts && 'text-slate-400')} data-list="schichten">
              <td className="py-1.5"><input type="checkbox" checked={withShifts} disabled={!edit} onChange={() => setShiftsOn(!withShifts)} aria-label="Schichtmodell übernehmen" className="h-4 w-4 accent-brand-700" /></td>
              <td className="py-1.5 pr-2 font-medium">Schichten</td>
              <td className="py-1.5">{!sh.changed ? 'keine Änderung' : sh.problems.length ? <span className="text-red-700">{sh.problems.join(' · ')}</span> : sh.lines.join(' · ')}{mode === 'ergaenzen' && shiftsOn === null && sh.changed && <span className="block text-xs text-slate-500">Beim Ergänzen nicht vorausgewählt – das Schichtmodell wird immer als Ganzes übernommen.</span>}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {mode === 'angleichen' && <Notice kind="info">Deaktivierte Einträge bleiben in bestehenden Datensätzen und Auswertungen erhalten und lassen sich jederzeit wieder aktivieren.</Notice>}
      {edit && <div className="mt-3 flex flex-wrap items-center gap-2"><Btn icon={<LuCheck />} variant="success" disabled={nothing} onClick={apply} data-testid="tpl-apply">Prüfen &amp; Übernehmen</Btn>{nothing && <span className="text-xs text-slate-500">Mit dieser Auswahl ändert sich nichts.</span>}</div>}
      <p className="mt-4 flex items-center gap-1.5 text-xs text-slate-600"><LuNetwork aria-hidden /> Prozesslandkarte und Organigramm für diese Branche: <Link to="/struktur/vorlage" className="font-semibold text-brand-700 underline">zum Vorlagen-Generator</Link> (Branche dort kurz beschreiben).</p>
    </Card>
  );
}

/** Rechte Spalte: KI-Vorschlag aus Firmenbeschreibung (Paket 4b) – nur neue Einträge, alles einzeln anhaken */
function TemplateAi({ s, edit, ind, setInd }: { s: AppState; edit: boolean; ind: IndustryKey; setInd: (k: IndustryKey) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<ListAiResult | null>(null);
  const [pick, setPick] = useState<Set<number>>(new Set());
  const run = async () => {
    if (text.trim().length < 10) { toast('Bitte das Unternehmen in 1–3 Sätzen beschreiben.', 'warn'); return; }
    setBusy(true); setPick(new Set());
    try { setRes(await aiListSuggestions(text, ind)); } finally { setBusy(false); }
  };
  const toggle = (i: number) => setPick((x) => { const n = new Set(x); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  const take = () => {
    if (!res) return;
    const chosen: ListSuggestion[] = res.suggestions.filter((_, i) => pick.has(i));
    const n = actAiExtras.apply(chosen, res.mode);
    if (n === null) { toast('KI-Vorschläge übernehmen dürfen Host, Administrator und QM-Leitung.', 'warn'); return; }
    toast(n ? `${n} Eintr${n === 1 ? 'ag' : 'äge'} übernommen.` : 'Nichts übernommen – die Einträge gibt es inzwischen schon.');
    setRes({ ...res, suggestions: res.suggestions.filter((_, i) => !pick.has(i)) }); setPick(new Set());
  };
  const groups = res ? TEMPLATE_LISTS.map((k) => ({ k, items: res.suggestions.map((x, i) => ({ x, i })).filter((y) => y.x.key === k) })).filter((g) => g.items.length) : [];
  const flagLabel = (k: TplListKey, f: string) => plDef(k).flags?.find((x) => x.key === f)?.label ?? f;
  return (
    <Card tone="ai" title="KI-Vorschlag aus Firmenbeschreibung" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600">Entwurf</span>}>
      <p className="mb-2 text-xs text-slate-600">Beschreibe euer Unternehmen in 1–3 Sätzen. Die KI schlägt zusätzliche Einträge für die Listen vor – nur neue, nichts wird umbenannt oder deaktiviert. Keine Personen- oder Kundennamen eingeben; die Beschreibung geht nur an die eingestellte KI und wird nicht gespeichert.</p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={600} rows={3} disabled={!edit || busy} placeholder="z. B. Wir spritzen technische Teile für Haushaltsgeräte, mit Ultraschallschweißen und Bedrucken." aria-label="Firmenbeschreibung" className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm disabled:bg-slate-50" data-testid="tpl-ai-text" />
      {edit && <Btn small icon={<LuSparkles />} className="mt-1.5" disabled={busy || text.trim().length < 10} onClick={run} data-testid="tpl-ai-run">{busy ? 'Vorschlag wird erstellt …' : 'Vorschlag erstellen'}</Btn>}
      {!edit && <p className="mt-1 text-xs text-slate-500">Nur Host, Administrator und QM-Leitung.</p>}
      {res && (
        <div className="mt-3 rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/60 p-2.5 text-xs" data-testid="tpl-ai-result">
          <div className="flex flex-wrap items-center gap-1.5"><span className="rounded bg-amber-200 px-1.5 py-0.5 text-xs font-extrabold uppercase text-amber-900">KI-Vorschlag (ungeprüft)</span><span className="text-xs text-slate-600">Quelle: {res.mode === 'sim' ? 'eingebaute Regeln' : AI_SHORT[res.mode]}</span></div>
          {res.note && <p className="mt-1 text-slate-600">{res.note}</p>}
          {res.industry && res.industry !== ind && <p className="mt-1.5">Passt am ehesten zur Vorlage <b>{industryLabel(res.industry)}</b>. <button type="button" className="font-semibold text-brand-700 underline" onClick={() => setInd(res.industry!)}>Links auswählen</button></p>}
          {res.industry && res.industry === ind && <p className="mt-1.5">Die gewählte Vorlage <b>{industryLabel(ind)}</b> passt zur Beschreibung.</p>}
          {groups.length === 0 ? <p className="mt-1.5 text-slate-600">Keine zusätzlichen Einträge vorgeschlagen.</p> : (
            <div className="mt-2 space-y-2">
              {groups.map((g) => (
                <div key={g.k}><div className="font-bold text-slate-800">{plDef(g.k).title}</div>
                  <ul className="mt-0.5 space-y-0.5">{g.items.map(({ x, i }) => (
                    <li key={i}><label className="flex items-start gap-1.5"><input type="checkbox" checked={pick.has(i)} disabled={!edit} onChange={() => toggle(i)} className="mt-0.5 h-3.5 w-3.5 accent-brand-700" data-testid="tpl-ai-pick" />
                      <span><b className="text-slate-900">{x.label}</b>{x.flags.length > 0 && <span className="ml-1 text-xs text-brand-800">({x.flags.map((f) => flagLabel(g.k, f)).join(', ')})</span>}{x.reason && <span className="block text-xs text-slate-500">{x.reason}</span>}</span></label></li>
                  ))}</ul>
                </div>
              ))}
              {edit && <Btn small variant="success" icon={<LuCheck />} disabled={!pick.size} onClick={take} data-testid="tpl-ai-apply">Prüfen &amp; Übernehmen ({pick.size})</Btn>}
            </div>
          )}
        </div>
      )}
      <p className="mt-3 text-xs text-slate-500">{s.industry ? <>Aktuelle Branche: <b>{industryLabel(s.industry)}</b>. </> : 'Noch keine Branchen-Vorlage angewendet. '}Erst „Ergänzen“ wählen und die Vorschau prüfen; einzelne Einträge passt du danach in der jeweiligen Liste an.</p>
    </Card>
  );
}

// =====================================================================================================
// Vorlagenpakete (Phase E, E1-4): fehlende Einträge je Paket anlegen – nie ändern, deaktivieren oder löschen
// =====================================================================================================
const STATUS_TXT = { neu: 'neu', vorhanden: 'vorhanden', modul_aus: 'Modul aus' } as const;

function PackEditor({ s, edit }: { s: AppState; edit: boolean }) {
  const [pack, setPack] = useState<PackKey>('allgemein');
  const [off, setOff] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<PackResult | null>(null);
  const plan = useMemo(() => planPack(s, pack, s.features), [s, pack]);
  const def = PACKS.find((p) => p.key === pack)!;
  const take = (k: string, id: string) => !off.has(itemSel(k as never, id));
  const nNew = plan.lists.reduce((n, l) => n + l.items.filter((i) => i.status === 'neu' && take(l.key, i.id)).length, 0);
  const choose = (k: PackKey) => { setPack(k); setOff(new Set()); setRes(null); };
  const flip = (sel: string) => setOff((x) => { const n = new Set(x); if (n.has(sel)) n.delete(sel); else n.add(sel); return n; });
  const run = async () => {
    setBusy(true);
    try {
      const r = await actPack.apply(pack, off);
      if (r) { setRes(r); toast(`Vorlagenpaket ${def.label}: ${r.created} neu, ${r.skipped_existing} vorhanden, ${r.skipped_module} Modul aus.`); }
    } finally { setBusy(false); }
  };
  return (
    <Card title="Vorlagenpakete" icon={<LuFiles />}>
      <p className="mb-3 text-sm text-slate-600">Ein Paket legt nur <b>fehlende</b> Einträge an. Bestehende Einträge – auch unter anderer Schreibweise oder früherem Namen – bleiben unverändert; es wird nichts umbenannt, deaktiviert oder gelöscht. Listen ausgeschalteter Module werden übersprungen.</p>
      {!edit && <Notice kind="info">Nur lesen – Vorlagenpakete übernehmen dürfen Host und Administrator.</Notice>}
      <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Paket" data-testid="pack-choice">
        {PACKS.map((p) => <button key={p.key} type="button" role="radio" aria-checked={pack === p.key} onClick={() => choose(p.key)} data-pack={p.key}
          className={cx('rounded-2xl border-2 p-3 text-left text-sm', pack === p.key ? 'border-brand-600 bg-brand-50' : 'border-slate-200 bg-white hover:border-slate-300')}><div className="font-bold text-slate-900">{p.label}</div><div className="mt-0.5 text-xs text-slate-500">{p.hint}</div></button>)}
      </div>
      <div className="mt-4 space-y-3" data-testid="pack-preview">
        {plan.lists.map((l) => (
          <div key={l.key} className={cx('rounded-xl border border-slate-200 p-3', l.moduleOff && 'bg-slate-50 text-slate-400')} data-list={l.key}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-semibold">{l.title}</span>
              <span className="text-xs">{l.moduleOff ? `Modul aus – übersprungen (${l.skippedModule})` : `${l.created} neu · ${l.existing} vorhanden`}</span>
            </div>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {l.items.map((i) => {
                const sel = itemSel(l.key, i.id); const on = take(l.key, i.id);
                return <li key={i.id}>
                  <label className={cx('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs', i.status === 'neu' ? (on ? 'border-emerald-600 bg-emerald-50 text-emerald-900' : 'border-slate-300 bg-white text-slate-400 line-through') : 'border-slate-200 bg-slate-100 text-slate-500')} data-status={i.status}>
                    {i.status === 'neu' && <input type="checkbox" checked={on} disabled={!edit || busy} onChange={() => flip(sel)} aria-label={`${i.label} übernehmen`} className="h-3.5 w-3.5 accent-brand-700" />}
                    <span>{i.label}</span>
                    <span className="text-xs uppercase tracking-wide">{STATUS_TXT[i.status]}{i.status === 'vorhanden' && i.existing && i.existing.trim() !== i.label ? ` als „${i.existing.trim()}“` : ''}</span>
                  </label>
                </li>;
              })}
            </ul>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-slate-500">Später ändern: einzelne Einträge in der jeweiligen Liste über „aktiv“ deaktivieren – gelöscht wird nie.</p>
      {edit && <div className="mt-3 flex flex-wrap items-center gap-2"><Btn icon={<LuCheck />} variant="success" disabled={busy || nNew === 0} onClick={() => void run()} data-testid="pack-apply">Prüfen &amp; Übernehmen ({nNew} neu)</Btn>{nNew === 0 && <span className="text-xs text-slate-500">Mit dieser Auswahl ändert sich nichts.</span>}</div>}
      {res && <div className="mt-3" data-testid="pack-result"><Notice kind="ok">Paket {def.label}: {res.created} neu angelegt, {res.skipped_existing} schon vorhanden, {res.skipped_module} wegen ausgeschaltetem Modul übersprungen.</Notice></div>}
    </Card>
  );
}

function PackAssistant() {
  return (
    <Card title="So arbeiten die Pakete" icon={<LuSparkles />}>
      <ul className="list-disc space-y-1.5 pl-5 text-xs text-slate-600">
        <li>Vorschau zeigt je Eintrag: <b>neu</b>, <b>vorhanden</b> (auch bei anderer Schreibweise oder früherem Namen) oder <b>Modul aus</b>.</li>
        <li>Einzelne neue Einträge lassen sich vor dem Übernehmen abwählen.</li>
        <li>Ein zweiter Lauf legt nichts mehr an.</li>
        <li>Jeder Lauf steht mit Zahlen im Audit-Trail.</li>
      </ul>
    </Card>
  );
}
