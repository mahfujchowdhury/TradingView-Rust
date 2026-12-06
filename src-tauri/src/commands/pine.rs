/*
 * Pine Script v6 commands. The engine, cache and data shapes live in
 * `candlecraft_core::pine`; these wrappers only move that work onto a blocking
 * thread, so a long compile or run never holds the async runtime or the window.
 */
use candlecraft_core::pine::{
    PineBar, PineCompiled, PineContext, PineDiagnostic, PineEngine, PineInputOverride,
    PineRunOutcome, PineStrategyOverrides,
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
    context: Option<PineContext>,
) -> Result<PineRunOutcome, String> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        engine.run_with_context(
            script_id.as_deref(),
            source.as_deref(),
            &bars,
            inputs,
            context.as_ref(),
        )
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
    context: Option<PineContext>,
) -> Result<String, String> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        engine.run_json_with_context(
            script_id.as_deref(),
            source.as_deref(),
            &bars,
            inputs,
            context.as_ref(),
        )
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
    context: Option<PineContext>,
) -> Result<String, String> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        engine.update_json_with_context(
            script_id.as_deref(),
            source.as_deref(),
            &bars,
            inputs,
            context.as_ref(),
        )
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
    strategy: Option<PineStrategyOverrides>,
    context: Option<PineContext>,
) -> Result<String, String> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        engine.backtest_json_with_context(
            script_id.as_deref(),
            source.as_deref(),
            &bars,
            inputs,
            strategy,
            context.as_ref(),
        )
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
    context: Option<PineContext>,
) -> Result<PineRunOutcome, String> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        engine.update_with_context(
            script_id.as_deref(),
            source.as_deref(),
            &bars,
            inputs,
            context.as_ref(),
        )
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
    strategy: Option<PineStrategyOverrides>,
    context: Option<PineContext>,
) -> Result<PineRunOutcome, String> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        engine.backtest_with_context(
            script_id.as_deref(),
            source.as_deref(),
            &bars,
            inputs,
            strategy,
            context.as_ref(),
        )
    })
    .await
    .map_err(|error| error.to_string())
}

/// Upload a bar series once; later runs name it instead of resending the bars.
/// Re-sending an id refreshes it, and the engine keeps only its newest few.
#[tauri::command]
#[specta::specta]
pub async fn pine_dataset_put(
    engine: State<'_, PineEngine>,
    dataset_id: String,
    bars: Vec<PineBar>,
    context: Option<PineContext>,
) -> Result<bool, String> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        engine.put_dataset_with_context(&dataset_id, &bars, context.as_ref());
        true
    })
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn pine_run_dataset_json(
    engine: State<'_, PineEngine>,
    script_id: Option<String>,
    source: Option<String>,
    dataset_id: String,
    inputs: Vec<PineInputOverride>,
) -> Result<String, String> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        engine.run_dataset_json(script_id.as_deref(), source.as_deref(), &dataset_id, inputs)
    })
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn pine_update_dataset_json(
    engine: State<'_, PineEngine>,
    script_id: Option<String>,
    source: Option<String>,
    dataset_id: String,
    inputs: Vec<PineInputOverride>,
) -> Result<String, String> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        engine.update_dataset_json(script_id.as_deref(), source.as_deref(), &dataset_id, inputs)
    })
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn pine_backtest_dataset_json(
    engine: State<'_, PineEngine>,
    script_id: Option<String>,
    source: Option<String>,
    dataset_id: String,
    inputs: Vec<PineInputOverride>,
    strategy: Option<PineStrategyOverrides>,
) -> Result<String, String> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        engine.backtest_dataset_json(
            script_id.as_deref(),
            source.as_deref(),
            &dataset_id,
            inputs,
            strategy,
        )
    })
    .await
    .map_err(|error| error.to_string())
}

/// Open a persistent PineWASM session over an already-uploaded dataset. The
/// reply is the same `{ result, fullRunReason }` envelope as a run; a full-run
/// fallback carries the reason instead of pretending to be incremental.
#[tauri::command]
#[specta::specta]
pub async fn pine_session_open(
    engine: State<'_, PineEngine>,
    dataset_id: String,
    script_id: String,
    source: String,
    session_id: String,
    inputs: Vec<PineInputOverride>,
) -> Result<String, String> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        engine.session_open(&dataset_id, &script_id, &source, &session_id, inputs)
    })
    .await
    .map_err(|error| error.to_string())
}

/// Advance a session by the bars appended since the last call. The bars are the
/// tail only; the VM keeps the earlier history.
#[tauri::command]
#[specta::specta]
pub async fn pine_session_advance(
    engine: State<'_, PineEngine>,
    session_id: String,
    bars: Vec<PineBar>,
) -> Result<String, String> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || engine.session_advance(&session_id, &bars))
        .await
        .map_err(|error| error.to_string())
}

/// Drop a session and its VM state. Closing an unknown id is a no-op.
#[tauri::command]
#[specta::specta]
pub async fn pine_session_close(
    engine: State<'_, PineEngine>,
    session_id: String,
) -> Result<bool, String> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || engine.session_close(&session_id))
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
