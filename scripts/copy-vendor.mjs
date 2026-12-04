// Kopiert Laufzeit-Dateien der Bibliotheken nach public/vendor (eigener Server statt CDN – Datenschutz):
// pdf.js (Schriften, CMaps, Farbprofile, WASM-Decoder) und OpenCascade (STEP-Leser, WASM). Läuft vor `dev` und `build`.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'vendor');
const copy = (from, to) => {
  const src = join(root, 'node_modules', from);
  if (!existsSync(src)) { console.warn(`[vendor] fehlt: ${from} – npm install ausführen`); return; }
  const walk = (a, b) => {
    if (statSync(a).isDirectory()) { mkdirSync(b, { recursive: true }); for (const n of readdirSync(a)) walk(join(a, n), join(b, n)); }
    else { mkdirSync(dirname(b), { recursive: true }); writeFileSync(b, readFileSync(a)); }
  };
  walk(src, join(out, to));
};
for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) copy(`pdfjs-dist/${d}`, `pdfjs/${d}`);
copy('occt-import-js/dist/occt-import-js.wasm', 'occt/occt-import-js.wasm');
copy('occt-import-js/dist/occt-import-js.js', 'occt/occt-import-js.js');
console.log('[vendor] pdf.js und OpenCascade nach public/vendor kopiert');
