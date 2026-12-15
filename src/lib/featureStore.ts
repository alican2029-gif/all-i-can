// Module & Funktionen schalten (7a): mit Datenbank über feature_flag_set (Server prüft Rechte, Abhängigkeiten, Audit),
// im lokalen Prototyp-Modus nur in diesem Browser (Store + Audit-Trail dieses Browsers).
import { FEATURE_CATALOG, featureOn, setFeatureError } from './featureLogic';
import { cloudEnabled } from './db/env';
import { AREA_LABEL, type Area } from './perm';
import { commit, getState } from './store';
import { setFeatureCloud } from './db/konto';

export const KI_LABEL: Record<string, string> = { ai_live_content: 'KI darf Live-Inhalte auswerten', ai_asset_chat: 'Anlagen-KI am Tablet' };
export const featureLabel = (k: string) => KI_LABEL[k] ?? AREA_LABEL[k as Area] ?? k;

/** Schaltet ein Modul um; wirft Error mit verständlicher Meldung bei Ablehnung (Abhängigkeit, Nie-aus, fehlendes Recht) */
export async function setFeature(key: string, value: boolean): Promise<void> {
  if (!FEATURE_CATALOG.some((f) => f.key === key)) throw new Error('Unbekannter Schalter');
  const err = setFeatureError(getState().features, key, value, featureLabel);
  if (err) throw new Error(err);   // gleiche Regeln wie in der Datenbank – die Datenbank prüft trotzdem verbindlich
  if (cloudEnabled) { await setFeatureCloud(key, value); return; }
  const old = featureOn(getState().features, key);
  if (old === value) return;
  commit((s) => ({ ...s, features: { ...(s.features ?? {}), [key]: value } }),
    { entityType: 'system', entityId: '*', ref: 'Module', text: `Modul „${featureLabel(key)}“ ${value ? 'eingeschaltet' : 'ausgeschaltet'} (nur in diesem Browser)` });
}
