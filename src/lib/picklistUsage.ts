// Wie oft wird ein Eintrag einer Auswahlliste in Datensätzen verwendet? (Seite „Auswahllisten“ und Branchen-Vorlagen)
// Zuordnung wie in den Auswertungen: feste id, heutiger oder früherer Name.
import type { AppState, PickListKey } from '../types';
import { defectLocKey, defectTypeKey, findItem } from './picklists';

export function usage(s: AppState, key: PickListKey): Map<string, number> {
  const m = new Map<string, number>();
  const hit = (text?: string | null, id?: string | null) => { const it = findItem(key, text, id, s); if (it) m.set(it.id, (m.get(it.id) ?? 0) + 1); };
  switch (key) {
    case 'fehlerarten': s.defects.forEach((d) => { const k = defectTypeKey(d, s); if (k) m.set(k, (m.get(k) ?? 0) + 1); }); s.faultCatalog.forEach((f) => hit(f.errorType)); break;
    case 'fehlerorte': s.defects.forEach((d) => { const k = defectLocKey(d, s); if (k) m.set(k, (m.get(k) ?? 0) + 1); }); (s.mapProcesses ?? []).forEach((p) => p.locations.forEach((x) => hit(x))); break;
    case 'abschluss': s.defects.forEach((d) => d.closure?.kind === 'sofort' && hit(d.closure.action)); break;
    case 'ursachen': s.paretoSheets.forEach((sh) => Object.values(sh.items).forEach((i) => hit(i.cause))); break;
    case 'sfmBereiche': s.sfmPoints.forEach((p) => hit(p.area)); break;
    case 'teams': s.sfmMeetings.forEach((x) => x.teams.forEach((t) => hit(t))); (s.workplaces ?? []).forEach((w) => hit(w.team)); (s.employees ?? []).forEach((e) => hit(e.team)); (s.mapProcesses ?? []).forEach((p) => p.teams.forEach((x) => hit(x))); break;
    case 'pruefling': s.protocols.forEach((p) => hit(p.pruefling)); break;
    case 'einheiten': (s.dokumente ?? []).forEach((d) => d.revisions.forEach((r) => r.card?.merkmale.forEach((x) => hit(x.einheit)))); break;
    case 'anforderungen': s.projects.forEach((p) => p.reqs.forEach((r) => hit(r.cat))); break;
    case 'eskalation': break;
    // Kategorien: Datensätze speichern die feste id (auch geschlossene Risiken und deaktivierte Qualifikationen zählen)
    case 'risikoKategorien': (s.risks ?? []).forEach((r) => hit(null, r.category)); break;
    case 'qualiKategorien': (s.skills ?? []).forEach((k) => hit(null, k.category)); break;
  }
  return m;
}
