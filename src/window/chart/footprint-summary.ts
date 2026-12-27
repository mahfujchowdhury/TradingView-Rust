/*
 * The footprint's summary table (#426, "Show summary info" → Table): a pane
 * under the chart with one column per bar and one row per figure ticked in the
 * settings, the figures' names in the price scale area. The pane takes the rows'
 * default height (and follows the row count when it changes); dragging it gives
 * every row between its minimum and maximum height. Each row shades every cell
 * against its own loudest bar on screen (neutral for volumes and prices, theme
 * green/red for the signed figures and the buy and sell rows), with no grid
 * lines, the text inking over the tint; text fitted to the rows and columns;
 * "Summary info" when the pane is collapsed. It is a pane owner of the
 * IndicatorController, like a compared symbol in its own pane.
 */
import type {
  CustomSeriesPricePlotValues,
  IChartApi,
  ICustomSeriesPaneRenderer,
  ICustomSeriesPaneView,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  PaneRendererCustomData,
  SeriesType,
  Time,
} from "../../chart-engine/ferro/lightweight-charts";
import { customSeriesDefaultOptions, type CustomSeriesOptions } from "../../chart-engine/ferro/lightweight-charts";
import type { ChartTokens } from "./chart-tokens";
import type { FootprintItem, FootprintStyle, FootprintTableRow } from "./footprint";
import type { IndicatorLegendPlot } from "./indicators/indicator-layer";
import type { PaneOwner } from "./indicators/indicator-controller";
import { applyOpacity, parseColor } from "lightweight-charts-drawing/core/color";
import { FOOTPRINT_TABLE_ROWS } from "../../data/chart-properties";
import { translate } from "../../i18n/translator";

type MediaScope = { context: CanvasRenderingContext2D; mediaSize: { width: number; height: number } };
type DrawTarget = Parameters<ICustomSeriesPaneRenderer["draw"]>[0];

/** Row heights (px): the pane opens at rows × DEFAULT; dragging it gives each row MIN to MAX. */
const DEFAULT_ROW_HEIGHT = 28;
const MIN_ROW_HEIGHT = 18;
const MAX_ROW_HEIGHT = 48;
const MIN_FONT = 8;
const MAX_FONT = 15;
const CELL_MARGIN = 4;
const CELL_MARGIN_COEFF = 0.1;
/** Cell width as a share of the bar spacing (the rest is the gap between cells). */
const CELL_WIDTH = 0.86;

/** Text size for rows `rowH` high. */
function fontFor(rowH: number): number {
  return Math.round(Math.max(9, Math.min(MAX_FONT, rowH * 0.5)));
}

/** Pane id of the table among the controller's studies and pane owners. */
export const FOOTPRINT_SUMMARY_ID = "_footprintSummary";

type Item = FootprintItem & { value: number };

/** Formats the table uses: volumes, and prices (percentages and deltas, as the reference). */
export type SummaryFormats = { volume: (v: number) => string; price: (v: number) => string };

function useMedia(target: DrawTarget, fn: (s: MediaScope) => void): void {
  (target as unknown as { useMediaCoordinateSpace: (h: (s: MediaScope) => void) => void }).useMediaCoordinateSpace(fn);
}

function rgb(color: string): [number, number, number] {
  const h = parseColor(color).hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0];
}

/** `color` blended over `bg` at `t` (0..1), as a hex string. */
function mix(bg: string, color: string, t: number): string {
  const a = rgb(bg), b = rgb(color), k = Math.max(0, Math.min(1, t));
  const c = (x: number, y: number) => Math.round(x + (y - x) * k).toString(16).padStart(2, "0");
  return `#${c(a[0], b[0])}${c(a[1], b[1])}${c(a[2], b[2])}`;
}

/** The text colour that reads on `hex` (relative luminance below 0.179: white, else near black). */
function ink(hex: string): string {
  const [r, g, b] = rgb(hex).map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.179 ? "#FFFFFF" : "#0B0B0B";
}

/** How a row's cell is tinted: neutral (volume and price figures), by sign, or by buy/sell side. */
type Tone = "neutral" | "signed" | "up" | "down";
type Cell = { text: string; value: number | null; tone: Tone };

