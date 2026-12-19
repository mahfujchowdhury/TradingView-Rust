"""TradingView data bridge for the local CandleCraft run.

The desktop backend is a prebuilt Rust server; this small HTTP server gives the
screener, the market calendar and the yield curves live TradingView data. It
talks to the scanner directly with the standard library: no `tvscreener` or
pandas import, only the field names the scanner accepts, read once from
`tv_fields.json` beside this file. The frontend fetches it cross-origin, so
answers carry CORS headers.

`python main.py --dev` starts it on 127.0.0.1:8788 and tells Vite the URL
(`VITE_TV_BRIDGE`). Standalone:

    python tv_bridge.py --port 8788

Endpoints:
    GET  /health
    POST /scan?market=stock|crypto|forex|bond|futures|coin
                                          ScanRequest -> ScanResult (the scanners' own grammar)
    GET  /values?field=sector[&market=...]           -> ["...", ...]
    GET  /quotes?symbols=NASDAQ:AAPL,BINANCE:BTCUSDT[&market=...][&columns=...]
                                                     -> {columns, rows: [{s, d}]}
    GET  /logo?symbol=AAPL[&exchange=NASDAQ]          -> SVG logo from TradingView (404 when none)
    GET  /curves?codes=US,DE (or codes=all)          -> {"US": [13 yields], ...}
    GET  /calendar?from=YYYY-MM-DD&to=...            -> {economic, earnings, dividends, ipo}
    GET  /macro/yields?codes=US,DE                   -> {"US": {"10Y": 4.9, ...}, ...}
    GET  /macro/series?match=Inflation[&country=US][&ticker=ECONOMICS:USIRYY]
                      [&pattern=ECONOMICS:{country}IRYY][&from=...][&to=...]
                                                     -> {"US": [["2026-11", 3.1], ...]}

`market` is the scanner family: stock (the default, US), crypto, forex, bond, futures
or coin. A scan of another market takes that market's own column ids; the app's `f.*`
fundamentals only exist on the stock screener.
"""
from __future__ import annotations

import argparse
import datetime
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlencode, urlparse

SCAN_BASE = "https://scanner.tradingview.com"

# Headers the scanner accepts; the browser-like pair keeps it answering a plain
# script the way it answers the site.
REQUEST_HEADERS = {
    "Content-Type": "application/json",
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    "Origin": "https://www.tradingview.com",
    "Referer": "https://www.tradingview.com/",
}


def scan_url(kind: str) -> str:
    return f"{SCAN_BASE}/{kind}/scan"


SCAN_GLOBAL = scan_url("global")
MARKETS = ["america"]

# Each screener family has its own endpoint and its own field names. The app's
# stock fundamentals (f.*) only exist under `stock`; every other family takes
# the scanner's own ids.
MARKET_URLS = {
    "stock": SCAN_GLOBAL,
    "crypto": scan_url("crypto"),
    "forex": scan_url("forex"),
    "bond": scan_url("bond"),
    "futures": scan_url("futures"),
    "coin": scan_url("coin"),
}
MARKET_ALIASES = {
    "stock": "stock", "stocks": "stock", "america": "stock", "us": "stock",
    "crypto": "crypto", "forex": "forex", "fx": "forex",
    "bond": "bond", "bonds": "bond", "futures": "futures", "coin": "coin", "coins": "coin",
}

# The field name sets are shipped as JSON (generated once from the tvscreener
# enums) so the bridge does not import that package, nor pandas, at runtime.
# Without the file every field is accepted: the scanner still answers, it just
# may return an empty table for a field it does not know.
_FIELDS_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "tv_fields.json")


def _load_fields() -> dict[str, set[str]]:
    try:
        with open(_FIELDS_FILE, encoding="utf-8") as fh:
            return {name: set(names) for name, names in json.load(fh).items()}
    except (OSError, ValueError):
        return {}


MARKET_FIELDS = _load_fields()

# App-side fields TradingView cannot filter this way: left out so a screen that
# uses them is not answered with an empty table.
UNSUPPORTED = {"listing", "indexes", "candlestick_patterns"}

