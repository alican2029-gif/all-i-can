// Artikelstamm je Firma (Paket 2): Produktgruppe → Produkt → Variante mit Artikel- und Zeichnungsnummer, CSV-Import aus dem ERP.
// Lesen: Bearbeiter, QM-Leitung, Leser. Pflegen: Host, Administrator, QM-Leitung (Rolle „leitung“). Nichts wird gelöscht.
import { useMemo, useState } from 'react';
import { LuBoxes, LuCheck, LuFileSpreadsheet, LuPencil, LuPlus, LuSearch, LuSparkles, LuUpload, LuX } from 'react-icons/lu';
import { AkteView } from './Akte';
import { akteOfArticle } from '../lib/akteLogic';
import { featureOn } from '../lib/featureLogic';
import { todayISO } from '../lib/util';
import { ToolFrame } from '../components/ToolFrame';
import { Btn, Card, Empty, Notice, SelectField, TextField } from '../components/ui';
import {
  ARTICLE_FIELDS, ARTICLE_TEMPLATE, actArticles, articleHits, canEditArticles, hitLabel, mapArticleHeader, planArticleImport, resolveArticle,
  searchArticles, type ArticleHit, type ImportPlan, type ProductInput, type Res, type VariantInput,
} from '../lib/articles';
import { erpName } from '../lib/masterData';
import { download, parseCsv } from '../lib/pruefLogic';
import { Link } from '../lib/router';
import { useStore } from '../lib/store';
import { toast } from '../lib/toast';
import { cx } from '../lib/util';
import type { AppState, ArticleRef, Product, ProductVariant } from '../types';

const STEPS: [string, string, string] = [
  'Ein Artikelstamm für die ganze App: Produktgruppe → Produkt → Variante, jeweils mit Artikel- und Zeichnungsnummer. Statt Freitext wählen Fehleraufnahme, Pareto, Prüfkarte, Maßprotokoll, FMEA, Shopfloor und Wareneingang aus dieser Liste.',
  'Links die Produktgruppe wählen, dann Produkte und Varianten anlegen, ändern oder deaktivieren – oder alles auf einmal als CSV aus dem ERP laden (Vorschau vor der Übernahme).',
  'Alle Artikelfelder zeigen sofort den neuen Stand und füllen Bezeichnung, Zeichnung und Produktgruppe automatisch. Bestehende Datensätze behalten ihren damaligen Text. Freitext bleibt möglich und wird gelb markiert. Jede Änderung steht im Audit-Trail.',
];
const res = (r: Res) => { if (r.msg) toast(r.msg, r.ok ? 'ok' : 'warn'); return r.ok; };

/** Wie oft wird ein Artikel in Datensätzen verwendet? (Verweis oder – bei Altdaten – über den Text) */
function usage(s: AppState) {
  const m = new Map<string, number>(); const free = new Map<string, number>();
  const hit = (text?: string, ref?: ArticleRef) => {
    if (!text?.trim() && !ref) return;
    const h = resolveArticle(text, ref, s);
    if (h) { m.set(h.key, (m.get(h.key) ?? 0) + 1); if (h.ref.variantId) m.set(h.ref.productId, (m.get(h.ref.productId) ?? 0) + 1); }
    else if (text?.trim()) free.set(text.trim(), (free.get(text.trim()) ?? 0) + 1);
  };
  s.defects.forEach((d) => hit(d.article, d.articleRef));
  s.sfmPoints.forEach((p) => p.article && hit(p.article, p.articleRef));
  s.orders.forEach((o) => hit(o.articleNo, o.articleRef));
  s.protocols.forEach((p) => hit(p.artNr, p.articleRef));
  (s.dokumente ?? []).forEach((d) => d.revisions.forEach((r) => r.card && hit(r.card.article, r.card.articleRef)));
  s.fmeaProjects?.forEach((p) => p.productRef && hit(p.product, p.productRef));
  return { m, free };
}

