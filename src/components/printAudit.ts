// Audit-Trail für die Druckansicht: im Supabase-Betrieb die Einträge des Servers (Hash-Kette in der Datenbank),
// sonst die des Browsers. Lesbare Texte kommen aus den Bereichs-Listen; was dort fehlt (z. B. ältere Einträge jenseits
// ihrer Grenze), ergänzt die vollständige Abfrage zum Vorgang mit dem Text des Servers.
import { useEffect, useMemo, useState } from 'react';
import { verifyChain } from '../lib/audit';
import { kiCloud } from '../lib/cloudWrite';
import { useStore } from '../lib/store';
import type { AuditEntry } from '../types';

type Entity = { type: AuditEntry['entityType'] | AuditEntry['entityType'][]; id: string | string[] };
export interface PrintAudit { entries: AuditEntry[]; chainText: string; state: 'ok' | 'loading' | 'error' }

export function usePrintAudit(entity?: Entity): PrintAudit {
  const audit = useStore((s) => s.audit);
  const serverAudit = useStore((s) => s.serverAudit);
  const types = ([] as AuditEntry['entityType'][]).concat(entity?.type ?? []);
  const ids = ([] as string[]).concat(entity?.id ?? []);
  const server = types.length ? kiCloud(types[0]) : null;
  const key = server ? `${types.join()}|${ids.join()}` : '';
  const [loaded, setLoaded] = useState<{ key: string; rows: AuditEntry[]; chain: { ok: boolean; entries: number } | null; failed: boolean } | null>(null);

  useEffect(() => {
    if (!server) return;
    let live = true;
    void Promise.all([server.trail(types, ids), server.verify()])
      .then(([rows, chain]) => { if (live) setLoaded({ key, rows, chain, failed: false }); })
      .catch(() => { if (live) setLoaded({ key, rows: [], chain: null, failed: true }); });
    return () => { live = false; };
    // neu laden, wenn sich der Vorgang ändert oder die Bereichs-Listen neu geladen wurden
  }, [key, serverAudit]); // eslint-disable-line react-hooks/exhaustive-deps

  const localChain = useMemo(() => verifyChain(audit), [audit]);
  const hit = (e: AuditEntry) => types.includes(e.entityType) && ids.includes(e.entityId);

  if (!server) {
    return { entries: audit.filter(hit), chainText: `Hash-Kette ${localChain.ok ? 'geprüft und intakt' : 'NICHT intakt'} (${audit.length} Einträge)`, state: 'ok' };
  }
  if (!loaded || loaded.key !== key) return { entries: [], chainText: 'Audit-Trail wird geladen …', state: 'loading' };
  if (loaded.failed) return { entries: [], chainText: 'Audit-Trail nicht geladen', state: 'error' };
  // erste Fundstelle gewinnt: KI-Übernahmen, dann die lesbaren Bereichs-Einträge, dann die Server-Zeile
  const lists = serverAudit ?? {};
  const candidates = [...(lists.ki ?? []), ...Object.entries(lists).flatMap(([k, l]) => (k === 'ki' ? [] : l ?? [])), ...loaded.rows].filter(hit);
  const byHash = new Map<string, AuditEntry>();
  for (const e of candidates) if (!byHash.has(e.hash || e.id)) byHash.set(e.hash || e.id, e);
  const entries = [...byHash.values()].sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  const c = loaded.chain;
  return { entries, chainText: c ? `Hash-Kette am Server ${c.ok ? 'geprüft und intakt' : 'NICHT intakt'} (${c.entries} Einträge)` : 'Einträge aus der Hash-Kette am Server', state: 'ok' };
}
