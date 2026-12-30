// Ausgang nicht gespeicherter Änderungen (Stufe A „Hallen-WLAN“). Scheitert ein Schreibvorgang nur an der Verbindung (kein Netz,
// Zeitüberschreitung), wird er hier festgehalten statt den Bereich sofort neu zu laden: Die eingegebenen Werte bleiben sichtbar,
// und „Erneut senden“ führt den Vorgang noch einmal aus. Reine Logik ohne Browser/Supabase-Importe.
//   · Reihenfolge je Bereich bleibt erhalten (ein später gestarteter Vorgang überholt einen früheren nie).
//   · Nur Vorgänge, die sich gefahrlos wiederholen lassen (feste IDs, reine Feld-Änderungen), dürfen hier landen – das
//     entscheidet der Aufrufer (runQueued mit resendable: true).
//   · Ein Vorgang, den der Server ablehnt, bleibt nicht liegen: er und alles dahinter im selben Bereich werden verworfen.
//   · Doppelklick-Schutz: läuft das Erneut-Senden eines Bereichs, startet ein zweites nicht (sonst entstünden Doppelte).

/** Nur Verbindungsprobleme sind „vorübergehend“; alles andere hat der Server bewusst abgelehnt */
export const isTransientMessage = (msg: string): boolean => /Keine Verbindung|Zeitüberschreitung/i.test(msg);

export type SendOutcome = 'ok' | 'transient' | 'rejected';

export interface HeldJob { id: number; area: string; label: string; run: () => Promise<unknown> }
export interface ResendReport {
  /** true = es lief schon ein Erneut-Senden für diesen Bereich, nichts wurde gestartet */
  busy: boolean;
  sent: number;
  /** vom Server abgelehnt (samt der davon abhängigen, nachfolgenden Vorgänge) */
  dropped: number;
  /** noch offen (Verbindung weiterhin gestört) */
  left: number;
}

export function createOutbox() {
  let seq = 0;
  let jobs: readonly HeldJob[] = Object.freeze([]);
  const running = new Set<string>();
  const subs = new Set<() => void>();
  const set = (next: readonly HeldJob[]) => { jobs = Object.freeze(next); subs.forEach((f) => f()); };

  return {
    /** Vorgang festhalten (hinten anstellen) */
    hold(area: string, label: string, run: () => Promise<unknown>): HeldJob {
      const job = { id: ++seq, area, label, run };
      set([...jobs, job]);
      return job;
    },
    has: (area: string): boolean => jobs.some((j) => j.area === area),
    count: (area?: string): number => (area ? jobs.filter((j) => j.area === area).length : jobs.length),
    areas: (): string[] => [...new Set(jobs.map((j) => j.area))],
    /** Stabile Liste (gleicher Verweis, solange sich nichts ändert) – für useSyncExternalStore */
    snapshot: (): readonly HeldJob[] => jobs,
    subscribe(f: () => void): () => void { subs.add(f); return () => void subs.delete(f); },
    isResending: (area: string): boolean => running.has(area),
    /** Alles (oder nur einen Bereich) verwerfen – der Aufrufer lädt danach vom Server neu */
    discard(area?: string): number {
      const n = area ? jobs.filter((j) => j.area === area).length : jobs.length;
      if (n) set(area ? jobs.filter((j) => j.area !== area) : []);
      return n;
    },
    /**
     * Vorgänge eines Bereichs der Reihe nach erneut ausführen. ok → entfernen; transient → anhalten, Rest bleibt;
     * rejected → diesen und alle folgenden des Bereichs verwerfen (sie bauen aufeinander auf).
     */
    async resend(area: string, runner: (job: HeldJob) => Promise<SendOutcome>): Promise<ResendReport> {
      if (running.has(area)) return { busy: true, sent: 0, dropped: 0, left: this.count(area) };
      running.add(area);
      subs.forEach((f) => f());
      let sent = 0, dropped = 0;
      try {
        for (;;) {
          const job = jobs.find((j) => j.area === area);
          if (!job) break;
          const r = await runner(job);
          if (r === 'ok') { set(jobs.filter((j) => j.id !== job.id)); sent++; continue; }
          if (r === 'transient') break;
          const rest = jobs.filter((j) => j.area === area);
          dropped += rest.length;
          set(jobs.filter((j) => j.area !== area));
          break;
        }
      } finally {
        running.delete(area);
        subs.forEach((f) => f());
      }
      return { busy: false, sent, dropped, left: this.count(area) };
    },
  };
}
export type Outbox = ReturnType<typeof createOutbox>;

/** Meldung, wenn beim „Erneut senden“ mehr als der abgelehnte Vorgang verworfen wurde (die Nachfolger bauen darauf auf); sonst null */
export function droppedText(dropped: number): string | null {
  if (dropped < 2) return null;
  return `${dropped} wartende Änderungen wurden verworfen (die abgelehnte und ${dropped - 1} davon abhängige) – bitte neu eingeben.`;
}

/** Text für die Verbindungsleiste: wie viele Änderungen warten */
export function heldText(count: number): string {
  return count === 1 ? 'Nicht gespeichert – 1 Änderung wartet. Verbindung prüfen, dann „Erneut senden“.' : `Nicht gespeichert – ${count} Änderungen warten. Verbindung prüfen, dann „Erneut senden“.`;
}

/**
 * Beim erneuten Senden gilt „Eintrag mit dieser ID gibt es schon“ als Erfolg – aber nur bei einem Konflikt auf dem Primärschlüssel
 * genau dieser Tabelle (z. B. defects_pkey). Jede andere Eindeutigkeitsverletzung (Nummer, Kürzel …) bleibt ein Fehler.
 */
export function isDuplicateOn(e: unknown, constraint: string): boolean {
  const x = e as { code?: string; message?: string; details?: string } | null;
  if (!x) return false;
  const text = `${x.message ?? ''} ${x.details ?? ''}`;
  if (!(x.code === '23505' || /duplicate key value violates unique constraint/i.test(text))) return false;
  return new RegExp(`unique constraint "${constraint}"`).test(text);
}

/** Einfügen mit fester ID wiederholbar machen: ein Konflikt auf dem angegebenen Primärschlüssel heißt „war schon gespeichert“ (Stufe B2b) */
export async function insertIdempotent(run: () => PromiseLike<{ error: unknown }>, constraint: string): Promise<void> {
  const { error } = await run();
  if (error && !isDuplicateOn(error, constraint)) throw error;
}
