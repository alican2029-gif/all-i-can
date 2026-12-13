// NFC (AP B11): Ein Tag trägt denselben Link wie das QR-Etikett. Beim Lesen wird nur ein Ziel INNERHALB der App
// übernommen – eine fremde Adresse auf einem Tag wird nie geöffnet.

/** Ziel in der App aus dem Tag-Inhalt: Prüfkarten eines Arbeitsplatzes, Anlage/Prüfmittel oder Inventar-Nummer */
export function routeFromTag(raw: string): string | null {
  const t = raw.trim();
  const link = t.match(/#(\/(?:karten|anlagen|pruefmittel)\/[^?#\s]+)/);
  if (link) return link[1].includes('..') ? null : link[1];
  return /^[A-Za-z]{1,4}-?\d{1,6}$/.test(t) ? `/anlagen/${encodeURIComponent(t)}` : null;
}
export const workplaceUrl = (base: string, name: string) => `${base}#/karten/${encodeURIComponent(name.trim())}`;
