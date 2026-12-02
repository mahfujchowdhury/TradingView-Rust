/*
 * Built-in public crypto provider — Binance spot and Hyperliquid perpetuals.
 *
 * Why it exists: a build from source without a gateway token (`build.rs`) has
 * no market data, which makes the app impossible to try. This provider reads
 * the two exchanges' public, keyless APIs instead, so the same chart code,
 * watchlists, alerts and scripts work on real crypto data. It is selected with
 * `DATA_PROVIDER=crypto` (also `binance` / `hyperliquid`), and automatically
 * when the build has no gateway token.
 *
 * The exchange is part of the symbol: "BINANCE:BTCUSDT" and
 * "HYPERLIQUID:BTC". A bare ticker goes to Binance, with USDT added when it
 * has no quote ("BTC" → "BTCUSDT"), so a number typed into the symbol box
 * works without a prefix.
 *
 * Live data is polled, not streamed: one 24-hour ticker request covers every
 * subscribed symbol of a source, and only charted symbols ask for their 1m
 * and 1d candles. The poller emits the same `TradeTick` / `ChartAggregate` /
 * `ChartQuote` events the gateway transport emits, so the views need no
 * changes.
 */
use super::capabilities::{
    DataStatus, HistoryFloor, HistoryProbe, ProviderCapabilities, ReferenceCaps, ResolutionCaps, StreamCaps,
};
use super::crypto_rest::{self, Quote};
use super::{DataProvider, HistoryProvider, RealtimeProvider, ReferenceProvider};
use crate::data::market_stream::{
    ChartAggregate, ChartQuote, SubscribeMsg, SubscriptionState, TradeTick, WsHandle,
};
use crate::data::session::{Subsession, SymbolSession};
use crate::data::symbol::SymbolRef;
use crate::data::types::{Candle, DividendEvent, NewsItem, Snapshot, SplitEvent, SymbolSearchResult, TickerInfo};
use crate::host::{Event, HostRef};
use anyhow::{bail, Result};
use chrono::{NaiveDate, Utc};
use std::collections::{HashMap, HashSet};
use std::time::Duration;
use tokio::sync::mpsc;
use tokio::time::{interval, Instant, MissedTickBehavior};

/// Name of this provider (`DATA_PROVIDER`, the frontend adapter key).
pub const CRYPTO_PROVIDER: &str = "crypto";

/// How often the live task refreshes quotes and charted bars.
const POLL_INTERVAL: Duration = Duration::from_secs(3);
/// Shortest wait between two polls asked by a subscription change.
const MIN_GAP: Duration = Duration::from_secs(1);

/// The two public sources.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
enum Source {
    Binance,
    BinanceFutures,
    Hyperliquid,
}

impl Source {
    fn of(sym: &SymbolRef) -> Self {
        match sym.exchange.as_str() {
            "BINANCEFUT" | "BINANCE-FUTURES" | "BINANCE_FUTURES" => Self::BinanceFutures,
            "HYPERLIQUID" | "HL" => Self::Hyperliquid,
            _ => Self::Binance,
        }
    }

    fn name(self) -> &'static str {
        match self {
            Self::Binance => "BINANCE",
            Self::BinanceFutures => "BINANCEFUT",
            Self::Hyperliquid => "HYPERLIQUID",
        }
    }

    /// The source's own symbol for an app symbol.
    fn ticker(self, sym: &SymbolRef) -> String {
        match self {
            Self::Binance | Self::BinanceFutures => binance_ticker(&sym.ticker),
            Self::Hyperliquid => hyperliquid_coin(&sym.ticker),
        }
    }

    fn parse(full: &str) -> (Self, String) {
        let sym = SymbolRef::parse(full);
        let source = Self::of(&sym);
        (source, source.ticker(&sym))
    }
}

/// Binance spot symbol: "BTC" becomes "BTCUSDT"; an already-quoted pair is
/// kept. Separators a user may type are removed ("BTC/USDT" → "BTCUSDT").
fn binance_ticker(ticker: &str) -> String {
    let t: String = ticker.trim().to_uppercase().chars().filter(|c| *c != '-' && *c != '/').collect();
    if t.is_empty() {
        return t;
    }
    const QUOTES: [&str; 7] = ["USDT", "USDC", "FDUSD", "TUSD", "BTC", "ETH", "BNB"];
    // A quote suffix needs a base before it: bare "BTC" is the base of
    // BTC/USDT, while "ETHBTC" is already a pair.
    if QUOTES.iter().any(|q| t.ends_with(q) && t.len() > q.len()) {
        return t;
    }
    if let Some(base) = t.strip_suffix("USD") {
        if !base.is_empty() {
            return format!("{base}USDT");
        }
    }
    format!("{t}USDT")
}

