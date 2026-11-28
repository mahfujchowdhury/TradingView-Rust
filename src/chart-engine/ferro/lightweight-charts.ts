/*
 * The chart API the app draws on, over FerroChart.
 *
 * FerroChart's own compatibility layer covers series, price lines, markers and
 * the time scale. This file adds what the app uses beyond it: primitives (the
 * 200-odd pane views that draw on the chart canvas), `chartElement`,
 * `paneSize`, `panes`, `subscribeClick`, series `priceToCoordinate` /
 * `getPane` / `dataByIndex`, and the constants the app imports.
 *
 * The overlay canvas is drawn from a FerroChart layer plugin: `build(ctx)` is
 * the only place FerroChart gives a price→y and a time→x for the current frame.
 * The plugin returns no commands; the app's own canvas code draws instead, so
 * primitives keep their full 2D-context power (the one thing FerroChart's
 * command list cannot express).
 */
import * as base from "@ferrochart/core/lightweight-charts";
import type { PluginCtx } from "@ferrochart/core";
// The app's pane views take the old library's rendering target (a fancy-canvas
// class) and pass it to their own draw helpers typed with it. The adapter hands
// them an object with the same two scope methods.
import type { CanvasRenderingTarget2D } from "fancy-canvas";

export * from "@ferrochart/core/lightweight-charts";
export { loadFerroChart } from "./loader";

// ---------------------------------------------------------------- constants

/** Tick kinds, numbered as the chart library numbered them. */
export enum TickMarkType {
  Year = 0,
  Month = 1,
  DayOfMonth = 2,
  Time = 3,
  TimeWithSeconds = 4,
}

/** Line dash styles (an enum: the app uses `LineStyle` as a type too). */
export enum LineStyle {
  Solid = 0,
  Dotted = 1,
  Dashed = 2,
  LargeDashed = 3,
  SparseDotted = 4,
}

/** Background kinds (an enum: the app takes members with `as const`). */
export enum CrosshairMode {
  Normal = 0,
  Magnet = 1,
  Hidden = 2,
  MagnetOHLC = 3,
}

export enum ColorType {
  Solid = "solid",
  VerticalGradient = "gradient",
}

/** Price scale modes (an enum: the app uses it as a type too). */
export enum PriceScaleMode {
  Normal = 0,
  Logarithmic = 1,
  Percentage = 2,
  IndexedTo100 = 3,
}

/** Where `dataByIndex` lands when the index is between two bars. */
export const MismatchDirection = { None: 0, NearestLeft: -1, NearestRight: 1 } as const;

export const TrackingModeExitMode = { OnTouchEnd: 0, OnNextTap: 1 } as const;

/** Options every custom series view starts from. */
export const customSeriesDefaultOptions = { priceLineVisible: false, lastValueVisible: false } as const;

export type TimeScalePoint = { timeWeight: number; originalTime: unknown };

/** The chart library's horizontal scale, which the app's zoned scale extends. */
export function defaultHorzScaleBehavior() {
  return class {
    fillWeightsForPoints(_points: readonly TimeScalePoint[], _startIndex: number): void {}
    timeToIndex(): number {
      return 0;
    }
  };
}

// ---------------------------------------------------------------- types

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

export interface AutoscaleInfo {
  priceRange?: { minValue: number; maxValue: number };
  margins?: { above: number; below: number };
}

export type PrimitivePaneViewZOrder = "bottom" | "normal" | "top";

export interface BitmapScope {
  context: CanvasRenderingContext2D;
  horizontalPixelRatio: number;
  verticalPixelRatio: number;
  bitmapSize: { width: number; height: number };
  mediaSize: { width: number; height: number };
}

export interface MediaScope {
  context: CanvasRenderingContext2D;
  mediaSize: { width: number; height: number };
}

/** What a pane view or a custom series renderer draws into. */
export interface DrawTarget {
  useBitmapCoordinateSpace(f: (scope: BitmapScope) => void): void;
  useMediaCoordinateSpace(f: (scope: MediaScope) => void): void;
}

export interface IPrimitivePaneRenderer {
  draw(target: CanvasRenderingTarget2D): void;
  drawBackground?(target: CanvasRenderingTarget2D): void;
}

export interface IPrimitivePaneView {
  zOrder?(): PrimitivePaneViewZOrder;
  /** Set by the app's pane views (crosshair-lock) for hit tests. */
  coordinate?: () => number;
  /** Set by the app on axis views (a label next to the price scale). */
  text?: string | (() => string);
  textColor?: string | (() => string);
  backColor?: string | (() => string);
  visible?: boolean | (() => boolean);
  renderer(): IPrimitivePaneRenderer | null;
}

export interface SeriesAttachedParameter<_Time = unknown, _SeriesType = unknown> {
  chart: IChartApi;
  series: ISeriesApi;
  requestUpdate: () => void;
}

export interface ISeriesPrimitive<_Time = unknown> {
  attached?(param: SeriesAttachedParameter<any>): void;
  detached?(): void;
  paneViews?(): readonly IPrimitivePaneView[];
  priceAxisPaneViews?(): readonly ISeriesPrimitiveAxisView[];
  timeAxisPaneViews?(): readonly IPrimitivePaneView[];
  autoscaleInfo?(startTimePoint: unknown, endTimePoint: unknown): AutoscaleInfo | null;
  updateAllViews?(): void;
  hitTest?(x: number, y: number): PrimitiveHoveredItem | null;
}

export interface PrimitiveHoveredItem {
  externalId?: string;
  hitTestPriority?: number;
  zOrder?: PrimitivePaneViewZOrder;
  cursorStyle?: string;
  hitTestResult?: unknown;
}

