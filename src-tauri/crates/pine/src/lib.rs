//! PineWASM engine boundary for CandleCraft.
//!
//! Everything that compiles or executes Pine lives behind this crate. The
//! frontend sends plain bars and receives plain data; no Pine type crosses the
//! Tauri/HTTP boundary. PineWASM is AGPL-3.0-only, so the dependency is kept
//! here rather than in the shared `candlecraft-core` crate.

pub use pinewasm_compiler::{
    compile, compile_and_run, compile_and_run_with_libraries, compile_with_libraries, run_program,
    CompileOptions, CompileResult, Diagnostic, IncrementalSession, InputDecl, InputValue, Label,
    LogEntry, MarketData, Program, RunOptions, RunResult, RuntimeError, RuntimeErrorKind, Severity,
    Span, StrategyOutcome, Tick, Value,
};

pub use pinewasm_compiler::{
    compile as compile_pine, compile_and_run as compile_and_run_pine,
    CompileResult as PineCompileResult, MarketData as PineMarketData, RunOptions as PineRunOptions,
    RunResult as PineRunResult, Severity as PineSeverity,
};

/// Importable Pine libraries bundled with the engine, keyed by the import path
/// a script writes (`Publisher/Library/Version`). PineWASM never fetches a
/// library from the network, so only these paths resolve.
const BUNDLED_LIBRARIES: &[(&str, &str)] = &[
    (
        "jdehorty/MLExtensions/2",
        include_str!("../libraries/MLExtensions.pine"),
    ),
    (
        "jdehorty/KernelFunctions/2",
        include_str!("../libraries/KernelFunctions.pine"),
    ),
];

/// The bundled libraries as the owned pairs PineWASM's compile API takes.
pub fn bundled_libraries() -> Vec<(String, String)> {
    BUNDLED_LIBRARIES
        .iter()
        .map(|(path, source)| ((*path).to_string(), (*source).to_string()))
        .collect()
}

/// Compile a script with the bundled importable libraries available.
pub fn compile_script(source: &str) -> CompileResult {
    compile_with_libraries(source, &bundled_libraries(), CompileOptions::default())
}

/// One OHLCV bar as CandleCraft keeps it: `time` is the bar open in UNIX
/// seconds, while Pine reads milliseconds.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PineBar {
    pub time: i64,
    pub open: f64,
    pub high: f64,
    pub low: f64,
    pub close: f64,
    #[serde(default)]
    pub volume: Option<f64>,
}

impl PineBar {
    fn open_ms(&self) -> i64 {
        self.time.saturating_mul(1000)
    }

    fn volume_or_zero(&self) -> f64 {
        self.volume.unwrap_or(0.0)
    }
}

/// Build PineWASM market data from app bars. Times become epoch milliseconds;
/// a missing volume is `0`, the value the Pine VM uses for an absent sample.
pub fn market_data(bars: &[PineBar]) -> MarketData {
    MarketData {
        open: bars.iter().map(|b| b.open).collect(),
        high: bars.iter().map(|b| b.high).collect(),
        low: bars.iter().map(|b| b.low).collect(),
        close: bars.iter().map(|b| b.close).collect(),
        volume: bars.iter().map(PineBar::volume_or_zero).collect(),
        time: bars.iter().map(PineBar::open_ms).collect(),
        ..MarketData::default()
    }
}

/// Run budgets for an untrusted user script. The defaults are PineWASM's own
/// deterministic accounting limits; a host may tighten them per request.
pub fn run_options() -> RunOptions {
    RunOptions::default()
}

/// Compile Pine source. Diagnostics are returned as data; a failed compile has
/// `program == None`.
pub fn compile_source(source: &str) -> CompileResult {
    compile_script(source)
}

/// Compile and run Pine source over `bars`.
pub fn run_source(source: &str, bars: &[PineBar]) -> RunResult {
    compile_and_run_with_libraries(
        source,
        &bundled_libraries(),
        &market_data(bars),
        CompileOptions::default(),
        &run_options(),
    )
}

/// Whether a result has an error-severity compile diagnostic.
pub fn has_compile_errors(result: &CompileResult) -> bool {
    result
        .diagnostics
        .iter()
        .any(|d| d.severity == Severity::Error)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bars(closes: &[f64]) -> Vec<PineBar> {
        closes
            .iter()
            .enumerate()
            .map(|(i, close)| PineBar {
                time: 1_700_000_000 + i as i64 * 86_400,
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
        let source = "//@version=6\nindicator(\"SMA\")\nplot(ta.sma(close, 2), \"SMA\")";
        let result = run_source(source, &bars(&[1.0, 2.0, 3.0, 4.0]));
        assert!(!has_compile_errors(result.compile.as_ref().expect("compile result")));
        assert!(result.runtime_errors.is_empty(), "{:?}", result.runtime_errors);
        assert_eq!(result.plots.len(), 1);
        assert_eq!(result.plots[0].values.len(), 4);
    }

    #[test]
    fn bundled_libraries_resolve_imports() {
        let source = "//@version=6\nindicator(\"Libs\")\n\
            import jdehorty/MLExtensions/2 as ml\n\
            import jdehorty/KernelFunctions/2 as kernels\n\
            plot(ml.n_rsi(close, 14, 20))\n\
            plot(kernels.gaussian(close, 4, 0))";
        let result = compile_source(source);
        assert!(!has_compile_errors(&result), "{:?}", result.diagnostics);
        assert!(result.program.is_some());
    }

    #[test]
    fn a_compile_error_is_data() {
        let result = compile_source("//@version=6\nindicator(\"Broken\"\nplot(close)");
        assert!(!result.success);
        assert!(result.program.is_none());
        assert!(has_compile_errors(&result));
        assert!(!result.diagnostics.is_empty());
    }

    #[test]
    fn run_results_cross_a_json_boundary() {
        let result = run_source(
            "//@version=6\nstrategy(\"S\")\nif close > close[1]\n    strategy.entry(\"L\", strategy.long)",
            &bars(&[1.0, 2.0, 1.0, 3.0]),
        );
        assert!(result.runtime_errors.is_empty(), "{:?}", result.runtime_errors);
        serde_json::to_string(&result).expect("a run result must serialize");
    }
}
