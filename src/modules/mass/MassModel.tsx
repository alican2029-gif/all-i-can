'use client';
// Maßprotokoll · 3D-Modell (AP 2l): STL oder STEP am Protokoll, im Browser drehen und prüfen – ohne CAD-Lizenz.
// three.js wird erst beim Öffnen geladen; STEP liest OpenCascade (WASM) im Worker. Ansichten, Drahtgitter, Schnitt X/Y/Z,
// Außenmaße, Messen Punkt–Punkt mit Fang auf Eckpunkte. Hochladen in der Phase „Vorgabe“; SHA-256 des Modells wird mitversiegelt.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LuBox, LuExpand, LuMaximize2, LuMinimize2, LuRuler, LuScissors, LuTrash2, LuUpload } from 'react-icons/lu';
import type { MassModel, MassProtokoll } from '../../types';
import { actP } from '../../lib/pruefStore';
import { putFile } from '../../lib/fileStore';
import { fileSha256 } from '../../lib/dokStore';
import { fmtNum } from '../../lib/pruefLogic';
import { DEMO_STL_NAME, MODEL_MAX, MODEL_MIME, demoStl, dist3, extent, modelFormat, snapVertex, type Mesh, type V3 } from '../../lib/model/mesh';
import { loadModel, readModel } from '../../lib/model/load';
import { uid, cx } from '../../lib/util';
import { toast } from '../../lib/toast';
import { Btn, Card } from '../../components/ui';

type View = 'iso' | 'vorne' | 'oben' | 'rechts';
const VIEW_LABEL: Record<View, string> = { iso: 'Iso', vorne: 'Vorne', oben: 'Oben', rechts: 'Rechts' };
type Axis = 'x' | 'y' | 'z';

/** Modell speichern (Datei-Speicher, SHA-256) und am Protokoll hinterlegen – vorher lesen (unlesbar = Hinweis) */
export async function storeModel(p: MassProtokoll, blob: Blob, name: string): Promise<void> {
  const format = modelFormat(name);
  if (!format) throw new Error('Nur STL- oder STEP-Dateien (.stl, .step, .stp).');
  if (blob.size > MODEL_MAX) throw new Error('Datei größer als 25 MB.');
  await readModel(blob, format);
  const typed = new Blob([blob], { type: MODEL_MIME[format] });
  const id = uid();
  const sha256 = await fileSha256(typed);
  await putFile(id, typed);
  const m: MassModel = { id, name, mime: typed.type, size: typed.size, sha256, format };
  const r = actP.setModel(p.id, m);
  if (!r.ok) throw new Error(r.msg);
}

