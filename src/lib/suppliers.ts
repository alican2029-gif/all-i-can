// Lieferantenstamm je Firma (AP 3a). Grundsätze wie beim Artikelstamm:
//  · Datensätze behalten den eingetragenen Lieferanten-Text (Snapshot) und speichern zusätzlich den Verweis supplierId.
//  · Freitext bleibt erlaubt und wird gelb als „nicht im Lieferantenstamm“ markiert; die Zuordnungshilfe hängt ihn später an.
//  · Treffer über Nummer, Name und Aliase (frühere Namen, Schreibweisen) – Rechtsform und Satzzeichen zählen nicht.
//  · Nichts wird gelöscht, nur deaktiviert oder zusammengeführt. Pflegen dürfen Host, Administrator und QM-Leitung.
//  · Unterschriebene Maßprotokolle und freigegebene 8D bekommen nachträglich keinen Verweis (Siegel) – sie zählen über Name/Alias.
//  · Mit Supabase (Bereich „lieferanten“): gleiche Prüfungen, Store sofort ändern, im Hintergrund speichern bzw. RPC
//    (suppliers_import, supplier_assign, supplier_merge); den Audit-Eintrag schreibt die Datenbank.
import type { AppState, RatingRule, RepeatRule, Supplier, SupplierAuditItem, SupplierRules, SupplierScorecard } from '../types';
import { checklistError, checklistToRow, cleanChecklist, DEFAULT_CHECKLIST, isSupplierAudit, supplierAuditResult } from './supplierAudit';
import { DEFAULT_RULES, repeatRuleError, repeatToRow, supplierKpis } from './supplierKpi';
import { buildScorecardSnap, DEFAULT_RATING, rate, ratingRuleError, ratingToRow, scorecardSealInput } from './supplierRating';
import { currentName } from './auth';
import { importRow, type SupplierImportRow } from './supplierDb';
import { background, lieferantenCloud, type LieferantenWriter } from './cloudWrite';
import { commit, getState, setSlices } from './store';
import { sha256, todayISO, uuid } from './util';
import { checkSupplier as check, cleanSupplier, emptySupplier, matchSupplier, normNr, supplierNorm, SUPPLIER_LABEL as LBL, type SupplierInput } from './supplierMatch';
export { cleanSupplier, emptySupplier, supplierNorm, type SupplierInput };
/** Prüfungen wie in der Datenbank; null = in Ordnung */
export const checkSupplier = (d: SupplierInput, exceptId?: string, s: AS = st()) => check(d, suppliersOf(s), exceptId);

type AS = Pick<AppState, 'suppliers' | 'orders' | 'protocols' | 'reports' | 'risks' | 'defects'> & Partial<Pick<AppState, 'audits'>>;
const EMPTY = { orders: [], protocols: [], reports: [], defects: [] } as unknown as AS;
const st = (): AS => { try { return getState() ?? EMPTY; } catch { return EMPTY; } };
const clean = (t?: string | null) => (t ?? '').trim().replace(/\s+/g, ' ');
const now = () => new Date().toISOString();


export function supplierOfText(text?: string | null, s: AS = st()): Supplier | undefined { return matchSupplier(text, suppliersOf(s)); }
export const suppliersOf = (s: AS = st()): Supplier[] => s.suppliers ?? [];
export const supplierById = (id?: string | null, s: AS = st()) => (id ? suppliersOf(s).find((x) => x.id === id) : undefined);
export const supplierLabel = (x: Pick<Supplier, 'nr' | 'name'>) => (x.nr ? `${x.nr} – ${x.name}` : x.name);

/** Verweis zuerst, sonst Text */
export const resolveSupplier = (text?: string | null, id?: string | null, s: AS = st()) => supplierById(id, s) ?? supplierOfText(text, s);
/** Verweis für einen neu eingetragenen Text (nur aktive Lieferanten) */
export const supplierIdForText = (text?: string | null, s: AS = st()) => { const x = supplierOfText(text, s); return x?.active ? x.id : undefined; };

export function searchSuppliers(q: string, s: AS = st(), limit = 12): Supplier[] {
  const t = clean(q).toLowerCase(); const k = supplierNorm(q);
  const act = suppliersOf(s).filter((x) => x.active);
  if (!t) return [...act].sort((a, b) => a.name.localeCompare(b.name, 'de')).slice(0, limit);
  const score = (x: Supplier) => {
    if (x.nr && x.nr.toLowerCase() === t) return 0;
    if (supplierNorm(x.name) === k) return 1;
    if (x.aliases.some((a) => supplierNorm(a) === k)) return 2;
    if (x.nr.toLowerCase().startsWith(t) || x.name.toLowerCase().startsWith(t)) return 3;
    if ((k && supplierNorm(x.name).includes(k)) || x.name.toLowerCase().includes(t)) return 4;
    if (k && x.aliases.some((a) => supplierNorm(a).includes(k))) return 5;
    if (x.city.toLowerCase().includes(t)) return 6;
    return 9;
  };
  return act.map((x) => [x, score(x)] as const).filter(([, n]) => n < 9).sort((a, b) => a[1] - b[1] || a[0].name.localeCompare(b[0].name, 'de')).slice(0, limit).map(([x]) => x);
}