export type IPanePrimitive<_Time = unknown> = ISeriesPrimitive<any>;

/** A label the chart library draws on the price axis (no renderer: it is text). */
export interface ISeriesPrimitiveAxisView {
  coordinate?: () => number;
  text?: string | (() => string);
  textColor?: string | (() => string);
  backColor?: string | (() => string);
  visible?: boolean | (() => boolean);
  tickVisible?: boolean | (() => boolean);
}

/** Price line options, with the axis-label colours the app sets. */
export interface IPriceLine {
  applyOptions(options: Partial<PriceLineOptions>): void;
  options(): Partial<PriceLineOptions>;
}

export interface PriceLineOptions {
  price: number;
  color?: string;
  lineWidth?: number;
  lineStyle?: number;
  axisLabelVisible?: boolean;
  axisLabelColor?: string;
  axisLabelTextColor?: string;
  title?: string;
  [option: string]: any;
}
export type IPanePrimitivePaneView = IPrimitivePaneView;
export type PaneAttachedParameter<_Time = unknown> = { chart: IChartApi; requestUpdate: () => void };


export interface PriceToCoordinateConverter {
  (price: number): number | null;
}

export interface CustomData<Time = base.Time> {
  time: Time;
}
export type CustomSeriesPricePlotValues = number[];
export type CandlestickData = base.OhlcData;
export type CustomSeriesOptions = { [option: string]: unknown };

/** A price format the app can give its own formatter (`custom`). */
export interface PriceFormat {
  type?: string;
  precision?: number;
  minMove?: number;
  formatter?: (price: number) => string;
}

/** The library's markers type, which the app still gives a time argument. */
export type SeriesMarker<_Time = base.Time> = base.SeriesMarker;

/** Series options, with the app's own price formatter allowed. */
export type SeriesOptions = Omit<base.SeriesOptions, "priceFormat"> & { priceFormat?: PriceFormat };

export interface PaneRendererCustomData<Time, T> {
  bars: readonly { x: number; time: number; originalData: T }[];
  barSpacing: number;
  visibleRange: base.LogicalRange | null;
  options: CustomSeriesOptions;
  time: Time;
}

export interface ICustomSeriesPaneRenderer {
  draw(target: DrawTarget, priceConverter: PriceToCoordinateConverter): void;
}

export interface ICustomSeriesPaneView<Time = base.Time, T = CustomData, TOptions = CustomSeriesOptions> {
  renderer(): ICustomSeriesPaneRenderer;
  update(data: PaneRendererCustomData<Time, T>, options: TOptions): void;
  priceValueBuilder(plotRow: T): number[];
  isWhitespace(data: T | { time: Time }): data is { time: Time };
  defaultOptions(): TOptions;
}

export interface ITextWatermarkPluginApi<_Time = unknown> {
  applyOptions(options: { lines?: readonly unknown[]; visible?: boolean }): void;
  detach(): void;
}

/** The crosshair event the app's hover code reads. */
export interface MouseEventParams<Time = base.Time> {
  time?: Time;
  logical?: base.Logical;
  point?: { x: number; y: number };
  paneIndex?: number;
  seriesData: Map<ISeriesApi, any>;
  hoveredObjectId?: string;
  hoveredInfo?: any;
  hoveredSeries?: ISeriesApi;
}

/** A price scale of a pane: FerroChart's options plus the calls the main chart
 *  makes (its visible price range, auto-scale). */
export type IPriceScaleApi = {
  applyOptions(options: Record<string, any>): void;
  options(): Record<string, any>;
  getVisibleRange(): { from: number; to: number } | null;
  setVisibleRange(range: { from: number; to: number }): void;
  setAutoScale(on: boolean): void;
} & Record<string, any>;

/** The time scale, with the options the app reads back. */
export type ITimeScaleApi = Omit<base.ITimeScaleApi, "options"> & {
  options(): {
    barSpacing: number;
    rightOffset: number;
    visible: boolean;
    fixLeftEdge: boolean;
    fixRightEdge: boolean;
    minBarSpacing: number;
  };
  height(): number;
  timeToIndex(time: base.Time, findNearest?: boolean): number | null;
  subscribeSizeChange(handler: (size: { width: number; height: number }) => void): void;
  unsubscribeSizeChange(handler: (size: { width: number; height: number }) => void): void;
};

// ---------------------------------------------------------------- series

type SeriesExtras = {
  attachPrimitive(primitive: ISeriesPrimitive<any>): void;
  detachPrimitive(primitive: ISeriesPrimitive<any>): void;
  applyOptions(options: SeriesOptions): void;
  getPane(): { getHeight(): number } & Record<string, any>;
  priceFormatter(): { format(price: number): string };
  data(): readonly unknown[];
  options(): SeriesOptions & Record<string, any> & { priceFormat: { type: "price" | "volume" | "percent" | "custom"; precision?: number; minMove?: number } };
  subscribeDataChanged(listener: () => void): void;
  unsubscribeDataChanged(listener: () => void): void;
  priceToCoordinate(price: number): number | null;
  coordinateToPrice(y: number): number | null;
};

/** A series of the adapter: the compatibility layer's, plus what the app draws with. */
export type ISeriesApi<_T extends string = base.SeriesType, _Horz = base.Time, _Data = unknown> = Omit<
  base.ISeriesApi<base.SeriesType>,
  "priceScale" | "dataByIndex" | "setData" | "update" | "applyOptions" | "createPriceLine" | "removePriceLine" | "options"
