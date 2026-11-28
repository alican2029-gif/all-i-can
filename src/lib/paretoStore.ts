// Aktionen Produkt-Pareto (FB-PA-01): Bewertung der Top-Fehler, Liefermengen, Produktgruppen.
// Vollständige Top-5-Bewertungen werden automatisch als Maßnahme ins Maßnahmen-Cockpit (Modul 5) übertragen.
import type { Delivery, FaultEntry, Measure, ParetoItem, ParetoRelease, ParetoSheet } from '../types';
import { background, fehlerbilderCloud, fehlerCloud, paretoCloud } from './cloudWrite';
import { commit, getState } from './store';
import { PERIOD_LABEL, impLabel, itemComplete, sheetId, type ParetoResult, type ParetoRow } from './paretoLogic';
import { norm } from './faultCatalog';
import { addDays, clip, sha256, uid, uuid } from './util';
import { me } from './pruefStore';
import { restTypeLabel } from './picklists';

const emptyItem = (): ParetoItem => ({ measure: '', improvement: null, cause: '', status: '', owner: '', due: '', measureId: null, updatedAt: '' });
const ensure = (sheets: ParetoSheet[], year: number, group: string): ParetoSheet =>
  sheets.find((x) => x.id === sheetId(year, group)) ?? { id: sheetId(year, group), year, group, followUp: '', comment: '', limit: null, items: {} };
const ref = (year: number, group: string) => `Pareto ${group === 'alle' ? 'alle Produktgruppen' : group} ${year}`;

export const actPareto = {
  setMeta(year: number, group: string, patch: Partial<Pick<ParetoSheet, 'followUp' | 'comment' | 'limit'>>) {
    const s = getState(); const sh = ensure(s.paretoSheets, year, group);
    const parts = Object.entries(patch).filter(([k, v]) => (sh as unknown as Record<string, unknown>)[k] !== v).map(([k, v]) => `${k === 'followUp' ? 'Folgetermin' : k === 'comment' ? 'Kommentar' : 'Soll-Limit'}: „${clip(String(v ?? ''), 50)}“`);
    if (!parts.length) return;
    const next = { ...sh, ...patch };
    commit((x) => ({ ...x, paretoSheets: [...x.paretoSheets.filter((y) => y.id !== next.id), next] }), { entityType: 'pareto', entityId: next.id, ref: ref(year, group), text: parts.join(', ') });
  },

  /** Speichert die Bewertung eines Fehlerbilds. Vollständig → Maßnahme im Maßnahmen-Cockpit anlegen/aktualisieren. */
  saveItem(year: number, group: string, key: string, patch: Partial<ParetoItem>, opts?: { aiAccepted?: boolean }): { ok: boolean; msg: string } {
    const s = getState(); const sh = ensure(s.paretoSheets, year, group);
    const old = sh.items[key] ?? emptyItem();
    const it: ParetoItem = { ...old, ...patch, updatedAt: new Date().toISOString() };
    const changed = (Object.keys(patch) as (keyof ParetoItem)[]).filter((k) => old[k] !== it[k]);
    if (!changed.length) return { ok: true, msg: '' };
    const LBL: Record<string, string> = { measure: 'Maßnahme eingeleitet', improvement: 'Verbesserung', cause: 'Verursacher', status: 'Status', owner: 'Verantwortlich', due: 'Fällig' };
    const lines = changed.filter((k) => LBL[k]).map((k) => `${LBL[k]}: „${k === 'improvement' ? `${it.improvement} % – ${impLabel(it.improvement)}` : clip(String(it[k] ?? ''), 60)}“`);
    let measures = s.measures;
    let capaText = '';
    if (itemComplete(it)) {
      const title = `${ref(year, group)}: ${key} – ${it.measure.trim()}`;
      const done = it.status === 'abgeschlossen';
      const ex = it.measureId ? measures.find((m) => m.id === it.measureId) : undefined;
      if (ex) {
        measures = measures.map((m) => (m.id === ex.id ? { ...m, title, owner: it.owner, due: it.due, done, doneAt: done ? (m.doneAt ?? new Date().toISOString().slice(0, 10)) : null } : m));
        capaText = ' – Maßnahme im Maßnahmen-Cockpit aktualisiert';
      } else {
        const m: Measure = { id: uuid(), title, owner: it.owner, due: it.due, done, doneAt: done ? new Date().toISOString().slice(0, 10) : null, refType: 'pareto', refId: sh.id, phase: 'Pareto', createdAt: new Date().toISOString() };
        measures = [...measures, m];
        it.measureId = m.id;
        capaText = ' – als Maßnahme ins Maßnahmen-Cockpit übertragen';
      }
    }
    const next = { ...sh, items: { ...sh.items, [key]: it } };
    commit((x) => ({ ...x, measures, paretoSheets: [...x.paretoSheets.filter((y) => y.id !== next.id), next] }),
      { entityType: 'pareto', entityId: sh.id, ref: ref(year, group), text: `„${clip(key, 40)}“${opts?.aiAccepted ? ' (KI-Vorschlag geprüft und übernommen)' : ''}: ${lines.join(', ')}${capaText}` });
    return { ok: true, msg: capaText ? capaText.replace(' – ', '').replace(/^./, (c) => c.toUpperCase()) : 'Gespeichert.' };
  },

  importDeliveries(rows: Omit<Delivery, 'id'>[], replace: boolean): number {
    const keys = new Set(rows.map((r) => `${r.year}|${r.q}|${r.group}`));
    const fresh: Delivery[] = rows.map((r) => ({ ...r, id: uuid() }));
    const qs = Array.from(keys).map((k) => { const [y, q, g] = k.split('|'); return `${g} ${q}Q/${y}`; });
    commit((x) => {
      const kept = replace ? x.deliveries.filter((d) => !keys.has(`${d.year}|${d.q}|${d.group}`)) : x.deliveries;
      const seen = new Set(kept.map((d) => `${d.year}|${d.q}|${d.group}|${d.aufnr}|${d.artnr}`));
      return { ...x, deliveries: [...kept, ...fresh.filter((d) => !seen.has(`${d.year}|${d.q}|${d.group}|${d.aufnr}|${d.artnr}`))] };
    }, { entityType: 'pareto', entityId: 'liefermengen', ref: 'Liefermengen', text: `${rows.length} Liefermengen-Zeilen importiert (${replace ? 'ersetzt' : 'ergänzt'}): ${qs.slice(0, 8).join(', ')}${qs.length > 8 ? ' …' : ''}` });
    // Supabase (AP 1g): ganz oder gar nicht über deliveries_import – ersetzte Zeilen werden am Server als entfernt markiert
    const w = paretoCloud();
    if (w && rows.length) background(w.importDeliveries(rows, replace));
    return fresh.length;
  },
  clearDeliveries(year: number, group: string) {
    const n = getState().deliveries.filter((d) => d.year === year && (group === 'alle' || d.group === group)).length;
    commit((x) => ({ ...x, deliveries: x.deliveries.filter((d) => !(d.year === year && (group === 'alle' || d.group === group))) }), { entityType: 'pareto', entityId: 'liefermengen', ref: 'Liefermengen', text: `${n} Liefermengen-Zeilen gelöscht (${group} ${year})` });
    const w = paretoCloud();
    if (w) background(w.clearDeliveries(year, group));
  },

  // Produktgruppen werden seit Paket 2 im Artikelstamm gepflegt (src/lib/articles.ts → actArticles)
};

