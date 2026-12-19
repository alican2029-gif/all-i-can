// Aktionen Modul 6 (Prüf-Routing) und Modul 7 (Maßprotokoll & Toleranztabellen).
// Jede Änderung läuft über commit() → LocalStorage + unveränderbarer Audit-Trail.
// Bereich „pruefen“ auf Supabase (AP 1f): commit speichert die Feldänderungen; jeder Schritt eines Prüfauftrags und Status/Siegel eines
// Maßprotokolls laufen zusätzlich über die RPCs (unten). Den Audit-Trail schreibt dann die Datenbank.
import { STAGE_LABEL, type Dept, type MassBalloon, type MassMarkup, type MassModel, type MassProtokoll, type MassRow, type MassScan, type NormRow, type NormTable, type PruefAuftrag, type PruefKat, type RoutingRule, type ArticleRef } from '../types';
import { refForText } from './articles';
import { supplierById, supplierIdForText } from './suppliers';
import { currentName } from './auth';
import { background, pruefenCloud, type PruefenWriter } from './cloudWrite';
import { act, commit, getState, withoutLocalAudit } from './store';
import { alignText, applyFallback, markupText, emptyRow, evalRow, fmtNum, fmtTol, nextStep, normPlace, placeFor, protocolSummary, ruleOf, targetFor } from './pruefLogic';
import { addDays, clip, sha256, todayISO, uid, uuid } from './util';
import { deptLabel, erpName, locFor, locLabel } from './masterData';
import { toast } from './toast';
import { featureOn } from './featureLogic';
import { certGate, certRequiredFor } from './certStore';
import type { ProcessEvent } from './processEventLogic';
import { markupProblem } from './markup';
import { activeLabelFor, restTypeLabel } from './picklists';

const year = () => new Date().getFullYear();
const pad = (n: number) => String(n).padStart(3, '0');
const setIn = <T extends { id: string }>(arr: T[], id: string, f: (x: T) => T) => arr.map((x) => (x.id === id ? f(x) : x));

/** Fallback-Namen nur für Altdaten ohne Login (fiktive Demo-Personen der Muster Fertigung GmbH) */
export const PERSON: Record<Dept, string> = { EK: 'K. Vorlage (Einkauf)', WE: 'M. Probe (Wareneingang)', LO: 'J. Entwurf (Logistik)', QS: 'A. Beispiel (QS)', TE: 'M. Muster (Technik)' };
/** Name der handelnden Person: angemeldeter Benutzer (Fallback nur für Altdaten ohne Login) */
export const me = () => { const n = currentName(); if (n) return n; const s = getState(); return s.role === 'leitung' ? 'QM-Leitung' : PERSON[s.dept ?? 'QS'] ?? deptLabel(s.dept ?? 'QS'); };
const tag = () => `[${deptLabel(getState().dept ?? 'QS')}] `;

/** Prozess-Ereignis an andere Systeme – über den App-Server (Adresse und Geheimnis kennt der Browser nicht).
 *  Ohne Anmeldung mit Datenbank oder ohne Einrichtung auf dem Server passiert nichts. Fehler blockieren nie den Ablauf. */
function emit(event: ProcessEvent, o: PruefAuftrag) {
  void import('./db/cloudAuth').then(async ({ api, cloudState }) => {
    const orgId = cloudState().orgId;
    if (orgId) await api('/api/process-event', { orgId, event, auftrag: o });
  }).catch(() => toast('Prozess-Ereignis nicht zugestellt – nur im Audit-Trail festgehalten.', 'warn'));
}

function moveOrder(id: string, patch: Partial<PruefAuftrag>, text: string, event: ProcessEvent) {
  const o = getState().orders.find((x) => x.id === id);
  if (!o) return;
  const next = { ...o, ...patch, stageAt: new Date().toISOString() };
  commit((s) => ({ ...s, orders: setIn(s.orders, id, () => next) }), { entityType: 'pruef', entityId: id, ref: o.nr, text: tag() + text });
  emit(event, next);
}

export type NewOrder = Pick<PruefAuftrag, 'cat' | 'orderNo' | 'articleNo' | 'article' | 'supplier' | 'qty' | 'unit' | 'expected' | 'lagerort' | 'note' | 'reportId'> & { source?: PruefAuftrag['source']; articleRef?: ArticleRef; supplierId?: string };

