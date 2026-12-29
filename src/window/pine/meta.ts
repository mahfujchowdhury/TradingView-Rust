/*
 * PineWASM declarations -> the declarative surface the chart, settings and
 * alerts already understand (`ScriptCompiledMeta`). The ids are ours and stay
 * stable across compiles: `plot-<slot>`, `fill-<slot>`, `visual-<slot>`, and
 * the numeric input declaration id for inputs.
 */
import type { ScriptCompiledMeta } from '../pine-editor/engine-types';
import type {
  PineCompileWire,
  PineDisplayStyleWire,
  PineInputWire,
  PinePlotWire,
} from './pine-wire';

export const PINE_DEFAULT_COLOR = '#2962FF';

export const pinePlotId = (slot: number) => `plot-${slot}`;
export const pineFillId = (slot: number) => `fill-${slot}`;
export const pineVisualId = (slot: number) => `visual-${slot}`;
export const pineCandleId = (base: string) => `candle-${base}`;
export const pineBarId = (base: string) => `bar-${base}`;

function inputColor(color: Record<string, unknown>): string {
  const channel = (v: unknown) => Math.max(0, Math.min(255, Math.round(Number(v) || 0)));
  const transparency = Number(color.t) || 0;
  const alpha = Math.max(0, Math.min(1, 1 - transparency / 100));
  return `rgba(${channel(color.r)}, ${channel(color.g)}, ${channel(color.b)}, ${Number(alpha.toFixed(3))})`;
}

/** A Pine scalar as a JavaScript value. `InputValue` arrives serde-tagged
 *  (`{"String":"Normal"}`, `{"Int":20}`, ...), so unwrap it to the scalar the
 *  settings controls read. Exact integers become numbers (inputs and plot
 *  values are within the safe range in practice); callers that need exact
 *  64-bit values read them from the typed command instead. */
export function pineValue(value: unknown): unknown {
  if (typeof value === 'bigint') return Number(value);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const entries = Object.entries(value);
  if (entries.length !== 1) return value;
  const [tag, payload] = entries[0];
  switch (tag) {
    case 'Int':
    case 'Float':
      return Number(payload);
    case 'Bool':
      return Boolean(payload);
    case 'String':
      return String(payload);
    case 'Source':
      return String(payload).toLowerCase();
    case 'Color':
      return payload && typeof payload === 'object' && !Array.isArray(payload)
        ? inputColor(payload as Record<string, unknown>)
        : value;
    case 'Enum':
      return payload && typeof payload === 'object' && !Array.isArray(payload)
        ? ((payload as Record<string, unknown>).title ?? (payload as Record<string, unknown>).member ?? '')
        : value;
    default:
      return value;
  }
}

function inputType(input: PineInputWire): string {
  switch (input.kind) {
    case 'Int':
      return 'int';
    case 'Float':
    case 'Price':
      return 'float';
    case 'Bool':
      return 'bool';
    case 'Color':
      return 'color';
    case 'Source':
      return 'source';
    case 'Time':
      return 'time';
    case 'Enum':
    case 'String':
      return 'string';
    default:
      return 'string';
  }
}

function inputName(input: PineInputWire): string {
  return String(input.id);
}

function inputTitle(input: PineInputWire): string {
  return input.title ?? String(input.id);
}

function mapPlotStyle(style: string): string | undefined {
  switch (style) {
    case 'line':
      return 'line';
    case 'line_break':
      return 'linebr';
    case 'step_line':
      return 'stepline';
    case 'step_line_break':
      return 'steplinebr';
    case 'step_line_diamond':
      return 'stepline_diamond';
    case 'histogram':
      return 'histogram';
    case 'cross':
      return 'cross';
    case 'area':
      return 'area';
    case 'area_break':
      return 'areabr';
    case 'columns':
      return 'columns';
    case 'circles':
      return 'circles';
    default:
      return undefined;
  }
}

function mapLineStyle(style: string): string | undefined {
  switch (style) {
    case 'solid':
      return 'solid';
    case 'dotted':
      return 'dotted';
    case 'dashed':
      return 'dashed';
    default:
      return undefined;
  }
}

function colorSource(source: { kind?: string; r?: number; g?: number; b?: number; t?: number } | undefined): string | undefined {
  if (!source || typeof source.r !== 'number' || typeof source.g !== 'number' || typeof source.b !== 'number') return undefined;
  const hex = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0').toUpperCase();
  const t = Math.max(0, Math.min(100, source.t ?? 0));
  const alpha = Math.floor(((100 - t) * 255) / 100 + 0.5);
  return `#${hex(source.r)}${hex(source.g)}${hex(source.b)}${alpha >= 255 ? '' : hex(alpha)}`;
}

function paletteColor(style: PineDisplayStyleWire, role = 'color'): string | undefined {
  const all = style.colorPalette ?? [];
  const entry =
    all.find((e) => e.role === role && e.resolvedColor) ??
    all.find((e) => e.resolvedColor) ??
    all.find((e) => e.role === role) ??
    all[0];
  return entry ? (entry.resolvedColor ?? colorSource(entry.source)) : undefined;
}

