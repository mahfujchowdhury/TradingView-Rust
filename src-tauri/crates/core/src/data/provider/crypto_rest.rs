/*
 * Public crypto market data for the built-in test provider: Binance's public
 * market-data mirror and Hyperliquid's info endpoint.
 *
 * Both are read-only and need no key, which is what makes them useful for a
 * build from source that has no gateway token. Symbols name the source:
 * "BINANCE:BTCUSDT" and "HYPERLIQUID:BTC"; a bare ticker goes to Binance.
 *
 * Requests go through the app's shared HTTP client (`net`), so Settings >
 * Network's proxy applies as it does to the gateway calls.
 */
use crate::data::types::Candle;
use anyhow::{anyhow, bail, Context, Result};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::time::{Duration, Instant};

const BINANCE_BASE: &str = "https://data-api.binance.vision";
const BINANCE_FUTURES_BASE: &str = "https://fapi.binance.com";
const HYPERLIQUID_INFO: &str = "https://api.hyperliquid.xyz/info";
/// Binance returns at most 1000 bars per request; the pager stops here so a
/// bad range cannot loop forever.
const MAX_PAGES: usize = 200;
/// How long a symbol catalog is reused. Both lists change rarely and are large
/// (Binance's exchangeInfo is a few megabytes).
const CATALOG_TTL: Duration = Duration::from_secs(600);

fn http() -> reqwest::Client {
    static CLIENT: crate::net::SharedClient = crate::net::SharedClient::new(|b| {
        b.pool_idle_timeout(Duration::from_secs(90))
            .tcp_keepalive(Duration::from_secs(60))
            .timeout(Duration::from_secs(20))
            .user_agent(crate::data::gateway::user_agent())
    });
    CLIENT.get()
}

async fn read(res: reqwest::Response, what: &str) -> Result<String> {
    let status = res.status();
    let text = res.text().await.with_context(|| format!("read {what}"))?;
    if !status.is_success() {
        return Err(anyhow!("{what} -> {status}: {}", text.chars().take(300).collect::<String>()));
    }
    Ok(text)
}

async fn get_json(url: &str) -> Result<Value> {
    let res = http().get(url).send().await.with_context(|| format!("GET {url}"))?;
    let text = read(res, "GET").await?;
    serde_json::from_str(&text).with_context(|| format!("parse {url}"))
}

async fn post_json(url: &str, body: &Value) -> Result<Value> {
    let res = http().post(url).json(body).send().await.with_context(|| format!("POST {url}"))?;
    let text = read(res, "POST").await?;
    serde_json::from_str(&text).with_context(|| format!("parse {url}"))
}

fn num(v: &Value) -> f64 {
    v.as_f64()
        .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
        .unwrap_or(0.0)
}

fn num_at(row: &[Value], i: usize) -> f64 {
    row.get(i).map(num).unwrap_or(0.0)
}

/// Width of a Binance/Hyperliquid interval in milliseconds.
fn interval_step_ms(interval: &str) -> Option<i64> {
    let (n, unit) = interval.split_at(interval.len().checked_sub(1)?);
    let n: i64 = n.parse().ok()?;
    let unit_ms = match unit {
        "s" => 1_000,
        "m" => 60_000,
        "h" => 3_600_000,
        "d" => 86_400_000,
        "w" => 604_800_000,
        "M" => 2_592_000_000,
        _ => return None,
    };
    Some(n * unit_ms)
}

// ── Binance ──────────────────────────────────────────────────────────────────

fn parse_binance_klines(rows: &Value, what: &str) -> Result<Vec<Candle>> {
    let rows = rows.as_array().ok_or_else(|| anyhow!("{what}: expected an array"))?;
    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        let r = row.as_array().ok_or_else(|| anyhow!("{what} row: expected an array"))?;
        out.push(Candle {
            time: (num_at(r, 0) / 1000.0).floor(),
            open: num_at(r, 1),
            high: num_at(r, 2),
            low: num_at(r, 3),
            close: num_at(r, 4),
            volume: num_at(r, 5),
        });
    }
    Ok(out)
}

