// Team-Board (AP B9): Erfolge, umgesetzte KVP-Ideen und Dank an Teams – bewusst nie an Einzelpersonen.
import { useState } from 'react';
import { LuCheck, LuEyeOff, LuEye, LuSend, LuSparkles, LuTrophy } from 'react-icons/lu';
import type { AppState, TeamPostKind } from '../types';
import { useStore } from '../lib/store';
import { sortPosts, TEAM_BODY_MAX, TEAM_KIND_LABEL, TEAM_TITLE_MAX, teamPostError, type TeamDraft } from '../lib/teamLogic';
import { actT, boardPeople, boardTeams, canPublish } from '../lib/teamStore';
import { toast } from '../lib/toast';
import { cx, fmtDate, todayISO } from '../lib/util';
import { ToolFrame } from '../components/ToolFrame';
import { Btn, Card, Dialog, Empty } from '../components/ui';

const STEPS: [string, string, string] = [
  'Erfolge sichtbar machen: umgesetzte KVP-Ideen, erreichte Ziele und ein Dank – immer an ein Team, nie an einzelne Personen.',
  'Veröffentlichen ab „Bearbeiten & Freigeben“. Der Beitrag erscheint auf Start, Kennzahlen und am Tablet und ist danach unveränderlich.',
  'Falsches wird nicht gelöscht, sondern mit Grund ausgeblendet. Alles steht im Audit-Trail.',
];
const inp = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm';
const lbl = 'mb-1 block text-xs font-semibold text-slate-700';
const emptyDraft = (): TeamDraft => ({ kind: 'erfolg', title: '', body: '', team: '', date: todayISO() });

/** Regelbasierte Vorschläge aus Abgeschlossenem – nur Entwurf, das Team wird bewusst von Hand gewählt */
function ideas(s: AppState): { key: string; why: string; kind: TeamPostKind; title: string }[] {
  const used = new Set((s.teamPosts ?? []).map((p) => p.title));
  return [
    ...(s.projects ?? []).filter((p) => p.status === 'abgeschlossen').map((p) => ({ key: p.id, why: `${p.nr} abgeschlossen`, kind: 'erfolg' as const, title: `Projekt abgeschlossen: ${p.title}` })),
    ...(s.reports ?? []).filter((r) => r.status === 'freigegeben').map((r) => ({ key: r.id, why: `${r.nr} freigegeben`, kind: 'kvp' as const, title: `Ursache dauerhaft behoben: ${r.title}` })),
  ].map((x) => ({ ...x, title: x.title.slice(0, TEAM_TITLE_MAX) })).filter((x) => !used.has(x.title)).slice(0, 4);
}

