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
import type { PluginCommand, PluginCtx } from "@ferrochart/core";
import { gridDash, priceTicks, type GridDash } from "./grid";
import { pinnedAxisPlates, stackedPlateTops } from "./axis-plates";
import { priceAxisArea, priceOfY, priceSamples, timeAxisArea, yOfPrice, type PriceSample, type Rect } from "./pane-geometry";
import { priceLinePlate } from "./price-line-label";
import { chooseAxisTicks, tickMarkTypeOfWeight, unitAt } from "./time-ticks";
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

/** Smallest bar spacing the app measures with, when the time scale options are
 *  read back (the chart library's default). FerroChart has no such option. */
const MIN_BAR_SPACING = 0.5;

/** A LineStyle (library numbers) as a canvas dash pattern. */
function crosshairDash(style: unknown): number[] {
  switch (Number(style)) {
    case 1: return [1, 1];
    case 2: return [4, 4];
    case 3: return [8, 8];
    case 4: return [1, 3];
    default: return [];
  }
}

/** Text colour for a coloured plate (the crosshair's time label). */
function textOnColor(color: string): string {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(color.trim());
  let r = 0, g = 0, b = 0;
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].replace(/./g, (c) => c + c) : hex[1];
    r = parseInt(h.slice(0, 2), 16); g = parseInt(h.slice(2, 4), 16); b = parseInt(h.slice(4, 6), 16);
  } else if (rgb) {
    r = Number(rgb[1]); g = Number(rgb[2]); b = Number(rgb[3]);
  }
  return 0.199 * r + 0.687 * g + 0.114 * b < 150 ? "#ffffff" : "#000000";
}

/** True for a colour with no visible fill (`transparent`, `rgba(…, 0)`, `#rrggbb00`). */
function isTransparent(color: string | null | undefined): boolean {
  if (!color) return true;
  const c = color.trim().toLowerCase();
  if (c === "transparent" || c === "none") return true;
  const rgb = /^rgba?\([^)]*,\s*[^,)]*\s*,\s*[^,)]*\s*,\s*([\d.]+)\s*\)$/.exec(c);
  if (rgb) return Number(rgb[1]) === 0;
  const hex = /^#[0-9a-f]{8}$/i.exec(c);
  return !!hex && hex[0].slice(7, 9) === "00";
}

/** The first opaque colour behind `el` (FerroChart paints transparent as black). */
function opaqueBehind(el: Element): string | null {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const c = getComputedStyle(node).backgroundColor;
    if (!isTransparent(c)) return c;
  }
  return null;
}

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
  /** Draw the line itself; false keeps only the axis plate. */
  lineVisible?: boolean;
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
  /** Empty every series on the chart (FerroChart drops old time-axis points only when none has data). */
  clearAllSeriesData(): void;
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
  /** Pane the custom series draws in, and its live resolver after a pane is removed. */
  pane: number;
  paneAt?: () => number;
  /** The legend's eye toggle; a hidden custom series keeps its rows but draws nothing. */
  visible: boolean;
  /** The API the app holds, for crosshair `seriesData`. */
  api: ISeriesApi<"Custom"> | null;
};

/** A primitive and the pane it draws in (series panes differ; the resolver
 *  follows a pane renumbered by a removal). */
type PrimitiveEntry = { primitive: ISeriesPrimitive<any>; pane: number; paneAt?: () => number };

/**
 * One overlay canvas per chart, drawn inside FerroChart's layer plugin: every
 * primitive's `updateAllViews`, then its pane views, every frame.
 */
class ChartHost {
  private readonly canvas = document.createElement("canvas");
  private readonly ctx: CanvasRenderingContext2D;
  /** The time-axis strip, drawn above FerroChart's canvas and below the overlay. */
  private readonly axisCanvas = document.createElement("canvas");
  private readonly axisCtx: CanvasRenderingContext2D;
  /** FerroChart's own canvas, which the adapter narrows to leave a price gutter. */
  private readonly chartCanvas: HTMLCanvasElement | null;
  private gutter = 0;
  /** Width the chart canvas was last resized to, CSS px (null: the element's). */
  private cssWidth: number | null = null;
  /** One overlay layer per FerroChart pane (pane id → layer id). */
  private readonly layers = new Map<number, number>();
  /** One background grid layer per FerroChart pane (pane id → layer id). */
  private readonly gridLayers = new Map<number, number>();
  /** The app's grid options (FerroChart's own grid is solid only). */
  private grid = {
    vert: { visible: true, color: undefined as string | undefined, style: "solid" as GridDash },
    horz: { visible: true, color: undefined as string | undefined, style: "solid" as GridDash },
    fontSize: 11,
  };
  /** Times (UTC ms) of the time-axis ticks: the vertical grid lines sit on them. */
  private gridTimes: number[] = [];
  /** Theme grid colour, for a grid that gives visibility/style without a colour. */
  private defaultGridColor = "#2e2e2e";
  /** Pane id â†’ index, read outside a frame (the build callback may not ask FerroChart). */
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
  /** The first opaque background behind the chart (the transparent chart's page). */
  private backgroundCache: { at: number; color: string | null } | null = null;

  /** The visible bars' times (logical index `axisTimes.from` first), for the tick labels. */
  private axisTimes: { from: number; times: number[] } = { from: 0, times: [] };
  /** Every bar's time (absolute index `from` first), for the calls a frame may not make. */
  private allTimes: { from: number; times: number[] } = { from: 0, times: [] };
  /** First, middle and last time of `allTimes`, to notice a new symbol with the same range. */
  private allFirst: number | null = null;
  private allMid: number | null = null;
  private allLast: number | null = null;
  /** Where the time-axis strip is, from the last frame. */
  private axisStrip: { y: number; height: number } | null = null;
  /** The axis behaviour the app passed to `createChartEx` (its zone weights). */
  private axisBehavior: unknown = null;
  /** The chart options, read again after each applyOptions (the app's formatters). */
  private optionsSource: (() => Record<string, any>) | null = null;
  private axisFrame: number | null = null;
  /** The crosshair's time label (time in seconds, x/y in CSS px), from the last move. */
  private crosshairAt: { time: number; x: number; y: number | null } | null = null;
  /** A crosshair pinned by `setCrosshairPosition` (a synced chart, a report hover). */
  private pinned: { time: number; price: number; pane: number } | null = null;
  private rangeListener: (() => void) | null = null;


  constructor(
    private readonly el: HTMLElement,
    readonly chart: IChartApi,
  ) {
    if (getComputedStyle(el).position === "static") el.style.position = "relative";
    this.chartCanvas = el.querySelector("canvas");
    Object.assign(this.axisCanvas.style, {
      position: "absolute",
      left: "0",
      bottom: "0",
      pointerEvents: "none",
      display: "none",
      width: "100%",
      height: "20px",
    });
    Object.assign(this.canvas.style, {
      position: "absolute",
      inset: "0",
      pointerEvents: "none",
      display: "block",
      width: "100%",
      height: "100%",
    });
    // The axis strip sits above FerroChart's canvas (whose own labels it covers)
    // and below the overlay, so the app's axis pane views draw over it.
    el.append(this.axisCanvas, this.canvas);
    this.ctx = this.canvas.getContext("2d")!;
    this.axisCtx = this.axisCanvas.getContext("2d")!;
    void chart.whenReady().then(() => this.register());
    void chart.whenReady().then(() => {
      const color = chart.ferrochart?.options().theme.grid;
      if (typeof color === "string" && color) {
        this.defaultGridColor = color;
        this.invalidate();
      }
    });
  }

  /** The app's grid options (lightweight-charts shape): visibility, colour and line style per direction. */
  setGridConfig(grid: unknown, fontSize?: unknown): boolean {
    const g = (grid && typeof grid === "object" ? grid : {}) as Record<string, any>;
    const prev = this.grid;
    const line = (p: typeof prev.vert, next: any) => ({
      visible: next?.visible !== undefined ? !!next.visible : p.visible,
      color: typeof next?.color === "string" ? next.color : p.color,
      style: next?.style !== undefined ? gridDash(next.style) : p.style,
    });
    const vert = line(prev.vert, g.vertLines);
    const horz = line(prev.horz, g.horzLines);
    const size = typeof fontSize === "number" && fontSize > 0 ? fontSize : prev.fontSize;
    const changed =
      vert.visible !== prev.vert.visible ||
      vert.color !== prev.vert.color ||
      vert.style !== prev.vert.style ||
      horz.visible !== prev.horz.visible ||
      horz.color !== prev.horz.color ||
      horz.style !== prev.horz.style ||
      size !== prev.fontSize;
    this.grid = { vert, horz, fontSize: size };
    return changed;
  }

  /** The grid lines of one pane, drawn by a background layer plugin under the series. */
  private gridCommands(ctx: PluginCtx, paneIndex: number): PluginCommand[] {
    const { vert, horz, fontSize } = this.grid;
    const out: PluginCommand[] = [];
    const { x, y, width, height } = ctx.rect;
    const right = x + width;
    const bottom = y + height;
    if (vert.visible && this.gridTimes.length) {
      const color = vert.color ?? this.defaultGridColor;
      for (const ms of this.gridTimes) {
        const gx = ctx.timeToX(ms);
        if (gx === null || gx < x || gx > right) continue;
        const px = Math.floor(gx) + 0.5;
        out.push({ type: "line", x1: px, y1: y, x2: px, y2: bottom, color, width: 1, dash: vert.style });
      }
    }
    if (horz.visible) {
      const pTop = ctx.yToPrice(y);
      const pBottom = ctx.yToPrice(bottom);
      if (pTop != null && pBottom != null && Number.isFinite(pTop) && Number.isFinite(pBottom)) {
        const lo = Math.min(pTop, pBottom);
        const hi = Math.max(pTop, pBottom);
        const log = this.scaleOptions.get(paneIndex)?.mode === 1;
        const color = horz.color ?? this.defaultGridColor;
        for (const p of priceTicks(lo, hi, height, fontSize * 2.5, log)) {
          const gy = ctx.priceToY(p);
          if (gy === null) continue;
          const py = Math.floor(gy) + 0.5;
          if (py > y && py < bottom)
            out.push({ type: "line", x1: x, y1: py, x2: right, y2: py, color, width: 1, dash: horz.style });
        }
      }
    }
    return out;
  }

  /** The app's options, read back by `readOptions` (its formatters live there). */
  setOptionsSource(source: () => Record<string, any>): void {
    this.optionsSource = source;
  }

  /** The horizontal scale behaviour the app passed to `createChartEx`. */
  setTimeBehavior(behavior: unknown): void {
    this.axisBehavior = behavior;
  }

  /** The crosshair's time and x/y (seconds, CSS px), from a crosshair move; null leaves. */
  setCrosshair(time: number | null, x: number | null, y: number | null): void {
    const next =
      time !== null && x !== null && Number.isFinite(time) && Number.isFinite(x)
        ? { time, x, y: y !== null && Number.isFinite(y) ? y : null }
        : null;
    if (next === this.crosshairAt) return;
    if (next && this.crosshairAt && next.time === this.crosshairAt.time && next.x === this.crosshairAt.x) {
      // Same column: only the price row moved, and only the pinned label's
      // own-row check reads y (the time strip stays as it is).
      this.crosshairAt.y = next.y;
      return;
    }
    this.crosshairAt = next;
    this.scheduleAxisDraw();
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
    this.applyGutter();
    this.invalidate();
  }

  /** The chart canvas was resized; keep the gutter the app's labels need. */
  setCanvasWidth(width: number): void {
    if (!Number.isFinite(width) || width <= 0) return;
    this.cssWidth = width;
    this.applyGutter();
  }