# The app's fundamentals are the reference app's `f.<name>` ids; TradingView
# names the same figure after its statement period. Without this map those
# columns come back null and a filter on them matches nothing. Ids already
# named as TradingView names (close, sector, EMA50, RSI, ...) need no entry;
# one TradingView does not have (a few ETF / fund fields) stays null.
FIELD_MAP = {
    # Valuation ratios
    "f.pe": "price_earnings_ttm",
    "f.peg": "price_earnings_growth_ttm",
    "f.ps": "price_sales_ratio",
    "f.pb": "price_book_fq",
    "f.pcf": "price_to_cash_f_operating_activities_ttm",
    "f.pfcf": "price_free_cash_flow_ttm",
    "f.pcash": "price_to_cash_ratio",
    "f.ev": "enterprise_value_fq",
    "f.ev_revenue": "enterprise_value_to_revenue_ttm",
    "f.ev_ebit": "enterprise_value_to_ebit_ttm",
    "f.ev_ebitda": "enterprise_value_ebitda_ttm",
    "f.ev_fcf": "enterprise_value_to_free_cash_flow_ttm",
    "f.ev_gross_profit": "enterprise_value_to_gross_profit_ttm",
    "f.price_wc": "price_to_working_capital_fq",
    "f.earnings_yield": "earnings_yield",
    "f.buyback_yield": "buyback_yield",
    "f.market_cap_perf_1y": "Perf.1Y.MarketCap",
    # Per share
    "f.eps_dil_ttm": "earnings_per_share_diluted_ttm",
    "f.eps_basic_ttm": "earnings_per_share_basic_ttm",
    "f.eps_dil_growth_ttm_yoy": "earnings_per_share_diluted_yoy_growth_ttm",
    "f.book_ps_fq": "book_value_per_share_fq",
    "f.capex_ps_fq": "capex_per_share_fq",
    "f.capex_ps_fy": "capex_per_share_fy",
    "f.capex_ps_ttm": "capex_per_share_ttm",
    "f.cash_ps_fq": "cash_per_share_fq",
    "f.debt_ps_fq": "total_debt_per_share_fq",
    "f.ebit_ps_ttm": "ebit_per_share_ttm",
    "f.ebitda_ps_ttm": "ebitda_per_share_ttm",
    "f.fcf_ps_ttm": "free_cash_flow_per_share_ttm",
    "f.ocf_ps_ttm": "operating_cash_flow_per_share_ttm",
    "f.revenue_ps_ttm": "revenue_per_share_ttm",
    # Income statement
    "f.ebitda_ttm": "ebitda_ttm",
    "f.ebit_ttm": "ebit_ttm",
    "f.ebitda_fy": "ebitda_fy",
    "f.ebitda_fq": "ebitda_fq",
    "f.ebitda_growth_ttm_yoy": "ebitda_yoy_growth_ttm",
    "f.gross_profit_ttm": "gross_profit_ttm",
    "f.gross_profit_fy": "gross_profit_fy",
    "f.gross_profit_fq": "gross_profit_fq",
    "f.net_income_ttm": "net_income_ttm",
    "f.net_income_fy": "net_income_fy",
    "f.net_income_fq": "net_income_fq",
    "f.operating_income_ttm": "oper_income_ttm",
    "f.operating_income_fy": "oper_income_fy",
    "f.operating_income_fq": "oper_income_fq",
    "f.revenue_ttm": "total_revenue_ttm",
    "f.revenue_fy": "total_revenue_fy",
    "f.revenue_fq": "total_revenue_fq",
    "f.net_revenue_ttm": "total_revenue_ttm",
    "f.net_revenue_fy": "total_revenue_fy",
    "f.net_revenue_fq": "total_revenue_fq",
    "f.revenue_growth_ttm_yoy": "total_revenue_yoy_growth_ttm",
    "f.net_income_cagr_5y": "net_income_cagr_5y",
    "f.rnd_fq": "research_and_dev_fq",
    "f.rnd_fy": "research_and_dev_fy",
    "f.rnd_ttm": "research_and_dev_ttm",
    # Margins
    "f.gross_margin_ttm": "gross_margin_ttm",
    "f.operating_margin_ttm": "operating_margin_ttm",
    "f.net_margin_ttm": "net_margin_ttm",
    "f.pretax_margin_ttm": "pre_tax_margin_ttm",
    "f.fcf_margin_ttm": "free_cash_flow_margin_ttm",
    "f.rnd_ratio_ttm": "research_and_dev_ratio_ttm",
    "f.ebitda_margin_fy": "ebitda_margin_fy",
    "f.ebitda_margin_ttm": "ebitda_margin_ttm",
    # Returns
    "f.roe_ttm": "return_on_equity",
    "f.roe_fy": "return_on_equity_fy",
    "f.roe_adj_book_fy": "return_on_equity_adjust_to_book_fy",
    "f.roa_ttm": "return_on_assets",
    "f.roa_fy": "return_on_assets_fy",
    "f.roic_ttm": "return_on_invested_capital",
    "f.roic_fy": "return_on_invested_capital_fy",
    "f.roce_fy": "return_on_capital_employed_fy",
    "f.rota_fy": "return_on_tang_assets_fy",
    "f.rote_fy": "return_on_tang_equity_fy",
    "f.rotc_fy": "return_on_total_capital_fy",
    "f.return_common_equity_fy": "return_on_common_equity_fy",
    "f.return_common_equity_ttm": "return_on_common_equity_ttm",
    # Balance sheet
    "f.cash_fq": "cash_n_short_term_invest_fq",
    "f.cash_eq_fq": "cash_n_equivalents_fq",
    "f.cash_eq_fy": "cash_n_equivalents_fy",
    "f.current_assets_fq": "total_current_assets_fq",
    "f.current_liabilities_fq": "total_current_liabilities_fq",
    "f.total_assets_fq": "total_assets_fq",
    "f.total_assets_fy": "total_assets_fy",
    "f.total_liabilities_fq": "total_liabilities_fq",
    "f.total_liabilities_fy": "total_liabilities_fy",
    "f.total_debt_fq": "total_debt_fq",
    "f.total_debt_fy": "total_debt_fy",
    "f.total_equity_fq": "total_equity_fq",
    "f.total_equity_fy": "total_equity_fy",
    "f.net_debt_fq": "net_debt_fq",
    "f.net_debt_fy": "net_debt_fy",
    "f.goodwill_fq": "goodwill_fq",
    "f.goodwill_fy": "goodwill_fy",
    "f.lt_debt_fq": "long_term_debt_fq",
    "f.lt_debt_fy": "long_term_debt_fy",
    "f.st_debt_fq": "short_term_debt_fq",
    "f.st_debt_fy": "short_term_debt_fy",
    "f.wc_ps_fq": "working_capital_per_share_fq",
    "f.wc_ps_fy": "working_capital_per_share_fy",
    "f.tangible_book_ps_fq": "book_tangible_per_share_fq",
    "f.tangible_book_ps_fy": "book_tangible_per_share_fy",
    # Liquidity and leverage
    "f.current_ratio_fq": "current_ratio_fq",
    "f.quick_ratio_fq": "quick_ratio_fq",
    "f.debt_to_equity_fq": "debt_to_equity_fq",
    "f.cash_to_debt_fq": "cash_n_short_term_invest_to_total_debt_fq",
    "f.net_debt_ebitda_fy": "net_debt_to_ebitda_fy",
    "f.debt_assets_fq": "debt_to_asset_fq",
    "f.debt_assets_fy": "debt_to_asset_fy",
    "f.debt_capital_fq": "total_debt_to_capital_fq",
    "f.debt_capital_fy": "total_debt_to_capital_fy",
    "f.debt_ebitda_fq": "total_debt_to_ebitda_fq",
    "f.debt_ebitda_fy": "total_debt_to_ebitda_fy",
    "f.equity_assets_fq": "shrhldrs_equity_to_total_assets_fq",
    "f.equity_assets_fy": "shrhldrs_equity_to_total_assets_fy",
    "f.debt_revenue_fy": "debt_to_revenue_fy",
    "f.debt_revenue_ttm": "debt_to_revenue_ttm",
    "f.cash_ratio_fq": "cash_ratio",
    "f.interest_coverage_fy": "interst_cover_fy",
    "f.interest_coverage_ttm": "interst_cover_ttm",
    "f.ebitda_interest_coverage_fy": "ebitda_interst_cover_fy",
    "f.ebitda_interest_coverage_ttm": "ebitda_interst_cover_ttm",
    "f.ebitda_capex_interest_coverage_fy": "ebitda_less_capex_interst_cover_fy",
    "f.ebitda_capex_interest_coverage_ttm": "ebitda_less_capex_interst_cover_ttm",
    "f.eff_interest_rate_fy": "effective_interest_rate_on_debt_fy",
    "f.eff_interest_rate_ttm": "effective_interest_rate_on_debt_ttm",
    # Cash flow and turnover
    "f.cfo_ttm": "cash_f_operating_activities_ttm",
    "f.cfi_ttm": "cash_f_investing_activities_ttm",
    "f.cff_ttm": "cash_f_financing_activities_ttm",
    "f.fcf_ttm": "free_cash_flow_ttm",
    "f.fcf_cagr_5y": "free_cash_flow_cagr_5y",
    "f.capex_ttm": "capital_expenditures_ttm",
    "f.asset_turnover_fy": "asset_turnover_fy",
    "f.fixed_assets_turnover_fy": "fixed_assets_turnover_fy",
    "f.receivables_turnover_fy": "receivables_turnover_fy",
    # Dividends
    "f.dps_fq": "dividends_per_share_fq",
    "f.dps_fy": "dps_common_stock_prim_issue_fy",
    "f.dps_growth_fy_yoy": "dps_common_stock_prim_issue_yoy_growth_fy",
    "f.div_yield_indicated": "dividends_yield",
    "f.payout_ratio_ttm": "dividend_payout_ratio_ttm",
    "f.cont_div_payout": "continuous_dividend_payout",
    "f.cont_div_growth": "continuous_dividend_growth",
    "f.dividends_paid_fq": "total_cash_dividends_paid_fq",
    "f.dividends_paid_fy": "total_cash_dividends_paid_fy",
    "f.dividends_paid_ttm": "total_cash_dividends_paid_ttm",
    "f.cash_div_coverage_fy": "cash_dividend_coverage_ratio_fy",
    "f.cash_div_coverage_ttm": "cash_dividend_coverage_ratio_ttm",
    # Per employee and growth
    "f.employees": "number_of_employees",
    "f.revenue_per_employee_fy": "revenue_per_employee_fy",
    "f.net_income_per_employee_fy": "net_income_per_employee_fy",
    "f.ebitda_per_employee_fy": "ebitda_per_employee_fy",
    "f.fcf_per_employee_fy": "free_cash_flow_per_employee_fy",
    "f.operating_income_per_employee_fy": "oper_income_per_employee_fy",
    "f.rnd_per_employee_fy": "research_and_dev_per_employee_fy",
    "f.total_assets_per_employee_fy": "total_assets_per_employee_fy",
    "f.total_debt_per_employee_fy": "total_debt_per_employee_fy",
    "f.total_debt_growth_fy_yoy": "total_debt_yoy_growth_fy",
    "f.buyback_ratio_fq": "share_buyback_ratio_fq",
    "f.buyback_ratio_fy": "share_buyback_ratio_fy",
    "f.sgr_fy": "sustainable_growth_rate_fy",
    "f.altman_fy": "altman_z_score_fy",
    "f.altman_ttm": "altman_z_score_ttm",
    "f.graham_fy": "graham_numbers_fy",
    "f.graham_ttm": "graham_numbers_ttm",
    "f.sloan_fy": "sloan_ratio_fy",
    "f.sloan_ttm": "sloan_ratio_ttm",
    "f.zmijewski_fy": "zmijewski_score_fy",
    "f.zmijewski_ttm": "zmijewski_score_ttm",
    # Security / fund info
    "f.asset_class": "asset_class",
    "f.brand": "brand",
    "f.country": "country",
    "f.dividend_treatment": "dividend_treatment",
    "f.dividends_frequency": "dividends_frequency",
    "f.expense_ratio": "expense_ratio",
    "f.float_percent": "float_shares_percent_current",
    "f.float_shares": "float_shares_outstanding",
    "f.shares_outstanding": "total_shares_outstanding",
    "f.issuer": "issuer",
    "f.leverage": "leverage",
    "f.leveraged": "leveraged_flag",
    "f.leverage_ratio": "leverage_ratio",
    "f.holdings": "etf_holdings_count",
    "f.weight_top_10": "weight_top_10",
    "f.weight_top_25": "weight_top_25",
    "f.weight_top_50": "weight_top_50",
    "f.fund_flows_1m": "fund_flows.1M",
    "f.fund_flows_3m": "fund_flows.3M",
    "f.fund_flows_1y": "fund_flows.1Y",
    "f.fund_flows_3y": "fund_flows.3Y",
    "f.fund_flows_5y": "fund_flows.5Y",
    "f.fund_flows_ytd": "fund_flows.YTD",
    "f.fiscal_period": "fiscal_period_current",
    "f.fiscal_period_end": "fiscal_period_end_current",
    "f.ipo_date": "ipo_offer_date",
    "f.ipo_deal_amount": "ipo_deal_amount_usd",
    "f.ipo_price": "ipo_offer_price_usd",
}