// ===== A: Fehlerbild-Katalog ===================================================================
export const actCatalog = {
  add(e: Pick<FaultEntry, 'group' | 'name' | 'errorType'> & { aliases?: string[]; productId?: string; variantId?: string }): { ok: boolean; msg: string; entry?: FaultEntry } {
    const name = e.name.trim();
    if (name.length < 4) return { ok: false, msg: 'Bitte ein aussagekräftiges Fehlerbild (mind. 4 Zeichen).' };
    const cat = getState().faultCatalog;
    if (cat.some((x) => (x.group === e.group || x.group === '*' || e.group === '*') && (norm(x.name) === norm(name) || x.aliases.some((a) => norm(a) === norm(name))))) return { ok: false, msg: 'Dieses Fehlerbild gibt es schon (als Name oder Variante).' };
    const entry: FaultEntry = { id: uuid(), group: e.group, name, aliases: e.aliases ?? [], errorType: e.errorType || restTypeLabel(), active: true, ...(e.group !== '*' && e.productId ? { productId: e.productId, ...(e.variantId ? { variantId: e.variantId } : {}) } : {}) };
    const w = fehlerbilderCloud();
    commit((x) => ({ ...x, faultCatalog: [...x.faultCatalog, entry] }), w ? [] : { entityType: 'pareto', entityId: 'katalog', ref: 'Fehlerbild-Katalog', text: `Fehlerbild angelegt: „${name}“ (${e.group === '*' ? 'alle Produktgruppen' : e.group}${entry.variantId ? ', nur eine Variante' : entry.productId ? ', nur ein Produkt' : ''})` });
    if (w) background(w.add(entry));
    return { ok: true, msg: 'Angelegt.', entry };
  },
  update(id: string, patch: Partial<Pick<FaultEntry, 'name' | 'aliases' | 'active' | 'errorType'>>) {
    const e = getState().faultCatalog.find((x) => x.id === id);
    if (!e) return;
    const parts = Object.entries(patch).filter(([k, v]) => JSON.stringify((e as unknown as Record<string, unknown>)[k]) !== JSON.stringify(v)).map(([k, v]) => `${k === 'aliases' ? 'Varianten' : k === 'active' ? 'aktiv' : k === 'name' ? 'Name' : 'Fehlerart'}: „${Array.isArray(v) ? v.join(', ') : String(v)}“`);
    if (!parts.length) return;
    // Umbenennen: alter Name wird Variante, damit bestehende Meldungen weiter zählen
    const next = { ...e, ...patch, aliases: patch.name && patch.name !== e.name ? Array.from(new Set([...(patch.aliases ?? e.aliases), e.name])) : (patch.aliases ?? e.aliases) };
    const w = fehlerbilderCloud();
    commit((x) => ({ ...x, faultCatalog: x.faultCatalog.map((y) => (y.id === id ? next : y)) }), w ? [] : { entityType: 'pareto', entityId: 'katalog', ref: 'Fehlerbild-Katalog', text: `„${e.name}“ geändert – ${parts.join(', ')}` });
    if (w) background(w.update(e, next));
  },
  /** Schreibvariante einem Katalogeintrag zuordnen: Variante wird Alias, betroffene Meldungen werden vereinheitlicht. */
  merge(text: string, ids: string[], entryId: string, ai: boolean) {
    const s = getState(); const e = s.faultCatalog.find((x) => x.id === entryId);
    if (!e) return;
    const nrs = s.defects.filter((d) => ids.includes(d.id)).map((d) => d.nr);
    const next: FaultEntry = { ...e, aliases: Array.from(new Set([...e.aliases, text.trim()])) };
    // Supabase: den Katalog-Eintrag bzw. die Meldungen protokolliert die Datenbank
    const w = fehlerbilderCloud(), wf = fehlerCloud();
    commit((x) => ({
      ...x,
      faultCatalog: x.faultCatalog.map((y) => (y.id === entryId ? next : y)),
      defects: x.defects.map((d) => (ids.includes(d.id) ? { ...d, fehlerbild: e.name } : d)),
    }), [
      ...(w ? [] : [{ entityType: 'pareto' as const, entityId: 'katalog', ref: 'Fehlerbild-Katalog', text: `Variante „${clip(text, 40)}“ → „${e.name}“ zusammengeführt${ai ? ' (KI-Vorschlag geprüft und übernommen)' : ''}; ${ids.length} Meldungen vereinheitlicht` }]),
      ...(wf ? [] : ids.map((id) => ({ entityType: 'defect' as const, entityId: id, ref: s.defects.find((d) => d.id === id)?.nr ?? '', text: `Fehlerbild vereinheitlicht: „${clip(text, 40)}“ → „${e.name}“ (Katalog-Bereinigung)` }))),
    ]);
    if (w) background(w.update(e, next));
    return nrs.length;
  },
  /** Vorschlag aus der Erfassung: neues Fehlerbild anlegen oder bestehendem zuordnen. */
  resolveProposal(defectId: string, target: { entryId?: string; newName?: string; group?: string; errorType?: string }) {
    const s = getState(); const d = s.defects.find((x) => x.id === defectId);
    if (!d) return { ok: false, msg: '' };
    let entry = target.entryId ? s.faultCatalog.find((x) => x.id === target.entryId) : undefined;
    if (!entry && target.newName) {
      const r = actCatalog.add({ group: target.group || d.productGroup || '*', name: target.newName, errorType: target.errorType || d.errorType, aliases: d.fehlerbildProposal && norm(d.fehlerbildProposal) !== norm(target.newName) ? [d.fehlerbildProposal] : [] });
      if (!r.ok) return r;
      entry = r.entry;
    }
    if (!entry) return { ok: false, msg: 'Bitte Fehlerbild wählen.' };
    const name = entry.name;
    commit((x) => ({ ...x, defects: x.defects.map((y) => (y.id === defectId ? { ...y, fehlerbild: name, fehlerbildProposal: '' } : y)) }), fehlerCloud() ? [] : { entityType: 'defect', entityId: defectId, ref: d.nr, text: `Fehlerbild-Vorschlag „${clip(d.fehlerbildProposal ?? '', 40)}“ von der QM entschieden → „${name}“` });
    return { ok: true, msg: `Zugeordnet: ${name}` };
  },
};

