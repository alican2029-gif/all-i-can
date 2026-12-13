// Reine Logik der LPA-Durchführung (AP B2). Die Regeln entsprechen lpa_answer / lpa_finish in der Datenbank.
import type { ChecklistItem, LpaAnswer, LpaLayer, LpaResult, LpaRun } from '../types';

export const LPA_MAX = { value: 500, note: 500, title: 300, reason: 500 } as const;
export const LPA_RESULT_LABEL: Record<LpaResult, string> = { ok: 'i. O.', nok: 'n. i. O.', na: 'entfällt' };
export const LPA_STATUS_LABEL = { offen: 'Offen', abgeschlossen: 'Abgeschlossen', abgebrochen: 'Abgebrochen' } as const;

const NUMBER = /^-?[0-9]{1,12}([.,][0-9]{1,6})?$/;

/** Ergebnis, das gespeichert wird: bei Messwerten mit Grenzen entscheidet der Wert, nicht die Person */
export function judge(item: ChecklistItem, result: LpaResult, value: string): { result: LpaResult; value: string; error: string | null } {
  const v = value.trim().slice(0, LPA_MAX.value);
  if (result === 'na' || item.type === 'ok_nok') return { result, value: '', error: null };
  if (item.type === 'text') return { result, value: v, error: v ? null : 'Bitte den Text eingeben.' };
  if (!NUMBER.test(v)) return { result, value: v, error: 'Bitte den Messwert als Zahl eingeben.' };
  if (item.min === null && item.max === null) return { result, value: v, error: null };
  const n = Number(v.replace(',', '.'));
  const out = (item.min !== null && n < item.min) || (item.max !== null && n > item.max);
  return { result: out ? 'nok' : 'ok', value: v, error: null };
}

/** Fragen eines Durchgangs: die für den gewählten Layer (wie itemsForLayer im Editor) */
export const runItems = (items: ChecklistItem[], layer: LpaLayer) => items.filter((i) => i.layers.includes(layer));

/** Was fehlt bis zum Abschluss? Erste Meldung zuerst. */
export function finishBlockers(items: ChecklistItem[], answers: LpaAnswer[]): string[] {
  const by = new Map(answers.map((a) => [a.itemId, a]));
  const out: string[] = [];
  const open = items.filter((i) => !by.has(i.id)).length;
  if (open) out.push(`Noch ${open} Prüfpunkt(e) offen.`);
  if (answers.some((a) => a.result === 'nok' && a.note.trim().length < 3)) out.push('Bei „n. i. O.“ fehlt eine kurze Notiz.');
  if (items.some((i) => i.photoOnNok && by.get(i.id)?.result === 'nok' && !by.get(i.id)?.photoKey)) out.push('Zu einer Abweichung fehlt das verlangte Foto.');
  return out;
}

export const countResults = (answers: LpaAnswer[]) => ({
  ok: answers.filter((a) => a.result === 'ok').length, nok: answers.filter((a) => a.result === 'nok').length, na: answers.filter((a) => a.result === 'na').length,
});

/** Erfüllungsgrad in Prozent ohne „entfällt“; null, wenn nichts bewertet ist */
export const fulfilment = (r: Pick<LpaRun, 'okCount' | 'nokCount'>): number | null =>
  r.okCount + r.nokCount === 0 ? null : Math.round((r.okCount / (r.okCount + r.nokCount)) * 100);

/** Grenzen eines Messwerts als Text, z. B. „10 … 12 Nm“ */
export function limitText(i: ChecklistItem): string {
  if (i.type !== 'zahl') return '';
  const u = i.unit ? ` ${i.unit}` : '';
  if (i.min !== null && i.max !== null) return `${i.min} … ${i.max}${u}`;
  if (i.min !== null) return `mindestens ${i.min}${u}`;
  if (i.max !== null) return `höchstens ${i.max}${u}`;
  return i.unit;
}
