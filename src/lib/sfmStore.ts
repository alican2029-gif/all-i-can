// Aktionen Shopfloor-Meeting / offene Punkteliste. Jede Änderung über commit() → LocalStorage + Audit-Trail.
// Bereich „shopfloor“ auf Supabase (AP 1e): commit speichert die Feldänderungen, Schließen/Wiederöffnen, Besprechen und
// Meeting-Abschluss laufen zusätzlich über die RPCs (unten); den Audit-Trail schreibt dann die Datenbank.
import { SFM_CAT_LABEL, type ArticleRef, type Measure, type SfmMeeting, type SfmPoint } from '../types';
import { background, shopfloorCloud, type ShopfloorWriter } from './cloudWrite';
import { act, commit, getState, withoutLocalAudit } from './store';
import { me } from './pruefStore';
import { closeBlockers, lastClosedMeeting, sfmDue } from './sfmLogic';
import { clip, sha256, todayISO, uuid, addDays } from './util';
import { toast } from './toast';

const year = () => new Date().getFullYear();
const pad = (n: number) => String(n).padStart(3, '0');
const show = (v: unknown) => (v === true ? 'Ja' : v === false ? 'Nein' : v === null || v === undefined || v === '' ? '(leer)' : `„${clip(String(v), 48)}“`);
const setIn = <T extends { id: string }>(arr: T[], id: string, f: (x: T) => T) => arr.map((x) => (x.id === id ? f(x) : x));
const LBL: Partial<Record<keyof SfmPoint, string>> = {
  title: 'Thema', description: 'Beschreibung', area: 'Bereich', cat: 'Kategorie', prio: 'Priorität', article: 'Artikel / Auftrag', raisedBy: 'Eingebracht von',
  sofort: 'Sofortmaßnahme', sofortOwner: 'Sofort – Verantwortlich', sofortDue: 'Sofort – Frist', lang: 'Langfristmaßnahme', langOwner: 'Langfrist – Verantwortlich', langDue: 'Langfrist – Frist',
  langNotNeeded: 'Keine Langfristmaßnahme nötig, weil',
};
const fmt = (k: keyof SfmPoint, v: unknown) => (k === 'cat' ? SFM_CAT_LABEL[v as keyof typeof SFM_CAT_LABEL] : v);
const log = (p: Pick<SfmPoint, 'id' | 'nr'>, text: string) => ({ entityType: 'sfm' as const, entityId: p.id, ref: p.nr, text });

export type NewPoint = Pick<SfmPoint, 'title' | 'description' | 'area' | 'cat' | 'prio' | 'article'> & Partial<Pick<SfmPoint, 'articleRef' | 'defectId' | 'sofort' | 'sofortOwner' | 'sofortDue' | 'raisedBy'>>;

