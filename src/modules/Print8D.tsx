import { useMemo } from 'react';
import { normalizeReport } from '../lib/migrate';
import { D7_ITEMS, EVAL_LABEL, ISNOT_ROWS, M7 } from '../types';
import { useStore } from '../lib/store';
import { apText, withRule } from '../lib/fmeaLogic';
import { usePerm } from '../lib/perm';
import { fmtDate } from '../lib/util';
import { Empty } from '../components/ui';
import { PrintDoc } from '../components/PrintDoc';

const D6 = { wirksam: 'Wirksam', nicht_wirksam: 'Nicht wirksam', offen: 'Prüfung läuft', '': '–' } as const;

function Sec({ k, t, children }: { k: string; t: string; children: React.ReactNode }) {
  return (
    <section className="mb-4">
      <h2 className="mb-1.5 flex items-center gap-2 border-b-2 border-slate-800 pb-1 text-sm font-extrabold [break-after:avoid]"><span className="border border-slate-800 px-1.5 py-0.5 text-xs font-bold">{k}</span>{t}</h2>
      <div className="text-[12.5px] leading-snug">{children}</div>
    </section>
  );
}
const CS = { offen: 'Offen', in_arbeit: 'In Bearbeitung', erledigt: 'Erledigt', nicht_noetig: 'Nicht notwendig' } as const;
const TH = 'border border-slate-300 bg-slate-200 px-2 py-1 text-left font-semibold text-slate-900';
const TD = 'border border-slate-300 px-2 py-1 align-top';
const P = ({ children }: { children: React.ReactNode }) => <p className="whitespace-pre-wrap">{children || '–'}</p>;

