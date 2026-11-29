// Aktionen Projekte. Jede Änderung → commit() → LocalStorage + unveränderbarer Audit-Trail (entityType 'projekt').
import { PROJ_TYPE_LABEL, REQ_KIND_LABEL, VERIFY_LABEL, type FmeaFunction, type FmeaNode, type ProjClass, type ProjType, type Project } from '../types';
import { act, commit, getState } from './store';
import { me } from './pruefStore';
import { CRIT_DEFAULT, PHASES, gateChecks, lastPhase, planTemplate } from './projectLogic';
import { clip, sha256, uid, uuid } from './util';
import { background, projekteCloud } from './cloudWrite';
import { toast } from './toast';

const year = () => new Date().getFullYear();
const pad = (n: number) => String(n).padStart(3, '0');
const show = (v: unknown) => (v === null || v === undefined || v === '' ? '(leer)' : typeof v === 'boolean' ? (v ? 'Ja' : 'Nein') : `„${clip(String(v), 60)}“`);
const setIn = <T extends { id: string }>(arr: T[], id: string, f: (x: T) => T) => arr.map((x) => (x.id === id ? f(x) : x));
const get = (id: string) => getState().projects.find((x) => x.id === id);
const log = (p: Pick<Project, 'id' | 'nr'>, text: string) => ({ entityType: 'projekt' as const, entityId: p.id, ref: p.nr, text });

type ListKey = 'criteria' | 'competitors' | 'sota' | 'patents' | 'reqs' | 'milestones' | 'tasks';
const LIST_NAME: Record<ListKey, string> = { criteria: 'Benchmark-Kriterium', competitors: 'Vergleichsprodukt', sota: 'Stand der Technik', patents: 'Patent', reqs: 'Anforderung', milestones: 'Meilenstein', tasks: 'Arbeitspaket' };
const F: Record<string, string> = {
  title: 'Titel', customer: 'Kunde', product: 'Produkt / Anlage', reason: 'Ausgangslage', goal: 'Projektziel', scope: 'Umfang', outScope: 'Nicht enthalten', kpis: 'Erfolgskennzahlen', sponsor: 'Sponsor', lead: 'Projektleiter', team: 'Team',
  start: 'Start', end: 'Ende', budget: 'Budget', costActual: 'Kosten Ist', status: 'Status', benchSummary: 'Benchmark-Fazit', sotaSummary: 'Fazit Stand der Technik', lessons: 'Lessons Learned', closeNote: 'Abschlussbericht',
  name: 'Name', weight: 'Gewichtung', unit: 'Einheit', product_: 'Produkt', own: 'Eigenes Produkt', note: 'Notiz', kind: 'Art', source: 'Quelle', finding: 'Erkenntnis', consequence: 'Konsequenz', relevance: 'Relevanz',
  number: 'Nummer', owner: 'Inhaber / Verantwortlich', date: 'Datum', risk: 'Bewertung', link: 'Link', cat: 'Kategorie', text: 'Anforderung', value: 'Zielwert', acceptance: 'Abnahmekriterium', solution: 'Lösung (Pflichtenheft)',
  verification: 'Nachweis', verifyStatus: 'Nachweis-Status', verifyNote: 'Nachweis-Ergebnis', due: 'Termin', gate: 'Phasen-Gate', criteria: 'Kriterien', progress: 'Fortschritt %', dependsOn: 'Vorgänger', phase: 'Phase', milestoneId: 'Meilenstein',
};
const fmtV = (k: string, v: unknown) => (k === 'kind' && typeof v === 'string' && v in REQ_KIND_LABEL ? REQ_KIND_LABEL[v as keyof typeof REQ_KIND_LABEL] : k === 'verifyStatus' && typeof v === 'string' ? VERIFY_LABEL[v as keyof typeof VERIFY_LABEL] : Array.isArray(v) ? v.length + ' Einträge' : v);

export interface NewProject { cls: ProjClass; type: ProjType; title: string; goal: string; reason: string; lead: string; sponsor: string; start: string; end: string; budget: number | null; customer: string; product: string }