// ---------- Verwendung und Zuordnungshilfe ----------
export type SupplierModule = 'orders' | 'protocols' | 'reports' | 'risks' | 'defects' | 'audits';
export const MODULE_LABEL: Record<SupplierModule, string> = { orders: 'Prüfaufträge', protocols: 'Maßprotokolle', reports: '8D-Reports', risks: 'Risiken', defects: 'Fehlermeldungen', audits: 'Lieferantenaudits' };
const ZERO = (): Record<SupplierModule, number> => ({ orders: 0, protocols: 0, reports: 0, risks: 0, defects: 0, audits: 0 });
interface Use { mod: SupplierModule; id: string; text: string; supplierId?: string; sealed: boolean }
export function supplierUses(s: AS = st()): Use[] {
  const out: Use[] = [];
  for (const o of s.orders ?? []) out.push({ mod: 'orders', id: o.id, text: o.supplier ?? '', supplierId: o.supplierId, sealed: false });
  for (const p of s.protocols ?? []) out.push({ mod: 'protocols', id: p.id, text: p.lieferant ?? '', supplierId: p.supplierId, sealed: p.status === 'freigegeben' });
  for (const r of s.reports ?? []) out.push({ mod: 'reports', id: r.id, text: r.supplier ?? '', supplierId: r.supplierId, sealed: r.status === 'freigegeben' });
  for (const r of s.risks ?? []) out.push({ mod: 'risks', id: r.id, text: r.supplier ?? '', supplierId: r.supplierId, sealed: false });
  for (const d of s.defects ?? []) out.push({ mod: 'defects', id: d.id, text: d.supplier ?? '', supplierId: d.supplierId, sealed: false });
  for (const a of s.audits ?? []) if (isSupplierAudit(a)) out.push({ mod: 'audits', id: a.id, text: a.body ?? '', supplierId: a.supplierId, sealed: a.status === 'abgeschlossen' });
  return out.filter((u) => clean(u.text) || u.supplierId);
}
/** Wie oft ein Lieferant verwendet wird (Verweis oder Name/Alias) – je Modul */
export function usageOf(x: Supplier, s: AS = st()): Partial<Record<SupplierModule, number>> {
  const keys = new Set([x.name, ...x.aliases].map(supplierNorm).filter(Boolean));
  const out: Partial<Record<SupplierModule, number>> = {};
  for (const u of supplierUses(s)) if (u.supplierId === x.id || (!u.supplierId && keys.has(supplierNorm(u.text)))) out[u.mod] = (out[u.mod] ?? 0) + 1;
  return out;
}
export const isUsed = (x: Supplier, s: AS = st()) => supplierUses(s).some((u) => u.supplierId === x.id);

/** Freitexte ohne Verweis, gruppiert nach normiertem Text, mit Vorschlag aus dem Stamm */
export interface OpenText { key: string; text: string; variants: string[]; count: Partial<Record<SupplierModule, number>>; total: number; open: number; suggestion?: Supplier }
export function openSupplierTexts(s: AS = st()): OpenText[] {
  const m = new Map<string, OpenText>();
  for (const u of supplierUses(s)) {
    if (u.supplierId) continue;
    const t = clean(u.text); const k = supplierNorm(t); if (!k) continue;
    const e = m.get(k) ?? { key: k, text: t, variants: [], count: {}, total: 0, open: 0 };
    if (!e.variants.includes(t)) e.variants.push(t);
    e.count[u.mod] = (e.count[u.mod] ?? 0) + 1; e.total++; if (!u.sealed) e.open++;
    m.set(k, e);
  }
  const act = suppliersOf(s).filter((x) => x.active);
  // Nur versiegelte Einträge, die schon über Name/Alias erkannt werden, sind erledigt (zählen über den Alias)
  return [...m.values()].filter((e) => e.open > 0 || !supplierOfText(e.text, s)).map((e) => ({ ...e, suggestion: supplierOfText(e.text, s)?.active ? supplierOfText(e.text, s) : act.find((x) => {
    const n = supplierNorm(x.name); return n.length >= 4 && (n.includes(e.key) || e.key.includes(n));
  }) })).sort((a, b) => b.total - a.total || a.text.localeCompare(b.text, 'de'));
}

