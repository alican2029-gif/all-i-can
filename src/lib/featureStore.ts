// Module & Funktionen schalten (7a): mit Datenbank über feature_flag_set (Server prüft Rechte, Abhängigkeiten, Audit),
// im lokalen Prototyp-Modus nur in diesem Browser (Store + Audit-Trail dieses Browsers).
import { FEATURE_CATALOG, featureOn, setFeatureError } from './featureLogic';
import { cloudEnabled } from './db/env';
import { AREA_LABEL, type Area } from './perm';
import { commit, getState } from './store';
import { setFeatureCloud } from './db/konto';

export const KI_LABEL: Record<string, string> = { ai_live_content: 'KI darf Live-Inhalte auswerten', ai_asset_chat: 'Anlagen-KI am Tablet' };
export const featureLabel = (k: string) => KI_LABEL[k] ?? AREA_LABEL[k as Area] ?? k;

let chain: Promise<unknown> = Promise.resolve();
let inFlight = 0;
const subs = new Set<() => void>();
const notify = () => subs.forEach((f) => f());
/** Läuft gerade eine Umschaltung? (Die Schalter in der Oberfläche warten dann gemeinsam) */
export const featureBusy = { get: () => inFlight > 0, subscribe: (f: () => void) => { subs.add(f); return () => void subs.delete(f); } };

/**
 * Schaltet ein Modul um; wirft Error mit verständlicher Meldung bei Ablehnung (Abhängigkeit, Nie-aus, fehlendes Recht).
 * Umschaltungen laufen nacheinander: Ein zweiter Klick wird erst gegen den Stand NACH der ersten Änderung geprüft (kein veralteter Zustand).
 */
export function setFeature(key: string, value: boolean): Promise<void> {
  inFlight++; notify();
  const run = chain.then(() => applyFeature(key, value));
  chain = run.catch(() => undefined);
  return run.finally(() => { inFlight--; notify(); });
}

async function applyFeature(key: string, value: boolean): Promise<void> {
  if (!FEATURE_CATALOG.some((f) => f.key === key)) throw new Error('Unbekannter Schalter');
  const err = setFeatureError(getState().features, key, value, featureLabel);
  if (err) throw new Error(err);   // gleiche Regeln wie in der Datenbank – die Datenbank prüft trotzdem verbindlich
  if (cloudEnabled) { await setFeatureCloud(key, value); return; }
  const old = featureOn(getState().features, key);
  if (old === value) return;
  commit((s) => ({ ...s, features: { ...(s.features ?? {}), [key]: value } }),
    { entityType: 'system', entityId: '*', ref: 'Module', text: `Modul „${featureLabel(key)}“ ${value ? 'eingeschaltet' : 'ausgeschaltet'} (nur in diesem Browser)` });
}
