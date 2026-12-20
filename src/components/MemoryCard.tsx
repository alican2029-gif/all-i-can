// „Das wissen wir schon“ (Paket 1.3): ruhige Kontextkarte in FMEA-Schritt 4–6 und 8D D4/D5.
// Rechnet deterministisch über die eigenen Daten (memoryLogic.ts), kein neues Modul, keine KI. Übernommen wird nur per Klick.
import { officialState } from '../lib/firstReviewLogic';
import { useMemo, useState } from 'react';
import { LuBrain, LuCheck, LuChevronDown, LuExternalLink } from 'react-icons/lu';
import { AP_LABEL } from '../lib/fmeaLogic';
import { rowSourcesForMemory } from '../lib/fmeaSourceLogic';
import { frozenLessonsOfDocs } from '../lib/lessonsLogic';
import { suggestForRow, type MemoryQuery, type MemorySource } from '../lib/memoryLogic';
import { useStore } from '../lib/store';
import type { Defect } from '../types';
import { Link } from '../lib/router';
import { resolveArticle } from '../lib/articleMatch';
import { cx } from '../lib/util';
import { Btn } from './ui';

export type MemoryPot = 'haeufigkeit' | 'ursache' | 'massnahme' | 'lessons';
export type MemoryApply = { kind: 'a'; value: number } | { kind: 'cause' | 'failureMode'; text: string } | { kind: 'measure'; text: string };

const SHOW = 3;
const TYPE_LABEL: Record<MemorySource['type'], string> = { defect: 'Meldung', '8d': '8D', fmea: 'FMEA', analyse: 'Analyse' };

function Chips({ sources, proof }: { sources: (MemorySource & { proof?: string })[]; proof?: boolean }) {
  const [all, setAll] = useState(false);
  const list = all ? sources : sources.slice(0, SHOW);
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {list.map((s) => (
        <Link key={`${s.type}${s.id}`} to={s.to} data-testid="memory-source" title={`${TYPE_LABEL[s.type]} ${s.nr} öffnen${proof && s.proof ? ` – ${s.proof}` : ''}`}
          className="inline-flex items-center gap-1 rounded-full border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-800 hover:bg-brand-100">
          {s.nr}<LuExternalLink aria-hidden className="text-[11px]" />
        </Link>
      ))}
      {sources.length > SHOW && <button type="button" onClick={() => setAll(!all)} className="rounded-full px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100">{all ? 'weniger' : `+${sources.length - SHOW} weitere`}</button>}
    </span>
  );
}

function Pot({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="space-y-2"><h4 className="text-xs font-bold uppercase tracking-wide text-slate-600">{title}</h4>{children}</section>;
}

function More<T>({ items, render }: { items: T[]; render: (x: T) => React.ReactNode }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className="space-y-2">{(all ? items : items.slice(0, SHOW)).map(render)}</ul>
      {items.length > SHOW && <button type="button" onClick={() => setAll(!all)} className="text-xs font-semibold text-brand-700 hover:underline">{all ? 'Weniger anzeigen' : `${items.length - SHOW} weitere anzeigen`}</button>}
    </>
  );
}

