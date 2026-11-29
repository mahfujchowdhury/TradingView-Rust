/*
 * PineWASM run lanes -> the `IndicatorResult` the renderer and alerts already
 * consume. Pine gives numeric plots, colour-only visuals, fills, drawings and
 * strategy output; this adapter turns them into the oakscriptjs shapes.
 *
 * Times stay in chart seconds. Pine indicates uses milliseconds; only the
 * `request.*`/timeframe metadata keeps milliseconds, never a chart point.
 */
import type { IndicatorResult } from 'oakscriptjs';
import type { OakCompiledMeta } from '../oakscript/engine-types';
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
  logs: NonNullable<PineRunResultWire['logs']>;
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

function baseTitle(title: string | null, kind: 'plotcandle' | 'plotbar'): string {
  const fallback = kind;
  return (title ?? fallback).replace(/\.(open|high|low|close)$/, '');
}

function candlesOf(
  plots: PinePlotSeriesWire[],
  bars: PineBarTime[],
): { plotCandles: NonNullable<IndicatorResult['plotCandles']>; plotBars: NonNullable<IndicatorResult['plotBars']> } {
  const groups = new Map<string, { kind: 'candle' | 'bar'; open?: PinePlotSeriesWire; high?: PinePlotSeriesWire; low?: PinePlotSeriesWire; close?: PinePlotSeriesWire }>();
  for (const plot of plots) {
    if (plot.style.kind !== 'PlotCandle' && plot.style.kind !== 'PlotBar') continue;
    const title = plot.title ?? '';
    const field = /\.(open|high|low|close)$/.exec(title)?.[1];
    if (!field) continue;
    const base = baseTitle(title, plot.style.kind === 'PlotBar' ? 'plotbar' : 'plotcandle');
    const key = `${plot.style.kind}|${base}`;
    const group = groups.get(key) ?? { kind: plot.style.kind === 'PlotBar' ? 'bar' : 'candle' };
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
    if (group.kind === 'bar') plotBars[id] = data as NonNullable<IndicatorResult['plotBars']>[string];
    else plotCandles[id] = data as NonNullable<IndicatorResult['plotCandles']>[string];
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
      if (visual.style.kind === 'Bgcolor') {
        bgColors.push({ time, color: paint, id: pineVisualId(visual.slot), forceOverlay: visual.style.forceOverlay || undefined });
      } else if (visual.style.kind === 'Barcolor') {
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

/**
 * Map one Pine run to the renderer result. `meta` is the compiled surface
 * (titles/overlays); it may be absent while the editor compiles.
 */
export function pineRunToIndicatorResult(
  envelope: PineRunEnvelopeWire,
  meta: OakCompiledMeta | undefined,
  bars: PineBarTime[],
): PineMappedRun {
  const wire = envelope.result;
  const plots: IndicatorResult['plots'] = {};
  const markers: NonNullable<IndicatorResult['markers']> = [];
  const arrows: NonNullable<IndicatorResult['arrows']> = [];

  for (const plot of wire.plots) {
    switch (plot.style.kind) {
      case 'Plot':
        plots[pinePlotId(plot.slot)] = pointsOf(plot, bars);
        break;
      case 'PlotShape':
      case 'PlotChar':
        markers.push(...markersOf(plot, bars));
        break;
      case 'PlotArrow':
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
      title: meta?.title ?? 'Pine script',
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

  return {
    result,
    fullRunReason: envelope.fullRunReason,
    runtimeErrors: wire.runtimeErrors,
    diagnostics: wire.diagnostics,
    logs: wire.logs ?? [],
    alerts: wire.alerts ?? [],
    strategy: wire.strategy,
  };
}
