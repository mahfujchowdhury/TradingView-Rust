/*
 * The volume footprint chart type's drawing (#426), after the reference app's
 * footprint pane view: per bar a thin candle in the middle, the sell cells on
 * its left and the buy cells on its right (Buy and sell, Ladder), one column on
 * its right (Delta, Total), or one column across the bar without its candle
 * (Volume: the row's total, Ask x Bid: "sell × buy" with the sell half and the
 * buy half coloured apart, as the reference render draws it); cells of equal
 * width (Cluster) or as wide as their volume (Profile); cell colours from the
 * four-step gradient of the bar's own volume range; the point of control row in
 * its colour; imbalance marks beside the rows; dashed VAH/VAL lines with a
 * triangle (and their names on wide bars); an info box under each footprint;
 * stacked imbalances and unfinished auctions projected right. A bar without a
 * footprint is a plain candle.
 */
import type {
  CustomSeriesPricePlotValues,
  ICustomSeriesPaneRenderer,
  ICustomSeriesPaneView,
  PaneRendererCustomData,
  PriceToCoordinateConverter,
  Time,
} from "../../chart-engine/ferro/lightweight-charts";
import { customSeriesDefaultOptions, type CustomSeriesOptions } from "../../chart-engine/ferro/lightweight-charts";
import { applyOpacity, parseColor } from "lightweight-charts-drawing/core/color";
import type { ChartTokens } from "./chart-tokens";
import type { OHLC } from "./chart-types";
import {
  buildFootprints,
  footprintRowSize,
  type DayOf,
  type Footprint,
  type FootprintCache,
  type FootprintItem,
  type FootprintLevel,
  type FootprintResult,
  type FootprintStyle,
  type FootprintZone,
  type IntrabarData,
} from "./footprint";
import { volumeFormat } from "../../data/volume-format";
import { localNumber } from "../../i18n/format";
import { translate } from "../../i18n/translator";

type DrawTarget = Parameters<ICustomSeriesPaneRenderer["draw"]>[0];
type MediaScope = { context: CanvasRenderingContext2D; mediaSize: { width: number; height: number } };

/** What a footprint chart is built from, besides its bars. `key` names the chart (symbol, interval, session): the
 *  row size is taken again when it changes. */
export type FootprintSource = {
  key: string;
  data: IntrabarData | null;
  minTick: number;
  /** Chart interval in seconds (null for months). */
  barSecs: number | null;
  /** Trading day of a time on intraday charts (session CVD), null above. */
  dayOf: DayOf | null;
  volumePrecision: number;
  /** Called with the footprints once built (the summary table shows them). */
  onBuilt?: (items: FootprintItem[]) => void;
};

/** Reference renderer constants. */
const MIN_FONT = 5;
const MAX_FONT = 42;
const FONT_COEFF = 0.6;
const CELL_MARGIN_COEFF = 0.2;
const CELL_MIN_MARGIN = 2;
const MIN_SPACING_BLOCKS = 3;
const MIN_SPACING_VA = 4;
const MIN_SPACING_SUMMARY = 80;
const STACKED_ALPHA = 15;
const AUCTION_HIGH_ALPHA = 15;
const AUCTION_LOW_ALPHA = 20;
/** Summary line heights by font size: [above this size, line height]. */
const SUMMARY_LINES: [number, number][] = [[8, 10], [11, 16], [16, 24], [21, 30], [26, 34]];

/** Theme colours of the labels and the info box (reference palette). */
function themeColors(dark: boolean) {
  return dark
    ? { labels: "#DBDBDB", back: "#0F0F0F", shadow: "#3D3D3D", label: "#FFFFFF", positive: "#089981", negative: "#F23645", neutral: "#DBDBDB" }
    : { labels: "#0F0F0F", back: "#FFFFFF", shadow: "#EBEBEB", label: "#000000", positive: "#089981", negative: "#F23645", neutral: "#0F0F0F" };
}

/** Black or white, whichever reads on `bg`. */
function textOn(bg: string): string {
  const { r, g, b } = rgbOf(bg);
  return (r * 299 + g * 587 + b * 114) / 1000 >= 128 ? "#000000" : "#FFFFFF";
}

function rgbOf(color: string): { r: number; g: number; b: number } {
  const hex = parseColor(color).hex.replace("#", "");
  return { r: parseInt(hex.slice(0, 2), 16) || 0, g: parseInt(hex.slice(2, 4), 16) || 0, b: parseInt(hex.slice(4, 6), 16) || 0 };
}