# The app's security types (the gateway's) as TradingView's four.
TYPE_MAP = {"adr": "dr", "etf": "fund", "etn": "fund", "etv": "fund", "unit": "fund"}

# A filter the app sends on a field the scanner does not know (a gateway-only
# bucket such as TechRating_1D) would match nothing, so it is dropped instead of
# emptying the table.
DROP_FILTERS = {"TechRating_1D", "MARating_1D", "OsRating_1D"}


def market_of(value) -> str:
    return MARKET_ALIASES.get(str(value or "").strip().lower(), "stock")


def known_tv(name: str, market: str = "stock") -> bool:
    fields = MARKET_FIELDS.get(market)
    if not fields:
        return True
    if name in fields:
        return True
    base = name.split("|", 1)[0]
    return base in fields or base.split("[", 1)[0] in fields

# (app tenor, TradingView suffix). Money-market tenors quote a price, so their
# yield symbols carry a "Y"; 1Y and longer are yields already.
TENORS = [
    ("1M", "01MY"), ("2M", "02MY"), ("3M", "03MY"), ("4M", "04MY"), ("6M", "06MY"),
    ("1Y", "01Y"), ("2Y", "02Y"), ("3Y", "03Y"), ("5Y", "05Y"), ("7Y", "07Y"),
    ("10Y", "10Y"), ("20Y", "20Y"), ("30Y", "30Y"),
]

