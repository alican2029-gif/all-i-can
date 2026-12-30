import { isValidElement, useState, type ReactNode } from 'react';
import { AiPanel } from './AiPanel';
import { aiMode } from '../lib/aiBackend';
import { aiPanelVisible } from '../lib/aiPanelLogic';
import { useStore } from '../lib/store';
import { Wordmark } from './Logo';
import { OrgMark } from './OrgMark';
import { usePrintRunning } from './PrintDoc';
import { orgLine } from '../lib/brand';
import { currentName } from '../lib/auth';
import { LuArrowLeft, LuCircleHelp, LuFileDown, LuSparkles } from 'react-icons/lu';
import type { AuditEntry, Status } from '../types';
import { Link } from '../lib/router';
import { cx, fmtDate, fmtDateTime } from '../lib/util';
import { AuditTable, VerlaufButton } from './AuditTrail';
import { Ampel, Btn, Dialog } from './ui';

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
  /** (veraltet seit B2a) Die Kurzanleitung steht hinter dem „?“ in der Kopfzeile; der Wert wird ignoriert */
  stepsLast?: boolean;
  /** Neuanlage am Handy: keine Hilfe-Schaltfläche über dem ersten Feld */
  noHelp?: boolean;
}

/** Das feste ALL-I-CAN-Layout: Kopfzeile mit „?“ (Kurzanleitung) + Ampel + PDF + Verlauf | Arbeitsbereich 65 % | KI & Audit 35 % */
export function ToolFrame({ title, icon, subtitle, steps, status, statusLabel, onExport, exportLabel = 'Als PDF exportieren', headerExtra, back, banner, children, ai, audit, noHelp }: Props) {
  const [asideOpen, setAsideOpen] = useState(false);
  useStore((s) => s.settings);
  useStore((s) => s.aiConfig);
  // Das echte KI-Panel gibt es nur mit eingestellter KI; im Simulationsmodus entfällt die ganze rechte Spalte (aiPanelLogic)
  const hasAside = !!ai && !(isValidElement(ai) && ai.type === AiPanel && !aiPanelVisible(aiMode()));
  usePrintRunning(`${title}`, `ALL I CAN · Arbeitsstand · Ausdruck ${fmtDateTime(new Date().toISOString())} · ${currentName() ?? '–'}`);

  const [helpOpen, setHelpOpen] = useState(false);
  // Die Kurzanleitung (3 Punkte) steht nicht mehr dauerhaft über dem Inhalt, sondern hinter dem „?“ in der Kopfzeile – derselbe Text, bei Bedarf
  const help = (
    <>
      <button type="button" onClick={() => setHelpOpen(true)} aria-haspopup="dialog" aria-label="Kurzanleitung in 3 Punkten" title="Kurzanleitung in 3 Punkten" data-testid="help-open"
        className="no-print tap inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-slate-300 bg-white text-xl text-slate-700 hover:bg-slate-50 sm:h-11 sm:w-11"><LuCircleHelp aria-hidden /></button>
      {helpOpen && (
        <Dialog label="Kurzanleitung in 3 Punkten" onClose={() => setHelpOpen(false)}>
          <div data-testid="help-dialog">
            <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-slate-900"><LuCircleHelp aria-hidden /> Kurzanleitung in 3 Punkten</h2>
            <p className="mb-3 text-sm text-slate-600">{title}</p>
            <ol className="space-y-3 text-sm text-slate-800">
              <li><b>1. Wozu dient dieses Werkzeug?</b><br />{steps[0]}</li>
              <li><b>2. Was muss ich eintragen?</b><br />{steps[1]}</li>
              <li><b>3. Was passiert danach automatisch mit den Daten?</b><br />{steps[2]}</li>
            </ol>
            <div className="mt-5 flex justify-end"><Btn variant="secondary" onClick={() => setHelpOpen(false)}>Schließen</Btn></div>
          </div>
        </Dialog>
      )}
    </>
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
            {audit && <VerlaufButton type={audit.type} id={audit.id} />}
            {onExport && <Btn variant="secondary" icon={<LuFileDown />} onClick={onExport}>{exportLabel}</Btn>}
            {!noHelp && help}
          </div>
        </div>
        <div className="print-only border-b-[3px] pb-2" style={{ borderColor: '#18181b' }}>
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-2.5"><OrgMark size={34} /><div className="leading-tight"><Wordmark className="text-base" /><div className="text-xs text-slate-500">QM &amp; QS Suite{orgLine() ? ` · ${orgLine()}` : ''}</div></div></div>
            <div className="text-right text-xs text-slate-500">Auszug / Arbeitsstand – kein freigegebenes Dokument<br />Ausdruck {fmtDateTime(new Date().toISOString())} · {currentName() ?? '–'}</div>
          </div>
          <div className="mt-2 text-lg font-bold">{title}{subtitle ? ' – ' : ''}{typeof subtitle === 'string' ? subtitle : ''}{status ? ` · Status: ${statusLabel ?? status}` : ''}</div>
        </div>
        {banner}
      </header>

      <div className={hasAside ? 'grid gap-4 min-[1440px]:grid-cols-[minmax(0,65fr)_minmax(0,35fr)]' : 'grid gap-4'}>
        <div className="min-w-0 space-y-4" data-zone="arbeitsbereich">
          {children}
          {audit && <div className="hidden print:block"><AuditTable type={audit.type} id={audit.id} /></div>}
        </div>

        {hasAside && (
          <aside className="no-print order-first min-w-0 min-[1440px]:order-none" data-zone="ki-audit" aria-label="Hinweise und Verlauf">
            <button type="button" className="mb-2 flex w-full items-center justify-between rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-bold text-slate-800 min-[1440px]:hidden" onClick={() => setAsideOpen(!asideOpen)} aria-expanded={asideOpen}>
              <span className="flex items-center gap-2"><LuSparkles /> Hinweise &amp; Verlauf</span>
              <span className="text-xs">{asideOpen ? 'einklappen' : 'ausklappen'}</span>
            </button>
            <div className={(asideOpen ? 'block' : 'hidden') + ' space-y-4 min-[1440px]:sticky min-[1440px]:top-4 min-[1440px]:block min-[1440px]:max-h-[calc(100vh-2rem)] min-[1440px]:overflow-y-auto min-[1440px]:pr-1'}>
              {ai}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
