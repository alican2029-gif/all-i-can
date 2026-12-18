// Maßnahmentyp, Änderungs-Block (ISO 9001 6.3 / 8.5.6) und zeitversetzte Wirksamkeitsprüfung – reine Logik ohne Store, auch unter `node --test`.
// Gleiche Regeln wie measures_extra_guard und notify_due_verifications in der Datenbank (supabase/migrations/20261218100000_*.sql).
import type { ChangeMeta, Measure, MeasureKind, VerifyResult } from '../types.ts';

export const KIND_LABEL: Record<MeasureKind, string> = { korrektur: 'Korrektur', vorbeugung: 'Vorbeugung', aenderung: 'Änderung' };
export const KIND_HELP: Record<MeasureKind, string> = {
  korrektur: 'Beseitigt eine aufgetretene Abweichung bzw. ihre Ursache.',
  vorbeugung: 'Verhindert, dass eine Abweichung erst entsteht (Risiko, Chance).',
  aenderung: 'Geplante Änderung am QM-System oder an Prozessen – mit Prüfung und Freigabe (ISO 9001 6.3, 8.5.6).',
};
export const kindOf = (m: Pick<Measure, 'kind'>): MeasureKind => m.kind ?? 'korrektur';
/** Nur Maßnahmen der Tabelle measures tragen Typ und Nachprüfung – Risiko-Maßnahmen und Beschlüsse der Managementbewertung nicht */
export const supportsExtras = (m: Pick<Measure, 'refType'>) => m.refType !== 'risiko' && m.refType !== 'review';

export const EMPTY_CHANGE: ChangeMeta = { purpose: '', consequences: '', resources: '', approved: false, approvedBy: '', approvedAt: '' };
export const changeOf = (m: Pick<Measure, 'change'>): ChangeMeta => ({ ...EMPTY_CHANGE, ...(m.change ?? {}) });
export const CHANGE_FIELDS: { key: 'purpose' | 'consequences' | 'resources'; label: string; hint: string }[] = [
  { key: 'purpose', label: 'Zweck der Änderung', hint: 'Was wird geändert und warum? (6.3 a)' },
  { key: 'consequences', label: 'Folgen / Integrität des QM-Systems', hint: 'Was ändert sich in Prozessen, Dokumenten, Prüfplänen? Bleibt das QMS wirksam? (6.3 b)' },
  { key: 'resources', label: 'Ressourcen und Betroffene', hint: 'Wer und was wird gebraucht, wer ist betroffen und informiert? (6.3 c, d)' },
];
const MIN_TEXT = 3;
/** Felder, die vor der Freigabe noch fehlen (wie measures_extra_guard) */
export function changeMissing(c: Pick<ChangeMeta, 'purpose' | 'consequences' | 'resources'>): string[] {
  return CHANGE_FIELDS.filter((f) => c[f.key].trim().length < MIN_TEXT).map((f) => f.label);
}
/** Freigabe möglich? Fehlermeldung oder null (Recht „Freigeben“ prüft zusätzlich die Datenbank) */
export function approveError(m: Pick<Measure, 'kind' | 'change'>): string | null {
  if (kindOf(m) !== 'aenderung') return 'Nur Änderungen werden freigegeben.';
  const c = changeOf(m);
  if (c.approved) return 'Diese Änderung ist bereits freigegeben.';
  const miss = changeMissing(c);
  return miss.length ? `Bitte zuerst ausfüllen: ${miss.join(', ')}.` : null;
}
/** Eine Änderung gilt erst nach der Freigabe als erledigt (umgesetzt) */
export const mayComplete = (m: Pick<Measure, 'kind' | 'change'>) => kindOf(m) !== 'aenderung' || changeOf(m).approved;
export const changeLocked = (m: Pick<Measure, 'change'>) => changeOf(m).approved;

