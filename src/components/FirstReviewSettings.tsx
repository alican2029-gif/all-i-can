// Paket 5.3a – Einstellungen der Abteilungs-Erstprüfung (Host/Administratoren): je Abteilung ein/aus mit Frist 10–14 Tage,
// dazu Mehrfach-Zuordnung Person ⇄ Abteilung (Entziehen statt Löschen). Karte erscheint nur, wenn der Firmenschalter „erstpruefung“ an ist.
import { useState } from 'react';
import { LuClipboardCheck, LuPlus } from 'react-icons/lu';
import { useStore } from '../lib/store';
import { actM, allDepartments, deptLabel } from '../lib/masterData';
import { DAYS_DEFAULT, DAYS_MAX, DAYS_MIN, clampDays } from '../lib/firstReviewLogic';
import { useReviewCtx } from '../lib/firstReviewStore';
import { displayName, fullName } from '../lib/auth';
import { fmtDate } from '../lib/util';
import { Btn, Card, SelectField } from './ui';

const TAP = 'tap !min-h-12 sm:!min-h-10';
const DAY_OPTS = Array.from({ length: DAYS_MAX - DAYS_MIN + 1 }, (_, i) => DAYS_MIN + i).map((n) => ({ value: String(n), label: `${n} Tage` }));

export function FirstReviewSettings() {
  const { flagOn } = useReviewCtx();
  const deps = useStore((s) => allDepartments(s)).filter((d) => d.active);
  const users = useStore((s) => s.users).filter((u) => u.active && u.kind !== 'device');
  const assigned = useStore((s) => s.personDepts ?? []);
  const [user, setUser] = useState('');
  const [dept, setDept] = useState('');
  if (!flagOn) return null;
  const nameOf = (id: string) => { const u = (users.length ? users : []).find((x) => x.id === id); return u ? fullName(u) : id; };
  const rows = [...assigned].sort((a, b) => Number(b.active) - Number(a.active) || a.dept.localeCompare(b.dept));
  return (
    <Card title="Abteilungs-Erstprüfung" icon={<LuClipboardCheck />}>
      <div data-testid="first-review-settings" className="space-y-4">
        <p className="text-xs text-slate-600">Interne Meldungen (ohne Sofort-Sperre) einer eingeschalteten Abteilung sehen zuerst nur der Melder, die Abteilung und das QM. Die Abteilung gibt frei oder schließt begründet. Kunden- und Lieferantenfälle laufen nie durch die Erstprüfung. Frist: {DAYS_MIN}–{DAYS_MAX} Tage (Standard {DAYS_DEFAULT}), danach geht ein Hinweis an das QM.</p>
        <ul className="divide-y divide-slate-100">
          {deps.map((d) => (
            <li key={d.code} className="flex flex-wrap items-center gap-3 py-2">
              <span className="min-w-[10rem] flex-1 text-sm"><span className="font-mono font-bold">{d.code}</span> · {d.name}</span>
              <label className="flex !min-h-12 items-center gap-2 text-sm sm:!min-h-10"><input type="checkbox" className="h-5 w-5" data-testid={`fr-on-${d.code}`} checked={!!d.firstReview} onChange={(e) => actM.setFirstReview(d.code, e.target.checked, clampDays(d.firstReviewDays))} /> Erstprüfung</label>
              <div className="w-32"><SelectField label="Frist" value={String(clampDays(d.firstReviewDays))} options={DAY_OPTS} disabled={!d.firstReview} onChange={(v) => actM.setFirstReview(d.code, true, Number(v))} /></div>
            </li>
          ))}
        </ul>
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Weitere Abteilungen je Person</h3>
          <p className="mb-2 text-xs text-slate-600">Die Hauptabteilung aus dem Benutzerkonto bleibt bestehen. Hier kommen weitere hinzu; Entziehen setzt das Gültig-bis-Datum, nichts wird gelöscht.</p>
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <SelectField label="Person" value={user} options={[...users.map((u) => ({ value: u.id, label: `${displayName(u)}${u.dept ? ` · ${u.dept}` : ''}` }))]} onChange={setUser} />
            <SelectField label="Abteilung" value={dept} options={[...deps.map((d) => ({ value: d.code, label: `${d.code} · ${d.name}` }))]} onChange={setDept} />
            <Btn icon={<LuPlus />} className={TAP} data-testid="fr-assign" disabled={!user || !dept} onClick={() => { actM.setPersonDept(user, dept, true); setUser(''); setDept(''); }}>Zuordnen</Btn>
          </div>
          {rows.length > 0 && (
            <ul className="mt-2 divide-y divide-slate-100 text-sm" data-testid="fr-assignments">
              {rows.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-2 py-1.5">
                  <span className="min-w-[10rem] flex-1"><b>{nameOf(a.userId)}</b> · {deptLabel(a.dept)} <span className="text-xs text-slate-600">{a.active ? `seit ${fmtDate(a.validFrom)}` : `entzogen${a.validTo ? ` am ${fmtDate(a.validTo)}` : ''}`}</span></span>
                  <Btn small variant="secondary" className={TAP} data-testid={`fr-toggle-${a.dept}`} onClick={() => actM.setPersonDept(a.userId, a.dept, !a.active)}>{a.active ? 'Entziehen' : 'Wieder zuordnen'}</Btn>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
}
