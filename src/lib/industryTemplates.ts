// Branchen-Vorlagen (Paket 4a): fertige Startwerte für Auswahllisten und Schichtmodell je Branche – eine Quelle.
// Anwenden bei der Ersteinrichtung oder später auf „Auswahllisten → Branchen-Vorlage“ mit Vorschau:
//   · Ergänzen (Standard): fehlende Einträge anlegen, passende deaktivierte wieder aktivieren – sonst nichts ändern.
//   · Angleichen: zusätzlich Merkmale wie in der Vorlage setzen, Reihenfolge wie in der Vorlage und Einträge, die nicht in
//     der Vorlage stehen, deaktivieren – aber nur, wenn sie nirgends benutzt werden. Benutzte bleiben aktiv.
// Gelöscht wird nie etwas. Bestehende Einträge werden auch unter einem früheren Namen erkannt (keine Dubletten).
// Alle Inhalte sind fiktiv und branchenneutral formuliert. Metallverarbeitung = die bisherigen Startwerte.
import type { AppState, PickItem, PickListKey, Shift } from '../types';
import { defOf, defaultId } from './picklistDefs';
import { usage } from './picklistUsage';
import { DEFAULT_SHIFTS, allShifts, codeFor, shiftProblems, shiftRange } from './shifts';
import { auswahllistenCloud, background, stammdatenCloud } from './cloudWrite';
import { commit, getState, setSlices } from './store';

export type IndustryKey = 'metall' | 'kunststoff' | 'lebensmittel';
export type TemplateMode = 'ergaenzen' | 'angleichen';
export const MODE_LABEL: Record<TemplateMode, string> = { ergaenzen: 'Ergänzen', angleichen: 'Angleichen' };
interface TplItem { label: string; flags?: string[]; code?: string }
export interface IndustryTemplate { key: IndustryKey; label: string; hint: string; lists: Record<TplListKey, TplItem[]>; shifts: Shift[] }

/** Listen, die eine Branchen-Vorlage füllt. Eskalationsstufen und Anforderungs-Kategorien sind branchenunabhängig. */
export const TEMPLATE_LISTS = ['fehlerarten', 'fehlerorte', 'abschluss', 'ursachen', 'sfmBereiche', 'teams', 'pruefling', 'einheiten', 'risikoKategorien', 'qualiKategorien'] as const;
export type TplListKey = (typeof TEMPLATE_LISTS)[number];

const L = (labels: string[], flags: Record<string, string[]> = {}): TplItem[] => labels.map((label) => ({ label, ...(flags[label] ? { flags: flags[label] } : {}) }));
const fromDefaults = (key: TplListKey): TplItem[] => defOf(key).defaults.map((d) => ({ label: d.label, ...(d.flags?.length ? { flags: [...d.flags] } : {}), ...(d.code ? { code: d.code } : {}) }));
const LATE = ['late'], CUSTOMER = ['late', 'customer'];
const RISK_BASE = fromDefaults('risikoKategorien');
const QUALI_BASE = fromDefaults('qualiKategorien');

