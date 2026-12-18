import { useMemo } from 'react';
import { failureKindInfo } from '../../lib/fmeaSourceLogic';
import { LuArrowLeft, LuPrinter, LuTable } from 'react-icons/lu';
import { ACTION_LABEL, TEAM_ROLE_LABEL } from '../../types';
import { useStore } from '../../lib/store';
import { usePerm } from '../../lib/perm';
import { Link } from '../../lib/router';
import { AP_LABEL, RULE_NAME, reviewScore, rowAp, rowAp2, ruleOfDoc, versionLabel } from '../../lib/fmeaLogic';
import { cx, fmtDate, fmtDateTime } from '../../lib/util';
import { PrintDoc } from '../../components/PrintDoc';
import { Btn, Empty } from '../../components/ui';
import { PrintLessons } from '../../components/Lessons';

const TH = 'border border-slate-400 bg-brand-700 px-1 py-1 text-left font-semibold text-[color:var(--brand-on-700,#fff)] break-words';
const TD = 'border border-slate-300 px-1 py-1 align-top break-words';
const H2 = 'mb-1 border-b-2 border-brand-700 text-xs font-extrabold';
/** Spaltenbreiten (%) des Formblatts, feste Tabellenbreite: nichts steht über den Rand */
const COLS = [4.2, 7.8, 8, 2.5, 9, 8, 7, 2.5, 7, 2.5, 3, 9.5, 5.5, 7, 5.5, 2.5, 2.5, 2.5, 3];
const AP_SHORT = { H: 'H', M: 'M', L: 'N' } as const;
const apCls = { H: 'bg-red-600 text-white', M: 'bg-amber-400 text-slate-900', L: 'bg-emerald-100 text-emerald-900' } as const;

function csvEsc(s: unknown) { return `"${String(s ?? '').replace(/"/g, '""')}"`; }

