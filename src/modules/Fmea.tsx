import { useMemo, useState } from 'react';
import { LuBoxes, LuFolderOpen, LuFolderPlus, LuPlus, LuSearch, LuShieldAlert } from 'react-icons/lu';
import { type ArticleRef, type FmeaDoc, type FmeaType } from '../types';
import { ArticlePicker } from '../components/ArticlePicker';
import { hitLabel, refForText } from '../lib/articles';
import { act, useStore } from '../lib/store';
import { usePerm } from '../lib/perm';
import { go, Link } from '../lib/router';
import { rowAp, stepProgress, versionLabel } from '../lib/fmeaLogic';
import { cx, fmtDate } from '../lib/util';
import { toast } from '../lib/toast';
import { ToolFrame } from '../components/ToolFrame';
import { Ampel, Btn, Card, Collapsible, Empty, Hint, LockBanner, SelectField, Stat, TextField } from '../components/ui';
import { FmeaEditor } from './fmea/Editor';
import { FmeaPrint } from './fmea/Print';

const STEPS: [string, string, string] = [
  'Der FMEA-Ordner ordnet alle Risikoanalysen: Projekt → Familien-FMEA → Varianten → Einzel-FMEAs (Prozess und Design). Bausteine aus der Bibliothek lassen sich in jede FMEA einfügen.',
  'Projekt anlegen, dann FMEA erstellen: Standard, Familie (Basis für viele Produkte) oder Variante (übernimmt die Familie und kann abweichen). Danach die 7 Schritte im Editor durcharbeiten.',
  'Fortschritt, hohe Prioritäten und Freigabestatus werden automatisch zusammengefasst. Maßnahmen laufen ins Maßnahmen-Cockpit, freigegebene Versionen werden unveränderbar archiviert.',
];

function DocRow({ d, depth, variants }: { d: FmeaDoc; depth: number; variants: FmeaDoc[] }) {
  const rows = useStore((s) => s.fmea.filter((r) => r.docId === d.id));
  const p = stepProgress(d, rows);
  const avg = Math.round(p.reduce((a, b) => a + b, 0) / 7);
  const high = rows.filter((r) => rowAp(r) === 'H').length;
  return (
    <>
      <li style={{ marginLeft: depth * 26 }}>
        <Link to={`/fmea/${d.id}/s1`} className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 transition hover:border-brand-300 hover:shadow-card" >
          <span data-doc={d.title} className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold text-white', d.type === 'pfmea' ? 'bg-brand-600' : 'bg-violet-600')}>{d.type === 'pfmea' ? 'P' : 'D'}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-slate-900">{d.title}</span>
            <span className="block text-[11px] text-slate-500">{d.nr} · {versionLabel(d.rev)} · {rows.length} Fehlerketten · geändert {fmtDate(d.updatedAt)}{d.kind === 'familie' && ' · Familie'}{d.kind === 'variante' && ' · Variante'}</span>
          </span>
          {high > 0 && <span className="rounded-full bg-red-50 px-2.5 py-1 text-[11px] font-bold text-red-700" title="Fehlerketten mit AP hoch">AP hoch: {high}</span>}
          <span className="hidden w-24 sm:block" title={`Bearbeitungsstand ${avg} %`}><span className="block h-1.5 rounded-full bg-slate-200"><span className="block h-1.5 rounded-full bg-brand-500" style={{ width: `${avg}%` }} /></span><span className="text-[10px] text-slate-500">{avg} %</span></span>
          <Ampel status={d.status} />
        </Link>
      </li>
      {variants.map((v) => <DocRow key={v.id} d={v} depth={depth + 1} variants={[]} />)}
    </>
  );
}

function NewDoc({ projectId, docs }: { projectId: string; docs: FmeaDoc[] }) {
  const [f, setF] = useState({ title: '', type: 'pfmea' as FmeaType, kind: 'standard' as FmeaDoc['kind'], parent: '' });
  const families = docs.filter((d) => d.kind === 'familie' && d.type === f.type);
  const ok = f.title.trim() && (f.kind !== 'variante' || f.parent);
  return (
    <div className="grid items-end gap-2 rounded-2xl bg-slate-50 p-3 md:grid-cols-[1.4fr_150px_170px_1.2fr_auto]">
      <TextField label="Titel der neuen FMEA" value={f.title} onChange={(v) => setF({ ...f, title: v })} placeholder="z. B. Montage Antrieb – Linie 2" />
      <SelectField label="Art" value={f.type} placeholder="" options={[{ value: 'pfmea', label: 'Prozess-FMEA' }, { value: 'dfmea', label: 'Design-FMEA' }]} onChange={(v) => setF({ ...f, type: v as FmeaType, parent: '' })} />
      <SelectField label="Typ" value={f.kind} placeholder="" options={[{ value: 'standard', label: 'Standard' }, { value: 'familie', label: 'Familien-FMEA (Basis)' }, { value: 'variante', label: 'Variante einer Familie' }]} onChange={(v) => setF({ ...f, kind: v as FmeaDoc['kind'] })} />
      {f.kind === 'variante' ? <SelectField label="Basis-Familie" value={f.parent} options={families.map((d) => ({ value: d.id, label: `${d.nr} · ${d.title}` }))} onChange={(v) => setF({ ...f, parent: v })} /> : <div />}
      <Btn icon={<LuPlus />} data-testid="create-doc" disabled={!ok} onClick={() => { const d = act.addDoc({ projectId, type: f.type, title: f.title.trim(), kind: f.kind, parentId: f.kind === 'variante' ? f.parent : null }); toast('FMEA angelegt.'); go(`/fmea/${d.id}/s1`); }}>Anlegen</Btn>
    </div>
  );
}