function paletteColors(style: PineDisplayStyleWire): string[] | undefined {
  const colors = (style.colorPalette ?? [])
    .map((e) => e.resolvedColor ?? colorSource(e.source))
    .filter((c): c is string => !!c);
  return colors.length ? colors : undefined;
}

export const pineMarkerShape = (shape: string | null): string => {
  switch (shape) {
    case 'x_cross':
      return 'xcross';
    case 'cross':
      return 'cross';
    case 'circle':
      return 'circle';
    case 'triangle_up':
      return 'triangleUp';
    case 'triangle_down':
      return 'triangleDown';
    case 'flag':
      return 'flag';
    case 'arrow_up':
      return 'arrowUp';
    case 'arrow_down':
      return 'arrowDown';
    case 'square':
      return 'square';
    case 'diamond':
      return 'diamond';
    case 'label_up':
      return 'labelUp';
    case 'label_down':
      return 'labelDown';
    default:
      return 'circle';
  }
};

const locationToken = (location: string | null): string =>
  (location ?? '').replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();

export const pineMarkerPosition = (location: string | null): string => {
  switch (locationToken(location)) {
    case 'above_bar':
      return 'aboveBar';
    case 'below_bar':
      return 'belowBar';
    case 'in_bar':
      return 'inBar';
    case 'top':
      return 'top';
    case 'bottom':
      return 'bottom';
    case 'absolute':
      return 'atPriceMiddle';
    default:
      return 'aboveBar';
  }
};

const pineShapeLocation = (location: string | null): string => {
  switch (locationToken(location)) {
    case 'below_bar':
      return 'belowbar';
    case 'top':
      return 'top';
    case 'bottom':
      return 'bottom';
    case 'absolute':
      return 'absolute';
    default:
      return 'abovebar';
  }
};

function plotConfigOf(plot: PinePlotWire, slot: number) {
  const style = plot.style;
  return {
    id: pinePlotId(slot),
    title: plot.title ?? pinePlotId(slot),
    color: paletteColor(style) ?? PINE_DEFAULT_COLOR,
    lineWidth: style.lineWidth || undefined,
    style: mapPlotStyle(style.plotStyle),
    linestyle: mapLineStyle(style.lineStyle),
    display: style.display || 'all',
    offset: style.offset || undefined,
    histbase: style.histogramBase || undefined,
    forceOverlay: style.forceOverlay || undefined,
    editable: style.editable,
  };
}

function shapeConfigOf(plot: PinePlotWire, slot: number) {
  const style = plot.style;
  const palette = paletteColors(style);
  return {
    id: pinePlotId(slot),
    kind: style.kind === 'plot_char' ? 'char' : 'shape',
    title: plot.title ?? pinePlotId(slot),
    style: pineMarkerShape(style.markerShape).toLowerCase(),
    location: pineShapeLocation(style.markerLocation),
    char: style.character ?? undefined,
    text: style.text ?? undefined,
    color: paletteColor(style) ?? PINE_DEFAULT_COLOR,
    palette,
    offset: style.offset || undefined,
    editable: style.editable,
    display: style.display,
  };
}

function strategyPropertiesOf(strategy: NonNullable<PineCompileWire['meta']>['metadata']['strategy']) {
  if (!strategy) return undefined;
  return {
    // The Strategy Tester reads this through `brokerProperties`, which expects the PineScript/Pine
    // `ScriptStrategyProperties` spelling (snake_case).
    initial_capital: strategy.initial_capital,
    default_qty_type: strategy.default_qty_type,
    default_qty_value: strategy.default_qty_value,
    commission_type: strategy.commission_type,
    commission_value: strategy.commission_value,
    slippage: strategy.slippage,
    pyramiding: strategy.pyramiding,
    process_orders_on_close: strategy.process_orders_on_close,
    close_entries_rule: strategy.close_entries_rule,
    currency: strategy.currency,
    margin_long: strategy.margin_long,
    margin_short: strategy.margin_short,
    calc_on_every_tick: strategy.calc_on_every_tick,
    calc_on_order_fills: strategy.calc_on_order_fills,
    calc_on_every_history_tick: false,
    calc_bars_count: strategy.calc_bars_count,
    backtest_fill_limits_assumption: 0,
    risk_free_rate: 0,
    use_bar_magnifier: strategy.use_bar_magnifier,
    fill_orders_on_standard_ohlc: strategy.fill_orders_on_standard_ohlc,
    title: strategy.title,
    shorttitle: strategy.shorttitle,
    overlay: strategy.overlay,
  };
}

/**
 * Build the compiled surface for the registry. `undefined` when compilation
 * failed; diagnostics travel separately.
 */