/** The text and value of each ticked row of a bar. */
function cellsOf(item: Item, prevVolume: number | undefined, rows: FootprintTableRow[], f: SummaryFormats): Cell[] {
  const s = item.stats!;
  const signed = (v: number): Cell => ({ text: f.price(v), value: v, tone: "signed" });
  return rows.map((r): Cell => {
    switch (r) {
      case "volume": return { text: f.volume(s.volume), value: s.volume, tone: "neutral" };
      case "volumeChange": {
        if (!prevVolume) return { text: "—", value: null, tone: "neutral" };
        const v = ((s.volume - prevVolume) / prevVolume) * 100;
        return { text: f.price(v), value: v, tone: "signed" };
      }
      case "buy": return { text: f.volume(s.buy), value: s.buy, tone: "up" };
      case "buyPct": {
        const v = (s.buy / s.volume) * 100;
        return { text: f.price(v), value: v, tone: "up" };
      }
      case "sell": return { text: f.volume(s.sell), value: s.sell, tone: "down" };
      case "sellPct": {
        const v = (s.sell / s.volume) * 100;
        return { text: f.price(v), value: v, tone: "down" };
      }
      case "delta": return signed(s.delta);
      case "deltaPct": return signed((s.delta / s.volume) * 100);
      case "minDelta": return signed(s.minDelta);
      case "maxDelta": return signed(s.maxDelta);
      case "sessionCvd": return signed(s.sessionCvd);
      case "poc": return { text: f.price(s.poc), value: s.poc, tone: "neutral" };
      case "hlRange": return { text: f.price(s.hlRange), value: s.hlRange, tone: "neutral" };
    }
  });
}

class TableView implements ICustomSeriesPaneView<Time, Item, CustomSeriesOptions> {
  data: PaneRendererCustomData<Time, Item> | null = null;
  constructor(private owner: FootprintSummaryPane) {}
  priceValueBuilder(): CustomSeriesPricePlotValues {
    return [0];
  }
  isWhitespace(d: Item | { time: Time }): d is { time: Time } {
    return !("value" in d);
  }
  update(data: PaneRendererCustomData<Time, Item>): void {
    this.data = data;
  }
  defaultOptions(): CustomSeriesOptions {
    return customSeriesDefaultOptions;
  }
  renderer(): ICustomSeriesPaneRenderer {
    return {
      draw: (target: DrawTarget) => {
        const data = this.data;
        if (data) useMedia(target, (s) => this.owner.drawTable(s, data));
      },
      update: (data: PaneRendererCustomData<Time, Item>) => {
        this.data = data;
      },
    } as ICustomSeriesPaneRenderer & { update: (d: PaneRendererCustomData<Time, Item>) => void };
  }
}

/** Row names in the price scale area. */
class TitlesPrimitive implements ISeriesPrimitive<Time> {
  constructor(private owner: FootprintSummaryPane) {}
  priceAxisPaneViews(): readonly IPrimitivePaneView[] {
    const owner = this.owner;
    const renderer: IPrimitivePaneRenderer = {
      draw: (target) => useMedia(target as unknown as DrawTarget, (s) => owner.drawTitles(s)),
    };
    return [{ renderer: () => renderer, zOrder: () => "normal" }];
  }
}

export class FootprintSummaryPane implements PaneOwner {
  private series: ISeriesApi<"Custom", Time, Item> | null = null;
  private view = new TableView(this);
  private titles = new TitlesPrimitive(this);
  private style: FootprintStyle;
  private paneIndex = -1;
  /** Row count the pane was last sized for (the user's own drag is kept while it stays). */
  private sizedRows = -1;
  private heightFrame: number | null = null;

  constructor(
    private chart: IChartApi,
    private tokens: () => ChartTokens,
    private formats: () => SummaryFormats,
    /** Scale of the main series ("right" or "left"): the names go on its side. */
    private scaleId: () => string,
  ) {
    this.style = tokens().styles.volFootprint;
  }

  setPaneIndex(i: number): void {
    this.paneIndex = i;
    if (this.series) return;
    this.series = this.chart.addCustomSeries(this.view, {
      priceScaleId: this.scaleId(),
      lastValueVisible: false,
      priceLineVisible: false,
      priceFormat: { type: "custom", formatter: () => "" },
    }, i) as ISeriesApi<"Custom", Time, Item>;
    this.series.attachPrimitive(this.titles);
    this.syncWidth();
    this.syncHeight();
  }

