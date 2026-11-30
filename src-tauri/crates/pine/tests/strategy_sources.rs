//! The bundled Pine Script v6 strategy sources compile and run on PineWASM.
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
const CHANNEL_BREAKOUT: &str =
    include_str!("../../../../src/backtester/pine-scripts/channel-breakout.pine");
const CONSECUTIVE_UP_DOWN: &str =
    include_str!("../../../../src/backtester/pine-scripts/consecutive-up-down.pine");
const INSIDE_BAR: &str = include_str!("../../../../src/backtester/pine-scripts/inside-bar.pine");
const KELTNER_CHANNELS: &str =
    include_str!("../../../../src/backtester/pine-scripts/keltner-channels.pine");
const MACD: &str = include_str!("../../../../src/backtester/pine-scripts/macd.pine");
const MOMENTUM: &str = include_str!("../../../../src/backtester/pine-scripts/momentum.pine");
const MA_CROSS: &str = include_str!("../../../../src/backtester/pine-scripts/ma-cross.pine");
const OUTSIDE_BAR: &str = include_str!("../../../../src/backtester/pine-scripts/outside-bar.pine");
const PRICE_CHANNEL: &str =
    include_str!("../../../../src/backtester/pine-scripts/price-channel.pine");
const VOLTY_EXPAN_CLOSE: &str =
    include_str!("../../../../src/backtester/pine-scripts/volty-expan-close.pine");
const RSI_MEAN_REVERSION: &str =
    include_str!("../../../../src/backtester/pine-scripts/rsi-mean-reversion.pine");
const CHARTART_BB_RSI: &str =
    include_str!("../../../../src/backtester/pine-scripts/chartart-bb-rsi.pine");
const EMA_MA_CROSSOVER: &str =
    include_str!("../../../../src/backtester/pine-scripts/ema-ma-crossover.pine");
const T_RAS_PRO: &str = include_str!("../../../../src/backtester/pine-scripts/t-ras-pro.pine");
const RSI_VOLUME_MACD_EMA: &str =
    include_str!("../../../../src/backtester/pine-scripts/rsi-volume-macd-ema.pine");
const STOCHASTIC_SLOW: &str =
    include_str!("../../../../src/backtester/pine-scripts/stochastic-slow.pine");
const PARABOLIC_SAR: &str =
    include_str!("../../../../src/backtester/pine-scripts/parabolic-sar.pine");
const PIVOT_EXTENSION: &str =
    include_str!("../../../../src/backtester/pine-scripts/pivot-extension.pine");
const PIVOT_REVERSAL: &str =
    include_str!("../../../../src/backtester/pine-scripts/pivot-reversal.pine");
const HMA_CROSSOVER_ATR: &str =
    include_str!("../../../../src/backtester/pine-scripts/hma-crossover-atr.pine");
const FOUR_WMA_TP_SL: &str =
    include_str!("../../../../src/backtester/pine-scripts/four-wma-tp-sl.pine");
const EMA_CROSS_RSI_ADX: &str =
    include_str!("../../../../src/backtester/pine-scripts/ema-cross-rsi-adx.pine");
const EWO_RSI: &str = include_str!("../../../../src/backtester/pine-scripts/ewo-rsi.pine");
const UT_BOT_V2: &str = include_str!("../../../../src/backtester/pine-scripts/ut-bot-v2.pine");
const BTC_INTRADAY_SPOT: &str =
    include_str!("../../../../src/backtester/pine-scripts/btc-intraday-spot.pine");
const GREEDY: &str = include_str!("../../../../src/backtester/pine-scripts/greedy.pine");
const RB_ADX_BREAKOUT: &str =
    include_str!("../../../../src/backtester/pine-scripts/rb-adx-breakout.pine");
const BB_MEAN_REVERSION: &str =
    include_str!("../../../../src/backtester/pine-scripts/bb-mean-reversion.pine");