// ---------- Pflegen ----------
export const canEditSuppliers = () => st() !== EMPTY && getState().role === 'leitung';
export type Res = { ok: boolean; msg: string };
const OK = (msg: string): Res => ({ ok: true, msg });
const NO = (msg: string): Res => ({ ok: false, msg });
const RIGHTS = 'Den Lieferantenstamm pflegen dürfen Host, Administrator und QM-Leitung.';
const AUDIT = { entityType: 'system' as const, entityId: 'lieferanten', ref: 'Lieferanten' };
type Slices = Partial<Pick<AppState, 'suppliers' | 'orders' | 'protocols' | 'reports' | 'risks' | 'defects' | 'audits' | 'supplierRules'>>;
/** Lieferanten-Regeln der Firma (Standard, solange nichts gespeichert ist) */
export const ratingRuleOf = (): RatingRule => rulesOf().rating ?? DEFAULT_RATING;
export const scorecardsOf = (supplierId: string, year?: number) => (st() as Partial<AppState>).supplierScorecards?.filter((c) => c.supplierId === supplierId && (year === undefined || c.year === year)).sort((a, b) => a.year - b.year || a.version - b.version) ?? [];
/** Siegel einer Scorecard nachrechnen (gleiche Formel wie die Datenbank) */
export const scorecardSealOk = (c: SupplierScorecard) => sha256(scorecardSealInput(c)) === c.hash;
/** Live-Stand einer Jahres-Scorecard (vor der Freigabe) */
export function scorecardSnapFor(x: Supplier, year: number, s: AppState = getState()) {
  const from = `${year}-01-01`, to = `${year}-12-31`;
  const rule = s.supplierRules?.rating ?? DEFAULT_RATING;
  const k = supplierKpis({ suppliers: (s.suppliers ?? []).map((y) => (y.id === x.id ? { ...y, active: true } : y)), orders: s.orders, defects: s.defects, reports: s.reports, from, to, today: todayISO() < to ? todayISO() : to, rules: s.supplierRules ?? DEFAULT_RULES }).find((y) => y.supplier.id === x.id)!;
  const audit = supplierAuditResult(s.audits ?? [], x, s.suppliers ?? [], to);
  return buildScorecardSnap(x, year, k, rate(k, audit?.pct ?? null, rule), rule, s.defects, from, to, audit);
}
/** Audit-Checkliste der Firma (Startwerte, solange nichts gespeichert ist) */
export const checklistOf = (): SupplierAuditItem[] => rulesOf().checklist ?? DEFAULT_CHECKLIST;
/** Ergebnis des letzten freigegebenen Lieferantenaudits bis `to` (Kriterium „Audit“) */
export const auditResultOf = (x: Supplier, to: string, s: Pick<AppState, 'audits' | 'suppliers'> = getState()) => supplierAuditResult(s.audits ?? [], x, s.suppliers ?? [], to);
export const rulesOf = (): SupplierRules => { try { return getState().supplierRules ?? DEFAULT_RULES; } catch { return DEFAULT_RULES; } };
function save(fn: (x: AppState) => Slices, text: string, cloud: (w: LieferantenWriter) => Promise<void>) {
  const w = lieferantenCloud();
  if (w) { setSlices(fn(getState())); background(cloud(w)); return; }
  commit((x) => ({ ...x, ...fn(x) }), { ...AUDIT, text });
}


const diffText = (a: Supplier, b: SupplierInput) => (Object.keys(LBL) as (keyof SupplierInput)[])
  .filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map((k) => LBL[k]);

/** Verweis auf alle offenen Datensätze mit diesem Text setzen (Siegel bleiben unberührt) */
function linkTexts(x: AppState, keys: Set<string>, id: string, onlyEmpty = true): Slices & { n: Record<SupplierModule, number> } {
  const n = ZERO();
  const hit = (mod: SupplierModule, text: string, cur?: string, sealed = false) => {
    if (sealed || (onlyEmpty ? !!cur : false) || !keys.has(supplierNorm(text))) return false;
    n[mod]++; return true;
  };
  return {
    orders: x.orders.map((o) => (hit('orders', o.supplier, o.supplierId) ? { ...o, supplierId: id } : o)),
    protocols: x.protocols.map((p) => (hit('protocols', p.lieferant, p.supplierId, p.status === 'freigegeben') ? { ...p, supplierId: id } : p)),
    reports: x.reports.map((r) => (hit('reports', r.supplier, r.supplierId, r.status === 'freigegeben') ? { ...r, supplierId: id } : r)),
    risks: (x.risks ?? []).map((r) => (hit('risks', r.supplier, r.supplierId) ? { ...r, supplierId: id } : r)),
    defects: x.defects.map((d) => (hit('defects', d.supplier ?? '', d.supplierId) ? { ...d, supplierId: id } : d)),
    audits: (x.audits ?? []).map((a) => (isSupplierAudit(a) && hit('audits', a.body ?? '', a.supplierId, a.status === 'abgeschlossen') ? { ...a, supplierId: id } : a)),
    n,
  };
}
const countText = (n: Record<SupplierModule, number>) => (Object.keys(n) as SupplierModule[]).filter((k) => n[k]).map((k) => `${n[k]} ${MODULE_LABEL[k]}`).join(', ') || 'keine offenen Datensätze';

