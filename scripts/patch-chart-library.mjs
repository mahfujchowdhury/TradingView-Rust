// Fixes in the chart library's installed builds, applied after `npm install` / `npm ci` (postinstall).
//
// 1. A price scale keeps one price-range snapshot for both gestures: dragging the chart (scroll) and dragging the price
//    axis (scale). Ending an axis drag clears it even when no axis drag started, so a press and release on the price axis
//    while the chart is being dragged (a second finger on a phone) leaves the chart drag without its snapshot: every later
//    drag of the chart throws "Value is null". The fix: ending an axis drag that never started changes nothing.
// 2. FerroChart caps bar spacing at 50 px when zoomed in. The custom chart types need more (footprint numbers from
//    60 px, TPO letters several hundred), so the lightweight-charts compatibility layer passes `maxBarSpacing` through
//    to `FerroChart.create`.
// 3. The compatibility layer ignores the renderer. CandleCraft asks for WebGL2 explicitly: FerroChart's WebGPU renderer
//    paints a transparent (`rgba(0,0,0,0)`) background as opaque black, which hides the gradient chart background.
//
// Each fix names the exact text it replaces; a library update that changes it stops the install, so the fix is looked
// at again instead of silently dropped.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../node_modules/lightweight-charts/dist/", import.meta.url));
const ferro = fileURLToPath(new URL("../node_modules/@ferrochart/core/", import.meta.url));

export const FIXES = [
  {
    file: "lightweight-charts.production.mjs",
    from: "c_(){this.qe()||this.Oo()||(this.Co=null,this._o=null)}",
    to: "c_(){this.qe()||this.Oo()||null===this.Co||(this.Co=null,this._o=null)}",
  },
  {
    file: "lightweight-charts.development.mjs",
    from: `    _internal_endScale() {
        if (this._internal_isPercentage() || this._internal_isIndexedTo100()) {
            return;
        }
        this._private__scaleStartPoint = null;`,
    to: `    _internal_endScale() {
        if (this._internal_isPercentage() || this._internal_isIndexedTo100()) {
            return;
        }
        if (this._private__scaleStartPoint === null) {
            return;
        }
        this._private__scaleStartPoint = null;`,
  },
];

/** The FerroChart compatibility layer's fixes (`dir` is its package folder). */
export const FERRO_FIXES = [
  {
    file: "lightweight-charts.js",
    from: `    let look = { theme: themeOf(o), ...lookOptions(o, o) };`,
    to: `    let look = { theme: themeOf(o), ...lookOptions(o, o) };
    // CandleCraft: bar spacing above FerroChart's 50 px default (footprint
    // numbers from 60 px, TPO letters more).
    if (typeof o.maxBarSpacing === 'number' && Number.isFinite(o.maxBarSpacing)) look.maxBarSpacing = o.maxBarSpacing;`,
  },
  {
    file: "lightweight-charts.js",
    from: `    if (typeof o.maxBarSpacing === 'number' && Number.isFinite(o.maxBarSpacing)) look.maxBarSpacing = o.maxBarSpacing;`,
    to: `    if (typeof o.maxBarSpacing === 'number' && Number.isFinite(o.maxBarSpacing)) look.maxBarSpacing = o.maxBarSpacing;
    // CandleCraft: explicit renderer (WebGL2 keeps a transparent background).
    if (typeof o.renderer === 'string') look.renderer = o.renderer;`,
  },
];

/** Applies a fix list to `dir`; returns the files changed. Throws when a build has neither the old nor the fixed text. */
function patch(dir, fixes) {
  const changed = [];
  for (const { file, from, to } of fixes) {
    const path = dir + file;
    const text = readFileSync(path, "utf8").replace(/\r\n/g, "\n");
    if (text.includes(to)) continue;
    if (text.split(from).length !== 2) throw new Error(`patch-chart-library: ${file} changed, check the fix by hand`);
    writeFileSync(path, text.replace(from, to));
    changed.push(file);
  }
  return changed;
}

/** Applies the fixes; returns the files changed. */
export function patchChartLibrary(dir = dist) {
  return [...patch(dir, FIXES), ...patch(ferro, FERRO_FIXES)];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const changed = patchChartLibrary();
  if (changed.length) console.log(`patch-chart-library: ${changed.join(", ")}`);
}