const CROSSING_MA_ADX: &str =
    include_str!("../../../../src/backtester/pine-scripts/crossing-ma-adx.pine");
const TOMUKAS_SCALE_IN: &str =
    include_str!("../../../../src/backtester/pine-scripts/tomukas-scale-in.pine");
const TRIPLE_EMA_TREND: &str =
    include_str!("../../../../src/backtester/pine-scripts/triple-ema-trend.pine");
const FIBONACCI_CLOUD: &str =
    include_str!("../../../../src/backtester/pine-scripts/fibonacci-cloud.pine");
const BITCOIN_SUPERFLIP: &str =
    include_str!("../../../../src/backtester/pine-scripts/bitcoin-superflip.pine");
const SUPERTREND_STRATEGY: &str =
    include_str!("../../../../src/backtester/pine-scripts/supertrend-strategy.pine");
const MEAN_REVERSION_VF: &str =
    include_str!("../../../../src/backtester/pine-scripts/mean-reversion-vf.pine");
const BOLLINGER_BANDS_DIRECTED: &str =
    include_str!("../../../../src/backtester/pine-scripts/bollinger-bands-directed.pine");
const TECHNICAL_RATINGS: &str =
    include_str!("../../../../src/backtester/pine-scripts/technical-ratings.pine");
const BULLISH_ENGULFING: &str =
    include_str!("../../../../src/backtester/pine-scripts/bullish-engulfing.pine");
const GAUSSIAN_CHANNEL: &str =
    include_str!("../../../../src/backtester/pine-scripts/gaussian-channel.pine");
const TREND_STATE: &str = include_str!("../../../../src/backtester/pine-scripts/trend-state.pine");
const OMEGA_PIVOT: &str = include_str!("../../../../src/backtester/pine-scripts/omega-pivot.pine");
const PIVOT_POINTS: &str = include_str!("../../../../src/backtester/pine-scripts/pivot-points.pine");
const KWAN_NRP: &str = include_str!("../../../../src/backtester/pine-scripts/kwan-nrp.pine");
const FUTURES_HOURS_RSI: &str =
    include_str!("../../../../src/backtester/pine-scripts/futures-hours-rsi.pine");
const AURORA_KAMA: &str = include_str!("../../../../src/backtester/pine-scripts/aurora-kama.pine");

