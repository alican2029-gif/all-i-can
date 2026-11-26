import type { Analysis, AppState, AuditEntry, Defect, FmeaRow, IshikawaCause, Measure, Report8D, Role } from '../types';
import { M7 } from '../types';
import { addDays } from './util';
import { appendAudit, type AuditInput } from './audit';

type Kind = 'scratch' | 'stanz' | 'coating' | 'burr' | 'generic';

export function photoSvg(kind: Kind, n = 1): string {
  const bg = `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#cfd5db"/><stop offset="1" stop-color="#8f99a3"/></linearGradient></defs><rect width="640" height="420" fill="url(#g)"/>`;
  let body = '';
  if (kind === 'scratch') {
    body = `<rect x="40" y="150" width="560" height="120" rx="6" fill="#b9c1c9" stroke="#7b8590" stroke-width="3"/>` +
      Array.from({ length: 9 }, (_, i) => `<path d="M${90 + i * 38} ${170 + (i % 3) * 18} l${70 + (i % 4) * 14} ${22 - (i % 5) * 7}" stroke="#4a525a" stroke-width="${1.5 + (i % 3)}" opacity=".7" fill="none"/>`).join('') +
      `<path d="M60 160 H580" stroke="#fff" stroke-opacity=".6" stroke-width="3"/>`;
  } else if (kind === 'stanz') {
    body = `<rect x="90" y="110" width="460" height="200" rx="10" fill="#aab3bb" stroke="#69737d" stroke-width="3"/>` +
      `<circle cx="190" cy="210" r="26" fill="#3b434a"/><circle cx="${n % 2 ? 462 : 450}" cy="210" r="26" fill="#3b434a"/>` +
      `<path d="M190 300 V340 M452 300 V340 M190 330 H452" stroke="#c0392b" stroke-width="3" fill="none"/><text x="321" y="322" font-size="22" text-anchor="middle" fill="#c0392b" font-family="sans-serif">42,18 mm</text>`;
  } else if (kind === 'coating') {
    body = `<rect x="70" y="80" width="500" height="260" rx="14" fill="#3d4650" stroke="#232a30" stroke-width="3"/>` +
      Array.from({ length: 16 }, (_, i) => `<circle cx="${110 + (i * 97) % 430}" cy="${120 + (i * 53) % 200}" r="${5 + (i % 4) * 3}" fill="#59636d" stroke="#8a949e" stroke-width="1.5"/>`).join('');
  } else if (kind === 'burr') {
    body = `<path d="M80 300 L80 140 L560 140 L560 300 Z" fill="#b3bcc4" stroke="#6b757f" stroke-width="3"/><path d="M80 140 l8 -14 l8 14 l8 -12 l8 12 l8 -15 l8 15" stroke="#4a525a" stroke-width="3" fill="none"/>`;
  } else {
    body = `<rect x="110" y="120" width="420" height="180" rx="10" fill="#b0b8bf" stroke="#6b757f" stroke-width="3"/><circle cx="320" cy="210" r="40" fill="#8b949c"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420">${bg}${body}</svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

const ish = (o: Partial<Record<(typeof M7)[number], [string, boolean][]>>): Record<(typeof M7)[number], IshikawaCause[]> => {
  const r = {} as Record<(typeof M7)[number], IshikawaCause[]>;
  let i = 0;
  for (const c of M7) r[c] = (o[c] ?? []).map(([text, likely]) => ({ id: `ic${++i}${c[1]}`, text, likely }));
  return r;
};

export function seedState(): AppState {
  const year = new Date().getFullYear();
  const pad = (n: number) => String(n).padStart(3, '0');
  const iso = (daysAgo: number, h = 9, m = 15) => {
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    d.setHours(h, m, 0, 0);
    return d.toISOString();
  };

  const defects: Defect[] = [];
  const mk = (n: number, daysAgo: number, p: Partial<Defect>): Defect => {
    const d: Defect = {
      id: `d${n}`, nr: `F-${year}-${pad(n)}`, createdAt: iso(daysAgo), reporterRole: 'melder', reporter: 'M. Probe (Produktion)',
      article: '', batch: '', errorType: '', location: '', blocked: false, qty: null, description: '', photos: [], status: 'offen', ...p,
    };
    defects.push(d);
    return d;
  };

  // ---- 3 Praxisfälle ---------------------------------------------------------------
  mk(1, 12, {
    article: 'Alu-Profil AP-4020, eloxiert', batch: 'Auftrag 4500123 / Charge WA-24-1187', errorType: 'Oberflächenfehler (Kratzer)',
    location: 'Zuschnitt / Sägen', blocked: true, qty: 85, status: 'freigegeben', photos: [photoSvg('scratch'), photoSvg('scratch', 2)],
    description: 'Längskratzer (ca. 40–120 mm) auf der Sichtfläche der eloxierten Profile, tritt gehäuft an der Unterseite auf. Kratzer sind mit dem Fingernagel spürbar. Charge vollständig gesperrt.',
  });
  mk(2, 6, {
    article: 'Stanzteil Motorhalter MH-1 (Stahl 1.0330)', batch: 'Auftrag 4500187 / Coil C-2291', errorType: 'Maßabweichung',
    location: 'Stanzerei', blocked: true, qty: 1200, status: 'in_arbeit', reporterRole: 'bearbeiter', reporter: 'A. Beispiel (QM)', photos: [photoSvg('stanz')],
    description: 'Lochabstand 42,00 ±0,10 mm. Gemessen 42,18 mm an 6 von 20 geprüften Teilen (Stichprobe nach Erstteilfreigabe, Messschieber und Messmaschine bestätigt). Gesamte Lieferlos gesperrt.',
  });
  mk(3, 2, {
    article: 'Gehäuse GH-300, pulverbeschichtet RAL 7016', batch: 'Auftrag 4500201 / Pulver-Charge PL-5521', errorType: 'Beschichtungsfehler',
    location: 'Beschichtung / Lackierung', blocked: false, qty: 60, status: 'in_arbeit', photos: [photoSvg('coating')],
    description: 'Blasen und Kocher in der Pulverbeschichtung, vor allem an Kanten und Sicken. Schichtdicke streut stark (60–140 µm, Soll 70–100 µm). Betroffene Teile sind markiert und separiert.',
  });

  // ---- weitere Meldungen für ein aussagekräftiges Pareto ---------------------------
  const extra: [number, string, string, string, string, number][] = [
    [60, 'Alu-Profil AP-4020, eloxiert', 'Oberflächenfehler (Kratzer)', 'Verpackung / Versand', 'Auftrag 4499801', 24],
    [52, 'Alu-Profil AP-3010, natur', 'Oberflächenfehler (Kratzer)', 'Zuschnitt / Sägen', 'Auftrag 4499877', 40],
    [47, 'Getriebedeckel GD-220', 'Oberflächenfehler (Kratzer)', 'Montage', 'Auftrag 4499912', 12],
    [41, 'Abdeckung AB-75', 'Oberflächenfehler (Kratzer)', 'Endkontrolle', 'Auftrag 4499950', 9],
    [38, 'Stanzteil Motorhalter MH-1 (Stahl 1.0330)', 'Maßabweichung', 'Stanzerei', 'Auftrag 4499990', 150],
    [33, 'Winkel WK-45', 'Maßabweichung', 'Umformung', 'Auftrag 4500034', 35],
    [29, 'Gehäuse GH-300, pulverbeschichtet RAL 7016', 'Beschichtungsfehler', 'Beschichtung / Lackierung', 'Auftrag 4500050', 22],
    [24, 'Getriebegehäuse GG-120, KTL-beschichtet', 'Beschichtungsfehler', 'Kundenreklamation', 'Auftrag 4500071', 18],
    [20, 'Winkel WK-45', 'Grat / Kantenfehler', 'Stanzerei', 'Auftrag 4500092', 300],
    [17, 'Stanzteil Motorhalter MH-1 (Stahl 1.0330)', 'Grat / Kantenfehler', 'Stanzerei', 'Auftrag 4500103', 220],
    [15, 'Rahmen RA-900', 'Verformung / Verzug', 'Umformung', 'Auftrag 4500118', 6],
    [9, 'Alu-Profil AP-3010, natur', 'Verunreinigung', 'Wareneingang', 'Auftrag 4500160', 30],
    [4, 'Getriebedeckel GD-220', 'Falsche Kennzeichnung', 'Verpackung / Versand', 'Auftrag 4500195', 80],
    [3, 'Alu-Profil AP-4020, eloxiert', 'Oberflächenfehler (Kratzer)', 'Zuschnitt / Sägen', 'Auftrag 4500197', 15],
  ];
  extra.forEach(([ago, article, errorType, location, batch, qty], i) => {
    const open = ago <= 4;
    mk(4 + i, ago, {
      article, errorType, location, batch, qty, status: open ? 'offen' : 'freigegeben',
      reporterRole: i % 4 === 0 ? 'bearbeiter' : 'melder', reporter: i % 4 === 0 ? 'A. Beispiel (QM)' : 'M. Probe (Produktion)',
      description: `${errorType} festgestellt (${location}). Sofortmaßnahme getroffen, Teile separiert.${open ? '' : ' Bagatellfall – ohne 8D abgeschlossen.'}`,
      photos: [photoSvg(errorType.startsWith('Grat') ? 'burr' : errorType.startsWith('Oberfl') ? 'scratch' : 'generic', i)],
    });
  });

  // ---- Analysen --------------------------------------------------------------------
  const analyses: Analysis[] = [
    {
      id: 'a1', defectId: 'd1', nr: `A-${year}-001`, createdAt: iso(11), status: 'freigegeben', reportId: 'r1',
      problem: defects[0].description,
      whys: [
        'Die Profile rutschen beim Ablegen über die Auflageschienen und werden dabei verkratzt.',
        'Die Auflageschienen am Ablagetisch sind mit scharfkantigen Alu-Spänen belegt.',
        'Die Späne werden nicht regelmäßig entfernt.',
        'Die Reinigung des Ablagetisches ist nicht im Reinigungsplan enthalten.',
        'Der Reinigungsplan wurde nach dem Anlagenumbau nicht angepasst.',
      ],
      rootCause: 'Die Reinigung des Ablagetisches fehlt im Reinigungsplan, weil der Plan nach dem Anlagenumbau nicht aktualisiert wurde.',
      ishikawa: ish({
        Mensch: [['Bediener kennt Reinigungsintervall nicht', false]],
        Maschine: [['Auflageschienen ohne Kunststoffauflage', true]],
        Methode: [['Reinigungsplan unvollständig', true]],
        Material: [['Profile ohne Schutzfolie', false]],
        Mitwelt: [['Spänebelastung im Sägebereich', false]],
        Messung: [['Sichtprüfung ohne Prüflicht', false]],
        Management: [['Planänderung nach Umbau nicht im Änderungsverfahren geprüft', true]],
      }),
    },
    {
      id: 'a2', defectId: 'd2', nr: `A-${year}-002`, createdAt: iso(5), status: 'freigegeben', reportId: 'r2',
      problem: defects[1].description,
      whys: [
        'Der Lochstempel stanzt um ca. 0,18 mm versetzt.',
        'Die Führungsleisten im Folgeverbundwerkzeug sind ausgeschlagen (Spiel zu groß).',
        'Das Werkzeug lief ca. 450.000 Hübe ohne Wartung.',
        'Das Wartungsintervall ist nur zeitbasiert (halbjährlich), nicht hubzahlbasiert.',
        'Der Wartungsplan berücksichtigt keinen Hubzähler.',
      ],
      rootCause: 'Das Wartungsintervall des Folgeverbundwerkzeugs ist nur zeitbasiert; die Hubzahl wird nicht überwacht.',
      ishikawa: ish({
        Mensch: [['Einrichter erkennt Verschleiß nicht an Stanzbild', false]],
        Maschine: [['Führungsleisten verschlissen', true]],
        Methode: [['Wartung nur nach Kalender, nicht nach Hubzahl', true]],
        Material: [['Coil-Härte am oberen Toleranzrand', false]],
        Messung: [['Stichprobe alle 2 h zu grob', true]],
        Management: [['Keine Werkzeug-Lebenszyklusplanung', false]],
      }),
    },
    {
      id: 'a3', defectId: 'd3', nr: `A-${year}-003`, createdAt: iso(1), status: 'in_arbeit', reportId: null,
      problem: defects[2].description,
      whys: [
        'Beim Einbrennen verdampft Feuchtigkeit bzw. Öl aus der Oberfläche und bildet Blasen.',
        'Die Teile sind vor dem Pulvern nicht vollständig trocken (Trockenofen).',
        'Die Verweilzeit im Trockenofen wurde wegen höherer Taktzeit verkürzt.',
        'Die Taktzeitänderung wurde ohne Prüfung des Ofenprofils freigegeben.',
        '',
      ],
      rootCause: 'Die Verweilzeit im Trockenofen wird bei Taktzeitänderungen nicht gegen das Ofenprofil abgesichert.',
      ishikawa: ish({
        Mensch: [['Schichtleiter erhöht Takt wegen Terminauftrag', false]],
        Maschine: [['Gasbrenner Zone 2 regelt träge', false]],
        Methode: [['Kein Prozessfenster für Taktzeit hinterlegt', true]],
        Material: [['Ölrückstände aus vorgelagertem Stanzprozess', false]],
        Mitwelt: [['Hohe Hallenluftfeuchte (Regenwetter)', false]],
        Messung: [['Ofenprofil nur quartalsweise gemessen', true]],
      }),
    },
  ];

  // ---- 8D-Reports ------------------------------------------------------------------
  // Teilobjekte – fehlende Felder ergänzt migrate() (gleicher Weg wie bei alten Speicherständen)
  const reports = [
    {
      id: 'r1', nr: `8D-${year}-001`, defectId: 'd1', analysisId: 'a1', createdAt: iso(10), status: 'freigegeben',
      d1Leader: 'A. Beispiel (QM)', d1Team: 'M. Muster (Produktion), K. Schablone (Instandhaltung), L. Test (Logistik)', d1Partner: 'Automobil Muster AG',
      d2Problem: defects[0].description,
      d3Containment: '100 %-Sortierung der Charge WA-24-1187 (85 Stk. mit Kratzern ausgesondert und gesperrt). Auflageschienen am Ablagetisch sofort gereinigt. Folgeaufträge mit zusätzlicher Sichtprüfung unter Prüflicht am Ablagetisch.',
      d3Customer: 'Sehr geehrte Damen und Herren, wir haben die Reklamation geprüft und bestätigen die Oberflächenkratzer. Die Ursache ist gefunden und abgestellt. Die betroffene Charge wurde zu 100 % sortiert, Ersatzlieferung erfolgt mit der nächsten Auslieferung. Der 8D-Bericht liegt bei.',
      d4RootCause: analyses[0].rootCause,
      d6Method: 'Sichtprüfung unter Prüflicht an 5 Folgeaufträgen (je 20 Stk. Stichprobe) sowie wöchentliche Kontrolle der Auflageschienen.',
      d6Result: 'wirksam', d6Date: addDays(-5),
      d7Text: 'Reinigungsplan-Änderungen bei Anlagenumbauten werden als Pflichtschritt im Änderungsverfahren QM-VA-12 verankert. FMEA-Zeile „Ablegen am Ablagetisch“ aktualisiert.',
      d8Text: 'Wirksamkeit bestätigt, keine Wiederholung in 5 Folgeaufträgen. Team bedankt sich bei Produktion und Instandhaltung. Lessons Learned im QM-Jour-fixe vorgestellt.',
      d8Date: addDays(-4), approvedBy: 'QM-Leitung', approvedAt: iso(4, 14, 5),
    },
    {
      id: 'r2', nr: `8D-${year}-002`, defectId: 'd2', analysisId: 'a2', createdAt: iso(4), status: 'in_arbeit',
      d1Leader: 'A. Beispiel (QM)', d1Team: 'M. Muster (Produktion), K. Schablone (Instandhaltung), P. Pilot (Werkzeugbau)', d1Partner: 'Intern / Montage',
      d2Problem: defects[1].description,
      d3Containment: 'Lieferlos (1200 Stk.) gesperrt, 100 %-Prüfung des Lochabstands mit Prüflehre. Werkzeug C1-01 angehalten, Führungsleisten werden getauscht. Erstteilfreigabe nach Instandsetzung.',
      d3Customer: '',
      d4RootCause: analyses[1].rootCause,
      d6Method: '', d6Result: '', d6Date: '', d7Text: '', d8Text: '', d8Date: '', approvedBy: null, approvedAt: null,
    },
  ] as unknown as Report8D[];

  // ---- Maßnahmen -------------------------------------------------------------------
  const measures: Measure[] = [];
  const m = (id: string, refType: Measure['refType'], refId: string, phase: Measure['phase'], title: string, owner: string, due: string, done: boolean, ago: number) =>
    measures.push({ id, refType, refId, phase, title, owner, due, done, doneAt: done ? addDays(-Math.max(1, ago - 2)) : null, createdAt: iso(ago) });
  m('m1', '8d', 'r1', 'D5', 'Auflageschienen am Ablagetisch mit Kunststoffauflage (POM) nachrüsten', 'K. Schablone', addDays(-8), true, 9);
  m('m2', '8d', 'r1', 'D5', 'Reinigungsintervall „je Schicht“ für Ablagetisch in Reinigungsplan RP-07 aufnehmen', 'A. Beispiel', addDays(-8), true, 9);
  m('m3', '8d', 'r1', 'D7', 'Reinigungsplan-Prüfung bei Anlagenumbau im Änderungsverfahren QM-VA-12 verankern', 'A. Beispiel', addDays(25), false, 5);
  m('m4', '8d', 'r2', 'D5', 'Führungsleisten im Werkzeug C1-01 tauschen und Werkzeug neu einstellen', 'K. Schablone', addDays(-1), true, 4);
  m('m5', '8d', 'r2', 'D5', 'Hubzähler am Werkzeug C1-01 installieren, Wartungsintervall auf 300.000 Hübe festlegen', 'M. Muster', addDays(-3), false, 4);

  // ---- FMEA ------------------------------------------------------------------------
  const fm = (n: number, p: Partial<FmeaRow>): FmeaRow => ({
    id: `f${n}`, nr: `P-${pad(n)}`, step: '', effect: '', cause: '', controls: '', b: 5, a: 5, e: 5, measure: '', owner: '', due: '',
    status: 'freigegeben', sourceReportId: null, createdAt: iso(40), docId: '', ...p,
  });
  const fmea: FmeaRow[] = [
    fm(1, { step: 'Ablegen am Ablagetisch (Zuschnitt)', effect: 'Kratzer auf eloxierter Sichtfläche, Kundenreklamation', cause: 'Späne auf Auflageschienen, keine Kunststoffauflage', controls: 'Reinigungsplan RP-07, Sichtprüfung unter Prüflicht', b: 7, a: 3, e: 4, sourceReportId: 'r1' }),
    fm(2, { step: 'Stanzen Lochbild C1', effect: 'Montage nicht möglich, Ausschuss ganzes Los', cause: 'Verschleiß Führungsleiste, Hubzahl nicht überwacht', controls: 'Erstteilfreigabe, Stichprobe alle 2 h', b: 8, a: 5, e: 4, status: 'in_arbeit', sourceReportId: 'r2',
      measure: 'Wartungsplan Stanzwerkzeuge auf Hubzahl umstellen (WP-Stanz)', owner: 'M. Muster', due: addDays(10) }),
    fm(3, { step: 'Trocknen / Einbrennen Pulverbeschichtung', effect: 'Blasen und Kocher, Nacharbeit, Kundenreklamation', cause: 'Verweilzeit Trockenofen bei geänderter Taktzeit zu kurz', controls: 'Ofenprofil quartalsweise gemessen', b: 7, a: 6, e: 5, status: 'offen',
      measure: 'Ofenprofil nach jeder Taktzeitänderung messen und freigeben', owner: 'M. Exempel', due: addDays(5) }),
    fm(4, { step: 'Wareneingang Coil / Profile', effect: 'Falsche Materialgüte wird verarbeitet', cause: 'Verwechslung bei Lieferung, Zeugnis nicht geprüft', controls: 'Abnahmeprüfzeugnis 3.1 geprüft, Stichprobe Härte', b: 9, a: 2, e: 3 }),
    fm(5, { step: 'Endkontrolle Maßprüfung', effect: 'Fehlerhafte Teile erreichen den Kunden', cause: 'Messmittel nicht kalibriert / falsch eingestellt', controls: 'Kalibrierplan, Messmittelüberwachung', b: 8, a: 3, e: 3 }),
    fm(6, { step: 'Verpacken und Versand', effect: 'Transportschäden (Kratzer, Dellen)', cause: 'Zwischenlagen / Schutzfolie fehlen in Verpackungsanweisung', controls: 'Verpackungsanweisung, Stichprobe Verpackung', b: 6, a: 5, e: 4, status: 'in_pruefung',
      measure: 'Zwischenlagen und Schutzfolie in Verpackungsanweisung VA-31 aufnehmen', owner: 'L. Test', due: addDays(14) }),
  ];
  fmea.forEach((r, i) => {
    if (r.measure && r.owner && r.due) measures.push({ id: `mf${i}`, title: r.measure, owner: r.owner, due: r.due, done: false, doneAt: null, refType: 'fmea', refId: r.id, phase: 'FMEA', createdAt: iso(3) });
  });

  // ---- Audit-Trail (chronologisch, Hash-Kette) -------------------------------------
  const pre: AuditInput[] = [];
  const A = (ago: number, h: number, role: Role, entityType: AuditEntry['entityType'], entityId: string, ref: string, text: string) =>
    pre.push({ ts: iso(ago, h, 10), role, entityType, entityId, ref, text });
  A(12, 8, 'melder', 'defect', 'd1', defects[0].nr, 'Fehlermeldung angelegt (inkl. 2 Fotos, Sofort-Sperre: Ja)');
  A(11, 10, 'bearbeiter', 'analysis', 'a1', analyses[0].nr, `Ursachenanalyse aus ${defects[0].nr} gestartet`);
  A(11, 15, 'bearbeiter', 'analysis', 'a1', analyses[0].nr, 'Grundursache festgelegt');
  A(10, 9, 'bearbeiter', '8d', 'r1', reports[0].nr, `8D-Report aus ${analyses[0].nr} angelegt (D1–D4 vorbefüllt)`);
  A(6, 11, 'bearbeiter', '8d', 'r1', reports[0].nr, 'Status: In Arbeit → In Prüfung');
  A(4, 14, 'leitung', '8d', 'r1', reports[0].nr, 'Status: In Prüfung → Freigegeben');
  A(6, 7, 'bearbeiter', 'defect', 'd2', defects[1].nr, 'Fehlermeldung angelegt (inkl. 1 Foto, Sofort-Sperre: Ja)');
  A(5, 9, 'bearbeiter', 'analysis', 'a2', analyses[1].nr, `Ursachenanalyse aus ${defects[1].nr} gestartet`);
  A(4, 10, 'bearbeiter', '8d', 'r2', reports[1].nr, `8D-Report aus ${analyses[1].nr} angelegt (D1–D4 vorbefüllt)`);
  A(2, 8, 'melder', 'defect', 'd3', defects[2].nr, 'Fehlermeldung angelegt (inkl. 1 Foto, Sofort-Sperre: Nein)');
  A(1, 13, 'bearbeiter', 'analysis', 'a3', analyses[2].nr, `Ursachenanalyse aus ${defects[2].nr} gestartet`);
  pre.sort((x, y) => (x.ts! < y.ts! ? -1 : 1));
  let audit: AuditEntry[] = [];
  for (const e of pre) audit = appendAudit(audit, e);

  return ({
    v: 1,
    role: 'bearbeiter',
    defects,
    analyses,
    reports,
    fmea,
    measures,
    audit,
    settings: { webhookUrl: '' },
    counters: { defect: defects.length, analysis: analyses.length, report: reports.length, fmea: fmea.length },
    fmeaProjects: [], fmeaDocs: [], fmeaBlocks: [],
  }) as unknown as AppState;
}