export function MemoryCard({ query: rawQuery, articleText, pots, locked, lockedReason = 'Gesperrt – hier lässt sich nichts übernehmen.', onApply, defaultOpen = false, tid = 'memory' }: {
  query: MemoryQuery; /** Artikeltext (Altdaten ohne Verweis), wird über den Artikelstamm aufgelöst */ articleText?: string; pots: MemoryPot[]; locked: boolean; lockedReason?: string; onApply: (a: MemoryApply) => void; defaultOpen?: boolean; tid?: string;
}) {
  const defects = useStore((s) => officialState(s).defects); const analyses = useStore((s) => s.analyses); const reports = useStore((s) => s.reports);
  const fmea = useStore((s) => s.fmea); const fmeaDocs = useStore((s) => s.fmeaDocs); const measures = useStore((s) => s.measures);
  const fmeaSources = useStore((s) => s.fmeaSources);
  const groups = useStore((s) => s.productGroups); const products = useStore((s) => s.products); const variants = useStore((s) => s.productVariants);
  const [open, setOpen] = useState(defaultOpen);
  const stock = useMemo(() => ({ productGroups: groups, products, productVariants: variants }), [groups, products, variants]);
  const query = useMemo<MemoryQuery>(() => ({ ...rawQuery, articleRef: rawQuery.articleRef ?? resolveArticle(articleText, null, stock)?.ref ?? null }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(rawQuery), articleText, stock]);
  const articleOf = useMemo(() => (d: Defect) => resolveArticle(d.article, d.articleRef, stock)?.ref ?? d.articleRef, [stock]);
  const qKey = JSON.stringify([query.articleRef, query.step, query.failureMode, query.cause, query.failureKind, query.rating, query.exclude]);
  const lessonsFrozen = useMemo(() => frozenLessonsOfDocs(fmeaDocs), [fmeaDocs]);
  const res = useMemo(() => suggestForRow(query, { defects, analyses, reports, fmea, fmeaDocs, measures, articleOf, rowSources: rowSourcesForMemory(fmeaSources), lessons: lessonsFrozen }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [qKey, defects, analyses, reports, fmea, fmeaDocs, measures, articleOf, fmeaSources, lessonsFrozen]);

  const f = res.frequency;
  const showA = pots.includes('haeufigkeit');
  const causes = pots.includes('ursache') ? res.causes : [];
  const meas = pots.includes('massnahme') ? res.measures : [];
  const lessons = pots.includes('lessons') ? res.lessons : [];
  const aHit = showA && f.suggestedA != null;
  const aInfo = showA && f.suggestedA == null && f.basis > 0;
  const count = (aHit ? 1 : 0) + causes.length + meas.length + lessons.length;
  const apply = (a: MemoryApply) => { if (!locked) onApply(a); };
  const lockTitle = locked ? lockedReason : undefined;

  if (!count && !aInfo) {
    return <p data-testid={`${tid}-empty`} className="no-print flex items-center gap-1.5 text-xs text-slate-500"><LuBrain aria-hidden /> Das wissen wir schon: noch keine belastbaren Treffer.</p>;
  }
  return (
    <div data-testid={tid} className="no-print rounded-2xl border border-brand-200 bg-brand-50/60">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-sm font-bold text-brand-900">
        <span className="flex min-w-0 items-center gap-2"><LuBrain aria-hidden className="shrink-0" /> <span>Das wissen wir schon</span>
          <span data-testid={`${tid}-count`} className="rounded-full bg-brand-700 px-2 py-0.5 text-[11px] font-bold text-white">{count || 'Hinweis'}</span></span>
        <LuChevronDown aria-hidden className={cx('shrink-0 transition', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="space-y-4 border-t border-brand-200 px-3.5 py-3 text-sm text-slate-800">
          {showA && (aHit || aInfo) && (
            <Pot title="Häufigkeit aus dem Feld">
              <div data-testid="memory-a" className="space-y-1.5 rounded-xl bg-white p-2.5 ring-1 ring-slate-200">
                <p className="text-xs font-semibold text-slate-600">{f.basisText} · {f.scopeLabel}</p>
                {aHit ? (
                  <>
                    <p>Vorschlag <b>Auftreten A = {f.suggestedA}</b>{query.rating ? <> (aktuell {query.rating.a})</> : null}.
                      {f.apBefore && f.apAfter && <span className="text-slate-600"> Aufgabenpriorität {AP_LABEL[f.apBefore]}{f.apBefore !== f.apAfter ? <> → <b>{AP_LABEL[f.apAfter]}</b></> : ' bleibt'}{f.needsActionAfter ? ', Maßnahmenpflicht' : ''}.</span>}</p>
                    <p className="text-xs text-slate-500">Gezählt werden Meldungen, keine Stückzahlen – im Team bestätigen.</p>
                  </>
                ) : <p className="text-slate-600">{f.reason}</p>}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Chips sources={f.sources} />
                  {aHit && <Btn small variant="soft" className="min-h-[36px]" icon={<LuCheck />} disabled={locked || query.rating?.a === f.suggestedA} title={lockTitle ?? (query.rating?.a === f.suggestedA ? 'Der Wert ist schon so eingetragen.' : undefined)} data-testid="memory-apply-a" onClick={() => apply({ kind: 'a', value: f.suggestedA! })}>Übernehmen</Btn>}
                </div>
              </div>
            </Pot>
          )}
          {causes.length > 0 && (
            <Pot title="Frühere Ursachen und Fehlerarten">
              <More items={causes} render={(c) => (
                <li key={c.key} data-testid="memory-cause" className="space-y-1.5 rounded-xl bg-white p-2.5 ring-1 ring-slate-200">
                  <p className="line-clamp-4 whitespace-pre-line" title={c.text}><span className="mr-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-700">{c.label}</span>{c.text}</p>
                  <p className="text-xs text-slate-500">{c.n === 1 ? '1 Quelle' : `${c.n} Quellen`}{c.confirmed ? ' · bestätigt' : ''}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2"><Chips sources={c.sources} />
                    <Btn small variant="soft" className="min-h-[36px]" icon={<LuCheck />} disabled={locked} title={lockTitle} data-testid="memory-apply-cause" onClick={() => apply({ kind: c.field, text: c.text })}>Übernehmen</Btn></div>
                </li>
              )} />
            </Pot>
          )}
          {meas.length > 0 && (
            <Pot title="Nachweislich wirksame Maßnahmen">
              <More items={meas} render={(m) => (
                <li key={m.key} data-testid="memory-measure" className="space-y-1.5 rounded-xl bg-white p-2.5 ring-1 ring-slate-200">
                  <p>{m.text}</p>
                  <p className="text-xs font-semibold text-emerald-800">{m.sources.map((s) => s.proof).join(' · ')}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2"><Chips sources={m.sources} proof />
                    <Btn small variant="soft" className="min-h-[36px]" icon={<LuCheck />} disabled={locked} title={lockTitle} data-testid="memory-apply-measure" onClick={() => apply({ kind: 'measure', text: m.text })}>Übernehmen</Btn></div>
                </li>
              )} />
            </Pot>
          )}
          {lessons.length > 0 && (
            <Pot title="Erkenntnisse früherer FMEA">
              <More items={lessons} render={(l) => (
                <li key={l.key} data-testid="memory-lesson" className="space-y-1.5 rounded-xl bg-white p-2.5 ring-1 ring-slate-200">
                  <p className="whitespace-pre-line"><span className="mr-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-700">{l.label}</span>{l.text}</p>
                  <p className="text-xs text-slate-500">Passt, weil: {l.why} · aus der freigegebenen FMEA</p>
                  <Chips sources={l.sources} />
                </li>
              )} />
            </Pot>
          )}
          {locked && pots.some((p) => p !== 'lessons') && <p className="text-xs text-slate-600">{lockedReason}</p>}
        </div>
      )}
    </div>
  );
}