// ---------- Nachprüfung ----------
export type VerifyState = 'keine' | 'geplant' | 'faellig' | 'ueberfaellig' | 'wirksam' | 'nicht_wirksam';
export const VERIFY_LABEL: Record<VerifyState, string> = {
  keine: 'Keine Nachprüfung', geplant: 'Nachprüfung geplant', faellig: 'Nachprüfung fällig', ueberfaellig: 'Nachprüfung überfällig', wirksam: 'Wirksam', nicht_wirksam: 'Nicht wirksam',
};
/** „fällig“ erst, wenn die Maßnahme erledigt ist (vorher wird nichts geprüft); überfällig ab dem Tag nach dem Termin */
export function verifyState(m: Pick<Measure, 'verifyDue' | 'verifyResult' | 'done'>, today: string): VerifyState {
  if (m.verifyResult === 'wirksam' || m.verifyResult === 'nicht_wirksam') return m.verifyResult;
  if (!m.verifyDue) return 'keine';
  if (!m.done || m.verifyDue > today) return 'geplant';
  return m.verifyDue < today ? 'ueberfaellig' : 'faellig';
}
export const verifyOpen = (m: Pick<Measure, 'verifyDue' | 'verifyResult'>) => !!m.verifyDue && (m.verifyResult ?? 'offen') === 'offen';
export const verifyClosed = (m: Pick<Measure, 'verifyResult'>) => m.verifyResult === 'wirksam' || m.verifyResult === 'nicht_wirksam';

/** Termin aus Basisdatum plus Wochen (Schnellwahl +4 / +8 Wochen) */
export function addWeeks(iso: string, weeks: number): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  d.setDate(d.getDate() + weeks * 7);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** Ausgangsdatum der Schnellwahl: Erledigungstag, sonst heute */
export const quickBase = (m: Pick<Measure, 'doneAt'>, today: string) => m.doneAt ?? today;

/** Fehler beim Setzen eines Nachprüfungstermins (wie measures_extra_guard) oder null */
export function verifyDueError(due: string, createdAt: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return 'Bitte ein Datum wählen.';
  if (due < createdAt.slice(0, 10)) return 'Der Nachprüfungstermin liegt vor dem Anlegen der Maßnahme.';
  return null;
}
/** Fehler beim Abschließen der Nachprüfung oder null */
export function verifyCloseError(m: Pick<Measure, 'done' | 'verifyDue' | 'verifyResult'>, result: 'wirksam' | 'nicht_wirksam', note: string): string | null {
  if (!m.verifyDue) return 'Zuerst einen Nachprüfungstermin setzen.';
  if (verifyClosed(m)) return 'Die Wirksamkeitsprüfung ist schon abgeschlossen.';
  if (!m.done) return 'Die Wirksamkeit lässt sich erst prüfen, wenn die Maßnahme erledigt ist.';
  if (result === 'nicht_wirksam' && note.trim().length < 5) return 'Bei „nicht wirksam“ bitte kurz begründen und die Nachbesserung festhalten (mindestens 5 Zeichen).';
  return null;
}
export const NOT_EFFECTIVE_HINT = 'Nicht wirksam: Die Maßnahme hat das Problem nicht gelöst. Bitte eine neue oder nachgebesserte Maßnahme anlegen (im 8D unter D5/D7, sonst im jeweiligen Bezug) und deren Wirksamkeit erneut prüfen.';

/** Offene Nachprüfungen (Termin gesetzt, noch kein Ergebnis) zu einem Bezug, z. B. einem 8D */
export const openVerifications = (list: Measure[], refType: Measure['refType'], refId: string) =>
  list.filter((m) => m.refType === refType && m.refId === refId && verifyOpen(m)).sort((a, b) => (a.verifyDue ?? '').localeCompare(b.verifyDue ?? ''));
/** Fällige und überfällige Nachprüfungen (Maßnahme erledigt, Termin erreicht, noch ohne Ergebnis) – Grundlage für „Meine Aufgaben“ und die Erinnerung */
export const dueVerifications = (list: Measure[], today: string) =>
  list.filter((m) => supportsExtras(m) && m.done && verifyOpen(m) && (m.verifyDue ?? '') <= today).sort((a, b) => (a.verifyDue ?? '').localeCompare(b.verifyDue ?? ''));
/** Tage seit dem Termin (0 = heute fällig) */
export const verifyDaysLate = (due: string, today: string) => Math.max(0, Math.round((new Date(`${today}T12:00:00`).getTime() - new Date(`${due}T12:00:00`).getTime()) / 864e5));