export function ModelCard({ p, editable }: { p: MassProtokoll; editable: boolean }) {
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(true);
  const [st, setSt] = useState<{ key: string; mesh: Mesh | null; error: string | null }>({ key: '', mesh: null, error: null });
  const m = p.model;
  const key = m ? m.id : '';
  useEffect(() => {
    if (!m) return;
    let live = true;
    setSt({ key: m.id, mesh: null, error: null });
    loadModel(m.id, m.format).then((x) => live && setSt({ key: m.id, mesh: x, error: null })).catch((e: Error) => live && setSt({ key: m.id, mesh: null, error: e.message }));
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const upload = async (blob: Blob, name: string) => {
    setBusy(true);
    try { await storeModel(p, blob, name); toast('3D-Modell gespeichert.'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Modell nicht lesbar.', 'err'); }
    finally { setBusy(false); }
  };
  if (!m && !editable) return null;
  return (
    <Card title="3D-Modell" icon={<LuBox />} right={m ? <button type="button" className="text-xs font-semibold text-brand-700" onClick={() => setOpen(!open)}>{open ? 'einklappen' : 'anzeigen'}</button> : undefined}>
      {editable && (
        <div className="no-print mb-3 flex flex-wrap gap-2">
          <label className={cx('inline-flex cursor-pointer items-center gap-2 rounded-full bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white', busy && 'opacity-60')}>
            <LuUpload /> {busy ? 'Modell wird gelesen …' : m ? 'Anderes Modell' : '3D-Modell hochladen'} (STL / STEP)
            <input type="file" accept=".stl,.step,.stp,model/stl,model/step" className="hidden" disabled={busy} data-testid="model-file"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f, f.name); }} />
          </label>
          <Btn variant="secondary" icon={<LuBox />} disabled={busy} onClick={() => void upload(new Blob([demoStl()], { type: MODEL_MIME.stl }), DEMO_STL_NAME)} data-testid="demo-model">Demo-3D laden</Btn>
          {m && <Btn variant="secondary" icon={<LuTrash2 />} disabled={busy} onClick={() => { const r = actP.setModel(p.id, null); toast(r.msg, r.ok ? 'ok' : 'err'); }} data-testid="model-remove">Modell entfernen</Btn>}
        </div>
      )}
      {!m ? <p className="text-sm text-slate-500">Kein 3D-Modell hinterlegt. STL oder STEP aus dem CAD hochladen – Produktion, Einkauf und Lieferanten können das Teil dann im Browser drehen, schneiden und messen.</p> : (
        <>
          <p className="mb-2 text-xs text-slate-600" data-testid="model-info"><b>{m.name}</b> · {m.format.toUpperCase()} · {Math.round(m.size / 1024)} KB · SHA-256 <span className="font-mono">{m.sha256.slice(0, 12)}…</span>
            {st.key === m.id && st.mesh && <> · {st.mesh.triangles.toLocaleString('de-AT')} Dreiecke{st.mesh.parts.length > 1 ? ` · ${st.mesh.parts.length} Körper` : ''} · Außenmaße {extent(st.mesh).map((v) => fmtNum(v, 2)).join(' × ')} mm</>}</p>
          {open && (st.key === m.id && st.error ? <p className="text-xs text-red-700">{st.error}</p>
            : st.key === m.id && st.mesh ? <ModelView mesh={st.mesh} />
            : <p className="text-xs text-slate-500" data-testid="model-loading">{m.format === 'step' ? 'STEP wird mit OpenCascade gelesen …' : 'Modell wird gelesen …'}</p>)}
        </>
      )}
    </Card>
  );
}

type Three = typeof import('three');
interface Scene3 {
  T: Three; renderer: import('three').WebGLRenderer; scene: import('three').Scene; camera: import('three').PerspectiveCamera;
  controls: import('three/examples/jsm/controls/OrbitControls.js').OrbitControls; meshes: import('three').Mesh[]; materials: import('three').Material[];
  plane: import('three').Plane; marks: import('three').Group; render: () => void; center: import('three').Vector3; radius: number;
}

export function ModelView({ mesh, height = 460 }: { mesh: Mesh; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const sc = useRef<Scene3 | null>(null);
  const [full, setFull] = useState(false);
  const [ready, setReady] = useState(false);
  const [wire, setWire] = useState(false);
  const [cut, setCut] = useState<{ axis: Axis; t: number } | null>(null);
  const [measure, setMeasure] = useState(false);
  const [pts, setPts] = useState<{ p: V3; vertex: boolean }[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const size = useMemo(() => extent(mesh), [mesh]);

  // Szene aufbauen (bei Vollbild neu, weil der Container wechselt)
  useEffect(() => {
    const el = box.current; if (!el) return;
    let disposed = false; let ro: ResizeObserver | null = null;
    (async () => {
      let T: Three, OC: typeof import('three/examples/jsm/controls/OrbitControls.js');
      try { [T, OC] = await Promise.all([import('three'), import('three/examples/jsm/controls/OrbitControls.js')]); }
      catch { setErr('3D-Ansicht konnte nicht geladen werden.'); return; }
      if (disposed) return;
      let renderer: import('three').WebGLRenderer;
      try { renderer = new T.WebGLRenderer({ antialias: true }); } catch { setErr('Dieses Gerät unterstützt kein WebGL – 3D-Ansicht nicht möglich.'); return; }
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      renderer.localClippingEnabled = true;
      el.appendChild(renderer.domElement);
      renderer.domElement.style.display = 'block'; renderer.domElement.style.touchAction = 'none';
      const scene = new T.Scene(); scene.background = new T.Color('#f8fafc');
      const camera = new T.PerspectiveCamera(35, 1, 0.1, 1e6); camera.up.set(0, 0, 1);
      scene.add(camera);
      scene.add(new T.HemisphereLight(0xffffff, 0x8899aa, 1.1));
      const sun = new T.DirectionalLight(0xffffff, 1.4); sun.position.set(1, 1.5, 2); camera.add(sun);
      const plane = new T.Plane(new T.Vector3(-1, 0, 0), 0);
      const meshes: import('three').Mesh[] = []; const materials: import('three').Material[] = [];
      for (const part of mesh.parts) {
        const g = new T.BufferGeometry();
        g.setAttribute('position', new T.BufferAttribute(part.pos, 3));
        if (part.idx) g.setIndex(new T.BufferAttribute(part.idx, 1));
        g.computeVertexNormals();
        const mat = new T.MeshStandardMaterial({ color: part.color ? new T.Color(part.color[0], part.color[1], part.color[2]) : new T.Color('#8fa7bf'), metalness: 0.25, roughness: 0.55, side: T.DoubleSide, clippingPlanes: [] });
        const mm = new T.Mesh(g, mat); scene.add(mm); meshes.push(mm); materials.push(mat);
        if (mesh.triangles < 250_000) {
          const lm = new T.LineBasicMaterial({ color: '#334155', clippingPlanes: [] });
          scene.add(new T.LineSegments(new T.EdgesGeometry(g, 25), lm)); materials.push(lm);
        }
      }
      const marks = new T.Group(); scene.add(marks);
      const center = new T.Vector3((mesh.min[0] + mesh.max[0]) / 2, (mesh.min[1] + mesh.max[1]) / 2, (mesh.min[2] + mesh.max[2]) / 2);
      const radius = Math.max(Math.hypot(size[0], size[1], size[2]) / 2, 1e-3);
      camera.near = radius / 200; camera.far = radius * 200; camera.updateProjectionMatrix();
      const controls = new OC.OrbitControls(camera, renderer.domElement);
      controls.target.copy(center); controls.enableDamping = false; controls.screenSpacePanning = true;
      const render = () => renderer.render(scene, camera);
      controls.addEventListener('change', render);
      const resize = () => { const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); render(); };
      ro = new ResizeObserver(resize); ro.observe(el);
      sc.current = { T, renderer, scene, camera, controls, meshes, materials, plane, marks, render, center, radius };
      setView('iso'); resize(); setReady(true);
    })();
    return () => {
      disposed = true; ro?.disconnect();
      const s = sc.current; sc.current = null; setReady(false);
      if (s) {
        s.controls.dispose();
        s.scene.traverse((o) => { const g = (o as import('three').Mesh).geometry; if (g) g.dispose(); });
        s.materials.forEach((m) => m.dispose());
        s.renderer.dispose(); s.renderer.domElement.remove();
      }
    };
  }, [mesh, full]); // eslint-disable-line react-hooks/exhaustive-deps

  const setView = (v: View) => {
    const s = sc.current; if (!s) return;
    const dir = v === 'iso' ? [1, -1.2, 0.9] : v === 'vorne' ? [0, -1, 0] : v === 'oben' ? [0, 0, 1] : [1, 0, 0];
    const n = new s.T.Vector3(dir[0], dir[1], dir[2]).normalize();
    const d = (s.radius / Math.sin((s.camera.fov * Math.PI) / 360)) * 1.1;
    s.camera.up.set(v === 'oben' ? 0 : 0, v === 'oben' ? 1 : 0, v === 'oben' ? 0 : 1);
    s.camera.position.copy(s.center).addScaledVector(n, d);
    s.controls.target.copy(s.center); s.controls.update(); s.render();
  };
  // Drahtgitter
  useEffect(() => { const s = sc.current; if (!s) return; s.materials.forEach((m) => { if ('wireframe' in m) (m as import('three').MeshStandardMaterial).wireframe = wire; m.needsUpdate = true; }); s.render(); }, [wire, ready]);
  // Schnitt: alles hinter der Ebene bleibt sichtbar (Koordinate ≤ Lage)
  useEffect(() => {
    const s = sc.current; if (!s) return;
    if (cut) {
      const i = cut.axis === 'x' ? 0 : cut.axis === 'y' ? 1 : 2;
      const pos = mesh.min[i] + (mesh.max[i] - mesh.min[i]) * cut.t;
      s.plane.normal.set(i === 0 ? -1 : 0, i === 1 ? -1 : 0, i === 2 ? -1 : 0); s.plane.constant = pos;
    }
    s.materials.forEach((m) => { m.clippingPlanes = cut ? [s.plane] : []; m.needsUpdate = true; });
    s.render();
  }, [cut, ready, mesh]);
  // Messpunkte und Linie
  useEffect(() => {
    const s = sc.current; if (!s) return;
    s.marks.clear();
    const r = s.radius * 0.012;
    for (const q of pts) { const b = new s.T.Mesh(new s.T.SphereGeometry(r, 16, 12), new s.T.MeshBasicMaterial({ color: q.vertex ? '#16a34a' : '#dc2626', depthTest: false })); b.position.set(...q.p); b.renderOrder = 10; s.marks.add(b); }
    if (pts.length === 2) {
      const g = new s.T.BufferGeometry().setFromPoints(pts.map((q) => new s.T.Vector3(...q.p)));
      const l = new s.T.Line(g, new s.T.LineBasicMaterial({ color: '#dc2626', depthTest: false })); l.renderOrder = 10; s.marks.add(l);
    }
    s.render();
  }, [pts, ready]);

  // Klick (ohne Ziehen) im Messmodus: Treffer auf der Fläche, Fang auf Eckpunkt des Dreiecks
  const down = useRef<[number, number] | null>(null);
  const onPointerDown = (e: React.PointerEvent) => { down.current = [e.clientX, e.clientY]; };
  const onPointerUp = (e: React.PointerEvent) => {
    const s = sc.current; const d0 = down.current; down.current = null;
    if (!measure || !s || !d0 || Math.hypot(e.clientX - d0[0], e.clientY - d0[1]) > 5) return;
    const r = s.renderer.domElement.getBoundingClientRect();
    const ndc = new s.T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const ray = new s.T.Raycaster(); ray.setFromCamera(ndc, s.camera);
    const hits = ray.intersectObjects(s.meshes, false).filter((h) => !cut || s.plane.distanceToPoint(h.point) >= -1e-9);
    const h = hits[0]; if (!h || !h.face) return;
    const pos = (h.object as import('three').Mesh).geometry.getAttribute('position');
    const v = (i: number): V3 => [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const tol = h.distance * 0.03;   // etwa 3 % der Blickentfernung
    const q = snapVertex([h.point.x, h.point.y, h.point.z], [v(h.face.a), v(h.face.b), v(h.face.c)], tol);
    setPts((old) => (old.length >= 2 ? [q] : [...old, q]));
  };
  const res = pts.length === 2 ? dist3(pts[0].p, pts[1].p) : null;
  useEffect(() => {
    if (!full) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setFull(false); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [full]);

  const btn = 'grid h-11 w-11 place-items-center rounded-xl bg-white/95 text-slate-700 shadow ring-1 ring-slate-200 hover:bg-slate-50';
  const body = (
    <div className={cx(full ? 'fixed inset-0 z-[100] flex flex-col bg-slate-100 p-2' : 'relative')} data-testid="model-view">
      <div className="no-print mb-2 flex flex-wrap items-center gap-1.5">
        {(Object.keys(VIEW_LABEL) as View[]).map((v) => <Btn key={v} small variant="secondary" onClick={() => setView(v)} data-testid={`model-view-${v}`}>{VIEW_LABEL[v]}</Btn>)}
        <Btn small variant={wire ? 'primary' : 'secondary'} aria-pressed={wire} onClick={() => setWire(!wire)} data-testid="model-wire">Drahtgitter</Btn>
        <Btn small variant={cut ? 'primary' : 'secondary'} icon={<LuScissors />} aria-pressed={!!cut} onClick={() => setCut(cut ? null : { axis: 'x', t: 0.5 })} data-testid="model-cut">Schnitt</Btn>
        {cut && <span className="flex items-center gap-1.5 rounded-xl bg-white px-2 py-1 text-xs ring-1 ring-slate-200">
          {(['x', 'y', 'z'] as Axis[]).map((a) => <button key={a} type="button" aria-pressed={cut.axis === a} onClick={() => setCut({ ...cut, axis: a })} className={cx('rounded px-1.5 font-bold uppercase', cut.axis === a ? 'bg-brand-600 text-white' : 'text-slate-600')}>{a}</button>)}
          <input type="range" min={0} max={1} step={0.005} value={cut.t} onChange={(e) => setCut({ ...cut, t: Number(e.target.value) })} aria-label="Lage des Schnitts" className="w-36" data-testid="model-cut-pos" />
          <span className="font-mono">{fmtNum(mesh.min[cut.axis === 'x' ? 0 : cut.axis === 'y' ? 1 : 2] + size[cut.axis === 'x' ? 0 : cut.axis === 'y' ? 1 : 2] * cut.t, 2)} mm</span>
        </span>}
        <Btn small variant={measure ? 'primary' : 'secondary'} icon={<LuRuler />} aria-pressed={measure} onClick={() => { setMeasure(!measure); setPts([]); }} data-testid="model-measure">Messen</Btn>
        {measure && <span className="text-[11px] text-slate-600" data-testid="model-measure-info">
          {res ? <b className="text-slate-900">Abstand {fmtNum(res.d, 3)} mm · ΔX {fmtNum(res.dx, 3)} · ΔY {fmtNum(res.dy, 3)} · ΔZ {fmtNum(res.dz, 3)}</b> : `${pts.length ? 'zweiten' : 'ersten'} Punkt anklicken (grün = Eckpunkt gefangen)`}
          {pts.some((q) => !q.vertex) && res && ' · Punkt auf der Fläche (kein Eckpunkt)'}
        </span>}
        <span className="ml-auto text-[11px] text-slate-500">Außenmaße {size.map((v) => fmtNum(v, 2)).join(' × ')} mm · Ziehen dreht, rechte Maus/zwei Finger verschieben, Rad/Pinch zoomt</span>
      </div>
      <div className={cx('relative overflow-hidden rounded-2xl border border-slate-200 bg-white', full && 'min-h-0 flex-1')} style={full ? undefined : { height }}>
        <div ref={box} className="absolute inset-0" onPointerDown={onPointerDown} onPointerUp={onPointerUp} style={{ cursor: measure ? 'crosshair' : 'grab' }} data-ready={ready || undefined} />
        {err && <p className="absolute inset-0 grid place-items-center p-4 text-center text-sm text-red-700">{err}</p>}
        <div className="no-print absolute bottom-2 right-2 flex flex-col gap-1.5">
          <button type="button" className={btn} aria-label="Einpassen" onClick={() => setView('iso')}><LuExpand /></button>
          <button type="button" className={btn} aria-label={full ? 'Vollbild beenden' : 'Vollbild'} onClick={() => setFull(!full)} data-testid="model-full">{full ? <LuMinimize2 /> : <LuMaximize2 />}</button>
        </div>
      </div>
    </div>
  );
  return full && typeof document !== 'undefined' ? createPortal(body, document.body) : body;
}
