// Paket 2.2: Brücke FMEA ↔ Prüfkarte ↔ Maßprotokoll – Anzeige und Bedienung (Logik in lib/bridgeLogic.ts).
import { useMemo, useState } from 'react';
import { LuCheck, LuLink, LuShieldAlert, LuShieldCheck, LuUnlink } from 'react-icons/lu';
import type { Dokument, DokRevision, FmeaDoc, FmeaRow, MassProtokoll } from '../types';
import { act, useStore } from '../lib/store';
import { actD } from '../lib/dokStore';
import { actP } from '../lib/pruefStore';
import { Link } from '../lib/router';
import { cx } from '../lib/util';
import { AP_CLASS, AP_LABEL, ruleOfDoc, rowAp } from '../lib/fmeaLogic';
import { bridgeLinks, bridgeSummary, evidenceAction, evidenceOfRow, fieldEvidence, gapReasons, linksOfRow, planstand, recordStats } from '../lib/bridgeLogic';
import { validRev } from '../lib/dokLogic';
import { Btn, Card, Notice } from './ui';

const apChip = (ap: 'H' | 'M' | 'L') => <span className={cx('rounded-md px-1.5 py-0.5 text-[10px] font-extrabold', AP_CLASS[ap])} title={`Aufgabenpriorität ${AP_LABEL[ap]}`}>AP {ap}</span>;
/** Eine Auswahlzeile je FMEA-Zeile: „PF-2026-001 / F-003 · Bohren – Bohrung zu tief (AP H)“ */
const rowOption = (r: FmeaRow, d: FmeaDoc) => `${d.nr} / ${r.nr} · ${r.step || '–'} – ${r.failureMode || 'ohne Fehlerart'} (AP ${rowAp({ ...r, ruleVersion: ruleOfDoc(d) })})`;

function useBridge() {
  const dokumente = useStore((s) => s.dokumente);
  const fmeaDocs = useStore((s) => s.fmeaDocs);
  const fmea = useStore((s) => s.fmea);
  return useMemo(() => ({ dokumente, fmeaDocs, fmea, links: bridgeLinks(dokumente) }), [dokumente, fmeaDocs, fmea]);
}

