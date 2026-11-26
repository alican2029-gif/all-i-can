import type { AppState, Report8D } from '../types';
import { addDays } from './util';

/** Reichert die Beispiel-Reports mit den erweiterten 8D-Feldern an, damit alle Ansichten sofort lebendig sind. */
export function demoExtras(s: AppState): AppState {
  const patch: Record<string, Partial<Report8D>> = {
    r1: {
      title: 'Oberflächenkratzer am Profil', supplier: 'Eigenfertigung', sponsor: 'Leitung Produktion', startDate: addDays(-10),
      effort: [
        { id: 'e1', who: 'QM', what: 'Sortierung Charge, Analyse, 8D-Dokumentation', hours: 9 },
        { id: 'e2', who: 'Instandhaltung', what: 'Umrüstung Auflageschienen', hours: 6 },
        { id: 'e3', who: 'Produktion', what: 'Einschulung Schichtteams', hours: 4 },
      ],
      isNot: {
        was: { is: 'Kratzer auf der eloxierten Sichtfläche, Profil PX-24', not: 'Profile PX-30 (gleiche Anlage) ohne Kratzer', diff: 'Neue Auflageschienen am Ablagetisch nur bei PX-24', change: 'Umbau Ablagetisch vor 3 Wochen' },
        wo: { is: 'Am Ablagetisch nach dem Zuschnitt', not: 'Nicht nach Eloxal, nicht im Versand', diff: 'Kontakt mit Auflageschienen', change: 'Schienen ohne Kunststoffauflage' },
        wann: { is: 'Seit Charge WA-24-1187', not: 'Chargen davor fehlerfrei', diff: 'Reinigung nach Umbau nicht im Plan', change: 'Reinigungsplan RP-07 nicht angepasst' },
        wieviel: { is: '85 von 600 Stk. (14 %)', not: '0 Stk. bei Folgeaufträgen nach Abstellung', diff: '–', change: '–' },
      },
      d2Gap: 'SOLL: kratzerfreie Sichtfläche nach Lastenheft. IST: lineare Kratzer entlang der Auflage. Der Unterschied entsteht erst beim Ablegen – nicht im Eloxalprozess.',
      d3Effect: '100 %-Sortierung unter Prüflicht: alle 600 Stk. geprüft, 85 Stk. ausgesondert. Stichprobe an 5 Folgeaufträgen ohne Befund.',
      d3Risk: 'Zusätzlicher Prüfaufwand ca. 1,5 h/Auftrag; keine Nebenwirkung auf Liefertermin.',
      d4Tun: 'Sichtprüfung am Zuschnitt fand ohne Prüflicht statt – feine Kratzer wurden nicht erkannt.',
      d4Sua: 'Änderungsverfahren fordert keine Anpassung des Reinigungsplans bei Anlagenumbauten.',
      d4Sun: 'Prüfanweisung legt keine Beleuchtungsstärke für die Sichtprüfung fest.',
      decision: {
        goal: 'Abstellmaßnahme gegen Kratzer am Ablagetisch', variants: ['POM-Auflage', 'Filzauflage', 'Schutzfolie je Teil'],
        must: [{ text: 'Keine Beschädigung der Sichtfläche', ok: [true, true, true] }, { text: 'Umsetzung innerhalb 2 Wochen', ok: [true, true, false] }, { text: 'Reinigbar im laufenden Betrieb', ok: [true, false, true] }],
        soll: [
          { text: 'Investitionskosten gering', weight: 6, scores: [8, 9, 4] }, { text: 'Standzeit', weight: 8, scores: [9, 4, 6] },
          { text: 'Einfacher Wechsel / Reinigung', weight: 7, scores: [8, 5, 7] }, { text: 'Geringer Zusatzaufwand pro Teil', weight: 9, scores: [10, 9, 3] },
        ],
      },
      d6Lifted: true,
      d7Checks: {
        fmea: { state: 'erledigt', note: 'Zeile „Ablegen am Ablagetisch“ aktualisiert', owner: 'A. Beispiel' },
        prozess: { state: 'erledigt', note: 'Reinigungsplan RP-07 ergänzt', owner: 'K. Schablone' },
        fehlermatrix: { state: 'erledigt', note: '', owner: 'A. Beispiel' },
        pruef: { state: 'erledigt', note: 'Prüflicht min. 1000 Lux festgelegt', owner: 'A. Beispiel' },
        transfer: { state: 'in_arbeit', note: 'Übertragung auf Ablagetische Linie 2 und 3', owner: 'M. Muster' },
      },
      reviewPartner: 'Leitung Produktion', d8Understood: true, d8Effective: true, d8Comment: 'Sehr gute Zusammenarbeit zwischen Produktion, Instandhaltung und QM.',
    },
    r2: {
      title: 'Maßabweichung Stanzteil', supplier: 'Eigenfertigung', sponsor: 'Leitung Werkzeugbau', startDate: addDays(-4),
      effort: [{ id: 'e4', who: 'QM', what: 'Messreihe, Analyse', hours: 5 }, { id: 'e5', who: 'Werkzeugbau', what: 'Werkzeug zerlegen und prüfen', hours: 8 }],
      isNot: {
        was: { is: 'Lochabstand 42,18 mm statt 42,00 ±0,10', not: 'Außenmaße i. O.', diff: 'Nur Lochbild betroffen', change: 'Werkzeug C1-01 seit 280.000 Hüben ohne Wartung' },
        wo: { is: 'Stanzerei, Werkzeug C1-01', not: 'Werkzeug C2-01 i. O.', diff: 'Führungsleisten verschlissen', change: '' },
        wann: { is: 'Seit Coil C-2291, steigender Trend', not: 'Davor i. O.', diff: '', change: '' },
        wieviel: { is: '6 von 20 geprüften Teilen, Los 1200 Stk.', not: '', diff: '', change: '' },
      },
      d2Gap: 'SOLL 42,00 ±0,10 mm. IST 42,18 mm bei 30 % der Stichprobe.',
      d3Effect: '100 %-Prüfung mit Prüflehre: keine fehlerhaften Teile im Versand.', d3Risk: 'Prüfaufwand 2 h je Los.',
      d4Tun: 'Stichprobe alle 2 h reichte bei schleichendem Verschleiß nicht aus.', d4Sua: 'Wartungsplan kennt nur Zeitintervalle, keine Hubzahl.', d4Sun: '',
      reviewPartner: '',
    },
  };
  return { ...s, reports: s.reports.map((r) => (patch[r.id] ? { ...r, ...patch[r.id] } : r)) };
}
