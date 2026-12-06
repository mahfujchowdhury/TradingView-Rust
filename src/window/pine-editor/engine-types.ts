/*
 * Shapes shared by the script stores, the chart and editor hosts, and the Pine command seam. Everything here is
 * plain data (no worker boundary anymore: Pine runs in Rust).
 */

import type { OtherSymbolData } from "../../backtester/script-data";

/** Bar shape a script's data is calculated on (time in UNIX seconds, same as the app's `Candle`). */
export type ScriptBar = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
};

/** A script failure, with user-source coordinates when the runtime exposes them. */
export type ScriptError = {
  message: string;
  line?: number;
  col?: number;
  /** The run needs bars of other symbols the host did not give (`request.security` of another ticker): load
   *  them and run again with {@link OakSymbolData}. */
  missing?: { symbol: string; timeframe: string; events?: boolean }[];
};

/** Bars of other symbols for `request.security` (keyed `symbol|timeframe` as the script asks) and the calendar
 *  and properties of each symbol. */
export type OakSymbolData = OtherSymbolData;

/** Declarative surface of a compiled script (the lightweight-charts-indicators
 *  convention), echoed back so the host can render legend/inputs without
 *  another round trip. Configs are passed through untyped â€” the chart layer
 *  owns their validation (phase 6). */
export type ScriptCompiledMeta = {
  title: string;
  shortTitle?: string;
  overlay: boolean;
  inputConfig?: unknown[];
  plotConfig?: unknown[];
  hlineConfig?: unknown[];
  fillConfig?: unknown[];
  // Tier 1 visual declarations (oakscriptjs 0.5.0): plotshape/plotchar and
  // bgcolor/barcolor config. Per-bar data rides on the run result; these carry
  // only the declarations (for legend/settings).
  shapeConfig?: unknown[];
  barColorConfig?: unknown[];
  /** plotarrow declarations (colors, min / max heights); the arrows ride in the run result. */
  arrowConfig?: unknown[];
  /** plotcandle / plotbar declarations (oakscriptjs CandleConfig): title, colours. */
  candleConfig?: unknown[];
  /** Markers that are not in shapeConfig are drawings of this kind (built-in sources copied as scripts). */
  markerDrawing?: string;
  /** The kinds of drawing objects the script creates (label, line, box, linefill, polyline, table). */
  drawingKinds?: string[];
  /** The plot / plotshape / plotchar / plotarrow / plotcandle / plotbar declarations in the script's order (kind, id
   *  in its config, title): alert messages number the outputs this way. */
  outputs?: { kind: "plot" | "shape" | "char" | "arrow" | "candle" | "bar"; id: string; title?: string }[];
  defaultInputs?: Record<string, unknown>;
  /** strategy() properties (oakscriptjs StrategyProperties) when the script
   *  declares a strategy: it then runs in the Strategy Tester. */
  strategy?: Record<string, unknown>;
  /** alertcondition() declarations of an indicator (id, title, default message): conditions an alert can watch; the
   *  run result's `alerts` gives the bars on which each one is true. */
  alertConditions?: { id: string; title: string; message?: string }[];
  /** The indicator calls alert(): an alert can watch "Any alert() function call"; the run result's `alertCalls`
   *  gives the calls (bar time, message, frequency). */
  hasAlertFunction?: boolean;
  /** The script reads the visible range of the chart: calculated again when the user scrolls or zooms. */
  usesVisibleRange?: boolean;
};

/** A backtest failure: a script error, or a strategy runtime error (Pine
 *  code such as RE10141, with the bar it stopped on). */
export type ScriptBacktestError = ScriptError & { code?: string; bar?: number };

/** Values of the sources a script's source inputs name besides the bar fields (study on study), by input value,
 *  aligned with the bars of the run. */
export type OakSourceData = Record<string, number[]>;
