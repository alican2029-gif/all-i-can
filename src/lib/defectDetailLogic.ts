// Stufe B2a – Falldetail: welche Karten sind offen, welche eingeklappt, und was steht im Kopf (kurzer Zähler/Status).
// Reine Regeln ohne Store und React. Grundsatz: nichts verstecken, was Handeln verlangt – Warnungen, Pflichtlücken,
// aktive Lieferanten-8D, fehlende Fotos und nicht gespeicherte Fotos halten die Karte offen; „zu“ heißt nur: nichts zu tun.
import type { Direction } from '../types.ts';
import { directionLabel } from './directionLogic.ts';

export type SectionId = 'richtung' | 'lieferant8d' | 'rekla' | 'fotos' | 'kosten';
export type SectionTone = 'neutral' | 'warn' | 'ok';

export interface SectionPlan {
  id: SectionId;
  /** false = Karte ist für diesen Fall unzutreffend (kein Aufklappen, nur ein Hinweis im Kopf) */
  applicable: boolean;
  /** Startzustand; wird nie automatisch wieder geschlossen */
  open: boolean;
  /** kurzer Zähler/Status für den Kopf, z. B. „1 aktiv“ oder „0 Einträge“ */
  summary: string;
  tone: SectionTone;
}

export interface PlanInput {
  direction: Direction | null | undefined;
  supplierId?: string | null;
  supplierName?: string;
  customer?: string;
  /** Lieferanten-8D-Anforderungen dieses Falls (ohne stornierte) */
  s8dActive: number;
  s8dDone: number;
  s8dOverdue: number;
  /** fehlende Pareto-Angaben bei Richtung „Kunde“ (Produktgruppe, Lieferdatum, Fehlerbild) */
  paretoMissing: number;
  photoCount: number;
  photoLost: number;
  costCount: number;
  /** Summe der Kosten, bereits formatiert (z. B. „120,00 €“); leer = keine */
  costSumText?: string;
}

const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;

export function planSections(i: PlanInput): Record<SectionId, SectionPlan> {
  const unclassified = !i.direction;
  const supplierMissing = i.direction === 'lieferant' && !i.supplierId;
  const richtung: SectionPlan = {
    id: 'richtung', applicable: true,
    open: unclassified || supplierMissing,
    tone: unclassified || supplierMissing ? 'warn' : 'neutral',
    summary: unclassified ? 'noch nicht eingestuft' : supplierMissing ? 'Lieferant fehlt' : [directionLabel(i.direction), i.direction === 'lieferant' ? i.supplierName : i.direction === 'kunde' ? i.customer : ''].filter((x) => x && x.trim()).join(' · '),
  };

  const s8dTotal = i.s8dActive + i.s8dDone;
  const needsFirstRequest = i.direction === 'lieferant' && s8dTotal === 0;
  const lieferant8d: SectionPlan = {
    id: 'lieferant8d', applicable: true,
    open: i.s8dActive > 0 || needsFirstRequest,
    tone: i.s8dOverdue > 0 ? 'warn' : 'neutral',
    summary: i.s8dActive > 0
      ? `${i.s8dActive} aktiv${i.s8dOverdue > 0 ? ` · ${i.s8dOverdue} überfällig` : ''}`
      : s8dTotal > 0 ? `${n(i.s8dDone, 'abgeschlossen', 'abgeschlossen')}` : needsFirstRequest ? 'noch nicht angefordert' : '0 Anforderungen',
  };

  const kunde = i.direction === 'kunde';
  const rekla: SectionPlan = {
    id: 'rekla', applicable: kunde,
    open: kunde && i.paretoMissing > 0,
    tone: kunde && i.paretoMissing > 0 ? 'warn' : kunde ? 'ok' : 'neutral',
    summary: !kunde ? 'gilt nur bei Richtung „Kunde“' : i.paretoMissing > 0 ? `${i.paretoMissing} ${i.paretoMissing === 1 ? 'Angabe fehlt' : 'Angaben fehlen'}` : 'vollständig',
  };

  const fotos: SectionPlan = {
    id: 'fotos', applicable: true,
    open: i.photoCount === 0 || i.photoLost > 0,
    tone: i.photoCount === 0 || i.photoLost > 0 ? 'warn' : 'neutral',
    summary: i.photoLost > 0 ? `${i.photoLost} nicht gespeichert` : i.photoCount === 0 ? 'kein Foto – Pflicht' : n(i.photoCount, 'Foto', 'Fotos'),
  };

  const kosten: SectionPlan = {
    id: 'kosten', applicable: true,
    open: i.costCount > 0,
    tone: 'neutral',
    summary: `${n(i.costCount, 'Eintrag', 'Einträge')}${i.costCount > 0 && i.costSumText ? ` · ${i.costSumText}` : ''}`,
  };

  return { richtung, lieferant8d, rekla, fotos, kosten };
}

// ---------- Abgeschlossener Fall: „Fehlerdaten“ als kompakte Zusammenfassung ----------
export interface FactsInput { article: string; batch: string; errorType: string; location: string; qty: number | null | undefined; blocked: boolean | null | undefined; description: string }
export interface Fact { label: string; value: string }
/** Kernangaben einer Meldung, untereinander lesbar (am Handy je Zeile eine Angabe, nie nebeneinander gequetscht); Leeres entfällt */
export function closedFacts(d: FactsInput): Fact[] {
  const out: Fact[] = [];
  const add = (label: string, value: string | null | undefined) => { const v = (value ?? '').trim(); if (v) out.push({ label, value: v }); };
  add('Artikel', d.article); add('Charge / Auftrag', d.batch); add('Fehlerart', d.errorType); add('Fehlerort', d.location);
  if (d.qty != null) add('Menge', `${d.qty} Stück`);
  out.push({ label: 'Sofort-Sperre', value: d.blocked ? 'ja' : 'nein' });
  return out;
}
/** Kurzstatus im Kopf der eingeklappten Karte: Fehlerart, sonst der Hinweis, dass sie noch fehlt (höchstens 32 Zeichen) */
export function closedSummary(d: Pick<FactsInput, 'errorType'>): string {
  const t = d.errorType.trim();
  return t ? (t.length > 32 ? `${t.slice(0, 31)}…` : t) : 'Fehlerart offen';
}
