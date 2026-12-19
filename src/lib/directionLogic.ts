// Paket 5.1a – Richtung eines Falls (kunde | lieferant | intern): reine Regeln ohne Store, React oder Server-Importe.
// Spiegel der Datenbankregeln (Migration *_richtung_kundenfassung.sql: defects_direction_guard, defect_direction_backfill, Abschluss je Richtung).
//   · direction = wem wir ein 8D schulden / wer betroffen ist. supplier_id = Verursacher. Beides kann gleichzeitig gesetzt sein.
//   · origin ist nur der Spiegel (kunde ⇔ reklamation) für Pareto, FSK, Dashboard, Review und triage().
//   · Leer (undefined) = „nicht eingestuft“ – Altbestand wird nie still zugeordnet.
import type { Defect, Direction } from '../types.ts';

export const DIRECTIONS: { key: Direction; label: string; hint: string }[] = [
  { key: 'intern', label: 'Intern', hint: 'Fehler in Produktion oder Wareneingang, kein Außenbezug' },
  { key: 'kunde', label: 'Kunde', hint: 'Kundenreklamation: wir schulden dem Kunden eine Antwort' },
  { key: 'lieferant', label: 'Lieferant', hint: 'Zukaufteil: der Lieferant ist Verursacher' },
];
export const directionLabel = (d?: Direction | null): string => (d ? DIRECTIONS.find((x) => x.key === d)!.label : 'Nicht eingestuft');
export const originOf = (d: Direction | undefined): 'intern' | 'reklamation' => (d === 'kunde' ? 'reklamation' : 'intern');

/** Pflichtgrund bei nachträglicher Änderung der Richtung eines abgeschlossenen Falls */
export const DIRECTION_REASON_MIN = 15;
/** Abschluss ohne 8D (sofort / kurzer Weg): Kunde nur mit Pflichtgrund ab 15 Zeichen, sonst wie bisher */
export const closeReasonMin = (d: Direction | undefined, base = 10): number => (d === 'kunde' ? 15 : base);
export const shortReasonRequired = (d: Direction | undefined): boolean => d === 'kunde';
export const SHORT_REASON_MIN = 15;

/** Vorbelegung bei Neuanlage ohne Angabe (wie der Server): origin reklamation → kunde, Lieferant gesetzt → lieferant, sonst intern */
export function deriveDirection(x: { origin?: 'intern' | 'reklamation'; supplierId?: string | null }): Direction {
  return x.origin === 'reklamation' ? 'kunde' : x.supplierId ? 'lieferant' : 'intern';
}

/** Automatischer Backfill im Altbestand: nur Reklamation OHNE Lieferant ist eindeutig (→ kunde). Alles andere bleibt „nicht eingestuft“. */
export function backfillDirection(d: Pick<Defect, 'direction' | 'origin' | 'supplierId'>): Direction | null {
  if (d.direction) return null;
  return d.origin === 'reklamation' && !d.supplierId ? 'kunde' : null;
}

/** Vorschlag für „Einstufung prüfen“ (nie automatisch): Reklamation → kunde (Lieferant bleibt Verursacher), Zukaufteil → lieferant, sonst intern */
export function suggestDirection(d: Pick<Defect, 'origin' | 'supplierId'>): { direction: Direction; why: string } {
  if (d.origin === 'reklamation') return { direction: 'kunde', why: d.supplierId ? 'Kundenreklamation; der Lieferant bleibt als Verursacher am Fall' : 'Kundenreklamation' };
  if (d.supplierId) return { direction: 'lieferant', why: 'Zukaufteil mit Lieferant' };
  return { direction: 'intern', why: 'weder Reklamation noch Lieferant' };
}
export const needsReview = (d: Pick<Defect, 'direction'>): boolean => !d.direction;

/** Prüft die Eingabe: Richtung „Lieferant“ braucht den Lieferanten aus dem Stamm (nur Neufälle; Altbestand bleibt unberührt) */
export function directionError(direction: Direction | undefined, supplierId: string | undefined | null): string | null {
  if (direction === 'lieferant' && !supplierId) return 'Bei Richtung „Lieferant“ bitte den Lieferanten aus dem Stamm wählen.';
  return null;
}

/** Ein Update, das die Richtung ändert, spiegelt origin mit (nie getrennt) */
export function withDirectionPatch(patch: Partial<Defect>): Partial<Defect> {
  return patch.direction ? { ...patch, origin: originOf(patch.direction) } : patch;
}

/** Zusätzliche Hinweise der Einstufung je Richtung (Empfehlung, nie Pflicht); wird von triage() in quality.ts genutzt */
export const LIEFERANT_QTY_8D = 50;
export function directionReasons(d: Partial<Pick<Defect, 'direction' | 'blocked' | 'qty'>>, repeats: number, fmeaHigh: boolean): { r8: string[]; rk: string[] } {
  const r8: string[] = [], rk: string[] = [];
  if (d.direction === 'kunde') r8.push('Kundenreklamation – der Kunde erwartet in der Regel einen 8D-Bericht');
  if (d.direction === 'lieferant') {
    if ((d.qty ?? 0) >= LIEFERANT_QTY_8D) r8.push(`Lieferantenfall mit größerer Menge (${d.qty} Stück)`);
    if (repeats >= 2) r8.push(`Wiederholer beim Lieferanten: ${repeats} ähnliche Meldungen in 90 Tagen`);
    if (!r8.length && (d.blocked || repeats >= 1)) rk.push('Lieferantenfall: Ursache und Maßnahme beim Lieferanten festhalten, kurzer Weg reicht bei kleinem Einzelfall');
  }
  if (fmeaHigh && d.direction !== 'kunde') r8.push('Der Artikel hat in der FMEA ein hohes Risiko (AP hoch)');
  return { r8, rk };
}