export function FmeaPage({ param, sub }: { param?: string; sub?: string }) {
  const perm = usePerm();
  const projects = useStore((s) => s.fmeaProjects);
  const docs = useStore((s) => s.fmeaDocs);
  const rows = useStore((s) => s.fmea);
  const blocks = useStore((s) => s.fmeaBlocks);
  const [q, setQ] = useState('');
  const [np, setNp] = useState<{ name: string; customer: string; product: string; productRef?: ArticleRef; description: string }>({ name: '', customer: '', product: '', description: '' });
  const [openNew, setOpenNew] = useState<string | null>(null);

  const visible = useMemo(() => docs.filter((d) => (!perm.seeOnlyReleased || d.status === 'freigegeben') && (!q.trim() || `${d.title} ${d.nr}`.toLowerCase().includes(q.toLowerCase()))), [docs, perm.seeOnlyReleased, q]);

  if (param && sub === 'bericht') return <FmeaPrint id={param} />;
  if (param) return <FmeaEditor id={param} step={sub ?? 's1'} />;

  const high = rows.filter((r) => rowAp(r) === 'H' && docs.find((d) => d.id === r.docId && (!perm.seeOnlyReleased || d.status === 'freigegeben'))).length;
  const pending = docs.filter((d) => d.status === 'in_pruefung').length;
  const projDocs = (pid: string) => visible.filter((d) => d.projectId === pid);

  return (
    <ToolFrame
      title="FMEA-Ordner"
      icon={<LuFolderOpen />}
      subtitle={<>Projekte, Familien-FMEAs, Varianten und Bausteine – nach AIAG-VDA · RPZ <Hint term="rpz" className="ml-1 align-middle" /> · Aufgabenpriorität (AP <Hint term="ap" className="ml-1 align-middle" />)</>}
      steps={STEPS}
      banner={perm.seeOnlyReleased ? <LockBanner>Rolle <b>Auditor / Leser</b>: nur freigegebene FMEAs im Lese-Modus.</LockBanner> : undefined}
    >
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Projekte" value={projects.length} sub="Ordner" />
        <Stat label="FMEAs" value={visible.length} sub={`${visible.filter((d) => d.status === 'freigegeben').length} freigegeben`} tone="green" />
        <Stat label="AP hoch" value={high} tone={high ? 'red' : 'green'} sub="Fehlerketten" />
        <Stat label="Zur Freigabe" value={pending} tone={pending ? 'amber' : 'green'} sub="in Prüfung" />
      </div>

      <div className="no-print flex flex-wrap items-center gap-3">
        <label className="flex min-w-[200px] flex-1 items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-600/60"><LuSearch className="text-slate-500" /><input aria-label="FMEA suchen" value={q} onChange={(e) => setQ(e.target.value)} placeholder="FMEA suchen (Titel, Nummer) …" className="w-full bg-transparent outline-none" /></label>
      </div>

      {projects.length === 0 && <Empty>Noch keine Projekte.</Empty>}
      {projects.map((p) => {
        const list = projDocs(p.id);
        const roots = list.filter((d) => !d.parentId || !list.some((x) => x.id === d.parentId));
        if (perm.seeOnlyReleased && !list.length) return null;
        return (
          <Card key={p.id} title={<span data-project={p.name}>{p.name}</span>} icon={<LuFolderOpen />} right={<span className="text-xs text-slate-500">{p.nr}</span>}>
            <p className="mb-3 text-xs text-slate-600">{p.customer} · {p.product}{p.description ? ` – ${p.description}` : ''}</p>
            {roots.length === 0 ? <p className="text-xs text-slate-500">Keine FMEAs in diesem Projekt.</p> : (
              <ul className="space-y-2">{roots.map((d) => <DocRow key={d.id} d={d} depth={0} variants={list.filter((x) => x.parentId === d.id)} />)}</ul>
            )}
            {perm.editFmea && (
              <div className="no-print mt-3">
                {openNew === p.id ? <NewDoc projectId={p.id} docs={docs.filter((d) => d.projectId === p.id)} /> : <Btn small variant="soft" icon={<LuPlus />} data-testid={`new-doc-${p.nr}`} onClick={() => setOpenNew(p.id)}>Neue FMEA in diesem Projekt</Btn>}
              </div>
            )}
          </Card>
        );
      })}

      {perm.editFmea && (
        <Card title="Neues Projekt (Ordner)" icon={<LuFolderPlus />} className="no-print">
          <div className="grid gap-3 md:grid-cols-2">
            <TextField label="Projektname" required value={np.name} onChange={(v) => setNp({ ...np, name: v })} placeholder="z. B. Neue Montagelinie Typ 90" />
            <TextField label="Kunde / Auftraggeber" value={np.customer} onChange={(v) => setNp({ ...np, customer: v })} />
            <ArticlePicker label="Produkt / Prozess" live includeProducts value={np.product} articleRef={np.productRef} testId="fmea-product" hint="Produkt oder Variante aus dem Artikelstamm – oder einen Prozess als Freitext"
              onPick={(h) => setNp({ ...np, product: hitLabel(h), productRef: h.ref })} onText={(t) => setNp({ ...np, product: t, productRef: refForText(t) })} />
            <TextField label="Beschreibung" value={np.description} onChange={(v) => setNp({ ...np, description: v })} />
          </div>
          <div className="mt-3"><Btn icon={<LuFolderPlus />} data-testid="create-project" disabled={!np.name.trim()} onClick={() => { act.addProject({ name: np.name.trim(), customer: np.customer.trim(), product: np.product.trim(), ...(np.productRef && np.product.trim() ? { productRef: np.productRef } : {}), description: np.description.trim() }); setNp({ name: '', customer: '', product: '', description: '' }); toast('Projekt angelegt.'); }}>Projekt anlegen</Btn></div>
        </Card>
      )}

      {!perm.seeOnlyReleased && (
        <Card title="Bausteinbibliothek" icon={<LuBoxes />} right={<span className="text-xs text-slate-500">{blocks.length} Bausteine</span>}>
          <p className="mb-3 text-xs text-slate-600">Wiederverwendbare Prozessschritte/Komponenten mit Funktionen und Fehlerketten. Einfügen im Editor unter Schritt 2 („Bausteine & Zusammenführen“) – eigene Bausteine entstehen dort aus jedem Strukturelement.</p>
          <div className="grid gap-2 md:grid-cols-2" data-testid="blocks">
            {blocks.map((b) => (
              <div key={b.id} className="rounded-2xl border border-slate-200 bg-white p-3">
                <div className="flex items-center gap-2"><span className="text-sm font-semibold">{b.name}</span><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">{b.category}</span><span className={cx('ml-auto rounded-full px-2 py-0.5 text-[10px] font-bold text-white', b.type === 'pfmea' ? 'bg-brand-600' : 'bg-violet-600')}>{b.type === 'pfmea' ? 'Prozess' : 'Design'}</span></div>
                <p className="mt-1 text-xs text-slate-500">{b.description}</p>
                <p className="mt-1 text-[11px] text-slate-500">{b.functions.length} Funktion(en) · {b.chains.length} Fehlerkette(n) · {b.uses}× verwendet</p>
              </div>
            ))}
          </div>
        </Card>
      )}
      <Collapsible title="Wie hängt das zusammen? (Familie, Variante, Baustein)" icon={<LuShieldAlert />}>
        <ul className="list-disc space-y-1 pl-5 text-xs">
          <li><b>Familien-FMEA</b>: gemeinsame Basis für ähnliche Produkte/Prozesse. Änderungen dort werden in den Varianten als „Familie aktualisiert“ angezeigt und lassen sich gezielt übernehmen.</li>
          <li><b>Variante</b>: Kopie der Familie mit eigenen Abweichungen (eigene Bewertungen, Maßnahmen). Lokale Änderungen gehen beim Abgleich nicht verloren.</li>
          <li><b>Baustein</b>: bewährter Prozessschritt mit Funktionen und Fehlerketten – in beliebig viele FMEAs einfügbar.</li>
          <li><b>8D-Verknüpfung</b>: Fehlerketten aus D7 landen in der „Sammel-FMEA aus 8D-Reports“ und lassen sich per „Aus anderer FMEA übernehmen“ in die passende FMEA verschieben.</li>
        </ul>
      </Collapsible>
    </ToolFrame>
  );
}
