// Stufen der Pflichtfelder für die Formulare (E2-5): lädt einmal je Firma (nur Supabase), sonst Standard.
// Gilt im Browser nur, wenn das Formular aktiviert ist; sonst bleiben die Standardpflichten (= bisheriges Verhalten).
import { useEffect, useState } from 'react';
import { cloudEnabled } from './db/env';
import { loadRequiredCloud } from './db/pflichtfelder';
import { levelsOf, type RequiredFormRow, type RequiredLevel } from './requiredLogic';

let cache: RequiredFormRow[] | null = null;
let inflight: Promise<RequiredFormRow[]> | null = null;
export const resetRequiredCache = () => { cache = null; inflight = null; };
export const setRequiredCache = (rows: RequiredFormRow[]) => { cache = rows; };

/** Stufen ohne React (für Store-Aktionen): aus dem Zwischenspeicher; ohne geladene Daten = Standard */
export const requiredLevelsNow = (form: string): Record<string, RequiredLevel> => levelsOf(form, cache?.filter((r) => r.active));

export function useRequiredLevels(form: string): Record<string, RequiredLevel> {
  const [rows, setRows] = useState<RequiredFormRow[] | null>(cache);
  useEffect(() => {
    if (!cloudEnabled || cache) return;
    let live = true;
    (inflight ??= loadRequiredCloud().then((r) => { cache = r; return r; }).catch(() => { inflight = null; return [] as RequiredFormRow[]; }))
      .then((r) => { if (live) setRows(r); });
    return () => { live = false; };
  }, []);
  return levelsOf(form, rows?.filter((r) => r.active));
}
