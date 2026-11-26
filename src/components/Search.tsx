import { useEffect, useMemo, useRef, useState } from 'react';
import { kindLabel } from '../lib/dokKinds';
import { LuSearch } from 'react-icons/lu';
import { useStore } from '../lib/store';
import { canAccess } from '../lib/perm';
import { ownerLabel, procNr } from '../lib/mapLogic';
import { go } from '../lib/router';
import { cx } from '../lib/util';
import { assetBase } from '../lib/assetLogic';

interface Hit { kind: string; title: string; sub: string; to: string; score: number }

/** Globale Suche über Meldungen, Analysen, 8D, FMEA, Prüfaufträge, Maßprotokolle – nur was die Rolle sehen darf. Strg/⌘ + K. */
export function GlobalSearch() {
  const s = useStore((x) => x);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); ref.current?.focus(); setOpen(true); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);
  const hits = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2) return [];
    const m = (...f: (string | undefined | null)[]) => { const txt = f.filter(Boolean).join(' ').toLowerCase(); if (!txt.includes(t)) return 0; return f[0]?.toLowerCase().startsWith(t) ? 3 : f[0]?.toLowerCase().includes(t) ? 2 : 1; };
    const out: Hit[] = [];
    const role = s.role;
    if (canAccess(role, 'fehler')) s.defects.filter((d) => role !== 'melder' || d.reporterRole === 'melder').forEach((d) => { const sc = m(d.nr, d.article, d.batch, d.fehlerbild, d.errorType, d.description); if (sc) out.push({ kind: 'Meldung', title: `${d.nr} · ${d.article}`, sub: `${d.errorType}${d.fehlerbild ? ' · ' + d.fehlerbild : ''} · ${d.batch}`, to: `/fehler/${d.id}`, score: sc }); });
    if (canAccess(role, 'projekte')) s.projects.forEach((p) => { const sc = m(p.nr, p.title, p.product, p.goal, p.lead, ...p.reqs.map((r) => r.text), ...p.tasks.map((t) => t.title)); if (sc) out.push({ kind: 'Projekt', title: `${p.nr} · ${p.title}`, sub: `${p.cls}-Projekt · ${p.lead}`, to: `/projekte/${p.id}`, score: sc }); });
    if (canAccess(role, 'audit')) s.audits.filter((a) => role !== 'leser' || a.status === 'abgeschlossen').forEach((a) => { const sc = m(a.nr, a.title, a.scope, a.process, a.article, ...a.findings.map((f) => f.text)); if (sc) out.push({ kind: 'Audit', title: `${a.nr} · ${a.title}`, sub: `${a.date} · ${a.findings.length} Feststellungen`, to: `/audit/${a.id}`, score: sc }); });
    if (canAccess(role, 'sfm')) s.sfmPoints.forEach((p) => { const sc = m(p.nr, p.title, p.description, p.article, p.area, p.sofort, p.lang); if (sc) out.push({ kind: 'Shopfloor', title: `${p.nr} · ${p.title}`, sub: `${p.area}${p.closedAt ? ' · erledigt' : ''}`, to: `/sfm/${p.id}`, score: sc }); });
    if (canAccess(role, 'analyse')) s.analyses.forEach((a) => { const sc = m(a.nr, a.problem, a.rootCause); if (sc) out.push({ kind: 'Analyse', title: `${a.nr}`, sub: a.problem.slice(0, 80), to: `/analyse/${a.id}`, score: sc }); });
    if (canAccess(role, '8d')) s.reports.filter((r) => role !== 'leser' || r.status === 'freigegeben').forEach((r) => { const sc = m(r.nr, r.title, r.d2Problem, r.d4RootCause); if (sc) out.push({ kind: '8D', title: `${r.nr} · ${r.title || ''}`, sub: (r.d2Problem || '').slice(0, 80), to: `/8d/${r.id}`, score: sc }); });
    if (canAccess(role, 'fmea')) s.fmeaDocs.filter((d) => role !== 'leser' || d.status === 'freigegeben').forEach((d) => { const sc = m(d.nr, d.title); if (sc) out.push({ kind: 'FMEA', title: `${d.nr} · ${d.title}`, sub: d.type === 'dfmea' ? 'Design-FMEA' : 'Prozess-FMEA', to: `/fmea/${d.id}`, score: sc }); });
    if (canAccess(role, 'pruef')) s.orders.forEach((o) => { const sc = m(o.nr, o.orderNo, o.articleNo, o.article, o.supplier); if (sc) out.push({ kind: 'Prüfauftrag', title: `${o.nr} · ${o.article}`, sub: `${o.supplier} · Bestellung ${o.orderNo}`, to: `/pruef/${o.id}`, score: sc }); });
    if (canAccess(role, 'mass')) s.protocols.filter((p) => role !== 'leser' || p.status === 'freigegeben').forEach((p) => { const sc = m(p.nr, p.artBez, p.artNr, p.drawingNo, p.lieferant); if (sc) out.push({ kind: 'Maßprotokoll', title: `${p.nr} · ${p.artBez}`, sub: `${p.artNr} · ${p.lieferant}`, to: `/mass/${p.id}`, score: sc }); });
    // Dokumente: Melder und Leser finden nur, was gerade gültig ist
    (s.assets ?? []).filter((a) => canAccess(role, a.kind === 'pruefmittel' ? 'pruefmittel' : 'anlagen')).forEach((a) => { const sc = m(a.nr, a.name, a.serial, a.location, a.owner); if (sc) out.push({ kind: a.kind === 'pruefmittel' ? 'Prüfmittel' : 'Anlage', title: `${a.nr} · ${a.name}`, sub: `${a.location}${a.active ? '' : ' · ausgeschieden'}`, to: `${assetBase(a.kind)}/${a.id}`, score: sc }); });
    if (canAccess(role, 'struktur')) {
      (s.mapProcesses ?? []).filter((p) => p.active).forEach((p) => { const o = ownerLabel(s, p); const sc = m(p.name, p.purpose, o.role, o.holder); if (sc) out.push({ kind: 'Prozess', title: `${procNr(s, p)} · ${p.name}`, sub: `${o.role}${o.holder ? ` | ${o.holder}` : ''}`, to: `/struktur/karte/${p.id}`, score: sc }); });
      (s.orgRoles ?? []).filter((r) => r.active).forEach((r) => { const sc = m(r.title, r.holder, r.deputy); if (sc) out.push({ kind: 'Rolle', title: r.title, sub: r.holder || 'unbesetzt', to: `/struktur/organigramm/${r.id}`, score: sc }); });
    }
    if (canAccess(role, 'risiken')) {
      (s.risks ?? []).filter((r) => r.active).forEach((r) => { const sc = m(r.nr, r.title, r.description, r.owner, r.supplier); if (sc) out.push({ kind: r.kind === 'chance' ? 'Chance' : 'Risiko', title: `${r.nr} · ${r.title}`, sub: `Wert ${r.impact * r.likelihood} · ${r.owner}`, to: `/risiken/matrix/${r.id}`, score: sc }); });
    }
    if (canAccess(role, 'managementbewertung')) {
      (s.reviews ?? []).forEach((r) => { const sc = m(r.nr, 'Managementbewertung', 'Management Review', r.aiSummary); if (sc) out.push({ kind: 'Managementbewertung', title: r.nr, sub: r.status === 'freigegeben' ? 'freigegeben' : 'Entwurf', to: `/managementbewertung/${r.id}`, score: sc }); });
    }
    if (canAccess(role, 'dokumente')) (s.dokumente ?? []).filter((d) => role === 'bearbeiter' || role === 'leitung' || d.revisions.some((r) => r.status === 'gueltig')).forEach((d) => { const v = d.revisions.find((r) => r.status === 'gueltig') ?? d.revisions[d.revisions.length - 1]; const sc = m(d.nr, d.title, d.process, d.owner, v?.purpose, ...(v?.steps ?? []).map((x) => x.text), ...(v?.flow?.nodes ?? []).map((x) => x.title)); if (sc) out.push({ kind: 'Dokument', title: `${d.nr} · ${d.title}`, sub: `${kindLabel(d.kind)} · Rev. ${v?.rev ?? 1}${d.revisions.some((r) => r.status === 'gueltig') ? '' : d.withdrawnAt ? ' · zurückgezogen' : ' · Entwurf'}`, to: `/dokumente/${d.id}`, score: sc }); });
    return out.sort((a, b) => b.score - a.score).slice(0, 12);
  }, [q, s]);
  const pick = (h?: Hit) => { if (!h) return; go(h.to); setQ(''); setOpen(false); ref.current?.blur(); };
  return (
    <div className="relative min-w-0 flex-1 md:max-w-md" data-testid="global-search">
      <LuSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
      <input ref={ref} value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); setSel(0); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setSel(Math.min(sel + 1, hits.length - 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(Math.max(sel - 1, 0)); } else if (e.key === 'Enter') pick(hits[sel]); else if (e.key === 'Escape') { setOpen(false); ref.current?.blur(); } }}
        aria-label="Suche" placeholder="Suche: Meldung, 8D, Artikel, Bestellung …" className="w-full rounded-full border border-slate-200 bg-white/90 py-1.5 pl-9 pr-12 text-sm shadow-sm placeholder:text-slate-500 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/60" />
      <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-slate-200 px-1.5 text-[10px] text-slate-500 lg:block">⌘K</kbd>
      {open && q.trim().length >= 2 && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1.5 max-h-[60vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl" role="listbox">
          {hits.length === 0 ? <p className="px-3 py-2 text-sm text-slate-500">Keine Treffer.</p> : hits.map((h, i) => (
            <button key={h.to} type="button" role="option" aria-selected={i === sel} onMouseDown={(e) => { e.preventDefault(); pick(h); }} onMouseEnter={() => setSel(i)} className={cx('flex w-full items-start gap-2 rounded-xl px-3 py-2 text-left', i === sel ? 'bg-brand-50' : '')}>
              <span className="mt-0.5 w-20 shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-center text-[10px] font-bold uppercase text-slate-600">{h.kind}</span>
              <span className="min-w-0"><span className="block truncate text-sm font-semibold text-slate-900">{h.title}</span><span className="block truncate text-xs text-slate-500">{h.sub}</span></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
