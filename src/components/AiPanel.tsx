import { AI_LABEL, aiMode, type AiMode } from '../lib/aiBackend';
import { useState } from 'react';
import { LuCheck, LuLoader, LuSparkles, LuTriangleAlert, LuX } from 'react-icons/lu';
import { runAi, type AiAction, type AiContext, type Suggestion } from '../lib/ai';
import { act, useStore } from '../lib/store';
import type { AuditEntry } from '../types';
import { clip } from '../lib/util';
import { toast } from '../lib/toast';
import { Btn, Card } from './ui';
import { Link } from '../lib/router';

export interface AiButton { action: AiAction; label: string }

interface Props {
  buttons: AiButton[];
  context: AiContext;
  entity?: { type: AuditEntry['entityType']; id: string; ref: string };
  /** Übernimmt den Vorschlag ins Formular. Liefert false, wenn nichts übernommen werden konnte. */
  onApply: (s: Suggestion) => boolean | void;
  disabled?: boolean;
  disabledReason?: string;
}

export function AiPanel({ buttons, context, entity, onApply, disabled, disabledReason }: Props) {
  const [busy, setBusy] = useState<AiAction | null>(null);
  const [list, setList] = useState<Suggestion[]>([]);
  const [note, setNote] = useState<string | undefined>();
  useStore((s) => s.settings);
  useStore((s) => s.aiConfig);
  const cfg = aiMode();
  const [mode, setMode] = useState<AiMode>(cfg);

  const run = async (action: AiAction) => {
    setBusy(action);
    setNote(undefined);
    const res = await runAi(action, context);
    setMode(res.mode);
    setNote(res.note);
    setList(res.suggestions);
    setBusy(null);
  };

  const apply = (s: Suggestion) => {
    const ok = onApply(s);
    if (ok === false) return;
    if (entity) act.logAI(entity.type, entity.id, entity.ref, `${s.title} – ${clip(s.text, 70)}`);
    setList((l) => l.filter((x) => x.id !== s.id));
    toast('KI-Vorschlag in Formular übernommen – bitte fachlich prüfen.');
  };

  return (
    <Card
      tone="ai"
      title="ALL I CAN KI-Assistent"
      icon={<LuSparkles className="text-amber-500" />}
      right={
        <span className={'rounded-full px-2 py-0.5 text-[10px] font-bold ' + (cfg !== 'sim' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600')} title={cfg === 'sim' ? 'Eingebaute Simulation mit QM-Fachwissen' : cfg === 'ollama' ? 'KI läuft auf dem App-Rechner – keine Daten gehen an externe Anbieter' : 'n8n-Workflow, aufgerufen vom App-Server'}>
          {AI_LABEL[cfg]}
        </span>
      }
    >
      <p className="mb-3 text-xs text-slate-600">
        Vorschläge sind <b>Entwürfe</b>. Erst nach deinem Klick auf „Prüfen & in Formular übernehmen“ landen sie in den Feldern.
        {cfg === 'sim' && <> Echte KI (auch kostenlos lokal) unter <Link to="/verwaltung/integrationen" className="font-semibold text-brand-700 underline">Verwaltung → Integrationen</Link>.</>}
      </p>

      <div className="flex flex-col gap-2">
        {buttons.map((b) => (
          <Btn key={b.action} variant="soft" disabled={disabled || busy !== null} onClick={() => run(b.action)} icon={busy === b.action ? <LuLoader className="animate-spin" /> : <LuSparkles />} className="!justify-start text-left">
            {b.label}
          </Btn>
        ))}
      </div>
      {disabled && disabledReason && <p className="mt-2 text-[11px] text-slate-500">{disabledReason}</p>}
      {busy && cfg === 'ollama' && <p className="mt-2 text-[11px] text-slate-600" role="status" data-testid="ai-wait">Die lokale KI rechnet auf diesem Rechner – meist 5 bis 60 Sekunden, beim ersten Mal nach dem Start bis zu 3 Minuten.</p>}

      {note && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900"><LuTriangleAlert className="mt-0.5 shrink-0" />{note}</div>
      )}

      {list.length > 0 && (
        <ul className="mt-3 space-y-3" aria-label="KI-Vorschläge">
          {list.map((s) => (
            <li key={s.id} data-suggestion className="rounded-lg border-2 border-dashed border-amber-300 bg-amber-50/60 p-3">
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-900">KI-Vorschlag (ungeprüft)</span>
                <span className="text-[11px] font-semibold text-slate-600">{s.title}</span>
              </div>
              <p className="whitespace-pre-wrap text-sm text-slate-800">{s.text}</p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <Btn small variant="success" icon={<LuCheck />} onClick={() => apply(s)} disabled={disabled}>Prüfen & in Formular übernehmen</Btn>
                <Btn small variant="secondary" icon={<LuX />} onClick={() => setList((l) => l.filter((x) => x.id !== s.id))}>Verwerfen</Btn>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="sr-only">{mode}</p>
    </Card>
  );
}
