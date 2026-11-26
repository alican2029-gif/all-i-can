import type { AuditEntry } from '../types';
import { hash, uid } from './util';

export type AuditInput = Omit<AuditEntry, 'id' | 'hash' | 'ts'> & { ts?: string };

const payload = (prevHash: string, e: Omit<AuditEntry, 'hash'>) =>
  [prevHash, e.id, e.ts, e.role, e.entityType, e.entityId, e.ref, e.text, ...(e.user ? [e.user] : [])].join('|');

/** Hängt einen Eintrag an die Kette an (append-only, jeder Hash enthält den vorherigen). */
export function appendAudit(chain: AuditEntry[], input: AuditInput): AuditEntry[] {
  const prev = chain.length ? chain[chain.length - 1].hash : 'GENESIS';
  const base = { ...input, id: uid(), ts: input.ts ?? new Date().toISOString() };
  return [...chain, { ...base, hash: hash(payload(prev, base)) }];
}

export function verifyChain(chain: AuditEntry[]): { ok: boolean; brokenAt: number | null } {
  let prev = 'GENESIS';
  for (let i = 0; i < chain.length; i++) {
    const { hash: h, ...rest } = chain[i];
    if (hash(payload(prev, rest)) !== h) return { ok: false, brokenAt: i };
    prev = h;
  }
  return { ok: true, brokenAt: null };
}
