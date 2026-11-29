//! The built-in Pine Script v6 strategy sources compile and run on PineWASM.
//!
//! The `.pine` files are the ones the frontend bundles
//! (`src/backtester/pine-scripts/`). Embedding the same files here keeps the two
//! copies from drifting and exercises them on the real engine in CI.

use candlecraft_pine::{
    compile, has_compile_errors, run_source, CompileOptions, PineBar, Severity,
};

const BAR_UP_DN: &str = include_str!("../../../../src/backtester/pine-scripts/bar-up-dn.pine");
const MA2_CROSS: &str = include_str!("../../../../src/backtester/pine-scripts/ma2-cross.pine");
const RSI: &str = include_str!("../../../../src/backtester/pine-scripts/rsi.pine");
const BOLLINGER_BANDS: &str =
    include_str!("../../../../src/backtester/pine-scripts/bollinger-bands.pine");
const SUPERTREND: &str = include_str!("../../../../src/backtester/pine-scripts/supertrend.pine");

const SOURCES: [(&str, &str); 5] = [
    ("bar-up-dn", BAR_UP_DN),
    ("ma2-cross", MA2_CROSS),
    ("rsi", RSI),
    ("bollinger-bands", BOLLINGER_BANDS),
    ("supertrend", SUPERTREND),
];

const DAY: i64 = 86_400;
const T0: i64 = 1_700_000_000;

fn bar(i: usize, open: f64, high: f64, low: f64, close: f64) -> PineBar {
    PineBar {
        time: T0 + i as i64 * DAY,
        open,
        high,
        low,
        close,
        volume: Some(1.0),
    }
}

/// Bars without gaps: each bar opens at the previous close.
fn bars_from_closes(closes: &[f64]) -> Vec<PineBar> {
    closes
        .iter()
        .enumerate()
        .map(|(i, close)| {
            let open = if i == 0 { *close } else { closes[i - 1] };
            bar(i, open, open.max(*close) + 0.5, open.min(*close) - 0.5, *close)
        })
        .collect()
}

/// A piecewise price path: `start` plus `count` steps of `delta` per leg.
fn closes_from_legs(start: f64, legs: &[(usize, f64)]) -> Vec<f64> {
    let mut closes = Vec::new();
    let mut price = start;
    for &(count, delta) in legs {
        for _ in 0..count {
            price += delta;
            closes.push(price);
        }
    }
    closes
}

/// Gapping bars for the bar up/down strategy: up bars open above the previous
/// close and close above their open, down bars mirror that.
fn gapping_bars() -> Vec<PineBar> {
    let mut bars = Vec::new();
    let mut previous = 100.0;
    for _ in 0..3 {
        for _ in 0..6 {
            let open = previous + 1.0;
            let close = open + 2.0;
            let i = bars.len();
            bars.push(bar(i, open, close + 0.5, open - 0.5, close));
            previous = close;
        }
        for _ in 0..6 {
            let open = previous - 1.0;
            let close = open - 2.0;
            let i = bars.len();
            bars.push(bar(i, open, open + 0.5, close - 0.5, close));
            previous = close;
        }
    }
    bars
}

/// A short synthetic series shaped to give each strategy at least one signal.
fn bars_for(key: &str) -> Vec<PineBar> {
    match key {
        "bar-up-dn" => gapping_bars(),
        "ma2-cross" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(30, -1.0), (30, 1.0), (30, -1.0), (30, 1.0)],
        )),
        "rsi" => bars_from_closes(&closes_from_legs(
            120.0,
            &[
                (20, -1.0),
                (20, 1.0),
                (20, -1.0),
                (20, 1.0),
                (20, -1.0),
                (20, 1.0),
            ],
        )),
        "bollinger-bands" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(20, 0.0), (20, 2.0), (20, -2.0), (20, 2.0), (20, -2.0)],
        )),
        "supertrend" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(30, 1.0), (30, -1.0), (30, 1.0)],
        )),
        other => panic!("no synthetic series for {other}"),
    }
}

#[test]
fn the_builtin_pine_strategies_compile() {
    for (key, source) in SOURCES {
        assert!(source.starts_with("//@version=6"), "{key} is not Pine v6");

        let compiled = compile(source, CompileOptions::default());
        assert!(
            !has_compile_errors(&compiled),
            "{key}: {:?}",
            compiled.diagnostics
        );
        assert!(compiled.success, "{key}: {:?}", compiled.diagnostics);
        assert!(compiled.program.is_some(), "{key} produced no program");
    }
}

#[test]
fn the_builtin_pine_strategies_run_as_strategies() {
    for (key, source) in SOURCES {
        let bars = bars_for(key);
        let run = run_source(source, &bars);

        assert!(
            run.diagnostics
                .iter()
                .all(|diagnostic| diagnostic.severity != Severity::Error),
            "{key}: {:?}",
            run.diagnostics
        );
        assert!(
            run.runtime_errors.is_empty(),
            "{key}: {:?}",
            run.runtime_errors
        );

        let outcome = run
            .strategy
            .unwrap_or_else(|| panic!("{key} did not declare strategy()"));
        assert_eq!(
            outcome.equity.len(),
            bars.len(),
            "{key}: one equity sample per bar"
        );
        assert!(!outcome.equity.is_empty(), "{key}: empty equity lane");
        assert!(
            outcome.equity.iter().all(|value| value.is_finite()),
            "{key}: non-finite equity: {:?}",
            outcome.equity
        );
        assert!(
            outcome.closed_trades > 0 || outcome.position.size != 0.0,
            "{key}: neither a closed trade nor an open position"
        );
    }
}
