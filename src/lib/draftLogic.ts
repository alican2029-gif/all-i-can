// Lokaler Entwurf einer Eingabemaske (Stufe A „Hallen-WLAN“): Ein Seiten-Reload, ein Verbindungsabbruch oder ein
// versehentliches Schließen darf eine halb ausgefüllte Fehlermeldung nicht vernichten. Reine Logik ohne Browser-Importe:
// der Speicher (localStorage) wird übergeben und lässt sich im Test ersetzen.
//   · Textfelder werden immer gesichert (klein).
//   · Fotos (data-URLs) nur, solange sie in ein festes Zeichenbudget passen; was nicht passt, wird gezählt und gemeldet.
//   · Der Entwurf trägt die ID des späteren Datensatzes: Wiederholtes Senden schreibt dieselbe ID (kein Doppeleintrag).
//   · Nach erfolgreichem Speichern wird der Entwurf gelöscht (clearDraft).

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const DRAFT_VERSION = 1;
/** Ein Entwurf, der älter ist, wird verworfen (geteilte Tablets: keine Fotos „für immer“ liegen lassen) */
export const DRAFT_MAX_AGE_MS = 3 * 24 * 3600 * 1000;
/** So viele Zeichen Bilddaten werden höchstens mitgespeichert (localStorage fasst je Herkunft meist rund 5 Mio. Zeichen) */
export const DRAFT_PHOTO_BUDGET = 1_800_000;

export const draftKey = (form: string, org: string | null, user: string | null): string => `allican.draft.${form}.v${DRAFT_VERSION}:${org ?? 'lokal'}:${user ?? 'anonym'}`;

/**
 * Schlüssel für den Entwurf dieser Person in dieser Firma. In der Cloud nur mit Firma UND Benutzerkennung (Konto-ID, nicht Anzeigename):
 * fehlt eine davon (Anmeldung läuft noch), gibt es keinen Entwurf – so landet nie etwas unter einem gemeinsamen Schlüssel.
 * Im Prototyp-Modus (ohne Server) gilt „lokal“ plus Anzeigename.
 */
export const draftKeyFor = (form: string, cloud: boolean, org: string | null, user: string | null): string | null =>
  cloud ? (org && user ? draftKey(form, org, user) : null) : (user ? draftKey(form, 'lokal', user) : null);

interface Stored<F> { v: number; savedAt: number; id: string; fields: F; photos: string[]; photosDropped: number }

export interface SaveResult {
  /** false = nicht einmal der Text ließ sich sichern (Speicher voll oder gesperrt) */
  ok: boolean;
  /** Entwurf war leer und wurde nicht gespeichert (bzw. ein alter wurde entfernt) */
  empty: boolean;
  photosKept: number;
  /** Fotos im Formular, die NICHT lokal gesichert werden konnten (Budget oder Speicherlimit) */
  photosDropped: number;
}

/** Welche Fotos passen ins Budget? Reihenfolge bleibt, das erste zu große Foto beendet die Auswahl nicht – kleinere dahinter dürfen noch rein. */
export function pickPhotos(photos: readonly string[], budget = DRAFT_PHOTO_BUDGET): string[] {
  const out: string[] = [];
  let used = 0;
  for (const p of photos) {
    if (used + p.length > budget) continue;
    used += p.length;
    out.push(p);
  }
  return out;
}

const isEmptyFields = (fields: unknown, empty: unknown): boolean => JSON.stringify(fields) === JSON.stringify(empty);

/**
 * Entwurf sichern. `draft` enthält die Fotos im Feld `photos`; `empty` ist der Ausgangszustand (ein unveränderter Entwurf
 * wird nicht gespeichert). Läuft der Speicher über, werden die Fotos nacheinander aufgegeben – der Text bleibt, wenn irgend möglich.
 */
export function saveDraft<D extends { photos: string[] }>(st: KeyValueStorage, key: string, id: string, draft: D, empty: D, now = Date.now()): SaveResult {
  const { photos, ...fields } = draft;
  const { photos: _p, ...emptyFields } = empty;
  void _p;
  if (isEmptyFields(fields, emptyFields) && photos.length === 0) {
    try { st.removeItem(key); } catch { /* Speicher gesperrt – nichts zu tun */ }
    return { ok: true, empty: true, photosKept: 0, photosDropped: 0 };
  }
  let keep = pickPhotos(photos);
  for (;;) {
    const payload: Stored<unknown> = { v: DRAFT_VERSION, savedAt: now, id, fields, photos: keep, photosDropped: photos.length - keep.length };
    try {
      st.setItem(key, JSON.stringify(payload));
      return { ok: true, empty: false, photosKept: keep.length, photosDropped: photos.length - keep.length };
    } catch {
      if (!keep.length) return { ok: false, empty: false, photosKept: 0, photosDropped: photos.length };
      keep = keep.slice(0, -1);   // Speicher voll: das letzte Foto aufgeben und erneut versuchen
    }
  }
}

