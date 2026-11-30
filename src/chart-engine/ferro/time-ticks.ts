/*
 * Time-axis ticks for the charts drawn on FerroChart.
 *
 * FerroChart owns the bar geometry but draws its own, English, UTC time
 * labels. The app's labels are in the reader's language and in the exchange's
 * zone (a daily bar stamped at midnight UTC is read in UTC, an intraday bar in
 * the exchange zone), so the axis is drawn here: one label at each bar that
 * starts a new calendar unit, thinned to the labels that fit.
 */
export type TickUnit = "year" | "month" | "day" | "hour" | "minute";

const RANK: Record<TickUnit, number> = { minute: 1, hour: 2, day: 3, month: 4, year: 5 };

/** The unit that starts at `curMs`, given the previous bar's wall-clock time, or null within a unit. */
export function unitAt(prevMs: number, curMs: number): TickUnit | null {
  const prev = new Date(prevMs);
  const cur = new Date(curMs);
  if (cur.getUTCFullYear() !== prev.getUTCFullYear()) return "year";
  if (cur.getUTCMonth() !== prev.getUTCMonth()) return "month";
  if (cur.getUTCDate() !== prev.getUTCDate()) return "day";
  if (cur.getUTCHours() !== prev.getUTCHours()) return "hour";
  if (cur.getUTCMinutes() !== prev.getUTCMinutes()) return "minute";
  return null;
}

export type TimeTick = { index: number; unit: TickUnit };

export type TickFit = {
  /** Most labels the axis may show. */
  maxTicks: number;
  /** x (CSS px) of a bar's center. */
  xOf: (index: number) => number;
  /** Closest two labels may be, CSS px. */
  gap: number;
};

/**
 * Bars in the visible range that start a calendar unit, strongest first when
 * they do not all fit, then thinned to the given pixel gap.
 */
export function chooseTimeTicks(
  times: readonly number[],
  localMs: (sec: number) => number,
  view: { from: number; to: number },
  fit: TickFit,
): TimeTick[] {
  const count = times.length;
  if (count === 0) return [];
  const from = Math.max(0, Math.floor(view.from));
  const to = Math.min(count - 1, Math.ceil(view.to));
  if (to < from) return [];

  const candidates: TimeTick[] = [];
  for (let i = from; i <= to; i++) {
    if (i === from) {
      const unit = from > 0 ? unitAt(localMs(times[from - 1]), localMs(times[from])) : null;
      candidates.push({ index: i, unit: unit ?? "day" });
      continue;
    }
    const unit = unitAt(localMs(times[i - 1]), localMs(times[i]));
    if (unit) candidates.push({ index: i, unit });
  }

  let chosen = candidates;
  if (chosen.length > fit.maxTicks) {
    // The coarsest calendar unit with at least two boundaries, so the axis
    // reads "Feb, Mar, Apr" rather than every day.
    const units = [...new Set(candidates.map((t) => t.unit))].sort((a, b) => RANK[b] - RANK[a]);
    for (const unit of units) {
      const same = candidates.filter((t) => RANK[t.unit] >= RANK[unit]);
      if (same.length >= 2 && same.length <= fit.maxTicks) {
        chosen = same;
        break;
      }
    }
    if (chosen.length > fit.maxTicks) {
      // Nothing fits whole: keep the coarsest unit (years, not a mix of years
      // and months) and thin that, as the weighted axis does.
      const coarse = candidates.filter((t) => RANK[t.unit] >= RANK[units[0]]);
      if (coarse.length >= 2) chosen = coarse;
      chosen = thin(chosen, fit.maxTicks);
    }
  }

  const out: TimeTick[] = [];
  let lastX = -Infinity;
  for (const tick of chosen) {
    const x = fit.xOf(tick.index);
    if (!Number.isFinite(x)) continue;
    if (x - lastX < fit.gap) continue;
    out.push(tick);
    lastX = x;
  }
  return out;
}

/** Evenly spaced ticks, keeping the first and the last. */
function thin(list: TimeTick[], max: number): TimeTick[] {
  if (list.length <= max) return list;
  if (max <= 1) return [list[0]];
  const out: TimeTick[] = [];
  for (let k = 0; k < max; k++) out.push(list[Math.round((k * (list.length - 1)) / (max - 1))]);
  return out;
}

// ---------------------------------------------------------------- weighted ticks

