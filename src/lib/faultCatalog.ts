// Fehlerbild-Katalog: einheitliche Schreibweise je Produktgruppe → das Pareto zählt zuverlässig.
// KI-Zuordnung: lokal über Wortstämme/Aliase/Fachbegriffe (Simulation) oder per n8n-Webhook. Immer nur Vorschlag.
import { aiMode, remoteAi, type AiMode } from './aiBackend';
import type { ArticleRef, Defect, FaultEntry } from '../types';

export const norm = (s: string) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const STOP = new Set(['und', 'oder', 'mit', 'ohne', 'der', 'die', 'das', 'ein', 'eine', 'an', 'am', 'im', 'in', 'auf', 'zu', 'bei', 'von', 'nicht', 'kein', 'keine', 'ist', 'sind', 'wird', 'mm', 'stk', 'kunde', 'meldet']);
/** Grobe Wortstämme (erste 5 Zeichen) + Fachsynonyme */
const SYN: Record<string, string> = { zerkr: 'kratz', verkr: 'kratz', kratz: 'kratz', schra: 'kratz', riefe: 'kratz', kaput: 'geris', geris: 'geris', geriss: 'geris', defek: 'funkt', funkt: 'funkt', reagi: 'funkt', klemm: 'schwe', schwe: 'schwe', haken: 'schwe', knack: 'schwe', zukur: 'laeng', kurz: 'laeng', laeng: 'laeng', lang: 'laeng', fehlt: 'fehlt', fehle: 'fehlt', unvol: 'fehlt', delle: 'trans', knick: 'trans', trans: 'trans', verpa: 'trans', farbt: 'farbe', farbe: 'farbe', farba: 'farbe', schie: 'schie', falte: 'falte', gewel: 'falte', spalt: 'spalt', verbo: 'verbo', krumm: 'verbo', motor: 'motor', antri: 'motor' };
export function stems(s: string): Set<string> {
  return new Set(norm(s).split(' ').filter((w) => w.length > 2 && !STOP.has(w)).map((w) => { const k = w.slice(0, 5); return SYN[k] ?? SYN[w.slice(0, 4)] ?? k; }));
}
const jacc = (a: Set<string>, b: Set<string>) => { if (!a.size || !b.size) return 0; let i = 0; a.forEach((x) => { if (b.has(x)) i++; }); return i / (a.size + b.size - i); };
const cover = (entry: Set<string>, text: Set<string>) => { if (!entry.size) return 0; let i = 0; entry.forEach((x) => { if (text.has(x)) i++; }); return i / entry.size; };

/** Wählbare Fehlerbilder: Gruppe passt; Einträge nur für ein Produkt/eine Variante nur, wenn der Artikel bekannt ist und passt
 *  (ohne Artikelverweis – Freitext, Altdaten – bleiben alle Einträge der Gruppe wählbar) */
export const entriesFor = (cat: FaultEntry[], group: string | undefined, ref?: ArticleRef) => cat.filter((e) => e.active && (e.group === '*' || !group || e.group === group)
  && (!ref || !e.productId || (e.productId === ref.productId && (!e.variantId || e.variantId === ref.variantId))));

/** Löst einen Fehlerbild-Text auf den Katalognamen auf (exakt oder Alias). */
export function resolve(cat: FaultEntry[], text: string | undefined, group?: string): FaultEntry | null {
  if (!text?.trim()) return null;
  const t = norm(text);
  const list = cat.filter((e) => e.group === '*' || !group || e.group === group);
  return list.find((e) => norm(e.name) === t) ?? list.find((e) => e.aliases.some((a) => norm(a) === t)) ?? null;
}

export interface Match { entry: FaultEntry; score: number }
/** Bester Katalogeintrag für einen Text (Fehlerbeschreibung oder Schreibvariante). */
export function bestMatch(cat: FaultEntry[], text: string, group?: string): Match | null {
  const ts = stems(text);
  let best: Match | null = null;
  for (const e of entriesFor(cat, group)) {
    const es = stems([e.name, ...e.aliases].join(' '));
    const ns = stems(e.name);
    const score = Math.max(jacc(ns, ts), cover(ns, ts) * 0.9, jacc(es, ts) * 0.95);
    if (!best || score > best.score) best = { entry: e, score };
  }
  return best && best.score >= 0.34 ? best : null;
}

