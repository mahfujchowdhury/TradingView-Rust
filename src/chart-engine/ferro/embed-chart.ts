/*
 * A small, read-only area chart drawn on FerroChart, with the app's own time
 * axis (language and exchange zone). Used where the chart is a picture of a
 * symbol rather than an analysis surface: the embed's mini chart, and later
 * the other compact charts.
 *
 * FerroChart has no custom axis formatter, so its time axis is hidden and the
 * labels are laid over the canvas from the bar times. Everything else (plot,
 * scaling, crosshair) is FerroChart's.
 */
import { FerroChart, type Series } from "@ferrochart/core";
import { loadFerroChart } from "./loader";
import { chooseTimeTicks, type TickUnit } from "./time-ticks";

export type AreaChartColors = {
  /** Series line and the top of the fill. */
  line: string;
  topFill: string;
  bottomFill: string;
  text: string;
  /** `transparent` lets the panel behind the chart show through. */
  background: string;
};

export type AreaChartOptions = {
  colors: AreaChartColors;
  theme: "light" | "dark";
  /** Wall-clock milliseconds of a bar time (UTC seconds), in the zone its labels are read in. */
  localMs: (sec: number) => number;
  /** Label of the bar that starts `unit`, in the reader's language. */
  label: (sec: number, unit: TickUnit) => string;
  /** Height reserved for the time axis, CSS px. Default 26. */
  axisHeight?: number;
};

export type AreaChartPoint = { time: number; value: number };

export type AreaChartHandle = {
  /** The GPU API FerroChart picked for this canvas. */
  readonly renderer: "webgpu" | "webgl2";
  setData(points: readonly AreaChartPoint[]): void;
  setColors(colors: AreaChartColors): void;
  fitContent(): void;
  destroy(): void;
};

export async function createEmbedAreaChart(container: HTMLElement, options: AreaChartOptions): Promise<AreaChartHandle> {
  // Load first: a failed module load must not leave an empty canvas behind.
  await loadFerroChart();
  const axisHeight = options.axisHeight ?? 26;
  const canvas = document.createElement("canvas");
  canvas.style.cssText =
    `position:absolute;left:0;right:0;top:0;bottom:${axisHeight}px;display:block;width:100%;height:calc(100% - ${axisHeight}px)`;
  const axis = document.createElement("div");
  axis.className = "ot-ferro-axis";
  axis.style.cssText =
    `position:absolute;left:0;right:0;bottom:0;height:${axisHeight}px;overflow:hidden;pointer-events:none;` +
    `font:12px/1 "Inter","Segoe UI",sans-serif;color:${options.colors.text}`;
  if (getComputedStyle(container).position === "static") container.style.position = "relative";
  container.append(canvas, axis);

  let chart: FerroChart;
  let series: Series;
  let colors = options.colors;
  let times: readonly number[] = [];
  let destroyed = false;
  let frame: number | null = null;
  const labels: HTMLSpanElement[] = [];

  try {
    chart = await FerroChart.create(canvas, {
      renderer: "auto",
      theme: {
        base: options.theme,
        background: colors.background,
        text: colors.text,
        line: colors.line,
        axisLine: colors.background,
      },
      priceAxis: false,
      timeAxis: false,
      grid: false,
      padding: 0,
      interaction: { pan: false, zoom: false, crosshair: true },
      crosshairStyle: { vertical: true, horizontal: false, labels: false, dot: { radius: 3 } },
      attributionLogo: false,
    });
    series = chart.addSeries("area", {
      color: colors.line,
      topFill: colors.topFill,
      bottomFill: colors.bottomFill,
      lineWidth: 2,
      lastValueVisible: false,
      priceLineVisible: false,
    });
  } catch (error) {
    canvas.remove();
    axis.remove();
    throw error;
  }

  chart.on("visibleRangeChanged", scheduleAxis);

  const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(scheduleAxis);
  observer?.observe(container);

  function scheduleAxis(): void {
    if (frame !== null || destroyed) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      drawAxis();
    });
  }

  function drawAxis(): void {
    if (destroyed || times.length === 0) return;
    const width = container.clientWidth;
    if (width <= 0) return;
    const maxTicks = Math.max(2, Math.min(8, Math.floor(width / 64)));
    const view = chart.visibleLogicalRange();
    const ticks = chooseTimeTicks(times, options.localMs, view, {
      maxTicks,
      gap: Math.max(36, width / maxTicks),
      xOf: (index) => chart.logicalToCoordinate(index),
    });

    while (labels.length < ticks.length) {
      const el = document.createElement("span");
      el.style.cssText = "position:absolute;top:50%;transform:translate(-50%,-50%);white-space:nowrap";
      axis.append(el);
      labels.push(el);
    }
    for (let i = 0; i < labels.length; i++) {
      const el = labels[i];
      const tick = ticks[i];
      if (!tick) {
        el.style.display = "none";
        continue;
      }
      el.textContent = options.label(times[tick.index], tick.unit);
      el.style.display = "block";
      const half = el.getBoundingClientRect().width / 2;
      const x = Math.max(half + 1, Math.min(width - half - 1, chart.logicalToCoordinate(tick.index)));
      el.style.left = `${x}px`;
    }
  }

  return {
    get renderer() {
      return chart.renderer;
    },
    setData(points) {
      if (destroyed) return;
      const rows = points.filter((p) => Number.isFinite(p.time) && Number.isFinite(p.value));
      times = rows.map((p) => p.time);
      series.setData({
        time: Float64Array.from(rows, (p) => p.time * 1000),
        value: Float64Array.from(rows, (p) => p.value),
      });
      scheduleAxis();
    },
    setColors(next) {
      if (destroyed) return;
      colors = next;
      chart.applyOptions({
        theme: { background: colors.background, text: colors.text, line: colors.line, axisLine: colors.background },
      });
      series.applyOptions({ color: colors.line, topFill: colors.topFill, bottomFill: colors.bottomFill });
      axis.style.color = colors.text;
    },
    fitContent() {
      if (destroyed) return;
      chart.fitContent();
      scheduleAxis();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (frame !== null) cancelAnimationFrame(frame);
      observer?.disconnect();
      chart.off("visibleRangeChanged", scheduleAxis);
      chart.destroy();
      canvas.remove();
      axis.remove();
    },
  };
}
