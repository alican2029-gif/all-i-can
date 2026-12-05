// Aktionen Fehlerkosten & Einsparungen (AP 3f). Lokal: commit() mit Audit-Trail. Mit Supabase (Bereich „kosten“): gleiche Prüfungen,
// Buchung an den Server, Ergebnis (Betrag, Satz, Lieferant, Name, Zeit vom Server) in den Bestand; den Audit-Eintrag schreibt die Datenbank.
import type { AppState, CostClaim, CostType, QualityCost } from '../types';
import { CLAIM_LABEL, CLAIM_NEXT, costTypesError, costTypesOf, eur, planCost } from './qualityCost';
import { currentName } from './auth';
import { kostenCloud } from './cloudWrite';
import { commit, getState, setSlices } from './store';
import { todayISO, uuid } from './util';
import { allMeasures } from './measureSource';

export type Res = { ok: boolean; msg: string };
const OK = (msg: string): Res => ({ ok: true, msg });
const NO = (msg: string): Res => ({ ok: false, msg });
const AUDIT = { entityType: 'system' as const, entityId: 'kosten', ref: 'Kosten' };
const st = () => getState();
export const costsOf = (s: Pick<AppState, 'qualityCosts'> = st()) => s.qualityCosts ?? [];
export const costTypes = (s: Pick<AppState, 'costRules'> = st()) => costTypesOf(s.costRules);
/** Buchen ab Bearbeiter; Kostenarten pflegen Host, Administrator und QM-Leitung */
export const canBookCosts = () => ['bearbeiter', 'leitung'].includes(st().role);
export const canEditCostTypes = () => st().role === 'leitung';
const me = () => currentName() ?? 'QM-Leitung';
const put = (c: QualityCost) => setSlices({ qualityCosts: [c, ...costsOf().filter((x) => x.id !== c.id)] });
/** Fehler am Server meldet runQueued selbst („Nicht gespeichert“ + Neuladen) */
const err = (_e: unknown) => NO('');

async function book(c: QualityCost, text: string): Promise<Res> {
  const w = kostenCloud();
  if (w) {
    try { put(await w.addCost(c)); return OK(text); } catch (e) { return err(e); }
  }
  commit((s) => ({ ...s, qualityCosts: [c, ...(s.qualityCosts ?? [])] }), { ...AUDIT, text });
  return OK(text);
}

