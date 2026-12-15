// Auswahllisten je Firma: Lesen, Zuordnen und Pflegen.
// Grundsatz: Datensätze behalten den damals gewählten Text (Snapshot) und – wo vorhanden – die stabile id.
// Auswertungen gruppieren über die id; alte Datensätze ohne id werden über den Namen bzw. frühere Namen zugeordnet.
// Pflegen dürfen Host, Administrator und QM-Leitung (Rolle „leitung“). Nichts wird gelöscht, nur deaktiviert.
// Mit Supabase (Bereich „auswahllisten“, AP 1c): gleiche Prüfungen, dann Store sofort ändern und im Hintergrund speichern –
// den Audit-Eintrag schreibt die Datenbank (master_data_log), siehe src/lib/cloudWrite.ts und src/lib/db/auswahllisten.ts.
import type { AppState, Defect, PickItem, PickListKey } from '../types';
import { PICKLIST_DEFS, defOf, defaultItems, type CatListKey } from './picklistDefs';
import { auswahllistenCloud, background, type AuswahllistenWriter } from './cloudWrite';
import { commit, getState, setSlices } from './store';
import { toast } from './toast';
import { LIST_MODULE, PACKS, applyPackLocal, packAuditText, packOf, packPayload, type PackKey, type PackResult } from './picklistPacks';
import { featureOn } from './featureLogic';
import { uid } from './util';

type PS = Pick<AppState, 'picklists'>;
const EMPTY: PS = {};
/** Sicher auch während der Store-Initialisierung (dann Startwerte) */
const st = (): PS => { try { return getState() ?? EMPTY; } catch { return EMPTY; } };

// Startwerte einmal erzeugen – stabile Referenzen, damit useStore-Selektoren nicht bei jedem Aufruf neu rendern
const DEFAULTS = new Map<PickListKey, PickItem[]>();
const defaults = (key: PickListKey) => { let d = DEFAULTS.get(key); if (!d) { d = defaultItems(key); DEFAULTS.set(key, d); } return d; };

