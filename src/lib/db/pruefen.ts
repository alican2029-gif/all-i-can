// Bereich „pruefen“ (AP 1f, Schritt 3): Prüfregeln, Prüfaufträge, Maßprotokolle mit Maßzeilen und Normtabellen aus Supabase.
// Tabellen und RPCs aus supabase/migrations/*_pruefen.sql, Mapper in ../pruefDb.ts.
//   Lesen:     routing_rules, norm_tables, inspection_orders (alle Mitglieder), protocols + protocol_rows + protocol_scans (alle außer Meldern),
//              Audit-Einträge aus audit_trail_v (entity_type 'pruef', 'mass', 'norm', 'rule').
//   Schreiben: Feldänderungen über sync() (store.commit vergleicht vorher/nachher, diffPruefen); Abläufe über RPCs:
//              order_advance (jeder Schritt des Prüfauftrags), order_misbook, protocol_generate / _sign / _reopen, protocol_verify.
//   Startwerte: Hat die Firma noch keine Prüfregeln, legt pruef_init beim Laden die 11 Kategorien und die Normtabellen an
//              (Werte aus pruefLogic.ts; klappt ab Bearbeiter – sonst gelten bis dahin die eingebauten Prüfregeln).
// Setzt „fehler“ (n.i.O. legt eine Fehlermeldung an, Verweis auf 8D) und „stammdaten“ (Lagerorte für Prüf- und Zielplätze) auf Supabase voraus.
import type { AppState, MassMarkup, MassRow, MassScan } from '../../types';
import { registerPruefenWriter } from '../cloudWrite';
import type { AuditTrailRow } from '../masterDataDb';
import { SEED_RULES, seedNorms } from '../pruefLogic';
import {
  diffPruefen, lineFromRow, lineToInsert, normFromRow, normSeed, normToInsert, orderFromRow, orderToInsert, protocolFromRow, protocolToInsert, pruefAuditEntry,
  ruleFromRow, ruleSeed, scanFromRow, scanToInsert, type NormTableRow, type OrderRow, type ProtocolLineRow, type ProtocolRow, type ProtocolScanRow, type RuleRow, markupFromRow, markupToInsert, type ProtocolMarkupRow
} from '../pruefDb';
import { backendOf, getActiveOrg, registerAdapter, runQueued } from './adapter';
import { sb } from './client';
import { insertOnce } from './insertOnce';
import { pageAll } from './paging';

const AREA = 'pruefen' as const;
/** So viele Protokolleinträge werden für die Anzeige geladen (neueste zuerst) */
const AUDIT_LIMIT = 1500;

async function loadRules(orgId: string) {
  const c = sb();
  const [rules, norms] = await Promise.all([
    c.from('routing_rules').select('*').eq('org_id', orgId),
    c.from('norm_tables').select('*').eq('org_id', orgId).order('created_at'),
  ]);
  for (const r of [rules, norms]) if (r.error) throw r.error;
  return { rules: (rules.data ?? []) as RuleRow[], norms: (norms.data ?? []) as NormTableRow[] };
}

async function loadPruefen(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  let base = await loadRules(orgId);
  if (!base.rules.length) {
    // erste Anmeldung mit Supabase: Startwerte anlegen (ohne Recht dazu bleibt es bei den eingebauten Prüfregeln)
    const { error } = await c.rpc('pruef_init', { p_org: orgId, p_rules: SEED_RULES.map(ruleSeed), p_norms: seedNorms(new Date().toISOString()).map(normSeed) });
    if (!error) base = await loadRules(orgId);
  }
  const [orders, protocols, lines, scans, marks, audit] = await Promise.all([
    pageAll(() => c.from('inspection_orders').select('*').eq('org_id', orgId).order('created_at', { ascending: false })),
    c.from('protocols').select('*').eq('org_id', orgId).order('created_at', { ascending: false }),
    c.from('protocol_rows').select('*').eq('org_id', orgId).order('nr'),
    c.from('protocol_scans').select('*').eq('org_id', orgId).eq('removed', false).order('created_at'),
    c.from('protocol_markups').select('*').eq('org_id', orgId).eq('removed', false).order('created_at'),
    c.from('audit_trail_v').select('source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, ref, action, changes, text, hash')
      .eq('org_id', orgId).eq('source', 'audit').in('entity_type', ['pruef', 'mass', 'norm', 'rule', 'zeugnis', 'zeugnis_vorgabe']).order('at', { ascending: false }).limit(AUDIT_LIMIT),
  ]);
  for (const r of [orders, protocols, lines, scans, marks, audit]) if (r.error) throw r.error;
  const lineRows = (lines.data ?? []) as ProtocolLineRow[];
  const byProtocol = new Map<string, MassRow[]>();
  for (const l of lineRows) if (!l.removed) byProtocol.set(l.protocol_id, [...(byProtocol.get(l.protocol_id) ?? []), lineFromRow(l)]);
  const scansBy = new Map<string, MassScan[]>();
  for (const x of (scans.data ?? []) as ProtocolScanRow[]) scansBy.set(x.protocol_id, [...(scansBy.get(x.protocol_id) ?? []), scanFromRow(x)]);
  const marksBy = new Map<string, MassMarkup[]>();
  for (const x of (marks.data ?? []) as ProtocolMarkupRow[]) marksBy.set(x.protocol_id, [...(marksBy.get(x.protocol_id) ?? []), markupFromRow(x)]);
  const orderList = ((orders.data ?? []) as OrderRow[]).map(orderFromRow);
  const protoList = ((protocols.data ?? []) as ProtocolRow[]).map((p) => protocolFromRow(p, byProtocol.get(p.id) ?? [], scansBy.get(p.id) ?? [], marksBy.get(p.id) ?? []));
  const normList = base.norms.map(normFromRow);
  const nr = <X extends { id: string }>(l: X[], f: (x: X) => string) => { const m = new Map(l.map((x) => [x.id, f(x)])); return (id: string) => m.get(id) ?? ''; };
  const lineMap = new Map(lineRows.map((l) => [l.id, { protocolId: l.protocol_id, nr: l.nr, feature: l.feature }]));
  const look = { orderNr: nr(orderList, (o) => o.nr), protocolNr: nr(protoList, (p) => p.nr), normTitle: nr(normList, (n) => n.title), line: (id: string) => lineMap.get(id) };
  const entries = ((audit.data ?? []) as AuditTrailRow[]).map((r) => pruefAuditEntry(r, look)).filter((e): e is NonNullable<typeof e> => !!e).reverse();
  return {
    // ohne Startwerte am Server (Leser vor der ersten Anmeldung eines Bearbeiters): eingebaute Prüfregeln anzeigen
    routingRules: base.rules.length ? base.rules.map(ruleFromRow) : SEED_RULES.map((r) => ({ ...r })),
    norms: normList, orders: orderList, protocols: protoList, serverAudit: { [AREA]: entries },
  };
}

