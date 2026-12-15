// Erscheinungsbild (7b): Lesen steckt im Bereich „konto“ (konto.ts, branding_get, nur nach der Anmeldung). Schreiben nur über branding_save
// (Host/Administrator, nie Tablet; der Server prüft Farbe, Größe und Datei-Signatur verbindlich und schreibt den Audit-Trail ohne Bildtext).
import { getActiveOrg, runQueued } from './adapter';
import { sb } from './client';
import type { AuditEntry } from '../../types';
import { auditRoleOf, type AuditTrailRow } from '../masterDataDb';
import { brandingFromRow, type Branding, type LogoMime } from '../brandingLogic';

const orgOrThrow = () => {
  const o = getActiveOrg();
  if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.');
  return o;
};

export interface BrandingChange { accent?: string | null; logo?: { mime: LogoMime; data: string } | null }

/** Speichert nur die übergebenen Teile (accent: Farbe oder null = Standard; logo: Bild oder null = entfernen) und lädt „konto“ neu */
export const saveBrandingCloud = (c: BrandingChange): Promise<Branding> => runQueued('konto', async () => {
  const r = await sb().rpc('branding_save', { p_org: orgOrThrow(), p_changes: c });
  if (r.error) throw r.error;
  return brandingFromRow(r.data);
});

/** Audit-Einträge „Erscheinungsbild: …“ (Farbe alt → neu, Logo gesetzt/geändert/entfernt mit Größe und Hash – nie der Bildtext) für den Audit-Trail der Verwaltung.
 *  Die Anzeige darf die Anmeldung nie blockieren: bei einem Fehler bleibt die Liste leer. */
export async function loadBrandingEntries(orgId: string): Promise<AuditEntry[]> {
  const r = await sb().from('audit_trail_v').select('source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, action, changes, text, hash')
    .eq('org_id', orgId).eq('source', 'audit').eq('entity_type', 'settings').like('text', 'Erscheinungsbild:%').order('at', { ascending: false }).limit(200);
  if (r.error) return [];
  return ((r.data ?? []) as AuditTrailRow[]).map((x) => ({
    id: `brand-${x.id}`, ts: new Date(x.at).toISOString(), user: x.by_name, role: auditRoleOf(x.by_level),
    entityType: 'system' as const, entityId: 'branding', ref: 'Erscheinungsbild', text: x.text, hash: x.hash ?? '',
  })).reverse();
}