async fn binance_page(symbol: &str, interval: &str, start_ms: i64, end_ms: i64) -> Result<Vec<Candle>> {
    let url = format!(
        "{BINANCE_BASE}/api/v3/klines?symbol={symbol}&interval={interval}&startTime={start_ms}&endTime={end_ms}&limit=1000"
    );
    parse_binance_klines(&get_json(&url).await?, "Binance klines")
}

/// Klines of `interval` over `[start_ms, end_ms]`, paged at Binance's limit.
pub async fn binance_candles(symbol: &str, interval: &str, start_ms: i64, end_ms: i64) -> Result<Vec<Candle>> {
    let step = interval_step_ms(interval).ok_or_else(|| anyhow!("unknown Binance interval: {interval}"))?;
    let mut cursor = start_ms;
    let mut out = Vec::new();
    for _ in 0..MAX_PAGES {
        if cursor > end_ms {
            break;
        }
        let page = binance_page(symbol, interval, cursor, end_ms).await?;
        if page.is_empty() {
            break;
        }
        let last_open_ms = (page.last().map(|b| b.time).unwrap_or(0.0) * 1000.0) as i64;
        out.extend(page);
        let next = last_open_ms.saturating_add(step);
        if next <= cursor {
            break;
        }
        cursor = next;
    }
    out.sort_by(|a, b| a.time.total_cmp(&b.time));
    out.dedup_by(|a, b| a.time == b.time);
    Ok(out)
}

/// One quote: last, change, change percent, the session's high/low and volume.
#[derive(Debug, Clone, Default)]
pub struct Quote {
    pub last: f64,
    pub change: f64,
    pub change_percent: f64,
    pub high: f64,
    pub low: f64,
    pub volume: f64,
    pub bid: Option<f64>,
    pub ask: Option<f64>,
}

fn quote_from_ticker(v: &Value) -> Quote {
    let last = num(&v["lastPrice"]);
    Quote {
        last,
        change: num(&v["priceChange"]),
        change_percent: num(&v["priceChangePercent"]),
        high: num(&v["highPrice"]),
        low: num(&v["lowPrice"]),
        volume: num(&v["volume"]),
        bid: v["bidPrice"].as_str().and_then(|s| s.parse().ok()),
        ask: v["askPrice"].as_str().and_then(|s| s.parse().ok()),
    }
}

/// 24-hour tickers of several Binance symbols, one request.
pub async fn binance_quotes(symbols: &[String]) -> Result<HashMap<String, Quote>> {
    let mut out = HashMap::new();
    if symbols.is_empty() {
        return Ok(out);
    }
    let list = serde_json::to_string(symbols)?;
    let res = http()
        .get(format!("{BINANCE_BASE}/api/v3/ticker/24hr"))
        .query(&[("symbols", list)])
        .send()
        .await
        .context("GET Binance tickers")?;
    let text = read(res, "Binance tickers").await?;
    let value: Value = serde_json::from_str(&text).context("parse Binance tickers")?;
    let rows = match value.as_array() {
        Some(rows) => rows.clone(),
        None => vec![value],
    };
    for row in rows {
        if let Some(symbol) = row["symbol"].as_str() {
            out.insert(symbol.to_string(), quote_from_ticker(&row));
        }
    }
    Ok(out)
}

// ── Binance USDⓈ-M futures ───────────────────────────────────────────────────

async fn binance_futures_page(symbol: &str, interval: &str, start_ms: i64, end_ms: i64) -> Result<Vec<Candle>> {
    let url = format!(
        "{BINANCE_FUTURES_BASE}/fapi/v1/klines?symbol={symbol}&interval={interval}&startTime={start_ms}&endTime={end_ms}&limit=1000"
    );
    parse_binance_klines(&get_json(&url).await?, "Binance futures klines")
}

