// Risiken & Chancen (ISO 9001:2026 6.1.2 / 6.1.3) – reine Logik.
// Risikowert R = Auswirkung × Wahrscheinlichkeit (je 1–5 → 1–25). Bewusst NICHT „RPZ“: die heißt in der FMEA B × A × E (1–1000).
// Der Status wird nie gesetzt, sondern berechnet (wie die Ampel bei Anlagen).
import { officialState } from './firstReviewLogic';
import type { AppState, Measure, Risk, RiskKind, RiskRating, RiskStrategy } from '../types';
import { catFor } from './picklistDefs';
import { activeProcs } from './mapLogic';
import { assetAmpel } from './assetLogic';
import { skillHints } from './skillLogic';
import { anomalies, rowsFromDefects } from './fskLogic';
import { todayISO } from './util';
import { allMeasures } from './measureSource';

export const STRATEGY_LABEL: Record<RiskStrategy, string> = { vermeiden: 'Vermeiden', vermindern: 'Vermindern', uebertragen: 'Übertragen (z. B. Versicherung, Vertrag)', akzeptieren: 'Akzeptieren', nutzen: 'Nutzen (Chance)' };
export const IMPACT_LABEL = ['', 'unbedeutend', 'gering', 'spürbar', 'schwer', 'existenzbedrohend'];
export const LIKELIHOOD_LABEL = ['', 'sehr selten', 'selten', 'gelegentlich', 'häufig', 'fast sicher'];
export const CHANCE_IMPACT_LABEL = ['', 'kaum Nutzen', 'kleiner Nutzen', 'spürbarer Nutzen', 'großer Nutzen', 'sehr großer Nutzen'];

export const scoreOf = (r: RiskRating) => r.impact * r.likelihood;
export type Band = 'gering' | 'mittel' | 'hoch' | 'kritisch';
/** 1–4 gering · 5–9 mittel · 10–14 hoch · 15–25 kritisch */
export const bandOf = (score: number): Band => (score >= 15 ? 'kritisch' : score >= 10 ? 'hoch' : score >= 5 ? 'mittel' : 'gering');
export const BAND_LABEL: Record<Band, string> = { gering: 'gering', mittel: 'mittel', hoch: 'hoch', kritisch: 'kritisch' };
/** Ampelfarben je Band (Risikomatrix und Managementbewertung) */
export const BAND_HEX: Record<Band, string> = { gering: '#10b981', mittel: '#eab308', hoch: '#f97316', kritisch: '#dc2626' };
export const CHANCE_BAND_LABEL: Record<Band, string> = { gering: 'klein', mittel: 'mittel', hoch: 'groß', kritisch: 'sehr groß' };
/** Ab diesem Risikowert ist eine Maßnahme Pflicht (oder eine begründete Akzeptanz durch die QM-Leitung) */
export const ACTION_FROM = 10;

export const measuresOf = (s: Pick<AppState, 'measures' | 'cloudMeasures'>, id: string): Measure[] => allMeasures(s).filter((m) => m.refType === 'risiko' && m.refId === id);

export type RiskStatus = 'offen' | 'in_behandlung' | 'wirksamkeit_pruefen' | 'gemindert' | 'akzeptiert' | 'geschlossen';
export const STATUS_LABEL: Record<RiskStatus, string> = { offen: 'Offen', in_behandlung: 'In Behandlung', wirksamkeit_pruefen: 'Wirksamkeit prüfen', gemindert: 'Gemindert', akzeptiert: 'Akzeptiert', geschlossen: 'Geschlossen' };
/**
 * Status (berechnet): geschlossen → akzeptiert → gemindert (Wirksamkeit neu bewertet) → Wirksamkeit prüfen (alle Maßnahmen erledigt)
 * → in Behandlung (offene Maßnahmen) → offen. Bei Chancen heißt „gemindert“ sinngemäß „genutzt“.
 */
export function riskStatus(s: Pick<AppState, 'measures' | 'cloudMeasures'>, r: Risk): RiskStatus {
  if (!r.active) return 'geschlossen';
  if (r.acceptance) return 'akzeptiert';
  const ms = measuresOf(s, r.id);
  if (r.effectiveness && ms.every((m) => m.done)) return 'gemindert';
  if (ms.length && ms.every((m) => m.done)) return 'wirksamkeit_pruefen';
  if (ms.length) return 'in_behandlung';
  return 'offen';
}
export const statusLabel = (r: Risk, st: RiskStatus) => (r.kind === 'chance' && st === 'gemindert' ? 'Genutzt' : STATUS_LABEL[st]);
/** Aktuelle Bewertung: nach Wirksamkeitsprüfung die neue, sonst die Ausgangsbewertung */
export const currentRating = (r: Risk): RiskRating => (r.effectiveness ? { impact: r.effectiveness.impact, likelihood: r.effectiveness.likelihood } : { impact: r.impact, likelihood: r.likelihood });
export const currentScore = (r: Risk) => scoreOf(currentRating(r));

