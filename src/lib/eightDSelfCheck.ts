// Fachliche Selbstprüfung direkt vor der 8D-Freigabe. Bewusst nur Anzeige: kein Haken, keine Speicherung, kein Pflichtfeld –
// die Pflichtpunkte des Reports (Poka-Yoke) prüft die App getrennt. Eigene Formulierungen.
export const EIGHT_D_SELFCHECK: { id: string; q: string; hint: string }[] = [
  { id: 'ursache', q: 'Ist die Ursache belegt – oder beschreibt D4 nur das Symptom?', hint: 'Ein Beleg ist z. B. ein Versuch, eine Messung oder ein Vergleich Gut-/Schlechtteil. „Mitarbeiter war unachtsam“ ist keine Ursache.' },
  { id: 'sofort', q: 'Ist die Sofortmaßnahme (D3) klar von der Dauerlösung (D5/D6) getrennt?', hint: 'Aussortieren oder 100-%-Prüfung hilft kurzfristig, verhindert den Fehler aber nicht dauerhaft.' },
  { id: 'wirksam', q: 'Wurde die Wirksamkeit nachweislich geprüft – mit Datum, Zeitraum und Ergebnis?', hint: 'Eine Zusage „wird laufen“ genügt nicht; es braucht Zahlen oder Prüfergebnisse nach der Umsetzung.' },
  { id: 'entstehung', q: 'Ist geklärt, warum der Fehler entstehen und unentdeckt bleiben konnte?', hint: 'Beide Seiten betrachten: Entstehung und Entdeckung. Sonst taucht derselbe Fehler an anderer Stelle wieder auf.' },
  { id: 'uebertragung', q: 'Ist die Übertragung (D7) bedacht: andere Teile, Anlagen, Standorte, FMEA, Prüfplan?', hint: 'Wenn „nicht betroffen“ gewählt wurde, steht kurz dabei, warum.' },
];
