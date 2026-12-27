import { useState } from 'react';
import { LuCheck, LuCircleAlert, LuDownload, LuFileCheck2, LuHistory, LuListChecks, LuPrinter, LuStamp, LuUserCheck } from 'react-icons/lu';
import { act, contentHash } from '../../lib/store';
import { REVIEW_ITEMS, REVIEW_SCALE, RETRO_QUESTIONS, STEP_LABEL, checks, reviewScore, versionLabel } from '../../lib/fmeaLogic';
import { cx, fmtDateTime, sha256 } from '../../lib/util';
import { go } from '../../lib/router';
import { toast } from '../../lib/toast';
import { useActionLock } from '../../components/useActionLock';
import { Btn, Card, Notice, TextField } from '../../components/ui';
import { Ring } from '../../components/Quality';
import { Chip, useDocCtx } from './shared';
import { GapList } from '../../components/Bridge';
import { LessonsCard } from '../../components/Lessons';

export function Step7({ id }: { id: string }) {
  const { perm, doc, rows, locked } = useDocCtx(id);
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const lock = useActionLock();
  const [verified, setVerified] = useState<Record<string, boolean>>({});
  const cs = checks(doc, rows);
  const blocks = cs.filter((c) => c.level === 'block');
  const warns = cs.filter((c) => c.level === 'warn');
  const rv = reviewScore(doc);
  const ch = contentHash(doc, rows);
  const validConfirms = doc.pendingConfirms.filter((c) => c.ch === ch);
  const released = doc.status === 'freigegeben';
  const canEditText = perm.editFmea && !released && !(doc.status === 'in_pruefung' && !perm.approve);

  const download = (v: (typeof doc.versions)[number]) => {
    try {
      const blob = new Blob([JSON.stringify({ dokument: doc.nr, version: v.label, zeitpunkt: v.ts, freigegebenVon: v.by, sha256: v.hash, teamBestaetigungen: v.confirms, inhalt: JSON.parse(v.snapshot) }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${doc.nr}_${v.label}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch { toast('Download nicht möglich.', 'err'); }
  };

  return (
    <>
      <Card title="Ergebnisdokumentation (Schritt 7)" icon={<LuFileCheck2 />}>
        <div className="grid gap-3">
          <TextField label="Kurzfassung der Analyse" multiline rows={3} value={doc.summary} disabled={!canEditText} onCommit={(v) => act.updateDoc(id, { summary: v })} hint="Zielgruppengerecht: Was wurde analysiert, welche Risiken wurden gefunden?" />
          <TextField label="Schlussfolgerung & Restrisiko" required multiline rows={3} value={doc.conclusion} disabled={!canEditText} onCommit={(v) => act.updateDoc(id, { conclusion: v })} hint="Ist das Restrisiko nach den Maßnahmen vertretbar? Welche Maßnahmen wurden an Kunden/Lieferanten kommuniziert?" />
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
            <input type="checkbox" className="h-4 w-4" checked={doc.residualAccepted} disabled={!canEditText} onChange={(e) => act.updateDoc(id, { residualAccepted: e.target.checked }, `Restrisiko ${e.target.checked ? 'als akzeptiert' : 'nicht mehr als akzeptiert'} markiert`)} />
            Restrisiko wurde bewertet und ist akzeptabel
          </label>
        </div>
      </Card>

      <GapList docId={id} />

      <LessonsCard id={id} doc={doc} canEdit={canEditText} />

      <Card title="Freigabe-Check" icon={<LuListChecks />} right={<span className={cx('rounded-full px-3 py-1 text-xs font-bold', blocks.length ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-800')}>{blocks.length ? `${blocks.length} Pflichtpunkt(e) offen` : 'Bereit zur Freigabe'}</span>}>
        {cs.length === 0 ? <Notice kind="ok">Alle Prüfungen bestanden.</Notice> : (
          <ul className="space-y-1.5" data-testid="checks">
            {[...blocks, ...warns].map((c, i) => (
              <li key={i} className={cx('flex items-start gap-2 rounded-xl px-3 py-2 text-xs', c.level === 'block' ? 'bg-red-50 text-red-900' : 'bg-amber-50 text-amber-900')}>
                <LuCircleAlert className="mt-0.5 shrink-0" />
                <span><b>{c.level === 'block' ? 'Pflicht' : 'Hinweis'} · Schritt {c.step} {STEP_LABEL[c.step - 1]}:</b> {c.text}</span>
                <button type="button" onClick={() => go(`/fmea/${id}/s${c.step}`)} className="ml-auto shrink-0 font-bold underline">öffnen</button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Review der Ergebnisdokumentation" icon={<LuUserCheck />} right={<div className="flex items-center gap-2"><Ring pct={rv.pct} size={52} /><span className="text-xs font-semibold text-slate-600">{rv.label}<br />{rv.answered}/{rv.total} bewertet</span></div>}>
        <p className="mb-3 text-xs text-slate-600">Prüft die Einhaltung des Vorgehens – nicht die inhaltliche Vollständigkeit. Stichprobenartig genügt.</p>
        <ul className="space-y-2">
          {REVIEW_ITEMS.map((i) => {
            const v = doc.review[i.key];
            return (
              <li key={i.key} className="grid items-start gap-2 rounded-2xl bg-slate-50 p-3 md:grid-cols-[1fr_190px]" data-review={i.key}>
                <div><div className="text-xs font-bold text-brand-800">{i.key} · {STEP_LABEL[i.step - 1]}</div><div className="text-xs text-slate-700">{i.q}</div>
                  <input aria-label={`Notiz ${i.key}`} disabled={!canEditText} defaultValue={v?.note ?? ''} placeholder="Notiz / Verbesserung fürs nächste Mal" onBlur={(e) => { if ((v?.note ?? '') !== e.target.value) act.updateDoc(id, { review: { ...doc.review, [i.key]: { score: v?.score ?? 0, note: e.target.value } } }, `Review ${i.key}: Notiz aktualisiert`); }} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs" /></div>
                <select aria-label={`Bewertung ${i.key}`} disabled={!canEditText} value={v ? v.score : ''} onChange={(e) => act.updateDoc(id, { review: { ...doc.review, [i.key]: { score: Number(e.target.value), note: v?.note ?? '' } } }, `Review ${i.key}: ${REVIEW_SCALE[Number(e.target.value)]}`)} className="rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs">
                  <option value="" disabled>– bewerten –</option>
                  {REVIEW_SCALE.map((s, n) => <option key={n} value={n}>{s}</option>)}
                </select>
              </li>
            );
          })}
        </ul>
        <div className="mt-4"><div className="mb-1.5 text-xs font-bold text-slate-700">Rückblickende Fragen</div>
          <div className="flex flex-wrap gap-2">{RETRO_QUESTIONS.map((q) => <Chip key={q} disabled={!canEditText} on={!!doc.questions[q]} onClick={() => act.updateDoc(id, { questions: { ...doc.questions, [q]: !doc.questions[q] } }, `Rückblick: „${q}“ ${doc.questions[q] ? 'zurückgenommen' : 'bejaht'}`)}>{q}</Chip>)}</div></div>
      </Card>

      <Card title="Team-Bestätigung, Freigabe & Versionen" icon={<LuStamp />} id="freigabe">
        <div className="space-y-4">
          <div>
            <div className="mb-1.5 text-xs font-bold text-slate-700">1 · Team bestätigt den aktuellen Stand <span className="font-normal text-slate-500">({validConfirms.length}/{doc.team.length})</span></div>
            <ul className="grid gap-2 md:grid-cols-2">
              {doc.team.map((m) => {
                const c = doc.pendingConfirms.find((x) => x.memberId === m.id);
                const ok = c && c.ch === ch;
                return (
                  <li key={m.id} className="flex items-center gap-2 rounded-2xl bg-slate-50 px-3 py-2 text-xs">
                    <span className={cx('flex h-6 w-6 items-center justify-center rounded-full', ok ? 'bg-emerald-700 text-white' : c ? 'bg-amber-400 text-white' : 'bg-slate-200 text-slate-500')}>{ok ? <LuCheck /> : c ? '!' : ''}</span>
                    <span className="min-w-0 flex-1"><b>{m.name}</b> <span className="text-slate-500">· {m.fn}</span>{c && <span className="block text-[10px] text-slate-500">{ok ? fmtDateTime(c.ts) : 'Stand geändert – erneut bestätigen'}</span>}</span>
                    {!released && perm.submit && <Btn small variant={ok ? 'secondary' : 'soft'} data-testid={`confirm-${m.name}`} onClick={() => act.confirm(id, m.id)}>{ok ? 'Erneut' : 'Bestätigen'}</Btn>}
                  </li>
                );
              })}
            </ul>
            {!released && <p className="mt-1.5 text-[11px] text-slate-500">Jede Bestätigung bindet sich per Prüfsumme an den aktuellen Inhalt. Ändert sich die FMEA danach, werden Bestätigungen automatisch ungültig.</p>}
          </div>

          <div className="flex flex-wrap items-end gap-3">
            {doc.status === 'in_arbeit' && <Btn data-testid="submit-doc" disabled={!perm.submit || released || lock.cooling} icon={<LuStamp />} onClick={() => lock.run(() => { if (act.submitDoc(id)) toast('Zur Prüfung eingereicht.'); })}>2 · Zur Prüfung einreichen</Btn>}
            {doc.status === 'in_pruefung' && (
              <>
                <div className="min-w-[220px] flex-1"><TextField label="Freigabe-Vermerk (optional)" value={note} onChange={setNote} /></div>
                <Btn variant="success" data-testid="release-doc" disabled={!perm.approve || lock.cooling} icon={<LuStamp />} onClick={() => lock.run(() => { if (act.releaseDoc(id, note)) { toast(`${versionLabel(doc.rev)} freigegeben und archiviert.`); setNote(''); } })}>3 · Freigeben (Grün)</Btn>
                <Btn variant="secondary" disabled={!perm.submit || lock.cooling} onClick={() => lock.run(() => act.updateDoc(id, { status: 'in_arbeit' }, 'Status: In Prüfung → In Arbeit (zur Überarbeitung zurückgegeben)'))}>Zurück an Bearbeiter</Btn>
              </>
            )}
            {released && perm.editFmea && (
              <>
                <div className="min-w-[220px] flex-1"><TextField label="Grund der Änderung (Pflicht für neue Revision)" value={reason} onChange={setReason} /></div>
                <Btn variant="warn" data-testid="new-rev" disabled={!reason.trim()} onClick={() => { act.newRevision(id, reason.trim()); setReason(''); toast(`Revision ${versionLabel(doc.rev + 1)} gestartet.`); }}>Neue Revision starten</Btn>
              </>
            )}
          </div>
          {doc.status === 'in_pruefung' && !perm.approve && <p className="text-xs text-slate-500">Freigeben darf nur die <b>QM-Leitung</b>.</p>}
          {doc.status === 'in_pruefung' && validConfirms.length < doc.team.length && <Notice kind="warn">Es haben noch nicht alle Teammitglieder den aktuellen Stand bestätigt ({validConfirms.length}/{doc.team.length}). Die Freigabe hält das ausdrücklich im Protokoll fest.</Notice>}

          <div>
            <div className="mb-1.5 flex items-center gap-2 text-xs font-bold text-slate-700"><LuHistory /> Archivierte Versionen (unveränderbar)</div>
            {doc.versions.length === 0 ? <p className="text-xs text-slate-500">Noch keine freigegebene Version.</p> : (
              <ul className="space-y-2" data-testid="versions">
                {doc.versions.slice().reverse().map((v) => {
                  const ok = verified[v.id];
                  return (
                    <li key={v.id} className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3 text-xs">
                      <div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-emerald-700 px-2.5 py-0.5 font-extrabold text-white">{v.label}</span><span className="text-slate-600">{fmtDateTime(v.ts)} · {v.by}</span>{v.note && <span className="text-slate-700">„{v.note}“</span>}
                        <span className="ml-auto flex gap-1.5">
                          <Btn small variant="secondary" onClick={() => setVerified({ ...verified, [v.id]: sha256(`${v.snapshot}|${v.confirms.map((c) => c.hash).join(',')}|${v.ts}`) === v.hash })}>Prüfsumme prüfen</Btn>
                          <Btn small variant="secondary" icon={<LuDownload />} onClick={() => download(v)}>JSON-Archiv</Btn>
                        </span></div>
                      <div className="mt-1 break-all font-mono text-[10px] text-slate-500">SHA-256: {v.hash}</div>
                      <div className="mt-1 text-slate-600">Team-Bestätigungen: {v.confirms.length ? v.confirms.map((c) => `${c.name} (${fmtDateTime(c.ts)})`).join(' · ') : 'keine'}</div>
                      {ok !== undefined && <div className={cx('mt-1 font-bold', ok ? 'text-emerald-700' : 'text-red-700')}>{ok ? '✓ Prüfsumme stimmt – Inhalt seit der Freigabe unverändert.' : '✗ Prüfsumme stimmt NICHT – Inhalt wurde verändert!'}</div>}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <Notice kind="info">Revisionssicherheit im Prototyp: freigegebene Stände werden mit SHA-256 versiegelt, jede Änderung läuft über den Audit-Trail (Hash-Kette). Für rechtsverbindliche elektronische Unterschriften (eIDAS) wird beim Wechsel auf Supabase eine serverseitige, personenbezogene Signatur ergänzt.</Notice>
        </div>
      </Card>
      <div className="no-print"><Btn variant="secondary" icon={<LuPrinter />} onClick={() => go(`/fmea/${id}/bericht`)}>Ergebnisbericht (Formblatt) öffnen</Btn></div>
    </>
  );
}
