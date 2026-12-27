// Dokumente · Textschicht der PDF-Dateien (Paket 3.1): Status an der Datei, Volltextsuche mit Fundstelle im Register, Vergleich zweier Fassungen.
// Alles sitzt in bestehenden Seiten (Datei-Karte, Dokument-Register, Dokumentansicht) – kein eigener Menüpunkt.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { LuFileSearch, LuScanText, LuSearch } from 'react-icons/lu';
import { DOK_REV_LABEL, type DokRevStatus, type Dokument, type DokRevision } from '../types';
import { Btn, Card, Collapsible, Notice } from '../components/ui';
import { Link } from '../lib/router';
import { cx } from '../lib/util';
import { toast } from '../lib/toast';
import { backendOf } from '../lib/db/adapter';
import { compareDocTexts, compareHeadline, describeStatus, type CompareResult, type PageChange, type Seg } from '../lib/docTextLogic';
import {
  isPdfFile, isReading, loadMetas, loadPages, readAndStoreDocText, searchDocTexts, useDocTextVersion,
  type DocSearchHit, type DocTextMeta, type SearchCandidate,
} from '../lib/docTextStore';

const TONE = { ok: 'border-emerald-300 bg-emerald-50 text-emerald-900', warn: 'border-amber-300 bg-amber-50 text-amber-900', info: 'border-slate-200 bg-slate-50 text-slate-800' } as const;
const STATUS_SHORT: Record<string, string> = { gueltig: 'gültig', entwurf: 'Entwurf', in_pruefung: 'in Prüfung', ersetzt: 'Archiv (ersetzt)', zurueckgezogen: 'Archiv (zurückgezogen)' };
const revStatusLabel = (s: string) => STATUS_SHORT[s] ?? (DOK_REV_LABEL as Record<string, string>)[s as DokRevStatus] ?? s;

function useMetas(docId: string, revs: number[]) {
  const version = useDocTextVersion();
  const [metas, setMetas] = useState<Map<number, DocTextMeta>>(new Map());
  const [error, setError] = useState('');
  const key = revs.join(',');
  useEffect(() => {
    let off = false;
    loadMetas(docId, revs).then((m) => { if (!off) { setMetas(m); setError(''); } }).catch((e) => { if (!off) setError(e instanceof Error ? e.message : String(e)); });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId, key, version]);
  return { metas, error };
}

