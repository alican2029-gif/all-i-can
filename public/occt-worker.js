// STEP-Leser (AP 2l): OpenCascade (occt-import-js, LGPL-2.1) als WebAssembly in einem eigenen Worker – Dateien vom eigenen Server
// (public/vendor/occt, kopiert durch scripts/copy-vendor.mjs), kein CDN. Antwort: { id, result } bzw. { id, error }.
/* eslint-disable no-undef */
importScripts('/vendor/occt/occt-import-js.js');
let ready = null;
onmessage = async (ev) => {
  const { id, buffer } = ev.data;
  try {
    if (!ready) ready = occtimportjs({ locateFile: (p) => '/vendor/occt/' + p });
    const occt = await ready;
    const r = occt.ReadStepFile(new Uint8Array(buffer), { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.5 });
    const meshes = (r && r.meshes ? r.meshes : []).map((m) => ({
      name: m.name, color: m.color,
      attributes: { position: { array: Float32Array.from(m.attributes.position.array) } },
      index: m.index ? { array: Uint32Array.from(m.index.array) } : undefined,
    }));
    const transfer = [];
    for (const m of meshes) { transfer.push(m.attributes.position.array.buffer); if (m.index) transfer.push(m.index.array.buffer); }
    postMessage({ id, result: { success: !!(r && r.success), meshes } }, transfer);
  } catch (e) {
    postMessage({ id, error: String((e && e.message) || e) });
  }
};
