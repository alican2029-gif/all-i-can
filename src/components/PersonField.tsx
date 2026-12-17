// Gemeinsames Personenfeld (Paket 3b): Freitext mit Vorschlägen aus Benutzerkonten und Mitarbeitenden (src/lib/people.ts).
// Unbekannte Namen werden gelb als „nicht in Benutzer-/Mitarbeiterliste“ markiert, ausgeschiedene grau. Gespeichert wird der Text.
import { useId, useMemo, useState } from 'react';
import { LuCircleMinus, LuTriangleAlert } from 'react-icons/lu';
import { useStore } from '../lib/store';
import { personOptions, personStatus } from '../lib/people';
import { TextField } from './ui';

const NOTE = {
  unbekannt: { cls: 'text-amber-700', icon: <LuTriangleAlert aria-hidden />, text: 'Name steht nicht in der Mitarbeiterliste – bitte Schreibweise prüfen.' },
  inaktiv: { cls: 'text-slate-500', icon: <LuCircleMinus aria-hidden />, text: 'Konto deaktiviert bzw. ausgeschieden' },
  leser: { cls: 'text-slate-500', icon: <LuCircleMinus aria-hidden />, text: 'Konto nur mit Leserecht – kann Aufgaben nicht abschließen' },
} as const;

export function PersonField({ label, value, onChange, onCommit, required, error, disabled, placeholder = 'Name …', hint, testId }: {
  label: string; value: string; onChange?: (v: string) => void; onCommit?: (v: string) => void;
  required?: boolean; error?: string | false | null; disabled?: boolean; placeholder?: string; hint?: string; testId?: string;
}) {
  const users = useStore((x) => x.users);
  const employees = useStore((x) => x.employees);
  const s = useMemo(() => ({ users, employees }), [users, employees]);
  const names = useMemo(() => personOptions(s).map((p) => p.name), [s]);
  const listId = useId();
  const [cur, setCur] = useState<string | null>(null);
  // Mit onChange ist das Feld gesteuert (value = Eingabe); nur mit onCommit zählt bis zum Verlassen die lokale Eingabe
  const shown = onChange ? value : cur ?? value;
  const st = personStatus(s, shown);
  const note = st === 'unbekannt' || st === 'inaktiv' || st === 'leser' ? NOTE[st] : null;
  return (
    <div data-testid={testId} data-person-status={st}>
      <TextField
        label={label} value={value} required={required} error={error} disabled={disabled} placeholder={placeholder} list={listId}
        hint={note || error ? undefined : hint}
        onChange={(v) => { setCur(v); onChange?.(v); }}
        onCommit={(v) => { setCur(null); onCommit?.(v.trim()); }}
      />
      <datalist id={listId}>{names.map((n) => <option key={n} value={n} />)}</datalist>
      {note && !error && <span className={`mt-1 flex items-center gap-1 text-[11px] font-semibold ${note.cls}`} data-testid={testId ? `${testId}-note` : undefined}>{note.icon} {note.text}</span>}
    </div>
  );
}

/** Hinweis unter einem vorhandenen Eingabefeld (gleiche Regeln wie PersonField) */
export function PersonNote({ name, testId }: { name: string; testId?: string }) {
  const users = useStore((x) => x.users);
  const employees = useStore((x) => x.employees);
  const st = personStatus({ users, employees }, name);
  if (st !== 'unbekannt' && st !== 'inaktiv' && st !== 'leser') return null;
  const n = NOTE[st];
  return <span className={`mt-1 flex items-center gap-1 text-[11px] font-semibold ${n.cls}`} data-testid={testId}>{n.icon} {n.text}</span>;
}

/** Vorschlagsliste für vorhandene, schmale Eingabefelder (z. B. Tabellenzellen): <input list={id}> + <PersonList id={id} /> */
export function PersonList({ id, extra = [] }: { id: string; extra?: string[] }) {
  const users = useStore((x) => x.users);
  const employees = useStore((x) => x.employees);
  const names = useMemo(() => [...personOptions({ users, employees }).map((p) => p.name), ...extra.filter(Boolean)], [users, employees, extra]);
  return <datalist id={id}>{names.map((n) => <option key={n} value={n} />)}</datalist>;
}