/// Klines of `interval` over `[start_ms, end_ms]`, paged at Binance's limit.
pub async fn binance_futures_candles(symbol: &str, interval: &str, start_ms: i64, end_ms: i64) -> Result<Vec<Candle>> {
    let step = interval_step_ms(interval).ok_or_else(|| anyhow!("unknown Binance interval: {interval}"))?;
    let mut cursor = start_ms;
    let mut out = Vec::new();
    for _ in 0..MAX_PAGES {
        if cursor > end_ms {
            break;
        }
        let page = binance_futures_page(symbol, interval, cursor, end_ms).await?;
        if page.is_empty() {
            break;
        }
        let last_open_ms = (page.last().map(|b| b.time).unwrap_or(0.0) * 1000.0) as i64;
        out.extend(page);
        let next = last_open_ms.saturating_add(step);
        if next <= cursor {
            break;
        }
        cursor = next;
    }
    out.sort_by(|a, b| a.time.total_cmp(&b.time));
    out.dedup_by(|a, b| a.time == b.time);
    Ok(out)
}

/// The futures ticker endpoint ignores the `symbols` batch parameter, so ask
/// one symbol per request (the chart's futures subscriptions are few).
pub async fn binance_futures_quotes(symbols: &[String]) -> Result<HashMap<String, Quote>> {
    let mut out = HashMap::new();
    for symbol in symbols {
        let url = format!("{BINANCE_FUTURES_BASE}/fapi/v1/ticker/24hr?symbol={symbol}");
        if let Ok(row) = get_json(&url).await {
            if let Some(s) = row["symbol"].as_str() {
                out.insert(s.to_string(), quote_from_ticker(&row));
            }
        }
    }
    Ok(out)
}

// ── Hyperliquid ──────────────────────────────────────────────────────────────

#[derive(Deserialize)]
struct HlCandle {
    t: i64,
    o: String,
    h: String,
    l: String,
    c: String,
    v: String,
}

async fn hyperliquid_page(coin: &str, interval: &str, start_ms: i64, end_ms: i64) -> Result<Vec<Candle>> {
    let value = post_json(
        HYPERLIQUID_INFO,
        &json!({
            "type": "candleSnapshot",
            "req": { "coin": coin, "interval": interval, "startTime": start_ms, "endTime": end_ms }
        }),
    )
    .await?;
    let rows: Vec<HlCandle> = serde_json::from_value(value).context("parse Hyperliquid candles")?;
    let mut out = Vec::with_capacity(rows.len());
    for r in rows {
        out.push(Candle {
            time: (r.t as f64 / 1000.0).floor(),
            open: r.o.parse().unwrap_or(0.0),
            high: r.h.parse().unwrap_or(0.0),
            low: r.l.parse().unwrap_or(0.0),
            close: r.c.parse().unwrap_or(0.0),
            volume: r.v.parse().unwrap_or(0.0),
        });
    }
    Ok(out)
}

/// Candles of `interval` over `[start_ms, end_ms]`, paged backwards from the
/// newest answer (the endpoint caps one reply at 5000 candles).
pub async fn hyperliquid_candles(coin: &str, interval: &str, start_ms: i64, end_ms: i64) -> Result<Vec<Candle>> {
    if interval_step_ms(interval).is_none() {
        bail!("unknown Hyperliquid interval: {interval}");
    }
    let mut end = end_ms;
    let mut out = Vec::new();
    for _ in 0..MAX_PAGES {
        if end < start_ms {
            break;
        }
        let page = hyperliquid_page(coin, interval, start_ms, end).await?;
        let Some(first) = page.first() else { break };
        let earliest_ms = (first.time * 1000.0) as i64;
        out.extend(page);
        if earliest_ms <= start_ms {
            break;
        }
        let next_end = earliest_ms - 1;
        if next_end >= end {
            break;
        }
        end = next_end;
    }
    out.sort_by(|a, b| a.time.total_cmp(&b.time));
    out.dedup_by(|a, b| a.time == b.time);
    Ok(out)
}

fn hl_quote(mark: f64, prev: f64, volume: f64) -> Quote {
    let change = mark - prev;
    Quote {
        last: mark,
        change,
        change_percent: if prev != 0.0 { change / prev.abs() * 100.0 } else { 0.0 },
        high: mark,
        low: mark,
        volume,
        bid: None,
        ask: None,
    }
}

