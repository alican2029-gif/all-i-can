// KI-Gruppenvorschläge am Workshop-Board (Phase D, D5). Nichts passiert automatisch: Die Moderation bestätigt den Versand
// (Vorschau wie am Server gefiltert) und übernimmt oder verwirft danach jede Gruppe einzeln.
import { useState } from 'react';
import { LuCheck, LuSparkles, LuX } from 'react-icons/lu';
import type { BoardView } from '../types';
import { runGroupAi } from '../lib/ai';
import { AI_SHORT, aiMode } from '../lib/aiBackend';
import { groupCards } from '../lib/db/sitzungen';
import { groupInputError, redactPersonal } from '../lib/liveAiLogic';
import type { GroupSuggestion } from '../lib/liveBoardLogic';
import { act, useStore } from '../lib/store';
import { toast } from '../lib/toast';
import { Btn, Dialog, Notice } from './ui';

export function LiveAiGroups({ sessionId, nr, board }: { sessionId: string; nr: string; board: BoardView }) {
  const enabled = useStore((s) => !!s.aiLive);
  useStore((s) => s.settings);
  useStore((s) => s.aiConfig);
  const mode = aiMode();
  const [ask, setAsk] = useState(false);
  const [running, setRunning] = useState(false);
  const [ideas, setIdeas] = useState<GroupSuggestion[] | null>(null);
  if (board.phase === 'sammeln') return null;

  // dieselbe Auswahl wie live_group_input: sichtbar und noch in keiner Gruppe
  const cards = board.cards.filter((c) => !c.hidden && !c.members?.length);
  const byId = new Map(cards.map((c) => [c.id, c]));
  const problem = groupInputError(cards);
  // Vorschläge, deren Karten inzwischen gruppiert oder ausgeblendet sind, fallen weg
  const open = (ideas ?? []).filter((g) => g.cards.every((id) => byId.has(id)));
  const drop = (g: GroupSuggestion) => setIdeas((list) => (list ?? []).filter((x) => x !== g));

  const send = async () => {
    setAsk(false); setRunning(true);
    try { setIdeas(await runGroupAi(sessionId, cards.map((c) => c.id))); }
    catch (e) { toast((e as Error).name === 'TimeoutError' ? 'Die KI hat nicht rechtzeitig geantwortet – bitte erneut versuchen.' : (e as Error).message, 'warn'); }
    setRunning(false);
  };
  const apply = async (g: GroupSuggestion) => {
    setRunning(true);
    try {
      await groupCards(sessionId, g.cards, 'ki');
      act.logAI('live', sessionId, nr, `Workshop-Gruppe aus ${g.cards.length} Karten (${AI_SHORT[mode]})`);   // ohne Kartentexte
      drop(g); toast('Zusammengelegt.');
    } catch (e) { toast((e as { message?: string }).message ?? 'Nicht gespeichert.', 'warn'); }
    setRunning(false);
  };

  return (
    <div className="no-print mt-3 space-y-2 rounded-2xl border border-amber-200 bg-amber-50/40 p-3" data-testid="ai-groups">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900"><LuSparkles aria-hidden className="text-amber-600" /> KI-Gruppenvorschläge</h3>
        {enabled && mode !== 'sim' && <Btn small variant="soft" icon={<LuSparkles />} disabled={running || !!problem} onClick={() => setAsk(true)} data-testid="ai-groups-start">{running ? 'KI arbeitet …' : 'Vorschläge holen'}</Btn>}
      </div>
      {!enabled ? <p className="text-xs text-slate-700" data-testid="ai-groups-off">Ausgeschaltet: Die Firma erlaubt der KI nicht, Live-Inhalte auszuwerten. Einschalten können Host oder Administrator unter Verwaltung → Integrationen. Die Vorschläge nach Regel funktionieren weiterhin.</p>
        : mode === 'sim' ? <p className="text-xs text-slate-700">Auf diesem Gerät ist keine KI eingestellt (Verwaltung → Integrationen).</p>
        : problem ? <p className="text-xs text-slate-700">{problem}</p>
        : <p className="text-xs text-slate-700">Entwurf der KI – am Board ändert sich erst etwas, wenn du eine Gruppe übernimmst.</p>}
      {ideas && enabled && (open.length ? (
        <ul className="space-y-2" data-testid="ai-groups-list">
          {open.map((g) => (
            <li key={g.cards.join()} className="rounded-xl border border-slate-200 bg-white p-2 text-xs">
              <span className="font-semibold text-slate-700">KI-Vorschlag (ungeprüft){g.reason ? `: ${g.reason}` : ''}</span>
              <ul className="my-1 list-disc pl-4 text-sm text-slate-900">{g.cards.map((id) => <li key={id} className="break-words">{byId.get(id)!.text} <span className="text-xs text-slate-600">({board.columns[byId.get(id)!.column - 1]})</span></li>)}</ul>
              <div className="flex flex-wrap gap-2">
                <Btn small variant="success" icon={<LuCheck />} disabled={running} onClick={() => void apply(g)} data-testid="ai-groups-accept">Prüfen &amp; übernehmen</Btn>
                <Btn small variant="secondary" icon={<LuX />} disabled={running} onClick={() => drop(g)} data-testid="ai-groups-reject">Verwerfen</Btn>
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="text-xs font-semibold text-slate-700" data-testid="ai-groups-none">Keine offenen Vorschläge.</p>)}

      {ask && (
        <Dialog label="Karten an die KI senden" onClose={() => setAsk(false)}>
          <h2 className="text-lg font-semibold">{cards.length} Karten an die KI senden?</h2>
          <p className="mt-1 text-sm text-slate-700">Ziel: {mode === 'ollama' ? 'lokale KI auf dem App-Rechner' : 'n8n-Workflow und der dort eingestellte KI-Anbieter'}. Gesendet werden laufende Nummer, Spalte und Text – keine Spitznamen, Punkte oder Zeiten.</p>
          <div className="mt-2"><Notice kind="warn">Stehen in den Karten Namen oder persönliche Angaben, gehen sie mit. Entfernt werden nur erkannte E-Mail-Adressen und Telefonnummern. Betroffene Karten vorher ausblenden.</Notice></div>
          <ul className="mt-2 max-h-56 list-decimal overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs text-slate-800" tabIndex={0} aria-label="Vorschau der gesendeten Texte" data-testid="ai-groups-preview">
            {cards.map((c) => <li key={c.id} className="break-words">{redactPersonal(c.text)}</li>)}
          </ul>
          <div className="mt-4 flex justify-end gap-2">
            <Btn variant="secondary" onClick={() => setAsk(false)}>Abbrechen</Btn>
            <Btn onClick={() => void send()} data-testid="ai-groups-confirm">Senden</Btn>
          </div>
        </Dialog>
      )}
    </div>
  );
}