export const activeRisks = (s: Pick<AppState, 'risks'>, kind?: RiskKind) => (s.risks ?? []).filter((r) => r.active && (!kind || r.kind === kind));

/** Was fehlt? (für Hinweise und den Druck) */
export function riskIssues(s: Pick<AppState, 'measures' | 'cloudMeasures'>, r: Risk, today = todayISO()): string[] {
  const out: string[] = [];
  const st = riskStatus(s, r);
  const ms = measuresOf(s, r.id);
  if (r.kind === 'risiko' && currentScore(r) >= ACTION_FROM && st === 'offen') out.push(`Risikowert ${currentScore(r)} ≥ ${ACTION_FROM}: Maßnahme festlegen oder begründet akzeptieren`);
  if (ms.some((m) => !m.done && m.due && m.due < today)) out.push('Maßnahme überfällig');
  if (st === 'wirksamkeit_pruefen') out.push('Maßnahmen erledigt – Wirksamkeit neu bewerten');
  if (r.reviewDate && r.reviewDate < today && st !== 'geschlossen') out.push('Überprüfung überfällig');
  if (!r.owner.trim()) out.push('Verantwortliche Person fehlt');
  if ((st === 'in_behandlung' || st === 'offen') && !r.target && r.kind === 'risiko' && r.strategy !== 'akzeptieren') out.push('Ziel nach Maßnahmen nicht bewertet');
  return out;
}

// ---------- Matrix ----------
export interface MatrixCell { impact: number; likelihood: number; score: number; band: Band; items: Risk[] }
/** 5 × 5; Zeile 0 = Wahrscheinlichkeit 5 (oben), Spalte 0 = Auswirkung 1 (links) */
export function matrix(risks: Risk[], pos: (r: Risk) => RiskRating): MatrixCell[][] {
  const rows: MatrixCell[][] = [];
  for (let l = 5; l >= 1; l--) {
    const row: MatrixCell[] = [];
    for (let i = 1; i <= 5; i++) row.push({ impact: i, likelihood: l, score: i * l, band: bandOf(i * l), items: [] });
    rows.push(row);
  }
  for (const r of risks) {
    const p = pos(r);
    const i = Math.min(5, Math.max(1, Math.round(p.impact))), l = Math.min(5, Math.max(1, Math.round(p.likelihood)));
    rows[5 - l][i - 1].items.push(r);
  }
  rows.forEach((row) => row.forEach((c) => c.items.sort((a, b) => a.nr.localeCompare(b.nr))));
  return rows;
}
export function bandCounts(risks: Risk[], pos: (r: Risk) => RiskRating = currentRating): Record<Band, number> {
  const c: Record<Band, number> = { gering: 0, mittel: 0, hoch: 0, kritisch: 0 };
  risks.forEach((r) => { c[bandOf(scoreOf(pos(r)))]++; });
  return c;
}
export const nextRiskNr = (s: Pick<AppState, 'risks'>, kind: RiskKind) => {
  const p = kind === 'chance' ? 'C' : 'R';
  const n = Math.max(0, ...(s.risks ?? []).filter((r) => r.kind === kind).map((r) => Number(r.nr.slice(2)) || 0)) + 1;
  return `${p}-${String(n).padStart(3, '0')}`;
};

// =====================================================================================================
// Vorschläge aus den Live-Daten der anderen Module (regelbasiert, immer „Prüfen & übernehmen“)
// =====================================================================================================
export interface RiskSuggestion { key: string; why: string; draft: Pick<Risk, 'kind' | 'title' | 'description' | 'category' | 'processId' | 'assetId' | 'supplier' | 'impact' | 'likelihood' | 'strategy'> }
const since = (today: string, days: number) => { const d = new Date(today + 'T12:00:00'); d.setDate(d.getDate() - days); return d.toISOString().slice(0, 10); };

