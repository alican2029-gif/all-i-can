// Kleines Glossar: Fachkürzel und Statusbegriffe in einem Satz (eine Quelle für „?“-Hinweise und Status-Tooltips).
// Wörter und Schreibweise wie in docs/DESIGN_SYSTEM.md („Wörter (Glossar)“).

export interface GlossaryEntry { term: string; text: string }

export const GLOSSARY = {
  '8d': { term: '8D', text: 'Acht Schritte (D1–D8), mit denen ein Problem im Team gelöst und für den Kunden dokumentiert wird.' },
  tua: { term: 'TUA – Technische Ursache, Auftreten', text: 'Warum ist der Fehler technisch entstanden? Zum Beispiel: Werkzeug verschlissen.' },
  tun: { term: 'TUN – Technische Ursache, Nicht-Entdeckung', text: 'Warum wurde der Fehler technisch nicht entdeckt? Zum Beispiel: Prüfmittel erfasst das Merkmal nicht.' },
  sua: { term: 'SUA – Systemische Ursache, Auftreten', text: 'Warum hat das Managementsystem das Entstehen zugelassen? Zum Beispiel: Wartungsintervall nicht festgelegt.' },
  sun: { term: 'SUN – Systemische Ursache, Nicht-Entdeckung', text: 'Warum hat das Prüfsystem das Entdecken nicht erzwungen? Zum Beispiel: Prüfplan sieht das Merkmal nicht vor.' },
  istnicht: { term: 'IST / IST-NICHT-Analyse', text: 'Vergleich: Wo, wann und wie viel tritt der Fehler auf – und wo, wann und wie viel tritt er nicht auf? Die Unterschiede zeigen die Ursache.' },
  rpz: { term: 'RPZ – Risikoprioritätszahl', text: 'Bedeutung × Auftreten × Entdeckung (je 1–10). Nur noch Zusatzinformation; maßgeblich ist die Aufgabenpriorität (AP).' },
  ap: { term: 'AP – Aufgabenpriorität', text: 'Einstufung hoch, mittel oder niedrig aus Bedeutung, Auftreten und Entdeckung. Sie zeigt, wie dringend eine Maßnahme ist – führend statt der reinen RPZ.' },
  fmea: { term: 'FMEA', text: 'Fehlermöglichkeits- und Einflussanalyse: Mögliche Fehler eines Prozesses werden vorab bewertet und vermieden.' },
  capa: { term: 'CAPA – Maßnahmen-Cockpit', text: 'Alle Korrektur- und Vorbeugemaßnahmen (Corrective and Preventive Actions) mit Verantwortlichem und Frist an einem Ort.' },
  opl: { term: 'OPL – offene Punkteliste', text: 'Liste der Probleme aus dem täglichen Shopfloor-Meeting mit Verantwortlichem und Frist.' },
  ppm: { term: 'PPM', text: 'Fehlerteile pro eine Million gelieferter Teile – die übliche Kennzahl für Lieferqualität.' },
  pokayoke: { term: 'Poka-Yoke', text: 'Fehlervermeidung durch die Bauart: Das Teil passt nur richtig herum, ein Fehler ist technisch gar nicht erst möglich.' },
  pareto: { term: 'Pareto (80/20)', text: 'Wenige Fehlerarten verursachen den größten Teil der Fehler. Das Diagramm zeigt, womit man zuerst anfängt.' },
  wirksamkeit: { term: 'Wirksamkeitsnachweis', text: 'Beleg, dass die Maßnahme den Fehler wirklich verhindert, zum Beispiel durch eine Prüfung nach 4 Wochen.' },
} as const satisfies Record<string, GlossaryEntry>;

export type GlossaryKey = keyof typeof GLOSSARY;

/** Was bedeutet welcher Status? Jeweils der Begriff, wie er im Produkt angezeigt wird. */
export const STATUS_GLOSSARY: Record<string, string> = {
  'Offen': 'Neu und noch nicht in Bearbeitung.',
  'In Arbeit': 'Jemand arbeitet daran.',
  'In Prüfung': 'Fertig bearbeitet, wartet auf die Prüfung durch die QM.',
  'Abgeschlossen': 'Fehlermeldung ist fachlich erledigt (Ursache geklärt, Maßnahmen umgesetzt).',
  'Erledigt': 'Eine einzelne Aufgabe oder Maßnahme ist umgesetzt.',
  'Freigegeben': 'Von der QM geprüft und gesperrt. Ab jetzt unveränderlich (nur mit Begründung aufhebbar).',
  'Gültig': 'Dokument ist freigegeben und aktuell.',
  'Archiv': 'Dokument ist ersetzt oder stillgelegt, bleibt aber nachlesbar.',
};
