// Bildanleitung („IKEA-Anleitung“, AP 5c): Schritt-für-Schritt mit Foto, Markierungen und Piktogrammen statt Textwüste.
// Inhaltsart 'anleitung' der Dokumentenlenkung – Revisionen, Freigabe mit Siegel, Archiv und Lesebestätigung kommen unverändert von dort.
// Editor im Entwurf, Schritt-Ansicht (auch für die Werker-Ansicht am Tablet in 5d) und Druck.
import { createElement, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import type { IconType } from 'react-icons';
import {
  LuArrowDown, LuArrowUp, LuBan, LuBookImage, LuCircleCheck, LuCircleX, LuCopy, LuDroplet, LuEye, LuFlame, LuGrab, LuImagePlus, LuPlus, LuRotateCw, LuRuler, LuSparkles,
  LuSprayCan, LuTimer, LuTrash2, LuTriangleAlert, LuUndo2, LuWrench, LuX, LuZap, LuCheck, LuChevronLeft, LuChevronRight, LuFactory, LuLayoutGrid, LuLogOut, LuBookOpenCheck, LuLoader,
} from 'react-icons/lu';
import type { Bildanleitung, DokRevision, Dokument, GuideLevel, GuidePicto, GuideStep, PkFarbe, PkMark, PkMarkTyp, PkPsa } from '../types';
import { act, useStore } from '../lib/store';
import { Link, go } from '../lib/router';
import { defaultMe } from '../lib/tasks';
import { mustRead, readDue, validRev } from '../lib/dokLogic';
import { aiGuideSteps } from '../lib/guideAi';
import { AI_SHORT } from '../lib/aiBackend';
import { cx, fmtDate, uid } from '../lib/util';
import { toast } from '../lib/toast';
import { actD } from '../lib/dokStore';
import { activeWorkplaces } from '../lib/pkLogic';
import { refForText } from '../lib/articles';
import { GUIDE_MAX, GUIDE_PICTOS, LEVEL_LABEL, PICTO_KEYS, PSA_KEYS, guideBlockers, guideHints, moveStep, newGuideStep, type GuideDraftStep, type PictoGroup } from '../lib/guideLogic';
import { MARK_FARBE, MARK_TOOLS, MarkShapes, PSA_ICON, TYP_LABEL, usePhotoUrl } from './Pruefkarte';
import { ArticlePicker } from '../components/ArticlePicker';
import { VideoClip, VideoPick } from '../components/Video';
import { actV } from '../lib/videoStore';
import { videoHint } from '../lib/videoLogic';
import { Btn, Card, Empty, Notice, SelectField, TextField, Toaster } from '../components/ui';

// ---------- Piktogramme ----------
const ICON: Record<GuidePicto, IconType> = {
  ...(PSA_ICON as Record<PkPsa, IconType>),
  achtung: LuTriangleAlert, strom: LuZap, heiss: LuFlame, quetsch: LuGrab, verboten: LuBan,
  drehmoment: LuRotateCw, werkzeug: LuWrench, messen: LuRuler, sicht: LuEye, zeit: LuTimer, reinigen: LuSprayCan, oel: LuDroplet, ok: LuCircleCheck, nok: LuCircleX,
};
// Farben nach ISO 7010: Gebot blau, Warnung gelb/schwarz, Verbot rot; Tätigkeit dunkel, Ergebnis grün/rot
const GROUP_STYLE: Record<PictoGroup, { bg: string; fg: string; ring: string }> = {
  psa: { bg: '#005387', fg: '#fff', ring: '#fff' }, warn: { bg: '#FFD400', fg: '#111827', ring: '#111827' }, verbot: { bg: '#E3001B', fg: '#fff', ring: '#fff' },
  tun: { bg: '#1F2937', fg: '#fff', ring: '#fff' }, ok: { bg: '#00A651', fg: '#fff', ring: '#fff' }, nok: { bg: '#E3001B', fg: '#fff', ring: '#fff' },
};
export function PictoIcon({ p, size = 40, title }: { p: GuidePicto; size?: number; title?: boolean }) {
  const st = GROUP_STYLE[GUIDE_PICTOS[p].group];
  const warn = GUIDE_PICTOS[p].group === 'warn';
  return (
    <span className="inline-flex shrink-0 items-center justify-center" title={title === false ? undefined : GUIDE_PICTOS[p].label} role="img" aria-label={GUIDE_PICTOS[p].label}
      style={{ width: size, height: size, background: st.bg, color: st.fg, borderRadius: warn ? size * 0.18 : 9999, border: `${Math.max(2, size * 0.06)}px solid ${st.ring}`, transform: warn ? 'rotate(0deg)' : undefined, boxShadow: '0 1px 4px rgba(0,0,0,.25)' }}>
      {createElement(ICON[p], { size: size * 0.56, strokeWidth: 2.4, 'aria-hidden': true })}
    </span>
  );
}
export const LEVEL_STYLE: Record<GuideLevel, { border: string; bg: string; text: string }> = {
  info: { border: '#CBD5E1', bg: '#FFFFFF', text: '#0F172A' }, achtung: { border: '#F59E0B', bg: '#FFFBEB', text: '#78350F' }, gefahr: { border: '#DC2626', bg: '#FEF2F2', text: '#7F1D1D' },
};

// ---------- Foto mit Markierungen (gleiche Geometrie wie die Prüfkarte) ----------
export function GuidePhoto({ step, className, edit, onMarks, tool, farbe }: { step: GuideStep; className?: string; edit?: boolean; onMarks?: (m: PkMark[], what: string) => void; tool?: PkMarkTyp; farbe?: PkFarbe }) {
  const url = usePhotoUrl(step.photo);
  const area = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<PkMark | null>(null);
  if (!step.photo) return null;
  const W = step.photoW || 1600, H = step.photoH || 1200;
  const pt = (e: RPointerEvent) => { const b = area.current!.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), y: Math.min(1, Math.max(0, (e.clientY - b.top) / b.height)) }; };
  const down = (e: RPointerEvent<HTMLDivElement>) => { if (!edit || !onMarks) return; e.currentTarget.setPointerCapture(e.pointerId); const p = pt(e); setDraft({ id: uid(), typ: tool ?? 'pfeil', farbe: farbe ?? 'gelb', x1: p.x, y1: p.y, x2: p.x, y2: p.y }); };
  const move = (e: RPointerEvent<HTMLDivElement>) => { if (draft) { const p = pt(e); setDraft({ ...draft, x2: p.x, y2: p.y }); } };
  const up = () => { if (draft && onMarks && Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) > 0.015) onMarks([...step.marks, draft], `${TYP_LABEL[draft.typ]} eingezeichnet (${draft.farbe})`); setDraft(null); };
  const marks = draft ? [...step.marks, draft] : step.marks;
  return (
    <div ref={area} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDraft(null)} data-testid="guide-photo"
      className={cx('relative w-full select-none overflow-hidden rounded-xl bg-slate-100', edit && onMarks && 'cursor-crosshair touch-none', className)} style={{ aspectRatio: `${W} / ${H}` }}>
      {url && <img src={url} alt={step.title} draggable={false} className="absolute inset-0 h-full w-full object-contain" />}
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}>{marks.map((m) => <MarkShapes key={m.id} m={m} W={W} H={H} />)}</svg>
    </div>
  );
}

