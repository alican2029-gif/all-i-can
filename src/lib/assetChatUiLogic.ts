// Anlagen-KI, QM-Oberfläche (D8c): reine Anzeige- und Prüfregeln. Rechte-Stufen entscheiden hier nur, was die Oberfläche anbietet;
// verbindlich prüft die Datenbank (asset_excerpt_save, asset_excerpt_release, asset_ai_log_redact).
import type { AccessLevel } from '../types';

export const EXCERPT_MIN = 20;
export const EXCERPT_MAX = 30_000;
/** Der Warn-Zähler (Freigabe fehlte) erscheint nur ab dieser Anzahl je Anlage und Monat – wie in der Datenbank */
export const WARN_MIN = 5;

/** Wie die Datenbank zählt: Zeilenumbrüche vereinheitlichen, NUL-Zeichen raus, Ränder abschneiden */
export const excerptNormalize = (t: string) => t.replace(/\r\n/g, '\n').replace(/\u0000/g, '').trim();
/** Fehlertext zur Länge; leer = in Ordnung */
export function excerptProblem(text: string): string {
  const n = excerptNormalize(text).length;
  if (n < EXCERPT_MIN) return `Mindestens ${EXCERPT_MIN} Zeichen nötig (jetzt ${n}).`;
  if (n > EXCERPT_MAX) return `Höchstens ${EXCERPT_MAX.toLocaleString('de-DE')} Zeichen erlaubt (jetzt ${n.toLocaleString('de-DE')}).`;
  return '';
}

export const canEditExcerpt = (level?: AccessLevel) => !!level && ['host', 'admin', 'freigabe', 'bearbeiten'].includes(level);
export const canApproveExcerpt = (level?: AccessLevel) => !!level && ['host', 'admin', 'freigabe'].includes(level);
export const canRedactLog = (level?: AccessLevel) => level === 'host' || level === 'admin';
export const RELEASE_HINT = 'Freigabe durch QM-Leitung (Stufe „Bearbeiten & Freigeben“)';
export const DRAFT_HINT = 'Entwurf – am Tablet erst nach Freigabe sichtbar';

export type ExcerptStatus = 'entwurf' | 'gueltig' | 'ersetzt';
export const STATUS_LABEL: Record<ExcerptStatus, string> = { entwurf: 'Entwurf', gueltig: 'gültig', ersetzt: 'ersetzt' };
export const shaShort = (sha: string) => (sha ? `${sha.slice(0, 12)} …` : '–');

/** Zähler „Freigabe fehlte“: nur anzeigen, wenn die Datenbank einen Wert liefert (erst ab 5); sonst „–“ mit Hinweis */
export function warnCell(n: number | null | undefined): { text: string; title: string } {
  return n == null || n < WARN_MIN ? { text: '–', title: `unter ${WARN_MIN} wird nicht angezeigt` } : { text: String(n), title: 'Anfragen ohne Freigabe in diesem Monat' };
}

export interface LogRow { id: string; asset_id: string; asset_nr: string; asked_at: string; question: string; answer: string; lang: string; outcome: string; redacted_at: string | null }
export const UNANSWERED = ['not_in_manual', 'safety_unclear', 'rejected_by_check'] as const;
export const OUTCOME_LABEL: Record<string, string> = { not_in_manual: 'nicht im Handbuch', safety_unclear: 'sicherheitskritisch unklar', rejected_by_check: 'abgelehnt (Prüfung)', unavailable: 'KI nicht verfügbar', blocked: 'gesperrt', no_excerpt: 'ohne Auszug', answered: 'beantwortet' };
export interface QuestionGroup { key: string; question: string; count: number; assetNrs: string[]; langs: string[]; outcomes: string[]; last: string; ids: string[] }
const norm = (q: string) => q.toLowerCase().replace(/[\s.,;:!?"'„“”‚‘’()]+/g, ' ').trim();
/** Unbeantwortete Fragen, gleich lautende (ohne Satzzeichen/Schreibung) zusammengefasst mit Häufigkeit; häufigste zuerst. Geschwärzte Zeilen zählen nicht. */
export function groupUnanswered(rows: readonly LogRow[]): QuestionGroup[] {
  const map = new Map<string, QuestionGroup>();
  for (const r of rows) {
    if (!(UNANSWERED as readonly string[]).includes(r.outcome) || r.redacted_at) continue;
    const key = norm(r.question);
    if (!key) continue;
    const g = map.get(key) ?? { key, question: r.question.trim(), count: 0, assetNrs: [], langs: [], outcomes: [], last: r.asked_at, ids: [] };
    g.count++; g.ids.push(r.id);
    if (!g.assetNrs.includes(r.asset_nr)) g.assetNrs.push(r.asset_nr);
    if (!g.langs.includes(r.lang)) g.langs.push(r.lang);
    if (!g.outcomes.includes(r.outcome)) g.outcomes.push(r.outcome);
    if (r.asked_at > g.last) g.last = r.asked_at;
    map.set(key, g);
  }
  return [...map.values()].sort((a, b) => b.count - a.count || (a.last < b.last ? 1 : -1));
}

export interface GapRow { asset_id: string; asset_nr: string; period: string; total: number; not_in_manual: number; safety_unclear: number; rejected: number; unavailable: number; blocked: number; qual_warnings: number | null }
/** Zähler kommen als bigint (Text) aus der Datenbank */
export const gapOf = (r: Record<string, unknown>): GapRow => ({
  asset_id: String(r.asset_id), asset_nr: String(r.asset_nr), period: String(r.period), total: Number(r.total), not_in_manual: Number(r.not_in_manual), safety_unclear: Number(r.safety_unclear),
  rejected: Number(r.rejected), unavailable: Number(r.unavailable), blocked: Number(r.blocked), qual_warnings: r.qual_warnings == null ? null : Number(r.qual_warnings),
});
export const monthLabel = (iso: string) => { const d = new Date(`${iso.slice(0, 7)}-15T12:00:00`); return Number.isNaN(+d) ? iso : d.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }); };
/** Zeitpunkt auf die volle Stunde (so steht er im Protokoll) */
export const hourLabel = (iso: string) => { const d = new Date(iso); return Number.isNaN(+d) ? iso : `${d.toLocaleDateString('de-DE')}, ${String(d.getHours()).padStart(2, '0')} Uhr`; };

