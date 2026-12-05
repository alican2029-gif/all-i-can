// Globale Suche (AP 5a): was durchsucht wird. Nur Bereiche, die die Rolle öffnen darf (canAccess inkl. persönlicher
// Bereichs-Einschränkung); Leser sehen nur Freigegebenes, Melder nur eigene Meldungen. Mit Supabase enthält der Store
// ohnehin nur, was die RLS erlaubt. Mitarbeitende nur mit Name, Personalnummer, Team und Funktion (keine Kontaktdaten),
// und erst ab Bearbeiter. Die Treffer-Logik (Schreibweisen, Rangfolge, Gruppen) steckt in searchIndex.ts.
import type { AppState } from '../types';
import { kindLabel } from './dokKinds';
import { canAccess } from './perm';
import { ownerLabel, procNr } from './mapLogic';
import { assetBase } from './assetLogic';
import { allMeasures } from './measureSource';
import { measureOrigin } from './tasks';
import { employeeDisplayName } from './people';
import { fmtDate } from './util';
import type { SearchItem } from './searchIndex';

const eur = (n: number) => n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });

export function searchItems(s: AppState): SearchItem[] {
  const role = s.role;
  const can = (a: Parameters<typeof canAccess>[1]) => canAccess(role, a);
  const out: SearchItem[] = [];
  const add = (kind: string, title: string, sub: string, to: string, fields: (string | null | undefined)[]) => out.push({ kind, title, sub, to, fields });

  if (can('fehler')) s.defects.filter((d) => role !== 'melder' || d.reporterRole === 'melder').forEach((d) => add('Meldung', `${d.nr} · ${d.article}`, `${d.errorType}${d.fehlerbild ? ' · ' + d.fehlerbild : ''} · ${d.batch}`, `/fehler/${d.id}`, [d.nr, d.article, d.batch, d.fehlerbild, d.errorType, d.description, d.supplier]));
  if (can('analyse')) s.analyses.forEach((a) => add('Analyse', a.nr, a.problem.slice(0, 80), `/analyse/${a.id}`, [a.nr, a.problem, a.rootCause]));
  if (can('8d')) s.reports.filter((r) => role !== 'leser' || r.status === 'freigegeben').forEach((r) => add('8D', `${r.nr} · ${r.title || ''}`, (r.d2Problem || '').slice(0, 80), `/8d/${r.id}`, [r.nr, r.title, r.d2Problem, r.d4RootCause]));
  if (can('capa')) allMeasures(s).forEach((m) => { const o = measureOrigin(s, m.refType, m.refId); add('Maßnahme', m.title, `${m.phase} · ${o.o} · ${m.owner}${m.done ? ' · erledigt' : m.due ? ' · bis ' + fmtDate(m.due) : ''}`, o.to, [m.title, m.owner, o.o]); });
  if (can('kosten')) (s.qualityCosts ?? []).filter((c) => !c.removed).forEach((c) => {
    const d = c.refType === 'defect' ? s.defects.find((x) => x.id === c.refId) : undefined;
    add('Kosten', `${c.typeLabel} · ${eur(c.amount)}`, `${c.kind === 'einsparung' ? 'Einsparung pro Jahr' : d ? d.nr : 'Fehlerkosten'}${c.supplier ? ' · ' + c.supplier : ''}${c.note ? ' · ' + c.note : ''}`, d ? `/fehler/${d.id}` : c.kind === 'einsparung' ? '/kosten/einsparungen' : '/kosten/buchungen', [c.typeLabel, d?.nr, c.note, c.supplier]);
  });
  if (can('projekte')) s.projects.forEach((p) => add('Projekt', `${p.nr} · ${p.title}`, `${p.cls}-Projekt · ${p.lead}`, `/projekte/${p.id}`, [p.nr, p.title, p.product, p.goal, p.lead, ...p.reqs.map((r) => r.text), ...p.tasks.map((t) => t.title)]));
  if (can('audit')) s.audits.filter((a) => role !== 'leser' || a.status === 'abgeschlossen').forEach((a) => add('Audit', `${a.nr} · ${a.title}`, `${a.date} · ${a.findings.length} Feststellungen`, `/audit/${a.id}`, [a.nr, a.title, a.scope, a.process, a.article, ...a.findings.map((f) => f.text)]));
  if (can('termine')) (s.auditEvents ?? []).forEach((e) => add('Termin', e.title, `${fmtDate(e.date)} · ${e.owner}${e.done ? ' · erledigt' : ''}`, '/termine', [e.title, e.owner, e.note]));
  if (can('sfm')) s.sfmPoints.forEach((p) => add('Shopfloor', `${p.nr} · ${p.title}`, `${p.area}${p.closedAt ? ' · erledigt' : ''}`, `/sfm/${p.id}`, [p.nr, p.title, p.description, p.article, p.area, p.sofort, p.lang]));
  if (can('fmea')) s.fmeaDocs.filter((d) => role !== 'leser' || d.status === 'freigegeben').forEach((d) => add('FMEA', `${d.nr} · ${d.title}`, d.type === 'dfmea' ? 'Design-FMEA' : 'Prozess-FMEA', `/fmea/${d.id}`, [d.nr, d.title]));
  if (can('pruef')) s.orders.forEach((o) => add('Prüfauftrag', `${o.nr} · ${o.article}`, `${o.supplier} · Bestellung ${o.orderNo}`, `/pruef/${o.id}`, [o.nr, o.orderNo, o.articleNo, o.article, o.supplier]));
  if (can('mass')) s.protocols.filter((p) => role !== 'leser' || p.status === 'freigegeben').forEach((p) => add('Maßprotokoll', `${p.nr} · ${p.artBez}`, `${p.artNr} · ${p.lieferant}`, `/mass/${p.id}`, [p.nr, p.artBez, p.artNr, p.drawingNo, p.lieferant]));
  (s.assets ?? []).filter((a) => can(a.kind === 'pruefmittel' ? 'pruefmittel' : 'anlagen')).forEach((a) => add(a.kind === 'pruefmittel' ? 'Prüfmittel' : 'Anlage', `${a.nr} · ${a.name}`, `${a.location}${a.active ? '' : ' · ausgeschieden'}`, `${assetBase(a.kind)}/${a.id}`, [a.nr, a.name, a.serial, a.location, a.owner]));
  if (can('karten')) (s.workplaces ?? []).filter((w) => w.active).forEach((w) => add('Arbeitsplatz', w.name, `${w.team} · Prüfkarten an der Maschine`, `/karten/${encodeURIComponent(w.name)}`, [w.name, w.team]));
  if (can('struktur')) {
    (s.mapProcesses ?? []).filter((p) => p.active).forEach((p) => { const o = ownerLabel(s, p); add('Prozess', `${procNr(s, p)} · ${p.name}`, `${o.role}${o.holder ? ` | ${o.holder}` : ''}`, `/struktur/karte/${p.id}`, [p.name, p.purpose, o.role, o.holder]); });
    (s.orgRoles ?? []).filter((r) => r.active).forEach((r) => add('Rolle', r.title, r.holder || 'unbesetzt', `/struktur/organigramm/${r.id}`, [r.title, r.holder, r.deputy]));
  }
  if (can('risiken')) (s.risks ?? []).filter((r) => r.active).forEach((r) => add(r.kind === 'chance' ? 'Chance' : 'Risiko', `${r.nr} · ${r.title}`, `Wert ${r.impact * r.likelihood} · ${r.owner}`, `/risiken/matrix/${r.id}`, [r.nr, r.title, r.description, r.owner, r.supplier]));
  if (can('managementbewertung')) (s.reviews ?? []).forEach((r) => add('Managementbewertung', r.nr, r.status === 'freigegeben' ? 'freigegeben' : 'Entwurf', `/managementbewertung/${r.id}`, [r.nr, 'Managementbewertung Management Review', r.aiSummary]));
  // Dokumente: Melder und Leser finden nur, was gerade gültig ist
  if (can('dokumente')) (s.dokumente ?? []).filter((d) => role === 'bearbeiter' || role === 'leitung' || d.revisions.some((r) => r.status === 'gueltig')).forEach((d) => {
    const v = d.revisions.find((r) => r.status === 'gueltig') ?? d.revisions[d.revisions.length - 1];
    add('Dokument', `${d.nr} · ${d.title}`, `${kindLabel(d.kind)} · Rev. ${v?.rev ?? 1}${d.revisions.some((r) => r.status === 'gueltig') ? '' : d.withdrawnAt ? ' · zurückgezogen' : ' · Entwurf'}`, `/dokumente/${d.id}`,
      [d.nr, d.title, d.process, d.owner, v?.purpose, ...(v?.steps ?? []).map((x) => x.text), ...(v?.flow?.nodes ?? []).map((x) => x.title), v?.card?.machine, v?.card?.part, v?.guide?.machine, ...(v?.guide?.steps ?? []).map((x) => x.title)]);
  });
  if (can('lieferanten')) (s.suppliers ?? []).forEach((x) => add('Lieferant', `${x.nr ? x.nr + ' · ' : ''}${x.name}`, `${[x.zip, x.city].filter(Boolean).join(' ')}${x.aliases.length ? ' · früher: ' + x.aliases.join(', ') : ''}${x.active ? '' : ' · deaktiviert'}`, `/lieferanten/${x.id}`, [x.name, x.nr, ...x.aliases, x.city, x.contactName]));
  if (can('artikel')) {
    const gName = (code: string) => s.productGroups.find((g) => g.code === code)?.name ?? code;
    const vars = s.productVariants ?? [];
    (s.products ?? []).forEach((p) => {
      const pv = vars.filter((v) => v.productId === p.id);
      if (!pv.length) add('Artikel', `${p.articleNo} · ${p.name}`, `${gName(p.groupCode)}${p.drawingNo ? ' · ' + p.drawingNo : ''}${p.active ? '' : ' · deaktiviert'}`, `/artikel/${p.groupCode}`, [p.articleNo, p.name, p.drawingNo, gName(p.groupCode)]);
      pv.forEach((v) => add('Artikel', `${v.articleNo} · ${p.name} ${v.name}`, `${gName(p.groupCode)}${(v.drawingNo || p.drawingNo) ? ' · ' + (v.drawingNo || p.drawingNo) : ''}${v.active && p.active ? '' : ' · deaktiviert'}`, `/artikel/${p.groupCode}`, [v.articleNo, `${p.name} ${v.name}`, v.drawingNo || p.drawingNo, gName(p.groupCode)]));
    });
  }
  if (can('fehlerbilder')) (s.faultCatalog ?? []).filter((f) => f.active).forEach((f) => add('Fehlerbild', f.name, `${f.group} · ${f.errorType}`, '/fehlerbilder', [f.name, ...f.aliases, f.group, f.errorType]));
  if (can('schulungen')) {
    (s.skills ?? []).filter((k) => k.active).forEach((k) => add('Qualifikation', k.name, 'Kompetenzmatrix', '/schulungen', [k.name, k.description]));
    if (role === 'bearbeiter' || role === 'leitung') (s.employees ?? []).filter((e) => e.active).forEach((e) => add('Mitarbeiter/in', employeeDisplayName(e), `${e.personalNr ? 'Pers.-Nr. ' + e.personalNr + ' · ' : ''}${e.position || e.team}`, `/schulungen/mitarbeiter/${e.id}`, [`${e.firstName} ${e.lastName}`, e.lastName, e.personalNr, e.team, e.position]));
  }
  return out;
}