registerAdapter({ area: AREA, slices: ['routingRules', 'norms', 'orders', 'protocols', 'serverAudit'], load: loadPruefen });

// ---------- Schreiben ----------
const org = (): string => {
  const o = getActiveOrg();
  if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.');
  return o;
};
/** Update ohne Treffer: Supabase meldet bei fehlendem Recht (RLS) keinen Fehler, sondern ändert einfach nichts */
const checked = (r: { data: unknown[] | null; error: unknown }) => {
  if (r.error) throw r.error;
  if (!r.data?.length) throw new Error('Keine Berechtigung für diese Änderung (oder Eintrag nicht gefunden).');
};
const update = async (table: string, id: string, patch: Record<string, unknown>) => checked(await sb().from(table).update(patch).eq('org_id', org()).eq('id', id).select('id'));
const insert = (table: string, row: Record<string, unknown>) => insertOnce(table, row);
const rpc = async (fn: string, args: Record<string, unknown>) => { const { data, error } = await sb().rpc(fn, args); if (error) throw error; return data as unknown; };

registerPruefenWriter({
  active: () => backendOf(AREA) === 'supabase',

  sync: (prev, next) => {
    const ops = diffPruefen(prev, next);
    if (!ops.length) return Promise.resolve();
    return runQueued(AREA, async () => {
      const o = org();
      for (const op of ops) {
        switch (op.kind) {
          case 'order_insert': await insert('inspection_orders', orderToInsert(op.o, o)); break;
          case 'protocol_insert': await insert('protocols', protocolToInsert(op.p, o)); break;
          case 'protocol_update': await update('protocols', op.id, op.patch); break;
          case 'line_insert': await insert('protocol_rows', lineToInsert(op.r, op.protocolId, o)); break;
          case 'line_update': await update('protocol_rows', op.id, op.patch); break;
          case 'scan_insert': await insert('protocol_scans', scanToInsert(op.x, op.protocolId, o)); break;
          case 'scan_update': await update('protocol_scans', op.id, op.patch); break;
          case 'markup_insert': await insert('protocol_markups', markupToInsert(op.x, op.protocolId, o)); break;
          case 'markup_remove': await update('protocol_markups', op.id, { removed: true }); break;
          case 'order_update': await update('inspection_orders', op.id, op.patch); break;
          case 'rule_update': checked(await sb().from('routing_rules').update(op.patch).eq('org_id', o).eq('cat', op.cat).select('id')); break;
          case 'norm_insert': await insert('norm_tables', normToInsert(op.n, o)); break;
          case 'norm_update': await update('norm_tables', op.id, op.patch); break;
        }
      }
    }, { resendable: true, label: 'Prüf-Änderung' });
  },

  advance: (id, action, data) => runQueued(AREA, async () => { await rpc('order_advance', { p_order: id, p_action: action, p_data: data }); }),
  misbook: (id, scanned, soll) => runQueued(AREA, async () => { await rpc('order_misbook', { p_order: id, p_scanned: scanned, p_soll: soll }); }),
  setOnTime: (id, onTime) => runQueued(AREA, async () => { await rpc('order_set_on_time', { p_order: id, p_on_time: onTime }); }),
  generate: (id) => runQueued(AREA, async () => { await rpc('protocol_generate', { p_protocol: id }); }),
  sign: (id) => runQueued(AREA, async () => { await rpc('protocol_sign', { p_protocol: id }); }),
  reopen: (id, reason) => runQueued(AREA, async () => { await rpc('protocol_reopen', { p_protocol: id, p_reason: reason.trim() }); }),
  verify: async (id) => (await rpc('protocol_verify', { p_protocol: id })) as boolean | null,
});
