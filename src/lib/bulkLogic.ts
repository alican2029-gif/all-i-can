// Massenbearbeitung (Phase E, E4): reine Regeln ohne Store, React oder Server-Importe.
// Quelle der Wahrheit ist die Datenbank (Migration 20261216090000_massenbearbeitung.sql: bulk_catalog(), bulk_check, bulk_apply);
// bulkLogic.test.ts liest die Migration und gleicht Bereiche, Module, Grenze und Texte ab.
// Keine Laufzeit-Importe (nur Typen), damit node --test die Datei ohne Bundler lädt.
import type { AuditEntry } from '../types';
import type { AuditTrailRow } from './masterDataDb';

export type BulkArea = 'artikel' | 'varianten' | 'lieferanten' | 'arbeitsplaetze' | 'anlagen' | 'pruefmittel' | 'qualifikationen' | 'auswahllisten';
export type BulkAction = 'deactivate' | 'activate';
export type BulkVerdict = 'ok' | 'warn' | 'blocked' | 'unchanged';
/** Umhängen (E4-5): Felder, die gemeinsam auf ein neues Ziel gesetzt werden */
export type BulkMoveField = 'owner' | 'workplace' | 'group';

export interface BulkAreaDef { area: BulkArea; label: string; module: string; canActivate: boolean; needsReason: boolean }

/** Höchstzahl Datensätze je Lauf (wie bulk_check) */
export const BULK_MAX = 200;
export const BULK_REASON_MIN = 10;
export const BULK_REASON_MAX = 300;
/** Höchstzahl Zeilen in der Auswahlliste (wie bulk_list) */
export const BULK_LIST_MAX = 300;

/** Gleiche Reihenfolge wie bulk_catalog() in der Datenbank */
export const BULK_AREAS: readonly BulkAreaDef[] = [
  { area: 'artikel', label: 'Artikel', module: 'artikel', canActivate: true, needsReason: false },
  { area: 'varianten', label: 'Artikelvarianten', module: 'artikel', canActivate: true, needsReason: false },
  { area: 'lieferanten', label: 'Lieferanten', module: 'lieferanten', canActivate: true, needsReason: false },
  { area: 'arbeitsplaetze', label: 'Arbeitsplätze', module: 'karten', canActivate: true, needsReason: false },
  { area: 'anlagen', label: 'Anlagen', module: 'anlagen', canActivate: false, needsReason: true },
  { area: 'pruefmittel', label: 'Prüfmittel', module: 'pruefmittel', canActivate: false, needsReason: true },
  { area: 'qualifikationen', label: 'Qualifikationen', module: 'schulungen', canActivate: true, needsReason: false },
  { area: 'auswahllisten', label: 'Auswahllisten-Einträge', module: 'auswahllisten', canActivate: true, needsReason: false },
];
export const bulkAreaDef = (area: string) => BULK_AREAS.find((a) => a.area === area);

export interface BulkItem {
  id: string; label: string; detail: string; active: boolean; verdict: BulkVerdict; reason: string; refs: Record<string, number>;
  /** nur beim Umhängen: bisheriger Wert (Anzeigename) */
  old?: string;
}
export interface BulkPreview {
  area: BulkArea; action: BulkAction | 'move'; /** nur beim Umhängen */ field?: BulkMoveField; target?: string; targetLabel?: string; check: string; total: number; ok: number; warn: number; blocked: number; unchanged: number; items: BulkItem[];
}
export interface BulkListRow { id: string; label: string; detail: string; active: boolean }
export interface BulkList { rows: BulkListRow[]; total: number; limit: number }
export interface BulkOverviewArea { area: BulkArea; label: string; module: string; on: boolean; canActivate: boolean; needsReason: boolean; moves?: { field: BulkMoveField; label: string }[] }
export interface BulkOverview { max: number; areas: BulkOverviewArea[] }
export interface BulkResult { run: string; changed: number; unchanged: number }

export interface BulkMoveDef { field: BulkMoveField; area: BulkArea; label: string; module: string }
/** Gleiche Reihenfolge wie bulk_move_catalog() in der Datenbank */
export const BULK_MOVES: readonly BulkMoveDef[] = [
  { field: 'owner', area: 'anlagen', label: 'Verantwortlicher', module: 'anlagen' },
  { field: 'workplace', area: 'anlagen', label: 'Arbeitsplatz', module: 'anlagen' },
  { field: 'group', area: 'artikel', label: 'Artikelgruppe', module: 'artikel' },
];
export const movesOf = (area: BulkArea): BulkMoveDef[] => BULK_MOVES.filter((m) => m.area === area);
export const moveDef = (field: string) => BULK_MOVES.find((m) => m.field === field);