/** A colour of `colors` by where `v` sits in [min, max] (four quarters with the gradient). */
function colorIn(min: number, max: number, v: number, colors: readonly string[]): string {
  const span = max - min;
  if (span === 0 || !Number.isFinite(span)) return colors[0];
  return colors[Math.min(Math.floor(((v - min) / span) * colors.length), colors.length - 1)];
}

function minMax(values: number[]): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return [lo, hi];
}

/** `v` rounded to `digits` significant digits (reference: more digits as bars get wider). */
function significant(v: number, digits: number): number {
  if (!v) return v;
  const p = Math.pow(10, Math.ceil(Math.log10(Math.abs(v))) - digits);
  return Math.round(v / p) * p;
}

/** Left/right edges of a bar's parts (media pixels), reference geometry. */
type Columns = {
  candle: [number, number];
  left: [number, number];
  right: [number, number];
  /** Where the sell / buy imbalance marks go (null: no room). */
  sellMark: [number, number] | null;
  buyMark: [number, number] | null;
  /** The level lines' span. */
  level: [number, number];
  /** The summary box's span. */
  summary: [number, number];
};

/** Where a bar's footprint sits: two columns around the candle (sided), one column right of the candle (right), or one
 *  column across the bar with no candle of its own (full). */
type ColumnsMode = "sided" | "right" | "full";

function columnsOf(x: number, spacing: number, mode: ColumnsMode, profile: boolean, marks: boolean): Columns {
  const sided = mode === "sided";
  const r = Math.round(0.35 * spacing);
  const a = Math.round(0.1 * spacing);
  const left: [number, number] = [x - a - r, x - a];
  const right: [number, number] = [x + a + 1, x + a + 1 + r];
  const total: [number, number] = [x + a + 1, x + a + 1 + 2 * r];
  const candle: [number, number] = [x - a, x + a + 1];
  const full: [number, number] = [left[0], right[1]];
  const barLeft = x - spacing / 2;
  const barRight = x + spacing / 2;
  const outer = Math.floor((spacing - (2 * r + 2 * a + 1)) / 2);
  const markWidth = (room: number): { w: number; off: number } | null => {
    const off = room - 1 >= 1 ? 1 : 0;
    const w = Math.min(3, room - off);
    return w < 1 ? null : { w, off };
  };
  const base: Columns = sided
    ? { candle, left, right, sellMark: null, buyMark: null, level: [left[0], right[1]], summary: [left[0], right[1]] }
    : mode === "full"
      ? { candle: full, left: full, right: full, sellMark: null, buyMark: null, level: full, summary: full }
      : { candle, left: total, right: total, sellMark: null, buyMark: null, level: [left[0], total[1]], summary: [candle[0], total[1]] };
  if (!marks || spacing < 10) return base;
  if (sided && profile) {
    const m = markWidth(Math.floor(0.25 * r));
    if (!m) return base;
    const n = m.w + m.off;
    return { ...base, sellMark: [left[1] - m.w, left[1]], buyMark: [right[0], right[0] + m.w], left: [left[0], left[1] - n], right: [right[0] + n, right[1]] };
  }
  if (sided) {
    const inner = Math.max(0, r - 2);
    const m = markWidth(outer + inner);
    if (!m) return base;
    const take = (gap: number) => Math.min(inner, Math.max(0, m.w + m.off - gap));
    const l: [number, number] = [left[0] + take(left[0] - barLeft), left[1]];
    const rr: [number, number] = [right[0], right[1] - take(barRight - right[1])];
    const s = Math.min(l[0], Math.max(barLeft + m.w, l[0] - m.off));
    const b = Math.max(rr[1], Math.min(barRight - m.w, rr[1] + m.off));
    return { ...base, left: l, right: rr, sellMark: [s - m.w, s], buyMark: [b, b + m.w] };
  }
  // One column (right of the candle, or across the bar): the marks sit at its edges.
  const [col0, col1] = base.left;
  if (profile) {
    const m = markWidth(Math.floor(0.5 * Math.max(0, Math.floor(0.25 * 2 * r) - 1)));
    if (!m) return base;
    const s = col0 + m.off;
    const b = s + m.w + m.off;
    const col: [number, number] = [b + m.w + m.off, col1];
    return { ...base, left: col, right: col, sellMark: [s, s + m.w], buyMark: [b, b + m.w] };
  }
  const m = markWidth(Math.floor(0.25 * 2 * r));
  if (!m) return base;
  const s = col0 + m.off;
  const col: [number, number] = [s + m.w, col1];
  return { ...base, left: col, right: col, sellMark: [s, s + m.w], buyMark: [col1 + m.off, col1 + m.off + m.w] };
}

