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

/** The candle bodies of a ghost-feed scene: their x and vertical extent. */
function bodies(points: DataPoint[], amplitude?: number) {
  const ghost = amplitude === undefined ? undefined : { seed: 7, amplitude };
  const d = { id: "x", kind: "ghost-feed", points, style, ghost } as unknown as Drawing;
  const pts = points.map((p) => ({ x: coords.timeToX(p.time)!, y: coords.priceToY(p.price)! }));
  const scene = sceneGhostFeed(d, pts, false, style, coords);
  const group = scene.find((s) => s.t === "group") as { items: { t: string; x?: number; y?: number; h?: number }[] };
  return group.items.filter((i) => i.t === "rect").map((i) => ({ x: i.x!, top: i.y!, bottom: i.y! + i.h! }));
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

  it("derives the amplitude from the loaded bars and freezes it at placement", () => {
    // mean high − low = (2 + 3) / 2 = 2.5 -> 5 pips of 0.5
    expect(ghostFeedAmplitude(zigzag[0], coords)).toBe(2.5);
    const placed = finishPlacement("ghost-feed", zigzag, coords, { w: 800, h: 500 });
    expect(placed?.ghost?.amplitude).toBe(2.5);
  });
});
