// Zeugnisprüfung Stufe 1 (Paket 3.2): Zeugnisse erfassen, Werte mit den Sollwerten (Vorgabe) vergleichen, prüfen, siegeln, ersetzen/ungültig setzen,
// Zeugnispflicht im Prüfauftrag, Kennzahl beim Lieferanten. Keine fremden Normtexte: „Zeugnisart“ ist eine freie Eingabe mit Vorschlägen.
import { useEffect, useMemo, useRef, useState } from 'react';
import { LuCheck, LuFileBadge, LuFilePlus, LuPlus, LuShieldCheck, LuTrash2, LuTriangleAlert, LuUpload, LuX } from 'react-icons/lu';
import type { ArticleRef, PruefAuftrag } from '../types';
import { CERT_KIND_SUGGEST, CERT_RESULT_LABEL, CERT_STATUS_LABEL, KPI_MIN_CERTS, MIN_REASON, certKpi, showNum, unassignedRequired, type CertKpi, type SpecItem, type SpecKind } from '../lib/certLogic';
import { actC, certsOfOrder, checkById, loadCerts, orderHasGoodCert, rowOf, say, specById, storeCertFile, unclearNames, useCerts, verdictOf, type CertCheck, type CertSpec, type CheckDraft, type RowInput, type SpecDraft } from '../lib/certStore';
import { getFile } from '../lib/fileStore';
import { featureOn } from '../lib/featureLogic';
import { go, Link } from '../lib/router';
import { supplierOfText, suppliersOf } from '../lib/suppliers';
import { getState, useStore } from '../lib/store';
import { usePerm } from '../lib/perm';
import { cx, fmtDate, fmtDateTime, todayISO, uuid } from '../lib/util';
import { Ampel, Btn, Card, Empty, Notice, SelectField, Stat, TextField } from '../components/ui';
import { ToolFrame } from '../components/ToolFrame';
import { PrintDoc, DocSection } from '../components/PrintDoc';
import { SupplierPicker } from '../components/SupplierPicker';
import { ArticlePicker } from '../components/ArticlePicker';

const STEPS: [string, string, string] = [
  'Prüft, ob das Zeugnis eines Lieferanten zu Ihren Sollwerten passt (Zugfestigkeit, Zusammensetzung u. a.). Die Sollwerte legen Sie einmal als „Vorgabe“ fest und geben sie frei.',
  'Zeugnis-PDF hochladen, Lieferant, Charge und Zeugnisnummer eintragen, dann die Werte aus dem Zeugnis so abtippen, wie sie dort stehen („< 0,05“, „0,53 GPa“). Rechnen und Vergleichen übernimmt die App – gerundet wird nie vor dem Vergleich.',
  'Nach „Prüfen“ gibt die QM-Leitung frei: das Zeugnis wird mit einer Prüfsumme (SHA-256) gesiegelt und zählt für die Lieferanten-Kennzahl. n.i.O. sperrt die Ware über eine Fehlermeldung; Fehler korrigieren Sie über ein Ersatzzeugnis – nichts wird gelöscht.',
];
const STATUS_AMPEL = { entwurf: 'offen', geprueft: 'in_pruefung', freigegeben: 'freigegeben', ersetzt: 'offen', ungueltig: 'offen' } as const;
const VERDICT_CHIP: Record<string, string> = { io: 'bg-emerald-50 text-emerald-800', nio: 'bg-red-50 text-red-800', unklar: 'bg-amber-50 text-amber-900', sonder: 'bg-amber-100 text-amber-900' };
const VERDICT_TEXT: Record<string, string> = { io: 'i.O.', nio: 'n.i.O.', unklar: 'unklar', sonder: 'Sonderfreigabe' };
const KIND_LABEL: Record<SpecKind, string> = { range: 'Bereich (min – max)', min: 'mindestens', max: 'höchstens', text: 'Text / Ja-Nein' };
const Chip = ({ v }: { v: string }) => <span className={cx('rounded-full px-2 py-0.5 text-xs font-bold', VERDICT_CHIP[v] ?? 'bg-slate-100 text-slate-700')}>{VERDICT_TEXT[v] ?? v}</span>;
const StatusChip = ({ c }: { c: CertCheck }) => (
  <span className="inline-flex items-center gap-1.5">
    <span className={cx('rounded-full px-2 py-0.5 text-xs font-semibold', c.status === 'freigegeben' ? 'bg-emerald-50 text-emerald-800' : c.status === 'geprueft' ? 'bg-amber-50 text-amber-900' : c.status === 'entwurf' ? 'bg-slate-100 text-slate-700' : 'bg-slate-200 text-slate-600 line-through')}>{CERT_STATUS_LABEL[c.status]}</span>
    {c.verdict && <Chip v={c.verdict} />}
  </span>
);
const dnum = (s: string | null | undefined) => (s ? showNum(s) : '');
/** Sollwert einer Vorgabezeile als Text */
export const specText = (i: SpecItem): string => {
  const u = i.unit ? ` ${i.unit}` : '';
  return i.kind === 'text' ? (i.expect || 'bestätigen') : i.kind === 'range' ? `${dnum(i.min)} – ${dnum(i.max)}${u}` : i.kind === 'min' ? `≥ ${dnum(i.min)}${u}` : `≤ ${dnum(i.max)}${u}`;
};
const useLoaded = () => { const s = useCerts(); useEffect(() => { void loadCerts(); }, []); return s; };

/** Einsprung aus anderen Seiten: Auftrag bzw. Vorgänger für das neue Zeugnis vormerken */
let seed: { orderId?: string; replacesId?: string } = {};
export const startNewCert = (s: { orderId?: string; replacesId?: string } = {}) => { seed = s; go('/pruef/zeugnisse/neu'); };

// =============================================================================================================================
export function ZeugnissePage({ sub, sub2 }: { sub?: string; sub2?: string }) {
  const on = useStore((s) => featureOn(s.features, 'zeugnis'));
  if (!on) return <Empty>Die Zeugnisprüfung ist für Ihre Firma nicht aktiviert (Verwaltung → Module & Funktionen).</Empty>;
  if (sub === 'neu') return <NewCheck />;
  if (sub === 'vorgabe') return <SpecEditor id={sub2} />;
  if (sub) return <CheckDetail id={sub} />;
  return <CertList />;
}