> &
  SeriesExtras & {
    // Loose while the main chart still runs on the old library: it calls price
    // scale methods the compatibility layer does not have yet (see the plan).
    priceScale(): IPriceScaleApi;
    setSeriesOrder(order: number): void;
    dataByIndex(logical: number, mismatch?: number): ({ time: base.Time } & Record<string, unknown>) | null;
    // The app's own data shapes (custom series, aggregates), so the union of the
    // library's six series types does not narrow them.
    setData(data: readonly any[]): void;
    update(bar: any): void;
    createPriceLine(options: Record<string, unknown>): any;
    removePriceLine(line: any): void;
  };

/** The markers plugin keeps the app's one type argument (the library dropped it). */
export type ISeriesMarkersPluginApi<_Time = unknown> = base.ISeriesMarkersPluginApi;

type PaneHandle = {
  paneIndex(): number;
  getHeight(): number;
  getStretchFactor(): number;
  setStretchFactor(n: number): void;
  setHeight(px: number): void;
  preserveEmptyPane(): boolean;
  setPreserveEmptyPane(preserve: boolean): void;
  getSeries(): ISeriesApi[];
  getHTMLElement(): HTMLElement;
  priceScale(): IPriceScaleApi;
  attachPrimitive(primitive: any): void;
  detachPrimitive(primitive: any): void;
};

type ChartExtras = {
  chartElement(): HTMLElement;
  paneSize(paneIndex?: number): { width: number; height: number };
  panes(): PaneHandle[];
  addPane(preserveEmptyPane?: boolean): number;
  removePane(paneIndex: number): void;
  swapPanes(first: number, second: number): void;
  removeSeries(series: ISeriesApi): void;
  takeScreenshot(includeCrosshair?: boolean): HTMLCanvasElement;
  addSeries<T extends base.SeriesType>(
    definition: base.SeriesDefinition<T>,
    options?: SeriesOptions,
    paneIndex?: number,
  ): ISeriesApi<T>;
  addCustomSeries(
    view: ICustomSeriesPaneView<any, any, any>,
    options?: CustomSeriesOptions,
    paneIndex?: number,
  ): ISeriesApi<"Custom">;
  /** Pins the crosshair at a price and time; FerroChart has no such call yet. */
  setCrosshairPosition(price: number, time: base.Time, series?: ISeriesApi): void;
  clearCrosshairPosition(): void;
  priceScale(priceScaleId?: string, paneIndex?: number): IPriceScaleApi;
  subscribeClick(handler: (param: MouseEventParams<base.Time>) => void): void;
  unsubscribeClick(handler: (param: MouseEventParams<base.Time>) => void): void;
  subscribeDblClick(handler: (param: MouseEventParams<base.Time>) => void): void;
  unsubscribeDblClick(handler: (param: MouseEventParams<base.Time>) => void): void;
  timeScale(): ITimeScaleApi;
  resize(width: number, height: number, forceRepaint?: boolean): void;
  options(): Record<string, any> & { layout: { fontSize: number; fontFamily: string; textColor?: string; background?: { color?: string } } };
  subscribeCrosshairMove(handler: (param: MouseEventParams<base.Time>) => void): void;
  unsubscribeCrosshairMove(handler: (param: MouseEventParams<base.Time>) => void): void;
};

export type IChartApi = Omit<
  base.IChartApi,
  | "addSeries"
  | "priceScale"
  | "subscribeClick"
  | "unsubscribeClick"
  | "timeScale"
  | "resize"
  | "options"
  | "subscribeCrosshairMove"
  | "unsubscribeCrosshairMove"
  | "removeSeries"
> &
  ChartExtras;

// ---------------------------------------------------------------- the overlay

type CustomRow = { time: number; data: unknown };

/** A custom series: its view, the rows it was given, and its first chart index. */
type CustomEntry = {
  view: ICustomSeriesPaneView<base.Time, unknown>;
  options: CustomSeriesOptions;
  rows: CustomRow[];
  off: number;
};

/**
 * One overlay canvas per chart, drawn inside FerroChart's layer plugin: every
 * primitive's `updateAllViews`, then its pane views, every frame.
 */
class ChartHost {
  private readonly canvas = document.createElement("canvas");
  private readonly ctx: CanvasRenderingContext2D;
  /** FerroChart's own canvas, which the adapter narrows to leave a price gutter. */
  private readonly chartCanvas: HTMLCanvasElement | null;
  private gutter = 0;
  private layerId: number | null = null;
  private frame: PluginCtx | null = null;
  private building = false;
  private pending = false;
  private spacing = 6;

  private primitives: ISeriesPrimitive<any>[] = [];
  private customs: CustomEntry[] = [];
  private width = 0;
  private height = 0;

  constructor(
    private readonly el: HTMLElement,
    readonly chart: IChartApi,
  ) {
    if (getComputedStyle(el).position === "static") el.style.position = "relative";
    this.chartCanvas = el.querySelector("canvas");
    Object.assign(this.canvas.style, {
      position: "absolute",
      inset: "0",
      pointerEvents: "none",
      display: "block",
      width: "100%",
      height: "100%",
    });
    el.append(this.canvas);
    this.ctx = this.canvas.getContext("2d")!;
    void chart.whenReady().then(() => this.register());
  }

  /** The plot of the last frame, else the canvas. */
  paneSize(): { width: number; height: number } {
    const r = this.frame?.rect;
    return r ? { width: r.width, height: r.height } : { width: this.el.clientWidth, height: this.el.clientHeight };
  }

  /**
   * A price gutter the app draws itself (`PrettyPriceScale` labels): FerroChart's
   * own axis is hidden and its canvas narrowed, so the plot stops where the
   * labels begin — the space the chart library reserved for its price scale.
   */
  setGutter(px: number): void {
    this.gutter = px;
    if (this.chartCanvas) this.chartCanvas.style.width = px ? `calc(100% - ${px}px)` : "100%";
    this.invalidate();
  }

