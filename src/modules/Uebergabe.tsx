// Werkzeug „Schichtübergabe / Logbuch“ (AP 5f): digitales „Rotes Buch“ je Arbeitsplatz oder Shopfloor-Bereich und Schicht.
// Übersicht: laufende Schicht, „wartet auf Übernahme“, Kacheln je Arbeitsplatz/Bereich, Logbuch. Bereichsansicht (Tablet, große Flächen):
// Übernahme der Vorschicht (andere Person; allein nur mit Begründung), offene Punkte früherer Schichten schließen, Punkte der eigenen
// Schicht mit Foto und Verweis, Ampel + Zusammenfassung und „Übergeben“. Nichts wird gelöscht; alles im Audit-Trail je Übergabe.
'use client';
import { featureOn } from '../lib/featureLogic';
import { fmtRemind, notifyOf } from '../lib/notifyLogic';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  LuArrowRightLeft, LuCamera, LuCheck, LuCircleAlert, LuHistory, LuInfo, LuLink, LuListTodo, LuNotebookPen, LuPackage, LuPlus,
  LuSearchCheck, LuShieldAlert, LuSparkles, LuTrash2, LuUserCheck,
} from 'react-icons/lu';
import { ToolFrame } from '../components/ToolFrame';
import { Btn, Card, Empty, Notice } from '../components/ui';
import { actH, canWriteHandover, handoverItemsOf, handoversOf, meNow, scopeLabel, shiftNow, type Res } from '../lib/handoverStore';
import {
  byNewest, carriedItems, currentOf, HANDOVER_KINDS, isOpenItem, isSamePerson, itemsOf, KIND_LABEL, STATUS_LABEL, suggestTraffic, TRAFFIC_LABEL, waitingForTake,
} from '../lib/handoverLogic';
import { activeShifts } from '../lib/shifts';
import { activeItems } from '../lib/picklists';
import { getFile } from '../lib/fileStore';
import { uebergabeCloud } from '../lib/cloudWrite';
import { go, Link } from '../lib/router';
import { useStore } from '../lib/store';
import { toast } from '../lib/toast';
import { cx, fmtDate, fmtDateTime } from '../lib/util';
import { plural } from '../lib/plural';
import type { AppState, HandoverItem, HandoverKind, HandoverScope, HandoverTraffic, ShiftHandover, Status } from '../types';

const STEPS: [string, string, string] = [
  'Das digitale „Rote Buch“: Was die nächste Schicht wissen muss – Störungen, Qualität, Sicherheit, Material – je Arbeitsplatz oder Shopfloor-Bereich, mit Foto statt Zettel.',
  'Arbeitsplatz oder Bereich antippen, Punkte der Schicht eintragen (Art, kurzer Text, Foto, „offen für die nächste Schicht“), am Schichtende Ampel wählen und übergeben. Die nächste Schicht übernimmt – eine andere Person, wer allein arbeitet, mit Begründung.',
  'Schichttag und Schicht kommen aus der Uhrzeit. Offene Punkte erscheinen in jeder folgenden Schicht, bis jemand sie mit Notiz schließt. Nach der Übergabe ist sie gesperrt, nach der Übernahme unveränderlich – alles im Audit-Trail.',
];
const res = (r: Res) => { if (r.msg) toast(r.msg, r.ok ? 'ok' : 'warn'); return r.ok; };
const KIND_ICON: Record<HandoverKind, ReactNode> = { stoerung: <LuCircleAlert />, qualitaet: <LuSearchCheck />, sicherheit: <LuShieldAlert />, material: <LuPackage />, info: <LuInfo />, aufgabe: <LuListTodo /> };
const KIND_CLS: Record<HandoverKind, string> = {
  stoerung: 'bg-rust-100 text-rust-900', qualitaet: 'bg-amber-100 text-amber-900', sicherheit: 'bg-red-100 text-red-900',
  material: 'bg-sky-100 text-sky-900', info: 'bg-slate-100 text-slate-800', aufgabe: 'bg-violet-100 text-violet-900',
};
const TRAFFIC_CLS: Record<HandoverTraffic, string> = { gruen: 'bg-emerald-500', gelb: 'bg-amber-400', rot: 'bg-red-600' };
const TRAFFIC_WORD: Record<HandoverTraffic, string> = { gruen: 'Grün', gelb: 'Gelb', rot: 'Rot' };
const hm = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' }) : '');
const scopePath = (scope: HandoverScope, refId: string) => `/uebergabe/${scope === 'arbeitsplatz' ? 'a' : 'b'}/${encodeURIComponent(refId)}`;
const statusOf = (h?: ShiftHandover): Status => (!h ? 'offen' : h.status === 'offen' ? 'in_arbeit' : h.status === 'uebergeben' ? 'in_pruefung' : 'freigegeben');
const Dot = ({ t, big }: { t: HandoverTraffic; big?: boolean }) => <span className={cx('inline-block shrink-0 rounded-full', big ? 'h-4 w-4' : 'h-2.5 w-2.5', TRAFFIC_CLS[t])} title={TRAFFIC_LABEL[t]} data-traffic={t} />;
const linkTo = (l: NonNullable<HandoverItem['link']>) => (l.type === 'defect' ? `/fehler/${l.id}` : l.type === 'sfm' ? `/sfm/${l.id}` : `/anlagen/${l.id}`);

