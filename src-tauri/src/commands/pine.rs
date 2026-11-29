/*
 * Pine Script v6 commands. The engine, cache and data shapes live in
 * `candlecraft_core::pine`; these wrappers only move that work onto a blocking
 * thread, so a long compile or run never holds the async runtime or the window.
 */
use candlecraft_core::pine::{
    PineBar, PineCompiled, PineDiagnostic, PineEngine, PineInputOverride, PineRunOutcome,
};
use tauri::State;

#[tauri::command]
#[specta::specta]
pub async fn pine_compile(
    engine: State<'_, PineEngine>,
    script_id: String,
    source: String,
) -> Result<PineCompiled, String> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || engine.compile(&script_id, &source))
        .await
        .map_err(|error| error.to_string())
}

/// Compile and return the full declaration surface as JSON (the window maps
/// it to the indicator registry shape).
#[tauri::command]
#[specta::specta]
pub async fn pine_compile_json(
    engine: State<'_, PineEngine>,
    script_id: String,
    source: String,
) -> Result<String, String> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || engine.compile_json(&script_id, &source))
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn pine_diagnostics(
    engine: State<'_, PineEngine>,
    source: String,
) -> Result<Vec<PineDiagnostic>, String> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || engine.diagnostics(&source))
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn pine_run(
    engine: State<'_, PineEngine>,
    script_id: Option<String>,
    source: Option<String>,
    bars: Vec<PineBar>,
    inputs: Vec<PineInputOverride>,
) -> Result<PineRunOutcome, String> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        engine.run(script_id.as_deref(), source.as_deref(), &bars, inputs)
    })
    .await
    .map_err(|error| error.to_string())
}

/// Raw JSON variants for the mapping layer (plots, visuals, fills, drawings,
/// alerts, strategy); the typed commands above stay for the seam tests.
#[tauri::command]
#[specta::specta]
pub async fn pine_run_json(
    engine: State<'_, PineEngine>,
    script_id: Option<String>,
    source: Option<String>,
    bars: Vec<PineBar>,
    inputs: Vec<PineInputOverride>,
) -> Result<String, String> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        engine.run_json(script_id.as_deref(), source.as_deref(), &bars, inputs)
    })
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn pine_update_json(
    engine: State<'_, PineEngine>,
    script_id: Option<String>,
    source: Option<String>,
    bars: Vec<PineBar>,
    inputs: Vec<PineInputOverride>,
) -> Result<String, String> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        engine.update_json(script_id.as_deref(), source.as_deref(), &bars, inputs)
    })
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn pine_backtest_json(
    engine: State<'_, PineEngine>,
    script_id: Option<String>,
    source: Option<String>,
    bars: Vec<PineBar>,
    inputs: Vec<PineInputOverride>,
) -> Result<String, String> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        engine.backtest_json(script_id.as_deref(), source.as_deref(), &bars, inputs)
    })
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn pine_update(
    engine: State<'_, PineEngine>,
    script_id: Option<String>,
    source: Option<String>,
    bars: Vec<PineBar>,
    inputs: Vec<PineInputOverride>,
) -> Result<PineRunOutcome, String> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        engine.update(script_id.as_deref(), source.as_deref(), &bars, inputs)
    })
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn pine_backtest(
    engine: State<'_, PineEngine>,
    script_id: Option<String>,
    source: Option<String>,
    bars: Vec<PineBar>,
    inputs: Vec<PineInputOverride>,
) -> Result<PineRunOutcome, String> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        engine.backtest(script_id.as_deref(), source.as_deref(), &bars, inputs)
    })
    .await
    .map_err(|error| error.to_string())
}

/// PineWASM runs cannot be interrupted; budgets stop a runaway script. This
/// command exists so the frontend has one place to call when a future
/// process-level guard can actually cancel a run.
#[tauri::command]
#[specta::specta]
pub async fn pine_cancel(engine: State<'_, PineEngine>, run_id: String) -> Result<bool, String> {
    Ok(engine.inner().cancel(run_id))
}
