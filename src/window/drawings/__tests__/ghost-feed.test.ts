import { describe, expect, it } from "vitest";
import { sceneGhostFeed } from "lightweight-charts-drawing/core/scene/markers";
import { finishPlacement, ghostFeedAmplitude } from "lightweight-charts-drawing/core/interact/placement";
import type { Coords } from "lightweight-charts-drawing/core/coords";
import type { DataPoint, Drawing, DrawingStyle } from "lightweight-charts-drawing/core/types";

const BAR0 = 1_700_000_000;
const BAR_SEC = 60;
const PX = 8;
/** Bars 0..39, 8px apart, price 100 → y 500 at 100 units per price unit. */
const coords = {
  timeToBarIndex: (t: unknown) => Math.round(((t as number) - BAR0) / BAR_SEC),
  timeToX: (t: unknown) => 20 + (((t as number) - BAR0) / BAR_SEC) * PX,
  priceToY: (p: number) => 500 - (p - 100) * 100,
  pipSize: () => 0.5,
  bars: () => [{ high: 101, low: 99 }, { high: 103, low: 100 }],
} as unknown as Coords;

const dp = (i: number, price: number) => ({ time: BAR0 + i * BAR_SEC, price }) as unknown as DataPoint;
const style = { color: "#2962ff", width: 1 } as unknown as DrawingStyle;

/** Coords of the same chart zoomed to `px` pixels per bar. */
function zoomed(px: number): Coords {
  return {
    ...coords,
    timeToX: (t: unknown) => 20 + (((t as number) - BAR0) / BAR_SEC) * px,
  } as unknown as Coords;
}

/** The candle bodies of a ghost-feed scene: their x, width and vertical extent. */
function bodies(points: DataPoint[], amplitude?: number, c: Coords = coords) {
  const ghost = amplitude === undefined ? undefined : { seed: 7, amplitude };
  const d = { id: "x", kind: "ghost-feed", points, style, ghost } as unknown as Drawing;
  const pts = points.map((p) => ({ x: c.timeToX(p.time)!, y: c.priceToY(p.price)! }));
  const scene = sceneGhostFeed(d, pts, false, style, c);
  const group = scene.find((s) => s.t === "group") as { items: { t: string; x?: number; y?: number; w?: number; h?: number }[] };
  return group.items.filter((i) => i.t === "rect").map((i) => ({ x: i.x!, w: i.w!, top: i.y!, bottom: i.y! + i.h! }));
}

describe("ghost feed candles (draft-aware, reference model)", () => {
  const zigzag = [dp(5, 100), dp(12, 130), dp(20, 105), dp(30, 135)];

  it("covers every leg, including the one being dragged, and closes on each anchor", () => {
    const candles = bodies(zigzag, 1);
    expect(candles.length).toBeGreaterThan(0);
    for (let leg = 0; leg < zigzag.length - 1; leg++) {
      const from = coords.timeToX(zigzag[leg].time)!;
      const to = coords.timeToX(zigzag[leg + 1].time)!;
      const lo = Math.min(from, to);
      const hi = Math.max(from, to);
      expect(candles.some((c) => c.x > lo && c.x <= hi + 0.5), `leg ${leg}`).toBe(true);
      // The leg's last candle body brackets its end anchor's price.
      const yTo = coords.priceToY(zigzag[leg + 1].price)!;
      const end = candles.filter((c) => c.x > lo && c.x <= hi + 0.5).pop()!;
      expect(end.top).toBeLessThanOrEqual(yTo + 1);
      expect(end.bottom).toBeGreaterThanOrEqual(yTo - 1);
    }
  });

  it("generates the same candles on every paint (nothing is stored per drawing)", () => {
    expect(bodies(zigzag, 1)).toEqual(bodies(zigzag, 1));
  });

  // What the placement preview renders: the first anchor + the cursor.
  it("draws candles for a one-leg draft, before anything is committed", () => {
    const draft = bodies([dp(5, 100), dp(20, 105)]);
    expect(draft.length).toBeGreaterThan(3);
    expect(draft).toEqual(bodies([dp(5, 100), dp(20, 105)], 0));
  });

  // A double-click (or an older save) can leave the last anchor twice: the
  // empty leg must neither add a candle nor shrink every candle's body.
  it("ignores a repeated anchor leg instead of thinning every candle", () => {
    const repeated = [...zigzag, dp(30, 135)];
    expect(bodies(repeated, 1, zoomed(40))).toEqual(bodies(zigzag, 1, zoomed(40)));
  });

  // CandleCraft zooms its bars to 320 px: the bodies follow the zoom.
  it("scales candle bodies with the bar spacing at deep zoom", () => {
    const normal = bodies(zigzag, 1);
    const deep = bodies(zigzag, 1, zoomed(200));
    expect(deep[0].w).toBe(121); // 2 * floor(0.3 * 200) + 1
    expect(deep[0].w).toBeGreaterThan(normal[0].w);
  });

  it("derives the amplitude from the loaded bars and freezes it at placement", () => {
    // mean high − low = (2 + 3) / 2 = 2.5 -> 5 pips of 0.5
    expect(ghostFeedAmplitude(zigzag[0], coords)).toBe(2.5);
    const placed = finishPlacement("ghost-feed", zigzag, coords, { w: 800, h: 500 });
    expect(placed?.ghost?.amplitude).toBe(2.5);
  });
});
