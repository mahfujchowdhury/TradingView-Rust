/*
 * Native MetaTrader 5 connections.
 *
 * Each added account is a real MT5 login on the broker's own access servers
 * (candlecraft-mt5), with no MetaTrader terminal and no EA. The password lives
 * in the OS credential store; mt5.json under the app config folder keeps only
 * the account metadata. Datafeed and symbol search reach these through
 * `route()` and the helpers below.
 */
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use candlecraft_core::history::History;
use candlecraft_mt5::{Client, Config, Symbol, Timeframe};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::data::session::SymbolSession;
use crate::data::types::{Candle, ChartQuote, ChartTrade, Snapshot, SymbolSearchResult, TickerInfo, TradeTick};
use tauri_specta::Event;

const FILE: &str = "mt5.json";

type QuoteTask = tauri::async_runtime::JoinHandle<()>;

#[derive(Default)]
pub struct Mt5Manager {
    inner: Mutex<Inner>,
}

#[derive(Default)]
struct Inner {
    accounts: Vec<SavedAccount>,
    clients: HashMap<String, Client>,
    tasks: HashMap<String, QuoteTask>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedAccount {
    id: String,
    label: String,
    broker: String,
    exchange: String,
    server: String,
    login: String,
    demo: bool,
}

#[derive(Clone, Debug, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Mt5AccountView {
    pub id: String,
    pub label: String,
    pub broker: String,
    pub exchange: String,
    pub server: String,
    pub login: String,
    pub demo: bool,
    pub connected: bool,
    pub symbols: u32,
}

#[derive(Clone, Debug, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Mt5Quote {
    pub account: String,
    pub exchange: String,
    pub ticker: String,
    pub bid: f64,
    pub ask: f64,
    pub time_ms: i64,
}

#[derive(Clone, Debug)]
pub struct Route {
    pub account: String,
    pub exchange: String,
    pub ticker: String,
}

fn config_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join(FILE))
}