export const actP = {
  setDept(d: Dept) {
    commit((s) => ({ ...s, dept: d }));
  },
  // ---------- Modul 6: Prüfaufträge ----------
  addOrders(list: NewOrder[]): PruefAuftrag[] {
    const s0 = getState();
    let n = s0.counters.order ?? 0;
    const made: PruefAuftrag[] = list.map((p) => {
      n += 1;
      const rule = ruleOf(s0.routingRules, p.cat);
      const none = rule.flow === 'keine';
      return {
        id: uuid(), nr: `PA-${year()}-${pad(n)}`, createdAt: new Date().toISOString(), source: p.source ?? 'manuell', cat: p.cat, orderNo: p.orderNo, articleNo: p.articleNo, article: p.article, ...((p.articleRef ?? refForText(p.articleNo)) ? { articleRef: p.articleRef ?? refForText(p.articleNo) } : {}),
        supplier: p.supplier, ...((p.supplierId ?? supplierIdForText(p.supplier)) ? { supplierId: p.supplierId ?? supplierIdForText(p.supplier) } : {}), qty: p.qty, unit: p.unit || 'Stk', expected: p.expected, lagerort: p.lagerort, requester: me(), note: p.note, reportId: p.cat === 'S' ? p.reportId : null,
        stage: none ? 'keine_pruefung' : 'bestellt', ...(none ? { receivedAt: new Date().toISOString() } : {}), stageAt: new Date().toISOString(), due: '', bookedPlace: '', request: null, handoverQty: '', result: '', resultNote: '',
        protocolId: null, defectId: null, finalPlace: '',
        ...(certRequiredFor(p.articleRef ?? refForText(p.articleNo)) ? { certRequired: true } : {}),
      };
    });
    commit((s) => ({ ...s, orders: [...made, ...s.orders], counters: { ...s.counters, order: n } }), made.map((o) => {
      const rule = ruleOf(s0.routingRules, o.cat);
      return {
        entityType: 'pruef' as const, entityId: o.id, ref: o.nr,
        text: tag() + (rule.flow === 'keine'
          ? `Angelegt mit Kategorie ${o.cat} – keine Prüfung nötig (${rule.note})`
          : `Prüfauftrag angelegt${o.source === 'erp' ? ` (Import aus ${erpName()}-CSV)` : ''}: Kategorie ${o.cat} → zuständig ${rule.dept}, Prüfplatz ${placeFor(rule, locFor(o.lagerort))}, Lagerort ${locLabel(o.lagerort)}${o.reportId ? ', verknüpft mit 8D' : ''}`),
      };
    }));
    made.forEach((o) => emit('pruefauftrag.angelegt', o));
    return made;
  },

  updateOrder(id: string, patch: Partial<Pick<PruefAuftrag, 'cat' | 'lagerort' | 'reportId' | 'note' | 'expected' | 'qty'>>) {
    const o = getState().orders.find((x) => x.id === id);
    if (!o || o.stage !== 'bestellt') return;
    const parts = Object.entries(patch).filter(([k, v]) => (o as unknown as Record<string, unknown>)[k] !== v).map(([k, v]) => `${k}: „${clip(String(v ?? ''), 40)}“`);
    if (!parts.length) return;
    commit((s) => ({ ...s, orders: setIn(s.orders, id, (x) => ({ ...x, ...patch })) }), { entityType: 'pruef', entityId: id, ref: o.nr, text: tag() + 'Geändert – ' + parts.join(', ') });
  },

  /** Wareneingang: Buchung auf Prüfplatz – Poka-Yoke: gescannter Platz muss zum Soll-Platz passen. */
  bookIn(id: string, scanned: string, onTime: boolean | null = null): { ok: boolean; msg: string } {
    const s = getState(); const o = s.orders.find((x) => x.id === id);
    if (!o || o.stage !== 'bestellt') return { ok: false, msg: 'Auftrag ist nicht im Status „Bestellt“.' };
    const rule = ruleOf(s.routingRules, o.cat);
    const soll = placeFor(rule, locFor(o.lagerort));
    if (normPlace(scanned) !== normPlace(soll)) {
      commit((x) => x, { entityType: 'pruef', entityId: id, ref: o.nr, text: tag() + `Fehlbuchung verhindert: gescannt „${clip(scanned, 20)}“, Soll-Platz ${soll}` });
      return { ok: false, msg: `Falscher Lagerplatz! Bitte auf ${soll} legen und diesen Platz scannen.` };
    }
    moveOrder(id, { stage: 'eingegangen', bookedPlace: soll, due: addDays(rule.dueDays), receivedAt: new Date().toISOString(), ...(onTime === null ? {} : { onTime }) }, `${onTime === null ? '' : `Termingerecht: ${onTime ? 'Ja' : 'Nein'} · `}Ware eingegangen und auf Prüfplatz ${soll} gebucht → Aufgabe an ${rule.flow === 'qs_bestellt' ? rule.dept : rule.flow === 'hochregal' ? locFor(o.lagerort).dept : 'WE (Anlieferung Prüfstelle)'}; Prüffrist ${addDays(rule.dueDays)}`, 'pruefauftrag.eingegangen');
    return { ok: true, msg: `Gebucht auf ${soll}.` };
  },

  /** Liefertreue (AP 3b): nach dem Eingang erfassen; korrigieren ab Bearbeiter */
  setOnTime(id: string, onTime: boolean): { ok: boolean; msg: string } {
    const s = getState(); const o = s.orders.find((x) => x.id === id);
    if (!o) return { ok: false, msg: 'Prüfauftrag nicht gefunden.' };
    if (o.stage === 'bestellt') return { ok: false, msg: 'Termingerecht erst beim Eingang der Ware angeben.' };
    if (o.onTime === onTime) return { ok: true, msg: '' };
    if (o.onTime !== undefined && s.role === 'melder') return { ok: false, msg: 'Liefertreue korrigieren ab Bearbeiter.' };
    commit((x) => ({ ...x, orders: setIn(x.orders, id, (y) => ({ ...y, onTime })) }), { entityType: 'pruef', entityId: id, ref: o.nr, text: tag() + `Termingerecht: ${o.onTime === undefined ? '' : `${o.onTime ? 'Ja' : 'Nein'} → `}${onTime ? 'Ja' : 'Nein'}` });
    return { ok: true, msg: 'Liefertreue gespeichert.' };
  },

  requestSample(id: string, length: string, count: string) {
    moveOrder(id, { stage: 'angefordert', request: { length, count } }, `QS bestellt: Prüfling angefordert – ${count} Stk.${length ? `, Länge ${length} mm` : ''} → Aufgabe an Wareneingang`, 'pruefauftrag.angefordert');
  },
  handover(id: string, qty: string) {
    const s = getState(); const o = s.orders.find((x) => x.id === id)!;
    const rule = ruleOf(s.routingRules, o.cat);
    moveOrder(id, { stage: 'an_pruefstelle', handoverQty: qty }, `Prüfling (${qty || 'Menge lt. Anforderung'}) an Prüfstelle ${rule.dept} übergeben`, 'pruefauftrag.an_pruefstelle');
  },
  startTest(id: string) {
    moveOrder(id, { stage: 'in_pruefung' }, 'Prüfung gestartet', 'pruefauftrag.in_pruefung');
  },
  linkProtocol(id: string, protocolId: string) {
    const o = getState().orders.find((x) => x.id === id);
    if (!o) return;
    commit((s) => ({ ...s, orders: setIn(s.orders, id, (x) => ({ ...x, protocolId })) }), { entityType: 'pruef', entityId: id, ref: o.nr, text: tag() + 'Maßprotokoll verknüpft' });
  },

  /** Prüfentscheidung. i.O. nur ohne offene NON-CONFORM-Maße; Sonderfreigabe nur QM-Leitung. */
  finish(id: string, result: 'io' | 'nio' | 'sonder', note: string, certException = ''): { ok: boolean; msg: string; defectId?: string } {
    const s = getState(); const o = s.orders.find((x) => x.id === id);
    if (!o || o.stage !== 'in_pruefung') return { ok: false, msg: 'Auftrag ist nicht in Prüfung.' };
    const p = o.protocolId ? s.protocols.find((x) => x.id === o.protocolId) : undefined;
    if (result === 'sonder' && s.role !== 'leitung') return { ok: false, msg: 'Sonderfreigabe darf nur die QM-Leitung erteilen.' };
    if (result === 'io' && p && protocolSummary(p).nokOpen > 0) return { ok: false, msg: 'Das Maßprotokoll enthält NON-CONFORM-Maße – i.O. nicht möglich (n.i.O. oder Sonderfreigabe durch QM-Leitung).' };
    if ((result !== 'io') && !note.trim()) return { ok: false, msg: 'Bitte Begründung / Befund eintragen.' };
    const gate = result === 'nio' ? { ok: true as const, exception: '' } : certGate(o, certException);
    if (!gate.ok) return { ok: false, msg: gate.msg };
    const ok = result !== 'nio';
    const finalPlace = targetFor(locFor(o.lagerort), ok);
    let defectId: string | undefined;
    if (!ok) {
      const nokRows = p ? p.rows.filter((r) => evalRow(r).verdict === 'NON-CONFORM') : [];
      const d = act.addDefect({
        article: `${o.article}${o.articleNo ? ` (${o.articleNo})` : ''}`, batch: `Bestellung ${o.orderNo} · ${o.nr}`, errorType: nokRows.length ? (activeLabelFor('fehlerarten', 'Maßabweichung') || restTypeLabel()) : restTypeLabel(), location: activeLabelFor('fehlerorte', 'Wareneingang') || 'Wareneingang',
        blocked: true, qty: o.qty, photos: [], supplier: o.supplier, ...(o.supplierId ? { supplierId: o.supplierId } : {}),
        description: `Wareneingangsprüfung n.i.O. (Kategorie ${o.cat}, Lieferant ${o.supplier}). ${note.trim()}${nokRows.length ? `\nAbweichende Maße lt. ${p!.nr}: ` + nokRows.map((r) => `Nr. ${r.nr} ${r.feature} Soll ${fmtNum(r.nominal)} ${fmtTol(r.plus, r.minus)}, Ist ${fmtNum(r.ist)}`).join('; ') : ''}`,
      });
      defectId = d.id;
    }
    moveOrder(id, { stage: 'abgeschlossen', result, resultNote: note.trim(), finalPlace, defectId: defectId ?? o.defectId, ...(gate.exception ? { certException: gate.exception } : {}) },
      `Prüfung abgeschlossen: ${result === 'io' ? 'i.O.' : result === 'nio' ? 'n.i.O. – Ware gesperrt, Fehlermeldung angelegt' : 'Sonderfreigabe durch QM-Leitung'}${note.trim() ? ` – ${clip(note.trim(), 80)}` : ''}${gate.exception ? ` – Ausnahme von der Zeugnispflicht: ${clip(gate.exception, 120)}` : ''} → Umbuchung auf ${finalPlace}`, 'pruefauftrag.abgeschlossen');
    return { ok: true, msg: ok ? `Abgeschlossen – Logistik bucht auf ${finalPlace} um.` : 'n.i.O. – Fehlermeldung angelegt und Sperrung beauftragt.', defectId };
  },

  /** Skip-Lot: Lieferung ohne Prüfung freigeben (nur L/H nach ausreichend Folge-i.O.; Entscheidung durch QS/QM) */
  skipLot(id: string, reason: string, certException = ''): { ok: boolean; msg: string } {
    const s = getState(); const o = s.orders.find((x) => x.id === id);
    if (!o) return { ok: false, msg: '' };
    if (s.role !== 'bearbeiter' && s.role !== 'leitung') return { ok: false, msg: 'Skip-Lot entscheidet QS (Bearbeiter) oder QM-Leitung.' };
    if (!['eingegangen', 'angefordert', 'an_pruefstelle'].includes(o.stage)) return { ok: false, msg: 'Nur vor Prüfbeginn möglich.' };
    const gate = certGate(o, certException);
    if (!gate.ok) return { ok: false, msg: gate.msg };
    const finalPlace = targetFor(locFor(o.lagerort), true);
    moveOrder(id, { stage: 'abgeschlossen', result: 'io', skipLot: true, resultNote: `Skip-Lot (reduzierte Prüfung): ${reason}`, finalPlace, ...(gate.exception ? { certException: gate.exception } : {}) }, `Skip-Lot: Lieferung ohne Prüfung freigegeben – ${reason}${gate.exception ? ` – Ausnahme von der Zeugnispflicht: ${clip(gate.exception, 120)}` : ''} → Umbuchung auf ${finalPlace}`, 'pruefauftrag.skiplot');
    return { ok: true, msg: `Ohne Prüfung freigegeben – Logistik bucht auf ${finalPlace} um.` };
  },

  rebook(id: string) {
    const s = getState(); const o = s.orders.find((x) => x.id === id)!;
    const rule = ruleOf(s.routingRules, o.cat);
    moveOrder(id, { stage: 'umgebucht' }, `Ware umgebucht auf ${o.finalPlace}. ${rule.keepHook ? 'Prüfhaken bleibt gesetzt (fortlaufende Prüfung).' : `Prüfhaken in ${erpName()} entfernen.`}`, 'pruefauftrag.umgebucht');
  },

  updateRule(cat: PruefKat, patch: Partial<RoutingRule>) {
    const r = getState().routingRules.find((x) => x.cat === cat);
    if (!r) return;
    const parts = Object.entries(patch).filter(([k, v]) => (r as unknown as Record<string, unknown>)[k] !== v).map(([k, v]) => `${k}: „${String(v)}“`);
    if (!parts.length) return;
    commit((s) => ({ ...s, routingRules: s.routingRules.map((x) => (x.cat === cat ? { ...x, ...patch } : x)) }), { entityType: 'rule', entityId: cat, ref: `Kategorie ${cat}`, text: 'Verantwortungsmatrix geändert – ' + parts.join(', ') });
  },

  // ---------- Modul 7: Maßprotokoll ----------
  addProtocol(orderId: string | null): MassProtokoll {
    const s = getState();
    const o = orderId ? s.orders.find((x) => x.id === orderId) : undefined;
    const n = (s.counters.protocol ?? 0) + 1;
    const rule = o ? ruleOf(s.routingRules, o.cat) : null;
    const p: MassProtokoll = {
      id: uuid(), nr: `MP-${year()}-${pad(n)}`, createdAt: new Date().toISOString(), orderId: o?.id ?? null, status: 'offen',
      artBez: o?.article ?? '', artNr: o?.articleNo ?? '', abteilung: rule?.dept ?? (s.dept === 'TE' ? 'TE' : 'QS'), ersteller: me(), pruefling: o?.handoverQty ?? '', lieferant: o?.supplier ?? '', ...(o?.supplierId ? { supplierId: o.supplierId } : {}),
      datum: todayISO(), detail: o ? `${o.nr} · Kategorie ${o.cat} · Bestellung ${o.orderNo}` : '', drawingNo: '', drawingRev: '', generalTol: '', crit2: null, file: null, rows: [], signedBy: '', signedAt: '', hash: '',
    };
    commit((x) => ({ ...x, protocols: [p, ...x.protocols], counters: { ...x.counters, protocol: n }, orders: o ? setIn(x.orders, o.id, (y) => ({ ...y, protocolId: p.id })) : x.orders }),
      [{ entityType: 'mass', entityId: p.id, ref: p.nr, text: tag() + `Maßprotokoll angelegt${o ? ` aus Prüfauftrag ${o.nr} (Kopfdaten übernommen)` : ''}` }, ...(o ? [{ entityType: 'pruef' as const, entityId: o.id, ref: o.nr, text: tag() + `Maßprotokoll ${p.nr} angelegt` }] : [])]);
    return p;
  },

  updateProtocol(id: string, patch: Partial<MassProtokoll>, text?: string) {
    const s = getState(); const p = s.protocols.find((x) => x.id === id);
    if (!p) return;
    const recalc = ('generalTol' in patch && patch.generalTol !== p.generalTol) || ('crit2' in patch && patch.crit2 !== p.crit2);
    const next = { ...p, ...patch };
    if (recalc) next.rows = next.rows.map((r) => applyFallback(r, s.norms, next.generalTol, next.crit2));
    const LBL: Record<string, string> = { artBez: 'Art. Bezeichnung', artNr: 'Art.Nr.', abteilung: 'Abteilung', ersteller: 'Ersteller', pruefling: 'Prüfling', lieferant: 'Lieferant', datum: 'Datum', detail: 'Detail', drawingNo: 'Zeichnungsnr.', drawingRev: 'Zeichnungsindex', generalTol: 'Allgemeintoleranz', crit2: 'Zusatzkriterium', cardDocId: 'Prüfkarte', cardRev: 'Prüfkarten-Revision' };
    const parts = text ? [text] : Object.keys(patch).filter((k) => LBL[k] && (p as unknown as Record<string, unknown>)[k] !== (patch as Record<string, unknown>)[k]).map((k) => `${LBL[k]}: „${clip(String((patch as Record<string, unknown>)[k] ?? ''), 40)}“`);
    if ('supplierId' in patch && (patch.supplierId ?? '') !== (p.supplierId ?? '') && !text) parts.push(patch.supplierId ? `Lieferantenstamm verknüpft: ${supplierById(patch.supplierId)?.name ?? ''}` : 'Lieferant als Freitext (nicht im Lieferantenstamm)');
    if (!parts.length && !patch.file) return;
    if ('supplierId' in patch && !patch.supplierId) delete next.supplierId;
    if ('cardDocId' in patch && !patch.cardDocId) { delete next.cardDocId; delete next.cardRev; }
    commit((x) => ({ ...x, protocols: setIn(x.protocols, id, () => next) }), { entityType: 'mass', entityId: id, ref: p.nr, text: tag() + (parts.join(', ') || 'Zeichnung hinterlegt') + (recalc ? ' – Toleranzen aus Toleranztabellen neu nachgeschlagen' : '') });
  },

  /** 3D-Modell (AP 2l) hinterlegen oder entfernen; nicht nach der Unterschrift */
  setModel(id: string, model: MassModel | null): { ok: boolean; msg: string } {
    const p = getState().protocols.find((x) => x.id === id);
    if (!p) return { ok: false, msg: 'Maßprotokoll nicht gefunden.' };
    if (p.status === 'freigegeben') return { ok: false, msg: 'Unterschriebenes Maßprotokoll – zuerst mit Grund wieder öffnen.' };
    commit((x) => ({ ...x, protocols: setIn(x.protocols, id, (y) => { const { model: _m, ...base } = y; return model ? { ...base, model } : base; }) }),
      { entityType: 'mass', entityId: id, ref: p.nr, text: tag() + (model ? `3D-Modell hinterlegt: „${clip(model.name, 60)}“ (${model.format.toUpperCase()}, ${Math.round(model.size / 1024)} KB, SHA-256 ${model.sha256.slice(0, 16)}…)` : `3D-Modell entfernt: „${clip(p.model?.name ?? '', 60)}“`) });
    return { ok: true, msg: model ? '3D-Modell gespeichert.' : '3D-Modell entfernt.' };
  },

  updateRow(id: string, rowId: string, patch: Partial<MassRow>) {
    const s = getState(); const p = s.protocols.find((x) => x.id === id);
    const r = p?.rows.find((x) => x.id === rowId);
    if (!p || !r) return;
    let next: MassRow = { ...r, ...patch };
    // IST von Hand geändert (ohne neuen Messweg) → bisheriger Messweg gilt nicht mehr (wie Trigger protocol_rows_dxf)
    if ('ist' in patch && !('istMeta' in patch) && patch.ist !== r.ist && next.istMeta) { const { istMeta: _m, ...rest } = next; next = rest; }
    if (('plus' in patch || 'minus' in patch) && (r.tolSource === 'norm' || r.tolSource === '')) next.tolSource = 'manuell', next.normRef = 'manuell eingetragen';
    if ('tolSource' in patch && patch.tolSource === '') next = applyFallback({ ...next, tolSource: '' }, s.norms, p.generalTol, p.crit2);
    else if (['nominal', 'kind', 'leg', 'fit'].some((k) => k in patch)) next = applyFallback(next, s.norms, p.generalTol, p.crit2);
    const LBL: Record<string, string> = { feature: 'Merkmal', kind: 'Art', nominal: 'SOLL', plus: 'Tol [+]', minus: 'Tol [−]', fit: 'Passung', leg: 'Schenkellänge', special: 'Besonderes Merkmal', ist: 'IST', gauge: 'Messmittel', remark: 'Bemerkung', release: 'Freigabe', tolSource: 'Toleranzquelle' };
    const parts = Object.keys(patch).filter((k) => LBL[k] && (r as unknown as Record<string, unknown>)[k] !== (patch as Record<string, unknown>)[k]).map((k) => {
      const v = (patch as Record<string, unknown>)[k];
      return `${LBL[k]}: ${typeof v === 'number' ? fmtNum(v) : `„${clip(String(v ?? ''), 30)}“`}`;
    });
    if (!parts.length) return;
    const ev = evalRow(next);
    const extra = 'ist' in patch && ev.verdict ? ` → ${ev.verdict}${ev.over != null ? ` (Überschreitung ${fmtNum(ev.over)})` : ''}` : '';
    commit((x) => ({ ...x, protocols: setIn(x.protocols, id, (y) => ({ ...y, status: y.status === 'offen' && 'ist' in patch ? 'in_arbeit' : y.status, rows: y.rows.map((z) => (z.id === rowId ? next : z)) })) }),
      { entityType: 'mass', entityId: id, ref: p.nr, text: tag() + `Maß Nr. ${r.nr}: ${parts.join(', ')}${extra}` });
  },

  addRow(id: string) {
    const p = getState().protocols.find((x) => x.id === id);
    if (!p) return;
    const r = emptyRow(Math.max(0, ...p.rows.map((x) => x.nr)) + 1);
    commit((x) => ({ ...x, protocols: setIn(x.protocols, id, (y) => ({ ...y, rows: [...y.rows, r] })) }), { entityType: 'mass', entityId: id, ref: p.nr, text: tag() + `Maß Nr. ${r.nr} manuell hinzugefügt` });
  },
  removeRow(id: string, rowId: string) {
    const p = getState().protocols.find((x) => x.id === id);
    const r = p?.rows.find((x) => x.id === rowId);
    if (!p || !r) return;
    commit((x) => ({ ...x, protocols: setIn(x.protocols, id, (y) => ({ ...y, rows: y.rows.filter((z) => z.id !== rowId) })) }), { entityType: 'mass', entityId: id, ref: p.nr, text: tag() + `Maß Nr. ${r.nr} „${clip(r.feature || '–', 30)}“ entfernt${r.ai && !r.confirmed ? ' (KI-Vorschlag verworfen)' : ''}` });
  },
  renumber(id: string) {
    const p = getState().protocols.find((x) => x.id === id);
    if (!p) return;
    commit((x) => ({ ...x, protocols: setIn(x.protocols, id, (y) => ({ ...y, rows: y.rows.map((z, i) => ({ ...z, nr: i + 1 })) })) }), { entityType: 'mass', entityId: id, ref: p.nr, text: tag() + 'Maße fortlaufend neu nummeriert (1 … n)' });
  },

  /** KI-Ergebnis als Entwurf einfügen – noch NICHT übernommen (confirmed=false). */
  addAiDraft(id: string, rows: Omit<MassRow, 'id' | 'nr'>[], head: { generalTol?: string; drawingNo?: string; drawingRev?: string }, mode: string) {
    const s = getState(); const p = s.protocols.find((x) => x.id === id);
    if (!p) return;
    const general = p.generalTol || head.generalTol || '';
    let nr = Math.max(0, ...p.rows.map((x) => x.nr));
    const add = rows.map((r) => applyFallback({ ...r, id: uuid(), nr: ++nr, ai: true, confirmed: false }, s.norms, general, p.crit2));
    commit((x) => ({ ...x, protocols: setIn(x.protocols, id, (y) => ({ ...y, generalTol: general, drawingNo: y.drawingNo || head.drawingNo || '', drawingRev: y.drawingRev || head.drawingRev || '', rows: [...y.rows, ...add] })) }),
      { entityType: 'mass', entityId: id, ref: p.nr, text: tag() + `KI-Zeichnungsanalyse (${mode}): ${add.length} Maße als ENTWURF eingefügt${head.generalTol ? `, Allgemeintoleranz erkannt: ${head.generalTol}` : ''} – noch nicht übernommen` });
  },
  confirmRows(id: string, rowIds: string[]) {
    const p = getState().protocols.find((x) => x.id === id);
    if (!p || !rowIds.length) return;
    const nrs = p.rows.filter((r) => rowIds.includes(r.id)).map((r) => r.nr);
    commit((x) => ({ ...x, protocols: setIn(x.protocols, id, (y) => ({ ...y, rows: y.rows.map((z) => (rowIds.includes(z.id) ? { ...z, confirmed: true } : z)) })) }),
      { entityType: 'mass', entityId: id, ref: p.nr, text: tag() + `KI-Vorschlag geprüft und übernommen: Maß Nr. ${nrs.join(', ')}` });
  },
  /**
   * Ballon gesetzt (AP 2d): neue Maßzeile mit Ballon – aus einer Bemaßung vorbelegt oder leer. Vom Menschen angeklickt, daher gleich übernommen;
   * draft = viele auf einmal („Alle Bemaßungen übernehmen“) → Entwurf, jede Zeile einzeln prüfen wie KI-Vorschläge.
   */
  addBalloonRows(id: string, items: { row: Partial<MassRow>; balloon: MassBalloon }[], draft = false): MassRow[] {
    const s = getState(); const p = s.protocols.find((x) => x.id === id);
    if (!p || !items.length) return [];
    let nr = Math.max(0, ...p.rows.map((x) => x.nr));
    const add = items.map(({ row, balloon }) => {
      const tolSource: MassRow['tolSource'] = row.plus != null && row.minus != null ? 'zeichnung' : '';
      return applyFallback(emptyRow(++nr, { ...row, tolSource, normRef: tolSource ? 'Toleranz an der Bemaßung' : '', balloon, ...(draft ? { ai: true, confirmed: false, confidence: 1 } : {}) }), s.norms, p.generalTol, p.crit2);
    });
    const one = add.length === 1 ? add[0] : null;
    commit((x) => ({ ...x, protocols: setIn(x.protocols, id, (y) => ({ ...y, rows: [...y.rows, ...add] })) }),
      { entityType: 'mass', entityId: id, ref: p.nr, text: tag() + (one ? `Ballon ${one.nr} gesetzt – Maß Nr. ${one.nr}${one.feature ? ` „${clip(one.feature, 30)}“` : ''}${one.nominal != null ? `, SOLL ${fmtNum(one.nominal)}` : ''}${one.balloon?.handle ? (one.balloon.src === 'pdf' ? ` aus PDF-Text (Seite ${one.balloon.page ?? 1})` : ' aus DXF-Bemaßung') : one.balloon?.src === 'pdf' ? ` auf PDF-Seite ${one.balloon.page ?? 1}` : ''}` : `${add.length} ${add[0].balloon?.src === 'pdf' ? `Maßtexte aus der PDF (Seite ${add[0].balloon.page ?? 1})` : 'Bemaßungen aus der DXF'} als ${draft ? 'ENTWURF' : 'Maße'} mit Ballon eingefügt (Nr. ${add[0].nr}–${add[add.length - 1].nr})${draft ? ' – noch nicht übernommen' : ''}`) });
    return add;
  },
  // ---------- Redlining (AP 2k) ----------
  /** Markierung auf der Zeichnung setzen (nach dem Anlegen unveränderlich); nicht nach der Unterschrift */
  addMarkup(id: string, m: Omit<MassMarkup, 'id' | 'createdBy' | 'createdAt'>): { ok: boolean; msg: string; markup?: MassMarkup } {
    const p = getState().protocols.find((x) => x.id === id);
    if (!p) return { ok: false, msg: 'Maßprotokoll nicht gefunden.' };
    if (p.status === 'freigegeben') return { ok: false, msg: 'Unterschriebenes Maßprotokoll – zuerst mit Grund wieder öffnen.' };
    const bad = markupProblem(m);
    if (bad) return { ok: false, msg: bad };
    const x: MassMarkup = { id: uuid(), ...m, ...(m.kind === 'text' ? { text: m.text.trim() } : {}), createdBy: me(), createdAt: new Date().toISOString() };
    commit((s) => ({ ...s, protocols: setIn(s.protocols, id, (y) => ({ ...y, markups: [...(y.markups ?? []), x] })) }),
      { entityType: 'mass', entityId: id, ref: p.nr, text: tag() + `Markierung gesetzt: ${markupText(x)}` });
    return { ok: true, msg: 'Markierung gesetzt.', markup: x };
  },
  /** Markierung entfernen (bleibt im Audit-Trail; am Server nur als entfernt markiert) */
  removeMarkup(id: string, markupId: string): { ok: boolean; msg: string } {
    const p = getState().protocols.find((x) => x.id === id);
    const mk = p?.markups?.find((x) => x.id === markupId);
    if (!p || !mk) return { ok: false, msg: 'Markierung nicht gefunden.' };
    if (p.status === 'freigegeben') return { ok: false, msg: 'Unterschriebenes Maßprotokoll – zuerst mit Grund wieder öffnen.' };
    commit((s) => ({ ...s, protocols: setIn(s.protocols, id, (y) => { const rest = (y.markups ?? []).filter((z) => z.id !== markupId); const { markups: _m, ...base } = y; return rest.length ? { ...base, markups: rest } : base; }) }),
      { entityType: 'mass', entityId: id, ref: p.nr, text: tag() + `Markierung entfernt: ${markupText(mk)}` });
    return { ok: true, msg: 'Markierung entfernt.' };
  },
  // ---------- Ist-Scans (AP 2e) ----------
  /** Ist-Scan hinzufügen (Datei liegt schon im Datei-Speicher); nicht nach der Unterschrift */
  addScan(id: string, scan: MassScan): { ok: boolean; msg: string } {
    const p = getState().protocols.find((x) => x.id === id);
    if (!p) return { ok: false, msg: 'Maßprotokoll nicht gefunden.' };
    if (p.status === 'freigegeben') return { ok: false, msg: 'Unterschriebenes Maßprotokoll – zuerst mit Grund wieder öffnen.' };
    commit((x) => ({ ...x, protocols: setIn(x.protocols, id, (y) => ({ ...y, scans: [...(y.scans ?? []), scan] })) }),
      { entityType: 'mass', entityId: id, ref: p.nr, text: tag() + `Ist-Scan hochgeladen: „${clip(scan.name, 60)}“${scan.sample ? ` (${clip(scan.sample, 40)})` : ''} · SHA-256 ${scan.file.sha256.slice(0, 16)}…` });
    return { ok: true, msg: 'Ist-Scan gespeichert.' };
  },
  /** Stichprobe/Name ändern oder Ausrichtung übernehmen/zurücksetzen */
  updateScan(id: string, scanId: string, patch: Partial<Pick<MassScan, 'name' | 'sample' | 'align'>>) {
    const p = getState().protocols.find((x) => x.id === id);
    const sc = p?.scans?.find((x) => x.id === scanId);
    if (!p || !sc || p.status === 'freigegeben') return;
    const at = new Date().toISOString();
    const next: MassScan = { ...sc, ...patch, ...('align' in patch ? { alignedBy: patch.align ? me() : '', alignedAt: patch.align ? at : '' } : {}) };
    const parts: string[] = [];
    if ('align' in patch) parts.push(patch.align ? `ausgerichtet (${alignText(patch.align)})` : 'Ausrichtung zurückgesetzt');
    if ('sample' in patch && patch.sample !== sc.sample) parts.push(`Stichprobe: „${clip(patch.sample ?? '', 40)}“`);
    if ('name' in patch && patch.name !== sc.name) parts.push(`umbenannt: „${clip(patch.name ?? '', 60)}“`);
    if (!parts.length) return;
    commit((x) => ({ ...x, protocols: setIn(x.protocols, id, (y) => ({ ...y, scans: (y.scans ?? []).map((z) => (z.id === scanId ? next : z)) })) }),
      { entityType: 'mass', entityId: id, ref: p.nr, text: tag() + `Ist-Scan „${clip(sc.name, 40)}“ ${parts.join(', ')}` });
  },
  /** Ist-Scan entfernen – nicht, solange ein IST-Wert ihn als Messweg nutzt */
  removeScan(id: string, scanId: string): { ok: boolean; msg: string } {
    const p = getState().protocols.find((x) => x.id === id);
    const sc = p?.scans?.find((x) => x.id === scanId);
    if (!p || !sc) return { ok: false, msg: 'Ist-Scan nicht gefunden.' };
    if (p.status === 'freigegeben') return { ok: false, msg: 'Unterschriebenes Maßprotokoll – zuerst mit Grund wieder öffnen.' };
    const used = p.rows.filter((r) => r.istMeta?.scan === scanId).map((r) => r.nr);
    if (used.length) return { ok: false, msg: `Ist-Scan ist Messweg von Maß Nr. ${used.join(', ')} – zuerst diese IST-Werte ändern.` };
    commit((x) => ({ ...x, protocols: setIn(x.protocols, id, (y) => { const rest = (y.scans ?? []).filter((z) => z.id !== scanId); const { scans: _s, ...base } = y; return rest.length ? { ...base, scans: rest } : base; }) }),
      { entityType: 'mass', entityId: id, ref: p.nr, text: tag() + `Ist-Scan entfernt: „${clip(sc.name, 60)}“` });
    return { ok: true, msg: 'Ist-Scan entfernt.' };
  },
  /** Ballon verschieben oder entfernen (die Maßzeile bleibt); false = nicht erlaubt bzw. unverändert */
  setBalloon(id: string, rowId: string, balloon: MassBalloon | null): boolean {
    const p = getState().protocols.find((x) => x.id === id);
    const r = p?.rows.find((x) => x.id === rowId);
    if (!p || !r) return false;
    if (p.status === 'freigegeben') { toast('Unterschriebenes Maßprotokoll – Ballons sind fest.', 'err'); return false; }
    if (JSON.stringify(r.balloon ?? null) === JSON.stringify(balloon)) return false;
    const moved = !!(balloon && r.balloon);
    const what = !moved ? '' : balloon!.x !== r.balloon!.x || balloon!.y !== r.balloon!.y ? ' (Spitze)' : '';
    const next: MassRow = balloon ? { ...r, balloon } : (({ balloon: _b, ...rest }) => rest)(r);
    commit((x) => ({ ...x, protocols: setIn(x.protocols, id, (y) => ({ ...y, rows: y.rows.map((z) => (z.id === rowId ? next : z)) })) }),
      { entityType: 'mass', entityId: id, ref: p.nr, text: tag() + `Maß Nr. ${r.nr}: Ballon ${balloon ? (moved ? `verschoben${what}` : 'gesetzt') : 'entfernt'}` });
    return true;
  },
  recalcAll(id: string) {
    const s = getState(); const p = s.protocols.find((x) => x.id === id);
    if (!p) return;
    commit((x) => ({ ...x, protocols: setIn(x.protocols, id, (y) => ({ ...y, rows: y.rows.map((r) => applyFallback(r, s.norms, y.generalTol, y.crit2)) })) }), { entityType: 'mass', entityId: id, ref: p.nr, text: tag() + 'Allgemeintoleranzen aus aktuellem Toleranztabellen neu nachgeschlagen' });
  },

  /** Vorgabe fertig: alle KI-Entwürfe geprüft, alle Maße mit Toleranz → Protokoll für die Messung freigeben */
  generate(id: string): { ok: boolean; msg: string } {
    const p = getState().protocols.find((x) => x.id === id);
    if (!p) return { ok: false, msg: '' };
    const sm = protocolSummary(p);
    if (!sm.total) return { ok: false, msg: 'Noch keine Maße erfasst.' };
    if (sm.drafts) return { ok: false, msg: `${sm.drafts} KI-Vorschläge sind noch nicht geprüft.` };
    if (sm.noTol) return { ok: false, msg: `${sm.noTol} Maße ohne SOLL oder Toleranz.` };
    commit((x) => ({ ...x, protocols: setIn(x.protocols, id, (y) => ({ ...y, status: 'in_arbeit' })) }), { entityType: 'mass', entityId: id, ref: p.nr, text: tag() + `Protokoll generiert: ${sm.total} Prüfmaße freigegeben zur Messung` });
    return { ok: true, msg: 'Protokoll generiert – jetzt messen und IST-Werte eintragen.' };
  },

  /** Abschluss mit Unterschrift (Name + Zeit + SHA-256 des Inhalts). Danach gesperrt. */
  sign(id: string): { ok: boolean; msg: string } {
    const s = getState(); const p = s.protocols.find((x) => x.id === id);
    if (!p) return { ok: false, msg: '' };
    if (s.role === 'melder' || s.role === 'leser') return { ok: false, msg: 'Abschließen dürfen Bearbeiter oder QM-Leitung.' };
    const sm = protocolSummary(p);
    if (sm.drafts || sm.noTol) return { ok: false, msg: 'Erst Vorgabe vervollständigen (KI-Entwürfe prüfen, Toleranzen ergänzen).' };
    if (!sm.complete) return { ok: false, msg: `Noch ${sm.total - sm.measured} Maße ohne IST-Wert.` };
    const missingRel = p.rows.filter((r) => !r.release).length;
    if (missingRel) return { ok: false, msg: `Bei ${missingRel} Maßen fehlt die Spalte „Freigabe“.` };
    const wrong = p.rows.filter((r) => evalRow(r).verdict === 'NON-CONFORM' && r.release === 'io').length;
    if (wrong) return { ok: false, msg: `${wrong} NON-CONFORM-Maße sind als „i.O.“ markiert – nur n.i.O. oder Sonderfreigabe möglich.` };
    const by = me(); const at = new Date().toISOString();
    const h = protocolHash(p, by, at);
    commit((x) => ({ ...x, protocols: setIn(x.protocols, id, (y) => ({ ...y, status: 'freigegeben', signedBy: by, signedAt: at, hash: h })) }),
      { entityType: 'mass', entityId: id, ref: p.nr, text: tag() + `Protokoll abgeschlossen und unterschrieben von ${by} – ${sm.nok ? `${sm.nok} NON-CONFORM` : 'alle Maße CONFORM'} – SHA-256 ${h.slice(0, 16)}…` });
    return { ok: true, msg: 'Abgeschlossen und versiegelt.' };
  },
  reopen(id: string, reason: string) {
    const p = getState().protocols.find((x) => x.id === id);
    if (!p || !reason.trim()) return;
    commit((x) => ({ ...x, protocols: setIn(x.protocols, id, (y) => ({ ...y, status: 'in_arbeit', signedBy: '', signedAt: '', hash: '' })) }), { entityType: 'mass', entityId: id, ref: p.nr, text: tag() + `Wieder geöffnet (vorheriges Siegel ${p.hash.slice(0, 16)}… bleibt im Audit-Trail) – Grund: „${clip(reason, 80)}“` });
  },

  // ---------- Toleranztabellen ----------
  updateNorm(id: string, patch: Partial<NormTable>, text: string) {
    const n = getState().norms.find((x) => x.id === id);
    if (!n) return;
    commit((x) => ({ ...x, norms: setIn(x.norms, id, (y) => ({ ...y, ...patch, updatedAt: new Date().toISOString() })) }), { entityType: 'norm', entityId: id, ref: n.title, text: tag() + text });
  },
  updateNormRow(id: string, rowId: string, patch: Partial<NormRow>) {
    const n = getState().norms.find((x) => x.id === id);
    const r = n?.rows.find((x) => x.id === rowId);
    if (!n || !r) return;
    const parts = Object.entries(patch).filter(([k, v]) => (r as unknown as Record<string, unknown>)[k] !== v).map(([k, v]) => `${k}=${fmtNum(v as number)}`);
    if (!parts.length) return;
    actP.updateNorm(id, { rows: n.rows.map((x) => (x.id === rowId ? { ...x, ...patch } : x)) }, `Zeile ${fmtNum(r.from)}–${fmtNum(r.to)} geändert: ${parts.join(', ')}`);
  },
  addNormRow(id: string) {
    const n = getState().norms.find((x) => x.id === id);
    if (!n) return;
    const last = n.rows[n.rows.length - 1];
    const r: NormRow = { id: uid(), from: last?.to ?? 0, to: (last?.to ?? 0) + 10, plus: 0.1, minus: -0.1, c2From: n.crit2Label ? 0 : null, c2To: n.crit2Label ? 100 : null };
    actP.updateNorm(id, { rows: [...n.rows, r] }, `Bereich ${fmtNum(r.from)}–${fmtNum(r.to)} hinzugefügt`);
  },
  removeNormRow(id: string, rowId: string) {
    const n = getState().norms.find((x) => x.id === id);
    const r = n?.rows.find((x) => x.id === rowId);
    if (!n || !r) return;
    actP.updateNorm(id, { rows: n.rows.filter((x) => x.id !== rowId) }, `Bereich ${fmtNum(r.from)}–${fmtNum(r.to)} entfernt`);
  },
  addNorm(p: Pick<NormTable, 'code' | 'cls' | 'title' | 'kind' | 'lookup' | 'crit2Label'>) {
    const t: NormTable = { ...p, id: uuid(), rows: [], note: '', source: 'Werknorm / eigene Eingabe', active: false, updatedAt: new Date().toISOString() };
    commit((x) => ({ ...x, norms: [...x.norms, t] }), { entityType: 'norm', entityId: t.id, ref: t.title, text: tag() + 'Normtabelle angelegt' });
    return t;
  },
};

