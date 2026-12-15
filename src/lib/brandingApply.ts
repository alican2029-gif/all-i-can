// Erscheinungsbild je Firma (7b) auf die Seite anwenden: CSS-Variablen auf <html> (überschreiben die Tailwind-Farbfamilie brand-50 … 900)
// und data-brand als Schalter für die Regeln in app/globals.css. Ohne Akzentfarbe bleibt das Standard-Aussehen unverändert.
// Nur nach der Anmeldung (Shell) – vor der Anmeldung gibt es kein Branding (anon darf nichts abfragen).
import { THEME_VAR_NAMES, deriveTheme, isHexColor } from './brandingLogic';

export function clearBrandTheme(root: HTMLElement = document.documentElement) {
  for (const n of THEME_VAR_NAMES) root.style.removeProperty(n);
  root.removeAttribute('data-brand');
}
export function applyBrandTheme(accent: string | null | undefined, root: HTMLElement = document.documentElement) {
  if (!accent || !isHexColor(accent)) { clearBrandTheme(root); return; }
  const t = deriveTheme(accent);
  for (const [k, v] of Object.entries(t.vars)) root.style.setProperty(k, v);
  root.setAttribute('data-brand', '1');
}