export const actSuppliers = {
  create(input: SupplierInput): Res & { id?: string } {
    if (!canEditSuppliers()) return NO(RIGHTS);
    const d = cleanSupplier(input); const err = checkSupplier(d); if (err) return NO(err);
    const t = now(); const x: Supplier = { id: uuid(), ...d, active: true, source: 'manuell', createdAt: t, updatedAt: t };
    save((y) => ({ suppliers: [...(y.suppliers ?? []), x] }), `Lieferant angelegt: ${supplierLabel(x)}`, (w) => w.saveSupplier(x, true));
    return { ...OK('Lieferant angelegt.'), id: x.id };
  },
  update(id: string, input: SupplierInput): Res {
    if (!canEditSuppliers()) return NO(RIGHTS);
    const a = supplierById(id); if (!a) return NO('Lieferant nicht gefunden.');
    const d = cleanSupplier(input);
    if (a.nr && d.nr !== a.nr && isUsed(a)) return NO(`Die Nummer ${a.nr} ist fest, weil der Lieferant schon in Datensätzen verwendet wird.`);
    const err = checkSupplier(d, id); if (err) return NO(err);
    const parts = diffText(a, d); if (!parts.length) return OK('');
    const patch: Partial<Supplier> = {};
    for (const k of Object.keys(LBL) as (keyof SupplierInput)[]) if (JSON.stringify(a[k]) !== JSON.stringify(d[k])) (patch as Record<string, unknown>)[k] = d[k];
    const nx: Supplier = { ...a, ...d, updatedAt: now() };
    save((y) => ({ suppliers: (y.suppliers ?? []).map((x) => (x.id === id ? nx : x)) }), `Lieferant ${a.name} geändert: ${parts.join(', ')}`, (w) => w.saveSupplier(nx, false, patch));
    return OK('Gespeichert.');
  },
  /** Deaktivieren statt löschen: nicht mehr wählbar, bleibt in allen Datensätzen und Auswertungen erhalten */
  setActive(id: string, active: boolean): Res {
    if (!canEditSuppliers()) return NO(RIGHTS);
    const a = supplierById(id); if (!a) return NO('Lieferant nicht gefunden.');
    if (a.active === active) return OK('');
    if (active) { const err = checkSupplier({ ...a }, id); if (err) return NO(err); }
    const nx = { ...a, active, updatedAt: now() };
    save((y) => ({ suppliers: (y.suppliers ?? []).map((x) => (x.id === id ? nx : x)) }), `Lieferant ${a.name} ${active ? 'wieder aktiviert' : 'deaktiviert (bleibt in Datensätzen erhalten)'}`, (w) => w.saveSupplier(nx, false, { active }));
    return OK(active ? 'Wieder aktiviert.' : 'Deaktiviert – bleibt in allen Datensätzen erhalten.');
  },
  /** Zuordnungshilfe: Freitext an einen Lieferanten hängen; der Text wird Alias, wenn er weder Name noch Alias ist */
  assign(text: string, supplierId: string): Res {
    if (!canEditSuppliers()) return NO(RIGHTS);
    const a = supplierById(supplierId); if (!a) return NO('Lieferant nicht gefunden.');
    if (!a.active) return NO('Deaktivierte Lieferanten sind nicht wählbar.');
    const t = clean(text); const k = supplierNorm(t); if (!k) return NO('Kein Text zum Zuordnen.');
    const other = suppliersOf().find((x) => x.active && x.id !== a.id && (supplierNorm(x.name) === k || x.aliases.some((y) => supplierNorm(y) === k)));
    if (other) return NO(`„${t}“ gehört schon zu Lieferant ${other.name}.`);
    if (a.aliases.length >= 50 && supplierNorm(a.name) !== k && !a.aliases.some((y) => supplierNorm(y) === k)) return NO('Höchstens 50 Aliase.');
    const newAlias = supplierNorm(a.name) !== k && !a.aliases.some((y) => supplierNorm(y) === k);
    const preview = linkTexts(getState(), new Set([k]), a.id).n;
    save((y) => {
      const { n: _n, ...sl } = linkTexts(y, new Set([k]), a.id);
      return { ...sl, suppliers: newAlias ? (y.suppliers ?? []).map((x) => (x.id === a.id ? { ...x, aliases: [...x.aliases, t], updatedAt: now() } : x)) : y.suppliers };
    }, `Lieferant ${a.name}: Freitext „${t}“ zugeordnet – ${countText(preview)}${newAlias ? ' (als Alias übernommen)' : ''}`, (w) => w.assign(t, a.id));
    return OK(`„${t}“ → ${a.name}: ${countText(preview)}${newAlias ? ', als Alias übernommen' : ''}.`);
  },
  /** Doppelt angelegte Lieferanten zusammenführen: from wird deaktiviert, Name und Aliase wandern nach into */
  merge(fromId: string, intoId: string): Res {
    if (!canEditSuppliers()) return NO(RIGHTS);
    const f = supplierById(fromId); const i = supplierById(intoId);
    if (!f || !i) return NO('Lieferant nicht gefunden.');
    if (f.id === i.id) return NO('Bitte zwei verschiedene Lieferanten wählen.');
    if (!i.active) return NO('Ziel ist deaktiviert – bitte zuerst aktivieren.');
    const target = `${i.name}${i.nr ? ` (${i.nr})` : ''}`;
    const into = cleanSupplier({ ...i, aliases: [...i.aliases, f.name, ...f.aliases] });
    into.aliases = into.aliases.slice(0, 50);
    let moved = ZERO();
    const relink = (y: AppState) => {
      const n = ZERO();
      const mv = <T extends { supplierId?: string }>(mod: SupplierModule, arr: T[], sealed: (t: T) => boolean) =>
        arr.map((t) => (t.supplierId === f.id && !sealed(t) ? (n[mod]++, { ...t, supplierId: i.id }) : t));
      const out = {
        orders: mv('orders', y.orders, () => false), protocols: mv('protocols', y.protocols, (p) => p.status === 'freigegeben'),
        reports: mv('reports', y.reports, (r) => r.status === 'freigegeben'), risks: mv('risks', y.risks ?? [], () => false), defects: mv('defects', y.defects, () => false),
        audits: mv('audits', y.audits ?? [], (a) => a.status === 'abgeschlossen'),
      };
      moved = n; return out;
    };
    relink(getState());
    const preview = countText(moved);
    save((y) => ({
      ...relink(y),
      suppliers: (y.suppliers ?? []).map((x) => (x.id === f.id ? { ...x, active: false, note: `${x.note}\nZusammengeführt in ${target}`.trim().slice(0, 2000), updatedAt: now() }
        : x.id === i.id ? { ...x, aliases: into.aliases, updatedAt: now() } : x)),
    }), `Lieferant ${f.name} zusammengeführt in ${target} – ${preview}`, (w) => w.merge(f.id, i.id));
    return OK(`${f.name} → ${i.name} zusammengeführt (${preview}).`);
  },
  /** Wiederholfehler-Regel je Firma (AP 3b) */
  saveRepeatRule(r: RepeatRule): Res {
    if (!canEditSuppliers()) return NO('Die Regeln ändern dürfen Host, Administrator und QM-Leitung.');
    const rule: RepeatRule = { ...r, criticalTypes: [...new Set(r.criticalTypes.map((t) => t.trim()).filter(Boolean))] };
    const err = repeatRuleError(rule); if (err) return NO(err);
    const old = rulesOf().repeat;
    if (JSON.stringify(old) === JSON.stringify(rule)) return OK('');
    const text = `Wiederholfehler-Regel: ${rule.count}× gleiche Fehlerart in ${rule.days} Tagen, kritisch ${rule.criticalCount}×${rule.criticalTypes.length ? ` (kritisch: ${rule.criticalTypes.join(', ')})` : ''}${rule.blockedCritical ? ', Sofort-Sperre gilt als kritisch' : ''}`;
    save((y) => ({ supplierRules: { ...(y.supplierRules ?? DEFAULT_RULES), repeat: rule } }), text, (w) => w.saveRules('repeat', repeatToRow(rule), text));
    return OK('Regel gespeichert.');
  },
  /** A/B/C-Bewertung je Firma (AP 3c) */
  saveRatingRule(r: RatingRule): Res {
    if (!canEditSuppliers()) return NO('Die Regeln ändern dürfen Host, Administrator und QM-Leitung.');
    const err = ratingRuleError(r); if (err) return NO(err);
    if (JSON.stringify(ratingRuleOf()) === JSON.stringify(r)) return OK('');
    const text = `Bewertungsregel: Qualität ${r.wQuality} %, Audit ${r.wAudit} %, Liefertreue ${r.wDelivery} % · PPM bis ${r.ppmGood} = 100 Punkte, ab ${r.ppmBad} = 0 · A ab ${r.aMin}, B ab ${r.bMin} Punkten`;
    save((y) => ({ supplierRules: { ...(y.supplierRules ?? DEFAULT_RULES), rating: r } }), text, (w) => w.saveRules('rating', ratingToRow(r), text));
    return OK('Bewertungsregel gespeichert.');
  },
  /** Audit-Checkliste je Firma (AP 3e): ganze Liste speichern; Fragen werden deaktiviert, nie gelöscht */
  saveChecklist(items: SupplierAuditItem[]): Res {
    if (!canEditSuppliers()) return NO('Die Audit-Checkliste ändern dürfen Host, Administrator und QM-Leitung.');
    const before = rulesOf().checklist;
    const list = cleanChecklist(items);
    const err = checklistError(list, before ?? DEFAULT_CHECKLIST); if (err) return NO(err);
    const old = before ?? DEFAULT_CHECKLIST;
    if (before && JSON.stringify(before) === JSON.stringify(list)) return OK('');
    const oldBy = new Map(old.map((x) => [x.code, x]));
    const added = list.filter((x) => !oldBy.has(x.code)).length;
    const changed = list.filter((x) => { const o = oldBy.get(x.code); return o && (o.text !== x.text || o.group !== x.group || o.hint !== x.hint || o.evidence !== x.evidence); }).length;
    const off = list.filter((x) => !x.active && oldBy.get(x.code)?.active !== false).length;
    const on = list.filter((x) => x.active && oldBy.get(x.code)?.active === false).length;
    const moved = list.filter((x) => oldBy.has(x.code)).map((x) => x.code).join() !== old.filter((x) => list.some((y) => y.code === x.code)).map((x) => x.code).join();
    const parts = [added && `${added} neu`, changed && `${changed} geändert`, off && `${off} deaktiviert`, on && `${on} wieder aktiv`, moved && 'Reihenfolge geändert'].filter(Boolean).join(', ');
    const text = `Audit-Checkliste gespeichert: ${list.filter((x) => x.active).length} aktive Fragen${parts ? ` (${parts})` : ''} – gilt für neue Lieferantenaudits`;
    save((y) => ({ supplierRules: { ...(y.supplierRules ?? DEFAULT_RULES), checklist: list } }), text, (w) => w.saveRules('checklist', checklistToRow(list) as unknown as Record<string, unknown>, text));
    return OK('Audit-Checkliste gespeichert – gilt für neu geplante Lieferantenaudits.');
  },
  /** Jahres-Scorecard freigeben (AP 3c): Stand einfrieren und versiegeln; neue Version nur mit Begründung */
  async releaseScorecard(supplierId: string, year: number, reason: string): Promise<Res> {
    if (!canEditSuppliers()) return NO('Scorecards freigeben dürfen Host, Administrator und QM-Leitung.');
    const x = supplierById(supplierId); if (!x) return NO('Lieferant nicht gefunden.');
    if (year > Number(todayISO().slice(0, 4))) return NO('Jahr liegt in der Zukunft.');
    const prev = scorecardsOf(supplierId, year);
    const why = reason.trim();
    if (prev.length && !why) return NO('Für eine neue Version ist eine Begründung Pflicht.');
    if (why.length > 1000) return NO('Begründung: höchstens 1000 Zeichen.');
    const snap = scorecardSnapFor(x, year);
    const w = lieferantenCloud();
    if (w) {
      try { const c = await w.releaseScorecard(x.id, year, why, JSON.stringify(snap)); setSlices({ supplierScorecards: [...(getState().supplierScorecards ?? []).filter((y) => y.id !== c.id), c] }); return OK(`Scorecard ${year} freigegeben (Version ${c.version}).`); }
      catch { return NO(''); }
    }
    const c: SupplierScorecard = { id: uuid(), supplierId: x.id, year, version: prev.length + 1, releasedAt: new Date().toISOString(), by: currentName() ?? 'QM-Leitung', reason: why, cls: snap.rating.class, score: snap.rating.total, snap, hash: '' };
    c.hash = sha256(scorecardSealInput(c));
    commit((y) => ({ ...y, supplierScorecards: [...(y.supplierScorecards ?? []), c] }), { ...AUDIT, text: `Scorecard ${year} ${x.name} freigegeben – Version ${c.version}, Klasse ${c.cls ?? 'nicht bewertbar'}${c.score !== null ? ` (${String(c.score).replace('.', ',')} Punkte)` : ''}${why ? `, Grund: „${why.slice(0, 60)}“` : ''}, SHA-256 ${c.hash.slice(0, 16)}…` });
    return OK(`Scorecard ${year} freigegeben (Version ${c.version}).`);
  },
  applyImport(plan: SupplierImportPlan): Res {
    if (!canEditSuppliers()) return NO(RIGHTS);
    const lines = plan.lines.filter((l) => l.kind === 'neu' || l.kind === 'geaendert');
    if (!lines.length) return NO('Keine neuen oder geänderten Zeilen.');
    if (plan.lines.some((l) => l.kind === 'fehler')) return NO('Bitte zuerst die fehlerhaften Zeilen in der Datei korrigieren – übernommen wird nur ganz oder gar nicht.');
    const t = now();
    const summary = `CSV-Import ${plan.fileName || ''}: ${plan.count.neu} neu, ${plan.count.geaendert} geändert`.replace('  ', ' ');
    const rows: SupplierImportRow[] = lines.map((l) => l.row_);
    save((y) => {
      let list = [...(y.suppliers ?? [])];
      for (const l of lines) {
        if (l.kind === 'neu') list.push({ ...emptySupplier(), ...l.data, id: l.id, active: true, source: 'csv', createdAt: t, updatedAt: t } as Supplier);
        else list = list.map((x) => (x.id === l.id ? { ...x, ...l.data, updatedAt: t } : x));
      }
      return { suppliers: list };
    }, summary, (w) => w.importSuppliers(rows, summary));
    return OK(`${plan.count.neu} neu, ${plan.count.geaendert} geändert übernommen.`);
  },
};