fn read_saved(app: &AppHandle) -> Vec<SavedAccount> {
    let path = match config_path(app) {
        Ok(path) => path,
        Err(_) => return Vec::new(),
    };
    std::fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

fn write_saved(app: &AppHandle, accounts: &[SavedAccount]) -> Result<(), String> {
    let path = config_path(app)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(accounts).map_err(|e| e.to_string())?;
    std::fs::write(path, text).map_err(|e| e.to_string())
}

fn secret_entry(app: &AppHandle, id: &str) -> keyring::Result<keyring::Entry> {
    keyring::Entry::new(&app.config().identifier, &format!("mt5:{id}:password"))
}

fn read_password(app: &AppHandle, id: &str) -> Option<String> {
    secret_entry(app, id).ok()?.get_password().ok()
}

fn save_password(app: &AppHandle, id: &str, password: &str) -> Result<(), String> {
    secret_entry(app, id)
        .and_then(|entry| entry.set_password(password))
        .map_err(|e| format!("The credential store refused the password: {e}"))
}

fn forget_password(app: &AppHandle, id: &str) {
    if let Ok(entry) = secret_entry(app, id) {
        let _ = entry.delete_credential();
    }
}

fn broker_from_server(server: &str) -> String {
    let first = server.split('-').next().unwrap_or(server);
    match first.to_ascii_lowercase().as_str() {
        "exness" => "Exness".to_string(),
        "icmarkets" => "IC Markets".to_string(),
        "mxbroker" | "mx" => "MX Broker".to_string(),
        _ => {
            let mut chars = first.chars();
            match chars.next() {
                Some(c) => c.to_uppercase().collect::<String>() + chars.as_str(),
                None => server.to_string(),
            }
        }
    }
}

fn exchange_code(broker: &str) -> String {
    let code: String = broker.chars().filter(|c| c.is_ascii_alphanumeric()).collect();
    if code.is_empty() {
        "MT5".to_string()
    } else {
        code.to_ascii_uppercase()
    }
}

fn is_demo(server: &str) -> bool {
    let lower = server.to_ascii_lowercase();
    lower.contains("trial") || lower.contains("demo")
}

fn symbol_type(name: &str) -> String {
    let upper = name.to_ascii_uppercase();
    if ["BTC", "ETH", "SOL", "XRP", "DOGE", "ADA", "AVAX", "LINK"].iter().any(|s| upper.contains(s)) {
        return "crypto".to_string();
    }
    if upper.contains("XAU") || upper.contains("XAG") {
        return "cfd".to_string();
    }
    if ["US30", "NAS", "SPX", "GER", "UK100", "JP225", "FRA", "DE30"].iter().any(|s| upper.contains(s)) {
        return "index".to_string();
    }
    let base = strip_suffix(&upper);
    if base.len() == 6 && base.chars().all(|c| c.is_ascii_alphabetic()) {
        return "forex".to_string();
    }
    if base.chars().any(|c| c.is_ascii_digit()) {
        "cfd".to_string()
    } else {
        "stock".to_string()
    }
}

fn strip_suffix(name: &str) -> String {
    let mut base = name.to_string();
    for suffix in ["247M", "M", "C", "+", "PRO", ".", "_"] {
        base = base.trim_end_matches(suffix).to_string();
    }
    base
}

fn quote_currency(name: &str) -> String {
    let base = strip_suffix(&name.to_ascii_uppercase());
    if base.len() >= 6 && base.chars().all(|c| c.is_ascii_alphabetic()) {
        base[base.len() - 3..].to_string()
    } else {
        "USD".to_string()
    }
}

fn now_sec() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

fn view(saved: &SavedAccount, inner: &Inner) -> Mt5AccountView {
    let connected = inner.clients.contains_key(&saved.id);
    let symbols = inner
        .clients
        .get(&saved.id)
        .map(|client| client.cached_symbols().len())
        .unwrap_or(0);
    Mt5AccountView {
        id: saved.id.clone(),
        label: saved.label.clone(),
        broker: saved.broker.clone(),
        exchange: saved.exchange.clone(),
        server: saved.server.clone(),
        login: saved.login.clone(),
        demo: saved.demo,
        connected,
        symbols: symbols as u32,
    }
}

async fn connect_client(server: &str, login: u64, password: &str) -> Result<(Client, bool, usize), String> {
    let client = Client::connect(Config::new(login, password, server))
        .await
        .map_err(|e| e.to_string())?;
    let account = client.account().await.map_err(|e| e.to_string())?;
    let symbols = client.symbols().await.map_err(|e| e.to_string())?;
    let server_name = if account.server.is_empty() { server.to_string() } else { account.server };
    Ok((client, is_demo(&server_name), symbols.len()))
}

fn spawn_quotes(app: AppHandle, saved: SavedAccount, client: Client) -> QuoteTask {
    let mut quotes = client.quotes();
    let account = saved.id.clone();
    let exchange = saved.exchange.clone();
    tauri::async_runtime::spawn(async move {
        while let Ok(quote) = quotes.recv().await {
            let ticker = quote.symbol;
            let symbol = format!("{exchange}:{ticker}");
            let time_sec = quote.time_ms as f64 / 1000.0;
            let _ = ChartTrade {
                symbol: symbol.clone(),
                time: time_sec,
                price: quote.bid,
                high: quote.bid,
                low: quote.bid,
                volume: 0.0,
                regular: true,
            }
            .emit(&app);
            let _ = ChartQuote {
                symbol: symbol.clone(),
                time: quote.time_ms as f64,
                bid: Some(quote.bid),
                ask: Some(quote.ask),
                bid_size: None,
                ask_size: None,
            }
            .emit(&app);
            let _ = TradeTick {
                symbol: symbol.clone(),
                price: quote.bid,
                change: None,
                change_percent: None,
                ext_change_percent: None,
                volume: None,
                source: Some("live".to_string()),
                trade_price: Some(quote.bid),
                trade_time: Some(time_sec),
                trade_high: Some(quote.bid),
                trade_low: Some(quote.bid),
                day_high: None,
                day_low: None,
            }
            .emit(&app);
            let _ = app.emit(
                "mt5-quote",
                Mt5Quote {
                    account: account.clone(),
                    exchange: exchange.clone(),
                    ticker,
                    bid: quote.bid,
                    ask: quote.ask,
                    time_ms: quote.time_ms,
                },
            );
        }
    })
}

impl Mt5Manager {
    pub fn load(&self, app: &AppHandle) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.accounts = read_saved(app);
        }
    }

    fn install(&self, app: &AppHandle, saved: SavedAccount, client: Client) -> Mt5AccountView {
        let mut inner = self.inner.lock().unwrap();
        if let Some(old) = inner.tasks.remove(&saved.id) {
            old.abort();
        }
        inner.clients.insert(saved.id.clone(), client);
        let task = spawn_quotes(app.clone(), saved.clone(), inner.clients.get(&saved.id).unwrap().clone());
        inner.tasks.insert(saved.id.clone(), task);
        if let Some(existing) = inner.accounts.iter_mut().find(|a| a.id == saved.id) {
            *existing = saved.clone();
        } else {
            inner.accounts.push(saved.clone());
        }
        let view = view(&saved, &inner);
        drop(inner);
        let _ = app.emit("mt5-accounts-changed", ());
        view
    }

    pub fn route(&self, symbol: &str) -> Option<Route> {
        let (exchange, ticker) = symbol.split_once(':')?;
        let inner = self.inner.lock().ok()?;
        let saved = inner
            .accounts
            .iter()
            .find(|a| a.exchange.eq_ignore_ascii_case(exchange))?;
        let ticker = inner
            .clients
            .get(&saved.id)
            .and_then(|client| client.resolve_name(ticker))
            .unwrap_or_else(|| ticker.to_string());
        Some(Route {
            account: saved.id.clone(),
            exchange: saved.exchange.clone(),
            ticker,
        })
    }

    fn client(&self, id: &str) -> Result<Client, String> {
        self.inner
            .lock()
            .map_err(|_| "MT5 manager is locked".to_string())?
            .clients
            .get(id)
            .cloned()
            .ok_or_else(|| "The MT5 account is not connected".to_string())
    }
}