export interface LoadedDraft<D> { draft: D; id: string; savedAt: number; photosDropped: number }

/** Entwurf lesen. Defekte, fremde oder abgelaufene Einträge werden entfernt. Unbekannte/fehlende Felder fallen auf `empty` zurück; `extra` nennt optionale Felder, die im Ausgangszustand fehlen. */
export function loadDraft<D extends { photos: string[] }>(st: KeyValueStorage, key: string, empty: D, now = Date.now(), extra: readonly string[] = []): LoadedDraft<D> | null {
  let raw: string | null = null;
  try { raw = st.getItem(key); } catch { return null; }
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as Partial<Stored<Record<string, unknown>>>;
    if (s.v !== DRAFT_VERSION || typeof s.id !== 'string' || !s.id || typeof s.savedAt !== 'number' || !s.fields || typeof s.fields !== 'object') throw new Error('format');
    if (now - s.savedAt > DRAFT_MAX_AGE_MS) throw new Error('abgelaufen');
    const photos = Array.isArray(s.photos) ? s.photos.filter((x): x is string => typeof x === 'string') : [];
    // Nur bekannte Felder mit passendem Typ übernehmen (ein Entwurf aus einer älteren Version darf nichts Fremdes einschleusen)
    const fields: Record<string, unknown> = {};
    for (const k of Object.keys(empty)) {
      if (k === 'photos') continue;
      const e = (empty as Record<string, unknown>)[k];
      const x = s.fields[k];
      if (x === undefined) continue;
      if (typeof x === typeof e || (e === null && (typeof x === 'boolean' || x === null))) fields[k] = x;
      else if (typeof e === 'boolean' && x === null) fields[k] = x;
    }
    // Optionale Felder, die im Ausgangszustand fehlen (z. B. Verweise): nur Text oder Objekt
    for (const k of extra) { const x = s.fields[k]; if (typeof x === 'string' || (x && typeof x === 'object' && !Array.isArray(x))) fields[k] = x; }
    return { draft: { ...empty, ...fields, photos } as D, id: s.id, savedAt: s.savedAt, photosDropped: typeof s.photosDropped === 'number' ? s.photosDropped : 0 };
  } catch {
    try { st.removeItem(key); } catch { /* ignorieren */ }
    return null;
  }
}

export function clearDraft(st: KeyValueStorage, key: string): void {
  try { st.removeItem(key); } catch { /* ignorieren */ }
}

/** Hinweistext nach dem Wiederherstellen bzw. beim Sichern (nie leer, wenn Fotos fehlen) */
export function draftNotice(photosDropped: number): string | null {
  if (photosDropped <= 0) return null;
  return photosDropped === 1
    ? '1 Foto passt nicht in den Speicher dieses Geräts und ist nur bis zum Neuladen der Seite da – bitte jetzt speichern oder das Foto danach neu aufnehmen.'
    : `${photosDropped} Fotos passen nicht in den Speicher dieses Geräts und sind nur bis zum Neuladen der Seite da – bitte jetzt speichern oder die Fotos danach neu aufnehmen.`;
}

export type SubmitStep = 'finish' | 'resend' | 'create';
/**
 * Was passiert beim Klick auf „Speichern / Erneut senden“ einer neuen Meldung?
 *   · wartet die Meldung im Ausgang → denselben Vorgang erneut senden (kein zweiter Datensatz),
 *   · ist sie schon gespeichert (z. B. Antwort ging verloren, Seite neu geladen) → fertig, nichts mehr schreiben,
 *   · sonst neu anlegen – mit derselben ID wie beim ersten Versuch (der Server erkennt sie wieder).
 */
export function nextSubmitStep(s: { savedInStore: boolean; held: boolean }): SubmitStep {
  if (s.held) return 'resend';
  return s.savedInStore ? 'finish' : 'create';
}
