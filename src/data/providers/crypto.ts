/*
 * Crypto frontend presentation adapter — mirrors the backend `crypto` provider
 * (Binance spot / Hyperliquid perpetuals, `data/provider/crypto.rs`).
 *
 * Symbols carry their source: "BINANCE:BTCUSDT", "HYPERLIQUID:BTC". A bare
 * ticker belongs to Binance; the backend adds the USDT quote when it is
 * missing. Search rows are all the Crypto tab's, so the type chip offers just
 * "All types" and "Crypto".
 */
import type { SymbolSearchResult } from "../../bindings";
import type { SymbolRow, TypeFilter } from "../symbol-search";

/** Bare tickers with no "EXCHANGE:" prefix default to this exchange. */
export const defaultExchange = "BINANCE";

const DISPLAY_NAMES: Record<string, string> = {
  BINANCE: "Binance",
  BINANCEFUT: "Binance Futures",
  HYPERLIQUID: "Hyperliquid",
  HL: "Hyperliquid",
};

/** Display name of a source code; unknown codes fall through. */
export function exchangeName(code: string | null | undefined): string {
  if (!code) return "";
  return DISPLAY_NAMES[code.toUpperCase()] ?? code;
}

/** Exchange prefix of a symbol's full name (the symbol's identity). */
export function exchangeCode(code: string | null | undefined): string {
  if (!code) return defaultExchange;
  return code.toUpperCase();
}

export const typeFilters: TypeFilter[] = [
  { label: "All types", code: null },
  { label: "Crypto", code: "crypto" },
];

/** One raw search result as a dialog row. The crypto source carries its own
 *  market: Hyperliquid's main book is perpetuals (Futures tab) and its "xyz"
 *  builder markets are tokenized shares (Stocks tab, Crypto type); Binance
 *  lists spot pairs (Crypto tab). */
export function searchResultToRow(r: SymbolSearchResult): SymbolRow {
  const code = exchangeCode(r.exchange);
  const hyperliquid = code === "HYPERLIQUID";
  const futures = hyperliquid || code === "BINANCEFUT";
  const tokenized = hyperliquid && r.ticker.includes(":");
  return {
    symbolName: `${code}:${r.ticker}`,
    ticker: r.ticker,
    description: r.name ?? "",
    marketType: tokenized ? "crypto" : futures ? "futures" : "crypto",
    exchange: code,
    exchangeTooltip: exchangeName(code) || code,
    primaryExchange: true,
    category: tokenized ? "stocks" : futures ? "futures" : "crypto",
  };
}

export function migrateTypeCode(code: string): string {
  return code;
}

/** The empty search box: the majors and the Hyperliquid tokenized shares
 *  (HIP-3 "xyz" DEX). The full catalog is searched once a query is typed. */
const POPULAR: [exchange: string, ticker: string, name: string][] = [
  ["BINANCE", "BTCUSDT", "BTC/USDT"],
  ["BINANCE", "ETHUSDT", "ETH/USDT"],
  ["BINANCE", "SOLUSDT", "SOL/USDT"],
  ["BINANCE", "BNBUSDT", "BNB/USDT"],
  ["BINANCE", "XRPUSDT", "XRP/USDT"],
  ["BINANCEFUT", "BTCUSDT", "BTC/USDT"],
  ["BINANCEFUT", "ETHUSDT", "ETH/USDT"],
  ["BINANCEFUT", "SOLUSDT", "SOL/USDT"],
  ["HYPERLIQUID", "BTC", "BTC/USD"],
  ["HYPERLIQUID", "ETH", "ETH/USD"],
  ["HYPERLIQUID", "SOL", "SOL/USD"],
  ["HYPERLIQUID", "HYPE", "HYPE/USD"],
  ["HYPERLIQUID", "xyz:AAPL", "AAPL/USD"],
  ["HYPERLIQUID", "xyz:INTC", "INTC/USD"],
  ["HYPERLIQUID", "xyz:NVDA", "NVDA/USD"],
  ["HYPERLIQUID", "xyz:TSLA", "TSLA/USD"],
  ["HYPERLIQUID", "xyz:MSFT", "MSFT/USD"],
  ["HYPERLIQUID", "xyz:AMZN", "AMZN/USD"],
  ["HYPERLIQUID", "xyz:GOOGL", "GOOGL/USD"],
  ["HYPERLIQUID", "xyz:META", "META/USD"],
  ["HYPERLIQUID", "xyz:AMD", "AMD/USD"],
];

export function popular(): SymbolSearchResult[] {
  return POPULAR.map(([exchange, ticker, name]) => ({ ticker, name, market: "crypto", locale: "global", exchange, type: "crypto" }));
}

import type { FrontendProvider } from "./index";

export const crypto: FrontendProvider = {
  name: "crypto",
  defaultExchange,
  exchangeName,
  exchangeCode,
  searchResultToRow,
  typeFilters,
  migrateTypeCode,
  popular,
};
