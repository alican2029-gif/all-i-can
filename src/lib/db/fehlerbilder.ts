// Bereich „fehlerbilder“ (AP 1f, Schritt 2): Fehlerbild-Katalog aus Supabase (Tabelle fault_catalog, Migration *_pruefen.sql, Mapper ../faultDb.ts).
//   Lesen:     fault_catalog (alle Mitglieder – die Erfassung braucht den Katalog), Audit-Einträge aus audit_trail_v (entity_type 'fehlerbild').
//   Schreiben: Bearbeiter+ (RLS) per insert/update. Eindeutige Schreibweise je Gruppe, gültige Gruppe/Produkt/Variante und
//              „alter Name wird Variante“ prüft zusätzlich die Datenbank (Trigger).
// Setzt den Bereich „artikel“ auf Supabase voraus (backends.ts): der Server prüft Produktgruppen, Produkte und Varianten.
import type { AppState, FaultEntry } from '../../types';
import { registerFehlerbilderWriter } from '../cloudWrite';
import { faultAuditEntry, faultFromRow, faultPatch, faultToInsert, type FaultRow } from '../faultDb';
import type { AuditTrailRow } from '../masterDataDb';
import { backendOf, getActiveOrg, registerAdapter, runQueued } from './adapter';
import { sb } from './client';

const AREA = 'fehlerbilder' as const;
/** So viele Protokolleinträge werden für die Anzeige geladen (neueste zuerst) */
const AUDIT_LIMIT = 300;

async function loadFehlerbilder(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [rows, audit] = await Promise.all([
    c.from('fault_catalog').select('*').eq('org_id', orgId).order('created_at'),
    c.from('audit_trail_v').select('source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash')
      .eq('org_id', orgId).eq('source', 'audit').eq('entity_type', 'fehlerbild').order('at', { ascending: false }).limit(AUDIT_LIMIT),
  ]);
  for (const r of [rows, audit]) if (r.error) throw r.error;
  const list = ((rows.data ?? []) as FaultRow[]).map(faultFromRow);
  const names = new Map(list.map((e) => [e.id, e.name]));
  const entries = ((audit.data ?? []) as AuditTrailRow[]).map((r) => faultAuditEntry(r, (id) => names.get(id) ?? '')).filter((e): e is NonNullable<typeof e> => !!e).reverse();
  return { faultCatalog: list, serverAudit: { [AREA]: entries } };
}

registerAdapter({ area: AREA, slices: ['faultCatalog', 'serverAudit'], load: loadFehlerbilder });

// ---------- Schreiben ----------
const org = (): string => {
  const o = getActiveOrg();
  if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.');
  return o;
};

registerFehlerbilderWriter({
  active: () => backendOf(AREA) === 'supabase',

  add: (e: FaultEntry) => runQueued(AREA, async () => {
    const { error } = await sb().from('fault_catalog').insert(faultToInsert(e, org()));
    if (error) throw error;
  }),

  update: (before: FaultEntry, after: FaultEntry) => {
    const patch = faultPatch(before, after);
    if (!Object.keys(patch).length) return Promise.resolve();
    return runQueued(AREA, async () => {
      const r = await sb().from('fault_catalog').update(patch).eq('org_id', org()).eq('id', after.id).select('id');
      if (r.error) throw r.error;
      if (!r.data?.length) throw new Error('Keine Berechtigung für diese Änderung (oder Fehlerbild nicht gefunden).');
    });
  },
});
