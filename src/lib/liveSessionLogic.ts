// Live-Sitzungen mit QR-Beitritt (Phase C, 4b): reine Logik für Server-Route, Moderation und Gast-Seite.
import type { BoardView, PulseView, QaView, QuizView } from '../types';

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const DURATIONS: readonly { minutes: number; label: string }[] = [
  { minutes: 15, label: '15 Minuten' }, { minutes: 30, label: '30 Minuten' }, { minutes: 60, label: '1 Stunde' },
  { minutes: 120, label: '2 Stunden' }, { minutes: 240, label: '4 Stunden' }, { minutes: 480, label: '8 Stunden' },
];
export const EXTEND_MINUTES = 30;
export const POLL_MS = 2500;
export const NICKNAME_MAX = 30;

/** Code aus Eingabe oder Link: nur die 8 gültigen Zeichen, sonst null */
export function normalizeCode(raw: string): string | null {
  const c = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length === 8 && [...c].every((x) => CODE_ALPHABET.includes(x)) ? c : null;
}
export const formatCode = (code: string) => { const c = normalizeCode(code); return c ? `${c.slice(0, 4)}-${c.slice(4)}` : code; };
/** Link im QR: der Code steht hinter „#“ und wird so nie an einen Server oder in ein Zugriffsprotokoll gesendet */
export const joinUrl = (base: string, code: string) => `${base}#/mitmachen/${formatCode(code)}`;

export const cleanNickname = (raw: string) => raw.replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim().slice(0, NICKNAME_MAX);
/** Teilnehmer-Token: 32 Zufallsbytes als base64url */
export const isToken = (t: string) => /^[A-Za-z0-9_-]{43}$/.test(t);

export type SessionState = 'offen' | 'abgelaufen' | 'beendet';
export const sessionState = (s: { status: 'offen' | 'beendet'; expiresAt: string }, now = Date.now()): SessionState =>
  s.status === 'beendet' ? 'beendet' : Date.parse(s.expiresAt) <= now ? 'abgelaufen' : 'offen';
export function remainingText(expiresAt: string, now = Date.now()): string {
  const min = Math.ceil((Date.parse(expiresAt) - now) / 60000);
  if (min <= 0) return 'abgelaufen';
  return min < 60 ? `noch ${min} min` : `noch ${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
}

/** Stand, den die Gast-Seite vom Server bekommt */
export type GuestState =
  | { state: 'offen'; title: string; kind: string; no: number; nickname: string; count: number; board?: BoardView; quiz?: QuizView; qa?: QaView; pulse?: PulseView }
  | { state: 'beendet' | 'abgelaufen' | 'entfernt' | 'unbekannt' };
export const GUEST_END_TEXT: Record<'beendet' | 'abgelaufen' | 'entfernt' | 'unbekannt', string> = {
  beendet: 'Die Sitzung wurde beendet. Danke fürs Mitmachen.',
  abgelaufen: 'Die Zeit für diese Sitzung ist abgelaufen.',
  entfernt: 'Du wurdest aus der Sitzung entfernt.',
  unbekannt: 'Du bist nicht mehr angemeldet. Scanne den QR-Code erneut.',
};

/** Bremse gegen Code-Raten: nur Fehlversuche zählen, damit ein Team hinter einer WLAN-Adresse beitreten kann */
export interface FailureGate { blocked(key: string, now?: number): boolean; fail(key: string, now?: number): void }
export function createFailureGate(max = 10, windowMs = 10 * 60_000, pauseMs = 5 * 60_000): FailureGate {
  const fails = new Map<string, number[]>();
  const until = new Map<string, number>();
  return {
    blocked: (key, now = Date.now()) => (until.get(key) ?? 0) > now,
    fail(key, now = Date.now()) {
      const list = (fails.get(key) ?? []).filter((t) => now - t < windowMs);
      list.push(now);
      if (list.length >= max) { until.set(key, now + pauseMs); fails.delete(key); } else fails.set(key, list);
      if (fails.size > 5000) fails.clear();
      if (until.size > 5000) until.clear();
    },
  };
}
