// Schnelle Erfassung am Handy (Stufe A, „20-Sekunden-Mittelweg“): Im ersten Block steht nur das Nötigste (Ort, Sperre, Foto, ein
// Satz). Artikel, Charge, Fehlerart usw. dürfen leer bleiben und werden von der QM nachgepflegt. Reine Logik ohne Store/React.
//   · Die Lockerung gilt nur für die Schnellmeldung (Rolle Melder) UND nur, solange die Firma das Formular „Fehlermeldung“ nicht am
//     Server aktiviert hat – hat sie es aktiviert, gelten ihre Stufen (Pflichtfelder E2) unverändert.
//   · Eine kurze Meldung läuft nie still in ein falsches Feld: die Fehlerart fällt auf den Sammelposten („Sonstiges“, Merkmal rest),
//     und die Meldung wird als „Angaben ergänzen“ markiert (Liste, Filter, Meldung selbst), bis Artikel und Charge stehen.
import type { Defect } from '../types.ts';

/** Felder (Katalogname in requiredLogic), die in der Schnellmeldung entfallen dürfen */
export const QUICK_RELAXED: readonly string[] = ['article', 'batch', 'qty'];

export interface QuickMode { quick: boolean; formActive: boolean }

/** Welche Pflichtfelder werden in dieser Lage nicht verlangt? */
export const skippedRequired = (m: QuickMode): readonly string[] => (m.quick && !m.formActive ? QUICK_RELAXED : []);

/** Fehlerart: in der Schnellmeldung ohne Auswahl der Sammelposten, sonst unverändert (leer bleibt ein Pflichtfehler) */
export function effectiveErrorType(errorType: string, m: QuickMode, restLabel: string): string {
  return errorType.trim() ? errorType : m.quick && !m.formActive ? restLabel : '';
}

/** Muss die Fehlerart im ersten Block gewählt werden? (nur außerhalb der gelockerten Schnellmeldung) */
export const errorTypeRequired = (m: QuickMode): boolean => !(m.quick && !m.formActive);

/** Felder des Formulars, die im eingeklappten Block „Weitere Angaben“ liegen – hat eines einen Fehler, klappt der Block auf */
export const HIDDEN_FIELDS = ['article', 'batch', 'errorType', 'qty', 'productGroup', 'deliveryDate', 'fehlerbild'] as const;
export const hiddenHasError = (errorKeys: readonly string[]): boolean => errorKeys.some((k) => (HIDDEN_FIELDS as readonly string[]).includes(k));

export type GapField = 'article' | 'batch';
/**
 * Was fehlt an einer (schnell erfassten) Meldung? Nur Artikel und Charge – die Fehlerart wird nicht allein bewertet, denn
 * „Sonstiges“ ist auch eine echte Auswahl. Ist die Fehlerart der Sammelposten und etwas fehlt, steht sie als Hinweis dabei.
 */
export function quickGaps(d: Pick<Defect, 'article' | 'batch' | 'status'>, restType: boolean): { fields: GapField[]; labels: string[]; open: boolean } {
  const fields: GapField[] = [];
  if (!(d.article ?? '').trim()) fields.push('article');
  if (!(d.batch ?? '').trim()) fields.push('batch');
  const labels: string[] = fields.map((f) => (f === 'article' ? 'Artikel / Bauteil' : 'Charge / Auftrag'));
  if (fields.length && restType) labels.push('Fehlerart (steht auf Sammelposten)');
  return { fields, labels, open: fields.length > 0 && d.status !== 'freigegeben' };
}

/** „Angaben ergänzen“ gilt für noch nicht abgeschlossene Meldungen mit fehlendem Artikel oder fehlender Charge */
export const needsCompletion = (d: Pick<Defect, 'article' | 'batch' | 'status'>, restType = false): boolean => quickGaps(d, restType).open;