export const actP = {
  create(n: NewProject): Project {
    const s0 = getState();
    const k = (s0.counters.projekt ?? 0) + 1;
    const p: Project = {
      id: uuid(), nr: `PJ-${year()}-${pad(k)}`, cls: n.cls, type: n.type, title: n.title.trim(), customer: n.customer, product: n.product, reason: n.reason, goal: n.goal, scope: '', outScope: '', kpis: '',
      sponsor: n.sponsor, lead: n.lead, team: '', start: n.start, end: n.end, budget: n.budget, costActual: null, status: 'aktiv', phase: 0, gates: [], createdAt: new Date().toISOString(),
      criteria: n.cls === 'A' ? CRIT_DEFAULT(n.type) : [], competitors: n.cls === 'A' ? [{ id: uid(), name: 'Eigenes Produkt (Ist)', product: n.product || 'aktueller Stand', own: true, note: '' }] : [], scores: {}, benchSummary: '',
      sota: [], sotaSummary: '', patentSearch: { terms: '', ipc: '', databases: [], from: '', date: '', by: '', conclusion: '', conclusionNote: '' }, patents: [],
      reqs: [], lh: null, ph: null, milestones: [], tasks: [], fmeaProjectId: null, fmeaDocIds: [], lessons: '', closeNote: '',
    };
    commit((s) => ({ ...s, projects: [p, ...s.projects], counters: { ...s.counters, projekt: k } }), log(p, `${p.cls}-Projekt angelegt (${PROJ_TYPE_LABEL[p.type]}): ${show(p.title)} – Projektleiter ${p.lead || '–'}, ${p.start} bis ${p.end}`));
    return p;
  },

  update(id: string, patch: Partial<Project>) {
    const p = get(id);
    if (!p) return;
    const lines = (Object.keys(patch) as (keyof Project)[]).filter((k) => JSON.stringify(p[k] ?? '') !== JSON.stringify(patch[k] ?? '')).map((k) => `${F[k] ?? k}: ${show(fmtV(k, p[k]))} → ${show(fmtV(k, patch[k]))}`);
    if (!lines.length) return;
    commit((s) => ({ ...s, projects: setIn(s.projects, id, (x) => ({ ...x, ...patch })) }), lines.map((t) => log(p, t)));
  },

  /** Listeneintrag anlegen oder ändern (Kriterien, Wettbewerber, SdT, Patente, Anforderungen, Meilensteine, Pakete) */
  upsert<K extends ListKey>(id: string, key: K, item: Partial<Project[K][number]> & { id?: string }) {
    const p = get(id);
    if (!p) return;
    const list = p[key] as unknown as { id: string; nr?: string; name?: string; title?: string; text?: string; source?: string; number?: string }[];
    const ex = item.id ? list.find((x) => x.id === item.id) : undefined;
    if (key === 'reqs' && p.lh && ex && ['text', 'value', 'acceptance', 'kind'].some((f) => f in item && (item as Record<string, unknown>)[f] !== (ex as Record<string, unknown>)[f])) { toast('Lastenheft ist freigegeben – für Änderungen erst eine neue Revision anlegen.', 'warn'); return; }
    if (key === 'reqs' && p.ph && ex && ['solution', 'verification'].some((f) => f in item && (item as Record<string, unknown>)[f] !== (ex as Record<string, unknown>)[f])) { toast('Pflichtenheft ist freigegeben – für Änderungen erst eine neue Revision anlegen.', 'warn'); return; }
    const label = (x: Record<string, unknown>) => String(x.nr ?? x.name ?? x.title ?? x.number ?? x.text ?? x.source ?? '').slice(0, 50);
    if (ex) {
      const lines = Object.keys(item).filter((k) => k !== 'id' && JSON.stringify((ex as Record<string, unknown>)[k] ?? '') !== JSON.stringify((item as Record<string, unknown>)[k] ?? '')).map((k) => `${LIST_NAME[key]} ${label(ex as Record<string, unknown>)} – ${F[k] ?? k}: ${show(fmtV(k, (ex as Record<string, unknown>)[k]))} → ${show(fmtV(k, (item as Record<string, unknown>)[k]))}`);
      if (!lines.length) return;
      commit((s) => ({ ...s, projects: setIn(s.projects, id, (x) => ({ ...x, [key]: (x[key] as unknown as { id: string }[]).map((y) => (y.id === ex.id ? { ...y, ...item } : y)) })) }), lines.map((t) => log(p, t)));
    } else {
      const nr = key === 'reqs' ? `LH-${pad(p.reqs.length + 1)}` : key === 'tasks' ? `AP-${pad(p.tasks.length + 1)}` : undefined;
      const rec = { ...item, id: uuid(), ...(nr ? { nr } : {}) } as Record<string, unknown>;
      commit((s) => ({ ...s, projects: setIn(s.projects, id, (x) => ({ ...x, [key]: [...(x[key] as unknown as object[]), rec] })) }), log(p, `${LIST_NAME[key]} hinzugefügt: ${show(label(rec))}`));
    }
  },

  remove(id: string, key: ListKey, itemId: string) {
    const p = get(id);
    const ex = p?.[key].find((x: { id: string }) => x.id === itemId) as Record<string, unknown> | undefined;
    if (!p || !ex) return;
    if (key === 'reqs' && p.lh) { toast('Lastenheft ist freigegeben – Anforderungen nur über neue Revision entfernen.', 'warn'); return; }
    commit((s) => ({ ...s, projects: setIn(s.projects, id, (x) => {
      const next = { ...x, [key]: (x[key] as unknown as { id: string }[]).filter((y) => y.id !== itemId) } as Project;
      if (key === 'tasks') next.tasks = next.tasks.map((t) => ({ ...t, dependsOn: t.dependsOn.filter((d) => d !== itemId) }));
      if (key === 'milestones') next.tasks = next.tasks.map((t) => (t.milestoneId === itemId ? { ...t, milestoneId: null } : t));
      return next;
    }) }), log(p, `${LIST_NAME[key]} entfernt: ${show(String(ex.nr ?? ex.name ?? ex.title ?? ex.number ?? ex.text ?? ex.source ?? ''))}`));
  },

  setScore(id: string, critId: string, compId: string, v: number) {
    const p = get(id);
    if (!p) return;
    const k = `${critId}:${compId}`;
    if (p.scores[k] === v) return;
    const c = p.criteria.find((x) => x.id === critId)?.name, w = p.competitors.find((x) => x.id === compId)?.name;
    commit((s) => ({ ...s, projects: setIn(s.projects, id, (x) => ({ ...x, scores: { ...x.scores, [k]: v } })) }), log(p, `Benchmark ${w} · ${c}: ${p.scores[k] ?? '–'} → ${v}`));
  },

  setPatentSearch(id: string, patch: Partial<Project['patentSearch']>) {
    const p = get(id);
    if (!p) return;
    const lines = (Object.keys(patch) as (keyof Project['patentSearch'])[]).filter((k) => JSON.stringify(p.patentSearch[k]) !== JSON.stringify(patch[k])).map((k) => `Patentrecherche – ${{ terms: 'Suchbegriffe', ipc: 'IPC-Klassen', databases: 'Datenbanken', from: 'Zeitraum ab', date: 'Recherchedatum', by: 'Recherchiert von', conclusion: 'Ergebnis', conclusionNote: 'Begründung' }[k]}: ${show(Array.isArray(patch[k]) ? (patch[k] as string[]).join(', ') : patch[k])}`);
    if (!lines.length) return;
    commit((s) => ({ ...s, projects: setIn(s.projects, id, (x) => ({ ...x, patentSearch: { ...x.patentSearch, ...patch } })) }), lines.map((t) => log(p, t)));
  },

  /** Lastenheft / Pflichtenheft freigeben (QM-Leitung bzw. Sponsor-Freigabe) – eingefroren mit SHA-256 */
  release(id: string, which: 'lh' | 'ph') {
    const p = get(id);
    if (!p || p[which]) return;
    if (which === 'ph' && !p.lh) { toast('Erst das Lastenheft freigeben.', 'warn'); return; }
    const reqs = p.reqs.map((r) => which === 'lh' ? [r.nr, r.kind, r.cat, r.text, r.value, r.acceptance] : [r.nr, r.solution, r.verification]);
    if (!reqs.length) return;
    const at = new Date().toISOString(), by = me();
    const hash = sha256(JSON.stringify({ nr: p.nr, which, reqs, at, by }));
    // Supabase: Anforderungen an den Server – Revision, Zeit, Name und Siegel (gleiche Formel) setzt er
    const w = projekteCloud();
    if (w) background(w.release(id, which, JSON.stringify(reqs)));
    const prevRev = getState().audit.filter((e) => e.entityId === id && e.text.startsWith(which === 'lh' ? 'Lastenheft freigegeben' : 'Pflichtenheft freigegeben')).length;
    commit((s) => ({ ...s, projects: setIn(s.projects, id, (x) => ({ ...x, [which]: { by, at, hash, rev: prevRev + 1 } })) }), log(p, `${which === 'lh' ? 'Lastenheft' : 'Pflichtenheft'} freigegeben (Rev. ${prevRev + 1}) durch ${by} – ${p.reqs.length} Anforderungen · SHA-256 ${hash.slice(0, 16)}…`));
  },

  revise(id: string, which: 'lh' | 'ph', reason: string) {
    const p = get(id);
    if (!p || !p[which] || reason.trim().length < 5) return;
    commit((s) => ({ ...s, projects: setIn(s.projects, id, (x) => ({ ...x, [which]: null, ...(which === 'lh' ? { ph: null } : {}) })) }), log(p, `${which === 'lh' ? 'Lastenheft (und damit Pflichtenheft)' : 'Pflichtenheft'} zur Überarbeitung geöffnet – Grund: ${show(reason)}`));
    const w = projekteCloud();
    if (w) background(w.revise(id, which, reason.trim()));
  },

  passGate(id: string, note: string): boolean {
    const s0 = getState();
    const p = get(id);
    if (!p) return false;
    const open = gateChecks(p, s0).filter((c) => !c.ok);
    if (open.length) { toast(`Gate noch nicht erfüllt: ${open[0].label}`, 'warn'); return false; }
    const last = p.phase >= lastPhase(p);
    const g = { phase: p.phase, passedAt: new Date().toISOString(), passedBy: me(), note: note.trim() };
    commit((s) => ({ ...s, projects: setIn(s.projects, id, (x) => ({ ...x, gates: [...x.gates, g], phase: last ? x.phase : x.phase + 1, status: last ? 'abgeschlossen' : x.status })) }),
      log(p, last ? `Projekt abgeschlossen – Abschluss-Gate durch ${g.passedBy}${g.note ? `: ${show(g.note)}` : ''}` : `Gate ${p.phase + 1} bestanden: ${PHASES[p.cls][p.phase].name} → ${PHASES[p.cls][p.phase + 1].name} (Entscheidung ${g.passedBy}${g.note ? `: ${g.note}` : ''})`));
    const w = projekteCloud();
    if (w) background(w.passGate(id, g.note));
    return true;
  },

  /** Plan aus Vorlage übernehmen (KI-Vorschlag nach Prüfung) */
  applyPlan(id: string) {
    const p = get(id);
    if (!p) return;
    const t = planTemplate(p);
    const ms = t.milestones.filter((m) => !p.milestones.some((x) => x.name === m.name)).map((m) => ({ ...m, id: uuid(), doneAt: m.gate !== null && m.gate < p.phase ? (p.gates.find((g) => g.phase === m.gate)?.passedAt ?? new Date().toISOString()) : null }));
    const allMs = [...p.milestones, ...ms];
    let n = p.tasks.length;
    const tasks = t.tasks.filter((x) => !p.tasks.some((y) => y.title === x.title)).map(({ ms: mi, ...x }) => ({ ...x, ...(x.phase < p.phase ? { doneAt: new Date().toISOString(), progress: 100 } : {}), id: uuid(), nr: `AP-${pad(++n)}`, dependsOn: [] as string[], milestoneId: allMs.find((m) => m.name === t.milestones[mi]?.name)?.id ?? null }));
    // Vorgänger: das zuletzt endende Paket, das vor dem Start fertig ist
    tasks.forEach((x, i) => { const pre = tasks.slice(0, i).filter((y) => y.end <= x.start).sort((a, b) => b.end.localeCompare(a.end))[0]; if (pre) x.dependsOn = [pre.id]; });
    commit((s) => ({ ...s, projects: setIn(s.projects, id, (x) => ({ ...x, milestones: [...x.milestones, ...ms], tasks: [...x.tasks, ...tasks] })) }), log(p, `Projektplan aus Vorlage übernommen (KI-Vorschlag geprüft): ${ms.length} Meilensteine, ${tasks.length} Arbeitspakete`));
    toast('Plan übernommen – bitte Verantwortliche und Termine anpassen.');
  },

  toggleTask(id: string, taskId: string) {
    const p = get(id);
    const t = p?.tasks.find((x) => x.id === taskId);
    if (!p || !t) return;
    commit((s) => ({ ...s, projects: setIn(s.projects, id, (x) => ({ ...x, tasks: setIn(x.tasks, taskId, (y) => ({ ...y, doneAt: y.doneAt ? null : new Date().toISOString(), progress: y.doneAt ? y.progress : 100 })) })) }), log(p, `Arbeitspaket ${t.nr} ${t.doneAt ? 'wieder offen' : 'erledigt'}: ${show(t.title)}`));
  },
  toggleMilestone(id: string, mid: string) {
    const p = get(id);
    const m = p?.milestones.find((x) => x.id === mid);
    if (!p || !m) return;
    const openTasks = p.tasks.filter((t) => t.milestoneId === mid && !t.doneAt);
    if (!m.doneAt && openTasks.length) { toast(`Meilenstein hat noch ${openTasks.length} offene Arbeitspakete.`, 'warn'); return; }
    commit((s) => ({ ...s, projects: setIn(s.projects, id, (x) => ({ ...x, milestones: setIn(x.milestones, mid, (y) => ({ ...y, doneAt: y.doneAt ? null : new Date().toISOString() })) })) }), log(p, `Meilenstein ${m.doneAt ? 'wieder offen' : 'erreicht'}: ${show(m.name)}`));
  },

  // ---------- FMEA-Verknüpfung ----------
  /** Legt FMEA-Projekt + Design-/Prozess-FMEA an und übernimmt Ziel, Umfang, Termine (keine Doppelerfassung). */
  createFmea(id: string): string | null {
    const p = get(id);
    if (!p) return null;
    let fpId = p.fmeaProjectId;
    if (!fpId) fpId = act.addProject({ name: p.title, customer: p.customer || 'Intern', product: p.product, description: `Aus Projekt ${p.nr} angelegt.` }).id;
    const type = p.type === 'produkt' || p.type === 'kunde' ? 'dfmea' : 'pfmea';
    const doc = act.addDoc({ projectId: fpId, type, title: `${type === 'dfmea' ? 'Design' : 'Prozess'}-FMEA ${p.product || p.title}`, kind: 'standard' });
    const root: FmeaNode = { id: uid(), parentId: null, name: p.product || p.title, kind: type === 'dfmea' ? 'System' : 'Prozess' };
    act.updateDoc(doc.id, { nodes: [root], scope: { ...doc.scope, goal: p.goal, inScope: p.scope, outScope: p.outScope, customer: p.customer, product: p.product, start: p.start, end: p.end } }, `Aus Projekt ${p.nr} übernommen: Ziel, Umfang, Kunde, Produkt, Termine`);
    commit((s) => ({ ...s, projects: setIn(s.projects, id, (x) => ({ ...x, fmeaProjectId: fpId, fmeaDocIds: [...x.fmeaDocIds, doc.id] })) }), log(p, `${doc.nr} angelegt und verknüpft (${type === 'dfmea' ? 'Design' : 'Prozess'}-FMEA)`));
    return doc.id;
  },

  linkFmea(id: string, docId: string) {
    const p = get(id);
    const d = getState().fmeaDocs.find((x) => x.id === docId);
    if (!p || !d || p.fmeaDocIds.includes(docId)) return;
    commit((s) => ({ ...s, projects: setIn(s.projects, id, (x) => ({ ...x, fmeaDocIds: [...x.fmeaDocIds, docId], fmeaProjectId: x.fmeaProjectId ?? d.projectId })) }), log(p, `FMEA ${d.nr} verknüpft`));
  },

  /** Anforderungen als FMEA-Funktionen übernehmen (Funktion = Anforderung, Anforderung = Zielwert/Abnahme) */
  reqsToFmea(id: string, reqIds?: string[]): number {
    const s0 = getState();
    const p = get(id);
    const docId = p?.fmeaDocIds[0];
    const doc = docId ? s0.fmeaDocs.find((x) => x.id === docId) : undefined;
    if (!p || !doc) { toast('Erst eine FMEA anlegen oder verknüpfen.', 'warn'); return 0; }
    const list = p.reqs.filter((r) => !r.fmeaFunctionId && r.kind !== 'kann' && (!reqIds || reqIds.includes(r.id)) && !['Kosten', 'Termine'].includes(r.cat));
    if (!list.length) return 0;
    const nodes = doc.nodes.length ? doc.nodes : [{ id: uid(), parentId: null, name: p.product || p.title, kind: doc.type === 'dfmea' ? 'System' : 'Prozess' }];
    const root = nodes.find((n) => !n.parentId) ?? nodes[0];
    const fns: FmeaFunction[] = list.map((r) => ({ id: uid(), nodeId: root.id, text: r.text, requirement: [r.value, r.acceptance].filter(Boolean).join(' – ') + ` (${p.nr}/${r.nr})` }));
    act.updateDoc(doc.id, { nodes, functions: [...doc.functions, ...fns] }, `${fns.length} Funktionen aus Lastenheft ${p.nr} übernommen (${list.map((r) => r.nr).join(', ')})`);
    const map = new Map(list.map((r, i) => [r.id, fns[i].id]));
    commit((s) => ({ ...s, projects: setIn(s.projects, id, (x) => ({ ...x, reqs: x.reqs.map((r) => (map.has(r.id) ? { ...r, fmeaFunctionId: map.get(r.id)! } : r)) })) }), log(p, `${fns.length} Anforderungen als Funktionen in ${doc.nr} übernommen`));
    return fns.length;
  },
};