const norm = (t: string | null | undefined) => (t ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/** Alle Einträge (auch deaktivierte) in der gepflegten Reihenfolge */
export const pickItems = (key: PickListKey, s: PS = st()): PickItem[] => (s.picklists?.[key]?.length ? s.picklists[key]! : defaults(key));
export const activeItems = (key: PickListKey, s: PS = st()) => pickItems(key, s).filter((i) => i.active);
/** Aktive Namen für Auswahlfelder */
export const pickLabels = (key: PickListKey, s: PS = st()) => activeItems(key, s).map((i) => i.label);
/** Aktive Namen plus der aktuell gespeicherte Wert, falls er inzwischen umbenannt oder deaktiviert wurde */
export const pickOptions = (key: PickListKey, current?: string | null, s: PS = st()) => {
  const l = pickLabels(key, s);
  return current && !l.some((x) => norm(x) === norm(current)) ? [...l, current] : l;
};

/** Eintrag zu id bzw. Text (aktueller oder früherer Name) */
export function findItem(key: PickListKey, text?: string | null, id?: string | null, s: PS = st()): PickItem | undefined {
  const list = pickItems(key, s);
  if (id) { const byId = list.find((i) => i.id === id); if (byId) return byId; }
  const t = norm(text);
  if (!t) return undefined;
  return list.find((i) => norm(i.label) === t) ?? list.find((i) => (i.formerLabels ?? []).some((f) => norm(f) === t));
}
/** Gruppierschlüssel für Auswertungen: stabile id, sonst der Text selbst (unbekannte Werte bleiben getrennt sichtbar) */
export const pickKey = (key: PickListKey, text?: string | null, id?: string | null, s: PS = st()) =>
  findItem(key, text, id, s)?.id ?? (norm(text) ? `text:${norm(text)}` : '');
/** Heutiger Name eines Eintrags (für Auswertungen) – unbekannte Werte unverändert */
export const pickLabel = (key: PickListKey, text?: string | null, id?: string | null, s: PS = st()) => findItem(key, text, id, s)?.label ?? (text ?? '');
/** Name zu einem Gruppierschlüssel aus pickKey */
export const labelOfKey = (key: PickListKey, k: string, s: PS = st()) => (k.startsWith('text:') ? k.slice(5) : pickItems(key, s).find((i) => i.id === k)?.label ?? k);
/** id für den Snapshot beim Speichern */
export const pickIdFor = (key: PickListKey, text?: string | null, s: PS = st()) => findItem(key, text, null, s)?.id;
export const hasFlag = (key: PickListKey, flag: string, text?: string | null, id?: string | null, s: PS = st()) => !!findItem(key, text, id, s)?.flags?.includes(flag);
/** Heutiger Name zu einem Vorschlag der Textregeln – nur wenn der Eintrag aktiv ist */
export const activeLabelFor = (key: PickListKey, text: string, s: PS = st()) => { const i = findItem(key, text, null, s); return i?.active ? i.label : ''; };

// ---------- Fehlermeldungen: Fehlerart und Fehlerort ----------
export const defectTypeKey = (d: Pick<Defect, 'errorType' | 'errorTypeId'>, s: PS = st()) => pickKey('fehlerarten', d.errorType, d.errorTypeId, s);
export const defectTypeLabel = (d: Pick<Defect, 'errorType' | 'errorTypeId'>, s: PS = st()) => pickLabel('fehlerarten', d.errorType, d.errorTypeId, s);
export const defectLocKey = (d: Pick<Defect, 'location' | 'locationId'>, s: PS = st()) => pickKey('fehlerorte', d.location, d.locationId, s);
export const defectLocLabel = (d: Pick<Defect, 'location' | 'locationId'>, s: PS = st()) => pickLabel('fehlerorte', d.location, d.locationId, s);
export const isRestType = (d: Pick<Defect, 'errorType' | 'errorTypeId'>, s: PS = st()) => !d.errorType || hasFlag('fehlerarten', 'rest', d.errorType, d.errorTypeId, s);
export const isCustomerLoc = (d: Pick<Defect, 'location' | 'locationId'>, s: PS = st()) => hasFlag('fehlerorte', 'customer', d.location, d.locationId, s);
export const isLateLoc = (d: Pick<Defect, 'location' | 'locationId'>, s: PS = st()) => hasFlag('fehlerorte', 'late', d.location, d.locationId, s);
/** Snapshot-ids passend zum Text setzen (beim Anlegen und Ändern einer Fehlermeldung) */
export function withDefectIds<T extends Partial<Defect>>(d: T, s: PS = st()): T {
  const out = { ...d };
  if ('errorType' in d) out.errorTypeId = pickIdFor('fehlerarten', d.errorType, s);
  if ('location' in d) out.locationId = pickIdFor('fehlerorte', d.location, s);
  return out;
}
/** Heutiger Name des Sammelpostens („Sonstiges“) */
export const restTypeLabel = (s: PS = st()) => pickItems('fehlerarten', s).find((i) => i.flags?.includes('rest'))?.label ?? 'Sonstiges';
export const escalationLabel = (level: number, s: PS = st()) => (level > 0 ? pickItems('eskalation', s)[level - 1]?.label ?? `Stufe ${level}` : '');

// ---------- Kategorien (Risiken, Qualifikationen): Datensätze speichern nur die feste id ----------
/** Heutiger Name einer Kategorie – unbekannte ids unverändert (nie leer) */
export const catLabel = (key: CatListKey, id: string | null | undefined, s: PS = st()) => (id ? pickItems(key, s).find((i) => i.id === id)?.label ?? id : '–');
/** Auswahl im Formular: aktive Kategorien plus die gespeicherte, falls sie inzwischen deaktiviert ist */
export const catOptions = (key: CatListKey, current?: string | null, s: PS = st()) =>
  pickItems(key, s).filter((i) => i.active || i.id === current).map((i) => ({ value: i.id, label: i.active ? i.label : `${i.label} (deaktiviert)` }));
/** Filter: aktive Kategorien plus deaktivierte, die noch verwendet werden */
export const catFilter = (key: CatListKey, used: string[], s: PS = st()) => pickItems(key, s).filter((i) => i.active || used.includes(i.id));

// ---------- Pflegen ----------
export const canEditPicklists = () => getState().role === 'leitung';

/** Speichern: lokal mit Audit-Eintrag; mit Supabase Store sofort ändern und `cloud` im Hintergrund ausführen */
function save(key: PickListKey, next: PickItem[], text: string, cloud: (w: AuswahllistenWriter) => Promise<void>) {
  const w = auswahllistenCloud();
  if (w) { setSlices({ picklists: { ...(getState().picklists ?? {}), [key]: next } }); background(cloud(w)); return; }
  commit((s) => ({ ...s, picklists: { ...(s.picklists ?? {}), [key]: next } }), { entityType: 'system', entityId: `picklist:${key}`, ref: `Auswahlliste ${defOf(key).title}`, text });
}
function guard(): boolean {
  if (canEditPicklists()) return true;
  toast('Auswahllisten pflegen dürfen Host, Administrator und QM-Leitung.', 'warn');
  return false;
}
/** Name frei? (aktuelle und frühere Namen aller anderen Einträge) */
function clash(list: PickItem[], label: string, exceptId?: string): PickItem | undefined {
  const t = norm(label);
  return list.find((i) => i.id !== exceptId && (norm(i.label) === t || (i.formerLabels ?? []).some((f) => norm(f) === t)));
}

export const actPL = {
  add(key: PickListKey, label: string, flags: string[] = []): boolean {
    if (!guard()) return false;
    const def = defOf(key); const name = label.trim().replace(/\s+/g, ' ');
    if (def.fixed) { toast(`${def.title} haben eine feste Anzahl – nur umbenennen möglich.`, 'warn'); return false; }
    if (name.length < 2 || name.length > 80) { toast('Name: 2 bis 80 Zeichen.', 'warn'); return false; }
    const list = pickItems(key);
    const c = clash(list, name);
    if (c) { toast(norm(c.label) === norm(name) ? `„${c.label}“ gibt es schon${c.active ? '' : ' (deaktiviert – dort wieder aktivieren)'}.` : `„${name}“ ist ein früherer Name von „${c.label}“ – bitte diesen Eintrag verwenden.`, 'warn'); return false; }
    const single = (def.singleFlags ?? []).filter((f) => flags.includes(f));
    const item: PickItem = { id: `${key}:${uid()}`, label: name, active: true, ...(flags.length ? { flags } : {}) };
    const next = [...list.map((i) => (single.length ? { ...i, flags: (i.flags ?? []).filter((f) => !single.includes(f)) } : i)), item];
    // Wandert ein Merkmal, das nur ein Eintrag haben darf (Sammelposten), wird die ganze Liste in einem Schritt gespeichert
    const moves = single.length > 0 && list.some((i) => (i.flags ?? []).some((f) => single.includes(f)));
    save(key, next, `Eintrag angelegt: „${name}“${flags.length ? ` (${flags.map((f) => def.flags?.find((x) => x.key === f)?.label ?? f).join(', ')})` : ''}`,
      (w) => (moves ? w.saveList(key, next) : w.insertItem(key, item, next.length - 1)));
    return true;
  },
  rename(key: PickListKey, id: string, label: string): boolean {
    if (!guard()) return false;
    const name = label.trim().replace(/\s+/g, ' ');
    const list = pickItems(key); const it = list.find((i) => i.id === id);
    if (!it) return false;
    if (name === it.label) return true;
    if (name.length < 2 || name.length > 80) { toast('Name: 2 bis 80 Zeichen.', 'warn'); return false; }
    const c = clash(list, name, id);
    if (c) { toast(`„${name}“ ist schon vergeben (${c.label}).`, 'warn'); return false; }
    const former = Array.from(new Set([...(it.formerLabels ?? []), it.label])).filter((f) => norm(f) !== norm(name));
    const upd: PickItem = { ...it, label: name, formerLabels: former };
    save(key, list.map((i) => (i.id === id ? upd : i)),
      `Umbenannt: „${it.label}“ → „${name}“ (bestehende Datensätze behalten ihren Text und werden weiter diesem Eintrag zugeordnet)`, (w) => w.updateItem(key, upd));
    return true;
  },
  setActive(key: PickListKey, id: string, active: boolean): boolean {
    if (!guard()) return false;
    const def = defOf(key); const list = pickItems(key); const it = list.find((i) => i.id === id);
    if (!it || it.active === active) return !!it;
    if (def.fixed) { toast(`${def.title} haben eine feste Anzahl und bleiben aktiv.`, 'warn'); return false; }
    if (!active) {
      if (list.filter((i) => i.active && i.id !== id).length === 0) { toast('Mindestens ein Eintrag muss aktiv bleiben.', 'warn'); return false; }
      const f = (def.singleFlags ?? []).find((x) => it.flags?.includes(x));
      if (f) { toast(`„${it.label}“ ist der ${def.flags?.find((x) => x.key === f)?.label ?? f} – zuerst einem anderen Eintrag zuweisen.`, 'warn'); return false; }
    }
    const upd: PickItem = { ...it, active };
    save(key, list.map((i) => (i.id === id ? upd : i)), `${active ? 'Reaktiviert' : 'Deaktiviert'}: „${it.label}“${active ? '' : ' (bleibt in bestehenden Datensätzen und Auswertungen erhalten)'}`, (w) => w.updateItem(key, upd));
    return true;
  },
  move(key: PickListKey, id: string, dir: -1 | 1): boolean {
    if (!guard()) return false;
    const list = [...pickItems(key)]; const i = list.findIndex((x) => x.id === id); const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return false;
    [list[i], list[j]] = [list[j], list[i]];
    save(key, list, `Reihenfolge: „${list[j].label}“ ${dir < 0 ? 'nach oben' : 'nach unten'}`, (w) => w.reorder(key, list.map((x) => x.id)));
    return true;
  },
  setFlag(key: PickListKey, id: string, flag: string, on: boolean): boolean {
    if (!guard()) return false;
    const def = defOf(key); const list = pickItems(key); const it = list.find((i) => i.id === id);
    const fd = def.flags?.find((f) => f.key === flag);
    if (!it || !fd) return false;
    if (!!it.flags?.includes(flag) === on) return true;
    const single = def.singleFlags?.includes(flag);
    if (single && !on) { toast(`Genau ein Eintrag ist der ${fd.label} – dafür einen anderen Eintrag markieren.`, 'warn'); return false; }
    if (single && !it.active) { toast('Nur ein aktiver Eintrag kann das sein.', 'warn'); return false; }
    const next = list.map((i) => {
      if (i.id === id) return { ...i, flags: on ? [...(i.flags ?? []), flag] : (i.flags ?? []).filter((f) => f !== flag) };
      return single ? { ...i, flags: (i.flags ?? []).filter((f) => f !== flag) } : i;
    });
    const upd = next.find((i) => i.id === id)!;
    // Merkmal, das nur ein Eintrag haben darf: alter und neuer Träger in einem Schritt
    save(key, next, `„${it.label}“: ${fd.label} ${on ? 'gesetzt' : 'entfernt'}`, (w) => (single ? w.saveList(key, next) : w.updateItem(key, upd)));
    return true;
  },
};

export { PICKLIST_DEFS };

// ---------- Vorlagenpakete (Phase E, E1-3) ----------
/** Nur Host und Administrator (nie Tablet, nie QM-Leitung allein) */
export const canApplyPacks = () => { const l = getState().userLevel; return l === 'host' || l === 'admin'; };

export const actPack = {
  /** Legt fehlende Einträge des Pakets an (ändert, deaktiviert, löscht nie). `excluded` = abgewählte „liste|id“. null bei fehlendem Recht oder Fehler. */
  async apply(pack: PackKey, excluded: ReadonlySet<string> = new Set()): Promise<PackResult | null> {
    if (!canApplyPacks()) { toast('Vorlagenpakete übernehmen dürfen nur Host und Administrator.', 'warn'); return null; }
    if (!PACKS.some((p) => p.key === pack)) return null;
    const s = getState();
    const w = auswahllistenCloud();
    if (w) {
      try {
        const lists = packPayload(pack, excluded);
        return await w.applyPack(pack, lists, (k) => featureOn(s.features, LIST_MODULE[k]));
      } catch (e) {
        toast(e instanceof Error ? e.message : 'Vorlagenpaket nicht übernommen.', 'warn');
        return null;
      }
    }
    const { picklists, result } = applyPackLocal(s, pack, s.features, excluded);
    commit((x) => ({ ...x, picklists }), { entityType: 'system', entityId: `picklist_pack:${pack}`, ref: `Auswahllisten-Paket ${packOf(pack).label}`, text: packAuditText(packOf(pack).label, result.created, result.skipped_existing, result.skipped_module) });
    return result;
  },
};