/** KI-Vorschlag für die Erfassung: n8n (falls Webhook) sonst lokale Zuordnung. */
export async function classify(cat: FaultEntry[], d: { description: string; article: string; group: string }, webhook: string): Promise<{ entry: FaultEntry | null; score: number; mode: AiMode; why: string }> {
  const list = entriesFor(cat, d.group);
  const mode = aiMode();
  if (mode !== 'sim') {
    try {
      const j = await remoteAi({ app: 'ALL I CAN', action: 'classify_fehlerbild', language: 'de', group: d.group, article: d.article, description: d.description, catalog: list.map((e) => e.name) }, 90000) as { name?: string; confidence?: number; reason?: string };
      const want = String(j.name ?? '').trim().toLowerCase();
      const e = want ? list.find((x) => x.name.trim().toLowerCase() === want) : undefined;
      if (e) return { entry: e, score: Number(j.confidence) || 0.8, mode, why: String(j.reason ?? 'Zuordnung durch KI.') };
    } catch { /* Simulation als Rückfall */ }
  }
  await new Promise((r) => setTimeout(r, 350));
  const m = bestMatch(cat, `${d.description} ${d.article}`, d.group);
  if (!m) return { entry: null, score: 0, mode: 'sim', why: 'Kein Katalogeintrag passt eindeutig – bitte selbst wählen oder neues Fehlerbild vorschlagen.' };
  const shared = [...stems(m.entry.name)].filter((x) => stems(d.description).has(x));
  return { entry: m.entry, score: m.score, mode: 'sim', why: `Begriffe in der Beschreibung passen zu „${m.entry.name}“${shared.length ? ` (${shared.join(', ')})` : ''}.` };
}

/** Schreibvarianten im Bestand, die keinem Katalogeintrag zugeordnet sind (für die Bereinigung). */
export function variants(cat: FaultEntry[], defects: Defect[]) {
  const m = new Map<string, { text: string; group: string; ids: string[] }>();
  defects.forEach((d) => {
    const t = d.fehlerbild?.trim();
    if (!t || resolve(cat, t, d.productGroup)) return;
    const k = `${d.productGroup ?? ''}|${norm(t)}`;
    const ex = m.get(k);
    if (ex) ex.ids.push(d.id); else m.set(k, { text: t, group: d.productGroup ?? '', ids: [d.id] });
  });
  return [...m.values()].map((v) => ({ ...v, match: bestMatch(cat, v.text, v.group || undefined) })).sort((a, b) => b.ids.length - a.ids.length);
}

const E = (group: string, name: string, errorType: string, aliases: string[] = []): FaultEntry => ({ id: `fc-${group}-${norm(name).replace(/ /g, '-')}`.slice(0, 60), group, name, aliases, errorType, active: true });
export const SEED_CATALOG: FaultEntry[] = [
  E('*', 'Transportschaden (Delle, Knick)', 'Transport- / Verpackungsschaden', ['Transportschaden', 'Delle', 'Verpackung beschädigt']),
  E('*', 'Fehlteile / Zubehör fehlt', 'Fehlteile / Vollständigkeit', ['Fehlteile', 'Zubehör fehlt', 'unvollständig geliefert']),
  E('*', 'Baugruppe ohne Funktion', 'Funktionsfehler (Mechanik / Antrieb)', ['Funktion defekt', 'Funktionstest n.i.O.', 'ohne Funktion']),
  E('*', 'Farbabweichung RAL', 'Beschichtungsfehler', ['Farbabweichung', 'falscher Farbton']),
  E('GG', 'Gehäuse verkratzt', 'Oberflächenfehler (Kratzer)', ['Gehäuse zerkratzt', 'Gehäuse Kratzer', 'Kratzer Gehäuse']),
  E('GG', 'Dichtung fehlt / verrutscht', 'Montagefehler', ['Dichtung fehlt', 'Dichtung verrutscht']),
  E('GG', 'Welle schwergängig', 'Funktionsfehler (Mechanik / Antrieb)', ['Welle klemmt leicht', 'Antriebswelle schwergängig']),
  E('GG', 'Bohrbild / Länge falsch', 'Maßabweichung', ['Bohrbild versetzt', 'zu kurz', 'zu lang']),
  E('QL', 'Oberfläche verkratzt', 'Oberflächenfehler (Kratzer)', ['Querlenker zerkratzt', 'Kratzer Oberfläche']),
  E('QL', 'Querlenker verbogen', 'Verformung / Verzug', ['Querlenker verzogen']),
  E('AW', 'Lagerstelle klemmt', 'Funktionsfehler (Mechanik / Antrieb)', ['Welle klemmt', 'Lager klemmt']),
  E('OP', 'Oberfläche Lunker / Poren', 'Materialfehler', ['Lunker', 'Poren']),
  E('OP', 'Spaltmaß Deckel zu groß', 'Maßabweichung', ['Spaltmaß Deckel']),
];
