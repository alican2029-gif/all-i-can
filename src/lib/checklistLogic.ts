// Reine Logik des Checklisten-Editors (AP B1). Die Prüfregeln entsprechen checklist_items_error / checklist_release in der Datenbank.
import type { Checklist, ChecklistItem, ChecklistKind, ChecklistVersion, LpaLayer } from '../types';

export const CL_MAX = { items: 100, title: 120, description: 1000, text: 300, hint: 500, unit: 20, note: 500, minutes: 240 } as const;
export const CL_KIND_LABEL: Record<ChecklistKind, string> = { lpa: 'LPA (Layered Process Audit)', allgemein: 'Allgemeine Checkliste' };
export const CL_TYPE_LABEL = { ok_nok: 'i. O. / n. i. O.', zahl: 'Messwert / Zahl', text: 'Freitext' } as const;
export const LAYERS: LpaLayer[] = [1, 2, 3, 4];
export const LAYER_LABEL: Record<LpaLayer, string> = { 1: 'Layer 1 · Schicht / Team', 2: 'Layer 2 · Meister / Abteilung', 3: 'Layer 3 · Werksleitung', 4: 'Layer 4 · Geschäftsführung' };

export const newItem = (id: string, kind: ChecklistKind): ChecklistItem => ({
  id, text: '', hint: '', type: 'ok_nok', unit: '', min: null, max: null, layers: kind === 'lpa' ? [1] : [], picto: '', critical: false, photoOnNok: false,
});

/** Leerzeichen entfernen, Felder passend zum Typ, Layer sortiert */
export function cleanItems(items: ChecklistItem[]): ChecklistItem[] {
  return items.map((i) => ({
    ...i, text: i.text.trim(), hint: i.hint.trim(),
    unit: i.type === 'zahl' ? i.unit.trim() : '', min: i.type === 'zahl' ? i.min : null, max: i.type === 'zahl' ? i.max : null,
    layers: LAYERS.filter((l) => i.layers.includes(l)),
  }));
}

/** Erster Fehler eines Entwurfs oder null (leere Liste ist als Entwurf erlaubt) */
export function itemsError(items: ChecklistItem[], kind: ChecklistKind): string | null {
  if (items.length > CL_MAX.items) return `Höchstens ${CL_MAX.items} Prüfpunkte.`;
  const ids = new Set<string>(); const texts = new Set<string>();
  for (const [n, i] of items.entries()) {
    const p = `Punkt ${n + 1}`;
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(i.id) || ids.has(i.id)) return `${p}: Kennung fehlt oder ist doppelt.`;
    ids.add(i.id);
    const t = i.text.trim();
    if (t.length < 3 || t.length > CL_MAX.text) return `${p}: Frage mit 3 bis ${CL_MAX.text} Zeichen.`;
    if (texts.has(t.toLowerCase())) return `${p}: Frage doppelt.`;
    texts.add(t.toLowerCase());
    if (i.hint.length > CL_MAX.hint) return `${p}: Hinweis höchstens ${CL_MAX.hint} Zeichen.`;
    if (i.unit.length > CL_MAX.unit) return `${p}: Einheit höchstens ${CL_MAX.unit} Zeichen.`;
    if (i.type !== 'zahl' && (i.min !== null || i.max !== null || i.unit)) return `${p}: Grenzen und Einheit nur bei Messwerten.`;
    if (i.min !== null && i.max !== null && i.min > i.max) return `${p}: Untergrenze liegt über der Obergrenze.`;
    if (i.layers.some((l) => !LAYERS.includes(l)) || new Set(i.layers).size !== i.layers.length) return `${p}: Layer 1 bis 4, ohne Doppelte.`;
    if (kind === 'lpa' && !i.layers.length) return `${p}: mindestens ein Layer.`;
  }
  return null;
}

export function headError(c: Pick<Checklist, 'title' | 'description' | 'estMinutes'>): string | null {
  const t = c.title.trim();
  if (t.length < 3 || t.length > CL_MAX.title) return `Titel mit 3 bis ${CL_MAX.title} Zeichen.`;
  if (c.description.length > CL_MAX.description) return `Beschreibung höchstens ${CL_MAX.description} Zeichen.`;
  if (c.estMinutes !== null && (!Number.isInteger(c.estMinutes) || c.estMinutes < 1 || c.estMinutes > CL_MAX.minutes)) return `Dauer: 1 bis ${CL_MAX.minutes} Minuten.`;
  return null;
}

/** Inhalt, der in eine Version übernommen wird (Reihenfolge fest) */
export const versionContent = (c: Pick<Checklist, 'title' | 'kind' | 'description' | 'estMinutes'>, items: ChecklistItem[]) => JSON.stringify([
  c.title, c.kind, c.description, c.estMinutes,
  items.map((i) => [i.id, i.text, i.hint, i.type, i.unit, i.min, i.max, i.layers, i.picto, i.critical, i.photoOnNok]),
]);

export const currentVersionOf = (c: Checklist, versions: ChecklistVersion[]) => versions.find((v) => v.id === c.currentVersionId);

/** Weicht der Entwurf von der freigegebenen Version ab? */
export function hasChanges(c: Checklist, versions: ChecklistVersion[]): boolean {
  const v = currentVersionOf(c, versions);
  return !v || versionContent(c, c.draft) !== versionContent(v, v.items);
}

/** Was fehlt bis zur Freigabe? */
export function releaseBlockers(c: Checklist, versions: ChecklistVersion[], note: string): string[] {
  const out: string[] = [];
  if (!c.active) out.push('Die Checkliste ist deaktiviert.');
  if (!c.draft.length) out.push('Mindestens ein Prüfpunkt fehlt.');
  const e = headError(c) ?? itemsError(c.draft, c.kind); if (e) out.push(e);
  if (c.draft.length && !hasChanges(c, versions)) out.push('Keine Änderung seit der letzten Freigabe.');
  if (c.currentVersion > 0 && note.trim().length < 3) out.push('Kurz angeben, was sich geändert hat.');
  if (note.length > CL_MAX.note) out.push(`Änderungshinweis höchstens ${CL_MAX.note} Zeichen.`);
  return out;
}

export type ChecklistState = 'deaktiviert' | 'entwurf' | 'geaendert' | 'freigegeben';
export const stateOf = (c: Checklist, versions: ChecklistVersion[]): ChecklistState =>
  !c.active ? 'deaktiviert' : !c.currentVersionId ? 'entwurf' : hasChanges(c, versions) ? 'geaendert' : 'freigegeben';
export const CL_STATE_LABEL: Record<ChecklistState, string> = { deaktiviert: 'Deaktiviert', entwurf: 'Entwurf', geaendert: 'Änderungen offen', freigegeben: 'Freigegeben' };

/** Fragen, die für einen Layer gelten (Grundlage für LPA) */
export const itemsForLayer = (items: ChecklistItem[], layer: LpaLayer) => items.filter((i) => i.layers.includes(layer));