// ---------- CSV-Import aus dem ERP ----------
export const SUPPLIER_FIELDS = [
  { key: 'nr', label: 'Nummer', syn: ['nummer', 'lieferantennummer', 'lieferantennr', 'liefnr', 'kreditor', 'kreditorennummer', 'kreditorennr', 'nr', 'id'] },
  { key: 'name', label: 'Name', syn: ['name', 'lieferant', 'firma', 'firmenname', 'bezeichnung', 'name1'] },
  { key: 'aliases', label: 'Aliase', syn: ['alias', 'aliase', 'früherername', 'fruehererame', 'kurzname', 'suchbegriff', 'matchcode'] },
  { key: 'street', label: 'Straße', syn: ['straße', 'strasse', 'adresse', 'anschrift'] },
  { key: 'zip', label: 'PLZ', syn: ['plz', 'postleitzahl'] },
  { key: 'city', label: 'Ort', syn: ['ort', 'stadt'] },
  { key: 'country', label: 'Land', syn: ['land', 'country', 'länderkennzeichen'] },
  { key: 'contactName', label: 'Ansprechperson', syn: ['ansprechperson', 'ansprechpartner', 'kontakt', 'kontaktperson'] },
  { key: 'contactEmail', label: 'E-Mail', syn: ['email', 'e-mail', 'mail'] },
  { key: 'contactPhone', label: 'Telefon', syn: ['telefon', 'tel', 'phone', 'telefonnummer'] },
] as const;
export type SupplierCsvKey = (typeof SUPPLIER_FIELDS)[number]['key'];
export const SUPPLIER_TEMPLATE = 'Nummer;Name;Aliase;Straße;PLZ;Ort;Land;Ansprechperson;E-Mail;Telefon\n'
  + '70010;Gusswerk Ost AG;GW Ost|Gießerei Ost;Industriestraße 4;4020;Linz;AT;Eva Muster;einkauf@gusswerk-ost.example;+43 732 000000\n'
  + '70020;Präzisionsdreherei Muster GmbH;PDM;Werkweg 12;5020;Salzburg;AT;Max Beispiel;qs@pdm.example;\n';