/// Reconnects the saved accounts at startup. The password comes from the OS
/// credential store; a failure leaves the account listed as "Not connected".
pub fn auto_connect(app: &AppHandle) {
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        for saved in read_saved(&handle) {
            if handle.state::<Mt5Manager>().client(&saved.id).is_ok() {
                continue;
            }
            let Some(password) = read_password(&handle, &saved.id) else {
                continue;
            };
            let Ok(login) = saved.login.parse::<u64>() else {
                continue;
            };
            match connect_client(&saved.server, login, &password).await {
                Ok((client, demo, _)) => {
                    let saved = SavedAccount { demo, ..saved };
                    handle.state::<Mt5Manager>().install(&handle, saved, client);
                }
                Err(error) => eprintln!("[mt5] auto-connect {}: {error}", saved.login),
            }
        }
    });
}

/// Connects an account lazily when a chart/watchlist asks for its data and
/// startup auto-connect has not finished yet. The password comes from the OS
/// credential store; the app never asks for it twice.
pub async fn ensure_client(app: &AppHandle, manager: &Mt5Manager, id: &str) -> Result<Client, String> {
    if let Ok(client) = manager.client(id) {
        return Ok(client);
    }
    let saved = {
        let inner = manager.inner.lock().map_err(|_| "MT5 manager is locked".to_string())?;
        inner
            .accounts
            .iter()
            .find(|a| a.id == id)
            .cloned()
            .or_else(|| read_saved(app).into_iter().find(|a| a.id == id))
            .ok_or_else(|| "Unknown MT5 account".to_string())?
    };
    let password = read_password(app, id).ok_or_else(|| "The MT5 password is missing from the credential store".to_string())?;
    let login: u64 = saved.login.parse().map_err(|_| "Invalid account number".to_string())?;
    let (client, demo, _) = connect_client(&saved.server, login, &password).await?;
    let saved = SavedAccount { demo, ..saved };
    manager.install(app, saved, client);
    manager.client(id)
}

#[tauri::command]
#[specta::specta]
pub fn mt5_accounts(manager: State<'_, Mt5Manager>) -> Result<Vec<Mt5AccountView>, String> {
    let inner = manager.inner.lock().map_err(|_| "MT5 manager is locked".to_string())?;
    Ok(inner.accounts.iter().map(|a| view(a, &inner)).collect())
}

