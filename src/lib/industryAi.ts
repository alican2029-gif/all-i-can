// KI-Vorschlag aus einer Firmenbeschreibung (Paket 4b): zusätzliche Einträge für die Listen der Branchen-Vorlagen.
// Angebundene KI (n8n / Ollama, Aktion „lists_build“) oder – ohne KI bzw. bei Fehler – eingebaute Stichwort-Regeln.
// Jede Antwort geht durch checkListSuggestions (gleiche Prüfung für KI und Regeln): nur neue Einträge, keine Dubletten
// (auch nicht zu früheren Namen oder zur gewählten Vorlage), höchstens 6 je Liste / 30 insgesamt, nur erlaubte Merkmale,
// nie der Sammelposten. Kein Umbenennen, kein Deaktivieren, keine Schichten. Ergebnis ist immer ein Entwurf; verbindlich
// wird nur, was angehakt und mit „Prüfen & Übernehmen“ bestätigt wird. Die Beschreibung wird nicht gespeichert.
import type { AppState, PickItem } from '../types';
import { AI_SHORT, aiMode, remoteAi, type AiMode } from './aiBackend';
import { defOf, defaultId, slug } from './picklistDefs';
import { pickItems } from './picklists';
import { INDUSTRY_TEMPLATES, TEMPLATE_LISTS, templateOf, type IndustryKey, type ListPlan, type TplListKey } from './industryTemplates';
import { auswahllistenCloud, background } from './cloudWrite';
import { commit, getState, setSlices } from './store';

export const MAX_PER_LIST = 6, MAX_TOTAL = 30;
export interface ListSuggestion { key: TplListKey; label: string; flags: string[]; reason: string }
export interface ListAiResult { industry: IndustryKey | null; suggestions: ListSuggestion[]; mode: AiMode; note?: string; dropped: number }

const norm = (t: string | null | undefined) => (t ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const isList = (k: string): k is TplListKey => (TEMPLATE_LISTS as readonly string[]).includes(k);
const isInd = (k: unknown): k is IndustryKey => INDUSTRY_TEMPLATES.some((t) => t.key === k);
type Obj = Record<string, unknown>;

/** Prüft eine Antwort (KI oder Regeln) gegen die aktuellen Listen und die gewählte Vorlage */
export function checkListSuggestions(raw: unknown, s: Pick<AppState, 'picklists'>, tplKey: IndustryKey): { industry: IndustryKey | null; suggestions: ListSuggestion[]; dropped: number } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Obj;
  const data = (r.suggestions ? r : (r.data as Obj) ?? r) as Obj;
  const sug = (data.suggestions && typeof data.suggestions === 'object' ? data.suggestions : {}) as Obj;
  const tpl = templateOf(tplKey);
  const out: ListSuggestion[] = [];
  let dropped = 0;
  for (const [key, list] of Object.entries(sug)) {
    if (!isList(key) || !Array.isArray(list)) { dropped += Array.isArray(list) ? list.length : 0; continue; }
    const def = defOf(key);
    const allowed = (def.flags ?? []).map((f) => f.key).filter((f) => !(def.singleFlags ?? []).includes(f));
    const taken = new Set([...pickItems(key, s).flatMap((i) => [i.label, ...(i.formerLabels ?? [])]), ...tpl.lists[key].map((i) => i.label)].map(norm));
    let n = 0;
    for (const it of list as unknown[]) {
      const o = (it && typeof it === 'object' ? it : { label: it }) as Obj;
      const label = String(o.label ?? o.name ?? o.eintrag ?? '').trim().replace(/\s+/g, ' ');
      if (label.length < 2 || label.length > 80 || taken.has(norm(label)) || n >= MAX_PER_LIST || out.length >= MAX_TOTAL) { dropped++; continue; }
      taken.add(norm(label)); n++;
      const flags = (Array.isArray(o.flags) ? o.flags : []).map(String).filter((f) => allowed.includes(f));
      out.push({ key, label, flags: [...new Set(flags)], reason: String(o.reason ?? o.begruendung ?? '').trim().slice(0, 160) });
    }
  }
  return { industry: isInd(data.industry) ? data.industry : null, suggestions: out, dropped };
}