  /** Narrows FerroChart's canvas by the gutter (its own width is kept otherwise). */
  private applyGutter(): void {
    if (!this.chartCanvas || !this.gutter) return;
    const width = Math.max(0, (this.cssWidth ?? this.el.clientWidth) - this.gutter);
    this.chartCanvas.style.width = `${width}px`;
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

  /** Index of a FerroChart pane id from the last layer pass (safe inside a build). */
  paneIndexOf(id: number): number | undefined {
    return this.paneOrder.get(id);
  }

  /** The pane under a chart-element y, from the last frame. */
  paneAtY(y: number): number | null {
    for (const [index, r] of this.paneRects) {
      if (y >= r.y && y < r.y + r.height) return index;
    }
    return null;
  }

  /** The pane an overlay entry belongs to now (its cached index if the chart is busy). */
  paneOfEntry(entry: { pane: number; paneAt?: () => number }): number {
    try {
      return entry.paneAt?.() ?? entry.pane;
    } catch {
      return entry.pane;
    }
  }

  /** What a primitive in `pane` has under a pane point (pane-local hit test). */
  hitTest(x: number, y: number, pane: number): PrimitiveHoveredItem | null {
    const r = this.paneRects.get(pane);
    if (!r) return null;
    for (const entry of [...this.primitives].reverse()) {
      if (this.paneOfEntry(entry) !== pane) continue;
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

  add(primitive: ISeriesPrimitive<any>, pane: number | (() => number) = 0): void {
    let at = 0;
    try {
      at = typeof pane === "function" ? pane() : pane;
    } catch {
      at = 0;
    }
    if (this.primitives.some((p) => p.primitive === primitive && this.paneOfEntry(p) === at)) return;
    this.primitives.push({ primitive, pane: at, paneAt: typeof pane === "function" ? pane : undefined });
    this.invalidate();
  }

  remove(primitive: ISeriesPrimitive<any>, pane?: number | (() => number)): void {
    const at = typeof pane === "function" ? pane() : pane;
    this.primitives = this.primitives.filter(
      (p) => p.primitive !== primitive || (at !== undefined && this.paneOfEntry(p) !== at),
    );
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

  /** The app changed options; redraw the time-axis strip on the next frame. */
  axisChanged(): void {
    this.scheduleAxisDraw();
  }

  /** Pins the crosshair at a time and price (the library's setCrosshairPosition). */
  setPinned(time: number, price: number, pane: number): void {
    this.pinned = { time, price, pane };
    this.invalidate();
  }

  clearPinned(): void {
    if (!this.pinned) return;
    this.pinned = null;
    this.invalidate();
  }

  /** The axis weights the app's horizontal scale behaviour writes (or UTC). */
  private axisWeights(times: readonly number[]): number[] {
    if (!times.length) return [];
    const points = times.map((t) => ({ timeWeight: 0, originalTime: t }));
    const behavior = this.axisBehavior as { fillWeightsForPoints?: (p: unknown[], start: number) => void } | null;
    if (behavior && typeof behavior.fillWeightsForPoints === "function") {
      try {
        behavior.fillWeightsForPoints(points, 0);
        if (points.some((p) => p.timeWeight > 0)) return points.map((p) => p.timeWeight);
      } catch {
        // A behaviour that needs more than times: fall back to UTC units.
      }
    }
    const out = new Array<number>(times.length).fill(0);
    for (let i = 1; i < times.length; i++) {
      if (!Number.isFinite(times[i - 1]) || !Number.isFinite(times[i])) continue;
      const unit = unitAt(times[i - 1] * 1000, times[i] * 1000);
      out[i] = unit === "year" ? 70 : unit === "month" ? 60 : unit === "day" ? 50 : unit === "hour" ? 30 : unit === "minute" ? 20 : 0;
    }
    return out;
  }

  /** Redraws the time-axis strip on the next animation frame (cheap; no primitives). */
  private scheduleAxisDraw(): void {
    if (this.axisFrame !== null || typeof requestAnimationFrame === "undefined") return;
    this.axisFrame = requestAnimationFrame(() => {
      this.axisFrame = null;
      this.drawAxis();
    });
  }

  /** The first opaque background behind the chart (cached: the crosshair moves often). */
  private backgroundBehind(): string | null {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (this.backgroundCache && now - this.backgroundCache.at < 1000) return this.backgroundCache.color;
    const color = opaqueBehind(this.el);
    this.backgroundCache = { at: now, color };
    return color;
  }

  /**
   * The app's own time axis: FerroChart has no formatter hook, so its labels
   * are covered and the app's `tickMarkFormatter` (zone, language, format)
   * draws the ticks, with `localization.timeFormatter` for the crosshair label.
   */
  private drawAxis(): void {
    const options = this.optionsSource?.() ?? {};
    const timeScale = options.timeScale ?? {};
    const tickFormat = timeScale.tickMarkFormatter as ((t: unknown, type: number) => string) | undefined;
    const timeFormat = options.localization?.timeFormatter as ((t: unknown) => string) | undefined;
    const strip = this.axisStrip;
    if (timeScale.visible === false || !strip || strip.height <= 0 || (!tickFormat && !timeFormat)) {
      this.axisCanvas.style.display = "none";
      return;
    }
    const background = options.layout?.background ?? {};
    const raw = background.type === "gradient" ? background.topColor : background.color;
    // A transparent chart background (the report charts) sits on the page:
    // cover FerroChart's labels with the page colour behind the chart instead.
    const base = isTransparent(raw) ? this.backgroundBehind() : raw;
    if (!base) {
      this.axisCanvas.style.display = "none";
      return;
    }
    const width = this.el.clientWidth;
    const height = Math.max(1, Math.round(strip.height));
    const dpr = window.devicePixelRatio || 1;
    this.axisCanvas.style.display = "block";
    this.axisCanvas.style.top = `${Math.round(strip.y)}px`;
    this.axisCanvas.style.height = `${height}px`;
    if (this.axisCanvas.width !== Math.round(width * dpr) || this.axisCanvas.height !== Math.round(height * dpr)) {
      this.axisCanvas.width = Math.round(width * dpr);
      this.axisCanvas.height = Math.round(height * dpr);
    }
    const ctx = this.axisCtx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (background.type === "gradient") {
      const g = ctx.createLinearGradient(0, -strip.y, 0, this.el.clientHeight - strip.y);
      g.addColorStop(0, background.topColor ?? base);
      g.addColorStop(1, background.bottomColor ?? base);
      ctx.fillStyle = g;
    } else {
      ctx.fillStyle = base;
    }
    ctx.fillRect(0, 0, width, height);
    if (timeScale.borderColor) {
      ctx.fillStyle = timeScale.borderColor;
      ctx.fillRect(0, 0, width, 1);
    }

    const fontSize = Number.isFinite(options.layout?.fontSize) ? Number(options.layout.fontSize) : 12;
    const family = options.layout?.fontFamily || "sans-serif";
    ctx.font = `${fontSize}px ${family}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = options.layout?.textColor ?? "#b8b8b8";

    const rect = this.paneRect(Math.max(0, this.paneCount - 1));
    const left = rect?.x ?? 0;
    const right = rect ? rect.x + rect.width : width;
    const { from, times } = this.axisTimes;
    const weights = this.axisWeights(times);
    // The library's own tick kinds: a second bar reads as a time with seconds
    // when the axis shows them, any intraday weight as a time when it shows
    // times and as a day otherwise. The weights alone cannot tell a second from
    // a minute, so the axis options decide.
    const timeVisible = timeScale.timeVisible === true;
    const secondsVisible = timeScale.secondsVisible === true;
    const types = weights.map((w) => tickMarkTypeOfWeight(w, timeVisible, secondsVisible));
    const texts = new Map<number, string>();
    const textAt = (index: number): string => {
      const type = types[index] ?? 2;
      const key = index * 8 + type;
      const cached = texts.get(key);
      if (cached !== undefined) return cached;
      const text = String(tickFormat?.(times[index], type) ?? "");
      texts.set(key, text);
      return text;
    };
    const xOf = (index: number): number | null => {
      const x = this.chart.timeScale().logicalToCoordinate(from + index);
      return x === null ? null : (x as number);
    };
    let ticks: ReturnType<typeof chooseAxisTicks> = [];
    if (typeof tickFormat === "function" && times.length > 1) {
      const maxTicks = Math.max(2, Math.min(8, Math.floor((right - left) / 80)));
      ticks = chooseAxisTicks(times, weights, {
        maxTicks,
        gap: 8,
        xOf,
        widthOf: (index) => ctx.measureText(textAt(index)).width,
        left,
        right,
      });
      const y = height / 2;
      for (const tick of ticks) {
        const text = textAt(tick.index);
        const x = xOf(tick.index);
        if (!text || x === null) continue;
        ctx.fillText(text, x, y);
      }
    }
    // The vertical grid lines sit under the time labels drawn above.
    const gridTimes = ticks.map((t) => times[t.index] * 1000);
    if (gridTimes.length !== this.gridTimes.length || gridTimes.some((t, i) => t !== this.gridTimes[i])) {
      this.gridTimes = gridTimes;
      this.invalidate();
    }

    const at = this.pinned
      ? (() => {
          const time = this.pinned!.time;
          let x = this.chart.timeScale().timeToCoordinate(time as base.Time);
          if (x === null) {
            const index = this.chart.timeScale().timeToIndex?.(time as base.Time, true);
            if (index !== null && index !== undefined) x = this.chart.timeScale().logicalToCoordinate(index);
          }
          return x === null ? null : { time, x: x as number };
        })()
      : this.crosshairAt;
    // Hiding the vertical crosshair (over a lollipop) hides its time label too,
    // and so does the lock's labelVisible:false and the hidden crosshair mode;
    // a pinned crosshair is the app's own and keeps its label.
    const vert = options.crosshair?.vertLine ?? {};
    const labelShown =
      !!this.pinned ||
      (vert.visible !== false && vert.labelVisible !== false && options.crosshair?.mode !== CrosshairMode.Hidden);
    if (at && labelShown && typeof timeFormat === "function" && at.x >= left && at.x <= right) {
      const text = String(timeFormat(at.time));
      const bw = ctx.measureText(text).width + 12;
      const bh = Math.max(12, height - 4);
      const bx = Math.max(left, Math.min(right - bw, at.x - bw / 2));
      const bg = options.crosshair?.vertLine?.labelBackgroundColor ?? "#363a45";
      ctx.fillStyle = bg;
      ctx.fillRect(bx, (height - bh) / 2, bw, bh);
      ctx.fillStyle = textOnColor(bg);
      ctx.fillText(text, bx + bw / 2, height / 2);
    }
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
    for (const layer of this.gridLayers.values()) this.chart.ferrochart?.invalidateLayer(layer);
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
      this.spacing = Math.max(0.01, fc.barSpacing);
      for (const entry of this.customs) {
        const first = entry.rows[0];
        entry.off = first ? fc.indexOfTime(first.time * 1000) ?? 0 : 0;
      }
      this.refreshAllTimes();
      this.refreshAxisTimes();
    } catch {
      // Busy: keep the previous frame's geometry.
    }
  }

  /** The visible bars' times (logical indices), read outside a frame for the axis. */
  private refreshAxisTimes(): void {
    const fc = this.chart.ferrochart;
    if (!fc) return;
    try {
      const data = fc.dataRange();
      if (!data) {
        this.axisTimes = { from: 0, times: [] };
        return;
      }
      const view = fc.visibleLogicalRange();
      const lo = Math.max(data.from, Math.floor(view.from) - 2);
      // Size the window by what the plot can show, not by a fixed bar count:
      // a month of 1-minute bars must still get its dates.
      const maxBars = Math.max(64, Math.min(50000, Math.ceil((this.el.clientWidth || 800) / Math.max(MIN_BAR_SPACING, fc.barSpacing ?? 6)) + 4));
      const hi = Math.min(data.to, Math.ceil(view.to) + 2, lo + maxBars);
      const times: number[] = [];
      if (hi >= lo) {
        for (let i = lo; i <= hi; i++) {
          const ms = fc.timeAtIndex(i);
          times.push(ms !== null && Number.isFinite(ms) ? ms / 1000 : NaN);
        }
      }
      this.axisTimes = { from: lo - data.from, times };
    } catch {
      // Busy: keep the previous times.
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

  /** Every bar's time (UTC seconds), rebuilt only when the data range moves. */
  private refreshAllTimes(): void {
    const fc = this.chart.ferrochart;
    if (!fc) return;
    try {
      const data = fc.dataRange();
      if (!data) {
        this.allTimes = { from: 0, times: [] };
        this.allFirst = null;
        this.allMid = null;
        this.allLast = null;
        return;
      }
      const want = data.to - data.from + 1;
      const firstMs = fc.timeAtIndex(data.from);
      const midMs = fc.timeAtIndex(Math.floor((data.from + data.to) / 2));
      const lastMs = fc.timeAtIndex(data.to);
      const first = firstMs !== null && Number.isFinite(firstMs) ? firstMs : null;
      const mid = midMs !== null && Number.isFinite(midMs) ? midMs : null;
      const last = lastMs !== null && Number.isFinite(lastMs) ? lastMs : null;
      const appended =
        this.allTimes.from === data.from &&
        this.allFirst === first &&
        this.allTimes.times.length < want;
      if (appended) {
        for (let i = data.from + this.allTimes.times.length; i <= data.to; i++) {
          const ms = fc.timeAtIndex(i);
          this.allTimes.times.push(ms !== null && Number.isFinite(ms) ? ms / 1000 : NaN);
        }
        this.allLast = last;
        return;
      }
      if (
        this.allTimes.from === data.from &&
        this.allTimes.times.length === want &&
        this.allFirst === first &&
        this.allMid === mid &&
        this.allLast === last
      ) {
        return;
      }
      const times: number[] = [];
      for (let i = data.from; i <= data.to; i++) {
        const ms = fc.timeAtIndex(i);
        times.push(ms !== null && Number.isFinite(ms) ? ms / 1000 : NaN);
      }
      this.allTimes = { from: data.from, times };
      this.allFirst = first;
      this.allMid = mid;
      this.allLast = last;
    } catch {
      // Busy: keep the previous index.
    }
  }

  /** Time (UTC seconds) of a logical index (relative to the first bar), or
   *  null outside the data. The frame-safe index answers inside a build. */
  timeAtLogical(logical: number): number | null {
    const i = Math.round(logical);
    const t = i >= 0 && i < this.allTimes.times.length ? this.allTimes.times[i] : null;
    return t !== null && Number.isFinite(t) ? t : null;
  }

  /** Logical index (relative to the first bar) of a time from the full index,
   *  exact or nearest: a frame may not ask FerroChart. */
  cachedTimeIndex(sec: number, findNearest?: boolean): number | null {
    const { times } = this.allTimes;
    if (!times.length) return null;
    let lo = 0;
    let hi = times.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (!Number.isFinite(times[mid]) || times[mid] < sec) lo = mid + 1;
      else hi = mid;
    }
    if (lo < times.length && times[lo] === sec) return lo;
    // A gap (NaN) can push the crossing past the bar that holds `sec`.
    let before = lo - 1;
    while (before >= 0 && !Number.isFinite(times[before])) before--;
    if (before >= 0 && times[before] === sec) return before;
    if (!findNearest) return null;
    // The library's `timeToIndex(t, true)` is the first bar at or after `t`
    // (the last one past the data), not the closer of the two.
    let right = lo;
    while (right < times.length && !Number.isFinite(times[right])) right++;
    if (right < times.length) return right;
    let left = lo - 1;
    while (left >= 0 && !Number.isFinite(times[left])) left--;
    return left >= 0 ? left : null;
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
    if (this.axisFrame !== null) cancelAnimationFrame(this.axisFrame);
    this.axisFrame = null;
    const fc = this.chart.ferrochart;
    if (fc && this.rangeListener) {
      try { fc.off("visibleRangeChanged", this.rangeListener); } catch { /* chart already gone */ }
      this.rangeListener = null;
    }
    this.canvas.remove();
    this.axisCanvas.remove();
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
      const base = this.el.getBoundingClientRect();
      for (const canvas of Array.from(this.el.querySelectorAll("canvas"))) {
        const r = canvas.getBoundingClientRect();
        if (!(r.width > 0 && r.height > 0)) continue;
        ctx.drawImage(
          canvas,
          Math.round((r.left - base.left) * dpr),
          Math.round((r.top - base.top) * dpr),
          Math.round(r.width * dpr),
          Math.round(r.height * dpr),
        );
      }
    }
    return out;
  }

  private register(attempt = 0): void {
    if (!this.ensureLayers()) {
      if (attempt < 120) requestAnimationFrame(() => this.register(attempt + 1));
      return;
    }
    // FerroChart's own pan/zoom changes the visible bars without going through
    // `invalidate`: keep the axis times and labels current.
    const fc = this.chart.ferrochart;
    if (fc && !this.rangeListener) {
      this.rangeListener = () => {
        this.refreshGeometry();
        this.scheduleAxisDraw();
      };
      try { fc.on("visibleRangeChanged", this.rangeListener); } catch { /* no events */ }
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
    for (const [id, layer] of [...this.gridLayers]) {
      if (ids.includes(id)) continue;
      try { fc.removeLayer(layer); } catch { /* pane already gone */ }
      this.gridLayers.delete(id);
    }
    for (const id of ids) {
      if (!this.gridLayers.has(id)) {
        this.gridLayers.set(id, fc.addLayer({
          position: "background",
          pane: id,
          build: (ctx) => this.gridCommands(ctx, this.paneOrder.get(id) ?? -1),
        }));
      }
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
      const bottom = rect.y + rect.height;
      if (bottom >= this.plotHeight()) {
        this.axisStrip = { y: bottom, height: Math.max(0, this.el.clientHeight - bottom) };
        this.scheduleAxisDraw();
      }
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
    const panePrimitives = this.primitives.filter((entry) => this.paneOfEntry(entry) === paneIndex);
    for (const entry of panePrimitives) entry.primitive.updateAllViews?.();
    const drawPaneViews = (z: PrimitivePaneViewZOrder) => {
      for (const entry of panePrimitives) {
        for (const view of entry.primitive.paneViews?.() ?? []) {
          if ((view.zOrder?.() ?? "normal") !== z) continue;
          view.renderer()?.draw(target as unknown as CanvasRenderingTarget2D);
        }
      }
    };
    // The bottom views (session tints, the replay watermark) go first; the
    // custom series is the chart's series, so it draws over them and under the
    // normal and top views.
    drawPaneViews("bottom");

    for (const entry of panePrimitives) {
      for (const view of entry.primitive.priceAxisPaneViews?.() ?? []) {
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
        const back = (typeof view.backColor === "function" ? view.backColor() : view.backColor) ?? "";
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
    // Clip to this pane's plot: the overlay canvas spans the whole chart element
    // (including the price-label gutter), so the one-bar margin the views get
    // past the right edge would paint over the price axis.
    this.ctx.save();
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, Math.round(ctx.rect.y * dpr));
    this.ctx.beginPath();
    this.ctx.rect(0, 0, ctx.rect.width, ctx.rect.height);
    this.ctx.clip();
    for (const entry of [...this.customs]) {
      if (!entry.visible || this.paneOfEntry(entry) !== paneIndex) continue;
      const rows = entry.rows;
      if (!rows.length) continue;
      // Only the frame context may be used here (the chart API is busy): the
      // bar x and spacing come from it, the visible slice from them. `time` is
      // the logical index (0-based), as the old library gave custom views.
      const left = ctx.rect.x;
      const right = left + ctx.rect.width;
      // A custom series may use index slots (0, 1, 2 …; report histograms) that
      // FerroChart does not map: place the unmapped ones from the mapped bars,
      // or across the plot when none is mapped.
      const mapped = rows.map((row) => ctx.timeToX(row.time * 1000));
      let space = this.spacing;
      let base: number | null = null;
      const anchor = mapped.findIndex((x) => x !== null);
      if (anchor >= 0) {
        for (let i = 1; i < mapped.length; i++) {
          if (mapped[i] === null || mapped[i - 1] === null) continue;
          const delta = mapped[i]! - mapped[i - 1]!;
          if (delta > 0.01) { space = delta; break; }
        }
        base = mapped[anchor]! - anchor * space;
      } else if (!rows.every((row, i) => row.time === i)) {
        continue;
      }
      const xs = base !== null
        ? mapped.map((x, i) => x ?? base! + i * space)
        : rows.map((_, i) => left + (i + 0.5) * ((right - left) / rows.length));
      if (base === null) space = (right - left) / rows.length;
      for (let i = 1; i < xs.length; i++) {
        const delta = Math.abs(xs[i] - xs[0]) / i;
        if (delta > 0.01) {
          this.spacing = delta;
          break;
        }
      }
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
    this.ctx.restore();
    drawPaneViews("normal");
    drawPaneViews("top");

    // A crosshair pinned by `setCrosshairPosition` (crosshair sync, report
    // hovers): the same lines the library draws, without a pointer event.
    const pinned = this.pinned;
    if (pinned) {
      const cross = (this.optionsSource?.() ?? {}).crosshair ?? {};
      const x = ctx.timeToX(pinned.time * 1000);
      if (x !== null) {
        const line = cross.vertLine ?? {};
        const color = line.color ?? "#9598a1";
        const width = Math.max(1, Math.min(4, Number(line.width ?? 1)));
        const dash = crosshairDash(line.style);
        target.useMediaCoordinateSpace(({ context, mediaSize }) => {
          context.save();
          context.strokeStyle = color;
          context.lineWidth = width;
          context.setLineDash(dash);
          const lx = Math.round(x - ctx.rect.x) + 0.5;
          context.beginPath();
          context.moveTo(lx, 0);
          context.lineTo(lx, mediaSize.height);
          context.stroke();
          context.restore();
        });
      }
      if (pinned.pane === paneIndex) {
        const y = ctx.priceToY(pinned.price);
        if (y !== null) {
          const line = cross.horzLine ?? {};
          const color = line.color ?? "#9598a1";
          const width = Math.max(1, Math.min(4, Number(line.width ?? 1)));
          const dash = crosshairDash(line.style);
          target.useMediaCoordinateSpace(({ context, mediaSize }) => {
            context.save();
            context.strokeStyle = color;
            context.lineWidth = width;
            context.setLineDash(dash);
            const ly = Math.round(y - ctx.rect.y) + 0.5;
            context.beginPath();
            context.moveTo(0, ly);
            context.lineTo(mediaSize.width, ly);
            context.stroke();
            context.restore();
          });
          // The price-axis label the library shows for a pinned crosshair:
          // the pointer is usually elsewhere, so FerroChart draws none. When it
          // is on this chart at the same row (a live update re-pinning under the
          // pointer, live.ts), FerroChart draws its own label there: skip ours.
          const pointerLabel =
            this.crosshairAt !== null &&
            this.crosshairAt.y !== null &&
            cross.mode !== CrosshairMode.Hidden &&
            Math.abs(this.crosshairAt.y - y) < 2;
          if (axisDraw && !pointerLabel && line.visible !== false && line.labelVisible !== false) {
            let text: string;
            try {
              text = ctx.formatPrice(pinned.price);
            } catch {
              text = String(pinned.price);
            }
            const options = this.optionsSource?.() ?? {};
            const fontSize = Number.isFinite(options.layout?.fontSize) ? Number(options.layout.fontSize) : 12;
            const family = options.layout?.fontFamily || "sans-serif";
            const bg = line.labelBackgroundColor ?? "#363a45";
            const fg = textOnColor(bg);
            axisDraw.useMediaCoordinateSpace(({ context, mediaSize }) => {
              const plate = Math.min(mediaSize.height, Math.max(16, fontSize + 6));
              const top = Math.max(0, Math.min(mediaSize.height - plate, y - ctx.rect.y - plate / 2));
              context.save();
              context.fillStyle = bg;
              context.fillRect(0, top, mediaSize.width, plate);
              context.fillStyle = fg;
              context.font = `${fontSize}px ${family}`;
              context.textAlign = "center";
              context.textBaseline = "middle";
              context.fillText(text, mediaSize.width / 2, top + plate / 2 + 0.5);
              context.restore();
            });
          }
        }
      }
    }

    // Time-axis views belong to the shared strip below the bottom pane. Draw
    // every pane's once, with that strip's own origin and size.
    if (paneIndex === this.paneCount - 1) {
      const strip = timeAxisArea(ctx.rect, height);
      if (strip) {
        // The strip is outside every pane's band: clear it here so a label
        // that moved or went away does not stay painted.
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.clearRect(0, Math.floor(strip.y * dpr), this.canvas.width, Math.ceil(strip.height * dpr));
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
  /** Which price axes the app has visible (`options()` gives the merged ones). */
  const sides = () => {
    const o = chart.options() as { leftPriceScale?: { visible?: boolean }; rightPriceScale?: { visible?: boolean } };
    return { left: o.leftPriceScale?.visible === true, right: o.rightPriceScale?.visible !== false };
  };
  return Object.assign(scale, {
    // The library answers 0 for a side whose scale is hidden, which the app
    // relies on to place the legend, hit-test the axes and offset the pointer.
    // FerroChart draws one axis (on the right) for the whole chart; a left
    // placement keeps it there, so both sides may report the same width.
    width() {
      const w = host.priceScaleWidth();
      if (id === "left") return sides().left ? w : 0;
      if (id === "right") return sides().right ? w : 0;
      return w;
    },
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

/**
 * Decimals of the app's price format: a custom formatter plus `minMove` gives
 * FerroChart only `minMove`'s decimals (it reads `precision`); null when it
 * should pick its own.
 */
function pricePrecisionOf(pf: PriceFormat | undefined): number | null {
  if (!pf) return null;
  if (typeof pf.precision === "number") return pf.precision;
  if (pf.type !== "custom") return null;
  const move = pf.minMove;
  if (typeof move !== "number" || !(move > 0) || !Number.isFinite(move)) return null;
  let digits = 0;
  while (digits < 12 && Math.abs(Math.round(move * 10 ** digits) / 10 ** digits - move) > Math.abs(move) * 1e-9) digits++;
  return digits;
}

/**
 * The app's price format is a custom formatter plus `minMove`; FerroChart only
 * reads `precision`, so a type-axis would guess its decimals. Pass the tick
 * size's decimals through (the formatter stays, for the app's own labels).
 */
function withPricePrecision(options: SeriesOptions | undefined): SeriesOptions | undefined {
  const pf = options?.priceFormat as PriceFormat | undefined;
  if (!pf || pf.type !== "custom" || typeof pf.precision === "number") return options;
  const digits = pricePrecisionOf(pf);
  if (digits === null) return options;
  return { ...options, priceFormat: { ...pf, precision: digits } } as SeriesOptions;
}

/**
 * What FerroChart keeps of a price line. Its own axis label (the value in the
 * line's colour) and its `title` (plain text over the plot) would double the
 * adapter's plates, so they go; a line the app hides keeps no body.
 */
function ferroPriceLine(options: Partial<PriceLineOptions>): base.PriceLineOptions {
  return {
    ...options,
    axisLabelVisible: false,
    title: "",
    ...(options.lineVisible === false ? { color: "transparent" } : {}),
  } as base.PriceLineOptions;
}

/**
 * The plates of price lines, drawn as the previous library drew them: the title
 * in a small plate at the plot's right edge, the value in the plate that starts
 * at the axis' plot side, both in the line's label colours. Plates at close
 * prices (bid and ask) slide apart rather than cover each other. `lines` is
 * read live, so `applyOptions` needs no bookkeeping. Used by the extended
 * series and by a custom series' carrier.
 */
function pricePlatePrimitive(
  host: ChartHost,
  paneIndex: () => number,
  lines: () => readonly Partial<PriceLineOptions>[],
  hidden: () => boolean,
  format: (price: number) => string,
): ISeriesPrimitive<any> {
  const FONT = '12px -apple-system, "Trebuchet MS", sans-serif';
  /** Local y of a line inside the pane, or null when it is off the pane. */
  const yOf = (price: number | undefined) => {
    const rect = host.paneRect(paneIndex());
    const y = host.priceToY(price ?? Number.NaN, paneIndex());
    if (!rect || y === null) return null;
    const local = y - rect.y;
    return local >= 0 && local <= rect.height ? local : null;
  };
  const shown = (o: Partial<PriceLineOptions>) => !hidden() && o.axisLabelVisible !== false;
  /** The visible labels and the plate top each one gets (18px rows). */
  const laidOut = () => {
    const items: { plate: NonNullable<ReturnType<typeof priceLinePlate>>; y: number }[] = [];
    for (const options of lines()) {
      if (!shown(options)) continue;
      const plate = priceLinePlate(options, format);
      const y = yOf(options.price);
      if (plate && y !== null) items.push({ plate, y });
    }
    const tops = stackedPlateTops(
      items.map((item) => ({ y: item.y, height: 18 })),
      pinnedAxisPlates(host.chart, paneIndex()),
    );
    return items.map((item, i) => ({ plate: item.plate, top: tops[i] }));
  };
  /** Plate width for `text` with `pad` px of padding on both sides. */
  const widthOf = (context: CanvasRenderingContext2D, text: string, pad: number) => {
    context.font = FONT;
    return Math.ceil(context.measureText(text).width) + pad;
  };
  /** One plate, 18px tall from `top`, text right-aligned 6px in. */
  const drawPlate = (
    context: CanvasRenderingContext2D,
    text: string,
    back: string,
    color: string,
    left: number,
    top: number,
    width: number,
    radius: number[],
  ) => {
    context.font = FONT;
    context.textBaseline = "middle";
    context.textAlign = "right";
    context.fillStyle = back;
    context.beginPath();
    context.roundRect(Math.round(left), Math.round(top), width, 18, radius);
    context.fill();
    context.fillStyle = color;
    context.fillText(text, left + width - 6, top + 9);
  };
  return {
    // Titles: a plate at the plot's right edge, above the bars.
    paneViews: () => [
      {
        zOrder: () => "top" as const,
        renderer: () => ({
          draw: (target: unknown) => {
            (target as DrawTarget).useMediaCoordinateSpace(({ context, mediaSize }) => {
              for (const { plate, top } of laidOut()) {
                if (!plate.title) continue;
                const width = widthOf(context, plate.title, 11);
                const color = plate.textColor ?? textOnColor(plate.back);
                drawPlate(context, plate.title, plate.back, color, mediaSize.width - 1 - width, top, width, [2, 0, 0, 2]);
              }
            });
          },
        }),
      },
    ],
    // Values: from the axis' plot side rightwards, the rest of the axis free.
    priceAxisPaneViews: () =>
      laidOut().map(({ plate, top }) => ({
        renderer: () => ({
          draw: (target: unknown) => {
            (target as DrawTarget).useMediaCoordinateSpace(({ context }) => {
              const width = widthOf(context, plate.value, 12);
              const color = plate.textColor ?? textOnColor(plate.back);
              drawPlate(context, plate.value, plate.back, color, 0, top, width, [0, 2, 2, 0]);
            });
          },
        }),
      })),
  };
}

function extendSeries<T extends base.SeriesType>(
  series: base.ISeriesApi<T>,
  chart: IChartApi,
  host: ChartHost,
  pane: number,
  hidden = false,
  autoscaleChanged: () => void = () => {},
  allSeries: () => ISeriesApi[] = () => [],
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
  /** The app's autoscale override (`autoscaleInfoProvider`), applied to the pane. */
  let autoscaleProvider: ((base: () => AutoscaleInfo | null) => AutoscaleInfo | null) | null = null;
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
      host.add(histogram, paneIndex);
    } else if (!next && primitives.has(histogram)) {
      primitives.delete(histogram);
      host.remove(histogram);
    }
  };
  /** The series' pane now (indices shift when a pane above it is removed).
   *  Read the WASM pane id once, outside a build: `_s.pane` is a getter that
   *  throws while FerroChart draws (the overlay would then never paint). */
  let seriesPaneId: number | undefined;
  try { seriesPaneId = internals._s?.pane; } catch { /* not laid out yet */ }
  const paneIndex = () => (seriesPaneId === undefined ? pane : host.paneIndexOf(seriesPaneId) ?? pane);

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
  /** First item whose time is at or after `sec` (the items are time-ordered). */
  const lowerTime = (items: readonly { time?: base.Time }[], sec: number): number => {
    let lo = 0;
    let hi = items.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (toSeconds(items[mid].time as base.Time) < sec) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };

  internals.setData = (bars: unknown) => {
    data.length = 0;
    if (Array.isArray(bars)) data.push(...bars);
    send();
    for (const l of listeners) l();
    if (autoscaleProvider) autoscaleChanged();
    host.invalidate();
  };
  internals.update = (bar: unknown) => {
    if (!bar || typeof bar !== "object" || !("time" in bar)) return;
    // The library replaces the last bar when the time is the same and appends
    // when it is newer; the local copy must do the same or the duplicate times
    // shift dataByIndex and the whitespace data of hidden series.
    const time = toSeconds((bar as { time: base.Time }).time);
    const last = data[data.length - 1] as { time?: base.Time } | undefined;
    if (!last || last.time === undefined) data.push(bar);
    else {
      const lastTime = toSeconds(last.time);
      if (time > lastTime) data.push(bar);
      else if (time === lastTime) data[data.length - 1] = bar;
      else {
        const at = data.findIndex((d) => toSeconds((d as { time: base.Time }).time) === time);
        if (at >= 0) data[at] = bar;
        else {
          data.push(bar);
          data.sort((a, b) => toSeconds((a as { time: base.Time }).time) - toSeconds((b as { time: base.Time }).time));
        }
      }
    }
    // A hidden series (or a histogram on its own hidden scale) keeps its values
    // off FerroChart but its time on the axis: one whitespace bar updates the
    // series in place instead of sending its whole history again.
    update(hidden || ownScale ? gap(bar) : bar);
    for (const l of listeners) l();
    if (autoscaleProvider) autoscaleChanged();
    host.invalidate();
  };
  const baseApplyOptions = (internals as unknown as { applyOptions: (o: unknown) => void }).applyOptions.bind(series);
  const baseCreatePriceLine = series.createPriceLine.bind(series) as (o: base.PriceLineOptions) => base.IPriceLine;
  const baseRemovePriceLine = series.removePriceLine.bind(series);

  // Price-line labels (the title plate at the plot's edge, the value plate on
  // the axis), shared with the custom series' carrier below.
  type PlateLine = { options: Partial<PriceLineOptions>; line: base.IPriceLine };
  const plateLines: PlateLine[] = [];
  const plateOfLine = new WeakMap<base.IPriceLine, PlateLine>();
  const formatPlatePrice = (p: number) => (series as unknown as SeriesExtras).priceFormatter().format(p);
  const platePrimitive = pricePlatePrimitive(
    host,
    paneIndex,
    () => plateLines.map((line) => line.options),
    () => hidden,
    formatPlatePrice,
  );
  let platesAttached = false;

  const api = Object.assign(series as unknown as ISeriesApi<T>, {
    createPriceLine(options: Partial<PriceLineOptions>) {
      const entry: PlateLine = { options: { ...options }, line: baseCreatePriceLine(ferroPriceLine(options)) };
      plateLines.push(entry);
      if (!platesAttached) {
        platesAttached = true;
        primitives.add(platePrimitive);
        host.add(platePrimitive, paneIndex);
      }
      const handle: base.IPriceLine = {
        applyOptions(next: Partial<base.PriceLineOptions>) {
          Object.assign(entry.options, next);
          entry.line.applyOptions(ferroPriceLine(entry.options));
          host.invalidate();
        },
        options: () => entry.options,
      };
      plateOfLine.set(handle, entry);
      host.invalidate();
      return handle;
    },
    removePriceLine(target: base.IPriceLine) {
      const entry = plateOfLine.get(target);
      if (!entry) return;
      plateOfLine.delete(target);
      const at = plateLines.indexOf(entry);
      if (at >= 0) plateLines.splice(at, 1);
      baseRemovePriceLine(entry.line);
      host.invalidate();
    },
    attachPrimitive(primitive: ISeriesPrimitive<any>) {
      primitives.add(primitive);
      host.add(primitive, paneIndex);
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
      let hiddenChanged = false;
      if (options.visible !== undefined && (!options.visible) !== hidden) {
        hidden = !options.visible;
        send();
        hiddenChanged = true;
      }
      const provider = (options as { autoscaleInfoProvider?: typeof autoscaleProvider }).autoscaleInfoProvider;
      if (provider !== undefined) {
        autoscaleProvider = provider ?? null;
        autoscaleChanged();
      } else if (hiddenChanged) {
        autoscaleChanged();
      }
      baseApplyOptions(withPricePrecision(options) ?? options);
      host.invalidate();
    },
    getPane() {
      return {
        paneIndex,
        getSeries: () => allSeries().filter((s) => {
          try { return s.getPane().paneIndex() === paneIndex(); } catch { return false; }
        }),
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
          // The pane's own stretch, not the average: restoring a pane whose
          // share differed must give back its height.
          const h = host.paneRect(paneIndex())?.height ?? 0;
          const stretch = fc.paneStretch(id) ?? 1;
          const unit = h > 0 ? h / stretch : Math.max(1, host.plotHeight() / Math.max(1, fc.panes().length));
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
      const itemAt = (j: number) => items[j] as { time: base.Time } & Record<string, unknown>;
      const i = Math.round(logical);
      // The logical index counts the chart's first bar; a series may start
      // later (a study, a compared symbol), so its own offset is looked up by
      // time. Inside a frame the chart API is busy: the axis cache has the
      // visible bar times.
      let sec: number | null = null;
      const fc = chart.ferrochart;
      if (fc && !host.isBuilding()) {
        try {
          const range = fc.dataRange();
          let at = i + (range?.from ?? 0);
          // The library's nearest lookups past either end land on the last or
          // first bar (the time lookup itself answers nothing out of range).
          if (range) {
            if (mismatch === MismatchDirection.NearestLeft) at = Math.min(at, range.to);
            else if (mismatch === MismatchDirection.NearestRight) at = Math.max(at, range.from);
          }
          const ms = range ? fc.timeAtIndex(at) : null;
          if (ms !== null && Number.isFinite(ms)) sec = ms / 1000;
        } catch {
          // Busy: the axis cache may still have the time.
          sec = host.timeAtLogical(i);
        }
      } else {
        sec = host.timeAtLogical(i);
      }
      if (sec !== null) {
        const at = lowerTime(items, sec);
        if (at < items.length && toSeconds(items[at].time as base.Time) === sec) return itemAt(at);
        if (mismatch === MismatchDirection.NearestLeft) return at > 0 ? itemAt(at - 1) : null;
        if (mismatch === MismatchDirection.NearestRight) return at < items.length ? itemAt(at) : null;
        return null;
      }
      // No bar mapping (before the first frame): the rows line up with the bars.
      if (i >= 0 && i < items.length) return itemAt(i);
      if (mismatch === MismatchDirection.NearestLeft) return itemAt(Math.min(items.length - 1, Math.max(0, i - 1)));
      if (mismatch === MismatchDirection.NearestRight) return itemAt(Math.min(items.length - 1, Math.max(0, i)));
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
      // FerroChart refuses calls while a layer builds, and a primitive draws
      // there: answer with the last frame only (null when it cannot map).
      if (host.isBuilding()) return y;
      // Outside a frame (the drawings' SVG overlay, hit tests) the series knows
      // its own mapping. A series that cannot answer yet must not throw into
      // the render: fall back to the last frame's y.
      try {
        return basePriceToCoordinate(price) ?? y;
      } catch {
        return y;
      }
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
  (api as any).__autoProvider = () => autoscaleProvider ?? undefined;
  (api as any).__hidden = () => hidden;
  (api as any).__ownScale = () => ownScale !== null;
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

/** The bar the library's `timeToIndex(time, true)` lands on: the first bar at
 *  or after `ms` (the last bar past the data). */
function nearestTimeIndex(
  fc: { dataRange(): { from: number; to: number } | null; timeAtIndex(index: number): number | null },
  ms: number,
): number | null {
  const range = fc.dataRange();
  if (!range) return null;
  let lo = range.from;
  let hi = range.to;
  const loTime = fc.timeAtIndex(lo);
  const hiTime = fc.timeAtIndex(hi);
  if (loTime === null || hiTime === null) return null;
  if (ms <= loTime) return lo;
  if (ms > hiTime) return hi;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const t = fc.timeAtIndex(mid);
    if (t === null) return null;
    if (t < ms) lo = mid + 1;
    else hi = mid;
  }
  return lo;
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

/** FerroChart's own grid is solid only: the adapter draws it (styles and all) on its own layer. */
const HIDDEN_GRID = { vertLines: { visible: false }, horzLines: { visible: false } };

export function createChart(container: HTMLElement | string, options?: base.ChartOptions, behavior?: unknown): IChartApi {
  const el = typeof container === "string" ? document.getElementById(container) : container;
  if (!el) throw new Error(`chart container '${container}' not found`);
  // FerroChart has one price axis; a left-placed scale must still draw it.
  const initialBg = options?.layout?.background;
  const initialRaw = initialBg?.type === "gradient" ? initialBg.topColor : initialBg?.color;
  /** The chart asked for transparent: later partial options keep it resolved. */
  let transparentBackground = initialBg !== undefined && isTransparent(initialRaw);
  const createOptions = options
    ? (() => {
        const behind = transparentBackground ? opaqueBehind(el) : null;
        const layout = behind
          ? { ...options.layout, background: { type: ColorType.Solid, color: behind } }
          : options.layout;
        return {
          ...options,
          // FerroChart's WebGPU renderer paints a transparent background as
          // opaque black; WebGL2 keeps it transparent for the gradient CSS.
          renderer: "webgl2",
          grid: HIDDEN_GRID,
          layout,
          rightPriceScale:
            (options as { leftPriceScale?: { visible?: boolean } }).leftPriceScale?.visible === true
              ? { ...options.rightPriceScale, visible: true }
              : options.rightPriceScale,
        };
      })()
    : { renderer: "webgl2", grid: HIDDEN_GRID };
  const chart = base.createChart(el, createOptions) as unknown as IChartApi;
  if (options?.layout?.attributionLogo === false) void hideAttribution(chart);
  let gradientSeq = 0;
  /**
   * FerroChart paints only a gradient background's top colour. The element
   * behind its canvas gets the CSS gradient instead, and FerroChart's own
   * background goes transparent so it shows through — plot and price axis both.
   */
  const applyGradientBackground = (bg?: { type?: string; topColor?: string; bottomColor?: string }) => {
    const gradient =
      bg?.type === ColorType.VerticalGradient && bg.topColor && bg.bottomColor && bg.topColor !== bg.bottomColor
        ? `linear-gradient(to bottom, ${bg.topColor}, ${bg.bottomColor})`
        : "";
    el.style.backgroundImage = gradient;
    const seq = ++gradientSeq;
    if (!gradient) return;
    void chart.whenReady().then(() => {
      // A solid background asked for after this one keeps its own colour.
      if (seq !== gradientSeq) return;
      const fc = chart.ferrochart;
      if (!fc) return;
      try {
        // FerroChart's theme is key by key: keep the other colours or they
        // fall back to the light defaults.
        const theme = { ...(fc.options().theme as Record<string, unknown>) };
        delete theme.base;
        theme.background = "rgba(0,0,0,0)";
        fc.applyOptions({ theme });
      } catch { /* the chart is gone */ }
    });
  };
  applyGradientBackground(initialBg);
  const host = new ChartHost(el, chart);
  host.setGridConfig((options as { grid?: unknown } | undefined)?.grid, options?.layout?.fontSize);
  host.setTimeBehavior(behavior);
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
  /** Panes made by `addSeries(..., paneIndex)`, which the library gives half a pane. */
  const autoPanes = new Set<number>();
  /** Pane indices the app made itself with `addPane`. */
  const explicitPanes = new Set<number>([0]);

  const paneOf = (s: ISeriesApi) => {
    try { return s.getPane().paneIndex(); } catch { return seriesPane.get(s) ?? 0; }
  };
  /**
   * `autoscaleInfoProvider` has no FerroChart equivalent: the providers of a
   * pane are called after a data change and their ranges set on its scale
   * (the report charts' round levels, the equity chart's zero padding).
   */
  let autoScheduled = false;
  const appliedAutoPanes = new Set<number>();
  const visibleTimeRange = (): { lo: number; hi: number } | null => {
    const fc = chart.ferrochart;
    if (!fc || host.isBuilding()) return null;
    try {
      const range = fc.dataRange();
      if (!range) return null;
      const view = fc.visibleLogicalRange();
      const lo = Math.max(range.from, Math.floor(view.from) - 1);
      const hi = Math.min(range.to, Math.ceil(view.to) + 1);
      const a = fc.timeAtIndex(lo);
      const b = fc.timeAtIndex(hi);
      return a !== null && b !== null ? { lo: a / 1000, hi: b / 1000 } : null;
    } catch {
      return null;
    }
  };
  const seriesBaseRange = (s: ISeriesApi, window: { lo: number; hi: number } | null) => (): AutoscaleInfo | null => {
    const rows = ((s as unknown as { data?: () => unknown[] }).data?.() ?? []) as Record<string, unknown>[];
    let min = Infinity;
    let max = -Infinity;
    for (const row of rows) {
      // The library autoscales the visible bars, not the whole history.
      const t = row?.time;
      if (window && typeof t === "number" && (t < window.lo || t > window.hi)) continue;
      for (const key of ["value", "close", "open", "high", "low"]) {
        const v = row?.[key];
        if (typeof v === "number" && Number.isFinite(v)) {
          min = Math.min(min, v);
          max = Math.max(max, v);
        }
      }
    }
    return Number.isFinite(min) && Number.isFinite(max) ? { priceRange: { minValue: min, maxValue: max } } : null;
  };
  const refreshAutoscale = () => {
    const fc = chart.ferrochart;
    if (!fc || host.isBuilding()) return;
    const providerOf = (s: ISeriesApi) =>
      (s as unknown as { __autoProvider?: () => ((base: () => AutoscaleInfo | null) => AutoscaleInfo | null) | undefined }).__autoProvider?.();
    const hiddenOf = (s: ISeriesApi) =>
      !!(s as unknown as { __hidden?: () => boolean }).__hidden?.() ||
      !!(s as unknown as { __ownScale?: () => boolean }).__ownScale?.();
    // Only the panes with a provider are taken over; a plain chart keeps the
    // chart's own auto-scale.
    const providerPanes = new Set<number>();
    for (const s of series) {
      if (providerOf(s) === undefined || hiddenOf(s)) continue;
      providerPanes.add(paneOf(s));
    }
    for (const pane of appliedAutoPanes) {
      if (providerPanes.has(pane)) continue;
      const id = fc.panes()[pane];
      appliedAutoPanes.delete(pane);
      if (id === undefined) continue;
      try { fc.applyPriceScaleOptions({ autoScale: true }, id); } catch { /* gone */ }
    }
    const ranges = new Map<number, { low: number; high: number }>();
    const marginAbove = new Map<number, number>();
    const marginBelow = new Map<number, number>();
    const window = visibleTimeRange();
    const add = (pane: number, minValue: number, maxValue: number) => {
      const cur = ranges.get(pane);
      ranges.set(pane, cur
        ? { low: Math.min(cur.low, minValue), high: Math.max(cur.high, maxValue) }
        : { low: minValue, high: maxValue });
    };
    for (const s of series) {
      const pane = paneOf(s);
      if (!providerPanes.has(pane) || hiddenOf(s)) continue;
      const provider = providerOf(s);
      let info: AutoscaleInfo | null = null;
      try {
        info = provider ? provider(seriesBaseRange(s, window)) : seriesBaseRange(s, window)();
      } catch {
        info = null;
      }
      const r = info?.priceRange;
      if (r && Number.isFinite(r.minValue) && Number.isFinite(r.maxValue)) add(pane, r.minValue, r.maxValue);
      const m = info?.margins;
      if (m) {
        if (Number.isFinite(m.above) && m.above > 0) marginAbove.set(pane, Math.max(marginAbove.get(pane) ?? 0, m.above));
        if (Number.isFinite(m.below) && m.below > 0) marginBelow.set(pane, Math.max(marginBelow.get(pane) ?? 0, m.below));
      }
    }
    for (const [pane, range] of ranges) {
      const id = fc.panes()[pane];
      if (id === undefined) continue;
      // A flat series still needs a span the scale can hold.
      let low = range.low;
      let high = range.high > range.low ? range.high : range.low + Math.max(1e-9, Math.abs(range.low) * 0.01);
      // `margins` are CSS px, as the library takes them: expand the range by
      // the equivalent price so the line keeps its requested headroom.
      const h = host.paneRect(pane)?.height ?? 0;
      if (h > 0) {
        const perPx = (high - low) / h;
        low -= (marginBelow.get(pane) ?? 0) * perPx;
        high += (marginAbove.get(pane) ?? 0) * perPx;
      }
      try {
        fc.applyPriceScaleOptions({ range: { low, high }, autoScale: false }, id);
        appliedAutoPanes.add(pane);
      } catch {
        // The pane is gone.
      }
    }
  };
  const scheduleAutoscale = () => {
    if (autoScheduled) return;
    autoScheduled = true;
    if (typeof requestAnimationFrame === "undefined") {
      autoScheduled = false;
      refreshAutoscale();
      return;
    }
    requestAnimationFrame(() => {
      autoScheduled = false;
      refreshAutoscale();
    });
  };
  // A provider autoscales the visible bars: follow pan / zoom too.
  void chart.whenReady().then(() => {
    try { chart.ferrochart?.on("visibleRangeChanged", scheduleAutoscale); } catch { /* no events */ }
  });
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
    // The compat layer puts a stripped row ({time, value}) in seriesData; the
    // app's tooltips read the row it stored (custom values, OHLC, colours), so
    // restore the original objects here.
    if (param.logical !== undefined) {
      for (const s of series) {
        if ((s as unknown as { __hidden?: () => boolean }).__hidden?.()) {
          param.seriesData.delete(s);
          continue;
        }
        const row = s.dataByIndex(param.logical);
        if (row) param.seriesData.set(s, row);
        else param.seriesData.delete(s);
      }
    }
    const time = param.time;
    if (typeof time !== "number") return;
    for (const entry of host.customSeries()) {
      if (!entry.visible || host.paneOfEntry(entry) !== pane || !entry.api) continue;
      const row = entry.rows.find((r) => r.time === time);
      if (row) param.seriesData.set(entry.api, row.data);
    }
  };

  const crosshairHandlers = new Set<(param: MouseEventParams<base.Time>) => void>();
  (chart as unknown as { subscribeCrosshairMove(h: (p: MouseEventParams<base.Time>) => void): void }).subscribeCrosshairMove((param) => {
    // A real pointer crosshair takes over from a pinned one (a synced chart,
    // a parked one after a live paint): the pinned lines must not stay.
    host.clearPinned();
    // The time-axis label follows the pointer (the axis strip redraws alone).
    host.setCrosshair(typeof param.time === "number" ? param.time : null, param.point?.x ?? null, param.point?.y ?? null);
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
  // FerroChart's click is the plot's own (a press and release under 3 px, not
  // on an axis, not during a drawing): a native click also fires after a pan.
  const clickFromFerro = (e: { x: number; y: number; pane: number; logicalIndex: number; time: number | null }): void => {
    if (!clicks.size) return;
    let logical = e.logicalIndex;
    let pi = -1;
    try {
      const fc = chart.ferrochart;
      if (fc) {
        logical = e.logicalIndex - (fc.dataRange()?.from ?? 0);
        pi = fc.panes().indexOf(e.pane);
      }
    } catch {
      // The chart is between frames: the event's own index still serves.
    }
    const param: MouseEventParams<base.Time> = {
      point: { x: e.x, y: e.y },
      logical,
      time: e.time === null ? undefined : (e.time / 1000) as base.Time,
      seriesData: new Map(),
      paneIndex: pi >= 0 ? pi : undefined,
    };
    enrich(param);
    for (const handler of clicks) handler(param);
  };
  void chart.whenReady().then(() => {
    try { chart.ferrochart?.on("click", clickFromFerro); } catch { /* the chart is gone */ }
  });
  // FerroChart has no double click; keep the DOM one, but only inside a plot.
  el.addEventListener("dblclick", (e) => {
    if (!dblClicks.size) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const pane = host.paneAtY(y);
    const plot = pane === null ? null : host.paneRect(pane);
    if (pane === null || !plot || x < plot.x || x > plot.x + plot.width) return;
    const param = eventParam(e);
    for (const handler of dblClicks) handler(param);
  });

  // Width of the price scale, which the pager layout needs, and the time axis
  // height the strip positions against (FerroChart has no public metric: the
  // axis is either drawn or not).
  const basePriceScale = chart.priceScale.bind(chart);
  const baseOptions = chart.options.bind(chart);
  const baseApplyOptions = chart.applyOptions.bind(chart);
  const baseResize = chart.resize.bind(chart);
  /** The app's crosshair colours go on FerroChart's theme: it draws its own
   *  crosshair lines and labels, whose colours the compat layer drops. */
  const applyLookColors = (o: Record<string, any> | undefined) => {
    const v = o?.crosshair?.vertLine;
    const h = o?.crosshair?.horzLine;
    const color = v?.color ?? h?.color;
    const bg = v?.labelBackgroundColor ?? h?.labelBackgroundColor;
    const axisLine = o?.rightPriceScale?.borderColor ?? o?.leftPriceScale?.borderColor ?? o?.timeScale?.borderColor;
    if (color === undefined && bg === undefined && axisLine === undefined) return;
    void chart.whenReady().then(() => {
      const fc = chart.ferrochart;
      if (!fc) return;
      try {
        const theme = { ...(fc.options().theme as Record<string, any>) };
        delete theme.base;
        if (typeof color === "string") theme.crosshair = color;
        if (typeof bg === "string") {
          theme.crosshairLabelBg = bg;
          theme.crosshairLabelText = textOnColor(bg);
        }
        if (typeof axisLine === "string") theme.axisLine = axisLine;
        fc.applyOptions({ theme });
      } catch {
        // The chart is gone.
      }
    });
  };
  /** The app's price-scale margins, which the compat layer drops from the
   *  chart options: applied to the main pane's scale. */
  const applyScaleMargins = (o: Record<string, any> | undefined) => {
    const m = o?.rightPriceScale?.scaleMargins ?? o?.leftPriceScale?.scaleMargins;
    if (!m || !Number.isFinite(m.top) || !Number.isFinite(m.bottom)) return;
    void chart.whenReady().then(() => {
      const fc = chart.ferrochart;
      // The main series' pane (the price pane may not be index 0 after a move).
      const pane = series.length ? paneOf(series[0]) : 0;
      const id = fc?.panes()[pane];
      if (!fc || id === undefined) return;
      try {
        fc.applyPriceScaleOptions({ margins: { top: m.top, bottom: m.bottom } }, id);
      } catch {
        // The chart is gone.
      }
    });
  };
  applyLookColors(options as Record<string, any> | undefined);
  applyScaleMargins(options as Record<string, any> | undefined);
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
  host.setOptionsSource(readOptions);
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
  const baseTimeScaleApplyOptions = timeScale.applyOptions.bind(timeScale);
  /** The library's minimum bar spacing, which the app divides the width by to
   *  know how many bars fit. FerroChart has no such limit: keep the library's
   *  default until the app sets one. */
  let minBarSpacing = MIN_BAR_SPACING;
  const baseTimeToCoordinate = timeScale.timeToCoordinate.bind(timeScale);
  const baseVisibleLogicalRange = timeScale.getVisibleLogicalRange.bind(timeScale);
  const baseLogicalToCoordinate = timeScale.logicalToCoordinate.bind(timeScale);
  Object.assign(timeScale, {
    height: () => (chart.options().timeScale?.visible === false ? 0 : host.timeAxisHeight()),
    // The plot's width (the library excludes the price scales); the compat
    // layer answered with the whole canvas, which put overlays over the axis.
    width: () => host.paneRect(0)?.width ?? host.paneSize(0).width,
    getVisibleLogicalRange: () => (host.isBuilding() ? host.logicalRange() : baseVisibleLogicalRange()),
    logicalToCoordinate: (logical: base.Logical) => {
      if (host.isBuilding()) return host.logicalToX(logical);
      const x = baseLogicalToCoordinate(logical);
      if (logical === 0 || logical === 1) host.rememberLogicalX(logical, x);
      return x;
    },
    applyOptions: (o: Record<string, any>) => {
      if (typeof o.minBarSpacing === "number" && Number.isFinite(o.minBarSpacing) && o.minBarSpacing > 0) minBarSpacing = o.minBarSpacing;
      baseTimeScaleApplyOptions(o as never);
    },
    // FerroChart has no per-pane metric beyond the pane split.
    // The chart API is busy while a frame is built (primitives call this from
    // updateAllViews): the frame's own x, then the bar spacing of the last frame.
    options: () =>
      host.isBuilding()
        ? { barSpacing: host.barSpacing(), rightOffset: 0, visible: true, fixLeftEdge: false, fixRightEdge: false, minBarSpacing }
        : { ...timeScaleOptions(), fixLeftEdge: false, fixRightEdge: false, minBarSpacing },
    timeToCoordinate: (time: base.Time) => {
      // Inside a build FerroChart refuses calls: a time outside the visible
      // frame has no x (null), and asking the base chart there throws, which
      // aborts the whole layer (every drawing and primitive vanishes).
      if (host.isBuilding()) return host.timeToX(toSeconds(time) * 1000);
      return baseTimeToCoordinate(time);
    },
    // The app maps a time to its logical index (drawings, crosshair lock);
    // outside a frame the chart API answers. A primitive draws inside one,
    // where FerroChart refuses the call, so its visible-bar cache answers.
    timeToIndex: (time: base.Time, findNearest?: boolean) => {
      if (host.isBuilding()) return host.cachedTimeIndex(toSeconds(time), findNearest);
      const fc = chart.ferrochart;
      if (!fc) return null;
      const ms = toSeconds(time) * 1000;
      let index = fc.indexOfTime(ms);
      if ((index === null || index === undefined) && findNearest) index = nearestTimeIndex(fc, ms);
      if (index === null || index === undefined) return null;
      // Logical indices count from the first bar of all series (the compat layer's convention).
      return index - (fc.dataRange()?.from ?? 0);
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
        const i = index();
        const id = paneIds()[i];
        if (id === undefined) return;
        const h = host.paneRect(i)?.height ?? 0;
        const stretch = fc.paneStretch(id) ?? 1;
        const unit = h > 0 ? h / stretch : Math.max(1, host.plotHeight() / Math.max(1, paneIds().length));
        fc.setPaneStretch(id, Math.max(0.02, px / unit));
      },
      preserveEmptyPane: () => false,
      setPreserveEmptyPane: () => {},
      getSeries: () => series.filter((s) => seriesPaneNow(s) === index()),
      getHTMLElement: () => host.paneElement(index(), id),
      priceScale: () => chart.priceScale("right", index()),
      attachPrimitive: (primitive: ISeriesPrimitive<any>) => {
        host.add(primitive, index);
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

  // Panes queued before the chart was ready (a series named a pane not made
  // with addPane): give them the library's half-pane share.
  void chart
    .whenReady()
    .then(() => {
      const fc = chart.ferrochart;
      if (!fc) return;
      for (const index of autoPanes) {
        const id = fc.panes()[index];
        if (id !== undefined) fc.setPaneStretch(id, 0.5);
      }
      autoPanes.clear();
      host.invalidate();
    })
    .catch(() => {});

  return Object.assign(chart, {
    clearAllSeriesData: () => {
      for (const s of series) {
        try { s.setData([]); } catch { /* already gone */ }
      }
    },
    chartElement: () => el,
    // The pager narrows the canvas for its arrows; re-apply the price gutter
    // the app's own labels need after every resize.
    resize: (width: number, height: number, force?: boolean) => {
      baseResize(width, height, force);
      host.setCanvasWidth(width);
    },
    applyOptions: (o: base.ChartOptions) => {
      // FerroChart renders a transparent background as black: resolve it to the
      // opaque panel behind the chart (the report charts ask for transparent).
      const bg = (o as { layout?: { background?: { type?: string; color?: string; topColor?: string; bottomColor?: string } } }).layout?.background;
      const rawBg = bg?.type === "gradient" ? bg.topColor : bg?.color;
      if (bg !== undefined) transparentBackground = isTransparent(rawBg);
      const behind = transparentBackground ? opaqueBehind(el) : null;
      if (behind) {
        o = {
          ...o,
          layout: { ...(o as { layout?: object }).layout, background: { type: ColorType.Solid, color: behind } },
        } as base.ChartOptions;
      }
      // The grid: keep the app's visibility, colours and line styles for the
      // adapter's grid layer, and keep FerroChart's own solid grid hidden.
      const appGrid = (o as { grid?: unknown }).grid;
      const fontSize = (o as { layout?: { fontSize?: unknown } }).layout?.fontSize;
      const gridChanged = appGrid !== undefined || fontSize !== undefined ? host.setGridConfig(appGrid, fontSize) : false;
      const baseO = appGrid !== undefined ? ({ ...o, grid: HIDDEN_GRID } as base.ChartOptions) : o;
      const rv = (o as { rightPriceScale?: { visible?: boolean } }).rightPriceScale?.visible;
      const lv = (o as { leftPriceScale?: { visible?: boolean } }).leftPriceScale?.visible;
      // FerroChart has one price axis: either side being shown keeps it drawn.
      // (Its side cannot follow 'left'; the app's own left overlays still work.)
      // A side not given keeps its current visibility: hiding the left scale
      // alone must not hide the right one (the main chart does this).
      if (rv !== undefined || lv !== undefined) {
        const current = readOptions() as { leftPriceScale?: { visible?: boolean }; rightPriceScale?: { visible?: boolean } };
        const right = rv ?? (current.rightPriceScale?.visible !== false);
        const left = lv ?? (current.leftPriceScale?.visible === true);
        baseApplyOptions({ ...baseO, rightPriceScale: { ...baseO.rightPriceScale, visible: right || left } });
      } else {
        baseApplyOptions(baseO);
      }
      if (bg !== undefined) applyGradientBackground(bg);
      applyLookColors(o as Record<string, any>);
      applyScaleMargins(o as Record<string, any>);
      optionsCache = null;
      readOptions();
      host.axisChanged();
      if (gridChanged) host.invalidate();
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
        const index = fallbackCount() - 1;
        explicitPanes.add(index);
        return index;
      }
      const id = fc.addPane();
      host.invalidate();
      const index = Math.max(0, fc.panes().indexOf(id));
      explicitPanes.add(index);
      return index;
    },
    // FerroChart cannot reorder panes: the app rebuilds the series in the new
    // indices; their heights travel with the positions.
    swapPanes: (a: number, b: number) => {
      const fc = chart.ferrochart;
      if (!fc || a === b) return;
      const ids = fc.panes();
      const ia = ids[a];
      const ib = ids[b];
      if (ia === undefined || ib === undefined) return;
      const sa = fc.paneStretch(ia);
      const sb = fc.paneStretch(ib);
      if (sa !== undefined && sb !== undefined) {
        fc.setPaneStretch(ia, sb);
        fc.setPaneStretch(ib, sa);
      }
      host.invalidate();
      // The price pane is rebuilt into another id; its margins travel with it.
      queueMicrotask(() => applyScaleMargins(readOptions()));
    },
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
      const withFormat = withPricePrecision(create as SeriesOptions | undefined);
      const fc = chart.ferrochart;
      const before = fc?.panes().length ?? 0;
      const extended = extendSeries(baseAddSeries(def, withFormat as typeof create, pane), chart, host, pane ?? 0, o?.visible === false, scheduleAutoscale, () => series);
      if ((o as { autoscaleInfoProvider?: unknown } | undefined)?.autoscaleInfoProvider !== undefined) {
        extended.applyOptions({ autoscaleInfoProvider: (o as { autoscaleInfoProvider?: unknown }).autoscaleInfoProvider } as SeriesOptions);
      }
      if (o?.priceScaleId !== undefined && o.priceScaleId !== "right") extended.applyOptions({ priceScaleId: o.priceScaleId });
      if (pane !== undefined && pane > 0) {
        if (!fc) {
          if (!explicitPanes.has(pane)) autoPanes.add(pane);
        } else if (pane >= before) {
          // The library's own panes made for a new series take half a pane's
          // height (the compat layer's were equal); keep its proportions.
          const id = fc.panes()[pane];
          if (id !== undefined) fc.setPaneStretch(id, 0.5);
        }
      }
      series.push(extended);
      seriesPane.set(extended, pane ?? 0);
      return extended;
    },
    // A pinned crosshair (MarginChart's marker hover, crosshair sync between
    // charts): the adapter draws its lines on the overlay.
    setCrosshairPosition: (price: number, time: base.Time, s?: ISeriesApi) => {
      const target = s ?? series[0];
      if (!target) return;
      let pane = seriesPane.get(target) ?? 0;
      try { pane = target.getPane().paneIndex(); } catch { /* not laid out */ }
      host.setPinned(toSeconds(time), price, pane);
    },
    clearCrosshairPosition: () => host.clearPinned(),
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
        visible: o.visible !== false,
        api: null,
      };
      const columns: base.ISeriesApi<base.SeriesType>[] = [];
      // The carriers format FerroChart's crosshair price label: follow the app's price format.
      let carrierPrecision = pricePrecisionOf(entry.options.priceFormat as PriceFormat | undefined);
      const listeners = new Set<() => void>();
      const primitives = new Set<ISeriesPrimitive<any>>();
      // The columns' pane id, so the entry follows a renumbered pane. Read it
      // outside a build: the WASM getter throws while FerroChart draws.
      let columnPaneId: number | undefined;
      const paneNow = () => {
        if (columnPaneId === undefined && !host.isBuilding()) {
          try {
            columnPaneId = (columns[0] as unknown as { _s?: { pane?: number } } | undefined)?._s?.pane;
          } catch {
            /* not laid out yet */
          }
        }
        return columnPaneId === undefined ? entry.pane : host.paneIndexOf(columnPaneId) ?? entry.pane;
      };
      entry.paneAt = paneNow;
      // Price lines draw on the first price column: a custom series has no
      // FerroChart series of its own.
      type PendingLine = { options: Partial<PriceLineOptions>; handle: base.IPriceLine | null };
      const lines: PendingLine[] = [];
      // The carrier columns are plain FerroChart series, so their price lines
      // are labelled here too or a custom chart type would lose the app's plates.
      let plates: ISeriesPrimitive<any> | null = null;
      const attachPlates = () => {
        if (plates) return;
        plates = pricePlatePrimitive(
          host,
          paneNow,
          () => lines.map((line) => line.options),
          () => !entry.visible,
          (p) => api.priceFormatter().format(p),
        );
        primitives.add(plates);
        host.add(plates, paneNow);
      };
      const applyLines = () => {
        const carrier = columns[0];
        if (!carrier) return;
        for (const line of lines) line.handle ??= carrier.createPriceLine(ferroPriceLine(line.options));
      };
      // Markers have no custom-series series to sit on: the first price column
      // (a transparent line at the same times) carries them.
      let markerApi: base.ISeriesMarkersPluginApi | null = null;
      let markerList: base.SeriesMarker[] = [];
      const applyMarkers = () => {
        const carrier = columns[0];
        if (!carrier) return;
        if (!markerApi) markerApi = base.createSeriesMarkers(carrier as unknown as base.ISeriesApi, markerList);
        else markerApi.setMarkers(markerList);
      };

      // FerroChart's own last-value line and label belong to its series; a
      // custom series has none, so draw them as a price line on the carrier:
      // Value = the axis label, Name = its title plate, Line = the line itself.
      let valueLine: PendingLine | null = null;
      let lastValue: number | null = null;
      let lastColor = "#808080";
      const syncValueLine = () => {
        const showLabel = entry.options.lastValueVisible === true;
        const showLine = entry.options.priceLineVisible === true;
        if (lastValue === null || (!showLabel && !showLine)) {
          if (!valueLine) return;
          const at = lines.indexOf(valueLine);
          if (at >= 0) lines.splice(at, 1);
          if (valueLine.handle) columns[0]?.removePriceLine(valueLine.handle);
          valueLine = null;
          host.invalidate();
          return;
        }
        if (!valueLine) {
          valueLine = { options: {}, handle: null };
          lines.push(valueLine);
          attachPlates();
        }
        const color = typeof entry.options.priceLineColor === "string" && entry.options.priceLineColor
          ? entry.options.priceLineColor
          : lastColor;
        Object.assign(valueLine.options, {
          price: lastValue,
          color,
          lineWidth: Math.max(1, Math.min(4, Number(entry.options.priceLineWidth ?? 1))),
          lineStyle: Number(entry.options.priceLineStyle ?? 1),
          lineVisible: showLine,
          axisLabelVisible: showLabel,
          title: typeof entry.options.title === "string" ? entry.options.title : "",
        });
        if (valueLine.handle) valueLine.handle.applyOptions(ferroPriceLine(valueLine.options));
        else applyLines();
        host.invalidate();
      };

      // shortcut: the columns are rebuilt whole on every change; update them bar
      // by bar when a live custom chart needs it.
      const scale = () => {
        if (!entry.visible) {
          for (const column of columns) column.setData([]);
          markerApi?.setMarkers([]);
          for (const line of lines) {
            if (!line.handle) continue;
            columns[0]?.removePriceLine(line.handle);
            line.handle = null;
          }
          return;
        }
        // A whitespace slot (an empty bucket) keeps its time on the axis but
        // has no values to build: asking the view for them throws.
        const values = entry.rows.map((row) =>
          view.isWhitespace?.(row.data) ? [] : view.priceValueBuilder(row.data),
        );
        const count = values.reduce((n, v) => Math.max(n, v.length), 0);
        while (columns.length < count) {
          columns.push(
            baseAddSeries(
              base.LineSeries,
              {
                color: "transparent",
                lineWidth: 1,
                priceLineVisible: false,
                lastValueVisible: false,
                crosshairMarkerVisible: false,
                ...(carrierPrecision !== null ? { priceFormat: { type: "price", precision: carrierPrecision } } : {}),
              },
              paneNow(),
            ),
          );
        }
        for (let c = 0; c < columns.length; c++) {
          columns[c].setData(
            c < count
              ? entry.rows.map((row, i) => {
                  const value = values[i][c];
                  return typeof value === "number" && Number.isFinite(value)
                    ? { time: row.time as base.Time, value }
                    : { time: row.time as base.Time };
                })
              : [],
          );
        }
        applyLines();
        applyMarkers();
        // Last value of the visible columns: the view's last plot value (the
        // close of a candle) and its direction colour for the label.
        let last: number | null = null;
        for (let i = values.length - 1; i >= 0 && last === null; i--) {
          const v = values[i][values[i].length - 1];
          if (typeof v === "number" && Number.isFinite(v)) last = v;
        }
        lastValue = last;
        const row = entry.rows[entry.rows.length - 1]?.data as { color?: unknown; borderColor?: unknown } | undefined;
        lastColor = [row?.color, row?.borderColor].find((c): c is string => typeof c === "string" && c !== "rgba(0,0,0,0)")
          ?? (typeof entry.options.color === "string" ? entry.options.color : "#808080");
        syncValueLine();
      };
      const changed = () => {
        entry.pane = paneNow();
        for (const l of listeners) l();
        host.invalidate();
      };
      let autoscaleProvider: ((base: () => AutoscaleInfo | null) => AutoscaleInfo | null) | null = null;
      {
        const initial = (o as { autoscaleInfoProvider?: typeof autoscaleProvider }).autoscaleInfoProvider;
        if (initial !== undefined) autoscaleProvider = initial ?? null;
      }

      const api = {
        seriesType: () => "Custom",
        setData(rows: readonly { time: base.Time }[]) {
          entry.rows = rows.map((row) => ({ time: toSeconds(row.time), data: row }));
          scale();
          changed();
          if (autoscaleProvider) scheduleAutoscale();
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
          if (autoscaleProvider) scheduleAutoscale();
        },
        applyOptions(next: CustomSeriesOptions) {
          entry.options = { ...entry.options, ...next };
          if (next.priceFormat !== undefined) {
            const digits = pricePrecisionOf(next.priceFormat as PriceFormat | undefined);
            if (digits !== null && digits !== carrierPrecision) {
              carrierPrecision = digits;
              for (const column of columns) {
                column.applyOptions({ priceFormat: { type: "price", precision: digits } });
              }
            }
          }
          const shown = (next as { visible?: boolean }).visible;
          if (shown !== undefined && shown !== entry.visible) {
            entry.visible = shown;
            scale();
            scheduleAutoscale();
          }
          const provider = (next as { autoscaleInfoProvider?: typeof autoscaleProvider }).autoscaleInfoProvider;
          if (provider !== undefined) {
            autoscaleProvider = provider ?? null;
            scheduleAutoscale();
          }
          syncValueLine();
          host.invalidate();
        },
        options: () => ({ priceFormat: { type: "price" }, ...entry.options, visible: entry.visible }),
        data: () => entry.rows.map((row) => row.data),
        dataByIndex(index: number) {
          const i = Math.round(index);
          let sec: number | null = null;
          const fc = chart.ferrochart;
          if (fc && !host.isBuilding()) {
            try {
              const range = fc.dataRange();
              const ms = range ? fc.timeAtIndex(i + range.from) : null;
              if (ms !== null && Number.isFinite(ms)) sec = ms / 1000;
            } catch {
              sec = host.timeAtLogical(i);
            }
          } else {
            sec = host.timeAtLogical(i);
          }
          if (sec !== null) {
            let lo = 0;
            let hi = entry.rows.length;
            while (lo < hi) {
              const mid = (lo + hi) >> 1;
              if (entry.rows[mid].time < sec) lo = mid + 1;
              else hi = mid;
            }
            return entry.rows[lo]?.time === sec ? entry.rows[lo].data : null;
          }
          return entry.rows[i]?.data ?? null;
        },
        priceFormatter() {
          const pf = entry.options.priceFormat as PriceFormat | undefined;
          const formatter = typeof pf?.formatter === "function" ? pf.formatter : null;
          const precision = typeof pf?.precision === "number" ? pf.precision : 2;
          return new PriceFormatter(formatter ?? ((price: number) => price.toFixed(precision)));
        },
        priceScale: () => {
          const scale = extendPriceScale(basePriceScale("right", paneNow()), chart, host, paneNow());
          const apply = scale.applyOptions.bind(scale);
          return Object.assign(scale, {
            // The same price gutter as a regular series' scale: the pretty
            // labels are drawn by the app, FerroChart's axis goes.
            applyOptions(options: Record<string, any>) {
              if (options.textColor === "transparent" || options.ticksVisible === false) {
                void chart.whenReady().then(() => chart.ferrochart?.applyOptions({ priceAxis: false }));
                host.setGutter(PRICE_GUTTER);
              }
              apply(options);
            },
          });
        },
        priceToCoordinate: (price: number) => host.priceToPaneY(price, paneNow()),
        coordinateToPrice: (y: number) => host.paneYToPrice(y, paneNow()),
        getPane: () => ({
          paneIndex: paneNow,
          getSeries: () => series.filter((s) => {
            try { return s.getPane().paneIndex() === paneNow(); } catch { return false; }
          }),
          getHeight: () => Math.max(1, host.paneRect(paneNow())?.height ?? 1),
          getHTMLElement: () => host.paneElement(paneNow()),
          preserveEmptyPane: () => false,
          setPreserveEmptyPane: () => {},
        }),
        createPriceLine(options: Partial<PriceLineOptions>) {
          const line: PendingLine = { options: { ...options }, handle: null };
          lines.push(line);
          attachPlates();
          applyLines();
          host.invalidate();
          return {
            applyOptions(next: Partial<PriceLineOptions>) {
              Object.assign(line.options, next);
              line.handle?.applyOptions(ferroPriceLine(line.options));
              host.invalidate();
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
          host.invalidate();
        },
        setMarkers(list: base.SeriesMarker[]) {
          markerList = list.slice();
          applyMarkers();
        },
        markers: () => markerList,
        setSeriesOrder: () => {},
        attachPrimitive(primitive: ISeriesPrimitive<any>) {
          primitives.add(primitive);
          host.add(primitive, paneNow);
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
      (api as any).__custom = { entry, columns, primitives, dispose: () => markerApi?.detach?.() };
      (api as any).__autoProvider = () => autoscaleProvider ?? undefined;
      (api as any).__hidden = () => !entry.visible;
      return api as unknown as ISeriesApi<"Custom">;
    },
    priceScale: (id?: string, pane?: number) => extendPriceScale(basePriceScale(id, pane), chart, host, pane ?? 0, id),
    // The primitives read the font back: the layer's defaults must be numbers.
    options: () => readOptions(),
    removeSeries: (s: ISeriesApi) => {
      const custom = (s as any).__custom as
        | {
            entry: CustomEntry;
            columns: base.ISeriesApi<base.SeriesType>[];
            primitives: Set<ISeriesPrimitive<any>>;
            dispose?: () => void;
          }
        | undefined;
      if (custom) {
        custom.dispose?.();
        for (const primitive of custom.primitives) {
          primitive.detached?.();
          host.remove(primitive);
        }
        host.removeCustom(custom.entry);
        for (const column of custom.columns) baseRemoveSeries(column as any);
        const i = series.indexOf(s);
        if (i >= 0) series.splice(i, 1);
        seriesPane.delete(s);
        scheduleAutoscale();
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
      scheduleAutoscale();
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
export function createChartEx(container: HTMLElement | string, behavior: unknown, options?: base.ChartOptions): IChartApi {
  return createChart(container, options, behavior);
}

/** A line of the symbol watermark (`createTextWatermark`). */
type WatermarkLine = {
  text: string;
  color?: string;
  fontSize?: number;
  fontFamily?: string;
  fontStyle?: string;
  fontWeight?: string;
};

/** The symbol watermark (the chart's own text, centred in a pane), drawn on
 *  the overlay: FerroChart has no watermark plugin. */
class TextWatermarkPrimitive implements ISeriesPrimitive<any> {
  private lines: WatermarkLine[] = [];
  private visible = true;
  private fontFamily = "sans-serif";
  private requestUpdate: (() => void) | null = null;
  private readonly view: IPrimitivePaneView = {
    zOrder: () => "bottom" as const,
    renderer: () => ({ draw: (target: unknown) => this.draw(target as DrawTarget) }),
  };

  attached(param: { chart?: { options(): Record<string, any> }; requestUpdate?: () => void }): void {
    this.requestUpdate = param.requestUpdate ?? null;
    const family = param.chart?.options?.().layout?.fontFamily;
    if (typeof family === "string" && family) this.fontFamily = family;
  }

  detached(): void {
    this.requestUpdate = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.visible ? [this.view] : [];
  }

  setLines(lines: readonly unknown[]): void {
    this.lines = (lines ?? [])
      .filter((l): l is WatermarkLine => !!l && typeof (l as WatermarkLine).text === "string")
      .map((l) => ({ ...l }));
    this.requestUpdate?.();
  }

  setVisible(on: boolean): void {
    this.visible = on;
    this.requestUpdate?.();
  }

  private draw(target: DrawTarget): void {
    if (!this.lines.length) return;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize: { width, height } }) => {
      const gap = 4;
      const sizes = this.lines.map((l) => (typeof l.fontSize === "number" && l.fontSize > 0 ? l.fontSize : 48));
      const total = sizes.reduce((a, s) => a + s, 0) + gap * Math.max(0, sizes.length - 1);
      let y = Math.max(0, (height - total) / 2);
      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      this.lines.forEach((line, i) => {
        const size = sizes[i];
        const style = line.fontStyle ? `${line.fontStyle} ` : "";
        const weight = line.fontWeight ? `${line.fontWeight} ` : "";
        ctx.font = `${style}${weight}${size}px ${line.fontFamily ?? this.fontFamily}`;
        ctx.fillStyle = line.color ?? "#363a45";
        ctx.fillText(line.text, width / 2, y);
        y += size + gap;
      });
      ctx.restore();
    });
  }
}

/** A watermark over a pane: the app's symbol lines, centred in it. */
export function createTextWatermark(pane: PaneHandle, options?: { lines?: readonly unknown[]; visible?: boolean }): ITextWatermarkPluginApi {
  const primitive = new TextWatermarkPrimitive();
  primitive.setLines(options?.lines ?? []);
  if (options?.visible === false) primitive.setVisible(false);
  pane.attachPrimitive(primitive);
  return {
    applyOptions(next: { lines?: readonly unknown[]; visible?: boolean }): void {
      if (next && Array.isArray(next.lines)) primitive.setLines(next.lines);
      if (typeof next?.visible === "boolean") primitive.setVisible(next.visible);
    },
    detach(): void {
      pane.detachPrimitive(primitive);
    },
  };
}