/// Hyperliquid coin: "BTC", "BTC-USD" and "BTCUSDT" all mean BTC; a spot pair
/// ("PURR/USDC") is kept as the exchange writes it.
fn hyperliquid_coin(ticker: &str) -> String {
    let t = ticker.trim().to_uppercase();
    // A HIP-3 builder-deployed market (tokenized shares: "xyz:AAPL") keeps its
    // DEX prefix, which the exchange writes in lower case.
    if let Some((dex, coin)) = t.split_once(':') {
        if !dex.is_empty() && !coin.is_empty() {
            return format!("{}:{}", dex.to_ascii_lowercase(), coin);
        }
    }
    if t.contains('/') || t.contains('-') {
        return t;
    }
    for quote in ["USDT", "USDC", "USD"] {
        if let Some(base) = t.strip_suffix(quote) {
            if !base.is_empty() {
                return base.to_string();
            }
        }
    }
    t
}

fn display_name(source: Source, ticker: &str) -> String {
    match source {
        Source::Binance | Source::BinanceFutures => {
            for quote in ["FDUSD", "USDT", "USDC", "TUSD"] {
                if let Some(base) = ticker.strip_suffix(quote) {
                    if !base.is_empty() {
                        return format!("{base}/{quote}");
                    }
                }
            }
            ticker.to_string()
        }
        Source::Hyperliquid => {
            if ticker.contains('/') {
                ticker.to_string()
            } else if let Some((_, coin)) = ticker.split_once(':') {
                // A builder-deployed market ("xyz:AAPL"): show the share's ticker.
                format!("{coin}/USD")
            } else {
                format!("{ticker}/USD")
            }
        }
    }
}

fn quote_currency(source: Source, ticker: &str) -> String {
    match source {
        Source::Binance | Source::BinanceFutures => {
            for quote in ["FDUSD", "USDT", "USDC", "TUSD"] {
                if ticker.ends_with(quote) {
                    return quote.to_string();
                }
            }
            "USDT".to_string()
        }
        Source::Hyperliquid => "USD".to_string(),
    }
}

/// Internal bar size for a minute multiplier. Both sources name these the same.
fn minute_interval(mult: u32) -> Option<&'static str> {
    match mult {
        1 => Some("1m"),
        3 => Some("3m"),
        5 => Some("5m"),
        15 => Some("15m"),
        30 => Some("30m"),
        60 => Some("1h"),
        120 => Some("2h"),
        240 => Some("4h"),
        _ => None,
    }
}

fn start_ms(d: NaiveDate) -> i64 {
    d.and_hms_opt(0, 0, 0).map_or(0, |t| t.and_utc().timestamp_millis())
}

fn end_ms(d: NaiveDate) -> i64 {
    start_ms(d.succ_opt().unwrap_or(d)) - 1
}

async fn fetch_candles(source: Source, ticker: &str, interval: &str, from_ms: i64, to_ms: i64) -> Result<Vec<Candle>> {
    match source {
        Source::Binance => crypto_rest::binance_candles(ticker, interval, from_ms, to_ms).await,
        Source::BinanceFutures => crypto_rest::binance_futures_candles(ticker, interval, from_ms, to_ms).await,
        Source::Hyperliquid => crypto_rest::hyperliquid_candles(ticker, interval, from_ms, to_ms).await,
    }
}

async fn fetch_quotes(source: Source, tickers: &[String]) -> Result<HashMap<String, Quote>> {
    match source {
        Source::Binance => crypto_rest::binance_quotes(tickers).await,
        Source::BinanceFutures => crypto_rest::binance_futures_quotes(tickers).await,
        Source::Hyperliquid => crypto_rest::hyperliquid_quotes(tickers).await,
    }
}

pub struct CryptoProvider;

#[async_trait::async_trait]
impl HistoryProvider for CryptoProvider {
    async fn daily_aggs(
        &self,
        sym: &SymbolRef,
        from: NaiveDate,
        to: NaiveDate,
        _adjusted: bool,
    ) -> Result<Vec<Candle>> {
        let (source, ticker) = Source::parse(&sym.full());
        fetch_candles(source, &ticker, "1d", start_ms(from), end_ms(to)).await
    }

