// Schutz gegen Doppelklick bei Aktionen mit Folgewirkung (Einreichen, Freigeben, Zurückgeben): Nach der ersten Ausführung
// wird jede weitere für kurze Zeit ignoriert. Wichtig, weil nach dem Klick an derselben Stelle ein anderer Knopf erscheint
// (z. B. „Zur Prüfung einreichen“ → „Zur Überarbeitung zurück“), den der zweite Klick sonst sofort auslösen würde.
export interface ActionLock { locked(): boolean; run<T>(f: () => T): { ran: boolean; value?: T } }

export function createActionLock(ms = 1200, now: () => number = Date.now): ActionLock {
  let until = 0;
  return {
    locked: () => now() < until,
    run<T>(f: () => T) {
      if (now() < until) return { ran: false };
      until = now() + ms;
      return { ran: true, value: f() };
    },
  };
}
