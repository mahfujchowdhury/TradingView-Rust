/*
 * Custom-series renderers for the chart types lightweight-charts has no
 * built-in for: Kagi, Point & Figure, Session Volume Profile, TPO (market
 * profile), Volume Footprint, HLC Area, Volume Candles, and Hi-Lo.
 *
 * Data honesty:
 *   • kagi / pnf     — pure close-price transforms (reversal/box from ATR,
 *                      like the Renko transform); synthetic index time axis.
 *   • svp / tpo      — per-session profiles computed from the LOADED bars:
 *                      each bar's volume (svp) or presence (tpo) is spread
 *                      uniformly across the price rows its range covers.
 *                      Session unit is inferred from the bar spacing: day for
 *                      intraday, month for daily, year for weekly/monthly.
 *   • volFootprint   — per-bar buy/sell cells need SUB-bar data; ChartView
 *                      feeds 1-minute bars (up/down split by the minute's
 *                      direction — the standard aggregate approximation).
 *                      Bars without sub-data render as plain candles.
 *   • hlcArea        — HLC Area: high + low lines with a band fill
 *                      between them and the close line on top.
 *   • volCandles     — Volume Candles: standard candles whose BODY WIDTH
 *                      follows the bar's volume weight (volume-widths.ts).
 *   • hilo           — High-Low: per-bar high↔low column + close tick,
 *                      coloured by close vs the previous close, with H/L value
 *                      labels at wide bar spacing.
 */
import type {
  CustomSeriesPricePlotValues,
  IChartApi,
  ICustomSeriesPaneRenderer,
  ICustomSeriesPaneView,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  MouseEventParams,
  PaneRendererCustomData,
  PriceToCoordinateConverter,
  SeriesAttachedParameter,
  Time,
} from "../../chart-engine/ferro/lightweight-charts";
import { customSeriesDefaultOptions, type CustomSeriesOptions } from "../../chart-engine/ferro/lightweight-charts";
import type { ChartTokens } from "./chart-tokens";
import { applyOpacity, parseColor } from "lightweight-charts-drawing/core/color";
import type { OHLC } from "./chart-types";
import type { KagiItem, PnfItem } from "./series-transforms";
import type { SvpStyle, TpoChartStyle } from "../header/chart-settings";
import { drawCompactText } from "./profiles/compact-text";
import { localDay, zoneOffsetFinder, type SymbolSessions } from "../../data/session";
import { volumeHalfWidth, volumeWidthFactor } from "./volume-widths";
import { pocOf, valueArea } from "./profiles/vbp-engine";
import { localNumber } from "../../i18n/format";
export type { KagiItem, PnfItem } from "./series-transforms";

type DrawTarget = Parameters<ICustomSeriesPaneRenderer["draw"]>[0];
type MediaScope = { context: CanvasRenderingContext2D; mediaSize: { width: number; height: number } };

function withMedia(target: DrawTarget, fn: (scope: MediaScope) => void): void {
  (target as unknown as { useMediaCoordinateSpace: (h: (s: MediaScope) => void) => void }).useMediaCoordinateSpace(fn);
}

/** The bars the library placed this frame: [visibleRange.from, to). The
 *  others keep the x of an older frame (or none), so drawing them piles stale
 *  bars up after a scroll-back prepend; `xOf` places any bar from its logical
 *  index (bars sit one bar spacing apart). Null when nothing is in view. */
export function visibleBars<T>(data: PaneRendererCustomData<Time, T & { time: Time }>): {
  from: number;
  to: number;
  xOf: (i: number) => number;
} | null {
  const r = data.visibleRange;
  if (!r || r.to <= r.from || r.from < 0 || r.from >= data.bars.length) return null;
  const to = Math.min(r.to, data.bars.length);
  const a = data.bars[r.from];
  return { from: r.from, to, xOf: (i: number) => a.x + (data.bars[i].time - a.time) * data.barSpacing };
}

function toSeconds(t: Time): number {
  if (typeof t === "number") return t;
  if (typeof t === "string") return Math.floor(new Date(t).getTime() / 1000);
  return Math.floor(
    new Date(`${t.year}-${String(t.month).padStart(2, "0")}-${String(t.day).padStart(2, "0")}`).getTime() / 1000,
  );
}

/** Median bar interval (seconds) — session-unit + sub-bar bucketing input. */
function medianDelta(raw: OHLC[]): number {
  const ds: number[] = [];
  for (let i = 1; i < Math.min(raw.length, 60); i++) {
    ds.push(toSeconds(raw[i].time) - toSeconds(raw[i - 1].time));
  }
  ds.sort((a, b) => a - b);
  return ds[Math.floor(ds.length / 2)] ?? 86400;
}



// ── Kagi ────────────────────────────────────────────────────────────────────

export class KagiPaneView implements ICustomSeriesPaneView<Time, KagiItem, CustomSeriesOptions> {
  private data: PaneRendererCustomData<Time, KagiItem> | null = null;
  constructor(private tokens: ChartTokens) {}
  priceValueBuilder(item: KagiItem): CustomSeriesPricePlotValues {
    return [Math.min(item.start, item.end), Math.max(item.start, item.end), item.end];
  }
  isWhitespace(d: KagiItem | { time: Time }): d is { time: Time } {
    return !("end" in d);
  }
  renderer(): ICustomSeriesPaneRenderer {
    return {
      draw: (target: DrawTarget, ptc: PriceToCoordinateConverter) => {
        const data = this.data;
        const vis = data ? visibleBars(data) : null;
        if (!data || !vis) return;
        withMedia(target, ({ context: ctx }) => {
          const st = this.tokens.styles.kagi;
          let proj = false;
          const stroke = (yang: boolean) => {
            ctx.strokeStyle = yang ? (proj ? st.projUp : st.up) : (proj ? st.projDown : st.down);
            ctx.lineWidth = yang ? 2.5 : 1;
          };
          for (let i = vis.from; i < vis.to; i++) {
            const bar = data.bars[i];
            const x = vis.xOf(i);
            const d = bar.originalData;
            proj = d.proj;
            // Horizontal connector from the previous column at its end price.
            if (i > 0) {
              const prev = data.bars[i - 1];
              const y = ptc(prev.originalData.end);
              if (y != null) {
                stroke(prev.originalData.segments[prev.originalData.segments.length - 1].yang);
                ctx.beginPath();
                ctx.moveTo(vis.xOf(i - 1), y);
                ctx.lineTo(x, y);
                ctx.stroke();
              }
            }
            for (const seg of d.segments) {
              const y0 = ptc(seg.from);
              const y1 = ptc(seg.to);
              if (y0 == null || y1 == null) continue;
              stroke(seg.yang);
              ctx.beginPath();
              ctx.moveTo(x, y0);
              ctx.lineTo(x, y1);
              ctx.stroke();
            }
          }
        });
      },
      update: (data: PaneRendererCustomData<Time, KagiItem>) => {
        this.data = data;
      },
    } as ICustomSeriesPaneRenderer & { update: (d: PaneRendererCustomData<Time, KagiItem>) => void };
  }
  update(data: PaneRendererCustomData<Time, KagiItem>): void {
    this.data = data;
  }
  defaultOptions(): CustomSeriesOptions {
    return customSeriesDefaultOptions;
  }
}

// ── Point & Figure ──────────────────────────────────────────────────────────

