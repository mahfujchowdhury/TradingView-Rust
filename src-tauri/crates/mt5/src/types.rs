//! Public data models of the MT5 protocol.

use std::fmt;

/// Order/position type values, as in the protocol.
pub const TYPE_BUY: i32 = 0;
pub const TYPE_SELL: i32 = 1;
pub const TYPE_BUY_LIMIT: i32 = 2;
pub const TYPE_SELL_LIMIT: i32 = 3;
pub const TYPE_BUY_STOP: i32 = 4;
pub const TYPE_SELL_STOP: i32 = 5;
pub const TYPE_BUY_STOP_LIMIT: i32 = 6;
pub const TYPE_SELL_STOP_LIMIT: i32 = 7;

pub const RETCODE_DONE: i32 = 10009;
pub const RETCODE_DONE_PARTIAL: i32 = 10010;
pub const RETCODE_REQUOTE: i32 = 10004;
pub const RETCODE_INVALID: i32 = 10013;

/// A snapshot of the trading account (command 3).
#[derive(Clone, Debug, Default)]
pub struct Account {
    pub login: u64,
    pub balance: f64,
    pub credit: f64,
    pub equity: f64,
    pub margin: f64,
    pub free_margin: f64,
    pub currency: String,
    pub group: String,
    pub leverage: i32,
    pub server: String,
    pub profit: f64,
}

/// One tradable instrument (command 34 / 17).
#[derive(Clone, Debug, Default)]
pub struct Symbol {
    pub name: String,
    pub id: i64,
    pub digits: i32,
    pub point: f64,
    pub spread: i32,
    pub trade_mode: i32,
    pub contract_size: f64,
    pub tick_value: f64,
    pub tick_size: f64,
    pub calc_mode: i32,
    /// Raw wire units; lots = value / 100_000_000.
    pub min_volume: i64,
    pub max_volume: i64,
    pub volume_step: i64,
    pub swap_long: f64,
    pub swap_short: f64,
    pub initial_margin: f64,
    pub maintenance_margin: f64,
}

impl Symbol {
    pub fn volume_step_lots(&self) -> f64 {
        lots_of(self.volume_step)
    }

    pub fn min_volume_lots(&self) -> f64 {
        lots_of(self.min_volume)
    }
}

fn lots_of(raw: i64) -> f64 {
    if raw <= 0 {
        0.0
    } else {
        raw as f64 / 100_000_000.0
    }
}

/// The latest bid/ask for a symbol.
#[derive(Clone, Debug, Default)]
pub struct Quote {
    pub symbol: String,
    pub symbol_id: i64,
    pub bid: f64,
    pub ask: f64,
    pub raw_bid: i64,
    pub raw_ask: i64,
    /// Local arrival time, in UNIX milliseconds.
    pub time_ms: i64,
}

/// One open position. `ticket` is the order ticket that opened it.
#[derive(Clone, Debug, Default)]
pub struct Position {
    pub ticket: i64,
    pub symbol: String,
    pub r#type: i32,
    pub volume: f64,
    pub price: f64,
    pub sl: f64,
    pub tp: f64,
    pub profit: f64,
    pub swap: f64,
    pub commission: f64,
    pub comment: String,
    pub time_ms: i64,
    pub magic: i64,
}

/// One pending order.
#[derive(Clone, Debug, Default)]
pub struct Order {
    pub ticket: i64,
    pub symbol: String,
    pub r#type: i32,
    pub status: i32,
    pub volume: f64,
    pub price: f64,
    pub sl: f64,
    pub tp: f64,
    pub comment: String,
    pub time_ms: i64,
}

pub const DEAL_ENTRY_IN: i32 = 0;
pub const DEAL_ENTRY_OUT: i32 = 1;

/// One executed deal from the account history.
#[derive(Clone, Debug, Default)]
pub struct Deal {
    pub ticket: i64,
    pub order: i64,
    pub position: i64,
    pub symbol: String,
    pub r#type: i32,
    pub entry: i32,
    pub volume: f64,
    pub price: f64,
    pub profit: f64,
    pub commission: f64,
    pub swap: f64,
    pub comment: String,
    pub time_ms: i64,
    pub magic: i64,
}

/// One OHLC bar.
#[derive(Clone, Debug, Default)]
pub struct Candle {
    pub timestamp: i64,
    pub open: f64,
    pub high: f64,
    pub low: f64,
    pub close: f64,
    pub tick_volume: i64,
    pub spread: i32,
}

/// The result of a trade operation.
#[derive(Clone, Debug, Default)]
pub struct TradeResult {
    pub retcode: i32,
    pub deal: i64,
    pub order: i64,
    pub position: i64,
    pub volume: f64,
    pub raw_volume: i64,
    pub price: f64,
    pub comment: String,
}

/// A trade event pushed by the server (command 19).
#[derive(Clone, Debug, Default)]
pub struct TradeEvent {
    pub retcode: i32,
    pub deal: i64,
    pub order: i64,
    pub position: i64,
    pub volume: f64,
    pub raw_volume: i64,
    pub price: f64,
    pub comment: String,
}

/// A full symbol specification pushed by the server (command 17).
#[derive(Clone, Debug, Default)]
pub struct SymbolSpec {
    pub name: String,
    pub tick_value: f64,
    pub tick_size: f64,
    pub contract_size: f64,
    pub digits: i32,
    pub point: f64,
    pub spread: i32,
    pub calc_mode: i32,
    pub raw: Vec<u8>,
}

/// Options for a trade operation.
#[derive(Clone, Debug, Default)]
pub struct TradeOptions {
    pub sl: f64,
    pub tp: f64,
    pub comment: String,
    pub deviation: u32,
}

/// One trading server found by broker search.
#[derive(Clone, Debug, Default)]
pub struct ServerInfo {
    pub company: String,
    pub name: String,
    pub site: String,
    pub access: Vec<String>,
    pub is_demo: bool,
}

/// Candle period, using the protocol's own codes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Timeframe(pub i32);

impl Timeframe {
    pub const M1: Timeframe = Timeframe(1);
    pub const M5: Timeframe = Timeframe(5);
    pub const M15: Timeframe = Timeframe(15);
    pub const M30: Timeframe = Timeframe(30);
    pub const H1: Timeframe = Timeframe(16385);
    pub const H4: Timeframe = Timeframe(16388);
    pub const D1: Timeframe = Timeframe(16408);
    pub const W1: Timeframe = Timeframe(32769);
    pub const MN1: Timeframe = Timeframe(49153);

    pub fn from_resolution(resolution: &str) -> Option<Self> {
        match resolution.to_ascii_uppercase().as_str() {
            "1" => Some(Self::M1),
            "5" => Some(Self::M5),
            "15" => Some(Self::M15),
            "30" => Some(Self::M30),
            "60" | "1H" => Some(Self::H1),
            "240" | "4H" => Some(Self::H4),
            "1D" | "D" => Some(Self::D1),
            "1W" | "W" => Some(Self::W1),
            "1M" | "M" => Some(Self::MN1),
            _ => None,
        }
    }
}

impl fmt::Display for Timeframe {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let label = match *self {
            Self::M1 => "M1",
            Self::M5 => "M5",
            Self::M15 => "M15",
            Self::M30 => "M30",
            Self::H1 => "H1",
            Self::H4 => "H4",
            Self::D1 => "D1",
            Self::W1 => "W1",
            Self::MN1 => "MN1",
            _ => return write!(f, "TF{}", self.0),
        };
        f.write_str(label)
    }
}