# The countries the yield panel lists; `codes=all` asks for every one. A code
# TradingView does not quote is simply left out of the reply.
ALL_CURVE_CODES = [
    "US", "CA", "MX", "BR", "CL", "CO", "PE",
    "AT", "BE", "CH", "CZ", "DE", "DK", "ES", "EU", "FI", "FR", "GB", "GR",
    "HU", "IE", "IS", "IT", "LT", "NL", "NO", "PL", "PT", "RO", "RU", "SE", "TR", "UA",
    "AU", "CN", "HK", "ID", "IN", "JP", "KR", "MY", "NZ", "PH", "PK", "SG", "TH", "TW", "VN",
    "EG", "IL", "KE", "NG", "SA", "ZA",
]

# Exchange -> country for the calendar (TradingView often leaves country_code null).
EXCHANGE_COUNTRY = {
    "NASDAQ": "US", "NYSE": "US", "AMEX": "US", "OTC": "US", "CBOE": "US",
    "TSX": "CA", "TSXV": "CA", "LSE": "GB", "XETR": "DE", "FWB": "DE", "EPA": "FR",
    "AMS": "NL", "BIT": "IT", "BME": "ES", "OMXSTO": "SE", "OMXCOP": "DK",
    "OSL": "NO", "HEL": "FI", "WSE": "PL", "TSE": "JP", "KRX": "KR", "HKEX": "HK",
    "ASX": "AU", "NSE": "IN", "BSE": "IN", "SGX": "SG", "TWSE": "TW", "SET": "TH",
}


# ── TradingView calls ──────────────────────────────────────────────────────