const SOURCES: [(&str, &str); 50] = [
    ("bar-up-dn", BAR_UP_DN),
    ("ma2-cross", MA2_CROSS),
    ("rsi", RSI),
    ("bollinger-bands", BOLLINGER_BANDS),
    ("supertrend", SUPERTREND),
    ("channel-breakout", CHANNEL_BREAKOUT),
    ("consecutive-up-down", CONSECUTIVE_UP_DOWN),
    ("inside-bar", INSIDE_BAR),
    ("keltner-channels", KELTNER_CHANNELS),
    ("macd", MACD),
    ("momentum", MOMENTUM),
    ("ma-cross", MA_CROSS),
    ("outside-bar", OUTSIDE_BAR),
    ("price-channel", PRICE_CHANNEL),
    ("volty-expan-close", VOLTY_EXPAN_CLOSE),
    ("rsi-mean-reversion", RSI_MEAN_REVERSION),
    ("chartart-bb-rsi", CHARTART_BB_RSI),
    ("ema-ma-crossover", EMA_MA_CROSSOVER),
    ("t-ras-pro", T_RAS_PRO),
    ("rsi-volume-macd-ema", RSI_VOLUME_MACD_EMA),
    ("stochastic-slow", STOCHASTIC_SLOW),
    ("parabolic-sar", PARABOLIC_SAR),
    ("pivot-extension", PIVOT_EXTENSION),
    ("pivot-reversal", PIVOT_REVERSAL),
    ("hma-crossover-atr", HMA_CROSSOVER_ATR),
    ("four-wma-tp-sl", FOUR_WMA_TP_SL),
    ("ema-cross-rsi-adx", EMA_CROSS_RSI_ADX),
    ("ewo-rsi", EWO_RSI),
    ("ut-bot-v2", UT_BOT_V2),
    ("btc-intraday-spot", BTC_INTRADAY_SPOT),
    ("greedy", GREEDY),
    ("rb-adx-breakout", RB_ADX_BREAKOUT),
    ("bb-mean-reversion", BB_MEAN_REVERSION),
    ("crossing-ma-adx", CROSSING_MA_ADX),
    ("tomukas-scale-in", TOMUKAS_SCALE_IN),
    ("triple-ema-trend", TRIPLE_EMA_TREND),
    ("fibonacci-cloud", FIBONACCI_CLOUD),
    ("bitcoin-superflip", BITCOIN_SUPERFLIP),
    ("supertrend-strategy", SUPERTREND_STRATEGY),
    ("mean-reversion-vf", MEAN_REVERSION_VF),
    ("bollinger-bands-directed", BOLLINGER_BANDS_DIRECTED),
    ("technical-ratings", TECHNICAL_RATINGS),
    ("bullish-engulfing", BULLISH_ENGULFING),
    ("gaussian-channel", GAUSSIAN_CHANNEL),
    ("trend-state", TREND_STATE),
    ("omega-pivot", OMEGA_PIVOT),
    ("pivot-points", PIVOT_POINTS),
    ("kwan-nrp", KWAN_NRP),
    ("futures-hours-rsi", FUTURES_HOURS_RSI),
    ("aurora-kama", AURORA_KAMA),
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

fn push_bar(bars: &mut Vec<PineBar>, open: f64, high: f64, low: f64, close: f64) {
    let i = bars.len();
    bars.push(bar(i, open, high, low, close));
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

/// Bars where a wide reference candle is followed by a narrower one: an inside
/// up bar, then an inside down bar, with flat bars so the market entries fill.
fn inside_bars() -> Vec<PineBar> {
    let mut bars = Vec::new();
    for _ in 0..5 {
        push_bar(&mut bars, 100.0, 101.0, 99.0, 100.5);
    }
    push_bar(&mut bars, 100.0, 106.0, 99.0, 105.0);
    push_bar(&mut bars, 101.0, 104.0, 100.5, 103.0);
    for _ in 0..5 {
        push_bar(&mut bars, 103.0, 104.0, 102.0, 103.5);
    }
    push_bar(&mut bars, 104.0, 105.0, 98.0, 99.5);
    push_bar(&mut bars, 100.0, 102.0, 99.0, 99.5);
    for _ in 0..5 {
        push_bar(&mut bars, 99.5, 100.0, 99.0, 99.5);
    }
    bars
}

/// Bars where a narrow reference candle is followed by a wider one: an outside
/// up bar, then an outside down bar, with flat bars so the market entries fill.
fn outside_bars() -> Vec<PineBar> {
    let mut bars = Vec::new();
    for _ in 0..5 {
        push_bar(&mut bars, 100.0, 101.0, 99.0, 100.5);
    }
    push_bar(&mut bars, 100.0, 101.5, 99.5, 100.5);
    push_bar(&mut bars, 99.4, 103.0, 98.9, 102.5);
    for _ in 0..5 {
        push_bar(&mut bars, 102.5, 103.0, 101.0, 102.0);
    }
    push_bar(&mut bars, 102.0, 103.0, 101.5, 102.0);
    push_bar(&mut bars, 103.5, 104.0, 101.4, 101.8);
    for _ in 0..5 {
        push_bar(&mut bars, 101.8, 102.0, 101.0, 101.5);
    }
    bars
}

/// Bars for the Bollinger + RSI strategy: a long flat stretch fills its 200-bar
/// bands, then one bar closes below the lower band and the next closes back
/// above it while the six-bar RSI crosses 50, its long entry condition.
fn chartart_bars() -> Vec<PineBar> {
    let mut bars = Vec::new();
    for _ in 0..201 {
        push_bar(&mut bars, 100.0, 101.0, 99.0, 100.0);
    }
    push_bar(&mut bars, 100.0, 100.5, 89.0, 90.0);
    push_bar(&mut bars, 90.0, 100.5, 89.5, 100.0);
    for _ in 0..10 {
        push_bar(&mut bars, 100.0, 101.0, 99.0, 100.0);
    }
    bars
}

/// Bars for the RSI, volume, MACD and EMA strategy: enough flat history for the
/// 200-period EMA, then a steady rise on heavy volume so every entry filter is
/// true at once.
fn volume_spike_bars() -> Vec<PineBar> {
    let closes: Vec<f64> = (0..231)
        .map(|i| if i < 200 { 100.0 } else { 100.0 + (i - 199) as f64 })
        .collect();
    let mut bars = bars_from_closes(&closes);
    for bar in bars.iter_mut().skip(200) {
        bar.volume = Some(10.0);
    }
    bars
}

/// Zig-zag bars with wicks at the turning bars, so their highs and lows are
/// strictly beyond every neighbour and `ta.pivothigh` / `ta.pivotlow` confirm
/// them. The second rally clears the first peak, filling a stop above it.
fn pivot_bars() -> Vec<PineBar> {
    let mut bars = Vec::new();
    for _ in 0..10 {
        push_bar(&mut bars, 100.0, 100.5, 99.5, 100.0);
    }
    let mut price = 100.0;
    for _ in 0..10 {
        let open = price;
        price += 1.0;
        push_bar(&mut bars, open, price + 0.5, open - 0.5, price);
    }
    if let Some(peak) = bars.last_mut() {
        peak.high = price + 2.0;
    }
    for _ in 0..10 {
        let open = price;
        price -= 1.0;
        push_bar(&mut bars, open, open + 0.5, price - 0.5, price);
    }
    if let Some(trough) = bars.last_mut() {
        trough.low = price - 2.0;
    }
    for _ in 0..20 {
        let open = price;
        price += 1.0;
        push_bar(&mut bars, open, price + 0.5, open - 0.5, price);
    }
    bars
}

/// Bars whose slope accelerates through each leg, so a second-difference
/// filter sees a non-zero curvature while the HMA averages cross.
fn accelerating_bars() -> Vec<PineBar> {
    let mut closes = Vec::new();
    let mut price = 100.0;
    for _ in 0..20 {
        closes.push(price);
    }
    for _ in 0..30 {
        price -= 1.0;
        closes.push(price);
    }
    let mut upStep = 0.05;
    for _ in 0..40 {
        price += upStep;
        upStep += 0.05;
        closes.push(price);
    }
    let mut downStep = -0.05;
    for _ in 0..40 {
        price += downStep;
        downStep -= 0.05;
        closes.push(price);
    }
    bars_from_closes(&closes)
}

/// Bars for the Tomukas scale-in strategy: a long rise keeps the 100-bar EMA
/// above the 200-bar EMA, a pullback sets the previous 20-bar low, then one bar
/// sweeps below that low and closes back above it while green.
fn tomukas_bars() -> Vec<PineBar> {
    let mut bars = Vec::new();
    let mut price = 80.0;
    for _ in 0..220 {
        let open = price;
        price += 0.1;
        push_bar(&mut bars, open, price + 0.5, open - 0.5, price);
    }
    for _ in 0..8 {
        let open = price;
        price -= 0.5;
        push_bar(&mut bars, open, open + 0.5, price - 1.0, price);
    }
    let previous_low = bars
        .iter()
        .rev()
        .take(20)
        .map(|bar| bar.low)
        .fold(f64::INFINITY, f64::min);
    let open = price;
    let close = open + 1.0;
    push_bar(&mut bars, open, close + 0.5, previous_low - 1.0, close);
    price = close;
    for _ in 0..30 {
        let open = price;
        price += 1.0;
        push_bar(&mut bars, open, price + 0.5, open - 0.5, price);
    }
    bars
}

/// Bars for the technical ratings strategy: a long flat base settles the 200-period averages, then a rising
/// sawtooth (two up bars, one larger down bar) keeps the close above every average while the oscillators stay off
/// their extremes, so the gauge reaches its +0.5 long level.
fn ratings_bars() -> Vec<PineBar> {
    let mut closes = Vec::new();
    let mut price = 100.0;
    for _ in 0..220 {
        closes.push(price);
    }
    while closes.len() < 460 {
        price += 2.0;
        closes.push(price);
        price += 2.0;
        closes.push(price);
        price -= 2.5;
        closes.push(price);
    }
    bars_from_closes(&closes)
}

/// Bars for the bullish engulfing strategy: a steady decline (so the trend filter is down), a small black candle,
/// then a long white candle that engulfs it, followed by a rally that lifts equity through the profit target.
fn bullish_engulfing_bars() -> Vec<PineBar> {
    let mut bars = Vec::new();
    let mut price = 130.0;
    for _ in 0..60 {
        let open = price;
        price -= 0.5;
        push_bar(&mut bars, open, open + 0.5, price - 0.5, price);
    }
    let prev_open = price;
    price -= 0.3;
    push_bar(&mut bars, prev_open, prev_open + 0.3, price - 0.3, price);
    let eng_open = price - 0.1;
    let eng_close = prev_open + 0.7;
    push_bar(&mut bars, eng_open, eng_close + 0.5, eng_open - 0.5, eng_close);
    price = eng_close;
    for _ in 0..30 {
        let open = price;
        price += 1.0;
        push_bar(&mut bars, open, price + 0.5, open - 0.5, price);
    }
    bars
}

/// Daily bars stamped at 14:13 UTC, inside the futures-hours strategy's 08:30-15:00 session.
fn session_bars() -> Vec<PineBar> {
    let closes = closes_from_legs(
        120.0,
        &[
            (20, -1.0),
            (20, 1.0),
            (20, -1.0),
            (20, 1.0),
            (20, -1.0),
            (20, 1.0),
        ],
    );
    let mut bars = bars_from_closes(&closes);
    for (i, bar) in bars.iter_mut().enumerate() {
        bar.time = T0 + i as i64 * DAY - 8 * 3_600;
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
        "channel-breakout" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(30, 1.0), (30, -1.0), (30, 1.0)],
        )),
        "consecutive-up-down" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(20, 1.0), (20, -1.0), (20, 1.0)],
        )),
        "inside-bar" => inside_bars(),
        "keltner-channels" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(30, 0.0), (30, 2.0), (30, -2.0), (30, 2.0)],
        )),
        "macd" => bars_from_closes(&closes_from_legs(
            120.0,
            &[(40, -1.0), (40, 1.0), (40, -1.0), (40, 1.0)],
        )),
        "momentum" => bars_from_closes(&closes_from_legs(
            100.0,
            &[
                (10, 0.5),
                (10, 1.0),
                (10, 2.0),
                (10, 4.0),
                (10, -0.5),
                (10, -1.0),
                (10, -2.0),
                (10, -4.0),
                (10, 4.0),
            ],
        )),
        "ma-cross" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(30, -1.0), (30, 1.0), (30, -1.0), (30, 1.0)],
        )),
        "outside-bar" => outside_bars(),
        "price-channel" => bars_from_closes(&closes_from_legs(
            120.0,
            &[(40, 1.0), (40, -1.0), (40, 1.0)],
        )),
        "volty-expan-close" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(20, 0.0), (20, 2.0), (20, -2.0), (20, 2.0)],
        )),
        "rsi-mean-reversion" => bars_from_closes(&closes_from_legs(
            120.0,
            &[(40, -1.0), (40, 1.0), (40, -1.0), (40, 1.0)],
        )),
        "chartart-bb-rsi" => chartart_bars(),
        "ema-ma-crossover" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(30, 1.0), (30, -1.0), (30, 1.0)],
        )),
        "t-ras-pro" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(30, 1.0), (30, -1.0), (30, 1.0)],
        )),
        "rsi-volume-macd-ema" => volume_spike_bars(),
        "stochastic-slow" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(20, 0.0), (20, -1.0), (20, 1.0), (20, -1.0), (20, 1.0)],
        )),
        "parabolic-sar" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(40, 1.0), (40, -1.0), (40, 1.0), (40, -1.0)],
        )),
        "pivot-extension" => pivot_bars(),
        "pivot-reversal" => pivot_bars(),
        "hma-crossover-atr" => accelerating_bars(),
        "four-wma-tp-sl" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(30, -1.0), (30, 1.0), (30, -1.0), (30, 1.0)],
        )),
        "ema-cross-rsi-adx" => bars_from_closes(&closes_from_legs(
            120.0,
            &[(40, -1.0), (40, 1.0), (40, -1.0), (40, 1.0)],
        )),
        "ewo-rsi" => bars_from_closes(&closes_from_legs(
            120.0,
            &[(40, -1.0), (40, 1.0), (40, -1.0), (40, 1.0)],
        )),
        "ut-bot-v2" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(20, 0.0), (20, -1.0), (20, 4.0), (20, -4.0), (20, 4.0)],
        )),
        "btc-intraday-spot" => bars_from_closes(&closes_from_legs(
            120.0,
            &[(40, -1.0), (40, 1.0), (40, -1.0), (40, 1.0)],
        )),
        "greedy" => gapping_bars(),
        "rb-adx-breakout" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(30, 0.0), (30, 2.0), (30, -2.0), (30, 2.0)],
        )),
        "bb-mean-reversion" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(40, 0.0), (15, -2.0), (20, 2.0), (10, -2.0)],
        )),
        "crossing-ma-adx" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(130, 0.0), (60, 1.0), (60, -1.0), (60, 1.0)],
        )),
        "tomukas-scale-in" => tomukas_bars(),
        "triple-ema-trend" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(30, 0.0), (120, 1.0), (120, -1.0), (60, 1.0)],
        )),
        "fibonacci-cloud" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(130, 0.02), (30, 0.5), (20, -0.5)],
        )),
        "bitcoin-superflip" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(200, 0.0), (30, 6.0), (10, -3.0), (30, 5.0)],
        )),
        "supertrend-strategy" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(40, 2.0), (80, -2.0), (80, 2.0)],
        )),
        "mean-reversion-vf" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(30, 0.0), (60, -1.0), (20, 1.0)],
        )),
        "bollinger-bands-directed" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(20, 0.0), (20, 2.0), (20, -2.0), (20, 2.0), (20, -2.0)],
        )),
        "technical-ratings" => ratings_bars(),
        "bullish-engulfing" => bullish_engulfing_bars(),
        "gaussian-channel" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(30, 0.0), (30, 3.0), (30, -3.0), (30, 3.0), (30, -3.0)],
        )),
        "trend-state" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(30, 0.0), (30, -1.0), (30, 1.0), (30, -1.0), (30, 1.0)],
        )),
        "omega-pivot" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(30, 1.0), (30, -1.0), (30, 1.0), (30, -1.0)],
        )),
        "pivot-points" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(130, 0.0), (60, 1.0), (60, -1.0), (60, 1.0)],
        )),
        "kwan-nrp" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(30, 1.0), (30, -1.0), (30, 1.0), (30, -1.0)],
        )),
        "futures-hours-rsi" => session_bars(),
        "aurora-kama" => bars_from_closes(&closes_from_legs(
            100.0,
            &[(210, 0.0), (60, 0.5), (80, -1.0), (60, 0.8)],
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