  clear(): void {
    if (this.heightFrame !== null) cancelAnimationFrame(this.heightFrame);
    this.heightFrame = null;
    if (!this.series) return;
    try {
      this.series.detachPrimitive(this.titles);
      this.chart.removeSeries(this.series);
    } catch {
      /* chart disposed */
    }
    this.series = null;
  }

  firstSeries(): ISeriesApi<SeriesType> | null {
    return this.series as ISeriesApi<SeriesType> | null;
  }

  legendPlots(): IndicatorLegendPlot[] {
    return [];
  }

  /** The footprints to show (the main series' items). */
  setItems(items: FootprintItem[], style: FootprintStyle): void {
    this.style = style;
    this.series?.setData(items.map((it) => ({ ...it, value: 0 })));
    this.syncWidth();
    this.syncHeight();
  }

  /** Size the pane to the ticked rows (their default height) when the row count changes; the user can drag it
   *  from MIN_ROW_HEIGHT to MAX_ROW_HEIGHT per row. */
  private syncHeight(): void {
    const n = this.style.tableRows.length;
    if (!n || n === this.sizedRows) return;
    this.sizedRows = n;
    const px = n * DEFAULT_ROW_HEIGHT;
    if (!this.series || this.paneIndex < 0) return;
    if (this.heightFrame !== null) cancelAnimationFrame(this.heightFrame);
    // Panes have a layout height only after the frame that adds them: try on the next frame, a few times.
    let tries = 6;
    const attempt = () => {
      this.heightFrame = null;
      try {
        const panes = this.chart.panes();
        const pane = panes[this.paneIndex];
        if (!pane) return;
        const total = panes.reduce((sum, p) => sum + p.getHeight(), 0);
        if (total <= 1) {
          if (tries-- > 0) this.heightFrame = requestAnimationFrame(attempt);
          return;
        }
        // Leave the chart room: the table takes at most 70% of the panes' height.
        const h = Math.min(px, total * 0.7);
        const others = panes.reduce((sum, p, i) => sum + (i === this.paneIndex ? 0 : p.getStretchFactor()), 0);
        if (others <= 0 || total - h <= 1) return;
        // Heights are proportional to the panes' stretch factors.
        pane.setStretchFactor((others * h) / (total - h));
      } catch {
        /* chart disposed or busy */
      }
    };
    this.heightFrame = requestAnimationFrame(attempt);
  }

  /** Names shown, in order. */
  private rowNames(): string[] {
    return this.style.tableRows.map((r) => translate(FOOTPRINT_TABLE_ROWS.find((t) => t.id === r)?.label ?? r));
  }

  /** The scale is wide enough for the names (the reference's optimal width). */
  private syncWidth(): void {
    if (!this.series || this.paneIndex < 0) return;
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return;
    ctx.font = `${MAX_FONT}px ${this.tokens().fontFamily}`;
    const w = Math.max(0, ...this.rowNames().map((n) => ctx.measureText(n).width)) + 2 * CELL_MARGIN;
    try {
      this.chart.priceScale(this.scaleId(), this.paneIndex).applyOptions({ minimumWidth: Math.ceil(w) });
    } catch {
      /* pane not laid out yet */
    }
  }

  drawTitles({ context: ctx, mediaSize }: MediaScope): void {
    const names = this.rowNames();
    if (!names.length || mediaSize.height < MIN_ROW_HEIGHT) return;
    const t = this.tokens();
    const rowH = Math.max(MIN_ROW_HEIGHT, Math.min(MAX_ROW_HEIGHT, mediaSize.height / names.length));
    ctx.save();
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = t.text;
    ctx.font = `${fontFor(rowH)}px ${t.fontFamily}`;
    ctx.textBaseline = "middle";
    const right = this.scaleId() === "right";
    ctx.textAlign = right ? "left" : "right";
    names.forEach((n, k) => ctx.fillText(n, right ? CELL_MARGIN : mediaSize.width - CELL_MARGIN, k * rowH + rowH / 2));
    ctx.restore();
  }