// ===== B: Quartalsabschluss / Freigabe =========================================================
const snapRow = (r: ParetoRow | null) => (r ? { key: r.key, n: r.n, cases: r.cases, cum: r.cum, pct: r.pct, cumPct: r.cumPct, top: r.top, ids: r.defects.map((d) => d.id) } : null);
export const releaseHash = (r: Pick<ParetoRelease, 'id' | 'version' | 'snap' | 'by' | 'releasedAt' | 'reason'>) => sha256(JSON.stringify({ id: r.id, v: r.version, snap: r.snap, by: r.by, at: r.releasedAt, reason: r.reason }));
export const releaseId = (year: number, period: string, group: string) => `${year}-${group}-${period}`;

export const actRelease = {
  release(p: { year: number; period: ParetoRelease['period']; group: string; basis: ParetoRelease['basis']; mode: ParetoRelease['mode']; res: ParetoResult; sheet?: ParetoSheet; deliveries: Delivery[] }, reason: string): { ok: boolean; msg: string } {
    const s = getState();
    if (s.role !== 'leitung') return { ok: false, msg: 'Freigeben darf nur die QM-Leitung.' };
    const id = releaseId(p.year, p.period, p.group);
    const prev = s.paretoReleases.filter((r) => r.id === id);
    if (prev.length && !reason.trim()) return { ok: false, msg: 'Für eine neue Version ist eine Begründung Pflicht.' };
    const rel: ParetoRelease = {
      id, year: p.year, period: p.period, group: p.group, basis: p.basis, mode: p.mode, version: prev.length + 1, releasedAt: new Date().toISOString(), by: me(), reason: reason.trim(), hash: '',
      snap: {
        rows: p.res.rows.map((r) => snapRow(r)!), rest: snapRow(p.res.rest), kGoodwill: snapRow(p.res.kGoodwill), kCharged: snapRow(p.res.kCharged), total: p.res.total, totalAll: p.res.totalAll,
        quarters: p.res.quarters, year: p.res.year, sheet: p.sheet ? JSON.parse(JSON.stringify(p.sheet)) : null,
        deliveries: p.deliveries.map((d) => [d.q, d.aufnr, d.qty, d.artnr]), defectIds: p.res.defects.map((d) => d.id),
      },
    };
    rel.hash = releaseHash(rel);
    // Supabase (AP 1g): Version, Zeitpunkt, Name und Siegel setzt der Server (pareto_release) – gleiche Formel wie releaseHash()
    const w = paretoCloud();
    if (w) background(w.release({ year: p.year, period: p.period, group: p.group, basis: p.basis, mode: p.mode, reason: rel.reason, snap: JSON.stringify(rel.snap) }));
    commit((x) => ({ ...x, paretoReleases: [...x.paretoReleases, rel] }), { entityType: 'pareto', entityId: sheetId(p.year, p.group), ref: `Pareto ${p.group} ${p.year}`, text: `${PERIOD_LABEL[p.period]} abgeschlossen und freigegeben – Version ${rel.version}${rel.reason ? ` (Grund: „${clip(rel.reason, 60)}“)` : ''}, ${p.res.defects.length} Meldungen, SHA-256 ${rel.hash.slice(0, 16)}…` });
    return { ok: true, msg: `Freigegeben – Version ${rel.version}.` };
  },
};

