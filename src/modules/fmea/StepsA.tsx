import { useState } from 'react';
import { LuBoxes, LuCalendarDays, LuGitBranch, LuPlus, LuSave, LuTrash2, LuUsers, LuWorkflow } from 'react-icons/lu';
import { TEAM_ROLE_LABEL, type FmeaNode, type TeamRole } from '../../types';
import { act, useStore } from '../../lib/store';
import { useOfficialDefects } from '../../lib/useOfficial';
import { SCOPE_SOURCES, STRUCT_KINDS } from '../../lib/fmeaLogic';
import { uid, fmtDate, todayISO } from '../../lib/util';
import { toast } from '../../lib/toast';
import { Btn, Card, Empty, Notice, SelectField, TextField } from '../../components/ui';
import { ArticlePicker } from '../../components/ArticlePicker';
import { hitLabel, refForText } from '../../lib/articles';
import { Chip, useDocCtx } from './shared';
import { defectTypeLabel } from '../../lib/picklists';

// ===== Schritt 1: Betrachtungsumfang, Team, Sitzungen =====
export function Step1({ id }: { id: string }) {
  const { doc, locked } = useDocCtx(id);
  const reports = useStore((s) => s.reports);
  const defects = useOfficialDefects();
  const sc = doc.scope;
  const setScope = (p: Partial<typeof sc>, text?: string) => act.updateDoc(id, { scope: { ...sc, ...p } }, text);
  const topTypes = Object.entries(defects.reduce<Record<string, number>>((m, d) => { const t = defectTypeLabel(d); m[t] = (m[t] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const [nm, setNm] = useState({ name: '', fn: '', role: 'experte' as TeamRole });
  const mods = doc.team.filter((m) => m.role === 'moderator').length;
  const pl = doc.team.filter((m) => m.role === 'projektleiter').length;

  return (
    <>
      <Card title="Betrachtungsumfang" icon={<LuWorkflow />}>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="md:col-span-2"><TextField label="Ziel der FMEA: Was genau wird analysiert?" required multiline rows={2} value={sc.goal} disabled={locked} onCommit={(v) => setScope({ goal: v }, 'Betrachtungsumfang – Ziel aktualisiert')} hint="Konkret: Produkt/Prozess, Zweck, Anlass (neu / geändert / Reklamation)." /></div>
          <TextField label="Im Umfang (Bestandteil der FMEA)" multiline rows={2} value={sc.inScope} disabled={locked} onCommit={(v) => setScope({ inScope: v }, 'Betrachtungsumfang – „Im Umfang“ aktualisiert')} />
          <TextField label="Nicht im Umfang (Abgrenzung)" multiline rows={2} value={sc.outScope} disabled={locked} onCommit={(v) => setScope({ outScope: v }, 'Betrachtungsumfang – „Nicht im Umfang“ aktualisiert')} />
          <TextField label="Kunde / Abnehmer" value={sc.customer} disabled={locked} onCommit={(v) => setScope({ customer: v }, 'Kunde aktualisiert')} />
          <ArticlePicker label="Produkt / Prozess / Artikel" includeProducts value={sc.product} articleRef={sc.productRef} disabled={locked} testId="fmea-scope-product"
            onPick={(h) => setScope({ product: hitLabel(h), productRef: h.ref }, `Produkt aus dem Artikelstamm: ${hitLabel(h)}`)} onText={(t) => setScope({ product: t, productRef: refForText(t) }, 'Produkt aktualisiert')} />
          <TextField label="Projektstart" type="date" value={sc.start} disabled={locked} onCommit={(v) => setScope({ start: v }, 'Projektstart aktualisiert')} />
          <TextField label="Geplantes Ende (Zeitplan)" type="date" value={sc.end} disabled={locked} onCommit={(v) => setScope({ end: v }, 'Projektende aktualisiert')} />
        </div>
        <div className="mt-4">
          <div className="mb-1.5 text-xs font-semibold text-slate-700">Quellen für den Betrachtungsumfang</div>
          <div className="flex flex-wrap gap-2">
            {SCOPE_SOURCES.map((s) => <Chip key={s} disabled={locked} on={sc.sources.includes(s)} onClick={() => setScope({ sources: sc.sources.includes(s) ? sc.sources.filter((x) => x !== s) : [...sc.sources, s] }, `Quelle ${sc.sources.includes(s) ? 'entfernt' : 'ergänzt'}: ${s}`)}>{s}</Chip>)}
          </div>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <TextField label="Lessons Learned / bewährte Verfahren" multiline rows={3} value={sc.lessons} disabled={locked} onCommit={(v) => setScope({ lessons: v }, 'Lessons Learned aktualisiert')} />
          <div>
            <div className="mb-1.5 text-xs font-semibold text-slate-700">Verknüpfte 8D-Reports (Qualitätshistorie)</div>
            <div className="flex flex-wrap gap-2">
              {reports.map((r) => <Chip key={r.id} disabled={locked} on={sc.sourceReportIds.includes(r.id)} onClick={() => setScope({ sourceReportIds: sc.sourceReportIds.includes(r.id) ? sc.sourceReportIds.filter((x) => x !== r.id) : [...sc.sourceReportIds, r.id] }, `8D ${r.nr} ${sc.sourceReportIds.includes(r.id) ? 'als Quelle entfernt' : 'als Quelle verknüpft'}`)}>{r.nr}</Chip>)}
              {!reports.length && <span className="text-xs text-slate-500">Noch keine 8D-Reports.</span>}
            </div>
            {topTypes.length > 0 && <p className="mt-2 text-[11px] text-slate-500">Häufigste Fehlerarten aus den Meldungen: {topTypes.map(([k, n]) => `${k} (${n})`).join(', ')} – im Schritt „Fehleranalyse“ als Vorschlag verfügbar.</p>}
          </div>
        </div>
      </Card>

      <Card title="FMEA-Team" icon={<LuUsers />} right={<span className="text-xs text-slate-500">{doc.team.length} Personen · empfohlen max. 8</span>}>
        <div className="mb-3 flex flex-wrap gap-2 text-xs">
          <span className={'rounded-full px-2.5 py-1 font-semibold ' + (mods ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700')}>{mods ? '✓' : '✗'} Moderator:in</span>
          <span className={'rounded-full px-2.5 py-1 font-semibold ' + (pl ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700')}>{pl ? '✓' : '✗'} Projektleiter:in</span>
          <span className={'rounded-full px-2.5 py-1 font-semibold ' + (doc.team.length > 1 ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700')}>{doc.team.length > 1 ? '✓' : '✗'} interdisziplinär (≥ 2)</span>
        </div>
        <ul className="space-y-2">
          {doc.team.map((m) => (
            <li key={m.id} data-member={m.name} className="grid items-end gap-2 rounded-2xl bg-slate-50 p-3 md:grid-cols-[1fr_1fr_180px_auto]">
              <TextField label="Name" value={m.name} disabled={locked} onCommit={(v) => act.updateDoc(id, { team: doc.team.map((x) => (x.id === m.id ? { ...x, name: v } : x)) }, `Team: Name „${m.name}“ → „${v}“`)} />
              <TextField label="Funktion / Bereich" value={m.fn} disabled={locked} onCommit={(v) => act.updateDoc(id, { team: doc.team.map((x) => (x.id === m.id ? { ...x, fn: v } : x)) }, `Team: Funktion von ${m.name} → „${v}“`)} />
              <SelectField label="Rolle" value={m.role} disabled={locked} options={Object.entries(TEAM_ROLE_LABEL).map(([value, label]) => ({ value, label }))} onCommit={(v) => act.updateDoc(id, { team: doc.team.map((x) => (x.id === m.id ? { ...x, role: v as TeamRole } : x)) }, `Team: Rolle von ${m.name} → ${TEAM_ROLE_LABEL[v as TeamRole]}`)} />
              {!locked && <button type="button" aria-label={`${m.name} entfernen`} onClick={() => act.updateDoc(id, { team: doc.team.filter((x) => x.id !== m.id) }, `Team: ${m.name} entfernt`)} className="rounded-full p-2 text-slate-500 hover:bg-red-50 hover:text-red-600"><LuTrash2 /></button>}
            </li>
          ))}
        </ul>
        {!locked && (
          <div className="mt-3 grid items-end gap-2 md:grid-cols-[1fr_1fr_180px_auto]">
            <TextField label="Neue Person – Name" value={nm.name} onChange={(v) => setNm({ ...nm, name: v })} />
            <TextField label="Funktion / Bereich" value={nm.fn} onChange={(v) => setNm({ ...nm, fn: v })} />
            <SelectField label="Rolle" value={nm.role} options={Object.entries(TEAM_ROLE_LABEL).map(([value, label]) => ({ value, label }))} onChange={(v) => setNm({ ...nm, role: v as TeamRole })} />
            <Btn icon={<LuPlus />} data-testid="add-member" disabled={!nm.name.trim()} onClick={() => { act.updateDoc(id, { team: [...doc.team, { id: uid(), name: nm.name.trim(), fn: nm.fn.trim(), role: nm.role }] }, `Team: ${nm.name.trim()} als ${TEAM_ROLE_LABEL[nm.role]} aufgenommen`); setNm({ name: '', fn: '', role: 'experte' }); }}>Hinzufügen</Btn>
          </div>
        )}
        <p className="mt-3 text-[11px] text-slate-500">Moderator:in: wendet Methoden an, leitet den Workshop, dokumentiert. Projektleiter:in: plant Workshops, ist ergebnisverantwortlich, steuert Maßnahmen. Fachexperten und ggf. Lieferanten/Kunden bringen das Wissen ein.</p>
      </Card>

      <Card title="Teamsitzungen (Workshop-Protokolle)" icon={<LuCalendarDays />} right={!locked && <Btn small variant="soft" icon={<LuPlus />} data-testid="add-meeting" onClick={() => act.updateDoc(id, { meetings: [...doc.meetings, { id: uid(), date: todayISO(), topic: 'Workshop', attendees: doc.team.map((m) => m.id), notes: '', decisions: '' }] }, 'Teamsitzung angelegt')}>Sitzung anlegen</Btn>}>
        {doc.meetings.length === 0 ? <Empty>Noch keine Sitzungen protokolliert. Jede Teambesprechung mit Teilnehmern und Entscheidungen festhalten – das ist Teil des Nachweises.</Empty> : (
          <ul className="space-y-3">
            {doc.meetings.slice().reverse().map((m) => {
              const upd = (p: Partial<typeof m>, t: string) => act.updateDoc(id, { meetings: doc.meetings.map((x) => (x.id === m.id ? { ...x, ...p } : x)) }, t);
              return (
                <li key={m.id} className="rounded-2xl bg-slate-50 p-3">
                  <div className="grid gap-2 md:grid-cols-[150px_1fr]">
                    <TextField label="Datum" type="date" value={m.date} disabled={locked} onCommit={(v) => upd({ date: v }, `Sitzung ${fmtDate(m.date)}: Datum → ${fmtDate(v)}`)} />
                    <TextField label="Thema" value={m.topic} disabled={locked} onCommit={(v) => upd({ topic: v }, `Sitzung ${fmtDate(m.date)}: Thema → „${v}“`)} />
                  </div>
                  <div className="my-2 flex flex-wrap gap-1.5">
                    {doc.team.map((t) => <Chip key={t.id} disabled={locked} on={m.attendees.includes(t.id)} onClick={() => upd({ attendees: m.attendees.includes(t.id) ? m.attendees.filter((x) => x !== t.id) : [...m.attendees, t.id] }, `Sitzung ${fmtDate(m.date)}: Teilnahme ${t.name} ${m.attendees.includes(t.id) ? 'entfernt' : 'vermerkt'}`)}>{t.name}</Chip>)}
                  </div>
                  <div className="grid gap-2 md:grid-cols-2">
                    <TextField label="Besprochen / Notizen" multiline rows={2} value={m.notes} disabled={locked} onCommit={(v) => upd({ notes: v }, `Sitzung ${fmtDate(m.date)}: Notizen aktualisiert`)} />
                    <TextField label="Entscheidungen / Aufgaben" multiline rows={2} value={m.decisions} disabled={locked} onCommit={(v) => upd({ decisions: v }, `Sitzung ${fmtDate(m.date)}: Entscheidungen aktualisiert`)} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}

// ===== Schritt 2: Strukturanalyse =====
const depthOf = (nodes: FmeaNode[], n: FmeaNode) => { let d = 0; let p = n.parentId; while (p && d < 6) { d++; p = nodes.find((x) => x.id === p)?.parentId ?? null; } return d; };
const ordered = (nodes: FmeaNode[], parent: string | null = null): FmeaNode[] => nodes.filter((n) => n.parentId === parent).flatMap((n) => [n, ...ordered(nodes, n.id)]);

export function Step2({ id }: { id: string }) {
  const { doc, locked } = useDocCtx(id);
  const blocks = useStore((s) => s.fmeaBlocks);
  const docs = useStore((s) => s.fmeaDocs);
  const [nn, setNn] = useState({ name: '', parent: '', kind: '' });
  const [blk, setBlk] = useState({ id: '', parent: '' });
  const [imp, setImp] = useState({ doc: '', node: '', parent: '' });
  const [save, setSave] = useState<{ node: string; name: string; cat: string } | null>(null);
  const kinds = STRUCT_KINDS[doc.type];
  const list = ordered(doc.nodes);
  const otherDocs = docs.filter((d) => d.id !== id && d.nodes.length);
  const impDoc = docs.find((d) => d.id === imp.doc);
  const nodeOpts = [{ value: '', label: '– Wurzel (oberste Ebene) –' }, ...list.map((n) => ({ value: n.id, label: '  '.repeat(depthOf(doc.nodes, n)) + n.name }))];
  const typeBlocks = blocks.filter((b) => b.type === doc.type);

  return (
    <>
      <Card title="Strukturbaum" icon={<LuGitBranch />} right={<span className="text-xs text-slate-500">{doc.nodes.length} Elemente</span>}>
        <p className="mb-3 text-xs text-slate-600">{doc.type === 'pfmea' ? 'Prozess → Prozessschritte → Ursachenelemente (Mensch, Maschine, Material, Mitwelt). Jedes Element kommt nur einmal vor.' : 'System → Subsysteme/Baugruppen → Komponenten. Jedes Systemelement kommt nur einmal vor.'}</p>
        {list.length === 0 ? <Empty>Noch keine Strukturelemente. Unten das erste Element anlegen oder einen Baustein einfügen.</Empty> : (
          <ul className="space-y-1.5" data-testid="struct-tree">
            {list.map((n) => {
              const d = depthOf(doc.nodes, n);
              return (
                <li key={n.id} data-node={n.name} style={{ marginLeft: d * 22 }} className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2">
                  <span className={'h-2.5 w-2.5 rounded-full ' + (d === 0 ? 'bg-brand-700' : d === 1 ? 'bg-brand-500' : 'bg-brand-300')} />
                  <div className="min-w-[160px] flex-1"><TextField label="" value={n.name} disabled={locked} onCommit={(v) => act.updateDoc(id, { nodes: doc.nodes.map((x) => (x.id === n.id ? { ...x, name: v } : x)) }, `Struktur: „${n.name}“ umbenannt in „${v}“`)} /></div>
                  <select aria-label="Elementart" disabled={locked} value={n.kind} onChange={(e) => act.updateDoc(id, { nodes: doc.nodes.map((x) => (x.id === n.id ? { ...x, kind: e.target.value } : x)) }, `Struktur: Art von „${n.name}“ → ${e.target.value}`)} className="rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs">
                    {[...new Set([...kinds, n.kind])].map((k) => <option key={k}>{k}</option>)}
                  </select>
                  {!locked && <button type="button" title="Als Baustein speichern" aria-label={`${n.name} als Baustein speichern`} onClick={() => setSave({ node: n.id, name: n.name, cat: '' })} className="rounded-full p-2 text-slate-500 hover:bg-brand-50 hover:text-brand-700"><LuBoxes /></button>}
                  {!locked && <button type="button" aria-label={`${n.name} entfernen`} onClick={() => { if (confirm(`„${n.name}“ samt untergeordneten Elementen und Funktionen entfernen?`)) act.removeNode(id, n.id); }} className="rounded-full p-2 text-slate-500 hover:bg-red-50 hover:text-red-600"><LuTrash2 /></button>}
                </li>
              );
            })}
          </ul>
        )}
        {save && (
          <div className="mt-3 grid items-end gap-2 rounded-2xl bg-brand-50 p-3 md:grid-cols-[1fr_1fr_auto_auto]">
            <TextField label="Name des Bausteins" value={save.name} onChange={(v) => setSave({ ...save, name: v })} />
            <TextField label="Kategorie" value={save.cat} placeholder="z. B. Montage" onChange={(v) => setSave({ ...save, cat: v })} />
            <Btn icon={<LuSave />} onClick={() => { act.saveAsBlock(id, save.node, save.name, save.cat); toast('Baustein in der Bibliothek gespeichert.'); setSave(null); }}>Speichern</Btn>
            <Btn variant="secondary" onClick={() => setSave(null)}>Abbrechen</Btn>
          </div>
        )}
        {!locked && (
          <div className="mt-4 grid items-end gap-2 md:grid-cols-[1fr_1fr_1fr_auto]">
            <TextField label="Neues Element – Name" value={nn.name} onChange={(v) => setNn({ ...nn, name: v })} placeholder={doc.type === 'pfmea' ? 'z. B. Schweißen Halter' : 'z. B. Getriebe'} />
            <SelectField label="Untergeordnet unter" value={nn.parent} placeholder="– Wurzel –" options={nodeOpts.slice(1)} onChange={(v) => setNn({ ...nn, parent: v })} />
            <SelectField label="Art" value={nn.kind} placeholder={kinds[Math.min(1, kinds.length - 1)]} options={kinds} onChange={(v) => setNn({ ...nn, kind: v })} />
            <Btn icon={<LuPlus />} data-testid="add-node" disabled={!nn.name.trim()} onClick={() => {
              const kind = nn.kind || (nn.parent ? kinds[Math.min(2, kinds.length - 1)] : kinds[0]);
              act.updateDoc(id, { nodes: [...doc.nodes, { id: uid(), parentId: nn.parent || null, name: nn.name.trim(), kind }] }, `Struktur: „${nn.name.trim()}“ (${kind}) angelegt`); setNn({ name: '', parent: '', kind: '' });
            }}>Anlegen</Btn>
          </div>
        )}
      </Card>

      {!locked && (
        <Card title="Bausteine & Zusammenführen" icon={<LuBoxes />}>
          <p className="mb-3 text-xs text-slate-600">Bewährte Prozessschritte/Komponenten samt Funktionen und Fehlerketten aus der Bibliothek einfügen – oder Elemente aus einer anderen FMEA übernehmen. Übernommene Bewertungen sind Vorschläge und müssen im Team geprüft werden.</p>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-2 rounded-2xl bg-slate-50 p-3">
              <div className="text-xs font-bold text-slate-700">Aus der Bausteinbibliothek</div>
              <SelectField label="Baustein" value={blk.id} options={typeBlocks.map((b) => ({ value: b.id, label: `${b.name} · ${b.category} (${b.chains.length} Fehlerketten)` }))} onChange={(v) => setBlk({ ...blk, id: v })} />
              <SelectField label="Einfügen unter" value={blk.parent} placeholder="– Wurzel –" options={nodeOpts.slice(1)} onChange={(v) => setBlk({ ...blk, parent: v })} />
              {blk.id && <p className="text-[11px] text-slate-500">{typeBlocks.find((b) => b.id === blk.id)?.description}</p>}
              <Btn data-testid="insert-block" disabled={!blk.id} icon={<LuPlus />} onClick={() => { act.insertBlock(id, blk.id, blk.parent || null); toast('Baustein eingefügt – bitte Bewertungen im Team prüfen.'); setBlk({ id: '', parent: '' }); }}>Baustein einfügen</Btn>
            </div>
            <div className="space-y-2 rounded-2xl bg-slate-50 p-3">
              <div className="text-xs font-bold text-slate-700">Aus einer anderen FMEA übernehmen</div>
              <SelectField label="Quell-FMEA" value={imp.doc} options={otherDocs.map((d) => ({ value: d.id, label: `${d.nr} · ${d.title}` }))} onChange={(v) => setImp({ doc: v, node: '', parent: '' })} />
              <SelectField label="Strukturelement" value={imp.node} options={(impDoc?.nodes ?? []).map((n) => ({ value: n.id, label: n.name }))} onChange={(v) => setImp({ ...imp, node: v })} />
              <Btn variant="secondary" disabled={!imp.node} icon={<LuPlus />} onClick={() => { act.importNode(imp.doc, imp.node, id); toast('Element samt Fehlerketten übernommen.'); setImp({ doc: '', node: '', parent: '' }); }}>Übernehmen</Btn>
            </div>
          </div>
        </Card>
      )}
      {doc.nodes.length < 2 && <Notice kind="info">Für die Freigabe werden mindestens zwei Strukturelemente benötigt.</Notice>}
    </>
  );
}

// ===== Schritt 3: Funktionsanalyse =====
export function Step3({ id }: { id: string }) {
  const { doc, locked } = useDocCtx(id);
  const [nf, setNf] = useState<Record<string, { text: string; req: string }>>({});
  if (!doc.nodes.length) return <Empty>Zuerst im Schritt „Strukturanalyse“ Elemente anlegen.</Empty>;
  return (
    <>
      <Notice kind="info">Funktion = „Wozu ist das Element vorgesehen?“ – als <b>Substantiv + Verb im Infinitiv</b> (z. B. „Loch bohren“, „Klebstoff auftragen“). Die Anforderung beschreibt die messbare Leistung (Maß, Toleranz, Zeit).</Notice>
      {ordered(doc.nodes).map((n) => {
        const fns = doc.functions.filter((f) => f.nodeId === n.id);
        const cur = nf[n.id] ?? { text: '', req: '' };
        return (
          <Card key={n.id} title={n.name} icon={<span className="text-[10px] font-bold uppercase text-slate-500">{n.kind}</span>} right={<span className={'rounded-full px-2 py-0.5 text-[11px] font-semibold ' + (fns.length ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800')}>{fns.length} Funktion(en)</span>}>
            <ul className="space-y-2">
              {fns.map((f) => (
                <li key={f.id} className="grid items-end gap-2 rounded-2xl bg-slate-50 p-3 md:grid-cols-[1fr_1fr_auto]">
                  <TextField label="Funktion" value={f.text} disabled={locked} onCommit={(v) => act.updateDoc(id, { functions: doc.functions.map((x) => (x.id === f.id ? { ...x, text: v } : x)) }, `Funktion „${f.text}“ → „${v}“ (${n.name})`)} error={f.text.trim() && !f.text.trim().includes(' ') ? 'Besser: Substantiv + Verb (z. B. „Loch bohren“)' : undefined} />
                  <TextField label="Anforderung / Merkmal (messbar)" value={f.requirement} disabled={locked} onCommit={(v) => act.updateDoc(id, { functions: doc.functions.map((x) => (x.id === f.id ? { ...x, requirement: v } : x)) }, `Anforderung zu „${f.text}“ aktualisiert`)} />
                  {!locked && <button type="button" aria-label="Funktion entfernen" onClick={() => act.updateDoc(id, { functions: doc.functions.filter((x) => x.id !== f.id) }, `Funktion entfernt: „${f.text}“ (${n.name})`)} className="rounded-full p-2 text-slate-500 hover:bg-red-50 hover:text-red-600"><LuTrash2 /></button>}
                </li>
              ))}
            </ul>
            {!locked && (
              <div className="mt-3 grid items-end gap-2 md:grid-cols-[1fr_1fr_auto]">
                <TextField label="Neue Funktion" value={cur.text} placeholder="z. B. Schraube anziehen" onChange={(v) => setNf({ ...nf, [n.id]: { ...cur, text: v } })} />
                <TextField label="Anforderung" value={cur.req} placeholder="z. B. 8 Nm ±10 %" onChange={(v) => setNf({ ...nf, [n.id]: { ...cur, req: v } })} />
                <Btn icon={<LuPlus />} disabled={!cur.text.trim()} data-testid={`add-fn-${n.name}`} onClick={() => { act.updateDoc(id, { functions: [...doc.functions, { id: uid(), nodeId: n.id, text: cur.text.trim(), requirement: cur.req.trim() }] }, `Funktion „${cur.text.trim()}“ zu ${n.name} angelegt`); setNf({ ...nf, [n.id]: { text: '', req: '' } }); }}>Anlegen</Btn>
              </div>
            )}
          </Card>
        );
      })}
    </>
  );
}