export class PnfPaneView implements ICustomSeriesPaneView<Time, PnfItem, CustomSeriesOptions> {
  private data: PaneRendererCustomData<Time, PnfItem> | null = null;
  constructor(private tokens: ChartTokens) {}
  priceValueBuilder(item: PnfItem): CustomSeriesPricePlotValues {
    const lo = Math.min(item.min, item.extra?.top ?? item.min) - item.box;
    const hi = Math.max(item.max, item.extra?.top ?? item.max);
    return [lo, hi, item.kind === "x" ? item.max : item.min];
  }
  isWhitespace(d: PnfItem | { time: Time }): d is { time: Time } {
    return !("box" in d);
  }
  renderer(): ICustomSeriesPaneRenderer {
    return {
      draw: (target: DrawTarget, ptc: PriceToCoordinateConverter) => {
        const data = this.data;
        const vis = data ? visibleBars(data) : null;
        if (!data || !vis) return;
        withMedia(target, ({ context: ctx }) => {
          const halfW = Math.max(2, Math.min(data.barSpacing * 0.4, 14));
          ctx.lineWidth = 1.5;
          const st = this.tokens.styles.pnf;
          const drawBox = (x: number, top: number, box: number, kind: "x" | "o", proj: boolean) => {
            const yTop = ptc(top);
            const yBot = ptc(top - box);
            if (yTop == null || yBot == null) return;
            ctx.strokeStyle = kind === "x" ? (proj ? st.projUp : st.up) : (proj ? st.projDown : st.down);
            const cy = (yTop + yBot) / 2;
            const halfH = Math.abs(yBot - yTop) / 2;
            const r = Math.min(halfW, Math.max(1.5, halfH * 0.8));
            ctx.beginPath();
            if (kind === "x") {
              ctx.moveTo(x - r, cy + r);
              ctx.lineTo(x + r, cy - r);
              ctx.moveTo(x - r, cy - r);
              ctx.lineTo(x + r, cy + r);
            } else {
              ctx.arc(x, cy, r, 0, Math.PI * 2);
            }
            ctx.stroke();
          };
          for (let i = vis.from; i < vis.to; i++) {
            const d = data.bars[i].originalData;
            const x = vis.xOf(i);
            for (let p = d.min; p <= d.max + 1e-9; p += d.box) drawBox(x, p, d.box, d.kind, d.proj);
            if (d.extra) drawBox(x, d.extra.top, d.box, d.extra.kind, d.proj);
          }
        });
      },
      update: (data: PaneRendererCustomData<Time, PnfItem>) => {
        this.data = data;
      },
    } as ICustomSeriesPaneRenderer & { update: (d: PaneRendererCustomData<Time, PnfItem>) => void };
  }
  update(data: PaneRendererCustomData<Time, PnfItem>): void {
    this.data = data;
  }
  defaultOptions(): CustomSeriesOptions {
    return customSeriesDefaultOptions;
  }
}

// ── Session profiles (SVP + TPO) ────────────────────────────────────────────

export type ProfileBlock = {
  top: number;
  bottom: number;
  rowH: number;
  /** Per-row up / down volume (svp; bar direction splits a bar's volume). */
  up: number[];
  down: number[];
  maxRow: number;
  /** Bar index span of the session inside the data (first … last). */
  first: number;
  last: number;
  poc: number;
  vaLo: number;
  vaHi: number;
};

/** One row of a TPO profile: its row index on the fixed price grid and the
 *  periods (block columns, 0 = the profile's first bar) that traded it. */
export type TpoRow = { index: number; periods: number[] };
/** Time price opportunity: the chart-type block profile, dastro-chart's
 *  layout. One column per block period, rows on a fixed price grid. */
export type TpoBlock = {
  first: number;
  last: number;
  /** Chart time (seconds) of each block period; index = column. */
  periods: number[];
  rows: TpoRow[];
  rowSize: number;
  gridLow: number;
  high: number;
  low: number;
  poc: number;
  vah: number;
  val: number;
  /** Interior runs of rows touched by exactly one period. */
  singles: [number, number][];
  poorHigh: boolean;
  poorLow: boolean;
  /** The widest row's period count: the profile's block width. */
  widest: number;
  open: number;
  close: number;
};
export type ProfileItem = {
  time: Time;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Present on the FIRST bar of each session. */
  profile?: ProfileBlock;
  /** Present on the FIRST bar of each TPO block period. */
  tpo?: TpoBlock;
  /** Developing POC / value area (svp) at this bar, prices. */
  dev?: { poc: number; vah: number; val: number };
};

/** SVP rows when the style has none. */
const PROFILE_ROWS = 24;

const TPO_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const tpoLetter = (i: number) => TPO_LETTERS[i % TPO_LETTERS.length];



/** Profile period key of a bar in the symbol's exchange calendar: its
 *  trading day (intraday charts: the extended session it belongs to, so an
 *  overnight session stays one profile), month or year. */
function sessionKey(sec: number, unit: "day" | "month" | "year", sessions: SymbolSessions): string {
  const day = unit === "day" ? sessions.extended.tradingDay(sec) : localDay(sessions.timeZone, sec);
  const d = new Date(day * 86400000).toISOString().slice(0, 10); // YYYY-MM-DD
  if (unit === "day") return d;
  if (unit === "month") return d.slice(0, 7);
  return d.slice(0, 4);
}

/** Session part of a bar: the symbol's pre-market, post-market, else market. */
function partOf(sec: number, sessions: SymbolSessions): "pre" | "market" | "post" {
  const part = sessions.extendedPart(sec);
  return part === "pre" ? "pre" : part === "post" ? "post" : "market";
}

/** Minutes after local midnight of `sec` in the exchange time zone. */
function exchangeMinuteOf(sec: number, sessions: SymbolSessions): number {
  const local = sec + zoneOffsetFinder(sessions.timeZone)(sec);
  return Math.floor((((local % 86400) + 86400) % 86400) / 60);
}

/** "HHMM-HHMM" → [start, end) minutes, null when malformed. */
function parseSession(s: string): [number, number] | null {
  const m = /^(\d{2})(\d{2})-(\d{2})(\d{2})$/.exec(s.trim());
  if (!m) return null;
  return [+m[1] * 60 + +m[2], +m[3] * 60 + +m[4]];
}

/** POC and value area of the row totals, by the same rules as the profile studies. */
function pocAndValueArea(total: number[], pct: number): { poc: number; lo: number; hi: number } {
  const poc = pocOf(total);
  const [lo, hi] = valueArea(total, poc, pct);
  return { poc, lo, hi };
}

const DAY_MS = 86_400_000;

/** The block period a bar belongs to: the symbol's trading day, its ISO week
 *  (Monday) or its month, so an overnight session stays one profile. */
function tpoPeriodKey(sec: number, period: "day" | "week" | "month", sessions: SymbolSessions): string {
  const day = sessions.extended.tradingDay(sec);
  if (period === "day") return String(day);
  const date = new Date(day * DAY_MS);
  if (period === "month") return date.toISOString().slice(0, 7);
  const dow = (date.getUTCDay() + 6) % 7;
  return String(day - dow);
}

/** The smallest step the recent prices sit on, when the session has no tick. */
function inferTpoTick(raw: OHLC[]): number {
  const recent = raw.slice(-400);
  for (const s of [100, 50, 25, 20, 10, 5, 2, 1, 0.5, 0.25, 0.2, 0.1, 0.05, 0.02, 0.01, 0.005, 0.002, 0.001, 0.0005, 0.0002, 0.0001]) {
    if (recent.length && recent.every((b) => [b.open, b.high, b.low, b.close].every((p) => Math.abs(Math.round(p / s) * s - p) < s * 1e-6))) return s;
  }
  return 0.01;
}

/** The nearest 1 / 2 / 2.5 / 5 / 10 x 10^n ticks to the auto row size
 *  (dastro-chart: a median day is cut into about forty rows). */
function roundedTpoRowSize(raw: number, tick: number): number {
  if (!(tick > 0)) return raw;
  const ticks = Math.max(raw / tick, 1);
  const pow = 10 ** Math.floor(Math.log10(ticks));
  const off = (a: number) => Math.max(a / ticks, ticks / a);
  let best = 1;
  for (const m of [1, 2, 2.5, 5, 10]) {
    const a = m * pow;
    if (off(a) < off(best * pow)) best = m;
  }
  return tick * Math.max(1, Math.round(best * pow));
}

/** Build one time-price-opportunity block profile per period from the loaded
 *  bars: a block is one bar, a row is a fixed price step, and a row's periods
 *  are the bars that traded it. Rows use `pocOf` / `valueArea` as the studies
 *  do, so the chart type and the indicator agree on POC and the value area. */
