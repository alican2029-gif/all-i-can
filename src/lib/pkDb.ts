// Supabase-Typen für Prüfkarten-Stammdaten und Prüfergebnisse (passend zu supabase/migrations/*_pruefen.sql, Tabellen workplaces,
// pk_gauges, pk_records) + Umwandlung Zeile ⇄ App.
// Schreiben: Arbeitsplätze und eigene Prüfmittel ändert actD (dokStore.ts) wie bisher; im Supabase-Modus vergleicht store.commit
// vorher/nachher (diffPruefkarten). Prüfergebnisse speichert nur die RPC pk_records_save (Zeit und Prüfer vom Server, nie änderbar).
// Das Bild eines Prüfmittels bleibt bis 1j im Datei-Speicher des erfassenden Geräts (Pfad local/<id> + SHA-256).
import type { AuditEntry, PkPruefmittel, PkRecord, Workplace } from '../types';
import { auditRoleOf, type AuditTrailRow } from './masterDataDb';
import { clip } from './util';

type Meta = { created_at: string; created_by: string; updated_at: string; updated_by: string };
export interface WorkplaceRow extends Meta { id: string; org_id: string; team: string; name: string; active: boolean }
export interface GaugeRow extends Meta {
  id: string; org_id: string; gauge_key: string; name: string; icon: string; image: (PkPruefmittel['image'] & { path?: string }) | null;
  resolution_mm: number | null; art: PkPruefmittel['art']; active: boolean;
}
export interface PkRecordRow {
  id: string; org_id: string; at: string; by_name: string; dok_id: string; dok_nr: string; rev: number; team: string; machine: string; article: string; batch: string;
  merkmal_id: string; merkmal_nr: number; merkmal: string; art: PkRecord['art']; value: number | null; usg: number | null; osg: number | null; einheit: string;
  ok: boolean; note: string; defect_id: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const imageToRow = (f: PkPruefmittel['image']) => (f ? { ...f, path: `local/${f.id}` } : null);

export const workplaceFromRow = (r: WorkplaceRow): Workplace => ({ id: r.id, team: r.team, name: r.name, active: r.active });
export const gaugeFromRow = (r: GaugeRow): PkPruefmittel => ({
  id: r.gauge_key, name: r.name, icon: r.icon, image: r.image ? { id: r.image.id, name: r.image.name, type: r.image.type, size: r.image.size, sha256: r.image.sha256 } : null,
  resolutionMm: num(r.resolution_mm), art: r.art, active: r.active, createdAt: r.created_at, createdBy: r.created_by,
});
export const recordFromRow = (r: PkRecordRow): PkRecord => ({
  id: r.id, at: r.at, by: r.by_name, dokId: r.dok_id, nr: r.dok_nr, rev: r.rev, team: r.team, machine: r.machine, article: r.article, batch: r.batch,
  merkmalId: r.merkmal_id, merkmalNr: r.merkmal_nr, merkmal: r.merkmal, art: r.art, value: num(r.value), usg: num(r.usg), osg: num(r.osg), einheit: r.einheit,
  ok: r.ok, note: r.note, defectId: r.defect_id,
});
/** Zeilen für pk_records_save (Zeit, Prüfer, Karte und Fehlermeldung setzt die RPC) */
export const recordToRpc = (x: PkRecord) => ({
  id: x.id, merkmalId: x.merkmalId, merkmalNr: x.merkmalNr, merkmal: x.merkmal, art: x.art, value: x.value, usg: x.usg, osg: x.osg, einheit: x.einheit, ok: x.ok, note: x.note,
});

export type PkOp =
  | { kind: 'wp_insert'; row: Record<string, unknown> } | { kind: 'wp_update'; id: string; patch: Record<string, unknown> }
  | { kind: 'gauge_insert'; row: Record<string, unknown> } | { kind: 'gauge_update'; key: string; patch: Record<string, unknown> };
export interface PkSlices { workplaces: Workplace[]; pruefmittel: PkPruefmittel[] }

export function diffPruefkarten(prev: PkSlices, next: PkSlices, orgId: string): PkOp[] {
  const out: PkOp[] = [];
  if (prev.workplaces !== next.workplaces) {
    const old = new Map(prev.workplaces.map((w) => [w.id, w]));
    for (const w of next.workplaces) {
      if (!UUID.test(w.id)) continue;
      const a = old.get(w.id);
      if (!a) { out.push({ kind: 'wp_insert', row: { id: w.id, org_id: orgId, team: w.team, name: w.name, active: w.active } }); continue; }
      const patch: Record<string, unknown> = {};
      if (a.team !== w.team) patch.team = w.team;
      if (a.name !== w.name) patch.name = w.name;
      if (a.active !== w.active) patch.active = w.active;
      if (Object.keys(patch).length) out.push({ kind: 'wp_update', id: w.id, patch });
    }
  }
  if (prev.pruefmittel !== next.pruefmittel) {
    const old = new Map(prev.pruefmittel.map((g) => [g.id, g]));
    for (const g of next.pruefmittel) {
      const a = old.get(g.id);
      if (!a) {
        out.push({ kind: 'gauge_insert', row: { org_id: orgId, gauge_key: g.id, name: g.name, icon: g.icon, image: imageToRow(g.image), resolution_mm: g.resolutionMm, art: g.art, active: g.active } });
        continue;
      }
      const patch: Record<string, unknown> = {};
      if (a.name !== g.name) patch.name = g.name;
      if (a.icon !== g.icon) patch.icon = g.icon;
      if (a.art !== g.art) patch.art = g.art;
      if (a.resolutionMm !== g.resolutionMm) patch.resolution_mm = g.resolutionMm;
      if (a.active !== g.active) patch.active = g.active;
      if (JSON.stringify(a.image) !== JSON.stringify(g.image)) patch.image = imageToRow(g.image);
      if (Object.keys(patch).length) out.push({ kind: 'gauge_update', key: g.id, patch });
    }
  }
  return out;
}

// ---------- Audit-Trail aus audit_log (AP 1f) ----------
// Anzeige wie bisher: Arbeitsplätze und Prüfmittel als Stammdaten (entityType 'system'), Prüfungen an der Prüfkarte (entityType 'dok').
type Change = { old?: unknown; new?: unknown };
const show = (v: unknown) => (v === null || v === undefined || v === '' ? '(leer)' : `„${clip(String(v), 60)}“`);
export function pkAuditEntry(r: AuditTrailRow, gaugeKey: (id: string) => string): AuditEntry | null {
  const ch = (r.changes ?? {}) as unknown as Record<string, Change>;
  const nw = (k: string) => ch[k]?.new;
  const has = (k: string) => k in ch;
  const base = { id: `al-${r.id}`, ts: new Date(r.at).toISOString(), role: auditRoleOf(r.by_level), user: r.by_name, hash: r.hash };
  if (r.entity_type === 'dok') return { ...base, entityType: 'dok', entityId: r.entity_id, ref: r.ref || '', text: r.text };
  if (r.entity_type === 'arbeitsplatz') {
    const e = { ...base, entityType: 'system' as const, entityId: r.entity_id, ref: 'Arbeitsplätze' };
    if (r.action === 'insert') return { ...e, text: `Arbeitsplatz angelegt: ${show(nw('name'))} im Team ${show(nw('team'))}` };
    const parts: string[] = [];
    if (has('active')) parts.push(nw('active') ? 'wieder aktiv' : 'deaktiviert');
    if (has('team')) parts.push(`Team ${show(ch.team.old)} → ${show(nw('team'))}`);
    if (has('name')) parts.push(`Bezeichnung ${show(ch.name.old)} → ${show(nw('name'))}`);
    return parts.length ? { ...e, text: `Arbeitsplatz ${show(has('name') ? ch.name.old : r.ref)}: ${parts.join(', ')}` } : null;
  }
  if (r.entity_type === 'pk_gauge') {
    const e = { ...base, entityType: 'system' as const, entityId: gaugeKey(r.entity_id) || r.entity_id, ref: 'Prüfmittel' };
    if (r.action === 'insert') return { ...e, text: `Prüfmittel angelegt: ${show(nw('name'))} (Symbol ${String(nw('icon') ?? '')}${nw('resolution_mm') ? `, Auflösung ${String(nw('resolution_mm')).replace('.', ',')} mm` : ''})` };
    const parts: string[] = [];
    if (has('active')) parts.push(nw('active') ? 'wieder aktiv' : 'deaktiviert');
    if (has('name')) parts.push(`Name ${show(ch.name.old)} → ${show(nw('name'))}`);
    if (has('icon')) parts.push(`Symbol ${show(ch.icon.old)} → ${show(nw('icon'))}`);
    if (has('art')) parts.push(`Verwendung ${show(ch.art.old)} → ${show(nw('art'))}`);
    if (has('resolution_mm')) parts.push(`Auflösung (mm) ${show(ch.resolution_mm.old)} → ${show(nw('resolution_mm'))}`);
    if (has('image')) { const f = nw('image') as { name?: string; sha256?: string } | null; parts.push(f ? `Bild hinterlegt ${show(f.name)} (SHA-256 ${String(f.sha256 ?? '').slice(0, 16)}…)` : 'Bild entfernt – Piktogramm wird verwendet'); }
    return parts.length ? { ...e, text: `Prüfmittel ${show(has('name') ? ch.name.old : r.ref)}: ${parts.join(', ')}` } : null;
  }
  return null;
}
