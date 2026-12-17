import { useState, type ReactNode } from 'react';
import { Wordmark } from './Logo';
import { OrgMark } from './OrgMark';
import { usePrintRunning } from './PrintDoc';
import { orgLine } from '../lib/brand';
import { currentName } from '../lib/auth';
import { LuArrowLeft, LuFileDown, LuInfo, LuSparkles } from 'react-icons/lu';
import type { AuditEntry, Status } from '../types';
import { Link } from '../lib/router';
import { cx, fmtDate, fmtDateTime } from '../lib/util';
import { AuditCompact, AuditTable } from './AuditTrail';
import { Ampel, Btn, Collapsible } from './ui';

interface Props {
  title: string;
  icon: ReactNode;
  subtitle?: ReactNode;
  steps: [string, string, string];
  status?: Status;
  statusLabel?: string;
  onExport?: () => void;
  exportLabel?: string;
  headerExtra?: ReactNode;
  back?: { to: string; label: string };
  banner?: ReactNode;
  children: ReactNode;
  /** KI-Panel (rechts) */
  ai?: ReactNode;
  /** Audit-Trail für dieses Dokument (rechts kompakt + unten komplett) */
  audit?: { type: AuditEntry['entityType']; id: string };
  /** Kurzanleitung unter dem Arbeitsbereich statt darüber (Listen: erst der Inhalt) */
  stepsLast?: boolean;
}

/** Das feste ALL-I-CAN-Layout: Kopfzeile + 3-Punkte-Kurzanleitung + Ampel + PDF | Arbeitsbereich 65 % | KI & Audit 35 % */
export function ToolFrame({ title, icon, subtitle, steps, status, statusLabel, onExport, exportLabel = 'Als PDF exportieren', headerExtra, back, banner, children, ai, audit, stepsLast }: Props) {
  const [asideOpen, setAsideOpen] = useState(false);
  const hasAside = !!(ai || audit);
  usePrintRunning(`${title}`, `ALL I CAN · Arbeitsstand · Ausdruck ${fmtDateTime(new Date().toISOString())} · ${currentName() ?? '–'}`);

  const guide = (
        <div className={cx('no-print', stepsLast && 'mt-4')}>
          <Collapsible title="Kurzanleitung in 3 Punkten" icon={<LuInfo />}>
            <ol className="space-y-1.5">
              <li><b>1. Wozu dient dieses Werkzeug?</b> {steps[0]}</li>
              <li><b>2. Was muss ich eintragen?</b> {steps[1]}</li>
              <li><b>3. Was passiert danach automatisch mit den Daten?</b> {steps[2]}</li>
            </ol>
          </Collapsible>
        </div>
  );

  return (
    <div className="print-area">
      <header className="mb-4 space-y-3">
        <div className="no-print flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            {back && <Link to={back.to} className="tap mb-1 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"><LuArrowLeft /> {back.label}</Link>}
            <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-slate-900 sm:text-[28px]"><span className="text-brand-700">{icon}</span><span className="min-w-0 [overflow-wrap:anywhere]">{title}</span></h1>
            {subtitle && <div className="mt-0.5 text-sm text-slate-600 [overflow-wrap:anywhere]">{subtitle}</div>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {status && <Ampel status={status} label={statusLabel} big />}
            {headerExtra}
            {onExport && <Btn variant="ghost" icon={<LuFileDown />} onClick={onExport}>{exportLabel}</Btn>}
          </div>
        </div>
        <div className="print-only border-b-[3px] pb-2" style={{ borderColor: 'var(--pd-accent, #00616d)' }}>
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-2.5"><OrgMark size={34} /><div className="leading-tight"><Wordmark className="text-base" /><div className="text-[10px] text-slate-500">QM &amp; QS Suite{orgLine() ? ` · ${orgLine()}` : ''}</div></div></div>
            <div className="text-right text-[10px] text-slate-500">Auszug / Arbeitsstand – kein freigegebenes Dokument<br />Ausdruck {fmtDateTime(new Date().toISOString())} · {currentName() ?? '–'}</div>
          </div>
          <div className="mt-2 text-lg font-bold">{title}{subtitle ? ' – ' : ''}{typeof subtitle === 'string' ? subtitle : ''}{status ? ` · Status: ${statusLabel ?? status}` : ''}</div>
        </div>
        {!stepsLast && guide}
        {banner}
      </header>

      <div className={hasAside ? 'grid gap-4 xl:grid-cols-[minmax(0,65fr)_minmax(0,35fr)]' : 'grid gap-4'}>
        <div className="min-w-0 space-y-4" data-zone="arbeitsbereich">
          {children}
          {audit && <AuditTable type={audit.type} id={audit.id} />}
        </div>

        {hasAside && (
          <aside className="no-print min-w-0" data-zone="ki-audit" aria-label="KI-Assistent und Historie">
            <button type="button" className="mb-2 flex w-full items-center justify-between rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm font-bold text-amber-900 xl:hidden" onClick={() => setAsideOpen(!asideOpen)} aria-expanded={asideOpen}>
              <span className="flex items-center gap-2"><LuSparkles /> KI-Assistent &amp; Historie</span>
              <span className="text-xs">{asideOpen ? 'einklappen' : 'ausklappen'}</span>
            </button>
            <div className={(asideOpen ? 'block' : 'hidden') + ' space-y-4 xl:sticky xl:top-4 xl:block xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto xl:pr-1'}>
              {ai}
              {audit && <AuditCompact type={audit.type} id={audit.id} />}
            </div>
          </aside>
        )}
      </div>
      {stepsLast && guide}
    </div>
  );
}