/** A drawn cell: `color` fills it, `colorRight` (Ask x Bid) fills its right half instead; `textColorRight` is the text
 *  ink over that right half. */
type Cell = {
  x0: number; x1: number; y0: number; y1: number; color: string;
  colorRight?: string; text: string; textColor: string; textColorRight?: string; align: CanvasTextAlign;
};

export class FootprintPaneView implements ICustomSeriesPaneView<Time, FootprintItem, CustomSeriesOptions> {
  private data: PaneRendererCustomData<Time, FootprintItem> | null = null;
  private result: FootprintResult = { items: [], rowSize: 0, stacked: [], auctions: [] };
  private style: FootprintStyle;
  private cache: FootprintCache = new Map();
  private cacheKey = "";
  private rowKey = "";
  private rowSize = 0;
  private precision = 0;
  private cacheData: IntrabarData | null = null;
  constructor(private tokens: ChartTokens) {
    this.style = tokens.styles.volFootprint;
  }

  /** The footprints of `raw` (series items). */
  build(raw: OHLC[], src: FootprintSource | undefined, tokens: ChartTokens): FootprintItem[] {
    this.tokens = tokens;
    this.style = tokens.styles.volFootprint;
    const inputs = this.style.inputs;
    this.precision = src?.volumePrecision ?? 0;
    // The row size is taken when the chart (symbol, interval) or the row inputs change, not on each live bar.
    const rowKey = `${src?.key}|${inputs.rowSize}|${inputs.atrLength}|${inputs.ticksPerRow}|${src?.minTick}`;
    if ((rowKey !== this.rowKey || !(this.rowSize > 0)) && raw.length > 1) {
      this.rowKey = rowKey;
      this.rowSize = footprintRowSize(raw, inputs, src?.minTick ?? 0.01);
    }
    const cacheKey = `${this.rowSize}|${JSON.stringify(inputs)}`;
    if (cacheKey !== this.cacheKey || this.cacheData !== (src?.data ?? null)) {
      this.cache = new Map();
      this.cacheKey = cacheKey;
      this.cacheData = src?.data ?? null;
    }
    this.result = buildFootprints(raw, src?.data ?? null, inputs, this.rowSize, src?.barSecs ?? null, src?.dayOf ?? null, this.cache);
    src?.onBuilt?.(this.result.items);
    return this.result.items;
  }

  /** The footprints last built (the summary table reads them). */
  footprints(): FootprintResult {
    return this.result;
  }

  /** Format a volume as the footprint shows it. */
  formatVolume(v: number): string {
    return localNumber(volumeFormat(v, this.precision));
  }

  priceValueBuilder(item: FootprintItem): CustomSeriesPricePlotValues {
    return [item.low, item.high, item.close];
  }
  isWhitespace(d: FootprintItem | { time: Time }): d is { time: Time } {
    return !("close" in d);
  }
  update(data: PaneRendererCustomData<Time, FootprintItem>): void {
    this.data = data;
  }
  defaultOptions(): CustomSeriesOptions {
    return customSeriesDefaultOptions;
  }
  renderer(): ICustomSeriesPaneRenderer {
    return {
      draw: (target: DrawTarget, ptc: PriceToCoordinateConverter) => {
        const data = this.data;
        if (!data) return;
        (target as unknown as { useMediaCoordinateSpace: (h: (s: MediaScope) => void) => void }).useMediaCoordinateSpace((scope) =>
          this.draw(scope, data, ptc),
        );
      },
      update: (data: PaneRendererCustomData<Time, FootprintItem>) => {
        this.data = data;
      },
    } as ICustomSeriesPaneRenderer & { update: (d: PaneRendererCustomData<Time, FootprintItem>) => void };
  }

