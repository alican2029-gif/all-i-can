// Stammdaten je Firma (Abteilungen, Lagerorte, ERP-Name) – alles einstellbar, nichts fest im Code.
// Reine Lese-Helfer; geschrieben wird über actM (Audit-Trail). Nur zur Laufzeit aufrufen, nicht beim Modul-Laden.
// Mit Supabase (Bereich „stammdaten“, AP 1c): gleiche Prüfungen, dann Store sofort ändern und im Hintergrund speichern –
// den Audit-Eintrag schreibt die Datenbank (master_data_log), siehe src/lib/cloudWrite.ts.
import { DEFAULT_DEPARTMENTS, DEFAULT_LOCATIONS, type AppState, type Department, type Dept, type Lagerort, type StorageLocation } from '../types';
import { background, stammdatenCloud } from './cloudWrite';
import { commit, getState, isCloudSession, setSlices } from './store';
import { toast } from './toast';
import { clampDays } from './firstReviewLogic';
import { todayISO, uuid } from './util';

type MD = Pick<AppState, 'departments' | 'storageLocations' | 'settings'>;
const EMPTY: MD = { settings: {} };
/** Sicher auch während der Store-Initialisierung (dann Standardwerte) */
const st = (): MD => { try { return getState() ?? EMPTY; } catch { return EMPTY; } };

/** Mit Supabase gelten nur die Stammdaten der Firma am Server – keine lokalen Startwerte als Ersatz (AP 1k) */
const cloud = () => { try { return isCloudSession(); } catch { return false; } };
export const allDepartments = (s: MD = st()): Department[] => (s.departments?.length || cloud() ? s.departments ?? [] : DEFAULT_DEPARTMENTS);
export const departments = (s: MD = st()): Department[] => allDepartments(s).filter((d) => d.active);
export const deptLabel = (code: Dept | null | undefined, s: MD = st()): string => (code ? allDepartments(s).find((d) => d.code === code)?.name ?? code : '');
/** Kurzform für Namenszusätze wie „A. Beispiel (QS)“ */
export const deptTag = (code: Dept | null | undefined) => (code === 'QS' ? 'QS' : deptLabel(code));

export const allLocations = (s: MD = st()): StorageLocation[] => (s.storageLocations?.length || cloud() ? s.storageLocations ?? [] : DEFAULT_LOCATIONS);
export const locations = (s: MD = st()): StorageLocation[] => allLocations(s).filter((l) => l.active);
/** Lagerort zum Kürzel – unbekannte Kürzel fallen auf den ersten Lagerort zurück, damit Altdaten nie abstürzen. */
export function locOf(list: StorageLocation[], code: Lagerort | null | undefined): StorageLocation {
  return list.find((l) => l.code === code) ?? list[0] ?? DEFAULT_LOCATIONS[0];
}
export const locFor = (code: Lagerort | null | undefined, s: MD = st()) => locOf(allLocations(s), code);
export const locLabel = (code: Lagerort | null | undefined, s: MD = st()) => { const l = locFor(code, s); return `${l.name} (${l.code})`; };
/** Abteilungen, die physisch mit Ware umgehen (Wareneingang + Lager-Verantwortliche) */
export const isStoreDept = (d: Dept, s: MD = st()) => d === 'WE' || allLocations(s).some((l) => l.dept === d);

export const erpName = (s: MD = st()) => s.settings?.erpName?.trim() || 'ERP';

const CODE = /^[A-Z0-9]{1,6}$/;
export const normCode = (c: string) => c.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

