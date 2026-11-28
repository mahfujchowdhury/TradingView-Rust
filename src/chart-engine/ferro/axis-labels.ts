/*
 * The time axis FerroChart does not draw: labels laid over the canvas from the
 * bar times, in the zone and the language the caller reads them in. FerroChart
 * has no custom axis formatter, so the axis is hidden and this div takes its
 * place (the embed mini chart and the screener charts).
 *
 * A label sits at the x of its bar; the ticks come from `chooseTimeTicks`, so
 * the labels are the app's own (dd/mm/yyyy, exchange zone), not FerroChart's.
 */
import type { IChartApi } from "@ferrochart/core/lightweight-charts";
import { chooseTimeTicks, type TickUnit } from "./time-ticks";

export type AxisLabelsOptions = {
  /** Bar times, UTC seconds, in the chart's order. */
  times: () => readonly number[];
  /** Wall-clock milliseconds of a bar time in the zone its labels are read in. */
  localMs: (sec: number) => number;
  /** Label of the bar that starts `unit`, in the reader's language. */
  label: (sec: number, unit: TickUnit) => string;
  color: string;
  /** CSS font shorthand of the labels. Default `10px/1 "Inter","Segoe UI",sans-serif`. */
  font?: string;
  /** Height reserved for the axis, CSS px. Default 18. */
  height?: number;
  /** Width kept clear on the right (the price scale), CSS px. */
  rightInset?: number;
};

export type AxisLabelsHandle = {
  redraw(): void;
  setColor(color: string): void;
  destroy(): void;
};

/** A time-axis strip for `container`, whose bottom `height` px the chart must leave free. */
export function createAxisLabels(container: HTMLElement, chart: IChartApi, options: AxisLabelsOptions): AxisLabelsHandle {
  const height = options.height ?? 18;
  const axis = document.createElement("div");
  axis.className = "ot-ferro-axis";
  axis.style.cssText =
    `position:absolute;left:0;right:0;bottom:0;height:${height}px;overflow:hidden;pointer-events:none;` +
    `color:${options.color};font:${options.font ?? '10px/1 "Inter","Segoe UI",sans-serif'}`;
  container.append(axis);

  const labels: HTMLSpanElement[] = [];
  let frame: number | null = null;
  let destroyed = false;

  const schedule = () => {
    if (frame !== null || destroyed) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      draw();
    });
  };

  function draw(): void {
    if (destroyed) return;
    const times = options.times();
    const width = container.clientWidth;
    const usable = Math.max(0, width - (options.rightInset ?? 0));
    if (!times.length || usable <= 0) {
      for (const el of labels) el.style.display = "none";
      return;
    }
    const maxTicks = Math.max(2, Math.min(8, Math.floor(usable / 64)));
    const view = chart.timeScale().getVisibleLogicalRange();
    if (!view) {
      for (const el of labels) el.style.display = "none";
      return;
    }
    const ticks = chooseTimeTicks(times, options.localMs, view, {
      maxTicks,
      gap: Math.max(36, usable / maxTicks),
      xOf: (index) => chart.timeScale().logicalToCoordinate(index) ?? 0,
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
      const x = Math.max(half + 1, Math.min(usable - half - 1, chart.timeScale().logicalToCoordinate(tick.index) ?? 0));
      el.style.left = `${x}px`;
    }
  }

  chart.timeScale().subscribeVisibleLogicalRangeChange(schedule);
  const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
  observer?.observe(container);
  schedule();

  return {
    redraw: schedule,
    setColor(color) {
      options.color = color;
      axis.style.color = color;
    },
    destroy() {
      destroyed = true;
      if (frame !== null) cancelAnimationFrame(frame);
      observer?.disconnect();
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(schedule);
      axis.remove();
    },
  };
}