export function FmeaPrint({ id }: { id: string }) {
  const perm = usePerm();
  const doc = useStore((s) => s.fmeaDocs.find((d) => d.id === id));
  const rawRows = useStore((s) => s.fmea.filter((r) => r.docId === id));
  const project = useStore((s) => s.fmeaProjects.find((p) => p.id === doc?.projectId));
  const rows = useMemo(() => rawRows.map((r) => ({ ...r, ruleVersion: ruleOfDoc(doc) })), [rawRows, doc]);
  if (!doc) return <Empty>FMEA nicht gefunden.</Empty>;
  if (perm.seeOnlyReleased && doc.status !== 'freigegeben') return <Empty>Diese FMEA ist noch nicht freigegeben.</Empty>;
  const draft = doc.status !== 'freigegeben';
  const ver = doc.versions[doc.versions.length - 1];
  const rv = reviewScore(doc);
  const nodeName = (nid?: string | null) => doc.nodes.find((n) => n.id === nid)?.name ?? '';
  const fnText = (fid?: string | null) => doc.functions.find((f) => f.id === fid)?.text ?? '';

  const csv = () => {
    const head = ['Nr', 'Strukturelement', 'Funktion', 'Fehlerfolge', 'B', 'Fehlerart', 'Fehlerursache', 'Vermeidung', 'A', 'Entdeckung', 'E', 'AP', 'Maßnahme', 'Verantwortlich', 'Termin', 'Status', 'B neu', 'A neu', 'E neu', 'AP neu', 'Wirksamkeit', 'Begründung'];
    const lines = rows.map((r) => [r.nr, nodeName(r.nodeId) || r.step, fnText(r.functionId), r.effect, r.b, r.failureMode, r.cause, r.prevention, r.a, r.controls, r.e, AP_SHORT[rowAp(r)], r.measure, r.owner, r.due, ACTION_LABEL[r.actionStatus ?? 'offen'], r.b2 ?? '', r.a2 ?? '', r.e2 ?? '', (rowAp2(r) ? AP_SHORT[rowAp2(r)!] : ''), r.evidence, r.justification].map(csvEsc).join(';'));
    const blob = new Blob(['﻿' + [head.map(csvEsc).join(';'), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${doc.nr}_${versionLabel(doc.rev)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const order = (parent: string | null = null): typeof doc.nodes => doc.nodes.filter((n) => n.parentId === parent).flatMap((n) => [n, ...order(n.id)]);
  const depth = (n: (typeof doc.nodes)[number]) => { let d = 0; let p = n.parentId; while (p && d < 6) { d++; p = doc.nodes.find((x) => x.id === p)?.parentId ?? null; } return d; };

  return (
    <PrintDoc docType={doc.type === 'pfmea' ? 'PROZESS-FMEA' : 'DESIGN-FMEA'} docNo={doc.nr} title={doc.title} subtitle={<>{project?.name} · {versionLabel(doc.rev)}</>} landscape
      status={doc.status === 'freigegeben' ? 'freigegeben' : doc.status === 'in_pruefung' ? 'in_pruefung' : 'entwurf'} rev={versionLabel(doc.rev)}
      created={{ by: doc.team.find((m) => m.role === 'projektleiter')?.name ?? doc.team.find((m) => m.role === 'moderator')?.name ?? null, at: doc.createdAt }} released={ver ? { by: ver.by, at: ver.ts, hash: ver.hash } : null}
      back={{ to: `/fmea/${id}/s7`, label: 'Zurück zur FMEA' }} toolbar={<Btn variant="ghost" icon={<LuTable />} onClick={csv}>Als CSV (Excel)</Btn>}
      entity={{ type: ['fmeadoc', 'fmea'], id: [doc.id, ...rows.map((r) => r.id)] }}
      signatures={[{ role: 'Moderation', name: doc.team.find((m) => m.role === 'moderator')?.name ?? null, at: null }, { role: 'Projektleitung', name: doc.team.find((m) => m.role === 'projektleiter')?.name ?? null, at: null }, { role: 'Freigegeben', name: ver?.by, at: ver?.ts, electronic: !!ver }]}>
        <div className="mb-3 grid grid-cols-4 gap-2">
          {[['Kunde', doc.scope.customer], ['Produkt / Prozess', doc.scope.product], ['Projektstart', fmtDate(doc.scope.start)], ['Geplantes Ende', fmtDate(doc.scope.end)]].map(([k, v]) => <div key={k} className="rounded border border-slate-300 px-2 py-1"><div className="text-[9px] font-bold uppercase text-slate-500">{k}</div><div className="font-semibold">{v || '–'}</div></div>)}
        </div>

        <h2 className={H2}>1 · Betrachtungsumfang &amp; Team</h2>
        <div className="mb-3 grid grid-cols-2 gap-3">
          <div><p className="whitespace-pre-wrap"><b>Ziel:</b> {doc.scope.goal || '–'}</p><p className="whitespace-pre-wrap"><b>Im Umfang:</b> {doc.scope.inScope || '–'}</p><p className="whitespace-pre-wrap"><b>Nicht im Umfang:</b> {doc.scope.outScope || '–'}</p><p className="whitespace-pre-wrap"><b>Quellen:</b> {doc.scope.sources.join(', ') || '–'}</p></div>
          {doc.team.length ? <table className="w-full border-collapse"><thead><tr><th className={TH}>Name</th><th className={TH}>Funktion</th><th className={TH}>Rolle</th></tr></thead><tbody>{doc.team.map((m) => <tr key={m.id}><td className={TD}>{m.name}</td><td className={TD}>{m.fn}</td><td className={TD}>{TEAM_ROLE_LABEL[m.role]}</td></tr>)}</tbody></table> : <p><b>Team:</b> –</p>}
        </div>

        <h2 className={H2}>2/3 · Struktur- und Funktionsanalyse</h2>
        <ul className="mb-3 columns-2 gap-4">{order().map((n) => <li key={n.id} className="break-inside-avoid" style={{ marginLeft: depth(n) * 12 }}><b>{n.name}</b> <span className="text-slate-500">· {n.kind}</span>{doc.functions.filter((f) => f.nodeId === n.id).map((f) => <div key={f.id} className="ml-3 text-slate-700">▸ {f.text}{f.requirement ? ` – ${f.requirement}` : ''}</div>)}</li>)}</ul>

        <h2 className={H2}>4–6 · Fehleranalyse, Risikoanalyse, Optimierung (Formblatt)</h2>
        <table lang="de" className="mb-3 w-full table-fixed border-collapse text-[9px] [hyphens:auto] [overflow-wrap:break-word]">
          <colgroup>{COLS.map((w, i) => <col key={i} style={{ width: `${w}%` }} />)}</colgroup>
          <thead>
            <tr><th className={TH} rowSpan={2}>Nr</th><th className={TH} rowSpan={2}>Element / Funktion</th><th className={TH} rowSpan={2}>Fehlerfolge</th><th className={TH} rowSpan={2}>B</th><th className={TH} rowSpan={2}>Fehlerart</th><th className={TH} rowSpan={2}>Fehlerursache</th><th className={TH} rowSpan={2}>Vermeidung</th><th className={TH} rowSpan={2}>A</th><th className={TH} rowSpan={2}>Entdeckung</th><th className={TH} rowSpan={2}>E</th><th className={TH} rowSpan={2}>AP</th><th className={TH} colSpan={4}>Optimierung</th><th className={TH} colSpan={4}>Neubewertung</th></tr>
            <tr><th className={TH}>Maßnahme</th><th className={TH}>Verantw.</th><th className={TH}>Termin</th><th className={TH}>Status</th><th className={TH}>B</th><th className={TH}>A</th><th className={TH}>E</th><th className={TH}>AP</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const ap = rowAp(r); const ap2 = rowAp2(r);
              return (
                <tr key={r.id} className="break-inside-avoid">
                  <td className={cx(TD, 'whitespace-nowrap font-bold')}>{r.nr}</td><td className={TD}><b>{nodeName(r.nodeId) || r.step}</b><br />{fnText(r.functionId)}</td><td className={TD}>{r.effect}</td><td className={cx(TD, 'text-center font-bold')}>{r.b}</td>
                  <td className={TD}>{r.failureMode}{failureKindInfo(r.failureKind) ? ` [${failureKindInfo(r.failureKind)!.short}]` : ''}</td><td className={TD}>{r.cause}{r.causeElement ? ` (${r.causeElement})` : ''}</td><td className={TD}>{r.prevention}</td><td className={cx(TD, 'text-center font-bold')}>{r.a}</td>
                  <td className={TD}>{r.controls}</td><td className={cx(TD, 'text-center font-bold')}>{r.e}</td><td className={cx(TD, 'text-center font-extrabold', apCls[ap])}>{AP_SHORT[ap]}</td>
                  <td className={TD}>{r.measure || (r.justification ? `Begründung: ${r.justification}` : '')}</td><td className={TD}>{r.owner}</td><td className={cx(TD, 'whitespace-nowrap')}>{r.due ? fmtDate(r.due) : ''}</td><td className={TD}>{r.measure ? ACTION_LABEL[r.actionStatus ?? 'offen'] : ''}</td>
                  <td className={cx(TD, 'text-center')}>{r.b2 ?? ''}</td><td className={cx(TD, 'text-center')}>{r.a2 ?? ''}</td><td className={cx(TD, 'text-center')}>{r.e2 ?? ''}</td><td className={cx(TD, 'text-center font-bold', ap2 && apCls[ap2])}>{ap2 ? AP_SHORT[ap2] : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mb-3 text-[10px] text-slate-500">AP: {AP_LABEL.H} (H) = Maßnahme zwingend oder Begründung · {AP_LABEL.M} (M) = Maßnahme empfohlen · {AP_LABEL.L} (N) = optional.{ruleOfDoc(doc) === 2 ? ' Bei Auftreten A ≥ 9 (und Bedeutung B ≥ 2) ist unabhängig vom AP eine Maßnahme Pflicht.' : ''} Ursprungsbewertungen bleiben unverändert; Neubewertung steht rechts. Prioritätsregel: {RULE_NAME[ruleOfDoc(doc)]}.</p>

        <h2 className={cx(H2, '[break-after:avoid]')}>7 · Ergebnisdokumentation</h2>
        <div className="avoid-break mb-3 grid grid-cols-2 gap-3">
          <p className="whitespace-pre-wrap"><b>Kurzfassung:</b> {doc.summary || '–'}</p>
          <p className="whitespace-pre-wrap"><b>Schlussfolgerung / Restrisiko:</b> {doc.conclusion || '–'} {doc.residualAccepted && <b>· Restrisiko akzeptiert</b>}</p>
        </div>
        <PrintLessons doc={doc} />
        <p className="avoid-break mb-3"><b>Review der Ergebnisdokumentation (Schritt 7):</b> {rv.answered ? `${rv.pct} % – ${rv.label} (${rv.answered}/${rv.total} Kriterien bewertet)` : 'nicht durchgeführt'}</p>

        <section className="avoid-break rounded border-2 border-brand-700 p-2">
          <h2 className="mb-1 text-xs font-extrabold">Freigabe &amp; Revisionssicherheit</h2>
          {ver ? (
            <>
              <p>Freigegeben als <b>{ver.label}</b> am {fmtDateTime(ver.ts)} durch {ver.by}{ver.note ? ` – „${ver.note}“` : ''}.</p>
              <p className="break-all font-mono text-[9px]">SHA-256: {ver.hash}</p>
              <p className="mt-1"><b>Team-Bestätigungen:</b> {ver.confirms.length ? ver.confirms.map((c) => `${c.name} (${fmtDateTime(c.ts)})`).join(' · ') : 'keine'}</p>
            </>
          ) : <p className="text-slate-500">Noch keine freigegebene Version – Entwurfsstand.</p>}
        </section>
    </PrintDoc>
  );
}
