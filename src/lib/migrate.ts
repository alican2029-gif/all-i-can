import type { AppState } from '../types';
import { emptyIsNot, emptyDecision, emptyD7, reportExtras, normalizeReport } from './reportNormalize';
import { uid } from './util';
import { backfillDirection } from './directionLogic';
import { withFmea } from './fmeaSeed';
import { withPruef } from './pruefSeed';
import { withPareto } from './paretoSeed';
import { withSfm } from './sfmSeed';
import { withAudit } from './auditSeed';
import { withProjects } from './projectSeed';
import { withDok } from './dokSeed';
import { withAssets } from './assetSeed';
import { withSkills } from './skillSeed';
import { withMap } from './mapSeed';
import { withRisks } from './riskSeed';
import { withArticles } from './articleSeed';
import { withSuppliers } from './supplierSeed';
import { catId } from './picklistDefs';
import { areasForLegacyProcess } from './auditCatalog';
import type { MapProcess } from '../types';

/** Aufgeteilte Werkzeuge: Wer auf den alten gemeinsamen Bereich beschränkt war, behält auch den abgetrennten Teil. */
const SPLIT_AREAS: [from: string, to: string][] = [
  ['risiken', 'managementbewertung'], ['anlagen', 'pruefmittel'], ['audit', 'termine'], ['mass', 'normen'], ['pareto', 'fehlerbilder'], ['pruef', 'pruefregeln'], ['pareto', 'artikel'], ['artikel', 'lieferanten'],
];
const splitAreas = <T extends string[] | null | undefined>(a: T): T => {
  if (!Array.isArray(a)) return a;
  const add = SPLIT_AREAS.filter(([f, t]) => a.includes(f) && !a.includes(t)).map(([, t]) => t);
  return (add.length ? [...a, ...add] : a) as T;
};
const withAuth = (s: AppState): AppState => ({ ...s, allowedAreas: splitAreas(s.allowedAreas), users: Array.isArray(s.users) ? s.users.map((u) => ({ ...u, areas: splitAreas(u.areas) })) : [], company: s.company ?? { name: '', site: '', address: '', claim: 'Alles im Blick. Alles geprüft. Alles verbessert.' }, security: s.security ?? { minPw: 8, sessionMin: 60, maxFailed: 5, lockMin: 15, requireMixed: true } });

/** Paket 3a: Risiko- und Qualifikations-Kategorien sind Auswahllisten – alte Kurzschlüssel („maschine“) → feste id („risikoKategorien:maschine“) */
const withCategories = (s: AppState): AppState => ({
  ...s,
  ...(Array.isArray(s.risks) ? { risks: s.risks.map((r) => (r.category?.includes(':') ? r : { ...r, category: catId('risikoKategorien', r.category) })) } : {}),
  ...(Array.isArray(s.skills) ? { skills: s.skills.map((k) => (k.category?.includes(':') ? k : { ...k, category: catId('qualiKategorien', k.category) })) } : {}),
});

/** Paket 3c: Prozessaudits zeigen auf die Prozesslandkarte. Einmalig: Audit → Prozess über das alte Feld
 *  „Prozess im Auditprogramm“, sonst gleicher Name, sonst Fehlerort/Team des Prozesses; was nicht passt, bleibt mit
 *  processId = null (grau „nicht mehr in der Landkarte“). Altes auditProcess → Fragen-Bereiche im Systemaudit. Wiederholbar. */
type LegacyProc = MapProcess & { auditProcess?: string };
const lc = (x?: string) => (x ?? '').trim().toLowerCase();
const withAuditProcesses = (s: AppState): AppState => {
  const procs = (s.mapProcesses ?? []) as LegacyProc[];
  const find = (name: string) => {
    const n = lc(name);
    if (!n) return null;
    const by = (f: (p: LegacyProc) => boolean) => procs.find((p) => p.active && f(p)) ?? procs.find(f);
    return (by((p) => lc(p.auditProcess) === n) ?? by((p) => lc(p.name) === n) ?? by((p) => [...p.locations, ...p.teams].some((x) => lc(x) === n)))?.id ?? null;
  };
  const needAudits = Array.isArray(s.audits) && s.audits.some((a) => a.kind === 'prozess' && a.processId === undefined);
  const needProcs = procs.some((p) => !Array.isArray(p.auditAreas) || 'auditProcess' in p);
  if (!needAudits && !needProcs) return s;
  return {
    ...s,
    ...(needAudits ? { audits: s.audits.map((a) => (a.kind === 'prozess' && a.processId === undefined ? { ...a, processId: find(a.process ?? a.scope) } : a)) } : {}),
    ...(needProcs ? { mapProcesses: procs.map(({ auditProcess, ...p }) => ({ ...p, auditAreas: Array.isArray(p.auditAreas) ? p.auditAreas : areasForLegacyProcess(auditProcess ?? '') })) } : {}),
  };
};


/** Füllt fehlende Felder älterer Speicherstände auf. */
/** AP D3a/D3b: Webhook-Adressen (KI, Prozess-Ereignisse) liegen nur noch auf dem Server. Alte Speicherstände verlieren sie; die Wahl „n8n“ bleibt. */
function withoutWebhooks(s: AppState): AppState {
  const { webhookUrl, processWebhookUrl, ...settings } = (s.settings ?? {}) as AppState['settings'] & { webhookUrl?: string; processWebhookUrl?: string };
  if (webhookUrl === undefined && processWebhookUrl === undefined) return s;
  return { ...s, settings: { ...settings, aiProvider: settings.aiProvider ?? (webhookUrl?.trim() ? 'n8n' : undefined) } };
}

export function migrate(s: AppState): AppState {
  s = withoutWebhooks(s);
  return withSuppliers(withAuditProcesses(withCategories(withArticles(withRisks(withMap(withSkills(withAssets(withDok(withAuth(withProjects(withAudit(withSfm(withPareto(withPruef(withFmea({
    ...s,
    // Altbestand reparieren: Pflicht-Textfelder dürfen nie fehlen (sonst stürzt die Detailansicht ab)
    // AP 5.1a: Altbestand – nur Reklamation ohne Lieferant wird automatisch zu „Kunde“, alles andere bleibt „nicht eingestuft“
    defects: s.defects.map((d) => { const dir = backfillDirection(d); return { ...d, description: d.description ?? '', article: d.article ?? '', batch: d.batch ?? '', photos: d.photos ?? [], ...(dir ? { direction: dir, directionSource: 'altbestand' as const } : {}) }; }),
    reports: s.reports.map((r) => normalizeReport(r)),
  }))))))))))))))));
}

export { uid };

export { emptyIsNot, emptyDecision, emptyD7, reportExtras, normalizeReport };
