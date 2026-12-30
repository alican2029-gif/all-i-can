// Offizielle Meldungen (ohne Erstprüfung) für Oberflächen: stabile Referenz, solange sich Meldungen und Firmenschalter nicht ändern.
import { useMemo } from 'react';
import type { Defect } from '../types';
import { useStore } from './store';
import { featureOn } from './featureLogic';
import { FIRST_REVIEW_FLAG, officialDefects } from './firstReviewLogic';

export function useOfficialDefects(): Defect[] {
  const all = useStore((s) => s.defects);
  const features = useStore((s) => s.features);
  return useMemo(() => officialDefects(all, featureOn(features, FIRST_REVIEW_FLAG)), [all, features]);
}