function buildTpo(
  raw: OHLC[],
  items: ProfileItem[],
  sessions: SymbolSessions,
  vaPercent: number,
  period: "day" | "week" | "month",
  blockMinutes: number,
  rowTicks: number,
): void {
  const tick = sessions.mintick > 0 ? sessions.mintick : inferTpoTick(raw);
  const groups: { key: string; idx: number[] }[] = [];
  for (let i = 0; i < raw.length; i++) {
    const k = tpoPeriodKey(toSeconds(raw[i].time), period, sessions);
    const g = groups[groups.length - 1];
    if (g && g.key === k) g.idx.push(i);
    else groups.push({ key: k, idx: [i] });
  }
  let globalHigh = -Infinity;
  let globalLow = Infinity;
  const days = new Map<number, [number, number]>();
  for (const b of raw) {
    globalHigh = Math.max(globalHigh, b.high);
    globalLow = Math.min(globalLow, b.low);
    const day = sessions.extended.tradingDay(toSeconds(b.time));
    const r = days.get(day);
    if (r) {
      r[0] = Math.min(r[0], b.low);
      r[1] = Math.max(r[1], b.high);
    } else days.set(day, [b.low, b.high]);
  }
  if (!(globalHigh > globalLow) || !groups.length) return;
  const ranges = [...days.values()].filter(([lo, hi]) => hi > lo).map(([lo, hi]) => hi - lo).sort((a, b) => a - b);
  const autoRaw = (ranges.length ? ranges[ranges.length >> 1] : globalHigh - globalLow) / 40;
  let rowSize = rowTicks > 0 && tick > 0 ? tick * rowTicks : roundedTpoRowSize(autoRaw, tick);
  // Too fine a row for the range would be millions of rows: fall back to auto.
  if ((globalHigh - globalLow) / rowSize > 20000) rowSize = roundedTpoRowSize((globalHigh - globalLow) / 40, tick);
  if (!(rowSize > 0)) return;
  const gridLow = Math.floor(globalLow / rowSize) * rowSize;
  const rowOf = (price: number) => Math.floor((price - gridLow) / rowSize);
  const blockSec = Math.max(60, Math.round(blockMinutes * 60));
  for (const g of groups) {
    // Periods are anchored to the session's first bar, so a block is a fixed
    // length of time, not a number of chart bars (1 hour is 1 hour on every
    // timeframe).
    const anchor = toSeconds(raw[g.idx[0]].time);
    const blockTimes = new Map<number, number>();
    const byRow = new Map<number, number[]>();
    for (const i of g.idx) {
      const sec = toSeconds(raw[i].time);
      const p = Math.max(0, Math.floor((sec - anchor) / blockSec));
      if (!blockTimes.has(p)) blockTimes.set(p, sec);
      const b = raw[i];
      const lo = rowOf(b.low);
      const hi = rowOf(b.high);
      for (let r = lo; r <= hi; r++) {
        let a = byRow.get(r);
        if (!a) byRow.set(r, (a = []));
        // A row counts each block once, not once per bar that traded it.
        if (a[a.length - 1] !== p) a.push(p);
      }
    }
    const blockCount = Math.max(0, ...blockTimes.keys()) + 1;
    const periods = Array.from({ length: blockCount }, (_, p) => blockTimes.get(p) ?? anchor + p * blockSec);
    const pairs = [...byRow.entries()].sort((a, b) => a[0] - b[0]);
    if (!pairs.length) continue;
    const firstRow = pairs[0][0];
    const lastRow = pairs[pairs.length - 1][0];
    const counts = new Array<number>(lastRow - firstRow + 1).fill(0);
    for (const [r, ps] of pairs) counts[r - firstRow] = ps.length;
    const poc = pocOf(counts);
    const [vaLo, vaHi] = valueArea(counts, poc, vaPercent);
    const singles: [number, number][] = [];
    let run = -1;
    for (let k = 0; k <= counts.length; k++) {
      const one = k < counts.length && counts[k] === 1;
      if (one) {
        if (run < 0) run = k;
        continue;
      }
      if (run >= 0) {
        if (run > 0 && k - 1 < counts.length - 1) singles.push([firstRow + run, firstRow + k - 1]);
        run = -1;
      }
    }
    let hi = -Infinity;
    let lo = Infinity;
    for (const i of g.idx) {
      hi = Math.max(hi, raw[i].high);
      lo = Math.min(lo, raw[i].low);
    }
    items[g.idx[0]].tpo = {
      first: g.idx[0],
      last: g.idx[g.idx.length - 1],
      periods,
      rows: pairs.map(([index, periods]) => ({ index, periods })),
      rowSize,
      gridLow,
      high: hi,
      low: lo,
      poc: gridLow + (firstRow + poc + 0.5) * rowSize,
      vah: gridLow + (firstRow + vaHi + 1) * rowSize,
      val: gridLow + (firstRow + vaLo) * rowSize,
      singles,
      poorHigh: counts[counts.length - 1] >= 2,
      poorLow: counts[0] >= 2,
      widest: pairs.reduce((m, [, ps]) => Math.max(m, ps.length), 1),
      open: raw[g.idx[0]].open,
      close: raw[g.idx[g.idx.length - 1]].close,
    };
  }
}

/** TPO items from the loaded bars: one block period per profile, rows from the
 *  symbol's tick and the style's row size. */
function toTpoProfile(raw: OHLC[], tpo: TpoChartStyle | undefined, sessions: SymbolSessions): ProfileItem[] {
  const items: ProfileItem[] = raw.map((r) => ({ time: r.time, open: r.open, high: r.high, low: r.low, close: r.close }));
  buildTpo(raw, items, sessions, tpo?.vaPercent ?? 70, tpo?.period ?? "day", tpo?.blockMinutes ?? 30, tpo?.rowTicks ?? 0);
  return items;
}

/** Group the loaded bars into sessions and build a volume by-price profile
 *  (svp), or hand the bars to the TPO block builder. Intraday: one session per
 *  trading day, filtered / split by the SVP "Sessions" input; daily: month;
 *  above: year. All in the symbol's own sessions (`symSessions`); nothing is
 *  drawn until they are known. */
export function toProfile(raw: OHLC[], mode: "svp" | "tpo", st: SvpStyle | undefined, symSessions: SymbolSessions | null, tpo?: TpoChartStyle): ProfileItem[] {
  if (raw.length === 0 || !symSessions) return [];
  if (mode === "tpo") return toTpoProfile(raw, tpo, symSessions);
  const delta = medianDelta(raw);
  const intraday = delta < 86400;
  const unit: "day" | "month" | "year" = intraday ? "day" : delta <= 86400 * 2 ? "month" : "year";
  const items: ProfileItem[] = raw.map((r) => ({ time: r.time, open: r.open, high: r.high, low: r.low, close: r.close }));
  const sessions = st && intraday ? st.sessions : "All";
  const custom = sessions === "Custom" && st ? parseSession(st.customSession) : null;
  // Which bars belong to a profile, and the key that splits sessions.
  const keyOf = (i: number): string | null => {
    const sec = toSeconds(raw[i].time);
    const day = sessionKey(sec, unit, symSessions);
    if (sessions === "All") return day;
    const part = partOf(sec, symSessions);
    if (sessions === "Each (pre-market, market, post-market)") return `${day}:${part}`;
    if (sessions === "Pre-market only") return part === "pre" ? day : null;
    if (sessions === "Market only") return part === "market" ? day : null;
    if (sessions === "Post-market only") return part === "post" ? day : null;
    if (custom) {
      const m = exchangeMinuteOf(sec, symSessions);
      return m >= custom[0] && m < custom[1] ? day : null;
    }
    return day;
  };
  const groups: { key: string; idx: number[] }[] = [];
  for (let i = 0; i < raw.length; i++) {
    const k = keyOf(i);
    if (k == null) continue;
    const g = groups[groups.length - 1];
    if (g && g.key === k) g.idx.push(i);
    else groups.push({ key: k, idx: [i] });
  }
  for (const g of groups) {
    let top = -Infinity;
    let bottom = Infinity;
    for (const i of g.idx) { top = Math.max(top, raw[i].high); bottom = Math.min(bottom, raw[i].low); }
    if (!(top > bottom)) continue;
    let n = PROFILE_ROWS;
    if (st) {
      if (st.rowsLayout === "Ticks Per Row") {
        const tick = Math.abs(raw[g.idx[0]].close) >= 1 ? 0.01 : 0.0001;
        n = Math.max(1, Math.min(2000, Math.ceil((top - bottom) / (tick * Math.max(1, st.rows)))));
      } else {
        n = Math.max(1, Math.round(st.rows));
      }
    }
    const rowH = (top - bottom) / n;
    const up = new Array<number>(n).fill(0);
    const down = new Array<number>(n).fill(0);
    const pct = st?.vaPercent ?? 70;
    const devs: ProfileItem["dev"][] = [];
    for (const i of g.idx) {
      const r = raw[i];
      const lo = Math.max(0, Math.floor((r.low - bottom) / rowH));
      const hi = Math.min(n - 1, Math.floor((r.high - bottom - 1e-9) / rowH));
      const w = (r.volume ?? 0) / (hi - lo + 1);
      const into = r.close >= r.open ? up : down;
      for (let k = lo; k <= hi; k++) into[k] += w;
      const tot = up.map((v, k) => v + down[k]);
      const d = pocAndValueArea(tot, pct);
      devs.push({ poc: bottom + rowH * (d.poc + 0.5), vah: bottom + rowH * (d.hi + 1), val: bottom + rowH * d.lo });
    }
    const total = up.map((v, k) => v + down[k]);
    const maxRow = total.reduce((m, v) => Math.max(m, v), 0);
    if (maxRow <= 0) continue;
    const va = pocAndValueArea(total, pct);
    items[g.idx[0]].profile = { top, bottom, rowH, up, down, maxRow, first: g.idx[0], last: g.idx[g.idx.length - 1], poc: va.poc, vaLo: va.lo, vaHi: va.hi };
    g.idx.forEach((i, k) => { items[i].dev = devs[k]; });
  }
  return items;
}

