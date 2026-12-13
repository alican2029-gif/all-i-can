// Turtle-Ansicht je Prozess (ISO 9001, 4.4 / IATF 16949) – reine Logik, nur Typ-Importe.
// Es wird nichts gespeichert: die Felder entstehen aus der Prozesslandkarte und den verknüpften Daten.

export type TurtleKey = 'mitWas' | 'risiken' | 'mitWem' | 'input' | 'output' | 'wie' | 'kennzahlen';

export interface TurtleLine { text: string; to?: string; warn?: boolean }
export interface TurtleBox {
  key: TurtleKey; title: string; question: string; lines: TurtleLine[];
  /** Was für ein vollständiges Turtle noch fehlt (null = beschrieben) */
  gap: string | null;
}

export interface TurtleData {
  input: string; output: string; kpi: string;
  owner: { role: string; holder: string; deputy: string; to?: string } | null;
  docs: TurtleLine[]; assets: TurtleLine[];
  employees: { count: number; teams: string[]; skillGaps: number; to?: string };
  defects30: number; openDefects: number; openMeasures: number; overdueMeasures: number;
  lastAudit: TurtleLine | null;
  /** null = keine Berechtigung für Risiken (Feld bleibt ohne Inhalt, zählt nicht als Lücke) */
  risks: (TurtleLine & { score: number })[] | null;
}

/** Freitext „Auftrag, Zeichnung; Material“ → einzelne Zeilen (Komma in Zahlen bleibt stehen) */
export function splitList(text: string): TurtleLine[] {
  return text.split(/\n|;|,(?!\d)/).map((t) => t.trim()).filter(Boolean).map((t) => ({ text: t }));
}

export const MAX_LINES = 6;
/** Höchstens `max` Zeilen; der Rest wird gezählt */
export function capLines(lines: TurtleLine[], max = MAX_LINES): { shown: TurtleLine[]; more: number } {
  return { shown: lines.slice(0, max), more: Math.max(0, lines.length - max) };
}

export function turtleBoxes(d: TurtleData): TurtleBox[] {
  const people: TurtleLine[] = [];
  if (d.owner) people.push({ text: `Verantwortlich: ${d.owner.role} – ${d.owner.holder}`, to: d.owner.to }, ...(d.owner.deputy ? [{ text: `Vertretung: ${d.owner.deputy}` }] : []));
  if (d.employees.count) {
    people.push({ text: `${d.employees.count} ${d.employees.count === 1 ? 'Person' : 'Personen'} (${d.employees.teams.join(', ')})`, to: d.employees.to });
    people.push(d.employees.skillGaps ? { text: `${d.employees.skillGaps} fehlende oder abgelaufene Pflichtqualifikationen`, warn: true, to: d.employees.to } : { text: 'Pflichtqualifikationen gültig' });
  }

  const risks = d.risks ? [...d.risks].sort((a, b) => b.score - a.score) : null;
  const kpis: TurtleLine[] = [
    ...splitList(d.kpi),
    { text: `${d.defects30} ${d.defects30 === 1 ? 'Fehlermeldung' : 'Fehlermeldungen'} in 30 Tagen (${d.openDefects} offen)`, warn: d.defects30 >= 3 },
    { text: `${d.openMeasures} ${d.openMeasures === 1 ? 'offene Maßnahme' : 'offene Maßnahmen'}${d.overdueMeasures ? `, ${d.overdueMeasures} überfällig` : ''}`, warn: d.overdueMeasures > 0 },
    ...(d.lastAudit ? [d.lastAudit] : []),
  ];

  return [
    { key: 'mitWas', title: 'Mit was?', question: 'Ressourcen: Anlagen, Prüfmittel, Material', lines: d.assets, gap: d.assets.length ? null : 'Keine Anlage über die verknüpften Teams' },
    { key: 'risiken', title: 'Risiken & Chancen', question: 'Was kann den Prozess stören oder verbessern?', lines: risks ?? [], gap: risks === null || risks.length ? null : 'Kein Risiko zu diesem Prozess bewertet' },
    { key: 'mitWem', title: 'Mit wem?', question: 'Rollen, Personen, Qualifikation', lines: people, gap: !d.owner ? 'Prozessverantwortung fehlt' : d.employees.count ? null : 'Keine Mitarbeitenden über die verknüpften Teams' },
    { key: 'input', title: 'Input', question: 'Was geht hinein?', lines: splitList(d.input), gap: d.input.trim() ? null : 'Input nicht beschrieben' },
    { key: 'output', title: 'Output', question: 'Was kommt heraus?', lines: splitList(d.output), gap: d.output.trim() ? null : 'Output nicht beschrieben' },
    { key: 'wie', title: 'Wie?', question: 'Verfahren, Anweisungen, Prüfkarten', lines: d.docs, gap: d.docs.length ? null : 'Kein Dokument und keine Prüfkarte verknüpft' },
    { key: 'kennzahlen', title: 'Womit gemessen?', question: 'Kennzahlen und aktuelle Werte', lines: kpis, gap: d.kpi.trim() ? null : 'Kennzahl nicht festgelegt' },
  ];
}

export function turtleGaps(boxes: TurtleBox[]): string[] {
  return boxes.flatMap((b) => (b.gap ? [b.gap] : []));
}