  /** Width of the price scale: the app's gutter, or FerroChart's axis. */
  priceScaleWidth(): number {
    return this.gutter || Math.max(0, this.el.clientWidth - this.paneSize().width);
  }

  priceToY(price: number): number | null {
    // The frame's closures are only valid while it is built.
    return this.building && this.frame ? this.frame.priceToY(price) : null;
  }

  priceAtY(y: number): number | null {
    return this.building && this.frame ? this.frame.yToPrice(y) : null;
  }

  add(primitive: ISeriesPrimitive<any>): void {
    this.primitives.push(primitive);
    this.invalidate();
  }

  remove(primitive: ISeriesPrimitive<any>): void {
    this.primitives = this.primitives.filter((p) => p !== primitive);
    this.invalidate();
  }

  addCustom(entry: CustomEntry): void {
    this.customs.push(entry);
    this.invalidate();
  }

  removeCustom(entry: CustomEntry): void {
    this.customs = this.customs.filter((c) => c !== entry);
    this.invalidate();
  }

  invalidate(): void {
    // FerroChart refuses re-entrant calls: a primitive that asks for a redraw
    // while the frame is being built waits for the next one.
    if (this.building) {
      this.pending = true;
      return;
    }
    if (this.layerId === null) {
      this.register();
      return;
    }
    this.refreshGeometry();
    this.chart.ferrochart?.invalidateLayer(this.layerId);
  }

  /**
   * The chart's logical view, read outside a frame (the chart API is busy
   * inside one). Kept for the primitives that read the view back.
   */
  private refreshGeometry(): void {
    const fc = this.chart.ferrochart;
    if (!fc || this.building) return;
    try {
      for (const entry of this.customs) {
        const first = entry.rows[0];
        entry.off = first ? fc.indexOfTime(first.time * 1000) ?? 0 : 0;
      }
    } catch {
      // Busy: keep the previous frame's geometry.
    }
  }

  /** x of a time (UTC ms) in the pane being built; `null` outside a frame. */
  timeToX(ms: number): number | null {
    return this.building && this.frame ? this.frame.timeToX(ms) : null;
  }

  /** The bar spacing of the last frame, for the primitives that read it. */
  barSpacing(): number {
    return this.spacing;
  }

  /** True while a frame is built: the chart API refuses calls then. */
  isBuilding(): boolean {
    return this.building;
  }

  destroy(): void {
    this.canvas.remove();
  }

  /** The chart's pixels (FerroChart's canvas and the overlay) as one image. */
  screenshot(): HTMLCanvasElement {
    const dpr = window.devicePixelRatio || 1;
    const out = document.createElement("canvas");
    out.width = Math.round(this.el.clientWidth * dpr);
    out.height = Math.round(this.el.clientHeight * dpr);
    const ctx = out.getContext("2d");
    if (ctx) {
      for (const canvas of Array.from(this.el.querySelectorAll("canvas"))) {
        ctx.drawImage(canvas, 0, 0, Math.round(canvas.clientWidth * dpr), Math.round(canvas.clientHeight * dpr));
      }
    }
    return out;
  }

  private register(attempt = 0): void {
    const fc = this.chart.ferrochart;
    if (!fc || this.layerId !== null) return;
    // The chart may be ready before its first series (the compat layer adds them
    // queued): a chart-wide layer has no time→x, so wait for the pane.
    const pane = fc.panes()[0];
    if (pane === undefined) {
      if (attempt < 120) requestAnimationFrame(() => this.register(attempt + 1));
      return;
    }
    this.layerId = fc.addLayer({
      position: "overlay",
      pane,
      build: (ctx) => {
        this.drawFrame(ctx);
        return [];
      },
    });
    this.invalidate();
  }

  private drawFrame(ctx: PluginCtx): void {
    this.frame = ctx;
    this.building = true;
    try {
      this.paint(ctx);
    } finally {
      this.building = false;
      if (this.pending) {
        this.pending = false;
        requestAnimationFrame(() => this.invalidate());
      }
    }
  }