  drawTable({ context: ctx, mediaSize }: MediaScope, data: PaneRendererCustomData<Time, Item>): void {
    const t = this.tokens();
    ctx.save();
    if (mediaSize.height < MIN_ROW_HEIGHT) {
      // A collapsed pane: its name only.
      ctx.fillStyle = t.text;
      ctx.font = `13px ${t.fontFamily}`;
      ctx.textBaseline = "middle";
      ctx.fillText(translate("Summary info"), 9, mediaSize.height / 2);
      ctx.restore();
      return;
    }
    const r = data.visibleRange;
    const rows = this.style.tableRows;
    if (!r || r.to <= r.from || !rows.length) {
      ctx.restore();
      return;
    }
    // Each row takes its share of the pane between its minimum and maximum height.
    const rowH = Math.max(MIN_ROW_HEIGHT, Math.min(MAX_ROW_HEIGHT, mediaSize.height / rows.length));
    const a = data.bars[r.from];
    const xOf = (i: number) => a.x + (data.bars[i].time - a.time) * data.barSpacing;
    // Delta and Total sit right of the bar's candle; the other types centre on the bar.
    const centered = this.style.type !== "Delta" && this.style.type !== "Total";
    const f = this.formats();
    const from = Math.max(0, r.from - 5);
    const to = Math.min(data.bars.length, r.to + 5);
    const w = Math.max(2, data.barSpacing * CELL_WIDTH);
    const columns: { x: number; cells: Cell[] }[] = [];
    for (let i = from; i < to; i++) {
      const item = data.bars[i].originalData;
      if (!item.stats) continue;
      const prev = i > 0 ? data.bars[i - 1].originalData.stats?.volume : undefined;
      columns.push({ x: xOf(i) + (centered ? 0 : data.barSpacing / 2), cells: cellsOf(item, prev, rows, f) });
    }
    const size = this.fitFont(ctx, columns, w, fontFor(rowH), t.fontFamily);
    ctx.font = `${size}px ${t.fontFamily}`;
    ctx.textBaseline = "middle";
    rows.forEach((_, k) => {
      const loudest = columns.reduce((m, c) => Math.max(m, Math.abs(c.cells[k].value ?? 0)), 0);
      const y0 = k * rowH;
      for (const col of columns) {
        const c = col.cells[k];
        const v = c.value ?? 0;
        const strength = loudest > 0 && c.value !== null ? Math.sqrt(Math.min(1, Math.abs(v) / loudest)) : 0;
        const color = c.tone === "neutral" ? t.text : c.tone === "up" ? t.up : c.tone === "down" ? t.down : v >= 0 ? t.up : t.down;
        const alpha = (c.tone === "neutral" ? 12 + 60 * strength : 25 + 160 * strength) / 255;
        const x0 = Math.round(col.x - w / 2);
        ctx.fillStyle = applyOpacity(parseColor(color).hex, alpha * 100);
        ctx.fillRect(x0, y0 + 1, w, rowH - 2);
        // The cell is a tint over the chart background: ink that reads on the blend.
        ctx.fillStyle = ink(mix(t.bg, color, alpha));
        if (ctx.measureText(c.text).width > w - 2 * CELL_MARGIN) {
          // Too wide: cut at the cell.
          ctx.save();
          ctx.beginPath();
          ctx.rect(x0 + CELL_MARGIN, y0, w - 2 * CELL_MARGIN, rowH);
          ctx.clip();
          ctx.textAlign = "left";
          ctx.fillText(c.text, x0 + CELL_MARGIN, y0 + rowH / 2);
          ctx.restore();
        } else {
          ctx.textAlign = "center";
          ctx.fillText(c.text, col.x, y0 + rowH / 2);
        }
      }
    });
    ctx.restore();
  }

  /** Largest font (MIN_FONT up to `max`) every text fits its cell at, else MIN_FONT (texts are cut). */
  private fitFont(ctx: CanvasRenderingContext2D, columns: { cells: Cell[] }[], width: number, max: number, family: string): number {
    for (let size = max; size > MIN_FONT; size--) {
      ctx.font = `${size}px ${family}`;
      const margin = Math.max(CELL_MARGIN, 2 * CELL_MARGIN_COEFF * size);
      // The last column may be cut by the pane edge: not counted (reference).
      const fits = columns.slice(0, -1).every((c) => c.cells.every((cell) => ctx.measureText(cell.text).width < width - margin));
      if (fits) return size;
    }
    return MIN_FONT;
  }
}