// ---------- Ein Schritt, wie ihn der Werker sieht (Karte, Druck, Tablet) ----------
export function GuideStepView({ step, n, total, size = 'md' }: { step: GuideStep; n: number; total: number; size?: 'sm' | 'md' | 'lg' }) {
  const L = LEVEL_STYLE[step.level];
  const big = size === 'lg';
  return (
    <article className={cx('avoid-break flex h-full flex-col overflow-hidden rounded-2xl border-[3px]', big ? 'gap-3 p-4' : 'gap-2 p-3')} style={{ borderColor: L.border, background: L.bg }} data-testid="guide-step-view" aria-label={`Schritt ${n} von ${total}`}>
      <header className="flex items-start gap-3">
        <span className={cx('flex shrink-0 items-center justify-center rounded-full bg-slate-900 font-black text-white', big ? 'h-16 w-16 text-3xl' : size === 'sm' ? 'h-9 w-9 text-lg' : 'h-11 w-11 text-xl')}>{n}</span>
        <h3 className={cx('min-w-0 flex-1 font-extrabold leading-tight', big ? 'text-3xl' : size === 'sm' ? 'text-base' : 'text-lg')} style={{ color: L.text }}>{step.title || <span className="text-slate-400">(ohne Titel)</span>}</h3>
        {step.pictos.length > 0 && <div className="flex shrink-0 gap-1.5">{step.pictos.map((p) => <PictoIcon key={p} p={p} size={big ? 64 : size === 'sm' ? 30 : 40} />)}</div>}
      </header>
      {step.video && <VideoClip video={step.video} size={big ? 'lg' : size === 'sm' ? 'sm' : 'md'} />}
      {step.photo ? <GuidePhoto step={step} /> : <div className={cx('flex flex-1 items-center justify-center rounded-xl border-2 border-dashed border-slate-300 text-slate-400', big ? 'min-h-[220px]' : 'min-h-[110px]')}><LuBookImage className={big ? 'text-5xl' : 'text-3xl'} aria-hidden /></div>}
      {(step.hint || step.level !== 'info') && (
        <p className={cx('flex items-start gap-2 font-semibold', big ? 'text-xl' : 'text-sm')} style={{ color: L.text }}>
          {step.level !== 'info' && <LuTriangleAlert className={cx('mt-0.5 shrink-0', big ? 'text-2xl' : '')} aria-hidden />}
          <span>{step.level === 'gefahr' ? 'GEFAHR: ' : step.level === 'achtung' ? 'Achtung: ' : ''}{step.hint}</span>
        </p>
      )}
    </article>
  );
}

/** Kopf der Anleitung: Arbeitsplatz, Artikel, Dauer, Schutzausrüstung, Werkzeuge */
export function GuideHead({ g, size = 'md' }: { g: Bildanleitung; size?: 'md' | 'lg' }) {
  const big = size === 'lg';
  return (
    <div className={cx('flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white', big ? 'p-4 text-lg' : 'p-3 text-sm')}>
      {g.psa.length > 0 && <div className="flex gap-1.5" aria-label="Schutzausrüstung">{g.psa.map((p) => <PictoIcon key={p} p={p} size={big ? 56 : 36} />)}</div>}
      <div className="min-w-0 flex-1 text-slate-700">
        {g.machine && <div><b className="text-slate-900">Arbeitsplatz:</b> {g.machine}</div>}
        {g.article && <div><b className="text-slate-900">Artikel:</b> {g.article}</div>}
        {g.tools.length > 0 && <div><b className="text-slate-900">Werkzeug:</b> {g.tools.join(', ')}</div>}
      </div>
      {g.minutes && <div className={cx('flex items-center gap-1.5 font-bold text-slate-800', big && 'text-2xl')}><LuTimer aria-hidden /> {g.minutes} min</div>}
    </div>
  );
}

