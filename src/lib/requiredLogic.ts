// Pflichtfelder je Firma (E2): reine Logik, spiegelt required_catalog() / required_missing() der Migration
// 20261215160000_pflichtfelder.sql (requiredLogic.test.ts vergleicht den Katalog). Zwei Stufen: „anlegen“ (schnelle Meldung am Tablet)
// und „abschliessen“ (beim Statuswechsel in den Zielstatus). Der Browser prüft vor dem Speichern; der Server prüft nur Formulare, die ein
// Host/Administrator aktiviert hat – und nur direkte Spalten der Haupttabelle beim Anlegen (Fotos erst beim Abschließen).
import { featureOn } from './featureLogic.ts';

export type RequiredLevel = 'aus' | 'anlegen' | 'abschliessen';
export type RequiredStage = 'anlegen' | 'abschliessen' | 'beide';
export type RequiredVType = 'text' | 'bool' | 'num' | 'date' | 'photos';
export interface RequiredField {
  form: string; field: string; label: string; module: string; tbl: string; col: string; vtype: RequiredVType; minLen: number;
  condKey?: string; condVal?: string; altCol?: string; allowed: readonly RequiredLevel[]; def: RequiredLevel; core: boolean;
}
/** Antwort von required_fields_get (je Formular) */
export interface RequiredFormRow {
  form: string; label: string; module: string; target: string; active: boolean; since: string | null;
  fields: { field: string; label: string; core: boolean; allowed: RequiredLevel[]; def: RequiredLevel; level: RequiredLevel; cond: string | null }[];
}
export const REQUIRED_FORMS: readonly { form: string; label: string; module: string; target: string }[] = [
  { form: 'defect', label: 'Fehlermeldung', module: 'fehler', target: 'Abschluss (Status „freigegeben“)' },
  { form: 'document', label: 'Dokument', module: 'dokumente', target: 'Freigabe einer Fassung (Status „gültig“)' },
];

const ALL: readonly RequiredLevel[] = ['aus', 'anlegen', 'abschliessen'];
const F = (form: string, field: string, label: string, module: string, tbl: string, col: string, vtype: RequiredVType, minLen: number, allowed: readonly RequiredLevel[], def: RequiredLevel, core = false, cond?: [string, string], altCol?: string): RequiredField =>
  ({ form, field, label, module, tbl, col, vtype, minLen, allowed, def, core, ...(cond ? { condKey: cond[0], condVal: cond[1] } : {}), ...(altCol ? { altCol } : {}) });

/** Reihenfolge und Standard = heutiges Browser-Verhalten; Foto seit 02.01.2027 freiwillig (Quelle der Wahrheit ist required_catalog() in der Datenbank) */
export const REQUIRED_CATALOG: readonly RequiredField[] = [
  F('defect', 'article', 'Artikel / Bauteil', 'fehler', 'defects', 'article', 'text', 2, ALL, 'anlegen'),
  F('defect', 'batch', 'Charge oder Auftragsnummer', 'fehler', 'defects', 'batch', 'text', 3, ALL, 'anlegen'),
  F('defect', 'error_type', 'Fehlerart', 'fehler', 'defects', 'error_type', 'text', 1, ['anlegen'], 'anlegen', true),
  F('defect', 'location', 'Fehlerort', 'fehler', 'defects', 'location', 'text', 1, ALL, 'anlegen'),
  F('defect', 'blocked', 'Sperre ja/nein', 'fehler', 'defects', 'blocked', 'bool', 0, ALL, 'anlegen'),
  F('defect', 'description', 'Fehlerbeschreibung (mind. 15 Zeichen)', 'fehler', 'defects', 'description', 'text', 15, ALL, 'anlegen'),
  F('defect', 'qty', 'Menge', 'fehler', 'defects', 'qty', 'num', 0, ALL, 'aus'),
  F('defect', 'photos', 'Foto (mind. eines)', 'fehler', 'defects', 'id', 'photos', 0, ALL, 'aus'),
  F('defect', 'product_group', 'Produktgruppe (Reklamation)', 'fehler', 'defects', 'product_group', 'text', 1, ALL, 'anlegen', false, ['origin', 'reklamation']),
  F('defect', 'fehlerbild', 'Fehlerbild (Reklamation)', 'fehler', 'defects', 'fehlerbild', 'text', 1, ALL, 'anlegen', false, ['origin', 'reklamation'], 'fehlerbild_proposal'),
  F('defect', 'delivery_date', 'Lieferdatum (Reklamation)', 'fehler', 'defects', 'delivery_date', 'date', 0, ALL, 'anlegen', false, ['origin', 'reklamation']),
  F('document', 'title', 'Titel', 'dokumente', 'documents', 'title', 'text', 1, ['anlegen'], 'anlegen', true),
  F('document', 'kind', 'Dokumentart', 'dokumente', 'documents', 'kind', 'text', 1, ['anlegen'], 'anlegen', true),
  F('document', 'owner', 'Verantwortlich für den Inhalt', 'dokumente', 'documents', 'owner', 'text', 1, ['aus', 'anlegen'], 'anlegen'),
  F('document', 'issuer', 'Herausgeber (externe Dokumente)', 'dokumente', 'documents', 'issuer', 'text', 1, ['aus', 'anlegen'], 'anlegen', false, ['kind', 'EXT']),
  F('document', 'process', 'Prozess', 'dokumente', 'documents', 'process', 'text', 1, ['aus', 'anlegen'], 'aus'),
  F('document', 'purpose', 'Zweck der Fassung', 'dokumente', 'document_revisions', 'purpose', 'text', 3, ['aus', 'abschliessen'], 'aus', false, ['doc_mode', 'text']),
  F('document', 'scope', 'Geltungsbereich der Fassung', 'dokumente', 'document_revisions', 'scope', 'text', 3, ['aus', 'abschliessen'], 'aus', false, ['doc_mode', 'text']),
];

