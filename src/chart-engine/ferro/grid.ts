/*
 * Grid line styles and price ticks for the chart adapter.
 *
 * FerroChart draws its own grid solid only and has no grid-style option, so the
 * adapter draws the grid on a background layer plugin. Its price ticks mirror
 * FerroChart's `price_scale::ticks` (nice steps of {1, 2, 2.5, 5} × 10^k in
 * linear space, powers of ten / 2 / 5 in log space) so the lines sit on the
 * price-axis labels.
 */

/** A FerroChart plugin line dash. */
export type GridDash = "solid" | "dashed" | "dotted";

/** lightweight-charts LineStyle number → plugin dash (Solid 0, Dotted 1, Dashed 2, LargeDashed 3, SparseDotted 4). */
export function gridDash(style: unknown): GridDash {
  const s = Number(style);
  if (s === 1 || s === 4) return "dotted";
  if (s === 2 || s === 3) return "dashed";
  return "solid";
}

/** Smallest "nice" step {1, 2, 2.5, 5} × 10^k that is >= raw. */
export function niceStep(raw: number): number {
  if (!(Number.isFinite(raw) && raw > 0)) return 1;
  const base = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 2.5, 5, 10]) {
    const step = m * base;
    if (step >= raw * (1 - 1e-12)) return step;
  }
  return 10 * base;
}

function pushSpaced(out: number[], p: number, y: (p: number) => number, minSpacing: number): void {
  const yp = y(p);
  if (out.every((q) => Math.abs(y(q) - yp) >= minSpacing)) out.push(p);
}

function niceTicks(
  lo: number,
  hi: number,
  length: number,
  minSpacing: number,
  toPx: (p: number) => number,
): number[] {
  const out: number[] = [];
  if (!(length > 0) || !(minSpacing > 0) || !(Number.isFinite(lo) && Number.isFinite(hi)) || lo >= hi) return out;
  const maxTicks = Math.max(1, Math.floor(length / minSpacing));
  let step = niceStep((hi - lo) / maxTicks);
  // A step close to the whole range may have no multiple inside it (short panes).
  for (let i = 0; i < 8; i++) {
    if (Math.ceil(lo / step) <= Math.floor(hi / step)) break;
    step = niceStep(step * 0.39);
  }
  const first = Math.ceil(lo / step);
  const last = Math.floor(hi / step);
  for (let m = first; m <= last && out.length < 1000; m++) pushSpaced(out, m * step, toPx, minSpacing);
  out.sort((a, b) => a - b);
  return out;
}

/** Ticks for lo..=hi on a linear axis `length` px long, at least `minSpacing` px apart. */
export function linearTicks(lo: number, hi: number, length: number, minSpacing: number): number[] {
  return niceTicks(lo, hi, length, minSpacing, (p) => ((p - lo) / (hi - lo)) * length);
}

/** Ticks for positive lo..=hi on a logarithmic axis `length` px long. */
export function logTicks(lo: number, hi: number, length: number, minSpacing: number): number[] {
  const out: number[] = [];
  if (!Number.isFinite(lo) || lo <= 0) return out;
  const fl = Math.log(lo);
  const fh = Math.log(hi);
  const toPx = (p: number) => ((Math.log(p) - fl) / (fh - fl)) * length;
  if (Math.log10(hi / lo) >= 1) {
    if (!(Number.isFinite(hi) && lo < hi && length > 0 && minSpacing > 0)) return out;
    const d0 = Math.floor(Math.log10(lo));
    const d1 = Math.ceil(Math.log10(hi));
    for (const mults of [[1], [2, 5]]) {
      for (let d = d0; d <= d1; d++) {
        for (const m of mults) {
          const p = m * 10 ** d;
          if (p >= lo && p <= hi && out.length < 1000) pushSpaced(out, p, toPx, minSpacing);
        }
      }
    }
    out.sort((a, b) => a - b);
    return out;
  }
  return niceTicks(lo, hi, length, minSpacing, toPx);
}

/** Price-axis ticks: log steps on a log scale, nice linear steps otherwise. */
export function priceTicks(lo: number, hi: number, length: number, minSpacing: number, log: boolean): number[] {
  if (log && lo > 0) return logTicks(lo, hi, length, minSpacing);
  return linearTicks(lo, hi, length, minSpacing);
}