  private paint(ctx: PluginCtx): void {
    const dpr = ctx.dpr;
    // The canvas covers the whole chart element (axis pane views draw over the
    // price scale); `ctx.rect` is only the plot, for the pane geometry.
    const width = this.el.clientWidth;
    const height = this.el.clientHeight;
    if (width !== this.width || height !== this.height) {
      this.width = width;
      this.height = height;
      this.canvas.width = Math.round(width * dpr);
      this.canvas.height = Math.round(height * dpr);
    }
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    const target: DrawTarget = {
      useBitmapCoordinateSpace: (f) => {
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        f({
          context: this.ctx,
          horizontalPixelRatio: dpr,
          verticalPixelRatio: dpr,
          bitmapSize: { width: this.canvas.width, height: this.canvas.height },
          mediaSize: { width, height },
        });
      },
      useMediaCoordinateSpace: (f) => {
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        f({ context: this.ctx, mediaSize: { width, height } });
      },
    };

    for (const primitive of [...this.primitives]) {
      primitive.updateAllViews?.();
      for (const view of primitive.paneViews?.() ?? []) view.renderer()?.draw(target as unknown as CanvasRenderingTarget2D);
      // Price-axis views are labels, not renderers: draw them in the price gutter.
      for (const view of primitive.priceAxisPaneViews?.() ?? []) {
        const text = typeof view.text === "function" ? view.text() : view.text;
        const shown = typeof view.visible === "function" ? view.visible() : view.visible;
        const y = view.coordinate?.();
        if (!text || shown === false || y === null || y === undefined) continue;
        const color = (typeof view.textColor === "function" ? view.textColor() : view.textColor) ?? "#b8b8b8";
        const back = typeof view.backColor === "function" ? view.backColor() : view.backColor;
        target.useMediaCoordinateSpace(({ context }) => {
          context.font = "12px -apple-system, \"Trebuchet MS\", sans-serif";
          context.textAlign = "right";
          const w = context.measureText(text).width;
          if (back && back !== "transparent") {
            context.fillStyle = back;
            context.fillRect(this.width - w - 8, y - 8, w + 8, 16);
          }
          context.fillStyle = color;
          context.fillText(text, this.width - 6, y + 4);
        });
      }
    }

    // Custom series: the view gets the bars placed at this frame's x, then draws
    // itself with the app's canvas code (bar widths, profiles, footprints).
    for (const entry of [...this.customs]) {
      const rows = entry.rows;
      if (!rows.length) continue;
      // Only the frame context may be used here (the chart API is busy): the
      // bar x and spacing come from it, the visible slice from them. `time` is
      // the logical index (0-based), as the old library gave custom views.
      const first = ctx.timeToX(rows[0].time * 1000);
      if (first === null) continue;
      const xs = rows.map((row, i) => ctx.timeToX(row.time * 1000) ?? first + i * this.spacing);
      for (let i = 1; i < xs.length; i++) {
        const delta = Math.abs(xs[i] - xs[0]) / i;
        if (delta > 0.01) {
          this.spacing = delta;
          break;
        }
      }
      const left = ctx.rect.x;
      const right = left + ctx.rect.width;
      let from = 0;
      while (from < xs.length && xs[from] < left) from++;
      let to = from;
      while (to < xs.length && xs[to] <= right) to++;
      from = Math.max(0, from - 1);
      to = Math.min(xs.length, to + 1);
      if (to <= from) continue;
      const bars = rows.map((row, i) => ({ x: xs[i], time: i, originalData: row.data }));
      entry.view.update(
        {
          bars,
          barSpacing: this.spacing,
          visibleRange: { from, to },
          options: entry.options,
          time: rows[0].time as base.Time,
        },
        entry.options,
      );
      entry.view.renderer().draw(target, (price) => ctx.priceToY(price));
    }
  }
}

/** A price scale with the calls the main chart makes on it. */
function extendPriceScale(scale: base.IPriceScaleApi, chart: IChartApi, host: ChartHost, pane: number): IPriceScaleApi {
  const paneId = () => (chart.ferrochart?.panes() ?? [])[pane];
  return Object.assign(scale, {
    width: () => host.priceScaleWidth(),
    getVisibleRange() {
      const range = chart.ferrochart?.priceScale(paneId()).range;
      return range ? { from: range.low, to: range.high } : null;
    },
    setVisibleRange(range: { from: number; to: number }) {
      chart.ferrochart?.applyPriceScaleOptions({ range: { low: range.from, high: range.to } }, paneId());
    },
    setAutoScale(on: boolean) {
      chart.ferrochart?.applyPriceScaleOptions({ autoScale: on }, paneId());
    },
  }) as unknown as IPriceScaleApi;
}

/** The price text of a series (the app localizes it through its prototype). */
class PriceFormatter {
  constructor(private readonly precision: number) {}
  format(price: number): string {
    return price.toFixed(this.precision);
  }
}

function extendSeries<T extends base.SeriesType>(
  series: base.ISeriesApi<T>,
  chart: IChartApi,
  host: ChartHost,
  pane: number,
  paneCount: () => number,
  hidden = false,
): ISeriesApi<T> {
  const internals = series as unknown as {
    setData: (data: unknown) => void;
    update: (bar: unknown) => void;
    priceToCoordinate: (price: number) => number | null;
    priceScale: () => base.IPriceScaleApi;
  };
  const setData = internals.setData.bind(series);
  const update = internals.update.bind(series);
  const basePriceScale = internals.priceScale.bind(series);
  const basePriceToCoordinate = internals.priceToCoordinate.bind(series);
  const data: unknown[] = [];
  const listeners = new Set<() => void>();

  // FerroChart has no `visible` series flag: a hidden series still draws and
  // still scales the pane. The app keeps helper series hidden (its own time
  // axis, compare helpers), so their values are sent as gaps (NaN) instead.
  const whitespace = (bars: unknown) =>
    Array.isArray(bars) ? bars.map((bar) => ({ time: (bar as { time: base.Time }).time })) : bars;
  const send = () => setData(hidden ? whitespace(data) : data);

  internals.setData = (bars: unknown) => {
    data.length = 0;
    if (Array.isArray(bars)) data.push(...bars);
    send();
    for (const l of listeners) l();
    host.invalidate();
  };
  internals.update = (bar: unknown) => {
    if (bar && typeof bar === "object" && "time" in bar) data.push(bar);
    if (hidden) send();
    else update(bar);
    for (const l of listeners) l();
    host.invalidate();
  };
  const baseApplyOptions = (internals as unknown as { applyOptions: (o: unknown) => void }).applyOptions.bind(series);

  const api = Object.assign(series as unknown as ISeriesApi<T>, {
    attachPrimitive(primitive: ISeriesPrimitive<any>) {
      host.add(primitive);
      primitive.attached?.({
        chart,
        series: series as unknown as ISeriesApi,
        requestUpdate: () => host.invalidate(),
      });
    },
    detachPrimitive(primitive: ISeriesPrimitive<any>) {
      primitive.detached?.();
      host.remove(primitive);
    },
    applyOptions(options: SeriesOptions) {
      if (options.visible !== undefined) {
        hidden = !options.visible;
        send();
      }
      baseApplyOptions(options);
      host.invalidate();
    },
    getPane() {
      return {
        paneIndex: () => pane,
        getHeight: () => Math.max(1, Math.round(host.paneSize().height / Math.max(1, paneCount()))),
        preserveEmptyPane: () => false,
        setPreserveEmptyPane: () => {},
      };
    },
    data() {
      return data;
    },
    subscribeDataChanged(listener: () => void) {
      listeners.add(listener);
    },
    unsubscribeDataChanged(listener: () => void) {
      listeners.delete(listener);
    },
    priceToCoordinate(price: number) {
      const y = host.priceToY(price);
      return y ?? basePriceToCoordinate(price);
    },
    coordinateToPrice(y: number) {
      return host.priceAtY(y);
    },
    // `PrettyPriceScale` hides the chart's labels and draws its own in the price
    // gutter: FerroChart cannot hide the text alone, so its axis goes and its
    // canvas is narrowed by the gutter width instead.
    priceScale() {
      const scale = basePriceScale();
      const extended = extendPriceScale(scale, chart, host, pane);
      // FerroChart cannot hide the axis text alone: the app's own price labels
      // (PrettyPriceScale) ask for that, so its axis goes and its canvas is
      // narrowed by the gutter width instead.
      const applyOptions = extended.applyOptions.bind(extended);
      return Object.assign(extended, {
        applyOptions(options: Record<string, any>) {
          if (options.textColor === "transparent" || options.ticksVisible === false) {
            chart.ferrochart?.applyOptions({ priceAxis: false });
            host.setGutter(PRICE_GUTTER);
          }
          applyOptions(options);
        },
      }) as unknown as IPriceScaleApi;
    },
    setSeriesOrder: () => {},
    priceFormatter() {
      const precision = ((api.options() as Record<string, any>)?.priceFormat?.precision ?? 2) as number;
      return new PriceFormatter(precision);
    },
  });
  return api;
}

