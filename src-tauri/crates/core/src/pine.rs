/*
 * Pine Script v6 engine commands, shared by the desktop app and (once the web
 * execution policy is decided) the web server. PineWASM lives in the
 * `candlecraft-pine` crate; this module owns the app-facing DTOs, the compiled
 * program cache and the run/backtest entry points. It never renders: the
 * frontend maps these lanes to `IndicatorResult`.
 *
 * Runs are synchronous inside PineWASM and cannot be interrupted. The VM's
 * instruction, string, collection and memory budgets are the guard; callers run
 * this on a blocking thread so the window/async runtime stays responsive.
 */
use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex};

use candlecraft_pine::{
    compile_script, run_program, Diagnostic, IncrementalSession, InputValue, MarketData, Program,
    RunOptions, RunResult, Severity, Tick, Value,
};
use serde::{Deserialize, Serialize};

/// One OHLCV bar as the window sends it: `time` is the bar open in UNIX
/// seconds (the app's unit); Pine reads milliseconds. It is an `f64` on the
/// wire because Specta refuses `i64` (a JavaScript number is exact for every
/// UNIX-second timestamp), and becomes `i64` only inside the engine.
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PineBar {
    pub time: f64,
    pub open: f64,
    pub high: f64,
    pub low: f64,
    pub close: f64,
    #[serde(default)]
    pub volume: Option<f64>,
}

impl From<&PineBar> for candlecraft_pine::PineBar {
    fn from(b: &PineBar) -> Self {
        candlecraft_pine::PineBar {
            time: b.time.round() as i64,
            open: b.open,
            high: b.high,
            low: b.low,
            close: b.close,
            volume: b.volume,
        }
    }
}

/// An `input.*` override from the Settings dialog. `kind` is the input's
/// declared kind (`int`, `float`, `bool`, `string`); `value` is its text.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PineInputOverride {
    pub id: u32,
    pub kind: String,
    pub value: String,
}

/// Optional Strategy Tester property overrides. Every field is `None` when the
/// app did not change it, so PineWASM keeps the script's declared value; the
/// names mirror PineWASM's `StrategyRunOverrides` (camelCase on the wire).
/// Only fields the app actually exposes are listed, and an unsupported field is
/// omitted rather than guessed.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PineStrategyOverrides {
    pub initial_capital: Option<f64>,
    pub default_qty_type: Option<String>,
    pub default_qty_value: Option<f64>,
    pub commission_type: Option<String>,
    pub commission_value: Option<f64>,
    pub slippage: Option<u32>,
    pub pyramiding: Option<u32>,
    pub backtest_fill_limits_assumption: Option<u32>,
    pub process_orders_on_close: Option<bool>,
    pub close_entries_rule: Option<String>,
    pub calc_on_every_tick: Option<bool>,
    pub calc_on_order_fills: Option<bool>,
    pub calc_on_every_history_tick: Option<bool>,
    pub currency: Option<String>,
    pub margin_long: Option<f64>,
    pub margin_short: Option<f64>,
    pub use_bar_magnifier: Option<bool>,
    pub fill_orders_on_standard_ohlc: Option<bool>,
}

/// The chart a Pine run is made for: the metadata the VM needs to answer
/// `timeframe.*`, `syminfo.*`, `time(tf, session)` and price-grid builtins.
/// Every field is optional so a caller that has no chart (the agent's syntax
/// check, tests) keeps the engine's defaults.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", default)]
pub struct PineContext {
    pub timeframe: Option<String>,
    pub timezone: Option<String>,
    pub ticker: Option<String>,
    pub tickerid: Option<String>,
    pub main_tickerid: Option<String>,
    pub prefix: Option<String>,
    pub currency: Option<String>,
    pub basecurrency: Option<String>,
    pub symbol_type: Option<String>,
    pub description: Option<String>,
    /// `syminfo.session`: `"regular"` or `"extended"`.
    pub session: Option<String>,
    /// The session hours (`"0930-1600"`, `"24x7"`) the bars follow.
    pub session_hours: Option<String>,
    pub mintick: Option<f64>,
    pub minmove: Option<f64>,
    pub pricescale: Option<f64>,
    pub pointvalue: Option<f64>,
    pub mincontract: Option<f64>,
    pub root: Option<String>,
    pub country: Option<String>,
    pub current_contract: Option<String>,
    pub volumetype: Option<String>,
    /// Contract expiration, epoch milliseconds.
    pub expiration_date: Option<f64>,
    /// Host series for external `request.security` selectors the frontend
    /// serves itself (lower-timeframe reads the VM cannot resample): selector
    /// -> per-chart-bar value, `null` for `na`.
    pub request_data: Option<HashMap<String, Vec<Option<f64>>>>,
}

/// A compile/runtime diagnostic positioned in the user's source. `line` and
/// `column` are 1-based; `None` means the diagnostic has no source range.
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PineDiagnostic {
    pub severity: String,
    pub code: Option<String>,
    pub message: String,
    pub line: Option<u32>,
    pub column: Option<u32>,
    pub end_line: Option<u32>,
    pub end_column: Option<u32>,
    #[serde(default)]
    pub notes: Vec<String>,
}

/// One `input.*` declaration, enough for the first Settings mapping.
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PineInputMeta {
    pub id: u32,
    pub kind: String,
    pub widget: String,
    pub title: Option<String>,
    pub group: Option<String>,
    pub tooltip: Option<String>,
}

/// One plot/visual/fill declaration. `slot` is its index in the program.
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PinePlotMeta {
    pub slot: u32,
    pub title: Option<String>,
}

/// The declarative surface of a compiled script. The full mapping to
/// `OakCompiledMeta`/`IndicatorResult` is the next phase; this carries the
/// parts the cache and the first Settings screen need.
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PineCompiledMeta {
    pub title: Option<String>,
    pub overlay: bool,
    pub strategy: bool,
    pub inputs: Vec<PineInputMeta>,
    pub plots: Vec<PinePlotMeta>,
    pub visuals: Vec<PinePlotMeta>,
    pub fills: Vec<PinePlotMeta>,
}

/// The result of a compile request: a cached program's metadata, or the
/// diagnostics that stopped it.
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PineCompiled {
    pub success: bool,
    pub meta: Option<PineCompiledMeta>,
    pub diagnostics: Vec<PineDiagnostic>,
}

