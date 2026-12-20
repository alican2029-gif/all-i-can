// Paket 5.3a – Anbindung der Erstprüfungs-Regeln (firstReviewLogic.ts) an Store, Anmeldung und Firmenschalter.
import { useMemo } from 'react';
import { featureOn } from './featureLogic';
import { FIRST_REVIEW_FLAG, personDepts, type Viewer } from './firstReviewLogic';
import { isCloudSession, useStore } from './store';
import { useCurrentUser } from './auth';
import { todayISO } from './util';

export interface ReviewCtx { flagOn: boolean; today: string; viewer: Viewer; cloud: boolean }

/** Firmenschalter, Rechte und Abteilungen der angemeldeten Person (Hauptabteilung + aktive Zuordnungen). Mit Supabase prüft der Server Vertretungen zusätzlich. */
export function useReviewCtx(): ReviewCtx {
  const features = useStore((s) => s.features);
  const level = useStore((s) => s.userLevel);
  const role = useStore((s) => s.role);
  const dept = useStore((s) => s.dept);
  const assigned = useStore((s) => s.personDepts);
  const me = useCurrentUser();
  const today = todayISO();
  const cloud = isCloudSession();
  return useMemo<ReviewCtx>(() => {
    const qm = level === 'host' || level === 'admin' || level === 'freigabe' || role === 'leitung';
    const canEdit = role === 'bearbeiter' || role === 'leitung';
    return { flagOn: featureOn(features, FIRST_REVIEW_FLAG), today, cloud, viewer: { qm, canEdit, depts: personDepts(me?.id ?? '', dept ?? me?.dept ?? null, assigned, today) } };
  }, [features, level, role, dept, assigned, me?.id, me?.dept, today, cloud]);
}