/// Quotes of several Hyperliquid perpetuals from one `metaAndAssetCtxs` call
/// per DEX: the main book, plus each builder-deployed DEX ("xyz:AAPL").
pub async fn hyperliquid_quotes(coins: &[String]) -> Result<HashMap<String, Quote>> {
    let mut out = HashMap::new();
    if coins.is_empty() {
        return Ok(out);
    }
    let mut main = Vec::new();
    let mut dexs: HashMap<String, Vec<String>> = HashMap::new();
    for coin in coins {
        match coin.split_once(':') {
            Some((dex, _)) => dexs.entry(dex.to_string()).or_default().push(coin.clone()),
            None => main.push(coin.clone()),
        }
    }
    if !main.is_empty() {
        let value = post_json(HYPERLIQUID_INFO, &json!({ "type": "metaAndAssetCtxs" })).await?;
        hl_read_ctxs(&value, &main, &mut out);
    }
    for (dex, wanted) in dexs {
        let value = post_json(HYPERLIQUID_INFO, &json!({ "type": "metaAndAssetCtxs", "dex": dex })).await?;
        hl_read_ctxs(&value, &wanted, &mut out);
    }
    Ok(out)
}

/// Read the `[meta, assetCtxs]` reply for the wanted coins.
fn hl_read_ctxs(value: &serde_json::Value, wanted: &[String], out: &mut HashMap<String, Quote>) {
    let Some(parts) = value.as_array() else { return };
    let (universe, ctxs) = (parts.first().and_then(|m| m["universe"].as_array()), parts.get(1).and_then(|c| c.as_array()));
    let (Some(universe), Some(ctxs)) = (universe, ctxs) else {
        return;
    };
    for (i, asset) in universe.iter().enumerate() {
        let Some(name) = asset["name"].as_str() else { continue };
        if !wanted.iter().any(|c| c == name) {
            continue;
        }
        let Some(ctx) = ctxs.get(i) else { continue };
        let mark = num(&ctx["markPx"]).max(num(&ctx["midPx"]));
        if mark <= 0.0 {
            continue;
        }
        out.insert(name.to_string(), hl_quote(mark, num(&ctx["prevDayPx"]), num(&ctx["dayBaseVlm"])));
    }
}

// ── Symbol catalogs ──────────────────────────────────────────────────────────

/// One tradable symbol of the two public sources.
#[derive(Debug, Clone)]
pub struct CatalogEntry {
    pub exchange: &'static str,
    pub ticker: String,
    pub name: String,
}

struct Catalog {
    at: Instant,
    rows: Vec<CatalogEntry>,
}

async fn binance_catalog() -> Result<Vec<CatalogEntry>> {
    let value = get_json(&format!("{BINANCE_BASE}/api/v3/exchangeInfo")).await?;
    let symbols = value["symbols"].as_array().ok_or_else(|| anyhow!("Binance exchangeInfo: no symbols"))?;
    let mut out = Vec::new();
    for s in symbols {
        if s["status"].as_str() != Some("TRADING") {
            continue;
        }
        let quote = s["quoteAsset"].as_str().unwrap_or_default();
        if !matches!(quote, "USDT" | "USDC" | "FDUSD" | "TUSD") {
            continue;
        }
        let (Some(base), Some(ticker)) = (s["baseAsset"].as_str(), s["symbol"].as_str()) else { continue };
        out.push(CatalogEntry {
            exchange: "BINANCE",
            ticker: ticker.to_string(),
            name: format!("{base}/{quote}"),
        });
    }
    Ok(out)
}

async fn binance_futures_catalog() -> Result<Vec<CatalogEntry>> {
    let value = get_json(&format!("{BINANCE_FUTURES_BASE}/fapi/v1/exchangeInfo")).await?;
    let symbols = value["symbols"].as_array().ok_or_else(|| anyhow!("Binance futures exchangeInfo: no symbols"))?;
    let mut out = Vec::new();
    for s in symbols {
        if s["contractType"].as_str() != Some("PERPETUAL") || s["status"].as_str() != Some("TRADING") {
            continue;
        }
        if s["quoteAsset"].as_str() != Some("USDT") {
            continue;
        }
        let (Some(base), Some(ticker)) = (s["baseAsset"].as_str(), s["symbol"].as_str()) else { continue };
        out.push(CatalogEntry { exchange: "BINANCEFUT", ticker: ticker.to_string(), name: format!("{base}/USDT") });
    }
    Ok(out)
}

