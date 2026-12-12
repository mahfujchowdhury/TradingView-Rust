/*
 * Price-axis plates that must not cover each other: the last-price label and
 * the price lines (bid and ask are a tick apart, the last price sits within
 * their spread). Each block keeps its price row; a block that would cover an
 * earlier one slides below it, and one that covers a plate another view pins
 * (the last-price label) slides to the side of its price, as the previous
 * chart library laid its labels out.
 */

export type PlateRect = { top: number; bottom: number };
/** A block of `height` px centred on `y` (pane-local, CSS px). */
export type PlateBlock = { y: number; height: number };

const overlaps = (top: number, height: number, r: PlateRect) => top < r.bottom + 1 && top + height > r.top - 1;

/**
 * Tops of `blocks` (same order as given), pushed apart from `fixed` (plates
 * another view pins, such as the last-price label) and from each other.
 */
export function stackedPlateTops(blocks: readonly PlateBlock[], fixed: readonly PlateRect[] = []): number[] {
  const top = new Array<number>(blocks.length).fill(0);
  // Top to bottom (creation order breaks a tie, so the stack is stable).
  const order = blocks.map((_, i) => i).sort((a, b) => blocks[a].y - blocks[b].y || a - b);
  const placed: PlateRect[] = [];
  for (const i of order) {
    const { y, height } = blocks[i];
    let at = y - height / 2;
    // Up to four passes: a plate pushed below one may reach another.
    for (let pass = 0; pass < 4; pass++) {
      let moved = false;
      for (const r of fixed) {
        if (!overlaps(at, height, r)) continue;
        // Above the whole pinned plate, or below it: the side the price is on.
        at = y < r.top ? r.top - height - 1 : r.bottom + 1;
        moved = true;
      }
      for (const r of placed) {
        if (!overlaps(at, height, r)) continue;
        at = r.bottom + 1;
        moved = true;
      }
      if (!moved) break;
    }
    placed.push({ top: at, bottom: at + height });
    top[i] = at;
  }
  return top;
}

/** Plates other views pin on an axis; the price-line labels go around them. */
type Pin = { pane: () => number; rect: () => PlateRect | null };
const pinned = new WeakMap<object, Map<object, Pin>>();

/** Pins `rect` (read on every frame, so a moved price moves it) for `id`. */
export function pinAxisPlate(chart: object, id: object, pane: () => number, rect: () => PlateRect | null): void {
  let pins = pinned.get(chart);
  if (!pins) pinned.set(chart, (pins = new Map()));
  pins.set(id, { pane, rect });
}

export function unpinAxisPlate(chart: object, id: object): void {
  pinned.get(chart)?.delete(id);
}

/** The plates pinned on `pane`'s axis now (only the ones drawn at this frame). */
export function pinnedAxisPlates(chart: object, pane: number): PlateRect[] {
  const out: PlateRect[] = [];
  for (const pin of pinned.get(chart)?.values() ?? []) {
    if (pin.pane() !== pane) continue;
    const r = pin.rect();
    if (r) out.push(r);
  }
  return out;
}
