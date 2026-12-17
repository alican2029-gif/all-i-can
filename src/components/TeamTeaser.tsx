// Team-Board kompakt: Karte für Start und Kennzahlen, Kachel mit großer Ansicht für die Werker-Ansicht am Tablet.
import { useState } from 'react';
import { LuTrophy } from 'react-icons/lu';
import { useStore } from '../lib/store';
import { freshCount, sortPosts, TEAM_KIND_LABEL } from '../lib/teamLogic';
import { Link } from '../lib/router';
import { fmtDate, todayISO } from '../lib/util';
import { Card, Dialog } from './ui';
import { featureOn } from '../lib/featureLogic';

export function TeamTeaser() {
  const posts = sortPosts(useStore((s) => s.teamPosts) ?? []).slice(0, 3);
  const on = useStore((s) => featureOn(s.features, 'team'));   // Modul Team-Board ausgeschaltet: keine Karte
  if (!on || !posts.length) return null;
  return (
    <Card title="Team-Board" icon={<LuTrophy className="text-amber-500" />} right={<Link to="/team" className="text-xs font-semibold text-brand-700 hover:underline">Alle ansehen</Link>}>
      <ul className="divide-y divide-slate-100" data-testid="team-teaser">
        {posts.map((p) => (
          <li key={p.id} className="flex flex-wrap items-baseline gap-x-2 py-1.5 text-sm">
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">{p.team}</span>
            <span className="min-w-0 flex-1 break-words font-semibold text-slate-900">{p.title}</span>
            <span className="text-xs text-slate-600">{TEAM_KIND_LABEL[p.kind]} · {fmtDate(p.date)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function TeamTile() {
  const all = useStore((s) => s.teamPosts);
  const [open, setOpen] = useState(false);
  const posts = sortPosts(all ?? []).slice(0, 8);
  const fresh = freshCount(all ?? [], todayISO());
  const on = useStore((s) => featureOn(s.features, 'team'));
  if (!on || !posts.length) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="relative flex h-12 items-center gap-2 rounded-xl bg-neutral-800 px-4 text-base font-bold text-white" data-testid="karten-team" title="Team-Board: Beiträge und Erfolge des Teams" aria-label="Team-Board öffnen">
        <LuTrophy size={22} aria-hidden /><span className="hidden md:inline">Team-Board</span>
        {fresh > 0 && <span className="rounded-full bg-amber-400 px-2 py-0.5 text-xs font-black text-neutral-950" aria-label={`${fresh} neue Beiträge`} title={`${fresh} neue Beiträge`}>{fresh}</span>}
      </button>
      {open && (
        <Dialog label="Team-Board" onClose={() => setOpen(false)} wide>
          <div className="mb-3 flex items-center gap-3 text-slate-900">
            <h2 className="flex flex-1 items-center gap-2 pr-10 text-2xl font-black"><LuTrophy aria-hidden className="text-amber-500" />Team-Board</h2>
          </div>
          <ul className="space-y-3 text-slate-900" data-testid="team-tablet-list">
            {posts.map((p) => (
              <li key={p.id} className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4">
                <p className="text-base font-bold">{p.team} · {TEAM_KIND_LABEL[p.kind]}</p>
                <p className="break-words text-xl font-black">{p.title}</p>
                {p.body && <p className="mt-1 whitespace-pre-wrap break-words text-base">{p.body}</p>}
                <p className="mt-1 text-sm text-slate-700">{fmtDate(p.date)}</p>
              </li>
            ))}
          </ul>
        </Dialog>
      )}
    </>
  );
}