/** Width the price labels get when the app draws them itself, CSS px (the share
 *  the chart library reserved for its price scale). */
const PRICE_GUTTER = 56;

// ---------------------------------------------------------------- the API

/** A chart time (seconds, 'YYYY-MM-DD' or a business day) as UTC seconds. */
function toSeconds(time: base.Time): number {
  if (typeof time === "number") return time;
  if (typeof time === "string") return Math.floor(new Date(time).getTime() / 1000);
  return Math.floor(Date.UTC(time.year, time.month - 1, time.day) / 1000);
}

/** FerroChart draws its logo on canvases of 320x160 CSS px and up unless told
 *  otherwise; every chart here asks for none, so the page keeps its design. */
export async function hideAttribution(chart: {
  whenReady(): Promise<void>;
  readonly ferrochart: { setAttributionLogo(on: boolean): void } | null;
}): Promise<void> {
  await chart.whenReady();
  chart.ferrochart?.setAttributionLogo(false);
}

export function createChart(container: HTMLElement | string, options?: base.ChartOptions): IChartApi {
  const el = typeof container === "string" ? document.getElementById(container) : container;
  if (!el) throw new Error(`chart container '${container}' not found`);
  const chart = base.createChart(el, options) as unknown as IChartApi;
  if (options?.layout?.attributionLogo === false) void hideAttribution(chart);
  const host = new ChartHost(el, chart);
  const baseAddSeries = chart.addSeries.bind(chart) as unknown as (
    def: unknown,
    o?: unknown,
    pane?: number,
  ) => base.ISeriesApi<base.SeriesType>;
  const clicks = new Set<(param: MouseEventParams<base.Time>) => void>();
  const dblClicks = new Set<(param: MouseEventParams<base.Time>) => void>();
  const sizeHandlers = new Set<(size: { width: number; height: number }) => void>();
  const series: ISeriesApi[] = [];
  const seriesPane = new Map<ISeriesApi, number>();

  const eventParam = (e: MouseEvent): MouseEventParams<base.Time> => {
    const rect = el.getBoundingClientRect();
    const point = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    const ts = chart.timeScale();
    return {
      point,
      logical: ts.coordinateToLogical(point.x) ?? undefined,
      time: ts.coordinateToTime(point.x) ?? undefined,
      seriesData: new Map(),
    };
  };
  el.addEventListener("click", (e) => {
    const param = eventParam(e);
    for (const handler of clicks) handler(param);
  });
  el.addEventListener("dblclick", (e) => {
    const param = eventParam(e);
    for (const handler of dblClicks) handler(param);
  });

  // Width of the price scale, which the pager layout needs, and the time axis
  // height the strip positions against (FerroChart has no public metric: the
  // axis is either drawn or not).
  const basePriceScale = chart.priceScale.bind(chart);
  const baseOptions = chart.options.bind(chart);
  const baseRemoveSeries = chart.removeSeries.bind(chart);
  const baseRemove = chart.remove.bind(chart);
  const sizeObserver =
    typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(() => {
          const size = { width: el.clientWidth, height: el.clientHeight };
          for (const handler of sizeHandlers) handler(size);
        });
  const timeScale = chart.timeScale() as ITimeScaleApi;
  const timeScaleOptions = timeScale.options.bind(timeScale);
  const baseTimeToCoordinate = timeScale.timeToCoordinate.bind(timeScale);
  Object.assign(timeScale, {
    height: () => (chart.options().timeScale?.visible === false ? 0 : 20),
    // FerroChart has no per-pane metric beyond the pane split.
    // The chart API is busy while a frame is built (primitives call this from
    // updateAllViews): the frame's own x, then the bar spacing of the last frame.
    options: () =>
      host.isBuilding()
        ? { barSpacing: host.barSpacing(), rightOffset: 0, visible: true, fixLeftEdge: false, fixRightEdge: false }
        : { ...timeScaleOptions(), fixLeftEdge: false, fixRightEdge: false },
    timeToCoordinate: (time: base.Time) => {
      const x = host.isBuilding() ? host.timeToX(toSeconds(time) * 1000) : null;
      return x ?? baseTimeToCoordinate(time);
    },
    // The app maps a time to its logical index (drawings, crosshair lock);
    // outside a frame the chart API answers, null while it is busy.
    timeToIndex: (time: base.Time, _findNearest?: boolean) => {
      if (host.isBuilding()) return null;
      const fc = chart.ferrochart;
      const index = fc?.indexOfTime(toSeconds(time) * 1000);
      return index === null || index === undefined ? null : index;
    },
    subscribeSizeChange: (handler: (size: { width: number; height: number }) => void) => {
      if (!sizeHandlers.size) sizeObserver?.observe(el);
      sizeHandlers.add(handler);
    },
    unsubscribeSizeChange: (handler: (size: { width: number; height: number }) => void) => {
      sizeHandlers.delete(handler);
      if (!sizeHandlers.size) sizeObserver?.disconnect();
    },
  });

  return Object.assign(chart, {
    chartElement: () => el,
    paneSize: (index?: number) => {
      const total = host.paneSize();
      if (index === undefined) return total;
      const count = Math.max(1, series.length ? Math.max(...series.map((s) => seriesPane.get(s) ?? 0)) + 1 : 1);
      return { width: total.width, height: Math.max(1, Math.round(total.height / count)) };
    },
    takeScreenshot: () => host.screenshot(),
    // shortcut: one pane handle for every series until the main chart moves (the
    // pane allocator needs one per FerroChart pane, see docs/ferro-migration.md).
    panes: (): PaneHandle[] => {
      const count = Math.max(1, series.length ? Math.max(...series.map((s) => seriesPane.get(s) ?? 0)) + 1 : 1);
      return Array.from({ length: count }, (_, index) => ({
        paneIndex: () => index,
        getHeight: () => Math.max(1, Math.round(host.paneSize().height / count)),
        getStretchFactor: () => 1,
        setStretchFactor: () => {},
        setHeight: () => {},
        preserveEmptyPane: () => false,
        setPreserveEmptyPane: () => {},
        getSeries: () => series.filter((s) => (seriesPane.get(s) ?? 0) === index),
        getHTMLElement: () => el,
        priceScale: () => chart.priceScale("right", index),
        attachPrimitive: (primitive: ISeriesPrimitive<any>) => {
          host.add(primitive);
          primitive.attached?.({ chart, requestUpdate: () => host.invalidate() } as any);
        },
        detachPrimitive: (primitive: ISeriesPrimitive<any>) => {
          primitive.detached?.();
          host.remove(primitive);
        },
      }));
    },
    addPane: (_preserve?: boolean) => {
      const fc = chart.ferrochart;
      const id = fc?.addPane();
      const panes = fc?.panes() ?? [];
      return Math.max(0, id === undefined ? panes.length - 1 : panes.indexOf(id));
    },
    // shortcut: FerroChart cannot reorder panes; the swap only changes the app's bookkeeping.
    swapPanes: () => {},
    removePane: (index: number) => {
      const fc = chart.ferrochart;
      const id = fc?.panes()[index];
      if (fc && id !== undefined) fc.removePane(id);
    },
    addSeries: (def: base.SeriesDefinition<base.SeriesType>, o?: SeriesOptions, pane?: number) => {
      const extended = extendSeries(baseAddSeries(def, o, pane), chart, host, pane ?? 0, () => series.length, o?.visible === false);
      series.push(extended);
      seriesPane.set(extended, pane ?? 0);
      return extended;
    },
    // shortcut: a pinned crosshair (MarginChart's marker hover) draws no line on
    // FerroChart; the tooltip still shows. Implement when FerroChart exposes it.
    setCrosshairPosition: () => {},
    clearCrosshairPosition: () => {},
    // Phase 3 of docs/ferro-migration.md: the custom series draws itself on the
    // overlay; its price columns live in transparent line series, which is what
    // scales the pane (FerroChart scales from series data).
      addCustomSeries: (view: ICustomSeriesPaneView<any, any, any>, o: CustomSeriesOptions = {}, paneIndex = 0) => {
      const entry: CustomEntry = { view: view as ICustomSeriesPaneView<base.Time, unknown>, options: { ...view.defaultOptions(), ...o }, rows: [], off: 0 };
      const columns: base.ISeriesApi<base.SeriesType>[] = [];
      const listeners = new Set<() => void>();
      // Price lines draw on the first price column: a custom series has no
      // FerroChart series of its own.
      type PendingLine = { options: base.PriceLineOptions; handle: base.IPriceLine | null };
      const lines: PendingLine[] = [];
      const applyLines = () => {
        const carrier = columns[0];
        if (!carrier) return;
        for (const line of lines) line.handle ??= carrier.createPriceLine(line.options);
      };

      // shortcut: the columns are rebuilt whole on every change; update them bar
      // by bar when a live custom chart needs it.
      const scale = () => {
        const values = entry.rows.map((row) => view.priceValueBuilder(row.data));
        const count = values.reduce((n, v) => Math.max(n, v.length), 0);
        while (columns.length < count) {
          columns.push(
            baseAddSeries(
              base.LineSeries,
              { color: "transparent", lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false },
              paneIndex,
            ),
          );
        }
        for (let c = 0; c < columns.length; c++) {
          columns[c].setData(
            entry.rows
              .map((row, i) => ({ time: row.time as base.Time, value: values[i][c] }))
              .filter((bar) => typeof bar.value === "number" && Number.isFinite(bar.value)),
          );
        }
        applyLines();
      };
      const changed = () => {
        for (const l of listeners) l();
        host.invalidate();
      };

      const api = {
        seriesType: () => "Custom",
        setData(rows: readonly { time: base.Time }[]) {
          entry.rows = rows.map((row) => ({ time: toSeconds(row.time), data: row }));
          scale();
          changed();
        },
        update(row: { time: base.Time }) {
          entry.rows.push({ time: toSeconds(row.time), data: row });
          scale();
          changed();
        },
        applyOptions(next: CustomSeriesOptions) {
          entry.options = { ...entry.options, ...next };
          host.invalidate();
        },
        options: () => ({ priceFormat: { type: "price" }, ...entry.options }),
        data: () => entry.rows.map((row) => row.data),
        dataByIndex: (index: number) => entry.rows[index]?.data ?? null,
        priceScale: () => extendPriceScale(basePriceScale("right", paneIndex), chart, host, paneIndex),
        priceToCoordinate: (price: number) => host.priceToY(price),
        coordinateToPrice: (y: number) => host.priceAtY(y),
        getPane: () => ({
          paneIndex: () => paneIndex,
          getHeight: () => Math.max(1, Math.round(host.paneSize().height / Math.max(1, series.length || 1))),
          preserveEmptyPane: () => false,
          setPreserveEmptyPane: () => {},
        }),
        createPriceLine(options: base.PriceLineOptions) {
          const line: PendingLine = { options, handle: null };
          lines.push(line);
          applyLines();
          return {
            applyOptions(next: Partial<base.PriceLineOptions>) {
              Object.assign(line.options, next);
              line.handle?.applyOptions(next);
            },
            options: () => line.options,
            // Identity for `removePriceLine`.
            line,
          } as base.IPriceLine;
        },
        removePriceLine(target: base.IPriceLine) {
          const i = lines.findIndex((line) => (target as unknown as { line?: PendingLine }).line === line);
          if (i < 0) return;
          const [removed] = lines.splice(i, 1);
          if (removed.handle) columns[0]?.removePriceLine(removed.handle);
        },
        setMarkers: () => {},
        markers: () => [],
        attachPrimitive(primitive: ISeriesPrimitive<any>) {
          host.add(primitive);
          primitive.attached?.({ chart, series: api as unknown as ISeriesApi, requestUpdate: () => host.invalidate() });
        },
        detachPrimitive(primitive: ISeriesPrimitive<any>) {
          primitive.detached?.();
          host.remove(primitive);
        },
        subscribeDataChanged(listener: () => void) {
          listeners.add(listener);
        },
        unsubscribeDataChanged(listener: () => void) {
          listeners.delete(listener);
        },
      };
      host.addCustom(entry);
      // `removeSeries` finds the view and its price columns here.
      (api as any).__custom = { entry, columns };
      return api as unknown as ISeriesApi<"Custom">;
    },
    priceScale: (id?: string, pane?: number) => extendPriceScale(basePriceScale(id, pane), chart, host, pane ?? 0),
    // The primitives read the font back: the layer's defaults must be numbers.
    options: () => {
      const options = baseOptions();
      return {
        ...options,
        layout: { ...(options.layout ?? {}), fontSize: options.layout?.fontSize ?? 12, fontFamily: options.layout?.fontFamily ?? "sans-serif" },
      };
    },
    removeSeries: (s: ISeriesApi) => {
      const custom = (s as any).__custom as { entry: CustomEntry; columns: base.ISeriesApi<base.SeriesType>[] } | undefined;
      if (custom) {
        host.removeCustom(custom.entry);
        for (const column of custom.columns) baseRemoveSeries(column as any);
        return;
      }
      baseRemoveSeries(s as any);
      const i = series.indexOf(s);
      if (i >= 0) series.splice(i, 1);
    },
    remove: () => {
      clicks.clear();
      dblClicks.clear();
      sizeHandlers.clear();
      sizeObserver?.disconnect();
      host.destroy();
      baseRemove();
    },
    subscribeClick(handler: (param: MouseEventParams<base.Time>) => void) {
      clicks.add(handler);
    },
    unsubscribeClick(handler: (param: MouseEventParams<base.Time>) => void) {
      clicks.delete(handler);
    },
    subscribeDblClick(handler: (param: MouseEventParams<base.Time>) => void) {
      dblClicks.add(handler);
    },
    unsubscribeDblClick(handler: (param: MouseEventParams<base.Time>) => void) {
      dblClicks.delete(handler);
    },
  });
}

/** The markers plugin the app calls with a third (z-order) argument. */
export function createSeriesMarkers(
  series: ISeriesApi,
  markers?: base.SeriesMarker[],
  _options?: unknown,
): base.ISeriesMarkersPluginApi {
  return base.createSeriesMarkers(series as unknown as base.ISeriesApi, markers);
}

/** The chart the custom series draw on (the horizontal scale is the adapter's). */
export function createChartEx(container: HTMLElement | string, _behavior: unknown, options?: base.ChartOptions): IChartApi {
  return createChart(container, options);
}

/** A watermark over a pane: kept as a no-op until the overlay draws it. */
export function createTextWatermark(_pane: PaneHandle, _options: unknown): ITextWatermarkPluginApi {
  return { applyOptions() {}, detach() {} };
}