export function riskSuggestions(s: AppState, today = todayISO()): RiskSuggestion[] {
  const out: RiskSuggestion[] = [];
  const known = new Set((s.risks ?? []).map((r) => r.source));
  // Schon abgedeckt? (gleiche Anlage, gleicher Lieferant, gleicher Prozess mit Verantwortungs-Thema)
  const act = (s.risks ?? []).filter((r) => r.active);
  const hasAsset = (id: string) => act.some((r) => r.assetId === id);
  const hasSupplier = (n: string) => act.some((r) => r.supplier.trim().toLowerCase() === n.toLowerCase());
  const hasProc = (id: string, re: RegExp) => act.some((r) => r.processId === id && re.test(r.title));
  const d180 = since(today, 180);
  // 1) Anlagen: wiederholte Defekte oder gesperrte Prüfmittel
  for (const a of (s.assets ?? []).filter((x) => x.active)) {
    const defects = (s.assetEvents ?? []).filter((e) => e.assetId === a.id && e.kind === 'defekt' && e.at.slice(0, 10) >= d180).length;
    const red = assetAmpel(a, today).ampel === 'rot';
    if ((defects >= 2 || (red && a.kind === 'maschine')) && !hasAsset(a.id)) {
      out.push({ key: `ki:asset:${a.nr}`, why: `${a.nr} ${a.name}: ${defects} Defekt${defects === 1 ? '' : 'e'} in 180 Tagen${red ? ', derzeit gesperrt' : ''}.`, draft: {
        kind: 'risiko', title: `Ausfall ${a.name}`, description: `Ungeplanter Stillstand von ${a.nr} ${a.name} (${a.location}) gefährdet Liefertermine und Teilequalität.`, category: catFor('risikoKategorien', 'asset', s),
        processId: null, assetId: a.id, supplier: '', impact: 4, likelihood: Math.min(5, 2 + defects), strategy: 'vermindern' } });
    }
  }
  // 2) Lieferanten: n.i.O.-Prüfaufträge im Wareneingang (letzte 180 Tage)
  const bySup = new Map<string, { n: number; nio: number }>();
  (s.orders ?? []).filter((o) => o.createdAt.slice(0, 10) >= d180 && o.supplier.trim() && o.result).forEach((o) => {
    const k = o.supplier.trim(); const v = bySup.get(k) ?? { n: 0, nio: 0 };
    v.n++; if (o.result === 'nio') v.nio++; bySup.set(k, v);
  });
  bySup.forEach((v, sup) => {
    if (v.nio >= 2 && !hasSupplier(sup)) out.push({ key: `ki:lieferant:${sup.toLowerCase()}`, why: `${sup}: ${v.nio} von ${v.n} Prüfaufträgen n.i.O. in 180 Tagen.`, draft: {
      kind: 'risiko', title: `Qualitätsprobleme Lieferant ${sup}`, description: `Wiederholt n.i.O.-Ware von ${sup} – Gefahr von Fehlteilen in der Fertigung und beim Kunden.`, category: catFor('risikoKategorien', 'supplier', s),
      processId: activeProcs(s).find((p) => /einkauf|wareneingang/i.test(p.name))?.id ?? null, assetId: null, supplier: sup, impact: 3, likelihood: Math.min(5, 1 + v.nio), strategy: 'vermindern' } });
  });
  // 3) Personal: Engpass bei Pflichtqualifikationen
  skillHints(s, today).filter((h) => h.id.startsWith('min-')).forEach((h) => out.push({ key: `ki:${h.id}`, why: h.text, draft: {
    kind: 'risiko', title: h.title.replace(/^Engpass /, 'Qualifikationsengpass '), description: `${h.text} Bei Urlaub oder Krankheit steht der Arbeitsplatz still oder wird von nicht freigegebenen Personen bedient.`, category: catFor('risikoKategorien', 'staff', s),
    processId: activeProcs(s).find((p) => /personal|qualifik/i.test(p.name))?.id ?? null, assetId: null, supplier: '', impact: 3, likelihood: h.level === 'kritisch' ? 4 : 3, strategy: 'vermindern' } }));
  // 4) Prozess: deutlich steigende Fehlerart (Fehlersammelkarte)
  anomalies(rowsFromDefects(officialState(s).defects), { measure: 'meldungen', origin: 'alle', today }).filter((a) => a.level === 'kritisch' && a.kind !== 'tag').forEach((a) => out.push({ key: `ki:trend:${a.type.toLowerCase()}`, why: `Fehlerart „${a.type}“: ${a.current} Meldungen in 7 Tagen (erwartet ${(Math.round(a.expected * 10) / 10).toLocaleString('de-AT')}).`, draft: {
    kind: 'risiko', title: `Steigende Fehlerrate „${a.type}“`, description: `Die Fehlerart „${a.type}“ nimmt deutlich zu – Ursache unklar, Gefahr von Reklamationen.`, category: catFor('risikoKategorien', 'process', s),
    processId: null, assetId: null, supplier: '', impact: 3, likelihood: 4, strategy: 'vermindern' } }));
  // 5) Organisation: Prozess ohne Verantwortung
  activeProcs(s).filter((p) => !(s.orgRoles ?? []).some((r) => r.active && r.id === p.ownerRoleId && r.holder.trim()) && !hasProc(p.id, /verantwort/i)).slice(0, 3).forEach((p) => out.push({ key: `ki:owner:${p.id}`, why: `Prozess „${p.name}“ hat keine besetzte Prozessverantwortung.`, draft: {
    kind: 'risiko', title: `Unklare Verantwortung: ${p.name}`, description: `Ohne besetzte Prozessverantwortung bleiben Abweichungen und Kennzahlen in „${p.name}“ liegen.`, category: catFor('risikoKategorien', 'process', s),
    processId: p.id, assetId: null, supplier: '', impact: 3, likelihood: 3, strategy: 'vermindern' } }));
  return out.filter((x) => !known.has(x.key));
}
