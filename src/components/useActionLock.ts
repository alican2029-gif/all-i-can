import { useCallback, useEffect, useRef, useState } from 'react';
import { createActionLock } from '../lib/actionLock';

/** Doppelklick-Schutz für Aktions-Knöpfe: `run(f)` führt f höchstens einmal je Sperrzeit aus, `cooling` sperrt die Knöpfe sichtbar */
export function useActionLock(ms = 1200) {
  const lock = useRef(createActionLock(ms)).current;
  const [cooling, setCooling] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const run = useCallback(<T,>(f: () => T): T | undefined => {
    const r = lock.run(f);
    if (r.ran) { setCooling(true); if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => setCooling(false), ms); }
    return r.value;
  }, [lock, ms]);
  return { run, cooling };
}