export const actS = {
  addPoint(p: NewPoint, meetingId?: string): SfmPoint {
    const s0 = getState();
    const n = (s0.counters.sfm ?? 0) + 1;
    const rec: SfmPoint = {
      id: uuid(), nr: `OP-${year()}-${pad(n)}`, createdAt: new Date().toISOString(), raisedBy: p.raisedBy || me(), area: p.area, cat: p.cat, prio: p.prio,
      title: p.title.trim(), description: p.description.trim(), article: p.article.trim(), ...(p.articleRef && p.article.trim() ? { articleRef: p.articleRef } : {}), defectId: p.defectId ?? null,
      sofort: p.sofort ?? '', sofortOwner: p.sofortOwner ?? '', sofortDue: p.sofortDue ?? (p.sofort ? addDays(1) : ''), sofortDone: false,
      lang: '', langOwner: '', langDue: '', measureId: null, langNotNeeded: '', analysisId: null, closedAt: null, closeNote: '', meetings: meetingId ? [meetingId] : [],
    };
    const d = rec.defectId ? s0.defects.find((x) => x.id === rec.defectId) : undefined;
    commit((s) => ({ ...s, sfmPoints: [rec, ...s.sfmPoints], counters: { ...s.counters, sfm: n } }), [
      log(rec, `Punkt in OPL aufgenommen: ${show(rec.title)} – ${rec.area}, ${SFM_CAT_LABEL[rec.cat]}, Prio ${rec.prio}${d ? ` (aus Fehlermeldung ${d.nr} übernommen)` : ''}${meetingId ? ' – im Meeting eingebracht' : ''}`),
      ...(d ? [{ entityType: 'defect' as const, entityId: d.id, ref: d.nr, text: `In Shopfloor-OPL übernommen als ${rec.nr}` }] : []),
    ]);
    return rec;
  },

  update(id: string, patch: Partial<Pick<SfmPoint, 'title' | 'description' | 'area' | 'cat' | 'prio' | 'article' | 'articleRef' | 'raisedBy' | 'sofort' | 'sofortOwner' | 'sofortDue' | 'lang' | 'langOwner' | 'langDue' | 'langNotNeeded'>>) {
    const old = getState().sfmPoints.find((x) => x.id === id);
    if (!old || old.closedAt) return;
    const lines = (Object.keys(patch) as (keyof typeof patch)[]).filter((k) => k !== 'articleRef' && (old[k] ?? '') !== (patch[k] ?? '')).map((k) => `${LBL[k] ?? k}: ${show(fmt(k, old[k]))} → ${show(fmt(k, patch[k]))}`);
    if (!lines.length) return;
    // Eine bereits ins Cockpit übergebene Langfristmaßnahme wird mitgezogen (keine Doppelpflege)
    const m = old.measureId ? getState().measures.find((x) => x.id === old.measureId) : undefined;
    const mp: Partial<Measure> = {};
    if (m && patch.lang !== undefined && patch.lang.trim()) mp.title = patch.lang.trim();
    if (m && patch.langOwner !== undefined && patch.langOwner.trim()) mp.owner = patch.langOwner.trim();
    if (m && patch.langDue) mp.due = patch.langDue;
    commit((s) => ({ ...s, sfmPoints: setIn(s.sfmPoints, id, (x) => ({ ...x, ...patch, sofortDue: patch.sofort && !x.sofortDue && !patch.sofortDue ? addDays(1) : patch.sofortDue ?? x.sofortDue })), measures: m && Object.keys(mp).length ? setIn(s.measures, m.id, (x) => ({ ...x, ...mp })) : s.measures }),
      lines.map((t) => log(old, t + (m && Object.keys(mp).length && /Langfrist/.test(t) ? ' (Maßnahmen-Cockpit aktualisiert)' : ''))));
  },

  toggleSofort(id: string) {
    const old = getState().sfmPoints.find((x) => x.id === id);
    if (!old || old.closedAt || !old.sofort.trim()) return;
    commit((s) => ({ ...s, sfmPoints: setIn(s.sfmPoints, id, (x) => ({ ...x, sofortDone: !x.sofortDone })) }), log(old, `Sofortmaßnahme ${old.sofortDone ? 'wieder offen' : 'erledigt'}: ${show(old.sofort)}`));
  },

  /** Langfristmaßnahme ins Maßnahmen-Cockpit übergeben (Poka-Yoke: Text, Verantwortlicher, Frist) */
  pushLang(id: string): boolean {
    const p = getState().sfmPoints.find((x) => x.id === id);
    if (!p || p.closedAt || p.measureId) return false;
    if (!p.lang.trim() || !p.langOwner.trim() || !p.langDue) { toast('Für das Cockpit braucht die Langfristmaßnahme Text, Verantwortlichen und Frist.', 'warn'); return false; }
    const m: Measure = { id: uuid(), title: p.lang.trim(), owner: p.langOwner.trim(), due: p.langDue, done: false, doneAt: null, refType: 'sfm', refId: p.id, phase: 'Shopfloor', createdAt: new Date().toISOString() };
    commit((s) => ({ ...s, measures: [...s.measures, m], sfmPoints: setIn(s.sfmPoints, id, (x) => ({ ...x, measureId: m.id, langNotNeeded: '' })) }),
      log(p, `Langfristmaßnahme ins Maßnahmen-Cockpit übergeben: ${show(m.title)} – ${m.owner}, Frist ${m.due}`));
    toast('Langfristmaßnahme steht jetzt im Maßnahmen-Cockpit (mit Eskalation bei Überfälligkeit).');
    return true;
  },

  close(id: string, note: string): boolean {
    const s0 = getState();
    const p = s0.sfmPoints.find((x) => x.id === id);
    if (!p || p.closedAt) return false;
    const b = closeBlockers(p, s0.measures);
    if (b.length) { toast('Noch nicht schließbar: ' + b.join(' · '), 'warn'); return false; }
    commit((s) => ({ ...s, sfmPoints: setIn(s.sfmPoints, id, (x) => ({ ...x, closedAt: new Date().toISOString(), closeNote: note.trim() })) }), log(p, `Punkt geschlossen – Wirksamkeit bestätigt${note.trim() ? `: ${show(note)}` : ''}`));
    return true;
  },

  reopen(id: string, reason: string) {
    const p = getState().sfmPoints.find((x) => x.id === id);
    if (!p || !p.closedAt || !reason.trim()) return;
    commit((s) => ({ ...s, sfmPoints: setIn(s.sfmPoints, id, (x) => ({ ...x, closedAt: null, closeNote: '' })) }), log(p, `Wieder geöffnet – Grund: ${show(reason)}`));
  },

  /** Eskalation in die Problemlösung: fehlt eine Fehlermeldung, wird sie aus dem Punkt erzeugt (keine Doppelerfassung). */
  escalate(id: string, data: { article: string; articleRef?: ArticleRef; errorType: string; location: string }): string | null {
    const s0 = getState();
    const p = s0.sfmPoints.find((x) => x.id === id);
    if (!p || p.analysisId) return null;
    let defectId = p.defectId;
    if (!defectId) {
      const d = act.addDefect({
        article: data.article, ...(data.articleRef ? { articleRef: data.articleRef } : {}), batch: p.nr, errorType: data.errorType, location: data.location, blocked: p.sofort.toLowerCase().includes('sperr') ? true : false, qty: null,
        description: `${p.title}${p.description ? ' – ' + p.description : ''}${p.sofort ? `\nSofortmaßnahme (Shopfloor): ${p.sofort}` : ''}`, photos: [], origin: 'intern',
      });
      defectId = d.id;
    }
    const a = act.startAnalysis(defectId);
    commit((s) => ({ ...s, sfmPoints: setIn(s.sfmPoints, id, (x) => ({ ...x, defectId, analysisId: a.id })) }), log(p, `Eskaliert in die Ursachenanalyse ${a.nr} (5W & Ishikawa → 8D)`));
    return a.id;
  },

  // ---------- Meeting ----------
  startMeeting(teams: string[]): SfmMeeting {
    const s0 = getState();
    const running = s0.sfmMeetings.find((m) => !m.closedAt);
    if (running) return running;
    const n = (s0.counters.sfmMeeting ?? 0) + 1;
    const m: SfmMeeting = { id: uuid(), nr: `SFM-${year()}-${pad(n)}`, startedAt: new Date().toISOString(), closedAt: null, moderator: me(), teams, notes: '', discussed: [], summary: null, hash: '' };
    commit((s) => ({ ...s, sfmMeetings: [m, ...s.sfmMeetings], counters: { ...s.counters, sfmMeeting: n } }), { entityType: 'sfm', entityId: m.id, ref: m.nr, text: `Shopfloor-Meeting gestartet – Moderation ${m.moderator}, Teams: ${teams.join(', ') || '–'}` });
    return m;
  },

  setTeams(mid: string, teams: string[]) {
    const m = getState().sfmMeetings.find((x) => x.id === mid);
    if (!m || m.closedAt) return;
    commit((s) => ({ ...s, sfmMeetings: setIn(s.sfmMeetings, mid, (x) => ({ ...x, teams })) }));
  },

  setNotes(mid: string, notes: string) {
    const m = getState().sfmMeetings.find((x) => x.id === mid);
    if (!m || m.closedAt || m.notes === notes) return;
    commit((s) => ({ ...s, sfmMeetings: setIn(s.sfmMeetings, mid, (x) => ({ ...x, notes })) }), { entityType: 'sfm', entityId: mid, ref: m.nr, text: `Notizen: ${show(notes)}` });
  },

  discuss(mid: string, pid: string, decision: string) {
    const s0 = getState();
    const m = s0.sfmMeetings.find((x) => x.id === mid);
    const p = s0.sfmPoints.find((x) => x.id === pid);
    if (!m || m.closedAt || !p) return;
    const entry = { pointId: p.id, nr: p.nr, title: p.title, decision: decision.trim() || 'Status besprochen', at: new Date().toISOString() };
    commit((s) => ({
      ...s,
      sfmMeetings: setIn(s.sfmMeetings, mid, (x) => ({ ...x, discussed: [...x.discussed.filter((d) => d.pointId !== pid), entry] })),
      sfmPoints: setIn(s.sfmPoints, pid, (x) => ({ ...x, meetings: x.meetings.includes(mid) ? x.meetings : [...x.meetings, mid] })),
    }), [log(p, `Im Meeting ${m.nr} besprochen: ${show(entry.decision)}`)]);
  },

  closeMeeting(mid: string) {
    const s0 = getState();
    const m = s0.sfmMeetings.find((x) => x.id === mid);
    if (!m || m.closedAt) return;
    const since = lastClosedMeeting(s0.sfmMeetings)?.closedAt ?? '';
    const open = s0.sfmPoints.filter((p) => !p.closedAt);
    const summary = {
      open: open.length, overdue: open.filter((p) => sfmDue(p, s0.measures).late).length,
      newPoints: s0.sfmPoints.filter((p) => p.createdAt > (since || m.startedAt)).length,
      closed: s0.sfmPoints.filter((p) => p.closedAt && p.closedAt >= m.startedAt).length,
    };
    const closedAt = new Date().toISOString();
    const hash = sha256(JSON.stringify({ nr: m.nr, startedAt: m.startedAt, closedAt, moderator: m.moderator, teams: m.teams, notes: m.notes, discussed: m.discussed, summary }));
    commit((s) => ({ ...s, sfmMeetings: setIn(s.sfmMeetings, mid, (x) => ({ ...x, closedAt, summary, hash })) }),
      { entityType: 'sfm', entityId: mid, ref: m.nr, text: `Meeting abgeschlossen – ${m.discussed.length} Punkte besprochen, ${summary.open} offen, ${summary.overdue} überfällig · SHA-256 ${hash.slice(0, 16)}…` });
  },
};