export const INDUSTRY_TEMPLATES: IndustryTemplate[] = [
  {
    key: 'metall', label: 'Metallverarbeitung', hint: 'Zuschnitt, Stanzen, Umformen, Beschichten, Montage – entspricht den bisherigen Startwerten.',
    lists: Object.fromEntries(TEMPLATE_LISTS.map((k) => [k, fromDefaults(k)])) as Record<TplListKey, TplItem[]>,
    shifts: DEFAULT_SHIFTS,
  },
  {
    key: 'kunststoff', label: 'Kunststoffverarbeitung', hint: 'Spritzgießen, Extrusion, Werkzeugbau, Montage.',
    lists: {
      fehlerarten: L(['Einfallstellen', 'Lunker / Blasen', 'Grat / Überspritzung', 'Schlieren', 'Verformung / Verzug', 'Unvollständige Füllung', 'Bindenaht sichtbar', 'Farbabweichung', 'Maßabweichung', 'Verbrennung / Dieseleffekt', 'Verunreinigung / Einschluss', 'Falsche Kennzeichnung', 'Montagefehler', 'Transport- / Verpackungsschaden', 'Sonstiges'], { Sonstiges: ['rest'] }),
      fehlerorte: L(['Wareneingang', 'Materialtrocknung', 'Spritzgießen', 'Extrusion', 'Nacharbeit / Entgraten', 'Montage', 'Endkontrolle', 'Verpackung / Versand', 'Kundenreklamation'], { Endkontrolle: LATE, 'Verpackung / Versand': LATE, Kundenreklamation: CUSTOMER }),
      abschluss: L(['Nacharbeit durchgeführt', 'Aussortiert / Ausschuss', 'Als Mahlgut zurückgeführt', 'Sonderfreigabe erteilt', 'Kein Fehler (Fehlalarm)', 'An Lieferant zurück']),
      ursachen: L(['Werkzeug / Form', 'Material / Granulat', 'Prozessparameter (Maschineneinstellung)', 'Lieferant', 'Konstruktion / Entwicklung', 'Logistik / Versand', 'Vertrieb / Auftragserfassung', 'Kunde / Anwendung']),
      sfmBereiche: L(['Wareneingang', 'Materialtrocknung', 'Spritzgießen', 'Extrusion', 'Werkzeugbau', 'Montage', 'Endkontrolle', 'Verpackung / Versand', 'Instandhaltung', 'Logistik / Lager']),
      teams: L(['Spritzgießen', 'Extrusion', 'Montage', 'Werkzeugbau', 'Instandhaltung', 'Logistik / Versand', 'Arbeitsvorbereitung', 'QS', 'Technik'], { Spritzgießen: ['production'], Extrusion: ['production'], Montage: ['production'] }),
      pruefling: L(['Neuteil', 'geändertes Teil', 'Erstmuster nach Werkzeugänderung', 'neuer Lieferant']),
      einheiten: L(['mm', 'µm', '°', 'g', '°C', 'bar', 's', '%']),
      risikoKategorien: [...RISK_BASE, { code: 'werkzeug', label: 'Werkzeug / Form' }],
      qualiKategorien: QUALI_BASE,
    },
    shifts: DEFAULT_SHIFTS,
  },
  {
    key: 'lebensmittel', label: 'Lebensmittel', hint: 'Warenannahme, Produktion, Kühlung, Abfüllung und Verpackung – mit Hygiene und HACCP.',
    lists: {
      fehlerarten: L(['Fremdkörper', 'Temperaturabweichung', 'Kennzeichnung / MHD falsch', 'Allergen-Verschleppung', 'Untergewicht / Füllmenge', 'Verpackung undicht / beschädigt', 'Sensorik (Geruch, Geschmack, Aussehen)', 'Mikrobiologie auffällig', 'Hygienemangel', 'Rezepturabweichung', 'Transport- / Verpackungsschaden', 'Sonstiges'], { Sonstiges: ['rest'] }),
      fehlerorte: L(['Warenannahme', 'Lager / Kühllager', 'Vorbereitung', 'Produktion', 'Kühlung / Abkühlen', 'Abfüllung / Verpackung', 'Endkontrolle', 'Versand', 'Kundenreklamation'], { Endkontrolle: LATE, Versand: LATE, Kundenreklamation: CUSTOMER }),
      abschluss: L(['Nachsortiert / Nacharbeit', 'Gesperrt und entsorgt', 'Umetikettiert', 'Sonderfreigabe erteilt', 'Kein Fehler (Fehlalarm)', 'An Lieferant zurück']),
      ursachen: L(['Rohware / Lieferant', 'Rezeptur / Entwicklung', 'Produktion', 'Hygiene / Reinigung', 'Kühlkette / Logistik', 'Verpackung / Etikettierung', 'Vertrieb / Auftragserfassung', 'Kunde / Lagerung beim Kunden']),
      sfmBereiche: L(['Warenannahme', 'Lager / Kühllager', 'Vorbereitung', 'Produktion', 'Abfüllung / Verpackung', 'Versand', 'Reinigung / Hygiene', 'Instandhaltung']),
      teams: L(['Vorbereitung', 'Produktion', 'Verpackung', 'Reinigung', 'Instandhaltung', 'Logistik / Versand', 'QS', 'Technik'], { Vorbereitung: ['production'], Produktion: ['production'], Verpackung: ['production'] }),
      pruefling: L(['Neuprodukt', 'geänderte Rezeptur', 'neuer Lieferant', 'neue Verpackung']),
      einheiten: L(['g', 'kg', 'ml', 'l', '°C', 'pH', '%', 'mm']),
      risikoKategorien: [...RISK_BASE, { code: 'lebensmittel', label: 'Lebensmittelsicherheit (HACCP)' }, { code: 'hygiene', label: 'Hygiene / Reinigung' }],
      qualiKategorien: [...QUALI_BASE, { code: 'hygiene', label: 'Hygiene / HACCP' }],
    },
    shifts: [
      { code: 'frueh', name: 'Früh', start: 5 * 60, end: 13 * 60, order: 0, active: true },
      { code: 'spaet', name: 'Spät', start: 13 * 60, end: 21 * 60, order: 1, active: true },
      { code: 'nacht', name: 'Nacht / Reinigung', start: 21 * 60, end: 5 * 60, order: 2, active: true },
    ],
  },
];
export const templateOf = (k: IndustryKey) => INDUSTRY_TEMPLATES.find((t) => t.key === k)!;
export const industryLabel = (k: IndustryKey | undefined | null) => (k ? INDUSTRY_TEMPLATES.find((t) => t.key === k)?.label ?? k : '');

