// Bereich „sitzungen“ (4b): Live-Sitzungen aus Supabase (supabase/migrations/*_live_sessions.sql).
//   Live-Quiz (4d-1): nur über live_quiz_view; richtige Antworten erst nach Schließen der Frage.
//   Q&A (4e-1): nur über live_qa_view; Texte wartender/ausgeblendeter Fragen nur über live_qa_pending / live_qa_hidden.
//   Puls-Check (4e-2): nur über live_pulse_view / live_pulse_history; vor dem Beenden gibt es nur „x von y“.
//   Lesen: live_sessions / live_participants (RLS: Moderation ab „Bearbeiten“, nie Tablet; Hashes sind nicht lesbar).
//   Workshop-Board (4c-1): nur über live_board_view – die Kartentabellen sind für den Browser gesperrt.
//   Schreiben: nur live_session_* / live_participant_remove / live_board_* / live_card_* (ausblenden, gruppieren, Matrix, Übernahme). Gäste laufen getrennt über /api/live/*.
import { flagsFromRpc, skipLiveLoad } from '../featureLogic';
import { listOrEmptyWithoutRight, viewOrNullWithoutRight, type RpcResult } from '../noRightLogic';
import type { AppState, AuditEntry, BoardPhase, BoardView, LiveParticipant, LiveSession, PulseQuestionDraft, PulseRound, PulseView, QaAction, QaHidden, QaPending, QaView, Quadrant, QuizQuestionDraft, QuizSource, QuizView } from '../../types';
import { auditRoleOf, type AuditTrailRow } from '../masterDataDb';
import { getActiveOrg, registerAdapter, reloadArea, runQueued } from './adapter';
import { sb } from './client';

const AREA = 'sitzungen' as const;
const AUDIT_COLS = 'source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash';
const SESSION_COLS = 'id, nr, kind, title, status, expires_at, max_participants, created_at, created_by, ended_at, ended_by, join_locked';
const PARTICIPANT_COLS = 'id, session_id, no, nickname, joined_at, left_at, removed_at';
interface SRow { id: string; nr: string; kind: LiveSession['kind']; title: string; status: 'offen' | 'beendet'; expires_at: string; max_participants: number; created_at: string; created_by: string; ended_at: string | null; ended_by: string; join_locked: boolean }
interface PRow { id: string; session_id: string; no: number; nickname: string; joined_at: string; left_at: string | null; removed_at: string | null }
const session = (r: SRow): LiveSession => ({ id: r.id, nr: r.nr, kind: r.kind, title: r.title, status: r.status, expiresAt: r.expires_at, maxParticipants: r.max_participants, createdAt: r.created_at, createdBy: r.created_by, endedAt: r.ended_at, endedBy: r.ended_by, joinLocked: r.join_locked });
const participant = (r: PRow): LiveParticipant => ({ id: r.id, sessionId: r.session_id, no: r.no, nickname: r.nickname, joinedAt: r.joined_at, leftAt: r.left_at, removedAt: r.removed_at });
const entry = (r: AuditTrailRow): AuditEntry => ({ id: `al-${r.id}`, ts: new Date(r.at).toISOString(), role: auditRoleOf(r.by_level), user: r.by_name, hash: r.hash, entityType: 'live', entityId: r.entity_id, ref: r.ref ?? '', text: r.text });
const one = <T>(r: { data: unknown; error: unknown }): T => { if (r.error) throw r.error; return r.data as T; };

const notNull = <T>(x: T | null): x is T => x !== null;
/** Ansicht einer Sitzung; ist das Modul „Live“ abgeschaltet (42501), fehlt sie – der Start darf daran nicht scheitern */
const view = <T>(sessionId: string, r: RpcResult<T>): (T & { sessionId: string }) | null => { const v = viewOrNullWithoutRight(r); return v ? { ...v, sessionId } : null; };

const EMPTY: Partial<AppState> = { livePulses: [], pulseRounds: [], liveQa: [], liveQuizzes: [], liveSessions: [], liveParticipants: [], liveBoards: [], serverAudit: { [AREA]: [] } };

