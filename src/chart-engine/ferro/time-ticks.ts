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
    if (chosen.length > fit.maxTicks) chosen = thin(chosen, fit.maxTicks);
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