// ---------- Vorschau / Plan ----------
const norm = (t: string | null | undefined) => (t ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const sameSet = (a: string[] = [], b: string[] = []) => a.length === b.length && a.every((x) => b.includes(x));
const itemsOf = (s: Pick<AppState, 'picklists'>, key: PickListKey): PickItem[] => (s.picklists?.[key]?.length ? s.picklists[key]! : defOf(key).defaults.map((d) => ({ id: d.code ? `${key}:${d.code}` : defaultId(key, d.label), label: d.label, active: true, ...(d.flags?.length ? { flags: [...d.flags] } : {}) })));

export interface ListPlan {
  key: TplListKey; title: string;
  add: PickItem[]; reactivate: PickItem[]; deactivate: PickItem[]; keptUsed: { item: PickItem; n: number }[]; flagChanged: PickItem[]; reordered: boolean;
  next: PickItem[]; changed: boolean;
}
export interface ShiftPlan { next: Shift[]; changed: boolean; problems: string[]; lines: string[] }
export interface TemplatePlan { industry: IndustryKey; mode: TemplateMode; lists: ListPlan[]; shifts: ShiftPlan | null }

/** Was würde die Vorlage an einer Liste ändern? (rein, ohne Store) */
export function planList(s: AppState, key: TplListKey, tpl: TplItem[], mode: TemplateMode): ListPlan {
  const def = defOf(key);
  const cur = itemsOf(s, key);
  const used = usage(s, key);
  const ids = new Set(cur.map((i) => i.id));
  const matchOf = (t: TplItem) => cur.find((i) => (t.code && i.id === `${key}:${t.code}`)) ?? cur.find((i) => norm(i.label) === norm(t.label)) ?? cur.find((i) => (i.formerLabels ?? []).some((f) => norm(f) === norm(t.label)));
  const add: PickItem[] = [], reactivate: PickItem[] = [], flagChanged: PickItem[] = [];
  const matched = new Map<string, PickItem>(); // id → Eintrag nach Vorlage
  const tplOf = new Map<string, TplItem>();     // id → Vorlagen-Eintrag
  const tplOrder: string[] = [];
  for (const t of tpl) {
    const m = matchOf(t);
    if (m) {
      if (matched.has(m.id)) continue;
      let it: PickItem = { ...m };
      if (!m.active) { it = { ...it, active: true }; reactivate.push(it); }
      if (mode === 'angleichen' && def.flags?.length && !sameSet(m.flags, t.flags)) {
        it = { ...it, flags: [...(t.flags ?? [])] };
        if (!it.flags!.length) delete it.flags;
        flagChanged.push(it);
      }
      matched.set(m.id, it); tplOf.set(m.id, t); tplOrder.push(m.id);
    } else {
      let id = t.code ? `${key}:${t.code}` : defaultId(key, t.label);
      if (ids.has(id)) { let n = 2; while (ids.has(`${id}-${n}`)) n++; id = `${id}-${n}`; }
      ids.add(id);
      const it: PickItem = { id, label: t.label.trim(), active: true, ...(t.flags?.length ? { flags: [...t.flags] } : {}) };
      add.push(it); matched.set(id, it); tplOf.set(id, t); tplOrder.push(id);
    }
  }
  const deactivate: PickItem[] = [], keptUsed: { item: PickItem; n: number }[] = [];
  const rest = cur.filter((i) => !matched.has(i.id)).map((i) => {
    if (mode !== 'angleichen' || !i.active || def.fixed) return i;
    const n = used.get(i.id) ?? 0;
    if (n > 0) { keptUsed.push({ item: i, n }); return i; }
    const off = { ...i, active: false }; deactivate.push(off); return off;
  });
  let next: PickItem[] = mode === 'angleichen'
    ? [...tplOrder.map((id) => matched.get(id)!), ...rest]
    : cur.map((i) => matched.get(i.id) ?? i).concat(add);
  // Merkmale, die genau ein aktiver Eintrag trägt (Sammelposten): beim Angleichen gewinnt die Vorlage, sonst der bisherige
  const addIds = new Set(add.map((i) => i.id));
  for (const f of def.singleFlags ?? []) {
    const holders = next.filter((i) => i.active && i.flags?.includes(f));
    const byTpl = (i: PickItem) => !!tplOf.get(i.id)?.flags?.includes(f);
    const keep = holders.length === 1 ? holders[0]
      : holders.length > 1 ? (mode === 'angleichen' ? holders.find(byTpl) : holders.find((h) => !addIds.has(h.id))) ?? holders[0]
      : next.find((i) => i.active && byTpl(i));
    if (!keep) continue;
    next = next.map((i) => {
      const has = !!i.flags?.includes(f), want = i.id === keep.id;
      if (has === want) return i;
      const flags = want ? [...(i.flags ?? []), f] : (i.flags ?? []).filter((x) => x !== f);
      const { flags: _old, ...base } = i;
      return flags.length ? { ...base, flags } : base;
    });
  }
  const curIds = cur.map((i) => i.id);
  const reordered = mode === 'angleichen' && next.map((i) => i.id).filter((id) => curIds.includes(id)).join('|') !== curIds.join('|');
  const changed = JSON.stringify(next) !== JSON.stringify(cur);
  return { key, title: def.title, add, reactivate, deactivate, keptUsed, flagChanged, reordered, next, changed };
}

/** Schichtmodell der Vorlage: gleicher Code bzw. Name wird angepasst, neue werden angelegt, übrige aktive deaktiviert (nie gelöscht) */
export function planShifts(s: AppState, tpl: Shift[]): ShiftPlan {
  const cur = allShifts(s);
  const used = new Set<string>();
  const lines: string[] = [];
  const out: Shift[] = [];
  for (const t of tpl) {
    const m = cur.find((x) => x.code === t.code && !used.has(x.code)) ?? cur.find((x) => norm(x.name) === norm(t.name) && !used.has(x.code));
    if (m) {
      used.add(m.code);
      const n = { ...m, name: t.name, start: t.start, end: t.end, active: true };
      if (n.name !== m.name || n.start !== m.start || n.end !== m.end || !m.active) lines.push(`${m.name} ${shiftRange(m)} → ${n.name} ${shiftRange(n)}${m.active ? '' : ' (wieder aktiv)'}`);
      out.push(n);
    } else {
      const code = codeFor(t.name, [...cur.map((x) => x.code), ...out.map((x) => x.code)]);
      out.push({ ...t, code, active: true });
      lines.push(`neu: ${t.name} ${shiftRange(t)}`);
    }
  }
  cur.filter((x) => !used.has(x.code)).forEach((x) => { out.push({ ...x, active: false }); if (x.active) lines.push(`deaktiviert: ${x.name} ${shiftRange(x)}`); });
  const next = out.map((x, i) => ({ ...x, order: i }));
  const changed = JSON.stringify(next.map((x) => [x.code, x.name, x.start, x.end, x.active])) !== JSON.stringify(cur.map((x) => [x.code, x.name, x.start, x.end, x.active]));
  return { next, changed, problems: shiftProblems(next), lines };
}

export function planTemplate(s: AppState, industry: IndustryKey, mode: TemplateMode, opt: { lists?: readonly TplListKey[]; shifts?: boolean } = {}): TemplatePlan {
  const t = templateOf(industry);
  const keys = opt.lists ?? TEMPLATE_LISTS;
  return { industry, mode, lists: keys.map((k) => planList(s, k, t.lists[k], mode)), shifts: opt.shifts === false ? null : planShifts(s, t.shifts) };
}

const n = (x: number, one: string, many: string) => `${x} ${x === 1 ? one : many}`;
export const listSummary = (p: ListPlan) => [p.add.length && n(p.add.length, 'neu', 'neu'), p.reactivate.length && n(p.reactivate.length, 'wieder aktiv', 'wieder aktiv'), p.deactivate.length && n(p.deactivate.length, 'deaktiviert', 'deaktiviert'), p.flagChanged.length && n(p.flagChanged.length, 'Merkmal angepasst', 'Merkmale angepasst'), p.reordered && 'Reihenfolge wie Vorlage', p.keptUsed.length && `${p.keptUsed.length} benutzt, bleibt aktiv`].filter(Boolean).join(' · ') || 'keine Änderung';

type Log = { entityType: 'system'; entityId: string; ref: string; text: string };
/** Plan auf einen Stand anwenden (rein) – liefert neuen Stand und Audit-Einträge */
export function applyPlan(s: AppState, plan: TemplatePlan): { state: AppState; logs: Log[] } {
  const label = templateOf(plan.industry).label, how = MODE_LABEL[plan.mode];
  const logs: Log[] = [];
  let picklists = { ...(s.picklists ?? {}) };
  for (const p of plan.lists.filter((x) => x.changed)) {
    picklists = { ...picklists, [p.key]: p.next };
    const det = [p.add.length && `neu: ${p.add.map((i) => `„${i.label}“`).join(', ')}`, p.reactivate.length && `wieder aktiv: ${p.reactivate.map((i) => `„${i.label}“`).join(', ')}`, p.deactivate.length && `deaktiviert: ${p.deactivate.map((i) => `„${i.label}“`).join(', ')}`, p.flagChanged.length && `Merkmale angepasst: ${p.flagChanged.map((i) => `„${i.label}“`).join(', ')}`].filter(Boolean).join(' · ');
    logs.push({ entityType: 'system', entityId: `picklist:${p.key}`, ref: `Auswahlliste ${p.title}`, text: `Branchen-Vorlage ${label} (${how}): ${det || 'Reihenfolge wie Vorlage'}` });
  }
  const sh = plan.shifts && plan.shifts.changed && !plan.shifts.problems.length ? plan.shifts : null;
  if (sh) logs.push({ entityType: 'system', entityId: 'shifts', ref: 'Schichten', text: `Branchen-Vorlage ${label}: ${sh.lines.join(' · ')}` });
  const changed = logs.length;
  logs.push({ entityType: 'system', entityId: 'industry', ref: 'Branchen-Vorlage', text: `Branchen-Vorlage ${label} angewendet (${how}) – ${changed ? `${n(plan.lists.filter((x) => x.changed).length, 'Liste', 'Listen')} geändert${sh ? ', Schichtmodell übernommen' : ''}` : 'keine Änderung nötig'}` });
  return { state: { ...s, picklists, ...(sh ? { shifts: sh.next } : {}), industry: plan.industry }, logs };
}

export const actTemplate = {
  /** Übernimmt die Vorlage in einem Schritt (nur Host und Administrator, wie template_apply). false bei fehlenden Rechten oder ungültigen Schichten. */
  apply(industry: IndustryKey, mode: TemplateMode, opt: { lists?: readonly TplListKey[]; shifts?: boolean } = {}): TemplatePlan | null {
    const s = getState();
    if (s.role !== 'leitung' || !['host', 'admin'].includes(s.userLevel ?? '')) return null; // Datenbank: template_apply nur Host/Administrator
    const plan = planTemplate(s, industry, mode, opt);
    if (plan.shifts?.changed && plan.shifts.problems.length) return null;
    const { state: next, logs } = applyPlan(s, plan);
    const cloud = auswahllistenCloud();
    if (cloud) {
      // Supabase: Listen und Branche in einem Schritt über template_apply; das Schichtmodell nur mit, wenn auch die
      // Stammdaten über Supabase laufen – sonst bleibt es lokal (mit lokalem Audit-Eintrag).
      const takeShifts = !!plan.shifts?.changed && !plan.shifts.problems.length;
      const shiftsCloud = !!stammdatenCloud();
      setSlices({ picklists: next.picklists, industry: next.industry, ...(takeShifts && shiftsCloud ? { shifts: next.shifts } : {}) });
      if (takeShifts && !shiftsCloud) commit((x) => ({ ...x, shifts: next.shifts }), logs.filter((l) => l.entityId === 'shifts'));
      background(cloud.applyTemplate(plan, takeShifts && shiftsCloud));
      return plan;
    }
    commit((x) => applyPlan(x, planTemplate(x, industry, mode, opt)).state, logs);
    return plan;
  },
};