/** Inhalts-Prüfsumme eines Maßprotokolls (für Siegel und spätere Nachprüfung) */
export function protocolHash(p: MassProtokoll, by: string, at: string): string {
  // supplierId (AP 3a) ist ein Verweis, kein Inhalt: der Lieferantenname steht als Text im Siegel
  const { hash: _h, signedAt: _a, signedBy: _b, status: _st, supplierId: _sid, ...core } = p;
  return sha256(JSON.stringify({ core, by, at }));
}

export const stageInfo = (o: PruefAuftrag) => {
  const s = getState();
  const rule = ruleOf(s.routingRules, o.cat);
  const loc = locFor(o.lagerort, s);
  return { rule, step: nextStep(o, rule, loc, featureOn(s.features, 'pruef_lager')), place: placeFor(rule, loc), label: STAGE_LABEL[o.stage] };
};

// ---------- Supabase-Modus ----------
// Ohne lokale Audit-Einträge (pruef, mass, norm, rule); nach der Aktion der passende Schritt am Server.
const CLOUD_TYPES = new Set(['pruef', 'mass', 'norm', 'rule']);
type ActFn = (...args: unknown[]) => unknown;
type Res = { ok: boolean; msg: string; defectId?: string } | undefined;
type After = (w: PruefenWriter, a: unknown[], res: unknown, changed: boolean) => Promise<void> | undefined;
const orderOf = (id: unknown) => getState().orders.find((o) => o.id === id);
const sollOf = (id: unknown) => { const o = orderOf(id); return o ? stageInfo(o).place : ''; };
const PRUEF_RPC: Partial<Record<keyof typeof actP, After>> = {
  bookIn: (w, a, res) => ((res as Res)?.ok ? Promise.all([w.advance(a[0] as string, 'buchen', { place: orderOf(a[0])?.bookedPlace ?? '' }), typeof a[2] === 'boolean' ? w.setOnTime(a[0] as string, a[2]) : undefined]).then(() => undefined)
    : orderOf(a[0])?.stage === 'bestellt' && (res as Res)?.msg.startsWith('Falscher') ? w.misbook(a[0] as string, a[1] as string, sollOf(a[0])) : undefined),
  requestSample: (w, a, _r, ch) => (ch ? w.advance(a[0] as string, 'anfordern', { length: a[1], count: a[2] }) : undefined),
  handover: (w, a, _r, ch) => (ch ? w.advance(a[0] as string, 'liefern', { qty: a[1] }) : undefined),
  startTest: (w, a, _r, ch) => (ch ? w.advance(a[0] as string, 'starten', {}) : undefined),
  // Zielplatz der App mitgeben: fehlt der Lagerort am Server (Standard-Lagerorte der App), übernimmt ihn der Server
  finish: (w, a, res) => ((res as Res)?.ok ? w.advance(a[0] as string, 'abschliessen', { result: a[1], note: a[2], certException: a[3] ?? '', defectId: (res as Res)?.defectId ?? null, finalPlace: orderOf(a[0])?.finalPlace ?? '' }) : undefined),
  skipLot: (w, a, res) => ((res as Res)?.ok ? w.advance(a[0] as string, 'skiplot', { reason: a[1], certException: a[2] ?? '', finalPlace: orderOf(a[0])?.finalPlace ?? '' }) : undefined),
  rebook: (w, a, _r, ch) => (ch ? w.advance(a[0] as string, 'umbuchen', {}) : undefined),
  setOnTime: (w, a, res, ch) => ((res as Res)?.ok && ch ? w.setOnTime(a[0] as string, a[1] as boolean) : undefined),
  generate: (w, a, res) => ((res as Res)?.ok ? w.generate(a[0] as string) : undefined),
  sign: (w, a, res) => ((res as Res)?.ok ? w.sign(a[0] as string) : undefined),
  reopen: (w, a, _r, ch) => (ch ? w.reopen(a[0] as string, a[1] as string) : undefined),
};
for (const k of Object.keys(actP) as (keyof typeof actP)[]) {
  const f = actP[k] as unknown as ActFn;
  const after = PRUEF_RPC[k];
  (actP as unknown as Record<string, ActFn>)[k] = (...args: unknown[]) => {
    const w = pruefenCloud();
    if (!w) return f.apply(actP, args);
    const before = getState();
    const res = withoutLocalAudit(CLOUD_TYPES, () => f.apply(actP, args));
    const p = after?.(w, args, res, getState() !== before);
    if (p) background(p);
    return res;
  };
}