export const actCosts = {
  /** Fehlerkosten an einer Meldung */
  async addDefectCost(defectId: string, p: { code: string; qty: number; rate?: number; chargeable: boolean; note: string; date?: string }): Promise<Res> {
    if (!canBookCosts()) return NO('Kosten buchen dürfen Bearbeiter und QM-Leitung.');
    const d = st().defects.find((x) => x.id === defectId);
    if (!d) return NO('Fehlermeldung nicht gefunden.');
    const r = planCost({ type: costTypes().find((t) => t.code === p.code), qty: p.qty, rate: p.rate, chargeable: p.chargeable, supplier: d.supplier ?? '', hasSupplierId: !!d.supplierId, note: p.note, date: p.date || todayISO() });
    if (!r.ok) return NO(r.msg);
    const c: QualityCost = { id: uuid(), kind: 'fehler', refType: 'defect', refId: d.id, ...r.v, invest: 0, supplier: d.supplier ?? '', ...(d.supplierId ? { supplierId: d.supplierId } : {}), removed: false, removedReason: '', by: me(), createdAt: new Date().toISOString() };
    return book(c, `${d.nr}: Fehlerkosten ${c.typeLabel} ${String(c.qty).replace('.', ',')} × ${eur(c.rate)} = ${eur(c.amount)}${c.chargeable ? ` – weiterbelastbar an ${d.supplier}` : ''}`);
  },
  /** Einsparung pro Jahr an einer Maßnahme (realisiert, sobald die Maßnahme erledigt ist) */
  async addSaving(measureId: string, perYear: number, invest: number, note: string): Promise<Res> {
    if (!canBookCosts()) return NO('Einsparungen erfassen dürfen Bearbeiter und QM-Leitung.');
    const m = allMeasures(st()).find((x) => x.id === measureId);
    if (!m) return NO('Maßnahme nicht gefunden.');
    if (!Number.isFinite(perYear) || perYear <= 0 || perYear >= 1e9 || Math.round(perYear * 100) !== perYear * 100) return NO('Einsparung pro Jahr größer 0 €, höchstens 2 Nachkommastellen.');
    if (!Number.isFinite(invest) || invest < 0 || invest >= 1e12 || Math.round(invest * 100) !== invest * 100) return NO('Aufwand ab 0 €, höchstens 2 Nachkommastellen.');
    const c: QualityCost = { id: uuid(), kind: 'einsparung', refType: 'measure', refId: m.id, costType: 'einsparung', typeLabel: 'Einsparung pro Jahr', basis: 'betrag', qty: perYear, rate: 1, amount: perYear, invest,
      date: todayISO(), note: note.trim().slice(0, 1000), supplier: '', chargeable: false, claim: '', removed: false, removedReason: '', by: me(), createdAt: new Date().toISOString() };
    return book(c, `Einsparung erfasst: ${m.title} – ${eur(perYear)} pro Jahr${invest ? `, Aufwand ${eur(invest)}` : ''}`);
  },
  async setClaim(id: string, claim: CostClaim, note?: string): Promise<Res> {
    if (!canBookCosts()) return NO('Forderungen pflegen dürfen Bearbeiter und QM-Leitung.');
    const c = costsOf().find((x) => x.id === id);
    if (!c || c.removed) return NO('Buchung nicht gefunden oder storniert.');
    if (!CLAIM_NEXT[c.claim].includes(claim)) return NO(`Forderung: ${c.claim || '–'} → ${claim} ist nicht möglich.`);
    const n = note === undefined ? c.note : note.trim().slice(0, 1000);
    const text = `Forderung ${c.typeLabel} ${eur(c.amount)}${c.supplier ? ` an ${c.supplier}` : ''}: ${CLAIM_LABEL[c.claim as Exclude<CostClaim, ''>]} → ${CLAIM_LABEL[claim as Exclude<CostClaim, ''>]}`;
    const w = kostenCloud();
    if (w) { try { put(await w.patchCost(id, { claim, ...(n !== c.note ? { note: n } : {}) })); return OK(''); } catch (e) { return err(e); } }
    commit((s) => ({ ...s, qualityCosts: costsOf(s).map((x) => (x.id === id ? { ...x, claim, note: n } : x)) }), { ...AUDIT, text });
    return OK('');
  },
  async storno(id: string, reason: string): Promise<Res> {
    if (!canBookCosts()) return NO('Stornieren dürfen Bearbeiter und QM-Leitung.');
    const c = costsOf().find((x) => x.id === id);
    if (!c || c.removed) return NO('Buchung nicht gefunden oder schon storniert.');
    const why = reason.trim();
    if (why.length < 3 || why.length > 500) return NO('Grund für das Storno: 3 bis 500 Zeichen.');
    const w = kostenCloud();
    if (w) { try { put(await w.patchCost(id, { removed: true, removedReason: why })); return OK('Storniert.'); } catch (e) { return err(e); } }
    commit((s) => ({ ...s, qualityCosts: costsOf(s).map((x) => (x.id === id ? { ...x, removed: true, removedReason: why } : x)) }), { ...AUDIT, text: `Buchung ${c.typeLabel} ${eur(c.amount)} storniert – Grund: „${why}“` });
    return OK('Storniert.');
  },
  async saveTypes(types: CostType[]): Promise<Res> {
    if (!canEditCostTypes()) return NO('Kostenarten ändern dürfen Host, Administrator und QM-Leitung.');
    const list = types.map((t) => ({ ...t, label: t.label.trim(), rate: t.basis === 'betrag' ? 1 : t.rate }));
    const old = costTypes();
    const e = costTypesError(list, old); if (e) return NO(e);
    if (JSON.stringify(list) === JSON.stringify(old)) return OK('');
    const by = new Map(old.map((t) => [t.code, t]));
    const parts = list.flatMap((t) => {
      const o = by.get(t.code);
      if (!o) return [`neu: ${t.label} (${t.basis === 'betrag' ? 'Betrag' : `${eur(t.rate)} je ${t.basis === 'stunden' ? 'Stunde' : 'Stück'}`})`];
      const x: string[] = [];
      if (o.label !== t.label) x.push(`${o.label} → ${t.label}`);
      if (o.rate !== t.rate) x.push(`${t.label}: Satz ${eur(o.rate)} → ${eur(t.rate)}`);
      if (o.active !== t.active) x.push(`${t.label} ${t.active ? 'wieder aktiv' : 'deaktiviert'}`);
      return x;
    });
    const text = `Kostenarten geändert: ${parts.join('; ') || 'Reihenfolge'}`;
    const w = kostenCloud();
    if (w) { setSlices({ costRules: { types: list } }); try { await w.saveTypes(list, text); } catch (er) { return err(er); } return OK('Kostenarten gespeichert.'); }
    commit((s) => ({ ...s, costRules: { types: list } }), { ...AUDIT, text });
    return OK('Kostenarten gespeichert – gelten für neue Buchungen.');
  },
};