// ===== C: Regelkreis – Eskalation bei fehlender Wirkung ========================================
export function escalate(year: number, group: string, key: string, detail: string): { ok: boolean; msg: string } {
  const s = getState(); const sh = s.paretoSheets.find((x) => x.id === sheetId(year, group));
  const it = sh?.items[key];
  if (!sh || !it) return { ok: false, msg: '' };
  if (it.escalatedAt) return { ok: false, msg: 'Bereits eskaliert.' };
  const m: Measure = { id: uuid(), title: `${ref(year, group)}: Wirksamkeit nicht erreicht – „${key}“: Ursachenanalyse / 8D und neue Maßnahme festlegen`, owner: it.owner || 'QM-Leitung', due: addDays(14), done: false, doneAt: null, refType: 'pareto', refId: sh.id, phase: 'Pareto', createdAt: new Date().toISOString() };
  const next = { ...sh, items: { ...sh.items, [key]: { ...it, status: 'offen' as const, escalatedAt: new Date().toISOString(), escalationMeasureId: m.id } } };
  commit((x) => ({ ...x, measures: [...x.measures, m], paretoSheets: x.paretoSheets.map((y) => (y.id === sh.id ? next : y)) }),
    { entityType: 'pareto', entityId: sh.id, ref: ref(year, group), text: `Regelkreis: „${key}“ nicht wirksam (${detail}) → eskaliert, Status wieder offen, Folgemaßnahme im Maßnahmen-Cockpit (Frist ${m.due})` });
  return { ok: true, msg: 'Eskaliert – Folgemaßnahme im Maßnahmen-Cockpit angelegt.' };
}