export function ArtikelstammPage({ param, sub }: { param?: string; sub?: string }) {
  const s = useStore((x) => x);
  const edit = canEditArticles();
  const groups = s.productGroups;
  const products = s.products ?? []; const variants = s.productVariants ?? [];
  const aktes = sub === 'akte' && !!param;
  const tab = param === 'import' ? 'import' : 'stamm';
  const group = tab === 'stamm' && !aktes && groups.some((g) => g.code === param) ? param! : groups.find((g) => g.active !== false)?.code ?? groups[0]?.code ?? '';
  const [q, setQ] = useState('');
  const used = useMemo(() => usage(s), [s]);
  const all = articleHits(s);
  const nActive = all.filter((h) => h.active).length;

  return (
    <ToolFrame title="Artikelstamm" icon={<LuBoxes />} subtitle="Produktgruppe → Produkt → Variante · je Firma einstellbar" steps={STEPS}
      status={nActive ? 'freigegeben' : 'offen'} statusLabel={nActive ? `${nActive} wählbare Artikel` : 'Noch keine Artikel'}
      ai={<Assistant s={s} used={used} edit={edit} />} audit={{ type: 'system', id: 'artikelstamm' }}>
      {!edit && <Notice kind="info">Nur lesen – den Artikelstamm pflegen dürfen Host, Administrator und QM-Leitung.</Notice>}
      <div className="flex flex-wrap items-center gap-2" role="tablist">
        <Link to={`/artikel/${group}`} className={cx('rounded-full px-4 py-1.5 text-sm font-semibold', tab === 'stamm' ? 'bg-brand-700 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200')} data-testid="art-tab-stamm">Stamm pflegen</Link>
        <Link to="/artikel/import" className={cx('inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-semibold', tab === 'import' ? 'bg-brand-700 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200')} data-testid="art-tab-import"><LuUpload /> CSV-Import aus {erpName()}</Link>
        <label className="ml-auto flex min-w-[240px] items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm">
          <LuSearch className="text-slate-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Artikel suchen (Nr., Name, Zeichnung)" aria-label="Artikel suchen" className="min-w-0 flex-1 outline-none" data-testid="art-search" />
          {q && <button type="button" aria-label="Suche leeren" onClick={() => setQ('')}><LuX /></button>}
        </label>
      </div>

      {aktes ? <ArtikelAkte id={param!} s={s} /> : q.trim() ? <SearchResults q={q} s={s} used={used.m} /> : tab === 'import' ? <ImportCard /> : (
        <div className="grid gap-4 md:grid-cols-[230px_minmax(0,1fr)]">
          <nav aria-label="Produktgruppen" className="space-y-1">
            <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">Produktgruppen</div>
            <ul className="space-y-0.5" data-testid="art-groups">
              {groups.map((g) => {
                const n = products.filter((p) => p.groupCode === g.code && p.active).length;
                return (
                  <li key={g.code}>
                    <Link to={`/artikel/${g.code}`} data-testid={`art-group-${g.code}`}
                      className={cx('flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm', g.code === group ? 'bg-brand-700 font-semibold text-white' : 'text-slate-700 hover:bg-slate-100', g.active === false && g.code !== group && 'text-slate-400 line-through')}>
                      <b className="w-9 shrink-0 font-mono text-xs">{g.code}</b><span className="min-w-0 flex-1 truncate">{g.name}</span>
                      <span className={cx('text-[11px]', g.code === group ? 'text-brand-100' : 'text-slate-400')}>{n}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            {edit && <NewGroup />}
          </nav>
          {group ? <GroupPanel key={group} code={group} products={products.filter((p) => p.groupCode === group)} variants={variants} used={used.m} edit={edit} /> : <Empty>Noch keine Produktgruppe – links anlegen.</Empty>}
        </div>
      )}
    </ToolFrame>
  );
}

function NewGroup() {
  const [g, setG] = useState({ code: '', name: '' });
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="mt-2 text-xs font-semibold text-brand-700 hover:underline" data-testid="art-group-new">+ Neue Produktgruppe</button>;
  return (
    <div className="mt-2 space-y-2 rounded-xl border border-dashed border-slate-300 p-2.5">
      <TextField label="Kürzel (fest)" value={g.code} onChange={(v) => setG({ ...g, code: v.toUpperCase() })} placeholder="z. B. BG" />
      <TextField label="Bezeichnung" value={g.name} onChange={(v) => setG({ ...g, name: v })} />
      <div className="flex gap-1.5"><Btn small icon={<LuPlus />} data-testid="art-group-add" onClick={() => { if (res(actArticles.addGroup(g))) { setG({ code: '', name: '' }); setOpen(false); } }}>Anlegen</Btn><Btn small variant="secondary" onClick={() => setOpen(false)}>Abbrechen</Btn></div>
    </div>
  );
}

function GroupPanel({ code, products, variants, used, edit }: { code: string; products: Product[]; variants: ProductVariant[]; used: Map<string, number>; edit: boolean }) {
  const g = useStore((s) => s.productGroups.find((x) => x.code === code))!;
  const [renaming, setRenaming] = useState<string | null>(null);
  const [showOff, setShowOff] = useState(false);
  const [np, setNp] = useState<ProductInput | null>(null);
  const off = g.active === false;
  const list = showOff ? products : products.filter((p) => p.active);
  const hidden = products.length - list.length;
  return (
    <Card title={<span className="flex items-center gap-2"><span className="rounded bg-slate-100 px-1.5 font-mono text-xs">{g.code}</span>{g.name}{off && <span className="rounded-full bg-slate-200 px-1.5 text-[10px] font-bold text-slate-600">deaktiviert</span>}</span>}
      right={<label className="flex items-center gap-1.5 text-xs text-slate-600"><input type="checkbox" checked={showOff} onChange={(e) => setShowOff(e.target.checked)} /> Deaktivierte zeigen{hidden ? ` (${hidden})` : ''}</label>}>
      {edit && (
        <div className="mb-3 flex flex-wrap items-end gap-2">
          {renaming !== null ? (
            <>
              <div className="min-w-[220px] flex-1"><TextField label="Neue Bezeichnung der Produktgruppe" value={renaming} onChange={setRenaming} /></div>
              <Btn small icon={<LuCheck />} onClick={() => { if (res(actArticles.renameGroup(code, renaming))) setRenaming(null); }}>Speichern</Btn>
              <Btn small variant="secondary" onClick={() => setRenaming(null)}>Abbrechen</Btn>
            </>
          ) : (
            <>
              <Btn small variant="secondary" icon={<LuPencil />} onClick={() => setRenaming(g.name)}>Gruppe umbenennen</Btn>
              <Btn small variant="secondary" data-testid="art-group-toggle" onClick={() => res(actArticles.setGroupActive(code, off))}>{off ? 'Gruppe aktivieren' : 'Gruppe deaktivieren'}</Btn>
              <span className="text-[11px] text-slate-500">Das Kürzel bleibt fest – Meldungen, Liefermengen und Pareto bleiben zugeordnet.</span>
            </>
          )}
        </div>
      )}
      {list.length === 0 ? <Empty>Noch keine Produkte in dieser Gruppe.</Empty> : (
        <ul className="space-y-2" data-testid="art-products">
          {list.map((p) => <ProductRow key={p.id} p={p} variants={variants.filter((v) => v.productId === p.id)} used={used} edit={edit} groupOff={off} />)}
        </ul>
      )}
      {edit && !off && (np === null
        ? <div className="mt-3"><Btn small icon={<LuPlus />} data-testid="art-product-new" onClick={() => setNp({ groupCode: code, name: '', articleNo: '', drawingNo: '', drawingRev: '' })}>Neues Produkt</Btn></div>
        : (
          <div className="mt-3 rounded-xl border border-dashed border-slate-300 p-3" data-testid="art-product-form">
            <ArticleForm kind="produkt" value={np} onChange={(v) => setNp({ ...np, ...v })} />
            <p className="mt-1 text-[11px] text-slate-500">Artikelnummer leer lassen, wenn das Produkt Varianten mit eigenen Nummern bekommt.</p>
            <div className="mt-2 flex gap-1.5">
              <Btn small icon={<LuPlus />} data-testid="art-product-add" onClick={() => { const r = actArticles.addProduct(np); if (res(r)) setNp(null); }}>Produkt anlegen</Btn>
              <Btn small variant="secondary" onClick={() => setNp(null)}>Abbrechen</Btn>
            </div>
          </div>
        ))}
    </Card>
  );
}

function ArticleForm({ kind, value, onChange }: { kind: 'produkt' | 'variante'; value: { name: string; articleNo: string; drawingNo: string; drawingRev: string }; onChange: (v: Partial<VariantInput>) => void }) {
  return (
    <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_90px]">
      <TextField label={kind === 'produkt' ? 'Produkt' : 'Variante'} required value={value.name} onChange={(v) => onChange({ name: v })} placeholder={kind === 'produkt' ? 'z. B. Querlenker QL-450' : 'z. B. vorne links'} />
      <TextField label="Artikelnummer" required={kind === 'variante'} value={value.articleNo} onChange={(v) => onChange({ articleNo: v })} />
      <TextField label="Zeichnungsnummer" value={value.drawingNo} onChange={(v) => onChange({ drawingNo: v })} placeholder={kind === 'variante' ? 'leer = vom Produkt' : ''} />
      <TextField label="Index" value={value.drawingRev} onChange={(v) => onChange({ drawingRev: v })} />
    </div>
  );
}

function ProductRow({ p, variants, used, edit, groupOff }: { p: Product; variants: ProductVariant[]; used: Map<string, number>; edit: boolean; groupOff: boolean }) {
  const [ed, setEd] = useState<ProductInput | null>(null);
  const [nv, setNv] = useState<VariantInput | null>(null);
  const groups = useStore((s) => s.productGroups);
  const zeugnisOn = useStore((s) => featureOn(s.features, 'zeugnis') && featureOn(s.features, 'pruef'));
  const n = used.get(p.id) ?? 0;
  const noNumber = !p.articleNo && variants.length === 0;
  return (
    <li className={cx('rounded-xl border border-slate-200 p-3', !p.active && 'bg-slate-50 text-slate-400')} data-product={p.name}>
      {ed ? (
        <div className="space-y-2">
          <ArticleForm kind="produkt" value={ed} onChange={(v) => setEd({ ...ed, ...v })} />
          <div className="max-w-xs"><SelectField label="Produktgruppe" value={ed.groupCode} placeholder="" options={groups.filter((g) => g.active !== false || g.code === p.groupCode).map((g) => ({ value: g.code, label: `${g.name} (${g.code})` }))} onChange={(v) => setEd({ ...ed, groupCode: v })} /></div>
          <div className="flex gap-1.5"><Btn small icon={<LuCheck />} onClick={() => { if (res(actArticles.updateProduct(p.id, ed))) setEd(null); }}>Speichern</Btn><Btn small variant="secondary" onClick={() => setEd(null)}>Abbrechen</Btn></div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-[240px] flex-1">
            <div className={cx('font-semibold', p.active ? 'text-slate-900' : 'line-through')}>{p.name}
              {!p.active && <span className="ml-2 rounded-full bg-slate-200 px-1.5 text-[10px] font-bold text-slate-600">deaktiviert</span>}
              {p.source === 'csv' && <span className="ml-2 rounded bg-sky-50 px-1.5 text-[10px] font-semibold text-sky-800">aus CSV</span>}
            </div>
            <div className="text-xs text-slate-600">
              {p.articleNo ? <>Art.-Nr. <b className="font-mono">{p.articleNo}</b></> : variants.length ? 'Artikelnummern je Variante' : <span className="font-semibold text-amber-700">ohne Artikelnummer – nicht wählbar</span>}
              {p.drawingNo && <> · Zeichnung {p.drawingNo}{p.drawingRev && ` Index ${p.drawingRev}`}</>}
            </div>
          </div>
          <span className="text-[11px] text-slate-500" title="Verwendung in Datensätzen (inkl. Varianten)">{n ? `${n}× verwendet` : 'unbenutzt'}</span>
          <Link to={`/artikel/${p.id}/akte`} className="text-xs font-semibold text-brand-700 hover:underline" data-testid={`art-akte-${p.id}`}>Akte</Link>
          {edit && (
            <span className="flex flex-wrap gap-1">
              <Btn small variant="secondary" icon={<LuPencil />} onClick={() => setEd({ groupCode: p.groupCode, name: p.name, articleNo: p.articleNo, drawingNo: p.drawingNo, drawingRev: p.drawingRev })}>Bearbeiten</Btn>
              {p.active && !groupOff && <Btn small variant="secondary" icon={<LuPlus />} data-testid={`art-variant-new-${p.id}`} onClick={() => setNv({ name: '', articleNo: '', drawingNo: '', drawingRev: '' })}>Variante</Btn>}
              <Btn small variant="secondary" onClick={() => res(actArticles.setProductActive(p.id, !p.active))}>{p.active ? 'Deaktivieren' : 'Aktivieren'}</Btn>
              {zeugnisOn
                ? <label className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-slate-700" title="Prüfaufträge zu diesem Artikel verlangen vor dem Abschluss ein freigegebenes Zeugnis"><input type="checkbox" checked={!!p.certRequired} onChange={(e) => res(actArticles.setCertRequired(p.id, e.target.checked))} data-testid={`art-cert-${p.id}`} /> Zeugnis verlangt</label>
                : p.certRequired && <span className="inline-flex items-center rounded-lg px-2 py-1 text-xs text-slate-500" title="Der Wert bleibt gespeichert und gilt wieder, sobald die Zeugnisprüfung eingeschaltet ist" data-testid={`art-cert-off-${p.id}`}>Zeugnis verlangt: aktuell inaktiv (Zeugnisprüfung aus)</span>}
            </span>
          )}
        </div>
      )}
      {noNumber && p.active && !ed && <p className="mt-1 text-[11px] text-amber-700">Bitte eine Artikelnummer eintragen oder Varianten anlegen.</p>}
      {variants.length > 0 && (
        <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-100 bg-white" data-testid={`art-variants-${p.id}`}>
          {variants.map((v) => <VariantRow key={v.id} v={v} p={p} used={used.get(v.id) ?? 0} edit={edit} />)}
        </ul>
      )}
      {nv && (
        <div className="mt-2 rounded-lg border border-dashed border-slate-300 p-2.5" data-testid="art-variant-form">
          <ArticleForm kind="variante" value={nv} onChange={(v) => setNv({ ...nv, ...v })} />
          <div className="mt-2 flex gap-1.5"><Btn small icon={<LuPlus />} data-testid="art-variant-add" onClick={() => { if (res(actArticles.addVariant(p.id, nv))) setNv(null); }}>Variante anlegen</Btn><Btn small variant="secondary" onClick={() => setNv(null)}>Abbrechen</Btn></div>
        </div>
      )}
    </li>
  );
}

function VariantRow({ v, p, used, edit }: { v: ProductVariant; p: Product; used: number; edit: boolean }) {
  const [ed, setEd] = useState<VariantInput | null>(null);
  if (ed) return (
    <li className="p-2">
      <ArticleForm kind="variante" value={ed} onChange={(x) => setEd({ ...ed, ...x })} />
      <div className="mt-2 flex gap-1.5"><Btn small icon={<LuCheck />} onClick={() => { if (res(actArticles.updateVariant(v.id, ed))) setEd(null); }}>Speichern</Btn><Btn small variant="secondary" onClick={() => setEd(null)}>Abbrechen</Btn></div>
    </li>
  );
  const own = !!v.drawingNo;
  return (
    <li className={cx('flex flex-wrap items-center gap-x-3 gap-y-1 px-2.5 py-1.5 text-sm', !v.active && 'text-slate-400')} data-variant={v.articleNo}>
      <b className="w-20 shrink-0 font-mono text-xs">{v.articleNo}</b>
      <span className="min-w-[200px] flex-1"><span className={cx(!v.active && 'line-through')}>{v.name}</span>{!v.active && <span className="ml-2 rounded-full bg-slate-200 px-1.5 text-[10px] font-bold text-slate-600">deaktiviert</span>}</span>
      <span className="whitespace-nowrap text-[11px] text-slate-500">{own ? `Zeichnung ${v.drawingNo}${v.drawingRev ? ` Index ${v.drawingRev}` : ''}` : p.drawingNo ? `Zeichnung vom Produkt (${p.drawingNo})` : ''}</span>
      <span className="w-20 text-right text-[11px] text-slate-500">{used ? `${used}× verwendet` : 'unbenutzt'}</span>
      <Link to={`/artikel/${v.id}/akte`} className="text-xs font-semibold text-brand-700 hover:underline" data-testid={`art-akte-${v.id}`}>Akte</Link>
      {edit && <span className="flex gap-1">
        <Btn small variant="secondary" icon={<LuPencil />} onClick={() => setEd({ name: v.name, articleNo: v.articleNo, drawingNo: v.drawingNo, drawingRev: v.drawingRev })}>Bearbeiten</Btn>
        <Btn small variant="secondary" onClick={() => res(actArticles.setVariantActive(v.id, !v.active))}>{v.active ? 'Deaktivieren' : 'Aktivieren'}</Btn>
      </span>}
    </li>
  );
}

/** Artikel-Akte (Paket 1.2): Verweis aus dem Artikelstamm – Produkt oder Variante */
function ArtikelAkte({ id, s }: { id: string; s: AppState }) {
  const a = useMemo(() => {
    const v = (s.productVariants ?? []).find((x) => x.id === id);
    return akteOfArticle(s, v ? { productId: v.productId, variantId: v.id } : { productId: id }, todayISO(), { pruefOn: featureOn(s.features, 'pruef') });
  }, [s, id]);
  if (!a) return <Empty>Artikel nicht gefunden.</Empty>;
  return <AkteView a={a} printTo={`/artikel/${id}/akte/druck`} backTo="/artikel" backLabel="Zurück zum Artikelstamm" />;
}

function SearchResults({ q, s, used }: { q: string; s: AppState; used: Map<string, number> }) {
  const hits = searchArticles(q, s, { includeProducts: true, limit: 50 });
  return (
    <Card title={`Suchergebnis „${q.trim()}“ – ${hits.length} Treffer`}>
      {hits.length === 0 ? <Empty>Kein aktiver Artikel gefunden.</Empty> : (
        <ul className="divide-y divide-slate-100" data-testid="art-search-results">
          {hits.map((h: ArticleHit) => (
            <li key={h.key} className="flex flex-wrap items-center gap-2 py-1.5 text-sm">
              <b className="w-24 font-mono text-xs">{h.articleNo || '–'}</b><span className="min-w-0 flex-1">{h.name}</span>
              <span className="text-[11px] text-slate-500">{h.drawingNo && `Zeichnung ${h.drawingNo}${h.drawingRev ? ` Index ${h.drawingRev}` : ''}`}</span>
              <span className="w-20 text-right text-[11px] text-slate-500">{used.get(h.key) ?? 0}× verwendet</span>
              <Link to={`/artikel/${h.key}/akte`} className="text-xs font-semibold text-brand-700 hover:underline">Akte</Link>
              <Link to={`/artikel/${h.groupCode}`} className="rounded bg-slate-100 px-1.5 text-[11px] font-bold text-slate-700 hover:bg-brand-50">{h.groupCode}</Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function ImportCard() {
  const edit = canEditArticles();
  const s = useStore((x) => x);
  const [file, setFile] = useState<{ name: string; rows: string[][] } | null>(null);
  const [filter, setFilter] = useState<'alle' | 'neu' | 'geaendert' | 'fehler'>('alle');
  const load = (name: string, t: string) => setFile({ name, rows: parseCsv(t) });
  const map = useMemo(() => mapArticleHeader(file?.rows[0] ?? []), [file]);
  const plan: ImportPlan | null = useMemo(() => (file ? planArticleImport(file.rows.slice(1), map, file.name, s) : null), [file, map, s]);
  const missing = ARTICLE_FIELDS.filter((f) => ['articleNo', 'product', 'group'].includes(f.key) && map[f.key] === undefined).map((f) => f.label);
  const lines = plan?.lines.filter((l) => filter === 'alle' || l.kind === filter) ?? [];
  const ok = plan ? plan.count.neu + plan.count.geaendert : 0;
  return (
    <Card title={`Artikel aus ${erpName()} importieren (CSV)`} icon={<LuFileSpreadsheet />}>
      <p className="text-xs text-slate-600">Spalten werden über die Überschrift erkannt: {ARTICLE_FIELDS.map((f) => f.label).join(', ')}. Eine Zeile je Artikelnummer; Varianten mit gleichem Produktnamen landen unter einem Produkt. Abgleich über die Artikelnummer – Artikel, die in der Datei fehlen, werden <b>nicht</b> deaktiviert.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <label className={cx('inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold text-white', edit ? 'cursor-pointer bg-brand-600' : 'bg-slate-300')}><LuFileSpreadsheet /> CSV auswählen<input type="file" accept=".csv,text/csv,.txt" className="hidden" disabled={!edit} data-testid="art-file" onChange={async (e) => { const f = e.target.files?.[0]; if (f) load(f.name, await f.text()); e.target.value = ''; }} /></label>
        <Btn small variant="secondary" disabled={!edit} onClick={() => load('Beispiel.csv', ARTICLE_TEMPLATE)} data-testid="art-sample">Beispiel laden</Btn>
        <Btn small variant="secondary" onClick={() => download('Vorlage_Artikelstamm.csv', '﻿' + ARTICLE_TEMPLATE, 'text/csv')}>Vorlage herunterladen</Btn>
      </div>
      {!edit && <div className="mt-2"><Notice kind="info">Importieren dürfen Host, Administrator und QM-Leitung.</Notice></div>}
      {file && plan && (
        <div className="mt-3 space-y-3">
          <p className="text-xs text-slate-600"><b>{file.name}</b> · {plan.lines.length} Zeilen · erkannte Spalten: {ARTICLE_FIELDS.filter((f) => map[f.key] !== undefined).map((f) => f.label).join(', ') || 'keine'}</p>
          {missing.length > 0 && <Notice kind="err">Spalte fehlt: {missing.join(', ')}. Ohne Artikelnummer, Produkt und Produktgruppe können keine neuen Artikel angelegt werden.</Notice>}
          <div className="flex flex-wrap gap-1.5" data-testid="art-import-count">
            {([['alle', `Alle ${plan.lines.length}`], ['neu', `Neu ${plan.count.neu}`], ['geaendert', `Geändert ${plan.count.geaendert}`], ['fehler', `Fehler ${plan.count.fehler}`]] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setFilter(k)} className={cx('rounded-full px-3 py-1 text-xs font-semibold', filter === k ? 'bg-slate-800 text-white' : k === 'fehler' && plan.count.fehler ? 'bg-red-50 text-red-800' : k === 'neu' ? 'bg-emerald-50 text-emerald-800' : k === 'geaendert' ? 'bg-sky-50 text-sky-800' : 'bg-slate-100 text-slate-700')}>{l}</button>
            ))}
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600">Unverändert {plan.count.gleich}</span>
          </div>
          <div className="max-h-80 overflow-y-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs" data-testid="art-import-preview">
              <thead className="sticky top-0 bg-slate-50 text-[10px] uppercase text-slate-500"><tr><th className="px-2 py-1.5">Zeile</th><th className="px-2">Status</th><th className="px-2">Artikel</th><th className="px-2">Hinweis</th></tr></thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.row} className="border-t border-slate-100" data-kind={l.kind}>
                    <td className="px-2 py-1 font-mono">{l.row}</td>
                    <td className="px-2"><span className={cx('rounded px-1.5 py-0.5 text-[10px] font-bold', { neu: 'bg-emerald-100 text-emerald-800', geaendert: 'bg-sky-100 text-sky-800', gleich: 'bg-slate-100 text-slate-600', fehler: 'bg-red-100 text-red-800' }[l.kind])}>{{ neu: 'Neu', geaendert: 'Geändert', gleich: 'Unverändert', fehler: 'Fehler' }[l.kind]}</span></td>
                    <td className="px-2">{l.text}</td><td className="px-2 text-slate-600">{l.msg}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Btn icon={<LuUpload />} disabled={!edit || ok === 0} data-testid="art-import" onClick={() => { if (res(actArticles.applyImport(plan))) setFile(null); }}>{ok} Zeilen übernehmen</Btn>
            {plan.count.fehler > 0 && <span className="text-xs font-semibold text-red-700">{plan.count.fehler} fehlerhafte Zeilen werden übersprungen.</span>}
            <Btn small variant="secondary" onClick={() => setFile(null)}>Verwerfen</Btn>
          </div>
        </div>
      )}
    </Card>
  );
}

/** Rechte Spalte: regelbasierte Hinweise – immer als Entwurf, Übernahme nur per Klick */
function Assistant({ s, used, edit }: { s: AppState; used: ReturnType<typeof usage>; edit: boolean }) {
  const products = s.products ?? []; const variants = s.productVariants ?? [];
  const noNo = products.filter((p) => p.active && !p.articleNo && !variants.some((v) => v.productId === p.id && v.active));
  const inactiveUsed = articleHits(s, { includeProducts: true }).filter((h) => !h.active && (used.m.get(h.key) ?? 0) > 0);
  const topFree = [...used.free.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  return (
    <Card title="Assistent" icon={<LuSparkles className="text-amber-500" />}>
      <div className="space-y-2 text-sm">
        {!noNo.length && !inactiveUsed.length && !topFree.length && <p className="text-xs text-slate-600">Keine Auffälligkeiten im Artikelstamm.</p>}
        {noNo.length > 0 && <Notice kind="warn">Nicht wählbar (keine Artikelnummer, keine aktive Variante): {noNo.map((p) => `„${p.name}“`).join(', ')}.</Notice>}
        {inactiveUsed.length > 0 && <Notice kind="info">Deaktiviert, aber in Datensätzen vorhanden: {inactiveUsed.map((h) => `${hitLabel(h)} (${used.m.get(h.key)}×)`).join(', ')}. Diese bleiben in Auswertungen sichtbar.</Notice>}
        {topFree.length > 0 && (
          <div data-suggestion className="rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/60 p-2.5" data-testid="art-free-texts">
            <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-amber-900">Hinweis (ungeprüft)</span>
            <p className="mt-1 text-xs">Häufigste Freitexte, die keinem Artikel zugeordnet sind – Kandidaten für den Stamm{edit ? ' (anlegen oder per CSV laden)' : ''}:</p>
            <ul className="mt-1 list-disc pl-5 text-xs">{topFree.map(([t, n]) => <li key={t}>„{t}“ – {n}×</li>)}</ul>
          </div>
        )}
      </div>
    </Card>
  );
}
