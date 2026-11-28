// Supabase-Typen für das Produkt-Pareto (passend zu supabase/migrations/*_fmea_pareto.sql, Tabellen deliveries, pareto_sheets,
// pareto_releases) + Umwandlung Zeile ⇄ App.
// Schreiben: Bewertungen (pareto_sheets) vergleicht store.commit vorher/nachher (diffParetoSheets) – eine Zeile je Jahr und Produktgruppe,
// Schlüssel wie sheetId() der App. Liefermengen nur über deliveries_import / deliveries_clear (entfernt = markiert, nie gelöscht),
// Abschlüsse nur über pareto_release (Version, Zeitpunkt, Name und SHA-256 vom Server – gleiche Formel wie releaseHash()).
import type { AuditEntry, Delivery, ParetoRelease, ParetoSheet } from '../types';
import { auditRoleOf, type AuditTrailRow } from './masterDataDb';

export interface DeliveryRow { id: string; org_id: string; year: number; q: number; aufnr: string; qty: number | string; artnr: string; product_group: string; removed: boolean }
export interface ParetoSheetRow {
  id: string; org_id: string; sheet_key: string; year: number; product_group: string; follow_up: string; comment: string; limit_value: number | string | null;
  items: ParetoSheet['items']; created_at: string; created_by: string; updated_at: string; updated_by: string;
}
export interface ParetoReleaseRow {
  id: string; org_id: string; release_key: string; year: number; period: ParetoRelease['period']; product_group: string; basis: ParetoRelease['basis'];
  mode: ParetoRelease['mode']; version: number; released_at: string; by_name: string; reason: string; snap: string; hash: string;
}

const num = (v: number | string | null) => (v === null || v === '' ? null : Number(v));
export const deliveryFromRow = (r: DeliveryRow): Delivery => ({ id: r.id, year: r.year, q: r.q as Delivery['q'], aufnr: r.aufnr, qty: Number(r.qty), artnr: r.artnr, group: r.product_group });
export const sheetFromRow = (r: ParetoSheetRow): ParetoSheet => ({
  id: r.sheet_key, year: r.year, group: r.product_group, followUp: r.follow_up, comment: r.comment, limit: num(r.limit_value), items: r.items ?? {},
});
export const releaseFromRow = (r: ParetoReleaseRow): ParetoRelease => ({
  id: r.release_key, year: r.year, period: r.period, group: r.product_group, basis: r.basis, mode: r.mode, version: r.version,
  releasedAt: r.released_at, by: r.by_name, reason: r.reason, hash: r.hash, snap: JSON.parse(r.snap) as ParetoRelease['snap'],
});
export const deliveryToRpc = (d: Omit<Delivery, 'id'>) => ({ year: d.year, q: d.q, aufnr: d.aufnr, qty: d.qty, artnr: d.artnr, group: d.group });

export type ParetoSheetOp = { kind: 'insert'; row: Record<string, unknown> } | { kind: 'update'; key: string; patch: Record<string, unknown> };
const cols = (s: ParetoSheet) => ({ follow_up: s.followUp, comment: s.comment, limit_value: s.limit, items: s.items });

export function diffParetoSheets(prev: ParetoSheet[], next: ParetoSheet[], orgId: string): ParetoSheetOp[] {
  if (prev === next) return [];
  const old = new Map(prev.map((s) => [s.id, s]));
  const out: ParetoSheetOp[] = [];
  for (const s of next) {
    const a = old.get(s.id);
    if (!a) { out.push({ kind: 'insert', row: { org_id: orgId, sheet_key: s.id, year: s.year, product_group: s.group, ...cols(s) } }); continue; }
    const ca = cols(a), cb = cols(s);
    const patch = Object.fromEntries((Object.keys(cb) as (keyof typeof cb)[]).filter((k) => JSON.stringify(ca[k] ?? null) !== JSON.stringify(cb[k] ?? null)).map((k) => [k, cb[k]]));
    if (Object.keys(patch).length) out.push({ kind: 'update', key: s.id, patch });
  }
  return out;
}

// ---------- Audit-Trail aus audit_log (AP 1g) ----------
type Change = { old?: unknown; new?: unknown };
type Item = { measure?: string; status?: string; owner?: string; due?: string; improvement?: number | null };
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Einträge wie bisher lokal: entityType 'pareto', entityId = Bewertungs-Schlüssel (Jahr-Gruppe) bzw. 'liefermengen' */
export function paretoAuditEntry(r: AuditTrailRow, keyOf: (id: string) => string): AuditEntry | null {
  if (r.entity_type !== 'pareto') return null;
  const ch = (r.changes ?? {}) as unknown as Record<string, Change>;
  const key = r.entity_id === 'liefermengen' || /^\d{4}-/.test(r.entity_id) ? r.entity_id : keyOf(r.entity_id) || r.ref || r.entity_id;
  const base = { id: `al-${r.id}`, ts: new Date(r.at).toISOString(), role: auditRoleOf(r.by_level), user: r.by_name, hash: r.hash, entityType: 'pareto' as const, entityId: key };
  const ref = key === 'liefermengen' ? 'Liefermengen' : `Pareto ${key.replace(/^(\d{4})-(.*)$/, (_m, y, g) => `${g === 'alle' ? 'alle Produktgruppen' : g} ${y}`)}`;
  if (r.action !== 'update' && r.action !== 'insert') return { ...base, ref, text: r.text };
  if (key === 'liefermengen') return { ...base, ref, text: r.text };
  const parts: string[] = [];
  if (ch.follow_up) parts.push(`Folgetermin: „${clip(String(ch.follow_up.new ?? ''), 50)}“`);
  if (ch.comment) parts.push(`Kommentar: „${clip(String(ch.comment.new ?? ''), 50)}“`);
  if (ch.limit_value) parts.push(`Soll-Limit: „${String(ch.limit_value.new ?? '')}“`);
  if (ch.items) {
    const o = (ch.items.old ?? {}) as Record<string, Item>, n = (ch.items.new ?? {}) as Record<string, Item>;
    for (const k of Object.keys(n)) {
      if (JSON.stringify(o[k]) === JSON.stringify(n[k])) continue;
      const it = n[k];
      parts.push(`„${clip(k, 40)}“: ${[it.measure && `Maßnahme „${clip(it.measure, 50)}“`, it.status && `Status „${it.status}“`, it.owner && `Verantwortlich „${it.owner}“`, it.due && `Fällig „${it.due}“`].filter(Boolean).join(', ') || 'geändert'}`);
    }
  }
  return { ...base, ref, text: r.action === 'insert' && !parts.length ? 'Bewertung angelegt' : parts.join(', ') || 'Geändert' };
}