/// One numeric plot lane, aligned with the bars of the run. `None` is Pine's
/// `na` and non-numeric values; exact integer lanes arrive in the next phase.
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PinePlotRun {
    pub slot: u32,
    pub title: Option<String>,
    pub values: Vec<Option<f64>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PineRuntimeError {
    pub kind: String,
    pub message: String,
    pub bar: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PineLog {
    pub bar: u32,
    pub level: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PineAlert {
    pub bar: u32,
    pub message: String,
    pub freq: String,
}

/// The first strategy summary. `BacktestReport` mapping (trades, orders,
/// performance, margin) is Phase 4.
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PineStrategySummary {
    pub initial_capital: f64,
    pub trades: u32,
    pub net_profit: f64,
    pub equity: Vec<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PineRunOutcome {
    pub diagnostics: Vec<PineDiagnostic>,
    pub runtime_errors: Vec<PineRuntimeError>,
    pub bars_executed: u32,
    pub plots: Vec<PinePlotRun>,
    pub logs: Vec<PineLog>,
    pub alerts: Vec<PineAlert>,
    pub strategy: Option<PineStrategySummary>,
    pub run_ms: Option<f64>,
    /// Why a live update calculated every bar instead of the newest ones.
    pub full_run_reason: Option<String>,
}

/// Why a non-session update ran the whole series. Callers surface it so an
/// incremental-looking result never hides a full run.
const UPDATE_FULL_RUN_REASON: &str =
    "full run (the update did not use an incremental Pine session)";

/// How many uploaded bar series stay resident. A chart usually reuses one or
/// two; the cap bounds memory while several tabs switch between symbols.
const DATASET_CACHE_CAPACITY: usize = 8;

/// How many live incremental sessions stay resident. A chart needs one per
/// script/series pair; the cap keeps a forgotten tab from holding VM state.
const SESSION_CACHE_CAPACITY: usize = 8;

// ── Untrusted-script limits ──
//
// PineWASM is synchronous: once a run starts it cannot be interrupted from
// another thread, so there is no wall-clock cancellation guard to add here.
// The VM's deterministic instruction, string, collection, VM-byte and stack
// budgets are the guard, and this module rejects oversized source and bar
// series before the engine sees them. The desktop limits below are generous
// enough for normal scripts; the web build layers stricter quotas on top
// (crates/server/src/invoke.rs: 256 KiB source, 200,000 bars, 2 concurrent
// runs).

/// Largest Pine source the desktop engine accepts, in UTF-8 bytes (1 MiB).
pub const MAX_PINE_SOURCE_BYTES: usize = 1024 * 1024;

/// Largest bar series a desktop Pine run/update/backtest accepts.
pub const MAX_PINE_BARS: usize = 1_000_000;

/// Per-bar instruction ceiling for a desktop run. This is PineWASM's own
/// conservative default, set explicitly so the host owns the value.
pub const MAX_PINE_INSTRUCTIONS_PER_BAR: u64 = 64_000_000;

/// Cumulative instruction ceiling across one desktop run.
pub const MAX_PINE_INSTRUCTIONS_PER_RUN: u64 = 1_000_000_000;

/// Cumulative runtime-string budget for one desktop run (32 MiB).
pub const MAX_PINE_STRING_BYTES: usize = 32 * 1024 * 1024;

/// Deterministic VM-owned state budget for one desktop run (256 MiB).
pub const MAX_PINE_VM_BYTES: usize = 256 * 1024 * 1024;

/// Operand-stack depth ceiling for one desktop run.
pub const MAX_PINE_STACK_DEPTH: usize = 4_096;

/// Live collection-element ceiling for one desktop run.
pub const MAX_PINE_COLLECTION_ELEMENTS: usize = 100_000;

/// Diagnostic codes a client can match without parsing the sentence.
const PINE_SOURCE_TOO_LARGE: &str = "pine_source_too_large";
const PINE_TOO_MANY_BARS: &str = "pine_too_many_bars";

#[derive(Default)]
struct EngineState {
    generation: u64,
    compiled: HashMap<String, CachedProgram>,
    datasets: HashMap<String, Arc<MarketData>>,
    /// Insertion order of `datasets`, oldest first, so eviction is cheap.
    dataset_order: VecDeque<String>,
    sessions: HashMap<String, SessionEntry>,
    /// Insertion order of `sessions`, oldest first, so eviction is cheap.
    session_order: VecDeque<String>,
}

impl EngineState {
    fn insert_dataset(&mut self, dataset_id: String, market: Arc<MarketData>) {
        if self.datasets.contains_key(&dataset_id) {
            self.dataset_order.retain(|id| id != &dataset_id);
        } else if self.datasets.len() >= DATASET_CACHE_CAPACITY {
            if let Some(oldest) = self.dataset_order.pop_front() {
                self.datasets.remove(&oldest);
            }
        }
        self.datasets.insert(dataset_id.clone(), market);
        self.dataset_order.push_back(dataset_id);
    }

    fn insert_session(&mut self, session_id: String, entry: SessionEntry) {
        if self.sessions.contains_key(&session_id) {
            self.session_order.retain(|id| id != &session_id);
        } else if self.sessions.len() >= SESSION_CACHE_CAPACITY {
            if let Some(oldest) = self.session_order.pop_front() {
                self.sessions.remove(&oldest);
            }
        }
        self.sessions.insert(session_id.clone(), entry);
        self.session_order.push_back(session_id);
    }

    fn remove_session(&mut self, session_id: &str) -> Option<SessionEntry> {
        let entry = self.sessions.remove(session_id);
        if entry.is_some() {
            self.session_order.retain(|id| id != session_id);
        }
        entry
    }
}

struct CachedProgram {
    source: String,
    program: Program,
    #[allow(dead_code)]
    generation: u64,
}

/// One live PineWASM session. The VM owns the history it was opened with plus
/// every stateful surface; the entry keeps the identity needed to reject a
/// stale or out-of-order advance and to report which bars it already ran.
struct SessionEntry {
    session: IncrementalSession,
    dataset_id: String,
    dataset: Arc<MarketData>,
    script_id: String,
    source: String,
    inputs: Vec<PineInputOverride>,
    bars_advanced: usize,
    last_time_ms: i64,
}

/// App-wide Pine engine: the compiled programs, the recent bar datasets and
/// the live incremental sessions, shared by the editor, every chart and the
/// screener. Cloneable; every cache sits behind one mutex.
#[derive(Clone, Default)]
pub struct PineEngine {
    state: Arc<Mutex<EngineState>>,
}

impl PineEngine {
    fn lock(&self) -> std::sync::MutexGuard<'_, EngineState> {
        self.state.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Cache generation. A future restart drops compiled programs and bumps it.
    pub fn generation(&self) -> u64 {
        self.lock().generation
    }

    /// Compile `source` and cache the program under `script_id`.
    pub fn compile(&self, script_id: &str, source: &str) -> PineCompiled {
        if let Err(diagnostics) = check_source(source) {
            return PineCompiled {
                success: false,
                meta: None,
                diagnostics,
            };
        }
        let result = compile_script(source);
        let diagnostics = diagnostics_of(&result.diagnostics, source);
        let meta = result.program.as_ref().map(meta_of);
        if let Some(program) = result.program {
            self.cache(script_id, source, program);
        }
        PineCompiled {
            success: result.success,
            meta,
            diagnostics,
        }
    }

    /// Compile for the window's adapter, which needs the full declaration
    /// surface (inputs, plots, visuals, fills) as plain JSON. The program is
    /// cached here; the response never carries the opaque program.
    pub fn compile_json(&self, script_id: &str, source: &str) -> String {
        if let Err(diagnostics) = check_source(source) {
            return serde_json::json!({
                "success": false,
                "diagnostics": diagnostics,
                "meta": null,
            })
            .to_string();
        }
        let result = compile_script(source);
        let meta = result.program.as_ref().map(|program| {
            serde_json::json!({
                "metadata": &program.metadata,
                "inputs": &program.inputs,
                "plots": &program.plots,
                "visuals": &program.visuals,
                "fills": &program.fills,
            })
        });
        let diagnostics = result.diagnostics;
        if let Some(program) = result.program {
            self.cache(script_id, source, program);
        }
        serde_json::json!({
            "success": result.success,
            "diagnostics": diagnostics,
            "meta": meta,
        })
        .to_string()
    }

    fn cache(&self, script_id: &str, source: &str, program: Program) {
        let mut state = self.lock();
        let generation = state.generation;
        state.compiled.insert(
            script_id.to_string(),
            CachedProgram {
                source: source.to_string(),
                program,
                generation,
            },
        );
    }

    /// Compile without running, for the editor and the agent's syntax check.
    pub fn diagnostics(&self, source: &str) -> Vec<PineDiagnostic> {
        if let Err(diagnostics) = check_source(source) {
            return diagnostics;
        }
        diagnostics_of(&compile_script(source).diagnostics, source)
    }

    /// Run a cached script (or compile `source` first) over `bars`.
    pub fn run(
        &self,
        script_id: Option<&str>,
        source: Option<&str>,
        bars: &[PineBar],
        inputs: Vec<PineInputOverride>,
    ) -> PineRunOutcome {
        self.run_with_context(script_id, source, bars, inputs, None)
    }

    /// `run` for a chart: the context tells the VM its timeframe and symbol.
    pub fn run_with_context(
        &self,
        script_id: Option<&str>,
        source: Option<&str>,
        bars: &[PineBar],
        inputs: Vec<PineInputOverride>,
        context: Option<&PineContext>,
    ) -> PineRunOutcome {
        self.run_with_reason(script_id, source, bars, inputs, None, None, context)
    }

    /// A live update. The window's session path sends only the new tail through
    /// `session_advance`; this stays the full-run fallback.
    pub fn update(
        &self,
        script_id: Option<&str>,
        source: Option<&str>,
        bars: &[PineBar],
        inputs: Vec<PineInputOverride>,
    ) -> PineRunOutcome {
        self.update_with_context(script_id, source, bars, inputs, None)
    }

    pub fn update_with_context(
        &self,
        script_id: Option<&str>,
        source: Option<&str>,
        bars: &[PineBar],
        inputs: Vec<PineInputOverride>,
        context: Option<&PineContext>,
    ) -> PineRunOutcome {
        self.run_with_reason(
            script_id,
            source,
            bars,
            inputs,
            Some(UPDATE_FULL_RUN_REASON.to_string()),
            None,
            context,
        )
    }

    /// Run a `strategy()` script. The report adapter is Phase 4; this returns
    /// the broker's summary and equity so the seam can be exercised.
    pub fn backtest(
        &self,
        script_id: Option<&str>,
        source: Option<&str>,
        bars: &[PineBar],
        inputs: Vec<PineInputOverride>,
        strategy: Option<PineStrategyOverrides>,
    ) -> PineRunOutcome {
        self.backtest_with_context(script_id, source, bars, inputs, strategy, None)
    }

    pub fn backtest_with_context(
        &self,
        script_id: Option<&str>,
        source: Option<&str>,
        bars: &[PineBar],
        inputs: Vec<PineInputOverride>,
        strategy: Option<PineStrategyOverrides>,
        context: Option<&PineContext>,
    ) -> PineRunOutcome {
        self.run_with_reason(
            script_id,
            source,
            bars,
            inputs,
            None,
            strategy.as_ref(),
            context,
        )
    }

    /// PineWASM runs are synchronous and cannot be interrupted; the VM budgets
    /// are the guard. Kept for the command surface until a process-level guard
    /// is added in the hardening phase.
    pub fn cancel(&self, _run_id: String) -> bool {
        false
    }

    /// Run for the window's adapter as plain JSON: the complete PineWASM
    /// `RunResult` (minus the opaque program) plus the full-run reason. The
    /// TypeScript side maps this to `IndicatorResult`/`BacktestReport`.
    pub fn run_json(
        &self,
        script_id: Option<&str>,
        source: Option<&str>,
        bars: &[PineBar],
        inputs: Vec<PineInputOverride>,
    ) -> String {
        self.run_json_with_context(script_id, source, bars, inputs, None)
    }

    pub fn run_json_with_context(
        &self,
        script_id: Option<&str>,
        source: Option<&str>,
        bars: &[PineBar],
        inputs: Vec<PineInputOverride>,
        context: Option<&PineContext>,
    ) -> String {
        self.execute_json(script_id, source, bars, inputs, None, None, context)
    }

    pub fn update_json(
        &self,
        script_id: Option<&str>,
        source: Option<&str>,
        bars: &[PineBar],
        inputs: Vec<PineInputOverride>,
    ) -> String {
        self.update_json_with_context(script_id, source, bars, inputs, None)
    }

    pub fn update_json_with_context(
        &self,
        script_id: Option<&str>,
        source: Option<&str>,
        bars: &[PineBar],
        inputs: Vec<PineInputOverride>,
        context: Option<&PineContext>,
    ) -> String {
        self.execute_json(
            script_id,
            source,
            bars,
            inputs,
            Some(UPDATE_FULL_RUN_REASON.to_string()),
            None,
            context,
        )
    }

    pub fn backtest_json(
        &self,
        script_id: Option<&str>,
        source: Option<&str>,
        bars: &[PineBar],
        inputs: Vec<PineInputOverride>,
        strategy: Option<PineStrategyOverrides>,
    ) -> String {
        self.backtest_json_with_context(script_id, source, bars, inputs, strategy, None)
    }

    pub fn backtest_json_with_context(
        &self,
        script_id: Option<&str>,
        source: Option<&str>,
        bars: &[PineBar],
        inputs: Vec<PineInputOverride>,
        strategy: Option<PineStrategyOverrides>,
        context: Option<&PineContext>,
    ) -> String {
        self.execute_json(script_id, source, bars, inputs, None, strategy.as_ref(), context)
    }

    /// Keep a bar series in the engine so many scripts can run over it without
    /// the window sending (and the engine copying) the whole series again.
    /// Re-storing an id refreshes it as the newest; a new id evicts the oldest.
    pub fn put_dataset(&self, dataset_id: &str, bars: &[PineBar]) {
        self.put_dataset_with_context(dataset_id, bars, None);
    }

    /// `put_dataset` with the chart metadata the VM reads (`timeframe`,
    /// `syminfo`, the price grid). A dataset id must include that context:
    /// two charts with the same bars but a different timeframe are not the
    /// same series to a script.
    pub fn put_dataset_with_context(
        &self,
        dataset_id: &str,
        bars: &[PineBar],
        context: Option<&PineContext>,
    ) {
        let market = Arc::new(market_data(bars, context));
        self.lock().insert_dataset(dataset_id.to_string(), market);
    }

    pub fn run_dataset_json(
        &self,
        script_id: Option<&str>,
        source: Option<&str>,
        dataset_id: &str,
        inputs: Vec<PineInputOverride>,
    ) -> String {
        self.execute_dataset_json(script_id, source, dataset_id, inputs, None, None)
    }

    pub fn update_dataset_json(
        &self,
        script_id: Option<&str>,
        source: Option<&str>,
        dataset_id: &str,
        inputs: Vec<PineInputOverride>,
    ) -> String {
        self.execute_dataset_json(
            script_id,
            source,
            dataset_id,
            inputs,
            Some(UPDATE_FULL_RUN_REASON.to_string()),
            None,
        )
    }

    pub fn backtest_dataset_json(
        &self,
        script_id: Option<&str>,
        source: Option<&str>,
        dataset_id: &str,
        inputs: Vec<PineInputOverride>,
        strategy: Option<PineStrategyOverrides>,
    ) -> String {
        self.execute_dataset_json(script_id, source, dataset_id, inputs, None, strategy.as_ref())
    }

    /// Open a PineWASM incremental session over an uploaded dataset. The
    /// historical prefix runs once; later updates send only their new bars to
    /// `session_advance`. A strategy or a session the VM cannot start falls
    /// back to the full-run path with a reason, never to a fabricated result.
    pub fn session_open(
        &self,
        dataset_id: &str,
        script_id: &str,
        source: &str,
        session_id: &str,
        inputs: Vec<PineInputOverride>,
    ) -> String {
        let market = self.lock().datasets.get(dataset_id).cloned();
        let Some(market) = market else {
            return json_envelope(
                self.execute_dataset(Some(script_id), Some(source), dataset_id, inputs, None),
                Some("full run (the dataset is not loaded)".to_string()),
            );
        };
        if let Err(diagnostics) = check_bar_count(market.close.len()) {
            return json_envelope(Err(diagnostics), None);
        }

        let (program, source_text) = match self.program_for(Some(script_id), Some(source)) {
            Ok(program) => program,
            Err(diagnostics) => return json_envelope(Err(diagnostics), None),
        };
        if program.metadata.strategy.is_some() {
            return json_envelope(
                self.execute_dataset(Some(script_id), Some(source), dataset_id, inputs, None),
                Some("full run (PineWASM incremental sessions do not run strategies)".to_string()),
            );
        }

        let current_bars = market.bars();
        let current_last = market.time.last().copied().unwrap_or(0);
        let existing = self.lock().sessions.get(session_id).map(|entry| {
            (
                entry.dataset_id.clone(),
                Arc::clone(&entry.dataset),
                entry.script_id.clone(),
                entry.source.clone(),
                entry.inputs.clone(),
                entry.bars_advanced,
                entry.last_time_ms,
            )
        });
        if let Some((
            old_dataset_id,
            old_market,
            old_script,
            old_source,
            old_inputs,
            old_bars,
            old_last,
        )) = existing
        {
            let same_source = old_script.as_str() == script_id && old_source == source_text;
            if !same_source || old_inputs != inputs {
                self.lock().remove_session(session_id);
                return json_envelope(
                    self.execute_dataset(Some(script_id), Some(source), dataset_id, inputs, None),
                    Some(
                        "full run (the Pine session source or inputs changed; it was rebuilt)"
                            .to_string(),
                    ),
                );
            }
            if old_dataset_id == dataset_id
                && Arc::ptr_eq(&old_market, &market)
                && old_bars == current_bars
                && old_last == current_last
            {
                let result = self
                    .lock()
                    .sessions
                    .get(session_id)
                    .map(|entry| entry.session.result());
                if let Some(result) = result {
                    return json_envelope(Ok((result, source_text)), None);
                }
            } else {
                self.lock().remove_session(session_id);
            }
        }

        let options = run_options(&inputs);
        match IncrementalSession::new(&program, market.as_ref(), &options) {
            Ok(session) => {
                let bars_advanced = session.resident_bars();
                let result = session.result();
                let entry = SessionEntry {
                    session,
                    dataset_id: dataset_id.to_string(),
                    dataset: Arc::clone(&market),
                    script_id: script_id.to_string(),
                    source: source_text.clone(),
                    inputs,
                    bars_advanced,
                    last_time_ms: current_last,
                };
                self.lock().insert_session(session_id.to_string(), entry);
                json_envelope(Ok((result, source_text)), None)
            }
            Err(error) => json_envelope(
                self.execute_dataset(Some(script_id), Some(source), dataset_id, inputs, None),
                Some(format!(
                    "full run (the Pine session could not start: {})",
                    error.message
                )),
            ),
        }
    }

    /// Advance an open session by the bars appended since the last call. The
    /// caller sends the tail only; the VM keeps the earlier history. A missing,
    /// failed, or out-of-order session returns a fallback envelope with a
    /// reason so the window can run the full history again.
    pub fn session_advance(&self, session_id: &str, bars: &[PineBar]) -> String {
        let Some(mut entry) = self.lock().remove_session(session_id) else {
            return session_fallback_envelope(
                "full run (the Pine session is not open; it must be opened again)",
            );
        };
        if entry.session.is_failed() {
            return session_fallback_envelope(
                "full run (the Pine session failed; it must be rebuilt)",
            );
        }
        let next_total = entry.bars_advanced.saturating_add(bars.len());
        if next_total > MAX_PINE_BARS {
            return session_fallback_envelope(format!(
                "full run (the Pine session would hold {next_total} bars, over the {MAX_PINE_BARS} bar limit)"
            ));
        }
        if !bars.is_empty() && !tail_extends(&entry, bars) {
            return session_fallback_envelope(
                "full run (the update did not extend the session's bars)",
            );
        }

        let result = if bars.is_empty() {
            entry.session.result()
        } else {
            advance_session(&mut entry.session, entry.bars_advanced, bars)
        };
        if entry.session.is_failed() {
            return json_envelope(
                Ok((result, entry.source.clone())),
                Some("full run (the Pine session advance failed; it must be rebuilt)".to_string()),
            );
        }

        entry.bars_advanced = entry.session.resident_bars();
        if let Some(last) = bars.last() {
            entry.last_time_ms = bar_time_ms(last);
        }
        let source = entry.source.clone();
        self.lock().insert_session(session_id.to_string(), entry);
        json_envelope(Ok((result, source)), None)
    }

    /// Drop an open session. Closing an unknown id is a no-op so a window that
    /// already reset its state can still ask.
    pub fn session_close(&self, session_id: &str) -> bool {
        self.lock().remove_session(session_id).is_some()
    }

    fn execute_json(
        &self,
        script_id: Option<&str>,
        source: Option<&str>,
        bars: &[PineBar],
        inputs: Vec<PineInputOverride>,
        full_run_reason: Option<String>,
        strategy: Option<&PineStrategyOverrides>,
        context: Option<&PineContext>,
    ) -> String {
        json_envelope(
            self.execute(script_id, source, bars, inputs, strategy, context),
            full_run_reason,
        )
    }

    fn execute_dataset_json(
        &self,
        script_id: Option<&str>,
        source: Option<&str>,
        dataset_id: &str,
        inputs: Vec<PineInputOverride>,
        full_run_reason: Option<String>,
        strategy: Option<&PineStrategyOverrides>,
    ) -> String {
        json_envelope(
            self.execute_dataset(script_id, source, dataset_id, inputs, strategy),
            full_run_reason,
        )
    }

    fn run_with_reason(
        &self,
        script_id: Option<&str>,
        source: Option<&str>,
        bars: &[PineBar],
        inputs: Vec<PineInputOverride>,
        full_run_reason: Option<String>,
        strategy: Option<&PineStrategyOverrides>,
        context: Option<&PineContext>,
    ) -> PineRunOutcome {
        match self.execute(script_id, source, bars, inputs, strategy, context) {
            Ok((result, source_text)) => outcome_of(result, &source_text, full_run_reason),
            Err(diagnostics) => PineRunOutcome::failure(diagnostics),
        }
    }

    fn execute(
        &self,
        script_id: Option<&str>,
        source: Option<&str>,
        bars: &[PineBar],
        inputs: Vec<PineInputOverride>,
        strategy: Option<&PineStrategyOverrides>,
        context: Option<&PineContext>,
    ) -> Result<(RunResult, String), Vec<PineDiagnostic>> {
        check_bar_count(bars.len())?;
        let market = market_data(bars, context);
        self.execute_on_market(script_id, source, &market, inputs, strategy)
    }

    fn execute_dataset(
        &self,
        script_id: Option<&str>,
        source: Option<&str>,
        dataset_id: &str,
        inputs: Vec<PineInputOverride>,
        strategy: Option<&PineStrategyOverrides>,
    ) -> Result<(RunResult, String), Vec<PineDiagnostic>> {
        let market = self.lock().datasets.get(dataset_id).cloned();
        let Some(market) = market else {
            return Err(vec![missing_dataset_diagnostic()]);
        };
        check_bar_count(market.close.len())?;
        self.execute_on_market(script_id, source, &market, inputs, strategy)
    }

    fn execute_on_market(
        &self,
        script_id: Option<&str>,
        source: Option<&str>,
        market: &MarketData,
        inputs: Vec<PineInputOverride>,
        strategy: Option<&PineStrategyOverrides>,
    ) -> Result<(RunResult, String), Vec<PineDiagnostic>> {
        let (program, source_text) = self.program_for(script_id, source)?;
        let mut options = run_options(&inputs);
        apply_strategy_overrides(&mut options, strategy);
        Ok((run_program(&program, market, &options), source_text))
    }

    /// The cached program for `script_id`, or a compile of `source` when the
    /// cache has no matching revision. Shared by full runs and session opens.
    fn program_for(
        &self,
        script_id: Option<&str>,
        source: Option<&str>,
    ) -> Result<(Program, String), Vec<PineDiagnostic>> {
        if let Some(source) = source {
            check_source(source)?;
        }
        let id = script_id.unwrap_or("__adhoc__");
        let cached = {
            let state = self.lock();
            state
                .compiled
                .get(id)
                .filter(|c| source.is_none_or(|s| c.source == s))
                .map(|c| (c.program.clone(), c.source.clone()))
        };
        match cached {
            Some((program, source_text)) => Ok((program, source_text)),
            None => {
                let Some(source) = source else {
                    return Err(vec![PineDiagnostic {
                        severity: "error".into(),
                        code: None,
                        message: "Script is not compiled; save it first.".into(),
                        line: None,
                        column: None,
                        end_line: None,
                        end_column: None,
                        notes: Vec::new(),
                    }]);
                };
                let compiled = self.compile(id, source);
                if !compiled.success {
                    return Err(compiled.diagnostics);
                }
                Ok((made_program(id, self), source.to_string()))
            }
        }
    }
}

/// The VM budgets for one run. `DESKTOP` is the production policy; tests use
/// the same builder with a smaller value to prove an exhausted budget becomes
/// a structured runtime error instead of a hang or panic.
#[derive(Debug, Clone, Copy)]
struct RunBudget {
    instructions_per_bar: u64,
    instructions_per_run: u64,
    string_bytes: usize,
    vm_bytes: usize,
    stack_depth: usize,
    collection_elements: usize,
}

impl RunBudget {
    const DESKTOP: Self = Self {
        instructions_per_bar: MAX_PINE_INSTRUCTIONS_PER_BAR,
        instructions_per_run: MAX_PINE_INSTRUCTIONS_PER_RUN,
        string_bytes: MAX_PINE_STRING_BYTES,
        vm_bytes: MAX_PINE_VM_BYTES,
        stack_depth: MAX_PINE_STACK_DEPTH,
        collection_elements: MAX_PINE_COLLECTION_ELEMENTS,
    };
}

/// One builder for every run path (full runs and session opens), so the typed,
/// JSON and dataset surfaces cannot drift apart. PineWASM is synchronous and
/// cannot be interrupted, so these explicit budgets are the guard.
fn run_options(inputs: &[PineInputOverride]) -> RunOptions {
    run_options_with_budget(inputs, RunBudget::DESKTOP)
}

fn run_options_with_budget(inputs: &[PineInputOverride], budget: RunBudget) -> RunOptions {
    let mut options = RunOptions {
        max_instructions_per_bar: budget.instructions_per_bar,
        max_instructions_per_run: budget.instructions_per_run,
        max_string_bytes_per_run: budget.string_bytes,
        max_vm_bytes_per_run: budget.vm_bytes,
        max_stack_depth: budget.stack_depth,
        max_collection_elements: budget.collection_elements,
        ..RunOptions::default()
    };
    for input in inputs {
        if let Some(value) = input_value(input) {
            options.inputs.insert(input.id, value);
        }
    }
    options
}

/// Put the Strategy Tester's property overrides into the run options. Only the
/// backtest entry points call this, so an indicator run never sees them.
fn apply_strategy_overrides(options: &mut RunOptions, overrides: Option<&PineStrategyOverrides>) {
    let Some(overrides) = overrides else {
        return;
    };
    let strategy = &mut options.strategy;
    strategy.initial_capital = overrides.initial_capital;
    strategy.default_qty_type = overrides.default_qty_type.clone();
    strategy.default_qty_value = overrides.default_qty_value;
    strategy.commission_type = overrides.commission_type.clone();
    strategy.commission_value = overrides.commission_value;
    strategy.slippage = overrides.slippage;
    strategy.pyramiding = overrides.pyramiding;
    strategy.backtest_fill_limits_assumption = overrides.backtest_fill_limits_assumption;
    strategy.process_orders_on_close = overrides.process_orders_on_close;
    strategy.close_entries_rule = overrides.close_entries_rule.clone();
    strategy.calc_on_every_tick = overrides.calc_on_every_tick;
    strategy.calc_on_order_fills = overrides.calc_on_order_fills;
    strategy.calc_on_every_history_tick = overrides.calc_on_every_history_tick;
    strategy.currency = overrides.currency.clone();
    strategy.margin_long = overrides.margin_long;
    strategy.margin_short = overrides.margin_short;
    strategy.use_bar_magnifier = overrides.use_bar_magnifier;
    strategy.fill_orders_on_standard_ohlc = overrides.fill_orders_on_standard_ohlc;
}

/// Reject oversized source before compilation, so an untrusted script cannot
/// make the parser allocate without a bound.
fn check_source(source: &str) -> Result<(), Vec<PineDiagnostic>> {
    if source.len() > MAX_PINE_SOURCE_BYTES {
        return Err(vec![limit_diagnostic(
            PINE_SOURCE_TOO_LARGE,
            format!(
                "Source is {} bytes; the desktop Pine engine accepts at most {} bytes (1 MiB).",
                source.len(),
                MAX_PINE_SOURCE_BYTES
            ),
        )]);
    }
    Ok(())
}

/// Reject an oversized bar series before it reaches the VM.
fn check_bar_count(count: usize) -> Result<(), Vec<PineDiagnostic>> {
    if count > MAX_PINE_BARS {
        return Err(vec![limit_diagnostic(
            PINE_TOO_MANY_BARS,
            format!(
                "The series has {count} bars; the desktop Pine engine accepts at most {MAX_PINE_BARS} bars per run."
            ),
        )]);
    }
    Ok(())
}

fn limit_diagnostic(code: &str, message: String) -> PineDiagnostic {
    PineDiagnostic {
        severity: "error".into(),
        code: Some(code.to_string()),
        message,
        line: None,
        column: None,
        end_line: None,
        end_column: None,
        notes: Vec::new(),
    }
}

/// Bar open time in the millisecond unit Pine reads. The app sends seconds.
fn bar_time_ms(bar: &PineBar) -> i64 {
    (bar.time.round() as i64).saturating_mul(1000)
}

/// Whether `bars` continues after the session's last committed bar. A full
/// history, a duplicate, a reordered series, or a value that cannot cross the
/// tick wire is not an advance.
fn tail_extends(entry: &SessionEntry, bars: &[PineBar]) -> bool {
    let mut previous = entry.last_time_ms;
    for bar in bars {
        if !bar.is_finite() {
            return false;
        }
        let time = bar_time_ms(bar);
        if time <= previous {
            return false;
        }
        previous = time;
    }
    true
}

impl PineBar {
    fn is_finite(&self) -> bool {
        self.time.is_finite()
            && self.open.is_finite()
            && self.high.is_finite()
            && self.low.is_finite()
            && self.close.is_finite()
            && self.volume.is_none_or(f64::is_finite)
    }
}

/// Run the appended bars as closing realtime ticks. The VM keeps the history
/// it was opened with; only this tail executes.
fn advance_session(session: &mut IncrementalSession, start: usize, bars: &[PineBar]) -> RunResult {
    let ticks: Vec<Tick> = bars
        .iter()
        .enumerate()
        .map(|(offset, bar)| Tick {
            bar_index: start + offset,
            open: bar.open,
            high: bar.high,
            low: bar.low,
            close: bar.close,
            volume: bar.volume.unwrap_or(0.0),
            time: bar_time_ms(bar),
            trading_day: None,
            is_bar_close: true,
        })
        .collect();
    session.advance(&ticks)
}

/// A result-shaped envelope with no values and a reason to run the full
/// history instead. Callers must not display it as the new state.
fn session_fallback_envelope(reason: impl Into<String>) -> String {
    serde_json::json!({
        "result": {
            "diagnostics": [],
            "runtimeErrors": [],
            "plots": [],
            "barsExecuted": 0,
            "compile": null
        },
        "fullRunReason": reason.into()
    })
    .to_string()
}

fn json_envelope(
    outcome: Result<(RunResult, String), Vec<PineDiagnostic>>,
    full_run_reason: Option<String>,
) -> String {
    match outcome {
        Ok((mut result, _source)) => {
            if let Some(compile) = result.compile.as_mut() {
                compile.program = None;
            }
            serde_json::json!({ "result": result, "fullRunReason": full_run_reason }).to_string()
        }
        Err(diagnostics) => serde_json::json!({
            "result": {
                "diagnostics": diagnostics,
                "runtimeErrors": [],
                "plots": [],
                "barsExecuted": 0,
                "compile": null
            },
            "fullRunReason": full_run_reason
        })
        .to_string(),
    }
}

fn missing_dataset_diagnostic() -> PineDiagnostic {
    PineDiagnostic {
        severity: "error".into(),
        code: None,
        message: "Dataset is not loaded; upload its bars first.".into(),
        line: None,
        column: None,
        end_line: None,
        end_column: None,
        notes: Vec::new(),
    }
}

impl PineRunOutcome {
    fn failure(diagnostics: Vec<PineDiagnostic>) -> Self {
        PineRunOutcome {
            diagnostics,
            runtime_errors: Vec::new(),
            bars_executed: 0,
            plots: Vec::new(),
            logs: Vec::new(),
            alerts: Vec::new(),
            strategy: None,
            run_ms: None,
            full_run_reason: None,
        }
    }
}

/// Read the program just cached by `compile`. A missing program is a bug in the
/// cache path, not a script error; return an empty program is impossible, so
/// the caller handles it as a compile failure before reaching here.
fn made_program(id: &str, engine: &PineEngine) -> Program {
    let state = engine.lock();
    state
        .compiled
        .get(id)
        .map(|c| c.program.clone())
        .expect("a successful compile caches its program")
}

fn market_data(bars: &[PineBar], context: Option<&PineContext>) -> MarketData {
    let mut market = candlecraft_pine::market_data(
        &bars
            .iter()
            .map(candlecraft_pine::PineBar::from)
            .collect::<Vec<_>>(),
    );
    if let Some(context) = context {
        apply_market_context(&mut market, context);
    }
    market
}

fn non_empty(value: &Option<String>) -> Option<&str> {
    value.as_deref().filter(|value| !value.is_empty())
}

/// Put the chart's metadata into the `MarketData` the VM reads. Absent or
/// nonsensical values keep the VM's defaults, so a caller without a chart
/// behaves exactly as before.
fn apply_market_context(market: &mut MarketData, context: &PineContext) {
    if let Some(timeframe) = non_empty(&context.timeframe) {
        market.timeframe = timeframe.to_string();
    }
    if let Some(mintick) = context.mintick.filter(|value| value.is_finite() && *value > 0.0) {
        market.mintick = mintick;
    }

    let sym = &mut market.syminfo;
    for (target, value) in [
        (&mut sym.ticker, non_empty(&context.ticker)),
        (&mut sym.tickerid, non_empty(&context.tickerid)),
        (&mut sym.main_tickerid, non_empty(&context.main_tickerid)),
        (&mut sym.prefix, non_empty(&context.prefix)),
        (&mut sym.currency, non_empty(&context.currency)),
        (&mut sym.basecurrency, non_empty(&context.basecurrency)),
        (&mut sym.kind, non_empty(&context.symbol_type)),
        (&mut sym.description, non_empty(&context.description)),
        (&mut sym.session, non_empty(&context.session)),
        (&mut sym.session_hours, non_empty(&context.session_hours)),
        (&mut sym.root, non_empty(&context.root)),
        (&mut sym.country, non_empty(&context.country)),
        (&mut sym.current_contract, non_empty(&context.current_contract)),
        (&mut sym.volumetype, non_empty(&context.volumetype)),
        (&mut sym.timezone, non_empty(&context.timezone)),
    ] {
        if let Some(value) = value {
            *target = value.to_string();
        }
    }
    if let Some(minmove) = context
        .minmove
        .filter(|value| value.is_finite() && *value >= 1.0)
    {
        sym.minmove = minmove.round() as i64;
    }
    if let Some(pricescale) = context
        .pricescale
        .filter(|value| value.is_finite() && *value >= 1.0)
    {
        sym.pricescale = pricescale.round() as i64;
    }
    if let Some(pointvalue) = context
        .pointvalue
        .filter(|value| value.is_finite() && *value > 0.0)
    {
        sym.pointvalue = pointvalue;
    }
    if let Some(mincontract) = context
        .mincontract
        .filter(|value| value.is_finite() && *value > 0.0)
    {
        sym.mincontract = mincontract;
    }
    if let Some(expiration) = context.expiration_date.filter(|value| value.is_finite()) {
        sym.expiration_date = Some(expiration.round() as i64);
    }
    if let Some(request_data) = &context.request_data {
        for (selector, series) in request_data {
            market.request_data.insert(
                selector.clone(),
                series
                    .iter()
                    .map(|value| value.unwrap_or(f64::NAN))
                    .collect(),
            );
        }
    }
}

fn input_value(input: &PineInputOverride) -> Option<InputValue> {
    match input.kind.as_str() {
        "int" => input.value.trim().parse::<i64>().ok().map(InputValue::Int),
        "float" => input.value.trim().parse::<f64>().ok().map(InputValue::Float),
        "bool" => input.value.trim().parse::<bool>().ok().map(InputValue::Bool),
        "string" => Some(InputValue::String(input.value.clone())),
        _ => None,
    }
}

fn meta_of(program: &Program) -> PineCompiledMeta {
    PineCompiledMeta {
        title: program.metadata.title.clone(),
        overlay: program.metadata.overlay,
        strategy: program.metadata.strategy.is_some(),
        inputs: program
            .inputs
            .iter()
            .map(|input| PineInputMeta {
                id: input.id,
                kind: input.kind.describe().to_string(),
                widget: format!("{:?}", input.widget).to_lowercase(),
                title: input.title.clone(),
                group: input.group.clone(),
                tooltip: input.tooltip.clone(),
            })
            .collect(),
        plots: program
            .plots
            .iter()
            .enumerate()
            .map(|(slot, plot)| PinePlotMeta {
                slot: slot as u32,
                title: plot.title.clone(),
            })
            .collect(),
        visuals: program
            .visuals
            .iter()
            .enumerate()
            .map(|(slot, visual)| PinePlotMeta {
                slot: slot as u32,
                title: visual.title.clone(),
            })
            .collect(),
        fills: program
            .fills
            .iter()
            .enumerate()
            .map(|(slot, fill)| PinePlotMeta {
                slot: slot as u32,
                title: fill.title.clone(),
            })
            .collect(),
    }
}

fn outcome_of(result: RunResult, source: &str, full_run_reason: Option<String>) -> PineRunOutcome {
    PineRunOutcome {
        diagnostics: diagnostics_of(&result.diagnostics, source),
        runtime_errors: result
            .runtime_errors
            .iter()
            .map(|error| PineRuntimeError {
                kind: format!("{:?}", error.kind).to_lowercase(),
                message: error.message.clone(),
                bar: error.bar_index,
            })
            .collect(),
        bars_executed: result.bars_executed,
        plots: result
            .plots
            .iter()
            .map(|plot| PinePlotRun {
                slot: plot.slot,
                title: plot.title.clone(),
                values: plot.values.iter().map(numeric).collect(),
            })
            .collect(),
        logs: result
            .logs
            .iter()
            .map(|log| PineLog {
                bar: log.bar,
                level: format!("{:?}", log.level).to_lowercase(),
                message: log.message.clone(),
            })
            .collect(),
        alerts: result
            .alerts
            .iter()
            .map(|alert| PineAlert {
                bar: alert.bar,
                message: alert.message.clone(),
                freq: alert.freq.clone(),
            })
            .collect(),
        strategy: result.strategy.as_ref().map(|strategy| PineStrategySummary {
            initial_capital: strategy.initial_capital,
            trades: strategy.closed_trades,
            net_profit: strategy.net_profit,
            equity: strategy.equity.clone(),
        }),
        run_ms: result.run_ms,
        full_run_reason,
    }
}

fn numeric(value: &Value) -> Option<f64> {
    match value {
        Value::Float(value) if value.is_finite() => Some(*value),
        Value::Int(value) => Some(*value as f64),
        Value::Bool(value) => Some(if *value { 1.0 } else { 0.0 }),
        _ => None,
    }
}

fn diagnostics_of(diagnostics: &[Diagnostic], source: &str) -> Vec<PineDiagnostic> {
    diagnostics
        .iter()
        .map(|diagnostic| {
            let primary = diagnostic.labels.first();
            let (line, column) = primary
                .filter(|label| label.span.source.0 == 0)
                .map(|label| line_col(source, label.span.start))
                .unwrap_or((None, None));
            let (end_line, end_column) = primary
                .filter(|label| label.span.source.0 == 0)
                .map(|label| line_col(source, label.span.end))
                .unwrap_or((None, None));
            PineDiagnostic {
                severity: match diagnostic.severity {
                    Severity::Error => "error".to_string(),
                    Severity::Warning => "warning".to_string(),
                },
                code: diagnostic.code.clone(),
                message: diagnostic.message.clone(),
                line,
                column,
                end_line,
                end_column,
                notes: diagnostic.notes.clone(),
            }
        })
        .collect()
}

/// 1-based line and column of a UTF-8 byte offset. Columns count characters,
/// which is what Monaco expects.
fn line_col(source: &str, byte_offset: u32) -> (Option<u32>, Option<u32>) {
    let offset = byte_offset as usize;
    if offset > source.len() {
        return (None, None);
    }
    let Some(prefix) = source.get(..offset) else {
        return (None, None);
    };
    let line = prefix.bytes().filter(|b| *b == b'\n').count() as u32 + 1;
    let column = prefix.rsplit('\n').next().unwrap_or("").chars().count() as u32 + 1;
    (Some(line), Some(column))
}

#[cfg(test)]
mod tests {
    use super::*;
    use candlecraft_pine::RuntimeErrorKind;

    fn bars(closes: &[f64]) -> Vec<PineBar> {
        bars_with_start(0, closes)
    }

    fn bars_with_start(start: usize, closes: &[f64]) -> Vec<PineBar> {
        closes
            .iter()
            .enumerate()
            .map(|(i, close)| PineBar {
                time: 1_700_000_000.0 + (start + i) as f64 * 86_400.0,
                open: *close,
                high: *close,
                low: *close,
                close: *close,
                volume: Some(1.0),
            })
            .collect()
    }

    #[test]
    fn compiles_and_runs_a_pine_sma() {
        let engine = PineEngine::default();
        let source = "//@version=6\nindicator(\"SMA\")\nplot(ta.sma(close, 2), \"SMA\")";
        let compiled = engine.compile("sma", source);
        assert!(compiled.success, "{:?}", compiled.diagnostics);
        let meta = compiled.meta.expect("metadata");
        assert_eq!(meta.title.as_deref(), Some("SMA"));
        assert_eq!(meta.plots.len(), 1);

        let run = engine.run(Some("sma"), Some(source), &bars(&[1.0, 2.0, 3.0, 4.0]), Vec::new());
        assert!(run.runtime_errors.is_empty(), "{:?}", run.runtime_errors);
        assert_eq!(run.plots.len(), 1);
        let values = &run.plots[0].values;
        assert_eq!(values.len(), 4);
        assert_eq!(values[0], None);
        assert_eq!(values[1], Some(1.5));
        assert_eq!(values[2], Some(2.5));
        assert_eq!(values[3], Some(3.5));
    }

    #[test]
    fn a_script_importing_a_bundled_library_compiles_and_runs() {
        let engine = PineEngine::default();
        let source = "//@version=6\nindicator(\"Libs\")\n\
            import jdehorty/MLExtensions/2 as ml\n\
            plot(ml.n_rsi(close, 14, 20))";
        let compiled = engine.compile_json("libs", source);
        let value: serde_json::Value = serde_json::from_str(&compiled).expect("a JSON envelope");
        assert_eq!(value["success"], true, "{compiled}");
        let run = engine.run(None, Some(source), &bars(&[1.0; 40]), Vec::new());
        assert!(run.runtime_errors.is_empty(), "{:?}", run.runtime_errors);
        assert_eq!(run.plots.len(), 1);
    }

    #[test]
    fn a_chart_context_reaches_the_vm() {
        let engine = PineEngine::default();
        let source = "//@version=6\nindicator(\"Context\")\n\
            plot(timeframe.in_seconds())\n\
            plot(syminfo.mintick * 100)\n\
            plot(syminfo.pointvalue)";
        let context = PineContext {
            timeframe: Some("5".into()),
            ticker: Some("AAPL".into()),
            symbol_type: Some("stock".into()),
            currency: Some("USD".into()),
            mintick: Some(0.25),
            pointvalue: Some(2.0),
            ..PineContext::default()
        };

        let run = engine.run_with_context(
            None,
            Some(source),
            &bars(&[1.0, 2.0]),
            Vec::new(),
            Some(&context),
        );
        assert!(run.runtime_errors.is_empty(), "{:?}", run.runtime_errors);
        assert_eq!(run.plots[0].values.last(), Some(&Some(300.0)));
        assert_eq!(run.plots[1].values.last(), Some(&Some(25.0)));
        assert_eq!(run.plots[2].values.last(), Some(&Some(2.0)));

        // No context keeps the engine's defaults (the reported bug before the
        // chart was plumbed through): the timeframe reads as a daily chart.
        let uncontexted = engine.run(None, Some(source), &bars(&[1.0, 2.0]), Vec::new());
        assert_eq!(uncontexted.plots[0].values.last(), Some(&Some(86_400.0)));
    }

    #[test]
    fn request_data_in_the_chart_context_reaches_lower_timeframe_requests() {
        let engine = PineEngine::default();
        let source = "//@version=6\nindicator(\"Lower TF\")\n\
            plot(request.security(\"BINANCE:BNBUSDT\", \"5\", close))";
        let mut request_data = HashMap::new();
        request_data.insert(
            "security/BINANCE:BNBUSDT/5/close".to_string(),
            vec![Some(10.0), None, Some(30.0)],
        );
        let context = PineContext {
            timeframe: Some("60".into()),
            tickerid: Some("BINANCE:BNBUSDT".into()),
            request_data: Some(request_data),
            ..PineContext::default()
        };

        let run = engine.run_with_context(
            None,
            Some(source),
            &bars(&[1.0, 2.0, 3.0]),
            Vec::new(),
            Some(&context),
        );
        assert!(run.runtime_errors.is_empty(), "{:?}", run.runtime_errors);
        assert_eq!(
            run.plots[0].values,
            vec![Some(10.0), None, Some(30.0)]
        );
    }

    #[test]
    fn source_over_the_desktop_cap_is_a_structured_error() {
        let engine = PineEngine::default();
        let over = "x".repeat(MAX_PINE_SOURCE_BYTES + 1);
        let compiled = engine.compile("too-big", &over);
        assert!(!compiled.success);
        assert!(compiled.meta.is_none());
        let diagnostic = compiled
            .diagnostics
            .iter()
            .find(|d| d.code.as_deref() == Some(PINE_SOURCE_TOO_LARGE))
            .expect("the source cap diagnostic");
        assert_eq!(diagnostic.severity, "error");

        let run = engine.run(None, Some(&over), &bars(&[1.0]), Vec::new());
        assert_eq!(run.bars_executed, 0);
        assert!(run
            .diagnostics
            .iter()
            .any(|d| d.code.as_deref() == Some(PINE_SOURCE_TOO_LARGE)));

        let json = engine.compile_json("too-big", &over);
        let value: serde_json::Value = serde_json::from_str(&json).expect("a JSON envelope");
        assert_eq!(value["success"], false);
        assert_eq!(value["diagnostics"][0]["code"], PINE_SOURCE_TOO_LARGE);
    }

    #[test]
    fn bars_over_the_desktop_cap_are_a_structured_error() {
        assert!(check_bar_count(MAX_PINE_BARS).is_ok());
        let failure = check_bar_count(MAX_PINE_BARS + 1).expect_err("over the cap");
        assert_eq!(failure[0].severity, "error");
        assert_eq!(failure[0].code.as_deref(), Some(PINE_TOO_MANY_BARS));
    }

    #[test]
    fn a_script_over_a_small_budget_returns_a_runtime_error() {
        let source = "//@version=6\nindicator(\"Close\")\nplot(close)";
        let program = compile_script(source)
            .program
            .expect("the script compiles");
        let budget = RunBudget {
            instructions_per_bar: 8,
            instructions_per_run: 16,
            ..RunBudget::DESKTOP
        };
        let options = run_options_with_budget(&[], budget);
        let result = run_program(&program, &market_data(&bars(&[1.0; 64]), None), &options);
        assert!(
            result.runtime_errors.iter().any(|error| matches!(
                &error.kind,
                RuntimeErrorKind::RunInstructionLimitExceeded
                    | RuntimeErrorKind::InstructionLimitExceeded
            )),
            "{:?}",
            result.runtime_errors
        );
    }

    #[test]
    fn the_desktop_budget_does_not_stop_a_normal_strategy() {
        let engine = PineEngine::default();
        let source = "//@version=6\nstrategy(\"S\")\nif close > close[1]\n    strategy.entry(\"L\", strategy.long)";
        let run = engine.run(None, Some(source), &bars(&[1.0, 2.0, 1.0, 3.0]), Vec::new());
        assert!(run.runtime_errors.is_empty(), "{:?}", run.runtime_errors);
        assert_eq!(run.bars_executed, 4);
    }

    #[test]
    fn strategy_overrides_change_the_result_but_missing_ones_keep_defaults() {
        let engine = PineEngine::default();
        let source = "//@version=6\n\
            strategy(\"S\", initial_capital=10000, default_qty_value=1, process_orders_on_close=true)\n\
            if bar_index == 0\n    strategy.entry(\"L\", strategy.long)\n\
            if bar_index == 1\n    strategy.close_all()\n\
            plot(close)";
        let series = vec![
            PineBar {
                time: 1_700_000_000.0,
                open: 9.0,
                high: 10.0,
                low: 8.0,
                close: 10.0,
                volume: Some(1.0),
            },
            PineBar {
                time: 1_700_086_400.0,
                open: 20.0,
                high: 21.0,
                low: 19.0,
                close: 20.0,
                volume: Some(1.0),
            },
        ];

        let declared = engine
            .backtest(None, Some(source), &series, Vec::new(), None)
            .strategy
            .expect("a strategy outcome");
        assert_eq!(declared.initial_capital, 10_000.0);
        assert_eq!(declared.trades, 1);
        assert!((declared.net_profit - 10.0).abs() < 1e-9);

        let overridden = engine
            .backtest(
                None,
                Some(source),
                &series,
                Vec::new(),
                Some(PineStrategyOverrides {
                    initial_capital: Some(20_000.0),
                    commission_type: Some("cash_per_order".into()),
                    commission_value: Some(3.0),
                    ..PineStrategyOverrides::default()
                }),
            )
            .strategy
            .expect("a strategy outcome");
        assert_eq!(overridden.initial_capital, 20_000.0);
        assert_eq!(overridden.trades, 1);
        // Entry and exit each pay 3, so the declared 10 profit becomes 4.
        assert!((overridden.net_profit - 4.0).abs() < 1e-9);
    }

    #[test]
    fn a_compile_error_has_a_position() {
        let engine = PineEngine::default();
        let compiled = engine.compile("broken", "//@version=6\nindicator(\"Broken\"\nplot(close)");
        assert!(!compiled.success);
        let error = compiled
            .diagnostics
            .iter()
            .find(|d| d.severity == "error")
            .expect("an error");
        assert!(error.line.is_some(), "{error:?}");
        assert!(error.column.is_some(), "{error:?}");
    }

    #[test]
    fn an_override_reaches_the_program() {
        let engine = PineEngine::default();
        let source = "//@version=6\nindicator(\"SMA\")\nlen = input.int(2, \"Length\")\nplot(ta.sma(close, len))";
        let run = engine.run(
            None,
            Some(source),
            &bars(&[1.0, 2.0, 3.0, 4.0]),
            vec![PineInputOverride { id: 0, kind: "int".into(), value: "3".into() }],
        );
        assert!(run.runtime_errors.is_empty(), "{:?}", run.runtime_errors);
        assert_eq!(run.plots[0].values[2], Some(2.0));
    }

    #[test]
    fn a_run_outcome_serializes_without_bigints() {
        let engine = PineEngine::default();
        let run = engine.run(
            None,
            Some("//@version=6\nstrategy(\"S\")\nif close > close[1]\n    strategy.entry(\"L\", strategy.long)"),
            &bars(&[1.0, 2.0, 1.0, 3.0]),
            Vec::new(),
        );
        serde_json::to_string(&run).expect("a run outcome must serialize");
    }

    #[test]
    fn datasets_are_capped_and_evict_the_oldest() {
        let engine = PineEngine::default();
        for i in 0..DATASET_CACHE_CAPACITY + 2 {
            engine.put_dataset(&format!("d{i}"), &bars(&[1.0]));
        }
        let state = engine.lock();
        assert_eq!(state.datasets.len(), DATASET_CACHE_CAPACITY);
        assert!(!state.datasets.contains_key("d0"));
        assert!(!state.datasets.contains_key("d1"));
        assert!(state
            .datasets
            .contains_key(&format!("d{}", DATASET_CACHE_CAPACITY + 1)));
    }

    #[test]
    fn re_storing_a_dataset_makes_it_the_newest() {
        let engine = PineEngine::default();
        for i in 0..DATASET_CACHE_CAPACITY {
            engine.put_dataset(&format!("d{i}"), &bars(&[1.0]));
        }
        engine.put_dataset("d0", &bars(&[2.0]));
        engine.put_dataset("extra", &bars(&[3.0]));
        let state = engine.lock();
        assert_eq!(state.datasets.len(), DATASET_CACHE_CAPACITY);
        assert!(state.datasets.contains_key("d0"));
        assert!(!state.datasets.contains_key("d1"));
        assert!(state.datasets.contains_key("extra"));
    }

    #[test]
    fn a_dataset_run_reuses_uploaded_bars() {
        let engine = PineEngine::default();
        let source = "//@version=6\nindicator(\"Close\")\nplot(close)";
        engine.put_dataset("series", &bars(&[1.0, 2.0, 3.0, 4.0]));

        let json = engine.run_dataset_json(None, Some(source), "series", Vec::new());
        let value: serde_json::Value = serde_json::from_str(&json).expect("a JSON envelope");
        assert_eq!(value["result"]["barsExecuted"], 4);
        assert_eq!(value["result"]["plots"][0]["values"][3], 4.0);
        assert_eq!(value["result"]["diagnostics"].as_array().map(Vec::len), Some(0));

        let missing = engine.run_dataset_json(None, Some(source), "absent", Vec::new());
        let value: serde_json::Value = serde_json::from_str(&missing).expect("a JSON envelope");
        assert_eq!(value["result"]["barsExecuted"], 0);
        assert_eq!(value["result"]["diagnostics"][0]["severity"], "error");
    }

    #[test]
    fn an_incremental_session_advances_only_the_appended_bars() {
        let engine = PineEngine::default();
        let source = "//@version=6\nindicator(\"Close\")\nplot(close)";
        engine.put_dataset("series", &bars_with_start(0, &[1.0, 2.0, 3.0, 4.0]));

        let opened = engine.session_open("series", "close", source, "s1", Vec::new());
        let opened: serde_json::Value = serde_json::from_str(&opened).expect("a JSON envelope");
        assert!(opened["fullRunReason"].is_null(), "{opened}");
        assert_eq!(opened["result"]["barsExecuted"], 4);
        assert_eq!(opened["result"]["plots"][0]["values"][3], 4.0);

        // Only bars 5 and 6 are sent: the session already ran the first four.
        let advanced = engine.session_advance("s1", &bars_with_start(4, &[5.0, 6.0]));
        let advanced: serde_json::Value =
            serde_json::from_str(&advanced).expect("a JSON envelope");
        assert!(advanced["fullRunReason"].is_null(), "{advanced}");
        assert_eq!(advanced["result"]["barsExecuted"], 6);
        let values = advanced["result"]["plots"][0]["values"]
            .as_array()
            .expect("plot values");
        assert_eq!(values.len(), 6);
        assert_eq!(values[5], 6.0);

        let state = engine.lock();
        let entry = state.sessions.get("s1").expect("a live session");
        assert_eq!(entry.bars_advanced, 6);
    }

    #[test]
    fn an_empty_advance_returns_the_session_without_running() {
        let engine = PineEngine::default();
        let source = "//@version=6\nindicator(\"Close\")\nplot(close)";
        engine.put_dataset("series", &bars_with_start(0, &[1.0, 2.0]));

        let _ = engine.session_open("series", "close", source, "s1", Vec::new());
        let unchanged = engine.session_advance("s1", &[]);
        let unchanged: serde_json::Value =
            serde_json::from_str(&unchanged).expect("a JSON envelope");
        assert!(unchanged["fullRunReason"].is_null(), "{unchanged}");
        assert_eq!(unchanged["result"]["barsExecuted"], 2);
    }

    #[test]
    fn a_changed_source_falls_back_to_a_full_run() {
        let engine = PineEngine::default();
        let source = "//@version=6\nindicator(\"One\")\nplot(close)";
        let changed = "//@version=6\nindicator(\"Two\")\nplot(close + 10)";
        engine.put_dataset("series", &bars_with_start(0, &[1.0, 2.0, 3.0]));

        let _ = engine.session_open("series", "script", source, "s1", Vec::new());
        let rebuilt = engine.session_open("series", "script", changed, "s1", Vec::new());
        let rebuilt: serde_json::Value = serde_json::from_str(&rebuilt).expect("a JSON envelope");
        let reason = rebuilt["fullRunReason"]
            .as_str()
            .expect("a full-run reason");
        assert!(reason.contains("source"), "{reason}");
        assert_eq!(rebuilt["result"]["plots"][0]["values"][2], 13.0);
        assert!(engine.lock().sessions.get("s1").is_none());
    }

    #[test]
    fn a_strategy_falls_back_to_a_full_run() {
        let engine = PineEngine::default();
        let source = "//@version=6\nstrategy(\"S\")\nif close > close[1]\n    strategy.entry(\"L\", strategy.long)";
        engine.put_dataset("series", &bars_with_start(0, &[1.0, 2.0, 1.0, 3.0]));

        let json = engine.session_open("series", "strategy", source, "s1", Vec::new());
        let value: serde_json::Value = serde_json::from_str(&json).expect("a JSON envelope");
        let reason = value["fullRunReason"]
            .as_str()
            .expect("a full-run reason");
        assert!(reason.contains("strateg"), "{reason}");
        assert_eq!(value["result"]["barsExecuted"], 4);
        assert!(engine.lock().sessions.get("s1").is_none());
    }

    #[test]
    fn a_missing_session_falls_back_without_a_stale_result() {
        let engine = PineEngine::default();
        let json = engine.session_advance("absent", &bars_with_start(0, &[1.0]));
        let value: serde_json::Value = serde_json::from_str(&json).expect("a JSON envelope");
        assert!(value["fullRunReason"].as_str().is_some(), "{value}");
        assert_eq!(value["result"]["barsExecuted"], 0);
        assert_eq!(value["result"]["plots"].as_array().map(Vec::len), Some(0));
    }

    #[test]
    fn a_full_history_advance_falls_back() {
        let engine = PineEngine::default();
        let source = "//@version=6\nindicator(\"Close\")\nplot(close)";
        engine.put_dataset("series", &bars_with_start(0, &[1.0, 2.0]));

        let _ = engine.session_open("series", "close", source, "s1", Vec::new());
        let replayed = engine.session_advance("s1", &bars_with_start(0, &[1.0, 2.0, 3.0]));
        let replayed: serde_json::Value =
            serde_json::from_str(&replayed).expect("a JSON envelope");
        assert!(replayed["fullRunReason"].as_str().is_some(), "{replayed}");
        assert_eq!(replayed["result"]["barsExecuted"], 0);
        assert!(engine.lock().sessions.get("s1").is_none());
    }

    #[test]
    fn sessions_are_capped_and_evict_the_oldest() {
        let engine = PineEngine::default();
        let source = "//@version=6\nindicator(\"Close\")\nplot(close)";
        engine.put_dataset("series", &bars_with_start(0, &[1.0]));

        for i in 0..SESSION_CACHE_CAPACITY + 2 {
            let _ = engine.session_open("series", "close", source, &format!("s{i}"), Vec::new());
        }
        let state = engine.lock();
        assert_eq!(state.sessions.len(), SESSION_CACHE_CAPACITY);
        assert!(!state.sessions.contains_key("s0"));
        assert!(state
            .sessions
            .contains_key(&format!("s{}", SESSION_CACHE_CAPACITY + 1)));
    }
}
