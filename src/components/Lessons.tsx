// Lessons Learned (Paket 2.3): ruhige Karte in FMEA-Schritt 7 und gemeinsame Anzeige für die Druckansicht.
// Alle Punkte kommen deterministisch aus den Daten der FMEA (lessonsLogic.ts); das Team ergänzt nur kurze Praxishinweise.
import { useMemo, useState } from 'react';
import { LuBookmarkCheck, LuLock, LuPlus, LuRefreshCw, LuX } from 'react-icons/lu';
import type { FmeaDoc, FmeaLessonItem } from '../types';
import { act, useStore } from '../lib/store';
import { LESSON_GROUPS, MAX_NOTES, NOTE_MAX_LEN, cleanNotes, frozenLessonsOf, lessonsOfState, lessonsStale } from '../lib/lessonsLogic';
import { versionLabel } from '../lib/fmeaLogic';
import { cx, fmtDateTime } from '../lib/util';
import { toast } from '../lib/toast';
import { Btn, Card, Notice } from './ui';

/** Heutige Ableitung für eine FMEA aus dem Store */
export function useLiveLessons(docId: string) {
  const fmeaDocs = useStore((s) => s.fmeaDocs); const fmea = useStore((s) => s.fmea); const measures = useStore((s) => s.measures);
  const dokumente = useStore((s) => s.dokumente); const protocols = useStore((s) => s.protocols); const fmeaSources = useStore((s) => s.fmeaSources);
  return useMemo(() => lessonsOfState({ fmeaDocs, fmea, measures, dokumente, protocols, fmeaSources }, docId), [fmeaDocs, fmea, measures, dokumente, protocols, fmeaSources, docId]);
}

/** Was in Schritt 7 und im Druck zu sehen ist: eingefroren (freigegeben), Arbeitsstand (Entwurf, übernommen) oder Vorschau (noch nicht übernommen) */
export type LessonsView =
  | { mode: 'frozen'; items: FmeaLessonItem[]; notes: string[]; stand: string; rev: number }
  | { mode: 'stored'; items: FmeaLessonItem[]; notes: string[]; stand: string; stale: boolean }
  | { mode: 'preview'; items: FmeaLessonItem[]; notes: string[] }
  | { mode: 'none'; notes: string[] };

export function useLessonsView(doc: FmeaDoc): { view: LessonsView; live: ReturnType<typeof useLiveLessons> } {
  const live = useLiveLessons(doc.id);
  const stored = doc.scope?.lessonsLearned;
  const notes = cleanNotes(stored?.notes);
  const view = useMemo<LessonsView>(() => {
    if (doc.status === 'freigegeben') {
      const f = frozenLessonsOf(doc);
      return f ? { mode: 'frozen', items: f.items, notes: f.notes, stand: f.ts, rev: f.rev } : { mode: 'none', notes };
    }
    if (stored?.derivedAt) return { mode: 'stored', items: stored.items, notes, stand: stored.derivedAt, stale: !!live && lessonsStale(stored.items, live.items) };
    return { mode: 'preview', items: live?.items ?? [], notes };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, live]);
  return { view, live };
}