async fn hyperliquid_catalog() -> Result<Vec<CatalogEntry>> {
    let value = post_json(HYPERLIQUID_INFO, &json!({ "type": "meta" })).await?;
    let mut out = hl_catalog_entries(&value, None)?;
    // Builder-deployed perps (HIP-3): the tokenized shares are the "xyz" DEX
    // (its assets are named "xyz:AAPL"). The other builder DEXes hold separate
    // markets; asking only for "xyz" keeps the first catalog load quick.
    if let Ok(dexs) = post_json(HYPERLIQUID_INFO, &json!({ "type": "perpDexs" })).await {
        if let Some(dexs) = dexs.as_array() {
            for dex in dexs {
                if dex["name"].as_str() != Some("xyz") {
                    continue;
                }
                let Ok(meta) = post_json(HYPERLIQUID_INFO, &json!({ "type": "meta", "dex": "xyz" })).await else { continue };
                if let Ok(mut entries) = hl_catalog_entries(&meta, Some("xyz")) {
                    out.append(&mut entries);
                }
            }
        }
    }
    Ok(out)
}

fn hl_catalog_entries(value: &serde_json::Value, dex: Option<&str>) -> Result<Vec<CatalogEntry>> {
    let universe = value["universe"].as_array().ok_or_else(|| anyhow!("Hyperliquid meta: no universe"))?;
    let mut out = Vec::new();
    for asset in universe {
        if asset["isDelisted"].as_bool().unwrap_or(false) {
            continue;
        }
        let Some(name) = asset["name"].as_str() else { continue };
        let display = match dex {
            // A builder market's name is "dex:COIN"; show the share's ticker.
            Some(_) => format!("{}/USD", name.split_once(':').map_or(name, |(_, coin)| coin)),
            None => format!("{name}/USD"),
        };
        out.push(CatalogEntry { exchange: "HYPERLIQUID", ticker: name.to_string(), name: display });
    }
    Ok(out)
}

/// Both catalogs, cached for [`CATALOG_TTL`]. A source that fails is left out
/// rather than failing the whole search.
pub async fn catalog() -> Vec<CatalogEntry> {
    static CACHE: std::sync::OnceLock<tokio::sync::Mutex<Option<Catalog>>> = std::sync::OnceLock::new();
    let mut guard = CACHE.get_or_init(|| tokio::sync::Mutex::new(None)).lock().await;
    if let Some(cached) = guard.as_ref() {
        if cached.at.elapsed() < CATALOG_TTL {
            return cached.rows.clone();
        }
    }
    let (binance, futures, hyperliquid) = tokio::join!(binance_catalog(), binance_futures_catalog(), hyperliquid_catalog());
    let mut rows = Vec::new();
    match binance {
        Ok(mut r) => rows.append(&mut r),
        Err(e) => eprintln!("[crypto] Binance catalog: {e:#}"),
    }
    match futures {
        Ok(mut r) => rows.append(&mut r),
        Err(e) => eprintln!("[crypto] Binance futures catalog: {e:#}"),
    }
    match hyperliquid {
        Ok(mut r) => rows.append(&mut r),
        Err(e) => eprintln!("[crypto] Hyperliquid catalog: {e:#}"),
    }
    *guard = Some(Catalog { at: Instant::now(), rows: rows.clone() });
    rows
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn interval_widths() {
        assert_eq!(interval_step_ms("1m"), Some(60_000));
        assert_eq!(interval_step_ms("4h"), Some(14_400_000));
        assert_eq!(interval_step_ms("1d"), Some(86_400_000));
        assert_eq!(interval_step_ms("7x"), None);
    }

    #[test]
    fn numeric_strings_parse() {
        assert_eq!(num(&json!("1.25")), 1.25);
        assert_eq!(num(&json!(3)), 3.0);
        assert_eq!(num(&json!(null)), 0.0);
    }
}