/** Session volume profile (svpStyle rows) and TPO block profile. SVP:
 *  candles (Candles rows), per session a histogram box, up / down (or
 *  total / delta) volume rows — value-area rows in the value-area colours —
 *  grown from the session's left or right edge to Width % of the session,
 *  optional row values, VAH / VAL / POC lines (optionally extended right)
 *  and the developing POC / value area step lines. */
export class ProfilePaneView implements ICustomSeriesPaneView<Time, ProfileItem, CustomSeriesOptions> {
  private data: PaneRendererCustomData<Time, ProfileItem> | null = null;
  /** TPO blocks in load order, for the crosshair hover outline. */
  private blocks: TpoBlock[] = [];
  constructor(private tokens: ChartTokens, private mode: "svp" | "tpo") {}
  priceValueBuilder(item: ProfileItem): CustomSeriesPricePlotValues {
    return [item.low, item.high, item.close];
  }
  isWhitespace(d: ProfileItem | { time: Time }): d is { time: Time } {
    return !("close" in d);
  }
  renderer(): ICustomSeriesPaneRenderer {
    return {
      draw: (target: DrawTarget, ptc: PriceToCoordinateConverter) => {
        const data = this.data;
        const vis = data ? visibleBars(data) : null;
        if (!data || !vis) return;
        withMedia(target, ({ context: ctx, mediaSize }) => {
          const bars = data.bars;
          // TPO can keep the candles under its blocks (dastro / openalgo's
          // "candles on the profile"): they are drawn first, so the
          // translucent blocks and compact letters sit on top.
          if (this.mode === "svp" || (this.mode === "tpo" && this.tokens.styles.tpo?.showCandles)) {
            this.drawCandles(ctx, data, ptc, vis);
          }
          const st = this.tokens.styles.svp;
          // From the first bar of the period the view starts in: its profile
          // reaches into view.
          let start = vis.from;
          const key = this.mode === "tpo" ? "tpo" : "profile";
          while (start > 0 && !bars[start].originalData[key]) start--;
          for (let k = start; k < vis.to; k++) {
            const item = bars[k].originalData;
            if (this.mode === "tpo") {
              if (item.tpo) this.drawTpo(ctx, item.tpo, item, data, vis, ptc, mediaSize.width);
              continue;
            }
            const p = item.profile;
            if (!p) continue;
            const span = p.last - p.first;
            const x0 = vis.xOf(k) - data.barSpacing / 2;
            const x1 = x0 + (span + 1) * data.barSpacing;
            const yTop = ptc(p.top);
            const yBot = ptc(p.bottom);
            if (yTop == null || yBot == null) continue;
            // Histogram box.
            ctx.fillStyle = st.histBox;
            ctx.fillRect(x0, yTop, x1 - x0, yBot - yTop);
            const maxW = ((x1 - x0) * Math.max(1, Math.min(100, st.width))) / 100;
            const fromRight = st.placement === "Right";
            for (let r = 0; r < p.up.length; r++) {
              const ya = ptc(p.bottom + p.rowH * (r + 1));
              const yb = ptc(p.bottom + p.rowH * r);
              if (ya == null || yb == null) continue;
              const inVa = r >= p.vaLo && r <= p.vaHi;
              const upC = inVa ? st.vaUp : st.upVolume;
              const dnC = inVa ? st.vaDown : st.downVolume;
              const h = Math.max(1, yb - ya - 1);
              const segs: { v: number; c: string }[] =
                st.volume === "Total" ? [{ v: p.up[r] + p.down[r], c: upC }]
                : st.volume === "Delta" ? [{ v: Math.abs(p.up[r] - p.down[r]), c: p.up[r] >= p.down[r] ? upC : dnC }]
                : [{ v: p.up[r], c: upC }, { v: p.down[r], c: dnC }];
              let off = 0;
              for (const s of segs) {
                const w = (s.v / p.maxRow) * maxW;
                if (w <= 0) continue;
                ctx.fillStyle = s.c;
                ctx.fillRect(fromRight ? x1 - off - w : x0 + off, ya + 0.5, w, h);
                off += w;
              }
              if (st.showValues) {
                const v = st.volume === "Total" ? p.up[r] + p.down[r] : st.volume === "Delta" ? p.up[r] - p.down[r] : p.up[r] + p.down[r];
                ctx.fillStyle = st.valuesColor;
                ctx.font = `${Math.max(8, Math.min(12, h))}px ${this.tokens.fontFamily}`;
                ctx.textBaseline = "middle";
                ctx.textAlign = fromRight ? "right" : "left";
                ctx.fillText(compact(v), fromRight ? x1 - off - 2 : x0 + off + 2, ya + h / 2);
              }
            }
            const line = (price: number, ln: { on: boolean; extend: boolean; color: string; width: number; style: number }) => {
              if (!ln.on) return;
              const y = ptc(price);
              if (y == null) return;
              ctx.strokeStyle = ln.color;
              ctx.lineWidth = ln.width;
              ctx.setLineDash(dashFor(ln.style, ln.width));
              ctx.beginPath();
              ctx.moveTo(x0, y);
              ctx.lineTo(ln.extend ? mediaSize.width : x1, y);
              ctx.stroke();
              ctx.setLineDash([]);
            };
            line(p.bottom + p.rowH * (p.vaHi + 1), st.vah);
            line(p.bottom + p.rowH * p.vaLo, st.val);
            line(p.bottom + p.rowH * (p.poc + 0.5), st.poc);
          }
          // Developing POC / value area: step lines through the bars.
          const dev = (pick: (d: NonNullable<ProfileItem["dev"]>) => number, ln: { on: boolean; color: string; width: number; style: number }) => {
            if (!ln.on) return;
            ctx.strokeStyle = ln.color;
            ctx.lineWidth = ln.width;
            ctx.setLineDash(dashFor(ln.style, ln.width));
            ctx.beginPath();
            let prevY: number | null = null;
            for (let k = Math.max(0, vis.from - 1); k < vis.to; k++) {
              const b = bars[k];
              const d = b.originalData.dev;
              if (!d || b.originalData.profile) prevY = null;
              if (!d) continue;
              const y = ptc(pick(d));
              if (y == null) continue;
              const x = vis.xOf(k);
              const xl = x - data.barSpacing / 2;
              if (prevY == null) ctx.moveTo(xl, y);
              else ctx.lineTo(xl, y);
              ctx.lineTo(x + data.barSpacing / 2, y);
              prevY = y;
            }
            ctx.stroke();
            ctx.setLineDash([]);
          };
          if (this.mode === "svp") {
            dev((d) => d.poc, st.devPoc);
            dev((d) => d.vah, st.devVa);
            dev((d) => d.val, st.devVa);
          }
        });
      },
      update: (data: PaneRendererCustomData<Time, ProfileItem>) => {
        this.remember(data);
      },
    } as ICustomSeriesPaneRenderer & { update: (d: PaneRendererCustomData<Time, ProfileItem>) => void };
  }
  private remember(data: PaneRendererCustomData<Time, ProfileItem>): void {
    this.data = data;
    this.blocks = [];
    for (const bar of data.bars) if (bar.originalData.tpo) this.blocks.push(bar.originalData.tpo);
  }
  private drawCandles(
    ctx: CanvasRenderingContext2D,
    data: PaneRendererCustomData<Time, ProfileItem>,
    ptc: PriceToCoordinateConverter,
    vis: NonNullable<ReturnType<typeof visibleBars>>,
  ) {
    const c = this.tokens.styles.candle;
    const bodyW = Math.max(1, data.barSpacing * 0.6);
    for (let i = vis.from; i < vis.to; i++) {
      const bar = { x: vis.xOf(i) };
      const d = data.bars[i].originalData;
      const up = d.close >= d.open;
      const yH = ptc(d.high);
      const yL = ptc(d.low);
      const yO = ptc(d.open);
      const yC = ptc(d.close);
      if (yH == null || yL == null || yO == null || yC == null) continue;
      if (c.wick) {
        ctx.strokeStyle = up ? c.wickUp : c.wickDown;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(bar.x, yH);
        ctx.lineTo(bar.x, yL);
        ctx.stroke();
      }
      const top = Math.min(yO, yC);
      const h = Math.max(1, Math.abs(yC - yO));
      if (c.body) {
        ctx.fillStyle = up ? c.bodyUp : c.bodyDown;
        ctx.fillRect(bar.x - bodyW / 2, top, bodyW, h);
      }
      if (c.border) {
        ctx.strokeStyle = up ? c.borderUp : c.borderDown;
        ctx.strokeRect(bar.x - bodyW / 2 + 0.5, top + 0.5, Math.max(0, bodyW - 1), Math.max(0, h - 1));
      }
    }
  }
  /** Chart-type TPO: dastro-chart's period columns. One block per period that
   *  traded a row, brightness / solid / heat-map / candle colouring, the open
   *  and close rows highlighted, and POC / VAH / VAL / poor labels on the
   *  profile's right edge. */
  private drawTpo(
    ctx: CanvasRenderingContext2D,
    t: TpoBlock,
    item: ProfileItem,
    data: PaneRendererCustomData<Time, ProfileItem>,
    vis: NonNullable<ReturnType<typeof visibleBars>>,
    ptc: PriceToCoordinateConverter,
    plotWidth: number,
  ): void {
    const spacing = data.barSpacing;
    if (!(spacing > 0) || !t.periods.length) return;
    const tk = this.tokens;
    const st = tk.styles.tpo;
    if (!st) return;
    const mode = st.blockMode;
    const compact = st.letters === "compact";
    const showLetters = st.letters !== "off";
    const widest = t.rows.reduce((m, r) => Math.max(m, r.periods.length), 1);
    // The profile spans the session's bars; a block is a slice of that span.
    const slot = spacing * (t.last - t.first + 1);
    // One column per block period. Compact letters keep a fixed width instead
    // of stretching, so the profile hugs the chart like openalgo's; block modes
    // give each block its slice of the session so gaps stay at their time.
    const col = compact ? Math.max(4, st.letterWidth) : slot / Math.max(1, t.periods.length);
    const blockW = compact ? Math.max(1, col - 1) : Math.max(1, col * 0.88);
    const x0 = vis.xOf(t.first) - spacing / 2;
    const leftOf = (p: number) => x0 + p * col + (compact ? 0 : (col - blockW) / 2);
    const last = Math.max(1, t.periods.length - 1);
    const rowOf = (price: number) => Math.floor((price - t.gridLow) / t.rowSize);
    const pocRow = rowOf(t.poc);
    const openRow = rowOf(t.open);
    const closeRow = rowOf(t.close);
    const singles = new Set<number>();
    for (const [lo, hi] of t.singles) for (let r = lo; r <= hi; r++) singles.add(r);
    const base = (role: "outside" | "value" | "poc") => (role === "poc" ? st.poc : role === "value" ? st.value : st.outside);
    const mix = (a: string, b: string, f: number) => {
      const pa = parseColor(a).hex;
      const pb = parseColor(b).hex;
      const ca = [0, 2, 4].map((i) => parseInt(pa.slice(i, i + 2), 16));
      const cb = [0, 2, 4].map((i) => parseInt(pb.slice(i, i + 2), 16));
      return `rgb(${ca.map((v, i) => Math.round(v + (cb[i] - v) * f)).join(", ")})`;
    };
    const color = (role: "outside" | "value" | "poc" | "single", p: number, count: number) => {
      if (role === "single") return st.single;
      if (mode === "solid") return base(role);
      if (mode === "heatmap" && role !== "poc") return mix(st.heatLow, st.heatHigh, count / widest);
      if (mode === "candle" && role !== "poc") return item.close < item.open ? tk.down : tk.up;
      const dim = role === "poc" ? 0.72 : role === "value" ? 0.6 : 0.3;
      return fade(base(role), 100 * (dim + (1 - dim) * (last ? p / last : 1)));
    };
    /** Compact letters are the only thing drawn, so they carry the role colour. */
    const compactInk = (role: "outside" | "value" | "poc" | "single", count: number) => {
      if (role === "single") return st.single;
      if (mode === "heatmap") return mix(st.heatLow, st.heatHigh, count / widest);
      if (mode === "candle") return item.close < item.open ? tk.down : tk.up;
      return base(role);
    };
    for (const row of t.rows) {
      const yTop = ptc(t.gridLow + (row.index + 1) * t.rowSize);
      const yBot = ptc(t.gridLow + row.index * t.rowSize);
      if (yTop == null || yBot == null) continue;
      const full = yBot - yTop;
      if (full <= 0) continue;
      const gap = full >= 3 ? Math.min(2, full * 0.12) : 0;
      const h = Math.max(1, full - gap);
      const mid = t.gridLow + (row.index + 0.5) * t.rowSize;
      const role = row.index === pocRow ? "poc" : singles.has(row.index) ? "single" : mid >= t.val && mid <= t.vah ? "value" : "outside";
      for (let j = 0; j < row.periods.length; j++) {
        const p = row.periods[j]!;
        const x = leftOf(p);
        if (x > plotWidth) break;
        const highlight = st.highlight && ((p === 0 && row.index === openRow) || (p === last && row.index === closeRow && last > 0));
        if (!compact) {
          ctx.fillStyle = highlight ? (p === 0 ? st.start : st.end) : color(role, p, row.periods.length);
          ctx.fillRect(x, yTop, blockW, h);
        }
        if (showLetters) {
          ctx.fillStyle = highlight
            ? (p === 0 ? st.start : st.end)
            : compact ? compactInk(role, row.periods.length) : st.text;
          if (compact) {
            // Pixel glyphs stay readable in rows a normal font cannot fit.
            if (!drawCompactText(ctx, tpoLetter(p), x + blockW / 2, yTop + h / 2, h, blockW)) {
              ctx.fillRect(Math.round(x), Math.round(yTop + h / 2), Math.max(1, blockW), 1);
            }
          } else if (blockW >= 9 && h >= 10) {
            ctx.font = `${Math.min(11, h - 2)}px ${tk.fontFamily}`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(tpoLetter(p), x + blockW / 2, yTop + h / 2);
          }
        }
      }
    }
    const xL = x0;
    const xR = x0 + slot;
    const line = (price: number, cfg: { on: boolean; color: string; width: number; style: number }, name: string, from = xL) => {
      if (!cfg.on || xR <= from) return;
      const y = ptc(price);
      if (y == null) return;
      ctx.strokeStyle = cfg.color;
      ctx.lineWidth = cfg.width;
      ctx.setLineDash(dashFor(cfg.style, cfg.width));
      ctx.beginPath();
      ctx.moveTo(from, y);
      ctx.lineTo(xR, y);
      ctx.stroke();
      ctx.setLineDash([]);
      if (st.showLabels && xR - xL >= 44) {
        ctx.fillStyle = cfg.color;
        ctx.font = `10px ${tk.fontFamily}`;
        ctx.textAlign = "right";
        ctx.textBaseline = "bottom";
        ctx.fillText(name, xR - 2, y - 1);
      }
    };
    const pocRowEntry = t.rows.find((r) => r.index === pocRow);
    const pocLast = pocRowEntry && pocRowEntry.periods.length ? Math.max(...pocRowEntry.periods) + 1 : t.periods.length;
    const pocEnd = x0 + pocLast * col;
    line(t.val, st.valLine, "VAL");
    line(t.vah, st.vahLine, "VAH");
    line(t.poc, st.pocLine, "POC", pocEnd);
    if (st.showPoor && (t.poorHigh || t.poorLow)) {
      const topRow = t.rows[t.rows.length - 1];
      const botRow = t.rows[0];
      const tag = (price: number, name: string) => {
        const y = ptc(price);
        if (y == null) return;
        ctx.strokeStyle = st.poor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(xL, y);
        ctx.lineTo(xR, y);
        ctx.stroke();
        if (st.showLabels && xR - xL >= 44) {
          ctx.fillStyle = st.poor;
          ctx.font = `10px ${tk.fontFamily}`;
          ctx.textAlign = "right";
          ctx.textBaseline = "bottom";
          ctx.fillText(name, xR - 2, y - 1);
        }
      };
      if (t.poorHigh) tag(t.gridLow + (topRow.index + 1) * t.rowSize, "PH");
      if (t.poorLow) tag(t.gridLow + botRow.index * t.rowSize, "PL");
    }
  }
  /** The TPO profile under `time`, in media pixels: the hover outline box. */
  hoverBox(time: Time, chart: IChartApi, series: ISeriesApi): { left: number; top: number; width: number; height: number; color: string } | null {
    const data = this.data;
    if (!data) return null;
    const sec = toSeconds(time);
    // A block covers several bars: match the session by its first/last bar
    // time, not by the block's first time alone.
    const block = this.blocks.find((b) => {
      const first = data.bars[b.first]?.originalData.time;
      const last = data.bars[b.last]?.originalData.time;
      return first != null && last != null && sec >= toSeconds(first) && sec <= toSeconds(last);
    });
    if (!block) return null;
    const first = data.bars[block.first]?.originalData.time;
    const last = data.bars[block.last]?.originalData.time;
    if (first == null || last == null) return null;
    const spacing = data.barSpacing;
    const half = spacing / 2;
    const xa = chart.timeScale().timeToCoordinate(first);
    const xb = chart.timeScale().timeToCoordinate(last);
    const yh = series.priceToCoordinate(block.high);
    const yl = series.priceToCoordinate(block.low);
    if (xa == null || xb == null || yh == null || yl == null) return null;
    const x0 = xa - half;
    const x1 = xb + half;
    if (x0 == null || x1 == null) return null;
    const st = this.tokens.styles.tpo;
    const col = st && st.letters === "compact" ? Math.max(4, st.letterWidth) : (x1 - x0) / Math.max(1, block.periods.length);
    return {
      left: x0,
      top: Math.min(yh, yl),
      width: Math.max(2, block.periods.length * col),
      height: Math.abs(yl - yh),
      color: fade(st?.text ?? this.tokens.text, 75),
    };
  }
  update(data: PaneRendererCustomData<Time, ProfileItem>): void {
    this.remember(data);
  }
  defaultOptions(): CustomSeriesOptions {
    return customSeriesDefaultOptions;
  }
}

