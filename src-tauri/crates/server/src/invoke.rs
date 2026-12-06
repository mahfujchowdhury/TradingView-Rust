/*
 * `POST /api/invoke/<command>` — the desktop commands the web version needs,
 * with the arguments named as the bindings send them (camelCase). Their bodies
 * and argument structs are the core's (`candlecraft_core::commands`), shared
 * with the desktop app; what is left here is the web part: the client of a
 * call, its limits, and the HTTP status of an error. Commands of the desktop
 * shell (windows, updater, files, the alert engine) and the webhook relay are
 * not served: the web frontend has its own backing for them.
 */
use crate::clients::{valid_id, Subs, CLIENT_HEADER};
use crate::limits;
use crate::Shared;
use axum::body::Bytes;
use axum::extract::{ConnectInfo, Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use candlecraft_core::commands::{self as core, args};
use candlecraft_core::data::types::SubscribeMsg;
use candlecraft_core::error::Error;
use candlecraft_core::pine::{PineBar, PineEngine};
use candlecraft_core::sync::LockExt;
use candlecraft_core::history;
use serde::de::DeserializeOwned;
use serde::Serialize;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use tokio::sync::{OwnedSemaphorePermit, Semaphore};

/// Panes one client may chart at once (the largest layout has 16).
const MAX_PANES: usize = 16;
/// Watchlist symbols one client may stream.
const MAX_WATCHLIST: usize = 500;

/// A failed call: its status and the error string the command returns.
struct Fail(StatusCode, String);

/// The status of each kind of core error.
impl From<Error> for Fail {
    fn from(e: Error) -> Self {
        let status = match &e {
            Error::NotFound(_) => StatusCode::NOT_FOUND,
            Error::InvalidInput(_) => StatusCode::UNPROCESSABLE_ENTITY,
            Error::RateLimited(_) => StatusCode::TOO_MANY_REQUESTS,
            Error::Upstream(_) => StatusCode::BAD_GATEWAY,
            Error::Io(_) => StatusCode::INTERNAL_SERVER_ERROR,
        };
        Fail(status, e.to_string())
    }
}

impl IntoResponse for Fail {
    fn into_response(self) -> Response {
        (self.0, Json(self.1)).into_response()
    }
}

type Answer = Result<serde_json::Value, Fail>;

fn ok<T: Serialize>(v: T) -> Answer {
    serde_json::to_value(v).map_err(|e| Fail(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))
}

fn args<T: DeserializeOwned>(body: &Bytes) -> Result<T, Fail> {
    let body: &[u8] = if body.is_empty() { b"{}" } else { body };
    serde_json::from_slice(body).map_err(|e| Fail(StatusCode::BAD_REQUEST, format!("arguments: {e}")))
}

/// The calling client and its subscriptions; it must hold the events WebSocket.
fn connected_client(state: &Shared, headers: &HeaderMap) -> Result<(String, Arc<Mutex<Subs>>), Fail> {
    let client = client_of(headers)?;
    let subs = state
        .clients
        .connected(&client)
        .ok_or_else(|| Fail(StatusCode::CONFLICT, "open the events connection first".into()))?;
    Ok((client, subs))
}

fn client_of(headers: &HeaderMap) -> Result<String, Fail> {
    headers
        .get(CLIENT_HEADER)
        .and_then(|v| v.to_str().ok())
        .filter(|id| valid_id(id))
        .map(str::to_string)
        .ok_or_else(|| Fail(StatusCode::BAD_REQUEST, format!("missing or invalid {CLIENT_HEADER} header")))
}

/// The symbols streamed for all visitors together stay under the cap
/// (CANDLECRAFT_MAX_LIVE_SYMBOLS): `adding` for this client (replacing its
/// chart `pane`, or its whole watchlist when `pane` is None).
fn live_room(state: &Shared, client: &str, subs: &Arc<Mutex<Subs>>, adding: &[String], pane: Option<&str>) -> Result<(), Fail> {
    let max = state.limits.max_live_symbols;
    if max == 0 {
        return Ok(());
    }
    let mut all = state.clients.live_symbols(client);
    {
        let s = subs.locked();
        for (p, sym) in &s.charts {
            if pane != Some(p.as_str()) {
                all.insert(sym.clone());
            }
        }
        if pane.is_some() {
            all.extend(s.watchlist.iter().cloned());
        }
    }
    let before = all.len();
    all.extend(adding.iter().cloned());
    if all.len() > max && all.len() > before {
        return Err(Fail(StatusCode::SERVICE_UNAVAILABLE, "live data limit reached: no live updates for this symbol now".into()));
    }
    Ok(())
}

// ── Pine (web execution policy) ──
//
// The web build serves Pine through the same engine as the desktop app
// (`candlecraft_core::pine::PineEngine`), under a deliberately smaller budget:
// one public server shares one engine and a few blocking threads between every
// visitor, and PineWASM runs are synchronous and cannot be interrupted (the VM's
// instruction, string, collection and memory budgets are the only guard). The
// quotas below are the web policy; the desktop app keeps the engine's own
// budgets and no quotas here.
//
//   - source: at most 256 KiB per compile/run request, checked before the
//     engine sees it;
//   - bars: at most 200,000 per run/update/backtest;
//   - concurrency: at most 2 runs at once. A third answers "busy" immediately
//     (try_acquire, no queue): a visitor cannot pile work up behind a queue on
//     a shared server.
//
// A quota failure is returned before the engine is touched, with a 4xx/503 and
// a body that starts with a stable code (`pine_source_too_large`,
// `pine_too_many_bars`, `pine_busy`) followed by a sentence for the user.

/// Largest Pine source the web server accepts, in UTF-8 bytes.
pub const MAX_PINE_SOURCE_BYTES: usize = 256 * 1024;
/// Largest bar series a web Pine run/update/backtest accepts.
pub const MAX_PINE_BARS: usize = 200_000;
/// Pine runs a web server executes at once.
pub const MAX_PINE_RUNS: usize = 2;
/// Largest JSON body an invoke call may send: room for [`MAX_PINE_BARS`] bars
/// (about 20 MiB at ~100 bytes each, more with long decimals) plus input
/// overrides. Axum's default body limit is 2 MiB, which would otherwise reject
/// a run the bar quota allows.
pub const MAX_INVOKE_BODY_BYTES: usize = 64 * 1024 * 1024;

const PINE_SOURCE_REQUIRED: &str = "pine_source_required";
const PINE_SOURCE_TOO_LARGE: &str = "pine_source_too_large";
const PINE_TOO_MANY_BARS: &str = "pine_too_many_bars";
const PINE_BUSY: &str = "pine_busy";

/// The server's shared Pine engine and its web budget. One per server process,
/// so the compiled-program cache is shared by every visitor (as one window's
/// engine is shared by its tabs on desktop).
pub struct PineGate {
    engine: PineEngine,
    runs: Arc<Semaphore>,
}

impl Default for PineGate {
    fn default() -> Self {
        Self {
            engine: PineEngine::default(),
            runs: Arc::new(Semaphore::new(MAX_PINE_RUNS)),
        }
    }
}

impl PineGate {
    /// Source over the web cap is refused before the engine sees it. The web
    /// bindings always send source; a source-less run would otherwise reuse a
    /// compiled program cached for another visitor under the same script id.
    fn check_source(source: Option<&str>) -> Result<(), Fail> {
        let Some(source) = source else {
            return Err(Fail(
                StatusCode::BAD_REQUEST,
                format!("{PINE_SOURCE_REQUIRED}: the web server needs the script source"),
            ));
        };
        if source.len() > MAX_PINE_SOURCE_BYTES {
            return Err(Fail(
                StatusCode::PAYLOAD_TOO_LARGE,
                format!("{PINE_SOURCE_TOO_LARGE}: source is over the {MAX_PINE_SOURCE_BYTES} byte web limit"),
            ));
        }
        Ok(())
    }

    /// A bar series over the web cap is refused before the engine sees it.
    fn check_bars(bars: &[PineBar]) -> Result<(), Fail> {
        if bars.len() > MAX_PINE_BARS {
            return Err(Fail(
                StatusCode::UNPROCESSABLE_ENTITY,
                format!(
                    "{PINE_TOO_MANY_BARS}: at most {MAX_PINE_BARS} bars per web run (got {})",
                    bars.len()
                ),
            ));
        }
        Ok(())
    }

    /// A place among the concurrent runs, or the busy answer at once.
    fn begin_run(&self) -> Result<OwnedSemaphorePermit, Fail> {
        self.runs.clone().try_acquire_owned().map_err(|_| {
            Fail(
                StatusCode::SERVICE_UNAVAILABLE,
                format!("{PINE_BUSY}: {MAX_PINE_RUNS} Pine runs are already running on this server; try again in a moment"),
            )
        })
    }
}

/// A blocking Pine task that ended without an answer (the engine panicked).
fn pine_task(error: tokio::task::JoinError) -> Fail {
    Fail(StatusCode::INTERNAL_SERVER_ERROR, format!("pine engine stopped: {error}"))
}

pub async fn handle(
    State(state): State<Shared>,
    Path(command): Path<String>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    // Calls per visitor IP (limits.rs).
    if let Some(ip) = limits::client_ip(&headers, Some(peer)) {
        if !state.limits.allow(ip) {
            return Fail(StatusCode::TOO_MANY_REQUESTS, "too many requests, try again in a moment".into()).into_response();
        }
    }
    match dispatch(&state, &command, &headers, &body).await {
        Ok(v) => Json(v).into_response(),
        Err(f) => f.into_response(),
    }
}

/// One route per served command: `ROUTES` names them (checked against
/// `core::SERVED` in the tests) and `dispatch` calls the function of that name.
macro_rules! routes {
    ($($name:ident),* $(,)?) => {
        #[cfg(test)]
        const ROUTES: &[&str] = &[$(stringify!($name)),*];

        async fn dispatch(state: &Shared, command: &str, headers: &HeaderMap, body: &Bytes) -> Answer {
            match command {
                $(stringify!($name) => $name(state, headers, body).await,)*
                _ => Err(Fail(StatusCode::NOT_FOUND, format!("unknown command: {command}"))),
            }
        }
    };
}

routes!(
    get_daily_history,
    get_minute_history,
    get_second_history,
    get_second_history_tail,
    get_aggregates_before,
    get_daily_history_before,
    clear_cache,
    set_chart_subscription,
    set_watchlist_subscription,
    get_ticker_info,
    get_symbol_session,
    get_ticker_snapshot,
    search_tickers,
    search_economic,
    economic_sources,
    economic_countries,
    get_dividends,
    get_splits,
    get_latest_news,
    get_fundamentals,
    get_filings,
    read_filing,
    get_revenue_breakdown,
    get_data_provider,
    get_provider_capabilities,
    server_clock,
    screener_open,
    screener_close,
    screener_scan,
    screener_fields,
    screener_custom_fields,
    screener_values,
    screener_progress,
    pine_compile,
    pine_compile_json,
    pine_diagnostics,
    pine_run,
    pine_run_json,
    pine_update,
    pine_update_json,
    pine_backtest,
    pine_backtest_json,
    pine_cancel,
);

// ── History ──

async fn get_daily_history(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::Daily = args(body)?;
    ok(history::get_daily_history(&state.provider, a.symbol, a.days, a.adjusted).await?)
}

async fn get_minute_history(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::Minute = args(body)?;
    ok(history::get_minute_history(&state.provider, a.symbol, a.days, a.interval_min, a.adjusted).await?)
}

async fn get_second_history(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::Second = args(body)?;
    ok(history::get_second_history(&state.provider, a.symbol, a.mult, a.days, a.adjusted).await?)
}

async fn get_second_history_tail(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::SecondTail = args(body)?;
    ok(history::get_second_history_tail(&state.provider, a.symbol, a.mult, a.since_sec, a.adjusted).await?)
}

async fn get_aggregates_before(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::AggregatesBefore = args(body)?;
    ok(history::get_aggregates_before(&state.provider, a.symbol, a.timespan, a.mult, a.before_sec, a.span_days, a.adjusted).await?)
}

async fn get_daily_history_before(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::DailyBefore = args(body)?;
    ok(history::get_daily_history_before(&state.provider, a.symbol, a.before_sec, a.span_days, a.adjusted).await?)
}

/// The cache is shared by every visitor: a visitor's "Clear cache" leaves it.
async fn clear_cache(_: &Shared, _: &HeaderMap, _: &Bytes) -> Answer {
    ok(())
}

// ── Live subscriptions (owner = client, as the window label on desktop) ──

async fn set_chart_subscription(state: &Shared, headers: &HeaderMap, body: &Bytes) -> Answer {
    let (client, subs) = connected_client(state, headers)?;
    let a: args::ChartSubscription = args(body)?;
    let symbol = core::live_symbol(a.symbol);
    if let Some(s) = &symbol {
        live_room(state, &client, &subs, std::slice::from_ref(s), Some(&a.pane))?;
    }
    {
        let mut subs = subs.locked();
        match &symbol {
            Some(s) => {
                if !subs.charts.contains_key(&a.pane) && subs.charts.len() >= MAX_PANES {
                    return Err(Fail(StatusCode::TOO_MANY_REQUESTS, "too many charts".into()));
                }
                subs.charts.insert(a.pane.clone(), s.clone());
            }
            None => {
                subs.charts.remove(&a.pane);
            }
        }
    }
    let owner = core::chart_owner(&client, &a.pane);
    ok(core::subscribe(&state.live, SubscribeMsg::SetChart { owner, symbol }).await?)
}

async fn set_watchlist_subscription(state: &Shared, headers: &HeaderMap, body: &Bytes) -> Answer {
    let (client, subs) = connected_client(state, headers)?;
    let a: args::WatchlistSubscription = args(body)?;
    let symbols = core::live_symbols(a.symbols);
    if symbols.len() > MAX_WATCHLIST {
        return Err(Fail(StatusCode::TOO_MANY_REQUESTS, "too many watchlist symbols".into()));
    }
    live_room(state, &client, &subs, &symbols, None)?;
    subs.locked().watchlist = symbols.iter().cloned().collect();
    ok(core::subscribe(&state.live, SubscribeMsg::SetWatchlist { owner: client, symbols }).await?)
}

// ── Reference ──

async fn get_ticker_info(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::Symbol = args(body)?;
    ok(core::ticker_info(&state.provider, &a.symbol).await?)
}

async fn get_symbol_session(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::Symbol = args(body)?;
    ok(core::symbol_session(&state.provider, &a.symbol).await?)
}

async fn get_ticker_snapshot(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::Symbol = args(body)?;
    ok(core::ticker_snapshot(&state.provider, &a.symbol).await?)
}

async fn search_tickers(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::Search = args(body)?;
    ok(core::search_tickers(&state.provider, &a.query, a.type_filter.as_deref()).await?)
}

async fn search_economic(_: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::EconomicSearch = args(body)?;
    ok(core::search_economic(&a.query, a.source.as_deref(), a.category.as_deref(), a.country.as_deref()))
}

async fn economic_sources(_: &Shared, _: &HeaderMap, _: &Bytes) -> Answer {
    ok(core::economic_sources())
}

async fn economic_countries(_: &Shared, _: &HeaderMap, _: &Bytes) -> Answer {
    ok(core::economic_countries())
}

// ── Chart events ──

async fn get_dividends(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::Symbol = args(body)?;
    ok(core::dividends(&state.provider, &a.symbol).await?)
}

async fn get_splits(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::Symbol = args(body)?;
    ok(core::splits(&state.provider, &a.symbol).await?)
}

async fn get_latest_news(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::News = args(body)?;
    ok(core::latest_news(&state.provider, &a.symbol, a.limit).await)
}

async fn get_fundamentals(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::Symbol = args(body)?;
    ok(core::fundamentals(&state.provider, &a.symbol).await?)
}

async fn get_filings(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::Filings = args(body)?;
    ok(core::filings(&state.provider, &a.symbol, &a.query).await?)
}

async fn read_filing(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::ReadFiling = args(body)?;
    ok(core::read_filing(&state.provider, &a.symbol, &a.accn, a.section.as_deref(), a.offset).await?)
}

async fn get_revenue_breakdown(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::Symbol = args(body)?;
    ok(core::revenue_breakdown(&state.provider, &a.symbol).await?)
}

// ── Provider ──

async fn get_data_provider(state: &Shared, _: &HeaderMap, _: &Bytes) -> Answer {
    ok(core::data_provider(&state.provider))
}

async fn get_provider_capabilities(state: &Shared, _: &HeaderMap, _: &Bytes) -> Answer {
    ok(core::provider_capabilities(&state.provider))
}

async fn server_clock(_: &Shared, _: &HeaderMap, _: &Bytes) -> Answer {
    ok(core::server_clock())
}

// ── Screener (owners prefixed with the client, so tabs stay apart) ──

async fn screener_open(state: &Shared, headers: &HeaderMap, body: &Bytes) -> Answer {
    let (client, subs) = connected_client(state, headers)?;
    let a: args::Owner = args(body)?;
    let owner = format!("{client}/{}", a.owner);
    subs.locked().screener_owners.insert(owner.clone());
    ok(state.screener.open(state.host.clone(), owner))
}

async fn screener_close(state: &Shared, headers: &HeaderMap, body: &Bytes) -> Answer {
    let client = client_of(headers)?;
    let a: args::Owner = args(body)?;
    let owner = format!("{client}/{}", a.owner);
    if let Some(subs) = state.clients.connected(&client) {
        subs.locked().screener_owners.remove(&owner);
    }
    state.screener.close(&owner);
    ok(())
}

async fn screener_scan(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::Scan = args(body)?;
    ok(core::screener_scan(&state.screener, &a.req)?)
}

async fn screener_fields(state: &Shared, _: &HeaderMap, _: &Bytes) -> Answer {
    ok(core::screener_fields(&state.screener))
}

async fn screener_custom_fields(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::CustomFields = args(body)?;
    ok(state.screener.request_custom(a.ids))
}

async fn screener_values(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::Field = args(body)?;
    ok(core::screener_values(&state.screener, &a.field)?)
}

async fn screener_progress(state: &Shared, _: &HeaderMap, _: &Bytes) -> Answer {
    ok(core::screener_progress(&state.screener))
}

// ── Pine ──
//
// Each handler checks the web budget first, then runs the engine's synchronous
// work on a blocking thread (tokio's pool, as the desktop command uses Tauri's
// spawn_blocking), so a long compile or run never holds the HTTP runtime.

async fn pine_compile(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::PineCompile = args(body)?;
    PineGate::check_source(Some(a.source.as_str()))?;
    let engine = state.pine.engine.clone();
    let compiled = tokio::task::spawn_blocking(move || engine.compile(&a.script_id, &a.source))
        .await
        .map_err(pine_task)?;
    ok(compiled)
}

async fn pine_compile_json(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::PineCompile = args(body)?;
    PineGate::check_source(Some(a.source.as_str()))?;
    let engine = state.pine.engine.clone();
    let json = tokio::task::spawn_blocking(move || engine.compile_json(&a.script_id, &a.source))
        .await
        .map_err(pine_task)?;
    ok(json)
}

async fn pine_diagnostics(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::PineSource = args(body)?;
    PineGate::check_source(Some(a.source.as_str()))?;
    let engine = state.pine.engine.clone();
    let diagnostics = tokio::task::spawn_blocking(move || engine.diagnostics(&a.source))
        .await
        .map_err(pine_task)?;
    ok(diagnostics)
}

async fn pine_run(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::PineRun = args(body)?;
    PineGate::check_source(a.source.as_deref())?;
    PineGate::check_bars(&a.bars)?;
    let permit = state.pine.begin_run()?;
    let engine = state.pine.engine.clone();
    let outcome = tokio::task::spawn_blocking(move || {
        // Held by the blocking task, not the caller: a disconnected request
        // cannot free a slot while its run is still going.
        let _permit = permit;
        engine.run_with_context(a.script_id.as_deref(), a.source.as_deref(), &a.bars, a.inputs, a.context.as_ref())
    })
    .await
    .map_err(pine_task)?;
    ok(outcome)
}

async fn pine_run_json(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::PineRun = args(body)?;
    PineGate::check_source(a.source.as_deref())?;
    PineGate::check_bars(&a.bars)?;
    let permit = state.pine.begin_run()?;
    let engine = state.pine.engine.clone();
    let json = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        engine.run_json_with_context(a.script_id.as_deref(), a.source.as_deref(), &a.bars, a.inputs, a.context.as_ref())
    })
    .await
    .map_err(pine_task)?;
    ok(json)
}