async function load(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  // Modul „Live“ aus (Feature-Flag): nichts abfragen – die Ansichten wären für die Moderation gesperrt (403). Ein Fehler beim Lesen der Schalter lädt normal.
  const flags = await c.rpc('feature_flags_get', { p_org: orgId }).then((r) => (r.error ? undefined : flagsFromRpc(r.data)), () => undefined);
  if (skipLiveLoad(flags)) return EMPTY;
  // 4f: abgelaufene, nicht beendete Sitzungen der eigenen Firma werden hier geschlossen (ohne Berechtigung: 0, kein Fehler).
  // Der Server wertet sie aus: Puls unter 3 Abgaben „zu wenig Beteiligung“, nicht ausgewertetes Quiz „abgebrochen“.
  await c.rpc('live_sessions_close_expired', { p_org: orgId }).then(() => undefined, () => undefined);
  const [sessions, audit] = await Promise.all([
    c.from('live_sessions').select(SESSION_COLS).eq('org_id', orgId).order('created_at', { ascending: false }).limit(50),
    c.from('audit_trail_v').select(AUDIT_COLS).eq('org_id', orgId).eq('entity_type', 'live').order('at', { ascending: false }).limit(300),
  ]);
  const list = one<SRow[]>(sessions).map(session);
  // Teilnehmende nur für offene Sitzungen
  const open = list.filter((x) => x.status === 'offen').map((x) => x.id);
  const people = open.length ? one<PRow[]>(await c.from('live_participants').select(PARTICIPANT_COLS).in('session_id', open).order('no').limit(1000)) : [];
  const boards = (await Promise.all(list.filter((x) => x.status === 'offen' && x.kind === 'board')
    .map(async (x) => view<BoardView>(x.id, await c.rpc('live_board_view', { p_session: x.id })))))
    .filter(notNull);
  // Quiz: offene und die zuletzt beendeten (abgebrochene Versuche bleiben im Verlauf sichtbar)
  const quizzes = (await Promise.all(list.filter((x) => x.kind === 'quiz').slice(0, 20)
    .map(async (x) => view<QuizView>(x.id, await c.rpc('live_quiz_view', { p_session: x.id })))))
    .filter(notNull);
  const qa = (await Promise.all(list.filter((x) => x.kind === 'qa').slice(0, 20)
    .map(async (x) => view<QaView>(x.id, await c.rpc('live_qa_view', { p_session: x.id })))))
    .filter(notNull);
  const pulses = (await Promise.all(list.filter((x) => x.kind === 'puls' && x.status === 'offen')
    .map(async (x) => view<PulseView>(x.id, await c.rpc('live_pulse_view', { p_session: x.id })))))
    .filter(notNull);
  // Ohne Moderationsrecht (z. B. Tablet-Gerätekonto) bleibt der Puls-Verlauf leer; jeder andere Fehler wird nicht verschluckt
  const rounds = listOrEmptyWithoutRight(await c.rpc('live_pulse_history', { p_org: orgId }) as RpcResult<PulseRound[]>);
  return { livePulses: pulses, pulseRounds: rounds, liveQa: qa, liveQuizzes: quizzes, liveSessions: list, liveParticipants: people.map(participant), liveBoards: boards, serverAudit: { [AREA]: one<AuditTrailRow[]>(audit).map(entry).reverse() } };
}
registerAdapter({ area: AREA, slices: ['liveSessions', 'liveParticipants', 'liveBoards', 'liveQuizzes', 'liveQa', 'livePulses', 'pulseRounds', 'serverAudit'], load });

