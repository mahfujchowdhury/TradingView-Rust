/*
 * PineWASM run lanes -> the `IndicatorResult` the renderer and alerts already
 * consume. Pine gives numeric plots, colour-only visuals, fills, drawings and
 * strategy output; this adapter turns them into the oakscriptjs shapes.
 *
 * Times stay in chart seconds. Pine indicates uses milliseconds; only the
 * `request.*`/timeframe metadata keeps milliseconds, never a chart point.
 */
import type { IndicatorResult } from 'oakscriptjs';
import type { ScriptCompiledMeta } from '../pine-editor/engine-types';
import {
  pineBarId,
  pineCandleId,
  pineFillId,
  pineMarkerPosition,
  pineMarkerShape,
  pinePlotId,
  pineVisualId,
} from './meta';
import type {
  PineColorSeriesWire,
  PineDrawingsWire,
  PinePlotSeriesWire,
  PineRunEnvelopeWire,
  PineRunResultWire,
  PineValue,
  PineVisualSeriesWire,
} from './pine-wire';

export type PineMappedRun = {
  result: IndicatorResult;
  fullRunReason: string | null;
  runtimeErrors: PineRunResultWire['runtimeErrors'];
  diagnostics: PineRunResultWire['diagnostics'];
  logs: { bar: number; time: number; level: string; message: string }[];
  alerts: NonNullable<PineRunResultWire['alerts']>;
  strategy: PineRunResultWire['strategy'];
};

type PineBarTime = { time: number };

function numeric(value: PineValue | undefined): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'boolean') return value ? 1 : 0;
  return undefined;
}