type CrosshairApi = {
  subscribeCrosshairMove(handler: (param: MouseEventParams<Time>) => void): void;
  unsubscribeCrosshairMove(handler: (param: MouseEventParams<Time>) => void): void;
};

/** Outlines the TPO profile under the crosshair, as dastro-chart does. */
export class TpoHoverPrimitive implements ISeriesPrimitive<Time> {
  private chart: (IChartApi & CrosshairApi) | null = null;
  private series: ISeriesApi | null = null;
  private requestUpdate: (() => void) | null = null;
  private time: Time | null = null;
  constructor(private readonly view: ProfilePaneView) {}
  attached(param: SeriesAttachedParameter<Time>): void {
    this.chart = param.chart as IChartApi & CrosshairApi;
    this.series = param.series;
    this.requestUpdate = param.requestUpdate;
    this.chart.subscribeCrosshairMove(this.onMove);
  }
  detached(): void {
    this.chart?.unsubscribeCrosshairMove(this.onMove);
    this.chart = null;
    this.series = null;
    this.requestUpdate = null;
  }
  private readonly onMove = (param: MouseEventParams<Time>) => {
    if (param.time === this.time) return;
    this.time = param.time ?? null;
    this.requestUpdate?.();
  };
  paneViews(): readonly IPrimitivePaneView[] {
    return [{ zOrder: () => "top", renderer: () => ({ draw: (target: DrawTarget) => this.draw(target) }) }];
  }
  private draw(target: DrawTarget): void {
    const { chart, series, time } = this;
    if (!chart || !series || time == null) return;
    const box = this.view.hoverBox(time, chart, series);
    if (!box) return;
    withMedia(target, ({ context: ctx }) => {
      ctx.strokeStyle = box.color;
      ctx.lineWidth = 1;
      ctx.strokeRect(box.left + 0.5, box.top + 0.5, Math.max(1, box.width - 1), Math.max(1, box.height - 1));
    });
  }
}