  private draw({ context: ctx, mediaSize }: MediaScope, data: PaneRendererCustomData<Time, FootprintItem>, ptc: PriceToCoordinateConverter): void {
    const r = data.visibleRange;
    if (!r || r.to <= r.from || r.from >= data.bars.length) return;
    const from = Math.max(0, r.from - 1);
    const to = Math.min(data.bars.length, r.to + 1);
    const a = data.bars[r.from];
    const xOf = (i: number) => a.x + (data.bars[i].time - a.time) * data.barSpacing;
    const st = this.style;
    const spacing = data.barSpacing;
    const sided = st.type === "Buy and sell" || st.type === "Ladder";
    const pair = st.type === "Ask x Bid";
    const mode: ColumnsMode = sided ? "sided" : pair || st.type === "Volume" ? "full" : "right";
    const profile = st.display === "Profile";
    const rowSize = this.result.rowSize;
    const dark = rgbOf(this.tokens.bg).r + rgbOf(this.tokens.bg).g + rgbOf(this.tokens.bg).b < 384;
    const theme = themeColors(dark);
    const y = (p: number) => ptc(p);
    /** Top and bottom (media px) of the row whose bottom is `price`. */
    const rowY = (price: number): [number, number] | null => {
      const top = y(price + rowSize);
      const bottom = y(price);
      if (top == null || bottom == null) return null;
      return [Math.round(Math.min(top, bottom)), Math.round(Math.max(top, bottom)) - 1];
    };

    // Projected zones under the footprints.
    if (rowSize > 0) {
      this.drawZones(ctx, spacing, xOf, from, to, mediaSize.width, rowY, mode, profile);
    }

    const blocks = spacing > MIN_SPACING_BLOCKS;
    const showVA = st.inputs.showVA && spacing > MIN_SPACING_VA;
    const showInfo = st.summary && st.summaryMode === "Info box" && spacing > MIN_SPACING_SUMMARY;
    const digits = 3 + [40, 55, 70].filter((t) => t < spacing / (sided || pair ? 2 : 1)).length;
    const label = (v: number) => this.formatVolume(significant(v, digits));
    const cells: Cell[] = [];
    const marks: { x0: number; x1: number; y0: number; y1: number; color: string }[] = [];
    const vaLines: { x0: number; x1: number; y: number; text: string; room: number }[] = [];
    const infos: { bar: FootprintItem; fp: Footprint; cols: Columns; top: number; rowH: number }[] = [];

    for (let i = from; i < to; i++) {
      const bar = data.bars[i].originalData;
      const x = Math.round(xOf(i));
      const fp = bar.fp;
      const cols = columnsOf(x, spacing, mode, profile, st.highlight);
      // Full-width columns cover the candle's place; a bar without a footprint keeps its plain candle.
      if (!fp || mode !== "full") this.drawCandle(ctx, bar, fp ? cols.candle : null, x, spacing, y);
      if (!fp || rowSize <= 0) continue;
      if (blocks) cells.push(...this.barCells(fp, cols, rowY, label));
      if (st.highlight) {
        for (const l of fp.levels) {
          if (!l.imbalance) continue;
          const ry = rowY(l.price);
          if (!ry) continue;
          if ((l.imbalance === "sell" || l.imbalance === "both") && cols.sellMark) marks.push({ x0: cols.sellMark[0], x1: cols.sellMark[1], y0: ry[0], y1: ry[1], color: st.highlightSell });
          if ((l.imbalance === "buy" || l.imbalance === "both") && cols.buyMark) marks.push({ x0: cols.buyMark[0], x1: cols.buyMark[1], y0: ry[0], y1: ry[1], color: st.highlightBuy });
        }
      }
      if (showVA) {
        const span: [number, number] = profile && mode === "right" ? [cols.candle[1], cols.level[1]] : cols.level;
        // Free space to the left of this footprint (the previous bar's cells end here).
        const prev = i > 0 ? columnsOf(Math.round(xOf(i - 1)), spacing, mode, profile, st.highlight) : null;
        const room = Math.floor(span[0] - (prev ? prev.level[1] : 0));
        const yh = y(fp.vah);
        const yl = y(fp.val);
        if (yh != null) vaLines.push({ x0: span[0], x1: span[1], y: Math.round(yh), text: "VAH", room });
        if (yl != null) vaLines.push({ x0: span[0], x1: span[1], y: Math.round(yl), text: "VAL", room });
      }
      if (showInfo) {
        const low = fp.levels[0].price;
        const ry = rowY(low);
        if (ry) infos.push({ bar, fp, cols, top: ry[1] + 1, rowH: Math.max(1, ry[1] - ry[0] + 1) });
      }
    }
    this.drawCells(ctx, cells, spacing);
    for (const m of marks) {
      ctx.fillStyle = m.color;
      ctx.fillRect(m.x0, m.y0, m.x1 - m.x0, Math.max(1, m.y1 - m.y0));
    }
    this.drawLevels(ctx, vaLines, theme.labels);
    for (const info of infos) this.drawInfo(ctx, info, sided || pair, pair, profile, theme, label);
  }