def _read_json(req: urllib.request.Request, timeout: int = 30) -> dict:
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return json.loads(res.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        # The scanner's own message is the useful part (the UI shows it).
        body = exc.read().decode("utf-8", "replace")
        raise RuntimeError(f"HTTP {exc.code} {body[:300]}") from None


def _post_json(url: str, payload: dict, timeout: int = 30) -> dict:
    data = json.dumps(payload).encode("utf-8")
    return _read_json(urllib.request.Request(url, data=data, headers=REQUEST_HEADERS, method="POST"), timeout)


def _get_json(url: str, timeout: int = 30) -> dict:
    headers = {k: v for k, v in REQUEST_HEADERS.items() if k != "Content-Type"}
    return _read_json(urllib.request.Request(url, headers=headers, method="GET"), timeout)


def tv_scan(payload: dict, market: str = "stock") -> dict:
    return _post_json(MARKET_URLS[market], payload)


# ── Symbol logos ─────────────────────────────────────────────────────────────
# The app bundles the common icons (src/assets/logos); anything else asks this
# endpoint: it finds the symbol's TradingView logoid via the symbol search and
# fetches the SVG once, keeping it for the session.
LOGO_BASE = "https://s3-symbol-logo.tradingview.com/"
SYMBOL_SEARCH_URL = "https://symbol-search.tradingview.com/symbol_search/v3/"
# App exchange prefix -> TradingView exchange name, to prefer the listing asked for.
TV_EXCHANGE_NAMES = {"NASDAQ": "NASDAQ", "NYSE": "NYSE", "AMEX": "AMEX", "DSE": "DSEBD", "DSEBD": "DSEBD"}
CRYPTO_EXCHANGE_HINTS = ("BINANCE", "HYPERLIQUID", "BYBIT", "OKX", "COINBASE", "KRAKEN", "BITGET", "CRYPTO", "COIN")
LOGO_CACHE: dict[str, tuple[bytes, str] | None] = {}


def symbol_search_logos(text: str, search_type: str) -> list[dict]:
    qs = urlencode({"text": text, "hl": "1", "exchange": "", "lang": "en", "search_type": search_type, "domain": "production"})
    data = _get_json(f"{SYMBOL_SEARCH_URL}?{qs}")
    out = []
    for row in data.get("symbols") or []:
        logo = row.get("logo")
        if isinstance(logo, dict):
            logo = logo.get("logoid")
        logo = logo or row.get("logoid") or ""
        out.append({
            "symbol": re.sub(r"<[^>]+>", "", row.get("symbol") or "").upper(),
            "exchange": (row.get("exchange") or "").upper(),
            "logo": logo,
        })
    return out


def resolve_logo(ticker: str, exchange: str = "") -> str | None:
    t = ticker.strip().upper()
    if not t or any(c in t for c in "/+*"):
        return None
    ex = exchange.strip().upper()
    crypto = ex.startswith(CRYPTO_EXCHANGE_HINTS)
    known = ex in TV_EXCHANGE_NAMES
    # An unknown exchange code is an MT5 broker (EXNESS, …): its tickers can be
    # stocks, indices, commodities or forex pairs, so try every family.
    broker = bool(ex) and not known and not crypto
    if crypto:
        types = ["crypto"]
    elif broker:
        types = ["cfd", "forex", "crypto", "stocks", "etf"]
    else:
        types = ["stocks", "etf", "cfd", "forex"]
    want_ex = TV_EXCHANGE_NAMES.get(ex, "")
    fallback = None
    for search_type in types:
        try:
            rows = symbol_search_logos(t, search_type)
        except Exception:
            continue
        exact = [r for r in rows if r["logo"] and r["symbol"] == t]
        if want_ex:
            hit = next((r for r in exact if r["exchange"] == want_ex), None)
            if hit:
                return hit["logo"]
        if exact and fallback is None:
            fallback = exact[0]["logo"]
        if crypto and not exact and fallback is None:
            starts = [r for r in rows if r["logo"] and r["symbol"].startswith(t)]
            if starts:
                fallback = starts[0]["logo"]
        if fallback and (not want_ex or crypto):
            break
    return fallback


def fetch_logo(logo_path: str) -> tuple[bytes, str] | None:
    headers = {k: v for k, v in REQUEST_HEADERS.items() if k != "Content-Type"}
    try:
        with urllib.request.urlopen(urllib.request.Request(f"{LOGO_BASE}{logo_path}.svg", headers=headers), timeout=20) as res:
            return res.read(), "image/svg+xml"
    except Exception:
        return None


def logo(symbol: str, exchange: str = "") -> tuple[bytes, str] | None:
    key = f"{symbol.strip().upper()}|{exchange.strip().upper()}"
    if key in LOGO_CACHE:
        return LOGO_CACHE[key]
    path = resolve_logo(symbol, exchange)
    hit = fetch_logo(path) if path else None
    LOGO_CACHE[key] = hit
    return hit


def market_payload(columns: list[str], filters: list[dict], sort: dict | None, rng: list[int], market: str = "stock") -> dict:
    payload = {
        "columns": columns,
        "filter": filters,
        "options": {"lang": "en"},
        "symbols": {"query": {"types": []}, "tickers": []},
        "range": rng,
    }
    # The global stock scanner is sliced by `markets`; the other families already
    # are one market each, and sending `markets` to them is ignored at best.
    if market == "stock":
        payload["markets"] = MARKETS
    if sort:
        payload["sort"] = sort
    return payload


def app_field(name: str, market: str = "stock") -> str:
    """The app's field id as TradingView's; only the stock screener renames them."""
    return FIELD_MAP.get(name, name) if market == "stock" else name


def map_right(op: str | None, right, market: str = "stock"):
    """Map a field named on the right (a field-to-field comparison)."""
    if isinstance(right, str):
        return app_field(right, market)
    if isinstance(right, list) and right and isinstance(right[0], str) and op in ("above%", "below%", "in_range%"):
        return [app_field(right[0], market)] + list(right[1:])
    return right


def scan(body: dict, market: str = "stock") -> dict:
    """The app's ScanRequest in, a ScanResult out; both sides use the scanner grammar.

    The stock screener speaks the app's field ids; the crypto, forex, bond,
    futures and coin screeners speak TradingView's own ids, so a scan of those
    passes its columns straight through.
    """
    columns = [str(c) for c in body.get("columns") or []]
    # The app asks for the ticker separately (`s`); the scanner returns it in
    # the `name` column, so ask for that too when the screen does not show it.
    request_columns = [app_field(c, market) for c in columns]
    if "name" not in request_columns:
        request_columns.append("name")
    filters = []
    for clause in body.get("filter") or []:
        clause = dict(clause)
        left = app_field(str(clause.get("left") or ""), market)
        if market == "stock" and (left in UNSUPPORTED or left in DROP_FILTERS):
            continue
        if not known_tv(left, market):
            continue
        clause["left"] = left
        op = clause.get("operation")
        clause["right"] = map_right(op, clause.get("right"), market)
        right = clause["right"]
        # The app sends in_range% bounds as factors around 1 (0.9 to 1.0);
        # TradingView wants the offset in percent (-10 to 0). above% and
        # below% already carry a percent (10), which is what it wants.
        if market == "stock" and op == "in_range%" and isinstance(right, list) and len(right) == 3:
            clause["right"] = [right[0]] + [
                round((float(v) - 1) * 100, 6) if isinstance(v, (int, float)) else v for v in right[1:]
            ]
        # The app's security types are the gateway's; TradingView has stock,
        # dr, fund and structured. Only the stock screener has a `type` field.
        if market == "stock" and clause["left"] == "type" and op in ("in_range", "not_in_range", "equal"):
            r = clause["right"]
            vals = r if isinstance(r, list) else [r]
            mapped = list(dict.fromkeys(TYPE_MAP.get(str(v), str(v)) for v in vals))
            clause["right"] = mapped if isinstance(r, list) else mapped[0]
        filters.append(clause)
    symbol_tickers = None
    tickers = body.get("tickers")
    if tickers is not None:
        tickers = [str(t) for t in tickers]
        if market != "stock" and tickers and all(":" in t for t in tickers):
            # Exact venues: one ticker each, not every exchange that shares the
            # base name. The stock app sends bare tickers and keeps the filter.
            symbol_tickers = tickers
        else:
            filters.append({"left": "name", "operation": "in_range", "right": [t.split(":")[-1] for t in tickers]})
    rng = [int(x) for x in body.get("range") or [0, 100]]
    sort = body.get("sort")
    if sort:
        sort = dict(sort)
        sort["sortBy"] = app_field(str(sort.get("sortBy") or ""), market)
        if not known_tv(sort["sortBy"], market):
            sort = None
    payload = market_payload(request_columns, filters, sort, rng, market)
    if symbol_tickers:
        payload["symbols"]["tickers"] = symbol_tickers
    data = tv_scan(payload, market)
    rows = []
    for row in data.get("data") or []:
        values = list(row.get("d") or [])[: len(columns)]
        symbol = str(row.get("s", ""))
        # The stock app keys its rows on the bare ticker; the other families
        # keep their venue ("BINANCE:BTCUSDT") so two exchanges stay apart.
        rows.append({"s": symbol.split(":")[-1] if market == "stock" else symbol, "d": values})
    return {
        "totalCount": data.get("totalCount", 0),
        "rows": rows,
        "version": 0,
        "updatedMs": int(time.time() * 1000),
        "stateAsof": None,
    }


def quotes(symbols: list[str], columns: list[str] | None = None, market: str = "stock") -> dict:
    """A snapshot of the given symbols (exchange-qualified or plain tickers)."""
    requested = list(columns or ["name", "close", "change", "volume"])
    payload = {
        "columns": requested,
        "symbols": {"tickers": list(symbols)},
        "range": [0, max(len(symbols), 1)],
    }
    data = tv_scan(payload, market)
    return {
        "columns": requested,
        "rows": [{"s": str(row.get("s", "")), "d": list(row.get("d") or [])} for row in data.get("data") or []],
    }


_VALUE_CACHE: dict[str, tuple[float, list[str]]] = {}


def values(field: str, market: str = "stock") -> list[str]:
    key = f"{market}:{field}"
    hit = _VALUE_CACHE.get(key)
    if hit and time.time() - hit[0] < 600:
        return hit[1]
    data = tv_scan(market_payload([app_field(field, market)], [], None, [0, 20000], market), market)
    out: list[str] = []
    seen = set()
    for row in data.get("data") or []:
        v = (row.get("d") or [None])[0]
        if isinstance(v, str) and v and v not in seen:
            seen.add(v)
            out.append(v)
    out.sort()
    _VALUE_CACHE[key] = (time.time(), out)
    return out


def _day(ts: float | None) -> str:
    return datetime.datetime.fromtimestamp(ts, datetime.UTC).date().isoformat() if ts else ""


def _stamp(day: str, hour: int, minute: int) -> int:
    return int(datetime.datetime.fromisoformat(day).replace(hour=hour, minute=minute, tzinfo=datetime.UTC).timestamp())


def _range(from_day: str, to_day: str) -> tuple[int, int]:
    lo = _stamp(from_day, 0, 0)
    hi = _stamp(to_day, 23, 59)
    return lo, hi


# ── Economic calendar ──────────────────────────────────────────────────────
# The economic releases are not in the scanner: TradingView serves them from a
# separate calendar service. Its reply is event-based (a release date and the
# actual/forecast/prior of that release), which is what the calendar's
# Economic tab shows.

ECON_URL = "https://economic-calendar.tradingview.com/events"

# TradingView's category codes to the calendar's category names.
ECON_CATEGORY = {
    "bsnss": "Business", "hse": "Housing", "bnd": "Money", "cnsm": "Consumer",
    "lbr": "Labor", "enrg": "Energy", "trd": "Trade", "prce": "Prices",
    "gov": "Government", "mny": "Money", "gdp": "GDP",
}

# Releases whose number is a rate rather than an index or a count.
_PERCENT = re.compile(
    r"\b(rate|rates|inflation|yield|interest|unemployment|jobless|percentage|cpi|ppi|pce|auction|discount|growth|change|ratio|yoy|mom|qoq)\b",
    re.IGNORECASE,
)


def _importance(value) -> int:
    """TradingView's -1/0/1 to the calendar's 1/2/3 (low/medium/high)."""
    try:
        v = float(value)
    except (TypeError, ValueError):
        return 1
    if v >= 1:
        return 3
    if v >= 0:
        return 2
    return 1


def _unit(title: str, indicator: str, scale) -> str:
    # The value formatter takes K/M/B/$/raw; a scaled release already arrives
    # in its scaled unit (65 with scale K is "65K").
    if scale in ("K", "M"):
        return scale
    if scale == "B":
        return "B$"
    return "%" if _PERCENT.search(f"{title} {indicator}") else "raw"


def _iso_ms(text) -> int | None:
    try:
        return int(datetime.datetime.fromisoformat(str(text).replace("Z", "+00:00")).timestamp() * 1000)
    except (TypeError, ValueError):
        return None


def _econ_page(lo: str, hi: str) -> list[dict]:
    return _get_json(f"{ECON_URL}?from={lo}&to={hi}&limit=2000").get("result") or []


def _economic_event(e: dict) -> dict | None:
    ts = _iso_ms(e.get("date"))
    if ts is None:
        return None
    title = e.get("title") or e.get("indicator") or ""
    return {
        "type": "economic",
        "ts": ts,
        "country": e.get("country") or "",
        "name": title,
        "unit": _unit(title, e.get("indicator") or "", e.get("scale")),
        "importance": _importance(e.get("importance")),
        "prior": e.get("previous"),
        "forecast": e.get("forecast"),
        "actual": e.get("actual"),
        "category": ECON_CATEGORY.get(e.get("category") or "", "Other"),
    }


def economic_events(from_day: str, to_day: str) -> list[dict]:
    """The releases between two ISO days; the service caps a reply at 2000, so
    a long range is read in month-sized windows."""
    start = datetime.date.fromisoformat(from_day)
    end = datetime.date.fromisoformat(to_day)
    out: dict[str, dict] = {}
    windows = 0
    while start <= end and windows < 60:
        stop = min(start + datetime.timedelta(days=30), end)
        for e in _econ_page(start.isoformat(), stop.isoformat()):
            event = _economic_event(e)
            if event:
                out[str(e.get("id") or f"{event['ts']}:{event['country']}:{event['name']}")] = event
        start = stop + datetime.timedelta(days=1)
        windows += 1
    return sorted(out.values(), key=lambda e: (e["ts"], e["country"], e["name"]))


def calendar(from_day: str, to_day: str) -> dict:
    lo, hi = _range(from_day, to_day)
    earnings = []
    for row in tv_scan(market_payload(
        ["name", "description", "earnings_release_next_trading_date_fq", "earnings_publication_type_next_fq",
         "earnings_per_share_forecast_fq", "revenue_forecast_fq", "market_cap_basic", "exchange", "country_code"],
        [{"left": "earnings_release_next_trading_date_fq", "operation": "in_range", "right": [lo, hi]},
         {"left": "type", "operation": "in_range", "right": ["stock", "adr"]}],
        {"sortBy": "market_cap_basic", "sortOrder": "desc"}, [0, 1500],
    )).get("data") or []:
        d = row.get("d") or []
        day = _day(d[2])
        if not day:
            continue
        publication = d[3]
        if publication == 11:
            when, ts = "Before open", _stamp(day, 13, 30)
        elif publication == 12:
            when, ts = "After close", _stamp(day, 20, 30)
        elif publication == 13:
            when, ts = "During market", _stamp(day, 16, 0)
        else:
            when, ts = "Time not supplied", None
        exchange = d[7] or ""
        earnings.append({
            "type": "earnings", "day": day, "symbol": str(d[0] or row.get("s", "").split(":")[-1]),
            "name": d[1] or "", "when": when, "ts": ts,
            "country": d[8] or EXCHANGE_COUNTRY.get(exchange, ""),
            "call": None, "epsEstimate": d[4], "epsActual": None,
            "revenueEstimate": d[5], "revenueActual": None, "marketCap": d[6],
            "primary": exchange != "OTC",
        })

    dividends = []
    for row in tv_scan(market_payload(
        ["name", "description", "dividend_ex_date_upcoming", "dividend_amount_upcoming",
         "dividends_yield_current", "dividend_payment_date_upcoming", "exchange"],
        [{"left": "dividend_ex_date_upcoming", "operation": "in_range", "right": [lo, hi]}],
        {"sortBy": "dividend_ex_date_upcoming", "sortOrder": "asc"}, [0, 1500],
    )).get("data") or []:
        d = row.get("d") or []
        day = _day(d[2])
        if not day:
            continue
        dividends.append({
            "type": "dividends", "day": day, "symbol": str(d[0] or row.get("s", "").split(":")[-1]),
            "name": d[1] or "", "amount": d[3] or 0, "yield": d[4] or 0, "frequency": "",
            "paymentDay": _day(d[5]), "primary": (d[6] or "") != "OTC",
        })

    ipo = []
    for row in tv_scan(market_payload(
        ["name", "description", "ipo_offer_date", "ipo_offer_price_usd", "ipo_offered_shares",
         "ipo_deal_amount_usd", "ipo_market_cap_usd", "exchange"],
        [{"left": "ipo_offer_date", "operation": "in_range", "right": [lo, hi]}],
        {"sortBy": "ipo_offer_date", "sortOrder": "asc"}, [0, 500],
    )).get("data") or []:
        d = row.get("d") or []
        day = _day(d[2])
        if not day:
            continue
        ipo.append({
            "type": "ipo", "day": day, "symbol": str(d[0] or row.get("s", "")),
            "name": d[1] or "", "exchange": d[7] or "", "price": d[3] or 0,
            "shares": d[4], "deal": d[5], "status": "Priced" if d[3] else "", "marketCap": d[6],
        })
    try:
        economic = economic_events(from_day, to_day)
    except Exception:
        # The other three tabs still load when the calendar service is down.
        economic = []
    return {"economic": economic, "earnings": earnings, "dividends": dividends, "ipo": ipo}


_MACRO_CACHE: dict[tuple[str, str, str, str, str, str], tuple[float, dict]] = {}


def _month_windows(from_day: str, to_day: str, max_months: int = 60):
    """Month-sized (first, last) day pairs, at most `max_months` of them."""
    start = datetime.date.fromisoformat(from_day).replace(day=1)
    end = datetime.date.fromisoformat(to_day)
    for _ in range(max_months):
        if start > end:
            return
        nxt = (start.replace(day=28) + datetime.timedelta(days=4)).replace(day=1)
        yield start, min(nxt - datetime.timedelta(days=1), end)
        start = nxt


def macro_series(match: str, country: str, from_day: str, to_day: str,
                 ticker: str = "", pattern: str = "") -> dict:
    """Sparse monthly series per country for Macro Maps.

    `match` is a case-insensitive part of a release's name (e.g. "inflation");
    `country` limits it to one ISO code. `ticker` pins one exact release
    (`ECONOMICS:USIRYY`) and `pattern` one per country (`ECONOMICS:{country}IRYY`,
    the placeholder filled with the event's country). The value is the release's
    actual, on the month it describes (`referenceDate`), which is how a monthly
    map is built from an event feed.
    """
    needle = (match or "").strip().lower()
    ticker = (ticker or "").strip()
    pattern = (pattern or "").strip()
    cache_key = (needle, country, from_day, to_day, ticker, pattern)
    hit = _MACRO_CACHE.get(cache_key)
    if hit and time.time() - hit[0] < 600:
        return hit[1]

    end = datetime.date.fromisoformat(to_day)
    start = max(datetime.date.fromisoformat(from_day), end - datetime.timedelta(days=365 * 5))
    points: dict[str, dict[str, float]] = {}
    for lo, hi in _month_windows(start.isoformat(), end.isoformat()):
        for e in _econ_page(lo.isoformat(), hi.isoformat()):
            code = e.get("country") or ""
            if country and code != country:
                continue
            tv_ticker = e.get("ticker") or ""
            if ticker and tv_ticker != ticker:
                continue
            if pattern and tv_ticker != pattern.replace("{country}", code):
                continue
            title = f"{e.get('title') or ''} {e.get('indicator') or ''}".lower()
            if needle and needle not in title:
                continue
            actual = e.get("actual")
            ref = e.get("referenceDate") or e.get("date")
            if actual is None or not code or not ref:
                continue
            points.setdefault(code, {})[str(ref)[:7]] = float(actual)
    result = {code: [[month, value] for month, value in sorted(by_month.items())] for code, by_month in points.items()}
    _MACRO_CACHE[cache_key] = (time.time(), result)
    return result


def _fill(values: list[float | None]) -> list[float] | None:
    """Straight line through the gaps; None when fewer than two tenors quote."""
    known = [i for i, v in enumerate(values) if v is not None]
    if len(known) < 2:
        return None
    out = list(values)
    for a, b in zip(known, known[1:]):
        lo, hi = values[a], values[b]
        for i in range(a + 1, b):
            out[i] = lo + (hi - lo) * (i - a) / (b - a)
    for i in range(known[0]):
        out[i] = values[known[0]]
    for i in range(known[-1] + 1, len(values)):
        out[i] = values[known[-1]]
    return [round(float(v), 3) for v in out]


def _yield_quotes(codes: list[str]) -> dict[str, float]:
    """Today's quote of every tenor of every code, keyed "TVC:<code><suffix>"."""
    tickers = [f"TVC:{code}{suffix}" for code in codes for _, suffix in TENORS]
    quotes: dict[str, float] = {}
    for start in range(0, len(tickers), 400):
        chunk = tickers[start:start + 400]
        data = tv_scan({"columns": ["name", "close"], "symbols": {"tickers": chunk}, "range": [0, len(chunk)]})
        for row in data.get("data") or []:
            value = (row.get("d") or [None, None])[1]
            # Yields are percent: a few countries quote below zero, and a quote
            # outside this band is not a yield worth charting.
            if isinstance(value, (int, float)) and -20 < value < 100:
                quotes[row["s"]] = float(value)
    return quotes


def curves(codes: list[str]) -> dict:
    if not codes or codes == ["all"]:
        codes = ALL_CURVE_CODES
    quotes = _yield_quotes(codes)
    out = {}
    for code in codes:
        values = [quotes.get(f"TVC:{code}{suffix}") for _, suffix in TENORS]
        filled = _fill(values)
        if filled:
            out[code] = filled
    return out


def macro_yields(codes: list[str]) -> dict:
    """A country -> tenor -> yield map, gaps kept as null (the Macro Maps shape)."""
    if not codes or codes == ["all"]:
        codes = ALL_CURVE_CODES
    quotes = _yield_quotes(codes)
    return {
        code: {tenor: quotes.get(f"TVC:{code}{suffix}") for tenor, suffix in TENORS}
        for code in codes
        if any(quotes.get(f"TVC:{code}{suffix}") is not None for _, suffix in TENORS)
    }


# ── HTTP ───────────────────────────────────────────────────────────────────

class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def _send(self, obj, status: int = 200) -> None:
        body = json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "content-type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.end_headers()
        self.wfile.write(body)

    def _send_bytes(self, body: bytes, content_type: str, status: int = 200) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "public, max-age=604800")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:  # noqa: N802 (http.server naming)
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "content-type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        url = urlparse(self.path)
        query = parse_qs(url.query)
        try:
            if url.path == "/health":
                self._send({"ok": True})
            elif url.path == "/values":
                self._send(values(query.get("field", [""])[0], market_of(query.get("market", [""])[0])))
            elif url.path == "/quotes":
                symbols = [s for s in query.get("symbols", [""])[0].split(",") if s]
                columns = [c for c in query.get("columns", [""])[0].split(",") if c] or None
                self._send(quotes(symbols, columns, market_of(query.get("market", [""])[0])))
            elif url.path == "/curves":
                raw = query.get("codes", [""])[0]
                codes = ["all"] if raw.lower() == "all" else [c.upper() for c in raw.split(",") if c]
                self._send(curves(codes))
            elif url.path == "/macro/yields":
                raw = query.get("codes", [""])[0]
                codes = ["all"] if raw.lower() == "all" else [c.upper() for c in raw.split(",") if c]
                self._send(macro_yields(codes))
            elif url.path == "/macro/series":
                today = datetime.date.today()
                default_from = (today - datetime.timedelta(days=365 * 5)).isoformat()
                self._send(macro_series(
                    query.get("match", [""])[0],
                    query.get("country", [""])[0].upper(),
                    query.get("from", [default_from])[0],
                    query.get("to", [today.isoformat()])[0],
                    query.get("ticker", [""])[0],
                    query.get("pattern", [""])[0],
                ))
            elif url.path == "/calendar":
                self._send(calendar(query["from"][0], query["to"][0]))
            elif url.path == "/logo":
                hit = logo(query.get("symbol", [""])[0], query.get("exchange", [""])[0])
                if hit is None:
                    self._send({"error": "no logo"}, 404)
                else:
                    self._send_bytes(*hit)
            else:
                self._send({"error": "not found"}, 404)
        except Exception as exc:  # the UI shows the error text
            self._send({"error": str(exc)}, 502)

    def do_POST(self) -> None:  # noqa: N802
        try:
            length = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(length) or b"{}")
            url = urlparse(self.path)
            if url.path == "/scan":
                # The market can ride in the query (`?market=crypto`) or the
                # body; both are stripped before the payload is built.
                market = market_of(parse_qs(url.query).get("market", [""])[0] or body.pop("market", None))
                self._send(scan(body, market))
            else:
                self._send({"error": "not found"}, 404)
        except Exception as exc:
            self._send({"error": str(exc)}, 502)

    def log_message(self, fmt: str, *args) -> None:
        # Quiet: failures reach the UI as JSON; print only uncaught server errors.
        pass


def main() -> int:
    parser = argparse.ArgumentParser(description="TradingView data bridge for CandleCraft's local run.")
    parser.add_argument("--port", type=int, default=8788)
    args = parser.parse_args()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"[tv-bridge] listening on http://127.0.0.1:{args.port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
