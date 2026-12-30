// Bereich „pruefkarten“ (AP 1f, Schritt 4): Arbeitsplätze, eigene Prüfmittel und Prüfergebnisse an der Maschine aus Supabase.
// Tabellen und RPC aus supabase/migrations/*_pruefen.sql, Mapper in ../pkDb.ts.
//   Lesen:     workplaces, pk_gauges, pk_records (alle Mitglieder), Audit-Einträge aus audit_trail_v (entity_type 'arbeitsplatz',
//              'pk_gauge' und die Prüfungen an den Karten: entity_type 'dok' mit Aktion insert aus pk_records_save).
//   Schreiben: Arbeitsplätze/Prüfmittel ab Bearbeiter (RLS) per insert/update über sync(); Prüfergebnisse nur über pk_records_save.
// Die Prüfkarten selbst sind Dokumente (Bereich „dokumente“, 1i) – Prüfergebnisse verweisen auf Karte, Nummer und Fassung als Text.
// Setzt „fehler“ auf Supabase voraus: n.i.O. legt eine gesperrte Fehlermeldung an, die der Server prüft.
import type { AppState, PkRecord } from '../../types';
import { registerPruefkartenWriter } from '../cloudWrite';
import type { AuditTrailRow } from '../masterDataDb';
import { diffPruefkarten, gaugeFromRow, pkAuditEntry, recordFromRow, recordToRpc, workplaceFromRow, type GaugeRow, type PkRecordRow, type WorkplaceRow } from '../pkDb';
import { afterArea, backendOf, getActiveOrg, registerAdapter, runQueued } from './adapter';
import { sb } from './client';
import { insertOnce } from './insertOnce';
import { isDuplicateOn } from './outboxLogic';
import { pageAll } from './paging';
import { loadBulkAuditCloud } from './massenbearbeitung';

const AREA = 'pruefkarten' as const;
/** So viele Protokolleinträge und Prüfergebnisse werden geladen (neueste zuerst) */
const AUDIT_LIMIT = 600;
const RECORD_LIMIT = 5000;
const COLS = 'source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash';

async function loadPruefkarten(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [wps, gauges, recs, audit, checks] = await Promise.all([
    c.from('workplaces').select('*').eq('org_id', orgId).order('created_at'),
    pageAll(() => c.from('pk_gauges').select('*').eq('org_id', orgId).order('created_at')),
    c.from('pk_records').select('*').eq('org_id', orgId).order('at', { ascending: false }).limit(RECORD_LIMIT),
    c.from('audit_trail_v').select(COLS).eq('org_id', orgId).eq('source', 'audit').in('entity_type', ['arbeitsplatz', 'pk_gauge']).order('at', { ascending: false }).limit(AUDIT_LIMIT),
    c.from('audit_trail_v').select(COLS).eq('org_id', orgId).eq('source', 'audit').eq('entity_type', 'dok').eq('action', 'insert').like('text', 'Prüfung erfasst an%')
      .order('at', { ascending: false }).limit(AUDIT_LIMIT),
  ]);
  for (const r of [wps, gauges, recs, audit, checks]) if (r.error) throw r.error;
  const gaugeRows = (gauges.data ?? []) as GaugeRow[];
  const keyOf = new Map(gaugeRows.map((g) => [g.id, g.gauge_key]));
  const entries = [...((audit.data ?? []) as AuditTrailRow[]), ...((checks.data ?? []) as AuditTrailRow[])]
    .map((r) => pkAuditEntry(r, (id) => keyOf.get(id) ?? '')).filter((e): e is NonNullable<typeof e> => !!e).sort((a, b) => a.ts.localeCompare(b.ts));
  return {
    workplaces: ((wps.data ?? []) as WorkplaceRow[]).map(workplaceFromRow), pruefmittel: gaugeRows.map(gaugeFromRow),
    pkRecords: ((recs.data ?? []) as PkRecordRow[]).map(recordFromRow), serverAudit: { [AREA]: [...entries, ...(await loadBulkAuditCloud(orgId, ['arbeitsplaetze']))].sort((a, b) => a.ts.localeCompare(b.ts)) },
  };
}

registerAdapter({ area: AREA, slices: ['workplaces', 'pruefmittel', 'pkRecords', 'serverAudit'], load: loadPruefkarten });

// ---------- Schreiben ----------
const org = (): string => {
  const o = getActiveOrg();
  if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.');
  return o;
};
const checked = (r: { data: unknown[] | null; error: unknown }) => {
  if (r.error) throw r.error;
  if (!r.data?.length) throw new Error('Keine Berechtigung für diese Änderung (oder Eintrag nicht gefunden).');
};

registerPruefkartenWriter({
  active: () => backendOf(AREA) === 'supabase',

  sync: (prev, next) => {
    const o = getActiveOrg();
    if (!o) return Promise.resolve();
    const ops = diffPruefkarten(prev, next, o);
    if (!ops.length) return Promise.resolve();
    return runQueued(AREA, async () => {
      for (const op of ops) {
        if (op.kind === 'wp_insert' || op.kind === 'gauge_insert') {
          // Prüfmittel tragen keine eigene ID, sondern ihren festen Schlüssel (gauge_key): der gilt beim Wiederholen als Identität
          if (op.kind === 'wp_insert') await insertOnce('workplaces', op.row); else await insertOnce('pk_gauges', op.row, 'pk_gauges_org_id_gauge_key_key');
        } else if (op.kind === 'wp_update') checked(await sb().from('workplaces').update(op.patch).eq('org_id', org()).eq('id', op.id).select('id'));
        else checked(await sb().from('pk_gauges').update(op.patch).eq('org_id', org()).eq('gauge_key', op.key).select('id'));
      }
    }, { resendable: true, label: 'Prüfkarten-Stamm' });
  },

  saveRecords: (dokId, card, batch, recs: PkRecord[], defectId) => runQueued(AREA, async () => {
    // die Fehlermeldung legt der Bereich „fehler“ an – erst nach deren Speichern kennt der Server sie
    // wartet sie noch im Ausgang, bleibt auch dieses Ergebnis liegen (Reihenfolge: erst Meldung, dann Prüfergebnis)
    if (defectId) { await afterArea('fehler'); await runQueued('fehler', async () => undefined, { reload: false }); }
    const { error } = await sb().rpc('pk_records_save', { p_org: org(), p_dok: dokId, p_card: card, p_batch: batch, p_rows: recs.map(recordToRpc), p_defect: defectId });
    // feste Ergebnis-IDs: hat der Server sie schon gespeichert, gilt der zweite Versuch als erledigt (alles oder nichts in einer Transaktion)
    if (error && !isDuplicateOn(error, 'pk_records_pkey')) throw error;
  }, { resendable: true, label: 'Prüfergebnis' }),
});