/** Auswahl „Aktion“ in der Oberfläche: deactivate, activate oder move:<feld> */
export type BulkMode = BulkAction | `move:${BulkMoveField}`;
export const parseMode = (m: string): { kind: 'status'; action: BulkAction } | { kind: 'move'; field: BulkMoveField } =>
  m.startsWith('move:') ? { kind: 'move', field: m.slice(5) as BulkMoveField } : { kind: 'status', action: m === 'activate' ? 'activate' : 'deactivate' };
export const modeLabel = (area: BulkArea, m: string): string => {
  const p = parseMode(m);
  return p.kind === 'move' ? `${moveDef(p.field)?.label ?? p.field} ändern` : actionButton(area, p.action);
};
/** Aktionen eines Bereichs in der Auswahl: Status plus Umhängen-Felder */
export const modesOf = (area: BulkArea): BulkMode[] => [...actionsOf(area), ...movesOf(area).map((m) => `move:${m.field}` as BulkMode)];

export const ACTION_LABEL: Record<BulkAction, string> = { deactivate: 'Deaktivieren', activate: 'Aktivieren' };
export const VERDICT_LABEL: Record<BulkVerdict, string> = { ok: 'ok', warn: 'Warnung', blocked: 'Blockiert', unchanged: 'Unverändert' };
/** Anlagen und Prüfmittel scheiden aus (unumkehrbar) – die Oberfläche nennt das so */
export const actionVerb = (area: BulkArea, action: BulkAction): string =>
  action === 'activate' ? 'aktiviert' : (area === 'anlagen' || area === 'pruefmittel') ? 'ausgeschieden' : 'deaktiviert';
export const actionButton = (area: BulkArea, action: BulkAction): string =>
  action === 'activate' ? 'Aktivieren' : (area === 'anlagen' || area === 'pruefmittel') ? 'Ausscheiden' : 'Deaktivieren';

/** Aktionen, die ein Bereich anbietet (Anlagen/Prüfmittel: nur Ausscheiden) */
export const actionsOf = (area: BulkArea): BulkAction[] => bulkAreaDef(area)?.canActivate ? ['deactivate', 'activate'] : ['deactivate'];

/** Bereiche, deren Modul für die Firma eingeschaltet ist; `on` ist `featureOn(flags, key)` aus featureLogic.ts */
export const visibleAreas = (on: (module: string) => boolean): BulkAreaDef[] => BULK_AREAS.filter((a) => on(a.module));

/** Auswahl umschalten – nie über die Grenze; liefert die neue Auswahl und, falls die Grenze greift, einen Hinweis */
export function toggleSelection(sel: readonly string[], id: string, max = BULK_MAX): { sel: string[]; notice: string | null } {
  if (sel.includes(id)) return { sel: sel.filter((x) => x !== id), notice: null };
  if (sel.length >= max) return { sel: [...sel], notice: `Höchstens ${max} Datensätze je Lauf.` };
  return { sel: [...sel, id], notice: null };
}
/** Alle Treffer der Liste auswählen, begrenzt – bereits Gewählte bleiben */
export function selectAll(sel: readonly string[], ids: readonly string[], max = BULK_MAX): { sel: string[]; notice: string | null } {
  const out = [...sel];
  let cut = false;
  for (const id of ids) {
    if (out.includes(id)) continue;
    if (out.length >= max) { cut = true; break; }
    out.push(id);
  }
  return { sel: out, notice: cut ? `Nur die ersten ${max} Datensätze gewählt (Höchstgrenze je Lauf).` : null };
}

/** Grund-Prüfung wie bulk_check; null = in Ordnung */
export function reasonError(area: BulkArea, reason: string): string | null {
  const r = reason.trim();
  if (bulkAreaDef(area)?.needsReason && r.length < BULK_REASON_MIN) return `Bitte einen Grund angeben (mindestens ${BULK_REASON_MIN} Zeichen).`;
  if (reason.length > BULK_REASON_MAX) return `Grund zu lang (höchstens ${BULK_REASON_MAX} Zeichen).`;
  return null;
}

