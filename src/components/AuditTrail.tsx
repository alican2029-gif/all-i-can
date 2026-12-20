import { LuCopy, LuHistory, LuLock } from 'react-icons/lu';
import { ROLE_LABEL, type AuditEntry } from '../types';
import { auditForDoc, useStore } from '../lib/store';
import { fmtDateTime } from '../lib/util';
import { Card } from './ui';
import { toast } from '../lib/toast';

/** Prüfsumme gekürzt (erste 8 + letzte 4 Zeichen) mit Kopierknopf für den vollen Wert. */
function HashCell({ hash }: { hash: string }) {
  const short = hash.length > 14 ? `${hash.slice(0, 8)}…${hash.slice(-4)}` : hash;
  const copy = () => { navigator.clipboard?.writeText(hash).then(() => toast('Prüfsumme kopiert.'), () => toast('Kopieren nicht möglich.', 'warn')); };
  return (
    <span className="inline-flex items-center gap-1" title={hash}>
      <span data-testid="audit-hash">{short}</span>
      <button type="button" onClick={copy} aria-label="Prüfsumme kopieren" className="tap-off inline-flex h-6 w-6 items-center justify-center rounded text-slate-600 hover:bg-slate-100 hover:text-brand-700"><LuCopy aria-hidden /></button>
    </span>
  );
}

const ROLE_CHIP: Record<string, string> = {
  melder: 'bg-sky-50 text-sky-800 border-sky-200',
  bearbeiter: 'bg-violet-50 text-violet-800 border-violet-200',
  leitung: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  leser: 'bg-slate-100 text-slate-700 border-slate-300',
};

export const RoleChip = ({ role }: { role: string }) => (
  <span className={'inline-block whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] font-semibold ' + ROLE_CHIP[role]}>{ROLE_LABEL[role as keyof typeof ROLE_LABEL]}</span>
);

const EMPTY: AuditEntry[] = [];
const match = (type: AuditEntry['entityType'], id: string) => (a: AuditEntry) => a.entityType === type && (id === '*' || a.entityId === id);

/** Lokale Einträge + vom Server geladene (Supabase-Bereiche, AP 1c), neueste zuerst */
function useEntries(type: AuditEntry['entityType'], id: string) {
  return useStore((s) => {
    // FMEA-Dokument: zum Dokument gehören auch die Einträge seiner Fehlerketten
    const rowIds = type === 'fmeadoc' ? new Set(s.fmea.filter((r) => r.docId === id).map((r) => r.id)) : null;
    const hit = rowIds ? (a: AuditEntry) => (a.entityType === 'fmeadoc' && a.entityId === id) || (a.entityType === 'fmea' && rowIds.has(a.entityId)) : match(type, id);
    const own = type === 'fmeadoc' ? auditForDoc(s, id) : s.audit.filter(hit).slice().reverse();
    const fromServer = s.serverAudit ? Object.values(s.serverAudit).flatMap((l) => (l ?? EMPTY).filter(hit)) : EMPTY;
    if (!fromServer.length) return own;
    // KI-Übernahmen lädt „konto“ zentral – derselbe Eintrag aus einem Bereich (gleiche Prüfsumme) entfällt
    const ki = new Set((s.serverAudit?.ki ?? EMPTY).map((a) => a.hash));
    return [...own, ...fromServer.filter((a) => a.id.startsWith('ki-') || !ki.has(a.hash))].sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0));
  });
}

/** Vollständige Änderungshistorie – steht unten im Dokument (und wird mitgedruckt). */
export function AuditTable({ type, id }: { type: AuditEntry['entityType']; id: string }) {
  const rows = useEntries(type, id);
  return (
    <section id="audit-full" className="avoid-break rounded-xl border border-slate-200 bg-white shadow-sm" aria-label="Änderungshistorie">
      <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-bold text-slate-800"><LuHistory /> Audit-Trail (Änderungshistorie)</h2>
        <span className="flex items-center gap-1 text-[11px] text-slate-500"><LuLock /> unveränderbar, {rows.length} Einträge</span>
      </header>
      {rows.length === 0 ? (
        <p className="px-4 py-5 text-sm text-slate-500">Noch keine Änderungen protokolliert.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr><th className="px-2 py-2 font-semibold sm:px-4">Datum / Uhrzeit</th><th className="px-2 py-2 font-semibold">Rolle</th><th className="px-2 py-2 font-semibold">Änderung</th><th className="hidden px-4 py-2 font-semibold sm:table-cell print:table-cell">Prüfsumme</th></tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id} className="border-t border-slate-100 align-top">
                  <td className="px-2 py-2 text-slate-600 sm:whitespace-nowrap sm:px-4">{fmtDateTime(a.ts)}</td>
                  <td className="px-2 py-2">{a.user && <span className="mr-1 block text-xs font-semibold text-slate-800 sm:whitespace-nowrap">{a.user}</span>}<RoleChip role={a.role} /></td>
                  <td className="px-2 py-2 text-slate-800 [overflow-wrap:anywhere]">{a.text}</td>
                  <td className="hidden whitespace-nowrap px-4 py-2 font-mono text-[10px] text-slate-500 sm:table-cell print:table-cell"><HashCell hash={a.hash} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Kompakte Historie in der rechten Spalte. */
export function AuditCompact({ type, id }: { type: AuditEntry['entityType']; id: string }) {
  const rows = useEntries(type, id);
  return (
    <Card title="Audit-Trail" icon={<LuHistory />} right={<span className="flex items-center gap-1 text-[11px] text-slate-500"><LuLock /> unveränderbar</span>}>
      {rows.length === 0 ? (
        <p className="text-xs text-slate-500">Noch keine Änderungen.</p>
      ) : (
        <ol className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
          {rows.slice(0, 6).map((a) => (
            <li key={a.id} className="border-l-2 border-brand-200 pl-3 text-xs">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">{fmtDateTime(a.ts)} {a.user && <b className="text-slate-700">{a.user}</b>} <RoleChip role={a.role} /></div>
              <div className="mt-0.5 text-slate-800">{a.text}</div>
            </li>
          ))}
        </ol>
      )}
      {rows.length > 6 && (
        <button type="button" className="mt-2 text-xs font-semibold text-brand-700 underline" onClick={() => document.getElementById('audit-full')?.scrollIntoView({ behavior: 'smooth' })}>
          Alle {rows.length} Einträge unten ansehen
        </button>
      )}
    </Card>
  );
}
