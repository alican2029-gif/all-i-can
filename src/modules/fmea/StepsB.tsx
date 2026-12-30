import { useMemo, useState } from 'react';
import { PersonField } from '../../components/PersonField';
import { LuNetwork, LuPlus, LuTrash2, LuTriangleAlert, LuBookOpen, LuTrendingDown } from 'react-icons/lu';
import { ACTION_LABEL, type ActionStatus, type FmeaRow } from '../../types';
import { act, useStore } from '../../lib/store';
import { useOfficialDefects } from '../../lib/useOfficial';
import { AP_LABEL, AP_RULE, CATALOG, CAUSE_ELEMENTS, apOf, badWord, hasMeasure, needsAction, rowAp, rowAp2, type AP } from '../../lib/fmeaLogic';
import { cx, fmtDate } from '../../lib/util';
import { toast } from '../../lib/toast';
import { Btn, Card, Collapsible, Empty, Notice, SelectField, TextField } from '../../components/ui';
import { APBadge, Rating, RuleHelp, Seg, useDocCtx } from './shared';
import { defectTypeLabel } from '../../lib/picklists';
import { MemoryCard, type MemoryApply, type MemoryPot } from '../../components/MemoryCard';
import { queryOfFmeaRow } from '../../lib/memoryLogic';
import { FailureKindChip, FailureKindPicker, RowSources } from './FailureKindAndSources';
import { GapList, RowBridge } from '../../components/Bridge';

/** „Das wissen wir schon“ an einer Fehlerkette: Übernehmen schreibt nur per Klick in das passende Feld */
const joinText = (cur: string | undefined, add: string) => (cur?.trim() ? `${cur.trim()}; ${add}` : add);
function RowMemory({ f, doc, locked, pots }: { f: FmeaRow; doc: ReturnType<typeof useDocCtx>['doc']; locked: boolean; pots: MemoryPot[] }) {
  const apply = (a: MemoryApply) => {
    if (a.kind === 'a') { act.updateFmea(f.id, { a: a.value }); toast(`${f.nr}: Auftreten A ${f.a} → ${a.value} übernommen – bitte im Team bestätigen.`); }
    else if (a.kind === 'cause') { act.updateFmea(f.id, { cause: joinText(f.cause, a.text) }); toast(`${f.nr}: Ursache übernommen.`); }
    else if (a.kind === 'failureMode') { act.updateFmea(f.id, { failureMode: joinText(f.failureMode, a.text) }); toast(`${f.nr}: Fehlerart übernommen${f.failureMode?.trim() ? ' (an den bestehenden Text angehängt)' : ''}.`); }
    else { act.updateFmea(f.id, { measure: joinText(f.measure, a.text) }); toast(`${f.nr}: Maßnahme übernommen – bitte Verantwortlichen und Termin ergänzen.`); }
  };
  return <MemoryCard query={queryOfFmeaRow(f, doc)} articleText={doc.scope?.product} pots={pots} locked={locked} lockedReason="Die FMEA ist gesperrt oder freigegeben – Änderungen nur über eine neue Revision." onApply={apply} tid={`memory-${f.nr}`} />;
}

