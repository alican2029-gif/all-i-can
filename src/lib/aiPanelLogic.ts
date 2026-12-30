// Sichtbarkeit des rechten „ALL I CAN KI-Assistent“-Panels (AiPanel).
// Regel: Das Panel erscheint nur, wenn eine echte KI eingestellt ist (Verwaltung → Integrationen: n8n oder lokale KI).
// Im eingebauten Simulationsmodus (Standard) bleibt es komplett weg – es gibt dort keine echte KI, nur Fachvorlagen.
// Die Firmenschalter ai_live_content / ai_asset_chat gelten für Live-Auswertung und Anlagen-KI, nicht für dieses Panel.
export type AiPanelMode = 'sim' | 'n8n' | 'ollama';
export const aiPanelVisible = (mode: AiPanelMode): boolean => mode !== 'sim';