/** A theme colour (hex or rgb/rgba) at `opacity` percent. */
function fade(color: string, opacity: number): string {
  return applyOpacity(parseColor(color).hex, opacity);
}

// ── Volume footprint ────────────────────────────────────────────────────────

export type FootprintItem = {
  time: Time;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Buy/sell volume per price cell, from 1-minute sub-bars. Absent when no
   *  sub-data covers this bar (renders as a plain candle). */
  cells?: { p0: number; p1: number; up: number; down: number }[];
  maxCell?: number;
};

const FOOTPRINT_ROWS = 12;

/** Build per-bar buy/sell-by-price cells from 1-minute sub-bars: each minute's
 *  volume spreads uniformly over the cells its range covers and counts as buy
 *  (close >= open) or sell — the standard aggregate approximation of tick
 *  footprints. */
export function toFootprint(raw: OHLC[], subMinute: OHLC[] | undefined): FootprintItem[] {
  const items: FootprintItem[] = raw.map((r) => ({
    time: r.time,
    open: r.open,
    high: r.high,
    low: r.low,
    close: r.close,
  }));
  if (!subMinute || subMinute.length === 0 || raw.length === 0) return items;
  const delta = medianDelta(raw);
  if (delta >= 86400) return items; // footprint is intraday-only (sub-data infeasible)
  // Index sub-bars by owning chart bar (bars are time-ascending).
  let j = 0;
  const subsByBar: OHLC[][] = raw.map(() => []);
  const times = raw.map((r) => toSeconds(r.time));
  for (const sb of subMinute) {
    const t = toSeconds(sb.time);
    while (j < raw.length - 1 && t >= times[j + 1]) j++;
    if (t >= times[j] && t < times[j] + delta) subsByBar[j].push(sb);
    else if (t < times[0]) continue;
  }
  // j only walks forward; restart for out-of-order safety.
  for (let i = 0; i < raw.length; i++) {
    const subs = subsByBar[i];
    if (subs.length === 0) continue;
    const r = raw[i];
    const top = r.high;
    const bottom = r.low;
    if (!(top > bottom)) continue;
    const rowH = (top - bottom) / FOOTPRINT_ROWS;
    const up = new Array<number>(FOOTPRINT_ROWS).fill(0);
    const down = new Array<number>(FOOTPRINT_ROWS).fill(0);
    for (const sb of subs) {
      const lo = Math.max(0, Math.floor((sb.low - bottom) / rowH));
      const hi = Math.min(FOOTPRINT_ROWS - 1, Math.floor((sb.high - bottom - 1e-9) / rowH));
      const w = (sb.volume ?? 0) / (hi - lo + 1);
      const buy = sb.close >= sb.open;
      for (let k = lo; k <= hi; k++) {
        if (buy) up[k] += w;
        else down[k] += w;
      }
    }
    const cells = up.map((u, k) => ({
      p0: bottom + rowH * k,
      p1: bottom + rowH * (k + 1),
      up: u,
      down: down[k],
    }));
    const maxCell = cells.reduce((m, c) => Math.max(m, c.up, c.down), 0);
    if (maxCell > 0) {
      items[i].cells = cells;
      items[i].maxCell = maxCell;
    }
  }
  return items;
}