// ===== Schritt 4: Fehleranalyse =====
function Chain({ f, locked }: { f: FmeaRow; locked: boolean }) {
  const { doc } = useDocCtx(f.docId);
  const upd = (p: Partial<FmeaRow>) => act.updateFmea(f.id, p);
  const fns = doc.functions.filter((x) => x.nodeId === f.nodeId);
  const bw = badWord(f.cause);
  const base = useStore((s) => (f.baseRowId ? s.fmea.find((x) => x.id === f.baseRowId) : undefined));
  const stale = base && (base.rev ?? 1) > (f.baseRev ?? 1);
  return (
    <article data-chain={f.nr} className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-sm font-extrabold text-brand-800">{f.nr}</span>
        {f.sourceReportId && <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-semibold text-brand-700">aus 8D</span>}
        <FailureKindChip kind={f.failureKind} />
        {f.blockId && <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700">aus Baustein</span>}
        {f.baseRowId && <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">Variante</span>}
        {stale && <span className="inline-flex items-center gap-2 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">Familie aktualisiert (Rev {f.baseRev ?? 1} → {base!.rev ?? 1}){!locked && <button type="button" data-testid={`sync-${f.nr}`} className="underline" onClick={() => { act.syncRowFromFamily(f.id); toast('Von Familie übernommen.'); }}>übernehmen</button>}</span>}
        {!locked && <button type="button" aria-label={`${f.nr} entfernen`} onClick={() => act.removeFmea(f.id)} className="ml-auto rounded-full p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"><LuTrash2 /></button>}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <SelectField label="Strukturelement (Prozessschritt / Komponente)" value={f.nodeId ?? ''} disabled={locked} options={doc.nodes.map((n) => ({ value: n.id, label: n.name }))} onCommit={(v) => upd({ nodeId: v || null, functionId: null })} />
        <SelectField label="Funktion" value={f.functionId ?? ''} disabled={locked || !f.nodeId} options={fns.map((x) => ({ value: x.id, label: x.text }))} placeholder={fns.length ? '– Funktion wählen –' : 'erst Funktion im Schritt 3 anlegen'} onCommit={(v) => upd({ functionId: v || null })} />
        <TextField label="Fehlerart (wie kann die Funktion nicht erfüllt werden?)" required value={f.failureMode ?? ''} disabled={locked} onCommit={(v) => upd({ failureMode: v })} placeholder="z. B. Loch zu tief" />
        <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
          <TextField label="Fehlerursache (warum tritt die Fehlerart auf?)" required value={f.cause} disabled={locked} onCommit={(v) => upd({ cause: v })} error={bw ? `„${bw}“ ist zu ungenau – Mechanismus konkret beschreiben` : undefined} />
          <SelectField label="Ursachenelement" value={f.causeElement ?? ''} disabled={locked} options={CAUSE_ELEMENTS} onCommit={(v) => upd({ causeElement: v })} />
        </div>
      </div>
      <div className="mt-3"><FailureKindPicker f={f} locked={locked} /></div>
      <div className="mt-3"><RowMemory f={f} doc={doc} locked={locked} pots={['ursache', 'lessons']} /></div>
      <div className="mt-3 rounded-2xl bg-slate-50 p-3">
        <div className="mb-2 text-xs font-bold text-slate-700">Fehlerfolgen <span className="font-normal text-slate-500">– aus Sicht von:</span></div>
        <div className="grid gap-3 md:grid-cols-3">
          <TextField label="Eigenes Werk" multiline rows={2} value={f.effectOwn ?? ''} disabled={locked} onCommit={(v) => upd({ effectOwn: v })} placeholder="Ausschuss, Nacharbeit, Stillstand …" />
          <TextField label="Beliefertes Werk / Kunde" multiline rows={2} value={f.effectCustomer ?? ''} disabled={locked} onCommit={(v) => upd({ effectCustomer: v })} placeholder="Montage nicht möglich, Reklamation …" />
          <TextField label="Endnutzer" multiline rows={2} value={f.effectUser ?? ''} disabled={locked} onCommit={(v) => upd({ effectUser: v })} placeholder="Geräusch, Funktionsausfall, Sicherheit …" />
        </div>
      </div>
      <RowSources f={f} locked={locked} />
    </article>
  );
}

export function Step4({ id }: { id: string }) {
  const { doc, rows, locked } = useDocCtx(id);
  const defects = useOfficialDefects();
  const [view, setView] = useState<'ketten' | 'netz'>('ketten');
  const [nodeSel, setNodeSel] = useState('');
  const top = useMemo(() => Object.entries(defects.reduce<Record<string, number>>((m, d) => { const t = defectTypeLabel(d); m[t] = (m[t] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 5), [defects]);

  const add = (failureMode = '') => {
    if (!doc.nodes.length) { toast('Bitte zuerst im Schritt 2 ein Strukturelement anlegen.', 'warn'); return; }
    const nodeId = nodeSel || doc.nodes.find((n) => n.parentId)?.id || doc.nodes[0].id;
    const fn = doc.functions.find((f) => f.nodeId === nodeId);
    act.addFmea({ docId: id, nodeId, functionId: fn?.id ?? null, failureMode });
    toast('Neue Fehlerkette angelegt.');
  };

  const groups = useMemo(() => {
    const m = new Map<string, FmeaRow[]>();
    rows.forEach((r) => { const k = `${r.nodeId ?? ''}|${(r.failureMode ?? '').trim().toLowerCase()}`; m.set(k, [...(m.get(k) ?? []), r]); });
    return [...m.values()];
  }, [rows]);

  return (
    <>
      <Notice kind="info">Fehlerkette: <b>Fehlerfolge ← Fehlerart ← Fehlerursache</b>. Zu jeder Funktion mindestens eine Fehlerart (Funktionsverlust, eingeschränkt, verzögert, unbeabsichtigt …) und jede Ursache einzeln beschreiben (Ishikawa 4M: Mensch, Maschine, Material, Mitwelt).</Notice>
      <div className="no-print flex flex-wrap items-center gap-3">
        <Seg value={view} onChange={setView} items={[{ v: 'ketten', label: 'Fehlerketten' }, { v: 'netz', label: <span className="inline-flex items-center gap-1"><LuNetwork /> Fehlernetz</span> }]} />
        {!locked && (
          <>
            <select aria-label="Strukturelement für neue Kette" value={nodeSel} onChange={(e) => setNodeSel(e.target.value)} className="rounded-full border border-slate-200 bg-white px-3 py-2 text-xs">
              <option value="">Strukturelement wählen …</option>
              {doc.nodes.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
            </select>
            <Btn icon={<LuPlus />} data-testid="add-chain" onClick={() => add()}>Neue Fehlerkette</Btn>
          </>
        )}
      </div>
      {!locked && top.length > 0 && (
        <div className="no-print flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-slate-600">Häufige Fehler aus den Meldungen (Pareto):</span>
          {top.map(([k, n]) => <button key={k} type="button" onClick={() => add(k)} className="rounded-full bg-amber-50 px-3 py-1.5 font-semibold text-amber-900 ring-1 ring-amber-200 hover:bg-amber-100">+ {k} ({n})</button>)}
        </div>
      )}
      {rows.length === 0 ? <Empty>Noch keine Fehlerketten. Mit „Neue Fehlerkette“ beginnen oder einen Baustein im Schritt 2 einfügen.</Empty> : view === 'ketten' ? (
        <div className="space-y-3">{rows.map((f) => <Chain key={f.id} f={f} locked={locked} />)}</div>
      ) : (
        <div className="space-y-3" data-testid="fehlernetz">
          {groups.map((g, i) => {
            const node = doc.nodes.find((n) => n.id === g[0].nodeId);
            const fn = doc.functions.find((f) => f.id === g[0].functionId);
            const effects = [...new Set(g.flatMap((r) => [r.effectOwn, r.effectCustomer, r.effectUser]).filter(Boolean))] as string[];
            return (
              <div key={i} className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="mb-2 text-[11px] font-semibold text-slate-500">{node?.name ?? '–'}{fn ? ` · ${fn.text}` : ''}</div>
                <div className="grid items-stretch gap-3 md:grid-cols-[1fr_auto_1fr_auto_1fr]">
                  <div className="space-y-1.5"><div className="text-[10px] font-bold uppercase text-slate-500">Fehlerfolgen</div>{effects.length ? effects.map((e) => <div key={e} className="rounded-xl bg-red-50 px-2.5 py-1.5 text-xs text-red-900">{e}</div>) : <div className="text-xs text-slate-500">–</div>}</div>
                  <div aria-hidden className="hidden items-center text-slate-300 md:flex">◀</div>
                  <div className="flex flex-col"><div className="text-[10px] font-bold uppercase text-slate-500">Fehlerart</div><div className="mt-1.5 flex flex-1 items-center rounded-xl bg-brand-600 px-3 py-2 text-sm font-bold text-white">{g[0].failureMode || '(ohne Fehlerart)'}</div></div>
                  <div aria-hidden className="hidden items-center text-slate-300 md:flex">◀</div>
                  <div className="space-y-1.5"><div className="text-[10px] font-bold uppercase text-slate-500">Fehlerursachen</div>{g.map((r) => <div key={r.id} className="rounded-xl bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">{r.cause || '(Ursache fehlt)'}{r.causeElement ? <span className="ml-1 text-[10px] text-amber-700">· {r.causeElement}</span> : null}</div>)}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

// ===== Schritt 5: Risikoanalyse =====
function CatalogCard({ id }: { id: string }) {
  const { doc } = useDocCtx(id);
  const [k, setK] = useState<'b' | 'a' | 'e'>('b');
  const cat = CATALOG[doc.type][k];
  return (
    <Card title="Bewertungskataloge (B / A / E)" icon={<LuBookOpen />}>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Seg value={k} onChange={setK} items={[{ v: 'b', label: 'Bedeutung B' }, { v: 'a', label: 'Auftreten A' }, { v: 'e', label: 'Entdeckung E' }]} />
        <span className="text-[11px] text-slate-500">Die Skalen sind in Alltagssprache gehalten und firmenspezifisch zu ergänzen (eigene Beispiele). B = 10: Sicherheit/Gesundheit · B = 9: Gesetz.</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead><tr className="border-b text-slate-500"><th className="w-12 py-1.5">Wert</th><th className="w-28">Bezeichnung</th><th>Kriterium</th></tr></thead>
          <tbody>{cat.map((c) => <tr key={c.n} className="border-b border-slate-100 align-top"><td className="py-1.5 font-extrabold">{c.n}</td><td className="pr-2 font-semibold">{c.label}</td><td>{c.text}</td></tr>)}</tbody>
        </table>
      </div>
    </Card>
  );
}

export function Step5({ id }: { id: string }) {
  const { doc, rows, locked, rule } = useDocCtx(id);
  const apRank: Record<AP, number> = { H: 0, M: 1, L: 2 };
  const sorted = rows.slice().sort((a, b) => apRank[rowAp(a)] - apRank[rowAp(b)] || b.b * b.a * b.e - a.b * a.a * a.e);
  const counts = { H: 0, M: 0, L: 0 } as Record<AP, number>;
  rows.forEach((r) => { counts[rowAp(r)]++; });
  const crit = rows.filter((r) => r.b * r.a * r.e > 100).length;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {(['H', 'M', 'L'] as AP[]).map((k) => <div key={k} className="rounded-3xl border border-black/[0.04] bg-white p-3 text-center shadow-card"><div className="text-2xl font-extrabold"><APBadge ap={k} big /> <span className="ml-1">{counts[k]}</span></div><div className="mt-1 text-[11px] font-semibold uppercase text-slate-500">Priorität {AP_LABEL[k]}</div></div>)}
        <div className={cx('rounded-3xl border p-3 text-center shadow-card', crit ? 'border-red-200 bg-red-50' : 'border-black/[0.04] bg-white')}><div className={cx('text-2xl font-extrabold', crit > 0 && 'text-red-600')}>{crit}</div><div className="mt-1 text-[11px] font-semibold uppercase text-slate-500">RPZ &gt; 100 (nur Zusatzinfo)</div></div>
      </div>
      <Notice kind="info">Die <b>Aufgabenpriorität (AP)</b> ersetzt die RPZ als Entscheidungsgrundlage: Sie gewichtet die Bedeutung stärker. Die klassische RPZ (B × A × E) bleibt als Zusatzinformation sichtbar.</Notice>
      <RuleHelp doc={doc} locked={locked} />
      <GapList docId={id} />
      {rows.length === 0 ? <Empty>Noch keine Fehlerketten zu bewerten. Zuerst Schritt 4 ausfüllen.</Empty> : (
        <div className="space-y-3">
          {sorted.map((f) => {
            const ap = rowAp(f); const rp = f.b * f.a * f.e; const need = needsAction(f);
            const upd = (p: Partial<FmeaRow>) => act.updateFmea(f.id, p);
            return (
              <article key={f.id} data-risk={f.nr} data-ap={ap} className={cx('rounded-3xl border bg-white p-4 shadow-sm', ap === 'H' ? 'border-red-300' : 'border-slate-200')}>
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <span className="text-sm font-extrabold text-brand-800">{f.nr}</span>
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-800">{f.step} – {f.failureMode || <i className="text-slate-500">ohne Fehlerart</i>}</span>
                  <span data-testid="rpz" className={cx('rounded-lg px-2.5 py-1 text-xs font-bold', rp > 100 ? 'bg-red-100 text-red-800' : 'bg-slate-100 text-slate-600')} title="RPZ = B × A × E">RPZ {rp}{rp > 100 && ' ⚠'}</span>
                  <APBadge ap={ap} big />
                </div>
                <p className="mb-3 text-xs text-slate-500">Ursache: {f.cause || '–'} · Folge: {f.effect || '–'}</p>
                <div className="grid gap-3 md:grid-cols-2">
                  <TextField label="Aktuelle Vermeidungsmaßnahme (verhindert die Ursache)" multiline rows={2} value={f.prevention ?? ''} disabled={locked} onCommit={(v) => upd({ prevention: v })} placeholder="z. B. Poka-Yoke, Arbeitsanweisung, Wartungsplan" />
                  <TextField label="Aktuelle Entdeckungsmaßnahme (findet Ursache/Fehlerart)" multiline rows={2} value={f.controls} disabled={locked} onCommit={(v) => upd({ controls: v })} placeholder="z. B. Sichtprüfung mit Grenzmuster, Drehmomentüberwachung" />
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
                  <Rating type={doc.type} k="b" label="B – Bedeutung" value={f.b} disabled={locked} onChange={(n) => upd({ b: n ?? f.b })} />
                  <Rating type={doc.type} k="a" label="A – Auftreten" value={f.a} disabled={locked} onChange={(n) => upd({ a: n ?? f.a })} />
                  <Rating type={doc.type} k="e" label="E – Entdeckung" value={f.e} disabled={locked} onChange={(n) => upd({ e: n ?? f.e })} />
                  <SelectField label="Besonderes Merkmal" value={f.special ?? ''} disabled={locked} placeholder="keines" options={[{ value: 'sicherheit', label: 'Sicherheit / Gesundheit' }, { value: 'gesetz', label: 'Gesetz / Behörde' }, { value: 'kunde', label: 'Kundenspezifisch' }]} onCommit={(v) => upd({ special: v as FmeaRow['special'] })} />
                </div>
                <div className="mt-3"><RowMemory f={f} doc={doc} locked={locked} pots={['haeufigkeit']} /></div>
                <RowBridge f={f} doc={doc} locked={locked} />
                <p className={cx('mt-3 rounded-2xl px-3 py-2 text-xs', ap === 'H' ? 'bg-red-50 text-red-900' : ap === 'M' ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-900')}><b>AP {AP_LABEL[ap]}:</b> {AP_RULE[ap]}{rule === 1 && (f.b >= 9 || f.a >= 9) && ap !== 'H' && <> <b>Bedeutung/Auftreten ≥ 9: Maßnahmen immer planen.</b></>}</p>
                {need && !hasMeasure(f) && (
                  <div className="mt-2"><TextField label="Begründung, warum keine weitere Maßnahme nötig ist (statt Maßnahme in Schritt 6)" multiline rows={2} value={f.justification ?? ''} disabled={locked} onCommit={(v) => upd({ justification: v })} error={!(f.justification ?? '').trim() && 'Maßnahme in Schritt 6 festlegen oder hier begründen'} /></div>
                )}
              </article>
            );
          })}
        </div>
      )}
      <CatalogCard id={id} />
    </>
  );
}

// ===== Schritt 6: Optimierung =====
function Compare({ f }: { f: FmeaRow }) {
  const a1 = rowAp(f), a2 = rowAp2(f);
  const r1 = f.b * f.a * f.e, r2 = f.b2 && f.a2 && f.e2 ? f.b2 * f.a2 * f.e2 : null;
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs">
      <span className="rounded-xl bg-slate-100 px-2.5 py-1.5">Vorher: B{f.b} A{f.a} E{f.e} · RPZ {r1} · <APBadge ap={a1} /></span>
      <span className="text-slate-500">→</span>
      <span className={cx('rounded-xl px-2.5 py-1.5', a2 ? 'bg-emerald-50 text-emerald-900' : 'bg-slate-50 text-slate-500')}>{a2 ? <>Nachher: B{f.b2} A{f.a2} E{f.e2} · RPZ {r2} · <APBadge ap={a2} /></> : 'noch nicht neu bewertet'}</span>
      {a2 && r2 !== null && <span className={cx('font-bold', r2 < r1 ? 'text-emerald-700' : 'text-red-600')}>{r2 < r1 ? `−${Math.round((1 - r2 / r1) * 100)} % Risiko` : 'keine Risikoreduktion'}</span>}
    </div>
  );
}

export function Step6({ id }: { id: string }) {
  const { doc, rows, locked } = useDocCtx(id);
  const [flt, setFlt] = useState<'pflicht' | 'alle' | 'offen'>('pflicht');
  const apRank: Record<AP, number> = { H: 0, M: 1, L: 2 };
  const list = rows.filter((r) => (flt === 'alle' ? true : flt === 'pflicht' ? needsAction(r) || hasMeasure(r) : hasMeasure(r) && !['abgeschlossen', 'verworfen'].includes(r.actionStatus ?? 'offen'))).sort((a, b) => apRank[rowAp(a)] - apRank[rowAp(b)]);
  const before = { H: 0, M: 0, L: 0 } as Record<AP, number>; const after = { H: 0, M: 0, L: 0 } as Record<AP, number>;
  rows.forEach((r) => { before[rowAp(r)]++; after[rowAp2(r) ?? rowAp(r)]++; });
  const max = Math.max(1, ...Object.values(before), ...Object.values(after));
  const open = rows.filter((r) => hasMeasure(r) && !['abgeschlossen', 'verworfen'].includes(r.actionStatus ?? 'offen')).length;
  return (
    <>
      <Card title="Risikoreduktion" icon={<LuTrendingDown />} right={<span className="text-xs text-slate-500">{open} Maßnahme(n) offen</span>}>
        <div className="grid grid-cols-3 gap-4" data-testid="reduction">
          {(['H', 'M', 'L'] as AP[]).map((k) => (
            <div key={k} className="text-center">
              <div className="mx-auto flex h-24 items-end justify-center gap-2">
                <div className="w-7 rounded-t-lg bg-slate-300" style={{ height: `${(before[k] / max) * 100}%`, minHeight: before[k] ? 6 : 2 }} title={`Vorher: ${before[k]}`} />
                <div className={cx('w-7 rounded-t-lg', k === 'H' ? 'bg-red-500' : k === 'M' ? 'bg-amber-400' : 'bg-emerald-500')} style={{ height: `${(after[k] / max) * 100}%`, minHeight: after[k] ? 6 : 2 }} title={`Nachher: ${after[k]}`} />
              </div>
              <div className="mt-1.5 text-xs font-bold">AP {AP_LABEL[k]}</div><div className="text-[11px] text-slate-500">{before[k]} → {after[k]}</div>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[11px] text-slate-500">Grau = Ursprungsbewertung (bleibt unverändert), farbig = nach Neubewertung. Maßnahmen müssen konkret, messbar und umsetzbar sein – keine „potenziellen“ Maßnahmen.</p>
      </Card>
      <div className="no-print"><Seg value={flt} onChange={setFlt} items={[{ v: 'pflicht', label: 'Maßnahmenpflicht & vorhandene' }, { v: 'offen', label: 'Offene Maßnahmen' }, { v: 'alle', label: 'Alle Ketten' }]} /></div>
      {list.length === 0 ? <Empty>Keine Fehlerketten in dieser Ansicht.</Empty> : (
        <div className="space-y-3">
          {list.map((f) => {
            const upd = (p: Partial<FmeaRow>) => act.updateFmea(f.id, p);
            const need = needsAction(f) && !hasMeasure(f) && !(f.justification ?? '').trim();
            const st = (f.actionStatus ?? 'offen') as ActionStatus;
            return (
              <article key={f.id} data-opt={f.nr} className={cx('rounded-3xl border bg-white p-4 shadow-sm', need ? 'border-red-300' : 'border-slate-200')}>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className="text-sm font-extrabold text-brand-800">{f.nr}</span><APBadge ap={rowAp(f)} />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-800">{f.step} – {f.failureMode}</span>
                  <span className={cx('rounded-full px-2.5 py-0.5 text-[11px] font-bold', st === 'abgeschlossen' ? 'bg-emerald-100 text-emerald-800' : st === 'verworfen' ? 'bg-slate-200 text-slate-600' : 'bg-amber-100 text-amber-900')}>{ACTION_LABEL[st]}</span>
                </div>
                <p className="mb-2 text-xs text-slate-500">Ursache: {f.cause}</p>
                <div className="mb-2"><RowMemory f={f} doc={doc} locked={locked} pots={['massnahme']} /></div>
                {need && <p className="mb-2 flex items-center gap-1 text-xs font-bold text-red-700"><LuTriangleAlert /> Maßnahmenpflicht: Maßnahme mit Verantwortlichem und Termin festlegen (oder in Schritt 5 begründen).</p>}
                <div className="grid gap-3 rounded-2xl bg-slate-50 p-3 md:grid-cols-[1fr_170px_150px]">
                  <TextField label="Maßnahme (verbessert Auftreten und/oder Entdeckung)" value={f.measure} disabled={locked} onCommit={(v) => upd({ measure: v })} />
                  <PersonField label="Verantwortlich" value={f.owner} disabled={locked} onCommit={(v) => upd({ owner: v })} />
                  <TextField label="Termin" type="date" value={f.due} disabled={locked} onCommit={(v) => upd({ due: v })} />
                  <SelectField label="Status" value={st} disabled={locked || !hasMeasure(f)} placeholder="" options={Object.entries(ACTION_LABEL).map(([value, label]) => ({ value, label }))} onCommit={(v) => upd({ actionStatus: v as ActionStatus })} />
                  <TextField label="Umgesetzt am" type="date" value={f.doneDate ?? ''} disabled={locked || !hasMeasure(f)} onCommit={(v) => upd({ doneDate: v })} />
                  <div className="self-end text-[11px] text-slate-500">{hasMeasure(f) ? <>Im Maßnahmen-Cockpit sichtbar (Frist {fmtDate(f.due)}).</> : 'Erscheint nach vollständiger Eingabe im Cockpit.'}</div>
                </div>
                {hasMeasure(f) && (
                  <div className="mt-3 space-y-3 rounded-2xl border border-dashed border-slate-300 p-3">
                    <TextField label="Wirksamkeitsnachweis (Bestätigung der umgesetzten Maßnahme)" multiline rows={2} value={f.evidence ?? ''} disabled={locked} onCommit={(v) => upd({ evidence: v })} placeholder="z. B. Ofenprofil 03/2026 zeigt 12 min Verweilzeit; 0 Fehler in 3 Chargen" />
                    <div className="grid grid-cols-3 gap-3 md:max-w-xl">
                      <Rating type={doc.type} k="b" nullable label="B neu" value={f.b2} disabled={locked} onChange={(n) => upd({ b2: n })} />
                      <Rating type={doc.type} k="a" nullable label="A neu" value={f.a2} disabled={locked} onChange={(n) => upd({ a2: n })} />
                      <Rating type={doc.type} k="e" nullable label="E neu" value={f.e2} disabled={locked} onChange={(n) => upd({ e2: n })} />
                    </div>
                    <Compare f={f} />
                    {f.b2 && f.a2 && f.e2 && apOf(f.b2, f.a2, f.e2, f.ruleVersion ?? 1) === 'H' && <p className="text-xs font-semibold text-red-700">Nach der Neubewertung bleibt die Priorität hoch – weitere Maßnahmen oder Begründung erforderlich.</p>}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