    async fn minute_aggs(
        &self,
        sym: &SymbolRef,
        mult: u32,
        from: NaiveDate,
        to: NaiveDate,
        _adjusted: bool,
    ) -> Result<Vec<Candle>> {
        let Some(interval) = minute_interval(mult) else {
            bail!("{mult}-minute bars are not served by the crypto data source");
        };
        let (source, ticker) = Source::parse(&sym.full());
        fetch_candles(source, &ticker, interval, start_ms(from), end_ms(to)).await
    }

    async fn second_aggs(
        &self,
        _sym: &SymbolRef,
        _mult: u32,
        _from: NaiveDate,
        _to: NaiveDate,
        _adjusted: bool,
    ) -> Result<Vec<Candle>> {
        // The capabilities advertise no seconds, so the picker never asks.
        Ok(Vec::new())
    }

    async fn second_tail(
        &self,
        _sym: &SymbolRef,
        _mult: u32,
        _since_sec: f64,
        _adjusted: bool,
    ) -> Result<Vec<Candle>> {
        Ok(Vec::new())
    }
}

#[async_trait::async_trait]
impl ReferenceProvider for CryptoProvider {
    async fn ticker_info(&self, sym: &SymbolRef) -> Result<TickerInfo> {
        let (source, ticker) = Source::parse(&sym.full());
        let name = display_name(source, &ticker);
        Ok(TickerInfo {
            ticker: sym.ticker.clone(),
            name: Some(name.clone()),
            exchange: Some(source.name().to_string()),
            industry: None,
            sector: None,
            currency: Some(quote_currency(source, &ticker)),
            description: Some(format!("{name} — public {} market data", source.name())),
            homepage_url: None,
            total_employees: None,
            market_cap: None,
            figi: None,
            symbol_type: Some("crypto".into()),
            security_type: Some("crypto".into()),
            icon_url: None,
            ..Default::default()
        })
    }

    async fn symbol_session(&self, _sym: &SymbolRef) -> Result<SymbolSession> {
        Ok(crypto_session())
    }

    async fn ticker_snapshot(&self, sym: &SymbolRef) -> Result<Snapshot> {
        let (source, ticker) = Source::parse(&sym.full());
        let mut quote = fetch_quotes(source, &[ticker.clone()])
            .await?
            .remove(&ticker)
            .ok_or_else(|| anyhow::anyhow!("no quote for {}", sym.full()))?;
        // The 24-hour ticker's high/low is rolling; the details panel wants
        // the current UTC session. One extra candle request gives it.
        let today = crate::clock::utc().date_naive();
        let now = crate::clock::now_ms() as i64;
        if let Ok(bars) = fetch_candles(source, &ticker, "1d", start_ms(today), now).await {
            if let Some(bar) = bars.last() {
                quote.high = bar.high;
                quote.low = bar.low;
                quote.volume = bar.volume;
            }
        }
        Ok(Snapshot {
            ticker: sym.ticker.clone(),
            last: quote.last,
            change: quote.change,
            change_percent: quote.change_percent,
            day_high: quote.high,
            day_low: quote.low,
            day_volume: quote.volume,
            ext_change_percent: None,
            source: "live".into(),
            updated_ms: crate::clock::now_ms(),
        })
    }

    async fn search(&self, query: &str, type_filter: Option<&str>) -> Result<Vec<SymbolSearchResult>> {
        if type_filter.is_some_and(|t| t != "crypto") {
            return Ok(Vec::new());
        }
        let q = query.trim().to_uppercase();
        let rows = crypto_rest::catalog().await;
        if q.is_empty() {
            return Ok(popular(&rows));
        }
        let mut hits: Vec<(u8, &crypto_rest::CatalogEntry)> = rows
            .iter()
            .filter_map(|entry| {
                let ticker = entry.ticker.to_uppercase();
                let name = entry.name.to_uppercase();
                let rank = if ticker == q {
                    0
                } else if ticker.starts_with(&q) {
                    1
                } else if ticker.contains(&q) {
                    2
                } else if name.contains(&q) {
                    3
                } else {
                    return None;
                };
                Some((rank, entry))
            })
            .collect();
        hits.sort_by_key(|(rank, entry)| (*rank, entry.ticker.len()));
        Ok(hits.into_iter().take(40).map(row_of).collect())
    }

    async fn dividends(&self, _sym: &SymbolRef) -> Result<Vec<DividendEvent>> {
        Ok(Vec::new())
    }