export function UebergabePage({ param, sub }: { param?: string; sub?: string }) {
  if ((param === 'a' || param === 'b') && sub) return <ScopeView key={param + sub} scope={param === 'a' ? 'arbeitsplatz' : 'bereich'} refId={decodeURIComponent(sub)} />;
  return <Overview />;
}

// ---------------------------------------------------------------- Übersicht
function Overview() {
  const s = useStore((x) => x);
  const { day, shift } = shiftNow(s);
  const list = handoversOf(s); const items = handoverItemsOf(s);
  const wait = waitingForTake(list);
  const [onlyRed, setOnlyRed] = useState(false);
  const sorted = useMemo(() => [...list].sort(byNewest(activeShifts(s))), [list, s]);
  const log = sorted.filter((h) => !onlyRed || h.traffic !== 'gruen').slice(0, 40);
  const wps = (s.workplaces ?? []).filter((w) => w.active).sort((a, b) => a.team.localeCompare(b.team, 'de') || a.name.localeCompare(b.name, 'de'));
  const teams = [...new Set(wps.map((w) => w.team || 'ohne Team'))];
  // Mit Supabase prüft der Server die Bereiche gegen die gespeicherte Auswahlliste – ungespeicherte Standardwerte gibt es dort nicht
  const areasMissing = !!uebergabeCloud() && !s.picklists?.sfmBereiche?.length;
  const areas = areasMissing ? [] : activeItems('sfmBereiche', s);
  const openAll = items.filter(isOpenItem).length;
  return (
    <ToolFrame title="Schichtübergabe" icon={<LuNotebookPen />} subtitle={`Logbuch je Arbeitsplatz oder Shopfloor-Bereich · laufende Schicht: ${shift.name}, ${fmtDate(day)}`} steps={STEPS}
      status={wait.length ? 'in_pruefung' : openAll ? 'in_arbeit' : 'freigegeben'}
      statusLabel={wait.length ? `${wait.length} warten auf Übernahme` : openAll ? plural(openAll, 'offener Punkt', 'offene Punkte') : 'Nichts offen'}
      ai={<Assistant s={s} />}>
      {wait.length > 0 && (
        <Card title="Wartet auf Übernahme" icon={<LuArrowRightLeft />}>
          <ul className="divide-y divide-slate-100" data-testid="ho-waiting">
            {wait.map((h) => (
              <li key={h.id}><Link to={scopePath(h.scope, h.refId)} className="flex items-center gap-3 py-2.5 text-sm hover:bg-slate-50">
                <Dot t={h.traffic} big /><b className="min-w-0 flex-1 truncate">{h.scopeName}</b>
                <span className="text-xs text-slate-500">{h.shiftName} {fmtDate(h.day)} · übergeben {hm(h.handedAt)} von {h.handedBy}</span>
              </Link></li>
            ))}
          </ul>
        </Card>
      )}
      <Card title="Arbeitsplatz oder Bereich wählen" icon={<LuNotebookPen />}>
        {!wps.length && !areas.length && <Empty>Noch keine Arbeitsplätze (Dokumente → Arbeitsplätze) und keine Shopfloor-Bereiche (Auswahllisten) angelegt.</Empty>}
        {teams.map((t) => (
          <div key={t} className="mb-4">
            <div className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Arbeitsplätze · {t}</div>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {wps.filter((w) => (w.team || 'ohne Team') === t).map((w) => <Tile key={w.id} s={s} scope="arbeitsplatz" refId={w.id} name={w.name} day={day} shift={shift.code} />)}
            </div>
          </div>
        ))}
        {areasMissing && <Notice kind="info">Übergaben je Shopfloor-Bereich: Die Auswahlliste „Shopfloor-Bereiche“ ist für eure Firma noch nicht gespeichert. <Link to="/auswahllisten" className="font-semibold underline">Auswahllisten öffnen</Link> und einmal speichern – danach erscheinen die Bereiche hier.</Notice>}
        {areas.length > 0 && (
          <div>
            <div className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Shopfloor-Bereiche</div>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {areas.map((a) => <Tile key={a.id} s={s} scope="bereich" refId={a.id} name={a.label} day={day} shift={shift.code} />)}
            </div>
          </div>
        )}
      </Card>
      <Card title="Logbuch" icon={<LuHistory />} right={<label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={onlyRed} onChange={(e) => setOnlyRed(e.target.checked)} /> nur gelb/rot</label>}>
        {!log.length ? <Empty>Noch keine Übergaben.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-sm" data-testid="ho-log">
            <thead><tr className="text-left text-xs text-slate-500"><th className="py-1 pr-2">Schicht</th><th className="pr-2">Arbeitsplatz / Bereich</th><th className="pr-2">Status</th><th className="pr-2">Punkte</th><th>Übergeben → übernommen</th></tr></thead>
            <tbody>{log.map((h) => {
              const n = itemsOf(items, h.id); const o = n.filter(isOpenItem).length;
              return (
                <tr key={h.id} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50" onClick={() => go(scopePath(h.scope, h.refId))}>
                  <td className="whitespace-nowrap py-1.5 pr-2">{fmtDate(h.day)} · {h.shiftName}</td>
                  <td className="pr-2 font-semibold">{h.scopeName}</td>
                  <td className="whitespace-nowrap pr-2">{h.status !== 'offen' && <Dot t={h.traffic} />} <span className="text-xs">{STATUS_LABEL[h.status]}</span></td>
                  <td className="pr-2 text-xs">{n.length}{o ? <span className="ml-1 font-bold text-amber-700">({o} offen)</span> : null}</td>
                  <td className="text-xs text-slate-600">{h.handedBy || '–'}{h.takenBy ? ` → ${h.takenBy}${h.alone ? ' (allein)' : ''}` : ''}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
      </Card>
    </ToolFrame>
  );
}

function Tile({ s, scope, refId, name, day, shift }: { s: AppState; scope: HandoverScope; refId: string; name: string; day: string; shift: string }) {
  const list = handoversOf(s).filter((h) => h.scope === scope && h.refId === refId);
  const cur = currentOf(list, scope, refId, day, shift);
  const last = [...list].sort(byNewest(activeShifts(s))).find((h) => h.status !== 'offen');
  const open = carriedItems(list, handoverItemsOf(s), { id: '', scope, refId }).length;
  const waiting = list.some((h) => h.status === 'uebergeben');
  return (
    <Link to={scopePath(scope, refId)} className={cx('flex min-h-[84px] flex-col justify-between rounded-xl border p-3 transition hover:border-brand-500 hover:shadow-sm', waiting ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-white')} data-testid="ho-tile">
      <div className="flex items-start gap-2">{last && <Dot t={last.traffic} big />}<b className="text-base leading-tight">{name}</b></div>
      <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
        <span className={cx('rounded px-1.5 py-0.5 font-semibold', cur ? 'bg-brand-50 text-brand-800' : 'bg-slate-100 text-slate-600')}>{cur ? STATUS_LABEL[cur.status].split(' –')[0] : 'Diese Schicht: noch nichts'}</span>
        {waiting && <span className="rounded bg-amber-200 px-1.5 py-0.5 font-bold text-amber-900">Übernahme offen</span>}
        {open > 0 && <span className="rounded bg-rust-100 px-1.5 py-0.5 font-bold text-rust-900">{open} offen</span>}
      </div>
    </Link>
  );
}

function Assistant({ s }: { s: AppState }) {
  const items = handoverItemsOf(s); const list = handoversOf(s);
  const safety = items.filter((i) => isOpenItem(i) && i.kind === 'sicherheit');
  const old = items.filter((i) => isOpenItem(i) && i.createdAt < new Date(Date.now() - 3 * 864e5).toISOString());
  const remind = notifyOf(s.notify).handoverRemindMin;   // Erinnerungsfrist der Firma (Verwaltung → Benachrichtigungen)
  const late = list.filter((h) => h.status === 'uebergeben' && (h.handedAt ?? '') < new Date(Date.now() - remind * 6e4).toISOString());
  const alone = list.filter((h) => h.alone && h.takenAt && h.takenAt > new Date(Date.now() - 30 * 864e5).toISOString()).length;
  return (
    <Card tone="ai" title="Hinweise" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600">regelbasiert</span>}>
      <ul className="space-y-2 text-xs" data-testid="ho-ai">
        {safety.length > 0 && <li className="text-red-800"><b>{safety.length} offene Sicherheitspunkte</b> – vor Schichtbeginn klären, ggf. als Fehlermeldung oder Shopfloor-Punkt eskalieren.</li>}
        {old.length > 0 && <li className="text-amber-800"><b>{old.length} Punkte</b> sind seit über 3 Tagen offen – ins Shopfloor-Meeting mitnehmen.</li>}
        {late.length > 0 && <li><b>{late.length} Übergaben</b> warten seit über {fmtRemind(remind)} auf Übernahme – die Empfänger sind benachrichtigt (Glocke{notifyOf(s.notify).mail ? ', Mail über n8n' : ''}).</li>}
        {alone > 0 && <li>{alone}× in den letzten 30 Tagen allein in der Schicht übernommen – Besetzung prüfen.</li>}
        {!safety.length && !old.length && !late.length && <li>Keine Auffälligkeiten.</li>}
        <li className="text-slate-500">Die Ampel schlägt das System aus den offenen Punkten vor – entscheiden tut die Person, die übergibt.</li>
      </ul>
    </Card>
  );
}

// ---------------------------------------------------------------- Bereichsansicht (Tablet)
function ScopeView({ scope, refId }: { scope: HandoverScope; refId: string }) {
  const s = useStore((x) => x);
  const { day, shift } = shiftNow(s);
  const all = handoversOf(s); const items = handoverItemsOf(s);
  const list = useMemo(() => all.filter((h) => h.scope === scope && h.refId === refId).sort(byNewest(activeShifts(s))), [all, scope, refId, s]);
  const cur = currentOf(list, scope, refId, day, shift.code);
  const name = scopeLabel(scope, refId, s) || list[0]?.scopeName || '';
  // Übergaben, die auf Übernahme warten – auch die eigene Schicht (die nächste Schicht kann früher anfangen)
  const waiting = list.filter((h) => h.status === 'uebergeben');
  // offene Punkte früherer Schichten – ohne die Übergaben, die noch auf Übernahme warten (die zeigt die Übernahme-Karte)
  const carried = carriedItems(list, items, cur ?? { id: '', scope, refId }).filter((i) => !waiting.some((w) => w.id === i.handoverId));
  const history = list.filter((h) => h.id !== cur?.id && h.status !== 'uebergeben').slice(0, 12);
  const write = canWriteHandover();
  const [busy, setBusy] = useState(false);
  if (!name) return <Empty>Arbeitsplatz bzw. Bereich nicht gefunden. <Link to="/uebergabe" className="font-semibold text-brand-700">Zur Übersicht</Link></Empty>;
  const start = async () => { setBusy(true); res(await actH.open(scope, refId)); setBusy(false); };
  return (
    <ToolFrame title={name} icon={<LuNotebookPen />} back={{ to: '/uebergabe', label: 'Schichtübergabe' }}
      subtitle={`${scope === 'arbeitsplatz' ? 'Arbeitsplatz' : 'Shopfloor-Bereich'} · laufende Schicht: ${shift.name}, ${fmtDate(day)}`} steps={STEPS}
      status={statusOf(cur)} statusLabel={cur ? STATUS_LABEL[cur.status] : 'Diese Schicht noch nicht begonnen'}
      ai={<ScopeAssistant cur={cur} items={items} carried={carried} />} audit={cur ? { type: 'uebergabe', id: cur.id } : waiting[0] ? { type: 'uebergabe', id: waiting[0].id } : undefined}>
      {waiting.map((h) => <TakeCard key={h.id} h={h} items={items} />)}
      {carried.length > 0 && (
        <Card title={`Offen aus früheren Schichten (${carried.length})`} icon={<LuCircleAlert className="text-rust-600" />}>
          <ul className="space-y-2" data-testid="ho-carried">{carried.map((i) => <ItemRow key={i.id} i={i} from={list.find((h) => h.id === i.handoverId)} closable={write} />)}</ul>
        </Card>
      )}
      {!cur ? (
        <Card title={`Diese Schicht: ${shift.name}, ${fmtDate(day)}`} icon={<LuNotebookPen />}>
          {write ? <Btn icon={<LuPlus />} onClick={start} disabled={busy} className="min-h-[56px] w-full text-base" data-testid="ho-start">Übergabe für diese Schicht beginnen</Btn>
            : <Notice kind="info">Noch keine Übergabe in dieser Schicht. Eintragen dürfen alle außer Lesern.</Notice>}
        </Card>
      ) : cur.status !== 'uebergeben' && <CurrentCard h={cur} items={items} suggested={suggestTraffic([...itemsOf(items, cur.id), ...carried])} />}
      {history.length > 0 && (
        <Card title="Verlauf" icon={<LuHistory />}>
          <ul className="space-y-3" data-testid="ho-history">{history.map((h) => (
            <li key={h.id} className="rounded-lg border border-slate-200 p-2.5 text-sm">
              <div className="flex flex-wrap items-center gap-2"><Dot t={h.traffic} /><b>{h.shiftName} {fmtDate(h.day)}</b><span className="text-xs text-slate-500">{STATUS_LABEL[h.status]}{h.handedBy ? ` · ${h.handedBy} ${hm(h.handedAt)}` : ''}{h.takenBy ? ` → ${h.takenBy} ${hm(h.takenAt)}${h.alone ? ' (allein)' : ''}` : ''}</span></div>
              {h.summary && <p className="mt-1 text-slate-700">„{h.summary}“</p>}
              <ul className="mt-1 space-y-1">{itemsOf(items, h.id).map((i) => <ItemRow key={i.id} i={i} compact />)}</ul>
            </li>
          ))}</ul>
        </Card>
      )}
    </ToolFrame>
  );
}

function ScopeAssistant({ cur, items, carried }: { cur?: ShiftHandover; items: HandoverItem[]; carried: HandoverItem[] }) {
  const mine = cur ? itemsOf(items, cur.id) : [];
  const sug = suggestTraffic([...mine, ...carried]);
  return (
    <Card tone="ai" title="KI-Assistent" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600">Entwurf</span>}>
      <ul className="space-y-2 text-xs" data-testid="ho-scope-ai">
        <li>Ampel-Vorschlag: <b>{TRAFFIC_WORD[sug]}</b> – {sug === 'rot' ? 'offener Sicherheitspunkt' : sug === 'gelb' ? 'offene Störung oder Qualitätsthema' : 'keine offenen Störungen'}. Übernommen wird er erst mit „Übergeben“.</li>
        {cur?.status === 'offen' && !mine.length && <li>Noch keine Punkte – auch „alles normal, 480 Teile“ als Info hilft der nächsten Schicht.</li>}
        {mine.some((i) => i.kind === 'stoerung' && !i.link) && <li>Störung ohne Verweis – bei längerem Stillstand die Anlage verknüpfen oder einen Defekt in „Anlagen“ melden.</li>}
        {mine.some((i) => i.kind === 'qualitaet' && !i.link) && <li>Qualitätsthema ohne Fehlermeldung – bei gesperrten Teilen eine Fehlermeldung anlegen und verknüpfen.</li>}
      </ul>
    </Card>
  );
}

function TakeCard({ h, items }: { h: ShiftHandover; items: HandoverItem[] }) {
  const me = meNow();
  const self = !!isSamePerson(h, me);
  const [note, setNote] = useState(''); const [alone, setAlone] = useState(false); const [why, setWhy] = useState(''); const [busy, setBusy] = useState(false);
  const write = canWriteHandover();
  const take = async () => { setBusy(true); res(await actH.take(h.id, note, alone, why)); setBusy(false); };
  return (
    <Card title={`Übernahme: ${h.shiftName} ${fmtDate(h.day)}`} icon={<LuArrowRightLeft />} className="border-amber-300 bg-amber-50">
      <div className="space-y-3" data-testid="ho-take">
        <div className="flex items-center gap-2 text-sm"><Dot t={h.traffic} big /><b>{TRAFFIC_LABEL[h.traffic]}</b><span className="text-xs text-slate-600">übergeben von {h.handedBy} um {hm(h.handedAt)}</span></div>
        {h.summary && <p className="rounded-lg bg-white p-2 text-sm">„{h.summary}“</p>}
        <ul className="space-y-1.5">{itemsOf(items, h.id).map((i) => <ItemRow key={i.id} i={i} closable={write} />)}</ul>
        {write && <>
          <input className="w-full rounded-lg border border-slate-300 px-3 py-3 text-base" placeholder="Notiz zur Übernahme (optional)" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          {self && (
            <div className="rounded-lg border border-amber-300 bg-white p-3 text-sm">
              <p className="mb-2 font-semibold text-amber-900">Du hast diese Übergabe selbst übergeben. Übernehmen muss eine andere Person – außer du arbeitest allein in der Schicht.</p>
              <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={alone} onChange={(e) => setAlone(e.target.checked)} data-testid="ho-alone" /> Ich arbeite allein in der Schicht</label>
              {alone && <input className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5" placeholder="Begründung (mind. 10 Zeichen), z. B. Spätschicht nur einfach besetzt" value={why} maxLength={300} onChange={(e) => setWhy(e.target.value)} data-testid="ho-alone-reason" />}
            </div>
          )}
          <Btn icon={<LuUserCheck />} onClick={take} disabled={busy || (self && (!alone || why.trim().length < 10))} className="min-h-[56px] w-full text-base" data-testid="ho-take-btn">Gelesen und übernommen</Btn>
        </>}
      </div>
    </Card>
  );
}

function CurrentCard({ h, items, suggested }: { h: ShiftHandover; items: HandoverItem[]; suggested: HandoverTraffic }) {
  const mine = itemsOf(items, h.id);
  const edit = h.status === 'offen' && canWriteHandover();
  return (
    <Card title={`Diese Schicht: ${h.shiftName}, ${fmtDate(h.day)}`} icon={<LuNotebookPen />} right={<span className="text-xs text-slate-500">{STATUS_LABEL[h.status]}</span>}>
      <div className="space-y-4">
        {mine.length ? <ul className="space-y-2" data-testid="ho-items">{mine.map((i) => <ItemRow key={i.id} i={i} editable={edit} closable={canWriteHandover()} />)}</ul>
          : <p className="text-sm text-slate-500">Noch keine Punkte in dieser Schicht.</p>}
        {edit && <AddItem h={h} />}
        {edit && <SubmitBox h={h} suggested={suggested} />}
        {h.status === 'uebernommen' && <Notice kind="ok">Übernommen von {h.takenBy} um {hm(h.takenAt)}{h.alone ? ` (allein in der Schicht: „${h.aloneReason}“)` : ''}{h.takeNote ? ` – „${h.takeNote}“` : ''}.</Notice>}
      </div>
    </Card>
  );
}

function AddItem({ h }: { h: ShiftHandover }) {
  const s = useStore((x) => x);
  const [kind, setKind] = useState<HandoverKind | ''>(''); const [text, setText] = useState(''); const [open, setOpen] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null); const [link, setLink] = useState(''); const [busy, setBusy] = useState(false);
  const links = useMemo(() => {
    const d = !featureOn(s.features, 'fehler') ? [] : s.defects.filter((x) => x.status !== 'freigegeben').slice(0, 40).map((x) => ({ v: `defect|${x.id}`, label: `${x.nr} · ${x.errorType || x.description.slice(0, 40)}` }));
    const p = !featureOn(s.features, 'sfm') ? [] : s.sfmPoints.filter((x) => !x.closedAt).slice(0, 40).map((x) => ({ v: `sfm|${x.id}`, label: `${x.nr} · ${x.title}` }));
    const a = !featureOn(s.features, 'anlagen') ? [] : (s.assets ?? []).filter((x) => x.active && x.kind === 'maschine').map((x) => ({ v: `asset|${x.id}`, label: `${x.nr} · ${x.name}` }));
    return { d, p, a };
  }, [s.defects, s.sfmPoints, s.assets, s.features]);
  const save = async () => {
    if (!kind) { toast('Bitte zuerst die Art antippen.', 'warn'); return; }
    const [t, id] = link.split('|');
    const all = [...links.d, ...links.p, ...links.a];
    const l = link ? { type: t as 'defect' | 'sfm' | 'asset', id, label: all.find((x) => x.v === link)?.label.slice(0, 120) ?? '' } : undefined;
    setBusy(true);
    const r = await actH.addItem(h.id, { kind, text, open, ...(l ? { link: l } : {}) }, photo ?? undefined);
    setBusy(false);
    if (res(r)) { setKind(''); setText(''); setOpen(false); setPhoto(null); setLink(''); }
  };
  return (
    <div className="rounded-xl border border-dashed border-slate-300 p-3" data-testid="ho-add">
      <div className="mb-2 text-sm font-semibold">Punkt eintragen</div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {HANDOVER_KINDS.map((k) => (
          <button key={k.key} type="button" title={k.hint} onClick={() => { setKind(k.key); if (k.key === 'stoerung' || k.key === 'sicherheit' || k.key === 'aufgabe') setOpen(true); }}
            className={cx('flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-lg border text-xs font-semibold', kind === k.key ? cx('border-transparent ring-2 ring-brand-600', KIND_CLS[k.key]) : 'border-slate-200 bg-white text-slate-700')} data-kind={k.key}>
            <span className="text-xl">{KIND_ICON[k.key]}</span>{k.label}
          </button>
        ))}
      </div>
      <textarea className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-base" rows={2} maxLength={500} placeholder={kind ? HANDOVER_KINDS.find((k) => k.key === kind)?.hint : 'Kurz beschreiben, was die nächste Schicht wissen muss'} value={text} onChange={(e) => setText(e.target.value)} data-testid="ho-text" />
      <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
        <label className="flex min-h-[44px] items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={open} onChange={(e) => setOpen(e.target.checked)} data-testid="ho-open" /> Offen für die nächste Schicht</label>
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3"><LuCamera /> {photo ? photo.name.slice(0, 24) : 'Foto'}
          <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} data-testid="ho-photo" /></label>
        <select aria-label="Verweis" value={link} onChange={(e) => setLink(e.target.value)} className="min-h-[44px] max-w-full rounded-lg border border-slate-300 px-2 text-sm" data-testid="ho-link">
          <option value="">Verweis (optional)</option>
          {links.d.length > 0 && <optgroup label="Fehlermeldungen">{links.d.map((x) => <option key={x.v} value={x.v}>{x.label}</option>)}</optgroup>}
          {links.p.length > 0 && <optgroup label="Shopfloor-Punkte">{links.p.map((x) => <option key={x.v} value={x.v}>{x.label}</option>)}</optgroup>}
          {links.a.length > 0 && <optgroup label="Anlagen">{links.a.map((x) => <option key={x.v} value={x.v}>{x.label}</option>)}</optgroup>}
        </select>
        <Btn icon={<LuPlus />} onClick={save} disabled={busy} className="ml-auto min-h-[44px]" data-testid="ho-add-btn">Eintragen</Btn>
      </div>
    </div>
  );
}

function SubmitBox({ h, suggested }: { h: ShiftHandover; suggested: HandoverTraffic }) {
  const [t, setT] = useState<HandoverTraffic | null>(null); const [sum, setSum] = useState(''); const [busy, setBusy] = useState(false);
  const traffic = t ?? suggested;
  const submit = async () => { setBusy(true); res(await actH.submit(h.id, traffic, sum)); setBusy(false); };
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3" data-testid="ho-submit">
      <div className="mb-2 text-sm font-semibold">Schichtende: Ampel wählen und übergeben</div>
      <div className="grid grid-cols-3 gap-2">
        {(['gruen', 'gelb', 'rot'] as const).map((k) => (
          <button key={k} type="button" onClick={() => setT(k)} data-traffic-btn={k}
            className={cx('flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-lg border-2 bg-white text-sm font-bold', traffic === k ? 'border-brand-700' : 'border-transparent')}>
            <Dot t={k} big />{TRAFFIC_WORD[k]}{!t && k === suggested && <span className="text-xs font-normal text-slate-500">Vorschlag</span>}
          </button>
        ))}
      </div>
      <textarea className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-base" rows={2} maxLength={1000} placeholder={traffic === 'gruen' ? 'Zusammenfassung (optional)' : 'Was ist los? (Pflicht bei gelb/rot)'} value={sum} onChange={(e) => setSum(e.target.value)} data-testid="ho-summary" />
      <Btn icon={<LuArrowRightLeft />} onClick={submit} disabled={busy} className="mt-2 min-h-[56px] w-full text-base" data-testid="ho-submit-btn">Übergeben</Btn>
    </div>
  );
}

function ItemRow({ i, from, editable, closable, compact }: { i: HandoverItem; from?: ShiftHandover; editable?: boolean; closable?: boolean; compact?: boolean }) {
  const [closing, setClosing] = useState(false); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false);
  const close = async () => { setBusy(true); if (res(await actH.closeItem(i.id, note))) setClosing(false); setBusy(false); };
  return (
    <li className={cx('rounded-lg border border-slate-200 bg-white', compact ? 'p-1.5 text-xs' : 'p-2.5 text-sm', i.closedAt && 'opacity-70')} data-testid="ho-item">
      <div className="flex items-start gap-2">
        <span className={cx('inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-xs font-bold', KIND_CLS[i.kind])}>{KIND_ICON[i.kind]} {KIND_LABEL[i.kind]}</span>
        <div className="min-w-0 flex-1">
          <div className="whitespace-pre-wrap break-words">{i.text}</div>
          <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-500">
            <span>{i.by} · {fmtDateTime(i.createdAt)}{from ? ` · ${from.shiftName} ${fmtDate(from.day)}` : ''}</span>
            {i.open && !i.closedAt && <span className="font-bold text-rust-700">offen für die nächste Schicht</span>}
            {i.closedAt && <span className="font-semibold text-emerald-700"><LuCheck className="inline" /> geschlossen von {i.closedBy} ({fmtDateTime(i.closedAt)}): „{i.closeNote}“</span>}
            {i.link && <Link to={linkTo(i.link)} className="font-semibold text-brand-700 hover:underline"><LuLink className="inline" /> {i.link.label}</Link>}
          </div>
        </div>
        {i.photoKey && <HandoverPhoto k={i.photoKey} small={compact} />}
        {editable && <button type="button" title="Punkt entfernen" className="rounded p-2 text-slate-400 hover:bg-red-50 hover:text-red-700" onClick={async () => { res(await actH.removeItem(i.id)); }} data-testid="ho-remove"><LuTrash2 /></button>}
      </div>
      {closable && isOpenItem(i) && (closing ? (
        <div className="mt-2 flex gap-2">
          <input autoFocus className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2.5" placeholder="Was wurde erledigt?" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} data-testid="ho-close-note" />
          <Btn icon={<LuCheck />} onClick={close} disabled={busy} data-testid="ho-close-ok">Schließen</Btn>
        </div>
      ) : <Btn variant="secondary" small icon={<LuCheck />} className="mt-2" onClick={() => setClosing(true)} data-testid="ho-close">Erledigt – schließen</Btn>)}
    </li>
  );
}

function HandoverPhoto({ k, small }: { k: string; small?: boolean }) {
  const [url, setUrl] = useState<string | null>(null); const [big, setBig] = useState(false);
  useEffect(() => {
    let u: string | null = null; let live = true;
    void getFile(k).then((b) => { if (b && live) { u = URL.createObjectURL(b); setUrl(u); } }).catch(() => undefined);
    return () => { live = false; if (u) URL.revokeObjectURL(u); };
  }, [k]);
  if (!url) return <span className={cx('grid shrink-0 place-items-center rounded bg-slate-100 text-slate-400', small ? 'h-8 w-8' : 'h-14 w-14')}><LuCamera /></span>;
  return (
    <>
      <button type="button" onClick={() => setBig(true)} className="shrink-0" title="Foto vergrößern"><img src={url} alt="Foto zum Punkt" className={cx('rounded object-cover', small ? 'h-8 w-8' : 'h-14 w-14')} data-testid="ho-photo-img" /></button>
      {big && <div className="fixed inset-0 z-50 grid place-items-center bg-black/80 p-4" onClick={() => setBig(false)} role="dialog" aria-label="Foto"><img src={url} alt="Foto zum Punkt" className="max-h-full max-w-full rounded" /></div>}
    </>
  );
}

// =====================================================================================================
/** Kachel in der Werker-Ansicht am Arbeitsplatz (AP 5i): Stand der Übergabe dieser Schicht und offene Punkte, ein Tipp öffnet die Übergabe */
export function HandoverTile({ machine }: { machine: string }) {
  const s = useStore((x) => x);
  const wp = (s.workplaces ?? []).find((w) => w.active && w.name.trim() === machine.trim());
  if (!wp) return null;
  const { day, shift } = shiftNow(s);
  const list = handoversOf(s);
  const h = currentOf(list, 'arbeitsplatz', wp.id, day, shift.code);
  const waiting = list.filter((x) => x.scope === 'arbeitsplatz' && x.refId === wp.id && x.status === 'uebergeben' && x.id !== h?.id);
  const open = carriedItems(list, handoverItemsOf(s), { id: h?.id ?? '-', scope: 'arbeitsplatz', refId: wp.id }).length;
  const label = waiting.length ? 'Vorschicht wartet auf Übernahme' : h ? STATUS_LABEL[h.status] : `${/schicht/i.test(shift.name) ? shift.name : shift.name + 'schicht'}: noch nicht begonnen`;
  const tone = waiting.length ? 'bg-amber-400 text-neutral-950' : h?.status === 'uebernommen' ? 'bg-emerald-600 text-white' : 'bg-neutral-800 text-white';
  return (
    <Link to={`/uebergabe/a/${encodeURIComponent(wp.id)}`} className={`relative flex h-12 items-center gap-2 rounded-xl px-4 text-base font-bold ${tone}`} data-testid="karten-handover" data-state={waiting.length ? 'wartet' : h?.status ?? 'keine'}>
      <LuNotebookPen size={22} aria-hidden /><span className="hidden lg:inline">Übergabe · </span><span className="max-w-[14rem] truncate">{label}</span>
      {open > 0 && <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-black text-white" aria-label={plural(open, 'offener Punkt', 'offene Punkte')}>{open} offen</span>}
    </Link>
  );
}
