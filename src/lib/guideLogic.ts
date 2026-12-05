// Bildanleitung („IKEA-Anleitung“, AP 5c) – reine Logik ohne Store, auch unter `node --test`.
// Regeln wie in der Datenbank (dok_guide_error in supabase/migrations/*_bildanleitung.sql): höchstens 40 Schritte, Titel 3–60 Zeichen,
// Hinweis höchstens 160 Zeichen, höchstens 3 Piktogramme je Schritt, Fotos nur mit SHA-256, Markierungen 0..1.
// Freigabe-Sperren (guideBlockers) und Qualitäts-Hinweise gegen Textwüsten (guideHints) sind getrennt.
import type { Bildanleitung, GuideLevel, GuidePicto, GuideStep, PkPsa } from '../types.ts';

export const GUIDE_MAX = { steps: 40, title: 60, hint: 160, pictos: 3, tools: 10, tool: 60 } as const;
export const PSA_KEYS: PkPsa[] = ['handschuhe', 'brille', 'gehoer', 'schuhe', 'helm', 'kleidung'];
export type PictoGroup = 'psa' | 'warn' | 'verbot' | 'tun' | 'ok' | 'nok';
export const GUIDE_PICTOS: Record<GuidePicto, { label: string; group: PictoGroup }> = {
  handschuhe: { label: 'Schutzhandschuhe', group: 'psa' }, brille: { label: 'Schutzbrille', group: 'psa' }, gehoer: { label: 'Gehörschutz', group: 'psa' },
  schuhe: { label: 'Sicherheitsschuhe', group: 'psa' }, helm: { label: 'Schutzhelm', group: 'psa' }, kleidung: { label: 'Schutzkleidung', group: 'psa' },
  achtung: { label: 'Achtung', group: 'warn' }, strom: { label: 'Elektrische Spannung', group: 'warn' }, heiss: { label: 'Heiße Oberfläche', group: 'warn' }, quetsch: { label: 'Quetschgefahr', group: 'warn' },
  verboten: { label: 'Verboten', group: 'verbot' },
  drehmoment: { label: 'Drehmoment', group: 'tun' }, werkzeug: { label: 'Werkzeug', group: 'tun' }, messen: { label: 'Messen', group: 'tun' }, sicht: { label: 'Sichtprüfung', group: 'tun' },
  zeit: { label: 'Wartezeit', group: 'tun' }, reinigen: { label: 'Reinigen', group: 'tun' }, oel: { label: 'Schmieren / Öl', group: 'tun' },
  ok: { label: 'So ist es richtig', group: 'ok' }, nok: { label: 'So ist es falsch', group: 'nok' },
};
export const PICTO_KEYS = Object.keys(GUIDE_PICTOS) as GuidePicto[];
export const LEVEL_LABEL: Record<GuideLevel, string> = { info: 'Info', achtung: 'Achtung', gefahr: 'Gefahr' };

export const emptyGuide = (machine = '', workplaceId: string | null = null): Bildanleitung => ({ workplaceId, machine, article: '', psa: [], tools: [], minutes: null, steps: [] });
export const newGuideStep = (id: string, title = ''): GuideStep => ({ id, title, hint: '', level: 'info', pictos: [], photo: null, photoW: 0, photoH: 0, marks: [], confirm: false });
/** Kopie für eine neue Revision: Schritt-IDs bleiben (damit „Was ist neu?“ Schritte wiedererkennt), Fotos werden geteilt */
export const cloneGuide = (g: Bildanleitung): Bildanleitung => JSON.parse(JSON.stringify(g)) as Bildanleitung;

