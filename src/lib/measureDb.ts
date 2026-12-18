// Supabase-Typen für das Maßnahmen-Cockpit (passend zu supabase/migrations/*_qualitaet.sql, Tabelle measures) + Umwandlung Zeile ⇄ App.
// Eine Tabelle für alle Maßnahmen außer Risiko/Bewertung (die liegen in risk_measures / review_decisions, Bereich „risiken“).
// Verweis auf den Bezug (8D, Analyse, FMEA-Zeile, Pareto-Bogen, Shopfloor-Punkt, Audit) als Text – die Bereiche sind einzeln umschaltbar.
// Schreiben: Die Fachmodule ändern wie bisher den Bestand `measures`; im Supabase-Modus vergleicht store.commit vorher/nachher
// (diffMeasures) und schreibt nur die Unterschiede: neu → insert, geändert → update, erledigt → done_at (Zeitpunkt vom Server),
// verschwunden → removed = true (gelöscht wird nichts). Name der handelnden Person und Audit-Eintrag setzt die Datenbank.
import type { AuditEntry, Measure } from '../types';
import { KIND_LABEL, VERIFY_LABEL, changeOf } from './measureVerifyLogic';
import { changeFromRow, type ChangeMetaRow, type MeasureRefType, type MeasureRow, type MeasureTable } from './measureRowLogic';
import type { MeasureKind } from '../types';
export * from './measureRowLogic';
import { auditRoleOf, type AuditTrailRow } from './masterDataDb';
import { clip } from './util';

/** Datenbank-Typ im Format von `supabase gen types typescript` (Ausschnitt für dieses Modul) */
export interface MeasureDatabase {
  public: {
    Tables: {
      measures: MeasureTable;
    };
    Views: {
      capa_all: { Row: { org_id: string; id: string; source: 'measures' | 'risk_measures' | 'review_decisions'; ref_type: Measure['refType']; ref_id: string; phase: Measure['phase']; title: string; owner: string; due: string | null; done_at: string | null; created_at: string }; Relationships: [] };
    };
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
// ---------- Audit-Trail aus audit_log (AP 1e) ----------
// audit_row schreibt je Zeile (entity_type 'measure', entity_id = Maßnahme, changes {feld: {old, new}}). Angezeigt wird der Eintrag
// beim Bezug (8D, Analyse, FMEA-Zeile …) wie im lokalen Audit-Trail – dort, wo die Maßnahme entstanden ist.
type Change = { old?: unknown; new?: unknown };
export interface MeasureLookup {
  measure(id: string): MeasureRow | undefined;
  /** Nummer/Bezeichnung des Bezugs für die Spalte „Bezug“ */
  refLabel(refType: MeasureRefType, refId: string): string;
}
const show = (v: unknown) => (v === null || v === undefined || v === '' ? '(leer)' : `„${clip(String(v), 60)}“`);
const FIELD: Record<string, string> = { title: 'Maßnahme', owner: 'Verantwortlich', due: 'Frist' };
const KIND = (v: unknown) => KIND_LABEL[v as MeasureKind] ?? String(v ?? '');
/** Eintragstyp des Bezugs (wie et() in store.ts) */
export const refEntityType = (r: MeasureRefType): AuditEntry['entityType'] => (r === 'audit' ? 'qaudit' : r === 'workshop' ? 'live' : r);

/** Ein Eintrag aus audit_trail_v (source 'audit', entity_type 'measure') → Eintrag für den Audit-Trail; null = nicht anzeigen */
export function measureAuditEntry(r: AuditTrailRow, look: MeasureLookup): AuditEntry | null {
  if (r.entity_type !== 'measure') return null;
  const m = look.measure(r.entity_id);
  if (!m) return null;
  const ch = (r.changes ?? {}) as unknown as Record<string, Change>;
  const nw = (k: string) => ch[k]?.new;
  const base = {
    id: `al-${r.id}`, ts: new Date(r.at).toISOString(), role: auditRoleOf(r.by_level), user: r.by_name, hash: r.hash,
    entityType: refEntityType(m.ref_type), entityId: m.ref_id, ref: look.refLabel(m.ref_type, m.ref_id),
  };
  let text: string;
  if (r.action === 'insert') text = `${m.phase}-Maßnahme angelegt: ${show(nw('title'))} – ${String(nw('owner') ?? '')}, Frist ${String(nw('due') ?? '–')} (erscheint im Maßnahmen-Cockpit)`;
  else if ('removed' in ch && nw('removed') === true) text = `${m.phase}-Maßnahme entfernt: ${show(m.title)}`;
  else if ('done_at' in ch) text = `${m.phase}-Maßnahme ${show(m.title)} als ${nw('done_at') ? 'erledigt' : 'wieder offen'} gesetzt`;
  else if ('verify_result' in ch && (nw('verify_result') === 'wirksam' || nw('verify_result') === 'nicht_wirksam')) {
    text = `${m.phase}-Maßnahme ${show(m.title)}: Wirksamkeit geprüft – ${nw('verify_result') === 'wirksam' ? 'wirksam' : 'NICHT wirksam'}${nw('verify_note') ? ` (${clip(String(nw('verify_note')), 80)})` : ''}`;
  } else {
    const parts = Object.keys(FIELD).filter((k) => k in ch).map((k) => `${FIELD[k]}: ${show(ch[k].old)} → ${show(ch[k].new)}`);
    if ('measure_kind' in ch) parts.push(`Typ: ${KIND(ch.measure_kind.old)} → ${KIND(ch.measure_kind.new)}`);
    if ('verify_due' in ch) parts.push(ch.verify_due.new ? `Nachprüfung am ${String(ch.verify_due.new)} (${VERIFY_LABEL.geplant})` : 'Nachprüfungstermin entfernt');
    if ('change_meta' in ch) {
      const was = changeOf({ change: changeFromRow(ch.change_meta.old as ChangeMetaRow | undefined) }); const now = changeOf({ change: changeFromRow(ch.change_meta.new as ChangeMetaRow | undefined) });
      parts.push(now.approved && !was.approved ? `Änderung freigegeben (${now.approvedBy || '–'})` : 'Änderungs-Block (6.3 / 8.5.6) bearbeitet');
    }
    if (!parts.length) return null;
    text = `${m.phase}-Maßnahme – ${parts.join(' · ')}`;
  }
  return { ...base, text };
}
