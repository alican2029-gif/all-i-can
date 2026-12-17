// Managementbewertung – Auftrag an die KI und Prüfung der Antwort. Bewusst OHNE Abhängigkeiten (kein Store, kein React),
// damit dieselbe Datei im Browser und in der Server-Route app/api/generate-review/route.ts läuft.

export const REVIEW_SYSTEM = [
  'Du bist ein QM-Auditor (ISO 9001:2026). Analysiere die Kennzahlen der Managementbewertung (Kapitel 9.3) und schreibe eine Zusammenfassung mit Handlungsempfehlungen für die Geschäftsführung.',
  'Form: genau 3 Absätze, getrennt durch eine Leerzeile. Absatz 1 „Lage“: wie steht das Managementsystem da. Absatz 2 „Schwachstellen“: was ist kritisch und warum. Absatz 3 „Empfehlungen“: 3 bis 5 nummerierte, umsetzbare Empfehlungen (1. 2. 3.), je mit Bezug auf eine Kennzahl.',
  'Regeln: Keine Floskeln, extrem präzise, Deutsch, sachlich. Verwende NUR Zahlen, die in den Kennzahlen stehen – rechne nichts hinzu, schätze nichts, erfinde keine Werte, Namen, Normnummern oder Ursachen.',
  'Wenn eine Kennzahl fehlt oder 0 ist, sage das offen statt zu interpretieren. Keine Überschriften, kein Markdown, keine Aufzählungszeichen außer der Nummerierung in Absatz 3.',
].join('\n');

/** Höchstgröße der Kennzahlen, die an eine KI gehen (Schutz vor Missbrauch und Kosten) */
export const MAX_PAYLOAD = 20_000;

/** Nimmt nur einfache Werte (Zahlen, kurze Texte, Listen) an – keine verschachtelten Monster, keine langen Texte */
export function sanitizePayload(raw: unknown, depth = 0): unknown {
  if (depth > 5) return null;
  if (raw === null || typeof raw === 'number' || typeof raw === 'boolean') return typeof raw === 'number' && !Number.isFinite(raw) ? null : raw;
  if (typeof raw === 'string') return raw.slice(0, 160);
  if (Array.isArray(raw)) return raw.slice(0, 20).map((x) => sanitizePayload(x, depth + 1));
  if (typeof raw === 'object') return Object.fromEntries(Object.entries(raw as Record<string, unknown>).slice(0, 40).map(([k, v]) => [k.slice(0, 40), sanitizePayload(v, depth + 1)]));
  return null;
}

export function reviewUserPrompt(payload: unknown): string {
  return `Kennzahlen der Managementbewertung (JSON, gegliedert nach ISO 9001 9.3.2 a–h: a frühere Maßnahmen, b Themen, c interessierte Parteien, d Leistung/Wirksamkeit, e Verbesserungsmöglichkeiten, f Ressourcen, g Risiken, h Chancen; Vorperiode = gleich langer Zeitraum davor):\n${JSON.stringify(payload, null, 1)}`;
}

/** Alle Zahlen, die in den Kennzahlen vorkommen – als Text in deutscher und englischer Schreibweise */
export function numbersOf(payload: unknown): Set<string> {
  const out = new Set<string>();
  const add = (n: number) => {
    out.add(String(n)); out.add(String(n).replace('.', ','));
    const r1 = Math.round(n * 10) / 10, r0 = Math.round(n);
    out.add(String(r1)); out.add(String(r1).replace('.', ',')); out.add(String(r0));
  };
  const walk = (v: unknown) => {
    if (typeof v === 'number') add(v);
    else if (typeof v === 'string') (v.match(/\d+(?:[.,]\d+)?/g) ?? []).forEach((x) => { out.add(x); out.add(x.replace(',', '.')); out.add(x.replace('.', ',')); });
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(payload);
  return out;
}

/**
 * Zahlen im KI-Text, die NICHT in den Kennzahlen stehen (mögliche Erfindung). Ausgenommen: Normkapitel (9.3, 6.1.2),
 * „ISO 9001“, Jahreszahlen des Zeitraums, Nummerierung „1.“–„9.“ am Zeilenanfang, Zahlen 1–5 als Zählwort.
 */
export function unknownNumbers(text: string, payload: unknown, years: number[] = []): string[] {
  const known = numbersOf(payload);
  years.forEach((y) => known.add(String(y)));
  const cleaned = text
    // Datumsangaben (16.11.2026, 01.01.) sind keine Kennzahlen
    .replace(/\b\d{1,2}\.\d{1,2}\.(?:\d{2,4})?/g, ' ')
    .replace(/ISO\s*\d{4,5}(?::\d{4})?/gi, ' ')
    .replace(/\b(?:Kapitel|Kap\.|Abschnitt|§)\s*\d+(?:\.\d+)*/gi, ' ')
    // Normkapitel stehen mit Punkt (9.3, 6.1.2) – deutsche Dezimalzahlen mit Komma
    .replace(/\b(?:4|5|6|7|8|9|10)\.\d{1,2}(?:\.\d{1,2})?\b(?!\s*%)/g, ' ')
    .replace(/^\s*\d\.\s/gm, ' ');
  const found = cleaned.match(/\d+(?:[.,]\d+)?/g) ?? [];
  const bad = found.filter((x) => !known.has(x) && !known.has(x.replace(',', '.')) && !(Number(x.replace(',', '.')) <= 5 && !/[.,]/.test(x)));
  return [...new Set(bad)];
}

/** Antwort einer KI in drei saubere Absätze bringen (Code-Blöcke, Markdown, JSON-Hülle entfernen) */
export function cleanSummary(raw: unknown): string {
  let t = typeof raw === 'string' ? raw : raw && typeof raw === 'object' ? String((raw as Record<string, unknown>).text ?? (raw as Record<string, unknown>).summary ?? '') : '';
  t = t.replace(/```[a-z]*\n?|```/g, '').replace(/^#+\s*/gm, '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/\r/g, '').trim();
  return t.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).join('\n\n').slice(0, 6000);
}
