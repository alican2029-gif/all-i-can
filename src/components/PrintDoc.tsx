import { useEffect, type ReactNode } from 'react';
import { LuArrowLeft, LuPrinter } from 'react-icons/lu';
import { LEVEL_LABEL, ROLE_LABEL, type AuditEntry } from '../types';
import { useStore } from '../lib/store';
import { Link } from '../lib/router';
import { usePrintAudit } from './printAudit';
import { currentName, useCurrentUser } from '../lib/auth';
import { APP, orgLine } from '../lib/brand';
import { cx, fmtDate, fmtDateTime } from '../lib/util';
import { Wordmark } from './Logo';
import { OrgMark } from './OrgMark';
import { Btn } from './ui';

export type DocStatus = 'freigegeben' | 'in_pruefung' | 'entwurf';
const STATUS_TEXT: Record<DocStatus, string> = { freigegeben: 'FREIGEGEBEN', in_pruefung: 'IN PRÜFUNG', entwurf: 'ENTWURF' };
/** „ALL I CAN“ nicht doppelt, wenn der Firmenname gleich lautet */
export const brandLine = (company?: string | null) => (company && company.replace(/\s+/g, '').toLowerCase() !== APP.replace(/\s+/g, '').toLowerCase() ? `${APP} · ${company}` : APP);
export interface Sig { role: string; name?: string | null; at?: string | null; electronic?: boolean }

/** Setzt die laufende Kopf-/Fußzeile (CSS @page-Randfelder) für die Dauer der Druckansicht */
export function usePrintRunning(top: string, left: string) {
  useEffect(() => {
    const r = document.documentElement.style;
    const q = (s: string) => JSON.stringify(s);
    const prev = [r.getPropertyValue('--pd-top'), r.getPropertyValue('--pd-left')];
    r.setProperty('--pd-top', q(top)); r.setProperty('--pd-left', q(left));
    return () => { r.setProperty('--pd-top', prev[0]); r.setProperty('--pd-left', prev[1]); };
  }, [top, left]);
}

interface Props {
  docType: string; docNo: string; title: string; subtitle?: ReactNode; status: DocStatus; rev?: string | number;
  created: { by?: string | null; at?: string | null }; released?: { by?: string | null; at?: string | null; hash?: string | null } | null;
  validFrom?: string | null; classification?: string; landscape?: boolean;
  /** Fassung aus dem Archiv: Stempel und Wasserzeichen UNGÜLTIG statt des normalen Status */
  voidLabel?: string;
  /** „Erstellt von“ aus dem ersten Audit-Eintrag (erfassende Person) statt aus `created.by` */
  creatorFromAudit?: boolean;
  back: { to: string; label: string }; toolbar?: ReactNode;
  meta?: [string, ReactNode][]; signatures?: Sig[];
  /** Vorgang im Audit-Trail – für Integritätsnachweis und Anhang */
  entity?: { type: AuditEntry['entityType'] | AuditEntry['entityType'][]; id: string | string[] }; auditAppendix?: boolean;
  children: ReactNode;
}

const TH = 'border border-slate-300 bg-slate-100 px-2 py-1 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-700';
const TD = 'border border-slate-300 px-2 py-1 align-top';

