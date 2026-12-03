// Werte für die Einrichtung einer neuen Firma (Betreiber-Seite → /api/operator/orgs → org_setup / demo_seed).
// Eine Quelle: dieselben Startwerte und Branchen-Vorlagen wie im lokalen Prototyp (masterData, picklistDefs,
// industryTemplates, seed). Die Vorlage wird gegen eine leere Firma geplant – also ohne „benutzt, bleibt aktiv“.
import type { AppState } from '../../types';
import { planTemplate, type IndustryKey } from '../industryTemplates';
import { initPayload } from '../masterDataDb';
import { migrate } from '../migrate';
import { picklistInitPayload, templateApplyArgs } from '../picklistDb';
import { normSeed, ruleSeed } from '../pruefDb';
import { SEED_RULES, seedNorms } from '../pruefLogic';
import { seedState } from '../seed';

/** Neue, leere Firma: Standard-Auswahllisten und -Schichten, keine Datensätze */
function emptyOrg(): AppState {
  const s = seedState();
  return {
    ...s, picklists: undefined, shifts: undefined, defects: [], faultCatalog: [], mapProcesses: [], paretoSheets: [], sfmPoints: [], sfmMeetings: [],
    workplaces: [], employees: [], protocols: [], dokumente: [], projects: [], risks: [], skills: [],
  };
}

export function orgSetupPayload(industry: IndustryKey) {
  const tpl = templateApplyArgs(planTemplate(emptyOrg(), industry, 'angleichen'));
  const md = initPayload();
  return { p_departments: md.p_departments, p_locations: md.p_locations, p_lists: picklistInitPayload(), p_tpl_lists: tpl.p_lists, p_tpl_shifts: tpl.p_shifts };
}

/** Demo-Daten der fiktiven Muster Fertigung GmbH: Artikelstamm (demo_seed) wie in den lokalen Beispieldaten und die
 *  Startwerte für Prüfregeln und Normen (demo_seed_content → pruef_init). Die übrigen Fachbereiche füllt der Server (AP 1k). */
export function demoPayload() {
  const s = migrate(seedState());
  return {
    rules: SEED_RULES.map(ruleSeed),
    norms: seedNorms(new Date().toISOString()).map(normSeed),
    groups: s.productGroups.filter((g) => g.active !== false).map((g) => ({ code: g.code, name: g.name })),
    products: (s.products ?? []).map((p) => ({ id: p.id, groupCode: p.groupCode, name: p.name, articleNo: p.articleNo, drawingNo: p.drawingNo, drawingRev: p.drawingRev })),
    variants: (s.productVariants ?? []).map((v) => ({ id: v.id, productId: v.productId, name: v.name, articleNo: v.articleNo, drawingNo: v.drawingNo, drawingRev: v.drawingRev })),
  };
}