/** Aus der Vorschau: Datensätze abwählen, die blockiert sind (der Lauf geht nur ohne Blockierte) */
export const withoutBlocked = (sel: readonly string[], p: BulkPreview): string[] => {
  const bad = new Set(p.items.filter((i) => i.verdict === 'blocked').map((i) => i.id));
  return sel.filter((id) => !bad.has(id));
};
/** Ausführen erlaubt? Nichts blockiert, mindestens ein Datensatz wird geändert, Warnungen bestätigt, Grund vorhanden */
export function canRun(p: BulkPreview | null, ack: boolean, reason: string): { ok: boolean; why: string } {
  if (!p) return { ok: false, why: 'Bitte zuerst die Vorschau erstellen.' };
  const re = p.action === 'move' ? null : reasonError(p.area, reason);   // Umhängen braucht keinen Grund
  if (re) return { ok: false, why: re };
  if (p.blocked > 0) return { ok: false, why: `${p.blocked} blockiert – bitte abwählen und die Vorschau neu erstellen.` };
  if (p.ok + p.warn === 0) return { ok: false, why: 'Nichts zu ändern.' };
  if (p.warn > 0 && !ack) return { ok: false, why: 'Bitte die Warnungen bestätigen.' };
  return { ok: true, why: '' };
}
/** Verweise einer Warnung als Text: „2 offene Prüfaufträge, 1 laufendes Audit“ (Bezeichnungen wie aus bulk_refs) */
export const refsText = (refs: Record<string, number>): string => Object.entries(refs).map(([k, n]) => `${n} ${k}`).join(', ');

/** Zusammenfassung der Vorschau in einer Zeile */
export function previewLine(p: BulkPreview): string {
  if (p.action === 'move') {
    const mv = [`${p.ok} werden umgehängt auf „${p.targetLabel ?? p.target ?? ''}“`];
    if (p.unchanged) mv.push(`${p.unchanged} stehen schon so`);
    if (p.blocked) mv.push(`${p.blocked} blockiert`);
    return `${p.total} gewählt: ${mv.join(', ')}`;
  }
  const parts = [`${p.ok + p.warn} werden geändert`];
  if (p.warn) parts.push(`davon ${p.warn} mit Warnung`);
  if (p.unchanged) parts.push(`${p.unchanged} unverändert`);
  if (p.blocked) parts.push(`${p.blocked} blockiert`);
  return `${p.total} gewählt: ${parts.join(', ')}`;
}

// ---------- Audit: Sammel-Einträge in den Historien der Bereiche ----------
/** Entitätstyp des Einzel-Audits je Bereich (nur dort, wo die App Einzel-Historien kennt) */
export const BULK_ENTITY: Partial<Record<BulkArea, AuditEntry['entityType']>> = { anlagen: 'asset', pruefmittel: 'asset', lieferanten: 'lieferant', qualifikationen: 'schulung' };

interface BulkChanges { area?: string; action?: string; field?: string; targetLabel?: string; count?: number; reason?: string; items?: { id?: string; label?: string; old?: string; new?: string }[] }

/**
 * Sammel-Einträge (audit_trail_v, entity_type 'massenbearbeitung') für die genannten Bereiche:
 * je Lauf ein Eintrag (entityType 'system' – erscheint im Audit-Trail der Verwaltung) und – wo es eine Einzel-Historie gibt – je Datensatz
 * ein Eintrag mit dem Entitätstyp und der Kennung des Datensatzes, damit die Historie des Datensatzes den Lauf findet.
 */
export function bulkAuditEntries(rows: readonly AuditTrailRow[], areas: readonly BulkArea[], roleOf: (level: string | null) => AuditEntry['role']): AuditEntry[] {
  const out: AuditEntry[] = [];
  for (const r of rows) {
    if (r.entity_type !== 'massenbearbeitung') continue;
    const ch = (r.changes ?? {}) as unknown as BulkChanges;
    const area = areas.find((a) => a === ch.area);
    if (!area) continue;
    const def = bulkAreaDef(area);
    const ts = new Date(r.at).toISOString();
    const base = { ts, role: roleOf(r.by_level), user: r.by_name, hash: r.hash ?? '' };
    out.push({ ...base, id: `bulk-${r.source}-${r.id}`, entityType: 'system', entityId: 'massenbearbeitung', ref: def?.label ?? area, text: r.text });
    const et = BULK_ENTITY[area];
    const verb = actionVerb(area, ch.action === 'activate' ? 'activate' : 'deactivate');
    const what = ch.action === 'move' ? `${moveDef(ch.field ?? '')?.label ?? 'Zuordnung'} geändert` : verb;
    if (et) for (const it of ch.items ?? []) {
      if (!it.id) continue;
      out.push({ ...base, id: `bulk-${r.source}-${r.id}-${it.id}`, entityType: et, entityId: it.id, ref: it.label ?? '',
        text: `Massenbearbeitung: ${what} (${it.old ?? '–'} → ${it.new ?? '–'})${ch.reason ? ` · Grund: ${ch.reason}` : ''}` });
    }
  }
  return out;
}
