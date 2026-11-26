// Beispieldaten Shopfloor-Meeting: realistische OPL-Punkte aus einer allgemeinen Gehäuse- und Baugruppenfertigung (fiktive Muster Fertigung GmbH).
import type { AppState, Measure, SfmMeeting, SfmPoint } from '../types';
import { addDays, sha256 } from './util';

const year = new Date().getFullYear();
const ago = (d: number, h = 8, min = 30) => { const x = new Date(); x.setDate(x.getDate() - d); x.setHours(h, min, 0, 0); return x.toISOString(); };

function pt(n: number, p: Partial<SfmPoint>): SfmPoint {
  return {
    id: `sfm${n}`, nr: `OP-${year}-${String(n).padStart(3, '0')}`, createdAt: ago(3), raisedBy: 'A. Exempel (Montage)', area: 'Montage', cat: 'Q', prio: 'B', title: '', description: '', article: '', defectId: null,
    sofort: '', sofortOwner: '', sofortDue: '', sofortDone: false, lang: '', langOwner: '', langDue: '', measureId: null, langNotNeeded: '', analysisId: null, closedAt: null, closeNote: '', meetings: [], ...p,
  };
}
const ms = (id: string, refId: string, title: string, owner: string, due: string, done = false): Measure => ({ id, title, owner, due, done, doneAt: done ? addDays(-2) : null, refType: 'sfm', refId, phase: 'Shopfloor', createdAt: ago(10) });