  /** A candle: in the candle zone when the bar has a footprint, else a plain one. */
  private drawCandle(ctx: CanvasRenderingContext2D, bar: FootprintItem, zone: [number, number] | null, x: number, spacing: number, y: (p: number) => number | null): void {
    const st = this.style;
    const yH = y(bar.high);
    const yL = y(bar.low);
    const yO = y(bar.open);
    const yC = y(bar.close);
    if (yH == null || yL == null || yO == null || yC == null) return;
    const up = bar.close >= bar.open;
    const half = zone ? (zone[1] - zone[0]) / 2 : Math.max(0.5, Math.floor(spacing * 0.8) / 2);
    if (st.wick) {
      ctx.fillStyle = up ? st.wickUp : st.wickDown;
      ctx.fillRect(x, Math.round(yH), 1, Math.max(1, Math.round(yL) - Math.round(yH)));
    }
    const top = Math.round(Math.min(yO, yC));
    const h = Math.max(1, Math.round(Math.max(yO, yC)) - top);
    const left = Math.round(x + 0.5 - half);
    const w = Math.max(1, Math.round(half * 2));
    if (st.body) {
      ctx.fillStyle = up ? st.bodyUp : st.bodyDown;
      ctx.fillRect(left, top, w, h);
    }
    if (st.border && w > 2) {
      ctx.strokeStyle = up ? st.borderUp : st.borderDown;
      ctx.lineWidth = 1;
      ctx.strokeRect(left + 0.5, top + 0.5, w - 1, Math.max(0, h - 1));
    }
  }

  /** The cells of one footprint. */
  private barCells(
    fp: Footprint,
    cols: Columns,
    rowY: (p: number) => [number, number] | null,
    label: (v: number) => string,
  ): Cell[] {
    const st = this.style;
    const profile = st.display === "Profile";
    const levels = fp.levels;
    const isPoc = (l: FootprintLevel) => st.poc && l.price === fp.poc;
    const out: Cell[] = [];
    type Anchor = "left" | "right" | "center";
    /** `side` narrowed to `ratio` of its width, held at its left, right or middle. */
    const span = (side: [number, number], ratio: number | null, anchor: Anchor): [number, number] => {
      let [x0, x1] = side;
      if (ratio !== null) {
        const w = Math.round((x1 - x0) * Math.max(0, Math.min(1, ratio)));
        if (anchor === "right") x0 = x1 - w;
        else if (anchor === "center") {
          const mid = (x0 + x1) / 2;
          x0 = mid - w / 2;
          x1 = mid + w / 2;
        } else x1 = x0 + w;
      }
      return [x0, x1];
    };
    const push = (l: FootprintLevel, side: [number, number], color: string | null, value: number, ratio: number | null, align: CanvasTextAlign, anchor: Anchor) => {
      const ry = rowY(l.price);
      if (!ry) return;
      const [x0, x1] = span(side, ratio, anchor);
      const bg = color ?? this.tokens.bg;
      out.push({ x0, x1, y0: ry[0], y1: ry[1], color: color ?? "", text: label(value), textColor: textOn(bg), align });
    };
    const sellOf = (l: FootprintLevel) => l.sell;
    const buyOf = (l: FootprintLevel) => l.buy;
    if (st.type === "Buy and sell" || st.type === "Ladder") {
      const [sMin, sMax] = minMax(levels.map(sellOf));
      const [bMin, bMax] = minMax(levels.map(buyOf));
      const ladder = st.type === "Ladder";
      for (const l of levels) {
        const sellColor = isPoc(l) ? st.pocColor : ladder && l.buy >= l.sell ? null : colorIn(sMin, sMax, l.sell, st.sellBg);
        const buyColor = isPoc(l) ? st.pocColor : ladder && l.sell >= l.buy ? null : colorIn(bMin, bMax, l.buy, st.buyBg);
        push(l, cols.left, sellColor, l.sell, profile ? (sMax > 0 ? l.sell / sMax : 0) : null, profile ? "right" : "center", "right");
        push(l, cols.right, buyColor, l.buy, profile ? (bMax > 0 ? l.buy / bMax : 0) : null, profile ? "left" : "center", "left");
      }
      return out;
    }
    if (st.type === "Delta") {
      const ups = levels.filter((l) => l.buy >= l.sell).map((l) => l.buy - l.sell);
      const downs = levels.filter((l) => l.buy <= l.sell).map((l) => l.sell - l.buy);
      const [uMin, uMax] = minMax(ups);
      const [dMin, dMax] = minMax(downs);
      const absMax = Math.max(...levels.map((l) => Math.abs(l.buy - l.sell)), 0);
      for (const l of levels) {
        const d = l.buy - l.sell;
        const color = isPoc(l) ? st.pocColor : d > 0 ? colorIn(uMin, uMax, d, st.buyBg) : colorIn(dMin, dMax, -d, st.sellBg);
        push(l, cols.right, color, d, profile ? (absMax > 0 ? Math.abs(d) / absMax : 0) : null, profile ? "left" : "center", "left");
      }
      return out;
    }
    const [tMin, tMax] = minMax(levels.map((l) => l.buy + l.sell));
    if (st.type === "Total" || st.type === "Volume") {
      // Volume is the same total column across the bar (the width grows from the middle with Profile).
      const centered = st.type === "Volume";
      for (const l of levels) {
        const t = l.buy + l.sell;
        const color = isPoc(l) ? st.pocColor : colorIn(tMin, tMax, t, st.totalBg);
        push(l, cols.right, color, t, profile ? (tMax > 0 ? t / tMax : 0) : null, profile && !centered ? "left" : "center", centered ? "center" : "left");
      }
      return out;
    }
    // Ask x Bid: one cell per row across the bar, its left half the sell gradient and its right half the buy gradient.
    const [sMin, sMax] = minMax(levels.map(sellOf));
    const [bMin, bMax] = minMax(levels.map(buyOf));
    for (const l of levels) {
      const ry = rowY(l.price);
      if (!ry) continue;
      const t = l.buy + l.sell;
      const [x0, x1] = span(cols.right, profile ? (tMax > 0 ? t / tMax : 0) : null, "center");
      const poc = isPoc(l);
      const sellColor = poc ? st.pocColor : colorIn(sMin, sMax, l.sell, st.sellBg);
      const buyColor = poc ? st.pocColor : colorIn(bMin, bMax, l.buy, st.buyBg);
      out.push({
        x0, x1, y0: ry[0], y1: ry[1], color: sellColor, colorRight: buyColor,
        text: `${label(l.sell)} × ${label(l.buy)}`,
        textColor: textOn(sellColor), textColorRight: textOn(buyColor), align: "center",
      });
    }
    return out;
  }

