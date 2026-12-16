// 7d: Firma deaktivieren (Betreiber) und Sperrhinweis für Mitglieder. Reine Logik; die Regeln stehen in der Migration
// 20261216120000_firma_deaktivieren.sql (deactivationLogic.test.ts gleicht die Grenzen ab).

export const REASON_MIN = 10;
export const REASON_MAX = 500;

/** Grund für Deaktivieren und Reaktivieren: 10 bis 500 Zeichen (nach dem Trimmen) */
export function reasonError(reason: string): string | null {
  const n = reason.trim().length;
  if (n < REASON_MIN) return `Grund angeben (mindestens ${REASON_MIN} Zeichen).`;
  if (n > REASON_MAX) return `Grund zu lang (höchstens ${REASON_MAX} Zeichen).`;
  return null;
}

export interface BlockedOrg { id: string; name: string; at: string }
export interface OrgRef { id: string; name: string }

export const isBlocked = (orgId: string | null, blocked: readonly BlockedOrg[]) => !!orgId && blocked.some((b) => b.id === orgId);

/** Firmen, zu denen die Person wechseln kann: aktiv und nicht stillgelegt */
export const switchTargets = <T extends OrgRef>(orgs: readonly T[], blocked: readonly BlockedOrg[]): T[] => orgs.filter((o) => !blocked.some((b) => b.id === o.id));

/** Welche stillgelegte Firma wird im Hinweis genannt: die zuletzt benutzte, sonst die einzige/erste */
export function blockedToShow(blocked: readonly BlockedOrg[], lastOrgId: string | null): BlockedOrg | null {
  return blocked.find((b) => b.id === lastOrgId) ?? blocked[0] ?? null;
}

/** Nach dem Anmelden: Hinweis zeigen, wenn die zuletzt benutzte Firma stillgelegt ist oder gar keine aktive Firma übrig bleibt */
export function showBlockedAfterLogin(activeOrgs: readonly OrgRef[], blocked: readonly BlockedOrg[], lastOrgId: string | null): boolean {
  if (!blocked.length) return false;
  return !activeOrgs.length || isBlocked(lastOrgId, blocked);
}

const dateDe = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`; };

export function blockedText(b: BlockedOrg): string {
  const d = dateDe(b.at);
  return `Die Firma „${b.name}“ wurde${d ? ` am ${d}` : ''} stillgelegt. Anmeldung und Zugriff sind gesperrt, die Daten bleiben unverändert erhalten. Bitte wende dich an den Betreiber von ALL I CAN.`;
}