export const actM = {
  saveDepartment(d: Department, isNew: boolean): boolean {
    const code = normCode(d.code); const name = d.name.trim();
    if (!CODE.test(code) || !name) { toast('Kürzel (1–6 Zeichen A–Z/0–9) und Name sind Pflicht.', 'warn'); return false; }
    const list = allDepartments();
    if (isNew && list.some((x) => x.code === code)) { toast(`Kürzel ${code} gibt es schon.`, 'warn'); return false; }
    const old = list.find((x) => x.code === code);
    if (old?.system && !d.active) { toast(`${old.name} ist eine Systemabteilung des Prüf-Routings und bleibt aktiv.`, 'warn'); return false; }
    if (old?.active && !d.active && allLocations().some((l) => l.active && l.dept === code)) { toast(`${old.name} bucht noch an einem aktiven Lagerort um – dort zuerst eine andere Abteilung wählen.`, 'warn'); return false; }
    const next = isNew ? [...list, { code, name, active: true }] : list.map((x) => (x.code === code ? { ...x, name, active: d.active } : x));
    const cloud = stammdatenCloud();
    if (cloud) {
      setSlices({ departments: next });
      background(cloud.saveDepartment({ code, name, active: isNew ? true : d.active }, isNew));
      return true;
    }
    const text = isNew ? `Abteilung angelegt: ${code} · ${name}` : `Abteilung ${code} geändert: ${old?.name ?? ''} → ${name}${old && old.active !== d.active ? (d.active ? ' · reaktiviert' : ' · deaktiviert') : ''}`;
    commit((s) => ({ ...s, departments: next }), { entityType: 'system', entityId: 'departments', ref: 'Stammdaten', text });
    return true;
  },
  saveLocation(l: StorageLocation, isNew: boolean): boolean {
    const code = normCode(l.code);
    const v = { ...l, code, name: l.name.trim(), testPrefix: l.testPrefix.trim(), releasePlace: l.releasePlace.trim(), blockPlace: l.blockPlace.trim() };
    if (!CODE.test(code) || !v.name || !v.releasePlace || !v.blockPlace) { toast('Kürzel, Name, Frei- und Sperrplatz sind Pflicht.', 'warn'); return false; }
    const list = allLocations();
    if (isNew && list.some((x) => x.code === code)) { toast(`Lagerort ${code} gibt es schon.`, 'warn'); return false; }
    if (!isNew && !v.active && list.filter((x) => x.active && x.code !== code).length === 0) { toast('Mindestens ein Lagerort muss aktiv bleiben.', 'warn'); return false; }
    if (!departments().some((d) => d.code === v.dept)) { toast(`Abteilung ${v.dept} ist nicht aktiv.`, 'warn'); return false; }
    const old = list.find((x) => x.code === code);
    const next = isNew ? [...list, { ...v, active: true }] : list.map((x) => (x.code === code ? v : x));
    const cloud = stammdatenCloud();
    if (cloud) {
      setSlices({ storageLocations: next });
      background(cloud.saveLocation(isNew ? { ...v, active: true } : v, isNew));
      return true;
    }
    const diff = old ? (Object.keys(v) as (keyof StorageLocation)[]).filter((k) => old[k] !== v[k]).map((k) => `${k}: ${String(old[k])} → ${String(v[k])}`).join(', ') : '';
    commit((s) => ({ ...s, storageLocations: next }), { entityType: 'system', entityId: 'locations', ref: 'Stammdaten', text: isNew ? `Lagerort angelegt: ${code} · ${v.name}` : `Lagerort ${code} geändert: ${diff || 'keine Änderung'}` });
    return true;
  },
  /** Paket 5.3a: Abteilungs-Erstprüfung je Abteilung ein/aus, Frist 10–14 Tage (Host/Admin; Wirkung nur bei eingeschaltetem Firmenschalter) */
  setFirstReview(code: string, on: boolean, days: number) {
    const d = clampDays(days);
    const cur = allDepartments().find((x) => x.code === code);
    if (!cur) return;
    const next = allDepartments().map((x) => (x.code === code ? { ...x, firstReview: on, firstReviewDays: d } : x));
    const cloud = stammdatenCloud();
    if (cloud) { setSlices({ departments: next }); background(cloud.setFirstReview(code, on, d)); return; }
    commit((s) => ({ ...s, departments: next }), { entityType: 'system', entityId: 'departments', ref: 'Stammdaten', text: `Erstprüfung Abteilung ${code}: ${on ? `an (Frist ${d} Tage)` : 'aus'}` });
  },
  /** Paket 5.3a: Person einer weiteren Abteilung zuordnen bzw. entziehen (active=false, nie löschen) */
  setPersonDept(userId: string, dept: string, active: boolean) {
    const today = todayISO();
    const list = getState().personDepts ?? [];
    const cur = list.find((x) => x.userId === userId && x.dept === dept);
    const next = cur
      ? list.map((x) => (x === cur ? { ...x, active, validFrom: active && !cur.active ? today : x.validFrom, validTo: active ? null : today } : x))
      : active ? [...list, { id: uuid(), userId, dept, active: true, validFrom: today, validTo: null }] : list;
    const cloud = stammdatenCloud();
    if (cloud) { setSlices({ personDepts: next }); background(cloud.setPersonDept(userId, dept, active)); return; }
    const who = (getState().users ?? []).find((u) => u.id === userId);
    commit((s) => ({ ...s, personDepts: next }), { entityType: 'system', entityId: 'departments', ref: 'Stammdaten', text: `Abteilung ${dept} ${active ? 'zugeordnet' : 'entzogen'}: ${who ? `${who.firstName} ${who.lastName}` : userId}` });
  },
  setErpName(name: string) {
    const n = name.trim();
    const cloud = stammdatenCloud();
    if (cloud) {
      setSlices({ settings: { ...getState().settings, erpName: n } });
      background(cloud.setErpName(n));
      return;
    }
    commit((s) => ({ ...s, settings: { ...s.settings, erpName: n } }), { entityType: 'system', entityId: 'settings', ref: 'Einstellungen', text: `ERP-System benannt: ${n || 'ERP (Standard)'}` });
  },
};
