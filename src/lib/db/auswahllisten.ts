// Bereich „auswahllisten“ (AP 1c, Schritt 3): alle Auswahllisten der Firma und die zuletzt angewendete Branche aus Supabase.
// Tabelle picklist_items und RPCs aus supabase/migrations/*_auswahllisten.sql (+ *_stammdaten_cloud.sql), Mapper in ../picklistDb.ts.
//   Lesen:     picklist_items (alle Mitglieder, RLS), org_settings.industry; Audit-Einträge aus audit_trail_v
//              (entity 'picklist' – nur Host/Administrator/QM-Leitung sehen das Protokoll).
//   Schreiben: Host, Administrator, QM-Leitung (can_approve) –
//              Einzeländerungen direkt (insert/update, RLS), Reihenfolge über picklist_reorder,
//              ganze Listen (Sammelposten wandert), Branchen-Vorlage und KI-Vorschlag über template_apply.
//   Eine Liste, die es in der Datenbank der Firma noch nicht gibt (z. B. später ergänzte Liste), wird vor dem ersten
//   Schreiben per picklist_init mit den Startwerten aus picklistDefs angelegt – dieselben Werte, die die App bis dahin zeigt.
// Den Namen der handelnden Person und den Audit-Eintrag (master_data_log) schreibt die Datenbank.
import type { AppState, PickItem, PickListKey } from '../../types';
import { registerAuswahllistenWriter } from '../cloudWrite';
import type { ListPlan, TemplatePlan } from '../industryTemplates';
import type { PackKey, PackPayload, PackResult } from '../picklistPacks';
import type { AuditTrailRow, OrgSettingsRow } from '../masterDataDb';
import {
  aiExtrasArgs, listInitPayload, listPayload, picklistAuditEntry, picklistsFromRows, pickItemToInsert, pickItemToUpdate, templateApplyArgs,
  type PicklistDatabase, type PicklistItemRow,
} from '../picklistDb';
import { backendOf, getActiveOrg, registerAdapter, reloadArea, runQueued } from './adapter';
import { sb } from './client';
import { loadBulkAuditCloud } from './massenbearbeitung';

const AREA = 'auswahllisten' as const;
/** So viele Protokolleinträge werden für die Anzeige geladen (neueste zuerst) – Branchen-Vorlagen schreiben viele Zeilen */
const AUDIT_LIMIT = 500;
/** Listen, die template_apply nicht annimmt (feste Stufen bzw. nicht Teil der Branchen-Vorlagen) */
const NOT_VIA_TEMPLATE: PickListKey[] = ['eskalation', 'anforderungen'];

/** Listen, die es für die aktive Firma in der Datenbank gibt (Stand des letzten Ladens) */
let present = new Set<PickListKey>();

async function loadAuswahllisten(orgId: string): Promise<Partial<AppState>> {
  const c = sb();
  const [items, settings, audit] = await Promise.all([
    c.from('picklist_items').select('*').eq('org_id', orgId).order('list_key').order('sort_order'),
    c.from('org_settings').select('org_id, industry').eq('org_id', orgId).maybeSingle(),
    c.from('audit_trail_v').select('source, id, org_id, at, by_user, by_name, by_level, entity_type, entity_id, action, changes, text, hash')
      .eq('org_id', orgId).in('entity_type', ['picklist', 'picklist_pack']).order('at', { ascending: false }).limit(AUDIT_LIMIT),
  ]);
  for (const r of [items, settings, audit]) if (r.error) throw r.error;
  const rows = (items.data ?? []) as PicklistItemRow[];
  present = new Set(rows.map((r) => r.list_key));
  const s = settings.data as Pick<OrgSettingsRow, 'org_id' | 'industry'> | null;
  const entries = ((audit.data ?? []) as AuditTrailRow[]).map(picklistAuditEntry).filter((e): e is NonNullable<typeof e> => !!e).reverse();
  return {
    // Listen ohne Zeilen fehlen hier – die App zeigt dann die Startwerte (pickItems), wie im lokalen Modus
    picklists: picklistsFromRows(rows),
    industry: s?.industry ?? undefined,
    serverAudit: { [AREA]: [...(await loadBulkAuditCloud(orgId, ['auswahllisten'])), ...entries].sort((a, b) => b.ts.localeCompare(a.ts)) },
  };
}

