/*
 * Paper trading report panel body (Bar Replay, or paper trading on a live
 * chart): the strategy report of the focused chart's paper account. Two icon tabs, Strategy
 * report (the Strategy Tester metrics) and List of trades (the trades table,
 * its Signal column titled "Order type"); "No data here, yet" until the first
 * trade.
 */
import { Show, createMemo } from "solid-js";
import { Icon } from "../../components/Icon";
import { Tooltip } from "../../components/Tooltip";
import { paperBroker } from "../../data/trading/paper-broker";
import { replayBroker } from "../../data/trading/replay-broker";
import { tradingUi } from "../../data/trading/trading-ui";
import { translate } from "../../i18n/translator";
import { MetricsView } from "../strategy-tester/MetricsView";
import { TradesView } from "../strategy-tester/TradesView";

/** Above this content height the empty state has its picture (the reference app: 300 px). */
const EMPTY_ICON_HEIGHT = 300;

/** Empty state picture (drawn for this app): a chart window with a replay badge. */
const EmptyIcon = () => (
  <svg class="rt-empty-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120" aria-hidden="true">
    <g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
      <path d="M70 96H22a14 14 0 0 1-14-14V30a14 14 0 0 1 14-14h70a14 14 0 0 1 14 14v34" />
      <path d="M22 70l16-18 14 10 18-22 14 12" />
      <circle cx="92" cy="90" r="20" />
    </g>
    <path fill="currentColor" d="M92 81v18l-10-9zM103 81v18l-10-9z" />
  </svg>
);

/** Below this content height the empty state shows nothing (the reference app: 100 px). */
const EMPTY_MIN_HEIGHT = 100;

type Props = {
  /** Paper trading on a live chart instead of Bar Replay. */
  paper?: boolean;
  intraday: boolean;
  intervalSec: number;
  interval: string;
  /** Focused chart symbol (EXCHANGE:TICKER) when no account symbol is known. */
  symbol: string;
  /** Report content height (px): the empty state needs room. */
  height: number;
  onShowOnChart: (timeSec: number) => void;
};

export function ReplayTradingReport(props: Props) {
  const tradingBroker = () => (props.paper ? paperBroker : replayBroker);
  const report = createMemo(() => tradingBroker().report());
  const symbol = () => tradingBroker().symbol() ?? props.symbol;
  const title = () => (props.paper ? translate("Paper trading") : "Replay Trading");

  return (
    <Show
      when={report()}
      fallback={
        <Show when={props.height > EMPTY_MIN_HEIGHT}>
          <div class="rt-empty" data-name="replay-trading-empty">
            {/* A 120 px picture above the texts when the panel is taller than 300 px (reference app). */}
            <Show when={props.height > EMPTY_ICON_HEIGHT}>
              <EmptyIcon />
            </Show>
            <div class="rt-empty-title">No data here, yet</div>
            <Show when={!props.paper}>
              <div class="rt-empty-text">Choose a bar or date in Bar Replay and place at least one trade to see results.</div>
            </Show>
          </div>
        </Show>
      }
    >
      {(r) => (
        <div class="rt-report" data-name="replay-trading-report">
          <div class="rt-toolbar">
            <div class="st-light-tabs" role="tablist">
              <Tooltip text="Strategy report" side="bottom">
                <button
                  type="button"
                  role="tab"
                  class="st-light-tab"
                  classList={{ "is-selected": tradingUi.reportView() === "report" }}
                  aria-selected={tradingUi.reportView() === "report"}
                  aria-label="Strategy report"
                  onClick={() => tradingUi.setReportView("report")}
                >
                  <Icon name="st-toolbar-tab-metrics" size={18} />
                </button>
              </Tooltip>
              <Tooltip text="List of trades" side="bottom">
                <button
                  type="button"
                  role="tab"
                  class="st-light-tab"
                  classList={{ "is-selected": tradingUi.reportView() === "trades" }}
                  aria-selected={tradingUi.reportView() === "trades"}
                  aria-label="List of trades"
                  onClick={() => tradingUi.setReportView("trades")}
                >
                  <Icon name={tradingUi.reportView() === "trades" ? "st-toolbar-tab-trades-selected" : "st-toolbar-tab-trades"} size={18} />
                </button>
              </Tooltip>
            </div>
          </div>
          <div class="st-report-body">
            <Show
              when={tradingUi.reportView() === "report"}
              fallback={
                <TradesView
                  report={r()}
                  intraday={props.intraday}
                  onShowOnChart={props.onShowOnChart}
                  title={title()}
                  symbol={symbol()}
                  interval={props.interval}
                  signalLabel="Order type"
                />
              }
            >
              <MetricsView report={r()} intraday={props.intraday} intervalSec={props.intervalSec} onShowOnChart={props.onShowOnChart} symbol={symbol()} />
            </Show>
          </div>
        </div>
      )}
    </Show>
  );
}