async fn pine_update(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::PineRun = args(body)?;
    PineGate::check_source(a.source.as_deref())?;
    PineGate::check_bars(&a.bars)?;
    let permit = state.pine.begin_run()?;
    let engine = state.pine.engine.clone();
    let outcome = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        engine.update_with_context(a.script_id.as_deref(), a.source.as_deref(), &a.bars, a.inputs, a.context.as_ref())
    })
    .await
    .map_err(pine_task)?;
    ok(outcome)
}

async fn pine_update_json(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::PineRun = args(body)?;
    PineGate::check_source(a.source.as_deref())?;
    PineGate::check_bars(&a.bars)?;
    let permit = state.pine.begin_run()?;
    let engine = state.pine.engine.clone();
    let json = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        engine.update_json_with_context(a.script_id.as_deref(), a.source.as_deref(), &a.bars, a.inputs, a.context.as_ref())
    })
    .await
    .map_err(pine_task)?;
    ok(json)
}

async fn pine_backtest(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::PineRun = args(body)?;
    PineGate::check_source(a.source.as_deref())?;
    PineGate::check_bars(&a.bars)?;
    let permit = state.pine.begin_run()?;
    let engine = state.pine.engine.clone();
    let outcome = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        engine.backtest_with_context(
            a.script_id.as_deref(),
            a.source.as_deref(),
            &a.bars,
            a.inputs,
            a.strategy,
            a.context.as_ref(),
        )
    })
    .await
    .map_err(pine_task)?;
    ok(outcome)
}

