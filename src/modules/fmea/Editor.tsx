import { LuCopy, LuTriangleAlert } from 'react-icons/lu';
import { versionLabel, stepProgress, STEP_LABEL, rowAp, needsAction } from '../../lib/fmeaLogic';
import { act, useStore } from '../../lib/store';
import { go } from '../../lib/router';
import { cx } from '../../lib/util';
import { toast } from '../../lib/toast';
import type { Suggestion } from '../../lib/ai';
import { AiPanel } from '../../components/AiPanel';
import { ToolFrame } from '../../components/ToolFrame';
import { Btn, Empty, LockBanner, Notice } from '../../components/ui';
import { Step1, Step2, Step3 } from './StepsA';
import { Step4, Step5, Step6 } from './StepsB';
import { Step7 } from './StepC';
import { RuleNote, useDocCtx } from './shared';

const STEPS_TXT: [string, string, string] = [
  'Die FMEA bewertet Risiken vorbeugend nach AIAG-VDA in 7 Schritten: Umfang → Struktur → Funktion → Fehler → Risiko → Optimierung → Dokumentation. Sie lebt vom Wissen des Teams und bleibt als „lebendes Dokument“ aktuell.',
  'Schritt für Schritt: Team und Umfang festlegen, Struktur und Funktionen beschreiben, Fehlerketten (Folge – Art – Ursache) erfassen, B/A/E bewerten, bei hoher Priorität Maßnahmen mit Verantwortlichem und Termin planen und das Ergebnis dokumentieren.',
  'Die Aufgabenpriorität (AP, führend) und als Zusatz die RPZ werden berechnet, Maßnahmen erscheinen im Maßnahmen-Cockpit. Die QM-Leitung gibt frei: Der Stand wird als Version mit SHA-256 versiegelt, jede Änderung steht im Audit-Trail. Änderungen danach erfordern eine neue Revision.',
];