// ---------- Werker-Chat (D8d): was die Oberfläche je Status anbietet ----------
import type { TextKey } from './assetChatLogic.ts';
import type { UiKey } from './assetChatUiTexts.ts';

export interface ChatStatusIn { result: string; qual?: string; block?: string | null; ampel?: string }
export interface ChatGate {
  /** ask = Eingabe möglich; blocked = Sperrbalken, Eingabe aus, nie ein KI-Aufruf; fallback = feste Meldung plus Schaltflächen zu Bildanleitung/Handbuch */
  mode: 'ask' | 'blocked' | 'fallback';
  /** Balken über dem Chat: Farbe und fester, übersetzter Baustein */
  bar?: { tone: 'red' | 'yellow' | 'grey'; key: TextKey };
  /** feste Meldung der Rückfallansicht (Baustein aus TEXTS oder UI_TEXTS) */
  fallback?: { src: 'text'; key: TextKey } | { src: 'ui'; key: UiKey };
  /** Anmeldung mit PIN anbieten (nur Tablet ohne angemeldeten Werker) */
  login?: boolean;
}
/** Entscheidet vor JEDER Frage; Sperre geht vor allem anderen (kein KI-Aufruf, keine Bedienantwort). */
export function chatGate(st: ChatStatusIn | null, opts: { sim: boolean; device: boolean }): ChatGate {
  if (!st) return { mode: 'fallback', fallback: { src: 'text', key: 'unavailable' } };
  if (st.result === 'ok') {
    if (st.qual === 'nicht_freigegeben') return { mode: 'blocked', bar: { tone: 'red', key: 'blockedQual' } };
    if (st.block === 'nicht_freigegeben') return { mode: 'blocked', bar: { tone: 'red', key: 'blockedQual' } };
    if (st.block === 'gesperrt' || st.ampel === 'rot') return { mode: 'blocked', bar: { tone: 'red', key: 'blockedLocked' } };
  }
  const bar: ChatGate['bar'] = st.result !== 'ok' ? undefined
    : st.qual === 'bald_ablaufend' ? { tone: 'yellow', key: 'expiring' }
    : st.qual === 'keine_vorgabe' ? { tone: 'grey', key: 'noRequirement' }
    : st.qual === 'darf' ? undefined : { tone: 'grey', key: 'unknownQual' };
  if (st.result === 'aus') return { mode: 'fallback', fallback: { src: 'ui', key: 'notEnabled' } };
  if (st.result === 'recht') return opts.device ? { mode: 'fallback', fallback: { src: 'ui', key: 'noWorkerLogin' }, login: true } : { mode: 'fallback', fallback: { src: 'text', key: 'unavailable' } };
  if (st.result !== 'ok') return { mode: 'fallback', fallback: { src: 'text', key: 'unavailable' } };
  if (st.block === 'kein_auszug') return { mode: 'fallback', bar, fallback: { src: 'text', key: 'noExcerpt' } };
  if (opts.sim) return { mode: 'fallback', bar, fallback: { src: 'text', key: 'unavailable' } };
  return { mode: 'ask', bar };
}
export const CHAT_MAX = 500;
/** Antwort-Blöcke: Rückfall bei diesen Ergebnissen (KI nicht erreichbar, nichts hinterlegt) */
export const FALLBACK_OUTCOMES = ['unavailable', 'no_excerpt'] as const;
export const chatFallbackOutcome = (o: string) => (FALLBACK_OUTCOMES as readonly string[]).includes(o);
