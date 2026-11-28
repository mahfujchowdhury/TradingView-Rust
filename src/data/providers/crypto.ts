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

/** One raw search result as a row of the Crypto tab. */
export function searchResultToRow(r: SymbolSearchResult): SymbolRow {
  const code = exchangeCode(r.exchange);
  return {
    symbolName: `${code}:${r.ticker}`,
    ticker: r.ticker,
    description: r.name ?? "",
    marketType: "crypto",
    exchange: code,
    exchangeTooltip: exchangeName(code) || code,
    primaryExchange: true,
    category: "crypto",
  };
}

export function migrateTypeCode(code: string): string {
  return code;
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
};