export function FmeaEditor({ id, step }: { id: string; step: string }) {
  const { perm, doc, rows, locked, rule } = useDocCtx(id);
  const project = useStore((s) => s.fmeaProjects.find((p) => p.id === doc?.projectId));
  const parent = useStore((s) => s.fmeaDocs.find((d) => d.id === doc?.parentId));
  const famRows = useStore((s) => (doc?.parentId ? s.fmea.filter((r) => r.docId === doc.parentId) : []));
  if (!doc) return <Empty>FMEA nicht gefunden.</Empty>;
  if (perm.seeOnlyReleased && doc.status !== 'freigegeben') return <Empty>Diese FMEA ist noch nicht freigegeben.</Empty>;

  const cur = /^s[1-7]$/.test(step) ? Number(step.slice(1)) : 1;
  const prog = stepProgress(doc, rows);
  const have = new Set(rows.map((r) => r.baseRowId));
  const newFromFam = parent ? famRows.filter((r) => !have.has(r.id)).length : 0;
  const staleRows = parent ? rows.filter((r) => r.baseRowId && (famRows.find((x) => x.id === r.baseRowId)?.rev ?? 1) > (r.baseRev ?? 1)).length : 0;
  const top = rows.slice().sort((a, b) => (rowAp(a) === 'H' ? 0 : 1) - (rowAp(b) === 'H' ? 0 : 1) || b.b * b.a * b.e - a.b * a.a * a.e)[0];
  const actionNeeded = rows.filter((r) => needsAction(r) && !(r.measure.trim() && r.owner.trim() && r.due) && !(r.justification ?? '').trim()).length;

  const apply = (s: Suggestion): boolean => {
    if (locked) return false;
    if (s.target === 'fmeaRow') {
      const e = s.extra as { step: string; effect: string; cause: string; controls: string; b: number; a: number; e: number };
      const node = doc.nodes.find((n) => n.name.toLowerCase() === e.step.toLowerCase()) ?? doc.nodes.find((n) => n.parentId) ?? doc.nodes[0];
      act.addFmea({ docId: id, nodeId: node?.id ?? null, functionId: doc.functions.find((f) => f.nodeId === node?.id)?.id ?? null, failureMode: '', step: e.step, effectCustomer: e.effect, effect: e.effect, cause: e.cause, controls: e.controls, b: e.b, a: e.a, e: e.e });
      toast('KI-Vorschlag als Fehlerkette übernommen – bitte Fehlerart und Bewertung im Team prüfen.');
      return true;
    }
    if (s.target === 'fmeaControls') {
      const row = rows.find((x) => x.id === s.extra?.rowId) ?? top;
      if (!row) { toast('Keine Fehlerkette vorhanden.', 'warn'); return false; }
      act.updateFmea(row.id, { controls: row.controls ? `${row.controls}; ${s.text}` : s.text });
      toast(`In ${row.nr} übernommen (Entdeckungsmaßnahme). Bewertung E bitte neu prüfen.`);
      return true;
    }
    return false;
  };

  const kindLabel = doc.kind === 'familie' ? 'Familien-FMEA' : doc.kind === 'variante' ? 'Variante' : 'FMEA';
  return (
    <ToolFrame
      title={doc.title}
      icon={<span aria-hidden className="text-base font-extrabold">{doc.type === 'pfmea' ? 'P' : 'D'}</span>}
      subtitle={<span>{doc.nr} · {doc.type === 'pfmea' ? 'Prozess-FMEA' : 'Design-FMEA'} · {kindLabel} · <b>{versionLabel(doc.rev)}</b>{project ? ` · ${project.name}` : ''}</span>}
      steps={STEPS_TXT}
      status={doc.status}
      back={{ to: '/fmea', label: 'FMEA-Ordner' }}
      onExport={() => go(`/fmea/${id}/bericht`)}
      exportLabel="Als PDF exportieren"
      banner={
        <div className="space-y-2">
          {perm.seeOnlyReleased ? <LockBanner>Rolle <b>Auditor / Leser</b>: freigegebene FMEA im Lese-Modus.</LockBanner>
            : doc.status === 'freigegeben' ? <LockBanner>Diese Version ist <b>freigegeben und gesperrt</b>. Änderungen sind nur über eine neue Revision möglich (Schritt 7).</LockBanner>
            : locked ? <LockBanner>Für deine Rolle ist diese FMEA nur lesbar{doc.status === 'in_pruefung' ? ' (in Prüfung)' : ''}.</LockBanner> : null}
          {parent && (newFromFam > 0 || staleRows > 0) && (
            <Notice kind="warn">
              <span className="flex flex-wrap items-center gap-2">
                <span>Familien-FMEA <b>{parent.nr}</b> hat Änderungen: {newFromFam} neue Fehlerkette(n), {staleRows} geänderte (siehe „Familie aktualisiert“ in Schritt 4).</span>
                {newFromFam > 0 && !locked && <Btn small variant="warn" icon={<LuCopy />} onClick={() => { const n = act.syncNewFromFamily(id); toast(`${n} Fehlerkette(n) übernommen.`); }}>Neue Ketten übernehmen</Btn>}
              </span>
            </Notice>
          )}
          {actionNeeded > 0 && cur >= 5 && !perm.seeOnlyReleased && <Notice kind="err"><span className="flex items-center gap-1"><LuTriangleAlert /> {actionNeeded} Fehlerkette(n) mit Maßnahmenpflicht (AP hoch oder B/A ≥ 9) ohne Maßnahme/Begründung.</span></Notice>}
        </div>
      }
      ai={cur >= 4 && cur <= 6 ? <AiPanel
        buttons={[{ action: 'fmea_risks', label: 'Fehlerrisiken & Entdeckungsmaßnahmen vorschlagen' }, { action: 'fmea_detection', label: top ? `Entdeckungsmaßnahmen für ${top.nr} (höchste Priorität)` : 'Entdeckungsmaßnahmen vorschlagen' }]}
        context={{ fmea: { topErrorTypes: [], topRow: top } }}
        entity={{ type: 'fmeadoc', id: doc.id, ref: doc.nr }}
        onApply={apply} disabled={locked} disabledReason="Die FMEA ist für deine Rolle gesperrt."
      /> : undefined}
      audit={{ type: 'fmeadoc', id }}
    >
      <nav className="no-print -mx-1 flex gap-2 overflow-x-auto px-1 pb-1" aria-label="FMEA-Schritte" data-testid="stepper">
        {STEP_LABEL.map((l, i) => {
          const n = i + 1; const p = prog[i]; const on = cur === n;
          return (
            <button key={l} type="button" data-step={n} aria-current={on ? 'step' : undefined} onClick={() => go(`/fmea/${id}/s${n}`)}
              className={cx('min-w-[118px] shrink-0 rounded-2xl border px-3 py-2 text-left transition active:scale-[.98]', on ? 'border-brand-600 bg-brand-600 text-white shadow-pop' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50')}>
              <div className="flex items-center justify-between text-[10px] font-bold uppercase opacity-80"><span>Schritt {n}</span>{p >= 100 && <span>✓</span>}</div>
              <div className="text-xs font-semibold leading-tight">{l}</div>
              <div className={cx('mt-1.5 h-1 rounded-full', on ? 'bg-white/30' : 'bg-slate-200')}><div className={cx('h-1 rounded-full transition-all', on ? 'bg-white' : p >= 100 ? 'bg-emerald-500' : 'bg-brand-500')} style={{ width: `${p}%` }} /></div>
            </button>
          );
        })}
      </nav>
      {rule === 1 && <RuleNote doc={doc} />}
      {cur === 1 && <Step1 id={id} />}
      {cur === 2 && <Step2 id={id} />}
      {cur === 3 && <Step3 id={id} />}
      {cur === 4 && <Step4 id={id} />}
      {cur === 5 && <Step5 id={id} />}
      {cur === 6 && <Step6 id={id} />}
      {cur === 7 && <Step7 id={id} />}
      <div className="no-print flex justify-between pt-1">
        <Btn variant="secondary" disabled={cur === 1} onClick={() => go(`/fmea/${id}/s${cur - 1}`)}>← Zurück</Btn>
        <Btn variant={cur === 7 ? 'secondary' : 'primary'} disabled={cur === 7} onClick={() => go(`/fmea/${id}/s${cur + 1}`)}>Weiter: {STEP_LABEL[Math.min(cur, 6)]} →</Btn>
      </div>
    </ToolFrame>
  );
}
