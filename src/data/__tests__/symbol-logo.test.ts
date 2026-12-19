import { describe, expect, it } from "vitest";
import { localLogo, symbolLogoUrl } from "../symbol-logo";

describe("symbol logos", () => {
  it("resolves bundled stock, crypto, tokenized-share and DSE icons", () => {
    const aapl = localLogo("NASDAQ:AAPL");
    expect(aapl).toMatch(/\/stocks\/AAPL\.svg(\?|$)/);
    expect(localLogo("HYPERLIQUID:xyz:AAPL")).toBe(aapl);
    expect(localLogo("BINANCE:BTCUSDT")).toBe(localLogo("BINANCE:BTC"));
    expect(localLogo("BINANCE:1000SHIBUSDT")).toBe(localLogo("BINANCE:SHIB"));
    expect(localLogo("DSE:BRACBANK")).toMatch(/\/dse\/BRACBANK\.svg(\?|$)/);
    expect(localLogo("ECONOMICS:UNRATE")).toBeUndefined();
    expect(localLogo("BINANCE:NOTAREALCOINXYZ")).toBeUndefined();
  });

  it("resolves MT5 broker symbols (Exness m-suffixed forex, metals, indices, stocks, crypto)", () => {
    expect(localLogo("EXNESS:EURUSDm")).toMatch(/\/forex\/EURUSD\.svg(\?|$)/);
    expect(localLogo("EXNESS:EURUSDM")).toBe(localLogo("EXNESS:EURUSDm"));
    expect(localLogo("EXNESS:XAUUSDm")).toMatch(/\/markets\/XAUUSD\.svg(\?|$)/);
    expect(localLogo("EXNESS:XAUUSD247m")).toBe(localLogo("EXNESS:XAUUSDm"));
    expect(localLogo("EXNESS:US500_x100m")).toBe(localLogo("EXNESS:US500m"));
    expect(localLogo("EXNESS:AAPLm")).toBe(localLogo("NASDAQ:AAPL"));
    expect(localLogo("EXNESS:ETHUSDm")).toBe(localLogo("BINANCE:ETH"));
    expect(localLogo("EXNESS:BTCXAUm")).toBe(localLogo("BINANCE:BTC"));
  });

  it("falls back to TradingView's crypto logo host for an unbundled coin", () => {
    expect(symbolLogoUrl("BINANCE:NOTAREALCOINXYZUSDT")).toContain("/crypto/XTVC" + "NOTAREALCOINXYZ.svg");
  });
});