registerAdapter({ area: AREA, slices: ['picklists', 'industry', 'serverAudit'], load: loadAuswahllisten });

// ---------- Schreiben ----------
const org = (): string => {
  const o = getActiveOrg();
  if (!o) throw new Error('Keine Firma gewählt – bitte neu anmelden.');
  return o;
};
/** Update ohne Treffer: Supabase meldet bei fehlendem Recht (RLS) keinen Fehler, sondern ändert einfach nichts */
const changed = (r: { data: unknown[] | null; error: unknown }) => {
  if (r.error) throw r.error;
  if (!r.data?.length) throw new Error('Keine Berechtigung für diese Änderung (oder Eintrag nicht gefunden).');
};
/** Liste fehlt in der Datenbank → zuerst mit den Startwerten anlegen (picklist_init überspringt vorhandene Listen) */
async function ensureList(o: string, key: PickListKey) {
  if (present.has(key)) return;
  const { error } = await sb().rpc('picklist_init', { p_org: o, p_lists: { [key]: listInitPayload(key) }, p_by_name: null });
  if (error) throw error;
  present.add(key);
}
type TemplateArgs = Omit<PicklistDatabase['public']['Functions']['template_apply']['Args'], 'p_org' | 'p_by_name'>;
async function templateApply(args: TemplateArgs) {
  const { error } = await sb().rpc('template_apply', { p_org: org(), ...args, p_by_name: null });
  if (error) throw error;
}

registerAuswahllistenWriter({
  active: () => backendOf(AREA) === 'supabase',

  insertItem: (key: PickListKey, item: PickItem, index: number) => runQueued(AREA, async () => {
    const o = org();
    await ensureList(o, key);
    const { error } = await sb().from('picklist_items').insert(pickItemToInsert(key, item, index, o));
    if (error) throw error;
  }),

  updateItem: (key: PickListKey, item: PickItem) => runQueued(AREA, async () => {
    const o = org();
    await ensureList(o, key);
    changed(await sb().from('picklist_items').update(pickItemToUpdate(item)).eq('org_id', o).eq('list_key', key).eq('item_key', item.id).select('id'));
  }),

  reorder: (key: PickListKey, itemKeys: string[]) => runQueued(AREA, async () => {
    const o = org();
    await ensureList(o, key);
    const { error } = await sb().rpc('picklist_reorder', { p_org: o, p_list: key, p_keys: itemKeys });
    if (error) throw error;
  }),

  saveList: (key: PickListKey, next: PickItem[]) => runQueued(AREA, async () => {
    if (NOT_VIA_TEMPLATE.includes(key)) throw new Error('Diese Liste lässt sich nur eintragsweise ändern.');
    // template_apply legt fehlende Einträge an, aktualisiert vorhandene und lässt den Sammelposten in einem Schritt wandern
    await templateApply({ p_industry: null, p_lists: { [key]: listPayload(next) }, p_shifts: null });
  }),

  applyTemplate: (plan: TemplatePlan, withShifts: boolean) => runQueued(AREA, async () => {
    const args = templateApplyArgs(plan);
    await templateApply({ ...args, p_shifts: withShifts ? args.p_shifts : null });
    // Schichten und der Protokolleintrag „Branchen-Vorlage“ gehören zum Bereich „stammdaten“
    await reloadArea('stammdaten');
  }),

  applyPack: (pack: PackKey, lists: PackPayload, moduleOn: (list: PickListKey) => boolean) => runQueued(AREA, async () => {
    const o = org();
    // Listen, die in der Datenbank noch fehlen, zuerst mit Startwerten anlegen – sonst entstünde nur das Paket ohne die übrigen Startwerte
    for (const k of Object.keys(lists) as PickListKey[]) if (moduleOn(k)) await ensureList(o, k);
    const { data, error } = await sb().rpc('picklist_pack_apply', { p_org: o, p_pack: pack, p_lists: lists });
    if (error) throw error;
    return data as PackResult;
  }),

  applyExtras: (plans: ListPlan[]) => runQueued(AREA, async () => {
    await templateApply(aiExtrasArgs(plans));
  }),
});
