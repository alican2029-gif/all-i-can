// Regelbasierte Vorschläge für Prüfpunkte (Simulationsmodus der KI) – immer nur Entwurf.
const GENERAL = [
  'Ist die gültige Arbeitsanweisung am Arbeitsplatz sichtbar und auf dem aktuellen Stand?',
  'Ist der Arbeitsplatz sauber und geordnet (5S)?',
  'Sind Schutzeinrichtungen vorhanden und wirksam?',
  'Wird die vorgeschriebene persönliche Schutzausrüstung getragen?',
  'Sind gesperrte oder fehlerhafte Teile gekennzeichnet und getrennt gelagert?',
  'Sind offene Punkte aus der letzten Schicht bekannt und bearbeitet?',
];
const TOPICS: [RegExp, string[]][] = [
  [/montage|füg|schraub/i, ['Sind die Drehmomente eingestellt und die Schrauber geprüft?', 'Werden alle Teile laut Stückliste verbaut?']],
  [/maschine|stanz|press|fräs|dreh|rüst|anlage/i, ['Stimmen die Einstellwerte mit dem Rüstblatt überein?', 'Wurde die Erststückprüfung durchgeführt und dokumentiert?', 'Ist die Wartung laut Plan durchgeführt?']],
  [/prüf|mess|qualität/i, ['Sind die Prüfmittel gültig kalibriert und gekennzeichnet?', 'Werden die Prüfintervalle laut Prüfplan eingehalten?']],
  [/lager|versand|verpack|logistik/i, ['Sind Behälter und Waren eindeutig gekennzeichnet?', 'Wird FIFO eingehalten?']],
  [/sicherheit|unfall|gefahr/i, ['Sind Fluchtwege und Feuerlöscher frei zugänglich?', 'Sind Gefahrstoffe gekennzeichnet und richtig gelagert?']],
];

export function checklistSuggestions(c?: { title: string; description: string; items: string[] }): string[] {
  if (!c) return [];
  const text = `${c.title} ${c.description}`;
  const have = new Set(c.items.map((x) => x.trim().toLowerCase()));
  return [...TOPICS.filter(([re]) => re.test(text)).flatMap(([, q]) => q), ...GENERAL].filter((q) => !have.has(q.toLowerCase())).slice(0, 6);
}