// ---------- Supabase-Modus ----------
// Ohne lokale Audit-Einträge (sfm, und 'defect' beim Übernehmen einer Meldung); hat die Aktion etwas geändert, folgt die RPC.
const CLOUD_TYPES = new Set(['sfm', 'defect']);
type ActFn = (...args: unknown[]) => unknown;
const SFM_RPC: Partial<Record<keyof typeof actS, (w: ShopfloorWriter, args: unknown[]) => Promise<void>>> = {
  close: (w, a) => w.close(a[0] as string, a[1] as string),
  reopen: (w, a) => w.reopen(a[0] as string, a[1] as string),
  discuss: (w, a) => w.discuss(a[0] as string, a[1] as string, a[2] as string),
  closeMeeting: (w, a) => {
    const m = getState().sfmMeetings.find((x) => x.id === a[0]);
    return m?.summary ? w.closeMeeting(m.id, m.summary) : Promise.resolve();
  },
};
for (const k of Object.keys(actS) as (keyof typeof actS)[]) {
  const f = actS[k] as unknown as ActFn;
  const after = SFM_RPC[k];
  (actS as unknown as Record<string, ActFn>)[k] = (...args: unknown[]) => {
    const w = shopfloorCloud();
    if (!w) return f.apply(actS, args);
    const before = getState();
    const res = withoutLocalAudit(CLOUD_TYPES, () => f.apply(actS, args));
    if (after && getState() !== before) background(after(w, args));
    return res;
  };
}

export const todayKey = todayISO;