/**
 * The library's tick weights, as the app's horizontal scale behaviour writes
 * them (`zoned-time-scale.ts`): year 70, month 60, day 50, hour 30, minute 20.
 */
export function unitOfWeight(weight: number): TickUnit | null {
  if (!(weight > 0)) return null;
  if (weight >= 70) return "year";
  if (weight >= 60) return "month";
  if (weight >= 50) return "day";
  if (weight >= 30) return "hour";
  return "minute";
}

/**
 * The old library's tick kind (TickMarkType) for a bar weight, given the axis
 * settings: seconds read as a time with seconds when the chart shows them, any
 * intraday bar as a time when the axis shows times and as a day otherwise. The
 * weight alone cannot tell a second from a minute, so the axis options decide.
 */
export function tickMarkTypeOfWeight(weight: number, timeVisible: boolean, secondsVisible: boolean): number {
  if (weight >= 70) return 0;
  if (weight >= 60) return 1;
  if (weight >= 50) return 2;
  if (!(weight > 0)) return 2;
  if (!timeVisible) return 2;
  return secondsVisible && weight <= 10 ? 4 : 3;
}

export type AxisTickFit = {
  /** Most labels the axis may show. */
  maxTicks: number;
  /** Closest two labels may be, CSS px. */
  gap: number;
  /** x (CSS px) of a bar, or null when it is not placeable. */
  xOf: (index: number) => number | null;
  /** Width (CSS px) of the label at `index`. */
  widthOf: (index: number) => number;
  /** Left and right edges of the plot, CSS px. */
  left?: number;
  right?: number;
};

/**
 * The axis labels of a chart that has no axis formatter hook: the bars whose
 * weight starts a calendar unit, strongest (year, month, day…) first when they
 * do not all fit, thinned to a pixel gap. `weights[i]` is the weight of bar
 * `i`, 0 for a bar inside a unit (see `unitOfWeight`).
 */
export function chooseAxisTicks(
  times: readonly number[],
  weights: readonly number[],
  fit: AxisTickFit,
): TimeTick[] {
  const count = Math.min(times.length, weights.length);
  if (count === 0) return [];
  const candidates: (TimeTick & { weight: number })[] = [];
  for (let i = 0; i < count; i++) {
    const unit = unitOfWeight(weights[i]);
    if (unit) candidates.push({ index: i, unit, weight: weights[i] });
  }

  let chosen: TimeTick[];
  if (candidates.length) {
    // The coarsest unit with at least two boundaries that still fits, so the
    // axis reads "Feb, Mar, Apr" rather than every day.
    const levels = [...new Set(candidates.map((c) => c.weight))].sort((a, b) => b - a);
    let picked: (TimeTick & { weight: number })[] | null = null;
    for (const level of levels) {
      const same = candidates.filter((c) => c.weight >= level);
      if (same.length >= 2 && same.length <= fit.maxTicks) {
        picked = same;
        break;
      }
    }
    if (!picked) {
      picked = candidates.filter((c) => c.weight >= levels[0]);
      if (picked.length < 2) picked = candidates;
    }
    chosen = picked.length > fit.maxTicks ? thin(picked, fit.maxTicks) : picked;
  } else {
    chosen = fallbackTicks(times, fit.maxTicks);
  }

  const out: TimeTick[] = [];
  let lastRight = -Infinity;
  for (const tick of chosen) {
    const x = fit.xOf(tick.index);
    if (x === null || !Number.isFinite(x)) continue;
    const half = fit.widthOf(tick.index) / 2;
    const left = x - half;
    const right = x + half;
    if (fit.left !== undefined && left < fit.left + 1) continue;
    if (fit.right !== undefined && right > fit.right - 1) continue;
    if (left < lastRight + fit.gap) continue;
    out.push({ index: tick.index, unit: tick.unit });
    lastRight = right;
  }
  return out;
}

/** Evenly spaced labels when no bar starts a unit (second bars, one day of ticks). */
function fallbackTicks(times: readonly number[], max: number): TimeTick[] {
  const count = times.length;
  if (count === 0) return [];
  const step = count > 1 ? (times[count - 1] - times[0]) / (count - 1) : 0;
  const unit: TickUnit = step >= 86_400 ? "day" : "minute";
  const n = Math.min(count, Math.max(2, max));
  const out: TimeTick[] = [];
  for (let k = 0; k < n; k++) out.push({ index: Math.round((k * (count - 1)) / Math.max(1, n - 1)), unit });
  return out;
}