  /** Fill the cells, then their numbers at the largest font every number fits (none when too small). */
  private drawCells(ctx: CanvasRenderingContext2D, cells: Cell[], spacing: number): void {
    for (const c of cells) {
      if (!c.color) continue;
      ctx.fillStyle = c.color;
      ctx.fillRect(c.x0, c.y0, Math.max(0, c.x1 - c.x0), Math.max(1, c.y1 - c.y0));
      if (c.colorRight) {
        const mid = Math.round((c.x0 + c.x1) / 2);
        ctx.fillStyle = c.colorRight;
        ctx.fillRect(mid, c.y0, Math.max(0, c.x1 - mid), Math.max(1, c.y1 - c.y0));
      }
    }
    if (!cells.length || spacing <= MIN_SPACING_BLOCKS) return;
    const font = this.fitFont(ctx, cells);
    if (!font) return;
    ctx.font = `${font}px ${this.tokens.fontFamily}`;
    ctx.textBaseline = "middle";
    for (const c of cells) {
      ctx.textAlign = c.align;
      const tx = c.align === "center" ? (c.x0 + c.x1) / 2 : c.align === "right" ? c.x1 - 5 : c.x0 + 5;
      const ty = (c.y0 + c.y1 + 1) / 2;
      if (c.colorRight && c.textColorRight && c.textColorRight !== c.textColor) {
        // Each half of the split cell takes the ink that reads on its own colour.
        const mid = Math.round((c.x0 + c.x1) / 2);
        for (const [from, to, ink] of [[c.x0, mid, c.textColor], [mid, c.x1, c.textColorRight]] as const) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(from, c.y0, Math.max(0, to - from), Math.max(1, c.y1 - c.y0));
          ctx.clip();
          ctx.fillStyle = ink;
          ctx.fillText(c.text, tx, ty);
          ctx.restore();
        }
      } else {
        ctx.fillStyle = c.textColor;
        ctx.fillText(c.text, tx, ty);
      }
    }
  }

  /** Largest font (5-42 px) at most 0.6 of the row height that fits every number in the widest cell. */
  private fitFont(ctx: CanvasRenderingContext2D, cells: Cell[]): number | null {
    let size = MAX_FONT;
    const width = Math.max(...cells.map((c) => c.x1 - c.x0));
    for (const c of cells) {
      const byHeight = Math.round((c.y1 - c.y0 + 1) * FONT_COEFF);
      if (byHeight < MIN_FONT) return null;
      size = Math.min(size, byHeight);
    }
    const longest = cells.reduce((m, c) => (c.text.length > m.length ? c.text : m), "");
    while (size >= MIN_FONT) {
      ctx.font = `${size}px ${this.tokens.fontFamily}`;
      if (ctx.measureText(longest).width < width - Math.max(CELL_MIN_MARGIN, 2 * CELL_MARGIN_COEFF * size)) return size;
      size--;
    }
    return null;
  }

  /** VAH/VAL: a dashed line across the footprint, a triangle at its left and, where the gap to the previous bar has
   *  room for it, its name. */
  private drawLevels(ctx: CanvasRenderingContext2D, lines: { x0: number; x1: number; y: number; text: string; room: number }[], color: string): void {
    if (!lines.length) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    for (const l of lines) {
      ctx.moveTo(l.x0, l.y + 0.5);
      ctx.lineTo(l.x1, l.y + 0.5);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `590 10px ${this.tokens.fontFamily}`;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const l of lines) {
      if (l.room < 6) continue;
      const tip = l.x0 - 3;
      const back = l.x0 - 6;
      ctx.beginPath();
      ctx.moveTo(tip, l.y + 0.5);
      ctx.lineTo(back, l.y - 3);
      ctx.lineTo(back, l.y + 4);
      ctx.closePath();
      ctx.fill();
      const name = translate(l.text);
      if (ctx.measureText(name).width + 7 <= l.room) ctx.fillText(name, l.x0 - 7, l.y + 0.5);
    }
    ctx.restore();
  }

  /** The info box under a footprint: Delta and Total (and, for one column, Total buy and Total sell); the totals
   *  of sells and buys on a row of their own under the cells for the two-sided and Ask x Bid types (`split`: the
   *  sell total under the column's left half and the buy total under its right half). */
  private drawInfo(
    ctx: CanvasRenderingContext2D,
    info: { fp: Footprint; cols: Columns; top: number; rowH: number },
    sided: boolean,
    split: boolean,
    profile: boolean,
    theme: ReturnType<typeof themeColors>,
    label: (v: number) => string,
  ): void {
    const { fp, cols } = info;
    const delta = fp.buy - fp.sell;
    const total = fp.buy + fp.sell;
    const lines: { title: string; value: string; color: string }[] = [
      { title: translate("Delta"), value: this.formatVolume(delta), color: delta > 0 ? theme.positive : delta < 0 ? theme.negative : theme.neutral },
      { title: translate("Total"), value: this.formatVolume(total), color: theme.neutral },
    ];
    if (!sided) {
      lines.push(
        { title: translate("Total buy"), value: this.formatVolume(fp.buy), color: theme.positive },
        { title: translate("Total sell"), value: this.formatVolume(fp.sell), color: theme.negative },
      );
    }
    let top = info.top;
    ctx.save();
    if (sided) {
      // The sell and buy totals, in cells of a row under the footprint.
      const fs = Math.max(MIN_FONT, Math.min(12, Math.round(info.rowH * FONT_COEFF)));
      const h = Math.round(fs * 1.2 + 4);
      const back = applyOpacity(parseColor(theme.back).hex, 30);
      ctx.font = `${fs}px ${this.tokens.fontFamily}`;
      ctx.textBaseline = "middle";
      const cell = (span: [number, number], text: string, color: string, align: CanvasTextAlign) => {
        ctx.fillStyle = back;
        ctx.fillRect(span[0], top, span[1] - span[0], h);
        ctx.fillStyle = color;
        ctx.textAlign = align;
        const tx = align === "center" ? (span[0] + span[1]) / 2 : align === "right" ? span[1] - 5 : span[0] + 5;
        ctx.fillText(text, tx, top + h / 2);
      };
      if (split) {
        const mid = (cols.summary[0] + cols.summary[1]) / 2;
        cell([cols.summary[0], mid], label(fp.sell), theme.negative, "center");
        cell([mid, cols.summary[1]], label(fp.buy), theme.positive, "center");
      } else {
        cell(cols.left, label(fp.sell), theme.negative, profile ? "right" : "center");
        cell(cols.right, label(fp.buy), theme.positive, profile ? "left" : "center");
      }
      top += h;
    }
    top += 5;
    const [x0, x1] = cols.summary;
    const width = x1 - x0;
    let size = Math.min(MAX_FONT, Math.round(info.rowH * FONT_COEFF));
    if (size < 8) size = 8;
    const fits = (s: number) => {
      ctx.font = `${s}px ${this.tokens.fontFamily}`;
      const t = Math.max(...lines.map((l) => ctx.measureText(l.title).width));
      ctx.font = `600 ${s}px ${this.tokens.fontFamily}`;
      const v = Math.max(...lines.map((l) => ctx.measureText(l.value).width));
      return { t, v, ok: t + v + 8 < width };
    };
    let m = fits(size);
    while (!m.ok && size > 8) m = fits(--size);
    if (!m.ok) {
      ctx.restore();
      return;
    }
    let lineH = SUMMARY_LINES[0][1];
    for (let k = SUMMARY_LINES.length - 1; k >= 0; k--) {
      if (size > SUMMARY_LINES[k][0]) {
        lineH = SUMMARY_LINES[k][1];
        break;
      }
    }
    const boxH = lineH * lines.length + 12;
    ctx.shadowColor = theme.shadow;
    ctx.shadowOffsetY = 4;
    ctx.shadowBlur = 16;
    ctx.fillStyle = theme.back;
    ctx.beginPath();
    ctx.roundRect(x0, top, width, boxH, 4);
    ctx.fill();
    ctx.shadowColor = "transparent";
    const left = x0 + (width - (m.t + m.v + 8)) / 2;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    lines.forEach((l, k) => {
      const ly = top + 6 + lineH * k + lineH / 2;
      ctx.font = `${size}px ${this.tokens.fontFamily}`;
      ctx.fillStyle = theme.label;
      ctx.fillText(l.title, left, ly);
      ctx.font = `600 ${size}px ${this.tokens.fontFamily}`;
      ctx.fillStyle = l.color;
      ctx.fillText(l.value, left + m.t + 8, ly);
    });
    ctx.restore();
  }

  /** Stacked imbalances and unfinished auctions: their row from the bar that made them to the bar that traded
   *  through it (or the right edge). */
  private drawZones(
    ctx: CanvasRenderingContext2D,
    spacing: number,
    xOf: (i: number) => number,
    from: number,
    to: number,
    paneWidth: number,
    rowY: (p: number) => [number, number] | null,
    mode: ColumnsMode,
    profile: boolean,
  ): void {
    const st = this.style;
    const draw = (zones: FootprintZone[], color: string, buySide: boolean) => {
      for (const z of zones) {
        if (z.start >= to || (z.end !== null && z.end < from)) continue;
        const ry = rowY(z.price);
        if (!ry) continue;
        const startCols = columnsOf(Math.round(xOf(z.start)), spacing, mode, profile, st.highlight);
        const right = z.end === null ? paneWidth : Math.min(paneWidth, columnsOf(Math.round(xOf(z.end)), spacing, mode, profile, st.highlight).left[0]);
        ctx.fillStyle = color;
        const left = Math.max(0, buySide ? startCols.right[0] : startCols.left[0]);
        if (right > left) ctx.fillRect(left, ry[0], right - left, Math.max(1, ry[1] - ry[0]));
      }
    };
    if (st.inputs.stacked) {
      draw(this.result.stacked.filter((z) => z.kind !== "sell"), applyOpacity(parseColor(st.highlightBuy).hex, STACKED_ALPHA), true);
      draw(this.result.stacked.filter((z) => z.kind !== "buy"), applyOpacity(parseColor(st.highlightSell).hex, STACKED_ALPHA), false);
    }
    if (st.inputs.unfinishedAuction) {
      draw(this.result.auctions.filter((z) => z.kind === "high"), applyOpacity(parseColor(st.auctionHigh).hex, AUCTION_HIGH_ALPHA), true);
      draw(this.result.auctions.filter((z) => z.kind === "low"), applyOpacity(parseColor(st.auctionLow).hex, AUCTION_LOW_ALPHA), false);
    }
  }
}
