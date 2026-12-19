/*
 * Symbol logos. Bundled TradingView brand icons live in src/assets/logos/
 * (stocks: US listings, crypto: coins, forex: currency pairs, markets: metals,
 * energy and indices, dse: Dhaka Stock Exchange); a symbol outside those sets
 * asks the local TradingView bridge (/logo), and a crypto symbol without the
 * bridge tries TradingView's logo host directly. Callers fall back to the first
 * letter when nothing resolves.
 */
import { TV_BRIDGE } from "./tv-bridge";

const FILES = import.meta.glob("../assets/logos/*/*.svg", { query: "?no-inline", import: "default", eager: true }) as Record<string, string>;

/** Logos by folder, keyed by upper-case ticker. */
const LOGOS: Record<string, Record<string, string>> = { stocks: {}, crypto: {}, forex: {}, markets: {}, dse: {} };
for (const [path, url] of Object.entries(FILES)) {
  const m = /\/([^/]+)\/([^/]+)\.svg$/.exec(path);
  if (m && LOGOS[m[1]]) LOGOS[m[1]][m[2].toUpperCase()] = url;
}

const CRYPTO_EXCHANGES = new Set([
  "BINANCE", "BINANCEFUT", "BINANCEUS", "BYBIT", "OKX", "COINBASE", "BITGET", "KRAKEN", "KUCOIN",
  "GATE", "GATEIO", "MEXC", "HYPERLIQUID", "HL", "CRYPTO", "COIN", "BITFINEX", "BITSTAMP", "GEMINI", "CRYPTOCAP",
]);
const DSE_EXCHANGES = new Set(["DSE", "DSEBD", "DHAKA"]);
const NO_LOGO = new Set(["ECONOMICS", "ECONOMIC", "LOCAL", "INDEX", "TVC"]);
/** Exchanges whose ticker is the symbol itself (no broker suffix to strip). */
const STOCK_EXCHANGES = new Set([
  "NASDAQ", "NYSE", "AMEX", "ARCA", "NYSE ARCA", "NYSE AMERICAN", "BATS", "CBOE", "CBOE BZX", "CBOE BYX",
  "CBOE EDGX", "CBOE EDGA", "IEX", "OTC", "OTCM", "OTCLINK", "OTC MARKETS", "BOATS", "XOTC", "PSGM", "PINX",
  "TSX", "TSXV", "LSE", "XETR", "FRA", "EPA", "AMS", "BIT", "BME", "ASX", "NSE", "BSE", "HKEX", "TSE", "KRX", "SGX", "TWSE", "SET",
]);
/** Quote currencies stripped from a crypto pair to reach its coin ticker (longest first). */
const QUOTES = [
  "USDT", "USDC", "FDUSD", "BUSD", "TUSD", "USDP", "CNH", "XAU", "XAG", "USD", "EUR", "GBP", "JPY", "AUD",
  "THB", "ZAR", "DAI", "TRY", "BTC", "ETH", "BNB", "SOL",
];

type Parsed = { kind: "STOCK" | "CRYPTO" | "FOREX" | "DSE" | "BROKER" | "NONE" | ""; ticker: string; rawTicker: string; prefix: string };

function split(symbol: string): Parsed {
  const s = symbol.trim();
  const idx = s.indexOf(":");
  if (idx < 0) return { kind: "", ticker: s.toUpperCase(), rawTicker: s, prefix: "" };
  const prefix = s.slice(0, idx).toUpperCase();
  let rawTicker = s.slice(idx + 1);
  let kind: Parsed["kind"];
  if (prefix === "HYPERLIQUID" && rawTicker.toLowerCase().startsWith("xyz:")) {
    kind = "STOCK";
    rawTicker = rawTicker.slice(4);
  } else if (prefix === "HYPERLIQUID") {
    kind = "CRYPTO";
  } else if (DSE_EXCHANGES.has(prefix)) {
    kind = "DSE";
  } else if (CRYPTO_EXCHANGES.has(prefix)) {
    kind = "CRYPTO";
  } else if (NO_LOGO.has(prefix)) {
    kind = "NONE";
  } else if (STOCK_EXCHANGES.has(prefix)) {
    kind = "STOCK";
  } else {
    // A broker exchange code (MT5: EXNESS, …): its tickers may carry a suffix ("EURUSDm").
    kind = "BROKER";
  }
  return { kind, ticker: rawTicker.toUpperCase(), rawTicker, prefix };
}

/** The explicit ticker when given (a prefixed one is split), else "" — preserving case for suffix checks. */
function tickerText(ticker?: string | null): string {
  const tk = (ticker ?? "").trim();
  if (!tk) return "";
  return tk.includes(":") ? split(tk).rawTicker : tk;
}