export function PrintDoc(p: Props) {
  const user = useCurrentUser();
  const company = useStore((s) => s.company);
  const { entries, chainText, state } = usePrintAudit(p.entity);
  const printedAt = fmtDateTime(new Date().toISOString());
  const draft = p.status !== 'freigegeben' && !p.voidLabel;
  const statusText = p.voidLabel ?? STATUS_TEXT[p.status];
  const org = orgLine() || company?.name || '';
  const rev = p.rev ?? 1;
  usePrintRunning(
    `${p.docType} ${p.docNo} · Rev. ${rev} · ${statusText}`,
    `${brandLine(company?.name)} · Ausdruck ${printedAt} · ${currentName() ?? '–'} · Kopie ohne Änderungsdienst`,
  );
  const last = entries[entries.length - 1];
  const creator = p.creatorFromAudit ? (entries.find((e) => /angelegt/i.test(e.text)) ?? entries[0])?.user : undefined;
  const createdBy = creator || p.created.by;
  const sigs: Sig[] = (p.signatures ?? [
    { role: 'Erstellt', name: p.created.by, at: p.created.at },
    { role: 'Freigegeben', name: p.released?.by, at: p.released?.at, electronic: !!p.released?.at },
  ]).map((x) => (creator && x.role === 'Erstellt' ? { ...x, name: creator } : x));
  return (
    <div className={cx(draft && 'watermark', p.voidLabel && 'watermark watermark-void')} data-print-doc>
      {p.landscape && <style>{'@page{size:A4 landscape;margin:12mm 10mm 14mm 10mm}'}</style>}
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <Link to={p.back.to} className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline"><LuArrowLeft /> {p.back.label}</Link>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {p.voidLabel && <span className="rounded bg-red-100 px-2 py-1 text-xs font-semibold text-red-900">Ungültige Fassung aus dem Archiv – nicht mehr anwenden</span>}
          {draft && <span className="rounded bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-900">Nicht freigegeben – Ausdruck trägt das Wasserzeichen ENTWURF</span>}
          {p.toolbar}
          {state === 'error' && <span className="rounded bg-red-100 px-2 py-1 text-xs font-semibold text-red-900" role="alert">Audit-Trail nicht vom Server geladen – bitte Seite neu laden</span>}
          <Btn icon={<LuPrinter />} disabled={state === 'loading'} onClick={() => window.print()} data-testid="print-btn">{state === 'loading' ? 'Audit-Trail wird geladen …' : 'Drucken / als PDF speichern'}</Btn>
        </div>
      </div>

      <article className={cx('paper print-area text-[11.5px] leading-snug text-slate-900', p.landscape && 'paper-wide')} data-testid="print-doc">
        {/* Kopf */}
        <header className="mb-4 flex items-start justify-between gap-6 border-b-[3px] pb-3" style={{ borderColor: '#18181b' }}>
          <div className="flex items-center gap-3">
            <OrgMark size={44} />
            <div className="leading-tight"><Wordmark className="text-lg" /><div className="text-[11px] font-medium text-slate-600">QM &amp; QS Suite</div>{org && <div className="mt-0.5 text-[10.5px] font-semibold text-slate-700">{org}</div>}</div>
          </div>
          <div className="text-right">
            <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-600">{p.docType}</div>
            <h1 className="text-[19px] font-extrabold leading-tight text-slate-900" style={{ color: '#18181b' }}>{p.title}</h1>
            {p.subtitle && <div className="text-[11px] text-slate-600">{p.subtitle}</div>}
            <span className={cx('mt-1 inline-block rounded-full border px-3 py-0.5 text-[10.5px] font-extrabold tracking-wide', p.voidLabel ? 'border-red-400 bg-red-50 text-red-800' : draft ? 'border-amber-400 bg-amber-50 text-amber-900' : 'border-emerald-400 bg-emerald-50 text-emerald-800')} data-testid="print-status">{statusText}</span>
          </div>
        </header>

        {/* Dokumentenlenkung (ISO 9001, 7.5.3) */}
        <table className="avoid-break mb-4 w-full border-collapse text-[10.5px]" data-testid="doc-control">
          <tbody>
            <tr><th className={TH}>Dokument-Nr.</th><th className={TH}>Revision</th><th className={TH}>Status</th><th className={TH}>Gültig ab</th><th className={TH}>Klassifizierung</th></tr>
            <tr><td className={cx(TD, 'whitespace-nowrap font-mono font-semibold')}>{p.docNo}</td><td className={TD}>{rev}</td><td className={TD}>{statusText}</td><td className={TD}>{p.validFrom ? fmtDate(p.validFrom) : p.released?.at ? fmtDate(p.released.at) : '– (nicht freigegeben)'}</td><td className={TD}>{p.classification ?? 'Intern'}</td></tr>
            <tr><th className={TH}>Erstellt von</th><th className={TH}>Erstellt am</th><th className={TH}>Freigegeben von</th><th className={TH}>Freigegeben am</th><th className={TH}>Integritätsnachweis</th></tr>
            <tr><td className={TD}>{createdBy || '–'}</td><td className={TD}>{p.created.at ? fmtDate(p.created.at) : '–'}</td><td className={TD}>{p.released?.by || '–'}</td><td className={TD}>{p.released?.at ? fmtDateTime(p.released.at) : '–'}</td>
              <td className={cx(TD, 'break-all font-mono text-[10.5px]')}>{p.released?.hash ? `SHA-256 ${p.released.hash}` : last ? `Audit-Trail #${entries.length} · ${last.hash}` : '–'}{p.entity && <div className="font-sans text-[9px] text-slate-500">{chainText}</div>}</td></tr>
          </tbody>
        </table>

        {p.meta && p.meta.length > 0 && (
          <table className="avoid-break mb-4 w-full border-collapse text-[11px]"><tbody>
            {Array.from({ length: Math.ceil(p.meta.length / 2) }, (_, i) => p.meta!.slice(i * 2, i * 2 + 2)).map((pair, i) => (
              <tr key={i}>{pair.map(([k, v]) => [<th key={k + 'k'} className="w-36 border border-slate-300 px-2 py-1 text-left font-semibold" style={{ background: '#e4e4e7', color: '#18181b' }}>{k}</th>, <td key={k + 'v'} className={TD}>{v || '–'}</td>])}{pair.length === 1 && <td colSpan={2} className="border border-slate-300" />}</tr>
            ))}
          </tbody></table>
        )}

        {p.children}

        {/* Unterschriften und Hinweis bleiben zusammen: der Hinweis steht nie allein auf einer Folgeseite */}
        <div className="avoid-break" data-testid="closing-block">
        <section className="avoid-break mt-6" data-testid="signatures">
          <h2 className="mb-2 border-b-2 border-slate-800 pb-1 text-[12px] font-extrabold">Erstellung und Freigabe</h2>
          <div className={cx('grid items-start', sigs.length === 4 ? 'grid-cols-4 gap-4' : sigs.length >= 3 ? 'grid-cols-3 gap-6' : 'grid-cols-2 gap-6')}>
            {sigs.map((s) => (
              <div key={s.role} className="flex min-w-0 flex-col text-[10.5px]">
                <div className="flex h-12 items-end">{s.electronic && s.at ? <span className="rounded border border-emerald-500 px-2 py-1 font-semibold text-emerald-800">✓ elektronisch freigegeben {fmtDateTime(s.at)}</span> : null}</div>
                <div className="border-t border-slate-700 pt-1"><b>{s.role}</b>{s.name ? <>: {s.name}</> : null}</div>
                <div className="text-slate-500">Datum: {s.at ? fmtDate(s.at) : ''}{s.electronic ? '' : ' · Unterschrift'}</div>
              </div>
            ))}
          </div>
        </section>

        {/* Rechtlicher Hinweis */}
        <section className="avoid-break mt-5 rounded border border-slate-300 bg-slate-50 p-2.5 text-[10.5px] leading-relaxed text-slate-700" data-testid="legal">
          <b className="text-slate-800">Hinweis zur Gültigkeit:</b> Dieses Dokument wurde in {APP} elektronisch erstellt{p.voidLabel ? ' und freigegeben; diese Fassung ist inzwischen UNGÜLTIG (ersetzt oder zurückgezogen) und darf nicht mehr angewendet werden' : draft ? ' und ist noch nicht freigegeben (Entwurf – nicht zur Verwendung bestimmt)' : ' und freigegeben'}.
          {' '}Erstellung, jede Änderung und die Freigabe sind mit Name, Zeitstempel und Prüfsumme im unveränderbaren, verketteten Audit-Trail nachvollziehbar (ISO 9001, Kap. 7.5).
          {!draft && ' Die elektronische Freigabe ist eine einfache elektronische Signatur im Sinne der eIDAS-Verordnung (EU) Nr. 910/2014, Art. 3 Nr. 10; wo vertraglich oder gesetzlich eine handschriftliche oder qualifizierte Signatur verlangt ist, ist diese zusätzlich einzuholen.'}
          {' '}Ausgedruckte Exemplare unterliegen nicht dem Änderungsdienst – maßgeblich ist die freigegebene elektronische Fassung. Ausdruck am {printedAt} durch {user ? `${currentName()} (${LEVEL_LABEL[user.level].replace(/\s*\(([^)]*)\)\s*$/, ' · $1')})` : '–'}.
        </section>
        </div>

        {p.auditAppendix && state === 'error' && (
          <p className="mt-6 font-bold text-red-800">Anhang fehlt: Der Audit-Trail konnte nicht vom Server geladen werden.</p>
        )}
        {p.auditAppendix && entries.length > 0 && (
          <section className="page-break mt-6" data-testid="audit-appendix">
            <h2 className="mb-1.5 border-b-2 border-slate-800 pb-1 text-[12px] font-extrabold">Anhang: Änderungshistorie (Audit-Trail)</h2>
            <table className="w-full border-collapse text-[10.5px]">
              <thead><tr><th className={TH}>Zeitpunkt</th><th className={TH}>Person · Stufe</th><th className={TH}>Änderung</th><th className={TH}>Prüfsumme</th></tr></thead>
              <tbody>{entries.slice().reverse().map((x) => <tr key={x.id} className="avoid-break"><td className={cx(TD, 'whitespace-nowrap')}>{fmtDateTime(x.ts)}</td><td className={TD}>{x.user ?? '–'}<div className="text-slate-500">{ROLE_LABEL[x.role]}</div></td><td className={TD}>{x.text}</td><td className={cx(TD, 'font-mono text-[10.5px]')}>{x.hash}</td></tr>)}</tbody>
            </table>
          </section>
        )}
      </article>
    </div>
  );
}

/** Einheitlicher Abschnittstitel für Berichte */
export function DocSection({ k, title, children, breakBefore }: { k?: string; title: string; children: ReactNode; breakBefore?: boolean }) {
  return (
    <section className={cx('mb-4', breakBefore && 'page-break')}>
      <h2 className="mb-1.5 flex items-center gap-2 border-b-2 border-slate-800 pb-1 text-[12.5px] font-extrabold [break-after:avoid]">{k && <span className="rounded px-1.5 py-0.5 text-[11px]" style={{ background: '#18181b', color: '#fff' }}>{k}</span>}{title}</h2>
      <div className="text-[11.5px] leading-snug">{children}</div>
    </section>
  );
}
