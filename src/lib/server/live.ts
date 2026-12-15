// Gast-Routen für Live-Sitzungen (4b): Gäste haben kein Konto und keinen Datenbankzugriff. Nur diese Server-Routen rufen
// mit service_role die Funktionen live_join / live_state / live_leave und
// fürs Workshop-Board live_card_add / live_card_withdraw / live_vote,
// fürs Quiz live_quiz_answer, für Q&A live_question_add / live_question_withdraw / live_question_vote,
// für den Puls-Check live_pulse_submit auf. Nach außen gehen nie Datenbankmeldungen.
import { createHash, randomBytes } from 'node:crypto';
import { BOARD_ERRORS } from '../liveBoardLogic.ts';
import { PULSE_ERRORS } from '../livePulseLogic.ts';
import { QA_ERRORS } from '../liveQaLogic.ts';
import { QUIZ_ERRORS } from '../liveQuizLogic.ts';
import { FEATURE_OFF } from '../featureLogic.ts';
import { HttpError, adminClient, json, serverReady } from './supa';

export const newToken = () => randomBytes(32).toString('base64url');
export const tokenHash = (t: string) => createHash('sha256').update(t).digest('hex');
export const clientIp = (req: Request) => (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'lokal';

export async function liveRpc<T>(fn: 'live_join' | 'live_state' | 'live_leave' | 'live_card_add' | 'live_card_withdraw' | 'live_vote' | 'live_quiz_answer' | 'live_question_add' | 'live_question_withdraw' | 'live_question_vote' | 'live_pulse_submit', args: Record<string, string | number | boolean | (number | null)[]>): Promise<T> {
  if (!serverReady()) throw new HttpError(503, 'Beitritt ist auf diesem Server nicht eingerichtet.');
  const { data, error } = await adminClient().rpc(fn, args);
  // Modul „Live“ für die Firma aus (7a): der Trigger feature_table_guard meldet AF001 – verständliche Meldung statt 502
  if (error?.code === 'AF001') throw new HttpError(403, FEATURE_OFF);
  if (error) { console.error(`[live] ${fn}`, error.message); throw new HttpError(502, 'Gerade nicht erreichbar – bitte erneut versuchen.'); }
  return data as T;
}

/** Ergebnis einer Board-Aktion in eine verständliche Meldung übersetzen */
export function boardResult(result: string) {
  if (result === 'ok') return json({ ok: true });
  const [status, message] = BOARD_ERRORS[result] ?? [400, 'Ungültige Anfrage.'];
  throw new HttpError(status, message);
}

/** Dasselbe für eine Quiz-Antwort */
export function quizResult(result: string) {
  if (result === 'ok') return json({ ok: true });
  const [status, message] = QUIZ_ERRORS[result] ?? [400, 'Ungültige Anfrage.'];
  throw new HttpError(status, message);
}

/** Dasselbe für eine Q&A-Aktion */
export function qaResult(result: string) {
  if (result === 'ok') return json({ ok: true });
  const [status, message] = QA_ERRORS[result] ?? [400, 'Ungültige Anfrage.'];
  throw new HttpError(status, message);
}

/** Dasselbe für eine Puls-Abgabe */
export function pulseResult(result: string) {
  if (result === 'ok') return json({ ok: true });
  const [status, message] = PULSE_ERRORS[result] ?? [400, 'Ungültige Anfrage.'];
  throw new HttpError(status, message);
}

export function guestFail(e: unknown) {
  if (e instanceof HttpError) return json({ error: e.message }, e.status);
  console.error('[live]', e instanceof Error ? e.message : e);
  return json({ error: 'Gerade nicht erreichbar – bitte erneut versuchen.' }, 500);
}