function stockLogo(ticker: string): string | undefined {
  const t = ticker.toUpperCase();
  return LOGOS.stocks[t] ?? LOGOS.stocks[t.replace(/-/g, ".")] ?? LOGOS.stocks[t.replace(/\//g, ".")];
}

/** Coin ticker of a crypto pair ("BTCUSDT" → "BTC"); the ticker itself when it holds a coin. */
function cryptoBase(ticker: string): string | null {
  const t = ticker.toUpperCase();
  if (LOGOS.crypto[t]) return t;
  const mult = t.replace(/^(1000000|1000)/, "");
  if (LOGOS.crypto[mult]) return mult;
  for (const q of QUOTES) {
    if (t.length > q.length && t.endsWith(q)) {
      const base = t.slice(0, -q.length);
      if (LOGOS.crypto[base]) return base;
      const b2 = base.replace(/^(1000000|1000)/, "");
      if (LOGOS.crypto[b2]) return b2;
    }
  }
  return null;
}

/** Path forms of a broker ticker: as given, without the Exness suffix (m / 247m) and multiplier (_x10). */
function brokerCandidates(raw: string): string[] {
  const out: string[] = [];
  const add = (v: string) => {
    const u = v.toUpperCase();
    if (u && !out.includes(u)) out.push(u);
  };
  add(raw);
  let base = raw;
  if (/m$/i.test(base)) {
    base = base.slice(0, -1);
    add(base);
  }
  if (/247$/i.test(base)) {
    base = base.replace(/247$/i, "");
    add(base);
  }
  for (const v of [...out]) {
    const stripped = v.replace(/_(X\d+)$/i, "");
    if (stripped !== v) add(stripped);
  }
  return out;
}

function anyLogo(ticker: string): string | undefined {
  return stockLogo(ticker) ?? LOGOS.forex[ticker] ?? LOGOS.markets[ticker] ?? (() => {
    const base = cryptoBase(ticker);
    return base ? LOGOS.crypto[base] : undefined;
  })() ?? LOGOS.dse[ticker];
}

/** Bundled logo URL of a symbol, or undefined when the set has none. */
export function localLogo(symbol: string | null | undefined, ticker?: string | null): string | undefined {
  const sym = (symbol ?? "").trim();
  const tk = tickerText(ticker);
  const parsed = split(sym || tk);
  const raw = tk || parsed.rawTicker;
  const t = raw.toUpperCase();
  if (!t || /[/+*]/.test(t)) return undefined;
  switch (parsed.kind) {
    case "NONE":
      return undefined;
    case "DSE":
      return LOGOS.dse[t];
    case "CRYPTO": {
      const base = cryptoBase(t);
      return base ? LOGOS.crypto[base] : stockLogo(t);
    }
    case "STOCK":
      return stockLogo(t);
    case "BROKER":
      for (const c of brokerCandidates(raw)) {
        const hit = anyLogo(c);
        if (hit) return hit;
      }
      return undefined;
    default: {
      const hit = anyLogo(t);
      if (hit) return hit;
      // A bare ticker still carrying the Exness suffix ("EURUSDm").
      if (/m$/.test(raw)) return anyLogo(raw.slice(0, -1));
      return undefined;
    }
  }
}

/**
 * Logo URL of a symbol: its bundled icon, else the TradingView bridge when the
 * local run has one, else (for crypto) TradingView's logo host. Undefined when
 * there is no candidate and the caller should show the letter badge.
 */
export function symbolLogoUrl(symbol: string | null | undefined, ticker?: string | null): string | undefined {
  const sym = (symbol ?? "").trim();
  const tk = tickerText(ticker);
  const parsed = split(sym || tk);
  if (parsed.kind === "NONE") return undefined;
  const raw = tk || parsed.rawTicker;
  const local = localLogo(sym, ticker);
  if (local) return local;
  const t = raw.toUpperCase();
  if (!t || /[/+*]/.test(t)) return undefined;
  if (TV_BRIDGE) {
    // A broker ticker goes to the bridge without its suffix; a crypto prefix
    // tells the bridge to search coins, a stock exchange prefix picks the listing.
    const base = parsed.kind === "BROKER" ? (brokerCandidates(raw)[1] ?? raw) : raw;
    const hint = parsed.kind === "CRYPTO" ? (CRYPTO_EXCHANGES.has(parsed.prefix) ? parsed.prefix : "CRYPTO")
      : parsed.kind === "BROKER" ? (parsed.prefix || "MT5")
      : ["NASDAQ", "NYSE", "AMEX", "DSE", "DSEBD"].includes(parsed.prefix) ? parsed.prefix : "";
    return `${TV_BRIDGE}/logo?symbol=${encodeURIComponent(base)}${hint ? `&exchange=${encodeURIComponent(hint)}` : ""}`;
  }
  if (parsed.kind === "CRYPTO" || (parsed.kind === "BROKER" && cryptoBase(t))) {
    const base = t.replace(/(USDT|USDC|FDUSD|BUSD|TUSD|USDP|XAU|XAG|CNH|USD|EUR|GBP|JPY|AUD|THB|ZAR|BTC|ETH|BNB|SOL)$/, "").replace(/^(1000000|1000)/, "");
    if (base && /^[A-Z0-9]+$/.test(base)) return `https://s3-symbol-logo.tradingview.com/crypto/XTVC${base}.svg`;
  }
  return undefined;
}