// ---------- Eingebaute Regeln (ohne KI) ----------
type Rule = [RegExp, string, Partial<Record<TplListKey, (string | [string, string[]])[]>>];
const RULES: Rule[] = [
  [/schwei(ß|ss)/i, 'Schweißen', { fehlerarten: ['Schweißnahtfehler (Poren, Bindefehler)'], fehlerorte: ['Schweißerei'], sfmBereiche: ['Schweißerei'], teams: [['Schweißerei', ['production']]], qualiKategorien: ['Fügen / Schweißen'] }],
  [/ultraschall/i, 'Ultraschallschweißen', { fehlerarten: ['Fügestelle undicht / nicht verbunden'] }],
  [/bedruck|siebdruck|tampondruck|druckerei/i, 'Bedrucken', { fehlerarten: ['Druckbild fehlerhaft'], fehlerorte: ['Bedrucken'], teams: [['Bedrucken', ['production']]] }],
  [/laser/i, 'Laserschneiden', { fehlerarten: ['Schnittkante verbrannt / Schlacke'], fehlerorte: ['Laserschneiden'], teams: [['Laser', ['production']]] }],
  [/cnc|fräs|dreh(teil|erei|en)/i, 'Zerspanung', { fehlerarten: ['Rattermarken / Oberflächengüte'], fehlerorte: ['Zerspanung'], teams: [['Zerspanung', ['production']]] }],
  [/galvan|verzink|eloxi/i, 'Galvanik', { fehlerarten: ['Schichtdicke außer Toleranz'], fehlerorte: ['Galvanik'], sfmBereiche: ['Galvanik'] }],
  [/lackier|pulverbeschicht/i, 'Lackieren', { fehlerarten: ['Lackläufer / Einschlüsse'], fehlerorte: ['Lackiererei'] }],
  [/löt|platine|elektronik|bestück/i, 'Elektronik', { fehlerarten: ['Lötstelle fehlerhaft'], fehlerorte: ['Bestückung'], risikoKategorien: ['ESD / Elektrostatik'] }],
  [/extru|folie|profil/i, 'Extrusion', { fehlerarten: ['Stippen / Gelkörper'] }],
  [/thermoform|tiefzieh/i, 'Thermoformen', { fehlerarten: ['Wandstärke ungleichmäßig'], fehlerorte: ['Thermoformen'] }],
  [/tiefkühl|gefrier|tk-ware/i, 'Tiefkühlung', { fehlerarten: ['Kühlkette unterbrochen'], fehlerorte: ['Tiefkühllager'] }],
  [/bäck|backwar|konditor/i, 'Backen', { fehlerarten: ['Backfehler (Farbe, Volumen)'], fehlerorte: ['Backstraße'], teams: [['Backstube', ['production']]] }],
  [/fleisch|wurst|schlacht/i, 'Fleischverarbeitung', { fehlerarten: ['Kerntemperatur nicht erreicht'], fehlerorte: ['Zerlegung'] }],
  [/getränk|abfüll|flasche/i, 'Abfüllung', { fehlerarten: ['Füllhöhe / Verschluss fehlerhaft'] }],
  [/siegel|beutel|schale/i, 'Versiegeln', { fehlerarten: ['Siegelnaht undicht'] }],
  [/reinraum|medizin/i, 'Reinraum / Medizinprodukte', { fehlerarten: ['Partikel / Reinheit nicht erfüllt'], risikoKategorien: ['Produktsicherheit / Zulassung'] }],
  [/kunde.*(auto|fahrzeug)|automotive|iatf/i, 'Automobil-Kunden', { risikoKategorien: ['Kundenspezifische Anforderungen (IATF)'] }],
];
const IND_RE: [IndustryKey, RegExp][] = [
  ['lebensmittel', /lebensmittel|nahrung|bäck|konditor|fleisch|wurst|molkerei|käse|getränk|feinkost|tiefkühl|catering/i],
  ['kunststoff', /kunststoff|spritz(g|t|en|erei)|extru|thermoform|granulat|polymer|\bpe\b|\bpp\b/i],
  ['metall', /metall|stahl|alu|blech|stanz|dreh|fräs|cnc|schwei|guss|schmied|umform/i],
];

/** Regel-Vorschlag aus Stichworten (rein) */
export function ruleSuggestions(text: string): Obj {
  const suggestions: Record<string, { label: string; flags?: string[]; reason: string }[]> = {};
  for (const [re, what, lists] of RULES) {
    if (!re.test(text)) continue;
    for (const [k, items] of Object.entries(lists)) for (const it of items ?? []) {
      const [label, flags] = Array.isArray(it) ? it : [it, []];
      (suggestions[k] ??= []).push({ label, flags, reason: `Stichwort „${what}“ in der Beschreibung` });
    }
  }
  return { industry: IND_RE.find(([, re]) => re.test(text))?.[0] ?? null, suggestions };
}

