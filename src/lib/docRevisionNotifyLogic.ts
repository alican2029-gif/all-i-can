// Benachrichtigung bei neuer Dokument-Revision (QMS-Ausbau Paket 1.1, Entscheidung 6) – reine Logik, auch unter `node --test`.
// Gleiche Regeln wie notify_due_doc_revisions in der Datenbank (supabase/migrations/*_dokument_revision_benachrichtigung.sql):
//   · Neue gültige Fassung, Frist (14 Tage nach „gültig ab“, wie readDue in dokLogic.ts) läuft noch: Glocke für alle, die noch bestätigen müssen – nie eine Mail.
//   · Frist abgelaufen (höchstens 14 Tage lang): Erinnerung „Lesebestätigung überfällig“ – nur diese kann eine Mail auslösen; sie erledigt die Glocke.
//   · Fassungen, die vor mehr als 28 Tagen gültig wurden, melden nichts (keine Flut beim ersten Einschalten).
export const DOC_REV_WINDOW_DAYS = 28;
export const DOC_READ_DUE_DAYS = 14;
export const DOC_LATE_WINDOW_DAYS = 14;

/** Eine gültige Fassung samt den Konten, die sie noch bestätigen müssen (aus dokLogic.readerRows, ohne Mitarbeitende ohne Konto) */
export interface DocRevFact { docId: string; nr: string; title: string; rev: number; validFrom: string | null; pendingUserIds: string[] }
export interface DocRevReminder {
  kind: 'info'; refType: 'dokument'; refId: string; dedupeKey: string; link: string; title: string; body: string;
  phase: 'neu' | 'frist'; userIds: string[];
}
export const docRevDedupe = (phase: 'neu' | 'frist', docId: string, rev: number) => `${phase === 'neu' ? 'dokrev' : 'dokfrist'}:${docId}:${rev}`;

const dmy = (iso: string) => iso.slice(0, 10).split('-').reverse().join('.');
const addDays = (iso: string, n: number) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, d + n)); return t.toISOString().slice(0, 10); };

export function docRevisionReminders(facts: DocRevFact[], today: string): DocRevReminder[] {
  const out: DocRevReminder[] = [];
  for (const f of facts) {
    if (!f.validFrom || !f.pendingUserIds.length || f.validFrom < addDays(today, -DOC_REV_WINDOW_DAYS)) continue;
    const due = addDays(f.validFrom, DOC_READ_DUE_DAYS);
    const base = { kind: 'info' as const, refType: 'dokument' as const, refId: f.docId, link: `/dokumente/${f.docId}`, userIds: [...f.pendingUserIds] };
    if (due >= today) {
      out.push({ ...base, phase: 'neu', dedupeKey: docRevDedupe('neu', f.docId, f.rev), title: `Neue Fassung: ${f.nr} ${f.title}`.slice(0, 120),
        body: `Rev. ${f.rev} gilt seit ${dmy(f.validFrom)}. Bitte lesen und bestätigen (Frist ${dmy(due)}).`.slice(0, 500) });
    } else if (due >= addDays(today, -DOC_LATE_WINDOW_DAYS)) {
      out.push({ ...base, phase: 'frist', dedupeKey: docRevDedupe('frist', f.docId, f.rev), title: `Lesebestätigung überfällig: ${f.nr} ${f.title}`.slice(0, 120),
        body: `Rev. ${f.rev} gilt seit ${dmy(f.validFrom)}, die Frist ${dmy(due)} ist abgelaufen. Bitte jetzt lesen und bestätigen.`.slice(0, 500) });
    }
  }
  return out;
}

/** Mail-Status einer neuen Benachrichtigung: die Glocke zur neuen Fassung nie per Mail, nur die überfällige Lesebestätigung (wenn Mail an ist) */
export const docRevMailStatus = (phase: 'neu' | 'frist', mailOn: boolean): 'aus' | 'offen' => (phase === 'frist' && mailOn ? 'offen' : 'aus');

/** Besteht der Anlass einer früheren Benachrichtigung für diese Person noch? (Fassung gültig und von ihr noch nicht bestätigt; sonst erledigt, offene Mail entfällt) */
export function docRevNoteOpen(facts: DocRevFact[], dedupeKey: string, userId: string): boolean {
  return facts.some((f) => (dedupeKey === docRevDedupe('neu', f.docId, f.rev) || dedupeKey === docRevDedupe('frist', f.docId, f.rev)) && f.pendingUserIds.includes(userId));
}
