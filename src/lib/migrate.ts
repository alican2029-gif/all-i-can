import type { AppState, DecisionMatrix, D7Checks, IsNotKey, IsNotRow, Report8D } from '../types';
import { D7_ITEMS } from '../types';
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

export const emptyIsNot = (): Record<IsNotKey, IsNotRow> => ({
  was: { is: '', not: '', diff: '', change: '' }, wo: { is: '', not: '', diff: '', change: '' },
  wann: { is: '', not: '', diff: '', change: '' }, wieviel: { is: '', not: '', diff: '', change: '' },
});

export const emptyDecision = (): DecisionMatrix => ({
  goal: '', variants: ['Variante 1', 'Variante 2', 'Variante 3'],
  must: [{ text: '', ok: [null, null, null] }, { text: '', ok: [null, null, null] }, { text: '', ok: [null, null, null] }],
  soll: [1, 2, 3, 4].map(() => ({ text: '', weight: 5, scores: [0, 0, 0] as [number, number, number] })),
});

export const emptyD7 = (): D7Checks => Object.fromEntries(D7_ITEMS.map((i) => [i.key, { state: 'offen', note: '', owner: '' }])) as D7Checks;

export const reportExtras = (): Omit<Report8D, keyof Report8DCore> => ({
  title: '', supplier: '', sponsor: '', startDate: '', effort: [], isNot: emptyIsNot(), d2Gap: '', d3Effect: '', d3Risk: '',
  d4Tun: '', d4Sua: '', d4Sun: '', decision: emptyDecision(), d6Lifted: false, d7Checks: emptyD7(),
  reviewPartner: '', d8Understood: false, d8Effective: false, d8Comment: '',
});
type Report8DCore = Pick<Report8D, 'id' | 'nr' | 'defectId' | 'analysisId' | 'createdAt' | 'status' | 'd1Leader' | 'd1Team' | 'd1Partner' | 'd2Problem' | 'd3Containment' | 'd3Customer' | 'd4RootCause' | 'd6Method' | 'd6Result' | 'd6Date' | 'd7Text' | 'd8Text' | 'd8Date' | 'approvedBy' | 'approvedAt'>;

/** Füllt fehlende Felder älterer Speicherstände auf. */
/** AP D3a/D3b: Webhook-Adressen (KI, Prozess-Ereignisse) liegen nur noch auf dem Server. Alte Speicherstände verlieren sie; die Wahl „n8n“ bleibt. */
function withoutWebhooks(s: AppState): AppState {
  const { webhookUrl, processWebhookUrl, ...settings } = (s.settings ?? {}) as AppState['settings'] & { webhookUrl?: string; processWebhookUrl?: string };
  if (webhookUrl === undefined && processWebhookUrl === undefined) return s;
  return { ...s, settings: { ...settings, aiProvider: settings.aiProvider ?? (webhookUrl?.trim() ? 'n8n' : undefined) } };
}

export function migrate(s: AppState): AppState {
  s = withoutWebhooks(s);
  const ex = reportExtras();
  return withSuppliers(withAuditProcesses(withCategories(withArticles(withRisks(withMap(withSkills(withAssets(withDok(withAuth(withProjects(withAudit(withSfm(withPareto(withPruef(withFmea({
    ...s,
    // Altbestand reparieren: Pflicht-Textfelder dürfen nie fehlen (sonst stürzt die Detailansicht ab)
    // AP 5.1a: Altbestand – nur Reklamation ohne Lieferant wird automatisch zu „Kunde“, alles andere bleibt „nicht eingestuft“
    defects: s.defects.map((d) => { const dir = backfillDirection(d); return { ...d, description: d.description ?? '', article: d.article ?? '', batch: d.batch ?? '', photos: d.photos ?? [], ...(dir ? { direction: dir, directionSource: 'altbestand' as const } : {}) }; }),
    reports: s.reports.map((r) => ({ ...ex, ...r, startDate: (r as Partial<Report8D>).startDate ?? (r.createdAt || '').slice(0, 10), isNot: { ...ex.isNot, ...(r as Partial<Report8D>).isNot }, d7Checks: { ...ex.d7Checks, ...(r as Partial<Report8D>).d7Checks }, decision: (r as Partial<Report8D>).decision ?? ex.decision, effort: (r as Partial<Report8D>).effort ?? [] })),
  }))))))))))))))));
}

export { uid };