// ===== Prüfkarte: abgesicherte FMEA-Zeilen als Chips, Planstand, Verknüpfen/Lösen =====
function MerkmalLinks({ d, r, mid, nr, name, edit }: { d: Dokument; r: DokRevision; mid: string; nr: number; name: string; edit: boolean }) {
  const { fmeaDocs, fmea } = useBridge();
  const m = r.card!.merkmale.find((x) => x.id === mid)!;
  const [pick, setPick] = useState('');
  const taken = new Set((m.fmea ?? []).map((l) => l.rowId));
  const options = fmea.filter((f) => !taken.has(f.id)).map((f) => ({ f, d: fmeaDocs.find((x) => x.id === f.docId) })).filter((x): x is { f: FmeaRow; d: FmeaDoc } => !!x.d);
  return (
    <li className="rounded-2xl border border-slate-200 bg-white p-3" data-testid={`pk-bridge-m${nr}`}>
      <div className="flex flex-wrap items-center gap-2 text-sm"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-xs font-black text-white">{nr}</span><b className="text-slate-900">{name || 'Prüfmerkmal'}</b>
        {!(m.fmea?.length) && <span className="text-xs text-slate-500">sichert keine FMEA-Zeile ab</span>}</div>
      {!!m.fmea?.length && (
        <ul className="mt-2 flex flex-wrap gap-2">
          {m.fmea.map((l) => {
            const row = fmea.find((x) => x.id === l.rowId); const doc = fmeaDocs.find((x) => x.id === l.docId);
            const ps = planstand(l, fmeaDocs, fmea); const stale = ps.state !== 'aktuell';
            return (
              <li key={l.rowId} data-testid="pk-fmea-chip" className={cx('inline-flex flex-wrap items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs', stale ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-slate-50')}>
                <Link to={`/fmea/${l.docId}/s5`} className="font-semibold text-brand-800 hover:underline" title={row ? `${row.step} – ${row.failureMode ?? ''}` : 'FMEA-Zeile'}>{l.label || row?.nr}</Link>
                {row && doc && apChip(rowAp({ ...row, ruleVersion: ruleOfDoc(doc) }))}
                <span className={cx('font-semibold', stale ? 'text-amber-900' : 'text-slate-600')} data-testid={stale ? 'pk-fmea-stale' : undefined}>{ps.text}</span>
                {edit && ps.state === 'veraltet' && <button type="button" onClick={() => actD.confirmFmeaLink(d.id, mid, l.rowId)} className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 font-semibold text-amber-900 ring-1 ring-amber-300 hover:bg-amber-100" aria-label={`Stand ${l.label} als geprüft bestätigen`}><LuCheck aria-hidden />Stand geprüft</button>}
                {edit && <button type="button" onClick={() => actD.unlinkFmea(d.id, mid, l.rowId)} aria-label={`Verweis auf ${l.label} lösen`} className="rounded-full p-0.5 text-slate-500 hover:bg-red-50 hover:text-red-700"><LuUnlink aria-hidden /></button>}
              </li>
            );
          })}
        </ul>
      )}
      {edit && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="block min-w-[220px] flex-1 text-[11px] font-semibold text-slate-600">FMEA-Zeile absichern
            <select aria-label={`FMEA-Zeile für Merkmal ${nr} wählen`} value={pick} onChange={(e) => setPick(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2 py-2 text-sm">
              <option value="">{options.length ? '– wählen –' : 'keine FMEA-Zeile vorhanden'}</option>
              {options.map((o) => <option key={o.f.id} value={o.f.id}>{rowOption(o.f, o.d)}</option>)}
            </select>
          </label>
          <Btn small icon={<LuLink />} disabled={!pick} data-testid="pk-fmea-link" onClick={() => { if (actD.linkFmea(d.id, mid, pick)) setPick(''); }}>Verknüpfen</Btn>
        </div>
      )}
    </li>
  );
}
export function CardBridge({ d, r, edit }: { d: Dokument; r: DokRevision; edit: boolean }) {
  const { fmeaDocs, fmea } = useBridge();
  const c = r.card;
  if (!c) return null;
  const all = c.merkmale.flatMap((m) => m.fmea ?? []);
  if (!edit && !all.length) return null;
  const stale = all.filter((l) => planstand(l, fmeaDocs, fmea).state !== 'aktuell');
  return (
    <Card title={<>Abgesichert aus der FMEA <span className="ml-1 text-xs font-normal text-slate-500">{all.length} Verweis{all.length === 1 ? '' : 'e'}</span></>} icon={<LuShieldCheck />}>
      {stale.length > 0 && <div className="mb-3"><Notice kind="warn"><b>FMEA aktualisiert – Prüfkarte prüfen.</b> {stale.length} Verweis{stale.length === 1 ? '' : 'e'} beruht auf einem älteren FMEA-Stand. {edit ? 'Karte gegen die neue FMEA-Revision prüfen und „Stand geprüft“ bestätigen.' : 'Für die Anpassung eine neue Revision der Karte starten.'}</Notice></div>}
      <p className="mb-2 text-xs text-slate-600">Welche FMEA-Zeilen sichert welches Prüfmerkmal ab? Der Verweis hält die FMEA-Revision fest, auf der er beruht, und ist mit der Freigabe der Karte unveränderlich.</p>
      <ul className="space-y-2">{c.merkmale.map((m, i) => <MerkmalLinks key={m.id} d={d} r={r} mid={m.id} nr={i + 1} name={m.merkmal} edit={edit} />)}</ul>
    </Card>
  );
}

// ===== FMEA: Streifen je Zeile (Prüfabsicherung und n.i.O.-Feldbeleg) =====
export function RowBridge({ f, doc, locked }: { f: FmeaRow; doc: FmeaDoc; locked: boolean }) {
  const { dokumente, fmeaDocs, fmea, links } = useBridge();
  const protocols = useStore((s) => s.protocols);
  const records = useStore((s) => s.pkRecords);
  const sources = useStore((s) => s.fmeaSources);
  const mine = linksOfRow(links, f.id);
  const valid = mine.filter((l) => l.state === 'gueltig');
  const need = gapReasons(f, ruleOfDoc(doc)).length > 0;
  const stat = recordStats(links, records, f.id);
  const ev = useMemo(() => evidenceOfRow(fieldEvidence(protocols, dokumente), f.id), [protocols, dokumente, f.id]);
  const tone = valid.length ? 'ok' : mine.length ? 'draft' : need ? 'gap' : 'none';
  const label = { ok: 'Prüfmerkmal vorhanden', draft: 'Prüfmerkmal nur im Entwurf der Karte', gap: 'Keine Prüfabsicherung', none: 'Kein Prüfmerkmal verknüpft' }[tone];
  return (
    <div className={cx('mt-3 rounded-2xl border px-3 py-2 text-xs', tone === 'ok' ? 'border-emerald-200 bg-emerald-50/60' : tone === 'gap' ? 'border-red-200 bg-red-50/60' : tone === 'draft' ? 'border-amber-200 bg-amber-50/60' : 'border-slate-200 bg-slate-50')} data-testid={`bridge-${f.nr}`} data-bridge={tone}>
      <div className="flex flex-wrap items-center gap-2">
        {tone === 'ok' ? <LuShieldCheck aria-hidden className="text-emerald-700" /> : <LuShieldAlert aria-hidden className={tone === 'gap' ? 'text-red-700' : 'text-slate-500'} />}
        <b className="text-slate-900">Entdeckung durch Prüfkarte:</b> <span className="font-semibold">{label}</span>
        {tone === 'gap' && <span className="text-red-800">– Priorität verlangt eine Prüfabsicherung</span>}
        {stat.total > 0 && <span className="text-slate-600">· Prüfungen an der Maschine: {stat.total}, n.i.O. {stat.nok}</span>}
      </div>
      {mine.length > 0 && (
        <ul className="mt-1.5 flex flex-wrap gap-2">
          {mine.map((l) => {
            const ps = planstand(l.link, fmeaDocs, fmea);
            return (
              <li key={`${l.cardDocId}${l.merkmalId}`} className="inline-flex flex-wrap items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1" data-testid="bridge-chip">
                <Link to={`/dokumente/${l.cardDocId}`} className="font-semibold text-brand-800 hover:underline">{l.cardNr} · Merkmal {l.merkmalNr} {l.merkmal}</Link>
                <span className="text-slate-600">Rev. {l.cardRev}{l.state === 'entwurf' ? ' (Entwurf)' : ''}</span>
                {ps.state !== 'aktuell' && <span className="font-semibold text-amber-900">{ps.text}</span>}
              </li>
            );
          })}
        </ul>
      )}
      {ev.map((e) => {
        const a = evidenceAction(e, doc, sources);
        return (
          <div key={e.protocolId} className="mt-1.5 flex flex-wrap items-center gap-2 rounded-xl bg-white px-2.5 py-1.5 ring-1 ring-red-200" data-testid="bridge-evidence">
            <b className="text-red-800">n.i.O.-Feldbeleg</b>
            <Link to={`/mass/${e.protocolId}`} className="font-semibold text-brand-800 hover:underline">{e.protocolNr}</Link>
            <span className="text-slate-700">Karte {e.cardNr} Rev. {e.cardRev} · {e.nok} Maß{e.nok === 1 ? '' : 'e'} n.i.O.{e.features.length ? `: ${e.features.join(', ')}` : ''}{e.match === 'karte' ? ' (Zuordnung über die Karte)' : ''}</span>
            {a.kind === 'verknuepft' && <span className="font-semibold text-emerald-800">als Quelle verknüpft</span>}
            {a.kind === 'verknuepfbar' && !locked && <Btn small variant="soft" icon={<LuLink />} data-testid="bridge-evidence-link" onClick={() => act.addFmeaSource(f.id, 'protocol', e.protocolId, `n.i.O.-Feldbeleg aus Karte ${e.cardNr}`)}>Als Quelle übernehmen</Btn>}
            {((a.kind === 'verknuepfbar' && locked) || a.kind === 'hinweis') && <span className="font-semibold text-amber-900" data-testid="bridge-evidence-hint">n.i.O.-Feldbeleg vorhanden – bei nächster Revision berücksichtigen</span>}
          </div>
        );
      })}
    </div>
  );
}

// ===== FMEA: Lücken-Liste „Risiko ohne Prüfabsicherung“ =====
export function GapList({ docId }: { docId: string }) {
  const dokumente = useStore((s) => s.dokumente);
  const fmeaDocs = useStore((s) => s.fmeaDocs);
  const fmea = useStore((s) => s.fmea);
  const { gaps, stale } = useMemo(() => bridgeSummary({ dokumente, fmeaDocs, fmea }, docId), [dokumente, fmeaDocs, fmea, docId]);
  const [all, setAll] = useState(false);
  const shown = all ? gaps : gaps.slice(0, 5);
  const staleCards = Array.from(new Map(stale.map((l) => [l.cardDocId, l])).values());
  return (
    <div className="space-y-2" data-testid="bridge-gaps">
      {gaps.length === 0
        ? <Notice kind="ok">Alle Zeilen mit hoher Priorität oder besonderer Pflicht sind durch ein Prüfmerkmal einer gültigen Prüfkarte abgesichert.</Notice>
        : (
          <div className="rounded-3xl border border-red-200 bg-red-50/50 p-3">
            <p className="flex items-center gap-2 text-sm font-bold text-red-900"><LuShieldAlert aria-hidden />Risiko ohne Prüfabsicherung ({gaps.length})</p>
            <p className="mb-2 text-xs text-slate-600">Hohe Priorität oder besondere Pflicht, aber kein Prüfmerkmal in einer gültigen Prüfkarte. Verknüpft wird in der Prüfkarte unter „Abgesichert aus der FMEA“.</p>
            <ul className="space-y-1.5">
              {shown.map((g) => (
                <li key={g.rowId} className="flex flex-wrap items-center gap-2 rounded-xl bg-white px-2.5 py-1.5 text-xs ring-1 ring-red-100" data-testid="bridge-gap">
                  <Link to={g.to} className="font-bold text-brand-800 hover:underline">{g.rowNr}</Link>
                  {apChip(g.ap)}
                  <span className="min-w-0 flex-1 truncate text-slate-800">{g.step} – {g.failureMode || 'ohne Fehlerart'}</span>
                  <span className="text-slate-600">{g.reasons.join(' · ')}</span>
                  {g.draftOnly && <span className="font-semibold text-amber-900">nur im Entwurf einer Karte</span>}
                </li>
              ))}
            </ul>
            {gaps.length > 5 && <button type="button" onClick={() => setAll(!all)} className="mt-2 text-xs font-semibold text-brand-700 hover:underline">{all ? 'Weniger anzeigen' : `Alle ${gaps.length} anzeigen`}</button>}
          </div>
        )}
      {staleCards.length > 0 && (
        <Notice kind="warn"><b>FMEA aktualisiert – Prüfkarte prüfen:</b> {staleCards.map((l, i) => <span key={l.cardDocId}>{i ? ', ' : ' '}<Link to={`/dokumente/${l.cardDocId}`} className="font-semibold underline">{l.cardNr}</Link></span>)} {staleCards.length === 1 ? 'hängt' : 'hängen'} auf einem älteren FMEA-Stand.</Notice>
      )}
    </div>
  );
}

// ===== Maßprotokoll: nach welcher Prüfkarte wurde gemessen? =====
export function ProtocolCardRef({ p, editable }: { p: MassProtokoll; editable: boolean }) {
  const dokumente = useStore((s) => s.dokumente);
  const cards = dokumente.filter((d) => d.mode === 'pruefkarte' && !d.withdrawnAt && validRev(d));
  const cur = p.cardDocId ? dokumente.find((d) => d.id === p.cardDocId) : undefined;
  const set = (id: string) => {
    const d = dokumente.find((x) => x.id === id);
    const rev = d && validRev(d);
    if (!d || !rev) { actP.updateProtocol(p.id, { cardDocId: undefined, cardRev: undefined }, 'Kartenbezug gelöst'); return; }
    actP.updateProtocol(p.id, { cardDocId: d.id, cardRev: rev.rev }, `Kartenbezug: ${d.nr} Rev. ${rev.rev}`);
  };
  return (
    <div className="sm:col-span-2" data-testid="mp-card-ref">
      <label className="block text-xs font-semibold text-slate-700">Prüfkarte (optional) <span className="font-normal text-slate-500">– nach deren Plan gemessen wird; n.i.O. wird an den abgesicherten FMEA-Zeilen sichtbar</span>
        <select aria-label="Prüfkarte zum Maßprotokoll" disabled={!editable} value={p.cardDocId ?? ''} onChange={(e) => set(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2 py-2 text-sm disabled:border-transparent disabled:bg-transparent">
          <option value="">– keine –</option>
          {cur && !cards.some((c) => c.id === cur.id) && <option value={cur.id}>{cur.nr} · {cur.title}</option>}
          {cards.map((d) => <option key={d.id} value={d.id}>{d.nr} · {d.title} (gültig Rev. {validRev(d)!.rev})</option>)}
        </select>
      </label>
      {cur && <p className="mt-1 text-xs text-slate-600">Bezug: <Link to={`/dokumente/${cur.id}`} className="font-semibold text-brand-700 underline">{cur.nr}</Link> Rev. {p.cardRev}{!editable ? ' (fest)' : ''}</p>}
    </div>
  );
}
