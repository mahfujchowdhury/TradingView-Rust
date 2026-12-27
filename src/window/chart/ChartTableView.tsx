/*
 * Table view of a chart pane ("Table view" in the legend More menu and the
 * chart menu): the loaded bars as a scrollable table, newest first, with a
 * button back to the chart.
 */
import { For, Show, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import type { OHLC } from "./chart-types";
import type { AxisFmt } from "./view/helpers";
import { chartTableRows } from "./chart-table-model";
import { intervalLabel, isIntradayInterval, splitSymbol } from "../../data/datafeed";
import { fmtVolume } from "../right-rail/watchlist/format";

type Props = {
  getBars: () => readonly OHLC[];
  symbol: string;
  interval: string;
  timeZone: string;
  fmt?: AxisFmt;
  formatPrice: (v: number) => string;
  onClose: () => void;
};

export function ChartTableView(props: Props) {
  // shortcut: the latest 500 loaded bars, main series OHLCV only, refreshed once a second;
  // add study columns and a live push when the table is asked for more.
  const [tick, setTick] = createSignal(0);
  onMount(() => {
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    onCleanup(() => clearInterval(id));
  });
  const rows = createMemo(() => {
    tick();
    return chartTableRows(props.getBars(), {
      timeZone: props.timeZone,
      intraday: isIntradayInterval(props.interval),
      fmt: props.fmt,
      formatPrice: props.formatPrice,
      formatVolume: fmtVolume,
    });
  });

  return (
    <div
      class="ot-chart-table"
      data-name="chart-table-view"
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
    >
      <div class="ot-chart-table__bar">
        <span class="ot-chart-table__title">
          <span data-no-translate>{splitSymbol(props.symbol).ticker}</span>
          <span class="ot-chart-table__sep">·</span>
          <span data-no-translate>{intervalLabel(props.interval)}</span>
        </span>
        <button type="button" class="ot-chart-table__back" onClick={() => props.onClose()}>Back to chart</button>
      </div>
      <div class="ot-chart-table__scroll">
        <Show when={rows().length > 0} fallback={<div class="ot-chart-table__empty">No data</div>}>
          <table class="ot-chart-table__grid">
            <thead>
              <tr>
                <th>Time</th>
                <th>Open</th>
                <th>High</th>
                <th>Low</th>
                <th>Close</th>
                <th>Volume</th>
              </tr>
            </thead>
            <tbody>
              <For each={rows()}>
                {(r) => (
                  <tr>
                    <td class="ot-chart-table__time">{r.time}</td>
                    <td>{r.open}</td>
                    <td>{r.high}</td>
                    <td>{r.low}</td>
                    <td class={`ot-chart-table__close ${r.dir}`}>{r.close}</td>
                    <td>{r.volume}</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </Show>
      </div>
    </div>
  );
}