export function seedSfm(): { points: SfmPoint[]; meetings: SfmMeeting[]; measures: Measure[] } {
  const points: SfmPoint[] = [
    pt(1, { createdAt: ago(6), area: 'Montage', cat: 'Q', prio: 'A', title: 'Deckeldichtung am Getriebegehäuse verdreht eingelegt', description: 'Linie 2, Getriebegehäuse GG-200: seit Montag 7 Stück in der Endkontrolle aufgefallen. Einlegehilfe ist verbogen.', article: 'Getriebegehäuse GG-200',
      sofort: 'Einlegehilfe getauscht, Sichtprüfung Dichtungssitz an jedem Gehäuse durch Werker vor Übergabe', sofortOwner: 'A. Exempel (Montage)', sofortDue: addDays(-5), sofortDone: true,
      lang: 'Einlegehilfe als Lehre mit Verdrehschutz (Poka-Yoke) konstruieren', langOwner: 'M. Muster (Technik)', langDue: addDays(9), measureId: 'msfm1', meetings: ['sfmm1', 'sfmm2'] }),
    pt(2, { createdAt: ago(5), raisedBy: 'R. Fiktiv (Stanzerei)', area: 'Stanzerei', cat: 'A', prio: 'A', title: 'Stanzpresse P3: Stempelbruch – 2× diese Woche', description: 'Stempel Lochbild Klemmclip K-4 gebrochen, je ca. 3 h Stillstand. Ersatzstempel nur noch einer am Lager.', article: 'Stanzteil Halteklammer K-4',
      sofort: 'Ersatzstempel eingebaut, 2 Stempel beim Werkzeugbau nachbestellt (Eilauftrag)', sofortOwner: 'F. Normal (Instandhaltung)', sofortDue: addDays(-4), sofortDone: true,
      lang: 'Stempelstandzeit erfassen und Wechselintervall im Wartungsplan festlegen', langOwner: 'F. Normal (Instandhaltung)', langDue: addDays(-3), measureId: 'msfm2', meetings: ['sfmm1', 'sfmm2'] }),
    pt(3, { createdAt: ago(4), raisedBy: 'L. Test (Beschichtung)', area: 'Beschichtung / Lackierung', cat: 'Q', prio: 'B', title: 'Farbtonabweichung RAL 7016 zwischen zwei Pulverchargen', description: 'Hitzeschutzbleche aus Charge 24-118 mit sichtbar dünnerer Beschichtung als Charge 24-102. Beim Kunden würden Mischlieferungen auffallen.', article: 'Hitzeschutzblech HB-80',
      sofort: 'Charge 24-118 sperren, keine Mischung der Chargen innerhalb eines Auftrags', sofortOwner: 'L. Test (Beschichtung)', sofortDue: addDays(-1), meetings: ['sfmm2'] }),
    pt(4, { createdAt: ago(0, 7, 10), raisedBy: 'D. Demo (Versand)', area: 'Verpackung / Versand', cat: 'L', prio: 'B', title: 'Kantenschutz für Langgut knapp – reicht noch 2 Tage', description: 'Lieferung vom Verpackungslieferanten verspätet, Disposition informiert.' }),
    pt(5, { createdAt: ago(9), raisedBy: 'P. Platzhalter (Zuschnitt)', area: 'Zuschnitt / Sägen', cat: 'S', prio: 'A', title: 'Späne am Boden bei Säge 2 – Rutschgefahr', description: 'Absaugung zieht Späne nicht vollständig ab, Boden rund um die Säge rutschig.',
      sofort: 'Bereich gereinigt, Reinigung 2× pro Schicht in Checkliste aufgenommen', sofortOwner: 'P. Platzhalter (Zuschnitt)', sofortDue: addDays(-8), sofortDone: true,
      lang: 'Absaugleistung Säge 2 prüfen, Absaughaube anpassen', langOwner: 'F. Normal (Instandhaltung)', langDue: addDays(12), measureId: 'msfm5', meetings: ['sfmm1', 'sfmm2'] }),
    pt(6, { createdAt: ago(0, 7, 40), raisedBy: 'A. Exempel (Montage)', area: 'Montage', cat: 'P', prio: 'C', title: 'Neue Mitarbeiter Linie 2 nicht am Drehmomentschrauber eingeschult', description: 'Zwei neue Kollegen seit Montag, Deckelverschraubung bisher nur durch Vorarbeiter.' }),
    pt(7, { createdAt: ago(48), raisedBy: 'R. Fiktiv (Stanzerei)', area: 'Stanzerei', cat: 'A', prio: 'A', title: 'Stanzpresse P3: Stempelbruch beim Klemmclip', description: 'Stempel nach ca. 40.000 Hub gebrochen, Stillstand halbe Schicht.', article: 'Stanzteil Halteklammer K-4',
      sofort: 'Ersatzstempel eingebaut, Erstteil nach Reparatur durch QS freigegeben', sofortOwner: 'F. Normal (Instandhaltung)', sofortDue: addDays(-47), sofortDone: true,
      lang: 'Stempelwerkstoff auf PM-Stahl umgestellt', langOwner: 'M. Muster (Technik)', langDue: addDays(-30), measureId: 'msfm7', closedAt: ago(28, 9), closeNote: '4 Wochen ohne Stempelbruch', meetings: [] }),
    pt(8, { createdAt: ago(35), area: 'Montage', cat: 'Q', prio: 'B', title: 'Halteklammern fehlen im Montageset Kabelbaum', description: 'Beim Kommissionieren der Sets werden Endkappen vergessen.', article: 'Montageset Kabelbaum KB-12',
      sofort: 'Sets vor Versand nachgezählt, fehlende Endkappen ergänzt', sofortOwner: 'D. Demo (Versand)', sofortDue: addDays(-34), sofortDone: true,
      lang: 'Set-Fach mit fester Stückzahl-Mulde (Poka-Yoke) eingeführt', langOwner: 'A. Exempel (Montage)', langDue: addDays(-20), measureId: 'msfm8', closedAt: ago(14, 9), closeNote: 'Keine Fehlmengen mehr in 2 Wochen', meetings: [] }),
  ];
  const measures = [
    ms('msfm1', 'sfm1', points[0].lang, points[0].langOwner, points[0].langDue),
    ms('msfm2', 'sfm2', points[1].lang, points[1].langOwner, points[1].langDue),
    ms('msfm5', 'sfm5', points[4].lang, points[4].langOwner, points[4].langDue),
    ms('msfm7', 'sfm7', points[6].lang, points[6].langOwner, points[6].langDue, true),
    ms('msfm8', 'sfm8', points[7].lang, points[7].langOwner, points[7].langDue, true),
  ];
  const meeting = (n: number, d: number, discussed: SfmMeeting['discussed'], summary: SfmMeeting['summary']): SfmMeeting => {
    const m = { id: `sfmm${n}`, nr: `SFM-${year}-${String(n).padStart(3, '0')}`, startedAt: ago(d, 8, 45), closedAt: ago(d, 9, 0), moderator: 'A. Beispiel (QS)', teams: ['Montage', 'Stanzerei', 'Zuschnitt', 'Beschichtung', 'Instandhaltung', 'QS'], notes: '', discussed, summary, hash: '' };
    return { ...m, hash: sha256(JSON.stringify(m)) };
  };
  const meetings = [
    meeting(2, 1, [
      { pointId: 'sfm3', nr: points[2].nr, title: points[2].title, decision: 'Charge sperren, Lieferant Pulver kontaktieren', at: ago(1, 8, 48) },
      { pointId: 'sfm2', nr: points[1].nr, title: points[1].title, decision: 'Wartungsplan bis Freitag – Normal', at: ago(1, 8, 52) },
      { pointId: 'sfm1', nr: points[0].nr, title: points[0].title, decision: 'Sichtprüfung wirkt, Lehre in Konstruktion', at: ago(1, 8, 55) },
      { pointId: 'sfm5', nr: points[4].nr, title: points[4].title, decision: 'Reinigung läuft, Absaugung nächste Woche', at: ago(1, 8, 58) },
    ], { open: 4, overdue: 0, newPoints: 1, closed: 0 }),
    meeting(1, 2, [
      { pointId: 'sfm2', nr: points[1].nr, title: points[1].title, decision: 'Eilauftrag Ersatzstempel', at: ago(2, 8, 50) },
      { pointId: 'sfm1', nr: points[0].nr, title: points[0].title, decision: 'Einlegehilfe getauscht', at: ago(2, 8, 53) },
      { pointId: 'sfm5', nr: points[4].nr, title: points[4].title, decision: 'Reinigung in Checkliste', at: ago(2, 8, 56) },
    ], { open: 3, overdue: 0, newPoints: 0, closed: 0 }),
  ];
  return { points, meetings, measures };
}

export function withSfm(s: AppState): AppState {
  if (Array.isArray(s.sfmPoints)) return { ...s, sfmMeetings: s.sfmMeetings ?? [] };
  const { points, meetings, measures } = seedSfm();
  return {
    ...s, sfmPoints: points, sfmMeetings: meetings,
    measures: [...s.measures, ...measures.filter((m) => !s.measures.some((x) => x.id === m.id))],
    counters: { ...s.counters, sfm: s.counters.sfm ?? points.length, sfmMeeting: s.counters.sfmMeeting ?? meetings.length },
  };
}
