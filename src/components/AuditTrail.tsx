import { useState } from 'react';
import { LuCopy, LuHistory, LuLock } from 'react-icons/lu';
import { ROLE_LABEL, type AuditEntry } from '../types';
import { auditForDoc, useStore } from '../lib/store';
import { fmtDateTime } from '../lib/util';
import { Btn } from './ui';
import { Drawer } from './Drawer';
import { toast } from '../lib/toast';
import { formatAuditText } from '../lib/auditFormatLogic';
import { AREA_LABEL, type Area } from '../lib/perm';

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
export function useEntries(type: AuditEntry['entityType'], id: string) {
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

/** Anzeigename eines Schalters (Modul oder Teilfunktion) für den lesbaren Verlauf; unbekannte Schlüssel bleiben mit Rohnamen stehen */
const EXTRA_FLAG: Record<string, string> = { pruef_lager: 'Prüflager', zeugnis: 'Zeugnisprüfung', erstpruefung: 'Erstprüfung interner Meldungen', ai_live_content: 'KI darf Live-Inhalte auswerten', ai_asset_chat: 'Anlagen-KI am Tablet' };
const flagLabel = (k: string) => AREA_LABEL[k as Area] ?? EXTRA_FLAG[k];

/** Ein Eintrag im Verlauf: Zeit, Person, Rolle, lesbare Zeilen, Prüfsumme (die gespeicherten Daten bleiben unverändert) */
function VerlaufEntry({ a }: { a: AuditEntry }) {
  const lines = formatAuditText(a.text, flagLabel);
  return (
    <li className="border-l-2 border-brand-200 pl-3" data-testid="verlauf-entry">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">{fmtDateTime(a.ts)} {a.user && <b className="text-slate-800">{a.user}</b>} <RoleChip role={a.role} /></div>
      <div className="mt-1 space-y-0.5 text-sm text-slate-900 [overflow-wrap:anywhere]">{lines.map((l, i) => <p key={i}>{l}</p>)}</div>
      {a.hash && <div className="mt-1 font-mono text-[11px] text-slate-500"><HashCell hash={a.hash} /></div>}
    </li>
  );
}

/** Verlauf als ruhiges Seitenpanel: am Handy vollbreit, ab Tablet schmal rechts ohne die Seite abzudunkeln */
export function VerlaufDrawer({ type, id, onClose }: { type: AuditEntry['entityType']; id: string; onClose: () => void }) {
  const rows = useEntries(type, id);
  return (
    <Drawer label="Verlauf" onClose={onClose} panel testId="verlauf-drawer">
      <div className="px-5 pb-8 pt-4">
        <h2 className="flex items-center gap-2 pr-12 text-lg font-semibold text-slate-900"><LuHistory aria-hidden /> Verlauf</h2>
        <p className="mt-1 flex items-center gap-1 text-xs text-slate-600"><LuLock aria-hidden /> Unveränderbar protokolliert · {rows.length} {rows.length === 1 ? 'Eintrag' : 'Einträge'}</p>
        {rows.length === 0 ? <p className="mt-6 text-sm text-slate-600">Noch keine Änderungen protokolliert.</p> : <ol className="mt-5 space-y-4">{rows.map((a) => <VerlaufEntry key={a.id} a={a} />)}</ol>}
      </div>
    </Drawer>
  );
}

/** Der einzige Einstieg in den Verlauf einer Ansicht (Seitenkopf bzw. Karte) */
export function VerlaufButton({ type, id, className }: { type: AuditEntry['entityType']; id: string; className?: string }) {
  const rows = useEntries(type, id);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Btn variant="secondary" icon={<LuHistory />} onClick={() => setOpen(true)} className={className} data-testid="verlauf-open" aria-haspopup="dialog">Verlauf{rows.length > 0 ? ` (${rows.length})` : ''}</Btn>
      {open && <VerlaufDrawer type={type} id={id} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Für Ansichten, die den Verlauf in der Seitenleiste führen: ein ruhiger Knopf statt einer zweiten Liste */
export function AuditCompact({ type, id }: { type: AuditEntry['entityType']; id: string }) {
  return <div className="no-print"><VerlaufButton type={type} id={id} className="w-full justify-center" /></div>;
}