function color(value: PineValue | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function lane(colors: PineColorSeriesWire[] | undefined, role: string): PineValue[] {
  return colors?.find((channel) => channel.role === role)?.values ?? [];
}

function barTime(bars: PineBarTime[], index: number): number | undefined {
  return bars[index]?.time;
}

function pointsOf(plot: PinePlotSeriesWire, bars: PineBarTime[]): IndicatorResult['plots'][string] {
  const colors = lane(plot.colors, 'color');
  const points: { time: number; value: number; color?: string }[] = [];
  for (let i = 0; i < plot.values.length; i++) {
    const value = numeric(plot.values[i]);
    const time = barTime(bars, i);
    if (value === undefined || time === undefined) continue;
    const point: { time: number; value: number; color?: string } = { time, value };
    const paint = color(colors[i]);
    if (paint) point.color = paint;
    points.push(point);
  }
  return points as IndicatorResult['plots'][string];
}

function markersOf(plot: PinePlotSeriesWire, bars: PineBarTime[]): NonNullable<IndicatorResult['markers']> {
  const paints = lane(plot.colors, 'color');
  const markers: NonNullable<IndicatorResult['markers']> = [];
  const position = pineMarkerPosition(plot.style.markerLocation) as NonNullable<IndicatorResult['markers']>[number]['position'];
  const shape = pineMarkerShape(plot.style.markerShape) as NonNullable<IndicatorResult['markers']>[number]['shape'];
  for (let i = 0; i < plot.values.length; i++) {
    const value = numeric(plot.values[i]);
    const time = barTime(bars, i);
    if (value === undefined || value === 0 || time === undefined) continue;
    const marker: NonNullable<IndicatorResult['markers']>[number] = {
      time,
      position,
      shape,
      color: color(paints[i]) ?? 'transparent',
    };
    if (plot.style.markerSize) marker.size = plot.style.markerSize as NonNullable<IndicatorResult['markers']>[number]['size'];
    if (plot.style.character) marker.char = plot.style.character;
    if (plot.style.text) marker.text = plot.style.text;
    if (position.startsWith('atPrice')) marker.price = value;
    marker.id = pinePlotId(plot.slot);
    markers.push(marker);
  }
  return markers;
}

function arrowsOf(plot: PinePlotSeriesWire, bars: PineBarTime[]): NonNullable<IndicatorResult['arrows']> {
  const up = lane(plot.colors, 'up');
  const down = lane(plot.colors, 'down');
  const arrows: NonNullable<IndicatorResult['arrows']> = [];
  for (let i = 0; i < plot.values.length; i++) {
    const value = numeric(plot.values[i]);
    const time = barTime(bars, i);
    if (value === undefined || value === 0 || time === undefined) continue;
    const paint = color(value > 0 ? up[i] : down[i]) ?? color(lane(plot.colors, 'color')[i]) ?? 'transparent';
    arrows.push({ time, id: pinePlotId(plot.slot), value, color: paint });
  }
  return arrows;
}

function baseTitle(title: string | null): string {
  return (title ?? '').replace(/\.(open|high|low|close)$/, '');
}

function candlesOf(
  plots: PinePlotSeriesWire[],
  bars: PineBarTime[],
): { plotCandles: NonNullable<IndicatorResult['plotCandles']>; plotBars: NonNullable<IndicatorResult['plotBars']> } {
  const groups = new Map<string, { kind: 'candle' | 'bar'; open?: PinePlotSeriesWire; high?: PinePlotSeriesWire; low?: PinePlotSeriesWire; close?: PinePlotSeriesWire }>();
  for (const plot of plots) {
    if (plot.style.kind !== 'plot_candle' && plot.style.kind !== 'plot_bar') continue;
    const title = plot.title ?? '';
    const field = /\.(open|high|low|close)$/.exec(title)?.[1];
    if (!field) continue;
    const base = baseTitle(title);
    const key = `${plot.style.kind}|${base}`;
    const group = groups.get(key) ?? { kind: plot.style.kind === 'plot_bar' ? 'bar' : 'candle' };
    group[field as 'open' | 'high' | 'low' | 'close'] = plot;
    groups.set(key, group);
  }

  const plotCandles: NonNullable<IndicatorResult['plotCandles']> = {};
  const plotBars: NonNullable<IndicatorResult['plotBars']> = {};
  for (const [key, group] of groups) {
    const base = key.slice(key.indexOf('|') + 1);
    const id = group.kind === 'bar' ? pineBarId(base) : pineCandleId(base);
    const data: Record<string, unknown>[] = [];
    for (let i = 0; i < bars.length; i++) {
      const open = numeric(group.open?.values[i]);
      const high = numeric(group.high?.values[i]);
      const low = numeric(group.low?.values[i]);
      const close = numeric(group.close?.values[i]);
      if (open === undefined || high === undefined || low === undefined || close === undefined) continue;
      const paint = color(lane(group.open?.colors, 'color')[i]) ?? color(lane(group.close?.colors, 'color')[i]);
      const row: Record<string, unknown> = { time: bars[i].time, open, high, low, close };
      if (paint) row.color = paint;
      data.push(row);
    }
    if (group.kind === 'bar') plotBars[id] = data as unknown as NonNullable<IndicatorResult['plotBars']>[string];
    else plotCandles[id] = data as unknown as NonNullable<IndicatorResult['plotCandles']>[string];
  }
  return { plotCandles, plotBars };
}

function visualsOf(
  visuals: PineVisualSeriesWire[],
  bars: PineBarTime[],
): { bgColors: NonNullable<IndicatorResult['bgColors']>; barColors: NonNullable<IndicatorResult['barColors']> } {
  const bgColors: NonNullable<IndicatorResult['bgColors']> = [];
  const barColors: NonNullable<IndicatorResult['barColors']> = [];
  for (const visual of visuals) {
    const paints = lane(visual.colors, 'color');
    for (let i = 0; i < paints.length; i++) {
      const paint = color(paints[i]);
      const time = barTime(bars, i);
      if (!paint || time === undefined) continue;
      if (visual.style.kind === 'bgcolor') {
        bgColors.push({ time, color: paint, id: pineVisualId(visual.slot), forceOverlay: visual.style.forceOverlay || undefined });
      } else if (visual.style.kind === 'barcolor') {
        barColors.push({ time, color: paint, id: pineVisualId(visual.slot) });
      }
    }
  }
  return { bgColors, barColors };
}

function fillsOf(wire: PineRunResultWire, bars: PineBarTime[]): NonNullable<IndicatorResult['fills']> {
  return (wire.fills ?? []).map((fill, index) => {
    const paints = lane(fill.colors, 'color');
    const colors: string[] = [];
    for (let i = 0; i < bars.length; i++) colors.push(color(paints[i]) ?? 'transparent');
    return {
      id: pineFillId(index),
      plot1: pinePlotId(fill.plot1),
      plot2: pinePlotId(fill.plot2),
      options: { title: fill.title ?? undefined },
      colors,
    };
  });
}

type LineData = NonNullable<IndicatorResult['lines']>[number];
type LabelData = NonNullable<IndicatorResult['labels']>[number];
type BoxData = NonNullable<IndicatorResult['boxes']>[number];
type PolylineData = NonNullable<IndicatorResult['polylines']>[number];
type TableData = NonNullable<IndicatorResult['tables']>[number];
type TableCellData = NonNullable<IndicatorResult['tables']>[number]['cells'][number];

function fieldNumber(fields: Record<string, PineValue>, key: string): number | undefined {
  return numeric(fields[key]);
}

function fieldString(fields: Record<string, PineValue>, key: string): string | undefined {
  const value = fields[key];
  return typeof value === 'string' ? value : undefined;
}

function fieldBool(fields: Record<string, PineValue>, key: string): boolean | undefined {
  const value = fields[key];
  return typeof value === 'boolean' ? value : undefined;
}

function xTime(fields: Record<string, PineValue>, key: string, bars: PineBarTime[]): number | undefined {
  const value = fieldNumber(fields, key);
  if (value === undefined) return undefined;
  const xloc = fieldString(fields, 'xloc') ?? 'xloc.bar_index';
  if (xloc.includes('bar_time')) return value / 1000;
  return bars[Math.trunc(value)]?.time;
}

function pineLineStyle(style: string | undefined): LineData['style'] {
  switch (style) {
    case 'line.style_dashed':
      return 'dashed';
    case 'line.style_dotted':
      return 'dotted';
    case 'line.style_arrow_left':
      return 'arrow_left';
    case 'line.style_arrow_right':
      return 'arrow_right';
    case 'line.style_arrow_both':
      return 'arrow_both';
    default:
      return 'solid';
  }
}

function pineExtend(value: string | undefined): 'none' | 'left' | 'right' | 'both' {
  const token = value?.replace('extend.', '');
  return token === 'left' || token === 'right' || token === 'both' ? token : 'none';
}

function pineLabelStyle(value: string | undefined): LabelData['style'] {
  const token = value?.replace('label.style_', '');
  return token ? (token as LabelData['style']) : undefined;
}

function pineTextAlign(value: string | undefined): 'left' | 'center' | 'right' | undefined {
  const token = value?.replace('text.align_', '');
  return token === 'left' || token === 'right' || token === 'center' ? token : undefined;
}

function pineTextVAlign(value: string | undefined): 'top' | 'center' | 'bottom' | undefined {
  const token = value?.replace('text.align_', '');
  return token === 'top' || token === 'bottom' || token === 'center' ? token : undefined;
}

function pineTextWrap(value: string | undefined): 'none' | 'auto' | undefined {
  const token = value?.replace('text.wrap_', '');
  return token === 'none' || token === 'auto' ? token : undefined;
}

function pineTablePosition(value: string | undefined): TableData['position'] {
  const token = value?.replace('position.', '') ?? '';
  const allowed = [
    'top_left',
    'top_center',
    'top_right',
    'middle_left',
    'middle_center',
    'middle_right',
    'bottom_left',
    'bottom_center',
    'bottom_right',
  ] as const;
  return (allowed as readonly string[]).includes(token) ? (token as TableData['position']) : 'top_right';
}

function drawingsOf(wire: PineDrawingsWire | undefined, bars: PineBarTime[]) {
  const lines: LineData[] = [];
  const labels: LabelData[] = [];
  const boxes: BoxData[] = [];
  const polylines: PolylineData[] = [];
  const linefills: NonNullable<IndicatorResult['linefills']> = [];
  const tables: TableData[] = [];
  const lineById = new Map<number, LineData>();

  for (const drawing of wire?.lines ?? []) {
    const time1 = xTime(drawing.fields, 'x1', bars);
    const time2 = xTime(drawing.fields, 'x2', bars);
    const price1 = fieldNumber(drawing.fields, 'y1');
    const price2 = fieldNumber(drawing.fields, 'y2');
    if (time1 === undefined || time2 === undefined || price1 === undefined || price2 === undefined) continue;
    const line: LineData = {
      time1,
      price1,
      time2,
      price2,
      color: fieldString(drawing.fields, 'color'),
      width: fieldNumber(drawing.fields, 'width'),
      style: pineLineStyle(fieldString(drawing.fields, 'style')),
      extend: pineExtend(fieldString(drawing.fields, 'extend')),
      forceOverlay: fieldBool(drawing.fields, 'force_overlay') || undefined,
    };
    lineById.set(drawing.id, line);
    lines.push(line);
  }

  for (const drawing of wire?.labels ?? []) {
    const time = xTime(drawing.fields, 'x', bars);
    const price = fieldNumber(drawing.fields, 'y');
    if (time === undefined || price === undefined) continue;
    labels.push({
      time,
      price,
      text: fieldString(drawing.fields, 'text') ?? '',
      color: fieldString(drawing.fields, 'color'),
      textColor: fieldString(drawing.fields, 'textcolor'),
      style: pineLabelStyle(fieldString(drawing.fields, 'style')),
      size: fieldString(drawing.fields, 'size') as LabelData['size'],
      yloc: (fieldString(drawing.fields, 'yloc')?.replace('yloc.', '') as LabelData['yloc']) ?? undefined,
      textAlign: pineTextAlign(fieldString(drawing.fields, 'textalign')),
      tooltip: fieldString(drawing.fields, 'tooltip') || undefined,
      forceOverlay: fieldBool(drawing.fields, 'force_overlay') || undefined,
    });
  }

  for (const drawing of wire?.boxes ?? []) {
    const time1 = xTime(drawing.fields, 'left', bars);
    const time2 = xTime(drawing.fields, 'right', bars);
    const price1 = fieldNumber(drawing.fields, 'top');
    const price2 = fieldNumber(drawing.fields, 'bottom');
    if (time1 === undefined || time2 === undefined || price1 === undefined || price2 === undefined) continue;
    boxes.push({
      time1,
      price1,
      time2,
      price2,
      bgColor: fieldString(drawing.fields, 'bgcolor'),
      borderColor: fieldString(drawing.fields, 'border_color'),
      borderWidth: fieldNumber(drawing.fields, 'border_width'),
      borderStyle: pineLineStyle(fieldString(drawing.fields, 'border_style')) as BoxData['borderStyle'],
      text: fieldString(drawing.fields, 'text') || undefined,
      textColor: fieldString(drawing.fields, 'text_color'),
      textSize: fieldString(drawing.fields, 'text_size') as BoxData['textSize'],
      textHAlign: pineTextAlign(fieldString(drawing.fields, 'text_halign')),
      textVAlign: pineTextVAlign(fieldString(drawing.fields, 'text_valign')),
      textWrap: pineTextWrap(fieldString(drawing.fields, 'text_wrap')),
      extend: pineExtend(fieldString(drawing.fields, 'extend')),
      forceOverlay: fieldBool(drawing.fields, 'force_overlay') || undefined,
    });
  }

  for (const drawing of wire?.polylines ?? []) {
    const points = (drawing.points ?? [])
      .map((point) => {
        const price = numeric(point.price);
        const index = numeric(point.index);
        const rawTime = numeric(point.time);
        const time = rawTime !== undefined ? rawTime / 1000 : index === undefined ? undefined : bars[Math.trunc(index)]?.time;
        if (price === undefined || time === undefined) return undefined;
        return { time, price };
      })
      .filter((point): point is { time: number; price: number } => point !== undefined);
    if (points.length === 0) continue;
    polylines.push({
      points,
      curved: fieldBool(drawing.fields, 'curved'),
      closed: fieldBool(drawing.fields, 'closed'),
      lineColor: fieldString(drawing.fields, 'line_color'),
      fillColor: fieldString(drawing.fields, 'fill_color'),
      lineStyle: pineLineStyle(fieldString(drawing.fields, 'line_style')) as PolylineData['lineStyle'],
      lineWidth: fieldNumber(drawing.fields, 'line_width'),
      forceOverlay: fieldBool(drawing.fields, 'force_overlay') || undefined,
    });
  }

  for (const drawing of wire?.linefills ?? []) {
    const [left, right] = drawing.lineRefs ?? [null, null];
    const line1 = left === null ? undefined : lineById.get(left);
    const line2 = right === null ? undefined : lineById.get(right);
    if (!line1 || !line2) continue;
    linefills.push({ line1, line2, color: fieldString(drawing.fields, 'color') });
  }

  for (const drawing of wire?.tables ?? []) {
    const cells: TableCellData[] = (drawing.cells ?? []).map((cell) => {
      const attrs = cell.attrs;
      const mapped: TableCellData = {
        row: Number(cell.row),
        column: Number(cell.column),
        text: String(attrs.text ?? ''),
        bgColor: typeof attrs.bgcolor === 'string' ? attrs.bgcolor : undefined,
        textColor: typeof attrs.text_color === 'string' ? attrs.text_color : undefined,
      };
      const size = fieldString(attrs, 'text_size')?.replace(/^size\./, '');
      if (size) mapped.textSize = size as TableCellData['textSize'];
      const width = numeric(attrs.width);
      if (width) mapped.width = width;
      const height = numeric(attrs.height);
      if (height) mapped.height = height;
      const textHAlign = fieldString(attrs, 'text_halign')?.replace(/^text\.align_/, '');
      if (textHAlign === 'left' || textHAlign === 'center' || textHAlign === 'right') mapped.textHAlign = textHAlign;
      const textVAlign = fieldString(attrs, 'text_valign')?.replace(/^text\.align_/, '');
      if (textVAlign === 'top' || textVAlign === 'center' || textVAlign === 'bottom') mapped.textVAlign = textVAlign;
      const tooltip = fieldString(attrs, 'tooltip');
      if (tooltip) mapped.tooltip = tooltip;
      const fontFamily = fieldString(attrs, 'text_font_family')?.replace(/^font\.family_/, '');
      if (fontFamily === 'default' || fontFamily === 'monospace') mapped.fontFamily = fontFamily;
      const formatting = fieldString(attrs, 'text_formatting')?.replace(/^text\.format_/, '');
      if (formatting === 'none') mapped.textFormatting = 0;
      else if (formatting === 'bold') mapped.textFormatting = 1;
      else if (formatting === 'italic') mapped.textFormatting = 2;
      return mapped;
    });
    tables.push({
      position: pineTablePosition(fieldString(drawing.fields, 'position')),
      columns: fieldNumber(drawing.fields, 'columns') ?? 0,
      rows: fieldNumber(drawing.fields, 'rows') ?? 0,
      cells,
      bgColor: fieldString(drawing.fields, 'bgcolor'),
      frameColor: fieldString(drawing.fields, 'frame_color'),
      frameWidth: fieldNumber(drawing.fields, 'frame_width'),
      borderColor: fieldString(drawing.fields, 'border_color'),
      borderWidth: fieldNumber(drawing.fields, 'border_width'),
      forceOverlay: fieldBool(drawing.fields, 'force_overlay') || undefined,
    });
  }

  return { lines, labels, boxes, polylines, linefills, tables };
}

/**
 * Map one Pine run to the renderer result. `meta` is the compiled surface
 * (titles/overlays); it may be absent while the editor compiles.
 */
export function pineRunToIndicatorResult(
  envelope: PineRunEnvelopeWire,
  meta: ScriptCompiledMeta | undefined,
  bars: PineBarTime[],
): PineMappedRun {
  const wire = envelope.result;
  const plots: IndicatorResult['plots'] = {};
  const markers: NonNullable<IndicatorResult['markers']> = [];
  const arrows: NonNullable<IndicatorResult['arrows']> = [];

  for (const plot of wire.plots) {
    switch (plot.style.kind) {
      case 'plot':
        plots[pinePlotId(plot.slot)] = pointsOf(plot, bars);
        break;
      case 'plot_shape':
      case 'plot_char':
        markers.push(...markersOf(plot, bars));
        break;
      case 'plot_arrow':
        arrows.push(...arrowsOf(plot, bars));
        break;
      default:
        break;
    }
  }

  const { plotCandles, plotBars } = candlesOf(wire.plots, bars);
  const { bgColors, barColors } = visualsOf(wire.visuals ?? [], bars);
  const result: IndicatorResult = {
    metadata: {
      title: meta?.title ?? '',
      shorttitle: meta?.shortTitle,
      overlay: meta?.overlay ?? false,
    },
    plots,
  };
  const fills = fillsOf(wire, bars);
  if (fills.length) result.fills = fills;
  if (markers.length) result.markers = markers;
  if (arrows.length) result.arrows = arrows;
  if (Object.keys(plotCandles).length) result.plotCandles = plotCandles;
  if (Object.keys(plotBars).length) result.plotBars = plotBars;
  if (bgColors.length) result.bgColors = bgColors;
  if (barColors.length) result.barColors = barColors;

  const drawings = drawingsOf(wire.drawings, bars);
  if (drawings.lines.length) result.lines = drawings.lines;
  if (drawings.labels.length) result.labels = drawings.labels;
  if (drawings.boxes.length) result.boxes = drawings.boxes;
  if (drawings.polylines.length) result.polylines = drawings.polylines;
  if (drawings.linefills.length) result.linefills = drawings.linefills;
  if (drawings.tables.length) result.tables = drawings.tables;

  return {
    result,
    fullRunReason: envelope.fullRunReason,
    runtimeErrors: wire.runtimeErrors,
    diagnostics: wire.diagnostics,
    logs: (wire.logs ?? []).map((log) => ({ bar: log.bar, time: bars[log.bar]?.time ?? 0, level: log.level, message: log.message })),
    alerts: wire.alerts ?? [],
    strategy: wire.strategy,
  };
}