async fn pine_backtest_json(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::PineRun = args(body)?;
    PineGate::check_source(a.source.as_deref())?;
    PineGate::check_bars(&a.bars)?;
    let permit = state.pine.begin_run()?;
    let engine = state.pine.engine.clone();
    let json = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        engine.backtest_json_with_context(
            a.script_id.as_deref(),
            a.source.as_deref(),
            &a.bars,
            a.inputs,
            a.strategy,
            a.context.as_ref(),
        )
    })
    .await
    .map_err(pine_task)?;
    ok(json)
}

/// PineWASM runs cannot be interrupted; budgets stop a runaway script, so this
/// answers false on the web as it does on desktop. It stays routed so the
/// frontend has the same command surface in both builds.
async fn pine_cancel(state: &Shared, _: &HeaderMap, body: &Bytes) -> Answer {
    let a: args::PineCancel = args(body)?;
    ok(state.pine.engine.cancel(a.run_id))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A state good enough for a routed call that answers before it touches
    /// market data, the live channel or the screener.
    fn test_state() -> Shared {
        let (tx, _rx) = tokio::sync::mpsc::channel(1);
        Arc::new(crate::AppState {
            provider: candlecraft_core::data::provider::build(),
            live: candlecraft_core::data::types::WsHandle { tx },
            screener: candlecraft_core::screener::Screener::default(),
            host: Arc::new(crate::clients::ServerHost::new()),
            clients: crate::clients::Clients::default(),
            origins: None,
            polls: crate::poll::Sessions::default(),
            limits: crate::limits::Limits::new(0, 0, 0, 0),
            pine: PineGate::default(),
        })
    }

    /// The server routes exactly the commands the core shares with the desktop
    /// app (whose tests check each is a registered desktop command).
    #[test]
    fn routes_are_the_served_commands() {
        let mut routes = ROUTES.to_vec();
        let mut served = core::SERVED.to_vec();
        routes.sort_unstable();
        served.sort_unstable();
        assert_eq!(routes, served);
    }

    #[test]
    fn error_kinds_pick_the_status() {
        assert_eq!(Fail::from(Error::not_found("x")).0, StatusCode::NOT_FOUND);
        assert_eq!(Fail::from(Error::invalid("x")).0, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(Fail::from(Error::RateLimited("x".into())).0, StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(Fail::from(Error::upstream("x")).0, StatusCode::BAD_GATEWAY);
        assert_eq!(Fail::from(Error::io("x")).1, "x");
    }

    /// The Open routes name the Pine commands: `ROUTES` and `dispatch` are made
    /// by the same macro, so the parity test above pins them to `SERVED`.
    #[test]
    fn pine_commands_are_routed() {
        for name in [
            "pine_compile",
            "pine_compile_json",
            "pine_diagnostics",
            "pine_run",
            "pine_run_json",
            "pine_update",
            "pine_update_json",
            "pine_backtest",
            "pine_backtest_json",
            "pine_cancel",
        ] {
            assert!(ROUTES.contains(&name), "{name} is not routed");
            assert!(core::SERVED.contains(&name), "{name} is not in SERVED");
        }
    }

    /// Over the web cap the command answers before the engine runs; the panic
    /// the engine could hit on a huge source never happens.
    #[test]
    fn pine_source_over_the_web_limit_is_refused() {
        let at_limit = "x".repeat(MAX_PINE_SOURCE_BYTES);
        assert!(PineGate::check_source(Some(at_limit.as_str())).is_ok());

        let over = "x".repeat(MAX_PINE_SOURCE_BYTES + 1);
        let failure = PineGate::check_source(Some(over.as_str())).expect_err("over the cap");
        assert_eq!(failure.0, StatusCode::PAYLOAD_TOO_LARGE);
        assert!(failure.1.starts_with(PINE_SOURCE_TOO_LARGE), "{}", failure.1);
    }

    #[test]
    fn pine_bars_over_the_web_limit_are_refused() {
        let bar = PineBar { time: 0.0, open: 0.0, high: 0.0, low: 0.0, close: 0.0, volume: None };
        assert!(PineGate::check_bars(&vec![bar.clone(); MAX_PINE_BARS]).is_ok());

        let failure = PineGate::check_bars(&vec![bar; MAX_PINE_BARS + 1]).expect_err("over the cap");
        assert_eq!(failure.0, StatusCode::UNPROCESSABLE_ENTITY);
        assert!(failure.1.starts_with(PINE_TOO_MANY_BARS), "{}", failure.1);
    }

    /// The routed handler itself answers the quota, before spawning any work.
    #[tokio::test]
    async fn an_over_limit_pine_compile_is_refused_by_the_route() {
        let state = test_state();
        let body = Bytes::from(
            serde_json::json!({
                "scriptId": "too-big",
                "source": "x".repeat(MAX_PINE_SOURCE_BYTES + 1),
            })
            .to_string(),
        );
        let failure = dispatch(&state, "pine_compile", &HeaderMap::new(), &body)
            .await
            .expect_err("the quota is checked before the engine");
        assert_eq!(failure.0, StatusCode::PAYLOAD_TOO_LARGE);
        assert!(failure.1.starts_with(PINE_SOURCE_TOO_LARGE), "{}", failure.1);
    }

    #[test]
    fn the_run_after_the_concurrency_cap_is_busy_not_a_panic() {
        let gate = PineGate::default();
        let first = gate.begin_run().ok().expect("first run");
        let second = gate.begin_run().ok().expect("second run");
        let failure = match gate.begin_run() {
            Ok(_) => panic!("a third run must be busy, not queued"),
            Err(failure) => failure,
        };
        assert_eq!(failure.0, StatusCode::SERVICE_UNAVAILABLE);
        assert!(failure.1.starts_with(PINE_BUSY), "{}", failure.1);
        drop(first);
        drop(second);
        assert!(gate.begin_run().is_ok(), "a finished run frees its place");
    }
}