export function Print8D({ id }: { id: string }) {
  const perm = usePerm();
  const rRaw = useStore((s) => s.reports.find((x) => x.id === id));
  const r = useMemo(() => (rRaw ? normalizeReport(rRaw) : undefined), [rRaw]);   // nie am unvollständigen JSON abstürzen
  const d = useStore((s) => s.defects.find((x) => x.id === r?.defectId));
  const a = useStore((s) => s.analyses.find((x) => x.id === r?.analysisId));
  const ms = useStore((s) => s.measures.filter((m) => m.refType === '8d' && m.refId === id));
  const fm = useStore((s) => withRule(s.fmea.filter((f) => f.sourceReportId === id), s.fmeaDocs));

  if (!r || !d || !a) return <Empty>8D-Report nicht gefunden.</Empty>;
  if (perm.seeOnlyReleased && r.status !== 'freigegeben') return <Empty>Dieser Report ist noch nicht freigegeben.</Empty>;

  const draft = r.status !== 'freigegeben';
  const measureTable = (phase: 'D5' | 'D7') => {
    const list = ms.filter((m) => m.phase === phase);
    if (!list.length) return <p className="text-slate-500">Keine Maßnahmen erfasst.</p>;
    return (
      <table className="w-full border-collapse text-xs">
        <thead><tr className="bg-slate-100 text-left"><th className="border border-slate-300 px-2 py-1">Maßnahme</th><th className="border border-slate-300 px-2 py-1">Verantwortlich</th><th className="border border-slate-300 px-2 py-1">Frist</th><th className="border border-slate-300 px-2 py-1">Status</th></tr></thead>
        <tbody>{list.map((m) => <tr key={m.id}><td className="border border-slate-300 px-2 py-1">{m.title}</td><td className="border border-slate-300 px-2 py-1">{m.owner}</td><td className="border border-slate-300 px-2 py-1">{fmtDate(m.due)}</td><td className="border border-slate-300 px-2 py-1">{m.done ? `Erledigt ${fmtDate(m.doneAt)}` : 'Offen'}</td></tr>)}</tbody>
      </table>
    );
  };

  return (
    <PrintDoc docType="8D-Report" docNo={r.nr} title={r.title || `${d.errorType} – ${d.article}`} subtitle={<>{d.article} · Meldung {d.nr}{r.d1Partner ? ` · Kunde: ${r.d1Partner}` : ''}</>}
      status={r.status === 'freigegeben' ? 'freigegeben' : r.status === 'in_pruefung' ? 'in_pruefung' : 'entwurf'}
      created={{ by: r.d1Leader || d.reporter, at: r.createdAt }} released={r.approvedAt ? { by: r.approvedBy, at: r.approvedAt } : null}
      classification="Vertraulich – Weitergabe an Kunden nach Freigabe" back={{ to: `/8d/${r.id}`, label: 'Zurück zum Report' }}
      entity={{ type: '8d', id: r.id }} auditAppendix creatorFromAudit
      meta={[['Problem / Titel', r.title || d.errorType], ['Artikel', d.article], ['Gemeldet von', d.reporter], ['Charge / Auftrag', d.batch], ['Startdatum', fmtDate(r.startDate)], ['Fehlerart', d.errorType], ['8D-Teamleiter', r.d1Leader || '–'], ['Lieferant', r.supplier || '–'], ['Sponsor', r.sponsor || '–'], ['Fehlerort', d.location]]}
      signatures={[{ role: 'Erstellt', name: r.d1Leader, at: r.createdAt }, { role: '8D-Teamleiter', name: r.d1Leader || null, at: null }, { role: 'Review / geprüft', name: r.reviewPartner || null, at: r.d8Date || null }, { role: 'Freigegeben', name: r.approvedBy, at: r.approvedAt, electronic: !!r.approvedAt }]}>
        {r.effort.length > 0 && (
          <Sec k="Aufwand" t={`Aufwand – ${r.effort.reduce((x, e) => x + (Number(e.hours) || 0), 0)} h`}>
            <table className="w-full border-collapse text-xs"><thead><tr><th className={TH}>Team</th><th className={TH}>Was wurde gemacht?</th><th className={TH + ' w-16'}>Std.</th></tr></thead>
              <tbody>{r.effort.map((e) => <tr key={e.id}><td className={TD}>{e.who}</td><td className={TD}>{e.what}</td><td className={TD}>{e.hours}</td></tr>)}</tbody></table>
          </Sec>
        )}
        <Sec k="D1" t="Team">
          <div className="grid grid-cols-2 gap-x-6 gap-y-1">
            <div><b>Teamleiter:</b> {r.d1Leader || '–'}</div><div><b>Sponsor:</b> {r.sponsor || '–'}</div>
            <div><b>Kunde / Ansprechpartner:</b> {r.d1Partner || '–'}</div><div />
            <div className="col-span-2"><b>Team:</b> {r.d1Team || '–'}</div>
          </div>
        </Sec>
        <Sec k="D2" t="Problembeschreibung">
          <P>{r.d2Problem}</P>
          <div className="mt-1 grid grid-cols-3 gap-2"><div><b>Fehlerart:</b> {d.errorType}</div><div><b>Fehlerort:</b> {d.location}</div><div><b>Menge:</b> {d.qty ? `${d.qty} Stk.` : '–'}</div></div>
          {ISNOT_ROWS.some((x) => r.isNot[x.key].is || r.isNot[x.key].not) && (
            <table className="mt-2 w-full border-collapse text-xs"><thead><tr><th className={TH}></th><th className={TH}>IST</th><th className={TH}>IST NICHT</th><th className={TH}>Unterschied</th><th className={TH}>Änderung</th></tr></thead>
              <tbody>{ISNOT_ROWS.map((x) => <tr key={x.key} className="avoid-break"><th className="border border-slate-300 bg-slate-100 px-2 py-1 text-left">{x.label}</th><td className={TD}>{r.isNot[x.key].is}</td><td className={TD}>{r.isNot[x.key].not}</td><td className={TD}>{r.isNot[x.key].diff}</td><td className={TD}>{r.isNot[x.key].change}</td></tr>)}</tbody></table>
          )}
          {r.d2Gap && <p className="mt-2"><b>GAP-Analyse:</b> {r.d2Gap}</p>}
          {d.photos.length > 0 && <div className="mt-2 grid grid-cols-3 gap-2">{d.photos.slice(0, 3).map((p, i) => <img key={i} src={p} alt={`Foto ${i + 1}`} className="h-28 w-full rounded border border-slate-300 object-cover" />)}</div>}
        </Sec>
        <Sec k="D3" t="Sofortmaßnahmen">
          <P>{r.d3Containment}</P>
          {(r.d3Effect || r.d3Risk) && <div className="mt-1 grid grid-cols-2 gap-3"><div><b>Wirksamkeitsnachweis:</b> {r.d3Effect || '–'}</div><div><b>Restrisiko / Nebenwirkungen:</b> {r.d3Risk || '–'}</div></div>}
          {r.d3Customer && <><div className="mt-2 font-bold">Stellungnahme an den Kunden</div><P>{r.d3Customer}</P></>}
        </Sec>
        <Sec k="D4" t="Ursachenanalyse">
          <table className="w-full border-collapse text-xs"><tbody>
            {[['TUA – Technische Ursache Auftreten', r.d4RootCause], ['TUN – Technische Ursache Nicht-Entdeckung', r.d4Tun], ['SUA – Systemische Ursache Auftreten', r.d4Sua], ['SUN – Systemische Ursache Nicht-Entdeckung', r.d4Sun]].map(([k, v]) => <tr key={k} className="avoid-break"><th className="w-44 border border-slate-300 bg-slate-200 px-2 py-1 text-left font-semibold text-slate-900">{k}</th><td className={TD}>{v || '–'}</td></tr>)}
          </tbody></table>
          <ol className="mt-2 list-decimal pl-5">{a.whys.filter((w) => w.trim()).map((w, i) => <li key={i}>{w}</li>)}</ol>
          {M7.some((c) => a.ishikawa[c].some((x) => x.eval || x.likely)) && <p className="mt-1"><b>Ishikawa-Bewertung:</b> {M7.flatMap((c) => a.ishikawa[c].filter((x) => x.eval === 'bestaetigt' || x.eval === 'wahrscheinlich' || (!x.eval && x.likely)).map((x) => `${c}: ${x.text} (${EVAL_LABEL[x.eval ?? 'wahrscheinlich']})`)).join('; ')}</p>}
        </Sec>
        <Sec k="D5" t="Abstellmaßnahmen">{measureTable('D5')}
          {r.decision.goal && <p className="mt-2"><b>Entscheidungsmatrix:</b> {r.decision.goal} – {[0, 1, 2].map((i) => `${r.decision.variants[i]}: ${r.decision.soll.reduce((x, m) => x + m.weight * (m.scores[i] || 0), 0)} P.`).join(' · ')}</p>}
        </Sec>
        <Sec k="D6" t="Wirksamkeitsprüfung"><P>{r.d6Method}</P><p className="mt-1"><b>Ergebnis:</b> {D6[r.d6Result]} · <b>Datum:</b> {fmtDate(r.d6Date)} · <b>Sofortmaßnahme aufgehoben:</b> {r.d6Lifted ? 'Ja' : 'Nein'}</p></Sec>
        <Sec k="D7" t="Vorbeugung">
          <P>{r.d7Text}</P>
          <table className="mt-2 w-full border-collapse text-xs"><thead><tr><th className={TH}>Checkliste</th><th className={TH}>Status</th><th className={TH}>Notiz</th><th className={TH}>Verantwortlich</th></tr></thead>
            <tbody>{D7_ITEMS.map((i) => <tr key={i.key} className="avoid-break"><td className={TD}>{i.label}</td><td className={TD}>{CS[r.d7Checks[i.key].state]}</td><td className={TD}>{r.d7Checks[i.key].note}</td><td className={TD}>{r.d7Checks[i.key].owner}</td></tr>)}</tbody></table>
          <div className="mt-2">{measureTable('D7')}</div>
          {fm.length > 0 && <p className="mt-1"><b>FMEA-Verweis:</b> {fm.map((f) => `${f.nr} (${f.step}, ${apText(f)})`).join('; ')}</p>}
        </Sec>
        <Sec k="D8" t="Abschluss"><P>{r.d8Text}</P>
          <p className="mt-1"><b>Abschlussdatum:</b> {fmtDate(r.d8Date)} · <b>Review-Partner:</b> {r.reviewPartner || '–'}</p>
          <p><b>Ursache verstanden:</b> {r.d8Understood ? 'Ja' : 'Nein'} · <b>Maßnahmen überprüft und dauerhaft wirksam:</b> {r.d8Effective ? 'Ja' : 'Nein'}</p>
          {r.d8Comment && <p><b>Würdigung:</b> {r.d8Comment}</p>}</Sec>

    </PrintDoc>
  );
}