export function pineMetaToOakMeta(wire: PineCompileWire): ScriptCompiledMeta | undefined {
  if (!wire.success || !wire.meta) return undefined;
  const { metadata, inputs, plots, visuals, fills } = wire.meta;
  const indicator = metadata.indicator;
  const strategy = metadata.strategy;
  const title = indicator?.title ?? strategy?.title ?? metadata.title ?? '';
  const shortTitle = indicator?.shorttitle ?? strategy?.shorttitle ?? undefined;

  const plotConfig = plots
    .map((plot, slot) => ({ plot, slot }))
    .filter(({ plot }) => plot.style.kind === 'plot')
    .map(({ plot, slot }) => plotConfigOf(plot, slot));

  const fillConfig = fills.map((fill, slot) => ({
    id: pineFillId(slot),
    title: fill.title ?? pineFillId(slot),
    plot1: pinePlotId(fill.plot1),
    plot2: pinePlotId(fill.plot2),
    color: paletteColor(fill.style) ?? PINE_DEFAULT_COLOR,
    transp: undefined,
  }));

  const shapeConfig = plots
    .map((plot, slot) => ({ plot, slot }))
    .filter(({ plot }) => plot.style.kind === 'plot_shape' || plot.style.kind === 'plot_char')
    .map(({ plot, slot }) => shapeConfigOf(plot, slot));

  const barColorConfig = visuals
    .map((visual, slot) => ({ visual, slot }))
    .filter(({ visual }) => visual.style.kind === 'bgcolor' || visual.style.kind === 'barcolor')
    .map(({ visual, slot }) => ({
      id: pineVisualId(slot),
      kind: visual.style.kind === 'bgcolor' ? ('bgcolor' as const) : ('barcolor' as const),
      title: visual.title ?? pineVisualId(slot),
      palette: paletteColors(visual.style),
      editable: visual.style.editable,
    }));

  const candleConfig = plots
    .map((plot, slot) => ({ plot, slot }))
    .filter(({ plot }) => plot.style.kind === 'plot_candle' || plot.style.kind === 'plot_bar')
    .map(({ plot, slot }) => ({ plot, slot }))
    .reduce<{ id: string; title: string; style: string }[]>((rows, { plot, slot }) => {
      const base = (plot.title ?? '').replace(/\.(open|high|low|close)$/, '');
      const kind = plot.style.kind === 'plot_bar' ? 'bar' : 'candle';
      if (!rows.some((row) => row.title === base)) {
        rows.push({ id: kind === 'bar' ? pineBarId(base) : pineCandleId(base), title: base, style: kind });
      }
      void slot;
      return rows;
    }, []);

  const outputs = [
    ...plots.map((plot, slot) => ({ plot, slot })),
    ...visuals.map((visual, slot) => ({ plot: visual, slot })),
  ]
    .sort((a, b) => (a.plot.style.sourceOrder ?? a.slot) - (b.plot.style.sourceOrder ?? b.slot))
    .map(({ plot, slot }) => {
      const kind = plot.style.kind;
      if (kind === 'plot') return { kind: 'plot' as const, id: pinePlotId(slot), title: plot.title ?? undefined };
      if (kind === 'plot_shape' || kind === 'plot_char') {
        return { kind: kind === 'plot_char' ? ('char' as const) : ('shape' as const), id: pinePlotId(slot), title: plot.title ?? undefined };
      }
      if (kind === 'plot_arrow') return { kind: 'arrow' as const, id: pinePlotId(slot), title: plot.title ?? undefined };
      if (kind === 'plot_candle') return { kind: 'candle' as const, id: pineCandleId((plot.title ?? '').replace(/\.[^.]+$/, '')), title: plot.title ?? undefined };
      if (kind === 'plot_bar') return { kind: 'bar' as const, id: pineBarId((plot.title ?? '').replace(/\.[^.]+$/, '')), title: plot.title ?? undefined };
      return undefined;
    })
    .filter((output): output is NonNullable<typeof output> => output !== undefined);

  const inputConfig = inputs.map((input) => ({
    id: inputName(input),
    name: inputName(input),
    type: inputType(input),
    title: inputTitle(input),
    defval: pineValue(input.defval),
    minval: pineValue(input.constraints.min) as number | undefined,
    maxval: pineValue(input.constraints.max) as number | undefined,
    step: pineValue(input.constraints.step) as number | undefined,
    tooltip: input.tooltip ?? undefined,
    inline: input.inline ?? undefined,
    group: input.group ?? undefined,
    confirm: input.confirm || undefined,
    options: input.constraints.options.map(pineValue),
  }));

  return {
    title,
    shortTitle,
    overlay: metadata.overlay,
    inputConfig,
    plotConfig,
    fillConfig,
    shapeConfig,
    barColorConfig,
    candleConfig,
    outputs,
    defaultInputs: Object.fromEntries(inputs.map((input) => [inputName(input), pineValue(input.defval)])),
    strategy: strategyPropertiesOf(strategy),
  };
}