#[tauri::command]
#[specta::specta]
pub async fn mt5_add_account(
    app: AppHandle,
    manager: State<'_, Mt5Manager>,
    server: String,
    login: String,
    password: String,
    label: Option<String>,
) -> Result<Mt5AccountView, String> {
    let server = server.trim().to_string();
    let login = login.trim().to_string();
    if server.is_empty() || login.is_empty() || password.is_empty() {
        return Err("Enter the server, account number and password".to_string());
    }
    let login_number: u64 = login.parse().map_err(|_| "The account number must be digits".to_string())?;
    let broker = broker_from_server(&server);
    let base_exchange = exchange_code(&broker);
    {
        let inner = manager.inner.lock().map_err(|_| "MT5 manager is locked".to_string())?;
        if inner.accounts.iter().any(|a| a.server.eq_ignore_ascii_case(&server) && a.login == login) {
            return Err("That account is already added".to_string());
        }
    }
    let (client, demo, _) = connect_client(&server, login_number, &password).await?;
    let exchange = {
        let inner = manager.inner.lock().map_err(|_| "MT5 manager is locked".to_string())?;
        if inner.accounts.iter().any(|a| a.exchange.eq_ignore_ascii_case(&base_exchange)) {
            format!("{base_exchange}-{login}")
        } else {
            base_exchange
        }
    };
    let saved = SavedAccount {
        id: format!("{exchange}-{login}"),
        label: label.filter(|l| !l.trim().is_empty()).unwrap_or_else(|| format!("{broker} {login}")),
        broker,
        exchange,
        server,
        login,
        demo,
    };
    save_password(&app, &saved.id, &password)?;
    let mut accounts = read_saved(&app);
    accounts.retain(|a| a.id != saved.id);
    accounts.push(saved.clone());
    write_saved(&app, &accounts)?;
    Ok(manager.install(&app, saved, client))
}

#[tauri::command]
#[specta::specta]
pub async fn mt5_connect(app: AppHandle, manager: State<'_, Mt5Manager>, id: String) -> Result<Mt5AccountView, String> {
    let saved = {
        let inner = manager.inner.lock().map_err(|_| "MT5 manager is locked".to_string())?;
        inner
            .accounts
            .iter()
            .find(|a| a.id == id)
            .cloned()
            .or_else(|| read_saved(&app).into_iter().find(|a| a.id == id))
            .ok_or_else(|| "Unknown MT5 account".to_string())?
    };
    let password = read_password(&app, &saved.id).ok_or_else(|| "The MT5 password is missing from the credential store".to_string())?;
    let login: u64 = saved.login.parse().map_err(|_| "Invalid account number".to_string())?;
    let (client, demo, _) = connect_client(&saved.server, login, &password).await?;
    let saved = SavedAccount { demo, ..saved };
    Ok(manager.install(&app, saved, client))
}