export function mapSupplierHeader(h: string[]): Partial<Record<SupplierCsvKey, number>> {
  const m: Partial<Record<SupplierCsvKey, number>> = {}; const used = new Set<number>();
  for (const f of SUPPLIER_FIELDS) h.forEach((x, i) => {
    const k = x.trim().toLowerCase().replace(/[\s_]/g, '');
    if (m[f.key] === undefined && !used.has(i) && f.syn.some((s) => k === s.replace(/\s/g, ''))) { m[f.key] = i; used.add(i); }
  });
  return m;
}
export interface SupplierImportLine {
  row: number; kind: 'neu' | 'geaendert' | 'gleich' | 'fehler'; text: string; msg: string;
  id: string; data: Partial<SupplierInput>; row_: SupplierImportRow;
}
export interface SupplierImportPlan { fileName: string; lines: SupplierImportLine[]; count: Record<SupplierImportLine['kind'], number> }

/** Vorschau: Abgleich über Nummer, sonst Name/Alias. Fehlende Lieferanten werden nicht deaktiviert; Aliase kommen dazu, nie weg. */
export function planSupplierImport(rows: string[][], map: Partial<Record<SupplierCsvKey, number>>, fileName = '', s: AS = st()): SupplierImportPlan {
  const lines: SupplierImportLine[] = [];
  const count = { neu: 0, geaendert: 0, gleich: 0, fehler: 0 };
  const cell = (r: string[], k: SupplierCsvKey) => (map[k] === undefined ? undefined : clean(r[map[k]!]));
  // Stamm samt den Zeilen davor, damit Dubletten innerhalb der Datei auffallen
  let work: Supplier[] = suppliersOf(s).map((x) => ({ ...x }));
  if (rows.length > 5000) return { fileName, lines: [{ row: 0, kind: 'fehler', text: '', msg: 'Höchstens 5000 Zeilen je Import.', id: '', data: {}, row_: { op: 'new', id: '' } }], count: { ...count, fehler: 1 } };
  rows.forEach((r, i) => {
    if (r.every((c) => !c.trim())) return;
    const row = i + 2; const nr = cell(r, 'nr') ?? ''; const name = cell(r, 'name') ?? '';
    const aliasCell = cell(r, 'aliases');
    const aliases = aliasCell === undefined ? undefined : aliasCell.split(/[|,]/).map(clean).filter(Boolean);
    const text = nr ? `${nr} – ${name}` : name;
    const push = (l: Omit<SupplierImportLine, 'row' | 'text'>) => { lines.push({ row, text, ...l }); count[l.kind]++; };
    const err = (msg: string) => push({ kind: 'fehler', msg, id: '', data: {}, row_: { op: 'new', id: '' } });
    const ex = (nr ? work.find((x) => x.active && normNr(x.nr) === normNr(nr)) : undefined) ?? (name ? supplierOfText(name, { suppliers: work.filter((x) => x.active) } as AS) : undefined);
    const fields: Partial<SupplierInput> = {};
    for (const k of ['street', 'zip', 'city', 'country', 'contactName', 'contactEmail', 'contactPhone'] as const) { const v = cell(r, k); if (v !== undefined && (v || !ex)) fields[k] = v; }
    if (!ex) {
      if (!name) return err('Name fehlt.');
      const d = cleanSupplier({ ...emptySupplier(), ...fields, nr, name, aliases: aliases ?? [] });
      const e = checkSupplier(d, undefined, { suppliers: work } as AS); if (e) return err(e);
      const id = uuid(); const { note: _n, ...data } = d;
      work.push({ ...d, id, active: true, source: 'csv', createdAt: '', updatedAt: '' });
      return push({ kind: 'neu', msg: 'Neuer Lieferant', id, data, row_: importRow('new', { id, ...data }) });
    }
    const d = cleanSupplier({ ...ex, ...fields, nr: nr || ex.nr, name: name || ex.name, aliases: [...ex.aliases, ...(aliases ?? [])] });
    // Neuer Name bei gleicher Nummer: der alte Name wird Alias (früherer Name)
    if (nr && name && supplierNorm(name) !== supplierNorm(ex.name)) d.aliases = cleanSupplier({ ...d, aliases: [ex.name, ...d.aliases] }).aliases;
    if (ex.nr && nr && normNr(nr) !== normNr(ex.nr)) return err(`Name passt zu ${ex.name}, aber die Nummer ${nr} weicht ab (${ex.nr}).`);
    const e = checkSupplier(d, ex.id, { suppliers: work } as AS); if (e) return err(e);
    const changed = (Object.keys(LBL) as (keyof SupplierInput)[]).filter((k) => k !== 'note' && JSON.stringify(ex[k]) !== JSON.stringify(d[k]));
    if (!changed.length) return push({ kind: 'gleich', msg: `Unverändert (${ex.name})`, id: ex.id, data: {}, row_: { op: 'update', id: ex.id } });
    const data: Partial<SupplierInput> = Object.fromEntries(changed.map((k) => [k, d[k]]));
    work = work.map((x) => (x.id === ex.id ? { ...x, ...data } : x));
    return push({ kind: 'geaendert', msg: `Geändert: ${changed.map((k) => LBL[k]).join(', ')}`, id: ex.id, data, row_: importRow('update', { id: ex.id, ...data }) });
  });
  return { fileName, lines, count };
}
