// Eine Quelle für alle Maßnahmen (AP 1d, Schritt 5). Lokal liegen alle Maßnahmen im Bestand `measures`.
// Läuft der Bereich „risiken“ über Supabase, kommen die Maßnahmen zu Risiken (risk_measures) und die Beschlüsse der
// Managementbewertung (review_decisions) vom Server in den eigenen Bestand `cloudMeasures`; lokale Altbestände mit
// refType 'risiko' / 'review' werden dann ausgeblendet. Ab 1e zieht auch `measures` um, dann entfällt diese Weiche.
// Cockpit, „Meine Aufgaben“, Dashboard, Risiken und Managementbewertung lesen nur noch über allMeasures().
import type { AppState, Measure } from '../types';

type Src = Pick<AppState, 'measures' | 'cloudMeasures'>;
const SERVER_REFS = new Set<Measure['refType']>(['risiko', 'review']);

let lastLocal: Measure[] | null = null;
let lastCloud: Measure[] | undefined;
let lastAll: Measure[] = [];

/** Alle Maßnahmen – gleiche Eingaben liefern dasselbe Array (sicher als useStore-Selektor) */
export function allMeasures(s: Src): Measure[] {
  if (!s.cloudMeasures) return s.measures;
  if (s.measures !== lastLocal || s.cloudMeasures !== lastCloud) {
    lastLocal = s.measures; lastCloud = s.cloudMeasures;
    lastAll = [...s.measures.filter((m) => !SERVER_REFS.has(m.refType)), ...s.cloudMeasures];
  }
  return lastAll;
}

/** Maßnahme liegt auf dem Server (Risiko-Maßnahme bzw. Beschluss der Managementbewertung im Supabase-Modus) */
export const cloudMeasureOf = (s: Pick<AppState, 'cloudMeasures'>, id: string): Measure | undefined => s.cloudMeasures?.find((m) => m.id === id);
