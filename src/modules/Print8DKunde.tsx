// Kunden-PDF des 8D (Paket 5.1a): druckt NUR den freigegebenen Snapshot der Kundenfassung (feste Kopfdaten, eine Funktion, optional eine
// Ansprechperson, Abschnitte D2–D8) – kein Fallback auf interne Felder, kein Audit-Anhang, keine Teamliste.
// Ohne Freigabe nur für Bearbeitung als Vorschau mit Wasserzeichen „ENTWURF – NICHT FÜR KUNDEN FREIGEGEBEN“.
import { useEffect } from 'react';
import { LuArrowLeft, LuPrinter } from 'react-icons/lu';
import { useStore } from '../lib/store';
import { usePerm } from '../lib/perm';
import { Link } from '../lib/router';
import { fmtDate } from '../lib/util';
import { orgLine } from '../lib/brand';
import { Empty, Btn } from '../components/ui';
import { OrgMark } from '../components/OrgMark';
import { usePrintRunning } from '../components/PrintDoc';
import { KIND_LABEL, SECTIONS, WATERMARK, pickForPrint, publicView, shortHash } from '../lib/customerViewLogic';
import { loadCustomerViews, useCustomerViews, viewsOfReport } from '../lib/customerViewStore';

export function Print8DKunde({ id, version }: { id: string; version?: string }) {
  const perm = usePerm();
  const r = useStore((s) => s.reports.find((x) => x.id === id));
  const company = useStore((s) => s.company);
  const { views, loaded } = useCustomerViews();
  useEffect(() => { void loadCustomerViews(); }, []);
  const ver = version && /^\d+$/.test(version) ? Number(version) : undefined;
  const { view, draft } = pickForPrint(viewsOfReport(views, id), ver);
  const pv = view ? publicView(view) : null;
  const showDraft = draft && perm.edit8D;
  const foot = pv ? (pv.status === 'freigegeben' ? `Kundenfassung ${pv.report} · Stand ${pv.version} · ${KIND_LABEL[pv.kind]} · SHA-256 ${shortHash(pv.hash)}` : `Kundenfassung ${pv.report} · ${WATERMARK}`) : '';
  usePrintRunning(foot, `${orgLine() || company?.name || ''}`);

  if (!r) return <Empty>8D-Report nicht gefunden.</Empty>;
  if (!loaded) return <Empty>Wird geladen …</Empty>;
  if (!pv || (draft && !showDraft)) return (
    <div className="p-6"><Link to={`/8d/${id}`} className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline"><LuArrowLeft /> Zurück zum Report</Link>
      <div className="mt-4"><Empty>Für diesen 8D gibt es noch keine für Kunden freigegebene Fassung.</Empty></div></div>
  );
  return (
    <div className={showDraft ? 'watermark' : ''} data-print-doc>
      <style>{'@page{size:A4 portrait;margin:14mm 12mm 16mm 12mm}.watermark::before{content:"' + WATERMARK + '" !important;font-size:34px !important;letter-spacing:2px !important;white-space:normal !important;width:80% !important;text-align:center !important;line-height:1.15 !important;overflow:visible !important;color:rgba(24,24,27,.22) !important}.draft-banner{border:3px solid #18181b;padding:6px 10px;margin-bottom:10px;text-align:center;font-weight:800;letter-spacing:.08em;font-size:13px;color:#18181b;background:#fff}'}</style>
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <Link to={`/8d/${id}`} className="inline-flex min-h-12 items-center gap-1 text-sm font-semibold text-brand-700 hover:underline"><LuArrowLeft /> Zurück zum Report</Link>
        <div className="ml-auto flex items-center gap-2">
          {showDraft && <span className="rounded bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-900">Entwurf – nicht für Kunden freigegeben</span>}
          <Btn icon={<LuPrinter />} onClick={() => window.print()} data-testid="print-btn">Drucken / als PDF speichern</Btn>
        </div>
      </div>
      <article className="paper print-area text-[12px] leading-snug text-slate-900" data-testid="print-kunde">
        {showDraft && <div className="draft-banner avoid-break" data-testid="draft-banner">ENTWURF – NICHT FREIGEGEBEN · nicht an Kunden weitergeben</div>}
        <header className="mb-4 flex items-start justify-between gap-6 border-b-[3px] pb-3" style={{ borderColor: '#18181b' }}>
          <div className="flex items-center gap-3"><OrgMark size={44} /><div className="text-[11px] font-medium text-slate-700">{orgLine() || company?.name || ''}</div></div>
          <div className="text-right">
            <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-600">{KIND_LABEL[pv.kind]} zur Reklamation</div>
            <h1 className="text-[19px] font-extrabold leading-tight text-slate-900">{pv.report}</h1>
            {pv.status === 'freigegeben' && <div className="text-[11px] text-slate-600">Stand {pv.version} · {pv.releasedAt ? fmtDate(pv.releasedAt) : ''}</div>}
          </div>
        </header>
        <table className="avoid-break mb-4 w-full border-collapse text-[11px]"><tbody>
          <tr>{[['Reklamation', pv.head.nr], ['Kunde', pv.head.customer || '–'], ['Artikel', pv.head.article || '–'], ['Charge / Auftrag', pv.head.batch || '–'], ['Menge', pv.head.qty ?? '–']].map(([k, v]) => <th key={String(k)} className="border border-slate-300 bg-slate-100 px-2 py-1 text-left text-[11px] font-semibold uppercase text-slate-600">{k}</th>)}</tr>
          <tr>{[pv.head.nr, pv.head.customer || '–', pv.head.article || '–', pv.head.batch || '–', pv.head.qty ?? '–'].map((v, i) => <td key={i} className="border border-slate-300 px-2 py-1 align-top">{v}</td>)}</tr>
        </tbody></table>
        {SECTIONS.map((s) => pv.sections[s.key].trim() ? (
          <section key={s.key} className="mb-3 avoid-break">
            <h2 className="mb-1 border-b-2 border-slate-800 pb-0.5 text-[13px] font-extrabold">{s.label}</h2>
            <p className="whitespace-pre-wrap text-[12.5px]">{pv.sections[s.key]}</p>
          </section>
        ) : null)}
        <section className="mt-6 avoid-break text-[11.5px]">
          <div className="font-bold">Ansprechstelle</div>
          <div>{pv.contactFunction}{pv.contactPerson ? ` · ${pv.contactPerson}` : ''}</div>
        </section>
      </article>
    </div>
  );
}
