/*
 * Pane geometry for the FerroChart adapter: where a pane's price and time axes
 * are on the chart element, and a cached price→y mapping that outlives the
 * frame in which FerroChart hands it out.
 *
 * FerroChart only gives `priceToY` / `yToPrice` inside a layer plugin's build
 * call. The app reads coordinates outside it (crosshair labels, drawings,
 * hit tests), so each pane keeps a few samples of the last frame whose
 * mapping is interpolated instead of asking FerroChart again.
 */

export type Rect = { x: number; y: number; width: number; height: number };
export type AxisArea = Rect & { side: "left" | "right" };

/** The price-scale strip beside a pane's plot: the right one, else the left. */
export function priceAxisArea(rect: Rect, chartWidth: number): AxisArea | null {
  const right = chartWidth - (rect.x + rect.width);
  if (right > 0.5) return { x: rect.x + rect.width, y: rect.y, width: right, height: rect.height, side: "right" };
  if (rect.x > 0.5) return { x: 0, y: rect.y, width: rect.x, height: rect.height, side: "left" };
  return null;
}

/** The time-scale strip under the bottom pane's plot. */
export function timeAxisArea(rect: Rect, chartHeight: number): Rect | null {
  const top = rect.y + rect.height;
  const height = chartHeight - top;
  return height > 0.5 ? { x: rect.x, y: top, width: rect.width, height } : null;
}

export type PriceSample = { price: number; y: number };

/** Samples of a pane's price mapping, prices ascending (y descends for a normal scale). */
export function priceSamples(yToPrice: (y: number) => number | null, rect: Rect, count = 17): PriceSample[] {
  const out: PriceSample[] = [];
  for (let i = 0; i < count; i++) {
    const y = rect.y + (rect.height * i) / (count - 1);
    const price = yToPrice(y);
    if (price !== null && Number.isFinite(price)) out.push({ price, y });
  }
  out.sort((a, b) => a.price - b.price);
  return out.length >= 2 ? out : [];
}

/** y of `price` from the samples (linear between, extended past the ends). */
export function yOfPrice(samples: readonly PriceSample[], price: number): number | null {
  if (samples.length < 2) return null;
  let i = 0;
  while (i < samples.length - 1 && samples[i + 1].price < price) i++;
  if (i === samples.length - 1) i = samples.length - 2;
  const a = samples[i];
  const b = samples[i + 1];
  const span = b.price - a.price;
  return span === 0 ? a.y : a.y + ((price - a.price) / span) * (b.y - a.y);
}

/** price at `y` from the samples (linear between, extended past the ends). */
export function priceOfY(samples: readonly PriceSample[], y: number): number | null {
  if (samples.length < 2) return null;
  // Samples ascend by price, so descend by y; walk from the bottom-most.
  let i = 0;
  while (i < samples.length - 1 && samples[i].y > y) i++;
  // `i` is the first sample at or below `y` on screen: the segment is the one
  // before it, not the one after (the next sample is further down, away from `y`).
  const a = i > 0 ? samples[i - 1] : samples[0];
  const b = i > 0 ? samples[i] : samples[1];
  const span = b.y - a.y;
  return span === 0 ? a.price : a.price + ((y - a.y) / span) * (b.price - a.price);
}