/** Gruppierte Punkte als ruhige Liste (Bildschirm) – ohne Tabelle */
export function LessonGroups({ items, print }: { items: FmeaLessonItem[]; print?: boolean }) {
  return (
    <div className={cx(print ? 'space-y-1' : 'space-y-4')}>
      {LESSON_GROUPS.map((g) => {
        const list = items.filter((i) => i.group === g.key);
        if (!list.length) return null;
        return (
          <section key={g.key} data-lesson-group={g.key} className={print ? 'avoid-break' : undefined}>
            <h4 className={cx('font-bold', print ? 'text-[10px]' : 'text-xs uppercase tracking-wide text-slate-600')} title={print ? undefined : g.hint}>{g.title}</h4>
            <ul className={cx('list-disc', print ? 'ml-4 text-[10px]' : 'mt-1.5 ml-5 space-y-1.5 text-sm text-slate-800')}>
              {list.map((i) => <li key={i.id} data-testid="lesson-item">{i.text}</li>)}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

export function LessonNotesList({ notes, print }: { notes: string[]; print?: boolean }) {
  if (!notes.length) return null;
  return (
    <ul className={cx('list-disc', print ? 'ml-4 text-[10px]' : 'ml-5 space-y-1.5 text-sm text-slate-800')}>
      {notes.map((n, i) => <li key={`${i}-${n}`} data-testid="lesson-note">{n}</li>)}
    </ul>
  );
}

export function LessonsCard({ id, doc, canEdit }: { id: string; doc: FmeaDoc; canEdit: boolean }) {
  const { view, live } = useLessonsView(doc);
  const [draft, setDraft] = useState('');
  const sc = doc.scope;
  const stored = sc.lessonsLearned;
  const notes = cleanNotes(stored?.notes);
  const save = (next: { derivedAt?: string; items?: FmeaLessonItem[]; notes?: string[] }, text: string) =>
    act.updateDoc(id, { scope: { ...sc, lessonsLearned: { derivedAt: next.derivedAt ?? stored?.derivedAt ?? '', items: next.items ?? stored?.items ?? [], notes: next.notes ?? notes } } }, text);
  const refresh = () => { if (!live) return; save({ derivedAt: new Date().toISOString(), items: live.items }, `Lessons Learned: Ableitung aktualisiert (${live.items.length} Punkte)`); toast('Ableitung aktualisiert.'); };
  const addNote = () => {
    const t = draft.trim().replace(/\s+/g, ' ').slice(0, NOTE_MAX_LEN);
    if (!t) return;
    if (notes.length >= MAX_NOTES) { toast(`Höchstens ${MAX_NOTES} Praxishinweise.`, 'warn'); return; }
    if (notes.some((n) => n.toLowerCase() === t.toLowerCase())) { toast('Diesen Hinweis gibt es schon.', 'warn'); return; }
    save({ notes: [...notes, t] }, `Lessons Learned: Praxishinweis ergänzt „${t.slice(0, 60)}“`); setDraft('');
  };
  const removeNote = (n: string) => save({ notes: notes.filter((x) => x !== n) }, `Lessons Learned: Praxishinweis entfernt „${n.slice(0, 60)}“`);
  const frozen = view.mode === 'frozen';
  const items = view.mode === 'none' ? [] : view.items;
  const shownNotes = view.notes;
  const stale = view.mode === 'stored' && view.stale;
  const upToDate = view.mode === 'stored' && !view.stale;

  return (
    <Card title="Lessons Learned" icon={<LuBookmarkCheck />} id="lessons"
      right={frozen ? <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700"><LuLock aria-hidden />bei Freigabe eingefroren</span>
        : view.mode === 'preview' ? <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-900">Vorschau</span> : undefined}>
      <div className="space-y-4" data-testid="lessons">
        <p className="text-xs text-slate-600">
          {frozen ? <>Stand der Freigabe {versionLabel(view.rev)} vom {fmtDateTime(view.stand)} – unveränderlich.</>
            : <>Aus den Daten dieser FMEA abgeleitet, jeder Punkt mit Bezug. Beim Freigeben wird der dann gültige Stand mit eingefroren.
              {view.mode === 'stored' && <> Zuletzt aktualisiert am {fmtDateTime(view.stand)}.</>}</>}
        </p>

        {view.mode === 'none' && <Notice kind="info">Zu dieser Freigabe wurden noch keine Lessons Learned eingefroren (Revision aus der Zeit davor). Sie werden mit der nächsten Revision erfasst; die freigegebene Fassung bleibt unverändert.</Notice>}
        {!frozen && live?.thin && live.thinText && <Notice kind="info"><span data-testid="lessons-thin">{live.thinText}</span></Notice>}
        {stale && <Notice kind="warn"><span data-testid="lessons-stale">Die Daten haben sich seit dem letzten Aktualisieren geändert. Mit „Ableitung aktualisieren“ wird der neue Stand übernommen.</span></Notice>}

        {items.length > 0 ? <LessonGroups items={items} /> : view.mode !== 'none' && !(live?.thin && live.thinText) && <p className="text-sm text-slate-600" data-testid="lessons-empty">Aus den bisherigen Daten ergibt sich noch kein Punkt.</p>}

        {!frozen && canEdit && (
          <div>
            <Btn small variant={upToDate ? 'secondary' : 'soft'} icon={<LuRefreshCw />} disabled={!live || upToDate} data-testid="lessons-refresh" onClick={refresh}>
              {view.mode === 'stored' ? 'Ableitung aktualisieren' : 'Ableitung übernehmen'}
            </Btn>
          </div>
        )}

        <section className="border-t border-slate-100 pt-3">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600">Was übernehmen wir fürs nächste Projekt?</h4>
          {shownNotes.length === 0 && <p className="mt-1.5 text-sm text-slate-600">{frozen || !canEdit ? 'Keine Praxishinweise festgehalten.' : 'Noch kein Praxishinweis – kurz und konkret, ein Gedanke je Hinweis.'}</p>}
          {!frozen && canEdit ? (
            <>
              {notes.length > 0 && (
                <ul className="mt-2 space-y-1.5">
                  {notes.map((n, i) => (
                    <li key={`${i}-${n}`} data-testid="lesson-note" className="flex items-start gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-800">
                      <span className="min-w-0 flex-1 break-words">{n}</span>
                      <button type="button" aria-label={`Praxishinweis entfernen: ${n.slice(0, 40)}`} onClick={() => removeNote(n)} className="shrink-0 rounded-full p-1 text-slate-500 hover:bg-red-50 hover:text-red-700"><LuX aria-hidden /></button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-2 flex flex-wrap items-end gap-2">
                <label className="block min-w-[220px] flex-1 text-xs font-semibold text-slate-700">Praxishinweis ergänzen
                  <input aria-label="Praxishinweis ergänzen" data-testid="lesson-note-input" value={draft} maxLength={NOTE_MAX_LEN} placeholder="z. B. Prüfmittel vor Serienstart mit Muster abstimmen"
                    onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addNote(); } }}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal" />
                </label>
                <Btn small variant="soft" icon={<LuPlus />} disabled={!draft.trim() || notes.length >= MAX_NOTES} data-testid="lesson-note-add" onClick={addNote}>Hinzufügen</Btn>
              </div>
              <p className="mt-1.5 text-xs text-slate-500">{notes.length}/{MAX_NOTES} Hinweise. Änderungen hier gehören zum Stand der FMEA: bestehende Team-Bestätigungen werden danach ungültig.</p>
            </>
          ) : <div className="mt-2"><LessonNotesList notes={shownNotes} /></div>}
        </section>
      </div>
    </Card>
  );
}

/** Druckansicht: eingefrorener Stand (freigegeben), sonst Arbeitsstand/Vorschau mit Kennzeichnung; ohne Daten nur ein Satz */
export function PrintLessons({ doc }: { doc: FmeaDoc }) {
  const { view } = useLessonsView(doc);
  const items = view.mode === 'none' ? [] : view.items;
  const label = view.mode === 'frozen' ? `eingefroren bei Freigabe ${versionLabel(view.rev)}, ${fmtDateTime(view.stand)}` : view.mode === 'stored' ? `Entwurfsstand vom ${fmtDateTime(view.stand)}` : view.mode === 'preview' ? 'Entwurfsstand (Vorschau, noch nicht übernommen)' : '';
  return (
    <section className="mb-3" data-testid="print-lessons">
      <h2 className="mb-1 border-b-2 border-brand-700 text-xs font-extrabold [break-after:avoid]">Lessons Learned{label ? <span className="ml-2 font-normal text-slate-600">· {label}</span> : null}</h2>
      {view.mode === 'none' ? <p className="text-slate-600">Für diese Freigabe wurden keine Lessons Learned eingefroren.</p>
        : !items.length && !view.notes.length ? <p className="text-slate-600">Aus den Daten ergibt sich noch kein Punkt.</p> : (
          <div className="space-y-1">
            <LessonGroups items={items} print />
            {view.notes.length > 0 && <div className="avoid-break"><h4 className="text-[10px] font-bold">Praxishinweise fürs nächste Projekt</h4><LessonNotesList notes={view.notes} print /></div>}
          </div>
        )}
    </section>
  );
}
