// Unterschrift am Tablet (B4) – reine Logik ohne Store, auch unter `node --test`. Die Regeln prüft zusätzlich die Datenbank.
import type { TrainingSession } from '../types.ts';

export type SignMethod = 'pin' | 'bezeugt';
export const METHOD_LABEL: Record<SignMethod, string> = { pin: 'mit eigener PIN bestätigt', bezeugt: 'von der Schulungsleitung bezeugt' };
/** Zeile der Unterschriftsliste */
export interface SignRow { employeeId: string; name: string; hasPin: boolean; signedAt: string | null; method: SignMethod | null }
export interface Signature { employeeId: string; name: string; method: SignMethod; image: string; signedAt: string; witness: string; hash: string; intact: boolean }

/** Unterschreiben ab dem Schulungstag, nicht bei abgesagten Terminen */
export const canSignSession = (x: Pick<TrainingSession, 'date' | 'status'>, today: string) => x.status !== 'abgesagt' && x.date <= today;
export const pinOk = (pin: string) => /^\d{4,8}$/.test(pin);
/** Ein Punkt oder ein kurzer Strich ist keine Unterschrift (Mindestlänge in Pixeln der Zeichenfläche) */
export const MIN_INK = 120;
export const inkLength = (strokes: { x: number; y: number }[][]) =>
  strokes.reduce((sum, s) => sum + s.reduce((n, p, i) => (i ? n + Math.hypot(p.x - s[i - 1].x, p.y - s[i - 1].y) : 0), 0), 0);
export const signProgress = (rows: SignRow[]) => ({ done: rows.filter((r) => r.signedAt).length, total: rows.length });