export const fieldsOf = (form: string) => REQUIRED_CATALOG.filter((f) => f.form === form);
export const LEVEL_LABEL: Record<RequiredLevel, string> = { aus: 'nicht verlangt', anlegen: 'beim Anlegen', abschliessen: 'beim Abschließen' };

/** Stufe je Feld: Standard, überschrieben durch die Antwort des Servers (Formular aktiviert); Kernfelder immer „anlegen“ */
export function levelsOf(form: string, rows?: readonly RequiredFormRow[] | null): Record<string, RequiredLevel> {
  const row = rows?.find((r) => r.form === form);
  const out: Record<string, RequiredLevel> = {};
  for (const f of fieldsOf(form)) out[f.field] = f.core ? 'anlegen' : (row?.fields.find((x) => x.field === f.field)?.level ?? f.def);
  return out;
}

export interface Missing { field: string; label: string }
export interface MissingOpts {
  /** Anzahl vorhandener Fotos (Fehlermeldung) */
  photos?: number;
  /** nur die Tabelle prüfen (Dokument: documents oder document_revisions); ohne Angabe alle Felder des Formulars */
  tbl?: string;
  /** 'server' = wie der Trigger (Fotos zählen nur bei „abschliessen“); 'browser' (Standard) = Foto-Pflicht „beim Anlegen“ wird hier geprüft */
  where?: 'browser' | 'server';
}

/** Wie required_missing(), aber ALLE fehlenden Felder statt des ersten. `row` trägt die Spaltennamen der Datenbank (snake_case). */
export function missingRequired(form: string, stage: RequiredStage, row: Record<string, unknown>, levels: Record<string, RequiredLevel>, opts: MissingOpts = {}): Missing[] {
  const out: Missing[] = [];
  const server = opts.where === 'server';
  for (const f of fieldsOf(form)) {
    if (f.core || (opts.tbl && f.tbl !== opts.tbl)) continue;
    const lvl = levels[f.field] ?? f.def;
    const applies = ((stage === 'anlegen' || stage === 'beide') && lvl === 'anlegen' && !(server && f.vtype === 'photos')) || ((stage === 'abschliessen' || stage === 'beide') && lvl === 'abschliessen');
    if (!applies) continue;
    if (f.condKey && String(row[f.condKey] ?? '') !== f.condVal) continue;
    const v = row[f.col];
    const text = (x: unknown) => String(x ?? '').trim();
    const ok = f.vtype === 'text' ? text(v).length >= f.minLen || (!!f.altCol && text(row[f.altCol]).length >= 1)
      : f.vtype === 'bool' ? typeof v === 'boolean'
      : f.vtype === 'num' ? typeof v === 'number' && Number.isFinite(v)
      : f.vtype === 'date' ? typeof v === 'string' && v !== ''
      : (opts.photos ?? 0) >= 1;
    if (!ok) out.push({ field: f.field, label: f.label });
  }
  return out;
}

/** Wird das Feld in dieser Stufe verlangt? (für den Stern an der Beschriftung; Kernfelder immer) */
export const isRequired = (levels: Record<string, RequiredLevel>, field: string, stage: 'anlegen' | 'abschliessen' = 'anlegen') => (levels[field] ?? 'aus') === stage;

/** Meldung des Servers („Pflichtfeld fehlt: Fehlerort“) → Feldbezeichnung, sonst null */
export const parseRequiredMessage = (msg: string): string | null => msg.match(/Pflichtfeld fehlt: (.+?)\s*$/m)?.[1] ?? null;

/** Nur Formulare ausgeschalteter Module ausblenden (7a) */
export const visibleForms = <T extends { module: string }>(forms: readonly T[], features: Record<string, boolean> | undefined) => forms.filter((f) => featureOn(features, f.module));

/** Zeilen für den lokalen Prototyp-Modus: Standardstufen, Server-Prüfung nie aktiv */
export const defaultFormRows = (): RequiredFormRow[] => REQUIRED_FORMS.map((x) => ({
  ...x, active: false, since: null,
  fields: fieldsOf(x.form).map((f) => ({ field: f.field, label: f.label, core: f.core, allowed: [...f.allowed], def: f.def, level: f.def, cond: f.condKey ? `${f.condKey}=${f.condVal}` : null })),
}));