export function TeamBoardPage() {
  const s = useStore((x) => x);
  const may = canPublish();
  const teams = boardTeams(s);
  const [d, setD] = useState<TeamDraft>(emptyDraft);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('');
  const [hide, setHide] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const posts = sortPosts(s.teamPosts ?? [], may).filter((p) => !filter || p.team === filter);
  const error = teamPostError(d, teams, boardPeople(s), todayISO());
  const set = <K extends keyof TeamDraft>(k: K, v: TeamDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  const publish = async () => {
    setBusy(true);
    const r = await actT.publish(d);
    setBusy(false);
    if (r.msg) toast(r.msg, r.ok ? undefined : 'warn');
    if (r.ok) setD(emptyDraft());
  };
  const suggestions = may ? ideas(s) : [];

  return (
    <ToolFrame title="Team-Board" icon={<LuTrophy />} subtitle="Erfolge und Dank – an Teams, nicht an Einzelne" steps={STEPS} audit={may ? { type: 'teampost', id: '*' } : undefined}
      ai={may ? (
        <Card tone="ai" title="KI-Assistent: Vorschläge" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">regelbasiert</span>}>
          {suggestions.length ? (
            <ul className="space-y-2 text-xs" data-testid="team-ai">
              {suggestions.map((x) => (
                <li key={x.key} className="rounded-lg border border-slate-200 bg-white p-2">
                  <span className="font-semibold text-slate-600">{x.why}</span><p className="text-slate-900">{x.title}</p>
                  <Btn small variant="success" className="mt-1" icon={<LuCheck />} onClick={() => setD((v) => ({ ...v, kind: x.kind, title: x.title }))}>Prüfen &amp; übernehmen</Btn>
                </li>
              ))}
            </ul>
          ) : <p className="text-xs text-slate-600">Noch keine Vorschläge: Sie entstehen aus abgeschlossenen Projekten und freigegebenen 8D-Reports.</p>}
        </Card>
      ) : undefined}>
      {may && (
        <Card title="Neuer Beitrag" icon={<LuSend />} className="no-print">
          <div className="grid gap-3 sm:grid-cols-3">
            <label><span className={lbl}>Art *</span><select value={d.kind} onChange={(e) => set('kind', e.target.value as TeamPostKind)} className={inp} data-testid="team-kind">{(Object.keys(TEAM_KIND_LABEL) as TeamPostKind[]).map((k) => <option key={k} value={k}>{TEAM_KIND_LABEL[k]}</option>)}</select></label>
            <label><span className={lbl}>Team *</span><select value={d.team} onChange={(e) => set('team', e.target.value)} className={inp} data-testid="team-team"><option value="">– wählen –</option>{teams.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
            <label><span className={lbl}>Datum *</span><input type="date" value={d.date} max={todayISO()} onChange={(e) => set('date', e.target.value)} className={inp} /></label>
            <label className="sm:col-span-3"><span className={lbl}>Titel *</span><input value={d.title} maxLength={TEAM_TITLE_MAX} onChange={(e) => set('title', e.target.value)} className={inp} data-testid="team-title" /></label>
            <label className="sm:col-span-3"><span className={lbl}>Was ist gelungen?</span><textarea value={d.body} rows={3} maxLength={TEAM_BODY_MAX} onChange={(e) => set('body', e.target.value)} className={inp} data-testid="team-body" /></label>
          </div>
          {!teams.length && <p className="mt-2 text-xs font-semibold text-amber-900">Noch keine Teams: Arbeitsplätze oder Mitarbeitende anlegen.</p>}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Btn icon={<LuSend />} disabled={busy || !!error} onClick={publish} data-testid="team-publish">Veröffentlichen</Btn>
            {(d.title || d.team) && error && <span className="text-xs font-semibold text-red-700" data-testid="team-error">{error}</span>}
          </div>
        </Card>
      )}
      {teams.length > 1 && (
        <div className="no-print flex flex-wrap gap-1.5">
          {['', ...teams].map((t) => <button key={t} type="button" aria-pressed={filter === t} onClick={() => setFilter(t)} className={cx('rounded-full border px-3 py-1.5 text-sm font-semibold', filter === t ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-800')}>{t || 'Alle Teams'}</button>)}
        </div>
      )}
      {posts.length === 0 ? <Empty>Noch keine Beiträge.</Empty> : (
        <ul className="grid gap-3 sm:grid-cols-2" data-testid="team-list">
          {posts.map((p) => (
            <li key={p.id} className={cx('rounded-2xl border-2 p-4', p.hidden ? 'border-dashed border-slate-300 bg-slate-50' : 'border-amber-200 bg-white')}>
              <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-900">{p.team}</span><span className="text-slate-700">{TEAM_KIND_LABEL[p.kind]}</span><span className="ml-auto text-slate-600">{fmtDate(p.date)}</span>
              </div>
              <h3 className="mt-1.5 break-words text-lg font-black text-slate-900">{p.title}</h3>
              {p.body && <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-800">{p.body}</p>}
              <p className="mt-2 text-[11px] text-slate-600">Veröffentlicht von {p.createdBy}{p.hidden ? ` · ausgeblendet: ${p.hiddenReason}` : ''}</p>
              {may && <div className="no-print mt-2">{p.hidden
                ? <Btn small variant="secondary" icon={<LuEye />} onClick={() => void actT.setHidden(p.id, false).then((r) => r.msg && toast(r.msg))}>Wieder einblenden</Btn>
                : <Btn small variant="secondary" icon={<LuEyeOff />} onClick={() => { setReason(''); setHide(p.id); }} data-testid="team-hide">Ausblenden</Btn>}</div>}
            </li>
          ))}
        </ul>
      )}
      {hide && (
        <Dialog label="Beitrag ausblenden" onClose={() => setHide(null)}>
          <h2 className="mb-2 text-lg font-bold">Beitrag ausblenden</h2>
          <label className="block"><span className={lbl}>Grund *</span><textarea value={reason} rows={2} maxLength={300} onChange={(e) => setReason(e.target.value)} className={inp} data-testid="team-reason" /></label>
          <div className="mt-3 flex gap-2">
            <Btn disabled={reason.trim().length < 3} onClick={() => void actT.setHidden(hide, true, reason).then((r) => { if (r.msg) toast(r.msg); if (r.ok) setHide(null); })} data-testid="team-hide-ok">Ausblenden</Btn>
            <Btn variant="secondary" onClick={() => setHide(null)}>Abbrechen</Btn>
          </div>
        </Dialog>
      )}
    </ToolFrame>
  );
}
