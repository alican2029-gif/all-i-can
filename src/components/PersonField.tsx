// Gemeinsames Personenfeld (Paket 3b): Freitext mit Vorschlägen aus Benutzerkonten und Mitarbeitenden (src/lib/people.ts).
// Unbekannte Namen werden gelb als „nicht in Benutzer-/Mitarbeiterliste“ markiert, ausgeschiedene grau. Gespeichert wird der Text.
import { useId, useMemo, useState } from 'react';
import { LuCircleMinus, LuTriangleAlert } from 'react-icons/lu';
import { useStore } from '../lib/store';
import { personOptions, personStatus } from '../lib/people';
import { useLoadIndex } from '../lib/loadIndex';
import { LOAD_NOTE, LOAD_NOTE_SHORT, hiddenAreaText, loadLine, pickRow } from '../lib/loadLogic';
import { commitValue } from '../lib/personInputLogic';
import { TextField } from './ui';

const NOTE = {
  unbekannt: { cls: 'text-amber-700', icon: <LuTriangleAlert aria-hidden />, text: 'Name steht nicht in der Mitarbeiterliste – bitte Schreibweise prüfen.' },
  inaktiv: { cls: 'text-slate-500', icon: <LuCircleMinus aria-hidden />, text: 'Konto deaktiviert bzw. ausgeschieden' },
  leser: { cls: 'text-slate-500', icon: <LuCircleMinus aria-hidden />, text: 'Konto nur mit Leserecht – kann Aufgaben nicht abschließen' },
} as const;

/**
 * Kurzzeile „4 offen, 1 überfällig · 3 Audit-Tage (Dez. 2026)“ unter dem Feld (Paket 5.2). Eigene Zahlen sieht jede Person; Zahlen anderer nur,
 * wer auch die Team-Übersicht sehen darf, und nur aus Bereichen, die die betrachtende Person selbst sehen darf (sonst nur „n Bereiche nicht sichtbar“).
 * Eigene Komponente, damit die Zählwerte nur dort berechnet werden, wo eine bekannte Person im Feld steht (einmal je Store-Stand, nicht je Tastendruck).
 */
function LoadLine({ name, periodDate, testId }: { name: string; periodDate?: string | null; testId?: string }) {
  const idx = useLoadIndex(periodDate);
  const pick = pickRow(idx, name);
  if (!pick) return null;
  const { row, mine } = pick;
  const hidden = !mine ? hiddenAreaText(idx.hidden) : '';
  return (
    <span className="mt-1 block text-xs text-slate-600" data-testid={testId ? `${testId}-load` : 'person-load'} title={LOAD_NOTE}>
      {loadLine(row, idx.ym)} · {LOAD_NOTE_SHORT}{hidden && <> · {hidden}</>}
    </span>
  );
}

export function PersonField({ label, value, onChange, onCommit, required, error, disabled, placeholder = 'Name …', hint, testId, load = true, periodDate }: {
  label: string; value: string; onChange?: (v: string) => void; onCommit?: (v: string) => void;
  required?: boolean; error?: string | false | null; disabled?: boolean; placeholder?: string; hint?: string; testId?: string;
  /** Last-Kurzzeile unter dem Feld (Standard an; aus z. B. bei Stellenbesetzung im Organigramm) */
  load?: boolean;
  /** Datum aus dem Vorgang (z. B. Termin): bestimmt den Monat der Audit-Tage; ohne Angabe der aktuelle Monat */
  periodDate?: string | null;
}) {
  const users = useStore((x) => x.users);
  const employees = useStore((x) => x.employees);
  const s = useMemo(() => ({ users, employees }), [users, employees]);
  const names = useMemo(() => personOptions(s).map((p) => p.name), [s]);
  const listId = useId();
  const [cur, setCur] = useState<string | null>(null);
  // Unfertiger Suchtext beim Verlassen: wird nicht gespeichert, nur angezeigt
  const [fragment, setFragment] = useState(false);
  // Mit onChange ist das Feld gesteuert (value = Eingabe); nur mit onCommit zählt bis zum Verlassen die lokale Eingabe
  const shown = onChange ? value : cur ?? value;
  const st = personStatus(s, shown);
  const note = st === 'unbekannt' || st === 'inaktiv' || st === 'leser' ? NOTE[st] : null;
  return (
    <div data-testid={testId} data-person-status={st}
      onKeyDown={(e) => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.target.blur(); }}>
      <TextField
        label={label} value={value} required={required} error={error} disabled={disabled} placeholder={placeholder} list={listId}
        hint={note || error ? undefined : hint}
        onChange={(v) => { setCur(v); setFragment(false); onChange?.(v); }}
        onCommit={(v) => {
          setCur(null);
          const c = commitValue(v, names);
          if (!c.save) { setFragment(true); return; }
          setFragment(false); onCommit?.(c.value);
        }}
      />
      <datalist id={listId}>{names.map((n) => <option key={n} value={n} />)}</datalist>
      {fragment && <span className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-amber-700" role="status" data-testid={testId ? `${testId}-fragment` : undefined}><LuTriangleAlert aria-hidden /> Nicht gespeichert – bitte einen Namen aus der Liste wählen oder den vollständigen Namen eingeben.</span>}
      {note && !error && <span className={`mt-1 flex items-center gap-1 text-[11px] font-semibold ${note.cls}`} data-testid={testId ? `${testId}-note` : undefined}>{note.icon} {note.text}</span>}
      {load && st === 'ok' && <LoadLine name={shown} periodDate={periodDate} testId={testId} />}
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
