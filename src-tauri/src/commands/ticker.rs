/*
 * Ticker reference + snapshot commands â€” back the WatchlistDetail panel and
 * the symbol search. The bodies are shared with the web server
 * (`candlecraft_core::commands`); the returned shapes are vendor-neutral.
 */
use crate::data::provider::Provider;
use crate::data::session::SymbolSession;
use crate::data::types::{Snapshot, SymbolSearchResult, TickerInfo};
use crate::mt5::Mt5Manager;
use crate::plugins::data as plugin;
use candlecraft_core::commands as core;
use tauri::{AppHandle, State};

#[tauri::command]
#[specta::specta]
pub async fn get_ticker_info(app: AppHandle, provider: State<'_, Provider>, mt5: State<'_, Mt5Manager>, symbol: String) -> Result<TickerInfo, String> {
    if let Some(route) = mt5.route(&symbol) {
        return crate::mt5::ticker_info(&app, &mt5, &route).await.ok_or_else(|| format!("No MT5 symbol info for {symbol}"));
    }
    // A data plugin's symbol (plugins/data.rs), here and in the commands below.
    if let Some(r) = plugin::route(&app, &symbol) {
        return plugin::ticker_info(&app, &r).await;
    }
    plugin::refuse_idle(&app, &symbol)?;
    Ok(core::ticker_info(&provider, &symbol).await?)
}

/// Trading sessions of a symbol (time zone, regular / extended hours,
/// holidays) â€” read before its first bars, so every session-dependent view
/// follows the symbol's own market.
#[tauri::command]
#[specta::specta]
pub async fn get_symbol_session(app: AppHandle, provider: State<'_, Provider>, mt5: State<'_, Mt5Manager>, symbol: String) -> Result<SymbolSession, String> {
    if let Some(route) = mt5.route(&symbol) {
        return crate::mt5::session(&app, &mt5, &route).await.ok_or_else(|| format!("No MT5 symbol session for {symbol}"));
    }
    if let Some(r) = plugin::route(&app, &symbol) {
        return plugin::session(&app, &r).await;
    }
    plugin::refuse_idle(&app, &symbol)?;
    Ok(core::symbol_session(&provider, &symbol).await?)
}

#[tauri::command]
#[specta::specta]
pub async fn get_ticker_snapshot(app: AppHandle, provider: State<'_, Provider>, mt5: State<'_, Mt5Manager>, symbol: String) -> Result<Snapshot, String> {
    if let Some(route) = mt5.route(&symbol) {
        return crate::mt5::snapshot(&app, &mt5, &route).await;
    }
    if let Some(r) = plugin::route(&app, &symbol) {
        return plugin::snapshot(&app, &r).await;
    }
    plugin::refuse_idle(&app, &symbol)?;
    Ok(core::ticker_snapshot(&provider, &symbol).await?)
}

/// Symbol-search typeahead over the provider's reference universe. `type_filter`
/// is an optional security type (e.g. "etf") from the dialog's Type chip.
#[tauri::command]
#[specta::specta]
pub async fn search_tickers(
    app: AppHandle,
    provider: State<'_, Provider>,
    mt5: State<'_, Mt5Manager>,
    query: String,
    type_filter: Option<String>,
) -> Result<Vec<SymbolSearchResult>, String> {
    // The data plugins' symbols too, unless a security type is chosen (theirs have none).
    if type_filter.is_some() {
        return Ok(core::search_tickers(&provider, &query, type_filter.as_deref()).await?);
    }
    let (own, plugins) = tokio::join!(core::search_tickers(&provider, &query, None), plugin::search(&app, &query));
    let mut rows = match own {
        Ok(rows) => rows,
        Err(_) => Vec::new(),
    };
    rows.extend(plugins);
    rows.extend(crate::mt5::search_symbols(&app, &mt5, &query).await);
    Ok(rows)
}

/// Economy tab of the symbol search: the series matching `query` (the most
/// popular for an empty query) within a source agency, a category and / or an economy.
#[tauri::command]
#[specta::specta]
pub async fn search_economic(
    query: String,
    source: Option<String>,
    category: Option<String>,
    country: Option<String>,
) -> Result<Vec<SymbolSearchResult>, String> {
    Ok(core::search_economic(&query, source.as_deref(), category.as_deref(), country.as_deref()))
}

/// The economies of the economic series catalog (the country panel).
#[tauri::command]
#[specta::specta]
pub async fn economic_countries() -> Result<Vec<candlecraft_core::data::market_rest::economics::EconomicCountry>, String> {
    Ok(core::economic_countries())
}

/// The source agencies of the economic series catalog, most series first.
#[tauri::command]
#[specta::specta]
pub async fn economic_sources() -> Result<Vec<String>, String> {
    Ok(core::economic_sources())
}