export class FootprintPaneView implements ICustomSeriesPaneView<Time, FootprintItem, CustomSeriesOptions> {
  private data: PaneRendererCustomData<Time, FootprintItem> | null = null;
  constructor(private tokens: ChartTokens) {}
  priceValueBuilder(item: FootprintItem): CustomSeriesPricePlotValues {
    return [item.low, item.high, item.close];
  }
  isWhitespace(d: FootprintItem | { time: Time }): d is { time: Time } {
    return !("close" in d);
  }
  renderer(): ICustomSeriesPaneRenderer {
    return {
      draw: (target: DrawTarget, ptc: PriceToCoordinateConverter) => {
        const data = this.data;
        const vis = data ? visibleBars(data) : null;
        if (!data || !vis) return;
        withMedia(target, ({ context: ctx }) => {
          const halfW = Math.max(2, data.barSpacing * 0.45);
          const showNumbers = data.barSpacing >= 60;
          for (let i = vis.from; i < vis.to; i++) {
            const bar = { x: vis.xOf(i) };
            const d = data.bars[i].originalData;
            const up = d.close >= d.open;
            const col = up ? this.tokens.up : this.tokens.down;
            const yH = ptc(d.high);
            const yL = ptc(d.low);
            const yO = ptc(d.open);
            const yC = ptc(d.close);
            if (yH == null || yL == null || yO == null || yC == null) continue;
            if (!d.cells || !d.maxCell) {
              // No sub-data → plain candle.
              ctx.strokeStyle = col;
              ctx.fillStyle = col;
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(bar.x, yH);
              ctx.lineTo(bar.x, yL);
              ctx.stroke();
              ctx.fillRect(bar.x - halfW * 0.6, Math.min(yO, yC), halfW * 1.2, Math.max(1, Math.abs(yC - yO)));
              continue;
            }
            // Wick + open/close ticks (skeleton).
            ctx.strokeStyle = col;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(bar.x, yH);
            ctx.lineTo(bar.x, yL);
            ctx.moveTo(bar.x - halfW, yO);
            ctx.lineTo(bar.x, yO);
            ctx.moveTo(bar.x, yC);
            ctx.lineTo(bar.x + halfW, yC);
            ctx.stroke();
            // Cells: sell (down) half to the left, buy (up) half to the right.
            for (const c of d.cells) {
              const y0 = ptc(c.p1);
              const y1 = ptc(c.p0);
              if (y0 == null || y1 == null) continue;
              const h = Math.max(1, y1 - y0 - 1);
              const wDown = (c.down / d.maxCell) * halfW;
              const wUp = (c.up / d.maxCell) * halfW;
              if (wDown > 0.5) {
                ctx.fillStyle = fade(this.tokens.down, 45);
                ctx.fillRect(bar.x - wDown, y0 + 0.5, wDown, h);
              }
              if (wUp > 0.5) {
                ctx.fillStyle = fade(this.tokens.up, 45);
                ctx.fillRect(bar.x, y0 + 0.5, wUp, h);
              }
              if (showNumbers && h >= 10) {
                ctx.fillStyle = this.tokens.text;
                ctx.font = "9px sans-serif";
                ctx.textAlign = "right";
                ctx.fillText(compact(c.down), bar.x - 3, y0 + h / 2 + 3);
                ctx.textAlign = "left";
                ctx.fillText(compact(c.up), bar.x + 3, y0 + h / 2 + 3);
              }
            }
          }
        });
      },
      update: (data: PaneRendererCustomData<Time, FootprintItem>) => {
        this.data = data;
      },
    } as ICustomSeriesPaneRenderer & { update: (d: PaneRendererCustomData<Time, FootprintItem>) => void };
  }
  update(data: PaneRendererCustomData<Time, FootprintItem>): void {
    this.data = data;
  }
  defaultOptions(): CustomSeriesOptions {
    return customSeriesDefaultOptions;
  }
}

function compact(v: number): string {
  if (v >= 1e6) return localNumber((v / 1e6).toFixed(1)) + "M";
  if (v >= 1e3) return localNumber((v / 1e3).toFixed(1)) + "K";
  return String(Math.round(v));
}


// ── HLC Area ────────────────────────────────────────────────────────────────

export type HlcAreaItem = {
  time: Time;
  high: number;
  low: number;
  close: number;
};

/** Pass-through of the loaded bars' H/L/C (no transform — the type is a pure
 *  rendering variant of the source series). */
export function toHlcArea(raw: OHLC[]): HlcAreaItem[] {
  return raw.map((r) => ({ time: r.time, high: r.high, low: r.low, close: r.close }));
}

/** HLC Area (hlcAreaStyle): high / low / close lines, the band between
 *  high and close filled with highCloseFillColor and the band between close
 *  and low with closeLowFillColor; high and low lines can be hidden. */
export class HlcAreaPaneView implements ICustomSeriesPaneView<Time, HlcAreaItem, CustomSeriesOptions> {
  private data: PaneRendererCustomData<Time, HlcAreaItem> | null = null;
  constructor(private tokens: ChartTokens) {}
  priceValueBuilder(item: HlcAreaItem): CustomSeriesPricePlotValues {
    return [item.low, item.high, item.close];
  }
  isWhitespace(d: HlcAreaItem | { time: Time }): d is { time: Time } {
    return !("close" in d);
  }
  renderer(): ICustomSeriesPaneRenderer {
    return {
      draw: (target: DrawTarget, ptc: PriceToCoordinateConverter) => {
        const data = this.data;
        const vis = data ? visibleBars(data) : null;
        if (!data || !vis || data.bars.length < 2) return;
        const st = this.tokens.styles.hlcArea;
        withMedia(target, ({ context: ctx }) => {
          const bars: { x: number; originalData: HlcAreaItem }[] = [];
          for (let i = Math.max(0, vis.from - 1); i < Math.min(data.bars.length, vis.to + 1); i++) {
            bars.push({ x: vis.xOf(i), originalData: data.bars[i].originalData });
          }
          const band = (a: (d: HlcAreaItem) => number, b: (d: HlcAreaItem) => number, color: string) => {
            ctx.beginPath();
            let started = false;
            for (const bar of bars) {
              const y = ptc(a(bar.originalData));
              if (y == null) continue;
              if (!started) { ctx.moveTo(bar.x, y); started = true; } else ctx.lineTo(bar.x, y);
            }
            for (let i = bars.length - 1; i >= 0; i--) {
              const y = ptc(b(bars[i].originalData));
              if (y != null) ctx.lineTo(bars[i].x, y);
            }
            ctx.closePath();
            ctx.fillStyle = color;
            ctx.fill();
          };
          band((d) => d.high, (d) => d.close, st.fillTop);
          band((d) => d.close, (d) => d.low, st.fillBottom);
          const polyline = (pick: (d: HlcAreaItem) => number, spec: { color: string; width: number; style: number }) => {
            ctx.beginPath();
            let open = false;
            for (const bar of bars) {
              const y = ptc(pick(bar.originalData));
              if (y == null) { open = false; continue; }
              if (!open) { ctx.moveTo(bar.x, y); open = true; } else ctx.lineTo(bar.x, y);
            }
            ctx.strokeStyle = spec.color;
            ctx.lineWidth = spec.width;
            ctx.setLineDash(dashFor(spec.style, spec.width));
            ctx.lineJoin = "round";
            ctx.stroke();
            ctx.setLineDash([]);
          };
          if (st.high.on) polyline((d) => d.high, st.high);
          if (st.low.on) polyline((d) => d.low, st.low);
          polyline((d) => d.close, st.close);
        });
      },
      update: (data: PaneRendererCustomData<Time, HlcAreaItem>) => {
        this.data = data;
      },
    } as ICustomSeriesPaneRenderer & { update: (d: PaneRendererCustomData<Time, HlcAreaItem>) => void };
  }
  update(data: PaneRendererCustomData<Time, HlcAreaItem>): void {
    this.data = data;
  }
  defaultOptions(): CustomSeriesOptions {
    return customSeriesDefaultOptions;
  }
}

/** Canvas dash pattern for the picker enum (0 solid, 1 dashed, 2 dotted). */
export function dashFor(style: number, width: number): number[] {
  const w = Math.max(1, width);
  return style === 1 ? [4 * w, 4 * w] : style === 2 ? [w, 2 * w] : [];
}