    async fn splits(&self, _sym: &SymbolRef) -> Result<Vec<SplitEvent>> {
        Ok(Vec::new())
    }

    async fn latest_news(&self, _sym: &SymbolRef, _limit: u32) -> Vec<NewsItem> {
        Vec::new()
    }

    async fn icon(&self, _encoded: &str) -> Result<(Vec<u8>, String)> {
        bail!("the crypto data source has no symbol icons")
    }
}

fn row_of((_, entry): (u8, &crypto_rest::CatalogEntry)) -> SymbolSearchResult {
    SymbolSearchResult {
        ticker: entry.ticker.clone(),
        name: Some(entry.name.clone()),
        market: Some("crypto".into()),
        locale: Some("global".into()),
        exchange: Some(entry.exchange.to_string()),
        r#type: Some("crypto".into()),
    }
}

/// The rows an empty search box shows: a short, recognizable list rather than
/// thousands of pairs.
fn popular(rows: &[crypto_rest::CatalogEntry]) -> Vec<SymbolSearchResult> {
    const POPULAR: [(&str, &str); 15] = [
        ("BINANCE", "BTCUSDT"),
        ("BINANCE", "ETHUSDT"),
        ("BINANCE", "SOLUSDT"),
        ("BINANCE", "BNBUSDT"),
        ("BINANCE", "XRPUSDT"),
        ("BINANCEFUT", "BTCUSDT"),
        ("BINANCEFUT", "ETHUSDT"),
        ("BINANCEFUT", "SOLUSDT"),
        ("HYPERLIQUID", "BTC"),
        ("HYPERLIQUID", "ETH"),
        ("HYPERLIQUID", "SOL"),
        ("HYPERLIQUID", "HYPE"),
        // Tokenized shares (HIP-3 "xyz" DEX).
        ("HYPERLIQUID", "xyz:AAPL"),
        ("HYPERLIQUID", "xyz:TSLA"),
        ("HYPERLIQUID", "xyz:NVDA"),
    ];
    POPULAR
        .iter()
        .filter_map(|(exchange, ticker)| {
            rows.iter()
                .find(|e| e.exchange == *exchange && e.ticker == *ticker)
                .map(|e| row_of((0, e)))
        })
        .collect()
}

impl RealtimeProvider for CryptoProvider {
    fn spawn(&self, host: HostRef) -> WsHandle {
        let (tx, rx) = mpsc::channel::<SubscribeMsg>(32);
        crate::rt::spawn(async move { run_poller(host, rx).await });
        WsHandle { tx }
    }
}

#[async_trait::async_trait]
impl DataProvider for CryptoProvider {
    fn name(&self) -> &'static str {
        CRYPTO_PROVIDER
    }

    fn capabilities(&self) -> ProviderCapabilities {
        ProviderCapabilities {
            name: self.name().to_string(),
            resolutions: ResolutionCaps {
                seconds: Vec::new(),
                minutes: vec![1, 3, 5, 15, 30, 60, 120, 240],
                daily: true,
                weekly_monthly_from_daily: true,
            },
            max_bars_per_request: 50_000,
            adjusted_toggle: false,
            extended_hours: false,
            reference: ReferenceCaps {
                search: true,
                search_type_filter: true,
                snapshot: true,
                dividends: false,
                splits: false,
                news: false,
                icons: false,
            },
            entitlements: None,
        }
    }

    fn credential_id(&self) -> Option<String> {
        // Public endpoints: nothing to probe, nothing to cache.
        None
    }

    async fn probe_history(&self) -> Result<HistoryProbe> {
        Ok(HistoryProbe {
            data_status: DataStatus::Streaming,
            raw_status: "realtime".into(),
            delay_sec: 0,
            floor: HistoryFloor { second: None, minute: None, day: None },
        })
    }

    async fn probe_stream(&self, _data_status: DataStatus) -> Result<StreamCaps> {
        Ok(StreamCaps { minute_bars: true, second_bars: false, trades: false, quotes: true })
    }
}

/// One symbol source pair watched by the poller, with every app full name it
/// answers and the panes that chart it.
struct Group {
    source: Source,
    ticker: String,
    full: Vec<String>,
    charts: Vec<String>,
}

fn groups(state: &SubscriptionState) -> Vec<Group> {
    let mut by_key: HashMap<(Source, String), Group> = HashMap::new();
    for full in state.all_symbols() {
        let (source, ticker) = Source::parse(&full);
        let group = by_key.entry((source, ticker.clone())).or_insert_with(|| Group {
            source,
            ticker,
            full: Vec::new(),
            charts: Vec::new(),
        });
        if state.is_chart_symbol(&full) {
            group.charts.push(full.clone());
        }
        group.full.push(full);
    }
    by_key.into_values().collect()
}