const orgId = (): string => { const o = getActiveOrg(); if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.'); return o; };
/** Ausführen, Fehler weiterreichen, danach den Bereich neu laden */
const call = <T>(fn: string, args: () => Record<string, unknown>) => runQueued(AREA, async () => {
  const data = one<T>(await sb().rpc(fn, args()));
  await reloadArea(AREA).catch(() => undefined);
  return data;
});

export const createSession = (title: string, minutes: number) => call<{ id: string; nr: string; code: string }>('live_session_create', () => ({ p_org: orgId(), p_title: title, p_minutes: minutes }));
export const newSessionCode = (id: string) => call<{ id: string; code: string }>('live_session_new_code', () => ({ p_session: id }));
export const extendSession = (id: string, minutes: number) => call<string>('live_session_extend', () => ({ p_session: id, p_minutes: minutes }));
export const endSession = (id: string) => call<null>('live_session_end', () => ({ p_session: id }));
export const removeParticipant = (id: string) => call<null>('live_participant_remove', () => ({ p_participant: id }));

export const createBoard = (title: string, minutes: number, columns: string[], points: number) =>
  call<{ id: string; nr: string; code: string }>('live_board_create', () => ({ p_org: orgId(), p_title: title, p_minutes: minutes, p_columns: columns, p_points: points }));
export const advanceBoard = (sessionId: string, to: BoardPhase) => call<BoardPhase>('live_board_advance', () => ({ p_session: sessionId, p_to: to }));
export const setCardHidden = (cardId: string, hidden: boolean) => call<null>('live_card_set_hidden', () => ({ p_card: cardId, p_hidden: hidden }));
/** Ergebnis einer beendeten Sitzung nachlesen */
export const fetchBoard = async (sessionId: string) => one<BoardView>(await sb().rpc('live_board_view', { p_session: sessionId }));

export const setJoinLock = (id: string, locked: boolean) => call<null>('live_session_set_join_lock', () => ({ p_session: id, p_locked: locked }));
/** Eine Schnittstelle für Hand, Regel und später KI: die erste Karte gibt den Titel */
export const groupCards = (sessionId: string, cardIds: string[], source: 'manuell' | 'regel' | 'ki') => call<string>('live_card_group', () => ({ p_session: sessionId, p_cards: cardIds, p_source: source }));
export const ungroupCard = (cardId: string) => call<null>('live_card_ungroup', () => ({ p_card: cardId }));
export const setQuadrant = (cardId: string, quadrant: Quadrant | null) => call<null>('live_card_set_quadrant', () => ({ p_card: cardId, p_quadrant: quadrant }));
export interface Takeover { target: 'massnahme' | '8d'; text: string; owner: string; due: string; reportId: string }
export const takeoverCard = (cardId: string, t: Takeover) => call<{ target: string; ref: string }>('live_card_takeover', () => ({
  p_card: cardId, p_target: t.target, p_text: t.text, p_owner: t.owner, p_due: t.due || null, p_report: t.reportId || null,
}));

export const createQuiz = (title: string, minutes: number, questions: QuizQuestionDraft[], threshold: number, trainingSessionId: string, source?: { documentId: string; revision: number } | null) =>
  call<{ id: string; nr: string; code: string }>(source ? 'live_quiz_create_from_guide' : 'live_quiz_create', () => ({
    p_org: orgId(), p_title: title, p_minutes: minutes, p_questions: questions, p_threshold: threshold, p_training: trainingSessionId || null,
    ...(source ? { p_document: source.documentId, p_revision: source.revision } : {}),
  }));
export const fetchQuizSource = async (sessionId: string) => one<QuizSource | null>(await sb().rpc('live_quiz_source', { p_session: sessionId }));
export const unlinkQuizSource = (sessionId: string) => call<null>('live_quiz_unlink_source', () => ({ p_session: sessionId }));
export const startQuiz = (id: string) => call<number>('live_quiz_start', () => ({ p_session: id }));
export const openQuestion = (id: string, no: number) => call<null>('live_quiz_open', () => ({ p_session: id, p_no: no }));
export const closeQuestion = (id: string, no: number) => call<null>('live_quiz_close', () => ({ p_session: id, p_no: no }));
export const finishQuiz = (id: string) => call<unknown>('live_quiz_finish', () => ({ p_session: id }));
/** Fragen eines beendeten Quiz als Entwurf übernehmen */
export const fetchQuizTemplate = async (sessionId: string) => one<QuizQuestionDraft[]>(await sb().rpc('live_quiz_template', { p_session: sessionId }));

export const createQa = (title: string, minutes: number, moderated: boolean) =>
  call<{ id: string; nr: string; code: string }>('live_qa_create', () => ({ p_org: orgId(), p_title: title, p_minutes: minutes, p_moderated: moderated }));
export const setQaModerated = (id: string, moderated: boolean) => call<null>('live_qa_set_moderated', () => ({ p_session: id, p_moderated: moderated }));
export const setQaAccepting = (id: string, accepting: boolean) => call<null>('live_qa_set_accepting', () => ({ p_session: id, p_accepting: accepting }));
export const setQuestion = (questionId: string, action: QaAction) => call<null>('live_question_set', () => ({ p_question: questionId, p_action: action }));
export const redactQuestion = (questionId: string) => call<null>('live_question_redact', () => ({ p_question: questionId }));
export const takeoverQuestion = (questionId: string, text: string, owner: string, due: string) => call<{ ref: string; code: string }>('live_question_takeover', () => ({
  p_question: questionId, p_text: text, p_owner: owner, p_due: due || null,
}));
/** Ungeprüfte bzw. ausgeblendete Texte nur auf ausdrücklichen Aufruf laden – sie liegen nie im Store */
export const fetchPending = async (sessionId: string) => one<QaPending[]>(await sb().rpc('live_qa_pending', { p_session: sessionId }));
export const fetchHidden = async (sessionId: string) => one<QaHidden[]>(await sb().rpc('live_qa_hidden', { p_session: sessionId }));

export const createPulse = (title: string, minutes: number, questions: PulseQuestionDraft[], deptCode: string) =>
  call<{ id: string; nr: string; code: string }>('live_pulse_create', () => ({ p_org: orgId(), p_title: title, p_minutes: minutes, p_questions: questions, p_dept: deptCode }));