#[tauri::command]
#[specta::specta]
pub async fn mt5_disconnect(app: AppHandle, manager: State<'_, Mt5Manager>, id: String) -> Result<(), String> {
    let client = {
        let mut inner = manager.inner.lock().map_err(|_| "MT5 manager is locked".to_string())?;
        if let Some(task) = inner.tasks.remove(&id) {
            task.abort();
        }
        inner.clients.remove(&id)
    };
    if let Some(client) = client {
        client.close().await;
    }
    let _ = app.emit("mt5-accounts-changed", ());
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn mt5_remove_account(app: AppHandle, manager: State<'_, Mt5Manager>, id: String) -> Result<(), String> {
    let client = {
        let mut inner = manager.inner.lock().map_err(|_| "MT5 manager is locked".to_string())?;
        if let Some(task) = inner.tasks.remove(&id) {
            task.abort();
        }
        inner.clients.remove(&id)
    };
    if let Some(client) = client {
        client.close().await;
    }
    forget_password(&app, &id);
    let mut accounts = read_saved(&app);
    accounts.retain(|a| a.id != id);
    write_saved(&app, &accounts)?;
    let mut inner = manager.inner.lock().map_err(|_| "MT5 manager is locked".to_string())?;
    inner.accounts.retain(|a| a.id != id);
    drop(inner);
    let _ = app.emit("mt5-accounts-changed", ());
    Ok(())
}

pub async fn search_symbols(app: &AppHandle, manager: &Mt5Manager, query: &str) -> Vec<SymbolSearchResult> {
    let accounts = {
        let Ok(inner) = manager.inner.lock() else { return Vec::new() };
        if inner.accounts.is_empty() {
            read_saved(app)
        } else {
            inner.accounts.clone()
        }
    };
    let query = query.trim().to_ascii_uppercase();
    let mut rows = Vec::new();
    for saved in accounts {
        let Ok(client) = ensure_client(app, manager, &saved.id).await else { continue };
        for symbol in client.cached_symbols() {
            if !query.is_empty() && !symbol.name.to_ascii_uppercase().contains(&query) {
                continue;
            }
            rows.push(SymbolSearchResult {
                ticker: symbol.name.clone(),
                name: Some(saved.broker.clone()),
                market: Some("forex".to_string()),
                locale: None,
                exchange: Some(saved.exchange.clone()),
                r#type: Some(symbol_type(&symbol.name)),
            });
            if rows.len() >= 100 {
                break;
            }
        }
        if rows.len() >= 100 {
            break;
        }
    }
    rows.sort_by(|a, b| a.ticker.cmp(&b.ticker));
    rows
}

#[tauri::command]
#[specta::specta]
pub async fn mt5_search(app: AppHandle, manager: State<'_, Mt5Manager>, query: String) -> Result<Vec<SymbolSearchResult>, String> {
    Ok(search_symbols(&app, &manager, &query).await)
}

#[tauri::command]
#[specta::specta]
pub async fn mt5_subscribe(app: AppHandle, manager: State<'_, Mt5Manager>, account: String, symbols: Vec<String>) -> Result<(), String> {
    let client = ensure_client(&app, &manager, &account).await?;
    let names: Vec<String> = symbols.iter().filter_map(|name| client.resolve_name(name)).collect();
    client.subscribe(&names).await.map_err(|e| e.to_string())
}

pub async fn subscribe_route(app: &AppHandle, manager: &Mt5Manager, route: &Route) -> Result<(), String> {
    let client = ensure_client(app, manager, &route.account).await?;
    let ticker = client.resolve_name(&route.ticker).unwrap_or_else(|| route.ticker.clone());
    client
        .subscribe(std::slice::from_ref(&ticker))
        .await
        .map_err(|e| e.to_string())
}

pub async fn daily_history(app: &AppHandle, manager: &Mt5Manager, route: &Route, days: u32) -> Result<History, String> {
    let client = ensure_client(app, manager, &route.account).await?;
    let ticker = client.resolve_name(&route.ticker).unwrap_or_else(|| route.ticker.clone());
    let to = now_sec();
    let from = to - (days.max(1) as i64) * 86400;
    let bars = client
        .candles(&ticker, Timeframe::D1, from, to)
        .await
        .map_err(|e| e.to_string())?;
    Ok(History { bars: to_candles(bars), partial: false })
}

pub async fn minute_history(
    app: &AppHandle,
    manager: &Mt5Manager,
    route: &Route,
    days: u32,
    interval: u32,
) -> Result<History, String> {
    let tf = match interval {
        1 => Timeframe::M1,
        5 => Timeframe::M5,
        15 => Timeframe::M15,
        30 => Timeframe::M30,
        60 => Timeframe::H1,
        240 => Timeframe::H4,
        _ => return Err(format!("MT5 does not serve the {interval}-minute interval directly")),
    };
    let client = ensure_client(app, manager, &route.account).await?;
    let ticker = client.resolve_name(&route.ticker).unwrap_or_else(|| route.ticker.clone());
    let to = now_sec();
    let from = to - (days.max(1) as i64) * 86400;
    let bars = client.candles(&ticker, tf, from, to).await.map_err(|e| e.to_string())?;
    Ok(History { bars: to_candles(bars), partial: false })
}

pub async fn history_before(
    app: &AppHandle,
    manager: &Mt5Manager,
    route: &Route,
    resolution: &str,
    from: i64,
    to: i64,
) -> Result<History, String> {
    let tf = Timeframe::from_resolution(resolution)
        .ok_or_else(|| format!("MT5 does not serve the {resolution} resolution"))?;
    let client = ensure_client(app, manager, &route.account).await?;
    let ticker = client.resolve_name(&route.ticker).unwrap_or_else(|| route.ticker.clone());
    let bars = client.candles(&ticker, tf, from, to).await.map_err(|e| e.to_string())?;
    Ok(History { bars: to_candles(bars), partial: false })
}

pub async fn ticker_info(app: &AppHandle, manager: &Mt5Manager, route: &Route) -> Option<TickerInfo> {
    let client = ensure_client(app, manager, &route.account).await.ok()?;
    let ticker = client.resolve_name(&route.ticker).unwrap_or_else(|| route.ticker.clone());
    let symbol = client.symbol(&ticker)?;
    Some(TickerInfo {
        ticker: ticker.clone(),
        name: Some(ticker.clone()),
        exchange: Some(route.exchange.clone()),
        currency: Some(quote_currency(&ticker)),
        symbol_type: Some(symbol_type(&ticker)),
        security_type: Some(symbol_type(&ticker)),
        ..TickerInfo::default()
    })
}

pub async fn session(app: &AppHandle, manager: &Mt5Manager, route: &Route) -> Option<SymbolSession> {
    let client = ensure_client(app, manager, &route.account).await.ok()?;
    let ticker = client.resolve_name(&route.ticker).unwrap_or_else(|| route.ticker.clone());
    let symbol = client.symbol(&ticker)?;
    let pricescale = 10f64.powi(symbol.digits.max(0)) as u32;
    Some(SymbolSession {
        timezone: "UTC".to_string(),
        session: "24x7".to_string(),
        subsessions: Vec::new(),
        holidays: String::new(),
        corrections: String::new(),
        pricescale,
        minmov: 1,
        variable_tick_size: String::new(),
        intervals: vec!["1", "5", "15", "30", "60", "240", "1D"].into_iter().map(str::to_string).collect(),
        bar_origin: None,
        point_value: Some(1.0),
    })
}

pub async fn snapshot(app: &AppHandle, manager: &Mt5Manager, route: &Route) -> Result<Snapshot, String> {
    let client = ensure_client(app, manager, &route.account).await?;
    let ticker = client.resolve_name(&route.ticker).unwrap_or_else(|| route.ticker.clone());
    let now = now_sec();
    let bars = client
        .candles(&ticker, Timeframe::D1, now - 10 * 86400, now)
        .await
        .map_err(|e| e.to_string())?;
    let day = bars.last();
    let prev = if bars.len() >= 2 { bars.get(bars.len() - 2) } else { None };
    let quote = client.quote(&ticker);
    let last = quote.map(|q| if q.bid > 0.0 { q.bid } else { q.ask }).or_else(|| day.map(|d| d.close)).unwrap_or(0.0);
    let previous = prev.map(|d| d.close).or_else(|| day.map(|d| d.open)).unwrap_or(last);
    let change = last - previous;
    let change_percent = if previous != 0.0 { change / previous * 100.0 } else { 0.0 };
    Ok(Snapshot {
        ticker,
        last,
        change,
        change_percent,
        day_high: day.map(|d| d.high).unwrap_or(last),
        day_low: day.map(|d| d.low).unwrap_or(last),
        day_volume: day.map(|d| d.tick_volume as f64).unwrap_or(0.0),
        ext_change_percent: None,
        source: "MT5".to_string(),
        updated_ms: now as f64 * 1000.0,
    })
}

pub fn symbols_for(manager: &Mt5Manager, account: &str) -> Vec<Symbol> {
    manager
        .client(account)
        .map(|client| client.cached_symbols())
        .unwrap_or_default()
}

fn to_candles(bars: Vec<candlecraft_mt5::Candle>) -> Vec<Candle> {
    bars.into_iter()
        .map(|bar| Candle {
            time: bar.timestamp as f64,
            open: bar.open,
            high: bar.high,
            low: bar.low,
            close: bar.close,
            volume: bar.tick_volume as f64,
        })
        .collect()
}