async fn run_poller(host: HostRef, mut rx: mpsc::Receiver<SubscribeMsg>) {
    let mut state = SubscriptionState::default();
    let mut timer = interval(POLL_INTERVAL);
    timer.set_missed_tick_behavior(MissedTickBehavior::Delay);
    let mut last_poll: Option<Instant> = None;

    loop {
        tokio::select! {
            _ = timer.tick() => {
                poll(&host, &state).await;
                last_poll = Some(Instant::now());
            }
            msg = rx.recv() => {
                let Some(msg) = msg else { return };
                let mut burst = vec![msg];
                while let Ok(m) = rx.try_recv() {
                    burst.push(m);
                }
                let before: HashSet<String> = state.all_symbols();
                for m in burst {
                    state.apply(m);
                }
                // A new symbol populates without waiting for the next tick.
                if !state.all_symbols().is_subset(&before) {
                    if let Some(t) = last_poll {
                        tokio::time::sleep_until(t + MIN_GAP).await;
                    }
                    poll(&host, &state).await;
                    last_poll = Some(Instant::now());
                }
            }
        }
    }
}

async fn poll(host: &HostRef, state: &SubscriptionState) {
    let groups = groups(state);
    if groups.is_empty() {
        return;
    }

    let mut by_source: HashMap<Source, Vec<String>> = HashMap::new();
    for g in &groups {
        by_source.entry(g.source).or_default().push(g.ticker.clone());
    }
    let binance = by_source.remove(&Source::Binance).unwrap_or_default();
    let futures = by_source.remove(&Source::BinanceFutures).unwrap_or_default();
    let hyperliquid = by_source.remove(&Source::Hyperliquid).unwrap_or_default();
    let (binance, futures, hyperliquid) = tokio::join!(
        crypto_rest::binance_quotes(&binance),
        crypto_rest::binance_futures_quotes(&futures),
        crypto_rest::hyperliquid_quotes(&hyperliquid),
    );
    let mut quotes: HashMap<(Source, String), Quote> = HashMap::new();
    match binance {
        Ok(rows) => quotes.extend(rows.into_iter().map(|(t, q)| ((Source::Binance, t), q))),
        Err(e) => eprintln!("[crypto] Binance quotes: {e:#}"),
    }
    match futures {
        Ok(rows) => quotes.extend(rows.into_iter().map(|(t, q)| ((Source::BinanceFutures, t), q))),
        Err(e) => eprintln!("[crypto] Binance futures quotes: {e:#}"),
    }
    match hyperliquid {
        Ok(rows) => quotes.extend(rows.into_iter().map(|(t, q)| ((Source::Hyperliquid, t), q))),
        Err(e) => eprintln!("[crypto] Hyperliquid quotes: {e:#}"),
    }

    let now_ms = crate::clock::now_ms() as i64;
    let today = Utc::now().date_naive();
    for g in groups {
        let Some(quote) = quotes.get(&(g.source, g.ticker.clone())) else { continue };
        if quote.last <= 0.0 {
            continue;
        }
        let (minute, day) = if g.charts.is_empty() {
            (None, None)
        } else {
            let from = now_ms - 5 * 60_000;
            let (minute, day) = tokio::join!(
                fetch_candles(g.source, &g.ticker, "1m", from, now_ms),
                fetch_candles(g.source, &g.ticker, "1d", start_ms(today), now_ms),
            );
            (
                minute.ok().and_then(|bars| bars.into_iter().last()),
                day.ok().and_then(|bars| bars.into_iter().last()),
            )
        };
        for full in &g.full {
            if let Some(event) = trade_tick(full, quote, minute.as_ref()) {
                host.on_quote(full, quote.last, minute.as_ref());
                let _ = event.emit(host);
            }
        }
        for full in &g.charts {
            if let Some(event) = chart_aggregate(full, minute.clone(), day.clone()) {
                let _ = event.emit(host);
            }
            if let Some(event) = chart_quote(full, quote, now_ms) {
                let _ = event.emit(host);
            }
        }
    }
}

