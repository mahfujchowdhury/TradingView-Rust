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
import { priceAxisArea, priceOfY, priceSamples, timeAxisArea, yOfPrice, type PriceSample, type Rect } from "./pane-geometry";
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
  priceAxisPaneViews?(): readonly (ISeriesPrimitiveAxisView | IPrimitivePaneView)[];
  timeAxisPaneViews?(): readonly IPrimitivePaneView[];
  /** Text labels on the shared time axis (the library's axis-view shape). */
  timeAxisViews?(): readonly ISeriesPrimitiveAxisView[];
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

/** The drawing core's v5 name for a price line's options. */
export type CreatePriceLineOptions = PriceLineOptions;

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
  /** Pane the custom series draws in. */
  pane: number;
  /** The API the app holds, for crosshair `seriesData`. */
  api: ISeriesApi<"Custom"> | null;
};

/** A primitive and the pane it draws in (series panes differ). */
type PrimitiveEntry = { primitive: ISeriesPrimitive<any>; pane: number };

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
  /** One overlay layer per FerroChart pane (pane id → layer id). */
  private readonly layers = new Map<number, number>();
  /** Pane id → index, read outside a frame (the build callback may not ask FerroChart). */
  private readonly paneOrder = new Map<number, number>();
  /** One transparent proxy element per pane, so `getHTMLElement` gives that pane's box. */
  private readonly paneEls = new Map<number, HTMLDivElement>();
  /** Panes FerroChart has (read outside a frame; the API refuses calls inside). */
  private paneCount = 0;
  private frame: PluginCtx | null = null;
  private drawingPane = 0;
  private building = false;
  private pending = false;
  private spacing = 6;
  private logical: { from: number; to: number } | null = null;
  /** x of logical index 0 and 1 from the last outside call (the build may not ask). */
  private logicalX: { x0: number | null; x1: number | null } = { x0: null, x1: null };

  private primitives: PrimitiveEntry[] = [];
  private customs: CustomEntry[] = [];
  private width = 0;
  private height = 0;
  private dpr = 1;
  /** The last frame's plot of each pane. */
  private readonly paneRects = new Map<number, Rect>();
  /** The last frame's price mapping of each pane, read outside the build. */
  private readonly samples = new Map<number, PriceSample[]>();
  /** The last known price-scale options of each pane (read inside a build). */
  private readonly scaleOptions = new Map<number, Record<string, any>>();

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

  /** The plot of a pane in the last frame (the main pane by default). */
  paneSize(index = 0): { width: number; height: number } {
    const r = this.paneRects.get(index) ?? (index === 0 ? this.frame?.rect : undefined);
    return r ? { width: r.width, height: r.height } : { width: this.el.clientWidth, height: this.el.clientHeight };
  }

  paneRect(index: number): Rect | null {
    return this.paneRects.get(index) ?? null;
  }

  /** Height of every pane's plot together. */
  plotHeight(): number {
    let bottom = 0;
    for (const r of this.paneRects.values()) bottom = Math.max(bottom, r.y + r.height);
    return bottom;
  }

  /** The time-axis strip's height in the last frame (20 px before the first one). */
  timeAxisHeight(): number {
    return this.paneRects.size ? Math.max(0, this.el.clientHeight - this.plotHeight()) : 20;
  }

  /** The visible price range of a pane, from the last frame. */
  visibleRange(index: number): { from: number; to: number } | null {
    const s = this.samples.get(index);
    return s?.length ? { from: s[0].price, to: s[s.length - 1].price } : null;
  }

  scaleOptionsOf(index: number): Record<string, any> | null {
    return this.scaleOptions.get(index) ?? null;
  }

  rememberScaleOptions(index: number, options: Record<string, any>): void {
    this.scaleOptions.set(index, { ...(this.scaleOptions.get(index) ?? {}), ...options });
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

  /** y of `price` in `pane`: exact while that pane is built, else the last frame's. */
  priceToY(price: number, pane = this.drawingPane): number | null {
    // The frame's closures are only valid while it is built.
    if (this.building && this.frame && pane === this.drawingPane) return this.frame.priceToY(price);
    return yOfPrice(this.samples.get(pane) ?? [], price);
  }

  /** Price at `y` in `pane`: exact while that pane is built, else the last frame's. */
  priceAtY(y: number, pane = this.drawingPane): number | null {
    if (this.building && this.frame && pane === this.drawingPane) return this.frame.yToPrice(y);
    return priceOfY(this.samples.get(pane) ?? [], y);
  }

  /** Price → y inside the pane (the library's series API is pane-relative). */
  priceToPaneY(price: number, pane = this.drawingPane): number | null {
    const y = this.priceToY(price, pane);
    return y === null ? null : y - (this.paneRects.get(pane)?.y ?? 0);
  }

  /** Pane-relative y → price. */
  paneYToPrice(y: number, pane = this.drawingPane): number | null {
    return this.priceAtY(y + (this.paneRects.get(pane)?.y ?? 0), pane);
  }

  /** The pane under a chart-element y, from the last frame. */
  paneAtY(y: number): number | null {
    for (const [index, r] of this.paneRects) {
      if (y >= r.y && y < r.y + r.height) return index;
    }
    return null;
  }

  /** What a primitive in `pane` has under a pane point (pane-local hit test). */
  hitTest(x: number, y: number, pane: number): PrimitiveHoveredItem | null {
    const r = this.paneRects.get(pane);
    if (!r) return null;
    for (const entry of [...this.primitives].reverse()) {
      if (entry.pane !== pane) continue;
      const hit = entry.primitive.hitTest?.(x - r.x, y);
      if (hit) return hit;
    }
    return null;
  }

  /** The proxy element of a pane (an empty box over its plot, for `getBoundingClientRect`). */
  paneElement(index: number, id?: number): HTMLElement {
    let el = this.paneEls.get(index);
    if (!el) {
      el = document.createElement("div");
      Object.assign(el.style, { position: "absolute", left: "0", visibility: "hidden", pointerEvents: "none" });
      this.el.append(el);
      this.paneEls.set(index, el);
    }
    const r = this.paneRects.get(index);
    if (r) {
      el.style.top = `${r.y}px`;
      el.style.width = `${this.el.clientWidth}px`;
      el.style.height = `${r.height}px`;
    }
    el.dataset.pane = String(id ?? index);
    return el;
  }

  /** Drops the pane proxies past the chart's pane count (after a removal). */
  setPaneCount(count: number): void {
    this.paneCount = count;
    for (const [index, el] of [...this.paneEls]) {
      if (index >= count) {
        el.remove();
        this.paneEls.delete(index);
        this.paneRects.delete(index);
        this.samples.delete(index);
      }
    }
  }

  add(primitive: ISeriesPrimitive<any>, pane = 0): void {
    if (this.primitives.some((p) => p.primitive === primitive && p.pane === pane)) return;
    this.primitives.push({ primitive, pane });
    this.invalidate();
  }

  remove(primitive: ISeriesPrimitive<any>, pane?: number): void {
    this.primitives = this.primitives.filter((p) => p.primitive !== primitive || (pane !== undefined && p.pane !== pane));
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

  /** The custom series entries (the crosshair adds their data). */
  customSeries(): readonly CustomEntry[] {
    return this.customs;
  }

  invalidate(): void {
    // FerroChart refuses re-entrant calls: a primitive that asks for a redraw
    // while the frame is being built waits for the next one.
    if (this.building) {
      this.pending = true;
      return;
    }
    if (!this.ensureLayers()) {
      if (!this.chart.ferrochart) this.register();
      return;
    }
    this.refreshGeometry();
    for (const layer of this.layers.values()) this.chart.ferrochart?.invalidateLayer(layer);
  }

  /**
   * The chart's logical view, read outside a frame (the chart API is busy
   * inside one). Kept for the primitives that read the view back.
   */
  private refreshGeometry(): void {
    const fc = this.chart.ferrochart;
    if (!fc || this.building) return;
    try {
      this.logical = this.chart.timeScale().getVisibleLogicalRange();
      // Prime the logical→x cache the build may read (0 and 1 are enough: uniform).
      this.chart.timeScale().logicalToCoordinate(0);
      this.chart.timeScale().logicalToCoordinate(1);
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

  /** The visible logical range of the last frame (the chart API refuses calls while building). */
  logicalRange(): { from: number; to: number } | null {
    return this.logical;
  }

  /** x of a logical index from the cached 0/1 positions (the bar spacing is uniform). */
  logicalToX(logical: number): number | null {
    const { x0, x1 } = this.logicalX;
    return x0 === null || x1 === null ? null : x0 + logical * (x1 - x0);
  }

  rememberLogicalX(logical: number, x: number | null): void {
    if (logical === 0) this.logicalX.x0 = x;
    else if (logical === 1) this.logicalX.x1 = x;
  }

  /** True while a frame is built: the chart API refuses calls then. */
  isBuilding(): boolean {
    return this.building;
  }

  destroy(): void {
    this.canvas.remove();
    for (const el of this.paneEls.values()) el.remove();
    this.paneEls.clear();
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
    if (!this.ensureLayers()) {
      if (attempt < 120) requestAnimationFrame(() => this.register(attempt + 1));
      return;
    }
    this.invalidate();
  }

  /** One layer per pane: a primitive draws with the price mapping of its own pane. */
  private ensureLayers(): boolean {
    const fc = this.chart.ferrochart;
    if (!fc) return false;
    const ids = fc.panes();
    if (!ids.length) return false;
    this.paneOrder.clear();
    ids.forEach((id, i) => this.paneOrder.set(id, i));
    const before = this.layers.size;
    for (const [id, layer] of [...this.layers]) {
      if (ids.includes(id)) continue;
      try { fc.removeLayer(layer); } catch { /* pane already gone */ }
      this.layers.delete(id);
    }
    for (const id of ids) {
      if (this.layers.has(id)) continue;
      this.layers.set(id, fc.addLayer({
        position: "overlay",
        pane: id,
        build: (ctx) => {
          const index = this.paneOrder.get(id) ?? -1;
          if (index >= 0) this.drawFrame(ctx, index);
          return [];
        },
      }));
    }
    this.setPaneCount(ids.length);
    if (before !== this.layers.size) {
      // Pane count changed: the bands moved, so the previous frame's pixels no
      // longer belong to a pane.
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
    return true;
  }

  private drawFrame(ctx: PluginCtx, paneIndex: number): void {
    this.frame = ctx;
    this.drawingPane = paneIndex;
    this.building = true;
    try {
      const rect = { x: ctx.rect.x, y: ctx.rect.y, width: ctx.rect.width, height: ctx.rect.height };
      this.paneRects.set(paneIndex, rect);
      this.samples.set(paneIndex, priceSamples((y) => ctx.yToPrice(y), rect));
      this.paint(ctx, paneIndex);
    } finally {
      this.building = false;
      if (this.pending) {
        this.pending = false;
        requestAnimationFrame(() => this.invalidate());
      }
    }
  }

  private paint(ctx: PluginCtx, paneIndex: number): void {
    const dpr = ctx.dpr;
    // The canvas covers the whole chart element (axis pane views draw over the
    // price scale); `ctx.rect` is only the plot, for the pane geometry.
    const width = this.el.clientWidth;
    const height = this.el.clientHeight;
    if (width !== this.width || height !== this.height || dpr !== this.dpr) {
      this.width = width;
      this.height = height;
      this.dpr = dpr;
      this.canvas.width = Math.round(width * dpr);
      this.canvas.height = Math.round(height * dpr);
    }
    // Each pane clears only its own band: the other panes' drawings stay.
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, Math.floor(ctx.rect.y * dpr) - 1, this.canvas.width, Math.ceil(ctx.rect.height * dpr) + 2);
    this.paneElement(paneIndex);

    const target: DrawTarget = {
      useBitmapCoordinateSpace: (f) => {
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.translate(0, Math.round(ctx.rect.y * dpr));
        f({
          context: this.ctx,
          horizontalPixelRatio: dpr,
          verticalPixelRatio: dpr,
          bitmapSize: { width: Math.round(ctx.rect.width * dpr), height: Math.round(ctx.rect.height * dpr) },
          mediaSize: { width: ctx.rect.width, height: ctx.rect.height },
        });
      },
      useMediaCoordinateSpace: (f) => {
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, Math.round(ctx.rect.y * dpr));
        f({ context: this.ctx, mediaSize: { width: ctx.rect.width, height: ctx.rect.height } });
      },
    };

    /** A target in an axis strip: its own origin and size, as the library gave axis views. */
    const axisTarget = (area: Rect): DrawTarget => ({
      useBitmapCoordinateSpace: (f) => {
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.translate(Math.round(area.x * dpr), Math.round(area.y * dpr));
        f({
          context: this.ctx,
          horizontalPixelRatio: dpr,
          verticalPixelRatio: dpr,
          bitmapSize: { width: Math.round(area.width * dpr), height: Math.round(area.height * dpr) },
          mediaSize: { width: area.width, height: area.height },
        });
      },
      useMediaCoordinateSpace: (f) => {
        this.ctx.setTransform(dpr, 0, 0, dpr, Math.round(area.x * dpr), Math.round(area.y * dpr));
        f({ context: this.ctx, mediaSize: { width: area.width, height: area.height } });
      },
    });

    const axis = priceAxisArea(ctx.rect, width);
    const axisDraw = axis ? axisTarget(axis) : null;

    for (const entry of [...this.primitives]) {
      if (entry.pane !== paneIndex) continue;
      const primitive = entry.primitive;
      primitive.updateAllViews?.();
      for (const view of primitive.paneViews?.() ?? []) view.renderer()?.draw(target as unknown as CanvasRenderingTarget2D);
      for (const view of primitive.priceAxisPaneViews?.() ?? []) {
        const renderer = "renderer" in view ? view.renderer() : null;
        if (renderer) {
          renderer.draw((axisDraw ?? target) as unknown as CanvasRenderingTarget2D);
          continue;
        }
        // Text labels (the library's axis-view shape).
        const text = typeof view.text === "function" ? view.text() : view.text;
        const shown = typeof view.visible === "function" ? view.visible() : view.visible;
        const y = view.coordinate?.();
        if (!text || shown === false || y === null || y === undefined) continue;
        const color = (typeof view.textColor === "function" ? view.textColor() : view.textColor) ?? "#b8b8b8";
        const back = typeof view.backColor === "function" ? view.backColor() : view.backColor;
        const aw = axis?.width ?? width;
        (axisDraw ?? target).useMediaCoordinateSpace(({ context }) => {
          context.font = "12px -apple-system, \"Trebuchet MS\", sans-serif";
          context.textAlign = "right";
          const w = context.measureText(text).width;
          if (back && back !== "transparent") {
            context.fillStyle = back;
            context.fillRect(aw - w - 8, y - 8, w + 8, 16);
          }
          context.fillStyle = color;
          context.fillText(text, aw - 6, y + 4);
        });
      }
    }

    // Custom series: the view gets the bars placed at this frame's x, then draws
    // itself with the app's canvas code (bar widths, profiles, footprints).
    for (const entry of [...this.customs]) {
      if (entry.pane !== paneIndex) continue;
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
      entry.view.renderer().draw(target, (price) => {
        const y = ctx.priceToY(price);
        return y === null ? null : y - ctx.rect.y;
      });
    }

    // Time-axis views belong to the shared strip below the bottom pane. Draw
    // every pane's once, with that strip's own origin and size.
    if (paneIndex === this.paneCount - 1) {
      const strip = timeAxisArea(ctx.rect, height);
      if (strip) {
        const timeDraw = axisTarget(strip);
        for (const entry of [...this.primitives]) {
          for (const view of entry.primitive.timeAxisPaneViews?.() ?? []) view.renderer()?.draw(timeDraw as unknown as CanvasRenderingTarget2D);
          for (const view of entry.primitive.timeAxisViews?.() ?? []) {
            const text = typeof view.text === "function" ? view.text() : view.text;
            const shown = typeof view.visible === "function" ? view.visible() : view.visible;
            const x = view.coordinate?.();
            if (!text || shown === false || x === null || x === undefined) continue;
            const color = (typeof view.textColor === "function" ? view.textColor() : view.textColor) ?? "#b8b8b8";
            const back = typeof view.backColor === "function" ? view.backColor() : view.backColor;
            timeDraw.useMediaCoordinateSpace(({ context, mediaSize }) => {
              context.font = "12px -apple-system, \"Trebuchet MS\", sans-serif";
              context.textAlign = "center";
              context.textBaseline = "middle";
              const w = context.measureText(text).width;
              if (back && back !== "transparent") {
                context.fillStyle = back;
                context.fillRect(x - w / 2 - 4, 0, w + 8, mediaSize.height);
              }
              context.fillStyle = color;
              context.fillText(text, x, mediaSize.height / 2);
            });
          }
        }
      }
    }
  }
}

/** A price scale with the calls the main chart makes on it. */
function extendPriceScale(scale: base.IPriceScaleApi, chart: IChartApi, host: ChartHost, pane: number, id?: string): IPriceScaleApi {
  const paneId = () => (chart.ferrochart?.panes() ?? [])[pane];
  const baseApplyOptions = scale.applyOptions.bind(scale);
  const baseOptions = scale.options.bind(scale);
  return Object.assign(scale, {
    width: () => host.priceScaleWidth(),
    getVisibleRange() {
      if (host.isBuilding()) return host.visibleRange(pane);
      const s = chart.ferrochart?.priceScale(paneId());
      if (s?.range) return { from: s.range.low, to: s.range.high };
      // Auto-scaling: the range FerroChart computed in the last frame.
      return host.visibleRange(pane);
    },
    setVisibleRange(range: { from: number; to: number }) {
      if (host.isBuilding()) return;
      chart.ferrochart?.applyPriceScaleOptions({ range: { low: range.from, high: range.to } }, paneId());
    },
    setAutoScale(on: boolean) {
      if (host.isBuilding()) return;
      chart.ferrochart?.applyPriceScaleOptions({ autoScale: on }, paneId());
    },
    // FerroChart has one price axis for the whole chart; a study's hidden
    // overlay scale (`visible: false`) must not move or hide the pane's scale.
    applyOptions(options: Record<string, any>) {
      if (host.isBuilding()) return;
      // An overlay/extra scale has no FerroChart equivalent: applying its
      // options to the pane's only scale would change the whole pane.
      if (id !== undefined && id !== "right" && id !== "left") return;
      if (options.visible === false) return;
      baseApplyOptions(options);
      host.rememberScaleOptions(pane, options);
    },
    options() {
      if (host.isBuilding()) {
        return host.scaleOptionsOf(pane) ?? { mode: 0, autoScale: true, invertScale: false, scaleMargins: { top: 0.1, bottom: 0.1 }, visible: true };
      }
      const options = baseOptions() as Record<string, any>;
      host.rememberScaleOptions(pane, options);
      return options;
    },
  }) as unknown as IPriceScaleApi;
}

/** The price text of a series (the app localizes it through its prototype). */
class PriceFormatter {
  constructor(private readonly formatPrice: (price: number) => string) {}
  format(price: number): string {
    return this.formatPrice(price);
  }
}

function extendSeries<T extends base.SeriesType>(
  series: base.ISeriesApi<T>,
  chart: IChartApi,
  host: ChartHost,
  pane: number,
  hidden = false,
): ISeriesApi<T> {
  const internals = series as unknown as {
    setData: (data: unknown) => void;
    update: (bar: unknown) => void;
    priceToCoordinate: (price: number) => number | null;
    priceScale: () => base.IPriceScaleApi;
    _s?: { pane?: number } | null;
  };
  const setData = internals.setData.bind(series);
  const update = internals.update.bind(series);
  const basePriceScale = internals.priceScale.bind(series);
  const basePriceToCoordinate = internals.priceToCoordinate.bind(series);
  const data: unknown[] = [];
  const listeners = new Set<() => void>();
  const primitives = new Set<ISeriesPrimitive<any>>();
  let preserve = false;
  /** A hidden overlay scale (Volume): margins, or null on the pane's own scale. */
  let ownScale: { top: number; bottom: number } | null = null;
  const histogram: ISeriesPrimitive<any> = {
    paneViews: () => [{
      zOrder: () => "top" as const,
      renderer: () => ({
        draw: (target: DrawTarget) => {
          const scale = ownScale;
          const rect = host.paneRect(paneIndex());
          if (!scale || !rect || !data.length) return;
          const left = rect.x;
          const right = rect.x + rect.width;
          const xs: (number | null)[] = new Array(data.length).fill(null);
          let max = 0;
          for (let i = 0; i < data.length; i++) {
            const bar = data[i] as { time: base.Time; value?: number };
            if (typeof bar.value !== "number" || !Number.isFinite(bar.value)) continue;
            const x = host.timeToX(toSeconds(bar.time) * 1000);
            if (x === null || x < left - 20 || x > right + 20) continue;
            xs[i] = x;
            max = Math.max(max, bar.value);
          }
          if (!(max > 0)) return;
          const bottom = rect.height * (1 - scale.bottom);
          const room = rect.height * (1 - scale.bottom - scale.top);
          target.useMediaCoordinateSpace(({ context }) => {
            context.save();
            for (let i = 0; i < data.length; i++) {
              const x = xs[i];
              if (x === null) continue;
              const bar = data[i] as { time: base.Time; value?: number; color?: string };
              const next = i + 1 < data.length ? xs[i + 1] : null;
              const width = Math.max(1, Math.abs((next ?? x + host.barSpacing()) - x) * 0.6);
              const y = bottom - (Math.max(0, bar.value ?? 0) / max) * room;
              context.fillStyle = bar.color ?? "#2962FF";
              context.fillRect(x - width / 2, y, width, bottom - y);
            }
            context.restore();
          });
        },
      }),
    }],
  };
  const setOwnScale = (next: { top: number; bottom: number } | null) => {
    if (next && ownScale && next.top === ownScale.top && next.bottom === ownScale.bottom) return;
    if (!next && !ownScale) return;
    ownScale = next;
    if (next && !primitives.has(histogram)) {
      primitives.add(histogram);
      host.add(histogram, paneIndex());
    } else if (!next && primitives.has(histogram)) {
      primitives.delete(histogram);
      host.remove(histogram);
    }
  };
  /** The series' pane now (indices shift when a pane above it is removed). */
  const paneIndex = () => {
    // The chart API refuses calls while a layer builds: keep the pane asked for.
    if (host.isBuilding()) return pane;
    const id = internals._s?.pane;
    if (typeof id === "number") {
      const list = chart.ferrochart?.panes();
      const i = list ? list.indexOf(id) : -1;
      if (i >= 0) return i;
    }
    return pane;
  };

  // FerroChart has no `visible` series flag: a hidden series still draws and
  // still scales the pane. The app keeps helper series hidden (its own time
  // axis, compare helpers), so their values are sent as gaps instead: an OHLC
  // gap is all NaN (the compat layer drops whitespace-only candles).
  const gap = (bar: unknown) =>
    bar && typeof bar === "object" && "close" in bar
      ? { time: (bar as unknown as { time: base.Time }).time, open: NaN, high: NaN, low: NaN, close: NaN }
      : { time: (bar as unknown as { time: base.Time }).time };
  const whitespace = (bars: unknown) => (Array.isArray(bars) ? bars.map(gap) : bars);
  const send = () => setData(hidden || ownScale ? whitespace(data) : data);

  internals.setData = (bars: unknown) => {
    data.length = 0;
    if (Array.isArray(bars)) data.push(...bars);
    send();
    for (const l of listeners) l();
    host.invalidate();
  };
  internals.update = (bar: unknown) => {
    if (bar && typeof bar === "object" && "time" in bar) data.push(bar);
    if (hidden || ownScale) send();
    else update(bar);
    for (const l of listeners) l();
    host.invalidate();
  };
  const baseApplyOptions = (internals as unknown as { applyOptions: (o: unknown) => void }).applyOptions.bind(series);

  const api = Object.assign(series as unknown as ISeriesApi<T>, {
    attachPrimitive(primitive: ISeriesPrimitive<any>) {
      primitives.add(primitive);
      host.add(primitive, paneIndex());
      primitive.attached?.({
        chart,
        series: series as unknown as ISeriesApi,
        requestUpdate: () => host.invalidate(),
      });
    },
    detachPrimitive(primitive: ISeriesPrimitive<any>) {
      primitives.delete(primitive);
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
        paneIndex,
        getHeight: () => Math.max(1, host.paneRect(paneIndex())?.height ?? 1),
        getHTMLElement: () => host.paneElement(paneIndex()),
        getStretchFactor: () => {
          const fc = chart.ferrochart;
          const id = (fc?.panes() ?? [])[paneIndex()];
          return fc && id !== undefined ? fc.paneStretch(id) ?? 1 : 1;
        },
        setStretchFactor: (n: number) => {
          const fc = chart.ferrochart;
          const id = (fc?.panes() ?? [])[paneIndex()];
          if (fc && id !== undefined) fc.setPaneStretch(id, n);
        },
        setHeight: (px: number) => {
          const fc = chart.ferrochart;
          const id = (fc?.panes() ?? [])[paneIndex()];
          if (!fc || id === undefined) return;
          const count = Math.max(1, fc.panes().length);
          const unit = Math.max(1, host.plotHeight() / count) || 1;
          fc.setPaneStretch(id, Math.max(0.02, px / unit));
        },
        preserveEmptyPane: () => preserve,
        setPreserveEmptyPane: (on: boolean) => { preserve = !!on; },
      };
    },
    data() {
      return data;
    },
    dataByIndex(logical: number, mismatch?: number) {
      const items = data as ({ time?: base.Time } & Record<string, unknown>)[];
      if (!items.length) return null;
      const i = Math.round(logical);
      if (i >= 0 && i < items.length) return items[i] as { time: base.Time } & Record<string, unknown>;
      if (mismatch === MismatchDirection.NearestLeft) return items[Math.min(items.length - 1, Math.max(0, i - 1))] as { time: base.Time } & Record<string, unknown>;
      if (mismatch === MismatchDirection.NearestRight) return items[Math.min(items.length - 1, Math.max(0, i))] as { time: base.Time } & Record<string, unknown>;
      return null;
    },
    subscribeDataChanged(listener: () => void) {
      listeners.add(listener);
    },
    unsubscribeDataChanged(listener: () => void) {
      listeners.delete(listener);
    },
    priceToCoordinate(price: number) {
      const y = host.priceToPaneY(price, paneIndex());
      return y ?? basePriceToCoordinate(price);
    },
    coordinateToPrice(y: number) {
      return host.paneYToPrice(y, paneIndex());
    },
    // `PrettyPriceScale` hides the chart's labels and draws its own in the price
    // gutter: FerroChart cannot hide the text alone, so its axis goes and its
    // canvas is narrowed by the gutter width instead.
    priceScale() {
      const scale = basePriceScale();
      const extended = extendPriceScale(scale, chart, host, paneIndex());
      // FerroChart cannot hide the axis text alone: the app's own price labels
      // (PrettyPriceScale) ask for that, so its axis goes and its canvas is
      // narrowed by the gutter width instead.
      const applyOptions = extended.applyOptions.bind(extended);
      return Object.assign(extended, {
        applyOptions(options: Record<string, any>) {
          if (options.textColor === "transparent" || options.ticksVisible === false) {
            void chart.whenReady().then(() => chart.ferrochart?.applyOptions({ priceAxis: false }));
            host.setGutter(PRICE_GUTTER);
          }
          // A hidden overlay scale with margins (Volume): its values leave the
          // pane's scale and the adapter draws the bars in its margin band.
          if (options.visible === false && options.scaleMargins && series.seriesType() === "Histogram") {
            setOwnScale({ top: options.scaleMargins.top ?? 0.75, bottom: options.scaleMargins.bottom ?? 0 });
            send();
            return;
          }
          if (options.visible === true && ownScale) {
            setOwnScale(null);
            send();
          }
          applyOptions(options);
        },
      }) as unknown as IPriceScaleApi;
    },
    setSeriesOrder: () => {},
    priceFormatter() {
      const pf = (api.options() as Record<string, any>)?.priceFormat as PriceFormat | undefined;
      const formatter = typeof pf?.formatter === "function" ? pf.formatter : null;
      const precision = typeof pf?.precision === "number" ? pf.precision : 2;
      return new PriceFormatter(formatter ?? ((price: number) => price.toFixed(precision)));
    },
  });
  // `removeSeries` detaches what is still attached to this series.
  (api as any).__primitives = primitives;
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
  // FerroChart has one price axis; a left-placed scale must still draw it.
  const createOptions = options
    ? {
        ...options,
        rightPriceScale:
          (options as { leftPriceScale?: { visible?: boolean } }).leftPriceScale?.visible === true
            ? { ...options.rightPriceScale, visible: true }
            : options.rightPriceScale,
      }
    : options;
  const chart = base.createChart(el, createOptions) as unknown as IChartApi;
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

  const paneOf = (s: ISeriesApi) => {
    try { return s.getPane().paneIndex(); } catch { return seriesPane.get(s) ?? 0; }
  };
  /** The study/series plot nearest the pointer in a pane (the library's hoveredSeries). */
  const seriesAt = (pane: number, logical: number | undefined, y: number): ISeriesApi | undefined => {
    if (logical === undefined) return undefined;
    let first: ISeriesApi | undefined;
    let best: ISeriesApi | undefined;
    let bestDistance = 12;
    for (const s of series) {
      if (paneOf(s) !== pane) continue;
      first ??= s;
      const d = s.dataByIndex(logical) as { value?: number; close?: number } | null;
      const value = typeof d?.value === "number" ? d.value : typeof d?.close === "number" ? d.close : null;
      if (value === null) continue;
      const py = host.priceToPaneY(value, pane);
      if (py === null) continue;
      const distance = Math.abs(py - y);
      if (distance < bestDistance) {
        best = s;
        bestDistance = distance;
      }
    }
    return best ?? first;
  };
  /** What the app reads from a crosshair/click event beyond the compat layer's fields. */
  const enrich = (param: MouseEventParams<base.Time>): void => {
    if (!param.point) return;
    const pane = param.paneIndex ?? host.paneAtY(param.point.y) ?? 0;
    param.paneIndex = pane;
    // The library's point is pane-relative (the app adds the pane's top itself).
    const rect = host.paneRect(pane);
    const point = rect ? { x: param.point.x, y: param.point.y - rect.y } : param.point;
    param.point = point;
    const hit = host.hitTest(point.x, point.y, pane);
    if (hit?.externalId !== undefined) param.hoveredObjectId = hit.externalId;
    const hovered = seriesAt(pane, param.logical, point.y);
    if (hovered) {
      param.hoveredSeries = hovered;
      param.hoveredInfo = { series: hovered };
    }
    const time = param.time;
    if (typeof time !== "number") return;
    for (const entry of host.customSeries()) {
      if (entry.pane !== pane || !entry.api) continue;
      const row = entry.rows.find((r) => r.time === time);
      if (row) param.seriesData.set(entry.api, row.data);
    }
  };

  const crosshairHandlers = new Set<(param: MouseEventParams<base.Time>) => void>();
  (chart as unknown as { subscribeCrosshairMove(h: (p: MouseEventParams<base.Time>) => void): void }).subscribeCrosshairMove((param) => {
    enrich(param);
    for (const handler of [...crosshairHandlers]) handler(param);
  });

  const eventParam = (e: MouseEvent): MouseEventParams<base.Time> => {
    const rect = el.getBoundingClientRect();
    const point = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    const ts = chart.timeScale();
    const param: MouseEventParams<base.Time> = {
      point,
      logical: ts.coordinateToLogical(point.x) ?? undefined,
      time: ts.coordinateToTime(point.x) ?? undefined,
      seriesData: new Map(),
    };
    enrich(param);
    return param;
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
  const baseApplyOptions = chart.applyOptions.bind(chart);
  let optionsCache: Record<string, any> | null = null;
  const readOptions = () => {
    if (host.isBuilding() && optionsCache) return optionsCache;
    const options = baseOptions();
    optionsCache = {
      ...options,
      layout: { ...(options.layout ?? {}), fontSize: options.layout?.fontSize ?? 12, fontFamily: options.layout?.fontFamily ?? '-apple-system, "Trebuchet MS", sans-serif' },
      timeScale: { visible: true, barSpacing: host.barSpacing(), rightOffset: 0, ...(options.timeScale ?? {}) },
      rightPriceScale: { visible: true, ...(options.rightPriceScale ?? {}) },
    };
    return optionsCache;
  };
  readOptions();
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
  const baseVisibleLogicalRange = timeScale.getVisibleLogicalRange.bind(timeScale);
  const baseLogicalToCoordinate = timeScale.logicalToCoordinate.bind(timeScale);
  Object.assign(timeScale, {
    height: () => (chart.options().timeScale?.visible === false ? 0 : host.timeAxisHeight()),
    getVisibleLogicalRange: () => (host.isBuilding() ? host.logicalRange() : baseVisibleLogicalRange()),
    logicalToCoordinate: (logical: base.Logical) => {
      if (host.isBuilding()) return host.logicalToX(logical);
      const x = baseLogicalToCoordinate(logical);
      if (logical === 0 || logical === 1) host.rememberLogicalX(logical, x);
      return x;
    },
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
      if (index === null || index === undefined) return null;
      // Logical indices count from the first bar of all series (the compat layer's convention).
      return index - (fc?.dataRange()?.from ?? 0);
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

  // Stable pane handles (the app keys maps by them): one per FerroChart pane id.
  const paneHandles = new Map<number, PaneHandle>();
  const fallbackHandles = new Map<number, PaneHandle>();
  /** Panes asked for before FerroChart is ready (the compat layer adds them with the series). */
  let pendingPanes = 0;
  const paneIds = () => chart.ferrochart?.panes() ?? [];
  const seriesPaneNow = (s: ISeriesApi) => paneOf(s);
  const fallbackCount = () =>
    Math.max(1 + pendingPanes, series.length ? Math.max(...series.map((s) => seriesPane.get(s) ?? 0)) + 1 : 1);
  function handleFor(id: number, fallback: number): PaneHandle {
    let h = paneHandles.get(id);
    if (h) return h;
    const index = () => {
      const i = paneIds().indexOf(id);
      return i >= 0 ? i : fallback;
    };
    h = {
      paneIndex: index,
      getHeight: () => Math.max(1, host.paneRect(index())?.height ?? 0),
      getStretchFactor: () => {
        const fc = chart.ferrochart;
        return fc ? fc.paneStretch(id) ?? 1 : 1;
      },
      setStretchFactor: (n: number) => chart.ferrochart?.setPaneStretch(id, n),
      setHeight: (px: number) => {
        const fc = chart.ferrochart;
        if (!fc) return;
        const unit = Math.max(1, host.plotHeight() / Math.max(1, paneIds().length));
        fc.setPaneStretch(id, Math.max(0.02, px / unit));
      },
      preserveEmptyPane: () => false,
      setPreserveEmptyPane: () => {},
      getSeries: () => series.filter((s) => seriesPaneNow(s) === index()),
      getHTMLElement: () => host.paneElement(index(), id),
      priceScale: () => chart.priceScale("right", index()),
      attachPrimitive: (primitive: ISeriesPrimitive<any>) => {
        host.add(primitive, index());
        primitive.attached?.({ chart, requestUpdate: () => host.invalidate() } as any);
      },
      detachPrimitive: (primitive: ISeriesPrimitive<any>) => {
        primitive.detached?.();
        host.remove(primitive);
      },
    };
    paneHandles.set(id, h);
    return h;
  }
  function fallbackHandle(index: number): PaneHandle {
    let h = fallbackHandles.get(index);
    if (h) return h;
    h = {
      paneIndex: () => index,
      getHeight: () => Math.max(1, host.paneRect(index)?.height ?? 0),
      getStretchFactor: () => 1,
      setStretchFactor: () => {},
      setHeight: () => {},
      preserveEmptyPane: () => false,
      setPreserveEmptyPane: () => {},
      getSeries: () => series.filter((s) => seriesPaneNow(s) === index),
      getHTMLElement: () => host.paneElement(index),
      priceScale: () => chart.priceScale("right", index),
      attachPrimitive: (primitive: ISeriesPrimitive<any>) => {
        host.add(primitive, index);
        primitive.attached?.({ chart, requestUpdate: () => host.invalidate() } as any);
      },
      detachPrimitive: (primitive: ISeriesPrimitive<any>) => {
        primitive.detached?.();
        host.remove(primitive);
      },
    };
    fallbackHandles.set(index, h);
    return h;
  }

  return Object.assign(chart, {
    chartElement: () => el,
    applyOptions: (o: base.ChartOptions) => {
      const rv = (o as { rightPriceScale?: { visible?: boolean } }).rightPriceScale?.visible;
      const lv = (o as { leftPriceScale?: { visible?: boolean } }).leftPriceScale?.visible;
      // FerroChart has one price axis: either side being shown keeps it drawn.
      // (Its side cannot follow 'left'; the app's own left overlays still work.)
      if (rv !== undefined || lv !== undefined) {
        baseApplyOptions({ ...o, rightPriceScale: { ...(o as any).rightPriceScale, visible: rv === true || lv === true } } as base.ChartOptions);
      } else {
        baseApplyOptions(o);
      }
      optionsCache = null;
      readOptions();
    },
    paneSize: (index?: number) => {
      const time = chart.options().timeScale?.visible === false ? 0 : host.timeAxisHeight();
      if (index === undefined) return host.paneSize(0);
      const rect = host.paneRect(index);
      if (rect) return { width: rect.width, height: rect.height };
      const n = Math.max(1, paneIds().length || (series.length ? Math.max(...series.map(seriesPaneNow)) + 1 : 1));
      const total = Math.max(1, el.clientHeight - time);
      return { width: el.clientWidth, height: Math.max(1, Math.round(total / n)) };
    },
    takeScreenshot: () => host.screenshot(),
    panes: (): PaneHandle[] => {
      const ids = paneIds();
      if (ids.length) {
        pendingPanes = 0;
        return ids.map((id, i) => handleFor(id, i));
      }
      return Array.from({ length: fallbackCount() }, (_, i) => fallbackHandle(i));
    },
    addPane: (_preserve?: boolean) => {
      const fc = chart.ferrochart;
      if (!fc) {
        pendingPanes++;
        return fallbackCount() - 1;
      }
      const id = fc.addPane();
      host.invalidate();
      return Math.max(0, fc.panes().indexOf(id));
    },
    // shortcut: FerroChart cannot reorder panes; the swap only changes the app's bookkeeping.
    swapPanes: () => {},
    removePane: (index: number) => {
      const fc = chart.ferrochart;
      const id = fc?.panes()[index];
      if (fc && id !== undefined) {
        fc.removePane(id);
        host.setPaneCount(fc.panes().length);
        host.invalidate();
      }
    },
    addSeries: (def: base.SeriesDefinition<base.SeriesType>, o?: SeriesOptions, pane?: number) => {
      // A priceScaleId other than 'right' makes the compat layer put the series
      // on a pane of its own; the app names the pane instead, so the id is kept
      // in the options only (overlay scales have no FerroChart equivalent).
      const create = o && o.priceScaleId !== undefined && o.priceScaleId !== "right" ? { ...o, priceScaleId: undefined } : o;
      const extended = extendSeries(baseAddSeries(def, create, pane), chart, host, pane ?? 0, o?.visible === false);
      if (o?.priceScaleId !== undefined && o.priceScaleId !== "right") extended.applyOptions({ priceScaleId: o.priceScaleId });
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
      const entry: CustomEntry = {
        view: view as ICustomSeriesPaneView<base.Time, unknown>,
        options: { ...view.defaultOptions(), ...o },
        rows: [],
        off: 0,
        pane: paneIndex,
        api: null,
      };
      const columns: base.ISeriesApi<base.SeriesType>[] = [];
      const listeners = new Set<() => void>();
      const primitives = new Set<ISeriesPrimitive<any>>();
      // The columns' pane id, so the entry follows a renumbered pane.
      const paneNow = () => {
        if (host.isBuilding()) return entry.pane;
        const id = (columns[0] as unknown as { _s?: { pane?: number } } | undefined)?._s?.pane;
        if (typeof id === "number") {
          const i = chart.ferrochart?.panes().indexOf(id) ?? -1;
          if (i >= 0) return i;
        }
        return paneIndex;
      };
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
            c < count
              ? entry.rows
                  .map((row, i) => ({ time: row.time as base.Time, value: values[i][c] }))
                  .filter((bar) => typeof bar.value === "number" && Number.isFinite(bar.value))
              : [],
          );
        }
        applyLines();
      };
      const changed = () => {
        entry.pane = paneNow();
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
          const time = toSeconds(row.time);
          const last = entry.rows[entry.rows.length - 1];
          const data = { time, data: row };
          if (!last || time > last.time) entry.rows.push(data);
          else {
            const i = entry.rows.findIndex((r) => r.time === time);
            if (i >= 0) entry.rows[i] = data;
            else {
              entry.rows.push(data);
              entry.rows.sort((a, b) => a.time - b.time);
            }
          }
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
        priceFormatter() {
          const pf = entry.options.priceFormat as PriceFormat | undefined;
          const formatter = typeof pf?.formatter === "function" ? pf.formatter : null;
          const precision = typeof pf?.precision === "number" ? pf.precision : 2;
          return new PriceFormatter(formatter ?? ((price: number) => price.toFixed(precision)));
        },
        priceScale: () => extendPriceScale(basePriceScale("right", paneNow()), chart, host, paneNow()),
        priceToCoordinate: (price: number) => host.priceToPaneY(price, paneNow()),
        coordinateToPrice: (y: number) => host.paneYToPrice(y, paneNow()),
        getPane: () => ({
          paneIndex: paneNow,
          getHeight: () => Math.max(1, host.paneRect(paneNow())?.height ?? 1),
          getHTMLElement: () => host.paneElement(paneNow()),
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
        setSeriesOrder: () => {},
        attachPrimitive(primitive: ISeriesPrimitive<any>) {
          primitives.add(primitive);
          host.add(primitive, paneNow());
          primitive.attached?.({ chart, series: api as unknown as ISeriesApi, requestUpdate: () => host.invalidate() });
        },
        detachPrimitive(primitive: ISeriesPrimitive<any>) {
          primitives.delete(primitive);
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
      entry.api = api as unknown as ISeriesApi<"Custom">;
      series.push(entry.api);
      seriesPane.set(entry.api, paneIndex);
      host.addCustom(entry);
      // `removeSeries` finds the view and its price columns here.
      (api as any).__custom = { entry, columns, primitives };
      return api as unknown as ISeriesApi<"Custom">;
    },
    priceScale: (id?: string, pane?: number) => extendPriceScale(basePriceScale(id, pane), chart, host, pane ?? 0, id),
    // The primitives read the font back: the layer's defaults must be numbers.
    options: () => readOptions(),
    removeSeries: (s: ISeriesApi) => {
      const custom = (s as any).__custom as
        | { entry: CustomEntry; columns: base.ISeriesApi<base.SeriesType>[]; primitives: Set<ISeriesPrimitive<any>> }
        | undefined;
      if (custom) {
        for (const primitive of custom.primitives) {
          primitive.detached?.();
          host.remove(primitive);
        }
        host.removeCustom(custom.entry);
        for (const column of custom.columns) baseRemoveSeries(column as any);
        const i = series.indexOf(s);
        if (i >= 0) series.splice(i, 1);
        seriesPane.delete(s);
        return;
      }
      // A removed series takes its primitives with it (they are re-attached to
      // the series built in its place; the old copies must not paint twice).
      const attached = (s as any).__primitives as Set<ISeriesPrimitive<any>> | undefined;
      if (attached) {
        for (const primitive of attached) {
          primitive.detached?.();
          host.remove(primitive);
        }
        attached.clear();
      }
      baseRemoveSeries(s as any);
      const i = series.indexOf(s);
      if (i >= 0) series.splice(i, 1);
      seriesPane.delete(s);
    },
    remove: () => {
      clicks.clear();
      dblClicks.clear();
      crosshairHandlers.clear();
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
    subscribeCrosshairMove(handler: (param: MouseEventParams<base.Time>) => void) {
      crosshairHandlers.add(handler);
    },
    unsubscribeCrosshairMove(handler: (param: MouseEventParams<base.Time>) => void) {
      crosshairHandlers.delete(handler);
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