/** Status der Textschicht an der Datei einer Revision, mit „Text auslesen“ (nur im Entwurf neu, sonst nur einmaliges Nachtragen) */
export function TextLayerBlock({ d, r, canEdit }: { d: Dokument; r: DokRevision; canEdit: boolean }) {
  const { metas, error } = useMetas(d.id, [r.rev]);
  useDocTextVersion();
  if (!r.file) return null;
  if (!isPdfFile(r.file)) return <p className="text-xs text-slate-600">Textschicht: nur bei PDF-Dateien. Für diese Datei gibt es keine Suche im Inhalt und keinen Textvergleich.</p>;
  const m = metas.get(r.rev);
  const meta = m && m.fileSha === r.file.sha256 ? m : null;   // Text einer früheren Datei im Entwurf zählt nicht
  const st = describeStatus(meta);
  const reading = isReading(d.id, r.rev);
  const canRead = canEdit && (r.status === 'entwurf' || !meta);
  const file = r.file;
  const run = async () => {
    const res = await readAndStoreDocText({ docId: d.id, rev: r.rev, revStatus: r.status, file });
    if (!res.ok) toast(res.message, 'warn');
  };
  return (
    <div className={cx('rounded-2xl border p-3 text-sm', reading ? TONE.info : TONE[st.tone])} data-testid="dok-textlayer">
      <div className="flex flex-wrap items-center gap-2">
        <LuScanText className="shrink-0 text-lg" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="font-semibold">Textschicht: {reading ? 'wird gelesen …' : st.title}</div>
          <div className="text-xs leading-relaxed">{reading ? 'Die PDF wird im Browser gelesen. Du kannst weiterarbeiten.' : st.detail}</div>
          {error && <div className="mt-1 text-xs font-semibold text-red-700">Status nicht abrufbar: {error}</div>}
        </div>
        {canRead && <Btn small variant="secondary" onClick={() => void run()} disabled={reading} data-testid="dok-textlayer-read">{meta ? 'Text erneut lesen' : 'Text jetzt auslesen'}</Btn>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------
// Volltextsuche im Register
// ---------------------------------------------------------------------------------------------------
function Marked({ text }: { text: string }): ReactNode {
  const parts = text.split(/(«[^»]*»)/g);
  return <>{parts.map((p, i) => (p.startsWith('«') ? <mark key={i} className="rounded bg-amber-200 px-0.5 text-slate-900">{p.slice(1, -1)}</mark> : <span key={i}>{p}</span>))}</>;
}

export function DocTextSearch({ q, docs, seeAll }: { q: string; docs: Dokument[]; seeAll: boolean }) {
  const [old, setOld] = useState(false);
  const [hits, setHits] = useState<DocSearchHit[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const term = q.trim();
  const active = term.length >= 3;
  const local = backendOf('dokumente') !== 'supabase';
  const cands = useMemo<SearchCandidate[]>(() => (local
    ? docs.flatMap((d) => d.revisions.filter((r) => r.file && isPdfFile(r.file) && (seeAll || r.status === 'gueltig')).map((r) => ({ docId: d.id, nr: d.nr, title: d.title, rev: r.rev, revStatus: r.status, fileSha: r.file!.sha256 })))
    : []), [docs, seeAll, local]);
  useEffect(() => {
    if (!active) { setHits(null); setError(''); return; }
    let off = false;
    setBusy(true);
    const t = setTimeout(() => {
      searchDocTexts(term, old && seeAll, cands)
        .then((h) => { if (!off) { setHits(h); setError(''); } })
        .catch((e) => { if (!off) { setHits(null); setError(e instanceof Error ? e.message : String(e)); } })
        .finally(() => { if (!off) setBusy(false); });
    }, 450);
    return () => { off = true; clearTimeout(t); };
  }, [term, active, old, seeAll, cands]);
  if (!active) return null;
  return (
    <Card title="Treffer im Text der PDF-Dateien" icon={<LuFileSearch />} right={<span className="text-xs text-slate-500">{busy ? 'sucht …' : hits ? `${hits.length} ${hits.length === 1 ? 'Fundstelle' : 'Fundstellen'}` : ''}</span>}>
      <div className="no-print mb-2 flex flex-wrap items-center gap-3 text-xs text-slate-600">
        {seeAll && <label className="inline-flex min-h-[32px] items-center gap-2 font-medium text-slate-700"><input type="checkbox" checked={old} onChange={(e) => setOld(e.target.checked)} className="h-4 w-4 accent-brand-700" data-testid="dok-textsearch-old" /> Auch ältere Revisionen und Entwürfe</label>}
        <span>{local ? 'Prototyp-Modus: einfache Wortsuche (ohne Wortformen).' : 'Gesucht wird im gelesenen Text der PDFs, mit Wortformen (Dichtung findet Dichtungen).'}</span>
      </div>
      {error && <Notice kind="err">Die Suche im Dateitext ist nicht möglich: {error}</Notice>}
      {!error && hits && hits.length === 0 && !busy && <p className="text-sm text-slate-600" data-testid="dok-textsearch-empty">Keine Treffer im Text hochgeladener PDFs. PDFs ohne lesbare Textschicht (Scans) werden nicht durchsucht.</p>}
      {hits && hits.length > 0 && (
        <ul className="divide-y divide-slate-100" data-testid="dok-textsearch-hits">
          {hits.map((h, i) => {
            const current = h.revStatus === 'gueltig';
            return (
              <li key={`${h.docId}-${h.rev}-${h.page}-${i}`} className="py-2">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Link to={current ? `/dokumente/${h.docId}` : `/dokumente/${h.docId}/druck/${h.rev}`} className="font-semibold text-brand-700 hover:underline">{h.nr} · {h.title}</Link>
                  <span className="rounded-full border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700">Rev. {h.rev}</span>
                  <span className={cx('rounded-full border px-2 py-0.5 text-[11px] font-semibold', current ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-amber-300 bg-amber-50 text-amber-900')}>{revStatusLabel(h.revStatus)}</span>
                  <span className="text-xs font-semibold text-slate-600">Seite {h.page}</span>
                </div>
                <p className="mt-1 break-words text-xs leading-relaxed text-slate-700"><Marked text={h.snippet} /></p>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------------
// Vergleich zweier PDF-Fassungen
// ---------------------------------------------------------------------------------------------------
const SegText = ({ segs, fallback }: { segs?: Seg[]; fallback: string }) => (segs && segs.length
  ? <>{segs.map((s, i) => (s.n ? <b key={i} className="rounded bg-amber-200 px-0.5 text-slate-900 underline decoration-amber-600">{s.t}</b> : <span key={i}>{s.t}</span>))}</>
  : <>{fallback}</>);

function ChangeBlock({ c, onlyNumbers, open }: { c: PageChange; onlyNumbers: boolean; open: boolean }) {
  const items = onlyNumbers ? c.items.filter((x) => x.numbersChanged) : c.items;
  if (onlyNumbers && !items.length) return null;
  const title = c.kind === 'verschoben' ? `Seite ${c.pageOld} → Seite ${c.page}: unverändert verschoben`
    : c.kind === 'neu' ? `Seite ${c.page}: neue Seite` : c.kind === 'entfernt' ? `Seite ${c.page}: entfällt` : `Seite ${c.page}${c.pageOld ? ` (vorher Seite ${c.pageOld})` : ''}: ${items.length} ${items.length === 1 ? 'Änderung' : 'Änderungen'}`;
  return (
    <details open={open} className="rounded-2xl border border-slate-200 bg-white" data-testid="dok-cmp-page">
      <summary className="min-h-[44px] cursor-pointer px-3 py-2.5 text-sm font-semibold text-slate-800">{title}{c.coarse ? <span className="ml-2 text-[11px] font-normal text-slate-500">grober Vergleich</span> : null}</summary>
      {items.length > 0 && (
        <ul className="space-y-1.5 border-t border-slate-100 px-3 py-2.5">
          {items.map((x, i) => (
            <li key={i} className="text-sm">
              {x.kind === 'neu' && <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-emerald-900"><b className="mr-1.5 text-[11px] uppercase">neu</b>{x.text}</div>}
              {x.kind === 'entfernt' && <div className="rounded-lg border border-red-300 bg-red-50 px-2 py-1 text-red-800"><b className="mr-1.5 text-[11px] uppercase">entfällt</b><span className="line-through decoration-red-400/70">{x.text}</span></div>}
              {x.kind === 'geaendert' && (
                <div className="space-y-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-amber-900">
                  <div><b className="mr-1.5 text-[11px] uppercase">geändert{x.numbersChanged ? ' · Zahl' : ''}</b></div>
                  <div className="text-red-800"><span className="mr-1 text-[11px] font-bold">vorher</span><SegText segs={x.oldSegs} fallback={x.old ?? ''} /></div>
                  <div><span className="mr-1 text-[11px] font-bold">nachher</span><SegText segs={x.newSegs} fallback={x.text} /></div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

function CompareBody({ d, a, b }: { d: Dokument; a: number; b: number }) {
  const version = useDocTextVersion();
  const [res, setRes] = useState<CompareResult | null>(null);
  const [err, setErr] = useState('');
  const [onlyNum, setOnlyNum] = useState(false);
  useEffect(() => {
    let off = false;
    setRes(null); setErr('');
    const ra = d.revisions.find((r) => r.rev === a), rb = d.revisions.find((r) => r.rev === b);
    if (!ra?.file || !rb?.file) return;
    Promise.all([loadPages(d.id, a), loadPages(d.id, b)]).then(([pa, pb]) => {
      if (off) return;
      const side = (label: string, sha: string, p: typeof pa) => ({ label, sha, data: p ? { status: p.status, pagesTotal: p.pagesTotal, pages: p.pages, truncatedFrom: p.truncatedFrom } : null });
      setRes(compareDocTexts(side(`Rev. ${a}`, ra.file!.sha256, pa), side(`Rev. ${b}`, rb.file!.sha256, pb)));
    }).catch((e) => { if (!off) setErr(e instanceof Error ? e.message : String(e)); });
    return () => { off = true; };
  }, [d, a, b, version]);
  if (err) return <Notice kind="err">Der Vergleich ist nicht möglich: {err}</Notice>;
  if (!res) return <p className="text-sm text-slate-600">Vergleich wird vorbereitet …</p>;
  return (
    <div className="space-y-3" data-testid="dok-cmp">
      {res.comparable && !res.sameFile && <p className="text-sm font-semibold text-slate-900" data-testid="dok-cmp-head">{compareHeadline(res)}{res.counts.zahlen ? ` · ${res.counts.zahlen} ${res.counts.zahlen === 1 ? 'Zahl' : 'Zahlen'} geändert` : ''}</p>}
      {res.reason && <Notice kind={res.comparable ? 'info' : 'warn'}><span data-testid="dok-cmp-reason">{res.reason}</span></Notice>}
      {res.notes.map((n, i) => <Notice key={i} kind="info">{n}</Notice>)}
      {res.comparable && res.counts.zahlen > 0 && (
        <label className="inline-flex min-h-[40px] items-center gap-2 text-sm font-medium text-slate-700"><input type="checkbox" checked={onlyNum} onChange={(e) => setOnlyNum(e.target.checked)} className="h-4 w-4 accent-brand-700" /> Nur geänderte Zahlen zeigen</label>
      )}
      <div className="space-y-2">{res.changes.map((c, i) => <ChangeBlock key={`${c.kind}-${c.page}-${i}`} c={c} onlyNumbers={onlyNum} open={i < 4} />)}</div>
    </div>
  );
}

/** Karte „PDF-Vergleich“ in der Dokumentansicht – nur bei Dokumenten mit mindestens zwei PDF-Fassungen */
export function PdfCompareCard({ d, r }: { d: Dokument; r: DokRevision }) {
  const pdfs = useMemo(() => d.revisions.filter((x) => x.file && isPdfFile(x.file)).sort((x, y) => x.rev - y.rev), [d.revisions]);
  const defB = pdfs.some((x) => x.rev === r.rev) ? r.rev : pdfs[pdfs.length - 1]?.rev ?? 0;
  const defA = [...pdfs].reverse().find((x) => x.rev < defB)?.rev ?? 0;
  const [a, setA] = useState(defA), [b, setB] = useState(defB);
  useEffect(() => { setA(defA); setB(defB); }, [defA, defB, d.id]);
  if (d.mode !== 'datei' || pdfs.length < 2) return null;
  const sel = (label: string, v: number, on: (n: number) => void) => (
    <label className="block text-xs font-semibold text-slate-700">{label}
      <select value={v} onChange={(e) => on(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal" data-testid={`dok-cmp-${label === 'Ältere Fassung' ? 'a' : 'b'}`}>
        {pdfs.map((x) => <option key={x.rev} value={x.rev}>Rev. {x.rev} · {revStatusLabel(x.status)}</option>)}
      </select>
    </label>
  );
  return (
    <Collapsible title="PDF-Vergleich zweier Revisionen" icon={<LuSearch aria-hidden />}>
      <div className="space-y-3">
        <p className="text-xs text-slate-600">Vergleicht den gelesenen Text beider PDFs Zeile für Zeile. Ohne lesbare Textschicht (Scan, Schrift als Pfade) wird das ausdrücklich gemeldet und nur Prüfsumme und Seitenanzahl verglichen.</p>
        <div className="grid gap-2 sm:grid-cols-2">{sel('Ältere Fassung', a, setA)}{sel('Neuere Fassung', b, setB)}</div>
        {a === b ? <Notice kind="info">Bitte zwei verschiedene Revisionen wählen.</Notice> : <CompareBody d={d} a={a} b={b} />}
      </div>
    </Collapsible>
  );
}