// ---------- Editor im Dokument ----------
const LEVELS: GuideLevel[] = ['info', 'achtung', 'gefahr'];
export function GuideEditor({ d, r, edit }: { d: Dokument; r: DokRevision; edit: boolean }) {
  const s = useStore((x) => x);
  const g = r.guide;
  const [tool, setTool] = useState<PkMarkTyp>('pfeil');
  const [farbe, setFarbe] = useState<PkFarbe>('gelb');
  const [busy, setBusy] = useState<string | null>(null);
  const [vbusy, setVbusy] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  if (!g) return <Empty>Diese Fassung hat keine Bildanleitung.</Empty>;
  const wps = activeWorkplaces(s);
  const setG = (f: (cur: Bildanleitung) => Bildanleitung, what: string) => actD.updateGuide(d.id, f, what);
  const addStep = (after?: GuideStep) => {
    if (g.steps.length >= GUIDE_MAX.steps) { toast(`Höchstens ${GUIDE_MAX.steps} Schritte – lieber in zwei Anleitungen teilen.`, 'warn'); return; }
    const st = after ? { ...after, id: uid(), title: after.title, marks: after.marks.map((m) => ({ ...m, id: uid() })) } : newGuideStep(uid());
    const i = after ? g.steps.findIndex((x) => x.id === after.id) + 1 : g.steps.length;
    setG((c) => ({ ...c, steps: [...c.steps.slice(0, i), st, ...c.steps.slice(i)] }), after ? `Schritt ${i} kopiert → Schritt ${i + 1}` : `Schritt ${i + 1} hinzugefügt`);
  };
  const pick = async (stepId: string, f?: File) => { if (!f) return; setBusy(stepId); if (await actD.attachGuidePhoto(d.id, stepId, f)) toast('Foto gespeichert und mit SHA-256 gesichert.'); setBusy(null); };
  const blockers = r.status === 'entwurf' ? guideBlockers(g) : [];
  return (
    <div className="space-y-4" data-testid="guide-editor">
      <Card title="Arbeitsplatz & Ausrüstung" icon={<LuBookImage />} right={<span className="flex flex-wrap gap-1.5">{r.status === 'gueltig' && g.machine && <Link to={`/karten/${encodeURIComponent(g.machine)}/anleitung/${d.id}`} className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white" data-testid="guide-open-tablet"><LuFactory aria-hidden /> Am Tablet ansehen</Link>}<Btn small variant="secondary" icon={<LuEye />} onClick={() => setPreview(!preview)} data-testid="guide-preview-toggle">{preview ? 'Bearbeiten' : 'Vorschau'}</Btn></span>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Arbeitsplatz / Maschine" value={g.workplaceId ?? ''} disabled={!edit} placeholder="– keiner (nicht in der Werker-Ansicht) –"
            options={wps.map((w) => ({ value: w.id, label: `${w.name} · ${w.team}` }))}
            onChange={(v) => { const w = wps.find((x) => x.id === v); setG((c) => ({ ...c, workplaceId: w?.id ?? null, machine: w?.name ?? '' }), `Arbeitsplatz: ${w ? `„${w.name}“` : '(keiner)'}`); }}
            hint="Die Anleitung erscheint dann in der Werker-Ansicht dieses Arbeitsplatzes (Stammdaten wie bei den Prüfkarten)." />
          <ArticlePicker label="Artikel (optional)" show="label" value={g.article} articleRef={g.articleRef} disabled={!edit} testId="guide-article"
            onPick={(h) => setG((c) => ({ ...c, article: `${h.articleNo} · ${h.name}`, articleRef: h.ref }), `Artikel: „${h.articleNo} · ${h.name}“`)}
            onText={(t) => setG((c) => ({ ...c, article: t.trim(), articleRef: refForText(t) }), `Artikel: „${t.trim() || '(keiner)'}“`)} />
          <TextField label="Werkzeuge / Hilfsmittel (mit Komma trennen)" value={g.tools.join(', ')} disabled={!edit} placeholder="z. B. Drehmomentschlüssel 25 Nm, Lehre L-12"
            onCommit={(v) => { const tools = v.split(',').map((x) => x.trim()).filter(Boolean).slice(0, GUIDE_MAX.tools).map((x) => x.slice(0, GUIDE_MAX.tool)); setG((c) => ({ ...c, tools }), `Werkzeuge: ${tools.join(', ') || '(keine)'}`); }} />
          <TextField label="Dauer in Minuten (optional)" type="number" min="1" max="600" value={g.minutes ? String(g.minutes) : ''} disabled={!edit}
            onCommit={(v) => { const n = Math.round(Number(v)); const m = n >= 1 && n <= 600 ? n : null; setG((c) => ({ ...c, minutes: m }), `Dauer: ${m ? `${m} min` : '(keine)'}`); }} />
        </div>
        <div className="mt-3">
          <span className="mb-1 block text-xs font-semibold text-slate-700">Schutzausrüstung für die ganze Anleitung</span>
          <div className="flex flex-wrap gap-2">
            {PSA_KEYS.map((p) => { const on = g.psa.includes(p); return (
              <button key={p} type="button" aria-pressed={on} disabled={!edit} onClick={() => setG((c) => ({ ...c, psa: on ? c.psa.filter((x) => x !== p) : [...c.psa, p] }), `Schutzausrüstung ${on ? 'entfernt' : 'ergänzt'}: ${GUIDE_PICTOS[p].label}`)}
                className={cx('flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs font-semibold disabled:cursor-not-allowed', on ? 'border-brand-700 bg-brand-50 text-brand-900' : 'border-slate-300 bg-white text-slate-700')} data-testid={`guide-psa-${p}`}>
                <span className={on ? '' : 'opacity-40 grayscale'}><PictoIcon p={p} size={28} title={false} /></span>{GUIDE_PICTOS[p].label}
              </button>
            ); })}
          </div>
        </div>
      </Card>

      {preview ? (
        <div className="space-y-3" data-testid="guide-preview">
          <GuideHead g={g} />
          {g.steps.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{g.steps.map((st, i) => <GuideStepView key={st.id} step={st} n={i + 1} total={g.steps.length} />)}</div> : <Empty>Noch kein Schritt.</Empty>}
        </div>
      ) : (
        <Card title={`Schritte (${g.steps.length})`} icon={<LuBookImage />} right={edit ? <Btn small icon={<LuPlus />} onClick={() => addStep()} data-testid="guide-add">Schritt</Btn> : undefined}>
          {edit && g.steps.some((x) => x.photo) && (
            <div className="no-print mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-2 text-xs">
              <span className="font-semibold text-slate-700">Zeichnen im Foto:</span>
              <div className="inline-flex rounded-full border border-slate-200 bg-white p-0.5" role="radiogroup" aria-label="Zeichenwerkzeug">
                {MARK_TOOLS.filter((t) => t.typ !== 'nullpunkt').map((t) => <button key={t.typ} type="button" role="radio" aria-checked={tool === t.typ} onClick={() => { setTool(t.typ); setFarbe(t.farbe); }} className={cx('inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold', tool === t.typ ? 'bg-brand-700 text-white' : 'text-slate-700 hover:bg-slate-100')}>{t.icon}{t.label}</button>)}
              </div>
              <div className="flex items-center gap-1" role="radiogroup" aria-label="Farbe">{(Object.keys(MARK_FARBE) as PkFarbe[]).map((f) => <button key={f} type="button" role="radio" aria-checked={farbe === f} aria-label={`Farbe ${f}`} onClick={() => setFarbe(f)} className={cx('h-6 w-6 rounded-full border-2', farbe === f ? 'border-slate-900 ring-2 ring-slate-300' : 'border-white shadow')} style={{ background: MARK_FARBE[f] }} />)}</div>
            </div>
          )}
          {g.steps.length === 0 ? <Empty>{edit ? 'Noch kein Schritt. Ein Schritt = eine Handlung: kurzer Titel, Foto, Pfeil – fertig.' : 'Noch kein Schritt.'}</Empty> : (
            <ol className="space-y-3">
              {g.steps.map((st, i) => (
                <li key={st.id} className="rounded-2xl border-2 p-3" style={{ borderColor: LEVEL_STYLE[st.level].border, background: LEVEL_STYLE[st.level].bg }} data-testid="guide-step">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-900 text-lg font-black text-white">{i + 1}</span>
                    <div className="min-w-0 flex-1"><TextField label={`Titel (${st.title.trim().length}/${GUIDE_MAX.title})`} value={st.title} disabled={!edit} placeholder="z. B. Teil in die Vorrichtung einlegen" error={edit && st.title.trim().length > GUIDE_MAX.title ? 'zu lang' : undefined}
                      onCommit={(v) => actD.setGuideStep(d.id, st.id, { title: v.trim().slice(0, GUIDE_MAX.title) })} name="guide-title" /></div>
                    {edit && (
                      <div className="flex gap-1">
                        <Btn small variant="secondary" icon={<LuArrowUp />} aria-label="nach oben" disabled={i === 0} onClick={() => setG((c) => ({ ...c, steps: moveStep(c.steps, st.id, -1) }), `Schritt ${i + 1} nach oben verschoben`)}> </Btn>
                        <Btn small variant="secondary" icon={<LuArrowDown />} aria-label="nach unten" disabled={i === g.steps.length - 1} onClick={() => setG((c) => ({ ...c, steps: moveStep(c.steps, st.id, 1) }), `Schritt ${i + 1} nach unten verschoben`)}> </Btn>
                        <Btn small variant="secondary" icon={<LuCopy />} aria-label="kopieren" onClick={() => addStep(st)}> </Btn>
                        <Btn small variant="danger" icon={<LuTrash2 />} aria-label="Schritt löschen" onClick={() => setG((c) => ({ ...c, steps: c.steps.filter((x) => x.id !== st.id) }), `Schritt ${i + 1} entfernt („${st.title || 'ohne Titel'}“)`)}> </Btn>
                      </div>
                    )}
                  </div>
                  <div className="mt-2 grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    <div className="space-y-2">
                      {st.photo ? (
                        <>
                          <GuidePhoto step={st} edit={edit} tool={tool} farbe={farbe} onMarks={(m, what) => actD.setGuideStep(d.id, st.id, { marks: m }, what)} />
                          {edit && (
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              <label className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-white px-2.5 py-1 font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"><LuImagePlus aria-hidden />{busy === st.id ? 'Wird gespeichert …' : 'Anderes Foto'}<input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { void pick(st.id, e.target.files?.[0]); e.target.value = ''; }} /></label>
                              <Btn small variant="secondary" icon={<LuUndo2 />} disabled={!st.marks.length} onClick={() => actD.setGuideStep(d.id, st.id, { marks: st.marks.slice(0, -1) }, `${TYP_LABEL[st.marks[st.marks.length - 1].typ]} entfernt`)}>Rückgängig</Btn>
                              {st.marks.length > 0 && <Btn small variant="secondary" icon={<LuX />} onClick={() => actD.setGuideStep(d.id, st.id, { marks: [] }, `Alle ${st.marks.length} Markierungen entfernt`)}>Markierungen löschen</Btn>}
                              <span className="text-slate-500">Im Foto ziehen = {TYP_LABEL[tool]}</span>
                            </div>
                          )}
                        </>
                      ) : edit ? (
                        <label className="flex aspect-[4/3] w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-white/70 text-slate-600 hover:bg-white" data-testid="guide-photo-drop">
                          <LuImagePlus className="text-3xl" aria-hidden /><span className="text-sm font-semibold">{busy === st.id ? 'Wird gespeichert …' : 'Foto aufnehmen oder hochladen'}</span>
                          <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { void pick(st.id, e.target.files?.[0]); e.target.value = ''; }} data-testid="guide-photo-input" />
                        </label>
                      ) : <div className="flex aspect-[4/3] items-center justify-center rounded-xl border-2 border-dashed border-slate-300 text-xs text-slate-400">kein Foto</div>}
                      {st.video && <VideoClip video={st.video} size="sm" />}
                      {st.video && videoHint(st.video.durationS) && <p className="text-[11px] text-amber-800">{videoHint(st.video.durationS)}</p>}
                      {edit && (
                        <div className="flex flex-wrap items-center gap-1.5" data-testid="guide-video">
                          <VideoPick small busy={vbusy === st.id} label={st.video ? 'Anderes Video' : 'Video anhängen (kurz, ≤ 60 s)'}
                            onPick={async (f) => { setVbusy(st.id); if (await actV.attachToStep(d.id, st.id, f)) toast('Video gespeichert – die Prüfsumme kommt bei der Freigabe ins Siegel.'); setVbusy(null); }} />
                          {st.video && <Btn small variant="secondary" icon={<LuX />} onClick={() => actV.detachFromStep(d.id, st.id)}>Video entfernen</Btn>}
                        </div>
                      )}
                    </div>
                    <div className="space-y-2">
                      <div>
                        <span className="mb-1 block text-xs font-semibold text-slate-700">Stufe</span>
                        <div className="inline-flex rounded-full border border-slate-200 bg-white p-0.5" role="radiogroup" aria-label={`Stufe Schritt ${i + 1}`}>
                          {LEVELS.map((l) => <button key={l} type="button" role="radio" aria-checked={st.level === l} disabled={!edit} onClick={() => actD.setGuideStep(d.id, st.id, { level: l })} className={cx('rounded-full px-3 py-1 text-xs font-semibold disabled:cursor-not-allowed', st.level === l ? (l === 'gefahr' ? 'bg-red-600 text-white' : l === 'achtung' ? 'bg-amber-400 text-amber-950' : 'bg-slate-800 text-white') : 'text-slate-700')} data-testid={`guide-level-${l}`}>{LEVEL_LABEL[l]}</button>)}
                        </div>
                      </div>
                      <TextField label={`Hinweis (${st.hint.trim().length}/${GUIDE_MAX.hint})${st.level === 'gefahr' ? ' – Pflicht bei Gefahr' : ''}`} value={st.hint} disabled={!edit} multiline rows={2} placeholder={st.level === 'gefahr' ? 'Worin besteht die Gefahr?' : 'Nur wenn nötig – kurz'}
                        error={edit && st.level === 'gefahr' && st.hint.trim().length < 5 ? 'Bei Gefahr bitte angeben, worin sie besteht' : undefined}
                        onCommit={(v) => actD.setGuideStep(d.id, st.id, { hint: v.trim().slice(0, GUIDE_MAX.hint) })} />
                      <div>
                        <span className="mb-1 block text-xs font-semibold text-slate-700">Piktogramme ({st.pictos.length}/{GUIDE_MAX.pictos})</span>
                        <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Piktogramme Schritt ${i + 1}`}>
                          {PICTO_KEYS.map((p) => { const on = st.pictos.includes(p); const full = !on && st.pictos.length >= GUIDE_MAX.pictos; return (
                            <button key={p} type="button" aria-pressed={on} disabled={!edit || full} title={GUIDE_PICTOS[p].label} onClick={() => actD.setGuideStep(d.id, st.id, { pictos: on ? st.pictos.filter((x) => x !== p) : [...st.pictos, p] })}
                              className={cx('rounded-full p-0.5 disabled:cursor-not-allowed', on ? 'ring-2 ring-brand-700 ring-offset-1' : 'opacity-35 grayscale hover:opacity-80 hover:grayscale-0', full && 'opacity-15')} data-testid={`guide-picto-${p}`}>
                              <PictoIcon p={p} size={30} title={false} />
                            </button>
                          ); })}
                        </div>
                      </div>
                      <label className="flex items-center gap-2 text-xs font-semibold text-slate-700"><input type="checkbox" checked={st.confirm} disabled={!edit} onChange={(e) => actD.setGuideStep(d.id, st.id, { confirm: e.target.checked })} className="h-4 w-4 accent-brand-700" /> Am Tablet antippen, bevor es weitergeht (wichtiger Schritt)</label>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          )}
          {edit && g.steps.length > 0 && <div className="mt-3"><Btn variant="soft" icon={<LuPlus />} onClick={() => addStep()}>Weiteren Schritt anfügen</Btn></div>}
          {blockers.length > 0 && <div className="mt-3"><Notice kind="warn"><b>Vor der Freigabe:</b> {blockers.join(' · ')}</Notice></div>}
        </Card>
      )}
    </div>
  );
}

/** Rechte Spalte: Entwurf aus vorhandenem Text (KI oder Regeln) und Qualitäts-Hinweise gegen Textwüsten */
export function GuideSide({ d, r, edit }: { d: Dokument; r: DokRevision; edit: boolean }) {
  const s = useStore((x) => x);
  const hints = guideHints(r.guide);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<{ steps: GuideDraftStep[]; note?: string; mode: string } | null>(null);
  const [pick, setPick] = useState<number[]>([]);
  // Text aus gültigen geschriebenen Dokumenten übernehmen (Ablauf-Schritte oder Text)
  const sources = useMemo(() => (s.dokumente ?? []).filter((x) => x.id !== d.id && (x.mode === 'text' || x.mode === 'prozess')).flatMap((x) => { const v = validRev(x); if (!v) return []; const t = v.steps.length ? v.steps.map((st) => `${st.text}${st.note ? ` – ${st.note}` : ''}`).join('\n') : v.flow ? v.flow.nodes.map((n) => n.title).join('\n') : v.body; return t.trim() ? [{ id: x.id, label: `${x.nr} · ${x.title}`, text: t }] : []; }), [s, d.id]);
  const run = async () => { setBusy(true); const res = await aiGuideSteps(text); setDraft({ steps: res.steps, note: res.note, mode: AI_SHORT[res.mode] }); setPick([]); setBusy(false); };
  const apply = () => {
    if (!draft || !pick.length) return;
    const add = pick.sort((a, b) => a - b).map((i) => draft.steps[i]).map((x) => ({ ...newGuideStep(uid(), x.title), hint: x.hint, level: x.level, pictos: x.pictos }));
    actD.updateGuide(d.id, (c) => ({ ...c, steps: [...c.steps, ...add].slice(0, GUIDE_MAX.steps) }), `${add.length} Schritte aus KI-Vorschlag übernommen (${draft.mode})`);
    act.logAI('dok', d.id, d.nr, `Bildanleitung: ${add.length} Schritte übernommen`);
    toast(`${add.length} Schritte übernommen – Fotos und Pfeile ergänzen.`);
    setDraft(null); setPick([]);
  };
  return (
    <>
      {edit && (
        <Card tone="ai" title="KI-Assistent: Schritte aus Text" icon={<LuSparkles className="text-amber-500" />}>
          <p className="mb-2 text-xs text-slate-600">Vorhandene Arbeitsanweisung einfügen – daraus entstehen Schritt-Entwürfe mit Stufe und Piktogrammen. Erst mit „Prüfen &amp; Übernehmen“ landen sie in der Anleitung.</p>
          {sources.length > 0 && <SelectField label="Text aus Dokument übernehmen" value="" options={sources.map((x) => ({ value: x.id, label: x.label }))} onChange={(v) => { const x = sources.find((y) => y.id === v); if (x) setText(x.text); }} placeholder="– Dokument wählen –" />}
          <div className="mt-2"><TextField label="Text der Arbeitsanweisung" value={text} onChange={setText} multiline rows={6} placeholder={'z. B.\n1. Schutzhandschuhe anziehen\n2. Teil einlegen\n3. Achtung: Quetschgefahr beim Spannen'} /></div>
          <Btn className="mt-2" variant="soft" icon={busy ? <LuLoader className="animate-spin" /> : <LuSparkles />} disabled={busy || text.trim().length < 5} onClick={() => void run()} data-testid="guide-ai-run">Schritte vorschlagen</Btn>
          {draft && (
            <div className="mt-3 space-y-2" data-testid="guide-ai-draft">
              {draft.note && <p className="text-[11px] text-slate-600">{draft.note}</p>}
              {draft.steps.length === 0 ? <p className="text-xs text-slate-600">Keine Schritte erkannt.</p> : draft.steps.map((x, i) => (
                <label key={i} data-suggestion className="flex cursor-pointer items-start gap-2 rounded-lg border-2 border-dashed border-amber-300 bg-amber-50/60 p-2">
                  <input type="checkbox" checked={pick.includes(i)} onChange={() => setPick((l) => (l.includes(i) ? l.filter((y) => y !== i) : [...l, i]))} className="mt-1 h-4 w-4 accent-[#b45309]" data-testid="guide-ai-pick" />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1"><span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-900">KI-Vorschlag (ungeprüft)</span>{x.level !== 'info' && <span className={cx('rounded px-1.5 py-0.5 text-[10px] font-bold', x.level === 'gefahr' ? 'bg-red-600 text-white' : 'bg-amber-400 text-amber-950')}>{LEVEL_LABEL[x.level]}</span>}</span>
                    <span className="mt-1 block text-sm font-semibold text-slate-900">{x.title}</span>
                    {x.hint && <span className="block text-xs text-slate-700">{x.hint}</span>}
                    {x.pictos.length > 0 && <span className="mt-1 flex gap-1">{x.pictos.map((p) => <PictoIcon key={p} p={p} size={24} />)}</span>}
                  </span>
                </label>
              ))}
              {draft.steps.length > 0 && <div className="flex flex-wrap gap-2"><Btn small variant="secondary" onClick={() => setPick(draft.steps.map((_, i) => i))}>Alle wählen</Btn><Btn small variant="success" icon={<LuCheck />} disabled={!pick.length} onClick={apply} data-testid="guide-ai-apply">Prüfen &amp; Übernehmen ({pick.length})</Btn><Btn small variant="secondary" icon={<LuX />} onClick={() => setDraft(null)}>Verwerfen</Btn></div>}
            </div>
          )}
        </Card>
      )}
      <Card tone="ai" title="KI-Assistent: Bildanleitung" icon={<LuSparkles className="text-amber-500" />} right={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">regelbasiert</span>}>
        <p className="mb-2 text-xs text-slate-600">Gute Anleitungen: ein Schritt = eine Handlung, Foto mit Pfeil, Titel unter 40 Zeichen, Prüfschritt am Ende. Hinweise, keine automatischen Änderungen.</p>
        {hints.length === 0 ? <p className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">Keine Auffälligkeiten.</p> : (
          <ul className="space-y-1.5" data-testid="guide-hints">{hints.map((h, i) => <li key={i} className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">{h.step ? <b>Schritt {h.step}: </b> : null}{h.text}</li>)}</ul>
        )}
      </Card>
    </>
  );
}

/** Druck-/PDF-Ansicht: Kopf und alle Schritte als Kacheln */
export function GuidePrintBody({ g }: { g: Bildanleitung }) {
  return (
    <div className="space-y-3" data-testid="guide-print">
      <GuideHead g={g} />
      <div className="grid grid-cols-2 gap-3 print:grid-cols-2">{g.steps.map((st, i) => <GuideStepView key={st.id} step={st} n={i + 1} total={g.steps.length} size="sm" />)}</div>
    </div>
  );
}

// =====================================================================================================
// Werker-Ansicht am Tablet (AP 5d): Schritt für Schritt, große Flächen, Wischen, wichtige Schritte antippen, am Ende Lesebestätigung
// =====================================================================================================
export function GuidePlayer({ id, machine }: { id: string; machine: string }) {
  const s = useStore((x) => x);
  const me = useMemo(() => defaultMe(s), [s]);
  const d = (s.dokumente ?? []).find((x) => x.id === id);
  const v = d && validRev(d);
  const g = v?.guide;
  const n = g?.steps.length ?? 0;
  const [idx, setIdx] = useState(-1); // -1 = Start (Ausrüstung), n = fertig
  const [done, setDone] = useState<string[]>([]);
  const sx = useRef<number | null>(null);
  useEffect(() => { setIdx(-1); setDone([]); }, [id, v?.rev]);
  const st = g && idx >= 0 && idx < n ? g.steps[idx] : null;
  const blocked = !!st?.confirm && !done.includes(st.id);
  const next = () => { if (!blocked) setIdx((i) => Math.min(n, i + 1)); };
  const prev = () => setIdx((i) => Math.max(-1, i - 1));
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.key === 'ArrowRight') next(); if (e.key === 'ArrowLeft') prev(); }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); });
  const back = `/karten/${encodeURIComponent(machine)}`;
  if (!d || !v || !g) return (
    <div className="flex min-h-screen items-center justify-center bg-neutral-950 p-8 text-white"><div className="max-w-xl rounded-2xl bg-neutral-900 p-8 text-center"><p className="text-2xl font-bold">Diese Bildanleitung ist nicht (mehr) gültig.</p><Link to={back} className="mt-6 inline-block rounded-xl bg-white px-6 py-3 text-lg font-bold text-neutral-950">Zurück zum Arbeitsplatz</Link></div></div>
  );
  const toRead = mustRead(s, d, me);
  return (
    <div className="fixed inset-0 flex select-none flex-col bg-neutral-950 text-white" data-testid="guide-player">
      <header className="flex h-16 shrink-0 items-center gap-3 px-3">
        <Link to={back} className="flex h-12 w-12 items-center justify-center rounded-xl bg-neutral-900 text-neutral-300" aria-label="Zurück zum Arbeitsplatz"><LuLayoutGrid size={24} aria-hidden /></Link>
        <div className="flex items-center gap-2 rounded-xl px-3 py-2 text-neutral-950" style={{ background: '#FFD400' }}><LuFactory size={22} strokeWidth={2.5} aria-hidden /><span className="text-xl font-black leading-none">{machine}</span></div>
        <div className="min-w-0 flex-1"><div className="truncate text-lg font-bold">{d.title}</div><div className="text-xs text-neutral-400">{d.nr} · Rev. {v.rev}{g.minutes ? ` · ca. ${g.minutes} min` : ''}</div></div>
        <Link to="/start" className="flex h-12 w-12 items-center justify-center rounded-xl bg-neutral-900 text-neutral-300" aria-label="Werker-Ansicht verlassen"><LuLogOut size={22} aria-hidden /></Link>
      </header>
      <div className="flex shrink-0 gap-1 px-3 pb-2" aria-label="Fortschritt">
        {g.steps.map((x, i) => <button key={x.id} type="button" onClick={() => { if (i <= idx || !g.steps.slice(0, i).some((y) => y.confirm && !done.includes(y.id))) setIdx(i); }} aria-label={`Schritt ${i + 1}`} className={cx('h-3 flex-1 rounded-full', i < idx || idx >= n ? 'bg-emerald-500' : i === idx ? 'bg-white' : x.level === 'gefahr' ? 'bg-red-900' : 'bg-neutral-700')} />)}
      </div>
      <main className="relative min-h-0 flex-1 overflow-y-auto px-3 pb-2" onPointerDown={(e) => { sx.current = e.clientX; }} onPointerUp={(e) => { if (sx.current === null) return; const dx = e.clientX - sx.current; sx.current = null; if (Math.abs(dx) > 80) (dx < 0 ? next : prev)(); }} onPointerCancel={() => { sx.current = null; }}>
        {idx < 0 ? (
          <div className="mx-auto flex h-full max-w-4xl flex-col justify-center gap-5 py-4" data-testid="guide-intro">
            <h1 className="text-4xl font-black">{d.title}</h1>
            {g.psa.length > 0 && <div className="rounded-2xl bg-white p-5 text-neutral-950"><p className="mb-3 text-lg font-bold uppercase tracking-wide text-neutral-600">Vorher anlegen</p><div className="flex flex-wrap gap-4">{g.psa.map((p) => <span key={p} className="flex items-center gap-3 text-xl font-bold"><PictoIcon p={p} size={72} />{GUIDE_PICTOS[p].label}</span>)}</div></div>}
            {(g.tools.length > 0 || g.article) && <div className="rounded-2xl bg-neutral-900 p-5 text-xl">{g.article && <p><b>Artikel:</b> {g.article}</p>}{g.tools.length > 0 && <p className="mt-1"><b>Werkzeug:</b> {g.tools.join(', ')}</p>}</div>}
            <p className="text-xl text-neutral-300">{n} Schritte{g.minutes ? ` · ca. ${g.minutes} Minuten` : ''}. Wischen oder „Weiter“ tippen.</p>
          </div>
        ) : idx >= n ? (
          <div className="mx-auto flex h-full max-w-3xl flex-col items-center justify-center gap-6 py-6 text-center" data-testid="guide-end">
            <span className="flex h-28 w-28 items-center justify-center rounded-full bg-emerald-600"><LuCheck size={72} aria-hidden /></span>
            <p className="text-4xl font-black">Fertig – alle {n} Schritte</p>
            {toRead ? (
              <div className="w-full rounded-2xl bg-white p-5 text-neutral-950" data-testid="guide-read">
                <p className="text-xl font-black">Neue Anleitung – bitte bestätigen</p>
                <p className="text-sm text-neutral-700">{v.changeReason ? `Geändert in Rev. ${v.rev}: ${v.changeReason}` : `Gültig seit ${fmtDate(v.validFrom)}`} · Frist {fmtDate(readDue(v))}</p>
                <button type="button" onClick={() => { if (actD.confirmRead(d.id)) toast('Danke – deine Lesebestätigung ist gespeichert.'); }} className="mt-3 flex min-h-[64px] w-full items-center justify-center gap-3 rounded-2xl bg-emerald-700 text-2xl font-black text-white active:scale-[.99]" data-testid="guide-read-ok"><LuBookOpenCheck size={30} aria-hidden /> Gelesen und verstanden</button>
              </div>
            ) : <p className="text-lg text-neutral-400">Lesebestätigung: {d.reads.some((x) => x.rev === v.rev) ? 'erledigt' : 'für dich nicht nötig'}</p>}
            <div className="flex flex-wrap justify-center gap-3"><button type="button" onClick={() => { setIdx(-1); setDone([]); }} className="rounded-2xl bg-neutral-800 px-6 py-4 text-xl font-bold">Noch einmal</button><button type="button" onClick={() => go(back)} className="rounded-2xl bg-white px-6 py-4 text-xl font-bold text-neutral-950">Zurück zum Arbeitsplatz</button></div>
          </div>
        ) : st && (
          <div className="mx-auto h-full max-w-5xl py-1"><GuideStepView step={st} n={idx + 1} total={n} size="lg" /></div>
        )}
      </main>
      <footer className="flex shrink-0 items-center gap-3 px-3 pb-3 pt-1">
        <button type="button" onClick={prev} disabled={idx < 0} className="flex min-h-[72px] w-28 items-center justify-center rounded-2xl bg-neutral-800 text-xl font-bold disabled:opacity-30" aria-label="Zurück" data-testid="guide-prev"><LuChevronLeft size={40} aria-hidden /></button>
        {st?.confirm ? (
          <button type="button" onClick={() => setDone((l) => (l.includes(st.id) ? l : [...l, st.id]))} disabled={!blocked} className={cx('flex min-h-[72px] flex-1 items-center justify-center gap-3 rounded-2xl text-2xl font-black', blocked ? 'bg-amber-400 text-neutral-950' : 'bg-emerald-700 text-white')} data-testid="guide-confirm">
            <LuCheck size={32} aria-hidden />{blocked ? 'Erledigt – antippen' : 'Erledigt'}
          </button>
        ) : <div className="flex-1 text-center text-lg font-bold text-neutral-400">{idx < 0 ? 'Start' : idx >= n ? '' : `Schritt ${idx + 1} von ${n}`}</div>}
        <button type="button" onClick={next} disabled={idx >= n || blocked} className="flex min-h-[72px] w-40 items-center justify-center gap-2 rounded-2xl bg-white text-2xl font-black text-neutral-950 disabled:opacity-30" aria-label="Weiter" data-testid="guide-next">{idx < 0 ? 'Los' : idx === n - 1 ? 'Fertig' : 'Weiter'}<LuChevronRight size={36} aria-hidden /></button>
      </footer>
      <Toaster />
    </div>
  );
}