const pause = () => new Promise((r) => setTimeout(r, 400));
/** Vorschlag holen: KI (n8n / Ollama) oder Regeln – immer durch checkListSuggestions */
export async function aiListSuggestions(description: string, tplKey: IndustryKey): Promise<ListAiResult> {
  const text = description.trim().slice(0, 600);
  const s = getState();
  const rules = (note?: string): ListAiResult => ({ ...checkListSuggestions(ruleSuggestions(text), s, tplKey), mode: 'sim', note });
  const mode = aiMode();
  if (mode === 'sim') { await pause(); const r = rules(); return r.suggestions.length ? r : { ...r, note: 'Die eingebauten Regeln haben zu dieser Beschreibung keine passenden Stichworte gefunden. Mit angebundener KI (Einstellungen) werden die Vorschläge genauer.' }; }
  try {
    const listen = Object.fromEntries(TEMPLATE_LISTS.map((k) => { const d = defOf(k); return [k, { titel: d.title, vorhanden: pickItems(k, s).filter((i) => i.active).map((i) => i.label), merkmale: (d.flags ?? []).filter((f) => !(d.singleFlags ?? []).includes(f.key)).map((f) => ({ key: f.key, bedeutung: f.label })) }]; }));
    const data = await remoteAi({ app: 'ALL I CAN – QM & QS Suite', version: 1, action: 'lists_build', language: 'de', context: { beschreibung: text, gewaehlteVorlage: tplKey, vorlagen: INDUSTRY_TEMPLATES.map((t) => ({ key: t.key, name: t.label })), listen } }, mode === 'ollama' ? 150000 : 45000);
    const r = checkListSuggestions(data, s, tplKey);
    if (!r.suggestions.length && !r.industry) throw new Error('keine verwertbaren Vorschläge');
    return { ...r, mode, note: `Vorschlag von ${AI_SHORT[mode]} – jeden Eintrag prüfen.${r.dropped ? ` ${r.dropped} Vorschläge verworfen (doppelt, unpassend oder über der Höchstzahl).` : ''}` };
  } catch (e) {
    return rules(`${mode === 'ollama' ? 'Lokale KI (Ollama)' : 'n8n-Webhook'} lieferte kein brauchbares Ergebnis (${(e as Error).message}). Es wurden die eingebauten Stichwort-Regeln verwendet.`);
  }
}

/** Angehakte Vorschläge als Plan (nur neue Einträge, ans Listenende) – auch für Supabase (picklistDb.aiExtrasArgs) */
export function planExtras(s: Pick<AppState, 'picklists'>, picks: ListSuggestion[]): ListPlan[] {
  const by = new Map<TplListKey, ListSuggestion[]>();
  picks.forEach((p) => by.set(p.key, [...(by.get(p.key) ?? []), p]));
  return [...by.entries()].map(([key, list]) => {
    const cur = pickItems(key, s);
    const ids = new Set(cur.map((i) => i.id));
    const taken = new Set(cur.flatMap((i) => [i.label, ...(i.formerLabels ?? [])]).map(norm));
    const add: PickItem[] = [];
    for (const p of list) {
      if (taken.has(norm(p.label))) continue;
      taken.add(norm(p.label));
      let id = key === 'risikoKategorien' || key === 'qualiKategorien' ? `${key}:${slug(p.label)}` : defaultId(key, p.label);
      if (ids.has(id)) { let n = 2; while (ids.has(`${id}-${n}`)) n++; id = `${id}-${n}`; }
      ids.add(id);
      add.push({ id, label: p.label, active: true, ...(p.flags.length ? { flags: [...p.flags] } : {}) });
    }
    return { key, title: defOf(key).title, add, reactivate: [], deactivate: [], keptUsed: [], flagChanged: [], reordered: false, next: [...cur, ...add], changed: add.length > 0 };
  }).filter((p) => p.changed);
}

export const actAiExtras = {
  /** Übernimmt die angehakten Vorschläge (nur Host und Administrator) – nur neue Einträge. Liefert die Zahl der neuen Einträge. */
  apply(picks: ListSuggestion[], source: AiMode): number | null {
    const s = getState();
    if (s.role !== 'leitung' || !['host', 'admin'].includes(s.userLevel ?? '')) return null; // Datenbank: template_apply nur Host/Administrator
    const plans = planExtras(s, picks);
    if (!plans.length) return 0;
    const who = source === 'sim' ? 'Regeln' : AI_SHORT[source];
    const cloud = auswahllistenCloud();
    if (cloud) {
      let picklists = { ...(s.picklists ?? {}) };
      plans.forEach((p) => { picklists = { ...picklists, [p.key]: p.next }; });
      setSlices({ picklists });
      background(cloud.applyExtras(plans));
      return plans.reduce((n, p) => n + p.add.length, 0);
    }
    commit((x) => {
      let picklists = { ...(x.picklists ?? {}) };
      planExtras(x, picks).forEach((p) => { picklists = { ...picklists, [p.key]: p.next }; });
      return { ...x, picklists };
    }, plans.map((p) => ({ entityType: 'system' as const, entityId: `picklist:${p.key}`, ref: `Auswahlliste ${p.title}`, text: `KI-Vorschlag (${who}) geprüft und übernommen: ${p.add.map((i) => `„${i.label}“`).join(', ')}` })));
    return plans.reduce((n, p) => n + p.add.length, 0);
  },
};