fn trade_tick(full: &str, quote: &Quote, minute: Option<&Candle>) -> Option<TradeTick> {
    (quote.last > 0.0).then(|| TradeTick {
        symbol: full.to_string(),
        price: quote.last,
        change: Some(quote.change),
        change_percent: Some(quote.change_percent),
        ext_change_percent: None,
        volume: Some(quote.volume),
        source: Some("live".into()),
        trade_price: minute.map(|b| b.close),
        trade_time: minute.map(|b| b.time),
        trade_high: minute.map(|b| b.high),
        trade_low: minute.map(|b| b.low),
        day_high: (quote.high > 0.0).then_some(quote.high),
        day_low: (quote.low > 0.0).then_some(quote.low),
    })
}

fn chart_aggregate(full: &str, minute: Option<Candle>, day: Option<Candle>) -> Option<ChartAggregate> {
    // A day-only tick (time 0) updates the daily family and is skipped by the
    // intraday bucketing, exactly like the gateway poller's.
    let (bar, time) = match minute {
        Some(bar) => {
            let time = bar.time;
            (bar, time)
        }
        None => (day.clone()?, 0.0),
    };
    Some(ChartAggregate {
        symbol: full.to_string(),
        time,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume,
        day,
    })
}

fn chart_quote(full: &str, quote: &Quote, now_ms: i64) -> Option<ChartQuote> {
    let (Some(bid), Some(ask)) = (quote.bid, quote.ask) else { return None };
    Some(ChartQuote {
        symbol: full.to_string(),
        time: now_ms as f64,
        bid: Some(bid),
        ask: Some(ask),
        bid_size: None,
        ask_size: None,
    })
}

/// The session of every crypto symbol: always open, UTC dates, a tick by price
/// band (8 decimals under a cent, 2 above a thousand).
fn crypto_session() -> SymbolSession {
    SymbolSession {
        timezone: "Etc/UTC".into(),
        session: "24x7".into(),
        subsessions: vec![Subsession::new("regular", "Regular Trading Hours", "24x7")],
        holidays: String::new(),
        corrections: String::new(),
        pricescale: 100,
        minmov: 1,
        variable_tick_size: "0.00000001 0.01 0.0000001 1 0.00001 1000 0.01".into(),
        intervals: Vec::new(),
        bar_origin: None,
        point_value: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn binance_symbols_get_a_quote() {
        assert_eq!(binance_ticker("BTC"), "BTCUSDT");
        assert_eq!(binance_ticker("btc/usdt"), "BTCUSDT");
        assert_eq!(binance_ticker("ETHUSDT"), "ETHUSDT");
        assert_eq!(binance_ticker("SOL-USD"), "SOLUSDT");
        assert_eq!(binance_ticker("PEPE"), "PEPEUSDT");
        assert_eq!(binance_ticker("ETH"), "ETHUSDT");
        assert_eq!(binance_ticker("ETHBTC"), "ETHBTC");
    }

    #[test]
    fn hyperliquid_coins_keep_spot_pairs() {
        assert_eq!(hyperliquid_coin("BTC"), "BTC");
        assert_eq!(hyperliquid_coin("ethusdt"), "ETH");
        assert_eq!(hyperliquid_coin("BTC-USD"), "BTC-USD");
        assert_eq!(hyperliquid_coin("PURR/USDC"), "PURR/USDC");
        assert_eq!(hyperliquid_coin("xyz:AAPL"), "xyz:AAPL");
        assert_eq!(hyperliquid_coin("XYZ:AAPL"), "xyz:AAPL");
    }

    #[test]
    fn exchange_prefix_picks_the_source() {
        assert_eq!(Source::parse("BINANCE:BTCUSDT"), (Source::Binance, "BTCUSDT".into()));
        assert_eq!(Source::parse("HYPERLIQUID:BTC"), (Source::Hyperliquid, "BTC".into()));
        assert_eq!(Source::parse("BTC"), (Source::Binance, "BTCUSDT".into()));
    }

    #[test]
    fn intervals_cover_the_capabilities() {
        for mult in CryptoProvider.capabilities().resolutions.minutes {
            assert!(minute_interval(mult).is_some(), "{mult}");
        }
    }

    #[test]
    fn crypto_session_trades_every_day() {
        let s = crypto_session();
        assert_eq!((s.timezone.as_str(), s.session.as_str()), ("Etc/UTC", "24x7"));
        let cal = crate::data::calendar::SessionCalendar::new(&s);
        let d = NaiveDate::from_ymd_opt(2026, 11, 28).unwrap(); // a Saturday
        assert!(cal.is_trading_day(d));
    }
}
