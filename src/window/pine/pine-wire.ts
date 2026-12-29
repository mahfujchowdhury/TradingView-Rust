/*
 * The PineWASM wire shapes CandleCraft reads. PineWASM's own TypeScript
 * declarations are the authority (docs/browser.md, pinewasm.d.ts); these are
 * the subset the indicator/strategy adapters touch, kept local so the frontend
 * does not depend on a second copy of the compiler package.
 */

export type PineValue = null | boolean | number | bigint | string;
/** A PineWASM `InputValue`: a scalar, or a serde-tagged object such as `{"String":"Normal"}`. */
export type PineInputValueWire = PineValue | { [tag: string]: unknown };

export type PineSourceSpan = { source: number; start: number; end: number };

export type PineDiagnosticWire = {
  severity: 'error' | 'warning';
  code: string | null;
  message: string;
  labels: { span: PineSourceSpan; message: string }[];
  notes: string[];
};

export type PineInputKind = 'Int' | 'Float' | 'Bool' | 'String' | 'Color' | 'Source' | 'Price' | 'Time' | 'Enum';

export type PineInputWire = {
  id: number;
  kind: PineInputKind;
  widget: string;
  title: string | null;
  tooltip: string | null;
  inline: string | null;
  group: string | null;
  confirm: boolean;
  display: string;
  defval: PineInputValueWire;
  constraints: {
    min: PineInputValueWire | null;
    max: PineInputValueWire | null;
    step: PineInputValueWire | null;
    options: PineInputValueWire[];
  };
  span: PineSourceSpan;
};

export type PineColorSeriesWire = {
  role: string;
  values: PineValue[];
  paletteIndices: (number | null)[];
};

export type PineDisplayStyleWire = {
  sourceOrder?: number;
  kind: 'plot' | 'plot_shape' | 'plot_char' | 'plot_arrow' | 'plot_candle' | 'plot_bar' | 'hline' | 'bgcolor' | 'barcolor';
  plotStyle: string;
  lineStyle: string;
  lineWidth: number;
  display: string;
  histogramBase: number;
  offset: number;
  showLast: number | null;
  forceOverlay: boolean;
  trackPrice: boolean;
  join: boolean;
  editable: boolean;
  markerShape: string | null;
  markerLocation: string | null;
  markerSize: string | null;
  character: string | null;
  text: string | null;
  minHeight: number | null;
  maxHeight: number | null;
  colorPalette?: {
    role: string;
    resolvedColor?: string;
    source?: { kind?: string; r?: number; g?: number; b?: number; t?: number };
  }[];
  arrowStaticColors?: { up?: string; down?: string };
};

export type PinePlotWire = {
  title: string | null;
  style: PineDisplayStyleWire;
  color_roles?: string[];
};

export type PineVisualWire = PinePlotWire;

export type PineFillWire = {
  plot1: number;
  plot2: number;
  title: string | null;
  style: PineDisplayStyleWire;
  color_roles: string[];
};

export type PineIndicatorInfoWire = {
  title: string;
  shorttitle: string | null;
  format: string | null;
  precision: number | null;
  overlay: boolean;
};

export type PineStrategyInfoWire = {
  title: string;
  shorttitle: string;
  overlay: boolean;
  format: string;
  precision: number | null;
  initial_capital: number;
  default_qty_type: string;
  default_qty_value: number;
  commission_type: string;
  commission_value: number;
  slippage: number;
  pyramiding: number;
  process_orders_on_close: boolean;
  close_entries_rule: string;
  currency: string;
  margin_long: number;
  margin_short: number;
  calc_on_every_tick: boolean;
  calc_on_order_fills: boolean;
  calc_bars_count: number;
  use_bar_magnifier: boolean;
  fill_orders_on_standard_ohlc: boolean;
};

export type PineProgramMetadataWire = {
  title: string | null;
  indicator?: PineIndicatorInfoWire;
  overlay: boolean;
  strategy?: PineStrategyInfoWire;
  max_bars_back: number;
};

export type PineCompiledMetaWire = {
  metadata: PineProgramMetadataWire;
  inputs: PineInputWire[];
  plots: PinePlotWire[];
  visuals: PineVisualWire[];
  fills: PineFillWire[];
};

export type PineCompileWire = {
  success: boolean;
  diagnostics: PineDiagnosticWire[];
  meta: PineCompiledMetaWire | null;
};

export type PinePlotSeriesWire = {
  slot: number;
  title: string | null;
  style: PineDisplayStyleWire;
  colors?: PineColorSeriesWire[];
  values: PineValue[];
};

export type PineVisualSeriesWire = {
  slot: number;
  title: string | null;
  style: PineDisplayStyleWire;
  colors: PineColorSeriesWire[];
};

export type PineFillSeriesWire = {
  slot: number;
  plot1: number;
  plot2: number;
  title: string | null;
  style: PineDisplayStyleWire;
  colors: PineColorSeriesWire[];
};

export type PineDrawingObjectWire = {
  kind: string;
  id: number;
  fields: Record<string, PineValue>;
  cells?: { column: number; row: number; attrs: Record<string, PineValue> }[];
  points?: { index: PineValue; time: PineValue; price: PineValue }[];
  lineRefs?: [number | null, number | null];
};

export type PineDrawingsWire = {
  lines?: PineDrawingObjectWire[];
  labels?: PineDrawingObjectWire[];
  boxes?: PineDrawingObjectWire[];
  tables?: PineDrawingObjectWire[];
  polylines?: PineDrawingObjectWire[];
  linefills?: PineDrawingObjectWire[];
};

export type PineStrategyOutcomeWire = {
  initialCapital: number;
  trades: unknown[];
  equity: number[];
  marginUsed: number[];
  closedTrades: number;
  netProfit: number;
  grossProfit: number;
  grossLoss: number;
  winTrades: number;
  lossTrades: number;
  eventrades: number;
  maximumMarginUsed?: number;
  marginCalls?: number;
};

export type PineRunResultWire = {
  diagnostics: PineDiagnosticWire[];
  runtimeErrors: { kind: string; message: string; barIndex?: number | null }[];
  plots: PinePlotSeriesWire[];
  visuals?: PineVisualSeriesWire[];
  fills?: PineFillSeriesWire[];
  barsExecuted: number;
  drawings?: PineDrawingsWire;
  logs?: { level: string; bar: number; message: string }[];
  alerts?: { bar: number; message: string; freq: string }[];
  strategy?: PineStrategyOutcomeWire;
  compile: unknown;
  runMs?: number;
};

export type PineRunEnvelopeWire = {
  result: PineRunResultWire;
  fullRunReason: string | null;
};