function CertList() {
  const { checks, specs, loaded, error } = useLoaded();
  const perm = usePerm();
  const suppliers = useStore((s) => s.suppliers);
  const [tab, setTab] = useState<'zeugnisse' | 'vorgaben'>('zeugnisse');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [verify, setVerify] = useState<string | null>(null);
  void suppliers;
  const rows = useMemo(() => checks.filter((c) => (!status || c.status === status) && (!q.trim() || `${c.nr} ${c.supplierName} ${c.certNo} ${c.batch}`.toLowerCase().includes(q.trim().toLowerCase()))), [checks, status, q]);
  const latest = useMemo(() => { const m = new Map<string, CertSpec>(); for (const s of specs) { const o = m.get(s.specKey); if (!o || s.rev > o.rev) m.set(s.specKey, s); } return [...m.values()]; }, [specs]);
  const open = checks.filter((c) => c.status === 'entwurf' || c.status === 'geprueft').length;
  return (
    <ToolFrame title="Zeugnisprüfung" icon={<LuFileBadge />} steps={STEPS} back={{ to: '/pruef', label: 'Wareneingangsprüfung' }} stepsLast
      subtitle="Zeugnisse der Lieferanten prüfen, siegeln und für die Lieferantenbewertung nutzen" onExport={() => window.print()}>
      {error && <Notice kind="err">{error}</Notice>}
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Zeugnisse gesamt" value={checks.length} />
        <Stat label="In Bearbeitung" value={open} tone={open ? 'amber' : 'plain'} />
        <Stat label="Freigegebene Vorgaben" value={specs.filter((s) => s.status === 'freigegeben').length} />
      </div>
      <div className="flex flex-wrap items-center gap-2 no-print">
        {(['zeugnisse', 'vorgaben'] as const).map((t) => <button key={t} type="button" onClick={() => setTab(t)} className={cx('tap rounded-full px-4 py-2 text-sm font-semibold', tab === t ? 'bg-brand-600 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200')} data-testid={`tab-${t}`}>{t === 'zeugnisse' ? 'Zeugnisse' : 'Vorgaben (Sollwerte)'}</button>)}
        <span className="ml-auto flex flex-wrap gap-2">
          {tab === 'zeugnisse' ? <Btn icon={<LuFilePlus />} data-testid="cert-new" onClick={() => startNewCert()} disabled={perm.role === 'leser'}>Neues Zeugnis erfassen</Btn> : <Btn icon={<LuPlus />} data-testid="spec-new" disabled={!perm.submit} onClick={() => go('/pruef/zeugnisse/vorgabe/neu')}>Neue Vorgabe</Btn>}
        </span>
      </div>
      {!loaded ? <Empty>Wird geladen …</Empty> : tab === 'zeugnisse' ? (
        <Card title="Zeugnisse" right={<Btn small variant="secondary" icon={<LuShieldCheck />} onClick={async () => { const r = await actC.verify(); const bad = r.filter((x) => !x.ok); setVerify(bad.length ? `${bad.length} von ${r.length} Siegeln stimmen NICHT: ${bad.map((x) => x.nr).join(', ')}` : `Alle ${r.length} Siegel stimmen.`); }}>Siegel prüfen</Btn>}>
          {verify && <Notice kind={verify.includes('NICHT') ? 'err' : 'ok'}>{verify}</Notice>}
          <div className="mb-3 flex flex-wrap gap-2">
            <div className="min-w-48 flex-1"><TextField label="Suchen" value={q} onChange={setQ} placeholder="Nummer, Lieferant, Zeugnis, Charge" /></div>
            <div className="w-48"><SelectField label="Status" value={status} onChange={setStatus} placeholder="alle" options={Object.entries(CERT_STATUS_LABEL).map(([value, label]) => ({ value, label }))} /></div>
          </div>
          {rows.length === 0 ? <Empty>Noch keine Zeugnisse. Mit „Neues Zeugnis erfassen“ beginnen – vorher unter „Vorgaben“ die Sollwerte freigeben.</Empty> : (
            <ul className="divide-y divide-slate-100" data-testid="cert-list">
              {rows.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm">
                  <Link to={`/pruef/zeugnisse/${c.id}`} className="font-mono font-bold text-brand-700 underline" data-testid={`cert-open-${c.nr}`}>{c.nr}</Link>
                  <span className="min-w-40 flex-1"><b>{c.supplierName}</b> · Zeugnis {c.certNo} · Charge {c.batch}<span className="block text-xs text-slate-500">{specById(c.specId)?.title ?? '–'} · {fmtDate(c.certDate)}</span></span>
                  <StatusChip c={c} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : (
        <Card title="Vorgaben (Sollwerte)">
          {latest.length === 0 ? <Empty>Noch keine Vorgabe. Eine Vorgabe fasst die Sollwerte eines Werkstoffs zusammen (z. B. Zugfestigkeit 520 – 540 MPa) und wird von der QM-Leitung freigegeben.</Empty> : (
            <ul className="divide-y divide-slate-100" data-testid="spec-list">
              {latest.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm">
                  <Link to={`/pruef/zeugnisse/vorgabe/${s.id}`} className="font-semibold text-brand-700 underline">{s.title}</Link>
                  <span className="text-xs text-slate-500">Rev. {s.rev}{s.material ? ` · ${s.material}` : ''}{s.supplierId ? ` · ${suppliersOf().find((x) => x.id === s.supplierId)?.name ?? ''}` : ''} · {s.items.length} Kennwerte</span>
                  <span className={cx('ml-auto rounded-full px-2 py-0.5 text-xs font-semibold', s.status === 'freigegeben' ? 'bg-emerald-50 text-emerald-800' : s.status === 'entwurf' ? 'bg-slate-100 text-slate-700' : 'bg-slate-200 text-slate-600')}>{({ entwurf: 'Entwurf', freigegeben: 'Freigegeben', ersetzt: 'Ersetzt', zurueckgezogen: 'Zurückgezogen' })[s.status]}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </ToolFrame>
  );
}

// =============================================================================================================================
// Vorgabe (Sollwerte)
const blankItem = (): SpecItem => ({ id: uuid().slice(0, 8), name: '', unit: '', kind: 'range', min: '', max: '' });
function SpecEditor({ id }: { id?: string }) {
  const { loaded } = useLoaded();
  const perm = usePerm();
  const spec = id && id !== 'neu' ? specById(id) : undefined;
  const [t, setT] = useState<SpecDraft | null>(null);
  const [reason, setReason] = useState('');
  useEffect(() => { if (loaded && !t) setT(spec ? { title: spec.title, material: spec.material, supplierId: spec.supplierId, articleRef: spec.articleRef, note: spec.note, items: spec.items.map((i) => ({ ...i })) } : { title: '', material: '', supplierId: null, articleRef: null, note: '', items: [blankItem()] }); }, [loaded, spec, t]);
  if (!loaded || !t) return <Empty>Wird geladen …</Empty>;
  if (id && id !== 'neu' && !spec) return <Empty>Vorgabe nicht gefunden. <Link to="/pruef/zeugnisse" className="font-semibold text-brand-700 underline">Zur Übersicht</Link></Empty>;
  const edit = (!spec || spec.status === 'entwurf') && perm.submit;
  const sup = suppliersOf().find((x) => x.id === t.supplierId);
  const setItem = (i: number, p: Partial<SpecItem>) => setT({ ...t, items: t.items.map((x, k) => (k === i ? { ...x, ...p } : x)) });
  const save = async () => { const r = await actC.specSave(t, spec?.id ?? null); if (say(r, 'Gespeichert.') && !spec && r.ok && r.id) go(`/pruef/zeugnisse/vorgabe/${r.id}`); };
  return (
    <ToolFrame title={spec ? `${spec.title} · Rev. ${spec.rev}` : 'Neue Vorgabe'} icon={<LuFileBadge />} steps={STEPS} back={{ to: '/pruef/zeugnisse', label: 'Zeugnisprüfung' }}
      status={spec ? (spec.status === 'freigegeben' ? 'freigegeben' : 'offen') : 'offen'} statusLabel={spec ? ({ entwurf: 'Entwurf', freigegeben: 'Freigegeben', ersetzt: 'Ersetzt', zurueckgezogen: 'Zurückgezogen' })[spec.status] : 'Entwurf'}
      subtitle="Sollwerte eines Werkstoffs – nach der Freigabe unveränderlich, Änderungen sind eine neue Revision">
      {!edit && spec && spec.status !== 'entwurf' && <Notice kind="info">Diese Revision ist {spec.status === 'freigegeben' ? 'freigegeben' : spec.status === 'ersetzt' ? 'durch eine neuere ersetzt' : 'zurückgezogen'} und unveränderlich.{spec.hash && <> Siegel SHA-256 <span className="font-mono">{spec.hash.slice(0, 16)}…</span>{spec.selfApproved && ' · Selbstfreigabe (keine zweite Person mit Freigabe-Recht in der Firma)'}</>}{spec.withdrawReason && <> Grund: {spec.withdrawReason}</>}</Notice>}
      <Card title="Kopf">
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Titel" required value={t.title} onChange={(v) => setT({ ...t, title: v })} disabled={!edit} placeholder="z. B. Baustahl S355 – Stange" />
          <TextField label="Werkstoff / Hinweis" value={t.material} onChange={(v) => setT({ ...t, material: v })} disabled={!edit} />
          <SupplierPicker label="Nur für Lieferant (optional)" value={sup?.name ?? ''} supplierId={t.supplierId ?? undefined} disabled={!edit} onChange={(_n, sid) => setT({ ...t, supplierId: sid ?? null })} testId="spec-supplier" />
          <ArticlePicker label="Nur für Artikel (optional)" value={t.articleRef ? hitLabelOf(t.articleRef) : ''} articleRef={t.articleRef ?? undefined} disabled={!edit} onPick={(h) => setT({ ...t, articleRef: h.ref })} onText={(x) => { if (!x.trim()) setT({ ...t, articleRef: null }); }} />
        </div>
        <div className="mt-3"><TextField label="Notiz" multiline rows={2} value={t.note} onChange={(v) => setT({ ...t, note: v })} disabled={!edit} /></div>
      </Card>
      <Card title="Kennwerte (Sollwerte)" right={edit ? <Btn small variant="soft" icon={<LuPlus />} data-testid="spec-add-item" onClick={() => setT({ ...t, items: [...t.items, blankItem()] })}>Kennwert</Btn> : undefined}>
        <p className="mb-3 text-xs text-slate-600">Dezimalkomma oder -punkt sind erlaubt. „Text / Ja-Nein“: der Prüfer bestätigt die Angabe des Zeugnisses selbst (nie automatisch i.O.).</p>
        <div className="space-y-3">
          {t.items.map((it, i) => (
            <div key={it.id} className="grid gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-[1.4fr_1fr_6rem_1fr_1fr_auto]" data-testid={`spec-item-${i}`}>
              <TextField label="Kennwert" value={it.name} onChange={(v) => setItem(i, { name: v })} disabled={!edit} placeholder="z. B. Zugfestigkeit" />
              <SelectField label="Art" value={it.kind} onChange={(v) => setItem(i, { kind: v as SpecKind })} disabled={!edit} placeholder="" options={(Object.keys(KIND_LABEL) as SpecKind[]).map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
              {it.kind !== 'text' ? <TextField label="Einheit" value={it.unit} onChange={(v) => setItem(i, { unit: v })} disabled={!edit} placeholder="MPa" /> : <span />}
              {it.kind === 'text' ? <div className="sm:col-span-2"><TextField label="Erwartung" value={it.expect ?? ''} onChange={(v) => setItem(i, { expect: v })} disabled={!edit} placeholder="z. B. vergütet" /></div> : (
                <>
                  {(it.kind === 'range' || it.kind === 'min') ? <TextField label="Mindestwert" value={it.min ?? ''} onChange={(v) => setItem(i, { min: v })} disabled={!edit} /> : <span />}
                  {(it.kind === 'range' || it.kind === 'max') ? <TextField label="Höchstwert" value={it.max ?? ''} onChange={(v) => setItem(i, { max: v })} disabled={!edit} /> : <span />}
                </>
              )}
              {edit && t.items.length > 1 && <button type="button" className="tap self-end rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Kennwert entfernen" onClick={() => setT({ ...t, items: t.items.filter((_, k) => k !== i) })}><LuTrash2 /></button>}
            </div>
          ))}
        </div>
      </Card>
      <Card title="Aktionen">
        <div className="flex flex-wrap items-end gap-2">
          {edit && <Btn icon={<LuCheck />} data-testid="spec-save" onClick={save}>Speichern</Btn>}
          {spec?.status === 'entwurf' && perm.approve && <Btn variant="success" icon={<LuShieldCheck />} data-testid="spec-release" onClick={async () => { say(await actC.specSave(t, spec.id)); say(await actC.specRelease(spec.id), 'Freigegeben.'); }}>Freigeben (Siegel)</Btn>}
          {spec && spec.status !== 'entwurf' && perm.submit && <Btn variant="soft" icon={<LuPlus />} data-testid="spec-revise" onClick={async () => { const r = await actC.specRevise(spec.id); if (say(r, 'Neue Revision als Entwurf angelegt.') && r.ok && r.id) go(`/pruef/zeugnisse/vorgabe/${r.id}`); }}>Neue Revision</Btn>}
          {spec?.status === 'freigegeben' && perm.approve && (
            <span className="flex flex-wrap items-end gap-2">
              <div className="w-72"><TextField label={`Grund zum Zurückziehen (mind. ${MIN_REASON} Zeichen)`} value={reason} onChange={setReason} /></div>
              <Btn variant="danger" icon={<LuX />} onClick={async () => { say(await actC.specWithdraw(spec.id, reason), 'Zurückgezogen.'); setReason(''); }}>Zurückziehen</Btn>
            </span>
          )}
        </div>
        {spec?.status === 'entwurf' && !perm.approve && <p className="mt-2 text-xs text-slate-600">Die Freigabe erteilt die QM-Leitung.</p>}
      </Card>
    </ToolFrame>
  );
}
const hitLabelOf = (r: ArticleRef): string => { const p = (getState().products ?? []).find((x) => x.id === r.productId); return p ? `${p.articleNo ? p.articleNo + ' – ' : ''}${p.name}` : r.productId; };

// =============================================================================================================================
// Neues Zeugnis
function NewCheck() {
  const { specs, loaded } = useLoaded();
  const orders = useStore((s) => s.orders);
  const perm = usePerm();
  const fileRef = useRef<HTMLInputElement>(null);
  const prev = seed.replacesId ? checkById(seed.replacesId) : undefined;
  const ord0 = seed.orderId ? orders.find((o) => o.id === seed.orderId) : undefined;
  const [d, setD] = useState<CheckDraft>(() => ({
    supplierId: prev?.supplierId ?? ord0?.supplierId ?? '', orderId: prev?.orderId ?? ord0?.id ?? null, articleRef: prev?.articleRef ?? ord0?.articleRef ?? null, articleText: prev?.articleText ?? (ord0 ? ord0.article : ''),
    batch: prev?.batch ?? '', certNo: prev?.certNo ?? '', certKind: prev?.certKind ?? '', certDate: todayISO(), specId: prev?.specId ?? '', fileKey: '', fileSha: '', fileName: '', note: '', replacesId: prev?.id ?? null,
  }));
  const [busy, setBusy] = useState(false);
  const sup = suppliersOf().find((x) => x.id === d.supplierId);
  const usable = specs.filter((s) => s.status === 'freigegeben' && (!s.supplierId || s.supplierId === d.supplierId) && (!s.articleRef || s.articleRef.productId === d.articleRef?.productId));
  const myOrders = orders.filter((o) => o.stage !== 'keine_pruefung' && (!d.supplierId || o.supplierId === d.supplierId || (!o.supplierId && sup && supplierOfText(o.supplier)?.id === sup.id)) && (o.stage !== 'umgebucht' || o.id === d.orderId));
  if (!loaded) return <Empty>Wird geladen …</Empty>;
  if (perm.role === 'leser') return <Empty>Zeugnisse erfassen ab Melder-Recht.</Empty>;
  const pick = async (f: File | undefined) => { if (!f) return; setBusy(true); const r = await storeCertFile(f); setBusy(false); if (!r.ok) { say({ ok: false, msg: r.msg }); return; } setD((x) => ({ ...x, fileKey: r.key, fileSha: r.sha, fileName: r.name })); };
  const save = async () => { const r = await actC.checkSave(d, null); if (say(r, 'Zeugnis angelegt – jetzt die Werte erfassen.') && r.ok && r.id) { seed = {}; go(`/pruef/zeugnisse/${r.id}`); } };
  return (
    <ToolFrame title={prev ? `Ersatzzeugnis für ${prev.nr}` : 'Neues Zeugnis erfassen'} icon={<LuFilePlus />} steps={STEPS} back={{ to: '/pruef/zeugnisse', label: 'Zeugnisprüfung' }} subtitle="Zuerst den Kopf, danach die Werte aus dem Zeugnis">
      {prev && <Notice kind="warn">Das ersetzte Zeugnis <b>{prev.nr}</b> bleibt gültig und gesiegelt, bis dieses Ersatzzeugnis freigegeben wird. Danach steht es als „ersetzt“ im Verlauf.{prev.defectId ? ' Die zugehörige Fehlermeldung bleibt bestehen und wird nicht still geschlossen.' : ''}</Notice>}
      <Card title="Zeugnis">
        <div className="grid gap-3 sm:grid-cols-2">
          <SupplierPicker label="Lieferant" required value={sup?.name ?? ''} supplierId={d.supplierId || undefined} disabled={!!prev} onChange={(_n, sid) => setD({ ...d, supplierId: sid ?? '', specId: '', orderId: null })} testId="cert-supplier" hint="Nur Lieferanten aus dem Lieferantenstamm – so zählt das Zeugnis sicher für die Kennzahl." />
          <TextField label="Zeugnisnummer" required value={d.certNo} onChange={(v) => setD({ ...d, certNo: v })} disabled={!!prev && false} />
          <TextField label="Charge" required value={d.batch} onChange={(v) => setD({ ...d, batch: v })} />
          <div>
            <TextField label="Zeugnisart (frei)" value={d.certKind} onChange={(v) => setD({ ...d, certKind: v })} placeholder="z. B. Werkszeugnis" />
            <div className="mt-1 flex flex-wrap gap-1">{CERT_KIND_SUGGEST.map((k) => <button key={k} type="button" className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700 hover:bg-slate-200" onClick={() => setD({ ...d, certKind: k })}>{k}</button>)}</div>
          </div>
          <TextField label="Zeugnisdatum" type="date" required value={d.certDate} onChange={(v) => setD({ ...d, certDate: v })} />
          <SelectField label="Vorgabe (Sollwerte)" required value={d.specId} onChange={(v) => setD({ ...d, specId: v })} placeholder="– freigegebene Vorgabe wählen –" options={usable.map((s) => ({ value: s.id, label: `${s.title} (Rev. ${s.rev})` }))} hint={usable.length ? undefined : 'Keine freigegebene Vorgabe für diesen Lieferanten/Artikel – zuerst unter „Vorgaben“ anlegen und freigeben.'} />
          <ArticlePicker label="Artikel (optional)" value={d.articleText} articleRef={d.articleRef ?? undefined} onPick={(h) => setD({ ...d, articleRef: h.ref, articleText: h.articleNo ? `${h.articleNo} – ${h.name}` : h.name })} onText={(x) => setD({ ...d, articleText: x, articleRef: x.trim() ? d.articleRef : null })} />
          <SelectField label="Zu Prüfauftrag (optional)" value={d.orderId ?? ''} onChange={(v) => setD({ ...d, orderId: v || null })} placeholder="– keiner –" options={myOrders.map((o) => ({ value: o.id, label: `${o.nr} · ${o.article}${o.certRequired ? ' (Zeugnis verlangt)' : ''}` }))} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} data-testid="cert-file" />
          <Btn variant="soft" icon={<LuUpload />} disabled={busy} onClick={() => fileRef.current?.click()}>{d.fileName ? 'Andere PDF wählen' : 'Zeugnis-PDF hochladen'}</Btn>
          <span className="text-sm text-slate-700">{busy ? 'Wird abgelegt …' : d.fileName ? <>✓ {d.fileName} <span className="font-mono text-xs text-slate-500">SHA-256 {d.fileSha.slice(0, 12)}…</span></> : 'Noch keine Datei – Pflicht vor dem Prüfen.'}</span>
        </div>
        <div className="mt-3"><TextField label="Notiz" multiline rows={2} value={d.note} onChange={(v) => setD({ ...d, note: v })} /></div>
        <div className="mt-4"><Btn icon={<LuCheck />} data-testid="cert-create" onClick={save} disabled={busy}>Anlegen und Werte erfassen</Btn></div>
      </Card>
    </ToolFrame>
  );
}

// =============================================================================================================================
// Zeugnis: Werte, Prüfen, Freigeben
function PdfPreview({ c }: { c: CertCheck }) {
  const [url, setUrl] = useState<string | null>(null);
  const [miss, setMiss] = useState(false);
  useEffect(() => {
    let u: string | null = null; let alive = true;
    if (!c.fileKey) { setUrl(null); return; }
    void getFile(c.fileKey).then((b) => { if (!alive) return; if (!b) { setMiss(true); return; } u = URL.createObjectURL(new Blob([b], { type: 'application/pdf' })); setUrl(u); });   // fester Typ: nie als HTML ausführbar
    return () => { alive = false; if (u) URL.revokeObjectURL(u); };
  }, [c.fileKey]);
  if (!c.fileKey) return <Notice kind="warn">Es ist noch keine PDF hinterlegt.</Notice>;
  if (miss) return <Notice kind="warn">Die Datei ist auf diesem Gerät nicht verfügbar.</Notice>;
  if (!url) return <Empty>PDF wird geladen …</Empty>;
  return <div className="flex flex-wrap items-center gap-3 text-sm"><a className="tap inline-flex items-center rounded-xl bg-brand-50 px-3 py-2 font-semibold text-brand-800 underline" href={url} target="_blank" rel="noopener" data-testid="cert-pdf-open">PDF öffnen (neuer Tab)</a><a className="font-semibold text-brand-700 underline" href={url} download={c.fileName || 'zeugnis.pdf'}>Herunterladen</a><span className="text-xs text-slate-600">{c.fileName} · SHA-256 <span className="font-mono">{c.fileSha.slice(0, 16)}…</span></span></div>;
}

/** Eine Zeile der Wertetabelle: Originaleingabe, Umrechnung und Urteil des Servers */
function ValueRow({ c, item, edit }: { c: CertCheck; item: SpecItem; edit: boolean }) {
  const r = rowOf(c, item.id);
  const [v, setV] = useState<RowInput>({ rawText: r?.rawText ?? '', unitCert: r?.unitCert ?? item.unit, textValue: r?.textValue ?? '', textOk: r?.textOk ?? null, remark: r?.remark ?? '' });
  const [pending, setPending] = useState(false);
  const save = async (n: RowInput) => { setPending(true); const res = await actC.rowSave(c.id, item.id, n); setPending(false); if (!res.ok) say(res); };
  const ev = r?.ev;
  const conv = ev && ev.shift !== null && ev.shift !== 0 && ev.loNorm ? `= ${dnum(ev.loNorm)}${ev.hiNorm ? ` – ${dnum(ev.hiNorm)}` : ''} ${item.unit}` : '';
  return (
    <tr className="border-t border-slate-100 align-top" data-testid={`cert-row-${item.name}`}>
      <td className="py-2 pr-3 font-semibold">{item.name}</td>
      <td className="py-2 pr-3 text-slate-700">{specText(item)}</td>
      <td className="py-2 pr-3">
        {item.kind === 'text' ? (
          <div className="space-y-1">
            <input aria-label={`${item.name}: Angabe im Zeugnis`} className="w-full min-w-40 rounded-lg border border-slate-200 px-2 py-1.5 text-sm" disabled={!edit} value={v.textValue} onChange={(e) => setV({ ...v, textValue: e.target.value })} onBlur={() => void save(v)} placeholder="Angabe im Zeugnis" />
            {edit && <div className="flex gap-2 text-xs">
              <label className="flex items-center gap-1"><input type="radio" name={`ok-${item.id}`} checked={v.textOk === true} onChange={() => { const n = { ...v, textOk: true }; setV(n); void save(n); }} /> erfüllt</label>
              <label className="flex items-center gap-1"><input type="radio" name={`ok-${item.id}`} checked={v.textOk === false} onChange={() => { const n = { ...v, textOk: false }; setV(n); void save(n); }} /> nicht erfüllt</label>
            </div>}
          </div>
        ) : (
          <div className="flex gap-1.5">
            <input aria-label={`${item.name}: Wert`} inputMode="decimal" className="w-28 rounded-lg border border-slate-200 px-2 py-1.5 text-sm" disabled={!edit} value={v.rawText} onChange={(e) => setV({ ...v, rawText: e.target.value })} onBlur={() => void save(v)} placeholder="z. B. 12,5 / < 0,05" />
            <input aria-label={`${item.name}: Einheit`} className="w-20 rounded-lg border border-slate-200 px-2 py-1.5 text-sm" disabled={!edit} value={v.unitCert} onChange={(e) => setV({ ...v, unitCert: e.target.value })} onBlur={() => void save(v)} placeholder="Einheit" />
          </div>
        )}
        {conv && <div className="mt-1 text-xs text-slate-600" data-testid="cert-conv">{r?.rawText} {r?.unitCert} {conv} (umgerechnet)</div>}
      </td>
      <td className="py-2">{pending ? <span className="text-xs text-slate-500">…</span> : ev ? <div><Chip v={ev.verdict} />{ev.note && <div className="mt-0.5 max-w-60 text-xs text-slate-600">{ev.note}</div>}</div> : <span className="text-xs text-slate-400">offen</span>}</td>
    </tr>
  );
}

function CheckDetail({ id }: { id: string }) {
  const { loaded } = useLoaded();
  const perm = usePerm();
  const orders = useStore((s) => s.orders);
  const [reason, setReason] = useState('');
  const [special, setSpecial] = useState(false);
  const c = checkById(id);
  const s = specById(c?.specId);
  if (!loaded) return <Empty>Wird geladen …</Empty>;
  if (!c || !s) return <Empty>Zeugnis nicht gefunden. <Link to="/pruef/zeugnisse" className="font-semibold text-brand-700 underline">Zur Übersicht</Link></Empty>;
  const edit = c.status === 'entwurf' && perm.role !== 'leser';
  const calc = verdictOf(c, s);
  const bad = unclearNames(c, s);
  const order = c.orderId ? orders.find((o) => o.id === c.orderId) : undefined;
  const prev = c.replacesId ? checkById(c.replacesId) : undefined, next = c.replacedBy ? checkById(c.replacedBy) : undefined;
  const run = async (p: Promise<{ ok: boolean; msg: string }>, ok: string) => { const r = await p; if (say(r as never, ok)) { setReason(''); setSpecial(false); } };
  return (
    <ToolFrame title={`${c.nr} · ${c.supplierName}`} icon={<LuFileBadge />} steps={STEPS} back={{ to: '/pruef/zeugnisse', label: 'Zeugnisprüfung' }}
      subtitle={<>Zeugnis {c.certNo}{c.certKind ? ` (${c.certKind})` : ''} · Charge {c.batch} · {fmtDate(c.certDate)}</>} status={STATUS_AMPEL[c.status]} statusLabel={CERT_STATUS_LABEL[c.status] + (c.verdict ? ` · ${VERDICT_TEXT[c.verdict]}` : '')}
      onExport={() => go(`/pruef/zeugnisse/${c.id}/druck`)} exportLabel="Druckansicht"
      banner={c.status === 'ersetzt' ? <Notice kind="warn">Ersetzt durch {next ? <Link to={`/pruef/zeugnisse/${next.id}`} className="font-semibold underline">{next.nr}</Link> : 'ein neueres Zeugnis'} – dieses Zeugnis zählt nicht mehr, sein Siegel bleibt erhalten.</Notice>
        : c.status === 'ungueltig' ? <Notice kind="err"><b>Ungültig gesetzt.</b> {c.voidReason}</Notice> : undefined}
      audit={{ type: 'pruef', id: c.id }}>
      <Card title="Werte aus dem Zeugnis" icon={<LuFileBadge />} right={<Chip v={bad.length ? 'unklar' : calc} />}>
        <p className="mb-2 text-xs text-slate-600">Vorgabe: <Link to={`/pruef/zeugnisse/vorgabe/${s.id}`} className="font-semibold text-brand-700 underline">{s.title}</Link> (Rev. {s.rev}). Tragen Sie die Werte so ein, wie sie im Zeugnis stehen – auch „&lt; 0,05“ oder „520 – 540“; die Einheit des Zeugnisses (z. B. GPa, N/mm²) rechnet die App exakt um. Gerundet wird nie vor dem Vergleich.</p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm"><thead className="text-xs uppercase tracking-wide text-slate-500"><tr><th className="pb-1 pr-3">Kennwert</th><th className="pb-1 pr-3">Soll</th><th className="pb-1 pr-3">Wert im Zeugnis</th><th className="pb-1">Urteil</th></tr></thead>
            <tbody>{s.items.map((it) => <ValueRow key={`${c.id}-${it.id}-${c.rows.length}-${c.status}`} c={c} item={it} edit={edit} />)}</tbody></table>
        </div>
        {bad.length > 0 && <p className="mt-2 text-xs font-semibold text-amber-800">Noch unklar: {bad.join(', ')}. „Unklar“ lässt sich nicht freigeben – bitte Eingabe oder Einheit klären.</p>}
      </Card>

      <Card title="Aktionen">
        <div className="space-y-3">
          {c.status === 'entwurf' && (
            <div className="flex flex-wrap items-end gap-2">
              <Btn icon={<LuCheck />} disabled={!perm.submit || bad.length > 0 || !c.fileKey} data-testid="cert-submit" onClick={() => run(actC.submit(c.id), 'Geprüft – zur Freigabe bereit.')}>Zur Freigabe einreichen</Btn>
              {!perm.submit && <span className="text-xs text-slate-600">Einreichen ab Bearbeiter.</span>}
            </div>
          )}
          {c.status === 'geprueft' && (
            <div className="space-y-3">
              <Notice kind={c.verdict === 'io' ? 'ok' : 'warn'}>Ergebnis der Prüfung: <b>{VERDICT_TEXT[c.verdict]}</b> {c.verdict === 'nio' ? 'Freigeben sperrt die Ware über eine Fehlermeldung (oder verknüpft die vorhandene). Alternativ eine bewusste Sonderfreigabe mit Begründung.' : 'Mit der Freigabe wird das Zeugnis gesiegelt.'}</Notice>
              {perm.approve ? (
                <div className="space-y-2">
                  {c.verdict === 'nio' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={special} onChange={(e) => setSpecial(e.target.checked)} data-testid="cert-special" /> Sonderfreigabe trotz n.i.O. erteilen (Begründung Pflicht)</label>}
                  {(special || false) && <TextField label={`Begründung (mind. ${MIN_REASON} Zeichen)`} multiline rows={2} value={reason} onChange={setReason} />}
                  <Btn variant={c.verdict === 'nio' && !special ? 'danger' : 'success'} icon={<LuShieldCheck />} data-testid="cert-release" onClick={() => run(actC.release(c.id, { special: special && c.verdict === 'nio', reason }), 'Freigegeben und gesiegelt.')}>
                    {c.verdict === 'nio' ? (special ? 'Sonderfreigabe erteilen' : 'Als n.i.O. freigeben (Fehlermeldung anlegen)') : 'Freigeben (Siegel)'}
                  </Btn>
                </div>
              ) : <p className="text-xs text-slate-600">Die Freigabe erteilt die QM-Leitung.</p>}
              {perm.submit && <div className="flex flex-wrap items-end gap-2"><div className="w-72"><TextField label="Grund zum Zurückgeben (mind. 5 Zeichen)" value={reason} onChange={setReason} /></div><Btn variant="soft" onClick={() => run(actC.giveBack(c.id, reason), 'Zurück in den Entwurf.')}>Zurück in den Entwurf</Btn></div>}
            </div>
          )}
          {c.status === 'freigegeben' && (
            <div className="flex flex-wrap items-end gap-2">
              <Btn variant="soft" icon={<LuFilePlus />} data-testid="cert-replace" disabled={perm.role === 'leser'} onClick={() => startNewCert({ replacesId: c.id })}>Ersatzzeugnis anlegen (Korrektur)</Btn>
              {perm.approve && <><div className="w-72"><TextField label={`Grund „ungültig“ (mind. ${MIN_REASON} Zeichen)`} value={reason} onChange={setReason} /></div><Btn variant="danger" icon={<LuX />} data-testid="cert-void" onClick={() => run(actC.voidCheck(c.id, reason), 'Ungültig gesetzt.')}>Ungültig setzen</Btn></>}
            </div>
          )}
          {(c.status === 'entwurf' || c.status === 'geprueft') && perm.submit && (
            <div className="flex flex-wrap items-end gap-2"><div className="w-72"><TextField label="Grund zum Verwerfen (mind. 5 Zeichen)" value={reason} onChange={setReason} /></div><Btn variant="secondary" icon={<LuTrash2 />} data-testid="cert-discard" onClick={() => run(actC.voidCheck(c.id, reason), 'Verworfen (bleibt im Verlauf).')}>Entwurf verwerfen</Btn></div>
          )}
        </div>
      </Card>

      <Card title="Angaben und Siegel">
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <div><dt className="inline text-slate-500">Erfasst: </dt><dd className="inline">{c.createdBy} · {fmtDateTime(c.createdAt)}</dd></div>
          {c.checkedAt && <div><dt className="inline text-slate-500">Geprüft: </dt><dd className="inline">{c.checkedBy} · {fmtDateTime(c.checkedAt)}</dd></div>}
          {c.releasedAt && <div><dt className="inline text-slate-500">Freigegeben: </dt><dd className="inline">{c.releasedBy} · {fmtDateTime(c.releasedAt)}{c.selfReleased && ' · Selbstfreigabe (keine zweite Person mit Freigabe-Recht)'}</dd></div>}
          {c.hash && <div><dt className="inline text-slate-500">Siegel (SHA-256): </dt><dd className="inline font-mono text-xs">{c.hash.slice(0, 32)}…</dd></div>}
          {c.verdictReason && <div className="sm:col-span-2"><dt className="inline text-slate-500">Begründung: </dt><dd className="inline">{c.verdictReason}</dd></div>}
          {order && <div><dt className="inline text-slate-500">Prüfauftrag: </dt><dd className="inline"><Link to={`/pruef/${order.id}`} className="font-semibold text-brand-700 underline">{order.nr}</Link></dd></div>}
          {c.defectId && <div><dt className="inline text-slate-500">Fehlermeldung: </dt><dd className="inline"><Link to={`/fehler/${c.defectId}`} className="font-semibold text-brand-700 underline">öffnen</Link> (gesperrt)</dd></div>}
          {prev && <div><dt className="inline text-slate-500">Ersetzt: </dt><dd className="inline"><Link to={`/pruef/zeugnisse/${prev.id}`} className="font-semibold text-brand-700 underline">{prev.nr}</Link></dd></div>}
          {c.articleText && <div><dt className="inline text-slate-500">Artikel: </dt><dd className="inline">{c.articleText}</dd></div>}
        </dl>
      </Card>
      <Card title="Zeugnis-PDF"><PdfPreview c={c} /></Card>
    </ToolFrame>
  );
}

// =============================================================================================================================
// Druckansicht
export function ZeugnisPrint({ id }: { id: string }) {
  const { loaded } = useLoaded();
  const c = checkById(id), s = specById(c?.specId);
  if (!loaded) return <Empty>Wird geladen …</Empty>;
  if (!c || !s) return <Empty>Zeugnis nicht gefunden.</Empty>;
  const T = 'border border-slate-300 px-2 py-1 align-top';
  return (
    <PrintDoc docType="Zeugnisprüfung" docNo={c.nr} title={`Zeugnis ${c.certNo} · ${c.supplierName}`} subtitle={`Charge ${c.batch} · Zeugnisdatum ${fmtDate(c.certDate)}`} status={c.status === 'freigegeben' ? 'freigegeben' : c.status === 'geprueft' ? 'in_pruefung' : 'entwurf'}
      voidLabel={c.status === 'ungueltig' ? 'UNGÜLTIG' : c.status === 'ersetzt' ? 'ERSETZT' : undefined} created={{ by: c.createdBy, at: c.createdAt }} released={c.releasedAt ? { by: c.releasedBy, at: c.releasedAt, hash: c.hash } : null}
      back={{ to: `/pruef/zeugnisse/${c.id}`, label: 'Zurück zum Zeugnis' }} entity={{ type: 'pruef', id: c.id }}
      signatures={[{ role: 'Erfasst', name: c.createdBy, at: c.createdAt }, { role: 'Geprüft', name: c.checkedBy, at: c.checkedAt, electronic: !!c.checkedAt }, { role: 'Freigegeben (QM-Leitung)', name: c.releasedBy, at: c.releasedAt, electronic: !!c.releasedAt }]}
      meta={[['Lieferant', c.supplierName], ['Zeugnisart', c.certKind || '–'], ['Vorgabe', `${s.title} (Rev. ${s.rev})`], ['Datei', `${c.fileName || '–'}${c.fileSha ? ` · SHA-256 ${c.fileSha.slice(0, 16)}…` : ''}`],
        ['Ergebnis', c.verdict ? `${VERDICT_TEXT[c.verdict]}${c.verdictReason ? ` – ${c.verdictReason}` : ''}` : 'noch offen'], ...(c.selfReleased ? [['Hinweis', 'Selbstfreigabe: keine zweite Person mit Freigabe-Recht in der Firma'] as [string, string]] : []),
        ...(c.status === 'ungueltig' ? [['Ungültig', c.voidReason] as [string, string]] : [])]}>
      <DocSection k="1" title="Werte im Vergleich mit den Sollwerten">
        <table className="w-full border-collapse text-[11px]">
          <thead><tr>{['Kennwert', 'Soll', 'Wert im Zeugnis', 'Umrechnung', 'Urteil'].map((h) => <th key={h} className={T + ' bg-slate-100 text-left'}>{h}</th>)}</tr></thead>
          <tbody>{s.items.map((it) => { const r = rowOf(c, it.id); const ev = r?.ev; return (
            <tr key={it.id}><td className={T}>{it.name}</td><td className={T}>{specText(it)}</td>
              <td className={T}>{it.kind === 'text' ? `${r?.textValue ?? ''}${r?.textOk === true ? ' (erfüllt)' : r?.textOk === false ? ' (nicht erfüllt)' : ''}` : `${r?.rawText ?? ''} ${r?.unitCert ?? ''}`}</td>
              <td className={T}>{ev && ev.shift ? `= ${dnum(ev.loNorm)}${ev.hiNorm ? ` – ${dnum(ev.hiNorm)}` : ''} ${it.unit}` : ev?.loNorm ? '–' : ''}</td>
              <td className={T + ' font-bold'}>{ev ? VERDICT_TEXT[ev.verdict] : 'offen'}{ev?.note ? ` – ${ev.note}` : ''}</td></tr>); })}</tbody>
        </table>
        <p className="mt-2 text-[10px] text-slate-600">Es wird exakt gerechnet; gerundet wird nie vor dem Vergleich mit dem Sollwert.</p>
      </DocSection>
      <DocSection k="2" title="Siegel">
        {c.hash ? <p className="text-[11px]">SHA-256 <span className="font-mono">{c.hash}</span>, gesiegelt von {c.releasedBy} am {fmtDateTime(c.releasedAt ?? '')}.</p> : <p className="text-[11px]">Noch nicht freigegeben – kein Siegel.</p>}
      </DocSection>
    </PrintDoc>
  );
}

// =============================================================================================================================
// Bausteine für andere Seiten
/** Im Abschluss-Schritt eines Prüfauftrags: Hinweis zur Zeugnispflicht und Ausnahme (nur QM-Leitung) */
export function CertGateBox({ o, exception, onException }: { o: PruefAuftrag; exception: string; onException: (v: string) => void }) {
  const { checks } = useLoaded();
  const role = useStore((s) => s.role);
  const on = useStore((s) => featureOn(s.features, 'zeugnis'));
  if (!on || !o.certRequired) return null;
  const good = checks.some((c) => c.orderId === o.id && c.status === 'freigegeben' && (c.verdict === 'io' || c.verdict === 'sonder'));
  if (good) return <Notice kind="ok"><LuCheck className="mr-1 inline" />Freigegebenes Zeugnis liegt vor.</Notice>;
  return (
    <div className="space-y-2" data-testid="cert-gate">
      <Notice kind="warn"><LuTriangleAlert className="mr-1 inline" /><b>Zeugnis verlangt.</b> Zu diesem Prüfauftrag fehlt ein freigegebenes Zeugnis (i.O. oder Sonderfreigabe). <button type="button" className="font-semibold underline" onClick={() => startNewCert({ orderId: o.id })}>Zeugnis erfassen</button>. Ein n.i.O.-Ergebnis des Auftrags braucht kein Zeugnis.</Notice>
      {role === 'leitung' && <TextField label={`Oder Ausnahme begründen (QM-Leitung, mind. ${MIN_REASON} Zeichen)`} value={exception} onChange={onException} placeholder="z. B. Eilauftrag Kunde, Zeugnis folgt nach" />}
    </div>
  );
}

/** Karte im Prüfauftrag: Zeugnisse zum Auftrag und Zeugnispflicht */
export function OrderCertCard({ o }: { o: PruefAuftrag }) {
  const { checks } = useLoaded();
  const on = useStore((s) => featureOn(s.features, 'zeugnis'));
  if (!on) return null;
  const mine = checks.filter((c) => c.orderId === o.id);
  void certsOfOrder; void orderHasGoodCert;
  if (!o.certRequired && mine.length === 0) return null;
  return (
    <Card title="Zeugnis" icon={<LuFileBadge />} right={<Btn small variant="soft" icon={<LuFilePlus />} onClick={() => startNewCert({ orderId: o.id })}>Zeugnis erfassen</Btn>}>
      <p className="mb-2 text-sm">{o.certRequired ? <>Für diesen Artikel wird ein freigegebenes Zeugnis <b>verlangt</b> – ohne Zeugnis lässt sich der Auftrag nicht mit i.O. abschließen.</> : 'Zeugnis nicht verlangt (freiwillig erfasst).'}{o.certException && <> <b>Ausnahme durch QM-Leitung:</b> {o.certException}</>}</p>
      {mine.length === 0 ? <p className="text-xs text-slate-500">Noch kein Zeugnis zugeordnet.</p> : (
        <ul className="space-y-1 text-sm">{mine.map((c) => <li key={c.id} className="flex flex-wrap items-center gap-2"><Link to={`/pruef/zeugnisse/${c.id}`} className="font-mono font-bold text-brand-700 underline">{c.nr}</Link><span>Zeugnis {c.certNo} · Charge {c.batch}</span><StatusChip c={c} /></li>)}</ul>
      )}
    </Card>
  );
}

/** Zeugniskennzahl eines Lieferanten (nur anzeigen; fließt nicht in die Scorecard-Note) */
export function CertKpiCard({ supplierId }: { supplierId: string }) {
  const { checks, loaded } = useLoaded();
  const orders = useStore((s) => s.orders);
  const on = useStore((s) => featureOn(s.features, 'zeugnis'));
  const sup = suppliersOf().find((x) => x.id === supplierId);
  if (!on || !sup) return null;
  const k: CertKpi = certKpi(supplierId, checks.map((c) => ({ supplierId: c.supplierId, status: c.status, verdict: c.verdict, releasedAt: c.releasedAt ?? '' })),
    orders.map((o) => ({ id: o.id, supplierId: o.supplierId, supplierText: o.supplier, certRequired: !!o.certRequired, certException: o.certException ?? '', stage: o.stage, createdAt: o.createdAt })),
    new Set(checks.filter((c) => c.orderId && c.status === 'freigegeben' && (c.verdict === 'io' || c.verdict === 'sonder')).map((c) => c.orderId as string)), todayISO(), (t) => supplierOfText(t)?.id === sup.id);
  const unassigned = unassignedRequired(orders.map((o) => ({ id: o.id, supplierId: o.supplierId, supplierText: o.supplier, certRequired: !!o.certRequired, certException: o.certException ?? '', stage: o.stage, createdAt: o.createdAt })), (t) => !!supplierOfText(t), todayISO());
  return (
    <Card title="Zeugnisse (letzte 12 Monate)" icon={<LuFileBadge />} right={<Link to="/pruef/zeugnisse" className="text-xs font-semibold text-brand-700 underline">Zeugnisprüfung</Link>}>
      {!loaded ? <Empty>Wird geladen …</Empty> : (
        <div data-testid="cert-kpi">
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label="Zeugnisse i.O." value={k.rate === null ? '–' : `${Math.round(k.rate * 100)} %`} sub={k.basis} />
            <Stat label="Zeugnis verlangt → vorhanden" value={`${k.withCert} von ${k.required}`} sub={k.exceptions ? `${k.exceptions} Ausnahme(n) der QM-Leitung` : undefined} />
            <Stat label="Sonderfreigaben" value={k.sonder} />
          </div>
          <p className="mt-2 text-xs text-slate-600">Eine Prozentzahl erscheint ab {KPI_MIN_CERTS} freigegebenen Zeugnissen im Zeitraum; darunter zählen nur die Zahlen. Die Kennzahl wird nur angezeigt und fließt nicht in die Scorecard-Note ein.{k.viaName > 0 && <> {k.viaName} Prüfauftrag/-aufträge ohne Lieferanten-Verweis wurden über den Namen zugeordnet.</>}</p>
          {unassigned > 0 && <p className="mt-1 text-xs font-semibold text-amber-800">Firmenweit {unassigned} Prüfaufträge mit Zeugnispflicht konnten keinem Lieferanten zugeordnet werden (nur Freitext-Name).</p>}
        </div>
      )}
    </Card>
  );
}
void CERT_RESULT_LABEL; void Ampel;
