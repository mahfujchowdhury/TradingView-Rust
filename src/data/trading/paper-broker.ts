/*
 * Paper broker: paper trading on a chart's real-time data outside Bar Replay.
 *
 * The chart feeds it its live bars (window/chart/view/live.ts), at most one
 * update a second and only when the price path moved. The account is the same
 * ReplayAccount the replay broker uses, so market orders fill at the latest
 * price, limit / stop orders and brackets are checked on the live path, and
 * the report is the same strategy report.
 *
 * One account per chart, kept while paper trading is on. A symbol change opens
 * a new account; an interval change keeps it.
 */
import { createRoot, createSignal } from "solid-js";
import type { BacktestReport, Bar } from "../../backtester/types";
import { DEFAULT_SYMBOL } from "../../backtester/types";
import { bidAskFor } from "../bid-ask";
import { getTickerInfo, isEconomicSymbol, isLocalSymbol } from "../datafeed";
import { translate } from "../../i18n/translator";
import * as kv from "../kv";
import { symbolSessions } from "../session";
import { strategyTester } from "../strategy-tester-store";
import { ALL_CAPABILITIES, ANY_INSTRUMENT, type Instrument, type TradingCapabilities } from "./capabilities";
import { liveFeedUpdate, type LiveFeed } from "./paper-feed";
import { DEFAULT_REPLAY_SETTINGS, ReplayAccount, type ReplaySettings } from "./replay-account";
import type { Tradability } from "./replay-broker";
import type { ExitLevel, OrderRequest, TradingEvent, TradingExecution, TradingOrder, TradingPosition, TradingQuote } from "./types";

const ENABLED_KEY = "ot:paper-trading:on";
const DEFAULTS_KEY = "ot:paper-trading:defaults";
/** A chart feeds the account at most this often (ms): a live chart updates far more. */
const FEED_MS = 1000;

type SymbolMeta = {
  mintick: number;
  pointValue: number;
  timezone: string;
  currency: string | null;
  description: string;
  iconUrl: string | null;
  symbolType: string | null;
};

function readDefaults(): ReplaySettings {
  try {
    const v = JSON.parse(kv.getItem(DEFAULTS_KEY) ?? "null") as Partial<ReplaySettings> | null;
    return { ...DEFAULT_REPLAY_SETTINGS, ...(v ?? {}) };
  } catch {
    return DEFAULT_REPLAY_SETTINGS;
  }
}

