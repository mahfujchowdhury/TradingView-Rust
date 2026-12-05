//! Direct MetaTrader 5 access-server client.
//!
//! This is a native Rust port of the clean-room `mtapi` protocol client: it
//! speaks the broker's MT5 WebSocket (web terminal) protocol directly, with no
//! MetaTrader terminal, no EA and no Windows DLL. The crate is used by the
//! app's native MT5 connection manager; it is not a separate program.
//!
//! The port is staged: the data path (login, symbols, quotes, candles,
//! account) comes first, then the broker/trading surface.

pub mod client;
pub mod cryptox;
pub mod errors;
pub mod search;
pub mod types;
pub mod wire;

pub use client::{Client, Config};

pub use errors::{Error, Result};
pub use types::{
    Account, Candle, Deal, Order, Position, Quote, Symbol, SymbolSpec, Timeframe, TradeEvent,
    TradeOptions, TradeResult,
};