const len = (x: string) => x.trim().length;
/** Formale Prüfung – gleiche Regeln wie dok_guide_error in der Datenbank; null = in Ordnung */
export function guideError(g: Bildanleitung): string | null {
  if (!Array.isArray(g.steps)) return 'Schritte fehlen';
  if (g.steps.length > GUIDE_MAX.steps) return `Höchstens ${GUIDE_MAX.steps} Schritte`;
  if (g.tools.length > GUIDE_MAX.tools || g.tools.some((t) => len(t) > GUIDE_MAX.tool)) return `Höchstens ${GUIDE_MAX.tools} Werkzeuge mit je ${GUIDE_MAX.tool} Zeichen`;
  if (g.psa.some((p) => !PSA_KEYS.includes(p))) return 'Unbekannte Schutzausrüstung';
  if (g.minutes !== null && !(Number.isInteger(g.minutes) && g.minutes >= 1 && g.minutes <= 600)) return 'Dauer 1–600 Minuten';
  const ids = new Set<string>();
  for (const [i, s] of g.steps.entries()) {
    const n = `Schritt ${i + 1}`;
    if (!s.id || ids.has(s.id)) return `${n}: ID fehlt oder doppelt`;
    ids.add(s.id);
    if (len(s.title) > GUIDE_MAX.title) return `${n}: Titel höchstens ${GUIDE_MAX.title} Zeichen`;
    if (len(s.hint) > GUIDE_MAX.hint) return `${n}: Hinweis höchstens ${GUIDE_MAX.hint} Zeichen`;
    if (!['info', 'achtung', 'gefahr'].includes(s.level)) return `${n}: Stufe unbekannt`;
    if (s.pictos.length > GUIDE_MAX.pictos || s.pictos.some((p) => !(p in GUIDE_PICTOS)) || new Set(s.pictos).size !== s.pictos.length) return `${n}: höchstens ${GUIDE_MAX.pictos} verschiedene Piktogramme`;
    if (s.photo && !/^[0-9a-f]{64}$/.test(s.photo.sha256)) return `${n}: Foto ohne Prüfsumme`;
    if (s.marks.some((m) => [m.x1, m.y1, m.x2, m.y2].some((v) => !(v >= 0 && v <= 1)))) return `${n}: Markierung außerhalb des Bilds`;
    if (s.marks.length && !s.photo) return `${n}: Markierungen ohne Foto`;
  }
  return null;
}
/** Was vor der Freigabe fehlt */
export function guideBlockers(g: Bildanleitung | null | undefined): string[] {
  if (!g) return ['Die Bildanleitung fehlt'];
  const b: string[] = [];
  const e = guideError(g);
  if (e) b.push(e);
  if (!g.steps.length) b.push('Die Anleitung hat noch keinen Schritt');
  const noTitle = g.steps.filter((s) => len(s.title) < 3).length;
  if (noTitle) b.push(`${noTitle} Schritt${noTitle > 1 ? 'e' : ''} ohne Titel (mindestens 3 Zeichen)`);
  const danger = g.steps.filter((s) => s.level === 'gefahr' && len(s.hint) < 5).length;
  if (danger) b.push(`${danger} Gefahr-Schritt${danger > 1 ? 'e' : ''} ohne Hinweis, worin die Gefahr besteht`);
  return b;
}
export interface GuideHint { step: number | null; text: string }
/** Hinweise für gute Bildanleitungen (keine Sperre): Bild statt Text, kurze Titel, Schutzausrüstung, Prüfschritt am Ende */
export function guideHints(g: Bildanleitung | null | undefined): GuideHint[] {
  if (!g) return [];
  const h: GuideHint[] = [];
  g.steps.forEach((s, i) => {
    if (!s.photo) h.push({ step: i + 1, text: 'Kein Foto – ein Bild sagt am Arbeitsplatz mehr als ein Satz.' });
    if (len(s.title) > 40) h.push({ step: i + 1, text: `Titel mit ${len(s.title)} Zeichen – kürzer ist besser (bis 40), Details ins Bild oder den Hinweis.` });
    if (s.title.trim().split(/\s+/).length > 7) h.push({ step: i + 1, text: 'Mehr als 7 Wörter im Titel – ein Schritt = eine Handlung.' });
    if (s.photo && !s.marks.length) h.push({ step: i + 1, text: 'Foto ohne Pfeil oder Markierung – zeigen, wo genau.' });
    if (/\b(und dann|anschließend|danach)\b/i.test(s.title)) h.push({ step: i + 1, text: 'Mehrere Handlungen in einem Schritt – besser aufteilen.' });
  });
  if (g.steps.length > 15) h.push({ step: null, text: `${g.steps.length} Schritte – lässt sich die Anleitung in zwei Teile trennen?` });
  if (g.steps.some((s) => s.level === 'gefahr') && !g.psa.length) h.push({ step: null, text: 'Gefahr-Schritte, aber keine Schutzausrüstung angegeben.' });
  if (g.steps.length >= 3 && !g.steps.some((s) => s.pictos.includes('sicht') || s.pictos.includes('messen') || s.pictos.includes('ok'))) h.push({ step: null, text: 'Kein Prüfschritt (Sichtprüfung, Messen, „So ist es richtig“) – woran erkennt der Werker, dass es passt?' });
  if (!g.machine.trim()) h.push({ step: null, text: 'Kein Arbeitsplatz gewählt – dann erscheint die Anleitung nicht in der Werker-Ansicht der Maschine.' });
  return h;
}
/** Schritte verschieben (für Pfeil-Knöpfe im Editor) */
export function moveStep(steps: GuideStep[], id: string, dir: -1 | 1): GuideStep[] {
  const i = steps.findIndex((s) => s.id === id), j = i + dir;
  if (i < 0 || j < 0 || j >= steps.length) return steps;
  const out = steps.slice();
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}
/** Teil des Siegels (revBody/revHash): feste Reihenfolge, unabhängig davon, wie die Datenbank Schlüssel sortiert.
 *  Der Server baut denselben Teil in dok_guide_part und vergleicht ihn bei der Freigabe mit dem eingereichten Stand. */
export const guideHashPart = (g: Bildanleitung) => ({
  workplaceId: g.workplaceId, machine: g.machine, article: g.article, psa: g.psa, tools: g.tools, minutes: g.minutes,
  steps: g.steps.map((s) => [s.id, s.title, s.hint, s.level, s.pictos, s.photo ? s.photo.sha256 : null, s.marks.map((m) => [m.typ, m.farbe, m.x1, m.y1, m.x2, m.y2]), s.confirm]),
});