// ── Volume candles ──────────────────────────────────────────────────────────

export type VolCandleItem = {
  time: Time;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  prevClose: number | null;
};

export function toVolCandles(raw: OHLC[]): VolCandleItem[] {
  return raw.map((r, i) => ({
    time: r.time,
    open: r.open,
    high: r.high,
    low: r.low,
    close: r.close,
    volume: r.volume ?? 0,
    prevClose: i > 0 ? raw[i - 1].close : null,
  }));
}

/** Volume Candles: standard OHLC candles whose BODY WIDTH follows the bar's
 *  volume weight among the bars on screen (volume-widths.ts). Wick + colours
 *  as normal candles. */
export class VolCandlePaneView implements ICustomSeriesPaneView<Time, VolCandleItem, CustomSeriesOptions> {
  private data: PaneRendererCustomData<Time, VolCandleItem> | null = null;
  constructor(private tokens: ChartTokens) {}
  priceValueBuilder(item: VolCandleItem): CustomSeriesPricePlotValues {
    return [item.low, item.high, item.close];
  }
  isWhitespace(d: VolCandleItem | { time: Time }): d is { time: Time } {
    return !("close" in d);
  }
  renderer(): ICustomSeriesPaneRenderer {
    return {
      draw: (target: DrawTarget, ptc: PriceToCoordinateConverter) => {
        const data = this.data;
        const vis = data ? visibleBars(data) : null;
        if (!data || !vis) return;
        withMedia(target, ({ context: ctx, mediaSize }) => {
          // The bars on screen weigh the widths (the Volume columns read the same ones).
          const onScreen: number[] = [];
          for (let i = vis.from; i < vis.to; i++) {
            const x = vis.xOf(i);
            if (x >= 0 && x <= mediaSize.width) onScreen.push(data.bars[i].originalData.volume);
          }
          const factor = volumeWidthFactor(onScreen);
          const st = this.tokens.styles.volCandles;
          for (let i = vis.from; i < vis.to; i++) {
            const bar = { x: vis.xOf(i) };
            const d = data.bars[i].originalData;
            // "Color bars based on previous close": direction vs the previous
            // bar's close instead of the bar's own open.
            const up = st.prevClose && d.prevClose != null ? d.close >= d.prevClose : d.close >= d.open;
            const yH = ptc(d.high);
            const yL = ptc(d.low);
            const yO = ptc(d.open);
            const yC = ptc(d.close);
            if (yH == null || yL == null || yO == null || yC == null) continue;
            if (st.wick) {
              ctx.strokeStyle = up ? st.wickUp : st.wickDown;
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(bar.x, yH);
              ctx.lineTo(bar.x, yL);
              ctx.stroke();
            }
            const half = volumeHalfWidth(data.barSpacing, factor(d.volume));
            const top = Math.min(yO, yC);
            const h = Math.max(1, Math.abs(yC - yO));
            if (st.body) {
              ctx.fillStyle = up ? st.bodyUp : st.bodyDown;
              ctx.fillRect(bar.x - half, top, half * 2, h);
            }
            if (st.border) {
              ctx.strokeStyle = up ? st.borderUp : st.borderDown;
              ctx.lineWidth = 1;
              ctx.strokeRect(bar.x - half + 0.5, top + 0.5, Math.max(0, half * 2 - 1), Math.max(0, h - 1));
            }
          }
        });
      },
      update: (data: PaneRendererCustomData<Time, VolCandleItem>) => {
        this.data = data;
      },
    } as ICustomSeriesPaneRenderer & { update: (d: PaneRendererCustomData<Time, VolCandleItem>) => void };
  }
  update(data: PaneRendererCustomData<Time, VolCandleItem>): void {
    this.data = data;
  }
  defaultOptions(): CustomSeriesOptions {
    return customSeriesDefaultOptions;
  }
}

// ── Hi-Lo ───────────────────────────────────────────────────────────────────

export type HiLoItem = {
  time: Time;
  high: number;
  low: number;
  close: number;
};

export function toHiLo(raw: OHLC[]): HiLoItem[] {
  return raw.map((r) => ({ time: r.time, high: r.high, low: r.low, close: r.close }));
}

/** High-Low: a candle whose body
 *  spans high to low, width 0.4 x bar spacing, body / border in the style
 *  colours (no direction colouring, no close tick), and the high / low
 *  values printed above / below once the bar spacing exceeds 5 px; font
 *  size = the largest 7-36 px that fits the bar spacing - 2 (shown from
 *  8 px), padding 0.4 x font size. */
export class HiLoPaneView implements ICustomSeriesPaneView<Time, HiLoItem, CustomSeriesOptions> {
  private data: PaneRendererCustomData<Time, HiLoItem> | null = null;
  /** Widest high / low label shape ("000.00") of the data set, cached. */
  private labelCache = { key: "", text: "" };
  private longestLabel(bars: readonly { time: number; originalData: HiLoItem }[]): string {
    const key = `${bars.length}:${bars[0]?.time}:${bars[bars.length - 1]?.time}`;
    if (this.labelCache.key === key) return this.labelCache.text;
    let longest = "";
    for (const bar of bars) {
      for (const v of [bar.originalData.high, bar.originalData.low]) {
        const t = this.format(v).replace(/[0-9]/g, "0");
        if (t.length > longest.length) longest = t;
      }
    }
    this.labelCache = { key, text: longest };
    return longest;
  }
  constructor(private tokens: ChartTokens, private format: (p: number) => string = (p) => p.toFixed(2)) {}
  priceValueBuilder(item: HiLoItem): CustomSeriesPricePlotValues {
    return [item.low, item.high, item.close];
  }
  isWhitespace(d: HiLoItem | { time: Time }): d is { time: Time } {
    return !("close" in d);
  }
  renderer(): ICustomSeriesPaneRenderer {
    return {
      draw: (target: DrawTarget, ptc: PriceToCoordinateConverter) => {
        const data = this.data;
        const vis = data ? visibleBars(data) : null;
        if (!data || !vis) return;
        const st = this.tokens.styles.hilo;
        const family = this.tokens.fontFamily;
        withMedia(target, ({ context: ctx }) => {
          const w = Math.max(1, Math.round(0.4 * data.barSpacing));
          let fontSize = 0;
          if (st.labels && data.barSpacing > 5) {
            const longest = this.longestLabel(data.bars);
            const room = Math.floor(data.barSpacing) - 2;
            for (let f = 36; f >= 7; f--) {
              ctx.font = f + "px " + family;
              if (ctx.measureText(longest).width <= room) { fontSize = f; break; }
            }
          }
          for (let i = vis.from; i < vis.to; i++) {
            const bar = { x: vis.xOf(i) };
            const d = data.bars[i].originalData;
            const yH = ptc(d.high);
            const yL = ptc(d.low);
            if (yH == null || yL == null) continue;
            const top = Math.round(Math.min(yH, yL));
            const bottom = Math.round(Math.max(yH, yL));
            const left = Math.round(bar.x - w / 2);
            if (st.body) {
              ctx.fillStyle = st.bodyColor;
              ctx.fillRect(left, top, w, Math.max(1, bottom - top));
            }
            if (st.border) {
              ctx.strokeStyle = st.borderColor;
              ctx.lineWidth = 1;
              ctx.strokeRect(left + 0.5, top + 0.5, Math.max(0, w - 1), Math.max(0, bottom - top - 1));
            }
            if (fontSize >= 8) {
              ctx.font = fontSize + "px " + family;
              ctx.fillStyle = st.labelColor;
              ctx.textAlign = "center";
              const pad = 0.4 * fontSize;
              ctx.textBaseline = "alphabetic";
              ctx.fillText(this.format(d.high), Math.round(bar.x), top - pad);
              ctx.textBaseline = "top";
              ctx.fillText(this.format(d.low), Math.round(bar.x), bottom + pad);
            }
          }
        });
      },
      update: (data: PaneRendererCustomData<Time, HiLoItem>) => {
        this.data = data;
      },
    } as ICustomSeriesPaneRenderer & { update: (d: PaneRendererCustomData<Time, HiLoItem>) => void };
  }
  update(data: PaneRendererCustomData<Time, HiLoItem>): void {
    this.data = data;
  }
  defaultOptions(): CustomSeriesOptions {
    return customSeriesDefaultOptions;
  }
}