export const paperBroker = createRoot(() => {
  const [enabled, setEnabledSignal] = createSignal(kv.getItem(ENABLED_KEY) === "1");
  const [version, setVersion] = createSignal(0);
  const bump = () => setVersion((v) => v + 1);

  const accounts = new Map<number, ReplayAccount>();
  /** Last bar of each chart (the account's next update starts there). */
  const panes = new Map<number, { symbol: string; last: Bar | null }>();
  const metas = new Map<string, SymbolMeta | "loading">();
  const settingsByPane = new Map<number, ReplaySettings>();
  const listeners = new Set<(e: TradingEvent) => void>();
  /** What each chart fed last: the coalesced update starts here. */
  const feeds = new Map<number, LiveFeed>();

  const meta = (symbol: string): SymbolMeta | null => {
    version();
    const m = metas.get(symbol);
    if (m === "loading") return null;
    if (m) return m;
    metas.set(symbol, "loading");
    void Promise.all([getTickerInfo(symbol).catch(() => null), symbolSessions(symbol).catch(() => null)]).then(([info, sess]) => {
      metas.set(symbol, {
        mintick: sess?.mintick ?? 0.01,
        pointValue: sess?.pointValue ?? 1,
        timezone: sess?.timeZone ?? DEFAULT_SYMBOL.timezone,
        currency: isEconomicSymbol(symbol)
          ? null
          : (info?.currency ?? "").toUpperCase() || (isLocalSymbol(symbol) ? "USD" : null),
        description: info?.name ?? symbol,
        iconUrl: info?.iconUrl ?? null,
        symbolType: info?.symbolType ?? null,
      });
      bump();
    });
    return null;
  };

  const emit = (acc: ReplayAccount) => {
    for (const e of acc.takeEvents()) for (const l of listeners) l(e);
  };

  const settingsOf = (paneId: number): ReplaySettings => settingsByPane.get(paneId) ?? readDefaults();
  const currencyOf = (s: ReplaySettings, m: SymbolMeta | null) => (s.currency !== "NONE" ? s.currency : m?.currency ?? "USD");

  const accountOf = (paneId: number, create: boolean): ReplayAccount | null => {
    const p = panes.get(paneId);
    let acc = accounts.get(paneId) ?? null;
    if (acc && p && acc.symbol !== p.symbol) {
      accounts.delete(paneId);
      feeds.delete(paneId);
      acc = null;
    }
    if (acc || !create || !p?.last) return acc;
    const m = meta(p.symbol);
    if (!m || !m.currency) return null;
    const s = settingsOf(paneId);
    acc = new ReplayAccount(
      p.symbol,
      { ...DEFAULT_SYMBOL, mintick: m.mintick, pointValue: m.pointValue, timezone: m.timezone, qtyStep: 0.01 },
      s,
      currencyOf(s, m),
      p.last,
    );
    accounts.set(paneId, acc);
    feeds.set(paneId, { time: p.last.time, close: p.last.close, high: p.last.high, low: p.last.low, at: Date.now() });
    return acc;
  };

  const activeId = (): number | null => {
    version();
    const raw = strategyTester.activeChartId();
    const id = raw === null ? NaN : Number(raw);
    return Number.isFinite(id) && panes.has(id) ? id : null;
  };

  const tradabilityOf = (paneId: number | null): Tradability => {
    version();
    if (!enabled()) return { ok: false, reason: "launch", title: translate("Trading is off"), text: translate("Turn trading on in the Trade menu to place orders.") };
    if (paneId === null) return { ok: false, reason: "launch", title: "", text: translate("Select a chart to trade its symbol.") };
    const p = panes.get(paneId);
    if (!p?.last) return { ok: false, reason: "loading", title: "", text: "" };
    const m = meta(p.symbol);
    if (!m) return { ok: false, reason: "loading", title: "", text: "" };
    if (!m.currency) return { ok: false, reason: "symbol", title: "", text: translate("This symbol can’t be traded.") };
    return { ok: true, reason: "ok", title: "", text: "" };
  };

  const withActive = <T>(fn: (acc: ReplayAccount) => T, paneId = activeId()): T | null => {
    if (paneId === null || !tradabilityOf(paneId).ok) return null;
    const acc = accountOf(paneId, true);
    if (!acc) return null;
    const out = fn(acc);
    emit(acc);
    bump();
    return out;
  };

  const applySettings = (s: ReplaySettings, paneId = activeId()) => {
    if (paneId === null) return;
    settingsByPane.set(paneId, s);
    const acc = accounts.get(paneId);
    if (acc) {
      const p = panes.get(paneId);
      acc.applySettings(s, currencyOf(s, p ? meta(p.symbol) : null));
    }
    bump();
  };

  return {
    version,
    /** Paper trading on / off (the Trade menu). */
    enabled,
    setEnabled(on: boolean) {
      if (enabled() === on) return;
      kv.setItem(ENABLED_KEY, on ? "1" : "0");
      setEnabledSignal(on);
      bump();
    },

    /** A chart's live bar (or its last loaded bar). */
    paneBar(paneId: number, symbol: string, bar: Bar) {
      if (!symbol) return;
      const p = panes.get(paneId);
      if (p && p.symbol !== symbol) {
        accounts.delete(paneId);
        feeds.delete(paneId);
      }
      panes.set(paneId, { symbol, last: bar });
      if (!enabled()) return;
      const acc = accountOf(paneId, true);
      if (!acc) {
        bump();
        return;
      }
      const now = Date.now();
      const f = feeds.get(paneId);
      if (f && now - f.at < FEED_MS) return;
      const next = liveFeedUpdate(f, bar, now);
      feeds.set(paneId, next.feed);
      if (next.delta) {
        acc.update(next.delta);
        emit(acc);
      }
      bump();
    },
    /** A chart is gone. */
    paneStopped(paneId: number) {
      panes.delete(paneId);
      accounts.delete(paneId);
      feeds.delete(paneId);
      bump();
    },

    activePane: activeId,
    tradability: () => tradabilityOf(activeId()),
    capabilities: (): TradingCapabilities => ALL_CAPABILITIES,
    instrument: (paneId?: number | null): Instrument => {
      version();
      const id = paneId ?? activeId();
      const sym = id !== null ? panes.get(id)?.symbol : undefined;
      const pv = sym ? meta(sym)?.pointValue : undefined;
      return pv && pv !== 1 ? { ...ANY_INSTRUMENT, pointValue: pv } : ANY_INSTRUMENT;
    },
    symbol: (): string | null => {
      version();
      const id = activeId();
      return id !== null ? panes.get(id)?.symbol ?? null : null;
    },
    description(symbol: string): string {
      return meta(symbol)?.description ?? symbol;
    },
    iconUrl(symbol: string): string | null {
      return meta(symbol)?.iconUrl ?? null;
    },
    isStock(symbol: string): boolean {
      return meta(symbol)?.symbolType === "stock";
    },
    quote: (): TradingQuote | null => {
      version();
      const id = activeId();
      if (id === null) return null;
      const p = panes.get(id);
      if (!p?.last) return null;
      const m = meta(p.symbol);
      const tick = m?.mintick ?? 0.01;
      const acc = accounts.get(id);
      const last = acc && acc.symbol === p.symbol ? acc.last : Math.round(p.last.close / tick) * tick;
      const ba = bidAskFor(p.symbol);
      return { symbol: p.symbol, bid: ba?.bid ?? last, ask: ba?.ask ?? last, last, minTick: tick };
    },
    currency: (paneId = activeId()): string => {
      version();
      if (paneId === null) return "USD";
      const acc = accounts.get(paneId);
      if (acc) return acc.currency;
      const p = panes.get(paneId);
      return currencyOf(settingsOf(paneId), p ? meta(p.symbol) : null);
    },
    position(paneId: number): TradingPosition | null {
      version();
      return accountOf(paneId, false)?.position() ?? null;
    },
    orders(paneId: number): TradingOrder[] {
      version();
      return accountOf(paneId, false)?.orders() ?? [];
    },
    executions(paneId: number): TradingExecution[] {
      version();
      return accountOf(paneId, false)?.executions() ?? [];
    },
    balance(): number {
      version();
      const id = activeId();
      const acc = id !== null ? accountOf(id, false) : null;
      const capital = (id === null ? readDefaults() : settingsOf(id)).initialCapital;
      return capital + (acc && acc.hasExecutions ? acc.report().performance.all.netProfit : 0);
    },
    report(): BacktestReport | null {
      version();
      const id = activeId();
      if (id === null) return null;
      const acc = accountOf(id, false);
      return acc && acc.hasExecutions ? acc.report() : null;
    },

    place: (req: OrderRequest) => withActive((a) => a.place(req)),
    modify: (id: string, req: OrderRequest, paneId?: number) => withActive((a) => a.modify(id, req), paneId),
    cancel: (id: string, paneId?: number) => withActive((a) => a.cancel(id), paneId),
    closePosition: (qty: number | null = null, paneId?: number) => withActive((a) => a.closePosition(qty), paneId),
    reverse: (paneId?: number) => withActive((a) => a.reverse(), paneId),
    setPositionBrackets: (tp: number | null, sl: number | null, paneId?: number) => withActive((a) => a.setPositionBrackets(tp, sl), paneId),
    setPositionExitLevels: (levels: ExitLevel[], paneId?: number) => withActive((a) => a.setPositionExitLevels(levels), paneId),
    onEvent(fn: (e: TradingEvent) => void): () => void {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    settings: (paneId = activeId()): ReplaySettings => {
      version();
      return paneId === null ? readDefaults() : settingsOf(paneId);
    },
    setSettings: applySettings,
    changeSettings(s: ReplaySettings, _label: string, paneId = activeId()) {
      applySettings(s, paneId);
    },
    saveDefaults(s: ReplaySettings) {
      kv.setItem(DEFAULTS_KEY, JSON.stringify(s));
    },
    factoryDefaults: (): ReplaySettings => ({ ...DEFAULT_REPLAY_SETTINGS }),
  };
});